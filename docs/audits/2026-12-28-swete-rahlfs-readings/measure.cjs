#!/usr/bin/env node
'use strict';
/*
 * Swete 版と Rahlfs 1935 年版の読みの違いを数える（キュー #932 の調査用。アプリもデータ生成も使わない）。
 *   node docs/audits/2026-12-28-swete-rahlfs-readings/measure.cjs --pta <pta_data> --glaux <glaux/xml> --openlxx <openlxx.org> [--dump <リポジトリの外の置き場>]
 * 入力はリポジトリに入れない。版は report の §9。--dump は違いを全件書き出すので、リポジトリの中には置かない。
 * 数え方の説明は ../2026-12-28-swete-rahlfs-readings.md §4。
 */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '../../..'); const LXX = path.join(ROOT, 'scripts/lxx-swete');
const L = require(path.join(LXX, 'lib.cjs')); const { readLexicon } = require(path.join(LXX, 'swete.cjs'));
const arg = (n) => { const i = process.argv.indexOf('--' + n); return i < 0 ? null : process.argv[i + 1]; };
const [PTA, GLAUX, OLXX, DUMP] = ['pta', 'glaux', 'openlxx', 'dump'].map(arg);
if (DUMP && path.resolve(DUMP).startsWith(ROOT)) throw new Error('--dump はリポジトリの外に置く');
/* 書 → [PTA の作品番号, 版, openlxx のファイル]。士師記は B（ヴァチカン写本）、ダニエル書はテオドティオン（openlxx はこの訳を持たないので突き合わせない） */
const MAP = { GEN: ['001', 1, '01-gen'], EXO: ['002', 1, '02-exod'], LEV: ['003', 1, '03-lev'], NUM: ['004', 1, '04-num'], DEU: ['005', 1, '05-deut'], JOS: ['006', 1, '06-josh'], JDG: ['007', 2, '07-judg'], RUT: ['008', 1, '08-ruth'], '1SA': ['009', 1, '09-1kgdms'], '2SA': ['010', 1, '10-2kgdms'], '1KI': ['011', 1, '11-3kgdms'], '2KI': ['012', 1, '12-4kgdms'], '1CH': ['013', 1, '13-1chr'], '2CH': ['014', 1, '14-2chr'], EZR: ['017', 1, '16-2esd'], EST: ['020', 1, '17-esth'], JOB: ['036', 1, '30-job'], PSA: ['031', 1, '25-ps'], PRO: ['033', 1, '27-prov'], ECC: ['034', 1, '28-eccl'], SNG: ['035', 1, '29-song'], ISA: ['052', 1, '47-isa'], JER: ['053', 1, '48-jer'], LAM: ['055', 1, '50-lam'], EZK: ['059', 1, '52-ezek'], DAN: ['061', 1, null], HOS: ['040', 1, '35-hos'], JOL: ['043', 1, '38-joel'], AMO: ['041', 1, '36-amos'], OBA: ['044', 1, '39-obad'], JON: ['045', 1, '40-jonah'], MIC: ['042', 1, '37-mic'], NAH: ['046', 1, '41-nah'], HAB: ['047', 1, '42-hab'], ZEP: ['048', 1, '43-zeph'], HAG: ['049', 1, '44-hag'], ZEC: ['050', 1, '45-zech'], MAL: ['051', 1, '46-mal'] };

