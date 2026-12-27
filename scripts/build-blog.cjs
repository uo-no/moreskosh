#!/usr/bin/env node
/**
 * build-blog.cjs — ブログセクションの生成（キュー #623・最小構成）
 *
 * 入力（正本）：tools/blog/content/ja/**.md（フロントマター付き Markdown）と tools/blog/blog.config.json。
 * 出力（生成物。直接編集しない）：
 *   - public/ja/blog/index.html                         ブログトップ（両シリーズの公開済み記事を1つの一覧に）
 *   - public/ja/blog/<cluster>/index.html               クラスタ索引（公開済みのカテゴリー記事を order 順に）
 *   - public/ja/blog/<cluster>/<slug>/index.html        カテゴリー記事
 *   - public/ja/blog/case/index.html                    判断ケースの索引
 *   - public/ja/blog/case/<slug>/index.html             判断ケース記事
 *   - public/assets/data/blog/link-registry.json        リンクレジストリ（Strong 番号→記事 URL、BOOK＋章→記事 URL）
 *   - public/sitemap-blog.xml と public/sitemap.xml の索引への登録（公開済みの URL があるときだけ）
 *
 * 方針：
 *  - published: false の記事はページを作らず、索引・サイトマップ・リンクレジストリにも載せない。
 *  - 公開済み記事が1本もない索引も生成するが、noindex にしてサイトマップには載せない。
 *  - 記事の追加・公開は Markdown の追加・編集と再生成だけで済む（コードも設定も変えない）。
 *  - 決定的：同じ入力からは同じ出力（時刻・乱数を使わない）。public/ja/blog/ 以下はこの生成器が全部を持ち、出力に無いものは消す。
 *  - JS なしで読める完成 HTML。見た目は /css/static-pages.css（語ページ・章ページと共通）＋ /css/blog.css。
 *  - 依存なし Node。実行: node scripts/build-blog.cjs [--check]（--check は書き込まず、差分があれば exit 1）
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const SRC = path.join(ROOT, 'tools/blog/content');
const CONFIG = path.join(ROOT, 'tools/blog/blog.config.json');
const ORIGIN = 'https://moreskosh.com';
const CHECK = process.argv.includes('--check');

const cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
const LANG = cfg.lang;
const BLOG_DIR = path.join(PUB, LANG, 'blog');
const BLOG_URL = `/${LANG}/blog/`;
const REGISTRY = path.join(PUB, 'assets/data/blog/link-registry.json');
const SITEMAP_BLOG = path.join(PUB, 'sitemap-blog.xml');
const SITEMAP_INDEX = path.join(PUB, 'sitemap.xml');

const readJson = (p) => JSON.parse(fs.readFileSync(path.join(PUB, p), 'utf8'));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fill = (tpl, o) => tpl.replace(/\{(\w+)\}/g, (_, k) => (k in o ? o[k] : `{${k}}`));
const errors = [];
const stop = (msg) => errors.push(msg);

/* ───────── 参照データ（読むだけ） ───────── */
const books = readJson('books.json').NT; // [{key,name,chapters}]
const bookByKey = new Map(books.map((b) => [b.key, b]));
const igsdIndex = readJson('assets/data/igsd/index.json');
const wordByStrong = new Map(igsdIndex.map((e) => [e.strong, e])); // 語ページがある見出し語

/* ───────── フロントマター（必要な分だけの YAML） ─────────
   key: "文字列" | '文字列' | 素の文字列 | true | false | 数値 | ["配列", ...]（JSON の形）
   key:（改行して）  - q: "..."  /    a: "..."  の形のマップの配列（faq 用） */
