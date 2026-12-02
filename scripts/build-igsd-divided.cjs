#!/usr/bin/env node
/**
 * build-igsd-divided.cjs — 判断が分かれる箇所の競合する候補（キュー #488）
 *
 * 出力（生成物。直接編集しない）：public/assets/data/igsd/divided.json
 *
 * 入力：
 *   - 下の LIST（キュー #488 の確定リスト 63 件。2026-12-02 の壁打ち決定と 2026-12-03 の本人の確認）
 *   - public/assets/data/igsd/lemmas/<Strong>.json の assignments（verseId → 語義）
 *   - public/bible_data/nt/（verseId → globalIdx・書・章・節）
 *
 * 対象トークン：各見出し語の assignments のうち、(1) LIST の語義に割り当てられ、(2) LIST の箇所（書 章:節）に含まれるもの。
 *   機械的に導出する（推測で足さない）。LIST の箇所に該当トークンが一つも無ければ停止する（割り当てを変えないため）。
 *
 * 競合の形（kind）：
 *   - 'reading'（読みテキスト型）：readings に候補の読み（LIST の「競合」を ／ で分けたもの。割り当て側の読みも含む。
 *     どれが割り当て側かは決めない）。言語別に持てる形（{ ja, en?, es?, sv? }）。本アクションで入れるのは ja のみ。
 *     axis：候補が何について分かれるか（LIST に「指す対象：」のように書かれたもののみ）。
 *   - 'sense'（語義参照型）：rivalSense に同じ見出し語の別語義の番号。
 *
 * 方針（L-0）：LIST の文言をそのまま載せる。割り当て（sense-map-gi・assignments）は変えない。
 * 決定的：同じ入力からは同じ出力（生成日時を含めない）。
 * 実行： node scripts/build-igsd-divided.cjs [--check]（--check は書き込まず、差分があれば終了コード 1）
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const OUT = path.join(PUB, 'assets/data/igsd/divided.json');
const CHECK = process.argv.includes('--check');

/* ───────── 確定リスト（キュー #488。文言は本文のまま） ─────────
   [Strong, 語義, 競合, 箇所]。競合は「／」区切りの読み、または { sense: 'N' }（語義参照型）、または { axis, readings } */
