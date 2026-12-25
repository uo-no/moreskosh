/*
 * pastel-shelf.js — PasteL の「集まったもの」（/pastel#collection、キュー #831）。window.PastelShelf を公開する。
 *
 * 並び：貼った箇所のヒートマップ → 文書の棚（教父のカード） → 背景：ヨセフス → 貼った箇所の一覧 → 削除・書き出し（アカウント設定へ）。
 * 点数・達成率・催促・肖像・作った台詞は置かない。カードの中の言葉は、出会った引用そのものだけ。紹介は pastel-authors.js（出典つき）。
 * 著者ごとの5段階（#851）は、姿と棚の形だけで見せる（絵は pastel-figure.js）。件数・割合は出さない。全部集まった著者には、代表の引用を1つ添える。
 * まとめ方と段階の判定は pastel-collection.js。ここは描くだけ。
 */
(function () {
  'use strict';
  const C = window.PastelCollection, Index = window.PastelIndex, Authors = window.PastelAuthors, Figure = window.PastelFigure;
  const esc = (s) => _escH(s);
  const day = (iso) => new Date(iso).toLocaleDateString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric' });

  function heatHtml(rows, books, short) {
    const h = C.heat(rows, books);
    const hit = h.flatMap((b) => b.levels.map((l, i) => (l ? `${short(b.name)} ${i + 1}章` : '')).filter(Boolean));
    const cell = (l) => `<i class="pl-cell" data-l="${l}"></i>`;
    return `<h3>貼った箇所の広がり</h3>
      <div class="pl-heat" role="img" aria-label="貼った章：${esc(hit.join('、'))}">${h.map((b) => `<span class="pl-heat-b">${esc(short(b.name))}</span>${b.levels.map(cell).join('')}`).join('')}</div>
      <p class="pl-legend" aria-hidden="true">${[[1, '1回'], [2, '2回'], [3, '3–4回'], [4, '5回以上']].map(([l, t]) => `<span>${cell(l)}${t}</span>`).join('')}</p>`;
  }

  function quoteHtml(e, name) {
    const seen = new Set();
    const places = e.rows.filter((r) => { const t = name(r); if (seen.has(t)) return false; seen.add(t); return true; });
    return `<li class="pl-q" data-id="${esc(e.id)}">
      <div class="pl-head"><span class="pl-era">${esc(C.section(e))}</span><span class="app-chip">${esc(e.statusLabel)}</span></div>
      <p class="pl-quote" data-ja="${esc(e.id)}" data-file="${esc(e.file)}"></p>
      <div class="pl-places">${places.map((r) => `<button type="button" class="app-btn app-btn--sm" data-open="${esc(r.id)}">${esc(name(r))}</button>`).join('')}</div>
    </li>`;
  }
  const worksHtml = (a, name) => a.works.map((w) => `<h4>『${esc(w.name)}』</h4><ul class="pl-list">${w.quotes.map((q) => quoteHtml(q, name)).join('')}</ul>`).join('');
  /* 全部集まった著者の代表の引用。長いものは途中までで、全文は同じカードの棚の中にある */
  function repHtml(e) {
    return `<div class="pl-rep" data-rep="${esc(e.id)}">
      <div class="pl-head"><span class="pl-era">『${esc(e.work_ja)}』 ${esc(C.section(e))}${e.grade === 'B' ? `（${esc(e.gradeLabel)}）` : ''}</span><span class="app-chip">${esc(e.statusLabel)}</span></div>
      <p class="pl-quote" data-ja="${esc(e.id)}" data-file="${esc(e.file)}"></p>
      <span class="pl-src">出典 ${esc(e.source)} ・ ${esc(e.licence)}</span>
    </div>`;
  }
  /* p＝その著者の段階（pastel-collection.js の progress） */
  function authorHtml(a, name, p, rep) {
    const i = Authors[a.key];
    const land = i && p.stage >= 3 && Figure.scene(i.land) ? ' pl-land' : '';   /* 背景に土地が出たら、土地の行も同じ色にする */
    const head = (i && p.stage ? Figure.figure(a.key, i.land, p.stage) : '') + `<span class="pl-who">${esc(a.name)}</span>`
      + (i ? `<span class="pl-src">時代 ${esc(i.era)}</span><span class="pl-src${land}">土地 ${esc(i.land)}</span><span class="pl-intro">${esc(i.intro)}</span>` : `<span class="pl-src">時代の目安 ${esc(a.era)}</span>`)
      + (p.stage ? Figure.shelf(p.ratio, p.stage) : '');
    const src = i ? `<a class="app-btn app-btn--sm" href="${esc(i.source.url)}" target="_blank" rel="noopener">紹介の出典</a>` : '';
    if (!a.works.length) return `<li class="app-card pl-author">${head}${src}</li>`;
    return `<li class="app-card app-card--mark" data-stage="${p.stage}"><details class="pl-author" data-author="${esc(a.key)}"><summary>${head}</summary>${worksHtml(a, name)}${src}</details>${rep ? repHtml(rep) : ''}</li>`;
  }

  /* 開いた棚の訳文を入れる。読めなければその旨を出し、開き直すともう一度読む */
  async function fill(box, load) {
    await Promise.all([...box.querySelectorAll('[data-ja]:not(.is-ready)')].map(async (el) => {
      try { el.textContent = (await load(el.dataset.file)).ja[el.dataset.ja]; el.classList.add('is-ready'); }
      catch (_) { el.textContent = '読み込めませんでした。開き直してください'; }
    }));
  }

  /* o：{ box, rows, index, books, short, load, open(id) } */
  function render(o) {
    const name = (r) => { const b = o.books.find((x) => x.key === r.book); return C.placeText(r, b ? o.short(b.name) : r.book); };
    const fathers = C.shelves(Index, o.index, o.rows, 'fathers'), jos = C.shelves(Index, o.index, o.rows, 'josephus').filter((a) => a.works.length);
    const met = fathers.filter((a) => a.works.length), rest = fathers.filter((a) => !a.works.length);
    const steps = C.progress(o.index, o.rows);
    const list = (l) => `<ul class="pl-list">${l.map((a) => { const p = steps.get(a.key); return authorHtml(a, name, p, p.stage === 5 && C.representative(Index, o.index, a.key)); }).join('')}</ul>`;
    o.box.innerHTML = !o.rows.length ? '<p class="pl-none">まだありません</p>' : `
      <section>${heatHtml(o.rows, o.books, o.short)}</section>
      <section class="pl-fathers"><h3>文書の棚</h3>${list(met)}
        ${rest.length ? `<details class="pl-rest"><summary class="app-btn app-btn--row">ほかの教父</summary>${list(rest)}</details>` : ''}</section>
      ${jos.length ? `<section class="pl-josephus"><h3>背景：ヨセフス</h3>${list(jos)}</section>` : ''}
      <section><h3>貼った箇所</h3><ul class="pl-list" id="pl-rows">${o.rows.map((r) => `<li><button type="button" class="app-btn app-btn--row" data-open="${esc(r.id)}"><span class="pl-row"><b>${esc(name(r))}</b><span class="pl-row-t">${esc(r.head)}</span><time class="pl-src" datetime="${esc(r.created_at)}">${esc(day(r.created_at))}</time></span></button></li>`).join('')}</ul></section>
      <a class="app-btn app-btn--row" id="pl-manage" href="/account?return=${encodeURIComponent('/pastel#collection')}#pastel">削除・書き出し</a>`;
    for (const d of o.box.querySelectorAll('details[data-author]')) d.addEventListener('toggle', () => { if (d.open) fill(d, o.load); });
    for (const rep of o.box.querySelectorAll('.pl-rep')) fill(rep, o.load);
    o.box.onclick = (ev) => { const b = ev.target.closest('[data-open]'); if (b) o.open(b.dataset.open, b); };
  }

  /* キャラの見本（#852）。/pastel?characters だけで開く確認用で、どこからもリンクしない。保存・通信はしない */
  function samples() {
    const steps = ['出会い', '10%', '40%', '80%', '100%'];
    const row = (cls, name) => `<div class="pl-chars ${cls}">${steps.map((t, i) => `<figure>${Figure.character(name, i + 1)}<figcaption>${t}</figcaption></figure>`).join('')}</div>`;
    return `<h1 class="pl-title">キャラの見本</h1>` + Figure.cast.map((name) => `<section class="pl-lane pl-fathers"><h2>${esc(name)}</h2>
      ${row('is-large', name)}<h3>棚の大きさ（96px）</h3>${row('is-shelf', name)}<h3>小さい表示（32px）</h3>${row('is-small', name)}</section>`).join('');
  }

  window.PastelShelf = { render, day, samples };
})();
