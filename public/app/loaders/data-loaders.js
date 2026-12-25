/* Abbott-Smith（#577）：語ごとの JSON（assets/data/abbott-smith/{Strong}.json、scripts/build-abbott-smith-entries.cjs が TSV から生成）を、
   必要になった語の分だけ取得してここに貯める。消費側は await loadDict(digits) の後に abbottSmithDict[digits] を引く（形は旧来の辞書と同じ）。 */
const abbottSmithDict = {};
const _abbottSmithPending = new Map();   /* キー → 取得中の Promise */
const _abbottSmithMissing = new Set();   /* 404 で無いと確定したキー（再取得しない） */
const _ABBOTT_KEY = /^[0-9]+[a-z]?$/;
/* ══════════════════════════════════════════
   Semantic layer data — Lexicon / Composition
   ══════════════════════════════════════════ */
let _lexiconData           = null;
let _compositionData       = null;
/* #105：語彙データは1本ずつ独立に取得する（1本の失敗で他を巻き込まない）。
   成功・確定の不在（404）は固定する。一時的な失敗の1本だけは {} で埋めて表示を続け（消費側は {} を前提にしている）、
   次の呼び出しでその1本だけを1回再取得する。契約（_glossDictReady が消費）：返す Promise は必ず解決し、拒否しない。 */
const _SEM_SPECS = [
    ['lex',  '../assets/data/lexicon/lexicon-lite.json',            d => {
        _lexiconData = d;
        /* Phase 4-C: ReadingLexicon を lexicon-lite で補強する
           （glossJa / abbottSmith — Phase 5 Semantic の語彙情報源）。
           失敗しても ReadingEngine の挙動には影響しない（deponent は基本層にある）。 */
        try { window.App?.readingLexicon?.enrich(_lexiconData); } catch (_) {}
    }],
    ['comp', '../assets/data/lexicon/lexicon-composition.json',     d => { _compositionData = d; }],
];
const _semPending = new Set(_SEM_SPECS.map(x => x[0]));   /* まだ確定していない（未取得／一時失敗の）データ */
let _semInflight = null;
function _ensureSemanticData() {
    if (_semPending.size === 0) return Promise.resolve();
    if (_semInflight) return _semInflight;
    const targets = _SEM_SPECS.filter(x => _semPending.has(x[0]));
    _semInflight = Promise.all(targets.map(async ([key, url, set]) => {
        const o = await _fetchJsonOutcome(url);
        if (o.ok) {
            set((o.data && typeof o.data === 'object') ? o.data : {});
            _semPending.delete(key);
        } else {
            console.warn('[SemanticData] load failed (will retry on next display):', url);
            set({});   /* 今回の表示は空で続ける（固定はしない：_semPending に残す） */
        }
    })).catch(e => {
        console.warn('[SemanticData] load error:', e);
    }).then(() => { _semInflight = null; });
    return _semInflight;
}
/* NTSDB 収録判定（#429）。収録語は語ごとの igsd/lemmas/G{n}.json が存在する。
   収録語では Abbott-Smith 本文の節を出さず、NTSDB の語のページへの導線に置き換える（検索ツールと同じ形）。
   未収録語・取得失敗は false（Abbott-Smith 表示を現状維持＝表示が空にならない）。 */
const _ntsdbMembership = new Map();
/* #430: 統合された別名の Strong（例 G2076・G1511 → 正規 G2258）は固有の lemmas ファイルを持たない。
   igsd/strong-alias.json（index.json の strongs から scripts/build-igsd-alias.cjs が導出）で正規番号に解決してから判定する。
   取得失敗は空の表として扱う（従来どおり別名は未収録＝Abbott-Smith 表示を現状維持）。 */
