/**
 * build-gloss-en-senses.cjs — 英語UIの語義行（最大3件）用データ生成
 *
 * 源: public/assets/data/abbott-smith.tsv（枝番の語の照合に lexicon/lexicon-lite.json も読む）の description_en（Abbott-Smith 原文・
 * パブリックドメイン）。各エントリ冒頭の語義群を機械抽出し、
 * public/assets/data/lexicon/gloss-en-senses.json を生成する。
 *   { "2822": ["called", "invited"], ... }  ← キーは Strong 数字
 *
 * 抽出方針（監査可能性のため保守的）:
 *   - 頻度・見出し形・語源括弧・LXX 括弧注を除去し、最初の語義群だけを取る
 *   - 語義は英語のみ・短いものだけを検証して残す。検証を通らないエントリは
 *     出力に含めない（実行時は lexicon-lite の gloss へフォールバック）
 *   - 番号の行が別の語のもの（lexicon/dict-other-word.json、#825）は、同じ見出し語の行があればそれを使い、
 *     無ければ出さない
 *   - 同じ番号の別の語（dict-other-word.json の words、#844）は、「番号:見出し語」のキーにその語の短い英語を置く
 *   - 同じ番号の行が2つあるときは、lib/abbott-rows.cjs が決めた行だけを使う（#824）
 *   - 文法略号・出典略号・つなぎの語だけが残った断片は除く（#825）
 * 再生成: node scripts/build-gloss-en-senses.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const { abbottLines } = require('./lib/abbott-rows.cjs');
const TSV = path.join(ROOT, 'public', 'assets', 'data', 'abbott-smith.tsv');
const OUT = path.join(ROOT, 'public', 'assets', 'data', 'lexicon', 'gloss-en-senses.json');

const GREEK = /[Ͱ-Ͽἀ-῿]/;
const QUALIFIER_PREFIX = [
    /^in (an? )?(active|passive|middle|transitive|intransitive|figurative|literal|proper|collective) sense,?\s*/i,
    /^as (a )?subst\.?,?\s*/i,
    /^(fig\.|metaph\.|lit\.|prop\.|absol\.|abs\.)\s*/i,
];
const STOP_SENSE = new Set(['sense', 'subst', 'fig', 'metaph', 'lit', 'prop', 'absol', 'abs',
    'intrans', 'trans', 'reflex', 'pass', 'act', 'mid', 'c', 'cf', 'viz', 'al', 'a', 'the', 'to', 'of']);
/* 語義の中にこの語が混ざっていたら、その語義は採用しない（文法略号・ラテン語グロス等） */
const STOP_WORD = new Set(['lat', 'heb', 'aram', 'syr', 'vulg', 'lxx', 'voc', 'dat', 'acc', 'gen',
    'nom', 'indecl', 'aor', 'pres', 'fut', 'perf', 'impv', 'subj', 'ptc', 'dep', 'adj', 'adv',
    'prep', 'conj', 'pron', 'art', 'num', 'ord', 'cl', 'oratio', 'sermo', 'vox', 'verbum', 'homo']);

function stripParens(s, open, close) {
    let prev;
    do { prev = s; s = s.replace(new RegExp('\\' + open + '[^\\' + open + '\\' + close + ']*\\' + close, 'g'), ' '); } while (s !== prev);
    return s;
}

