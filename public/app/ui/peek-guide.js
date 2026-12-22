/* ================================================================
   入口導線 v2 施策A: ピーク層
   本文の語タップで、その場に軽いカードを出す（画面は遷移しない）。
   原形・この箇所での意味・語義（最大3件）・出現回数だけを見せ、
   「詳しく見る」で従来の第3層遷移を実行する。出現回数は lexicon-lite の
   count（非同期ロード。届くまでは行を出さず、届いたら差し込む）。
   ================================================================ */
let _peekEl = null;
let _peekOpenedOnce = false;
let _peekOpenFor = null;
let _peekChipEl = null;
let _peekProceed = null;
let _peekLemmaId = null;

/* #80 音訳: 表示専用の小さな span（ギリシャ語 → ラテン文字、決定的変換。Translit は assets/js/translit.js）。
   空なら null（静寂）。UI 言語に依存しない。 */
function _translitEl(text) {
    const t = (window.Translit && text) ? Translit.of(text) : '';
    if (!t) return null;
    const s = document.createElement('span');
    s.className = 'translit';
    s.textContent = t;
    return s;
}

function _ntCountText(c) {
    const t = _T('panel.appearsInNt', null);
    return t ? t.replace('{n}', c) : '新約で ' + c + ' 回出てくる語';
}

function _peekCount(lemmaId) {
    try {
        const lite = (typeof _lexiconData !== 'undefined' && _lexiconData) || _peekLiteData;
        const e = (lite && lemmaId) ? lite[lemmaId] : null;
        return (e && typeof e.count === 'number') ? e.count : null;
    } catch (_) { return null; }
}


function _peekOnDocPointerDown(e) {
    if (!_peekEl || !e.target || !e.target.closest) return;
    if (e.target.closest('#word-peek')) return;
    const chipHit = e.target.closest('.wlv-chip, .ja-seg');
    /* 本文の chip は、そのクリック処理（切替・トグル）に委ねる。
       パネル等の chip は対象外なので、カードを閉じる側に倒れる。 */
    if (chipHit && !chipHit.closest('#study-panel, #mobile-inspector-area, #mobile-verse-view, #word-list-view')) return;
    _closeWordPeek();
}
function _peekOnKeyDown(e) { if (e.key === 'Escape') _closeWordPeek(); }
function _peekOnScrollOrResize() { _closeWordPeek(); }

let _peekSegEl = null;
let _peekSegSelectedTi = null;
function _closeWordPeek() {
    if (_peekEl) { _fgExtOnPeekClosed(); _peekEl.remove(); _peekEl = null; }
    _peekOpenFor = null;
    _peekChipEl = null;
    _peekSegEl = null;
    _peekSegSelectedTi = null;
    _peekProceed = null;
    _peekLemmaId = null;
    document.removeEventListener('pointerdown', _peekOnDocPointerDown, true);
    document.removeEventListener('keydown', _peekOnKeyDown, true);
    window.removeEventListener('scroll', _peekOnScrollOrResize, true);
    window.removeEventListener('resize', _peekOnScrollOrResize);
}

function _openWordPeek(chipEl, chip, tokenId, proceed) {
    _peekOpenedOnce = true;
    _closeWordPeek();
    /* 相互排他：peek を開くときはハイライト色ピッカーを閉じる（#84）。 */
    if (typeof _hlPickerClose === 'function') _hlPickerClose();
    let data = {};
    try { data = (AppState && AppState.inspect && AppState.inspect.data) || {}; } catch (_) {}

    const el = document.createElement('div');
    el.className = 'word-peek';
    el.id = 'word-peek';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', _T('peek.dialogLabel', '語の概要'));

    const closeBtn = document.createElement('button');
    closeBtn.className = 'word-peek-close';
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', _T('panel.closeView', '閉じる'));
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => _closeWordPeek());
    el.appendChild(closeBtn);

    /* 階層：主役（この箇所での意味）を先に、名札（形＋原形）をその下に */
    const meaningText = data.jaWordDisplay || data.jaWord || '';
    if (meaningText) {
        const m = document.createElement('div');
        m.className = 'word-peek-meaning';
        m.textContent = meaningText;
        el.appendChild(m);
    }

    const head = document.createElement('div');
    head.className = 'word-peek-head';
    const g = document.createElement('span');
    g.className = 'word-peek-greek';
    g.textContent = chip.greek || '';
    head.appendChild(g);
    { const tr = _translitEl(chip.greek); if (tr) head.appendChild(tr); }
    const lem = document.createElement('span');
    lem.className = 'word-peek-lemma';
    lem.textContent = _T('panel.lemmaPrefix', '原形：') + (chip.lemma || '');
    head.appendChild(lem);
    el.appendChild(head);

    if (window.I18N && I18N.lang !== 'ja') {
        /* 非日本語UI: 語義行は日本語の語義ではなく UI 言語の辞書グロス。
           lite 未到着なら空で作り、_peekEnsureLite が到着後に差し込む。 */
        const gl = document.createElement('div');
        gl.className = 'word-peek-glosses';
        const en = _uiSenseText(chip.lemmaId);
        if (en) gl.textContent = en; else { gl.hidden = true; _peekEnsureLite(); }
        _ensureUiSenses();
        el.appendChild(gl);
    } else {
        let glossArr = null;
        try { glossArr = chip.lemmaId ? window.App?.readingLexicon?.lookup(chip.lemmaId)?.glosses : null; } catch (_) {}
        if (Array.isArray(glossArr) && glossArr.length) {
            const gl = document.createElement('div');
            gl.className = 'word-peek-glosses';
            gl.textContent = glossArr.slice(0, 3).join('・');
            el.appendChild(gl);
        }
    }

    const countLine = document.createElement('div');
    countLine.className = 'word-peek-count';
    countLine.hidden = true;
    el.appendChild(countLine);

    const actions = document.createElement('div');
    actions.className = 'word-peek-actions';

    const more = document.createElement('button');
    more.className = 'word-peek-more';
    more.type = 'button';
    more.textContent = _T('panel.seeDetails', '詳しく見る');
    const chev = document.createElement('span');
    chev.setAttribute('aria-hidden', 'true');
    chev.textContent = '›';
    more.appendChild(chev);
    more.addEventListener('click', () => {
        const p = _peekProceed;
        _fgExtOnPeekMore();
        _closeWordPeek();
        if (p) p();
        _fgExtAfterProceed();
    });
    actions.appendChild(more);

    /* ピーク→ハイライト接続：この語を対象に既存の色ピッカーを開く。
       ピッカー側の「範囲指定」から複数選択へも、そのまま入れる。 */
    const hlBtn = document.createElement('button');
    hlBtn.className = 'word-peek-hl';
    hlBtn.type = 'button';
    hlBtn.textContent = _T('ui.highlight', 'ハイライト');
    /* 既にハイライト済みの語では、ドットをその色で出す */
    try {
        const r0 = (typeof _hlRefFromEl === 'function') ? _hlRefFromEl(chipEl) : null;
        const ex0 = r0 && (typeof _hlFindExisting === 'function')
            ? _hlFindExisting(r0.book, r0.chapter, r0.verse, r0.tokenStart, r0.tokenStart) : null;
        if (ex0 && HL_COLOR_HEX[ex0.color]) hlBtn.style.setProperty('--peek-hl-dot', HL_COLOR_HEX[ex0.color]);
    } catch (_) {}
    hlBtn.addEventListener('click', () => {
        const chipNow = _peekChipEl;
        _closeWordPeek();
        if (!chipNow || typeof _hlRefFromEl !== 'function' || typeof _hlOpenPicker !== 'function') return;
        const r = _hlRefFromEl(chipNow);
        if (!r) return;
        const existing = (typeof _hlFindExisting === 'function')
            ? _hlFindExisting(r.book, r.chapter, r.verse, r.tokenStart, r.tokenStart) : null;
        const entry = Object.assign({}, existing || {
            book: r.book, chapter: r.chapter, verse: r.verse,
            tokenStart: r.tokenStart, tokenEnd: r.tokenStart,
            color: 'yellow', createdAt: Date.now()
        }, { _isExisting: !!existing });
        _hlOpenPicker(entry, chipNow);
    });
    actions.appendChild(hlBtn);
    el.appendChild(actions);

    document.body.appendChild(el);
    _peekEl = el;
    _peekOpenFor = tokenId;
    _peekChipEl = chipEl;
    _peekProceed = proceed;
    _peekLemmaId = chip.lemmaId || null;
    _fgExtOnPeekOpened(more);

    /* 回数：辞書データが既にあれば即表示、無ければロードして差し込む */
    const c0 = _peekCount(_peekLemmaId);
    if (c0 != null) {
        countLine.textContent = _ntCountText(c0);
        countLine.hidden = false;
    } else {
        _peekEnsureLite();
    }

    /* 位置（PC：語の近くに浮かせる。モバイルは CSS が画面下部に固定する） */
    if (window.innerWidth > 900 && chipEl && chipEl.getBoundingClientRect) {
        const r = chipEl.getBoundingClientRect();
        const w = el.offsetWidth, h = el.offsetHeight;
        let left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), Math.max(8, window.innerWidth - w - 8));
        let top = r.bottom + 8;
        if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 8);
        el.style.left = left + 'px';
        el.style.top = top + 'px';
    }

    document.addEventListener('pointerdown', _peekOnDocPointerDown, true);
    document.addEventListener('keydown', _peekOnKeyDown, true);
    window.addEventListener('scroll', _peekOnScrollOrResize, true);
    window.addEventListener('resize', _peekOnScrollOrResize);
}

