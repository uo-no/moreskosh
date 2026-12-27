#!/usr/bin/env node
/**
 * send-indexnow.cjs — 変わった公開ページの URL を IndexNow に知らせる（キュー #911）。手で実行する。CI からは送らない。
 *
 *   node scripts/send-indexnow.cjs https://moreskosh.com/ja/word/G3056/            # dry-run（既定。通信しない）
 *   node scripts/send-indexnow.cjs --file urls.txt                                 # 1行1件（空行と # の行は読み飛ばす）
 *   node scripts/send-indexnow.cjs --file urls.txt --send                          # 実際に送る
 *   --allow-large：1回の実行で 1,000 件を超えるときに必要
 *
 * IndexNow は Bing などの参加検索エンジンへの通知（Google は非対応）。サイトマップの代わりではなく、
 * 送ってもクロール・インデックスは保証されない。送信先は api.indexnow.org の1つだけ（他の参加エンジンへは共有される）。
 *
 * 送る条件：公開ページの追加・意味のある更新・削除・転送。本番デプロイを確認してから送る。
 * 送らないもの：変わっていない URL の再送信、初回の全件送信、noindex のページ、ログインが要るページ、クエリ付き URL。
 *   （noindex・ログイン必須かどうかはこのスクリプトでは判定できない。URL 一覧を作る側で外す）
 *
 * 応答コード：200 受付／202 受付（キーの確認待ち）／400 形式の誤り／403 キーが無効（キーファイルが読めない等）／
 *   422 URL がこのホストのものでない・キーが合わない／429 送りすぎ。
 *   自動の再送はしない。429 は 10分以上（Retry-After があればそれ以上）空けて手で実行し直す。
 *
 * キーの交換（1つの PR でまとめて）：
 *   1. 新しいキーを作る：node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"
 *   2. 下の KEY を差し替える。3. 古い public/<旧キー>.txt を消し、public/<新キー>.txt（中身はキーのみ・改行なし）を足す。
 *   本番デプロイの確認後に送る。このキーファイルはサイトマップ・robots.txt・ページ内リンクに載せない。
 *
 * やめるとき（ロールバック）：このファイルと public/<キー>.txt と tests/verify-indexnow.mjs を消せば送信は止まる。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const KEY = 'e5b8d844746d1fc3421e1b529f01f33b';
const HOST = 'moreskosh.com';
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const KEY_URL = `https://${HOST}/${KEY}.txt`;
const LARGE_LIMIT = 1000;
const BATCH_SIZE = 10000;
const TIMEOUT_MS = 30000;
const USAGE = '使い方：node scripts/send-indexnow.cjs [--file 一覧.txt] [URL ...] [--send] [--allow-large]';

function parseArgs(argv) {
    const opts = { send: false, allowLarge: false, help: false, files: [], urls: [] };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--send') opts.send = true;
        else if (a === '--allow-large') opts.allowLarge = true;
        else if (a === '--help' || a === '-h') opts.help = true;
        else if (a === '--file') {
            const f = argv[++i];
            if (!f || f.startsWith('--')) throw new Error('--file の後にファイル名が要ります');
            opts.files.push(f);
        } else if (a.startsWith('-')) throw new Error(`知らない指定です：${a}`);
        else opts.urls.push(a);
    }
    return opts;
}

const readList = (text) => text.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));

/** 送ってよい URL だけを、重複を除いて返す。1件でも外れがあれば errors に入れる（呼び出し側は何も送らない） */
function checkUrls(list) {
    const urls = new Set();
    const errors = [];
    for (const raw of list) {
        let u = null;
        try { u = new URL(raw); } catch (_) { /* 下で弾く */ }
        const reason = !u || !/^https:\/\//i.test(raw) ? 'https の URL ではありません'
            : u.hostname !== HOST || u.port || u.username || u.password ? `ホストが ${HOST} ではありません`
            : raw.includes('?') ? 'クエリ付きは送れません'
            : raw.includes('#') ? 'フラグメント付きは送れません'
            : null;
        if (reason) errors.push(`${raw}：${reason}`);
        else urls.add(u.href);
    }
    return { urls: [...urls], errors };
}

