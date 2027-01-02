/* ══════════════════════════════════════════
   検索ページへの文脈付き遷移
   ══════════════════════════════════════════ */
function goProximityPage() {
    const p = new URLSearchParams();

    const activeVEl   = document.getElementById('active-v');
    const activeVText = activeVEl ? activeVEl.innerText.replace(/\s*節\s*$/, '').trim() : '';

    const urlParams = Router.parse();
    const book = urlParams.book || '';
    const ch   = urlParams.chapter || '';

    /* AppState.inspect.data から語を取得 */
    const inspData = AppState.inspect.data;
    if (inspData && inspData.greek) {
        p.set('word',  inspData.greek);
        if (inspData.lemma) p.set('lemma', inspData.lemma);
        const _gpm = parseMorphForSearch(inspData.rawMorph || '');
        console.info('[goProximityPage→search] 元トークン rawMorph:', inspData.rawMorph);
        console.info('[goProximityPage→search] parseMorphForSearch 入力:', inspData.rawMorph);
        console.info('[goProximityPage→search] parseMorphForSearch 出力:', _gpm);
        if (_gpm.pos)    p.set('pos',    _gpm.pos);
        if (_gpm.tense)  p.set('tense',  _gpm.tense);
        if (_gpm.mood)   p.set('mood',   _gpm.mood);
        if (_gpm.voice)  p.set('voice',  _gpm.voice);
        /* 動詞形（分詞含む）では格・数・性を送らない */
        if (_gpm.pos !== 'V') {
            if (_gpm.case)   p.set('case',   _gpm.case);
            if (_gpm.number) p.set('number', _gpm.number);
            if (_gpm.gender) p.set('gender', _gpm.gender);
        }
        p.set('layers', 'lemma,morph');
        console.info('[goProximityPage→search] URL パラメータ:', Object.fromEntries(p.entries()));
    }

    if (book && ch) {
        const ref = activeVText ? `${book}${ch}:${activeVText}` : `${book}${ch}`;
        p.set('ref', ref);
        if (activeVText) p.set('scope', 'verse');
    }

    const qs = p.toString();
    const url = qs ? `/search?${qs}` : '/search';
    const _stw = window.open(url, '_blank');
    if (_stw) _searchToolWindows.add(_stw);
}

let _renderCurrentPageToken = 0;

/* #105：ギリシャ語の章データが取れず訳文だけを表示しているとき、その旨を本文の先頭に静かに示す。
   「再読み込み」は同じ章をもう一度描画する（＝取得を1回だけ再試行する）。 */
function _showGreekFetchNotice() {
    const area = document.getElementById('bible-text-area');
    if (!area || area.querySelector('.greek-fetch-notice')) return;
    const note = document.createElement('div');
    note.className = 'rn-ref-note greek-fetch-notice';
    note.setAttribute('role', 'status');
    note.appendChild(document.createTextNode(_T('ui.greekFetchFailed', 'ギリシャ語データを取得できなかったため、訳文のみを表示しています。') + ' '));
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'back-btn app-btn app-btn--sm';
    btn.textContent = _T('ui.retry', '再読み込み');
    btn.onclick = () => renderCurrentPage();
    note.appendChild(btn);
    area.insertBefore(note, area.firstChild);
}

