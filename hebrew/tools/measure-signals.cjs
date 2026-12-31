#!/usr/bin/env node
'use strict';
// 赤版・未決定の用例に効く手がかりの実測（キュー #977）。測るだけで、割り当て・目録・条件は変えない
//
//   node hebrew/tools/measure-signals.cjs --macula <macula-hebrew/WLC/lowfat> --stepbible <STEPBible-Data> [--check]
//
// 教師：割り当て済みの用例（assignments/ の四つの帯）。対象：同じ見出しの未決定の用例
// 手がかり：書の区分・文体・動詞の時制と法・かかる動詞・主語や目的語の種類・冠詞・数・性・並ぶ語・節の種類など（FEATURES）
//   英語グロスと TAHOT の意味タグは、いまの割り当て条件そのものなので、手がかりに入れない
// 出力：hebrew/signals/ の entries.tsv・rules.tsv・clues.tsv・merges.tsv・summary.json（数え方は signals/REPORT-977.md）
const fs = require('fs');
const path = require('path');
const load = require('./lib-catalog.cjs');
const { BANDS, group } = load;
const os = require('os');
const { Worker, isMainThread, parentPort } = require('worker_threads');

// ---- しきい値 ----
const MIN_LOW = 0.9;  // 純度の 95% 信頼区間（ウィルソン）の下限。外れが無くても35件以上要る
const ALPHA = 0.001;  // 見出し全体の語義の割合からの偶然では説明できない（片側二項検定）
const FEW = [5, 34];  // 「件数の少ない組み合わせ」として分けて数える範囲

// ---- 統計 ----
const wilson = (k, n) => { const z = 1.96, p = k / n; return (p + z * z / (2 * n) - z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / (1 + z * z / n); };
const LF = [0]; for (let i = 1; i < 40000; i++) LF[i] = LF[i - 1] + Math.log(i);
const tail = (k, n, p) => { let s = 0; for (let i = k; i <= n; i++) s += Math.exp(LF[n] - LF[i] - LF[n - i] + i * Math.log(p) + (n - i) * Math.log1p(-p)); return s; };
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822519); return (h ^ (h >>> 13)) >>> 0; };

// 手がかりの値は見出しの中の通し番号で持つ。組は二つの番号を一つの数にする（小さい方が先）
const PAIR = 2 ** 22, join = (a, b) => (a < b ? (a + 1) * PAIR + b : (b + 1) * PAIR + a), parts = (k) => (k < PAIR ? [k] : [Math.floor(k / PAIR) - 1, k % PAIR]);

// 規則：手がかりの値一つ、または二つの組で、語義が一つに寄るもの
//   ok＝採る（下限 0.9 以上で、偶然でない）／flat＝純度は高いが、見出し全体がもともとその語義に寄っているだけ／few＝5〜34件で純度 0.9 以上
function learn(train, K, need) {
  const n = train.length, tot = new Array(K).fill(0); for (const t of train) tot[t.y]++;
  const one = new Map(), add = (m, k, y) => { let a = m.get(k); if (!a) m.set(k, a = new Uint32Array(K + 1)); a[y]++; a[K]++; };
  for (const t of train) for (const f of t.x) add(one, f, t.y);
  const ok = new Map(), few = new Map(), flat = new Map();
  const judge = (k, a) => {
    let y = 0; for (let j = 1; j < K; j++) if (a[j] > a[y]) y = j;
    const m = a[K], r = { y, k: a[y], n: m };
    if (m >= FEW[0] && m <= FEW[1] && a[y] / m >= 0.9) { few.set(k, r); return; }
    if (m <= FEW[1] || wilson(a[y], m) < MIN_LOW) return;
    (tot[y] < n && tail(a[y], m, tot[y] / n) < ALPHA ? ok : flat).set(k, r);
  };
  for (const [k, a] of one) judge(k, a);
  // 二つの組は、どちらも単独では採れず、どちらも35件以上のものだけ。未決定に現れない組は数えない
  const wide = new Set([...one].filter(([k, a]) => a[K] > FEW[1] && !ok.has(k) && !flat.has(k)).map((x) => x[0])), two = new Map();
  for (const t of train) { const x = t.x.filter((f) => wide.has(f)); for (let i = 0; i < x.length; i++) for (let j = i + 1; j < x.length; j++) { const k = join(x[i], x[j]); if (need.has(k)) add(two, k, t.y); } }
  for (const [k, a] of two) if (a[K] > FEW[1]) judge(k, a);
  return { ok, few, flat };
}
const keys = (t) => { const o = [...t.x]; for (let i = 0; i < t.x.length; i++) for (let j = i + 1; j < t.x.length; j++) o.push(join(t.x[i], t.x[j])); return o; };
const needOf = (list) => { const s = new Set(); for (const t of list) for (const k of (t.keys || (t.keys = keys(t)))) s.add(k); return s; };
const decide = (t, rules) => { const hit = t.keys.filter((k) => rules.has(k)), ys = new Set(hit.map((k) => rules.get(k).y)); return ys.size === 1 ? { y: [...ys][0], hit } : { y: null, hit }; };

