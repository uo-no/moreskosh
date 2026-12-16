/* ══════════════════════════════════════════
   related-passages.js — 節パネルの「並行箇所」（#86。#685 で FishGate の並行箇所の注釈の縮小版に位置づけ直した）
   データ: assets/data/related-passages.json（scripts/build-related-passages.cjs の生成物）
           UBS Parallel Passage Database © 2023 United Bible Societies（CC BY-SA 4.0）
   表示: 並行（新約箇所）／旧約（LXX の同じ書・章へ）。箇所名のみ。要約・抜粋・バッジ・語の対応・相互参照は持たない（それらは FishGate）。
   押すと読書モードのままその箇所へ移る。日本語の画面では、FishGate（/prep）でその節を開く導線を1行添える。
   データのない節では何も出さない（静寂）。解析・解釈を行わない UI 部品。
   #685 の整理：読書モードのこの折りたたみが「並行箇所の最小表示」そのもの（別の表示を足さない＝二重表示なし）。
   日本語の見出しを「関連する箇所」から「並行箇所」に改めた（英・西・瑞の文言は変えていない）。
   ══════════════════════════════════════════ */

let _relData = null;       /* { v: { "MAT 19:4": { p:[], o:[] } } } */
let _relDataPromise = null;

function _loadRelatedPassages() {
    if (_relData) return Promise.resolve(_relData);
    if (!_relDataPromise) {
        _relDataPromise = fetch(new URL('assets/data/related-passages.json', document.baseURI).href)
            .then(r => (r.ok ? r.json() : null))
            .then(d => { _relData = d && d.v ? d : null; return _relData; })
            .catch(() => null);
    }
    return _relDataPromise;
}

/* "MRK 1:32,34" → 表示用の箇所名（書名のみ UI 言語で置換し、章節表記はそのまま） */
function _relRefLabel(ref) {
    const m = /^(\S+) (.+)$/.exec(ref);
    if (!m) return ref;
    return _bookShortName(m[1]) + ' ' + m[2];
}

/* "MAT 19:5-6" → { book, ch, verse(先頭の節) } */
function _relParseNt(ref) {
    const m = /^(\S+) (\d+):(\d+)/.exec(ref);
    return m ? { book: m[1], ch: +m[2], verse: +m[3] } : null;
}

function _relLinkHTML(label, book, ch, verse) {
    if (!book) return `<span class="rel-ref rel-ref-plain">${_escH(label)}</span>`;
    return `<a class="rel-ref" href="#" data-rel-book="${_escH(book)}" data-rel-ch="${ch}" data-rel-verse="${verse == null ? '' : verse}">${_escH(label)}</a>`;
}

function _relSep() {
    return '<span class="rel-sep">' + ((window.I18N && I18N.lang !== 'ja') ? ', ' : '、') + '</span>';
}

function _relBuildHTML(entry, fg) {
    const sections = [];
    if (entry.p && entry.p.length) {
        const sep = _relSep();
        const items = entry.p.map(ref => {
            const p = _relParseNt(ref);
            return _relLinkHTML(_relRefLabel(ref), p && p.book, p && p.ch, p && p.verse);
        }).join(sep);
        sections.push(`<div class="rel-section" data-rel-kind="parallel"><span class="rel-kind">${_escH(_T('panel.relatedParallel', '並行'))}</span><span class="rel-list">${items}</span></div>`);
    }
    if (entry.o && entry.o.length) {
        const sep = _relSep();
        const items = entry.o.map(o =>
            _relLinkHTML(_relRefLabel(o.r), o.b, o.c, o.v)
        ).join(sep);
        sections.push(`<div class="rel-section" data-rel-kind="ot"><span class="rel-kind">${_escH(_T('panel.relatedOt', '旧約'))}</span><span class="rel-list">${items}</span></div>`);
    }
    if (!sections.length) return '';
    const src = _T('panel.relatedSource', '並行箇所データ: UBS Parallel Passage Database © 2023 United Bible Societies（CC BY-SA 4.0）');
    return `${sections.join('')}${fg}<div class="rel-source">${_escH(src)}</div>`;
}

/* #685：FishGate（/prep。日本語の研究モード）でこの節を開く導線。日本語の画面だけに出す（FishGate は日本語のみ） */
function _relFishGateHTML(bookKey, ch, vNum) {
    if (window.I18N && I18N.lang && I18N.lang !== 'ja') return '';
    if (!/^[1-3]?[A-Z]{2,3}$/.test(String(bookKey || ''))) return '';
    const href = `/prep/${String(bookKey).toLowerCase()}/${Number(ch)}-${Number(vNum)}`;
    return `<div class="rel-fg"><a class="rel-fg-link" href="${_escH(href)}" target="_blank" rel="noopener">FishGate で並行箇所と相互参照を見る</a></div>`;
}

/**
 * 節（bookKey ch vNum）の「関連する箇所」を area 末尾に出す。データが無ければ何もしない。
 * 世代カウンタで、素早い節移動による古い結果の誤注入を防ぐ。
 */
async function _fillRelatedPassages(bookKey, ch, vNum, area) {
    if (!area) return;
    const myGen = (area._relGen || 0) + 1;
    area._relGen = myGen;
    area.querySelectorAll('.rel-passages').forEach(n => n.remove());
    if (!bookKey || ch == null || vNum == null) return;
    const data = await _loadRelatedPassages();
    if (myGen !== area._relGen || !data) return;
    const entry = data.v[`${bookKey} ${ch}:${vNum}`];
    if (!entry) return;
    const html = _relBuildHTML(entry, _relFishGateHTML(bookKey, ch, vNum));
    if (!html) return;
    const isPc = area.id === 'word-list-view';
    const det = document.createElement('details');
    det.className = 'rel-passages ' + (isPc ? 'wlv-reading-passage-note study-panel-apparatus-note' : 'mvv-passage-note mvv-apparatus-note');
    det.innerHTML = `<summary>${isPc ? `<span class="wlv-pn-label">${_escH(_T('panel.relatedPassages', '並行箇所'))}</span>` : _escH(_T('panel.relatedPassages', '並行箇所'))}</summary><div class="rel-body">${html}</div>`;
    area.appendChild(det);
    det.addEventListener('click', e => {
        const a = e.target.closest && e.target.closest('a.rel-ref');
        if (!a) return;
        e.preventDefault();
        /* 箇所ナビゲーション: 翻訳選択を保持した共有URLを生成して開く。
           章をまたぐ移動と節の選択状態の復元は、起動時のURL解決（init）に任せる。 */
        /* 旧約は LXX 本文（ギリシャ語）で開く。訳文は新約のみのため、読み方は語順フローに切り替える。 */
        const isOt = !!a.closest('[data-rel-kind="ot"]');
        const url = ShareURLService.generate(isOt ? {
            book: a.dataset.relBook,
            chapter: a.dataset.relCh,
            verse: a.dataset.relVerse || '',
            transA: 'WORD_ORDER',
            transB: null,
            mode: 'single',
        } : {
            book: a.dataset.relBook,
            chapter: a.dataset.relCh,
            verse: a.dataset.relVerse || '',
            transA: _transA,
            transB: _transB,
            mode: _transMode,
        });
        window.location.href = url.href;
    });
}