function scalar(raw, where) {
  const v = raw.trim();
  if (v === '') return '';
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (v.startsWith('"') || v.startsWith('[')) {
    try { return JSON.parse(v); } catch (_) { stop(`${where}: 値を読めない（${v}）`); return ''; }
  }
  if (v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}
function parseFrontMatter(text, where) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) { stop(`${where}: フロントマターがない`); return { fm: {}, body: '' }; }
  const fm = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const kv = /^([A-Za-z_][\w]*):(.*)$/.exec(line);
    if (!kv) { stop(`${where}: フロントマターの行を読めない（${line}）`); continue; }
    const [, key, rest] = kv;
    if (rest.trim() !== '') { fm[key] = scalar(rest, `${where}:${key}`); continue; }
    // ブロックのリスト（マップの配列）
    const list = [];
    while (i + 1 < lines.length && /^\s+/.test(lines[i + 1])) {
      i++;
      const item = /^\s+-\s+([A-Za-z_]\w*):(.*)$/.exec(lines[i]);
      const cont = /^\s+([A-Za-z_]\w*):(.*)$/.exec(lines[i]);
      if (item) list.push({ [item[1]]: scalar(item[2], `${where}:${key}`) });
      else if (cont && list.length) list[list.length - 1][cont[1]] = scalar(cont[2], `${where}:${key}`);
      else stop(`${where}: ${key} の行を読めない（${lines[i]}）`);
    }
    fm[key] = list;
  }
  return { fm, body: m[2] };
}

/* ───────── Markdown → HTML（記事ソースで使う範囲だけ） ─────────
   見出し（## / ###）、段落、引用（>）、表（| … |）、箇条書き（- と 1.、字下げで入れ子）、区切り線（---）、
   強調（**）、コード（`）、リンク（[文字](URL)）。ブロック内の改行は <br> にする（ソースの改行をそのまま表示に使う）。
   ギリシャ文字の連なりは <span lang="grc"> で囲む（フォントと読み上げのため）。 */
