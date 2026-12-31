#!/usr/bin/env node
'use strict';
// 赤版・旧約39書：配信用ファイルを Supabase Storage の非公開バケット red-edition に置く（#693・#975。本人が手元で実行する）
//
//   node hebrew/tools/upload-delivery.cjs --dry-run      # 送らずに、置くファイルの数と容量だけを出す（鍵は要らない）
//   SUPABASE_SERVICE_ROLE_KEY=<鍵> node hebrew/tools/upload-delivery.cjs              # 929ファイルを <書>/<章>.json に置く（同名は上書き）
//   SUPABASE_SERVICE_ROLE_KEY=<鍵> node hebrew/tools/upload-delivery.cjs --check      # 置いてあるものが手元の生成結果と一致するかだけ確かめる
//   --book GEN,PSA を付けると、その書だけ。
//
// 送る中身は build-delivery.cjs がその場で作る（hebrew/dist/ の古いファイルを送らない）。何度実行してもよい。途中で止まったら同じコマンドをもう一度。
// 前提：supabase/migrations/20261216030000_red_edition.sql を実行済み（バケット red-edition がある。全39書でも SQL の追加は無い）。
// 鍵はリポジトリに置かない。
const { BOOKS, buildBook } = require('./build-delivery.cjs');
const LIMIT = 2097152;   // バケットの1ファイルの上限
const PARALLEL = 6;

async function main(args) {
  const base = process.env.SUPABASE_URL || 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const CHECK = args.includes('--check'), DRY = args.includes('--dry-run');
  const i = args.indexOf('--book');
  const books = i >= 0 ? String(args[i + 1]).toUpperCase().split(',') : Object.keys(BOOKS);
  for (const b of books) if (!BOOKS[b]) { console.error(`書コードが違う: ${b}`); process.exit(2); }
  if (!key && !DRY) { console.error('SUPABASE_SERVICE_ROLE_KEY を環境変数で渡してください（数と容量だけなら --dry-run）'); process.exit(2); }

  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  async function once(name, body) {
    const url = `${base}/storage/v1/object/red-edition/${name}`;
    if (CHECK) {
      const r = await fetch(url, { headers });
      if (!r.ok) { await r.text(); return { ok: false, status: r.status }; }
      return { ok: (await r.text()) === body, status: '中身が違う' };
    }
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-upsert': 'true', 'Cache-Control': 'no-cache', ...headers }, body });
    await r.text();
    return { ok: r.ok, status: r.status };
  }
  // 混雑・一時的な失敗（429・5xx・通信の失敗）は間を置いてやり直す
  async function send(name, body) {
    for (let n = 1; ; n++) {
      let r;
      try { r = await once(name, body); } catch (e) { r = { ok: false, status: e.message, net: true }; }
      if (r.ok || n >= 4 || !(r.net || r.status === 429 || r.status >= 500)) return r;
      await new Promise((f) => setTimeout(f, 500 * 2 ** n));
    }
  }

  let count = 0, bytes = 0;
  const bad = [];
  for (const b of books) {
    const files = buildBook(b).map(([ch, body]) => [`${b}/${ch}.json`, body]);
    let size = 0, failed = 0;
    for (const [name, body] of files) { const s = Buffer.byteLength(body); if (s > LIMIT) throw new Error(`${name} がバケットの上限を超える（${s}）`); size += s; }
    count += files.length; bytes += size;
    if (!DRY) {
      const queue = files.slice();
      await Promise.all(Array.from({ length: PARALLEL }, async () => {
        for (let f; (f = queue.shift());) { const r = await send(...f); if (!r.ok) { failed++; bad.push(f[0]); console.log(`失敗  ${f[0]}（${r.status}）`); } }
      }));
      if (failed && (bad.length >= 30)) { console.error('失敗が多いので止めます。鍵・バケット・接続を確かめてください'); process.exit(1); }
    }
    console.log(`${DRY ? '予定' : failed ? 'FAIL' : CHECK ? 'PASS' : '置いた'}  ${b}  ${files.length} ファイル  ${(size / 1e6).toFixed(2)} MB`);
  }
  console.log(`\n${books.length} 書・${count} ファイル・${(bytes / 1e6).toFixed(1)} MB${DRY ? '（送っていない）' : bad.length ? `。${bad.length} 件が${CHECK ? '一致しない' : '置けなかった'}` : CHECK ? '：ALL PASS' : ' を置いた'}`);
  process.exit(bad.length ? 1 : 0);
}
module.exports = { main };
if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