let _ntsdbAliasMap = {};
let _ntsdbTokenMap = {};   /* #822: 原文の番号と見出しの番号が違う語（verseId → 見出しの Strong。例 ルカ21:35 の ἐπεισέρχομαι → G1904a） */
let _ntsdbAliasPromise = null;
function _ntsdbLoadAliases() {
    if (!_ntsdbAliasPromise) {
        _ntsdbAliasPromise = fetch('../assets/data/igsd/strong-alias.json')
            .then(r => (r.ok ? r.json() : null))
            .then(d => {
                _ntsdbAliasMap = (d && d.aliases && typeof d.aliases === 'object') ? d.aliases : {};
                _ntsdbTokenMap = (d && d.tokens && typeof d.tokens === 'object') ? d.tokens : {};
            })
            .catch(() => { _ntsdbAliasMap = {}; _ntsdbTokenMap = {}; });
    }
    return _ntsdbAliasPromise;
}
/* #822: タップした語の NTSDB の見出し（grc:G…）。同じ番号に別の語がある場合だけ verseId で見出しを決め、
   それ以外は渡された lemmaId のまま返す。NTSDB の判定・語義・リンクにだけ使う（辞書資料・語源は従来の番号で引く） */
async function ntsdbEntryId(lemmaId, verseId) {
    await _ntsdbLoadAliases();
    const v = String(verseId || '');
    return Object.prototype.hasOwnProperty.call(_ntsdbTokenMap, v) ? 'grc:' + _ntsdbTokenMap[v] : lemmaId;
}
/* 正規の Strong 数字部（先頭 G なし）。別名でなければ入力の数字部そのまま。ntsdbHasEntry の完了後に使う */
function _ntsdbCanonicalDigits(lemmaId) {
    const digits = String(lemmaId || '').replace(/^grc:G/i, '');
    return Object.prototype.hasOwnProperty.call(_ntsdbAliasMap, 'G' + digits) ? _ntsdbAliasMap['G' + digits].slice(1) : digits;
}
/* #620：収録判定で取得した lemma ファイルの内容を使い回す（収録語なら内容、未収録・取得失敗は null） */
function _ntsdbLemmaData(lemmaId) {
    const raw = String(lemmaId || '').replace(/^grc:G/i, '');
    if (!/^\d+[a-z]?$/i.test(raw)) return Promise.resolve(null);
    if (!_ntsdbMembership.has(raw)) {
        _ntsdbMembership.set(raw, _ntsdbLoadAliases().then(() => {
            const digits = _ntsdbCanonicalDigits(raw);
            return fetch('../assets/data/igsd/lemmas/G' + digits + '.json')
                .then(r => (r.ok ? r.json() : null))
                .then(d => ((d && d.lemmaId === 'grc:G' + digits) ? d : null));
        }).catch(() => null));
    }
    return _ntsdbMembership.get(raw);
}
function ntsdbHasEntry(lemmaId) {
    return _ntsdbLemmaData(lemmaId).then(d => !!d);
}
/* #620：本文の語パネル「語義・語彙資料」に、タップしたトークンの NTSDB の語義をその場で出す。
   出典は語のページと同じ lemma ファイルの senses（ラベル・定義。UI 言語分、無ければ日本語）。
   単一の割り当て（assignments）＝その語義だけ。複数割り振り（multi_assignments）＝候補の語義すべてと未確定の注記。
   どちらにも無いトークン（識別項目など）・未収録語・取得失敗は ''（従来どおりリンクのみ。静寂）。
   件数（按分）は語のページの役割なので出さない。 */