const GREEK_RUN = /[\u0370-\u03FF\u1F00-\u1FFF](?:[\u0370-\u03FF\u1F00-\u1FFF\u0300-\u036F\u2019']|\s(?=[\u0370-\u03FF\u1F00-\u1FFF])|[,.·;…]\s?(?=[\u0370-\u03FF\u1F00-\u1FFF]))*/g;
function greekSpans(htmlText) {
  // タグの外側だけを対象にする
  return htmlText.split(/(<[^>]+>)/).map((part) => (part.startsWith('<') ? part : part.replace(GREEK_RUN, (g) => `<span lang="grc" class="bl-grc">${g}</span>`))).join('');
}
function inline(text) {
  let s = esc(text);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => `<a href="${u}">${t}</a>`);
  return greekSpans(s);
}
// 書式なしの表示テキスト（説明文・パンくず・FAQ など）。エスケープしてギリシャ文字の連なりだけを span にする（キュー #675）
const plain = (text) => greekSpans(esc(text));
// 表のセルの見た目の字数（** と ` とリンクの記法を除く）。SHORT_CELL 字以下のセルだけの列は折り返さない
const SHORT_CELL = 8;
const visibleLength = (cell) => Array.from(cell.replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1').replace(/\*\*|`/g, '').trim()).length;
const indentOf = (l) => /^ */.exec(l)[0].length;
const LIST_RE = /^( *)([-*]|\d+\.)\s+(.*)$/;
function renderList(lines, start) {
  // lines[start] は箇条書きの行。同じ字下げの項目の並びを1つのリストにする
  const base = indentOf(lines[start]);
  const first = LIST_RE.exec(lines[start]);
  const ordered = /\d/.test(first[2]);
  const startNo = ordered ? Number(first[2].slice(0, -1)) : 1;
  const items = [];
  let i = start;
  while (i < lines.length) {
    const m = LIST_RE.exec(lines[i]);
    if (!m || m[1].length !== base || /\d/.test(m[2]) !== ordered) break;
    const textLines = [m[3]];
    let children = '';
    i++;
    while (i < lines.length && lines[i].trim() !== '' && indentOf(lines[i]) > base) {
      if (LIST_RE.test(lines[i])) { const r = renderList(lines, i); children += r.html; i = r.next; }
      else { textLines.push(lines[i].trim()); i++; }
    }
    items.push(`<li>${textLines.map(inline).join('<br>')}${children}</li>`);
    if (i < lines.length && lines[i].trim() === '') {
      // 空行をはさんで同じリストが続く場合
      let j = i; while (j < lines.length && lines[j].trim() === '') j++;
      const n = j < lines.length ? LIST_RE.exec(lines[j]) : null;
      if (n && n[1].length === base && /\d/.test(n[2]) === ordered) { i = j; continue; }
      break;
    }
  }
  const tag = ordered ? 'ol' : 'ul';
  return { html: `<${tag}${ordered && startNo !== 1 ? ` start="${startNo}"` : ''}>${items.join('')}</${tag}>`, next: i };
}
const splitRow = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
function markdown(src, where) {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === '') { i++; continue; }
    let m;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) {
      const lv = m[1].length;
      if (lv < 2 || lv > 3) stop(`${where}: 見出しは ## と ### だけを使う（${line}）`);
      out.push({ type: 'h' + lv, text: m[2].trim(), html: `<h${lv}>${inline(m[2].trim())}</h${lv}>` });
      i++; continue;
    }
    if (/^-{3,}\s*$/.test(line)) { out.push({ type: 'hr', html: '<hr>' }); i++; continue; }
    if (line.startsWith('>')) {
      const q = [];
      while (i < lines.length && lines[i].startsWith('>')) { q.push(lines[i].replace(/^>\s?/, '')); i++; }
      out.push({ type: 'quote', html: `<blockquote><p>${q.map(inline).join('<br>')}</p></blockquote>` });
      continue;
    }
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) { rows.push(splitRow(lines[i])); i++; }
      // 本文のセルがすべて短い列（「判定」など）は折り返さない（キュー #675。見た目は blog.css の .bl-short）
      const short = head.map((_, ci) => rows.length > 0 && rows.every((r) => visibleLength(r[ci] || '') <= SHORT_CELL));
      const td = (c, ci) => `<td${short[ci] ? ' class="bl-short"' : ''}>${inline(c)}</td>`;
      out.push({ type: 'table', html: `<div class="bl-table"><table><thead><tr>${head.map((c) => `<th scope="col">${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map(td).join('')}</tr>`).join('')}</tbody></table></div>` });
      continue;
    }
    if (LIST_RE.test(line)) { const r = renderList(lines, i); out.push({ type: 'list', html: r.html }); i = r.next; continue; }
    // 段落（空行・見出し・引用・表・箇条書きで終わる）
    const p = [];
    while (i < lines.length && lines[i].trim() !== '' && !/^#{1,6}\s/.test(lines[i]) && !lines[i].startsWith('>') && !LIST_RE.test(lines[i]) && !/^-{3,}\s*$/.test(lines[i]) && !lines[i].trim().startsWith('|')) { p.push(lines[i].trim()); i++; }
    out.push({ type: 'p', text: p.join('\n'), html: `<p>${p.map(inline).join('<br>')}</p>` });
  }
  return out;
}

