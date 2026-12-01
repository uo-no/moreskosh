#!/usr/bin/env node
/* 頻度帯ごとの同定ドラフトを proper-nouns/drafts/<Strong>.json に書く（キュー #421〜#424）。
   形式・割り当ての検査は build-pilot-drafts.cjs（パイロット33レンマ）と同じ。パイロットのドラフトは触らない。
   判断は band-judgments-<帯>.cjs（人が書く正本）。本文（public/bible_data/nt）のトークンに当てて割り当て、次を検査する：
     - 帯のレンマ数・トークン数が target-list.json と一致する（合わなければ書かずに止まる）
     - refs が実在のトークンに当たる／同じトークンを二重に割り当てない／全トークンがちょうど一度ずつどこかに入る
     - 節に同じ lemmaId が2つ以上あるとき、"#n" なしの ref は使えない（取り違え防止）
     - identifications の count 合計 ＝ total（＝ target-list.json の total）、roles があれば roles の合計 ＝ 人物の count
   実行: node proper-nouns/tools/build-band-drafts.cjs <帯>            … 生成（帯：10-19 / 5-9 / 2-4 / 1）
         node proper-nouns/tools/build-band-drafts.cjs <帯> --check    … drafts/ を読んで count 合計＝total 等を機械確認 */
'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT, collectProper, summarize, band: bandOf, EXCLUDED } = require('./lib.cjs');
const R = require('./renderings-ja.cjs');

const BAND = process.argv[2];
if (!['10-19', '5-9', '2-4', '1'].includes(BAND)) { console.error('使い方: build-band-drafts.cjs <10-19|5-9|2-4|1> [--check]'); process.exit(2); }
const DRAFTS = path.join(ROOT, 'proper-nouns/drafts');
const target = JSON.parse(fs.readFileSync(path.join(ROOT, 'proper-nouns/target-list.json'), 'utf8'));
const items = target.items.filter((e) => e.band === BAND);
const bandIds = items.map((e) => e.lemmaId);
const fileOf = (lemmaId) => lemmaId.replace(/^grc:/, '') + '.json';
const EXPECT = target.totals.bands[BAND];

/* 着手時の確認：target-list の帯が、指示の件数（レンマ数・トークン数）と一致するか */
/* 帯 1 は #424 では 252 だったが、#432 で πατήρ（G3962）を同定の対象から外して 251 */
const BRIEF = { '10-19': [33, 426], '5-9': [50, 340], '2-4': [172, 439], '1': [251, 251] }[BAND];
const bandTokens = items.reduce((s, e) => s + e.total, 0);
if (items.length !== BRIEF[0] || bandTokens !== BRIEF[1] || EXPECT.lemmas !== BRIEF[0] || EXPECT.tokens !== BRIEF[1]) {
  console.error(`STOP: 帯 ${BAND} は指示（${BRIEF[0]}レンマ・${BRIEF[1]}トークン）と target-list（${items.length}レンマ・${bandTokens}トークン）が合わない`);
  process.exit(1);
}

/* 同定の対象から外したもの（lib.cjs の EXCLUDED）のうち、この帯の頻度にあたるもの。drafts/ に status: "excluded" と理由を書く */
const allProper = collectProper({ includeExcluded: true });
const excludedHere = Object.entries(EXCLUDED).filter(([id]) => bandOf(allProper.get(id).length) === BAND).map(([id, x]) => {
  const sum = summarize(id, allProper.get(id));
  return [id, { lemmaId: id, lemma: sum.lemma, ...(sum.forms.length > 1 ? { forms: sum.forms } : {}), strong: sum.strong, total: sum.total, status: 'excluded', refs: x.refs, reason_ja: x.reason_ja }];
});