async function ntsdbTokenSensesHTML(lemmaId, verseId) {
    if (!verseId) return '';
    let d = null;
    try { d = await _ntsdbLemmaData(lemmaId); } catch (_) { d = null; }
    if (!d || !Array.isArray(d.senses)) return '';
    const vid = String(verseId);
    const single = d.assignments && Object.prototype.hasOwnProperty.call(d.assignments, vid) ? d.assignments[vid] : null;
    const multi = (single == null && d.multi_assignments && d.multi_assignments[vid]) || null;
    let ids;
    if (single != null) ids = [String(single)];
    else if (multi && Array.isArray(multi.senses) && multi.senses.length > 1) ids = [...new Set(multi.senses.map(String))].sort((a, b) => Number(a) - Number(b));
    else return '';
    const lang = (window.I18N && I18N.lang) || 'ja';
    const lk = { en: '_en', es: '_es', sv: '_sv' }[lang] || '';
    const pick = (s, f) => s[f + lk] || s[f] || '';
    const senses = ids.map(id => d.senses.find(s => String(s.id) === id)).filter(Boolean);
    if (senses.length !== ids.length) return '';   /* 語義が引けない割り当ては出さない（静寂） */
    const isMulti = senses.length > 1;
    const items = senses.map(s => {
        const label = pick(s, 'label'), def = pick(s, 'def');
        return `<div class="rn-ntsdb-sense" data-sense="${_escH(String(s.id))}">`
            + `<div class="rn-ntsdb-sense-head"><span class="rn-ntsdb-sense-no">${_escH(_T('panel.ntsdbSenseNo', '語義 {n}').replace('{n}', String(s.id)))}</span>`
            + (label ? ` <span class="rn-ntsdb-sense-label">${_escH(label)}</span>` : '') + '</div>'
            + (def ? `<p class="rn-ntsdb-sense-def">${_escH(def)}</p>` : '')
            + '</div>';
    }).join('');
    const head = isMulti
        ? `<p class="rn-ntsdb-note">${_escH(_T('panel.ntsdbCandidatesNote', 'この箇所の語義は1つに確定していません。候補を示しています。'))}</p>`
        : `<div class="rn-ntsdb-here">${_escH(_T('panel.ntsdbSenseHere', 'この箇所の語義'))}</div>`;
    return `<div class="rn-ntsdb-senses" data-ntsdb="${isMulti ? 'multi' : 'single'}">${head}${items}</div>`;
}
function ntsdbWordLinkHTML(lemmaId) {
    const digits = _ntsdbCanonicalDigits(lemmaId);
    const lang = (window.I18N && ['ja', 'en', 'es'].includes(I18N.lang)) ? I18N.lang : 'en';
    return `<a class="rn-ntsdb-word-link" href="/${lang}/word/G${digits}/">${_T('panel.openWordPage', '語のページを見る ›')}</a>`;
}
/* 作られているキーの一覧（keys.json）。配信は無いファイルにも index.html を 200 で返すので、一覧に無い語は取得しない。
   一覧が取れない（一時的な失敗）ときは null で、その間は個別の取得の JSON 解析で無い語を見分ける */
let _abbottKeysPromise = null;
function _abbottKeys() {
    if (!_abbottKeysPromise) {
        _abbottKeysPromise = fetch('../assets/data/abbott-smith/keys.json')
            .then(r => (r.ok ? r.json() : Promise.reject(new Error('keys ' + r.status))))
            .then(a => (Array.isArray(a) ? new Set(a) : Promise.reject(new Error('keys not array'))))
            .catch(() => { _abbottKeysPromise = null; return null; });
    }
    return _abbottKeysPromise;
}
function _loadAbbottEntry(key) {
    if (Object.prototype.hasOwnProperty.call(abbottSmithDict, key) || _abbottSmithMissing.has(key)) return Promise.resolve();
    if (_abbottSmithPending.has(key)) return _abbottSmithPending.get(key);
    const pr = _abbottKeys()
        .then(keys => {
            if (keys && !keys.has(key)) { _abbottSmithMissing.add(key); return; }
            return fetch('../assets/data/abbott-smith/' + key + '.json').then(r => {
                if (r.status === 404) { _abbottSmithMissing.add(key); return; }
                if (!r.ok) throw new Error(`Abbott-Smith fetch failed: ${r.status}`);
                /* JSON でない応答（index.html の代わり返し）は「無い」で確定 */
                return r.json().then(d => { if (d && typeof d === 'object' && !Array.isArray(d)) abbottSmithDict[key] = d; else _abbottSmithMissing.add(key); },
                                     () => { _abbottSmithMissing.add(key); });
            });
        })
        /* 一時的な失敗は確定させない（次の要求で再試行。旧 loadDict と同じ） */
        .catch(e => { console.error('Dict Error:', e); })
        .finally(() => { _abbottSmithPending.delete(key); });
    _abbottSmithPending.set(key, pr);
    return pr;
}
/* digits（Strong 数字。1つまたは配列）の分を取得して abbottSmithDict を返す。引けない形のキーは取得しない（旧辞書でも引けない） */
function loadDict(digits) {
    const keys = (Array.isArray(digits) ? digits : [digits]).map(d => String(d == null ? '' : d).trim()).filter(k => _ABBOTT_KEY.test(k));
    return Promise.all(keys.map(_loadAbbottEntry)).then(() => abbottSmithDict);
}
/* 1つの番号を2語で使い、説明が語ごとに分かれている項目（#837）は、見出し語が合う語の分を返す。それ以外はその項目のまま。
   entry は abbottSmithDict[digits] または _lexiconData[lemmaId]（どちらも byLemma＝見出し語 → 説明 を持つことがある） */
