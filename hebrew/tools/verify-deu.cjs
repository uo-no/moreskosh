#!/usr/bin/env node
'use strict';
// 赤版・申命記：変換結果の検査（キュー #684 段階1）
//
//   node hebrew/tools/verify-deu.cjs [--macula <WLC/lowfat>]
//
// --macula を付けると、素材との一字一句の照合（トークンごとの本文・節の本文の復元）も行う。
const fs = require('fs');
const path = require('path');
const { CHAPTERS, loadMacula } = require('./lib.cjs');

const args = process.argv.slice(2);
const i = args.indexOf('--macula');
const maculaDir = i >= 0 ? args[i + 1] : null;
const DIR = path.join(__dirname, '..', 'data', 'DEU');

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); };

// 1. 34章そろい、JSON として読めること
const chapters = [];
let parseErr = [];
for (let c = 1; c <= CHAPTERS; c++) {
  const p = path.join(DIR, `${c}.json`);
  try { chapters.push(JSON.parse(fs.readFileSync(p, 'utf8'))); } catch (e) { parseErr.push(`${c}.json: ${e.message}`); chapters.push([]); }
}
const extra = fs.readdirSync(DIR).filter((f) => !/^([1-9]|[12]\d|3[0-4])\.json$/.test(f) && f !== 'verse-map.json');
check('章ファイル34件が JSON として読める', parseErr.length === 0 && extra.length === 0, parseErr.concat(extra.map((f) => '想定外のファイル ' + f)));
const vm = JSON.parse(fs.readFileSync(path.join(DIR, 'verse-map.json'), 'utf8')).hebrewToJa;

const all = chapters.flat();
check('トークン総数', all.length === 23175, `${all.length}（実測 23,175）`);
const ids = new Set(all.map((t) => t.tokenId));
check('tokenId が重複しない', ids.size === all.length, `${ids.size} 種`);
check('tokenId が MACULA の xml:id の形（o＋書2桁＋章3桁＋節3桁＋語3桁＋形態素1桁、吸収された冠詞は末尾に ה）',
  all.every((t) => /^o05\d{10}ה?$/.test(t.tokenId)), all.filter((t) => !/^o05\d{10}ה?$/.test(t.tokenId)).slice(0, 5));
check('wordId＝tokenId の先頭12字', all.every((t) => t.wordId === t.tokenId.slice(0, 12)), '');
check('章・節・ref が tokenId と一致', all.every((t) => {
  const c = +t.tokenId.slice(3, 6), v = +t.tokenId.slice(6, 9), w = +t.tokenId.slice(9, 12);
  return t.chapter === String(c) && t.verse === String(v) && t.ref === `DEU ${c}:${v}!${w}`;
}), '');
check('日本語訳の節番号が verse-map と一致', all.every((t) => vm[`${t.chapter}:${t.verse}`] === `${t.chapterJa}:${t.verseJa}`), '');
const verses = new Set(all.map((t) => `${t.chapter}:${t.verse}`));
check('節数', verses.size === 959 && Object.keys(vm).length === 959, `${verses.size}（verse-map ${Object.keys(vm).length}）`);
check('並びが tokenId 順（＝本文の語順）', chapters.every((ch) => ch.every((t, k) => k === 0 || ch[k - 1].tokenId < t.tokenId)), '');
check('strong が H＋MACULA の strongnumberx（または空）', all.every((t) => t.strong === '' || /^H\d{4}[a-z]?$/.test(t.strong)),
  [...new Set(all.map((t) => t.strong).filter((s) => s && !/^H\d{4}[a-z]?$/.test(s)))].slice(0, 5));
check('japanese 欄が全件空', all.every((t) => t.japanese === ''), '');

