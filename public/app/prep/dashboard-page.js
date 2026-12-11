/*
 * dashboard-page.js — FishGate のダッシュボード（/prep/dashboard、キュー #643）
 *
 * ログイン後の起点。中身は最小限の一覧だけ：
 *   - 箇所を開く（書・章 → 作業台 /prep/{書名コード}/{章}）
 *   - 最近見た箇所（枠2「見たもの」viewed_items。新しい順、同じ節は1つにまとめる）
 *   - 集めた箇所（枠1「集めたもの」collected_items を章ごとに束ね、種類ごとの件数を添える）
 *   - 自分の訳文（アカウントに保存した訳文＝collected_items の translation と、この端末の「自分の訳文」レーン compare_texts_v2 の章）
 *   - ご利用の状態（判定は Account.prepAccess() の1か所＝/account・作業台と同じ）。/account への入口は右上のアカウントのアイコン
 *     （#647。作業台と同じ形）にまとめ、この欄のボタンは使えない状態（申し込み・申告が要る）のときだけ出す
 *   - スマホ幅の下部ナビ（#646。作業台と同じ4項目：ホーム／本文／語／集めたもの。部品は app/prep/prep-nav.js）
 * 統計や飾りは足さない。新しいテーブルは作らない（アカウント基盤 supabase/migrations/20261208000000_account_base.sql の上に載せる）。
 * 未ログインではデータを読まず、ログインの案内だけを出す。
 */
