/*
 * pastel-page.js — PasteL（/pastel）の画面（キュー #829・#830）
 *
 * 貼った本文は、未ログインではこの画面の中だけで持つ（送らない・端末に書かない・URL に載せない）。
 * ログイン中は、箇所が決まった後に、貼った文・箇所・出会った引用をアカウントへ保存する（#831。app/pastel/pastel-save.js）。
 *   保存先を実際に読めたときだけ、貼る面に保存の表示を出し、保存する。表示が出る前に貼られた文は自動では保存せず、「アカウントに保存する」を出す。
 * 「集まったもの」（#collection）は app/pastel/pastel-shelf.js。書き出しと削除はその場でできる（#873）。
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
    actions.set(p, r.fathers.concat(r.background), text);
    $('pl-ref').textContent = placeLabel(p);
    $('pl-pasted').textContent = shownText(pasted || '');
    $('pl-pasted').hidden = !pasted;
    const f = $('pl-fathers'), j = $('pl-josephus');
    const nothing = !r.fathers.length && !r.background.length;
    /* 証人のカードに出す抜粋は、下の一覧に繰り返さない（#872）。残りが無ければ一覧ごと出さない */
    const above = new Set(C.witnesses(r).map((e) => e.id)), rest = (l) => l.filter((e) => !above.has(e.id));
    const fathers = rest(r.fathers), background = rest(r.background);
    f.innerHTML = fathers.length ? window.PastelShelf.quoteLane('教父', fathers, text) : r.fathers.length ? '' : `<p class="pl-none" id="pl-none">この箇所の教父の引用はありません</p>`;
    f.hidden = !f.innerHTML;
    j.innerHTML = background.length ? window.PastelShelf.quoteLane('背景：ヨセフス', background, text) : '';
    j.hidden = !background.length;
    $('pl-foot').hidden = nothing;
    current = p;
    $('pl-form').hidden = true;
    showPlace(false);
    $('pl-lead').hidden = false;
    $('pl-result').hidden = false;
    fold(true);
    $('pl-ref').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  /* ───────── 貼った本文（#873）：冒頭の数行だけ見せて「全文を見る」で開く。保存する本文は変えない ───────── */
  const CREDIT = /©|\(c\)|新日本聖書刊行会|日本聖書協会|いのちのことば社/i;
  /* 末尾の箇所行・©行は表示からだけ除く。全部が当たるときは、そのまま出す */
  function shownText(body) {
    const lines = body.split('\n');
    const tail = (l) => {
      const t = l.trim();
      if (!t || CREDIT.test(t)) return true;
      return t.length <= 40 && !!parse(t.replace(/[（）()【】\[\]]/g, '').replace(/(新改訳|新共同訳|口語訳|文語訳|協会共同訳|聖書)[0-9]*/g, '').replace(/節/g, '').trim());
    };
    while (lines.length && tail(lines[lines.length - 1])) lines.pop();
    return lines.join('\n') || body;
  }
  function fold(on) {
    const t = $('pl-pasted'), b = $('pl-more');
    t.classList.add('is-folded');
    const long = t.scrollHeight > t.clientHeight + 1;
    t.classList.toggle('is-folded', on);
    b.hidden = t.hidden || !long;
    b.textContent = on ? '全文を見る' : '閉じる';
    b.setAttribute('aria-expanded', String(!on));
  }
  $('pl-more').addEventListener('click', () => {
    const open = $('pl-more').getAttribute('aria-expanded') === 'true';
    fold(open);
    if (open) $('pl-lead').scrollIntoView({ block: 'nearest' });
  });

  let current = null;
  const actions = window.PastelRecord.wire($('pl-result'), '/pastel');   /* カードの「記録する」「コピー」 */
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
    actions.mark();
  }

  /* ───────── 証人の声と、初めての出会い（#852） ─────────
     初めてかどうかは、保存した一覧と、この画面で先に貼った分（session）から決める。新しい保存項目は足さない。
     ログイン中の一覧をまだ読んでいる間と、読めなかったときは、分からないので場面を出さない（読めたら出す） */
  let session = [], seen = null;
  const others = () => S.rows.filter((x) => x.id !== rec.id).concat(session.filter((x) => x !== rec));
  function witness(r, text, index, old) {
    seen = { index, old: !!old, o: { list: C.witnesses(r), text, pasted: rec.body, once: true, shown: () => actions.mark() } };
    window.PastelShelf.voices($('pl-voice'), seen.o);
    meet();
  }
  function meet() {
    const know = seen && !seen.old && !S.checking && !S.failed && (!S.user || S.on);
    const known = know ? C.authorsOf(Index, seen.index, others()) : null;
    window.PastelShelf.scenes($('pl-meet'), seen ? seen.o : { list: [] }, new Set(known ? seen.o.list.map((e) => e.author_en).filter((k) => !known.has(k)) : []));
  }
  /* ───────── 保存（#831） ───────── */
  function saveLine(text, button) {
    $('pl-save').hidden = !text && !(S.on && !rec.id);
    $('pl-save-t').textContent = text;
    $('pl-save-go').hidden = !(button || (!text && S.on && !rec.id));
    $('pl-save-go').textContent = button || 'アカウントに保存する';
  }
  async function saveNow() {
    const it = rec;
    if (!it.uid) it.uid = S.user && S.user.id;
    if (it.body.length > window.Account.pastel.BODY_MAX) { saveLine('20,000字を超えるため、保存していません'); return; }
    it.auto = true;
    saveLine('保存しています');
    const quotesNow = it.quotes;
    let ok = true;
    try { await Save.save(it); } catch (_) { ok = false; }
    if (rec !== it || it.quotes !== quotesNow) return;   /* 別の文へ移った・箇所を直した（そちらの知らせに任せる） */
    if (ok) saveLine('保存しました'); else saveLine('保存できませんでした', 'もう一度保存する');
  }
  $('pl-save-go').addEventListener('click', () => saveNow());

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
      actions.mark();
    } catch (_) { $('pl-coll-msg').textContent = '読み込めませんでした。もう一度押してください'; }
    btn.disabled = false;
  }
  async function renderCollection(note) {
    try {
      window.PastelShelf.render({ box: $('pl-coll-body'), rows: S.rows, index: await load('index'), books: BIBLE_ORDER, short, load, note, body: async (id) => (await window.Account.pastel.get(id)).body, open: openRow, remove: removeRows, exportAs });
    } catch (_) { $('pl-coll-msg').textContent = '読み込めませんでした。開き直してください'; }
  }

  /* ───────── 削除と書き出し（#873：「集まったもの」で完結する） ───────── */
  /* id を省くと自分の貼った文をすべて消す。消した1件を貼る面に出していたら、貼る面も空に戻す */
  async function removeRows(id) {
    $('pl-coll-msg').textContent = '';
    try { await Save.remove(id); } catch (_) { $('pl-coll-msg').textContent = '消せませんでした。接続を確かめて、もう一度お試しください。'; return; }
    session = id ? session.filter((x) => x.id !== id) : [];
    if (rec && (!id || rec.id === id)) again();
    await renderCollection('消しました。');
    $('pl-coll-h').focus({ preventScroll: true });
  }
  const script = (src) => new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error(src)); };
    document.head.appendChild(s);
  });
  /* kind＝'txt' | 'json'。アカウント設定の書き出しと同じ組み立てで、PasteL で貼った文の分だけをファイルにする */
  async function exportAs(kind) {
    if (!window.AccountExport) await script('/app/account/account-export.js');
    const rows = await window.Account.pastel.listFull();
    if (!rows) throw new Error('no table');
    const data = { exported_at: new Date().toISOString(), pastel: await C.expand(Index, rows, load), pastel_notice: '引用の訳文（quotes の ja）は、' + window.AccountExport.PASTEL_SOURCE + 'CC BY-SA 4.0 が及ぶのは、この訳文だけです。' };
    const d = new Date(), stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    /* 先頭の BOM：Windows のメモ帳が UTF-8 と判る */
    const blob = kind === 'json' ? new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }) : new Blob(['\uFEFF' + window.AccountExport.pastelText(data)], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url; a.download = `moreskosh-pastel-${stamp}.${kind}`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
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
    if (rec) actions.mark();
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
})();
