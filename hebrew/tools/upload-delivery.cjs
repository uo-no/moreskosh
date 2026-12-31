#!/usr/bin/env node
'use strict';
// 赤版・旧約39書：配信用ファイルを Supabase Storage の非公開バケット red-edition に置く（申命記は #693、39書は #975。本人の合図のあとに手元で実行する）
//
//   node hebrew/tools/upload-delivery.cjs --plan                                            # 何を置くかだけ出す（通信しない。鍵も要らない）
//   SUPABASE_SERVICE_ROLE_KEY=<service role の鍵> node hebrew/tools/upload-delivery.cjs          # 929ファイルを <書>/<章>.json に置く（同名は上書き）
//   SUPABASE_SERVICE_ROLE_KEY=<service role の鍵> node hebrew/tools/upload-delivery.cjs --check  # 置いてあるものと手元のファイルが一致するかだけ確かめる
//   末尾に書コードを並べると、その書だけ（例：upload-delivery.cjs GEN PSA）
//
// 前提：supabase/migrations/20261216030000_red_edition.sql を実行済み（申命記の配置のときに済んでいる。39書のための追加の SQL は無い）。
//       先に node hebrew/tools/build-delivery.cjs を実行して hebrew/dist/ を作る。
// 途中で止まっても、同じコマンドをもう一度実行すればよい（同名は上書き）。消すことはしない。
// 鍵はリポジトリに置かない。手順は docs/development/red-edition-ot-display.md の「配置の手順」。
const fs = require('fs');
const path = require('path');
const { BOOKS, OUT } = require('./build-delivery.cjs');

const URL_BASE = process.env.SUPABASE_URL || 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const args = process.argv.slice(2);
const CHECK = args.includes('--check'), PLAN = args.includes('--plan');
const only = args.filter((a) => !a.startsWith('--'));
const LIMIT = 2097152;   // バケットの1ファイルの上限（SQL の file_size_limit）
const PARALLEL = 6, TRIES = 4;

for (const b of only) if (!BOOKS[b]) { console.error(`書コードが不明: ${b}`); process.exit(2); }
const files = [];
for (const b of only.length ? only : Object.keys(BOOKS)) {
  for (let c = 1; c <= BOOKS[b]; c++) {
    const f = path.join(OUT, b, `${c}.json`);
    if (!fs.existsSync(f)) { console.error(`${b}/${c}.json が無い。先に node hebrew/tools/build-delivery.cjs を実行する`); process.exit(1); }
    const size = fs.statSync(f).size;
    if (size > LIMIT) { console.error(`${b}/${c}.json が上限 2MB を超えている（${size}）`); process.exit(1); }
    files.push({ name: `${b}/${c}.json`, file: f, size });
  }
}
console.log(`対象：${files.length} ファイル、${(files.reduce((s, x) => s + x.size, 0) / 1e6).toFixed(2)} MB（${URL_BASE} の red-edition）`);
if (PLAN) process.exit(0);
if (!KEY) { console.error('SUPABASE_SERVICE_ROLE_KEY を環境変数で渡してください'); process.exit(2); }

const headers = { apikey: KEY, Authorization: `Bearer ${KEY}` };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function request(url, init) {
  for (let i = 1; ; i++) {
    let r = null, err = null;
    try { r = await fetch(url, init); } catch (e) { err = e; }
    if (r && r.status !== 429 && r.status < 500) return r;
    if (i === TRIES) { if (r) return r; throw err; }
    await wait(1000 * 2 ** (i - 1));
  }
}
async function one(x) {
  const body = fs.readFileSync(x.file, 'utf8');
  const url = `${URL_BASE}/storage/v1/object/red-edition/${x.name}`;
  if (CHECK) {
    const r = await request(url, { headers });
    const same = (await r.text()) === body && r.ok;
    return same ? '' : r.ok ? '中身が違う' : String(r.status);
  }
  const r = await request(url, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json', 'x-upsert': 'true', 'Cache-Control': 'no-cache' }, headers), body });
  await r.text();
  return r.ok ? '' : String(r.status);
}

(async () => {
  const bad = [];
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < files.length) {
      const x = files[next++];
      let why;
      try { why = await one(x); } catch (e) { why = e.message; }
      if (why) { bad.push(x.name); console.log(`${CHECK ? 'FAIL' : '失敗'}  ${x.name}（${why}）`); }
      if (++done % 100 === 0) console.log(`${done}/${files.length}`);
    }
  }));
  if (bad.length) console.log(`\n${bad.length} 件が${CHECK ? '一致しない' : '置けなかった。もう一度同じコマンドを実行する'}`);
  else console.log(CHECK ? `\nALL PASS（${files.length} 件が一致）` : `\n${files.length} 件を置いた。続けて --check を実行する`);
  process.exit(bad.length ? 1 : 0);
})();
