#!/usr/bin/env node
'use strict';
// 赤版・申命記：配信用ファイルを Supabase Storage の非公開バケット red-edition に置く（キュー #693。本人が手元で実行する）
//
//   SUPABASE_SERVICE_ROLE_KEY=<service role の鍵> node hebrew/tools/upload-deu.cjs            # 34ファイルを DEU/<章>.json に置く（同名は上書き）
//   SUPABASE_SERVICE_ROLE_KEY=<service role の鍵> node hebrew/tools/upload-deu.cjs --check    # 置いてあるものと手元のファイルが一致するかだけ確かめる
//
// 前提：supabase/migrations/20261216030000_red_edition.sql を SQL Editor で実行済み（バケット red-edition ができている）。
// 鍵はリポジトリに置かない。環境変数で渡し、実行後は端末の履歴に残さない（例：先頭に空白を付けて実行する等）。
// 管理画面（Storage → red-edition）から hebrew/dist/DEU のフォルダごと置いてもよい（中身は同じ。置き場は DEU/<章>.json）。
const fs = require('fs');
const path = require('path');

const URL_BASE = process.env.SUPABASE_URL || 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const CHECK = process.argv.includes('--check');
const DIR = path.join(__dirname, '..', 'dist', 'DEU');
if (!KEY) { console.error('SUPABASE_SERVICE_ROLE_KEY を環境変数で渡してください'); process.exit(2); }

(async () => {
  const files = fs.readdirSync(DIR).filter((f) => /^\d+\.json$/.test(f)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
  if (files.length !== 34) { console.error(`hebrew/dist/DEU のファイルが ${files.length} 件（34 件のはず）。先に build-deu-delivery.cjs を実行する`); process.exit(1); }
  let bad = 0;
  for (const f of files) {
    const body = fs.readFileSync(path.join(DIR, f), 'utf8');
    const url = `${URL_BASE}/storage/v1/object/red-edition/DEU/${f}`;
    const headers = { apikey: KEY, Authorization: `Bearer ${KEY}` };
    if (CHECK) {
      const r = await fetch(url, { headers });
      const same = r.ok && (await r.text()) === body;
      if (!same) bad++;
      console.log(`${same ? 'PASS' : 'FAIL'}  DEU/${f}${r.ok ? '' : `（${r.status}）`}`);
      continue;
    }
    const r = await fetch(url, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json', 'x-upsert': 'true', 'Cache-Control': 'no-cache' }, headers), body });
    if (!r.ok) bad++;
    console.log(`${r.ok ? '置いた' : `失敗（${r.status}）`}  DEU/${f}`);
  }
  console.log(bad ? `\n${bad} 件が${CHECK ? '一致しない' : '置けなかった'}` : `\n${CHECK ? 'ALL PASS' : '34 件を置いた'}`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
