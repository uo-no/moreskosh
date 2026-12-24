#!/usr/bin/env node
'use strict';
/*
 * 節対応の規則 verse-rules.json を作る（キュー #756）。
 *   node scripts/lxx-swete/derive-rules.cjs <tlg0527 の TEI フォルダ> <TVTMS のファイル> <GLAUx の xml フォルダ> [--audit]
 *
 * TVTMS（STEPBible.org, CC BY 4.0）の凝縮表は、節の付け方が分かれる区間ごとに
 * 英語・ヘブライ語・ラテン語・ギリシア語（複数の版）の列を持つ。区間ごとに、
 * どのギリシア語の列が Swete の節番号に合うかを実データで選ぶ：
 *   (1) その列の節が Swete に在ること  (2) 対応する節に同じ固有名詞・名詞が出ること
 * 区間の外は同じ番号。Swete の電子化に節番号の印が無く、隣の節に文が入っている節は、
 * GLAUx の同じ番号の節の語がどの節に整列したかで見つける（merged）。
 * 選んだ結果だけを、範囲に縮めた規則として書き出す。TVTMS の元の表は再配布しない。
 * 日本語訳の節番号は口語訳（JA1955）。文語訳も同じ番号。
 */
const fs = require('fs');
const path = require('path');
const { BOOKS, keyAll, glauxPath, readGlaux } = require('./lib.cjs');
const { loadSwete, readLexicon } = require('./swete.cjs');
const { ranges, outBook } = require('./verses.cjs');
const HAND = require('./verse-hand.json');
const ROOT = path.join(__dirname, '../..');
const [teiDir, tvtms, glauxDir] = process.argv.slice(2);

const B3 = { Gen: 'GEN', Exo: 'EXO', Lev: 'LEV', Num: 'NUM', Deu: 'DEU', Jos: 'JOS', Jdg: 'JDG', Rut: 'RUT', '1Sa': '1SA', '2Sa': '2SA', '1Ki': '1KI', '2Ki': '2KI', '1Ch': '1CH', '2Ch': '2CH', Ezr: 'EZR', Neh: 'NEH', Est: 'EST', Job: 'JOB', Psa: 'PSA', Pro: 'PRO', Ecc: 'ECC', Sng: 'SNG', Isa: 'ISA', Jer: 'JER', Lam: 'LAM', Ezk: 'EZK', Dan: 'DAN', Hos: 'HOS', Jol: 'JOL', Amo: 'AMO', Oba: 'OBA', Jon: 'JON', Mic: 'MIC', Nam: 'NAH', Hab: 'HAB', Zep: 'ZEP', Hag: 'HAG', Zec: 'ZEC', Mal: 'MAL' };

