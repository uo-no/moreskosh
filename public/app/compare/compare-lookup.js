/*
 * compare-lookup.js — FishGate の「調べる」側の画面（キュー #739）
 *
 * 照合・件数・履歴の形は lookup-core.js（DOM なし）、ここは描画と操作だけ。箇所の移動・語の選択・記録は compare-page.js が env で渡す
 * （この画面から箇所の状態を直接は変えない）。
 *
 * 入口は3つで、どれも同じ探し方（q）を同じ run へ渡す：
 *   1. 語のカード・語の詳細：その語から組み立てた条件のチップ（entryHtml）と「調べる」
 *   2. 「調べる」側：選んでいる語の組み立て、保存した探し方・最近の探し方、自由検索
 *   3. 結果の画面：チップを外す・変える、範囲を替える、緩め方の階段
 * 元の箇所（LK.origin）：調べ始めた箇所。結果の節を開いても変わらず、範囲（この箇所／この書／この著者）と記録の起点は元の箇所のまま。
 * 履歴とピン留めはこの端末の localStorage（prep_lookup_v1）だけ。聖書の本文は保存しない（条件だけ）。
 */
(function () {
  'use strict';
  const LC = window.LookupCore;
  const CD = window.CompareData;
  const STORE = 'prep_lookup_v1';
  const PAGE = 20;
  const LABELS = {
    pos: CD.POS_JA,
    morph: CD.MORPH_JA, role: CD.SYN_ROLE_JA,
  };
  const FORM_NAME = { class: '品詞', case: '格', number: '数', gender: '性', person: '人称', tense: '時制', voice: '態', mood: '法' };
  const n = (x) => Number(x).toLocaleString('ja-JP');

  function create(env) {
    const { esc, ICO, getJson, dict } = env;
    const LK = { view: 'home', q: null, origin: null, res: null, steps: [], edit: '', shown: PAGE, busy: false, err: '', hid: '', gen: 0, find: '', text: '', rename: '', scroll: 0, vid: null };
    const drafts = new Map();   /* verseId → 組み立てた探し方（語のカードと「調べる」側で同じものを使う） */
    let ix = null, ixP = null, list = load();

    function load() { try { return LC.cleanList((JSON.parse(localStorage.getItem(STORE) || '{}') || {}).list); } catch (_) { return []; } }
    function save() { try { localStorage.setItem(STORE, JSON.stringify({ v: 1, list })); return true; } catch (_) { return false; } }

    /* ───────── データ（調べるまで取らない） ───────── */
    function ensureIndex() {
      if (!ixP) {
        ixP = Promise.all([getJson('/assets/data/lookup/nt.json'), dict.senseMap(), dict.domains(), dict.na28()]).then(([data, senseMap, domains, na28]) => {
          if (!data || !senseMap || !domains || !na28) { ixP = null; return null; }   /* 1つでも欠けたら件数が正しくならないので、使わずに取り直す */
          ix = LC.prepare({ data, senseMap, domains, na28, parseLoc: CD.parseNa28Loc });
          return ix;
        });
      }
      return ixP;
    }
    const domLabel = (d) => d.top.ja + (d.sub ? ' › ' + d.sub.ja : '');
    /* 語義（1つ以上）の意味領域。1つに決まるときだけ返す（分かれるときは選ばない） */
    async function domsOf(strong, ids) {
      const data = await dict.domains();
      const m = new Map();
      for (const id of ids) { const d = CD.domainFor(data, `${strong}:${id}`); if (d) m.set(d.code, { code: d.code, label: domLabel(d) }); }
      return [...m.values()];
    }
    async function draftOf(t) {
      if (!t) return null;
      if (!drafts.has(t.verseId)) {
        const sm = await dict.senseMap();
        if (!sm) return null;
        const sv = CD.parseSenseValue(sm[t.verseId]);
        let sense = null;
        if (sv) {
          const lem = await dict.lemma(sv.strong);
          const names = sv.ids.map((id) => { const s = lem && (lem.senses || []).find((x) => String(x.id) === String(id)); return s ? s.label : ''; });
          sense = { strong: sv.strong, ids: sv.ids.map(String), label: names.filter(Boolean).join('／') };
        }
        if (!drafts.has(t.verseId)) drafts.set(t.verseId, LC.fromToken(t, { sense }));
      }
      return drafts.get(t.verseId);
    }

    /* ───────── チップ ───────── */
    const condName = (q, c) => (LC.hasValue(q, c) ? LC.condText(q, c, LABELS) : LC.COND_LABEL[c]);
    function chipHtml(q, c, edit) {
      const on = !!q.on[c];
      const gk = c === 'word' ? ' lang="grc"' : '';
      if (!LC.hasValue(q, c)) return edit ? `<button type="button" class="cmp-lk-chip is-none" data-lk="edit" data-c="${c}" aria-expanded="${LK.edit === c}">＋ ${esc(LC.COND_LABEL[c])}</button>` : '';
      const main = `<button type="button" class="cmp-lk-t" data-lk="toggle" data-c="${c}" aria-pressed="${on}" title="${on ? '押すとこの条件を外します' : '押すとこの条件を加えます'}"><span${gk}>${on ? '' : '＋ '}${esc(condName(q, c))}</span></button>`;
      const ed = edit && c !== 'word' && c !== 'na28' ? `<button type="button" class="cmp-lk-e" data-lk="edit" data-c="${c}" aria-expanded="${LK.edit === c}" aria-label="${esc(LC.COND_LABEL[c])}を変える">${ICO('down', 16)}</button>` : '';
      return `<span class="cmp-lk-chip${on ? ' on' : ''}" data-chip="${c}">${main}${ed}</span>`;
    }
    const chipsHtml = (q) => `<div class="cmp-lk-chips" role="group" aria-label="条件">${LC.CONDS.map((c) => chipHtml(q, c, true)).join('')}</div>${LK.edit ? '<div class="cmp-lk-edit" data-lk-edit></div>' : ''}`;
    function scopeName(s, o) {
      if (s === 'here') return `この箇所（${o.short}）`;
      if (s === 'book') return `この書（${o.bookName}）`;
      if (s === 'author' && ix) { const a = LC.authorOf(ix, o.ref.book); if (a) return `この著者（${a.label}）`; }
      return LC.SCOPE_LABEL[s];
    }
    function scopesHtml(q, o) {
      const ot = env.isOT(o.ref.book);
      return `<div class="cmp-lk-scopes"><span class="cmp-lk-sl">範囲</span><div class="cmp-lk-chips" role="group" aria-label="範囲">${LC.SCOPES.filter((s) => !ot || s === 'nt').map((s) => `<span class="cmp-lk-chip${q.scope === s ? ' on' : ''}"><button type="button" class="cmp-lk-t" data-lk="scope" data-c="${s}" aria-pressed="${q.scope === s}">${esc(scopeName(s, o))}</button></span>`).join('')}</div></div>`
        + `<p class="cmp-lk-note">使えるのは新約だけです${ot ? '。いま開いているのは旧約なので、範囲は「新約全体」だけを選べます' : ''}。</p>`;
    }
    /* 語のカード・語の詳細の中の入口。組み立てがまだなら空（できしだい env.redrawEntry で描き直す） */
    function entryChips(vid) {
      const q = drafts.get(vid);
      if (!q) return '';
      return `<div class="cmp-lk-chips cmp-lk-line" role="group" aria-label="この語の探し方">${['word', 'sense', 'role'].map((c) => chipHtml(q, c, false)).join('')}<span class="cmp-lk-chip is-scope">${esc(LC.SCOPE_LABEL[q.scope])}</span></div>`;
    }
    function prepareEntry(t) {
      if (!t || drafts.has(t.verseId)) return;
      draftOf(t).then((q) => { if (q) env.redrawEntry(t.verseId); });
    }
    function fillEntry(card) {
      const box = card.querySelector('[data-lk-entry]');
      const t = env.tokenOf(card.dataset.vid);
      if (!box || !t) return;
      const h = entryChips(t.verseId);
      if (!h) { prepareEntry(t); return; }
      if (box._h === h) return;   /* 選択のたびに呼ばれるので、変わっていなければ触らない（フォーカスを保つ） */
      box._h = h;
      box.dataset.vid = t.verseId;
      box.innerHTML = h + `<button type="button" class="cmp-btn" data-lk="run-token">${ICO('search', 16)}<span>この条件で調べる</span></button>`;
      box.hidden = false;
    }

    /* 条件を変える欄 */
    async function fillEdit(q) {
      const box = env.panel.querySelector('[data-lk-edit]');
      const c = LK.edit;
      if (!box || !c) return;
      const opt = (v, label, on, type) => `<label class="cmp-lk-o"><input type="${type}" name="cmp-lk-${c}" value="${esc(v)}"${on ? ' checked' : ''}><span>${esc(label)}</span></label>`;
      let h = '';
      if (c === 'form') {
        const F = Object.assign({ class: LABELS.pos }, CD.MORPH_JA);
        h = LC.FORM_KEYS.map((k) => `<label class="cmp-lk-f"><span>${FORM_NAME[k]}</span><select data-lk-form="${k}"><option value="">問わない</option>${Object.entries(F[k]).map(([v, l]) => `<option value="${esc(v)}"${q.form && q.form[k] === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`).join('');
      } else if (c === 'role') {
        h = Object.entries(CD.SYN_ROLE_JA).map(([v, l]) => opt(v, l, q.role === v, 'radio')).join('') + '<p class="cmp-lk-note">本文データに役割の印のある語だけが対象です（印の無い語は推定しません）。</p>';
      } else {
        const alias = await dict.alias();
        const strong = q.sense ? q.sense.strong : CD.canonicalStrong(q.strong, alias);
        const lem = strong ? await dict.lemma(strong) : null;
        const senses = (lem && lem.senses) || [];
        if (!senses.length) h = '<p class="cmp-lk-note">この語には語義の割り当てがないため、この条件は使えません。</p>';
        else if (c === 'sense') h = senses.map((s) => opt(String(s.id), `${s.id}：${s.label}`, !!q.sense && q.sense.ids.includes(String(s.id)), 'checkbox')).join('') + '<p class="cmp-lk-note">2つ以上選ぶと、そのどれかに当たる語を探します。</p>';
        else {
          const ds = await domsOf(strong, senses.map((s) => s.id));
          h = ds.length ? ds.map((d) => opt(d.code, d.label, !!q.dom && q.dom.code === d.code, 'radio')).join('') + '<p class="cmp-lk-note">この語の語義が属する意味領域です。「語」を外すと、同じ領域のほかの語も探せます。</p>' : '<p class="cmp-lk-note">この語には意味領域の割り当てがないため、この条件は使えません。</p>';
        }
        if (box.isConnected) { box._strong = strong; box._senses = senses; }
      }
      if (box.isConnected && LK.edit === c) box.innerHTML = h;
    }
    async function editChange(el) {
      const box = el.closest('[data-lk-edit]');
      const c = LK.edit;
      const q = LC.clone(await current());
      const picked = [...box.querySelectorAll('input:checked')].map((x) => x.value);
      if (c === 'form') {
        q.form = {};
        box.querySelectorAll('[data-lk-form]').forEach((s) => { if (s.value) q.form[s.dataset.lkForm] = s.value; });
      } else if (c === 'role') q.role = picked[0] || null;
      else if (c === 'sense') q.sense = picked.length ? { strong: box._strong, ids: picked, label: picked.map((id) => (box._senses.find((s) => String(s.id) === id) || {}).label).filter(Boolean).join('／') } : null;
      else if (c === 'dom') q.dom = picked.length ? { code: picked[0], label: el.closest('label').textContent.trim() } : null;
      q.on[c] = LC.hasValue(q, c);
      if (c === 'sense' && q.on.sense) q.on.word = true;
      apply(q);
    }

    /* ───────── いまの探し方（結果の画面＝LK.q、組み立ての画面＝選んでいる語の下書き） ───────── */
    async function current() { return LK.view === 'result' ? LK.q : draftOf(env.selected()); }
    function apply(q) {
      if (LK.view === 'result') { LK.q = q; execute(true); return; }
      const t = env.selected();
      if (t) drafts.set(t.verseId, q);
      render();
      if (t) env.redrawEntry(t.verseId);
    }

    /* ───────── 実行 ───────── */
    async function start(q, { vid = null, dom = false } = {}) {
      LK.q = LC.clone(q); LK.origin = env.place(); LK.view = 'result'; LK.edit = ''; LK.hid = ''; LK.vid = vid; LK.scroll = 0; LK.res = null; LK.steps = [];
      env.enter();
      if (dom && LK.q.sense && !LK.q.dom) { const g = LK.gen, ds = await domsOf(LK.q.sense.strong, LK.q.sense.ids); if (g !== LK.gen) return; if (ds.length === 1) LK.q.dom = ds[0]; }
      await execute(false);
    }
    async function runToken(vid) {
      const q = await draftOf(env.tokenOf(vid));
      if (!q) { env.toast('語義のデータを読み込めませんでした。接続を確かめて、もう一度お試しください。'); return; }
      return start(q, { vid, dom: true });
    }
    async function execute(edited) {
      const g = ++LK.gen;
      LK.busy = !ix; LK.err = ''; LK.shown = PAGE;
      if (LK.busy) render();
      await ensureIndex();
      if (g !== LK.gen) return;
      LK.busy = false;
      if (!ix) { LK.res = null; LK.steps = []; LK.err = env.offline() ? 'オフラインのため、調べられません。接続してから、もう一度お試しください。' : '調べるためのデータを読み込めませんでした。もう一度お試しください。'; render(); return; }
      const u = LC.usable(ix, LK.q, LK.origin.ref);
      if (!u.ok) { LK.err = u.reason; LK.res = null; LK.steps = []; render(); return; }
      LK.res = LC.run(ix, LK.q, LK.origin.ref);
      LK.steps = LC.ladder(ix, LK.q, LK.origin.ref);
      const r = LC.remember(list, LK.q, Date.now(), edited ? LK.hid : '');
      list = r.list; LK.hid = r.id;
      save();
      env.loadRecords(LK.origin).then(() => { if (g === LK.gen) markRecords(); });
      render();
    }

    /* ───────── 結果 ───────── */
    const rowRef = (r) => ({ book: r.book, ch: r.ch, from: r.v, to: r.v });
    const recordRow = (r) => CD.searchRow({ book: LK.origin.ref.book, ch: LK.origin.ch, verse: LK.origin.verse }, `${r.book} ${r.ch}:${r.v}`, '調べる「' + LC.summary(LK.q, LABELS) + '」');
    function recBtn(r, k) {
      const st = env.recordState(LK.origin, recordRow(r));   /* 'done'｜'ready'｜'wait'｜'error' */
      const label = { done: '記録しました', ready: '＋ 記録する', wait: '記録を確認中…', error: '記録を読み込めません' }[st];
      return `<button type="button" class="cmp-coll-add" data-lk="rec" data-k="${k}"${st === 'ready' ? '' : ' disabled'}>${label}</button>`;
    }
    function rowHtml(r, k) {
      const o = LK.origin;
      const here = r.book === o.ref.book && r.ch === o.ch && r.v === o.verse;
      const cand = r.hits.some((h) => h.cand);
      return `<li class="cmp-lk-r" data-k="${k}"><div class="cmp-lk-rh"><b class="cmp-lk-ref">${esc(env.placeName(rowRef(r)))}</b>${here ? '<span class="cmp-badge">元の節</span>' : ''}${cand ? `<span class="cmp-badge is-cand" title="${esc(CD.SENSE_CANDIDATES_NOTE)}">候補を含む</span>` : ''}</div>`
        + `<p class="cmp-lk-gk" lang="grc" data-gk="${k}"></p><p class="cmp-lk-ja" data-ja="${k}"></p>`
        + `<div class="cmp-lk-ra"><button type="button" class="cmp-btn" data-lk="open" data-k="${k}">1節ずつ比べる</button>${recBtn(r, k)}</div></li>`;
    }
    /* 節の本文（ギリシャ語は当たった語に印、口語訳）を後から埋める */
    function fillRows(box, from, to) {
      const g = LK.gen;
      for (let k = from; k < to; k++) {
        const r = LK.res.verses[k];
        const gk = box.querySelector(`[data-gk="${k}"]`), ja = box.querySelector(`[data-ja="${k}"]`);
        getJson(`/assets/data/lookup/text/${r.book}.json`).then((d) => {
          if (g !== LK.gen || !gk.isConnected) return;
          const s = d && d[r.ch] && d[r.ch][r.v];
          if (!s) { gk.textContent = '本文を読み込めませんでした。'; gk.removeAttribute('lang'); return; }
          const hit = new Map(r.hits.map((h) => [h.i, h.cand]));
          gk.innerHTML = s.split(' ').map((w, i) => (hit.has(i + 1) ? `<mark class="cmp-lk-hit${hit.get(i + 1) ? ' is-cand' : ''}">${esc(w)}</mark>` : esc(w))).join(' ');
        });
        getJson(`/translations/JA1955/${r.book}/${r.ch}.json`).then((d) => {
          if (g !== LK.gen || !ja.isConnected) return;
          const s = d && d.verses ? d.verses[String(r.v)] : '';
          if (s) ja.textContent = s; else ja.remove();
        });
      }
    }
    function markRecords() {
      if (LK.view !== 'result' || !LK.res) return;
      env.panel.querySelectorAll('[data-lk="rec"]').forEach((b) => { b.outerHTML = recBtn(LK.res.verses[Number(b.dataset.k)], Number(b.dataset.k)); });
    }
    const countText = (c, t) => `${n(c)}節${t ? `（${n(t)}語）` : ''}`;
    function ladderHtml() {
      if (!LK.steps.length) return '';
      return `<section class="cmp-lk-ladder" aria-label="緩め方"><h3>緩める</h3><p class="cmp-lk-note">上から順に重ねて緩めたときの件数です。押すと、その段まで緩めます。</p><ol>${LK.steps.map((s, i) => `<li><button type="button" class="cmp-lk-step" data-lk="step" data-k="${i}"><span>${i ? 'さらに' : ''}${s.kind === 'off' ? `${esc(LC.COND_LABEL[s.key])}を外す` : `範囲を${esc(scopeName(s.key, LK.origin))}に広げる`}</span><b>${countText(s.count, s.tokens)}</b></button></li>`).join('')}</ol></section>`;
    }
    function resultHtml() {
      const q = LK.q, o = LK.origin, it = list.find((x) => x.id === LK.hid);
      let h = `<div class="cmp-lk-top"><button type="button" class="cmp-btn" data-lk="back">← ${esc(o.label)}へ戻る</button><button type="button" class="cmp-lk-link" data-lk="home">探し方の一覧</button></div>`
        + chipsHtml(q) + scopesHtml(q, o)
        + (q.on.role ? '<p class="cmp-lk-note">役割は、本文データに印のある語だけを数えます。</p>' : '');
      if (LK.busy) return h + '<p class="cmp-lk-count" role="status">調べています…</p>';
      if (LK.err) return h + `<p class="cmp-lk-err" role="status">${esc(LK.err)}</p>${ix ? '' : '<button type="button" class="cmp-btn" data-lk="retry">もう一度</button>'}`;
      if (!LK.res) return h;
      const R = LK.res;
      h += `<div class="cmp-lk-head"><p class="cmp-lk-count" role="status"><b>${countText(R.count, R.tokens)}</b></p>${it ? `<button type="button" class="cmp-btn${it.pin ? ' on' : ''}" data-lk="pin" data-id="${esc(it.id)}" aria-pressed="${it.pin}">${ICO('pin', 16)}<span>${it.pin ? '保存済み' : 'この探し方を保存'}</span></button>` : ''}</div>`
        + (R.cands ? `<p class="cmp-lk-note">うち${n(R.cands)}語は、語義の候補が複数ある語です（点線の印）。${esc(CD.SENSE_CANDIDATES_NOTE)}</p>` : '')
        + ladderHtml()
        + `<details class="cmp-lk-fx"><summary>検索式を見る</summary><pre>${esc(LC.formula(ix, q, o.ref))}</pre></details>`;
      if (R.count) h += `<p class="cmp-lk-note">「＋ 記録する」を押すと、元の箇所（${esc(o.bookName)} ${o.ch}:${o.verse}）の記録に入ります。</p>`;
      h += R.count ? `<ol class="cmp-lk-rows">${R.verses.slice(0, LK.shown).map(rowHtml).join('')}</ol>${moreHtml()}` : '<p class="cmp-lk-err">この条件に当たる節はありません。</p>';
      return h + (q.on.dom ? env.domCredit() : '');
    }
    const moreHtml = () => (LK.res.count > LK.shown ? `<button type="button" class="cmp-btn cmp-lk-more" data-lk="more">続きを見る（残り${n(LK.res.count - LK.shown)}節）</button>` : '');

    /* ───────── 組み立てと一覧 ───────── */
    function itemHtml(x) {
      const o = env.place();
      const bad = x.q.scope !== 'nt' && env.isOT(o.ref.book);
      const sum = LC.summary(x.q, LABELS);
      const name = LK.rename === x.id
        ? `<form class="cmp-lk-name" data-lk-name="${esc(x.id)}"><input type="text" maxlength="60" value="${esc(x.name)}" aria-label="探し方の名前" placeholder="名前（空なら条件を表示）"><button type="submit" class="cmp-btn">決める</button></form>`
        : `<button type="button" class="cmp-lk-run" data-lk="run-item" data-id="${esc(x.id)}">${x.name ? `<b>${esc(x.name)}</b>` : ''}<span${x.name ? ' class="cmp-lk-sub"' : ''}>${esc(sum)}</span></button>`;
      return `<li class="cmp-lk-item">${name}<div class="cmp-lk-ia"><span class="cmp-lk-only">新約のみ</span>`
        + `<button type="button" class="cmp-lk-link" data-lk="pin" data-id="${esc(x.id)}">${x.pin ? '保存をやめる' : '保存する'}</button>`
        + (x.pin ? `<button type="button" class="cmp-lk-link" data-lk="rename" data-id="${esc(x.id)}">名前</button>` : `<button type="button" class="cmp-lk-link" data-lk="del" data-id="${esc(x.id)}">消す</button>`) + '</div>'
        + (bad ? `<p class="cmp-lk-note">旧約の箇所では、範囲「${esc(LC.SCOPE_LABEL[x.q.scope])}」は使えません。押すと「新約全体」で調べます。</p>` : '') + '</li>';
    }
    function homeHtml(q) {
      const o = env.place(), t = env.selected();
      const word = t && t.lemma ? t.lemma : '';
      const pins = list.filter((x) => x.pin), hist = list.filter((x) => !x.pin);
      const ot = env.isOT(o.ref.book);
      const back = LK.q && LK.origin && LK.res ? '<button type="button" class="cmp-lk-link" data-lk="results">さきほどの結果を開く</button>' : '';
      return `<h2 class="cmp-lookup-h">調べる</h2>
        <dl class="cmp-lookup-ctx"><dt>箇所</dt><dd>${esc(o.label)}</dd><dt>語</dt><dd>${word ? `<span lang="grc">${esc(word)}</span>（${Number(t.verse)}節）` : '選んでいません'}</dd></dl>${back}`
        + (q ? chipsHtml(q) + scopesHtml(q, o) + `<button type="button" class="cmp-btn cmp-btn-primary cmp-lk-go" data-lk="run-sel"${LC.activeConds(q).length ? '' : ' disabled'}>${ICO('search', 18)}<span>この条件で調べる</span></button>${LC.activeConds(q).length ? '' : '<p class="cmp-lk-note">条件がすべて外れています。1つ以上選んでください。</p>'}`
          : `<p class="cmp-lookup-note">${ot ? '旧約の本文からは、語の探し方を組み立てられません（語の索引と語義は新約だけです）。自由検索と保存した探し方は、新約全体を範囲にして使えます。' : word && failed !== t.verseId ? '組み立てています…' : word ? '語義のデータを読み込めなかったため、この語の探し方を組み立てられません。接続を確かめてください。' : '本文の語を押してから切り替えると、その語の探し方が組み立てられます。'}</p>`)
        + `<section class="cmp-lk-sec"><h3>保存した探し方</h3>${pins.length ? `<ul class="cmp-lk-items">${pins.map(itemHtml).join('')}</ul>` : '<p class="cmp-lk-note">まだありません。結果の「この探し方を保存」か、下の「最近の探し方」から保存できます。</p>'}</section>`
        + (hist.length ? `<section class="cmp-lk-sec"><h3>最近の探し方</h3><ul class="cmp-lk-items">${hist.map(itemHtml).join('')}</ul></section>` : '')
        + '<p class="cmp-lk-note">探し方はこの端末にだけ保存されます。箇所を変えると、範囲は新しい箇所に合わせて当て直されます。</p>'
        + `<section class="cmp-lk-sec"><h3>自由検索</h3><form class="cmp-lk-find" data-lk-find><input type="search" value="${esc(LK.text)}" aria-label="自由検索" placeholder="λόγος・愛・G26" autocapitalize="off" autocorrect="off" spellcheck="false"><button type="submit" class="cmp-btn">探す</button></form><p class="cmp-lk-note">ギリシャ語の見出し語、日本語の語義、Strong 番号から語を選べます（新約のみ）。</p><div data-lk-sugg></div></section>`
        + `<section class="cmp-lk-sec"><h3>Greekn</h3><button type="button" class="cmp-btn cmp-search-b" data-act="search" title="${esc(env.searchTitle())}">${env.searchIcon}<span>${word ? 'この語を Greekn で検索' : 'Greekn で検索'}</span></button><p class="cmp-lookup-note">語句の並びや七十人訳は、Greekn で検索できます。検索の画面から、この箇所へ戻れます。</p></section>`;
    }
    let sugg = [];
    async function find(text) {
      LK.find = text;
      const box = env.panel.querySelector('[data-lk-sugg]');
      if (!box) return;
      if (!text.trim()) { box.innerHTML = ''; return; }
      box.innerHTML = '<p class="cmp-lk-note" role="status">探しています…</p>';
      const [, entries] = await Promise.all([ensureIndex(), dict.index()]);
      if (!box.isConnected || LK.find !== text) return;
      if (!ix || !entries) { box.innerHTML = '<p class="cmp-lk-err" role="status">データを読み込めませんでした。接続を確かめて、もう一度お試しください。</p>'; return; }
      sugg = LC.suggest(ix, entries, text);
      box.innerHTML = sugg.length
        ? `<ul class="cmp-lk-items">${sugg.map((x, k) => `<li class="cmp-lk-item"><button type="button" class="cmp-lk-run" data-lk="run-sugg" data-k="${k}"><span><span lang="grc">${esc(x.lemma)}</span>${x.sense ? `　語義 ${esc(x.sense.ids[0])}：${esc(x.sense.label)}` : `　${esc(x.strong)}`}</span></button></li>`).join('')}</ul>`
        : '<p class="cmp-lk-note" role="status">当たる語がありません。ギリシャ語は見出し語の形で入れてください。活用形や語句は Greekn で検索できます。</p>';
    }

    /* ───────── 描画 ───────── */
    /* 元の箇所がまだ有効か：いまその箇所にいるか、結果から開いた節にいて戻る先に残っているあいだ */
    function syncOrigin() {
      if (LK.view !== 'result' || !LK.origin) return;
      const now = env.place();
      if (now.key === LK.origin.key && now.sel && now.sel !== LK.origin.sel) { LK.view = 'home'; LK.edit = ''; return; }   /* 本文で別の語を選んでから来た：その語の組み立てを出す（前の結果は「さきほどの結果を開く」から） */
      if (now.key === LK.origin.key || env.backKeys().includes(LK.origin.key)) return;
      LK.view = 'home'; LK.q = null; LK.res = null; LK.origin = null; LK.edit = '';
    }
    let failed = '';   /* 組み立てられなかった語（語義のデータが読めない） */
    function render() {
      if (!env.isOn()) return;
      syncOrigin();
      const p = env.panel;
      const t = env.selected();
      const q = LK.view === 'result' ? LK.q : t ? drafts.get(t.verseId) || null : null;
      if (LK.view === 'home' && t && !q && failed !== t.verseId) draftOf(t).then((d) => { failed = d ? '' : t.verseId; if (LK.view === 'home') render(); });
      const a = p.contains(document.activeElement) ? document.activeElement.dataset : null;
      const sel = a && a.lk ? `[data-lk="${a.lk}"]${a.c ? `[data-c="${a.c}"]` : ''}${a.id ? `[data-id="${CSS.escape(a.id)}"]` : ''}` : '';
      const top = p.dataset.view === LK.view ? p.scrollTop : LK.view === 'result' ? LK.scroll : 0;
      p.dataset.view = LK.view;
      p.innerHTML = `<div class="cmp-lookup-in">${LK.view === 'result' ? resultHtml() : homeHtml(q)}</div>`;
      if (LK.view === 'result' && LK.res) fillRows(p, 0, Math.min(LK.shown, LK.res.count));
      if (LK.edit && q) fillEdit(q);
      if (LK.view === 'home' && LK.find) find(LK.find);
      p.scrollTop = top;
      if (sel) { const b = p.querySelector(sel); if (b) b.focus({ preventScroll: true }); }
      if (LK.rename) { const i = p.querySelector('[data-lk-name] input'); if (i) i.focus({ preventScroll: true }); }
    }
    /* 本文へ切り替えるとき（結果の位置を控える。切り替えて戻っても同じ所から読める） */
    function hide() { if (!env.panel.dataset.view) return; if (LK.view === 'result') LK.scroll = env.panel.scrollTop; env.panel.dataset.view = ''; env.panel.innerHTML = ''; }

    async function act(b) {
      const a = b.dataset.lk, k = Number(b.dataset.k), it = list.find((x) => x.id === b.dataset.id);
      const entry = b.closest('[data-lk-entry]');
      if (entry) {   /* 語のカード・語の詳細の中 */
        const vid = entry.dataset.vid;
        if (a === 'run-token') return runToken(vid);
        if (a === 'toggle' && drafts.has(vid)) {
          drafts.set(vid, LC.toggle(drafts.get(vid), b.dataset.c));
          env.redrawEntry(vid);
          const f = [...document.querySelectorAll(`[data-lk-entry][data-vid="${CSS.escape(vid)}"] [data-c="${b.dataset.c}"]`)].find((x) => x.offsetParent);
          if (f) f.focus({ preventScroll: true });
        }
        return;
      }
      if (a === 'toggle') return apply(LC.toggle(await current(), b.dataset.c));
      if (a === 'scope') return apply(Object.assign(LC.clone(await current()), { scope: b.dataset.c }));
      if (a === 'edit') { LK.edit = LK.edit === b.dataset.c ? '' : b.dataset.c; return render(); }
      if (a === 'run-sel') { const t = env.selected(); return t && runToken(t.verseId); }
      if (a === 'run-sugg') { const x = sugg[k]; return x && start(LC.fromWord(x.lemma, x.strong, x.sense), { dom: true }); }
      if (a === 'run-item' && it) return start(env.isOT(env.place().ref.book) ? Object.assign(LC.clone(it.q), { scope: 'nt' }) : it.q);
      if (a === 'retry') return execute(true);
      if (a === 'step') { LK.q = LC.clone(LK.steps[k].q); return execute(true); }
      if (a === 'home') { LK.scroll = env.panel.scrollTop; LK.view = 'home'; LK.edit = ''; return render(); }
      if (a === 'results') {
        /* 結果は調べ始めた箇所のもの。別の箇所へ移っていたら、いまの箇所で当て直す */
        LK.view = 'result'; LK.edit = '';
        if (env.place().key === LK.origin.key) LK.origin = env.place();   /* 選んでいる語・節（戻り先と記録の起点）は、いまのものにする */
        if (env.place().key !== LK.origin.key && !env.backKeys().includes(LK.origin.key)) return start(LK.q);
        return render();
      }
      if (a === 'back') return env.back(LK.origin);
      if (a === 'open') { LK.scroll = env.panel.scrollTop; return env.open(LK.res.verses[k], LK.origin); }
      if (a === 'more') {
        const from = LK.shown;
        LK.shown = Math.min(LK.res.count, LK.shown + PAGE);
        env.panel.querySelector('.cmp-lk-rows').insertAdjacentHTML('beforeend', LK.res.verses.slice(from, LK.shown).map((r, i) => rowHtml(r, from + i)).join(''));
        b.outerHTML = moreHtml();
        fillRows(env.panel, from, LK.shown);
        const f = env.panel.querySelector(`.cmp-lk-r[data-k="${from}"] [data-lk="open"]`);
        if (f) f.focus({ preventScroll: true });
        return;
      }
      if (a === 'rec') { b.disabled = true; await env.record(recordRow(LK.res.verses[k]), env.placeName(rowRef(LK.res.verses[k])), LK.origin); return markRecords(); }
      if (a === 'pin' && it) {
        it.pin = !it.pin;
        if (!it.pin) it.name = '';
        env.toast(save() ? (it.pin ? '探し方を保存しました。「調べる」の一覧からいつでも使えます。' : '探し方の保存をやめました。') : 'この端末に保存できませんでした。');
        return render();
      }
      if (a === 'rename') { LK.rename = b.dataset.id; return render(); }
      if (a === 'del') { list = list.filter((x) => x !== it); save(); return render(); }
    }
    env.panel.addEventListener('click', (e) => { const b = e.target.closest('[data-lk]'); if (b && !b.disabled) act(b); });
    env.panel.addEventListener('change', (e) => { if (e.target.closest('[data-lk-edit]')) editChange(e.target); });
    env.panel.addEventListener('input', (e) => { if (e.target.closest('[data-lk-find]')) LK.text = e.target.value; });   /* 打ちかけの文字は、描き直しても残す */
    env.panel.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = e.target.querySelector('input').value;
      if (e.target.matches('[data-lk-find]')) { find(v); return; }
      const it = list.find((x) => x.id === e.target.dataset.lkName);
      if (it) { it.name = v.trim().slice(0, 60); save(); }
      LK.rename = '';
      render();
    });
    return { render, hide, act, entryChips, prepareEntry, fillEntry, runToken, markRecords, state: LK, list: () => list };
  }
  window.CompareLookup = { create };
})();
