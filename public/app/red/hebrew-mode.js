/*
 * hebrew-mode.js — 読書画面の「ヘブライ語で読む」（旧約。/biblered/{書}/{章}[/{節}]、キュー #1003）。window.HebrewMode
 *
 * 画面の骨格（ヘッダー・下部バー・箇所と読み方の選択・下の詳細パネル・案内の一文・章の続き読み）は index.html の読書画面そのもので、
 * ここが持つのはヘブライ語だけの部分：データの取得、本文と詳細の描画の呼び出し、節・語の選択、母音記号、七十人訳との行き来。
 * 本文と語の詳細の HTML は red-reader.js（FishGate の作業台と共通）が作る。右書きは red-reader.js の本文（.red-text）だけ。
 *
 * データは /api/biblered/{書}/{章}.json（public/_worker.js が非公開バケットから読む）。新約・七十人訳の静的ファイルとは経路が違うだけで、画面には出さない。
 * 語：検索ツールの結果から来るときだけ ?w=<語の id> でその語の詳細を開く（#990）。別の語を選ぶか閉じると URL から外す。
 * 節番号は日本語訳（口語訳）の番号。七十人訳の番号との読み替えは OtBridge（#995）。
 */
(function () {
  'use strict';
  const MODE = 'HEBREW_TEXT';
  const RR = window.RedReader;
  const $ = (id) => document.getElementById(id);
  const area = $('bible-text-area');
  const MSG = { missing: 'この箇所のヘブライ語本文はありません。', fetch: 'ヘブライ語本文を読み込めませんでした。' };
  const POINTS_NOTE = '<p class="red-note">「母音記号」をオフにすると、アクセント記号も外して子音字だけで出します。語を押して出る詳細は、記号つきのままです。</p>';

  /* verse・vch＝選んでいる節とその章、word＝URL の ?w=、sel＝詳細を開いている語、tree＝節の文の構造を開いているか、hist＝パネルの分の履歴を積んだか */
  const S = { verse: 0, vch: 0, word: '', sel: '', tree: false, hist: false, skipPop: false, back: null, gen: 0 };

  const is = () => _transA === MODE;
  const isOt = (key) => SB_BOOKS.ot.some((b) => b.key === key);
  /* 出せるか：公開中で、日本語の画面で、旧約の書のときだけ（_otPickable は app-shell.js） */
  const available = (key) => _otPickable() && isOt(key);
  const small = () => window.innerWidth <= 768;   /* 詳細パネルが全画面になる幅 */
  const pathOf = (b, c, v, w) => `/biblered/${b}/${c}${v ? `/${v}` : ''}${w ? `?w=${w}` : ''}`;

  /* ───────── URL ⇔ 状態 ───────── */
  /* URL の読み方に合わせる（開いたとき・章の移動・戻る／進む）。ヘブライ語から離れる URL なら、その URL の読み方に戻す */
  function syncFromRoute(route) {
    if (route.transA === MODE && available(route.book)) {
      if (!is()) { _transA = MODE; _otGreekFallback = false; _applyTransMode('single'); }
      Object.assign(S, { verse: Number(route.verse) || 0, vch: Number(route.chapter), word: route.hebWord || '' });
    } else if (is()) {
      const id = route.transA && route.transA !== MODE ? normalizeModeId(route.transA) : '';
      _transA = id || (window.I18N && window.I18N.baseTranslation) || 'JA1955';
      _applyTransMode(route.mode || 'single');
    }
  }
  /* 戻る／進むで、書・章は同じでもヘブライ語の表示が変わるか（/biblered/GEN/1 ⇔ /GEN/1、節だけの違い） */
  function routeDiffers(route) {
    const heb = route.transA === MODE;
    return heb !== is() || (heb && (Number(route.verse) || 0) !== S.verse);
  }
  const shareState = () => ({
    book: AppState.location.book.key, chapter: S.verse ? S.vch : AppState.location.chapter, verse: S.verse || '',
    hebWord: S.word, transA: MODE, transB: '', mode: 'single',
  });

  /* ───────── データ（この画面の間だけ持つ。失敗は覚えない） ───────── */
  const kept = new Map(), loaded = new Map();   /* loaded：「書/章」→ 表示に使ったデータ */
  function getJson(url) {
    if (!kept.has(url)) {
      const p = fetch(url).then((r) => { if (!r.ok) throw Object.assign(new Error(String(r.status)), { status: r.status }); return r.json(); });
      kept.set(url, p);
      p.catch(() => kept.delete(url));
    }
    return kept.get(url);
  }
  const versesOf = (b, c) => getJson(`/translations/JA1955/${b}/${c}.json`).then((d) => Object.keys(d.verses || {}).map(Number).filter((n) => n > 0));
  async function load(b, c) {
    const [data, known] = await Promise.all([getJson(`/api/biblered/${b}/${c}.json`), versesOf(b, c).catch(() => undefined)]);
    loaded.set(`${b}/${c}`, data);
    return { data, known };
  }
  const blockOf = (el) => el.closest('.chapter-block');
  const dataOf = (block) => loaded.get(`${block.dataset.book}/${block.dataset.chapter}`);

  /* ───────── 母音記号（#991）。選択は端末に残す ───────── */
  const POINTS_KEY = 'biblered_points';
  let points = true;
  try { points = localStorage.getItem(POINTS_KEY) !== 'off'; } catch (_) { /* 保存できない端末では、いつもオンから */ }
  function paintPoints(root) {
    root.querySelectorAll('.chapter-block').forEach((block) => {
      const data = dataOf(block);
      if (!data) return;
      const words = new Map(data.verses.flatMap((v) => v.words.map((w) => [w.id, w])));
      block.querySelectorAll('.red-w').forEach((e) => { const t = RR.wordText(words.get(e.dataset.redW)); e.textContent = points ? t : RR.plain(t); });
    });
  }
  const pointsLabel = () => (points ? 'オン' : 'オフ');
  function togglePoints() {
    points = !points;
    try { localStorage.setItem(POINTS_KEY, points ? 'on' : 'off'); } catch (_) { /* この画面の間だけ効く */ }
    document.querySelectorAll('[data-heb-points]').forEach((b) => { b.setAttribute('aria-pressed', String(points)); b.querySelector('[data-heb-points-s]').textContent = pointsLabel(); });
    paintPoints(area);
  }

  /* ───────── 本文 ───────── */
  function buildBlock(book, ch, { data, known }, first) {
    const block = document.createElement('div');
    block.className = 'chapter-block';
    block.dataset.book = book;
    block.dataset.chapter = String(ch);
    block.innerHTML = '<div class="chapter-header" aria-hidden="true">· · ·</div>' + RR.textHtml(data, 1, Infinity, '', known)
      + RR.noteHtml(RR.versesIn(data, 1, Infinity), data);
    if (first) block.querySelector('.chapter-header').after(_buildTapNote());
    const foot = document.createElement('div');   /* 出典は、いちばん下の章のあとに1つだけ */
    foot.className = 'heb-foot';
    foot.innerHTML = POINTS_NOTE + RR.sourceHtml(data);
    block.appendChild(foot);
    return block;
  }
  function fail(kind) {
    area.innerHTML = `<div class="heb-msg" role="status"><p>${MSG[kind]}</p>${kind === 'fetch' ? '<button type="button" class="app-btn" data-heb="retry">もう一度読み込む</button>' : ''}</div>`;
    area.style.opacity = '1';
  }
  /* 前の表示を片付ける（render() の冒頭と同じ範囲） */
  function reset() {
    S.hist = false;   /* 章を移るときは、パネルの分の履歴を戻さない */
    closeStudyPanel();
    _closeReadingHintPopover();
    _closeWordPeek();
    AppState.study.params = null;
    AppState.scrollTop = 0;
    _appendedChapterCache.clear();
    _cachedElByVerse = {};
    _stopAutoload();
    _mobileCompareTeardown();
    $('parallel-text-area').innerHTML = '';
    $('main-reading-area').querySelectorAll('.verse-pair, .compare-chapter-block').forEach((el) => el.remove());
    $('open-panel-btn').style.display = 'none';
    $('bottom-depth-panel').style.display = '';
  }
  /* いまの箇所（AppState.location と S）を描く。stale＝読み込みの間に別の箇所へ移ったか */
  async function render(stale = () => false) {
    const book = AppState.location.book.key, ch = AppState.location.chapter, { word } = S;
    const gen = ++S.gen;
    const old = () => stale() || gen !== S.gen;
    let got = null, why = 'missing';
    if (ch >= 1 && ch <= AppState.location.book.ch) {
      try { got = await load(book, ch); } catch (e) { why = e.status === 404 ? 'missing' : 'fetch'; }
    }
    if (old()) return false;
    reset();
    if (!got) { fail(why); return true; }
    const block = buildBlock(book, ch, got, true);
    area.replaceChildren(block);
    if (!points) paintPoints(area);
    area.style.opacity = '1';
    $('main-reading-area').scrollTop = 0;
    _setupChapterObserver();
    _setupAutoload();
    if (S.verse && !markVerse()) S.verse = 0;
    S.word = word && wordEl(word) ? word : '';   /* この章に無い語は URL から外す */
    if (S.word) { openWord(S.word); }
    else if (S.verse) {
      if (!small()) openTree(block);   /* スマホは、開いた直後の本文を隠さない。節番号を押すと出る */
      center(block.querySelector('.red-v.is-sel'));
    }
    syncUrlState();
    return true;
  }
  /* 続きの章（chapter-scroll.js の自動の読み足し）を後ろに付ける */
  async function append(bookObj, ch) {
    const gen = S.gen;
    let got;
    try { got = await load(bookObj.key, ch); } catch (_) { return false; }
    if (gen !== S.gen || !is() || area.querySelector(`.chapter-block[data-book="${bookObj.key}"][data-chapter="${ch}"]`)) return false;
    area.querySelectorAll('.heb-foot').forEach((f) => f.remove());
    const block = buildBlock(bookObj.key, ch, got, false);
    area.appendChild(block);
    if (!points) paintPoints(area);
    _observeChapterBlock(block);
    return true;
  }

  /* ───────── 節・語の選択と、詳細パネル ───────── */
  const wordEl = (id) => area.querySelector(`.red-w[data-red-w="${id}"]`);
  const numberEl = () => area.querySelector(`.chapter-block[data-chapter="${S.vch}"] .red-vj[data-v="${S.verse}"]`);
  function markVerse() {
    let hit = false;
    area.querySelectorAll('.red-v').forEach((p) => {
      const on = S.verse > 0 && Number(p.dataset.v) === S.verse && Number(blockOf(p).dataset.chapter) === S.vch;
      p.classList.toggle('is-sel', on);
      hit = hit || on;
    });
    return hit;
  }
  function markWord() {
    area.querySelectorAll('.red-w').forEach((w) => { const on = w.dataset.redW === S.sel; w.classList.toggle('on', on); w.setAttribute('aria-pressed', String(on)); });
  }
  /* パネルより上の、見えている範囲の中央へ（開いた直後だけ。動かして見せない） */
  function center(el) {
    const box = $('main-reading-area'), a = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    box.scrollTop += r.top + Math.min(r.height, a.height / 2) / 2 - (a.top + bottomEdge()) / 2;
    AppState.saveScroll();
  }
  const bottomEdge = () => { const p = $('bottom-depth-panel'); return p.classList.contains('open') && !small() ? window.innerHeight - p.offsetHeight : $('main-reading-area').getBoundingClientRect().bottom; };
  /* 押した語・節番号がパネルに隠れたら、その分だけ送る */
  function uncover(el) {
    const over = el.getBoundingClientRect().bottom + 24 - bottomEdge();
    if (!small() && over > 0) $('main-reading-area').scrollTop += over;
  }
  /* 詳細は新約と同じ下のパネル（#bottom-depth-panel）に出す。開き方は study-panel.js の _openWordListInternal と同じ手順 */
  function openPanel(html, title, from) {
    const panel = $('bottom-depth-panel'), wasOpen = panel.classList.contains('open');
    closeMobileSidebar();
    if (!wasOpen) AppState.saveScroll();
    _panelContentMode = 'verse';
    _applyPanelHeightFromState(panel);
    panel.classList.add('open');
    _syncReadingPanelPadding();
    $('reading-notes-wrap').style.display = 'none';
    $('active-v').textContent = title;
    let box = $('heb-detail');
    if (!box) { box = document.createElement('div'); box.id = 'heb-detail'; panel.appendChild(box); }
    box.innerHTML = html;
    box.scrollTop = 0;
    _mobileOpenPanel(title, wasOpen);
    updatePanelBackButton();
    S.back = from;
    /* 全画面のときは、端末の「戻る」で詳細だけを閉じられるように1つ積む（新約の節の画面と同じ） */
    if (!wasOpen && small()) { S.hist = true; history.pushState({ __heb: true }, ''); }
    box.querySelector('.red-detail')?.focus({ preventScroll: true });
  }
  const placeOf = (block, v) => `${_bookShortTitle(SB_BOOKS.ot.find((b) => b.key === block.dataset.book))} ${block.dataset.chapter}${v > 0 ? `:${v}` : '章'}`;
  function openWord(id) {
    const w = wordEl(id), block = blockOf(w);
    S.sel = id;
    S.tree = false;
    markWord();
    openPanel(RR.detailHtml(dataOf(block), id), placeOf(block, Number(w.closest('.red-v').dataset.v)), w);
    if (S.word === id) center(w); else uncover(w);
  }
  function openTree(block) {
    const html = RR.verseTreeHtml(dataOf(block), S.verse);
    if (!html) return;
    S.sel = '';
    S.tree = true;
    markWord();
    openPanel(html, placeOf(block, S.verse), numberEl());
    if (S.back) uncover(S.back);
  }
  /* パネルが閉じたとき（_closeStudyPanelInternal から。×・Esc・スワイプ・端末の戻る・章の移動のどれでも）。節の選択は残す */
  function onPanelClosed() {
    const box = $('heb-detail');
    if (!box) return;
    box.remove();
    const back = S.back;
    Object.assign(S, { sel: '', tree: false, word: '', back: null });
    markWord();
    if (S.hist) { S.hist = false; S.skipPop = true; history.back(); }
    if (back && back.isConnected) back.focus({ preventScroll: true });
  }
  /* 戻る／進むのうち、パネルの分を受け持つ。受け持ったら true */
  function onPop() {
    if (S.skipPop) { S.skipPop = false; syncUrlState(); return true; }
    if (!S.hist) return false;
    S.hist = false;
    closeStudyPanel();
    return true;
  }

  area.addEventListener('click', (e) => {
    if (!is()) return;
    const w = e.target.closest('.red-w'), no = e.target.closest('.red-vj');
    if (w) {
      S.word = '';
      if (w.dataset.redW === S.sel) closeStudyPanel(); else openWord(w.dataset.redW);
      syncUrlState();
    } else if (no) {
      const block = blockOf(no), v = Number(no.dataset.v), ch = Number(block.dataset.chapter), trees = !!dataOf(block).trees;
      const off = S.verse === v && S.vch === ch && (S.tree || !trees);   /* 出ているものをもう一度押すと外す */
      Object.assign(S, { verse: off ? 0 : v, vch: ch, word: '' });
      markVerse();
      if (off || !trees) { if ($('heb-detail')) closeStudyPanel(); } else openTree(block);   /* 木の無い古いデータでは、節の選択だけ */
      syncUrlState();
    } else if (e.target.closest('[data-heb="retry"]')) renderCurrentPage();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !$('heb-detail')) return;
    if (document.querySelector('.lang-dd-panel:not([hidden]), #info-overlay-card.visible')) return;
    closeStudyPanel();
  });

  /* ───────── 読み方 ───────── */
  /* 読み方の一覧（サイドメニューと、スマホの読み方シート）に出す行。読み方5つの用意は #1004 */
  const items = () => [
    { id: MODE, label: 'ヘブライ語で読む', desc: 'ヘブライ語の本文を、語の形と語義を確かめながら読む' },
    { id: 'GREEK_TEXT', label: '七十人訳で見る', desc: '同じ箇所を、ギリシャ語訳の旧約で読む' },
  ];
  /* 母音記号の行。rowClass は一覧ごとの行の形 */
  const pointsRow = (rowClass) => `<div class="${rowClass}" role="button" tabindex="0" data-heb-points aria-pressed="${points}" onclick="HebrewMode.togglePoints()"><span class="menu-text">母音記号</span><span class="heb-points-s" data-heb-points-s>${pointsLabel()}</span></div>`;

  /* ヘブライ語 ⇔ ほかの読み方。同じ箇所へ、番号を読み替えて移る（履歴に1つ積む。replace＝開いているシートの履歴と入れ替える） */
  async function switchTo(id, replace) {
    const { book, chapter } = AppState.location;
    const from = _transA;
    let to = { ch: chapter, verse: 0 };
    if (id !== from) {
      const at = is() ? (S.vch === chapter ? S.verse : 0) : Number(Router.parse().verse) || 0;
      const ja = (m) => m === MODE || m === 'JA1955' || m === 'BUN';   /* 日本語訳の番号で出す表示。ほかは七十人訳の番号 */
      if (ja(from) === ja(id)) to = { ch: chapter, verse: at };
      else {
        try { to = await window.OtBridge[ja(from) ? 'toLxx' : 'toJa'](book.key, chapter, at); } catch (_) { to = null; }
      }
      if (!to) {
        if (replace) history.back();
        _showToast(id === MODE ? 'この箇所に当たるヘブライ語本文が見つかりませんでした。' : 'この箇所に当たる七十人訳が見つかりませんでした。');
        return;
      }
    }
    if ($('bottom-depth-panel').classList.contains('open')) closeStudyPanel();
    _transA = id;
    _otGreekFallback = false;
    _applyTransMode('single');
    const url = ShareURLService.generate({ book: book.key, chapter: to.ch, verse: to.verse || '', transA: id, transB: '', mode: 'single' });
    if (replace) history.replaceState(null, '', url); else if (id !== from) history.pushState(null, '', url);
    const ok = await renderCurrentPage();
    if (ok === false) return;
    if (id !== MODE) {
      $('main-reading-area').scrollTop = 0;
      if (to.verse) applyShareState({ book: book.key, chapter: to.ch, verse: String(to.verse) });
    }
  }

  window.HebrewMode = { MODE, is, available, pathOf, syncFromRoute, routeDiffers, shareState, render, append, onPanelClosed, onPop, items, pointsRow, togglePoints, switchTo };
})();
