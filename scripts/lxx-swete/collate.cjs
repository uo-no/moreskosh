#!/usr/bin/env node
'use strict';
/*
 * Swete の印刷版と全文を照合するときの道具（キュー #862）。使い方は README.md「印刷版との照合」。
 *   prep  … 頁の画像を取り、OCR をかけ、データと違う語・抜けの疑い・綴りの規則に当たる語を挙げる。読むための画像と、読んだ形を書く表 read.tsv を作る
 *   check … read.tsv（全文を読んで書いた形）を OCR と突き合わせ、見直す所を挙げる
 *   done  … 直して作り直した後、データが read.tsv と一致した節を collated.tsv に足す
 * OCR は見落としの点検のためで、印刷版の形を決めるのは画像を読む人（AI）。節の切れ目は OCR では読めないので判定しない：
 * 節の番号は今のデータの切れ目をそのまま付けるだけで、切れ目が印刷版と合うかは画像で確かめる。
 * 要るもの：curl、tesseract 5 と古典ギリシア語（grc）、Python 3 と Pillow。画像と作業の表はリポジトリに入れない（--work は外に置く）。
 */
const fs = require('fs');
const path = require('path');
const { execFile, execFileSync } = require('child_process');
const L = require('./lib.cjs');
const COL = require('./collated.cjs');
const { outBook } = require('./verses.cjs');
const { readFixes } = require('./swete.cjs');

/* 主スキャン（archive.org）。leaf＝頁に足すと閲覧の口の番号（0から）になる数。別の本は --item と --leaf で指す */
const VOLS = {
  1: { item: 'oldtestamentingr01swetuoft', leaf: 31, books: 'GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI' },
  2: { item: 'oldtestamentingr02swetuoft', leaf: 17, books: '1CH 2CH EZR PSA PRO SNG JOB EST' },
  3: { item: 'theoldtestamenti03swetuoft', leaf: 23, books: 'HOS AMO MIC JOL OBA JON NAH HAB ZEP HAG ZEC MAL ISA JER LAM EZK DAN' },
};
const RANK = { 字: 0, 抜けの疑い: 1, OCRに無い: 2, 記号: 3, 句読点: 4, 規則: 5 };

/* ── 頁 → データの節 ── */
/* TEI の頁の印から、頁ごとの節の範囲（データの並びの添字）を作る。印が抜けた頁は、前後の印の間の全部を候補にする。どの語がその頁に在るかは OCR との整列で決める */
function pageMarks(file) {
  const xml = fs.readFileSync(file, 'utf8'); const out = []; const stack = []; let ch = '', v = '', last = null; // last＝直前に読んだ節。節の外にある印は、その節から続くとみる
  for (const m of xml.slice(xml.indexOf('<body')).matchAll(/<(\/?)(div|pb)\b([^>]*)>/g)) {
    if (m[2] === 'pb') { const n = +(/\bn="(\d+)"/.exec(m[3]) || [])[1]; if (n) out.push(v || !last ? { page: n, ch, v } : { page: n, ...last }); continue; }
    if (m[1]) { [ch, v] = stack.pop() || ['', '']; continue; }
    stack.push([ch, v]); const n = (/\bn="([^"]*)"/.exec(m[3]) || [])[1];
    if (/subtype="chapter"/.test(m[3])) { ch = n; v = ''; } else if (/subtype="verse"/.test(m[3])) { v = n; last = { ch, v }; }
  }
  return out;
}
const META = JSON.parse(fs.readFileSync(path.join(COL.DATA, 'meta.json'), 'utf8'));
const bookCache = new Map();
function bookVerses(code) { // 底本の1書（EZR はネヘミヤ記まで）の節。印刷の順
  if (!bookCache.has(code)) bookCache.set(code, (code === 'EZR' ? ['EZR', 'NEH'] : [code]).flatMap((c) => META.books.find((b) => b.code === c).chapters.flatMap((ch) =>
    JSON.parse(fs.readFileSync(path.join(COL.DATA, c, ch + '.json'), 'utf8')).verses.map((v) => ({ at: `${c} ${ch}:${v.v}`, v })))));
  return bookCache.get(code);
}
let relabel = null;
function pageVerses(vol, page, tei) { // [{at, v}] … その頁に在りうる節
  relabel = relabel || new Map(readFixes().relabel.map((r) => [r.at, r.to])); const out = [];
  for (const code of VOLS[vol].books.split(' ')) {
    const verses = bookVerses(code); const b = L.BOOKS.find((x) => x.code === code);
    const marks = (bookCache.marks = bookCache.marks || {})[code] = (bookCache.marks || {})[code] || pageMarks(L.teiPath(tei, b.tei)).map((m) => {
      if (!m.ch) return { page: m.page, i: 0 }; const v = relabel.get(`${code} ${m.ch}:${m.v}`) || m.v || '0'; const [c, ch] = outBook(code, m.ch);
      let i = verses.findIndex((x) => x.at === `${c} ${ch}:${v}`); if (i < 0) i = verses.findIndex((x) => x.at.startsWith(`${c} ${ch}:`)); return { page: m.page, i };
    }).filter((m) => m.i >= 0);
    if (!marks.length || page < marks[0].page - 1 || page > marks[marks.length - 1].page + 1) continue;
    const before = marks.filter((m) => m.page <= page), after = marks.filter((m) => m.page > page);
    if (page > marks[marks.length - 1].page && verses.length - before[before.length - 1].i > 60) continue;
    /* 節の移動・分割で印の位置が少しずれるので、前後に2節ずつ広げる */
    const lo = Math.max(0, (before.length ? before[before.length - 1].i : 0) - 2); const hi = Math.min(verses.length - 1, (after.length ? after[0].i : verses.length - 1) + 2);
    if (!before.length && after[0].i === 0) continue;
    out.push(...verses.slice(lo, hi + 1));
  }
  return out;
}

