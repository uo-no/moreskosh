#!/usr/bin/env node
'use strict';
/*
 * 印刷版と節の全文を照合し終えた節の一覧 collated.tsv（キュー #862）。verify.cjs がこの一覧と生成物を比べる。どこまで終わったかの記録も兼ねる。
 *   node scripts/lxx-swete/collated.cjs            … 書ごとの進みを出す
 *   node scripts/lxx-swete/collated.cjs --rehash GEN 38:4 [節…] … 本文を直した節のハッシュを今の本文に改める（印刷版で確かめた後だけ使う）
 * 足すのは collate.cjs の done。1行＝節（生成物の番号）・頁（巻.頁）・本文のハッシュ・照合したキュー・残り（直していないと分かっている違い）。
 * ハッシュは語形・句読点・括弧だけから作る。見出し語・形態を直しても変わらない。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { BOOKS } = require('./lib.cjs');
const FILE = path.join(__dirname, 'collated.tsv');
const DATA = path.join(__dirname, '../../public/assets/data/lxx-swete');
const HEAD = ['節', '頁', 'ハッシュ', 'キュー', '残り'];

const verseText = (v) => v.w.map((w) => (w[5] || '') + w[0] + w[1]).join(' ');
const hash = (text) => crypto.createHash('sha256').update(text.normalize('NFC')).digest('hex').slice(0, 12);
const order = new Map(BOOKS.map((b, i) => [b.code, i]));
const parse = (at) => { const m = /^(\w+) (\w+):(\d+)([a-z]?)$/.exec(at); return m && order.has(m[1]) ? m : null; };
const cmp = (x, y) => { const a = parse(x.at), b = parse(y.at); return order.get(a[1]) - order.get(b[1]) || (parseInt(a[2], 10) || 0) - (parseInt(b[2], 10) || 0) || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0) || a[3] - b[3] || (a[4] < b[4] ? -1 : a[4] > b[4] ? 1 : 0); };

function read(file = FILE) {
  const [head, ...rows] = fs.readFileSync(file, 'utf8').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
  if (head.join() !== HEAD.join()) throw new Error('collated.tsv: 見出しの行が違う');
  return rows.map(([at, page, h, queue, left]) => ({ at, page, hash: h, queue, left: left || '' }));
}
const write = (rows, file = FILE) => fs.writeFileSync(file, [HEAD, ...[...rows].sort(cmp).map((r) => [r.at, r.page, r.hash, r.queue, r.left])].map((r) => r.join('\t')).join('\n') + '\n');

/* 一覧の誤りを文の並びで返す。get(at) は生成物の節（無ければ undefined） */
function check(rows, get) {
  const errs = []; let prev = null;
  for (const r of rows) {
    if (!parse(r.at)) { errs.push('照合の一覧：節の書き方 ' + r.at); continue; }
    if (prev && cmp(prev, r) >= 0) errs.push('照合の一覧：順が違うか、同じ節が2つある ' + r.at); prev = r;
    if (!/^[123]\.\d+(-\d+)?$/.test(r.page) || !/^#\d+(,#\d+)*$/.test(r.queue)) errs.push('照合の一覧：頁かキューの書き方 ' + r.at);
    const v = get(r.at);
    if (!v) errs.push('照合の一覧：節が無い ' + r.at);
    else if (v.base) errs.push('照合の一覧：Swete の本文でない節 ' + r.at);
    else if (hash(verseText(v)) !== r.hash) errs.push(`照合の一覧：照合した本文から変わっている ${r.at}：${verseText(v).slice(0, 80)}`);
  }
  return errs;
}

function loader() {
  const cache = new Map();
  return (at) => {
    const m = parse(at); if (!m) return undefined; const k = m[1] + '/' + m[2];
    if (!cache.has(k)) { const p = path.join(DATA, k + '.json'); cache.set(k, fs.existsSync(p) ? new Map(JSON.parse(fs.readFileSync(p, 'utf8')).verses.map((v) => [v.v, v])) : new Map()); }
    return cache.get(k).get(m[3] + m[4]);
  };
}

module.exports = { read, write, check, loader, verseText, hash, parse, cmp, DATA, FILE };

if (require.main === module) {
  const rows = read(); const i = process.argv.indexOf('--rehash');
  if (i >= 0) {
    const get = loader(); const want = process.argv.slice(i + 1).join(' ').match(/\w+ \w+:\w+/g) || [];
    for (const at of want) { const r = rows.find((x) => x.at === at); const v = get(at); if (!r || !v) { console.error('一覧に無い節 ' + at); process.exit(1); } const h = hash(verseText(v)); console.log(`${at} ${r.hash} → ${h}`); r.hash = h; }
    if (!want.length) { console.error('節を書く（例 --rehash GEN 38:4）'); process.exit(2); }
    write(rows);
  } else {
    let n = 0, all = 0; const done = new Set(rows.map((r) => r.at));
    console.log('書\t照合した節\t全部の節\t割合%');
    for (const b of BOOKS) {
      if (!b.tei) continue; let d = 0, t = 0;
      for (const f of fs.readdirSync(path.join(DATA, b.code))) { const c = JSON.parse(fs.readFileSync(path.join(DATA, b.code, f), 'utf8')); for (const v of c.verses) if (!v.base) { t++; if (done.has(`${b.code} ${c.chapter}:${v.v}`)) d++; } }
      n += d; all += t; if (d) console.log([b.code, d, t, (100 * d / t).toFixed(1)].join('\t'));
    }
    console.log(['計', n, all, (100 * n / all).toFixed(1)].join('\t'));
    console.log(`残りのある節：${rows.filter((r) => r.left).length}（${[...new Set(rows.map((r) => r.left).filter(Boolean))].join('、')}）`);
  }
}