// ---- 見出しごとに測る（作業スレッドで動く） ----
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0), pct = (a, b) => (b ? (100 * a / b).toFixed(1) : '');
function measure({ e, train, open, names, kinds, seen }) {
  const K = e.senses.length, need = needOf(open), R = learn(train, K, need), r = { e, open: open.length, ok: 0, clash: 0, few: 0, flat: 0, to: new Array(K).fill(0), cv: [0, 0, 0], co: [0, 0, 0], co2: [0, 0] };
  const name = (k) => parts(k).map((x) => names[x]).join(' かつ '), kindsOf = (k) => [...new Set(parts(k).map((x) => kinds[x]))];
  // 見出し×手がかりの純度：値ごとに一番多い語義の件数を足し、値のある用例の数で割る。値の用例が35件に満たないものは分けて数える
  const pure = [];
  { const base = Math.max(...e.senses.map((_, y) => train.filter((t) => t.y === y).length)), m = new Map();
    for (const t of train) for (const f of t.x) { const c = names[f].split('＝')[0]; if (c === '対句の語') continue; if (!m.has(c)) m.set(c, new Map()); const v = m.get(c); if (!v.has(f)) v.set(f, new Array(K).fill(0)); v.get(f)[t.y]++; }
    for (const [c, v] of m) { let n = 0, k = 0, few = 0, b = new Array(K).fill(0); for (const a of v.values()) { const q = sum(a, (x) => x); if (q <= FEW[1]) few += q; else { n += q; k += Math.max(...a); a.forEach((x, y) => { b[y] += x; }); } } if (n) pure.push([e.no, e.lemma, e.stem || '', c, n, pct(Math.max(...b), n), pct(k, n), (100 * (k - Math.max(...b)) / n).toFixed(1), few]); } }
  const used = new Map(), clue = {}, picks = [], rules = [], merges = [], clueOf = (c) => (clue[c] ||= { any: 0, single: 0, only: 0, n: 0, right: 0 });
  for (const t of open) {
    const d = decide(t, R.ok);
    if (d.y !== null) {
      r.ok++; r.to[d.y]++; picks.push([t.id, e.no, d.y + 1, d.hit]);
      for (const k of d.hit) used.set(k, (used.get(k) || 0) + 1);
      const cs = new Set(d.hit.flatMap(kindsOf)), alone = new Set(d.hit.filter((k) => k < PAIR).flatMap(kindsOf));
      for (const c of cs) clueOf(c).any++; for (const c of alone) clueOf(c).single++; if (cs.size === 1) clueOf([...cs][0]).only++;
    } else if (d.hit.length) r.clash++;
    else if (t.keys.some((k) => R.few.has(k))) r.few++;
    else if (t.keys.some((k) => R.flat.has(k))) r.flat++;
  }
  for (const [k, n] of used) { const x = R.ok.get(k); rules.push([e.no, e.lemma, e.stem || '', name(k), x.y + 1, e.labels[x.y], x.n, pct(x.k, x.n), wilson(x.k, x.n).toFixed(3), n]); }
  // 確かめ1：章を五つに分け、四つで作った規則を残り一つに当てる。確かめ2：割り当て条件を五つに分け、外した条件の用例に当てる（未決定は、どの条件にも合わない用例なので、こちらが近い）
  if (R.ok.size) {
    const pool = needOf(train);
    for (const [mode, f] of [['cv', (t) => hash(t.ch) % 5], ['co', (t) => hash(`${e.no}/${t.y}/${t.by}`) % 5]]) for (let i = 0; i < 5; i++) {
      const test = train.filter((t) => f(t) === i); if (!test.length) continue;
      const kept = train.filter((t) => f(t) !== i), left = new Array(K).fill(0), Q = learn(kept, K, pool); for (const t of kept) left[t.y]++;
      for (const t of test) { r[mode][2]++; const d = decide(t, Q.ok); if (d.y === null) continue; r[mode][0]++; if (d.y === t.y) r[mode][1]++; if (mode === 'co' && left[t.y] > FEW[1]) { r.co2[0]++; if (d.y === t.y) r.co2[1]++; } if (mode === 'co') for (const c of new Set(d.hit.flatMap(kindsOf))) { clueOf(c).n++; if (d.y === t.y) clueOf(c).right++; } }
    }
  }
  // 偶然の見込み：語義の印を用例の間で入れ替えて、同じ手順で決まってしまう件数
  { const o = train.map((t, i) => [hash(t.id + '/perm'), i]).sort((a, b) => a[0] - b[0]).map((x) => train[x[1]].y), P = learn(train.map((t, i) => ({ x: t.x, y: o[i] })), K, need); r.perm = open.filter((t) => decide(t, P.ok).y !== null).length; }
  // 語義を二つまとめたとき：まとめた語義に決まる件数。規則の純度だけを見る（もともと寄っているものも数える）
  const reach = (m, n, list) => { const Q = learn(train.map((t) => ({ x: t.x, y: m[t.y] })), n, need), z = new Map([...Q.ok, ...Q.flat]); let c = 0; for (const t of open) { const y = decide(t, z).y; if (y !== null) { c++; if (list) list.push([t.id, y]); } } return c; };
  r.now = K > 1 ? reach([...Array(K).keys()], K) : open.length; r.best = null;
  if (K > 1) for (let a = 0; a < K; a++) for (let b = a + 1; b < K; b++) {
    if (!(e.senses[a].assigned && e.senses[b].assigned)) continue;
    const m = [...Array(K).keys()].map((j) => (j === b ? a : j)), list = [], n = K === 2 ? open.length : reach(m, K, list), g = n - r.now; if (K === 2) for (const t of open) list.push([t.id, 0]);
    if (g > 0) { merges.push([e.no, e.lemma, e.stem || '', K, `${a + 1}＋${b + 1}`, `${e.labels[a]} ／ ${e.labels[b]}`, open.length, r.now, n, g, ...(() => { const c = list.map(([id, y]) => (seen[id] ? (y === a ? [a + 1, b + 1] : [y + 1]).some((v) => seen[id].includes(v)) : null)).filter((x) => x !== null); return c.length ? [c.length, c.filter(Boolean).length] : ['', '']; })()]); if (!r.best || g > r.best.g) r.best = { g, n, s: `${a + 1}＋${b + 1}`, list: list.map(([id, y]) => [id, y === a ? [a + 1, b + 1] : [y + 1]]) }; }
  }
  return { r, rules, merges, clue, pure, picks: picks.map(([a, b, c, h]) => [a, b, c, h.map(name), [...new Set(h.flatMap(kindsOf))]]) };
}
if (!isMainThread) { parentPort.on('message', (m) => (m ? parentPort.postMessage(measure(m)) : process.exit(0))); return; }

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
if (!opt('--macula') || !opt('--stepbible')) { console.error('使い方は冒頭のコメントを参照'); process.exit(2); }
const CHECK = args.includes('--check');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'signals');
const nfc = (s) => s.normalize('NFC');

