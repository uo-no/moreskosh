/**
 * build-abbott-smith-entries.cjs — Abbott-Smith を語ごとの小さな JSON に分ける（キュー #577）
 *
 * 源: public/assets/data/abbott-smith.tsv（一次データ。このスクリプトは読むだけで変更しない）
 * 出力: public/assets/data/abbott-smith/{Strong}.json  … リーダーが語を開いたときに1語分だけ取得する
 *   { "description": 日本語説明（5列目）, "descriptionEn": 英語原文（3列目、先頭の番号・† を除く）,
 *     "descriptionEs": 6列目, "descriptionSv": 7列目 }
 *
 * 中身はリーダーの旧 loadDict()（TSV 全体を読んで1つの辞書にする処理）と同じ規則で作る：
 *   - 行の1列目（trim）が空なら飛ばす。同じキーが2行あれば lib/abbott-rows.cjs が決めた行だけを使う（#824）
 *   - 結合キー行（例 2036|2046|3004|4483）は、自前の行を持たない単体 Strong からも引けるよう、各単体のファイルを作る
 *   - 見出し行（strong）は消費者がいないので作らない
 *   - 番号の行が別の語のもの（lexicon/dict-other-word.json、#825）は、同じ見出し語の行があればその内容を使い、
 *     無ければファイルもキーも作らない
 *   - split の番号（#837）は、行の見出しの語も原文にあるので、その語の説明を byLemma（見出し語 → 説明）に入れる
 *   - words の語（#844）は TSV に行が無い。一覧に説明があれば、同じく byLemma に入れる
 * ファイル名に使えないキー（数字＋英小文字の接尾辞以外）は作らない（旧辞書でも消費側の Strong 数字では引かれない）。
 * あわせて keys.json（作ったキーの一覧）を出す。リーダーは一覧に無い語を取得しない
 * （配信の _redirects は無いファイルにも index.html を 200 で返すため、無い語を取りに行くと HTML を落としてしまう）。
 *
 * 実行: node scripts/build-abbott-smith-entries.cjs           … 出力を作り直す（余分な古いファイルは消す）
 *       node scripts/build-abbott-smith-entries.cjs --check   … 出力が TSV と一致するかだけ確かめる（不一致なら exit 1）
 * TSV を直したら、このスクリプトを実行して出力も一緒にコミットすること。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TSV = path.join(ROOT, 'public', 'assets', 'data', 'abbott-smith.tsv');
const OUT = path.join(ROOT, 'public', 'assets', 'data', 'abbott-smith');
const { abbottLines } = require('./lib/abbott-rows.cjs');
const KEY = /^[0-9]+[a-z]?$/;
const OTHER = path.join(ROOT, 'public', 'assets', 'data', 'lexicon', 'dict-other-word.json');

/* 旧 data-loaders.js の loadDict() の解析を写したもの（照合の基準）。違いは、番号が重複する行の選び方だけ（#824） */
function parseLikeLoadDict(text) {
    const parsed = {};
    abbottLines(text).forEach(row => {
        const cols = row.split('\t');
        const strong = String(cols[0]).trim();
        if (strong) parsed[strong] = {
            description: cols[4]?.trim() || '',
            descriptionEn: (cols[2]?.trim() || '').replace(/^\d+\s+/, '').replace(/^†\s*/, ''),
            descriptionEs: cols[5]?.trim() || '',
            descriptionSv: cols[6]?.trim() || '',
        };
    });
    Object.keys(parsed).forEach(k => {
        if (k.indexOf('|') < 0) return;
        k.split('|').forEach(part => {
            const p = part.trim();
            if (p && !Object.prototype.hasOwnProperty.call(parsed, p)) parsed[p] = parsed[k];
        });
    });
    return parsed;
}

function expected() {
    const dict = parseLikeLoadDict(fs.readFileSync(TSV, 'utf8'));
    const { entries: other, words } = JSON.parse(fs.readFileSync(OTHER, 'utf8'));
    const source = { ...dict };
    for (const [k, o] of Object.entries(other)) {
        if (o.use) dict[k] = source[o.use];
        else delete dict[k];
        if (o.split) dict[k] = { ...dict[k], byLemma: { [o.row]: source[k] } };
    }
    for (const [k, own] of Object.entries(words)) for (const [w, o] of Object.entries(own)) {
        if (!o.description) continue;
        dict[k] = { ...dict[k], byLemma: { ...(dict[k] || {}).byLemma, [w]: { description: o.description, descriptionEn: o.descriptionEn || '' } } };
    }
    const files = new Map();
    for (const [k, v] of Object.entries(dict)) {
        if (!KEY.test(k)) continue;
        files.set(k + '.json', JSON.stringify(v) + '\n');
    }
    const keys = [...files.keys()].map(f => f.slice(0, -5)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || (a < b ? -1 : a > b ? 1 : 0));
    files.set('keys.json', JSON.stringify(keys) + '\n');
    return { dict, files };
}

function main() {
    const check = process.argv.includes('--check');
    const { dict, files } = expected();
    const present = fs.existsSync(OUT) ? fs.readdirSync(OUT).filter(f => f.endsWith('.json')) : [];
    const skipped = Object.keys(dict).filter(k => !KEY.test(k));
    if (check) {
        const bad = [];
        for (const [f, body] of files) {
            const p = path.join(OUT, f);
            if (!fs.existsSync(p)) bad.push('missing ' + f);
            else if (fs.readFileSync(p, 'utf8') !== body) bad.push('differs ' + f);
        }
        for (const f of present) if (!files.has(f)) bad.push('extra ' + f);
        if (bad.length) {
            console.error(`FAIL abbott-smith entries: ${bad.length} 件が TSV と不一致（例: ${bad.slice(0, 5).join(', ')}）。node scripts/build-abbott-smith-entries.cjs で作り直す`);
            process.exit(1);
        }
        console.log(`PASS abbott-smith entries: ${files.size} files match the TSV（作らないキー: ${skipped.join(' ') || 'なし'}）`);
        return;
    }
    fs.mkdirSync(OUT, { recursive: true });
    let written = 0, removed = 0;
    for (const [f, body] of files) {
        const p = path.join(OUT, f);
        if (!fs.existsSync(p) || fs.readFileSync(p, 'utf8') !== body) { fs.writeFileSync(p, body); written++; }
    }
    for (const f of present) if (!files.has(f)) { fs.unlinkSync(path.join(OUT, f)); removed++; }
    console.log(`abbott-smith entries: ${files.size} files（書き込み ${written}、削除 ${removed}）。作らないキー: ${skipped.join(' ') || 'なし'}`);
}

if (require.main === module) main();
module.exports = { parseLikeLoadDict, expected, KEY };
