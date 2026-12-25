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
vm.runInContext(/function _entryForLemma[\s\S]*?\n}/.exec(read('public/app/loaders/data-loaders.js'))[0] + src.slice(from, to), ctx);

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
    if (!o.split && fs.existsSync(path.join(ROOT, asDir + n + '.json'))) bad.push(`${n} abbott-smith`);
    if (o.split && JSON.stringify(Object.keys(JSON.parse(read(asDir + n + '.json')))) !== '["byLemma"]') bad.push(`${n} abbott-smith`);
  } else {
    if (tsv.get(o.use)[1].split('|')[0] !== o.headword) bad.push(`${n} 付け替え先の見出し`);
    const { byLemma, ...own } = JSON.parse(read(asDir + n + '.json'));
    if (JSON.stringify(own) !== JSON.stringify(rows[o.use]) || !!byLemma !== !!o.split) bad.push(`${n} abbott-smith`);
  }
}
check(`別の語の行を持つ ${Object.keys(other).length} 番号に別の語の語義・説明が無い`, !bad.length, bad.slice(0, 8).join(' / '));
check('δυσφημία（G1426）は δυσφημέω の語義を出さず、短いグロスになる', ctx._enSenseText('grc:G1426') === lite['grc:G1426'].gloss && ctx._esSenseText('grc:G1426') === null);
check('γένημα（G1081）は γέννημα の語義を出さない（1081a の行に従う）', String(senses.en['1081']) === String(senses.en['1081a']) && ctx._enSenseText('grc:G1081') === lite['grc:G1081'].gloss);
const fragment = /^(depon|Rec|pf|Ion|seq|opp|freq|etc|WH|mg|neg|neut|pl|comp|dimin)$|\b(freq|Att|Hom|Gk)$/;
const left = Object.entries(senses.en).filter(([, v]) => v.some((s) => fragment.test(s)));
check('英語の語義に略号だけの断片が無い', !left.length, left.slice(0, 8).map(([k, v]) => `${k} ${v}`).join(' / '));
check('つなぎの語自体が意味の見出しは残る（καί・ἔνθεν）', String(senses.en['2532']) === 'and' && String(senses.en['1759a']) === 'hence');

/* 見出し語・入れ替わり・1つの番号を2語で使う項目（キュー #837） */
const bare = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]|\(.*?\)/g, '').toLowerCase().replace(/ς/g, 'σ').trim();
const nt = new Map();
const NT = 'public/bible_data/nt/';
require('../public/app/state/nt-corrections.js');   /* 見出し語の訂正（#844）を重ねて比べる */
for (const b of fs.readdirSync(path.join(ROOT, NT))) {
  for (const f of fs.readdirSync(path.join(ROOT, NT, b))) {
    for (const t of NtCorrections.apply(JSON.parse(read(`${NT}${b}/${f}`)))) {
      if (!nt.has(t.lemmaId)) nt.set(t.lemmaId, new Set());
      nt.get(t.lemmaId).add(t.lemma);
    }
  }
}
const heads = Object.values(lite).filter((e) => ![...(nt.get(e.lemmaId) || [])].some((l) => bare(l) === bare(e.headword)));
check('lexicon-lite の見出し語が、原文でその番号を使う語になっている', !heads.length, heads.slice(0, 8).map((e) => `${e.lemmaId} ${e.headword}`).join(' / '));
check('ἐκτός（G1622）と ἕκτος（G1623）の説明が入れ替わっていない', lite['grc:G1622'].gloss_ja === '外側に' && lite['grc:G1623'].gloss_ja === '六番目の' && lite['grc:G1623'].abbottSmith.startsWith('【語義】六番目の') && String(senses.en['1623']) === 'the sixth' && !senses.en['1622']);
check('Εὕα（G2096）の説明が人名エバになっている', lite['grc:G2096'].abbottSmith.startsWith('【人物】エバ') && JSON.parse(read(asDir + '2096.json')).description.startsWith('【人物】エバ'));
const loaders = read('public/app/loaders/data-loaders.js');
const pickFn = vm.runInNewContext(`(${/function _entryForLemma[\s\S]*?\n}/.exec(loaders)[0]})`);
for (const [n, own, base, head] of [['689', 'Ἀράμ', 'Ἀδμίν', '【人物】アラム'], ['1081', 'γέννημα', 'γένημα', '【語義】人または動物の子孫'], ['1904', 'ἐπεισέρχομαι', 'ἐπέρχομαι', '【語義】〔何かの上に〕来る']]) {
  const e = lite[`grc:G${n}`], d = JSON.parse(read(asDir + n + '.json'));
  check(`G${n} は ${own} にだけ自分の説明が出る`, pickFn(e, own).abbottSmith.startsWith(head) && pickFn(d, own).description.startsWith(head)
    && !(pickFn(e, base).abbottSmith || '').startsWith(head) && !(pickFn(d, base).description || '').startsWith(head));
}
const lexCtx = { module: { exports: {} } };
const { readingLexiconData } = vm.runInNewContext(read('public/assets/data/reading-lexicon-data.js') + ';module.exports', lexCtx);
const { ReadingLexicon } = vm.runInNewContext(read('public/core/reading-lexicon.js') + ';module.exports', { module: { exports: {} } });
const rl = new ReadingLexicon(readingLexiconData);
const label = (n, lemma, text) => rl.getDisplayLabel('grc:G' + n, { lemma, text });
check('1つの番号を2語で使う項目の見出しが語ごとに分かれる', label('1081', 'γέννημα') === '子孫' && label('1081', 'γένημα') === '産物・実' && label('1176', 'δεκαοκτώ') === '十八' && label('1176', 'δέκα') === '十'
  && label('2878', 'κορβανᾶς', 'Κορβᾶν') === 'コルバン' && label('2878', 'κορβανᾶς', 'κορβανᾶν') !== 'コルバン');