/* ───────── 記事の読み込みと検査 ───────── */
const REQUIRED = ['title', 'slug', 'series', 'description', 'datePublished', 'dateModified', 'query', 'lemmas', 'refs', 'published'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const clusterById = new Map(cfg.clusters.map((c) => [c.id, c]));
function parseRef(r, where) {
  const m = /^([1-3]?[A-Z]{2,3}) (\d+):(\d+)$/.exec(r);
  if (!m) { stop(`${where}: refs の形が「BOOK 章:節」でない（${r}）`); return null; }
  const b = bookByKey.get(m[1]);
  if (!b) { stop(`${where}: refs の書（${m[1]}）が新約の書に無い`); return null; }
  const ch = Number(m[2]), v = Number(m[3]);
  if (ch < 1 || ch > b.chapters) { stop(`${where}: refs の章が範囲外（${r}）`); return null; }
  const toks = readJson(`bible_data/nt/${b.key}/${ch}.json`);
  if (!toks.some((t) => Number(t.verse) === v)) { stop(`${where}: refs の節が本文に無い（${r}）`); return null; }
  return { book: b, ch, v, key: r };
}
function listMd(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? listMd(p) : d.name.endsWith('.md') ? [p] : [];
  });
}
const articles = [];
for (const file of listMd(path.join(SRC, LANG))) {
  const where = path.relative(ROOT, file);
  const { fm, body } = parseFrontMatter(fs.readFileSync(file, 'utf8'), where);
  for (const k of REQUIRED) if (!(k in fm)) stop(`${where}: 必須項目 ${k} がない`);
  if (fm.series !== 'category' && fm.series !== 'case') { stop(`${where}: series は category か case`); continue; }
  if (typeof fm.published !== 'boolean') stop(`${where}: published は true か false`);
  if (!Array.isArray(fm.lemmas) || fm.lemmas.some((s) => !/^G\d+[a-z]?$/.test(s))) stop(`${where}: lemmas は "G数字" の配列`);
  if (!Array.isArray(fm.refs)) stop(`${where}: refs は配列`);
  if (fm.dateModified && !DATE.test(fm.dateModified)) stop(`${where}: dateModified は YYYY-MM-DD`);
  if (fm.datePublished && !DATE.test(fm.datePublished)) stop(`${where}: datePublished は YYYY-MM-DD`);
  if (fm.published && !fm.datePublished) stop(`${where}: 公開する記事（published: true）は datePublished が要る`);
  let url;
  if (fm.series === 'category') {
    if (!clusterById.has(fm.cluster)) { stop(`${where}: cluster（${fm.cluster}）が設定ファイルの clusters に無い`); continue; }
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(fm.slug || '')) stop(`${where}: slug は英小文字・数字・ハイフン`);
    url = `${BLOG_URL}${fm.cluster}/${fm.slug}/`;
  } else {
    if (!/^[a-z0-9]+-\d+(-\d+)?-g\d+[a-z]?-[a-z]+$/.test(fm.slug || '')) stop(`${where}: 判断ケースの slug は <book>-<chapter>[-<verse>]-g<strong>-<lemma>`);
    if (!Array.isArray(fm.faq) || !fm.faq.length || fm.faq.some((x) => !x.q || !x.a)) stop(`${where}: 判断ケース記事には faq（q と a の組の配列）が要る`);
    url = `${BLOG_URL}case/${fm.slug}/`;
  }
  const refs = (fm.refs || []).map((r) => parseRef(r, where)).filter(Boolean);
  const blocks = markdown(body, where);
  articles.push({ file: where, fm, url, refs, blocks });
}
// URL の重複
const seenUrl = new Map();
for (const a of articles) { if (seenUrl.has(a.url)) stop(`${a.file}: URL が ${seenUrl.get(a.url)} と重複（${a.url}）`); seenUrl.set(a.url, a.file); }

/* 判断ケース記事の構成：見出し直下の答えの要約（1段落）→ 設定ファイルの caseSections の順の節 */
for (const a of articles.filter((x) => x.fm.series === 'case')) {
  const firstH = a.blocks.findIndex((b) => b.type === 'h2');
  const lead = a.blocks.slice(0, firstH < 0 ? a.blocks.length : firstH);
  if (lead.length !== 1 || lead[0].type !== 'p') stop(`${a.file}: 判断ケース記事は、最初の ## の前に「答えの要約」の段落を1つだけ置く`);
  const heads = a.blocks.filter((b) => b.type === 'h2').map((b) => b.text);
  if (JSON.stringify(heads) !== JSON.stringify(cfg.caseSections)) stop(`${a.file}: ## の見出しが設定ファイルの caseSections と一致しない（${heads.join(' / ')}）`);
}

if (errors.length) { for (const e of errors) console.error('STOP: ' + e); process.exit(2); }