/* ── 読み込み。語＝{ f 語形, p 後の句読点, r 節, l 見出し語 } ── */
const LETTERS = new Set('αλεφ βηθ γιμελ δαλεθ η ουαυ ζαιν ηθ τηθ ιωθ χαφ λαμεδ μημ νουν σαμεχ αιν φη τιαδη κωφ ρησ ρηχσ χσεν σαμχ ιωδ λαβδ βη ζαι σεν θαυ σαδη'.split(' '));
const words = (t, r) => t.normalize('NFC').replace(/[\[\]⟦⟧<>〈〉()¶§†*]/g, '').replace(/[—–]/g, ' ').split(/\s+/).filter((x) => /\p{L}/u.test(x)).map((x) => { const m = /^[^\p{L}]*(.*?[\p{L}\p{M}][’᾽ʼ'ʹ]?)([^\p{L}]*)$/u.exec(x); return { f: m[1], p: m[2].replace(/[^.,·;:]/g, ''), r }; });
const tsv = (f) => fs.readFileSync(f, 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t'));
let acrostic = 0;
function swete(book) {
  const dir = path.join(ROOT, 'public/assets/data/lxx-swete', book); const num = (f) => (f === 'prologue' ? 0 : parseInt(f, 10));
  if (book === 'ECC') return tsv(path.join(LXX, 'ecc-print.tsv')).flatMap((c) => words(c[2], c[0].split(' ')[1]));
  const dan = book === 'DAN' ? new Map(tsv(path.join(LXX, 'dan12-print.tsv')).map((c) => [c[0].split(' ')[1], c[2]])) : new Map();
  /* 章ファイルの順は meta.json（印刷順） */
  const order = META.books.find((b) => b.code === book).chapters;
  return order.flatMap((c) => JSON.parse(fs.readFileSync(path.join(dir, c + '.json'), 'utf8')).verses.flatMap((v) => {
    const r = c + ':' + v.v; if (dan.has(r)) return words(dan.get(r), r);
    /* 哀歌の節の頭にある字の名（Ἄλεφ・Βήθ …）は、PTA の本文に無い組版上の見出しなので数えない */
    if (book === 'LAM' && v.w[0] && /^\p{Lu}/u.test(v.w[0][0].normalize('NFD')) && LETTERS.has(key(v.w[0][0])) && v.w[1] && /^\p{Lu}/u.test(v.w[1][0].normalize('NFD'))) { acrostic++; v.w = v.w.slice(1); }
    if (v.base === 'glaux') { SUPPLIED.push(book + ' ' + r); return v.w.map((w) => ({ f: w[0], p: '', r, sup: true })); }
    return v.w.map((w) => ({ f: w[0].normalize('NFC'), p: (w[1] || '').replace(/[^.,·;:]/g, ''), r, l: w[2] === 'A' ? w[3] : w[2] === 'B' ? w[3][0] : null }));
  }));
}
function pta([n, g]) {
  const x = fs.readFileSync(path.join(PTA, `data/pta9999/pta${n}/pta9999.pta${n}.pta-grc${g}.xml`), 'utf8'); const b = x.slice(x.indexOf('<body'), x.indexOf('</body>'));
  const re = /<!--[\s\S]*?-->|<(\/?)([\w:]+)([^>]*?)(\/?)>|([^<]+)/g; const st = [], out = []; let m, ch = '', v = '', skip = 0;
  const add = (t) => { let e = out[out.length - 1]; if (!e || e.ch !== ch || e.v !== v) out.push(e = { ch, v, t: '' }); e.t += t; };
  while ((m = re.exec(b))) {
    if (m[5] !== undefined) { if (!skip) add(m[5].replace(/&[^;]+;/g, ' ')); continue; }
    if (!m[2]) continue; const tag = m[2]; if (m[4]) { if (!skip) add(' '); continue; }
    if (m[1]) { const s = st.pop(); if (s.sk) skip--; if (tag === 'div') { ch = s.ch; v = s.v; } else if (!skip) add(tag === 'hi' ? '' : ' '); continue; }
    /* rdg（ヨシュア記15・18・19章の A の欄）は読まず、lem（B の欄）だけ使う。ヨシュア記の章の外の注記も除く */
    const sk = ['head', 'note', 'rdg', 'ref'].includes(tag); st.push({ ch, v, sk }); if (sk) skip++;
    if (tag === 'div') { const k = (/\bn="([^"]*)"/.exec(m[3]) || [])[1]; if (/subtype="chapter"/.test(m[3])) { ch = k; v = ''; } else if (/subtype="verse"/.test(m[3])) v = k; }
  }
  return out.filter((e) => e.ch || n === '044').flatMap((e) => words(e.t, (e.ch || '1') + ':' + e.v)); // オバデヤ書には章の区切りが無い
}
const openlxx = (f) => tsv(path.join(OLXX, 'data/sources/swete', f + '.tsv')).flatMap((c) => words(c[2], c[0] + ':' + c[1]));
const glaux = (n) => L.readGlaux(L.glauxPath(GLAUX, n)).words.flatMap((w) => (w.form.startsWith('-') ? words(w.form.slice(1), w.ch + ':' + w.v).map((x) => ({ ...x, join: true })) : words(w.form, w.ch + ':' + w.v)));

/* ── 正規化 ── */
const key = (f) => L.keyAll(f).replace(/[^\p{L}]/gu, '');   // 字だけ（記号・大文字小文字・句読点を落とす）
const EL = { αλλ: 'αλλα', δ: 'δε', επ: 'επι', εφ: 'επι', απ: 'απο', αφ: 'απο', κατ: 'κατα', καθ: 'κατα', μετ: 'μετα', μεθ: 'μετα', παρ: 'παρα', υπ: 'υπο', υφ: 'υπο', αντ: 'αντι', ανθ: 'αντι', δι: 'δια', ουδ: 'ουδε', μηδ: 'μηδε', τουτ: 'τουτο', ουκ: 'ου', ουχ: 'ου', ουχι: 'ουχι', εξ: 'εκ', ουτωσ: 'ουτω', μεχρισ: 'μεχρι', αχρισ: 'αχρι', ενεκα: 'ενεκεν', εινεκεν: 'ενεκεν' };
const memo = new Map();
function orth(k) {   // 正書法の違いを消した形
  let s = memo.get(k); if (s !== undefined) return s;
  s = EL[k] || k;
  s = s.replace(/ει/g, 'ι').replace(/ν(?=[κγχξ])/g, 'γ').replace(/ν(?=λ)/g, 'λ').replace(/ν(?=[μπβφψ])/g, 'μ').replace(/ν(?=σ.)/g, 'σ').replace(/μ(?=[ψφ])/g, (m, i, t) => (/λη$/.test(t.slice(0, i)) ? '' : m))
    .replace(/τεσσερ/g, 'τεσσαρ').replace(/^(ου|μη)θ(ισ|εν)/, '$1δ$2').replace(/ρρ/g, 'ρ').replace(/γιγν/g, 'γιν').replace(/^ηυ/, 'ευ').replace(/^ιργ/, 'ηργ')
    .replace(/^καγω/, 'καιεγω').replace(/^κακι/, 'καιεκι').replace(/^καμ(ε|οι|ου)$/, 'καιεμ$1');
  if ([...s].length >= 4) s = s.replace(/([ει])ν$/, '$1');
  memo.set(k, s); return s;
}
/* 活用語尾の異形（εἶπον／εἶπαν、ἤλθοσαν など） */
const ending = (s) => s.replace(/(οσαν|αν|ον)$/, 'ΟΝ').replace(/(ατε|ετε)$/, 'ΕΤΕ').replace(/(ατω|ετω)$/, 'ΕΤΩ');
const STEM = /(ιπ|ηλθ|ελθ|ιδ|ελαβ|λαβ|επεσ|πεσ|ευρ|ηνεγκ|ηγαγ|εφαγ|εφυγ|εβαλ|απεθαν|εγεν|ημαρτ|κατελιπ|ελιπ)(ΟΝ|ΕΤΕ|ΕΤΩ)$/;
const infl = (a, b) => { const x = ending(a), y = ending(b); return x === y && STEM.test(x); };
const lev = (a, b) => { const x = [...a], y = [...b]; let p = y.map((_, i) => i + 1); p.unshift(0); for (let i = 1; i <= x.length; i++) { const q = [i]; for (let j = 1; j <= y.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1)); p = q; } return p[y.length]; };
const sim = (a, b) => 1 - lev(a, b) / Math.max([...a].length, [...b].length);

/* 同じ音になる綴り（αι／ε、ο／ω、η／ι、οι／υ、子音の重なり）。意味が変わることもあるので「境界」として別に数える */
const sound = (s) => s.replace(/αι/g, 'ε').replace(/οι/g, 'υ').replace(/ιι/g, 'ι').replace(/ω/g, 'ο').replace(/η/g, 'ι').replace(/(.)\1/g, '$1');
/* 数：字の数字（ιβ΄）と、つづった数詞の値。読めないものは null */
const DIG = { α: 1, β: 2, γ: 3, δ: 4, ε: 5, ς: 6, σ: 200, ϛ: 6, ζ: 7, η: 8, θ: 9, ι: 10, κ: 20, λ: 30, μ: 40, ν: 50, ξ: 60, ο: 70, π: 80, ϙ: 90, ϟ: 90, ρ: 100, τ: 300, υ: 400, φ: 500, χ: 600, ψ: 700, ω: 800, ϡ: 900 };
const NUMW = [[/^δοδεκα|^δωδεκα/, 12], [/^ενδεκ/, 11], [/^οκτωκαιδεκ/, 18], [/^πεντεκαιδεκ/, 15], [/^τρισκαιδεκ/, 13], [/^(χιλι)/, 1000], [/^δισχιλι/, 2000], [/^τρισχιλι/, 3000], [/^εκατον$/, 100], [/^διακοσι/, 200], [/^τριακοσι/, 300], [/^τετρακοσι/, 400], [/^πεντακοσι/, 500], [/^εξακοσι/, 600], [/^επτακοσι/, 700], [/^οκτακοσι/, 800], [/^εικοσι?$/, 20], [/^ικοσι?$/, 20], [/^εικοστ|^ικοστ/, 20], [/^τριακο(ντ|στ)/, 30], [/^τεσσαρακο/, 40], [/^πεντηκο/, 50], [/^εξηκο/, 60], [/^εβδομηκο/, 70], [/^ογδοηκο/, 80], [/^ενενηκο/, 90], [/^δεκα$|^δεκατ/, 10], [/^(δυο|δυσι|δευτερ)/, 2], [/^(τρισ|τρια|τριων|τρισι|τριτ)/, 3], [/^τεσσαρ|^τεταρτ/, 4], [/^πεντε$|^πεμπτ/, 5], [/^εξ$|^εκ$|^εκτ/, 6], [/^επτα$|^εβδομ/, 7], [/^οκτω$|^ογδο/, 8], [/^εννεα$|^ενατ/, 9]];
const isNum = (f) => /[΄ʹ͵´]/.test(f) || (/^[α-ωϛϟϡ]{1,3}$/.test(f) && f !== 'ὁ');
function value(ws) { let t = 0, any = false; for (const w of ws) { const f = w.f.normalize('NFD'); if (isNum(w.f)) { let k = 0; for (const c of [...f.replace(/[΄ʹ´\u0301]/g, '')]) { if (c === '͵') { k = 1; continue; } if (!DIG[c]) return null; t += DIG[c] * (k ? 1000 : 1); k = 0; } any = true; continue; } const x = key(w.f); if (x === 'και') continue; const m = NUMW.find(([re]) => re.test(x) || re.test(orth(x))); if (!m) return null; t += m[1]; any = true; } return any ? t : null; }

/* ── 整列。両側に1回だけ出る3語の並びを目印にして（順序の合う最長の列）、間を語ごとに整列する ── */
function align(A, B) {
  const a = A.map((w) => orth(key(w.f))), b = B.map((w) => orth(key(w.f))); const pair = new Int32Array(a.length).fill(-1);
  const gram = (x) => { const m = new Map(); for (let i = 0; i + 3 <= x.length; i++) { const k = x[i] + ' ' + x[i + 1] + ' ' + x[i + 2]; m.set(k, m.has(k) ? -1 : i); } return m; };
  const ga = gram(a), gb = gram(b); const an = []; for (const [k, i] of ga) if (i >= 0 && gb.get(k) >= 0) an.push([i, gb.get(k)]);
  an.sort((x, y) => x[0] - y[0]); const tail = [], prev = new Int32Array(an.length).fill(-1);
  an.forEach(([, j], n) => { let lo = 0, hi = tail.length; while (lo < hi) { const m = (lo + hi) >> 1; if (an[tail[m]][1] < j) lo = m + 1; else hi = m; } if (lo) prev[n] = tail[lo - 1]; tail[lo] = n; });
  const used = new Set(); for (let n = tail.length ? tail[tail.length - 1] : -1; n >= 0; n = prev[n]) for (let d = 0; d < 3; d++) { const [i, j] = an[n]; if (pair[i + d] < 0 && !used.has(j + d)) { pair[i + d] = j + d; used.add(j + d); } }
  let last = -1; for (let i = 0; i < a.length; i++) if (pair[i] >= 0) { if (pair[i] <= last) pair[i] = -1; else last = pair[i]; }
  const fill = (i0, i1, j0, j1) => {
    const n = i1 - i0, m = j1 - j0; if (!n || !m) return; if (n * m > 4e7) throw new Error('間が広すぎる ' + A[i0].r + ' ' + n + '×' + m);
    const W = m + 1, D = new Float64Array((n + 1) * W), F = new Uint8Array((n + 1) * W); for (let i = 1; i <= n; i++) { D[i * W] = i; F[i * W] = 2; } for (let j = 1; j <= m; j++) { D[j] = j; F[j] = 3; }
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
      const x = a[i0 + i - 1], y = b[j0 + j - 1]; let c = 0; if (x !== y) { c = n * m > 40000 ? 1.8 : 1.9 - 1.2 * sim(x, y); }
      const s = D[(i - 1) * W + j - 1] + c, u = D[(i - 1) * W + j] + 1, l = D[i * W + j - 1] + 1; const k = i * W + j;
      if (s <= u && s <= l) { D[k] = s; F[k] = 1; } else if (u <= l) { D[k] = u; F[k] = 2; } else { D[k] = l; F[k] = 3; }
    }
    for (let i = n, j = m; i > 0 || j > 0;) { const f = F[i * W + j]; if (f === 1) { pair[i0 + i - 1] = j0 + j - 1; i--; j--; } else if (f === 2) i--; else j--; }
  };
  let i0 = 0, j0 = 0; for (let i = 0; i <= a.length; i++) if (i === a.length || pair[i] >= 0) { const j = i === a.length ? b.length : pair[i]; fill(i0, i, j0, j); i0 = i + 1; j0 = j + 1; }
  /* 語の並び：違いのひと続き＝1か所。正書法まで同じ語で切れる */
  const loci = [], same = []; let ai = 0, bj = 0, cur = null; const flush = () => { if (cur) loci.push(cur); cur = null; };
  const open = () => cur || (cur = { i0: ai, i1: ai, j0: bj, j1: bj });
  while (ai < a.length || bj < b.length) {
    if (ai < a.length && pair[ai] < 0) { open(); ai++; cur.i1 = ai; } else if (ai < a.length && pair[ai] === bj) {
      if (a[ai] === b[bj]) { flush(); same.push([ai, bj]); ai++; bj++; } else { open(); ai++; bj++; cur.i1 = ai; cur.j1 = bj; }
    } else { open(); bj++; cur.j1 = bj; }
    if (cur) { cur.i1 = ai; cur.j1 = bj; }
  }
  flush(); return { a, b, loci, same };
}

/* ── 分類 ── */
const FUNC = new Set('ο η το του τησ τω τη τον την οι αι τα των τοισ ταισ τουσ τασ και δε τε γαρ ουν μεν δη γε αν εαν οτι'.split(' '));
const cap = (f) => /^\p{Lu}/u.test(f.normalize('NFD')), bare = (f) => !/[\u0300\u0301\u0313\u0314\u0342]/.test(f.normalize('NFD').slice(1).replace(/\u0308/g, ''));
let lemmaOf;
function classify(R, A, B, x) {
  const wa = A.slice(x.i0, x.i1), wb = B.slice(x.j0, x.j1), ka = R.a.slice(x.i0, x.i1), kb = R.b.slice(x.j0, x.j1);
  if (wa.some((w) => w.sup)) return ['supplied'];
  const raw = (w) => w.map((t) => key(t.f)).join('');
  if (ka.join('') === kb.join('') || orth(raw(wa)) === orth(raw(wb))) return ['drop', '語の区切り'];
  if (wa.some((w) => isNum(w.f)) && value(wa) !== null && value(wa) === value(wb)) return ['drop', '数字の略記'];
  const isName = (w, p) => cap(w.f) && (p ? bare(w.f) : w.l === undefined || w.l === null || cap(w.l)) && !(w.f.length > 1 && w.f === w.f.toUpperCase());
  if (wa.length === wb.length) {
    const t = wa.map((w, i) => (ka[i] === kb[i] ? '' : infl(ka[i], kb[i]) ? 'e' : cap(w.f) && cap(wb[i].f) && (isName(wb[i], true) || (w.l && cap(w.l))) ? (sim(ka[i], kb[i]) >= 0.4 ? 'n' : 'N') : 'x'));
    if (t.every((c) => c === '' || c === 'e')) return ['drop', '活用語尾の異形'];
    if (t.every((c) => 'en'.includes(c))) return ['name', '固有名詞の綴り'];
    if (t.every((c) => 'enN'.includes(c))) return ['keep', '別の固有名詞'];
  }
  if (wa.length && wb.length && wa.every((w) => cap(w.f)) && wb.every((w) => cap(w.f) && bare(w.f)) && sim(ka.join(''), kb.join('')) >= 0.4) return ['name', '固有名詞の綴り'];
  if (sound(ka.join('')) === sound(kb.join(''))) return ['near', '同じ音の綴り'];
  /* 同じ語が両側にある分を除いた残りが機能語だけか */
  const rest = (p, q) => { const c = new Map(); q.forEach((k) => c.set(k, (c.get(k) || 0) + 1)); return p.filter((k) => (c.get(k) ? (c.set(k, c.get(k) - 1), false) : true)); };
  const ra = rest(ka, kb), rb = rest(kb, ka); const fn = [...ra, ...rb].every((k) => FUNC.has(k));
  if (!ra.length && !rb.length) return ['keep', '語順'];
  const tag = fn ? 'func' : 'keep';
  if (!ka.length) return [tag, 'Rahlfs にだけある語']; if (!kb.length) return [tag, 'Swete にだけある語'];
  if (!ra.length) return [tag, 'Rahlfs にだけある語']; if (!rb.length) return [tag, 'Swete にだけある語'];
  if (fn) return ['func', '機能語の入れ替え'];
  if (ra.length === rb.length) {
    const la = wa.map((w, i) => [ka[i], w.l || lemmaOf(w.f)]), lb = wb.map((w, i) => [kb[i], lemmaOf(w.f)]); const pick = (l, r) => r.map((k) => (l.find((z) => z[0] === k) || [])[1]);
    const p = pick(la, ra), q = pick(lb, rb); if (p.every((l, i) => l && q[i] && L.lemmaKey(l) === L.lemmaKey(q[i]))) return ['keep', '同じ語の別の形'];
    if (ra.length === 1 && lev(ra[0], rb[0]) === 1) return ['keep', '1字違いの別の語'];
    return ['keep', '別の語'];
  }
  return ['keep', '複合'];
}

/* 絞った案（§5 の案B）：語順・固有名詞・位置を除き、内容のある語（下の一覧にない語）の見出し語が片側にしか無いもの */
const CLOSED = new Set([...FUNC, ...'αυτοσ εγω συ ημεισ υμεισ εμου εμοσ σοσ ουτοσ εκεινοσ οσ οστισ τισ εαυτου σεαυτου εμαυτου εισ εν εκ απο επι προσ κατα μετα παρα περι υπερ υπο δια συν αντι προ ενωπιον εναντιον εμπροσθεν ου μη ουδε μηδε ουτε μητε ουχι ωσ ωσει καθωσ ινα οπωσ ει οτε οταν ιδου αλλα η διοτι ετι'.split(' ').map((k) => orth(k))]);
function strong(wa, wb, k) {
  if (['語順', '別の固有名詞', '位置の違い'].includes(k)) return false;
  const f = (ws) => ws.filter((w) => !cap(w.f) || !bare(w.f)).map((w) => orth(L.lemmaKey(w.l || lemmaOf(w.f) || w.f))).filter((x) => !CLOSED.has(x)); const p = f(wa), q = f(wb); return p.some((x) => !q.includes(x)) || q.some((x) => !p.includes(x));
}

/* ── 実行 ── */
const META = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/data/lxx-swete/meta.json'), 'utf8')); const SUPPLIED = [];
const lex = readLexicon(GLAUX).tables[0]; const byKey = new Map(); for (const [k, m] of lex) { const s = orth(key(k)); if (!byKey.has(s)) byKey.set(s, new Map()); const t = byKey.get(s); for (const [l, n] of m) t.set(l, (t.get(l) || 0) + n); }
lemmaOf = (f) => { const m = byKey.get(orth(key(f))); return m ? [...m].sort((x, y) => y[1] - x[1])[0][0] : null; };
const T = {}, kinds = {}, len = {}, all = [], drops = {};
const only = (arg('book') || '').split(',').filter(Boolean);
for (const [book, m] of Object.entries(MAP)) {
  if (only.length && !only.includes(book)) continue;
  const A = book === 'EZR' ? [...swete('EZR'), ...swete('NEH').map((w) => ({ ...w, r: (+w.r.split(':')[0] + 10) + ':' + w.r.split(':')[1] }))] : swete(book);
  const B = pta(m), R = align(A, B); const t = T[book] = { verses: new Set(A.map((w) => w.r)).size, a: A.length, b: B.length, surface: 0, marks: 0, spell: 0, breath: 0, punct: 0, drop: 0, name: 0, func: 0, near: 0, keep: 0, strong: 0, odd: 0, keepV: new Set(), supplied: 0, ours: 0 };
  for (const [i, j] of R.same) {
    const x = A[i], y = B[j]; if (x.sup) continue; const kx = key(x.f), ky = key(y.f);
    if (kx !== ky) { t.spell++; continue; }
    const d = (f) => f.normalize('NFD').toLowerCase().replace(/\u0300/g, '\u0301').replace(/[^\p{L}\p{M}]/gu, '').replace(/ς/g, 'σ');
    if (d(x.f) !== d(y.f) && !(cap(y.f) && bare(y.f)) && !/^\p{Lu}{2,}/u.test(x.f)) { t.marks++; const h = (f) => (/\u0314/.test(f.normalize('NFD')) ? 1 : 0); if (h(x.f) !== h(y.f)) t.breath++; }
    if (x.p !== y.p) t.punct++;
  }
  /* 今の Swete データの誤りかどうかの目安：別の人が Swete の印刷版から作った書き取り（openlxx、CC0）と、その場所で字が違うか */
  const O = m[2] ? openlxx(m[2]) : null; const bad = new Uint8Array(A.length + 1); const QQ = O && align(A, O); if (O) for (const x of QQ.loci) { if (['drop', 'name', 'near'].includes(classify(QQ, A, O, x)[0])) continue; if (x.i0 === x.i1) bad[x.i0] |= 2; else for (let i = x.i0; i < x.i1; i++) bad[i] |= 1; }
  /* 4語以内の隣で、片側にだけある同じ語が入れ替わっているだけなら、2か所でなく語順1か所と数える */
  const moved = new Set(), L2 = R.loci; for (let n = 0; n + 1 < L2.length; n++) {
    const x = L2[n], y = L2[n + 1]; if (moved.has(x) || moved.has(y) || y.i0 - x.i1 > 4 || y.j0 - x.j1 > 4) continue;
    const p = R.a.slice(x.i0, x.i1), q = R.b.slice(x.j0, x.j1), r = R.a.slice(y.i0, y.i1), u = R.b.slice(y.j0, y.j1); const f = (w) => [...w].sort().join(' ');
    if (f([...p, ...r]) === f([...q, ...u])) { moved.add(y); L2[n] = { i0: x.i0, i1: y.i1, j0: x.j0, j1: y.j1 }; }
  }
  /* 5語以上のまとまりが、300語以内の別の所に8割以上同じ語で在るときは、位置の違い1か所と数える */
  const far = new Set(); const big = L2.filter((x) => !moved.has(x) && Math.max(x.i1 - x.i0, x.j1 - x.j0) >= 5);
  for (const x of big) for (const y of big) if (x !== y && !moved.has(x) && !moved.has(y) && x.j1 === x.j0 && y.i1 === y.i0 && Math.abs(x.i0 - y.i0) < 300) { const p = R.a.slice(x.i0, x.i1), q = R.b.slice(y.j0, y.j1); const c = [...q]; let n = 0; for (const k of p) { const i = c.indexOf(k); if (i >= 0) { c.splice(i, 1); n++; } } if (n >= 0.8 * Math.max(p.length, q.length)) { moved.add(y); far.add(x); } }
  for (const x of L2) {
    if (moved.has(x)) continue;
    const [g, k] = far.has(x) ? ['keep', '位置の違い'] : classify(R, A, B, x); if (g === 'supplied') { t.supplied++; continue; }
    t[g]++; kinds[g + '｜' + k] = (kinds[g + '｜' + k] || 0) + 1; const at = (A[x.i0] && x.i1 > x.i0 ? A[x.i0] : A[Math.max(0, x.i0 - 1)]).r;
    let o = 0; if (x.i0 === x.i1) o = bad[x.i0] & 2; else for (let i = x.i0; i < x.i1; i++) o |= bad[i] & 1;
    if (g === 'keep') { t.keepV.add(at); if (o) t.ours++; if (strong(A.slice(x.i0, x.i1), B.slice(x.j0, x.j1), k)) t.strong++; if (B.slice(x.j0, x.j1).some((w) => !cap(w.f) && !byKey.has(orth(key(w.f))))) t.odd++; const n = Math.max(x.i1 - x.i0, x.j1 - x.j0); const z = n > 10 ? '11語以上' : n > 5 ? '6〜10語' : n > 2 ? '3〜5語' : n + '語'; len[z] = (len[z] || 0) + 1; }
    const s = (W, i, j) => W.slice(i, j).map((w) => w.f).join(' ');
    all.push([book, at, g, k, s(A, x.i0, x.i1), s(B, x.j0, x.j1), o ? '要確認' : '', s(A, Math.max(0, x.i0 - 2), x.i0) + ' … ' + s(A, x.i1, x.i1 + 2)]);
  }
  const num = L.BOOKS.find((b) => b.code === book).glaux; const G = glaux(num), Z = align(G, B), Y = align(G, A.filter((w) => !w.sup)); const cnt = (r, P, q) => r.loci.filter((x) => { const c = classify(r, P, q, x)[0]; return c === 'keep' || c === 'func'; }).length;
  t.gr = cnt(Z, G, B); t.gs = cnt(Y, G, A.filter((w) => !w.sup)); t.or = O ? cnt(align(O, B), O, B) : 0;
}
const col = ['verses', 'a', 'b', 'spell', 'marks', 'breath', 'punct', 'drop', 'name', 'func', 'near', 'keep', 'keepV', 'strong', 'ours', 'odd', 'gr', 'gs', 'or', 'supplied']; const val = (t, c) => (c === 'keepV' ? t.keepV.size : t[c]);
const head = ['書', '節', 'Swete の語', 'Rahlfs の語', '綴りだけ（語）', '気息・アクセントだけ（語）', 'うち気息が違う', '句読点だけ（語）', '区切り・語尾の異形・数字の略記（か所）', '固有名詞の綴り（か所）', '機能語だけ（か所）', '同じ音の綴り（境界、か所）', '実質的な違い（か所）', '実質的な違いのある節', 'うち内容のある語が違う（案B）', 'うちSweteデータの確認が要る', 'うちRahlfs側の語形の確認が要る', '参考：GLAUx 本文と Rahlfs の違い（か所）', '参考：GLAUx 本文と Swete の違い（か所）', '参考：openlxx の Swete と Rahlfs の違い（か所）', '数えなかった（補完11節）'];
const rows = Object.entries(T).map(([b, t]) => [b === 'EZR' ? 'EZR+NEH' : b, ...col.map((c) => val(t, c))]); rows.push(['計', ...col.map((c) => Object.values(T).reduce((s, t) => s + val(t, c), 0))]);
const out = [head, ...rows].map((r) => r.join('\t')).join('\n') + '\n';
const ks = [['区分', '種類', 'か所'], ...Object.entries(kinds).sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([k, n]) => [...k.split('｜'), n]), ...Object.entries(len).map(([k, n]) => ['keepの長さ', k, n])].map((r) => r.join('\t')).join('\n') + '\n';
if (!only.length) { fs.writeFileSync(path.join(__dirname, 'by-book.tsv'), out); fs.writeFileSync(path.join(__dirname, 'by-kind.tsv'), ks); }
if (DUMP) { fs.mkdirSync(DUMP, { recursive: true }); fs.writeFileSync(path.join(DUMP, 'all.tsv'), all.map((r) => r.join('\t')).join('\n') + '\n'); }
console.log('哀歌の字の名（除いた数）：' + acrostic + '\n' + out + '\n' + ks + '\n補完の節：' + SUPPLIED.join('、'));