const shown = (n, lemma) => rl.lookup('grc:G' + n, { lemma }).glosses.join('・');
check('短い意味の並びにも、同じ番号の別の語の訳が混じらない', shown('689', 'Ἀδμίν') === 'アデミン' && shown('689', 'Ἀράμ') === 'アラム' && shown('1176', 'δεκαοκτώ') === '十八' && !shown('1081', 'γέννημα').includes('産物') && !shown('1081', 'γένημα').includes('子孫') && !shown('1904', 'ἐπέρχομαι').includes('臨む'));

/* 本人が確定した日本語の値（キュー #844）。前の値に戻っていないか */
{
  const want = { 'ἐπειδή': '〜なので', 'βέλτιον': 'いっそう良く', 'ἐγκάθετος': '回し者', 'θύϊνος': 'テュイア材の', 'νυμφών': '婚礼の間', 'Πτολεμαΐς': 'プトレマイス' };
  const at = { 'LUK 7:1!1': '〜したとき', 'ACT 4:28!9': '予定する' };
  const seen = [], off = [];
  const dir = 'public/bible_data/nt/';
  for (const b of fs.readdirSync(path.join(ROOT, dir))) for (const f of fs.readdirSync(path.join(ROOT, dir + b)))
    for (const t of JSON.parse(read(dir + b + '/' + f))) {
      const v = at[t.ref] || want[t.lemma];
      if (!v) continue;
      seen.push(t.ref);
      if (t.japanese !== v) off.push(`${t.ref} ${t.japanese}`);
    }
  check('確定した日本語の値18か所（#844）', seen.length === 18 && !off.length, `${seen.length} ${off.join(' / ')}`);
}

/* 異読欄の文の訳が、本文の日本語欄から作ったラベルと同じか（キュー #848。bible_data を直した後の作り直し忘れを見つける） */
{
  const load = (n) => JSON.parse(read(`public/assets/data/apparatus${n}.json`)).entries;
  const lem = load('-lem-ja'), rdg = load('-rdg-ja'), auto = load('-ja-auto'), p2 = load('-ja-phase2');
  const jaAt = new Map(), stale = [];
  const dir = 'public/bible_data/nt/';
  for (const b of fs.readdirSync(path.join(ROOT, dir))) for (const f of fs.readdirSync(path.join(ROOT, dir + b)))
    for (const t of JSON.parse(read(dir + b + '/' + f))) jaAt.set(t.ref, (t.japanese || '').trim());
  let seen = 0;
  for (const e of load('')) {
    const now = [...new Set((e.tokenRefs || []).map((r) => jaAt.get(r)).filter(Boolean))].join('・');
    if (now && lem[e.id] !== now) stale.push(`lem ${e.id}`);
    if (auto[e.id] && now && e.readings.some((r) => r.isOmission)) { seen++; if (!auto[e.id].ja.includes(`${now}（`)) stale.push(`auto ${e.id}`); }
    if (p2[e.id]) for (const [i, label] of Object.entries(rdg[e.id] || {})) { seen++; if (!p2[e.id].ja.includes(`${label}（${e.readings[i].text}）`)) stale.push(`phase2 ${e.id}`); }
  }
  check('異読欄の文の訳が、今の本文の日本語欄と同じ（#848）', seen > 2000 && !stale.length, `${seen} ${stale.slice(0, 8).join(' / ')}`);
}
check('ἀντιβάλλω（G474）の短い意味と説明にハングルが無い（#848）', lite['grc:G474'].gloss_ja === '交わす' && !/[가-힣]/.test(JSON.stringify(lite['grc:G474']) + read('public/assets/data/abbott-smith/474.json') + rl.lookup('grc:G474').glosses.join()));

