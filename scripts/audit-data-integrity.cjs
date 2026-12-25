#!/usr/bin/env node
'use strict';
/**
 * データの全件検証（聖書・辞書・LXX）。READ ONLY・キュー #780
 *
 * public/ と words/ の収録データを全件走査し、欠け・参照切れ・残留マークアップ・件数の食い違いを数える。
 * データは一切書き換えない。何が不整合かの判断は報告書（docs/audits/）で行い、このスクリプトは数えるだけ。
 *
 * 使い方：
 *   node scripts/audit-data-integrity.cjs                 要約（検査ごとの分母と件数）を表示
 *   node scripts/audit-data-integrity.cjs --out DIR       DIR に summary.tsv・findings.tsv・lxx-chapters.tsv・lxx-books.tsv を書く
 *   node scripts/audit-data-integrity.cjs --show ID [N]   検査 ID の該当を N 件（既定20）表示
 *   node scripts/audit-data-integrity.cjs --check DIR     DIR の4ファイルと1バイトも違わないかを調べる（違えば終了コード 1）
 *
 * 終了コードは既定では常に 0（不整合が在っても 0。検出が目的で、合否の門番ではない）。
 */
const fs = require('fs');
const path = require('path');
const { ranges } = require('./lxx-swete/verses.cjs');
const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
require(path.join(ROOT, 'public/app/state/nt-corrections.js'));   /* #827：新約原文の語の訂正表（globalThis.NtCorrections） */
const DATA = path.join(PUB, 'assets/data');

/* ---------- 記録 ---------- */
const checks = []; const byId = new Map();
function def(id, area, title, unit) { const c = { id, area, title, unit, n: 0, hits: [] }; checks.push(c); byId.set(id, c); return c; }
const clip = (s, n = 90) => { const t = String(s).replace(/[\t\r\n]+/g, ' '); return t.length > n ? t.slice(0, n) + '…' : t; };
const hit = (c, ref, detail = '') => c.hits.push([ref, clip(detail, 160)]);

/* ---------- 読み込み ---------- */
const exists = (f) => fs.existsSync(f);
const raw = (f) => fs.readFileSync(f, 'utf8');
const J = (f) => JSON.parse(raw(f));
const dirs = (d) => fs.readdirSync(d).filter((x) => fs.statSync(path.join(d, x)).isDirectory()).sort();
const chapters = (d) => fs.readdirSync(d).filter((x) => x.endsWith('.json')).map((x) => x.slice(0, -5)).sort((a, b) => parseInt(a) - parseInt(b) || (a < b ? -1 : 1));
const strip = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ς/g, 'σ').replace(/[^\p{L}]/gu, '');
/* 同じオブジェクトの中のキーの重複（JSON.parse では後ろが勝って見えなくなる） */
function dupKeys(text) {
  const out = []; const stack = []; let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1; while (text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      const s = text.slice(i + 1, j); i = j + 1;
      const top = stack[stack.length - 1];
      if (top && top.obj && top.key) { if (top.seen.has(s)) out.push(s); top.seen.add(s); top.key = false; }
      continue;
    }
    if (c === '{') stack.push({ obj: true, key: true, seen: new Set() });
    else if (c === '[') stack.push({ obj: false });
    else if (c === '}' || c === ']') stack.pop();
    else if (c === ',') { const top = stack[stack.length - 1]; if (top && top.obj) top.key = true; }
    i++;
  }
  return out;
}

const books = J(path.join(PUB, 'books.json'));
const NT = books.NT, OT = books.OT;
const ALL = [...OT, ...NT];