/* ══════════════════════════════════════════
   口語訳アラインメント（パイロット）— セグメントのタップ／ピーク／詳細遷移
   本文チップのピーク（_openWordPeek）と同じ作法で、口語訳の区間からも
   軽いカードを挟む。詳細遷移は _wlvChipClick の proceed と同じ入口
   （openInspectorDetail / openMobileVerseView）を使い、チップ化は
   _wordToFlowChip で共通化する。
   ══════════════════════════════════════════ */
function _jaSegKey(segEl) {
    return 'seg:' + segEl.dataset.jaBook + ':' + segEl.dataset.jaCh + ':' + segEl.dataset.jaV + ':' + (segEl.dataset.jaTokens || '');
}
function _jaSegTokenIdxList(segEl) {
    return (segEl.dataset.jaTokens || '').split(',').map(Number).filter(n => Number.isFinite(n) && n >= 1);
}

function _jaSegClick(segEl, ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    if (!segEl || !segEl.dataset) return;
    const tis = _jaSegTokenIdxList(segEl);
    if (!tis.length) return;
    if (typeof _hlState !== 'undefined' && _hlState.multiSelectActive) {
        _jaSegMultiSelectTap(segEl, tis);
        return;
    }
    /* 既存ツアー実行中はチップと同じくピークを挟まず、詳細へ直接進む */
    const _tourActive = !!(window.App && window.App.onboarding
        && typeof window.App.onboarding.isActive === 'function'
        && window.App.onboarding.isActive());
    if (_tourActive) { _jaSegProceed(segEl, tis[0]); return; }
    if (_peekOpenFor === _jaSegKey(segEl)) { _closeWordPeek(); return; }
    _openSegPeek(segEl, tis);
}

/* 複数選択モード中のセグメントタップ：区間の全トークンをまとめて選択へ出し入れする */
function _jaSegMultiSelectTap(segEl, tis) {
    const book = segEl.dataset.jaBook, chapter = Number(segEl.dataset.jaCh), verse = Number(segEl.dataset.jaV);
    tis.forEach(tokenStart => {
        const key = [String(book), chapter, verse, tokenStart].join(':');
        const idx = _hlState.multiSelectEntries.findIndex(item => [String(item.book), Number(item.chapter), Number(item.verse), Number(item.tokenStart)].join(':') === key);
        if (idx >= 0) { _hlState.multiSelectEntries.splice(idx, 1); }
        else {
            const existing = _hlFindExisting(book, chapter, verse, tokenStart, tokenStart);
            _hlState.multiSelectEntries.push(Object.assign({}, existing || { book: String(book), chapter, verse, tokenStart, tokenEnd: tokenStart, color: 'yellow', createdAt: Date.now() }, { _isExisting: !!existing }));
        }
    });
    const anySelected = tis.some(t => _hlState.multiSelectEntries.some(item => String(item.book) === String(book) && Number(item.chapter) === chapter && Number(item.verse) === verse && Number(item.tokenStart) === t));
    segEl.classList.toggle('hl-multi-selected', anySelected);
    _hlShowSelectionBar('multi', _hlState.multiSelectEntries.length);
}

/* トークン集合 → ハイライトエントリ。連続範囲は1エントリ、飛び飛びは語ごとの
   エントリにする（既存の範囲保存モデルにそのまま乗せるためのパイロット方針）。 */
function _hlEntriesForTokens(book, chapter, verse, tis) {
    const sorted = [...new Set((tis || []).map(Number))].filter(n => Number.isFinite(n) && n >= 1).sort((a, b) => a - b);
    if (!sorted.length) return [];
    const mk = (st, en) => {
        const ex = (typeof _hlFindExisting === 'function') ? _hlFindExisting(book, chapter, verse, st, en) : null;
        return Object.assign({}, ex || { book: String(book), chapter, verse, tokenStart: st, tokenEnd: en, color: 'yellow', createdAt: Date.now() }, { _isExisting: !!ex });
    };
    const contiguous = sorted.every((n, i) => i === 0 || n === sorted[i - 1] + 1);
    if (contiguous) return [mk(sorted[0], sorted[sorted.length - 1])];
    return sorted.map(n => mk(n, n));
}

/* 複数トークンのセグメント peek で対象の語を切り替える。
   「詳しく見る」（_peekProceed の差し替え）・「ハイライト」の対象・
   出現回数は、すべて選択中の語に追従する。 */
