#!/usr/bin/env node
/**
 * audit-lxx-strong.cjs — Strong 対応表（strong_dict.json）と七十人訳の strong 欄の実測（#819。読み取りのみ）
 *
 * 使い方:
 *   node scripts/audit-lxx-strong.cjs               # 件数を表示する。データは書き換えない
 *   node scripts/audit-lxx-strong.cjs --out <dir>   # 一覧（TSV）を <dir> に書き出す（表に無い見出し語は裏づけの経路がある A〜D だけ）
 *
 * 数えるもの:
 *   1. 新約で2つ以上の番号を持つ見出し語（表は1つだけを持つ）と、語形で番号が決まる七十人訳の語数
 *   2. 新約の今の番号と違う番号が表に残っている見出し語（古い番号）
 *   3. 表に無い見出し語。番号の裏づけが取れるか、どの経路で取れるか
 * 番号の裏づけは新約原文（public/bible_data/nt）の見出し語・語形と番号だけから取る。
 * 見出し語の書き方の違いは、機械的な組み立てと Swete 版の語の見出し（GLAUx）の2つを突き合わせる。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const BD = path.join(ROOT, 'public/bible_data');
const SW = path.join(ROOT, 'public/assets/data/lxx-swete');
const J = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const outDir = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : null;

const nfc = (s) => String(s || '').normalize('NFC');
const strip = (s) => String(s || '').normalize('NFD').replace(/[^\p{L}]/gu, '').toLowerCase().replace(/ς/g, 'σ');
const cap = (s) => /^\p{Lu}/u.test(String(s || '').normalize('NFC'));
const num = (s) => String(s).replace(/^G/, '');
const inc = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
const sub = (m, k) => { if (!m.has(k)) m.set(k, new Map()); return m.get(k); };
const load = (c) => fs.readdirSync(path.join(BD, c)).sort().flatMap((b) => fs.readdirSync(path.join(BD, c, b)).filter((f) => /^\d+\.json$/.test(f))
  .sort((x, y) => parseInt(x, 10) - parseInt(y, 10)).flatMap((f) => J(path.join(BD, c, b, f)).map((t) => ({ b, ref: t.ref, lemma: nfc(t.lemma), text: t.text, strong: num(t.strong || ''), morph: t.morph }))));

/* 語形の鍵：アクセントだけを外す（気息・ι下書き・分音記号は残す。ἦς と ᾖς を混ぜない） */
const form = (s) => String(s || '').normalize('NFD').replace(/[\u0300\u0301\u0342]/g, '').normalize('NFC').replace(/[^\p{L}\p{M}]/gu, '').toLowerCase().replace(/ς/g, 'σ');
const rawDict = Object.entries(J(path.join(BD, 'strong_dict.json')));
/* 同じ見出し語が文字コード違い（U+1F7D と U+03CE など）で2つあるときは、七十人訳が使う NFC の鍵を採る */
const dict = new Map([...rawDict.filter(([k]) => k !== nfc(k)), ...rawDict.filter(([k]) => k === nfc(k))].map(([k, v]) => [nfc(k), v]));
const dup = rawDict.filter(([k]) => k !== nfc(k) && rawDict.some(([x]) => x === nfc(k)));
const nt = load('nt'), lxx = load('lxx');
const lxxN = new Map(); for (const t of lxx) inc(lxxN, t.lemma);