/* 同じ番号に行の無い別の語・短い英語・見出し語の取り違え（キュー #844） */
const en = (n, lemma) => ctx._enSenseText('grc:G' + n, lemma), short = (n, lemma) => ctx._enShortGloss('grc:G' + n, lemma);
check('δεκαοκτώ は eighteen・十八、δέκα は ten・十のまま', en('1176', 'δεκαοκτώ') === 'eighteen' && short('1176', 'δεκαοκτώ') === 'eighteen' && en('1176', 'δέκα') === 'ten' && en('1176') === 'ten' && pickFn(lite['grc:G1176'], 'δεκαοκτώ').abbottSmith.startsWith('【語義】十八。') && pickFn(lite['grc:G1176'], 'δέκα').abbottSmith.startsWith('【語義】十。')
  && pickFn(JSON.parse(read(asDir + '1176.json')), 'δεκαοκτώ').descriptionEn.startsWith('eighteen'));
check('Ἀράμ に Ἀδμίν の of Admin が出ない', en('689', 'Ἀράμ') === 'Ram' && short('689', 'Ἀράμ') === 'Ram' && en('689', 'Ἀδμίν') === 'of Admin');
check('G4275（ACT 4:28）は προορίζω、G5233（1TH 4:6）は ὑπερβαίνω の見出しと説明', lite['grc:G4275'].headword === 'προορίζω' && lite['grc:G4275'].abbottSmith === lite['grc:G4309'].abbottSmith && String(senses.en['4275']) === String(senses.en['4309'])
  && lite['grc:G5233'].headword === 'ὑπερβαίνω' && lite['grc:G5233'].gloss_ja.startsWith('踏み越える') && String(senses.en['5233']) === 'to step over,transgress');
const HANGUL = /[\uac00-\ud7a3]/;
check('新約の本文データと G5250 の短い意味にハングルが無い', !HANGUL.test(rl.lookup('grc:G5250').glosses.join()) && !HANGUL.test(read('public/assets/data/reading-ln-final-data.js'))
  && !fs.readdirSync(path.join(ROOT, NT)).some((b) => fs.readdirSync(path.join(ROOT, NT, b)).some((f) => HANGUL.test(read(`${NT}${b}/${f}`)))));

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
  const find = vm.runInContext(`${/^function _igsdNorm.*$/m.exec(st)[0]}\n${/^function _abbottEntry.*$/m.exec(st)[0]}\n_abbottEntry`, sctx);
  check('検索ツールも δεκαοκτώ（#844）を語ごとに引く', find('1176', 'δεκαοκτώ').description.startsWith('【語義】十八') && find('1176', 'δέκα').lemma === 'δέκα' && find('4275', 'προορίζω').lemma === 'προορίζω' && find('5233', 'ὑπερβαίνω').lemma === 'ὑπερβαίνω');
  check('検索ツールも #837 の番号を語ごとに引く', find('689', 'Ἀράμ').lemma === 'Ἀράμ' && !find('689', 'Ἀδμίν') && find('1081', 'γέννημα').lemma === 'γέννημα' && find('1081', 'γένημα').lemma === 'γένημα'
    && find('1904', 'ἐπεισέρχομαι').lemma === 'ἐπεισέρχομαι' && !find('1904', 'ἐπέρχομαι') && find('1622', 'ἐκτός').lemma === 'ἐκτός' && find('1623', 'ἕκτος').lemma === 'ἕκτος' && !find('4347', 'προσκολλάομαι'));
  check('検索ツールも重複する番号で同じ行を使う', !diff.length, diff.join(' '));
})().catch((e) => check('検索ツールの読み込み', false, e.message)).then(() => {
console.log(fail ? `FAIL ${fail}` : 'ALL PASS');
process.exit(fail ? 1 : 0);
});
