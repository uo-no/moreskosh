/**
 * onboarding.js — 静かなオンボーディング（CSS統合版）
 * CSSをJS内で動的注入。このファイル1つで完結。
 *
 * 改訂履歴
 *  Rev.1  初回30秒を純粋な発見体験に：レベル/目的質問削除、バナー2.5秒化、
 *          ヒント1文化、UI同時表示禁止、ob-hint トースト化、CTA安全化
 *  Rev.2  触って理解するUX：ヒントレイヤー下部トースト統一、ValueSummary体験接続化、
 *          Flow CTA ボタン化、EmptyState超短文化、「読めなくても大丈夫」追加
 *  Rev.3  また開きたくなる設計：2回目訪問OB、WordInsight後で読む保存、
 *          Flow体験強化、神学安全性免責、専門用語レイヤー構造整理
 *  Rev.4  JOH 3:16 onboarding追加：ROM完了後にJHN3へ継続。
 *          「知っている節が深く読める」体験。οὕτωςpulse→prose→compare補助→Flow→完了。
 *  Rev.5  モバイルオンボーディング修正：Compare排除・Flow単独体験化。
 *          STEP4のActivateFlowCompare/forceShowCompareOnMobileをopenFlowTabに変更。
 *          STEP6のDOMターゲットをverse-pair-rightから#word-list-view .wlv-chipに変更。
 *          onFlowTabOpenedのGAR17_CLICKEDガードを削除。
 *  Rev.9  モバイルStudyPanel・章ビュー3箇所でチップが光らないバグ修正：
 *          ob-pulse アニメーションを box-shadow → outline + background パルスに変更。
 *          box-shadow は will-change:transform のコンポジットレイヤーでクリップされ
 *          かつ白背景上で background:white が不可視だったため。
 *          _pulseGarInFlow の4秒タイムアウト廃止 → _cancelPulse() まで永続発光。
 *          _cancelPulse に querySelectorAll('.ob-pulse') の全消しを追加。
 *          _attachPulseToGar のフォールバックに text === 'for' 完全一致条件を追加。
 *          data-* 属性なし・英語テキストのみの環境でも γάρ チップが光るようになった。
 *          口語訳スタート→読解フロー移行バグ修正：
 *          _closeMobileStudyPanelAndGoFlow のパネル閉鎖検知を #app.mobile-study-open に修正。
 *          _goToStep(FLOW) 直呼び→AppBridge.openFlowTab() 経由に変更し実際の画面切り替えを保証。
 *          読解フロースタート→onFlowTabOpened 誤発火バグ修正：
 *          transA=FLOW 起動時に render()→_setFlowInjection('flow')→onFlowTabOpened() が
 *          onPageRendered() より先に呼ばれ FLOW ステップへ飛ぶ問題を、
 *          onboardingStep>=1 ガードで抑止。
 */

