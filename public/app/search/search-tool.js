/* search-tool.js — Greekn（検索画面 /search・/ja/search… ＝ search-tool.html）の本体スクリプト
   キュー #717（2026-12-17）：search-tool.html の末尾にあったインラインの本体スクリプトを、中身を変えずにこのファイルへ移した。
   HTML を約480KB→約140KBにし、遅い回線でも画面の骨格（上部・検索窓・「検索中…」）を本体より先に描けるようにするため。
   読み込みは従来と同じ位置（body の末尾、共通部品の後）の通常の script（defer なし）で、実行の順番・グローバル名は従来どおり。
   起動の完了（s-booted）と失敗の表示は search-tool.html の起動用の小さなスクリプト（#s-boot）が持つ。このファイルは最後に完了を知らせるだけ。 */
/* ============================================================
   書物マスター: books.json が唯一の出典（book-master.js 経由）。
   ALL_BOOKS / FLAT_BOOKS / NT_BOOK_KEYS のローカル定義は撤廃。
   init() の冒頭で applyBookMaster() が下記変数を実値で埋めるまで、
   これらは空のまま（書物リストに依存する処理は init() 完了後のみ実行される）。
   ============================================================ */
var FLAT_BOOKS    = [];   // [{key, name, ch}] — NT(27書)+OT(39書) 全件
var NT_BOOK_KEYS   = new Set();
/* BookMaster.load() は検索画面の初期化と並行して完了するため、
   applyBookMaster() が参照する構文検索用バインディングも先に初期化する。 */
var SYN_NT_BOOKS = new Set();
var SYN_BOOK_JP = {};
var SYN_BOOK_GROUPS = [];
var _SYN_NT_CHAPTERS = [];
var _SYN_BOOK_ORDER = {};
var _synEnabledGroups = new Set();

let _bookMasterPromise = null;
/* books.json の読み込み+反映を1回だけ行う（複数箇所から呼ばれても安全）。
   全文索引の構築（重い）とは独立に、書物リスト/グループ名だけ先に必要な
   UI（構文検索の書物チップ等）はこれだけを待てばよい。 */
function ensureBookMasterApplied() {
    if (!_bookMasterPromise) {
        _bookMasterPromise = BookMaster.load().then(master => { applyBookMaster(master); return master; });
    }
    return _bookMasterPromise;
}

function applyBookMaster(master) {
    FLAT_BOOKS = master.ALL.map(b => ({ key: b.key, name: b.name, ch: b.chapters }));
    NT_BOOK_KEYS = new Set(master.ntKeys);

    /* SYNTAX PATTERN SEARCH（オンデマンド解析）側も同じ books.json を参照する。
       以前はここだけ別の ALL_BOOKS 系コピーを持っていたため統一する。 */
    SYN_NT_BOOKS = new Set(master.ntKeys);
    SYN_BOOK_JP  = Object.fromEntries(master.ALL.map(b => [b.key, b.name]));
    SYN_BOOK_GROUPS = master.groups;
    _SYN_NT_CHAPTERS = master.NT.map(b => ({ key: b.key, ch: b.chapters }));
    _SYN_BOOK_ORDER  = Object.fromEntries(_SYN_NT_CHAPTERS.map((b,i) => [b.key, i+1]));
    _synEnabledGroups = new Set(SYN_BOOK_GROUPS.map(g => g.key));
}

async function bibleDataPath(bookKey, ch) {
    return BookMaster.pathFor(bookKey, ch);
}

/* ============================================================
   ストップワード（original — unchanged）
   ============================================================ */
const STOP_WORDS = new Set([
    'ὁ','ἡ','τό','τοῦ','τῆς','τῷ','τήν','τόν','τά','τοῖς','ταῖς','τάς','τούς',
    'καί','δέ','εἰς','ἐν','οὐ','οὐκ','οὐχ','μή','ἀλλά','γάρ','ὅτι','ἐκ','ἐξ',
    'διά','κατά','περί','ὑπό','παρά','πρός','ἀπό','σύν','μετά','ἐπί',
    'ἀνά','ἀντί','ἕως','πρό','χωρίς','ὡς','ἐάν','εἰ','ἵνα','ὅταν','ὥστε',
    'αὐτός','αὐτοῦ','αὐτῷ','αὐτόν','αὐτή','αὐτῆς','αὐτήν',
    'αὐτοί','αὐτῶν','αὐτοῖς','αὐτούς','αὐταί','αὐτάς',
    'ἐγώ','μου','μοι','με','ἡμεῖς','ἡμῶν','ἡμῖν','ἡμᾶς',
    'σύ','σου','σοι','σε','ὑμεῖς','ὑμῶν','ὑμῖν','ὑμᾶς',
    'ὅς','ἥ','οἵ','αἵ','ὅ','οὗ','ᾧ','ὅν','ὧν','οἷς','οὕς','ἥν','αἷς','ἅς',
    'τις','τι','τινός','τινί','τινά','τινές','τινῶν','τισί','τινάς',
    'οὗτος','αὕτη','τοῦτο','τούτου','τούτῳ','τούτους',
    'ταύτης','ταύτῃ','ταύτην','τούτων','τούτοις','ταύτας',
    'ἐκεῖνος','ἐκείνη','ἐκεῖνο','ἐκείνου','ἐκείνης','ἐκείνῳ','ἐκείνην','ἐκεῖνον',
    'ἐκείνων','ἐκείνοις','ἐκείνους','ἐκείναις','ἐκείνας',
    'πᾶς','πᾶν','πάντα','πάντες','πάντων','πᾶσιν','πάσης','πάσῃ',
    'πᾶσα','πάσας','πάντας',
    'ἐστιν','ἐστί','εἰσίν','εἰσί','ἦν','ἦσαν','ἔσται','ἔσονται',
    'εἶναι','ὤν','οὖσα','ὄν','ὄντος','οὔσης','ὄντι','οὔσῃ',
    'ὄντα','οὖσαν','ὄντας','οὔσας','ὄντων','οὔσαις',
    'ἐσόμενος','ἐσομένη','ἐσόμενον',
    'οὕτως','οὕτω','νῦν','τότε','ἤδη','μᾶλλον','οὐκέτι','μηκέτι',
    'πάλιν','ὧδε','ἐκεῖ','ἐκεῖθεν','ἄρα','ἆρα','ποτε','ὅτε','ὁπότε',
    'ἔτι','οὐδέ','μηδέ','μήτε','οὔτε','ναί','οὐαί','ἰδού',
    'μέν','τε','ἄν','γε','δή','οὖν',
    'τίς','τί','πῶς','πότε','ποῦ','πόθεν','πόσος',
    'εἷς','μία','ἕν','ἑνός','μιᾶς','δύο','τρεῖς','τρία',
    'πρῶτος','πρώτη','πρῶτον',
]);

/* ============================================================
   State
   ============================================================ */
/* Scope is always 'all' */
const currentScope = 'all';
let currentDist  = 5;
let isSearching  = false;

/* ============================================================
   Data layer（original — unchanged）
   ============================================================ */
const tokenCache = {};
let   ALL_TOKENS = [];

/* ──────────────────────────────────────────────────────────────
   DATA INGESTION LAYER — search.html role boundary
   ──────────────────────────────────────────────────────────────
   This file is responsible for:
     1. Building ALL_TOKENS (token ingestion)
     2. Building window.lemmaIndex / window.morphIndex (index construction)
     3. Exposing built data via window.* for consumption by index.html

   SSOT (Single Source of Truth) for data ACCESS lives in index.html.
   getTokens() and getLemmaIndex() are defined ONLY in index.html.
   This file does NOT define or call those getters.
   All internal reads of ALL_TOKENS within this file use ALL_TOKENS directly,
   because this is the authoritative write site for that array.
   ────────────────────────────────────────────────────────────── */

const SEARCH_INDEX = {
    lemma:    new Map(),
    text:     new Map(),
    japanese: new Map(),
    strong:   new Map(),
};
const TEXT_TO_JP       = new Map();
const JP_PARTIAL_INDEX = new Map();
const JP_PARTIAL_PREBUILT_CORPORA = new Set();
/* IDX.ready: NT27書のfetch・索引化が完了したことを示すフラグ。
   LXXはバックグラウンド構築（IDX.ready=true後に開始）。
   IDX.l3Ready: NT+LXX全書物のfetch・索引化および日本語インデックス構築が完了したフラグ。
   検索ゲート（unifiedSearch）は IDX.ready で開くが、LXX 未完了中は NT 結果のみ返る。 */
const IDX = { ready: false, l3Ready: false, lxxFailed: false };   /* lxxFailed：LXX（＋日本語索引）の構築が失敗して確定した（#95） */
const POS_JP = {
    'V':'動詞','N':'名詞','A':'形容詞','R':'関係代名詞',
    'P':'代名詞','T':'冠詞','D':'指示代名詞',
    'ADV':'副詞','PREP':'前置詞','CONJ':'接続詞','PRT':'添語',
};
let _indexPromise = null;

/* 検索画面の i18n ヘルパー（#28）。
   _tf: T() を通して文字列を引く。JA・辞書に無い言語（ES）は第2引数（日本語の現行文字列）をそのまま返す。
        {name} 形式のプレースホルダを vars で置換する。
   _tp: 単数形（n===1 で key+'.one' が辞書にあるとき）を選ぶ版。
   _sLoc: 検索画面用の辞書（search.*）がある言語か。書名など main 側の辞書キー（book.*）を ES で
          誤って使わないための門（ES は検索画面では日本語のまま）。 */
function _tf(key,ja,vars){
    let s=(window.T?T(key,ja):ja);
    if(s==null)s=ja;
    if(vars)for(const k in vars)s=s.split('{'+k+'}').join(String(vars[k]));
    return s;
}
function _tp(key,ja,n,vars){
    const v=Object.assign({n:n},vars||{});
    if(n===1&&window.T){const one=T(key+'.one',null);if(one!=null)return _tf(key+'.one',one,v);}
    return _tf(key,ja,v);
}
function _sLoc(){return !!(window.T&&T('search.meta.title',null)!=null);}
function _bookNm(key,ja){return(_sLoc()&&key)?T('book.'+key,ja):ja;}
/* 節参照: JA は「書名N章M節」、EN は「Book N:M」。書名は呼び出し側が _bookNm で解決済みのものを渡す。 */
function _refLabel(name,ch,v,jaSep){return _tf('search.ref.verse',name+(jaSep||'')+ch+'章'+v+'節',{book:name,ch:ch,v:v});}
/* EN 時（#29）: 英語グロスでの検索・表示。JA・ES では常に false で、従来の挙動は一切変わらない。
   英語の単語は 'japanese' 型クエリ（語義＝グロス照合）として既存の語グループ経路に載せる。 */
/* #115: 内容データの言語が英語のとき true（EN／SV）。SV は UI だけスウェーデン語で、グロス・辞書本文・IGSD 定義・各種ラベルは
   英語にフォールバックする「軽い段」のため、内容の選択ではすべて EN と同扱い（I18N.contentLang。日本語には落とさない）。 */
/* #236: I18N.contentLang の sv→en 対応を外したため、検索画面は従来動作（SV＝EN 内容）を維持するよう lang で明示する。検索画面の SV 完全対応は別タスク。 */
function _enMode(){return !!(window.I18N&&(I18N.contentLang==='en'||I18N.lang==='sv'));}
/* #115: UI 言語そのものがスウェーデン語か。内容の選択には使わない（内容は _enMode）。URL プレフィックスなど UI 言語の判定用。 */
function _svMode(){return !!(window.I18N&&I18N.lang==='sv');}
/* #58: 区切り記号など表示だけの分岐用。JA 以外（EN・ES）は半角、JA は従来の全角。語義・グロスの選択（_enMode）には使わない。 */
function _nonJa(){return !!(window.I18N&&I18N.lang&&I18N.lang!=='ja');}
/* #31: 英字（ラテン文字）だけの単語は UI 言語にかかわらず英語グロス照合へ回す。日本語・ギリシャ語・Strong は対象外。 */
function _isLatinWord(w){return /^[\p{Script=Latin}][\p{Script=Latin}'’]*$/u.test(String(w==null?'':w));} /* #61b: スペイン語のアクセント付きの語（oración 等）も英字語として扱う */
function _enGlossWords(tok){const g=tok&&tok.gloss;return g?(String(g).toLowerCase().match(/[a-z]+(?:['’][a-z]+)?/g)||[]):[];}
/* #61b: スペイン語グロス（NT トークンの glossEs。検索インデックス生成時に結合）。[artículo] [absorbido] 等の角括弧の印は語義ではないので語としても表示用としても扱わない。 */
function _esGlossText(tok){const g=tok&&tok.glossEs;return(g&&String(g).charAt(0)!=='[')?String(g):null;}
function _esGlossWords(tok){const g=_esGlossText(tok);return g?(_noAccent(g).match(/[a-z]+/g)||[]):[];}
/* #118: スウェーデン語グロス（NT トークンの glossSv。KARLXII1873 の語単位区分を検索インデックス生成時に結合。現時点で ROM のみ実在）。
   ES と同じ扱い：角括弧の印（[artikel] 等）は語として扱わず、語の照合は _noAccent で折り畳む（å/ä→a、ö→o。ES の á→a・ñ→n と同じ規則）。 */
function _svGlossText(tok){const g=tok&&tok.glossSv;return(g&&String(g).charAt(0)!=='[')?String(g):null;}
function _svGlossWords(tok){const g=_svGlossText(tok);return g?(_noAccent(g).match(/[a-z]+/g)||[]):[];}
/* 表示用グロス（EN は gloss、ES は glossEs。JA は対象外で null） */
/* #134: SV はスウェーデン語グロス（glossSv）のみ。無い語（ROM 以外）の英語フォールバックは呼び出し側（_dispGlossEn）でグループ単位に行う */
function _dispGloss(tok){if(_svMode())return _svGlossText(tok);return _enMode()?((tok&&tok.gloss)||null):(_esMode()?_esGlossText(tok):null);}
/* SV の見出しグロスのフォールバック（グループに glossSv が1つも無いときだけ使う英語グロス。日本語には落とさない） */
function _dispGlossEn(tok){return(_svMode()&&tok&&tok.gloss)?String(tok.gloss):null;}
/* 語（クエリ）ごとに引くグロスの言語を決める。ES UI はスペイン語を先に、それ以外は英語を先に引き、先に当たらなければもう一方へ（UI 言語によらず両言語で発火）。
   #118/#206: SV UI だけはスウェーデン語グロスも引く（順序はスウェーデン語→英語→スペイン語。理由は _glossLangFor）。SV UI 以外では引かない（JA/EN/ES の結果を変えない）。 */
const _glossIdxs={en:null,es:null,sv:null},_glossIdxN={en:-1,es:-1,sv:-1};
function _glossWordsFor(lang,tok){return lang==='es'?_esGlossWords(tok):(lang==='sv'?_svGlossWords(tok):_enGlossWords(tok));}
function _glossIndexFor(lang){
    if(!_glossIdxs[lang]||_glossIdxN[lang]!==ALL_TOKENS.length){
        const m=new Map(),fn=tk=>_glossWordsFor(lang,tk);
        for(let i=0;i<ALL_TOKENS.length;i++){
            const tk=ALL_TOKENS[i];if(!tk)continue;
            const ws=fn(tk);if(!ws.length)continue;
            const gi=tk.globalIdx!=null?tk.globalIdx:i;
            for(const w of new Set(ws)){let a=m.get(w);if(!a){a=[];m.set(w,a);}a.push(gi);}
        }
        _glossIdxs[lang]=m;_glossIdxN[lang]=ALL_TOKENS.length;
    }
    return _glossIdxs[lang];
}
function _enGlossIndex(){return _glossIndexFor('en');}
function _glossKey(word,lang){return(lang==='es'||lang==='sv')?_noAccent(word):String(word).toLowerCase();}
let _glossLangMemo=new Map(),_glossLangMemoN=-1;
function _glossLangFor(word){
    if(_glossLangMemoN!==ALL_TOKENS.length){_glossLangMemo=new Map();_glossLangMemoN=ALL_TOKENS.length;}
    const mk=(_esMode()?'s|':(_svMode()?'v|':'o|'))+word;
    let lang=_glossLangMemo.get(mk);
    if(lang)return lang;
    const hasEn=_glossIndexFor('en').has(_glossKey(word,'en')),hasEs=_glossIndexFor('es').has(_glossKey(word,'es'));
    /* #206: SV UI はスウェーデン語→英語→スペイン語（ES UI の ES→EN と対称）。#118 では SV グロスが ROM のみだったため英語を先に引く暫定順序にしていたが、
       SV アラインメント＋グロスが全27書で完了し暫定措置の前提が消えたので SV 優先に解消した。SV グロス索引に無い語だけ従来どおり英語→スペイン語で決める。 */
    if(_svMode()&&_glossIndexFor('sv').has(_glossKey(word,'sv')))lang='sv';
    else lang=_esMode()?(hasEs?'es':'en'):(hasEn?'en':(hasEs?'es':'en'));
    _glossLangMemo.set(mk,lang);
    return lang;
}
function _enGlossHas(tok,word){const lang=_glossLangFor(word);return _glossWordsFor(lang,tok).includes(_glossKey(word,lang));}
function _enGlossSet(word){const lang=_glossLangFor(word);return new Set(_glossIndexFor(lang).get(_glossKey(word,lang))||[]);}
function _posLabel(p){return _tf('search.morph.opt.pos.'+p,POS_JP[p]||p);}

function normalizeGreek(str) {
    return (str||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
        .replace(/[⸀⸁⸂⸃⌈⌉.,;:·]/g,'').replace(/ς/g,'σ').toLowerCase().trim();
}
/* 見出し語の検索キー（#827）。「ἔξεστι(ν)」のように語末がかっこ書きの見出し語は、かっこ無し（εξεστι）と
   かっこの中身あり（εξεστιν）の両方でも引ける。元の形のキーも残す（画面の部品は t.lemma そのままで引く）。
   原文データの見出し語と表示は変えない。同じ規則：pdf の direct-index.json（build-booklet-data.cjs）、FishGate の lookup-core.js */
function lemmaKeys(lemma){
    const k=normalizeGreek(lemma);if(!k)return[];
    const m=k.match(/^([^()]+)\(([^()]+)\)$/);
    return m?[k,m[1],m[1]+m[2]]:[k];
}
function _lemmaMatches(lemma,normWord){return !!normWord&&lemmaKeys(lemma).includes(normWord);}
/**
 * Strong番号を正規化して "G" + 番号 の形に統一する。
 *   "3972"・"g3972"・"G3972" → "G3972"
 *   "3618a" → "G3618a"、"5228+3029" → "G5228+3029"
 * 枝番・複合番号は落とさない。落とすと別の語（G3618 οἰκοδομέω など）になる（#832）。
 * 番号の形でない値は空文字を返す。
 */
function normalizeStrong(value) {
    const m = /^(?:grc:)?G?(\d+(?:[a-z]|(?:\+\d+)+)?)$/i.exec(String(value == null ? '' : value).trim());
    return m ? 'G' + m[1].toLowerCase() : '';
}
function addToIndex(map,key,idx){
    if(!key)return; let arr=map.get(key);
    if(!arr){arr=[];map.set(key,arr);}arr.push(idx);
}
function _addJpPartial(str,idx){
    if(!str||typeof str!=='string')return;
    const maxLen=Math.min(str.length,8);
    for(let s=0;s<str.length;s++){
        for(let l=1;l<=maxLen-s;l++){
            const sub=str.slice(s,s+l);
            if(!JP_PARTIAL_INDEX.has(sub))JP_PARTIAL_INDEX.set(sub,new Set());
            JP_PARTIAL_INDEX.get(sub).add(idx);
        }
    }
}
/* #61b: 事前生成インデックスが無い環境（ブラウザ構築のフォールバック）では、ES UI のときだけ NT 章のスペイン語グロスを取得して glossEs を結合する。
   #118: 同じく SV UI のときだけ KARLXII1873 のスウェーデン語グロスを glossSv として結合する（無い書・章は 404 で何もしない）。 */
async function _joinEsGloss(bookKey,ch,toks){
    const _sv=_svMode();
    if((!_esMode()&&!_sv)||!NT_BOOK_KEYS.has(bookKey))return;
    const transId=_sv?'KARLXII1873':'RVR1909',field=_sv?'glossSv':'glossEs';
    try{
        const res=await fetch(`../assets/data/gloss-token/${transId}/${bookKey}/${ch}.json`);
        if(!res.ok)return;
        const gm=(await res.json()).glosses;
        if(gm)for(const k of toks){const g=gm[k.ref];if(typeof g==='string'&&g)k[field]=g;}
    }catch(_){}
}
/* LXX の節（#94）：LXX トークンは verse フィールドを持たない（0／479,623）ため、ref（例 'GEN 1:1!1'・'1SA 30:28a!1'）から
   節（数字＋任意の小文字サフィックス）を導出する。サフィックスは落とさない（落とすと 28 と 28a が同じ節に潰れる）。
   サフィックス無しは数値、有りは文字列（'28a'。リーダーのギリシャ語系モードの節表示・?verse= と同じ形）。導出できなければ null。
   書・章は ref からは取らない（ファイル側の bookKey・ch を使う）。 */
function _lxxVerseFromRef(ref){
    const m=/:(\d+)([a-z]*)!/.exec(String(ref||''));
    if(!m) return null;
    return m[2] ? m[1]+m[2] : Number(m[1]);
}
async function fetchChapter(bookKey, ch) {
    const cacheKey = `${bookKey}/${ch}`;
    if (tokenCache[cacheKey]) return tokenCache[cacheKey];
    const path = await bibleDataPath(bookKey, ch);
    const data = await BookMaster.fetchJSON(path);
    if (!Array.isArray(data)) return []; // 失敗は BookMaster.fetchJSON が console.error + __failedFetches に記録済み
    // ── corpusId: テキスト区分（'NT' | 'LXX'）、language: 原語識別子（'grc' 固定）──
    const corpusId = NT_BOOK_KEYS.has(bookKey) ? 'NT' : 'LXX';
    NtCorrections.apply(data);   /* #827：新約原文の語の訂正表を重ねる */
    const tokens = data.map(w => ({
        // ── 表示専用（ロジック依存禁止・refをキーや条件に使用しないこと）──
        ref: w.ref || `${bookKey} ${ch}:${w.verse ?? '?'}`,

        // ── SSOT 位置情報（翻訳フェッチ・verseKey生成・ナビゲーションに使用する）──
        bookKey,
        ch:    Number(ch),
        verse: w.verse != null ? Number(w.verse) : (corpusId === 'LXX' ? _lxxVerseFromRef(w.ref) : null),   /* #94 */

        // ── 語彙情報 ──
        text:     w.text    || '',
        lemma:    w.lemma   || w.text || '',
        morph:    w.morph   ?? null,
        japanese: w.japanese || w.gloss_ja || w.gloss || null,
        gloss:    w.gloss   || w.gloss_ja || null,
        strong:   w.strong  || w.strongs  || null,

        // ── 言語・lemma識別子 ──
        language: 'grc',
        corpusId,
        lemmaId:  w.lemmaId ?? w.lemma_id ?? null,

        // globalIdx は _indexChapter で付与される（ここでは未定義）
    }));
    await _joinEsGloss(bookKey, ch, tokens);
    tokenCache[cacheKey] = tokens;
    return tokens;
}
function _indexChapter(toks){
    for(const tok of toks){
        tok.globalIdx=ALL_TOKENS.length;   // ★ SSOT: globalIdx = 付与時点の配列長
        ALL_TOKENS.push(tok);
        const gIdx=tok.globalIdx;
        addToIndex(SEARCH_INDEX.text,tok.text,gIdx);
        addToIndex(SEARCH_INDEX.lemma,tok.lemma,gIdx);
        const nt=normalizeGreek(tok.text);
        for(const nl of lemmaKeys(tok.lemma))if(nl!==tok.lemma)addToIndex(SEARCH_INDEX.lemma,nl,gIdx);
        if(nt&&nt!==tok.text)addToIndex(SEARCH_INDEX.text,nt,gIdx);
        addToIndex(SEARCH_INDEX.strong,tok.strong!=null?normalizeStrong(tok.strong):null,gIdx);
        const jpVals=tok.japanese?(Array.isArray(tok.japanese)?tok.japanese:[tok.japanese]):(tok.gloss?[tok.gloss]:[]);
        if(tok.text&&jpVals.length>0&&!TEXT_TO_JP.has(tok.text))TEXT_TO_JP.set(tok.text,jpVals[0]);
    }
}
/* NT27書+OT39書を対象に索引を構築する。
   corpora: 対象コーパスを ['NT'] / ['LXX'] / [] (全体) で指定する。
   IDX.ready の設定と _buildL3Background の呼び出しは _ensureFullIndex 側で管理する。
   ─────────────────────────────────────────────────────────────────
   【Phase 2 監査】fetch / JSON.parse / tokenMap / indexChapter を個別計測する。
   fetchChapter は BookMaster.fetchJSON → res.json() で fetch+parse が一体のため、
   このループ内では res.text() + JSON.parse() を分離して計測し、
   結果を tokenCache に格納する（fetchChapter との動作は同一）。
   ───────────────────────────────────────────────────────────────── */
async function _buildFullIndex(corpora){
    const corpusSet=corpora&&corpora.length?new Set(corpora):null;
    performance.mark('data-load-start');
    const allTasks=await BookMaster.buildChapterTasks();
    const tasks=corpusSet
        ?allTasks.filter(t=>corpusSet.has(NT_BOOK_KEYS.has(t.key)?'NT':'LXX'))
        :allTasks;
    const BATCH=20;

    /* 章ごとのフェーズ別タイミング収集 */
    const _phTimings=[];
    let _lxxLoadedTokens=0;   /* #153：この構築で読み込めた LXX トークン数（キャッシュ済みを含む） */

    for(let i=0;i<tasks.length;i+=BATCH){
        const slice=tasks.slice(i,i+BATCH);

        /* ── フェーズ 1+2+2b: 並列 fetch → JSON.parse → token map ── */
        const batchResults=await Promise.all(slice.map(async t=>{
            const cacheKey=`${t.key}/${t.ch}`;
            /* キャッシュ済みの章はスキップ（2回目以降の _buildFullIndex 呼び出し時など） */
            if(tokenCache[cacheKey]) return {t,toks:tokenCache[cacheKey],fetchMs:0,parseMs:0,mapMs:0,cached:true};

            const path=await BookMaster.pathFor(t.key,t.ch);

            /* フェーズ1: fetch（ネットワーク＋ダウンロード、res.text()完了まで） */
            const tFetch=performance.now();
            let text=null;
            try{
                const res=await fetch(path);
                if(res.ok){ text=await res.text(); }
                else{ console.info(`[buildFullIndex:fetch] ${t.key}/${t.ch} HTTP ${res.status}`); }
            }catch(e){ console.info(`[buildFullIndex:fetch] ${t.key}/${t.ch} error`,e); }
            const fetchMs=performance.now()-tFetch;

            if(!text) return {t,toks:[],fetchMs,parseMs:0,mapMs:0,cached:false};

            /* フェーズ2: JSON.parse（CPU、文字列→オブジェクトツリー） */
            const tParse=performance.now();
            let rawArr=null;
            try{ rawArr=JSON.parse(text); }catch(e){ console.info(`[buildFullIndex:parse] ${t.key}/${t.ch} parse error`,e); }
            const parseMs=performance.now()-tParse;

            if(!Array.isArray(rawArr)) return {t,toks:[],fetchMs,parseMs,mapMs:0,cached:false};

            /* フェーズ2b: token mapping（CPU、生オブジェクト→正規化 token 構造） */
            const tMap=performance.now();
            const corpusId=NT_BOOK_KEYS.has(t.key)?'NT':'LXX';
            NtCorrections.apply(rawArr);   /* #827：新約原文の語の訂正表を重ねる */
            const toks=rawArr.map(w=>({
                ref:      w.ref||`${t.key} ${t.ch}:${w.verse??'?'}`,
                bookKey:  t.key,
                ch:       Number(t.ch),
                verse:    w.verse!=null?Number(w.verse):(corpusId==='LXX'?_lxxVerseFromRef(w.ref):null),   /* #94 */
                text:     w.text    ||'',
                lemma:    w.lemma   ||w.text||'',
                morph:    w.morph   ??null,
                japanese: w.japanese||w.gloss_ja||w.gloss||null,
                gloss:    w.gloss   ||w.gloss_ja||null,
                strong:   w.strong  ||w.strongs ||null,
                language: 'grc',
                corpusId,
                lemmaId:  w.lemmaId??w.lemma_id??null,
            }));
            const mapMs=performance.now()-tMap;
            await _joinEsGloss(t.key,t.ch,toks);

            tokenCache[cacheKey]=toks;
            return {t,toks,fetchMs,parseMs,mapMs,cached:false};
        }));

        /* ── フェーズ3: _indexChapter（シリアル、SEARCH_INDEX 更新） ── */
        for(const {t,toks,fetchMs,parseMs,mapMs,cached} of batchResults){
            if(!NT_BOOK_KEYS.has(t.key))_lxxLoadedTokens+=toks.length;
            const tIdx=performance.now();
            _indexChapter(toks);
            const indexMs=performance.now()-tIdx;
            if(!cached){
                const corpus=NT_BOOK_KEYS.has(t.key)?'NT':'LXX';
                _phTimings.push({key:t.key,ch:t.ch,corpus,
                    fetchMs,parseMs,mapMs,indexMs,tokCount:toks.length});
            }
        }

        await new Promise(r=>setTimeout(r,0));
    }

    _logPerfMeasure('data-load',`${tasks.length} chapters (${corpora?.join(',')||'all'}), ${ALL_TOKENS.length.toLocaleString()} tokens`);
    _logBuildPhaseTimings(_phTimings);

    /* #153：LXX 単独の構築で、章が1つも取れなかった（LXX トークン 0 件）場合は失敗として確定させる。
       章ファイルの取得失敗は例外にならず（失敗した章は空として扱われる）、このままだと LXX 0 件のまま
       「成功」で確定し、件数が完成形として出てしまう。呼び出し側（_ensureFullIndex／_startPrebuiltLxxAndJapanese）の
       catch が #95 の _markLxxDone(true) へ接続する。一部の章だけ取れなかった場合は従来どおり（空として扱い成功）。
       NT・NT+LXX 同時構築の挙動は変えない。 */
    if(corpusSet&&corpusSet.size===1&&corpusSet.has('LXX')&&tasks.length>0&&_lxxLoadedTokens===0){
        throw new Error(`LXX fetch failed: no chapter loaded (${tasks.length} chapters, 0 tokens)`);
    }

    /* NT の診断: NT 構築時のみ ἀφορίζω チェック */
    if(!corpusSet||corpusSet.has('NT')){
        const _diag2=ALL_TOKENS.filter(t=>t&&normalizeGreek(t.lemma||'')===normalizeGreek('ἀφορίζω'));
        console.info('[_buildFullIndex] ἀφορίζω tokens in ALL_TOKENS:',_diag2.length,
            _diag2.map(t=>({ref:t.ref,lemma:t.lemma,gi:t.globalIdx})));
    }
    /* IDX.ready 設定と _buildL3Background 呼び出しは _ensureFullIndex で管理する */
}

/* ──────────────────────────────────────────────────────────────────
   _logBuildPhaseTimings — フェーズ別タイミングの集計・ログ出力
   呼び出し元: _buildFullIndex（監査用、ロジックに影響しない）
   ────────────────────────────────────────────────────────────────── */
function _logBuildPhaseTimings(timings){
    if(!timings.length){console.warn('[buildPhaseTimings] タイミングデータなし');return;}

    const sumKey=(arr,k)=>arr.reduce((s,v)=>s+(v[k]||0),0);
    const maxKey=(arr,k)=>arr.reduce((m,v)=>Math.max(m,v[k]||0),0);
    const pct=(part,total)=>total>0?(part/total*100).toFixed(1)+'%':'—';
    const f=ms=>ms.toFixed(1)+'ms';

    const nt =timings.filter(t=>t.corpus==='NT');
    const lxx=timings.filter(t=>t.corpus==='LXX');

    function corpusSummary(label,arr){
        if(!arr.length) return;
        const sf=sumKey(arr,'fetchMs'), sp=sumKey(arr,'parseMs'),
              sm=sumKey(arr,'mapMs'),   si=sumKey(arr,'indexMs');
        const total=sf+sp+sm+si;
        const tok=arr.reduce((s,v)=>s+v.tokCount,0);
        const avgTok=(tok/arr.length).toFixed(0);
        console.log(
            `[phase][${label}]`,
            `ch:${arr.length} tok:${tok.toLocaleString()}(avg${avgTok}/ch)`,
            `| fetch:${f(sf)}(${pct(sf,total)})`,
            `  parse:${f(sp)}(${pct(sp,total)})`,
            `  map:${f(sm)}(${pct(sm,total)})`,
            `  index:${f(si)}(${pct(si,total)})`,
            `| 合計:${f(total)}`
        );
        console.log(
            `[phase][${label}] 最大章:`,
            `fetch_max=${f(maxKey(arr,'fetchMs'))}`,
            `parse_max=${f(maxKey(arr,'parseMs'))}`,
            `map_max=${f(maxKey(arr,'mapMs'))}`,
            `index_max=${f(maxKey(arr,'indexMs'))}`
        );
    }

    console.group('[_buildFullIndex] フェーズ別タイミング監査');
    corpusSummary('NT', nt);
    corpusSummary('LXX', lxx);
    corpusSummary('全体', timings);

    /* TOP20: 合計時間（fetch+parse+map+index）の遅い章 */
    const top20=[...timings]
        .sort((a,b)=>(b.fetchMs+b.parseMs+b.mapMs+b.indexMs)
                    -(a.fetchMs+a.parseMs+a.mapMs+a.indexMs))
        .slice(0,20);
    console.group('低速章 TOP20（fetch+parse+map+index 合計）');
    console.table(top20.map(t=>({
        章:       `${t.key} ${t.ch}`,
        corpus:   t.corpus,
        tokens:   t.tokCount,
        'fetch(ms)': t.fetchMs.toFixed(1),
        'parse(ms)': t.parseMs.toFixed(1),
        'map(ms)':   t.mapMs.toFixed(1),
        'index(ms)': t.indexMs.toFixed(1),
        'total(ms)': (t.fetchMs+t.parseMs+t.mapMs+t.indexMs).toFixed(1),
    })));
    console.groupEnd();

    /* 律速フェーズの自動判定 */
    const sf=sumKey(timings,'fetchMs'), sp=sumKey(timings,'parseMs'),
          sm=sumKey(timings,'mapMs'),   si=sumKey(timings,'indexMs');
    const total=sf+sp+sm+si;
    const bottleneck=[
        {name:'fetch', ms:sf},{name:'parse', ms:sp},
        {name:'tokenMap', ms:sm},{name:'indexChapter', ms:si},
    ].sort((a,b)=>b.ms-a.ms)[0];
    console.log(
        `[phase][律速判定] ボトルネック候補: ${bottleneck.name}`,
        `(${f(bottleneck.ms)}, ${pct(bottleneck.ms,total)} of total)`
    );
    console.log(
        '[phase][注意] fetch は BATCH=20 の並列実行のため実壁時間≠sum(fetchMs)。',
        `並列効果は最大${Math.min(20,timings.length)}倍。実効 fetch 時間 ≈ sum/BATCH = ${f(sf/20)}`
    );

    console.groupEnd();
}
/* QA-03: LXX（＋日本語索引）の構築完了を待つための Promise。
   ディープリンク初期化（initFromUrl）は NT 完了直後に検索を走らせるため、LXX 未完了のまま
   NT のみの件数を完成形として確定させてしまっていた。unifiedSearch({awaitLxx:true}) がこれを待つ。
   失敗・タイムアウト時も解決する（無期限に待たない）。
   #95：成功・失敗のどちらでも必ず呼ぶ。失敗時は _markLxxDone(true) で IDX.lxxFailed を立て、待機と暫定表示を「失敗」として確定させる。 */
let _lxxDoneResolve=null;
const _lxxDonePromise=new Promise(r=>{_lxxDoneResolve=r;});
function _markLxxDone(failed){
    if(failed&&!IDX.l3Ready)IDX.lxxFailed=true;
    if(_lxxDoneResolve){_lxxDoneResolve();_lxxDoneResolve=null;}
}
const _lxxFailedText=()=>_tf('search.status.lxxFailed','七十人訳を読み込めなかったため、件数は不完全です');
/* LXX 合流前（IDX.l3Ready 前）に実行された UI 検索の件数は暫定。暫定と明示し、合流完了後に同じ検索を1回だけ再実行して確定させる。 */
let _lxxRerunQuery=null;
function _noteProvisionalCount(countEl,query){
    const sub=document.createElement('span');
    sub.className='result-count-sub';sub.id='result-count-provisional';
    if(IDX.lxxFailed){   /* #95：失敗が確定済みなら暫定ではなく失敗として出す（再実行は待たない） */
        sub.textContent=_lxxFailedText();
        countEl.appendChild(sub);
        return;
    }
    sub.textContent=_tf('search.status.provisional','七十人訳を読み込み中のため件数は暫定です');
    countEl.appendChild(sub);
    if(_lxxRerunQuery===query)return;
    _lxxRerunQuery=query;
    _lxxDonePromise.then(()=>{
        if(_lxxRerunQuery!==query)return;
        _lxxRerunQuery=null;
        const inp=document.getElementById('unified-search-input');
        if(IDX.l3Ready&&inp&&inp.value.trim()===query)unifiedSearch();
        else if(IDX.lxxFailed){   /* #95：暫定表示を固着させず、失敗として確定させる */
            const el=document.getElementById('result-count-provisional');
            if(el)el.textContent=_lxxFailedText();
        }
    });
}
async function _buildL3Background(){
    if(JP_PARTIAL_PREBUILT_CORPORA.has('NT')&&JP_PARTIAL_PREBUILT_CORPORA.has('LXX')){
        IDX.l3Ready=true;
        _markLxxDone();
        console.info('[search-index] Japanese partial index prebuilt ready');
        if(_prebuiltLoadMetrics.startedAt&&!_prebuiltLoadMetrics.readyRecorded){
            _prebuiltLoadMetrics.readyRecorded=true;
            _recordPrebuiltMetric('prebuilt-all-indexes-ready',_prebuiltLoadMetrics.startedAt,{
                ntReady:IDX.ready,lxxReady:JP_PARTIAL_PREBUILT_CORPORA.has('LXX'),japanesePartialReady:IDX.l3Ready,
                totalTokens:ALL_TOKENS.length
            });
        }
        return;
    }
    const BATCH=500;
    let offset=0;
    const tokens=ALL_TOKENS;
    while(offset<tokens.length){
        const slice=tokens.slice(offset,offset+BATCH);
        for(const tok of slice){
            const gIdx=tok.globalIdx;          // ★ SSOT: 配列位置ではなくglobalIdxを使用
            const jpVals=tok.japanese?(Array.isArray(tok.japanese)?tok.japanese:[tok.japanese]):(tok.gloss?[tok.gloss]:[]);
            for(const v of jpVals){if(v){addToIndex(SEARCH_INDEX.japanese,v,gIdx);_addJpPartial(v,gIdx);}}
        }
        offset+=BATCH;
        await new Promise(r=>setTimeout(r,0));
    }
    IDX.l3Ready=true;
    _markLxxDone();
}
let _fullIndexPromise=null;

/* Prebuilt index loader.
   Missing/stale/invalid generated assets are a normal fallback condition: the legacy
   browser builder remains the source of truth until the generated path is verified. */
let _prebuiltMetaPromise = null;
/* Runtime diagnostics separate network/JSON validation from merging so slow stages
   can be identified on real devices without changing index semantics. */
const _prebuiltLoadMetrics = { startedAt:0, stages:[], readyRecorded:false };
function _recordPrebuiltMetric(stage, startedAt, detail={}){
    const metric={stage,ms:Math.round((performance.now()-startedAt)*10)/10,...detail};
    _prebuiltLoadMetrics.stages.push(metric);
    console.info('[search-index][timing]',metric);
}
async function _loadPrebuiltMeta(){
    if(!_prebuiltMetaPromise){
        _prebuiltMetaPromise=(async()=>{
            const startedAt=performance.now();
            const res=await fetch('../search-index/meta.json');
            if(!res.ok)throw new Error('prebuilt search index meta unavailable');
            const meta=await res.json();
            if(meta.schemaVersion!==3||!meta.sourceVersion||!meta.corpora?.NT?.books||!meta.corpora?.LXX?.books){
                throw new Error('unsupported prebuilt index metadata');
            }
            _recordPrebuiltMetric('meta-fetch-parse-validate',startedAt,{status:res.status});
            return meta;
        })().catch(err=>{_prebuiltMetaPromise=null;throw err;});
    }
    return _prebuiltMetaPromise;
}
async function _fetchPrebuiltCorpus(corpus){
    const corpusStartedAt=performance.now();
    const meta=await _loadPrebuiltMeta();
    const descriptor=meta.corpora?.[corpus];
    if(!descriptor||!Array.isArray(descriptor.books)||!descriptor.books.length){
        throw new Error(`prebuilt ${corpus} book manifest unavailable`);
    }
    /* Fetch book shards concurrently; Promise.all preserves manifest order. */
    const shardMetrics={fetchMs:0,parseMs:0,validateMs:0};
    const shards=await Promise.all(descriptor.books.map(async book=>{
        const shardStartedAt=performance.now();
        if(!book||typeof book.bookKey!=='string'||typeof book.path!=='string'||!/^[-A-Z0-9]+\.json$/.test(book.path.split('/').pop())){
            throw new Error(`prebuilt ${corpus} invalid book manifest entry`);
        }
        const fetchStartedAt=performance.now();
        const res=await fetch(`../search-index/${book.path}`);
        shardMetrics.fetchMs+=performance.now()-fetchStartedAt;
        if(!res.ok)throw new Error(`prebuilt ${corpus} shard unavailable: ${book.bookKey}`);
        const parseStartedAt=performance.now();
        const data=await res.json();
        shardMetrics.parseMs+=performance.now()-parseStartedAt;
        const validateStartedAt=performance.now();
        if(data.schemaVersion!==meta.schemaVersion||data.sourceVersion!==meta.sourceVersion||
           data.corpus!==corpus||data.bookKey!==book.bookKey||!Array.isArray(data.tokens)||!data.index){
            throw new Error(`prebuilt ${corpus} shard metadata mismatch: ${book.bookKey}`);
        }
        if(data.tokenCount!==data.tokens.length||data.tokens.length===0||
           data.tokenCount!==book.tokenCount||data.globalIdxStart!==book.globalIdxStart||data.globalIdxEnd!==book.globalIdxEnd){
            throw new Error(`prebuilt ${corpus} shard count/range mismatch: ${book.bookKey}`);
        }
        if(!Number.isInteger(data.globalIdxStart)||!Number.isInteger(data.globalIdxEnd)||
           data.globalIdxEnd!==data.globalIdxStart+data.tokens.length-1){
            throw new Error(`prebuilt ${corpus} shard globalIdx metadata invalid: ${book.bookKey}`);
        }
        for(const key of ['lemma','text','strong','morph','textToJp','japanesePartial']){
            if(!data.index[key]||typeof data.index[key]!=='object')throw new Error(`prebuilt ${corpus} shard missing ${key}`);
        }
        /* Generated shards are versioned build artifacts. Exhaustively scanning every
           posting here delays first search on mobile; validate structure and boundary
           values at runtime, while the build-time generator remains responsible for
           producing complete, ordered postings. */
        for(const key of ['lemma','text','strong','morph','japanesePartial']){
            for(const [term,arr] of Object.entries(data.index[key])){
                if(!Array.isArray(arr)){
                    throw new Error(`prebuilt ${corpus} invalid postings for ${key}:${term}`);
                }
                if(arr.length){
                    const first=arr[0],last=arr[arr.length-1];
                    if(!Number.isInteger(first)||!Number.isInteger(last)||
                       first<data.globalIdxStart||first>data.globalIdxEnd||
                       last<data.globalIdxStart||last>data.globalIdxEnd){
                        throw new Error(`prebuilt ${corpus} invalid posting boundaries for ${key}:${term}`);
                    }
                }
            }
        }
        shardMetrics.validateMs+=performance.now()-validateStartedAt;
        return data;
    }));
    _recordPrebuiltMetric('corpus-fetch-parse-validate',corpusStartedAt,{
        corpus,shards:shards.length,tokens:descriptor.tokenCount,
        summedFetchMs:Math.round(shardMetrics.fetchMs),
        summedParseMs:Math.round(shardMetrics.parseMs),
        summedValidateMs:Math.round(shardMetrics.validateMs)
    });
    let expectedStart=corpus==='NT'?0:meta.corpora.NT.tokenCount;
    let totalTokens=0;
    for(const shard of shards){
        if(shard.globalIdxStart!==expectedStart)throw new Error(`prebuilt ${corpus} shard sequence has a gap at ${shard.bookKey}`);
        expectedStart=shard.globalIdxEnd+1;
        totalTokens+=shard.tokenCount;
    }
    if(totalTokens!==descriptor.tokenCount)throw new Error(`prebuilt ${corpus} aggregate token count mismatch`);
    return shards;
}
function _mergePrebuiltCorpus(data){
    const mergeStartedAt=performance.now();
    const expectedStart=ALL_TOKENS.length;
    if(data.globalIdxStart!==expectedStart||data.globalIdxEnd!==expectedStart+data.tokens.length-1)throw new Error('prebuilt globalIdx range mismatch');
    for(let i=0;i<data.tokens.length;i++){
        const tok=data.tokens[i];
        if(!tok||tok.globalIdx!==expectedStart+i)throw new Error('prebuilt token order/globalIdx mismatch');
        /* #94：節の無い LXX トークン（旧生成器の索引）は ref から節を補う。新生成器の索引では既に入っている。 */
        if(tok.verse==null&&tok.corpusId==='LXX')tok.verse=_lxxVerseFromRef(tok.ref);
    }
    for(const tok of data.tokens)ALL_TOKENS.push(tok);
    for(const name of ['lemma','text','strong']){
        const target=SEARCH_INDEX[name];
        for(const [key,arr] of Object.entries(data.index[name])){
            let current=target.get(key);
            if(!current){current=[];target.set(key,current);}
            for(const idx of arr)current.push(idx);
        }
    }
    for(const [key,value] of Object.entries(data.index.textToJp)){
        if(!TEXT_TO_JP.has(key))TEXT_TO_JP.set(key,value);
    }
    for(const [term,arr] of Object.entries(data.index.japanesePartial)){
        let current=JP_PARTIAL_INDEX.get(term);
        if(!current){current=new Set();JP_PARTIAL_INDEX.set(term,current);}
        for(const idx of arr)current.add(idx);
    }
    JP_PARTIAL_PREBUILT_CORPORA.add(data.corpus);
    /* lemmaIndex and morphIndex are materialized directly from generated postings. */
    if(!window.lemmaIndex)window.lemmaIndex=new Map();
    for(const [key,arr] of Object.entries(data.index.lemma)){
        let current=window.lemmaIndex.get(key);
        if(!current){current=[];window.lemmaIndex.set(key,current);}
        for(const idx of arr)current.push(idx);
    }
    if(!window.morphIndex)window.morphIndex=new Map();
    for(const [key,arr] of Object.entries(data.index.morph)){
        let current=window.morphIndex.get(key);
        if(!current){current=[];window.morphIndex.set(key,current);}
        for(const idx of arr)current.push(idx);
    }
    /* Arrays are already ordered within each corpus; NT precedes LXX globally. */
    _recordPrebuiltMetric('shard-merge',mergeStartedAt,{
        corpus:data.corpus,bookKey:data.bookKey,tokens:data.tokens.length,
        indexKeys:Object.fromEntries(['lemma','text','strong','morph','textToJp','japanesePartial'].map(k=>[k,Object.keys(data.index[k]||{}).length]))
    });
}
function _startPrebuiltLxxAndJapanese(metaVersion){
    const loadLxxAndJapanese=async()=>{
        try{
            let lxx;
            try{
                lxx=await _fetchPrebuiltCorpus('LXX');
                if(lxx.some(shard=>shard.sourceVersion!==metaVersion))throw new Error('prebuilt LXX source version mismatch');
                for(const shard of lxx)_mergePrebuiltCorpus(shard);
                console.info(`[search-index] LXX prebuilt ready (${lxx.length} book shards)`);
            }catch(prebuiltError){
                console.warn('[search-index] LXX prebuilt unavailable; using browser fallback',prebuiltError);
                await _buildFullIndex(['LXX']);
                window.lemmaIndex=null;
                window.morphIndex=null;
                _buildAndExposeLemmaIndex();
                _buildAndExposeMorphIndex();
            }
            await _buildL3Background();   /* #95：失敗も下の catch で捕まえる */
        }catch(err){
            console.error('[search-index] LXX index build failed',err);
            _markLxxDone(true);
        }
    };
    /* Let the NT search become interactive before LXX JSON parsing competes for CPU.
       LXX still loads automatically during idle time; IDX.ready continues to mean NT-ready. */
    if(typeof requestIdleCallback==='function'){
        requestIdleCallback(()=>loadLxxAndJapanese(),{timeout:1500});
    }else{
        setTimeout(()=>loadLxxAndJapanese(),250);
    }
}
function _ensureFullIndex(){
    if(!_fullIndexPromise){
        if(!_prebuiltLoadMetrics.startedAt)_prebuiltLoadMetrics.startedAt=performance.now();
        _fullIndexPromise=ensureBookMasterApplied().then(async ()=>{
            /* 生成済み索引が存在すれば優先利用。無ければ従来のブラウザ構築へ戻す。 */
            try{
                const meta=await _loadPrebuiltMeta();
                /* Prioritize NT: load its shards before starting the heavier LXX parsing. */
                const nt=await _fetchPrebuiltCorpus('NT');
                if(nt.some(shard=>shard.sourceVersion!==meta.sourceVersion))throw new Error('prebuilt NT source version mismatch');
                for(const shard of nt)_mergePrebuiltCorpus(shard);
                console.info(`[search-index] NT prebuilt ready (${nt.length} book shards)`);
                IDX.ready=true;
                _startPrebuiltLxxAndJapanese(meta.sourceVersion);
            }catch(prebuiltError){
                console.info('[search-index] prebuilt index unavailable; using browser builder',prebuiltError);
                /* ── フォールバック: 既存経路を維持 ── */
                await _buildFullIndex(['NT']);
                console.info('[search-index] NT ready');
                IDX.ready=true;
                _buildAndExposeLemmaIndex();
                _buildAndExposeMorphIndex();

                const _buildLxx=async()=>{
                    /* #95：失敗しても完了合図を出す（ディープリンクの待機を 120 秒の打ち切りまで引き延ばさない） */
                    try{
                        console.info('[search-index] LXX background build started');
                        await _buildFullIndex(['LXX']);
                        console.info('[search-index] LXX ready');
                        window.lemmaIndex=null;
                        window.morphIndex=null;
                        _buildAndExposeLemmaIndex();
                        _buildAndExposeMorphIndex();
                        await _buildL3Background();
                    }catch(err){
                        console.error('[search-index] LXX index build failed',err);
                        _markLxxDone(true);
                    }
                };
                if(typeof requestIdleCallback==='function'){
                    requestIdleCallback(()=>_buildLxx(),{timeout:2000});
                }else{
                    setTimeout(()=>_buildLxx(),100);
                }
            }
        });
    }
    return _fullIndexPromise;
}
async function loadTokensForScope(scope,ref){
    await _ensureFullIndex();
    if(scope==='chapter'||scope==='book')return[];
    return ALL_TOKENS;
}
/* 番号の検索語。枝番（G3618a）・複合番号（G5228+3029）も番号として引く（#832） */
function _isStrongQuery(q){return /^G?\d+(?:[a-z]|(?:\+\d+)+)?$/i.test(String(q==null?'':q));}
function detectQueryType(query){
    if(/[ἀ-῾Α-Ω]/u.test(query))return'greek';
    if(/[ぁ-んァ-ヶ一-龠]/.test(query))return'japanese';
    if(_isStrongQuery(query))return'strong';
    if(_isLatinWord(query))return'japanese'; // 英単語は UI 言語によらず語義（英語グロス）照合へ（#31）
    return'text';
}
/* ── 形モード（#77）──
   形態タブで、ギリシャ語1語を半角二重引用符で囲んだクエリ（例 "ἠγάπησεν"）だけが形モード。
   一致は normalizeGreek（アクセント・気息除去、語尾ς→σ、小文字化）後のトークン表面形の完全一致。レンマ展開・部分一致はしない。
   複数語・ギリシャ語以外の引用符は、引用符を外して通常検索する。関係タブでも引用符を外して通常の解釈。 */
function _parseFormQuery(raw){
    const m=String(raw||'').trim().match(/^["“”]([^"“”\s]+)["“”]$/);
    if(!m)return null;
    /* ギリシャ文字（基本＋拡張）を含むか。detectQueryType は基本ギリシャ文字の小文字を拾えないため、ここでは独自に判定 */
    return /[\u0370-\u03FF\u1F00-\u1FFF]/.test(m[1])&&!/[A-Za-z0-9\u3040-\u30FF\u4E00-\u9FFF]/.test(m[1])?{form:m[1]}:null;
}
let _formIndex=null,_formIndexLen=-1;
function searchForm(form){
    if(!_formIndex||_formIndexLen!==ALL_TOKENS.length){
        _formIndex=new Map();_formIndexLen=ALL_TOKENS.length;
        for(let i=0;i<ALL_TOKENS.length;i++){
            const t=ALL_TOKENS[i];if(!t||!t.text)continue;
            const k=normalizeGreek(t.text);if(!k)continue;
            let a=_formIndex.get(k);if(!a){a=[];_formIndex.set(k,a);}a.push(i);
        }
    }
    return _formIndex.get(normalizeGreek(form))||[];
}
/* 活用形→レンマの解決（#233）。1語のギリシャ語クエリが、レンマではなく活用形のときだけ候補を返す。
   形の索引（searchForm）の既存データだけで引く。レンマでもある語（lemmaIndex に在る）は従来どおりレンマ解釈を優先し null を返す。
   返り値: null | {form, cands:[{lemma, n(その形の件数)}]}（n の多い順）。語義は選ばない（候補の列挙のみ）。 */
function _resolveFormToLemma(word){
    if(!word||!window.lemmaIndex)return null;
    if(!/[\u0370-\u03FF\u1F00-\u1FFF]/.test(word)||/[A-Za-z0-9\u3040-\u30FF\u4E00-\u9FFF]/.test(word))return null;
    if(window.lemmaIndex.has(normalizeGreek(word)))return null;
    const idxs=searchForm(word);
    if(!idxs.length)return null;
    const by=new Map();
    for(const gi of idxs){
        const t=ALL_TOKENS[gi];if(!t||!t.lemma)continue;
        const k=normalizeGreek(t.lemma);
        let e=by.get(k);if(!e){e={lemma:t.lemma,n:0};by.set(k,e);}
        e.n++;
    }
    if(!by.size)return null;
    if([...by.keys()].some(k=>_lemmaMatches(k,normalizeGreek(word))))return null;   /* 索引の構築途中でも、その語自身がレンマとして存在するなら従来のレンマ解釈 */
    return{form:word,cands:[...by.values()].sort((a,b)=>b.n-a.n)};
}
let _formResolveCur=null;   /* 今回の検索で形→レンマ解決が効いたときだけ {form,lemma,n}。通常は null */
function _clearFormChoices(){const el=document.getElementById('form-resolve-choices');if(el)el.remove();}
function _showFormChoices(fr){
    _showEmpty(_tf('search.formResolve.pickTitle','「{form}」は複数の語の活用形です',{form:fr.form}),_tf('search.formResolve.pickDesc','どの語として検索するか選んでください。'));
    _clearFormChoices();
    const es=document.getElementById('state-empty');if(!es)return;
    const box=document.createElement('div');box.id='form-resolve-choices';box.className='did-you-mean';
    fr.cands.forEach(c=>{
        const chip=document.createElement('span');chip.className='dym-chip';chip.setAttribute('role','button');chip.tabIndex=0;
        chip.appendChild(document.createTextNode(c.lemma));
        const g=document.createElement('span');g.className='dym-gloss';
        g.textContent='（'+_tf('search.formResolve.candCount','この形は{n}件',{n:c.n.toLocaleString()})+'）';chip.appendChild(g);
        const go=()=>_exampleSearch(c.lemma);
        chip.addEventListener('click',go);
        chip.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go();}});
        box.appendChild(chip);
    });
    es.appendChild(box);
}
function searchGreek(tokens,word){
    const normWord=normalizeGreek(word);
    if(IDX.ready){
        const s=new Set();
        for(const arr of[
            SEARCH_INDEX.text.get(word),SEARCH_INDEX.lemma.get(word),
            normWord!==word?SEARCH_INDEX.text.get(normWord):null,
            normWord!==word?SEARCH_INDEX.lemma.get(normWord):null,
        ]){if(arr)for(const i of arr)s.add(i);}
        return s;
    }
    const s=new Set();
    tokens.forEach(t=>{
        if(t.text===word||t.lemma===word){s.add(t.globalIdx);return;}
        if(normalizeGreek(t.text)===normWord||_lemmaMatches(t.lemma,normWord))s.add(t.globalIdx);
    });
    return s;
}
function searchJapanese(tokens,word){
    if(_enMode())return _enGlossSet(word);
    if(_isLatinWord(word))return new Set(); /* 非 EN UI の英字語は単語検索（unifiedSearch）だけが英語グロスで引く。近接・フレーズ等は従来どおり（#31） */
    return _searchJapaneseCore(tokens,word);
}
/* 日本語の語義照合の本体（UI 言語に依存しない）。searchJapanese の挙動は不変。
   英語の別名で概念が発火したときも、日本語 UI と同じ展開結果にするためにここを直接呼ぶ（#33） */
function _searchJapaneseCore(tokens,word){
    if(IDX.l3Ready){const s=JP_PARTIAL_INDEX.get(word);return s||new Set();}
    const s=new Set();
    tokens.forEach(t=>{
        const vals=t.japanese?(Array.isArray(t.japanese)?t.japanese:[t.japanese]):[];
        if(vals.some(v=>v&&v.includes(word))){s.add(t.globalIdx);return;}
        if(t.gloss&&t.gloss.includes(word))s.add(t.globalIdx);
    });
    return s;
}
function searchStrong(tokens,word){
    const normWord=normalizeStrong(word);
    if(IDX.ready){const arr=SEARCH_INDEX.strong.get(normWord);return arr?new Set(arr):new Set();}
    const s=new Set();
    tokens.forEach(t=>{if(normalizeStrong(t.strong)===normWord)s.add(t.globalIdx);});
    return s;
}
/* ============================================================
   Term 抽象（Pattern Search Phase 1）
   検索条件を「軸 + 値」の Term オブジェクトで表す共通モデル。
   resolveTerm() が唯一の解決器（Term → Set<globalIdx>）で、
   既存の resolveIndices() はクエリ文字列を termFromQuery() で
   Term へ変換してここに委譲する（挙動は完全に不変 — 委譲先は
   従来と同じ searchGreek / searchJapanese / searchStrong）。

   Term 形式:
     { axis: 'lemma'|'japanese'|'strong'|'morph', value: string }
     morph は2形式:
       { axis:'morph', value:'V-PAM-2P' }                 … morphタグ完全一致
       { axis:'morph', field:'mood', value:'imperative' } … 分解フィールド一致
         field: pos | tense | voice | mood | case | number | gender | person
         value: トークンの英語小文字値（例 imperative / subjunctive / aorist）

   将来の共起検索（Phase 2）は、resolveTerm が返す Set<globalIdx>
   同士の距離/節スコープの集合演算としてこの上に載せる。
   解決ロジックを resolveTerm の外に増やさないこと。
   ============================================================ */
const _MORPH_TERM_FIELDS = ['tense','voice','mood','case','number','gender','person'];

/* 英語値 → morphタグ1文字（Robinson-Pierpont。_morphMatchesPatternVerbose と同じ体系） */
const _MORPH_TAG_CODE = {
    tense:  { present:'P', imperfect:'I', future:'F', aorist:'A', perfect:'R', pluperfect:'L' },
    voice:  { active:'A', middle:'M', passive:'P' },
    mood:   { indicative:'I', subjunctive:'S', optative:'O', imperative:'M', infinitive:'N', participle:'P' },
    case:   { nominative:'N', genitive:'G', dative:'D', accusative:'A', vocative:'V' },
    number: { singular:'S', plural:'P' },
    gender: { masculine:'M', feminine:'F', neuter:'N' },
    person: { '1':'1', '2':'2', '3':'3' },
};

/* morphタグから分解フィールドの1文字コードを取り出す。
   動詞: V-[tense][voice][mood](-[person][num] | 分詞は -[case][num][gen])
   名詞類: POS-([person])[case][num][gen]
   LXX（corpusId==='LXX'）は10桁の位置タグなので _lxxMorphFields で読む（#90。読み替え規則は形態フィルタと共通）。
   NT は形態フィルタと同じ共通リーダー _ntMorphFields で読む（#91。活用種別・人称の数字を読み飛ばす規則を揃える）。
   _ntMorphFields が null を返す軸（人称数字だけの名詞類タグの格・数・性）は '' とし、どのコードにも一致しない。
   分詞（法 P）の 格・数・性 は従来どおり parts[2] の各文字で読む（#91 の対象外。#93 で _ntMorphFields も同じ読み方で分詞の格・数・性を返すようになったが、本関数のコードは変えていない）。
   対応の無いもの・解読不能は '' を返し、どのコードにも一致しない。 */
function _morphFieldFromTag(morph, field, corpusId) {
    if (corpusId === 'LXX') {
        const f = _lxxMorphFields(morph);
        if (!f) return '';
        const key = field === 'number' ? 'num' : (field === 'gender' ? 'gen' : field);
        return f[key] || '';
    }
    const f = _ntMorphFields(morph);   /* #91: 形態フィルタと共通の読み取り規則 */
    if (f.verbal) {
        if (field === 'tense') return f.tense || '';
        if (field === 'voice') return f.voice || '';
        if (field === 'mood')  return f.mood  || '';
        if (f.mood === 'P') {   /* 分詞: parts[2] = case/num/gen（従来の読み方のまま） */
            const tail = String(morph || '').split('-')[2] || '';
            if (field === 'case')   return tail[0] || '';
            if (field === 'number') return tail[1] || '';
            if (field === 'gender') return tail[2] || '';
            return '';
        }
        if (field === 'person') return f.person || '';
        if (field === 'number') return f.num    || '';
        return '';
    }
    if (field === 'case')   return f.case   || '';
    if (field === 'number') return f.num    || '';
    if (field === 'gender') return f.gen    || '';
    if (field === 'person') return f.person || '';
    return '';
}

function _resolveMorphTerm(tokens, term) {
    const s = new Set();
    /* 形式1: morphタグ完全一致。全トークン対象なら既存 morphIndex を利用 */
    if (!term.field) {
        if (tokens === ALL_TOKENS && window.morphIndex) {
            for (const gi of (window.morphIndex.get(term.value) || [])) s.add(gi);
            return s;
        }
        for (const t of tokens) { if (t.morph === term.value) s.add(t.globalIdx); }
        return s;
    }
    /* 形式2: 分解フィールド一致。
       トークンに平坦フィールド（mood 等）があればそれを照合し、
       無ければ morphタグから解読する（search-tool の軽量トークンはタグのみ）。
       value は英語小文字（imperative 等）またはタグ1文字（M 等）を受ける */
    const field = String(term.field).toLowerCase();
    const val   = String(term.value).toLowerCase();
    if (field === 'pos') {
        for (const t of tokens) {
            const posTag = (t.corpusId === 'LXX'
                ? ((_lxxMorphFields(t.morph) || {}).pos || '')       /* #90: LXX 位置タグの品詞 → NT 側コード */
                : String(t.morph || '').split('-')[0]).toLowerCase();
            if (posTag === val || String(t.class || '').toLowerCase() === val) s.add(t.globalIdx);
        }
        return s;
    }
    if (!_MORPH_TERM_FIELDS.includes(field)) return s;
    const code = (_MORPH_TAG_CODE[field] || {})[val]
        || (String(term.value).length === 1 ? String(term.value).toUpperCase() : null);
    for (const t of tokens) {
        const flat = t[field];
        if (flat) {
            /* 英語値の直接一致に加え、タグ1文字指定（M 等）でも
               平坦フィールドを英語→コード変換して一致させる */
            const flatLower = String(flat).toLowerCase();
            if (flatLower === val ||
                (code && (_MORPH_TAG_CODE[field] || {})[flatLower] === code)) {
                s.add(t.globalIdx);
            }
            continue;
        }
        if (code && _morphFieldFromTag(t.morph, field, t.corpusId) === code) s.add(t.globalIdx);
    }
    return s;
}

function resolveTerm(tokens, term) {
    if (!term || !term.axis || term.value == null || term.value === '') return new Set();
    switch (term.axis) {
        /* lemma 軸は既存 searchGreek と同一挙動（表層形/lemma の正規化一致）。
           resolveIndices の後方互換を最優先し Phase 1 では分離しない */
        case 'lemma':    return searchGreek(tokens, term.value);
        case 'japanese': return searchJapanese(tokens, term.value);
        case 'strong':   return searchStrong(tokens, term.value);
        case 'morph':    return _resolveMorphTerm(tokens, term);
        default:         return new Set();
    }
}

/* クエリ文字列 → Term（既存 detectQueryType の分類をそのまま写像） */
function termFromQuery(word) {
    const qtype = detectQueryType(word);
    if (qtype === 'japanese') return { axis: 'japanese', value: word };
    if (qtype === 'strong')   return { axis: 'strong',   value: word };
    return { axis: 'lemma', value: word };
}

function resolveIndices(tokens,word){
    return resolveTerm(tokens, termFromQuery(word));
}
function matchToken(tok,word){
    if(!word)return false;
    const qtype=detectQueryType(word);
    if(qtype==='japanese'){
        if(_enMode())return _enGlossHas(tok,word);
        if(_isLatinWord(word))return false; /* 従来（'text' 扱い＝ギリシャ語比較のみ）と同じ */
        const vals=tok.japanese?(Array.isArray(tok.japanese)?tok.japanese:[tok.japanese]):[];
        if(vals.some(v=>v&&v.includes(word)))return true;
        return!!(tok.gloss&&tok.gloss.includes(word));
    }
    if(qtype==='strong')return normalizeStrong(tok.strong)===normalizeStrong(word);
    return tok.text===word||tok.lemma===word
        ||normalizeGreek(tok.text)===normalizeGreek(word)
        ||_lemmaMatches(tok.lemma,normalizeGreek(word));
}

/* ============================================================
   Original search algorithms — UNCHANGED
   ============================================================ */

/* lemmaIndex */
function buildLemmaIndex(tokens){
    const idx=new Map();
    for(const tok of tokens){
        const gIdx=tok.globalIdx;          // ★ SSOT
        const key=tok.lemma||tok.text||'';
        if(!key)continue;
        let arr=idx.get(key);if(!arr){arr=[];idx.set(key,arr);}arr.push(gIdx);
        for(const norm of lemmaKeys(key)){if(norm===key)continue;let narr=idx.get(norm);if(!narr){narr=[];idx.set(norm,narr);}narr.push(gIdx);}
    }
    for(const arr of idx.values())arr.sort((a,b)=>a-b);
    return idx;
}
function searchByLemma(lemma){
    const idx = window.lemmaIndex;
    if (!idx) {
        console.warn('[searchByLemma] window.lemmaIndex is not built yet');
        return [];
    }

    const norm = normalizeGreek(String(lemma || ""));
    const result = idx.get(norm);

    if (!result || result.length === 0) {
        // Sample up to 5 keys that are close (by norm prefix) to help diagnose
        const prefix = norm.slice(0, 4);
        const nearKeys = [];
        for (const k of idx.keys()) { if (k.startsWith(prefix)) nearKeys.push(k); if (nearKeys.length >= 5) break; }
        console.warn('[searchByLemma] 0 hits', {
            inputLemma: lemma,
            norm,
            inputBytes: [...lemma].map(c=>'U+'+c.codePointAt(0).toString(16).toUpperCase()),
            normBytes:  [...norm].map(c=>'U+'+c.codePointAt(0).toString(16).toUpperCase()),
            idxSize: idx.size,
            nearKeys,
        });
    } else {
        console.info('[searchByLemma]', {lemma, norm, hits: result.length});
    }

    return result || [];
}
/* 性能計測ヘルパー（監査用。ロジックには影響しない） */
function _logPerfMeasure(name, note) {
    performance.mark(name + '-end');
    performance.measure(name, name + '-start', name + '-end');
    const dur = performance.getEntriesByName(name).pop().duration;
    console.log(`[perf] ${name}${note ? ' (' + note + ')' : ''}: ${dur.toFixed(1)} ms`);
    performance.clearMarks(name + '-start');
    performance.clearMarks(name + '-end');
    performance.clearMeasures(name);
}
/* lemmaIndex / morphIndex の構築回数を追跡する（監査用） */
let _lemmaIndexBuildCount = 0;
let _morphIndexBuildCount = 0;

function _buildAndExposeLemmaIndex(){
    if(window.lemmaIndex){
        console.log(`[perf] lemmaIndex: 構築スキップ（構築済み, 呼び出し #${_lemmaIndexBuildCount+1}）`);
        return;
    }
    _lemmaIndexBuildCount++;
    performance.mark('index-build-start');
    window.lemmaIndex=buildLemmaIndex(ALL_TOKENS);
    _logPerfMeasure('index-build', `buildLemmaIndex [#${_lemmaIndexBuildCount}] ${ALL_TOKENS.length.toLocaleString()} tokens → ${window.lemmaIndex.size.toLocaleString()} keys`);
    const _diag = normalizeGreek('ἀφορίζω');
    console.info('[lemmaIndex] 構築完了 #'+_lemmaIndexBuildCount+' — lemmas:',window.lemmaIndex.size,
        '| ἀφορίζω→', window.lemmaIndex.get(_diag)?.length ?? 'MISSING',
        '| norm='+_diag);
}
/* 明示的な再構築用（データ更新後など）。初回ロードでは呼ばれない */
function _rebuildLemmaIndexIfNeeded(){
    if(!IDX.ready)return;
    if(window.lemmaIndex){
        console.log('[perf] lemmaIndex: _rebuildLemmaIndexIfNeeded — 構築済みのためスキップ');
        return;
    }
    _buildAndExposeLemmaIndex();
}

/* morphIndex */
function buildMorphIndex(tokens){
    const idx=new Map();
    for(const tok of tokens){
        const key=tok.morph;
        if(!key)continue;
        const gIdx=tok.globalIdx;          // ★ SSOT
        let arr=idx.get(key);if(!arr){arr=[];idx.set(key,arr);}arr.push(gIdx);
    }
    for(const arr of idx.values())arr.sort((a,b)=>a-b);
    return idx;
}
function searchByMorph(morph){
    if(!window.morphIndex)return[];
    return window.morphIndex.get(morph)||[];
}
function _buildAndExposeMorphIndex(){
    if(window.morphIndex){
        console.log(`[perf] morphIndex: 構築スキップ（構築済み, 呼び出し #${_morphIndexBuildCount+1}）`);
        return;
    }
    _morphIndexBuildCount++;
    window.morphIndex=buildMorphIndex(ALL_TOKENS);
    console.info('[morphIndex] 構築完了 #'+_morphIndexBuildCount+' — morphTags:',window.morphIndex.size);
}
/* 明示的な再構築用（データ更新後など）。初回ロードでは呼ばれない */
function _rebuildMorphIndexIfNeeded(){
    if(!IDX.ready)return;
    if(window.morphIndex){
        console.log('[perf] morphIndex: _rebuildMorphIndexIfNeeded — 構築済みのためスキップ');
        return;
    }
    _buildAndExposeMorphIndex();
}

/* phraseSearch — globalIdx SSOT版
   lemmaIndex の値はすべて globalIdx の配列。
   連続判定は「anchorGlobalIdx + k+1」という配列オフセット加算ではなく
   「後続語の globalIdx === anchorGlobalIdx + k+1」という globalIdx差分で行う。
   ALL_TOKENS[gi] によるトークン復元も globalIdx 経由で行う。          */
function searchPhrase(lemmas){
    const idx=window.lemmaIndex;
    if(!idx)return[];
    if(!lemmas||lemmas.length===0)return[];
    // lists[k] = globalIdx の配列（lemmaIndex の値はすべて globalIdx）
    const lists=lemmas.map(l=>{
        const norm = normalizeGreek(String(l || ""));
        return idx.get(norm) || [];
    });
    if(lists.some(arr=>arr.length===0))return[];
    // sets[k] = lists[k+1] を Set 化（globalIdx の集合）
    const first=lists[0],results=[],sets=lists.slice(1).map(arr=>new Set(arr));
    for(let i=0;i<first.length;i++){
        const anchorGi=first[i];  // anchorGi は globalIdx
        let match=true;
        for(let k=0;k<sets.length;k++){
            // ★ 連続判定: 次語の globalIdx = anchorGi + (k+1)
            if(!sets[k].has(anchorGi+k+1)){match=false;break;}
        }
        if(match)results.push(anchorGi);  // 戻り値は globalIdx
    }
    return results;
}

/* searchPhraseJapanese — 日本語グロスによる連続フレーズ検索
   words: 空白で分割した日本語グロスの配列
   JP_PARTIAL_INDEX をアンカー候補に使い、連続するトークンのグロスと照合する */
function searchPhraseJapanese(words){
    if(!words||words.length===0)return[];
    const first=words[0];
    // アンカー候補: 最初の語にマッチするglobalIdx一覧
    let candidates;
    if(_enMode()){
        candidates=[..._enGlossSet(first)];
    }else if(IDX.l3Ready){
        candidates=[...(JP_PARTIAL_INDEX.get(first)||new Set())];
    }else{
        candidates=[];
        ALL_TOKENS.forEach(t=>{
            const vals=t.japanese?(Array.isArray(t.japanese)?t.japanese:[t.japanese]):(t.gloss?[t.gloss]:[]);
            if(vals.some(v=>v&&v.includes(first)))candidates.push(t.globalIdx);
        });
    }
    if(candidates.length===0)return[];
    if(words.length===1)return candidates;

    const results=[];
    for(const anchorGi of candidates){
        let match=true;
        for(let k=1;k<words.length;k++){
            const nextTok=ALL_TOKENS[anchorGi+k];
            if(!nextTok){match=false;break;}
            const vals=nextTok.japanese
                ?(Array.isArray(nextTok.japanese)?nextTok.japanese:[nextTok.japanese])
                :(nextTok.gloss?[nextTok.gloss]:[]);
            if(_enMode()?!_enGlossHas(nextTok,words[k]):!vals.some(v=>v&&v.includes(words[k]))){match=false;break;}
        }
        if(match)results.push(anchorGi);
    }
    return results;
}

/* proximitySearch */
async function runProximitySearch({word1,word2=null,distance=5,scope='all',ref:_ref=''}){
    const tokens=await loadTokensForScope(scope,_ref);
    // resolveIndices は globalIdx の Set を返す
    const w1Set=resolveIndices(tokens,word1);
    const w1GiList=[...w1Set].sort((a,b)=>a-b);  // globalIdx のリスト
    const w2Set=word2?resolveIndices(tokens,word2):new Set();
    const coocMap=new Map(),hits=[];
    // _giToTok: globalIdx → token の高速ルックアップ（ALL_TOKENS は gIdx連番）
    const _allToks=ALL_TOKENS;
    const _giToTok=gi=>_allToks[gi];
    for(const anchorGi of w1GiList){
        // ★ ウィンドウ境界も globalIdx で計算
        const winStart=Math.max(0,anchorGi-distance);
        const winEnd=Math.min(_allToks.length-1,anchorGi+distance);
        if(word2){
            let found=false;
            for(let gi=winStart;gi<=winEnd;gi++){
                // ★ w2 との距離判定 = globalIdx差分
                if(gi!==anchorGi&&w2Set.has(gi)){found=true;break;}
            }
            if(!found)continue;
        }
        // ★ anchorIdx = anchorGi（globalIdx）。ref は持たない（表示専用）
        hits.push({anchorIdx:anchorGi,start:winStart,end:winEnd,tokens:_allToks});
        for(let gi=winStart;gi<=winEnd;gi++){
            if(gi===anchorGi)continue;
            const t=_giToTok(gi);
            if(!t||!t.text||t.text.length<2)continue;
            if(STOP_WORDS.has(t.text))continue;
            if(w1Set.has(gi))continue;
            // ★ 距離重み = 1 / (globalIdx差 + 1)
            const dist=Math.abs(gi-anchorGi);
            const w=1/(dist+1),key=t.text;
            const e=coocMap.get(key)||{weightedScore:0,rawCount:0};
            e.weightedScore+=w;e.rawCount+=1;
            coocMap.set(key,e);
        }
    }
    return{coocMap,hits,totalW1:w1GiList.length};
}

/* ============================================================
   Term 共起検索（Pattern Search Phase 2）
   Phase 1 の resolveTerm を使い、Term × Term の共起を検索する。
   runProximitySearch（語×語）は変更しない並行実装で、戻り値は
   同じ形式 {coocMap, hits, totalW1}（hits[].anchorIdx/start/end/tokens）。
   既存の描画・グルーピング（groupHitsByLemma 等）がそのまま使える。

   options:
     scope:    'verse'（既定）… 同一節内（token.ref の節キー）に
                termB のトークンが（anchor 自身とは別に）存在する
               'window'        … 既存と同一の globalIdx 距離窓
     distance: 窓の半径（scope='window' のみ・既定 5）

   例（互いに＋命令形）:
     runTermProximitySearch(
         { axis:'lemma', value:'ἀλλήλων' },
         { axis:'morph', field:'mood', value:'imperative' },
         { scope:'verse' })

   制約: 新インデックス禁止（実行時の集合演算のみ）。
         Wallace registry / ClauseAnalyzer には触れない。
   ============================================================ */
function _verseKeyOf(tok) {
    /* ref 'MAT 2:13!22' → 'MAT 2:13'。ref が無い場合は構造フィールドから組み立てる */
    if (tok.ref) return String(tok.ref).split('!')[0];
    return `${tok.bookKey || tok.book || ''} ${tok.ch ?? tok.chapter ?? ''}:${tok.verse ?? ''}`;
}

async function runTermProximitySearch(termA, termB, options = {}) {
    const scope    = options.scope || 'verse';
    const distance = options.distance ?? 5;
    await _ensureFullIndex();
    const _allToks = ALL_TOKENS;
    const _giToTok = gi => _allToks[gi];

    const aSet = resolveTerm(_allToks, termA);
    const bSet = termB ? resolveTerm(_allToks, termB) : new Set();
    const aGiList = [...aSet].sort((x, y) => x - y);
    const coocMap = new Map(), hits = [];

    /* verse スコープ用: 節キー → termB トークンの globalIdx 一覧 */
    let bByVerse = null;
    if (scope === 'verse' && termB) {
        bByVerse = new Map();
        for (const gi of bSet) {
            const t = _giToTok(gi);
            if (!t) continue;
            const key = _verseKeyOf(t);
            let arr = bByVerse.get(key);
            if (!arr) { arr = []; bByVerse.set(key, arr); }
            arr.push(gi);
        }
    }

    /* anchor の節境界を globalIdx 連番上で前後に歩いて求める（節は連続配置） */
    function _verseBounds(anchorGi) {
        const key = _verseKeyOf(_giToTok(anchorGi));
        let s = anchorGi, e = anchorGi;
        while (s > 0 && _giToTok(s - 1) && _verseKeyOf(_giToTok(s - 1)) === key) s--;
        while (e < _allToks.length - 1 && _giToTok(e + 1) && _verseKeyOf(_giToTok(e + 1)) === key) e++;
        return [s, e];
    }

    for (const anchorGi of aGiList) {
        let winStart, winEnd;
        if (scope === 'verse') {
            /* 共起判定: 同じ節に anchor 自身以外の termB トークンがあるか */
            if (termB) {
                const arr = bByVerse.get(_verseKeyOf(_giToTok(anchorGi)));
                if (!arr || !arr.some(gi => gi !== anchorGi)) continue;
            }
            [winStart, winEnd] = _verseBounds(anchorGi);
        } else {
            winStart = Math.max(0, anchorGi - distance);
            winEnd   = Math.min(_allToks.length - 1, anchorGi + distance);
            if (termB) {
                let found = false;
                for (let gi = winStart; gi <= winEnd; gi++) {
                    if (gi !== anchorGi && bSet.has(gi)) { found = true; break; }
                }
                if (!found) continue;
            }
        }
        hits.push({ anchorIdx: anchorGi, start: winStart, end: winEnd, tokens: _allToks });
        /* coocMap は既存 runProximitySearch と同じ重み付け・除外規則 */
        for (let gi = winStart; gi <= winEnd; gi++) {
            if (gi === anchorGi) continue;
            const t = _giToTok(gi);
            if (!t || !t.text || t.text.length < 2) continue;
            if (STOP_WORDS.has(t.text)) continue;
            if (aSet.has(gi)) continue;
            const dist = Math.abs(gi - anchorGi);
            const w = 1 / (dist + 1), key = t.text;
            const e = coocMap.get(key) || { weightedScore: 0, rawCount: 0 };
            e.weightedScore += w; e.rawCount += 1;
            coocMap.set(key, e);
        }
    }
    return { coocMap, hits, totalW1: aGiList.length };
}

/* ============================================================
   パターン検索プリセット（Pattern Search Phase 3）
   search-patterns.json（保存された Term クエリ）を読み込み、
   空状態画面にチップとして表示する。実行は
   runTermProximitySearch（Phase 2）のみ — 新しい検索エンジン・
   インデックス・Wallace registry / ClauseAnalyzer には触れない。
   結果表示は既存の統合検索レンダラ（_renderUnifiedResults）を
   そのまま再利用する（prox レイヤーと同じグローバル形状に詰める）。
   読み込み失敗時は入口が出ないだけで、既存UI・既存検索は不変。
   ============================================================ */
let SEARCH_PATTERNS = [];

/* ============================================================
   概念検索（Concept Search Phase 4-1）
   Concept は「日本語の検索語 → Term[]」への展開だけを担う層。
   検索は実行しない（実行は既存 resolveTerm / 既存レイヤーのみ）。
   一方向: query → resolveConcept() → Term[] → resolveTerm() → 検索。
   label / aliases への完全一致でのみ発火し、未登録語は null を返す
   （＝既存検索を100%維持する後方互換が絶対条件）。
   ============================================================ */
let SEARCH_CONCEPTS = [];

async function _loadSearchConcepts() {
    try {
        const r = await fetch('../assets/data/search-concepts.json');
        if (!r.ok) return;
        const data = await r.json();
        if (!data || !Array.isArray(data.concepts)) return;
        /* Phase 4-2 schema: terms 以外（patterns/syntaxTypes/related/children）
           は Knowledge Graph の土台としてデータのみ保持し、検索には使わない。
           型検証: 必須（id/label/terms）を満たすものだけ採用し、
           拡張フィールドは常に配列へ正規化する（欠落・型違いは空配列）。 */
        const arr = v => (Array.isArray(v) ? v : []);
        SEARCH_CONCEPTS = data.concepts
            .filter(c => c && c.id && c.label && Array.isArray(c.terms) && c.terms.length > 0)
            .map(c => ({
                id:          c.id,
                label:       c.label,
                label_en:    typeof c.label_en === 'string' ? c.label_en : '',
                aliases:     arr(c.aliases),
                aliases_en:  arr(c.aliases_en).filter(a => typeof a === 'string').map(a => a.toLowerCase()),
                label_es:    typeof c.label_es === 'string' ? c.label_es : '',
                aliases_es:  arr(c.aliases_es).filter(a => typeof a === 'string').map(a => a.toLowerCase()),
                terms:       c.terms,
                patterns:    arr(c.patterns),
                syntaxTypes: arr(c.syntaxTypes),
                related:     arr(c.related),
                children:    arr(c.children),
            }));
        _renderConceptDiscoveryChips();
    } catch (_) { /* 失敗 = Concept 層が無いだけ（既存検索は不変） */ }
}

/* 空き状態「テーマから探す」チップ — Top 8 Concept を発見入口として提示 */
const CONCEPT_DISCOVERY_IDS = ['love','prayer','faith','salvation','sin','christ','cross','resurrection'];

function _renderConceptDiscoveryChips() {
    const sec  = document.getElementById('concept-discovery-section');
    const wrap = document.getElementById('concept-discovery-chips');
    if (!sec || !wrap || SEARCH_CONCEPTS.length === 0) return;
    const top = CONCEPT_DISCOVERY_IDS
        .map(id => SEARCH_CONCEPTS.find(c => c.id === id))
        .filter(Boolean);
    if (top.length === 0) return;
    wrap.innerHTML = '';
    top.forEach(concept => {
        const chip = document.createElement('span');
        chip.className = 'ex-chip';
        chip.textContent = concept.label;
        chip.addEventListener('click', () => _exampleSearch(concept.label));
        wrap.appendChild(chip);
    });
    sec.style.display = '';
}

/* 発火判定の唯一の入口（resolveConcept / _findConceptByQuery 共通）。
   日本語の label／aliases は従来どおり完全一致。allowEn のときだけ、英語の
   label_en／aliases_en にも小文字化して完全一致で発火する（UI 言語によらない。
   単語1語の検索のみ allowEn=true で呼ばれる）。戻り値: {concept, via:'ja'|'en'} または null */
/* #59: スペイン語の語（アクセント付き）も Latin 文字として扱う。照合はアクセントと大文字小文字を無視（oración＝oracion）。 */
function _isLatinLetters(w){return /^[\p{Script=Latin}][\p{Script=Latin}'’]*$/u.test(String(w==null?'':w));}
function _noAccent(w){return String(w==null?'':w).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();}
function _matchConcept(query, allowEn) {
    const q = String(query || '').trim();
    if (!q || SEARCH_CONCEPTS.length === 0) return null;
    for (const c of SEARCH_CONCEPTS) {
        if (c.label === q || (Array.isArray(c.aliases) && c.aliases.includes(q))) return { concept: c, via: 'ja' };
    }
    if (allowEn && _isLatinWord(q)) {
        const ql = q.toLowerCase();
        for (const c of SEARCH_CONCEPTS) {
            if ((c.label_en && c.label_en.toLowerCase() === ql) || c.aliases_en.includes(ql)) return { concept: c, via: 'en' };
        }
    }
    /* スペイン語（#59）: UI 言語によらず、label_es／aliases_es にも単語1語の完全一致（アクセント無視）で発火する。英語の照合が先（概念間の衝突は無いことを確認済み） */
    if (allowEn && _isLatinLetters(q)) {
        const qa = _noAccent(q);
        for (const c of SEARCH_CONCEPTS) {
            if ((c.label_es && _noAccent(c.label_es) === qa) || c.aliases_es.some(a => _noAccent(a) === qa)) return { concept: c, via: 'es' };
        }
    }
    return null;
}

/* 検索語 → Term[]（Concept 未登録なら null）。検索は実行しない */
function resolveConcept(query, allowEn) {
    const m = _matchConcept(query, allowEn);
    return m ? m.concept.terms.slice() : null;
}

/* ============================================================
   Concept Insight（Phase 4-3・表示のみ）
   Concept 発火時に検索結果の上部へ知識カードを描くだけの層。
   検索件数・順位・ロジックには一切関与しない（データ源は
   search-concepts.json のみ。Wallace Registry は参照しない —
   syntaxTypes の表示ラベルは JSON 側に写しを持つ）。
   クリックは既存機能の呼び出しのみ:
     関連する概念 → 検索ボックスへ label を入れて unifiedSearch()
     関連する検索 → runPatternSearch()
     関連する文法 → _synInit()（既存の Wallace 型検索）
   ============================================================ */
let _activeInsightConcept = null;
let _conceptViaEn = false;   /* 直近の検索が英語・スペイン語の別名（label_en／aliases_en／label_es／aliases_es）で概念発火したか。英語グロス検索の注記・併記の抑止に使う */

function _findConceptByQuery(q, allowEn) {
    const m = _matchConcept(q, allowEn);
    return m ? m.concept : null;
}
/* UI 言語に応じた概念名: EN は label_en、ES は label_es（無ければ従来の label）。JA は常に label */
function _esMode(){return !!(window.I18N&&I18N.lang==='es');}
function _cLabel(c) { return (_enMode() && c.label_en) || (_esMode() && c.label_es) || c.label; }
/* 概念チップのクリックで検索ボックスへ入れる語。EN は発火できる1語（label_en が1語ならそれ、複数語なら aliases_en の先頭）。JA は label のまま。ES は label_es が1語ならそれ、複数語なら aliases_es の先頭 */
function _cSearchWord(c) {
    if (_esMode()) {
        if (c.label_es && !/\s/.test(c.label_es)) return c.label_es;
        return (c.aliases_es && c.aliases_es[0]) || c.label;
    }
    if (!_enMode()) return c.label;
    if (c.label_en && !/\s/.test(c.label_en)) return c.label_en;
    return (c.aliases_en && c.aliases_en[0]) || c.label;
}
function _conceptById(id) {
    return SEARCH_CONCEPTS.find(c => c.id === id) || null;
}

function _renderConceptInsight(concept) {
    const el = document.getElementById('concept-insight');
    if (!el) return;
    if (!concept) { el.style.display = 'none'; el.innerHTML = ''; return; }

    const rel = (concept.related || []).map(id => _conceptById(id)).filter(Boolean);
    const pats = (concept.patterns || []).map(pid => {
        const i = SEARCH_PATTERNS.findIndex(p => p.id === pid);
        return i >= 0 ? { i, label: _patLabel(SEARCH_PATTERNS[i]) } : null;
    }).filter(Boolean);
    const syns = (concept.syntaxTypes || []).map(s =>
        typeof s === 'string' ? { id: s, label: s }
        : (s && s.id ? { id: s.id, label: (_enMode() && s.label_en) || (_esMode() && s.label_es) || s.label || s.id } : null)).filter(Boolean);

    /* 空のセクションは見出しごと出さない（「関連する文法」空配列時の非表示を含む） */
    const sec = (title, chips) => chips
        ? `<div class="ci-section"><div class="ci-section-title">${title}</div>
           <div class="layer-chips ci-chips">${chips}</div></div>` : '';
    const _REL_FOLD = 8;
    const _mkRelChip = c =>
        `<span class="layer-chip lemma" data-concept-label="${_escH(_cSearchWord(c))}">${_escH(_cLabel(c))}</span>`;
    const relHtml = rel.length <= _REL_FOLD
        ? rel.map(_mkRelChip).join('')
        : rel.slice(0, _REL_FOLD).map(_mkRelChip).join('')
            + `<button class="ci-related-more-btn expand-btn" onclick="this.style.display='none';this.nextElementSibling.style.display='contents'">${_tf('search.ci.more','さらに表示 ({n})',{n:rel.length - _REL_FOLD})}</button>`
            + `<span style="display:none">${rel.slice(_REL_FOLD).map(_mkRelChip).join('')}</span>`;
    const patHtml = pats.map(p =>
        `<span class="layer-chip prox" onclick="runPatternSearch(${p.i})">${_escH(p.label)}</span>`).join('');
    const synHtml = syns.map(s =>
        `<span class="layer-chip morph" data-syntax-id="${_escH(s.id)}">${_escH(s.label)}</span>`).join('');

    /* 関連するギリシャ語（Phase 6-2）: 「日本語概念 → ギリシャ語語彙 → 語義 →
       文法/用例」の読書導線。件数は既存 resolveTerm を呼ぶだけ（表示専用 —
       検索結果・件数には一切関与しない）。グロス未取得・出現0の行は非表示。
       行クリックは既存の Abbott-Smith 辞書モーダル（_asOpen）を再利用する */
    let lexHtml = '';
    try {
        if (typeof ALL_TOKENS !== 'undefined' && ALL_TOKENS.length > 0) {
            const rows = [];
            for (const t of (concept.terms || [])) {
                if (!t || t.axis !== 'lemma') continue;
                const set = resolveTerm(ALL_TOKENS, t);
                if (set.size === 0) continue;                     /* 未出現は非表示 */
                /* 語義: グロスを持つ出現を探す（LXX トークンは japanese が無い
                   ことがあるため、先頭1件でなく上限つきで走査する） */
                let gloss = '';
                let probes = 0;
                if (_enMode() || _esMode()) {
                    /* EN/ES: グループバーと同じ「最頻グロス」に揃える（先頭トークンの活用形グロスにしない） */
                    const gc = new Map();
                    for (const gi of set) { const tk = ALL_TOKENS[gi]; const dg = tk && _dispGloss(tk); if (dg) gc.set(dg, (gc.get(dg) || 0) + 1); }
                    if (!gc.size && _svMode()) for (const gi of set) { const tk = ALL_TOKENS[gi]; const dg = tk && _dispGlossEn(tk); if (dg) gc.set(dg, (gc.get(dg) || 0) + 1); }
                    let bn = 0; for (const [k, v] of gc) if (v > bn) { gloss = k; bn = v; }
                }
                if (!gloss) for (const gi of set) {
                    const tok = ALL_TOKENS[gi];
                    gloss = (tok && ((_enMode() || _esMode()) ? (_dispGloss(tok) || _dispGlossEn(tok)) : (tok.japanese || tok.gloss))) || '';
                    if (gloss || ++probes >= 200) break;
                }
                if (!gloss) continue;                             /* 語義未取得は非表示 */
                rows.push({ lemma: t.value, gloss, n: set.size });
            }
            rows.sort((a, b) => b.n - a.n);
            if (rows.length) {
                lexHtml = `<div class="ci-section"><div class="ci-section-title">${_tf('search.ci.relatedGreek','関連するギリシャ語')}</div>
                    <div class="ci-lex">${rows.map(r =>
                        `<span class="ci-lex-row" data-lemma="${_escH(r.lemma)}" title="${_escH(_tf('search.ci.openDict','Abbott-Smith 辞書を開く'))}">
                            <span class="ci-lex-greek">${_escH(r.lemma)}</span
                            ><span class="ci-lex-gloss">${_escH(r.gloss)}</span
                            ><span class="ci-lex-count">${_tf('search.count.times','{n}回',{n:r.n})}</span>
                        </span>`).join('')}</div></div>`;
            }
        }
    } catch (_) { lexHtml = ''; }   /* 失敗はセクション非表示のみ（静寂） */

    /* Advanced sections (patterns / syntax) go into a collapsible details block */
    const advancedSections = [
        patHtml  ? `<div class="ci-section"><div class="ci-section-title">${_tf('search.ci.patterns','パターンで探す')}</div><div class="layer-chips ci-chips">${patHtml}</div></div>` : '',
        synHtml  ? `<div class="ci-section"><div class="ci-section-title">${_tf('search.ci.syntax','構文で探す')}</div><div class="layer-chips ci-chips">${synHtml}</div></div>` : '',
    ].join('');
    const advancedHtml = advancedSections
        ? `<details class="ci-advanced">
               <summary class="ci-advanced-toggle">${_tf('search.ci.advanced','さらに詳しく')}</summary>
               <div class="ci-advanced-body">${advancedSections}</div>
           </details>` : '';

    const body = lexHtml + sec(_tf('search.ci.relatedConcepts','関連する概念'), relHtml) + advancedHtml;
    if (!body) { el.style.display = 'none'; el.innerHTML = ''; return; }
    el.innerHTML = `<details class="ci-outer">
        <summary class="ci-summary">
            <span class="ci-summary-label">${_tf('search.ci.about','「{label}」について',{label:_escH(_cLabel(concept))})}</span>
            <span class="ci-summary-hint">${_tf('search.ci.hint','ことばを深める')}</span>
        </summary>
        <div class="ci-outer-body">${body}</div>
    </details>`;
    el.style.display = '';
    if (!el._ciListenerAdded) {
        el.addEventListener('click', e => {
            const c = e.target.closest('[data-concept-label]');
            if (c) { _ciConceptClick(c.dataset.conceptLabel); return; }
            const s = e.target.closest('[data-syntax-id]');
            if (s) { _ciSyntaxClick(s.dataset.syntaxId); return; }
            const l = e.target.closest('[data-lemma]');
            if (l) { _ciLexiconClick(l.dataset.lemma); }
        });
        el._ciListenerAdded = true;
    }
}

/* 語彙行クリック → 既存 Abbott-Smith モーダルを開く。
   _asOpen は _lastQuery を読むため、一時的に差し替えて即復元する
   （_asOpen 冒頭で同期的に読まれるので安全。既存関数は無変更） */
function _ciLexiconClick(lemma) {
    const prev = typeof _lastQuery !== 'undefined' ? _lastQuery : '';
    try {
        _lastQuery = lemma;
        _asOpen();
    } finally {
        _lastQuery = prev;
    }
}

function _ciConceptClick(label) {
    const input = document.getElementById('unified-search-input');
    if (input) input.value = label;
    unifiedSearch();   /* 既存の検索を呼ぶだけ（Concept 展開は既存経路が行う） */
}
function _ciSyntaxClick(id) {
    if (_genreTab === 'syn') { _synTabOpenType(id); return; }   /* #202：統語タブでは同じタブ内で従来表示を開く */
    _synInit(id);      /* 既存の Wallace 型検索を呼ぶだけ */
}

/* パターン表示文言: ES は JSON の *_es を優先し（#104: 現状データに *_es は無いため、無い間は従来のフォールバックのまま）、
   次に辞書のある言語（EN・ES）の *_en、無ければ（JA・欠落）従来どおり日本語。 */
function _patLabel(p) { return (_esMode() && p.label_es) || (_sLoc() && p.label_en) || p.label; }
function _patDesc(p) { return (_esMode() && p.description_es) || (_sLoc() && p.description_en) || p.description || ''; }
function _patPattern(p) { return (_esMode() && p.pattern_es) || (_sLoc() && p.pattern_en) || p.pattern || ''; }

async function _loadSearchPatterns() {
    try {
        const r = await fetch('../assets/data/search-patterns.json');
        if (!r.ok) return;
        const data = await r.json();
        if (!data || !Array.isArray(data.patterns)) return;
        SEARCH_PATTERNS = data.patterns.filter(p =>
            p && p.id && p.label && p.query && p.query.type === 'cooccurrence' &&
            p.query.termA && p.query.termB);
    } catch (_) { /* 失敗 = パターン非表示のまま（静寂） */ }
}

function _renderPatternChips() {
    const sec  = document.getElementById('pattern-search-section');
    const wrap = document.getElementById('pattern-chips');
    if (!sec || !wrap || SEARCH_PATTERNS.length === 0) return;
    wrap.innerHTML = SEARCH_PATTERNS.map((p, i) =>
        `<span class="layer-chip prox" title="${_escH(_patDesc(p))}"
            onclick="runPatternSearch(${i})">${_escH(_patLabel(p))}</span>`).join('');
    sec.style.display = '';
}

/* runPatternSearch: パターンカードクリック → SQS にフィルタを追加して unifiedSearch で再実行。
   専用の検索実行ルートは廃止し、unifiedSearch に一元化（Search Query State 統合）。 */
function runPatternSearch(i) {
    const p = SEARCH_PATTERNS[i];
    if (!p || !p.query || p.query.type !== 'cooccurrence') return;
    _sqsAddFilter({ type: 'pattern', id: p.id, label: _patLabel(p), pattern: _patPattern(p), query: p.query });
}

function groupHitsByLemma(hits){
    const map=new Map();
    for(const h of hits){
        const tok=h.tokens[h.anchorIdx],lemma=tok.lemma||tok.text||'?';
        if(!map.has(lemma)){
            map.set(lemma,{lemma,japanese:(_enMode()||_esMode())?_dispGloss(tok):(tok.japanese||tok.gloss||null),
                gloss:_esMode()?_esGlossText(tok):(tok.gloss||null),strong:tok.strong||null,hits:[],coocMap:new Map()});
        }
        const group=map.get(lemma);
        group.hits.push(h);
        if(_svMode()&&_dispGlossEn(tok)){const _ge=_dispGlossEn(tok);const ec=group._gce||(group._gce=new Map());ec.set(_ge,(ec.get(_ge)||0)+1);
            if(!group._gc){let b=null,n=0;for(const[k,v]of ec)if(v>n){b=k;n=v;}group.japanese=b;}} // SV: glossSv が無いグループは英語の最頻値
        if((_enMode()||_esMode())&&_dispGloss(tok)){ // EN/ES: 見出しのグロスはグループ内で最頻のもの（先頭トークンの活用形グロスにしない）
            const _dg=_dispGloss(tok);
            const gc=group._gc||(group._gc=new Map());gc.set(_dg,(gc.get(_dg)||0)+1);
            let best=null,bn=0;for(const[k,v]of gc)if(v>bn){best=k;bn=v;}
            group.japanese=best;
        }
        const{anchorIdx,start,end,tokens:tks}=h;
        for(let j=start;j<=end;j++){
            if(j===anchorIdx)continue;
            const t=tks[j];
            if(!t.text||t.text.length<2)continue;
            if(STOP_WORDS.has(t.text))continue;
            if(t.lemma===lemma||t.text===lemma)continue;
            const w=1/(Math.abs(j-anchorIdx)+1),key=t.text;
            const e=group.coocMap.get(key)||{weightedScore:0,rawCount:0};
            e.weightedScore+=w;e.rawCount+=1;
            group.coocMap.set(key,e);
        }
    }
    return[...map.values()].sort((a,b)=>b.hits.length-a.hits.length);
}

/* ============================================================
   Translation fetcher（original — unchanged）
   ============================================================ */
/* _transCache: cacheKey(bookKey/ch) → Promise<object|null>
   Promise を直接格納することで、同一章への並行呼び出し全員が同一 Promise を await し
   「set(null)→他のコールがnullを取得」という競合状態を防ぐ。 */
const _transCache=new Map();
async function _fetchTransVerse(bookKey,ch,verseNum){
    const _sv=_svMode();   // SV は KARLXII1873 のみ（#118。UI 言語の基準訳。内容言語は英語でも引用文はスウェーデン語。無い節はギリシャ語のみ）
    const _en=_enMode();   // EN は WEB のみ（無い節は翻訳文を出さない＝ギリシャ語のみ）
    const _es=_esMode();   // ES は RVR1909 のみ（#61a。同じく無い節はギリシャ語のみ）
    const cacheKey=`${_sv?'sv:':_en?'en:':_es?'es:':''}${bookKey}/${ch}`;
    if(!_transCache.has(cacheKey)){
        const fetchPromise=(async()=>{
            for(const transId of(_sv?['KARLXII1873']:_en?['WEB']:_es?['RVR1909']:['JA1955','KAI17'])){
                /* 複数訳を順に試す意図的なフォールバック（KAI17等が未収録の書物を持つのは
                   仕様であり障害ではない）。__failedFetches には積まないが、追跡可能にする。 */
                try{
                    const res=await fetch(`../translations/${transId}/${bookKey}/${ch}.json`);
                    if(res.ok)return await res.json();
                    console.info(`[translation] ${transId}/${bookKey}/${ch} not available (HTTP ${res.status})`);
                }catch(err){console.info(`[translation] ${transId}/${bookKey}/${ch} fetch error`,err);}
            }
            console.warn(`[translation] ${bookKey}/${ch} — 全訳文ソースで取得失敗`);
            return null;
        })();
        _transCache.set(cacheKey,fetchPromise);
    }
    const data=await _transCache.get(cacheKey);
    if(!data||!data.verses){
        if(!_en&&!_es)console.warn(`[translation] ${bookKey}/${ch}:${verseNum} — verses オブジェクト不在`,{data});
        return null;
    }
    const text=data.verses[verseNum]||null;
    if(!text) console.warn(`[translation] ${bookKey}/${ch}:${verseNum} — 節キー不在`,{keys:Object.keys(data.verses).slice(0,5)});
    return text;
}

/* ============================================================
   Suggest（original logic — rewired to new input ID）
   ============================================================ */
/* EN: 英語グロスからの候補（前方一致。語は先頭の語形ごとにレンマへまとめる） */
function _getSuggestionsEn(query){
    const q=query.toLowerCase();
    if(q.length<2)return[];
    const lemmaMap=new Map();
    let words=0;
    for(const [w,arr] of _enGlossIndex()){
        if(!w.startsWith(q))continue;
        if(++words>30)break;
        for(const gi of arr){
            const tok=ALL_TOKENS[gi];if(!tok)continue;
            const lemma=tok.lemma||tok.text;
            if(!lemmaMap.has(lemma))lemmaMap.set(lemma,{count:0,tok,posSet:new Set()});
            const e=lemmaMap.get(lemma);e.count++;
            if(tok.morph)e.posSet.add(tok.morph.split('-')[0]);
        }
    }
    return[...lemmaMap.entries()].sort((a,b)=>b[1].count-a[1].count).slice(0,8)
        .map(([lemma,{count,tok,posSet}])=>({lemma,jp:tok.gloss||'',
            pos:[...posSet].map(p=>_posLabel(p)).join(_tf('search.sep','・')),count}));
}
function _getSuggestions(query){
    if(!query)return[];
    if(_enMode())return _getSuggestionsEn(query);
    if(IDX.l3Ready){
        const idxSet=JP_PARTIAL_INDEX.get(query);
        if(!idxSet||idxSet.size===0)return[];
        const lemmaMap=new Map();
        for(const i of idxSet){
            const tok=ALL_TOKENS[i];if(!tok)continue;
            const lemma=tok.lemma||tok.text;
            if(!lemmaMap.has(lemma))lemmaMap.set(lemma,{count:0,tok,posSet:new Set()});
            const entry=lemmaMap.get(lemma);
            entry.count++;
            if(tok.morph)entry.posSet.add(tok.morph.split('-')[0]);
        }
        return[...lemmaMap.entries()].sort((a,b)=>b[1].count-a[1].count).slice(0,8)
            .map(([lemma,{count,tok,posSet}])=>{
                const jpVals=tok.japanese?(Array.isArray(tok.japanese)?tok.japanese:[tok.japanese]):(tok.gloss?[tok.gloss]:[]);
                return{lemma,jp:jpVals.slice(0,2).join('・')||'',
                    pos:[...posSet].map(p=>_posLabel(p)).join(_tf('search.sep','・'))||'',count};
            });
    }
    const lemmaMap=new Map();
    for(const toks of Object.values(tokenCache)){
        for(const tok of toks){
            const vals=tok.japanese?(Array.isArray(tok.japanese)?tok.japanese:[tok.japanese]):(tok.gloss?[tok.gloss]:[]);
            if(!vals.some(v=>v&&v.includes(query)))continue;
            const lemma=tok.lemma||tok.text;
            if(!lemmaMap.has(lemma))lemmaMap.set(lemma,{count:0,tok,posSet:new Set()});
            const entry=lemmaMap.get(lemma);
            entry.count++;
            if(tok.morph)entry.posSet.add(tok.morph.split('-')[0]);
        }
    }
    if(lemmaMap.size===0)return[];
    return[...lemmaMap.entries()].sort((a,b)=>b[1].count-a[1].count).slice(0,8)
        .map(([lemma,{count,tok,posSet}])=>{
            const jpVals=tok.japanese?(Array.isArray(tok.japanese)?tok.japanese:[tok.japanese]):(tok.gloss?[tok.gloss]:[]);
            return{lemma,jp:jpVals.slice(0,2).join('・')||'',
                pos:[...posSet].map(p=>_posLabel(p)).join(_tf('search.sep','・'))||'',count};
        });
}
function _showSuggest(suggestions){
    const dd=document.getElementById('suggest-dropdown');
    dd.innerHTML='';
    if(suggestions.length===0){dd.classList.remove('open');return;}
    suggestions.forEach(s=>{
        const item=document.createElement('div');
        item.className='suggest-item app-menu-item';
        item.innerHTML=`
            <div style="display:flex;align-items:baseline;gap:4px;">
                ${s.jp?`<span class="suggest-jp">${_escH(s.jp)}</span>`:''}
                <span class="suggest-gr">${_escH(s.lemma)}</span>
                ${s.pos?`<span class="suggest-pos">${_escH(s.pos)}</span>`:''}
            </div>
            <span class="suggest-count">${_tp('search.suggest.count','{n}箇所',s.count)}</span>`;
        item.addEventListener('mousedown',e=>{
            e.preventDefault();
            document.getElementById('unified-search-input').value=s.lemma;
            dd.classList.remove('open');
            unifiedSearch();
        });
        dd.appendChild(item);
    });
    const hint=document.createElement('div');
    hint.style.cssText='font-size:0.6rem;color:var(--ink-soft);padding:5px 14px;opacity:0.5;';
    hint.textContent=_tf('search.suggest.hint','クリックで選択');
    dd.appendChild(hint);
    dd.classList.add('open');
}
/* [T7] 空欄フォーカス時: 履歴を suggest-dropdown に表示する */
function _renderHistoryInDropdown(){
    const dd=document.getElementById('suggest-dropdown');
    if(!dd)return;
    dd.innerHTML='';
    if(_history.length===0){dd.classList.remove('open');return;}
    _history.slice(0,6).forEach(({query,layers})=>{
        const item=document.createElement('div');
        item.className='suggest-item app-menu-item suggest-history';
        const layerLabels=['lemma','phrase','prox','morph']
            .filter(l=>layers[l])
            .map(_badgeHist).join(' · ');
        item.innerHTML=`<span class="s-h-query">${_escH(query)}</span>`+
            (layerLabels?`<span class="s-h-layers">${_escH(layerLabels)}</span>`:'');
        item.addEventListener('mousedown',e=>{
            e.preventDefault();
            const inp=document.getElementById('unified-search-input');
            inp.value=query;
            /* レイヤー状態を履歴から復元 */
            const h=_history.find(h=>h.query===query);
            if(h)Object.keys(_layers).forEach(k=>{_layers[k]=!!h.layers[k];_syncLayerUI(k);});
            dd.classList.remove('open');
            unifiedSearch();
        });
        dd.appendChild(item);
    });
    dd.classList.add('open');
}
function _initSuggest(){
    const inp=document.getElementById('unified-search-input');
    inp.addEventListener('input',(e)=>{
        _updateSearchControls();
        if(e.isComposing)return;  /* IME 確定前はスキップ */
        const val=inp.value.trim();
        if(!val){_renderHistoryInDropdown();return;}
        const qtype=detectQueryType(val);
        if(qtype!=='japanese'||(!_enMode()&&_isLatinWord(val))){document.getElementById('suggest-dropdown').classList.remove('open');return;} /* 英語サジェストは EN UI のみ（#31: 英字クエリの検索自体は全 UI 言語で可） */
        _showSuggest(_getSuggestions(val));
    });
    inp.addEventListener('focus',()=>{
        const val=inp.value.trim();
        if(!val){_renderHistoryInDropdown();}
        else if(detectQueryType(val)==='japanese'&&(_enMode()||!_isLatinWord(val))){_showSuggest(_getSuggestions(val));}
    });
    inp.addEventListener('blur',()=>{
        setTimeout(()=>document.getElementById('suggest-dropdown').classList.remove('open'),150);
        setTimeout(()=>{const s=document.getElementById('history-recent-section');if(s)s.style.display='none';},150);
    });
    inp.addEventListener('keydown',e=>{
        if(e.key==='Escape'){document.getElementById('suggest-dropdown').classList.remove('open');return;}
        if(e.key==='Enter'){document.getElementById('suggest-dropdown').classList.remove('open');unifiedSearch();}
    });
}

/* ============================================================
   Index progress watcher（original — updated IDs）
   ============================================================ */
function _watchIndexProgress(){
    const dot=document.getElementById('idx-dot');
    const label=document.getElementById('idx-label');
    const status=document.getElementById('idx-pill');
    if(!dot||!label)return;
    const timer=setInterval(()=>{
        if(IDX.l3Ready){
            dot.textContent='✓';
            label.textContent=_tf('search.status.ready','準備完了');
            /* lemmaIndex / morphIndex は IDX.ready 後に _buildAndExpose* で構築済みのはず。
               冪等化済みの関数を呼ぶことで、万一まだ未構築の場合は補完し、
               構築済みの場合は即スキップする（二重構築を防ぐ）。 */
            _buildAndExposeLemmaIndex();
            _buildAndExposeMorphIndex();
            /* 1秒だけ「準備完了」を見せてからフェードアウト → DOM 非表示 */
            setTimeout(()=>{
                if(status) status.classList.add('done');
                setTimeout(()=>{ if(status) status.style.display='none'; },1300);
            },1000);
            clearInterval(timer);
        }else if(IDX.lxxFailed){   /* #95：準備中のまま固着させない */
            dot.textContent='✓';
            label.innerHTML=_escH(_tf('search.status.ntReady','NT検索できます'))+'<br><span style="opacity:0.75">'+_escH(_tf('search.status.lxxFailedShort','LXX を読み込めませんでした'))+'</span>';
            clearInterval(timer);
        }else if(IDX.ready){
            dot.textContent='✓';
            label.innerHTML=_escH(_tf('search.status.ntReady','NT検索できます'))+'<br><span style="opacity:0.75">'+_escH(_tf('search.status.lxxPreparing','LXX・日本語を準備中…'))+'</span>';
        }else{
            dot.textContent='○';
            const total=FLAT_BOOKS.reduce((s,b)=>s+b.ch,0);
            const loaded=Object.keys(tokenCache).length;
            const pct=total?Math.min(Math.round((loaded/total)*100),99):0;
            label.textContent=pct?_tf('search.status.loadingPct','読み込み中… {pct}%',{pct:pct}):_tf('search.status.preparing','準備中…');
        }
    },800);
}

/* ============================================================
   検索ゲート:
   IDX.ready（NT索引化完了）になるまで unifiedSearch は実行されない。
   NT完了後に LXX をバックグラウンド構築するため、LXX 構築中に検索が
   実行された場合は NT 範囲のみ結果を返す（再現性は NT 完了時点で保証）。
   ============================================================ */
/* ============================================================
   UI state — Layer toggles
   ============================================================ */
/* ── Search Query State (SQS) ──
   layers: 探し方レイヤー（従来の _layers と同一オブジェクト）
   filters: 追加絞り込み条件（文法パターン等）の配列
   ─────────────────────────────────────────────────────────── */
const _sqState = {
    layers:  { lemma: true, phrase: false, prox: false, morph: false },
    filters: []   /* [{ type:'pattern', id, label, query:{termA,termB,scope} }] */
};
/* 既存コード（toggleLayer / _syncLayerUI 等）との互換エイリアス。
   同一オブジェクトを参照するため代入は双方向に反映される。 */
const _layers = _sqState.layers;

/* ── 検索ジャンルのタブ（形態｜関係｜統語）#82・#202（統語＝語が担う名前のある構文パターン。検索そのものは形態と同じ1語検索で、表示だけ統語タブの一覧に替える） ──
   形態：現行の1語検索と同一。関係：現行の2語結果（フレーズ＋近接）。1語なら共起が主役。
   形態で2語以上を入力したら関係へ自動で移る（入力時・検索時の両方）。URL は関係のときだけ ?tab=rel。 */
let _genreTab = 'morph';
/* #205：タブ段の横スクロール（Google 式）。バーなし・続きがある端だけフェード・選択中タブを段の中だけでスクロールして見える位置へ。ページの縦位置は動かさない。 */
function _tabsFadeUpdate(el){
    if(!el)return;
    const max=el.scrollWidth-el.clientWidth;
    el.classList.toggle('tabs-fade-l',max>1&&el.scrollLeft>1);
    el.classList.toggle('tabs-fade-r',max>1&&el.scrollLeft<max-1);
}
function _tabsRevealActive(el,smooth){
    if(!el)return;
    const a=el.querySelector('[aria-selected="true"]');
    if(a&&el.scrollWidth>el.clientWidth){
        const pad=36;
        const rel=a.getBoundingClientRect(),box=el.getBoundingClientRect();
        let d=0;
        if(rel.left<box.left+pad)d=rel.left-box.left-pad;
        else if(rel.right>box.right-pad)d=rel.right-box.right+pad;
        if(d){const to=Math.max(0,Math.min(el.scrollWidth-el.clientWidth,el.scrollLeft+d));el.scrollTo({left:to,behavior:smooth?'smooth':'auto'});}
    }
    _tabsFadeUpdate(el);
}
function _tabsScrollInit(){
    ['genre-tabs','lemma-tabs'].forEach(id=>{
        const el=document.getElementById(id);
        if(!el||el._tabsInit)return;
        el._tabsInit=true;
        el.addEventListener('scroll',()=>_tabsFadeUpdate(el),{passive:true});
        if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>_tabsFadeUpdate(el)).observe(el);
    });
}
let _relSingleCooc = false;   /* 直近の検索が「関係×1語」で、共起語を主役に出したか */
function _renderGenreTabs(){
    document.querySelectorAll('.genre-tab').forEach(b=>{
        const on=(b.dataset.tab==='rev')?_revActive:(!_revActive&&b.dataset.tab===_genreTab);   /* 逆引きタブ（#265）が開いている間は他のタブを非選択に */
        b.classList.toggle('active',on);
        b.setAttribute('aria-selected',on?'true':'false');
        b.tabIndex=on?0:-1;
    });
    document.body.classList.toggle('genre-rel',_genreTab==='rel');
    /* プレースホルダ：関係は「πίστις ἐλπίς …」（JA）／「faith hope …」（EN）／「fe esperanza …」（ES） */
    const inp=document.getElementById('unified-search-input');
    if(inp){
        if(inp.dataset.jaPlaceholder==null)inp.dataset.jaPlaceholder=inp.getAttribute('placeholder')||'';
        inp.setAttribute('placeholder',_genreTab==='rel'?_tf('search.input.placeholderRel','πίστις ἐλπίς …'):_tf('search.input.placeholder',inp.dataset.jaPlaceholder));
    }
    const px=document.getElementById('prox-sub');
    if(typeof _updateSearchControls==='function')_updateSearchControls();
    /* F3：タブ名も現在の言語で描き直す（言語切替の再描画フックからも呼ばれる） */
    const tm=document.getElementById('genre-tab-morph'),tr=document.getElementById('genre-tab-rel'),ts=document.getElementById('genre-tab-syn');
    if(tm)tm.textContent=_tf('search.genre.morph','形態');
    if(tr)tr.textContent=_tf('search.genre.rel','関係');
    if(ts)ts.textContent=_tf('search.genre.syn','統語');   /* #202 */
    { const tv=document.getElementById('genre-tab-rev');if(tv)tv.textContent=_tf('search.genre.rev','逆引き'); }   /* #265 */
    const gt=document.getElementById('genre-tabs');
    if(gt)gt.setAttribute('aria-label',_tf('search.genre.aria','検索の読み方'));
    _tabsScrollInit();_tabsRevealActive(document.getElementById('genre-tabs'),true);
    _renderLemmaTabs();   /* #201：lemma タブの段は形態ジャンルのときだけ。ラベル「すべて」も現在の言語で */
    _synTabLeaveSync();   /* #202：統語以外へ移ったら統語タブの面を畳む */
    _revRefreshTab();   /* #265：逆引きタブは形態ジャンルのときだけ */
}
function _onGenreTabClick(tab){
    tab=(tab==='rel'||tab==='syn')?tab:'morph';   /* #202：統語 */
    if(_revActive){ _revDeactivate(); _renderGenreTabs(); if(tab===_genreTab)return; }   /* 逆引きタブから戻る（#265） */
    if(tab===_genreTab)return;
    const inp=document.getElementById('unified-search-input');
    const nWords=inp?inp.value.trim().split(/\s+/).filter(Boolean).length:0;
    _genreTab=tab;
    if(tab!=='rel'&&nWords>1&&inp)inp.value=inp.value.trim().split(/\s+/)[0];   /* 関係→形態／統語は1語目だけを検索する */
    _renderGenreTabs();
    _updateSearchControls();
    if(nWords>0)unifiedSearch();          /* 同じ入力で再実行 */
}

/* ── lemma タブ（#201）──
   母語（gloss）検索で語グループ表示になる検索のとき、ジャンルタブの段の下に「すべて」＋件数上位 8 lemma のタブを出す（形態ジャンル・結果画面のみ）。
   ラベルは lemma（ギリシャ語）＋件数（母語グロスは使わない：同じグロスを持つ別 lemma と区別できないため）。
   - すべて：現行の語グループ表示そのもの（共起・出現分布を含む）。
   - 語のページ（IGSD final・lemma 一致）がある lemma：現行の語のページ（_igsdOpenPage）。
   - 語のページが無い lemma：「すべて」の中の当該グループだけを出す単独表示（共起・出現分布は出さない）。
   選択は URL の lemma_tab（「すべて」は付けない）。ジャンル切替・再検索をまたいで保持し、結果に同名 lemma が無ければ「すべて」に落とす。 */
const _LEMMA_TAB_MAX=8;
let _lemmaTab=null;        /* 選択中の lemma（null＝すべて） */
let _lemmaTabCtx=null;     /* 直近の語グループ表示：{genre, groups（タブ対象＝上位8）, all, query, word2, words}。語グループ表示でない検索では null */
let _lemmaTabSeq=0;        /* 非同期（IGSD 索引・語のページ）の取り違え防止 */
let _lemmaTabSoloDist=null;/* 単独表示中に隠した出現分布の元の display */
function _lemmaTabsVisible(){ return !!(_lemmaTabCtx&&_lemmaTabCtx.genre!=='rel'&&_genreTab!=='rel'); }   /* #202：形態・統語のとき（統語タブは lemma タブの選択に追随する） */
function _renderLemmaTabs(){
    const row=document.getElementById('lemma-tabs');
    if(!row)return;
    row.setAttribute('aria-label',_tf('search.lemmaTab.aria','語ごとの表示'));
    if(!_lemmaTabsVisible()){row.hidden=true;row.textContent='';return;}
    _tabsScrollInit();
    const hadFocus=row.contains(document.activeElement);
    const keepLeft=row.scrollLeft;
    row.textContent='';
    const mk=(lemma,count)=>{
        const b=document.createElement('button');
        b.type='button';b.className='lemma-tab';b.setAttribute('role','tab');
        const on=lemma===_lemmaTab;
        b.classList.toggle('active',on);
        b.setAttribute('aria-selected',on?'true':'false');
        b.tabIndex=on?0:-1;
        if(lemma==null){
            b.textContent=_tf('search.lemmaTab.all','すべて');
        }else{
            b.dataset.lemma=lemma;
            const lm=document.createElement('span');lm.className='lemma-tab-lemma';lm.lang='grc';lm.textContent=lemma;
            const ct=document.createElement('span');ct.className='lemma-tab-count';ct.textContent=Number(count).toLocaleString();
            b.appendChild(lm);b.appendChild(ct);
            b.setAttribute('aria-label',lemma+' '+_tp('search.count.hits','{n}件',count,{n:Number(count).toLocaleString()}));
        }
        b.addEventListener('click',()=>_onLemmaTabClick(lemma));
        row.appendChild(b);
        return b;
    };
    mk(null,0);
    _lemmaTabCtx.groups.forEach(g=>mk(g.lemma,g.hits.length));
    row.hidden=false;
    row.scrollLeft=keepLeft;   /* 再構築で位置が 0 に戻らないように */
    if(hadFocus){const a=row.querySelector('.lemma-tab.active');if(a)a.focus({preventScroll:true});}
    _tabsRevealActive(row,true);
    requestAnimationFrame(()=>_tabsRevealActive(row,true));   /* 直接 URL で開いた直後はレイアウト確定後にもう一度 */
}
function _onLemmaTabClick(lemma){
    lemma=lemma==null?null:lemma;
    if(lemma===_lemmaTab)return;
    _lemmaTab=lemma;
    _renderLemmaTabs();
    if(_genreTab==='syn')_synTabRender();   /* #202：統語は語のページ・単独表示を使わず、一覧を選択 lemma に替える */
    else _applyLemmaTab();
    syncURL();
}
/* 語のページ（IGSD）の有無：旧バッジ（_igsdDecorateBar）と同じ条件（strong の final エントリかつ lemma 一致） */
async function _lemmaTabIgsdEntry(group){
    if(!group||!group.strong)return null;
    const idx=await _igsdLoadIndex();
    if(!idx)return null;
    return _igsdEntryFor(idx,group.strong,group.lemma);
}
function _lemmaTabExitSolo(){
    const c=document.getElementById('lemma-groups');
    if(c&&c._lgUnsolo)c._lgUnsolo();
    if(_lemmaTabSoloDist!==null){
        const d=document.getElementById('dist-panel');
        if(d)d.style.display=_lemmaTabSoloDist;
        _lemmaTabSoloDist=null;
    }
}
function _lemmaTabEnterSolo(gi){
    const c=document.getElementById('lemma-groups');
    if(!c||!c._lgSolo)return;
    c._lgSolo(gi);
    const d=document.getElementById('dist-panel');
    if(d&&_lemmaTabSoloDist===null){_lemmaTabSoloDist=d.style.display;d.style.display='none';}
}
/* 選択中のタブを表示に反映する。前の表示（単独表示・語のページ）を戻してから開く */
async function _applyLemmaTab(){
    const seq=++_lemmaTabSeq;
    _lemmaTabExitSolo();
    if(_igsdCurrentClose)_igsdCurrentClose();
    const ctx=_lemmaTabCtx;
    if(!_lemmaTab||!_lemmaTabsVisible()||_genreTab!=='morph')return;   /* #202：語のページ・単独表示は形態タブだけ */
    const gi=ctx.groups.findIndex(g=>g.lemma===_lemmaTab);
    if(gi<0)return;
    const group=ctx.groups[gi];
    const entry=await _lemmaTabIgsdEntry(group);
    if(seq!==_lemmaTabSeq||ctx!==_lemmaTabCtx)return;
    if(entry){
        await _igsdOpenPage(entry,group,ctx.all,ctx.query,ctx.word2,ctx.words);
        if(seq!==_lemmaTabSeq||ctx!==_lemmaTabCtx)return;
        const pg=document.getElementById('igsd-page');
        if(pg&&pg.style.display==='block')return;
        /* 語のページの取得に失敗した（_igsdOpenPage が静かに閉じた）ときは単独表示にする */
    }
    _lemmaTabEnterSolo(gi);
}
/* 新しい結果の描画前：前の単独表示を戻し、タブの段をいったん隠す */
function _lemmaTabReset(){
    ++_lemmaTabSeq;
    _lemmaTabExitSolo();
    _lemmaTabCtx=null;
    _renderLemmaTabs();
}
/* 語グループ表示の描画後：タブの段を出し、選択中（URL 由来を含む）の lemma を初期表示にする */
function _lemmaTabAfterRender(){
    if(!_lemmaTabCtx){_renderLemmaTabs();return;}
    if(_lemmaTabsVisible()&&_lemmaTab&&!_lemmaTabCtx.groups.some(g=>g.lemma===_lemmaTab))_lemmaTab=null;   /* 同名 lemma が無ければ「すべて」 */
    _renderLemmaTabs();
    if(_lemmaTabsVisible()&&_lemmaTab&&_genreTab==='morph')_applyLemmaTab();
}
/* 語のページの「← 検索結果に戻る」は「すべて」へ戻る操作として扱う（バブル段＝語のページが閉じた後に同期） */
document.addEventListener('click',ev=>{
    const b=ev.target&&ev.target.closest?ev.target.closest('.igsd-back'):null;
    if(!b||!_lemmaTab||!_lemmaTabsVisible())return;
    ++_lemmaTabSeq;
    _lemmaTabExitSolo();
    _lemmaTab=null;
    _renderLemmaTabs();
    syncURL();
});

/* ── 逆引きタブ（#265）──
   意味（UI 言語の語）から「語（レンマ）の候補」を返し、NGSD の語義の切り分けを併記する。グロス検索（訳語→用例）とは別物。
   - 材料は assets/data/igsd/reverse-<UI言語>.json（#264）と、既存の index.json／lemmas の NGSD 自前のラベル・定義だけ。
   - 照合順：①aliases ②見出しの完全一致（＋stemAliases の合流）③wordAliases（EN・ES・SV の語単位キー）④前方一致（①〜③で0件のときだけ）。定義文の部分一致検索はしない。
   - 入力が UI 言語の索引に当たらない／ギリシャ文字／Strong 番号のときはタブを出さない（従来の検索は一切変えない）。
   - 検索のジャンル（_genreTab）には加わらない。形態ジャンルのときだけ出て、開いている間は検索結果を隠してこの面を出す。 */
let _revActive=false;
let _revSeq=0;
let _revCands=null;     /* 直近の入力の候補（ポスティングの配列）。タブを出す条件 */
let _revSaved=null;
const _revDataCache=new Map();
function _revLang(){const l=window.I18N&&I18N.lang;return(l==='ja'||l==='en'||l==='es'||l==='sv')?l:null;}
function _revLoad(lang){
    if(!_revDataCache.has(lang)){
        _revDataCache.set(lang,(async()=>{
            try{
                const res=await fetch(_IGSD_BASE+'reverse-'+lang+'.json');
                if(!res.ok)return null;
                const d=await res.json();
                return d&&d.headwords?d:null;
            }catch(_){return null;}
        })());
    }
    return _revDataCache.get(lang);
}
function _revMatch(query,data,lang){
    const q=String(query||'').normalize('NFC').trim().replace(/\s+/g,' ');
    if(!q||/["“”]/.test(q)||/[Ͱ-Ͽἀ-῿]/.test(q)||/^[GgHh]?\d+$/.test(q))return [];
    const ci=lang!=='ja';
    const key=s=>ci?s.toLowerCase():s;
    if(!data._rev){
        const hw=new Map(),al=new Map(),st=new Map();
        for(const h of Object.keys(data.headwords))hw.set(key(h),h);
        for(const a of Object.keys(data.aliases||{}))al.set(key(a),data.aliases[a]);
        for(const v of Object.keys(data.stemAliases||{}))st.set(key(v),data.stemAliases[v]);
        data._rev={hw,al,st};
    }
    const {hw,al,st}=data._rev;
    let k=key(q);
    if(al.has(k)){const t=key(al.get(k));if(hw.has(t))k=t;}
    const heads=new Set();
    if(hw.has(k))heads.add(hw.get(k));
    if(st.has(k))for(const h of st.get(k))if(data.headwords[h])heads.add(h);
    /* #267：語単位キー（EN・ES・SV）。複数語見出しの構成語から見出しへ引く。ファイルに無い言語（JA）では段ごと飛ばす */
    if(data.wordAliases&&Object.prototype.hasOwnProperty.call(data.wordAliases,k)){const wa=data.wordAliases[k];if(Array.isArray(wa))for(const h of wa)if(data.headwords[h])heads.add(h);}
    if(heads.size===0&&k.length>=(ci?2:1)){
        for(const [kk,h] of hw)if(kk.startsWith(k)){heads.add(h);if(heads.size>=20)break;}
    }
    const seen=new Map();
    for(const h of heads)for(const p of data.headwords[h]){
        const id=p.strong+':'+p.sense;
        const cur=seen.get(id);
        if(!cur)seen.set(id,{strong:p.strong,sense:String(p.sense),count:p.count,quals:p.qualifier?[p.qualifier]:[]});
        else if(p.qualifier&&cur.quals.indexOf(p.qualifier)<0)cur.quals.push(p.qualifier);
    }
    return [...seen.values()];
}
async function _revSync(query){
    const seq=++_revSeq;
    if(_revActive){_revDeactivate();_renderGenreTabs();}
    _revCands=null;
    _revRefreshTab();
    const lang=_revLang();
    if(!lang||!query)return;
    const data=await _revLoad(lang);
    if(seq!==_revSeq||!data)return;
    let c=[];
    try{c=_revMatch(query,data,lang);}catch(_){c=[];}
    _revCands=c.length?c:null;
    _revRefreshTab();
}
function _revRefreshTab(){
    const b=document.getElementById('genre-tab-rev');
    if(!b)return;
    const show=!!(_revCands&&_revCands.length&&_genreTab==='morph');
    b.hidden=!show;
    if(!show&&_revActive){_revDeactivate();_renderGenreTabs();}
}
function _revHideIds(){return ['result-header','result-body','state-empty','lemma-tabs'];}
function _revDeactivate(){
    if(!_revActive)return;
    _revActive=false;
    const p=document.getElementById('rev-panel');
    if(p){p.hidden=true;p.textContent='';}
    if(_revSaved){
        for(const id of _revHideIds()){const el=document.getElementById(id);if(el&&id in _revSaved)el.style.display=_revSaved[id];}
        _revSaved=null;
    }
}
function _onRevTabClick(){
    if(_revActive||!_revCands)return;
    _revActive=true;
    _revSaved={};
    for(const id of _revHideIds()){const el=document.getElementById(id);if(el){_revSaved[id]=el.style.display;el.style.display='none';}}
    _renderGenreTabs();
    _revRender(++_revSeq);
}
async function _revRender(seq){
    const panel=document.getElementById('rev-panel');
    if(!panel)return;
    const cands=_revCands;
    panel.hidden=false;
    panel.innerHTML='<div class="igsd-empty">'+_escH(_tf('search.status.loading','読み込み中…'))+'</div>';
    const idx=await _igsdLoadIndex();
    if(!idx){if(_revActive&&seq===_revSeq){_revDeactivate();_renderGenreTabs();}return;}
    const strongs=[...new Set(cands.map(c=>c.strong))];
    const lemmas=new Map((await Promise.all(strongs.map(async s=>[s,await _igsdLoadLemma(s)]))));
    if(!_revActive||seq!==_revSeq)return;
    const byStrong=new Map();
    for(const c of cands){
        const e=idx.get(c.strong);
        if(!e)continue;
        const s=e.senses.find(x=>String(x.id)===c.sense);
        if(!s)continue;
        const ld=lemmas.get(c.strong);
        const ds=ld&&Array.isArray(ld.senses)?ld.senses.find(x=>String(x.id)===c.sense):null;
        const label=(_svMode()&&s.label_sv)||(_enMode()&&s.label_en)||(_esMode()&&s.label_es)||s.label||'';
        const def=ds?((_svMode()&&ds.def_sv)||(_enMode()&&ds.def_en)||(_esMode()&&ds.def_es)||ds.def||''):'';
        let g=byStrong.get(c.strong);
        if(!g){g={entry:e,total:0,senses:[]};byStrong.set(c.strong,g);}
        g.senses.push({id:c.sense,label,def,quals:c.quals,count:Number(s.count)});
        g.total+=Number(s.count);
    }
    const groups=[...byStrong.values()].sort((a,b)=>b.total-a.total);
    groups.forEach(g=>g.senses.sort((a,b)=>b.count-a.count));
    panel.innerHTML='';
    const head=document.createElement('div');head.className='rev-head';
    head.innerHTML='<span class="rev-title">'+_escH(_tf('search.genre.rev','逆引き'))+' · '+_escH(_tf('search.rev.desc','意味から引く'))+'</span>';
    panel.appendChild(head);
    const scope=document.createElement('div');scope.className='rev-scope';
    scope.textContent=_tf('search.rev.scope','NTSDBで整理済みの482語が対象');
    panel.appendChild(scope);
    for(const g of groups){
        const wrap=document.createElement('div');wrap.className='rev-lemma';
        const h=document.createElement('div');h.className='rev-lemma-h';
        const lb=document.createElement('button');lb.type='button';lb.className='rev-lemma-btn';lb.lang='grc';lb.textContent=g.entry.lemma;
        lb.addEventListener('click',()=>_revOpen(g.entry.strong,g.senses[0].id));
        const meta=document.createElement('span');meta.className='igsd-meta';meta.textContent=g.entry.strong;
        h.appendChild(lb);h.appendChild(meta);wrap.appendChild(h);
        for(const s of g.senses){
            const sec=document.createElement('div');sec.className='rev-sense';
            sec.innerHTML=`<div class="rev-sense-h">${_escH(s.label)}${s.quals.length?`<span class="rev-sense-q">${_escH(s.quals.join('；'))}</span>`:''}<span class="igsd-sense-count">${_tp('search.count.hits','{n}件',s.count,{n:s.count.toLocaleString(undefined,{maximumFractionDigits:2})})}</span></div>`
                +(s.def?`<div class="rev-sense-def">${_escH(s.def)}</div>`:'');
            const ob=document.createElement('button');ob.type='button';ob.className='rev-sense-open';
            ob.textContent=_tf('search.dict.openWord','語のページを見る ›');
            ob.addEventListener('click',()=>_revOpen(g.entry.strong,s.id));
            sec.appendChild(ob);
            wrap.appendChild(sec);
        }
        panel.appendChild(wrap);
    }
}
/* 候補から既存の語のページ（該当語義）へ。語のページ側は変えず、直前の検索結果の一覧だけ隠す */
async function _revOpen(strong,senseId){
    const idx=await _igsdLoadIndex();
    const e=idx&&idx.get(strong);
    if(!e)return;
    const idxs=_igsdLemmaHits(idx,e);
    const group={lemma:e.lemma,strong:e.strong,hits:idxs.map(gi=>({anchorIdx:gi}))};
    _revDeactivate();_renderGenreTabs();
    const rb=document.getElementById('result-body');
    if(rb&&rb.style.display==='none'){rb.style.display='';const se=document.getElementById('state-empty');if(se)se.style.display='none';}
    if(_igsdCurrentClose)_igsdCurrentClose();
    const q=_lastQuery||'';
    await _igsdOpenPage(e,group,[group],q,null,q.trim().split(/\s+/),false,['hits-count','hits-list']);
    const n=e.senses.findIndex(s=>String(s.id)===String(senseId));
    if(n<0)return;
    for(let i=0;i<10;i++){
        const el=document.querySelectorAll('#igsd-page .igsd-sense')[n];
        if(el){el.scrollIntoView({block:'start'});return;}
        await new Promise(r=>setTimeout(r,100));
    }
}

function toggleLayer(name){
    if (name === 'prox' || name === 'morph') return;
    _layers[name]=!_layers[name];
    _syncLayerUI(name);
}
function activateLayer(name){
    if (name === 'prox') _layers.prox = true;
    else if (name === 'morph') _layers.morph = true;
    else _layers[name]=true;
    _syncLayerUI(name);
    document.getElementById('unified-search-input').focus();
}
function _exampleSearch(term) {
    const input = document.getElementById('unified-search-input');
    if (input) { input.value = term; input.dispatchEvent(new Event('input')); }
    unifiedSearch();
    /* チップ・履歴からの検索ではサジェストを閉じる（input イベントで開いたまま残るのを防ぐ） */
    const sd = document.getElementById('suggest-dropdown');
    if (sd) sd.classList.remove('open');
}
function _syncLayerUI(name){
    const active=_layers[name];
    const row=document.getElementById(`layer-${name}`);
    const chk=document.getElementById(`chk-${name}`);
    if(row){
        row.classList.toggle(`active-${name}`,active);
        row.setAttribute('aria-checked', active ? 'true' : 'false');
    }
    if(chk) renderIcon(chk, active ? 'check' : null);
    if(name==='prox'){
        const sub=document.getElementById('prox-sub');
        if(sub) sub.classList.toggle('visible',active);
    }
    if(name==='morph'){
        const sub=document.getElementById('morph-sub');
        if(sub) sub.classList.toggle('visible',active);
    }
    if(name==='phrase'){
        const sub=document.getElementById('phrase-sub');
        if(sub) sub.classList.toggle('visible',active);
    }
}

function _updateSearchControls(){
    const input=document.getElementById('unified-search-input');
    const words=input ? input.value.trim().split(/\s+/).filter(Boolean) : [];
    const hasQuery=words.length > 0;
    const hasMultipleWords=words.length > 1;
    const filters=document.getElementById('search-filters');
    if(filters){
        filters.classList.toggle('has-query',hasQuery);
        filters.classList.toggle('single-word',hasQuery && !hasMultipleWords);
        filters.classList.toggle('multi-word',hasMultipleWords);
    }
    if(hasMultipleWords&&_genreTab!=='rel'){ _genreTab='rel'; _renderGenreTabs(); }   /* 形態・統語で2語以上→関係へ自動で移る（#82・#202） */
    if(filters)filters.classList.toggle('rel-open',_genreTab==='rel');
    _layers.lemma=true; _layers.morph=true; _layers.prox=hasMultipleWords;
    const prox=document.getElementById('prox-sub');
    if(prox){
        const showDist=(_genreTab==='rel');   /* 距離の行は関係タブのときだけ。空入力のロビーでも出す（#82） */
        prox.classList.toggle('visible',showDist);
        prox.setAttribute('aria-hidden',showDist?'false':'true');
    }
    if(!hasQuery && window.matchMedia('(max-width: 700px)').matches) _closeMorphFilters();
    _syncMorphFilterBtns();
}

/* ── SQS: フィルタバー描画 ── */
function _renderFilterBar() {
    const bar = document.getElementById('sqs-filter-bar');
    if (!bar) return;
    if (_sqState.filters.length === 0) { bar.style.display = 'none'; bar.innerHTML = ''; return; }
    bar.innerHTML = _sqState.filters.map(f =>
        `<span class="sqs-pill">${_escH(f.pattern || f.label)}<button class="sqs-pill-x" data-filter-id="${_escH(f.id)}" aria-label="${_escH(_tf('search.filter.removeAria','条件を外す'))}" title="${_escH(_tf('search.filter.removeTitle','この条件を外す'))}">×</button></span>`
    ).join('');
    if (!bar._sqsListenerAdded) {
        bar.addEventListener('click', e => {
            const btn = e.target.closest('.sqs-pill-x[data-filter-id]');
            if (btn) _sqsRemoveFilter(btn.dataset.filterId);
        });
        bar._sqsListenerAdded = true;
    }
    bar.style.display = 'flex';
}

/* ── SQS: フィルタ追加（重複スキップ → unifiedSearch 再実行） ── */
function _sqsAddFilter(filter) {
    if (_sqState.filters.some(f => f.id === filter.id)) {
        if (_lastQuery) unifiedSearch();
        return;
    }
    _sqState.filters.push(filter);
    _renderFilterBar();
    if (_lastQuery) unifiedSearch();
}

/* ── SQS: フィルタ除去 ── */
function _sqsRemoveFilter(id) {
    _sqState.filters = _sqState.filters.filter(f => f.id !== id);
    _renderFilterBar();
    if (_lastQuery) unifiedSearch();
}

/* ── SQS: 全フィルタクリア ── */
function _sqsClearFilters() {
    _sqState.filters = [];
    _renderFilterBar();
}

/* ============================================================
   Proximity slider / presets — UI controls
   ============================================================ */
function onProxSlider(val){
    currentDist=parseInt(val);
    document.getElementById('prox-val-label').textContent=_tp('search.prox.words','±{n}語',currentDist);
    const pct=((currentDist-1)/14)*100;
    document.getElementById('prox-slider').style.setProperty('--pct',pct+'%');
    document.querySelectorAll('.prox-preset').forEach(b=>b.classList.toggle('active',parseInt(b.dataset.d)===currentDist));
}
function setProxPreset(v){
    currentDist=v;
    document.getElementById('prox-slider').value=v;
    onProxSlider(v);
}
/* 距離の確定操作（スライダーを離した時・プリセットのクリック）で、表示中の近接検索を現在の入力のまま再実行する（#69）。
   近接結果の表示中だけ。単語検索など近接でない結果では値の更新のみ（再実行しない）。URL の dist・凡例・サマリは通常の再実行経路で追随する。
   setProxPreset は URL 初期化からも呼ばれるため、再実行はここ（確定操作の入口）にだけ置く。 */
function _proxRerun(_tries){
    const rh=document.getElementById('result-header');
    const input=document.getElementById('unified-search-input');
    if(!rh||!rh.classList.contains('visible')||!_activeLayerSet.prox)return;
    if(!input||input.value.trim().split(/\s+/).filter(Boolean).length<2)return;
    if(isSearching){ /* 検索中なら終わるのを少し待って1回だけ再実行 */
        if((_tries||0)<20)setTimeout(()=>_proxRerun((_tries||0)+1),300);
        return;
    }
    unifiedSearch();
}

/* ============================================================
   Unified Search History（localStorage 永続化）
   ============================================================ */
const _HISTORY_KEY = 'gnt-search-history';
const _HISTORY_MAX = 10;
const _history = [];

/* localStorage への書き込み（失敗は静寂 — 検索本体に影響させない） */
function _saveHistory() {
    try {
        localStorage.setItem(_HISTORY_KEY,
            JSON.stringify(_history.map(({query,layers,ts}) => ({query,layers,ts}))));
    } catch(_) {}
}

/* localStorage から読み込み → _history を復元 */
function _loadHistory() {
    try {
        const raw = localStorage.getItem(_HISTORY_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw);
        if (!Array.isArray(saved)) return;
        for (const item of saved.slice(0, _HISTORY_MAX)) {
            if (item && item.query) {
                _history.push({
                    key:    item.query,
                    query:  item.query,
                    layers: item.layers || {lemma:true,phrase:false,prox:false,morph:false},
                    ts:     item.ts || 0,
                });
            }
        }
    } catch(_) {}
    _renderHistory();
}

function _addHistory(query,layers){
    if(!query) return;
    // query ベースで重複排除（レイヤーが違っても同語を移動）
    const idx = _history.findIndex(h => h.query === query);
    if(idx >= 0) _history.splice(idx, 1);
    _history.unshift({key:query, query, layers:{...layers}, ts:Date.now()});
    if(_history.length > _HISTORY_MAX) _history.pop();
    _saveHistory();
    _renderHistory();
}

const _badgeHist = l => _tf('search.badge.'+l, {lemma:'語根', phrase:'フレーズ', prox:'近接', morph:'品詞'}[l]||l);

function _renderHistory(){
    const block = document.getElementById('history-block');
    const list  = document.getElementById('history-list');
    if(_history.length === 0){ block.style.display='none'; return; }
    block.style.display = '';
    list.innerHTML = '';
    _history.slice(0, 6).forEach(({query,layers}) => {
        const item = document.createElement('div');
        item.className = 'history-item';
        const badges = ['lemma','phrase','prox','morph']
            .filter(l => layers[l])
            .map(l => `<span class="h-badge ${l}">${_badgeHist(l)}</span>`).join('');
        item.innerHTML = `
            <div class="history-badges">${badges}</div>
            <span class="h-query">${_escH(query)}</span>`;
        item.addEventListener('click', () => {
            document.getElementById('unified-search-input').value = query;
            Object.keys(_layers).forEach(k => { _layers[k] = !!layers[k]; _syncLayerUI(k); });
            unifiedSearch();
        });
        list.appendChild(item);
    });
    /* [T6] 履歴表示中は Discovery Lobby を非表示にする */
    const lobby = document.getElementById('discovery-lobby');
    if (lobby) lobby.hidden = true;
}

/* 空き状態の「最近の検索」チップ（最大5件） */
function _renderEmptyStateHistory() {
    const sec  = document.getElementById('history-recent-section');
    const wrap = document.getElementById('history-recent-chips');
    if(!sec || !wrap) return;
    if(_history.length === 0){ sec.style.display = 'none'; return; }
    wrap.innerHTML = '';
    _history.slice(0, 5).forEach(({query}) => {
        const chip = document.createElement('span');
        chip.className = 'ex-chip';
        chip.textContent = query;
        chip.addEventListener('click', () => _exampleSearch(query));
        wrap.appendChild(chip);
    });
    sec.style.display = '';
}

/* ============================================================
   ★ UNIFIED SEARCH ENGINE ★
   Parallel execution → globalIdx-based merge → unified render
   ============================================================ */

/* Global result store (keyed by globalIdx) */
let _allMergedResults = new Map();   // globalIdx → {tok, hitTypes: Set, hit?: {}}
let _proxCoocMap      = new Map();
let _lastQuery        = '';
let _formModeForm     = null;   /* 形モード（#77）の形。通常検索は null */
let _activeLayerSet   = {};

/* ── #215 共起チップからの「一緒に／除外」 ──
   一緒に：対象レンマ＋チップの語で既存の近接検索を即時実行する（URL は既存の近接の形）。
   除外：対象レンマのヒット節のうち、チップの語（表面形の完全一致。共起の集計キーと同じ）を含む節を除く。単位は節。
   除外は複数の語に重ねられ、近接検索の結果・形態フィルタとは独立に（後段で）効く。URL は ?excl=レンマ:語,… */
let _coocExcl     = [];      /* [{lemma, word}] */
let _coocWithBase = null;    /* {query: 一緒に を押す前の検索語, with: 実行した近接クエリ}。解除で query に戻す */
let _coocKeepOnce = false;
let _coocFocusLemma = null;  /* 共起の対象として開いておくレンマ（除外の操作・URL 復元で決まる） */   /* チップ操作・URL 復元による再検索では、クエリが変わっても除外を保つ */
const _coocWordVerses = new Map();   /* 語 → その語を含む節キーの Set（索引の拡大で無効化） */
let _coocWordVersesN = 0;
function _coocVerseKey(t){ return (t.corpusId||'')+'|'+_verseKeyOf(t); }
function _coocVersesWith(word){
    if(_coocWordVersesN!==ALL_TOKENS.length){_coocWordVerses.clear();_coocWordVersesN=ALL_TOKENS.length;}
    let s=_coocWordVerses.get(word);
    if(!s){
        s=new Set();
        for(const t of ALL_TOKENS){ if(t&&t.text===word)s.add(_coocVerseKey(t)); }
        _coocWordVerses.set(word,s);
    }
    return s;
}
function _coocHasExcl(lemma,word){ return _coocExcl.some(e=>e.lemma===lemma&&e.word===word); }
/* 除外の適用：対象レンマのトークンがある節で、除外語を含む節を落とす。落とすのはその節の
   対象レンマのトークンと、レンマ検索以外の種別（フレーズ・近接）で入ったトークン。他のレンマのヒットは残す。 */
function _coocApplyExcl(merged){
    if(!_coocExcl.length||!merged.size)return;
    const byLemma=new Map();
    for(const e of _coocExcl){ if(!byLemma.has(e.lemma))byLemma.set(e.lemma,[]); byLemma.get(e.lemma).push(e.word); }
    const drop=new Map();   /* 節キー → 対象レンマの Set */
    for(const[,e]of merged){
        const t=e.tok;if(!t)continue;
        const lm=t.lemma||t.text;const ws=byLemma.get(lm);if(!ws)continue;
        const vk=_coocVerseKey(t);
        if(drop.has(vk)&&drop.get(vk).has(lm))continue;
        if(ws.some(w=>_coocVersesWith(w).has(vk))){ if(!drop.has(vk))drop.set(vk,new Set()); drop.get(vk).add(lm); }
    }
    if(!drop.size)return;
    for(const[gi,e]of [...merged.entries()]){
        const t=e.tok;if(!t)continue;
        const d=drop.get(_coocVerseKey(t));if(!d)continue;
        if(d.has(t.lemma||t.text)||!e.hitTypes.has('lemma'))merged.delete(gi);
    }
}
function _coocRun(q){
    const inp=document.getElementById('unified-search-input');
    if(inp&&q!=null)inp.value=q;
    _coocKeepOnce=true;
    unifiedSearch();
}
function _coocDoWith(lemma,word){
    const q=lemma+' '+word;
    if(q===_lastQuery)return;
    _coocWithBase=(_coocWithBase&&_coocWithBase.with===_lastQuery)?{..._coocWithBase,with:q}:{query:_lastQuery,genre:_genreTab,with:q};
    _coocRun(q);
}
function _coocDoExcl(lemma,word){
    if(_coocHasExcl(lemma,word))return;
    _coocExcl.push({lemma,word});
    _coocFocusLemma=lemma;
    _coocRun(_lastQuery);
}
function _coocReleaseWith(){
    const words=(_lastQuery||'').split(/\s+/).filter(Boolean);
    const base=(_coocWithBase&&_coocWithBase.with===_lastQuery)?_coocWithBase:{query:words[0],genre:'morph'};
    _coocWithBase=null;
    /* 近接に入る前の検索ジャンルに戻す（URL 復元などで不明なときは既定の形態） */
    const inp=document.getElementById('unified-search-input');if(inp)inp.value=base.query;   /* 先に1語へ戻す（2語のままだと関係へ戻されるため） */
    if(base.genre&&base.genre!==_genreTab){ _genreTab=base.genre; _renderGenreTabs(); }
    _coocRun(null);
}
function _coocReleaseExcl(lemma){
    _coocExcl=_coocExcl.filter(e=>e.lemma!==lemma);
    _coocFocusLemma=lemma;
    _coocRun(_lastQuery);
}
/* 状態の見出し：結果ヘッダーの下に「A ＋ B で検索中」「A から B を含む節を除外中」と解除ボタン */
function _renderCoocState(){
    const old=document.getElementById('cooc-state');if(old)old.remove();
    const rows=[];
    const words=(_lastQuery||'').split(/\s+/).filter(Boolean);
    if(_activeLayerSet.prox&&words.length===2&&_genreTab==='rel'){
        rows.push({text:_tf('search.cooc.withState','{lemma} ＋ {word} で検索中',{lemma:words[0],word:words[1]}),act:()=>_coocReleaseWith()});
    }
    const lemmas=[...new Set(_coocExcl.map(e=>e.lemma))];
    for(const lm of lemmas){
        const ws=_coocExcl.filter(e=>e.lemma===lm).map(e=>e.word).join(_tf('search.cooc.exclSep','・'));
        rows.push({text:_tf('search.cooc.exclState','{lemma} から {words} を含む節を除外中',{lemma:lm,words:ws}),act:()=>_coocReleaseExcl(lm)});
    }
    if(!rows.length)return;
    const box=document.createElement('div');box.id='cooc-state';box.className='cooc-state result-count-sub';
    for(const r of rows){
        const row=document.createElement('div');row.className='cooc-state-row';
        const sp=document.createElement('span');sp.textContent=r.text;row.appendChild(sp);
        const b=document.createElement('button');b.type='button';b.className='cooc-state-btn';
        b.textContent=_tf('search.cooc.release','解除');b.addEventListener('click',r.act);
        row.appendChild(b);box.appendChild(row);
    }
    const hdr=document.getElementById('result-header');if(hdr)hdr.appendChild(box);
}

async function unifiedSearch(opts){
    /* opts.awaitLxx: ディープリンク初期化用。LXX の読み込み・索引化の完了まで待ってから検索を確定させる（QA-03）。
       UI 操作による検索（引数なし／イベント）は従来どおり。 */
    const _awaitLxx=!!(opts&&opts.awaitLxx===true);
    // 単語数に応じて検索条件を自動表示・適用する。
    const query=document.getElementById('unified-search-input').value.trim();
    _updateSearchControls();
    /* 形モード（#77）：実効クエリ qEff は引用符を外した形。query（引用符つき）は表示・履歴・URL に使う */
    const _fm=(_genreTab==='morph')?_parseFormQuery(query):null;
    _clearFormChoices();_formResolveCur=null;
    const qEff=_fm?_fm.form:query.replace(/["“”]/g,'').trim();
    if(!query||!qEff){document.getElementById('unified-search-input').focus();return;}
    _revSync(query);   /* 逆引きタブ（#265）：UI 言語の逆引き索引に当たるときだけタブを出す。検索結果の処理は変えない */

    // Check at least one non-morph layer is active
    if(!_layers.lemma&&!_layers.prox&&query.split(/\s+/).filter(Boolean).length<2&&detectQueryType(query)!=='japanese'){
        _showEmpty(_tf('search.empty.layerTitle','レイヤーを選択してください'),_tf('search.empty.layerDesc','検索条件を選択してください'));
        return;
    }

    _activeLayerSet={..._layers};
    isSearching=true;
    // Close mobile panel when search fires
    if(window.innerWidth<=680) _closeMobilePanel();

    /* 検索実行ゲート:
       IDX.ready（NT索引化完了）になるまで検索を実行しない。
       NT完了後は LXX バックグラウンド構築中でも NT 範囲で検索できる。
       IDX.l3Ready（全書物+日本語索引完了）後は NT+LXX を全文検索できる。 */
    if(!IDX.ready){
        _showLoading(_tf('search.status.loadingNt','新約聖書の検索データを読み込み中です…'));
    } else {
        _showLoading();
    }
    await _ensureFullIndex();
    if(_awaitLxx&&!IDX.l3Ready){
        /* 暫定の NT のみ件数を完成形として見せない：読み込み中表示のまま LXX を待つ */
        _showLoading(_tf('search.status.loadingNtLxx','新約聖書と七十人訳の検索データを読み込み中です…'));
        await Promise.race([_lxxDonePromise,new Promise(r=>setTimeout(r,120000))]);
        if(IDX.lxxFailed)console.warn('[search-index] LXX build failed; showing available results');
        else if(!IDX.l3Ready)console.warn('[search-index] LXX wait timed out; showing available results');
    }
    if(!window.lemmaIndex){
        _buildAndExposeLemmaIndex();
        _buildAndExposeMorphIndex();
    }

    // Read morph filter value from checkbox state
    let morphFilter=_layers.morph?_getMorphFilterPattern():null;

    // Parse words for phrase / proximity
    const words=qEff.split(/\s+/).filter(Boolean);
    let word1=words[0];
    const word2=words[1]||null;
    if(words.length>1&&_genreTab!=='rel'){ _genreTab='rel'; _renderGenreTabs(); }   /* #82・#202 */
    _relSingleCooc=(_genreTab==='rel'&&words.length===1);
    if(_genreTab==='rel'||_genreTab==='syn')morphFilter=null;   /* 関係・統語の結果に形態フィルタは適用しない（保持はそのまま・実行時だけ無視）#82・#202 */

    /* Concept 展開（Phase 4-1）: 検索開始前に1回だけ判定する。
       登録語なら Term[]、未登録語なら null（＝以降は完全に従来どおり） */
    const _conceptEnOk = words.length===1;   /* 英語の別名は単語1語の検索でのみ発火（複数語は従来どおりフレーズ／近接） */
    const conceptTerms = _fm ? null : resolveConcept(word1,_conceptEnOk);   /* 形モードは概念展開しない（#77） */
    /* Concept Insight（Phase 4-3・表示のみ）: 発火時だけカード用の概念を保持 */
    const _conceptMatch = conceptTerms ? _matchConcept(word1,_conceptEnOk) : null;
    _activeInsightConcept = _conceptMatch ? _conceptMatch.concept : null;
    _conceptViaEn = !!(_conceptMatch && _conceptMatch.via!=='ja');

    /* 活用形→レンマ（#233）：1語・形モードでない・概念でない・Strong でないギリシャ語が、レンマではなく活用形のときだけ、入口で一度だけレンマへ解決する。
       単一レンマ→そのレンマで以降（各タブ）を動かし案内行を出す／複数→候補を選ばせて終了。レンマでもある語・形モードは従来どおり。 */
    if(words.length===1&&!_fm&&!conceptTerms&&detectQueryType(word1)!=='strong'){
        await _ensureFullIndex();
        const _fr=_resolveFormToLemma(word1);
        if(_fr&&_fr.cands.length>1){
            isSearching=false;
            _addHistory(query,_activeLayerSet);
            _lastQuery=query;
            _formModeForm=null;
            _showFormChoices(_fr);
            syncURL();
            return;
        }
        if(_fr){
            _formResolveCur={form:_fr.form,lemma:_fr.cands[0].lemma,n:_fr.cands[0].n};
            word1=words[0]=_fr.cands[0].lemma;
        }
    }

    // --- Merged result map: globalIdx → {tok, hitTypes, proxHit?} ---
    const merged=new Map();
    let proxCoocMap=new Map();

    // --- Execute layers in parallel ---
    performance.mark('search-start');
    const tasks=[];

    // 単語検索は従来どおり。日本語は検索レイヤー未選択でも通常検索できるようにする。
    const singleJapaneseQuery = words.length===1 && detectQueryType(word1)==='japanese';
    if((_layers.lemma&&words.length===1)||(singleJapaneseQuery&&!_layers.prox)){
        tasks.push((async()=>{
            const qtype=detectQueryType(word1);
            let idxs;
            if(_fm){
                await _ensureFullIndex();
                idxs=searchForm(_fm.form);   /* 形モード：正規化した表面形の完全一致のみ（#77） */
            }else if(_conceptViaEn){
                /* 英語の別名で概念が発火: 基底は概念の日本語 label を日本語経路で引く（UI 言語によらず日本語 UI の label 検索と同じ展開結果にする。#33） */
                await _ensureFullIndex();
                idxs=[..._searchJapaneseCore(ALL_TOKENS,_conceptMatch.concept.label)];
            }else if(qtype==='japanese'){
                await _ensureFullIndex();
                const s=(!_enMode()&&_isLatinWord(word1))?_enGlossSet(word1):searchJapanese(ALL_TOKENS,word1); // 英字単語は UI 言語によらず英語グロスで引く（#31）
                idxs=[...s];
            }else if(qtype==='strong'){
                await _ensureFullIndex();
                idxs=[...searchStrong(ALL_TOKENS,word1)]; // Strong 番号は strong 索引で引く（searchByLemma はレンマ専用で常に空だった）
            }else{
                idxs=searchByLemma(word1);
            }
            for(const gi of idxs){
                const tok=ALL_TOKENS[gi];if(!tok)continue;
                if(!merged.has(gi))merged.set(gi,{tok,hitTypes:new Set(),proxHit:null});
                merged.get(gi).hitTypes.add('lemma');
                if(_fm)merged.get(gi).hitTypes.add('form');
            }
            /* Concept 展開（Phase 4-1）: 概念に一致した場合のみ、Term 群を
               既存 resolveTerm で解決し従来結果へ和集合で追加する。
               （コピー実装禁止 — 解決は必ず resolveTerm を通す。
                 未登録語は conceptTerms=null でこのブロック自体が走らない） */
            if(conceptTerms){
                await _ensureFullIndex();
                for(const term of conceptTerms){
                    for(const gi of resolveTerm(ALL_TOKENS,term)){
                        const tok=ALL_TOKENS[gi];if(!tok)continue;
                        if(!merged.has(gi))merged.set(gi,{tok,hitTypes:new Set(),proxHit:null});
                        merged.get(gi).hitTypes.add('lemma');
                    }
                }
            }
        })());
    }

    // 複数語入力のみ連続フレーズ検索を自動実行。単語検索にフレーズ種別を誤付与しない。
    if(words.length>=2){
        tasks.push((async()=>{
            const isJp=detectQueryType(word1)==='japanese'&&(_enMode()||!_isLatinWord(word1)); // 英語フレーズ検索は EN UI のみ（現行どおり）
            const idxs=isJp?searchPhraseJapanese(words):searchPhrase(words);
            for(const gi of idxs){
                const tok=ALL_TOKENS[gi];if(!tok)continue;
                if(!merged.has(gi))merged.set(gi,{tok,hitTypes:new Set(),proxHit:null});
                merged.get(gi).hitTypes.add('phrase');
                // mark span tokens
                for(let k=0;k<words.length;k++){
                    const gk=gi+k;
                    if(gk!==gi){
                        if(!merged.has(gk)){const t2=ALL_TOKENS[gk];if(t2)merged.set(gk,{tok:t2,hitTypes:new Set(),proxHit:null});}
                        if(merged.has(gk))merged.get(gk).hitTypes.add('phrase');
                    }
                }
            }
        })());
    }

    if(_relSingleCooc){
        /* 関係×1語（#82）：その語の前後（±currentDist）に出る語を共起として主役に出す。ヒット自体は通常検索のまま（近接ヒットは混ぜない） */
        tasks.push((async()=>{
            try{
                const{coocMap}=await runProximitySearch({word1,word2:null,distance:currentDist,scope:currentScope,ref:''});
                proxCoocMap=coocMap;
            }catch(e){ console.warn('[genre-rel] cooc failed',e); }
        })());
    }
    if(_layers.prox){
        tasks.push((async()=>{
            const{coocMap,hits}=await runProximitySearch({
                word1,word2,distance:currentDist,scope:currentScope,ref:'',
            });
            proxCoocMap=coocMap;
            for(const h of hits){
                const gi=h.anchorIdx;
                const tok=ALL_TOKENS[gi];if(!tok)continue;
                if(!merged.has(gi))merged.set(gi,{tok,hitTypes:new Set(),proxHit:null});
                const entry=merged.get(gi);
                entry.hitTypes.add('prox');
                entry.proxHit=h;   // keep full hit for rendering
            }
        })());
    }

    await Promise.all(tasks);
    _logPerfMeasure('search', `layers=${Object.keys(_activeLayerSet).filter(k=>_activeLayerSet[k]).join(',')}, ${merged.size.toLocaleString()} hits`);

    // --- Morph post-filter ---
    if(morphFilter&&merged.size>0){
        const _beforeMorph=merged.size;
        /* [DIAG] フィルター適用前: 最初のヒットの morph を表示 */
        const _firstEntry = merged.values().next().value;
        const _firstMorph = _firstEntry?.tok?.morph ?? '(morph なし)';
        console.info('[morphFilter] 適用前: hits='+_beforeMorph+', 最初のヒット morph='+_firstMorph, {
            filterPattern: {
                pos:   morphFilter.pos   ? [...morphFilter.pos]   : null,
                tense: morphFilter.tense ? [...morphFilter.tense] : null,
                voice: morphFilter.voice ? [...morphFilter.voice] : null,
                mood:  morphFilter.mood  ? [...morphFilter.mood]  : null,
                num:   morphFilter.num   ? [...morphFilter.num]   : null,
                case:  morphFilter.case  ? [...morphFilter.case]  : null,
                gen:   morphFilter.gen   ? [...morphFilter.gen]   : null,
            }
        });
        /* [DIAG] 最初の1件を詳細トレース + V-AAI-* トークンを優先して探す */
        {
            // まず V-AAI-* に一致するトークンを探す（なければ先頭のトークン）
            let _traceEntry = _firstEntry;
            for (const [,e] of merged) {
                if (e.tok && /^V-[0-9]?AA/.test(e.tok.morph || '')) { _traceEntry = e; break; }
            }
            const _traceMorph = _traceEntry?.tok?.morph;
            if (_traceMorph) {
                const _tv = _morphMatchesPatternVerbose(_traceMorph, morphFilter);
                console.info(
                    '[morphFilter][詳細トレース] morphTag=' + _traceMorph + '\n' + _tv.log
                );
            }
        }
        /* [DIAG] 最初の除外トークンで不一致フィールドを特定 */
        let _firstReject = null;
        let _firstRejectCount = 0;
        for(const[gi,entry]of merged){
            const tok=entry.tok;
            const _match = tok && tok.morph && _morphMatchesPattern(tok.morph, morphFilter, tok.corpusId);
            if(!_match){
                _firstRejectCount++;
                if(!_firstReject && tok && tok.morph && tok.corpusId!=='LXX') {
                    _firstReject = _morphRejectReason(tok.morph, morphFilter);
                }
                merged.delete(gi);
            } else {
                entry.hitTypes.add('morph');
            }
        }
        if(_firstReject){
            console.warn('[morphFilter] 最初の不一致: フィールド='+_firstReject.field,
                '| トークン値='+_firstReject.tokenVal,
                '| フィルター値='+JSON.stringify(_firstReject.filterVals),
                '| morphTag='+_firstReject.morphTag);
        }
        if(merged.size===0&&_beforeMorph>0){
            console.warn('[morphFilter] 全件削除: before='+_beforeMorph+' after=0 (除外件数='+_firstRejectCount+')',
                {morphFilter, activePattern: JSON.stringify({
                    pos:  morphFilter.pos  ? [...morphFilter.pos]  : null,
                    tense:morphFilter.tense? [...morphFilter.tense]: null,
                    mood: morphFilter.mood ? [...morphFilter.mood] : null,
                    voice:morphFilter.voice? [...morphFilter.voice]: null,
                    case: morphFilter.case ? [...morphFilter.case] : null,
                    num:  morphFilter.num  ? [...morphFilter.num]  : null,
                    gen:  morphFilter.gen  ? [...morphFilter.gen]  : null,
                })});
        }
    }

    _allMergedResults=merged;
    _proxCoocMap=proxCoocMap;

    /* ── SQS: クエリが変わったらフィルタをクリア ── */
    if (query !== _lastQuery) _sqState.filters = [];

    /* ── SQS: パターンフィルタを verse-level AND で適用 ── */
    if (_sqState.filters.length > 0) {
        for (const f of _sqState.filters) {
            if (f.type !== 'pattern' || !f.query) continue;
            const fRes = await runTermProximitySearch(
                f.query.termA, f.query.termB, { scope: f.query.scope || 'verse' });
            const fKeys = new Set(fRes.hits.map(h => {
                const t = ALL_TOKENS[h.anchorIdx]; return t ? _verseKeyOf(t) : null;
            }).filter(Boolean));
            for (const [gi, e] of [...merged.entries()]) {
                if (!fKeys.has(_verseKeyOf(e.tok))) merged.delete(gi);
            }
        }
        _allMergedResults = merged;
    }
    /* #215：手で別の検索をしたら除外を外す（チップ操作・URL 復元の再検索では保つ） */
    if (!_coocKeepOnce && query !== _lastQuery) { _coocExcl = []; _coocWithBase = null; _coocFocusLemma = null; }
    _coocKeepOnce = false;
    _coocApplyExcl(merged);
    _allMergedResults = merged;
    _renderFilterBar();

    /* #233：解決後のレンマ結果のうち、入力した形そのものの用例に「語形」バッジを付ける（どれがその形かが分かる） */
    if(_formResolveCur){ for(const gi of searchForm(_formResolveCur.form)){ const e=merged.get(gi); if(e)e.hitTypes.add('form'); } }
    isSearching=false;
    _addHistory(query,_activeLayerSet);
    _lastQuery=query;
    _formModeForm=_fm?_fm.form:null;
    performance.mark('render-start');
    /* SQS: フィルタラベルを × で連結してタイトルに反映 */
    const _sqsLabels = _sqState.filters.map(f => f.label);
    const _sqsQuery = _sqsLabels.length > 0 ? `${query} × ${_sqsLabels.join(' × ')}` : query;
    _renderUnifiedResults(_sqsQuery,words,word2);
    _renderCoocState();     /* #215 */
    _synTabAfterSearch();   /* #202：統語タブなら結果本体を統語の一覧に替える */
    _logPerfMeasure('render', `${_allMergedResults.size.toLocaleString()} hits merged`);
    /* この時点で IDX.ready は必ず true（上のゲートで保証済み）。
       「索引未完成のまま検索→後から件数が増える」事象は構造的に発生しない。 */
    syncURL();
}

/* allow-list（このページの実際の検索条件のみ）からゼロ構築する。
   location.searchをベースにしない＝他ページのパラメータ混入を防ぐ。 */
function syncURL() {
    const p = new URLSearchParams();

    /* 正規形（#74）：/search/<クエリ>。クエリはパス末尾に encodeURIComponent で載せる。
       layers は出さない（語数から _updateSearchControls が自動決定するため）。
       dist は近接検索のときだけ、既定（5）以外のとき ?dist=N。 */
    const query = (_lastQuery || '').trim();

    const slotToParam = { pos:'pos', tense:'tense', mood:'mood', voice:'voice', case:'case', num:'number', gen:'gender' };
    Object.entries(slotToParam).forEach(([slot, paramName]) => {
        const set = _morphSel[slot];
        if (set && set.size > 0) p.set(paramName, (_morphNeg[slot] ? '-' : '') + Array.from(set).join(','));   /* 否定は値の前に「-」（例 tense=-A）#79 */
    });


    if (_layers.prox && currentDist !== 5) p.set('dist', String(currentDist));
    if (_genreTab === 'rel' || _genreTab === 'syn') p.set('tab', _genreTab);   /* 形態は既定で付けない（#82）。統語は ?tab=syn（#202） */
    if (_lemmaTab && query && _lemmaTabsVisible()) p.set('lemma_tab', _lemmaTab);
    /* #695：FishGate のワークスペースから来たときの戻り先（fg・fgw）。検索条件ではないが、再読み込み・共有・「戻る」で保つため残す */
    if (window.FishGateLink) for (const [k, v] of FishGateLink.urlParams()) p.set(k, v);
    if (query && _coocExcl.length) p.set('excl', _coocExcl.map(e => e.lemma + ':' + e.word).join(','));   /* #215：除外（レンマ:語 をカンマ区切り） */   /* #201：lemma タブ。「すべて」（既定）は付けない */

    /* 言語プレフィックス（/ja・/en・/es・/sv）は i18n.js が起動時に取り除く。入ってきた URL の保持ではなく、
       現在の実効言語（I18N.lang）から決める（#76）。言語切替→再実行でその言語の形に書き換わる。
       I18N が無い場合のみ従来どおり取り除かれた元のプレフィックスを使う。 */
    const _effLang = window.I18N && I18N.lang;
    const prefix = (_effLang === 'ja' || _effLang === 'en' || _effLang === 'es' || _svMode())
        ? '/' + _effLang
        : ((window.I18N && I18N.pathPrefix) || '');
    const path = prefix + (query ? '/search/' + encodeURIComponent(query) : '/search');
    const qs = p.toString();
    history.replaceState(null, '', path + (qs ? '?' + qs : ''));
}

/* 現在表示中のURLをそのままクリップボードへコピーする（URL生成ロジックは呼ばない）。 */
async function copyShareUrl() {
    const url = location.href;
    try {
        await navigator.clipboard.writeText(url);
        _showShareToast();
    } catch (e) {
        try {
            const ta = document.createElement('textarea');
            ta.value = url;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            _showShareToast();
        } catch (e2) {
            console.warn('copyShareUrl: コピーに失敗しました', e2);
        }
    }
}
function _showShareToast() {
    const t = document.getElementById('share-toast');
    if (!t) return;
    t.textContent = _tf('search.toast.copied','URLをコピーしました');
    t.classList.add('visible');
    clearTimeout(t._hideTimer);
    t._hideTimer = setTimeout(() => t.classList.remove('visible'), 2000);
}

/* ============================================================
   Unified result rendering
   ============================================================ */
let _filterWord=null;

/* #465：現在の検索 URL（言語前置き・クエリ文字列込み。_syncUrl が replaceState で保っている）を /pdf?url= に渡す。クリック時にも再計算する */
function _pdfEntryHref(a){
    try{ a.href='/pdf?url='+encodeURIComponent(location.origin+location.pathname+location.search); }catch(_){ /* noop */ }
}
function _renderUnifiedResults(query,words,word2){
    _filterWord=null;
    _lemmaTabReset();   /* #201 */
    const merged=_allMergedResults;
    const total=merged.size;

    // Corpus breakdown count (corpusId が唯一の判定ソース。book名推測禁止)
    let ntCount=0,lxxCount=0;
    for(const[,{tok}] of merged){ if(tok.corpusId==='LXX') lxxCount++; else ntCount++; }

    /* Concept Insight（Phase 4-3・表示のみ）: 概念発火時のみカードを描く。
       検索件数・順位には一切関与しない */
    _renderConceptInsight(_activeInsightConcept);

    // Header
    document.getElementById('state-empty').style.display='none';
    document.getElementById('state-loading').style.display='none';
    document.getElementById('result-header').classList.add('visible');
    document.getElementById('result-query-label').textContent=query;
    /* #465：/pdf は新約のヒットを冊子にする。新約が0件の結果（LXX のみ）では出さない */
    { const _pe=document.getElementById('pdf-entry'); if(_pe){ _pe.hidden=!(ntCount>0); _pdfEntryHref(_pe); } }
    // 件数表示: LXX>0 の場合のみ内訳を追加。NT のみなら従来表示を維持。
    const _countEl=document.getElementById('result-count');
    /* #842：件数はここ1か所。1行目＝新約、2行目＝LXX と合計。節ごとの一覧を出す検索では、合計に節数を並べる（「78件・77節」） */
    { const _dot=_nonJa()?' · ':'・';
      const _qt=detectQueryType(query);
      let _tot=_tp('search.count.hits','{n}件',total,{n:total.toLocaleString()});
      if(total>0&&_qt!=='japanese'&&!_conceptViaEn){
        const _vn=new Set([...merged.values()].map(e=>_hitVerseKey(e.tok))).size;
        _tot+=_dot+_tp('search.count.verses','{n}節',_vn,{n:_vn.toLocaleString()});
      }
      const _totHtml=`<span class="result-count-total">${_escH(_tot)}</span>`;
      const _line=h=>`<span class="result-count-line">${h}</span>`;
      const _nt=_escH(_tf('search.count.nt','新約聖書 {n}件',{n:ntCount.toLocaleString()}));
      const _lxx=_escH(_tf('search.count.lxx','旧約ギリシア語訳（LXX） {n}件',{n:lxxCount.toLocaleString()}));
      _countEl.innerHTML=lxxCount>0?(ntCount>0?_line(_nt):'')+_line(_lxx+_dot+_totHtml):_line(_totHtml);
    }
    { const _old=document.getElementById('lxx-note');if(_old)_old.remove();
      const _glossQ=_isLatinWord(query)&&words.length===1&&!_conceptViaEn; /* 英語グロス検索は新約のみ（LXX にグロスなし）— 全 UI 言語で1行注記（#31） */
      if(_glossQ||(_enMode()&&lxxCount>0)){ /* D2: LXX は英語グロス・訳文が無い旨を1箇所だけ注記 */
        const _n=document.createElement('div');_n.id='lxx-note';_n.className='result-count-sub';
        _n.style.cssText='flex-basis:100%;width:100%;margin-top:4px;';
        _n.textContent=_glossQ?(_glossLangFor(query.trim())==='sv'?_tf('search.glossSvScope','スウェーデン語グロスでの検索は新約聖書のみが対象です（旧約ギリシア語訳（LXX）にはスウェーデン語グロスがありません）。'):_glossLangFor(query.trim())==='es'?_tf('search.glossNtOnlyEs','スペイン語グロスでの検索は新約聖書のみが対象です（旧約ギリシア語訳（LXX）にはスペイン語グロスがありません）。'):_tf('search.glossNtOnly','英語グロスでの検索は新約聖書のみが対象です（旧約ギリシア語訳（LXX）には英語グロスがありません）。')):_tf('search.lxxNote','');
        document.getElementById('result-header').appendChild(_n);
      } }
    /* Strong 番号検索の件数注記（#53）: Strong 検索のときだけ。件数そのものは変えない */
    { const _oldSn=document.getElementById('strong-note');if(_oldSn)_oldSn.remove();
      if(words.length===1&&detectQueryType(query)==='strong'){
        const _sn=document.createElement('div');_sn.id='strong-note';_sn.className='result-count-sub';
        _sn.style.cssText='flex-basis:100%;width:100%;margin-top:4px;';
        _sn.textContent=_tf('search.strongNote','Strong 番号で数えた件数です。語そのもの（レンマ）の検索とは数え方が違うため、件数が異なることがあります。');
        document.getElementById('result-header').appendChild(_sn);
      } }
    /* 形→レンマ解決（#233）：案内行（「X は Y の活用形です（この形は N 件）」）と、その形だけに絞る導線（形モードへ） */
    { const _oldFr=document.getElementById('form-resolve-note');if(_oldFr)_oldFr.remove();
      const _fr=_formResolveCur;
      if(_fr&&!_formModeForm){
        const _fn=document.createElement('div');_fn.id='form-resolve-note';_fn.className='result-count-sub';
        _fn.style.cssText='flex-basis:100%;width:100%;margin-top:4px;';
        _fn.appendChild(document.createTextNode(_tf('search.formResolve.note','{form} は {lemma} の活用形です（この形は{n}件）。',{form:_fr.form,lemma:_fr.lemma,n:_fr.n.toLocaleString()})+' '));
        const a=document.createElement('button');a.type='button';a.className='form-more-link';
        a.textContent=_tf('search.formResolve.only','この形だけに絞る ›');
        a.addEventListener('click',()=>{ _genreTab='morph'; _renderGenreTabs(); _exampleSearch('"'+_fr.form+'"'); });
        _fn.appendChild(a);
        document.getElementById('result-header').appendChild(_fn);
      } }
    /* 形モード（#77）：形そのものの検索である旨と、レンマの全形へ広げる導線（通常のレンマ検索に移る） */
    { const _oldFm=document.getElementById('form-note');if(_oldFm)_oldFm.remove();
      if(_formModeForm){
        const _fn=document.createElement('div');_fn.id='form-note';_fn.className='result-count-sub';
        _fn.style.cssText='flex-basis:100%;width:100%;margin-top:4px;';
        _fn.appendChild(document.createTextNode(_tf('search.form.note','形そのものの検索です（アクセント・気息は区別しません）。')+' '));
        const _lem=new Map();
        for(const[,{tok}] of merged){ if(tok.lemma)_lem.set(tok.lemma,(_lem.get(tok.lemma)||0)+1); }
        [..._lem.entries()].sort((a,b)=>b[1]-a[1]).slice(0,3).forEach(([lemma],i)=>{
            const a=document.createElement('button');a.type='button';a.className='form-more-link';
            a.textContent=_tf('search.form.more','{lemma} のすべての形を見る ›',{lemma});
            a.addEventListener('click',()=>{document.getElementById('unified-search-input').value=lemma;unifiedSearch();});
            if(i>0)_fn.appendChild(document.createTextNode(' '));
            _fn.appendChild(a);
        });
        document.getElementById('result-header').appendChild(_fn);
      } }
    if(!IDX.l3Ready)_noteProvisionalCount(_countEl,query); // LXX 合流前の件数を完成形として見せない（#792 の方針に揃える）

    // Result body
    if(_igsdCurrentClose)_igsdCurrentClose(); // 前の検索で開いた語のページを閉じる（QA-05）
    _igsdGreekOpener=null;
    document.getElementById('result-query-label').classList.remove('has-word-page');
    document.getElementById('result-body').style.display='';

    // Co-occurrence panel: only when proximity was active
    const grid=document.getElementById('results-grid');
    const hasProx=_activeLayerSet.prox&&_proxCoocMap.size>0;
    const hasCooc=hasProx||(_relSingleCooc&&_proxCoocMap.size>0);   /* 関係×1語は共起だけを出す（凡例・件/節の1行は近接のときだけ）#82 */
    grid.classList.toggle('no-cooc',!hasCooc);
    if(hasCooc)_renderCooccurrence(_proxCoocMap,'rank-list',10);
    /* 近接検索の説明（#52）: 近接パネルの見出し・凡例・件/節の1行。通常検索には出さない */
    { const _ct=document.querySelector('.cooc-title');
      if(_ct)_ct.textContent=hasProx?_tf('search.cooc.titleProx','ヒットした節に出る他の語'):_tf('search.cooc.title','よく一緒に出る語');
      const _oldSum=document.getElementById('prox-summary');if(_oldSum)_oldSum.remove();
      const _lg=document.getElementById('prox-legend');
      if(_lg){
        if(hasProx){
          _lg.innerHTML='<div><span class="ht-badge phrase">'+_escH(_tf('search.badge.phrase','フレーズ'))+'</span> '+_escH(_tf('search.prox.legendPhrase','2語が隣り合っている'))+'</div>'+
            '<div><span class="ht-badge prox">'+_escH(_tf('search.badge.prox','近接'))+'</span> '+_escH(_tf('search.prox.legendProx','2語が設定距離（±{n}語）以内にある',{n:currentDist}))+'</div>';
          _lg.style.display='';
        } else { _lg.innerHTML='';_lg.style.display='none'; }
      }
      if(hasProx&&total>0){
        const _vs=new Set();
        for(const[,{tok}] of merged)_vs.add((tok.bookKey||'?')+':'+(tok.ch??'?')+':'+(tok.verse??'?'));
        const _sm=document.createElement('div');_sm.id='prox-summary';_sm.className='result-count-sub';
        _sm.style.cssText='flex-basis:100%;width:100%;margin-top:4px;';
        _sm.textContent=_tp('search.prox.summary','{n} 件の一致が {m} 節にあります',total,{n:total.toLocaleString(),m:_vs.size.toLocaleString()});
        document.getElementById('result-header').appendChild(_sm);
      }
    }

    // Hits
    if(total===0){
        document.getElementById('hits-list').innerHTML=`
            <div class="zero-hits">
                <div class="zero-hits-icon">∅</div>
                <div class="zero-hits-msg">${_tf('search.empty.noMatch','「{q}」に該当する箇所がありませんでした',{q:_escH(query)})}</div>
                <div class="did-you-mean" id="did-you-mean" hidden></div>
                <div class="zero-recovery">
                    <div class="empty-section-label">${_tf('search.empty.try','試してみる')}</div>
                    <div style="font-size:0.78rem;color:var(--text-sub);margin-top:4px;">${_tf('search.empty.tryDesc','次のテーマから検索できます。')}</div>
                    <div class="empty-examples">
                        ${[['love','愛'],['prayer','祈り'],['salvation','救い'],['christ','キリスト']].map(([k,ja])=>{const l=_tf('search.empty.chip.'+k,ja);return `<span class="ex-chip" onclick="_exampleSearch(${_escH(JSON.stringify(l))})">${_escH(l)}</span>`;}).join('\n                        ')}
                    </div>
                    <div class="zero-hint">${_tf('search.empty.hintExample','例：「神」「恵み」「希望」などの言葉で検索できます')}<br>${_tf('search.empty.hintGreek','ギリシャ語や Strong 番号でも検索できます')}</div>
                </div>
            </div>`;
        document.getElementById('hits-count').textContent='';
        document.getElementById('lemma-groups').style.display='none';
        { const _lc=document.getElementById('lemma-cooc');if(_lc){_lc.innerHTML='';_lc.style.display='none';} }
        document.getElementById('dist-panel').style.display='none';
        _renderDidYouMean(query,words);
        return;
    }

    // Build pseudo-hits array sorted by globalIdx for display
    const entries=[...merged.entries()].sort((a,b)=>a[0]-b[0]);

    const qtype=detectQueryType(query);
    if(qtype==='japanese'||_conceptViaEn){ /* アクセント付きスペイン語（oración）は 'text' 判定だが、概念発火時は無アクセント語（oracion）と同じ語グループ表示にそろえる */
        // Group by lemma
        const proxHits=[...merged.values()].filter(e=>e.proxHit).map(e=>e.proxHit);
        const groups=groupHitsByLemma(proxHits.length>0?proxHits:_buildPseudoHitsFromMerged(merged,words));
        _renderLemmaGroups(groups,query,word2,words);
        document.getElementById('lemma-groups').style.display='block';
        _lemmaTabCtx={genre:_genreTab,groups:groups.slice(0,_LEMMA_TAB_MAX),all:groups,query,word2,words};   /* #201 */
        _igsdLoadIndex();   /* タブ押下時の語のページ判定を待たせないよう先読み（失敗は静寂） */
    }else{
        document.getElementById('lemma-groups').style.display='none';
        { const _lc=document.getElementById('lemma-cooc');if(_lc){_lc.innerHTML='';_lc.style.display='none';} }
        _renderHitCards(entries,words,word2);
        _decorateFlatHeading(query,words,qtype);
        _igsdDecorateGreekQuery(query,word2,words);
    }

    // Book distribution
    _renderBookDist(entries);

    _lemmaTabAfterRender();   /* #201：出現分布の描画後に（単独表示は出現分布を隠すため） */
}

function _buildPseudoHitsFromMerged(merged,words){
    // ★ ref はロジックに使用しない（表示専用）。
    //   anchorIdx = gi（globalIdx）。tokens = ALL_TOKENS で UI が tok.ref を自力で読む。
    const hits=[];
    const allToks=ALL_TOKENS;
    for(const[gi]of merged){
        const CONTEXT=5;
        const winStart=Math.max(0,gi-CONTEXT);
        const winEnd=Math.min(allToks.length-1,gi+CONTEXT);
        hits.push({anchorIdx:gi,start:winStart,end:winEnd,tokens:allToks});
    }
    return hits;
}

/* 節の見分け。ref は使わず、位置情報から作る */
const _hitVerseKey=t=>`${t.bookKey||'?'}:${t.ch??'?'}:${t.verse??'?'}`;
function _renderHitCards(entries,words,word2){
    const list=document.getElementById('hits-list');
    const countEl=document.getElementById('hits-count');
    list.innerHTML='';

    const SHOW=80;
    // ★ De-dup by verse（bookKey + ch + verse）を globalIdx 経由で構成。
    //   entry.tok.ref をキーにしない（ref はロジック禁止・表示専用）。
    //   同一 verse 内で最多 hitTypes を持つ gi を代表として残す。
    const byVerse=new Map();
    for(const[gi,entry]of entries){
        const t=entry.tok;
        // verseKey = 位置情報フィールドから生成（refを使わない）
        const verseKey=_hitVerseKey(t);
        if(!byVerse.has(verseKey)||entry.hitTypes.size>byVerse.get(verseKey).entry.hitTypes.size){
            byVerse.set(verseKey,{gi,entry});
        }
    }
    const byRef=byVerse; // 変数名を後続で統一して使用

    countEl.textContent=_filterWord
        ?_tf('search.count.coocFilter','「{w}」との共起：?件 / 全{n}件',{w:_filterWord,n:byRef.size})
        :'';   /* #842：節数は見出しの合計に並べる（_renderUnifiedResults） */

    const FOLD = 8; // 最初に表示する件数
    const total = byRef.size;
    const everyEntry = [...byRef.values()];
    const allEntries = everyEntry.slice(0, SHOW);
    const tailEntries = everyEntry.slice(SHOW); // SHOW 超の残り節は段階表示（行き止まりを作らない）
    const visible = allEntries.slice(0, FOLD);
    const folded  = allEntries.slice(FOLD);
    let tailShown = 0;
    let isOpenState = false;
    /* 全件表示が済むまで、表示中の節数を明示する（途中状態を完了と見せない） */
    const status = document.createElement('div');
    status.className = 'hits-status';
    status.style.cssText = 'text-align:center;padding:8px;font-size:0.75rem;color:var(--ink-soft);';
    const updateStatus = () => {
        const n = isOpenState ? FOLD + folded.length + tailShown : Math.min(FOLD, total);
        status.textContent = n >= total ? _tp('search.status.allShown','{n} 節すべて表示中',total,{n:total.toLocaleString()}) : _tp('search.status.shownOf','{n} / {total} 節を表示中',total,{n:n.toLocaleString(),total:total.toLocaleString()});
    };

    let rendered = 0;
    for (const { gi, entry } of visible) {
        const card = _buildUnifiedCard(gi, entry, words, word2);
        card.style.animationDelay = `${rendered * 0.02}s`;
        list.appendChild(card);
        rendered++;
    }

    if (folded.length > 0) {
        // 折りたたみボタン
        const btn = document.createElement('button');
        btn.className = 'hits-toggle-btn';
        const btnIcon = document.createElement('span');
        btnIcon.className = 'material-symbols-outlined mat-icon';
        btnIcon.textContent = 'expand_more';
        const btnLabel = document.createElement('span');
        /* 続きがある（SHOW 超）ときは、このクリックで実際に増える節数を「さらに N 節」と出す。全部出るなら従来の「残り N 節」 */
        const foldLabel = () => tailEntries.length > 0
            ? _tp('search.btn.showNext','さらに {n} 節を表示',folded.length,{n:folded.length.toLocaleString()})
            : _tp('search.btn.showRemaining','残り {n} 節を表示',folded.length);
        btnLabel.textContent = foldLabel();
        btn.appendChild(btnIcon); btn.appendChild(btnLabel);

        // 折りたたみコンテナ
        const overflow = document.createElement('div');
        overflow.className = 'hits-overflow closed';
        for (const { gi, entry } of folded) {
            const card = _buildUnifiedCard(gi, entry, words, word2);
            card.style.animationDelay = `${rendered * 0.02}s`;
            overflow.appendChild(card);
            rendered++;
        }

        btn.onclick = () => {
            const isOpen = btn.classList.contains('open');
            btn.classList.toggle('open', !isOpen);
            overflow.classList.toggle('closed', isOpen);
            btnIcon.textContent = isOpen ? 'expand_more' : 'expand_less';
            btnLabel.textContent = isOpen ? foldLabel() : _tf('search.btn.collapse','折りたたむ');
            isOpenState = !isOpen;
            updateStatus();
        };

        /* SHOW を超える残り節：オーバーフロー内に「さらに N 節を表示」（N＝そのクリックで実際に増える数）を置き、押すたびに SHOW 節ずつ追加する */
        if (tailEntries.length > 0) {
            const tailWrap = document.createElement('div');
            const tailBtn = document.createElement('button');
            tailBtn.className = 'hits-toggle-btn';
            const tailLabel = () => { const _c = Math.min(SHOW, tailEntries.length - tailShown); tailBtn.textContent = _tp('search.btn.showNext','さらに {n} 節を表示',_c,{n:_c.toLocaleString()}); };
            tailLabel();
            tailBtn.onclick = () => {
                const chunk = tailEntries.slice(tailShown, tailShown + SHOW);
                for (const { gi, entry } of chunk) tailWrap.appendChild(_buildUnifiedCard(gi, entry, words, word2));
                tailShown += chunk.length;
                if (tailShown >= tailEntries.length) tailBtn.remove(); else tailLabel();
                updateStatus();
            };
            overflow.appendChild(tailWrap);
            overflow.appendChild(tailBtn);
        }

        list.appendChild(btn);
        list.appendChild(overflow);
    }

    if (total > FOLD) { updateStatus(); list.appendChild(status); }
}

/* ── 節の操作のメニュー（#842）── カード右上の「…」。開くのは一度に1つ。外側を押す・Esc・項目を押すと閉じる */
let _hitMenuCard=null;
function _hitMenuClose(refocus){
    const card=_hitMenuCard;
    if(!card)return;
    _hitMenuCard=null;
    card.classList.remove('menu-open');
    card.querySelector('.hit-menu').hidden=true;
    const btn=card.querySelector('.hit-more-btn');
    btn.setAttribute('aria-expanded','false');
    if(refocus)btn.focus({preventScroll:true});
}
function _hitMenuOpen(card){
    _hitMenuClose(false);
    const menu=card.querySelector('.hit-menu');
    _hitMenuCard=card;
    card.classList.add('menu-open');
    menu.hidden=false;
    card.querySelector('.hit-more-btn').setAttribute('aria-expanded','true');
    menu.scrollIntoView({block:'nearest'});
    const first=menu.querySelector('.app-menu-item:not(:disabled)');
    if(first)first.focus({preventScroll:true});
}
/* 捕捉段で受ける：項目の側が伝播を止めても閉じる */
document.addEventListener('click',e=>{
    const t=e.target&&e.target.closest?e.target:null;
    const btn=t&&t.closest('.hit-more-btn');
    if(btn){
        const card=btn.closest('.hit-card');
        if(card===_hitMenuCard)_hitMenuClose(true);else _hitMenuOpen(card);
        return;
    }
    if(!_hitMenuCard)return;
    const item=t&&t.closest('.hit-menu .app-menu-item');
    if(item)_hitMenuClose(item.tagName==='BUTTON');
    else if(!(t&&t.closest('.hit-menu')))_hitMenuClose(false);
},true);
document.addEventListener('keydown',e=>{
    if(!_hitMenuCard)return;
    if(e.key==='Escape'){e.preventDefault();_hitMenuClose(true);return;}
    if(e.key==='Tab'){_hitMenuClose(true);return;}
    const step={ArrowDown:1,ArrowUp:-1}[e.key];
    if(!step&&e.key!=='Home'&&e.key!=='End')return;
    const items=[..._hitMenuCard.querySelectorAll('.hit-menu .app-menu-item:not(:disabled)')];
    if(!items.length)return;
    e.preventDefault();
    const at=items.indexOf(document.activeElement);
    const to=e.key==='Home'?0:e.key==='End'?items.length-1:(at+step+items.length)%items.length;
    items[to].focus();
});

/* ── The unified card builder ── */
function _buildUnifiedCard(anchorGi,entry,words,word2){
    const card=document.createElement('div');
    card.className='hit-card';
    card.dataset.qtype = detectQueryType(words[0]);

    const tok=entry.tok;
    // ★ rawRef は表示専用（リンクラベルの文字列にのみ使う）
    const rawRef=tok.ref||'';
    // ★ リンクの href 生成はロジック → bookKey / ch / verse を直接使う（ref を解析しない）
    const bookKey=tok.bookKey||'';
    const ch=tok.ch||'';
    const verse=tok.verse!=null?tok.verse:'';
    const corpusId=tok.corpusId||'NT';
    card.dataset.corpus=corpusId;

    // 節参照ラベル — StudyPanelと同じ「ローマ5章5節」形式
    const BOOK_SHORT_SEARCH = {
        MAT:'マタイ', MRK:'マルコ', LUK:'ルカ', JHN:'ヨハネ', ACT:'使徒',
        ROM:'ローマ', '1CO':'Ⅰコリント', '2CO':'Ⅱコリント',
        GAL:'ガラテヤ', EPH:'エペソ', PHP:'ピリピ', COL:'コロサイ',
        '1TH':'Ⅰテサロニケ', '2TH':'Ⅱテサロニケ',
        '1TI':'Ⅰテモテ', '2TI':'Ⅱテモテ',
        TIT:'テトス', PHM:'ピレモン', HEB:'ヘブル',
        JAS:'ヤコブ', '1PE':'Ⅰペテロ', '2PE':'Ⅱペテロ',
        '1JN':'Ⅰヨハネ', '2JN':'Ⅱヨハネ', '3JN':'Ⅲヨハネ',
        JUD:'ユダ', REV:'黙示録',
        GEN:'創世記', EXO:'出エジプト', LEV:'レビ', NUM:'民数',
        DEU:'申命', JOS:'ヨシュア', JDG:'士師', RUT:'ルツ',
        '1SA':'Ⅰサムエル', '2SA':'Ⅱサムエル',
        '1KI':'Ⅰ列王', '2KI':'Ⅱ列王',
        '1CH':'Ⅰ歴代', '2CH':'Ⅱ歴代',
        EZR:'エズラ', NEH:'ネヘミヤ', EST:'エステル',
        JOB:'ヨブ', PSA:'詩篇', PRO:'箴言', ECC:'伝道', SNG:'雅歌',
        ISA:'イザヤ', JER:'エレミヤ', LAM:'哀歌', EZK:'エゼキエル',
        DAN:'ダニエル', HOS:'ホセア', JOL:'ヨエル', AMO:'アモス',
        OBA:'オバデヤ', JON:'ヨナ', MIC:'ミカ', NAH:'ナホム',
        HAB:'ハバクク', ZEP:'ゼパニヤ', HAG:'ハガイ', ZEC:'ゼカリヤ', MAL:'マラキ',
    };
    const _bookNameMap=new Map(FLAT_BOOKS.map(b=>[b.key,b.name]));
    const _jpRef=(()=>{
        const m=rawRef.match(/^([A-Z1-9]{2,6})\s+(\d+):(\d+)([a-z]*)/);   /* #98: LXX の節サフィックス（28a）を落とさない */
        if(!m) return rawRef;
        const short=_bookNm(m[1],BOOK_SHORT_SEARCH[m[1]]||_bookNameMap.get(m[1])||m[1]);
        return _refLabel(short,m[2],m[3]+m[4]);
    })();
    // 「本文で見る」ボタン（verse付きURL）
    const openHref=bookKey&&ch
        ?(verse!==''
            ?`index.html?book=${encodeURIComponent(bookKey)}&ch=${Number(ch)}&verse=${encodeURIComponent(String(verse))}`   /* #94：LXX の '28a' 等はそのまま（リーダーは ?verse=28a で節を選ぶ） */
            :`index.html?book=${encodeURIComponent(bookKey)}&ch=${Number(ch)}`)
        :'';

    // Hit-type badges — Japanese short labels matching menu names
    const BADGE_JP={lemma:'語根',form:'語形',phrase:'フレーズ',prox:'近接',morph:'品詞'};
    const badgesHtml=[...entry.hitTypes].filter(t=>!(t==='lemma'&&entry.hitTypes.has('form'))).map(t=>`<span class="ht-badge ${t}">${_tf('search.badge.'+t,BADGE_JP[t]||t)}</span>`).join('');

    // Build context window
    const CONTEXT_LEMMA=4,CONTEXT_PROX=entry.proxHit?Math.abs(entry.proxHit.end-entry.proxHit.start):5;
    const ctxSize=Math.max(CONTEXT_LEMMA,Math.min(CONTEXT_PROX,8));
    const windowStart=Math.max(0,anchorGi-ctxSize);
    const windowEnd=Math.min(ALL_TOKENS.length-1,anchorGi+ctxSize);

    // Build phrase span set
    const phraseSet=new Set();
    if(entry.hitTypes.has('phrase')&&words.length>=2){
        for(let k=0;k<words.length;k++)phraseSet.add(anchorGi+k);
    }

    // w2 index for proximity
    let w2Gi=-1;
    if(entry.proxHit&&word2){
        for(let j=entry.proxHit.start;j<=entry.proxHit.end;j++){
            if(j!==anchorGi&&matchToken(ALL_TOKENS[j],word2)){w2Gi=j;break;}
        }
    }

    // Snippet: multi-layer highlighting
    const snippetHtml=ALL_TOKENS.slice(windowStart,windowEnd+1).map((t,li)=>{
        const gi=windowStart+li;
        const isAnchor=gi===anchorGi;
        const isPhrase=phraseSet.has(gi)&&!isAnchor;
        const isW2=gi===w2Gi;
        const hitTypes=_allMergedResults.has(gi)?_allMergedResults.get(gi).hitTypes:new Set();

        const txt=_escH(t.text||'');
        if(isAnchor){
            // Multi-layer: show all applicable classes
            const isLemma=hitTypes.has('lemma');
            const isPh=hitTypes.has('phrase');
            const isPrx=hitTypes.has('prox');
            if(isLemma&&isPh)return`<span class="hl-multi">${txt}</span>`;
            if(isLemma)return`<span class="hl-lemma">${txt}</span>`;
            if(isPrx)return`<span class="hl-prox-w1">${txt}</span>`;
            if(isPh)return`<span class="hl-phrase">${txt}</span>`;
            return`<span class="hl-lemma">${txt}</span>`;
        }
        if(isW2)return`<span class="hl-prox-w2">${txt}</span>`;
        if(isPhrase)return`<span class="hl-phrase">${txt}</span>`;
        return txt;
    }).join(' ');

    // Proximity distance visualizer
    let proxVizHtml='';
    if(entry.hitTypes.has('prox')&&w2Gi>=0){
        const dist=Math.abs(w2Gi-anchorGi);
        const anchorText=_escH(tok.text||words[0]||'');
        const targetText=_escH(ALL_TOKENS[w2Gi]?.text||word2||'');
        /* 節内の出現順に並べる（クエリ順ではない。表示する活用形は変えない）。クラス（色の濃淡）は語に付けたまま位置だけ入れ替える */
        const _anchorHtml=`<span class="prox-anchor">${anchorText}</span>`;
        const _targetHtml=`<span class="prox-target">${targetText}</span>`;
        const _first=w2Gi<anchorGi?_targetHtml:_anchorHtml;
        const _second=w2Gi<anchorGi?_anchorHtml:_targetHtml;
        proxVizHtml=`<div class="prox-dist-row">
            ${_first}
            <div class="prox-dist-line"><span class="prox-dist-label">${_tf('search.card.distance','距離 {n}',{n:dist})}</span></div>
            ${_second}
        </div>`;
    }


    /* #842：節の操作はカード右上の「…」1つにまとめる（新約・日本語では FishGateLink.decorateHit が項目を足す） */
    const menuHtml = openHref
        ? `<div class="hit-more">
                <button type="button" class="hit-more-btn app-btn app-btn--sm app-btn--ghost app-btn--icon" aria-haspopup="menu" aria-expanded="false" aria-label="${_escH(_tf('search.card.more','{ref}の操作',{ref:_jpRef}))}">…</button>
                <div class="hit-menu app-menu" role="menu" hidden><a class="hit-open-btn-lg app-menu-item" role="menuitem" href="${openHref}">${_escH(_tf('search.card.read','本文で読む'))}</a></div>
            </div>`
        : '';
    const lxxBadgeHtml=corpusId==='LXX'?'<span class="corpus-badge">LXX</span>':'';
    card.innerHTML=`
        <div class="hit-header">
            <span class="hit-ref">${_escH(_jpRef)}</span>${lxxBadgeHtml}
            <div class="hit-badges-subtle">${badgesHtml}</div>
            ${menuHtml}
        </div>
        ${proxVizHtml}
        <div class="hit-body">
            <div class="hit-snippet" aria-label="${_escH(_tf('search.card.greekAria','ギリシャ語原文'))}">${snippetHtml}</div>
            <button class="hit-greek-toggle" aria-expanded="false">▸ ${_tf('search.card.greekShow','ギリシャ語原文を見る')}</button>
            <div class="hit-trans-row">
                <span class="hit-trans-text hit-trans-main"></span>
                <span class="hit-trans-loading" style="font-size:var(--s-ts-xs);color:var(--s-text-hint);">${_tf('search.status.loading','読み込み中…')}</span>
            </div>
        </div>
        <div class="hit-footer"></div>`;
    // ★ data-ref 属性を使わない。翻訳フェッチは bookKey / ch / verse（globalIdx 由来）で行う。

    // Translation: auto-load on render
    const transText=card.querySelector('.hit-trans-main');
    const transLoading=card.querySelector('.hit-trans-loading');

    // Auto-load translation
    (async()=>{
        if(corpusId==='LXX'&&(_enMode()||_esMode())){
            // EN（D2）・ES（#61a）: LXX は訳文なし（EN は英語グロスも）。ギリシャ語本文のみ表示する
            card.classList.add('no-trans');
            return;
        }
        if(corpusId==='LXX'){
            // LXX に日本語訳ファイルなし — 404 を出さずにプレースホルダーを表示
            transText.textContent=_tf('search.card.noTrans','（翻訳テキストなし）');
            transLoading.style.display='none';
            transText.classList.add('visible');
            return;
        }
        if(tok.bookKey && tok.ch != null && tok.verse != null){
            const _chKey=`${tok.bookKey}/${tok.ch}`;
            const _vKey=String(tok.verse);
            console.debug('[trans] fetch req',{ref:tok.ref,globalIdx:tok.globalIdx,greek:tok.text,cacheKey:_chKey,verseKey:_vKey});
            const text=await _fetchTransVerse(tok.bookKey, String(tok.ch), _vKey);
            console.debug('[trans] fetch res',{ref:tok.ref,verseKey:_vKey,found:!!text,preview:text?.slice(0,30)});
            if(!text&&(_enMode()||_esMode())){card.classList.add('no-trans');return;} // EN: WEB／ES: RVR1909 に無い節はギリシャ語のみ
            transText.textContent=text||_tf('search.card.transMissing','（訳が見つかりません）');
        }else{
            console.warn('[trans] 位置情報不足',{ref:tok.ref,bookKey:tok.bookKey,ch:tok.ch,verse:tok.verse});
            if(_enMode()||_esMode()){card.classList.add('no-trans');return;}
            transText.textContent=_tf('search.card.noPosition','（位置情報が不足しています）');
        }
        transLoading.style.display='none';
        transText.classList.add('visible');
    })();

    // ギリシャ語スニペット展開トグル（日本語クエリ時のみ表示）
    const greekToggle = card.querySelector('.hit-greek-toggle');
    const greekSnippet = card.querySelector('.hit-snippet');
    if(greekToggle && greekSnippet){
        greekToggle.addEventListener('click', function(){
            const open = greekSnippet.classList.toggle('open');
            greekToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
            greekToggle.textContent = (open ? '▾ ' : '▸ ') + _tf('search.card.greekShow','ギリシャ語原文を見る');
        });
    }

    /* #695：FishGate との連動（比較で開く・＋ 記録する）。新約のヒット・日本語の画面だけ（判定は fishgate-link.js） */
    if(window.FishGateLink)FishGateLink.decorateHit(card,tok,anchorGi);
    return card;
}

/* ── Co-occurrence panel (original logic, rewired) ── */
function _renderCooccurrence(coocMap,containerId,limit=10){
    const ranked=[...coocMap.entries()].sort((a,b)=>b[1].weightedScore-a[1].weightedScore).slice(0,limit);
    const maxScore=ranked[0]?.[1].weightedScore||1;
    const el=document.getElementById(containerId);
    el.innerHTML='';
    if(ranked.length===0){el.innerHTML='<div style="font-size:0.75rem;color:var(--ink-soft);opacity:0.45;">'+_escH(_tf('search.cooc.none','共起語なし'))+'</div>';return;}
    ranked.forEach(([word,{weightedScore,rawCount}],idx)=>{
        const pct=Math.round((weightedScore/maxScore)*100);
        const jpGloss=_glossForText(word);
        const item=document.createElement('div');
        item.className='rank-item';
        item.style.animationDelay=`${idx*0.04}s`;
        item.innerHTML=`
            <div class="rank-top">
                <div class="rank-word-wrap">
                    <span class="rank-word">${_escH(word)}</span>
                    ${jpGloss?`<span class="rank-gloss">${_escH(jpGloss)}</span>`:''}
                </div>
                <span class="rank-score">${_tf('search.count.times','{n}回',{n:rawCount})}</span>
                <button class="add-btn" data-word="${_escH(word)}" title="${_escH(_tf('search.cooc.addTitle','この語を検索欄に追加して近接検索を絞り込む'))}">${_tf('search.cooc.add','+ 絞り込む')}</button>
            </div>
            <div class="rank-bar-track"><div class="rank-bar-fill" style="width:${pct}%"></div></div>`;
        item.addEventListener('click',()=>{
            const inp=document.getElementById('unified-search-input');
            const cur=inp.value.trim().split(/\s+/)[0];
            inp.value=`${cur} ${word}`;
            if(_genreTab==='rel'){_updateSearchControls();unifiedSearch();}   /* 関係：共起のチップから近接が走る（#82） */
        });
        item.querySelector('.add-btn').addEventListener('click',e=>{
            e.stopPropagation();
            const inp=document.getElementById('unified-search-input');
            const cur=inp.value.trim().split(/\s+/)[0];
            inp.value=`${cur} ${e.currentTarget.dataset.word}`;
            if(_genreTab==='rel'){_updateSearchControls();unifiedSearch();}   /* #82 */
        });
        el.appendChild(item);
    });
}
/* 共起語の見出し語グロス。JA は従来（TEXT_TO_JP）、EN は同じ語形の NT トークンの英語グロス。 */
const _enTextGloss=new Map();
function _glossForText(word){
    if(!_enMode()&&!_esMode())return TEXT_TO_JP.get(word)||_lookupJpFromCache(word);
    const _tk=(_esMode()?'es:':'en:')+word;
    if(_enTextGloss.has(_tk))return _enTextGloss.get(_tk);
    let g=null;
    for(const toks of Object.values(tokenCache)){
        for(const t of toks){if(t.text===word&&_dispGloss(t)){g=_dispGloss(t);break;}}
        if(g)break;
    }
    if(!g&&_svMode())for(const toks of Object.values(tokenCache)){
        for(const t of toks){if(t.text===word&&_dispGlossEn(t)){g=_dispGlossEn(t);break;}}
        if(g)break;
    }
    if(g)_enTextGloss.set(_tk,g);
    return g;
}
function _lookupJpFromCache(text){
    for(const toks of Object.values(tokenCache)){
        for(const t of toks){
            if(t.text===text&&t.japanese){
                const v=Array.isArray(t.japanese)?t.japanese[0]:t.japanese;
                if(v){TEXT_TO_JP.set(text,v);return v;}
            }
        }
    }
    return null;
}

/* ── Lemma groups for Japanese queries ── */
function _renderLemmaGroups(groups,query,word2,words){
    const container=document.getElementById('lemma-groups');
    const list=document.getElementById('hits-list');
    container.innerHTML='';list.innerHTML='';
    /* 合計は見出し直下の1か所だけ。「M語形に分類」は内訳行の末尾へ寄せる（合計の二重表示を作らない）。#842：合計と同じ行 */
    { document.getElementById('hits-count').textContent='';
      const _fm=_tp('search.group.forms','{n}語形に分類',groups.length);
      const _ln=[...document.querySelectorAll('#result-count .result-count-line')].pop();
      if(_ln)_ln.appendChild(document.createTextNode((_nonJa()?' · ':'・')+_fm)); }
    /* #215：共起チップで除外した直後は、そのレンマのグループを開いたまま共起の対象にする（無ければ従来どおり先頭） */
    const _openIdx=(()=>{const i=_coocFocusLemma?groups.findIndex(g=>g.lemma===_coocFocusLemma):-1;return i>=0?i:0;})();
    const _lgState=[],_lgBars=[];let _coocTarget=_openIdx;
    /* 展開中の印（#50）は追随先（共起の対象）のバーだけに付ける: open かつ追随先のとき .follow */
    const _markFollow=()=>_lgBars.forEach((b,i)=>b&&b.classList.toggle('follow',b.classList.contains('open')&&i===_coocTarget));
    groups.forEach((group,groupIdx)=>{
        let glossStr='';
        if(group.japanese){
            const vals=Array.isArray(group.japanese)?group.japanese:[group.japanese];
            glossStr=vals.slice(0,3).join('・').slice(0,20);
        }else if(group.gloss)glossStr=String(group.gloss).slice(0,20);
        const primaryLabel=glossStr||group.lemma;
        const secondaryLabel=glossStr?group.lemma:'';
        /* #31/#61b: 英字語の検索では、ヒット理由として一致したグロスを併記する。見出し自体が同じ言語のグロス（EN UI の英語、ES UI のスペイン語）のときは二重表示しない。 */
        let matchedGlossHtml='';
        if(_isLatinWord(query)&&!_conceptViaEn){
            const _ml=_glossLangFor(query.trim());
            if(_ml!==(_enMode()?'en':(_esMode()?'es':''))){
                const gc=new Map(),qk=_glossKey(query.trim(),_ml);
                for(const h of group.hits){const tk=h.tokens[h.anchorIdx];if(!tk)continue;
                    const gv=_ml==='es'?_esGlossText(tk):(_ml==='sv'?_svGlossText(tk):tk.gloss),gw=_glossWordsFor(_ml,tk);
                    if(gv&&gw.includes(qk))gc.set(gv,(gc.get(gv)||0)+1);}
                let best=null,bn=0;for(const[k,v]of gc)if(v>bn){best=k;bn=v;}
                if(best)matchedGlossHtml=`<span class="lg-matched-gloss">${_escH(_ml==='es'?_tf('search.gloss.matchedEs','スペイン語グロス：{g}',{g:best}):(_ml==='sv'?_tf('search.gloss.matchedSv','スウェーデン語グロス：{g}',{g:best}):_tf('search.gloss.matched','英語グロス：{g}',{g:best})))}</span>`;
            }
        }
        const row=document.createElement('div');row.className='lg-row';
        const bar=document.createElement('div');bar.className='lg-bar';
        bar.innerHTML=`
            <span class="lg-toggle">${icon('chevronRight')}</span>
            <span class="lg-form">${_escH(primaryLabel)}</span>
            ${secondaryLabel?`<span class="lg-greek">${_escH(secondaryLabel)}</span>`:''}
            ${matchedGlossHtml}
            <span class="lg-count">${_tp('search.count.hits','{n}件',group.hits.length)}</span>`;
        const panel=document.createElement('div');panel.className='lg-panel';
        // sample hits（代表例を先、共起語を後に）
        const hitsSec=document.createElement('div');
        hitsSec.innerHTML='<div class="lg-hits-title">'+_escH(_tf('search.group.examples','代表例'))+'</div>';
        const hitsWrap=document.createElement('div');
        hitsSec.appendChild(hitsWrap);panel.appendChild(hitsSec);
        _renderLgHitSlice(hitsWrap,group.hits,query,word2,0,3,words);
        if(group.hits.length>3){
            let shown=3;
            const moreBtn=document.createElement('button');moreBtn.className='lg-more-btn expand-btn expand-btn--block';
            moreBtn.textContent=_tp('search.btn.showMoreRemaining','さらに表示（残り{n}件）',group.hits.length-shown);
            moreBtn.addEventListener('click',()=>{
                _renderLgHitSlice(hitsWrap,group.hits,query,word2,shown,shown+3,words);
                shown=Math.min(shown+3,group.hits.length);
                const rem=group.hits.length-shown;
                if(rem<=0)moreBtn.remove();
                else moreBtn.textContent=_tp('search.btn.showMoreRemaining','さらに表示（残り{n}件）',rem);
            });
            panel.appendChild(moreBtn);
        }
        _lgState[groupIdx]=panel;_lgBars[groupIdx]=bar;
        bar.addEventListener('click',()=>{
            const open=panel.classList.toggle('open');
            bar.classList.toggle('open',open);
            /* 共起は「展開中の語形グループ」に追随: 開いたらそのグループへ。追随対象を閉じたら、開いている別グループ→無ければ先頭 */
            if(open)_coocTarget=groupIdx;
            else if(_coocTarget===groupIdx){
                const o=_lgState.findIndex(p=>p&&p.classList.contains('open'));
                _coocTarget=o>=0?o:0;
            }
            _markFollow();
            _renderLemmaCooc(groups[_coocTarget]);
            if(_soloSnap){const _cs=document.getElementById('lemma-cooc');if(_cs)_cs.style.display='none';}   /* #201：単独表示では共起を出さない */
        });
        // 最大ヒット数グループ（groups[0]）を自動展開（#215：除外の直後は対象レンマのグループ）
        if(groupIdx===_openIdx){
            panel.classList.add('open');
            bar.classList.add('open');
        }
        row.appendChild(bar);row.appendChild(panel);
        container.appendChild(row);
    });
    _markFollow();
    _renderLemmaCooc(groups[_openIdx]);
    /* #201 lemma タブの単独表示：「すべて」の中の当該グループだけを（開いた状態で）出す。共起は隠す。
       戻すときは入る前の開閉・共起の追随先をそのまま復元する（「すべて」は現行表示と同一に保つ） */
    let _soloSnap=null;
    container._lgSolo=idx=>{
        if(!_lgBars[idx])return;
        if(!_soloSnap)_soloSnap={open:_lgState.map(p=>p.classList.contains('open')),cooc:_coocTarget};
        container.classList.add('lg-solo');
        _lgBars.forEach((b,i)=>b.parentNode.hidden=(i!==idx));
        _lgState[idx].classList.add('open');_lgBars[idx].classList.add('open');
        _coocTarget=idx;_markFollow();
        const _cs=document.getElementById('lemma-cooc');if(_cs)_cs.style.display='none';
    };
    container._lgUnsolo=()=>{
        if(!_soloSnap)return;
        const snap=_soloSnap;_soloSnap=null;
        container.classList.remove('lg-solo');
        _lgBars.forEach(b=>{b.parentNode.hidden=false;});
        snap.open.forEach((o,i)=>{_lgState[i].classList.toggle('open',o);_lgBars[i].classList.toggle('open',o);});
        _coocTarget=snap.cooc;_markFollow();
        _renderLemmaCooc(groups[_coocTarget]);
    };
}
/* よく一緒に出る語: 語形グループ群の下・出現分布の上に独立セクションとして置く。
   集計はグループ別（上位3語）。対象は展開中の語形グループに追随し、見出しに対象レンマを添える。
   対象グループの共起が空ならセクションを出さない。 */
function _renderLemmaCooc(group){
    const sec=document.getElementById('lemma-cooc');
    if(!sec)return;
    sec.innerHTML='';sec.style.display='none';
    if(!group||!group.coocMap)return;
    const topCooc=[...group.coocMap.entries()].sort((a,b)=>b[1].weightedScore-a[1].weightedScore).slice(0,3);
    if(topCooc.length===0)return;
    const title=document.createElement('div');title.className='lg-cooc-title';
    title.textContent=_tf('search.cooc.title','よく一緒に出る語');
    if(group.lemma){const lm=document.createElement('span');lm.className='lg-cooc-lemma';lm.textContent=' — '+group.lemma;title.appendChild(lm);}
    const chipWrap=document.createElement('div');chipWrap.className='lg-cooc-list';
    topCooc.forEach(([word,{rawCount}])=>{
        const chip=document.createElement('span');chip.className='lg-chip';
        const jp=_glossForText(word);
        chip.innerHTML=jp
            ?`<span class="lg-chip-jp">${_escH(jp)}</span><span class="lg-chip-gr">${_escH(word)}</span><span class="lg-chip-ct">${rawCount}</span>`
            :`<span class="lg-chip-gr">${_escH(word)}</span><span class="lg-chip-ct">${rawCount}</span>`;
        /* #215：チップごとに「一緒に」（近接検索を即時実行）と「除外」（この語を含む節を除く） */
        chip.classList.add('lg-chip-act');
        const lemma=group.lemma;
        const bw=document.createElement('button');bw.type='button';bw.className='lg-chip-btn';bw.dataset.act='with';
        bw.textContent=_tf('search.cooc.with','一緒に');
        bw.title=_tf('search.cooc.withTitle','{lemma} と {word} の近接検索をする',{lemma,word});
        bw.addEventListener('click',e=>{e.stopPropagation();_coocDoWith(lemma,word);});
        const bx=document.createElement('button');bx.type='button';bx.className='lg-chip-btn';bx.dataset.act='excl';
        bx.textContent=_tf('search.cooc.exclude','除外');
        bx.title=_tf('search.cooc.excludeTitle','{lemma} のヒットから {word} を含む節を除く',{lemma,word});
        const _ex=_coocHasExcl(lemma,word);bx.setAttribute('aria-pressed',_ex?'true':'false');
        bx.addEventListener('click',e=>{e.stopPropagation();_coocDoExcl(lemma,word);});
        chip.appendChild(bw);chip.appendChild(bx);
        chipWrap.appendChild(chip);
    });
    sec.appendChild(title);sec.appendChild(chipWrap);
    sec.style.display='';
}
function _renderLgHitSlice(container,hits,query,word2,from,to,words){
    hits.slice(from,to).forEach(h=>{
        const gi=h.anchorIdx;
        const entry=_allMergedResults.get(gi)||{tok:ALL_TOKENS[gi]||{},hitTypes:new Set(['prox'])};
        const _c=_buildUnifiedCard(gi,entry,words,word2);
        _c.classList.add('in-group');
        container.appendChild(_c);
    });
}

/* ============================================================
   IGSD 語のページ（v1）
   - index.json を初回のみ遅延取得。失敗時は再試行せず従来表示のまま（静寂）
   - 語義の自動選択はしない。割り当て済み（assignments）の事実だけで並べる
   ============================================================ */
const _IGSD_BASE='../assets/data/igsd/';
let _igsdIndexPromise=null;
const _igsdLemmaCache=new Map();
/* sense-map-gi.json: globalIdx → "<Strong>:<senseId>"。事前生成インデックス経由のトークンは
   verseId を持たないため、globalIdx で語義を引く。初回のみ遅延 fetch、失敗時は再試行せず null。 */
let _igsdGiPromise=null;
function _igsdLoadGi(){
    if(!_igsdGiPromise){
        _igsdGiPromise=(async()=>{
            try{
                const res=await fetch(_IGSD_BASE+'sense-map-gi.json');
                if(!res.ok)return null;
                const m=await res.json();
                return m&&typeof m==='object'?m:null;
            }catch(_){return null;}
        })();
    }
    return _igsdGiPromise;
}
function _igsdNorm(s){return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();}
function _igsdLoadIndex(){
    if(!_igsdIndexPromise){
        _igsdIndexPromise=(async()=>{
            try{
                const [res,byToken]=await Promise.all([fetch(_IGSD_BASE+'index.json'),
                    fetch(_IGSD_BASE+'strong-alias.json').then(r=>r.ok?r.json():null).then(d=>(d&&d.tokenLemmas)||{}).catch(()=>({}))]);
                if(!res.ok)return null;
                const arr=await res.json();
                if(!Array.isArray(arr))return null;
                const m=new Map();
                for(const e of arr){
                    if(!e||e.status!=='final')continue;
                    for(const st of new Set([e.strong,...(e.strongs||[])]))m.set(st,e);
                }
                m.tokenLemmas=byToken;   /* #822: 番号＋lemma → 見出し（同じ番号に別の語がある場合だけ） */
                return m;
            }catch(_){return null;}
        })();
    }
    return _igsdIndexPromise;
}
/* 原文の番号と lemma から見出しを引く。同じ番号に別の語がある場合（G1904 の ἐπέρχομαι と ἐπεισέρχομαι＝G1904a）は対応表を先に見る。
   lemma（アクセント・大文字は無視）が合わなければ null（#822） */
function _igsdEntryFor(idx,strong,lemma){
    const nl=_igsdNorm(lemma);
    if(!nl)return null;
    const t=idx.tokenLemmas&&idx.tokenLemmas[strong];
    if(t)for(const l of Object.keys(t))if(_igsdNorm(l)===nl)return idx.get(t[l])||null;
    const e=idx.get(strong);
    return (e&&_igsdNorm(e.lemma)===nl)?e:null;
}
/* 見出しの用例。見出し語の形が原文の lemma と違うとき（σύμφορος／原文は σύμφορον）は原文の lemma で引く（#822） */
function _igsdLemmaHits(idx,e){
    const hits=searchByLemma(e.lemma)||[];
    if(hits.length)return hits;
    for(const t of Object.values(idx.tokenLemmas||{}))for(const l of Object.keys(t))if(t[l]===e.strong)return searchByLemma(l)||[];
    return hits;
}
function _igsdLoadLemma(strong){
    if(!_igsdLemmaCache.has(strong)){
        _igsdLemmaCache.set(strong,(async()=>{
            try{
                const res=await fetch(`${_IGSD_BASE}lemmas/${encodeURIComponent(strong)}.json`);
                if(!res.ok)return null;
                return await res.json();
            }catch(_){return null;}
        })());
    }
    return _igsdLemmaCache.get(strong);
}
/* 0件のギリシャ語クエリに「もしかして：レンマ」を出す（#46）。読み込み済みの索引（SEARCH_INDEX.text／lemmaIndex）だけで引く。
   1) 活用形の完全一致（アクセント無視）→ その形が属するレンマ（最大3） 2) 無ければレンマ・出現形への前方一致（アクセント無視、最大5・出現数の多い順）。
   候補が無い・クエリ自体がレンマ・日本語/番号/複数語の検索では何も出さない（現行の空状態のまま）。 */
function _didYouMeanCandidates(q){
    const norm=normalizeGreek(q);
    const lidx=window.lemmaIndex;
    if(!norm||!lidx||lidx.has(norm))return [];
    const lemmaOf=new Map(); // norm lemma -> {lemma, strong, n}
    const addTok=gi=>{
        const t=ALL_TOKENS[gi];if(!t||!t.lemma)return;
        const k=normalizeGreek(t.lemma);
        let e=lemmaOf.get(k);
        if(!e){e={lemma:t.lemma,strong:null,n:0,nt:false};lemmaOf.set(k,e);}
        if(t.corpusId!=='LXX'&&!e.nt){e.lemma=t.lemma;e.nt=true;}
        if(t.corpusId!=='LXX'&&t.strong&&!e.strong)e.strong=t.strong;
    };
    const txt=SEARCH_INDEX.text;
    const exact=new Set([...(txt.get(q)||[]),...(txt.get(norm)||[])]);
    if(exact.size>0){
        for(const gi of exact)addTok(gi);
        for(const e of lemmaOf.values()){const a=lidx.get(normalizeGreek(e.lemma));e.n=a?a.length:0;}
        return [...lemmaOf.values()].sort((a,b)=>b.n-a.n).slice(0,3);
    }
    for(const[k,arr]of lidx){ if(k.startsWith(norm)&&arr.length)addTok(arr[0]); }
    for(const[k,arr]of txt){
        if(!arr||!arr.length||!normalizeGreek(k).startsWith(norm))continue;
        for(let i=0;i<arr.length&&i<20;i++)addTok(arr[i]);
    }
    for(const[k,e]of lemmaOf){const a=lidx.get(k);e.n=a?a.length:0;}
    return [...lemmaOf.values()].filter(e=>e.n>0).sort((a,b)=>b.n-a.n).slice(0,5);
}
async function _renderDidYouMean(query,words){
    const box=document.getElementById('did-you-mean');
    if(!box||words.length!==1)return;
    const q=query.trim();
    if(_isStrongQuery(q)||!/[\u0370-\u03FF\u1F00-\u1FFF]/.test(q))return;
    let cands;
    try{cands=_didYouMeanCandidates(q);}catch(_){return;}
    if(!cands||cands.length===0)return;
    const meanings=await Promise.all(cands.map(c=>_lemmaMeaning(c.strong,c.lemma)));
    if(_lastQuery!==query||document.getElementById('did-you-mean')!==box)return; // 検索が入れ替わっていたら出さない
    box.textContent='';
    const lab=document.createElement('span');lab.textContent=_tf('search.empty.didYouMean','もしかして：');box.appendChild(lab);
    cands.forEach((c,i)=>{
        const chip=document.createElement('span');chip.className='dym-chip';chip.setAttribute('role','button');chip.tabIndex=0;
        chip.appendChild(document.createTextNode(c.lemma));
        if(meanings[i]){const g=document.createElement('span');g.className='dym-gloss';g.textContent='（'+meanings[i]+'）';chip.appendChild(g);}
        const go=()=>_exampleSearch(c.lemma);
        chip.addEventListener('click',go);
        chip.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go();}});
        box.appendChild(chip);
    });
    box.hidden=false;
}
/* 番号・ギリシャ語レンマ検索の見出し（#45）: 「語名 意味 番号」（例: ἀγαπάω 愛する G25）。
   意味は辞書データの表記をそのまま出す（語義の選択・要約はしない）。JA/ES＝Abbott-Smith【語義】の第1区切り、EN＝gloss-en-senses の第1語義。
   語が一意に決まらない・意味が引けない場合は、引けた部分だけ出す（何も引けなければ従来どおりクエリ文字列のまま＝静寂）。 */
function _asJaMeaning(desc){
    const m=/【語義】([^【]*)/.exec(desc||'');
    if(!m)return '';
    return m[1].replace(/（[^）]*）/g,'').split(/[；。：]/)[0].trim();
}
/* 語義を引く Strong キー。枝番（G987a）・複合番号（575+782）まで含める。数字だけにすると元の番号の別の語の語義が出る（#813）。形が違う値は ''。 */
function _strongKey(strong){const k=String(strong||'').trim().replace(/^(grc:)?G/i,'').replace(/^0+(?=\d)/,'');return /^\d+(?:[a-z]|(?:\+\d+)+)?$/.test(k)?k:'';}
/* Abbott-Smith の行。枝番の行が無いときは、同じ番号の行の見出しがその語自身の場合だけ使う（別の語の説明は出さない。#813）。1つの番号を2語で使う split の番号は、行の見出しの語にはその行を使う（#837）。行の無い別の語（δεκαοκτώ）は、その語だけの説明を使う（#844） */
function _abbottEntry(key,lemma){if(!_abbottDict||!key)return null;if(_abbottSplit[key]&&_abbottSplit[key]===String(lemma||'').normalize('NFC'))return _abbottRows[key];const own=_abbottWords[key+':'+String(lemma||'').normalize('NFC')];if(own)return own;if(_abbottDict[key])return _abbottDict[key];const e=(_abbottRows||_abbottDict)[key.replace(/[a-z]$/,'')];return(e&&_igsdNorm(e.lemma)===_igsdNorm(lemma))?e:null;}
let _enSensesP=null;
function _loadEnSenses(){
    if(!_enSensesP)_enSensesP=fetch('../assets/data/lexicon/gloss-en-senses.json').then(r=>r.ok?r.json():null).catch(()=>null);
    return _enSensesP;
}
/* 辞書データの意味（語義の選択・要約はしない）。JA/ES＝Abbott-Smith【語義】の第1区切り（lemma 一致時のみ）、EN＝gloss-en-senses の第1語義。引けなければ ''。 */
/* #134: SV/ES の見出し語義は、その語の NT トークンのグロス（SV=glossSv、ES=glossEs）の最頻値。無ければ SV は英語の語義へ、ES は英語の語義へ（日本語には落とさない） */
function _tokMostFreqGloss(toks,fn){const gc=new Map();for(const t of toks||[]){const g=fn(t);if(g)gc.set(g,(gc.get(g)||0)+1);}let b='',n=0;for(const[k,v]of gc)if(v>n){b=k;n=v;}return b;}
async function _lemmaMeaning(strong,lemma,toks){
    try{
        if(_svMode()||_esMode()){
            const own=_tokMostFreqGloss(toks,_svMode()?_svGlossText:_esGlossText);
            if(own)return own;
            const key0=_strongKey(strong);
            if(!key0)return '';
            const d0=await _loadEnSenses();const a0=d0&&d0[key0];
            return (Array.isArray(a0)&&a0.length)?String(a0[0]||'').trim():'';
        }
        const num=_strongKey(strong);
        if(!num)return '';
        if(_enMode()){
            const d=await _loadEnSenses();
            const a=d&&(d[num+':'+String(lemma||'').normalize('NFC')]||d[num]);   /* 同じ番号の別の語は、語ごとの意味（#844） */
            return (Array.isArray(a)&&a.length)?String(a[0]||'').trim():'';
        }
        await _loadAbbott();
        const e=_abbottEntry(num,lemma);
        return (e&&_igsdNorm(e.lemma)===_igsdNorm(lemma))?_asJaMeaning(e.description):'';
    }catch(_){return '';}
}
async function _decorateFlatHeading(query,words,qtype){
    if(words.length!==1)return;
    const q=query.trim();
    const isStrongQ=qtype==='strong';
    /* detectQueryType は基本ギリシャ文字だけの語（προελπίζω 等）を 'text' と判定するため、ギリシャ文字の有無で見る（_igsdDecorateGreekQuery と同じ） */
    if(!isStrongQ&&!/[\u0370-\u03FF\u1F00-\u1FFF]/.test(q))return;
    const idxs=isStrongQ?[...searchStrong(ALL_TOKENS,q)]:searchByLemma(q);
    if(!idxs||idxs.length===0)return;
    const nt=idxs.map(gi=>ALL_TOKENS[gi]).filter(t=>t&&t.corpusId!=='LXX'&&t.strong);
    if(nt.length===0)return;
    const nl=_igsdNorm(nt[0].lemma);
    if(nt.some(t=>_igsdNorm(t.lemma)!==nl||t.strong!==nt[0].strong))return; // 一意に決まらない（番号の衝突・複数レンマ）場合は出さない
    const strong=nt[0].strong;
    const meaning=await _lemmaMeaning(strong,nt[0].lemma,nt);
    if(_lastQuery!==query)return; // 検索が入れ替わっていたら付けない
    const el=document.getElementById('result-query-label');
    if(!el||el.textContent!==query)return;
    el.textContent='';
    const lm=document.createElement('span');lm.className='rq-lemma';lm.textContent=nt[0].lemma;el.appendChild(lm);
    if(meaning){el.appendChild(document.createTextNode(' '));const g=document.createElement('span');g.className='rq-gloss';g.textContent=meaning;el.appendChild(g);}
    /* #842：語／意味／番号・新約の件数／LXX・合計 の段組み。番号は件数の1行目の頭に置く */
    const line=document.querySelector('#result-count .result-count-line');
    if(line){
        const sn=document.createElement('span');sn.className='rq-strong';sn.textContent=strong;
        line.prepend(sn,document.createTextNode(_nonJa()?' · ':'・'));
    }
}
/* ギリシャ語の単語クエリ（QA-05）: 日本語クエリ用の語グループ行が無いため、見出し語（result-query-label）を語のページの入口にする
   （#842：結果の上に置いていた「語義で整理済み — 語のページを見る」ボタンは廃止。入口は見出し語の1つ）。
   IGSD で final かつ lemma 一致の語だけ。条件を満たさなければ何も出さない（静寂）。
   用例は検索条件（形態フィルタ等）に左右されないよう、lemma の全ヒット（searchByLemma）を使う。 */
let _igsdGreekOpener=null;
function _igsdDecorateGreekQuery(query,word2,words){
    _igsdGreekOpener=null;
    /* detectQueryType は ό 等（U+03CC 系）だけの語を 'text' と判定するため使わず、ギリシャ文字の有無で見る。
       Strong 番号クエリ（#45）も同じ入口を出す（番号→語の解決結果から語のページへ）。 */
    const isStrongQ=_isStrongQuery(query.trim());
    if(!_layers.lemma||words.length!==1||(!isStrongQ&&!/[\u0370-\u03FF\u1F00-\u1FFF]/.test(query)))return;
    const idxs=isStrongQ?[...searchStrong(ALL_TOKENS,query.trim())]:searchByLemma(query);
    if(!idxs||idxs.length===0)return;
    /* IGSD は新約の語義整理。Strong は NT トークンの値（'G1680'）を使う（LXX 側は '1680'・null 等で表記が揺れる）。 */
    const first=idxs.map(gi=>ALL_TOKENS[gi]).find(t=>t&&t.corpusId!=='LXX'&&t.strong);
    if(!first)return;
    const nl=_igsdNorm(first.lemma);
    for(const gi of idxs){
        const t=ALL_TOKENS[gi];
        if(!t||_igsdNorm(t.lemma)!==nl)return; // 複数の語にまたがる場合は出さない
        if(t.corpusId!=='LXX'&&t.strong!==first.strong)return;
    }
    _igsdLoadIndex().then(idx=>{
        if(!idx)return;
        const e=_igsdEntryFor(idx,first.strong,first.lemma);
        if(!e)return;
        if(_lastQuery!==query||_igsdGreekOpener)return; // 検索が入れ替わっていたら付けない
        const group={lemma:first.lemma,strong:first.strong,hits:idxs.map(gi=>({anchorIdx:gi}))};
        const open=()=>_igsdOpenPage(e,group,[group],query,word2,words,true);
        _igsdGreekOpener={query,open}; // 見出し語を押すと語のページを開く。#842：ボタンの廃止に合わせ、番号検索の見出しも同じにする
        document.getElementById('result-query-label').classList.add('has-word-page');
        if(window.FishGateLink&&!isStrongQ)FishGateLink.onWordOpener(open);   /* #695：ログインから戻ったとき（語のページで押した）は開き直す */
    });
}
/* 語グループ行の「語義で整理済み」バッジと語名リンク（旧 _igsdDecorateBar）は #201 で廃止。
   母語検索の結果から語のページへの導線は lemma タブ（_applyLemmaTab）に一本化した。ギリシャ語・Strong 検索の入口（_igsdDecorateGreekQuery）は従来どおり。 */
/* 開いている語のページを閉じる関数。新しい検索結果の描画前に呼び、前の語のページが残らないようにする。 */
let _igsdCurrentClose=null;
async function _igsdOpenPage(entry,group,groups,query,word2,words,fromGreekQuery,extraHide){
    /* 日本語クエリ: 語グループ行から開く（隠す対象は語グループと分布）。
       ギリシャ語クエリ（QA-05）: 見出し語から開く（隠す対象は見出し・件数・ヒット一覧・分布）。 */
    const ids=fromGreekQuery
        ?['result-header','hits-count','hits-list','dist-panel']
        :['result-header','lemma-groups','lemma-cooc','dist-panel'];
    if(Array.isArray(extraHide))extraHide.forEach(id=>{if(ids.indexOf(id)<0)ids.push(id);});   /* #265：逆引きから開くとき、直前の検索結果の一覧も隠す */
    const targets=ids.map(id=>document.getElementById(id)).filter(Boolean);
    const anchor=fromGreekQuery?document.getElementById('hits-count'):document.getElementById('lemma-groups');
    let page=document.getElementById('igsd-page');
    if(!page){
        page=document.createElement('div');page.id='igsd-page';page.className='igsd-page';
    }
    anchor.parentNode.insertBefore(page,anchor);
    const was=targets.map(el=>el.style.display);
    targets.forEach(el=>{el.style.display='none';});
    page.style.display='block';
    page.innerHTML='<div class="igsd-empty">'+_escH(_tf('search.status.loading','読み込み中…'))+'</div>';
    const close=()=>{
        page.style.display='none';page.innerHTML='';
        targets.forEach((el,i)=>{el.style.display=was[i];});
        if(_igsdCurrentClose===close)_igsdCurrentClose=null;
    };
    _igsdCurrentClose=close;
    const [data,giMap]=await Promise.all([_igsdLoadLemma(entry.strong),_igsdLoadGi()]);
    if(_igsdCurrentClose!==close)return; // 読み込み中に閉じられた・別の語のページに替わった（#201 のタブ切替）なら描かない
    if(!data||!giMap){close();return;} // 取得失敗は静かに従来表示へ戻す
    _igsdRenderPage(page,entry,data,giMap,group,query,word2,words,close);
}
/* 低頻度帯（拡張照合）の出どころ表示。collation／layers を持つデータだけに行を出す（482語など持たないデータでは何も出さない）。 */
function _igsdLayerNts(layers){
    const L=layers||{};
    const names=[_tf('search.word.layerNt','新約')];
    if(L.lxx==='attested')names.push(_tf('search.word.layerLxx','LXX'));
    if(L.fathers==='attested')names.push(_tf('search.word.layerFathers','教父'));
    return names;
}
function _igsdAttestText(layers){
    const names=_igsdLayerNts(layers);
    if(names.length===1)return _tf('search.word.attestedNtOnly','裏づけ：新約のみ');
    return _tf('search.word.attested','裏づけ：{list}',{list:names.join(_nonJa()?' · ':'・')});
}
function _igsdSourceText(data){
    if(!data||data.collation!=='extended')return '';
    const ss=Array.isArray(data.senses)?data.senses:[];
    const ntOnly=ss.length>0&&ss.every(x=>x&&x.layers&&x.layers.lxx==='none'&&x.layers.fathers==='none');
    return ntOnly
        ?_tf('search.word.extendedNtOnly','拡張照合（新約のみ） — LXX・教父に用例がないため、語義は新約の用例のみに基づく')
        :_tf('search.word.extended','拡張照合 — 語義は新約の用例から立て、LXX・教父の用例で裏づけを確認した');
}
function _igsdRenderPage(page,entry,data,giMap,group,query,word2,words,close){
    // 割り当て（globalIdx→"Strong:senseId"）で、検索ツールが既に保持している用例を語義別に振り分ける。
    // 値の Strong が開いている語と一致する場合だけ採用する。
    // 複数割り振り（NTSDB 0.5.0）の値 "Strong:1|2" は候補の集合：候補のどの語義からも引けるよう、各候補の語義に入れる
    // （どれか1つに決めない）。候補として入った件数は語義ごとに数え、注記で示す。
    const bySense=new Map(entry.senses.map(s=>[String(s.id),[]]));
    const candBySense=new Map();
    let unassigned=0;
    const hits=[...group.hits].sort((a,b)=>a.anchorIdx-b.anchorIdx);
    for(const h of hits){
        const v=giMap[String(h.anchorIdx)];
        const sep=typeof v==='string'?v.indexOf(':'):-1;
        const sids=sep>0&&v.slice(0,sep)===entry.strong?v.slice(sep+1).split('|'):null;
        if(sids&&sids.every(x=>bySense.has(x))){
            for(const x of sids){
                bySense.get(x).push(h);
                if(sids.length>1)candBySense.set(x,(candBySense.get(x)||0)+1);
            }
        }
        else unassigned++;
    }
    let filterBook=null;
    const bookNameMap=new Map(FLAT_BOOKS.map(b=>[b.key,b.name]));

    page.innerHTML='';
    const back=document.createElement('button');back.className='igsd-back';
    back.textContent=_tf('search.word.back','← 検索結果に戻る');back.addEventListener('click',close);
    page.appendChild(back);

    const head=document.createElement('div');head.className='igsd-head';
    head.innerHTML=`<span class="igsd-lemma">${_escH(entry.lemma)}</span>
        <span class="igsd-meta">${_escH(entry.strong)}</span>
        <span class="igsd-meta">${_tp('search.word.total','全{n}回（新約）',Number(entry.total),{n:Number(entry.total).toLocaleString()})}</span>`;
    page.appendChild(head);
    if(window.FishGateLink)FishGateLink.decorateWordPage(page,entry);   /* #695：元の箇所で選んでいた語なら「＋ 記録する」（語カード） */
    const _srcTxt=_igsdSourceText(data);
    if(_srcTxt){const src=document.createElement('div');src.className='igsd-source';src.textContent=_srcTxt;page.appendChild(src);
        const gl=document.createElement('div');gl.className='igsd-source';gl.textContent=_tf('search.word.glauxCredit','LXX・教父の裏づけ判定は GLAUx（Alek Keersmaekers, KU Leuven, CC BY-SA 4.0）のコーパスに基づく');page.appendChild(gl);}

    /* 語ページは語義層に専念: 見出し → 語義グループ群 → 出現分布（新約のみ）の順 */
    const sensesWrap=document.createElement('div');
    page.appendChild(sensesWrap);
    const distWrap=document.createElement('div');distWrap.className='dist-panel';
    page.appendChild(distWrap);

    let distExpanded=false; // 9書目以降の開閉状態（再描画しても保持するためクロージャ変数）
    const DIST_FOLD=8;
    const renderDist=()=>{
        const counts=new Map();
        for(const h of hits){
            const tk=ALL_TOKENS[h.anchorIdx]||{};
            if(tk.corpusId==='LXX') continue; // 見出し総数・語義と同じ新約のみ（corpusId が唯一の判定ソース）
            const k=tk.bookKey||'?';
            counts.set(k,(counts.get(k)||0)+1);
        }
        distWrap.innerHTML='<div class="dist-title">'+_escH(_tf('search.dist.title','出現分布（書物別）'))+'</div>';
        if(counts.size<2){return;}
        const sorted=[...counts.entries()].sort((a,b)=>b[1]-a[1]);
        const max=sorted[0][1];
        const list=document.createElement('div');list.className='dist-bar-list';
        (distExpanded?sorted:sorted.slice(0,DIST_FOLD)).forEach(([bk,n])=>{
            const nm=_bookNm(bk,bookNameMap.get(bk)||bk);
            const row=document.createElement('div');row.className='dist-bar-row'+(filterBook===bk?' active':'');
            row.title=_tp('search.dist.rowTitle','{name}：{n}件',n,{name:nm});
            row.innerHTML=`<span class="dist-bar-name">${_escH(nm.length>_distNameMax()?nm.slice(0,_distNameMax())+'…':nm)}</span>
                <div class="dist-bar-track"><div class="dist-bar-fill" style="width:${Math.round(n/max*100)}%"></div></div>
                <span class="dist-bar-count">${n}</span>`;
            row.addEventListener('click',()=>{filterBook=filterBook===bk?null:bk;renderDist();renderSenses();});
            list.appendChild(row);
        });
        distWrap.appendChild(list);
        if(sorted.length>DIST_FOLD){
            const tgl=document.createElement('button');tgl.className='igsd-dist-toggle';
            tgl.setAttribute('aria-expanded',distExpanded?'true':'false');
            tgl.textContent=distExpanded?_tf('search.close','閉じる'):_tp('search.dist.showMore','他 {n} 書物を表示',sorted.length-DIST_FOLD);
            tgl.addEventListener('click',()=>{distExpanded=!distExpanded;renderDist();});
            distWrap.appendChild(tgl);
        }
    };

    const renderSenses=()=>{
        sensesWrap.innerHTML='';
        const defs=new Map((data.senses||[]).map(s=>[String(s.id),s]));
        entry.senses.forEach(s=>{
            const all=bySense.get(String(s.id))||[];
            const list=filterBook?all.filter(h=>(ALL_TOKENS[h.anchorIdx]||{}).bookKey===filterBook):all;
            const sec=document.createElement('div');sec.className='igsd-sense';
            const _ds=defs.get(String(s.id))||{};
            const def=(_svMode()&&_ds.def_sv)||(_enMode()&&_ds.def_en)||(_esMode()&&_ds.def_es)||_ds.def||'';
            /* count は按分（候補の1件を候補数で割って配る）で小数になり得る。表示は小数2桁まで */
            const _nCand=candBySense.get(String(s.id))||0;
            sec.innerHTML=`<div class="igsd-sense-h">${_escH((_svMode()&&s.label_sv)||(_enMode()&&s.label_en)||(_esMode()&&s.label_es)||s.label)}<span class="igsd-sense-count">${_tp('search.count.hits','{n}件',Number(s.count),{n:Number(s.count).toLocaleString(undefined,{maximumFractionDigits:2})})}</span></div>
                ${def?`<div class="igsd-sense-def">${_escH(def)}</div>`:''}
                ${_nCand?`<div class="igsd-sense-attest igsd-sense-cand">${_escH(_tp('search.word.candidates','この語義の用例のうち {n} 件は、複数の語義の候補です（確定した語義ではありません。件数は候補の数で割って数えています）。',_nCand,{n:_nCand.toLocaleString()}))}</div>`:''}
                ${_ds.layers?`<div class="igsd-sense-attest">${_escH(_igsdAttestText(_ds.layers))}</div>`:''}`;
            const wrap=document.createElement('div');sec.appendChild(wrap);
            if(list.length===0){
                wrap.innerHTML='<div class="igsd-empty">'+_escH(_tf('search.word.noExamples','この条件で表示できる用例はありません'))+'</div>';
            }else{
                _renderLgHitSlice(wrap,list,query,word2,0,3,words);
                if(list.length>3){
                    let shown=3;
                    const btn=document.createElement('button');btn.className='lg-more-btn expand-btn expand-btn--block';
                    btn.textContent=_tp('search.btn.showMoreRemaining','さらに表示（残り{n}件）',list.length-shown);
                    btn.addEventListener('click',()=>{
                        _renderLgHitSlice(wrap,list,query,word2,shown,shown+3,words);
                        shown=Math.min(shown+3,list.length);
                        const rem=list.length-shown;
                        if(rem<=0)btn.remove();else btn.textContent=_tp('search.btn.showMoreRemaining','さらに表示（残り{n}件）',rem);
                    });
                    sec.appendChild(btn);
                }
            }
            sensesWrap.appendChild(sec);
        });
        if(unassigned>0){
            const n=document.createElement('div');n.className='igsd-empty';n.style.marginTop='12px';
            n.textContent=_tp('search.word.unassigned','語義の割り当てがない用例 {n} 件は表示していません。',unassigned);
            sensesWrap.appendChild(n);
        }
        const idioms=Array.isArray(data.idioms)?data.idioms:[];
        /* #198: 成句の注記（gloss）は IGSD の日本語注記のみで、他言語の訳は無い（翻訳データは新規に作らない）。
           JA 以外の UI では日本語注記を出さず、ギリシャ語の成句形と参照箇所だけを出す。何も出せない行は作らず、行が無ければセクションごと隠す。 */
        const _idiomJa=!_nonJa();
        const _idiomRows=idioms.filter(i=>i&&(i.form||(_idiomJa&&i.gloss)||(i.refs&&i.refs.length)));
        if(_idiomRows.length>0){
            const sec=document.createElement('div');sec.className='igsd-sense';
            sec.innerHTML='<div class="igsd-sense-h">'+_escH(_tf('search.word.idioms','成句・慣用表現'))+'</div>';
            _idiomRows.forEach(i=>{
                const d=document.createElement('div');d.className='igsd-idiom';
                d.innerHTML=`<span class="igsd-idiom-form">${_escH(i.form||'')}</span>${_idiomJa?_escH(i.gloss||''):''}`
                    +((i.refs&&i.refs.length)?`<span class="igsd-idiom-refs">${_escH(i.refs.join(_tf('search.morph.sep','、')))}</span>`:'');
                sec.appendChild(d);
            });
            sensesWrap.appendChild(sec);
        }
    };
    renderDist();renderSenses();
}

/* ── Book distribution (NT / LXX 2-section) ── */
function _renderBookDist(entries){
    const panel=document.getElementById('dist-panel');
    if(!entries||entries.length===0){panel.style.display='none';return;}

    // ★ corpusId を唯一の corpus 判定ソースとする。bookKey・book名からの推測禁止。
    const ntMap=new Map(),lxxMap=new Map();
    for(const[,{tok}]of entries){
        const key=tok.bookKey||'?';
        if(tok.corpusId==='LXX') lxxMap.set(key,(lxxMap.get(key)||0)+1);
        else                      ntMap.set(key,(ntMap.get(key)||0)+1);
    }
    if(ntMap.size+lxxMap.size<2){panel.style.display='none';return;}

    const bookNameMap=new Map(FLAT_BOOKS.map(b=>[b.key,b.name]));
    const MAX_BARS=8;
    panel.innerHTML='';panel.style.display='block';

    /* 結果画面の分布は既定で閉じ、見出し＋開閉だけ見せる（合計・内訳は result-header 側に出る）。開くと従来のバー一覧。 */
    const toggle=document.createElement('button');toggle.type='button';toggle.className='dist-toggle';
    toggle.setAttribute('aria-expanded','false');
    const panelTitle=document.createElement('span');panelTitle.className='dist-title';
    panelTitle.textContent=_tf('search.dist.title','出現分布（書物別）');
    const chev=document.createElement('span');chev.className='dist-toggle-chev';chev.setAttribute('aria-hidden','true');chev.innerHTML=icon('chevronRight');
    toggle.appendChild(panelTitle);toggle.appendChild(chev);
    panel.appendChild(toggle);
    const body=document.createElement('div');body.className='dist-body';body.hidden=true;
    panel.appendChild(body);
    toggle.addEventListener('click',()=>{
        const open=body.hidden;body.hidden=!open;toggle.setAttribute('aria-expanded',open?'true':'false');
    });

    // activeRow はセクションをまたいで共有（NT行選択中にLXX行を選ぶと自動解除）
    let activeRow=null;

    // セクション描画ヘルパー
    const _buildSection=(countMap,sectionLabel,corpus)=>{
        if(countMap.size===0) return;
        const sectionTotal=[...countMap.values()].reduce((a,b)=>a+b,0);
        const sorted=[...countMap.entries()].sort((a,b)=>b[1]-a[1]);
        const shown=sorted.slice(0,MAX_BARS);
        const rest=sorted.length-MAX_BARS;
        const maxCount=shown[0]?shown[0][1]:1; // セクション内相対スケール

        const sh=document.createElement('div');sh.className='dist-section-title';
        sh.textContent=_tp('search.dist.section','{label}（{n}件）',sectionTotal,{label:sectionLabel,n:sectionTotal.toLocaleString()});
        body.appendChild(sh);

        const list=document.createElement('div');list.className='dist-bar-list';
        shown.forEach(([bookKey,count])=>{
            const pct=Math.round((count/maxCount)*100);
            const bookName=_bookNm(bookKey,bookNameMap.get(bookKey)||bookKey);
            const shortName=bookName.length>_distNameMax()?bookName.slice(0,_distNameMax())+'…':bookName;
            const row=document.createElement('div');row.className='dist-bar-row';
            row.title=_tp('search.dist.rowTitle','{name}：{n}件',count,{name:bookName});
            row.innerHTML=`
                <span class="dist-bar-name">${_escH(shortName)}</span>
                <div class="dist-bar-track"><div class="dist-bar-fill" style="width:${pct}%"></div></div>
                <span class="dist-bar-count">${count}</span>`;
            /* 書範囲フィルタ（#78）：バーのクリック／Enter／Space で、その書だけに結果リストを絞る。再操作で解除。
               NT と LXX は corpusId で区別する（書キーの衝突を避ける）。形態・関係の両方で同じ仕組み。 */
            row.setAttribute('role','button');row.tabIndex=0;row.setAttribute('aria-pressed','false');
            const toggleRow=()=>{
                const words=_lastQuery.split(/\s+/),w2=words[1]||null;
                if(activeRow===row){
                    row.classList.remove('active');row.setAttribute('aria-pressed','false');activeRow=null;
                    _renderHitCards([..._allMergedResults.entries()],words,w2);
                }else{
                    if(activeRow){activeRow.classList.remove('active');activeRow.setAttribute('aria-pressed','false');}
                    row.classList.add('active');row.setAttribute('aria-pressed','true');activeRow=row;
                    const filtered=[..._allMergedResults.entries()].filter(([,e])=>(e.tok.bookKey||'')===bookKey&&((e.tok.corpusId==='LXX')===(corpus==='LXX')));
                    _renderHitCards(filtered,words,w2);
                    /* 件数の見出しを「書名：N件・M節」にし、分布バーの件数と一致させる（解除ボタン付き） */
                    const verses=new Set(filtered.map(([,e])=>`${e.tok.bookKey||'?'}:${e.tok.ch??'?'}:${e.tok.verse??'?'}`)).size;
                    const ce=document.getElementById('hits-count');
                    if(ce){
                        ce.textContent=_tp('search.dist.rowTitle','{name}：{n}件',count,{name:bookName,n:count.toLocaleString()})+' · '+_tp('search.count.verses','{n} 節',verses,{n:verses.toLocaleString()})+' ';
                        const x=document.createElement('button');x.type='button';x.className='dist-filter-clear';
                        x.textContent=_tf('search.dist.filterClear','解除');
                        x.addEventListener('click',e=>{e.stopPropagation();toggleRow();});
                        ce.appendChild(x);
                    }
                }
            };
            row.addEventListener('click',toggleRow);
            row.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggleRow();}});
            list.appendChild(row);
        });
        if(rest>0){
            const more=document.createElement('div');more.className='dist-overflow-note';
            more.textContent=_tp('search.dist.moreNote','他 {n} 書物',rest);list.appendChild(more);
        }
        body.appendChild(list);
    };

    _buildSection(ntMap,_tf('search.dist.nt','新約聖書'),'NT');
    if(ntMap.size>0&&lxxMap.size>0){
        const hr=document.createElement('hr');hr.className='dist-section-divider';
        body.appendChild(hr);
    }
    _buildSection(lxxMap,_tf('search.dist.lxx','旧約ギリシア語訳（LXX）'),'LXX');
}

/* ── UI helpers ── */
/* 分布バーの書名の切り詰め長。JA は従来どおり10字。EN の書名（例 1 Thessalonians）は長いので緩める。 */
function _distNameMax(){return _sLoc()?18:10;}
function _showLoading(msg){
    document.getElementById('state-empty').style.display='none';
    document.getElementById('result-header').classList.remove('visible');
    document.getElementById('result-body').style.display='none';
    document.getElementById('state-loading').style.display='flex';
    if(msg)document.getElementById('loading-label').textContent=msg;
}
function _returnToLobby() {
    document.getElementById('unified-search-input').value = '';
    _lemmaTab = null;   /* #201：ロビーに戻ったら lemma タブの選択は持ち越さない */
    _sqsClearFilters();
    document.getElementById('result-header').classList.remove('visible');
    document.getElementById('result-body').style.display = 'none';
    document.getElementById('state-loading').style.display = 'none';
    const es = document.getElementById('state-empty');
    es.style.display = 'flex';
    es.classList.remove('is-centered');
    /* [T6] 履歴がある場合は Lobby を表示しない */
    document.getElementById('discovery-lobby').hidden = _history.length > 0;
    _renderEmptyStateHistory();
}
function _showEmpty(title,desc){
    document.getElementById('state-loading').style.display='none';
    document.getElementById('result-body').style.display='none';
    const es=document.getElementById('state-empty');
    es.style.display='flex';
    es.classList.add('is-centered');
    // Discovery Lobby を隠してエラーコンテンツを前面へ
    document.getElementById('discovery-lobby').hidden=true;
    const _et=es.querySelector('.empty-title');
    const _ed=es.querySelector('.empty-desc');
    const _eg=es.querySelector('.empty-glyph');
    if(_eg)_eg.style.display='';
    if(_et){_et.style.display='';_et.textContent=title||_tf('search.empty.defaultTitle','語を入力して検索する');}
    if(_ed){_ed.style.display='';_ed.textContent=desc||_tf('search.empty.defaultDesc','有効なレイヤーをONにして検索してください');}
}

/* ロビー状態の検出：#state-empty が表示中で、エラー等の中央寄せ（.is-centered）でないときだけ body.is-lobby。 */
(function(){
    const es = document.getElementById('state-empty');
    if (!es) return;
    const sync = () => document.body.classList.toggle('is-lobby',
        es.style.display !== 'none' && !es.classList.contains('is-centered'));
    sync();
    new MutationObserver(sync).observe(es, { attributes: true, attributeFilter: ['style', 'class'] });
})();

/* ============================================================
   init
   ============================================================ */
function init(){
    _renderStaticIcons();
    _renderGenreTabs();
    _initSuggest();
    _initMorphChips();
    // 品詞チップは常時表示。近接距離は複数語入力時だけ表示する。
    _updateSearchControls();
    Object.keys(_layers).forEach(k=>_syncLayerUI(k));
    BookMaster.attachWarningPanel(document.getElementById('fetch-warning-panel'));
    // Start data loading（全書物の索引化が完了するまで unifiedSearch はブロックされる）
    _ensureFullIndex().then(()=>{
        _buildAndExposeLemmaIndex();
        _buildAndExposeMorphIndex();
    });
    _watchIndexProgress();
    // Initial prox slider
    onProxSlider(currentDist);
    // パターン検索プリセット（Phase 3・失敗しても既存UIに影響なし）
    _loadSearchPatterns();
    // 概念定義（Phase 4-1・失敗しても既存検索に影響なし）
    _loadSearchConcepts();
    // 検索履歴を localStorage から復元（UX-4-2）
    _loadHistory();
}
/* ============================================================
   Morph filter — checkbox chip UI
   ============================================================ */

/* Morph tag definitions */
const MORPH_POS = [
    {code:'N',jp:'名詞',help:'人・物・事など'},
    {code:'V',jp:'動詞',help:'動作・状態'},
    {code:'A',jp:'形容詞',help:'性質・状態'},
    {code:'R',jp:'関係代名詞',help:'前の名詞などを説明'},
    {code:'T',jp:'冠詞',help:'名詞を特定する'},
    {code:'P',jp:'代名詞',help:'名詞の代わり'},
    {code:'D',jp:'指示代名詞',help:'これ・それなど'},
    {code:'ADV',jp:'副詞',help:'動詞などを詳しく説明'},
    {code:'PREP',jp:'前置詞',help:'語と語の関係を示す'},
    {code:'CONJ',jp:'接続詞',help:'語句・文をつなぐ'},
    {code:'PRT',jp:'添語',help:'意味や働きを添える語'},
    {code:'X',jp:'その他',help:'ほかの分類'},
];
const MORPH_CASE = [
    {code:'N',jp:'主格',help:'主語など'},
    {code:'G',jp:'属格',help:'「〜の」など'},
    {code:'D',jp:'与格',help:'「〜に」など'},
    {code:'A',jp:'対格',help:'目的語など'},
    {code:'V',jp:'呼格',help:'呼びかけ'},
];
const MORPH_NUM = [
    {code:'S',jp:'単数',help:'1人・1つ'},
    {code:'P',jp:'複数',help:'複数の人・物'},
];
const MORPH_GEN = [
    {code:'M',jp:'男性',help:'文法上の男性形'},
    {code:'F',jp:'女性',help:'文法上の女性形'},
    {code:'N',jp:'中性',help:'文法上の中性形'},
];
const MORPH_TENSE = [
    {code:'P',jp:'現在',help:'継続・進行など'},
    {code:'I',jp:'未完了',help:'過去の継続・反復'},
    {code:'F',jp:'未来',help:'未来の動作・状態'},
    {code:'A',jp:'アオリスト',help:'動作をひとまとまりに捉える'},
    {code:'R',jp:'完了',help:'結果が続く状態'},   /* NT データの実コード（#88）。LXX の X は照合時に R へ読み替える */
    {code:'L',jp:'過去完了',help:'過去の時点での結果状態'},
];
const MORPH_VOICE = [
    {code:'A',jp:'能動',help:'主語が動作をする'},
    {code:'M',jp:'中動',help:'主語が動作に関わる'},
    {code:'P',jp:'受動',help:'主語が動作を受ける'},
];
const MORPH_MOOD = [
    {code:'I',jp:'直説法',help:'事実・現実として述べる'},
    {code:'S',jp:'接続法',help:'目的・可能性などを表す'},
    {code:'O',jp:'希求法',help:'願い・可能性などを表す'},
    {code:'M',jp:'命令法',help:'命令・勧めを表す'},
    {code:'N',jp:'不定詞',help:'「〜すること」などを表す'},
    {code:'P',jp:'分詞',help:'動詞と形容詞の性質をもつ'},
];

/* 選択肢の日本語（jp / help）は上の定義が現行値。表示時に search.morph.opt.<slot>.<code> /
   search.morph.help.<slot>.<code> で引く（JA・辞書の無い言語は従来の日本語のまま）。 */
/* #115: 辞書側の完了・過去完了のキーは tense.X／tense.Y だが、選択肢のコードは R／L（#88）。EN／ES では key が合わず日本語に落ちる既存の不整合（RELATED として別件。ここでは直さない）。
   SV では日本語を漏らさないため、SV の場合に限りコードを辞書側のキーへ読み替える。 */
function _morphKeyCode(slot,item){return (_svMode()&&slot==='tense')?({R:'X',L:'Y'}[item.code]||item.code):item.code;}
function _morphJp(slot,item){return _tf('search.morph.opt.'+slot+'.'+_morphKeyCode(slot,item),item.jp);}
function _morphHelp(slot,item){return _tf('search.morph.help.'+slot+'.'+_morphKeyCode(slot,item),item.help||'');}

/* State: selected values per slot */
const _morphSel = {pos:new Set(),case:new Set(),num:new Set(),gen:new Set(),tense:new Set(),voice:new Set(),mood:new Set()};
/* 軸ごとの否定（表示「以外」、#216）#79／#87：true の軸は「選択した値以外」に一致させる。値が空の間は検索に効かないが、ON のまま保持する。
   否定は「その軸を持つトークンの中での補集合」。その軸を持たないトークン（例：動詞の格）は否定にマッチしない（凍結仕様 決定3）。 */
const _morphNeg = {pos:false,case:false,num:false,gen:false,tense:false,voice:false,mood:false};

/* Build pattern string from selections — returns null if nothing selected */
function _getMorphFilterPattern(){
    if(_morphSel.pos.size===0&&_morphSel.case.size===0&&_morphSel.num.size===0&&
       _morphSel.gen.size===0&&_morphSel.tense.size===0&&_morphSel.voice.size===0&&
       _morphSel.mood.size===0) return null;
    // Return structured selection object for matching
    return {
        pos:  _morphSel.pos.size>0  ? new Set(_morphSel.pos)  : null,
        case: _morphSel.case.size>0 ? new Set(_morphSel.case) : null,
        num:  _morphSel.num.size>0  ? new Set(_morphSel.num)  : null,
        gen:  _morphSel.gen.size>0  ? new Set(_morphSel.gen)  : null,
        tense:_morphSel.tense.size>0? new Set(_morphSel.tense): null,
        voice:_morphSel.voice.size>0? new Set(_morphSel.voice): null,
        mood: _morphSel.mood.size>0 ? new Set(_morphSel.mood) : null,
        neg:  Object.assign({}, _morphNeg),
    };
}

/*
 * Morph tag format (NT/LXX Robinson-Pierpont style):
 *   N-NSM  = Noun, Nominative, Singular, Masculine
 *   V-PAI-3S = Verb, Present, Active, Indicative, 3rd, Singular
 *   A-NSM  = Adjective...
 *   T-NSM  = Article...
 * Parts: [POS]-[case][num][gen] for nominals
 *        [POS]-[tense][voice][mood][-person][num] for verbals
 */
/* NT 短縮タグの読み取り規則（#89）。_morphMatchesPattern / _morphMatchesPatternVerbose / _morphRejectReason の
   3関数はすべてここを通して読む（読み方を3関数で一致させるための単一の正本）。
     動詞:   parts[1] 先頭の数字（活用種別。例 V-2AAI-3S の 2）を読み飛ばしてから 時制・態・法。
             数は従来どおり parts[2] の末尾1文字。
             分詞（法 P）は parts[2] が 格・数・性（例 V-PAP-NSM）なので、先頭＝格・2文字目＝数・3文字目＝性 として読み、
             participle:true を付ける。人称は返さない（#93）。
     名詞類: parts[1] 先頭の人称数字（例 P-1GP の 1）を読み飛ばし、後続を 格・数・性 として読む。
             所有代名詞 S は人称数字の次に所有者の数が入る（例 S-1SDSF＝1人称・所有者単数・与格単数女性）ので、
             その1文字も読み飛ばす（bible_data の分解フィールドで確認済み）。
             人称数字の後に何も無いタグ（例 P-3FS 型で後続が無いもの）は 格・数・性 を持たないものとして null を返す。
   値が null の軸は、その軸を指定した検索（否定を含む）で一致させない（素通ししない）。 */
function _ntMorphFields(morphTag){
    const parts = String(morphTag||'').split('-');
    const pos = parts[0] || '';
    const seg = parts[1] || '';
    if(pos === 'V'){
        const tvm = seg.replace(/^[0-9]/, '');
        const pn  = parts[2] || '';
        if(tvm[2] === 'P'){   /* 分詞（#93）: parts[2] = 格・数・性 */
            return { pos, verbal:true, participle:true,
                     tense: tvm[0]||'', voice: tvm[1]||'', mood: 'P',
                     person: '', case: pn[0]||'', num: pn[1]||'', gen: pn[2]||'' };
        }
        return { pos, verbal:true,
                 tense: tvm[0]||'', voice: tvm[1]||'', mood: tvm[2]||'',
                 person: pn.length>=2 ? pn[0] : '',
                 num: pn.length>0 ? pn[pn.length-1] : '' };
    }
    if(/^[123]/.test(seg)){
        const rest = seg.slice(pos==='S' ? 2 : 1);
        if(!rest) return { pos, verbal:false, person:seg[0], case:null, num:null, gen:null };
        return { pos, verbal:false, person:seg[0], case:rest[0]||'', num:rest[1]||'', gen:rest[2]||'' };
    }
    return { pos, verbal:false, person:'', case:seg[0]||'', num:seg[1]||'', gen:seg[2]||'' };
}

/* [DIAG] morphTag の全フィールドをフィルターと比較し、1行ずつログ用文字列を返す */
function _morphMatchesPatternVerbose(morphTag, pattern) {
    const f        = _ntMorphFields(morphTag);   /* #89: 3関数共通の読み取り規則 */
    const posCode  = f.pos;
    const isVerbal = f.verbal;
    const lines    = [];
    let passed     = true;

    const row = (field, tokenVal, filterSet) => {
        const fStr = filterSet ? '{' + [...filterSet].join('|') + '}' : '(指定なし)';
        if (!filterSet) {
            lines.push('  ' + field.padEnd(8) + '  "' + tokenVal + '"  filter=' + fStr + '  → skip（チェックなし）');
            return true;
        }
        const ok = tokenVal != null && filterSet.has(tokenVal);
        const verdict = ok ? 'true  ✓' : 'FALSE ✗  ← ここで除外';
        lines.push('  ' + field.padEnd(8) + '  "' + tokenVal + '" ∈ ' + fStr + '  → ' + verdict);
        if (!ok) passed = false;
        return ok;
    };

    row('pos', posCode, pattern.pos);

    if (isVerbal) {
        const t = f.tense, v = f.voice, m = f.mood;
        const personRaw = f.person || '(なし)';
        const numRaw    = f.num    || '(なし)';

        row('tense',  t,        pattern.tense);
        row('voice',  v,        pattern.voice);
        row('mood',   m,        pattern.mood);
        if (f.participle) {   /* #93: 分詞は 格・数・性 を持つ */
            row('case', f.case, pattern.case);
            row('num',  f.num,  pattern.num);
            row('gen',  f.gen,  pattern.gen);
        } else {
        lines.push('  ' + 'person'.padEnd(8) + '  "' + personRaw
            + '"  filter=(スロットなし・_morphSel に person 未定義)  → skip（チェックなし）');
        row('num',    numRaw,   pattern.num);
        }
    } else {
        const c = f.case, n = f.num, g = f.gen;
        row('case', c, pattern.case);
        row('num',  n, pattern.num);
        row('gen',  g, pattern.gen);
    }

    lines.push('  ' + '→ 判定'.padEnd(8) + '  ' +
        (passed ? 'true  — 一致（保持）' : 'false — 不一致（除外）'));
    return { passed, log: lines.join('\n') };
}

/* [DIAG] morph フィルター除外理由を返す。一致する場合は null を返す */
function _morphRejectReason(morphTag, pattern) {
    if (!morphTag || !pattern) return null;
    const f = _ntMorphFields(morphTag);   /* #89: 3関数共通の読み取り規則 */
    const posCode = f.pos;
    if (pattern.pos && !pattern.pos.has(posCode))
        return { field: 'pos', tokenVal: posCode, filterVals: [...pattern.pos], morphTag };
    const slots = f.participle ? [['tense','tense'],['voice','voice'],['mood','mood'],['case','case'],['num','num'],['gen','gen']]   /* #93 */
                : f.verbal ? [['tense','tense'],['voice','voice'],['mood','mood'],['num','num']]
                           : [['case','case'],['num','num'],['gen','gen']];
    for (const [slot, key] of slots) {
        const val = f[key];
        if (pattern[slot] && (val == null || !pattern[slot].has(val)))
            return { field: slot, tokenVal: val == null ? '' : val, filterVals: [...pattern[slot]], morphTag };
    }
    return null;
}

/* QA-04: LXX の morph は 10桁の位置タグ（例 VBI-AAI3S- / N2--NSM--- / RA--NSM---）で、
   NT の短縮タグ（V-PAI-3S）とは別体系。NT 用の split('-') で読むと法・時制・態が読めず
   素通し（fail-open）していた。位置の意味（bible_data 全 LXX トークンで確認済み）:
     0 品詞 / 1-3 活用・語幹などの分類（フィルタ対象外）
     動詞(V): 4 時制・5 態・6 法・7 人称（分詞は格）・8 数・9 （分詞は性）
     それ以外: 4 格・5 数・6 性
   フィルタのチップが使う NT 側コード（時制 P/I/F/A/R/L、態 A/M/P、法 I/S/O/M/N/P、格 N/G/D/A/V …）へ
   読み替えて同じ判定にかける。読み替えは決定的な対応のみ（LXX の法 D＝命令法 → M）。
   対応が無いもの（数詞 M・間投詞 I・疑問代名詞 RI）は品詞フィルタに一致しない（NT の I- と同様）。 */
const _LXX_POS_TO_CHIP = {N:'N',V:'V',A:'A',RA:'T',RR:'R',RP:'P',RD:'D',RX:'X',C:'CONJ',P:'PREP',D:'ADV',X:'PRT'};
/* 軸ごとの一致判定（#79）：否定の軸は「選択値以外」で一致。選択が無い軸は呼ばれない（pattern[slot] が null） */
/* 否定条件（#79）：その軸を持たないトークンは否定にマッチしない。nominal 軸＝case/gen、verbal 軸＝tense/voice/mood。 */
function _mmNegAxisFail(pattern, slots){
    if(!pattern.neg) return false;
    for(const k of slots){ if(pattern[k] && pattern.neg[k]) return true; }
    return false;
}
function _mmOk(pattern, slot, val){
    const has = pattern[slot].has(val);
    return (pattern.neg && pattern.neg[slot]) ? !has : has;
}
/* LXX 位置タグ → NT 側コードへの読み替え（#90 で共通化）。形態フィルタ（_lxxMorphMatchesPattern）と
   パターン検索のデコード（_morphFieldFromTag）の両方がここを通して読む（読み替え規則の単一の正本）。
   解読不能（10桁でない）は null。値が '-' の位置はどのコードにも一致しない。
   分詞（法 P）は 7 格・8 数・9 性、それ以外の動詞は 7 人称・8 数。 */
function _lxxMorphFields(tag){
    const t = String(tag||'');
    if(t.length!==10) return null;
    const lead = t[0];
    const pos = _LXX_POS_TO_CHIP[lead==='R' ? t.slice(0,2) : lead] || '';
    if(lead==='V'){
        const mood  = t[6]==='D' ? 'M' : t[6];   /* LXX の D＝命令法 → NT コード M */
        const tense = t[4]==='X' ? 'R' : (t[4]==='Y' ? 'L' : t[4]);   /* LXX の X＝完了・Y＝過去完了 → NT コード R・L（#88） */
        const part  = mood==='P';
        return { pos, verbal:true, tense, voice:t[5], mood, num:t[8],
                 person: part ? '' : t[7], case: part ? t[7] : '', gen: part ? t[9] : '' };
    }
    return { pos, verbal:false, person:'', case:t[4], num:t[5], gen:t[6] };
}
function _lxxMorphMatchesPattern(tag, pattern){
    const f = _lxxMorphFields(tag);
    if(!f) return false;             /* 解読不能は一致扱いにしない（素通ししない） */
    if(pattern.pos && !_mmOk(pattern,'pos',f.pos)) return false;
    if(f.verbal){
        /* 定形動詞は格・性を持たない（従来どおり：否定指定では不一致）。分詞（法 P）は格・性を持つので値で判定する（#97。NT 側 #93 の LXX 版） */
        const part = f.mood==='P';
        if(!part && _mmNegAxisFail(pattern,['case','gen'])) return false;
        if(pattern.tense && !_mmOk(pattern,'tense',f.tense)) return false;
        if(pattern.voice && !_mmOk(pattern,'voice',f.voice)) return false;
        if(pattern.mood  && !_mmOk(pattern,'mood',f.mood))   return false;
        if(part){
            if(pattern.case && !_mmOk(pattern,'case',f.case)) return false;
            if(pattern.gen  && !_mmOk(pattern,'gen',f.gen))   return false;
        }
        if(pattern.num   && !_mmOk(pattern,'num',f.num))     return false;
    } else {
        if(_mmNegAxisFail(pattern,['tense','voice','mood'])) return false;
        if(pattern.case && !_mmOk(pattern,'case',f.case)) return false;
        if(pattern.num  && !_mmOk(pattern,'num',f.num))   return false;
        if(pattern.gen  && !_mmOk(pattern,'gen',f.gen))   return false;
    }
    return true;
}
function _morphMatchesPattern(morphTag, pattern, corpusId){
    if(!morphTag||!pattern) return true;
    if(corpusId==='LXX') return _lxxMorphMatchesPattern(morphTag, pattern);
    const f = _ntMorphFields(morphTag);   /* #89: 3関数共通の読み取り規則 */
    /* 値が null の軸（人称数字だけの名詞類タグの格・数・性）は、指定された時点で不一致（否定でも一致させない） */
    const ok = (slot, val) => val != null && _mmOk(pattern, slot, val);

    // POS check
    if(pattern.pos && !_mmOk(pattern,'pos',f.pos)) return false;

    if(!f.verbal){
        if(_mmNegAxisFail(pattern,['tense','voice','mood'])) return false;
        // Nominal: parts[1] = ([person])CaseNumGen (e.g. "NSM" / "1GP")
        if(pattern.case && !ok('case',f.case)) return false;
        if(pattern.num  && !ok('num', f.num))  return false;
        if(pattern.gen  && !ok('gen', f.gen))  return false;
    } else {
        /* 定形動詞は格・性を持たない（従来どおり：否定指定では不一致）。分詞は格・性を持つので値で判定する（#93） */
        if(!f.participle && _mmNegAxisFail(pattern,['case','gen'])) return false;
        // Verbal: parts[1] = ([活用種別])TenseVoiceMood (e.g. "PAI" / "2AAI"), parts[2] = PersonNum or Num（分詞は CaseNumGen）
        if(pattern.tense && !ok('tense',f.tense)) return false;
        if(pattern.voice && !ok('voice',f.voice)) return false;
        if(pattern.mood  && !ok('mood', f.mood))  return false;
        if(f.participle){
            if(pattern.case && !ok('case',f.case)) return false;
            if(pattern.gen  && !ok('gen', f.gen))  return false;
        }
        if(pattern.num   && !ok('num',  f.num))   return false;
    }
    return true;
}

/* 否定トグルの表示と「≠」表示を同期（#79／#87）。Not は軸の状態として保持し、値が空でも自動解除しない。 */
function _morphRefreshNeg(slot){
    const t=document.querySelector('.morph-neg-toggle[data-slot="'+slot+'"]');
    if(t){
        t.classList.toggle('selected',_morphNeg[slot]);
        t.setAttribute('aria-pressed',_morphNeg[slot]?'true':'false');
        t.textContent=_tf('search.morph.neg','以外');
    }
    const el=document.getElementById('morph-chips-'+slot); if(!el) return;
    el.querySelectorAll('.morph-chip').forEach(c=>{
        const lab=c.querySelector('.morph-chip-label'); if(!lab) return;
        const base=lab.dataset.base!=null?lab.dataset.base:(lab.dataset.base=lab.textContent);
        lab.textContent=(_morphNeg[slot]&&c.classList.contains('selected')?'≠ ':'')+base;
    });
}
function _toggleMorphNeg(slot){
    _morphNeg[slot]=!_morphNeg[slot];
    _morphRefreshNeg(slot);
    if(!_layers.morph){_layers.morph=true;_syncLayerUI('morph');}
    _updateMorphSubSections();
    _updateMorphClearBtn();
    _morphPcReflect();
}
/* Render a chip group */
function _renderMorphChips(containerId, items, slot){
    const el = document.getElementById(containerId);
    el.innerHTML='';
    el.classList.add('morph-chip-group', 'morph-chip-group-' + slot);
    setTimeout(()=>_morphRefreshNeg(slot),0);
    items.forEach((item)=>{
        const code=item.code, jp=_escH(_morphJp(slot,item)), help=_escH(_morphHelp(slot,item));
        const chip = document.createElement('button');
        chip.type='button';
        chip.className='morph-chip'+(_morphSel[slot].has(code)?' selected':'');
        chip.innerHTML=`<span class="morph-chip-label">${jp}</span><span class="morph-chip-help">${help || ''}</span>`;
        chip.setAttribute('aria-pressed',_morphSel[slot].has(code)?'true':'false');
        chip.addEventListener('click',()=>{
            if(_morphSel[slot].has(code)) _morphSel[slot].delete(code);
            else _morphSel[slot].add(code);
            chip.classList.toggle('selected',_morphSel[slot].has(code));
            chip.setAttribute('aria-pressed',_morphSel[slot].has(code)?'true':'false');
            _morphRefreshNeg(slot);

            // 条件チップを選んだら文法レイヤーも有効化し、検索に反映される状態にする。
            // 最後の条件を解除してもレイヤー自体は維持し、ユーザーが明示的に切り替えられるようにする。
            if (!_layers.morph) {
                _layers.morph = true;
                _syncLayerUI('morph');
            }
            _updateMorphSubSections();
            _updateMorphClearBtn();
            _morphPcReflect();
        });
        el.appendChild(chip);
    });
}

let _morphOpenSection = null;
function _setMorphBoxExpanded(open){
    ['morph-box-btn','morph-tab-btn'].forEach(id=>{const b=document.getElementById(id);if(b)b.setAttribute('aria-expanded',open?'true':'false');});
}
function _closeMorphFilters(){
    const panel=document.getElementById('morph-sub'), toggle=document.getElementById('morph-panel-toggle');
    if(panel) panel.classList.remove('is-open');
    if(toggle) toggle.setAttribute('aria-expanded','false');
    _setMorphBoxExpanded(false);
    _morphOpenSection=null; _updateMorphAccordionUI();
}
function _toggleMorphFilters(forceOpen){
    const panel=document.getElementById('morph-sub'), toggle=document.getElementById('morph-panel-toggle');
    if(!panel||!toggle) return;
    const mobile=window.matchMedia('(max-width: 700px)').matches;
    const open=typeof forceOpen==='boolean'?forceOpen:!document.body.classList.contains('morph-filter-open');
    if(mobile){
        document.body.classList.toggle('morph-filter-open',open);
        panel.classList.toggle('is-open',open);
        toggle.setAttribute('aria-expanded',open?'true':'false');
        _setMorphBoxExpanded(open);
        if(!open) _morphOpenSection=null;
        _updateMorphAccordionUI();
        return;
    }
    panel.classList.toggle('is-open',open); toggle.setAttribute('aria-expanded',open?'true':'false');
    _setMorphBoxExpanded(open);
    if(!open) _morphOpenSection=null;
    _updateMorphAccordionUI();
}
/* PC：浮きカードの外側クリック・Esc で閉じる（モバイルのシートは従来どおり背景・× で閉じる） */
document.addEventListener('mousedown',function(e){
    if(window.matchMedia('(max-width: 700px)').matches) return;
    const panel=document.getElementById('morph-sub');
    if(!panel||!panel.classList.contains('is-open')) return;
    if(e.target.closest&&(e.target.closest('#morph-sub')||e.target.closest('#morph-box-btn'))) return;
    _toggleMorphFilters(false);
});
document.addEventListener('keydown',function(e){
    if(e.key!=='Escape'||window.matchMedia('(max-width: 700px)').matches) return;
    const panel=document.getElementById('morph-sub');
    if(panel&&panel.classList.contains('is-open')){ _toggleMorphFilters(false); const b=document.getElementById('morph-box-btn'); if(b) b.focus(); }
});
/* PC：検索済みなら条件変更を即反映（ロビー・未検索では何もしない。モバイルは従来どおり反映しない） */
let _morphReflectTimer=null;
function _morphPcReflect(){
    if(window.matchMedia('(max-width: 700px)').matches) return;
    clearTimeout(_morphReflectTimer);
    _morphReflectTimer=setTimeout(function(){
        const inp=document.getElementById('unified-search-input');
        if(_lastQuery && inp && inp.value.trim()===_lastQuery && !document.body.classList.contains('is-lobby')) unifiedSearch();
    },200);
}
/* 「文法で絞り込む」のボタン：窓の中（PC・スマホ幅のロビー）と、スマホ幅の結果画面のタブの行の右端（#842。以前の右下の丸ボタンの移し先）。
   どちらを出すかは CSS が決める（同時には出ない）。ここでは選択数と、入力の有無だけを同じ値でそろえる */
function _syncMorphFilterBtns(){
    const filters=document.getElementById('search-filters');
    const hasQuery=!!filters&&filters.classList.contains('has-query');
    const total=[...Object.values(_morphSel)].reduce((sum,set)=>sum+set.size,0);
    ['morph-box-btn','morph-tab-btn'].forEach(id=>{
        const b=document.getElementById(id);
        if(!b) return;
        b.classList.toggle('has-query',hasQuery);
        b.classList.toggle('has-selection',total>0);
        const c=b.querySelector('.morph-box-count');
        if(c) c.textContent=total>9?'9+':String(total);
    });
}
function _closeMorphFilterSheet(){ _toggleMorphFilters(false); }
/* #802：幅が 700px の境をまたいだら、開いている面（スマホ幅のシート・PC の浮きカード）を閉じる（画面の回転など）。 */
window.matchMedia('(max-width: 700px)').addEventListener('change',function(){
    document.body.classList.remove('morph-filter-open');
    _closeMorphFilters();
});
function _toggleMorphSection(slot){
    const section=document.querySelector('.morph-section[data-slot="'+slot+'"]');
    if(!section||section.style.display==='none') return;
    _morphOpenSection=_morphOpenSection===slot?null:slot;
    _updateMorphAccordionUI();
}
function _updateMorphAccordionUI(){
    const labels={pos:MORPH_POS,mood:MORPH_MOOD,tense:MORPH_TENSE,voice:MORPH_VOICE,case:MORPH_CASE,num:MORPH_NUM,gen:MORPH_GEN};
    Object.keys(labels).forEach(slot=>{
        const section=document.querySelector('.morph-section[data-slot="'+slot+'"]');
        if(!section) return;
        const open=_morphOpenSection===slot && section.style.display!=='none';
        section.classList.toggle('is-open',open);
        const btn=section.querySelector('.morph-section-toggle');
        _morphRefreshNeg(slot);
        if(btn) btn.setAttribute('aria-expanded',open?'true':'false');
        const summary=document.getElementById('morph-summary-'+slot);
        if(summary) {const vals=[..._morphSel[slot]].map(code=>(function(){const it=labels[slot].find(item=>item.code===code);return it?_morphJp(slot,it):undefined;})()).filter(Boolean).join(_tf('search.morph.sep','、'));
            summary.textContent=(_morphNeg[slot]&&_morphSel[slot].size>0)?_tf('search.morph.negPrefix','')+vals+_tf('search.morph.negSuffix','以外'):vals;}
    });
    const total=[...Object.values(_morphSel)].reduce((s,set)=>s+set.size,0);
    const count=document.getElementById('morph-panel-count');
    if(count) count.textContent=total?_tf('search.morph.selected','{n}条件選択中',{n:total}):'';
    _syncMorphFilterBtns();
    const hint=document.getElementById('morph-hint-text');
    if(hint) hint.textContent=total?_tf('search.morph.hintSome','選択した条件を組み合わせて検索できます'):_tf('search.morph.hintNone','カテゴリを開いて条件を選択');
}
/* Show/hide sub-sections based on selected POS */
function _updateMorphSubSections(){
    const sel=_morphNeg.pos?new Set():_morphSel.pos;   /* 品詞を否定しているときは、どの品詞の軸も出す（#79） */
    const hasNominal=sel.size===0||[...sel].some(p=>['N','A','T','R','P','D'].includes(p));
    const hasVerbal=sel.size===0||[...sel].some(p=>p==='V');
    const show=(id,val)=>{const el=document.getElementById(id);if(el)el.style.display=val?'':'none';};
    show('morph-sec-pos',true); show('morph-sec-case',hasNominal); show('morph-sec-num',true);
    show('morph-sec-gen',hasNominal); show('morph-sec-tense',hasVerbal); show('morph-sec-voice',hasVerbal); show('morph-sec-mood',hasVerbal);
    const active=document.querySelector('.morph-section[data-slot="'+_morphOpenSection+'"]');
    if(active&&active.style.display==='none') _morphOpenSection=null;
    _updateMorphAccordionUI();
}

function _updateMorphClearBtn(){
    const total=[...Object.values(_morphSel)].reduce((s,set)=>s+set.size,0);
    document.getElementById('morph-clear-btn').classList.toggle('visible',total>0);
    _updateMorphAccordionUI();
}

function _morphClearAll(){
    Object.values(_morphSel).forEach(s=>s.clear());
    Object.keys(_morphNeg).forEach(k=>{_morphNeg[k]=false;});
    ['pos','case','num','gen','tense','voice','mood'].forEach(slot=>{
        document.querySelectorAll(`#morph-chips-${slot} .morph-chip`).forEach(c=>{
            c.classList.remove('selected');
            c.setAttribute('aria-pressed','false');
        });
    });
    ['pos','case','num','gen','tense','voice','mood'].forEach(_morphRefreshNeg);
    _morphOpenSection=null;
    _updateMorphSubSections();
    _updateMorphClearBtn();
    _morphPcReflect();
}

function _initMorphChips(){
    _renderMorphChips('morph-chips-pos',   MORPH_POS,   'pos');
    _renderMorphChips('morph-chips-case',  MORPH_CASE,  'case');
    _renderMorphChips('morph-chips-num',   MORPH_NUM,   'num');
    _renderMorphChips('morph-chips-gen',   MORPH_GEN,   'gen');
    _renderMorphChips('morph-chips-tense', MORPH_TENSE, 'tense');
    _renderMorphChips('morph-chips-voice', MORPH_VOICE, 'voice');
    _renderMorphChips('morph-chips-mood',  MORPH_MOOD,  'mood');
    _updateMorphSubSections();
    _updateMorphAccordionUI();
}

/* ============================================================
   Advanced panel toggle (詳細オプション開閉)
   ============================================================ */
function _toggleAdvanced(){
    const panel = document.getElementById('s-advanced-panel');
    const btn   = document.getElementById('s-advanced-toggle');
    if(!panel||!btn) return;
    const isOpen = panel.classList.contains('open');
    panel.classList.toggle('open', !isOpen);
    panel.setAttribute('aria-hidden', isOpen ? 'true' : 'false');
    btn.classList.toggle('open', !isOpen);
    btn.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
}

/* ============================================================
   Mobile panel toggle (廃止 — 検索パネルは常時表示)
   ============================================================ */
function _toggleMobilePanel(){ /* no-op: FAB廃止 */ }
function _closeMobilePanel(){ /* no-op: ドロワー廃止 */ }

/* ============================================================
   Scroll-aware sticky header (ミニ検索バー)
   ============================================================ */
(function(){
    let ticking = false;
    window.addEventListener('scroll', function(){
        if(ticking) return;
        ticking = true;
        requestAnimationFrame(function(){
            const header = document.getElementById('s-header');
            const mini   = document.getElementById('s-mini-search');
            if(!header) { ticking=false; return; }
            const scrolled = window.scrollY > 100;
            header.classList.toggle('scrolled', scrolled);
            document.body.classList.toggle('is-scrolled', scrolled);
            if(mini){
                const inp = document.getElementById('unified-search-input');
                const val = inp ? inp.value.trim() : '';
                mini.textContent = val ? _tf('search.header.miniSearching','「{q}」を検索中',{q:val}) : _tf('search.header.miniIdle','検索する');
            }
            ticking = false;
        });
    }, { passive: true });
})();

init();

/* 共起パネル（モバイル）の開閉（#70）。見出しを開閉ボタンとして扱うのは ≤700px のときだけ。 */
(function(){
    const t=document.querySelector('.cooc-title'),c=t&&t.closest('.cooc-col');
    if(!t||!c)return;
    const mq=window.matchMedia('(max-width: 700px)');
    const sync=()=>{
        if(mq.matches){t.setAttribute('role','button');t.tabIndex=0;t.setAttribute('aria-expanded',c.classList.contains('is-open')?'true':'false');}
        else{t.removeAttribute('role');t.removeAttribute('tabindex');t.removeAttribute('aria-expanded');}
    };
    const toggle=()=>{if(!mq.matches)return;const o=c.classList.toggle('is-open');t.setAttribute('aria-expanded',o?'true':'false');};
    t.addEventListener('click',toggle);
    t.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle();}});
    if(mq.addEventListener)mq.addEventListener('change',sync);
    sync();
})();

/* ============================================================
   SYNTAX PATTERN SEARCH — similar-syntax-search.html から統合
   ============================================================ */

/* SYN_NT_BOOKS / SYN_BOOK_JP / SYN_BOOK_GROUPS は books.json（book-master.js）由来。
   applyBookMaster() が BookMaster.load() 完了後に実値で埋める。 */
const SYN_PAGE_SIZE = 50;

function cleanText(e) {
    return (e.word||e.normalized||e.text||'').replace(/[.,:;·⸀⸁⸂⸃⌈⌉]/g,'').trim();
}

/* NT書物・章数（オンデマンド解析で使用）。books.json 由来、applyBookMaster() が埋める。 */
let _synAnalyzerInstance = null, _synAnalyzerLoading = null;

class SyntaxIndexCache {
    #cache = new Map(); #loading = new Map();
    async get(syntaxId) {
        if (this.#cache.has(syntaxId)) return this.#cache.get(syntaxId);
        if (this.#loading.has(syntaxId)) return this.#loading.get(syntaxId);
        /* syntax-index/{id}.json は事前生成キャッシュであり、未生成は想定された
           フォールバック経路（_synAnalyzeOnDemand で原資料から再計算する）。
           genuine なデータ取得失敗ではないため __failedFetches には積まないが、
           「サイレント化」にはしない — console.info で必ず追跡可能にする。 */
        const pr = fetch(`../syntax-index/${syntaxId}.json`)
            .then(r => {
                if (r.ok) return r.json();
                console.info('[syntax-index] cache miss (HTTP '+r.status+'), falling back to on-demand:', syntaxId);
                return null;
            })
            .catch(err => { console.info('[syntax-index] cache fetch error, falling back to on-demand:', syntaxId, err); return null; })
            .then(async data => data != null ? data : _synAnalyzeOnDemand(syntaxId))
            .then(hits => {
                const arr = Array.isArray(hits) ? hits : [];
                this.#cache.set(syntaxId, arr); this.#loading.delete(syntaxId);
                return arr;
            });
        this.#loading.set(syntaxId, pr);
        return pr;
    }
}
const _synCache = new SyntaxIndexCache();

/* ── SyntaxAnalyzer オンデマンドロード ── */
async function _synEnsureAnalyzer() {
    if (_synAnalyzerInstance) return _synAnalyzerInstance;
    if (_synAnalyzerLoading) return _synAnalyzerLoading;
    _synAnalyzerLoading = (async () => {
        const [registry] = await Promise.all([
            _synRegistryData
                ? Promise.resolve(_synRegistryData)
                : BookMaster.fetchJSON('../assets/data/syntax-registry.json')
                    .then(d => { _synRegistryData = d; return d; }),
            typeof SyntaxAnalyzer !== 'undefined'
                ? Promise.resolve()
                : new Promise((res, rej) => {
                    const s = document.createElement('script');
                    s.src = '../core/syntax-analyzer.js';
                    s.onload = res;
                    s.onerror = () => rej(new Error('core/syntax-analyzer.js 読み込み失敗'));
                    document.head.appendChild(s);
                }),
        ]);
        _synAnalyzerInstance = new SyntaxAnalyzer(registry || _synRegistryData);
        _synAnalyzerLoading = null;
        return _synAnalyzerInstance;
    })();
    return _synAnalyzerLoading;
}

/* ── ブラウザ内オンデマンド解析（syntax-index/*.json 未生成時のフォールバック） ── */
async function _synAnalyzeOnDemand(syntaxId) {
    const statusEl = document.getElementById('syn-status');
    let analyzer;
    try {
        analyzer = await _synEnsureAnalyzer();
    } catch (e) {
        if (statusEl) statusEl.textContent = _tf('search.syn.loadFailed','SyntaxAnalyzer の読み込みに失敗しました');
        return [];
    }

    const hits = [];
    const tasks = [];
    for (const b of _SYN_NT_CHAPTERS)
        for (let c = 1; c <= b.ch; c++) tasks.push({ key: b.key, ch: c });

    const BATCH = 8;
    let done = 0;
    for (let i = 0; i < tasks.length; i += BATCH) {
        const slice = tasks.slice(i, i + BATCH);
        const results = await Promise.allSettled(
            slice.map(async t => ({ ...t, tokens: (await BookMaster.fetchJSON(await BookMaster.pathFor(t.key, t.ch))) || [] }))
        );
        for (const r of results) {
            if (r.status !== 'fulfilled') { done++; continue; }
            const { key, ch, tokens } = r.value;
            if (!Array.isArray(tokens) || !tokens.length) { done++; continue; }

            const bookOrder = _SYN_BOOK_ORDER[key] || 99;
            const verseMap = new Map();
            for (const t of tokens) {
                const vk = String(t.verse);
                if (!verseMap.has(vk)) verseMap.set(vk, []);
                verseMap.get(vk).push(t);
            }
            for (const [vStr, vTokens] of verseMap) {
                for (let ti = 0; ti < vTokens.length; ti++) {
                    const token = vTokens[ti];
                    try {
                        const out = analyzer.analyze({ target: token, tokens: vTokens, targetIdx: ti });
                        if (!out?.candidates?.length) continue;
                        const c0 = out.candidates[0];
                        if (c0.id !== syntaxId || c0.confidence < 0.3 || c0.status !== 'active') continue;
                        const chN = parseInt(ch), vN = parseInt(vStr);
                        hits.push({
                            bookKey: key, chapter: chN, verse: vN,
                            globalIdx: token.globalIdx,
                            word: _synCleanText(token),
                            lemma: (token.lemma || '').trim(),
                            confidence: parseFloat(c0.confidence.toFixed(4)),
                            status: c0.status,
                            sortKey: bookOrder * 1_000_000 + chN * 1000 + vN,
                        });
                    } catch { /* skip */ }
                }
            }
            done++;
        }
        if (statusEl) statusEl.textContent = _tf('search.syn.progress','解析中… {done}/{total} 章 ({pct}%)',{done:done,total:tasks.length,pct:Math.round(done/tasks.length*100)});
    }
    if (statusEl) statusEl.textContent = '';
    return hits;
}

let _synAllHits = [], _synFiltered = [], _synDisplayed = 0;
let _synSortOrder = 'canonical', _synConfMin = 0.30, _synIncludeStub = false;
let _synVerseCache = new Map(), _synRegistryData = null;

function _synBuildRefLabel(bookKey, ch, verse) { return _refLabel(_bookNm(bookKey, SYN_BOOK_JP[bookKey]||bookKey), ch, verse, ' '); }
function _synConfClass(c) { return c>=0.75?'high':c>=0.55?'medium':'low'; }
function _synCleanText(e) { return (e.word||e.normalized||e.text||'').replace(/[.,:;·⸀⸁⸂⸃⌈⌉]/g,'').trim(); }
function _synResolveBooks() {
    const b = new Set();
    SYN_BOOK_GROUPS.forEach(g => { if (_synEnabledGroups.has(g.key)) g.books.forEach(k => b.add(k)); });
    return b;
}

function _synApplyFilters() {
    const books = _synResolveBooks();
    _synIncludeStub = document.getElementById('syn-stub-toggle').checked;
    _synConfMin = parseFloat(document.getElementById('syn-conf-slider').value) / 100;
    _synFiltered = _synAllHits.filter(h =>
        h.confidence >= _synConfMin && (_synIncludeStub || h.status === 'active') && books.has(h.bookKey)
    );
    _synFiltered = _synSortHits(_synFiltered, _synSortOrder);
    _synDisplayed = 0;
    _synRenderResults(true);
}
function _synSortHits(hits, order) {
    if (order === 'confidence_desc') return [...hits].sort((a,b) => b.confidence - a.confidence);
    if (order === 'book_frequency') {
        const freq = {};
        hits.forEach(h => { freq[h.bookKey] = (freq[h.bookKey]||0) + 1; });
        return [...hits].sort((a,b) => (freq[b.bookKey]-freq[a.bookKey]) || (a.sortKey-b.sortKey));
    }
    return [...hits].sort((a,b) => a.sortKey - b.sortKey);
}
function _synSetSort(order, btn) {
    _synSortOrder = order;
    document.querySelectorAll('#syntax-panel .sort-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    _synApplyFilters();
}
function _synOnConfSlider(el) {
    document.getElementById('syn-conf-value-label').textContent = `${el.value}%`;
    _synApplyFilters();
}
function _synToggleGroup(key) {
    if (_synEnabledGroups.has(key)) { if (_synEnabledGroups.size <= 1) return; _synEnabledGroups.delete(key); }
    else _synEnabledGroups.add(key);
    document.querySelectorAll('#syn-book-chips .filter-chip-toggle').forEach(c => {
        const on = _synEnabledGroups.has(c.dataset.group);
        c.classList.toggle('on', on);
        c.classList.toggle('off', !on);
        const dot = c.querySelector('.filter-chip-dot');
        if (dot) renderIcon(dot, on ? 'check' : null);
    });
    _synApplyFilters();
}

function _synRenderResults(reset) {
    const list = document.getElementById('syn-results-list');
    const status = document.getElementById('syn-status');
    const more = document.getElementById('syn-load-more');
    if (reset) { list.innerHTML = ''; _synDisplayed = 0; }
    if (_synFiltered.length === 0) {
        list.innerHTML = `<div class="empty"><div class="empty-icon">ζητεῖτε</div>${_tf('search.syn.noResults','結果が見つかりません')}<br>${_tf('search.syn.noResultsHint','フィルタ条件を変更してください')}</div>`;
        more.style.display = 'none';
        status.textContent = _tp('search.count.hits','{n} 件',0);
        _synSetCount(0);
        return;
    }
    const page = _synFiltered.slice(_synDisplayed, _synDisplayed + SYN_PAGE_SIZE);
    const hasMore = _synDisplayed + SYN_PAGE_SIZE < _synFiltered.length;
    if (reset && _synSortOrder === 'canonical') _synRenderByBook(list, page);
    else page.forEach(h => list.appendChild(_synBuildCard(h)));
    _synDisplayed += page.length;
    status.textContent = _tf('search.syn.shownOf','{total} 件中 {n} 件表示',{total:_synFiltered.length,n:_synDisplayed});
    more.style.display = hasMore ? 'flex' : 'none';
    _synSetCount(_synFiltered.length);
}
function _synRenderByBook(container, page) {
    let curBook = null;
    for (const hit of page) {
        if (curBook !== hit.bookKey) {
            curBook = hit.bookKey;
            const cnt = page.filter(x => x.bookKey === curBook).length;
            const h = document.createElement('div');
            h.className = 'book-heading';
            h.innerHTML = `<span class="book-heading-name">${_escH(_bookNm(curBook, SYN_BOOK_JP[curBook]||curBook))}</span><span class="book-heading-count">${cnt}</span>`;
            container.appendChild(h);
        }
        container.appendChild(_synBuildCard(hit));
    }
}
function _synLoadMore() {
    const page = _synFiltered.slice(_synDisplayed, _synDisplayed + SYN_PAGE_SIZE);
    const list = document.getElementById('syn-results-list');
    page.forEach(h => list.appendChild(_synBuildCard(h)));
    _synDisplayed += page.length;
    document.getElementById('syn-load-more').style.display = _synDisplayed < _synFiltered.length ? 'flex' : 'none';
    document.getElementById('syn-status').textContent = _tf('search.syn.shownOf','{total} 件中 {n} 件表示',{total:_synFiltered.length,n:_synDisplayed});
}
function _synSetCount(n) {
    const el = document.getElementById('syn-count');
    el.textContent = _tp('search.count.hits','{n} 件',n); el.style.display = n > 0 ? 'inline-block' : 'none';
}

function _synBuildCard(hit, ctxPrefix) {
    const card = document.createElement('div');
    card.className = 'syn-card app-card app-card--press';
    // ビルドスクリプトは tokenIdx ではなく globalIdx を出力する
    Object.assign(card.dataset, { bookKey:hit.bookKey, chapter:hit.chapter, verse:hit.verse, globalIdx:hit.globalIdx, word:hit.word });
    if (ctxPrefix) card.dataset.ctxPrefix = ctxPrefix;   /* #202：統語タブのカードは別接頭辞（現行パネルのカードと id が衝突しない） */
    const ref = _synBuildRefLabel(hit.bookKey, hit.chapter, hit.verse);
    const pct = Math.round(hit.confidence * 100);
    const cls = _synConfClass(hit.confidence);
    const ctxId = `${ctxPrefix || 'syn-ctx'}-${hit.bookKey}-${hit.chapter}-${hit.verse}-${hit.globalIdx}`;
    card.innerHTML = `
        <div class="app-card-head" onclick="_synToggleCard(this.parentElement)">
            <span class="app-card-ref">${_escH(ref)}</span>
            <span class="app-card-word">${_escH(hit.word)}</span>
            <span class="app-card-meta"><span class="result-conf ${cls}">${pct}%</span></span>
            <span class="app-card-arrow">›</span>
        </div>
        <div class="app-card-body">
            <div class="result-lemma">${_tf('search.syn.lemma','レンマ:')} <span style="font-family:'Gentium Plus',serif;">${_escH(hit.lemma)}</span></div>
            <div class="ctx-loading" id="${_escH(ctxId)}">${_tf('search.syn.expanding','展開中…')}</div>
        </div>`;
    return card;
}
function _synToggleCard(card) {
    const wasOpen = card.classList.contains('open');
    card.classList.toggle('open');
    if (!wasOpen) _synLoadContext(card);
}
async function _synLoadContext(card) {
    const { bookKey, chapter, verse, globalIdx, word } = card.dataset;
    const ctxId = `${card.dataset.ctxPrefix || 'syn-ctx'}-${bookKey}-${chapter}-${verse}-${globalIdx}`;
    const ctxEl = document.getElementById(ctxId);
    if (!ctxEl) return;
    const cacheKey = `${bookKey}-${chapter}`;
    let tokens = _synVerseCache.get(cacheKey);
    if (!tokens) {
        const data = await BookMaster.fetchJSON(await BookMaster.pathFor(bookKey, parseInt(chapter)));
        tokens = Array.isArray(data) ? data : [];
        _synVerseCache.set(cacheKey, tokens);
    }
    // ref 形式: "MAT 1:1!1" — chapter/verse フィールドで絞り込む
    const vt = tokens.filter(t => String(t.chapter) === String(chapter) && String(t.verse) === String(verse));
    let html = '';
    if (vt.length > 0) {
        html = `<div class="context-snippet">${vt.map(t => {
            const w = _synCleanText(t);
            const isHit = String(t.globalIdx) === String(globalIdx);
            return `<span class="snippet-token${isHit?' hit':''}">${_escH(w)}</span>`;
        }).join('')}</div>`;
    } else {
        html = `<div class="result-ja result-ja-empty">${_tf('search.syn.noVerse','（節データ未取得）')}</div>`;
    }
    ctxEl.outerHTML = html;
}

function _synRenderBookChips() {
    const container = document.getElementById('syn-book-chips');
    container.innerHTML = SYN_BOOK_GROUPS.map(g =>
        `<div class="filter-chip-toggle on" data-group="${_escH(g.key)}">
            <div class="filter-chip-dot">${icon('check')}</div>${_escH(_tf('search.group.'+g.key,g.label))}
        </div>`
    ).join('');
    if (!container._synListenerAdded) {
        container.addEventListener('click', e => {
            const chip = e.target.closest('[data-group]');
            if (chip) _synToggleGroup(chip.dataset.group);
        });
        container._synListenerAdded = true;
    }
}

async function _synLoadRegistry() {
    _synRegistryData = await BookMaster.fetchJSON('../assets/data/syntax-registry.json');
}
function _synGetTypeDef(id) {
    if (!_synRegistryData) return null;
    for (const cat of Object.values(_synRegistryData.categories || {}))
        for (const sc of (cat.subcategories || []))
            for (const t of (sc.types || []))
                if (t.id === id) return t;
    return null;
}

async function _synInit(syntaxId) {
    document.getElementById('syntax-panel').style.display = 'block';
    await ensureBookMasterApplied(); // SYN_BOOK_GROUPS 等が埋まってからチップを描く
    _synRenderBookChips();
    document.getElementById('syn-label').textContent = _tf('search.status.loading','読み込み中…');

    // registry とインデックス取得を並列実行
    const [, hits] = await Promise.all([_synLoadRegistry(), _synCache.get(syntaxId)]);
    _synAllHits = Array.isArray(hits) ? hits : [];

    const typeDef = _synGetTypeDef(syntaxId);
    if (typeDef) {
        document.getElementById('syn-label').textContent = (_svMode() && typeDef.label_sv) || (_enMode() && typeDef.label_en) || (_esMode() && typeDef.label_es) || typeDef.label_ja || syntaxId; /* #104: UI 言語の見出し（無ければ従来の label_ja） */
        document.getElementById('syn-sublabel').textContent = '';
    }

    if (_synAllHits.length === 0) {
        document.getElementById('syn-results-list').innerHTML =
            `<div class="empty"><div class="empty-icon">ζητεῖτε</div>${_tf('search.syn.noResults','結果が見つかりません')}<br>
            <small style="color:var(--text-hint);">${_tf('search.syn.indexMissing','{file} が見つかりません',{file:'syntax-index/'+_escH(syntaxId)+'.json'})}</small></div>`;
        document.getElementById('syn-status').textContent = _tp('search.count.hits','{n} 件',0);
        return;
    }
    _synApplyFilters();
}

/* ═══════════════ 統語タブ（#202）═══════════════
   統語＝語が担う名前のある構文パターン。初期画面は「対象の語が担う構文パターンの一覧」（タイプ別・件数降順）。
   - 出すのはレジストリ（syntax-registry.json）の active なタイプだけ。関係・形態データから構文を作らない。
   - 解析はブラウザ内オンデマンド（現行パネルと同じ SyntaxAnalyzer・同じ採用条件：第1候補・確信度 30% 以上・active）。
     目標 lemma の出現章だけを解析し、結果は lemma 単位でセッション内にキャッシュする（（クエリ×lemma）の集計はキャッシュからの再計算）。
   - 件数は用例（解析ヒット）の数。現行パネルでそのタイプを開いたときの、その lemma のヒット数と一致する。
   - 「タイプから探す」とタイプ先の「新約全体で見る」は現行 #syntax-panel（_synInit）をそのまま開く。 */
var _SYN_TAB_CONF = 0.30;     /* 現行パネルの既定しきい値（_synConfMin の初期値）に揃える */
var _SYN_TAB_PAGE = 20;
var _synTabSeq = 0;           /* 非同期（解析・描画）の取り違え防止 */
var _synTabView = null;       /* 'list'｜'catalog'｜'panel'｜null（統語タブの面が無い） */
var _synTabPrev = null;       /* panel の「戻る」先 */
var _synTabDeepPending = false;   /* ?syntax_id= の深いリンク：最初の検索描画で一覧に上書きしない */
var _synLemmaCache = new Map();   /* lemma → [{typeId, bookKey, chapter, verse, globalIdx, word, lemma, confidence, sortKey}] */
var _synTypeIndex = null;     /* id → {type, cat, sub}（active のタイプだけ） */

function _synTabEl(id) { return document.getElementById(id); }
function _synTabTypeLabel(t) { return (_svMode() && t.label_sv) || (_enMode() && t.label_en) || (_esMode() && t.label_es) || t.label_ja || t.id; }
function _synTabTypeDesc(t) { return (_svMode() && t.description_sv) || (_enMode() && t.description_en) || (_esMode() && t.description_es) || t.description_ja || ''; }
function _synTabCatLabel(c) { return (_svMode() && c.label_sv) || (_enMode() && c.label_en) || (_esMode() && c.label_es) || c.label_ja || ''; }
function _synTabGroupLabel(g) { return (_enMode() && g.group_label_en) || (_esMode() && g.group_label_es) || g.group_label_ja || ''; }
async function _synTabEnsureRegistry() {
    if (!_synRegistryData) await _synLoadRegistry();
    if (_synTypeIndex || !_synRegistryData) return;
    const idx = new Map();
    for (const cat of Object.values(_synRegistryData.categories || {}))
        for (const sc of (cat.subcategories || []))
            for (const t of (sc.types || []))
                if (t.status === 'active') idx.set(t.id, { type: t, cat, sub: sc });
    _synTypeIndex = idx;
}

/* 面の出し入れ */
function _synTabSetBar(backShown, browseShown) {
    const b = _synTabEl('syn-tab-back'), c = _synTabEl('syn-tab-browse');
    if (b) b.hidden = !backShown;
    if (c) c.hidden = !browseShown;
}
function _synTabHasList() { return !!(_lastQuery && _allMergedResults && _allMergedResults.size > 0); }
function _synTabShow() { const t = _synTabEl('syn-tab'); if (t) t.hidden = false; }
function _synTabHidePanel() { const p = _synTabEl('syntax-panel'); if (p) p.style.display = 'none'; }
/* 統語以外のジャンルへ移ったとき：統語タブの面を畳む（従来表示を統語タブから開いていたなら、それも閉じる） */
function _synTabLeaveSync() {
    if (_genreTab === 'syn') return;
    const t = _synTabEl('syn-tab');
    if (t && !t.hidden) t.hidden = true;
    if (_synTabView === 'panel') _synTabHidePanel();
    _synTabView = null;
    ++_synTabSeq;
}
/* 検索の描画直後：統語タブなら結果本体を一覧に替える。0 件はふつうの 0 件表示のまま */
function _synTabAfterSearch() {
    if (_genreTab !== 'syn') { _synTabLeaveSync(); return; }
    const rb = _synTabEl('result-body');
    if (!_allMergedResults || _allMergedResults.size === 0) { const t = _synTabEl('syn-tab'); if (t) t.hidden = true; _synTabView = null; return; }
    if (rb) rb.style.display = 'none';
    _synTabShow();
    if (_synTabDeepPending && _synTabView === 'panel') { _synTabDeepPending = false; _synTabSetBar(true, false); return; }
    _synTabDeepPending = false;
    _synTabRender();
}

/* 対象の語：lemma タブ選択中はその lemma、無ければ（「すべて」・ギリシャ語／Strong／形の検索）結果の新約の lemma 全て */
function _synTabTargets() {
    const ctx = _lemmaTabCtx;
    if (_lemmaTab && ctx && ctx.groups.some(g => g.lemma === _lemmaTab)) return [_lemmaTab];
    const set = new Set();
    if (_allMergedResults) for (const [, e] of _allMergedResults) {
        const t = e && e.tok;
        if (t && t.corpusId !== 'LXX' && t.lemma) set.add(t.lemma);
    }
    return [...set];
}

/* 目標 lemma の出現章だけを解析する。結果は lemma ごとにキャッシュ。古い呼び出し（seq 不一致）は途中で捨てる（キャッシュしない） */
async function _synTabEnsureLemmas(lemmas, seq, onProgress) {
    const need = lemmas.filter(l => !_synLemmaCache.has(l));
    if (!need.length) return true;
    await ensureBookMasterApplied();
    await _ensureFullIndex();
    const analyzer = await _synEnsureAnalyzer();
    const needSet = new Set(need);
    const chapters = new Map();
    for (const l of need) {
        for (const gi of (window.lemmaIndex && window.lemmaIndex.get(normalizeGreek(l))) || []) {
            const tok = ALL_TOKENS[gi];
            if (!tok || tok.corpusId === 'LXX' || tok.lemma !== l || !tok.bookKey || tok.ch == null) continue;
            chapters.set(tok.bookKey + '|' + Number(tok.ch), { key: tok.bookKey, ch: Number(tok.ch) });
        }
    }
    const found = new Map(need.map(l => [l, []]));
    const tasks = [...chapters.values()];
    const BATCH = 8;
    let done = 0;
    for (let i = 0; i < tasks.length; i += BATCH) {
        if (seq !== _synTabSeq) return false;
        const results = await Promise.allSettled(tasks.slice(i, i + BATCH).map(async t => {
            const ck = `${t.key}-${t.ch}`;
            let tokens = _synVerseCache.get(ck);
            if (!tokens) {
                const data = await BookMaster.fetchJSON(await BookMaster.pathFor(t.key, t.ch));
                tokens = Array.isArray(data) ? data : [];
                if (tokens.length) _synVerseCache.set(ck, tokens);
            }
            return { ...t, tokens };
        }));
        for (const r of results) {
            done++;
            if (r.status !== 'fulfilled') continue;
            const { key, ch, tokens } = r.value;
            if (!tokens.length) continue;
            const bookOrder = _SYN_BOOK_ORDER[key] || 99;
            const verseMap = new Map();
            for (const t of tokens) {
                const vk = String(t.verse);
                if (!verseMap.has(vk)) verseMap.set(vk, []);
                verseMap.get(vk).push(t);
            }
            for (const [vStr, vTokens] of verseMap) {
                for (let ti = 0; ti < vTokens.length; ti++) {
                    const token = vTokens[ti];
                    const lem = (token.lemma || '').trim();
                    if (!needSet.has(lem)) continue;   /* 担い手トークンの lemma が目標 lemma のものだけを解析する */
                    try {
                        const out = analyzer.analyze({ target: token, tokens: vTokens, targetIdx: ti });
                        if (!out?.candidates?.length) continue;
                        const c0 = out.candidates[0];
                        if (c0.confidence < _SYN_TAB_CONF || c0.status !== 'active') continue;
                        const chN = parseInt(ch), vN = parseInt(vStr);
                        found.get(lem).push({
                            typeId: c0.id, bookKey: key, chapter: chN, verse: vN, globalIdx: token.globalIdx,
                            word: _synCleanText(token), lemma: lem,
                            confidence: parseFloat(c0.confidence.toFixed(4)), status: c0.status,
                            sortKey: bookOrder * 1_000_000 + chN * 1000 + vN,
                        });
                    } catch { /* skip */ }
                }
            }
        }
        if (onProgress) onProgress(done, tasks.length);
    }
    if (seq !== _synTabSeq) return false;
    for (const [l, arr] of found) _synLemmaCache.set(l, arr);
    return true;
}

function _synTabHeading(lemmas) {
    const h = document.createElement('div');
    const title = document.createElement('h2');
    title.className = 'syn-tab-title';
    const label = lemmas.length > 0 && lemmas.length <= 3 ? lemmas.join('・') : _tf('search.synTab.allLemmas', '結果の全語');
    const tpl = _tf('search.synTab.heading', '{lemma} が担う構文パターン', { lemma: '\u0000' }).split('\u0000');
    title.appendChild(document.createTextNode(tpl[0] || ''));
    const lm = document.createElement('span'); lm.className = 'syn-tab-lemma'; lm.textContent = label;
    if (lemmas.length > 0 && lemmas.length <= 3) lm.lang = 'grc';
    title.appendChild(lm);
    title.appendChild(document.createTextNode(tpl.slice(1).join('')));
    h.appendChild(title);
    const sc = document.createElement('div'); sc.className = 'syn-tab-scope';
    sc.textContent = _tf('search.synTab.scope', '新約聖書のみ・確信度 {pct}% 以上で集計', { pct: Math.round(_SYN_TAB_CONF * 100) });
    h.appendChild(sc);
    return h;
}

/* 初期画面：対象の語が担う構文パターンの一覧 */
async function _synTabRender() {
    const seq = ++_synTabSeq;
    const body = _synTabEl('syn-tab-body');
    if (!body) return;
    _synTabView = 'list';
    _synTabHidePanel();
    _synTabSetBar(false, true);
    body.textContent = '';
    const lemmas = _synTabTargets();
    if (!lemmas.length) {
        const e = document.createElement('div'); e.className = 'syn-tab-empty';
        e.textContent = _tf('search.synTab.noTarget', 'この検索には、解析できる新約聖書の語がありません。');
        body.appendChild(e);
        return;
    }
    body.appendChild(_synTabHeading(lemmas));
    const status = document.createElement('div'); status.className = 'syn-tab-status'; status.setAttribute('role', 'status');
    status.textContent = _tf('search.status.loading', '読み込み中…');
    body.appendChild(status);
    let ok = false;
    try {
        await _synTabEnsureRegistry();
        ok = await _synTabEnsureLemmas(lemmas, seq, (d, t) => {
            if (seq === _synTabSeq) status.textContent = _tf('search.synTab.analyzing', '解析中… {done}/{total} 章', { done: d, total: t });
        });
    } catch (e) {
        console.warn('[syn-tab] analysis failed', e);
        if (seq === _synTabSeq) status.textContent = _tf('search.synTab.failed', '構文解析器の読み込みに失敗しました');
        return;
    }
    if (!ok || seq !== _synTabSeq) return;
    status.remove();
    /* lemma 横断の集計（キャッシュからの再計算） */
    const byType = new Map();
    for (const l of lemmas) for (const h of (_synLemmaCache.get(l) || [])) {
        if (!_synTypeIndex.has(h.typeId)) continue;   /* レジストリの active なタイプだけ */
        if (!byType.has(h.typeId)) byType.set(h.typeId, []);
        byType.get(h.typeId).push(h);
    }
    if (byType.size === 0) {
        const e = document.createElement('div'); e.className = 'syn-tab-empty';
        e.appendChild(document.createTextNode(_tf('search.synTab.none', '{lemma} は、新約聖書で名前のある構文を担っている用例が見つかりませんでした。', { lemma: lemmas.length <= 3 ? lemmas.join('・') : _tf('search.synTab.allLemmas', '結果の全語') }) + ' '));
        const b = document.createElement('button'); b.type = 'button';
        b.textContent = _tf('search.synTab.browse', 'タイプから探す ›');
        b.addEventListener('click', _synTabOpenCatalog);
        e.appendChild(document.createElement('br'));
        e.appendChild(document.createTextNode(_tf('search.synTab.noneHint', 'タイプから探すで、構文のタイプを自分で選べます。') + ' '));
        e.appendChild(b);
        body.appendChild(e);
        return;
    }
    const order = [..._synTypeIndex.keys()];
    const rows = [...byType.entries()].sort((a, b) => (b[1].length - a[1].length) || (order.indexOf(a[0]) - order.indexOf(b[0])));
    const list = document.createElement('div'); list.className = 'syn-type-list';
    for (const [typeId, hits] of rows) list.appendChild(_synTabBuildRow(typeId, hits));
    body.appendChild(list);
}

function _synTabBuildRow(typeId, hits) {
    const { type, cat } = _synTypeIndex.get(typeId);
    const row = document.createElement('div'); row.className = 'syn-type-row'; row.dataset.typeId = typeId;
    const head = document.createElement('button'); head.type = 'button'; head.className = 'syn-type-head'; head.setAttribute('aria-expanded', 'false');
    const lab = document.createElement('span'); lab.className = 'syn-type-label'; lab.textContent = _synTabTypeLabel(type);
    const cc = document.createElement('span'); cc.className = 'syn-type-cat'; cc.textContent = _synTabCatLabel(cat);
    const ct = document.createElement('span'); ct.className = 'syn-type-count'; ct.textContent = _tp('search.synTab.count', '{n} 件', hits.length, { n: hits.length.toLocaleString() });
    const ar = document.createElement('span'); ar.className = 'syn-type-arrow'; ar.setAttribute('aria-hidden', 'true'); ar.textContent = '›';
    head.append(lab, cc, ct, ar);
    row.appendChild(head);
    const desc = _synTabTypeDesc(type);
    if (desc) { const d = document.createElement('div'); d.className = 'syn-type-desc'; d.textContent = desc; row.appendChild(d); }
    const box = document.createElement('div'); box.className = 'syn-type-hits'; row.appendChild(box);
    let built = false;
    head.addEventListener('click', () => {
        const open = !row.classList.contains('open');
        row.classList.toggle('open', open);
        head.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open && !built) { built = true; _synTabFillHits(box, typeId, [...hits].sort((a, b) => a.sortKey - b.sortKey)); }
    });
    return row;
}
function _synTabFillHits(box, typeId, hits) {
    const all = document.createElement('button'); all.type = 'button'; all.className = 'syn-type-open-all';
    all.textContent = _tf('search.synTab.openType', 'このタイプを新約全体で見る ›');
    all.addEventListener('click', () => _synTabOpenType(typeId));
    box.appendChild(all);
    const cards = document.createElement('div'); box.appendChild(cards);
    const more = document.createElement('button'); more.type = 'button'; more.className = 'load-more-btn';
    more.textContent = _tf('search.synTab.more', 'さらに表示');
    let shown = 0;
    const next = () => {
        for (const h of hits.slice(shown, shown + _SYN_TAB_PAGE)) {
            const card = _synBuildCard(h, 'syn-tctx');
            const a = document.createElement('a'); a.className = 'syn-hit-read';
            a.href = `index.html?book=${encodeURIComponent(h.bookKey)}&ch=${Number(h.chapter)}&verse=${encodeURIComponent(String(h.verse))}`;   /* 節への導線（検索結果の「本文で読む」と同じ形） */
            a.textContent = _tf('search.card.read', '本文で読む');
            card.querySelector('.app-card-body').appendChild(a);
            cards.appendChild(card);
        }
        shown = Math.min(hits.length, shown + _SYN_TAB_PAGE);
        more.style.display = shown < hits.length ? 'flex' : 'none';
    };
    more.addEventListener('click', next);
    box.appendChild(more);
    next();
}

/* 二次導線：タイプから探す（レジストリのカテゴリ→タイプのカタログ） */
async function _synTabOpenCatalog() {
    const seq = ++_synTabSeq;
    const body = _synTabEl('syn-tab-body');
    if (!body) return;
    _synTabShow();
    _synTabView = 'catalog';
    _synTabHidePanel();
    _synTabSetBar(_synTabHasList(), false);
    body.textContent = '';
    const h = document.createElement('h2'); h.className = 'syn-tab-title'; h.textContent = _tf('search.synTab.browseTitle', 'タイプから探す');
    const hint = document.createElement('div'); hint.className = 'syn-tab-scope'; hint.textContent = _tf('search.synTab.catalogHint', 'タイプを選ぶと、新約全体の用例をフィルタつきで見られます。');
    body.append(h, hint);
    try { await _synTabEnsureRegistry(); } catch (e) { console.warn('[syn-tab] registry failed', e); return; }
    if (seq !== _synTabSeq || !_synRegistryData) return;
    for (const cat of Object.values(_synRegistryData.categories || {})) {
        const groups = (cat.subcategories || []).map(sc => ({ sc, types: (sc.types || []).filter(t => t.status === 'active') })).filter(g => g.types.length);
        if (!groups.length) continue;
        const det = document.createElement('details'); det.className = 'syn-cat';
        const sum = document.createElement('summary'); sum.className = 'syn-cat-title'; sum.textContent = _synTabCatLabel(cat);
        det.appendChild(sum);
        for (const { sc, types } of groups) {
            const gl = _synTabGroupLabel(sc);
            if (gl) { const g = document.createElement('div'); g.className = 'syn-cat-group'; g.textContent = gl; det.appendChild(g); }
            for (const t of types) {
                const b = document.createElement('button'); b.type = 'button'; b.className = 'syn-cat-type';
                const l = document.createElement('div'); l.className = 'syn-type-label'; l.textContent = _synTabTypeLabel(t);
                b.appendChild(l);
                const d = _synTabTypeDesc(t);
                if (d) { const dd = document.createElement('div'); dd.className = 'syn-type-desc'; dd.textContent = d; b.appendChild(dd); }
                b.addEventListener('click', () => _synTabOpenType(t.id));
                det.appendChild(b);
            }
        }
        body.appendChild(det);
    }
}

/* タイプ先：現行 #syntax-panel の従来表示（新約全体の用例＋書物・確信度フィルタ）をそのまま開く */
async function _synTabOpenType(typeId) {
    ++_synTabSeq;
    if (_synTabView !== 'panel') _synTabPrev = _synTabView || 'catalog';
    _synTabShow();
    _synTabView = 'panel';
    _synTabSetBar(true, false);
    const body = _synTabEl('syn-tab-body'); if (body) body.textContent = '';
    await _synInit(typeId);
    const p = _synTabEl('syntax-panel');
    if (p && p.scrollIntoView) { try { p.scrollIntoView({ block: 'start' }); } catch (_) {} }
}
function _synTabBack() {
    const prev = _synTabPrev;
    _synTabHidePanel();
    if (_synTabView === 'panel') {
        if (prev === 'list' && _synTabHasList()) _synTabRender(); else _synTabOpenCatalog();
    } else if (_synTabView === 'catalog' && _synTabHasList()) {
        _synTabRender();
    }
}

/* URL パラメータから検索語を引き継ぐ */
(function initFromUrl() {
    const p = new URLSearchParams(location.search);
    const _w1 = p.get('word1') || '';
    const _w2 = p.get('word2') || '';
    /* 検索ジャンルのタブ（#82）：?tab=rel、または近接を示す旧形式（word1＋word2／layers に prox）は関係に着地。形態は既定。 */
    if (p.get('tab') === 'rel' || (_w1 && _w2) || (p.get('layers') || '').split(',').includes('prox')) {
        _genreTab = 'rel'; _renderGenreTabs();
    } else if (p.get('tab') === 'syn' || p.get('syntax_id')) {
        _genreTab = 'syn'; _renderGenreTabs();   /* #202：?tab=syn、および ?syntax_id= の深いリンクは統語タブに着地 */
    }
    /* lemma タブ（#201）：?lemma_tab=<lemma>。結果の描画後（_lemmaTabAfterRender）に、同名 lemma が無ければ「すべて」に落ちる。
       ?lemma= は旧形式の検索語なので混同しない。 */
    { const _lt = (p.get('lemma_tab') || '').trim(); if (_lt) _lemmaTab = _lt; }
    /* #215：?excl=レンマ:語,…（共起チップの除外）。初回の検索で適用する */
    { const _ex = (p.get('excl') || '').split(',').map(s => s.trim()).filter(Boolean);
      for (const it of _ex) { const i = it.indexOf(':'); if (i > 0 && i < it.length - 1) { const lemma = it.slice(0, i), word = it.slice(i + 1); if (!_coocHasExcl(lemma, word)) _coocExcl.push({ lemma, word }); } }
      if (_coocExcl.length) { _coocKeepOnce = true; _coocFocusLemma = _coocExcl[_coocExcl.length - 1].lemma; } }
    /* パス形（/search/<クエリ>）を優先。旧形式（?lemma= / ?word= / ?word1=&word2=）は互換のため引き続き受け付け、
       検索が走ると syncURL が replaceState でパス形に正規化する。 */
    const _pathQ = (() => {
        const m = location.pathname.match(/^(?:\/(?:ja|en|es|sv))?\/search\/(.+?)\/?$/);
        if (!m) return '';
        try { return decodeURIComponent(m[1]).trim(); } catch (_) { return m[1]; }
    })();
    const query = _pathQ || p.get('lemma') || p.get('word')
        || (_w1 && _w2 ? `${_w1} ${_w2}` : _w1)
        || (p.get('q') || '').trim()   /* #457：?q=<検索語>。パスに検索語が無く、旧形式も無いときだけ検索語として使う */
        || '';
    const syntaxId = p.get('syntax_id') || '';
    if (!query && !syntaxId) return;

    // 英語フルワード → 単文字コードへの逆引きマップ
    // index.html は tense="present" 等のフルワードで渡す
    const WORD_TO_CODE = {
        tense: { present:'P', imperfect:'I', future:'F', aorist:'A', perfect:'R', pluperfect:'L' },
        voice: { active:'A', middle:'M', passive:'P', 'middle deponent':'M', 'middle or passive':'P' },
        mood:  { indicative:'I', subjunctive:'S', optative:'O', imperative:'M', infinitive:'N', participle:'P' },
        case:  { nominative:'N', genitive:'G', dative:'D', accusative:'A', vocative:'V' },
        num:   { singular:'S', plural:'P' },
        gen:   { masculine:'M', feminine:'F', neuter:'N' },
    };
    const toCode = (slot, val) => {
        if (!val) return '';
        const map = WORD_TO_CODE[slot];
        return map ? (map[val.toLowerCase()] || val.replace(/-+$/, '')) : val.replace(/-+$/, '');
    };
    // カンマ区切り（複数選択）・単一値のどちらも受け付ける。
    // index.html からのリンクは単一フルワードのみを渡すため、その場合は従来通り1件になる。
    const splitVals = (raw) => (raw || '').split(',').map(s => s.trim()).filter(Boolean);

    /* 否定（#79）：値リストの先頭の「-」は軸全体の否定（例 tense=-A）。外してから従来どおり解釈する。 */
    const _negFromUrl = {};
    const splitNeg = (slot, raw) => {
        let r = (raw || '').trim();
        if (r.startsWith('-')) { _negFromUrl[slot] = true; r = r.slice(1); }
        return splitVals(r);
    };
    const morphFromUrl = {
        pos:   splitNeg('pos', p.get('pos')).map(v => v.replace(/-+$/, '')),
        tense: splitNeg('tense', p.get('tense')).map(v => toCode('tense', v)),
        mood:  splitNeg('mood', p.get('mood')).map(v => toCode('mood', v)),
        voice: splitNeg('voice', p.get('voice')).map(v => toCode('voice', v)),
        case:  splitNeg('case', p.get('case')).map(v => toCode('case', v)),
        num:   splitNeg('num', p.get('number')).map(v => toCode('num', v)),
        gen:   splitNeg('gen', p.get('gender')).map(v => toCode('gen', v)),
    };
    /* [DIAG] 受信 URL パラメータ */
    console.info('[initFromUrl] 受信パラメータ:', {
        lemma:  p.get('lemma'), word:   p.get('word'), layers: p.get('layers'),
        pos:    p.get('pos'),   tense:  p.get('tense'),  voice:  p.get('voice'),
        mood:   p.get('mood'),  number: p.get('number'), case:   p.get('case'),
        gender: p.get('gender'), person: '(URLには付与されない)',
    });
    let hasMorph = false;
    for (const [slot, vals] of Object.entries(morphFromUrl)) {
        vals.forEach(v => { if (v) { _morphSel[slot].add(v); hasMorph = true; } });
    }
    for (const k of Object.keys(_negFromUrl)) { if (_morphSel[k]) _morphNeg[k] = true; }   /* #79／#87 */
    /* [DIAG] _morphSel への変換結果 */
    console.info('[initFromUrl] _morphSel (コード変換後):', {
        pos:   [..._morphSel.pos],   tense: [..._morphSel.tense],
        voice: [..._morphSel.voice], mood:  [..._morphSel.mood],
        num:   [..._morphSel.num],   case:  [..._morphSel.case],  gen: [..._morphSel.gen],
    });
    if (hasMorph) {
        _initMorphChips();          // チップを選択状態で再描画
        _updateMorphSubSections();
        _updateMorphClearBtn();
        // morphレイヤーの有効化は layers= パラメータの明示指定にのみ従う。
        // morph パラメータ（pos/tense/mood等）が URL にあってもレイヤーを
        // 自動ONにしない。チップは選択状態で表示されるが、検索には適用されない。
        // （layersParam に 'morph' が含まれる場合は後段の処理で ONになる）
        _syncLayerUI('morph');
    }

    if (syntaxId) { _synTabDeepPending = true; _synTabOpenType(syntaxId); }   /* #202：統語タブに着地して従来表示を開く */

    if (!query) return;
    const inp = document.getElementById('unified-search-input');
    if (inp) inp.value = query;
    _updateSearchControls();

    // layers: URL指定時のみ _layers をURL値で上書き（未指定時は既存挙動を維持）
    const layersParam = p.get('layers');
    if (layersParam) {
        const activeFromUrl = new Set(layersParam.split(',').filter(Boolean));
        ['lemma','phrase','prox','morph'].forEach(k => {
            _layers[k] = activeFromUrl.has(k);
            _syncLayerUI(k);
        });
    }

    // dist: URL指定時のみ既存スライダー更新処理(setProxPreset)を再利用して反映
    const distParam = p.get('dist');
    if (distParam) {
        const d = parseInt(distParam, 10);
        if (!isNaN(d)) setProxPreset(d);
    }

    unifiedSearch({awaitLxx:true});
})();

/* ============================================================
   Abbott-Smith 辞書モーダル
   ============================================================ */
let _abbottDict = null;
let _abbottRows = null;   /* 差し替え前の行。枝番の語の照合に使う（#825） */
const _abbottSplit = {};  /* 1つの番号を2語で使い、語ごとに説明を分ける番号 → 行の見出し語（#837） */
const _abbottWords = {};  /* 同じ番号に行の無い別の語があるときの、その語だけの説明。キーは「番号:見出し語」（#844） */
let _abbottLoading = false;

/* #107: Abbott-Smith 本文を UI 言語で選ぶ。EN＝英語原文、ES＝descriptionEs（あれば）、無ければ従来どおり日本語本文。JA は従来どおり。 */
function _abbottBody(e){
    if(!e)return '';
    if(_svMode()&&e.descriptionSv)return e.descriptionSv;   /* #119: SV は descriptionSv 優先、無ければ下の英語原文 */
    if(_enMode())return e.descriptionEn||'';
    if(_esMode()&&e.descriptionEs)return e.descriptionEs;
    return e.description||'';
}
async function _loadAbbott() {
    if (_abbottDict) return;
    if (_abbottLoading) return;
    _abbottLoading = true;
    try {
        const [res, other] = await Promise.all([
            fetch('../assets/data/abbott-smith.tsv'),
            fetch('../assets/data/lexicon/dict-other-word.json').then(r=>r.ok?r.json():null).catch(()=>null),
        ]);
        const text = await res.text();
        _abbottDict = {};
        text.split('\n').forEach((line, i) => {
            if (i === 0) return; // header
            const cols = line.split('\t');
            if (cols.length < 5) return;
            const strong = cols[0].trim();
            const dup = other && other.duplicates && other.duplicates[strong];
            if (dup && (cols[1] || '').trim().normalize('NFC') !== dup.row) return;   /* #824: 同じ番号の行が2つあるときは、決めた行だけを使う */
            // 列: 0=strong 1=lemma 2=description_en 3=description_literal_ja 4=description_ja 5=description_es、6=description_sv（いずれも任意・未翻訳の行は無い／空）。
            //   JA は従来どおり cols[4]、EN は英語原文 cols[2]、ES は cols[5]（無ければ従来どおり日本語本文）
            _abbottDict[strong] = { lemma: cols[1]?.trim() || '', description: cols[4]?.trim() || '', descriptionEn: cols[2]?.trim() || '', descriptionEs: cols[5]?.trim() || '', descriptionSv: cols[6]?.trim() || '' };
        });
        /* #197: 結合キー行（例 2036|2046|3004|4483＝λέγω）は、単体 Strong からも同じ行を引けるようにする。
           TSV は変更しない。単体 Strong に自前の行がある場合はそれを優先し、上書きしない。 */
        Object.keys(_abbottDict).forEach(k => {
            if (k.indexOf('|') < 0) return;
            k.split('|').forEach(part => {
                const p = part.trim();
                if (p && !Object.prototype.hasOwnProperty.call(_abbottDict, p)) _abbottDict[p] = _abbottDict[k];
            });
        });
        /* #825: 番号の行が別の語のものは、同じ見出し語の行に差し替える。無ければ引かない */
        const rows = _abbottRows = { ..._abbottDict };
        Object.entries((other && other.entries) || {}).forEach(([k, o]) => {
            if (o.split) _abbottSplit[k] = o.row;
            if (o.use && rows[o.use]) _abbottDict[k] = rows[o.use];
            else delete _abbottDict[k];
        });
        Object.entries((other && other.words) || {}).forEach(([k, own]) => Object.entries(own).forEach(([w, o]) => {
            if (o.description) _abbottWords[k + ':' + w] = { lemma: w, description: o.description, descriptionEn: o.descriptionEn || '', descriptionEs: '', descriptionSv: '' };
        }));
    } catch(e) {
        console.warn('Abbott-Smith load error', e);
    }
}

// result-query-label クリックでモーダル表示
document.addEventListener('DOMContentLoaded', () => {
    /* 見出しは、IGSD final のギリシャ語単語クエリでは語のページを開く（開かない点線要素を作らない）。それ以外は従来どおり辞書モーダル。 */
    const _qLabel = document.getElementById('result-query-label');
    _qLabel.addEventListener('click', () => {
        if (_igsdGreekOpener && _igsdGreekOpener.query === _lastQuery) _igsdGreekOpener.open();
        else _asOpen();
    });
    _qLabel.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); _qLabel.click(); } });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') _asClose(); });
});

/* ── 語族ビュー（#83）──
   strongKey が取れない検索（概念・gloss・活用形）では、現在の検索結果の lemma 群を語幹の前方一致で束ねて出す。
   束ね方：正規化（アクセント・語尾σ）した lemma の共通接頭辞が3文字以上。否定接頭辞 ἀ-/ἀν- は比較時のみ除去し、
   まず除去なしで束ね、単独のまま残った lemma だけ除去した形で既存の語族に寄せる（ἀγαπ- を壊さないため）。
   語義は選ばない（辞書エントリ本文は Abbott-Smith のまま）。束ねられなければ平らな列挙にフォールバック。 */
function _asLcp(a,b){let i=0;while(i<a.length&&i<b.length&&a[i]===b[i])i++;return i;}
function _asStemDisplay(lemma,n){
    /* 表示用の語幹：lemma の先頭 n 文字（基底文字）。気息は残し、アクセントは落とす */
    const d=(lemma||'').normalize('NFD').replace(/[̀́͂]/g,'');
    let out='',cnt=0;
    for(const ch of d){
        if(/[̓̔̈ͅ]/.test(ch)){out+=ch;continue;}
        if(cnt>=n)break;
        out+=ch;cnt++;
    }
    return out.normalize('NFC');
}
function _asBuildFamilies(rows){
    const key=r=>normalizeGreek(r.lemma);
    const strips=k=>{const o=[];if(/^αν.{3,}/.test(k))o.push(k.slice(2));if(/^α.{3,}/.test(k))o.push(k.slice(1));return o;};
    const sorted=rows.slice().sort((x,y)=>key(x)<key(y)?-1:key(x)>key(y)?1:0);
    /* 1) 除去なしの接頭辞（3文字以上）で束ねる */
    let cl=[];
    for(const r of sorted){
        const k=key(r),last=cl[cl.length-1];
        if(last){const l=_asLcp(last.stemKey,k);if(l>=3){last.stemKey=last.stemKey.slice(0,l);last.rows.push(r);continue;}}
        cl.push({stemKey:k,rows:[r]});
    }
    /* 2) 単独のまま残った lemma は、否定接頭辞を除いた形で既存の語族（2語以上）に寄せる */
    const multi=cl.filter(c=>c.rows.length>1);
    const left=[];
    for(const c of cl){
        if(c.rows.length>1){continue;}
        const r=c.rows[0];let placed=false;
        for(const sk of strips(key(r))){
            const tgt=multi.find(m=>_asLcp(m.stemKey,sk)>=m.stemKey.length&&m.stemKey.length>=3)||multi.find(m=>_asLcp(m.stemKey,sk)>=3);
            if(tgt){tgt.rows.push(r);placed=true;break;}
        }
        if(!placed)left.push(r);
    }
    /* 3) 否定接頭辞つきで成立した語族（例：ἀφιλα-）も、除去した形が他の語族に収まるなら寄せる（φιλ- に ἀφιλάργυρος を含める） */
    for(let i=multi.length-1;i>=0;i--){
        const m=multi[i];
        for(const sk of strips(m.stemKey)){
            const tgt=multi.find(o=>o!==m&&o.stemKey.length>=3&&_asLcp(o.stemKey,sk)>=o.stemKey.length);
            if(tgt){tgt.rows.push(...m.rows);multi.splice(i,1);break;}
        }
    }
    const sum=rs=>rs.reduce((a,r)=>a+r.n,0);
    const families=multi.map(m=>{
        m.rows.sort((x,y)=>y.n-x.n);
        /* 語幹は、除去なしで一致したメンバー（寄せた否定形を除く）の共通接頭辞 */
        const plain=m.rows.filter(r=>key(r).startsWith(m.stemKey));
        return{stem:_asStemDisplay((plain[0]||m.rows[0]).lemma,m.stemKey.length)+'-',total:sum(m.rows),rows:m.rows};
    }).sort((x,y)=>y.total-x.total);
    left.sort((x,y)=>y.n-x.n);
    return{families,singles:left};
}
function _asCollectLemmas(){
    /* 現在の検索結果（_allMergedResults）の lemma ごとに、strong・件数・UI言語のグロスを集める */
    const map=new Map();
    try{
        for(const[,e]of _allMergedResults){
            const t=e&&e.tok;if(!t||!t.lemma)continue;
            let r=map.get(t.lemma);
            if(!r){r={lemma:t.lemma,strong:null,n:0,gc:new Map()};map.set(t.lemma,r);}
            r.n++;
            if(!r.strong&&t.strong)r.strong=_strongKey(t.strong)||null;
            const g=(_enMode()||_esMode())?(_dispGloss(t)||_dispGlossEn(t)):(t.japanese?(Array.isArray(t.japanese)?t.japanese[0]:t.japanese):t.gloss);
            if(g)r.gc.set(g,(r.gc.get(g)||0)+1);
        }
    }catch(_){return[];}
    return[...map.values()].map(r=>{
        let g='',bn=0;for(const[k,v]of r.gc)if(v>bn){g=k;bn=v;}
        return{lemma:r.lemma,strong:r.strong,n:r.n,gloss:String(g||'').slice(0,24).replace(/[\s;,.、。]+$/,'')};
    });
}
let _asFamilyCtx=null;   /* 語族ビューから開いたときの戻り先（rows と query） */
function _asRenderEntry(query,strongKey){
    _loadAbbott().then(async()=>{
        const entry=_abbottEntry(strongKey,query);
        /* 検索した語そのものを先に照合する。Abbott-Smith の見出しは同じ番号の別の語のことがある（G1904 は ἐπεισέρχομαι。#822） */
        const byNumber=_isStrongQuery(query);
        if(strongKey&&!byNumber&&await _asTryOpenIgsd('G'+strongKey,query))return;
        if(strongKey&&entry&&entry.lemma&&await _asTryOpenIgsd('G'+strongKey,entry.lemma,byNumber))return;
        const lemmaEl=document.getElementById('as-modal-lemma');
        const strongEl=document.getElementById('as-modal-strong');
        const bodyEl=document.getElementById('as-modal-body');
        lemmaEl.textContent=(entry&&entry.lemma)?entry.lemma:query;
        strongEl.textContent=strongKey?`G${strongKey}`:'';
        const _body=entry?_abbottBody(entry):'';
        if(_body){
            bodyEl.innerHTML=_escH(_body).replace(/\n/g,'<br>');
        }else{
            bodyEl.innerHTML='<span class="as-empty">'+_escH(_tf('search.dict.notFound','この語のAbbott-Smith辞書データが見つかりませんでした。'))+'</span>';
        }
        const oldBack=document.getElementById('as-fam-back');
        if(oldBack)oldBack.remove();
        if(_asFamilyCtx){
            const back=document.createElement('button');back.type='button';back.id='as-fam-back';back.className='as-fam-back';
            back.textContent=_tf('search.dict.famBack','‹ 語族の一覧に戻る');
            back.addEventListener('click',()=>_asRenderFamily(_asFamilyCtx.rows,_asFamilyCtx.query));
            bodyEl.parentNode.insertBefore(back,bodyEl);
        }
        document.getElementById('as-backdrop').classList.add('open');
    });
}
function _asRenderFamily(rows,query){
    _asFamilyCtx={rows,query};
    const lemmaEl=document.getElementById('as-modal-lemma');
    const strongEl=document.getElementById('as-modal-strong');
    const bodyEl=document.getElementById('as-modal-body');
    lemmaEl.textContent=query;strongEl.textContent='';
    for(const id of['as-fam-back']){const o=document.getElementById(id);if(o)o.remove();}
    const {families,singles}=_asBuildFamilies(rows);
    const wrap=document.createElement('div');wrap.className='as-fam';
    const times=n=>_tf('search.count.times','{n}回',{n:n.toLocaleString()});
    const addRow=r=>{
        const b=document.createElement('button');b.type='button';b.className='as-fam-row';
        b.innerHTML=`<span class="as-fam-lemma">${_escH(r.lemma)}</span>${r.gloss?`<span class="as-fam-gloss">${_escH(r.gloss)}</span>`:''}<span class="as-fam-row-n">${_escH(times(r.n))}</span>`;
        b.addEventListener('click',()=>_asRenderEntry(r.lemma,r.strong));
        wrap.appendChild(b);
    };
    if(families.length>0){
        for(const f of families){
            const h=document.createElement('div');h.className='as-fam-h';
            h.innerHTML=`<span class="as-fam-stem">${_escH(f.stem)}</span><span class="as-fam-n">${_escH(times(f.total))}</span>`;
            wrap.appendChild(h);f.rows.forEach(addRow);
        }
        if(singles.length>0){
            const h=document.createElement('div');h.className='as-fam-h';
            h.innerHTML=`<span class="as-fam-n" style="margin-left:0">${_escH(_tf('search.dict.famOthers','単独の語'))}</span>`;
            wrap.appendChild(h);singles.forEach(addRow);
        }
    }else{
        singles.forEach(addRow);   /* 語族が成立しなければ平らな列挙 */
    }
    bodyEl.innerHTML='';bodyEl.appendChild(wrap);
    document.getElementById('as-backdrop').classList.add('open');
}
function _asOpen() {
    const query = _lastQuery.trim();
    if (!query) return;
    _asFamilyCtx = null;

    // Strong番号で検索中の場合
    let strongKey = null;
    if (_isStrongQuery(query)) {
        strongKey = _strongKey(normalizeStrong(query)) || null;
    } else {
        // lemmaから対応するstrongを探す
        const found = ALL_TOKENS.find(t =>
            t.lemma === query ||
            _lemmaMatches(t.lemma, normalizeGreek(query))
        );
        if (found && found.strong) {
            strongKey = _strongKey(found.strong) || null;
        }
    }

    /* strongKey が取れない検索：現在の結果の lemma 群から語族ビューを出す。0件なら従来の notFound、1語だけなら直接エントリ */
    if (!strongKey) {
        const rows = _asCollectLemmas();
        if (rows.length === 1) { _asRenderEntry(rows[0].lemma, rows[0].strong); return; }
        if (rows.length > 1) { _asRenderFamily(rows, query); return; }
    }
    _asRenderEntry(query, strongKey);
}
/* NTSDB（IGSD final）に収録された語は、Abbott-Smith 本文を出さず NTSDB の語のページを開く（#426）。
   NTSDB 未収録の語、または開くべき検索結果が無い語は false を返し、呼び出し側が従来どおり Abbott-Smith を表示する。 */
async function _asTryOpenIgsd(strong, lemma, byNumber) {
    const idx = await _igsdLoadIndex();
    if (!idx) return false;
    let e = _igsdEntryFor(idx, strong, lemma);
    if (e && byNumber) e = idx.get(strong);   /* 番号で引いたときは、その番号の見出しを開く（#822） */
    if (!e) return false;
    const idxs = _igsdLemmaHits(idx, e);
    if (idxs.length === 0) return false;
    const group = { lemma: e.lemma, strong: e.strong, hits: idxs.map(gi => ({ anchorIdx: gi })) };
    _asClose();
    if (_igsdCurrentClose) _igsdCurrentClose();
    const q = _lastQuery;
    const ja = document.getElementById('lemma-groups').style.display === 'block';
    const words = q.trim().split(/\s+/);
    _igsdOpenPage(e, group, [group], q, null, words, !ja);
    return true;
}

function _asClose() {
    document.getElementById('as-backdrop').classList.remove('open');
}


/* ============================================================
   Discovery Theme Resolver (UX-10-1B)
   純粋関数・副作用なし・DOM操作なし・console出力なし
   同じ date を渡すと常に同じ 4件を返す（決定的アルゴリズム）
   ============================================================ */

// discovery-themes.json のミラー（ランタイム用インライン定義）
// JSONファイルを変更した場合はこの定数も同期させること
const _DISCOVERY_THEMES = {
    core: ['愛','祈り','信仰','希望','救い','平安','恵み','喜び'],
    discovery: ['知恵','契約','義','慰め','証し','栄光','弟子','教会','永遠の命','悔い改め'],
    seasonal: {
        advent:    ['希望','光','約束','待ち望む'],
        lent:      ['十字架','悔い改め','従う','赦し'],
        easter:    ['復活','いのち','喜び','勝利'],
        pentecost: ['聖霊','教会','証し','賜物'],
        ordinary:  ['感謝','導き','忍耐','賛美'],
    },
};

// UTC Easter Sunday — Meeus/Jones/Butcher algorithm（外部ライブラリ不使用）
function _easterUTC(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31) - 1; // 0-indexed
    const day   = ((h + l - 7 * m + 114) % 31) + 1;
    return Date.UTC(year, month, day);
}

// Advent 開始: クリスマス(12/25)から4週前の日曜
function _adventStartUTC(year) {
    const dow = new Date(Date.UTC(year, 11, 25)).getUTCDay(); // 0=日曜
    return Date.UTC(year, 11, 25) - (dow + 21) * 86400000;
}

// 教会暦シーズン判定（UTC 統一。_dayOfYear と同じ基準）
function getCurrentSeason(date = new Date()) {
    const y      = date.getUTCFullYear();
    const ts     = Date.UTC(y, date.getUTCMonth(), date.getUTCDate());
    const D      = 86400000; // ms/day
    const easter = _easterUTC(y);
    // Lent: 灰の水曜（復活-46日）〜 聖土曜日（復活-1日）
    if (ts >= easter - 46 * D && ts < easter)           return 'lent';
    // Easter: 復活日曜〜 ペンテコステ前日（復活+48日）
    if (ts >= easter           && ts < easter + 49 * D) return 'easter';
    // Pentecost: ペンテコステ日曜〜 三位一体後1週（復活+62日）計14日
    if (ts >= easter + 49 * D && ts < easter + 63 * D)  return 'pentecost';
    // Advent: 第1主日〜 12/24
    if (ts >= _adventStartUTC(y) && ts <= Date.UTC(y, 11, 24)) return 'advent';
    return 'ordinary';
}

// UTC 日付から year-day（0始まり）を返す決定的ヘルパー
function _dayOfYear(date) {
    const y   = date.getUTCFullYear();
    const jan1 = Date.UTC(y, 0, 1);
    const today = Date.UTC(y, date.getUTCMonth(), date.getUTCDate());
    return Math.floor((today - jan1) / 86400000); // 0–364/365
}

/**
 * getDiscoveryThemes(date?)
 * 「今日の 4 テーマ」を返す純粋関数。
 * 返却順: [seasonal 1件, core 2件, discovery 1件]
 * 同じ date → 同じ配列（決定的）。Math.random() 不使用。
 * @param {Date} date - 基準日（省略時: 今日）
 * @returns {string[]} length === 4 の文字列配列
 */
function getDiscoveryThemes(date = new Date()) {
    const data   = _DISCOVERY_THEMES;
    const season = getCurrentSeason(date);
    const day    = _dayOfYear(date);
    const picked = [];

    // ① seasonal: 1件（シーズンプールを day で決定的に選択）
    const sPool = data.seasonal[season] || data.seasonal.ordinary;
    picked.push(sPool[day % sPool.length]);

    // ② core: 2件（day+offset でスキャン。重複は次候補へ）
    const cPool = data.core;
    for (let i = 0; picked.length < 3; i++) {
        const c = cPool[(day + i) % cPool.length];
        if (!picked.includes(c)) picked.push(c);
        if (i >= cPool.length) break; // 安全ガード（完全重複時）
    }

    // ③ discovery: 1件（day+offset でスキャン。重複は次候補へ）
    const dPool = data.discovery;
    for (let i = 0; picked.length < 4; i++) {
        const c = dPool[(day + i) % dPool.length];
        if (!picked.includes(c)) picked.push(c);
        if (i >= dPool.length) break; // 安全ガード
    }

    return picked;
}

/* 辞書（assets/i18n/<lang>.json）は非同期に届く。init() が先に描いた動的 UI を、届いた時点で作り直す。
   JA・辞書の無い言語（ES）では T() が日本語を返すので、再描画しても見た目は変わらない。 */
if (window.I18N && I18N.ready) {
    I18N.ready.then(() => {
        try {
            if (!_sLoc()) return;                         // 検索画面の辞書が無い言語は再描画不要（日本語のまま）
            _initMorphChips();                            // 文法フィルタの選択肢・補足（選択状態 _morphSel は保たれる）
            _renderHistory();
            _renderEmptyStateHistory();
            if (typeof _updateSearchControls === 'function') _updateSearchControls();
            onProxSlider(currentDist);
        } catch (e) { console.warn('[search-i18n] re-render failed', e); }
    });
}

/* 読書モードの画面の URL（/、/ROM/1/5、/en/JHN/3、/index.html …）。sw.js の READER_PATH と同じ規則。
   /search・/pdf・/prep・語ページ・章ページは該当しない。 */
const _READER_PATH = /^\/(?:(?:en|es|sv|ja)(?:\/|$))?(?:[1-4]?[A-Z]{2,3}(?:\/[0-9]+(?:\/[0-9A-Za-z+-]+){0,2})?\/?)?$/;
function _cameFromReader() {
    let ref;
    try { ref = new URL(document.referrer); } catch (_) { return false; }
    return ref.origin === window.location.origin && (ref.pathname === '/index.html' || _READER_PATH.test(ref.pathname));
}

/* 「聖書を読む」（#800）：読書モードから来たときは history.back() で元の箇所へ、
   それ以外（/pdf・ワークスペース・語ページ・直接）から来たときはホームを開く。 */
function _searchGoBack() {
    if (_cameFromReader() && history.length > 1) {
        history.back();
    } else {
        window.location.href = '/';
    }
}

/* #717：起動の完了を知らせる。DOMContentLoaded の他の処理（上で登録したもの）が終わった後に、起動中の表示（骨格＋「検索中…」）を外す */
document.addEventListener('DOMContentLoaded', () => { if (window.__sBoot) window.__sBoot.done(); });