/* 照合に使う名：ギリシア語（発音記号なし）の語頭 → 口語訳の表記 */
const NAMES = [['δαυ', 'ダビデ'], ['μωυσ|μωσ', 'モーセ'], ['ισραηλ', 'イスラエル'], ['ιερουσαλ', 'エルサレム'], ['φαραω', 'パロ'], ['ιωσηφ', 'ヨセフ'], ['ιακωβ', 'ヤコブ'], ['αβρα', 'アブラ'], ['ισαακ', 'イサク'], ['ααρων', 'アロン'], ['ιουδα', 'ユダ'], ['σαμουηλ', 'サムエル'], ['σαουλ', 'サウル'], ['σαλωμων', 'ソロモン'], ['βαβυλων', 'バビロン'], ['αιγυπτ', 'エジプト'], ['σειων', 'シオン'], ['λευει', 'レビ'], ['λαβαν', 'ラバン'], ['ηλειου', 'エリヤ'], ['ιερεμια', 'エレミヤ'], ['εζεκι', 'ヒゼキヤ'], ['ιωβ', 'ヨブ'], ['εφραιμ', 'エフライム'], ['μωαβ', 'モアブ'], ['ασσουρ|ασσυρι', 'アッスリヤ'], ['εδωμ|ιδουμα', 'エドム'], ['χαναα', 'カナン'], ['βενιαμ', 'ベニヤミン'], ['μανασση', 'マナセ'], ['σαμαρ', 'サマリヤ'], ['γαλααδ', 'ギレアデ'], ['ναβουχ', 'ネブカデ'], ['ιορδαν', 'ヨルダン'], ['δαμασκ', 'ダマスコ'], ['ιωαβ', 'ヨアブ'], ['αβεσσαλ', 'アブサロム'], ['αχααβ', 'アハブ'], ['ιεροβοαμ', 'ヤラベアム'], ['σεδεκι', 'ゼデキヤ'], ['δανιηλ', 'ダニエル'], ['εσθηρ', 'エステル'], ['αμαν$', 'ハマン'], ['μαρδοχ', 'モルデカイ'], ['χαλδ', 'カルデヤ'], ['αρνι|προβατ', '羊'], ['αργυρ', '銀'], ['χρυσ', '金'], ['υδωρ|υδατ', '水'], ['πυρ$|πυροσ$|πυρι$', '火'], ['βασιλε', '王'], ['ιερε', '祭司'], ['ουραν', '天'], ['αιμα', '血'], ['οινο', 'ぶどう酒'], ['ημερα', '日'], ['αρτο', 'パン'], ['πολι|πολε', '町'], ['οικο', '家'], ['γυναικ|γυνη', '女|妻'], ['υιο|υιε|υιω', '子'], ['αμπελ', 'ぶどう'], ['θυγατ', '娘'], ['σοφ', '知恵|知者|賢'], ['αφρ', '愚か'], ['δικαι', '正し|義'], ['ασεβ', '悪し'], ['πτωχ|πεν[ηι]', '貧し'], ['πλουσ|πλουτ', '富'], ['καρδ', '心'], ['οφθαλμ', '目'], ['χειλ', 'くちびる'], ['γλωσσ', '舌'], ['λεων|λεοντ', 'しし'], ['ορο[συ]|ορη|ορε', '山'], ['θαλασσ', '海']]
  .map(([g, j]) => [new RegExp('(^|\\s)(' + g.replace(/\$/g, '(?=\\s|$)') + ')'), new RegExp(j)]);
const agree = (g, j) => { let a = 0, n = 0; for (const [x, y] of NAMES) { const p = x.test(g), q = y.test(j); if (p || q) { n++; if (p && q) a++; } } return [a, n]; };

/* Swete（書 → 章:節 → 発音記号なしの本文） */
const G = {}; const GL = {}; // GL：書 → GLAUx の節（番号は GLAUx のまま）→ [語数, Swete の節 → 整列した語数]
const lexicon = readLexicon(glauxDir);
for (const b of BOOKS) {
  if (!b.tei || b.code === 'NEH') continue;
  const d = loadSwete(b, { tei: teiDir, glaux: glauxDir }, lexicon);
  for (const e of d.verses) {
    const [code, ch] = outBook(b.code, e.ch);
    (G[code] = G[code] || new Map()).set(ch + ':' + e.v, e.words.map((w) => keyAll(w.form)).join(' '));
  }
  for (const w of d.glaux) {
    const [code, ch] = outBook(b.code, w.ch); const m = GL[code] = GL[code] || new Map(); const k = ch + ':' + w.v;
    if (!m.has(k)) m.set(k, [0, new Map()]); const x = m.get(k); x[0]++;
    if (w.hit) { const [c, v] = w.hit.v.split('.'); const t = outBook(b.code, c)[1] + ':' + v; x[1].set(t, (x[1].get(t) || 0) + 1); }
  }
}
{ // 伝道者の書は GLAUx の本文を使う
  G.ECC = new Map();
  for (const w of readGlaux(glauxPath(glauxDir, BOOKS.find((b) => b.code === 'ECC').glaux)).words) { const k = w.ch + ':' + w.v; G.ECC.set(k, (G.ECC.get(k) || '') + ' ' + keyAll(w.form)); }
}
/* 口語訳（節番号は compare-ruler が正） */
const J = {};
for (const b of BOOKS) {
  const m = J[b.code] = new Map();
  const r = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/data/compare-ruler/JA1955', b.code + '.json'), 'utf8')).chapters;
  for (const c of Object.keys(r)) {
    const t = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/translations/JA1955', b.code, c + '.json'), 'utf8')).verses;
    for (const v of Object.keys(r[c])) m.set(c + ':' + v, t[v] || '');
  }
}
/* 口語訳が番号を欠く節（次の節とまとめて訳している。例：イザヤ4:3は4:4に入る）。番号があるものとして対応を求め、最後に次の節へ付け替える */
const jaMerged = {};
for (const b of Object.keys(J)) {
  const m = new Map(); let ch = '', p = 0;
  for (const [k, t] of J[b]) {
    const [c, v] = k.split(':'); if (c !== ch) { ch = c; p = 0; }
    for (let i = p + 1; i < +v; i++) { m.set(c + ':' + i, ''); jaMerged[b + ' ' + c + ':' + i] = b + ' ' + k; }
    m.set(k, t); p = +v;
  }
  J[b] = m;
}
const real = (r) => { const t = jaMerged[r[0] + ' ' + r[1]]; return t ? [r[0], t.split(' ')[1], r[2], r[3]] : r; };

