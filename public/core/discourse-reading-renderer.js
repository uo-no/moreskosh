/**
 * discourse-reading-renderer.js
 *
 * 談話分析で読む（DA_READING）
 *
 * SBL sentence boundaryをSSOTとして、
 * 文頭CONJをConnector Rowへ分離し、残りを既存Word Order chipで表示する。
 *
 * 重要:
 * - 談話関係の推論はしない
 * - 新規discourse JSONは作らない
 * - refはruntime identityに使わない
 * - SR token.id(=verseId) → bible_data token のbridgeを使う
 * - 日本語は既存 bible_data.japanese を再利用する
 */
(function () {
    'use strict';

    function collectTokens(node, out) {
        out = out || [];
        if (!node) return out;

        if (node.type === 'token') {
            out.push(node);
            return out;
        }

        if (Array.isArray(node.children)) {
            node.children.forEach(child => collectTokens(child, out));
        }

        return out;
    }

    function surfaceOrder(tokens) {
        return tokens.slice().sort((a, b) => {
            const ai = Number.isFinite(Number(a.surfaceIndex)) ? Number(a.surfaceIndex) : 0;
            const bi = Number.isFinite(Number(b.surfaceIndex)) ? Number(b.surfaceIndex) : 0;
            return ai - bi;
        });
    }

    function makeChips(words, book, chapter) {
        const chips = words.map((word, i) => {
            const chip = _wordToFlowChip(
                word,
                i,
                book,
                chapter,
                null,
                words
            );
            /* _wlvChipsHTML は tokenId を data-token-id と onclick の JS 文字列へ
               無エスケープで展開する（greek / gloss は #566 でエスケープ済み）。
               bible_data の tokenId の正規形は数値文字列のため、ここで数値文字列へ
               正規化し、それ以外の値をシンクへ到達させない。:70（文頭接続詞行）と
               :130（フロー行）の両シンクは makeChips 経由で共通に対処する
               （R-a 監査 2026-11-05 のペア対応）。 */
            if (chip && chip.tokenId != null) {
                const n = Number(chip.tokenId);
                chip.tokenId = Number.isFinite(n) ? String(n) : '';
            }
            return chip;
        });
        /* Same rule as the word-order builder: bracket placeholder chips
           never wear verb decorations; donate within the segment. */
        if (typeof _applyPlaceholderDpDonation === 'function') _applyPlaceholderDpDonation(chips, words);
        return chips;
    }

    function renderConnectorRow(sentenceEl, containerEl, leadingConjs) {
        if (!leadingConjs.length) return;

        const row = document.createElement('div');
        row.className = 'da-connector-row';

        const chips = makeChips(
            leadingConjs,
            leadingConjs[0]?.book || '',
            leadingConjs[0]?.chapter != null ? Number(leadingConjs[0].chapter) : null
        );

        const stream = document.createElement('div');
        stream.className = 'da-connector-stream';
        stream.innerHTML = WordOrderRenderer._wlvChipsHTML(chips, {
            stopPropagation: false,
        });

        /* _wlvChipClick() が verse-block._flowChips / _flowWords を参照できるよう、
           sentence container側に保持する。 */
        sentenceEl._daConnectorChips = chips;
        row.appendChild(stream);
        containerEl.appendChild(row);
    }

    function renderSentence(sentence, bdMap) {
        const srTokens = surfaceOrder(collectTokens(sentence.root));
        const bdTokens = srTokens
            .map(token => bdMap.get(token.id))
            .filter(Boolean);

        if (!bdTokens.length) return null;

        let splitIdx = 0;
        while (
            splitIdx < bdTokens.length &&
            String(bdTokens[splitIdx].class || '').toLowerCase() === 'conj'
        ) {
            splitIdx++;
        }

        const leadingConjs = bdTokens.slice(0, splitIdx);
        const flowTokens = bdTokens.slice(splitIdx);

        const first = bdTokens[0];
        const book = first.book || '';
        const chapter = first.chapter != null ? Number(first.chapter) : null;

        const sentenceEl = document.createElement('section');
        sentenceEl.className = 'da-sentence verse-block';

        /* token clickのlookup先。runtime positionは各bible_data tokenに保持され、
           tokenIdは既存WO/StudyPanel lookup経路で使用される。 */
        sentenceEl._flowWords = bdTokens;
        sentenceEl._flowChips = makeChips(bdTokens, book, chapter);

        /* 節番号は他のモードと同様に先頭の語の左に置く（従来は番号だけの
           行が文の上にあり、番号の右側が一列空白になっていた）。
           番号の器（.da-ref）は全ての文に用意し、節の開始文だけ render() が
           番号を入れる。番号の無い文は器が空のままガターとして揃う。 */
        const refEl = document.createElement('span');
        refEl.className = 'sd-sentence-ref da-ref';
        sentenceEl.appendChild(refEl);
        sentenceEl._refEl = refEl;

        const bodyEl = document.createElement('div');
        bodyEl.className = 'da-body';
        sentenceEl.appendChild(bodyEl);

        renderConnectorRow(sentenceEl, bodyEl, leadingConjs);

        const flowRow = document.createElement('div');
        flowRow.className = 'da-flow wlv-flow-stream';
        flowRow.innerHTML = WordOrderRenderer._wlvChipsHTML(makeChips(flowTokens, book, chapter), {
            stopPropagation: false,
        });
        bodyEl.appendChild(flowRow);

        return sentenceEl;
    }

    function render(app, srData, elData) {
        if (!app) return;

        app.innerHTML = '';

        if (!srData || !Array.isArray(srData.sentences)) {
            const empty = document.createElement('div');
            empty.className = 'da-empty';
            empty.textContent = '談話分析データがありません。';
            app.appendChild(empty);
            return;
        }

        const bdMap = new Map(
            (Array.isArray(elData) ? elData : [])
                .filter(token => token && token.verseId)
                .map(token => [token.verseId, token])
        );

        const wrap = document.createElement('div');
        wrap.className = 'da-view';

        let lastVerseKey = null;

        srData.sentences.forEach(sentence => {
            const el = renderSentence(sentence, bdMap);
            if (!el) return;

            const first = el._flowWords && el._flowWords[0];
            if (first) {
                const vKey = `${first.chapter}:${first.verse}`;
                if (vKey !== lastVerseKey) {
                    lastVerseKey = vKey;
                    if (el._refEl) el._refEl.textContent = String(first.verse);
                }
            }

            wrap.appendChild(el);
        });

        app.appendChild(wrap);
    }

    window.renderDAReadingView = render;
})();