(function () {
  'use strict';
  const A = window.Account;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => _escH(s);

  /* 書：作業台と同じ一覧（book-data.js の SB_BOOKS。新約＋旧約） */
  const BOOKS = (typeof SB_BOOKS !== 'undefined' && SB_BOOKS.nt)
    ? SB_BOOKS.nt.map((b) => ({ key: b.key, name: b.name, chapters: b.ch })).concat((SB_BOOKS.ot || []).map((b) => ({ key: b.key, name: b.name, chapters: b.ch, ot: true })))
    : [];
  const bookOf = (key) => BOOKS.find((b) => b.key === key) || null;
  const bookName = (key) => { const b = bookOf(key); return b ? b.name : key; };
  /* 箇所URL（compare-data.js の placePath と同じ形。ここでは章・節・同章内の範囲だけを作る） */
  function placeHref(book, ch, from, to) {
    const b = `/prep/${String(book).toLowerCase()}/${Number(ch)}`;
    if (from == null) return b;
    if (to == null || Number(to) === Number(from)) return `${b}-${Number(from)}`;
    return `${b}-${Number(from)}-${Number(to)}`;
  }
  function placeText(book, ch, from, to) {
    if (from == null) return `${bookName(book)} ${ch}章`;
    return `${bookName(book)} ${ch}:${from}${to != null && Number(to) !== Number(from) ? '–' + to : ''}`;
  }
  const emptyP = (t) => `<p class="dsh-empty">${esc(t)}</p>`;
  const failP = '<p class="dsh-empty">読み込めませんでした。接続を確かめて、開き直してください。</p>';

  /* ───────── 箇所を開く ───────── */
  function setupOpen() {
    const sel = $('dsh-book');
    const opt = (b) => `<option value="${esc(b.key)}">${esc(b.name)}</option>`;
    sel.innerHTML = BOOKS.filter((b) => !b.ot).map(opt).join('')
      + (BOOKS.some((b) => b.ot) ? `<optgroup label="旧約（自分の訳文だけ）">${BOOKS.filter((b) => b.ot).map(opt).join('')}</optgroup>` : '');
    const ch = $('dsh-ch');
    const sync = () => { const b = bookOf(sel.value); ch.max = b ? String(b.chapters) : ''; if (b && Number(ch.value) > b.chapters) ch.value = String(b.chapters); };
    sel.addEventListener('change', sync);
    sync();
    $('dsh-open').addEventListener('submit', (e) => {
      e.preventDefault();
      const b = bookOf(sel.value);
      const c = Math.floor(Number(ch.value));
      if (!b || !(c >= 1 && c <= b.chapters)) { ch.focus(); return; }
      location.assign(placeHref(b.key, c));
    });
  }

  /* ───────── 最近見た箇所 ───────── */
  const VIEWED_SHOW = 20;
  function renderViewed(rows) {
    const el = $('dsh-viewed');
    if (!rows.length) { el.innerHTML = emptyP('まだありません。ワークスペースで語を選ぶと、ここに並びます。'); return; }
    const seen = new Map();   /* 書.章.節 → { book, ch, v, lemmas[] }（最初に出たもの＝最も新しい順） */
    for (const r of rows) {
      const k = `${r.book}.${r.chapter}.${r.verse}`;
      let x = seen.get(k);
      if (!x) { if (seen.size >= VIEWED_SHOW) continue; x = { book: r.book, ch: r.chapter, v: r.verse, lemmas: [] }; seen.set(k, x); }
      if (r.lemma && !x.lemmas.includes(r.lemma)) x.lemmas.push(r.lemma);
    }
    el.innerHTML = '<ul class="dsh-list">' + [...seen.values()].map((x) =>
      `<li><a href="${esc(placeHref(x.book, x.ch, x.v))}">${esc(placeText(x.book, x.ch, x.v))}</a>${x.lemmas.length ? `<span class="dsh-meta" lang="grc">${esc(x.lemmas.join('・'))}</span>` : ''}</li>`).join('') + '</ul>';
  }

  /* ───────── 集めた箇所・自分の訳文（アカウント） ───────── */
  const KIND_LABEL = { word_card: '語カード', memo: 'メモ', translation: '訳文' };
  function renderCollected(items) {
    const el = $('dsh-coll');
    if (!items.length) { el.innerHTML = emptyP('まだありません。ワークスペースの辞書の「集める」や、「集めたもの」の面のメモから足せます。'); return; }
    const groups = new Map();   /* 書.章 → { book, ch, from, to, n:{kind:件数} }（書・章の順：listAll の並び） */
    for (const x of items) {
      const k = `${x.book}.${x.chapter}`;
      let g = groups.get(k);
      if (!g) { g = { book: x.book, ch: x.chapter, from: Infinity, to: 0, n: {} }; groups.set(k, g); }
      const a = Number(x.verse), b = Number(x.verse_end || x.verse);
      if (a < g.from) g.from = a;
      if (b > g.to) g.to = b;
      g.n[x.kind] = (g.n[x.kind] || 0) + 1;
    }
    el.innerHTML = '<ul class="dsh-list">' + [...groups.values()].map((g) => {
      const counts = Object.keys(KIND_LABEL).filter((k) => g.n[k]).map((k) => `${KIND_LABEL[k]} ${g.n[k]}`).join('・');
      return `<li><a href="${esc(placeHref(g.book, g.ch, g.from, g.to))}">${esc(placeText(g.book, g.ch, g.from, g.to))}</a><span class="dsh-meta">${esc(counts)}</span></li>`;
    }).join('') + '</ul>';
  }
  const SNIPPET = 80;
  function renderTranslations(items, local) {
    const el = $('dsh-tr');
    const tr = items.filter((x) => x.kind === 'translation');
    let h = '';
    if (tr.length) {
      h += '<p class="dsh-sub">アカウントに保存した訳文</p><ul class="dsh-list">' + tr.map((x) => {
        const body = String(x.body || '');
        const snip = body.length > SNIPPET ? body.slice(0, SNIPPET) + '…' : body;
        return `<li><a href="${esc(placeHref(x.book, x.chapter, x.verse, x.verse_end))}">${esc(placeText(x.book, x.chapter, x.verse, x.verse_end))}</a><span class="dsh-body">${esc(snip)}</span></li>`;
      }).join('') + '</ul>';
    }
    if (local.length) {
      h += '<p class="dsh-sub">この端末の「自分の訳文」（アカウントには上げていません）</p><ul class="dsh-list">' + local.map((x) =>
        `<li><a href="${esc(placeHref(x.book, x.ch))}">${esc(placeText(x.book, x.ch))}</a><span class="dsh-meta">${esc(x.labels.join('・'))}（${x.verses}節）</span></li>`).join('') + '</ul>';
    }
    el.innerHTML = h || emptyP('まだありません。ワークスペースの「自分の訳文」レーンに貼るか、「集めたもの」の面で訳文を書くと、ここに並びます。');
  }
  /* この端末の「自分の訳文」（作業台の compare_texts_v2。形：{ "書.章": { entries: [{ label, verses: { 節: 本文 } }] } }）。
     読むだけ（書き換えない）。旧形式（compare_mytext_v1）しか無い端末は、作業台を一度開くと写される */
  function localTranslations() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem('compare_texts_v2') || 'null'); } catch (_) { d = null; }
    if (!d || typeof d !== 'object' || Array.isArray(d)) return [];
    const out = [];
    for (const [k, v] of Object.entries(d)) {
      const m = /^([1-3]?[A-Z]{2,3})\.(\d+)$/.exec(k);
      if (!m || !bookOf(m[1]) || !v || !Array.isArray(v.entries)) continue;
      const labels = [];
      let verses = 0;
      for (const e of v.entries) {
        if (!e || typeof e.label !== 'string' || !e.verses || typeof e.verses !== 'object') continue;
        const n = Object.values(e.verses).filter((t) => typeof t === 'string' && t !== '').length;
        if (!n) continue;
        labels.push(e.label);
        verses = Math.max(verses, n);
      }
      if (labels.length) out.push({ book: m[1], ch: Number(m[2]), labels, verses });
    }
    const order = (b) => BOOKS.findIndex((x) => x.key === b);
    return out.sort((a, b) => order(a.book) - order(b.book) || a.ch - b.ch);
  }

  /* ───────── ご利用の状態（/account の表示と同じ判定・同じ言い方） ───────── */
  function ymd(iso) { const d = new Date(iso); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`; }
  async function renderPlan() {
    const el = $('dsh-plan');
    let acc;
    try { acc = await A.prepAccess(); } catch (_) { acc = { allowed: false, reason: 'unknown' }; }
    let sub = acc.subscription || null;
    if (!sub && acc.reason !== 'subscription') { try { sub = await A.billing.get(); } catch (_) { /* 読めなくても表示は続ける */ } }
    /* #647：アカウント設定への入口は右上のアイコンのメニューにある。ここのボタンは、申し込み・申告が要るとき（使えない状態）だけ出す */
    const go = $('dsh-plan-go');
    if (go) go.hidden = acc.reason === 'monitor' || acc.reason === 'student' || acc.reason === 'subscription';
    if (acc.reason === 'monitor') {
      el.textContent = `モニターとして、/prep を無料で使えます${acc.until ? `（${ymd(acc.until)}まで）` : ''}。`;
    } else if (acc.reason === 'student') {
      el.textContent = `学生の申告により、/prep を無料で使えます${acc.until ? `（${ymd(acc.until)}まで）` : ''}。`;
    } else if (acc.reason === 'subscription') {
      const p = A.billing.PLANS[sub && sub.plan];
      const end = sub && sub.current_period_end ? ymd(sub.current_period_end) : '';
      el.textContent = sub && sub.cancel_at_period_end
        ? `${p ? p.label + 'プラン' : 'ご利用プラン'}は解約の手続き済みです。${end ? end + 'まで' : '期間の終わりまで'} /prep を使えます。`
        : `${p ? p.label + 'プラン' : 'ご利用プラン'}をご利用中です${end ? `（次の更新：${end}）` : ''}。`;
    } else if (acc.reason === 'unknown' || acc.reason === 'offline') {
      el.textContent = 'ご利用プランの状態を確かめられませんでした。時間をおいて開き直してください。';
    } else {
      el.textContent = sub && sub.status
        ? 'ご利用プランは終了しています。ワークスペースをまた使うには、アカウント設定から申し込んでください。集めたものの書き出しは、アカウント設定からいつでもできます。'
        : 'ワークスペースは、ご利用プラン（月 ¥1,000・年 ¥9,800）でお使いいただけます。学生の方は、申告だけで無料です。申し込みと学生の申告は、アカウント設定からできます。';
    }
  }

  /* ───────── 下部ナビ（#646） ─────────
     ホームはこの画面（現在地）。本文・語・集めたものは、最後に作業台で開いた箇所（作業台が端末に残す prep_last_place_v1）の
     その面へ移る（#m=… で面を伝える。作業台は起動時に1回だけ読む）。まだ箇所を開いていない端末では押せない印にし、理由を添える */
  const PLACE_RE = /^\/prep\/[1-3]?[a-z]{2,3}\/[0-9]+(?:-[0-9]+){0,3}$/;
  function lastPlace() {
    let v = null;
    try { v = localStorage.getItem('prep_last_place_v1'); } catch (_) { v = null; }
    return typeof v === 'string' && PLACE_RE.test(v) ? v : null;
  }
  function renderNav() {
    const nav = $('dsh-nav');
    if (!nav || !window.PrepNav) return;
    const lp = lastPlace();
    const why = 'まだ箇所を開いていません。上の「箇所を開く」からワークスペースを開くと使えます。';
    nav.innerHTML = window.PrepNav.html({
      current: 'home',
      href: Object.assign({ home: '/prep/dashboard' }, lp ? { text: lp + '#m=text', word: lp + '#m=word', collected: lp + '#m=collected' } : {}),
      disabled: lp ? {} : { text: why, word: why, collected: why },
    });
  }

  /* ───────── アカウントのアイコンのメニュー（#647。作業台と同じ形） ───────── */
  function setupAccountMenu() {
    const box = $('dsh-acct');
    const btn = $('dsh-menu-b');
    const menu = $('dsh-menu');
    if (!box || !btn || !menu) return;
    box.hidden = false;
    const badge = menu.querySelector('[data-account-badge]');
    if (badge && window.AccountBadge) window.AccountBadge.mount(badge, 'prep', { layout: 'menu' });
    if (box.dataset.ready) return;
    box.dataset.ready = '1';
    const close = (focus) => { if (menu.hidden) return; menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (focus) btn.focus(); };
    btn.addEventListener('click', () => { menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); });
    document.addEventListener('click', (e) => { if (!box.contains(e.target)) close(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(true); });
  }

  /* ───────── 起動 ───────── */
  function showGate(notice) {
    $('dsh-loading').hidden = true;
    $('dsh-in').hidden = true;
    $('dsh-gate').hidden = false;
    if ($('dsh-nav')) $('dsh-nav').innerHTML = '';
    if ($('dsh-acct')) $('dsh-acct').hidden = true;
    if (notice) $('dsh-gate-text').textContent = notice;
    document.title = 'FishGate：ログイン';
  }
  async function showDashboard() {
    $('dsh-loading').hidden = true;
    $('dsh-gate').hidden = true;
    $('dsh-in').hidden = false;
    document.title = 'FishGate：ダッシュボード';
    setupOpen();
    setupAccountMenu();
    renderNav();
    const local = localTranslations();
    await Promise.all([
      A.viewed.list().then(renderViewed, () => { $('dsh-viewed').innerHTML = failP; }),
      A.collected.listAll().then((items) => { const xs = Array.isArray(items) ? items : []; renderCollected(xs); renderTranslations(xs, local); },
        () => { $('dsh-coll').innerHTML = failP; $('dsh-tr').innerHTML = failP; }),
      renderPlan(),
    ]);
  }
  if (!A) { showGate('ログインの機能を読み込めませんでした。時間をおいて開き直してください。'); return; }
  A.init().then((st) => {
    if (st && st.user) showDashboard(); else showGate(null);
    /* 開いている間にログアウトしたら案内に切り替え、案内の間にログインしたら開き直す */
    A.onChange((s) => {
      if (!s || !s.ready) return;
      if (!s.user && $('dsh-gate').hidden) showGate(null);
      else if (s.user && !$('dsh-gate').hidden) location.reload();
    });
  }, () => showGate('ログインの状態を確かめられませんでした。時間をおいて開き直してください。'));
})();