// ---- 書の区分と文体 ----
// 書の区分は日本語訳聖書の並び（律法・歴史・詩文・預言）。二か所だけ変える：哀歌は全章が詩なので詩文、ダニエル書1〜6章は物語なので歴史
const GENRE = {};
for (const [g, s] of [['律法', 'GEN EXO LEV NUM DEU'], ['歴史', 'JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST'], ['詩文', 'JOB PSA PRO ECC SNG LAM'],
  ['預言', 'ISA JER EZK DAN HOS JOL AMO OBA JON MIC NAH HAB ZEP HAG ZEC MAL']]) for (const b of s.split(' ')) GENRE[b] = g;
const genre = (w) => (w.book === 'DAN' && +w.verse.split(':')[0] <= 6 ? '歴史' : GENRE[w.book]);

const { all } = load(opt('--macula'), opt('--stepbible'), BANDS['100']);
const byId = new Map(all.map((w) => [w.id, w]));
all.forEach((w, i) => { w.i = i; w.l = nfc(w.lemma); w.ch = w.book + w.verse.split(':')[0]; });
const wordsOf = group(all, (w) => w.wid), versesOf = group(all, (w) => w.book + w.verse);
// 文体：章ごとの散文助詞（冠詞・אֵת〈目的語のしるし〉・אֲשֶׁר）の、語の数に対する割合。書名によらず本文から測る。ヘブライ語の章だけ
const STYLE = new Map();
for (const [ch, ws] of group(all, (w) => w.ch)) {
  const heb = ws.filter((w) => w.lang === 'H'); if (heb.length < ws.length / 2) continue;
  const p = heb.filter((w) => w.morph === 'Td' || w.sx === '0853' || w.sx === '0834').length / new Set(heb.map((w) => w.wid)).size;
  STYLE.set(ch, p < 0.10 ? '助詞10%未満（詩）' : p < 0.20 ? '助詞10〜20%' : '助詞20%以上（散文）');
}

