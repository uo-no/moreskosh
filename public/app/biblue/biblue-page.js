/*
 * biblue-page.js — BiBlue（/biblue、キュー #865・#866）の画面。土地の上の1本の道を、おしゃべりロバと歩く。
 *
 * 画面は URL のハッシュで決まる：なし＝地図（初回だけ、どこから始めるかを聞く）、#<土地>＝地図のその土地、#<土地>/<ステップ>＝ステップ、#met＝集まったもの（証人の一覧）。
 * ステップに入る入口は、地図の丸だけ。中身の無い土地の丸は、押すと「中はこれから」と出る。
 * 通った所は、丸・道・土地に色が付く。まだの所は薄い色のまま、どこからでも押せる。現在地は、ロバの立つ所と丸の強調で示す。
 * 引用カード・証人の声・出会いの場面・キャラは PasteL の部品（pastel-shelf.js・pastel-record.js・pastel-figure.js・css/pastel.css）をそのまま使う。一行は biblue-road.js に写した訳文の1文。
 * 歩みはこの端末の中だけに保存する（App.storage）。アカウントには保存せず、PasteL の「集まったもの」とも合算しない。
 * 作った言葉を話すのは、おしゃべりロバ（SAY）だけ。数字（件数・割合・残り）、催促、採点は出さない。
 */