async function renderCurrentPage() {
    const renderToken = ++_renderCurrentPageToken;
    _stopChapterObserver();
    /* #105：Reading Hint 索引の取得に失敗していた場合は、表示のたびに1回だけ再試行する（成功済みなら何もしない） */
    if (typeof _loadReadingHints === 'function' && !_readingHintIndex) _loadReadingHints();
    document.body.classList.add('chapter-navigation-loading');
    document.getElementById('main-reading-area').classList.remove('static-view');
    const urlParams = Router.parse();
    HebrewMode.syncFromRoute(urlParams);   /* #1003：/biblered/… ⇔ それ以外の URL に、読み方を合わせる */
    const book = urlParams.book || 'ROM';
    const ch   = urlParams.chapter || '1';

    const isNt = SB_BOOKS.nt.some(b => b.key === book);

    const allBooks = [...SB_BOOKS.nt, ...SB_BOOKS.ot];
    const found = allBooks.find(b => b.key === book);

    /* location 更新 */
    AppState.location.testament = isNt ? 'nt' : 'ot';
    AppState.location.book      = found || null;
    AppState.location.chapter   = parseInt(ch);

    /* ヘッダー/パンくず/サイドバー選択状態は AppState.ui.view から一括同期する */
    AppState.ui.view = 'bible';
    _syncOtGreekFallback(book);   /* #836：訳の無い言語の旧約はギリシャ語で読む（ヘッダー表示より前） */
    syncUIFromState();

    const hasGreek = GREEK_BOOKS.has(book);

    try {
        if (HebrewMode.is()) return await HebrewMode.render(() => renderToken !== _renderCurrentPageToken);

        /* VR-4-C Step 2: init() と同じ変換（_toColumnMode()、Step 1 参照）。 */
        const _colA = _toColumnMode(_transA);
        const _colB = _toColumnMode(_transB);

        /* ColumnMode が wordOrder（Greek由来・訳文なし）の場合は翻訳JSONをfetchしない */
        const jpData = _isGreekReadingMode(_colA.kind)
            ? null
            : await _fetchTranslation(_transA, book, ch);

        let jpDataB = null;
        if (_transMode === 'compare' && !_isGreekReadingMode(_colB.kind)) {
            jpDataB = await _fetchTranslation(_transB, book, ch);
        }

        let elData = [];
        let greekFetchFailed = false;   /* #105：ギリシャ語データの取得失敗を握りつぶさず、訳文だけの表示であることを示す */
        if (hasGreek) {
            try {
                const testament = SB_BOOKS.nt.some(b => b.key === book) ? 'nt' : 'lxx';
                const elRes = await fetch(`../bible_data/${testament}/${book}/${ch}.json`);
                if (elRes.ok) elData = _withTokenIds(book, ch, await elRes.json());
                else greekFetchFailed = true;
            } catch(e) { greekFetchFailed = true; }
            if (!Array.isArray(elData)) { elData = []; greekFetchFailed = true; }
        }

        /* 口語訳アラインメント（パイロット）: 対応表とトークン索引を render() の前に先読みする。
           対応表が無い翻訳・書・章では null のまま（従来表示）。 */
        if (!_isGreekReadingMode(_colA.kind)) await _loadJaAlignForRender(_transA, book, ch);
        if (_transMode === 'compare' && !_isGreekReadingMode(_colB.kind)) await _loadJaAlignForRender(_transB, book, ch);
        /* Phase 1b Step 3: 英語UIでは WEB グロスも先読みする（日本語UIでは no-op）。 */
        await _loadGlossForRender(book, ch);
        await _loadAlignForRender(book, ch);
        /* #100：索引化とモジュール変数への代入は、下の世代チェックを通ってから行う（古い章の結果で上書きしない） */

        /* P2: structural-diagram は SR 章データを先読みして render() へ渡す。E-4-D: relation も同一SR JSONを使用。
           B列が passage-level の場合も同じ SR JSON を使用するため、_colB.kind も対象に含める。
           Phase E: rk-reading も同一 SR JSON を使用する。 */
        const sdData = (
            _colA.kind === 'structural-diagram' || _colA.kind === 'hierarchical' || _colA.kind === 'relation' || _colA.kind === 'da-reading' || _colA.kind === 'rk-reading' || _colA.kind === 'rk-reading-v' || _colA.kind === 'rk-reading-p' || _colA.kind === 'role-reading' /* C-17 Phase 1 / E-4-D / Phase E / L.2 / M */
            || _colB.kind === 'structural-diagram' || _colB.kind === 'hierarchical' || _colB.kind === 'relation' || _colB.kind === 'da-reading' || _colB.kind === 'rk-reading' || _colB.kind === 'rk-reading-v' || _colB.kind === 'rk-reading-p' || _colB.kind === 'role-reading' /* B列 passage-level */
        ) ? await _loadSrChapter(book, ch) : null;


        /* VR-5-D: resolvedJpData 決定ロジックを _getVerseSource() へ抽出（VR-5-C 参照） */
        /* QA-02: 底本に無い節（翻訳にのみ存在）を読み方モードでも表示する */
        const _missingTexts = await _fetchMissingVerseTexts(book, ch, _colA.kind, elData);
        const resolvedJpData = _getVerseSource(_colA, jpData, elData, _missingTexts);
        if (!resolvedJpData) throw new Error('Not found');

        /* VR-5-E-1: render() 入口を columns[] ベースへ移行（columns[i] = { colMode, jpData }） */
        const columns = [
            { colMode: _colA, jpData: resolvedJpData },
            { colMode: _colB, jpData: jpDataB },
        ];
        /* 連続した章移動では、後から完了した古い fetch が新しい章を上書きしないようにする。 */
        if (renderToken !== _renderCurrentPageToken) return false;
        /* #100：ここから先は最新の世代だけ。render() と StudyPanel／節ビュー（study-panel.js・mobile-verse-view.js）が読む値を確定する */
        if (elData && elData.length) _jaSegIndexTokens(book, ch, elData);
        _sdChapterDataForRender = sdData;
        _missingVerseTextsForRender = _missingTexts;   /* QA-02 の経路（底本に無い節）も同じ値をそのまま渡す */
        render(columns, elData, hasGreek && elData.length > 0);
        if (greekFetchFailed) _showGreekFetchNotice();
        document.getElementById('active-v').innerText = "";
        syncUrlState();
        _applyHighlights();
        return true;

    } catch (err) {
        if (renderToken !== _renderCurrentPageToken) return false;
        /* #553：オフラインで端末に無い章なら、接続が必要な旨（データが無いわけではない） */
        document.getElementById('bible-text-area').innerHTML = (typeof _isOfflineNow === 'function' && _isOfflineNow())
            ? _offlineChapterNoticeHTML()
            : `<p style="color:red">データが見つかりません。</p>`;
        return false;
    } finally {
        /* 古いリクエストの完了では、新しい章のローディング表示を解除しない */
        if (renderToken === _renderCurrentPageToken) {
            document.body.classList.remove('chapter-navigation-loading');
            /* 初回スプラッシュがまだ出ていれば最低表示つきで終える */
            if (typeof _finishFirstLoadSplash === 'function') _finishFirstLoadSplash();
            else document.body.classList.remove('app-first-load');
        }
    }
}

