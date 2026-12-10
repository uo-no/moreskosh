#!/usr/bin/env node
'use strict';
/*
 * participle-structure-regression.cjs — 分詞の構造軸化（キュー #640）の回帰
 *
 * 凍結仕様「分詞カテゴリ：構造軸と意味候補の分離」第5節の代表例・否定的確認を
 * 本番と同じ analyzer（public/core/syntax-analyzer.js）と形態デコーダで確かめる。
 *   - 構造3件：substantival／genitive_absolute／periphrastic（コプラ＋分詞）は構造ラベルが出る。
 *     periphrastic は #641 で決定3（競合抑止）を見直し、形の事実として述語候補と併存して出る。
 *   - 置換（replaced）3件は候補に立たない。
 *   - 意味候補10件は台帳の代表例で候補（0.60 以上）に出る。
 *   - 未解決4件は登録簿で certainty=unresolved。
 *   - 否定的確認：形容詞用法・述語的分詞・属格名詞を修飾する分詞・無冠詞の副詞的分詞に
 *     構造ラベルが出ない。冠詞付き不定詞の構造ラベルは従来どおり。
 *   - NT 全体の到達範囲（件数）を表示する（値は変わり得るので検査はしない）。
 *
 * 使い方: node scripts/participle-structure-regression.cjs [--counts]
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PUBLIC = path.join(__dirname, '..', 'public');
vm.runInThisContext(
  fs.readFileSync(path.join(PUBLIC, 'assets/js/morph-decoder.js'), 'utf8') +
  '\n;globalThis.decodeMorph = decodeMorph; globalThis.entryPosCode = entryPosCode;',
  { filename: 'morph-decoder.js' });
globalThis.cleanText = e => (e.word || e.normalized || e.text || '').replace(/[.,:;·⸀⸁⸂⸃⌈⌉]/g, '').trim();

const analyzerPath = path.join(PUBLIC, 'core', 'syntax-analyzer.js');
const mod = { exports: {} };
vm.runInThisContext(`(function(module,exports,require){${fs.readFileSync(analyzerPath, 'utf8')}\n})`,
  { filename: analyzerPath })(mod, mod.exports, require);
const { SyntaxAnalyzer, participleStructure, _participleStructureDetect, articularInfinitiveStructure } = mod.exports;
const registry = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'assets/data/syntax-registry.json'), 'utf8'));
const _warn = console.warn; console.warn = () => {};
const _log = console.log;
const sa = new SyntaxAnalyzer(registry);

function verse(ref) {
  const [book, cv] = ref.split(' ');
  const [ch, v] = cv.split(':');
  return JSON.parse(fs.readFileSync(path.join(PUBLIC, 'bible_data/nt', book, ch + '.json'), 'utf8'))
    .filter(t => t.ref.startsWith(`${book} ${ch}:${v}!`));
}
function at(ref, word) {
  const tokens = verse(ref);
  const i = tokens.findIndex(t => cleanText(t).normalize('NFC') === word.normalize('NFC'));
  if (i < 0) throw new Error(`token not found: ${ref} ${word}`);
  console.log = () => {};
  const out = sa.analyze({ target: tokens[i], tokens, targetIdx: i });
  console.log = _log;
  return { tokens, i, out, st: participleStructure(tokens, i), raw: _participleStructureDetect(tokens, i) };
}

let pass = 0, fail = 0;
function check(label, ok, detail = '') {
  if (ok) { pass++; console.log(`  PASS  ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? '  — ' + detail : ''}`); }
}
const ids = out => out.candidates.map(c => c.id);
const shown = out => out.candidates.filter(c => c.confidence >= 0.60 && c.status !== 'stub' && !c.display_exempt && c.label_ja).map(c => c.id);
const REPLACED = ['participle.substantival', 'participle.periphrastic', 'participle.genitive_absolute'];

console.log('── 登録簿');
{
  const cat = registry.categories.participle;
  const axis = (cat.structural_axes || []).find(a => a.id === 'construction');
  check('participle.structural_axes に construction（forms 3つ）', !!axis &&
    JSON.stringify(axis.forms) === JSON.stringify(['substantival', 'periphrastic', 'genitive_absolute']));
  const types = cat.subcategories.flatMap(s => s.types);
  check('分詞の型数 = 17', types.length === 17, String(types.length));
  for (const id of REPLACED) {
    const t = types.find(x => x.id === id);
    check(`${id}: status=replaced・replaced_by・audit_ref・audit_note_ja`,
      t && t.status === 'replaced' && t.replaced_by === `participle.structural_axes.construction.${id.split('.')[1]}` &&
      !!t.audit_ref && !!t.audit_note_ja);
  }
  const prov = types.filter(t => t.certainty === 'provisional');
  const unres = types.filter(t => t.certainty === 'unresolved');
  check('certainty=provisional が10件', prov.length === 10, String(prov.length));
  check('certainty=unresolved が4件（temporal/causal/means/redundant）', unres.map(t => t.id).sort().join() ===
    ['participle.adverbial_causal', 'participle.adverbial_means', 'participle.adverbial_temporal', 'participle.redundant'].join());
  check('unresolved 4件は status=active のまま', unres.every(t => t.status === 'active'));
  check('purpose_result の audit_disposition=split（分割はしない）',
    types.find(t => t.id === 'participle.adverbial_purpose_result')?.audit_disposition === 'split');
  check('genitive.absolute（属格カテゴリ側）は変更なし（active）',
    registry.categories.genitive.subcategories.flatMap(s => s.types).find(t => t.id === 'genitive.absolute')?.status === 'active');
}

console.log('── 構造3件（代表例）');
{
  const r = at('JHN 3:16', 'πιστεύων');
  check('JHN 3:16 ὁ πιστεύων: substantival の構造ラベル', r.st?.form === 'substantival' &&
    r.st.label_ja === '冠詞＋分詞（名詞句：ὁ＋分詞）' && r.st.label_en === 'Article + participle (noun phrase: ὁ + participle)' &&
    r.st.label_es === 'Artículo + participio (frase nominal: ὁ + participio)', JSON.stringify(r.st));
  check('JHN 3:16: analyze().structural に construction', r.out.structural?.[0]?.axis === 'construction');
  check('JHN 3:16: 候補一覧に実体用法が出ない', !ids(r.out).includes('participle.substantival'));
}
{
  const r = at('MAT 16:19', 'δεδεμένον');
  check('MAT 16:19 ἔσται δεδεμένον: 迂言の厳格条件には当たる（内部判定）', r.raw?.form === 'periphrastic');
  check('MAT 16:19: 述語候補と併存して構造ラベルが出る（決定3の見直し・#641）',
    r.st?.form === 'periphrastic' && !r.raw?.suppressed && ids(r.out).includes('participle.predicate'));
  check('MAT 16:19: 文言（コプラ前置・JA/EN/ES）',
    r.st?.label_ja === 'コプラ＋分詞（ἔσται＋分詞）' && r.st?.label_en === 'Copula + participle (ἔσται + participle)' &&
    r.st?.label_es === 'Cópula + participio (ἔσται + participio)', JSON.stringify(r.st));
  check('MAT 16:19: ラベルに迂言/periphrastic/perifrástico を含まない',
    !/迂言|periphrastic|perifrástico/i.test(`${r.st?.label_ja}${r.st?.label_en}${r.st?.label_es}`));
  check('MAT 16:19: 候補一覧に迂言が出ない', !ids(r.out).includes('participle.periphrastic'));
}
{
  const r = at('MAT 9:18', 'λαλοῦντος');
  check('MAT 9:18 αὐτοῦ λαλοῦντος: genitive_absolute の構造ラベル', r.st?.form === 'genitive_absolute' &&
    r.st.label_ja === '属格主語＋属格分詞（属格絶対：αὐτοῦ＋分詞）', JSON.stringify(r.st));
  check('MAT 9:18: 候補一覧に属格絶対分詞が出ない', !ids(r.out).includes('participle.genitive_absolute'));
}

console.log('── 意味候補10件（台帳の代表例で 0.60 以上の候補に出る）');
for (const [ref, word, id] of [
  ['JHN 4:11', 'ζῶν', 'participle.attributive'],
  ['MAT 3:15', 'πρέπον', 'participle.predicate'],
  ['MAT 2:8', 'Πορευθέντες', 'participle.adverbial_attendant'],
  ['LUK 19:6', 'χαίρων', 'participle.adverbial_manner'],
  ['GAL 6:9', 'ἐκλυόμενοι', 'participle.adverbial_conditional'],
  ['HEB 5:8', 'ὢν', 'participle.adverbial_concessive'],
  ['ACT 8:27', 'προσκυνήσων', 'participle.adverbial_purpose_result'],
  ['ROM 12:9', 'ἀποστυγοῦντες', 'participle.imperatival'],
  ['LUK 5:4', 'λαλῶν', 'participle.complementary'],
  ['ACT 7:12', 'ὄντα', 'participle.indirect_discourse'],
]) {
  const r = at(ref, word);
  check(`${ref} ${word}: ${id} が表示候補`, shown(r.out).includes(id), shown(r.out).join(', '));
  if (ref === 'MAT 3:15') check(`${ref} ${word}: 意味候補（暫定）と構造ラベル（形）が別欄で併存（#641）`, r.st?.form === 'periphrastic');
  else check(`${ref} ${word}: 構造ラベルと混ざらない（structural なし）`, r.st === null, JSON.stringify(r.st));
}

console.log('── 未解決4件（代表例）');
for (const [ref, word, id] of [
  ['MAT 2:7', 'καλέσας', 'participle.adverbial_temporal'],
  ['ROM 5:1', 'Δικαιωθέντες', 'participle.adverbial_causal'],
  ['ACT 16:16', 'μαντευομένη', 'participle.adverbial_means'],
  ['MAT 4:4', 'ἀποκριθεὶς', 'participle.redundant'],
]) {
  const r = at(ref, word);
  check(`${ref} ${word}: ${id} は analyzer の候補に残る（表示側で未解決表示に切り替える）`, ids(r.out).includes(id));
  check(`${ref} ${word}: 構造ラベルなし`, r.st === null);
}

console.log('── 否定的確認');
{
  check('JHN 4:11 τὸ ζῶν（形容詞用法）: substantival が出ない', at('JHN 4:11', 'ζῶν').st === null);
  {
    const r = at('MAT 3:15', 'πρέπον');
    check('MAT 3:15 πρέπον ἐστίν: 形ラベル（分詞前置）が出る・解釈名を含まない',
      r.st?.form === 'periphrastic' && r.st.label_ja === 'コプラ＋分詞（πρέπον＋ἐστὶν）' &&
      r.st.label_en === 'Copula + participle (πρέπον + ἐστὶν)' && r.st.label_es === 'Cópula + participio (πρέπον + ἐστὶν)', JSON.stringify(r.st));
    check('MAT 3:15: 述語候補（暫定）が併存', ids(r.out).includes('participle.predicate'));
  }
  check('MAT 2:7 καλέσας（無冠詞の副詞的分詞）: 構造ラベルが出ない', at('MAT 2:7', 'καλέσας').st === null);
  // #641 の否定的確認（確認箇所はコーパスから選定）
  for (const [ref, word, note] of [
    ['1CO 10:18', 'ἐσθίοντες', 'コプラが±2語を超えて遠い（εἰμί との距離6語）'],
    ['1CO 13:1', 'ἠχῶν', 'γέγονα＋分詞（γίνομαι は対象外）'],
    ['ACT 8:13', 'βαπτισθεὶς', 'アオリスト分詞＋ ἦν（時制の外れ）'],
    ['1CO 9:3', 'ἀνακρίνουσίν', '与格分詞＋ ἐστιν（格の外れ）'],
    ['1CO 1:2', 'οὔσῃ', 'コプラ自身の分詞形（ὤν）'],
  ]) {
    check(`${ref} ${word}: ${note} → コプラ＋分詞のラベルが出ない`, at(ref, word).st?.form !== 'periphrastic');
  }
  {
    const r = at('1CO 13:1', 'ἠχῶν');
    console.log('  記録  1CO 13:1 ἠχῶν: 構造=' + (r.st?.form ?? 'null') + ' / 述語候補=' + (ids(r.out).includes('participle.predicate') ? '立つ' : '立たない'));
  }
  // 属格名詞を修飾する分詞（コーパスから選定）
  for (const [ref, word, note] of [
    ['ACT 22:7', 'λεγούσης', 'ἤκουσα φωνῆς λεγούσης'],
    ['1PE 1:23', 'ζῶντος', 'λόγου ζῶντος θεοῦ'],
    ['JHN 4:14', 'ἁλλομένου', 'πηγὴ ὕδατος ἁλλομένου'],
    ['HEB 12:22', 'ζῶντος', 'πόλει θεοῦ ζῶντος'],
    ['EPH 2:2', 'ἐνεργοῦντος', 'τοῦ πνεύματος τοῦ νῦν ἐνεργοῦντος'],
    ['1CO 10:4', 'ἀκολουθούσης', 'ἐκ πνευματικῆς ἀκολουθούσης πέτρας'],
  ]) {
    check(`${ref} ${note}（属格修飾）: genitive_absolute が出ない`, at(ref, word).st === null);
  }
}

console.log('── 冠詞付き不定詞の回帰');
{
  const php = verse('PHP 1:21'); const pi = php.findIndex(t => cleanText(t) === 'ζῆν');
  check('PHP 1:21 τὸ ζῆν: 裸の形', articularInfinitiveStructure(php, pi)?.form === 'bare');
  const mt = verse('MAT 26:32'); const mi = mt.findIndex(t => cleanText(t) === 'ἐγερθῆναί');
  check('MAT 26:32 μετὰ τὸ ἐγερθῆναι: 前置詞形', articularInfinitiveStructure(mt, mi)?.form === 'prep');
  const m6 = verse('MAT 6:24'); const m6i = m6.findIndex(t => cleanText(t) === 'δουλεύειν');
  check('MAT 6:24 δουλεύειν（冠詞なし）: ラベルなし', m6i >= 0 && articularInfinitiveStructure(m6, m6i) === null);
}

if (process.argv.includes('--counts')) {
  console.log('── NT 全体の到達範囲（参考値）');
  const counts = {}; let ptc = 0;
  for (const book of fs.readdirSync(path.join(PUBLIC, 'bible_data/nt'))) {
    for (const f of fs.readdirSync(path.join(PUBLIC, 'bible_data/nt', book)).filter(f => /^\d+\.json$/.test(f))) {
      const toks = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'bible_data/nt', book, f), 'utf8'));
      const byVerse = new Map();
      for (const t of toks) { const k = t.ref.split('!')[0]; if (!byVerse.has(k)) byVerse.set(k, []); byVerse.get(k).push(t); }
      for (const vt of byVerse.values()) vt.forEach((t, i) => {
        if ((decodeMorph(t) || {}).mood !== 'participle') return;
        ptc++;
        const d = _participleStructureDetect(vt, i);
        if (d) { const k = d.form; counts[k] = (counts[k] || 0) + 1; }
      });
    }
  }
  console.log(`  分詞 ${ptc} 語:`, JSON.stringify(counts));
}

console.log(`\n最終結果: ${fail ? 'FAIL' : 'PASS'}  (PASS=${pass} FAIL=${fail})`);
console.warn = _warn;
process.exitCode = fail ? 1 : 0;
