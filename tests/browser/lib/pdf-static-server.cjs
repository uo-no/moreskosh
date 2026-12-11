/**
 * pdf-static-server.cjs — /pdf の検証用の静的配信（本番の _redirects・_headers の再現）と、HTML の印刷ページ数の計測
 *
 * tests/browser/verify-pdf-page.cjs の配信部分と同じ規則（そちらは単体の実行ファイルなので、共有はこのファイルに写してある。
 * 規則を変えるときは両方を揃える）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const PUB = path.join(ROOT, 'public');
const NET = null;
const zlib = require('zlib');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.tsv': 'text/tab-separated-values; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

/* ───────── 本番の _headers / _redirects の再現（このテストに要る範囲：パスのワイルドカード、! による削除） ───────── */
function parseHeaders() {
  const rules = [];
  let cur = null;
  for (const line of fs.readFileSync(path.join(PUB, '_headers'), 'utf8').split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) { cur = { path: line.trim(), set: [], del: [] }; rules.push(cur); continue; }
    const t = line.trim();
    if (t.startsWith('!')) cur.del.push(t.slice(1).trim().toLowerCase());
    else { const i = t.indexOf(':'); cur.set.push([t.slice(0, i).trim(), t.slice(i + 1).trim()]); }
  }
  return rules;
}
const HEADER_RULES = parseHeaders();
/* * は任意の文字列（splat）、:名前 は1つのパスの区切り（placeholder。Cloudflare Pages の _redirects と同じ。#643） */
const matchPath = (pat, p) => new RegExp('^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/:[A-Za-z]\w*/g, '[^/]+') + '$').test(p);
function headersFor(p) {
  const h = new Map();
  for (const r of HEADER_RULES) {
    if (!matchPath(r.path, p)) continue;
    for (const d of r.del) h.delete(d);
    for (const [k, v] of r.set) h.set(k.toLowerCase(), [k, v]);
  }
  return [...h.values()];
}
/* 本番（Cloudflare Pages）の配信の再現（このテストに要る範囲）
   1. 実在するファイルへのリクエストはそのまま返す。ただし .html の実ファイル名で来たものは、拡張子なしの URL へ 308 で正規化する
      （/pdf-page.html → /pdf-page、/index.html → /）。
   2. それ以外（/pdf のような拡張子なしの URL を含む）は _redirects の規則を上から順に当てる（最初に当たったものだけ）。
      本番では末尾の「/* /index.html 200」が /pdf の .html 補完より先に効く（#438 の本番確認、#1079）。
   3. 書き換え先（200）が拡張子なしなら <名前>.html を返す（/search → /search-tool、/pdf → /pdf-page）。
      書き換え先が .html の実ファイル名なら、1 と同じ正規化の 308 が書き換えの結果として返る（/pdf → /pdf.html → 308 /pdf → … のループ。
      本番で観測、#1079 で予告した失敗パターン）。例外：catch-all の /index.html は本番で 200 で配信されている（アプリの全 URL）ので、
      再現でもそのまま返す〈本番の挙動から推定。INFERRED〉。 */
function parseRedirects() {
  return fs.readFileSync(path.join(PUB, '_redirects'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => { const [from, to, code] = l.split(/\s+/); return { from, to, code }; });
}
const REDIRECTS = parseRedirects();
const isFile = (rel) => { const f = path.join(PUB, rel); return f.startsWith(PUB) && fs.existsSync(f) && fs.statSync(f).isFile(); };
const stripHtml = (rel) => (rel.endsWith('/index.html') ? rel.slice(0, -'index.html'.length) : rel.replace(/\.html$/, ''));
/* → { file } で 200、{ location } で 308（{ location, code } なら _redirects に書かれたコード）、{} で 404 */
function resolvePath(p) {
  if (isFile(p)) return p.endsWith('.html') ? { location: stripHtml(p) } : { file: p };
  for (const r of REDIRECTS) {
    if (!matchPath(r.from, p)) continue;
    const t = r.to;
    /* 転送（301 など。#642 の /fish-gate → /prep）：書かれたコードと行き先をそのまま返す */
    if (/^30[1278]$/.test(r.code || '')) return { location: t, code: Number(r.code) };
    if (t.endsWith('.html')) {
      if (t === '/index.html' && isFile(t)) return { file: t };
      return { location: stripHtml(t) };
    }
    if (isFile(t)) return { file: t };
    if (isFile(t + '.html')) return { file: t + '.html' };
    return {};
  }
  return {};
}
function serve() {
  const srv = http.createServer((req, res) => {
    const reqPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const rv = resolvePath(reqPath);
    if (rv.location) { const q = new URL(req.url, 'http://x').search; res.writeHead(rv.code || 308, { Location: rv.location + q }); res.end(); return; }
    if (!rv.file) { res.writeHead(404); res.end(); return; }
    const f = path.join(PUB, rv.file);
    const hs = { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' };
    for (const [k, v] of headersFor(reqPath)) hs[k] = v;
    if (NET && /gzip/.test(req.headers['accept-encoding'] || '') && /\.(json|js|css|html|tsv)$/.test(f)) {
      hs['Content-Encoding'] = 'gzip';
      res.writeHead(200, hs);
      res.end(zlib.gzipSync(fs.readFileSync(f), { level: 6 }));
      return;
    }
    res.writeHead(200, hs);
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

/* 同じ HTML を Chromium で印刷してページ数を数える（ブラウザの「印刷 → PDF に保存」と同じ印刷経路：CSS の @page と柱） */
async function printPages(browser, html, base, file, { noLocalFonts = false } = {}) {
  let h = html;
  if (noLocalFonts) {
    /* ローカルに Noto が無い環境の再現：local() と和文書体の名前を存在しない名前にし、自前配信の書体（url()）だけで組ませる */
    h = h.replace(/local\("[^"]*"\),\s*/g, '').replace(/src: local\("[^"]*"\)(?:, local\("[^"]*"\))*;/g, 'src: local("__none__");')
      .replace(/"Noto Serif CJK JP", "Noto Serif JP"/g, '"__noCJK__", "Noto Serif JP"');
  }
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.route(base + '/__booklet__', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: h }));
  await page.goto(base + '/__booklet__', { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.emulateMedia({ media: 'print' });
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family + ' ' + f.weight + ' ' + f.style));
  await page.pdf({ path: file, format: 'A4', printBackground: true, preferCSSPageSize: true });
  await ctx.close();
  const buf = fs.readFileSync(file);
  return { pages: (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length, kb: Math.round(buf.length / 1024), fonts: [...new Set(fonts.map((x) => x.split(' ')[0]))] };
}

module.exports = { serve, printPages, PUB, ROOT };
