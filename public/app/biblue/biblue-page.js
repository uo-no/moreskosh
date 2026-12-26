/*
 * biblue-page.js — BiBlue（/biblue、キュー #865）の画面。本棚がそのまま道になる。
 *
 * 画面は URL のハッシュで決まる：なし＝本棚（初回だけ、どこから始めるかを聞く）、#<本>＝ステップの一覧、#<本>/<ステップ>＝ステップ。
 * 本を開く入口は、本棚の表紙のボタン1つだけ。ホバー（マウス）と押す操作は、表紙を見せるだけ。
 * 引用カード・証人の声・出会いの場面は PasteL の部品（pastel-shelf.js・pastel-record.js・css/pastel.css）をそのまま使う。一行は biblue-road.js に写した訳文の1文。
 * 歩みはこの端末の中だけに保存する（App.storage）。アカウントには保存せず、PasteL の「集まったもの」とも合算しない。
 * 作った言葉を話すのは、おしゃべりロバ（SAY）だけ。数字（件数・割合・残り）、催促、採点は出さない。
 */
(function () {
  'use strict';
  const Road = window.BiblueRoad, Index = window.PastelIndex, C = window.PastelCollection, Shelf = window.PastelShelf, Figure = window.PastelFigure, Save = window.PastelSave;
  const Store = window.App.storage;
  const $ = (id) => document.getElementById(id), esc = (s) => _escH(s);
  const main = $('bb-view');
  const top = () => window.scrollTo({ top: 0, behavior: 'instant' });   /* 画面が替わるときは、長い画面を巻き戻す動きを見せない */
  const NAME = { GEN: '創世記' };
  const SAY = {
    start: 'こんにちは。この本棚が、聖書の道だよ。',
    meet: 'この箇所を、ずっと昔に読んだ人がいるよ。',
    done: 'はじまりの本を、いっしょに歩いたね。',
  };

  const cache = new Map();
  function load(url) {
    if (!cache.has(url)) cache.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).catch((e) => { cache.delete(url); throw e; }));
    return cache.get(url);
  }
  const place = (s) => C.placeText({ chapter: s.ch, verse: s.from, verse_end: s.to }, NAME[s.book]);
  const donkey = (pose, text) => `<div class="bb-donkey">${Figure.donkey(pose)}<p class="app-card">${esc(text)}</p></div>`;
  const ribbon = '<i class="bb-ribbon" aria-hidden="true"></i>';

  let state = Store.getBiblue();
  const keep = (next) => { state = next; const ok = Store.setBiblue(next); where(); return ok; };
  function where() {
    const bk = state.at && Road.book(state.at.book), s = bk && Road.stepOf(bk, state.at.step);
    $('bb-at').hidden = !bk;
    $('bb-at').innerHTML = bk ? `${ribbon}<span class="app-vh">現在地：</span>${esc(bk.name)}${s ? ` ${esc(place(s))}` : ''}` : '';
  }

  /* ───────── 本棚 ───────── */
  let picking = false;   /* 「今読んでいる箇所から始める」：表紙のボタンが「ここから始める」になる */
  function spine(bk) {
    const done = Road.bookDone(state, bk), at = state.at && state.at.book === bk.id;
    return `<li class="bb-book" data-book="${bk.id}"><button type="button" class="bb-spine${done ? ' is-done' : ''}" aria-expanded="false" aria-label="${esc(`${bk.name}（${bk.range}）${done ? '、読み終えた本' : ''}${at ? '、しおり' : ''}`)}">${at ? ribbon : ''}<span class="bb-spine-t">${esc(bk.name)}${bk.brief ? `<small>${esc(bk.brief)}</small>` : ''}</span></button></li>`;
  }
  function cover(bk) {
    const go = picking ? '<button type="button" class="app-btn app-btn--primary" data-start>ここから始める</button>'
      : bk.steps.length ? '<button type="button" class="app-btn app-btn--primary" data-open>開く</button>' : '<p class="pl-src">中はこれから</p>';
    return `<div class="bb-cover${Road.bookDone(state, bk) ? ' is-done' : ''}"><p class="bb-cover-t">${esc(bk.name)}</p>${bk.range === bk.name ? '' : `<p class="pl-src">${esc(bk.range)}</p>`}<p class="bb-cover-s">${bk.scene.map(esc).join('<br>')}</p>${go}</div>`;
  }
  function shelfView() {
    main.innerHTML = (picking ? '<div class="bb-pick"><p>読んでいる箇所の本を選んでください</p><button type="button" class="app-btn app-btn--sm" id="bb-nopick">本棚を見る</button></div>' : '')
      + `<div class="bb-case">${Road.SHELVES.map((s) => `<section class="bb-shelf${s.side ? ' is-side' : ''}" id="bb-${s.id}"><h2><small>${esc(s.part)}</small>${esc(s.name)}</h2><ul class="bb-books">${s.books.map(spine).join('')}</ul></section>`).join('')}</div>`;
    if (picking) $('bb-nopick').onclick = () => { picking = false; keep({ ...state, started: true }); shelfView(); top(); };
    const at = !picking && state.at && main.querySelector(`[data-book="${state.at.book}"]`);
    if (at) { const r = at.getBoundingClientRect(); if (r.bottom > window.innerHeight) at.closest('.bb-shelf').scrollIntoView({ block: 'center', behavior: 'instant' }); }
  }
  /* 表紙：1枚だけ。棚板のすぐ下に出し、棚の幅からはみ出さない */
  let shown = null, timer = 0;
  function hide() {
    clearTimeout(timer);
    if (!shown) return;
    shown.querySelector('.bb-cover').remove();
    shown.querySelector('.bb-spine').setAttribute('aria-expanded', 'false');
    shown = null;
  }
  function show(li) {
    clearTimeout(timer);
    if (shown === li) return;
    hide();
    shown = li;
    li.insertAdjacentHTML('beforeend', cover(Road.book(li.dataset.book)));
    li.querySelector('.bb-spine').setAttribute('aria-expanded', 'true');
    const box = li.querySelector('.bb-cover'), frame = main.querySelector('.bb-case').getBoundingClientRect(), b = li.getBoundingClientRect(), shelf = li.closest('.bb-shelf').getBoundingClientRect();
    const left = Math.min(Math.max(b.left + b.width / 2 - box.offsetWidth / 2, frame.left + 8), frame.right - box.offsetWidth - 8);
    box.style.left = `${left - shelf.left}px`;
  }
  const mouse = (ev) => ev.pointerType === 'mouse';
  main.addEventListener('pointerover', (ev) => { const li = mouse(ev) && ev.target.closest('.bb-book'); if (li) show(li); });
  main.addEventListener('pointerout', (ev) => { if (mouse(ev) && shown && !shown.contains(ev.relatedTarget)) { clearTimeout(timer); timer = setTimeout(hide, 250); } });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && shown) { const s = shown.querySelector('.bb-spine'); hide(); s.focus(); } });
  document.addEventListener('click', (ev) => {
    const li = ev.target.closest('.bb-book');
    if (!li) { hide(); return; }
    if (ev.target.closest('.bb-spine')) { show(li); li.querySelector('.bb-cover').scrollIntoView({ block: 'nearest' }); }
    else if (ev.target.closest('[data-open]')) location.hash = li.dataset.book;
    else if (ev.target.closest('[data-start]')) begin(li.dataset.book);
  });

  /* ───────── 最初に1つだけ聞く。どれを選んでも本棚へ行く ───────── */
  const mini = (cls) => `<span class="bb-mini ${cls}" aria-hidden="true">${'<i></i>'.repeat(5)}</span>`;
  function askView() {
    main.innerHTML = `${donkey('talk', SAY.start)}<h2 class="bb-ask-h" tabindex="-1">今、どこを読んでいますか。どこから始めますか</h2><div class="bb-ask">
      <button type="button" class="app-card app-card--choice" data-ask="first">${mini('is-first')}創世記から始める</button>
      <button type="button" class="app-card app-card--choice" data-ask="here">${mini('is-here')}今読んでいる箇所から始める</button>
      <button type="button" class="app-card app-card--choice" data-ask="look">${mini('')}本棚を見る</button></div>`;
    main.querySelector('.bb-ask').onclick = (ev) => {
      const c = ev.target.closest('[data-ask]');
      if (!c) return;
      if (c.dataset.ask === 'first') { begin('world'); return; }
      picking = c.dataset.ask === 'here';
      if (!picking) keep({ ...state, started: true });
      shelfView();
      top();
    };
  }
  /* しおりを置いて、その本の表紙を見せる */
  function begin(id) {
    picking = false;
    keep(Road.start(state, id));
    shown = null;
    top();
    shelfView();
    const li = main.querySelector(`[data-book="${id}"]`);
    setTimeout(() => { show(li); li.querySelector('.bb-cover').scrollIntoView({ block: 'nearest' }); li.querySelector('.bb-spine').focus({ preventScroll: true }); });   /* いまの click が表紙を閉じた後で */
  }

  /* ───────── ステップの一覧 ───────── */
  const verses = async (s) => { const v = (await load(`/translations/JA1955/${s.book}/${s.ch}.json`)).verses; return Array.from({ length: s.to - s.from + 1 }, (_, i) => [s.from + i, v[s.from + i]]); };
  async function listView(bk, alive) {
    const heads = await Promise.all(bk.steps.map(async (s) => (await verses(s))[0][1]));
    if (!alive()) return;
    main.innerHTML = `<a class="app-btn app-btn--sm" href="#">本棚</a><h2 class="bb-h" tabindex="-1">${esc(bk.name)}</h2><p class="pl-src">${esc(bk.range)}</p>
      <ol class="pl-list bb-steps">${bk.steps.map((s, i) => {
        const done = state.done.includes(s.id), at = state.at && state.at.step === s.id;
        return `<li><a class="app-btn app-btn--row" href="#${bk.id}/${s.id}" data-step="${s.id}"><i class="bb-mark${done ? ' is-done' : ''}" aria-hidden="true">${at ? ribbon : ''}</i><span class="pl-row${done || at ? '' : ' bb-yet'}"><b>${esc(place(s))}</b><span class="pl-row-t">${esc(heads[i])}</span></span>${done ? '<span class="app-vh">読み終えた</span>' : ''}${at ? '<span class="app-vh">しおり</span>' : ''}</a></li>`;
      }).join('')}</ol>`;
    main.querySelector('.bb-h').focus({ preventScroll: true });
  }

  /* ───────── ステップ：箇所を読む → 証人に出会う → 引用の前後 → 背景 → 読み終える ───────── */
  const actions = window.PastelRecord.wire(main, '/biblue');
  Save.onChange(() => { if (main.querySelector('#bb-quote')) { actions.mark(); link(); } });
  const link = () => { const a = $('bb-coll'); if (a) a.hidden = !Save.state.on; };

  async function stepView(bk, s, alive) {
    const [index, text] = await Promise.all([load('/assets/data/pastel/index.json'), verses(s)]);
    const hits = Index.find(index, s.book, s.ch, s.from, s.to), get = (id) => hits.find((e) => e.id === id);
    const lead = get(s.lead), back = s.back ? get(s.back) : null, all = [lead].concat(back || []);
    const ja = Object.assign({}, ...(await Promise.all(all.map((e) => load(`/assets/data/pastel/${e.file}.json`)))).map((f) => f.ja));
    if (!alive()) return;
    const met = () => Road.BOOKS.flatMap((x) => x.steps).filter((x) => x === s || state.done.includes(x.id)).map((x) => ({ quotes: [x.lead, x.back].filter(Boolean).map((id) => ({ id })) }));
    const progress = (key) => C.progress(index, met()).get(key);
    const o = (e, line) => ({ list: [e], text: ja, pasted: line, stageOf: (key) => progress(key).stage, place: place(s) });
    const first = (e) => Road.firstMeeting(state, s.id, e.author_en);
    const opening = [s.id, undefined].includes(Object.values(state.met)[0]);   /* 道で最初に証人と出会うステップ */
    main.innerHTML = `<a class="app-btn app-btn--sm" href="#${bk.id}">${esc(bk.name)}</a>
      <section class="app-card app-card--lead bb-passage" aria-labelledby="bb-ref"><div class="pl-head"><h2 class="pl-ref" id="bb-ref" tabindex="-1">${esc(place(s))}</h2><span class="pl-src">口語訳（1955年）</span></div>
        <p class="pl-text">${text.map(([n, t]) => `<sup>${n}</sup>${esc(t)}`).join('')}</p></section>
      ${opening ? donkey('stand', SAY.meet) : ''}
      <section class="pl-lane ${first(lead) ? 'pl-meet' : 'pl-voice'}" id="bb-witness"></section>
      <section class="pl-lane pl-fathers" id="bb-quote">${Shelf.quoteLane('引用の前後', [lead], ja)}</section>
      ${back ? `<section class="pl-lane pl-josephus" id="bb-back"><div class="pl-meet" id="bb-back-meet"></div>${Shelf.quoteLane('背景：ヨセフス', [back], ja)}</section>` : ''}
      <section class="bb-finish" id="bb-finish" aria-live="polite"><button type="button" class="app-btn app-btn--primary app-btn--lg" id="bb-done">読み終えた</button></section>`;
    const w = $('bb-witness');
    if (first(lead)) Shelf.scenes(w, o(lead, s.line), new Set([lead.author_en])); else Shelf.voices(w, o(lead, s.line));
    if (back) Shelf.scenes($('bb-back-meet'), o(back, s.backLine), new Set(first(back) ? [back.author_en] : []));
    actions.set({ book: s.book, ch: s.ch }, all, ja);
    actions.mark();
    $('bb-foot').hidden = false;
    $('bb-done').onclick = () => {
      const r = Road.finish(state, bk.id, s.id, all.map((e) => e.author_en)), ok = keep(r.state), next = Road.nextStep(bk, s.id);
      $('bb-finish').innerHTML = `<div class="bb-met">${all.map((e) => { const p = progress(e.author_en); return `<figure class="${e.lane === 'josephus' ? 'pl-josephus' : 'pl-fathers'}">${Figure.character(e.author_ja, p.stage, { ratio: p.ratio, near: C.near(p.got, p.total) })}<figcaption>${esc(e.author_ja)}</figcaption></figure>`; }).join('')}</div>
        <p class="pl-src">${ok ? 'この端末に保存しました' : 'この端末に保存できませんでした'}</p>${r.completed ? donkey('walk', SAY.done) : ''}
        <div class="bb-go">${next ? `<a class="app-btn app-btn--primary app-btn--lg" id="bb-next" href="#${bk.id}/${next.id}">次のステップへ</a>` : ''}<a class="app-btn app-btn--lg${next ? '' : ' app-btn--primary'}" id="bb-home" href="#">本棚へ</a><a class="app-btn app-btn--lg" id="bb-coll" href="/pastel#collection" hidden>集まったもの</a></div>`;
      link();
      $('bb-finish').querySelector('.bb-go a').focus({ preventScroll: true });
      $('bb-finish').scrollIntoView({ block: 'nearest' });
    };
    $('bb-ref').focus({ preventScroll: true });
  }
  main.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-full]');
    if (!b) return;
    const li = main.querySelector(`li[data-id="${b.dataset.full}"][tabindex]`);
    li.scrollIntoView({ block: 'start' });
    li.focus({ preventScroll: true });
  });

  /* ───────── 画面の切り替え ───────── */
  let turn = 0;
  async function route() {
    const t = ++turn, [b, s] = location.hash.slice(1).split('/'), bk = Road.book(b), alive = () => t === turn;
    shown = null; clearTimeout(timer); picking = false;
    $('bb-foot').hidden = true;
    where();
    top();
    if (!bk || !bk.steps.length) { if (state.started) shelfView(); else askView(); return; }
    const step = Road.stepOf(bk, s);
    main.innerHTML = '';
    try { await (step ? stepView(bk, step, alive) : listView(bk, alive)); }
    catch (_) {
      if (!alive()) return;
      main.innerHTML = '<p class="pl-none" role="alert">読み込めませんでした</p><button type="button" class="app-btn" id="bb-retry">もう一度読む</button>';
      $('bb-retry').onclick = route;
    }
  }
  window.addEventListener('hashchange', route);
  route();
  Save.start();
})();