/* ───────── 公開済みの記事 ───────── */
const published = articles.filter((a) => a.fm.published);
const byDateDesc = (a, b) => (a.fm.datePublished < b.fm.datePublished ? 1 : a.fm.datePublished > b.fm.datePublished ? -1 : a.url < b.url ? -1 : 1);
const orderOf = (a) => (typeof a.fm.order === 'number' ? a.fm.order : Infinity);
const byOrder = (a, b) => orderOf(a) - orderOf(b) || (a.fm.slug < b.fm.slug ? -1 : 1);
const clusterArticles = (id) => published.filter((a) => a.fm.series === 'category' && a.fm.cluster === id).sort(byOrder);
const caseArticles = () => published.filter((a) => a.fm.series === 'case').sort(byDateDesc);
const seriesLabel = (a) => (a.fm.series === 'case' ? cfg.series.case.label : `${cfg.series.category.label}・${clusterById.get(a.fm.cluster).label}`);

/* ───────── 殻 ───────── */
const L = cfg.labels;
function jsonldTag(obj) { return `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>\n`; }
// 索引のフッターの導線（キュー #910）。検索と FishGate へ各1件。記事ページには置かない
const footerLinks = `<p class="bl-foot-links">${cfg.footerLinks.map((l) => `<a href="${l.url}">${esc(l.label)}</a>`).join('')}</p>\n`;
function shell({ title, desc, canon, ogType, jsonld, body, noindex, withFooterLinks }) {
  return `<!doctype html>
<html lang="${LANG}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${noindex ? '<meta name="robots" content="noindex">\n' : ''}<link rel="canonical" href="${ORIGIN}${canon}">
<meta property="og:type" content="${ogType}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${ORIGIN}${canon}">
<link rel="stylesheet" href="/css/tokens.css">
<link rel="stylesheet" href="/css/static-pages.css">
<link rel="stylesheet" href="/css/blog.css">
${jsonld ? jsonldTag(jsonld) : ''}</head>
<body>
<header class="sp-top"><a href="/${LANG}">BibleGreen</a></header>
<main class="sp-main bl-main">
${body}
</main>
<footer class="sp-foot">
${withFooterLinks ? footerLinks : ''}<h2>${esc(L.credits)}</h2>
<ul>
${cfg.credits.map((c) => `<li>${esc(c)}</li>`).join('\n')}
</ul>
</footer>
</body>
</html>
`;
}
const pageTitle = (t) => `${t}｜${cfg.blogLabel}｜BibleGreen`;
function crumbs(list) { // [{name, url}]
  return `<nav class="bl-crumbs" aria-label="パンくずリスト"><ol>${list.map((c, i) => `<li>${i < list.length - 1 ? `<a href="${c.url}">${plain(c.name)}</a>` : `<span aria-current="page">${plain(c.name)}</span>`}</li>`).join('')}</ol></nav>`;
}
function breadcrumbLd(list) {
  return { '@type': 'BreadcrumbList', itemListElement: list.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: ORIGIN + c.url })) };
}
function articleItem(a) {
  return `<li><p class="bl-series">${esc(seriesLabel(a))}</p><p class="bl-title"><a href="${a.url}">${inline(a.fm.title)}</a></p><p class="bl-desc">${plain(a.fm.description)}</p></li>`;
}
const articleList = (list) => (list.length ? `<ul class="bl-list">${list.map(articleItem).join('')}</ul>` : `<p class="bl-empty">${esc(cfg.emptyText)}</p>`);