if (process.argv.includes('--check')) {
  const byIdC = collectProper();
  let bad = 0;
  for (const [id, rec] of excludedHere) {
    const f = path.join(DRAFTS, fileOf(id));
    const d = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
    if (!d || JSON.stringify(d) !== JSON.stringify(rec) || bandIds.includes(id)) { console.log(`NG ${id}: 除外の記録が再生成結果と異なる（または対象リストに残っている）`); bad++; }
  }
  for (const id of bandIds) {
    const f = path.join(DRAFTS, fileOf(id));
    if (!fs.existsSync(f)) { console.log(`NG ${id}: ファイルがない`); bad++; continue; }
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    const toks = byIdC.get(id);
    const verses = new Set(toks.map((t) => t.ref));
    const refsAll = new Set(d.identifications.flatMap((x) => x.refs));
    const sum = d.identifications.reduce((s, x) => s + x.count, 0);
    const rolesOk = d.identifications.every((x) => !x.roles || (x.roles.length >= 2 && x.roles.reduce((a, r) => a + r.count, 0) === x.count && x.roles.every((r) => r.count > 0 && r.refs.length > 0)));
    const refsOk = refsAll.size === verses.size && [...verses].every((v) => refsAll.has(v)) && d.identifications.every((x) => x.count > 0 && x.refs.length > 0 && new Set(x.refs).size === x.refs.length);
    const ok = sum === d.total && d.total === toks.length && rolesOk && refsOk && d.lemmaId === id && d.status === 'draft';
    if (!ok) { console.log(`NG ${id.padEnd(10)} ${d.lemma}\ttotal=${d.total} sum=${sum} tokens=${toks.length} roles=${rolesOk} refs=${refsOk}`); bad++; }
  }
  const files = new Set(bandIds.map(fileOf));
  console.log(bad ? `CHECK ${BAND}: ${bad} 件 NG` : `CHECK ${BAND}: ${bandIds.length} レンマ・${bandTokens} トークンすべて、count 合計＝total＝本文のトークン数（役割の内訳も合計＝人物の count、refs は本文の節と一致）` + (excludedHere.length ? `。除外 ${excludedHere.length} 件（${excludedHere.map(([id]) => id).join('、')}）の記録も一致` : ''));
  process.exit(bad ? 1 : 0);
}

const J = require(`./band-judgments-${BAND}.cjs`);
const byId = collectProper();
const BOOK_ORDER = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'public/books.json'), 'utf8')).NT.map((b, i) => [b.key, i]));
const refKey = (r) => { const m = /^(\S+) (\d+):(\d+)$/.exec(r); return [BOOK_ORDER.get(m[1]), +m[2], +m[3]]; };
const byRef = (a, b) => { const x = refKey(a), y = refKey(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };

const vcache = new Map();
function verseText(dir, ref) {
  const m = /^(\S+) (\d+):(\d+)$/.exec(ref);
  const key = dir + '/' + m[1] + '/' + m[2];
  if (!vcache.has(key)) {
    const f = path.join(ROOT, key + '.json');
    vcache.set(key, fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).verses : {});
  }
  return vcache.get(key)[m[3]] || '';
}
const renderMiss = [];
const KATA = /[ァ-ヺー]/;
function countWord(text, w) {
  let n = 0;
  for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + 1)) {
    const prev = text[i - 1] || '', next = text[i + w.length] || '';
    const kStart = KATA.test(w[0]), kEnd = KATA.test(w[w.length - 1]);
    if (!(kStart && KATA.test(prev)) && !(kEnd && KATA.test(next))) n++;
  }
  return n;
}

/* 表記候補の自動導出：トークンの bible_data の japanese（現代表記）に近いカタカナ列を、確認元の訳の節本文から拾う。
   拾えるのは節本文に実在する文字列だけ。誤って別の名を拾う恐れがあるので、導出結果は forms で上書きできる（判断表で確認する）。 */
const NORM = { ヤ: 'ア', ヰ: 'イ', ヱ: 'エ', ヲ: 'オ', ッ: 'ツ', ヂ: 'ジ', ヅ: 'ズ', ァ: 'ア', ィ: 'イ', ゥ: 'ウ', ェ: 'エ', ォ: 'オ', ャ: 'ア', ュ: 'ウ', ョ: 'オ', ヴ: 'ブ', ガ: 'カ', ギ: 'キ', グ: 'ク', ゲ: 'ケ', ゴ: 'コ', ザ: 'サ', ジ: 'シ', ズ: 'ス', ゼ: 'セ', ゾ: 'ソ', ダ: 'タ', デ: 'テ', ド: 'ト', バ: 'ハ', ビ: 'ヒ', ブ: 'フ', ベ: 'ヘ', ボ: 'ホ', パ: 'ハ', ピ: 'ヒ', プ: 'フ', ペ: 'ヘ', ポ: 'ホ' };
const skel = (s) => [...s].filter((c) => c !== 'ー').map((c) => NORM[c] || c).join('');
function dice(a, b) {
  const A = skel(a), B = skel(b);
  const bg = (s) => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
  if (A.length < 2 || B.length < 2) return A === B ? 1 : 0;
  const x = bg(A), y = bg(B); let inter = 0;
  for (const [k, n] of x) inter += Math.min(n, y.get(k) || 0);
  return (2 * inter) / (A.length - 1 + B.length - 1);
}
const KRUN = /[ァ-ヺー]{2,}/g;
function deriveForms(toks) {
  const out = new Set();
  const ja = [...new Set(toks.map((t) => t.japanese).filter(Boolean))];
  const jaKata = ja.map((s) => (s.match(KRUN) || [])[0]).filter(Boolean);
  for (const def of Object.values(R.SOURCES)) {
    for (const r of new Set(toks.map((t) => t.ref))) {
      const text = verseText(def.dir, r);
      let best = null;
      for (const run of new Set(text.match(KRUN) || [])) {
        const sc = Math.max(0, ...jaKata.map((k) => dice(run, k)));
        if (sc >= 0.5 && (!best || sc > best[1])) best = [run, sc];
      }
      if (best) out.add(best[0]);
    }
  }
  return [...out];
}

