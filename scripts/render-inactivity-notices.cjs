#!/usr/bin/env node
/**
 * render-inactivity-notices.cjs — 3年無ログイン削除の予告メール（キュー #592）を、相手ごとの文面に差し込む
 *
 * 運営者の手順（docs/development/account-data-lifecycle.md「3年無ログイン削除の予告」）：
 *   1. Supabase の SQL Editor で `select * from public.inactivity_notice_targets();` を実行し、結果を JSON か CSV で保存する
 *   2. node scripts/render-inactivity-notices.cjs <保存したファイル> [--out <出力フォルダ>]
 *      → 相手ごとの「宛先・件名・本文」を出す（--out を付けると1通1ファイル）
 *   3. 送信後、送った相手の user_id で `select public.mark_inactivity_notice_sent(array['…']::uuid[]);` を実行する
 *
 * このスクリプトは文面を作るだけ。ネットワークには出ず、鍵も使わず、メールも送らず、DB にも触れない。
 * 文面の正本：supabase/templates/inactivity-notice-ja.txt（1行目が「件名：…」）
 *
 * 自己検査：node scripts/render-inactivity-notices.cjs --selftest
 */
'use strict';
const fs = require('fs');
const path = require('path');

const TEMPLATE = path.join(__dirname, '..', 'supabase', 'templates', 'inactivity-notice-ja.txt');
const SITE_URL = 'https://moreskosh.pages.dev';
const ACCOUNT_URL = SITE_URL + '/account';

/* 日本時間の「2029年12月9日」 */
function jaDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new Error('日時の形が正しくありません：' + iso);
  const p = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g('year')}年${g('month')}月${g('day')}日`;
}

/* SQL Editor の書き出し（JSON の配列／CSV の見出し行つき）を行の配列にする */
function parseRows(text) {
  const t = text.replace(/^﻿/, '').trim();
  if (!t) return [];
  if (t[0] === '[') return JSON.parse(t);
  const lines = t.split(/\r?\n/).filter((l) => l.trim());
  const split = (l) => {
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur);
    return out;
  };
  const head = split(lines[0]).map((h) => h.trim());
  return lines.slice(1).map((l) => { const v = split(l); const r = {}; head.forEach((h, i) => { r[h] = (v[i] || '').trim(); }); return r; });
}

function render(template, row) {
  for (const k of ['user_id', 'email', 'last_active_at', 'delete_after']) if (!row[k]) throw new Error(`列 ${k} がありません（inactivity_notice_targets() の結果をそのまま渡してください）`);
  const vars = { email: row.email, last_active: jaDate(row.last_active_at), delete_after: jaDate(row.delete_after), account_url: ACCOUNT_URL, site_url: SITE_URL };
  const filled = template.replace(/\{\{(\w+)\}\}/g, (m, k) => { if (!(k in vars)) throw new Error('文面に未知の差し込み：' + m); return vars[k]; });
  const nl = filled.indexOf('\n');
  const first = filled.slice(0, nl);
  if (!/^件名：/.test(first)) throw new Error('文面の1行目は「件名：…」にしてください');
  return { user_id: row.user_id, to: row.email, subject: first.replace(/^件名：/, ''), body: filled.slice(nl + 1).replace(/^\n+/, '') };
}

function main(argv) {
  const out = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : null;
  const file = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--out');
  if (!file) { console.error('使い方：node scripts/render-inactivity-notices.cjs <inactivity_notice_targets の結果（JSON/CSV）> [--out <フォルダ>]'); process.exit(2); }
  const tpl = fs.readFileSync(TEMPLATE, 'utf8');
  const mails = parseRows(fs.readFileSync(file, 'utf8')).map((r) => render(tpl, r));
  if (out) fs.mkdirSync(out, { recursive: true });
  for (const m of mails) {
    const text = `宛先：${m.to}\n件名：${m.subject}\n\n${m.body}`;
    if (out) fs.writeFileSync(path.join(out, `${m.user_id}.txt`), text);
    else console.log(text + '\n' + '─'.repeat(40));
  }
  console.error(`${mails.length} 通の文面を作りました。送信後に記録する user_id：`);
  console.error(`select public.mark_inactivity_notice_sent(array[${mails.map((m) => `'${m.user_id}'`).join(',')}]::uuid[]);`);
}

function selftest() {
  const assert = require('assert');
  const tpl = fs.readFileSync(TEMPLATE, 'utf8');
  const row = { user_id: 'aaaaaaaa-0000-0000-0000-000000000001', email: 'a@example.com', last_active_at: '2026-12-09T03:00:00+00:00', delete_after: '2029-12-09T03:00:00+00:00' };
  const m = render(tpl, row);
  assert.strictEqual(m.to, 'a@example.com');
  assert.ok(m.subject.includes('2029年12月9日'), '件名に削除予定日');
  assert.ok(m.body.includes('2026年12月9日') && m.body.includes('https://moreskosh.pages.dev/account'), '本文に最終利用日と /account');
  assert.ok(!/\{\{/.test(m.subject + m.body), '差し込み漏れがない');
  assert.strictEqual(jaDate('2029-12-08T20:00:00Z'), '2029年12月9日', '日付は日本時間');
  const csv = 'user_id,email,last_active_at,delete_after\n' + `${row.user_id},"a@example.com",${row.last_active_at},${row.delete_after}\n`;
  assert.deepStrictEqual(parseRows(csv)[0], row, 'CSV を読む');
  assert.deepStrictEqual(parseRows(JSON.stringify([row]))[0], row, 'JSON を読む');
  assert.throws(() => render(tpl, { email: 'x' }), /列 user_id/, '列が欠けていれば止める');
  console.log('render-inactivity-notices selftest: ALL PASS');
}

if (process.argv.includes('--selftest')) selftest();
else main(process.argv.slice(2));
