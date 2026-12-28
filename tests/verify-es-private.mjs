#!/usr/bin/env node
/**
 * verify-es-private.mjs — スペイン語の全面非公開＋英語の未確認明示（キュー #722）
 *
 * 確かめること：
 *   A. Worker：/es・/es/・/es/word/G3056/・/es/search・/es/book/ROM/1/ が 410（GET・HEAD とも）。日本語ページへは寄せない（Location 無し）
 *   B. 他言語は従来どおり：/en/word/*・/sv/word/*・/ja/word/* は語ページ側へ中継、/en の OGP は 410 にならない、/esther 等は 410 にならない
 *   C. sitemap：sitemap-core.xml・sitemap-pages-{ja,en,sv}.xml に /es の URL も hreflang="es" も無い
 *   D. 言語メニュー：index.html・search-tool.html に es のボタンが無い。i18n.js の SUPPORTED に es が無い
 *   E. 英語の未確認の明示（凍結文）：全英語の語ページの冒頭（h1 の直後）、en.json の page.appinfo（AI 節）、日本語の出典・ポリシー（app-shell.js）に一字一句
 *   F. 眠らせて残す：words/es・public/es・assets/i18n/es.json が消えていない
 *
 * 実行：node tests/verify-es-private.mjs
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0; const fails = [];
const ok = (c, m) => { if (c) pass++; else { fails.push(m); console.log('  FAIL ' + m); } };

const EN = 'The Japanese dictionary text has been checked by the author. The English text is a machine translation and has not yet been checked by a native speaker. Corrections are welcome.';
const JA = '辞書の日本語の文面は著者が確認済みです。英語の文面は機械翻訳で、母語話者の確認はまだです。';

/* ---- A / B：Worker ---- */
const calls = [];
globalThis.fetch = async (u, init) => { calls.push(String(u)); return new Response('relayed', { status: 200 }); };
const worker = (await import('../public/_worker.js')).default;
const assetsFetch = async (req) => { const u = new URL(typeof req === 'string' ? req : req.url || String(req)); calls.push('ASSET ' + u.pathname); return new Response('asset', { status: 200 }); };
const env = { ASSETS: { fetch: assetsFetch } };
const run = (p, method = 'GET') => worker.fetch(new Request('https://moreskosh.com' + p, { method }), env, {});

for (const p of ['/es', '/es/', '/es/word/G3056/', '/es/search', '/es/search/λόγος', '/es/book/ROM/1/', '/es/ROM/1/1']) {
  for (const m of ['GET', 'HEAD']) {
    const r = await run(p, m);
    ok(r.status === 410, `A ${m} ${p} は 410（実際 ${r.status}）`);
    ok(!r.headers.get('Location'), `A ${m} ${p} は日本語へ寄せない（Location 無し）`);
  }
}
calls.length = 0;
for (const p of ['/en/word/G3056/', '/sv/word/G3056/', '/ja/word/G3056/']) {
  const r = await run(p);
  ok(r.status === 200 && calls.some((c) => c.includes('moreskosh-words.pages.dev' + p)), `B ${p} は語ページ側へ中継`);
}
ok((await run('/esther')).status !== 410, 'B /esther は 410 にしない');
ok((await run('/en/book/ROM/1/')).status === 200, 'B /en/book/ROM/1/ は静的ページのまま');
ok((await run('/en')).status !== 410, 'B /en は 410 にしない');

/* ---- B2：Preview の語ページは同じブランチ名の語ページ側のプレビューを先に見る（#722 の修正）。本番は従来どおり ---- */
const runAt = (host, p) => worker.fetch(new Request('https://' + host + p), env, {});
{
  const seen = []; const prev = globalThis.fetch;
  globalThis.fetch = async (u) => { seen.push(String(u)); return new Response(String(u).includes('claude-x.moreskosh-words') ? 'branch' : 'prod', { status: String(u).includes('claude-x.moreskosh-words') && globalThis.__nf ? 404 : 200 }); };
  let r = await runAt('claude-x.moreskosh.pages.dev', '/en/word/G3056/');
  ok(await r.text() === 'branch' && seen[0] === 'https://claude-x.moreskosh-words.pages.dev/en/word/G3056/', 'B2 Preview はブランチの語ページ側を先に見る');
  seen.length = 0; globalThis.__nf = true;
  r = await runAt('claude-x.moreskosh.pages.dev', '/en/word/G3056/');
  ok(await r.text() === 'prod' && seen.length === 2 && seen[1] === 'https://moreskosh-words.pages.dev/en/word/G3056/', 'B2 ブランチ側が 200 でなければ本番の語ページ側へ落とす');
  globalThis.__nf = false; seen.length = 0;
  await runAt('moreskosh.com', '/en/word/G3056/');
  await runAt('moreskosh.pages.dev', '/en/word/G3056/');
  await runAt('abcdef12.moreskosh.pages.dev', '/en/word/G3056/');
  ok(seen.length === 3 && seen.every((u) => u.startsWith('https://moreskosh-words.pages.dev/')), 'B2 本番・ハッシュ付き URL は本番の語ページ側のみ');
  globalThis.fetch = async (u) => { seen.push(String(u)); if (String(u).includes('claude-x.')) throw new Error('down'); return new Response('prod'); };
  r = await runAt('claude-x.moreskosh.pages.dev', '/en/word/G3056/');
  ok(await r.text() === 'prod', 'B2 ブランチ側が落ちていても本番へ落ちる');
  globalThis.fetch = prev;
}