// ---- 名詞の種類 ----
const KIND = new Map();
for (const l of fs.readFileSync(path.join(OUT, 'kinds.txt'), 'utf8').split('\n')) {
  if (!l.trim() || l.startsWith('//')) continue;
  const [k, v] = l.split('\t'); for (const x of v.trim().split(/\s+/)) { if (KIND.has(nfc(x))) throw new Error('種類が二つ: ' + x); KIND.set(nfc(x), k); }
}
const last = (id, d = 0) => { const w = byId.get(id); if (!w) return null; return w.ref && w.ref.length && d < 5 ? last(w.ref[0], d + 1) || w : w; };
const kind = (w) => {
  if (!w) return null;
  if (KIND.has(w.l)) return KIND.get(w.l);
  if (w.morph === 'Np') return '人名ほか';
  if (/^[SP]p[12]/.test(w.morph)) return '話し手・聞き手';
  if (/^V.[rs]/.test(w.morph)) return '人（分詞）';
  if (/^Ac/.test(w.morph)) return '数';
  return null;
};

// ---- 手がかり ----
const FORM = { p: '完了', i: '未完了', w: 'ワウ未完了', q: 'ワウ完了', v: '命令', j: '指示', h: '願望', c: '不定詞（連語形）', a: '不定詞（絶対形）', r: '能動分詞', s: '受動分詞' };
const form = (v) => FORM[v.morph[2]] || null;
const person = (v) => { const m = /^V..([123])(.)(.)/.exec(v.morph); return m ? m[1] + '人称' + (m[3] === 's' ? '単' : '複') : null; };
const nominal = (w) => /^[NA]/.test(w.morph) && w.morph !== 'Np';
const hasArt = (w) => wordsOf.get(w.wid).some((x) => x.i < w.i && x.morph === 'Td') || (/^[NA]..[sdp]d$/.test(w.morph));
const NOT = new Set(['לֹא', 'אַל', 'אַיִן', 'בַּל', 'בִּלְתִּי'].map(nfc)), REL = nfc('אֲשֶׁר'), KI = nfc('כִּי'), IM = nfc('אִם');
const ASK = new Set(['מָה', 'מִי', 'לָמָּה', 'מַדּוּעַ', 'אֵיךְ', 'אַיֵּה'].map(nfc)), AND = nfc('וְ');
const content = (w) => /^[NAV]/.test(w.morph) && w.morph !== 'Np';
// 節の種類：同じ節（かかる動詞が同じ範囲）の最初の語の並びから
const clauseKind = (w) => {
  const v = w.pos === 'verb' ? w.id : w.gv, vs = versesOf.get(w.book + w.verse);
  if (!v) return w.nv ? '動詞の無い節' : null;
  const c = vs.filter((x) => x.gv === v || x.id === v);
  if (c.some((x) => ASK.has(x.l) || x.morph === 'Ti')) return '問い';
  const f = c[0], before = all[f.i - 1], near = [f, before && before.book + before.verse === w.book + w.verse ? before : null].filter(Boolean).map((x) => x.l);
  if (near.includes(REL)) return '関係節'; if (near.includes(KI)) return 'כִּי の節'; if (near.includes(IM)) return 'אִם の節';
  if (c.some((x) => NOT.has(x.l))) return '否定';
  return 'ほか';
};
// 並ぶ語：「A と B」の相手（すぐ隣の語で、同じ品詞、後ろの語が וְ で始まる）
const pair = (w) => {
  const step = (d) => { let i = w.i; const v = w.book + w.verse; while (all[i] && all[i].wid === w.wid) i += d; return all[i] && all[i].book + all[i].verse === v ? wordsOf.get(all[i].wid) : null; };
  const same = (a) => a.find((x) => x.morph[0] === w.morph[0] && x.pos === w.pos), own = wordsOf.get(w.wid), n = step(1), p = step(-1);
  if (n && n[0].l === AND) { const x = same(n); if (x) return x; }
  if (own[0].l === AND && p) { const x = same(p); if (x) return x; }
  return null;
};
// 対句の語：詩の章（文体が10%未満）で、節のもう半分（アトナハで分ける）にある名詞・動詞・形容詞
const other = (w) => {
  if (STYLE.get(w.ch) !== '助詞10%未満（詩）') return [];
  const vs = versesOf.get(w.book + w.verse), at = vs.find((x) => x.t.includes('\u0591')); if (!at) return [];
  const side = (x) => x.wid <= at.wid; return [...new Set(vs.filter((x) => side(x) !== side(w) && content(x)).map((x) => x.l))];
};
const nextWord = (w, d) => { let i = w.i + d; while (all[i] && all[i].wid === w.wid) i += d; if (!all[i] || all[i].book + all[i].verse !== w.book + w.verse) return null; const a = wordsOf.get(all[i].wid); return a.find(content) || a.find((x) => x.morph === 'Np') || a[a.length - 1]; };
const sfxOf = (w) => wordsOf.get(w.wid).find((x) => x.i > w.i && x.morph.startsWith('Sp'));
const nextToken = (w) => { const n = all[w.i + 1]; return n && n.book + n.verse === w.book + w.verse ? n : null; };
const isV = (w) => w.pos === 'verb', gv = (w) => (w.gv ? byId.get(w.gv) : null), hd = (w) => (w.hn ? byId.get(w.hn) : null), V = (w) => (isV(w) ? w : gv(w));
const arg = (v, k) => (v && v[k] ? last(v[k][0]) : null), L = (x) => (x ? x.l : null);
// [名前, 分類, 値]。分類は clues.tsv でまとめる単位
const FEATURES = [
  ['書の区分', 'ジャンル', genre],
  ['文体（散文助詞の割合）', 'ジャンル', (w) => STYLE.get(w.ch) || null],
  ['自分の時制・法', '時制・法', (w) => (isV(w) ? form(w) : null)],
  ['かかる動詞の時制・法', '時制・法', (w) => (gv(w) ? form(gv(w)) : null)],
  ['自分の人称・数', '人称', (w) => (isV(w) ? person(w) : null)],
  ['かかる動詞の人称・数', '人称', (w) => (gv(w) ? person(gv(w)) : null)],
  ['かかる動詞の語幹', '語幹', (w) => (gv(w) ? gv(w).stem : null)],
  ['かかる動詞', 'かかる動詞の語', (w) => L(gv(w))],
  ['主語の種類', '主語・目的語の種類', (w) => kind(arg(V(w), 'sb'))],
  ['目的語の種類', '主語・目的語の種類', (w) => (V(w) && !(V(w).ob || []).length ? 'なし' : kind(arg(V(w), 'ob')))],
  ['主語の語', '主語・目的語の語', (w) => L(arg(V(w), 'sb'))],
  ['目的語の語', '主語・目的語の語', (w) => L(arg(V(w), 'ob'))],
  ['冠詞', '冠詞・数・性・形', (w) => (nominal(w) ? (hasArt(w) ? 'あり' : 'なし') : null)],
  ['数', '冠詞・数・性・形', (w) => (nominal(w) ? { s: '単数', p: '複数', d: '双数' }[w.morph[3]] || null : null)],
  ['性', '冠詞・数・性・形', (w) => (/^A/.test(w.morph) ? w.morph[2] : /^V.[rs]/.test(w.morph) ? w.morph[3] : w.morph[0] === 'V' ? w.morph[4] : null) || null],
  ['連語形', '冠詞・数・性・形', (w) => (nominal(w) ? { a: '絶対形', c: '連語形', d: '限定形' }[w.morph[4]] || null : null)],
  ['接尾辞の人称', '接尾辞', (w) => { const s = sfxOf(w); return s ? s.morph.slice(2, 3) + '人称' + (s.morph[4] === 's' ? '単' : '複') : 'なし'; }],
  ['接尾辞・後ろの名詞の種類', '後ろからかかる名詞', (w) => { const s = sfxOf(w); return kind(w.gen ? last(w.gen) : s ? last(s.id) : null); }],
  ['後ろからかかる名詞', '後ろからかかる名詞', (w) => (w.gen ? L(last(w.gen)) : null)],
  ['節の中での役割', '節の種類・役割', (w) => w.cr || null],
  ['節の種類', '節の種類・役割', clauseKind],
  ['前に付く前置詞', '前置詞句', (w) => { const p = wordsOf.get(w.wid).find((x) => x.i < w.i && x.morph === 'R'); return p ? p.l : 'なし'; }],
  ['中心の名詞', '前置詞句', (w) => L(hd(w) && last(hd(w).id))],
  ['中心の名詞の種類', '前置詞句', (w) => (w.hc ? (L(nextToken(w)) === REL ? 'אֲשֶׁר の節' : '節') : kind(hd(w) && last(hd(w).id)))],
  ['中心の名詞の冠詞', '前置詞句', (w) => (hd(w) && nominal(hd(w)) ? (hasArt(hd(w)) ? 'あり' : 'なし') : null)],
  ['中心の名詞の数', '前置詞句', (w) => (hd(w) && nominal(hd(w)) ? hd(w).morph[3] : null)],
  ['前置詞句がかかる名詞', '前置詞句', (w) => (w.host ? L(byId.get(w.host)) : w.dir ? '節にじかに' : null)],
  ['前置詞句がかかる名詞の種類', '前置詞句', (w) => (w.host ? kind(byId.get(w.host)) : null)],
  ['前の語', '隣の語', (w) => L(nextWord(w, -1))],
  ['次の語', '隣の語', (w) => L(nextWord(w, 1))],
  ['並ぶ語', '並行する語', (w) => L(pair(w))],
  ['対句の語', '並行する語', other],
];
const values = (w) => { const o = []; FEATURES.forEach(([, , f], j) => { const v = f(w); if (Array.isArray(v)) for (const x of v) o.push(j + '\t' + x); else if (v) o.push(j + '\t' + v); }); return o; };