const errs = [];
fs.mkdirSync(DRAFTS, { recursive: true });
const report = [];
const derivedLog = [];
const outputs = [];
for (const lemmaId of bandIds) {
  const j = J[lemmaId];
  if (!j) { errs.push(`${lemmaId}: 判断表に無い`); continue; }
  const toks = byId.get(lemmaId);
  const sum = summarize(lemmaId, toks);
  const perVerse = new Map();
  for (const t of toks) perVerse.set(t.ref, (perVerse.get(t.ref) || 0) + 1);
  const assigned = new Array(toks.length).fill(null);
  const roleOf = new Array(toks.length).fill(null);
  const units = [];
  j.ids.forEach((idDef, k) => {
    if (idDef.roles && idDef.refs) errs.push(`${lemmaId}: 対象 ${k + 1} に refs と roles が両方ある`);
    if (idDef.roles) idDef.roles.forEach((ro, ri) => units.push([k, ri, ro.refs || []]));
    else units.push([k, null, idDef.refs || []]);
  });
  units.forEach(([k, ri, unitRefs]) => {
    for (const r of unitRefs) {
      const m = /^(\S+ \d+:\d+)(?:#(\d+))?$/.exec(r);
      if (!m) { errs.push(`${lemmaId}: ref の形が不正 ${r}`); continue; }
      const [, ref, occ] = m;
      if (!occ && (perVerse.get(ref) || 0) > 1) { errs.push(`${lemmaId}: ${ref} には ${perVerse.get(ref)} トークンある。#n で指定すること`); continue; }
      const hits = toks.map((t, i) => [t, i]).filter(([t]) => t.ref === ref && (!occ || t.occ === +occ));
      if (!hits.length) { errs.push(`${lemmaId}: ${r} に該当トークンがない`); continue; }
      for (const [, i] of hits) {
        if (assigned[i] !== null) errs.push(`${lemmaId}: ${r} が二重に割り当てられている`);
        assigned[i] = k;
        roleOf[i] = ri;
      }
    }
  });
  const defIdx = j.ids.findIndex((x) => x.default);
  if (j.ids.filter((x) => x.default).length > 1) errs.push(`${lemmaId}: default が2つ以上`);
  assigned.forEach((a, i) => {
    if (a === null) {
      if (defIdx < 0) errs.push(`${lemmaId}: ${toks[i].ref}#${toks[i].occ} がどの対象にも入らない`);
      else assigned[i] = defIdx;
    }
  });

  const identifications = j.ids.map((idDef, k) => {
    const mine = toks.filter((_, i) => assigned[i] === k);
    const out = { id: String(k + 1), label_ja: idDef.label, count: mine.length, refs: [...new Set(mine.map((t) => t.ref))].sort(byRef) };
    if (idDef.roles) {
      out.roles = idDef.roles.map((ro, ri) => {
        const rm = toks.filter((_, i) => assigned[i] === k && roleOf[i] === ri);
        if (!rm.length) errs.push(`${lemmaId}: 役割 ${k + 1}.${ri + 1}「${ro.label}」に割り当てがない`);
        return { id: `${k + 1}.${ri + 1}`, label_ja: ro.label, count: rm.length, refs: [...new Set(rm.map((t) => t.ref))].sort(byRef) };
      });
      const rs = out.roles.reduce((a, x) => a + x.count, 0);
      if (rs !== out.count) errs.push(`${lemmaId}: 対象 ${k + 1} の役割の count 合計 ${rs} ≠ ${out.count}`);
      if (out.roles.length < 2) errs.push(`${lemmaId}: 対象 ${k + 1} の roles は2つ以上で使う`);
    }
    return out;
  });
  for (const x of identifications) if (!x.count) errs.push(`${lemmaId}: 対象 ${x.id}「${x.label_ja}」に割り当てがない`);

  /* 表記のバリエーション（variants.ja）：パイロットと同じ規則（build-pilot-drafts.cjs 参照）。
     候補は判断表の forms（レンマ全体、または対象ごと）。無ければ japanese に近い形を節本文から自動導出する。 */
  const lemmaForms = j.forms || deriveForms(toks);
  if (!j.forms) derivedLog.push(`${lemmaId} ${sum.lemma}\t${lemmaForms.join(' / ')}`);
  const candsAll = j.ids.map((d) => d.forms || lemmaForms);
  identifications.forEach((x, k) => {
    const found = new Map();
    for (const def of Object.values(R.SOURCES)) {
      for (const r of x.refs) {
        const ks = new Set(toks.map((t, i) => (t.ref === r ? assigned[i] : null)).filter((v) => v !== null));
        const nTok = toks.filter((t) => t.ref === r).length;
        const text = verseText(def.dir, r);
        const pool = [...new Set([...ks].flatMap((kk) => candsAll[kk] || []))];
        const hits = pool.filter((c) => countWord(text, c) > 0);
        const formsHit = hits.filter((c) => !hits.some((o) => o !== c && o.includes(c)));
        if (formsHit.length !== 1 || !(candsAll[k] || []).includes(formsHit[0])) continue;
        const f = formsHit[0];
        if (ks.size > 1 && countWord(text, f) < nTok) continue;
        if (!found.has(f)) found.set(f, new Map());
        if (!found.get(f).has(def.label)) found.get(f).set(def.label, r);
      }
    }
    const srcOrder = Object.values(R.SOURCES).map((d) => d.label);
    const ja = [...found.entries()]
      .map(([form, m]) => ({ form, sources: srcOrder.filter((s) => m.has(s)).map((s) => ({ source: s, checked_in: m.get(s) })) }))
      .sort((a, b) => b.sources.length - a.sources.length || srcOrder.indexOf(a.sources[0].source) - srcOrder.indexOf(b.sources[0].source));
    x.variants = { ja };
    for (const s of srcOrder) if (!ja.some((v) => v.sources.some((y) => y.source === s))) renderMiss.push(`${lemmaId} ${x.id}「${x.label_ja}」: ${s} で確認できず`);
  });
  const total = toks.length;
  const csum = identifications.reduce((s, x) => s + x.count, 0);
  if (csum !== total) errs.push(`${lemmaId}: count 合計 ${csum} ≠ total ${total}`);

  const flagged = (j.flags || []).map((f) => {
    const refs = f.refs;
    const to = refs[0] === '*' ? identifications.map((x) => x.id) : [...new Set(refs.map((r) => {
      const m = /^(\S+ \d+:\d+)(?:#(\d+))?$/.exec(r);
      const i = toks.findIndex((t) => t.ref === m[1] && (!m[2] || t.occ === +m[2]));
      if (i < 0) { errs.push(`${lemmaId}: flag の ${r} に該当トークンがない`); return null; }
      return String(assigned[i] + 1) + (roleOf[i] !== null ? '.' + (roleOf[i] + 1) : '');
    }).filter(Boolean))];
    return { refs: refs[0] === '*' ? ['（全体）'] : refs, assigned_to: to, reason_ja: f.reason };
  });

  const draft = {
    lemmaId, lemma: sum.lemma, ...(sum.forms.length > 1 ? { forms: sum.forms } : {}), strong: sum.strong, total,
    status: 'draft',
    identifications,
    ...(j.note ? { note_ja: j.note } : {}),
    ...(flagged.length ? { flagged } : {}),
  };
  outputs.push([lemmaId, draft]);
  report.push(`${lemmaId.padEnd(10)} ${sum.lemma}\ttotal=${total}\tids=${identifications.length}\tflags=${flagged.length}`);
}
for (const k of Object.keys(J)) if (!bandIds.includes(k)) errs.push(`${k}: 判断表にあるが帯 ${BAND} の対象ではない`);
for (const [id] of excludedHere) if (bandIds.includes(id)) errs.push(`${id}: 除外したのに対象リストに残っている`);
if (errs.length) { console.error('ERROR（ドラフトは書いていない）\n' + errs.join('\n')); process.exit(1); }
for (const [id, d] of [...outputs, ...excludedHere]) fs.writeFileSync(path.join(DRAFTS, fileOf(id)), JSON.stringify(d, null, 1) + '\n');
console.log(report.join('\n'));
if (process.argv.includes('--show-derived')) console.log('自動導出した表記候補:\n  ' + derivedLog.join('\n  '));
if (renderMiss.length) console.log(`表記を確認できなかった同定: ${renderMiss.length} 件\n  ` + renderMiss.join('\n  '));
console.log(`OK: 帯 ${BAND}：${report.length} drafts（${bandTokens} トークン）-> proper-nouns/drafts/`);
