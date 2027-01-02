/* ================================================================
   使い方ガイド（ガイドモード） #539
   実画面を生かしたまま、横（PC）または下（スマホ）に説明を出すステップ式のガイド。
   - PC（> 900px）：画面右の説明パネル。アプリ本体は左に寄せ、そのまま操作できる。
   - スマホ（≤ 900px）：画面下の説明シート。上の実画面は見えたまま・操作できるまま。
     全画面で塞ぐ形は採らない。閉じれば即消える（退場アニメーションなし）。
   - 1ステップ＝見出し＋短い説明（1〜2行）＋前へ／次へ。進捗はドット。スワイプでも進む。
   - 対象の UI 要素に簡易ハイライト（枠）を出す。要素が見つからない・見えないときは
     枠を出さず、パネルの説明だけにする（静寂）。
   - 進捗は端末に保存（localStorage）し、次に開いたときは続きから。「最初から」も置く。
   - 入口：ガイド付き URL（?guide=1）からの着地では自動で開く。通常の初回訪問では開かない。
     ほかにヘッダーの「使い方」（スマホは ⋯ メニュー）と、Information カードの「使い方」。

   仕組みは面ごとに使い回せる形にしてある：GuideMode.register(面ID, 定義) でステップを登録し、
   GuideMode.open(面ID) で開く。ここで登録しているのはリーダー面（'reader'）で、
   FishGate の作業台の面（'fishgate'、#961）は app/compare/compare-guide.js が登録する。
   ガイド文言は日本語のみ（他言語 UI では開かない。従来の静的「使い方」ページを使う）。

   読書操作には介入しない：本文・ピーク・StudyPanel の中身や挙動には触れず、
   ガイド自身の要素の追加・除去と、<html> へのレイアウト用クラスの付け外しだけを行う。
   ================================================================ */
