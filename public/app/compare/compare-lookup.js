/*
 * compare-lookup.js — FishGate の「調べる」側の画面（キュー #739）
 *
 * 照合・件数・履歴の形は lookup-core.js（DOM なし）、ここは描画と操作だけ。箇所の移動・語の選択・記録は compare-page.js が env で渡す
 * （この画面から箇所の状態を直接は変えない）。
 *
 * 入口は3つで、どれも同じ探し方（q）を同じ run へ渡す：
 *   1. 語のカード・語の詳細：その語から組み立てた条件のチップ（entryHtml）と「調べる」
 *   2. 「調べる」側：選んでいる語の組み立て、保存した探し方・最近の探し方、自由検索
 *      スマホ幅（#903）に「検索」タブは無い。語を探す欄・「条件を組み立てる」・保存した探し方・最近の探し方は辞書タブの上部（toolsHtml）、
 *      語からの入口は開いた語の中の「この語の用例を調べる」（entryHtml）。結果・組み立ての画面は、辞書タブの中身と入れ替わって出る
 *   3. 結果の画面：チップを外す・変える、範囲を替える、緩め方の階段
 *   4. 自由な組み立て（#742、LK.view＝'build'）：空の探し方（LK.build）から「何を・どの範囲で・どう並べる」を選ぶ
 * 条件は、チップと検索式のどちらからでも変えられる（#749）。「または」「ではない」を含む形（q.expr）は、入れ子のチップで出す。
 * 関係の条件（#750）：語のカードでは、その語が実際に持つ関係から候補を3件まで出し、1件目を最初から入れる。変える欄（relFormHtml）は、
 * ふつうのチップと入れ子のチップで同じもの。関係の索引（lookup/rel/<書>.json）は、カードでは開いている書だけ、調べるときに全部を取る。
 * 主語と、相手の語・前置詞句・補語のどれか1つは、同時に指定できる（#751、q.rel と q.rel2）。節の肯定・否定（q.pol）も条件にできる。節検索だけの画面は無く、どれも語のカードから始まる条件のチップ。
 * 元の箇所（LK.origin）：調べ始めた箇所。結果の節を開いても変わらず、範囲（この箇所／この書／この著者）と記録の起点は元の箇所のまま。
 * 保存した探し方は、アカウント（表 saved_lookups、#752）と、この端末の控え（localStorage の prep_lookup_v1）。最近の探し方は端末だけ。聖書の本文は保存しない（条件だけ）。
 *   表がまだ無い（SQL の実行前）・つながらないときは、端末の控えだけで従来どおり動き、次に開いたときに合わせる（合わせ方は LookupCore.mergeSaved）。
 * 当て直し（#752）：保存した探し方の中心の語だけを、選んでいる語に替えて実行する。元の保存は変えない。
 * 検索式は、コピーして外へ持ち出し、貼り付けて始められる（#752）。読めない式は、書き換えるとき（#749）と同じ形で止める。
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
    const LK = { peek: null, condOpen: false, fold: '', more: '', view: 'home', q: null, origin: null, res: null, steps: [], cover: null, edit: '', shown: PAGE, busy: false, err: '', hid: '', gen: 0, find: '', text: '', rename: '', sel: null, add: null, xtext: '', xfind: '', xword: null, cands: [], rtext: '', rfind: '', fx: null, fxOpen: false, scroll: 0, vid: null, build: null, buildSel: null, fromBuild: false, rows: [], only: null, wtext: '', wfind: '', from: null, no: null, px: null, pxOpen: false };
    const drafts = new Map();   /* verseId → 組み立てた探し方（語の詳細と「調べる」側で同じものを使う） */
    let homeTop = null;   /* 組み立ての画面で読んでいた位置（スマホ幅） */
    let tools = null;   /* #903（スマホ幅）：辞書タブの上部（辞書の面を描くたびに mount で受け取る） */
    /* 一覧（LK.view＝'home'）を出している要素。スマホ幅は辞書タブの上部、PC は「調べる」の面 */
    const homeEl = () => (env.isMobile() ? tools : env.panel);
    const homeShown = () => LK.view === 'home' && (env.isMobile() ? env.dictOn() && !!tools && tools.isConnected : env.isOn());
    const relCands = new Map();   /* verseId → その語の関係の候補（#750） */
    let ix = null, ixP = null, relP = null, list = [], away = [], gone = [], joined = '', owner = '';   /* away＝別のアカウントの控え、gone＝消したことをまだ伝えていない行、joined＝合わせたことのあるアカウント */
    load();

    function load() {
      let d = null;
      try { d = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (_) { /* 読めなければ空から */ }
      d = d || {};
      list = LC.cleanList(d.list); away = LC.cleanList(d.away);
      gone = (Array.isArray(d.gone) ? d.gone : []).filter((g) => g && typeof g.id === 'string' && typeof g.u === 'string');
      joined = typeof d.joined === 'string' ? d.joined : '';
    }
    function save() { try { localStorage.setItem(STORE, JSON.stringify(Object.assign({ v: 1, list }, away.length ? { away } : {}, gone.length ? { gone } : {}, joined ? { joined } : {}))); return true; } catch (_) { return false; } }

    /* ───────── 保存した探し方のアカウント保存（#752） ───────── */
    let dest = 'wait', syncing = false, again = false, syncAt = 0;   /* dest：'wait'｜'account'｜'local'（表がまだ無い）｜'error' */
    let seen = '';   /* いま画面に出ている一覧 */
    const shownKey = () => JSON.stringify(LC.pins(list).map((x) => [x.id, x.name]).concat(list.filter((x) => !x.pin).map((x) => x.id)));
    const uid = () => { const A = env.account(), u = A && A.user && A.user(); return u ? u.id : ''; };
    /* 同じ端末で別のアカウントに替わったら、前のアカウントの控えは出さない（印の無い項目はそのまま） */
    function own() {
      const u = uid();
      if (u === owner) return;
      owner = u; dest = 'wait'; syncAt = 0;
      const all = [...list, ...away];
      list = all.filter((x) => !x.u || x.u === u); away = all.filter((x) => x.u && x.u !== u);
    }
    /* 保存をやめる・消すとき：アカウントの行も消す（伝えるまで控えておく） */
    function forget(it) {
      const g = { id: it.rid || LC.acctId(it.q), u: uid() };
      if (g.u) gone = [...gone.filter((x) => x.id !== g.id || x.u !== g.u), g].slice(-200);
      delete it.u; delete it.s; delete it.rid;
      return g;
    }
    async function syncOnce(A, u) {
      const rows = await A.savedLookups.list();
      if (uid() !== u) return;
      if (!rows) { dest = 'local'; gone = gone.filter((g) => g.u !== u); save(); return; }
      const first = joined !== u, m = LC.mergeSaved(list, gone, rows, u, first);
      const del = gone.filter((g) => g.u === u).map((g) => g.id), hit = rows.map((r) => r.id).filter((id) => del.includes(id));
      list = m.list;
      save();
      if (hit.length) await A.savedLookups.remove(hit);
      if (m.put.length) await A.savedLookups.put(m.put);
      gone = gone.filter((g) => g.u !== u || !del.includes(g.id));
      if (uid() === u) { LC.markSaved(list, m.put, u); joined = u; dest = 'account'; }
      save();
      if (first && m.fresh) env.toast(`この端末に保存していた探し方${m.fresh}件を、アカウントに入れました。`);
    }
    /* changed＝いま変えたので必ず合わせる。開いただけのときは30秒に1回まで */
    async function sync(changed) {
      const A = env.account(), u = uid();
      if (!u || !A.savedLookups) { dest = 'local'; return; }
      if (syncing) { again = again || !!changed; return; }
      if (!changed && Date.now() - syncAt < 30000) return;
      syncing = true; syncAt = Date.now();
      try { await syncOnce(A, u); } catch (_) { dest = 'error'; }
      syncing = false;
      if (again) { again = false; return sync(true); }
      if (!homeShown()) return;
      const p = homeEl(), f = document.activeElement;
      const d = p.querySelector('[data-lk-dest]');
      if (d) d.textContent = destNow();
      /* 一覧の中身が変わったときだけ描き直す（操作の途中でボタンを入れ替えない）。打っている途中も描き直さない */
      if (shownKey() !== seen && !LK.rename && !(p.contains(f) && f.matches('input, textarea, select'))) render();
    }
    const destText = () => ({
      wait: '保存した探し方の保存先を確かめています。',
      account: '保存した探し方は、アカウントに保存します。ほかの端末でも同じものを使えます。最近の探し方は、この端末にだけ残ります。',
      local: '探し方はこの端末にだけ保存されます。',
      error: 'いまはアカウントに保存できないため、保存した探し方はこの端末に置いています。次に開いたときに、もう一度アカウントに合わせます。',
    })[dest];

    /* スマホの辞書タブの上部には説明を置かない（#871・#903）。アカウントに保存できなかったことの知らせだけ出す */
    const destNow = () => (!env.isMobile() ? destText() : dest === 'error' && LC.pins(list).length ? destText() : '');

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
    /* 関係の索引（#750）。件数は全部の書がそろってから数える */
    const relUrl = (b) => `/assets/data/lookup/rel/${b}.json`;
    const NEG_URL = '/assets/data/lookup/neg.json';   /* 節の肯定・否定（#751）。27書で1ファイル */
    function ensureRel() {
      if (!relP) relP = Promise.all([getJson(NEG_URL), ...ix.bookKeys.map((b) => getJson(relUrl(b)).then((d) => [b, d]))]).then(([neg, ...a]) => { LC.attachNeg(ix, neg); const ok = LC.attachRel(ix, Object.fromEntries(a)); if (!ok || !ix.hasNeg) relP = null; return ok; });
      return relP;
    }
    /* 語が実際に持つ関係の候補（cands）と、動詞ならその節の肯定・否定（pol。決めないものは null）。相手の語は、その章の本文データから見出し語を引く。読めないときは null（候補なしとは分ける） */
    async function relCandsOf(t) {
      const chap = (c) => getJson(`/bible_data/nt/${t.book}/${c}.json`);
      const [raw, neg] = await Promise.all([getJson(relUrl(t.book)), t.class === 'verb' ? getJson(NEG_URL) : null]), toks = raw && await chap(Number(t.chapter));
      if (!toks) return null;
      const m = LC.relBook(raw), k = toks.findIndex((x) => x.verseId === t.verseId);
      if (k < 0) return null;
      const at = m.starts[Number(t.chapter) - 1] + k, names = new Map();
      for (const p of LC.relPlaces(m, at)) {
        const c = m.starts.filter((x) => x <= p).length, a = await chap(c), w = a && a[p - m.starts[c - 1]];
        if (w) names.set(p, w.lemma);
      }
      return { cands: LC.relCands(t, m, at, (p) => names.get(p) || ''), pol: (neg && neg[t.book] && LC.polAt(m, LC.negBook(neg[t.book]), at)) || null };
    }
    const domLabel = (d) => d.top.ja + (d.sub ? ' › ' + d.sub.ja : '');
    /* 語義（1つ以上）の意味の分類。1つに決まるときだけ返す（分かれるときは選ばない） */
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
        const { cands, pol } = (await relCandsOf(t)) || { cands: [], pol: null };
        if (!drafts.has(t.verseId)) { relCands.set(t.verseId, cands); drafts.set(t.verseId, LC.fromToken(t, { sense, rel: cands.length ? cands[0].rel : null, pol })); }
      }
      return drafts.get(t.verseId);
    }

    /* ───────── チップ ───────── */
    const EMPTY_LABEL = Object.assign({}, LC.COND_LABEL, { form: '品詞・形' });
    const isRelSlot = (c) => LC.SLOTS.includes(c);
    const condName = (q, c) => (LC.hasValue(q, c) ? LC.condText(q, c, LABELS) : LC.COND_LABEL[c]);
    /* ギリシャ語の部分に書体を当てる */
    const grk = (t) => esc(t).replace(/[\u0370-\u03FF\u1F00-\u1FFF][\u0300-\u036F\u0370-\u03FF\u1F00-\u1FFF]*/g, '<span lang="grc">$&</span>');
    const candsNow = () => { if (LK.view === 'result') return LK.cands; const t = LK.view === 'home' && env.selected(); return (t && relCands.get(t.verseId)) || []; };
    const sameRel = (a, b) => !!a && !!b && LC.relFormula(a) === LC.relFormula(b);
    const candTitle = (c) => (c.split ? '注記（subjref と frame の A0）が、この動詞の主語に違う語を指しています。両方を候補に出します。' : '');
    /* 関係のチップ（#750）。この箇所の候補と、変えた後の条件。押すと入り切り。主語と相手（相手の語・前置詞句・補語）は2つまで同時に入る（#751）。同じ側の候補は入れ替わる */
    function relChipsHtml(q, cands, edit) {
      const slots = LC.SLOTS.filter((s) => q[s]);
      const own = slots.filter((s) => !cands.some((c) => sameRel(c.rel, q[s]))).map((s) => ({ rel: q[s], own: s }));
      const open = (s) => `data-lk="edit" data-c="${s}" aria-expanded="${LK.edit === s}"`;
      const used = new Set();
      const h = [...own, ...cands].map((c) => {
        const s = c.own || slots.find((x) => sameRel(c.rel, q[x])) || '', on = !!s && q.on[s], k = cands.indexOf(c);
        const mine = edit && s && !used.has(s);
        if (mine) used.add(s);
        const adds = !on && LC.relsOf(q).some((x) => LC.pairable(x, c.rel));
        return `<span class="cmp-lk-chip${on ? ' on' : c.own ? '' : ' is-relcand'}${c.rel.not ? ' is-not' : ''}" data-chip="rel"><button type="button" class="cmp-lk-t" ${c.own ? `data-lk="toggle" data-c="${c.own}"` : `data-lk="rel-cand" data-c="${k}"`} aria-pressed="${on}" title="${esc(candTitle(c) || (on ? '押すとこの条件を外します' : adds ? '押すと、いまの関係と合わせて両方に当たる用例を探します' : '押すとこの条件を加えます'))}"><span>${on ? '' : '＋ '}${grk(LC.relChip(c.rel))}${c.split ? '（注記が分かれる）' : ''}</span></button>${mine ? `<button type="button" class="cmp-lk-e" ${open(s)} aria-label="関係を変える">${ICO('down', 16)}</button>` : ''}</span>`;
      }).join('');
      if (!edit) return h;
      if (!slots.length) return h + `<button type="button" class="cmp-lk-chip is-none" ${open('rel')}>＋ ${cands.length ? 'ほかの関係' : '関係'}</button>`;
      /* 組にできる関係が1つ入っているときは、もう片方を足せる */
      const p = !q.rel2 && q.on.rel ? LC.partners(q.rel) : [];
      return h + (p.length ? `<button type="button" class="cmp-lk-chip is-none" ${open('rel2')}>＋ ${p[0] === 'subj' ? '主語も指定' : '相手の語・補語も指定'}</button>` : '');
    }
    function chipHtml(q, c, edit) {
      if (c === 'rel') return relChipsHtml(q, candsNow(), edit);
      if (c === 'pol' && !q.pol && q.form && q.form.class && q.form.class !== 'verb') return '';   /* 節の肯定・否定は動詞だけの条件 */
      if (c === 'rel2') return '';   /* 関係のチップの並びに入れてある */
      const on = !!q.on[c];
      const gk = c === 'word' ? ' lang="grc"' : '';
      if (!LC.hasValue(q, c)) return edit ? `<button type="button" class="cmp-lk-chip is-none" data-lk="edit" data-c="${c}" aria-expanded="${LK.edit === c}">＋ ${esc(EMPTY_LABEL[c])}</button>` : '';
      const main = `<button type="button" class="cmp-lk-t" data-lk="toggle" data-c="${c}" aria-pressed="${on}" title="${on ? '押すとこの条件を外します' : '押すとこの条件を加えます'}"><span${gk}>${on ? '' : '＋ '}${esc(condName(q, c))}</span></button>`;
      const ed = edit && (c !== 'word' || LK.view !== 'home') && c !== 'na28' ? `<button type="button" class="cmp-lk-e" data-lk="edit" data-c="${c}" aria-expanded="${LK.edit === c}" aria-label="${esc(LC.COND_LABEL[c])}を変える">${ICO('down', 16)}</button>` : '';
      return `<span class="cmp-lk-chip${on ? ' on' : ''}" data-chip="${c}">${main}${ed}</span>`;
    }
    const chipsHtml = (q) => (q.expr ? treeHtml(q) : `<div class="cmp-lk-chips" role="group" aria-label="条件">${LC.CONDS.map((c) => chipHtml(q, c, true)).join('')}</div>${LK.edit && LK.edit !== 'author' ? '<div class="cmp-lk-edit app-card" data-lk-edit></div>' : ''}`
      + (LC.activeConds(q).length ? '<button type="button" class="cmp-lk-link app-btn app-btn--sm" data-lk="x-tree">「または」「ではない」を使う</button>' : ''));

    /* ───────── 「または」「ではない」を含む条件のチップ（#749） ───────── */
    const OP_NAME = { and: 'かつ', or: 'または' };
    const atomHtml = (a) => (a.f === 'lemma' ? `<span lang="grc">${esc(a.v)}</span>` : grk(`${LC.FORM_KEYS.includes(a.f) ? FORM_NAME[a.f] + '：' : ''}${LC.atomText(a, LABELS)}`));
    const negText = (b) => (b.f === 'rel' ? 'この関係がない：' : 'ではない：');
    function nodeHtml(n, path) {
      const not = n.op === 'not', b = not ? n.arg : n, on = LK.sel === path;
      const neg = not ? `<b class="cmp-lk-neg">${negText(b)}</b>` : '';
      if (!b.args) return `<span class="cmp-lk-chip on${not ? ' is-not' : ''}"><button type="button" class="cmp-lk-t" data-lk="x-sel" data-p="${path}" aria-pressed="${on}">${neg}${atomHtml(b)}</button></span>`;
      return `<div class="cmp-lk-g${not ? ' is-not' : ''}" role="group" aria-label="${not ? 'ではない：' : ''}${OP_NAME[b.op]}のかたまり"><button type="button" class="cmp-lk-gh" data-lk="x-sel" data-p="${path}" aria-pressed="${on}">${neg}${b.op === 'and' ? '全部に当たる（かつ）' : 'どれかに当たる（または）'}</button><div class="cmp-lk-gb">`
        + b.args.map((a, i) => `${i ? `<span class="cmp-lk-op">${OP_NAME[b.op]}</span>` : ''}${nodeHtml(a, path === '' ? String(i) : `${path}.${i}`)}`).join('') + '</div></div>';
    }
    function actionsHtml(q) {
      const n = LK.sel === null ? null : LC.nodeAt(q.expr, LK.sel);
      if (!n) return '';
      const b = n.op === 'not' ? n.arg : n;
      const btn = (a, label) => `<button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="${a}">${label}</button>`;
      return `<div class="cmp-lk-acts" role="group" aria-label="選んだ条件の操作">`
        + btn('x-not', b.f === 'rel' ? (n.op === 'not' ? '「この関係がない」をやめる' : '「この関係がない」にする') : n.op === 'not' ? '「ではない」をやめる' : '「ではない」にする')
        + btn('x-and', '「かつ」で足す') + btn('x-or', '「または」で足す')
        + (b.args ? btn('x-flip', `「${OP_NAME[b.op === 'and' ? 'or' : 'and']}」に替える`) : btn('x-set', '値を変える'))
        + btn('x-del', '消す') + '</div>';
    }
    function treeHtml(q) {
      return `<div class="cmp-lk-tree" role="group" aria-label="条件">${nodeHtml(q.expr, '')}</div>`
        + (LK.add ? '<div class="cmp-lk-edit app-card" data-lk-x></div>' : actionsHtml(q) || '<p class="cmp-lk-note">条件を押すと、「ではない」・足す・消すを選べます。</p>')
        + (LC.flatAtoms(q.expr) ? '<button type="button" class="cmp-lk-link app-btn app-btn--sm" data-lk="x-flat">かんたんな表示に戻す</button>' : '');
    }
    /* 足す・変える条件を選ぶ欄 */
    async function fillPick() {
      const box = env.panel.querySelector('[data-lk-x]'), add = LK.add;
      if (!box || !add) return;
      const F = add.field;
      const head = `<p class="cmp-lk-note">${add.kind === 'set' ? '値を変えます。' : `「${OP_NAME[add.kind]}」で足します。`}</p><label class="cmp-lk-f"><span>条件</span><select class="app-input app-input--sm" data-lk-xf>${['lemma', 'sense', ...LC.FORM_KEYS, 'role', 'rel', 'pol', 'dom', 'na28'].map((f) => `<option value="${f}"${f === F ? ' selected' : ''}>${LC.FIELD_NAME[f]}</option>`).join('')}</select></label><button type="button" class="cmp-lk-link app-btn app-btn--sm" data-lk="x-cancel">やめる</button>`;
      const vals = (map) => `<div class="cmp-lk-chips">${Object.entries(map).map(([v, l]) => `<span class="cmp-lk-chip"><button type="button" class="cmp-lk-t" data-lk="x-val" data-v="${esc(v)}">${esc(l)}</button></span>`).join('')}</div>`;
      let h = '';
      if (F === 'lemma' || F === 'sense') h = `<form class="cmp-lk-find" data-lk-xword><input class="app-input app-input--search" type="search" value="${esc(LK.xtext)}" aria-label="語を探す" placeholder="λόγος・愛・G26" autocapitalize="off" autocorrect="off" spellcheck="false"><button type="submit" class="cmp-btn app-btn app-btn--sm">探す</button></form><div data-lk-xsugg></div>`;
      else if (F === 'class') h = vals(LABELS.pos);
      else if (F === 'role') h = vals(LABELS.role);
      else if (F === 'rel') h = relFormHtml(add.rel, candsNow(), true) + (add.rel ? '<button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="x-rel">この関係にする</button>' : '');
      else if (F === 'pol') h = vals(LC.POL_LABEL) + `<p class="cmp-lk-note">${POL_NOTE}</p>`;
      else if (F === 'na28') h = vals({ '1': '本文の違いのある節' });
      else if (F === 'dom') h = domPickHtml(await dict.domains(), null) + '<button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="x-dom">この分類にする</button>';
      else h = vals(CD.MORPH_JA[F]);
      if (!box.isConnected || LK.add !== add) return;
      box.innerHTML = head + h;
      if ((F === 'lemma' || F === 'sense') && LK.xfind) findPick(LK.xfind);
      if (F === 'rel' && LK.rfind) findRel(LK.rfind);
    }

    /* ───────── 関係を変える欄（#750）。ふつうのチップ（LK.edit＝'rel'）と、入れ子のチップ（LK.add.field＝'rel'）で共通 ───────── */
    const REL_GROUP = [['動詞', ['obj', 'pp', 'subj', 'comp']], ['名詞・代名詞・形容詞', ['asSubj', 'asObj', 'asComp', 'gen', 'genOf', 'govBy', 'mod', 'ref']], ['前置詞', ['gov']], ['接続詞', ['sub', 'join']]];
    const PREPS = ['ἀνά', 'ἀντί', 'ἀπό', 'διά', 'εἰς', 'ἐκ', 'ἐν', 'ἐπί', 'κατά', 'μετά', 'παρά', 'περί', 'πρό', 'πρός', 'σύν', 'ὑπέρ', 'ὑπό'].map((x) => x.normalize('NFC'));
    const SRC_NOTE = {
      text: '主語は「本文」で数えます：同じ節に主語の語がある用例だけです。主語の語が無いのは欠けではありません（動詞の形だけで主語を表すことがあります）。',
      note: '主語は「注記のみ」で数えます：同じ節に主語の語が無く、注記から指す語が分かる定形の動詞だけです。',
      both: '主語は「両方（注記含む）」で数えます：同じ節に主語の語がある用例と、主語の語は無くても注記から指す語が分かる定形の動詞です。',
    };
    /* 関係ごとの、数えている範囲の説明 */
    const relNote = (r) => (r.rel === 'subj' ? SRC_NOTE[r.src]
      : r.rel === 'ref' ? '指す語の注記がある用例だけを数えます。'
        : r.rel === 'obj' ? '目的語と間接目的語をまとめて、格で分けて数えます（前置詞句は入りません）。構造の印が付いている用例だけです。'
          : r.rel === 'pp' ? '同じ節にある前置詞句を数えます。動詞の補語かどうかは決めていません。'
            : '構造の印が付いている用例だけを数えます（推定で補いません）。');
    const NOT_NOTE = '「この関係がない」は、構造に印が見つからない用例です。関係を決められない語は数えません。主語や指す語を指定したときは、それが分かる用例の中だけで数えます。';
    const POL_NOTE = '「否定」は、中心の動詞の節に否定の語（οὐ・μή・οὐδέ・οὐδείς など）が付いている用例、「肯定」は否定の語が無い用例です。疑問の οὐ・μή、「〜しないように」の μή、「AではなくB」のように語句だけにかかる否定は、どちらにも数えません。';
    /* only＝選べる関係の種類（2つ目の関係を選ぶとき。#751） */
    function relFormHtml(r, cands, tree, only) {
      const sel = (k, label, first, items, cur) => `<label class="cmp-lk-f"><span>${label}</span><select class="app-input app-input--sm" data-rl="${k}">${first === null ? '' : `<option value="">${first}</option>`}${items.map(([v, l]) => `<option value="${esc(String(v))}"${String(v) === String(cur === undefined ? '' : cur) ? ' selected' : ''}>${esc(String(l))}</option>`).join('')}</select></label>`;
      let h = tree && cands.length ? `<div class="cmp-lk-chips" role="group" aria-label="この箇所の関係">${cands.map((c, k) => `<span class="cmp-lk-chip${sameRel(c.rel, r) ? ' on' : ''}"><button type="button" class="cmp-lk-t" data-lk="rel-cand" data-c="${k}" aria-pressed="${sameRel(c.rel, r)}">${grk(LC.relChip(c.rel))}</button></span>`).join('')}</div>` : '';
      h += `<label class="cmp-lk-f"><span>関係</span><select class="app-input app-input--sm" data-rl="rel"><option value="">選ばない</option>${REL_GROUP.map(([g, a]) => [g, only ? a.filter((k) => only.includes(k)) : a]).filter(([, a]) => a.length).map(([g, a]) => `<optgroup label="${g}">${a.map((k) => `<option value="${k}"${r && r.rel === k ? ' selected' : ''}>${LC.REL[k].label}</option>`).join('')}</optgroup>`).join('')}</select></label>`;
      if (!r && only) return h + '<p class="cmp-lk-note">もう1つの関係を選ぶと、同じ動詞が両方を持つ用例だけを探します。</p>';
      if (!r) return h + '<p class="cmp-lk-note">語と、その周りの語との関係です。動詞の相手の語・主語、名詞に付く属格、前置詞が支配する語などから1つ選べます。</p>';
      const use = LC.REL[r.rel].use;
      if (use.includes('src')) h += `<fieldset class="cmp-lk-src"><legend>主語の出所</legend>${LC.SRCS.map((v) => `<label class="cmp-lk-o"><input type="radio" name="cmp-lk-src" data-rl="src" value="${v}"${r.src === v ? ' checked' : ''}><span>${LC.SRC_LABEL[v]}</span></label>`).join('')}</fieldset>`;
      if (use.includes('prep')) h += sel('prep', '前置詞', '問わない', [...new Set([...PREPS, ...(r.prep ? [r.prep] : [])])].map((x) => [x, x]), r.prep);
      if (use.includes('case')) h += sel('case', '格・形', '問わない', Object.entries(LC.REL_CASE_JA).filter(([k]) => r.rel === 'obj' || r.rel === 'comp' || !['clause', 'infinitive'].includes(k)), r.case);
      if (LC.canDist(r)) h += sel('dist', '距離', '問わない', [...new Set([1, 2, 3, 5, 10, ...(r.dist ? [r.dist] : [])])].sort((a, b) => a - b).map((x) => [x, `${x}語以内`]), r.dist) + sel('order', '順序', '問わない', [['before', '相手が前'], ['after', '相手が後']], r.order);
      if (use.includes('lemma')) {
        const hints = [...new Set(cands.filter((c) => c.rel.rel === r.rel && c.hint).map((c) => c.hint))].filter((x) => x !== r.lemma);
        const word = ({ govBy: '前置詞', asSubj: '動詞', asObj: '動詞', asComp: '動詞' })[r.rel] || '相手の見出し語';
        h += `<div class="cmp-lk-rw"><span>${word}：${r.lemma ? `<b lang="grc">${esc(r.lemma)}</b>` : '問わない'}</span>${r.lemma ? '<button type="button" class="cmp-lk-link app-btn app-btn--sm" data-lk="rel-any">問わない</button>' : ''}${hints.map((x) => `<button type="button" class="cmp-lk-link app-btn app-btn--sm" data-lk="rel-word" data-v="${esc(x)}">この箇所の「${grk(x)}」にする</button>`).join('')}</div>`
          + `<form class="cmp-lk-find" data-lk-rword><input class="app-input app-input--search" type="search" value="${esc(LK.rtext)}" aria-label="${word}を探す" placeholder="θεός・愛・G26" autocapitalize="off" autocorrect="off" spellcheck="false"><button type="submit" class="cmp-btn app-btn app-btn--sm">探す</button></form><div data-lk-rsugg></div>`;
      }
      if (!tree) h += `<label class="cmp-lk-o"><input type="checkbox" data-rl="not"${r.not ? ' checked' : ''}><span>この関係がない用例を探す</span></label>`;
      return h + `<p class="cmp-lk-note">${relNote(r)}${use.includes('dist') && !LC.canDist(r) ? '距離と順序は、出所が「本文」のときだけ使えます。' : ''}${!tree && r.not ? NOT_NOTE : ''}</p>`;
    }
    /* いま変えている関係と、その入れ替え */
    const inTree = () => !!LK.add && LK.add.field === 'rel';
    async function relChange(fn) {
      if (inTree()) { LK.add.rel = LC.cleanRel(fn(LK.add.rel ? Object.assign({}, LK.add.rel) : null)); return fillPick(); }
      const slot = isRelSlot(LK.edit) ? LK.edit : 'rel', q0 = await current(), r = LC.cleanRel(fn(q0[slot])), q = LC.putRel(q0, slot, r);
      LK.edit = (r && LC.slotOf(q, r)) || slot;   /* 主語が先に並ぶので、枠が入れ替わることがある。開いている欄は同じ関係を追う */
      return apply(q);
    }
    function relInput(el) {
      const k = el.dataset.rl, v = el.type === 'checkbox' ? el.checked : el.value;
      LK.rfind = ''; LK.rtext = '';
      /* 関係そのものを替えたら、相手・格などの指定は持ち越さない（意味が変わるため）。「ない」は保つ */
      return relChange((r) => (k === 'rel' ? (v ? { rel: v, not: !!r && r.not } : null) : Object.assign({}, r, { [k]: k === 'dist' ? Number(v) || 0 : v })));
    }
    async function findRel(text) {
      LK.rfind = text;
      await suggestInto('[data-lk-rsugg]', text, () => LK.rfind === text, 'rel-word', true);
    }
    async function findPick(text) {
      LK.xfind = text;
      const a = await suggestInto('[data-lk-xsugg]', text, () => LK.xfind === text, 'x-word');
      if (a) xsugg = a;
    }
    async function putAtom(atom) {
      const q = await current(), add = LK.add;
      if (!add || !q || !q.expr) return;
      apply(LC.withExpr(q, LC.editExpr(q.expr, add.path, add.kind, atom), { keep: true }));
    }
    /* 語を選んだ後。語義の欄では、語義まで選ぶ */
    async function pickWord(x) {
      const lemma = x.lemma.normalize('NFC');
      if (LK.add.field === 'lemma') return putAtom({ f: 'lemma', v: lemma, strong: x.strong });
      if (x.sense) return putAtom({ f: 'sense', strong: x.sense.strong, ids: x.sense.ids, label: x.sense.label });
      const lem = await dict.lemma(x.strong), box = env.panel.querySelector('[data-lk-xsugg]');
      if (!box) return;
      const senses = (lem && lem.senses) || [];
      LK.xword = { strong: x.strong, senses };
      box.innerHTML = senses.length ? `<ul class="cmp-lk-items">${senses.map((s, k) => `<li class="cmp-lk-item"><button type="button" class="cmp-lk-run" data-lk="x-sense" data-k="${k}"><span><span lang="grc">${esc(lemma)}</span>　語義 ${esc(String(s.id))}：${esc(s.label)}</span></button></li>`).join('')}</ul>` : '<p class="cmp-lk-note" role="status">この語には語義の記載がありません。</p>';
    }

    /* ───────── 検索式の欄（#749） ───────── */
    const fxErrHtml = (fx, tail) => (fx && fx.msg ? `<div class="cmp-lk-fxerr" role="alert"><p>${esc(fx.msg)}</p>${fx.end > fx.start ? `<pre>${esc(fx.text.slice(0, fx.start))}<mark>${esc(fx.text.slice(fx.start, fx.end))}</mark>${esc(fx.text.slice(fx.end))}</pre>` : ''}<p>${tail}</p></div>` : '');
    /* 読めない所を選んだ状態で止める */
    function showFxErr(sel, r) {
      render();
      const t = env.panel.querySelector(sel);
      if (t) { t.focus({ preventScroll: true }); t.setSelectionRange(r.start, r.end); env.panel.querySelector('.cmp-lk-fxerr').scrollIntoView({ block: 'nearest' }); }
    }
    const NO_DATA = 'データを読み込めないため、式を確かめられません。接続を確かめて、もう一度お試しください。';
    function fxHtml(q, o) {
      const now = LC.activeConds(q).length ? LC.formula(ix, q, o.ref) : '';
      const fx = LK.fx, text = fx ? fx.text : now;
      const bad = fxErrHtml(fx, '条件は書き換える前のままです。式を直して、もう一度「式を反映する」を押してください。');
      return `<details class="cmp-lk-fx"${LK.fxOpen || (fx && fx.msg) ? ' open' : ''}><summary>検索式を見る・書き換える</summary><form data-lk-fxform><textarea class="app-input" data-lk-fxt rows="${Math.min(10, Math.max(3, text.split('\n').length + 1))}" aria-label="検索式" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder='lemma = "λόγος" AND case = dative'>${esc(text)}</textarea>`
        + `<div class="cmp-lk-ra"><button type="submit" class="cmp-btn app-btn app-btn--sm">式を反映する</button><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="fx-reset">元に戻す</button><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="fx-copy">式をコピー</button></div></form>${bad}`
        + '<p class="cmp-lk-note">使えるのは AND・OR・NOT・括弧です。条件は1つの語にかかります（本文の違いだけは節にかかります）。clause = negative は否定の節、affirmative は肯定の節です。最後の IN の行は範囲です。例：(case = dative OR case = accusative) AND NOT lemma = "θεός"。関係は object(case = dative)、pp(prep = "εἰς", case = accusative)、subject(lemma = "θεός", source = text) のように書きます（source は text＝本文、note＝注記のみ、both＝両方）。同時に指定できる関係は2つまでです。</p></details>';
    }
    async function applyFormula(text) {
      const view = LK.view, q = await current();
      const [, entries, domains] = await Promise.all([ensureIndex(), dict.index(), dict.domains()]);
      if (LK.view !== view || !q) return;
      LK.fxOpen = true;
      if (!ix || !entries || !domains) { LK.fx = { text, msg: NO_DATA, start: 0, end: 0 }; return render(); }
      const r = LC.parse(text, { ix, entries, domains, origin: (view === 'result' ? LK.origin : env.place()).ref, prev: q, labels: LABELS });
      if (!r.ok) {
        LK.fx = { text, msg: r.message, start: r.start, end: r.end };
        return showFxErr('[data-lk-fxt]', r);
      }
      apply(r.q);
    }
    /* 外から貼り付けた式で始める（#752）。範囲の行が無ければ新約全体 */
    const pasteHtml = () => `<section class="cmp-lk-sec"><details class="cmp-lk-fx is-paste"${LK.pxOpen || (LK.px && LK.px.msg) ? ' open' : ''}><summary>検索式を貼り付けて調べる</summary><form data-lk-pxform><textarea class="app-input" data-lk-pxt rows="3" aria-label="貼り付ける検索式" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder='lemma = "λόγος" AND case = dative'>${esc(LK.px ? LK.px.text : '')}</textarea>`
      + `<div class="cmp-lk-ra"><button type="submit" class="cmp-btn app-btn app-btn--sm">この式で調べる</button><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="px-paste">クリップボードから貼り付け</button></div></form>${fxErrHtml(LK.px, '式を直して、もう一度「この式で調べる」を押してください。')}`
      + '<p class="cmp-lk-note">結果の画面の「検索式を見る・書き換える」でコピーした式を、メモや原稿から戻せます。最後の IN の行（範囲）が無い式は、新約全体で調べます。</p></details></section>';
    async function runPasted(text) {
      const [, entries, domains] = await Promise.all([ensureIndex(), dict.index(), dict.domains()]);
      if (LK.view !== 'home') return;
      LK.pxOpen = true;
      if (!ix || !entries || !domains) { LK.px = { text, msg: NO_DATA, start: 0, end: 0 }; return render(); }
      const r = LC.parse(text, { ix, entries, domains, origin: env.place().ref, prev: LC.blank('nt'), labels: LABELS });
      if (!r.ok) { LK.px = { text, msg: r.message, start: r.start, end: r.end }; return showFxErr('[data-lk-pxt]', r); }
      LK.px = null; LK.pxOpen = false;
      return start(r.q);
    }
    const clearPick = () => { LK.rtext = ''; LK.rfind = ''; LK.sel = null; LK.add = null; LK.xtext = ''; LK.xfind = ''; LK.fx = null; };
    const clearEdit = () => { LK.edit = ''; clearPick(); };
    const relNotes = (q) => { const a = q.expr ? LC.atomsOf(q.expr).filter((x) => x.f === 'rel') : LC.relsOf(q); return [...new Set(a.map(relNote))].concat(!q.expr && a.some((x) => x.not) ? NOT_NOTE : [], LC.polUsed(q) ? POL_NOTE : []).map((t) => `<p class="cmp-lk-note" data-lk-relnote>${t}</p>`).join(''); };
    const hasNotRel = (q) => JSON.stringify(q.expr).includes('"op":"not","arg":{"f":"rel"');
    const notNote = (q) => (q.expr && JSON.stringify(q.expr).includes('"op":"not"') ? '<p class="cmp-lk-note">「ではない」は1つの語にかかります（「その語が1つも無い節」という意味ではありません）。役割・語義・意味の分類の印が無い語は、「ではない」でも数えません。</p>' + (hasNotRel(q) ? `<p class="cmp-lk-note">${NOT_NOTE}</p>` : '') : '');
    /* q を渡すと、選んだ著者（#742）の名前を出す */
    function scopeName(s, o, q) {
      if (s === 'author' && q && q.author) return LC.scopeText(q);
      if (s === 'here') return `この箇所（${o.short}）`;
      if (s === 'book') return `この書（${o.bookName}）`;
      if (s === 'author' && ix) { const a = LC.authorOf(ix, o.ref.book); if (a) return `この著者（${a.label}）`; }
      return LC.SCOPE_LABEL[s];
    }
    /* 著者は押すと「この著者」、右の印で9つの著者から選べる（#742）。旧約の箇所には「この著者」が無いので、押すと選ぶ欄を開く */
    function scopesHtml(q, o) {
      const ot = env.isOT(o.ref.book);
      const chip = (s) => {
        const on = q.scope === s, pick = s === 'author';
        const main = `<button type="button" class="cmp-lk-t" data-lk="${pick && ot && !q.author ? 'edit' : 'scope'}" data-c="${s}" aria-pressed="${on}">${esc(pick && ot && !q.author ? '著者を選ぶ' : scopeName(s, o, q))}</button>`;
        return `<span class="cmp-lk-chip${on ? ' on' : ''}" data-chip="${s}">${main}${pick ? `<button type="button" class="cmp-lk-e" data-lk="edit" data-c="author" aria-expanded="${LK.edit === 'author'}" aria-label="著者を選ぶ">${ICO('down', 16)}</button>` : ''}</span>`;
      };
      return `<div class="cmp-lk-scopes"><span class="cmp-lk-sl">範囲</span><div class="cmp-lk-chips" role="group" aria-label="範囲">${LC.SCOPES.filter((s) => !ot || s === 'nt' || s === 'author').map(chip).join('')}</div></div>`
        + (LK.edit === 'author' ? '<div class="cmp-lk-edit app-card" data-lk-edit></div>' : '')
        + `<p class="cmp-lk-note">使えるのは新約だけです${ot ? '。いま開いているのは旧約なので、範囲は「新約全体」か、著者を選んで使います' : ''}。</p>`;
    }
    /* 並べ方（#742） */
    const showsHtml = (q) => `<div class="cmp-lk-scopes"><span class="cmp-lk-sl">並べ方</span><div class="cmp-lk-chips" role="group" aria-label="並べ方">${LC.SHOWS.map((s) => `<span class="cmp-lk-chip${LC.showOf(q) === s ? ' on' : ''}"><button type="button" class="cmp-lk-t" data-lk="show" data-c="${s}" aria-pressed="${LC.showOf(q) === s}">${s === 'dist' && (q.scope === 'here' || q.scope === 'book') ? '章ごとの数' : LC.SHOW_LABEL[s]}</button></span>`).join('')}</div></div>`;
    /* 探し方の日本語の文（#742）。チップより先に見せる */
    const sentence = (q, o) => LC.sentence(q, LABELS, q.scope === 'author' && q.author ? `${q.author.label}の書` : scopeName(q.scope, o, q));
    const sentenceHtml = (q, o) => `<p class="cmp-lk-say" data-lk-say>${esc(sentence(q, o) || 'まだ条件がありません。「何を」から1つ以上選んでください。')}</p>`;
    /* 語の詳細（語義のカード）の中の入口（#771）：条件のチップは並べず、「この条件で調べる」1つ。条件は、押した先の結果の画面で見せる。#903：スマホ幅は「この語の用例を調べる」 */
    const entryHtml = (vid) => `<button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="run-token" data-vid="${esc(vid)}">${ICO('search', 16)}<span>${env.isMobile() ? 'この語の用例を調べる' : 'この条件で調べる'}</span></button>`;

    /* 条件を変える欄 */
    async function fillEdit(q) {
      const box = env.panel.querySelector('[data-lk-edit]');
      const c = LK.edit;
      if (!box || !c) return;
      const opt = (v, label, on, type) => `<label class="cmp-lk-o"><input type="${type}" name="cmp-lk-${c}" value="${esc(v)}"${on ? ' checked' : ''}><span>${esc(label)}</span></label>`;
      let h = '';
      if (c === 'form') {
        const F = Object.assign({ class: LABELS.pos }, CD.MORPH_JA);
        h = LC.FORM_KEYS.map((k) => `<label class="cmp-lk-f"><span>${FORM_NAME[k]}</span><select class="app-input app-input--sm" data-lk-form="${k}"><option value="">問わない</option>${Object.entries(F[k]).map(([v, l]) => `<option value="${esc(v)}"${q.form && q.form[k] === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`).join('');
      } else if (c === 'role') {
        h = Object.entries(CD.SYN_ROLE_JA).map(([v, l]) => opt(v, l, q.role === v, 'radio')).join('') + '<p class="cmp-lk-note">本文データに役割の印のある語だけが対象です（印の無い語は推定しません）。</p>';
      } else if (isRelSlot(c)) {   /* 関係（#750）。2つ使うときは、組にできる種類だけ（#751） */
        const other = c === 'rel' ? 'rel2' : 'rel';
        h = relFormHtml(q[c], candsNow(), false, q.on[other] ? LC.partners(q[other]) : null);
      } else if (c === 'pol') {   /* 節の肯定・否定（#751） */
        h = Object.entries(LC.POL_LABEL).map(([v, l]) => opt(v, `${l}の節`, q.pol === v, 'radio')).join('') + `<p class="cmp-lk-note">${POL_NOTE}</p>`;
      } else if (c === 'word') {   /* 語を選ぶ（#742）。自由検索と同じ引き方 */
        h = `<form class="cmp-lk-find" data-lk-word><input class="app-input app-input--search" type="search" value="${esc(LK.wtext)}" aria-label="語を探す" placeholder="λόγος・愛・G26" autocapitalize="off" autocorrect="off" spellcheck="false"><button type="submit" class="cmp-btn app-btn app-btn--sm">探す</button></form><p class="cmp-lk-note">ギリシャ語の見出し語、日本語の語義、Strong 番号から選べます。</p><div data-lk-wsugg></div>`;
      } else if (c === 'author') {
        await ensureIndex();
        const ot = env.isOT((LK.view === 'result' ? LK.origin : env.place()).ref.book);
        h = ix ? (ot ? '' : opt('', 'いまの箇所の著者', q.scope === 'author' && !q.author, 'radio')) + ix.data.meta.authors.map((a) => opt(a.id, `${a.label}（${a.books.map(env.bookName).join('、')}）`, q.scope === 'author' && !!q.author && q.author.id === a.id, 'radio')).join('')
          : '<p class="cmp-lk-note" role="status">著者の一覧を読み込めませんでした。接続を確かめて、もう一度お試しください。</p>';
      } else if (c === 'sense' && !q.lemma) {
        h = '<p class="cmp-lk-note">語義は語ごとに分かれています。先に「語」を選んでください。</p>';
      } else {
        const alias = await dict.alias();
        const strong = q.sense ? q.sense.strong : CD.canonicalStrong(q.strong, alias);
        const lem = strong ? await dict.lemma(strong) : null;
        const senses = (lem && lem.senses) || [];
        if (c === 'sense') h = senses.length ? senses.map((s) => opt(String(s.id), `${s.id}：${s.label}`, !!q.sense && q.sense.ids.includes(String(s.id)), 'checkbox')).join('') + '<p class="cmp-lk-note">2つ以上選ぶと、そのどれかに当たる語を探します。</p>'
          : '<p class="cmp-lk-note">この語には語義の記載がないため、この条件は使えません。</p>';
        else {
          const ds = senses.length ? await domsOf(strong, senses.map((s) => s.id)) : [];
          if (q.lemma) h = ds.length ? ds.map((d) => opt(d.code, d.label, !!q.dom && !q.dom.all && q.dom.code === d.code, 'radio')).join('') + '<p class="cmp-lk-note">この語の語義が属する意味の分類です。「語」を外すと、同じ分類のほかの語も探せます。</p>' : '<p class="cmp-lk-note">この語には意味の分類の記載がありません。「語」を外すと、下で選んだ分類の語を探せます。</p>';
          h += domPickHtml(await dict.domains(), q.dom);
        }
        if (box.isConnected) { box._strong = strong; box._senses = senses; }
      }
      if (box.isConnected && LK.edit === c) { box.innerHTML = h; if (c === 'word' && LK.wfind) findWord(LK.wfind); if (isRelSlot(c) && LK.rfind) findRel(LK.rfind); }
    }
    /* 意味の分類を一覧から選ぶ（#742）。領域の全体か、その下位の1つ */
    function domPickHtml(data, dom) {
      if (!data || !data.domains) return '<p class="cmp-lk-note" role="status">意味の分類の一覧を読み込めませんでした。接続を確かめて、もう一度お試しください。</p>';
      const all = Object.entries(data.domains), top = dom ? dom.code.slice(0, 3) : '';
      const sel = (k, label, first, items, cur) => `<label class="cmp-lk-f"><span>${label}</span><select class="app-input app-input--sm" data-lk-dom="${k}"><option value="">${first}</option>${items.map(([c, l]) => `<option value="${esc(c)}"${c === cur ? ' selected' : ''}>${esc(l[1])}</option>`).join('')}</select></label>`;
      return `<div class="cmp-lk-dom">${sel('top', '分類', '選ばない', all.filter(([c]) => c.length === 3), top)}${top ? sel('sub', '下位', '分類の全体', all.filter(([c]) => c.length > 3 && c.startsWith(top)), dom.all ? '' : dom.code) : ''}</div>`;
    }
    async function editChange(el) {
      const box = el.closest('[data-lk-edit]');
      const c = LK.edit;
      if (c === 'word' || isRelSlot(c)) return;   /* 文字を打つ欄。選んだときに pick-word が入れる */
      const q = LC.clone(await current());
      if (c === 'author') { const a = ix && ix.data.meta.authors.find((x) => x.id === el.value); LK.edit = ''; return apply(LC.setScope(q, 'author', a || null)); }
      const picked = [...box.querySelectorAll('input:checked')].map((x) => x.value);
      if (c === 'form') {
        q.form = {};
        box.querySelectorAll('[data-lk-form]').forEach((s) => { if (s.value) q.form[s.dataset.lkForm] = s.value; });
      } else if (c === 'role') q.role = picked[0] || null;
      else if (c === 'pol') q.pol = picked[0] || null;
      else if (c === 'sense') q.sense = picked.length ? { strong: box._strong, ids: picked, label: picked.map((id) => (box._senses.find((s) => String(s.id) === id) || {}).label).filter(Boolean).join('／') } : null;
      else if (c === 'dom' && el.matches('[data-lk-dom]')) {
        const data = await dict.domains(), top = box.querySelector('[data-lk-dom="top"]').value;
        const s2 = el.dataset.lkDom === 'sub' ? el.value : '';
        const name = (x) => data.domains[x][1];
        q.dom = !top ? null : s2 ? { code: s2, label: `${name(top)} › ${name(s2)}` } : { code: top, label: `${name(top)}（全体）`, all: true };
      } else if (c === 'dom') q.dom = picked.length ? { code: picked[0], label: el.closest('label').textContent.trim() } : null;
      q.on[c] = LC.hasValue(q, c);
      if (c === 'sense' && q.on.sense) q.on.word = true;
      apply(q);
    }

    /* ───────── いまの探し方（結果の画面＝LK.q、組み立ての画面＝選んでいる語の下書き、自由な組み立て＝LK.build） ───────── */
    async function current() { return LK.view === 'result' ? LK.q : LK.view === 'build' ? LK.build : draftOf(env.selected()); }
    function apply(q) {
      clearPick();   /* 条件を変える欄（LK.edit）は、開いたまま続けて選べる */
      if (q.expr && LK.edit !== 'author') LK.edit = '';
      if (LK.view === 'result') { LK.q = q; execute(true); return; }
      if (LK.view === 'build') { LK.build = q; return render(); }
      const t = env.selected();
      if (t) drafts.set(t.verseId, q);
      render();
    }

    /* ───────── 実行 ───────── */
    async function start(q, { vid = null, dom = false, fromBuild = false, from = null } = {}) {
      LK.from = from; LK.no = null;
      LK.condOpen = false; LK.more = '';
      LK.cands = (vid && relCands.get(vid)) || [];
      LK.fromBuild = fromBuild;
      LK.q = LC.clone(q); LK.origin = env.place(); LK.view = 'result'; clearEdit(); LK.hid = ''; LK.vid = vid; LK.scroll = 0; LK.res = null; LK.steps = [];
      env.enter();
      if (dom && !LK.q.expr && LK.q.sense && !LK.q.dom) { const g = LK.gen, ds = await domsOf(LK.q.sense.strong, LK.q.sense.ids); if (g !== LK.gen) return; if (ds.length === 1) LK.q.dom = ds[0]; }
      await execute(false);
    }
    async function runToken(vid) {
      const q = await draftOf(env.tokenOf(vid));
      if (!q) { env.toast('語義のデータを読み込めませんでした。接続を確かめて、もう一度お試しください。'); return; }
      return start(q, { vid, dom: true });
    }
    async function execute(changed) {
      const g = ++LK.gen;
      LK.peek = null;
      if (changed) LK.from = null;   /* 条件を変えたら、当て直しの知らせは消す */
      own();
      const wantRel = LC.relUsed(LK.q) || ['rel', 'rel2', 'pol'].some((c) => LC.hasValue(LK.q, c));   /* 外してある関係も、緩め方や入れ直しですぐ使えるように取っておく */
      const relReady = () => ix.hasRel && (ix.hasNeg || !LC.polUsed(LK.q));
      LK.busy = !ix || (wantRel && !relReady()); LK.err = ''; LK.shown = PAGE; LK.only = null; LK.rows = [];
      if (LK.fromBuild) LK.build = LC.clone(LK.q);   /* 結果で変えた条件を、組み立ての画面にも残す */
      if (LK.busy) render();
      await ensureIndex();
      if (ix && wantRel) await ensureRel();
      if (g !== LK.gen) return;
      LK.busy = false;
      if (!ix || (LC.relUsed(LK.q) && !relReady())) { LK.res = null; LK.steps = []; LK.err = env.offline() ? 'オフラインのため、調べられません。接続してから、もう一度お試しください。' : '調べるためのデータを読み込めませんでした。もう一度お試しください。'; render(); return; }
      const u = LC.usable(ix, LK.q, LK.origin.ref);
      if (!u.ok) { LK.err = u.reason; LK.res = null; LK.steps = []; render(); return; }
      LK.res = LC.run(ix, LK.q, LK.origin.ref);
      LK.rows = LK.res.verses;
      LK.steps = LC.ladder(ix, LK.q, LK.origin.ref);
      LK.cover = LC.coverage(ix, LK.q, LK.origin.ref);
      const r = LC.remember(list, LK.q, Date.now(), changed ? LK.hid : '');
      list = r.list; LK.hid = r.id;
      save();
      env.loadRecords(LK.origin).then(() => { if (g === LK.gen) markRecords(); });
      render();
    }

    /* ───────── 結果 ───────── */
    const rowRef = (r) => ({ book: r.book, ch: r.ch, from: r.v, to: r.v });
    const recordRow = (r) => CD.searchRow({ book: LK.origin.ref.book, ch: LK.origin.ch, verse: LK.origin.verse }, `${r.book} ${r.ch}:${r.v}`, '調べる「' + LC.summary(LK.q, LABELS) + '」');
    function recBtn(r, k) {
      const row = recordRow(r), st = env.recordState(LK.origin, row);   /* 'done'｜'ready'｜'wait'｜'error' */
      const label = { done: env.recordLabel(LK.origin, row), ready: '＋ 記録する', wait: '記録を確認中…', error: '記録を読み込めません' }[st];
      return `<button type="button" class="cmp-coll-add app-btn app-btn--sm" data-lk="rec" data-k="${k}"${st === 'ready' || st === 'done' ? '' : ' disabled'}>${label}</button>`;
    }
    const headHtml = (r, here, cand, split) => `<b class="cmp-lk-ref">${esc(env.placeName(rowRef(r)))}</b>${here ? '<span class="cmp-badge">元の節</span>' : ''}${cand ? `<span class="cmp-badge is-cand" title="${esc(CD.SENSE_CANDIDATES_NOTE)}">候補を含む</span>` : ''}${split ? '<span class="cmp-badge is-cand" title="主語の注記（subjref と frame の A0）が、違う語を指しています">注記が分かれる</span>' : ''}`;
    function rowHtml(r, k) {
      const o = LK.origin;
      const here = r.book === o.ref.book && r.ch === o.ch && r.v === o.verse;
      const cand = r.hits.some((h) => h.cand), split = r.hits.some((h) => h.split);
      /* #777（スマホ幅）：行を押すと、本文は動かさず、まずこのパネルの中でその箇所を見る（peekHtml）。本文へ移るのはそこから */
      if (env.isMobile()) return `<li class="cmp-lk-r" data-k="${k}"><button type="button" class="cmp-lk-pick" data-lk="peek" data-k="${k}"><span class="cmp-lk-rh">${headHtml(r, here, cand, split)}<span class="cmp-lk-go-i" aria-hidden="true">›</span></span>`
        + `<span class="cmp-lk-gk" lang="grc" data-gk="${k}"></span><span class="cmp-lk-ja" data-ja="${k}"></span></button><div class="cmp-lk-ra">${recBtn(r, k)}</div></li>`;
      return `<li class="cmp-lk-r" data-k="${k}"><div class="cmp-lk-rh">${headHtml(r, here, cand, split)}</div>`
        + `<p class="cmp-lk-gk" lang="grc" data-gk="${k}"></p><p class="cmp-lk-ja" data-ja="${k}"></p>`
        + `<div class="cmp-lk-ra"><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="open" data-k="${k}">1節ずつ比べる</button>${recBtn(r, k)}</div></li>`;
    }
    /* プレビューで進んだ先の行を、結果の一覧の上端に出す */
    let jumpTo = null;
    function showRow(k) {
      const p = env.panel, li = p.querySelector(`.cmp-lk-r[data-k="${k}"]`), top = p.querySelector('.cmp-lk-top');
      if (li) p.scrollTop += li.getBoundingClientRect().top - p.getBoundingClientRect().top - (top ? top.offsetHeight : 0);
    }
    /* 節の本文（ギリシャ語は当たった語に印、口語訳）を後から埋める */
    function fillRows(box, from, to) {
      const g = LK.gen;
      const all = [];
      for (let k = from; k < to; k++) {
        const r = LK.rows[k];
        all.push(fillVerse(g, r, r.v, r.hits, box.querySelector(`[data-gk="${k}"]`), box.querySelector(`[data-ja="${k}"]`)));
      }
      return Promise.all(all);
    }
    /* #777：行の本文は後から入って高さが変わる。描き直しで戻す位置は、本文が入ってから当て直す（その間に利用者が触れたら当てない） */
    function keepTop(filled, top) {
      const p = env.panel, g = LK.gen, view = p.dataset.view;
      if (!top) return;   /* top は位置か、位置を合わせる関数 */
      let moved = false;
      const mark = () => { moved = true; };
      const kinds = ['pointerdown', 'wheel', 'touchstart', 'keydown'];
      kinds.forEach((k) => p.addEventListener(k, mark, { passive: true }));
      filled.catch(() => {}).then(() => {
        kinds.forEach((k) => p.removeEventListener(k, mark));
        if (moved || g !== LK.gen || p.dataset.view !== view) return;
        if (typeof top === 'function') top(); else p.scrollTop = top;
      });
    }
    function fillVerse(g, r, v, hits, gk, ja) {
      const a = getJson(`/assets/data/lookup/text/${r.book}.json`).then((d) => {
        if (g !== LK.gen || !gk.isConnected) return;
        const s = d && d[r.ch] && d[r.ch][v];
        if (!s) { gk.textContent = '本文を読み込めませんでした。'; gk.removeAttribute('lang'); return; }
        const hit = new Map(hits.map((h) => [h.i, h.cand || h.split]));
        gk.innerHTML = s.split(' ').map((w, i) => (hit.has(i + 1) ? `<mark class="cmp-lk-hit${hit.get(i + 1) ? ' is-cand' : ''}">${esc(w)}</mark>` : esc(w))).join(' ');
      });
      const b = getJson(`/translations/JA1955/${r.book}/${r.ch}.json`).then((d) => {
        if (g !== LK.gen || !ja.isConnected) return;
        const s = d && d.verses ? d.verses[String(v)] : '';
        if (s) ja.textContent = s; else ja.remove();
      });
      return Promise.all([a, b]);
    }

    /* ───────── #777（スマホ幅）：箇所のプレビュー。当たった節と前後2節（同じ章）を、本文を動かさずに読む ───────── */
    const PEEK_AROUND = 2;
    const peeking = () => env.isMobile() && LK.view === 'result' && LK.peek !== null && !LK.busy && !LK.err && !!LK.rows[LK.peek];
    function peekHtml() {
      const r = LK.rows[LK.peek], o = LK.origin;
      const here = r.book === o.ref.book && r.ch === o.ch && r.v === o.verse;
      /* #903：結果へ戻らずに、記録と前後の結果への移動ができる（記録は結果の行と同じもの） */
      const step = (a, label, icon, off) => `<button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="${a}" aria-label="${label}"${off ? ' disabled' : ''}>${icon}</button>`;
      return `<div class="cmp-lk-top cmp-lk-peek-top"><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="peek-off">← 結果へ</button>`
        + `<span class="cmp-lk-pg">${step('peek-prev', '前の結果', '‹ 前', LK.peek < 1)}<span aria-label="${n(LK.rows.length)}節のうち${n(LK.peek + 1)}番目">${n(LK.peek + 1)}/${n(LK.rows.length)}</span>${step('peek-next', '次の結果', '次 ›', LK.peek >= LK.rows.length - 1)}</span>`
        + `<span class="cmp-lk-pa">${recBtn(r, LK.peek)}<button type="button" class="cmp-btn cmp-btn-primary app-btn app-btn--sm app-btn--primary" data-lk="read">この箇所を読む</button></span></div>`
        + `<div class="cmp-lk-rh">${headHtml(r, here, r.hits.some((h) => h.cand), r.hits.some((h) => h.split))}</div><ol class="cmp-lk-peek" aria-label="前後の節"></ol>`;
    }
    function fillPeek() {
      const g = LK.gen, r = LK.rows[LK.peek], box = env.panel.querySelector('.cmp-lk-peek');
      getJson(`/assets/data/lookup/text/${r.book}.json`).then((d) => {
        if (g !== LK.gen || !box.isConnected) return;
        const all = Object.keys((d && d[r.ch]) || {}).map(Number).sort((a, b) => a - b);
        const i = all.indexOf(r.v);
        const vs = i < 0 ? [r.v] : all.slice(Math.max(0, i - PEEK_AROUND), i + PEEK_AROUND + 1);
        box.innerHTML = vs.map((v) => `<li class="cmp-lk-pv${v === r.v ? ' is-hit' : ''}"${v === r.v ? ' aria-current="true"' : ''}><b class="cmp-lk-pn">${v}</b><p class="cmp-lk-gk" lang="grc" data-gk="${v}"></p><p class="cmp-lk-ja" data-ja="${v}"></p></li>`).join('');
        const filled = Promise.all(vs.map((v) => fillVerse(g, r, v, v === r.v ? r.hits : [], box.querySelector(`[data-gk="${v}"]`), box.querySelector(`[data-ja="${v}"]`))));
        if (LK.peekTop) keepTop(filled, LK.peekTop); else filled.catch(() => {}).then(() => { if (g === LK.gen && box.isConnected) showHit(box); });
      });
    }
    /* 開いた直後に当たった節が下のナビや画面の外に隠れていれば、見えるところまで寄せる（上のボタンは固定） */
    function showHit(box) {
      const p = env.panel, hit = box.querySelector('.is-hit'), top = p.querySelector('.cmp-lk-peek-top');
      if (!hit || !top || p.scrollTop) return;
      const nav = document.querySelector('#cmp-mnav');
      const limit = Math.min(p.getBoundingClientRect().bottom, nav && nav.offsetHeight ? nav.getBoundingClientRect().top : window.innerHeight) - 8;
      const r = hit.getBoundingClientRect();
      if (r.bottom > limit) p.scrollTop += Math.min(r.bottom - limit, r.top - top.getBoundingClientRect().bottom - 8);
    }

    /* #777：本文へ移る前の状態（探し方・結果・見ていた節とその位置）を控え、戻ったときにそのまま出す */
    const snapshot = () => Object.assign({}, LK, { peekTop: env.panel.scrollTop });
    function restore(s) {
      Object.assign(LK, s, { gen: LK.gen + 1 });
      env.panel.dataset.view = '';
    }
    function markRecords() {
      if (!rowsShown() && !peeking()) return;
      env.panel.querySelectorAll('[data-lk="rec"]').forEach((b) => { b.outerHTML = recBtn(LK.rows[Number(b.dataset.k)], Number(b.dataset.k)); });
    }
    const countText = (c, t) => `${n(c)}節${t ? `（${n(t)}語）` : ''}`;
    /* 分布（#742）：書ごと（1つの書のなかなら章ごと）の節の数。押すと、その書・章の節の行を開く */
    const groupName = (x) => (x.ch ? `${x.ch}章` : env.bookName(x.book));
    function distHtml() {
      const d = LC.dist(ix, LK.q, LK.origin.ref, LK.res), max = Math.max(...d.rows.map((x) => x.count), 1);
      const none = d.rows.filter((x) => !x.count);
      return `<ol class="cmp-lk-dist" aria-label="${d.by === 'ch' ? '章ごとの節の数' : '書ごとの節の数'}">${d.rows.filter((x) => x.count).map((x) => `<li><button type="button" class="cmp-lk-dr" data-lk="only" data-c="${x.ch || x.book}"><span class="cmp-lk-dn">${esc(groupName(x))}</span><span class="cmp-adist-bar"><span style="width:${(x.count / max * 100).toFixed(1)}%"></span></span><b>${countText(x.count, x.tokens)}</b></button></li>`).join('')}</ol>`
        + (none.length ? `<p class="cmp-lk-note">当たる節の無い${d.by === 'ch' ? '章' : '書'}：${esc(none.map(groupName).join('、'))}</p>` : '')
        + `<p class="cmp-lk-note">当たった節をそのまま数えた値です（${d.by === 'ch' ? '章' : '書'}の長さはそろえていません）。押すと、その${d.by === 'ch' ? '章' : '書'}の節を開きます。</p>`;
    }
    const recNote = () => `<p class="cmp-lk-note">「＋ 記録する」を押すと、元の箇所（${esc(LK.origin.bookName)} ${LK.origin.ch}:${LK.origin.verse}）の記録に入ります。</p>`;
    const rowsHtml = () => `${env.isMobile() ? '' : recNote()}<ol class="cmp-lk-rows">${LK.rows.slice(0, LK.shown).map(rowHtml).join('')}</ol>${moreHtml()}`;
    /* 主語の出所だけを替える（もう1つの関係はそのまま） */
    const withSrc = (q, v) => { const s = LC.SLOTS.find((x) => q.on[x] && q[x].rel === 'subj'); return s ? LC.putRel(q, s, Object.assign({}, q[s], { src: v })) : q; };
    /* 0件（#750）：主語の条件があれば、どの出所で数えたかと、ほかの出所での実測の件数を出す */
    function noneHtml() {
      const q = LK.q, base = '<p class="cmp-lk-err" data-lk-none>この条件に当たる節はありません。';
      const subj = (q.expr ? LC.atomsOf(q.expr).filter((a) => a.f === 'rel') : LC.relsOf(q)).filter((a) => a.rel === 'subj');
      if (!subj.length) return base + '</p>';
      const h = `${base}主語は「${[...new Set(subj.map((a) => LC.SRC_LABEL[a.src]))].join('」と「')}」で数えました。</p>`;
      if (q.expr) return h;
      return h + `<ul class="cmp-lk-items">${LC.SRCS.filter((v) => v !== subj[0].src).map((v) => { const r = LC.run(ix, withSrc(q, v), LK.origin.ref, { countOnly: true }); return `<li><button type="button" class="cmp-lk-step" data-lk="rel-src" data-c="${v}"><span>主語の出所を「${LC.SRC_LABEL[v]}」にする</span><b>${countText(r.count, r.tokens)}</b></button></li>`; }).join('')}</ul>`;
    }
    /* 印の付いている範囲（#751）：2つの関係・肯定否定は、データに印のある用例の中だけで数える。その範囲を実測の数で見せる */
    function coverHtml() {
      const c = LK.cover;
      if (!c || !c.total) return '';
      const name = (r) => (r.rel === 'subj' ? { text: '主語の語が本文にある', note: '主語が注記だけで分かる', both: '主語が本文か注記で分かる' }[r.src] : `${LC.REL[r.rel].label}の印がある`);
      const parts = c.rels.map((x) => `${name(x.rel)}のは${n(x.known)}語`).concat(c.both === undefined ? [] : `両方そろうのは${n(c.both)}語`, c.pol === undefined ? [] : `肯定か否定かが決まるのは${n(c.pol)}語`);
      return `<p class="cmp-lk-note" data-lk-cover>印が付いている範囲だけを数えています。ほかの条件に当たる${n(c.total)}語のうち、${parts.join('、')}です。残りは、関係が無いとは限りません。</p>`;
    }
    function bodyHtml() {
      if (!LK.res.count) return noneHtml();
      const show = LC.showOf(LK.q);
      if (show === 'count') return '';
      if (show === 'dist' && !LK.only) return distHtml();
      return (LK.only ? `<div class="cmp-lk-only-h"><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="only-off">← 戻る</button><b>${esc(groupName(LK.only))}の${n(LK.rows.length)}節</b></div>` : '') + rowsHtml();
    }
    const rowsShown = () => LK.view === 'result' && !peeking() && !!LK.res && LK.res.count > 0 && (LC.showOf(LK.q) === 'rows' || !!LK.only);
    function ladderHtml() {
      if (!LK.steps.length) return '';
      return `<section class="cmp-lk-ladder app-card" aria-label="緩め方"><h3>緩める</h3><p class="cmp-lk-note">上から順に重ねて緩めたときの件数です。押すと、その段まで緩めます。</p><ol>${LK.steps.map((s, i) => `<li><button type="button" class="cmp-lk-step" data-lk="step" data-k="${i}"><span>${i ? 'さらに' : ''}${s.kind === 'off' ? `${esc(s.name || LC.COND_LABEL[s.key])}を外す` : `範囲を${esc(scopeName(s.key, LK.origin, s.q))}に広げる`}</span><b>${countText(s.count, s.tokens)}</b></button></li>`).join('')}</ol></section>`;
    }
    const fromHtml = () => (LK.from ? `<p class="cmp-lk-note" data-lk-from>保存した探し方「${grk(LK.from.name)}」の語を、${grk(LK.from.lemma)} に替えて調べています。元の保存はそのままです。${{ swap: '語義の条件は、この箇所での語義に替えました。', off: '語義の条件は、この語に記載がないため外しました。' }[LK.from.sense] || ''}</p>` : '');
    const condNotes = (q) => (LC.activeConds(q).includes('role') ? '<p class="cmp-lk-note">役割は、本文データに印のある語だけを数えます。</p>' : '') + relNotes(q) + notNote(q);
    const namedHtml = (it) => (it && it.pin ? (LK.rename === it.id ? nameForm(it) : `<p class="cmp-lk-note cmp-lk-named">${it.name ? `名前：${esc(it.name)} ` : '名前は付けなくても使えます。'}<button type="button" class="cmp-lk-link app-btn app-btn--sm" data-lk="rename" data-id="${esc(it.id)}">${it.name ? '名前を変える' : '名前を付ける'}</button></p>`) : '');
    const candsNote = (R) => (R.cands ? `<p class="cmp-lk-note">うち${n(R.cands)}語は、語義の候補が複数ある語です（点線の印）。${esc(CD.SENSE_CANDIDATES_NOTE)}</p>` : '')
      + (R.splits ? `<p class="cmp-lk-note" data-lk-split>うち${n(R.splits)}語は、主語の注記が2通りに分かれている語です（点線の印）。subjref と frame の A0 が違う語を指していて、どちらかが条件に合えば数えています。</p>` : '');
    const errHtml = (q, o) => `<p class="cmp-lk-err" role="status">${esc(LK.err)}</p>${ix && !(LC.relUsed(q) && !(ix.hasRel && (ix.hasNeg || !LC.polUsed(q)))) ? fxHtml(q, o) : '<button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="retry">もう一度</button>'}`;
    /* #903（スマホ幅）：件数と結果の行を先に出す。条件は1行の要約に畳み、開くとチップ・範囲・並べ方・名前。緩める階段・注記・検索式は行の下 */
    function mobileResultHtml() {
      const q = LK.q, o = LK.origin, R = LK.res, it = list.find((x) => x.id === LK.hid);
      const done = !LK.busy && !LK.err && R;
      const count = LK.busy ? '調べています…' : done ? `<b>${countText(R.count, R.tokens)}</b>` : '';
      const pin = done && it ? `<button type="button" class="cmp-btn${it.pin ? ' on' : ''} app-btn app-btn--sm" data-lk="pin" data-id="${esc(it.id)}" aria-pressed="${it.pin}" aria-label="${it.pin ? '保存済み' : 'この探し方を保存'}">${ICO('pin', 16)}<span>${it.pin ? '保存済み' : '保存'}</span></button>` : '';
      const h = `<div class="cmp-lk-top"><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="home" aria-label="辞書へ戻る" title="辞書へ戻る">← 戻る</button>${count ? `<p class="cmp-lk-count" role="status">${count}</p>` : ''}${pin}</div>`
        + `<details class="cmp-lk-cond"${LK.condOpen ? ' open' : ''}><summary><span class="cmp-lk-say" data-lk-say>${esc(sentence(q, o) || 'まだ条件がありません。1つ以上選んでください。')}</span><span class="cmp-lk-cond-b">条件${ICO('down', 16)}</span></summary>`
        + `<div class="cmp-lk-cond-in">${chipsHtml(q)}${scopesHtml(q, o)}${showsHtml(q)}${condNotes(q)}${namedHtml(it)}</div></details>${fromHtml()}`;
      if (LK.busy) return h;
      if (LK.err) return h + errHtml(q, o);
      if (!R) return h;
      return h + bodyHtml() + ladderHtml() + candsNote(R) + coverHtml() + (rowsShown() ? recNote() : '') + fxHtml(q, o) + (LC.activeConds(q).includes('dom') ? env.domCredit() : '');
    }
    function resultHtml() {
      if (env.isMobile()) return mobileResultHtml();
      const q = LK.q, o = LK.origin, it = list.find((x) => x.id === LK.hid);
      let h = `<div class="cmp-lk-top"><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="back" aria-label="${esc(o.label)}へ戻る" title="${esc(o.label)}へ戻る">← 戻る</button><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="home">探し方の一覧</button></div>`
        + sentenceHtml(q, o)
        + fromHtml()
        + chipsHtml(q) + scopesHtml(q, o) + showsHtml(q)
        + condNotes(q);
      if (LK.busy) return h + '<p class="cmp-lk-count" role="status">調べています…</p>';
      if (LK.err) return h + errHtml(q, o);
      if (!LK.res) return h;
      const R = LK.res;
      h += `<div class="cmp-lk-head"><p class="cmp-lk-count" role="status"><b>${countText(R.count, R.tokens)}</b></p>${it ? `<button type="button" class="cmp-btn${it.pin ? ' on' : ''} app-btn app-btn--sm" data-lk="pin" data-id="${esc(it.id)}" aria-pressed="${it.pin}">${ICO('pin', 16)}<span>${it.pin ? '保存済み' : 'この探し方を保存'}</span></button>` : ''}</div>`
        + namedHtml(it) + candsNote(R)
        + coverHtml()
        + ladderHtml()
        + fxHtml(q, o);
      h += bodyHtml();
      return h + (LC.activeConds(q).includes('dom') ? env.domCredit() : '');
    }
    const moreHtml = () => (LK.rows.length > LK.shown ? `<button type="button" class="cmp-btn cmp-lk-more app-btn app-btn--sm" data-lk="more">続きを見る（残り${n(LK.rows.length - LK.shown)}節）</button>` : '');

    /* ───────── 組み立てと一覧 ───────── */
    const nameForm = (x) => `<form class="cmp-lk-name" data-lk-name="${esc(x.id)}"><input class="app-input" type="text" maxlength="60" value="${esc(x.name)}" aria-label="探し方の名前" placeholder="名前（空なら条件を表示）"><button type="submit" class="cmp-btn app-btn app-btn--sm">決める</button></form>`;
    /* i・last：保存した探し方の中の位置（並べ替えのボタン、#742）。最近の探し方には渡さない */
    function itemHtml(x, i, last) {
      const o = env.place();
      const bad = LC.needsPlace(x.q) && env.isOT(o.ref.book);
      const sum = LC.summary(x.q, LABELS) + (LC.showOf(x.q) === 'rows' ? '' : `／${LC.SHOW_LABEL[LC.showOf(x.q)]}`);
      const name = LK.rename === x.id
        ? nameForm(x)
        : `<button type="button" class="cmp-lk-run" data-lk="run-item" data-id="${esc(x.id)}">${x.name ? `<b>${esc(x.name)}</b>` : ''}<span${x.name ? ' class="cmp-lk-sub"' : ''}>${esc(sum)}</span></button>`;
      /* 当て直し（#752）：保存した探し方の中心の語が、選んでいる語と違うときだけ出す */
      const t = x.pin && !env.isOT(o.ref.book) ? env.selected() : null, word = t && t.lemma ? t.lemma.normalize('NFC') : '';
      const re = word && LC.centerOf(x.q) && LC.centerOf(x.q) !== word ? `<button type="button" class="cmp-btn cmp-lk-re app-btn app-btn--sm" data-lk="reapply" data-id="${esc(x.id)}">いまの語 <span lang="grc">${esc(word)}</span> に当て直す</button>` : '';
      return `<li class="cmp-lk-item">${name}${re}${LK.no && LK.no.id === x.id ? `<p class="cmp-lk-note" role="status" data-lk-no>${grk(LK.no.text)}</p>` : ''}<div class="cmp-lk-ia"><span class="cmp-lk-only">新約のみ</span>`
        + `<button type="button" class="cmp-lk-link app-btn app-btn--sm" data-lk="pin" data-id="${esc(x.id)}">${x.pin ? '保存をやめる' : '保存する'}</button>`
        + (x.pin ? `<button type="button" class="cmp-lk-link app-btn app-btn--sm" data-lk="rename" data-id="${esc(x.id)}">名前</button>` : '')
        + `<button type="button" class="cmp-lk-link app-btn app-btn--sm" data-lk="del" data-id="${esc(x.id)}">消す</button>`
        + (x.pin && !(i === 0 && last) ? `<span class="cmp-lk-mv" role="group" aria-label="並べ替え"><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="up" data-id="${esc(x.id)}" aria-label="「${esc(x.name || sum)}」を上へ"${i === 0 ? ' disabled' : ''}>↑</button><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="down" data-id="${esc(x.id)}" aria-label="「${esc(x.name || sum)}」を下へ"${last ? ' disabled' : ''}>↓</button></span>` : '') + '</div>'
        + (bad ? `<p class="cmp-lk-note">旧約の箇所では、範囲「${esc(LC.SCOPE_LABEL[x.q.scope])}」は使えません。押すと「新約全体」で調べます。</p>` : '') + '</li>';
    }
    const runSelHtml = (q) => `<button type="button" class="cmp-btn cmp-btn-primary cmp-lk-go app-btn app-btn--primary" data-lk="run-sel"${LC.activeConds(q).length ? '' : ' disabled'}>${ICO('search', 18)}<span>この条件で調べる</span></button>${LC.activeConds(q).length ? '' : '<p class="cmp-lk-note">条件がすべて外れています。1つ以上選んでください。</p>'}`;
    const findFormHtml = (label) => `<form class="cmp-lk-find" data-lk-find><input class="app-input app-input--search" type="search" value="${esc(LK.text)}" aria-label="${label}" placeholder="λόγος・愛・G26" autocapitalize="off" autocorrect="off" spellcheck="false"><button type="submit" class="cmp-btn app-btn app-btn--sm">探す</button></form>`;
    const resultsLink = () => (LK.q && LK.origin && LK.res ? '<button type="button" class="cmp-lk-link app-btn app-btn--sm" data-lk="results">さきほどの結果を開く</button>' : '');
    /* #903（スマホ幅）：辞書タブの上部。語を探す欄と、小さな「条件を組み立てる」。保存した探し方・最近は、あるときだけ1行の見出しに畳む
       （同時に開くのは片方だけ）。項目の操作は「…」を開いた中にだけ置く */
    function toolItemHtml(x, i, last) {
      const o = env.place(), id = esc(x.id), sum = LC.summary(x.q, LABELS) + (LC.showOf(x.q) === 'rows' ? '' : `／${LC.SHOW_LABEL[LC.showOf(x.q)]}`), name = esc(x.name || sum), open = LK.more === x.id;
      const t = x.pin ? env.selected() : null, word = t && t.lemma ? t.lemma.normalize('NFC') : '', c = LC.centerOf(x.q);
      const b = (a, label, more) => `<button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="${a}" data-id="${id}"${more || ''}>${label}</button>`;
      return `<li class="cmp-lk-item">${LK.rename === x.id ? nameForm(x)
        : `<div class="cmp-dt-it"><button type="button" class="cmp-lk-run" data-lk="run-item" data-id="${id}">${x.name ? `<b>${name}</b>` : ''}<span${x.name ? ' class="cmp-lk-sub"' : ''}>${esc(sum)}</span></button><button type="button" class="cmp-dt-more" data-lk="more-item" data-id="${id}" aria-expanded="${open}" aria-label="「${name}」の操作">${ICO('more', 20)}</button></div>`}`
        + (open ? `<div class="cmp-dt-ops" role="group" aria-label="「${name}」の操作">`
          + (word && c && c !== word ? b('reapply', `いまの語 <span lang="grc">${esc(word)}</span> に当て直す`) : '')
          + b('pin', x.pin ? '保存をやめる' : '保存する') + (x.pin ? b('rename', '名前') : '')
          + (x.pin && !(i === 0 && last) ? b('up', '↑', ` aria-label="「${name}」を上へ"${i === 0 ? ' disabled' : ''}`) + b('down', '↓', ` aria-label="「${name}」を下へ"${last ? ' disabled' : ''}`) : '')
          + b('del', '消す') + '</div>' : '')
        + (LK.no && LK.no.id === x.id ? `<p class="cmp-lk-note" role="status" data-lk-no>${grk(LK.no.text)}</p>` : '')
        + (LC.needsPlace(x.q) && env.isOT(o.ref.book) ? `<p class="cmp-lk-note">旧約の箇所では、範囲「${esc(LC.SCOPE_LABEL[x.q.scope])}」は使えません。押すと「新約全体」で調べます。</p>` : '') + '</li>';
    }
    function toolsHtml() {
      const lists = [['pins', '保存した探し方', LC.pins(list)], ['hist', '最近', list.filter((x) => !x.pin)]].filter((x) => x[2].length);
      const now = lists.find((x) => x[0] === LK.fold), note = destNow();
      return `<div class="cmp-dt-row">${findFormHtml('語を探す')}<button type="button" class="cmp-btn app-btn app-btn--sm cmp-dt-build" data-lk="build">条件を組み立てる</button></div><div data-lk-sugg></div>`
        + (lists.length ? `<div class="cmp-dt-folds">${lists.map(([id, label, a]) => `<button type="button" class="cmp-dt-fold" data-lk="fold" data-c="${id}" aria-expanded="${now === undefined ? false : now[0] === id}"><span>${label}</span><span class="cmp-dt-n">${a.length}</span>${ICO('down', 16)}</button>`).join('')}</div>` : '')
        + (now ? `<ul class="cmp-lk-items" aria-label="${now[1]}">${now[2].map((x, i, a) => toolItemHtml(x, i, i === a.length - 1)).join('')}</ul>` : '')
        + resultsLink() + `<p class="cmp-lk-note" data-lk-dest role="status">${note}</p>`;
    }
    /* 焦点のあるボタンを、描き直した後の同じボタンへ戻すための目印 */
    function focusKey(p) {
      const a = p.contains(document.activeElement) ? document.activeElement.dataset : null;
      return a && a.lk ? `[data-lk="${a.lk}"]${a.p !== undefined ? `[data-p="${a.p}"]` : ''}${a.c ? `[data-c="${a.c}"]` : ''}${a.id ? `[data-id="${CSS.escape(a.id)}"]` : ''}` : '';
    }
    function refocus(p, sel) {
      if (sel) { const b = p.querySelector(sel); if (b) b.focus({ preventScroll: true }); }
      if (LK.rename) { const i = p.querySelector('[data-lk-name] input'); if (i) i.focus({ preventScroll: true }); }
    }
    function renderTools() {
      if (!homeShown()) return;
      own();
      const body = tools.closest('.cmp-body'), was = tools.offsetHeight, sel = focusKey(tools);
      const above = !!body && was > 0 && tools.getBoundingClientRect().bottom <= body.getBoundingClientRect().top;
      tools.innerHTML = toolsHtml();
      seen = shownKey();
      if (LK.find) find(LK.find);
      if (above) body.scrollTop += tools.offsetHeight - was;   /* 上部が画面の外にあるあいだに高さが変わっても、見ている語を動かさない */
      refocus(tools, sel);
    }
    /* 辞書の面を描いたとき（compare-page.js の renderDict）に、上部の入れ物を受け取る */
    function mount(el) {
      tools = el;
      LK.no = null;
      wire(el);
      renderTools();
      sync();
    }
    /* 辞書タブに結果・組み立ての画面を出すか（compare-page.js の renderPanel） */
    function isOpen() { if (env.isMobile()) syncOrigin(); return LK.view !== 'home'; }
    /* 本文で語を押したとき：辞書の語の塊へ戻す（結果は「さきほどの結果を開く」から、組み立ては続きから開ける） */
    function toHome() {
      if (env.panel.dataset.view === 'result') LK.scroll = env.panel.scrollTop;
      LK.view = 'home'; LK.peek = null; LK.find = ''; LK.text = ''; LK.fold = ''; LK.more = ''; clearEdit();
    }
    function homeHtml(q) {
      const o = env.place(), t = env.selected();
      const word = t && t.lemma ? t.lemma : '';
      const pins = LC.pins(list), hist = list.filter((x) => !x.pin);
      const ot = env.isOT(o.ref.book);
      return `<h2 class="cmp-lookup-h">調べる</h2>
        <dl class="cmp-lookup-ctx"><dt>箇所</dt><dd>${esc(o.label)}</dd><dt>語</dt><dd>${word ? `<span lang="grc">${esc(word)}</span>（${Number(t.verse)}節）` : '選んでいません'}</dd></dl>${resultsLink()}`
        + (q ? chipsHtml(q) + scopesHtml(q, o) + runSelHtml(q)
          : `<p class="cmp-lookup-note">${ot ? '旧約の本文からは、語の探し方を組み立てられません（語の索引と語義は新約だけです）。自由検索と保存した探し方は、新約全体を範囲にして使えます。' : word && failed !== t.verseId ? '組み立てています…' : word ? '語義のデータを読み込めなかったため、この語の探し方を組み立てられません。接続を確かめてください。' : '本文の語を押してから切り替えると、その語の探し方が組み立てられます。'}</p>`)
        + `<section class="cmp-lk-sec"><h3>条件を自由に組み立てる</h3><p class="cmp-lk-note">語を選んでいなくても、語・語義・形・役割・関係・節の肯定否定・意味の分類・本文の違いから条件を組み立てて調べられます。</p><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="build">${LK.build && LC.activeConds(LK.build).length ? '組み立ての続きを開く' : '組み立てる'}</button></section>`
        + pasteHtml()
        + `<section class="cmp-lk-sec"><h3>保存した探し方</h3>${pins.length ? `<ul class="cmp-lk-items">${pins.map((x, i) => itemHtml(x, i, i === pins.length - 1)).join('')}</ul>${ot || word ? '' : '<p class="cmp-lk-note">本文の語を選ぶと、保存した探し方をその語に当て直せます。</p>'}` : '<p class="cmp-lk-note">まだありません。結果の「この探し方を保存」か、下の「最近の探し方」から保存できます。</p>'}</section>`
        + (hist.length ? `<section class="cmp-lk-sec"><h3>最近の探し方</h3><ul class="cmp-lk-items">${hist.map((x) => itemHtml(x)).join('')}</ul></section>` : '')
        + `<p class="cmp-lk-note" data-lk-dest>${destText()}</p><p class="cmp-lk-note">箇所を変えると、範囲は新しい箇所に合わせて当て直されます。</p>`
        + `<section class="cmp-lk-sec"><h3>自由検索</h3>${findFormHtml('自由検索')}<p class="cmp-lk-note">ギリシャ語の見出し語、日本語の語義、Strong 番号から語を選べます（新約のみ）。</p><div data-lk-sugg></div></section>`
        + `<section class="cmp-lk-sec"><h3>Greekn</h3><button type="button" class="cmp-btn cmp-search-b app-btn" data-act="search" title="${esc(env.searchTitle())}">${env.searchIcon}<span>${word ? 'この語を Greekn で検索' : 'Greekn で検索'}</span></button><p class="cmp-lookup-note">語句の並びや七十人訳は、Greekn で検索できます。検索の画面から、この箇所へ戻れます。</p></section>`;
    }
    /* 自由な組み立て（#742）。部品は「何を」「どの範囲で」「どう並べる」の3つだけ */
    const homeName = () => (env.isMobile() ? '辞書' : '「調べる」の一覧');
    function buildHtml(q) {
      const o = env.place(), ready = LC.activeConds(q).length > 0;
      return `<div class="cmp-lk-top"><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="home" aria-label="${homeName()}へ戻る" title="${homeName()}へ戻る">← 戻る</button>${ready || q.lemma ? '<button type="button" class="cmp-lk-link app-btn app-btn--sm" data-lk="build-clear">はじめから</button>' : ''}</div>`
        + `<h2 class="cmp-lookup-h">条件を自由に組み立てる</h2>${sentenceHtml(q, o)}`
        + `<section class="cmp-lk-part"><h3>何を</h3>${chipsHtml(q)}<p class="cmp-lk-note">${q.expr ? '本文の違い以外の条件は、1つの語にかかります。' : '語・語義・形・役割・関係・節の肯定否定・意味の分類は、選んだものすべてに当たる1つの語を探します。'}</p>${relNotes(q)}${notNote(q)}</section>`
        + `<section class="cmp-lk-part"><h3>どの範囲で</h3>${scopesHtml(q, o)}</section>`
        + `<section class="cmp-lk-part"><h3>どう並べる</h3>${showsHtml(q)}</section>`
        + `<button type="button" class="cmp-btn cmp-btn-primary cmp-lk-go app-btn app-btn--primary" data-lk="run-build"${ready ? '' : ' disabled'}>${ICO('search', 18)}<span>この条件で調べる</span></button>`
        + fxHtml(q, o)
        + (LC.activeConds(q).includes('dom') || LK.edit === 'dom' || (LK.add && LK.add.field === 'dom') ? env.domCredit() : '');
    }
    let sugg = [], wsugg = [], xsugg = [];
    const suggHtml = (a, act) => (a.length
      ? `<ul class="cmp-lk-items">${a.map((x, k) => `<li class="cmp-lk-item"><button type="button" class="cmp-lk-run" data-lk="${act}" data-k="${k}"><span><span lang="grc">${esc(x.lemma)}</span>${x.sense ? `　語義 ${esc(x.sense.ids[0])}：${esc(x.sense.label)}` : `　${esc(x.strong)}`}</span></button></li>`).join('')}</ul>`
      : '<p class="cmp-lk-note" role="status">当たる語がありません。ギリシャ語は見出し語の形で入れてください。活用形や語句は Greekn で検索できます。</p>');
    async function find(text) {
      LK.find = text;
      const a = await suggestInto('[data-lk-sugg]', text, () => LK.find === text, 'run-sugg');
      if (a) sugg = a;
    }
    async function findWord(text) {
      LK.wfind = text;
      const a = await suggestInto('[data-lk-wsugg]', text, () => LK.wfind === text, 'pick-word');
      if (a) wsugg = a;
    }
    /* 候補を欄に出して返す。欄が消えた・別の文字で引き直したときは null */
    async function suggestInto(sel, text, still, act, names) {
      const from = LK.view === 'home' ? homeEl() : env.panel, box = from && from.querySelector(sel);
      if (!box) return null;
      if (!text.trim()) { box.innerHTML = ''; return null; }
      box.innerHTML = '<p class="cmp-lk-note" role="status">探しています…</p>';
      const [, entries] = await Promise.all([ensureIndex(), dict.index()]);
      if (!box.isConnected || !still()) return null;
      if (!ix || !entries) { box.innerHTML = '<p class="cmp-lk-err" role="status">データを読み込めませんでした。接続を確かめて、もう一度お試しください。</p>'; return null; }
      const a = names ? LC.suggestLemma(ix, entries, text) : LC.suggest(ix, entries, text);
      box.innerHTML = names && a.length ? `<ul class="cmp-lk-items">${a.map((x) => `<li class="cmp-lk-item"><button type="button" class="cmp-lk-run" data-lk="${act}" data-v="${esc(x.lemma)}"><span><span lang="grc">${esc(x.lemma)}</span>${x.sense ? `　${esc(x.sense.label)}` : x.strong ? `　${esc(x.strong)}` : ''}</span></button></li>`).join('')}</ul>` : suggHtml(a, act);
      return a;
    }

    /* ───────── 描画 ───────── */
    /* 元の箇所がまだ有効か：いまその箇所にいるか、結果から開いた節にいて戻る先に残っているあいだ */
    function syncOrigin() {
      const now = env.place();
      if (LK.view === 'build') {
        if (!env.isMobile() && now.sel && now.sel !== LK.buildSel) { LK.view = 'home'; LK.edit = ''; }   /* 本文で別の語を選んでから来た：その語の組み立てを出す（自由な組み立ては続きから開ける） */
        else if (env.isOT(now.ref.book) && LC.needsPlace(LK.build)) LK.build = LC.setScope(LK.build, 'nt');
        return;
      }
      if (LK.view !== 'result' || !LK.origin) return;
      if (now.key === LK.origin.key && ((now.sel && now.sel !== LK.origin.sel) || (env.isMobile() && now.verse !== LK.origin.verse))) { LK.view = 'home'; LK.edit = ''; return; }   /* 本文で別の語を選んでから来た：その語の組み立てを出す（前の結果は「さきほどの結果を開く」から） */
      if (now.key === LK.origin.key || env.backKeys().includes(LK.origin.key)) return;
      LK.view = 'home'; LK.q = null; LK.res = null; LK.origin = null; LK.edit = '';
    }
    let failed = '';   /* 組み立てられなかった語（語義のデータが読めない） */
    function render() {
      if (env.isMobile()) {   /* #903：一覧は辞書タブの上部。結果・組み立てとの行き来は、辞書タブの中身を入れ替える */
        if (!env.dictOn()) return;
        if (isOpen() !== env.isOn()) return env.flip();
        if (LK.view === 'home') return renderTools();
      } else {
        if (!env.isOn()) return;
        syncOrigin();
      }
      const p = env.panel;
      own();
      if (p.dataset.view !== LK.view && LK.view === 'home') { LK.no = null; sync(); }   /* 一覧を開いたとき、ほかの端末の分と合わせる */
      const t = env.selected();
      const q = LK.view === 'result' ? LK.q : LK.view === 'build' ? LK.build : t ? drafts.get(t.verseId) || null : null;
      if (LK.view === 'home' && t && !q && failed !== t.verseId) draftOf(t).then((d) => { failed = d ? '' : t.verseId; if (LK.view === 'home') render(); });
      const sel = focusKey(p);
      const peek = peeking(), shown = peek ? 'peek' : LK.view;
      const top = p.dataset.view === shown ? p.scrollTop : peek ? LK.peekTop || 0 : LK.view === 'result' ? LK.scroll : homeTop && homeTop.at === topKey() ? homeTop.y : 0;
      homeTop = null;
      p.dataset.view = shown;
      p.innerHTML = `<div class="cmp-lookup-in">${peek ? peekHtml() : LK.view === 'result' ? resultHtml() : LK.view === 'build' ? buildHtml(q) : homeHtml(q)}</div>`;
      seen = shownKey();
      const filled = rowsShown() ? fillRows(p, 0, Math.min(LK.shown, LK.rows.length)) : null;
      if (peek) fillPeek();
      if (LK.edit && q) fillEdit(q);
      if (LK.add) fillPick();
      if (LK.view === 'home' && LK.find) find(LK.find);
      p.scrollTop = top;
      if (jumpTo !== null) { const k = jumpTo; jumpTo = null; showRow(k); keepTop(filled, () => showRow(k)); }
      else if (filled && env.isMobile()) keepTop(filled, top);
      refocus(p, sel);
    }
    /* 本文へ切り替えるとき（結果の位置を控える。切り替えて戻っても同じ所から読める） */
    const topKey = () => { const p = env.place(); return `${LK.view}|${p.key}|${p.verse}|${p.sel}`; };
    function hide() { if (!env.panel.dataset.view) return; if (env.panel.dataset.view === 'peek') LK.peekTop = env.panel.scrollTop; else if (LK.view === 'result') LK.scroll = env.panel.scrollTop; else if (env.isMobile()) homeTop = { at: topKey(), y: env.panel.scrollTop };   /* #776：組み立ても、同じ節・語のまま開き直せば続きから */ env.panel.dataset.view = ''; env.panel.innerHTML = ''; }

    /* 関係の候補を押したとき：入っていれば外し、入っていなければ入れる（主語と相手の組なら両方、そうでなければ入れ替わる） */
    const pickCand = (q, c) => { if (!c) return q; const s = LC.slotOf(q, c.rel); return s && q.on[s] ? LC.toggle(q, s, false) : LC.addRel(q, c.rel); };
    async function act(b) {
      const a = b.dataset.lk, k = Number(b.dataset.k), it = list.find((x) => x.id === b.dataset.id);
      if (a === 'run-token') return runToken(b.dataset.vid);   /* 語の詳細の「この条件で調べる」 */
      if (a === 'x-tree') { const q = await current(); return apply(LC.withExpr(q, LC.toExpr(q), { keep: true })); }
      if (a === 'x-flat') { const q = await current(); return apply(LC.withExpr(q, q.expr)); }
      if (a === 'x-sel') { LK.sel = LK.sel === b.dataset.p ? null : b.dataset.p; LK.add = null; return render(); }
      if (a === 'x-not' || a === 'x-flip' || a === 'x-del') { const q = await current(); return apply(LC.withExpr(q, LC.editExpr(q.expr, LK.sel, a.slice(2)), { keep: true })); }
      if (a === 'x-and' || a === 'x-or' || a === 'x-set') {
        const q = await current(), node = LC.nodeAt(q.expr, LK.sel);
        const leaf = node && (node.op === 'not' ? node.arg : node);
        LK.add = { path: LK.sel, kind: a.slice(2), field: a === 'x-set' && leaf ? leaf.f : 'lemma', rel: a === 'x-set' && leaf && leaf.f === 'rel' ? LC.cleanRel(leaf) : null };
        LK.xtext = ''; LK.xfind = '';
        return render();
      }
      if (a === 'rel-cand') { const c = candsNow()[Number(b.dataset.c)]; if (!c) return; return inTree() ? relChange(() => c.rel) : apply(pickCand(await current(), c)); }
      if (a === 'rel-any' || a === 'rel-word') { const v = a === 'rel-any' ? '' : b.dataset.v; LK.rfind = ''; LK.rtext = ''; return relChange((r) => Object.assign({}, r, { lemma: v })); }
      if (a === 'rel-src') { return apply(withSrc(await current(), b.dataset.c)); }
      if (a === 'x-rel') { const r = LK.add.rel; return r && putAtom(Object.assign({ f: 'rel' }, r)); }
      if (a === 'x-cancel') { LK.add = null; return render(); }
      if (a === 'x-val') { const F = LK.add.field, v = b.dataset.v; return putAtom(F === 'na28' ? { f: 'na28' } : { f: F, v }); }
      if (a === 'x-dom') {
        const box = b.closest('[data-lk-x]'), data = await dict.domains();
        const top = box.querySelector('[data-lk-dom="top"]').value, sub = box.querySelector('[data-lk-dom="sub"]');
        if (!top) return;
        const s2 = sub ? sub.value : '', name = (x) => data.domains[x][1];
        return putAtom(s2 ? { f: 'dom', code: s2, label: `${name(top)} › ${name(s2)}` } : { f: 'dom', code: top, label: `${name(top)}（全体）`, all: true });
      }
      if (a === 'x-word') return xsugg[k] && pickWord(xsugg[k]);
      if (a === 'x-sense') { const x = LK.xword, s = x && x.senses[k]; return s && putAtom({ f: 'sense', strong: x.strong, ids: [String(s.id)], label: s.label }); }
      if (a === 'fx-copy') {
        const q = await current(), t = env.panel.querySelector('[data-lk-fxt]');
        let s = t ? t.value : '';
        if (!ix && !LK.fx) { await ensureIndex(); if (ix && q && LC.activeConds(q).length) s = LC.formula(ix, q, (LK.view === 'result' ? LK.origin : env.place()).ref); }   /* 著者の範囲は、索引を読むまで式に書けない */
        if (!s.trim()) return env.toast('コピーする式がありません。条件を1つ以上選んでください。');
        if (await env.copy(s)) return env.toast('検索式をコピーしました。');
        env.toast('コピーできませんでした。式の欄を選んでコピーしてください。');
        if (t && t.isConnected) { t.focus(); t.select(); }
        return;
      }
      if (a === 'px-paste') {
        let s = null;
        try { s = await navigator.clipboard.readText(); } catch (_) { /* 許可されない・使えないブラウザ */ }
        const t = env.panel.querySelector('[data-lk-pxt]');
        if (!t) return;
        if (s) { t.value = s; LK.px = { text: s, msg: '', start: 0, end: 0 }; LK.pxOpen = true; } else env.toast(s === '' ? 'クリップボードに文字がありません。' : '自動で貼り付けられませんでした。欄を押して貼り付けてください。');
        t.focus();
        return;
      }
      if (a === 'reapply' && it) {
        const t = env.selected(), d = t && await draftOf(t);
        if (!d) return env.toast('語義のデータを読み込めませんでした。接続を確かめて、もう一度お試しください。');
        const lemma = t.lemma.normalize('NFC');
        const r = LC.reapply(it.q, Object.assign({}, d, { lemma, sense: d.lemma === lemma ? d.sense : null }));
        if (!r.ok) { LK.no = { id: it.id, text: r.reason }; return render(); }
        return start(r.q, { vid: t.verseId, dom: true, from: { name: it.name || LC.summary(it.q, LABELS), lemma, sense: r.sense } });
      }
      if (a === 'fx-reset') { LK.fx = null; return render(); }
      if (a === 'toggle') return apply(LC.toggle(await current(), b.dataset.c));
      if (a === 'scope') {
        const q = await current(), s2 = b.dataset.c;
        return apply(LC.setScope(q, s2, s2 === 'author' && q.scope !== 'author' ? null : q.author));   /* 選んだ著者は、もう一度押しても保つ */
      }
      if (a === 'show') { const q = LC.clone(await current()); if (b.dataset.c === 'rows') delete q.show; else q.show = b.dataset.c; return apply(q); }
      if (a === 'build') { LK.build = LK.build || LC.blank(env.isOT(env.place().ref.book) ? 'nt' : 'here'); LK.buildSel = env.place().sel; LK.view = 'build'; clearEdit(); return render(); }
      if (a === 'build-clear') { LK.build = LC.blank(env.isOT(env.place().ref.book) ? 'nt' : 'here'); clearEdit(); LK.wtext = ''; LK.wfind = ''; return render(); }
      if (a === 'run-build') return start(LK.build, { fromBuild: true });
      if (a === 'pick-word') { const x = wsugg[k]; if (!x) return; LK.edit = ''; LK.wtext = ''; LK.wfind = ''; return apply(LC.setWord(await current(), x)); }
      if (a === 'only' || a === 'only-off') {
        const c = a === 'only' ? b.dataset.c : LK.only.ch || LK.only.book;
        LK.only = a === 'only' ? (/^\d+$/.test(c) ? { book: LK.origin.ref.book, ch: Number(c) } : { book: c }) : null;
        LK.rows = LK.only ? LK.res.verses.filter((x) => x.book === LK.only.book && (!LK.only.ch || x.ch === LK.only.ch)) : LK.res.verses;
        LK.shown = PAGE;
        render();
        const f = env.panel.querySelector(LK.only ? '[data-lk="only-off"]' : `[data-lk="only"][data-c="${c}"]`);
        if (f) { f.scrollIntoView({ block: 'center' }); f.focus({ preventScroll: true }); }
        return;
      }
      if (a === 'edit') { LK.edit = LK.edit === b.dataset.c ? '' : b.dataset.c; return render(); }
      if (a === 'fold') { LK.fold = LK.fold === b.dataset.c ? '' : b.dataset.c; LK.more = ''; LK.rename = ''; return renderTools(); }
      if (a === 'more-item') { LK.more = LK.more === b.dataset.id ? '' : b.dataset.id; LK.rename = ''; return renderTools(); }
      if (a === 'run-sel') { const t = env.selected(); return t && runToken(t.verseId); }
      if (a === 'run-sugg') { const x = sugg[k]; return x && start(LC.fromWord(x.lemma, x.strong, x.sense), { dom: true }); }
      if (a === 'run-item' && it) return start(env.isOT(env.place().ref.book) && LC.needsPlace(it.q) ? LC.setScope(it.q, 'nt') : it.q);
      if (a === 'retry') return execute(true);
      if (a === 'step') { LK.q = LC.clone(LK.steps[k].q); clearEdit(); return execute(true); }
      if (a === 'home') { LK.peek = null; LK.scroll = env.panel.scrollTop; LK.view = 'home'; clearEdit(); return render(); }
      if (a === 'results') {
        /* 結果は調べ始めた箇所のもの。別の箇所へ移っていたら、いまの箇所で当て直す */
        LK.view = 'result'; LK.peek = null; clearEdit();
        if (env.place().key === LK.origin.key) LK.origin = env.place();   /* 選んでいる語・節（戻り先と記録の起点）は、いまのものにする */
        if (env.place().key !== LK.origin.key && !env.backKeys().includes(LK.origin.key)) return start(LK.q);
        return render();
      }
      if (a === 'back') return env.back(LK.origin);
      if (a === 'open') { LK.scroll = env.panel.scrollTop; return env.open(LK.rows[k], LK.origin); }
      if (a === 'peek') {
        LK.scroll = env.panel.scrollTop; LK.peek = LK.peekFrom = k; LK.peekTop = 0;
        render();
        const f = env.panel.querySelector('[data-lk="read"]');
        if (f) f.focus({ preventScroll: true });
        return;
      }
      if (a === 'peek-prev' || a === 'peek-next') {
        const to = LK.peek + (a === 'peek-prev' ? -1 : 1);
        if (!LK.rows[to]) return;
        LK.peek = to; LK.peekTop = 0; env.panel.dataset.view = '';
        render();
        const f = env.panel.querySelector(`[data-lk="${a}"]`);
        if (f && f.disabled) env.panel.querySelector('[data-lk="read"]').focus({ preventScroll: true });
        return;
      }
      if (a === 'peek-off') {
        const was = LK.peek; LK.peek = null;
        if (was !== LK.peekFrom) { LK.shown = Math.max(LK.shown, was + 1); jumpTo = was; }   /* 前後の結果へ進んでいたら、その行を見える所に出す */
        render();
        const f = env.panel.querySelector(`[data-lk="peek"][data-k="${was}"]`);
        if (f) f.focus({ preventScroll: true });
        return;
      }
      if (a === 'read') {
        const r = LK.rows[LK.peek];
        if (!r) return;
        const snap = snapshot();
        LK.peek = null; LK.view = 'home';   /* 移った先の辞書は、その箇所の語の塊から（結果は「さきほどの結果を開く」）。戻ったときは控え（snap）のプレビュー */
        return env.open(r, LK.origin, snap);
      }
      if (a === 'more') {
        const from = LK.shown;
        LK.shown = Math.min(LK.rows.length, LK.shown + PAGE);
        env.panel.querySelector('.cmp-lk-rows').insertAdjacentHTML('beforeend', LK.rows.slice(from, LK.shown).map((r, i) => rowHtml(r, from + i)).join(''));
        b.outerHTML = moreHtml();
        fillRows(env.panel, from, LK.shown);
        const f = env.panel.querySelector(`.cmp-lk-r[data-k="${from}"] [data-lk="open"]`);
        if (f) f.focus({ preventScroll: true });
        return;
      }
      if (a === 'rec') return env.record(recordRow(LK.rows[k]), env.placeName(rowRef(LK.rows[k])), LK.origin, `[data-lk="rec"][data-k="${k}"]`);
      if (a === 'pin' && it) {
        if (it.pin) forget(it);
        LC.setPin(list, it.id, !it.pin);
        LK.rename = ''; LK.more = '';
        env.toast(save() ? (it.pin ? `探し方を保存しました。「${env.isMobile() ? '辞書」の「保存した探し方」' : '調べる」の一覧'}からいつでも使えます。` : '探し方の保存をやめました。') : 'この端末に保存できませんでした。');
        sync(true);
        return render();
      }
      if (a === 'rename') { LK.rename = b.dataset.id; return render(); }
      if ((a === 'up' || a === 'down') && it) {
        LC.movePin(list, it.id, a === 'up' ? -1 : 1);
        if (!save()) env.toast('この端末に保存できませんでした。');
        sync(true);
        render();
        const f = [a, a === 'up' ? 'down' : 'up'].map((x) => homeEl().querySelector(`[data-lk="${x}"][data-id="${CSS.escape(it.id)}"]`)).find((x) => x && !x.disabled);
        if (f) f.focus({ preventScroll: true });   /* 端まで動かしたら、反対向きのボタンへ */
        return;
      }
      if (a === 'del' && it) {
        const g = it.pin ? forget(it) : null;
        const back = () => { gone = gone.filter((x) => x !== g); return put([...list, it]); };   /* 印を外してあるので、もう一度アカウントに入る */
        const put = (l, t) => { list = l; if (!save()) env.toast('この端末に保存できませんでした。'); else if (t) env.toast(t, { undo: back }); if (g) sync(true); render(); };
        return put(list.filter((x) => x !== it), it.pin ? '保存した探し方を消しました。' : '');
      }
    }
    env.panel.addEventListener('click', (e) => { const b = e.target.closest('[data-lk]'); if (b && !b.disabled) act(b); });
    /* 欄の入力。「調べる」の面と、辞書タブの上部（mount）で共通（上部のボタンは、辞書の面のクリックから act に届く） */
    function wire(p) {
      p.addEventListener('change', (e) => {
        if (e.target.matches('[data-rl]')) { relInput(e.target); return; }
        if (e.target.closest('[data-lk-edit]')) { editChange(e.target); return; }
        if (e.target.matches('[data-lk-xf]')) { LK.add.field = e.target.value; fillPick(); return; }
        if (e.target.matches('[data-lk-x] [data-lk-dom="top"]')) {   /* 領域を選んだら、下位の欄を出す */
          dict.domains().then((data) => { const box = e.target.closest('.cmp-lk-dom'); if (box && box.isConnected) box.outerHTML = domPickHtml(data, e.target.value ? { code: e.target.value, all: true } : null); });
        }
      });
      p.addEventListener('toggle', (e) => { if (e.target.matches('.is-paste')) LK.pxOpen = e.target.open; else if (e.target.matches('.cmp-lk-fx')) LK.fxOpen = e.target.open; else if (e.target.matches('.cmp-lk-cond')) LK.condOpen = e.target.open; }, true);
      p.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && e.target.matches('[data-lk-fxt], [data-lk-pxt]')) { e.preventDefault(); if (e.target.matches('[data-lk-pxt]')) runPasted(e.target.value); else applyFormula(e.target.value); } });
      p.addEventListener('input', (e) => { if (e.target.closest('[data-lk-find]')) { LK.text = e.target.value; if (!LK.text && LK.find) find(''); } else if (e.target.closest('[data-lk-word]')) LK.wtext = e.target.value; else if (e.target.closest('[data-lk-xword]')) LK.xtext = e.target.value; else if (e.target.closest('[data-lk-rword]')) LK.rtext = e.target.value; else if (e.target.matches('[data-lk-fxt]')) LK.fx = Object.assign({ msg: '', start: 0, end: 0 }, LK.fx, { text: e.target.value }); else if (e.target.matches('[data-lk-pxt]')) LK.px = { text: e.target.value, msg: '', start: 0, end: 0 }; });   /* 打ちかけの文字は、描き直しても残す */
      p.addEventListener('submit', (e) => {
        e.preventDefault();
        if (e.target.matches('[data-lk-fxform]')) { applyFormula(e.target.querySelector('textarea').value); return; }
        if (e.target.matches('[data-lk-pxform]')) { runPasted(e.target.querySelector('textarea').value); return; }
        const v = e.target.querySelector('input').value;
        if (e.target.matches('[data-lk-xword]')) { findPick(v); return; }
        if (e.target.matches('[data-lk-rword]')) { findRel(v); return; }
        if (e.target.matches('[data-lk-find]')) { find(v); return; }
        if (e.target.matches('[data-lk-word]')) { findWord(v); return; }
        const it = list.find((x) => x.id === e.target.dataset.lkName);
        if (it) { it.name = v.trim().slice(0, 60); save(); if (it.pin) sync(true); }
        LK.rename = '';
        render();
      });
    }
    wire(env.panel);
    return { render, hide, act, entryHtml, mount, isOpen, toHome, restore, rerun: (s) => start(s.q, { vid: s.vid }), runToken, markRecords, state: LK, list: () => list };
  }
  window.CompareLookup = { create };
})();
