'use strict';
/* 赤版の配信用データを、検証のためにその場で作って返す（#975）。hebrew/dist/ には申命記しか置いていない（.gitignore）ので、
   ほかの書は hebrew/tools/build-delivery.cjs の build() で作る。中身は配置するファイルと同じ */
const { BOOKS, build } = require('../../../hebrew/tools/build-delivery.cjs');
const books = new Map();
function chapter(book, ch) {
  if (!BOOKS[book]) return null;
  if (!books.has(book)) books.set(book, build(book));
  return books.get(book).get(Number(ch)) || null;
}
/* Storage のパス（'GEN/1.json'）から本文の文字列。無ければ null */
function object(name) {
  const m = /^([0-9A-Z]{3})\/(\d+)\.json$/.exec(name);
  const d = m && chapter(m[1], m[2]);
  return d ? JSON.stringify(d) + '\n' : null;
}
module.exports = { BOOKS, chapter, object };
