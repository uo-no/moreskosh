#!/usr/bin/env node
'use strict';
/* 赤版・全39書の配信データと描画の全数検査（キュー #975）。ブラウザは使わない。実行：node tests/verify-red-delivery.cjs
   - 全929章を配信用に作り、画面の部品（public/app/red/red-reader.js）で「章を読む面」と「1節ずつの比較」を描く。
     素材の文字のある語が、どちらの面にもちょうど1回ずつ出ること（表題・口語訳に番号の無い節・2節が1節に当たる箇所も落とさない）
   - どの形態素も、割り当て済み・未決定・対象外のどれか1つを持ち、詳細に理由つきで出ること。件数が割り当ての報告と合うこと
   - 配信データに英語グロスの欄が無く、ラベル・定義に英字が無いこと。1ファイルがバケットの上限（2MB）に収まること
   - 画面の書・章の一覧（account.js の RED_BOOKS）が配信データと同じこと。配置の道具が、送る・確かめる・拒まれたときに正しく働くこと（手元の模擬サーバー） */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const http = require('http');
const { execFile } = require('child_process');
const ROOT = path.join(__dirname, '..');
const { BOOKS, buildBook } = require('../hebrew/tools/build-delivery.cjs');
const read = (...p) => JSON.parse(fs.readFileSync(path.join(ROOT, ...p), 'utf8'));
let fails = 0;
const check = (name, ok, detail) => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/app/red/red-reader.js'), 'utf8'), ctx);
const RR = ctx.window.RedReader;
const READER = fs.readFileSync(path.join(ROOT, 'public/app/red/red-reader.js'), 'utf8');
/* 形態の値が日本語名の表にあるか */
const named = (v) => READER.includes(`'${v}':`) || new RegExp(`\\b${v}: '`).test(READER);

