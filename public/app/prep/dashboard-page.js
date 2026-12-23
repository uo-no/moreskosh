/*
 * dashboard-page.js — FishGate のホーム（/prep/dashboard、キュー #643。#671 で作り直し、#738 で「続きから」を主役に組み替え）
 *
 * ホームはワークスペースの外。どの箇所のワークスペースを開くかを選ぶ入口だけで、本文を読んだり調べたりはしない。上から：
 *   ① 続きから：最後の箇所（この端末の prep_last_place_v1 と、アカウントの prep_places の新しい方。#740）。箇所名・記録の内訳（種類ごと。ハイライトは数えない）・
 *      自分の訳文の有無と置き場所（アカウント／この端末）・最後に触れた日。カード全体でそのワークスペースを開く。
 *      最後の箇所が無く記録はあるとき（別の端末で備えた等）は、最近の備えの先頭をここに大きく出す。
 *   ② 別の箇所を開く：箇所専用の自由入力（表記解析は app/prep/place-input.js）。読めなければ書名の一覧（書と章の選択）へ落とす。語の検索とは混ぜない。
 *   ③ 最近の備え（備えの棚、#768）：記録・自分の訳文のある箇所を最近触った順に最大5件の、押せるカード。続きからの範囲の記録は重ねない。無ければ枠ごと出さない。
 *   ④ 状態の1行（記録・保存した探し方の件数）と、過去の記録を探す：箇所と記録の中身で探し、その箇所の記録の面を開く（#m=collected）。
 *      記録が1件も無ければ、理由の分かる空の表示を出す（初めての面では出さない）。
 *   ⑤ ご利用の状態：最下部に小さく1行。判定は Account.prepAccess() の1か所のまま。
 *   初めての面（続きも記録も無い）だけ、②を主役にし（見出し「今日は、どこを開きますか。」）、下に「テーマから開く」を置く。
 *   おすすめ・統計・お知らせ・最近見た箇所（viewed_items）・語のカードは置かない。
 * 材料は「最後の箇所」、既存の記録（アカウントの collected_items）、端末の自分の訳文、アカウントの prep_places（#740：最後の箇所と、
 *   自分の訳文のある章と直した時刻。app/prep/place-sync.js）。順序は記録と訳文の更新時刻で決まるので、端末をまたいでそろう。
 *   続きからと最近の備えは「消す」で消せる（記録と訳文は消さない）。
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

  /* ───────── ② 別の箇所を開く（自由入力）と、読めないときの書・章の選択 ───────── */
  function setupFind() {
    const form = $('dsh-find');
    const q = $('dsh-q');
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
  /* #702：スマホでキーボードが出ている間は、下部ナビを表示だけ隠す。visualViewport が無い環境では何もしない */
  function followKeyboard() {
    const vv = window.visualViewport;
    if (!vv) return;
    const upd = () => document.documentElement.classList.toggle('dsh-kb-open', window.innerHeight - vv.height - vv.offsetTop > 80);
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
    $('dsh-pick-x').addEventListener('click', () => { hidePick(); $('dsh-q').focus(); });
    $('dsh-pick-open').addEventListener('click', () => { if ($('dsh-pick').hidden) showPick($('dsh-q').value.trim(), true); else hidePick(); });
  }
  function hidePick() { $('dsh-pick').hidden = true; $('dsh-pick-open').setAttribute('aria-expanded', 'false'); }
  /* chosen＝「書・章から選ぶ」で開いた（読み取れなかったわけではないので、その文は出さない） */
  function showPick(s, chosen) {
    const msg = $('dsh-pick-msg');
    msg.textContent = s && !(chosen && PI && PI.toPath(s, BOOKS, CD))
      ? `「${s}」を箇所として読み取れませんでした。書と章から選べます（入力の例：ルカ 1:1–2、ローマ 8章）。`
      : '書と章から選べます（入力の例：ルカ 1:1–2、ローマ 8章）。';
    const key = s && PI ? PI.bookOnly(s, BOOKS, CD) : null;
    const sel = $('dsh-book');
    if (key && bookOf(key)) { sel.value = key; sel.dispatchEvent(new Event('change')); }
    $('dsh-pick').hidden = false;
    $('dsh-pick-open').setAttribute('aria-expanded', 'true');
    sel.focus();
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
    $('dsh-themes').innerHTML = PICKS.themes.filter(inSeason).map((t) => `<li><a class="dsh-card" href="${esc(CD.placePath(t.place))}">`
      + `<span class="dsh-card-k">${esc(t.kind || '')}</span><span class="dsh-card-n">${esc(t.name)}</span>`
      + `<span class="dsh-card-p">${esc(cardPlace(t))}</span><span class="dsh-card-l">${esc(t.line)}</span></a></li>`).join('');
  }

  /* ───────── ①③ 続きから・最近の備え ───────── */
  const RECENT_MAX = 5;
  const KIND_LABEL = { word_card: '語カード', memo: 'メモ', passage: '記録した節', parallel: '並行箇所', xref: '相互参照', search: '検索から', lookup: '『調べる』から' };   /* #692：ハイライトから記録した節も記録として数える（ハイライト自体は数えない）。#709：記録タブに出る記録は kind で除外せず全部数える。translation は件数でなく「自分の訳文」として別に出す */
  const PLACE_RE = /^\/prep\/[1-3]?[a-z]{2,3}\/[0-9]+(?:-[0-9]+){0,3}$/;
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
  const itemIn = (p, x) => inPlace(p, x.book, x.chapter, x.verse, x.verse_end || x.verse);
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
  /* 箇所（書・章）ごとに束ねる。skip（続きからの範囲）に入る分は数えない。
     places（#740）：別の端末の自分の訳文のある章と、その時刻。cleared（「消す」を押した時刻）より後に触れた箇所だけを出す */
  function recentGroups(items, local, skip, places) {
    const trAt = window.PrepPlaces ? window.PrepPlaces.trTimes() : {};
    const groups = new Map();
    const get = (book, ch) => {
      const k = `${book}.${ch}`;
      let g = groups.get(k);
      if (!g) { g = Object.assign({ book, ch: Number(ch), from: Infinity, to: 0 }, blank()); groups.set(k, g); }
      return g;
    };
    for (const x of items) {
      if (!x || !bookOf(x.book) || itemIn(skip, x)) continue;
      const g = get(x.book, x.chapter);
      g.from = Math.min(g.from, Number(x.verse));
      g.to = Math.max(g.to, Number(x.verse_end || x.verse));
      tally(g, x);
    }
    for (const x of local) {
      if (!x.verses.some((v) => !inPlace(skip, x.book, x.ch, v, v))) continue;
      const g = get(x.book, x.ch);
      g.tr.device = true;
      g.last = Math.max(g.last, Number(trAt[`${x.book}.${x.ch}`]) || 0);
    }
    for (const r of places.recent) {
      const p = CD.parsePlacePath(r.path, BOOKS);
      if (!p || !bookOf(p.book)) continue;
      if (skip && skip.book === p.book && (skip.ch2 != null ? p.ch >= skip.ch && p.ch <= skip.ch2 : p.ch === skip.ch)) continue;
      const g = get(p.book, p.ch);
      if (!g.tr.device) g.tr.remote = true;
      g.last = Math.max(g.last, r.at);
    }
    const order = (b) => BOOKS.findIndex((x) => x.key === b);
    const out = [...groups.values()].filter((g) => !places.cleared || g.last > places.cleared).sort((a, b) => (b.last - a.last) || (order(a.book) - order(b.book)) || (a.ch - b.ch));
    for (const g of out) {
      const all = g.from === Infinity;
      g.href = placeHref(g.book, g.ch, all ? null : g.from, g.to);
      g.text = all ? placeText(g.book, g.ch) : placeText(g.book, g.ch, g.from, g.to);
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
  /* ③の棚のカード（#768）：箇所・記録の内訳・自分の訳文の有無と置き場所・最後に触れた日 */
  function groupCard(g, state) {
    const where = trWhere(g.tr);
    const lines = [state === 'failed' ? '' : (countsOf(g) ? `記録：${countsOf(g)}` : '記録：なし'),
      where ? `自分の訳文：あり（${where}）` : '自分の訳文：なし',
      g.last ? `最後に触れた日：${md(g.last)}` : ''].filter(Boolean);
    return `<li><a class="dsh-item dsh-book-card" href="${esc(g.href)}"><span class="dsh-item-p"><span class="dsh-item-t">${esc(g.text)}</span></span>`
      + lines.map((t) => `<span class="dsh-item-m">${esc(t)}</span>`).join('') + '</a></li>';
  }
  /* 棚の下の短い注記：「記録」と「自分の訳文」の違い。別の端末の訳文があるときは、置き場所と保存先の設定への入口も添える */
  function shelfNotes(all) {
    if (!all.length) return '';
    let h = '<p class="dsh-note">「記録」はアカウントに保存する語カードやメモなど、「自分の訳文」は自分で貼り付けた訳の本文です。</p>';
    if (all.some((g) => g.tr.remote && !g.tr.device && !g.tr.account)) {
      h += '<p class="dsh-note">「別の端末」の訳文は、本文を貼り付けた端末だけにあります。その端末で開くか、この端末でもう一度貼ってください。'
        + '「保存先」の設定で同期するのは画面の構成で、訳文の本文は移りません。 <button type="button" class="dsh-link" data-open-menu>保存先の設定を開く</button></p>';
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
      if (where) lines.push(`自分の訳文：あり（${where}）`);
      else if (state === 'ready') lines.push('自分の訳文：まだありません');
    }
    if (c.last) lines.push(`最後に触れた日：${md(c.last)}`);
    return `<a class="dsh-cont" id="dsh-cont" href="${esc(c.href)}"><span class="dsh-cont-k">続きから</span><span class="dsh-cont-p">${esc(c.text)}</span>`
      + lines.map((t, i) => `<span class="dsh-cont-m${state === 'loading' && t !== lines[lines.length - 1] ? (i ? ' dsh-hold' : ' dsh-wait') : ''}">${esc(t)}</span>`).join('') + '<span class="dsh-cont-go">ワークスペースを開く</span></a>';
  }
  /* items：アカウントの記録。undefined＝読み込み中、null＝読めなかった。戻り値：続きから（下部ナビの「読む」「記録する」の行き先） */
  function renderHome(items, local, places) {
    const state = items === undefined ? 'loading' : items === null ? 'failed' : 'ready';
    const list = items || [];
    const lp = places.last ? places.last.path : null;
    const place = lp ? CD.parsePlacePath(lp, BOOKS) : null;
    let cont = null;
    let groups = [];
    if (place) {
      cont = Object.assign({ href: lp, text: refText(place) }, blank());
      for (const x of list) if (x && itemIn(place, x)) tally(cont, x);
      cont.tr.device = local.some((x) => x.verses.some((v) => inPlace(place, x.book, x.ch, v, v)));
      if (!cont.tr.device) cont.tr.remote = places.recent.some((r) => { const p = CD.parsePlacePath(r.path, BOOKS); return !!p && inPlace(place, p.book, p.ch, p.from, p.to); });
      cont.last = Math.max(cont.last, places.last.at);
      if (state !== 'loading') groups = recentGroups(list, local, place, places);
    } else if (state !== 'loading') {
      groups = recentGroups(list, local, null, places);
      cont = groups.shift() || null;
    }
    groups = groups.slice(0, RECENT_MAX);

    const contSec = $('dsh-cont-sec');
    contSec.innerHTML = cont ? contHtml(cont, state) : '';
    contSec.hidden = !cont;

    const recentSec = $('dsh-recent-sec');
    const failed = state === 'failed';
    $('dsh-recent').innerHTML = (groups.length ? `<ul class="dsh-shelf">${groups.map((g) => groupCard(g, state)).join('')}</ul>` : '') + (failed && !cont ? failP : '');
    $('dsh-shelf-notes').innerHTML = state === 'loading' ? '' : shelfNotes(cont ? [cont, ...groups] : groups);
    recentSec.hidden = !groups.length && !(failed && !cont);

    renderClear(cont, groups);
    const first = !cont && state === 'ready';
    renderPast(state === 'ready' && (!first || recordsOf(list).length) ? list : null);   /* 初めての面（続きも記録も無い）では出さない */
    $('dsh-hero').hidden = !first;
    $('dsh-find-h').hidden = first;
    $('dsh-find-sec').setAttribute('aria-labelledby', first ? 'dsh-hero-h' : 'dsh-find-h');
    $('dsh-find-go').classList.toggle('sub', !first);
    $('dsh-theme-sec').hidden = !first;
    return cont;
  }

  /* ───────── 続きからと最近の備えを消す（#740） ─────────
     消すのは保存してある「最後の箇所」と「最近の備え」だけ（アカウントと端末）。記録と自分の訳文は消えない。
     入口は最近の備えの末尾（無ければ続きからのカードの下）。押すとその場で確かめる */
  const CLEAR = { asking: false, msg: '', undo: null };
  function renderClear(cont, groups) {
    let box = $('dsh-clear');
    if (!box) { box = document.createElement('div'); box.id = 'dsh-clear'; box.className = 'dsh-clear'; }
    const has = !!window.PrepPlaces && !!(cont || groups.length);
    const host = groups.length ? $('dsh-recent-sec') : cont ? $('dsh-cont-sec') : $('dsh-find-sec');
    host.appendChild(box);
    const say = CLEAR.msg ? `<p class="dsh-empty" role="status">${esc(CLEAR.msg)}</p>` + (CLEAR.undo ? '<button type="button" class="dsh-btn sub" data-clear="undo">元に戻す</button>' : '') : '';
    box.innerHTML = say + (!has ? '' : CLEAR.asking
      ? '<p class="dsh-empty">続きからと最近の備えを消します。記録と自分の訳文は消えません。</p>'
        + '<span class="dsh-clear-act"><button type="button" class="dsh-btn sub" data-clear="yes">消す</button><button type="button" class="dsh-btn sub" data-clear="no">やめる</button></span>'
      : '<button type="button" class="dsh-clear-b" data-clear="ask">続きからと最近の備えを消す</button>');
    box.hidden = !box.innerHTML;
  }
  function setupClear(redraw) {
    $('dsh-main').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-clear]');
      if (!b) return;
      const act = b.dataset.clear;
      if (act === 'ask') { CLEAR.asking = true; CLEAR.msg = ''; redraw(); const y = document.querySelector('[data-clear="no"]'); if (y) y.focus(); return; }
      if (act === 'no') { CLEAR.asking = false; redraw(); const a = document.querySelector('[data-clear="ask"]'); if (a) a.focus(); return; }
      b.disabled = true;
      if (act === 'undo') {
        try {
          await window.PrepPlaces.restore(A, CLEAR.undo);
          CLEAR.undo = null;
          CLEAR.msg = '元に戻しました。';
        } catch (_) {
          CLEAR.msg = '元に戻せませんでした。接続を確かめて、もう一度お試しください。';
        }
        redraw(true);
        return;
      }
      try {
        CLEAR.undo = await window.PrepPlaces.clear(A);
        CLEAR.msg = '消しました。記録と自分の訳文は残っています。';
      } catch (_) {
        CLEAR.undo = null;
        CLEAR.msg = '消せませんでした。接続を確かめて、もう一度お試しください。';
      }
      CLEAR.asking = false;
      redraw(true);
    });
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
    const latest = recs[0];
    $('dsh-state').innerHTML = `<span>${esc(parts.join('・'))}</span>`
      + (latest ? `<a href="${esc(placeHref(latest.book, latest.chapter, Number(latest.verse), Number(latest.verse_end || latest.verse)) + '#m=collected')}">最新の記録の面を開く</a>` : '')
      + '<a href="/account?return=%2Fprep%2Fdashboard#records">書き出し・削除</a>';
  }
  let pastItems = null;
  function renderPast(items) {
    const sec = $('dsh-past-sec');
    sec.hidden = !items;
    if (!items) return;
    const recs = recordsOf(items);
    renderState(recs);
    $('dsh-past-form').hidden = !recs.length;
    $('dsh-past-none').hidden = !!recs.length;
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
      const hit = rows.filter((r) => (asPlace ? itemIn(asPlace, r.x) : false) || terms.every((t) => r.hay.includes(t)));
      el.innerHTML = hit.length
        ? `<ul class="dsh-list">${hit.slice(0, PAST_MAX).map((r) => rowHtml(placeHref(r.x.book, r.x.chapter, r.a, r.b) + '#m=collected', r.text,
          [KIND_LABEL[labelKey(r.x)], r.detail, timeOf(r.x) ? md(timeOf(r.x)) : ''].filter(Boolean).join('・'))).join('')}</ul>`
          + (hit.length > PAST_MAX ? emptyP(`ほかに ${hit.length - PAST_MAX} 件あります。言葉を足すと絞れます。`) : '')
        : emptyP('記録の中には見つかりませんでした。記録のない箇所（自分の訳文だけの箇所など）は、ここには出ません。');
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
  }

  /* ───────── 下部ナビ（#646。#738 で3項目） ─────────
     ホームはこの画面（現在地）。読む・記録するは、続きからの箇所のその面へ移る（#m=… で面を伝える。作業台は起動時に1回だけ読む）。
     開く箇所が無い端末では押せない印にし、理由を添える */
  function renderNav(target) {
    const nav = $('dsh-nav');
    if (!nav || !window.PrepNav) return;
    const why = 'まだ箇所を開いていません。箇所を入れてワークスペースを開くと使えます。';
    nav.innerHTML = window.PrepNav.html({
      current: 'home',
      href: Object.assign({ home: '/prep/dashboard' }, target ? { text: target + '#m=text', collected: target + '#m=collected' } : {}),
      disabled: target ? {} : { text: why, collected: why },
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

  /* 注記の「保存先の設定を開く」：右上のアカウントのメニューを開く（保存先の切り替えはその中） */
  function setupMenuOpener() {
    $('dsh-main').addEventListener('click', (e) => {
      if (!e.target.closest('[data-open-menu]')) return;
      e.stopPropagation();
      window.scrollTo(0, 0);
      if ($('dsh-menu').hidden) $('dsh-menu-b').click();
      const sel = $('dsh-menu').querySelector('[data-acct-target]');
      if (sel) sel.focus();
    });
  }

  /* ───────── スマホ幅のアイコンとアバター（#719：アイコンの全面統一・右上は円形のアバター） ─────────
   * スマホ幅だけ、入力欄の本のアイコン（#768：記録の検索と取り違えないよう、虫眼鏡でなく本）を共通のアイコン（app/prep/prep-icons.js）に、右上のアカウントのボタンをアバター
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
      if (ico && !ico.classList.contains('fg-ico')) { const t = document.createElement('span'); t.innerHTML = PI.svg('read', { size: 20, cls: 'dsh-find-ico' }); ico.replaceWith(t.firstChild); }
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
    renderCards();
    const local = localTranslations();
    let items;
    let places = viewNow();
    const draw = () => { const c = renderHome(items, local, places); renderNav(c ? c.href : null); };
    setupClear(async (changed) => { if (changed) places = window.PrepPlaces ? await window.PrepPlaces.load(A) : viewNow(); draw(); });
    setupMenuOpener();
    draw();   /* 端末の最後の箇所は、記録を待たずに先に出す */
    const loadPlaces = window.PrepPlaces ? window.PrepPlaces.load(A).then((v) => { places = v; }) : Promise.resolve();
    await Promise.all([
      /* 記録と保存した箇所の両方がそろってから並べる（順番が後で入れ替わらないように） */
      Promise.all([A.collected.listAll().then((r) => (Array.isArray(r) ? r : []), () => null), loadPlaces]).then(([list]) => { items = list; draw(); }),
      /* 保存した探し方の件数。表が無い・読めないときは、状態の1行に出さない */
      (A.savedLookups ? A.savedLookups.list() : Promise.resolve(null)).then((r) => { PAST.lookups = Array.isArray(r) ? r.length : null; if (!$('dsh-past-sec').hidden) renderState(recordsOf(items || [])); }, () => {}),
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