/* ---------- 残留の型（中身の走査） ---------- */
const RESIDUE = [
  ['タグ', /<\/?[A-Za-z][^>]*>?/], ['属性', /\b[A-Za-z][\w:-]*\s*=\s*["“][^"”]*["”]/], ['HTML実体', /&(?:#\d+|#x[\da-f]+|[a-z]+);/i],
  ['バックスラッシュ', /\\/], ['波括弧', /[{}]/], ['縦棒', /\|/], ['USFM', /\+w\b|\bstrong=|\b(?:x-occurrence|srcloc|lemma)=/i],
  ['置換文字・私用領域・制御', /[\uFFFD\uE000-\uF8FF\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/], ['ゼロ幅・BOM', /[\u200B-\u200F\u2060\uFEFF\u00AD]/],
  ['文字化け', /Ã.|â€|Â[\u0080-\u00BF]/], ['注の記号', /[*†‡¶§]/], ['改行・タブ', /[\n\r\t]/],
];
const residue = (s) => RESIDUE.filter(([, re]) => re.test(s)).map(([n]) => n);

/* ================================================================ A. 聖書データ */
/* 目録の旧約の章数は七十人訳の数え方（詩篇151篇、ヨエル4章）。訳は詩篇150篇・ヨエル3章 */
const TRCH = { PSA: 150, JOL: 3 };
const TROT = OT.map((b) => (TRCH[b.key] ? { ...b, chapters: TRCH[b.key] } : b));
const TRALL = [...TROT, ...NT];
const TR = { JA1955: TRALL, BUN: TRALL, WEB: NT, RVR1909: NT, KARLXII1873: NT };
const trV = {}; // 訳 → 'GEN 1' → {節: 本文}
{
  const a1 = def('A01', '聖書', '訳：書・章のファイルの欠け・余り、見出し（book・chapter）の食い違い', '章');
  const a2 = def('A02', '聖書', '訳：同じ章の中の節番号の重複（JSON の生テキストで検査）', '章');
  const a3 = def('A03', '聖書', '訳：節番号の飛び・1から始まらない・並びの乱れ・数字でない番号', '節');
  const a4 = def('A04', '聖書', '訳：空の本文', '節');
  const a5 = def('A05', '聖書', '訳：残留マークアップ・制御文字・注の記号', '節');
  const a6 = def('A06', '聖書', '訳：前後の空白・連続する空白', '節');
  const a7 = def('A07', '聖書', '訳：和訳の本文に半角英数字が混ざる', '節');
  const a8 = def('A08', '聖書', '訳：隣り合う節の本文が同じ', '節');
  const a8b = def('A08b', '聖書', '訳：3字以下の節', '節');
  for (const [t, list] of Object.entries(TR)) {
    trV[t] = {}; const base = path.join(PUB, 'translations', t);
    for (const x of dirs(base)) if (!list.some((b) => b.key === x)) hit(a1, `${t} ${x}`, '目録に無い書');
    for (const b of list) {
      const have = exists(path.join(base, b.key)) ? chapters(path.join(base, b.key)) : [];
      for (const c of have) if (!(+c >= 1 && +c <= b.chapters)) hit(a1, `${t} ${b.key} ${c}`, '目録に無い章');
      for (let c = 1; c <= b.chapters; c++) {
        a1.n++; const f = path.join(base, b.key, c + '.json'); const at = `${t} ${b.key} ${c}`;
        if (!exists(f)) { hit(a1, at, 'ファイルが無い'); continue; }
        const text = raw(f); const j = JSON.parse(text);
        if (j.book !== b.key || Number(j.chapter) !== c) hit(a1, at, `見出し ${j.book} ${j.chapter}`);
        a2.n++; for (const k of dupKeys(text)) hit(a2, `${at}:${k}`);
        trV[t][`${b.key} ${c}`] = j.verses;
        /* 並びは生テキスト順で見る（整数キーは JSON.parse で並び替わる） */
        const keys = [...text.slice(text.indexOf('"verses"')).matchAll(/"([^"\\]{1,8})"\s*:\s*"/g)].map((m) => m[1]);
        let prev = 0, prevText = null;
        for (const k of keys) {
          a3.n++; const ref = `${at}:${k}`;
          if (!/^\d+$/.test(k)) { hit(a3, ref, '数字でない'); continue; }
          if (+k !== prev + 1) hit(a3, ref, +k > prev ? `${prev} の次が ${k}（欠け ${Array.from({ length: +k - prev - 1 }, (_, i) => prev + 1 + i).join(',')}）` : `${prev} の次が ${k}（並び）`);
          prev = +k; const s = j.verses[k]; a4.n++;
          if (typeof s !== 'string' || !s.trim()) { hit(a4, ref); prevText = null; continue; }
          a5.n++; const r = residue(s); if (r.length) hit(a5, ref, `${r.join('・')}：${s}`);
          a6.n++; if (s !== s.trim() || /[ \u3000]{2,}/.test(s)) hit(a6, ref, JSON.stringify(s));
          if (t === 'JA1955' || t === 'BUN') { a7.n++; if (/[A-Za-z0-9]/.test(s)) hit(a7, ref, s); }
          a8.n++; if (s === prevText) hit(a8, ref, s); prevText = s;
          a8b.n++; if ([...s].length <= 3) hit(a8b, ref, s);
        }
      }
    }
  }
}
{ /* 訳どうしの節の集合 */
  const c1 = def('A09', '聖書', '旧約：口語訳と文語訳の節の集合の差', '節');
  const c2 = def('A10', '聖書', '新約：原文と4訳・文語訳の節の集合の差', '節');
  const setOf = (t, k) => new Set(Object.keys(trV[t][k] || {}));
  for (const b of TROT) for (let c = 1; c <= b.chapters; c++) {
    const k = `${b.key} ${c}`, x = setOf('JA1955', k), y = setOf('BUN', k);
    for (const v of new Set([...x, ...y])) { c1.n++; if (!x.has(v)) hit(c1, `${k}:${v}`, '文語訳にだけある'); else if (!y.has(v)) hit(c1, `${k}:${v}`, '口語訳にだけある'); }
  }
  /* 漢字の重なりで、文語訳の節が口語訳の同じ番号の節と対応しているかを見る。新旧の字体の差があるので割合ではなく前後の節との比較で判定する */
  const c3 = def('A09b', '聖書', '口語訳と文語訳：前後の節のほうが漢字の重なりが大きい節（節ずれ・抜けの候補。要目視）', '節');
  const c4 = def('A09c', '聖書', '口語訳と文語訳：字数の比が外れて小さい・大きい節（0.35倍未満・3倍超。欠け・併合の候補。要目視）', '節');
  const kan = (x) => new Set((x || '').match(/\p{Script=Han}/gu) || []); const sim = (x, y) => { if (!x.size || !y.size) return 0; let n = 0; for (const k of x) if (y.has(k)) n++; return n / Math.min(x.size, y.size); };
  const len = (x) => (x || '').replace(/[\s、。「」『』（）()・，]/g, '').length;
  for (const b of TRALL) for (let c = 1; c <= b.chapters; c++) {
    const k = `${b.key} ${c}`, x = trV.JA1955[k], y = trV.BUN[k];
    for (const v of Object.keys(x)) { if (!y[v]) continue; const a = kan(x[v]); if (a.size >= 5 && kan(y[v]).size >= 3) { c3.n++; const me = sim(a, kan(y[v])), nb = Math.max(...[-1, 1].map((d) => { const o = kan(y[+v + d]); return o.size >= 5 ? sim(a, o) : 0; })); if (me < 0.2 && nb >= me + 0.25) hit(c3, `${k}:${v}`, `同じ番号 ${me.toFixed(2)}・隣 ${nb.toFixed(2)}`); }
      c4.n++; const q = len(y[v]) / len(x[v]); if (q < 0.35 || q > 3) hit(c4, `${k}:${v}`, `文語訳${len(y[v])}字・口語訳${len(x[v])}字`); }
  }
  byId.get('A10').later = () => {
    for (const b of NT) for (let c = 1; c <= b.chapters; c++) {
      const k = `${b.key} ${c}`; const g = ntVerses.get(k) || new Set(); const sets = { 原文: g }; for (const t of Object.keys(TR)) sets[t] = setOf(t, k);
      const all = new Set(Object.values(sets).flatMap((s) => [...s]));
      for (const v of [...all].sort((p, q) => p - q)) { c2.n++; const no = Object.keys(sets).filter((s) => !sets[s].has(v)); if (no.length) hit(c2, `${k}:${v}`, '無い：' + no.join('・')); }
    }
  };
}

/* 新約の原文（語） */
const ntVerses = new Map(); const tok = new Map(); const refTok = new Map(); const giTok = []; const verseToks = new Map();
{
  const a1 = def('A11', '聖書', '新約原文：章ファイルの欠け・余り', '章');
  const a2 = def('A12', '聖書', '新約原文：ref と book・chapter・verse・tokenIndex・verseId・globalIdx の食い違い、重複、通し番号の飛び', '語');
  const a3 = def('A13', '聖書', '新約原文：節番号の飛び', '節');
  const a4 = def('A14', '聖書', '新約原文：必須の欄が空（text・lemma・normalized・strong・lemmaId・morph・class）', '語');
  const a5 = def('A15', '聖書', '新約原文：グロスの欄が空（japanese・english・gloss のいずれか）', '語');
  const a6 = def('A16', '聖書', '新約原文：語形・見出し語にギリシア文字以外が混ざる／欄に残留マークアップ', '語');
  const aS = def('A16b', '聖書', '新約原文：english の欄に「*」（出典 MACULA の印）が残る', '語');
  const a7 = def('A17', '聖書', '新約原文：strong の形・lemmaId との不一致', '語');
  const a8 = def('A18', '聖書', '新約原文：frame・subjref・referent が指す語が実在しない', '参照');
  const a8b = def('A18b', '聖書', '新約原文：frame・referent の「無し」の印（n00000000000）', '参照');
  const a9 = def('A19', '聖書', '新約原文：morph と decoded 欄の時制・法・数・人称の食い違い', '語');
  const a9b = def('A19b', '聖書', '新約原文：morph と decoded 欄の格・性だけの食い違い', '語');
  const base = path.join(PUB, 'bible_data/nt'); let gi = 0; const refs = [];
  const CASE = { N: 'nominative', G: 'genitive', D: 'dative', A: 'accusative', V: 'vocative' }, NUM = { S: 'singular', P: 'plural' }, GEN = { M: 'masculine', F: 'feminine', N: 'neuter' };
  const MOOD = { I: 'indicative', S: 'subjunctive', O: 'optative', M: 'imperative', N: 'infinitive', P: 'participle' }, TENSE = { P: 'present', I: 'imperfect', F: 'future', A: 'aorist', R: 'perfect', X: 'perfect', L: 'pluperfect', Y: 'pluperfect' };
  for (const x of dirs(base)) if (!NT.some((b) => b.key === x)) hit(a1, x, '目録に無い書');
  for (const b of NT) {
    for (const c of chapters(path.join(base, b.key))) if (!(+c >= 1 && +c <= b.chapters)) hit(a1, `${b.key} ${c}`, '目録に無い章');
    for (let c = 1; c <= b.chapters; c++) {
      a1.n++; const f = path.join(base, b.key, c + '.json'); const at = `${b.key} ${c}`; if (!exists(f)) { hit(a1, at, 'ファイルが無い'); continue; }
      const vs = new Set(); ntVerses.set(at, vs); let pv = 0, pi = 0;
      for (const t of NtCorrections.apply(J(f))) {
        a2.n++; const want = `${b.key} ${c}:${t.verse}!${t.tokenIndex}`; const bad = [];
        if (t.ref !== want) bad.push('ref'); if (t.book !== b.key || Number(t.chapter) !== c) bad.push('book/chapter');
        if (!/^n\d{11}$/.test(t.verseId) || +t.verseId.slice(3, 6) !== c || +t.verseId.slice(6, 9) !== +t.verse || +t.verseId.slice(9) !== +t.tokenIndex) bad.push('verseId');
        if (Number(t.globalIdx) !== gi) bad.push(`globalIdx ${t.globalIdx}（通し ${gi}）`); gi++;
        if (tok.has(t.verseId)) bad.push('verseId 重複');
        if (+t.verse !== pv) { a3.n++; if (+t.verse !== pv + 1) hit(a3, `${at}:${t.verse}`, `${pv} の次が ${t.verse}`); pv = +t.verse; pi = 0; }
        if (+t.tokenIndex !== pi + 1) bad.push(`tokenIndex ${pi}→${t.tokenIndex}`); pi = +t.tokenIndex;
        if (bad.length) hit(a2, t.ref, bad.join('・'));
        vs.add(String(t.verse)); tok.set(t.verseId, t); refTok.set(t.ref, t); giTok[Number(t.globalIdx)] = t;
        const vk = `${at}:${t.verse}`; (verseToks.get(vk) || verseToks.set(vk, []).get(vk)).push(t);
        a4.n++; const e = ['text', 'lemma', 'normalized', 'strong', 'lemmaId', 'morph', 'class'].filter((k) => !String(t[k] || '').trim()); if (e.length) hit(a4, t.ref, `${t.text}：${e.join('・')}`);
        a5.n++; const g = ['japanese', 'english', 'gloss'].filter((k) => !String(t[k] || '').trim()); if (g.length) hit(a5, t.ref, `${t.text}：${g.join('・')}`);
        a6.n++; const m = []; for (const k of ['text', 'lemma', 'normalized']) if (!/^[\p{Script=Greek}\p{M}’ʼ'᾽]+$/u.test(t[k] || '')) m.push(`${k}=${t[k]}`); for (const k of ['japanese', 'english', 'gloss', 'after', 'text']) { const r = residue(t[k] || '').filter((q) => !(k === 'english' && q === '注の記号')); if (r.length) m.push(`${k}：${r.join('・')}`); } aS.n++; if (/[*]/.test(t.english || '')) hit(aS, t.ref, `${t.text}：english=${t.english} gloss=${t.gloss}`); if (m.length) hit(a6, t.ref, m.join(' '));
        a7.n++; if (!/^G\d+[a-z]?(\+\d+[a-z]?)*$/.test(t.strong || '') || t.lemmaId !== 'grc:' + t.strong) hit(a7, t.ref, `${t.text} strong=${t.strong} lemmaId=${t.lemmaId}`);
        for (const k of ['frame', 'subjref', 'referent']) for (const id of String(t[k] || '').match(/n\d{11}/g) || []) refs.push([t.ref, k, id]);
        const p = String(t.morph || ''); a9.n++; const d = [];
        const cmp = (k, v) => { if (v && String(t[k] || '') !== v) d.push(`${k}=${t[k] || '空'}≠${v}`); };
        let q; if ((q = p.match(/^(?:N|A|T|P|R|D|K|C|X|Q|F|I|S)-(?:\d)?([NGDAV])([SP])([MFN])?/))) { cmp('case', CASE[q[1]]); cmp('number', NUM[q[2]]); if (q[3]) cmp('gender', GEN[q[3]]); }
        else if ((q = p.match(/^V-(?:2)?([PIFARXLY])[A-Z]([ISOMNP])(?:-(?:(\d)([SP])|([NGDAV])([SP])([MFN])))?/))) { cmp('tense', TENSE[q[1]]); cmp('mood', MOOD[q[2]]); if (q[3]) { cmp('number', NUM[q[4]]); if (String(t.person || '') !== q[3] && !/third|second|first/.test(t.person || '')) d.push(`person=${t.person || '空'}≠${q[3]}`); } if (q[5]) { cmp('case', CASE[q[5]]); cmp('number', NUM[q[6]]); cmp('gender', GEN[q[7]]); } }
        a9b.n++; if (d.length) hit(d.some((x) => /^(tense|mood|number|person)/.test(x)) ? a9 : a9b, t.ref, `${t.text} ${p}：${d.join(' ')}`);
      }
    }
  }
  /* n00000000000 は出典の「無し」の印。参照ではないので数えない */
  for (const [r, k, id] of refs) { if (id === 'n00000000000') { a8b.n++; hit(a8b, r, k); continue; } a8.n++; if (!tok.has(id)) hit(a8, r, `${k} → ${id}`); }
}
/* 許容一覧（#827）：不整合と数えないと決めた箇所を外し、件数は要約の後に別に出す。箇所と内容がそのまま一致するものだけを外す */
const allowNotes = [];
{
  const A = J(path.join(__dirname, 'audit-allow-nt.json')); const used = new Set(); const n = {};
  const key = (id, ref, v) => `${id}|${ref}|${v}`; const list = new Set(A.entries.map((e) => key(e.id, e.ref, e.value)));
  const lemma = new Set(A.lemmas.values.map((l) => `lemma=${l}`));
  for (const id of ['A16', 'A16b', 'A18', 'A19']) {
    const c = byId.get(id); const all = c.hits.length;
    c.hits = c.hits.filter(([ref, d]) => { const k = key(id, ref, d); if (list.has(k)) { used.add(k); return false; } return !(id === A.english.id || (id === A.lemmas.id && lemma.has(d))); });
    n[id] = all - c.hits.length;
  }
  allowNotes.push(`許容一覧（scripts/audit-allow-nt.json）で外した件数：${Object.entries(n).map(([k, v]) => `${k} ${v}`).join('・')}`);
  for (const k of list) if (!used.has(k)) allowNotes.push(`許容一覧に在るが、もう該当しない：${k}`);
}
byId.get('A10').later();

/* 読書モードの七十人訳（CATSS 系） */
const oldBook = new Map(); const oldLxx = new Map(); // 'GEN 1:1' → 見出し語キーの配列
{
  const a1 = def('A20', '聖書', '読書モードの七十人訳：章ファイルの欠け・余り', '章');
  const a2 = def('A21', '聖書', '読書モードの七十人訳：ref の形・書と章の食い違い・語の重複・語番号の飛び', '語');
  const a3 = def('A22', '聖書', '読書モードの七十人訳：節番号の飛び・並び', '節');
  const a4 = def('A23', '聖書', '読書モードの七十人訳：text・lemma・morph・class が空', '語');
  const a5 = def('A24', '聖書', '読書モードの七十人訳：strong が空', '語');
  const a6 = def('A25', '聖書', '読書モードの七十人訳：語形・見出し語にギリシア文字以外、残留マークアップ', '語');
  const a6b = def('A25b', '聖書', '読書モードの七十人訳：見出し語が「動詞＋前綴り」の2語に割れている（例 βαίνω ἀνα）', '語');
  const base = path.join(PUB, 'bible_data/lxx');
  for (const x of dirs(base)) if (!OT.some((b) => b.key === x)) hit(a1, x, '目録に無い書');
  for (const b of OT) {
    const have = exists(path.join(base, b.key)) ? chapters(path.join(base, b.key)) : [];
    for (let c = 1; c <= b.chapters; c++) if (!have.includes(String(c))) hit(a1, `${b.key} ${c}`, 'ファイルが無い');
    for (const c of have) {
      a1.n++; if (!(+c >= 1 && +c <= b.chapters)) hit(a1, `${b.key} ${c}`, '目録に無い章');
      let pv = null, pi = 0; const seen = new Set();
      for (const t of J(path.join(base, b.key, c + '.json'))) {
        a2.n++; const m = String(t.ref).match(/^(\S+) (\d+):(\d+[a-z]?)!(\d+)$/);
        if (!m || m[1] !== b.key || m[2] !== c) hit(a2, `${b.key} ${c}`, `ref=${t.ref}`);
        if (m) {
          if (seen.has(t.ref)) hit(a2, t.ref, '重複'); seen.add(t.ref);
          if (m[3] !== pv) { a3.n++; const n = parseInt(m[3]), p = pv == null ? 0 : parseInt(pv); if (!(n === p + 1 || (n === p && /[a-z]$/.test(m[3])))) hit(a3, `${b.key} ${c}:${m[3]}`, `${pv == null ? '章頭' : pv} の次が ${m[3]}`); pv = m[3]; pi = 0; }
          if (+m[4] !== pi + 1) hit(a2, t.ref, `語番号 ${pi}→${m[4]}`); pi = +m[4];
          const k = `${b.key} ${c}:${m[3]}`; (oldLxx.get(k) || oldLxx.set(k, []).get(k)).push([strip(t.lemma || ''), strip(t.text || '')]);
        }
        a4.n++; oldBook.set(b.key, [(oldBook.get(b.key) || [0, 0])[0] + 1, (oldBook.get(b.key) || [0, 0])[1] + (String(t.strong || '').trim() ? 1 : 0)]); const e = ['text', 'lemma', 'morph', 'class'].filter((k) => !String(t[k] || '').trim()); if (e.length) hit(a4, t.ref, `${t.text}：${e.join('・')}`);
        a5.n++; if (!String(t.strong || '').trim()) hit(a5, t.ref, `${t.text}（${t.lemma}）`);
        a6.n++; const g = ['text', 'lemma'].filter((k) => t[k] && !/^[\p{Script=Greek}\p{M}’ʼ'᾽]+$/u.test(t[k])); if (g.length === 1 && g[0] === 'lemma' && /^[\p{Script=Greek}\p{M}]+( [\p{Script=Greek}\p{M}]+)+$/u.test(t.lemma)) { hit(a6b, t.ref, t.lemma); g.length = 0; } a6b.n++; const r = residue((t.text || '') + (t.after || '')); if (g.length || r.length) hit(a6, t.ref, g.map((k) => `${k}=${t[k]}`).join(' ') + r.join('・'));
      }
    }
  }
}

/* 節・語を指す生成物 */
const jaHas = (r) => { const m = r.match(/^(\S+) (\d+):(\d+)$/); const v = m && trV.JA1955[`${m[1]} ${m[2]}`]; return !!(v && v[m[3]] !== undefined); };
const ntHas = (r) => verseToks.has(r); const isNT = (r) => NT.some((b) => r.startsWith(b.key + ' '));
const expandRef = (r0) => { const cm = String(r0).match(/^(.*?),(\d+)$/); if (cm) { const x = expandRef(cm[1]); return x && [...x, x[0].replace(/\d+$/, cm[2])]; } const m = String(r0).match(/^(\S+) (\d+):(\d+)(?:-(?:(\d+):)?(\d+))?$/); if (!m) return null; const o = [`${m[1]} ${m[2]}:${m[3]}`]; if (m[5]) o.push(`${m[1]} ${m[4] || m[2]}:${m[5]}`); return o; };
{
  const a = def('A26', '聖書', '対応表（alignment）：指す節・語番号が実在しない、同じ語の二重指定', '語の指定');
  const b_ = def('A27', '聖書', '対応表（alignment）：切片の訳文が訳の本文に見つからない', '切片');
  const b2 = def('A28', '聖書', '対応表（alignment）：訳の本文があるのに対応表に節が無い・原文の節に対応表が無い', '節');
  const g = def('A29', '聖書', '語ごとのグロス（gloss・gloss-token）：指す語が実在しない／原文の語にグロスの行が無い／空', '語');
  const sq = (s) => s.normalize('NFKC').replace(/\s+/g, '');
  for (const t of dirs(path.join(DATA, 'alignment'))) for (const b of NT) for (let c = 1; c <= b.chapters; c++) {
    const at = `${b.key} ${c}`; const f = path.join(DATA, 'alignment', t, b.key, c + '.json'); if (!exists(f)) { hit(b2, `${t} ${at}`, 'ファイルが無い'); continue; }
    const j = J(f);
    for (const v of ntVerses.get(at)) { b2.n++; if (!j.verses[v]) hit(b2, `${t} ${at}:${v}`, trV[t][at][v] === undefined ? '訳にも節が無い' : '訳の本文はある'); }
    for (const [v, o] of Object.entries(j.verses)) {
      const n = (verseToks.get(`${at}:${v}`) || []).length; const seen = new Set(); const body = sq(trV[t][at][v] || '');
      for (const s of o.segments || []) {
        b_.n++; if (typeof s.t !== 'string' || !body.includes(sq(s.t))) hit(b_, `${t} ${at}:${v}`, s.t);
        for (const i of s.tokens || []) { a.n++; if (!(Number(i) >= 1 && Number(i) <= n)) hit(a, `${t} ${at}:${v}`, `語 ${i}（節の語数 ${n}）`); else if (seen.has(Number(i))) hit(a, `${t} ${at}:${v}`, `語 ${i} が2つの切片に出る`); seen.add(Number(i)); }
      }
    }
  }
  for (const [d, t] of [['gloss', 'WEB'], ...dirs(path.join(DATA, 'gloss-token')).map((x) => ['gloss-token', x])]) for (const b of NT) for (let c = 1; c <= b.chapters; c++) {
    const at = `${b.key} ${c}`; const f = path.join(DATA, d, t, b.key, c + '.json'); if (!exists(f)) { hit(g, `${d}/${t} ${at}`, 'ファイルが無い'); continue; }
    const j = J(f).glosses; for (const [r, x] of Object.entries(j)) { g.n++; if (!refTok.has(r)) hit(g, `${d}/${t} ${r}`, '指す語が無い'); else if (!String(x).trim()) hit(g, `${d}/${t} ${r}`, '空'); }
    for (const v of ntVerses.get(at)) for (const k of verseToks.get(`${at}:${v}`)) if (!(k.ref in j)) hit(g, `${d}/${t} ${k.ref}`, 'グロスの行が無い');
  }
}
{
  const a = def('A30', '聖書', '相互参照（xrefs）：起点・行き先の節が実在しない（新約は原文、旧約は口語訳の番号）', '参照');
  const p = def('A31', '聖書', '並行箇所（parallels・related-passages）：指す節が実在しない', '参照');
  const s = def('A32', '聖書', '構造データ（flow-tree）：指す語が実在しない／原文の語が木に無い', '語');
  const r_ = def('A33', '聖書', '構造データ（sr）：指す語が実在しない／原文の語が木に無い', '語');
  const o = def('A34', '聖書', '本文批評（apparatus・na28-judgments）：指す節・語が実在しない', '参照');
  const k_ = def('A35', '聖書', '検索・冊子の節索引（lookup/text・booklet/nt-verses・compare-ruler）が本文と食い違う', '節');
  const has = (r) => (isNT(r) ? ntHas(r) : jaHas(r));
  for (const f of fs.readdirSync(path.join(DATA, 'xrefs'))) { if (!/^[0-9A-Z]{3}\.json$/.test(f)) continue; const b = f.slice(0, -5); for (const [v, l] of Object.entries(J(path.join(DATA, 'xrefs', f)).v)) { a.n++; if (!has(`${b} ${v}`)) hit(a, `${b} ${v}`, '起点が無い'); for (const [t] of l) { a.n++; const e = expandRef(t); if (!e || !e.every(has)) hit(a, `${b} ${v}`, `行き先 ${t}`); } } }
  for (const f of fs.readdirSync(path.join(DATA, 'parallels'))) { if (!/^[0-9A-Z]{3}\.json$/.test(f)) continue; const b = f.slice(0, -5), j = J(path.join(DATA, 'parallels', f)); for (const l of Object.values(j.g)) for (const x of l) for (const [c, ...v] of x.p) for (const q of v) { p.n++; if (!has(`${x.b} ${c}:${q}`)) hit(p, `parallels/${b}`, `${x.r} → ${x.b} ${c}:${q}`); } for (const v of Object.keys(j.v)) { p.n++; if (!has(`${b} ${v}`)) hit(p, `parallels/${b}`, `起点 ${v}`); } }
  for (const [v, x] of Object.entries(J(path.join(DATA, 'related-passages.json')).v)) { p.n++; if (!ntHas(v)) hit(p, 'related-passages ' + v, '起点が無い'); for (const t of x.p || []) { p.n++; const e = expandRef(t); if (!e || !e.every(ntHas)) hit(p, 'related-passages ' + v, `行き先 ${t}`); } for (const t of x.o || []) { p.n++; /* v の無いものは章全体への行き先 */ if (t.v === undefined ? !oldLxx.has(`${t.b} ${t.c}:1`) : !oldLxx.has(`${t.b} ${t.c}:${t.v}`)) hit(p, 'related-passages ' + v, `七十人訳 ${t.r} → ${t.b} ${t.c}:${t.v}`); } }
  for (const [d, chk] of [['flow-tree', s], ['sr', r_]]) for (const b of NT) for (let c = 1; c <= b.chapters; c++) {
    const at = `${b.key} ${c}`, f = path.join(DATA, d, b.key, c + '.json'); if (!exists(f)) { hit(chk, at, 'ファイルが無い'); continue; }
    const ids = new Set((raw(f).match(/"n\d{11}"/g) || []).map((x) => x.slice(1, -1))); if (!ids.size) { for (const x of raw(f).match(/\bn?\d{11}\b/g) || []) ids.add('n' + x.replace(/^n/, '')); }
    ids.delete('n00000000000'); for (const id of ids) { chk.n++; if (!tok.has(id)) hit(chk, at, `${id} が無い`); } for (const v of ntVerses.get(at)) for (const t of verseToks.get(`${at}:${v}`)) if (!ids.has(t.verseId)) hit(chk, t.ref, `${t.text} が木に無い`);
  }
  const ap = J(path.join(DATA, 'apparatus.json')); for (const e of ap.entries) { for (let v = e.verseStart; v <= e.verseEnd; v++) { o.n++; if (!ntHas(`${e.book} ${e.chapterStart}:${v}`) && !e.chapterEnd) hit(o, e.id, `節 ${e.book} ${e.chapterStart}:${v}`); } for (const t of e.tokenRefs || []) { o.n++; if (!refTok.has(t)) hit(o, e.id, `語 ${t}`); } }
  for (const e of J(path.join(DATA, 'na28-judgments.json')).items) { o.n++; const x = expandRef(e.ref); if (!x || !x.every(ntHas)) hit(o, 'na28 ' + e.ref); }
  const plain = (r) => verseToks.get(r).map((t) => t.text).join('').normalize('NFC').replace(/[^\p{Script=Greek}\p{M}]/gu, '');
  for (const b of NT) { const j = J(path.join(DATA, 'lookup/text', b.key + '.json')); const seen = new Set(); for (const [c, vs] of Object.entries(j)) for (const [v, x] of Object.entries(vs)) { const r = `${b.key} ${c}:${v}`; seen.add(r); k_.n++; if (!ntHas(r)) hit(k_, 'lookup/text ' + r, '節が無い'); else if (x.normalize('NFC').replace(/[^\p{Script=Greek}\p{M}]/gu, '') !== plain(r)) hit(k_, 'lookup/text ' + r, x); } for (let c = 1; c <= b.chapters; c++) for (const v of ntVerses.get(`${b.key} ${c}`)) if (!seen.has(`${b.key} ${c}:${v}`)) hit(k_, `lookup/text ${b.key} ${c}:${v}`, '索引に無い'); }
  const nv = J(path.join(DATA, 'booklet/nt-verses.json')).verses; const nvs = new Set(); for (const [b, c, v, gi] of nv) { k_.n++; const r = `${b} ${c}:${v}`; nvs.add(r); if (!ntHas(r) || Number(verseToks.get(r)[0].globalIdx) !== gi) hit(k_, 'booklet ' + r, `先頭 ${gi}`); } for (const r of verseToks.keys()) if (!nvs.has(r)) hit(k_, 'booklet ' + r, '索引に無い');
  for (const f of fs.readdirSync(path.join(DATA, 'compare-ruler/JA1955'))) { const j = J(path.join(DATA, 'compare-ruler/JA1955', f)); for (const [c, vs] of Object.entries(j.chapters)) { const x = trV.JA1955[`${j.book} ${c}`] || {}; for (const v of new Set([...Object.keys(vs), ...Object.keys(x)])) { k_.n++; if (!(v in vs) || !(v in x)) hit(k_, `ruler/JA1955 ${j.book} ${c}:${v}`, v in vs ? '本文に無い' : '物差しに無い'); } } }
}

/* ================================================================ B. 辞書データ */
const IG = path.join(DATA, 'igsd'); const LEM = path.join(IG, 'lemmas');
const entries = fs.readdirSync(LEM).sort().map((f) => ({ f, j: J(path.join(LEM, f)) }));
const index = J(path.join(IG, 'index.json')); const idx = new Map(index.map((e) => [e.strong, e]));
const senseOf = new Map(entries.map(({ j }) => [j.strong, new Map(j.senses.map((s) => [s.id, s]))]));
const assigned = new Map(); // verseId → [strong, 語義…]
{
  const b1 = def('B01', '辞書', '見出し：ファイル名・strong・lemmaId・strongs の食い違い、見出しの重複、語義番号の重複', '見出し');
  const b1b = def('B01b', '辞書', '同じ Strong 番号を2つ以上の見出しが strongs に持つ', '見出し');
  const b1c = def('B01c', '辞書', 'lemmaId が「grc:G番号」の形でない（ローマ字の旧形式）', '見出し');
  const b2 = def('B02', '辞書', '割り当てが指す語（verseId）が新約に実在しない', '割り当て');
  const b3 = def('B03', '辞書', '割り当てが指す語義番号が見出しに無い', '割り当て');
  const b4 = def('B04', '辞書', '同じ語が2つ以上の見出し・欄に割り当てられている', '割り当て');
  const b5 = def('B05', '辞書', '割り当て先の語の Strong 番号が見出しの strongs・token_strongs に含まれない', '割り当て');
  const b6 = def('B06', '辞書', '割り当て先の語の見出し語（lemma）が見出しと違う（アクセント・大文字は無視）', '割り当て');
  const b6b = def('B06b', '辞書', '見出し語の形が、割り当てたどの語の lemma とも一致しない見出し（アクセント・大文字は無視）', '見出し');
  const b7 = def('B07', '辞書', '見出しの語が新約に在るのに割り当てが無い（固有名詞を除く）', '語');
  const b8 = def('B08', '辞書', 'ラベル・定義の空（ja・en・es・sv）', '欄');
  const b9 = def('B09', '辞書', 'ラベル・定義・注・成句の残留マークアップ、前後・連続の空白', '欄');
  const b10 = def('B10', '辞書', '用例が0件の語義', '語義');
  const b11 = def('B11', '辞書', '成句（idioms）・除外（excluded）・未決（unresolved）の箇所が実在しない、または成句の箇所に見出しの語が無い', '箇所');
  const b12 = def('B12', '辞書', '注（note）・定義の中の新約の箇所が実在しない', '箇所');
  const b13 = def('B13', '辞書', '語義の注（note）が挙げる新約の箇所に、見出しの語が無い', '箇所');
  const b14 = def('B14', '辞書', 'assignment_sources の対象が割り当てに無い／根拠の無い割り当て（欄を持つ見出しのみ）', '割り当て');
  const seenS = new Map(); const ent = (s) => new Set((s.j.strongs && s.j.strongs.length ? s.j.strongs : [s.j.strong]));
  /* 注の書名の略号（新約） */
  const AB = { マタイ: 'MAT', マタ: 'MAT', マルコ: 'MRK', マコ: 'MRK', ルカ: 'LUK', ヨハネ: 'JHN', ヨハ: 'JHN', 使徒: 'ACT', 使: 'ACT', ローマ: 'ROM', ロマ: 'ROM', ロマ書: 'ROM', コリ一: '1CO', 'コリント一': '1CO', 'Ⅰコリント': '1CO', 'Ⅰコリ': '1CO', '1コリント': '1CO', '1コリ': '1CO', コリ二: '2CO', 'コリント二': '2CO', 'Ⅱコリント': '2CO', 'Ⅱコリ': '2CO', '2コリント': '2CO', '2コリ': '2CO', ガラテヤ: 'GAL', ガラ: 'GAL', ガラテ: 'GAL', エペソ: 'EPH', エフェソ: 'EPH', エペ: 'EPH', ピリピ: 'PHP', フィリピ: 'PHP', ピリ: 'PHP', コロサイ: 'COL', コロ: 'COL', テサ一: '1TH', 'テサロニケ一': '1TH', 'Ⅰテサロニケ': '1TH', 'Ⅰテサ': '1TH', '1テサ': '1TH', '1テサロニケ': '1TH', テサ二: '2TH', 'テサロニケ二': '2TH', 'Ⅱテサロニケ': '2TH', 'Ⅱテサ': '2TH', '2テサ': '2TH', '2テサロニケ': '2TH', テモ一: '1TI', 'テモテ一': '1TI', 'Ⅰテモテ': '1TI', 'Ⅰテモ': '1TI', '1テモ': '1TI', '1テモテ': '1TI', テモ二: '2TI', 'テモテ二': '2TI', 'Ⅱテモテ': '2TI', 'Ⅱテモ': '2TI', '2テモ': '2TI', '2テモテ': '2TI', テトス: 'TIT', テト: 'TIT', ピレモン: 'PHM', フィレモン: 'PHM', ピレ: 'PHM', ヘブル: 'HEB', ヘブライ: 'HEB', ヘブ: 'HEB', ヤコブ: 'JAS', ヤコ: 'JAS', ペテ一: '1PE', ペト一: '1PE', 'ペテロ一': '1PE', 'Ⅰペテロ': '1PE', 'Ⅰペテ': '1PE', '1ペテ': '1PE', '1ペテロ': '1PE', ペテ二: '2PE', ペト二: '2PE', 'ペテロ二': '2PE', 'Ⅱペテロ': '2PE', 'Ⅱペテ': '2PE', '2ペテ': '2PE', '2ペテロ': '2PE', ヨハ一: '1JN', 'ヨハネ一': '1JN', 'Ⅰヨハネ': '1JN', 'Ⅰヨハ': '1JN', '1ヨハ': '1JN', '1ヨハネ': '1JN', ヨハ二: '2JN', 'ヨハネ二': '2JN', 'Ⅱヨハネ': '2JN', 'Ⅱヨハ': '2JN', '2ヨハ': '2JN', '2ヨハネ': '2JN', ヨハ三: '3JN', 'ヨハネ三': '3JN', 'Ⅲヨハネ': '3JN', 'Ⅲヨハ': '3JN', '3ヨハ': '3JN', '3ヨハネ': '3JN', ユダ: 'JUD', 黙示録: 'REV', 黙示: 'REV', 黙: 'REV' };
  const names = Object.keys(AB).sort((a, b) => b.length - a.length).join('|');
  const reJa = new RegExp(`(?<![ァ-ヶー一-龠0-9ⅠⅡⅢ])(${names})\\s?(\\d+)[:：](\\d+)(?:[-–〜~](\\d+)(?![:：\\d]))?`, 'g');
  for (const e of entries) {
    const { f, j } = e; const S = ent(e); b1.n++; const nm = f.slice(0, -5);
    if (j.lemmaId !== 'grc:' + j.strong) hit(b1c, f, `lemmaId=${j.lemmaId}`); b1b.n++; b1c.n++;
    if (j.strong !== nm || (!S.has(j.strong) && !/\+/.test(j.strong))) hit(b1, f, `strong=${j.strong} lemmaId=${j.lemmaId} strongs=${[...S].join(',')}`);
    if (new Set(j.senses.map((s) => s.id)).size !== j.senses.length) hit(b1, f, '語義番号が重複');
    for (const s of S) { if (seenS.has(s)) hit(b1b, f, `${s} は ${seenS.get(s)} にもある`); else seenS.set(s, f); }
    const key = strip(j.lemma); const all = [...Object.entries(j.assignments || {}).map(([v, s]) => [v, [s]]), ...Object.entries(j.multi_assignments || {}).map(([v, m]) => [v, m.senses])]; const used = new Set();
    const parts = new Set([...S].flatMap((s) => s.split('+').map((x) => (/^G/.test(x) ? x : 'G' + x))));
    for (const [v, ss] of all) {
      for (const c of [b2, b3, b4, b5, b6]) c.n++; const t = tok.get(v); if (!t) { hit(b2, f, v); continue; }
      for (const s of ss) { used.add(String(s)); if (!senseOf.get(j.strong).has(String(s))) hit(b3, f, `${t.ref} → 語義${s}`); }
      if (assigned.has(v)) hit(b4, f, `${t.ref} は ${assigned.get(v)[0]} にもある`); assigned.set(v, [j.strong, ...ss.map(String)]);
      if (!S.has(t.strong) && !t.strong.split('+').some((x) => parts.has(/^G/.test(x) ? x : 'G' + x)) && t.strong !== j.strong.replace(/[a-z]$/, '') && !(j.token_strongs || []).includes(t.strong)) hit(b5, f, `${t.ref} ${t.text}（${t.lemma} ${t.strong}）→ ${j.lemma}`);
      if (strip(t.lemma) !== key) hit(b6, f, `${t.ref} ${t.text}（${t.lemma} ${t.strong}）→ ${j.lemma}`);
    }
    b6b.n++; if (all.length && !all.some(([v]) => tok.has(v) && strip(tok.get(v).lemma) === key)) hit(b6b, f, `見出し ${j.lemma}・原文の lemma ${[...new Set(all.map(([v]) => tok.get(v).lemma))].join('・')}（${all.length}語）`);
    for (const s of j.senses) {
      b10.n++; if (!used.has(s.id)) hit(b10, f, `語義${s.id} ${s.label}`);
      for (const k of ['label', 'label_en', 'label_es', 'label_sv', 'def', 'def_en', 'def_es', 'def_sv']) { b8.n++; if (!String(s[k] || '').trim()) hit(b8, f, `語義${s.id} ${k}`); }
      for (const k of ['label', 'label_en', 'label_es', 'label_sv', 'def', 'def_en', 'def_es', 'def_sv', 'note']) if (s[k]) { b9.n++; const r = residue(s[k]); if (r.length || s[k] !== s[k].trim() || / {2,}/.test(s[k])) hit(b9, f, `語義${s.id} ${k}：${r.join('・') || '空白'}：${s[k]}`); }
      for (const k of ['def', 'note']) for (const m of String(s[k] || '').matchAll(reJa)) { const r = `${AB[m[1]]} ${m[2]}:${m[3]}`; b12.n++; const last = m[4] ? `${AB[m[1]]} ${m[2]}:${m[4]}` : r; if (!ntHas(r) || !ntHas(last)) { hit(b12, f, `語義${s.id} ${k}：${m[0]}`); continue; }
        if (k === 'note') { b13.n++; let ok = false; for (let v = +m[3]; v <= +(m[4] || m[3]); v++) for (const t of verseToks.get(`${AB[m[1]]} ${m[2]}:${v}`) || []) if (S.has(t.strong) || strip(t.lemma) === key || (assigned.get(t.verseId) || [])[0] === j.strong || t.strong.split('+').some((x) => parts.has(/^G/.test(x) ? x : 'G' + x))) ok = true; if (!ok) hit(b13, f, `語義${s.id}：${m[0]}（${j.lemma}）`); } }
    }
    for (const i of j.idioms || []) { if (i.gloss) { b9.n++; const r = residue(i.gloss); if (r.length) hit(b9, f, `成句：${r.join('・')}：${i.gloss}`); } for (const r of i.refs || []) { b11.n++; const x = expandRef(String(r).replace(/!\d+$/, '')); if (!x || !x.every(ntHas)) hit(b11, f, `成句 ${i.form}：${r} が無い`); else if (x.length === 1 && !verseToks.get(x[0]).some((t) => S.has(t.strong) || strip(t.lemma) === key)) hit(b11, f, `成句 ${i.form}：${r} に ${j.lemma} が無い`); } }
    for (const k of ['excluded', 'unresolved']) for (const i of j[k] || []) if (i && i.ref) { b11.n++; const x = expandRef(String(i.ref).replace(/!\d+$/, '')); if (!x || !x.every(ntHas)) hit(b11, f, `${k}：${i.ref}`); }
    if (j.assignment_sources) { const vs = new Set(all.map(([v]) => v)); for (const v of new Set([...vs, ...Object.keys(j.assignment_sources)])) { b14.n++; if (!vs.has(v)) hit(b14, f, `割り当てに無い ${v}`); else if (!(v in j.assignment_sources) && !(v in (j.multi_assignments || {}))) hit(b14, f, `根拠が無い ${(tok.get(v) || {}).ref || v}`); } }
  }
  const covered = new Set(entries.flatMap((e) => [...ent(e)])); const comps = (s) => String(s).split('+').map((x) => (/^G/.test(x) ? x : 'G' + x));
  for (const t of giTok) { if (t.type === 'proper' || !comps(t.strong).some((x) => covered.has(x))) continue; b7.n++; if (!assigned.has(t.verseId)) hit(b7, t.ref, `${t.text}（${t.lemma} ${t.strong}）`); }
}
{
  const c1 = def('B15', '辞書', 'index.json の見出し・語義・件数（count・total）が割り当ての数え直しと違う', '見出し');
  const c2 = def('B16', '辞書', 'sense-map・sense-map-gi が割り当てと違う', '割り当て');
  const c3 = def('B17', '辞書', '書物別・著者別の件数（sense-by-book・sense-by-author）の合計が index と違う', '語義');
  const c4 = def('B18', '辞書', '逆引き（reverse-ja・en・es・sv）：指す見出し・語義が無い、件数が index と違う', '行');
  const c5 = def('B19', '辞書', '語のページ（words/）：見出しとページの過不足、「新約での出現」の表示が実データの語数と違う', 'ページ');
  const c6 = def('B20', '辞書', '語のページ（words/）：語義ごとの表示件数が index と違う', '語義');
  const c7 = def('B21', '辞書', 'lexicon-lite：count が実データの語数と違う、原文の語に項目が無い、原文に無い項目', '項目');
  const c8 = def('B22', '辞書', '固有名詞（identifications）：件数・箇所の食い違い、原文の固有名詞に項目が無い', '項目');
  const c9 = def('B23', '辞書', '意味領域・別名・判断の分かれる箇所・語源・共起・組成・統語の型：指す見出し・語義・語が無い', '参照');
  const cA = def('B24', '辞書', 'Abbott-Smith（abbott-smith/）：空の本文、残留マークアップ', '欄');
  const cB = def('B25', '辞書', '公開ページ「NTSDB について」に書かれた数と実データの食い違い', '数');
  const share = new Map(); for (const [, [s, ...ss]] of assigned) for (const x of ss) { const k = `${s}:${x}`; share.set(k, (share.get(k) || 0) + 1 / ss.length); }
  const tot = new Map(); for (const [, [s]] of assigned) tot.set(s, (tot.get(s) || 0) + 1);
  for (const { j } of entries) { c1.n++; const e = idx.get(j.strong); if (!e) { hit(c1, j.strong, 'index に無い'); continue; } if (e.total !== (tot.get(j.strong) || 0)) hit(c1, j.strong, `total ${e.total}≠${tot.get(j.strong) || 0}`); if (e.lemma !== j.lemma || e.senses.length !== j.senses.length) hit(c1, j.strong, '見出し語・語義の数'); for (const s of j.senses) { const x = e.senses.find((q) => q.id === s.id); if (!x || x.label !== s.label || (x.label_en || '') !== (s.label_en || '')) hit(c1, j.strong, `語義${s.id} ラベル`); else if (Math.abs(Number(x.count) - (share.get(`${j.strong}:${s.id}`) || 0)) > 0.0002) hit(c1, j.strong, `語義${s.id} ${x.count}≠${share.get(`${j.strong}:${s.id}`) || 0}`); } }
  if (index.length !== entries.length) hit(c1, 'index', `${index.length}≠${entries.length}`);
  const sm = J(path.join(IG, 'sense-map.json')), sg = J(path.join(IG, 'sense-map-gi.json'));
  const srt = (a) => [...a].sort((x, y) => x - y).join('|');
  for (const [v, [s, ...ss]] of assigned) { c2.n++; const w = `${s}:${srt(ss)}`; if (sm[v] !== w || sg[tok.get(v).globalIdx] !== w) hit(c2, tok.get(v).ref, `${sm[v]} / ${sg[tok.get(v).globalIdx]} ≠ ${w}`); }
  if (Object.keys(sm).length !== assigned.size || Object.keys(sg).length !== assigned.size) hit(c2, '総数', `${Object.keys(sm).length}/${Object.keys(sg).length}≠${assigned.size}`);
  const bb = J(path.join(__dirname, 'data/igsd/sense-by-book.json')).lemmas, ba = J(path.join(IG, 'sense-by-author.json')).lemmas;
  const byBook = new Map(); for (const [v, [s, ...ss]] of assigned) for (const x of ss) { const k = `${s}:${x}:${tok.get(v).book}`; byBook.set(k, (byBook.get(k) || 0) + 1 / ss.length); }
  for (const e of index) for (const s of e.senses) { c3.n++; for (const [n, m] of [['書物別', bb], ['著者別', ba]]) { const o = m[e.strong] && m[e.strong].senses[s.id]; const sum = o ? Object.values(o).reduce((p, q) => p + Number(q), 0) : NaN; if (!(Math.abs(sum - Number(s.count)) < 0.01)) hit(c3, `${e.strong}:${s.id}`, `${n} ${sum}≠${s.count}`); if (n === '書物別' && o) for (const [b, q] of Object.entries(o)) if (Math.abs(Number(q) - (byBook.get(`${e.strong}:${s.id}:${b}`) || 0)) > 0.01) hit(c3, `${e.strong}:${s.id}`, `${b} ${q}`); } }
  for (const l of ['ja', 'en', 'es', 'sv']) for (const [h, rows] of Object.entries(J(path.join(IG, `reverse-${l}.json`)).headwords)) for (const r of rows) { c4.n++; const e = idx.get(r.strong), s = e && e.senses.find((x) => x.id === String(r.sense)); if (!s) hit(c4, `${l} ${h}`, `${r.strong}:${r.sense} が無い`); else if (Number(r.count) !== Number(s.count)) hit(c4, `${l} ${h}`, `${r.strong}:${r.sense} ${r.count}≠${s.count}`); }
  /* 語のページ。出現回数＝その見出しの strongs と lemma に当たる原文の語数（表示の定義は scripts/build-static-pages.cjs） */
  const W = path.join(ROOT, 'words');
  for (const l of ['ja', 'en', 'es', 'sv']) {
    const have = new Set(dirs(path.join(W, l, 'word')));
    for (const e of index) { c5.n++; if (!have.has(e.strong)) hit(c5, `${l} ${e.strong}`, 'ページが無い'); }
    for (const h of have) if (!idx.has(h)) hit(c5, `${l} ${h}`, '見出しに無いページ');
    for (const e of index) {
      if (!have.has(e.strong)) continue; const html = raw(path.join(W, l, 'word', e.strong, 'index.html'));
      const cnt = wordPage(html); if (cnt.total == null) hit(c5, `${l} ${e.strong}`, '出現回数を読めない'); else if (cnt.total !== e.total) hit(c5, `${l} ${e.strong}`, `表示 ${cnt.total}≠割り当て ${e.total}`);
      e.senses.forEach((s, i) => { c6.n++; const x = cnt.senses[i]; if (x == null) hit(c6, `${l} ${e.strong}:${s.id}`, '表示が無い'); else if (Math.abs(x - Number(s.count)) > 0.051) hit(c6, `${l} ${e.strong}:${s.id}`, `表示 ${x}≠${s.count}`); });
    }
  }
  const lite = J(path.join(DATA, 'lexicon/lexicon-lite.json')); const cntId = new Map(); for (const t of giTok) cntId.set(t.lemmaId, (cntId.get(t.lemmaId) || 0) + 1);
  for (const [k, e] of Object.entries(lite)) { c7.n++; if (e.lemmaId !== k) hit(c7, k, 'lemmaId'); const n = cntId.get(k) || 0; if (Number(e.count) !== n) hit(c7, k, `${e.headword} count ${e.count}≠${n}`); }
  for (const [k, n] of cntId) if (!lite[k]) hit(c7, k, `項目が無い（${n}語）`);
  const pn = J(path.join(DATA, 'proper-nouns/identifications.json')).entries; const pc = new Map(); for (const t of giTok) if (t.type === 'proper') pc.set(t.strong, (pc.get(t.strong) || 0) + 1);
  for (const [k, e] of Object.entries(pn)) { c8.n++; if (e.status === 'excluded') continue; if (!Array.isArray(e.identifications) || e.total === undefined) { hit(c8, k, `欄が足りない（${Object.keys(e).join(',')}）`); continue; } const l = e.identifications || []; const n = l.reduce((p, q) => p + Number(q.count || 0), 0); if (n !== Number(e.total)) hit(c8, k, `${e.lemma} 同定の合計 ${n}≠total ${e.total}`); if (Number(e.total) !== (pc.get(e.strong) || 0)) hit(c8, k, `${e.lemma} total ${e.total}≠原文の固有名詞 ${pc.get(e.strong) || 0}`); for (const q of l) for (const r of q.refs || []) { const x = expandRef(String(r).replace(/!\d+$/, '')); if (!x || !x.every(ntHas)) hit(c8, k, `箇所 ${r}`); else if (x.length === 1 && !verseToks.get(x[0]).some((t) => t.strong === e.strong)) hit(c8, k, `${e.lemma}：${r} にこの語が無い`); } }
  { const got = new Set(Object.values(pn).map((e) => e.strong)); for (const [s, n] of pc) if (!got.has(s)) hit(c8, s, `固有名詞の項目が無い（${n}語）`); }
  const okS = (k) => { const [s, ...x] = String(k).split(':'); return idx.has(s) && (!x.length || x.every((q) => senseOf.get(s).has(q))); }; const strongs = new Set(giTok.flatMap((t) => [t.strong])); const known = (s) => idx.has(s) || strongs.has(s) || assignedStrongs.has(s); const assignedStrongs = new Set(index.flatMap((e) => e.strongs));
  const ref = (src, k, good) => { c9.n++; if (!good) hit(c9, src, k); };
  for (const k of Object.keys(J(path.join(IG, 'sense-domains.json')).senses)) ref('sense-domains', k, okS(k));
  for (const [a, b] of Object.entries(J(path.join(IG, 'strong-alias.json')).aliases)) { ref('strong-alias', `${a}→${b}`, idx.has(b)); }
  const dv = J(path.join(IG, 'divided.json')); for (const e of dv.entries) { ref('divided', `${e.strong}:${e.sense}`, okS(`${e.strong}:${e.sense}`)); if (e.rivalSense) ref('divided', `${e.strong}:${e.rivalSense}（競合）`, okS(`${e.strong}:${e.rivalSense}`)); for (const v of e.tokens || []) ref('divided', `${e.strong}:${e.sense} ${v}`, (assigned.get(v) || [])[0] === e.strong && assigned.get(v).slice(1).includes(String(e.sense))); }
  for (const k of Object.keys(J(path.join(__dirname, 'data/igsd/etymology.json')))) ref('etymology', k, known(k));
  for (const [k, e] of Object.entries(J(path.join(IG, 'cooccurrence.json')))) { ref('cooccurrence', k, known(k)); for (const [p] of e.pairs) ref('cooccurrence', `${k}→${p}`, known(p)); }
  for (const k of Object.keys(J(path.join(IG, 'syntax-patterns.json')).words)) ref('syntax-patterns', k, known(k));
  for (const [k, e] of Object.entries(J(path.join(DATA, 'lexicon/lexicon-composition.json')))) { ref('lexicon-composition', k, lite[k]); for (const p of e.components || []) ref('lexicon-composition', `${k}→${p.lexemeId}`, lite[p.lexemeId]); }
  for (const f of fs.readdirSync(path.join(DATA, 'abbott-smith')).sort()) for (const [k, v] of Object.entries(J(path.join(DATA, 'abbott-smith', f)))) { cA.n++; const r = typeof v === 'string' ? residue(v).filter((x) => x !== '注の記号' && x !== '改行・タブ') : []; if (typeof v !== 'string' || !v.trim()) hit(cA, f, `${k} 空`); else if (r.length) hit(cA, f, `${k} ${r.join('・')}：${v.slice(Math.max(0, v.search(/[<\\{}|&\uFFFD\uE000-\uF8FF]/) - 15))}`); }
  /* 公開ページ（NTSDB について）に書かれた数と、割り当ての根拠（assignment_sources）・割り当ての数え直しとの突き合わせ。
     数はページの文脈から読み取る（ここには書かない）。文を言い換えて読み取れなくなった場合も該当になる */
  let low = 0, lowMulti = 0, hiWords = 0, cite = 0, one = 0, manual = 0; const by = {};
  for (const { j } of entries) {
    if (!j.assignment_sources) { hiWords++; continue; }
    const mm = j.multi_assignments || {};
    for (const [v, x] of Object.entries(j.assignment_sources)) { low++; if (x.startsWith('cite:')) cite++; if (x === 'cite:1') one++; if (x === 'manual' && !(v in mm)) manual++; }
    for (const [v, m] of Object.entries(mm)) { if (!(v in j.assignment_sources)) low++; lowMulti++; by[m.by] = (by[m.by] || 0) + 1; }
  }
  const num = (v) => v.toLocaleString('en-US'); const pct = (a, b, d) => (a / b * 100).toFixed(d);
  const about = raw(path.join(PUB, 'about-ntsdb-page.html')).replace(/<(?!meta)[^>]+>/g, ' ');
  for (const [name, re, v] of [
    ['新約の語', /(?:／|新約の)([\d,]+)用例/g, num(giTok.length)],
    ['割り当て', /([\d,]+)／|うち([\d,]+)用例（固有|対象は([\d,]+)件/g, num(assigned.size)],
    ['低頻度帯（頻度50回以下）の割り当て', /用例([\d,]+)件は、基準/g, num(low)],
    ['頻度51回以上の割り当て', /(?:著者が判定した|以上の[\d,]+語（)([\d,]+)件/g, num(assigned.size - low)],
    ['頻度51回以上の見出し', /(?:頻度51回以上の|、)([\d,]+)語(?:（|の全て)/g, num(hiWords)],
    ['低頻度帯で単一に確定', /単一の語義に確定したものは([\d,]+)件|単一に確定した([\d,]+)件も/g, num(low - lowMulti)],
    ['同 割合', /件（([\d.]+)%）、単一に確定せず/g, pct(low - lowMulti, low, 1)],
    ['低頻度帯で複数の候補', /複数の候補を出したものは([\d,]+)件|、([\d,]+)件は1つに絞り込め/g, num(lowMulti)],
    ['同 割合', /件（([\d.]+)%）、未割り当て/g, pct(lowMulti, low, 1)],
    ['著者が後から1つに決めた分', /うち([\d,]+)件を、その後に著者/g, num(manual)],
    ['候補の理由：区分の中に複数の語義', /絞り込めないものが([\d,]+)件/g, num(by['multi-div'] || 0)],
    ['候補の理由：以前の割り当てと食い違い', /食い違うものが([\d,]+)件/g, num(by['multi-conflict'] || 0)],
    ['候補の理由：分布・一覧のみ', /限界だったものが([\d,]+)件/g, num((by.multi || 0) + (by['multi-lemma'] || 0) + (by['multi-inventory'] || 0))],
    ['引用による決定', /引用による決定（([\d,]+)件）/g, num(cite)],
    ['根拠の引用箇所が1つ', /引用箇所が1つだけのものが([\d,]+)件/g, num(one)],
    ['同 割合', /（約([\d]+)%）と多く/g, pct(one, cite, 0)],
  ]) {
    cB.n++; const found = [...about.matchAll(re)].map((m) => m.slice(1).find(Boolean));
    if (!found.length) hit(cB, 'about-ntsdb-page.html', `${name}：ページから読み取れない`);
    for (const n of found) if (n !== v) hit(cB, 'about-ntsdb-page.html', `${name}：ページ ${n}・データ ${v}`);
  }
}
function wordPage(html) {
  const t = html.match(/class="sp-num"[^>]*>\D*([\d.,\u00a0 ]*\d)/);
  const total = t ? Number(t[1].replace(/[^\d]/g, '')) : null;
  const senses = [...html.matchAll(/class="sp-cnt"[^>]*>\(?([\d.,]+)/g)].map((m) => Number(m[1].replace(/,/g, '')));
  return { total, senses };
}

/* ================================================================ C. LXX（Swete 版39書） */
const lxxChapters = [], lxxBooks = [];
{
  const D = path.join(DATA, 'lxx-swete'); const meta = J(path.join(D, 'meta.json')), vm = J(path.join(D, 'versemap.json')); const sup = new Set(meta.supplied);
  const c1 = def('C01', 'LXX', '書・章の欠け・余り、見出しの食い違い（39書）', '章');
  const c2 = def('C02', 'LXX', '節：重複・空・番号の形', '節');
  const c3 = def('C03', 'LXX', '節：番号の飛び（同じ章で、最大の番号までに無い番号）', '節');
  const c4 = def('C04', 'LXX', '節：並びが番号順でない（Swete の印刷順）', '節');
  const c5 = def('C05', 'LXX', '語：形態素が付いていない（出所 B・P・N）', '語');
  const c6 = def('C06', 'LXX', '語：見出し語が付いていない（出所 P・N）', '語');
  const c7 = def('C07', 'LXX', '語：欄の形の不正（出所・見出し語・形態の組み合わせ、ギリシア文字以外）', '語');
  const c8 = def('C08', 'LXX', '補った節の印：一覧（meta.supplied）・節の印（base・glaux）・章の出典の行のどれかが欠ける', '節');
  const c9 = def('C09', 'LXX', '節対応：対応先の節が実在しない／口語訳側の節が実在しない／範囲の長さが違う', '対応');
  const cA = def('C10', 'LXX', '節対応：口語訳の節に対応する七十人訳の節が無い', '節');
  const cB = def('C11', 'LXX', '節対応：どの口語訳の節からも指されない七十人訳の節（章頭の番号なしの文と詩篇の題字を除く）', '節');
  const cC = def('C12', 'LXX', '節対応の弱い章：対応なしが2割以上、手がかりの語（口語訳と七十人訳で結びつきの強い組）の一致が5割未満、1節ずらしたほうが合う、手がかりが少ない', '章');
  const cCb = def('C12b', 'LXX', '節対応のずれ：続く4節の手がかりが、今の対応先より前後の節（±3）のほうに大きく合う所', '4節の窓');
  const cF = def('C15', 'LXX', '1字だけの語で解析が付いていないもの（語の切れ端の疑い）', '語');
  const cD = def('C13', 'LXX', '見出し語の対応表・語義の索引（lemma-map・sense-index）：NTSDB に無い見出しを指す', '参照');
  const cE = def('C14', 'LXX', '隣り合う同じ語のうち、読書モードの七十人訳の同じ章には無い重なり（電子化の重複の疑い。要目視）', '語');
  const oldRep = new Set(); for (const [k, l] of oldLxx) l.forEach((x, i) => { if (i && l[i - 1][1] === x[1]) oldRep.add(k.replace(/:.*/, '') + ' ' + x[1]); });
  const near = (b, c, f) => [-1, 0, 1].some((d) => oldRep.has(`${b} ${+c + d} ${f}`)); // 章の数え方が1つずれる書があるので前後の章も見る
  const sw = new Map(); const tot = { w: 0, A: 0, B: 0, P: 0, N: 0, G: 0 };
  for (const x of dirs(D)) if (!OT.some((b) => b.key === x)) hit(c1, x, '目録に無い書');
  const map = {}; const pointed = new Set();
  for (const b of OT) {
    map[b.key] = new Map(); if (!vm.lxx[b.key]) { hit(c9, b.key, '対応表が無い'); continue; }
    for (const [a, z] of vm.lxx[b.key]) { const x = ranges.expand(a), y = ranges.expand(z); if (x.length !== y.length) hit(c9, b.key, `${a} ${z}`); x.forEach((k, i) => { (map[b.key].get(k) || map[b.key].set(k, []).get(k)).push(y[i]); pointed.add(`${b.key} ${y[i]}`); }); }
  }
  let supSeen = 0;
  for (const b of OT) {
    const have = exists(path.join(D, b.key)) ? chapters(path.join(D, b.key)) : []; const bt = { w: 0, A: 0, B: 0, P: 0, N: 0, G: 0, ch: 0, v: 0, gap: 0 };
    const list = (meta.books.find((x) => x.code === b.key) || { chapters: [] }).chapters;
    for (const c of list) if (!have.includes(String(c))) hit(c1, `${b.key} ${c}`, '一覧（meta.json）にあるがファイルが無い');
    for (const c of have) if (!list.includes(String(c))) hit(c1, `${b.key} ${c}`, '一覧（meta.json）に無い章');
    for (const c of have) {
      const j = J(path.join(D, b.key, c + '.json')); c1.n++; bt.ch++; if (j.book !== b.key || String(j.chapter) !== c) hit(c1, `${b.key} ${c}`, '見出し'); if (dupKeys(raw(path.join(D, b.key, c + '.json'))).length) hit(c1, `${b.key} ${c}`, 'キーの重複');
      const seen = new Set(), nums = new Set(); let prev = -1, max = 0;
      for (const v of j.verses) {
        c2.n++; c4.n++; bt.v++; const r = `${b.key} ${c}:${v.v}`; if (seen.has(v.v)) hit(c2, r, '重複'); seen.add(v.v); if (!/^\d+[a-z]?$/.test(v.v)) hit(c2, r, '番号の形'); if (!v.w || !v.w.length) hit(c2, r, '空');
        const n = parseInt(v.v); if (n < prev) hit(c4, r, `${prev} の後`); prev = n; nums.add(n); max = Math.max(max, n);
        c8.n++; const mark = v.base === 'glaux', gl = /^0527-\d{3} \d+:\d+$/.test(v.glaux || ''), allG = v.w.every((w) => w[2] === 'G'), anyG = v.w.some((w) => w[2] === 'G'), whole = j.base === 'glaux';
        if (sup.has(r)) { supSeen++; if (!mark || !gl || !allG || j.credit.length !== 4) hit(c8, r, `印 base=${v.base} glaux=${v.glaux} 出典${j.credit.length}行`); } else if (mark || v.glaux || (anyG && !whole)) hit(c8, r, '一覧に無いのに補完の印・語がある'); if (whole && !allG) hit(c8, r, '全体が GLAUx の書に別の出所');
        const ls = []; let pf = null;
        for (const w of v.w) {
          tot.w++; bt.w++; tot[w[2]]++; bt[w[2]]++; for (const k of [c5, c6, c7, cE, cF]) k.n++; if (strip(w[0]).length === 1 && 'NP'.includes(w[2])) hit(cF, r, w[0]);
          if ('BPN'.includes(w[2])) hit(c5, r, `${w[0]}（${w[2]}）`); if ('PN'.includes(w[2])) hit(c6, r, `${w[0]}（${w[2]}）`);
          const ok = w[2] === 'A' || w[2] === 'G' ? typeof w[3] === 'string' && w[3] && /^.{9}$/.test(w[4] || '') : w[2] === 'B' ? Array.isArray(w[3]) && w[3].length && !w[4] : (w[2] === 'P' || w[2] === 'N') && !w[3] && !w[4];
          if (!ok || !/^[\p{Script=Greek}\p{M}’΄ʼ᾽]+$/u.test(w[0]) || residue(w.slice(0, 2).join('')).length) hit(c7, r, JSON.stringify(w));
          const s = strip(w[0]); if (s === pf && !w[5] && !near(b.key, c, s)) hit(cE, r, `${'lbcr'.includes((w[4] || '-')[0]) ? '機能語' : '内容語ほか'} ${w[0]}：${v.w.map((q) => q[0]).join(' ').slice(0, 120)}`); pf = /[.;·]/.test(w[1] || '') ? null : s; ls.push([strip(Array.isArray(w[3]) ? w[3][0] : w[3] || w[0]), s]);
        }
        sw.set(r, ls);
      }
      if (/^\d+$/.test(c)) for (let n = 1; n <= max; n++) { c3.n++; if (!nums.has(n)) { hit(c3, `${b.key} ${c}:${n}`, '番号が無い'); bt.gap++; } }
    }
    lxxBooks.push([b.key, bt.ch, bt.v, bt.gap, bt.w, bt.A + bt.G, bt.B, bt.P, bt.N, ((bt.A + bt.G) / bt.w * 100).toFixed(2), ((bt.A + bt.G + bt.B) / bt.w * 100).toFixed(2), ...oldBook.get(b.key), (oldBook.get(b.key)[1] / oldBook.get(b.key)[0] * 100).toFixed(2)]);
  }
  for (const s of sup) if (!sw.has(s)) hit(c8, s, '一覧にあるが本文に無い');
  for (const b of OT) for (const [k, l] of map[b.key]) { c9.n += l.length; if (!jaHas(`${b.key} ${k}`)) hit(c9, `${b.key} ${k}`, '口語訳に無い'); for (const y of l) if (!sw.has(`${b.key} ${y}`)) hit(c9, `${b.key} ${k}`, `→ ${y} が無い`); }
  for (const r of sw.keys()) { if (/:0$/.test(r)) continue; const pt = r.match(/^PSA (\d+):(\d+)$/); if (pt && +pt[2] <= (vm.psalmTitles[pt[1]] || 0)) continue; cB.n++; if (!pointed.has(r)) hit(cB, r); }
  /* 節対応の確かさ。口語訳の語（カタカナ・漢字の連なり）と七十人訳の見出し語の組のうち、旧約全体で結びつきの強いもの（Dice 係数 0.5 以上・3節以上）を拾い、
     章ごとに「口語訳の節に出たその語の相手が、対応先の節に在る割合」を出す。同じことを対応先を1節前後にずらしても数え、ずらしたほうが合う章を拾う */
  const jt = (x) => new Set((x || '').match(/[ァ-ヶー]{2,}|\p{Script=Han}+/gu) || []); const pairs = [];
  for (const b of TROT) for (let c = 1; c <= b.chapters; c++) for (const [v, x] of Object.entries(trV.JA1955[`${b.key} ${c}`])) { const to = (map[b.key].get(`${c}:${v}`) || []); pairs.push({ b: b.key, c, v: +v, t: jt(x), to, g: new Set(to.flatMap((y) => (sw.get(`${b.key} ${y}`) || []).map((q) => q[0]))) }); }
  const nT = new Map(), nG = new Map(), nTG = new Map(); const inc = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  for (const p of pairs) { if (!p.to.length) continue; for (const t of p.t) inc(nT, t); for (const g of p.g) inc(nG, g); }
  for (const p of pairs) for (const t of p.t) { const n = nT.get(t) || 0; if (n < 3) continue; let m = nTG.get(t); if (!m) nTG.set(t, m = new Map()); for (const g of p.g) inc(m, g); }
  const key = new Map(); for (const [t, m] of nTG) { const l = [...m].filter(([g, n]) => n >= 3 && 2 * n / (nT.get(t) + nG.get(g)) >= 0.5).map(([g]) => g); if (l.length) key.set(t, l); }
  const swOrder = {}; for (const r of sw.keys()) { const [b, y] = r.split(' '); (swOrder[b] = swOrder[b] || []).push(y); } const swPos = {}; for (const b in swOrder) swPos[b] = new Map(swOrder[b].map((y, i) => [y, i]));
  const at = (p, d) => { const g = new Set(); for (const y of p.to) { const o = swOrder[p.b][swPos[p.b].get(y) + d]; for (const q of sw.get(`${p.b} ${o}`) || []) g.add(q[0]); } return g; };
  const byCh = new Map(); for (const p of pairs) { const k = `${p.b} ${p.c}`; (byCh.get(k) || byCh.set(k, []).get(k)).push(p); }
  let allN = 0, allOk = 0;
  for (const [k, ps] of byCh) {
    let none = 0, other = 0, n = 0, ok = 0, m1 = 0, p1 = 0, nv = 0;
    for (const p of ps) {
      cA.n++; if (!p.to.length) { none++; hit(cA, `${k}:${p.v}`); continue; } if (!p.to.includes(`${p.c}:${p.v}`)) other++;
      const ks = [...p.t].filter((t) => key.has(t)); if (!ks.length) continue; nv++; const x = at(p, -1), y = at(p, 1);
      for (const t of ks) { const l = key.get(t); n++; if (l.some((g) => p.g.has(g))) ok++; if (l.some((g) => x.has(g))) m1++; if (l.some((g) => y.has(g))) p1++; }
    }
    for (let i = 0; i + 4 <= ps.length; i++) {
      const q = ps.slice(i, i + 4).filter((p) => p.to.length); const cnt = (d) => { let a = 0, z = 0; for (const p of q) { const g = d ? at(p, d) : p.g; for (const t of p.t) if (key.has(t)) { z++; if (key.get(t).some((x) => g.has(x))) a++; } } return [a, z]; };
      const [a, z] = cnt(0); cCb.n++; if (z < 6 || a / z > 0.4) continue; let bd = 0, bv = 0; for (const d of [-3, -2, -1, 1, 2, 3]) { const [x] = cnt(d); if (x > bv) { bv = x; bd = d; } }
      if (bv / z >= a / z + 0.3) hit(cCb, `${k}:${ps[i].v}-${ps[i + 3].v}`, `今の対応 ${a}/${z}・${bd > 0 ? '+' : ''}${bd}節 ${bv}/${z}`);
    }
    allN += n; allOk += ok; cC.n++; const rate = n ? ok / n : null, sh = n ? Math.max(m1, p1) / n : null;
    const why = [none / ps.length >= 0.2 && '対応なし2割以上', n >= 5 && rate < 0.5 && '手がかりの一致5割未満', n >= 5 && sh >= rate && '1節ずらしても同じか、より合う', n < 5 && none < ps.length && '手がかりが5未満'].filter(Boolean).join('・');
    if (why) hit(cC, k, `${why}：口語訳${ps.length}節・対応なし${none}・一致${ok}/${n}・前後にずらすと${Math.max(m1, p1)}/${n}`);
    const [b, c] = k.split(' '); lxxChapters.push([b, c, ps.length, ps.length - none - other, other, none, (none / ps.length * 100).toFixed(1), nv, n, ok, n ? (rate * 100).toFixed(1) : '', n ? (sh * 100).toFixed(1) : '', why]);
  }
  lxxChapters.push(['計', '', '', '', '', '', '', '', allN, allOk, (allOk / allN * 100).toFixed(1), '', `手がかりの語 ${key.size}種`]);
  const lemmas = new Set(index.map((e) => e.lemma)); const lm = J(path.join(D, 'lemma-map.json')); for (const k of ['spelling', 'voice']) for (const [a, z] of Object.entries(lm[k])) { cD.n++; if (!lemmas.has(z)) hit(cD, `lemma-map ${k}`, `${a}→${z}`); }
  for (const [k, l] of Object.entries(J(path.join(D, 'sense-index.json')).senses)) for (const s of [].concat(l)) { cD.n++; if (!idx.has(String(s).startsWith('G') ? s : 'G' + s)) hit(cD, 'sense-index', `${k}→${s}`); }
}

/* ================================================================ 出力 */
const tsv = (rows) => rows.map((r) => r.join('\t')).join('\n') + '\n';
const groups = (c) => new Set(c.hits.map((h) => h[0])).size;
const files = {
  'summary.tsv': tsv([['ID', '領域', '検査', '分母', '単位', '該当'], ...checks.map((c) => [c.id, c.area, c.title, c.n, c.unit, c.hits.length])]),
  /* 語単位で多い検査は、全件ではなく箇所ごとの件数にまとめる */
  'findings.tsv': tsv([['ID', '箇所', '内容'], ...checks.flatMap((c) => c.hits.length <= 3000 ? c.hits.map((h) => [c.id, ...h]) : [[c.id, '（まとめ）', `該当 ${c.hits.length}・箇所 ${groups(c)}。全件は --show ${c.id} ${c.hits.length}`]])]),
  'lxx-books.tsv': tsv([['書', '章', '節', '番号の飛び', '語', '形態素あり', '見出し語の候補だけ', '未付与P', '未付与N', '形態素の付与率%', '見出し語の付与率%', '読書モード：語', '読書モード：strongあり', '読書モード：strong%'], ...lxxBooks]),
  'lxx-chapters.tsv': tsv([['書', '章', '口語訳の節', '同番号', '別番号', '対応なし', '対応なし%', '手がかりのある節', '手がかりの語', '一致した語', '一致%', '1節ずらした一致%', '弱い理由'], ...lxxChapters]),
};
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
if (arg('--show')) { const c = byId.get(arg('--show')); const n = Number(process.argv[process.argv.indexOf('--show') + 2]) || 20; console.log(`${c.id} ${c.title}：${c.hits.length}／${c.n}${c.unit}`); for (const h of c.hits.slice(0, n)) console.log('  ' + h.join('  ')); process.exit(0); }
process.stdout.write(files['summary.tsv']);
for (const l of allowNotes) console.log(l);
if (arg('--out')) { fs.mkdirSync(arg('--out'), { recursive: true }); for (const [f, s] of Object.entries(files)) fs.writeFileSync(path.join(arg('--out'), f), s); }
if (arg('--check')) { const bad = Object.entries(files).filter(([f, s]) => !exists(path.join(arg('--check'), f)) || raw(path.join(arg('--check'), f)) !== s).map(([f]) => f); console.log(bad.length ? 'FAIL：違うファイル ' + bad.join('・') : 'OK：4ファイルとも一致'); process.exit(bad.length ? 1 : 0); }