/* ---- C：sitemap ---- */
for (const f of ['public/sitemap-core.xml', 'public/sitemap-pages-ja.xml', 'public/sitemap-pages-en.xml', 'public/sitemap-pages-sv.xml']) {
  const s = rd(f);
  ok(!/moreskosh\.com\/es(\/|"|<)/.test(s), `C ${f} に /es の URL が無い`);
  ok(!s.includes('hreflang="es"'), `C ${f} に hreflang="es" が無い`);
}
ok(rd('public/sitemap-core.xml').includes('hreflang="sv"'), 'C sv の hreflang は残る');
ok(rd('public/sitemap-pages-sv.xml').includes('/sv/word/G3056/'), 'C sv の語ページは sitemap に残る');

/* ---- D：言語メニュー ---- */
for (const f of ['public/index.html', 'public/search-tool.html']) {
  const s = rd(f);
  ok(!s.includes('data-lang-btn="es"'), `D ${f} に es のボタンが無い`);
  ok(s.includes('data-lang-btn="en"') && s.includes('data-lang-btn="sv"') && s.includes('data-lang-btn="ja"'), `D ${f} に ja/en/sv のボタンは残る`);
}
const i18n = rd('public/assets/js/i18n.js');
ok(/var SUPPORTED = \['ja', 'en', 'sv'\];/.test(i18n), 'D SUPPORTED は ja/en/sv');
ok(!/pm = window\.location\.pathname\.match\(\/\^\\\/\(ja\|en\|es/.test(i18n), 'D /es は言語プレフィックスとして扱わない');

/* ---- E：未確認の明示 ---- */
const dirs = fs.readdirSync(path.join(ROOT, 'words/en/word'));
let bad = 0;
for (const d of dirs) {
  const h = fs.readFileSync(path.join(ROOT, 'words/en/word', d, 'index.html'), 'utf8');
  const m = /<\/h1>\n<p class="sp-note sp-unverified">([^<]*)<\/p>/.exec(h);
  if (!m || m[1] !== EN) bad++;
}
ok(dirs.length > 4000 && bad === 0, `E 英語の全語ページ（${dirs.length}）の h1 直後に凍結文（不一致 ${bad}）`);
for (const lang of ['ja', 'sv']) {
  const h = rd(`words/${lang}/word/G3056/index.html`);
  ok(!h.includes('sp-unverified'), `E ${lang} の語ページには足さない`);
}
const en = JSON.parse(rd('public/assets/i18n/en.json'));
ok(en['page.appinfo'].includes('<p>' + EN + '</p>'), 'E en.json の出典・ポリシーに凍結文');
const aiEn = en['page.appinfo'].split('On the Use of AI')[1].split('</section>')[0];
ok(aiEn.includes(EN), 'E 凍結文は AI 節の中');
const shell = rd('public/app/ui/app-shell.js');
ok(shell.includes('<p>' + JA + '</p>'), 'E 日本語の出典・ポリシーに凍結文');
ok(shell.split('AIの使用について')[1].split('</section>')[0].includes(JA), 'E 日本語の凍結文は AI 節の中');
const sv = JSON.parse(rd('public/assets/i18n/sv.json'));
ok(!sv['page.appinfo'].includes('machine translation') && !sv['page.appinfo'].includes(JA), 'E sv の出典・ポリシーは変えない');

/* ---- F：眠らせて残す ---- */
ok(fs.readdirSync(path.join(ROOT, 'words/es/word')).length === 4800, 'F words/es の語ページ 4800 が残る');
ok(fs.readdirSync(path.join(ROOT, 'public/es/book')).length === 27, 'F public/es/book が残る');
ok(fs.existsSync(path.join(ROOT, 'public/assets/i18n/es.json')), 'F es.json が残る');

console.log(`\n${fails.length ? 'FAIL' : 'ALL PASS'}  ${pass} 件 PASS` + (fails.length ? `、${fails.length} 件 FAIL` : ''));
process.exit(fails.length ? 1 : 0);