(function () {
    'use strict';

    /* ── ガイド文字列 ── */
    var _OB_EN = {
        step1Title: "There are connections in the text that are hard to see in translation.",
        step2Title: "Here too, a \"because\" was hidden in the original.",
        gar_title: "γάρ (gár) gives a reason — it means \"for\" or \"because.\"",
        flowTitle: "In Flow mode, you can follow how the words connect.",
        joh_welcome: "Let's read John 3:16 in the flow of the original language.",
        joh_another: "Here, another word is highlighted.",
        joh_houtos: "\"Thus\" (οὕτως) continues forward into the sentence.",
        joh_compare: "You can also see how translations differ.",
        joh_flow2: "Let's follow the flow in the original word order.",
        joh_complete: "The connections you see today will deepen each time you read.",
        second_body: "Last time you tapped a word. Today, let's see the flow of the word order.",
        flowBtn: "See Flow →",
        laterBtn: "Later",
        greek_q: "Have you studied Greek before?",
        how_q: "How do you read?",
        tapWord: "Tap any word that interests you.",
        tapVerseMobile: "← Tap a verse in the text.",
        tapVerseDesktop: "↖ Tap a verse to see its words.",
        tapVerseHint: "Tap a verse to open the word list.",
        disclaimer: "This is one way to read.",
        saveLater: "Save for later ＋",
        saved: "Saved ✓",
        gotIt: "Did you get a feel for reading in the original language?",
        nextVerse: "Next verse →",
        exploreFreely: "Explore freely",
        otherChapters: "You can read other chapters the same way.",

        /* body strings */
        body_tap_glow:   "Tap the highlighted word.",
        body_step3:      "In the original, a small word keeps the sentence going. Let’s see it in the next verse too.",
        body_step4:      "The sentence builds reason on reason. In the original, that flow is easier to follow.",
        body_tap_glow2:  "Tap the highlighted word again.",
        body_jhn_intro:  "John 3:16 reads the same way.",
        body_jhn_welcome:"A verse you know may look different.",
        body_jhn_tap:    "Tap it.",
        body_jhn_word:   "What was loved is then written out in what follows.",
        body_jhn_compare:"Seeing the original makes it easier to see what each translation emphasizes.",
        body_jhn_flow:   "Try following how the words connect.",
        body_level:      "We’ll adjust the depth of reading.",
        body_purpose:    "We’ll adjust toward how you use it.",

        /* action button text */
        nextVerseBtn:    "Next verse",
        flowSeeBtn:      "See the word flow →",
        keepReadingBtn:  "Keep reading",
        seeJohn316Btn:   "See it in John 3:16",
        openVerse316Btn: "Open John 3:16",
        skipBtn:         "Not now",
        compareBtn:      "Compare translations",
        readAsIsBtn:     "Continue reading",
        seeFlowBtn:      "See the flow",
        gotItBtn:        "Got it",

        /* level / purpose choices */
        levelBeginnerBtn:   "First time",
        levelExpBtn:        "Some experience",
        purposePersonalBtn: "Reading on my own",
        purposeSermonBtn:   "Worship / sermon prep",
        purposeStudyBtn:    "Learning Greek",

        /* flow hint */
        flowHint: "Sentences connect and flow. In the original, conjunctions like “for” and “because” carry the conversation forward. Try tapping other connectors too."
    };

    /* SV（スウェーデン語）。JA 原文を源とし EN を参照。キーは _OB_EN と同一 */
    var _OB_SV = {
        step1Title: "Det finns sammanhang i texten som är svåra att se i en översättning.",
        step2Title: "Också här fanns ett ”därför att” dolt i grundtexten.",
        gar_title: "γάρ (gár) anger ett skäl – det betyder ”ty” eller ”därför att”.",
        flowTitle: "I Flow-läget kan du följa hur orden hänger ihop.",
        joh_welcome: "Låt oss läsa Joh 3:16 i grundspråkets flöde.",
        joh_another: "Här lyser ytterligare ett ord.",
        joh_houtos: "”Så” (οὕτως) fortsätter framåt in i meningen.",
        joh_compare: "Du kan också se hur översättningarna skiljer sig åt.",
        joh_flow2: "Låt oss följa flödet i grundtextens ordföljd.",
        joh_complete: "Sammanhangen du ser i dag blir fler för varje gång du läser.",
        second_body: "Förra gången tryckte du på ett ord. I dag ska vi se flödet i ordföljden.",
        flowBtn: "Se Flow →",
        laterBtn: "Senare",
        greek_q: "Har du studerat grekiska tidigare?",
        how_q: "Hur läser du?",
        tapWord: "Tryck på ett ord som du är nyfiken på.",
        tapVerseMobile: "← Tryck på en vers i texten.",
        tapVerseDesktop: "↖ Tryck på en vers för att se dess ord.",
        tapVerseHint: "Tryck på en vers för att öppna ordlistan.",
        disclaimer: "Detta är ett sätt att läsa.",
        saveLater: "Spara till senare ＋",
        saved: "Sparat ✓",
        gotIt: "Fick du en känsla för att läsa på grundspråket?",
        nextVerse: "Nästa vers →",
        exploreFreely: "Utforska fritt",
        otherChapters: "Du kan läsa andra kapitel på samma sätt.",

        /* body strings */
        body_tap_glow:   "Tryck på det markerade ordet.",
        body_step3:      "I grundtexten håller ett litet ord meningen igång. Låt oss se det i nästa vers också.",
        body_step4:      "Meningen bygger skäl på skäl. I grundtexten är det flödet lättare att följa.",
        body_tap_glow2:  "Tryck på det markerade ordet igen.",
        body_jhn_intro:  "Joh 3:16 läses på samma sätt.",
        body_jhn_welcome:"En vers du känner kan se annorlunda ut.",
        body_jhn_tap:    "Tryck på det.",
        body_jhn_word:   "Det som blev älskat beskrivs sedan i det som följer.",
        body_jhn_compare:"När du ser grundtexten blir det lättare att se vad varje översättning betonar.",
        body_jhn_flow:   "Försök följa hur orden hänger ihop.",
        body_level:      "Vi anpassar djupet i läsningen.",
        body_purpose:    "Vi anpassar efter hur du använder appen.",

        /* action button text */
        nextVerseBtn:    "Nästa vers",
        flowSeeBtn:      "Se ordens flöde →",
        keepReadingBtn:  "Fortsätt läsa",
        seeJohn316Btn:   "Se det i Joh 3:16",
        openVerse316Btn: "Öppna Joh 3:16",
        skipBtn:         "Inte nu",
        compareBtn:      "Jämför översättningar",
        readAsIsBtn:     "Fortsätt läsa",
        seeFlowBtn:      "Se flödet",
        gotItBtn:        "Uppfattat",

        /* level / purpose choices */
        levelBeginnerBtn:   "Första gången",
        levelExpBtn:        "Lite erfarenhet",
        purposePersonalBtn: "Läser på egen hand",
        purposeSermonBtn:   "Gudstjänst / predikoförberedelse",
        purposeStudyBtn:    "Lär mig grekiska",

        /* flow hint */
        flowHint: "Meningar hänger ihop och flyter. I grundtexten för konjunktioner som ”ty” och ”därför att” samtalet framåt. Prova att trycka på andra bindeord också."
    };

    /* EN 用ヘルパー */
    function _obT(key, ja) {
        if (window.I18N && I18N.lang === 'sv' && _OB_SV[key]) { return _OB_SV[key]; }
        return (window.I18N && I18N.contentLang === 'en' && _OB_EN[key]) ? _OB_EN[key] : ja;
    }

    /* ══════════════════════════════════════════════════
       CSS 注入
       ══════════════════════════════════════════════════ */
    const _css = `
.ob-hint {
    position: fixed;
    z-index: 9000;
    pointer-events: none;
    user-select: none;
    background: rgba(29,29,31,0.78);
    border-radius: 20px;
    padding: 7px 16px;
    max-width: min(260px, 86vw);
    font-family: 'Noto Serif JP', 'Georgia', serif;
    font-size: 0.76rem;
    font-weight: 500;
    line-height: 1.5;
    letter-spacing: 0.01em;
    color: rgba(255,255,255,0.92);
    opacity: 0;
    transform: translateY(4px);
    transition: opacity 0.35s cubic-bezier(0.4,0,0.2,1),
                transform 0.35s cubic-bezier(0.4,0,0.2,1);
}
.ob-hint.ob-hint--visible {
    opacity: 1;
    transform: translateY(0);
}
.ob-hint.ob-hint--fade {
    opacity: 0;
    transform: translateY(-3px);
}
.ob-hint--bottom-center {
    left: 50%;
    transform: translateX(-50%) translateY(4px);
}
.ob-hint--bottom-center.ob-hint--visible {
    transform: translateX(-50%) translateY(0);
}
.ob-hint--bottom-center.ob-hint--fade {
    transform: translateX(-50%) translateY(-3px);
}
/* Rev.9: box-shadow spread グロー → outline + background パルスに変更。
   理由①: will-change:transform の StudyPanel コンポジットレイヤーで
           box-shadow がクリップされ視認できなかった。
   理由②: 白背景パネル上で background:rgba(255,255,255,1) が透明と同化し見えなかった。
   outline は別レイヤーに描画されクリップされず、background の濃淡パルスで
   どの背景色の上でも視認できるようにする。 */
@keyframes ob-pulse-gentle {
    0%   { background: rgba(90,110,130,0.00);
           outline: 2px solid rgba(90,110,130,0.00);
           outline-offset: 0px; }
    35%  { background: rgba(90,110,130,0.13);
           outline: 2px solid rgba(90,110,130,0.55);
           outline-offset: 3px; }
    100% { background: rgba(90,110,130,0.00);
           outline: 2px solid rgba(90,110,130,0.00);
           outline-offset: 0px; }
}
.ob-pulse {
    animation: ob-pulse-gentle 2.2s ease-in-out 0.2s infinite;
    animation-fill-mode: both;
    /* RF-3: !important を除去。パルス対象（.wlv-chip / .word-card / .ja-seg 等）は
       自身のルールでも cursor:pointer で、それ以外（.verse-block 等）には競合する
       cursor ルールが無く、本スタイルシートは head の最後に注入され同詳細度の
       競合にも勝つため、計算値は変わらない。 */
    cursor: pointer;
    text-decoration-line: underline;
    text-decoration-color: rgba(90,110,130,0.80);
    text-decoration-thickness: 2px;
    text-underline-offset: 3px;
    transition: text-decoration-color 0.2s;
}
.ob-flow-hint {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    margin: 0 16px 16px;
    padding: 11px 14px;
    border-radius: 10px;
    background: rgba(245,245,247,0.80);
    border: 0.5px solid rgba(0,0,0,0.07);
    font-family: 'Noto Serif JP', 'Georgia', serif;
    font-size: 0.75rem;
    line-height: 1.65;
    color: rgba(29,29,31,0.72);
    letter-spacing: 0.01em;
    opacity: 0;
    transition: opacity 0.5s ease;
    pointer-events: none;
}
.ob-flow-hint.ob-flow-hint--visible { opacity: 1; }
.ob-flow-hint-icon {
    font-size: 0.9rem;
    opacity: 0.45;
    flex-shrink: 0;
    margin-top: 1px;
}
.ob-mobile-hint {
    position: fixed;
    bottom: calc(env(safe-area-inset-bottom, 16px) + 72px);
    left: 50%;
    transform: translateX(-50%) translateY(6px);
    z-index: 9100;
    pointer-events: none;
    background: rgba(255,255,255,0.98);
    border: 1px solid rgba(90,110,130,0.20);
    border-radius: 20px;
    box-shadow: 0 6px 28px rgba(0,0,0,0.14), 0 1px 4px rgba(0,0,0,0.08);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    padding: 12px 22px;
    max-width: min(300px, 86vw);
    width: max-content;
    font-family: 'Noto Serif JP', 'Georgia', serif;
    font-size: 0.82rem;
    font-weight: 500;
    color: rgba(29,29,31,0.88);
    letter-spacing: 0.01em;
    text-align: center;
    line-height: 1.65;
    opacity: 0;
    transition: opacity 0.45s ease,
                transform 0.45s cubic-bezier(0.4,0,0.2,1);
}
.ob-mobile-hint--visible {
    opacity: 1;
    transform: translateX(-50%) translateY(0);
}

/* ── フォーカスオーバーレイ（光る語だけ押せる状態） ── */
.ob-focus-panel {
    position: fixed;
    z-index: 8000;
    background: rgba(0, 0, 0, 0.38);
    pointer-events: all;
    transition: opacity 0.35s ease;
}
.ob-focus-ring {
    position: fixed;
    z-index: 8001;
    border-radius: 8px;
    outline: 2px solid rgba(90, 110, 130, 0.55);
    pointer-events: none;
    transition: opacity 0.35s ease;
}
/* ─────────────────────────────
   Unified Onboarding Card
───────────────────────────── */
#ob-value-summary {
    position: fixed;
    left: 50%;
    bottom: calc(env(safe-area-inset-bottom, 16px) + 84px);
    transform: translateX(-50%) translateY(8px);
    z-index: 9200;
    width: min(360px, 92vw);
    background: rgba(255,255,255,0.98);
    border: 1px solid rgba(90,110,130,0.18);
    border-radius: 20px;
    box-shadow: 0 10px 36px rgba(0,0,0,0.14);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    padding: 22px;
    font-family: 'Noto Serif JP', 'Georgia', serif;
    opacity: 0;
    transition:
        opacity .35s ease,
        transform .35s cubic-bezier(0.4,0,0.2,1);
}

#ob-value-summary.ob-visible {
    opacity: 1;
    transform: translateX(-50%) translateY(0);
}

.ob-card-title {
    font-size: .95rem;
    font-weight: 700;
    line-height: 1.5;
    color: rgba(29,29,31,.92);
    margin-bottom: 10px;
    letter-spacing: .01em;
}

.ob-card-body {
    font-size: .82rem;
    line-height: 1.85;
    color: rgba(29,29,31,.72);
    letter-spacing: .01em;
}

.ob-card-actions {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 18px;
}

.ob-btn {
    min-height: 46px;
    border: none;
    border-radius: 12px;
    background: rgba(90,110,130,.10);
    color: rgba(29,29,31,.88);
    font-family: 'Noto Serif JP', 'Georgia', serif;
    font-size: .82rem;
    font-weight: 600;
    letter-spacing: .01em;
    cursor: pointer;
    transition:
        background .18s ease,
        transform .12s ease;
}

.ob-btn:hover {
    background: rgba(90,110,130,.16);
}

.ob-btn:active {
    transform: scale(.98);
}

.ob-text-btn {
    border: none;
    background: transparent;
    color: rgba(29,29,31,.45);
    font-family: 'Noto Serif JP', 'Georgia', serif;
    font-size: .72rem;
    cursor: pointer;
}

/* ── TASK 8: 非同期待機インジケーター ── */
@keyframes ob-loading-dots {
    0%, 100% { opacity: 0.2; }
    50%       { opacity: 0.7; }
}
#ob-flow-loading {
    animation: ob-loading-dots 1.4s ease-in-out infinite;
}
`;

    (function _injectCSS() {
        const style = document.createElement('style');
        style.id = 'ob-styles';
        style.textContent = _css;
        if (document.head) {
            document.head.appendChild(style);
        } else {
            document.addEventListener('DOMContentLoaded', function () {
                document.head.appendChild(style);
            });
        }
    })();

    /* ── 定数 ─────────────────────────────────────────── */
    const STORAGE_KEY          = 'app_onboarding';
    const HINT_AUTO_DISMISS_MS = 5000;
    const PULSE_DELAY_MS       = 1800;
    const ONBOARDING_VERSE     = { book: 'ROM', chapter: 1, verse: 16 }; // 固定聖句

    const OB_STEP = {
        WELCOME:              'welcome',              // STEP1: 16節パルス
        VERSE16_GAR:          'verse16_gar',          // STEP2: 16節γάρパルス
        GAR16_CLICKED:        'gar16_clicked',        // STEP3: γάρ押下演出→続きボタン
        VERSE17_GAR:          'verse17_gar',          // STEP4: 17節γάρパルス
        GAR17_CLICKED:        'gar17_clicked',        // STEP5: γάρ押下演出→流れボタン
        FLOW:                 'flow',                 // STEP6: Flow表示
        COMPLETE:             'complete',             // 既存互換（alias）
        // ── JOH 3:16 onboarding ──
        JOHN316_READING:      'john316_reading',      // JOH-1: 読む時間（3.5秒自動）
        JOHN316_HOUTOS:       'john316_houtos',       // JOH-2: οὕτωςパルス
        JOHN316_WORD_CLICKED: 'john316_word_clicked', // JOH-3: prose + compare CTA
        JOHN316_COMPARE:      'john316_compare',      // JOH-4: compare補助
        JOHN316_FLOW:         'john316_flow',         // JOH-5: 愛→御子→信じる者→命
        FINAL_COMPLETE:       'final_complete',       // 全onboarding完了
    };
    
    /* ── 状態のデフォルト ────────────────────────────── */
    const DEFAULT_STATE = {
        currentStep:            OB_STEP.WELCOME,
        firstLaunch:            true,
        wordClicked:            false,
        openedStudy:            false,
        flowSeen:               false,
        mobileStudySeen:        false,
        onboardingStep:         0,
        wordsClickedCount:      0,
        onboardingComplete:     false,
        onboardingSkipped:      false,
        experiencedReader:      false,
        levelAsked:             false,
        achievedFirstWord:      false,
        achievedFirstCompare:   false,
        achievedFirstFlow:      false,
        purposeAsked:           false,
        purpose:                null,
        visitCount:             0,
        returnNudgeSeen:        false,
        // 新フロー用
        verse16Opened:          false, // 16節を開いた
        gar16Clicked:           false, // 16節γάρを押した
        verse17Opened:          false, // 17節を開いた
        gar17Clicked:           false, // 17節γάρを押した
        // ── JOH 3:16 onboarding ──
        john316ReadingSeen:     false,
        john316WordClicked:     false,
        john316CompareSeen:     false,
        john316FlowSeen:        false,
    };

    let _state             = null;
    let _hintTimer         = null;
    let _readingStepTimer  = null;   // JOHN316_READING 自動進行タイマー
    let _pulseEl           = null;
    let _activeHintEl      = null;
    let _currentHintId     = null;
    let _isProcessingClick = false;
    let _lastClickedEl     = null;
    let _cardRepositionCleaner = null; // cleanup fn for near-anchor card repositioning

    /* ── 状態管理（Public APIより先に定義） ─────────── */
    function _loadState() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return { ...DEFAULT_STATE };
            return Object.assign({ ...DEFAULT_STATE }, JSON.parse(raw));
        } catch (_) { return { ...DEFAULT_STATE }; }
    }

    function _saveState() {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(_state)); }
        catch (_) {}
    }

    /* ── オンボーディング起動ゲート（自由閲覧優先） ────────
       初回訪問は自由閲覧を既定とし、オンボーディングは
       「明示要求（resetAndReload）」または「進行中セッション」の
       ときのみ動作する。真の初回訪問では自動起動・強制移動・演出を一切行わない。
       ※ 既存のステップ機構は削除せず保全する（無効化＝ゲートで止めるだけ。rollback 可）。 */
    const ONBOARDING_REQUEST_KEY = 'app_onboarding_request';
    /* #539 案内の一本化：このツアーは使い方ガイド（app/ui/guide-mode.js）へ吸収し、停止した。
       起動経路（「使い方」ページのボタン → resetAndReload）は全言語で外してあり、
       ここでも明示要求・進行中セッションのどちらでも動作しないように止める。
       ステップ機構のコードは削除せず保全する（このフラグを false に戻せば元に戻る）。 */
    const TOUR_RETIRED = true;
    if (TOUR_RETIRED) {
        try { sessionStorage.removeItem(ONBOARDING_REQUEST_KEY); } catch (_) {}
    }
    function _isOnboardingRequested() {
        if (TOUR_RETIRED) return false;
        try { return sessionStorage.getItem(ONBOARDING_REQUEST_KEY) === '1'; }
        catch (_) { return false; }
    }
    function _isOnboardingActive() {
        if (TOUR_RETIRED) return false;
        if (!_state) return false;
        if (_state.onboardingComplete || _state.onboardingSkipped) return false;
        return _isOnboardingRequested() || (_state.onboardingStep >= 1);
    }

    /* ── 即時初期化（Public APIが呼ばれる前に完了させる） */
    try {
        const _raw = localStorage.getItem(STORAGE_KEY);
        _state = _loadState();

        if (!_raw) {
            // localStorageに記録なし＝真の初回訪問。firstLaunchをtrueのまま保持。
            _saveState();
        } else {
            // 2回目以降の訪問。firstLaunchをfalseに確定。
            _state.firstLaunch = false;
            // 未完了 & 途中離脱（step >= 1）→ step を 0 に戻して再スタート
            if (!_state.onboardingComplete && !_state.onboardingSkipped && _state.onboardingStep >= 1) {
                _state.onboardingStep = 0;
                // Bug B fix: JOH フェーズ途中の場合は currentStep も READING へ同期リセット。
                // WELCOME に戻すと verse16Opened=true 等のフラグで再発火できず stuck になるため
                // READING が正しい値。_guardOnboardingUrl が JHN 3 へ誘導し直す。
                var _johMidSteps = [
                    OB_STEP.JOHN316_HOUTOS,
                    OB_STEP.JOHN316_WORD_CLICKED,
                    // COMPARE: onPageRendered に専用ハンドラあり → _obActivateCompare で直接復元可
                    // FLOW: Bug D ハンドラで直接再起動可 → READING への退行は不要
                ];
                if (_johMidSteps.indexOf(_state.currentStep) !== -1) {
                    _state.currentStep = OB_STEP.JOHN316_READING;
                }
            }
            _saveState();
        }
    } catch (e) {
        console.error('[AppOnboarding] init error:', e);
        _state = { ...DEFAULT_STATE };
    }

    /* ── オンボーディング未完了時のURLガード ──────────────
       stepに応じて ROM 1 または JHN 3 へ誘導する。
       ※ onboardingStep === 0 はオンボーディング未開始（または途中離脱後リセット）。
          この状態では通常自由閲覧を許可するが、JOH ステップが currentStep に残る場合は
          JHN 3 ガードを継続する（Bug B fix）。
    ───────────────────────────────────────────────── */
    (function _guardOnboardingUrl() {
        try {
            // 自由閲覧優先：明示要求 or 進行中セッションのときだけ強制移動する。
            // 真の初回訪問（未要求・未進行）では一切リダイレクトしない。
            if (!_isOnboardingActive()) return;
            if (_state.onboardingComplete || _state.onboardingSkipped) return;

            // JOH 3:16 onboarding steps は JHN 3 で動作する
            // Bug B fix: _isJhnStep を早期リターン判定より前に計算する
            var _jhnSteps = [
                OB_STEP.JOHN316_READING,
                OB_STEP.JOHN316_HOUTOS,
                OB_STEP.JOHN316_WORD_CLICKED,
                OB_STEP.JOHN316_COMPARE,
                OB_STEP.JOHN316_FLOW,
                OB_STEP.FINAL_COMPLETE,
            ];
            var _isJhnStep = _jhnSteps.indexOf(_state.currentStep) !== -1;

            // onboardingStep=0（途中離脱リセット後）は自由閲覧を許可するが、
            // JOH ステップが currentStep に残る場合は引き続き JHN 3 ガードを有効にする
            if (_state.onboardingStep === 0 && !_state.firstLaunch && !_isJhnStep) return;

            var p = new URLSearchParams(window.location.search);
            var book = p.get('book') || 'ROM';
            var ch   = p.get('ch')   || '1';

            if (_isJhnStep) {
                // JHN 3 以外ならリダイレクト
                if (book !== 'JHN' || ch !== '3') {
                    p.set('book', 'JHN');
                    p.set('ch', '3');
                    p.set('mode', 'single');
                    window.location.replace('?' + p.toString());
                }
                return;
            }

            // ROM onboarding steps は ROM 1 で動作する
            if (book !== 'ROM' || ch !== '1') {
                // ROM 1章・single モードにリセット（transA はそのまま）
                p.set('book', 'ROM');
                p.set('ch', '1');
                p.delete('transB');
                p.set('mode', 'single');
                window.location.replace('?' + p.toString());
            }
        } catch (_) {}
    })();

    /* ══════════════════════════════════════════════════
       Public API  ── STEP8: App.onboarding へ移行
       ══════════════════════════════════════════════════ */
    window.App = window.App || {};
    window.App.onboarding = {

        init() {
            /* 即時初期化済みのため no-op。DOMContentLoadedからの呼び出し用に残す。 */
        },

        showHint(message, opts = {}) {
            _showHint(message, opts);
        },

        markSeen(key) {
            if (key in _state) {
                _state[key] = true;
                _saveState();
            }
        },

        reset() {
            localStorage.removeItem(STORAGE_KEY);
            _state = { ...DEFAULT_STATE };
            console.info('[AppOnboarding] reset. Reload to see onboarding again.');
        },

        // 設定画面の「チュートリアルをもう一度」から呼ぶ（F3-B）
        resetAndReload() {
            /* #539: ツアー停止中は起動しない（呼び出し元も残していない） */
            if (TOUR_RETIRED) return;
            localStorage.removeItem(STORAGE_KEY);
            // 明示要求フラグを立てる。これがある時のみ次回ロードでオンボーディングが起動する。
            try { sessionStorage.setItem(ONBOARDING_REQUEST_KEY, '1'); } catch (_) {}
            _state = { ...DEFAULT_STATE };
            location.reload();
        },

        getState() {
            // 読み取り専用コピーを返す（外部からの直接書き換えを防ぐ）
            return Object.assign({}, _state);
        },

        // オンボーディングが実際に動作中か（自由閲覧時は false）。
        // index.html の URL 同期凍結判定（_syncOnboardingActiveFlag）が参照する。
        isActive() {
            return _isOnboardingActive();
        },

        // デバッグ情報出力
        debug() {
            const info = {
                currentPhase:       _state.onboardingStep,
                wordsClickedCount:  _state.wordsClickedCount,
                onboardingComplete: _state.onboardingComplete,
                onboardingSkipped:  _state.onboardingSkipped,
                experiencedReader:  _state.experiencedReader,
                purpose:            _state.purpose,
                visitCount:         _state.visitCount,
                returnNudgeSeen:    _state.returnNudgeSeen,
                anchorFound:        !!_getOnboardingAnchor(),
                activeHint:         !!_activeHintEl,
            };
            if (console.table) { console.table(info); } else { console.log('[AppOnboarding] debug', info); }
            return info;
        },

        onPageRendered() {
            _clearHint();
            _cancelPulse();

            _state.visitCount = (_state.visitCount || 0) + 1;
            _saveState();

            if (!_state.onboardingComplete) {
                // 自由閲覧優先：明示要求 or 進行中セッションのときのみ進行する。
                // 真の初回訪問（未要求・未進行）ではオンボーディングを自動起動しない。
                if (!_isOnboardingActive()) {
                    // 何もしない（自由閲覧）。
                }
                else if (_state.onboardingStep === 0 && _isOnboardingRequested()) {
                    // 明示要求された場合のみオンボーディングを開始（要求フラグは消費する）
                    try { sessionStorage.removeItem(ONBOARDING_REQUEST_KEY); } catch (_) {}
                    _state.firstLaunch = false;
                    _state.onboardingStep = 1;
                    _saveState();
                    _goToStep(OB_STEP.WELCOME);
                }

                // WELCOME ステップのとき、ページロード時点でStudy Panelがすでに開いていれば
                // onStudyPanelOpened が呼ばれないため、手動で通知して STEP2 へ進める
                else if (_state.currentStep === OB_STEP.WELCOME && !_state.verse16Opened) {
                    var _appState = (window.App && window.App.bridge && window.App.bridge.getAppState) ? window.App.bridge.getAppState() : null;
                    var _appMode = (_appState && _appState.mode) || '';
                    var _vNum    = (_appState && _appState.selectedVerse && _appState.selectedVerse.vNum) || null;
                    if ((_appMode === 'study' || _appMode === 'browsing') && _vNum) {
                        setTimeout(function() {
                            window.App.onboarding.onStudyPanelOpened(window.innerWidth <= 900, String(_vNum));
                        }, 400);
                    } else {
                        // Study Panelが閉じていれば通常通り WELCOME カードを表示
                        _goToStep(OB_STEP.WELCOME);
                    }
                }

                // JOH: JOHN316_READING — JHN 3ページ到達後にカードを表示
                // 3.5秒後に _obOpenVerse16ForJoh() で 3:16節を自動クリックし、
                // _obOpenVerse16ForJoh 内で直接 JOHN316_HOUTOS へ遷移する
                else if (_state.currentStep === OB_STEP.JOHN316_READING) {
                    requestAnimationFrame(function() {
                        requestAnimationFrame(function() {
                            _goToStep(OB_STEP.JOHN316_READING);
                        });
                    });
                }

                // JOH: JOHN316_COMPARE — リロード後の復帰時にcompareを再発火
                else if (_state.currentStep === OB_STEP.JOHN316_COMPARE) {
                    requestAnimationFrame(function() {
                        requestAnimationFrame(function() {
                            _goToStep(OB_STEP.JOHN316_COMPARE);
                        });
                    });
                }

                // Bug D fix: JOHN316_HOUTOS / JOHN316_WORD_CLICKED —
                // リロードで StudyPanel が閉じるため READING にフォールバックして v.16 再オープンへ誘導。
                // _guardOnboardingUrl（Bug B fix）が JHN 3 へリダイレクトするため
                // ここに到達する時点では必ず JHN 3 上で動作する。
                // WORD_CLICKED からの場合は οὕτως 再クリックを許可するためフラグをリセット。
                else if (_state.currentStep === OB_STEP.JOHN316_HOUTOS ||
                         _state.currentStep === OB_STEP.JOHN316_WORD_CLICKED) {
                    if (_state.currentStep === OB_STEP.JOHN316_WORD_CLICKED) {
                        _state.john316WordClicked = false;
                        _saveState();
                    }
                    requestAnimationFrame(function() {
                        requestAnimationFrame(function() {
                            _goToStep(OB_STEP.JOHN316_READING);
                        });
                    });
                }

                // Bug D fix: JOHN316_FLOW — リロード後に compare+flow を再起動
                else if (_state.currentStep === OB_STEP.JOHN316_FLOW) {
                    requestAnimationFrame(function() {
                        requestAnimationFrame(function() {
                            _goToStep(OB_STEP.JOHN316_FLOW);
                        });
                    });
                }

            } else {
                if (_state.visitCount === 2 && !_state.returnNudgeSeen) {
                    setTimeout(_showReturnNudge, 1800);
                }
            }
        },

        onWordClicked(clickedEl) {
            if (!_isOnboardingActive()) return;   // 自由閲覧時は演出を起こさない
            if (_state.onboardingComplete) return;
            if (_state.onboardingSkipped) return;
            if (_isProcessingClick) return;
            _isProcessingClick = true;

            _lastClickedEl = clickedEl || null;

            try {
                // クリックされた語のgreekを取得
                var greek = '';
                if (clickedEl) {
                    greek = (clickedEl.dataset && clickedEl.dataset.greek)
                        ? clickedEl.dataset.greek
                        : (clickedEl.title || '');
                }
                // Rev.6: data-greek が空の環境では data-strongs="G1063" で γάρ を判定
                var strongs = clickedEl
                    ? ((clickedEl.dataset && clickedEl.dataset.strongs) || clickedEl.getAttribute('data-strongs') || '')
                    : '';
                var isGar = (greek === 'γάρ' || greek === 'γὰρ' || greek === 'γαρ')
                         || (strongs === 'G1063' || strongs === '1063');

                // STEP2: 16節γάρを待っている → γάρが押された
                if (_state.currentStep === OB_STEP.VERSE16_GAR && isGar && !_state.gar16Clicked) {
                    _state.gar16Clicked = true;
                    _state.wordsClickedCount += 1;
                    _state.wordClicked = true;
                    _state.levelAsked = true;
                    _state.purposeAsked = true;
                    _saveState();
                    _cancelPulse();
                    _hideOnboardingCard();

                    // STEP3演出: 前後文ハイライト→接続ライン→カード
                    _showGar16ConnectionEffect(clickedEl, function() {
                        setTimeout(function() {
                            _goToStep(OB_STEP.GAR16_CLICKED);
                        }, 900);
                    });
                    return;
                }


                // JOH: JOHN316_HOUTOS で οὕτως が押された
                var _greekNorm = greek.normalize ? greek.normalize('NFC') : greek;
                var isHoutos = (_greekNorm === 'οὕτως' || _greekNorm === 'Οὕτως'
                             || _greekNorm === 'οὑτως'  || _greekNorm === 'Οὑτως');
                if (_state.currentStep === OB_STEP.JOHN316_HOUTOS && isHoutos && !_state.john316WordClicked) {
                    _state.john316WordClicked = true;
                    _saveState();
                    _cancelPulse();
                    _hideOnboardingCard();

                    setTimeout(function() {
                        _goToStep(OB_STEP.JOHN316_WORD_CLICKED);
                    }, 600);
                    return;
                }

            } finally {
                _isProcessingClick = false;
            }
        },

        onStudyPanelClosed() {
            if (_state.onboardingComplete) return;
            if (_state.onboardingSkipped) return;
            _hideOnboardingCard();
        },

        onStudyPanelOpened(isMobile, vNum) {
            if (!_isOnboardingActive()) return;   // 自由閲覧時は演出・自動遷移を起こさない
            if (_state.onboardingComplete) return;
            if (_state.onboardingSkipped) return;

            var num = parseInt(vNum, 10);

            // STEP1: WELCOMEステップで16節が開いた
            if (_state.currentStep === OB_STEP.WELCOME && num === 16 && !_state.verse16Opened) {
                _state.verse16Opened = true;
                _saveState();
                _cancelPulse();
                _hideOnboardingCard();

                // γάρを探してパルス付与
                setTimeout(function() {
                    _goToStep(OB_STEP.VERSE16_GAR);
                }, 400);
                return;
            }

            // STEP4: GAR16_CLICKEDステップで17節が開いた（自動遷移後）
            if (_state.currentStep === OB_STEP.GAR16_CLICKED && num === 17 && !_state.verse17Opened) {
                _state.verse17Opened = true;
                _saveState();
                _cancelPulse();
                _hideOnboardingCard();

                setTimeout(function() {
                    _goToStep(OB_STEP.VERSE17_GAR);
                }, 400);
                return;
            }

            // JOH: JHN 3:16 の StudyPanel が開いた → JOHN316_HOUTOS へ遷移。
            // ① JOHN316_READING ステップから来た場合（正規ルート）
            // ② currentStep が JHN 向けでない場合（ROM 未完のまま直接 JHN 3:16 を開いた）
            //    → book が JHN であれば ROM onboarding をスキップして HOUTOS へ進む。
            // AppState.location は非同期描画後に確定するため URL から直接取得する
            var _urlBook = new URLSearchParams(window.location.search).get('book') || '';
            var _bridgeState = (!_urlBook && window.App && window.App.bridge && window.App.bridge.getAppState) ? window.App.bridge.getAppState() : null;
            var _curBook = (_urlBook)
                || (_bridgeState && _bridgeState.location && _bridgeState.location.book
                    ? _bridgeState.location.book.key : '');
            var _isJhnContext = (_curBook === 'JHN');
            var _jhnOnboardingSteps = [
                OB_STEP.JOHN316_READING, OB_STEP.JOHN316_HOUTOS,
                OB_STEP.JOHN316_WORD_CLICKED, OB_STEP.JOHN316_COMPARE,
                OB_STEP.JOHN316_FLOW, OB_STEP.FINAL_COMPLETE,
            ];
            var _isAlreadyJhnStep = _jhnOnboardingSteps.indexOf(_state.currentStep) !== -1;

            if (num === 16 && _isJhnContext && (_state.currentStep === OB_STEP.JOHN316_READING || !_isAlreadyJhnStep)) {
                _hideOnboardingCard();
                // ROM onboarding 途中からのスキップ時は currentStep を確実に更新
                setTimeout(function() {
                    _goToStep(OB_STEP.JOHN316_HOUTOS);
                }, 300);
                return;
            }

            // JOH: JOHN316_HOUTOS ステップでは節クリック待機をしない。
            // onboarding進行条件は οὕτως 押下のみ（onWordClicked で処理）。
        },

        onFlowTabOpened() {
            if (!_isOnboardingActive()) return;   // 自由閲覧時はFlowタブ操作で遷移しない
            // Rev.5: GAR17_CLICKED ステップのガードを削除。
            // _renderVerse17GarStep の「流れを見る」ボタンが openFlowTab() を呼び、
            // Flow タブが開いた後ここを通って _goToStep(OB_STEP.FLOW) へ進む。
            if (_state.achievedFirstFlow) return;
            // Rev.8: transA=FLOW で起動した場合、render() から _setFlowInjection('flow') が呼ばれ
            // onFlowTabOpened() が onPageRendered() より先に発火してしまう。
            // VERSE17_GAR / GAR17_CLICKED ステップ（または _closeMobileStudyPanelAndGoFlow 後）
            // でのみ FLOW ステップへ進む。それ以外のステップ（WELCOME 等）では無視する。
            var _readyForFlow = (
                _state.currentStep === OB_STEP.VERSE17_GAR ||
                _state.currentStep === OB_STEP.GAR17_CLICKED ||
                _state.onboardingStep >= 1   // 何らかのステップが進行中であることを確認
            );
            if (!_readyForFlow) return;
            _state.achievedFirstFlow = true;
            _saveState();
            setTimeout(function() {
                _goToStep(OB_STEP.FLOW);
            }, 500);
        },

    }; // end window.App.onboarding

    /* 互換エイリアス（既存の window.AppOnboarding 参照を壊さない） */
    window.AppOnboarding = window.App.onboarding;

    /* ── Unified Onboarding Card ────────────────────── */
    /* ── カード近傍配置ヘルパー ─────────────────────────
       設計方針:
         ① スクロール親がある（StudyPanel 等）→ position:absolute で親内に注入。
            absolute はコンテンツに追従するため iOS momentum scroll でもズレない。
         ② スクロール親なし（window スクロール）→ position:fixed + scroll/resize 追従。
       どちらのケースも:
         - アンカーが viewport 上半分 → カードを下側
         - アンカーが viewport 下半分 → カードを上側（入らなければ逆を試す）
         - top を [SAFE_T, vh - safeAreaBottom - MARGIN - cardH] にクランプ
    ─────────────────────────────────────────────── */

    /* env(safe-area-inset-bottom) を px 値で返す。
       probe 要素経由で env() を評価することで --sab CSS変数が未定義でも動作。
       viewport-fit=cover が設定されている場合にのみ実際のノッチ高さを返す。 */
    function _readSafeAreaBottom() {
        var probe = document.createElement('div');
        probe.style.cssText = 'position:fixed;bottom:0;height:0;width:0;' +
            'padding-bottom:env(safe-area-inset-bottom,0px);' +
            'visibility:hidden;pointer-events:none;';
        document.body.appendChild(probe);
        var val = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
        probe.remove();
        return val;
    }

    /* 最も近いスクロール可能な祖先を返す（なければ null）。
       document.body は除外（window スクロールと区別）。 */
    function _getScrollParent(el) {
        var p = el.parentElement;
        while (p && p !== document.body) {
            var s = window.getComputedStyle(p);
            if (/auto|scroll/.test(s.overflow + s.overflowY) && p.scrollHeight > p.clientHeight) {
                return p;
            }
            p = p.parentElement;
        }
        return null;
    }

    /* アンカー要素をスクロール容器内で fraction の位置へ移動する。
       scrollIntoView ではなく scrollTop の直接計算を使うことで、
       fraction の正確な制御と StudyPanel 内部スクロールの両方に対応する。 */
    function _scrollAnchorToViewport(anchorEl, fraction) {
        if (!anchorEl) return;
        fraction = fraction !== undefined ? fraction : 0.30;
        /* getBoundingClientRect().top は現在のビューポート座標。
           target Y = vh * fraction になるよう delta を計算する。 */
        var rect  = anchorEl.getBoundingClientRect();
        var delta = rect.top - window.innerHeight * fraction;
        var sc    = _getScrollParent(anchorEl);
        if (sc) {
            sc.scrollTo({ top: sc.scrollTop + delta, behavior: 'smooth' });
        } else {
            window.scrollTo({ top: window.scrollY + delta, behavior: 'smooth' });
        }
    }

    /* アンカー要素の上または下にカードを配置し、リスナーを登録する。
       返却はなし。_cardRepositionCleaner にクリーンアップ関数をセット。 */
    function _positionCardNear(cardEl, anchorEl) {
        if (_cardRepositionCleaner) {
            _cardRepositionCleaner();
            _cardRepositionCleaner = null;
        }

        var MARGIN = 16;
        var SAFE_T = 58;  // ヘッダー下端の安全マージン（px）
        var safeB  = _readSafeAreaBottom();
        var sc     = _getScrollParent(anchorEl);

        /* 常に document.body + position:fixed で描画する。
           スクロール親（sc）が overflow:hidden を持つ場合、absolute 配置だと
           クリッピングされて不可視になるため portal 方式に統一する。
           sc が存在する場合はそのスクロールイベントに直接リスナーを登録して
           アンカーの viewport 座標変化を追跡する。                           */
        if (cardEl.parentNode !== document.body) {
            document.body.appendChild(cardEl);
        }
        cardEl.style.position = 'fixed';
        cardEl.style.bottom   = 'auto';

        function _place() {
            var r     = anchorEl.getBoundingClientRect();
            var vh    = window.innerHeight;
            var cardH = cardEl.offsetHeight || 120;
            var midY  = r.top + r.height / 2;

            var maxTop  = vh - safeB - MARGIN - cardH;
            var topBel  = r.bottom + MARGIN;
            var topAbo  = r.top - MARGIN - cardH;
            var belFits = topBel + cardH <= vh - safeB - MARGIN;
            var aboFits = topAbo >= SAFE_T;

            var topVal;
            if (midY < vh * 0.50) {
                if (belFits)      { topVal = topBel; }
                else if (aboFits) { topVal = topAbo; }
                else              { topVal = Math.max(SAFE_T, maxTop); }
            } else {
                if (aboFits)      { topVal = topAbo; }
                else if (belFits) { topVal = topBel; }
                else              { topVal = Math.max(SAFE_T, maxTop); }
            }
            topVal = Math.max(SAFE_T, Math.min(topVal, maxTop));
            cardEl.style.top = topVal + 'px';
        }

        function _onResize() {
            safeB = _readSafeAreaBottom();  // 回転時に再取得
            _place();
        }

        _place();

        if (sc) {
            /* sc のスクロールで anchor が viewport 内を移動する → sc に直接登録 */
            sc.addEventListener('scroll', _place, { passive: true });
        } else {
            window.addEventListener('scroll', _place, { passive: true, capture: true });
        }
        window.addEventListener('resize', _onResize, { passive: true });

        _cardRepositionCleaner = function() {
            if (sc) {
                sc.removeEventListener('scroll', _place);
            } else {
                window.removeEventListener('scroll', _place, true);
            }
            window.removeEventListener('resize', _onResize);
        };
    }

    function _renderOnboardingCard(config) {
        // 前回の近傍配置リスナーをクリーンアップ
        if (_cardRepositionCleaner) {
            _cardRepositionCleaner();
            _cardRepositionCleaner = null;
        }

        let el = document.getElementById('ob-value-summary');

        if (!el) {
            el = document.createElement('div');
            el.id = 'ob-value-summary';
            document.body.appendChild(el);
        }

        // フェードアウト中でも即座に新コンテンツで上書き
        delete el.dataset.hiding;
        el.classList.remove('ob-visible');

        el.innerHTML = `
            <div class="ob-card-title">
                ${config.title || ''}
            </div>

            <div class="ob-card-body">
                ${config.body || ''}
            </div>

            ${
                config.actions
                ? `
                    <div class="ob-card-actions">
                        ${config.actions}
                    </div>
                `
                : ''
            }
        `;

        var anchorEl = config.anchorEl || null;
        if (anchorEl) {
            // アンカー近傍配置：一旦画面外へ隠し、layout取得後に正確な位置へ
            el.style.top    = '-9999px';
            el.style.bottom = 'auto';
            requestAnimationFrame(function() {
                // offsetHeight が確定した状態で配置
                // _positionCardNear 内でスクロール親への移動・position 設定も行う
                _positionCardNear(el, anchorEl);
                requestAnimationFrame(function() {
                    el.classList.add('ob-visible');
                });
            });
        } else {
            // デフォルト：CSS の position:fixed + bottom 固定値にまかせる。
            // 前ステップで sc に移動されていた場合は body に戻す。
            if (el.parentNode !== document.body) {
                document.body.appendChild(el);
            }
            el.style.position = '';  // CSS の position:fixed に復帰
            el.style.top      = '';
            el.style.bottom   = '';
            requestAnimationFrame(function() {
                requestAnimationFrame(function() {
                    el.classList.add('ob-visible');
                });
            });
        }

        return el;
    }

    function _hideOnboardingCard() {
        // 近傍配置リスナーをクリーンアップ
        if (_cardRepositionCleaner) {
            _cardRepositionCleaner();
            _cardRepositionCleaner = null;
        }
        const el = document.getElementById('ob-value-summary');
        if (!el) return;
        el.classList.remove('ob-visible');
        el.dataset.hiding = 'true';
        setTimeout(function() {
            // まだ同じ要素が DOM にあり、新しいカードに置き換わっていなければ削除
            if (el.parentNode && el.dataset.hiding === 'true') {
                el.remove();
            }
        }, 350);
    }

    /* ── 状態遷移 ────────────────────────────────────── */
    function _goToStep(step) {
        // READING タイマーが残っていればキャンセル（ユーザー操作 or 別経路で遷移）
        if (_readingStepTimer !== null) {
            clearTimeout(_readingStepTimer);
            _readingStepTimer = null;
        }

        _state.currentStep = step;
        _saveState();

        switch(step) {

            case OB_STEP.WELCOME:
                return _renderWelcomeStep();

            case OB_STEP.VERSE16_GAR:
                return _renderVerse16GarStep();

            case OB_STEP.GAR16_CLICKED:
                return _renderGar16ClickedStep();

            case OB_STEP.VERSE17_GAR:
                return _renderVerse17GarStep();

            case OB_STEP.GAR17_CLICKED:
                return _renderGar17ClickedStep();

            case OB_STEP.FLOW:
                return _renderFlowStep();

            case OB_STEP.COMPLETE:
                return _renderCompleteStep();

            case OB_STEP.JOHN316_READING:
                return _renderJohn316ReadingStep();

            case OB_STEP.JOHN316_HOUTOS:
                return _renderJohn316HoutosStep();

            case OB_STEP.JOHN316_WORD_CLICKED:
                return _renderJohn316WordClickedStep();

            case OB_STEP.JOHN316_COMPARE:
                return _renderJohn316CompareStep();

            case OB_STEP.JOHN316_FLOW:
                return _renderJohn316FlowStep();

            case OB_STEP.FINAL_COMPLETE:
                return _renderFinalCompleteStep();
        }
    }

    /* ── Step Renderers ─────────────────────────────── */

    // STEP1: 先に16節へスクロール＆クリック → スクロール完了後にカード表示
    // スクロール中にカードが流れないよう、画面が静止してから価値提示する
    function _renderWelcomeStep() {
        _autoOpenVerse16();
    }

    // _autoOpenVerse16 がスクロール＆クリックした後、
    // onStudyPanelOpened から STEP2 へ遷移する前にカードを表示する
    // （カードはSTEP2の _renderVerse16GarStep が担うため、STEP1では出さない）
    
    // ROM 1:16 を自動クリックして Study Panel を開く（新規追加）
    function _autoOpenVerse16() {
        var attempt = 0;
        function _tryOpen() {
            var blocks = document.querySelectorAll('.verse-pair-left, .verse-block');
            var block16 = null;
            for (var i = 0; i < blocks.length; i++) {
                var vEl = blocks[i].querySelector('.v-num');
                if (vEl && vEl.textContent.trim() === '16') {
                    block16 = blocks[i];
                    break;
                }
            }
            if (block16) {
                block16.scrollIntoView({ behavior: 'smooth', block: 'start' });
                setTimeout(function() { block16.click(); }, 400);
                return;
            }
            if (attempt < 10) {
                attempt++;
                setTimeout(_tryOpen, 200);
            } else {
                console.warn('[Onboarding] verse 16 block not found for auto-open');
            }
        }
        setTimeout(_tryOpen, 300);
    }

    // STEP2: 16節γάρにパルス・カード
    // STEP1のスクロールが完了し画面が静止した後に表示される
    function _renderVerse16GarStep() {
        // Bug G fix: anchor 確定後に glow を呼ぶことで null 読み取りを防ぐ
        _attachPulseToGar(undefined, function() { _showGarSurroundGlow(); });

        // γάρ要素が DOM に確定するのを待ってからスクロール→カード表示
        setTimeout(function() {
            var garEl = document.querySelector('[data-ob-gar-anchor="true"]');
            if (garEl) _scrollAnchorToViewport(garEl, 0.30);

            // スクロール完了後にカードをアンカー近傍へ配置
            setTimeout(function() {
                var garEl = document.querySelector('[data-ob-gar-anchor="true"]');
                _renderOnboardingCard({
                    title: _obT('step1Title', '翻訳では見えにくい "文のつながり" があります'),
                    body:  _obT('body_tap_glow', '光っている語を押してみてください'),
                    anchorEl: garEl,
                });
            }, 380);
        }, 150);
    }

    // STEP3: γάρ押下後 → 演出→「続きも見てみる」ボタン
    function _renderGar16ClickedStep() {
            _renderOnboardingCard({
            title: _obT('step1Title', '日本語訳聖書では見えにくかったつながりがあります'),
            body:  _obT('body_step3', '原文では、小さな語で文が続いています。次の節でも見てみましょう。'),
            actions: `
                <button id="ob-continue-btn" class="ob-btn">
                    ${_obT('nextVerseBtn', '次の節へ')}
                </button>
            `
        });
        
        document.getElementById('ob-continue-btn')
            ?.addEventListener('click', function() {
                _hideOnboardingCard();
                _goToVerse17();
            });
    }

    // STEP4: 17節γάρにパルス・カード・「流れを見る」ボタン（STEP5を統合）
    // Rev.5: Compare起動を廃止。AppBridge.openFlowTab() でFlow単独表示へ遷移。
    function _renderVerse17GarStep() {
        // Bug G fix: anchor 確定後に glow を呼ぶことで null 読み取りを防ぐ
        _attachPulseToGar(undefined, function() { _showGarSurroundGlow(); });

        // γάρ要素確定後にスクロール→カードをアンカー近傍へ配置
        setTimeout(function() {
            var garEl = document.querySelector('[data-ob-gar-anchor="true"]');
            if (garEl) _scrollAnchorToViewport(garEl, 0.30);

            setTimeout(function() {
                var garEl = document.querySelector('[data-ob-gar-anchor="true"]');
                _renderOnboardingCard({
                    title: _obT('step2Title', 'ここでも「なぜなら」が隠れていました'),
                    body:  _obT('body_step4', '文が、理由を重ねながら続いています。原文では、その流れが見えやすくなります。'),
                    actions: `
                        <button id="ob-flow-btn" class="ob-btn">
                            ${_obT('flowSeeBtn', '語の流れを見てみましょう →')}
                        </button>
                    `,
                    anchorEl: garEl,
                });

                document.getElementById('ob-flow-btn')
                    ?.addEventListener('click', function() {
                        _cancelPulse();
                        _hideOnboardingCard();
                        setTimeout(function() {
                            var isMobile = window.innerWidth <= 900;

                            if (isMobile) {
                                // Rev.7: モバイルは Study Panel を閉じて章ビューの Flow に戻る。
                                _closeMobileStudyPanelAndGoFlow();
                                return;
                            }

                            // デスクトップ：従来通り AppBridge 経由で Flow 表示
                            if (window.AppBridge && window.AppBridge.openFlowTab) {
                                window.AppBridge.openFlowTab();
                            } else if (window.AppBridge && window.AppBridge.activateFlowCompare) {
                                window.AppBridge.activateFlowCompare().then(function() {
                                    _scrollToOnboardingVerse();
                                    _state.achievedFirstFlow = true;
                                    _saveState();
                                    setTimeout(function() { _goToStep(OB_STEP.FLOW); }, 800);
                                });
                            } else {
                                _state.achievedFirstFlow = true;
                                _saveState();
                                _goToStep(OB_STEP.FLOW);
                            }
                        }, 600);
                    });
            }, 380);
        }, 150);
    }

    // STEP5 (GAR17_CLICKED) は STEP4 に統合済み。_goToStep での互換のため空関数を残す。
    function _renderGar17ClickedStep() {}

    // モバイルで compare-mode の右列を強制表示（JOH onboarding 用。ROM Flow では使用しない）
    // RF-5 で index 側と対で解消済み：index.html の compare-mode ルール
    // （@media 900px の grid / 右列 display:none 群と @media 768px の
    // display 群）から !important を外し #app で詳細度を上げたのに合わせ、
    // この上書き側も同じ #app 付きセレクタに揃えた。詳細度は同点のまま、
    // 本スタイルが実行時に head 末尾へ追加される後勝ちで従来どおり勝つ。
    function _forceShowCompareOnMobile() {
        if (document.getElementById('ob-mobile-compare-override')) return;
        var style = document.createElement('style');
        style.id = 'ob-mobile-compare-override';
        style.textContent = [
            '#app #main-reading-area.compare-mode {',
            '    grid-template-columns: 1fr 1fr;',
            '}',
            '#app #main-reading-area.compare-mode #parallel-text-area,',
            '#app #main-reading-area.compare-mode .verse-pair-right,',
            '#app #main-reading-area.compare-mode .verse-grid-spacer-right,',
            '#app #main-reading-area.compare-mode .verse-grid-footer-right {',
            '    display: block;',
            '}',
        ].join('\n');
        document.head.appendChild(style);
    }

    function _clearMobileCompareOverride() {
        var el = document.getElementById('ob-mobile-compare-override');
        if (el) el.remove();
    }

    // Rev.8: モバイルで Study Panel を閉じ、AppBridge.openFlowTab() で読解フロー画面へ切り替える。
    // ① AppBridge.closeStudyPanel() でパネルを閉じる（#app.mobile-study-open を除去）。
    // ② #app.mobile-study-open クラスの消滅を待って AppBridge.openFlowTab() を呼ぶ。
    //    openFlowTab() が transA='FLOW' に切り替えて再描画し、onFlowTabOpened() を呼ぶ。
    //    onFlowTabOpened() → _goToStep(OB_STEP.FLOW) → _renderFlowStep() でチップがパルスする。
    // ③ history.back() は URL 遷移でオンボーディング状態が壊れるため使わない。
    function _closeMobileStudyPanelAndGoFlow() {
        // Bug A fix: achievedFirstFlow のセットは onFlowTabOpened() 内の通常フローに委ねる。
        // ここで事前セットすると onFlowTabOpened の先頭ガードに即引っかかり
        // _goToStep(FLOW) が呼ばれなくなるため削除。

        // ── パネルを閉じる ───────────────────────────────────────
        if (window.AppBridge && window.AppBridge.closeStudyPanel) {
            window.AppBridge.closeStudyPanel();
        } else {
            var backBtn = _findStudyPanelBackButton();
            if (backBtn) backBtn.click();
            // history.back() は使わない
        }

        // ── パネル閉鎖を待って読解フロー画面へ切り替え ──────────
        // モバイルパネルの開閉は #app.mobile-study-open クラスで管理されている。
        var waitAttempt = 0;
        function _waitClosed() {
            var appEl     = document.getElementById('app');
            var panelOpen = appEl && appEl.classList.contains('mobile-study-open');

            if (!panelOpen || waitAttempt >= 30) {
                setTimeout(function() {
                    if (window.AppBridge && window.AppBridge.openFlowTab) {
                        // openFlowTab() 内で onFlowTabOpened() が呼ばれ _goToStep(FLOW) へ進む
                        window.AppBridge.openFlowTab();
                    } else {
                        _scrollToOnboardingVerse();
                        setTimeout(function() { _goToStep(OB_STEP.FLOW); }, 200);
                    }
                }, 150);
                return;
            }
            waitAttempt++;
            setTimeout(_waitClosed, 100);
        }
        setTimeout(_waitClosed, 200);
    }

    // Study Panel のヘッダーにある「戻る」ボタンを探す
    // 画像のヘッダー：「< ローマ 1章」テキストを持つリンク
    function _findStudyPanelBackButton() {
        // よく使われるクラス名で探す
        var direct =
            document.querySelector('.study-panel-back') ||
            document.querySelector('[data-action="close-study"]') ||
            document.querySelector('[data-action="back"]') ||
            document.querySelector('.panel-back') ||
            document.querySelector('.back-to-chapter');
        if (direct) return direct;

        // ヘッダー内の全リンク・ボタンを走査してテキストで判定
        var candidates = document.querySelectorAll('a, button');
        for (var i = 0; i < candidates.length; i++) {
            var el = candidates[i];
            var t  = (el.textContent || '').trim();
            // 「< ローマ 1章」「‹ 1章」「← 」「戻る」に一致
            if (t.indexOf('章') !== -1          // 章
             || t.indexOf('ローマ') !== -1  // ローマ
             || t.indexOf('戻る') !== -1    // 戻る
             || t === '<'
             || t === '‹'                      // ‹
             || t === '←') {                   // ←
                return el;
            }
        }
        return null;
    }

    // STEP6: Flow表示
    // Rev.6: モバイル単独表示対応。γάρチップが見つかるまで最大2秒リトライ。
    // Rev.10: スクロール処理を追加。γάρが画面外の場合に自動スクロールし、
    //         スクロール完了後にパルスとカードを表示する（STEP2/4と同一パターン）。
    function _renderFlowStep() {
        var loadingEl = _showFlowLoadingIndicator();

        // γάρチップが DOM に描画されるまで待機（最大 2000ms / 200ms 間隔）
        var attempt = 0;
        function _tryAttach() {
            var chips = _findGarChipsInFlow();
            if (chips.length > 0 || attempt >= 10) {
                if (loadingEl) { loadingEl.remove(); loadingEl = null; }

                var firstChip = chips.length > 0 ? chips[0] : null;

                // γάρが画面外の場合はスクロールして視野内に収める
                if (firstChip) {
                    _scrollAnchorToViewport(firstChip, 0.35);
                }

                // スクロール完了後にパルス＆カードを表示（スクロール中にパルスしない）
                setTimeout(function() {
                    _pulseGarInFlow();
                    _renderOnboardingCard({
                        title: _obT('gar_title', 'γάρ（なぜなら）は理由を示す語です'),
                        body:  _obT('body_tap_glow2', '光っている語をもう一度押してみてください'),
                        anchorEl: firstChip,
                    });
                    _attachFlowGarClickHandler();
                }, firstChip ? 450 : 0);
            } else {
                attempt++;
                setTimeout(_tryAttach, 200);
            }
        }
        setTimeout(_tryAttach, 400);
    }

    // Flow表示内の γάρ チップを探して返す（_pulseGarInFlow / _attachFlowGarClickHandler 共通）
    // Rev.6: セレクタを拡張。#word-list-view, .wlv-flow-stream, .word-list-view, .flow-view
    //        いずれも対象とし、さらにフォールバックで verse-pair-right も探す。
    // γάρ（なぜなら）チップを Flow 表示から探す
    // Rev.7: 章ビューの「原語の順序」チップは data-greek が空で英語テキストのみ。
    //        以下の優先順位で探す：
    //        1) data-greek / title / data-lemma に γάρ
    //        2) data-strongs = G1063
    //        3) 16節・17節ブロックの先頭チップ（γάρは ROM 1:16-17 の文頭に来る）
    function _findGarChipsInFlow() {
        var found = [];

        function _isGarGreek(str) {
            var s = (str || '').normalize('NFC').trim();
            return s === 'γάρ' || s === 'γὰρ' || s === 'γαρ';
        }

        // ── 1) data-greek / title / data-lemma で探す ──
        var allChips = document.querySelectorAll('.wlv-chip, .wlv-flow-chip, [data-greek], [data-lemma]');
        allChips.forEach(function(chip) {
            var greek   = (chip.dataset && chip.dataset.greek)  || chip.getAttribute('title') || '';
            var lemma   = (chip.dataset && chip.dataset.lemma)  || '';
            var strongs = (chip.dataset && chip.dataset.strongs) || chip.getAttribute('data-strongs') || '';
            if (_isGarGreek(greek) || _isGarGreek(lemma) || strongs === 'G1063' || strongs === '1063') {
                if (found.indexOf(chip) === -1) found.push(chip);
            }
        });

        // ── 2) 節ブロックの先頭チップ方式（data-* なし環境向け） ──
        // ROM 1:16–17 では γάρ が節の先頭（1語目）に来る。
        // 節ブロック（.verse-block, .verse-pair-left）の v-num で 16・17 を特定し、
        // その中の最初の .wlv-chip を γάρ 候補とする。
        if (found.length === 0) {
            ['16', '17'].forEach(function(vn) {
                // 章ビュー：.verse-block / .verse-pair-left
                var blocks = document.querySelectorAll('.verse-block, .verse-pair-left');
                for (var i = 0; i < blocks.length; i++) {
                    var vEl = blocks[i].querySelector('.v-num');
                    if (vEl && vEl.textContent.trim() === vn) {
                        var chips = blocks[i].querySelectorAll('.wlv-chip, .wlv-flow-chip');
                        if (chips.length > 0) {
                            // γάρ は先頭チップ（ROM 1:16-17 の構造上）
                            if (found.indexOf(chips[0]) === -1) found.push(chips[0]);
                        }
                        break;
                    }
                }
                // デスクトップ：verse-pair-right
                var rightBlock = document.querySelector('.verse-pair-right[data-vnum="' + vn + '"]');
                if (rightBlock) {
                    rightBlock.querySelectorAll('.wlv-chip, .wlv-flow-chip').forEach(function(chip) {
                        var greek = (chip.title || (chip.dataset && chip.dataset.greek) || '').trim();
                        if (_isGarGreek(greek)) {
                            if (found.indexOf(chip) === -1) found.push(chip);
                        }
                    });
                }
            });
        }

        return found;
    }
    
    // Flow内のγάρチップにクリックハンドラを付ける
    // Rev.6: _findGarChipsInFlow() に統一。
    function _attachFlowGarClickHandler() {
        var found = _findGarChipsInFlow();

        if (found.length === 0) {
            setTimeout(function() {
                if (_state.currentStep === OB_STEP.FLOW) {
                    _showFlowCompletionCard();
                }
            }, 5000);
            return;
        }
    
        found.forEach(function(chip) {
            chip.style.cursor = 'pointer';
            chip.setAttribute('data-ob-flow-gar', 'true');
            function _onFlowGarClick() {
                if (_state.currentStep !== OB_STEP.FLOW) return;
                chip.removeEventListener('click', _onFlowGarClick);
                _cancelPulse();
                _hideOnboardingCard();
    
                chip.style.transition = 'background 0.3s ease, box-shadow 0.3s ease';
                chip.style.background = 'rgba(90,110,130,0.22)';
                chip.style.boxShadow  = '0 0 0 4px rgba(90,110,130,0.22)';
                setTimeout(function() {
                    chip.style.background = '';
                    chip.style.boxShadow  = '';
                }, 1200);
    
                setTimeout(function() {
                    _showFlowCompletionCard();
                }, 900);
            }
            chip.addEventListener('click', _onFlowGarClick);
        });
    }
    
    // Flow完了カード（γάρ再押し後に表示）
    // Rev.5: STEP7 — カード文言更新
    function _showFlowCompletionCard() {
        _renderOnboardingCard({
            title: _obT('flowTitle', 'Flowでは単語同士のつながりを追えます'),
            body:  _obT('body_jhn_intro', 'ヨハネ3:16でも、同じように読めます'),
            actions: `
                <button id="ob-read-btn" class="ob-btn ob-btn--primary">
                    ${_obT('keepReadingBtn', '読み続ける')}
                </button>
                <button id="ob-read-jhn-btn" class="ob-text-btn">
                    ${_obT('seeJohn316Btn', 'ヨハネ3:16でも見てみる')}
                </button>
            `
        });

        document.getElementById('ob-read-btn')
            ?.addEventListener('click', function() {
                _state.currentStep = OB_STEP.FINAL_COMPLETE;
                _state.onboardingComplete = true;
                _saveState();
                _clearMobileCompareOverride();
                _hideOnboardingCard();
            });

        document.getElementById('ob-read-jhn-btn')
            ?.addEventListener('click', function() {
                _clearMobileCompareOverride();
                _state.currentStep = OB_STEP.JOHN316_READING;
                _saveState();
                _hideOnboardingCard();
                setTimeout(function() { _obNavigateToJhn316(); }, 800);
            });
    }
    
    // 非同期待機の可視化
    function _showFlowLoadingIndicator() {
        var el = document.createElement('div');
        el.id = 'ob-flow-loading';
        el.style.cssText = [
            'position:fixed',
            'bottom:calc(env(safe-area-inset-bottom,16px) + 88px)',
            'left:50%',
            'transform:translateX(-50%)',
            'z-index:9100',
            'pointer-events:none',
            'font-family:\'Noto Serif JP\',\'Georgia\',serif',
            'font-size:0.72rem',
            'color:rgba(29,29,31,0.38)',
            'letter-spacing:0.04em',
            'opacity:0',
            'transition:opacity 0.3s ease',
        ].join(';');
        el.textContent = '…';
        document.body.appendChild(el);
        requestAnimationFrame(function() { requestAnimationFrame(function() {
            el.style.opacity = '1';
        }); });
        return el;
    }
    
    // Flow表示前に16節（アンカー節）を画面中央へスクロール
    function _scrollToOnboardingVerse() {
        // data-vnum は存在しない。.v-num テキストで節ブロックを特定する。
        var target = null;
        var blocks = document.querySelectorAll('.verse-pair-left, .verse-block');
        for (var i = 0; i < blocks.length; i++) {
            var vEl = blocks[i].querySelector('.v-num');
            if (vEl && vEl.textContent.trim() === '16') {
                target = blocks[i];
                break;
            }
        }
        if (!target) target = document.querySelector('[data-onboarding-anchor="true"]');
        if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }

    // JHN 3:16 の左右ブロックを画面中央へスクロールし、一時的にハイライトする
    function _scrollAndHighlightVerse16() {
        // 左列：.verse-pair-left 内の .v-num === '16'
        var leftBlock = null;
        var lefts = document.querySelectorAll('.verse-pair-left, .verse-block');
        for (var i = 0; i < lefts.length; i++) {
            var vEl = lefts[i].querySelector('.v-num');
            if (vEl && vEl.textContent.trim() === '16') { leftBlock = lefts[i]; break; }
        }
        // 右列：.verse-pair-right[data-vnum="16"]
        var rightBlock = document.querySelector('.verse-pair-right[data-vnum="16"]');

        var target = leftBlock || rightBlock;
        if (!target) return;

        target.scrollIntoView({ behavior: 'smooth', block: 'start' });

        // 読み取りフェーズ完了後に書き込み（rAF）
        requestAnimationFrame(function() {
            var toHL = [];
            if (leftBlock)  toHL.push(leftBlock);
            if (rightBlock) toHL.push(rightBlock);
            toHL.forEach(function(el) {
                el.style.transition  = 'background 0.4s ease, box-shadow 0.4s ease';
                el.style.background  = 'rgba(90,110,130,0.10)';
                el.style.boxShadow   = 'inset 0 0 0 1.5px rgba(90,110,130,0.25)';
                el.style.borderRadius = '6px';
            });
            setTimeout(function() {
                toHL.forEach(function(el) {
                    el.style.background = '';
                    el.style.boxShadow  = '';
                });
            }, 2500);
        });
    }
    
    // Flow表示内の γάρ チップをパルスさせる
    // Rev.6: _findGarChipsInFlow() に統一。
    function _pulseGarInFlow() {
        var chips = _findGarChipsInFlow();
        chips.forEach(function(chip) {
            chip.classList.add('ob-pulse');
            // Rev.9: 4秒タイムアウト廃止 → _cancelPulse() が呼ばれるまで光り続ける
            _pulseEl = chip;
        });
    }

    // Flow表示の下部に1行ヒント
    function _showHintBelowFlow(text) {
        var el = document.createElement('div');
        el.id = 'ob-flow-hint-line';
        el.style.cssText = [
            'position:fixed',
            'bottom:32px',
            'left:50%',
            'transform:translateX(-50%)',
            'z-index:9100',
            'font-family:\'Noto Serif JP\',\'Georgia\',serif',
            'font-size:0.78rem',
            'color:rgba(29,29,31,0.55)',
            'letter-spacing:0.02em',
            'pointer-events:none',
            'opacity:0',
            'transition:opacity 0.6s ease',
        ].join(';');
        el.textContent = text;
        document.body.appendChild(el);
        requestAnimationFrame(function() { requestAnimationFrame(function() {
            el.style.opacity = '1';
        }); });
    }

    function _clearHintBelowFlow() {
        var el = document.getElementById('ob-flow-hint-line');
        if (el) {
            el.style.opacity = '0';
            setTimeout(function() { el.remove(); }, 600);
        }
    }

    /* ── JOH 3:16 onboarding ヘルパー ──────────────────
       既存関数を流用し、JOH固有のロジックのみ追加する。
    ─────────────────────────────────────────────── */

    // οὕτως を探してパルスを付ける（DOM未準備なら最大25回リトライ）
    // Bug C fix: cb(el) で anchor 確定後にスクロール・カードを連鎖させ、
    // 独立タイマーによる競合（anchor が null になる問題）を解消する。
    function _waitForHoutosAndPulse(attempt, cb) {
        var el = _findHoutosEl();
        if (el) {
            _attachPulseToHoutos(el);
            if (cb) cb(el);
            return;
        }
        if (attempt >= 25) {
            console.warn('[Onboarding] οὕτως not found after 25 attempts (5s)');
            if (cb) cb(null);
            return;
        }
        setTimeout(function() {
            _waitForHoutosAndPulse(attempt + 1, cb);
        }, 200);
    }

    function _findHoutosEl() {
        var all = document.querySelectorAll('.word-card, .wlv-chip, [data-greek]');
        for (var i = 0; i < all.length; i++) {
            var g = (all[i].dataset && all[i].dataset.greek) || all[i].title || '';
            // NFC正規化 + 大文字対応（文頭では Οὕτως になる）
            var gNorm = g.normalize ? g.normalize('NFC') : g;
            if (gNorm === 'οὕτως' || gNorm === 'Οὕτως'
             || gNorm === 'οὑτως'  || gNorm === 'Οὑτως') {
                return all[i];
            }
        }
        console.warn('[Onboarding] οὕτως chip not found after scanning', all.length, 'elements');
        return null;
    }

    function _attachPulseToHoutos(houtosEl) {
        document.querySelectorAll('[data-onboarding-anchor="true"]').forEach(function(el) {
            el.removeAttribute('data-onboarding-anchor');
        });
        houtosEl.setAttribute('data-onboarding-anchor', 'true');

        _pulseEl = houtosEl;
        houtosEl.classList.add('ob-pulse');
    }

    // JHN 3:16節を自動クリックして Study Panel を開く
    // JOHN316_READING タイマー後に呼ばれる。ユーザー操作不要。
    function _obOpenVerse16ForJoh() {
        // verse-pair-left または verse-block で v-num=16 を探す
        var blocks = document.querySelectorAll('.verse-pair-left, .verse-block');
        var block16 = null;
        for (var i = 0; i < blocks.length; i++) {
            var vEl = blocks[i].querySelector('.v-num');
            if (vEl && vEl.textContent.trim() === '16') {
                block16 = blocks[i];
                break;
            }
        }

        if (block16) {
            // 16節を画面中央へスクロール後にクリック
            // onStudyPanelOpened(num===16) が JOHN316_HOUTOS への遷移を担う
            block16.scrollIntoView({ behavior: 'smooth', block: 'start' });
            setTimeout(function() { block16.click(); }, 400);
        } else {
            // ブロックが見つからない場合は直接 HOUTOS へ（pulse は DOM待機でリトライ）
            console.warn('[Onboarding] JHN 3:16 block not found → fallback to HOUTOS step');
            _hideOnboardingCard();
            _goToStep(OB_STEP.JOHN316_HOUTOS);
        }
    }

    // JHN 3章へ遷移（現在の transA を保持）
    function _obNavigateToJhn316() {
        var p = new URLSearchParams(window.location.search);
        p.set('book', 'JHN');
        p.set('ch', '3');
        p.set('mode', 'single');
        // transA はそのまま引き継ぐ（上書きしない）
        window.location.href = '?' + p.toString();
    }

    // compare modeを有効化するブリッジ（AppBridge経由。let変数に直接アクセスしない）
    function _obActivateCompare(cb) {
        if (window.AppBridge && window.AppBridge.activateCompare) {
            window.AppBridge.activateCompare('BUN').then(function() {
                if (cb) cb();
            }).catch(function() {
                if (cb) cb();
            });
        } else {
            // fallback: URL書き換えでリロード（activateCompareがない古いindex.htmlの場合）
            var p = new URLSearchParams(window.location.search);
            p.set('transB', 'BUN');
            p.set('mode', 'compare');
            _state.currentStep = OB_STEP.JOHN316_COMPARE;
            _saveState();
            window.location.href = '?' + p.toString();
        }
    }

    function _renderCompleteStep() {
    }

    /* ── JOH 3:16 onboarding Step Renderers ────────────
       ROM onboarding の後ろへ追加。既存STEPは変更なし。
    ─────────────────────────────────────────────── */

    // JOH-1: 読む時間
    // 6秒タイマー → 削除。カードにスキップボタンと「開く」ボタンを追加。
    // JHNフェーズは任意継続扱い（初回完了条件から外す）。
    function _renderJohn316ReadingStep() {
        _state.john316ReadingSeen = true;
        _saveState();

        _renderOnboardingCard({
            title: _obT('joh_welcome', 'ヨハネ3:16を、原語の流れで読んでみましょう'),
            body:  _obT('body_jhn_welcome', '知っている節が、また違って見えます'),
            actions: `
                <button id="ob-jhn-open-btn" class="ob-btn">
                    ${_obT('openVerse316Btn', '3:16節を開く')}
                </button>
                <button id="ob-jhn-reading-skip-btn" class="ob-text-btn">
                    ${_obT('skipBtn', '今はやめておく')}
                </button>
            `
        });

        document.getElementById('ob-jhn-open-btn')
            ?.addEventListener('click', function() {
                _hideOnboardingCard();
                setTimeout(function() { _obOpenVerse16ForJoh(); }, 300);
            });

        document.getElementById('ob-jhn-reading-skip-btn')
            ?.addEventListener('click', function() {
                _state.currentStep = OB_STEP.FINAL_COMPLETE;
                _state.onboardingComplete = true;
                _saveState();
                _hideOnboardingCard();
            });

        // 自動進行タイマーは使わない（TASK 7 — 無音待機禁止）
        // _readingStepTimer は null のまま
    }

    // JOH-2: οὕτως にpulse・カード表示
    // Bug C fix: 独立タイマー2本をコールバックで直列化。
    // _waitForHoutosAndPulse が anchor を確定してから scroll → card の順で処理するため
    // anchor が null になる競合を排除する。
    function _renderJohn316HoutosStep() {
        setTimeout(function() {
            _waitForHoutosAndPulse(0, function(houtosEl) {
                if (houtosEl) _scrollAnchorToViewport(houtosEl, 0.30);
                setTimeout(function() {
                    _renderOnboardingCard({
                        title: _obT('joh_another', 'ここでも別の語が光っています'),
                        body:  _obT('body_jhn_tap', '押してみてください'),
                        anchorEl: houtosEl || null,
                    });
                }, houtosEl ? 380 : 0);
            });
        }, 300);
    }

    // JOH-3: οὕτως押下後 → onboarding prose + compare CTA
    function _renderJohn316WordClickedStep() {
        _renderOnboardingCard({
            title: _obT('joh_houtos', '「このように」が、後ろへ続いています'),
            body:  _obT('body_jhn_word', '愛されたことの内容が、その後に続けて記されています。'),
            actions: `
                <button id="ob-jhn-compare-btn" class="ob-btn">
                    ${_obT('compareBtn', '訳の違いを見てみる')}
                </button>
                <button id="ob-jhn-skip-compare-btn" class="ob-text-btn">
                    ${_obT('readAsIsBtn', 'このまま読む')}
                </button>
            `
        });

        document.getElementById('ob-jhn-compare-btn')
            ?.addEventListener('click', function() {
                _hideOnboardingCard();
                _state.john316CompareSeen = true;
                _saveState();
                setTimeout(function() {
                    _goToStep(OB_STEP.JOHN316_COMPARE);
                }, 300);
            });

        document.getElementById('ob-jhn-skip-compare-btn')
            ?.addEventListener('click', function() {
                _hideOnboardingCard();
                _goToStep(OB_STEP.FINAL_COMPLETE);
            });
    }

    // JOH-4: compare補助（既存 compare mode を使うだけ。compare UI改造禁止）
    function _renderJohn316CompareStep() {
        _obActivateCompare(function() {
            // compare描画完了後に16節へスクロール＋ハイライト
            setTimeout(function() { _scrollAndHighlightVerse16(); }, 400);
            setTimeout(function() {
                _renderOnboardingCard({
                    title: _obT('joh_compare', '訳ごとの違いも見えてきます'),
                    body:  _obT('body_jhn_compare', '原語を見ると、どこを重視して訳しているか追いやすくなります'),
                    actions: `
                        <button id="ob-jhn-flow-btn" class="ob-btn">
                            ${_obT('seeFlowBtn', '文の流れも見てみる')}
                        </button>
                        <button id="ob-jhn-done-btn" class="ob-text-btn">
                            ${_obT('keepReadingBtn', '読み続ける')}
                        </button>
                    `
                });

                document.getElementById('ob-jhn-flow-btn')
                    ?.addEventListener('click', function() {
                        _hideOnboardingCard();
                        _state.john316FlowSeen = true;
                        _saveState();
                        setTimeout(function() {
                            _goToStep(OB_STEP.JOHN316_FLOW);
                        }, 300);
                    });

                document.getElementById('ob-jhn-done-btn')
                    ?.addEventListener('click', function() {
                        _hideOnboardingCard();
                        _goToStep(OB_STEP.FINAL_COMPLETE);
                    });
            }, 800);
        });
    }

    // JOH-5: Flow（ROM FLOWと役割分離。愛→御子→信じる者→命の展開）
    function _renderJohn316FlowStep() {
        if (!window.AppBridge || !window.AppBridge.activateFlowCompare) {
            // bridgeなければ即完了へ
            _goToStep(OB_STEP.FINAL_COMPLETE);
            return;
        }

        _forceShowCompareOnMobile();

        window.AppBridge.activateFlowCompare().then(function() {
            // Flow描画完了後に16節へスクロール＋ハイライト
            setTimeout(function() { _scrollAndHighlightVerse16(); }, 400);
            // Flow描画完了を待ってからカードを出す
            setTimeout(function() {
                _renderOnboardingCard({
                    title: _obT('joh_flow2', '原語の語順で、流れを見てみましょう'),
                    body:  _obT('body_jhn_flow', '語が、どのようにつながっているか追ってみてください。'),
                    actions: `
                        <button id="ob-jhn-final-btn" class="ob-btn">
                            ${_obT('gotItBtn', 'わかった')}
                        </button>
                    `
                });

                document.getElementById('ob-jhn-final-btn')
                    ?.addEventListener('click', function() {
                        _hideOnboardingCard();
                        _goToStep(OB_STEP.FINAL_COMPLETE);
                    });
            }, 900);
        });
    }

    // FINAL_COMPLETE: 全onboarding完了
    function _renderFinalCompleteStep() {
        _state.onboardingComplete = true;
        _saveState();
        _clearMobileCompareOverride();

        _renderOnboardingCard({
            title: _obT('joh_complete', '今日見えたつながりが、これからも読むたびに増えていきます'),
            body:  '',
            actions: `
                <button id="ob-final-close-btn" class="ob-btn">
                    ${_obT('keepReadingBtn', '読み続ける')}
                </button>
            `
        });

        document.getElementById('ob-final-close-btn')
            ?.addEventListener('click', function() {
                _hideOnboardingCard();
            });
    }

    /* ── Tiny Hint（ダークトースト統一） ─────────────── */
    function _showHint(message, opts) {
        opts = opts || {};
        if (opts.id && _currentHintId === opts.id) return;
        _currentHintId = opts.id || null;
        _clearHint();
        const el = document.createElement('div');
        el.className = 'ob-hint';
        if (opts.cssClass) el.classList.add(opts.cssClass);
        el.style.pointerEvents = 'none';
        el.textContent = message;

        const position = opts.position || 'bottom-center';
        if (position === 'bottom-center') {
            el.classList.add('ob-hint--bottom-center');
            el.style.bottom = 'calc(88px + env(safe-area-inset-bottom, 0px))';
        } else if (position === 'near-element' && opts.anchorEl) {
            /* anchorEl の rect を DOM 追加前に読む（forced reflow 防止） */
            _positionNearElement(el, opts.anchorEl);
        }

        document.body.appendChild(el);
        _activeHintEl = el;

        requestAnimationFrame(function() { requestAnimationFrame(function() {
            el.classList.add('ob-hint--visible');
        }); });

        const duration = (opts.duration !== undefined) ? opts.duration : HINT_AUTO_DISMISS_MS;
        if (duration > 0) {
            _hintTimer = setTimeout(function() { _dismissHint(el); }, duration);
        }
    }

    function _positionNearElement(hintEl, anchorEl) {
        /* ── 読み取りフェーズ（すべてまとめて実行） ── */
        const rect   = anchorEl.getBoundingClientRect();
        const vw     = window.innerWidth;
        const vh     = window.innerHeight;
        const hintW  = Math.min(240, vw * 0.82);
        const margin = 14;
        /* --sab は変わらないのでキャッシュ済み値を使う（getComputedStyle は呼ばない） */
        const safeB  = _positionNearElement._sabCache !== undefined
            ? _positionNearElement._sabCache
            : (_positionNearElement._sabCache =
                parseInt(getComputedStyle(document.documentElement)
                    .getPropertyValue('--sab') || '0', 10) || 0);
        const viewH  = vh - safeB;

        /* ── 計算フェーズ ── */
        let left = rect.right + margin + 6;
        let top  = rect.top - 4;
        if (left + hintW > vw - margin) { left = rect.left - hintW - margin - 6; }
        if (left < margin) {
            left = Math.max(margin, (vw - hintW) / 2);
            top  = rect.bottom + margin;
        }
        const hintH = 70;
        if (top + hintH > viewH - margin) { top = rect.top - hintH - margin; }
        if (top < margin) top = margin;

        /* ── 書き込みフェーズ（読み取り後にまとめて実行） ── */
        hintEl.style.left     = left  + 'px';
        hintEl.style.top      = top   + 'px';
        hintEl.style.maxWidth = hintW + 'px';
    }

    function _cancelPulse() {
        if (_pulseEl) {
            _pulseEl.classList.remove('ob-pulse');
            if (_pulseEl.getAttribute('data-ob-affordance') === 'true') {
                _pulseEl.style.background = '';
                _pulseEl.removeAttribute('data-ob-affordance');
            }
            _pulseEl = null;
        }
        // Rev.9: _pulseGarInFlow が複数チップに ob-pulse を付けるため全消し
        document.querySelectorAll('.ob-pulse').forEach(function(el) {
            el.classList.remove('ob-pulse');
        });
        _hideFocusOverlay();
    }

    /* ── フォーカスオーバーレイ ─────────────────────────
       アンカー語の位置にカットアウトを置き、
       それ以外の操作を視覚・インタラクション両面で封じる。
    ─────────────────────────────────────────────── */