const LIST = [
  ['G1024', '3', '「少しの間」（時）／「少しだけ」（程度）', 'HEB 2:7, HEB 2:9'],
  ['G1253', '2', { sense: '1' }, 'ROM 14:1'],
  ['G1907', '3', '「保つ」／「差し出す」', 'PHP 2:16'],
  ['G1912', '2', '「言い過ぎる」／「重く負わせる」', '2CO 2:5'],
  ['G2244', '3', '「背丈」／「生の長さ（寿命）」／「成熟」', 'MAT 6:27, LUK 12:25, EPH 4:13'],
  ['G2932', '2', '「自分のものとする（妻を得る）」／「制する（体を）」', '1TH 4:4'],
  ['G3724', '2', '「定められた」／「宣言された」', 'ROM 1:4'],
  ['G4083', '2', '「寿命に加える（比喩）」／「背丈に加える（字義）」', 'MAT 6:27, LUK 12:25'],
  ['G4232', '2', { sense: '1' }, 'PHP 1:13'],
  ['G4270', '3', '「あらかじめ記される」／「あらかじめ定められる」', 'JUD 1:4'],
  ['G4747', '2', '「世の諸原理（幼稚な教え）」／「世の諸霊」', 'GAL 4:3, GAL 4:9, COL 2:8, COL 2:20'],
  ['G5021', '3', '「（神に）定められた」／「（自ら）身を置いた」', 'ACT 13:48'],
  ['G5287', '3', { sense: '2' }, 'HEB 11:1'],
  ['G569', '2', '「不誠実である」／「信じない」', 'ROM 3:3, 2TI 2:13'],
  ['G922', '3', '「重みを持つ（権威を示す）」／「負担となる」', '1TH 2:7'],
  ['G725', '1', '「（まだ得ていないものを）奪い取ること」／「（すでに持つものを）固守すること」', 'PHP 2:6'],
  ['G831', '1', '「権威を行使する」／「支配する（否定的な含み）」', '1TI 2:12'],
  ['G973', '1', '「力ずくで奪う者」／「熱心に攻め入る者」', 'MAT 11:12'],
  ['G4632', '4', { axis: '指す対象', readings: '「自分の体」／「妻」' }, '1TH 4:4'],
  ['G1911', '5', '「思い返して」／「身を投げ出して（泣き崩れる）」', 'MRK 14:72'],
  ['G105', '1', 'わし／はげたか', 'MAT 24:28, LUK 17:37'],
  ['G1303', '2', '遺言／契約', 'HEB 9:16, HEB 9:17'],
  ['G1383', '1', '試し／試された真正さ', 'JAS 1:3, 1PE 1:7'],
  ['G1690', '2', '憤り／深い感動', 'JHN 11:33, JHN 11:38'],
  ['G1764', '2', '来た／迫っている', '2TH 2:2'],
  ['G1787', '1', '内に／間に', 'LUK 17:21'],
  ['G1834', '2', '示す／解き明かす', 'JHN 1:18'],
  ['G1906', '1', '願い／誓約', '1PE 3:21'],
  ['G1967', '1', '日ごとの／必要な／翌日の', 'MAT 6:11, LUK 11:3'],
  ['G2245', '1', '小さな／大きな', 'JAS 3:5'],
  ['G2275', '1', '敗北／減少', 'ROM 11:12'],
  ['G2358', '1', '凱旋の行列に加える／勝ち誇らせる', '2CO 2:14, COL 2:15'],
  ['G2435', '2', '贖いの蓋／宥めの供え物・手段', 'ROM 3:25'],
  ['G2607', '1', '断罪された／責められるべき', 'GAL 2:11'],
  ['G2734', '1', '鏡に映して見る／鏡として映す', '2CO 3:18'],
  ['G2742', '1', '熱風／暑さ', 'LUK 12:55'],
  ['G2774', '2', '要点／総括', 'HEB 8:1'],
  ['G2922', '1', '裁判（事件）／法廷', '1CO 6:2, 1CO 6:4'],
  ['G3050', '1', '霊的な／理にかなった', 'ROM 12:1, 1PE 2:2'],
  ['G3134', '1', 'マラナ・タ／マラン・アタ（語の区切り）', '1CO 16:22'],
  ['G3314', '1', '南に向かって／正午に', 'ACT 8:26'],
  ['G3781', '1', '金銭の負債／罪責', 'MAT 6:12'],
  ['G3838', '1', '完全に／全然', 'HEB 7:25, LUK 13:11'],
  ['G3843', '1', 'まったく〜ない／必ずしも〜ない', 'ROM 3:9'],
  ['G3878', '2', '聞き流す／小耳にはさむ', 'MRK 5:36'],
  ['G4101', '1', '純粋な／固有名詞的', 'MRK 14:3, JHN 12:3'],
  ['G4175', '1', '国籍／本国', 'PHP 3:20'],
  ['G4269', '1', '親／先祖', '1TI 5:4'],
  ['G4388', '2', '公に示した／前もって定めた', 'ROM 3:25'],
  ['G4416', '2', '時間的な先行／優先・主権', 'COL 1:15, COL 1:18'],
  ['G4435', '1', '念入りに／こぶしで', 'MRK 7:3'],
  ['G454', '1', '怒り／愚かさ', 'LUK 6:11'],
  ['G4793', '2', '解き明かす／組み合わせる', '1CO 2:13'],
  ['G4822', '3', '教えた／促した', 'ACT 19:33'],
  ['G4879', '2', '身分の低い人々と交わる／卑しいことに順応する', 'ROM 12:16'],
  ['G5011', '1', '低い人々（男性）／低いこと（中性）', 'ROM 12:16'],
  ['G5515', '1', '青白い／黄緑', 'REV 6:8'],
  ['G573', '1', '健やかな／澄んだ', 'MAT 6:22, LUK 11:34'],
  ['G609', '2', '切り取る（割礼の延長）／去勢', 'GAL 5:12'],
  ['G726', '1', '激しく奪う（否定的）／力をもって進む（肯定的）', 'MAT 11:12'],
  ['G971', '1', '中動の読み／受動の読み', 'MAT 11:12, LUK 16:16'],
  ['G3521', '2', '自発的な断食／やむをえない欠食', '2CO 6:5, 2CO 11:27'],
  ['G5206', '1', '養子縁組／子としての身分', 'ROM 8:15, ROM 8:23, ROM 9:4, GAL 4:5, EPH 1:5'],
];
const EXPECT_ENTRIES = 63;

const stop = (m) => { console.error('STOP: ' + m); process.exit(2); };
const readPub = (p) => JSON.parse(fs.readFileSync(path.join(PUB, p), 'utf8'));
const splitReadings = (s) => s.split('／').map((x) => x.trim()).filter(Boolean);

if (LIST.length !== EXPECT_ENTRIES) stop(`LIST が ${LIST.length} 件（期待 ${EXPECT_ENTRIES}）`);
const seen = new Set();
for (const [st, sid] of LIST) { const k = st + ':' + sid; if (seen.has(k)) stop('LIST に重複：' + k); seen.add(k); }

/* verseId → トークンの位置 */
const books = readPub('books.json').NT;
const bookOrder = new Map(books.map((b, i) => [b.key, i]));
const tokByVid = new Map();
for (const b of books) {
  for (let c = 1; c <= b.chapters; c++) {
    for (const t of readPub(`bible_data/nt/${b.key}/${c}.json`)) {
      tokByVid.set(t.verseId, { gi: Number(t.globalIdx), book: t.book, ch: Number(t.chapter), v: Number(t.verse), strong: t.strong, text: t.text });
    }
  }
}
const senseMapGi = readPub('assets/data/igsd/sense-map-gi.json');

