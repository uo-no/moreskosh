/**
 * compare-export.js — FishGate の「この箇所の書き出し」の一覧と、命題の欄（キュー #935・#942）
 *
 * 「書き出す」の画面（#954：新しいタブ）の［この箇所］の面（compare-page.js の exportHtml が枠を作り、中身はここが描く）と、
 * 命題の欄を受け持つ。欄は2か所：箇所名の横の入口（#942。PC はヘッダー、スマホは下の帯。押すと PC は欄が広がり、スマホはシート）と、
 * 書き出しの一覧の先頭（最後の確認の場）。記録の一覧には置かない。
 * 項目の並べ方・初期チェック・4つの形の組み立ては compare-copy.js（DOM なし）。保存は Account.placeDrafts（表 place_drafts）。
 *
 * 保存の扱い：
 *   ・#958：命題はワークスペース（説教準備1件）に1つ、選択は中の箇所ごと。書き出しは、ワークスペースの箇所をすべて並べる
 *   ・ワークスペースの表がまだ無い環境（SQL の実行前）では、箇所（書・章・開始節・終了節）ごとに1つ。別の範囲の命題・選択は使わない（無ければ空・初期状態）
 *   ・命題は「保存する」で保存。書きかけは箇所ごとに画面の中に持ち、書き出しには見えている文を使う（そのとき保存も試みる）
 *   ・選択は変えるたびに保存（まとめて送る）。手で変えたものだけを送り、初期チェックは送らない
 *   ・表がまだ無い（SQL の実行前）：命題の欄を出さず、選択はこの画面を開いている間だけ
 *   ・読み込めなかった：前に保存したものを上書きしないよう、一覧を出さずに読み直しを促す
 * アウトライン（#960）：命題と同じ単位（ワークスペース）に1組。欄は命題の欄の中（PC はヘッダーの欄を押して広がった中、スマホは命題のシートの中）に畳み、
 *   入口は足さない。「保存する」は命題と共通。書き出しの一覧では、書いたものを見せるだけ（書く場所は1つ）。
 *   #954：アウトラインがあるときは、書き出しの一覧をアウトライン1件＝1つのチェックに畳む（中の節と項目は、開くと1つずつ選べる）。
 *   保存する選択の形は、これまでと同じ（項目ごと。アウトラインのチェックは、中の項目をまとめて選ぶだけ）。
 *   #962：畳むのは、節を設定したアウトラインがあるときだけ。区画の分け方は compare-copy.js の frame（書き出した4つの形と同じ）。
 *   命題の下には、アウトラインだけの一覧をいつも見せる。
 *   列がまだ無い環境（SQL の実行前）では欄を出さず、命題の欄はこれまでの形のまま。
 * 書き出した文はサーバーへ送らない。手元の訳は、訳名だけが選択として保存される（訳文は送らない）。
 *
 * 使い方：const PE = window.CompareExport.create(deps)（compare-page.js）
 */