function _peekSegSelect(ti) {
    if (!_peekEl || !_peekSegEl) return;
    _peekSegSelectedTi = ti;
    /* 「詳しく見る」の遷移先も選択に追従させる。ti をクロージャに閉じ込める
       （_closeWordPeek が状態を破棄してから proceed が呼ばれるため、
       実行時に _peekSegSelectedTi を読む形では先頭の語に戻ってしまう）。 */
    const segForProceed = _peekSegEl;
    _peekProceed = () => _jaSegProceed(segForProceed, ti);
    _peekEl.querySelectorAll('.word-peek-head--sel').forEach(row => {
        const on = Number(row.dataset.ti) === Number(ti);
        row.classList.toggle('is-selected', on);
        row.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const segEl = _peekSegEl;
    const book = segEl.dataset.jaBook, ch = Number(segEl.dataset.jaCh), v = Number(segEl.dataset.jaV);
    const w = _jaSegToken(book, ch, v, ti);
    _peekLemmaId = w ? (w.lemmaId || null) : null;
    const line = _peekEl.querySelector('.word-peek-count');
    if (line) {
        const c = _peekCount(_peekLemmaId);
        if (c != null) { line.textContent = _ntCountText(c); line.hidden = false; }
        else { line.hidden = true; if (_peekLemmaId) _peekEnsureLite(); }
    }
    const hlBtn = _peekEl.querySelector('.word-peek-hl');
    if (hlBtn) {
        try {
            const ex = (typeof _hlFindExisting === 'function') ? _hlFindExisting(book, ch, v, ti, ti) : null;
            if (ex && HL_COLOR_HEX[ex.color]) hlBtn.style.setProperty('--peek-hl-dot', HL_COLOR_HEX[ex.color]);
            else hlBtn.style.removeProperty('--peek-hl-dot');
        } catch (_) {}
    }
}

function _openSegPeek(segEl, tis) {
    _peekOpenedOnce = true;
    _closeWordPeek();
    /* 相互排他：peek を開くときはハイライト色ピッカーを閉じる（#84）。 */
    if (typeof _hlPickerClose === 'function') _hlPickerClose();
    const book = segEl.dataset.jaBook, ch = Number(segEl.dataset.jaCh), v = Number(segEl.dataset.jaV);
    const toks = tis.map(ti => _jaSegToken(book, ch, v, ti)).filter(Boolean);
    if (!toks.length) return;

    const el = document.createElement('div');
    el.className = 'word-peek';
    el.id = 'word-peek';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', _T('peek.dialogLabel', '語の概要'));

    const closeBtn = document.createElement('button');
    closeBtn.className = 'word-peek-close';
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', _T('panel.closeView', '閉じる'));
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => _closeWordPeek());
    el.appendChild(closeBtn);

    let lemmaIdForCount = null;
    if (toks.length === 1) {
        /* 単一トークンの区間：チップのピークと同じ階層（意味→名札→語義→回数） */
        const w = toks[0];
        const words = _jaSegVerseWords(book, ch, v);
        const idx = words.indexOf(w);
        let meaning = '';
        try {
            const resolved = window.App?.readingEngine?.resolve(w, _buildReadingContext(words, idx));
            meaning = (resolved && resolved.japanese) || w.japanese || '';
            if (meaning && window.App?.PresentationPolicy) {
                meaning = window.App.PresentationPolicy.formatDisplay(meaning, resolved && resolved.source, words, idx);
            }
        } catch (_) { meaning = w.japanese || ''; }
        /* Phase 1b Step 3: 英語UIでは WEB グロスを「この箇所での意味」にする。 */
        const _enSegMeaning = _glossSidecarFor(w);
        if (_enSegMeaning) meaning = _enSegMeaning;
        else { const _nsG = _uiFallbackMeaning(w); if (_nsG) meaning = _nsG; }   /* #155/#191: 辞書グロス → 出典なし語はギリシャ語形 */
        if (meaning) {
            const m = document.createElement('div');
            m.className = 'word-peek-meaning';
            m.textContent = meaning;
            el.appendChild(m);
        }
        const head = document.createElement('div');
        head.className = 'word-peek-head';
        const g = document.createElement('span');
        g.className = 'word-peek-greek';
        g.textContent = w.text || '';
        head.appendChild(g);
        { const tr = _translitEl(w.text); if (tr) head.appendChild(tr); }
        const lem = document.createElement('span');
        lem.className = 'word-peek-lemma';
        lem.textContent = _T('panel.lemmaPrefix', '原形：') + (w.lemma || '');
        head.appendChild(lem);
        el.appendChild(head);

        if (window.I18N && I18N.lang !== 'ja') {
            /* 非日本語UI: 辞書グロス（ES・SV は senses のみ、EN は bible_data の gloss にも落とす） */
            const gl = document.createElement('div');
            gl.className = 'word-peek-glosses';
            const en = _uiSenseText(w.lemmaId) || ((I18N.lang === 'en' && typeof w.gloss === 'string' && w.gloss) ? w.gloss : null);
            if (en) gl.textContent = en; else { gl.hidden = true; _peekEnsureLite(); }
            _ensureUiSenses();
            el.appendChild(gl);
        } else {
            let glossArr = null;
            try { glossArr = w.lemmaId ? window.App?.readingLexicon?.lookup(w.lemmaId)?.glosses : null; } catch (_) {}
            if (Array.isArray(glossArr) && glossArr.length) {
                const gl = document.createElement('div');
                gl.className = 'word-peek-glosses';
                gl.textContent = glossArr.slice(0, 3).join('・');
                el.appendChild(gl);
            }
        }
        lemmaIdForCount = w.lemmaId || null;
    } else {
        /* 複数トークンの区間：見出しは区間の訳文そのもの（この箇所での意味）、
           名札として内訳の各語を並べる。各行はタップで対象の語として選べ、
           「詳しく見る」・「ハイライト」・出現回数は選択中の語に連動する
           （既定の選択は区間の最初の語）。出現回数は合算ではなく選択中の
           語のものを出す。 */
        const m = document.createElement('div');
        m.className = 'word-peek-meaning';
        m.textContent = segEl.textContent || '';
        el.appendChild(m);
        toks.forEach((w, wi) => {
            const head = document.createElement('div');
            head.className = 'word-peek-head word-peek-head--sel';
            const ti = Number(w.tokenIndex);
            head.dataset.ti = ti;
            head.setAttribute('role', 'button');
            head.setAttribute('tabindex', '0');
            head.setAttribute('aria-pressed', wi === 0 ? 'true' : 'false');
            if (wi === 0) head.classList.add('is-selected');
            head.addEventListener('click', () => _peekSegSelect(ti));
            head.addEventListener('keydown', e => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _peekSegSelect(ti); }
            });
            const g = document.createElement('span');
            g.className = 'word-peek-greek';
            g.textContent = w.text || '';
            head.appendChild(g);
            { const tr = _translitEl(w.text); if (tr) head.appendChild(tr); }
            const lem = document.createElement('span');
            lem.className = 'word-peek-lemma';
            /* #155: 出典なし語（非日本語UI）は日本語を出さない。同じ行に原文のギリシャ語形が
               すでにあるため、括弧タグでは繰り返さず空にする（ES は従来から空）。 */
            /* #191: EN は サイドカー → 辞書グロス（日本語へ落とさない）。ES は従来どおり空。 */
            const _wTag = _glossSidecarFor(w) || ((window.I18N && I18N.lang === 'es') ? '' : (_uiLexGlossMeaning(w) || (_noSourceGreekMeaning(w) ? '' : w.japanese)));
            const _tagSuffix = _wTag
                ? ((window.I18N && I18N.lang !== 'ja') ? ' (' + _wTag + ')' : '（' + _wTag + '）')
                : '';
            lem.textContent = _T('panel.lemmaPrefix', '原形：') + (w.lemma || '') + _tagSuffix;
            head.appendChild(lem);
            el.appendChild(head);
        });
        lemmaIdForCount = toks[0].lemmaId || null;
    }

    const countLine = document.createElement('div');
    countLine.className = 'word-peek-count';
    countLine.hidden = true;
    el.appendChild(countLine);

    const actions = document.createElement('div');
    actions.className = 'word-peek-actions';

    const more = document.createElement('button');
    more.className = 'word-peek-more';
    more.type = 'button';
    more.textContent = _T('panel.seeDetails', '詳しく見る');
    const chev = document.createElement('span');
    chev.setAttribute('aria-hidden', 'true');
    chev.textContent = '›';
    more.appendChild(chev);
    more.addEventListener('click', () => {
        const p = _peekProceed;
        _fgExtOnPeekMore();
        _closeWordPeek();
        if (p) p();
        _fgExtAfterProceed();
    });
    actions.appendChild(more);

    const hlBtn = document.createElement('button');
    hlBtn.className = 'word-peek-hl';
    hlBtn.type = 'button';
    hlBtn.textContent = _T('ui.highlight', 'ハイライト');
    /* ハイライトの対象は選択中の語（単一トークン）。「詳しく見る」と対象を
       揃える。句全体への適用はピッカーの「範囲指定」からの複数選択が担う。
       既に対象の語（またはそれを含む範囲）がハイライト済みなら、ドットを
       その色で出す（_hlFindExisting の作法は単一語ピークと同じ）。 */
    const _hlTargetTi = () => (tis.length > 1 && _peekSegSelectedTi != null) ? _peekSegSelectedTi : tis[0];
    try {
        const ex0 = (typeof _hlFindExisting === 'function') ? _hlFindExisting(book, ch, v, _hlTargetTi(), _hlTargetTi()) : null;
        if (ex0 && HL_COLOR_HEX[ex0.color]) {
            hlBtn.style.setProperty('--peek-hl-dot', HL_COLOR_HEX[ex0.color]);
        }
    } catch (_) {}
    hlBtn.addEventListener('click', () => {
        const segNow = _peekSegEl;
        const tiNow = _hlTargetTi();
        _closeWordPeek();
        if (!segNow || typeof _hlOpenPicker !== 'function') return;
        const b2 = segNow.dataset.jaBook, c2 = Number(segNow.dataset.jaCh), v2 = Number(segNow.dataset.jaV);
        const existing = (typeof _hlFindExisting === 'function') ? _hlFindExisting(b2, c2, v2, tiNow, tiNow) : null;
        const entry = Object.assign({}, existing || {
            book: b2, chapter: c2, verse: v2,
            tokenStart: tiNow, tokenEnd: tiNow,
            color: 'yellow', createdAt: Date.now()
        }, { _isExisting: !!existing });
        _hlOpenPicker(entry, segNow);
    });
    actions.appendChild(hlBtn);
    el.appendChild(actions);

    document.body.appendChild(el);
    _peekEl = el;
    _peekOpenFor = _jaSegKey(segEl);
    _peekChipEl = null;
    _peekSegEl = segEl;
    _peekSegSelectedTi = tis.length > 1 ? tis[0] : null;
    _peekProceed = () => _jaSegProceed(segEl, tis[0]);
    _peekLemmaId = lemmaIdForCount;
    _fgExtOnPeekOpened(more);

    const c0 = _peekCount(_peekLemmaId);
    if (c0 != null) {
        countLine.textContent = _ntCountText(c0);
        countLine.hidden = false;
    } else if (_peekLemmaId) {
        _peekEnsureLite();
    }

    if (window.innerWidth > 900 && segEl && segEl.getBoundingClientRect) {
        const r = segEl.getBoundingClientRect();
        const pw = el.offsetWidth, ph = el.offsetHeight;
        let left = Math.min(Math.max(8, r.left + r.width / 2 - pw / 2), Math.max(8, window.innerWidth - pw - 8));
        let top = r.bottom + 8;
        if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 8);
        el.style.left = left + 'px';
        el.style.top = top + 'px';
    }

    document.addEventListener('pointerdown', _peekOnDocPointerDown, true);
    document.addEventListener('keydown', _peekOnKeyDown, true);
    window.addEventListener('scroll', _peekOnScrollOrResize, true);
    window.addEventListener('resize', _peekOnScrollOrResize);
}