/* TVTMS のセル → 節の並び */
function cell(s) {
  const ab = /^Absent\s*(?:\[=\+?(.*)\])?/.exec(s);
  if (ab && !ab[1]) return { refs: [], absent: true };
  const c = ab ? ab[1] : s.replace(/\[.*?\]/g, '').trim();
  const m = /^([1-4A-Z][A-Za-z0-9]{2})\.(.*)$/.exec(c);
  if (!m || !B3[m[1]]) return { refs: [] };
  const refs = []; let ch = null;
  for (let p of m[2].split(/[;,]/).map((x) => x.trim())) {
    const q = /^(\d+):(.*)$/.exec(p); if (q) { ch = q[1]; p = q[2]; }
    let k;
    if (/^\d+\.\d+(-\d+)?$/.test(p)) refs.push([B3[m[1]], ch + ':' + parseInt(p, 10)]);
    else if ((k = /^(\d+)(?:-(\d+)(?:\.\d+)?)?$/.exec(p))) for (let i = +k[1]; i <= +(k[2] || k[1]); i++) refs.push([B3[m[1]], ch + ':' + i]);
    else return { refs: [] };
  }
  return { refs };
}
const secs = []; let cur = null;
const lines = fs.readFileSync(tvtms, 'utf8').split('\n').map((l) => l.replace(/"/g, ''));
for (const l of lines.slice(lines.findIndex((x) => x.startsWith('#DataStart(Condensed)')), lines.findIndex((x) => x.startsWith('#DataStart(Expanded)')))) {
  const c = l.split('\t').map((x) => x.trim());
  if (l.startsWith('$')) { cur = B3[c[0].slice(1, 4)] && c[0].slice(1, 4) !== 'Psa' ? { id: c[0].slice(1), cols: c.slice(1).filter(Boolean), rows: [] } : null; if (cur) secs.push(cur); continue; }
  if (cur && c.some(Boolean) && c[0] !== ',' && !c[0].startsWith('TEST')) cur.rows.push(c);
}

const lxx = []; const heb = []; const chosen = []; // [書, 口語訳, 相手の書, 相手の節]
const taken = new Set(), takenH = new Set();
for (const s of secs) {
  const pairs = (i) => s.rows.flatMap((r) => {
    const e = cell(r[1] || ''), g = cell(r[1 + i] || '');
    return e.refs.map((x, k) => [x, g.refs.length ? g.refs[Math.min(k, g.refs.length - 1)] : null, g.absent])
      .concat(e.refs.length === 1 ? g.refs.slice(1).map((y) => [e.refs[0], y]) : []);
  }).filter(([x]) => J[x[0]].has(x[1]));
  let best = null;
  s.cols.forEach((name, i) => {
    let ok = 0, miss = 0, a = 0, n = 0;
    for (const [x, y, absent] of pairs(i)) {
      if (!y) { if (!absent) miss++; continue; }
      const gt = G[y[0]] && G[y[0]].get(y[1]);
      if (gt === undefined) { miss++; continue; }
      ok++; const q = agree(gt, J[x[0]].get(x[1])); a += q[0]; n += q[1];
    }
    const score = ok - miss + 2 * a - (n - a) + (/^Greek/.test(name) ? 0.5 : 0);
    if (!best || score > best.score) best = { i, name, score, ok, miss, a, n };
  });
  if (!best || !best.ok) continue;
  chosen.push(`${s.id}\t${best.name}\t節 ${best.ok}/${best.ok + best.miss}\t名 ${best.a}/${best.n}`);
  for (const [x, y] of pairs(best.i)) { taken.add(x.join(' ')); if (y) lxx.push([x[0], x[1], y[0], y[1]]); }
  const h = s.cols.indexOf('Hebrew');
  if (h >= 0) for (const [x, y] of pairs(h)) { takenH.add(x.join(' ')); if (y) heb.push([x[0], x[1], y[0], y[1]]); }
}

/* 詩篇：篇の対応は七十人訳の数え方で決まり、節のずれは題字を1〜2節に数えるかで決まる（最後の節番号の差で実測） */
const last = (m, c) => Math.max(...[...m.keys()].filter((k) => k.startsWith(c + ':')).map((k) => parseInt(k.split(':')[1], 10)));
const titles = {}; // Swete の篇 → 題字が占める節数
const HEB = {}; // ヘブライ語の題字の節数。TVTMS の詩篇の表の Hebrew 列（Title の行）から
{
  let ps = null; const at = lines.findIndex((x) => x.startsWith('#DataStart(Condensed)'));
  for (const l of lines.slice(at)) {
    if (l.startsWith('#DataStart(Expanded)')) break;
    if (l.startsWith('$')) { ps = l.startsWith('$Psa'); continue; }
    if (!ps) continue;
    const c = l.split('\t').map((x) => x.trim()); const t = /^Psa\.(\d+):Title$/.exec(c[1] || '');
    if (t) { const m = /^Psa\.\d+:1(?:-(\d+))?$/.exec(c[2] || ''); HEB[t[1]] = m ? +(m[1] || 1) : 0; }
  }
}
const JOINED = new Set([12, 46, 91]); // Swete が終わりの2節を1つにまとめている篇（ほかで差が食い違ったら止める）
const psRef = (k) => { const r = lxx.find((x) => x[0] === 'PSA' && x[1] === k); return r && r[3]; };
const psa = (sw, ja, from, to, shift) => { for (let v = from; v <= to; v++) lxx.push(['PSA', `${ja}:${v}`, 'PSA', `${sw}:${v + shift}`]); };
for (let s = 1; s <= 150; s++) {
  const L = last(G.PSA, s);
  const whole = s <= 8 || s >= 148 ? s : (s >= 10 && s <= 112) || (s >= 116 && s <= 145) ? s + 1 : null;
  if (!whole) continue;
  /* 節数の差が題字の節数。ただし篇の終わりの2節を1つにまとめている篇（12・46・91篇）は差が1つ小さく出るので、ヘブライ語の題字の節数を使う（題字の節が題だけなのは本文で確認、#785） */
  const n = last(J.PSA, whole), d = L - n, k = Math.max(d, HEB[whole] || 0);
  if (d < 0 || k > 2 || (k !== d && !JOINED.has(s))) throw new Error('詩篇の節数が合わない ' + s);
  titles[s] = k; psa(s, whole, 1, n, k);
}
titles[9] = 1; psa(9, 9, 1, 20, 1); psa(9, 10, 1, 18, 21);
psa(113, 114, 1, 8, 0); psa(113, 115, 1, 18, 8); psa(114, 116, 1, 9, 0); psa(115, 116, 10, 19, -9); psa(146, 147, 1, 11, 0); psa(147, 147, 12, 20, -11);
for (const k of J.PSA.keys()) { const [c, v] = k.split(':'); const h = HEB[c] || 0; heb.push(['PSA', k, 'PSA', `${c}:${+v + h}`]); }

/* 区間の外は同じ番号。人手の上書き（verse-hand.json）が最後 */
for (const b of Object.keys(J)) {
  if (b === 'PSA') continue;
  for (const k of J[b].keys()) {
    if (!taken.has(b + ' ' + k)) lxx.push([b, k, b, k]);
    if (!takenH.has(b + ' ' + k)) heb.push([b, k, b, k]);
  }
}
const hand = new Set(HAND.rules.flatMap((r) => r.ja.flatMap((x) => ranges.expand(x)).map((v) => r.book + ' ' + v)));
let out = lxx.filter((r) => !hand.has(r[0] + ' ' + r[1]));
for (const r of HAND.rules) {
  const a = r.ja.flatMap((x) => ranges.expand(x)), z = r.lxx.flatMap((x) => ranges.expand(x));
  if (z.length && a.length !== z.length) throw new Error('verse-hand: 数が合わない ' + JSON.stringify(r));
  a.forEach((v, i) => z.length && out.push([r.book, v, r.book, z[i]]));
}
const ord = new Map(); for (const b of Object.keys(J)) [...J[b].keys()].forEach((k, i) => ord.set(b + ' ' + k, i));
const uniq = (rows) => [...new Map(rows.map((r) => [r.join('|'), r])).values()].sort((x, y) => BOOKS.findIndex((b) => b.code === x[0]) - BOOKS.findIndex((b) => b.code === y[0]) || ord.get(x[0] + ' ' + x[1]) - ord.get(y[0] + ' ' + y[1]));
const noVerse = out.filter((r) => !G[r[2]].has(r[3]));
if (noVerse.some((r) => hand.has(r[0] + ' ' + r[1]))) throw new Error('verse-hand: Swete に無い節 ' + noVerse.filter((r) => hand.has(r[0] + ' ' + r[1])).join(' '));
out = uniq(out.filter((r) => !noVerse.includes(r)));

/* 節番号の印が無く、隣の節に文が入っている節 */
const merged = [];
{
  const to = new Map(); for (const r of out) { const k = r[0] + ' ' + r[1]; if (!to.has(k)) to.set(k, []); to.get(k).push(r[3]); }
  const hebOf = new Map(heb.map((r) => [r[0] + ' ' + r[1], r[3]]));
  for (const b of Object.keys(J)) {
    if (!GL[b]) continue; const ks = [...J[b].keys()];
    const near = (i) => (ks[i] && to.get(b + ' ' + ks[i])) || [];
    ks.forEach((k, i) => {
      if (to.has(b + ' ' + k) || hand.has(b + ' ' + k)) return;
      const cand = b === 'PSA' ? [psRef(k)] : [k, hebOf.get(b + ' ' + k)];
      for (const c of cand) {
        const g = GL[b].get(c); if (!g) continue;
        const best = [...g[1]].sort((x, y) => y[1] - x[1])[0]; if (!best || best[1] < g[0] / 2) continue;
        let n = i + 1; while (n < ks.length && !to.has(b + ' ' + ks[n])) n++;
        if (!near(i - 1).includes(best[0]) && !near(n).includes(best[0])) continue;
        to.set(b + ' ' + k, [best[0]]); out.push([b, k, b, best[0]]); merged.push(`${b} ${k}`); return;
      }
    });
  }
  out = uniq(out.map(real));
  for (const k of Object.keys(jaMerged)) { const [b, v] = k.split(' '); J[b].delete(v); }
}

/* 検査：対応させた節どうしの名の一致率と、相手を前後に1節ずらしたときの一致率を章ごとに比べる */
const report = [];
if (process.argv.includes('--audit')) {
  const by = new Map(); for (const r of out) if (G[r[2]]) { const k = r[0] + ' ' + r[1].split(':')[0]; by.has(k) || by.set(k, []); by.get(k).push(r); }
  let A = 0, N = 0;
  for (const [k, rows] of by) {
    const f = (d) => { let a = 0, n = 0; for (const r of rows) { const [c, v] = r[3].split(':'); const gt = G[r[2]].get(c + ':' + (parseInt(v, 10) + d)); if (gt === undefined) continue; const q = agree(gt, J[r[0]].get(r[1])); a += q[0]; n += q[1]; } return [a, n]; };
    const [z, m, p] = [0, -1, 1].map(f); A += z[0]; N += z[1]; const R = (x) => (x[1] ? x[0] / x[1] : 0);
    if (z[1] && (R(z) <= Math.max(R(m), R(p)) || R(z) < 0.3)) report.push(`${k}\t一致 ${z.join('/')}\t前 ${m.join('/')}\t後 ${p.join('/')}`);
  }
  console.log(report.join('\n'));
  const has = new Set(out.map((r) => r[0] + ' ' + r[1])), used = new Set(out.map((r) => r[2] + ' ' + r[3]));
  const no = {}, nl = {}; for (const b of Object.keys(J)) for (const k of J[b].keys()) if (!has.has(b + ' ' + k)) (no[b] = no[b] || []).push(k);
  for (const b of Object.keys(G)) for (const k of G[b].keys()) if (!used.has(b + ' ' + k)) (nl[b] = nl[b] || []).push(k);
  for (const b in no) console.log('口語訳にあって対応なし', b, no[b].length, no[b].join(' ').slice(0, 400));
  for (const b in nl) console.log('Swete にあって対応なし', b, nl[b].length, nl[b].join(' ').slice(0, 400)); console.log(`全体の名の一致 ${A}/${N}＝${(100 * A / N).toFixed(1)}%、疑わしい章 ${report.length}/${by.size}、印の無い節 ${merged.length}`);
}
const pack = (rows) => { const o = {}; for (const b of Object.keys(J)) { const r = ranges.pack(rows.filter((x) => x[0] === b).map((x) => { if (x[2] !== b) throw new Error('別の書への対応 ' + x); return [x[1], x[3]]; })); if (r.length) o[b] = r; } return o; };
const W = (o) => '{\n' + Object.entries(o).map(([k, v]) => JSON.stringify(k) + ': ' + (Array.isArray(v) ? '[\n' + v.map((x) => '  ' + JSON.stringify(x)).join(',\n') + '\n]' : v && typeof v === 'object' ? '{\n' + Object.entries(v).map(([a, z]) => '  ' + JSON.stringify(a) + ': ' + JSON.stringify(z)).join(',\n') + '\n}' : JSON.stringify(v))).join(',\n') + '\n}\n';
fs.writeFileSync(path.join(__dirname, 'verse-rules.json'), W({
  説明: '節対応の規則（derive-rules.cjs の生成物）。lxx＝[口語訳の節, Swete の節]、hebrew＝[口語訳の節, ヘブライ語の節]。「3:1-30」は範囲で、両側が同じ数だけ進む。psalmTitles＝題字が占める節数。merged＝Swete の電子化に節番号の印が無く、文が隣の節に入っている節（GLAUx との整列で確認）。jaMerged＝口語訳が番号を欠く節と、その文が入っている次の節。sections＝TVTMS の区間ごとに選んだ列と根拠（節＝Swete に在った数、名＝同じ名が両方に出た数／どちらかに出た数）。',
  source: 'TVTMS（STEPBible.org, CC BY 4.0）から区間ごとに選んだ対応。詩篇は節数の差、verse-hand.json は人の判定。',
  psalmTitles: Object.fromEntries(Object.entries(titles).filter(([, v]) => v)), lxx: pack(out), hebrew: pack(uniq(heb.map(real))), merged, jaMerged, sections: chosen,
}));
