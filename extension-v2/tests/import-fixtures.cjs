/**
 * import-fixtures.cjs — 取り込み（#564）の試験用ページ（3サイト・ルカ2章）
 *
 * #558 の保存 DOM は手元に無いため、#558 の実測をまとめた work/prep-extension-v1 の extension/SPEC-v1.md の
 * 「サイト別の抽出規則」に書かれた構造をなぞって作る。本文はダミーの文字列だけで、実在の訳文は入れない。
 * 確かめたい構造（各サイト）：
 *   PRS          div.v[id]・span.vn（番号）・ruby の rt/rp（ふりがな）・詩の続き [for]・__NEXT_DATA__ の訳名・著作権表示
 *   YouVersion   span[data-usfm] の連結（詩の続き・空の span）・[class$="_label"]（番号）・_note（脚注）・タイトルの訳名
 *   BibleGateway span.text.Luke-2-n・見出し内の同じ class・versenum/chapternum・footnote/crossreference・indent-1-breaks・woj・version- の訳名
 * どのサイトも 31節は置かない（「取れなかった節」の確認用）。
 */
'use strict';

const N = 52;
const MISSING = 31;
const jaText = (v) => `第${v}節のダミー本文です`;
const enText = (v) => `dummy text of verse ${v}`;

function prs() {
  let body = '';
  for (let v = 1; v <= N; v++) {
    if (v === MISSING) continue;
    let inner = `<span class="vn">${v}</span>${jaText(v)}`;
    if (v === 2) inner += '<ruby>漢字<rp>(</rp><rt>かんじ</rt><rp>)</rp></ruby>を含む';
    body += `<div class="v" id="LUK.2.${v}" style="height:120px">${inner}</div>`;
    if (v === 14) body += '<div class="q" for="LUK.2.14">詩の続きの行</div><div class="q" for="LUK.2.14">さらに続く行</div>';
  }
  const next = { props: { pageProps: { chapter: { versionName: '聖書 新改訳2017 (SKY17)', versionCode: 'sky17', chapterUsfm: 'LUK.2' } } } };
  return `<!doctype html><html><head><meta charset="utf-8"><title>ルカの福音書 2章（試験用）</title></head><body style="margin:0">`
    + `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(next)}</script>`
    + `<main style="padding-top:40px"><div id="bible-body"><div class="--bible-content">${body}</div>`
    + `<div class="--bible-copyright"><p>聖書 新改訳2017 ©試験用の表示<br>（ダミー）</p></div></div></main></body></html>`;
}

function yv(title) {
  let body = '';
  for (let v = 1; v <= N; v++) {
    if (v === MISSING) continue;
    const label = `<span class="ChapterContent_label">${v}</span>`;
    const content = `<span class="ChapterContent_content__ab2">${jaText(v)}</span>`;
    const note = v === 2 ? '<span class="ChapterContent_note__ab3"><span>脚注のダミー</span></span>' : '';
    body += `<span data-usfm="LUK.2.${v}" class="ChapterContent_verse__ab0" style="display:block;height:120px">${label}${content}${note}</span>`;
    if (v === 14) body += '<span data-usfm="LUK.2.14" class="ChapterContent_verse__ab0"><span class="ChapterContent_content__ab2">詩の続きの行</span></span><span data-usfm="LUK.2.14" class="ChapterContent_verse__ab0"></span>';
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title || 'ルカによる福音書 2 | 新共同訳 Bible - Bible App'}</title></head><body style="margin:0">`
    + `<main style="padding-top:40px"><div data-usfm="LUK.2" class="ChapterContent_chapter__x">${body}</div></main></body></html>`;
}

function bg() {
  let body = '<h3><span class="text Luke-2-1">Heading inside the first verse class</span></h3>';
  for (let v = 1; v <= N; v++) {
    if (v === MISSING) continue;
    const num = v === 1 ? '<span class="chapternum">2 </span>' : `<sup class="versenum">${v} </sup>`;
    let text = enText(v);
    if (v === 2) text += '<sup class="footnote">[<a href="#f">a</a>]</sup> and more<sup class="crossreference">(<a href="#c">A</a>)</sup>';
    if (v === 10) text = `<span class="woj">${enText(v)} spoken</span>`;
    body += `<p><span class="text Luke-2-${v}" style="display:block;height:120px">${num}${text}</span></p>`;
    if (v === 14) body += '<p class="line"><span class="text Luke-2-14"><span class="indent-1-breaks">&nbsp;&nbsp;</span>poetry continuation</span></p>';
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>Luke 2 NIV（試験用）</title></head><body style="margin:0">`
    + `<main style="padding-top:40px"><div class="passage-text"><div class="passage-content passage-class-0"><div class="version-NIV result-text-style-normal text-html"><div class="std-text">${body}</div></div></div></div>`
    + `<div class="publisher-info-bottom"><strong>New International Version</strong></div></main></body></html>`;
}

module.exports = {
  N, MISSING,
  pages: {
    prs: { url: 'https://prs.app/ja/bible/luk.2.sky17', html: prs },
    yv: { url: 'https://www.bible.com/bible/1819/LUK.2.JA1955?imp=1', html: () => yv() },
    bg: { url: 'https://www.biblegateway.com/passage/?search=Luke+2&version=NIV&imp=1', html: bg },
  },
  // #585：実機（日本語 UI）で出たタイトル「… | 新共同訳 聖書 - 聖書アプリ」の YouVersion。pages には入れない（v1 との同値比較の対象外）
  extra: {
    yvJa: { url: 'https://www.bible.com/bible/1819/LUK.2.JA1955?imp=2', html: () => yv('ルカによる福音書 2 | 新共同訳 聖書 - 聖書アプリ') },
  },
};
