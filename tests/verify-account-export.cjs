#!/usr/bin/env node
/**
 * verify-account-export.cjs — 書き出しの「読み返せる形」（.txt と Word（.docx）、キュー #592 → #601）の単体検証
 * public/app/account/account-export.js の toText・toDocx を Node で直接呼ぶ。実行：node tests/verify-account-export.cjs
 *
 * .docx が「Word で開ける正しいファイル」かは、手元にあれば次で確かめる（無ければその項目は SKIP と出す）：
 *   - python3 の zipfile（CRC を含む ZIP の検査）と xml.dom.minidom（各部品が正しい XML か）
 *   - python-docx（Office Open XML として読めるか・見出しスタイル・段落の中身）
 *   - LibreOffice（soffice --headless --convert-to txt。別の実装でも開けるか）
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

/* 書名表は画面と同じ app/state/book-data.js を読む */
const ctx = { Intl, Date, String, Number, Map, Object, Array, JSON, TextEncoder, Uint8Array, Uint32Array, DataView, ArrayBuffer };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'app', 'state', 'book-data.js'), 'utf8') + '\nglobalThis.SB_BOOKS = SB_BOOKS;', ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'app', 'account', 'account-export.js'), 'utf8'), ctx);
const { toText, toDocx } = ctx.AccountExport;

let n = 0; let skipped = 0;
const ok = (name, fn) => { const r = fn(); if (r === 'SKIP') { skipped++; console.log('SKIP  ' + name); return; } n++; console.log('PASS  ' + name); };
const base = { format: 'moreskosh-account-export', version: 2, exported_at: '2026-12-09T03:00:00Z', account: { email: 'a@example.com' }, viewed: [{ lemma: 'λόγος', strong: 'G3056' }], settings: [{ key: 'prep.compare_config', value: { layout: '2v' } }], pdf_history: [{ target_label: 'ヨハネ 1:1', target_url: '/pdf?url=x' }], student_declaration: { school: '神学校X', grade: '2年', graduation_ym: '2027-03-01' } };
const sample = [
  { kind: 'memo', book: 'REV', chapter: 1, verse: 1, body: 'R', created_at: '2026-12-08T00:00:00Z' },
  { kind: 'memo', book: 'JHN', chapter: 3, verse: 16, body: 'J316m', created_at: '2026-12-08T00:00:00Z' },
  { kind: 'translation', book: 'JHN', chapter: 3, verse: 16, body: 'J316t', created_at: '2026-12-08T00:00:00Z' },
  { kind: 'memo', book: 'JHN', chapter: 1, verse: 14, body: '# 見出しのように見える行\r\n*強調*のような記号\tタブ\n\n空行の後 & <タグ> "引用"', created_at: '2026-12-08T00:00:00Z' },
  { kind: 'memo', book: 'PSA', chapter: 23, verse: 1, body: 'P', created_at: '2026-12-08T00:00:00Z' },
  { kind: 'word_card', book: 'JHN', chapter: 1, verse: 1, lemma: 'λόγος', strong: 'G3056', citation: 'p.1' },
];
const full = Object.assign({}, base, { collected: sample });