(function () {
  'use strict';
  const Road = window.BiblueRoad, Ground = window.BiblueMap, Index = window.PastelIndex, C = window.PastelCollection, Shelf = window.PastelShelf, Figure = window.PastelFigure, Authors = window.PastelAuthors, Save = window.PastelSave;
  const Store = window.App.storage;
  const $ = (id) => document.getElementById(id), esc = (s) => _escH(s);
  const main = $('bb-view');
  const top = () => window.scrollTo({ top: 0, behavior: 'instant' });   /* 画面が替わるときは、長い画面を巻き戻す動きを見せない */
  history.scrollRestoration = 'manual';   /* 地図は開くたびに現在地を見せる。ブラウザが前の位置へ戻すと、そこから外れる */
  const NAME = { GEN: '創世記' };
  const SAY = {
    start: 'こんにちは。ここから、聖書の道が続いているよ。',
    meet: 'この箇所を、ずっと昔に読んだ人がいるよ。',
    done: 'はじまりの土地を、いっしょに歩いたね。',
  };

  const cache = new Map();
  function load(url) {
    if (!cache.has(url)) cache.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).catch((e) => { cache.delete(url); throw e; }));
    return cache.get(url);
  }
  const place = (s) => C.placeText({ chapter: s.ch, verse: s.from, verse_end: s.to }, NAME[s.book]);
  const donkey = (pose, text) => `<div class="bb-donkey">${Figure.donkey(pose)}<p class="app-card">${esc(text)}</p></div>`;

  let state = Store.getBiblue();
  const keep = (next) => { state = next; const ok = Store.setBiblue(next); where(); return ok; };
  function where() {
    const bk = state.at && Road.land(state.at.book), s = bk && Road.stepOf(bk, state.at.step);
    $('bb-at').hidden = !bk;
    $('bb-at').innerHTML = bk ? `<span class="bb-at-face" aria-hidden="true">${Figure.donkeyFace()}</span><span class="app-vh">現在地：</span>${esc(s ? place(s) : bk.name)}` : '';
  }

  /* ───────── 地図 ───────── */
  const L = Ground.layout(Road);
  let picking = false;   /* 「今読んでいる箇所から始める」：丸を押すと「ここから始める」が出る */
  let fresh = null;      /* いま終えたステップ。地図に戻ったとき、色の付く動きを1回だけ見せる */
  let from = null;       /* 終えずに戻ったステップ。地図をその丸の所で開く */
  const pos = (x, y) => `left:${+(x / L.w * 100).toFixed(3)}%;top:${+(y / L.h * 100).toFixed(3)}%`;
  /* 現在地の丸。まだ置いていなければ、道のはじまり */
  const hereStop = () => { const at = state.at; return (at && (L.stops.find((s) => s.land === at.book && s.step === at.step) || L.stops.find((s) => s.land === at.book))) || L.stops[0]; };
  const passed = (s) => state.done.includes(s.step);
  const CHECK = '<svg class="bb-check" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9.6 18.4L3.8 12.6L6.2 10.2L9.6 13.6L17.8 5.4L20.2 7.8Z"/></svg>';
  /* 道端の証人。通った所は色の付いた姿、まだの所は影だけ（名前も出さない） */
  function witness(st, s, steps) {
    const name = Index.entry(steps.index, s.lead).author_ja, done = passed(st);
    const pic = done ? Figure.character(name, Math.max(2, steps.progress.get(Index.entry(steps.index, s.lead).author_en).stage)) : Figure.silhouette(name);
    return `<span class="bb-by${done ? ' is-done' : ''}" style="${pos(st.right ? 50 : 310, st.y)}">${pic}</span>`;
  }
  function stopHtml(st, here, who) {
    const bk = Road.land(st.land), s = Road.stepOf(bk, st.step), done = !!s && passed(st), at = st === here, side = st.right ? ' is-right' : '';
    const label = `${s ? place(s) : `${bk.name}（${bk.range}）、中はこれから`}${done ? '、通った所' : ''}${at ? '、現在地' : ''}`, cls = `bb-stop${done ? ' is-done' : ''}${at ? ' is-here' : ''}${s ? '' : ' is-empty'}`;
    const stop = s && !picking ? `<a class="${cls}" href="#${bk.id}/${s.id}" data-step="${s.id}" style="${pos(st.x, st.y)}" aria-label="${esc(label)}">${done ? CHECK : ''}</a>`
      : `<button type="button" class="${cls}"${s ? ` data-step="${s.id}"` : ''} style="${pos(st.x, st.y)}" aria-expanded="false" aria-label="${esc(label)}">${done ? CHECK : ''}</button>`;
    const text = s ? `<b>${esc(place(s))}</b>` : `<b>${esc(bk.name)}</b>${bk.range === bk.name ? '' : `<small>${esc(bk.range)}</small>`}`;
    return `${stop}<span class="bb-name${side}" style="${pos(st.x, st.y)}" aria-hidden="true">${text}</span>`
      + (s && who ? witness(st, s, who) : '')
      + (at ? `<span class="bb-here" style="${pos(st.side ? 112 : st.right ? 322 : 38, st.y)}">${Figure.donkey('stand')}</span>` : '');
  }
  function mapView(focus) {
    const here = hereStop(), index = seen, who = index && { index, progress: C.progress(index, walked()) };
    const isle = (r) => { const i = L.islands.find((x) => x.id === r.id); return `<h2 class="bb-sign" style="${pos((i.x0 + i.x1) / 2, i.y0 + 4)}"><small>${esc(r.part)}</small>${esc(r.name)}</h2>`; };
    main.innerHTML = (picking ? '<div class="bb-pick"><p>読んでいる箇所の土地を選んでください</p><button type="button" class="app-btn app-btn--sm" id="bb-nopick">地図を見る</button></div>' : '')
      + `<div class="bb-map" style="aspect-ratio:${L.w}/${L.h}">${Ground.svg(L, { passed, done: (id) => Road.landDone(state, Road.land(id)), here, fresh })}
      ${Road.REGIONS.map((r) => `<section class="bb-region" id="bb-${r.id}">${isle(r)}<ol>${r.lands.map((bk) => {
        const l = L.lands.find((x) => x.id === bk.id), stops = L.stops.filter((x) => x.land === bk.id).map((st) => stopHtml(st, here, who));
        return `<li class="bb-parcel${Road.landDone(state, bk) ? ' is-done' : ''}" data-land="${bk.id}">${bk.steps.length ? `<h3 class="bb-title" style="${pos(l.x0 + 138, l.title)}">${esc(bk.name)}<small>${esc(bk.range)}</small></h3><ol>${stops.map((x) => `<li>${x}</li>`).join('')}</ol>` : stops[0]}</li>`;
      }).join('')}</ol></section>`).join('')}</div>`;
    fresh = null;
    if (picking) $('bb-nopick').onclick = () => { picking = false; keep({ ...state, started: true }); mapView(); top(); };
    const el = focus && main.querySelector(focus), t = el || (!picking && main.querySelector('.bb-stop.is-here'));
    if (t && (el || t.getBoundingClientRect().bottom > window.innerHeight * 0.8)) t.scrollIntoView({ block: 'center', behavior: 'instant' });
    if (el) el.focus({ preventScroll: true });
  }

  /* 丸を押したときの札：1枚だけ。中身の無い土地は「中はこれから」、始める所を選んでいる間は「ここから始める」 */
  let shown = null;
  function hide() {
    if (!shown) return;
    main.querySelectorAll('.bb-card').forEach((x) => x.remove());
    shown.setAttribute('aria-expanded', 'false');
    shown = null;
  }
  function show(btn) {
    const same = shown === btn;
    hide();
    if (same) return;
    shown = btn;
    const bk = Road.land(btn.closest('[data-land]').dataset.land), s = Road.stepOf(bk, btn.dataset.step), st = L.stops.find((x) => x.land === bk.id && x.step === (s ? s.id : null));
    btn.insertAdjacentHTML('afterend', `<div class="bb-card app-card app-card--lead${st.right ? ' is-right' : ''}" style="${pos(st.x, st.y)}"><p class="bb-card-s">${s ? esc(place(s)) : bk.scene.map(esc).join('・')}</p>${picking ? '<button type="button" class="app-btn app-btn--primary" data-start>ここから始める</button>' : '<p class="pl-src">中はこれから</p>'}</div>`);
    btn.setAttribute('aria-expanded', 'true');
    btn.nextElementSibling.scrollIntoView({ block: 'nearest' });
  }
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && shown) { const s = shown; hide(); s.focus(); } });
  document.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-start]')) { begin(shown.closest('[data-land]').dataset.land, shown.dataset.step); return; }
    const b = ev.target.closest('button.bb-stop');
    if (b) show(b); else if (!ev.target.closest('.bb-card')) hide();
  });

  /* ───────── 最初に1つだけ聞く。どれを選んでも地図へ行く ───────── */
  const mini = (at) => `<svg class="bb-mini" viewBox="0 0 72 40" aria-hidden="true" focusable="false"><path class="bb-mini-road" d="M10 28C22 28 24 12 36 12S50 28 62 28"/>${[[10, 28], [36, 12], [62, 28]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="7"${i === at ? ' class="is-at"' : ''}/>`).join('')}</svg>`;
  function askView() {
    main.innerHTML = `${donkey('talk', SAY.start)}<h2 class="bb-ask-h" tabindex="-1">今、どこを読んでいますか。どこから始めますか</h2><div class="bb-ask">
      <button type="button" class="app-card app-card--choice" data-ask="first">${mini(0)}創世記から始める</button>
      <button type="button" class="app-card app-card--choice" data-ask="here">${mini(1)}今読んでいる箇所から始める</button>
      <button type="button" class="app-card app-card--choice" data-ask="look">${mini(-1)}地図を見る</button></div>`;
    main.querySelector('.bb-ask').onclick = (ev) => {
      const c = ev.target.closest('[data-ask]');
      if (!c) return;
      if (c.dataset.ask === 'first') { begin('world'); return; }
      picking = c.dataset.ask === 'here';
      if (!picking) keep({ ...state, started: true });
      top();
      mapView();
    };
  }
  /* 現在地を置いて、そこを見せる */
  function begin(id, stepId) {
    picking = false;
    shown = null;
    keep(Road.start(state, id, stepId));
    top();
    mapView('.bb-stop.is-here');
  }

  const verses = async (s) => { const v = (await load(`/translations/JA1955/${s.book}/${s.ch}.json`)).verses; return Array.from({ length: s.to - s.from + 1 }, (_, i) => [s.from + i, v[s.from + i]]); };
  const INDEX = '/assets/data/pastel/index.json';
  let seen = null;   /* 読めた索引。地図は索引を待たずに出し、証人は読めてから立つ */
  /* 終えたステップで出会った抜粋。段階は pastel-collection.js が決める。also＝いま開いているステップ */
  const walked = (also) => Road.LANDS.flatMap((x) => x.steps).filter((x) => x === also || state.done.includes(x.id)).map((x) => ({ quotes: [x.lead, x.back].filter(Boolean).map((id) => ({ id })) }));

  /* ───────── 集まったもの：上に選んだ証人を大きく、下に全員の顔。まだ出会っていない証人は暗い影と「？」だけで、名前も手がかりも置かない ───────── */
  const dark = (name, face) => `<span class="bb-dark">${Figure.silhouette(name).replace('0 0 100 100', face ? '18 23 64 64' : '10 16 80 80')}<b aria-hidden="true">？</b></span>`;
  async function metView(alive) {
    const index = await load(INDEX), steps = Road.LANDS.flatMap((x) => x.steps), progress = C.progress(index, walked());
    const list = ['fathers', 'josephus'].flatMap((lane) => C.shelves(Index, index, [], lane)).map((a) => {
      const s = steps.find((x) => x.id === state.met[a.key]), p = progress.get(a.key);
      if (!s || !p.stage) return { name: a.name };
      const back = Index.entry(index, s.lead).author_en !== a.key;
      return { name: a.name, key: a.key, stage: p.stage, e: Index.entry(index, back ? s.back : s.lead), line: back ? s.backLine : s.line, order: Object.keys(state.met).indexOf(a.key) };
    });
    const ja = Object.assign({}, ...(await Promise.all([...new Set(list.filter((x) => x.e).map((x) => x.e.file))].map((f) => load(`/assets/data/pastel/${f}.json`)))).map((f) => f.ja));
    if (!alive()) return;
    const big = (x) => {
      if (!x.e) return `${dark(x.name)}<div><p class="pl-none">まだ出会っていません</p></div>`;
      const i = Authors[x.key];   /* 出会ったばかり（1段階目）の姿は小さいので、まわりの余白を切って大きく見せる */
      return `${x.stage === 1 ? Figure.scene(x.name, 1).replace('-10 -14 120 120', '8 13 84 84') : Figure.scene(x.name, x.stage)}<div><p class="pl-who">${esc(x.name)}</p><span class="pl-src">時代 ${esc(i.era)}</span><span class="pl-src">土地 ${esc(i.land)}</span>
        <p class="pl-quote">${esc(C.lineOf(ja[x.e.id], x.line).text)}</p><div class="pl-meta"><span class="pl-src">『${esc(x.e.work_ja)}』 ${esc(C.section(x.e))}</span><span class="app-chip">${esc(x.e.statusLabel)}</span></div><span class="pl-src">出典 ${esc(x.e.source)} ・ ${esc(x.e.licence)}</span></div>`;
    };
    const first = Math.max(0, list.indexOf(list.filter((x) => x.e).sort((a, b) => b.order - a.order)[0]));   /* いちばん新しく出会った証人から */
    main.innerHTML = `<a class="app-btn app-btn--sm" href="#">地図</a><h2 class="bb-h" tabindex="-1">集まったもの</h2>
      <div class="bb-show" id="bb-show" aria-live="polite">${big(list[first])}</div>
      <div class="bb-tiles">${list.map((x, i) => `<button type="button" class="bb-tile" data-tile="${i}" aria-pressed="${i === first}" aria-label="${x.e ? esc(x.name) : 'まだ出会っていない証人'}">${x.e ? Figure.face(x.name) : dark(x.name, true)}</button>`).join('')}</div>`;
    main.querySelector('.bb-tiles').onclick = (ev) => {
      const b = ev.target.closest('[data-tile]');
      if (!b) return;
      for (const x of main.querySelectorAll('[data-tile]')) x.setAttribute('aria-pressed', String(x === b));
      $('bb-show').innerHTML = big(list[+b.dataset.tile]);
    };
    $('bb-foot').hidden = false;
    main.querySelector('.bb-h').focus({ preventScroll: true });
  }

  /* ───────── ステップ：箇所を読む → 証人に出会う → 引用の前後 → 背景 → 読み終える ───────── */
  const actions = window.PastelRecord.wire(main, '/biblue');
  Save.onChange(() => { if (main.querySelector('#bb-quote')) { actions.mark(); } });

  async function stepView(bk, s, alive) {
    const [index, text] = await Promise.all([load(INDEX), verses(s)]);
    const hits = Index.find(index, s.book, s.ch, s.from, s.to), get = (id) => hits.find((e) => e.id === id);
    const lead = get(s.lead), back = s.back ? get(s.back) : null, all = [lead].concat(back || []);
    const ja = Object.assign({}, ...(await Promise.all(all.map((e) => load(`/assets/data/pastel/${e.file}.json`)))).map((f) => f.ja));
    if (!alive()) return;
    const progress = (key) => C.progress(index, walked(s)).get(key);
    const o = (e, line) => ({ list: [e], text: ja, pasted: line, stageOf: (key) => progress(key).stage, place: place(s) });
    const first = (e) => Road.firstMeeting(state, s.id, e.author_en);
    const opening = [s.id, undefined].includes(Object.values(state.met)[0]);   /* 道で最初に証人と出会うステップ */
    main.innerHTML = `<a class="app-btn app-btn--sm" href="#">地図</a>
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
    from = s.id;
    $('bb-done').onclick = () => {
      if (!state.done.includes(s.id)) fresh = s.id;
      from = null;
      const r = Road.finish(state, bk.id, s.id, all.map((e) => e.author_en)), ok = keep(r.state), next = Road.nextStep(bk, s.id);
      $('bb-finish').innerHTML = `<div class="bb-met">${all.map((e) => { const p = progress(e.author_en); return `<figure class="${e.lane === 'josephus' ? 'pl-josephus' : 'pl-fathers'}">${Figure.character(e.author_ja, p.stage, { ratio: p.ratio, near: C.near(p.got, p.total) })}<figcaption>${esc(e.author_ja)}</figcaption></figure>`; }).join('')}</div>
        <p class="pl-src">${ok ? 'この端末に保存しました' : 'この端末に保存できませんでした'}</p>${r.completed ? donkey('walk', SAY.done) : ''}
        <div class="bb-go">${next ? `<a class="app-btn app-btn--primary app-btn--lg" id="bb-next" href="#${bk.id}/${next.id}">次のステップへ</a>` : ''}<a class="app-btn app-btn--lg${next ? '' : ' app-btn--primary'}" id="bb-home" href="#">地図へ</a><a class="app-btn app-btn--lg" id="bb-coll" href="#met">集まったもの</a></div>`;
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
    const t = ++turn, [b, s] = location.hash.slice(1).split('/'), bk = Road.land(b), step = Road.stepOf(bk, s), alive = () => t === turn;
    shown = null; picking = false;
    $('bb-foot').hidden = true;
    where();
    top();
    if (!step && b !== 'met') {
      const back = from;
      from = null;
      if (!state.started && !bk) { askView(); return; }
      mapView(back ? `[data-step="${back}"]` : bk ? `[data-land="${bk.id}"] .bb-stop` : fresh ? '.bb-stop.is-here' : null);
      return;
    }
    main.innerHTML = '';
    try { await (step ? stepView(bk, step, alive) : metView(alive)); }
    catch (_) {
      if (!alive()) return;
      main.innerHTML = '<p class="pl-none" role="alert">読み込めませんでした</p><button type="button" class="app-btn" id="bb-retry">もう一度読む</button>';
      $('bb-retry').onclick = route;
    }
  }
  window.addEventListener('hashchange', route);
  route();
  /* 証人の姿には索引が要る。読めたら、地図の道端に立たせる（読めなくても、地図と道はそのまま使える） */
  load(INDEX).then((index) => {
    seen = index;
    if (!main.querySelector('.bb-map')) return;
    const who = { index, progress: C.progress(index, walked()) };
    for (const st of L.stops.filter((x) => x.step)) main.querySelector(`.bb-stop[data-step="${st.step}"]`).parentNode.insertAdjacentHTML('beforeend', witness(st, Road.stepOf(Road.land(st.land), st.step), who));
  }).catch(() => {});
  Save.start();
})();