/* ══════════════════════════════════════════
   モバイル比較モード：1節ナビゲーション
   ══════════════════════════════════════════ */
let _mobileVerseList = [];   // { book, chapter, vnum } の配列（Phase 3-7-F: 章識別追加）
let _mobileVerseIdx  = 0;    // 現在表示中のインデックス

function _mobileCompareSetup() {
    if (window.innerWidth > 768) return;
    const area = document.getElementById('main-reading-area');
    if (!area || !area.classList.contains('compare-mode')) return;

    // 節リストを mobile-verse-group から収集（Phase 3-7-F: book/chapter/vnum で章識別）
    const groups = area.querySelectorAll('#bible-text-area .mobile-verse-group[data-vnum]');
    _mobileVerseList = Array.from(groups).map(g => ({
        book:    g.dataset.book    || '',
        chapter: g.dataset.chapter || '',
        vnum:    g.dataset.vnum    || '',
    }));
    if (_mobileVerseList.length === 0) return;

    _mobileVerseIdx = 0;
    _mobileVerseApply();

    const nav = document.getElementById('mobile-verse-nav');
    if (nav) nav.style.display = 'flex';
}

function _mobileVerseApply() {
    const area = document.getElementById('main-reading-area');
    if (!area) return;
    const cur = _mobileVerseList[_mobileVerseIdx];

    /* Phase 3-7-F: book + chapter + vnum の三つ組で対象を特定する。
       同じ節番号が異なる章に存在しても別章の節を誤選択しない。 */
    area.querySelectorAll('#bible-text-area .mobile-verse-group[data-vnum]').forEach(g => {
        const match = cur &&
            g.dataset.book    === cur.book &&
            g.dataset.chapter === cur.chapter &&
            g.dataset.vnum    === cur.vnum;
        g.style.display = match ? '' : 'none';
    });

    // ナビ表示を更新
    const numEl = document.getElementById('mvn-verse-num');
    if (numEl) numEl.textContent = cur ? cur.vnum : '';
    const prev = document.getElementById('mvn-prev');
    const next = document.getElementById('mvn-next');
    if (prev) prev.disabled = _mobileVerseIdx === 0;
    if (next) next.disabled = _mobileVerseIdx === _mobileVerseList.length - 1;

    // 先頭にスクロール
    const mainArea = document.getElementById('main-reading-area');
    if (mainArea) mainArea.scrollTop = 0;
}

