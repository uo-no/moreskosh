/*
 * compare-lookup.js — FishGate の「調べる」側の画面（キュー #739）
 *
 * 照合・件数・履歴の形は lookup-core.js（DOM なし）、ここは描画と操作だけ。箇所の移動・語の選択・記録は compare-page.js が env で渡す
 * （この画面から箇所の状態を直接は変えない）。
 *
 * PC（右の面の「辞書」タブ、#901）もスマホ幅のパネルの「辞書」も同じ作り（違いは結果の並べ方と、結果の行を押したときの動き）。
 * 入口は、開いた語の中の「用例を調べる」（entryHtml）1つだけ（#918）。押すと、条件を1問ずつ答える画面（LK.view＝'ask'、#946）が辞書タブの中身と入れ替わって出る。
 *   ・質問は ASKS の9問。始まりの条件は「この語」と「この箇所での語義」（#949）。ほかの質問は「問わない／すべて」。いつでも画面の下の「この条件で検索」で結果（LK.view＝'result'）へ進める
 *   ・選んだ条件（LK.build）は、検索したときに LK.q になる。結果のチップからは、その条件の質問を開く・外すだけで、条件を変える欄は質問の画面にしかない
 * 同じ箇所の同じ語でもう一度押したときは、最初の質問に戻さず、直前の条件と結果を開く（reopen）。
 * ほかの探し方は、すべて結果の画面の中から始める：緩め方の階段、検索式、「または」「ではない」、保存した探し方・最近（toolsHtml。中心の語を、開いた語に当て直して調べる）
 * 条件は、チップと検索式のどちらからでも変えられる（#749）。「または」「ではない」を含む形（q.expr）は、入れ子のチップで出す。
 * 関係の条件（#750）：質問では、その語が実際に持つ関係の候補を3件まで先に出す。変える欄（relFormHtml）は、質問と入れ子のチップで同じもの。
 * 関係の索引（lookup/rel/<書>.json）は、候補を出すときは開いている書だけ、件数を数えるときに全部を取る。
 * 主語と、相手の語・前置詞句・補語のどれか1つは、同時に指定できる（#751、q.rel と q.rel2）。節の肯定・否定（q.pol）も条件にできる。
 * 元の箇所（LK.origin）：調べ始めた箇所。結果の節を開いても変わらず、範囲（この箇所／この書／この著者）と記録の起点は元の箇所のまま。
 * 保存した探し方は、アカウント（表 saved_lookups、#752）と、この端末の控え（localStorage の prep_lookup_v1）。最近の探し方は端末だけ。聖書の本文は保存しない（条件だけ）。
 *   表がまだ無い（SQL の実行前）・つながらないときは、端末の控えだけで従来どおり動き、次に開いたときに合わせる（合わせ方は LookupCore.mergeSaved）。
 * 当て直し（#752・#918）：保存した探し方・最近の中心の語だけを、開いた語に替えて実行する。元の保存は変えない。中心の語が1つに決まらない探し方は、そのままの条件で調べる。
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

  let storeRev = 0;   /* 保存した探し方を最後に書いた面が分かる番号（#955：PC で用例の列が2つ以上あるとき、面どうしで一覧をそろえる） */
  function create(env) {
    const { esc, ICO, getJson, dict } = env;
    const LK = { peek: null, condOpen: false, fold: '', more: '', word: null, view: 'home', q: null, build: null, buildOf: '', step: 'word', wopen: false, slot: 'rel', origin: null, res: null, steps: [], cover: null, shown: PAGE, busy: false, err: '', hid: '', gen: 0, rename: '', renameIn: '', sel: null, add: null, xtext: '', xfind: '', xword: null, cands: [], rtext: '', rfind: '', fx: null, fxOpen: false, scroll: 0, vid: null, rows: [], only: null, wtext: '', wfind: '', from: null, no: null };
    const drafts = new Map();   /* verseId → その語の、この箇所での語義・形・役割（質問で「この箇所」と示す） */
    let homeTop = null;   /* 質問の画面で読んでいた位置（スマホ幅） */
    const toolsEl = () => env.panel.querySelector('.cmp-dt');   /* 結果の画面の中の、保存した探し方・最近（#918） */
    const relCands = new Map();   /* verseId → その語の関係の候補（#750） */
    let ix = null, ixP = null, relP = null, list = [], away = [], gone = [], joined = '', owner = '', rev = storeRev;   /* away＝別のアカウントの控え、gone＝消したことをまだ伝えていない行、joined＝合わせたことのあるアカウント */
    load();

    function load() {
      let d = null;
      try { d = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (_) { /* 読めなければ空から */ }
      d = d || {};
      list = LC.cleanList(d.list); away = LC.cleanList(d.away);
      gone = (Array.isArray(d.gone) ? d.gone : []).filter((g) => g && typeof g.id === 'string' && typeof g.u === 'string');
      joined = typeof d.joined === 'string' ? d.joined : '';
    }
    /* ほかの面が保存していたら、読み直してから使う（古い一覧で上書きしない） */
    function fresh() { if (rev === storeRev) return; rev = storeRev; load(); split(); }
    function save() { rev = ++storeRev; try { localStorage.setItem(STORE, JSON.stringify(Object.assign({ v: 1, list }, away.length ? { away } : {}, gone.length ? { gone } : {}, joined ? { joined } : {}))); return true; } catch (_) { return false; } }

    /* ───────── 保存した探し方のアカウント保存（#752） ───────── */
    let dest = 'wait', syncing = false, again = false, syncAt = 0;   /* dest：'wait'｜'account'｜'local'（表がまだ無い）｜'error' */
    let seen = '';   /* いま画面に出ている一覧 */
    const shownKey = () => JSON.stringify(LC.pins(list).map((x) => [x.id, x.name]).concat(list.filter((x) => !x.pin).map((x) => x.id)));
    const uid = () => { const A = env.account(), u = A && A.user && A.user(); return u ? u.id : ''; };
    /* 同じ端末で別のアカウントに替わったら、前のアカウントの控えは出さない（印の無い項目はそのまま） */
    function own() {
      const u = uid();
      fresh();
      if (u === owner) return;
      owner = u; dest = 'wait'; syncAt = 0;
      split();
    }
    function split() {
      const all = [...list, ...away];
      list = all.filter((x) => !x.u || x.u === owner); away = all.filter((x) => x.u && x.u !== owner);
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
      fresh();
      if (!rows) { dest = 'local'; gone = gone.filter((g) => g.u !== u); save(); return; }
      const first = joined !== u, m = LC.mergeSaved(list, gone, rows, u, first);
      const del = gone.filter((g) => g.u === u).map((g) => g.id), hit = rows.map((r) => r.id).filter((id) => del.includes(id));
      list = m.list;
      save();
      if (hit.length) await A.savedLookups.remove(hit);
      if (m.put.length) await A.savedLookups.put(m.put);
      fresh();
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
      const p = toolsEl(), f = document.activeElement;
      if (!p) return;
      const d = p.querySelector('[data-lk-dest]');
      if (d) d.textContent = destNow();
      /* 一覧の中身が変わったときだけ描き直す（操作の途中でボタンを入れ替えない）。打っている途中も描き直さない */
      if (shownKey() !== seen && !LK.rename && !(p.contains(f) && f.matches('input, textarea, select'))) renderTools();
    }
    /* 一覧には説明を置かない（#871・#903）。アカウントに保存できなかったことの知らせだけ出す */
    const destNow = () => (dest === 'error' && LC.pins(list).length ? 'いまはアカウントに保存できないため、保存した探し方はこの端末に置いています。次に開いたときに、もう一度アカウントに合わせます。' : '');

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
    /* ギリシャ語の部分に書体を当てる */
    const grk = (t) => esc(t).replace(/[\u0370-\u03FF\u1F00-\u1FFF][\u0300-\u036F\u0370-\u03FF\u1F00-\u1FFF]*/g, '<span lang="grc">$&</span>');
    const candsNow = () => (LK.view === 'result' ? LK.cands : []);
    const sameRel = (a, b) => !!a && !!b && LC.relFormula(a) === LC.relFormula(b);
    const candTitle = (c) => (c.split ? '注記（subjref と frame の A0）が、この動詞の主語に違う語を指しています。両方を候補に出します。' : '');
    const isRelSlot = (c) => LC.SLOTS.includes(c);
    /* 結果の画面の条件のチップ（#946）：選んだ条件だけを出す。名前を押すとその質問を開き、× で外す。変える欄はここには置かない */
    function chipHtml(c, label, name, off) {
      const s = String(label);
      return `<span class="cmp-lk-chip on${off === 'not' ? ' is-not' : ''}" data-chip="${c}"><button type="button" class="cmp-lk-t" data-lk="ask" data-c="${c}" aria-label="${esc(`${s}（${name}の質問を開く）`)}">${grk(s)}</button>${off ? `<button type="button" class="cmp-lk-e" data-lk="off" data-c="${c}" aria-label="${esc(`${s}を外す`)}" title="外す">${ICO('close', 14)}</button>` : ''}</span>`;
    }
    const chipsHtml = (q, o) => (q.expr ? treeHtml(q) : '')
      + `<div class="cmp-lk-chips" role="group" aria-label="選んだ条件">${q.expr ? '' : LC.activeConds(q).map((c) => chipHtml(c, LC.condText(q, c, LABELS), ASK_NAME[askOf(c)], isRelSlot(c) && q[c].not ? 'not' : 'on')).join('')}`
      + chipHtml('scope', `範囲：${scopeName(q.scope, o, q)}`, ASK_NAME.scope, q.scope === 'nt' ? '' : 'on')
      + chipHtml('show', `並べ方：${showName(q, LC.showOf(q))}`, ASK_NAME.show, LC.showOf(q) === 'rows' ? '' : 'on')
      + '<button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="ask">条件を変える</button></div>'
      + (LC.activeConds(q).length && !q.expr ? '<button type="button" class="cmp-lk-link app-btn app-btn--sm" data-lk="x-tree">「または」「ではない」を使う</button>' : '');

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

    /* ───────── 関係を変える欄（#750）。質問（data-slot の枠ごと）と、入れ子のチップ（LK.add.field＝'rel'）で共通 ───────── */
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
    /* only＝選べる関係の種類（語の品詞・もう1つの関係と合うもの。#751）、slot＝質問での枠（'rel'｜'rel2'） */
    function relFormHtml(r, cands, tree, only, slot) {
      const typed = !slot || slot === LK.slot ? LK.rtext : '';
      const sel = (k, label, first, items, cur) => `<label class="cmp-lk-f"><span>${label}</span><select class="app-input app-input--sm" data-rl="${k}">${first === null ? '' : `<option value="">${first}</option>`}${items.map(([v, l]) => `<option value="${esc(String(v))}"${String(v) === String(cur === undefined ? '' : cur) ? ' selected' : ''}>${esc(String(l))}</option>`).join('')}</select></label>`;
      let h = tree && cands.length ? `<div class="cmp-lk-chips" role="group" aria-label="この箇所の関係">${cands.map((c, k) => `<span class="cmp-lk-chip${sameRel(c.rel, r) ? ' on' : ''}"><button type="button" class="cmp-lk-t" data-lk="rel-cand" data-c="${k}" aria-pressed="${sameRel(c.rel, r)}">${grk(LC.relChip(c.rel))}</button></span>`).join('')}</div>` : '';
      h += `<label class="cmp-lk-f"><span>関係</span><select class="app-input app-input--sm" data-rl="rel"><option value="">選ばない</option>${REL_GROUP.map(([g, a]) => [g, only ? a.filter((k) => only.includes(k)) : a]).filter(([, a]) => a.length).map(([g, a]) => `<optgroup label="${g}">${a.map((k) => `<option value="${k}"${r && r.rel === k ? ' selected' : ''}>${LC.REL[k].label}</option>`).join('')}</optgroup>`).join('')}</select></label>`;
      if (!r && slot === 'rel2') return h + '<p class="cmp-lk-note">もう1つの関係を選ぶと、同じ動詞が両方を持つ用例だけを探します。</p>';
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
          + `<form class="cmp-lk-find" data-lk-rword><input class="app-input app-input--search" type="search" value="${esc(typed)}" aria-label="${word}を探す" placeholder="θεός・愛・G26" autocapitalize="off" autocorrect="off" spellcheck="false"><button type="submit" class="cmp-btn app-btn app-btn--sm">探す</button></form><div data-lk-rsugg></div>`;
      }
      if (!tree) h += `<label class="cmp-lk-o"><input type="checkbox" data-rl="not"${r.not ? ' checked' : ''}><span>この関係がない用例を探す</span></label>`;
      return h + `<p class="cmp-lk-note">${relNote(r)}${use.includes('dist') && !LC.canDist(r) ? '距離と順序は、出所が「本文」のときだけ使えます。' : ''}${!tree && r.not ? NOT_NOTE : ''}</p>`;
    }
    /* いま変えている関係と、その入れ替え */
    const inTree = () => !!LK.add && LK.add.field === 'rel';
    async function relChange(fn) {
      if (inTree()) { LK.add.rel = LC.cleanRel(fn(LK.add.rel ? Object.assign({}, LK.add.rel) : null)); return fillPick(); }
      const q0 = LK.build, r = LC.cleanRel(fn(q0[LK.slot])), q = LC.putRel(q0, LK.slot, r);
      LK.slot = (r && LC.slotOf(q, r)) || LK.slot;   /* 主語が先に並ぶので、枠が入れ替わることがある。触っている欄は同じ関係を追う */
      return answer(keepRole(q0, q), true);
    }
    function relInput(el) {
      const k = el.dataset.rl, v = el.type === 'checkbox' ? el.checked : el.value;
      LK.rfind = ''; LK.rtext = '';
      /* 関係そのものを替えたら、相手・格などの指定は持ち越さない（意味が変わるため）。「ない」は保つ */
      return relChange((r) => (k === 'rel' ? (v ? { rel: v, not: !!r && r.not } : null) : Object.assign({}, r, { [k]: k === 'dist' ? Number(v) || 0 : v })));
    }
    async function findRel(text) {
      LK.rfind = text;
      await suggestInto(inTree() ? '[data-lk-rsugg]' : `[data-slot="${LK.slot}"] [data-lk-rsugg]`, text, () => LK.rfind === text, 'rel-word', true);
    }
    async function findPick(text) {
      LK.xfind = text;
      const a = await suggestInto('[data-lk-xsugg]', text, () => LK.xfind === text, 'x-word');
      if (a) xsugg = a;
    }
    async function putAtom(atom) {
      const q = current(), add = LK.add;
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
    const FX_HELP = '<p class="cmp-lk-note">使えるのは AND・OR・NOT・括弧です。条件は1つの語にかかります（本文の違いだけは節にかかります）。clause = negative は否定の節、affirmative は肯定の節です。最後の IN の行は範囲です。例：(case = dative OR case = accusative) AND NOT lemma = "θεός"。関係は object(case = dative)、pp(prep = "εἰς", case = accusative)、subject(lemma = "θεός", source = text) のように書きます（source は text＝本文、note＝注記のみ、both＝両方）。同時に指定できる関係は2つまでです。</p>';
    function fxHtml(q, o) {
      const now = LC.activeConds(q).length ? LC.formula(ix, q, o.ref) : '';
      const fx = LK.fx, text = fx ? fx.text : now;
      const bad = fxErrHtml(fx, '条件は書き換える前のままです。式を直して、もう一度「式を反映する」を押してください。');
      const solo = env.solo();   /* #928：主な操作は「式を反映する」だけ。書き方は、開いた中に置く */
      return `<details class="cmp-lk-fx"${LK.fxOpen || (fx && fx.msg) ? ' open' : ''}><summary>検索式を見る・書き換える${solo ? ICO('down', 16) : ''}</summary><form data-lk-fxform><textarea class="app-input" data-lk-fxt rows="${Math.min(10, Math.max(3, text.split('\n').length + 1))}" aria-label="検索式" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder='lemma = "λόγος" AND case = dative'>${esc(text)}</textarea>`
        + `<div class="cmp-lk-ra"><button type="submit" class="cmp-btn${solo ? ' cmp-btn-primary app-btn--primary' : ''} app-btn app-btn--sm">式を反映する</button><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="fx-reset">元に戻す</button><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="fx-copy">式をコピー</button></div></form>${bad}`
        + (solo ? `<details class="cmp-lk-fxh"><summary>書き方${ICO('down', 16)}</summary>${FX_HELP}</details>` : FX_HELP) + '</details>';
    }
    async function applyFormula(text) {
      const view = LK.view, q = current();
      const [, entries, domains] = await Promise.all([ensureIndex(), dict.index(), dict.domains()]);
      if (LK.view !== view || !q) return;
      LK.fxOpen = true;
      if (!ix || !entries || !domains) { LK.fx = { text, msg: NO_DATA, start: 0, end: 0 }; return render(); }
      const r = LC.parse(text, { ix, entries, domains, origin: LK.origin.ref, prev: q, labels: LABELS });
      if (!r.ok) {
        LK.fx = { text, msg: r.message, start: r.start, end: r.end };
        return showFxErr('[data-lk-fxt]', r);
      }
      apply(r.q);
    }
    const clearPick = () => { LK.rtext = ''; LK.rfind = ''; LK.sel = null; LK.add = null; LK.xtext = ''; LK.xfind = ''; LK.fx = null; };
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
    const showName = (q, s) => (s === 'dist' && (q.scope === 'here' || q.scope === 'book') ? '章ごとの数' : LC.SHOW_LABEL[s]);
    /* 探し方の日本語の文（#742）。チップより先に見せる */
    const sentence = (q, o) => { const at = q.scope === 'author' && q.author ? `${q.author.label}の書` : scopeName(q.scope, o, q); return LC.sentence(q, LABELS, at) || `${at}の、すべての節を探します。`; };
    const sentenceHtml = (q, o) => `<p class="cmp-lk-say" data-lk-say>${esc(sentence(q, o))}</p>`;
    /* 語の詳細（語義のカード）の中の、ただ1つの入口（#771・#918）：条件のチップは並べず、「用例を調べる」1つ。条件は、押した先で1問ずつ答える（#946） */
    const entryHtml = (vid) => env.entryLink(vid, 'use', 'data-lk="run-token"', 'search', '用例を調べる');   /* 開き方は compare-page.js の entryLinkHtml */

    /* ───────── 条件を1問ずつ答える画面（#946） ─────────
       LK.build＝答えの途中（選んだものだけを持つ。外した値は残さない）、LK.step＝いまの質問、LK.buildOf＝どの結果（LK.q）から始めた答えか */
    const ASKS = ['word', 'sense', 'form', 'rel', 'pol', 'dom', 'na28', 'scope', 'show'];
    const ASK_NAME = { word: '語', sense: '語義', form: '形', rel: '役割・関係', pol: '節の肯定・否定', dom: '意味の分類', na28: '本文の違い', scope: '範囲', show: '並べ方' };
    const ASK_H = { word: '語はどうしますか？', sense: '語義はどうしますか？', form: '形で絞りますか？', rel: '役割・関係で絞りますか？', pol: '節の肯定・否定で絞りますか？', dom: '意味の分類で絞りますか？', na28: '本文の違いがある節だけにしますか？', scope: '範囲はどこまでにしますか？', show: 'どう並べますか？' };
    const askOf = (c) => (c === 'role' || c === 'rel2' ? 'rel' : c);
    const thisLemma = () => LK.word.lemma.normalize('NFC');
    const isThis = (q) => q.on.word && q.lemma === thisLemma();
    /* 始まりの条件（#949）：この語と、この箇所での語義（記載がない語は語だけ）。候補が複数の語義は全部入れる（1つに決めない）。関係と範囲「この箇所」は入れない */
    const firstDraft = () => {
      const d = drafts.get(LK.word.verseId);
      return LC.setWord(LC.blank('nt'), { lemma: thisLemma(), strong: LK.word.strong || '', sense: d && d.sense ? LC.clone(d.sense) : null });
    };
    /* 中心の語の品詞（決まらないときは null）。関係と節の肯定・否定は、品詞が合うときだけ選べる */
    function classesNow(q) {
      if (q.on.form && q.form && q.form.class) return [q.form.class];
      if (!q.on.word) return null;
      const a = ix ? [...LC.classesOf(ix, q.lemma)] : isThis(q) && LK.word.class ? [LK.word.class] : [];
      return a.length ? a : null;
    }
    const fits = (cls, need) => !cls || cls.some((c) => need.includes(c));
    /* 出す質問：語義は語が決まっているとき、節の肯定・否定は動詞がありうるときだけ。「または」「ではない」の形は、範囲と並べ方だけ */
    const asks = (q) => (q.expr ? ['scope', 'show'] : ASKS.filter((s) => (s === 'sense' ? q.on.word || q.on.sense : s === 'pol' ? fits(classesNow(q), ['verb']) : true)));
    /* 結果の条件を答えの形にする：外してある値を落とす（質問では「問わない」と見える） */
    function settle(q0) {
      const q = LC.clone(q0);
      if (q.expr) return q;
      if (!q.on.word) { q.lemma = ''; q.strong = ''; }
      for (const c of ['sense', 'form', 'role', 'rel', 'rel2', 'pol', 'dom']) if (!q.on[c]) q[c] = null;
      return q;
    }
    const keepRole = (from, q) => { if (from.on.role) { q.role = from.role; q.on.role = true; } return q; };   /* 関係を選んでも、選んである役割は外さない */
    /* 語・品詞を替えて成り立たなくなった条件を外す */
    function fit(q) {
      const cls = q.expr ? null : classesNow(q), lost = [];
      if (!cls) return { q, lost };
      if (q.pol && !fits(cls, ['verb'])) { q.pol = null; q.on.pol = false; lost.push(ASK_NAME.pol); }
      const bad = LC.relsOf(q).filter((r) => !fits(cls, LC.REL[r.rel].cls));
      for (const r of bad) { q = keepRole(q, LC.putRel(q, LC.slotOf(q, r), null)); lost.push(`関係（${LC.REL[r.rel].label}）`); }
      return { q, lost };
    }
    /* 答えを入れる。refill＝いまの質問の欄も描き直すか（選択肢の印だけが変わるときは、触った欄をそのままにする） */
    function answer(q0, refill) {
      const { q, lost } = fit(q0);
      LK.build = q;
      if (lost.length) env.toast(`いまの語・品詞では使えない条件を外しました：${lost.join('、')}`);
      touchAsk();
      if (refill) fillAsk();
      askCount();
    }
    function setSlot(el) { const b = el.closest('[data-slot]'); if (b && b.dataset.slot !== LK.slot) { LK.slot = b.dataset.slot; LK.rfind = ''; LK.rtext = ''; } }
    function pickCand(c) {
      const q = LK.build, s = LC.slotOf(q, c.rel);
      LK.rfind = ''; LK.rtext = '';
      return answer(keepRole(q, s ? LC.putRel(q, s, null) : LC.addRel(q, c.rel)), true);
    }
    /* 結果から質問へ。step（チップ）があれば、その結果の条件でその質問を。無ければ、答えの途中の続きか、結果の条件で */
    function openAsk(step) {
      LK.scroll = env.panel.scrollTop;
      const of = JSON.stringify(LK.q);
      if (step || LK.buildOf !== of) { LK.build = settle(LK.q); LK.buildOf = of; LK.wopen = false; }
      const s = asks(LK.build), at = step ? askOf(step) : LK.step;
      LK.view = 'ask';
      return toStep(s.includes(at) && (step || at !== s[s.length - 1]) ? at : s[0]);
    }
    function toStep(step) {
      LK.step = step; LK.slot = 'rel'; clearPick(); homeTop = null;
      env.panel.dataset.view = '';   /* 質問が替わったら先頭から */
      render();
      const h = env.panel.querySelector('.cmp-ask-h');
      if (h) h.focus({ preventScroll: true });
    }
    function runAsk() {
      LK.q = LC.clone(LK.build); LK.buildOf = JSON.stringify(LK.q);
      LK.cands = (LC.centerOf(LK.q) === thisLemma() && relCands.get(LK.word.verseId)) || [];
      LK.view = 'result'; LK.scroll = 0; LK.res = null; LK.steps = []; LK.condOpen = false; clearPick();
      env.panel.dataset.view = '';
      env.panel.tabIndex = -1; env.panel.focus({ preventScroll: true });
      return execute(true);
    }
    function progHtml(q) {
      const s = asks(q), i = s.indexOf(LK.step) + 1;
      return `<p class="cmp-ask-n">${i} / ${s.length}</p><div class="cmp-ask-bar" role="progressbar" aria-label="質問の進み具合" aria-valuemin="1" aria-valuemax="${s.length}" aria-valuenow="${i}" aria-valuetext="${s.length}問中${i}問目">${s.map((_, k) => `<i${k < i ? ' class="on"' : ''} aria-hidden="true"></i>`).join('')}</div>`;
    }
    function navHtml(q) {
      const s = asks(q), i = s.indexOf(LK.step), b = (a, label) => `<button type="button" class="cmp-btn app-btn" data-lk="${a}">${label}</button>`;
      return (i > 0 ? b('ask-prev', '前の質問') : '') + (i < s.length - 1 ? b('ask-next', '次の質問') : '');
    }
    function askHtml() {
      const q = LK.build;
      return `<div class="cmp-ask-top">${LK.q ? '<button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="ask-off">← 結果へ</button>' : homeBtn()}<button type="button" class="cmp-lk-link app-btn app-btn--sm" data-lk="ask-clear">はじめから</button></div>`
        + `<div data-ask-prog>${progHtml(q)}</div><h2 class="cmp-ask-h" id="cmp-ask-h" tabindex="-1">${ASK_H[LK.step]}</h2>`
        + `<div class="cmp-ask-b" data-lk-ask="${LK.step}" role="group" aria-labelledby="cmp-ask-h"></div>`
        + `<div class="cmp-ask-now"><p class="cmp-lk-note">いまの条件</p>${sentenceHtml(q, LK.origin)}</div>`
        + `<div class="cmp-ask-foot"><p class="cmp-lk-note" data-ask-why role="status"></p><div class="cmp-ask-nav" data-ask-nav>${navHtml(q)}</div>`
        + `<button type="button" class="cmp-btn cmp-btn-primary app-btn app-btn--primary" data-lk="run-ask">${ICO('search', 18)}<span>この条件で検索<span data-ask-n></span></span></button></div>`;
    }
    /* 答えが変わったとき：文と進み具合だけを替える */
    function touchAsk() {
      const p = env.panel, q = LK.build, say = p.querySelector('.cmp-ask-now [data-lk-say]');
      if (LK.view !== 'ask' || !say) return;
      say.textContent = sentence(q, LK.origin);
      p.querySelector('[data-ask-prog]').innerHTML = progHtml(q);
    }
    /* 「この条件で検索」の件数。実測だけを出し、数えられないうちは出さない */
    let countT = 0;
    function askCount() {
      const q = LK.build, set = (n2, why) => { const p = env.panel, a = p.querySelector('[data-ask-n]'); if (!a) return; a.textContent = n2; p.querySelector('[data-ask-why]').textContent = why || ''; };
      const still = () => LK.view === 'ask' && LK.build === q;
      clearTimeout(countT);
      set('');
      countT = setTimeout(async () => {
        const had = !!ix;
        await ensureIndex();
        if (!still() || !ix) return;
        if (!had) { touchAsk(); if (['form', 'rel', 'scope'].includes(LK.step)) fillAsk(); }   /* 品詞・著者の名前は、索引を読んで決まる */
        if (LC.relUsed(q)) { await ensureRel(); if (!still()) return; }
        const u = LC.usable(ix, q, LK.origin.ref), r = u.ok ? LC.run(ix, q, LK.origin.ref, { countOnly: true }) : null;
        set(r ? `（${n(r.count)}節）` : '', u.reason);
      }, 120);
    }
    /* 欄を描き直しても、触っていた欄に焦点を戻すための目印 */
    function askFocus(box) {
      const e = document.activeElement;
      if (!box.contains(e)) return '';
      const d = e.dataset, slot = e.closest('[data-slot]') ? `[data-slot="${LK.slot}"] ` : '', val = /^(radio|checkbox)$/.test(e.type || '') ? `[value="${CSS.escape(e.value)}"]` : '';
      return d.rl ? `${slot}[data-rl="${d.rl}"]${d.rl === 'not' ? '' : val}` : d.ask ? `[data-ask="${d.ask}"]${val}` : d.lkDom ? `[data-lk-dom="${d.lkDom}"]` : d.lk ? `[data-lk="${d.lk}"]${d.c ? `[data-c="${d.c}"]` : ''}` : '';
    }
    const HERE = '（この箇所）';
    const optHtml = (key, type, v, label, on) => `<li><label class="cmp-ask-o app-card app-card--choice"><input type="${type}" name="cmp-ask-${key}" data-ask="${key}" value="${esc(v)}"${on ? ' checked' : ''}><span>${grk(label)}</span></label></li>`;
    const optsHtml = (key, a, type) => `<ul class="cmp-ask-opts">${a.map(([v, label, on]) => optHtml(key, type || 'radio', v, label, on)).join('')}</ul>`;
    const selHtml = (key, label, first, items, cur) => `<label class="cmp-lk-f"><span>${label}</span><select class="app-input app-input--sm" data-ask="${key}"><option value="">${first}</option>${items.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
    /* 語義の一覧（語が決まっているとき） */
    async function sensesOf(q) {
      const strong = q.sense ? q.sense.strong : CD.canonicalStrong(q.strong, await dict.alias());
      const lem = strong ? await dict.lemma(strong) : null;
      return { strong, senses: (lem && lem.senses) || [] };
    }
    const ASK_BODY = {
      word(q) {
        const mode = LK.wopen ? 'other' : !q.on.word ? 'any' : isThis(q) ? 'this' : 'other';
        return optsHtml('word', [['this', `この語「${thisLemma()}」`, mode === 'this'], ['other', '別の語を探す', mode === 'other'], ['any', '問わない', mode === 'any']])
          + (mode !== 'other' ? '' : `${q.on.word ? `<p class="cmp-ask-pick">選んだ語：<b lang="grc">${esc(q.lemma)}</b></p>` : ''}<form class="cmp-lk-find" data-lk-word><input class="app-input app-input--search" type="search" value="${esc(LK.wtext)}" aria-label="語を探す" placeholder="λόγος・愛・G26" autocapitalize="off" autocorrect="off" spellcheck="false"><button type="submit" class="cmp-btn app-btn app-btn--sm">探す</button></form><p class="cmp-lk-note">ギリシャ語の見出し語、日本語の語義、Strong 番号から選べます。${q.on.word ? '' : '選ぶまでは、語を問わない条件です。'}</p><div data-lk-wsugg></div>`);
      },
      async sense(q) {
        const { strong, senses } = await sensesOf(q), d = await draftOf(LK.word), at = d && d.sense && d.sense.strong === strong && isThis(q) ? d.sense.ids : [];
        if (!senses.length) return '<p class="cmp-lk-note" role="status">この語には語義の記載がないため、選べません。次の質問へ進んでください。</p>';
        const ids = q.sense ? q.sense.ids : [];
        return optsHtml('sense', [['', 'すべて', !ids.length], ...senses.map((s) => [String(s.id), `${s.id}：${s.label}${at.includes(String(s.id)) ? HERE : ''}`, ids.includes(String(s.id))])], 'checkbox') + '<p class="cmp-lk-note">2つ以上選ぶと、そのどれかに当たる語を探します。</p>';
      },
      async form(q) {
        const F = Object.assign({ class: LABELS.pos }, CD.MORPH_JA), d = await draftOf(LK.word);
        return (d && d.form && isThis(q) ? `<button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="ask-form">この箇所と同じ形にする（${esc(LC.condText(d, 'form', LABELS))}）</button>` : '')
          + `<div class="cmp-ask-sel">${LC.FORM_KEYS.map((k) => selHtml(k, FORM_NAME[k], '問わない', Object.entries(F[k]), q.form ? q.form[k] || '' : '')).join('')}</div>`;
      },
      async rel(q) {
        const d = await draftOf(LK.word), cls = classesNow(q), role = d && isThis(q) ? d.role : '';
        const can = Object.keys(LC.REL).filter((k) => fits(cls, LC.REL[k].cls)), pair = q.rel ? LC.partners(q.rel).filter((k) => can.includes(k)) : [];
        LK.cands = (isThis(q) && relCands.get(LK.word.verseId)) || [];
        const cands = LK.cands.map((c, k) => [c, k]).filter(([c]) => can.includes(c.rel.rel));
        const slot = (s, only, label) => `<div class="cmp-ask-slot" data-slot="${s}" role="group" aria-label="${label}">${relFormHtml(q[s], cands.map(([c]) => c), false, only, s)}</div>`;
        return `<h3>役割</h3><div class="cmp-ask-sel">${selHtml('role', '役割', '問わない', Object.entries(CD.SYN_ROLE_JA).map(([v, l]) => [v, l + (v === role ? HERE : '')]), q.role || '')}</div><p class="cmp-lk-note">本文データに役割の印のある語だけが対象です（印の無い語は推定しません）。</p>`
          + '<h3>関係</h3>' + (!can.length ? '<p class="cmp-lk-note" role="status">この語の品詞では、関係は選べません。</p>'
            : (cands.length ? `<p class="cmp-lk-note">この箇所の関係</p><div class="cmp-lk-chips" role="group" aria-label="この箇所の関係">${cands.map(([c, k]) => { const on = !!LC.slotOf(q, c.rel); return `<span class="cmp-lk-chip${on ? ' on' : ''}" data-chip="cand"><button type="button" class="cmp-lk-t" data-lk="rel-cand" data-c="${k}" aria-pressed="${on}" title="${esc(candTitle(c))}">${grk(LC.relChip(c.rel))}${c.split ? '（注記が分かれる）' : ''}</button></span>`; }).join('')}</div>` : '')
            + slot('rel', can, '関係') + (pair.length ? `<h3>もう1つの関係</h3>${slot('rel2', pair, 'もう1つの関係')}` : ''));
      },
      async pol(q) {
        await draftOf(LK.word);
        const d = drafts.get(LK.word.verseId), at = d && isThis(q) ? d.pol : '';
        return optsHtml('pol', [['', '問わない', !q.pol], ...['aff', 'neg'].map((v) => [v, LC.POL_LABEL[v]]).map(([v, l]) => [v, `${l}の節${v === at ? HERE : ''}`, q.pol === v])]) + `<p class="cmp-lk-note">${POL_NOTE}</p>`;
      },
      async dom(q) {
        const { strong, senses } = q.on.word ? await sensesOf(q) : { senses: [] };
        const ds = senses.length ? await domsOf(strong, senses.map((s) => s.id)) : [], mine = (d) => !!q.dom && !q.dom.all && q.dom.code === d.code;
        return optsHtml('dom', [['', '問わない', !q.dom], ...ds.map((d) => [d.code, d.label, mine(d)])])
          + `<h3>${ds.length ? 'ほかの分類' : '分類から選ぶ'}</h3>${domPickHtml(await dict.domains(), q.dom)}<p class="cmp-lk-note">${ds.length ? '上は、この語の語義が属する分類です。' : ''}語を「問わない」にすると、同じ分類のほかの語も探せます。</p>${env.domCredit()}`;
      },
      na28: (q) => optsHtml('na28', [['', '問わない', !q.on.na28], ['1', '本文の違いがある節だけ', q.on.na28]]),
      async scope(q) {
        const o = LK.origin, me = Object.assign({}, q, { author: null });
        return optsHtml('scope', LC.SCOPES.map((s) => [s, scopeName(s, o, me), q.scope === s]))
          + (q.scope === 'author' && ix ? `<div class="cmp-ask-sel">${selHtml('author', '著者', 'いまの箇所の著者', ix.data.meta.authors.map((a) => [a.id, `${a.label}（${a.books.map(env.bookName).join('、')}）`]), q.author ? q.author.id : '')}</div>` : '')
          + '<p class="cmp-lk-note">使えるのは新約だけです。</p>';
      },
      show: (q) => optsHtml('show', LC.SHOWS.map((s) => [s, showName(q, s), LC.showOf(q) === s])),
    };
    let fillN = 0;
    async function fillAsk() {
      const box = env.panel.querySelector('[data-lk-ask]'), my = ++fillN, step = LK.step;
      if (!box) return;
      const h = await ASK_BODY[step](LK.build);
      if (my !== fillN || !box.isConnected || LK.view !== 'ask') return;
      const f = askFocus(box);
      box.innerHTML = h;
      if (step === 'word' && LK.wfind) findWord(LK.wfind);
      if (step === 'rel' && LK.rfind) findRel(LK.rfind);
      const e = f && box.querySelector(f);
      if (e) e.focus({ preventScroll: true });
    }
    async function askChange(el) {
      const k = el.dataset.ask, v = el.value;
      if (el.dataset.lkDom) {   /* 意味の分類を一覧から選ぶ：領域の全体か、その下位の1つ */
        const box = el.closest('.cmp-lk-dom'), base = LK.build, data = await dict.domains();
        if (LK.build !== base) return;
        const top = box.querySelector('[data-lk-dom="top"]').value, sub = el.dataset.lkDom === 'sub' ? v : '', name = (x) => data.domains[x][1], q = LC.clone(base);
        q.dom = !top ? null : sub ? { code: sub, label: `${name(top)} › ${name(sub)}` } : { code: top, label: `${name(top)}（全体）`, all: true };
        q.on.dom = !!q.dom;
        return answer(q, true);
      }
      if (!k) return;   /* 語を探す欄。選んだときに pick-word が入れる */
      let q = LC.clone(LK.build);
      if (k === 'word') {
        LK.wopen = v === 'other';
        if (v === 'this') q = LC.setWord(q, { lemma: thisLemma(), strong: LK.word.strong || '' });
        else { q.lemma = ''; q.strong = ''; q.on.word = false; q.sense = null; q.on.sense = false; }
        return answer(q, true);
      }
      if (k === 'sense') {
        const base = LK.build, ids = v ? [...env.panel.querySelectorAll('[data-ask="sense"]:checked')].map((x) => x.value).filter(Boolean) : [];
        const { strong, senses } = await sensesOf(base);
        if (LK.build !== base) return;
        q.sense = ids.length ? { strong, ids, label: ids.map((id) => (senses.find((s) => String(s.id) === id) || {}).label).filter(Boolean).join('／') } : null;
        q.on.sense = !!q.sense;
        return answer(q, true);
      }
      if (LC.FORM_KEYS.includes(k)) {
        q.form = Object.assign({}, q.form); if (v) q.form[k] = v; else delete q.form[k];
        q.on.form = LC.hasValue(q, 'form'); if (!q.on.form) q.form = null;
        return answer(q);
      }
      if (k === 'role' || k === 'pol') { q[k] = v || null; q.on[k] = !!v; return answer(q); }
      if (k === 'dom') { q.dom = v ? { code: v, label: el.closest('label').textContent.trim() } : null; q.on.dom = !!v; return answer(q, true); }
      if (k === 'na28') { q.on.na28 = !!v; return answer(q); }
      if (k === 'scope') return answer(LC.setScope(q, v), true);
      if (k === 'author') return answer(LC.setScope(q, 'author', (ix && ix.data.meta.authors.find((x) => x.id === v)) || null));
      if (k === 'show') { if (v === 'rows') delete q.show; else q.show = v; return answer(q); }
    }
    /* 意味の分類を一覧から選ぶ（#742）。領域の全体か、その下位の1つ */
    function domPickHtml(data, dom) {
      if (!data || !data.domains) return '<p class="cmp-lk-note" role="status">意味の分類の一覧を読み込めませんでした。接続を確かめて、もう一度お試しください。</p>';
      const all = Object.entries(data.domains), top = dom ? dom.code.slice(0, 3) : '';
      const sel = (k, label, first, items, cur) => `<label class="cmp-lk-f"><span>${label}</span><select class="app-input app-input--sm" data-lk-dom="${k}"><option value="">${first}</option>${items.map(([c, l]) => `<option value="${esc(c)}"${c === cur ? ' selected' : ''}>${esc(l[1])}</option>`).join('')}</select></label>`;
      return `<div class="cmp-lk-dom">${sel('top', '分類', '選ばない', all.filter(([c]) => c.length === 3), top)}${top ? sel('sub', '下位', '分類の全体', all.filter(([c]) => c.length > 3 && c.startsWith(top)), dom.all ? '' : dom.code) : ''}</div>`;
    }
    /* ───────── いまの探し方（結果の画面で変えたとき） ───────── */
    const current = () => LK.q;
    function apply(q) { clearPick(); LK.q = q; execute(true); }

    /* ───────── 実行 ───────── */
    /* word＝開いた語（用例を調べる）から始めるときだけ渡す。結果の画面の中から始めるときは、開いた語も元の箇所も変えない。
       cands＝その語の関係の候補も出すか（中心の語が開いた語のとき） */
    async function start(q, { word = null, cands = false, from = null } = {}) {
      if (word) { LK.word = word; LK.origin = env.place(); }
      LK.from = from; LK.no = null;
      LK.condOpen = false; LK.fold = ''; LK.more = '';
      LK.cands = (cands && LK.word && relCands.get(LK.word.verseId)) || [];
      LK.q = LC.clone(q); LK.view = 'result'; clearPick(); LK.rename = ''; LK.hid = ''; LK.scroll = 0; LK.res = null; LK.steps = [];
      env.panel.dataset.view = '';   /* 結果の画面から別の探し方へ替えたときも、先頭から */
      env.enter();
      await execute(false);
    }
    /* 開いた語から始める：最初の質問を出す（#946）。直前に調べたのが同じ箇所の同じ語なら、変えた条件と結果（まだ検索していなければ、答えの途中）をそのまま開く（#918） */
    async function runToken(vid) {
      if (LK.word && LK.word.verseId === vid && env.place().key === LK.origin.key) return reopen();
      const word = env.tokenOf(vid), q = await draftOf(word);
      if (!q) { env.toast('語義のデータを読み込めませんでした。接続を確かめて、もう一度お試しください。'); return; }
      LK.gen++;
      Object.assign(LK, { word, origin: env.place(), q: null, res: null, rows: [], steps: [], busy: false, err: '', from: null, no: null, hid: '', only: null, peek: null, scroll: 0, condOpen: false, fold: '', more: '', rename: '' });
      LK.build = firstDraft(); LK.buildOf = ''; LK.step = 'word'; LK.view = 'ask'; LK.wopen = false; LK.wtext = ''; LK.wfind = ''; clearPick();
      env.panel.dataset.view = '';
      env.enter();
      return render();
    }
    function reopen() {
      LK.view = LK.q ? 'result' : 'ask'; LK.peek = null; clearPick();
      LK.origin = env.place();   /* 選んでいる語・節（戻り先と記録の起点）は、いまのものにする */
      env.enter();
      if (LK.q && !LK.res && !LK.busy) return execute(false);   /* 読み込めなかった・途中でやめたとき */
      return render();
    }
    async function execute(changed) {
      const g = ++LK.gen;
      LK.peek = null;
      if (changed) LK.from = null;   /* 条件を変えたら、当て直しの知らせは消す */
      own();
      const wantRel = LC.relUsed(LK.q);
      const relReady = () => ix.hasRel && (ix.hasNeg || !LC.polUsed(LK.q));
      LK.busy = !ix || (wantRel && !relReady()); LK.err = ''; LK.shown = PAGE; LK.only = null; LK.rows = [];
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
      if (LC.activeConds(LK.q).length) {
        fresh();
        const r = LC.remember(list, LK.q, Date.now(), changed ? LK.hid : '');
        list = r.list; LK.hid = r.id;
        save();
      } else LK.hid = '';   /* 何も選んでいない探し方は、最近にも保存にも入れない（保存の形は条件が1つ以上あるもの） */
      env.loadRecords(LK.origin).then(() => { if (g === LK.gen) markRecords(); });
      render();
    }

    /* ───────── 結果 ───────── */
    const rowRef = (r) => ({ book: r.book, ch: r.ch, from: r.v, to: r.v });
    /* #921：記録に残す語。ふつうは開いた語と、この箇所でのその語の語義（語義の条件を替えていれば、調べた語義）。
       探し方の中心の語が開いた語と違うときは、その中心の語（語義は条件にあるときだけ。決めつけない） */
    function recordWord() {
      const q = LK.q, w = LK.word, c = LC.centerOf(q);
      const asked = !q.expr && q.on.sense ? q.sense : null;
      if (c && c !== w.lemma.normalize('NFC')) {
        const a = q.expr ? LC.atomsOf(q.expr).find((x) => x.f === 'lemma' && x.v === c) : q;
        return { lemma: c, strong: (asked && asked.strong) || (a && a.strong) || '', ids: asked ? asked.ids : [] };
      }
      const d = drafts.get(w.verseId), sense = asked || (d && d.sense);
      return { lemma: w.lemma, strong: (sense && sense.strong) || w.strong || '', ids: sense ? sense.ids : [] };
    }
    const recordRow = (r) => CD.lookupRow({ book: LK.origin.ref.book, ch: LK.origin.ch, verse: LK.origin.verse }, `${r.book} ${r.ch}:${r.v}`, LC.summary(LK.q, LABELS), recordWord());
    function recBtn(r, k) {
      const row = recordRow(r), st = env.recordState(LK.origin, row);   /* 'done'｜'ready'｜'wait'｜'error' */
      const label = { done: env.recordLabel(LK.origin, row), ready: '＋ 記録する', wait: '記録を確認中…', error: '記録を読み込めません' }[st];
      return `<button type="button" class="cmp-coll-add app-btn${env.solo() ? ' app-btn--lg' : ' app-btn--sm'}" data-lk="rec" data-k="${k}"${st === 'ready' || st === 'done' ? '' : ' disabled'}>${label}</button>`;
    }
    const headHtml = (r, here, cand, split) => `<b class="cmp-lk-ref">${esc(env.placeName(rowRef(r)))}</b>${here ? '<span class="cmp-badge">元の節</span>' : ''}${cand ? `<span class="cmp-badge is-cand" title="${esc(CD.SENSE_CANDIDATES_NOTE)}">候補を含む</span>` : ''}${split ? '<span class="cmp-badge is-cand" title="主語の注記（subjref と frame の A0）が、違う語を指しています">注記が分かれる</span>' : ''}`;
    function rowHtml(r, k) {
      const o = LK.origin;
      const here = r.book === o.ref.book && r.ch === o.ch && r.v === o.verse;
      const cand = r.hits.some((h) => h.cand), split = r.hits.some((h) => h.split);
      /* #777（スマホ幅）：行を押すと、本文は動かさず、まずこのパネルの中でその箇所を見る（peekHtml）。本文へ移るのはそこから */
      if (env.isMobile()) return `<li class="cmp-lk-r" data-k="${k}"><button type="button" class="cmp-lk-pick" data-lk="peek" data-k="${k}"><span class="cmp-lk-rh">${headHtml(r, here, cand, split)}<span class="cmp-lk-go-i" aria-hidden="true">${env.solo() ? goIcon() : '›'}</span></span>`
        + `<span class="cmp-lk-gk" lang="grc" data-gk="${k}"></span><span class="cmp-lk-ja" data-ja="${k}"></span></button><div class="cmp-lk-ra">${recBtn(r, k)}</div></li>`;
      return `<li class="cmp-lk-r" data-k="${k}"><div class="cmp-lk-rh">${headHtml(r, here, cand, split)}</div>`
        + `<p class="cmp-lk-gk" lang="grc" data-gk="${k}"></p><p class="cmp-lk-ja" data-ja="${k}"></p>`
        + `<div class="cmp-lk-ra"><button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="open" data-k="${k}">1節ずつ比べる${goIcon()}</button>${recBtn(r, k)}</div></li>`;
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
    /* #928（中身だけのページ）：節と語の数が同じなら、語の数は繰り返さない */
    const countText = (c, t) => `${n(c)}節${t && !(env.solo() && t === c) ? `（${n(t)}語）` : ''}`;
    /* #928（中身だけのページ）：先へ移る操作は右矢印で示す（開くものは下矢印、補助の操作は文字だけ。CSS の .is-solo） */
    const goIcon = () => (env.solo() ? `<span class="cmp-go" aria-hidden="true">${ICO('next', 16)}</span>` : '');
    /* 分布（#742）：書ごと（1つの書のなかなら章ごと）の節の数。押すと、その書・章の節の行を開く */
    const groupName = (x) => (x.ch ? `${x.ch}章` : env.bookName(x.book));
    function distHtml() {
      const d = LC.dist(ix, LK.q, LK.origin.ref, LK.res), max = Math.max(...d.rows.map((x) => x.count), 1);
      const none = d.rows.filter((x) => !x.count);
      return `<ol class="cmp-lk-dist" aria-label="${d.by === 'ch' ? '章ごとの節の数' : '書ごとの節の数'}">${d.rows.filter((x) => x.count).map((x) => `<li><button type="button" class="cmp-lk-dr" data-lk="only" data-c="${x.ch || x.book}"><span class="cmp-lk-dn">${esc(groupName(x))}</span><span class="cmp-adist-bar"><span style="width:${(x.count / max * 100).toFixed(1)}%"></span></span><b>${countText(x.count, x.tokens)}</b>${goIcon()}</button></li>`).join('')}</ol>`
        + (none.length ? `<p class="cmp-lk-note">当たる節の無い${d.by === 'ch' ? '章' : '書'}：${esc(none.map(groupName).join('、'))}</p>` : '')
        + `<p class="cmp-lk-note">当たった節をそのまま数えた値です（${d.by === 'ch' ? '章' : '書'}の長さはそろえていません）。${env.solo() ? '' : `押すと、その${d.by === 'ch' ? '章' : '書'}の節を開きます。`}</p>`;
    }
    const recNote = () => `<p class="cmp-lk-note">「＋ 記録する」を押すと、元の箇所（${esc(LK.origin.bookName)} ${LK.origin.ch}:${LK.origin.verse}）の記録に入ります。</p>`;
    const rowsHtml = () => `${env.isMobile() || env.solo() ? '' : recNote()}<ol class="cmp-lk-rows">${LK.rows.slice(0, LK.shown).map(rowHtml).join('')}</ol>${moreHtml()}`;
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
      const what = (s) => (s.kind === 'off' ? `${esc(s.name || LC.COND_LABEL[s.key])}を外す` : `範囲を${esc(scopeName(s.key, LK.origin, s.q))}に広げる`);
      /* #928：枠・説明・「さらに」の繰り返しは出さない。上から重なっていくことは、左の1本の線で示す（読み上げには「さらに」を残す） */
      if (env.solo()) return `<section class="cmp-lk-ladder" aria-label="緩め方"><h3>緩める</h3><ol>${LK.steps.map((s, i) => `<li><button type="button" class="cmp-lk-step" data-lk="step" data-k="${i}"><span>${i ? '<span class="app-vh">さらに</span>' : ''}${what(s)}</span><b>${countText(s.count, s.tokens)}</b>${goIcon()}</button></li>`).join('')}</ol></section>`;
      return `<section class="cmp-lk-ladder app-card" aria-label="緩め方"><h3>緩める</h3><p class="cmp-lk-note">上から順に重ねて緩めたときの件数です。押すと、その段まで緩めます。</p><ol>${LK.steps.map((s, i) => `<li><button type="button" class="cmp-lk-step" data-lk="step" data-k="${i}"><span>${i ? 'さらに' : ''}${what(s)}</span><b>${countText(s.count, s.tokens)}</b></button></li>`).join('')}</ol></section>`;
    }
    const fromKind = () => (LK.from.pin ? '保存した探し方' : '最近の探し方');
    const fromHtml = () => (!LK.from ? '' : LK.from.asIs ? `<p class="cmp-lk-note" data-lk-from>${fromKind()}「${grk(LK.from.name)}」は、差し替える語が1つに決まらないため、そのままの条件で調べています。</p>`
      : `<p class="cmp-lk-note" data-lk-from>${fromKind()}「${grk(LK.from.name)}」の語を、${grk(LK.from.lemma)} に替えて調べています。${LK.from.pin ? '元の保存はそのままです。' : ''}${{ swap: '語義の条件は、この箇所での語義に替えました。', off: '語義の条件は、この語に記載がないため外しました。' }[LK.from.sense] || ''}</p>`);
    const condNotes = (q) => (LC.activeConds(q).includes('role') ? '<p class="cmp-lk-note">役割は、本文データに印のある語だけを数えます。</p>' : '') + relNotes(q) + notNote(q);
    const namedHtml = (it) => (it && it.pin ? (LK.rename === it.id && LK.renameIn !== 'list' ? nameForm(it) : `<p class="cmp-lk-note cmp-lk-named">${it.name ? `名前：${esc(it.name)} ` : '名前は付けなくても使えます。'}<button type="button" class="cmp-lk-link app-btn app-btn--sm" data-lk="rename" data-id="${esc(it.id)}">${it.name ? '名前を変える' : '名前を付ける'}</button></p>`) : '');
    const candsNote = (R) => (R.cands ? `<p class="cmp-lk-note">うち${n(R.cands)}語は、語義の候補が複数ある語です（点線の印）。${esc(CD.SENSE_CANDIDATES_NOTE)}</p>` : '')
      + (R.splits ? `<p class="cmp-lk-note" data-lk-split>うち${n(R.splits)}語は、主語の注記が2通りに分かれている語です（点線の印）。subjref と frame の A0 が違う語を指していて、どちらかが条件に合えば数えています。</p>` : '');
    const errHtml = (q, o) => `<p class="cmp-lk-err" role="status">${esc(LK.err)}</p>${ix && !(LC.relUsed(q) && !(ix.hasRel && (ix.hasNeg || !LC.polUsed(q)))) ? fxHtml(q, o) : '<button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="retry">もう一度</button>'}`;
    /* 結果の「← 戻る」（辞書の語へ） */
    const homeBtn = () => (env.solo() || !env.isMobile() ? '' : '<button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="home" aria-label="辞書へ戻る" title="辞書へ戻る">← 戻る</button>');   /* #927：中身だけのページには戻る先の辞書が無い。#930：PC は4つ目の面の「×」 */
    /* #961：「保存」だけでは、行の「＋ 記録する」と同じものに見えるので、保存するもの（探し方）を名前に入れる。役割は別：
       ここ＝いまの条件（探し方）を残す。行の「＋ 記録する」＝その節を元の箇所の記録に入れる */
    /* いまの条件を保存する・やめる。一覧から消した直後（it が無い）でも、もう一度保存できる */
    const pinBtn = (it, label) => { const on = !!it && it.pin; return `<button type="button" class="cmp-btn${on ? ' on' : ''} app-btn app-btn--sm" data-lk="pin" data-id="${esc(it ? it.id : '')}" aria-pressed="${on}"${on || label === 'この探し方を保存' ? '' : ' aria-label="この探し方を保存"'}>${ICO('pin', 16)}<span>${on ? '保存済み' : label}</span></button>`; };
    /* #903（スマホ幅）：件数と結果の行を先に出す。条件は1行の要約に畳み、開くとチップ・範囲・並べ方・名前。緩める階段・注記・検索式は行の下 */
    function mobileResultHtml() {
      const q = LK.q, o = LK.origin, R = LK.res, it = list.find((x) => x.id === LK.hid);
      const done = !LK.busy && !LK.err && R;
      const count = LK.busy ? '調べています…' : done ? `<b>${countText(R.count, R.tokens)}</b>` : '';
      const pin = done && LC.activeConds(q).length ? pinBtn(it, '探し方を保存') : '';
      const h = `<div class="cmp-lk-top">${homeBtn()}${count ? `<p class="cmp-lk-count" role="status">${count}</p>` : ''}${pin}</div>`
        + `<details class="cmp-lk-cond"${LK.condOpen ? ' open' : ''}><summary><span class="cmp-lk-say" data-lk-say>${esc(sentence(q, o))}</span><span class="cmp-lk-cond-b">条件${ICO('down', 16)}</span></summary>`
        + `<div class="cmp-lk-cond-in">${chipsHtml(q, o)}${condNotes(q)}${namedHtml(it)}${toolsBox()}</div></details>${fromHtml()}`;
      if (LK.busy) return h;
      if (LK.err) return h + errHtml(q, o);
      if (!R) return h;
      return h + bodyHtml() + ladderHtml() + candsNote(R) + coverHtml() + (rowsShown() ? recNote() : '') + fxHtml(q, o) + (LC.activeConds(q).includes('dom') ? env.domCredit() : '');
    }
    /* #928（中身だけのページ。PC・スマホとも）：調べている語 → 語義 → 出発点の箇所を先頭に置き、その下に残りの条件（1行に畳む）と件数、結果の行。
       #929：件数は条件の要約の下に添え、最初の用例を1行ぶん上へ。
       見出しの語は、探し方の中心の語。語義は条件に入っているときだけ出す（外したのに出すと、絞っているように見える）。中心の語が決まらない探し方は、条件の文を見出しにする */
    function soloResultHtml() {
      const q = LK.q, o = LK.origin, R = LK.res, it = list.find((x) => x.id === LK.hid);
      const done = !LK.busy && !LK.err && R, lemma = LC.centerOf(q);
      const say = sentence(q, o), scope = scopeName(q.scope, o, q);
      const rest = !lemma ? scope : q.expr ? say : [scope, ...LC.activeConds(q).filter((c) => c !== 'word' && c !== 'sense').map((c) => LC.condText(q, c, LABELS))].join('・');
      const h = `<header class="cmp-lk-subj">${env.subject({ lemma, say, sense: !q.expr && q.on.sense && q.sense ? esc(q.sense.label) : '', place: `${o.bookName} ${o.ch}:${o.verse}` })}${done && LC.activeConds(q).length ? pinBtn(it, '探し方を保存') : ''}</header>`
        + `<details class="cmp-lk-cond"${LK.condOpen ? ' open' : ''}><summary><span class="cmp-lk-cond-t"><span class="cmp-lk-say" data-lk-say>${grk(rest)}</span>${LK.busy ? '<span class="cmp-lk-count" role="status">調べています…</span>' : done ? `<span class="cmp-lk-count" role="status"><b>${countText(R.count, R.tokens)}</b></span>` : ''}</span><span class="cmp-lk-cond-b">条件${ICO('down', 16)}</span></summary>`
        + `<div class="cmp-lk-cond-in">${chipsHtml(q, o)}${condNotes(q)}${namedHtml(it)}${toolsBox()}</div></details>${fromHtml()}`;
      if (LK.busy) return h;
      if (LK.err) return h + errHtml(q, o);
      if (!R) return h;
      return h + bodyHtml() + ladderHtml() + candsNote(R) + coverHtml() + fxHtml(q, o) + (LC.activeConds(q).includes('dom') ? env.domCredit() : '');
    }
    function resultHtml() {
      if (env.solo()) return soloResultHtml();
      if (env.isMobile()) return mobileResultHtml();
      const q = LK.q, o = LK.origin, it = list.find((x) => x.id === LK.hid);
      let h = sentenceHtml(q, o)
        + fromHtml()
        + chipsHtml(q, o)
        + condNotes(q) + toolsBox();
      if (LK.busy) return h + '<p class="cmp-lk-count" role="status">調べています…</p>';
      if (LK.err) return h + errHtml(q, o);
      if (!LK.res) return h;
      const R = LK.res;
      h += `<div class="cmp-lk-head"><p class="cmp-lk-count" role="status"><b>${countText(R.count, R.tokens)}</b></p>${LC.activeConds(q).length ? pinBtn(it, 'この探し方を保存') : ''}</div>`
        + namedHtml(it) + candsNote(R)
        + coverHtml()
        + ladderHtml()
        + fxHtml(q, o);
      h += bodyHtml();
      return h + (LC.activeConds(q).includes('dom') ? env.domCredit() : '');
    }
    const moreHtml = () => (LK.rows.length > LK.shown ? `<button type="button" class="cmp-btn cmp-lk-more app-btn app-btn--sm" data-lk="more">続きを見る（残り${n(LK.rows.length - LK.shown)}節）</button>` : '');

    /* ───────── 結果の画面の中の、保存した探し方・最近の一覧（#918） ───────── */
    const nameForm = (x) => `<form class="cmp-lk-name" data-lk-name="${esc(x.id)}"><input class="app-input" type="text" maxlength="60" value="${esc(x.name)}" aria-label="探し方の名前" placeholder="名前（空なら条件を表示）"><button type="submit" class="cmp-btn app-btn app-btn--sm">決める</button></form>`;
    /* あるときだけ1行の見出しに畳んだ保存した探し方・最近（同時に開くのは片方だけ。#903）。
       項目を押すと、開いた語に当て直して調べる。ほかの操作は「…」を開いた中にだけ置く */
    function toolItemHtml(x, i, last) {
      const id = esc(x.id), sum = LC.summary(x.q, LABELS) + (LC.showOf(x.q) === 'rows' ? '' : `／${LC.SHOW_LABEL[LC.showOf(x.q)]}`), name = esc(x.name || sum), open = LK.more === x.id;
      const b = (a, label, more) => `<button type="button" class="cmp-btn app-btn app-btn--sm" data-lk="${a}" data-id="${id}"${more || ''}>${label}</button>`;
      return `<li class="cmp-lk-item">${LK.rename === x.id && LK.renameIn === 'list' ? nameForm(x)
        : `<div class="cmp-dt-it"><button type="button" class="cmp-lk-run" data-lk="run-item" data-id="${id}">${x.name ? `<b>${name}</b>` : ''}<span${x.name ? ' class="cmp-lk-sub"' : ''}>${esc(sum)}</span></button><button type="button" class="cmp-dt-more" data-lk="more-item" data-id="${id}" aria-expanded="${open}" aria-label="「${name}」の操作">${ICO('more', 20)}</button></div>`}`
        + (open ? `<div class="cmp-dt-ops" role="group" aria-label="「${name}」の操作">`
          + b('pin', x.pin ? '保存をやめる' : '保存する') + (x.pin ? b('rename', '名前') : '')
          + (x.pin && !(i === 0 && last) ? b('up', '↑', ` aria-label="「${name}」を上へ"${i === 0 ? ' disabled' : ''}`) + b('down', '↓', ` aria-label="「${name}」を下へ"${last ? ' disabled' : ''}`) : '')
          + b('del', '消す') + '</div>' : '')
        + (LK.no && LK.no.id === x.id ? `<p class="cmp-lk-note" role="status" data-lk-no>${grk(LK.no.text)}</p>` : '') + '</li>';
    }
    function toolsHtml() {
      const lists = [['pins', '保存した探し方', LC.pins(list)], ['hist', '最近', list.filter((x) => !x.pin)]].filter((x) => x[2].length);
      const now = lists.find((x) => x[0] === LK.fold), note = destNow();
      return (lists.length ? `<div class="cmp-dt-folds">${lists.map(([id, label, a]) => `<button type="button" class="cmp-dt-fold" data-lk="fold" data-c="${id}" aria-expanded="${!!now && now[0] === id}"><span>${label}</span><span class="cmp-dt-n">${a.length}</span>${ICO('down', 16)}</button>`).join('')}</div>` : '')
        + (now ? `<ul class="cmp-lk-items" aria-label="${now[1]}">${now[2].map((x, i, a) => toolItemHtml(x, i, i === a.length - 1)).join('')}</ul>` : '')
        + `<p class="cmp-lk-note" data-lk-dest role="status">${note}</p>`;
    }
    const toolsBox = () => `<section class="cmp-dt" aria-label="ほかの探し方">${toolsHtml()}</section>`;
    /* 焦点のあるボタンを、描き直した後の同じボタンへ戻すための目印 */
    function focusKey(p) {
      const a = p.contains(document.activeElement) ? document.activeElement.dataset : null;
      return a && a.lk ? `${document.activeElement.closest('.cmp-dt') ? '.cmp-dt ' : ''}[data-lk="${a.lk}"]${a.p !== undefined ? `[data-p="${a.p}"]` : ''}${a.c ? `[data-c="${a.c}"]` : ''}${a.id ? `[data-id="${CSS.escape(a.id)}"]` : ''}` : '';
    }
    function refocus(p, sel) {
      if (sel) { const b = p.querySelector(sel); if (b) b.focus({ preventScroll: true }); }
      if (LK.rename) { const i = p.querySelector('[data-lk-name] input'); if (i) i.focus({ preventScroll: true }); }
    }
    /* 一覧だけを描き直す（結果の行・開いている条件はそのまま） */
    function renderTools() {
      const p = toolsEl();
      if (!p) return;
      own();
      const sel = focusKey(env.panel);
      p.innerHTML = toolsHtml();
      seen = shownKey();
      refocus(env.panel, sel);
    }
    /* 辞書タブに質問・結果の画面を出すか（compare-page.js の renderPanel・inspUnit） */
    function isOpen() { if (LK.view === 'home') return false; syncOrigin(); return LK.view !== 'home'; }
    /* 本文で語を押したとき：辞書の語の塊へ戻す（結果は、同じ語の「用例を調べる」から続きを開ける） */
    function toHome() {
      if (env.panel.dataset.view === 'result') LK.scroll = env.panel.scrollTop;
      LK.view = 'home'; LK.peek = null; LK.fold = ''; LK.more = ''; clearPick();
    }
    let wsugg = [], xsugg = [];
    const suggHtml = (a, act) => (a.length
      ? `<ul class="cmp-lk-items">${a.map((x, k) => `<li class="cmp-lk-item"><button type="button" class="cmp-lk-run" data-lk="${act}" data-k="${k}"><span><span lang="grc">${esc(x.lemma)}</span>${x.sense ? `　語義 ${esc(x.sense.ids[0])}：${esc(x.sense.label)}` : `　${esc(x.strong)}`}</span></button></li>`).join('')}</ul>`
      : '<p class="cmp-lk-note" role="status">当たる語がありません。ギリシャ語は見出し語の形で入れてください。</p>');
    async function findWord(text) {
      LK.wfind = text;
      const a = await suggestInto('[data-lk-wsugg]', text, () => LK.wfind === text, 'pick-word');
      if (a) wsugg = a;
    }
    /* 候補を欄に出して返す。欄が消えた・別の文字で引き直したときは null */
    async function suggestInto(sel, text, still, act, names) {
      const box = env.panel.querySelector(sel);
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
      if (LK.view === 'home') return;
      const now = env.place();
      /* スマホ幅で、本文で別の語・節を選んでから来た（#930：PC は4つ目の面なので、選び直しても残す）、または関係のない箇所へ移った：辞書の語の塊を出す。
         条件と結果は消さず、元の箇所の同じ語から開き直せるように持っておく（#918） */
      const other = now.key === LK.origin.key ? env.isMobile() && ((now.sel && now.sel !== LK.origin.sel) || now.verse !== LK.origin.verse) : !env.backKeys().includes(LK.origin.key);
      if (other) LK.view = 'home';
    }
    function render() {
      /* #903：質問・結果との行き来は、辞書タブの中身を入れ替える */
      if (!env.dictOn()) return;
      if (isOpen() !== env.isOn()) return env.flip();
      if (LK.view === 'home') return;
      const p = env.panel;
      own();
      const sel = focusKey(p);
      const peek = peeking(), shown = peek ? 'peek' : LK.view;
      const top = p.dataset.view === shown ? p.scrollTop : peek ? LK.peekTop || 0 : LK.view === 'result' ? LK.scroll : homeTop && homeTop.at === topKey() ? homeTop.y : 0;
      homeTop = null;
      p.dataset.view = shown;
      p.innerHTML = `<div class="cmp-lookup-in${LK.view === 'ask' ? ' is-ask' : ''}">${peek ? peekHtml() : LK.view === 'result' ? resultHtml() : askHtml()}</div>`;
      seen = shownKey();
      const filled = rowsShown() ? fillRows(p, 0, Math.min(LK.shown, LK.rows.length)) : null;
      if (peek) fillPeek();
      if (LK.view === 'ask') { fillAsk(); askCount(); }
      if (LK.add) fillPick();
      p.scrollTop = top;
      if (jumpTo !== null) { const k = jumpTo; jumpTo = null; showRow(k); keepTop(filled, () => showRow(k)); }
      else if (filled && env.isMobile()) keepTop(filled, top);
      refocus(p, sel);
    }
    /* 本文へ切り替えるとき（結果の位置を控える。切り替えて戻っても同じ所から読める） */
    const topKey = () => { const p = env.place(); return `${LK.view}|${p.key}|${p.verse}|${p.sel}`; };
    function hide() { if (!env.panel.dataset.view) return; if (env.panel.dataset.view === 'peek') LK.peekTop = env.panel.scrollTop; else if (LK.view === 'result') LK.scroll = env.panel.scrollTop; else if (env.isMobile()) homeTop = { at: topKey(), y: env.panel.scrollTop };   /* #776：質問も、同じ節・語のまま開き直せば続きから */ env.panel.dataset.view = ''; env.panel.innerHTML = ''; }

    async function act(b) {
      fresh();
      const a = b.dataset.lk, k = Number(b.dataset.k), it = list.find((x) => x.id === b.dataset.id);
      if (a === 'x-tree') { const q = current(); return apply(LC.withExpr(q, LC.toExpr(q), { keep: true })); }
      if (a === 'x-flat') { const q = current(); return apply(LC.withExpr(q, q.expr)); }
      if (a === 'x-sel') { LK.sel = LK.sel === b.dataset.p ? null : b.dataset.p; LK.add = null; return render(); }
      if (a === 'x-not' || a === 'x-flip' || a === 'x-del') { const q = current(); return apply(LC.withExpr(q, LC.editExpr(q.expr, LK.sel, a.slice(2)), { keep: true })); }
      if (a === 'x-and' || a === 'x-or' || a === 'x-set') {
        const q = current(), node = LC.nodeAt(q.expr, LK.sel);
        const leaf = node && (node.op === 'not' ? node.arg : node);
        LK.add = { path: LK.sel, kind: a.slice(2), field: a === 'x-set' && leaf ? leaf.f : 'lemma', rel: a === 'x-set' && leaf && leaf.f === 'rel' ? LC.cleanRel(leaf) : null };
        LK.xtext = ''; LK.xfind = '';
        return render();
      }
      if (a === 'rel-cand') { const c = LK.cands[Number(b.dataset.c)]; if (!c) return; if (inTree()) return relChange(() => c.rel); return pickCand(c); }
      if (a === 'rel-any' || a === 'rel-word') { const v = a === 'rel-any' ? '' : b.dataset.v; setSlot(b); LK.rfind = ''; LK.rtext = ''; return relChange((r) => Object.assign({}, r, { lemma: v })); }
      if (a === 'rel-src') { return apply(withSrc(current(), b.dataset.c)); }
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
        const q = current(), t = env.panel.querySelector('[data-lk-fxt]');
        let s = t ? t.value : '';
        if (!ix && !LK.fx) { await ensureIndex(); if (ix && q && LC.activeConds(q).length) s = LC.formula(ix, q, LK.origin.ref); }   /* 著者の範囲は、索引を読むまで式に書けない */
        if (!s.trim()) return env.toast('コピーする式がありません。条件を1つ以上選んでください。');
        if (await env.copy(s)) return env.toast('検索式をコピーしました。');
        env.toast('コピーできませんでした。式の欄を選んでコピーしてください。');
        if (t && t.isConnected) { t.focus(); t.select(); }
        return;
      }
      if (a === 'run-item' && it) {
        const w = LK.word, lemma = w.lemma.normalize('NFC'), c = LC.centerOf(it.q), name = it.name || LC.summary(it.q, LABELS);
        if (c === lemma) return start(it.q, { cands: true });
        if (!c) return start(it.q, { from: { pin: it.pin, name, asIs: true } });   /* 差し替える語が決まらない（語の条件が無い、2種類以上ある） */
        const d = await draftOf(w);
        if (!d) return env.toast('語義のデータを読み込めませんでした。接続を確かめて、もう一度お試しください。');
        const r = LC.reapply(it.q, Object.assign({}, d, { lemma, sense: d.lemma === lemma ? d.sense : null }));
        if (!r.ok) { LK.no = { id: it.id, text: r.reason }; return renderTools(); }
        return start(r.q, { cands: true, from: { pin: it.pin, name, lemma, sense: r.sense } });
      }
      if (a === 'fx-reset') { LK.fx = null; return render(); }
      if (a === 'off') {
        const c = b.dataset.c, q = LC.clone(LK.q);
        if (c === 'show') { delete q.show; return apply(q); }
        return apply(c === 'scope' ? LC.setScope(q, 'nt') : LC.toggle(q, c, false));
      }
      if (a === 'ask') return openAsk(b.dataset.c);
      if (a === 'ask-next' || a === 'ask-prev') { const s = asks(LK.build); return toStep(s[s.indexOf(LK.step) + (a === 'ask-next' ? 1 : -1)]); }
      if (a === 'ask-off') { LK.view = 'result'; clearPick(); render(); const f = env.panel.querySelector('.cmp-lk-cond > summary, [data-lk="ask"]:not([data-c])'); if (f) f.focus({ preventScroll: true }); return; }   /* 答えの途中は LK.build に残る */
      if (a === 'ask-clear') { LK.build = firstDraft(); LK.hid = ''; LK.wopen = false; LK.wtext = ''; LK.wfind = ''; return toStep('word'); }
      if (a === 'ask-form') { const d = await draftOf(LK.word), q = LC.clone(LK.build); if (!d || !d.form) return; q.form = Object.assign({}, d.form); q.on.form = true; return answer(q, true); }
      if (a === 'run-ask') return runAsk();
      if (a === 'pick-word') { const x = wsugg[k]; if (!x) return; LK.wopen = false; LK.wtext = ''; LK.wfind = ''; return answer(LC.setWord(LK.build, x), true); }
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
      if (a === 'fold') { LK.fold = LK.fold === b.dataset.c ? '' : b.dataset.c; LK.more = ''; LK.rename = ''; LK.no = null; return renderTools(); }
      if (a === 'more-item') { LK.more = LK.more === b.dataset.id ? '' : b.dataset.id; LK.rename = ''; return renderTools(); }
      if (a === 'retry') return execute(true);
      if (a === 'step') { LK.q = LC.clone(LK.steps[k].q); clearPick(); return execute(true); }
      if (a === 'home') { LK.peek = null; if (LK.view === 'result') LK.scroll = env.panel.scrollTop; LK.view = 'home'; clearPick(); return render(); }
      if (a === 'open') { LK.scroll = env.panel.scrollTop; return env.open(LK.rows[k], LK.origin, snapshot()); }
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
        LK.peek = null; LK.view = 'home';   /* 移った先の辞書は、その箇所の語の塊から。戻ったときは控え（snap）のプレビュー */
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
      if (a === 'pin' && !it) { const m = LC.remember(list, LK.q, Date.now(), ''); list = m.list; LK.hid = m.id; }
      if (a === 'pin') {
        const it = list.find((x) => x.id === (b.dataset.id || LK.hid));
        if (!it) return;
        if (it.pin) forget(it);
        LC.setPin(list, it.id, !it.pin);
        LK.rename = ''; LK.more = '';
        env.toast(save() ? (it.pin ? '探し方を保存しました。用例を調べた画面の「保存した探し方」から、いつでも使えます。' : '探し方の保存をやめました。') : 'この端末に保存できませんでした。');
        sync(true);
        return render();
      }
      if (a === 'rename') { LK.rename = b.dataset.id; LK.renameIn = b.closest('.cmp-dt') ? 'list' : 'head'; return render(); }
      if ((a === 'up' || a === 'down') && it) {
        LC.movePin(list, it.id, a === 'up' ? -1 : 1);
        if (!save()) env.toast('この端末に保存できませんでした。');
        sync(true);
        render();
        const f = [a, a === 'up' ? 'down' : 'up'].map((x) => env.panel.querySelector(`.cmp-dt [data-lk="${x}"][data-id="${CSS.escape(it.id)}"]`)).find((x) => x && !x.disabled);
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
    /* 欄の入力 */
    {
      const p = env.panel;
      p.addEventListener('change', (e) => {
        if (e.target.matches('[data-rl]')) { setSlot(e.target); relInput(e.target); return; }
        if (e.target.closest('[data-lk-ask]')) { askChange(e.target); return; }
        if (e.target.matches('[data-lk-xf]')) { LK.add.field = e.target.value; fillPick(); return; }
        if (e.target.matches('[data-lk-x] [data-lk-dom="top"]')) {   /* 領域を選んだら、下位の欄を出す */
          dict.domains().then((data) => { const box = e.target.closest('.cmp-lk-dom'); if (box && box.isConnected) box.outerHTML = domPickHtml(data, e.target.value ? { code: e.target.value, all: true } : null); });
        }
      });
      p.addEventListener('toggle', (e) => { if (e.target.matches('.cmp-lk-fx')) LK.fxOpen = e.target.open; else if (e.target.matches('.cmp-lk-cond')) LK.condOpen = e.target.open; }, true);
      p.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && e.target.matches('[data-lk-fxt]')) { e.preventDefault(); applyFormula(e.target.value); } });
      p.addEventListener('input', (e) => { if (e.target.closest('[data-lk-word]')) LK.wtext = e.target.value; else if (e.target.closest('[data-lk-xword]')) LK.xtext = e.target.value; else if (e.target.closest('[data-lk-rword]')) { setSlot(e.target); LK.rtext = e.target.value; } else if (e.target.matches('[data-lk-fxt]')) LK.fx = Object.assign({ msg: '', start: 0, end: 0 }, LK.fx, { text: e.target.value }); });   /* 打ちかけの文字は、描き直しても残す */
      p.addEventListener('submit', (e) => {
        e.preventDefault();
        if (e.target.matches('[data-lk-fxform]')) { applyFormula(e.target.querySelector('textarea').value); return; }
        const v = e.target.querySelector('input').value;
        if (e.target.matches('[data-lk-xword]')) { findPick(v); return; }
        if (e.target.matches('[data-lk-rword]')) { setSlot(e.target); findRel(v); return; }
        if (e.target.matches('[data-lk-word]')) { findWord(v); return; }
        fresh();
        const it = list.find((x) => x.id === e.target.dataset.lkName);
        if (it) { it.name = v.trim().slice(0, 60); save(); if (it.pin) sync(true); }
        LK.rename = '';
        render();
      });
    }
    return { render, hide, act, entryHtml, sync: () => { own(); sync(); }, isOpen, toHome, restore, rerun: (s) => { const word = env.tokenOf(s.vid); if (word) return start(s.q, { word, cands: true }); }, runToken, markRecords, state: LK, list: () => list };
  }
  window.CompareLookup = { create };
})();
