/*
 * biblered-page.js — BibleRed の公開画面（/biblered/{書}/{章}[/{節}]、キュー #988）。
 *
 * 本文と語の詳細を描くのは red-reader.js（FishGate の作業台と共通）。ここは箇所・履歴・データの取得・箇所の選択だけを持つ。
 * データは /api/biblered/{書}/{章}.json（public/_worker.js が非公開バケットから読む）。ログインの有無は見ない・送らない。
 * 語：検索ツールの結果から来るときだけ、?w=<語の id> でその語の詳細を開いた状態にする（#990）。別の語を選ぶか閉じると URL から外す。
 * 母音記号（#991）：オフにすると、本文の語から母音記号・アクセント記号を外して子音字だけで出す。選択は端末（localStorage の biblered_points）に残す。詳細は記号つきのまま。
 * 履歴：章の移動は1回ごとに1つ積む（戻る・進むで章が戻る）。節の選択は積まずに URL だけ直す。BibleGreen との行き来はふつうのページ移動。
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const RR = window.RedReader;
  const esc = _escH;
  const OT = SB_BOOKS.ot, NT = SB_BOOKS.nt;
  const bookOf = (key) => OT.concat(NT).find((b) => b.key === key);
  const isOt = (key) => OT.some((b) => b.key === key);
  const POINTS_NOTE = '<p class="red-note">「母音記号」をオフにすると、アクセント記号も外して子音字だけで出します。語を押して出る詳細は、記号つきのままです。</p>';
  const MSG = { missing: 'この箇所のヘブライ語本文はありません。', fetch: 'ヘブライ語本文を読み込めませんでした。' };

  const S = { book: 'GEN', ch: 1, verse: 0, data: null, sel: '', tree: false };   /* tree：選んだ節の文の構造を出しているか（#989） */
  let token = 0;

  /* ───────── 母音記号の表示（#991） ───────── */
  const POINTS_KEY = 'biblered_points';
  let points = true;
  try { points = localStorage.getItem(POINTS_KEY) !== 'off'; } catch (_) { /* 保存できない端末では、いつもオンから */ }
  function paintPoints() {
    $('br-points').setAttribute('aria-pressed', String(points));
    $('br-points-s').textContent = points ? 'オン' : 'オフ';
    if (!S.data) return;
    const words = new Map(S.data.verses.flatMap((v) => v.words.map((w) => [w.id, w])));
    $('br-text').querySelectorAll('.red-w').forEach((e) => { const t = RR.wordText(words.get(e.dataset.redW)); e.textContent = points ? t : RR.plain(t); });
  }

  /* ───────── URL ───────── */
  const urlOf = (b, c, v) => `/biblered/${b}/${c}${v ? `/${v}` : ''}`;
  function parse() {
    const p = location.pathname.split('/').filter(Boolean).slice(1);
    const book = String(p[0] || 'GEN').toUpperCase();
    const num = (x) => (/^\d{1,3}$/.test(x || '') ? Number(x) : 0);
    const w = new URLSearchParams(location.search).get('w') || '';
    return { book, ch: p[1] === undefined ? 1 : num(p[1]), verse: num(p[2]), word: /^o\d{11}$/.test(w) ? w : '' };
  }

  /* ───────── データ（この画面の間だけ持つ。失敗は覚えない） ───────── */
  const kept = new Map();
  function getJson(url) {
    if (!kept.has(url)) {
      const p = fetch(url).then((r) => { if (!r.ok) throw Object.assign(new Error(String(r.status)), { status: r.status }); return r.json(); });
      kept.set(url, p);
      p.catch(() => kept.delete(url));
    }
    return kept.get(url);
  }
  /* 節の番号（口語訳にある節）。選べる節と、箇所の選択の節の列に使う */
  const versesOf = (b, c) => getJson(`/translations/JA1955/${b}/${c}.json`).then((d) => Object.keys(d.verses || {}).map(Number).filter((n) => n > 0));

  /* ───────── 本文 ───────── */
  function head() {
    const b = bookOf(S.book), label = `${b.name} ${S.ch}章`;
    $('br-h1').textContent = label;
    $('br-place-t').textContent = `${BOOK_SHORT[S.book] || b.name} ${S.ch}章`;
    $('br-place').setAttribute('aria-label', `${label}。箇所を選ぶ`);
    $('br-prev').disabled = S.ch <= 1;
    $('br-next').disabled = S.ch >= b.ch;
    document.title = `${label}｜BibleRed`;
  }
  function fail(kind) {
    $('br-text').innerHTML = `<p class="br-msg">${MSG[kind]}</p>${kind === 'fetch' ? '<button type="button" class="app-btn" data-br="retry">もう一度読み込む</button>' : ''}`;
  }
  /* 「七十人訳で見る」：同じ箇所を BibleGreen のギリシャ語表示（/GR）で開く。番号の違いは OtBridge が読み替える（#995）。
     ふつうのリンクなので「戻る」でこの画面に戻る。対応が引けないときは出さない。
     置き場所は、PC はヘッダーの右端、スマホは「読み方」の中（#1001。どちらか一方だけが見える） */
  let lxxToken = 0;
  function lxxLink() {
    const t = ++lxxToken, links = [$('br-lxx'), $('br-lxx-m')], { book, ch, verse } = S;
    links.forEach((a) => { a.hidden = true; });
    window.OtBridge.toLxx(book, ch, verse).then((to) => {
      if (t !== lxxToken || !to) return;
      links.forEach((a) => { a.href = `/${book}/${to.ch}${to.verse ? `/${to.verse}` : ''}/GR`; a.hidden = false; });
    }).catch(() => {});
  }
  async function show({ word, ...at }) {
    const t = ++token;
    Object.assign(S, at, { data: null, sel: '', tree: false });
    head();
    side();
    lxxLink();
    $('br-text').innerHTML = '<p class="br-msg">読み込んでいます…</p>';
    if (!(S.ch >= 1 && S.ch <= bookOf(S.book).ch)) { fail('missing'); return; }
    let data, known;
    try {
      [data, known] = await Promise.all([getJson(`/api/biblered/${S.book}/${S.ch}.json`), versesOf(S.book, S.ch).catch(() => undefined)]);
    } catch (e) {
      if (t === token) fail(e.status === 404 ? 'missing' : 'fetch');
      return;
    }
    if (t !== token) return;   /* 読み込みの間に別の章へ移った */
    S.data = data;
    $('br-text').innerHTML = RR.textHtml(data, 1, Infinity, '', known) + RR.noteHtml(RR.versesIn(data, 1, Infinity), data) + POINTS_NOTE + RR.sourceHtml(data);
    paintPoints();
    if (S.verse && !markVerse()) { S.verse = 0; history.replaceState(null, '', urlOf(S.book, S.ch)); lxxLink(); }
    S.tree = S.verse > 0 && !phone();   /* スマホは、開いた直後の本文を隠さない。節番号を押すと出る */
    side();
    if (word && wordEl(word)) { pick(word); wordEl(word).scrollIntoView({ block: phone() ? 'start' : 'center', behavior: 'instant' }); if (phone()) window.scrollBy({ top: -120, behavior: 'instant' }); return; }
    if (word) history.replaceState(null, '', urlOf(S.book, S.ch, S.verse));   /* この章に無い語 */
    const el = S.verse && $('br-text').querySelector('.red-v.is-sel');
    if (el) el.scrollIntoView({ block: 'center', behavior: 'instant' }); else window.scrollTo({ top: 0, behavior: 'instant' });   /* 開いた直後は動かして見せない（共通 CSS は smooth） */
  }
  function markVerse() {
    let hit = false;
    $('br-text').querySelectorAll('.red-v').forEach((p) => { const on = S.verse > 0 && Number(p.dataset.v) === S.verse; p.classList.toggle('is-sel', on); hit = hit || on; });
    return hit;
  }
  function go(book, ch, verse) {
    if (!isOt(book)) { location.href = `/${book}/${ch}${verse ? `/${verse}` : ''}`; return; }   /* 新約は BibleGreen */
    history.pushState(null, '', urlOf(book, ch, verse));
    show({ book, ch, verse: verse || 0 });
  }

  /* ───────── 語の詳細 ───────── */
  const phone = () => getComputedStyle($('br-side')).position === 'fixed';
  const treeOf = (v) => (v && S.data ? RR.verseTreeHtml(S.data, v) : '');
  function side() {
    $('br-side').innerHTML = (S.sel && S.data ? RR.detailHtml(S.data, S.sel) : S.tree ? treeOf(S.verse) : '')
      || (S.data && S.data.trees ? '<p class="br-hint">節番号を押すと、ここにその節の文の構造が出ます。</p>' : '');   /* 語の案内はヘッダー・本文の先頭にある（#1001） */
    $('br-side').scrollTop = 0;
  }
  const wordEl = (id) => [...$('br-text').querySelectorAll('.red-w')].find((w) => w.dataset.redW === id);
  /* 下の詳細に隠れた語・節番号を出す（スマホ） */
  function clear(el) {
    const over = el.getBoundingClientRect().bottom - $('br-side').getBoundingClientRect().top;
    if (phone() && over > 0) window.scrollBy(0, over + 24);
  }
  function pick(id) {
    const was = S.sel;
    if (was && location.search) history.replaceState(null, '', urlOf(S.book, S.ch, S.verse));   /* ?w= の語から離れた */
    S.sel = id;
    S.tree = false;
    $('br-text').querySelectorAll('.red-w').forEach((w) => { const on = w.dataset.redW === id; w.classList.toggle('on', on); w.setAttribute('aria-pressed', String(on)); });
    side();
    const d = $('br-side').querySelector('.red-detail'), w = wordEl(id || was);
    if (d) {
      d.focus({ preventScroll: true });
      clear(w);
    } else if (w) w.focus({ preventScroll: true });
  }

  /* 詳細・文の構造を閉じる（節の選択はそのまま）。焦点は元の語・節番号へ */
  function shut() {
    const v = !S.sel && $('br-text').querySelector(`.red-vj[data-v="${S.verse}"]`);
    pick('');
    if (v) v.focus({ preventScroll: true });
  }

  $('br-text').addEventListener('click', (e) => {
    const w = e.target.closest('.red-w'), v = e.target.closest('.red-vj');
    if (w) pick(w.dataset.redW === S.sel ? '' : w.dataset.redW);
    else if (v) {
      const n = Number(v.dataset.v);
      S.verse = S.verse === n ? 0 : n;
      markVerse();
      history.replaceState(null, '', urlOf(S.book, S.ch, S.verse));
      lxxLink();
      if (S.data.trees) {   /* 節の文の構造（#989）。語の詳細と同じ場所に出す */
        if (S.sel) pick('');
        S.tree = S.verse > 0;
        side();
        v.focus({ preventScroll: true });
        if (S.tree) clear(v);
      }
    } else if (e.target.closest('[data-br="retry"]')) show({ book: S.book, ch: S.ch, verse: S.verse });
  });
  $('br-side').addEventListener('click', (e) => { if (e.target.closest('[data-red="close"]')) shut(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (S.sel || S.tree) && !$('br-pick').open && !$('br-modes').open) shut(); });
  $('br-points').addEventListener('click', () => {
    points = !points;
    try { localStorage.setItem(POINTS_KEY, points ? 'on' : 'off'); } catch (_) { /* この画面の間だけ効く */ }
    paintPoints();
  });
  $('br-prev').addEventListener('click', () => go(S.book, S.ch - 1));
  $('br-next').addEventListener('click', () => go(S.book, S.ch + 1));

  /* ───────── 読み方（#1001。母音記号の切替と、スマホでは七十人訳への渡し） ───────── */
  $('br-mode').addEventListener('click', () => $('br-modes').showModal());
  $('br-modes').addEventListener('click', (e) => { if (e.target === $('br-modes') || e.target.closest('#br-modes-x, #br-modes-he, #br-lxx-m')) $('br-modes').close(); });

  /* ───────── 箇所の選択（旧約はこの画面、新約は BibleGreen で開く） ───────── */
  const P = { sec: 'ot', book: 'GEN', ch: 1 };
  const col = (name) => $('br-pick').querySelector(`[data-col="${name}"]`);
  const item = (v, label, on) => `<button type="button" class="app-menu-item${on ? ' current' : ''}" data-v="${esc(v)}"${on ? ' aria-current="true"' : ''}>${esc(label)}</button>`;
  function reveal(c) { const on = c.querySelector('.current'); c.scrollTop = on ? on.offsetTop - c.clientHeight / 2 : 0; }
  function drawPick() {
    const b = bookOf(P.book), here = P.book === S.book;
    $('br-pick-h').textContent = `${b.name} ${P.ch}章`;
    $('br-pick-go').textContent = `${P.ch}章を開く`;
    $('br-pick').querySelectorAll('[data-section]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.section === P.sec)));
    col('book').innerHTML = (P.sec === 'ot' ? OT : NT).map((x) => item(x.key, BOOK_SHORT[x.key] || x.name, x.key === P.book)).join('');
    col('ch').innerHTML = Array.from({ length: b.ch }, (_, i) => item(i + 1, i + 1, i + 1 === P.ch)).join('');
    col('verse').innerHTML = '';
    const at = `${P.book}/${P.ch}`;
    versesOf(P.book, P.ch).then((vs) => {
      if (at !== `${P.book}/${P.ch}`) return;
      col('verse').innerHTML = vs.map((n) => item(n, n, here && P.ch === S.ch && n === S.verse)).join('');
      reveal(col('verse'));
    }).catch(() => {});   /* 節が取れなくても「○章を開く」は使える */
  }
  function setPick(sec, book, ch) { Object.assign(P, { sec, book, ch }); drawPick(); }
  $('br-place').addEventListener('click', () => {
    setPick('ot', S.book, Math.min(Math.max(S.ch, 1), bookOf(S.book).ch));
    $('br-pick').showModal();
    reveal(col('book')); reveal(col('ch'));
  });
  $('br-pick').addEventListener('click', (e) => {
    if (e.target === $('br-pick')) { $('br-pick').close(); return; }   /* 外側 */
    const sec = e.target.closest('[data-section]'), it = e.target.closest('.app-menu-item');
    if (sec && sec.dataset.section !== P.sec) {
      const s = sec.dataset.section, here = s === 'ot';
      setPick(s, here ? S.book : NT[0].key, here ? S.ch : 1);
      reveal(col('book')); reveal(col('ch'));
    } else if (it) {
      const c = it.closest('[data-col]').dataset.col, v = it.dataset.v, top = col('book').scrollTop, chTop = col('ch').scrollTop;
      if (c === 'verse') { $('br-pick').close(); go(P.book, P.ch, Number(v)); return; }
      if (c === 'book') setPick(P.sec, v, v === S.book ? S.ch : 1); else setPick(P.sec, P.book, Number(v));
      col('book').scrollTop = top;
      if (c === 'ch') col('ch').scrollTop = chTop; else reveal(col('ch'));
      const again = col(c).querySelector('.current');
      if (again) again.focus({ preventScroll: true });
    }
  });
  $('br-pick-x').addEventListener('click', () => $('br-pick').close());
  $('br-pick-go').addEventListener('click', () => { $('br-pick').close(); go(P.book, P.ch); });

  /* ───────── 開始 ───────── */
  function open() {
    const at = parse();
    if (NT.some((b) => b.key === at.book)) { location.replace(`/${at.book}/${at.ch || 1}${at.verse ? `/${at.verse}` : ''}`); return; }
    if (!isOt(at.book)) Object.assign(at, { book: 'GEN', ch: 1, verse: 0 });
    history.replaceState(null, '', urlOf(at.book, at.ch, at.verse) + (at.word ? `?w=${at.word}` : ''));
    show(at);
  }
  history.scrollRestoration = 'manual';
  window.addEventListener('popstate', () => { ['br-pick', 'br-modes'].forEach((id) => { if ($(id).open) $(id).close(); }); open(); });
  open();
})();
