'use strict';
/* 枝番付き・複合番号の語に、元の番号の別の語の語義が出ないこと（キュー #813）。実行: node tests/verify-sense-key.cjs */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read('public/assets/data/lexicon/' + p));
const lite = json('lexicon-lite.json');
const senses = { en: json('gloss-en-senses.json'), es: json('gloss-es-senses.json'), sv: json('gloss-sv-senses.json') };

let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !detail ? '' : ' — ' + detail}`); };

/* リーダーの関数を実データで動かす */
const src = read('public/app/ui/reading-support.js');
const from = src.indexOf('function _enShortGloss');
const to = src.indexOf('/* UI 言語に応じた辞書の短いグロス');
const ctx = { _lexiconData: lite, _peekLiteData: null, _enSensesData: senses.en, _esSensesData: senses.es, _svSensesData: senses.sv };
vm.createContext(ctx);
vm.runInContext(src.slice(from, to), ctx);

const odd = Object.keys(lite).filter((id) => !/^grc:G\d+$/.test(id));
const wrong = [];
for (const id of odd) {
  const key = id.slice(5);
  if (ctx._enSenseText(id) !== (senses.en[key] ? senses.en[key].slice(0, 3).join(', ') : lite[id].gloss)) wrong.push(id + ' en');
  for (const [name, table] of [['_esSenseText', senses.es], ['_esShortGloss', senses.es], ['_svSenseText', senses.sv], ['_svShortGloss', senses.sv]]) {
    if (!table[key] && ctx[name](id) !== null) wrong.push(`${id} ${name}`);
  }
}
check(`枝番・複合番号の ${odd.length} 語に元の番号の語義が出ない`, odd.length > 0 && !wrong.length, wrong.slice(0, 8).join(' / '));
check('同じ番号の行が自分の見出しの枝番語（G4319a προσαιτέω）は語義が残る', ctx._enSenseText('grc:G4319a') === 'to ask besides' && ctx._esSenseText('grc:G4319a') === 'pedir además');
check('番号だけの語は従来どおり引ける（G987）', ctx._esSenseText('grc:G987') === senses.es['987'].join(', '));

/* 検索ツールの Strong キー */
const st = read('public/app/search/search-tool.js');
const m = st.match(/^function _strongKey\(strong\).*$/m);
const strongKey = m ? vm.runInNewContext(`(${m[0]})`) : null;
const cases = [['G987', '987'], ['G987a', '987a'], ['575+782', '575+782'], ['G0026', '26'], ['grc:G127a', '127a'], ['', ''], ['2036|2046', '']];
check('検索ツールは枝番・複合番号を残して引く', !!strongKey && cases.every(([i, o]) => strongKey(i) === o));

check('英語の語義に「esp」だけの断片が無い', !Object.values(senses.en).some((v) => v.some((s) => /^(but )?esp\b/i.test(s))));
check('βλασφημέω（G987）の英語の語義', JSON.stringify(senses.en['987']) === JSON.stringify(['to blaspheme', 'speak blasphemously']), JSON.stringify(senses.en['987']));

/* 番号の行が別の語（キュー #825）。枝番の無い番号でも、別の語の語義・説明を出さない。 */
const other = json('dict-other-word.json').entries;
const tsv = new Map(read('public/assets/data/abbott-smith.tsv').split(/\r?\n/).slice(1).map((l) => l.split('\t')).map((c) => [c[0], c]));
const asDir = 'public/assets/data/abbott-smith/';
const { parseLikeLoadDict } = require('../scripts/build-abbott-smith-entries.cjs');
const rows = parseLikeLoadDict(read('public/assets/data/abbott-smith.tsv'));
const bad = [];
for (const [n, o] of Object.entries(other)) {
  const e = lite[`grc:G${n}`];
  if (!e || e.headword !== o.headword) bad.push(`${n} 見出し`);
  if (!o.use) {
    if (senses.en[n] || senses.es[n]) bad.push(`${n} 語義`);
    if (e && (e.gloss_ja || e.abbottSmith)) bad.push(`${n} lexicon-lite`);
    if (fs.existsSync(path.join(ROOT, asDir + n + '.json'))) bad.push(`${n} abbott-smith`);
  } else {
    if (tsv.get(o.use)[1].split('|')[0] !== o.headword) bad.push(`${n} 付け替え先の見出し`);
    if (read(asDir + n + '.json') !== JSON.stringify(rows[o.use]) + '\n') bad.push(`${n} abbott-smith`);
  }
}
check(`別の語の行を持つ ${Object.keys(other).length} 番号に別の語の語義・説明が無い`, !bad.length, bad.slice(0, 8).join(' / '));
check('δυσφημία（G1426）は δυσφημέω の語義を出さず、短いグロスになる', ctx._enSenseText('grc:G1426') === lite['grc:G1426'].gloss && ctx._esSenseText('grc:G1426') === null);
check('γένημα（G1081）は γέννημα の語義を出さない（1081a の行に従う）', String(senses.en['1081']) === String(senses.en['1081a']) && ctx._enSenseText('grc:G1081') === lite['grc:G1081'].gloss);
const fragment = /^(depon|Rec|pf|Ion|seq|opp|freq|etc|WH|mg|neg|neut|pl|comp|dimin)$|\b(freq|Att|Hom|Gk)$/;
const left = Object.entries(senses.en).filter(([, v]) => v.some((s) => fragment.test(s)));
check('英語の語義に略号だけの断片が無い', !left.length, left.slice(0, 8).map(([k, v]) => `${k} ${v}`).join(' / '));
check('つなぎの語自体が意味の見出しは残る（καί・ἔνθεν）', String(senses.en['2532']) === 'and' && String(senses.en['1759a']) === 'hence');

/* 番号が重複する12組（キュー #824）。使わない行の説明・参照だけの行が出ないこと。 */
const { duplicates } = json('dict-other-word.json');
const all = read('public/assets/data/abbott-smith.tsv').split(/\r?\n/).slice(1).map((l) => l.split('\t')).filter((c) => c[0]);
const count = new Map();
for (const c of all) count.set(c[0], (count.get(c[0]) || 0) + 1);
const dupNow = [...count].filter(([, n]) => n > 1).map(([n]) => n).sort();
check(`TSV の番号の重複 ${dupNow.length} 組がすべて一覧にある`, dupNow.length === 12 && String(dupNow) === String(Object.keys(duplicates).sort()), String(dupNow));
const wrongRow = [];
const plain = (s) => s.normalize('NFC').replace(/[|_(].*$/, '');
for (const [n, d] of Object.entries(duplicates)) {
  const row = all.find((c) => c[0] === n && c[1].normalize('NFC') === d.row);
  const e = lite[`grc:G${n}`];
  if (JSON.parse(read(asDir + n + '.json')).description !== row[4].trim()) wrongRow.push(`${n} abbott-smith`);
  if (e && e.abbottSmith !== row[4].trim()) wrongRow.push(`${n} lexicon-lite`);
  if (e && plain(e.headword) !== plain(d.row)) wrongRow.push(`${n} 見出し`);
}
check('重複する番号は、原文の語の行の説明になっている', !wrongRow.length, wrongRow.join(' / '));
check('ἕως（G2193）にゼータの語義が出ない', String(senses.en['2193']) === 'till,until' && !/zeta/i.test(String(senses.es['2193'])) && lite['grc:G2193'].gloss_ja === '〜まで、〜する間');
check('εὖ（G2095）・ἐπαρχεία（G1885）は自分の語義', lite['grc:G2095'].gloss_ja === 'うまく、よく' && lite['grc:G1885'].gloss_ja === '長官の管轄区域、属州');

/* 検索ツールの読み込み（TSV を自分で読む）も同じ行を選ぶ */
(async () => {
  const at = st.indexOf('let _abbottDict = null;');
  const end = st.indexOf('// result-query-label クリックでモーダル表示');
  const file = (u) => read('public/' + u.replace('../', ''));
  const sctx = { console, window: {}, fetch: async (u) => ({ ok: true, text: async () => file(u), json: async () => JSON.parse(file(u)) }) };
  vm.createContext(sctx);
  await vm.runInContext(st.slice(at, end) + '\n_loadAbbott().then(() => { this.dict = _abbottDict; });', sctx);
  const diff = Object.keys(duplicates).filter((n) => !sctx.dict[n] || sctx.dict[n].lemma.normalize('NFC') !== duplicates[n].row);
  check('検索ツールも重複する番号で同じ行を使う', !diff.length, diff.join(' '));
})().catch((e) => check('検索ツールの読み込み', false, e.message)).then(() => {
console.log(fail ? `FAIL ${fail}` : 'ALL PASS');
process.exit(fail ? 1 : 0);
});
