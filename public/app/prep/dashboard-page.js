/*
 * dashboard-page.js — FishGate のダッシュボード（/prep/dashboard、キュー #643。#671 で作り直し）
 *
 * 分析画面ではなく「前回の続きにすぐ戻れる入口」。形は Google ドキュメントのホームの3段（左レール・メニューは置かない）：
 *   ① 上部バー：FishGate／箇所入力欄（箇所専用。語の検索とは混ぜない）／アカウントのアイコン（#647 の形のまま）
 *      入力の表記解析は app/prep/place-input.js（書名は CompareData.resolveBookName、URL は CompareData.placePath）。
 *      読めないときはエラーで止めず、書と章の選択（#643 の形）をその場に出す。
 *   ② 灰色の帯：「テーマから開く」「語から開く」のカード（中身は app/prep/dashboard-picks.js の1か所）。
 *      語カードはワークスペースへ #w=<Strong> を渡し、開いた範囲でその語を選んだ状態にする（compare-page.js の selectWordFromHash）。
 *   ③ 白地：「最近の備え」＝記録（語カード・メモ。アカウントの collected_items）と自分の訳文のある箇所を、最近触った順に最大5件。
 *      自分の訳文は別の欄にせず「自分の訳文あり」の印にまとめる（アカウントの訳文＝collected_items の translation、
 *      この端末の訳文＝compare_texts_v2。端末の訳文は時刻を持たないので、時刻のあるものの後ろに書・章の順で並べる）。
 *      先頭は「続きから」＝この端末の最後の箇所（prep_last_place_v1。作業台が残す）。アカウントへの保存は別項目（第2段）。
 *      続きも記録も無い初めての面では、帯に見出し「今日は、どこを開きますか。」を出し、カードを主役にする（一覧は出さない）。
 *      ご利用の状態の1行と利用規約・プライバシーポリシーは右上のアカウントメニューの中（#699）。判定は Account.prepAccess() の1か所のまま。
 *      一覧の下には、使えない状態（申し込み・申告が要る／確かめられない）のときだけ、同じ案内と「アカウント設定を開く」ボタンを残す。
 *      「最近の備え」は Claude の「最近のセッション」に寄せた形（#699）：小さい灰色の見出し・2行の行（箇所名／灰色の要約）・区切り線なし。
 *   スマホ幅の下部ナビ（#646。#719 からホーム／読む／記録／検索。部品は app/prep/prep-nav.js）。
 * 「最近見た箇所」（viewed_items）は #671 で表示から外した（データは消さない・読まない）。新しいテーブルは作らない。
 * 未ログインではデータを読まず、ログインの案内だけを出す。
 */
