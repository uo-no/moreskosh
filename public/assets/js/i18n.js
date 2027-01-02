/* ══════════════════════════════════════════════════════════════
   i18n core — Phase 1a (English Showcase)

   UI strings are managed per LANGUAGE (not per translation).
   - Japanese is the default and stays in the code as the fallback
     value at every call site:  T('mode.WORD_ORDER', '語順で読む')
   - Other languages live in dictionary files: assets/i18n/<lang>.json
     A missing key falls back to the Japanese string at the call site,
     so a partial dictionary can never blank out the UI.
   - Static HTML nodes opt in with data-i18n="key"; their original
     Japanese text content is the fallback.
   - Long pages (How to Use / Sources & Policies) swap as whole
     templates under the keys page.howto / page.appinfo.
   Language choice persists in localStorage 'app_lang' and switching
   reloads the page, so every surface re-renders in the new language.
   On a first visit (nothing stored) the language is detected from
   the browser and then persisted the same way — see the detection
   block below. A /ja/ or /en/ path prefix overrides both.
   ══════════════════════════════════════════════════════════════ */
(function () {
    'use strict';
    var STORAGE_KEY = 'app_lang';
    /* 'es'（スペイン語）は #722 で全面非公開（眠らせて残す）。復活するときは 'es' をここへ戻し、
       下のプレフィックスの正規表現と index.html・search-tool.html の言語メニューの es ボタン、
       public/_worker.js の 410 を戻す。辞書（assets/i18n/es.json）とデータは消していない。 */
    var SUPPORTED = ['ja', 'en', 'sv'];

    /* 内容言語（#115）：UI 言語とは別に「内容データ（グロス・辞書本文・IGSD 定義・形態ラベル等）を
       どの言語で出すか」を表す。ja／en／es／sv はいずれも恒等（SV も #235・#236 で全面対応済み。
       他言語への無言フォールバックは完成形としない）。将来、内容だけ別言語に寄せる UI 言語が
       出た場合のみ、ここに対応を足す。 */
    var CONTENT_LANG = {};

    /* UI 言語ごとの基準訳（既定の本文翻訳）。SV は暫定で WEB。Karl XII:s bibel（1873）の
       取り込み（#116）後は、ここを差し替えるだけで切り替わる（翻訳ID・書名等の整備は別項目）。 */
    var BASE_TRANSLATION = { ja: 'JA1955', en: 'WEB', es: 'RVR1909', sv: 'KARLXII1873' };

    /* Path-prefix language links (user decision, 2026-11-05):
       /ja/... and /en/... choose the UI language and remember it,
       so a link can be sent in a specific language, e.g.
       moreskosh.pages.dev/en/ROM/1/WO. The prefix is stripped via
       replaceState before the app router reads the path, so the
       router only ever sees its usual /BOOK/CH/... paths. A prefix
       link wins over the stored preference. */
    var pathLang = null;
    var pathPrefix = '';   /* 取り除いた元のプレフィックス（例 '/en'）。検索画面が URL 再構築時に保持する（#74） */
    try {
        var pm = window.location.pathname.match(/^\/(ja|en|sv)(?=\/|$)/);
        if (pm) {
            pathLang = pm[1];
            pathPrefix = pm[0];
            var rest = window.location.pathname.slice(pm[0].length) || '/';
            window.history.replaceState(null, '', rest + window.location.search + window.location.hash);
        }
    } catch (_) { /* keep the path as-is; routing falls back to defaults */ }

    var lang = 'ja';
    var hasSaved = false;
    try {
        var saved = localStorage.getItem(STORAGE_KEY);
        if (SUPPORTED.indexOf(saved) >= 0) { lang = saved; hasSaved = true; }
    } catch (_) { /* localStorage unavailable: detection still applies for the session */ }
    /* #1003：/biblered（旧約のヘブライ語）は日本語の画面だけ。この画面を日本語で出し、選んだ言語は書き換えない */
    var hebrewPath = !pathLang && /^\/biblered(\/|$)/.test(window.location.pathname);
    if (hebrewPath) {
        lang = 'ja';
    } else if (!hasSaved && !pathLang) {
        /* First visit (user decision, 2026-11-05): detect the UI language
           from the browser instead of always landing on Japanese. Walk
           navigator.languages in the visitor's own priority order and
           take the first language we support; if none matches, fall back
           to English (the Showcase audience is non-Japanese). The result
           is persisted, so detection happens exactly once — afterwards
           the stored preference rules, and the header/FAB toggle remains
           the way to change it. Priority overall:
           path prefix > stored preference > detection > Japanese.
           When a new language ships (e.g. 'es' joins SUPPORTED), browser
           matching picks it up with no change here. */
        var detected = 'en';
        try {
            var navLangs = (navigator.languages && navigator.languages.length)
                ? navigator.languages : [navigator.language || ''];
            for (var ni = 0; ni < navLangs.length; ni++) {
                var primary = String(navLangs[ni] || '').toLowerCase().split('-')[0];
                if (SUPPORTED.indexOf(primary) >= 0) { detected = primary; break; }
            }
        } catch (_) { /* no navigator info: keep English as the first-visit default */ }
        lang = detected;
        try { localStorage.setItem(STORAGE_KEY, detected); } catch (_) {}
    }
    if (pathLang) {
        lang = pathLang;
        try { localStorage.setItem(STORAGE_KEY, pathLang); } catch (_) {}
    }

    var state = { lang: lang, dict: null, fallback: null };

    function t(key, fallback) {
        if (state.lang !== 'ja' && state.dict && typeof state.dict[key] === 'string') {
            return state.dict[key];
        }
        /* SV：キー欠落時は en.json → 呼び出し側の日本語、の順（#115。sv.json は全キーを揃える前提の保険） */
        if (state.lang !== 'ja' && state.fallback && typeof state.fallback[key] === 'string') {
            return state.fallback[key];
        }
        return fallback != null ? fallback : null;
    }

    function applyStatic(root) {
        if (!root || !root.querySelectorAll) return;
        var nodes = root.querySelectorAll('[data-i18n]');
        for (var i = 0; i < nodes.length; i++) {
            var el = nodes[i];
            if (el.dataset.ja == null) el.dataset.ja = el.textContent;
            el.textContent = t(el.getAttribute('data-i18n'), el.dataset.ja);
        }
        var titled = root.querySelectorAll('[data-i18n-title]');
        for (var k = 0; k < titled.length; k++) {
            var tel = titled[k];
            if (tel.dataset.jaTitle == null) tel.dataset.jaTitle = tel.getAttribute('title') || '';
            tel.setAttribute('title', t(tel.getAttribute('data-i18n-title'), tel.dataset.jaTitle));
        }
        var labelled = root.querySelectorAll('[data-i18n-aria-label]');
        for (var m = 0; m < labelled.length; m++) {
            var lel = labelled[m];
            if (lel.dataset.jaAriaLabel == null) lel.dataset.jaAriaLabel = lel.getAttribute('aria-label') || '';
            lel.setAttribute('aria-label', t(lel.getAttribute('data-i18n-aria-label'), lel.dataset.jaAriaLabel));
        }
        var btns = root.querySelectorAll('[data-lang-btn]');
        for (var j = 0; j < btns.length; j++) {
            var active = btns[j].getAttribute('data-lang-btn') === state.lang;
            btns[j].classList.toggle('active', active);
            if (btns[j].classList.contains('lang-dd-opt')) {
                /* ドロップダウンの選択肢：現在の言語だけ aria-current="true" */
                if (active) btns[j].setAttribute('aria-current', 'true');
                else btns[j].removeAttribute('aria-current');
            } else {
                btns[j].setAttribute('aria-pressed', active ? 'true' : 'false');
            }
        }
        /* ドロップダウンのボタンに現在の言語の自国語名を出す */
        var NATIVE = { ja: '日本語', en: 'English', es: 'Español', sv: 'Svenska' };
        var curs = root.querySelectorAll('[data-lang-cur]');
        for (var c = 0; c < curs.length; c++) {
            curs[c].textContent = NATIVE[state.lang] || state.lang;
            /* 読み上げの名前にも、見えている言語名を入れる（「言語：日本語」「Language: English」） */
            var ddBtn = curs[c].closest('.lang-dd-btn');
            if (ddBtn) ddBtn.setAttribute('aria-label', t('menu.language', '言語') + (state.lang === 'ja' ? '：' : ': ') + curs[c].textContent);
        }
    }

    var _origMeta = null;
    function _captureOrigMeta() {
        if (_origMeta) return;
        var og = document.querySelector('meta[property="og:title"]');
        var tw = document.querySelector('meta[name="twitter:title"]');
        _origMeta = {
            docTitle: document.title,
            ogTitle: og ? og.getAttribute('content') : null,
            twTitle: tw ? tw.getAttribute('content') : null
        };
    }

    function applyMeta() {
        document.documentElement.lang = state.lang === 'ja' ? 'ja' : state.lang;
        _captureOrigMeta();
        var desc = t('meta.description');
        if (desc) {
            var md = document.querySelector('meta[name="description"]');
            if (md) md.setAttribute('content', desc);
            var ogDesc = document.querySelector('meta[property="og:description"]');
            if (ogDesc) ogDesc.setAttribute('content', desc);
            var twDesc = document.querySelector('meta[name="twitter:description"]');
            if (twDesc) twDesc.setAttribute('content', desc);
        }
        if (state.lang !== 'ja') {
            var titleStr = t('meta.title');
            if (titleStr) {
                document.title = titleStr;
                var ogT = document.querySelector('meta[property="og:title"]');
                if (ogT) ogT.setAttribute('content', titleStr);
                var twT = document.querySelector('meta[name="twitter:title"]');
                if (twT) twT.setAttribute('content', titleStr);
            }
        } else if (_origMeta) {
            if (_origMeta.docTitle) document.title = _origMeta.docTitle;
            var ogT2 = document.querySelector('meta[property="og:title"]');
            if (ogT2 && _origMeta.ogTitle != null) ogT2.setAttribute('content', _origMeta.ogTitle);
            var twT2 = document.querySelector('meta[name="twitter:title"]');
            if (twT2 && _origMeta.twTitle != null) twT2.setAttribute('content', _origMeta.twTitle);
        }
    }

    function rerenderDynamic() {
        /* Mode lists may already be rendered; redraw them in the new
           language. Each renderer no-ops when its DOM is absent. */
        ['_sbRenderModesL0', '_mmpRenderModes', '_syncMobileLocationLabel', 'syncUIFromState', '_renderGenreTabs'].forEach(function (name) {
            if (typeof window[name] === 'function') {
                try { window[name](); } catch (_) { /* keep JA render */ }
            }
        });
    }

    function applyAll() {
        applyStatic(document);
        applyMeta();
        rerenderDynamic();
    }

    function setLang(next) {
        if (SUPPORTED.indexOf(next) < 0) return;
        try { localStorage.setItem(STORAGE_KEY, next); } catch (_) {}
        /* 検索画面は URL に言語プレフィックス（/en 等）を保持するため、リロード前に外す。
           残すと「プレフィックス＞保存設定」の優先順で、選んだ言語が上書きされ切り替わらない。 */
        try {
            var m2 = window.location.pathname.match(/^\/(ja|en|es|sv)(?=\/|$)/);
            if (m2) window.history.replaceState(null, '', (window.location.pathname.slice(m2[0].length) || '/') + window.location.search + window.location.hash);
        } catch (_) {}
        location.reload();
    }

    var ready = Promise.resolve();
    if (lang !== 'ja') {
        var _fetchDict = function (l) {
            return fetch(new URL('../assets/i18n/' + l + '.json', document.baseURI))
                .then(function (res) { return res.ok ? res.json() : null; });
        };
        /* 内容言語が別言語の場合（現在は無し）は、その辞書も保険として並行して読む。取れなくても無視 */
        var _fbLang = CONTENT_LANG[lang];
        var _fbP = _fbLang ? _fetchDict(_fbLang).catch(function () { return null; }) : Promise.resolve(null);
        ready = Promise.all([_fetchDict(lang), _fbP])
            .then(function (r) { state.fallback = r[1] && Object.keys(r[1]).length > 0 ? r[1] : null; return r[0]; })
            .then(function (dict) {
                if (dict && Object.keys(dict).length > 0) {
                    state.dict = dict;
                } else {
                    /* Dictionary unavailable or empty: every string
                       falls back to Japanese, so the effective language
                       IS Japanese. Keep html lang, the language buttons
                       and I18N.lang honest instead of claiming 'en'.
                       The stored preference is left untouched, so a
                       later load with a working dictionary still opens
                       in the chosen language. */
                    state.lang = 'ja';
                }
                applyAll();
            })
            .catch(function () { state.lang = 'ja'; applyAll(); });
    }

    document.addEventListener('DOMContentLoaded', function () {
        document.documentElement.lang = state.lang === 'ja' ? 'ja' : state.lang;
        if (state.dict) applyAll();
        else applyStatic(document);
    });

    window.I18N = {
        t: t,
        setLang: setLang,
        applyStatic: applyStatic,
        ready: ready,
        get lang() { return state.lang; },
        /* 内容データを出す言語（sv→en。他は UI 言語と同じ） */
        get contentLang() { return CONTENT_LANG[state.lang] || state.lang; },
        /* UI 言語の基準訳（翻訳ID） */
        get baseTranslation() { return BASE_TRANSLATION[state.lang] || 'JA1955'; },
        get pathPrefix() { return pathPrefix; },
    };
    /* Short global alias used across index.html renderers. */
    window.T = t;
})();