function pickSenses(seg, stop = /\.\s/) {
    let s = seg.split(stop)[0].trim().replace(/\.$/, '');
    for (const re of QUALIFIER_PREFIX) s = s.replace(re, '');
    const senses = [];
    for (let part of s.split(',')) {
        part = part.trim().replace(/^(and|or)\s+/i, '');
        if (!part) continue;
        if (GREEK.test(part)) continue;
        if (/\d/.test(part)) continue;
        if (!/^[A-Za-z][A-Za-z '\-]*$/.test(part)) continue;
        if (part.length < 2 || part.length > 40) continue;
        if (/\bNT\b/.test(part)) continue;
        if (/^as\s/i.test(part)) continue;                   // as medical term 等の用法注記
        if (/^without\b/i.test(part) || /\bin use\b/i.test(part)) continue;
        if (STOP_SENSE.has(part.toLowerCase())) continue;
        if (/^[a-z]+ly$/.test(part)) continue;               // generically 等の修飾語
        const words = part.toLowerCase().split(/[\s'\-]+/).map(w => w.replace(/[^a-z]/g, ''));
        if (words.some(w => STOP_WORD.has(w))) continue;
        if (/^[A-Z]{3,}$/.test(part)) part = part[0] + part.slice(1).toLowerCase();  // JESUS → Jesus
        senses.push(part);
        if (senses.length >= 3) break;
    }
    return senses;
}

/* 語義ではない断片（#825）。抽出後に落とすだけで、残りの語義の分け方・文言は変えない。 */
const FRAGMENT_WHOLE = new Set(('depon rec pf ion seq opp freq etc wh mg txt ev att comp compar neg neut fem rel relat poss prob pl dau iii lk '
    + 'contr vernac indef indecl interj correl correlat enclit conjc superl impers dimin causal trag trans').split(' '));
/* 略号で切れた用法注記（also freq・in Att・hence metaph 等）と、方角などの略字で切れた句（a city on the E） */
const FRAGMENT_TAIL = /\b(?:freq|metaph|seq|opp|subscr|al|pl|neut|mid|Att|Hom|Gk|MGr|FlJ|OT|Arist|trag|colloq|vernac|in act|always c|usually c|companion of St|form of|variant for|perh|the sing)$|\b(?:[A-Z]|SW)$/;
/* つなぎの語は、その語自体が意味である見出しだけ残す（καί・ὡσπερεί・καθό・ἔνθεν・ἐντεῦθεν） */
const CONNECTIVE = { and: ['2532'], or: [], also: [], hence: ['1759a', '1782'], as: ['2526', '5619'] };

function isFragment(sense, strong) {
    const low = sense.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(CONNECTIVE, low)) return !CONNECTIVE[low].includes(strong);
    return FRAGMENT_WHOLE.has(low) || FRAGMENT_TAIL.test(sense);
}

function cleanSenses(senses, strong) {
    const kept = (senses || []).map((x) => x.replace(/^v(?=to )/, '')).filter((x) => !isFragment(x, strong));
    return kept.length ? kept : null;
}

/* 番号が重複していた行（#824）のうち、語義の前に文法の説明が続くもの。この語句の後ろから読む（語義は原文のまま） */
const SENSE_FROM = { 2193: 'As conjunction;', 3158: 'indecl.', 4130: 'other tense forms;' };

function extractSenses(descEn, strong) {
    if (!descEn) return null;
    let s = ' ' + descEn.trim();
    s = s.replace(/^\s*\d+\s+/, ' ');            // 頻度
    s = s.replace(/^\s*†\s*/, ' ');
    s = stripParens(s, '[', ']');                // LXX・出典注
    s = stripParens(s, '(', ')');                // 語源・参照
    s = s.replace(/\s+/g, ' ').trim();
    if (SENSE_FROM[strong]) {
        const at = s.indexOf(SENSE_FROM[strong]);
        if (at < 0) throw new Error(`G${strong}：「${SENSE_FROM[strong]}」が説明に無い`);
        s = s.slice(at + SENSE_FROM[strong].length);
    }
    // 先頭の見出し形トークン（ギリシャ語・語尾形）を落とす。
    // ギリシャ語と英語が混ざったトークンは、ギリシャ語部分だけ落として残りを使う。
    const toks = s.split(',');
    let i = 0;
    while (i < toks.length) {
        const t = toks[i].trim();
        if (t === '' || /^-\S*$/.test(t)) { i++; continue; }
        if (GREEK.test(t)) {
            const rest = t.split(/\s+/).filter(w => !GREEK.test(w)).join(' ').trim();
            if (rest && !/^-\S*$/.test(rest)) { toks[i] = ' ' + rest; }
            else { i++; continue; }
        }
        break;
    }
    s = toks.slice(i).join(',');
    // 最初の語義群まで（; の手前）。: の手前が1件だけなら、: の後も拾う（ἄνθρωπος 型）
    let head = s.split(';')[0];
    let seg = head.split(':')[0];
    let senses = pickSenses(seg);
    if (senses.length === 1 && senses[0].length <= 12 && head.includes(':')) {
        const tail = head.split(':').slice(1).join(':').split(/\.\s/)[0];
        senses = senses.concat(pickSenses(tail)).slice(0, 3);
    }
    /* 「esp. …」（特に…）の「esp.」を文の切れ目と読むと「esp」だけが語義に残る（#813）。
       残った esp は落とし、それで空になる語だけ「esp.」を切れ目にせず読み直す。ほかの語の分け方は変えない。 */
    const isEsp = (x) => /^(but )?esp(\.|\b)/i.test(x);
    let kept = senses.filter((x) => !isEsp(x));
    if (!kept.length && senses.length) kept = pickSenses(seg, /(?<!\besp)\.\s/).filter((x) => !isEsp(x));
    return kept.length ? kept : null;
}

const lines = abbottLines(fs.readFileSync(TSV, 'utf8'));
const header = lines[0].split('\t');
const enIdx = header.indexOf('description_en');
const { entries: OTHER, words: WORDS } = JSON.parse(fs.readFileSync(path.join(path.dirname(OUT), 'dict-other-word.json'), 'utf8'));
const rowOf = new Map(lines.slice(1).map((l) => l.split('\t')).map((c) => [(c[0] || '').trim(), c]));
const out = {};
let total = 0, withMulti = 0, withOne = 0;
for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const cols = line.split('\t');
    const strong = (cols[0] || '').trim();
    if (!strong) continue;
    total++;
    const other = OTHER[strong];
    const source = other ? rowOf.get(other.use) : cols;
    const senses = source ? cleanSenses(extractSenses(source[enIdx] || '', strong), strong) : null;
    if (senses) {
        out[strong] = senses;
        if (senses.length >= 2) withMulti++; else withOne++;
    }
}
/* 枝番付きの語（lexicon-lite の grc:G4319a など）は、キーを枝番まで含めて引く（#813）。同じ番号の行の見出しが
   その語自身である場合だけ、枝番キーにも同じ語義を置く。見出しが違う行（別の語）の語義は置かない。 */
const lemmaOf = new Map(lines.slice(1).map((l) => l.split('\t')).map((c) => [(c[0] || '').trim(), (c[1] || '').trim().normalize('NFC')]));
const lite = JSON.parse(fs.readFileSync(path.join(path.dirname(OUT), 'lexicon-lite.json'), 'utf8'));
for (const [id, e] of Object.entries(lite)) {
    const m = /^grc:G(\d+)([a-z])$/.exec(id);
    if (!m || lemmaOf.get(m[1]) !== String(e.headword).normalize('NFC')) continue;
  /* 番号だけの語が別の語（#825）でも、行そのものは枝番の語のものなので行から取る */
  const own = cleanSenses(extractSenses(rowOf.get(m[1])[enIdx] || ''), m[1]);
  if (own) out[m[1] + m[2]] = own;
}
for (const [n, own] of Object.entries(WORDS)) for (const [w, o] of Object.entries(own)) out[`${n}:${w}`] = [o.gloss];
fs.writeFileSync(OUT, JSON.stringify(out));
console.log(`entries: ${total}`);
console.log(`extracted: ${Object.keys(out).length} (${(Object.keys(out).length / total * 100).toFixed(1)}%) — >=2 senses: ${withMulti}, 1 sense: ${withOne}, fallback: ${total - Object.keys(out).length}`);
console.log(`wrote ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
// 監査サンプル
for (const g of ['2822', '1401', '26', '2316', '4102', '3056', '2424', '1223', '444', '5207']) {
    console.log(`G${g}:`, JSON.stringify(out[g] || null));
}