(function () {
  'use strict';
  const A = window.Account;
  const CD = window.CompareData;
  const PI = window.PrepPlaceInput;
  const PICKS = window.PrepPicks || { themes: [], words: [] };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => _escH(s);

  /* 書：作業台と同じ一覧（book-data.js の SB_BOOKS。新約＋旧約） */
  const BOOKS = (typeof SB_BOOKS !== 'undefined' && SB_BOOKS.nt)
    ? SB_BOOKS.nt.map((b) => ({ key: b.key, name: b.name, chapters: b.ch })).concat((SB_BOOKS.ot || []).map((b) => ({ key: b.key, name: b.name, chapters: b.ch, ot: true })))
    : [];
  const bookOf = (key) => BOOKS.find((b) => b.key === key) || null;
  const bookName = (key) => { const b = bookOf(key); return b ? (PI ? PI.shortName(b.name) : b.name) : key; };
  /* 箇所URL（compare-data.js の placePath） */
  function placeHref(book, ch, from, to) {
    return CD.placePath({ book, ch: Number(ch), from: from == null ? 1 : Number(from), to: from == null ? Infinity : Number(to == null ? from : to) }, from == null);
  }
  function placeText(book, ch, from, to) {
    if (from == null) return `${bookName(book)} ${ch}章`;
    return `${bookName(book)} ${ch}:${from}${to != null && Number(to) !== Number(from) ? '–' + to : ''}`;
  }
  function refText(r) {
    if (r.ch2 != null) return `${bookName(r.book)} ${r.ch}:${r.from}–${r.ch2}:${r.to2}`;
    return r.to === Infinity ? placeText(r.book, r.ch) : placeText(r.book, r.ch, r.from, r.to);
  }
  const emptyP = (t) => `<p class="dsh-empty">${esc(t)}</p>`;
  const failP = '<p class="dsh-empty">記録を読み込めませんでした。接続を確かめて、開き直してください。</p>';

  /* ───────── ① 箇所入力（自由入力）と、読めないときの書・章の選択 ───────── */
  function setupFind() {
    const form = $('dsh-find');
    const q = $('dsh-q');
    form.hidden = false;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const s = q.value.trim();
      const path = s && PI ? PI.toPath(s, BOOKS, CD) : null;
      if (path) { location.assign(path); return; }
      showPick(s);
    });
    setupPick();
    followKeyboard();
  }
  /* #698：スマホでキーボードが出たら、入力欄をキーボードの上へ（#702：ボトムナビは隠す）。visualViewport が無い環境では何もしない */
  function followKeyboard() {
    const vv = window.visualViewport;
    if (!vv) return;
    const el = document.documentElement;
    const root = el.style;
    const upd = () => {
      const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      /* #702：キーボードありの間はボトムナビを表示だけ隠す（クラスで CSS が切り替える。部品・リンクは変えない） */
      if (kb > 80) { root.setProperty('--dsh-kb', kb + 'px'); root.setProperty('--dsh-nav-hide', 'calc(56px + max(8px, env(safe-area-inset-bottom, 0px)) - env(safe-area-inset-bottom, 0px))')   /* #719：浮くピルの分だけ下げる（入力欄はキーボードの直上＋safe-area。#702 と同じ位置） */; el.classList.add('dsh-kb-open'); }
      else { root.removeProperty('--dsh-kb'); root.removeProperty('--dsh-nav-hide'); el.classList.remove('dsh-kb-open'); }
    };
    vv.addEventListener('resize', upd);
    vv.addEventListener('scroll', upd);
  }
  function setupPick() {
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
    $('dsh-pick-x').addEventListener('click', () => { $('dsh-pick').hidden = true; $('dsh-q').focus(); });
  }
  function showPick(s) {
    const msg = $('dsh-pick-msg');
    msg.textContent = s
      ? `「${s}」を箇所として読み取れませんでした。書と章から選べます（入力の例：ルカ 1:1–2、ローマ 8章）。`
      : '書と章から選べます（入力の例：ルカ 1:1–2、ローマ 8章）。';
    const key = s && PI ? PI.bookOnly(s, BOOKS, CD) : null;
    const sel = $('dsh-book');
    if (key && bookOf(key)) { sel.value = key; sel.dispatchEvent(new Event('change')); }
    $('dsh-pick').hidden = false;
    sel.focus();
  }

  /* ───────── ② テーマから開く／語から開く ───────── */
  function cardPlace(x) { return placeText(x.place.book, x.place.ch, x.place.from, x.place.to) + (x.from_only ? ' から' : ''); }
  function renderCards() {
    const href = (x) => CD.placePath(x.place);
    $('dsh-themes').innerHTML = PICKS.themes.map((t) => `<li><a class="dsh-card" href="${esc(href(t))}">`
      + `<span class="dsh-card-k">${esc(t.kind || '')}</span><span class="dsh-card-n">${esc(t.name)}</span>`
      + `<span class="dsh-card-p">${esc(cardPlace(t))}</span><span class="dsh-card-l">${esc(t.line)}</span></a></li>`).join('');
    $('dsh-words').innerHTML = PICKS.words.map((w) => `<li><a class="dsh-card" href="${esc(href(w) + '#w=' + w.strong)}">`
      + `<span class="dsh-card-n">${esc(w.ja)}<span lang="grc">${esc(w.grc)}</span></span>`
      + `<span class="dsh-card-p">${esc(cardPlace(w))}</span><span class="dsh-card-l">${esc(w.line)}</span></a></li>`).join('');
  }

  /* ───────── ③ 最近の備え（続きから＋記録・自分の訳文のある箇所） ───────── */
  const RECENT_MAX = 5;
  const KIND_LABEL = { word_card: '語カード', memo: 'メモ', passage: '記録した節', parallel: '並行箇所', xref: '相互参照', search: '検索から' };   /* #692：ハイライトから記録した節も記録として数える（ハイライト自体は数えない）。#709：記録タブに出る記録は kind で除外せず全部数える（並行箇所・相互参照・検索からも。ラベルは記録タブのバッジと同じ）。translation は件数でなく「自分の訳文あり」の印（従来どおり） */
  const PLACE_RE = /^\/prep\/[1-3]?[a-z]{2,3}\/[0-9]+(?:-[0-9]+){0,3}$/;
  function lastPlace() {
    let v = null;
    try { v = localStorage.getItem('prep_last_place_v1'); } catch (_) { v = null; }
    return typeof v === 'string' && PLACE_RE.test(v) ? v : null;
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
      const has = v.entries.some((e) => e && e.verses && typeof e.verses === 'object' && Object.values(e.verses).some((t) => typeof t === 'string' && t !== ''));
      if (has) out.push({ book: m[1], ch: Number(m[2]) });
    }
    return out;
  }
  /* 箇所（書・章）ごとに束ねる：{ book, ch, from, to, n:{kind:件数}, tr, last(ミリ秒|0) } */
  function recentGroups(items, local) {
    const groups = new Map();
    const get = (book, ch) => {
      const k = `${book}.${ch}`;
      let g = groups.get(k);
      if (!g) { g = { book, ch: Number(ch), from: Infinity, to: 0, n: {}, tr: false, last: 0 }; groups.set(k, g); }
      return g;
    };
    for (const x of items) {
      if (!x || !bookOf(x.book)) continue;
      const g = get(x.book, x.chapter);
      const a = Number(x.verse), b = Number(x.verse_end || x.verse);
      if (a < g.from) g.from = a;
      if (b > g.to) g.to = b;
      if (x.kind === 'translation') g.tr = true;
      else g.n[x.kind] = (g.n[x.kind] || 0) + 1;
      const t = Date.parse(x.updated_at || x.created_at || '') || 0;
      if (t > g.last) g.last = t;
    }
    for (const x of local) get(x.book, x.ch).tr = true;
    const order = (b) => BOOKS.findIndex((x) => x.key === b);
    return [...groups.values()].sort((a, b) => (b.last - a.last) || (order(a.book) - order(b.book)) || (a.ch - b.ch));
  }
  function md(ms) { const d = new Date(ms); return `${d.getMonth() + 1}月${d.getDate()}日`; }
  /* #699：行は2行だけ。1行目＝箇所名（＋「続きから」を小さい灰色の文字で添える）。2行目＝灰色の1行で、中身・自分の訳文・日付を「・」でつなぐ */
  function rowHtml(g, cont) {
    const counts = Object.keys(KIND_LABEL).filter((k) => g.n && g.n[k]).map((k) => `${KIND_LABEL[k]} ${g.n[k]}`).join('・');
    const when = g.last ? md(g.last) : (g.tr && !counts ? 'この端末' : '');
    const meta = [g.metaText || counts, g.tr ? '自分の訳文あり' : '', when].filter(Boolean).join('・');
    return `<li><a class="dsh-item" href="${esc(g.href)}"><span class="dsh-item-p"><span class="dsh-item-t">${esc(g.text)}</span>`
      + (cont ? '<span class="dsh-item-c">続きから</span>' : '') + '</span>'
      + (meta ? `<span class="dsh-item-m">${esc(meta)}</span>` : '') + '</a></li>';
  }
  /* items：アカウントの記録（読めなかったときは null）。戻り値：初めての面か */
  function renderRecent(items, local) {
    const lp = lastPlace();
    const cont = lp ? CD.parsePlacePath(lp, BOOKS) : null;
    const groups = recentGroups(items || [], local).slice(0, RECENT_MAX);
    groups.forEach((g) => { g.href = placeHref(g.book, g.ch, g.from === Infinity ? null : g.from, g.to); g.text = g.from === Infinity ? placeText(g.book, g.ch) : placeText(g.book, g.ch, g.from, g.to); });
    let rows = groups.map((g) => ({ g, cont: false }));
    if (cont) {
      /* 続きの箇所と同じ章の記録があれば、その行を先頭に上げて印を付ける（開く先は最後に開いた範囲） */
      const i = rows.findIndex((x) => x.g.book === cont.book && x.g.ch === cont.ch);
      if (i >= 0) { const [x] = rows.splice(i, 1); x.cont = true; x.g.href = lp; x.g.text = refText(cont); rows.unshift(x); }
      else rows.unshift({ g: { href: lp, text: refText(cont), n: {}, tr: false, last: 0, metaText: '最後に開いた箇所' }, cont: true });
    }
    const first = !rows.length && items !== null;
    const el = $('dsh-recent');
    if (items === null) el.innerHTML = (rows.length ? `<ul class="dsh-list">${rows.map((x) => rowHtml(x.g, x.cont)).join('')}</ul>` : '') + failP;
    else el.innerHTML = rows.length ? `<ul class="dsh-list">${rows.map((x) => rowHtml(x.g, x.cont)).join('')}</ul>` : emptyP('まだありません。');
    $('dsh-recent-sec').hidden = first;
    $('dsh-hero').hidden = !first;
    $('dsh-band').classList.toggle('is-first', first);
    return first;
  }

  /* ───────── ご利用の状態（/account の表示と同じ判定・同じ言い方） ───────── */
  function ymd(iso) { const d = new Date(iso); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`; }
  async function renderPlan() {
    const el = $('dsh-plan');
    let acc;
    try { acc = await A.prepAccess(); } catch (_) { acc = { allowed: false, reason: 'unknown' }; }
    /* #668：使える状態でワークスペースの入口（この画面）を開いたら、/prep/start の回答キーを消す（構成 compare_config_v1 は残す）。
       学生の申告から直接ここへ来た人も同じ。登録の途中で離れた人（使えない状態）の回答は残す */
    if (acc && acc.allowed) { try { localStorage.removeItem('prep_start_answers_v1'); } catch (_) { /* 静寂 */ } }
    let sub = acc.subscription || null;
    if (!sub && acc.reason !== 'subscription') { try { sub = await A.billing.get(); } catch (_) { /* 読めなくても表示は続ける */ } }
    /* #647：アカウント設定への入口は右上のアイコンのメニューにある。ここのボタンは、申し込み・申告が要るとき（使えない状態）だけ出す */
    /* #699：ご利用の状態の1行はアカウントのメニューの中（#dsh-plan）。使えない状態のときだけ、同じ案内とボタンを一覧の下（#dsh-plan-warn）にも残す */
    const usable = acc.reason === 'monitor' || acc.reason === 'student' || acc.reason === 'subscription' || acc.reason === 'trial';
    if (acc.reason === 'trial') {
      /* #667：本人が始めた2週間無料トライアル。申し込みボタンは出さない（期限が過ぎたら下の案内に自動で戻る） */
      el.textContent = `無料トライアル中です${acc.until ? `（${md(Date.parse(acc.until))}まで）` : ''}。カードの登録は要りません。終わったあとは月 ¥1,000 で続けられます。`;
    } else if (acc.reason === 'monitor') {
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
        ? 'ご利用プランは終了しています。ワークスペースをまた使うには、アカウント設定から申し込んでください。記録の書き出しは、アカウント設定からいつでもできます。'
        : 'ワークスペースは、ご利用プラン（月 ¥1,000・年 ¥9,800）でお使いいただけます。学生の方は、申告だけで無料です。申し込みと学生の申告は、アカウント設定からできます。';
      /* #667：トライアルをまだ始めていない人には、試せることを添える（始めるのはワークスペースを開いたときの案内から） */
      if (acc.reason === 'none' && acc.trial === 'available') el.textContent += '2週間無料で試せます。';
    }
    const warn = $('dsh-plan-warn');
    if (warn) {
      warn.hidden = usable;
      const t = $('dsh-plan-note');
      if (t) t.textContent = usable ? '' : el.textContent;
    }
  }

  /* ───────── 下部ナビ（#646。#671 で「集めたもの」→「記録」） ─────────
     ホームはこの画面（現在地）。読む・記録は、最後に作業台で開いた箇所（prep_last_place_v1）のその面へ移る（#719：「語」は下部ナビから降ろした）
     （#m=… で面を伝える。作業台は起動時に1回だけ読む）。まだ箇所を開いていない端末では押せない印にし、理由を添える */
  function renderNav() {
    const nav = $('dsh-nav');
    if (!nav || !window.PrepNav) return;
    const lp = lastPlace();
    const why = 'まだ箇所を開いていません。上の入力欄かカードからワークスペースを開くと使えます。';
    nav.innerHTML = window.PrepNav.html({
      current: 'home',
      /* #713：検索（Greekn）はダッシュボードからも開ける。ここには選んだ語も元の箇所も無いので、空の検索画面を開く（戻りはブラウザの「戻る」） */
      href: Object.assign({ home: '/prep/dashboard', search: '/ja/search' }, lp ? { text: lp + '#m=text', collected: lp + '#m=collected' } : {}),
      disabled: lp ? {} : { text: why, collected: why },
    });
    const sb = nav.querySelector('[data-pnav="search"]');
    if (sb && window.PrepNav.markBusy) sb.addEventListener('click', () => window.PrepNav.markBusy(sb));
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

  /* ───────── スマホ幅のアイコンとアバター（#719：アイコンの全面統一・右上は円形のアバター） ─────────
   * スマホ幅だけ、入力欄の虫眼鏡を共通のアイコン（app/prep/prep-icons.js）に、右上のアカウントのボタンをアバター
   *（プロフィール画像、無ければ名前の頭文字）に替える。PC 幅では HTML に書いたもの（従来の形）に戻す。 */
  const MOBILE_Q = window.matchMedia ? window.matchMedia('(max-width: 760px)') : null;
  const pcIcons = {};
  function applyMobileIcons() {
    const PI = window.PrepIcons;
    const btn = $('dsh-menu-b');
    const find = $('dsh-find');
    if (!PI || !btn || !find) return;
    if (pcIcons.btn == null) { pcIcons.btn = btn.innerHTML; pcIcons.find = (find.querySelector('.dsh-find-ico') || {}).outerHTML || ''; }
    const mob = !!(MOBILE_Q && MOBILE_Q.matches);
    const ico = find.querySelector('.dsh-find-ico');
    if (mob) {
      const u = A && A.user ? A.user() : null;
      btn.innerHTML = PI.avatar(u);
      btn.classList.add('fg-av');
      PI.bindAvatar(btn, u);
      if (ico && !ico.classList.contains('fg-ico')) { const t = document.createElement('span'); t.innerHTML = PI.svg('search', { size: 20, cls: 'dsh-find-ico' }); ico.replaceWith(t.firstChild); }
    } else {
      btn.innerHTML = pcIcons.btn;
      btn.classList.remove('fg-av');
      if (ico && ico.classList.contains('fg-ico') && pcIcons.find) { const t = document.createElement('span'); t.innerHTML = pcIcons.find; ico.replaceWith(t.firstChild); }
    }
  }
  if (MOBILE_Q) {
    const onQ = () => { if (!$('dsh-in').hidden) applyMobileIcons(); };
    if (MOBILE_Q.addEventListener) MOBILE_Q.addEventListener('change', onQ); else if (MOBILE_Q.addListener) MOBILE_Q.addListener(onQ);
  }

  /* ───────── 起動 ───────── */
  function showGate(notice) {
    $('dsh-loading').hidden = true;
    $('dsh-in').hidden = true;
    $('dsh-gate').hidden = false;
    if ($('dsh-find')) $('dsh-find').hidden = true;
    if ($('dsh-pick')) $('dsh-pick').hidden = true;
    if ($('dsh-nav')) $('dsh-nav').innerHTML = '';
    if ($('dsh-acct')) $('dsh-acct').hidden = true;
    if (notice) $('dsh-gate-text').textContent = notice;
    document.title = 'FishGate：ログイン';
  }
  async function showDashboard() {
    $('dsh-loading').hidden = true;
    $('dsh-gate').hidden = true;
    $('dsh-in').hidden = false;
    document.title = 'FishGate';
    setupFind();
    setupAccountMenu();
    applyMobileIcons();
    renderNav();
    renderCards();
    const local = localTranslations();
    await Promise.all([
      A.collected.listAll().then((items) => renderRecent(Array.isArray(items) ? items : [], local), () => renderRecent(null, local)),
      renderPlan(),
    ]);
  }
  if (!A || !CD) { showGate('ログインの機能を読み込めませんでした。時間をおいて開き直してください。'); return; }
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
