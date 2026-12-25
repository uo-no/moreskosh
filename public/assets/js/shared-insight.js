/**
 * shared-insight.js
 * 読解支援の共通ユーティリティ。
 * 旧3タブ（形態・統語・意味の検索）が使っていた関数は削除した（#803）。
 */

/* ═══════════════════════════════════════════════════
   scoreEngine
   morph / syntax / semantic 統合スコアリングエンジン。
   ═══════════════════════════════════════════════════ */
const scoreEngine = {
    evaluate(opts) {
        const { morphology = {}, syntax = {}, semantics = {}, context = {} } = opts;
        const deltas  = [];
        const reasons = [];

        if (morphology.tense) {
            const tBonus = { aorist:12, perfect:10, present:8, imperfect:6, future:5 };
            const b = tBonus[morphology.tense] || 4;
            deltas.push({ label:'時制（' + morphology.tense + '）', value: b });
        }
        if (morphology.mood && morphology.mood !== 'indicative') {
            const mBonus = { participle:10, subjunctive:8, infinitive:7, imperative:6, optative:5 };
            const b = mBonus[morphology.mood] || 4;
            deltas.push({ label:'法（' + morphology.mood + '）', value: b });
        }

        if (syntax.hasArticle) {
            deltas.push({ label:'冠詞あり（実体用法シグナル）', value: +20 });
            reasons.push('直前に冠詞が存在する');
        }
        if (syntax.matchNoun) {
            deltas.push({ label:'格一致名詞（' + syntax.matchNoun + '）', value: +18 });
            reasons.push('節内に格・性・数が一致する名詞がある');
        }
        if (syntax.role === 'verb') {
            deltas.push({ label:'主動詞として機能', value: +15 });
        }
        if (syntax.ptcCase === 'genitive') {
            deltas.push({ label:'属格形（属格絶対の可能性）', value: +12 });
        }

        const base = semantics.baseScore || 40;
        deltas.push({ label:'語彙頻度ベース', value: base });
        if (semantics.coocHits && semantics.coocHits.length) {
            const bonus = Math.min(semantics.coocHits.length * 8, 32);
            deltas.push({ label:'共起語一致（' + semantics.coocHits.slice(0,2).join('・') + '）', value: bonus });
            reasons.push('共起語 ' + semantics.coocHits.slice(0,2).join('・') + ' が文中に存在する');
        }
        if (semantics.objType === 'person') {
            deltas.push({ label:'人称目的語（文脈一致）', value: +10 });
        }
        if (semantics.subjType === 'god') {
            deltas.push({ label:'神・キリストが主語（神学的文脈）', value: +8 });
        }

        const total      = deltas.reduce((s, d) => s + d.value, 0);
        const score      = Math.min(100, Math.round(total));
        const confidence = Math.min(99, Math.max(20, score));

        return { score, confidence, reasons, deltas, rejected: [], alternatives: [] };
    }
};



const DEPONENT_LEMMAS = new Set(['ἔρχομαι','πορεύομαι','ἄρχομαι','ἐγείρομαι','προσέρχομαι','ἀπέρχομαι','εἰσέρχομαι','ἐξέρχομαι','διέρχομαι','παρέρχομαι','συνέρχομαι','κάθημαι','κεῖμαι','ἀποκρίνομαι','βούλομαι','λογίζομαι','δέομαι','εὔχομαι','προσεύχομαι','ἐπιθυμέω','φοβέομαι','λυπέομαι','ἅπτομαι','θεάομαι','ὁράομαι','γίνομαι','δύναμαι','ἐργάζομαι','ἀσπάζομαι','χαρίζομαι','μιμνῄσκομαι','ἐπιλανθάνομαι']);
const BENEFACTIVE_LEMMAS = new Set(['αἱρέομαι','ποιέομαι','λαμβάνομαι','κτάομαι','προσλαμβάνομαι']);
const PERMISSIVE_LEMMAS  = new Set(['βαπτίζομαι','περιτέμνομαι','καθαρίζομαι']);

function classifyMiddleVoice(lemma, voice) {
    if (!['middle','middle deponent','middle or passive'].includes(voice)) return null;
    const l = (lemma || '').trim();
    if (DEPONENT_LEMMAS.has(l))    return { type:'Deponent（中動形・能動意味）', note:'この語は形が中動態ですが能動態の意味で使われます（deponent 動詞）。「受けとめる」ニュアンスはありません。', cssClass:'middle-deponent' };
    if (PERMISSIVE_LEMMAS.has(l))  return { type:'許容的中動', note:'主語が動作を受け入れる・許容するニュアンスです。受動態と意味が近いですが、主語の主体性が残ります。', cssClass:'middle-permissive' };
    if (BENEFACTIVE_LEMMAS.has(l)) return { type:'利益的中動', note:'主語が自分自身の利益のために動作を行います。能動態との使い分けが意味の核心です。', cssClass:'middle-benefactive' };
    return { type:'中動態（主語が動作に深く関与）', note:'動作が主語自身に関わります。再帰的（自分を〜する）か、利益的（自分のために〜する）かは文脈で判断します。', cssClass:'middle-general' };
}