(function (root) {
  'use strict';
  const PROP_MAX = 2000;
  const SAVE_MS = 400;

  function create(d) {
    const { esc, lib } = d;
    const CC = lib.CC;
    const keyOf = (p) => [p.book, p.chapter, p.verse_from, p.verse_to].join('.');
    const placeNow = () => { const r = d.ref(); return r ? { book: r.book, chapter: Number(r.ch), verse_from: Number(r.from), verse_to: Number(r.to) } : null; };
    /* #958：ワークスペース（説教準備1件）があるときは、命題はワークスペースに1つ・選択は中の箇所（と章）ごと。
       無いとき（SQL の実行前）は、これまでどおり箇所ごとに1つ。work() → { state:'none'｜'wait'｜'error'｜'ok', id, prop } */
    const wid = () => { const w = d.work(); return w.state === 'ok' ? w.id : ''; };
    const keyNow = () => { const p = placeNow(); return !p ? '' : wid() ? `ws:${wid()}` : keyOf(p); };

    /* ───────── 箇所ごとの下書き（命題と選択） ───────── */
    const D = { key: '', place: null, ws: '', state: 'idle', prop: '', ol: null, olOn: false, old: null, choices: new Map(), raw: new Map(), wait: null, gen: 0 };   /* state：loading｜ready｜none（表がまだ無い）｜error。choices：書き出しの箇所（part.key）→ 選択。raw（#958）：箇所のパス → { "<章>": 選択 } */
    const typed = new Map();    /* 箇所（ワークスペース） → 書きかけの命題 */
    const typedOl = new Map();  /* ワークスペース → 書きかけのアウトライン（#960） */
    const local = new Map();    /* 箇所 → 選択（表がまだ無いとき） */
    const queue = new Map();    /* 箇所 → まだ送っていない選択 { choice, run } */
    let msgProp = null, msgErr = '';     /* 命題の欄の知らせ { key, text, bad } ／ 選択の保存の失敗 */

    const propOf = (w) => (w.prop == null ? D.old || '' : w.prop);
    /* force：読み直す。同じ箇所はもう一度読まない */
    function loadDraft(force) {
      const place = placeNow();
      if (!place) return Promise.resolve();
      const key = keyNow(), w = d.work();
      if (!force && D.key === key && D.state !== 'error' && !(D.waiting && w.state !== 'wait') && !(D.state === 'ready' && D.old === null && w.legacy)) return D.wait;
      const g = ++D.gen;
      if (D.key !== key) Object.assign(V, { open: -1, gone: null });
      Object.assign(D, { key, place, ws: wid(), waiting: w.state === 'wait', state: 'loading', prop: '', ol: null, olOn: false, old: null, choices: new Map(), raw: new Map() });
      if (D.waiting) return D.wait = Promise.resolve();   /* ワークスペースを読み終わると refresh() */
      const A = d.acct();
      const still = () => D.gen === g;
      D.wait = (async () => {
        try {
          await flush();
          if (!A || !A.user()) throw new Error('no user');
          if (D.ws) {
            if (force) await d.workReload();
            const [now, map] = [d.work(), await d.workChoices(D.ws)];
            if (!still()) return;
            if (now.state !== 'ok' || !map) throw new Error('workspace');
            D.state = 'ready';
            /* 箇所ごとに書いていた命題（SQL で写せなかった章全体・章またぎ、前の画面で後から書いたもの）を引き継ぐ。
               まだこの単位で書いていない（null）、箇所が1つだけのときに限る。空にして保存したもの（''）には戻さない */
            const row = now.legacy ? await A.placeDrafts.get(place) : null;
            if (!still()) return;
            if (now.legacy) D.old = (row && row.proposition) || '';
            D.prop = propOf(now);
            Object.assign(D, { olOn: now.outlineOn, ol: CC.cleanOutline(now.outline) });
            if (now.legacy && D.old.trim()) d.workProp(D.ws, D.old).catch(() => {});   /* 保存できなくても文は出ている。次に開いたときにもう一度引き継ぐ */
            D.raw = map;
            queue.forEach((q) => { if (q.ws === D.ws) D.raw.set(q.path, q.choice); });
          } else {
            if (w.state === 'error' && force) await d.workReload();   /* 読めれば、画面がワークスペースを決めて refresh() を呼ぶ */
            if (!still()) return;
            if (w.state === 'error') throw new Error('workspace');
            const row = await A.placeDrafts.get(place);
            if (!still()) return;
            D.state = row ? 'ready' : 'none';
            D.prop = (row && row.proposition) || '';
            D.choices.set('', CC.cleanChoice(row ? (queue.has(key) ? queue.get(key).choice : row.choice) : local.get(key)));
          }
        } catch (_) { if (still()) D.state = 'error'; }
        if (still()) paintProps();
      })();
      return D.wait;
    }
    /* ワークスペースを読み直した・替わった（#958）：書きかけでなければ、欄を今の命題にそろえる */
    function refresh() {
      if (D.key !== keyNow() || D.state !== 'ready' || !D.ws) { if (keyNow()) loadDraft(D.state === 'error'); return; }
      if (D.old === null && d.work().legacy) { loadDraft(); return; }
      const t = propOf(d.work()), ol = CC.cleanOutline(d.work().outline);
      const same = JSON.stringify(ol) === JSON.stringify(D.ol);
      if (t !== D.prop || !same) {
        const was = JSON.stringify(olDoc());
        D.prop = t; D.ol = ol;
        if (E.state === 'ready' && JSON.stringify(olDoc()) !== was) paint();   /* 書き出しの区画も、今のアウトラインにそろえる */
        paintProps();
      } else if (D.olOn) paintOls();   /* 箇所を加えた・外した */
    }

    let timer = 0, chain = Promise.resolve();
    const choiceOf = (part) => D.choices.get(part.key) || {};
    function setChoice(part, choice) {
      const c = CC.cleanChoice(choice);
      D.choices.set(part.key, c);
      if (D.state !== 'ready') { local.set(D.key, c); return; }
      if (D.ws) {
        const { ws } = D, map = Object.assign({}, D.raw.get(part.path), { [part.ref.chapter]: c });
        D.raw.set(part.path, map);
        queue.set(`${D.key}|${part.path}`, { ws, path: part.path, choice: map, run: () => d.workChoice(ws, part.path, map) });
      } else { const { place } = D; queue.set(D.key, { choice: c, run: () => d.acct().placeDrafts.put(place, { choice: c }) }); }
      clearTimeout(timer);
      timer = setTimeout(flush, SAVE_MS);
    }
    /* 送っていない選択を順に送る（古い選択が後から届いて上書きしないように、1つずつ） */
    function flush() {
      clearTimeout(timer);
      chain = chain.then(async () => {
        for (const [key, q] of [...queue]) {
          try {
            await q.run();
            if (queue.get(key) === q) queue.delete(key);
            msgErr = '';
          } catch (_) { msgErr = '選択を保存できませんでした。次に変えたとき、もう一度保存します。'; }
        }
        paintFoot();
      });
      return chain;
    }
    /* ───────── 新しいタブの書き出しへの引き継ぎ（#954）─────────
       書き出しのタブ（ask）に、同じ箇所を開いている元の画面が答える：書きかけを保存し、送っている途中の選択と「見たもの」を送り終えてから ok。
       保存できなかったときも、見えている文で書き出せるように、書きかけの文を渡す。答える画面が無ければ、待たずに進む。
       同じブラウザの、この画面どうしの間だけで渡す（端末にもサーバーにも残さない） */
    const BC = root.BroadcastChannel ? new root.BroadcastChannel('fg-export') : null;
    const asks = new Map();
    const tabId = Math.random().toString(36).slice(2);
    async function answer(m) {
      if (D.key !== m.key || keyNow() !== m.key || !d.acct().user() || d.acct().user().id !== m.user) return;
      const id = m.id;
      BC.postMessage({ t: 'wait', id, from: tabId });
      const was = { prop: propDirty() ? typed.get(D.key) : null, ol: olDirty() ? CC.cleanOutline(typedOl.get(D.key)) : null };
      const [ok] = await Promise.all([saveProp(), flush(), d.settled()].map((p) => Promise.resolve(p).catch(() => false)));
      BC.postMessage({ t: 'ok', id, from: tabId, draft: ok ? null : was });
    }
    if (BC) BC.onmessage = ({ data: m }) => {
      if (!m) return;
      if (m.t === 'ask') { answer(m); return; }
      if (m.t === 'saved') { if (D.ws && D.key === m.key) d.workReload(); return; }
      const a = asks.get(m.id);
      if (!a) return;
      if (m.t === 'wait') a.wait.add(m.from);
      else { a.wait.delete(m.from); if (m.draft) a.draft = m.draft; if (!a.wait.size) a.done(); }
    };
    async function handOver() {
      const user = d.acct() && d.acct().user();
      if (!BC || !user) return;
      const id = `${tabId}.${asks.size}`, key = keyNow(), a = { wait: new Set(), draft: null };
      const done = new Promise((ok) => { a.done = ok; });
      asks.set(id, a);
      BC.postMessage({ t: 'ask', id, key, user: user.id });
      await Promise.race([done, new Promise((ok) => setTimeout(ok, 200))]);
      if (a.wait.size) await Promise.race([done, new Promise((ok) => setTimeout(ok, 5000))]);
      if (a.draft && !typed.has(key) && !typedOl.has(key)) {
        if (a.draft.prop != null) typed.set(key, a.draft.prop);
        if (a.draft.ol) typedOl.set(key, a.draft.ol);
      }
    }
    root.addEventListener('pagehide', () => { if (queue.size) flush(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && queue.size) flush(); });

    /* ───────── 命題の欄 ───────── */
    const propText = () => (typed.has(D.key) ? typed.get(D.key) : D.prop);
    const propDirty = () => typed.has(D.key) && typed.get(D.key) !== D.prop;
    const dirty = () => propDirty() || olDirty();
    const boxLabel = () => (D.olOn && D.key === keyNow() ? '命題とアウトライン' : '命題');
    /* bar（#944）：PC のヘッダーの、いつも出ていてそのまま書ける欄。見出しは置かず（読み上げの名前は同じ）、「保存する」は書いているあいだと未保存のときだけ見せる（CSS） */
    function propInner(bar, noOl) {
      if (D.key !== keyNow() || D.state === 'none' || D.state === 'idle') return '';
      if (D.state === 'loading') return '<h3 class="cmp-prop-h">命題</h3><p class="cmp-note">読み込み中…</p>';
      if (D.state === 'error') return '<h3 class="cmp-prop-h">命題</h3><p class="cmp-note" role="status">命題を読み込めませんでした。</p><span class="cmp-mine-act"><button type="button" class="app-btn app-btn--sm" data-prop="reload">読み込み直す</button></span>';
      const m = msgProp && msgProp.key === D.key ? msgProp : null;
      const ol = D.olOn && !noOl;
      return (ol ? '<div class="cmp-prop-sc">' : '') + (bar ? '' : '<h3 class="cmp-prop-h">命題</h3>')
        + `<textarea class="cmp-prop-in app-input" data-prop="in" data-k="${esc(D.key)}" rows="${bar ? 1 : 2}" maxlength="${PROP_MAX}" aria-label="${esc(nowLabel())} の命題" placeholder="${bar ? '命題を書く' : D.ws ? '中心を、自分の言葉で' : 'この箇所の中心を、自分の言葉で'}">${esc(propText())}</textarea>`
        + (ol ? `<section class="cmp-ol" aria-label="アウトライン">${olInner()}</section></div>` : '')
        + `<span class="cmp-prop-act">${bar ? '<span class="cmp-propb-d">未保存</span>' : ''}<button type="button" class="app-btn app-btn--sm${bar ? '' : ' app-btn--primary'}" data-prop="save"${dirty() ? '' : ' disabled'}>保存する</button><span class="cmp-prop-msg${m && m.bad ? ' is-bad' : ''}" role="status">${esc(m ? m.text : '')}</span></span>`;
    }
    /* PC のヘッダーの欄（#944）。1行で出し、押すと下へ広がる（重ねるだけで、列は動かない）。長い文は1行目と「…」、全文は title と開いた欄 */
    function fieldHtml(cls) {
      if (!keyNow()) return '';
      loadDraft();
      return `<div class="cmp-propf ${cls}"><section class="cmp-prop${dirty() ? ' is-dirty' : ''}" data-prop-box="bar"${D.olOn ? ' tabindex="-1"' : ''} aria-label="${boxLabel()}">${propInner(true)}</section></div>`;
    }
    /* ───────── アウトライン（#960）─────────
       並び [{ t, v }]。書きかけは typedOl、保存してあるものは D.ol（null＝まだ書いていない → 空の3つを出す）。
       節の面（V.open＝開いている行）は1度に1つ。節の一覧は、開いたときに箇所の分だけ読む */
    const V = { open: -1, key: '', state: '', list: [], gone: null };   /* gone：直前に消したもの { key, i, x } */
    const olSaved = () => D.ol || Array.from({ length: CC.OL_BASE }, () => ({ t: '', v: [] }));
    const olNow = () => typedOl.get(D.key) || olSaved();
    const olDirty = () => D.olOn && typedOl.has(D.key) && JSON.stringify(CC.cleanOutline(typedOl.get(D.key))) !== JSON.stringify(D.ol);
    /* 書き出しに入れる形。何も書いていないものは入れない */
    const olDoc = () => (D.state === 'ready' && D.olOn ? olNow().filter((x) => x.t.trim() || x.v.length).map((x) => ({ text: x.t, refs: x.v.length ? d.verseLabel(x.v) : '', keys: x.v })) : []);
    function olSet(list) { typedOl.set(D.key, list); msgProp = null; }
    const verseName = (x) => (x.v.length ? d.verseLabel(x.v) : '節を選ぶ');

    function versesHtml(x) {
      if (V.state === 'error') return '<p class="cmp-note" role="status">節を読み込めませんでした。</p><button type="button" class="app-btn app-btn--sm" data-prop="ol-reload">読み込み直す</button>';
      if (V.state !== 'ready') return '<p class="cmp-note">読み込み中…</p>';
      const on = new Set(x.v), listed = new Set(V.list.flatMap((g) => g.keys)), out = x.v.filter((k) => !listed.has(k));
      const num = (k) => `<button type="button" class="cmp-ol-vn" data-prop="ol-vn" data-key="${esc(k)}" aria-pressed="${on.has(k)}" aria-label="${esc(d.verseLabel([k]))}">${esc(k.split('.')[2])}</button>`;
      /* 後から外した箇所の節も、選んだままなら並べる（ここで外せる） */
      return V.list.concat(out.length ? [{ label: `${d.verseLabel(out)}（外した箇所）`, keys: out, out: true }] : [])
        .map((g, i) => `<div class="cmp-ol-g" role="group" aria-label="${esc(g.label)}"><p><span>${esc(g.label)}</span>${g.out ? '' : `<button type="button" class="app-btn app-btn--sm" data-prop="ol-all" data-g="${i}" aria-pressed="${g.keys.every((k) => on.has(k))}">すべて</button>`}</p><div class="cmp-ol-ns">${g.keys.map(num).join('')}</div></div>`).join('');
    }
    function olInner() {
      const l = olNow(), n = l.length;
      return `<h3 class="cmp-prop-h">アウトライン</h3><ol class="cmp-ol-l">${l.map((x, i) => `<li class="cmp-ol-i" data-ol-i="${i}"><b class="cmp-ol-n" aria-hidden="true">${i + 1}</b>`
        + `<textarea class="cmp-ol-in app-input" data-prop="ol-in" rows="1" maxlength="${CC.OL_TEXT_MAX}" aria-label="アウトライン ${i + 1}">${esc(x.t)}</textarea>`
        + `<div class="cmp-ol-b"><button type="button" class="cmp-ol-vb app-btn app-btn--sm${x.v.length ? ' is-on' : ''}" data-prop="ol-v" aria-expanded="${V.open === i}" aria-label="アウトライン ${i + 1} の節：${esc(x.v.length ? verseName(x) : '選んでいません')}"><span>${esc(verseName(x))}</span>${d.icon(V.open === i ? 'up' : 'down', 16)}</button>`
        + `<span class="cmp-ol-t">${n > 1 ? `<button type="button" class="app-btn app-btn--ghost app-btn--icon app-btn--sm" data-prop="ol-del" aria-label="アウトライン ${i + 1} を消す" title="消す">${d.icon('close', 18)}</button>` : ''}</span></div>`
        + (V.open === i ? `<div class="cmp-ol-vs">${versesHtml(x)}</div>` : '') + '</li>').join('')}</ol>`
        + `<p class="cmp-ol-a">${n < CC.OL_MAX ? '<button type="button" class="app-btn app-btn--sm" data-prop="ol-add">＋ 加える</button>' : ''}${V.gone && V.gone.key === D.key && n < CC.OL_MAX ? '<button type="button" class="app-btn app-btn--sm" data-prop="ol-undo">消したものを戻す</button>' : ''}</p>`;
    }
    const olSig = () => JSON.stringify([D.key, olNow(), V.open, V.open < 0 ? 0 : [V.state, V.list], !!V.gone, d.placesKey()]);
    /* 中身が変わったところだけ描き直す。書いている最中の欄は描き直さない（force：押した操作の結果を出す） */
    function paintOl(el, force) {
      if (!el || !D.olOn || D.state !== 'ready') return;
      const sig = olSig();
      if (!force && (el.olSig === sig || el.contains(document.activeElement))) return;
      el.innerHTML = olInner();
      el.olSig = sig;
      el.querySelectorAll('[data-prop="ol-in"]').forEach(growOl);
    }
    const paintOls = () => { if (V.open >= 0) loadVerses(); document.querySelectorAll('.cmp-ol').forEach((el) => paintOl(el)); };
    function olType(ta) {
      const i = Number(ta.closest('[data-ol-i]').dataset.olI);
      olSet(olNow().map((x, j) => (j === i ? { t: ta.value, v: x.v } : x)));
      ta.closest('.cmp-ol').olSig = olSig();
      syncProps(); paintFoot();
      growOl(ta);
    }
    async function loadVerses(force) {
      const key = `${D.key}|${d.placesKey()}`;
      if (V.key === key && !force && V.state !== 'error') return;
      Object.assign(V, { key, state: 'loading', list: [] });
      let list = null;
      try { list = await d.workVerses(); } catch (_) { /* 下で知らせる */ }
      if (V.key !== key) return;
      Object.assign(V, { state: list ? 'ready' : 'error', list: list || [] });
      document.querySelectorAll('.cmp-ol-vs').forEach((el) => { const x = olNow()[V.open]; if (x) el.innerHTML = versesHtml(x); });
    }
    function olAct(b) {
      if (D.key !== keyNow() || D.state !== 'ready' || !D.olOn) return;
      const k = b.dataset.prop, el = b.closest('.cmp-ol'), li = b.closest('[data-ol-i]'), i = li ? Number(li.dataset.olI) : -1;
      const l = olNow().slice();
      let focus = '';   /* 描き直した後に戻す場所 */
      const at = (j, p) => `[data-ol-i="${j}"] [data-prop="${p}"]`;
      if (k === 'ol-vn' || k === 'ol-all') {
        const keys = k === 'ol-vn' ? [b.dataset.key] : V.list[Number(b.dataset.g)].keys, add = b.getAttribute('aria-pressed') !== 'true';
        l[i] = { t: l[i].t, v: add ? [...new Set([...l[i].v, ...keys])] : l[i].v.filter((x) => !keys.includes(x)) };
        olSet(l);
        focus = at(i, k) + (k === 'ol-vn' ? `[data-key="${b.dataset.key}"]` : `[data-g="${b.dataset.g}"]`);
      } else if (k === 'ol-v') { V.open = V.open === i ? -1 : i; if (V.open >= 0) loadVerses(); focus = at(i, 'ol-v'); }
      else if (k === 'ol-reload') { loadVerses(true); focus = at(i, 'ol-v'); }
      else if (k === 'ol-add') { l.push({ t: '', v: [] }); olSet(l); V.open = -1; focus = at(l.length - 1, 'ol-in'); }
      else if (k === 'ol-del') {
        const [x] = l.splice(i, 1);
        V.gone = x.t.trim() || x.v.length ? { key: D.key, i, x } : null;
        olSet(l); V.open = -1;
        focus = V.gone ? '[data-prop="ol-undo"]' : at(Math.min(i, l.length - 1), 'ol-v');
      } else if (k === 'ol-undo') { const g = V.gone; V.gone = null; l.splice(Math.min(g.i, l.length), 0, g.x); olSet(l); V.open = -1; focus = at(Math.min(g.i, l.length - 1), 'ol-v'); }
      else return;
      const sc = el.closest('.cmp-prop-sc'), top = sc.scrollTop;
      el.closest('[data-prop-box]').focus({ preventScroll: true });   /* 描き直す間も、PC の広げた欄に焦点を残す（外れると欄が閉じ、戻す先が隠れる） */
      paintOl(el, true);
      sc.scrollTop = top;
      const f = el.querySelector(focus) || el.querySelector('[data-prop="ol-v"]');
      f.focus({ preventScroll: k !== 'ol-add' });
      if (k === 'ol-v' && V.open === i) f.closest('.cmp-ol-i').scrollIntoView({ block: 'nearest' });
      syncProps(); paintFoot();
    }
    /* ───────── スマホの、箇所名の横の入口とそのシート（#942）───────── */
    let openKey = '';    /* シートを開いている箇所（閉じていれば ''） */
    const isOpen = () => !!openKey && openKey === keyNow();
    const nowLabel = () => (!keyNow() ? '' : wid() ? d.workLabel() : d.label());
    /* 入口の1行。長い文は CSS で省略する（全文は開いた欄で見る）。改行は空白にする */
    function btnState() {
      if (D.key !== keyNow() || D.state === 'idle' || D.state === 'loading') return { text: '', label: '命題を読み込み中' };
      if (D.state === 'none') return { hidden: true, text: '', label: '' };
      if (D.state === 'error') return { text: '命題を読み込めません', label: '命題を読み込めませんでした。開いて読み込み直す', empty: true };
      const t = propText().replace(/\s+/g, ' ').trim(), un = dirty(), ol = D.olOn;
      return { text: t || '命題を書く', empty: !t, dirty: un, label: (t ? `命題${ol ? 'とアウトライン' : ''}：${t}` : `${boxLabel()}を書く`) + (un ? '（未保存）' : '') };
    }
    const btnInner = (st) => `<span class="cmp-propb-t">${esc(st.text)}</span>${st.dirty ? '<span class="cmp-propb-d">未保存</span>' : ''}`;
    function btnHtml(cls) {
      if (!keyNow()) return '';
      loadDraft();
      const st = btnState();
      return `<button type="button" class="cmp-propb ${cls}${st.empty ? ' is-empty' : ''}" data-prop="open" aria-haspopup="dialog" aria-expanded="${isOpen()}" aria-controls="cmp-prop" aria-label="${esc(st.label)}"${st.hidden ? ' hidden' : ''}>${btnInner(st)}</button>`;
    }
    function paintBtns() {
      const st = btnState();
      document.querySelectorAll('button[data-prop="open"]').forEach((b) => {
        b.innerHTML = btnInner(st);
        b.hidden = !!st.hidden;
        b.classList.toggle('is-empty', !!st.empty);
        b.setAttribute('aria-label', st.label);
        b.setAttribute('aria-expanded', String(isOpen()));
      });
    }
    /* スマホのシート。描き直しても、開いていれば開いたまま（箇所が替わっていれば閉じる） */
    function panelHtml() {
      if (!keyNow()) return '';
      loadDraft();
      if (openKey && !isOpen()) openKey = '';
      return `<div class="cmp-sheet cmp-propx" id="cmp-prop" role="dialog" aria-modal="true" aria-labelledby="cmp-prop-h"${openKey ? '' : ' hidden'}><div class="cmp-sheet-bg" data-prop="close"></div><div class="cmp-sheet-p cmp-propx-p">`
        + `<div class="cmp-propx-h"><b id="cmp-prop-h">${esc(nowLabel())}</b><button type="button" class="cmp-ibtn app-btn app-btn--ghost app-btn--icon" data-prop="close" aria-label="閉じる" title="閉じる">${d.closeIcon()}</button></div>`
        + `<section class="cmp-prop" data-prop-box aria-label="${boxLabel()}">${propInner()}</section></div></div>`;
    }
    /* 欄の高さを文に合わせる（上限は CSS） */
    function grow() {
      const bar = document.querySelector('[data-prop-box="bar"] [data-prop="in"]');
      if (bar) {
        bar.style.height = '';
        const long = bar.scrollHeight > bar.clientHeight + 2;
        bar.closest('[data-prop-box]').classList.toggle('is-long', long);
        bar.title = long ? bar.value : '';
        if (bar.closest(':focus-within')) bar.style.height = `${bar.scrollHeight + 2}px`; else bar.scrollTop = 0;
      }
      const ta = document.querySelector('#cmp-prop:not([hidden]) [data-prop="in"]');
      if (!ta) return;
      ta.style.height = 'auto';
      ta.style.height = `${ta.scrollHeight + 2}px`;
    }
    function growOl(ta) {
      if (!ta.offsetParent) return;
      ta.style.height = 'auto';
      ta.style.height = `${ta.scrollHeight + 2}px`;
    }
    function setOpen(on, focusBack) {
      const el = document.getElementById('cmp-prop');
      openKey = on && el ? keyNow() : '';
      if (!el) return;
      const had = el.contains(document.activeElement);
      el.hidden = !openKey;
      paintBtns();
      if (openKey) {
        if (D.state === 'error') loadDraft(true);
        paintProps();
        el.querySelector('button[data-prop="close"]').focus({ preventScroll: true });   /* 全文が見えるように盤を出さない */
        grow();
        fit();
      } else if (had || focusBack) {
        const b = [...document.querySelectorAll('button[data-prop="open"]')].find((x) => x.offsetParent);
        if (b) b.focus({ preventScroll: true });
      }
    }
    /* 出ている欄（書き出し・箇所名の横）と入口をそろえる。入力中の欄は描き直さない */
    function paintProps() {
      document.querySelectorAll('[data-prop-box]').forEach((box) => {
        const ta = box.querySelector('textarea');
        if (ta && D.state === 'ready' && (ta === document.activeElement || (box.contains(document.activeElement) && ta.dataset.k === D.key))) { syncProp(box); return; }
        box.innerHTML = propInner(box.dataset.propBox === 'bar', box.dataset.propBox === 'exp');
        if (box.dataset.propBox !== 'exp') box.setAttribute('aria-label', boxLabel());
        if (box.dataset.propBox === 'bar' && D.olOn) box.tabIndex = -1;   /* 押しても焦点の移らないボタン（Safari）でも、広げた欄を閉じない */
        box.classList.toggle('is-dirty', dirty());
      });
      document.querySelectorAll('.cmp-ol [data-prop="ol-in"]').forEach(growOl);
      paintBtns();
      grow();
    }
    function syncProp(box) {
      const ta = box.querySelector('textarea'), b = box.querySelector('[data-prop="save"]'), m = box.querySelector('.cmp-prop-msg');
      if (!ta) return;
      if (ta !== document.activeElement && ta.value !== propText()) ta.value = propText();
      b.disabled = !dirty();
      box.classList.toggle('is-dirty', dirty());
      paintOl(box.querySelector('.cmp-ol'));
      const x = msgProp && msgProp.key === D.key ? msgProp : null;
      m.textContent = x ? x.text : ''; m.classList.toggle('is-bad', !!(x && x.bad));
    }
    const syncProps = () => { document.querySelectorAll('[data-prop-box]').forEach(syncProp); paintBtns(); };
    async function saveProp() {
      if (D.state !== 'ready' || !dirty()) return true;
      const key = D.key, place = D.place, ws = D.ws, text = propDirty() ? typed.get(key) : null, ol = olDirty() ? typedOl.get(key) : null;
      msgProp = { key, text: '保存しています…' }; syncProps();
      /* 命題とアウトラインは別々に送る。片方だけ届かなかったときは、届いた方だけを保存済みにする */
      const sent = async (p) => { try { return await p(); } catch (_) { return false; } };   /* 下で知らせる */
      const okProp = text === null || await sent(() => (ws ? d.workProp(ws, text) : d.acct().placeDrafts.put(place, { proposition: text })));
      if (okProp && text !== null) {
        if (typed.get(key) === text) typed.delete(key);
        if (D.key === key) D.prop = text;
      }
      const clean = ol && CC.cleanOutline(ol), okOl = !ol || await sent(() => d.workOutline(ws, clean));
      if (okOl && ol) {
        if (typedOl.get(key) === ol && clean) typedOl.delete(key);   /* 空にしたときは、並べた数をこの画面の間だけ残す */
        if (D.key === key) D.ol = clean;
      }
      const ok = okProp && okOl;
      if (ok && BC) BC.postMessage({ t: 'saved', key });   /* ほかのタブの欄を、保存した文にそろえる */
      msgProp = { key, text: ok ? '保存しました。' : '保存できませんでした。接続を確かめて、もう一度押してください。', bad: !ok };
      syncProps();
      return ok;
    }
    document.addEventListener('input', (e) => {
      const oi = e.target.closest && e.target.closest('[data-prop="ol-in"]');
      if (oi && D.key === keyNow()) { olType(oi); return; }
      const ta = e.target.closest && e.target.closest('[data-prop="in"]');
      if (!ta || D.key !== keyNow()) return;
      if (ta.value === D.prop) typed.delete(D.key); else typed.set(D.key, ta.value);
      msgProp = null;
      syncProps(); paintFoot();
      grow();
    });
    document.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('button[data-prop]');
      if (!b) return;
      if (b.dataset.prop === 'save') saveProp();
      else if (b.dataset.prop === 'open') setOpen(!isOpen());
      else if (b.dataset.prop === 'close') setOpen(false, true);
      else if (b.dataset.prop === 'reload') { loadDraft(true); paintProps(); }
      else if (b.dataset.prop.startsWith('ol-')) olAct(b);
    }, true);   /* 先に受け取る：スマホ幅の本文の側では、クリックが document まで上がってこない */
    /* PC のヘッダーの欄：書いているあいだだけ広げる（書きかけは残り、「未保存」と「保存する」が見えたままになる） */
    const inBar = (t) => !!(t && t.closest && t.closest('[data-prop-box="bar"]'));
    document.addEventListener('focusin', (e) => { if (inBar(e.target)) grow(); });
    document.addEventListener('focusout', (e) => { if (inBar(e.target)) setTimeout(grow, 0); });
    document.addEventListener('pointerdown', (e) => { if (inBar(e.target) && e.target.closest('[data-prop="save"], [data-prop="reload"]')) e.preventDefault(); }, true);   /* 押した瞬間に欄の形が変わって、ボタンが逃げないように */
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      if (inBar(document.activeElement)) { e.preventDefault(); e.stopImmediatePropagation(); document.activeElement.blur(); return; }
      if (!isOpen()) return;
      e.preventDefault(); e.stopImmediatePropagation();
      setOpen(false, true);
    }, true);

    /* スマホ：盤が出ている間は、パネルを見えている範囲に収め、命題の欄と「保存する」が隠れないところまで送る（#933 と同じ測り方。
       iOS Safari は盤のすぐ上にアドレス表示を重ね、その分は visualViewport から引かれないので、下を BAR_GAP だけ空ける） */
    const vv = root.visualViewport;
    const BAR_GAP = 72;
    const FIELDS = '[data-prop="in"], [data-prop="ol-in"]';
    function fit() {
      if (!vv) return;
      const kb = vv.height * (vv.scale || 1) < Math.max(root.innerHeight, document.documentElement.clientHeight) - 120;
      for (const p of [document.getElementById('cmp-export'), document.getElementById('cmp-prop')]) {
        if (!p) continue;
        p.classList.toggle('is-kb', kb);
        p.style.setProperty('--exp-top', `${Math.max(0, Math.round(vv.offsetTop))}px`);
        p.style.setProperty('--exp-vh', `${Math.round(vv.height)}px`);
      }
      const ta = document.activeElement;
      if (!kb || !ta || !ta.matches(FIELDS)) return;
      const sc = ta.closest('.cmp-prop-sc');
      if (sc) {   /* #960：「保存する」は送る面の外にいつも出ている。書いている欄だけを見えるところへ */
        const a = ta.getBoundingClientRect(), r = sc.getBoundingClientRect();
        if (a.bottom > r.bottom) sc.scrollTop += Math.min(a.bottom - r.bottom, a.top - r.top); else if (a.top < r.top) sc.scrollTop -= r.top - a.top;
        return;
      }
      const act = ta.closest('[data-prop-box]').querySelector('.cmp-prop-act').getBoundingClientRect();
      const over = act.bottom - (vv.offsetTop + vv.height - BAR_GAP);
      if (over <= 0) return;
      let s = ta.parentElement;
      while (s && s !== document.body && !(s.scrollHeight > s.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
      (s && s !== document.body ? s : root).scrollBy(0, Math.ceil(over));
    }
    if (vv) {
      vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
      const refit = (e) => { if (e.target.matches && e.target.matches(FIELDS)) [120, 350, 700].forEach((ms) => setTimeout(fit, ms)); };
      document.addEventListener('focusin', refit); document.addEventListener('focusout', refit);
    }

    /* ───────── 書き出しの一覧 ─────────
       parts：書き出しの箇所。ワークスペースの箇所のぶんだけ並ぶ（#958。章をまたぐ箇所は章ごと）。1つだけのときは、箇所の見出しを立てない */
    const E = { key: '', state: 'idle', gen: 0, parts: [], msg: '', busy: '', undo: null, manual: null };
    const chosenTrs = (p) => CC.trOf(p.trs, choiceOf(p), p.shown);
    const chosenItems = (p) => p.items.filter((x) => CC.picked(x, choiceOf(p)));
    const panel = () => document.getElementById('cmp-pex');
    const here = () => (wid() ? 'このワークスペース' : 'この箇所');
    const many = () => E.parts.length > 1;
    const partOf = (el) => { const b = el.closest('[data-pex-part]'); return E.parts[b ? Number(b.dataset.pexPart) : 0]; };

    /* p.trData：訳の id → { verses, spans }｜null（読めなかった） */
    async function loadTr(p, t) {
      if (p.trData.get(t.id)) return true;
      const got = t.mine ? t : await d.trLoad(t.id.slice(3), p.ref);
      p.trData.set(t.id, got && got.verses ? { verses: got.verses, spans: got.spans || {} } : null);
      return !!p.trData.get(t.id);
    }
    const loadTrs = () => Promise.all(E.parts.flatMap((p) => chosenTrs(p).map((t) => loadTr(p, t))));
    const trDoc = (p, t) => Object.assign({ id: t.id, name: t.name, mine: !!t.mine }, p.trData.get(t.id));
    /* ワークスペースの箇所の選択。まだ変えていない箇所は、以前の箇所ごとの選択（place_drafts）を引き継ぐ */
    async function partChoice(p) {
      const c = (D.raw.get(p.path) || {})[p.ref.chapter];
      if (c) return c;
      const row = await d.acct().placeDrafts.get(p.ref);
      return row && row.choice;
    }

    let handed = false;
    /* 開いた・切り替えた・読み直した。命題と選択も毎回読み直す（別の端末やアカウント設定で変わっていることがある） */
    async function open() {
      setOpen(false);
      const g = ++E.gen, key = keyNow();
      Object.assign(E, { key, state: 'loading', parts: [], msg: '', busy: '', undo: null, manual: null });
      paint();
      try {
        if (!handed) { handed = true; await handOver(); }
        if (g !== E.gen || key !== keyNow()) return;
        const [, got] = await Promise.all([loadDraft(true), d.gather()]);
        if (g !== E.gen || key !== keyNow()) return;
        if (D.state === 'error') throw new Error('draft');
        const parts = got.map((p) => Object.assign({}, p, { trData: new Map(), lxxText: p.input.lxx ? lib.LX.TEXT : null, items: CC.itemsOf(Object.assign({ lib }, p.input)) }));
        if (D.ws) {
          const cs = await Promise.all(parts.map(partChoice));
          if (g !== E.gen || key !== keyNow()) return;
          parts.forEach((p, i) => D.choices.set(p.key, CC.cleanChoice(cs[i])));
        }
        E.parts = parts;
        await loadTrs();
        if (g !== E.gen || key !== keyNow()) return;
        E.state = 'ready';
      } catch (_) {
        if (g !== E.gen) return;
        E.state = 'error';
      }
      paint();
    }
    function close() { E.gen++; if (queue.size) flush(); }

    function rowHtml(p, x) {
      const label = x.tag + (x.range ? `（${x.range}）` : '');
      return `<li class="cmp-pex-i"><label><input type="checkbox" data-pex-item="${esc(x.id)}"${CC.picked(x, choiceOf(p)) ? ' checked' : ''}>`
        + `<span class="cmp-pex-t"><b class="cmp-pex-k">${esc(label)}</b> ${esc(CC.liText({ label: '', text: x.text, link: x.link, post: x.post }))}`
        + [...(x.body || []), ...x.sub].map((l, i) => `<span class="cmp-pex-b">${!x.body && !i ? 'メモ：' : ''}${esc(l)}</span>`).join('') + '</span></label></li>';
    }
    const restOf = (p, v) => p.items.filter((x) => x.v === v && !x.on);
    function restHead(p, v) {
      const rest = restOf(p, v), k = rest.filter((x) => CC.picked(x, choiceOf(p))).length;
      return `見ていないもの（${rest.length}件${k ? `・うち${k}件選択` : ''}）`;
    }
    function trVerseHtml(p, v, i) {
      return chosenTrs(p).map((t) => {
        if (!p.trData.get(t.id)) return `<p class="cmp-pex-tr"><b>${esc(t.name)}</b>：<span class="cmp-missing">（読み込めませんでした）</span></p>`;
        const c = CC.trCell(trDoc(p, t), v, i === 0);
        return `<p class="cmp-pex-tr"><b>${esc(c.label)}</b>：<span${c.none ? ' class="cmp-missing"' : ''}>${c.lines.map(esc).join('<br>')}</span></p>`;
      }).join('');
    }
    function verseHtml(p, v, i) {
      const on = p.items.filter((x) => x.v === v && x.on), rest = restOf(p, v);
      const open1 = rest.some((x) => CC.picked(x, choiceOf(p)));   /* 自分で入れたものがある節は開いておく */
      const rows = (l) => l.map((x) => rowHtml(p, x)).join('');
      return `<section class="cmp-pex-v" data-v="${v}" data-pex-part="${E.parts.indexOf(p)}"><h4>${many() ? esc(d.verseLabel([vkey(p, v)])) : `${v}節`}</h4><div data-pex-trs>${i < 0 ? '' : trVerseHtml(p, v, i)}</div>`
        + (on.length ? `<ul class="cmp-pex-l">${rows(on)}</ul>` : '')
        + (rest.length ? `<details class="cmp-pex-rest" data-v="${v}"${open1 ? ' open' : ''}><summary>${restHead(p, v)}</summary><ul class="cmp-pex-l">${open1 ? rows(rest) : ''}</ul></details>` : '')
        + '</section>';
    }
    function trsHtml(p, place) {
      const on = new Set(chosenTrs(p).map((t) => t.id));
      return `<fieldset class="cmp-pex-trs"><legend>翻訳${place ? `<small>${esc(place)}</small>` : ''}</legend>${p.trs.map((t) => `<label><input type="checkbox" data-pex-tr="${esc(t.id)}"${on.has(t.id) ? ' checked' : ''}> ${esc(t.name)}${t.mine ? '<small>（手元の訳）</small>' : ''}</label>`).join('')}</fieldset>`;
    }
    /* ───── アウトラインごとの選択（#954）─────
       1件＝見出しの1つのチェック。中の節（記録と、見たもの）をまとめて選ぶ・外す。節の無いもの・項目の無いものにはチェックを置かない。
       どのアウトラインにも設定していない節は、終わりに1つ。同じ節が2つに入っていれば両方に出し、チェックはそろう。
       節を設定したアウトラインが無ければ null（節の順の一覧のまま。#962） */
    const vkey = (p, v) => `${p.ref.book}.${p.ref.chapter}.${v}`;
    function groups() {
      const l = CC.frame(olDoc(), E.parts);
      return l && l.map((g) => Object.assign(g, { refs: g.rest ? d.verseLabel(g.vs.map((x) => vkey(E.parts[x.p], x.v))) : g.refs, vs: g.vs.map((x) => ({ p: E.parts[x.p], v: x.v, i: x.i })) }));
    }
    const groupItems = (g, on) => g.vs.flatMap(({ p, v }) => p.items.filter((x) => x.v === v && (!on || x.on)).map((x) => ({ p, x })));
    /* いまの形：all（記録と見たものが全部入っている）｜some｜none。n＝入っている件数 */
    function groupState(g) {
      const base = groupItems(g, true), n = groupItems(g).filter(({ p, x }) => CC.picked(x, choiceOf(p))).length;
      const all = base.length > 0 && base.every(({ p, x }) => CC.picked(x, choiceOf(p)));
      return { base: base.length, n, on: all || (!base.length && n > 0), some: n > 0 && !all && base.length > 0 };
    }
    function groupHtml(g, i) {
      const st = groupState(g), box = st.base || st.n;
      const name = `<span class="cmp-pex-gt">${g.n ? `${g.n}. ` : ''}${esc(g.text.trim() || `節：${g.refs}`)}</span>`;
      return `<section class="cmp-pex-g${g.rest ? ' is-rest' : ''}" data-pex-g="${i}">`
        + (box ? `<label class="cmp-pex-gh"><input type="checkbox" data-pex-ol="${i}"${st.on ? ' checked' : ''}>${name}<span class="cmp-pex-gn">${st.n}件</span></label>` : `<p class="cmp-pex-gh is-none">${name}</p>`)
        + (g.vs.length ? `<details class="cmp-pex-gd"><summary>${esc(g.refs)}</summary>${g.vs.map(({ p, v, i: j }) => verseHtml(p, v, j)).join('')}</details>` : g.refs ? `<p class="cmp-pex-gr">${esc(g.refs)}</p>` : '')
        + '</section>';
    }
    /* 選択が変わった後、画面のチェックと件数を今の選択にそろえる（一覧は描き直さない＝開いた所・送った位置はそのまま） */
    function syncChecks() {
      const el = panel(), gs = groups();
      if (!el || !gs) return;
      el.querySelectorAll('[data-pex-item]').forEach((c) => { const p = partOf(c), x = p.items.find((y) => y.id === c.dataset.pexItem); if (x) c.checked = CC.picked(x, choiceOf(p)); });
      el.querySelectorAll('.cmp-pex-rest').forEach((det) => { det.querySelector('summary').textContent = restHead(partOf(det), Number(det.dataset.v)); });
      el.querySelectorAll('[data-pex-g]').forEach((s) => {
        const st = groupState(gs[Number(s.dataset.pexG)]), c = s.querySelector('[data-pex-ol]'), n = s.querySelector('.cmp-pex-gn');
        if (c) { c.checked = st.on; c.indeterminate = st.some; }
        if (n) n.textContent = `${st.n}件`;
      });
    }
    function chooseGroup(g, on) {
      const next = new Map();
      for (const { p, x } of groupItems(g, on)) if (CC.picked(x, choiceOf(p)) !== on) next.set(p, CC.choose(next.get(p) || choiceOf(p), x.id, on));
      next.forEach((c, p) => setChoice(p, c));
    }
    /* アウトラインだけの一覧（見せるだけ。書く場所は命題の欄の中の1つ） */
    function olListHtml() {
      const l = olDoc();
      return l.length ? `<section class="cmp-pex-ol" aria-label="アウトライン"><h3 class="cmp-prop-h">アウトライン</h3><ol>${l.map((x) => `<li>${esc(x.text.trim())}${x.refs ? `<small>節：${esc(x.refs)}</small>` : ''}</li>`).join('')}</ol></section>` : '';
    }
    const partHead = (p) => `${esc(p.label)}<small>翻訳 ${chosenTrs(p).length}件・項目 ${chosenItems(p).length}件</small>`;
    function partHtml(p, i) {
      const inner = `${trsHtml(p)}<div class="cmp-pex-vs">${p.verses.map((v, j) => verseHtml(p, v, j)).join('')}</div>`;
      return many() ? `<details class="cmp-pex-part" data-pex-part="${i}"${p.now ? ' open' : ''}><summary>${partHead(p)}</summary>${inner}</details>` : inner;
    }
    function docNow() {
      const one = (p) => ({ ref: p.ref, place: { label: p.label, url: p.url }, verses: p.verses, trs: chosenTrs(p).map((t) => trDoc(p, t)), items: chosenItems(p) });
      const base = { proposition: D.state === 'ready' ? propText() : '', outline: olDoc(), verseLabel: d.verseLabel, lxxText: (E.parts.find((p) => p.lxxText) || {}).lxxText || {} };
      return CC.build(Object.assign(base, many() ? { place: { label: d.workLabel() }, parts: E.parts.map(one) } : one(E.parts[0])));
    }
    function footInner() {
      const n = new Set(E.parts.flatMap((p) => chosenTrs(p).map((t) => t.id))).size, m = E.parts.reduce((k, p) => k + chosenItems(p).length, 0);
      const none = !n && !m && !(D.state === 'ready' && propText().trim()) && !olDoc().length;
      const btn = (k, label) => `<button type="button" class="cmp-btn app-btn app-btn--sm" data-pex="${k}"${none || E.busy ? ' disabled' : ''}${E.busy === k ? ' aria-busy="true"' : ''}>${label}</button>`;
      return `<p class="cmp-pex-n" role="status">翻訳 <b>${n}件</b>・項目 <b>${m}件</b></p>`
        + `<div class="cmp-exp-act">${btn('txt', 'テキスト')}${btn('docx', 'Word')}${btn('html', '書式つきでコピー')}${btn('md', 'Markdownでコピー')}</div>`
        + (E.msg || msgErr ? `<p class="cmp-pex-msg" role="status">${esc(E.msg || msgErr)}</p>` : '')
        + (E.manual ? `<div class="cmp-coll-copyfb"><p class="cmp-mine-note" role="status">コピーできませんでした（このブラウザでは自動でコピーできません）。下の文を選んでコピーしてください。</p><textarea class="cmp-mine-in cmp-coll-copyta app-input" rows="6" readonly aria-label="コピーする文">${esc(E.manual)}</textarea></div>` : '');
    }
    function paintFoot() { const f = panel() && panel().querySelector('[data-pex-foot]'); if (f) f.innerHTML = footInner(); }
    function innerHtml() {
      const coll = d.collButton();   /* スマホ幅では、記録の面への入口はここだけ（#775） */
      if (E.state === 'error') return `${coll}<p class="cmp-note" role="status">${here()}の記録を読み込めませんでした。接続を確かめてください。</p><p class="cmp-exp-act"><button type="button" class="cmp-btn app-btn app-btn--sm" data-pex="reload">読み込み直す</button></p>`;
      if (E.state !== 'ready') return `${coll}<p class="cmp-note" role="status">${here()}の記録と、見たものを読み込んでいます…</p>`;
      const bad = [...new Set(E.parts.flatMap((p) => [...(p.viewedFail ? ['見たものの履歴（見たものにもチェックが付いていません）'] : []), ...p.fails]))];
      const gs = groups();
      return coll + `<section class="cmp-prop" data-prop-box="exp" aria-label="命題">${propInner(false, true)}</section>`
        + (D.state === 'none' ? '<p class="cmp-note">選んだ内容は、この画面を開いている間だけ残ります。</p>' : '')
        + (bad.length ? `<p class="cmp-note" role="status">読み込めなかったもの：${esc(bad.join('、'))}。<button type="button" class="app-btn app-btn--sm" data-pex="reload">読み込み直す</button></p>` : '')
        + olListHtml()
        + (gs ? E.parts.map((p, i) => `<div data-pex-part="${i}">${trsHtml(p, many() ? p.label : '')}</div>`).join('') + `<section class="cmp-pex-gs" aria-label="アウトラインごとの節と記録">${gs.map(groupHtml).join('')}</section>` : E.parts.map(partHtml).join(''))
        + `<p class="cmp-pex-reset"><button type="button" class="app-btn app-btn--sm" data-pex="reset">初期状態に戻す</button><span role="status" data-pex-undo></span></p>`
        + `<div class="cmp-pex-foot" data-pex-foot>${footInner()}</div>`;
    }
    function paint() {
      const el = panel();
      if (!el) return;
      const was = [...el.querySelectorAll('.cmp-pex-part, .cmp-pex-gd')].map((x) => x.open);   /* 開いていた箇所・アウトラインはそのまま */
      el.innerHTML = innerHtml();
      if (was.length) el.querySelectorAll('.cmp-pex-part, .cmp-pex-gd').forEach((x, i) => { x.open = !!was[i]; });
      syncChecks();
      fit();
    }

    /* ───────── 操作 ───────── */
    function onChange(t) {
      const p = partOf(t);
      if (t.dataset.pexOl != null) {
        const g = groups()[Number(t.dataset.pexOl)];
        chooseGroup(g, t.checked);
      } else if (t.dataset.pexItem != null) {
        setChoice(p, CC.choose(choiceOf(p), t.dataset.pexItem, t.checked));
        const det = t.closest('.cmp-pex-rest');
        if (det) det.querySelector('summary').textContent = restHead(p, Number(det.dataset.v));
      } else if (t.dataset.pexTr != null) {
        setChoice(p, CC.chooseTr(p.trs, choiceOf(p), p.shown, t.dataset.pexTr, t.checked));
        const tr = p.trs.find((x) => x.id === t.dataset.pexTr);
        const g = E.gen, k = E.parts.indexOf(p);
        const draw = () => { if (g === E.gen && panel()) panel().querySelectorAll(`.cmp-pex-v[data-pex-part="${k}"]`).forEach((s) => { const v = Number(s.dataset.v); const i = p.verses.indexOf(v); if (i >= 0) s.querySelector('[data-pex-trs]').innerHTML = trVerseHtml(p, v, i); }); };
        if (t.checked && tr && !p.trData.get(tr.id)) loadTr(p, tr).then(draw); else draw();
      } else return;
      const head = t.closest('.cmp-pex-part');
      if (head) head.querySelector('summary').innerHTML = partHead(p);
      syncChecks();
      clearNotes();
      paintFoot();
    }
    function clearNotes() {
      E.msg = ''; E.manual = null; E.undo = null;
      const u = panel() && panel().querySelector('[data-pex-undo]');
      if (u) u.textContent = '';
    }
    function reset() {
      const was = E.parts.map(choiceOf);
      E.parts.forEach((p) => setChoice(p, {}));
      clearNotes();
      const top = scroller() ? scroller().scrollTop : 0;
      loadTrs().then(() => {
        E.undo = was;
        paint();
        if (scroller()) scroller().scrollTop = top;
        const u = panel() && panel().querySelector('[data-pex-undo]');
        if (u) u.innerHTML = '初期状態に戻しました。<button type="button" class="app-btn app-btn--sm" data-pex="undo">取り消す</button>';
      });
    }
    const scroller = () => document.getElementById('cmp-export');
    const NAMES = { txt: 'テキスト', docx: 'Word' };
    /* コピーは、押した操作の中でそのまま書く（途中で待つと、Safari などが書き込みを断る）。訳文は選んだときに読み込んである */
    async function run(kind) {
      if (E.busy || E.state !== 'ready') return;
      clearNotes();
      const missing = () => E.parts.flatMap((p) => chosenTrs(p).filter((t) => !p.trData.get(t.id)));
      if (missing().length) {
        E.busy = kind; paintFoot();
        await loadTrs();
        E.busy = '';
        const bad = [...new Set(missing().map((t) => t.name))];
        if (bad.length) { E.msg = `${bad.join('・')}の本文を読み込めませんでした。もう一度押すか、チェックを外してください。`; paintFoot(); return; }
      }
      const doc = docNow();
      if (!doc) return;
      if (dirty()) saveProp();
      try {
        if (kind === 'txt') d.download(`${d.fileName(E.parts)}.txt`, '\uFEFF' + doc.text.replace(/\n/g, '\r\n'), 'text/plain;charset=utf-8');
        else if (kind === 'docx') d.download(`${d.fileName(E.parts)}.docx`, d.toDocx(doc.paras), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
        else if (await d.copy(kind, doc)) E.msg = `${kind === 'md' ? 'Markdownで' : '書式つきで'}コピーしました。`;
        else E.manual = kind === 'md' ? doc.markdown : doc.text;
        if (NAMES[kind]) E.msg = `${NAMES[kind]}で書き出しました。`;
      } catch (_) { E.msg = '書き出せませんでした。もう一度押してください。'; }
      paintFoot();
      const ta = E.manual && panel() && panel().querySelector('.cmp-coll-copyta');
      if (ta) { ta.focus(); ta.select(); }
    }
    d.host.addEventListener('change', (e) => { if (e.target.closest('#cmp-pex')) onChange(e.target); });
    d.host.addEventListener('click', (e) => {
      const b = e.target.closest('#cmp-pex [data-pex]');
      if (!b || b.disabled) return;
      const k = b.dataset.pex;
      if (k === 'reload') open();
      else if (k === 'reset') reset();
      else if (k === 'undo') { const was = E.undo; if (was) { E.parts.forEach((p, i) => setChoice(p, was[i])); clearNotes(); loadTrs().then(paint); } }
      else run(k);
    });
    /* 見ていないものは、開いたときに中身を描く */
    d.host.addEventListener('toggle', (e) => {
      const det = e.target;
      if (!det.matches || !det.matches('.cmp-pex-rest') || !det.open) return;
      const ul = det.querySelector('ul');
      if (!ul.children.length) { const p = partOf(det); ul.innerHTML = restOf(p, Number(det.dataset.v)).map((x) => rowHtml(p, x)).join(''); }
    }, true);

    return { btnHtml, panelHtml, fieldHtml, open, close, refresh };
  }

  root.CompareExport = { create };
})(typeof window !== 'undefined' ? window : globalThis);
