/**
 * fishgate-link.js — Greekn（/search）と FishGate のワークスペース（/prep/…）をつなぐ最小の受け口（キュー #695・Phase A A3）
 *
 * Greekn は無料・独立の検索画面のまま。検索エンジン・検索条件・結果の並びには触れない。ここで足すのは連動に要るものだけ：
 *   1. 戻り先の保持：ワークスペースから来たとき（?fg=<元の箇所のパス>&fgw=<節.語の位置>）、画面の下に「← 元の箇所へ戻る」を常に出す。
 *      fg・fgw は検索の URL（syncURL の allow-list）にも残す（再読み込み・共有・ブラウザの「戻る」で保つ）。
 *   2. ヒット（新約）ごとに「ワークスペースで開く」（主操作。#713 で「比較で開く」から改名）と「＋ 記録する」。「本文で読む」は「読書モードで開く」と
 *      読める形にし、強弱を主操作より下げる。ワークスペースから来たときだけ、結果の先頭に閉じられる凡例1行（記録先・七十人訳の扱い）。
 *   3. 語のページ（IGSD）に「＋ 記録する」（元の箇所で選んでいた語と同じ語のときだけ。語カードは箇所に結びつく形のため）。
 *   4. 未ログインでもボタンは出す。「＋ 記録する」を押したときだけ1行の案内（ログイン／ご利用プラン）を出す。検索にログインは要らない。
 *
 * URL の約束（compare-page.js の「Greekn 連動」と対）：
 *   ワークスペースで開く：/prep/<書>/<章>-<節>?s=<この検索結果の URL>&w=<節.語の位置>
 *   元の箇所へ：<fg>#t=<fgw>
 *   ログインの後に戻る：この検索結果の URL に &fgrec=<書.章.節>（ヒット）または &fgrec=word（語のページ）を付けて /account?return= へ。
 *     戻ってきたら、押したヒットに印を付けて見える位置へ送る（語のページは開き直す）。そのまま「＋ 記録する」を押せば記録できる。
 *
 * 記録（collected_items。アカウントへ保存。端末に仮置きはしない）：
 *   ヒット：kind＝search（CompareData.searchRow）。起点＝元の箇所の選んでいた節（語を選んでいなければ箇所の始めの節。
 *     元の箇所が無いときはヒットの節）、行き先＝ヒットの節、要約＝検索条件の要約（「検索「λόγος」」）。
 *   語のページ：kind＝word_card（既存の形。元の箇所の節・見出し語・Strong。語義番号は持たない＝語義を1つに決めない）。
 *   二重に作らない：同じ起点から同じヒット（search）、同じ節・見出し語・Strong（語カード）がすでにあれば「記録しました」。
 * Account（supabase-js・account.js）と CompareData は、ログインの情報が端末にあるときか「＋ 記録する」を押したときだけ読む
 * （未登録の利用者には通信を増やさない）。
 *
 * 出すのは日本語の画面だけ（FishGate は日本語のみ）。七十人訳のヒットには出さない（FishGate の旧約は自分の訳文のレーンだけで、節番号も違うため）。
 */