function _entryForLemma(entry, lemma) {
    const own = (entry && entry.byLemma && lemma) ? entry.byLemma[String(lemma).normalize('NFC')] : null;
    return own || entry || null;
}
/* 章の表示後の先読み（#577）：その章で実際に Abbott-Smith を引く語だけ。開いた章の分が Service Worker の dict に入り、
   オフラインでも開いた章の語の説明が出る（docs/development/offline-foundation.md の前提を保つ）。
   日本語 UI は lexicon-lite の abbottSmith を使い、無い語だけ辞書に落ちる（panel-pages）ので、その語だけ。同時取得は数本に絞る。 */
function prefetchAbbottForChapter(tokens) {
    if (!Array.isArray(tokens) || !tokens.length) return Promise.resolve();
    const ids = [...new Set(tokens.map(t => t && t.lemmaId).filter(Boolean))];
    return _ensureSemanticData().then(() => {
        const ja = !(window.I18N && I18N.lang !== 'ja');
        const keys = ids
            .filter(id => !ja || !(_lexiconData && _lexiconData[id] && _lexiconData[id].abbottSmith))
            .map(id => String(id).replace(/^grc:G/i, ''))
            .filter(k => _ABBOTT_KEY.test(k));
        let i = 0;
        const worker = () => (i < keys.length ? _loadAbbottEntry(keys[i++]).then(worker) : Promise.resolve());
        return Promise.all(Array.from({ length: Math.min(4, keys.length) }, worker));
    }).catch(() => {});
}
const _renderingVariantsPromises = {};
function _loadRenderingVariants() {
    /* 訳し分けデータは UI 言語の基底訳のものを使う（JA→JA1955、EN→WEB）。
       ファイルが無い言語では null（静寂）。 */
    const transId = ((typeof window !== 'undefined' && window.I18N && I18N.baseTranslation) || 'JA1955');
    if (!_renderingVariantsPromises[transId]) {
        _renderingVariantsPromises[transId] = _fetchJsonOutcome(new URL('assets/data/rendering-variants/' + transId + '.json', document.baseURI).href)
            .then(o => {
                /* #105：一時的な失敗は固定しない（次回の要求で再試行）。404（ファイル無しの言語）は null で確定。 */
                if (!o.ok) delete _renderingVariantsPromises[transId];
                return o.data;
            });
    }
    return _renderingVariantsPromises[transId];
}
/* 七十人訳の語に tokenId を補う（#818）。
   bible_data/lxx の語には tokenId 欄が無い（xml:id は枝節 10:22a などで重複し、一意なのは ref だけ）。
   画面は tokenId の一致でタップした語を特定するため、補わないと本文の語は何も開かず、節のパネルでは常に先頭の語が開く。
   値は書・章・章内の位置だけで決まる数字の文字列。新約の tokenId（0〜137740）とは重ならない範囲に置く。
   画面の中だけの識別子で、保存・URL には使わない。原文データは変えず、章を読み込む所で必ず通す。
   新約と、既に tokenId を持つ語はそのまま。渡された配列をそのまま返す（配列以外も素通し）。 */
const _LXX_TOKEN_ID_BASE = 1e9;
function _withTokenIds(book, chapter, tokens) {
    if (typeof NtCorrections !== 'undefined') NtCorrections.apply(tokens);   /* #827：新約原文の語の訂正表を重ねる */
    const bi = SB_BOOKS.ot.findIndex(b => b.key === book);
    if (bi === -1 || !Array.isArray(tokens)) return tokens;
    const base = _LXX_TOKEN_ID_BASE + bi * 1e7 + Number(chapter) * 1e4;
    tokens.forEach((w, i) => { if (w.tokenId == null || w.tokenId === '') w.tokenId = String(base + i); });
    return tokens;
}
/* 文脈導線（第4段階トラックb）: 章データの取得は章ごとにキャッシュする */
const _syntaxCtxChapterCache = new Map();
async function _fetchSyntaxChapterTokens(book, chapter) {
    const key = `${book}/${chapter}`;
    if (_syntaxCtxChapterCache.has(key)) return _syntaxCtxChapterCache.get(key);
    const testament = (typeof SB_BOOKS !== 'undefined' && SB_BOOKS.lxx && SB_BOOKS.lxx.some(b => b.key === book)) ? 'lxx' : 'nt';
    const o = await _fetchJsonOutcome(new URL(`bible_data/${testament}/${book}/${chapter}.json`, document.baseURI).href);
    const tokens = Array.isArray(o.data) ? NtCorrections.apply(o.data) : null;   /* #827 */
    if (o.ok) _syntaxCtxChapterCache.set(key, tokens);   /* #105：一時的な失敗は固定しない（次回の要求で再試行） */
    return tokens;
}
/* ══════════════════════════════════════════════════════════════════
   Reading Hint v1（SP-12）— 編集済み Editorial Asset の加算表示のみ。
   解析・生成・推論はしない（Runtime に AI なし）。engine / ReadingFormatter /
   Reading Memo / bible_data / StudyPanel には一切関与しない。
   失敗しても本文表示は不変（Hint を出さないだけ）。
   ════════════════════════════════════════════════════════════════ */
