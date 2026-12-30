/**
 * compare-export.js — FishGate の「この箇所の書き出し」の一覧と、中心命題の欄（キュー #935・#942）
 *
 * 「書き出す」のパネルの［この箇所］の面（compare-page.js の exportHtml が枠を作り、中身はここが描く）と、
 * 中心命題の欄を受け持つ。欄は2か所：箇所名の横の入口（#942。PC はヘッダー、スマホは下の帯。押すと PC は欄が広がり、スマホはシート）と、
 * 書き出しの一覧の先頭（最後の確認の場）。記録の一覧には置かない。
 * 項目の並べ方・初期チェック・4つの形の組み立ては compare-copy.js（DOM なし）。保存は Account.placeDrafts（表 place_drafts）。
 *
 * 保存の扱い：
 *   ・箇所（書・章・開始節・終了節）ごとに1つ。別の範囲の命題・選択は使わない（無ければ空・初期状態）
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
    const keyNow = () => { const p = placeNow(); return p ? keyOf(p) : ''; };

    /* ───────── 箇所ごとの下書き（命題と選択） ───────── */
    const D = { key: '', place: null, state: 'idle', prop: '', choice: {}, wait: null, gen: 0 };   /* state：loading｜ready｜none（表がまだ無い）｜error */
    const typed = new Map();    /* 箇所 → 書きかけの命題 */
    const local = new Map();    /* 箇所 → 選択（表がまだ無いとき） */
    const queue = new Map();    /* 箇所 → まだ送っていない選択 { place, choice } */
    let msgProp = null, msgErr = '';     /* 命題の欄の知らせ { key, text, bad } ／ 選択の保存の失敗 */

    /* force：読み直す。同じ箇所はもう一度読まない */
    function loadDraft(force) {
      const place = placeNow();
      if (!place) return Promise.resolve();
      const key = keyOf(place);
      if (!force && D.key === key && D.state !== 'error') return D.wait;
      const g = ++D.gen;
      Object.assign(D, { key, place, state: 'loading', prop: '', choice: {} });
      const A = d.acct();
      const still = () => D.gen === g;
      D.wait = (async () => {
        try {
          await flush();
          if (!A || !A.user()) throw new Error('no user');
          const row = await A.placeDrafts.get(place);
          if (!still()) return;
          D.state = row ? 'ready' : 'none';
          D.prop = (row && row.proposition) || '';
          D.choice = CC.cleanChoice(row ? (queue.has(key) ? queue.get(key).choice : row.choice) : local.get(key));
        } catch (_) { if (still()) D.state = 'error'; }
        if (still()) paintProps();
      })();
      return D.wait;
    }

    let timer = 0, chain = Promise.resolve();
    function setChoice(choice) {
      D.choice = CC.cleanChoice(choice);
      if (D.state !== 'ready') { local.set(D.key, D.choice); return; }
      queue.set(D.key, { place: D.place, choice: D.choice });
      clearTimeout(timer);
      timer = setTimeout(flush, SAVE_MS);
    }
    /* 送っていない選択を順に送る（古い選択が後から届いて上書きしないように、1つずつ） */
    function flush() {
      clearTimeout(timer);
      chain = chain.then(async () => {
        for (const [key, q] of [...queue]) {
          try {
            await d.acct().placeDrafts.put(q.place, { choice: q.choice });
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
        + `<textarea class="cmp-prop-in app-input" data-prop="in" rows="${bar ? 1 : 2}" maxlength="${PROP_MAX}" aria-label="${esc(d.label())} の中心命題" placeholder="${bar ? '命題を書く' : 'この箇所の中心を、自分の言葉で'}">${esc(propText())}</textarea>`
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
    const nowLabel = () => (keyNow() ? d.label() : '');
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
      const key = D.key, place = D.place, text = typed.get(key);
      msgProp = { key, text: '保存しています…' }; syncProps();
      let ok = false;
      try { ok = await d.acct().placeDrafts.put(place, { proposition: text }); } catch (_) { /* 下で知らせる */ }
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
    document.addEventListener('pointerdown', (e) => { if (inBar(e.target) && e.target.closest('[data-prop="save"]')) e.preventDefault(); }, true);   /* 押した瞬間に欄が閉じて、ボタンが逃げないように */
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

    /* ───────── この箇所の一覧 ───────── */
    const E = { key: '', state: 'idle', gen: 0, items: [], trs: [], shown: '', verses: [], fails: [], viewedFail: false, msg: '', busy: '', undo: null, manual: null };
    const trData = new Map();   /* 訳の id → { verses, spans }｜null（読めなかった） */
    const chosenTrs = () => CC.trOf(E.trs, D.choice, E.shown);
    const chosenItems = () => E.items.filter((x) => CC.picked(x, D.choice));
    const panel = () => document.getElementById('cmp-pex');

    async function loadTr(t) {
      if (trData.get(t.id)) return true;
      const got = t.mine ? t : await d.trLoad(t.id.slice(3));
      trData.set(t.id, got && got.verses ? { verses: got.verses, spans: got.spans || {} } : null);
      return !!trData.get(t.id);
    }
    const trDoc = (t) => Object.assign({ id: t.id, name: t.name, mine: !!t.mine }, trData.get(t.id));

    /* パネルを開いた・切り替えた・読み直した。命題と選択も毎回読み直す（別の端末やアカウント設定で変わっていることがある） */
    async function open() {
      setOpen(false);
      const g = ++E.gen, key = keyNow();
      Object.assign(E, { key, state: 'loading', items: [], fails: [], viewedFail: false, msg: '', busy: '', undo: null, manual: null });
      trData.clear();
      paint();
      try {
        const [, got] = await Promise.all([loadDraft(true), d.gather()]);
        if (g !== E.gen || key !== keyNow()) return;
        if (D.state === 'error') throw new Error('draft');
        E.trs = got.trs; E.shown = got.shown; E.verses = got.verses; E.fails = got.fails; E.viewedFail = got.viewedFail; E.lxxText = got.input.lxx ? lib.LX.TEXT : null;
        E.items = CC.itemsOf(Object.assign({ lib }, got.input));
        await Promise.all(chosenTrs().map(loadTr));
        if (g !== E.gen || key !== keyNow()) return;
        E.state = 'ready';
      } catch (_) {
        if (g !== E.gen) return;
        E.state = 'error';
      }
      paint();
    }
    function close() { E.gen++; if (queue.size) flush(); }

    function rowHtml(x) {
      const label = x.tag + (x.range ? `（${x.range}）` : '');
      return `<li class="cmp-pex-i"><label><input type="checkbox" data-pex-item="${esc(x.id)}"${CC.picked(x, D.choice) ? ' checked' : ''}>`
        + `<span class="cmp-pex-t"><b class="cmp-pex-k">${esc(label)}</b> ${esc(CC.liText({ label: '', text: x.text, link: x.link, post: x.post }))}`
        + [...(x.body || []), ...x.sub].map((l, i) => `<span class="cmp-pex-b">${!x.body && !i ? 'メモ：' : ''}${esc(l)}</span>`).join('') + '</span></label></li>';
    }
    const restOf = (v) => E.items.filter((x) => x.v === v && !x.on);
    function restHead(v) {
      const rest = restOf(v), k = rest.filter((x) => CC.picked(x, D.choice)).length;
      return `見ていないもの（${rest.length}件${k ? `・うち${k}件選択` : ''}）`;
    }
    function trVerseHtml(v, i) {
      return chosenTrs().map((t) => {
        if (!trData.get(t.id)) return `<p class="cmp-pex-tr"><b>${esc(t.name)}</b>：<span class="cmp-missing">（読み込めませんでした）</span></p>`;
        const c = CC.trCell(trDoc(t), v, i === 0);
        return `<p class="cmp-pex-tr"><b>${esc(c.label)}</b>：<span${c.none ? ' class="cmp-missing"' : ''}>${c.lines.map(esc).join('<br>')}</span></p>`;
      }).join('');
    }
    function verseHtml(v, i) {
      const on = E.items.filter((x) => x.v === v && x.on), rest = restOf(v);
      const open1 = rest.some((x) => CC.picked(x, D.choice));   /* 自分で入れたものがある節は開いておく */
      return `<section class="cmp-pex-v" data-v="${v}"><h4>${v}節</h4><div data-pex-trs>${trVerseHtml(v, i)}</div>`
        + (on.length ? `<ul class="cmp-pex-l">${on.map(rowHtml).join('')}</ul>` : '')
        + (rest.length ? `<details class="cmp-pex-rest" data-v="${v}"${open1 ? ' open' : ''}><summary>${restHead(v)}</summary><ul class="cmp-pex-l">${open1 ? rest.map(rowHtml).join('') : ''}</ul></details>` : '')
        + '</section>';
    }
    function trsHtml() {
      const on = new Set(chosenTrs().map((t) => t.id));
      return `<fieldset class="cmp-pex-trs"><legend>翻訳</legend>${E.trs.map((t) => `<label><input type="checkbox" data-pex-tr="${esc(t.id)}"${on.has(t.id) ? ' checked' : ''}> ${esc(t.name)}${t.mine ? '<small>（手元の訳）</small>' : ''}</label>`).join('')}</fieldset>`;
    }
    function docNow() {
      const p = { label: d.label(), url: d.url() };
      return CC.build({ place: p, proposition: D.state === 'ready' ? propText() : '', verses: E.verses, trs: chosenTrs().map(trDoc), items: chosenItems(), lxxText: E.lxxText || {} });
    }
    function footInner() {
      const n = chosenTrs().length, m = chosenItems().length;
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
      if (E.state === 'error') return `${coll}<p class="cmp-note" role="status">この箇所の記録を読み込めませんでした。接続を確かめてください。</p><p class="cmp-exp-act"><button type="button" class="cmp-btn app-btn app-btn--sm" data-pex="reload">読み込み直す</button></p>`;
      if (E.state !== 'ready') return `${coll}<p class="cmp-note" role="status">この箇所の記録と、見たものを読み込んでいます…</p>`;
      const bad = [...(E.viewedFail ? ['見たものの履歴（見たものにもチェックが付いていません）'] : []), ...E.fails];
      return coll + `<section class="cmp-prop" data-prop-box aria-label="中心命題">${propInner()}</section>`
        + (D.state === 'none' ? '<p class="cmp-note">選んだ内容は、この画面を開いている間だけ残ります。</p>' : '')
        + (bad.length ? `<p class="cmp-note" role="status">読み込めなかったもの：${esc(bad.join('、'))}。<button type="button" class="app-btn app-btn--sm" data-pex="reload">読み込み直す</button></p>` : '')
        + trsHtml()
        + `<div class="cmp-pex-vs">${E.verses.map(verseHtml).join('')}</div>`
        + `<p class="cmp-pex-reset"><button type="button" class="app-btn app-btn--sm" data-pex="reset">初期状態に戻す</button><span role="status" data-pex-undo></span></p>`
        + `<div class="cmp-pex-foot" data-pex-foot>${footInner()}</div>`;
    }
    function paint() { const el = panel(); if (el) { el.innerHTML = innerHtml(); fit(); } }

    /* ───────── 操作 ───────── */
    function onChange(t) {
      if (t.dataset.pexItem != null) {
        setChoice(CC.choose(D.choice, t.dataset.pexItem, t.checked));
        const det = t.closest('details');
        if (det) det.querySelector('summary').textContent = restHead(Number(det.dataset.v));
      } else if (t.dataset.pexTr != null) {
        setChoice(CC.chooseTr(E.trs, D.choice, E.shown, t.dataset.pexTr, t.checked));
        const tr = E.trs.find((x) => x.id === t.dataset.pexTr);
        const g = E.gen;
        const draw = () => { if (g === E.gen && panel()) panel().querySelectorAll('.cmp-pex-v').forEach((s, i) => { s.querySelector('[data-pex-trs]').innerHTML = trVerseHtml(Number(s.dataset.v), i); }); };
        if (t.checked && tr && !trData.get(tr.id)) loadTr(tr).then(draw); else draw();
      } else return;
      clearNotes();
      paintFoot();
    }
    function clearNotes() {
      E.msg = ''; E.manual = null; E.undo = null;
      const u = panel() && panel().querySelector('[data-pex-undo]');
      if (u) u.textContent = '';
    }
    function reset() {
      const was = D.choice;
      setChoice({});
      clearNotes();
      const top = scroller() ? scroller().scrollTop : 0;
      Promise.all(chosenTrs().map(loadTr)).then(() => {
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
      const missing = chosenTrs().filter((t) => !trData.get(t.id));
      if (missing.length) {
        E.busy = kind; paintFoot();
        await Promise.all(missing.map(loadTr));
        E.busy = '';
        const bad = chosenTrs().filter((t) => !trData.get(t.id));
        if (bad.length) { E.msg = `${bad.map((t) => t.name).join('・')}の本文を読み込めませんでした。もう一度押すか、チェックを外してください。`; paintFoot(); return; }
      }
      const doc = docNow();
      if (!doc) return;
      if (propDirty()) saveProp();
      try {
        if (kind === 'txt') d.download(`${d.fileName()}.txt`, '\uFEFF' + doc.text.replace(/\n/g, '\r\n'), 'text/plain;charset=utf-8');
        else if (kind === 'docx') d.download(`${d.fileName()}.docx`, d.toDocx(doc.paras), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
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
      else if (k === 'undo') { const was = E.undo; if (was) { setChoice(was); clearNotes(); Promise.all(chosenTrs().map(loadTr)).then(paint); } }
      else run(k);
    });
    /* 見ていないものは、開いたときに中身を描く */
    d.host.addEventListener('toggle', (e) => {
      const det = e.target;
      if (!det.matches || !det.matches('.cmp-pex-rest') || !det.open) return;
      const ul = det.querySelector('ul');
      if (!ul.children.length) ul.innerHTML = restOf(Number(det.dataset.v)).map(rowHtml).join('');
    }, true);

    return { btnHtml, panelHtml, fieldHtml, open, close };
  }

  root.CompareExport = { create };
})(typeof window !== 'undefined' ? window : globalThis);