(function () {
    'use strict';

    const STORAGE_KEY = 'guide_mode_v1';
    const URL_PARAM = 'guide';
    const NARROW_MQ = '(max-width: 900px)';

    const _surfaces = {};
    let _cur = null;          // { id, def, steps, idx, awaitDone }
    let _pendingOpen = null;  // ガイド付き URL で着地し、まだ開いていない面ID
    let _el = null;
    let _ring = null;
    let _tick = null;
    let _mql = null;

    /* ── 保存（面ごとに「今いるステップID」と「最後まで見たか」） ── */
    function _loadAll() {
        try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {}; }
        catch (_) { return {}; }
    }
    function _save(id, data) {
        try {
            const all = _loadAll();
            all[id] = Object.assign({}, all[id] || {}, data);
            localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
        } catch (_) {}
    }

    function _isNarrow() {
        try { return window.matchMedia(NARROW_MQ).matches; } catch (_) { return window.innerWidth <= 900; }
    }

    /* 端末の幅でステップを絞る（mobileOnly は狭い幅でだけ出す） */
    function _visibleSteps(def) {
        const narrow = _isNarrow();
        return def.steps.filter(s => !(s.mobileOnly && !narrow) && !(s.desktopOnly && narrow));
    }

    function _canOpen(id) {
        const def = _surfaces[id];
        if (!def) return false;
        return typeof def.canOpen === 'function' ? !!def.canOpen() : true;
    }

    /* ── DOM ── */
    function _btn(cls, text, onClick, aria) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = cls;
        b.textContent = text;
        if (aria) b.setAttribute('aria-label', aria);
        b.addEventListener('click', onClick);
        return b;
    }

    function _build(def) {
        const el = document.createElement('aside');
        el.id = 'guide-mode';
        el.className = 'guide-mode';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-modal', 'false');
        el.setAttribute('aria-labelledby', 'gm-title');

        const bar = document.createElement('div');
        bar.className = 'gm-bar';
        const label = document.createElement('span');
        label.className = 'gm-label';
        label.textContent = def.label || '使い方ガイド';
        bar.appendChild(label);
        bar.appendChild(_btn('gm-restart', '最初から', () => _go(0)));
        bar.appendChild(_btn('gm-close', '×', () => close(), 'ガイドを閉じる'));

        const body = document.createElement('div');
        body.className = 'gm-body';
        body.setAttribute('aria-live', 'polite');
        const title = document.createElement('h2');
        title.className = 'gm-title';
        title.id = 'gm-title';
        const text = document.createElement('p');
        text.className = 'gm-text';
        const action = document.createElement('div');
        action.className = 'gm-action';
        const notes = document.createElement('div');
        notes.className = 'gm-notes';
        body.append(title, text, action, notes);

        const foot = document.createElement('div');
        foot.className = 'gm-foot';
        const prev = _btn('gm-prev', '前へ', () => _go(_cur.idx - 1));
        const dots = document.createElement('div');
        dots.className = 'gm-dots';
        dots.setAttribute('aria-hidden', 'true');
        const next = _btn('gm-next', '次へ', () => {
            if (_cur.idx >= _cur.steps.length - 1) { _save(_cur.id, { done: true }); close(); return; }
            _go(_cur.idx + 1);
        });
        foot.append(prev, dots, next);

        el.append(bar, body, foot);

        /* スワイプ（横方向）で前後へ。縦スクロールや小さな揺れは無視する */
        let sx = null, sy = null;
        el.addEventListener('touchstart', e => {
            if (e.touches.length !== 1) { sx = null; return; }
            sx = e.touches[0].clientX; sy = e.touches[0].clientY;
        }, { passive: true });
        el.addEventListener('touchend', e => {
            if (sx == null || !_cur) return;
            const t = e.changedTouches[0];
            const dx = t.clientX - sx, dy = t.clientY - sy;
            sx = null;
            if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
            if (dx < 0 && _cur.idx < _cur.steps.length - 1) _go(_cur.idx + 1);
            else if (dx > 0 && _cur.idx > 0) _go(_cur.idx - 1);
        }, { passive: true });

        return el;
    }

    function _render() {
        if (!_cur || !_el) return;
        const step = _cur.steps[_cur.idx];
        const last = _cur.idx === _cur.steps.length - 1;
        _el.querySelector('.gm-title').textContent = step.title;
        const done = !!(step.await && _cur.awaitDone);
        _el.querySelector('.gm-text').textContent = done && step.await.doneText ? step.await.doneText : step.text;
        _el.classList.toggle('gm-awaiting', !!step.await && !done);

        /* 補足の段落（#541）：notes: [{ text, mobileOnly, desktopOnly }]。幅に合うものだけ出す */
        const notesEl = _el.querySelector('.gm-notes');
        notesEl.textContent = '';
        const narrow = _isNarrow();
        (step.notes || []).forEach(n => {
            if ((n.mobileOnly && !narrow) || (n.desktopOnly && narrow)) return;
            const p = document.createElement('p');
            p.className = 'gm-note';
            p.textContent = n.text;
            notesEl.appendChild(p);
        });

        /* 導線のリンク：単一の action と、複数の actions（#541）の両方を受ける */
        const action = _el.querySelector('.gm-action');
        action.textContent = '';
        const links = (step.actions || []).concat(step.action ? [step.action] : []);
        let anyNewTab = false;
        const anchors = links.map(def => {
            const a = document.createElement('a');
            a.className = 'gm-link';
            a.href = def.href;
            a.textContent = def.label;
            /* #539 修正3：新規タブで開く。読んでいる箇所とガイドの進捗を元のタブに残すため。
               押す前に分かるよう、↗ の印と注記の両方を添える */
            if (def.newTab) {
                anyNewTab = true;
                a.target = '_blank';
                a.rel = 'noopener';
                const mark = document.createElement('span');
                mark.className = 'gm-ext';
                mark.setAttribute('aria-hidden', 'true');
                mark.textContent = '↗';
                a.appendChild(mark);
                a.setAttribute('aria-describedby', 'gm-link-note');
            }
            return a;
        });
        if (anchors.length === 1) {
            action.appendChild(anchors[0]);
        } else if (anchors.length > 1) {
            const ul = document.createElement('ul');
            ul.className = 'gm-links';
            anchors.forEach(a => { const li = document.createElement('li'); li.appendChild(a); ul.appendChild(li); });
            action.appendChild(ul);
        }
        if (anyNewTab) {
            const note = document.createElement('span');
            note.className = 'gm-link-note';
            note.id = 'gm-link-note';
            note.textContent = links.length > 1 && links.every(l => l.newTab) ? 'どちらも新しいタブで開きます' : '新しいタブで開きます';
            action.appendChild(note);
        }

        const dots = _el.querySelector('.gm-dots');
        dots.textContent = '';
        _cur.steps.forEach((_, i) => {
            const d = document.createElement('span');
            d.className = 'gm-dot' + (i === _cur.idx ? ' is-current' : '');
            dots.appendChild(d);
        });
        /* 最初のページでは「前へ」「最初から」は何も起きないので押せない形にする（隠すとバーが跳ねるため無効化） */
        _el.querySelector('.gm-prev').disabled = _cur.idx === 0;
        _el.querySelector('.gm-restart').disabled = _cur.idx === 0;
        _el.querySelector('.gm-next').textContent = last ? '閉じる' : '次へ';
        _placeRing();
    }

    function _go(i) {
        if (!_cur) return;
        _cur.idx = Math.max(0, Math.min(_cur.steps.length - 1, i));
        _cur.awaitDone = false;
        _save(_cur.id, { step: _cur.steps[_cur.idx].id, done: false });
        _render();
    }

    /* ── 簡易ハイライト ──
       対象が画面内に見えているときだけ枠を重ねる。枠は pointer-events なしで、操作を妨げない。 */
    function _visibleRect(el) {
        if (!el || !el.getBoundingClientRect) return null;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return null;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none') return null;
        const bottomLimit = _isNarrow() && _el ? _el.getBoundingClientRect().top : window.innerHeight;
        const rightLimit = !_isNarrow() && _el ? _el.getBoundingClientRect().left : window.innerWidth;
        if (r.bottom <= 0 || r.top >= bottomLimit || r.right <= 0 || r.left >= rightLimit) return null;
        return r;
    }

    function _placeRing() {
        if (!_cur) return;
        const step = _cur.steps[_cur.idx];
        let target = null;
        try { target = step.target ? step.target({ narrow: _isNarrow(), visibleRect: _visibleRect }) : null; } catch (_) { target = null; }
        const r = _visibleRect(target);
        if (!r) { if (_ring) _ring.hidden = true; return; }
        if (!_ring) {
            _ring = document.createElement('div');
            _ring.className = 'gm-ring';
            _ring.setAttribute('aria-hidden', 'true');
            document.body.appendChild(_ring);
        }
        /* 画面の端にある要素でも枠が切れないよう、枠の外形を画面内に収める */
        const pad = 4, edge = 2;
        const left = Math.max(edge, r.left - pad), top = Math.max(edge, r.top - pad);
        const right = Math.min(window.innerWidth - edge, r.right + pad), bottom = Math.min(window.innerHeight - edge, r.bottom + pad);
        _ring.hidden = false;
        _ring.style.left = left + 'px';
        _ring.style.top = top + 'px';
        _ring.style.width = Math.max(0, right - left) + 'px';
        _ring.style.height = Math.max(0, bottom - top) + 'px';
    }

    /* 体験待ちのステップ（例：語を押してみる）の完了を見張る。枠の追従も兼ねる */
    function _onTick() {
        if (!_cur) return;
        const step = _cur.steps[_cur.idx];
        if (step.await && !_cur.awaitDone) {
            let ok = false;
            try { ok = !!step.await.check(); } catch (_) {}
            if (ok) { _cur.awaitDone = true; _render(); return; }
        }
        _placeRing();
    }

    /* ── レイアウト（<html> のクラスで、アプリ本体をパネル／シートの分だけ寄せる） ── */
    function _applyLayout() {
        const root = document.documentElement;
        const narrow = _isNarrow();
        root.classList.add('guide-open');
        root.classList.toggle('guide-sheet', narrow);
        root.classList.toggle('guide-side', !narrow);
        /* スマホのシート高（--guide-sheet-h）は CSS で 45dvh 固定（#539 修正2）。ここでは測らない */
    }
    function _clearLayout() {
        document.documentElement.classList.remove('guide-open', 'guide-sheet', 'guide-side');
    }

    function _onViewportChange() {
        if (!_cur) return;
        /* 幅が変わると出すステップ（スマホ専用など）が変わる。今のステップIDを保って組み直す */
        const curId = _cur.steps[_cur.idx].id;
        _cur.steps = _visibleSteps(_cur.def);
        const i = _cur.steps.findIndex(s => s.id === curId);
        _cur.idx = i >= 0 ? i : Math.min(_cur.idx, _cur.steps.length - 1);
        _applyLayout();
        _render();
    }

    function _onKey(e) {
        if (e.key !== 'Escape' || !_cur) return;
        /* ピーク等が開いていれば、そちらを先に閉じさせる（ピークの Escape 処理は document の
           捕捉段階で動くため、こちらは window の捕捉段階で先に判定する） */
        if (document.getElementById('word-peek')) return;
        close();
    }

    /* ── Public ── */
    function open(id, opts) {
        id = id || 'reader';
        opts = opts || {};
        if (!_canOpen(id)) return false;
        if (_cur) close();
        _pendingOpen = null;
        const def = _surfaces[id];
        const steps = _visibleSteps(def);
        if (!steps.length) return false;

        const saved = _loadAll()[id] || {};
        let idx = 0;
        if (!opts.restart && !saved.done && saved.step) {
            let i = steps.findIndex(s => s.id === saved.step);
            /* 廃止したステップID（#541：search／pdf／home）は、それをまとめたステップへ読み替える。
               それでも見つからなければ最初から（idx = 0） */
            if (i < 0) i = steps.findIndex(s => Array.isArray(s.replaces) && s.replaces.indexOf(saved.step) >= 0);
            if (i >= 0) idx = i;
        }
        _cur = { id, def, steps, idx, awaitDone: false };

        /* 軽量ガイド（施策C＋#204）と重ねない：表示中のものがあれば、ここで終える */
        try { if (typeof _fgSuppressForGuide === 'function') _fgSuppressForGuide(); } catch (_) {}

        _el = _build(def);
        document.body.appendChild(_el);
        _applyLayout();
        _save(id, { step: steps[idx].id, done: false });
        _render();

        _tick = setInterval(_onTick, 400);
        window.addEventListener('resize', _placeRing);
        window.addEventListener('scroll', _placeRing, true);
        window.addEventListener('keydown', _onKey, true);
        try {
            _mql = window.matchMedia(NARROW_MQ);
            _mql.addEventListener('change', _onViewportChange);
        } catch (_) { _mql = null; }
        return true;
    }

    function close() {
        _pendingOpen = null;
        if (!_cur && !_el) return;
        if (_tick) { clearInterval(_tick); _tick = null; }
        window.removeEventListener('resize', _placeRing);
        window.removeEventListener('scroll', _placeRing, true);
        window.removeEventListener('keydown', _onKey, true);
        if (_mql) { try { _mql.removeEventListener('change', _onViewportChange); } catch (_) {} _mql = null; }
        if (_el) { _el.remove(); _el = null; }
        if (_ring) { _ring.remove(); _ring = null; }
        _cur = null;
        _clearLayout();
    }

    function register(id, def) {
        _surfaces[id] = def;
    }

    window.GuideMode = {
        register,
        open,
        close,
        canOpen: _canOpen,
        /* 表示中、またはガイド付き URL で着地して開く予定のとき true（軽量ガイドの抑止判定に使う） */
        isOpen() { return !!_cur || !!_pendingOpen; },
    };

    /* ================================================================
       リーダー面のステップ（v1・日本語のみ）
       文言の制約：読むことと検索は無料・登録不要の範囲で書く（サイト全体を無料とは書かない）。
       ================================================================ */
    function _firstVisible(selector) {
        const list = document.querySelectorAll(selector);
        for (const el of list) {
            if (_visibleRect(el)) return el;
        }
        return null;
    }
    function _byId(id) { return document.getElementById(id); }
    /* #724：≤760px は下部ピル（箇所・読み方）が入口。ヘッダーのボタンと FAB は出ない */
    function _pillOn() { return !!(window.matchMedia && window.matchMedia('(max-width: 760px)').matches); }

    register('reader', {
        label: '使い方ガイド',
        canOpen() { return (!window.I18N || I18N.lang === 'ja') && !(window.HebrewMode && HebrewMode.is()); },   /* ヘブライ語の表示は手順の対象外 */
        steps: [
            {
                id: 'read',
                title: '原語で、そのまま読む',
                text: '日本語の本文を読みながら、原語の語の意味がその場で分かります。書と章は、ここから開けます。',
                target: ({ narrow }) => narrow ? _byId(_pillOn() ? 'mobile-pill-loc' : 'mobile-location-btn') : _byId('global-breadcrumb'),
            },
            {
                id: 'tap',
                title: '語をタップするだけ',
                text: '気になる語を押すと、その箇所での意味と働きが出ます。試しに1つ押してみてください。',
                target: () => _firstVisible('#bible-text-area .verse-block .wlv-chip, #bible-text-area .verse-block .ja-seg'),
                await: {
                    check: () => !!document.getElementById('word-peek'),
                    doneText: 'その箇所での意味が出ました。「詳しく見る」から、文の中での働きや語のページへ進めます。',
                },
            },
            {
                id: 'translation',
                title: '読み方を変えられる',
                text: '訳のまま読む、原語の順序で読むなど、読み方を切り替えられます。',
                target: ({ narrow }) => narrow
                    ? _byId(_pillOn() ? 'mobile-pill-mode' : 'mobile-fab-btn')
                    : document.querySelector('#global-breadcrumb button[onclick^="_gbcGoMode"]'),
            },
            {
                /* #541：別の道具（検索ツール・Make PDF）と、端末への置き方（スマホのみ）を
                   リーダーの使い方と同格に並べず、最終ステップ1つにまとめる。枠は付けない */
                id: 'extras',
                replaces: ['search', 'pdf', 'home'],
                title: 'こんなこともできます',
                text: '読むことのほかに、こんな道具もあります。',
                actions: [
                    { label: '検索ツールを開く', href: '/search', newTab: true },
                    { label: '冊子にする', href: '/pdf', newTab: true },
                ],
                notes: [
                    { text: 'ホーム画面に追加すると、アプリのように開けます。ブラウザの共有メニューから「ホーム画面に追加」を選びます。', mobileOnly: true },
                    { text: 'このガイドは「使い方」からいつでも開けます。' },
                ],
            },
        ],
    });

    /* ── ガイド付き URL（?guide=1）：パラメータを外し、本文の描画後に開く ── */
    (function _consumeGuideParam() {
        /* #961：読書画面（index.html）だけ。この部品を使うほかの画面（FishGate の作業台）では何もしない */
        if (!document.getElementById('guide-open-btn')) return;
        let surface = null;
        try {
            const url = new URL(window.location.href);
            if (!url.searchParams.has(URL_PARAM)) return;
            surface = 'reader';
            url.searchParams.delete(URL_PARAM);
            history.replaceState(history.state, '', url.pathname + url.search + url.hash);
        } catch (_) { return; }
        _pendingOpen = surface;
        const start = Date.now();
        const tryOpen = () => {
            if (_pendingOpen !== surface) return;   // その間に閉じられた／別経路で開いた
            const area = document.getElementById('bible-text-area');
            const ready = area && area.querySelector('.verse-block');
            if (!ready && Date.now() - start < 15000) { setTimeout(tryOpen, 200); return; }
            if (!open(surface)) _pendingOpen = null;
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tryOpen);
        else tryOpen();
    })();
})();