function _mobileVerseNav(delta) {
    const next = _mobileVerseIdx + delta;
    if (next < 0 || next >= _mobileVerseList.length) return;
    _mobileVerseIdx = next;
    _mobileVerseApply();
}

function _mobileCompareTeardown() {
    const nav = document.getElementById('mobile-verse-nav');
    if (nav) nav.style.display = 'none';
    const area = document.getElementById('main-reading-area');
    if (area) area.querySelectorAll('#bible-text-area .mobile-verse-group').forEach(g => {
        g.style.display = '';
    });
    _mobileVerseList = [];
}

function _syncStudyVerseNav() {
    const nav = document.getElementById('study-verse-nav');
    const panel = document.getElementById('bottom-depth-panel');
    if (!nav || !panel) return;
    /* アプリのモバイルレイアウト基準（900px）に統一。word詳細だけを除外する。 */
    const mobileVerseView = document.getElementById('mobile-verse-view');
    /* MVV は z-index:200 で DepthPanel(z-index:150) 全体を覆う。
       節ナビも MVV 内に置き、実際に前面に出ている画面の open 状態で判定する。 */
    const wordDrawer = document.getElementById('wlv-detail-drawer');
    const isWordDrawerOpen = !!wordDrawer && wordDrawer.classList.contains('visible');
    const visible = window.innerWidth <= 768
        && !!mobileVerseView
        && mobileVerseView.classList.contains('open')
        && _panelContentMode !== 'word'
        && !isWordDrawerOpen;
    nav.classList.toggle('is-visible', visible);
    nav.style.setProperty('display', visible ? 'flex' : 'none', 'important');
    nav.style.setProperty('visibility', visible ? 'visible' : 'hidden', 'important');
    nav.style.setProperty('opacity', visible ? '1' : '0', 'important');
    nav.style.setProperty('pointer-events', visible ? 'auto' : 'none', 'important');
    /* nav は前面に出ている Mobile Verse View 内で画面右下に固定する。 */
    nav.style.setProperty('position', 'absolute', 'important');
    nav.style.setProperty('right', 'max(16px, env(safe-area-inset-right, 0px))', 'important');
    nav.style.setProperty('bottom', 'max(18px, env(safe-area-inset-bottom, 0px))', 'important');
    nav.style.setProperty('z-index', '1000', 'important');
}