/* セグメントから StudyPanel 詳細へ。_wlvChipClick の proceed と同じ状態遷移を、
   対象トークン（単一トークンの区間ではその語、複数トークンの区間では
   ピークで選択中の語）に対して行う。 */
function _jaSegProceed(segEl, ti) {
    const book = segEl.dataset.jaBook, ch = Number(segEl.dataset.jaCh);
    const words = _jaSegVerseWords(book, ch, Number(segEl.dataset.jaV));
    const idx = words.findIndex(w => Number(w.tokenIndex) === Number(ti));
    if (idx < 0) return;
    _proceedToTokenDetail(book, ch, words, idx, segEl);
}

/* #469: 「文の中での関係」の図で語をタップしたとき、その語を選択した状態にする。
   章の生トークン索引（_jaSegTokenIndex）から ref の一致するトークンを探し、
   本文の語から「詳しく見る」へ進んだときと同じ状態遷移（_proceedToTokenDetail）を行う。
   見つからない場合（章が未読込など）は何もしない（静寂）。 */
function _selectTokenByRef(ref) {
    const parsed = (typeof _flowTreeParseRef === 'function') ? _flowTreeParseRef(ref) : null;
    if (!parsed) return false;
    const e = _jaSegTokenIndex.get(parsed.book + ':' + parsed.chapter);
    if (!e) return false;
    for (const words of e.wordsByVerse.values()) {
        const idx = words.findIndex(w => w && w.ref === ref);
        if (idx >= 0) { _proceedToTokenDetail(parsed.book, parsed.chapter, words, idx, null); return true; }
    }
    return false;
}

/* 節のトークン配列と位置から、語の詳細（第3層）へ進む共通の状態遷移。
   sourceEl はオンボーディングへ渡すタップ元（無ければ渡さない）。 */
function _proceedToTokenDetail(book, ch, words, idx, sourceEl) {
    const w = words[idx];
    let analysis = null;
    try { analysis = getAnalysis({ tokens: words }); } catch (_) { analysis = null; }
    const chip = _wordToFlowChip(w, idx, book, ch, analysis ? analysis[idx] : undefined, words);
    if (!chip) return;

    const _reCtx = _buildReadingContext(words, idx);
    const _reResolved = window.App?.readingEngine?.resolve(w, _reCtx);
    const _resolvedJa = _reResolved?.japanese;
    const _resolvedJaDisplay = (_resolvedJa && window.App?.PresentationPolicy)
        ? window.App.PresentationPolicy.formatDisplay(_resolvedJa, _reResolved.source, words, idx)
        : _resolvedJa;
    /* Phase 1b Step 3: 英語UIでは「この箇所での意味」を WEB グロスにする
       （ピーク／ドロワー／パネルは inspect.data の jaWord 系を読む）。 */
    const _enGlossInspect = _glossSidecarFor(w);
    /* #155/#191: 非日本語UIは 辞書グロス → 出典なし語はギリシャ語形（#103 と同じ規則）。サイドカーあり・日本語UIは null。 */
    const _nsGreek = _uiFallbackMeaning(w);

    AppState.inspect.data = {
        greek:    chip.greek,
        strong:   chip.strong,
        jpMorph:  chip.morphText,
        rawMorph: chip.rawMorph,
        lemma:    chip.lemma,
        jaWord:   _enGlossInspect || _nsGreek || _resolvedJa || chip.jaWord,
        jaWordDisplay: _enGlossInspect || _nsGreek || _resolvedJaDisplay || _resolvedJa || chip.jaWord,
        desc:     chip.strong ? _abbottDesc(chip.strong.slice(1)) : '',
        ref:      chip.ref,
        bookKey:  chip.bookKey || '',
        ch:       chip.ch != null ? chip.ch : null,
        verse:    chip.verse != null ? chip.verse : null,
        language: chip.language || 'grc',
        corpusId: chip.corpusId || '',
        lemmaId:  chip.lemmaId != null ? chip.lemmaId : null,
        referentEvidence: createReferentEvidence(w),
        subjrefEvidence: createSubjrefEvidence(w),
    };
    _wlvActiveTokenId = chip.tokenId;
    _wlvActiveScopeWords = words;

    if (window.App.storage && chip.strong) {
        window.App.storage.addRecentWord({
            lemma: chip.lemma,
            strong: chip.strong,
            bookKey: chip.bookKey || '',
            chapter: chip.ch != null ? Number(chip.ch) : null,
            verse: chip.verse != null ? Number(chip.verse) : null,
        });
    }

    if (_isActualMobile()) {
        const _keep = {
            jaWordDisplay: AppState.inspect.data.jaWordDisplay,
            jaWord: AppState.inspect.data.jaWord,
            strong: AppState.inspect.data.strong,
            lemmaId: AppState.inspect.data.lemmaId,
            referentEvidence: AppState.inspect.data.referentEvidence,
            subjrefEvidence: AppState.inspect.data.subjrefEvidence,
        };
        AppState.toBrowsing(chip.verse ?? null, words, null, chip.ch != null ? Number(chip.ch) : null);
        AppState.inspect.data = _keep;
        notifyAppStateChange();
        openMobileVerseView(chip.verse ?? null, words, null, chip.ch != null ? Number(chip.ch) : null);
        openInspectorDetail(chip.greek, chip.rawMorph, chip.ref, chip.lemma);
        if (sourceEl) window.App.onboarding?.onWordClicked(sourceEl);
        _syncOnboardingActiveFlag();
        return;
    }
    AppState.selectedVerse = { vNum: chip.verse ?? null, elWords: words, ch: chip.ch != null ? Number(chip.ch) : null };
    AppState.studyOrigin = { surface: _transA, entryPoint: 'wlv' };
    _setStudyTarget(chip.ref, chip.verseId);
    openInspectorDetail(chip.greek, chip.rawMorph, chip.ref, chip.lemma);
    if (sourceEl) window.App.onboarding?.onWordClicked(sourceEl);
    _syncOnboardingActiveFlag();
}

/* ================================================================
   入口導線 v2 施策C: 初回ガイド（軽量版）
   初めての「素の着地」でのみ、本文の最初の語チップをそっと光らせて
   一言だけ添える。その語が押されればピークが開く（＝体験で覚える）。
   それ以外の操作でも静かに終わり、二度と出ない（一度きり）。
   - 共有リンク着地（節・モード指定つき URL）では出さない
   - 既存ツアー実行中は重ねない
   - 口語訳など本文に語チップが無い画面では出さない（資格は保持され、
     同じ訪問で語順などに切り替われば、その時点で出す）
   ================================================================ */
const _FG_GUIDE_KEY = 'fg_guide_seen';
let _fgGuideChip = null;
let _fgGuideHint = null;
let _fgGuideTimer = null;

