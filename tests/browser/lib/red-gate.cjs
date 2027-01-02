/*
 * red-gate.cjs — 「ヘブライ語で読む」（/biblered、キュー #1003）を、テストの中だけで公開中として開く。
 * 本体のゲート（_worker.js の BIBLERED_PUBLIC、app-shell.js の _BIBLERED_PUBLIC、hebrew-search.js の BIBLERED_PUBLIC）は非公開のまま。
 * ファイルは書き換えず、読み込む中身の false を true に替える。上流（Supabase）の応答は配置するファイルと同じもの（red-dist.cjs）で、実プロジェクトには接続しない。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { object } = require('./red-dist.cjs');
const PUB = path.join(__dirname, '../../../public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');
function opened(f, name) {
  const src = read(f), out = src.replace(`const ${name} = false;`, `const ${name} = true;`);
  if (out === src && !src.includes(`const ${name} = true;`)) throw new Error(`${f} に ${name} が無い`);
  return out;
}

const loadWorker = async (open = true) => (await import('data:text/javascript;base64,' + Buffer.from(open ? opened('_worker.js', 'BIBLERED_PUBLIC') : read('_worker.js')).toString('base64'))).default;

/* state.down＝上流を落とす、state.edit(パス, 中身)＝応答の中身を替える */
async function redGate({ open = true } = {}) {
  const worker = await loadWorker(open), real = globalThis.fetch, state = { down: false, edit: null };
  globalThis.fetch = async (u, i) => {
    const m = /\/storage\/v1\/object\/red-edition\/(.+)$/.exec(String(u));
    if (!m) return real(u, i);
    if (state.down) return new Response('', { status: 500 });
    const t = object(m[1]);
    return t ? new Response(state.edit ? state.edit(m[1], t) : t) : new Response('{"error":"not_found"}', { status: 400 });
  };
  const js = (body) => ({ contentType: 'text/javascript; charset=utf-8', body });
  async function attach(ctx) {
    if (open) {
      await ctx.route('**/app/ui/app-shell.js', (r) => r.fulfill(js(opened('app/ui/app-shell.js', '_BIBLERED_PUBLIC'))));
      await ctx.route('**/hebrew-search.js', (r) => r.fulfill(js(opened('app/search/hebrew-search.js', 'BIBLERED_PUBLIC'))));
    }
    await ctx.route('**/api/biblered/**', async (route) => {
      const q = route.request();
      const r = await worker.fetch(new Request(q.url(), { method: q.method() }), { SUPABASE_SERVICE_ROLE_KEY: 'k', ASSETS: {} }, { waitUntil() {} });
      await route.fulfill({ status: r.status, headers: Object.fromEntries(r.headers), body: await r.text() });
    });
  }
  return { attach, state, worker };
}
module.exports = { redGate, loadWorker };
