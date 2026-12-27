// IndexNow の送信スクリプト（scripts/send-indexnow.cjs。キュー #911）の単体検査。fetch は差し替え（通信しない）。
//   node tests/verify-indexnow.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const S = require('../scripts/send-indexnow.cjs');
const root = new URL('..', import.meta.url).pathname;
let fail = 0;
const ok = (c, l, e) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${e ? '  ' + e : ''}`); if (!c) fail++; };

const A = 'https://moreskosh.com/ja/word/G3056/';
const many = (n) => Array.from({ length: n }, (_, i) => `https://moreskosh.com/p/${i}`);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'indexnow-'));
const listFile = (lines) => { const f = path.join(tmp, `${lines.length}.txt`); fs.writeFileSync(f, lines.join('\n')); return f; };

/* 応答を順に返す偽の fetch */
async function call(argv, responses = []) {
    const calls = [], out = [];
    const fetchImpl = async (url, init = {}) => {
        calls.push({ url, init });
        const r = responses.shift();
        if (!r) throw new Error('想定外の通信');
        return new Response(r.body ?? '', { status: r.status, headers: r.headers });
    };
    const code = await S.run(argv, { fetchImpl, log: (s) => out.push(s), now: () => new Date(0) });
    return { code, calls, out: out.join('\n') };
}
const keyOk = { status: 200, body: S.KEY };

for (const [label, url] of [
    ['他ホスト', 'https://example.com/a'], ['www', 'https://www.moreskosh.com/a'], ['プレビュー', 'https://x.moreskosh.pages.dev/a'],
    ['http', 'http://moreskosh.com/a'], ['ポート', 'https://moreskosh.com:8443/a'], ['クエリ', 'https://moreskosh.com/a?x=1'],
    ['空のクエリ', 'https://moreskosh.com/a?'], ['フラグメント', 'https://moreskosh.com/a#x'], ['相対', '/ja/'], ['利用者名', 'https://u@moreskosh.com/a'],
]) {
    const r = await call(['--send', A, url]);
    ok(r.code === 1 && r.calls.length === 0, `拒否（何も送らない）：${label}`);
}

ok(S.checkUrls([A, A, 'https://MORESKOSH.com/ja/word/G3056/']).urls.length === 1, '重複を除く');
ok(S.readList(`# 注\n\n${A}\r\n`).join() === A, '一覧ファイル：空行と # の行は読み飛ばす');

let r = await call([A, A]);
ok(r.code === 0 && r.calls.length === 0 && r.out.includes('dry-run：1 件') && r.out.includes('送信しません'), 'dry-run は通信しない');

r = await call(['--file', listFile([A]), '--send'], [keyOk, { status: 200 }]);
const post = r.calls[1];
ok(r.code === 0 && r.calls[0].url === S.KEY_URL && post.url === 'https://api.indexnow.org/indexnow' && post.init.method === 'POST', 'キーファイルを確かめてから POST');
ok(post.init.body === JSON.stringify({ host: 'moreskosh.com', key: S.KEY, urlList: [A] }) && post.init.headers['Content-Type'] === 'application/json; charset=utf-8', 'ペイロードの形式');
ok(r.out === '1970-01-01T00:00:00.000Z 件数=1 応答=200', 'ログ：日時・件数・応答コード', r.out);

for (const [label, res] of [
    ['404', { status: 404 }], ['SPA の HTML', { status: 200, body: '<!DOCTYPE html>' }], ['末尾の改行', { status: 200, body: S.KEY + '\n' }], ['転送', { status: 301 }],
]) {
    r = await call(['--send', A], [res]);
    ok(r.code === 1 && r.calls.length === 1, `キーファイルが合わなければ送らない：${label}`);
}

r = await call(['--file', listFile(many(1001)), '--send']);
ok(r.code === 1 && r.calls.length === 0 && r.out.includes('--allow-large'), '1,000 件超は --allow-large が要る');
r = await call(['--file', listFile(many(1000))]);
ok(r.code === 0, '1,000 件ちょうどは通る');

r = await call(['--file', listFile(many(20001)), '--send', '--allow-large'], [keyOk, { status: 200 }, { status: 202 }, { status: 200 }]);
ok(r.code === 0 && r.calls.slice(1).map((c) => JSON.parse(c.init.body).urlList.length).join() === '10000,10000,1', '10,000 件ごとに分割');

r = await call(['--file', listFile(many(10002)), '--send', '--allow-large'], [keyOk, { status: 429, headers: { 'Retry-After': '900' } }]);
ok(r.code === 1 && r.calls.length === 2 && r.out.includes('Retry-After=900') && r.out.includes('未受付 10002 件'), '429：再送せず、残りも送らない');

r = await call(['--sned', A]);
ok(r.code === 1 && r.calls.length === 0, '知らない指定は中止');

const files = fs.readdirSync(path.join(root, 'public'));
ok(fs.readFileSync(path.join(root, 'public', `${S.KEY}.txt`), 'utf8') === S.KEY, 'キーファイルの名前と中身が KEY と一致');
ok(!files.filter((f) => f === 'robots.txt' || /^sitemap.*\.xml$/.test(f)).some((f) => fs.readFileSync(path.join(root, 'public', f), 'utf8').includes(S.KEY)), 'キーファイルは robots.txt・サイトマップに載せない');

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fail ? `${fail} FAIL` : 'ALL PASS');
process.exit(fail ? 1 : 0);