let _readingHintIndex = null; // Map: `${bookKey}|${chapter}` -> [published hint, ...]
let _readingHintInflight = null;
async function _loadReadingHints() {
    if (_readingHintIndex) return;
    if (_readingHintInflight) return _readingHintInflight;
    _readingHintInflight = (async () => {
        const o = await _fetchJsonOutcome('../assets/data/reading-hints.json');
        if (!o.ok) return;   /* #105：失敗しても本文は不変（Hint を出さない）。索引は固定せず、次の表示で1回再試行する */
        const arr = Array.isArray(o.data) ? o.data : [];
        const idx = new Map();
        for (const h of arr) {
            if (!h || h.status !== 'published' || !h.book || h.chapter == null) continue;
            const k = h.book + '|' + h.chapter;
            if (!idx.has(k)) idx.set(k, []);
            idx.get(k).push(h);
        }
        _readingHintIndex = idx;
    })().finally(() => { _readingHintInflight = null; });
    return _readingHintInflight;
}
/* ═════════════════════════════════════════════════════════════════
 * 節全体の読書メモ — ReadingFormatter 駆動版
 *
 * 旧 _buildPassageNote（CONJ_FEEL辞書 / imperatives・perfects・
 * passives・participles ヒューリスティック / METAPHOR辞書 / 呼格判定 /
 * 「原語の語順と品詞の流れは、上の原語の順序から確認できます。」を
 * 含む独自フォールバック文）は完全に削除した。
 *
 * UI生成の唯一ソースは clause-analyzer.js の ReadingFormatter.format()。
 * 本ブロックの役割は「SyntaxAnalyzer→PhraseAnalyzer→ClauseAnalyzer の
 * パイプラインを実行し、検出された節ごとに ReadingFormatter へ渡す」
 * という配線のみで、文章そのものは一切生成しない。
 *
 * フォールバックルール:
 *   - words が空 → null（節を組まない）
 *   - パイプライン未初期化 / 初期化失敗 → null（代替文で埋めない）
 *   - 節が1つも検出されない → null（多くの平叙文がこれに該当する。
 *     旧実装はここで汎用フォールバック文を出していたが、今回はそれを
 *     廃止し、読書メモという「言うことがある時だけ話す」静寂優先の
 *     設計にする）
 *   - 検出された節がいずれも discourse.type を持たない → null
 *
 * discourse.type / clause.type / marker / confidence は、
 * ReadingFormatter.format() の戻り値（{title, summary, hint,
 * confidenceText}）にしか触れないため、本ブロックのコードには
 * そもそも一切登場しない（Guard Rule は ReadingFormatter 側で
 * assertReadingTextSafe() により多重に保証済み）。
 * ═════════════════════════════════════════════════════════════════ */

/* #220: 統語タイプの SV 名・SV 説明（registry の label_sv / description_sv）。
   analyzer の候補（CandidateNormalizer の出力）は label_sv / description_sv を持たないため、
   候補 id から registry を引く。無い（registry 未読込・SV 値なし）場合は null → 呼び出し側は英語に落とす。 */
