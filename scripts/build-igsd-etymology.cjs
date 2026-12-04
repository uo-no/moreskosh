#!/usr/bin/env node
/*
 * build-igsd-etymology.cjs — Abbott-Smith の語源注記を転記したサイドカーを作る（キュー #521）
 *
 * 入力（読むだけ）:
 *   public/assets/data/abbott-smith.tsv          … 注記の転記元（Abbott-Smith）
 *   public/assets/data/lexicon/lexicon-lite.json  … 対象語の母集団（Strong 番号と見出し形）
 * 出力:
 *   public/assets/data/igsd/etymology.json
 *     { "<Strong>": { form, text, source: "Abbott-Smith" } }
 *     form = 照合した Abbott-Smith 側の見出し形、text = 注記の括弧書きをそのまま写したもの
 *
 * 対象（#519 の数え方）:
 *   lexicon-lite の各語を Strong 番号で abbott-smith.tsv の行に当て、
 *   (A) 「(< …)」の派生注記がある語
 *   (B) 「(< …)」がなく、外来語の出所を示す注記がある語
 *       B1: 出所を明言する注記（a Persian word / from the Semitic / of Oriental origin / prob. Egyptian など）
 *       B2: ラテン語の借用元を示す注記（Lat. census など。ギリシャ語形がそのラテン語の音写であるものだけ。LATIN_LOAN）
 *   対象外：「<」のない括弧、縮小形・後代形、ハイフン分け、由来不明の明記。
 *
 * 照合: Strong 番号に加えて語形でも照合する。番号の行が別の語のときは、
 *   同じ語形の行が他にあれば付け替え、なければ転記しない（DIFFERENT_LEXEME に列挙）。
 *
 * 書き換え・要約・補足はしない。注記の文字列は TSV のまま（空白も含め）写す。
 *
 * 使い方:
 *   node scripts/build-igsd-etymology.cjs          … 生成して内訳を表示
 *   node scripts/build-igsd-etymology.cjs --check  … 生成物が最新か確認（書き込まない）
 *   node scripts/build-igsd-etymology.cjs --report … 内訳の詳細（語名一覧）を表示
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TSV = path.join(ROOT, 'public/assets/data/abbott-smith.tsv');
const LEX = path.join(ROOT, 'public/assets/data/lexicon/lexicon-lite.json');
const OUT = path.join(ROOT, 'public/assets/data/igsd/etymology.json');

const args = process.argv.slice(2);
const CHECK = args.includes('--check');
const REPORT = args.includes('--report');

// 番号の行が別の語（同一語の態・綴り・中性名詞化・比較級・見出し内の形ではない）と判定したもの。
// 値は付け替え先の TSV 行番号（同じ語形の行）。null は付け替え先なし＝転記しない。
// 判定根拠は各行の本文冒頭（Abbott-Smith の見出し）を目視したもの。
const DIFFERENT_LEXEME = {
  G1081: '1081a', // γένημα ← 行は γέννημα。1081a が γένημα
  G3721: '3720',  // ὀρθρινός ← 行は ὄρθριος。3720 が ὀρθρινός
  G5332: '5333',  // φαρμακός ← 行は φαρμακεύς。5333 が φαρμακός（ただし「(<」なし）
  G1187: null,    // δεξιολάβος ← 行は δεξιοβόλος
  G1357: null,    // διόρθωσις ← 行は διόρθωμα
  G1384: null,    // δόκιμος ← 行は δοκίμιος
  G1426: null,    // δυσφημία ← 行は δυσφημέω
  G1701: null,    // ἐμπαιγμονή ← 行は ἐμπαιγμός
  G1760: null,    // διενθυμέομαι ← 行は ἐνθυμέομαι
  G1766: null,    // ἔνατος ← 行は ἐνκάθετος
  G1999: null,    // ἐπίστασις ← 行は ἐπισύστασις
  G2214: null,    // ἐκζήτησις ← 行は ζήτησις
  G2640: null,    // ὑπόλειμμα ← 行は κατάλειμμα
  G2825: null,    // κλινάριον ← 行は κλίνη
  G294: null,     // ἀμφιάζω ← 行は ἀμφιέννυμι
  G2946: null,    // κυλισμός ← 行は κύλισμα
  G30: null,      // ἄγγος ← 行は ἀγγεῖον
  G3626: null,    // οἰκουργός ← 行は οἰκουρός
  G3726: null,    // ἐνορκίζω ← 行は ὁρκίζω
  G4332: null,    // παρεδρεύω ← 行は προσεδρεύω
  G4510: null,    // ῥυπαρεύω ← 行は ῥυπόω
  G4844: null,    // συμπίνω ← 行は συμπόσιον
  G5169: null,    // τρῆμα ← 行は τρύπημα
  G5391: null,    // ταπεινόφρων ← 行は φιλόφρων
  G5392: null,    // κημόω ← 行は φιμόω
};

const LT = /\(\s*</;
const FOREIGN_EXPLICIT = /\b(?:an? (?:Persian|Ph(?:œ|oe)nician|Semitic|Egyptian|Oriental|Macedonian|Gallic) word|from the (?:Persian|Ph(?:œ|oe)nician|Semitic|Egyptian)\b|of (?:Semitic|Oriental|Egyptian|Persian) origin|^prob\. (?:Persian|Egyptian|Semitic)$)/;
const LATIN_SOURCE = /(?:^|; |of )Lat\. [A-Za-zæ]+/;

function nfc(s) { return s.normalize('NFC'); }
function strip(s) {
  return s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase()
    .replace(/[|_].*$/, '').replace(/\(.\)/g, '').replace(/[-‐\s]/g, '');
}

// B2：ラテン語の借用元を示す注記（「Lat. ＜ラテン語形＞」で、ギリシャ語形がそのラテン語の音写であるもの）。
// 語ごとに目視で判定した一覧。次は入れていない：
//   ・「(Lat.)」「(Latin)」だけで借用元の語形を示さない注記（Ἀκύλας・Κορνήλιος・σουδάριον など）
//   ・ラテン語の同義語・対訳を示すだけの注記（ἄνθρωπος「Lat. homo」、ἀρχηγός「Lat. auchor」、σπεῖρα「= Lat. spira」など）
const LATIN_LOAN = new Set([
  'G2760', 'G2778', 'G2835', 'G2892', 'G3003', 'G3012', 'G3032', 'G3066', 'G3111', 'G3200', 'G3526', 'G3582',
  'G3773', 'G3972', 'G4232', 'G4612', 'G4688', 'G4999', 'G5102', 'G5341', 'G5410', 'G5416', 'G5566',
]);

// 括弧書きを入れ子込みで取り出す
function parens(d) {
  const out = [];
  for (let i = 0; i < d.length; i++) {
    if (d[i] !== '(') continue;
    let dep = 0;
    for (let j = i; j < d.length; j++) {
      if (d[j] === '(') dep++;
      else if (d[j] === ')') { dep--; if (dep === 0) { out.push({ start: i, text: d.slice(i, j + 1) }); break; } }
    }
  }
  return out;
}
function derivationNote(d) {
  const m = LT.exec(d);
  if (!m) return null;
  return parens(d).find(p => p.start === m.index) || null;
}
function foreignNote(d, strong) {
  for (const p of parens(d)) {
    const inner = p.text.slice(1, -1).trim();
    if (/\(/.test(inner)) continue;
    if (FOREIGN_EXPLICIT.test(inner) && !/\bdimin\./.test(inner)) return { note: p, kind: 'B1' };
    if (LATIN_LOAN.has(strong) && LATIN_SOURCE.test(inner)) return { note: p, kind: 'B2' };
  }
  return null;
}

function main() {
  const lines = fs.readFileSync(TSV, 'utf8').split('\n').filter(Boolean);
  const head = lines.shift().split('\t');
  const iS = head.indexOf('strong'), iL = head.indexOf('lemma'), iD = head.indexOf('description_en');
  const rows = lines.map(l => { const c = l.split('\t'); return { strong: c[iS], lemma: c[iL], d: c[iD] || '' }; });
  const byStrong = new Map();
  for (const r of rows) { if (!byStrong.has(r.strong)) byStrong.set(r.strong, []); byStrong.get(r.strong).push(r); }

  const lex = JSON.parse(fs.readFileSync(LEX, 'utf8'));
  const entries = Object.values(lex).sort((a, b) => {
    const na = parseInt(a.strong.slice(1), 10) || 0, nb = parseInt(b.strong.slice(1), 10) || 0;
    return na - nb || a.strong.localeCompare(b.strong);
  });

  const out = {};
  const stat = { A: [], B1: [], B2: [], reassigned: [], dropped: [], variantForm: [] };
  for (const e of entries) {
    const rs = byStrong.get(e.strong.slice(1)) || [];
    if (!rs.length) continue;
    // #519 の数え方：Strong 番号で当たる行に注記があるか
    const hasA = rs.some(r => LT.test(r.d));
    let target = null;
    if (hasA) target = 'A';
    else if (rs.some(r => foreignNote(r.d, e.strong))) target = 'B';
    if (!target) continue;

    // 語形照合
    let row = null, how = 'form';
    if (Object.prototype.hasOwnProperty.call(DIFFERENT_LEXEME, e.strong)) {
      const to = DIFFERENT_LEXEME[e.strong];
      row = to ? (byStrong.get(to) || [])[0] || null : null;
      how = to ? 'reassigned' : 'dropped';
    } else {
      row = rs.find(r => strip(r.lemma) === strip(e.headword));
      if (!row) { row = rs[0]; how = 'variant'; }
    }
    let note = null, kind = null;
    if (row) {
      const a = derivationNote(row.d);
      if (a) { note = a; kind = 'A'; }
      else { const f = foreignNote(row.d, e.strong); if (f) { note = f.note; kind = f.kind; } }
    }
    const info = { strong: e.strong, headword: e.headword, row: row ? row.strong : null, rowLemma: row ? row.lemma : rs[0].lemma, target };
    if (!note) {
      let reason = how === 'reassigned' ? '付け替え先の行に対象の注記なし'
        : how === 'dropped' ? '番号の行が別の語で、同じ語形の行なし'
          : (row && LT.test(row.d)) ? 'TSV の「(<」の括弧が閉じておらず、注記の範囲が決まらない' : '照合した行に対象の注記なし';
      stat.dropped.push({ ...info, reason });
      continue;
    }
    if (how === 'reassigned') stat.reassigned.push(info);
    if (how === 'variant') stat.variantForm.push(info);
    stat[kind].push(info);
    out[e.strong] = { form: nfc(row.lemma.replace(/[|_].*$/, '')), text: note.text, source: 'Abbott-Smith' };
  }

  const json = JSON.stringify(out, null, 1) + '\n';
  const summary = {
    total: Object.keys(out).length,
    derivation_A: stat.A.length,
    foreign_B1: stat.B1.length,
    foreign_B2: stat.B2.length,
    reassigned: stat.reassigned.length,
    dropped: stat.dropped.length,
    variant_form_accepted: stat.variantForm.length,
  };
  console.log(JSON.stringify(summary));
  if (REPORT) {
    const fmt = x => `${x.strong} ${x.headword}${x.row ? ` → 行 ${x.row} ${x.rowLemma}` : ` （行 ${x.rowLemma}）`}${x.reason ? ` ：${x.reason}` : ''}`;
    console.log('\n[付け替え]'); stat.reassigned.forEach(x => console.log(fmt(x)));
    console.log('\n[転記しなかった]'); stat.dropped.forEach(x => console.log(fmt(x)));
    console.log('\n[外来語 B1]'); stat.B1.forEach(x => console.log(fmt(x), out[x.strong].text));
    console.log('\n[外来語 B2]'); stat.B2.forEach(x => console.log(fmt(x), out[x.strong].text));
    console.log('\n[語形の異なりを同一語として採用]'); stat.variantForm.forEach(x => console.log(fmt(x)));
  }
  if (CHECK) {
    const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (cur !== json) { console.error('etymology.json is stale'); process.exit(1); }
    console.log('etymology.json is up to date');
    return;
  }
  fs.writeFileSync(OUT, json);
}

main();