/* ───────── 記事ページ ───────── */
function bridgeSection(a) {
  if (!a.refs.length) return '';
  return `<section class="bl-bridge"><h2>${esc(L.bridge)}</h2><ul>${a.refs.map((r) => `<li><a href="/${LANG}/${r.book.key}/${r.ch}/${r.v}">${esc(fill(L.bridgeLink, { book: r.book.name, chapter: r.ch, verse: r.v }))}</a></li>`).join('')}</ul></section>`;
}
function relatedSection(a, siblings) {
  const items = [];
  if (siblings) {
    const i = siblings.indexOf(a);
    if (siblings[i - 1]) items.push(`<li><a href="${siblings[i - 1].url}" rel="prev">${esc(L.prevArticle)}：${inline(siblings[i - 1].fm.title)}</a></li>`);
    if (siblings[i + 1]) items.push(`<li><a href="${siblings[i + 1].url}" rel="next">${esc(L.nextArticle)}：${inline(siblings[i + 1].fm.title)}</a></li>`);
  }
  for (const s of a.fm.lemmas) {
    const w = wordByStrong.get(s);
    if (w) items.push(`<li><a href="/${LANG}/word/${s}/">${inline(fill(L.wordPage, { lemma: w.lemma.normalize('NFC'), strong: s }))}</a></li>`);
  }
  const chs = [];
  for (const r of a.refs) { const k = `${r.book.key} ${r.ch}`; if (!chs.some((c) => c.k === k)) chs.push({ k, r }); }
  for (const { r } of chs) items.push(`<li><a href="/${LANG}/book/${r.book.key}/${r.ch}/">${esc(fill(L.chapterPage, { book: r.book.name, chapter: r.ch }))}</a></li>`);
  return items.length ? `<section class="bl-related"><h2>${esc(L.related)}</h2><ul>${items.join('')}</ul></section>` : '';
}
function articleLd(a, crumbList, extra) {
  const art = {
    '@type': 'Article', headline: a.fm.title, description: a.fm.description, inLanguage: LANG,
    datePublished: a.fm.datePublished, dateModified: a.fm.dateModified || a.fm.datePublished,
    mainEntityOfPage: ORIGIN + a.url, url: ORIGIN + a.url,
    author: { '@type': 'Organization', name: cfg.publisherName, url: ORIGIN + '/' },
    publisher: { '@type': 'Organization', name: cfg.publisherName, url: ORIGIN + '/' },
  };
  return { '@context': 'https://schema.org', '@graph': [art, ...(extra || []), breadcrumbLd(crumbList)] };
}
function buildCategory(a) {
  const c = clusterById.get(a.fm.cluster);
  const list = [{ name: 'BibleGreen', url: `/${LANG}` }, { name: cfg.blogLabel, url: BLOG_URL }, { name: c.label, url: `${BLOG_URL}${c.id}/` }, { name: a.fm.title, url: a.url }];
  const body = [
    crumbs(list),
    `<article class="bl-article">`,
    `<p class="bl-series">${esc(seriesLabel(a))}</p>`,
    `<h1>${inline(a.fm.title)}</h1>`,
    a.blocks.map((b) => b.html).join('\n'),
    `</article>`,
    bridgeSection(a),
    relatedSection(a, clusterArticles(c.id)),
  ].filter(Boolean).join('\n');
  return shell({ title: pageTitle(a.fm.title), desc: a.fm.description, canon: a.url, ogType: 'article', jsonld: articleLd(a, list), body });
}
function buildCase(a) {
  const list = [{ name: 'BibleGreen', url: `/${LANG}` }, { name: cfg.blogLabel, url: BLOG_URL }, { name: cfg.series.case.indexTitle, url: `${BLOG_URL}case/` }, { name: a.fm.title, url: a.url }];
  const firstH = a.blocks.findIndex((b) => b.type === 'h2');
  const summary = a.blocks[0];
  const faq = a.fm.faq;
  const body = [
    crumbs(list),
    `<article class="bl-article bl-case">`,
    `<p class="bl-series">${esc(seriesLabel(a))}</p>`,
    `<h1>${inline(a.fm.title)}</h1>`,
    `<p class="bl-answer" id="answer">${summary.html.slice(3, -4)}</p>`,
    a.blocks.slice(firstH).map((b) => b.html).join('\n'),
    `</article>`,
    bridgeSection(a),
    relatedSection(a, null),
    `<section class="bl-faq"><h2>${esc(L.faq)}</h2><dl>${faq.map((x) => `<dt>${plain(x.q)}</dt><dd>${plain(x.a)}</dd>`).join('')}</dl></section>`,
  ].filter(Boolean).join('\n');
  const faqLd = { '@type': 'FAQPage', mainEntity: faq.map((x) => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } })) };
  return shell({ title: pageTitle(a.fm.title), desc: a.fm.description, canon: a.url, ogType: 'article', jsonld: articleLd(a, list, [faqLd]), body });
}