function _navigateVerse(delta) {
    /* 現在の章の次の節ブロックを探してスクロール */
    const selectedBlocks = document.querySelectorAll('.verse-block.selected');
    let currentVNum = null;
    if (selectedBlocks.length > 0) {
        const vNumEl = selectedBlocks[0].querySelector('.v-num');
        if (vNumEl) currentVNum = parseInt(vNumEl.textContent.trim());
    }

    /* Phase 2A-4: 複数章が DOM にある場合に異なる章の同 vNum を誤選択しないよう、
       querySelectorAll を選択節の親 .chapter-block にスコープする。
       fallback: AppState.location の Focus Chapter → document（compare モード等）。 */
    let _navChBlock = null;
    if (selectedBlocks.length > 0) {
        _navChBlock = selectedBlocks[0].closest('.chapter-block') || null;
    }
    if (!_navChBlock) {
        const _nbk = AppState.location.book ? (AppState.location.book.key || '') : '';
        const _nch = AppState.location.chapter != null ? String(AppState.location.chapter) : '';
        if (_nbk && _nch) {
            _navChBlock = document.querySelector(`.chapter-block[data-book="${_nbk}"][data-chapter="${_nch}"]`);
        }
    }

    const allBlocks = (_navChBlock || document).querySelectorAll('.verse-pair-left, .verse-block:not(.verse-pair-left):not(.verse-pair-right)');
    const blockArr = Array.from(allBlocks);

    if (currentVNum !== null) {
        /* 現在の節の次を探す */
        let found = false;
        for (let i = 0; i < blockArr.length; i++) {
            const vEl = blockArr[i].querySelector('.v-num');
            if (!vEl) continue;
            const v = parseInt(vEl.textContent.trim());
            if (v === currentVNum + delta) {
                /* 節ブロックの既存クリック処理を通し、選択状態だけでなくStudyPanelの分析内容も更新する */
                blockArr[i].click();
                blockArr[i].scrollIntoView({ behavior: 'smooth', block: 'center' });
                found = true;
                break;
            }
        }
        if (!found) {
            /* 章末 → 次章へ遷移。章番号は scope block から直接読む（AppState.location より確実）。 */
            const _scopedCh = _navChBlock ? parseInt(_navChBlock.dataset.chapter, 10) : null;
            const _scopedBk = _navChBlock ? (_navChBlock.dataset.book || '') : '';
            const currentCh = (_scopedCh && !isNaN(_scopedCh)) ? _scopedCh : (AppState.location.chapter || 1);
            const nextCh    = currentCh + delta;
            const maxCh     = AppState.location.book ? AppState.location.book.ch : 999;
            if (nextCh >= 1 && nextCh <= maxCh) {
                /* Phase 2C-2: 隣章が DOM に存在する場合は scrollIntoView() で移動（フルリロード回避）。
                   AppState.location / URL / breadcrumb / title は Focus Chapter Observer が更新する。
                   隣章が DOM にない場合は従来の _navTo() にフォールバック。 */
                const _adjBk    = _scopedBk || (AppState.location.book ? AppState.location.book.key : '');
                const _adjBlock = _adjBk ? document.querySelector(
                    `.chapter-block[data-book="${_adjBk}"][data-chapter="${nextCh}"]`
                ) : null;
                if (_adjBlock) {
                    const _adjSel    = '.verse-pair-left, .verse-block:not(.verse-pair-left):not(.verse-pair-right)';
                    const _adjVerses = Array.from(_adjBlock.querySelectorAll(_adjSel));
                    const _adjTarget = delta > 0 ? _adjVerses[0] : _adjVerses[_adjVerses.length - 1];
                    if (_adjTarget) {
                        /* 隣章でも既存の節クリック処理を通して、選択節と分析内容を同期する */
                        _adjTarget.click();
                        _adjTarget.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    } else {
                        _navTo(AppState.location.book.key, nextCh); /* 対象節なし → fallback */
                    }
                } else {
                    _navTo(AppState.location.book.key, nextCh);
                }
            }
        }
    } else {
        /* 節未選択 → 3:17へスクロール */
        for (let i = 0; i < blockArr.length; i++) {
            const vEl = blockArr[i].querySelector('.v-num');
            if (vEl && parseInt(vEl.textContent.trim()) === 17) {
                blockArr[i].scrollIntoView({ behavior: 'smooth', block: 'center' });
                break;
            }
        }
    }
}


/* ══════════════════════════════════════════
   翻訳モード管理
   ══════════════════════════════════════════ */

/* 翻訳マスター定義・変数はスクリプト先頭で宣言済み（TDZ対策） */


/*
 * _elTokenVerse — Greekトークン w から verse 番号文字列を返す。
 * NTトークン（bible_data/nt）は w.verse フィールドを持つ。
 * LXXトークン（bible_data/lxx）は w.verse を持たないため、
 * w.ref（"BOOK CH:VERSE!TOKEN" 形式）からコロン〜感嘆符間を切り出す。
 * どちらでも verse が取れない場合は null を返す。
 */
function _elTokenVerse(w) {
    if (w.verse != null) return String(w.verse);
    if (w.ref) {
        const c = w.ref.indexOf(':');
        if (c !== -1) {
            const b = w.ref.indexOf('!', c);
            return b !== -1 ? w.ref.slice(c + 1, b) : w.ref.slice(c + 1);
        }
    }
    return null;
}

/* Abbott-Smith ポップアップを開く。
   lexemeId で _lexiconData を直接引く。headword 文字列検索は行わない。 */