function _fgGuideSeen() {
    try { return !!localStorage.getItem(_FG_GUIDE_KEY); } catch (_) { return true; }
}
function _fgGuideMarkSeen() {
    try { localStorage.setItem(_FG_GUIDE_KEY, '1'); } catch (_) {}
}

function _fgGuideEnd() {
    if (_fgGuideChip) { _fgGuideChip.classList.remove('fg-guide-pulse'); _fgGuideChip = null; }
    if (_fgGuideHint) { _fgGuideHint.remove(); _fgGuideHint = null; }
    if (_fgGuideTimer) { clearTimeout(_fgGuideTimer); _fgGuideTimer = null; }
    document.removeEventListener('pointerdown', _fgGuideOnPointerDown, true);
    window.removeEventListener('scroll', _fgGuideEnd, true);
    window.removeEventListener('resize', _fgGuideEnd);
}

function _fgGuideOnPointerDown() {
    /* 対象チップのタップでも、それ以外の操作でも、ガイドはここで終わる。
       対象チップのクリック自体は通常どおり伝播し、ピークが開く。 */
    _fgGuideEnd();
}

function _fgGuideStart(chip) {
    _fgGuideMarkSeen();
    /* #204: この訪問で施策Cのガイドを出した人にだけ、その先（ピーク→StudyPanel）も続けて案内する */
    if (!_fgExtSeen()) _fgExtState = 'armed';
    _fgGuideChip = chip;
    chip.classList.add('fg-guide-pulse');
    const hint = document.createElement('div');
    hint.className = 'fg-guide-hint';
    hint.id = 'fg-guide-hint';
    hint.textContent = (window.I18N && I18N.lang === 'sv')
        ? 'Tryck på ett ord för att utforska det.'
        : (window.I18N && I18N.lang === 'es')
        ? 'Toca cualquier palabra para explorarla.'
        : (window.I18N && I18N.contentLang === 'en')
        ? 'Tap any word to explore it.'
        : '気になる語を押してみてください';
    document.body.appendChild(hint);
    _fgGuideHint = hint;
    const r = chip.getBoundingClientRect();
    const w = hint.offsetWidth, h = hint.offsetHeight;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), Math.max(8, window.innerWidth - w - 8));
    let top = r.bottom + 10;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 10);
    hint.style.left = left + 'px';
    hint.style.top = top + 'px';
    document.addEventListener('pointerdown', _fgGuideOnPointerDown, true);
    window.addEventListener('scroll', _fgGuideEnd, true);
    window.addEventListener('resize', _fgGuideEnd);
    _fgGuideTimer = setTimeout(_fgGuideEnd, 20000);
}

/* #539: 使い方ガイド（app/ui/guide-mode.js）が表示中か */
function _fgGuideModeOpen() {
    try { return !!(window.GuideMode && typeof GuideMode.isOpen === 'function' && GuideMode.isOpen()); }
    catch (_) { return false; }
}

/* #539: 使い方ガイドを開いたときに呼ばれる。表示中の軽量ガイド（施策C・#204）をここで終え、
   以後この訪問では出さない（施策Cは開始時点で一度きりに数え済み）。 */
function _fgSuppressForGuide() {
    _fgGuideEnd();
    if (_fgExtState && _fgExtState !== 'done') _fgExtFinish(false);
}

function _fgGuideMaybeStart() {
    if (_fgGuideSeen()) return;
    /* 素の着地のみ：パスが「/」「/書名/章」「/書名/章/モード」まで。
       節番号を含む URL（/書名/章/節…）は共有リンク着地とみなして出さない。
       モードは表示の好みであって課題ではないため、節とは区別する。 */
    const p = (location.pathname || '/').replace(/\/+$/, '');
    if (p !== '' && !/^\/[A-Za-z0-9]+\/\d+(\/[A-Za-z][A-Za-z0-9_]*)?$/.test(p)) return;
    /* 既存ツアー実行中は重ねない（ツアーが案内を担う。一度きりに数える） */
    let tourActive = false;
    try {
        tourActive = !!(window.App && window.App.onboarding
            && typeof window.App.onboarding.isActive === 'function'
            && window.App.onboarding.isActive());
    } catch (_) {}
    /* #539: 使い方ガイドの表示中（ガイド付き URL で開く予定を含む）も、既存ツアーと同じく重ねない */
    if (tourActive || _fgGuideModeOpen()) { _fgGuideMarkSeen(); return; }
    const area = document.getElementById('bible-text-area');
    if (!area) return;
    let finished = false;
    let observer = null;
    const finish = () => {
        finished = true;
        if (observer) observer.disconnect();
    };
    const tryStart = () => {
        if (finished || _fgGuideSeen()) { finish(); return; }
        if (_fgGuideModeOpen()) { _fgGuideMarkSeen(); finish(); return; }
        /* 既にピークを開いた人には不要（体験済み。一度きりに数える） */
        if (_peekOpenedOnce) { _fgGuideMarkSeen(); finish(); return; }
        const chip = area.querySelector('.verse-block .wlv-chip');
        if (!chip) return;
        const r = chip.getBoundingClientRect();
        if (r.bottom < 0 || r.top > window.innerHeight) return;
        finish();
        _fgGuideStart(chip);
    };
    observer = new MutationObserver(tryStart);
    observer.observe(area, { childList: true, subtree: true });
    setTimeout(finish, 30000);
    tryStart();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _fgGuideMaybeStart);
} else {
    _fgGuideMaybeStart();
}

/* ================================================================
   #204 初回ガイドの拡張：ピークの先（StudyPanel 第3層）まで案内する
   ガイドは「章を読む → 節を見る → 語を見る」の三段階。
     段階1＝施策Cのチップの鼓動（本文）
     段階2＝ピークが開いた状態（ここで「詳しく見る」が鼓動し一言）
     段階3＝StudyPanel 第3層（単語詳細）への到達＝完了
   作法は施策Cと同じ。鼓動＋一言だけで、説明文・モーダル・ステップ表示は
   持たない。ヒントは pointer-events なしで、短時間で消える。
   - 対象：この訪問で施策Cのガイドが出た人だけ（_fgGuideStart が armed にする）
   - ピークが閉じられたら（押さずに離れたら）その回で終了し、再提示しない。
   - 記録：段階2の開始時点で fg_guide_ext_seen='1'（施策Cと同じく、出した
     時点で一度きりに数える）。第3層に到達したら '2'（PC・モバイル共通）。
     途中離脱・再読み込みでも、以後このブラウザでは二度と出さない。
   ピーク・StudyPanel の中身や機能には触れず、クラスの付け外しと
   ヒント要素の追加・除去だけを行う。
   ================================================================ */
const _FG_EXT_KEY = 'fg_guide_ext_seen';
const _FG_EXT_HINT_MS = 8000;
/* null | 'armed' | 'step1' | 'await-panel' | 'done' */
let _fgExtState = null;
let _fgExtTarget = null;
let _fgExtHint = null;
let _fgExtTimer = null;

function _fgExtSeen() {
    try { return !!localStorage.getItem(_FG_EXT_KEY); } catch (_) { return true; }
}
function _fgExtMark(v) {
    try { localStorage.setItem(_FG_EXT_KEY, v); } catch (_) {}
}

/* 鼓動とヒントを外す（進行状態は変えない） */
function _fgExtClearVisual() {
    if (_fgExtTarget) { _fgExtTarget.classList.remove('fg-guide-pulse'); _fgExtTarget = null; }
    if (_fgExtHint) { _fgExtHint.remove(); _fgExtHint = null; }
    if (_fgExtTimer) { clearTimeout(_fgExtTimer); _fgExtTimer = null; }
}

/* ガイド全体を終える（以後この訪問でも出さない）。completed は第3層到達 */
function _fgExtFinish(completed) {
    _fgExtClearVisual();
    if (completed) _fgExtMark('2');
    _fgExtState = 'done';
}