/* ───────── 索引 ───────── */
function buildTop() {
  const seriesBlocks = [
    `<section class="bl-series-intro"><h2>${esc(cfg.series.category.label)}</h2><p>${plain(cfg.series.category.description)}</p><ul>${cfg.clusters.map((c) => `<li><a href="${BLOG_URL}${c.id}/">${esc(c.label)}</a></li>`).join('')}</ul></section>`,
    `<section class="bl-series-intro"><h2>${esc(cfg.series.case.label)}</h2><p>${plain(cfg.series.case.description)}</p><ul><li><a href="${BLOG_URL}case/">${esc(cfg.series.case.indexTitle)}</a></li></ul></section>`,
  ];
  const all = [...published].sort(byDateDesc);
  const body = [`<h1>${esc(cfg.blogLabel)}</h1>`, `<section class="bl-index"><h2>${esc(L.seriesIndex)}</h2>${articleList(all)}</section>`, ...seriesBlocks].join('\n');
  const desc = `${cfg.series.category.description}${cfg.series.case.description}`;
  return { html: shell({ title: `${cfg.blogLabel}｜BibleGreen`, desc, canon: BLOG_URL, ogType: 'website', body, noindex: !all.length, withFooterLinks: true }), count: all.length };
}
function buildCluster(c) {
  const list = clusterArticles(c.id);
  const crumbList = [{ name: 'BibleGreen', url: `/${LANG}` }, { name: cfg.blogLabel, url: BLOG_URL }, { name: c.label, url: `${BLOG_URL}${c.id}/` }];
  const body = [crumbs(crumbList), `<p class="bl-series">${esc(cfg.series.category.label)}</p>`, `<h1>${esc(c.label)}</h1>`, `<p class="bl-lead">${plain(c.description)}</p>`,
    list.length ? `<ol class="bl-list">${list.map(articleItem).join('')}</ol>` : `<p class="bl-empty">${esc(cfg.emptyText)}</p>`].join('\n');
  return { html: shell({ title: pageTitle(c.label), desc: c.description, canon: `${BLOG_URL}${c.id}/`, ogType: 'website', body, noindex: !list.length, withFooterLinks: true }), count: list.length };
}
function buildCaseIndex() {
  const list = caseArticles();
  const crumbList = [{ name: 'BibleGreen', url: `/${LANG}` }, { name: cfg.blogLabel, url: BLOG_URL }, { name: cfg.series.case.indexTitle, url: `${BLOG_URL}case/` }];
  const body = [crumbs(crumbList), `<h1>${esc(cfg.series.case.indexTitle)}</h1>`, `<p class="bl-lead">${plain(cfg.series.case.description)}</p>`, articleList(list)].join('\n');
  return { html: shell({ title: pageTitle(cfg.series.case.indexTitle), desc: cfg.series.case.description, canon: `${BLOG_URL}case/`, ogType: 'website', body, noindex: !list.length }), count: list.length };
}

/* ───────── 生成 ───────── */
const files = new Map(); // 絶対パス → 内容
const sitemapUrls = [];
const pageFile = (url) => path.join(PUB, ...url.split('/').filter(Boolean), 'index.html');
const top = buildTop();
files.set(pageFile(BLOG_URL), top.html);
if (top.count) sitemapUrls.push(BLOG_URL);
for (const c of cfg.clusters) {
  const r = buildCluster(c);
  files.set(pageFile(`${BLOG_URL}${c.id}/`), r.html);
  if (r.count) sitemapUrls.push(`${BLOG_URL}${c.id}/`);
}
const ci = buildCaseIndex();
files.set(pageFile(`${BLOG_URL}case/`), ci.html);
if (ci.count) sitemapUrls.push(`${BLOG_URL}case/`);
for (const a of [...published].sort((x, y) => (x.url < y.url ? -1 : 1))) {
  files.set(pageFile(a.url), a.fm.series === 'case' ? buildCase(a) : buildCategory(a));
  sitemapUrls.push(a.url);
}