let _syntaxSvIndex = null;
function _syntaxSvFor(id) {
    try {
        const reg = _wallacePipeline && _wallacePipeline.registry;
        if (!reg || !id) return null;
        if (!_syntaxSvIndex) {
            _syntaxSvIndex = new Map();
            (function walk(o) {
                if (Array.isArray(o)) { o.forEach(walk); return; }
                if (o && typeof o === 'object') {
                    if (typeof o.id === 'string' && (o.label_sv || o.description_sv)) {
                        _syntaxSvIndex.set(o.id, { label: o.label_sv || '', description: o.description_sv || '' });
                    }
                    for (const k of Object.keys(o)) if (k !== 'detection' && k !== 'xsc') walk(o[k]);
                }
            })(reg.categories);
        }
        return _syntaxSvIndex.get(id) || null;
    } catch (_) { return null; }
}

let _wallacePipeline       = null;  // { sa, pa, ca, rf } キャッシュ（初回のみ registry を fetch）
let _wallacePipelineFailed = false; // 初期化に失敗した場合は再試行せず静かに諦める
async function _ensureWallacePipeline() {
    if (_wallacePipeline || _wallacePipelineFailed) return _wallacePipeline;
    try {
        const [syntaxRegistry, phraseRegistry, clauseRegistry, readingPolicy] = await Promise.all([
            fetch('../assets/data/syntax-registry.json').then(r => r.json()),
            fetch('../assets/data/phrase-registry.json').then(r => r.json()),
            fetch('../assets/data/clause-registry.json').then(r => r.json()),
            fetch('../assets/data/reading-policy.json').then(r => r.json()),
        ]);
        const SyntaxAnalyzerCls = window.SyntaxAnalyzer || window.App?.syntax?.Analyzer;
        const PhraseAnalyzerCls = window.PhraseAnalyzer || window.App?.syntax?.PhraseAnalyzer;
        const ClauseAnalyzerCls = window.App?.syntax?.ClauseAnalyzer;
        const ReadingFormatterCls = window.App?.syntax?.ReadingFormatter;
        if (!SyntaxAnalyzerCls || !PhraseAnalyzerCls || !ClauseAnalyzerCls || !ReadingFormatterCls) {
            throw new Error('required analyzer classes not loaded');
        }
        /* Reading Policy（唯一の機械可読定義源）: 現象単位の scope / priority /
           verse_source を id 引きの索引にする。scope・priority をコードに書くことは
           禁止 — 変更は必ず assets/data/reading-policy.json で行う。 */
        const policyById = {};
        for (const ph of (readingPolicy.phenomena || [])) {
            for (const id of (ph.ids || [])) policyById[id] = ph;
        }
        _wallacePipeline = {
            sa: new SyntaxAnalyzerCls(syntaxRegistry),
            pa: new PhraseAnalyzerCls(phraseRegistry),
            ca: new ClauseAnalyzerCls(clauseRegistry),
            rf: new ReadingFormatterCls(),
            policy: { rules: readingPolicy.display_rules || {}, byId: policyById },
            registry: syntaxRegistry,   /* #220: SV の統語名・説明を id で引くために保持（analyzer 出力は label_sv を持たない） */
        };
    } catch (e) {
        console.warn('[Wallace] pipeline init failed:', e);
        _wallacePipelineFailed = true;
        _wallacePipeline = null;
    }
    return _wallacePipeline;
}
let _peekLiteData = null;
let _peekLitePromise = null;
function _peekEnsureLite() {
    if (_peekLitePromise) return;
    _peekLitePromise = fetch('../assets/data/lexicon/lexicon-lite.json')
        .then(r => _okJsonOrNull(r))
        .then(d => {
            _peekLiteData = (d && typeof d === 'object') ? d : null;
            /* カードが開いたままなら、回数の行を差し込む */
            if (_peekEl && _peekLemmaId) {
                const c = _peekCount(_peekLemmaId);
                const line = _peekEl.querySelector('.word-peek-count');
                if (line && c != null) {
                    line.textContent = _ntCountText(c);
                    line.hidden = false;
                }
                /* 英語UI: 辞書グロスの行も、lite 到着後に差し込む */
                if (window.I18N && I18N.lang !== 'ja') {
                    const gl = _peekEl.querySelector('.word-peek-glosses');
                    const en = _uiSenseText(_peekLemmaId, _peekLemma);
                    if (gl && en && !gl.textContent) { gl.textContent = en; gl.hidden = false; }
                }
            }
        })
        .catch(() => { _peekLitePromise = null; });
}