/** KEY の形と、public/<KEY>.txt の中身が KEY と一致することを確かめる */
function checkKeyFile(publicDir = path.join(__dirname, '..', 'public')) {
    if (!/^[A-Za-z0-9-]{8,128}$/.test(KEY)) throw new Error('KEY の形が不正です（8〜128文字の英数字とハイフン）');
    const file = path.join(publicDir, `${KEY}.txt`);
    if (!fs.existsSync(file)) throw new Error(`キーファイルがありません：public/<KEY>.txt`);
    if (fs.readFileSync(file, 'utf8') !== KEY) throw new Error('キーファイルの中身が KEY と一致しません');
}

const toPayload = (urlList) => ({ host: HOST, key: KEY, urlList });

function toBatches(urls, size = BATCH_SIZE) {
    const out = [];
    for (let i = 0; i < urls.length; i += size) out.push(urls.slice(i, i + size));
    return out;
}

/** 本番のキーファイルが読めることを確かめてから送る。失敗したらそこで止める（再送しない） */
async function send(urls, { fetchImpl, log, now }) {
    const stamp = () => now().toISOString();
    const signal = () => AbortSignal.timeout(TIMEOUT_MS);
    const keyRes = await fetchImpl(KEY_URL, { redirect: 'manual', signal: signal() });
    const body = keyRes.status === 200 ? await keyRes.text() : null;
    if (body !== KEY) {
        log(`${stamp()} 中止：本番のキーファイルを確認できません（応答 ${keyRes.status}${body === null ? '' : '・中身が不一致'}）。何も送っていません。`);
        return false;
    }
    let done = 0;
    for (const batch of toBatches(urls)) {
        const res = await fetchImpl(ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify(toPayload(batch)),
            redirect: 'manual',
            signal: signal(),
        });
        const retry = res.status === 429 ? ` Retry-After=${res.headers.get('Retry-After') || 'なし'}` : '';
        log(`${stamp()} 件数=${batch.length} 応答=${res.status}${retry}`);
        if (res.status !== 200 && res.status !== 202) {
            log(`中止：受け付けられませんでした。未受付 ${urls.length - done} 件。自動の再送はしません。${res.status === 429 ? '10分以上空けて手で実行し直してください。' : ''}`);
            return false;
        }
        done += batch.length;
    }
    return true;
}

/** 戻り値は終了コード */
async function run(argv, { fetchImpl = globalThis.fetch, log = console.log, now = () => new Date() } = {}) {
    try {
        const opts = parseArgs(argv);
        if (opts.help) { log(USAGE); return 0; }
        const list = [...opts.urls, ...opts.files.flatMap((f) => readList(fs.readFileSync(f, 'utf8')))];
        if (!list.length) { log(`URL がありません。\n${USAGE}`); return 1; }
        const { urls, errors } = checkUrls(list);
        if (errors.length) { log(['中止：送れない URL があります。何も送っていません。', ...errors].join('\n')); return 1; }
        if (urls.length > LARGE_LIMIT && !opts.allowLarge) {
            log(`中止：${urls.length} 件は ${LARGE_LIMIT} 件を超えています。意図どおりなら --allow-large を付けてください。`);
            return 1;
        }
        checkKeyFile();
        if (!opts.send) {
            log([`dry-run：${urls.length} 件（${toBatches(urls).length} 回の POST）。送信しません。送るには --send を付けます。`, ...urls].join('\n'));
            return 0;
        }
        return (await send(urls, { fetchImpl, log, now })) ? 0 : 1;
    } catch (e) {
        log(`中止：${e.message}`);
        return 1;
    }
}

module.exports = { KEY, HOST, ENDPOINT, KEY_URL, parseArgs, readList, checkUrls, checkKeyFile, toPayload, toBatches, run };

if (require.main === module) run(process.argv.slice(2)).then((code) => { process.exitCode = code; });