const DIVINE_PASSIVE_VERBS = [
    { lemma:'ἀφίημι', ja:'赦す' },{ lemma:'δικαιόω', ja:'義とする' },{ lemma:'ἁγιάζω', ja:'聖別する' },
    { lemma:'σώζω', ja:'救う' },{ lemma:'καλέω', ja:'召す・呼ぶ' },{ lemma:'εὐλογέω', ja:'祝福する' },
    { lemma:'παρακαλέω', ja:'慰める' },{ lemma:'ἐλεέω', ja:'憐れむ' },{ lemma:'πληρόω', ja:'満たす・成就する' },
    { lemma:'χαρίζομαι', ja:'賜わる' },{ lemma:'γράφω', ja:'書く（聖書に記される）' },{ lemma:'τελέω', ja:'成就する' },
    { lemma:'ἐγείρω', ja:'起こす（復活させる）' },{ lemma:'κρίνω', ja:'裁く' },{ lemma:'ἀποστέλλω', ja:'遣わす' },
    { lemma:'δίδωμι', ja:'与える' },{ lemma:'χορτάζω', ja:'満足させる' },{ lemma:'ὁράω', ja:'見る（神を見る）' },
    { lemma:'κληρονομέω', ja:'相続する（神の国を）' },
];
const THEOLOGICAL_MARKERS_DP = new Set(['θεός','κύριος','Χριστός','Ἰησοῦς','πατήρ','βασιλεία','οὐρανός','πνεῦμα','ἅγιος','δικαιοσύνη','σωτηρία','ζωή','αἰώνιος','εὐαγγέλιον','ἐκκλησία','νόμος','πίστις','χάρις']);

function detectDivinePassive(entry, tokens, _decodeMorph, _cleanText) {
    _cleanText = _cleanText || (e => (e.word||e.normalized||e.text||'').trim());
    const m = _decodeMorph(entry);
    if (!['passive','middle or passive'].includes(m.voice)) return null;
    const lemma = (entry.lemma || '').trim();
    const verseLemmas = tokens.map(t => (t.lemma || '').trim());
    let score = 30;
    const verbMatch = DIVINE_PASSIVE_VERBS.find(v => v.lemma === lemma);
    const verbJa = verbMatch ? verbMatch.ja : '';
    if (verbMatch) score += 28;
    const theoCount = verseLemmas.filter(l => THEOLOGICAL_MARKERS_DP.has(l)).length;
    score += Math.min(theoCount * 8, 24);
    const hasExplicitAgent = tokens.some(t => (_cleanText(t) || '').trim() === 'ὑπό');
    if (!hasExplicitAgent) score += 15; else score -= 20;
    if (m.tense === 'future')  score += 8;
    if (m.tense === 'perfect') score += 5;
    if (m.tense === 'aorist' && m.mood === 'participle') score += 6;
    const confidence = Math.min(Math.max(score, 0), 95);
    if (confidence < 45) return null;
    return { isDivinePassive: true, confidence, verbJa, note: verbJa ? `神的受動態の可能性（確信度 ${confidence}%）— 「神が${verbJa}」を受動形で表現しています` : `神的受動態の可能性（確信度 ${confidence}%）— ユダヤ的伝統で神の名を避けるために受動態を使う用法です` };
}

/* ═══════════════════════════════════════════════════
   Global registration — App 名前空間への統一登録
   ───────────────────────────────────────────────────
   設計方針：
     - 正規経路  : window.App.scoreEngine（唯一の公式API）
   安定性保証：
     - 二重ロード耐性  : if (!window.App.scoreEngine) ガードで上書きしない
     - 実行順序耐性    : window.App || {} で先行定義済みのAppを保持
     - 再設定可能性    : configurable:false を使わず将来のテスト差し替えに対応
   ═══════════════════════════════════════════════════ */

/* ① App 名前空間の安全な初期化
      他スクリプトが先に window.App を定義していても破壊しない */
window.App = window.App || {};

/* ② scoreEngine の正規登録
      二重ロードされても既存インスタンスを上書きしない */
if (!window.App.scoreEngine) {
    window.App.scoreEngine = scoreEngine;
}