const KEYS = new Set(['id', 't', 'a', 'e', 'ar', 's', 'l', 'mo', 'p', 'st', 'pe', 'g', 'n', 'sa', 'ty', 'ss', 'su', 'sn', 'sx']);
const n = { files: 0, words: 0, m: 0, ss: 0, su: 0, sn: 0, sx: 0, max: 0 };
const bad = { read: [], cmp: [], state: [], detail: [], keys: new Set(), en: [], name: new Set(), src: [] };
const files = new Map(), ok = {};
const chipIds = (h) => [...h.matchAll(/data-red-w="([^"]+)"/g)].map((x) => x[1]);
for (const book of Object.keys(BOOKS)) {
  const ruler = read('public/assets/data/compare-ruler/JA1955', `${book}.json`).chapters;
  const want = new Set();
  for (const f of fs.readdirSync(path.join(ROOT, 'hebrew/data', book))) if (/^\d+\.json$/.test(f)) for (const t of read('hebrew/data', book, f)) if (!t.elided && t.text) want.add(t.wordId);
  const seen = new Set();
  for (const [ch, text] of buildBook(book)) {
    files.set(`${book}/${ch}.json`, text);
    n.files++; n.max = Math.max(n.max, Buffer.byteLength(text));
    const d = JSON.parse(text), nums = Object.keys(ruler[ch]).map(Number).filter((x) => x > 0).sort((a, b) => a - b), at = `${book} ${ch}`;
    const ids = d.verses.flatMap((v) => v.words.filter((w) => RR.wordText(w)).map((w) => w.id));
    ids.forEach((x) => seen.add(x));
    const same = (got) => got.length === ids.length && new Set(got).size === ids.length && ids.every((x) => got.includes(x));
    const inOrder = (h) => { const got = chipIds(h); return got.length === ids.length && got.join() === ids.join(); };
    if (!inOrder(RR.textHtml(d, nums[0], nums[nums.length - 1], null, nums))) bad.read.push(at);
    if (!same(nums.flatMap((v) => chipIds(RR.verseRowHtml(d, v, null, nums) || '')))) bad.cmp.push(at);
    for (const s of Object.values(d.senses)) if (/[A-Za-z]/.test(s.join(''))) bad.en.push(`${at} ${s[0]}`);
    for (const v of d.verses) for (const w of v.words) {
      n.words++;
      for (const m of w.m) {
        n.m++;
        for (const k in m) if (!KEYS.has(k)) bad.keys.add(k);
        const st = ['ss', 'su', 'sn', 'sx'].filter((k) => k in m);
        if (st.length !== 1) bad.state.push(m.id); else n[st[0]]++;
        const s = RR.senseOf(d, m);
        if (!s || !s.label || !s.text || /undefined|読めません/.test(s.text)) bad.detail.push(m.id);
        for (const k of ['p', 'st', 'pe', 'g', 'n', 'sa', 'ty']) if (m[k] && !/^unknown/.test(m[k]) && !bad.name.has(`${k}=${m[k]}`) && !(ok[m[k]] ??= named(m[k]))) bad.name.add(`${k}=${m[k]}`);
      }
    }
    /* 詳細は章ごとに3語（先頭・中ほど・末尾）を実際に描く */
    for (const id of [ids[0], ids[ids.length >> 1], ids[ids.length - 1]]) {
      const h = RR.detailHtml(d, id), w = RR.findWord(d, id).w;
      if ((h.match(/data-red-s="/g) || []).length !== w.m.length || !/下書き/.test(h) || /undefined|未割り当て/.test(h)) bad.detail.push(id);
    }
  }
  if (seen.size !== want.size || [...want].some((x) => !seen.has(x))) bad.src.push(book);
}
const few = (a) => [...a].slice(0, 5).join(' / ');
check('全39書・929章の配信データができる', n.files === 929 && Object.keys(BOOKS).length === 39, `${n.words} 語・${n.m} 形態素`);
check('素材の文字のある語が、1つも欠けず配信データに入る', !bad.src.length, few(bad.src));
check('章を読む面：全章で、すべての語が本文の順に1回ずつ出る', !bad.read.length, few(bad.read));
check('1節ずつの比較：全章で、すべての語が1回ずつ出る', !bad.cmp.length, few(bad.cmp));
check('どの形態素も、割り当て済み・未決定・対象外のどれか1つだけを持つ', !bad.state.length, few(bad.state));
check('どの形態素にも、ラベルと、定義か理由が出る', !bad.detail.length, few(bad.detail));
const rep = ['', '20-99', '5-19', '1-4'].map((d) => read('hebrew/assignments', d, 'chapters.json').chapters).flat().reduce((a, c) => ({ ss: a.ss + c.assigned, su: a.su + c.undecided, sn: a.sn + c.entryUndecided }), { ss: 0, su: 0, sn: 0 });
check('件数が割り当ての報告（chapters.json）と合う', ['ss', 'su', 'sn'].every((k) => rep[k] === n[k]) && n.ss + n.su + n.sn + n.sx === n.m, `割り当て済み ${n.ss}・未決定 ${n.su}・見出しごと未決定 ${n.sn}・対象外 ${n.sx}`);
check('配信データの欄は許可したものだけ（英語グロスの欄が無い）', !bad.keys.size, few(bad.keys));
check('ラベル・定義に英字が無い', !bad.en.length, few(bad.en));
check('形態の値に、日本語の名前の無いものが無い', !bad.name.size, few(bad.name));
check('最大のファイルがバケットの上限（2MB）に収まる', n.max < 2097152, `${Math.round(n.max / 1000)} KB`);
const src = fs.readFileSync(path.join(ROOT, 'public/assets/js/account.js'), 'utf8'), lit = /const RED_BOOKS = Object\.freeze\((\{[\s\S]*?\})\);/.exec(src);
check('画面の書・章の一覧が配信データと同じ', JSON.stringify(vm.runInNewContext(`(${lit[1]})`)) === JSON.stringify(BOOKS));

(async () => {
  const store = new Map(); let auth = true, flaky = 1;
  const srv = http.createServer((q, r) => {
    let b = ''; q.setEncoding('utf8'); q.on('data', (x) => { b += x; }); q.on('end', () => {
      const k = q.url.replace('/storage/v1/object/red-edition/', '');
      if (!auth || q.headers.authorization !== 'Bearer test-key') { r.statusCode = 403; return r.end('{}'); }
      if (q.method === 'POST') { if (flaky-- > 0) { r.statusCode = 503; return r.end('{}'); } if (q.headers['x-upsert'] !== 'true' || q.headers['content-type'] !== 'application/json') { r.statusCode = 400; return r.end('{}'); } store.set(k, b); return r.end('{}'); }
      if (!store.has(k)) { r.statusCode = 404; return r.end('{}'); } r.end(store.get(k));
    });
  });
  await new Promise((f) => srv.listen(0, '127.0.0.1', f));
  const run = (...a) => new Promise((f) => execFile(process.execPath, [path.join(ROOT, 'hebrew/tools/upload-delivery.cjs'), ...a], { env: { ...process.env, SUPABASE_URL: `http://127.0.0.1:${srv.address().port}`, SUPABASE_SERVICE_ROLE_KEY: 'test-key' } }, (e, out) => f({ code: e ? e.code : 0, out })));
  const up = await run(), ck = await run('--check');
  check('配置の道具：929ファイルを置き、中身が配信データと同じ（一時的な失敗はやり直す）', up.code === 0 && store.size === 929 && [...files].every(([k, v]) => store.get(k) === v), up.out.trim().split('\n').pop());
  check('配置の道具：--check が ALL PASS', ck.code === 0 && /ALL PASS/.test(ck.out));
  store.set('PSA/23.json', 'x'); const c2 = await run('--check', '--book', 'PSA');
  check('配置の道具：違うファイルが1つあれば --check が失敗する', c2.code === 1 && /PSA\/23\.json/.test(c2.out));
  auth = false; const no = await run('--book', 'RUT');
  check('配置の道具：拒まれたら失敗として終わる', no.code === 1 && /失敗/.test(no.out));
  srv.close();
  console.log(fails ? `\n${fails} 件 FAIL` : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})();