/* target を鼓動させ、その近く（既定は上側）に一言を置く */
function _fgExtShow(target, text) {
    _fgExtTarget = target;
    target.classList.add('fg-guide-pulse');
    const hint = document.createElement('div');
    hint.className = 'fg-guide-hint fg-guide-hint-raised';
    hint.id = 'fg-guide-hint-ext';
    hint.textContent = text;
    document.body.appendChild(hint);
    _fgExtHint = hint;
    const place = () => {
        if (!_fgExtHint || !_fgExtTarget) return;
        const r = _fgExtTarget.getBoundingClientRect();
        const w = hint.offsetWidth, h = hint.offsetHeight;
        const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), Math.max(8, window.innerWidth - w - 8));
        let top = r.top - h - 10;
        if (top < 8) top = Math.min(r.bottom + 10, window.innerHeight - h - 8);
        hint.style.left = left + 'px';
        hint.style.top = top + 'px';
    };
    place();
    /* ピークは回数行の差し込み等で高さが変わりうるため、描画後にもう一度合わせる */
    requestAnimationFrame(place);
    _fgExtTimer = setTimeout(_fgExtClearVisual, _FG_EXT_HINT_MS);
}

/* ── 段階2：ピーク ── */
function _fgExtOnPeekOpened(moreBtn) {
    if (_fgExtState !== 'armed' || !moreBtn) return;
    if (_fgExtSeen() || _fgGuideModeOpen()) { _fgExtState = 'done'; return; }
    _fgExtMark('1');
    _fgExtState = 'step1';
    _fgExtShow(moreBtn, _T('guide.peekMore', 'この語を、文の中で見てみる'));
}

function _fgExtOnPeekMore() {
    if (_fgExtState !== 'step1') return;
    _fgExtState = 'await-panel';
}

function _fgExtOnPeekClosed() {
    if (_fgExtState === 'step1') { _fgExtFinish(false); return; }
    if (_fgExtState === 'await-panel') _fgExtClearVisual();
}

/* ── 段階3：StudyPanel 第3層（単語詳細）に到達したか ──
   PC は #bottom-depth-panel が word モード、モバイルは MobileVerseView が detail。 */
function _fgExtReachedLayer3() {
    const mvv = document.getElementById('mobile-verse-view');
    if (mvv && mvv.classList.contains('open')) {
        return typeof _mobileVerseInspectorMode !== 'undefined' && _mobileVerseInspectorMode === 'detail';
    }
    const sp = document.getElementById('bottom-depth-panel');
    if (sp && sp.classList.contains('open')) {
        return typeof _panelContentMode !== 'undefined' && _panelContentMode === 'word';
    }
    return false;
}

function _fgExtAfterProceed() {
    if (_fgExtState !== 'await-panel') return;
    /* 第3層に着けば完了。着かなかった場合も、この回のガイドはここで終える */
    _fgExtFinish(_fgExtReachedLayer3());
}