const entries = [];
const tokens = {};
let total = 0;
for (const [strong, sense, rival, refsStr] of LIST) {
  const data = readPub(`assets/data/igsd/lemmas/${strong}.json`);
  if (data.strong !== strong) stop(`${strong} の語義ファイルの strong が ${data.strong}`);
  const s = data.senses.find((x) => String(x.id) === sense);
  if (!s) stop(`${strong} に語義 ${sense} が無い`);
  const refs = refsStr.split(',').map((x) => x.trim());
  for (const r of refs) if (!/^[1-3]?[A-Z]{2,3} \d+:\d+$/.test(r) || !bookOrder.has(r.split(' ')[0])) stop(`箇所の形が不正：${strong} ${r}`);
  const e = { strong, lemma: data.lemma, sense, label: s.label, refs };
  if (typeof rival === 'string') { e.kind = 'reading'; e.readings = splitReadings(rival).map((ja) => ({ ja })); }
  else if (rival.sense) {
    if (rival.sense === sense || !data.senses.some((x) => String(x.id) === rival.sense)) stop(`${strong} の競合語義 ${rival.sense} が不正`);
    e.kind = 'sense'; e.rivalSense = rival.sense;
  } else { e.kind = 'reading'; e.axis = rival.axis; e.readings = splitReadings(rival.readings).map((ja) => ({ ja })); }
  if (e.kind === 'reading' && e.readings.length < 2) stop(`${strong} の候補が2つ未満`);

  /* 対象トークン：assignments のうち、この語義に割り当てられ、箇所に含まれるもの */
  const refSet = new Set(refs);
  const vids = [];
  const perRef = new Map(refs.map((r) => [r, 0]));
  for (const [vid, sid] of Object.entries(data.assignments || {})) {
    const t = tokByVid.get(vid);
    if (!t) stop(`${strong} の assignments の ${vid} が本文に無い`);
    const ref = `${t.book} ${t.ch}:${t.v}`;
    if (!refSet.has(ref)) continue;
    if (String(sid) !== sense) { console.error(`注意：${strong} ${ref} の ${vid} は語義 ${sid} に割り当て（LIST は語義 ${sense}）。対象にしない`); continue; }
    if (senseMapGi[String(t.gi)] !== `${strong}:${sense}`) stop(`${strong} ${vid}（gi ${t.gi}）の sense-map-gi が ${senseMapGi[String(t.gi)]}（期待 ${strong}:${sense}）`);
    vids.push(vid);
    perRef.set(ref, perRef.get(ref) + 1);
  }
  for (const [r, n] of perRef) if (!n) stop(`${strong} 語義 ${sense} の箇所 ${r} に割り当てられたトークンが無い`);
  vids.sort((a, b) => tokByVid.get(a).gi - tokByVid.get(b).gi);
  e.tokens = vids;
  entries.push(e);
  for (const vid of vids) {
    const t = tokByVid.get(vid);
    if (tokens[vid]) stop(`同じトークン ${vid} が2つの項目にある`);
    tokens[vid] = { gi: t.gi, ref: `${t.book} ${t.ch}:${t.v}`, strong, sense, entry: entries.length - 1 };
    total++;
  }
}

/* tokens：verseId → { gi, ref, strong, sense, entry（entries の添字） }。冊子は globalIdx で引くので、gi → verseId の索引も持つ */
const byGi = {};
for (const vid of Object.keys(tokens).sort((a, b) => tokens[a].gi - tokens[b].gi)) byGi[String(tokens[vid].gi)] = vid;
const sortedTokens = {};
for (const vid of Object.values(byGi)) sortedTokens[vid] = tokens[vid];

const out = {
  _meta: {
    description: '判断が分かれる箇所の競合する候補（キュー #488）。生成物：scripts/build-igsd-divided.cjs。直接編集しない。',
    kinds: {
      reading: '読みテキスト型：readings は候補の読み（割り当て側の読みも含む。どれが割り当て側かは決めない）。言語別のキー（ja・en・es・sv）を持てる。axis は候補が分かれる観点（あれば）',
      sense: '語義参照型：rivalSense は同じ見出し語の競合する語義の番号',
    },
    entries: entries.length,
    tokens: total,
  },
  entries,
  tokens: sortedTokens,
  byGi,
};
const json = JSON.stringify(out, null, 1) + '\n';
const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : null;
const changed = cur !== json;
if (!CHECK && changed) fs.writeFileSync(OUT, json);
console.log(JSON.stringify({ entries: entries.length, reading: entries.filter((e) => e.kind === 'reading').length, sense: entries.filter((e) => e.kind === 'sense').length, tokens: total, changed, check: CHECK }));
if (CHECK && changed) process.exit(1);
