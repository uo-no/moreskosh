/*
 * pastel-page.js — PasteL（/pastel）の画面（キュー #829・#830）
 *
 * 貼った本文は、未ログインではこの画面の中だけで持つ（送らない・端末に書かない・URL に載せない）。
 * ログイン中は、箇所が決まった後に、貼った文・箇所・出会った引用をアカウントへ保存する（#831。app/pastel/pastel-save.js）。
 *   保存先を実際に読めたときだけ、貼る面に保存の表示を出し、保存する。表示が出る前に貼られた文は自動では保存せず、「アカウントに保存する」を出す。
 * 「集まったもの」（#collection）は app/pastel/pastel-shelf.js。
 * 箇所は貼った文から特定する（app/pastel/pastel-place.js。照合はこの端末の中だけ）。確信できれば確認を挟まずに引用へ進む。
 * 箇所の入力（#pl-place-form）は1つだけで、特定できない時と「箇所を直す」を押した時だけ出す。表記の読み取りは FishGate と同じ app/prep/place-input.js。
 * 引用の選び方・順番は app/pastel/pastel-index.js。
 */
(function () {
  'use strict';
  const DATA = '/assets/data/pastel/', TEXT = '../pastel-text/ja1955';
  const Index = window.PastelIndex, Place = window.PrepPlaceInput, Finder = window.PastelPlace, CD = window.CompareData;
  const C = window.PastelCollection, Save = window.PastelSave, S = Save.state;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => _escH(s);
  const BOOKS = SB_BOOKS.nt.concat(SB_BOOKS.ot || []).map((b) => ({ key: b.key, name: b.name, chapters: b.ch }));
  const OT = new Set((SB_BOOKS.ot || []).map((b) => b.key));
  const BIBLE_ORDER = BOOKS.filter((b) => OT.has(b.key)).concat(BOOKS.filter((b) => !OT.has(b.key)));   /* 旧約 → 新約 */
  const EXAMPLE = '書名と章で指定してください（例：ルカ 2章、ルカ 2:1–7）';

  const cache = new Map();
  function load(name) {
    if (!cache.has(name)) {
      cache.set(name, fetch(DATA + name + '.json').then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
        .catch((e) => { cache.delete(name); throw e; }));
    }
    return cache.get(name);
  }

  if (new URLSearchParams(location.search).has('characters')) {   /* キャラと棚の見本（#852、確認用）。検索に載せない */
    document.head.insertAdjacentHTML('beforeend', '<meta name="robots" content="noindex">');
    load('index').then((index) => window.PastelShelf.samples(document.querySelector('.pl-main'), { index, books: BIBLE_ORDER, short: (n) => Place.shortName(n), load }));
    return;
  }

  function placeLabel(p) {
    const name = Place.shortName(BOOKS.find((b) => b.key === p.book).name);
    if (p.to === Infinity) return `${name} ${p.ch}章`;
    return `${name} ${p.ch}:${p.from}${p.to !== p.from ? '–' + p.to : ''}`;
  }
  const copies = new Map();

  function card(e, ja) {
    copies.set(e.id, { text: C.copyText(e, ja), verse: Math.min(...e.main) });
    return `<li class="app-card app-card--mark" data-id="${esc(e.id)}" tabindex="-1">
      <div class="pl-head"><span class="pl-era">時代の目安 ${esc(e.era)}</span><span class="app-chip">${esc(e.statusLabel)}</span></div>
      <p class="pl-who">${esc(C.who(e))}</p>
      <p class="pl-quote">${esc(ja)}</p>
      <div class="pl-meta"><span class="pl-src">出典 ${esc(e.source)} ・ ${esc(e.licence)}</span><span class="pl-acts"><button type="button" class="app-btn app-btn--sm" data-rec="${esc(e.id)}" hidden>記録する</button><button type="button" class="app-btn app-btn--sm" data-copy="${esc(e.id)}">コピー</button></span></div>
    </li>`;
  }
  /* 直接引用の段、言及の段（言及は「言及」と明記して二段目） */
  function lane(title, items, text) {
    const list = (grade) => items.filter((e) => e.grade === grade);
    const ol = (l) => `<ol class="pl-list">${l.map((e) => card(e, text[e.id])).join('')}</ol>`;
    const a = list('A'), b = list('B');
    return `<h2>${esc(title)}</h2>`
      + (a.length ? ol(a) : '')
      + (b.length ? `<h3>${esc(b[0].gradeLabel)}</h3>${ol(b)}` : '');
  }

  /* row＝保存した行。渡すと、そのとき出会った引用に戻す */
  async function quotes(p, row) {
    const index = await load('index');
    const r = row ? C.restore(Index, index, row) : Index.select(index, p.book, p.ch, p.to === Infinity ? null : p.from, p.to === Infinity ? null : p.to);
    const all = r.fathers.concat(r.background);
    const files = await Promise.all([...new Set(all.map((e) => e.file))].map(load));
    const text = Object.assign({}, ...files.map((f) => f.ja));
    return { r, text, index };
  }

  function render(p, pasted, r, text) {
    copies.clear();
    $('pl-ref').textContent = placeLabel(p);
    $('pl-pasted').textContent = pasted;
    $('pl-pasted').hidden = !pasted;
    const f = $('pl-fathers'), j = $('pl-josephus');
    const nothing = !r.fathers.length && !r.background.length;
    f.innerHTML = r.fathers.length ? lane('教父', r.fathers, text) : `<p class="pl-none" id="pl-none">この箇所の教父の引用はありません</p>`;
    j.innerHTML = r.background.length ? lane('背景：ヨセフス', r.background, text) : '';
    j.hidden = !r.background.length;
    $('pl-foot').hidden = nothing;
    current = p;
    $('pl-form').hidden = true;
    showPlace(false);
    $('pl-lead').hidden = false;
    $('pl-result').hidden = false;
    $('pl-ref').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  let current = null;
  /* 箇所の入力を出す／しまう。value＝先に入れておく箇所、msg＝その理由 */
  function showPlace(on, value, msg) {
    $('pl-place-form').hidden = !on;
    $('pl-fix').setAttribute('aria-expanded', String(on));
    $('pl-place').value = value || '';
    $('pl-place-msg').textContent = msg || '';
    if (on) { $('pl-place').focus(); $('pl-place').select(); }
  }
  /* 押したボタンを、終わるまで押せなくする。読み込みの失敗は msg に出す */
  async function busy(go, msg, run) {
    const label = go.textContent;
    msg.textContent = '';
    go.disabled = true;
    go.textContent = '調べています';
    $('pl-input').readOnly = true;
    await new Promise((r) => setTimeout(r, 30));   /* 照合が画面を止める前に、ボタンの字を描かせる */
    try { await run(); } catch (_) { msg.textContent = '読み込めませんでした。もう一度押してください'; }
    finally { go.disabled = false; go.textContent = label; $('pl-input').readOnly = false; }
  }
  const parse = (s) => Place.parse(s, BOOKS, CD);
  /* いま見ている1件：{ uid, id, body, place, quotes }（pastel-save.js の save に渡す形）。箇所を直しても同じ1件。
     on＝押した時に保存の表示が出ていたか。出ていたときだけ自動で保存する */
  let rec = null;
  async function show(p, on) {
    const auto = rec ? rec.auto : on;
    const { r, text, index } = await quotes(p);
    rec = Object.assign(rec || { uid: S.user && S.user.id, id: null, body: $('pl-input').value.trim(), auto }, { place: C.toRow(p), quotes: C.quoteRefs(r) });
    render(p, rec.body, r, text);
    if (!session.includes(rec)) session.push(rec);
    witness(r, text, index);
    if (auto) saveNow(); else saveLine('');
    markRecorded(p);
  }

  /* ───────── 証人の声と、初めての出会い（#852） ─────────
     初めてかどうかは、保存した一覧と、この画面で先に貼った分（session）から決める。新しい保存項目は足さない。
     ログイン中の一覧をまだ読んでいる間と、読めなかったときは、分からないので場面を出さない（読めたら出す） */
  let session = [], seen = null;
  const others = () => S.rows.filter((x) => x.id !== rec.id).concat(session.filter((x) => x !== rec));
  function witness(r, text, index, old) {
    seen = { index, old: !!old, o: { list: C.witnesses(r), text, pasted: rec.body, stageOf: (key) => C.progress(index, others().concat(rec)).get(key).stage } };
    window.PastelShelf.voices($('pl-voice'), seen.o);
    meet();
  }
  function meet() {
    const know = seen && !seen.old && !S.checking && !S.failed && (!S.user || S.on);
    const known = know ? C.authorsOf(Index, seen.index, others()) : null;
    window.PastelShelf.scenes($('pl-meet'), seen ? seen.o : { list: [] }, new Set(known ? seen.o.list.map((e) => e.author_en).filter((k) => !known.has(k)) : []));
  }
  $('pl-voice').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-full]');
    if (!b) return;
    const li = document.querySelector(`#pl-result li[data-id="${b.dataset.full}"]`);
    li.scrollIntoView({ block: 'start' });
    li.focus({ preventScroll: true });
  });

  /* ───────── 保存（#831） ───────── */
  function saveLine(text, button, up) {
    $('pl-save').hidden = !text && !(S.on && !rec.id);
    $('pl-save-t').textContent = text;
    $('pl-save-go').hidden = !(button || (!text && S.on && !rec.id));
    $('pl-save-go').textContent = button || 'アカウントに保存する';
    $('pl-grown').hidden = !up;
    $('pl-grown').textContent = up ? `${up.name}の姿がはっきりしてきました` : '';
  }
  async function saveNow() {
    const it = rec;
    if (!it.uid) it.uid = S.user && S.user.id;
    if (it.body.length > window.Account.pastel.BODY_MAX) { saveLine('20,000字を超えるため、保存していません'); return; }
    it.auto = true;
    saveLine('保存しています');
    const quotesNow = it.quotes;
    let ok = true, up = null;
    try { await Save.save(it); } catch (_) { ok = false; }
    if (ok) {   /* 段階が上がったか（#851）。保存できた後の一覧で、この1件が無かったときと比べる */
      try { up = C.grown(await load('index'), S.rows.filter((x) => x.id !== it.id), S.rows); } catch (_) { /* 知らせを出さないだけ */ }
    }
    if (rec !== it || it.quotes !== quotesNow) return;   /* 別の文へ移った・箇所を直した（そちらの知らせに任せる） */
    if (ok) saveLine('保存しました', '', up); else saveLine('保存できませんでした', 'もう一度保存する');
  }
  $('pl-save-go').addEventListener('click', () => saveNow());

  /* ───────── FishGate へ記録する（#831） ───────── */
  const recButtons = () => [...document.querySelectorAll('#pl-result [data-rec]')];
  const setRecorded = (btn) => { btn.textContent = '記録済み'; btn.disabled = true; };
  const recordRow = (btn) => { const c = copies.get(btn.dataset.rec); return CD.pastelRow({ book: current.book, ch: current.ch }, c.verse, btn.dataset.rec, c.text); };
  async function markRecorded(p) {
    for (const btn of recButtons()) btn.hidden = !S.on;
    if (!S.on || !recButtons().length) return;
    let have;
    try { have = await window.Account.collected.listByPlace(p.book, p.ch); } catch (_) { return; }   /* 分からないときは「記録する」のまま。押したときにもう一度確かめる */
    if (current !== p) return;
    for (const btn of recButtons()) if (have.some((x) => CD.samePastel(x, recordRow(btn)))) setRecorded(btn);
  }
  function recordSay(btn, text, plan) {
    const li = btn.closest('li');
    li.querySelectorAll('.pl-rec-msg').forEach((x) => x.remove());
    if (!text) return;
    li.insertAdjacentHTML('beforeend', `<div class="pl-rec-msg" role="status"><span class="pl-src">${esc(text)}</span>${plan ? '<a class="app-btn app-btn--sm" href="/account?return=%2Fpastel#acct-billing">ご利用プランを見る</a>' : ''}</div>`);
  }
  async function record(btn) {
    const row = recordRow(btn), A = window.Account;
    recordSay(btn, '');
    btn.disabled = true;
    try {
      const acc = await A.prepAccess();
      if (!acc.allowed) {
        btn.disabled = false;
        if (acc.reason === 'none') recordSay(btn, '記録は FishGate のご利用プランで使えます（学生は無料）。', true);
        else recordSay(btn, '記録できませんでした。接続を確かめて、もう一度お試しください。');
        return;
      }
      const have = await A.collected.listByPlace(row.book, row.chapter, row.verse);
      if (!have.some((x) => CD.samePastel(x, row))) await A.collected.add(row);
      setRecorded(btn);
    } catch (_) {
      btn.disabled = false;
      recordSay(btn, '記録できませんでした。接続を確かめて、もう一度お試しください。');
    }
  }

  /* ───────── 集まったもの（#831） ───────── */
  const short = (n) => Place.shortName(n);
  async function openRow(id, btn) {
    btn.disabled = true;
    $('pl-coll-msg').textContent = '';
    try {
      const row = await window.Account.pastel.get(id);
      const p = C.toPlace(row);
      const { r, text, index } = await quotes(p, row);
      rec = { uid: S.user.id, id: row.id, body: row.body, auto: true, place: C.toRow(p), quotes: row.quotes };
      history.pushState(null, '', '/pastel');
      view();
      render(p, row.body, r, text);
      witness(r, text, index, true);
      saveLine(`${window.PastelShelf.day(row.created_at)} に保存しました`);
      markRecorded(p);
    } catch (_) { $('pl-coll-msg').textContent = '読み込めませんでした。もう一度押してください'; }
    btn.disabled = false;
  }
  async function renderCollection() {
    try {
      window.PastelShelf.render({ box: $('pl-coll-body'), rows: S.rows, index: await load('index'), books: BIBLE_ORDER, short, load, body: async (id) => (await window.Account.pastel.get(id)).body, open: openRow });
    } catch (_) { $('pl-coll-msg').textContent = '読み込めませんでした。開き直してください'; }
  }
  const wantsCollection = () => location.hash === '#collection';
  let shown = false;
  function view() {
    const on = wantsCollection() && S.on;
    $('pl-paste').hidden = on;
    $('pl-coll').hidden = !on;
    $('pl-door').hidden = S.checking || (!!S.user && !S.on);
    $('pl-door').textContent = !S.user ? 'ログイン' : on ? '聖書の行を貼る' : '集まったもの';
    $('pl-door').setAttribute('href', !S.user ? '/account?return=%2Fpastel' : on ? '#paste' : '#collection');
    if (on && !shown) { $('pl-coll-msg').textContent = ''; renderCollection(); $('pl-coll-h').focus({ preventScroll: true }); window.scrollTo(0, 0); }
    shown = on;
  }
  window.addEventListener('hashchange', view);
  window.addEventListener('popstate', view);
  let uid = null;
  Save.onChange(() => {
    const now = S.user && S.user.id;
    if (uid && uid !== now) { session = []; again(); }   /* ログアウト・別のアカウント：前の人の文を画面に残さない */
    uid = now;
    $('pl-saved').hidden = !S.on && !S.failed;
    $('pl-saved').textContent = S.failed ? 'アカウントを読み込めませんでした。貼った文は保存されません' : 'ログイン中：貼った文はアカウントに保存されます';
    shown = false;
    if (rec && !rec.id) saveLine('');
    if (rec) markRecorded(current);
    if (rec && seen) meet();
    view();
  });
  view();
  Save.start();

  $('pl-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const input = $('pl-input');
    if ($('pl-go').disabled) return;
    if (!input.value.trim()) { input.focus(); return; }
    const on = S.on;
    if (S.failed) Save.refresh();   /* 前に読めなかったアカウントを、もう一度確かめる */
    busy($('pl-go'), $('pl-msg'), async () => {
      const f = await Finder.locate(input.value, parse, () => load(TEXT));
      if (f.place) { await show(f.place, on); return; }
      $('pl-go').hidden = true;
      showPlace(true, f.hint ? placeLabel(f.hint) : '', '箇所を特定できませんでした');
    });
  });
  /* 特定できなかった後に文を直したら、もう一度文から特定する */
  $('pl-input').addEventListener('input', () => { if ($('pl-go').hidden) { $('pl-go').hidden = false; showPlace(false); } });

  $('pl-place-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    if ($('pl-place-go').disabled) return;
    const p = parse($('pl-place').value);
    if (!p || p.ch2 != null) { $('pl-place-msg').textContent = EXAMPLE; $('pl-place').focus(); return; }
    busy($('pl-place-go'), $('pl-place-msg'), () => show(p, S.on));
  });

  $('pl-fix').addEventListener('click', () => {
    const on = $('pl-place-form').hidden;
    showPlace(on, on ? placeLabel(current) : '');
  });

  function again() {
    rec = null;
    seen = null;
    $('pl-voice').innerHTML = $('pl-meet').innerHTML = '';
    $('pl-lead').hidden = true;
    $('pl-result').hidden = true;
    showPlace(false);
    $('pl-form').hidden = false;
    $('pl-go').hidden = false;
    $('pl-input').value = '';
    $('pl-input').focus();
  }
  $('pl-again').addEventListener('click', again);

  $('pl-result').addEventListener('click', async (ev) => {
    const save = ev.target.closest('[data-rec]');
    if (save) { record(save); return; }
    const btn = ev.target.closest('[data-copy]');
    if (!btn) return;
    try { await navigator.clipboard.writeText(copies.get(btn.dataset.copy).text); btn.textContent = 'コピーしました'; }
    catch (_) { btn.textContent = 'コピーできません'; }
    setTimeout(() => { btn.textContent = 'コピー'; }, 2000);
  });

})();