async function _openEtymPopup(lexemeId) {
    const entry = _lexiconData?.[lexemeId];
    const form  = entry?.headword || '';
    const enUi  = !!(window.I18N && I18N.contentLang === 'en');
    const esUi  = !!(window.I18N && I18N.lang === 'es');
    const svUi  = !!(window.I18N && I18N.lang === 'sv');   /* #119 */
    const gloss = esUi ? ((typeof _esShortGloss === 'function' ? _esShortGloss(lexemeId) : null) || '')
                : svUi ? ((typeof _svShortGloss === 'function' ? _svShortGloss(lexemeId) : null) || '')
                : enUi ? (entry?.gloss || '') : (entry?.gloss_ja || '');
    let   desc  = entry?.abbottSmith || '';
    const digits = lexemeId ? lexemeId.replace(/^grc:G/i, '') : '';
    const inNtsdb = await ntsdbHasEntry(lexemeId);   /* #429: NTSDB 収録語は Abbott-Smith 本文を出さず語のページへ */
    if (inNtsdb) {
        desc = '';
    } else if (enUi || esUi || svUi) {
        /* 非日本語UI: 本文は Abbott-Smith 原文（description_en） */
        if (digits) {
            await loadDict(digits);
            desc = (esUi && abbottSmithDict?.[digits]?.descriptionEs) || (svUi && abbottSmithDict?.[digits]?.descriptionSv) || abbottSmithDict?.[digits]?.descriptionEn || desc;   /* #107: ES は descriptionEs 優先、#119: SV は descriptionSv 優先 */
        }
    } else if (!desc && lexemeId) {
        await loadDict(digits);
        desc = abbottSmithDict?.[digits]?.description || '';
    }
    const bd = document.getElementById('rn-etym-backdrop');
    if (!bd) return;
    document.getElementById('rn-etym-modal-gr').textContent = form;
    document.getElementById('rn-etym-modal-ja').textContent = gloss;
    const bodyEl = document.getElementById('rn-etym-modal-body');
    bodyEl.innerHTML = inNtsdb
        ? ntsdbWordLinkHTML(lexemeId)
        : desc
        ? `<div class="rn-etym-as-label">Abbott-Smith</div>${_escH(desc).replace(/\n/g, '<br>')}`
        : '<span class="rn-etym-empty">' + _T('panel.noAbbottData', 'Abbott-Smithデータなし') + '</span>';
    bd.classList.add('open');
}