function _wlvChipClick(chipEl, tokenId) {
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
        const step = window.App.onboarding?.getState()?.onboardingStep;
        console.log('[Onboarding]', step);
    }
    const chips = document.querySelectorAll('.wlv-chip');
    chips.forEach(c => c.classList.remove('active'));
    chipEl.classList.add('active');

    const _prevActiveTokenId = _wlvActiveTokenId;  /* 同一chip再タップ判定用 */
    _wlvActiveTokenId = tokenId;

    /* Phase VR-4B-3: chip 取得の優先順位（Interaction Lifecycle是正）。
       複数節が同時に描画されうる面（Greek Flow View / 本文左列）は DOM ノードに個別保存された
       chips[] を最優先で使う。単一節のみ表示するシングルトン面（StudyPanel/Mobile Inspector）は
       _wlvChipCache を使う。どちらにも属さない、またはキャッシュ未設定の場合のみ、最終手段として
       _wlvGetChipData()（Tier 2 rollback）へフォールバックする。
       ★ .verse-pair-right は 'verse-block verse-pair-right' という複合クラスを持つため、
         .closest('.verse-block') は Greek Flow View の chip でも真になる（.gf-verse-block の
         祖先でもある）。そのため .gf-verse-block を必ず先に判定する（順序を変えないこと）。
       VR-2 Phase 2: 配列位置ではなく tokenId 一致で chip を検索する（Token Identity Contract）。
       複数節同時表示時に配列位置がずれて別節の chip を誤って取得するリスクを構造的に排除する。 */
    const gfBlock    = chipEl.closest('.gf-verse-block');
    const verseBlock = chipEl.closest('.verse-block');
    let chip;
    if (gfBlock && gfBlock._flowChips) {
        chip = gfBlock._flowChips.find(c => c.tokenId === tokenId);
    } else if (verseBlock && verseBlock._flowChips) {
        chip = verseBlock._flowChips.find(c => c.tokenId === tokenId);
    } else if (_wlvChipCache && _wlvChipCache.length) {
        chip = _wlvChipCache.find(c => c.tokenId === tokenId);
    } else {
        chip = _wlvGetChipData(tokenId);
    }
    if (!chip) return;

    if (_hlState.multiSelectActive) {
        _hlMultiSelectTap(chipEl, chip);
        return;
    }

    /* ReadingEngine: 生トークン（decoded フィールドを持つ）から改善済み日本語を取得。
       Phase 2: 節トークン配列から ResolveContext を構築して注入する（同期・軽量）。
       Phase VR-4B-5: Representation lifecycle 是正。
       prefer verse-local words stored on DOM representation（gfBlock/verseBlock）;
       _wlvWordCache remains legacy fallback only（シングルトン面専用・複数節同時表示時は
       別節の残骸を指しうるため最終手段としてのみ使う）。
       chip 取得（上記）と同じ優先順位に揃えることで、chip と Inspector 再解決が
       常に同一節を参照するようにする（節取り違え防止・SSOT維持）。
       VR-2 Phase 2: tokenId から findIndex() で一度だけ配列位置を求め、以降はその idx を
       使い回す（find() と indexOf() の二重探索をしない）。_buildReadingContext 等の下流関数は
       実際の配列位置を必要とするため、idx 自体は引き続き使用する（tokenId は「対象を特定する
       ための鍵」、idx は「その対象の文脈上の位置」という別の役割であり、後者は変更しない）。 */
    const _reWords  =
        gfBlock?._flowWords ||
        verseBlock?._flowWords ||
        _wlvWordCache;
    _wlvActiveScopeWords = _reWords;   /* _mobileInspectorDetail 側の橋渡し用 */
    const _reIdx    = _reWords ? _reWords.findIndex(w => w.tokenId === tokenId) : -1;
    const _rawToken = _reIdx !== -1 ? _reWords[_reIdx] : undefined;
    const _reCtx    = _buildReadingContext(_reWords, _reIdx);
    const _reResolved = window.App?.readingEngine?.resolve(_rawToken, _reCtx);
    const _resolvedJa = _reResolved?.japanese;
    /* Stage C P1: StudyPanel 用の表示整形（内部値 jaWord は生のまま保持） */
    const _resolvedJaDisplay = (_resolvedJa && window.App?.PresentationPolicy)
        ? window.App.PresentationPolicy.formatDisplay(
            _resolvedJa, _reResolved.source, _reWords, _reIdx)
        : _resolvedJa;
    /* Phase 1b Step 3: 英語UIでは「この箇所での意味」を WEB グロスにする。 */
    const _enGlossInspect2 = _rawToken ? _glossSidecarFor(_rawToken) : null;
    /* #155/#191: 非日本語UIは 辞書グロス → 出典なし語はギリシャ語形（#103 と同じ規則）。サイドカーあり・日本語UIは null。 */
    const _nsGreek2 = _rawToken ? _uiFallbackMeaning(_rawToken) : null;

    /* AppState の inspect を更新
       ★ SSOT: ref は表示専用として保持。ロジックには bookKey / ch / verse を使う。 */
    AppState.inspect.data = {
        greek:    chip.greek,
        strong:   chip.strong,
        jpMorph:  chip.morphText,
        rawMorph: chip.rawMorph,
        lemma:    chip.lemma,
        jaWord:   _enGlossInspect2 || _nsGreek2 || _resolvedJa || chip.jaWord,
        /* Stage C P1: 表示用整形値（生の jaWord とは別に保持 — SSOT は不変） */
        jaWordDisplay: _enGlossInspect2 || _nsGreek2 || _resolvedJaDisplay || _resolvedJa || chip.jaWord,
        desc:     chip.strong ? _abbottDesc(chip.strong.slice(1)) : '',
        ref:      chip.ref,      // 表示専用（ラベル・URL クエリ文字列のみ）
        bookKey:  chip.bookKey  || '',
        ch:       chip.ch       != null ? chip.ch    : null,
        verse:    chip.verse    != null ? chip.verse  : null,
        language: chip.language || 'grc',
        corpusId: chip.corpusId || '',
        lemmaId:  chip.lemmaId  != null ? chip.lemmaId : null,
        /* Phase ESM-8: Referent Evidence（存在する場合のみ。read-only転写、推論なし） */
        referentEvidence: createReferentEvidence(_rawToken),
        /* Phase ESM-39: Subjref Evidence（存在する場合のみ。read-only転写、推論なし） */
        subjrefEvidence: createSubjrefEvidence(_rawToken),
    };

    if (window.App.storage && chip.strong) {
        window.App.storage.addRecentWord({
            lemma: chip.lemma,
            strong: chip.strong,
            bookKey: chip.bookKey || '',
            chapter: chip.ch != null ? Number(chip.ch) : null,
            verse: chip.verse != null ? Number(chip.verse) : null,
        });
    }

    if (verseBlock) {
        /* 入口導線 v2 施策A: 本文の chip タップでは、画面を遷移させる前に
           ピーク層（その場の軽いカード）を挟む。「詳しく見る」で従来の
           Level3 遷移（_proceedToDetail に退避した既存処理）をそのまま実行する。
           ピークを挟まない場合:
             - 既存ツアー実行中（ツアーは語タップで進む設計のため、横取りしない）
             - 原形が無いなど、カードに出す材料が無い場合
           同じ語の再タップは、カードを閉じる（パネル内ドロワーと同じ作法）。 */
        const _proceedToDetail = () => {
        if (_isActualMobile()) {
            /* E-1D: Mobile では FLOW 本文 chip も MobileVerseView 経路へ統一（Bottom Sheet を出さない）。
               当該節の MVV を開いて（Level2 器・メモ・タイトル・履歴を準備）から Level3 詳細を表示する。
               AppState.toBrowsing は通常の節タップと同じ既存セッタ（selectedVerse を確定＝メモ ref 用）。 */
            const _mvWords = verseBlock._flowWords || _wlvWordCache || [];
            /* VR-2 Phase 2: _mvWords は _reWords と同一とは限らない（gfBlock/verseBlock が
               両方truthyな場合、_reWords は gfBlock 優先だが _mvWords は verseBlock固定のため）。
               既存の優先順位ロジックを変えないため、ここで独立に findIndex() する。 */
            const _mvIdx   = _mvWords.findIndex(w => w.tokenId === tokenId);
            const _mvVNum  = (chip.verse != null) ? chip.verse
                           : ((_mvWords[_mvIdx] && _mvWords[_mvIdx].verse != null) ? _mvWords[_mvIdx].verse : null);
            /* Phase ESM-9/ESM-25/ESM-39: AppState.toBrowsing() は inspect.data 全体を null に
               リセットする（既存仕様・他の呼び出し元があるため変更しない）。_mobileInspectorDetail は
               greek/lemma/rawMorph は関数引数からのフォールバックを持つため reset の影響を
               受けないが、jaWordDisplay/jaWord（Gloss）・strong・referentEvidence・subjrefEvidence は
               AppState.inspect.data からしか読めず reset で失われる（ESM-24で確認済みの構造と同型）。
               Referent Evidence と同じ要領で、失われるフィールドのみ退避し、reset 直後に復元する
               （greek/lemma/rawMorph は引数経由で渡るため対象外＝最小差分）。 */
            const _jaWordDisplayForMobile    = AppState.inspect.data?.jaWordDisplay || null;
            const _jaWordForMobile           = AppState.inspect.data?.jaWord || null;
            const _strongForMobile           = AppState.inspect.data?.strong || null;
            /* StudyPanel parity: lemmaId は Abbott-Smith / 語源 / 使用傾向 / Display Label の
               生成に必要。toBrowsing() で失われるため、他フィールドと同様に退避・復元する。 */
            const _lemmaIdForMobile          = AppState.inspect.data?.lemmaId ?? null;
            const _referentEvidenceForMobile = AppState.inspect.data?.referentEvidence || null;
            const _subjrefEvidenceForMobile  = AppState.inspect.data?.subjrefEvidence || null;
            /* ch: URL chapter 同期（連続章でchipをタップしても selectedVerse.ch が正しく更新されるよう chip.ch を渡す。desktop pathと同じ整合を取る）。 */
            AppState.toBrowsing(_mvVNum, _mvWords, null, chip.ch != null ? Number(chip.ch) : null);
            AppState.inspect.data = {
                jaWordDisplay:    _jaWordDisplayForMobile,
                jaWord:           _jaWordForMobile,
                strong:           _strongForMobile,
                lemmaId:          _lemmaIdForMobile,
                referentEvidence: _referentEvidenceForMobile,
                subjrefEvidence:  _subjrefEvidenceForMobile,
            };
            /* URL state sync: selectedVerse.ch が確定した後に章情報を URL へ反映する。 */
            notifyAppStateChange();
            openMobileVerseView(_mvVNum, _mvWords, null, chip.ch != null ? Number(chip.ch) : null);
            openInspectorDetail(chip.greek, chip.rawMorph, chip.ref, chip.lemma);
            window.App.onboarding?.onWordClicked(chipEl);
            _syncOnboardingActiveFlag();
            return;
        }
        /* Desktop は従来どおり openStudyPanel（openInspectorDetail 経由・挙動不変）。 */
        /* BUG FIX: panelGoBack() が selectedVerse.elWords を参照するため、
           word detail へ入る前に設定する（Mobile path は toBrowsing() で設定済み）。 */
        /* ch: URL chapter 同期（連続章で chip タップしても selectedVerse.ch が正しく更新されるよう chip.ch を渡す）。 */
        AppState.selectedVerse = { vNum: chip.verse ?? null, elWords: _reWords || [], ch: chip.ch != null ? Number(chip.ch) : null };
        AppState.studyOrigin = { surface: _transA, entryPoint: 'wlv' };
        _setStudyTarget(chip.ref, chip.verseId);
        openInspectorDetail(chip.greek, chip.rawMorph, chip.ref, chip.lemma);
        window.App.onboarding?.onWordClicked(chipEl);
        _syncOnboardingActiveFlag();
        };
        const _tourActive = !!(window.App && window.App.onboarding
            && typeof window.App.onboarding.isActive === 'function'
            && window.App.onboarding.isActive());
        if (_tourActive || !chip.lemma) { _proceedToDetail(); return; }
        if (_peekOpenFor === tokenId) { _closeWordPeek(); return; }
        _openWordPeek(chipEl, chip, tokenId, _proceedToDetail);
        return;
    }

    /* パネル内（流れタブ・MVV Level 2 を含む）の chip タップ：ドロワーで軽く確認する。
       Study panel へ進むかどうかは「詳しく見る」ボタン（_wlvStudyBtnClick）に委ねる。 */
    /* 同一 chip の再タップ：ドロワーが開いていれば閉じて戻る（トグル）。 */
    const drawer = document.getElementById('wlv-detail-drawer');
    if (_prevActiveTokenId === tokenId && drawer && drawer.classList.contains('visible')) {
        _wlvDrawerClose();
        return;
    }
    if (drawer) {
        const ddGreek = document.getElementById('wlv-dd-greek');
        const ddReso  = document.getElementById('wlv-dd-resonance');
        if (ddGreek) {
            ddGreek.textContent = chip.greek || '-';
            ddGreek.parentNode.querySelectorAll('.translit').forEach(n => n.remove());
            const _trG = _translitEl(chip.greek);
            if (_trG) ddGreek.after(_trG);
        }
        /* 階層（ピーク層と統一）：主役＝この箇所での意味、名札に原形も添える */
        const ddMeaning = document.getElementById('wlv-dd-meaning');
        if (ddMeaning) {
            ddMeaning.textContent = (AppState.inspect.data && (AppState.inspect.data.jaWordDisplay || AppState.inspect.data.jaWord)) || '';
        }
        const ddLemma = document.getElementById('wlv-dd-lemma');
        if (ddLemma) {
            ddLemma.textContent = chip.lemma ? _T('panel.lemmaPrefix', '原形：') + chip.lemma : '';
            const _trL = chip.lemma ? _translitEl(chip.lemma) : null;
            if (_trL) ddLemma.appendChild(document.createTextNode(' ')), ddLemma.appendChild(_trL);
        }
        /* 語義（readingLexicon.lookup().glosses）：chip 切り替え時に前の語義が残らないよう毎回更新 */
        const ddGlosses = document.getElementById('wlv-dd-glosses');
        if (ddGlosses) {
            if (window.I18N && I18N.lang !== 'ja') {
                /* 非日本語UI: 語義行は UI 言語の辞書グロス */
                ddGlosses.textContent = _uiSenseText(chip.lemmaId) || '';
                _ensureUiSenses();
            } else {
                const _ddGlossArr = chip.lemmaId
                    ? window.App?.readingLexicon?.lookup(chip.lemmaId)?.glosses
                    : null;
                ddGlosses.textContent = (Array.isArray(_ddGlossArr) && _ddGlossArr.length)
                    ? _ddGlossArr.slice(0, 3).join('・') : '';
            }
        }
        /* Phase ESM-18: ドロワーはLayer 1（Greek/Gloss/詳しく見る導線のみ）に限定する。
           resonance文（Wallace Reading Notesと同一生成経路）はLayer 2（StudyPanel）の
           責務のため、ここでは注入しない（_fillWlvResonance の呼び出しを停止）。 */
        if (ddReso) ddReso.textContent = '';
        drawer.classList.add('visible');
        _syncStudyVerseNav();
        const _miaOpen = document.getElementById('mobile-inspector-area');
        if (_miaOpen) _miaOpen.classList.add('drawer-open');
        _collapseInlineTranslation();
    }

    /* onboarding hook（クリックされたchip要素を渡す） */
    window.App.onboarding?.onWordClicked(chipEl);
    _syncOnboardingActiveFlag();
}