/* 新約：見出し語 → 番号 → 語数、見出し語 → 語形 → 番号 → 語数 */
const ntNum = new Map(), ntForm = new Map();
for (const t of nt) { inc(sub(ntNum, t.lemma), t.strong); inc(sub(sub(ntForm, t.lemma), form(t.text)), t.strong); }
const byKey = new Map(); for (const l of ntNum.keys()) { const k = strip(l); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(l); }
const fmt = (m) => [...m].sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s}×${n}`).join(' ');

/* 見出し語（新約）と語形から番号を引く。1つに決まらなければ null */
function numberFor(l, text) {
  const m = ntNum.get(l); if (!m) return null;
  if (m.size === 1) return { s: [...m.keys()][0], how: '1語1番号' };
  const f = ntForm.get(l).get(form(text)); if (!f) return null;
  const [[s, n]] = [...f].sort((a, b) => b[1] - a[1]); const all = [...f.values()].reduce((a, b) => a + b, 0);
  /* 新約で番号が1つだけの語形。例外が5%以下の語形は「ほぼ」として別に数える */
  return f.size === 1 ? { s, how: '語形' } : n / all >= 0.95 && all >= 8 ? { s, how: 'ほぼ' } : null;
}

/* 1. 番号が2つ以上の見出し語 */
const multi = [];
for (const [l, m] of ntNum) {
  if (m.size < 2 || !dict.has(l)) continue;
  const top = [...m].sort((a, b) => b[1] - a[1])[0][0];
  multi.push({ l, dict: dict.get(l), nt: fmt(m), top, n: lxxN.get(l) || 0, same: 0, diff: 0, nsame: 0, ndiff: 0, none: 0, open: 0 });
}
const mi = new Map(multi.map((r) => [r.l, r]));
const openForms = new Map();
for (const t of lxx) {
  const r = mi.get(t.lemma); if (!r) continue;
  const x = numberFor(t.lemma, t.text);
  if (!x) { r[ntForm.get(t.lemma).has(form(t.text)) ? 'open' : 'none']++; inc(sub(openForms, t.lemma), form(t.text)); } else r[(x.how === 'ほぼ' ? 'n' : '') + (x.s === r.dict ? 'same' : 'diff')]++;
}
multi.sort((a, b) => b.n - a.n);

/* 2. 新約の今の番号に無い番号が表に残るもの */
const stale = [...dict].filter(([l, v]) => ntNum.has(l) && !ntNum.get(l).has(v)).map(([l, v]) => ({ l, dict: v, nt: fmt(ntNum.get(l)), n: lxxN.get(l) || 0 })).sort((a, b) => b.n - a.n);
const orphan = [...dict].filter(([l]) => !ntNum.has(l)).map(([l, v]) => ({ l, dict: v, other: [...ntNum].filter(([, m]) => m.has(v)).map(([k]) => k).join(' '), n: lxxN.get(l) || 0 })).sort((a, b) => b.n - a.n);

/* 3. 表に無い見出し語 */
const LM = J(path.join(SW, 'lemma-map.json'));
const spell = new Map([...Object.entries(LM.spelling), ...Object.entries(LM.voice), ...Object.entries(LM.capital)].map(([a, b]) => [nfc(a), nfc(b)]));
const spellKey = new Map([...spell].map(([a, b]) => [strip(a), b]));
const distinct = new Set(Object.keys(LM.distinct).map(nfc));
/* 新約の見出し語に当てる：同形 → 対応表 → 記号を除いて同じ（1つだけ・大小文字の別が同じ） */
function toNt(l) {
  l = nfc(l);
  if (ntNum.has(l)) return l;
  if (spell.has(l) && ntNum.has(spell.get(l))) return spell.get(l);
  if (distinct.has(l)) return null;
  const c = (byKey.get(strip(l)) || []).filter((x) => cap(x) === cap(l));
  return c.length === 1 ? c[0] : null;
}
/* 「動詞＋前置詞」に分かれた見出し語を組み立てる。候補を作り、新約の見出し語に1つだけ当たるときだけ採る */
const V = /^[αεηιουω]/;
function join(p, v, rough) {
  p = strip(p);
  if (p === 'εκ' || p === 'εξ') return [V.test(v) ? 'εξ' + v : 'εκ' + v];
  if (p === 'εν') return [/^[πβφμψ]/.test(v) ? 'εμ' + v : /^[κγχξ]/.test(v) ? 'εγ' + v : /^λ/.test(v) ? 'ελ' + v : 'εν' + v, 'εν' + v];
  if (p === 'συν') return [/^[πβφμψ]/.test(v) ? 'συμ' + v : /^[κγχξ]/.test(v) ? 'συγ' + v : /^λ/.test(v) ? 'συλ' + v : /^σ[^αεηιουω]|^ζ/.test(v) ? 'συ' + v : /^σ/.test(v) ? 'συσ' + v : 'συν' + v, 'συν' + v];
  if (V.test(v) && /[αο]$/.test(p) && p !== 'προ') { const e = p.slice(0, -1); return [rough ? e.replace(/τ$/, 'θ').replace(/π$/, 'φ') + v : e + v, p + v]; }
  if (V.test(v) && p === 'επι') return [rough ? 'εφ' + v : 'επ' + v, 'επι' + v];
  if (V.test(v) && p === 'αντι') return [rough ? 'ανθ' + v : 'αντ' + v];
  if (/^ρ/.test(v) && /[αοι]$/.test(p)) return [p + 'ρ' + v, p + v];
  return [p + v];
}
function compose(l) {
  const [verb, ...pre] = l.split(' ');
  const verbs = new Set([verb, ...(spell.has(verb) ? [spell.get(verb)] : [])]);
  const hit = new Set();
  for (const v0 of verbs) {
    let cur = [[strip(v0), /\u0314/.test(v0.normalize('NFD').slice(0, 4))]];
    for (const p of pre.slice().reverse()) cur = cur.flatMap(([v, r]) => join(p, v, r).map((x) => [x, /\u0314/.test(p.normalize('NFD'))]));
    for (const [k] of cur) { for (const x of byKey.get(k) || []) if (!cap(x)) hit.add(x); if (spellKey.has(k) && ntNum.has(spellKey.get(k))) hit.add(spellKey.get(k)); }
  }
  return hit.size === 1 ? [...hit][0] : null;
}
/* Swete 版：書＋語形 → GLAUx の見出し */
const sw = new Map();
for (const b of fs.readdirSync(SW, { withFileTypes: true })) if (b.isDirectory()) for (const f of fs.readdirSync(path.join(SW, b.name))) for (const v of J(path.join(SW, b.name, f)).verses) for (const w of v.w) for (const l of [].concat(w[3] || [])) inc(sub(sw, b.name + strip(w[0])), nfc(l));
const swOf = (t) => { const m = sw.get(t.b + strip(t.text)); return m && m.size === 1 ? [...m.keys()][0] : null; };

const missTok = new Map(); for (const t of lxx) if (!dict.has(t.lemma)) { if (!missTok.has(t.lemma)) missTok.set(t.lemma, []); missTok.get(t.lemma).push(t); }
/* CATSS は ἐρῶ・εἶπον をまとめて εἶπον とする。新約の見出しは λέγω（語形で番号が決まる） */
const HAND = new Map([['εἶπον', 'λέγω']].map(([a, b]) => [nfc(a), nfc(b)]));
const miss = [];
for (const [l, ts] of missTok) {
  const mech = HAND.get(l) || (/ /.test(l) ? compose(l) : toNt(l));
  const g = new Map(); let seen = 0;
  for (const t of ts) { const x = swOf(t); if (x) { seen++; inc(g, x); } }
  const top = [...g].sort((a, b) => b[1] - a[1])[0];
  const gl = top && top[1] / seen >= 0.8 ? top[0] : null;
  let gnt = gl ? toNt(gl) : null; if (gnt && !/ /.test(l) && cap(gnt) !== cap(l)) gnt = null;   /* 名と普通名詞を取り違えない（Ηλιου＝エリヤ と ἥλιος） */
  let cls;
  if (mech && gnt) cls = mech === gnt ? 'A 2つの経路が一致' : 'D 2つの経路が食い違う';
  else if (mech && gl) cls = 'D 2つの経路が食い違う';
  else if (mech) cls = 'B 組み立てだけ';
  else if (gnt) cls = 'C Swete だけ';
  else cls = gl ? 'E 新約に無い語（Swete の見出しでも）' : 'F 新約に無い見出し（裏づけなし）';
  const target = cls[0] === 'D' ? null : mech || gnt; let ok = 0;
  const nums = new Map();
  if (target) for (const t of ts) { const x = numberFor(target, t.text); if (x) { ok++; inc(nums, x.s + (x.how === 'ほぼ' ? '≈' : '')); } }
  miss.push({ l, n: ts.length, cls, mech: mech || '', gl: gl || '', gn: top ? `${top[1]}/${seen}` : '0', ok, nums: fmt(nums), ref: ts[0].ref });
}
miss.sort((a, b) => b.n - a.n);

/* 表の番号が、辞書（lexicon-lite）で別の語の見出しになっているもの */
const lite = J(path.join(ROOT, 'public/assets/data/lexicon/lexicon-lite.json'));
const wrongHead = [...dict].filter(([l, v]) => lxxN.has(l) && lite['grc:G' + v] && strip(lite['grc:G' + v].headword) !== strip(l)).map(([l, v]) => ({ l, dict: v, head: lite['grc:G' + v].headword, nt: ntNum.has(l) ? fmt(ntNum.get(l)) : '（新約に無い見出し）', n: lxxN.get(l) })).sort((a, b) => b.n - a.n);
const noJa = multi.filter((r) => r.n && lite['grc:G' + r.dict] && !lite['grc:G' + r.dict].gloss_ja);

/* 引き方の確かめ：表に番号がある見出し語（番号1つ）で Swete の見出しから引いた番号が合う率 */
let vN = 0, vOk = 0; const vBad = new Map();
for (const t of lxx) { if (!dict.has(t.lemma) || !ntNum.has(t.lemma) || ntNum.get(t.lemma).size > 1) continue; const g = swOf(t); const x = g && toNt(g); if (!x) continue; vN++; if (x === t.lemma) vOk++; else inc(vBad, `${t.lemma}→${x}`); }

/* 語形で引き直したとき、日本語の訳語が出るようになる語 */
let jaNow = 0, jaNew = 0, numNow = 0; const hasJa = (v) => !!(lite['grc:G' + v] && lite['grc:G' + v].gloss_ja);
for (const t of lxx) { if (!mi.has(t.lemma)) continue; const x = numberFor(t.lemma, t.text); numNow++; if (hasJa(dict.get(t.lemma))) jaNow++; if (hasJa(x ? x.s : dict.get(t.lemma))) jaNew++; }

const S = (a, f) => a.reduce((x, r) => x + f(r), 0);
const show = (h, a) => { console.log('\n## ' + h); for (const r of a) console.log(r); };
console.log(`表 ${dict.size}見出し語／新約 ${ntNum.size}見出し語 ${nt.length}語／七十人訳 ${lxxN.size}見出し語 ${lxx.length}語（strong あり ${lxx.filter((t) => t.strong).length}）`);
const mu = multi.filter((r) => r.n);
show('1. 番号が2つ以上の見出し語', [`全体 ${multi.length}、うち七十人訳に出る ${mu.length}（${S(mu, (r) => r.n)}語）`,
  `語形で番号が1つに決まる：今と同じ ${S(mu, (r) => r.same)}／今と違う ${S(mu, (r) => r.diff)}`, `ほぼ決まる（例外5%以下）：今と同じ ${S(mu, (r) => r.nsame)}／今と違う ${S(mu, (r) => r.ndiff)}`, `決まらない：新約に無い語形 ${S(mu, (r) => r.none)}／番号が割れる語形 ${S(mu, (r) => r.open)}`,
  `表の番号が新約で最多の番号と違う ${multi.filter((r) => r.dict !== r.top).length}（七十人訳 ${S(multi.filter((r) => r.dict !== r.top), (r) => r.n)}語）`,
  `番号から日本語の訳語が引ける語：今 ${jaNow}／語形で引き直すと ${jaNew}（${numNow}語中）`, `表の番号に日本語の訳語が無い ${noJa.length}（${S(noJa, (r) => r.n)}語）`, ...mu.slice(0, 25).map((r) => `  ${r.l} 表=${r.dict} 最多=${r.top} 七十人訳${r.n}：同${r.same}+${r.nsame} 違${r.diff}+${r.ndiff} 語形なし${r.none} 割れ${r.open}`),
  `同じ見出し語が文字コード違いで2つある ${dup.length}（番号も違う ${dup.filter(([k, v]) => v !== dict.get(nfc(k))).map(([k, v]) => `${nfc(k)} ${dict.get(nfc(k))}/${v}`).join('、')}）`]);
show('2. 古い番号', [`新約の今の番号に無い ${stale.length}見出し語、七十人訳 ${stale.filter((r) => r.n).length}（${S(stale, (r) => r.n)}語）`, ...stale.filter((r) => r.n).map((r) => `  ${r.l} 表=${r.dict} 新約=${r.nt} 七十人訳${r.n}`),
  `見出し語が今の新約に無い ${orphan.length}、七十人訳 ${orphan.filter((r) => r.n).length}（${S(orphan, (r) => r.n)}語）`, ...orphan.filter((r) => r.n).map((r) => `  ${r.l} 表=${r.dict}（新約の見出し ${r.other || '無し'}）${r.n}`)]);
show('表の番号が辞書では別の語の見出し', [`${wrongHead.length}（${S(wrongHead, (r) => r.n)}語）`, ...wrongHead.map((r) => `  ${r.l} 表=${r.dict}＝${r.head} 新約=${r.nt} ${r.n}`)]);
const C = {}; for (const r of miss) { const c = C[r.cls] = C[r.cls] || { 見出し語: 0, 語: 0, 番号が決まる語: 0 }; c.見出し語++; c.語 += r.n; c.番号が決まる語 += r.ok; }
show('3. 表に無い見出し語', [`${miss.length}見出し語 ${S(miss, (r) => r.n)}語（うち前置詞で割れた見出し ${miss.filter((r) => / /.test(r.l)).length}、${S(miss.filter((r) => / /.test(r.l)), (r) => r.n)}語）`, ...Object.keys(C).sort().map((k) => `  ${k}：${JSON.stringify(C[k])}`)]);
const as = new Map(); for (const line of fs.readFileSync(path.join(ROOT, 'public/assets/data/abbott-smith.tsv'), 'utf8').split('\n').slice(1)) { const c = line.split('\t'); if (c[1]) as.set(nfc(c[1].trim()), c[0]); }
const asHit = miss.filter((r) => /^[EF]/.test(r.cls) && as.has(r.l));
console.log(`\nE・F のうち Abbott-Smith に同じ見出しがある語（底本に無く番号だけある語の候補）：${asHit.length}（${S(asHit, (r) => r.n)}語） ${asHit.slice(0, 40).map((r) => `${r.l}=${as.get(r.l)}×${r.n}`).join(' ')}`);
const sfx = nt.filter((t) => /[a-z+]/.test(t.strong)); console.log(`新約で枝番・複合の番号を持つ語 ${sfx.length}（枝番 ${sfx.filter((t) => /[a-z]$/.test(t.strong)).length}）`);
console.log(`\n引き方の確かめ（番号1つの見出し語）：${vOk}/${vN}＝${(100 * vOk / vN).toFixed(2)}%`, fmt(vBad).split(' ').slice(0, 25).join(' '));

if (outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const tsv = (n, h, rows) => fs.writeFileSync(path.join(outDir, n), [h, ...rows].map((r) => r.map((x) => String(x).replace(/[\t\n]/g, ' ')).join('\t')).join('\n') + '\n');
  tsv('multi.tsv', ['見出し語', '表の番号', '新約で最多', '新約の番号×語数', '七十人訳の語数', '語形で今と同じ', '語形で今と違う', 'ほぼ：今と同じ', 'ほぼ：今と違う', '新約に無い語形', '番号が割れる語形', '決まらない語形の一覧'], multi.map((r) => [r.l, r.dict, r.top, r.nt, r.n, r.same, r.diff, r.nsame, r.ndiff, r.none, r.open, openForms.has(r.l) ? fmt(openForms.get(r.l)) : '']));
  tsv('stale.tsv', ['見出し語', '表の番号', '新約の番号×語数', '七十人訳の語数', '種別'], [...stale.map((r) => [r.l, r.dict, r.nt, r.n, '番号が古い']), ...orphan.map((r) => [r.l, r.dict, r.other, r.n, '見出し語が今の新約に無い（3列目はその番号の見出し）'])]);
  tsv('missing.tsv', ['見出し語', '語数', '区分', '組み立て・対応表', 'Swete の見出し', 'Swete の一致', '番号が決まる語数', '番号×語数', '最初の箇所'], miss.filter((r) => /^[A-D]/.test(r.cls)).map((r) => [r.l, r.n, r.cls, r.mech, r.gl, r.gn, r.ok, r.nums, r.ref]));
  const bk = new Map(); const cls = new Map(miss.map((r) => [r.l, r.cls[0]]));
  for (const t of lxx) { const r = bk.get(t.b) || bk.set(t.b, { n: 0, has: 0, multi: 0, stale: 0, A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 }).get(t.b); r.n++; if (t.strong) r.has++; if (mi.has(t.lemma)) r.multi++; if (stale.some((x) => x.l === t.lemma)) r.stale++; if (cls.has(t.lemma)) r[cls.get(t.lemma)]++; }
  tsv('books.tsv', ['書', '語', 'strong あり', '番号が2つ以上の見出し語', '古い番号', '表に無い', 'A', 'B', 'C', 'D', 'E', 'F'], [...bk].map(([b, r]) => [b, r.n, r.has, r.multi, r.stale, r.n - r.has, r.A, r.B, r.C, r.D, r.E, r.F]));
}