/* ── 画像と OCR ── */
const run = (cmd, args, opt = {}) => new Promise((ok, ng) => execFile(cmd, args, { maxBuffer: 1 << 26, ...opt }, (e, out, err) => (e ? ng(Object.assign(e, { stderr: err })) : ok(out))));
async function pool(list, n, f) { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await f(q.shift()); })); }
const whole = (f) => { if (!fs.existsSync(f)) return false; const b = fs.readFileSync(f); return b.length > 2e4 && b[0] === 0xff && b[1] === 0xd8 && b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9; };
const servers = new Map();
async function where(item) { // 保管サーバーを直接指す（download の口は許可の無いサーバーへ送られることがある）
  if (!servers.has(item)) servers.set(item, run('curl', ['-sSf', '-m', '60', '--retry', '3', `https://archive.org/metadata/${item}`]).then((t) => { const d = JSON.parse(t); return { hosts: [...new Set([d.server, d.d1, d.d2].filter(Boolean))], dir: d.dir }; }));
  return servers.get(item);
}
/* 1頁ずつ取る。原寸が配信の途中で切れる頁があるので、終わりの印まで届いたかを見て、だめなら半分の大きさで取る。戻り値は縮尺 */
async function fetchPage(item, leaf, file) {
  if (whole(file)) return fs.existsSync(file + '.half') ? 2 : 1;
  const { hosts, dir } = await where(item); const tmp = file + '.part'; let last = '';
  for (const scale of [1, 2]) for (const host of hosts) {
    const u = `https://${host}/BookReader/BookReaderImages.php?id=${item}&itemPath=${encodeURIComponent(dir)}&server=${host}&page=n${leaf}${scale > 1 ? '&scale=' + scale : ''}`;
    try { await run('curl', ['-sSf', '-m', '90', '-o', tmp, u]); } catch (e) { last = (e.stderr || e.message).trim(); }
    if (whole(tmp)) { fs.renameSync(tmp, file); if (scale > 1) fs.writeFileSync(file + '.half', ''); return scale; }
  }
  fs.rmSync(tmp, { force: true }); throw new Error(`画像が取れない ${item} n${leaf}：${last}`);
}
async function ocr(img, out) { if (!fs.existsSync(out + '.tsv')) { await run('tesseract', [img, out + '.tmp', '-l', 'grc', '--psm', '3', 'tsv'], { env: { ...process.env, OMP_THREAD_LIMIT: '1' } }); fs.renameSync(out + '.tmp.tsv', out + '.tsv'); } }