/** tokenId → chip データを _wlvWordCache から取得（VR-2 Phase 2: tokenId ベース） */
function _wlvGetChipData(tokenId) {
    if (!_wlvWordCache) return null;
    const idx = _wlvWordCache.findIndex(w => w.tokenId === tokenId);
    if (idx === -1) return null;
    return _wordToFlowChip(_wlvWordCache[idx], idx);
}

/* ══════════════════════════════════════════
   #674 デッドクリック対策（Clarity 2026-12 の観察：語の span から外れた所・案内文へのタップ）
   ══════════════════════════════════════════ */

/* (1) 語タップの当たり判定のゆとり。
   本文（.jp-text）・語順のチップ列（.wlv-flow-stream）・モバイル節ビューの訳文（.mvv-body）の中で、
   語の要素から外れた所（チップ間のすき間・行と行の間）を押したとき、押した点から
   縦 _WORD_TAP_SLOP_Y・横 _WORD_TAP_SLOP_X 以内に語があれば、その語を押したことにする。
   横のゆとりは小さく取る：助詞・句読点など訳文の対応の無い文字そのものを押した場合まで
   隣の語に寄せると、押していない語を選んだことになるため（その場合は従来どおり）。
   ゆとりの中に語が無ければ何もしない（従来の動作のまま）。 */
const _WORD_TAP_SLOP_X = 6;
const _WORD_TAP_SLOP_Y = 14;
const _WORD_TAP_CONTAINERS = '.jp-text, .wlv-flow-stream, .mvv-body';
const _WORD_TAP_TARGETS = '.ja-seg[onclick], .wlv-chip[onclick]';
const _WORD_TAP_SKIP = '.ja-seg, .wlv-chip, a, button, input, textarea, select, label, [role="button"], .v-num, .wlv-flow-caption';

function _nearestWordTapTarget(container, x, y) {
    let best = null, bestD = Infinity;
    container.querySelectorAll(_WORD_TAP_TARGETS).forEach(el => {
        for (const r of el.getClientRects()) {
            if (!r.width || !r.height) continue;
            const dx = Math.max(r.left - x, 0, x - r.right);
            const dy = Math.max(r.top - y, 0, y - r.bottom);
            if (dx > _WORD_TAP_SLOP_X || dy > _WORD_TAP_SLOP_Y) continue;
            const d = dx * dx + dy * dy;
            if (d < bestD) { bestD = d; best = el; }
        }
    });
    return best;
}

document.addEventListener('click', function (e) {
    /* 寄せた先へ送る el.click() は isTrusted=false なので、ここを再び通っても素通りする */
    if (!e.isTrusted) return;
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest(_WORD_TAP_SKIP)) return;
    const container = t.closest(_WORD_TAP_CONTAINERS);
    if (!container) return;
    const sel = window.getSelection ? window.getSelection() : null;
    if (sel && !sel.isCollapsed) return;
    const hit = _nearestWordTapTarget(container, e.clientX, e.clientY);
    if (!hit) return;
    e.stopPropagation();
    e.preventDefault();
    hit.click();
}, true);

/* (2) 「原語の順序」の案内文（wlv.tapHint）を押したとき、押せる語（チップ列）を短く示す。
   #539 で押せない見た目に弱めた後も押されていたため、押したら「押すのはこちら」と応える形にする。
   文言は不変。 */
let _wlvCaptionCueTimer = null;
function _wlvCaptionCue(captionEl) {
    const section = captionEl && captionEl.closest ? captionEl.closest('.wlv-flow-section-compact') : null;
    const stream = section ? section.querySelector('.wlv-flow-stream') : null;
    if (!stream) return;
    stream.classList.remove('wlv-flow-stream--cue');
    void stream.offsetWidth;
    stream.classList.add('wlv-flow-stream--cue');
    if (_wlvCaptionCueTimer) clearTimeout(_wlvCaptionCueTimer);
    _wlvCaptionCueTimer = setTimeout(() => {
        stream.classList.remove('wlv-flow-stream--cue');
        _wlvCaptionCueTimer = null;
    }, 1200);
}

/* #747：入口の一文「語をタップすると、原語と語義が見られます」（章の先頭〈≤900px〉と「使い方」の横〈PC〉）を
   押したとき、押せる語を短く塗って「押すのはこちら」と応える（(2) と同じ考え方。文言・普段の見た目は不変）。
   章の一文はその章の語、ヘッダーの一文は本文全体の語を塗る。語の要素が無い表示では節を塗る。 */
let _tapNoteCueTimer = null;
function _tapNoteCue(noteEl) {
    const scope = (noteEl && noteEl.closest('.chapter-block, .compare-chapter-block'))
        || document.getElementById('bible-text-area');
    if (!scope) return;
    let targets = scope.querySelectorAll('.ja-seg[onclick], .wlv-chip[onclick]');
    if (!targets.length) targets = scope.querySelectorAll('.verse-block');
    if (_tapNoteCueTimer) clearTimeout(_tapNoteCueTimer);
    document.querySelectorAll('.tap-note-cue').forEach(el => el.classList.remove('tap-note-cue'));
    targets.forEach(el => el.classList.add('tap-note-cue'));
    _tapNoteCueTimer = setTimeout(() => {
        targets.forEach(el => el.classList.remove('tap-note-cue'));
        _tapNoteCueTimer = null;
    }, 1200);
}

/* (3) モバイル節ビューの訳文の語を押したとき、下の「原語の順序」の同じ語を押したことにする
   （訳文の区間 → 対応するトークン → そのチップ）。区間が複数の語に対応する場合は、
   対応表に並ぶ先頭の語を選ぶ（どの語が選ばれたかはチップの選択と詳細で見える）。
   対応する語のチップが見つからなければ何もしない。複数選択モード中は本文と同じ扱い。 */
function _mvvSegClick(segEl, ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    if (!segEl || !segEl.dataset) return;
    if (typeof _hlState !== 'undefined' && _hlState.multiSelectActive) { _jaSegClick(segEl, ev); return; }
    const area = segEl.closest('#mobile-inspector-area');
    if (!area) return;
    const words = Array.isArray(_wlvWordCache) ? _wlvWordCache : [];
    for (const ti of _jaSegTokenIdxList(segEl)) {
        const w = words.find(x => Number(x.tokenIndex) === ti);
        if (!w) continue;
        const chip = [...area.querySelectorAll('.wlv-chip[data-token-id]')]
            .find(c => String(c.dataset.tokenId) === String(w.tokenId));
        if (chip) { chip.click(); return; }
    }
}
