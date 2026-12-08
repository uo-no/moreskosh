#!/usr/bin/env node
/**
 * verify-account-export.cjs — 書き出しの「読み返せる形」（Markdown、キュー #592）の単体検証
 * public/app/account/account-export.js の toMarkdown を Node で直接呼ぶ。実行：node tests/verify-account-export.cjs
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* 書名表は画面と同じ app/state/book-data.js を読む */
const ctx = { Intl, Date, String, Number, Map, Object, Array, JSON };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'app', 'state', 'book-data.js'), 'utf8') + '\nglobalThis.SB_BOOKS = SB_BOOKS;', ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'app', 'account', 'account-export.js'), 'utf8'), ctx);
const { toMarkdown } = ctx.AccountExport;

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('PASS  ' + name); };
const base = { format: 'moreskosh-account-export', version: 2, exported_at: '2026-12-09T03:00:00Z', account: { email: 'a@example.com' }, viewed: [{ lemma: 'λόγος', strong: 'G3056' }], settings: [{ key: 'prep.compare_config', value: { layout: '2v' } }], pdf_history: [{ target_label: 'ヨハネ 1:1', target_url: '/pdf?url=x' }] };

ok('何も無ければ「まだありません」と書く（空白を作り話で埋めない）', () => {
  const md = toMarkdown(Object.assign({}, base, { collected: [] }));
  assert.ok(md.includes('自分のメモ・自分の訳文は、まだありません。'));
  assert.ok(!md.includes('## '));
});
ok('本文は一字も変えない（Markdown の記号も行もそのまま。改行コードだけ LF に）', () => {
  const body = '# 見出しのように見える行\r\n*強調*のような記号\n\n空行の後';
  const md = toMarkdown(Object.assign({}, base, { collected: [{ kind: 'memo', book: 'JHN', chapter: 1, verse: 1, body, created_at: '2026-12-08T00:00:00Z' }] }));
  assert.ok(md.includes('# 見出しのように見える行\n*強調*のような記号\n\n空行の後'));
});
ok('箇所は聖書の順（旧約→新約・章・節）、同じ箇所は訳文→メモ', () => {
  const c = [
    { kind: 'memo', book: 'REV', chapter: 1, verse: 1, body: 'R' },
    { kind: 'memo', book: 'JHN', chapter: 3, verse: 16, body: 'J316m' },
    { kind: 'translation', book: 'JHN', chapter: 3, verse: 16, body: 'J316t' },
    { kind: 'memo', book: 'JHN', chapter: 1, verse: 14, body: 'J114' },
    { kind: 'memo', book: 'PSA', chapter: 23, verse: 1, body: 'P' },
  ];
  const md = toMarkdown(Object.assign({}, base, { collected: c }));
  const order = ['## 詩篇 23:1', '## ヨハネの福音書 1:14', '## ヨハネの福音書 3:16', 'J316t', 'J316m', '## 黙示録 1:1'].map((s) => md.indexOf(s));
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])), JSON.stringify(order));
});
ok('範囲の箇所は「1:1–2」。表に無い書名コードはそのまま', () => {
  const md = toMarkdown(Object.assign({}, base, { collected: [{ kind: 'memo', book: 'GEN', chapter: 1, verse: 1, verse_end: 2, body: 'a' }, { kind: 'memo', book: 'TOB', chapter: 1, verse: 1, body: 'b' }] }));
  assert.ok(md.includes('## 創世記 1:1–2') && md.includes('## TOB 1:1') && md.indexOf('TOB') > md.indexOf('創世記'));
});
ok('語カード・見たもの・設定・生成履歴は入れない（JSON の控えにだけ入る）', () => {
  const md = toMarkdown(Object.assign({}, base, { collected: [{ kind: 'word_card', book: 'JHN', chapter: 1, verse: 1, lemma: 'λόγος', strong: 'G3056', citation: 'p.1' }, { kind: 'memo', book: 'JHN', chapter: 1, verse: 1, body: 'm' }] }));
  for (const s of ['λόγος', 'G3056', 'p.1', 'prep.compare_config', '/pdf?url=']) assert.ok(!md.includes(s), s);
});
ok('日時は日本時間で書く', () => {
  const md = toMarkdown(Object.assign({}, base, { collected: [] }));
  assert.ok(md.includes('書き出した日時：2026-12-09 12:00'), md.slice(0, 120));
});
console.log(`\n${n}/6 PASS`);