/* ───────── .txt ───────── */
ok('.txt：何も無ければ「まだありません」と書く（空白を作り話で埋めない）', () => {
  const t = toText(Object.assign({}, base, { collected: [] }));
  assert.ok(t.includes('自分のメモ・手元の訳は、まだありません。'));
  assert.ok(!t.includes('────'));
});
ok('.txt：Markdown の書き方（行頭の # など）を使わない。改行は CRLF にそろえる', () => {
  const t = toText(full);
  const own = t.replace('# 見出しのように見える行', '');  // 利用者の本文は除いて見る
  assert.ok(!/^#/m.test(own) && !/^\*\*|^- /m.test(own), own.slice(0, 200));
  assert.ok(!/[^\r]\n/.test(t), 'LF だけの改行が残っていない');
});
ok('.txt：本文は一字も変えない（記号も空行も、そのまま。改行だけ CRLF）', () => {
  const t = toText(full);
  assert.ok(t.includes('# 見出しのように見える行\r\n*強調*のような記号\tタブ\r\n\r\n空行の後 & <タグ> "引用"'));
});
ok('.txt：箇所は聖書の順（旧約→新約・章・節）、同じ箇所は訳文→メモ', () => {
  const t = toText(full);
  let at = 0;
  const order = ['詩篇 23:1', 'ヨハネの福音書 1:14', 'ヨハネの福音書 3:16', '【手元の訳', 'J316t', '【自分のメモ', 'J316m', '黙示録 1:1'].map((s) => (at = t.indexOf(s, at)));
  assert.ok(order.every((v) => v > 0), JSON.stringify(order));
});
ok('.txt：範囲の箇所は「1:1–2」。表に無い書名コードはそのまま', () => {
  const t = toText(Object.assign({}, base, { collected: [{ kind: 'memo', book: 'GEN', chapter: 1, verse: 1, verse_end: 2, body: 'a' }, { kind: 'memo', book: 'TOB', chapter: 1, verse: 1, body: 'b' }] }));
  assert.ok(t.includes('\r\n創世記 1:1–2\r\n') && t.includes('\r\nTOB 1:1\r\n') && t.indexOf('TOB') > t.indexOf('創世記'));
});
ok('.txt：語カード・見たもの・設定・生成履歴・学生の申告は入れない（全部の控えにだけ入る）', () => {
  const t = toText(full);
  for (const s of ['λόγος', 'G3056', 'p.1', 'prep.compare_config', '/pdf?url=', '神学校X']) assert.ok(!t.includes(s), s);
});
ok('.txt：語カードに付けたメモは「語のメモ：見出し語・番号」として、その箇所に入れる（#876）。メモの無い語カードは入れない', () => {
  const t = toText(Object.assign({}, base, { collected: [...sample, { kind: 'word_card', book: 'JHN', chapter: 3, verse: 16, lemma: 'ἀγαπάω', strong: 'G25', body: '語のメモ本文' }] }));
  assert.ok(t.includes('【語のメモ：ἀγαπάω・G25') && t.includes('語のメモ本文') && !t.includes('λόγος'));
  assert.ok(t.indexOf('J316m') < t.indexOf('語のメモ：ἀγαπάω') && t.indexOf('語のメモ本文') < t.indexOf('黙示録 1:1'));
});
ok('.txt：日時は日本時間で書く', () => {
  const t = toText(Object.assign({}, base, { collected: [] }));
  assert.ok(t.includes('書き出した日時：2026-12-09 12:00'), t.slice(0, 120));
});

/* ───────── .docx ───────── */
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acct-export-'));
const docxPath = path.join(tmp, 'notes.docx');
const bytes = toDocx(full);
fs.writeFileSync(docxPath, Buffer.from(bytes));
const txtFromSame = toText(full);
const has = (cmd, args) => { try { execFileSync(cmd, args, { stdio: 'ignore' }); return true; } catch (_) { return false; } };

ok('.docx：ZIP（PK）で始まり、同じ入力なら同じバイト列（日時を埋め込まない）', () => {
  assert.ok(bytes[0] === 0x50 && bytes[1] === 0x4B);
  assert.ok(Buffer.from(toDocx(full)).equals(Buffer.from(bytes)));
});
const PY_CHECK = `
import sys, zipfile, json
from xml.dom import minidom
z = zipfile.ZipFile(sys.argv[1])
bad = z.testzip()
names = z.namelist()
for nm in names: minidom.parseString(z.read(nm))
import docx
d = docx.Document(sys.argv[1])
print(json.dumps({"bad": bad, "names": names, "paras": [[p.style.name, p.text] for p in d.paragraphs]}, ensure_ascii=False))
`;
const py = has('python3', ['-c', 'import docx']);
let pyOut = null;
if (py) pyOut = JSON.parse(execFileSync('python3', ['-I', '-c', PY_CHECK, docxPath], { encoding: 'utf8' }));
ok('.docx：ZIP の CRC が正しく、5つの部品がどれも正しい XML（python3 zipfile・minidom）', () => {
  if (!pyOut) return 'SKIP';
  assert.strictEqual(pyOut.bad, null);
  assert.deepStrictEqual([...pyOut.names].sort(), ['[Content_Types].xml', '_rels/.rels', 'word/_rels/document.xml.rels', 'word/document.xml', 'word/styles.xml']);
});
ok('.docx：Office Open XML として読め、表題＝Title・箇所＝見出し1・訳文/メモ＝見出し2（python-docx）', () => {
  if (!pyOut) return 'SKIP';
  const p = pyOut.paras;
  assert.deepStrictEqual(p[0], ['Title', 'moreskosh 書き出し：自分のメモと手元の訳']);
  const h1 = p.filter((x) => x[0] === 'Heading 1').map((x) => x[1]);
  assert.deepStrictEqual(h1, ['詩篇 23:1', 'ヨハネの福音書 1:14', 'ヨハネの福音書 3:16', '黙示録 1:1']);
  const h2 = p.filter((x) => x[0] === 'Heading 2').map((x) => x[1].replace(/（.*）$/, ''));
  assert.deepStrictEqual(h2, ['自分のメモ', '自分のメモ', '手元の訳', '自分のメモ', '自分のメモ']);
});
ok('.docx：中身（本文の行・箇所の並び）が .txt と一致する（本文はタブ・記号・空行もそのまま）', () => {
  if (!pyOut) return 'SKIP';
  /* .docx の段落の文字を順に並べたものと、.txt から罫線・【】の飾りを外したものが同じ */
  const fromDocx = pyOut.paras.map((x) => x[1]);
  const fromTxt = txtFromSame.split('\r\n').filter((l) => !/^─+$/.test(l)).map((l) => l.replace(/^【(.*)】$/, '$1'));
  const squash = (a) => a.filter((l) => l !== '');
  assert.deepStrictEqual(squash(fromDocx), squash(fromTxt));
  assert.ok(fromDocx.includes('*強調*のような記号\tタブ') && fromDocx.includes('空行の後 & <タグ> "引用"'));
  assert.ok(fromDocx.indexOf('') > 0, '本文の空行は空の段落として残る');
});
ok('.docx：LibreOffice でも開け、テキストに変換できる（Word 以外の実装でも壊れていない）', () => {
  if (!has('soffice', ['--version'])) return 'SKIP';
  execFileSync('soffice', ['--headless', '--convert-to', 'txt:Text (encoded):UTF8', '--outdir', tmp, docxPath], { stdio: 'ignore', timeout: 120000 });
  const out = fs.readFileSync(path.join(tmp, 'notes.txt'), 'utf8');
  for (const s of ['詩篇 23:1', 'J316t', 'J316m', '空行の後 & <タグ> "引用"', '黙示録 1:1']) assert.ok(out.includes(s), s);
});
ok('.docx：語カード・見たもの・設定・生成履歴・学生の申告は入れない', () => {
  const xml = Buffer.from(bytes).toString('utf8');  // 無圧縮なので document.xml はそのまま読める
  for (const s of ['λόγος', 'G3056', 'prep.compare_config', '/pdf?url=', '神学校X']) assert.ok(!xml.includes(s), s);
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${n}/${n + skipped} PASS${skipped ? `（SKIP ${skipped}）` : ''}`);