let _refPopupToken = 0;   /* #100：最後に開いた参照ポップアップだけが表示を確定する */
async function _openRefPopup(book, ch, verse, href) {
    const popupToken = ++_refPopupToken;
    const bd = document.getElementById('rn-ref-backdrop');
    if (!bd) { if (href) location.href = href; return; }
    const titleEl = document.getElementById('rn-ref-modal-title');
    const bodyEl  = document.getElementById('rn-ref-modal-body');
    if (titleEl) titleEl.textContent = _refTitle(book, ch, verse);
    const actionsHtml = `<div class="rn-ref-actions"><a class="rn-ref-open-btn app-btn app-btn--primary" href="${_escH(href || ('/' + book + '/' + ch + '/' + verse))}">${_T('ref.seeInText', '本文で見る')}</a></div>`;
    if (bodyEl) bodyEl.innerHTML = '<span class="rn-etym-empty">' + _T('ui.loading', '読み込み中…') + '</span>';
    bd.classList.add('open');

    const data = (typeof _loadBdChapter === 'function') ? await _loadBdChapter(book, ch) : null;
    if (!bd.classList.contains('open')) return; /* 読み込み中に閉じられた */
    if (popupToken !== _refPopupToken) return;  /* #100：読み込み中に別の箇所が開かれた */
    if (!Array.isArray(data)) {
        if (bodyEl) bodyEl.innerHTML = `<div class="rn-ref-note">${_T('ref.fetchFailed', 'この箇所の本文データを取得できませんでした。「本文で見る」から開いてください。')}</div>` + actionsHtml;
        return;
    }
    const toks = data.filter(t => String(t.chapter) === String(ch) && String(t.verse) === String(verse));
    if (!toks.length) {
        if (bodyEl) bodyEl.innerHTML = `<div class="rn-ref-note">${_T('ref.fetchFailed', 'この箇所の本文データを取得できませんでした。「本文で見る」から開いてください。')}</div>` + actionsHtml;
        return;
    }
    const curId = (typeof AppState !== 'undefined' && AppState.inspect && AppState.inspect.data)
        ? (AppState.inspect.data.lemmaId || _resolveLemmaId(AppState.inspect.data.strong))
        : null;
    const hits = curId ? toks.filter(t => t.lemmaId === curId) : [];
    const hitSet = new Set(hits);
    const verseHtml = toks.map(t => {
        const txt = _escH(t.text || '') + _escH(t.after || '');
        return hitSet.has(t) ? `<span class="rn-ref-hl">${txt}</span>` : txt;
    }).join(' ');
    let wordHtml = '';
    if (curId && hits.length) {
        const t = hits[0];
        const entry = (typeof _lexiconData !== 'undefined' && _lexiconData) ? _lexiconData[curId] : null;
        const headword = t.lemma || (entry && entry.headword) || '';
        const own      = _entryForLemma(entry, t.lemma);   /* 同じ番号の別の語は、語ごとの短い意味（#844） */
        const glossJa  = (own && own.gloss_ja) || (entry && entry.gloss_ja) || '';
        const glossEn  = (own && own.gloss) || (entry && entry.gloss) || '';
        const formJa   = _refFormJa(t);
        const rows = [];
        if (headword) rows.push(`<div class="rn-ref-word-row"><dt>${_T('ref.lemma', '見出し語')}</dt><dd><span class="rn-ref-gr">${_escH(headword)}</span>${(window.I18N && I18N.lang === 'es') ? (((typeof _esShortGloss === 'function' ? _esShortGloss(curId) : null)) ? ' (' + _escH(_esShortGloss(curId)) + ')' : '') : (window.I18N && I18N.lang === 'sv') ? (((typeof _svShortGloss === 'function' ? _svShortGloss(curId) : null)) ? ' (' + _escH(_svShortGloss(curId)) + ')' : '') : (window.I18N && I18N.contentLang === 'en') ? (glossEn ? ' (' + _escH(glossEn) + ')' : '') : (glossJa ? '（' + _escH(glossJa) + '）' : '')}</dd></div>`);
        if (t.class)  rows.push(`<div class="rn-ref-word-row"><dt>${_T('morph.pos', '品詞')}</dt><dd>${_escH((t.class === 'noun' && t.type === 'proper') ? _T('morph.properNoun', '固有名詞') : (_refForm().pos[t.class] || t.class))}</dd></div>`);
        rows.push(`<div class="rn-ref-word-row"><dt>${_T('ref.form', '形')}</dt><dd><span class="rn-ref-gr">${_escH(t.text || '')}</span>${formJa ? '（' + _escH(formJa) + '）' : ''}</dd></div>`);
        /* #155: 非日本語UIの出典なし語は、日本語（EN）/ 空（ES）ではなくギリシャ語形（#103 と同じ規則） */
        const _meanGloss = _glossSidecarFor(t) || ((typeof _uiShortGloss === 'function' ? _uiShortGloss(t.lemmaId, t.lemma) : null)) || _noSourceGreekMeaning(t) || ((window.I18N && (I18N.lang === 'es' || I18N.lang === 'sv')) ? '' : t.japanese);
        if (_meanGloss) rows.push(`<div class="rn-ref-word-row"><dt>${_T('ref.meaning', '意味')}</dt><dd>${_escH(_meanGloss)}</dd></div>`);
        wordHtml = `<div class="rn-ref-word-label">${_T('ref.wordInContext', 'この箇所での単語の説明')}</div><dl class="rn-ref-word-rows">${rows.join('')}</dl>`
            + (hits.length > 1 ? ((window.I18N && I18N.lang === 'sv')
                ? `<div class="rn-ref-note">Den här versen innehåller samma ord ${hits.length - 1} gång${hits.length - 1 === 1 ? '' : 'er'} till (markerat).</div>`
                : (window.I18N && I18N.lang === 'es')
                ? `<div class="rn-ref-note">Este versículo contiene la misma palabra ${hits.length - 1} ${hits.length - 1 === 1 ? 'vez' : 'veces'} más (resaltada).</div>`
                : (window.I18N && I18N.contentLang === 'en')
                ? `<div class="rn-ref-note">This verse contains the same word ${hits.length - 1} more time(s) (highlighted).</div>`
                : `<div class="rn-ref-note">この節には他に${hits.length - 1}回、同じ語が出てきます（強調表示）。</div>`) : '');
    } else if (curId) {
        wordHtml = `<div class="rn-ref-note">${_T('ref.lemmaNotUsed', 'この箇所では見出し語そのものは使われていません。')}</div>`;
    }
    if (bodyEl) bodyEl.innerHTML = `<div class="rn-ref-verse">${verseHtml}</div>` + wordHtml + actionsHtml;
}
