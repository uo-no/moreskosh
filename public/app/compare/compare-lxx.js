/*
 * compare-lxx.js — 作業台の旧約の材料「七十人訳（LXX）」の読み込み・節の並べ方・行の HTML（キュー #757）。window.CompareLxx を公開する。
 *
 * データ（#756 の生成物。scripts/lxx-swete/）：
 *   /assets/data/lxx-swete/versemap.json      口語訳の節 → 七十人訳の節の対応表
 *   /assets/data/lxx-swete/<書>/<章>.json     七十人訳の章（その章を出すときだけ取得する）
 *
 * 並べ方の決めごと（番号のずれを黙って見せない）
 *   - 行は日本語訳（口語訳）の節番号で並べる。置き場所は対応表だけで決め、番号や本文から推測しない。
 *   - 七十人訳の番号が違う節には［七十人訳 章:節］を添える。
 *   - 対応表に無い節は「対応する節がない」と出す（state＝none）。
 *   - 七十人訳の1つの節に、日本語訳の複数の節の文が入っている所は、本文を最初の行に1度だけ出し、残りの行はその行を指す（state＝ref）。
 *   - 日本語訳のどの節にも対応しない七十人訳の節は、印刷順で直前の対応節の後に置く（kind＝only）。
 *     章の先頭にあるもの（詩篇の題字・番号の無い冒頭の文）は、最初の対応節の前に置く（kind＝title／head）。
 *     章ごと対応の無い2つ（エステル記の冒頭の付加・詩篇151篇）だけは EXTRA_CHAPTERS で場所を決める。
 *   - 章のファイルが1つでも読めなければ、その章全体を「読めなかった」とする（読めた分だけ出すと、欠けが「対応なし」に見えるため）。
 */
