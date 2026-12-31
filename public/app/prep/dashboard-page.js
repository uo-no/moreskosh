/*
 * dashboard-page.js — FishGate のホーム（/prep/home、キュー #643。#671 で作り直し、#738 で「続きから」を主役に組み替え）
 *
 * ホームはワークスペースの外。どの箇所のワークスペースを開くかを選ぶ入口だけで、本文を読んだり調べたりはしない。上から：
 *   ① 続きから：最後の箇所（この端末の prep_last_place_v1 と、アカウントの prep_places の新しい方。#740）。箇所名・記録の内訳（種類ごと。ハイライトは数えない）・
 *      自分の訳文の有無と置き場所（アカウント／この端末）・最後に触れた日。カード全体でそのワークスペースを開く。
 *      最後の箇所が無く記録はあるとき（別の端末で備えた等）は、履歴の先頭をここに大きく出す。
 *   #958：ワークスペース＝説教準備1件（箇所を1つ以上持つ。app/prep/workspace-store.js）。①は最後に開いたワークスペース、②はそのほかのワークスペースで、行は中の箇所をつないだ名前。
 *      ③に入れた箇所を持つワークスペースがあればそれを開き、無ければ新しく作る（作業台が決める）。下の②の説明は、表がまだ無いとき（SQL の実行前）の出し方。
 *   ② 以前のワークスペース（#950）：開いた箇所の履歴（表 prep_place_history）と、記録・自分の訳文のある箇所を、最近触った順に1つの一覧で全部出す。
 *      履歴の範囲に入る記録はその行に数え、どの範囲にも入らない記録・訳文は章ごとの行にする。続きからと同じ箇所は出さない。
 *      行の右端は「…」1つ（#965。PC・スマホ共通）：ピン留めする／外す と 非表示にする。ピン留めした行は上の「ピン留め済み」に出す。
 *      非表示は削除ではなく、この一覧から外すだけ。復元は一覧の下に畳んだ「非表示のワークスペース」から（0件なら見出しも出さない）。
 *      記録・訳文だけの行を操作したときは、その箇所のワークスペースを作ってから行う。
 *   ③ 別の箇所を開く：箇所専用の自由入力（表記解析は app/prep/place-input.js）。新しく開く入口はここだけ。読めなければ書き方の例をその場に出す。語の検索とは混ぜない。
 *   ④ 状態の1行（記録・保存した探し方の件数）と、過去の記録を探す：箇所と記録の中身で探し、その箇所の記録の面を開く（#m=collected）。
 *      記録が1件も無ければ、状態の1行ごと出さない（#770）。
 *   ⑤ ご利用の状態：最下部に小さく1行。判定は Account.prepAccess() の1か所のまま。
 *   初めての面（続きも以前のワークスペースも無い）だけ、③を主役にし（見出し「今日は、どこを開きますか。」）、下に「テーマから開く」を置く。
 *   PC 幅は①②④③の順で、③は一覧が長くても画面の下に残る。スマホ幅（#840）：①②④の順で、③の入力は画面下の固定の枠へ移し、
 *      学生の申告の1行だけをその下に置く（キーボードの表示中は入力の上：#882。ほかの状態の1行は、従来どおり並びの最後）。下部ナビは置かない。
 *   おすすめ・統計・お知らせ・最近見た箇所（viewed_items）・語のカードは置かない。
 * 材料は「最後の箇所」、開いた箇所の履歴（prep_place_history）、既存の記録（アカウントの collected_items）、端末の自分の訳文、アカウントの
 *   prep_places（#740：最後の箇所と、自分の訳文のある章と直した時刻。app/prep/place-sync.js）。新しい保存は作らない。
 *   続きからと履歴を消す操作は、アカウント設定（/account）にある（#770）。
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

  /* ───────── ③ 別の箇所を開く（自由入力） ───────── */
  function setupFind() {
    const form = $('dsh-find');
    const q = $('dsh-q');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const s = q.value.trim();
      const path = s && PI ? PI.toPath(s, BOOKS, CD) : null;
      if (path) { location.assign(path); return; }
      /* #773：読み取れなかったときだけ、書き方の例を添えて知らせる */
      const msg = $('dsh-msg');
      msg.textContent = s ? `「${s}」を箇所として読み取れませんでした。` : '';
      /* 例は途中で折り返さない */
      if (s) { const ex = document.createElement('span'); ex.textContent = '例：ルカ 1:1–2、ルカ1章'; msg.append(ex); }
      q.focus();
    });
    followKeyboard();
  }
  /* #840：スマホでキーボードが出ている間は、画面下の枠をキーボードのすぐ上に置く（#702 の見分け方のまま）。visualViewport が無い環境では何もしない。
     #882：iOS は開閉の途中に、画面のずらし（offsetTop）と高さの変化を別々に知らせる。途中の値で置いた枠が上のほうに一瞬見えて、入力欄が2つあるように見える。
     そこで開閉の間だけ枠を透明にし（.dsh-kb-moving。フォーカスも押せることも変わらない）、位置が落ち着いてから1か所に出す */
  const KB_QUIET = 150, KB_MAX = 700;   /* 最後の知らせから何 ms で落ち着いたとみなすか／知らせが来ないときに待つ上限 */
  function followKeyboard() {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const touch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    let open = false, quiet = 0, limit = 0;
    const place = () => {
      const gap = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      /* 画面を拡大しているとき（scale > 1）の縮みは、キーボードではない */
      open = window.innerHeight - vv.height > 80 && !(vv.scale > 1.01);
      root.classList.toggle('dsh-kb-open', open);
      if (open) root.style.setProperty('--dsh-kb', gap + 'px'); else root.style.removeProperty('--dsh-kb');
    };
    const settle = () => {
      clearTimeout(quiet); clearTimeout(limit); quiet = limit = 0;
      place();
      root.classList.remove('dsh-kb-moving');
    };
    const hide = () => {
      if (!touch || !isMobile()) return;
      root.classList.add('dsh-kb-moving');
      clearTimeout(limit); limit = setTimeout(settle, KB_MAX);
    };
    const upd = () => {
      const was = open;
      place();
      if (open !== was && !limit) hide();
      if (limit) { clearTimeout(quiet); quiet = setTimeout(settle, KB_QUIET); }
    };
    vv.addEventListener('resize', upd);
    vv.addEventListener('scroll', upd);
    /* #711 と同じ：iOS Safari では閉じたときに resize が来ないことがあるので、フォーカスの出入りの後にも測り直す */
    const later = () => [120, 350, 700].forEach((ms) => setTimeout(place, ms));
    $('dsh-q').addEventListener('focus', () => { if (!open) hide(); later(); });
    $('dsh-q').addEventListener('blur', () => { if (open) hide(); later(); });
  }
  /* ───────── スマホ幅の並び（#840） ─────────
     箇所の入力は1つだけ。スマホ幅では画面下の枠へ、PC 幅では元の節へ移す。学生の申告の1行（isStudent）もスマホ幅では入力の下へ */
  const isMobile = () => !!(MOBILE_Q && MOBILE_Q.matches);
  let isStudent = false;
  let dockWatch = null;
  function placeParts() {
    const mob = isMobile();
    const form = $('dsh-find'), msg = $('dsh-msg'), plan = $('dsh-plan-row'), dock = $('dsh-dock-in'), sec = $('dsh-find-sec');
    if (mob && form.parentNode !== dock) dock.prepend(msg, form);   /* 知らせは入力の上（キーボードに隠れない） */
    if (!mob && form.parentNode !== sec) sec.append(form, msg);
    const home = mob && isStudent ? dock : $('dsh-main');
    if (plan.parentNode !== home) home.append(plan);
    if (!dockWatch && window.ResizeObserver) {
      dockWatch = new ResizeObserver(() => { const h = $('dsh-dock').offsetHeight; if (h) document.documentElement.style.setProperty('--dsh-dock-h', h + 'px'); });
      dockWatch.observe($('dsh-dock'));
    }
  }
  /* ───────── テーマから開く（初めての面だけ） ───────── */
  function cardPlace(x) { return placeText(x.place.book, x.place.ch, x.place.from, x.place.to) + (x.from_only ? ' から' : ''); }
  /* #768：季節のカード（show: ['MM-DD', 'MM-DD']）は、その期間だけ出す */
  function inSeason(t) {
    if (!t.show) return true;
    const d = new Date();
    const md = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return md >= t.show[0] && md <= t.show[1];
  }
  function renderCards() {
    $('dsh-themes').innerHTML = PICKS.themes.filter(inSeason).map((t) => `<li><a class="dsh-card app-card" href="${esc(CD.placePath(t.place))}">`
      + `<span class="dsh-card-k">${esc(t.kind || '')}</span><span class="dsh-card-n">${esc(t.name)}</span>`
      + `<span class="dsh-card-p">${esc(cardPlace(t))}</span><span class="dsh-card-l">${esc(t.line)}</span></a></li>`).join('');
  }

  /* ───────── ①② 続きから・以前のワークスペース ───────── */
  const KIND_LABEL = { word_card: '語カード', memo: 'メモ', passage: '記録した節', parallel: '並行箇所', xref: '相互参照', search: '検索から', pastel: 'PasteL の引用', lookup: '『調べる』から' };   /* #692：ハイライトから記録した節も記録として数える（ハイライト自体は数えない）。#709：記録タブに出る記録は kind で除外せず全部数える。translation は件数でなく「自分の訳文」として別に出す */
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
      const verses = [];
      for (const e of v.entries) {
        if (!e || !e.verses || typeof e.verses !== 'object') continue;
        for (const [n, t] of Object.entries(e.verses)) if (typeof t === 'string' && t !== '') verses.push(Number(n));
      }
      if (verses.length) out.push({ book: m[1], ch: Number(m[2]), verses });
    }
    return out;
  }
  /* 箇所の範囲（parsePlacePath の形。章またぎ・章全体を含む）に、章 ch の a〜b 節が重なるか */
  function inPlace(p, book, ch, a, b) {
    if (!p || p.book !== book) return false;
    const key = (c, v) => Number(c) * 10000 + Math.min(Number(v), 9999);
    const start = key(p.ch, p.from);
    const end = p.ch2 != null ? key(p.ch2, p.to2) : key(p.ch, p.to);
    return key(ch, a) <= end && key(ch, b) >= start;
  }
  const overlaps = (p, x) => inPlace(p, x.book, x.chapter, x.verse, x.verse_end || x.verse);
  /* その箇所で見える記録か（#953）：節が重なり、作ったときの範囲が同じか、範囲の分からない記録 */
  const itemIn = (p, x) => overlaps(p, x) && CD.inRecordPlace(x, CD.placeInChapter(p, x.chapter));
  /* 記録を見られる箇所のパス。範囲が分かればその範囲、分からなければ記録の節 */
  const recordHref = (x) => (x.place_from == null ? placeHref(x.book, x.chapter, x.verse, x.verse_end || x.verse)
    : x.place_to == null ? placeHref(x.book, x.chapter) : placeHref(x.book, x.chapter, x.place_from, x.place_to));
  const timeOf = (x) => Date.parse(x.updated_at || x.created_at || '') || 0;
  const emptyPlaces = () => ({ last: null, recent: [], cleared: 0 });
  const viewNow = () => (window.PrepPlaces ? window.PrepPlaces.view(null, A.user() && A.user().id) : emptyPlaces());
  /* 札と内訳の見出し。「調べる」で記録した分は Greekn の検索と分ける（#741） */
  const labelKey = (x) => (CD.isLookupRow(x) ? 'lookup' : x.kind);
  function tally(g, x) {
    if (x.kind === 'translation') g.tr.account = true;
    else g.n[labelKey(x)] = (g.n[labelKey(x)] || 0) + 1;
    g.last = Math.max(g.last, timeOf(x));
  }
  const blank = () => ({ n: {}, tr: { account: false, device: false, remote: false }, last: 0 });
  /* 記録・訳文のある章の行。skip（続きからと、履歴に出ている範囲）に入る分は数えない。
     places（#740）：別の端末の自分の訳文のある章と、その時刻。cleared（「消す」を押した時刻）より後に触れた箇所だけを出す。
     skip の2つ目以降（履歴の範囲）がある章は、訳文だけの行を作らない（同じ章の行が二重になるため） */
  function recentGroups(items, local, skips, places) {
    const trAt = window.PrepPlaces ? window.PrepPlaces.trTimes() : {};
    const groups = new Map();
    const get = (book, ch) => {
      const k = `${book}.${ch}`;
      let g = groups.get(k);
      if (!g) { g = Object.assign({ book, ch: Number(ch), from: Infinity, to: 0 }, blank()); groups.set(k, g); }
      return g;
    };
    const chapterIn = (p, book, ch) => p.book === book && (p.ch2 != null ? ch >= p.ch && ch <= p.ch2 : ch === p.ch);
    const listed = (book, ch) => skips.slice(1).some((p) => p && chapterIn(p, book, ch));
    /* #953：範囲の分かる記録は、章ではなくその範囲の行にする（章の行から開くと、その記録が見えないため） */
    const placed = new Set();
    for (const x of items) {
      if (!x || !bookOf(x.book) || skips.some((p) => itemIn(p, x))) continue;
      if (x.place_from != null) {
        const href = recordHref(x);
        let g = groups.get(href);
        if (!g) {
          const place = CD.parsePlacePath(href, BOOKS);
          if (!place) continue;
          g = Object.assign({ book: x.book, ch: Number(x.chapter), href, text: refText(place), place }, blank());
          markTr(g, place, local, places);
          groups.set(href, g);
          placed.add(`${x.book}.${x.chapter}`);
        }
        tally(g, x);
        continue;
      }
      const g = get(x.book, x.chapter);
      g.from = Math.min(g.from, Number(x.verse));
      g.to = Math.max(g.to, Number(x.verse_end || x.verse));
      tally(g, x);
    }
    for (const x of local) {
      if (!groups.has(`${x.book}.${x.ch}`) && (listed(x.book, x.ch) || placed.has(`${x.book}.${x.ch}`))) continue;
      if (!x.verses.some((v) => !skips.some((p) => inPlace(p, x.book, x.ch, v, v)))) continue;
      const g = get(x.book, x.ch);
      g.tr.device = true;
      g.last = Math.max(g.last, Number(trAt[`${x.book}.${x.ch}`]) || 0);
    }
    for (const r of places.recent) {
      const p = CD.parsePlacePath(r.path, BOOKS);
      if (!p || !bookOf(p.book)) continue;
      if (skips.some((s) => s && chapterIn(s, p.book, p.ch)) || placed.has(`${p.book}.${p.ch}`)) continue;
      const g = get(p.book, p.ch);
      if (!g.tr.device) g.tr.remote = true;
      g.last = Math.max(g.last, r.at);
    }
    const out = [...groups.values()].filter((g) => !places.cleared || g.last > places.cleared).sort(byRecent);
    for (const g of out) {
      if (g.href) continue;
      const all = g.from === Infinity;
      g.href = placeHref(g.book, g.ch, all ? null : g.from, g.to);
      g.text = all ? placeText(g.book, g.ch) : placeText(g.book, g.ch, g.from, g.to);
    }
    return out;
  }
  const bookOrder = (b) => BOOKS.findIndex((x) => x.key === b);
  const byRecent = (a, b) => (b.last - a.last) || (bookOrder(a.book) - bookOrder(b.book)) || (a.ch - b.ch);
  /* 範囲の中の自分の訳文：この端末にあるか、無ければ別の端末にあるか */
  function markTr(g, place, local, places) {
    g.tr.device = local.some((x) => x.verses.some((v) => inPlace(place, x.book, x.ch, v, v)));
    if (!g.tr.device) g.tr.remote = places.recent.some((r) => { const p = CD.parsePlacePath(r.path, BOOKS); return !!p && inPlace(place, p.book, p.ch, p.from, p.to); });
  }
  /* 開いた箇所の履歴の行（#950）。記録の数と最後に触れた時刻は、その範囲に入る記録から。skip（続きから）と同じ箇所は出さない */
  const histStore = window.PrepPlaces ? window.PrepPlaces.history : null;
  /* #958：ワークスペース（説教準備1件）の行。記録の数は、番号がこのワークスペースのものと、番号の分からない記録（以前の記録・ワークスペースの外で作った記録）のうち中の箇所の範囲に入るもの。
     行き先は最後に開いた箇所。番号（?ws=）を付けて、同じ箇所を持つ別のワークスペースと取り違えないようにする */
  const WS = window.PrepWorkspaces || null;
  const wsOn = () => !!WS && WS.ready(A);
  const wsHref = (path, id) => (id ? path.replace(/(#|$)/, `?ws=${id}$1`) : path);
  function workGroups(items, local, places) {
    const all = new Set(WS.all(A).map((w) => w.id));
    const out = [];
    for (const w of WS.view(A)) {
      const ps = w.places.map((x) => ({ path: x.path, p: CD.parsePlacePath(x.path, BOOKS) })).filter((x) => x.p && bookOf(x.p.book));
      if (!ps.length) continue;
      const cur = ps.find((x) => x.path === w.last) || ps[0];
      const g = Object.assign({ id: w.id, book: cur.p.book, ch: cur.p.ch, href: wsHref(cur.path, w.id), text: WS.label(ps.map((x) => refText(x.p)), 3), places: ps.map((x) => x.p), pinned: w.pinned, hidden: w.hidden }, blank());
      for (const x of items) if (x && bookOf(x.book) && (all.has(x.workspace_id) ? x.workspace_id === w.id : g.places.some((p) => itemIn(p, x)))) tally(g, x);
      for (const p of g.places) { const t = blank(); markTr(t, p, local, places); g.tr.device = g.tr.device || t.tr.device; g.tr.remote = g.tr.remote || t.tr.remote; }
      if (g.tr.device) g.tr.remote = false;
      g.last = Math.max(g.last, w.opened);
      out.push(g);
    }
    return out;
  }
  function historyGroups(items, local, places, skip) {
    const rows = histStore ? histStore.view(A) : null;
    if (!rows) return [];
    const same = skip ? refText(skip) : '';
    const out = [];
    for (const r of rows) {
      const p = CD.parsePlacePath(r.path, BOOKS);
      if (!p || !bookOf(p.book) || refText(p) === same) continue;
      const g = Object.assign({ book: p.book, ch: p.ch, href: r.path, text: refText(p), place: p, pinned: r.pinned }, blank());
      for (const x of items) if (x && itemIn(p, x)) tally(g, x);
      markTr(g, p, local, places);
      g.last = Math.max(g.last, r.opened);
      out.push(g);
    }
    return out;
  }
  function md(ms) { const d = new Date(ms); return `${d.getMonth() + 1}月${d.getDate()}日`; }
  const countsOf = (g) => Object.keys(KIND_LABEL).filter((k) => g.n[k]).map((k) => `${KIND_LABEL[k]} ${g.n[k]}`).join('・');
  const trWhere = (tr) => (tr.account && tr.device ? 'アカウントとこの端末' : tr.account ? 'アカウント' : tr.device ? 'この端末' : tr.remote ? '別の端末' : '');
  /* 検索の結果の行は2行（#699）：箇所名／灰色の要約 */
  function rowHtml(href, text, meta) {
    return `<li><a class="dsh-item" href="${esc(href)}"><span class="dsh-item-p"><span class="dsh-item-t">${esc(text)}</span></span>`
      + (meta ? `<span class="dsh-item-m">${esc(meta)}</span>` : '') + '</a></li>';
  }
  /* #776：記録の一覧（その箇所の記録の面）は独立した項目にせず、続きからのカードから開く。スマホ幅だけに出す（css の .dsh-rec-l） */
  const recLink = (g, state) => (state !== 'failed' && countsOf(g) ? `<a class="dsh-rec-l app-btn app-btn--sm" href="${esc(g.href + '#m=collected')}" aria-label="${esc(g.text)}の記録を開く">記録を開く</a>` : '');
  /* ②の行。行全体で箇所へ。要約は1行：記録（PC 幅は種類ごとの内訳）・自分の訳文の置き場所（PC 幅で、あるときだけ）・最後に触れた日（年が違うときは年も付ける）。
     右端は「…」（#965）。非表示の行は、代わりに「復元する」を添える */
  const keyOf = (g) => g.id || g.href;
  function workRow(g, state, hidden) {
    const mob = isMobile();
    const d = g.last ? new Date(g.last) : null;
    const day = d ? (d.getFullYear() === new Date().getFullYear() ? md(g.last) : ymd(g.last)) : '';
    const counts = countsOf(g);
    const where = mob ? '' : trWhere(g.tr);
    const meta = [state === 'failed' ? '' : (!counts ? '記録なし' : mob ? '記録あり' : `記録：${counts}`),
      where ? `手元の訳：あり（${where}）` : '',
      day ? `最後に触れた日：${day}` : ''].filter(Boolean).join('・');
    const link = `<a class="dsh-item" href="${esc(g.href)}"><span class="dsh-item-p"><span class="dsh-item-t">${esc(g.text)}</span></span>`
      + (meta ? `<span class="dsh-item-m">${esc(meta)}</span>` : '') + '</a>';
    const l = esc(g.text), key = esc(keyOf(g));
    if (hidden) return `<li class="dsh-row is-hidden">${link}<button type="button" class="dsh-restore app-btn app-btn--sm" data-key="${key}" data-id="${esc(g.id)}" aria-label="${l}を復元する">復元する</button></li>`;
    /* 保存先が無い行（ワークスペースの表が無い・読めないときの、記録だけの行）には操作を出さない */
    if (g.pinned === undefined && !wsOn()) return `<li class="dsh-row">${link}</li>`;
    const ico = window.PrepIcons ? window.PrepIcons.svg('more', { size: 20 }) : '…';
    return `<li class="dsh-row has-more">${link}<button type="button" class="dsh-more" data-key="${key}" aria-expanded="false" aria-label="${l}の操作">${ico}</button></li>`;
  }
  const rowList = (rows, state, hidden) => `<ul class="dsh-list">${rows.map((g) => workRow(g, state, hidden)).join('')}</ul>`;
  /* 画面に出ている行（押されたときに、行の中身を引く）と、続きから */
  let shown = new Map(), contNow = null, menuKey = null;
  /* 棚の下の短い注記：別の端末の訳文があるときだけ、置き場所と保存先の設定への入口を添える（#770：常時の注記2文は本人の判断で削除） */
  function shelfNotes(all) {
    if (!all.length) return '';
    let h = '';
    if (all.some((g) => g.tr.remote && !g.tr.device && !g.tr.account)) {
      h += '<p class="dsh-note">「別の端末」の訳文は、本文を貼り付けた端末だけにあります。その端末で開くか、この端末でもう一度貼ってください。'
        + '「保存先」の設定で同期するのは画面の構成で、訳文の本文は移りません。 <a class="dsh-chip app-btn app-btn--sm" data-open-target href="/account?return=%2Fprep%2Fhome#fishgate">保存先の設定を開く</a></p>';
    }
    return h;
  }
  /* ①のカード。state：'loading'（記録を確かめている）／'failed'／'ready' */
  function contHtml(c, state) {
    const lines = [];
    if (state === 'loading') lines.push('記録を確かめています…', '　', '　');
    else {
      lines.push(state === 'failed' ? '記録を読み込めませんでした。接続を確かめて、開き直してください。' : (countsOf(c) ? `記録：${countsOf(c)}` : '記録：まだありません'));
      const where = trWhere(c.tr);
      if (where) lines.push(`手元の訳：あり（${where}）`);
      else if (state === 'ready') lines.push('手元の訳：まだありません');
    }
    if (c.last) lines.push(`最後に触れた日：${md(c.last)}`);
    return `<a class="dsh-cont app-card app-card--lead" id="dsh-cont" href="${esc(c.href)}"><span class="dsh-cont-k">続きから</span><span class="dsh-cont-p">${esc(c.text)}</span>`
      + lines.map((t, i) => `<span class="dsh-cont-m${state === 'loading' && t !== lines[lines.length - 1] ? (i ? ' dsh-hold' : ' dsh-wait') : ''}">${esc(t)}</span>`).join('') + '<span class="dsh-cont-go app-btn app-btn--primary">ワークスペースを開く</span></a>' + recLink(c, state);
  }
  /* items：アカウントの記録。undefined＝読み込み中、null＝読めなかった。*/
  function renderHome(items, local, places) {
    const mob = isMobile();
    const state = items === undefined ? 'loading' : items === null ? 'failed' : 'ready';
    const list = items || [];
    const lp = places.last ? places.last.path : null;
    const place = lp ? CD.parsePlacePath(lp, BOOKS) : null;
    let cont = null;
    let groups = [];
    let hidden = [];
    const works = state !== 'loading' && wsOn() ? workGroups(list, local, places) : null;
    if (works && works.length) {
      /* 続きから＝最後に開いたワークスペース。残りは以前のワークスペース（非表示のものは下の畳んだ一覧へ。箇所は非表示でもそのワークスペースのもの）。どのワークスペースにも入らない記録・訳文は、これまでどおりその下に箇所の行で出す */
      cont = works[0];
      const ids = new Set(works.map((g) => g.id)), rest = list.filter((x) => !(x && ids.has(x.workspace_id)));
      hidden = works.slice(1).filter((g) => g.hidden > 0).sort(byRecent);
      groups = works.slice(1).filter((g) => !(g.hidden > 0)).concat(recentGroups(rest, local, [null].concat(works.flatMap((g) => g.places)), places)).sort(byRecent);
    } else if (place) {
      cont = Object.assign({ href: lp, text: refText(place) }, blank());
      for (const x of list) if (x && itemIn(place, x)) tally(cont, x);
      markTr(cont, place, local, places);
      cont.last = Math.max(cont.last, places.last.at);
    } else if (state !== 'loading') {
      cont = recentGroups(list, local, [null], places)[0] || null;
    }
    if (state !== 'loading' && !(works && works.length)) {
      const contPlace = place || (cont ? CD.parsePlacePath(cont.href, BOOKS) : null);
      const hist = historyGroups(list, local, places, contPlace);
      groups = hist.concat(recentGroups(list, local, [contPlace].concat(hist.map((g) => g.place)), places)).sort(byRecent);
    }

    const contSec = $('dsh-cont-sec');
    contSec.innerHTML = cont ? contHtml(cont, state) : '';
    contSec.hidden = !cont;

    const recentSec = $('dsh-recent-sec');
    const failed = state === 'failed';
    const histFailed = state !== 'loading' && ((!!histStore && histStore.state(A) === 'error') || (!!WS && WS.state(A) === 'error'));
    /* ピン留めした行を上にまとめる */
    const pins = groups.filter((g) => g.pinned > 0);
    const rest = groups.filter((g) => !pins.includes(g));
    const box = $('dsh-recent');
    const f = box.contains(document.activeElement) ? document.activeElement.closest('.dsh-row') : null;
    const had = f && f.querySelector('[data-key]');
    const focus = had ? { key: had.dataset.key, menu: !!document.activeElement.closest('.dsh-rowmenu') } : null;
    const open = !!box.querySelector('.dsh-hidden[open]');
    contNow = cont;
    shown = new Map(groups.concat(hidden).map((g) => [keyOf(g), g]));
    box.innerHTML = (pins.length ? `<div class="dsh-pins"><h3>ピン留め済み</h3>${rowList(pins, state)}</div>` : '')
      + (rest.length ? (pins.length ? `<h3>${works ? '最近のワークスペース' : '最近開いた箇所'}</h3>` : '') + rowList(rest, state) : '')
      + (failed && !cont ? failP : '') + (histFailed ? emptyP(WS && WS.state(A) === 'error' ? '以前のワークスペースを読み込めませんでした。' : '開いた箇所の履歴を読み込めませんでした。') : '')
      + (hidden.length ? `<details class="dsh-hidden"${open ? ' open' : ''}><summary>非表示のワークスペース</summary>${rowList(hidden, state, true)}</details>` : '');
    /* 開いていたメニューと、行のボタンにあったフォーカスは、描き直しの後も保つ */
    if (menuKey) { const b = rowButton(menuKey); if (b) openMenu(b); else menuKey = null; }
    if (focus) {
      const b = rowButton(focus.key);
      if (b) (focus.menu && b.parentNode.querySelector('.dsh-rowmenu button') || b).focus({ preventScroll: true });
    }
    $('dsh-shelf-notes').innerHTML = state === 'loading' ? '' : shelfNotes((cont ? [cont] : []).concat(mob ? [] : groups));   /* スマホ幅の行には訳文の置き場所を書かないので、注記は続きからの分だけ */
    recentSec.hidden = !groups.length && !hidden.length && !(failed && !cont) && !histFailed;

    const first = !cont && !groups.length && state === 'ready';
    renderPast(state === 'ready' && recordsOf(list).length ? list : null);   /* #770：記録が無ければ出さない */
    $('dsh-hero').hidden = !first;
    $('dsh-find-h').hidden = first;
    $('dsh-find-sec').toggleAttribute('data-first', first);
    $('dsh-find-sec').hidden = mob && !first;   /* #840：スマホ幅の入力は画面下の枠にある。ここに残るのは初めての面の見出しだけ */
    $('dsh-find-sec').setAttribute('aria-labelledby', first ? 'dsh-hero-h' : 'dsh-find-h');
    $('dsh-find-go').classList.toggle('sub', !first);
    $('dsh-find-go').classList.toggle('app-btn--primary', first);
    $('dsh-theme-sec').hidden = !first;
  }

  /* ───────── ④ 過去の記録を探す ───────── */
  /* 照合用：全角半角・大文字小文字をそろえ、ギリシャ語のアクセント類を外す（日本語の濁点は U+3099 なので残る） */
  const fold = (s) => String(s || '').normalize('NFKC').normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase();
  const citationText = (c) => String(c || '').replace(/^([1-3]?[A-Z]{2,3}) /, (_, k) => `${bookName(k)} `);
  const PAST_MAX = 20;
  const PAST = { lookups: null, run: null };
  /* 記録の数え方：ハイライトは数えない（別の表）。自分の訳文は件数に入れない（#709） */
  const recordsOf = (items) => items.filter((x) => x && bookOf(x.book) && KIND_LABEL[x.kind]).sort((a, b) => timeOf(b) - timeOf(a));
  /* 状態の1行（#768）。items：null＝出さない（読み込み中・失敗・初めての面） */
  function renderState(recs) {
    const parts = [`記録 ${recs.length >= 1000 ? '1000件以上' : recs.length + '件'}`];
    if (PAST.lookups != null) parts.push(`保存した探し方 ${PAST.lookups}件`);
    $('dsh-state').innerHTML = `<span>${esc(parts.join('・'))}</span>`;   /* #801：書き出し・削除の入口は右上のメニューの「記録の書き出し・削除」だけ */
  }
  let pastItems = null;
  function renderPast(items) {
    const sec = $('dsh-past-sec');
    sec.hidden = !items;
    if (!items) return;
    const recs = recordsOf(items);
    renderState(recs);
    if (items !== pastItems) { pastItems = items; setupPast(recs); }
  }
  function setupPast(recs) {
    const input = $('dsh-past-q');
    const rows = recs.map((x) => {
      const a = Number(x.verse), b = Number(x.verse_end || x.verse);
      const text = placeText(x.book, x.chapter, a, b);
      const detail = [x.lemma, x.kind === 'parallel' || x.kind === 'xref' || x.kind === 'search' ? citationText(x.citation) : '', x.body].filter(Boolean).join(' ');
      const hay = fold([text, text.replace(/\s+/g, ''), bookOf(x.book).name, `${x.chapter}章`, KIND_LABEL[labelKey(x)], detail, x.strong].join(' '));
      return { x, a, b, text, detail: detail.replace(/\s+/g, ' '), hay };
    });
    const run = () => {
      const q = input.value.trim();
      const el = $('dsh-past');
      if (!q) { el.innerHTML = ''; return; }
      const terms = fold(q).split(/\s+/);
      const asPlace = PI ? PI.parse(q, BOOKS, CD) : null;   /* 「ルカ1章」「ロマ 3:23」のように箇所として読める入力は、重なる記録も拾う */
      const hit = rows.filter((r) => (asPlace ? overlaps(asPlace, r.x) : false) || terms.every((t) => r.hay.includes(t)));
      el.innerHTML = hit.length
        ? `<ul class="dsh-list">${hit.slice(0, PAST_MAX).map((r) => rowHtml(wsHref(recordHref(r.x), wsOn() && WS.get(A, r.x.workspace_id) ? r.x.workspace_id : '') + '#m=collected', r.text,
          [KIND_LABEL[labelKey(r.x)], r.detail, timeOf(r.x) ? md(timeOf(r.x)) : ''].filter(Boolean).join('・'))).join('')}</ul>`
          + (hit.length > PAST_MAX ? emptyP(`ほかに ${hit.length - PAST_MAX} 件あります。言葉を足すと絞れます。`) : '')
        : emptyP('記録の中には見つかりませんでした。記録のない箇所（手元の訳だけの箇所など）は、ここには出ません。');
    };
    if (PAST.run) input.removeEventListener('input', PAST.run);
    PAST.run = run;
    input.addEventListener('input', run);
    run();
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
    /* #738：最下部の1行だけ。詳しい説明・申し込み・学生の申告はアカウント設定にある。
       アカウント設定への入口は右上のアイコンのメニューにあるので、ここのリンクは使えない状態のときだけ出す（#647） */
    const usable = acc.reason === 'monitor' || acc.reason === 'student' || acc.reason === 'subscription' || acc.reason === 'trial';
    const unknown = acc.reason === 'unknown' || acc.reason === 'offline';
    const until = acc.until ? `（${ymd(acc.until)}まで）` : '';
    if (acc.reason === 'trial') el.textContent = `無料トライアル中です${until}`;
    else if (acc.reason === 'monitor') el.textContent = `モニターとして無料で使えます${until}`;
    else if (acc.reason === 'student') el.textContent = `学生の申告で無料です${until}`;
    else if (acc.reason === 'subscription') {
      const p = A.billing.PLANS[sub && sub.plan];
      const name = p ? p.label + 'プラン' : 'ご利用プラン';
      const end = sub && sub.current_period_end ? ymd(sub.current_period_end) : '';
      el.textContent = sub && sub.cancel_at_period_end
        ? `${name}は解約の手続き済みです（${end ? end + 'まで' : '期間の終わりまで'}使えます）`
        : `${name}をご利用中です${end ? `（次の更新：${end}）` : ''}`;
    } else if (unknown) el.textContent = 'ご利用プランの状態を確かめられませんでした';
    else if (sub && sub.status) el.textContent = 'ご利用プランは終了しています';
    else el.textContent = acc.reason === 'none' && acc.trial === 'available' ? '2週間無料で試せます' : 'ご利用プランの申し込みがありません';
    $('dsh-plan-go').hidden = usable || unknown;
    isStudent = acc.reason === 'student';
    placeParts();
  }

  /* ───────── アカウントのアイコンのメニュー（#647。作業台と同じ形） ───────── */
  function setupAccountMenu() {
    const box = $('dsh-acct');
    const btn = $('dsh-menu-b');
    const menu = $('dsh-menu');
    if (!box || !btn || !menu) return;
    box.hidden = false;
    const u = A.user();
    $('dsh-mail').textContent = (u && u.email) || '';
    if (box.dataset.ready) return;
    box.dataset.ready = '1';
    const close = (focus) => { if (menu.hidden) return; menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (focus) btn.focus(); };
    btn.addEventListener('click', () => { menu.hidden = !menu.hidden; btn.setAttribute('aria-expanded', String(!menu.hidden)); });
    document.addEventListener('click', (e) => { if (!box.contains(e.target)) close(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(true); });
  }

  /* ───────── 行の「…」メニューと復元（#965）─────────
     ピン留めは PC の左の面（#930・#958）と同じ保存。非表示はワークスペースの hidden_at。端末には残さない */
  const rowButton = (key) => [...$('dsh-recent').querySelectorAll('.dsh-row [data-key]')].find((x) => x.dataset.key === key) || null;
  function closeMenu(focus) {
    const menu = $('dsh-recent').querySelector('.dsh-rowmenu');
    menuKey = null;
    if (!menu) return;
    const btn = menu.parentNode.querySelector('.dsh-more');
    menu.remove();
    btn.setAttribute('aria-expanded', 'false');
    if (focus) btn.focus({ preventScroll: true });
  }
  function openMenu(btn) {
    closeMenu();
    const g = shown.get(btn.dataset.key);
    if (!g) return;
    menuKey = btn.dataset.key;
    const menu = document.createElement('div');
    menu.className = 'dsh-rowmenu app-menu';
    menu.innerHTML = `<button type="button" class="app-menu-item" data-act="pin">${g.pinned > 0 ? 'ピン留めを外す' : 'ピン留めする'}</button>`
      + '<button type="button" class="app-menu-item" data-act="hide">非表示にする</button>';
    btn.after(menu);
    btn.setAttribute('aria-expanded', 'true');
    /* 下に入りきらない（画面の下の箇所の入力に隠れる）ときは、上に開く */
    const bar = isMobile() ? $('dsh-dock') : $('dsh-find-sec');
    const top = bar && bar.getBoundingClientRect().height ? bar.getBoundingClientRect().top : window.innerHeight;
    const r = menu.getBoundingClientRect();
    if (r.bottom > Math.min(top, window.innerHeight) && btn.getBoundingClientRect().top - r.height > 0) menu.classList.add('up');
  }
  function say(text) {
    const el = $('dsh-row-msg');
    el.textContent = text;
    if (text) el.scrollIntoView({ block: 'nearest' });
  }
  /* 記録・訳文だけの行には、まずその箇所のワークスペースを作る。ワークスペースがまだ1つも無ければ、続きからの分を先に作る（続きからを入れ替えない） */
  function workspaceOf(g) {
    if (g.id) return g.id;
    if (contNow && !contNow.id && !(WS.view(A) || []).length) WS.create(A, contNow.href, contNow.last || Date.now());
    return WS.make(A, g.href, g.last);
  }
  const focusRow = (id, href) => { const b = rowButton(id) || rowButton(href); if (b) b.focus({ preventScroll: true }); };
  function pinRow(g) {
    const on = !(g.pinned > 0), failed = () => say('ピン留めを保存できませんでした。接続を確かめて、もう一度お試しください。');
    if (!g.id && g.pinned !== undefined) { histStore.pin(A, g.href, on).catch(failed); focusRow(g.href); return; }
    const id = workspaceOf(g);
    WS.pin(A, id, on).catch(failed);
    focusRow(id);
  }
  function hideRow(g) {
    if (!WS || !WS.hiddenReady(A)) { say('非表示は保存できません。'); focusRow(keyOf(g)); return; }
    WS.hide(A, workspaceOf(g), true).catch(() => say('非表示を保存できませんでした。接続を確かめて、もう一度お試しください。'));
    const sum = $('dsh-recent').querySelector('.dsh-hidden summary');
    if (sum) sum.focus({ preventScroll: true });
  }
  function setupRows() {
    const box = $('dsh-recent');
    if (box.dataset.ready) return;
    box.dataset.ready = '1';
    box.addEventListener('click', (e) => {
      const more = e.target.closest('.dsh-more'), item = e.target.closest('.dsh-rowmenu [data-act]'), back = e.target.closest('.dsh-restore');
      if (more) {
        say('');
        if (more.getAttribute('aria-expanded') === 'true') closeMenu(); else openMenu(more);
      } else if (item) {
        const g = shown.get(menuKey);
        closeMenu(true);
        if (!g) return;
        say('');
        if (item.dataset.act === 'pin') pinRow(g); else hideRow(g);
      } else if (back) {
        say('');
        const id = back.dataset.id;
        WS.hide(A, id, false).catch(() => say('復元を保存できませんでした。接続を確かめて、もう一度お試しください。'));
        focusRow(id);
      }
    });
    /* 外側を押す・Esc で閉じる（click でなく pointerdown：iOS は押せない場所の click を document に届けない） */
    document.addEventListener('pointerdown', (e) => { if (menuKey && !e.target.closest('.dsh-rowmenu, .dsh-more')) closeMenu(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menuKey) closeMenu(true); });
  }

  /* ───────── アイコンとアバター（#719：アイコンの全面統一・右上は円形のアバター。#951：アバターは PC 幅にも） ─────────
   * 右上のアカウントのボタンは、画像か頭文字が出せれば PC・スマホともアバター（app/prep/prep-icons.js）。出せないときは、
   * PC 幅は HTML に書いた人の形、スマホ幅は共通の人の形。入力欄の本のアイコン（#768：記録の検索と取り違えないよう、虫眼鏡でなく本）は
   * スマホ幅だけ共通のアイコンに替え、PC 幅では HTML に書いたもの（従来の形）に戻す。 */
  const MOBILE_Q = window.matchMedia ? window.matchMedia('(max-width: 760px)') : null;
  const pcIcons = {};
  function applyIcons() {
    const PI = window.PrepIcons;
    const btn = $('dsh-menu-b');
    const find = $('dsh-find');
    if (!PI || !btn || !find) return;
    if (pcIcons.btn == null) { pcIcons.btn = btn.innerHTML; pcIcons.find = (find.querySelector('.dsh-find-ico') || {}).outerHTML || ''; }
    const mob = !!(MOBILE_Q && MOBILE_Q.matches);
    const ico = find.querySelector('.dsh-find-ico');
    const u = A && A.user ? A.user() : null;
    const face = mob || PI.hasFace(u);
    const fallback = mob ? '' : pcIcons.btn;
    btn.innerHTML = face ? PI.avatar(u, fallback) : pcIcons.btn;
    btn.classList.toggle('fg-av', face);
    if (face) PI.bindAvatar(btn, u, fallback);
    if (mob) {
      if (ico && !ico.classList.contains('fg-ico')) { const t = document.createElement('span'); t.innerHTML = PI.svg('read', { size: 20, cls: 'dsh-find-ico' }); ico.replaceWith(t.firstChild); }
    } else if (ico && ico.classList.contains('fg-ico') && pcIcons.find) {
      const t = document.createElement('span'); t.innerHTML = pcIcons.find; ico.replaceWith(t.firstChild);
    }
  }
  let redraw = null;   /* 幅の境をまたいだときの描き直し（#840） */
  if (MOBILE_Q) {
    const onQ = () => { if ($('dsh-in').hidden) return; applyIcons(); placeParts(); if (redraw) redraw(); };
    if (MOBILE_Q.addEventListener) MOBILE_Q.addEventListener('change', onQ); else if (MOBILE_Q.addListener) MOBILE_Q.addListener(onQ);
  }

  /* ───────── 起動 ───────── */
  /* notice：{ text, err }＝知らせ（無活動30日・リンクの期限切れなど）。canLogin が false のときは、方法選びを出さない（ログインの機能が動かない） */
  let methodsOn = false;
  function showGate(notice, canLogin) {
    $('dsh-loading').hidden = true;
    $('dsh-in').hidden = true;
    $('dsh-gate').hidden = false;
    if ($('dsh-acct')) $('dsh-acct').hidden = true;
    const m = $('dsh-gate-msg');
    m.textContent = notice ? notice.text : '';
    m.classList.toggle('err', !!(notice && notice.err));
    m.hidden = !notice;
    $('dsh-login').hidden = canLogin === false;
    /* #878：ここで直接ログインする（/account を経由しない）。戻り先はこの画面 */
    if (canLogin !== false && !methodsOn) { methodsOn = true; window.LoginMethods.mount($('dsh-login'), { returnTo: '/prep/home', prefix: 'dsh' }); }
    document.title = 'FishGate：ログイン';
  }
  /* #958：ワークスペースの表が無い（SQL の実行前）ときだけ、開いた箇所の履歴を読む */
  async function loadWorks() {
    if (WS) await WS.load(A);
    if (histStore && (!WS || WS.state(A) === 'none')) await histStore.load(A);
  }
  async function showDashboard() {
    $('dsh-loading').hidden = true;
    $('dsh-gate').hidden = true;
    $('dsh-in').hidden = false;
    document.title = 'FishGate：ホーム';
    placeParts();
    setupFind();
    setupAccountMenu();
    setupRows();
    applyIcons();
    renderCards();
    const local = localTranslations();
    let items;
    let places = viewNow();
    const draw = () => renderHome(items, local, places);
    redraw = draw;
    if (histStore) histStore.onChange(() => { if (items !== undefined) draw(); });   /* 履歴のピン留めの付け外し */
    if (WS) WS.onChange(() => { if (items !== undefined) draw(); });
    draw();   /* 端末の最後の箇所は、記録を待たずに先に出す */
    const loadPlaces = window.PrepPlaces ? window.PrepPlaces.load(A).then((v) => { places = v; }) : Promise.resolve();
    await Promise.all([
      /* 記録と保存した箇所の両方がそろってから並べる（順番が後で入れ替わらないように） */
      Promise.all([A.collected.listAll().then((r) => (Array.isArray(r) ? r : []), () => null), loadPlaces, loadWorks()]).then(([list]) => { items = list; draw(); }),
      /* 保存した探し方の件数。表が無い・読めないときは、状態の1行に出さない */
      (A.savedLookups ? A.savedLookups.list() : Promise.resolve(null)).then((r) => { PAST.lookups = Array.isArray(r) ? r.length : null; if (!$('dsh-past-sec').hidden) renderState(recordsOf(items || [])); }, () => {}),
      renderPlan(),
    ]);
  }
  /* #770：消す操作はアカウント設定にあるので、「戻る」で画面がそのまま復元されたときは読み直す */
  window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
  if (!A || !CD) { showGate({ err: true, text: 'ログインの機能を読み込めませんでした。時間をおいて開き直してください。' }, false); return; }
  A.init().then((st) => {
    if (st && st.user) showDashboard(); else showGate(window.LoginMethods.notice());
    /* 開いている間にログアウトしたら案内に切り替え、案内の間にログインしたら開き直す */
    A.onChange((s) => {
      if (!s || !s.ready) return;
      if (!s.user && $('dsh-gate').hidden) showGate(null);
      else if (s.user && !$('dsh-gate').hidden) location.reload();
    });
  }, () => showGate({ err: true, text: 'ログインの状態を確かめられませんでした。時間をおいて開き直してください。' }));
})();