/* ── OCR の語 ── */
const letters = (s) => s.normalize('NFD').replace(/[^\p{L}]/gu, '').toLowerCase().replace(/ς/g, 'σ');
const core = (s) => s.normalize('NFC').replace(/[\u02bc\u1fbd\u0027]/g, '’').replace(/[\u02b9\u0374]/g, '΄').replace(/[^\p{L}\p{M}’΄͵]/gu, '');
const punct = (s) => (/[.,·;:!]+(?=[)\]]*$)/.exec(s) || [''])[0];
/* OCR の読み癖を戻す：離れた気息を母音に付ける、節番号のくずれを頭から除く、中黒 */
function tidy(t) {
  let s = t.normalize('NFC').replace(/[\u1fbd\u02bc\u2019\u0027]/g, '᾿').replace(/[|\[\]{}<>«»*_=~\\/]/g, '').replace(/\u0387/g, '·').replace(/\u037e/g, ';');
  s = s.replace(/^[^\p{Script=Greek}]+/u, '').replace(/^[^\p{L}᾿῾῎῍῏῞῝῟]+/u, '');
  const B = { '᾿': '\u0313', '῾': '\u0314', '῎': '\u0313\u0301', '῍': '\u0313\u0300', '῏': '\u0313\u0342', '῞': '\u0314\u0301', '῝': '\u0314\u0300', '῟': '\u0314\u0342' };
  s = s.replace(/^[᾿῾῎῍῏῞῝῟]*([᾿῾῎῍῏῞῝῟])(\p{L})/u, (m, b, c) => (/[αεηιουωρ]/i.test(c.normalize('NFD')[0]) && !/[\u0313\u0314]/.test(c.normalize('NFD')) ? (c + B[b]).normalize('NFC') : c));
  s = s.replace(/[:"“”]+$/, '·').replace(/(\p{L})᾿(?=[.,·;]*$)/u, '$1’').replace(/᾿/g, '');
  return s.replace(/[^\p{L}\p{M}’΄͵.,·;-]/gu, '');
}
function readOcr(file) {
  const lines = new Map();
  for (const r of fs.readFileSync(file, 'utf8').split('\n').slice(1)) {
    const c = r.split('\t'); if (c[0] !== '5') continue; const [x, y, w, h] = c.slice(6, 10).map(Number); const k = c.slice(2, 5).join('.');
    if (!lines.has(k)) lines.set(k, []); lines.get(k).push({ raw: c[11], t: tidy(c[11]), x, y, w, h });
  }
  /* 脚注（異読欄）と柱にはアクセントが無い。3字以上の語の半分以上にアクセントか気息がある行だけを本文とみる。
     アクセントだけを行と読んだ偽の行は、字が無いので落ちる */
  const med = (a) => [...a].sort((p, q) => p - q)[a.length >> 1] || 0;
  const all = [...lines.values()].map((ws) => {
    const g = ws.filter((w) => letters(w.t).length >= 3); const acc = g.filter((w) => /[\u0300\u0301\u0308\u0313\u0314\u0342\u0345]/.test(w.t.normalize('NFD'))).length;
    const note = ws.some((w) => /\p{L}\]/u.test(w.raw)); // 脚注は「語］異読」の形。本文の角括弧は創世記の初めにだけある
    const caps = g.filter((w) => w.t === w.t.toUpperCase()).length > g.length / 2; // 柱（書名）
    return { ws, g: g.length, caps, vote: note ? -g.length : 2 * acc - g.length, yes: !note && g.length > 0 && acc / g.length >= 0.5 && (g.length >= 2 || ws.length <= 3), y: med(ws.map((w) => w.y)) };
  }).filter((l) => l.g).sort((p, q) => p.y - q.y);
  /* 本文は上、脚注は下に続く。境は、3字以上の語がアクセントの有無で1票ずつ入れて、票の差が最大になる所に1つ置く（脚注の中の、たまたまアクセントの付いた行を除く） */
  let cut = 0, best = 0, sum = 0; all.forEach((l, i) => { sum += l.vote; if (sum > best) { best = sum; cut = i + 1; } });
  const body = all.slice(0, cut).filter((l, i) => l.yes && !(i === 0 && l.caps)).map((l) => l.ws);
  const H = med(body.flat().map((w) => w.h));
  /* 左の欄外の番号：本文の左端より左に在る短い印 */
  const left = med(body.map((ws) => (ws.filter((w) => letters(w.t).length >= 2)[0] || ws[0]).x));
  const ends = body.map((ws) => Math.max(0, ...ws.filter((w) => letters(w.t).length >= 4).map((w) => w.x + w.w))).sort((p, q) => p - q); const right = ends[Math.floor(ends.length * 0.9)] || Infinity;
  const small = (w) => letters(w.t).length <= 3;
  const out = []; let carry = null;
  body.forEach((ws, n) => {
    const middle = med(ws.filter((w) => !small(w)).map((w) => w.y + w.h / 2));
    /* 右の欄外の番号と、行の上に寄った小さい字（節番号）も除く */
    const seen = ws.filter((w) => letters(w.t) && w.h > H * 0.4 && !(small(w) && w.x > right - H * 0.1 && w.x + w.w > right + H * 0.4) && !(small(w) && w.h < H * 0.7 && w.y + w.h < middle + H * 0.05) && !(w.x + w.w < left + H * 0.3 && small(w)));
    seen.forEach((w, i) => {
      const x = { t: w.t, raw: w.raw, line: n, first: i === 0, last: i === seen.length - 1, box: [w.x, w.y, w.x + w.w, w.y + w.h] };
      if (carry && i === 0) { x.t = carry.t.replace(/-+$/, '') + x.t; x.raw = carry.raw + ' ' + x.raw; x.box2 = carry.box; carry = null; }
      if (i === seen.length - 1 && /-$/.test(x.t)) { carry = x; return; }
      x.t = x.t.replace(/-/g, ''); if (letters(x.t)) out.push(x);
    });
  });
  if (carry) { carry.t = carry.t.replace(/-+$/, ''); out.push(carry); }
  const lineBox = body.map((ws) => { const g = ws.filter((w) => letters(w.t)); const b = g.length ? g : ws; const m = med(b.map((w) => w.y + w.h / 2)); return [Math.min(...b.map((w) => w.x)), m - H, Math.max(...b.map((w) => w.x + w.w)), m + H].map(Math.round); });
  return { words: out, lineBox };
}

/* ── 整列と比較 ── */
function sim(a, b) { // 字だけの近さ 0〜1
  if (a === b) return 1; const n = a.length, m = b.length; if (!n || !m || Math.min(n, m) / Math.max(n, m) < 0.45) return 0;
  let p = Array.from({ length: m + 1 }, (_, i) => i);
  for (let i = 1; i <= n; i++) { const q = [i]; for (let j = 1; j <= m; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; }
  return 1 - p[m] / Math.max(n, m);
}
/* 語の並び a（データか、読んだ形）と OCR の並び o を順に結ぶ。戻り値：a の添字 → o の添字か -1 */
function align(a, o) {
  const n = a.length, m = o.length, W = m + 1; const A = a.map((w) => letters(w.form)), O = o.map((w) => letters(w.t));
  const G = new Float32Array((n + 1) * W), F = new Uint8Array((n + 1) * W); const memo = new Map();
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    const k = A[i - 1] + ' ' + O[j - 1]; let s = memo.get(k); if (s === undefined) memo.set(k, s = sim(A[i - 1], O[j - 1]));
    const p = i * W + j; const d = s >= 0.5 ? G[p - W - 1] + (s === 1 ? 1.6 : s * 1.2) + (F[p - W - 1] === 1 ? 0.5 : 0) : -1e9;
    if (d > G[p - W] && d > G[p - 1]) { G[p] = d; F[p] = 1; } else if (G[p - W] >= G[p - 1]) { G[p] = G[p - W]; F[p] = 2; } else { G[p] = G[p - 1]; F[p] = 3; }
  }
  const r = new Array(n).fill(-1); let i = n, j = m;
  while (i && j) { const f = F[i * W + j]; if (f === 1) { r[--i] = --j; } else if (f === 2) i--; else j--; }
  return r;
}
/* その頁に在る語の範囲：前後8語のうち5語以上が結ばれている所の、最初から最後まで */
function extent(r) {
  let lo = -1, hi = -1; const n = r.length; const dense = (i, s) => { let c = 0, t = 0; for (let k = 0; k < 8 && r[i + s * k] !== undefined; k++) { t++; if (r[i + s * k] >= 0) c++; } return c >= Math.min(5, t); };
  for (let i = 0; i < n && lo < 0; i++) if (r[i] >= 0 && dense(i, 1)) lo = i;
  for (let i = n - 1; i >= 0 && hi < 0; i--) if (r[i] >= 0 && dense(i, -1)) hi = i;
  return lo < 0 || hi < lo ? null : [lo, hi];
}

/* 綴りの規則。画像を使わずに拾える誤りの候補（正しい語も含む） */
const TONELESS = new Set('ο η οι αι ωσ ου ουκ ουχ ουκι εν εισ εκ εξ ει'.split(' '));
const ENCLITIC = new Set('με μου μοι σε σου σοι τισ τι τινα τινοσ τινι τινεσ τινασ τινων τισιν τε γε ποτε πωσ που περ τοι ειμι εστιν εστι εσμεν εστε εισιν εισι φημι φησιν φησι φασιν'.split(' '));
function rules(w, next) {
  const out = []; const f = w.form.normalize('NFD'); const s = letters(w.form); const first = /^\p{L}/u.exec(f);
  if (/΄|͵/.test(w.form) || !first || /^\p{Lu}{2}/u.test(w.form)) return out;
  if (/[^\p{Script=Greek}\p{M}’]/u.test(w.form) || /\u0323|[\u0590-\u05ff]/.test(f)) out.push('ギリシア文字でない印');
  const head = /^(?:αι|ει|οι|υι|αυ|ευ|ου|ηυ|[αεηιουωρ])[\u0300-\u0345]*/iu.exec(f); const br = (f.match(/[\u0313\u0314]/g) || []).length;
  if (head && !/[\u0313\u0314]/.test(head[0]) && !/^[αεηο][\u0300\u0301\u0342]?[ιυ]\u0308/iu.test(f) && !/^.[\u0300-\u0345]*[ιυ][\u0300-\u0345]*[\u0313\u0314]/iu.test(f)) out.push('語頭の母音に気息が無い');
  if (br > 1 || (br && !head)) out.push('語中の気息');
  const acc = (f.match(/[\u0300\u0301\u0342]/g) || []).length;
  if (!acc && !TONELESS.has(s) && !ENCLITIC.has(s) && !/’$/.test(w.form)) out.push('アクセントが無い');
  if (acc > 1 && !(next && ENCLITIC.has(letters(next.form)))) out.push('アクセントが2つ');
  const end = /([\u0300\u0301])\u0345?[νσςρξψκ]?$/u.exec(f);
  if (end && end[1] === '\u0300' && punct(w.after)) out.push('句読点の前の重アクセント');
  if (end && end[1] === '\u0301' && acc === 1 && !w.after && next && !ENCLITIC.has(letters(next.form)) && !['τισ', 'τι'].includes(s) && !/^\p{Lu}/u.test(next.form)) out.push('文中の語末の鋭アクセント');
  if (/ς\p{L}|σ$/u.test(w.form.normalize('NFC'))) out.push('ς と σ');
  return out;
}

/* OCR が1語を2つに割った所は、つなぐと今の語に近づくならつなぐ。使った切れ端は「抜けの疑い」に出さない */
function join(words, ocrWords, r) {
  const out = ocrWords.map((w) => ({ ...w })); const used = new Set(r.filter((x) => x >= 0));
  r.forEach((o, k) => {
    if (o < 0) return; const a = letters(words[k].form);
    for (const [p, q, x] of [[o - 1, o, o - 1], [o, o + 1, o + 1]]) {
      if (!out[x] || used.has(x) || out[x].line !== out[o].line || out[x].gone) continue; const t = out[p].t + out[q].t;
      if (sim(a, letters(t)) > sim(a, letters(out[o].t))) { const u = out[p].box, v = out[q].box; out[o] = { ...out[o], t: t.normalize('NFC'), box: [Math.min(u[0], v[0]), Math.min(u[1], v[1]), Math.max(u[2], v[2]), Math.max(u[3], v[3])] }; out[x].gone = true; }
    }
  });
  return out;
}

/* 1頁の比較。words=[{at,i,form,after}] → { lo, hi, items:[{kind,k,ocr,line,box}] } */
function compare(words, page) {
  const r = align(words, page.words); page = { ...page, words: join(words, page.words, r) }; const e = extent(r); if (!e) return null; const [lo, hi] = e; const items = [];
  let prev = -1; // 頁の頭と終わりの余分な語（頁の変わり目の抜け）も挙げる
  const real = (x) => !x.gone && (letters(x.t).length >= 2 || /[\u0300-\u0345]/.test(x.t.normalize('NFD')));
  const near = (k) => { for (let d = 1; d < 40; d++) for (const x of [k - d, k + d]) if (x >= lo && x <= hi && r[x] >= 0) return page.words[r[x]]; };
  for (let k = lo; k <= hi; k++) {
    const w = words[k];
    if (r[k] < 0) { const o = near(k); items.push({ kind: 'OCRに無い', k, ocr: '', line: o.line, box: o.box }); } else {
      const extra = page.words.slice(prev + 1, r[k]).filter(real);
      if (extra.length) items.push({ kind: '抜けの疑い', k, gap: true, ocr: extra.map((x) => x.t).join(' '), line: extra[0].line, box: extra[0].box });
      const o = { ...page.words[r[k]] }; prev = r[k]; const a = core(w.form);
      if (/’$/.test(o.t) && !/’$/.test(a)) o.t = page.words[r[k]].t = o.t.replace(/’$/, '·'); // 中黒を省略の印と読む癖
      let b = core(o.t); if (w.i === 0 && b !== a && b.endsWith(a) && b.length - a.length <= 2) { b = a; o.t = page.words[r[k]].t = o.t.slice(o.t.indexOf(a)); } // 節の頭：小さい節番号を字と読んだもの
      const kind = a === b ? (punct(w.after) === punct(o.t) ? null : '句読点') : letters(a) === letters(b) ? '記号' : '字';
      if (kind) items.push({ kind, k, ocr: o.t, line: o.line, box: o.box });
    }
    const q = rules(w, words[k + 1]); if (q.length) { const o = r[k] >= 0 ? page.words[r[k]] : near(k); items.push({ kind: '規則', k, ocr: q.join('・'), line: o.line, box: o.box }); }
  }
  const tail = page.words.slice(prev + 1).filter(real); if (tail.length) items.push({ kind: '抜けの疑い', k: hi, gap: true, tail: true, ocr: tail.map((x) => x.t).join(' '), line: tail[0].line, box: tail[0].box });
  return { lo, hi, r, items, words: page.words };
}
const verseWords = (list) => list.flatMap(({ at, v }) => v.w.map((w, i) => ({ at, i, form: w[0], after: w[1], pre: w[5] || '' })));

/* ── 表の読み書き ── */
const tsv = (f, rows) => fs.writeFileSync(f, rows.map((r) => r.join('\t')).join('\n') + '\n');
const READ_HEAD = ['節', '頁', '元のハッシュ', '印刷版の形', '残り'];
function readTable(file) {
  const [h, ...rows] = fs.readFileSync(file, 'utf8').replace(/\n+$/, '').split('\n').map((l) => l.split('\t'));
  if (h.slice(0, 4).join() !== READ_HEAD.slice(0, 4).join()) throw new Error('read.tsv の見出しの行が違う');
  return rows.map(([at, page, base, text, left]) => ({ at, page, base, text: (text || '').trim(), left: (left || '').trim() }));
}
/* 読んだ形 → 語。'=' は今のデータのとおり、'?' と空は未読 */
function wordsOf(row, get) {
  const v = get(row.at); if (!v) throw new Error('節が無い ' + row.at);
  if (row.text === '=') { if (COL.hash(COL.verseText(v)) !== row.base) throw new Error(`「=」と書いた後にデータが変わっている ${row.at}`); return verseWords([{ at: row.at, v }]); }
  if (!row.text || row.text === '?') return null;
  return row.text.normalize('NFC').replace(/[\u02b9\u0374]/g, '΄').replace(/\u0387/g, '·').replace(/\u037e/g, ';').replace(/['\u02bc\u1fbd]/g, '’').split(/\s+/).map((t, i) => {
    const m = /^([(]?)(͵?[\p{Script=Greek}\p{M}’]+΄?)([.,·;:!)-]*)$/u.exec(t); if (!m) throw new Error(`語の形でない ${row.at}「${t}」（節の番号や脚注は書かない）`);
    return { at: row.at, i, form: m[2], pre: m[1], after: m[3] };
  });
}
/* 抜けの疑いが節の頭の語の前にあるときは、どちらの節かを決めずに両方を書く */
const placeOf = (words, x) => { const w = words[x.k], b = x.gap && !x.tail && words[x.k - 1]; return b && b.at !== w.at ? `${b.at} の終わりか ${w.at} の初め` : w.at; };
const side = (x) => (x.tail ? '（この語の後）' : '（この語の前）');
const lineOf = (w) => (w.pre || '') + w.form + w.after;

/* ── 命令 ── */
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const need = (n) => { const x = arg(n); if (!x) { console.error('要る引数：--' + n + '（README.md「印刷版との照合」）'); process.exit(2); } return x; };
const pagesOf = (s) => s.split(',').flatMap((x) => { const [a, z] = x.split('-').map(Number); if (!a || (z && z < a)) throw new Error('頁の書き方 ' + x); return Array.from({ length: (z || a) - a + 1 }, (_, i) => a + i); });
const pageFile = (work, vol, p) => path.join(work, `${vol}.${p}`);

async function prep() {
  const vol = need('vol'), work = path.resolve(need('work')), tei = need('tei'); const V = VOLS[vol]; const pages = pagesOf(need('pages'));
  if (!path.relative(path.join(__dirname, '../..'), work).startsWith('..')) throw new Error('--work はリポジトリの外に置く（画像を入れないため）');
  fs.mkdirSync(work, { recursive: true });
  const item = arg('item', V.item), leaf = +arg('leaf', V.leaf); const half = [];
  /* 別の本（--item）の画像は、主スキャンの画像と混ざらないように別の --work で取る */
  const mark = path.join(work, 'item.txt'); if (fs.existsSync(mark) && fs.readFileSync(mark, 'utf8') !== item) throw new Error('この --work は別の本の画像が入っている'); fs.writeFileSync(mark, item);
  await pool(pages, 3, async (p) => { if (await fetchPage(item, p + leaf, pageFile(work, vol, p) + '.jpg') > 1) half.push(p); });
  await pool(pages, 4, (p) => ocr(pageFile(work, vol, p) + '.jpg', pageFile(work, vol, p)));
  const flags = [], crops = [], fail = [], pageOf = new Map(), inside = new Map(); let total = 0;
  let before = null; // 前の頁の比較。続く頁の間で、どちらの頁の OCR とも結べなかった語（頁の終わりの行の読み落とし）も数に入れて挙げる
  for (const p of pages) {
    const list = pageVerses(vol, p, tei); const words = verseWords(list); const pg = readOcr(pageFile(work, vol, p) + '.tsv'); const c = words.length ? compare(words, pg) : null;
    if (!c) { fail.push(p); before = null; continue; }
    total += c.hi - c.lo + 1;
    if (before && before.p === p - 1) {
      const f = words[c.lo], z = before.words.findIndex((w) => w.at === f.at && w.i === f.i);
      if (z > before.c.hi && z - before.c.hi <= 60) for (let k = before.c.hi + 1; k < z; k++) { const { at, i, form, after } = before.words[k]; total++; if (!pageOf.has(at)) pageOf.set(at, []); for (const q of [p - 1, p]) if (!pageOf.get(at).includes(q)) pageOf.get(at).push(q); if (!inside.has(at)) inside.set(at, new Set()); inside.get(at).add(i); flags.push([`${vol}.${p - 1}`, at, i + 1, 'OCRに無い', form + after, '（頁の変わり目）', '']); }
    }
    before = { p, c, words };
    for (let k = c.lo; k <= c.hi; k++) { const { at, i } = words[k]; if (!pageOf.has(at)) pageOf.set(at, []); if (!pageOf.get(at).includes(p)) pageOf.get(at).push(p); if (!inside.has(at)) inside.set(at, new Set()); inside.get(at).add(i); }
    for (const x of c.items) { const w = words[x.k]; flags.push([`${vol}.${p}`, placeOf(words, x), w.i + 1, x.kind, x.gap ? side(x) + w.form : w.form + w.after, x.ocr, x.line + 1]); }
    /* 読む画像：本文の行だけを、上下の半分に分ける（1行重ねる）。OCR が頭や終わりの行を落としても画像には入るように、上下に約2行ずつ余分を付ける */
    const LH = pg.lineBox[0][3] - pg.lineBox[0][1]; const n = pg.lineBox.length, mid = Math.ceil(n / 2); const X0 = Math.min(...pg.lineBox.map((b) => b[0])) - 90, X1 = Math.max(...pg.lineBox.map((b) => b[2])) + 60;
    [[0, mid], [Math.max(0, mid - 1), n - 1]].forEach(([a, z], h) => crops.push({ src: pageFile(work, vol, p) + '.jpg', out: `${pageFile(work, vol, p)}-${h ? '下' : '上'}.png`, box: [X0, pg.lineBox[a][1] - (h ? 25 : LH * 3), X1, pg.lineBox[z][3] + (h ? LH * 3 : 25)], scale: half.includes(p) ? 1.6 : 0.8 }));
  }
  execFileSync('python3', ['-I', path.join(__dirname, 'collate-crop.py')], { input: JSON.stringify(crops) });
  tsv(path.join(work, 'flags.tsv'), [['頁', '節（今のデータ）', '語の番号', '種類', '今のデータ', 'OCR・規則', '行'], ...flags]);
  const get = COL.loader(); const done = new Set(COL.read().map((r) => r.at)); const file = path.join(work, 'read.tsv'); const old = new Map(fs.existsSync(file) ? readTable(file).map((r) => [r.at, r]) : []); const edge = [], filled = [];
  for (const [at, ps] of pageOf) {
    const v = get(at); if (v.base) { filled.push(at); continue; }
    if (inside.get(at).size < v.w.length) { edge.push(at); continue; }
    if (!old.has(at)) old.set(at, { at, page: `${vol}.${ps[0]}${ps.length > 1 ? '-' + ps[ps.length - 1] : ''}`, base: COL.hash(COL.verseText(v)), text: '?', left: '' });
  }
  tsv(file, [READ_HEAD, ...[...old.values()].map((r) => [r.at, r.page, r.base, r.text, r.left])]);
  const count = {}; const uniq = new Set(); for (const f of flags) { count[f[3]] = (count[f[3]] || 0) + 1; if (f[3] !== '規則' && f[3] !== '抜けの疑い') uniq.add(f[0] + f[1] + ' ' + f[2]); }
  console.log(`頁 ${pages.length}、本文の語 ${total}、OCR と違う語 ${uniq.size}（${(100 * uniq.size / total).toFixed(1)}%）`);
  console.log(Object.entries(count).sort((a, b) => RANK[a[0]] - RANK[b[0]]).map(([k, n]) => `  ${k} ${n}`).join('\n'));
  console.log(`読む節 ${old.size}（うち照合の一覧に在る節 ${[...old.keys()].filter((a) => done.has(a)).length}）→ ${file}`);
  if (edge.length) console.log(`頁の端で切れる節（隣の頁も取ると表に入る）：${edge.join('、')}`);
  if (filled.length) console.log(`GLAUx で補った節（電子化に無い。表に入れない）：${filled.join('、')}`);
  if (half.length) console.log(`原寸が取れず、半分の大きさで取った頁：${half.join('、')}`);
  if (fail.length) { console.log(`本文と結べなかった頁（画像を見て確かめる）：${fail.join('、')}`); process.exitCode = 1; }
}

function check() {
  const work = path.resolve(need('work')); const file = arg('read', path.join(work, 'read.tsv')); const get = COL.loader(); const rows = readTable(file);
  const unread = rows.filter((r) => !r.text || r.text === '?').map((r) => r.at); const read = rows.filter((r) => r.text && r.text !== '?');
  const words = new Map(read.map((r) => [r.at, wordsOf(r, get)])); const byPage = new Map();
  for (const r of rows) { const [vol, ps] = r.page.split('.'); const [a, z] = ps.split('-').map(Number); for (let p = a; p <= (z || a); p++) { const k = vol + '.' + p; if (!byPage.has(k)) byPage.set(k, []); byPage.get(k).push(r.at); } }
  const out = [], crops = [], agreed = [], seen = new Set(); let n = 0; fs.rmSync(path.join(work, 'check'), { recursive: true, force: true }); fs.mkdirSync(path.join(work, 'check'), { recursive: true });
  for (const [k, ats] of byPage) {
    if (!ats.some((a) => words.has(a))) continue; const base = path.join(work, k); const pg = readOcr(base + '.tsv'); const half = fs.existsSync(base + '.jpg.half');
    const dataOf = (a) => verseWords([{ at: a, v: get(a) }]);
    const now = ats.flatMap((a) => words.get(a) || dataOf(a)); const was = ats.flatMap(dataOf);
    const C = compare(now, pg), D = compare(was, pg); if (!C || !D) { out.push([k, ats[0], '', '', '', '', '本文と結べない', '']); continue; }
    /* 今のデータの側：同じ OCR の語に当たるデータの語。読みが変えた語を見分ける */
    const wasBy = new Map(); D.r.forEach((o, i) => { if (o >= 0 && i >= D.lo && i <= D.hi) wasBy.set(o, was[i]); });
    const same = (a, b) => a && b && core(a.form) === core(b.form) && a.after === b.after;
    for (let i = C.lo; i <= C.hi; i++) seen.add(now[i].at + ' ' + now[i].i);
    for (let i = C.lo; i <= C.hi; i++) if (C.r[i] >= 0 && words.has(now[i].at)) { const o = C.words[C.r[i]], d = wasBy.get(C.r[i]); if (!same(now[i], d) && core(now[i].form) === core(o.t) && punct(now[i].after) === punct(o.t)) agreed.push(now[i].at); }
    for (const x of C.items) {
      const w = now[x.k]; if (!words.has(w.at)) continue; const o = C.r[x.k]; const d = o >= 0 ? wasBy.get(o) : null; const kept = o < 0 ? was.some((y) => y.at === w.at && y.i === w.i && same(y, w)) : same(w, d);
      const ocrIsData = d && o >= 0 && core(d.form) === core(C.words[o].t) && punct(d.after) === punct(C.words[o].t);
      const why = x.kind === '規則' ? '読んだ形が綴りの規則に当たる' : x.gap ? 'OCR に余分な語がある（語の抜けの見落としか）' : kept ? '今のデータのままと読んだが OCR が違う（見落としか、OCR の誤り）' : ocrIsData ? '読みだけが違う（データと OCR は同じ）' : '読み・データ・OCR が違う';
      const img = `check/${String(++n).padStart(4, '0')}.png`;
      out.push([k, placeOf(now, x), w.i + 1, x.kind, d ? d.form + d.after : '', (x.gap ? side(x) : '') + lineOf(w), x.ocr, why, img]);
      const [x0, y0, x1, y1] = x.box; const m = half ? 60 : 120; crops.push({ src: base + '.jpg', out: path.join(work, img), box: [x0 - m * 3, y0 - m / 2, x1 + m * 3, y1 + m / 2], scale: half ? 3 : 1.5 });
    }
  }
  for (const r of read) for (const w of words.get(r.at)) if (!seen.has(w.at + ' ' + w.i)) out.push([r.page, w.at, w.i + 1, 'OCRに無い', '', lineOf(w), '', 'OCR と結べない（頁の端の行。頁の画像で確かめる）', '']);
  if (crops.length) execFileSync('python3', ['-I', path.join(__dirname, 'collate-crop.py')], { input: JSON.stringify(crops) });
  tsv(path.join(work, 'check.tsv'), [['頁', '節', '語の番号', '種類', '今のデータ', '読んだ形', 'OCR・規則', '見直す理由', '画像'], ...out]);
  let changed = 0; for (const [a, ws] of words) if (ws.map(lineOf).join(' ') !== COL.verseText(get(a))) changed++;
  console.log(`読んだ節 ${read.length}（データと違う節 ${changed}）、未読 ${unread.length}`);
  console.log(`読みが直した語のうち OCR も同じ形 ${agreed.length}。見直す所 ${out.length} → ${path.join(work, 'check.tsv')}`);
  const c = {}; for (const r of out) c[r[7]] = (c[r[7]] || 0) + 1; for (const [k, v] of Object.entries(c)) console.log(`  ${k} ${v}`);
  if (unread.length) { console.log('未読の節：' + unread.slice(0, 20).join('、') + (unread.length > 20 ? ' ほか' : '')); process.exitCode = 1; }
}

function done() {
  const file = arg('read') || path.join(path.resolve(need('work')), 'read.tsv'); const queue = '#' + need('queue').replace(/^#/, ''); const get = COL.loader(); const list = new Map(COL.read().map((r) => [r.at, r])); let add = 0; const bad = [], unread = [];
  for (const r of readTable(file)) {
    const ws = wordsOf(r, get); if (!ws) { unread.push(r.at); continue; } const now = COL.verseText(get(r.at)); const want = ws.map(lineOf).join(' ');
    if (r.text !== '=' && now !== want) { bad.push(`${r.at}\n  データ：${now}\n  読み　：${want}`); continue; }
    const o = list.get(r.at); list.set(r.at, { at: r.at, page: r.page, hash: COL.hash(now), queue: o && !o.queue.split(',').includes(queue) ? o.queue + ',' + queue : o ? o.queue : queue, left: r.left }); add++;
  }
  COL.write([...list.values()]); console.log(`照合の一覧に入れた節 ${add}、一覧の節 ${list.size}`);
  if (unread.length) console.log(`未読で入れなかった節 ${unread.length}：${unread.slice(0, 20).join('、')}`);
  if (bad.length) { console.log(`データが読みと違うので入れなかった節 ${bad.length}\n${bad.join('\n')}`); process.exitCode = 1; }
}

module.exports = { VOLS, pageVerses, readOcr, compare, verseWords, rules, core, letters, punct, fetchPage, ocr, pool, tidy };
if (require.main === module) {
  const f = { prep, check, done }[process.argv[2]];
  if (!f) { console.error('使い方：collate.cjs prep|check|done …（README.md「印刷版との照合」）'); process.exit(2); }
  Promise.resolve().then(f).catch((e) => { console.error(e.message); process.exit(1); });
}