(function (root) {
  'use strict';
  const DIR = '/assets/data/lxx-swete/';
  const LABEL = '七十人訳（LXX）';
  /* 画面の文言（2026-12-22 本人確認済み。変えるときは本人に確認する。docs/development/fishgate-lxx-display.md §3） */
  const TEXT = {
    guide: '七十人訳（旧約のギリシャ語訳）です。原語のヘブライ語ではありません。本文はSwete版です。語義の割り当てはしていません。',
    guideEcc: '七十人訳（旧約のギリシャ語訳）です。原語のヘブライ語ではありません。語義の割り当てはしていません。',
    eccBase: '伝道者の書だけは底本が違います。Swete版の電子化にこの書の本文がないため、GLAUxの本文（ギリシャ語版Wikisource由来）で補っています。',
    credit: '本文：Swete版七十人訳（First1KGreek電子化、CC BY-SA 4.0）／見出し語・形態：GLAUx（CC BY-SA 4.0）。改変して使用しています。',
    creditEcc: '本文：GLAUx（ギリシャ語版Wikisource由来、CC BY-SA 3.0）／見出し語・形態：GLAUx（CC BY-SA 4.0）。改変して使用しています。',
    creditSupplied: '「GLAUxで補完」の節の本文：GLAUx（ギリシャ語版Wikisource由来、CC BY-SA 3.0）。',
    creditLink: '出典とライセンス',
    supplied: 'GLAUxで補完',
    suppliedTitle: 'Swete版の電子化で抜けている節です。GLAUxの本文で補っています。',
    none: '（この七十人訳の本文には、対応する節がありません）',
    only: '七十人訳だけにある部分',
    title: '題字',
    head: '番号のない冒頭の文',
    fail: '七十人訳を読み込めませんでした。時間をおいて開き直してください。',
    failRow: '（七十人訳を読み込めませんでした）',
  };
  const CREDIT_URL = '/about-lxx';
  /* 章ごと、口語訳に対応する節の無い章の置き場所：その口語訳の章の、最初の節の前／最後の節の後 */
  const EXTRA_CHAPTERS = { 'EST 1': { file: 'prologue', at: 'before' }, 'PSA 150': { file: '151', at: 'after' } };

  /* '3:1-30' → ['3:1', …, '3:30']。'10:5a' → ['10:5a'] */
  function expand(s) {
    const m = /^([^:]+):(\d+)(?:-(\d+))?([a-z]?)$/.exec(s);
    if (!m) return [s];
    const out = [];
    for (let i = Number(m[2]); i <= Number(m[3] || m[2]); i++) out.push(`${m[1]}:${i}${m[4]}`);
    return out;
  }
  const chOf = (k) => k.slice(0, k.indexOf(':'));
  const vOf = (k) => Number(k.slice(k.indexOf(':') + 1));

  /* 書の対応表を両方向に引ける形にする。to：口語訳の節 → 七十人訳の節（表の順）、from：その逆 */
  function indexBook(pairs) {
    const to = new Map(), from = new Map();
    const push = (m, k, v) => { if (m.has(k)) m.get(k).push(v); else m.set(k, [v]); };
    for (const [a, z] of pairs) { const x = expand(a), y = expand(z); x.forEach((k, i) => { push(to, k, y[i]); push(from, y[i], k); }); }
    return { to, from };
  }

  /* 口語訳の1章を出すのに要る七十人訳の章（ファイル名） */
  function filesFor(ix, book, ch) {
    const files = [];
    for (const [k, list] of ix.to) if (chOf(k) === String(ch)) for (const id of list) if (!files.includes(chOf(id))) files.push(chOf(id));
    const ex = EXTRA_CHAPTERS[`${book} ${ch}`];
    if (ex) files.push(ex.file);
    return files;
  }

  /* 口語訳の1章ぶんの並べ方を決める。data：{ 章: 章の JSON }、verses：口語訳の章の節番号（全部）。
     戻り値：Map 節番号 → { before: [行], main: [行], after: [行] }。行＝{ kind, id, verse } */
  function place(ix, book, ch, data, verses) {
    const c = String(ch);
    const out = new Map(verses.map((v) => [v, { before: [], main: [], after: [] }]));
    const at = (v) => out.get(v) || null;
    /* 七十人訳の節が、この章でいちばん先／後に対応する口語訳の節 */
    const home = (id) => (ix.from.get(id) || []);
    for (const [file, d] of Object.entries(data)) {
      const ex = EXTRA_CHAPTERS[`${book} ${c}`];
      if (ex && ex.file === file) {
        const slot = ex.at === 'before' ? at(verses[0]).before : at(verses[verses.length - 1]).after;
        for (const x of d.verses) slot.push({ kind: x.v === '0' ? 'title' : 'only', id: `${file}:${x.v}`, verse: x });   /* 詩篇151篇の題字 */
        continue;
      }
      let prev = null;   /* 直前の対応節（口語訳の節のキー） */
      const lead = [];
      for (const x of d.verses) {
        const id = `${file}:${x.v}`;
        const h = home(id);
        if (h.length) {
          if (prev === null && lead.length && chOf(h[0]) === c && at(vOf(h[0]))) {
            for (const y of lead) at(vOf(h[0])).before.push({ kind: y.v === '0' && book !== 'PSA' ? 'head' : book === 'PSA' ? 'title' : 'only', id: `${file}:${y.v}`, verse: y });
          }
          /* 文が続けて入っている節（1対多）では、同じ章の中の最後の行を「直前の対応節」とする */
          prev = h.filter((k) => chOf(k) === chOf(h[0])).pop();
          for (const k of h) if (chOf(k) === c && at(vOf(k))) at(vOf(k)).main.push({ kind: 'main', id, verse: x });
        } else if (prev === null) lead.push(x);
        else if (chOf(prev) === c && at(vOf(prev))) at(vOf(prev)).after.push({ kind: 'only', id, verse: x });
      }
    }
    /* 1つの口語訳の節に複数の節が当たるときは、対応表の順 */
    for (const [v, r] of out) { const order = ix.to.get(`${c}:${v}`) || []; r.main.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)); }
    return out;
  }

  /* 章を読む。{ ok: true, … } か { ok: false }（読めなかった） */
  async function load(getJson, book, ch, verses) {
    const vm = await getJson(DIR + 'versemap.json');
    const pairs = vm && vm.lxx && vm.lxx[book];
    if (!Array.isArray(pairs)) return { ok: false, book, ch };
    const ix = indexBook(pairs);
    const files = filesFor(ix, book, ch);
    const got = await Promise.all(files.map((f) => getJson(`${DIR}${book}/${f}.json`)));
    if (got.some((d) => !d || !Array.isArray(d.verses))) return { ok: false, book, ch };
    const data = {};
    files.forEach((f, i) => { data[f] = got[i]; });
    return { ok: true, book, ch, rows: place(ix, book, ch, data, verses) };
  }

  /* 表示する範囲の節について、行の状態を決める。state：text（本文を出す）｜ref（本文は前の行にある）｜none（対応なし） */
  function rowsFor(L, verses) {
    const shown = new Map();
    return verses.map((v) => {
      const r = (L.rows && L.rows.get(v)) || { before: [], main: [], after: [] };
      const main = r.main.map((m) => {
        if (shown.has(m.id)) return { state: 'ref', id: m.id, at: shown.get(m.id) };
        shown.set(m.id, v);
        return { state: 'text', id: m.id, verse: m.verse };
      });
      return { v, before: r.before, main: main.length ? main : [{ state: 'none' }], after: r.after };
    });
  }

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const verseText = (x) => x.w.map((w) => (w[5] || '') + w[0] + (w[1] || '')).join(' ');
  /* 七十人訳の番号の書き方。番号の無い文は章（篇）だけ、エステル記の冒頭の付加は章番号が無い */
  function refText(book, id) {
    const c = chOf(id), v = id.slice(c.length + 1);
    if (c === 'prologue') return `冒頭の付加 ${v}`;
    if (v === '0') return `${c}${book === 'PSA' ? '篇' : '章'}`;
    return `${c}:${v}`;
  }
  const mark = (book, id) => `<span class="cmp-lxx-n">［七十人訳 ${esc(refText(book, id))}］</span>`;
  const textHtml = (x) => (x.base === 'glaux' ? `<span class="cmp-lxx-sup" title="${esc(TEXT.suppliedTitle)}">${esc(TEXT.supplied)}</span>` : '')
    + `<span class="cmp-lxx-t" lang="grc">${esc(verseText(x))}</span>`;

  /* 対応節の行の中身 */
  function mainHtml(L, row) {
    if (!L.ok) return `<span class="cmp-missing">${esc(TEXT.failRow)}</span>`;
    return row.main.map((m) => {
      if (m.state === 'none') return `<span class="cmp-missing" data-lxx="none">${esc(TEXT.none)}</span>`;
      if (m.state === 'ref') return `<span class="cmp-missing" data-lxx="ref">（この節の文は、${m.at}節の行の ${esc(refText(L.book, m.id))} に入っています）</span>`;
      const same = row.main.length === 1 && m.id === `${L.ch}:${row.v}`;
      return `<span class="cmp-lxx-v" data-lxx="text" data-lxx-id="${esc(m.id)}">${same ? '' : mark(L.book, m.id)}${textHtml(m.verse)}</span>`;
    }).join(' ');
  }
  /* 題字・冒頭の文・七十人訳だけにある節の行（節のブロックの中の、対応節の行の前後に置く） */
  function extraHtml(L, list, v) {
    if (!L.ok) return '';
    return list.map((x) => `<div class="cmp-tr cmp-lxx-x" data-v="${v}" data-code="LXX" data-lxx="${x.kind}" data-lxx-id="${esc(x.id)}">`
      + `<span class="cmp-lxx-k">${esc(TEXT[x.kind])}</span>${mark(L.book, x.id)}${textHtml(x.verse)}</div>`).join('');
  }
  /* 面の上（案内と、伝道者の書の底本）と、下（出典） */
  function headHtml(book) {
    const ecc = book === 'ECC';
    return `<p class="cmp-note cmp-lxx-guide">${esc(ecc ? TEXT.guideEcc : TEXT.guide)}</p>` + (ecc ? `<p class="cmp-note cmp-lxx-base">${esc(TEXT.eccBase)}</p>` : '');
  }
  function creditHtml(L, rows) {
    const sup = L.book !== 'ECC' && rows.some((r) => r.main.some((m) => m.state === 'text' && m.verse.base === 'glaux'));
    return `<p class="cmp-lxx-credit">${esc(L.book === 'ECC' ? TEXT.creditEcc : TEXT.credit)}${sup ? esc(TEXT.creditSupplied) : ''} <a href="${CREDIT_URL}" target="_blank" rel="noopener">${esc(TEXT.creditLink)}</a></p>`;
  }
  const tagName = (book) => (book === 'ECC' ? '七十人訳（GLAUx本文）' : '七十人訳（Swete版）');

  root.CompareLxx = { LABEL, TEXT, expand, indexBook, filesFor, place, load, rowsFor, mainHtml, extraHtml, headHtml, creditHtml, tagName, verseText };
})(typeof window !== 'undefined' ? window : globalThis);
