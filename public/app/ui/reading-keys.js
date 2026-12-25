/* ================================================================
   読書モードの本文のキーボード操作と見出し（キュー #833。仕様は docs/development/reading-keyboard.md）

   語の操作は FishGate の「語の面のキーボード操作」（compare-page.js、#707）とそろえ、節の移動を足す。
     Tab      本文に入る（止まり場は列ごとに1つ。前にいた所、無ければ見えている最初の語）
     ← →     前後の語へ（節の端では隣の節へ続く）    Home／End  その節の最初／最後の語へ
     ↑ ↓     節へ（語からは ↑＝今の節、↓＝次の節。節からは前後の節）
     Enter／Space  語・節のタップと同じ処理（その要素の click）
     Esc      吹き出し・色の選択・節のパネルを閉じ、元の語・節へ戻る（キーボードで開いたときだけ）
   描画の部品には触れず、いま止まり場になっている1つだけに属性を付ける。タップとマウスの動きは変えない。
   「語の役割で読む」（図）は対象外。
   ================================================================ */
(function () {
    'use strict';
    const area = document.getElementById('main-reading-area');
    if (!area) return;

    const WORD_SEL = '.ja-seg[onclick], .wlv-chip[onclick]';
    const VERSE_ID = 'reading-key-verse-';
    const shown = (el) => !!el && el.isConnected && el.getClientRects().length > 0;
    const byId = (id) => document.getElementById(id);

    /* ── 節のまとまり（列ごと）と語 ── */
    const colOf = (unit) => (unit.classList.contains('verse-pair-right') ? 'right' : 'left');
    const unitOf = (el) => el.closest('.verse-block');
    const wordsOf = (unit) => [...unit.querySelectorAll(WORD_SEL)].filter(shown);
    const unitsOf = (col) => [...area.querySelectorAll('.verse-block')]
        .filter((u) => colOf(u) === col && !u.closest('.role-reading-view') && (u.onclick || u.querySelector(WORD_SEL)) && shown(u));

    /* ── 止まり場 ── */
    const stops = { left: null, right: null };   /* { el, visited } */

    function unmark(el) {
        ['tabindex', 'role', 'data-reading-key', 'aria-labelledby', 'aria-keyshortcuts'].forEach((a) => el.removeAttribute(a));
        if (el.id.startsWith(VERSE_ID)) el.removeAttribute('id');
    }
    function mark(el, col) {
        const isVerse = el.classList.contains('verse-block');
        el.setAttribute('tabindex', '0');
        el.setAttribute('data-reading-key', isVerse ? 'verse' : 'word');
        if (!isVerse) { el.setAttribute('role', 'button'); return; }
        /* 節は中に語や節番号のボタンを含むので button にせず、節の文をそのまま名前にしたまとまりとする */
        el.setAttribute('role', 'group');
        if (!el.id) el.id = VERSE_ID + col;
        el.setAttribute('aria-labelledby', el.id);
        el.setAttribute('aria-keyshortcuts', 'Enter');
    }
    function setStop(col, el, visited) {
        const old = stops[col];
        if (old && old.el !== el) unmark(old.el);
        stops[col] = el ? { el, visited } : null;
        if (el) mark(el, col);
    }
    function firstVisible(col) {
        const box = area.getBoundingClientRect();
        const top = Math.max(box.top, 0), bottom = Math.min(box.bottom, window.innerHeight);
        const units = unitsOf(col);
        for (const u of units) {
            const r = u.getBoundingClientRect();
            if (r.bottom <= top) continue;
            if (r.top >= bottom) break;
            const w = wordsOf(u).find((x) => { const q = x.getBoundingClientRect(); return q.top >= top && q.bottom <= bottom; });
            if (w) return w;
        }
        for (const u of units) { const w = wordsOf(u)[0]; if (w) return w; }
        return units.find((u) => u.onclick) || null;
    }
    function syncStops() {
        for (const col of ['left', 'right']) {
            const s = stops[col];
            if (s && shown(s.el) && (s.visited || s.el === document.activeElement)) { mark(s.el, col); continue; }
            setStop(col, firstVisible(col), false);
        }
    }

    function moveTo(el) {
        if (!el) return;
        if (byId('word-peek')) _closeWordPeek();
        setStop(colOf(unitOf(el)), el, true);
        el.focus({ preventScroll: true });
        el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }

    function target(el, key) {
        const isVerse = el.classList.contains('verse-block');
        const unit = unitOf(el);
        const units = unitsOf(colOf(unit));
        const i = units.indexOf(unit);
        const words = wordsOf(unit);
        const land = (u) => (u ? (u.onclick ? u : wordsOf(u)[0]) : null);
        /* 語の無い節（訳だけの節など）は飛ばして、隣の語を探す */
        const wordFrom = (from, step) => {
            for (let j = from; j >= 0 && j < units.length; j += step) {
                const ws = wordsOf(units[j]);
                if (ws.length) return step > 0 ? ws[0] : ws[ws.length - 1];
            }
            return null;
        };
        if (key === 'Home') return words[0];
        if (key === 'End') return words[words.length - 1];
        if (key === 'ArrowUp') return !isVerse && unit.onclick ? unit : land(units[i - 1]);
        if (key === 'ArrowDown') return land(units[i + 1]);
        if (key === 'ArrowRight') return isVerse ? wordFrom(i, 1) : (words[words.indexOf(el) + 1] || wordFrom(i + 1, 1));
        if (key === 'ArrowLeft') return (!isVerse && words[words.indexOf(el) - 1]) || wordFrom(i - 1, -1);
        return null;
    }
    const MOVE_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];

    /* ── 開いた面：キーボードで開いたときだけ、中へフォーカスを移し、閉じたら元へ戻す ── */
    const S = { opener: null, surface: null, panel: false };   /* opener＝元の語・節。panel＝節のパネルをキーボードで開いた */
    const isOpen = (id, cls) => { const el = byId(id); return !!el && el.classList.contains(cls); };
    const panelOpen = () => isOpen('mobile-verse-view', 'open') || isOpen('bottom-depth-panel', 'open');
    function surfaceNow() {
        if (byId('word-peek')) return 'peek';
        if (isOpen('hl-color-picker', 'hl-open')) return 'picker';
        return panelOpen() ? 'panel' : null;
    }
    const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), textarea, [tabindex="0"]';
    function focusInto(surface) {
        const root = byId(surface === 'peek' ? 'word-peek' : surface === 'picker' ? 'hl-color-picker'
            : isOpen('mobile-verse-view', 'open') ? 'mobile-verse-view' : 'bottom-depth-panel');
        const first = surface === 'peek' ? root.querySelector('.word-peek-head--sel, .word-peek-more')
            : surface === 'panel' ? [byId('mobile-verse-view-back'), byId('panel-back-btn')].find((b) => root.contains(b) && shown(b)) : null;
        const el = first || [...root.querySelectorAll(FOCUSABLE)].find(shown);
        if (el) el.focus({ preventScroll: true });
        S.surface = surface;
        if (surface === 'panel') S.panel = true;
    }
    function finish() {
        const el = S.opener;
        S.surface = null;
        S.panel = S.panel && panelOpen();
        if (!S.panel) S.opener = null;
        if (shown(el)) moveTo(el);
    }
    /* fromMore＝吹き出しの「詳しく見る」。前から開いていたパネルと、いま進んだパネルを見分ける */
    function syncSurface(fromMore) {
        if (!S.opener) return;
        const now = surfaceNow();
        const lost = !document.activeElement || document.activeElement === document.body || !shown(document.activeElement);
        if (now === S.surface) { if (now && lost) focusInto(now); return; }
        if (!now || (now === 'panel' && (S.surface === 'peek' || S.surface === 'picker') && !fromMore)) { finish(); return; }
        focusInto(now);
    }
    function activate(el) {
        const panelBefore = panelOpen();
        S.opener = el;
        S.surface = null;
        el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
        /* 吹き出しは画面のスクロールで閉じる作りなので、スクロールの知らせが済んでから開く */
        requestAnimationFrame(() => requestAnimationFrame(() => {
            if (!shown(el) || S.opener !== el) return;
            el.click();
            const now = surfaceNow();
            if (now && !(now === 'panel' && panelBefore && !el.classList.contains('verse-block'))) focusInto(now);
        }));
    }

    area.addEventListener('keydown', (e) => {
        const el = e.target;
        if (!el.hasAttribute || !el.hasAttribute('data-reading-key') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault(); e.stopPropagation();
            if (!e.repeat) activate(el);
        } else if (MOVE_KEYS.includes(e.key)) {
            e.preventDefault(); e.stopPropagation();
            moveTo(target(el, e.key));
        }
    });

    /* 節のパネルより手前に開く小さな面。これらが開いている間の Esc は、それぞれの処理に任せる */
    const OVER_PANEL = '#rn-etym-backdrop.open, #rn-ref-backdrop.open, .reading-hint-popover, .lang-dd-panel:not([hidden]), html.guide-sheet, #mobile-verse-action-menu.open';
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Tab') {
            syncStops();
            const peek = S.surface === 'peek' && byId('word-peek');
            if (!peek || !peek.contains(document.activeElement)) return;
            /* 吹き出しは body の末尾にあるので、端まで行ったら中で回す（出るのは Esc か ×） */
            const f = [...peek.querySelectorAll(FOCUSABLE)].filter(shown);
            const edge = e.shiftKey ? f[0] : f[f.length - 1];
            if (document.activeElement === edge) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
            return;
        }
        if (e.key !== 'Escape' || e.isComposing || !S.opener) return;
        if (e.target.closest && e.target.closest('input, textarea, select')) return;
        const now = surfaceNow();
        if (!now || (now === 'panel' && (!S.panel || document.querySelector(OVER_PANEL)))) return;
        if (now === 'peek') _closeWordPeek();
        else if (now === 'picker') _hlPickerDismiss();
        else if (isOpen('mobile-verse-view', 'open')) closeMobileVerseView();
        else closeStudyPanel();
        finish();
    }, true);

    document.addEventListener('click', (e) => {
        if (!S.opener) return;
        const fromMore = !!(e.target.closest && e.target.closest('.word-peek-more'));
        setTimeout(() => syncSurface(fromMore), 0);
    }, true);

    /* マウス・指の操作に替わったら、面の出入りには関わらない。止まり場の語を押しても、フォーカスは当てない（従来どおり） */
    document.addEventListener('pointerdown', () => { S.opener = null; S.surface = null; S.panel = false; }, true);
    area.addEventListener('mousedown', () => {
        for (const s of Object.values(stops)) if (s) unmark(s.el);
        setTimeout(syncStops, 0);
    }, true);

    /* ── 章の見出し（見えない h2）。続きの章へ見出しで移れるようにする ── */
    function syncChapterHeadings() {
        area.querySelectorAll('.chapter-block, .compare-chapter-block').forEach((block) => {
            if (block.querySelector(':scope > .chapter-h')) return;
            const book = [...(SB_BOOKS.nt || []), ...(SB_BOOKS.ot || [])].find((b) => b.key === block.dataset.book);
            if (!book || !block.dataset.chapter) return;
            const h = document.createElement('h2');
            h.className = 'app-vh chapter-h';
            h.textContent = _chapterLabel(book, block.dataset.chapter);
            block.prepend(h);
        });
    }

    let raf = 0;
    const sync = () => { raf = 0; syncChapterHeadings(); syncStops(); };
    new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(sync); }).observe(area, { childList: true, subtree: true });
    sync();
})();