var _focusReposition = null;

    function _showFocusOverlay(anchorEl) {
        _hideFocusOverlay();

        /* アンカー語矩形（パディング付き）を計算 */
        var pad = 6;
        function _getRects() {
            var r = anchorEl.getBoundingClientRect();
            return {
                top:    r.top    - pad,
                left:   r.left   - pad,
                right:  r.right  + pad,
                bottom: r.bottom + pad,
                w:      r.width  + pad * 2,
                h:      r.height + pad * 2,
            };
        }

        /* 4分割パネルを生成 */
        var ids = ['ob-fp-top','ob-fp-bottom','ob-fp-left','ob-fp-right'];
        ids.forEach(function(id) {
            var el = document.createElement('div');
            el.id = id;
            el.className = 'ob-focus-panel';
            document.body.appendChild(el);
        });

        /* アンカー輪郭リング */
        var ring = document.createElement('div');
        ring.id = 'ob-focus-ring';
        ring.className = 'ob-focus-ring';
        document.body.appendChild(ring);

        function _setPos(el, styles) {
            var props = ['top','bottom','left','right','width','height'];
            props.forEach(function(p) { el.style[p] = ''; });
            Object.keys(styles).forEach(function(p) { el.style[p] = styles[p]; });
        }

        function _position() {
            /* ── 読み取りフェーズ（reflow は1回のみ） ── */
            var rc = _getRects();
            var vw = window.innerWidth;
            var vh = window.innerHeight;
            var topEl  = document.getElementById('ob-fp-top');
            var botEl  = document.getElementById('ob-fp-bottom');
            var lftEl  = document.getElementById('ob-fp-left');
            var rgtEl  = document.getElementById('ob-fp-right');

            /* ── 書き込みフェーズ（読み取り後にまとめて実行） ── */
            if (topEl) _setPos(topEl, { top:'0', left:'0', right:'0', height: Math.max(0, rc.top) + 'px' });
            if (botEl) _setPos(botEl, { top: Math.min(vh, rc.bottom) + 'px', left:'0', right:'0', bottom:'0' });
            if (lftEl) _setPos(lftEl, { top: Math.max(0, rc.top) + 'px', left:'0', width: Math.max(0, rc.left) + 'px', height: rc.h + 'px' });
            if (rgtEl) _setPos(rgtEl, { top: Math.max(0, rc.top) + 'px', left: Math.min(vw, rc.right) + 'px', right:'0', height: rc.h + 'px' });
            _setPos(ring, { left: rc.left + 'px', top: rc.top + 'px', width: rc.w + 'px', height: rc.h + 'px' });
        }

        _position();
        _focusReposition = _position;
        window.addEventListener('scroll', _position, { passive: true });
        window.addEventListener('resize', _position, { passive: true });
    }

    function _hideFocusOverlay() {
        ['ob-fp-top','ob-fp-bottom','ob-fp-left','ob-fp-right','ob-focus-ring'].forEach(function(id) {
            var el = document.getElementById(id);
            if (el) {
                el.style.opacity = '0';
                setTimeout(function() { el.remove(); }, 380);
            }
        });
        if (_focusReposition) {
            window.removeEventListener('scroll', _focusReposition);
            window.removeEventListener('resize', _focusReposition);
            _focusReposition = null;
        }
    }

    function _dismissHint(el) {
        if (!el || !el.parentNode) return;
        el.classList.remove('ob-hint--visible');
        el.classList.add('ob-hint--fade');
        setTimeout(function() { el.remove(); }, 600);
        if (_activeHintEl === el) _activeHintEl = null;
    }

    function _clearHint() {
        clearTimeout(_hintTimer);
        if (_activeHintEl) { _dismissHint(_activeHintEl); _activeHintEl = null; }
        _currentHintId = null;
    }

    /* ── モバイルヒント ───────────────────────────────── */
    function _showMobileHint(message) {
        const existing = document.querySelector('.ob-mobile-hint');
        if (existing) existing.remove();
        const el = document.createElement('div');
        el.className = 'ob-mobile-hint';
        el.textContent = message;
        document.body.appendChild(el);
        requestAnimationFrame(function() { requestAnimationFrame(function() {
            el.classList.add('ob-mobile-hint--visible');
        }); });
        setTimeout(function() {
            el.classList.remove('ob-mobile-hint--visible');
            setTimeout(function() { el.remove(); }, 500);
        }, 3800);
    }

    /* ── Flow ヒント ──────────────────────────────────── */
    function _showFlowHint() {
        const wrap = document.getElementById('reading-notes-wrap');
        if (!wrap) return;
        const old = wrap.querySelector('.ob-flow-hint');
        if (old) old.remove();
        const el = document.createElement('div');
        el.className = 'ob-flow-hint';
        // 短文化：「見るだけでいい」を前面に。初学者への敷居を下げる。
        el.innerHTML =
            '<span class="ob-flow-hint-icon">↓</span>' +
            '<span>' + _obT('flowHint', '文が、つながって流れています。原文では「だから」「なぜなら」などで話がつながりながら進みます。他の接続も押してみてください。') + '</span>';
        wrap.insertBefore(el, wrap.firstChild);
        requestAnimationFrame(function() { requestAnimationFrame(function() {
            el.classList.add('ob-flow-hint--visible');
        }); });
        setTimeout(function() {
            el.style.transition = 'opacity 1.2s ease';
            el.style.opacity = '0';
            setTimeout(function() { el.remove(); }, 1300);
        }, 10000);
    }

    /* ── 2回目訪問ナッジ ─────────────────────────────────
       初回OB完了後、2回目訪問でFlow体験へ静かに誘う。
    ─────────────────────────────────────────────── */
    function _showReturnNudge() {
        if (_state.returnNudgeSeen) return;
        if (document.getElementById('ob-return-nudge')) return;

        _state.returnNudgeSeen = true;
        _saveState();

        const isMobile = window.innerWidth <= 900;
        const el = document.createElement('div');
        el.id = 'ob-return-nudge';
        el.style.cssText = [
            'position: fixed',
            isMobile ? 'bottom: calc(env(safe-area-inset-bottom, 16px) + 80px)' : 'bottom: 100px',
            'left: 50%',
            'transform: translateX(-50%) translateY(8px)',
            'z-index: 9200',
            'background: rgba(255,255,255,0.99)',
            'border: 1px solid rgba(90,110,130,0.20)',
            'border-radius: 18px',
            'box-shadow: 0 8px 32px rgba(0,0,0,0.13), 0 2px 6px rgba(0,0,0,0.06)',
            'backdrop-filter: blur(14px)',
            '-webkit-backdrop-filter: blur(14px)',
            'padding: 20px 24px',
            'max-width: min(320px, 90vw)',
            'font-family: \'Noto Serif JP\', \'Georgia\', serif',
            'opacity: 0',
            'transition: opacity 0.5s ease, transform 0.5s cubic-bezier(0.4,0,0.2,1)',
        ].join(';');

        const body = document.createElement('div');
        body.style.cssText = [
            'font-size: 0.82rem',
            'line-height: 1.85',
            'color: rgba(29,29,31,0.78)',
            'letter-spacing: 0.01em',
            'margin-bottom: 16px',
        ].join(';');
        body.textContent = _obT('second_body', '前回は語を押しました。今日は、語順の流れを見てみましょう。');
        el.appendChild(body);

        /* VR-5-H-10-C: 旧 gf-tab-flow タブ click 依存を廃し、現行 Flow API
           window.AppBridge.openFlowTab() へ再配線。タブ UI は H-3 で削除済みのため
           hasFlowTab ガードも撤去し、Flow 導線ボタンを常時提示する。 */
        const flowBtn = document.createElement('button');
        flowBtn.style.cssText = [
            'width: 100%',
            'min-height: 44px',
            'background: rgba(90,110,130,0.11)',
            'border: 1.5px solid rgba(90,110,130,0.38)',
            'border-radius: 10px',
            'font-family: \'Noto Serif JP\', \'Georgia\', serif',
            'font-size: 0.82rem',
            'font-weight: 700',
            'color: rgba(29,29,31,0.88)',
            'cursor: pointer',
            'letter-spacing: 0.02em',
            '-webkit-tap-highlight-color: transparent',
            'touch-action: manipulation',
            'margin-bottom: 8px',
        ].join(';');
        flowBtn.textContent = _obT('flowBtn', 'Flowを見る　→');
        flowBtn.addEventListener('click', function() {
            el.style.opacity = '0';
            setTimeout(function() {
                el.remove();
                if (window.AppBridge && window.AppBridge.openFlowTab) {
                    window.AppBridge.openFlowTab();
                }
            }, 350);
        });
        el.appendChild(flowBtn);

        const dismiss = document.createElement('div');
        dismiss.style.cssText = [
            'font-size: 0.68rem',
            'color: rgba(29,29,31,0.30)',
            'cursor: pointer',
            'text-align: center',
            'letter-spacing: 0.01em',
            '-webkit-tap-highlight-color: transparent',
            'min-height: 36px',
            'line-height: 36px',
            'touch-action: manipulation',
        ].join(';');
        dismiss.textContent = _obT('laterBtn', 'あとで見る');
        dismiss.addEventListener('click', function() {
            el.style.opacity = '0';
            setTimeout(function() { el.remove(); }, 400);
        });
        el.appendChild(dismiss);
        document.body.appendChild(el);

        requestAnimationFrame(function() { requestAnimationFrame(function() {
            el.style.opacity = '1';
            el.style.transform = 'translateX(-50%) translateY(0)';
        }); });
    }

    /* VR-5-H-10-C: _showReturnToast は未呼び出し dead function のため削除。 */

    /* ── 初回専用バナー（視線誘導：後方互換スタブ） ─── */
    function _showWelcomeBanner() {
        // カード方式へ移行済み。_goToStep(OB_STEP.WELCOME) を使用。
    }

    function _showWelcomeBannerFirstWord() {
        // カード方式へ移行済み。_goToStep(OB_STEP.WELCOME) を使用。
    }

    function _hideWelcomeBanner() {
        _hideOnboardingCard();
    }

    /* ── Level Card ────────────────────────────────── */
    function _showLevelPrompt() {
        _renderLevelCard();
    }

    function _renderLevelCard() {

        _renderOnboardingCard({
            title: _obT('greek_q', 'ギリシャ語を学んだことがありますか？'),

            body: _obT('body_level', '読む深さを調整します'),

            actions: `
                <button id="ob-level-beginner" class="ob-btn">
                    ${_obT('levelBeginnerBtn', 'はじめて')}
                </button>

                <button id="ob-level-exp" class="ob-btn">
                    ${_obT('levelExpBtn', '少しあります')}
                </button>

                <button id="ob-level-skip" class="ob-text-btn">
                    ${_obT('laterBtn', 'あとで見る')}
                </button>
            `
        });

        document
            .getElementById('ob-level-beginner')
            ?.addEventListener('click', function() {

                _state.experiencedReader = false;
                _saveState();

                _hideOnboardingCard();
            });

        document
            .getElementById('ob-level-exp')
            ?.addEventListener('click', function() {

                _state.experiencedReader = true;
                _saveState();

                _hideOnboardingCard();
            });

        document
            .getElementById('ob-level-skip')
            ?.addEventListener('click', function() {

                _state.onboardingSkipped = true;
                _state.onboardingComplete = true;

                _saveState();

                _hideOnboardingCard();
            });
    }

    /* ── Purpose Card ──────────────────────────────── */
    function _showPurposePrompt() {
        _renderPurposeCard();
    }

    function _renderPurposeCard() {

        _renderOnboardingCard({
            title: _obT('how_q', 'どのように読みますか？'),

            body: _obT('body_purpose', 'よく使う方向へ調整します'),

            actions: `
                <button class="ob-purpose-btn ob-btn" data-purpose="personal">
                    ${_obT('purposePersonalBtn', '個人で読む')}
                </button>

                <button class="ob-purpose-btn ob-btn" data-purpose="sermon">
                    ${_obT('purposeSermonBtn', '礼拝・説教準備')}
                </button>

                <button class="ob-purpose-btn ob-btn" data-purpose="study">
                    ${_obT('purposeStudyBtn', '原語を学ぶ')}
                </button>
            `
        });

        document
            .querySelectorAll('.ob-purpose-btn')
            .forEach(function(btn) {

                btn.addEventListener('click', function() {

                    _state.purpose = btn.dataset.purpose;
                    _saveState();

                    _hideOnboardingCard();
                });
            });
    }

    function _hidePurposePrompt() {
        _hideOnboardingCard();
    }

    /* ── 軽量達成表示 ─────────────────────────────────── */
    function _showAchievement(message) {
        if (document.getElementById('ob-achievement')) return;

        const el = document.createElement('div');
        el.id = 'ob-achievement';
        el.style.cssText = [
            'position: fixed',
            'top: 52px',
            'left: 50%',
            'transform: translateX(-50%) translateY(-4px)',
            'z-index: 9100',
            'pointer-events: none',
            'background: rgba(255,255,255,0.99)',
            'border: 1px solid rgba(90,110,130,0.30)',
            'border-left: 4px solid rgba(90,110,130,0.65)',
            'border-radius: 20px',
            'box-shadow: 0 4px 20px rgba(0,0,0,0.12)',
            'padding: 9px 22px',
            'font-family: \'Noto Serif JP\', \'Georgia\', serif',
            'font-size: 0.82rem',
            'font-weight: 600',
            'color: rgba(29,29,31,0.88)',
            'letter-spacing: 0.02em',
            'white-space: nowrap',
            'opacity: 0',
            'transition: opacity 0.4s ease, transform 0.4s cubic-bezier(0.4,0,0.2,1)',
        ].join(';');
        el.textContent = message;
        document.body.appendChild(el);

        requestAnimationFrame(function() { requestAnimationFrame(function() {
            el.style.opacity  = '1';
            el.style.transform = 'translateX(-50%) translateY(0)';
        }); });

        setTimeout(function() {
            el.style.opacity = '0';
            el.style.transform = 'translateX(-50%) translateY(-3px)';
            setTimeout(function() { el.remove(); }, 500);
        }, 3200);
    }

    /* VR-5-H-10-C: _showExperiencedHint / _showExperiencedCompletionNudge は
       未呼び出し dead function（experiencedReader トラック未配線）のため削除。 */

    /* ── アンカー待機ポーリング ───────────────────────── */
    function _waitForAnchorAndPulse(attempt) {
        var card = _getOnboardingAnchor();
        if (card) {
            _attachPulse(card);
            return;
        }
        if (attempt >= 10) {
            console.warn('[Onboarding] anchor not found after 10 attempts → showing fallback');
            _showAnchorFallbackHint();
            return;
        }
        setTimeout(function() {
            _waitForAnchorAndPulse(attempt + 1);
        }, 200);
    }

    function _getOnboardingAnchor() {
        return document.querySelector('[data-onboarding-anchor="true"]');
    }

    function _attachPulseToFirstWord() {
        // γάρ を最優先アンカーとして探す
        var garCandidate =
            document.querySelector('[data-lemma="γάρ"]') ||
            (function() {
                var all = document.querySelectorAll('.word-card, [data-greek]');
                for (var i = 0; i < all.length; i++) {
                    var t = (all[i].textContent || '').trim();
                    if (t === 'γὰρ' || t === 'γαρ' || t === 'γάρ') return all[i];
                }
                return null;
            })() ||
            document.querySelector('[data-greek="γάρ"]');

        if (garCandidate) {
            garCandidate.setAttribute('data-onboarding-anchor', 'true');
            _attachPulse(garCandidate);
            _showGarConnectionHint(garCandidate);
            return;
        }

        // γάρ が無い場合は既存ロジックへ
        let card = _getOnboardingAnchor();

        if (!card) {
            console.warn('[Onboarding] anchor not found on first try, retrying…');
            requestAnimationFrame(function() {
                const retryCard = _getOnboardingAnchor();
                if (!retryCard) {
                    console.warn('[Onboarding] anchor not found after rAF retry → showing fallback');
                    _showAnchorFallbackHint();
                    return;
                }
                _attachPulse(retryCard);
            });
            return;
        }

        _attachPulse(card);
    }

    // γάρ 周辺の前後文に薄い接続ハイライトを演出する（軽量実装）
    function _showGarConnectionHint(garEl) {
        if (!garEl) return;

        /* ── 読み取りフェーズ ── */
        var container = garEl.closest('.verse-block, .verse-pair-left, [class*="verse"]');
        if (!container) return;
        var sentences = container.querySelectorAll('p, .sentence, .clause');
        if (sentences.length < 2) return;
        var highlights = [];
        sentences.forEach(function(s) {
            if (!s.contains(garEl)) highlights.push(s);
        });

        /* ── 書き込みフェーズ（rAF で遅延） ── */
        requestAnimationFrame(function() {
            highlights.forEach(function(s) {
                s.style.transition   = 'background 0.5s ease, box-shadow 0.5s ease';
                s.style.background   = 'rgba(90,110,130,0.05)';
                s.style.boxShadow    = 'inset 0 0 0 1px rgba(90,110,130,0.12)';
                s.style.borderRadius = '4px';
            });
            setTimeout(function() {
                highlights.forEach(function(s) {
                    s.style.background = '';
                    s.style.boxShadow  = '';
                });
            }, 3000);
        });
    }

    // STEP1: 16節ブロックにパルスを付ける
    function _attachPulseToVerse16() {
        var block = null;
        // verse-pair-left / verse-block で v-num=16 を探す
        var blocks = document.querySelectorAll('.verse-pair-left, .verse-block');
        for (var i = 0; i < blocks.length; i++) {
            var vEl = blocks[i].querySelector('.v-num');
            if (vEl && vEl.textContent.trim() === '16') {
                block = blocks[i];
                break;
            }
        }
        if (!block) {
            // フォールバック：先頭節
            block = document.querySelector('.verse-pair-left, .verse-block');
        }
        if (!block) return;

        // 画面内に見えていない場合はスクロールして見せる
        block.scrollIntoView({ behavior: 'smooth', block: 'center' });

        block.setAttribute('data-onboarding-anchor', 'true');
        _attachPulse(block);
    }

    // STEP2/4: γάρ の word-card または wlv-chip にパルスを付ける
    // Bug G fix: cb(garEl) を追加し、anchor セット完了後に _showGarSurroundGlow 等を
    // 確実に呼べるようにする。既存の無引数呼び出しはそのまま動作する。
    function _attachPulseToGar(attempt, cb) {
        attempt = attempt || 0;

        function _isGar(str) {
            var s = (str || '').normalize('NFC').toLowerCase();
            return s === 'γάρ' || s === 'γὰρ' || s === 'γαρ';
        }

        // data-greek / title / data-lemma で探す
        var garEl =
            document.querySelector('.word-card[data-greek="γάρ"]') ||
            document.querySelector('.word-card[data-greek="γὰρ"]') ||
            document.querySelector('[data-lemma="γάρ"]') ||
            (function() {
                var all = document.querySelectorAll('.word-card, .wlv-chip, [data-greek], [data-lemma]');
                for (var i = 0; i < all.length; i++) {
                    var el = all[i];
                    var g = (el.dataset && el.dataset.greek) || '';
                    var lemma = (el.dataset && el.dataset.lemma) || '';
                    var titleVal = el.getAttribute('title') || '';
                    if (_isGar(g) || _isGar(lemma) || _isGar(titleVal)) return el;
                }
                return null;
            })();

        // Rev.6: data-greek が設定されていない環境向け —
        // テキストコンテンツ「for」のうち、γάρに相当するチップを探す。
        // Study Panel の「原語の順序」ビューでは data-* なしで英語テキストのみのチップがある。
        // data-word-id や data-strongs などの属性も試みる。
        if (!garEl) {
            var allChips = document.querySelectorAll('.wlv-chip, .word-card, [class*="chip"], [class*="word"]');
            for (var i = 0; i < allChips.length; i++) {
                var chip = allChips[i];
                // γάρ の主な英訳は "for"。data-strongs="G1063" が γάρ に相当する。
                var strongs = (chip.dataset && chip.dataset.strongs) || chip.getAttribute('data-strongs') || '';
                var text    = (chip.textContent || '').trim().toLowerCase();
                if (strongs === 'G1063' || strongs === '1063') { garEl = chip; break; }
                // data-* がない場合: ギリシャ語属性チェック
                if (_isGar((chip.dataset && chip.dataset.greek) || '') ||
                    _isGar(chip.getAttribute('title') || '')) { garEl = chip; break; }
                // Rev.8: モバイル Study Panel では data-* なしで英語テキスト "for" のみのチップがある。
                // テキストが完全一致 "for" の場合を γάρ 候補とする（誤検知防止のため完全一致のみ）。
                if (text === 'for') { garEl = chip; break; }
            }
        }

        if (!garEl) {
            if (attempt < 15) {
                // DOM描画待ちリトライ（最大3秒）
                setTimeout(function() { _attachPulseToGar(attempt + 1, cb); }, 200);
            } else {
                console.warn('[Onboarding] γάρ not found in DOM after retries');
                if (cb) cb(null);
            }
            return;
        }

        // 既存の ob-gar-anchor をクリア
        document.querySelectorAll('[data-ob-gar-anchor="true"]').forEach(function(el) {
            el.removeAttribute('data-ob-gar-anchor');
        });
        garEl.setAttribute('data-ob-gar-anchor', 'true');

        _pulseEl = garEl;
        garEl.classList.add('ob-pulse');
        if (!_state.wordClicked) {
            garEl.style.background = 'rgba(90,110,130,0.07)';
            garEl.setAttribute('data-ob-affordance', 'true');
        }
        if (cb) cb(garEl);
    }

    // γάρ周辺の前後chipに薄いグロー（STEP2/4共通）
    function _showGarSurroundGlow() {
        /* ── 読み取りフェーズ ── */
        var garEl = document.querySelector('[data-ob-gar-anchor="true"]');
        if (!garEl) return;
        var stream = garEl.closest('.wlv-flow-stream, #word-list-view, .word-list');
        if (!stream) return;
        var chips = Array.from(stream.querySelectorAll('.wlv-chip, .word-card'));
        var idx = chips.indexOf(garEl);
        if (idx < 0) return;
        var targets = [];
        if (idx > 0)                targets.push(chips[idx - 1]);
        if (idx < chips.length - 1) targets.push(chips[idx + 1]);

        /* ── 書き込みフェーズ（rAF で遅延） ── */
        requestAnimationFrame(function() {
            targets.forEach(function(el) {
                el.style.transition = 'background 0.6s ease';
                el.style.background = 'rgba(90,110,130,0.07)';
            });
            setTimeout(function() {
                targets.forEach(function(el) { el.style.background = ''; });
            }, 4000);
        });
    }

    // STEP3: γάρ押下時の接続演出（前文・γάρ・後文ハイライト＋視線誘導）
    function _showGar16ConnectionEffect(garEl, cb) {
        _doGarConnectionEffect(garEl, cb);
    }

    // STEP5: γάρ押下時の接続演出（強調強め）
    function _showGar17ConnectionEffect(garEl, cb) {
        _doGarConnectionEffect(garEl, cb);
    }

    function _doGarConnectionEffect(garEl, cb) {
        if (!garEl) { if (cb) cb(); return; }

        /* ── 読み取りフェーズ（reflow を1回にまとめる） ── */
        var stream     = garEl.closest('.wlv-flow-stream, #word-list-view, .word-list');
        var chips      = stream ? Array.from(stream.querySelectorAll('.wlv-chip, .word-card')) : [];
        var idx        = chips.indexOf(garEl);
        var neighbors  = [];
        if (idx > 0)                neighbors.push(chips[idx - 1]);
        if (idx < chips.length - 1) neighbors.push(chips[idx + 1]);
        var afterEl    = (idx < chips.length - 1) ? chips[idx + 1] : null;
        var nextSib    = garEl.nextSibling;
        var parentNode = garEl.parentNode;

        /* ── 書き込みフェーズ（rAF で遅延：layout読み取り後に実施） ── */
        requestAnimationFrame(function() {
            // γάρ自身を強調
            garEl.style.transition   = 'background 0.3s ease, box-shadow 0.3s ease';
            garEl.style.background   = 'rgba(90,110,130,0.18)';
            garEl.style.boxShadow    = '0 0 0 3px rgba(90,110,130,0.25)';
            garEl.style.borderRadius = '4px';

            // 前後chipをハイライト
            neighbors.forEach(function(el) {
                el.style.transition   = 'background 0.5s ease';
                el.style.background   = 'rgba(90,110,130,0.09)';
                el.style.borderRadius = '4px';
            });

            // 後文を軽くインデント（視線誘導）
            if (afterEl) {
                afterEl.style.transition = 'margin-left 0.4s ease';
                afterEl.style.marginLeft = '8px';
                setTimeout(function() { afterEl.style.marginLeft = ''; }, 2500);
            }

            // 接続ライン（γάρの直後に薄いライン挿入）
            var lineEl = document.createElement('span');
            lineEl.id = 'ob-gar-line';
            lineEl.style.cssText = [
                'display:inline-block',
                'width:18px',
                'height:2px',
                'background:rgba(90,110,130,0.35)',
                'vertical-align:middle',
                'margin:0 3px',
                'border-radius:1px',
                'opacity:0',
                'transition:opacity 0.4s ease',
            ].join(';');
            if (nextSib && parentNode) {
                parentNode.insertBefore(lineEl, nextSib);
            }
            requestAnimationFrame(function() { lineEl.style.opacity = '1'; });

            // 観察時間（0.9秒）後にコールバック
            setTimeout(function() {
                garEl.style.background = '';
                garEl.style.boxShadow  = '';
                neighbors.forEach(function(el) { el.style.background = ''; });
                lineEl.style.opacity = '0';
                setTimeout(function() { lineEl.remove(); }, 500);
                if (cb) cb();
            }, 900);
        });
    }

    // STEP4: 17節へ自動スクロール＋Study Panel表示
    function _goToVerse17() {
        // 17節ブロックを探してクリックをシミュレート
        var blocks = document.querySelectorAll('.verse-pair-left, .verse-block');
        var block17 = null;
        for (var i = 0; i < blocks.length; i++) {
            var vEl = blocks[i].querySelector('.v-num');
            if (vEl && vEl.textContent.trim() === '17') {
                block17 = blocks[i];
                break;
            }
        }

        if (block17) {
            block17.scrollIntoView({ behavior: 'smooth', block: 'start' });
            // スクロール完了後にクリック
            setTimeout(function() {
                block17.click();
            }, 500);
        } else {
            console.warn('[Onboarding] verse 17 block not found');
        }
    }

    function _attachPulse(card) {
        _pulseEl = card;
        card.classList.add('ob-pulse');

        if (!_state.wordClicked) {
            card.style.background = 'rgba(90,110,130,0.07)';
            card.setAttribute('data-ob-affordance', 'true');
        }

        // フォーカスオーバーレイは使用しない。
        // ob-focus-panel の pointer-events:all が対象要素へのクリックを
        // 妨げるため、パルスアニメーションとカードのみで誘導する。
    }

    // anchor 未発見時の fallback トースト（Rev.2 でトースト統一）
    function _showAnchorFallbackHint() {
        if (document.getElementById('ob-anchor-fallback')) return;
        const el = document.createElement('div');
        el.id = 'ob-anchor-fallback';
        el.style.cssText = [
            'position: fixed',
            'bottom: calc(env(safe-area-inset-bottom, 16px) + 76px)',
            'left: 50%',
            'transform: translateX(-50%) translateY(6px)',
            'z-index: 9100',
            'pointer-events: none',
            'background: rgba(29,29,31,0.75)',
            'border-radius: 20px',
            'padding: 7px 18px',
            'max-width: min(260px, 86vw)',
            'font-family: \'Noto Serif JP\', \'Georgia\', serif',
            'font-size: 0.76rem',
            'font-weight: 500',
            'color: rgba(255,255,255,0.90)',
            'letter-spacing: 0.01em',
            'text-align: center',
            'opacity: 0',
            'transition: opacity 0.4s ease, transform 0.4s cubic-bezier(0.4,0,0.2,1)',
        ].join(';');
        el.textContent = _obT('tapWord', '気になる語をどれでも押してみてください');
        document.body.appendChild(el);
        requestAnimationFrame(function() { requestAnimationFrame(function() {
            el.style.opacity = '1';
            el.style.transform = 'translateX(-50%) translateY(0)';
        }); });
        setTimeout(function() {
            el.style.opacity = '0';
            setTimeout(function() { el.remove(); }, 600);
        }, 10000);
    }

    /* ── Empty State（語未選択時のStudy Panel案内） ──── */
    function _showEmptyState() {
        const wrap = document.getElementById('reading-notes-wrap');
        if (!wrap) return;
        if (document.getElementById('ob-empty-state')) return;

        const el = document.createElement('div');
        el.id = 'ob-empty-state';
        el.style.cssText = [
            'display: flex',
            'flex-direction: column',
            'align-items: center',
            'justify-content: center',
            'gap: 10px',
            'padding: 40px 24px',
            'font-family: \'Noto Serif JP\', \'Georgia\', serif',
            'font-size: 0.73rem',
            'line-height: 1.75',
            'color: rgba(29,29,31,0.52)',
            'letter-spacing: 0.02em',
            'text-align: center',
            'user-select: none',
            'pointer-events: none',
            'opacity: 0',
            'transition: opacity 0.6s ease',
        ].join(';');

        const isMobileView = window.innerWidth <= 900;

        // Rev.2: 超短文化。モバイルは「本文に戻る」1行のみ。
        const msg = document.createElement('div');
        msg.style.cssText = 'font-size:0.80rem;line-height:1.6;';
        msg.textContent = isMobileView
            ? _obT('tapVerseMobile', '← 本文の節を押してみましょう')
            : _obT('tapVerseDesktop', '↖ 節を押すと、語の一覧が現れます');

        el.appendChild(msg);
        wrap.insertBefore(el, wrap.firstChild);

        requestAnimationFrame(function() { requestAnimationFrame(function() {
            el.style.opacity = '1';
        }); });
    }

    function _hideEmptyState() {
        const el = document.getElementById('ob-empty-state');
        if (!el) return;
        el.style.opacity = '0';
        setTimeout(function() { el.remove(); }, 500);
    }

    /* ── 読み込みエリアヒント（下部トースト統一版） ───── */
    function _showReadingAreaHint() {
        if (_state.wordClicked) return;
        if (document.getElementById('ob-reading-hint')) return;

        // Rev.2: inline挿入をやめ、下部トーストで統一する
        const hint = document.createElement('div');
        hint.id = 'ob-reading-hint';
        hint.style.cssText = [
            'position: fixed',
            'bottom: calc(env(safe-area-inset-bottom, 16px) + 76px)',
            'left: 50%',
            'transform: translateX(-50%) translateY(6px)',
            'z-index: 9050',
            'pointer-events: none',
            'user-select: none',
            'background: rgba(29,29,31,0.75)',
            'border-radius: 20px',
            'padding: 7px 18px',
            'max-width: min(260px, 86vw)',
            'font-family: \'Noto Serif JP\', \'Georgia\', serif',
            'font-size: 0.76rem',
            'font-weight: 500',
            'color: rgba(255,255,255,0.90)',
            'letter-spacing: 0.01em',
            'text-align: center',
            'line-height: 1.55',
            'opacity: 0',
            'transition: opacity 0.4s ease, transform 0.4s cubic-bezier(0.4,0,0.2,1)',
        ].join(';');
        hint.textContent = _obT('tapVerseHint', '節を押すと、原語の語形一覧が開きます');
        document.body.appendChild(hint);

        requestAnimationFrame(function() { requestAnimationFrame(function() {
            hint.style.opacity = '1';
            hint.style.transform = 'translateX(-50%) translateY(0)';
        }); });

        setTimeout(function() { _hideReadingAreaHint(); }, 8000);
    }

    function _hideReadingAreaHint() {
        const el = document.getElementById('ob-reading-hint');
        if (!el) return;
        el.style.opacity = '0';
        el.style.transform = 'translateX(-50%) translateY(-4px)';
        setTimeout(function() { el.remove(); }, 500);
    }

    /* ── 初回タップ「驚き情報」────────────────────────
       WordInsight本文は変更禁止。構造のみ整理。
    ─────────────────────────────────────────────── */
    // EN parallel tables (選択は _getWordInsight() で I18N.lang により行う)
    /* SV（スウェーデン語）。JA 原文を源とし EN を参照。 */
    const _WORD_INSIGHTS_SV = {
        'ἠγάπησεν': 'Översättningar inleder ofta med ”så älskade Gud världen” – men i grundtexten kommer ”älskade” först, före subjektet.',
        'ἀγαπάω':   'Ordet som här översätts ”älska” bär en riktning av valt åtagande snarare än känsla – och det står längst fram.',
        'ἔδωκεν':   'Översättningar säger ”gav” på ett flytande sätt – men i grundtexten markerar det en enda, avslutad handling.',
        'μονογενῆ': 'Översättningar säger ”enfödde Son” – men grundtextens ord betyder ”den ende i sitt slag”, unik till sin natur.',
        'πιστεύων': 'Översättningar säger ”var och en som tror” i ett enda ord – men grundtextens form beskriver någon som fortfarande tror, just nu.',
        'ἀπόληται': 'Översättningar säger ”ska inte gå förlorad” i förbigående – men grundtexten pekar mot ”att inte hamna i ett tillstånd av förlorat”.',
        'αἰώνιον':  'Översättningar säger ”evigt liv” och pekar på tidens längd – men grundtextens ord pekar på livets kvalitet.',
        'οὕτως':    'Översättningar säger kort ”så” eller ”på detta sätt” – men i grundtexten samlar detta ord allt som kom förut.',
        'κόσμον':   'Översättningar säger ”världen” nästan i förbigående – men i grundtexten står detta ord på en plats som visar hur vid den kärleken är.',
        'οὖν':      'Översättningar utelämnar ibland detta ord – men i grundtexten för det hela flödet av det som kom förut fram till denna punkt.',
        'γάρ':      'Översättningar utelämnar ibland detta ord – men i grundtexten står det just här.',
    };
    const _DEFAULT_INSIGHT_SV = 'Ett ord som lätt läses förbi i översättning står här i grundtexten.';

    const _WORD_INSIGHTS_EXPERIENCED_SV = {
        'ἠγάπησεν': 'Verbet står först i meningen. ”Älskade” – handlingen – står före subjektet.',
        'ἀγαπάω':   'Ett annat verb än eros. Det som här översätts ”älska” bär en riktning av valt åtagande snarare än känslomässig dragning.',
        'ἔδωκεν':   'Aorist – en enda avslutad handling, inte pågående. Den tidsformsskillnaden tenderar att försvinna i översättning.',
        'μονογενῆ': '”Den ende i sitt slag” snarare än bara ”ende”. Ordet som översätts ”enfödde Son” bär något lite annorlunda.',
        'πιστεύων': 'Översättningar säger ”tror” som om det vore förfluten tid – men denna form är presens och pågående: en person som just nu är i färd med att tro.',
        'ἀπόληται': 'Bakom ”gå förlorad” finns en riktning: att inte hamna i ett tillstånd av att ha gått förlorad. Den nyansen tenderar att försvinna i översättning.',
        'αἰώνιον':  'Mer ”liv som hör till tidsåldern” än ”tid utan slut” – en kvalitativ snarare än kvantitativ läsning.',
        'οὕτως':    'Detta ord sammanfattar hela 3:14–15. Översättningar säger ”så” eller ”alltså” och går vidare, men hela det föregående sammanhanget samlas här.',
        'κόσμον':   'Ordet för kärlekens föremål. Guds blicks vidd samlas i detta ord.',
        'οὖν':      'Inte ett ord som står först i en mening – det förekommer här som en slutsats dragen av det som kom förut. Översättningar återger det ”därför” eller utelämnar det.',
        'γάρ':      'Översätts ”ty” eller ”därför att” – eller utelämnas. Här markerar det grunden för v. 16, och samma ord fortsätter in i v. 17.',
    };
    const _DEFAULT_INSIGHT_EXPERIENCED_SV = 'Det som läses som slätt i översättning behåller i grundtexten ett val av ordföljd eller struktur.';

    const _WORD_INSIGHTS_EN = {
        'ἠγάπησεν': 'Translations often open "God so loved the world" — but in the original, "loved" comes first, before the subject.',
        'ἀγαπάω':   'The word translated "love" here carries a direction of chosen commitment over emotion — and it is placed at the front.',
        'ἔδωκεν':   'Translations say "gave" in a flowing way — but in the original it marks a single, completed act.',
        'μονογενῆ': 'Translations say "only Son" — but the original word means "the one of its kind," unique in nature.',
        'πιστεύων': 'Translations say "whoever believes" in one word — but the original form describes someone still believing, right now.',
        'ἀπόληται': 'Translations say "should not perish" in passing — but the original points toward "not reaching a state of being lost."',
        'αἰώνιον':  'Translations say "eternal life," pointing to length of time — but the original word points to a quality of life.',
        'οὕτως':    'Translations say "so" or "in this way" briefly — but in the original this word gathers everything that came before.',
        'κόσμον':   'Translations say "the world" almost in passing — but in the original this word stands in a position that shows the breadth of that love.',
        'οὖν':      'Translations sometimes leave this word out — but in the original it carries the whole flow of what came before into this point.',
        'γάρ':      'Translations sometimes omit this word — but in the original it is placed right here.',
    };
    const _DEFAULT_INSIGHT_EN = 'A word that is easy to read past in translation is placed here in the original.';

    const _WORD_INSIGHTS_EXPERIENCED_EN = {
        'ἠγάπησεν': 'The verb comes first in the sentence. "Loved" — the action — is placed before the subject.',
        'ἀγαπάω':   'A different verb from eros. What is translated "love" here carries a direction of chosen commitment rather than emotional attraction.',
        'ἔδωκεν':   'Aorist — a single completed act, not ongoing. That tense distinction tends to disappear in translation.',
        'μονογενῆ': '"One of its kind" rather than simply "only." The word translated as "only Son" carries something slightly different.',
        'πιστεύων': 'Translations say "believes" as though past — but this form is present and ongoing: a person in the act of believing now.',
        'ἀπόληται': 'Behind "perish" is a direction: not reaching a state of having been lost. That nuance tends to disappear in translation.',
        'αἰώνιον':  'More "life belonging to the age" than "time without end" — a qualitative rather than quantitative reading.',
        'οὕτως':    'This word compresses all of 3:14–15. Translations say "so" or "thus" and move on, but the entire prior context is gathered here.',
        'κόσμον':   'The word for the object of love. The breadth of God\'s gaze converges in this word.',
        'οὖν':      'Not a sentence-initial word — it appears here as a conclusion drawn from what came before. Translations render it "therefore" or omit it.',
        'γάρ':      'Translated "for" or "because" — or omitted. Here it marks the foundation of v.16, and the same word continues into v.17.',
    };
    const _DEFAULT_INSIGHT_EXPERIENCED_EN = 'What reads as plain in translation retains in the original a choice of word order or structure.';

    // 初学者向け
    const _WORD_INSIGHTS = {
    'ἠγάπησεν': '翻訳では「神は世を愛された」と始まりますが、原文では「愛した」が最初に置かれています',
    'ἀγαπάω':   '翻訳の「愛する」は感情に読めますが、ここでは選び続ける意志として前に出ています',
    'ἔδωκεν':   '翻訳では「与えた」と流れますが、原文では一度きりの行為として切り取られています',
    'μονογενῆ': '翻訳の「ひとり子」は数に読めますが、原文では「同種で唯一の」という置かれ方をしています',
    'πιστεύων': '翻訳では「信じる者」と一語ですが、原文では「今この瞬間も信じ続けている人」という形になっています',
    'ἀπόληται': '翻訳では「滅びないで」と通り過ぎますが、原文では「失われた状態にならない」という方向で書かれています',
    'αἰώνιον':  '翻訳の「永遠の命」は時間の長さに読めますが、原文では命の質を指す語が置かれています',
    'οὕτως':    '翻訳では「このように」と短く訳されますが、原文ではそれ以前の文脈全体をここで受けています',
    'κόσμον':   '翻訳では「世を」と小さく見えますが、原文ではこの語が愛の広さを示す位置に置かれています',
    'οὖν':      '翻訳では訳されないこともある語ですが、原文では前の流れ全体をここで引き受けています',
    'γάρ':      '翻訳では省かれることがある語です。原文ではここに置かれています',
};
const _DEFAULT_INSIGHT = '翻訳では見えにくくなっている語が、ここに置かれています';

    // 中級者向け
    const _WORD_INSIGHTS_EXPERIENCED = {
    'ἠγάπησεν': '動詞が文の先頭に置かれています。「愛した」という行為が、主語より先に前に出ている構造です',
    'ἀγαπάω':   '感情的な引力（eros）とは別の動詞です。翻訳の「愛する」より、意志的に選ぶ方向の語が置かれています',
    'ἔδωκεν':   '「与え続けた」ではなく完結した一度の贈与として切り取られています。翻訳では時制の差が消えています',
    'μονογενῆ': '「ひとり子」より「同種でただひとりの」という置かれ方の語です。翻訳の「唯一」とは届いている意味が少しずれています',
    'πιστεύων': '翻訳では「信じる者」と過去的に読めますが、原文では今も続いている状態として書かれています',
    'ἀπόληται': '「滅びない」の背後に「失われた状態に至らない」という方向があります。翻訳では消えているニュアンスです',
    'αἰώνιον':  '時間の長さより「世界の質」に属する命として置かれています。翻訳の「永遠」とは届く先が少し違います',
    'οὕτως':    '3:14–15 全体を一語で受けています。翻訳では「このように」と短く通り過ぎますが、ここで前の文脈が圧縮されています',
    'κόσμον':   '愛の対象として置かれた語です。翻訳の「世を」より、神の眼差しの広さがここに集まっている構造に見えます',
    'οὖν':      '文頭には来ない語で、前節の流れを受けてここで帰結を示しています。翻訳では訳されないか「だから」で通過します',
    'γάρ':      '翻訳では「なぜなら」と訳されるか、省かれます。ここでは16節の根拠として置かれており、17節でも同じ語が続きます',
};
const _DEFAULT_INSIGHT_EXPERIENCED = '翻訳では平らに見える箇所に、原文では語順や構造の選択が残っています';

    /* ── インサイト取得（将来の専門用語レイヤーへの拡張口） ───
       readerLevel: 'beginner' | 'experienced'（現在は2段階）
       将来は 'advanced' を追加し lemma/morphology 表示を追加可能。
       今回は構造整理のみ。専門用語の実際の追加は禁止。
    ─────────────────────────────────────────────── */
    function _getReaderLevel() {
        if (_state.experiencedReader) { return 'experienced'; }
        return 'beginner';
    }

    function _getWordInsight(greek) {
        var isEn = window.I18N && I18N.contentLang === 'en';
        var isSv = window.I18N && I18N.lang === 'sv';
        var level = _getReaderLevel();
        switch (level) {
            case 'experienced':
                if (isSv) return _WORD_INSIGHTS_EXPERIENCED_SV[greek] || _DEFAULT_INSIGHT_EXPERIENCED_SV;
                if (isEn) return _WORD_INSIGHTS_EXPERIENCED_EN[greek] || _DEFAULT_INSIGHT_EXPERIENCED_EN;
                return _WORD_INSIGHTS_EXPERIENCED[greek] || _DEFAULT_INSIGHT_EXPERIENCED;
            // case 'advanced': // 将来: lemma/morphology層をここに追加
            //     return _WORD_INSIGHTS_ADVANCED[greek] || _DEFAULT_INSIGHT_ADVANCED;
            case 'beginner':
            default:
                if (isSv) return _WORD_INSIGHTS_SV[greek] || _DEFAULT_INSIGHT_SV;
                if (isEn) return _WORD_INSIGHTS_EN[greek] || _DEFAULT_INSIGHT_EN;
                return _WORD_INSIGHTS[greek] || _DEFAULT_INSIGHT;
        }
    }

    function _showWordInsight(clickedEl) {
        let greek = '';
        if (clickedEl && clickedEl.dataset && clickedEl.dataset.greek) {
            greek = clickedEl.dataset.greek;
        } else {
            const anchor = document.querySelector('[data-onboarding-anchor="true"]');
            if (anchor && anchor.dataset && anchor.dataset.greek) {
                greek = anchor.dataset.greek;
            }
        }
        const insight = _getWordInsight(greek);

        const el = document.createElement('div');
        el.id = 'ob-word-insight';
        // Rev.3: pointer-events: auto に変更（保存ボタンのため）
        el.style.cssText = [
            'position: fixed',
            'top: 56px',
            'left: 50%',
            'transform: translateX(-50%)',
            'z-index: 9200',
            'background: rgba(255,255,255,0.97)',
            'border: 0.5px solid rgba(90,110,130,0.18)',
            'border-radius: 14px',
            'box-shadow: 0 2px 18px rgba(0,0,0,0.09)',
            'backdrop-filter: blur(10px)',
            '-webkit-backdrop-filter: blur(10px)',
            'padding: 10px 20px 8px',
            'font-family: \'Noto Serif JP\', \'Georgia\', serif',
            'max-width: min(320px, 88vw)',
            'opacity: 0',
            'transition: opacity 0.45s ease',
        ].join(';');

        // インサイト本文（変更禁止）
        const insightText = document.createElement('div');
        insightText.style.cssText = [
            'font-size: 0.73rem',
            'font-weight: 400',
            'line-height: 1.7',
            'color: rgba(29,29,31,0.62)',
            'letter-spacing: 0.02em',
            'text-align: center',
            'white-space: normal',
        ].join(';');
        insightText.textContent = insight;
        el.appendChild(insightText);

        // Rev.3: 神学安全性 — 学習体験を壊さない軽い免責1行
        const disclaimer = document.createElement('div');
        disclaimer.style.cssText = [
            'font-size: 0.62rem',
            'color: rgba(29,29,31,0.28)',
            'text-align: center',
            'letter-spacing: 0.02em',
            'margin-top: 4px',
        ].join(';');
        disclaimer.textContent = _obT('disclaimer', 'これは一つの読み方です');
        el.appendChild(disclaimer);

        // Rev.3: 「後で読む」軽量保存ボタン（中級者の蓄積感を作る）
        // UI非表示化：保存ロジック・イベント・app_saved_insightsは変更せず、
        // 行全体をdisplay:noneにして見た目からのみ除去する（レイアウト幅は発生しない）。
        const saveRow = document.createElement('div');
        saveRow.style.cssText = [
            'display: none',
            'justify-content: flex-end',
            'margin-top: 6px',
        ].join(';');
        const saveBtn = document.createElement('button');
        saveBtn.style.cssText = [
            'background: none',
            'border: none',
            'padding: 4px 2px',
            'font-family: \'Noto Serif JP\', \'Georgia\', serif',
            'font-size: 0.62rem',
            'color: rgba(90,110,130,0.55)',
            'cursor: pointer',
            'letter-spacing: 0.02em',
            '-webkit-tap-highlight-color: transparent',
            'touch-action: manipulation',
            'min-height: 28px',
        ].join(';');
        saveBtn.textContent = _obT('saveLater', '後で読む　＋');
        saveBtn.addEventListener('click', function() {
            try {
                var saved = JSON.parse(localStorage.getItem('app_saved_insights') || '[]');
                var entry = { greek: greek, insight: insight, savedAt: Date.now() };
                saved = saved.filter(function(s) { return s.greek !== greek; });
                saved.unshift(entry);
                if (saved.length > 30) { saved = saved.slice(0, 30); }
                localStorage.setItem('app_saved_insights', JSON.stringify(saved));
            } catch (_) {}
            saveBtn.textContent = _obT('saved', '保存しました　✓');
            saveBtn.style.color = 'rgba(90,110,130,0.88)';
            saveBtn.disabled = true;
        });
        saveRow.appendChild(saveBtn);
        el.appendChild(saveRow);

        document.body.appendChild(el);

        requestAnimationFrame(function() { requestAnimationFrame(function() {
            el.style.opacity = '1';
        }); });

        // 自動消去は4秒に延長（ボタン操作の余裕を確保）
        setTimeout(function() {
            el.style.opacity = '0';
            setTimeout(function() { el.remove(); }, 500);
        }, 4000);
    }

    function _showCompletionCTA() {
        if (document.getElementById('ob-completion-cta')) return;

        const el = document.createElement('div');
        el.id = 'ob-completion-cta';
        el.style.cssText = [
            'position: fixed',
            'bottom: calc(env(safe-area-inset-bottom, 16px) + 16px)',
            'left: 50%',
            'transform: translateX(-50%) translateY(8px)',
            'z-index: 9200',
            'background: rgba(255,255,255,0.99)',
            'border: 1px solid rgba(90,110,130,0.28)',
            'border-radius: 16px',
            'box-shadow: 0 8px 36px rgba(0,0,0,0.16), 0 2px 8px rgba(0,0,0,0.08)',
            'backdrop-filter: blur(14px)',
            '-webkit-backdrop-filter: blur(14px)',
            'padding: 16px 22px',
            'font-family: \'Noto Serif JP\', \'Georgia\', serif',
            'display: flex',
            'flex-direction: column',
            'align-items: center',
            'gap: 12px',
            'max-width: min(320px, 88vw)',
            'opacity: 0',
            'transition: opacity 0.5s ease, transform 0.5s cubic-bezier(0.4,0,0.2,1)',
            'cursor: default',
        ].join(';');

        const message = document.createElement('div');
        message.style.cssText = [
            'font-size: 0.82rem',
            'font-weight: 500',
            'color: rgba(29,29,31,0.82)',
            'letter-spacing: 0.01em',
            'line-height: 1.65',
            'text-align: center',
        ].join(';');
        message.textContent = _obT('gotIt', '原語で読む感覚、少し掴めましたか');

        const btn = document.createElement('button');
        btn.style.cssText = [
            'background: rgba(90,110,130,0.12)',
            'border: 1.5px solid rgba(90,110,130,0.45)',
            'border-radius: 10px',
            'padding: 10px 22px',
            'min-height: 44px',
            'font-family: \'Noto Serif JP\', \'Georgia\', serif',
            'font-size: 0.82rem',
            'font-weight: 600',
            'color: rgba(29,29,31,0.88)',
            'cursor: pointer',
            'letter-spacing: 0.01em',
            'transition: background 0.18s ease',
            '-webkit-tap-highlight-color: transparent',
            'touch-action: manipulation',
            'width: 100%',
        ].join(';');
        btn.textContent = _obT('nextVerse', '次の節へ進む　→');

        const dismiss = document.createElement('div');
        dismiss.style.cssText = [
            'font-size: 0.65rem',
            'color: rgba(29,29,31,0.32)',
            'cursor: pointer',
            'letter-spacing: 0.01em',
            '-webkit-tap-highlight-color: transparent',
            'min-height: 32px',
            'line-height: 32px',
        ].join(';');
        dismiss.textContent = _obT('exploreFreely', 'あとで自由に探す');

        // Rev.1: フォールバック3段階で「押したら必ず何か起きる」を保証
        btn.addEventListener('click', function() {
            el.style.opacity = '0';
            setTimeout(function() { el.remove(); }, 500);

            if (typeof navigateNextVerse === 'function') {
                navigateNextVerse();
            } else if (typeof _navigateVerse === 'function') {
                _navigateVerse(1);
            } else {
                var chapterLink = document.querySelector('[data-chapter-list], .chapter-list-btn, #chapter-list-btn');
                if (chapterLink) {
                    chapterLink.click();
                } else {
                    console.info('[Onboarding] CTA closed, no navigation target found');
                }
            }
        });

        dismiss.addEventListener('click', function() {
            el.style.opacity = '0';
            setTimeout(function() { el.remove(); }, 400);
        });

        el.appendChild(message);
        el.appendChild(btn);
        el.appendChild(dismiss);
        document.body.appendChild(el);

        requestAnimationFrame(function() { requestAnimationFrame(function() {
            el.style.opacity = '1';
            el.style.transform = 'translateX(-50%) translateY(0)';
        }); });
    }

    /* ── 完了後の継続誘導 ──────────────────────────────── */
    function _showContinuationNudge() {
        if (_activeHintEl) return;

        const el = document.createElement('div');
        el.id = 'ob-continuation';
        el.style.cssText = [
            'position: fixed',
            'bottom: 28px',
            'left: 50%',
            'transform: translateX(-50%)',
            'z-index: 9000',
            'pointer-events: none',
            'background: rgba(255,255,255,0.90)',
            'border: 0.5px solid rgba(0,0,0,0.08)',
            'border-radius: 16px',
            'box-shadow: 0 2px 14px rgba(0,0,0,0.06)',
            'backdrop-filter: blur(8px)',
            '-webkit-backdrop-filter: blur(8px)',
            'padding: 8px 20px',
            'font-family: \'Noto Serif JP\', \'Georgia\', serif',
            'font-size: 0.71rem',
            'color: rgba(29,29,31,0.42)',
            'letter-spacing: 0.02em',
            'text-align: center',
            'white-space: nowrap',
            'opacity: 0',
            'transition: opacity 0.5s ease',
        ].join(';');
        el.textContent = _obT('otherChapters', '他の章でも、同じように読めます');
        document.body.appendChild(el);

        requestAnimationFrame(function() { requestAnimationFrame(function() {
            el.style.opacity = '1';
        }); });

        setTimeout(function() {
            el.style.opacity = '0';
            setTimeout(function() { el.remove(); }, 600);
        }, 5000);
    }

    /* VR-5-H-10-C: _showValueSummary は未呼び出し dead function のため削除。 */

    /* VR-5-H-10-C: _showFlowTabNudge は未呼び出し dead function（旧 gf-tab-flow
       タブ誘導バッジ）のため削除。 */

})();