/* リンクレジストリ（公開済み記事のみ） */
const byStrong = {}, byChapter = {};
const push = (o, k, v) => { (o[k] = o[k] || []); if (!o[k].includes(v)) o[k].push(v); };
for (const a of published) {
  for (const s of a.fm.lemmas) push(byStrong, s, a.url);
  for (const r of a.refs) push(byChapter, `${r.book.key} ${r.ch}`, a.url);
}
const sortObj = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k].sort()]));
files.set(REGISTRY, JSON.stringify({
  _meta: { description: 'ブログ記事へのリンクレジストリ（キュー #623）。公開済み記事のみ。byStrong：Strong 番号→記事 URL の配列、byChapter："BOOK 章"→記事 URL の配列。生成物：scripts/build-blog.cjs。直接編集しない。', origin: ORIGIN },
  byStrong: sortObj(byStrong), byChapter: sortObj(byChapter),
}, null, 1) + '\n');

/* サイトマップ：公開済みの URL があるときだけ sitemap-blog.xml を作り、sitemap.xml（index）に登録する */
const BLOG_SM_LOC = `${ORIGIN}/sitemap-blog.xml`;
const smEntry = `  <sitemap>\n    <loc>${BLOG_SM_LOC}</loc>\n  </sitemap>\n`;
let smIndex = fs.readFileSync(SITEMAP_INDEX, 'utf8').replace(smEntry, '');
const removeFiles = [];
if (sitemapUrls.length) {
  const sm = ['<?xml version="1.0" encoding="UTF-8"?>', '<!-- 生成物（scripts/build-blog.cjs）。直接編集しない。公開済みのブログ URL。 -->', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'];
  for (const u of sitemapUrls) sm.push(`  <url>\n    <loc>${ORIGIN}${u}</loc>\n  </url>`);
  sm.push('</urlset>');
  files.set(SITEMAP_BLOG, sm.join('\n') + '\n');
  smIndex = smIndex.replace('</sitemapindex>', smEntry + '</sitemapindex>');
} else if (fs.existsSync(SITEMAP_BLOG)) removeFiles.push(SITEMAP_BLOG);
files.set(SITEMAP_INDEX, smIndex);

/* ───────── 書き出し ───────── */
let changed = 0;
const changedList = [];
for (const [abs, content] of files) {
  const cur = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
  if (cur !== content) {
    changed++; changedList.push(path.relative(ROOT, abs));
    if (!CHECK) { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, content); }
  }
}
/* public/ja/blog/ 以下で出力に無いもの（非公開に戻した記事など）を消す */
function walk(dir) { return fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)])) : []; }
for (const f of walk(BLOG_DIR)) if (!files.has(f)) removeFiles.push(f);
for (const f of removeFiles) {
  changed++; changedList.push('削除 ' + path.relative(ROOT, f));
  if (!CHECK) {
    fs.rmSync(f);
    for (let d = path.dirname(f); d.startsWith(BLOG_DIR) && d !== BLOG_DIR && fs.readdirSync(d).length === 0; d = path.dirname(d)) fs.rmdirSync(d);
  }
}
console.log(JSON.stringify({
  articles: articles.length, published: published.length, pages: [...files.keys()].filter((f) => f.startsWith(BLOG_DIR)).length,
  sitemapUrls: sitemapUrls.length, changedFiles: changed, changed: changedList, check: CHECK,
}, null, 1));
if (CHECK && changed) process.exit(1);