// 2. 収録しないフィールドが無いこと（キー名と生の文字列の両方で探す）
const FORBIDDEN = ['sdbh', 'lexdomain', 'coredomain', 'contextualdomain', 'sensenumber', 'greek', 'greekstrong', 'mandarin', 'frame', 'subjref', 'participantref', 'transliteration', 'unicode'];
const keys = new Set(); for (const t of all) Object.keys(t).forEach((k) => keys.add(k));
const hitKeys = [...keys].filter((k) => FORBIDDEN.some((f) => k.toLowerCase().includes(f)));
const hitRaw = [];
for (const f of fs.readdirSync(DIR)) {
  const raw = fs.readFileSync(path.join(DIR, f), 'utf8').toLowerCase();
  for (const w of FORBIDDEN) if (raw.includes(`"${w}"`)) hitRaw.push(`${f}: "${w}"`);
}
check('意味領域・sensenumber・LXX 対応のフィールドが無い', hitKeys.length === 0 && hitRaw.length === 0, { keys: [...keys], hitKeys, hitRaw });

// 3. 残渣検査（全トークン・全文字列欄）
const residue = [];
const BAD = [/[<>]/, /="/, /\\/, /&(?:[a-z]+|#\d+);?/i, /\*\*/, /�/, /[\u0000-\u0008\u000B-\u001F\u007F]/, /xml:/i, /\b(?:id|ref|lemma|morph)=/];
for (const t of all) {
  for (const [k, v] of Object.entries(t)) {
    if (typeof v !== 'string') continue;
    for (const re of BAD) if (re.test(v)) residue.push(`${t.tokenId} ${k}=${JSON.stringify(v)}`);
    if (v !== v.trim() && k !== 'after') residue.push(`${t.tokenId} ${k} 前後に空白`);
  }
  // 本文はヘブライ文字ブロック（U+0591–U+05F4）だけ
  if (!/^[֑-״]*$/.test(t.text)) residue.push(`${t.tokenId} text にヘブライ文字以外: ${JSON.stringify(t.text)}`);
  if (!/^(| |־|׃|׃ס|׃פ|׀|ס|פ)$/.test(t.after)) residue.push(`${t.tokenId} after が想定外: ${JSON.stringify(t.after)}`);
  if (t.elided !== (t.text === '')) residue.push(`${t.tokenId} elided と text が合わない`);
}
check('残渣（マークアップ断片・属性文字列・バックスラッシュ・実体参照・「**」・置換文字・制御文字）が無い', residue.length === 0, residue.slice(0, 20));

// 4. 結合文字の順序（NFC にすると変わる語の数。変換では正規化していないので、素材の順序のまま）
const nfcChanged = all.filter((t) => t.text !== t.text.normalize('NFC'));
check('参考：NFC 正規化で並びが変わる text の数（正規化していないことの確認。素材と一字一句同じなら 0 でなくてよい）', true, nfcChanged.length);

// 5. 素材との照合
if (maculaDir) {
  const src = loadMacula(maculaDir);
  let tokDiff = [], verseDiff = [];
  src.forEach((ch, ci) => {
    const out = chapters[ci];
    if (out.length !== ch.ws.length) tokDiff.push(`${ci + 1}章 件数 ${out.length}≠${ch.ws.length}`);
    ch.ws.forEach((w, k) => {
      const t = out[k];
      if (!t || t.tokenId !== w['xml:id'] || t.text !== w['#text'] || t.after !== (w.after || '') || t.lemma !== w.lemma || t.morph !== w.morph)
        tokDiff.push(w['xml:id']);
    });
    const byVerse = {};
    for (const t of out) byVerse[`DEU ${t.chapter}:${t.verse}`] = (byVerse[`DEU ${t.chapter}:${t.verse}`] || '') + t.text + t.after;
    for (const [v, txt] of Object.entries(ch.verseText)) if ((byVerse[v] || '').trim() !== txt) verseDiff.push(v);
  });
  check('素材と一字一句一致（tokenId・text・after・lemma・morph、バイト比較）', tokDiff.length === 0, tokDiff.slice(0, 10));
  check('節の本文の復元（text＋after を語順に連結＝MACULA の <p> の本文）', verseDiff.length === 0, verseDiff.slice(0, 10));
}

let fail = 0;
for (const r of results) {
  if (!r.ok) fail++;
  const d = typeof r.detail === 'string' || typeof r.detail === 'number' ? r.detail : (Array.isArray(r.detail) && r.detail.length === 0 ? '' : JSON.stringify(r.detail));
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${d !== '' ? '  — ' + d : ''}`);
}
console.log(fail ? `FAIL ${fail} 件` : 'ALL PASS');
process.exit(fail ? 1 : 0);