// ---- 割り当ての読み込み ----
const cat = [], rowsOf = new Map();
for (const b of ['100', '20-99', '5-19', '1-4']) {
  const dir = path.join(ROOT, 'assignments', BANDS[b].assignOut);
  const labels = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'catalog', BANDS[b].file + '.json'), 'utf8')).entries.map((e) => [e.no, e.senses]));
  for (const e of JSON.parse(fs.readFileSync(path.join(dir, 'conditions.json'), 'utf8')).entries) if (e.undecided) cat.push({ ...e, band: b, labels: labels.get(e.no).map((s) => s.label) });
  for (const f of fs.readdirSync(path.join(dir, 'data')).sort()) for (const v of Object.values(JSON.parse(fs.readFileSync(path.join(dir, 'data', f), 'utf8')).verses)) for (const [id, no, s, by] of v) { if (!rowsOf.has(no)) rowsOf.set(no, []); rowsOf.get(no).push([id, s, by]); }
}
// ---- 測る ----
const readRows = fs.readFileSync(path.join(OUT, 'readings.tsv'), 'utf8').trim().split('\n').slice(1).map((l) => { const [id, no, y, from] = l.split('\t'); return { id, no: +no, y: y.split('/').map(Number), from }; });
(async () => {
const jobs = cat.map((e) => {
  const idx = new Map(), names = [], kinds = [], num = (v) => { if (!idx.has(v)) { const [j, x] = v.split('\t'); idx.set(v, names.length); names.push(`${FEATURES[j][0]}＝${x}`); kinds.push(FEATURES[j][1]); } return idx.get(v); };
  const train = [], open = [];
  for (const [id, s, by] of rowsOf.get(e.no)) { const w = byId.get(id), t = { id, x: values(w).map(num), y: s === null ? null : s - 1, by, ch: w.ch }; (s === null ? open : train).push(t); }
  return { e: { no: e.no, lemma: e.lemma, strong: e.strong, stem: e.stem, band: e.band, assigned: e.assigned, labels: e.labels, senses: e.senses.map((s) => ({ assigned: s.assigned })) }, train, open, names, kinds, seen: Object.fromEntries(readRows.filter((r) => r.no === e.no).map((r) => [r.id, r.y])) };
}).sort((a, b) => b.train.length * b.open.length - a.train.length * a.open.length);
const res = [];
await Promise.all(Array.from({ length: Math.min(4, os.cpus().length) }, () => new Promise((done, fail) => {
  const w = new Worker(__filename); w.on('error', fail);
  const next = () => { const j = jobs.shift(); if (j) w.postMessage(j); else { w.postMessage(null); done(); } };
  w.on('message', (m) => { res.push(m); next(); }); next();
})));
res.sort((a, b) => a.r.e.no - b.r.e.no);
const ent = res.map((x) => x.r), ruleRows = res.flatMap((x) => x.rules), mergeRows = res.flatMap((x) => x.merges), picks = res.flatMap((x) => x.picks), pureRows = res.flatMap((x) => x.pure), clue = new Map(), total = { cv: [0, 0, 0], co: [0, 0, 0], perm: sum(ent, (r) => r.perm) };
for (const x of res) {
  for (const m of ['cv', 'co']) x.r[m].forEach((n, i) => { total[m][i] += n; });
  for (const [c, v] of Object.entries(x.clue)) { if (!clue.has(c)) clue.set(c, { any: 0, single: 0, only: 0, n: 0, right: 0 }); for (const k of Object.keys(v)) clue.get(c)[k] += v[k]; }
}

// ---- 読んだ用例との突き合わせ ----
const read = new Map(readRows.map((r) => [r.id, r])), pickOf = new Map(picks.map((p) => [p[0], p])), score = () => ({ n: 0, first: 0, any: 0 });
const mark = (m, k, r, p) => { if (!m.has(k)) m.set(k, score()); const s = m.get(k); s.n++; if (r.y[0] === p) s.first++; if (r.y.includes(p)) s.any++; };
const byEntry = new Map(), byRule = new Map(), byClue = new Map(), rnd = score(), rndOther = score(), REREAD = new Set(readRows.filter((r) => r.from === '見出し別の追加').map((r) => r.no));
for (const r of readRows) {
  const p = pickOf.get(r.id); if (!p) continue;
  mark(byEntry, r.no, r, p[2]); for (const k of p[3]) mark(byRule, r.no + '\t' + k, r, p[2]); for (const c of p[4]) mark(byClue, c, r, p[2]);
  if (r.from !== '見出し別の追加') for (const s of REREAD.has(r.no) ? [rnd] : [rnd, rndOther]) { s.n++; if (r.y[0] === p[2]) s.first++; if (r.y.includes(p[2])) s.any++; }
}
const hit = (m, k) => { const s = m.get(k); return s ? [s.n, s.any] : ['', '']; };
// 統合後の的中。決まらない側は母数が大きいので、二つの無作為標本をそれぞれの件数で重みづける
const merged = new Map(ent.flatMap((r) => (r.best ? r.best.list : []))), mergeHit = {}, amb = {};
for (const from of ['無作為・決まる側', '無作為・決まらない側']) { const a = readRows.filter((r) => r.from === from), d = a.filter((r) => merged.has(r.id)); mergeHit[from] = { read: a.length, decided: d.length, right: d.filter((r) => merged.get(r.id).some((y) => r.y.includes(y))).length }; amb[from] = a.filter((r) => r.y.length > 1).length; }
const MR = new Map(); for (const r of readRows) if (merged.has(r.id)) { if (!MR.has(r.no)) MR.set(r.no, [0, 0]); const m = MR.get(r.no); m[0]++; if (merged.get(r.id).some((y) => r.y.includes(y))) m[1]++; }

// ---- 書き出し ----
const tsv = (h, rows) => [h, ...rows].map((r) => r.join('\t')).join('\n') + '\n', files = new Map();
ent.sort((a, b) => b.open - a.open || a.e.no - b.e.no);
files.set('entries.tsv', tsv(['帯', '番号', '見出し', 'Strong', '語幹', '語義の数', '割り当て済み', '未決定', '手がかりで決まる見込み', '決まる先（語義:件数）', '手がかりが食い違う', '件数の少ない組み合わせだけ', 'もともとの偏りだけ', '手がかりなし', '読んだ件数', '読んで合った件数', '偶然でも決まる件数', '的中（章を外す）', '的中（条件を外す）', 'まとめない場合（純度だけ）', '一番効く統合', '統合後に決まる件数', '統合後を読んだ件数', '同・合った件数'],
  ent.map((r) => [r.e.band, r.e.no, r.e.lemma, r.e.strong, r.e.stem || '', r.e.senses.length, r.e.assigned, r.open, r.ok, r.to.map((n, j) => (n ? `${j + 1}:${n}` : '')).filter(Boolean).join(' '), r.clash, r.few, r.flat, r.open - r.ok - r.clash - r.few - r.flat, ...hit(byEntry, r.e.no), r.perm, r.cv[0] ? `${pct(r.cv[1], r.cv[0])}%（${r.cv[0]}）` : '', r.co[0] ? `${pct(r.co[1], r.co[0])}%（${r.co[0]}）` : '', r.now, r.best ? r.best.s : '', r.best ? r.best.n : '', ...(MR.get(r.e.no) || ['', ''])])));
ruleRows.sort((a, b) => a[0] - b[0] || b[9] - a[9] || (a[3] < b[3] ? -1 : 1));
files.set('rules.tsv', tsv(['番号', '見出し', '語幹', '手がかり', '語義', '語義の名', '割り当て済みの用例', '純度%', '純度の下限', '当たる未決定', '読んだ件数', '読んで合った件数'], ruleRows.map((x) => [...x, ...hit(byRule, x[0] + '\t' + x[3])])));
mergeRows.sort((a, b) => b[9] - a[9] || a[0] - b[0]);
files.set('merges.tsv', tsv(['番号', '見出し', '語幹', '語義の数', 'まとめる語義', '語義の名', '未決定', 'まとめない場合', 'まとめた場合', '増える件数', '読んだ件数', '読んで合った件数'], mergeRows));
files.set('clues.tsv', tsv(['手がかりの分類', '決まる見込みに関わる件数', '単独の手がかりで決まる件数', 'この分類だけで決まる件数', '的中（条件を外す）%', '同・件数', '読んだ件数', '読んで合った件数', '読んだ的中%'], [...clue].sort((a, b) => b[1].any - a[1].any).map(([c, v]) => [c, v.any, v.single, v.only, pct(v.right, v.n), v.n, ...hit(byClue, c), pct(hit(byClue, c)[1], hit(byClue, c)[0])])));
files.set('picks.tsv', tsv(['tokenId', '番号', '手がかりが指す語義', '手がかり'], picks.map((p) => [p[0], p[1], p[2], p[3].join('；')]).sort((a, b) => (a[0] < b[0] ? -1 : 1))));
pureRows.sort((a, b) => a[0] - b[0] || b[7] - a[7] || (a[3] < b[3] ? -1 : 1));
files.set('purity.tsv', tsv(['番号', '見出し', '語幹', '手がかり', '用例（値が35件以上）', 'もともとの割合%', '純度%', '差', '用例（値が35件未満）'], pureRows));
const entryOpen = ['100', '20-99', '5-19', '1-4'].flatMap((b) => JSON.parse(fs.readFileSync(path.join(ROOT, 'catalog', BANDS[b].file + '.json'), 'utf8')).undecided.map((u) => [b, u]));
files.set('entry-undecided.tsv', tsv(['帯', '見出し', 'Strong', '用例', '理由の記号', '理由'], entryOpen.map(([b, u]) => [b, u.lemma, u.strong || '', u.tokens, u.reason || u.code || '', (u.text || u.note || '').replace(/\s+/g, ' ')])));
const S = (f) => sum(ent, f), est = sum(ent, (r) => { const h = byEntry.get(r.e.no); return r.ok * (REREAD.has(r.e.no) && h ? h.any / h.n : rndOther.any / rndOther.n); });
files.set('summary.json', JSON.stringify({ status: 'draft', undecided: S((r) => r.open), entries: ent.length, decidable: S((r) => r.ok), clash: S((r) => r.clash), fewOnly: S((r) => r.few), flatOnly: S((r) => r.flat), none: S((r) => r.open - r.ok - r.clash - r.few - r.flat), byChance: total.perm,
  heldOutChapters: { tokens: total.cv[2], predicted: total.cv[0], right: total.cv[1] }, heldOutConditions: { tokens: total.co[2], predicted: total.co[0], right: total.co[1], senseKept: { predicted: S((r) => r.co2[0]), right: S((r) => r.co2[1]) } },
  read: { randomDecidable: rnd, randomDecidableOtherEntries: rndOther, estimatedRight: Math.round(est), ambiguous: amb, merged: mergeHit }, entryUndecided: { entries: entryOpen.length, tokens: sum(entryOpen, (x) => x[1].tokens) }, purityOnly: S((r) => r.now), twoSenses: S((r) => (r.e.senses.length === 2 ? r.open : 0)), bestMerge: S((r) => (r.best ? r.best.n : r.now)) }, null, 1) + '\n');
let bad = 0;
for (const [f, s] of files) { const p = path.join(OUT, f); if (CHECK) { if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== s) { bad++; console.error('一致しない: ' + f); } } else fs.writeFileSync(p, s); }
console.log(files.get('summary.json')); if (CHECK) { console.log(bad ? `不一致 ${bad}` : '再生成結果と一致'); process.exit(bad ? 1 : 0); }
})();