(function (root) {
  'use strict';

  const SESSION_KEY = 'sb-qtybsbykpkdkpbfvxnwa-auth-token';   /* account.js の Supabase の保存キー（highlight-sync.js と同じ） */
  const FG_RE = /^\/prep\/([1-3]?[a-z]{2,3})\/(\d{1,3}(?:-\d{1,3}){0,3})$/;
  const KEY_RE = /^(\d{1,3})\.(\d{1,3})$/;
  const REC_RE = /^([1-3]?[A-Z]{2,3})\.(\d{1,3})\.(\d{1,3})$/;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ───────── 起動時の URL を読む（syncURL が書き換える前に） ───────── */
  const params = (() => { try { return new URLSearchParams(location.search); } catch (_) { return new URLSearchParams(); } })();
  function readOrigin() {
    const fg = params.get('fg') || '';
    const m = FG_RE.exec(fg);
    if (!m) return null;
    const book = m[1].toUpperCase();
    const n = m[2].split('-').map(Number);
    if (n.some((x) => !(x >= 1))) return null;
    const fgw = KEY_RE.test(params.get('fgw') || '') ? params.get('fgw') : '';
    const sel = fgw ? KEY_RE.exec(fgw) : null;
    /* 起点の節：選んでいた語の節。語を選んでいなければ箇所の始めの節（章のみの形は1節） */
    const from = n.length >= 2 ? n[1] : 1;
    return { path: fg, key: fgw, book, ch: n[0], verse: sel ? Number(sel[1]) : from, tokenIndex: sel ? Number(sel[2]) : 0, n };
  }
  const origin = readOrigin();
  const recWant = (() => {
    const r = params.get('fgrec') || '';
    if (r === 'word') return { word: true };
    const m = REC_RE.exec(r);
    return m ? { book: m[1], ch: Number(m[2]), verse: Number(m[3]) } : null;
  })();
  /* ログインから戻ったとき（#access_token=…）の情報。syncURL が URL を書き換えても account.js が読めるよう控える */
  const authHash = /(^|&)(access_token|error_code|error)=/.test(location.hash.slice(1)) ? location.hash : '';

  const isJa = () => !root.I18N || !root.I18N.lang || root.I18N.lang === 'ja';
  const hasStoredSession = () => {
    try { const s = JSON.parse(root.localStorage.getItem(SESSION_KEY) || 'null'); return !!(s && s.user && s.user.id && s.refresh_token); } catch (_) { return false; }
  };

  /* ───────── 書名 ───────── */
  function bookName(key) {
    try {
      const B = typeof SB_BOOKS !== 'undefined' ? SB_BOOKS : null;   // eslint-disable-line no-undef
      const b = B ? [...B.nt, ...B.ot].find((x) => x.key === key) : null;
      if (b) return b.name;
    } catch (_) { /* 下へ */ }
    return key;
  }
  function originLabel() {
    if (!origin) return '';
    const [ch, a, b, c] = origin.n;
    const name = bookName(origin.book);
    if (origin.n.length === 1) return `${name} ${ch}章`;
    if (origin.n.length === 2) return `${name} ${ch}:${a}`;
    if (origin.n.length === 3) return `${name} ${ch}:${a}${b !== a ? '–' + b : ''}`;
    return b === ch ? `${name} ${ch}:${a}–${c}` : `${name} ${ch}:${a}–${b}:${c}`;
  }
  const placeLabel = (book, ch, v) => `${bookName(book)} ${ch}:${v}`;
  const originHref = () => (origin ? origin.path + (origin.key ? '#t=' + origin.key : '') : '');

  /* syncURL（search-tool.html）が組み立てる検索の URL に足す引数（戻り先だけ。検索条件ではない） */
  function urlParams() {
    if (!origin) return [];
    const out = [['fg', origin.path]];
    if (origin.key) out.push(['fgw', origin.key]);
    return out;
  }
  const searchUrlNow = () => location.pathname + location.search;

  /* ───────── 戻る（画面の下に常に出す） ───────── */
  function mountReturnBar() {
    if (!origin || !isJa() || document.getElementById('fg-return')) return;
    const bar = document.createElement('div');
    bar.id = 'fg-return';
    bar.className = 'fg-return';
    bar.setAttribute('role', 'navigation');
    bar.setAttribute('aria-label', 'FishGate へ戻る');
    /* #713：スマホ幅で切れないよう添え書きは短く（「FishGateから検索中」）。主役は戻るボタン（箇所名つき） */
    bar.innerHTML = `<a class="fg-return-a app-btn app-btn--sm" href="${esc(originHref())}" title="FishGate のワークスペースの ${esc(originLabel())} へ戻ります（選んでいた語もそのまま）">← <span class="fg-return-l">${esc(originLabel())}</span>へ戻る</a>`
      + '<span class="fg-return-n">FishGateから検索中</span>';
    document.body.appendChild(bar);
    document.body.classList.add('has-fg-return');
  }

  /* ───────── アカウント（必要なときだけ読む） ───────── */
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.async = false;
      s.onload = () => resolve(); s.onerror = () => reject(new Error('load ' + src));
      document.head.appendChild(s);
    });
  }
  let accountP = null;
  function ensureAccount() {
    if (!accountP) {
      accountP = (async () => {
        if (!root.supabase) await loadScript('/assets/vendor/supabase/supabase.js');
        if (!root.Account) await loadScript('/assets/js/account.js');
        if (!root.CompareData) await loadScript('/app/compare/compare-data.js');
        const A = root.Account;
        /* ログインから戻ったとき：検索の URL の書き換えで消えた #access_token=… を、読み取りの直前に戻す */
        if (authHash && location.hash !== authHash) { try { history.replaceState(history.state, '', location.pathname + location.search + authHash); } catch (_) { /* 静寂 */ } }
        await A.init();
        return A;
      })();
      accountP.catch(() => { accountP = null; });
    }
    return accountP;
  }
  /* FishGate を使えるか（ワークスペースと同じ判定：Account.prepAccess）。一度だけ問い合わせる */
  let accessP = null;
  function access(A) {
    if (!accessP) { accessP = A.prepAccess().catch(() => ({ allowed: false, reason: 'unknown' })); }
    return accessP;
  }

  /* 記録済みの判定に使う、章ごとの記録（ログイン中だけ） */
  const chapterRows = new Map();   /* "BOOK.ch" → Promise<rows|null> */
  function rowsOf(A, book, ch) {
    const k = `${book}.${ch}`;
    if (!chapterRows.has(k)) {
      const p = A.collected.listByPlace(book, ch).then((r) => (Array.isArray(r) ? r : []), () => null);
      chapterRows.set(k, p);
      p.then((r) => { if (r == null) chapterRows.delete(k); });
    }
    return chapterRows.get(k);
  }

  /* ───────── 検索条件の要約（出典の1行。検索条件そのものは持たない） ───────── */
  const FILTER_KEYS = ['pos', 'tense', 'mood', 'voice', 'case', 'number', 'gender', 'excl', 'dist'];
  function summary() {
    let q = '';
    try { q = (typeof _lastQuery !== 'undefined' && _lastQuery) || '';   // eslint-disable-line no-undef
    } catch (_) { q = ''; }
    if (!q) { const inp = document.getElementById('unified-search-input'); q = inp ? inp.value : ''; }
    q = String(q || '').trim();
    let sp; try { sp = new URLSearchParams(location.search); } catch (_) { sp = new URLSearchParams(); }
    const more = FILTER_KEYS.some((k) => sp.has(k)) ? '（絞り込みあり）' : '';
    return q ? `検索「${q}」${more}` : `検索${more}`;
  }

  /* ───────── ヒット ───────── */
  /* ヒットの語の、節の中での位置（1から）。検索の索引の並び（章ごとに本文の順）から数える */
  function tokenIndexOf(gi) {
    const all = typeof ALL_TOKENS !== 'undefined' ? ALL_TOKENS : null;   // eslint-disable-line no-undef
    const t = all && all[gi];
    if (!t) return 0;
    let i = gi, n = 1;
    while (i > 0) {
      const p = all[i - 1];
      if (!p || p.bookKey !== t.bookKey || Number(p.ch) !== Number(t.ch) || Number(p.verse) !== Number(t.verse)) break;
      n++; i--;
    }
    return n;
  }
  function anchorFor(hit) {
    return origin ? { book: origin.book, ch: origin.ch, verse: origin.verse } : { book: hit.book, ch: hit.ch, verse: hit.verse };
  }
  const hitCitation = (hit) => `${hit.book} ${hit.ch}:${hit.verse}`;

  /* 1行の案内（ログイン／ご利用プラン）。一度に1つだけ。閉じられる。繰り返し表示はしない（押したときだけ出す） */
  function showGuide(host, kind, recParam) {
    document.querySelectorAll('.fg-guide').forEach((el) => el.remove());
    const u = new URL(location.href);
    u.hash = '';
    u.searchParams.set('fgrec', recParam);
    const back = u.pathname + u.search;
    const g = document.createElement('p');
    g.className = 'fg-guide';
    g.setAttribute('role', 'status');
    g.innerHTML = kind === 'plan'
      ? `記録は FishGate のご利用プランで使えます（学生は無料）。<a href="/account?return=${esc(encodeURIComponent(back))}#acct-billing">ご利用プランを見る</a>`
      : kind === 'offline'
        ? 'ご利用の状態を確かめられませんでした。通信できるところで、もう一度押してください。'
        : `記録するには、FishGate へのログインが必要です。<a href="/account?return=${esc(encodeURIComponent(back))}">ログイン・登録</a>`;
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'fg-guide-x app-btn app-btn--sm app-btn--ghost app-btn--icon'; x.setAttribute('aria-label', '案内を閉じる'); x.textContent = '×';
    x.addEventListener('click', () => g.remove());
    g.appendChild(x);
    host.appendChild(g);
  }

  function setRecorded(btn) {
    btn.disabled = true;
    btn.classList.add('is-done');
    btn.textContent = '記録しました';
  }
  /* 記録済みの印（ログイン中だけ。読めなければ何もしない） */
  async function markHit(btn, hit) {
    if (!hasStoredSession()) return;
    try {
      const A = await ensureAccount();
      if (!A.user()) return;
      const a = anchorFor(hit);
      const rows = await rowsOf(A, a.book, a.ch);
      const row = root.CompareData.searchRow(a, hitCitation(hit), summary() || '検索');
      if (rows && row && rows.some((x) => root.CompareData.sameLink(x, row))) setRecorded(btn);
    } catch (_) { /* 静寂 */ }
  }
  async function recordHit(btn, hit, card) {
    const foot = card.querySelector('.hit-footer') || card;
    if (!hasStoredSession() && !authHash) { showGuide(foot, 'login', `${hit.book}.${hit.ch}.${hit.verse}`); return; }
    btn.disabled = true;
    let A;
    try { A = await ensureAccount(); } catch (_) { btn.disabled = false; showGuide(foot, 'offline', ''); return; }
    if (!A.user()) { btn.disabled = false; showGuide(foot, 'login', `${hit.book}.${hit.ch}.${hit.verse}`); return; }
    const acc = await access(A);
    if (!acc || !acc.allowed) { btn.disabled = false; showGuide(foot, acc && (acc.reason === 'offline' || acc.reason === 'unknown') ? 'offline' : 'plan', `${hit.book}.${hit.ch}.${hit.verse}`); return; }
    const CD = root.CompareData;
    const a = anchorFor(hit);
    const row = CD.searchRow(a, hitCitation(hit), summary());
    if (!row) { btn.disabled = false; return; }
    const rows = await rowsOf(A, a.book, a.ch);
    if (rows && rows.some((x) => CD.sameLink(x, row))) { setRecorded(btn); return; }
    btn.textContent = '記録しています…';
    try {
      const saved = await A.collected.add(row);
      if (rows) rows.push(saved);
      setRecorded(btn);
      /* 同じヒット（同じ節）が一覧に複数あれば、そちらにも印 */
      document.querySelectorAll(`.fg-rec[data-cite="${CSS.escape(row.citation)}"]`).forEach((b) => { if (b !== btn) setRecorded(b); });
      const where = origin ? `${originLabel()} の記録に` : '記録に';
      flash(foot, `${placeLabel(hit.book, hit.ch, hit.verse)}を${where}入れました。`);
    } catch (_) {
      btn.disabled = false;
      btn.textContent = '＋ 記録する（もう一度）';
      flash(foot, '記録できませんでした。接続を確かめて、もう一度お試しください。');
    }
  }
  function flash(host, text) {
    let m = host.querySelector('.fg-msg');
    if (!m) { m = document.createElement('p'); m.className = 'fg-msg'; m.setAttribute('role', 'status'); host.appendChild(m); }
    m.textContent = text;
  }

  /* ───────── 凡例（#713）─────────
     ワークスペースから来たときだけ、検索結果の先頭（件数の下・ヒット一覧の上）に1行。「＋ 記録する」の記録先と、七十人訳に FishGate のボタンが出ない理由。
     閉じたらこの端末では出さない */
  const LEGEND_KEY = 'fg_search_legend_done_v1';
  function legendText() {
    return `「＋ 記録する」は${originLabel()}の記録に入ります。七十人訳（LXX）のヒットにはFishGateのボタンは出ません（旧約は自分の訳文だけのため）。`;
  }
  function mountLegend() {
    if (!origin || !isJa() || document.getElementById('fg-legend')) return;
    try { if (root.localStorage.getItem(LEGEND_KEY) === '1') return; } catch (_) { /* 下へ */ }
    const list = document.getElementById('hits-list');
    if (!list || !list.parentNode) return;
    const p = document.createElement('p');
    p.id = 'fg-legend';
    p.className = 'fg-legend';
    p.setAttribute('role', 'note');
    const t = document.createElement('span');
    t.className = 'fg-legend-t';
    t.textContent = legendText();
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'fg-guide-x app-btn app-btn--sm app-btn--ghost app-btn--icon'; x.textContent = '×';
    x.setAttribute('aria-label', '説明を閉じる（次からは出しません）'); x.title = '閉じる（次からは出しません）';
    x.addEventListener('click', () => { p.remove(); try { root.localStorage.setItem(LEGEND_KEY, '1'); } catch (_) { /* 静寂 */ } });
    p.appendChild(t); p.appendChild(x);
    list.parentNode.insertBefore(p, list);
  }

  /* 検索結果のカード1枚（search-tool.html の _buildUnifiedCard から呼ばれる）に、ワークスペースで開く・＋ 記録する を足す */
  function decorateHit(card, tok, gi) {
    if (!card || !tok || !isJa() || tok.corpusId === 'LXX' || !tok.bookKey || tok.ch == null || tok.verse == null) return;
    const hit = { book: String(tok.bookKey), ch: Number(tok.ch), verse: Number(tok.verse), ti: tokenIndexOf(gi) };
    if (!(hit.ch >= 1 && hit.verse >= 1)) return;
    const foot = card.querySelector('.hit-footer');
    if (!foot) return;
    const row = document.createElement('div');
    row.className = 'fg-hit-row';
    const go = document.createElement('a');
    go.className = 'fg-btn fg-open app-btn app-btn--sm app-btn--dashed';
    go.textContent = 'ワークスペースで開く';   /* #713：「比較で開く」から改名（中身はワークスペースでヒットの箇所を開くこと） */
    go.title = origin
      ? `FishGate のワークスペースでこの箇所を開きます。${originLabel()} へは「← 戻る」で戻れます`
      : 'FishGate のワークスペースで、この箇所だけを開きます（比べる元の箇所はありません）';
    const href = () => {
      const q = new URLSearchParams();
      q.set('s', searchUrlNow());
      if (hit.ti) q.set('w', `${hit.verse}.${hit.ti}`);
      return `/prep/${hit.book.toLowerCase()}/${hit.ch}-${hit.verse}?${q.toString()}`;
    };
    go.href = href();
    go.addEventListener('click', () => { go.href = href(); });   /* 押した時点の検索の URL（絞り込みの変更を含む）を渡す */
    const rec = document.createElement('button');
    rec.type = 'button';
    rec.className = 'fg-btn fg-rec app-btn app-btn--sm app-btn--dashed';
    rec.dataset.cite = hitCitation(hit);
    rec.textContent = '＋ 記録する';
    rec.title = origin ? `${originLabel()} の記録に、この箇所を入れます` : 'この箇所を記録に入れます';
    rec.addEventListener('click', (e) => { e.stopPropagation(); recordHit(rec, hit, card); });
    row.appendChild(go);
    row.appendChild(rec);
    /* 「本文で読む」と同じ行の左側に置く（カードの高さを増やさない）。案内・知らせは次の行に折り返す */
    foot.classList.add('has-fg');
    foot.insertBefore(row, foot.firstChild);
    /* #713：ワークスペースから来たときは「ワークスペースで開く」を主操作（実線）にし、「本文で読む」は読書モードで開くと分かる名前にして
       主操作より控えめにする（行き先は変えない）。Greekn へ直接来た人の結果の見た目は変えない */
    if (origin) {
      go.classList.add('is-main', 'app-btn--strong');
      go.classList.remove('app-btn--dashed');
      const read = foot.querySelector('.hit-open-btn-lg');
      if (read) { read.textContent = '読書モードで開く'; read.classList.add('fg-read', 'app-btn--ghost'); read.classList.remove('app-btn--quiet', 'app-btn--strong'); read.title = '読書モード（本文を読む画面）でこの節を開きます'; }
      mountLegend();
    }
    markHit(rec, hit);
    /* ログインから戻ったとき：押したヒットに印を付けて、見える位置へ送る（最初の1枚だけ） */
    if (recWant && !recWant.word && !recWant.done && recWant.book === hit.book && recWant.ch === hit.ch && recWant.verse === hit.verse) {
      recWant.done = true;
      card.classList.add('fg-target');
      setTimeout(() => { try { card.scrollIntoView({ block: 'center' }); rec.focus({ preventScroll: true }); } catch (_) { /* 静寂 */ } }, 300);
    }
  }

  /* ───────── 語のページ ───────── */
  function originToken() {
    const all = typeof ALL_TOKENS !== 'undefined' ? ALL_TOKENS : null;   // eslint-disable-line no-undef
    if (!origin || !origin.tokenIndex || !all) return null;
    for (let i = 0; i < all.length; i++) {
      const t = all[i];
      if (t && t.corpusId !== 'LXX' && t.bookKey === origin.book && Number(t.ch) === origin.ch && Number(t.verse) === origin.verse) {
        const u = all[i + origin.tokenIndex - 1];
        return u && u.bookKey === origin.book && Number(u.ch) === origin.ch && Number(u.verse) === origin.verse ? u : null;
      }
    }
    return null;
  }
  /* _igsdRenderPage（search-tool.html）が見出しを描いた後に呼ぶ。元の箇所で選んでいた語と同じ語のときだけ「＋ 記録する」を出す */
  function decorateWordPage(page, entry) {
    if (!page || !entry || !isJa() || !origin) return;
    const head = page.querySelector('.igsd-head');
    const t = originToken();
    if (!head || !t || !t.lemma || String(t.strong || '') !== String(entry.strong || '')) return;
    const box = document.createElement('div');
    box.className = 'fg-word-row';
    const where = `${placeLabel(origin.book, origin.ch, origin.verse)} の ${t.lemma}`;
    const rec = document.createElement('button');
    rec.type = 'button';
    rec.className = 'fg-btn fg-rec fg-rec-word app-btn app-btn--sm app-btn--dashed';
    rec.textContent = '＋ 記録する';
    rec.title = `${where}を語カードとして記録します`;
    const note = document.createElement('span');
    note.className = 'fg-word-note';
    note.textContent = `${where}を語カードに`;
    box.appendChild(rec);
    box.appendChild(note);
    head.parentNode.insertBefore(box, head.nextSibling);
    const row = { kind: 'word_card', book: origin.book, chapter: origin.ch, verse: origin.verse, lemma: t.lemma, strong: t.strong || null, sense_no: null, citation: null };
    const same = (x) => root.CompareData.sameHighlightRecord(x, row);
    (async () => {
      if (!hasStoredSession()) return;
      try { const A = await ensureAccount(); if (!A.user()) return; const rows = await rowsOf(A, origin.book, origin.ch); if (rows && rows.some(same)) setRecorded(rec); } catch (_) { /* 静寂 */ }
    })();
    rec.addEventListener('click', async () => {
      if (!hasStoredSession() && !authHash) { showGuide(box, 'login', 'word'); return; }
      rec.disabled = true;
      let A;
      try { A = await ensureAccount(); } catch (_) { rec.disabled = false; showGuide(box, 'offline', ''); return; }
      if (!A.user()) { rec.disabled = false; showGuide(box, 'login', 'word'); return; }
      const acc = await access(A);
      if (!acc || !acc.allowed) { rec.disabled = false; showGuide(box, acc && (acc.reason === 'offline' || acc.reason === 'unknown') ? 'offline' : 'plan', 'word'); return; }
      const rows = await rowsOf(A, origin.book, origin.ch);
      if (rows && rows.some(same)) { setRecorded(rec); return; }
      rec.textContent = '記録しています…';
      try {
        const saved = await A.collected.add(row);
        if (rows) rows.push(saved);
        setRecorded(rec);
        flash(box, `${where}を、${originLabel()} の記録に語カードとして入れました。`);
      } catch (_) {
        rec.disabled = false;
        rec.textContent = '＋ 記録する（もう一度）';
        flash(box, '記録できませんでした。接続を確かめて、もう一度お試しください。');
      }
    });
    if (recWant && recWant.word && !recWant.done) {
      recWant.done = true;
      box.classList.add('fg-target');
      setTimeout(() => { try { box.scrollIntoView({ block: 'center' }); rec.focus({ preventScroll: true }); } catch (_) { /* 静寂 */ } }, 300);
    }
  }
  /* ギリシャ語の検索で語のページの入口ができたとき（_igsdDecorateGreekQuery）。ログインから戻ったとき（fgrec=word）は語のページを開き直す */
  function onWordOpener(open) {
    if (recWant && recWant.word && !recWant.opened && typeof open === 'function') { recWant.opened = true; open(); }
  }

  /* ログインから戻ったとき（fgrec=<書.章.節>）：押したヒットを画面の下に1行で示し、その場で「＋ 記録する」を押せるようにする
     （一覧のどこにあるか・書の絞り込みで出していたかによらず、押したヒットが分かる。閉じられる。1回だけ） */
  async function mountPending() {
    if (!recWant || recWant.word || !isJa()) return;
    let A;
    try { A = await ensureAccount(); } catch (_) { return; }
    if (!A.user() || document.getElementById('fg-pending')) return;
    const hit = { book: recWant.book, ch: recWant.ch, verse: recWant.verse };
    const box = document.createElement('div');
    box.id = 'fg-pending';
    box.className = 'fg-pending';
    box.setAttribute('role', 'status');
    const t = document.createElement('span');
    t.className = 'fg-pending-t';
    t.textContent = `ログインしました。押した箇所（${placeLabel(hit.book, hit.ch, hit.verse)}）を記録に入れられます。`;
    const rec = document.createElement('button');
    rec.type = 'button';
    rec.className = 'fg-btn fg-rec app-btn app-btn--sm app-btn--dashed';
    rec.dataset.cite = hitCitation(hit);
    rec.textContent = '＋ 記録する';
    rec.addEventListener('click', () => recordHit(rec, hit, box));
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'fg-guide-x app-btn app-btn--sm app-btn--ghost app-btn--icon'; x.setAttribute('aria-label', '閉じる'); x.textContent = '×';
    x.addEventListener('click', () => box.remove());
    box.appendChild(t); box.appendChild(rec); box.appendChild(x);
    document.body.appendChild(box);
    markHit(rec, hit);
  }

  /* ───────── 起動 ───────── */
  function boot() {
    mountReturnBar();
    mountLegend();
    mountPending();
    if (authHash) ensureAccount().catch(() => { /* 静寂 */ });   /* ログインから戻ったら、URL が書き換わる前に受け取る */
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  root.FishGateLink = { origin, urlParams, decorateHit, decorateWordPage, onWordOpener, summary, _tokenIndexOf: tokenIndexOf };
})(window);
