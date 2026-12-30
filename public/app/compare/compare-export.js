/**
 * compare-export.js — FishGate の「この箇所の書き出し」の一覧と、中心命題の欄（キュー #935・#942）
 *
 * 「書き出す」のパネルの［この箇所］の面（compare-page.js の exportHtml が枠を作り、中身はここが描く）と、
 * 中心命題の欄を受け持つ。欄は2か所：箇所名の横の入口（#942。PC はヘッダー、スマホは下の帯。押すと PC は欄が広がり、スマホはシート）と、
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
    const D = { key: '', place: null, ws: '', state: 'idle', prop: '', old: null, choices: new Map(), raw: new Map(), wait: null, gen: 0 };   /* state：loading｜ready｜none（表がまだ無い）｜error。choices：書き出しの箇所（part.key）→ 選択。raw（#958）：箇所のパス → { "<章>": 選択 } */
    const typed = new Map();    /* 箇所（ワークスペース） → 書きかけの命題 */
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
      Object.assign(D, { key, place, ws: wid(), waiting: w.state === 'wait', state: 'loading', prop: '', old: null, choices: new Map(), raw: new Map() });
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
      const t = propOf(d.work());
      if (t !== D.prop) { D.prop = t; paintProps(); }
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
    root.addEventListener('pagehide', () => { if (queue.size) flush(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && queue.size) flush(); });

    /* ───────── 中心命題の欄 ───────── */
    const propText = () => (typed.has(D.key) ? typed.get(D.key) : D.prop);
    const propDirty = () => typed.has(D.key) && typed.get(D.key) !== D.prop;
    /* bar（#944）：PC のヘッダーの、いつも出ていてそのまま書ける欄。見出しは置かず（読み上げの名前は同じ）、「保存する」は書いているあいだと未保存のときだけ見せる（CSS） */
    function propInner(bar) {
      if (D.key !== keyNow() || D.state === 'none' || D.state === 'idle') return '';
      if (D.state === 'loading') return '<h3 class="cmp-prop-h">中心命題</h3><p class="cmp-note">読み込み中…</p>';
      if (D.state === 'error') return '<h3 class="cmp-prop-h">中心命題</h3><p class="cmp-note" role="status">中心命題を読み込めませんでした。</p><span class="cmp-mine-act"><button type="button" class="app-btn app-btn--sm" data-prop="reload">読み込み直す</button></span>';
      const m = msgProp && msgProp.key === D.key ? msgProp : null;
      return (bar ? '' : '<h3 class="cmp-prop-h">中心命題</h3>')
        + `<textarea class="cmp-prop-in app-input" data-prop="in" rows="${bar ? 1 : 2}" maxlength="${PROP_MAX}" aria-label="${esc(nowLabel())} の中心命題" placeholder="${bar ? '命題を書く' : D.ws ? '中心を、自分の言葉で' : 'この箇所の中心を、自分の言葉で'}">${esc(propText())}</textarea>`
        + `<span class="cmp-prop-act">${bar ? '<span class="cmp-propb-d">未保存</span>' : ''}<button type="button" class="app-btn app-btn--sm${bar ? '' : ' app-btn--primary'}" data-prop="save"${propDirty() ? '' : ' disabled'}>保存する</button><span class="cmp-prop-msg${m && m.bad ? ' is-bad' : ''}" role="status">${esc(m ? m.text : '')}</span></span>`;
    }
    /* PC のヘッダーの欄（#944）。1行で出し、押すと下へ広がる（重ねるだけで、列は動かない）。長い文は1行目と「…」、全文は title と開いた欄 */
    function fieldHtml(cls) {
      if (!keyNow()) return '';
      loadDraft();
      return `<div class="cmp-propf ${cls}"><section class="cmp-prop${propDirty() ? ' is-dirty' : ''}" data-prop-box="bar" aria-label="中心命題">${propInner(true)}</section></div>`;
    }
    /* ───────── スマホの、箇所名の横の入口とそのシート（#942）───────── */
    let openKey = '';    /* シートを開いている箇所（閉じていれば ''） */
    const isOpen = () => !!openKey && openKey === keyNow();
    const nowLabel = () => (!keyNow() ? '' : wid() ? d.workLabel() : d.label());
    /* 入口の1行。長い文は CSS で省略する（全文は開いた欄で見る）。改行は空白にする */
    function btnState() {
      if (D.key !== keyNow() || D.state === 'idle' || D.state === 'loading') return { text: '', label: '中心命題を読み込み中' };
      if (D.state === 'none') return { hidden: true, text: '', label: '' };
      if (D.state === 'error') return { text: '命題を読み込めません', label: '中心命題を読み込めませんでした。開いて読み込み直す', empty: true };
      const t = propText().replace(/\s+/g, ' ').trim(), dirty = propDirty();
      return { text: t || '命題を書く', empty: !t, dirty, label: (t ? `中心命題：${t}` : '中心命題を書く') + (dirty ? '（未保存）' : '') };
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
        + `<section class="cmp-prop" data-prop-box aria-label="中心命題">${propInner()}</section></div></div>`;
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
        if (ta && ta === document.activeElement && D.state === 'ready') { syncProp(box); return; }
        box.innerHTML = propInner(box.dataset.propBox === 'bar');
        box.classList.toggle('is-dirty', propDirty());
      });
      paintBtns();
      grow();
    }
    function syncProp(box) {
      const ta = box.querySelector('textarea'), b = box.querySelector('[data-prop="save"]'), m = box.querySelector('.cmp-prop-msg');
      if (!ta) return;
      if (ta !== document.activeElement && ta.value !== propText()) ta.value = propText();
      b.disabled = !propDirty();
      box.classList.toggle('is-dirty', propDirty());
      const x = msgProp && msgProp.key === D.key ? msgProp : null;
      m.textContent = x ? x.text : ''; m.classList.toggle('is-bad', !!(x && x.bad));
    }
    const syncProps = () => { document.querySelectorAll('[data-prop-box]').forEach(syncProp); paintBtns(); };
    async function saveProp() {
      if (D.state !== 'ready' || !propDirty()) return true;
      const key = D.key, place = D.place, ws = D.ws, text = typed.get(key);
      msgProp = { key, text: '保存しています…' }; syncProps();
      let ok = false;
      try { ok = await (ws ? d.workProp(ws, text) : d.acct().placeDrafts.put(place, { proposition: text })); } catch (_) { /* 下で知らせる */ }
      if (ok) {
        if (typed.get(key) === text) typed.delete(key);
        if (D.key === key) D.prop = text;
      }
      msgProp = { key, text: ok ? '保存しました。' : '保存できませんでした。接続を確かめて、もう一度押してください。', bad: !ok };
      syncProps();
      return ok;
    }
    document.addEventListener('input', (e) => {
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
      if (!kb || !ta || !ta.matches('[data-prop="in"]')) return;
      const act = ta.closest('[data-prop-box]').querySelector('.cmp-prop-act').getBoundingClientRect();
      const over = act.bottom - (vv.offsetTop + vv.height - BAR_GAP);
      if (over <= 0) return;
      let s = ta.parentElement;
      while (s && s !== document.body && !(s.scrollHeight > s.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
      (s && s !== document.body ? s : root).scrollBy(0, Math.ceil(over));
    }
    if (vv) {
      vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
      const refit = (e) => { if (e.target.matches && e.target.matches('[data-prop="in"]')) [120, 350, 700].forEach((ms) => setTimeout(fit, ms)); };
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

    /* パネルを開いた・切り替えた・読み直した。命題と選択も毎回読み直す（別の端末やアカウント設定で変わっていることがある） */
    async function open() {
      setOpen(false);
      const g = ++E.gen, key = keyNow();
      Object.assign(E, { key, state: 'loading', parts: [], msg: '', busy: '', undo: null, manual: null });
      paint();
      try {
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
      return `<section class="cmp-pex-v" data-v="${v}"><h4>${v}節</h4><div data-pex-trs>${trVerseHtml(p, v, i)}</div>`
        + (on.length ? `<ul class="cmp-pex-l">${rows(on)}</ul>` : '')
        + (rest.length ? `<details class="cmp-pex-rest" data-v="${v}"${open1 ? ' open' : ''}><summary>${restHead(p, v)}</summary><ul class="cmp-pex-l">${open1 ? rows(rest) : ''}</ul></details>` : '')
        + '</section>';
    }
    function trsHtml(p) {
      const on = new Set(chosenTrs(p).map((t) => t.id));
      return `<fieldset class="cmp-pex-trs"><legend>翻訳</legend>${p.trs.map((t) => `<label><input type="checkbox" data-pex-tr="${esc(t.id)}"${on.has(t.id) ? ' checked' : ''}> ${esc(t.name)}${t.mine ? '<small>（手元の訳）</small>' : ''}</label>`).join('')}</fieldset>`;
    }
    const partHead = (p) => `${esc(p.label)}<small>翻訳 ${chosenTrs(p).length}件・項目 ${chosenItems(p).length}件</small>`;
    function partHtml(p, i) {
      const inner = `${trsHtml(p)}<div class="cmp-pex-vs">${p.verses.map((v, j) => verseHtml(p, v, j)).join('')}</div>`;
      return many() ? `<details class="cmp-pex-part" data-pex-part="${i}"${p.now ? ' open' : ''}><summary>${partHead(p)}</summary>${inner}</details>` : inner;
    }
    function docNow() {
      const one = (p) => ({ place: { label: p.label, url: p.url }, verses: p.verses, trs: chosenTrs(p).map((t) => trDoc(p, t)), items: chosenItems(p) });
      const base = { proposition: D.state === 'ready' ? propText() : '', lxxText: (E.parts.find((p) => p.lxxText) || {}).lxxText || {} };
      return CC.build(Object.assign(base, many() ? { place: { label: d.workLabel() }, parts: E.parts.map(one) } : one(E.parts[0])));
    }
    function footInner() {
      const n = new Set(E.parts.flatMap((p) => chosenTrs(p).map((t) => t.id))).size, m = E.parts.reduce((k, p) => k + chosenItems(p).length, 0);
      const none = !n && !m && !(D.state === 'ready' && propText().trim());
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
      return coll + `<section class="cmp-prop" data-prop-box aria-label="中心命題">${propInner()}</section>`
        + (D.state === 'none' ? '<p class="cmp-note">選んだ内容は、この画面を開いている間だけ残ります。</p>' : '')
        + (bad.length ? `<p class="cmp-note" role="status">読み込めなかったもの：${esc(bad.join('、'))}。<button type="button" class="app-btn app-btn--sm" data-pex="reload">読み込み直す</button></p>` : '')
        + E.parts.map(partHtml).join('')
        + `<p class="cmp-pex-reset"><button type="button" class="app-btn app-btn--sm" data-pex="reset">初期状態に戻す</button><span role="status" data-pex-undo></span></p>`
        + `<div class="cmp-pex-foot" data-pex-foot>${footInner()}</div>`;
    }
    function paint() {
      const el = panel();
      if (!el) return;
      const was = [...el.querySelectorAll('.cmp-pex-part')].map((x) => x.open);   /* 開いていた箇所はそのまま */
      el.innerHTML = innerHtml();
      if (was.length) el.querySelectorAll('.cmp-pex-part').forEach((x, i) => { x.open = !!was[i]; });
      fit();
    }

    /* ───────── 操作 ───────── */
    function onChange(t) {
      const p = partOf(t);
      if (t.dataset.pexItem != null) {
        setChoice(p, CC.choose(choiceOf(p), t.dataset.pexItem, t.checked));
        const det = t.closest('.cmp-pex-rest');
        if (det) det.querySelector('summary').textContent = restHead(p, Number(det.dataset.v));
      } else if (t.dataset.pexTr != null) {
        setChoice(p, CC.chooseTr(p.trs, choiceOf(p), p.shown, t.dataset.pexTr, t.checked));
        const tr = p.trs.find((x) => x.id === t.dataset.pexTr);
        const g = E.gen, box = t.closest('[data-pex-part]');
        const draw = () => { if (g === E.gen && panel()) (box || panel()).querySelectorAll('.cmp-pex-v').forEach((s, i) => { s.querySelector('[data-pex-trs]').innerHTML = trVerseHtml(p, Number(s.dataset.v), i); }); };
        if (t.checked && tr && !p.trData.get(tr.id)) loadTr(p, tr).then(draw); else draw();
      } else return;
      const head = t.closest('.cmp-pex-part');
      if (head) head.querySelector('summary').innerHTML = partHead(p);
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
      if (propDirty()) saveProp();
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
