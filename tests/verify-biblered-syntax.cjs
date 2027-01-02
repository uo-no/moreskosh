#!/usr/bin/env node
/**
 * verify-biblered-syntax.cjs — BibleRed の文の構造（#989）：39書の全部の節で、画面の部品（red-reader.js）が描く木を変換データと突き合わせる（ブラウザ不要）
 *   節ごと：ヘブライ語のその節の形態素が、木にちょうど1回ずつ、本文と同じ形で出る。札はすべて日本語
 *   申命記・詩篇は全部の語：印が付くのはその語の形態素だけで、「文の中の位置」が空でない
 * 実行：node tests/verify-biblered-syntax.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { BOOKS, build } = require('../hebrew/tools/build-delivery.cjs');
const box = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/app/red/red-reader.js'), 'utf8'), box);
const RR = box.window.RedReader;
const bad = [], n = { verses: 0, trees: 0, leaves: 0, words: 0, wider: 0, apart: 0 };
const say = (at, why) => { if (bad.length < 20) bad.push(`${at} ${why}`); else bad.push(''); };
for (const book of Object.keys(BOOKS)) {
  const chapters = build(book), heb = new Map();   /* ヘブライ語の節 → Map(形態素 → 形) */
  for (const d of chapters.values()) for (const v of d.verses) for (const w of v.words) for (const m of w.m) { const k = m.id.slice(0, 9); if (!heb.has(k)) heb.set(k, new Map()); heb.get(k).set(m.id, m.e ? '' : m.t); }
  for (const d of chapters.values()) {
    if (/sdbh|lexdomain|coredomain|"(english|gloss|rule)"/i.test(JSON.stringify(d.trees))) say(`${book} ${d.chapter}`, '入れない欄がある');
    for (const v of d.verses) {
      const at = `${book} ${d.chapter}:${v.v}`, h = RR.verseTreeHtml(d, v.v);
      const want = new Map([...new Set(v.words.map((w) => w.id.slice(0, 9)))].flatMap((k) => [...heb.get(k)]));
      const got = [...h.matchAll(/data-red-tm="([^"]+)"[^>]*>(?:<span class="red-tf">([^<]*)<\/span>)?/g)].map((m) => [m[1], m[2] || '']);
      n.verses++; n.trees += (h.match(/data-red-tree=/g) || []).length; n.leaves += got.length;
      if (/全体のもの/.test(h)) n.wider++;
      if (/語順と違います/.test(h)) n.apart++;
      if (got.length !== want.size || new Set(got.map((x) => x[0])).size !== got.length || got.some(([id, t]) => want.get(id) !== t)) say(at, `形態素が合わない（${got.length}／${want.size}）`);
      for (const m of h.matchAll(/class="red-t[lp]"[^>]*>(.*?)<\/span>/g)) if (/[A-Za-z0-9]/.test(m[1].replace(/<\/?b>/g, ''))) say(at, `日本語でない札 ${m[1]}`);
      if (book !== 'DEU' && book !== 'PSA') continue;
      for (const w of v.words) {
        const x = RR.detailHtml(d, w.id), on = [...x.matchAll(/class="red-tw on" data-red-tm="([^"]+)"/g)].map((m) => m[1]).sort().join();
        n.words++;
        if (on !== w.m.map((m) => m.id).sort().join()) say(at, `印が違う ${w.id}`);
        if (!/data-red-place>[^<]+</.test(x)) say(at, `位置が空 ${w.id}`);
      }
    }
  }
}
console.log(JSON.stringify(n));
console.log(bad.length ? `FAIL ${bad.length}\n${bad.filter(Boolean).join('\n')}` : 'PASS  全部の節の木が変換データと一致');
process.exit(bad.length ? 1 : 0);
