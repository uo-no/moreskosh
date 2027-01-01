/*
 * compare-page.js — FishGate の作業台（/prep/{書名コード}/{範囲}、#643。旧 /prep/compare＝比較表示 Phase A、キュー #543）の画面。
 *
 * 位置づけ：研究モード（作る側の道具）。読書モード（リーダー）の表示・動作は変えない。
 * 非公開：公開側の画面からの導線は無い。URL を知っている場合だけ届く（sitemap にも載せない）。
 *
 * 材料は既存資産だけ（新規データ生成・AI 生成なし）：
 *   本文 bible_data/nt、訳 translations/<CODE>、語義 assets/data/igsd（sense-map・lemmas・strong-alias）、
 *   著者別の語義分布 assets/data/igsd/sense-by-author.json（#548）、
 *   語別の共起分布 assets/data/igsd/cooccurrence.json（#549。scripts/build-igsd-cooccurrence.cjs の生成物）、
 *   構文パターンの分布 assets/data/igsd/syntax-patterns.json（#551。scripts/build-syntax-patterns.cjs の生成物。確定層＋候補層）、
 *   意味領域の分布 assets/data/igsd/sense-domains.json（#557。scripts/build-sense-domains.cjs の生成物。UBS SDGNT 由来・CC BY-SA 4.0）、
 *   自分の訳文（#550）は利用者が貼った本文をこの端末の localStorage（compare_mytext_v1→compare_texts_v2）にだけ置く（取得も送信もしない。
 *   #575：アプリのコピー・bible.com の共有・印の無い文も、割り振りの確認画面を経て同じ所に置く。
 *   #587：bible.com の共有は文字数で割り振りの下書きを作る。確定した割り振りの節ごとの文字数（数字だけ）を compare_charcounts_v1 に記録する）、
 *   #595：旧約の箇所も開ける（自分の訳文のレーンだけ）。bible.com の共有の旧約は、物差し（assets/data/compare-ruler の節ごとの文字数）で割り振りの下書きを作る、
 *   固有名詞 assets/data/proper-nouns、構造 assets/data/sr、役割の公開可否 assets/data/rk-availability.json。
 *   語順・構造・役割・ギリシャ語の描画は、リーダーの既存部品（buildRepresentation・WordOrderRenderer・
 *   GreekTextRenderer・renderDAReadingView・_renderRoleReadingView）をそのまま呼ぶ。リーダー側のコードは変えない。
 *
 * 状態は「選択トークン」1つ（verseId で一意）と、それから決まる選択節だけ。
 *   - ギリシャ語の語を押す → 全面でその語をハイライト、辞書はそのカードまでスクロールして展開（他は畳む）
 *   - 訳は語単位の対応データが無いので、節単位のハイライトまで（語単位と偽らない）
 *   - 節見出しを押す → 選択節が替わり、辞書はその節のカード一覧に差し替わる
 *   - スクロール位置の強制同期はしない（辞書の該当カードへの移動だけ）
 *
 * PC は左の面（件数と節番号だけの行と、最近開いた箇所。#930）と、1〜4つの列（#944）。列の中身は本文・比較・関連・辞書・用例から選ぶ。既定は本文と、タブ［比較｜関連｜辞書］の2列。
 *   辞書の「もう少し見る」で、「用例」の列に語の詳細が出る（#922・#944。スマホ幅はパネルの中で入れ替わる）。
 * スマホは本文を土台に、同じ4つのタブを下のパネルに出す（#775）。
 * 比較はギリシャ語・語順・各訳・取り込んだ訳を「材料」として選ぶ。本文の違いは SBLGNT の節の下に小さく常時出し（#969。スマホの本文の段落は除く）、本文の節番号の横に印を付ける。
 * 構成（列の並び・タブ・幅の比、本文の材料・絞り込み・文字サイズ）は localStorage に自動保存し、次回復元する。
 * 枠1「集めたもの」（#589）：語カード（ポインタだけ）・自分のメモ・自分の訳文を箇所ごとにアカウントへ保存し、同じ箇所を開くと戻ってくる
 *   （下の「枠1『集めたもの』」。保存は account.js の Account.collected。本文は保存しない）。
 * 表示していない単位のデータは取得しない。
 */
(function () {
  'use strict';
  if (typeof window.__cmpRestoreLang === 'function') window.__cmpRestoreLang();
  const CD = window.CompareData;
  const RM = window.RecordMemo;   /* #883：「＋ 記録する」のポップアップの共通部分 */
  const STORE_KEY = 'compare_config_v1';
  const MOBILE_Q = window.matchMedia('(max-width: 760px)');
  const LAST_PLACE_KEY = 'prep_last_place_v1';   /* #646：最後に開いた箇所のパス（端末だけ。ホームの「続きから」と下部ナビが読む） */
  const LAST_PLACE_AT_KEY = 'prep_last_place_at_v1';   /* #738：その箇所を最後に開いた時刻（ミリ秒。端末だけ。ホームの「最後に触れた日」に使う） */
  const esc = (s) => (typeof _escH === 'function' ? _escH(s) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  /* ───────── 表示単位と配置 ───────── */
  /* #603：面の見出しは「ジャンル（1段目）→ 単位（2段目）」の2段。本文は1つの単位（text）にまとめ、
     ギリシャ語・語順・各訳・取り込んだ訳は「材料」（cfg.mats）として設定パネルで選ぶ（1つなら単一表示、2つ以上なら節ごとに並列）。
     旧単位の greek・tr:<訳>・mine・wo は本文の材料に移った（保存済みの構成は loadConfig で text に読み替える）。 */
  const TR_BY_CODE = Object.fromEntries(CD.TRANSLATIONS.map((t) => [t.code, t]));
  /* #666：本文の面は2つのタブ。read＝「○○を読む」（1つだけ選んで範囲を通して読む。cfg.read）、
     text＝「1節ずつ比較して読む」（材料 cfg.mats を節ごとに並べる。#603 の本文の単位をそのまま使う）。
     旧単位の da（文の構造）・role（語の役割）は「○○を読む」の選択肢に、na28（本文の違い）はどちらのタブでも本文の下の注釈に移った
     （保存済みの構成は loadConfig の readFromLegacy で一度だけ読み替える） */
  const UNITS = [
    { id: 'read', label: '読む' },
    { id: 'text', label: '1節ずつ比較して読む' },
    { id: 'dict', label: '語義' },
    { id: 'word', label: '語の詳細' },   /* #922：「もう少し見る」で開く（中身は WORD_FACES） */
    { id: 'collected', label: '記録' },
    { id: 'xref', label: '関連箇所' },   /* #771：並行箇所と相互参照をここにまとめる。#685：選択中の節の相互参照（OpenBible.info）。PC の右の面のタブだけ */
  ];
  const UNIT_LABEL = Object.fromEntries(UNITS.map((u) => [u.id, u.label]));
  /* #730：旧約の箇所で材料に出せる内蔵の訳。口語訳（JA1955）・文語訳（BUN）は旧約39書すべてあり、WEB は旧約の本文を収録していないので並べない。
     キーは 'tr:コード'（取り込んだ訳の 'mine:訳名' と別の名前空間） */
  const OT_TRS = [{ code: 'JA1955', label: '口語訳' }, { code: 'BUN', label: '文語訳' }];
  const otTrKey = (code) => 'tr:' + code;
  /* #757：七十人訳（LXX、Swete 版）。データの読み込み・節の並べ方・文言は compare-lxx.js。どの章でも選択肢に出し、読めなかったときは面の中に出す */
  const LXX_KEY = 'lxx:swete';
  const LX = window.CompareLxx;
  const GENRES = [
    { id: 'text', label: '本文', units: ['read', 'text'] },
    { id: 'dict', label: '辞書', units: ['dict', 'word'] },
    { id: 'collected', label: '記録', units: ['collected'] },
    { id: 'xref', label: '関連箇所', units: ['xref'] },
  ];
  /* #944：PC の画面は「左の面｜列1｜…｜列4」。列の並びは cfg.cols（左から）で、中身は COLS の5つ。
       'insp' は、比較・関連・辞書のうち、自分の列を持っていないものを入れるタブの列（既定の右の面。いま出しているタブは cfg.insp.tab）。
       #955：同じ中身の列をいくつでも置ける。2つ目からの id は「中身~番号」（read~2 など。colKind で中身に戻す）。本文は列ごとに読むものを選べる（cfg.cv）。
         比較の訳の選択・関連の側・語と節の選択は共通。用例は列ごとに別の結果を持つ（xLook）。語の詳細と「語の役割で読む」は1つ目だけ
       #955：タブの列に入っているタブと並びは cfg.grp。タブの×はそのタブだけを消し（grp から外す）、列を閉じると grp は残る（開き直すと同じタブで戻る）
       用例の列（look）には、用例の結果・条件の質問と、語の詳細（「もう少し見る」。S.wd）のどちらか1つが入る。
       幅の比は cfg.colw（列の id → 重み）。左の面は幅と列の数で細い帯になる（sideAuto）。
     記録の一覧はタブではなく、左の「記録」の行からタブの列に開く一時の表示（S.recView。保存しない） */
  const INSP = 'insp';
  const TEXT_UNITS = GENRES[0].units;   /* read・text */
  const INSP_TABS = [{ id: 'cmp', label: '比較' }, { id: 'xref', label: '関連' }, { id: 'dict', label: '辞書' }];
  const DIST_UNITS = ['author', 'cooc', 'syntax', 'domains'];   /* 以前の「用例」の4つ。保存済みの構成（insp.dist）の形を保つためだけに残す（#922 から画面では使わない） */
  const COLS = [{ id: 'read', label: '本文', ico: 'read' }, { id: 'cmp', label: '比較', ico: 'compare' }, { id: 'xref', label: '関連', ico: 'layers' }, { id: 'dict', label: '辞書', ico: 'sense' }, { id: 'look', label: '用例', ico: 'search' }];
  const colKind = (c) => String(c).split('~')[0];
  const COL_OF = Object.fromEntries(COLS.map((c) => [c.id, c]));
  const isCol = (c) => typeof c === 'string' && (c === 'insp' || (!!COL_OF[colKind(c)] && /^[a-z]+(~[2-9]\d*)?$/.test(c)));
  const COL_MAX = 4;
  const COL_DEF = ['read', INSP];
  const COL_W = { look: 0.72 };   /* 幅の重みの既定（無いものは1） */
  const isTab = (id) => INSP_TABS.some((t) => t.id === id);
  const INSP_IDS = [...INSP_TABS.map((t) => t.id), 'dist'];
  const UI_VERSION = 901;   /* この版より前に保存された構成は、初回だけ3面の形へ読み替える（#901。migrateThree） */
  /* 本文の材料：greek（ギリシャ語）・wo（語順で読む）・tr:<訳コード>・mine:<取り込んだ訳の訳名> */
  const MAT_GREEK = 'greek';
  const MAT_WO = 'wo';
  const isMineMat = (k) => typeof k === 'string' && k.startsWith('mine:') && k.length > 5;
  const isTrMat = (k) => typeof k === 'string' && k.startsWith('tr:') && CD.TR_CODES.includes(k.slice(3));
  /* #666 追記（本人の決定）：文の構造（da）も「1節ずつ比較して読む」の材料に入れる。
     #683（本人の決定 2026-12-16）：語の役割（role）は本文側（「○○を読む」・材料）から外し、図への入口は独立レイヤー（#682）だけにした。
     保存済みの構成に role が残っていても、読み込み時にその指定だけを取り除く（isLegacyRole／loadConfig） */
  const MAT_DA = 'da';
  const isLegacyRole = (k) => k === 'role';
  /* #723：はじめの3問の対応で置く「置き場所」の材料（slot:imp・slot:own）。この章の取り込んだ訳（mine:）を置いた位置に出すだけ。
     #867（本人決定）：画面では2つを分けない（どちらも「手元の訳」）。一覧に置き場所の行は出さず、取り込んだ訳の名前だけを並べる */
  const SLOT_IMP = 'slot:imp';
  const SLOT_OWN = 'slot:own';
  const isSlot = (k) => k === SLOT_IMP || k === SLOT_OWN;
  const SLOT_NAMES = { 'slot:imp': '手元の訳', 'slot:own': '手元の訳' };
  const validMat = (k) => k === MAT_GREEK || k === MAT_WO || k === MAT_DA || isTrMat(k) || isMineMat(k) || isSlot(k);
  /* #666：「○○を読む」の選択肢。材料（ギリシャ語・語順・各訳・取り込んだ訳／自分の訳文）に、文の構造（da）を加えたもの（語の役割は #683 で外した） */
  const READ_DA = MAT_DA;
  const READ_NAMES = { greek: 'SBLGNT', wo: '語順', da: '文の構造' };
  const validRead = (k) => validMat(k) && !isSlot(k);   /* 置き場所（#723）は「読む」には選べない */
  const READ_VERSION = 666;   /* この版より前に保存された構成（面の単位×訳文の密度）は、一度だけ二本立ての形へ読み替える */
  /* #944 より前の版が読む形（layout・panes）。列の並び（cols）から写すだけで、この画面では使わない（syncLegacy） */
  const PANES = { '1': ['read'], '2h': ['read', INSP] };
  /* モバイルの下部ナビ（app/prep/prep-nav.js の項目）。#775 からホーム／読む／書き出すの3つ。ホームは /prep/home へのリンク、書き出すは書き出すシート。
     読む（id は text）の土台は本文（read）の1面だけ。比較／関連／辞書は、本文の上に重なるパネル（renderPanel）の中に出す。
     記録の面（collected）は、書き出すシートの「記録を開く」から開く */
  const MOBILE_NAV = { text: ['read'], collected: ['collected'] };
  const mobileNavOf = (unit) => (unit === 'collected' ? 'export' : 'text');

  const DEFAULT_CONFIG = {
    cols: COL_DEF,            /* #944：PC の列の並び（左から） */
    colw: {},                 /* #944：列の幅の比（列の id → 重み）。区切りをドラッグしたときに保存する */
    grp: ['cmp', 'xref', 'dict'],   /* #955：タブの列に入っているタブ（左から） */
    cv: {},                   /* #955：2つ目からの本文の列で読むもの（列の id → { nt, ot }） */
    rt: {},                   /* #966：PC の本文タブの一覧（列の id → { nt, ot }）。比較の材料（mats）・スマホのタブ（tabs）とは別 */
    role: false,              /* #955：PC の本文で「語の役割で読む」を選んでいる（スマホは使わない） */
    insp: { tab: 'cmp', dist: 'author' },   /* タブの列（比較・関連・辞書）で出しているタブ */
    sideClosed: false,        /* #901：左の面を利用者が閉じた（広い幅で開いているはずのときだけ効く） */
    uiv: UI_VERSION,
    mats: ['greek', 'tr:JA1955', 'tr:WEB'],   /* 「1節ずつ比較して読む」の材料（#603） */
    tabs: ['greek', 'tr:JA1955', 'tr:WEB'],   /* #869：スマホの本文の上に並べる言語のタブ（tabsFrom） */
    read: 'greek',            /* #666：「○○を読む」で選んでいるもの（validRead） */
    rv: READ_VERSION,
    font: 1,                  /* 本文系の面の文字サイズ（0/1/2） */
    m: { lane: 'text', split: false, lower: 'dict', tr: 'JA1955' },
  };

  /* #869：スマホの本文の上のタブ（構成の tabs）。入るのは言語だけ：ギリシャ語・各訳・手元の訳。語順・文の構造は言語ではなく原文の見せ方なので、
     ギリシャ語のタブの中の見せ方として扱う（langOf）。まだ保存が無い構成では、選んでいる材料の言語から作る。いま読んでいるものは必ず入れる */
  const langOf = (k) => (k === MAT_WO || k === READ_DA ? MAT_GREEK : k);
  function tabsFrom(list, mats, read) {
    const src = Array.isArray(list) ? list : mats.filter((k) => !isMineMat(k)).map(langOf);
    return src.concat(langOf(read)).filter((k, i, a) => (k === MAT_GREEK || isTrMat(k) || isMineMat(k)) && a.indexOf(k) === i);
  }

  function loadConfig() {
    let c = null;
    try { c = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (_) { c = null; }
    const d = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
    if (!c || typeof c !== 'object') return syncLegacy(d);
    const migrated = !Array.isArray(c.mats);
    const out = Object.assign(d, c);
    out.m = Object.assign({}, DEFAULT_CONFIG.m, c.m || {});
    /* #683：保存済みの構成（端末・アカウントから同期された値・旧構成）に語の役割（role）があれば、その指定だけを取り除く。
       材料は role だけを外して他は残す（全部が role だったときは既定の材料）。「○○を読む」の role は既定（ギリシャ語）に置き換える */
    const hadRole = (Array.isArray(c.mats) && c.mats.some(isLegacyRole)) || isLegacyRole(c.read);
    out.mats = migrated ? matsFromLegacy(c) : c.mats.filter((k, i, a) => validMat(k) && a.indexOf(k) === i);
    if (!out.mats.length) out.mats = DEFAULT_CONFIG.mats.slice();
    /* #666：二本立てより前の構成（面の単位 text・da・role・na28 × 訳文の密度）は、一度だけ「○○を読む」／「1節ずつ比較して読む」へ読み替える */
    const readMig = c.rv !== READ_VERSION;
    if (readMig) {
      const r = migrateRead(c, out.mats);
      out.panes = r.panes; out.read = r.read;
      out.m.lane = r.lane;
      if (TEXT_UNITS.includes(r.lane)) out.m.text = r.lane;
      out.rv = READ_VERSION;
    }
    delete out.density;
    if (!validRead(out.read)) out.read = DEFAULT_CONFIG.read;
    out.tabs = tabsFrom(c.tabs, out.mats, out.read);
    out.insp = normalizeInsp(c.insp);
    const threeMig = c.uiv !== UI_VERSION;
    if (threeMig) Object.assign(out, migrateThree(c, out));
    const colMig = !Array.isArray(c.cols);
    out.cols = colMig ? PANES[out.layout === '1' ? '1' : '2h'].slice() : normCols(c.cols);
    out.grp = normGrp(c.grp, out.cols);
    out.role = c.role === true;
    out.cv = normCv(c.cv, out.cols);
    out.rt = normRt(c.rt, out.cols);
    out.colw = colMig ? colwFromSizes(c.sizes) : normColw(c.colw);
    delete out.sizes;
    delete out.textLayout;   /* #944：「訳文の並べ方」は無くした。横に並べる（columns）を選んでいた構成も、縦に重ねる */
    out.sideClosed = out.sideClosed === true;
    out.m.lane = legacyUnit(out.m.lane);
    out.m.lower = legacyUnit(out.m.lower);
    if (![0, 1, 2].includes(out.font)) out.font = 1;
    delete out.dictFilter;   /* #918：辞書はいつもすべての語（以前の「語義のある語」への絞り込みは無くした） */
    syncLegacy(out);
    /* 移行は一度だけ：読み替えた構成を端末へ書き戻す（アカウントへの送信はしない。次に構成を変えたときに上がる） */
    if (migrated || threeMig || colMig || readMig || hadRole) { try { localStorage.setItem(STORE_KEY, JSON.stringify(out)); } catch (_) { /* 静寂 */ } }
    return out;
  }
  function normCols(a) {
    const out = a.filter((x, i) => isCol(x) && a.indexOf(x) === i);
    return out.length ? out : COL_DEF.slice();
  }
  /* #955：タブの列のタブ。保存が無い（#944 までの）構成は、自分の列を持たないものすべて */
  const normGrp = (g, cols) => (Array.isArray(g) ? g : INSP_TABS.map((t) => t.id).filter((x) => !cols.includes(x))).filter((x, i, a) => isTab(x) && a.indexOf(x) === i);
  function normCv(o, cols) {
    const out = {};
    for (const [c, v] of Object.entries(o && typeof o === 'object' ? o : {})) {
      if (!cols.includes(c) || colKind(c) !== 'read' || !v || typeof v !== 'object') continue;
      out[c] = {};
      if (validRead(v.nt)) out[c].nt = v.nt;
      if (typeof v.ot === 'string' && v.ot) out[c].ot = v.ot;
    }
    return out;
  }
  function normRt(o, cols) {
    const out = {}, strs = (a, ok) => (Array.isArray(a) ? a.filter((k, i) => typeof k === 'string' && k && a.indexOf(k) === i && ok(k)) : []);
    for (const [c, v] of Object.entries(o && typeof o === 'object' ? o : {})) {
      if (!cols.includes(c) || colKind(c) !== 'read' || !v || typeof v !== 'object') continue;
      out[c] = { nt: strs(v.nt, (k) => k === MAT_GREEK || isMineMat(k) || (isTrMat(k) && validRead(k))), ot: strs(v.ot, () => true) };
    }
    return out;
  }
  function normColw(o) {
    const out = {};
    for (const [k, v] of Object.entries(o && typeof o === 'object' ? o : {})) if (isCol(k) && Number.isFinite(v) && v > 0) out[k] = v;
    return out;
  }
  /* #944 より前の、中央と右の幅の比（sizes['2h']）を列の重みに写す。#647：0.55:0.45 は旧い既定値なので使わない（同じ幅で開く） */
  function colwFromSizes(sizes) {
    const s = sizes && sizes['2h'], a = s && Array.isArray(s.cols) && s.cols.length === 2 ? s.cols.map(Number) : null;
    if (!a || !(a[0] > 0) || !(a[1] > 0) || (a[0] === 0.55 && a[1] === 0.45 && !s.rows)) return {};
    return { read: 2 * a[0] / (a[0] + a[1]), insp: 2 * a[1] / (a[0] + a[1]) };
  }
  function normalizeInsp(x) {
    const o = x && typeof x === 'object' ? x : {};
    return {
      tab: o.tab === 'dist' ? 'dict' : INSP_IDS.includes(o.tab) ? o.tab : DEFAULT_CONFIG.insp.tab,   /* #922：「用例」のチップで保存した構成は「辞書」で開く */
      dist: o.distPicked && DIST_UNITS.includes(o.dist) ? o.dist : DIST_UNITS[0],
      distPicked: !!o.distPicked && DIST_UNITS.includes(o.dist),
    };
  }
  /* #901：3面より前の構成の読み替え（一度だけ）。
       ・配置：右の面を閉じていた（'1'）ならそのまま、ほかはすべて中央と右。
       ・右のタブ：中央に「1節ずつ比較」を出していた人は「比較」、それ以外は開いていたタブ（語義・用例→辞書、関連箇所→関連）。「記録」は比較。
         右の面より前の構成（#615 より前。タブの保存が無い）は既定の「比較」。
       材料・文字の大きさ・モバイルの構成（m）・区切りの比率は変えない */
  function migrateThree(c, out) {
    const old = Array.isArray(c.panes) ? out.panes.find((p) => TEXT_UNITS.includes(p)) : null;
    const insp = c.uiv === 615 && old === 'read' && c.insp && INSP_IDS.includes(c.insp.tab) ? out.insp : Object.assign({}, out.insp, { tab: 'cmp' });
    return { layout: c.uiv === 615 && c.layout === '1' ? '1' : '2h', insp, uiv: UI_VERSION };
  }
  /* ───────── 列（PC、#944） ───────── */
  /* タブの列に入っているタブ（cfg.grp の順） */
  const groupTabs = () => cfg.grp.map((id) => INSP_TABS.find((t) => t.id === id));
  /* #956：新約で選んでいた「辞書」は、旧約を開いただけでは出さず比較のまま。旧約で語か「辞書」のタブを押してから出す（S.otDict。保存しない） */
  const inspTab = () => { const ts = groupTabs(), want = S.ot && !S.otDict && cfg.insp.tab === 'dict' ? '' : cfg.insp.tab; return (ts.find((t) => t.id === want) || (!want && (ts.find((t) => t.id === 'cmp') || ts.find((t) => t.id !== 'dict'))) || ts[0] || INSP_TABS[0]).id; };   /* #959：タブを並べ替えていても比較から */
  /* いま画面に出す列。旧約では、データの無い用例の列を出さない（保存した並びは変えない）。辞書は旧約でも出す（#956） */
  function colsNow() {
    const a = cfg.cols.filter((c) => (c === INSP ? groupTabs().length > 0 : !(S.ot && colKind(c) === 'look' && !(c === 'look' && S.wit))));   /* #948：旧約でも、背景と証言の全文は「用例」の列（1つ目）に出す */
    return a.length ? a : ['read'];
  }
  /* その中身が入っている列（無ければ null。タブの列では、別のタブを出していることもある）。2つ以上あれば、1つ目（番号の無い列）を優先する。
     用例は番号の無い列だけ（語の詳細も入る列。2つ目からは xLook） */
  const colOf = (id) => { const a = colsNow(); return a.includes(id) ? id : isTab(id) && a.some((c) => colKind(c) === id) ? a.find((c) => colKind(c) === id) : isTab(id) && a.includes(INSP) && groupTabs().some((t) => t.id === id) ? INSP : null; };
  const colPane = (c) => (c ? main.querySelector(`:scope > .cmp-pane[data-col="${c}"]`) : null);
  const paneOf = (id) => (isMobile() ? null : colPane(colOf(id)));
  /* 記録の一覧を出す列：タブの列、無ければ比較・関連・辞書のいちばん右の列 */
  const recCol = () => { const a = colsNow(); return a.includes(INSP) ? INSP : a.filter((c) => isTab(colKind(c))).pop() || null; };
  /* 主となる本文の列（書き出し・「語の役割で読む」の対象）：番号の無い列、無ければいちばん左の本文 */
  const readCol = () => { const a = colsNow(); return a.includes('read') ? 'read' : a.find((c) => colKind(c) === 'read') || 'read'; };
  const readCols = () => (isMobile() ? 1 : colsNow().filter((c) => colKind(c) === 'read').length);
  /* 描いている本文の面の列（スマホ幅は1つだけ） */
  const colAt = (el) => { const p = el && el.closest('.cmp-pane'), c = p && p.dataset.col; return c && colKind(c) === 'read' ? c : 'read'; };
  const tabUnit = (t) => (t === 'cmp' ? (S.ot ? 'otcmp' : 'text') : t);
  /* その列にいま出す中身（表示単位） */
  function colUnit(c) {
    if (S.recView && c === recCol()) return 'collected';
    if (colKind(c) === 'read') return S.ot ? otFace(c) : 'read';
    if (colKind(c) === 'look' && c !== 'look') return 'lookup';
    if (c === 'look') return wordShown() ? 'word' : witShown() ? 'witness' : 'lookup';
    return tabUnit(c === INSP ? inspTab() : colKind(c));
  }
  /* 旧単位 → 新単位（本文の統合で消えた単位は text） */
  function legacyUnit(u) {
    if (typeof u !== 'string') return u;
    return (u === 'greek' || u === 'mine' || u === 'wo' || u.startsWith('tr:')) ? 'text' : u;
  }
  /* #666：旧い本文の面1つ（単位 u・密度 density）を、二本立てのどちらのタブ（と「○○を読む」の選択）にするか。
       文の構造／語の役割 → 「○○を読む」でそれ。本文の違い → 「○○を読む」でギリシャ語（違いは注釈として常に出る）。
       本文 × 訳文を隠す → ギリシャ語。本文 × 1訳のみ → その訳（旧画面と同じく、材料のうち先頭の訳）。本文 × 全訳 → 比較（材料はそのまま）。
     本文ジャンルでない単位（辞書・分布など）は null */
  function readFromLegacy(u, density, mats) {
    const x = legacyUnit(u);
    if (x === 'da' || x === 'role') return { unit: 'read', read: x };
    if (x === 'na28') return { unit: 'read', read: MAT_GREEK };
    if (x === 'read' || x === 'text') {
      if (x === 'read') return { unit: 'read', read: null };
      if (density === 'hide') return { unit: 'read', read: MAT_GREEK };
      if (density === 'one') {
        const first = CD.TRANSLATIONS.map((t) => 'tr:' + t.code).find((k) => mats.includes(k)) || mats.find(isMineMat);
        return { unit: 'read', read: first || MAT_GREEK };
      }
      return { unit: 'text' };
    }
    return null;
  }
  /* #666：保存済みの構成（c）の面の並び・モバイルの面を読み替える。「○○を読む」の選択は1つなので、PC の面で先に決まったものを優先し、
     2つ目以降の「読む」面は比較の面にする（同じ単位は2面に置かない）。材料（mats）・取り込んだ訳は変えない */
  function migrateRead(c, mats) {
    const density = typeof c.density === 'string' ? c.density : 'all';
    let read = validRead(c.read) ? c.read : null;
    const panes = (Array.isArray(c.panes) ? c.panes : COL_DEF).map((p) => {
      const r = readFromLegacy(p, density, mats);
      if (!r) return p;
      if (r.unit === 'read') { if (read && r.read && read !== r.read) return 'text'; if (r.read) read = r.read; }
      return r.unit;
    });
    const m = c.m && typeof c.m === 'object' ? c.m : {};
    const rl = readFromLegacy(typeof m.lane === 'string' ? m.lane : 'text', density, mats);
    if (rl && rl.unit === 'read' && rl.read && !read) read = rl.read;
    const lane = rl ? rl.unit : m.lane;
    return { panes, read: read || DEFAULT_CONFIG.read, lane };
  }
  /* 旧構成（mats が無い）から材料を作る（#603 仕様3）：
     text＝ギリシャ語＋trs の訳、greek＝ギリシャ語、tr:<訳>＝その訳、wo＝語順、mine＝比較セットの訳名すべて（無ければ取り込み済みの訳名）。
     どれも無い（本文系の面を置いていなかった）ときは、旧 text の中身（ギリシャ語＋trs）にする */
  function matsFromLegacy(c) {
    const trs = (Array.isArray(c.trs) ? c.trs : []).filter((x) => CD.TR_CODES.includes(x));
    const trsOr = trs.length ? trs : ['JA1955', 'WEB'];
    const m = c.m && typeof c.m === 'object' ? c.m : {};
    const srcs = [...(Array.isArray(c.panes) ? c.panes : COL_DEF), m.lane, m.split ? m.lower : null].filter((x) => typeof x === 'string');
    const out = [];
    const add = (k) => { if (validMat(k) && !out.includes(k)) out.push(k); };
    for (const u of srcs) {
      if (u === 'text') { add(MAT_GREEK); trsOr.forEach((x) => add('tr:' + x)); }
      else if (u === 'greek') add(MAT_GREEK);
      else if (u === 'wo') add(MAT_WO);
      else if (u.startsWith('tr:')) add(u);
      else if (u === 'mine') mineLabelsAll().forEach((l) => add('mine:' + l));
    }
    if (!out.length) { add(MAT_GREEK); trsOr.forEach((x) => add('tr:' + x)); }
    return out;
  }
  /* 端末に保存した取り込み済みの訳の訳名（全章）。比較セットの訳名を先に、無ければ取り込み済みの訳名。
     構成の読み込み（起動の最初）で使うため、下の「自分の訳文」の部品（TEXTS_KEY 等。まだ初期化前）には頼らず、同じ保存形式を直接読む */
  function mineLabelsAll() {
    const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
    let d = null;
    try { d = JSON.parse(localStorage.getItem('compare_texts_v2') || 'null'); } catch (_) { d = null; }
    if (!obj(d)) {
      /* v2 がまだ無い：旧形式 compare_mytext_v1 は「自分の訳文」という訳名で写される（textsLoad と同じ） */
      let v1 = null;
      try { v1 = JSON.parse(localStorage.getItem('compare_mytext_v1') || 'null'); } catch (_) { v1 = null; }
      return obj(v1) && Object.values(v1).some((vs) => obj(vs) && Object.values(vs).some((t) => typeof t === 'string' && t !== '')) ? ['自分の訳文'] : [];
    }
    const set = [], ent = [];
    for (const c of Object.values(d)) {
      if (!obj(c)) continue;
      if (Array.isArray(c.set)) c.set.forEach((l) => { if (typeof l === 'string' && l && !set.includes(l)) set.push(l); });
      if (Array.isArray(c.entries)) c.entries.forEach((e) => { if (obj(e) && typeof e.label === 'string' && e.label && !ent.includes(e.label)) ent.push(e.label); });
    }
    return set.length ? set : ent;
  }
  /* 旧い版の画面が同じ構成を読んでも開けるように、trs（材料の訳）と m.tr（材料の最初の訳、無ければ口語訳）を材料から写しておく */
  function syncLegacy(o) {
    const trs = o.mats.filter(isTrMat).map((k) => k.slice(3));
    o.trs = trs.slice(0, CD.MAX_TRANSLATIONS);
    o.m = Object.assign({}, o.m, { tr: trs[0] || 'JA1955' });
    o.layout = o.cols.includes(INSP) ? '2h' : '1';
    o.panes = PANES[o.layout].slice();
    return o;
  }
  function saveConfig() {
    syncLegacy(cfg);
    try { localStorage.setItem(STORE_KEY, JSON.stringify(cfg)); } catch (_) { /* 保存できない環境では復元しない（静寂） */ }
    /* アカウント基盤（#580）：保存先が「アカウント」のときだけ、構成（設定同期）をアカウントへも上げる */
    if (window.Account) window.Account.notifyLocalChange(STORE_KEY);
  }
  const colWeight = (c) => cfg.colw[c] || COL_W[c] || 1;

  let cfg = loadConfig();
  /* アカウント基盤（#580）：構成は「設定同期」（レーン構成・表示設定）。保存先が「アカウント」のとき、起動時にアカウント側が新しければ
     端末内へ反映し、この画面は起動時に構成を読む作りのため一度だけ読み込み直す（連続の読み込み直しはしない） */
  if (window.Account) {
    window.Account.linkLocalSetting({
      service: 'prep', settingKey: 'prep.compare_config', storageKey: STORE_KEY,
      onRemoteApplied() {
        try { if (sessionStorage.getItem('cmp_acct_reloaded') === '1') return; sessionStorage.setItem('cmp_acct_reloaded', '1'); } catch (_) { return; }
        location.reload();
      },
    });
  }

  /* ───────── 実行時の状態 ───────── */
  const S = {
    ref: null,            /* { book, ch, from, to } */
    span: null,           /* 章またぎの箇所（#643）：{ book, ch, from, ch2, to2 }。開いているのはその中の1章（ref） */
    tokens: [],           /* 章の全トークン */
    range: [],            /* 範囲内のトークン */
    verses: [],           /* 範囲内の節番号 */
    chapterVerses: [],    /* 章の節番号 */
    byTid: new Map(),     /* tokenId → token */
    byVid: new Map(),     /* verseId → token */
    selVid: null,         /* 選択トークン（verseId） */
    selVerse: null,       /* 選択節（番号） */
    selMade: false,       /* #662：利用者が節・語を選んだか（箇所を開いた直後の先頭節は「選んだ」に数えない） */
    dictVerse: null,      /* 辞書に出している節 */
    gen: 0,               /* 描画世代（古い非同期の描画を捨てる） */
    ot: false,            /* #595：旧約の箇所（自分の訳文のレーンだけ） */
    heb: null,            /* #693：赤版（FishGate の利用者全員。#980）。旧約の箇所でヘブライ語本文を出すとき { data, sel }、読めなかったとき { error }。出さないときは null */
    otTr: null,           /* #730：旧約の箇所の内蔵の訳（口語訳）。{ JA1955: { verses } | null }。読めなかった訳は null（失敗の文を出す）。新約の箇所では null */
    lxx: null,            /* #757：旧約の箇所の七十人訳（CompareLxx.load の戻り値。出す章だけ）。読めた章だけを持つ */
    lxxSel: null,         /* #758：詳細を開いている七十人訳の語（「七十人訳の節/語の位置」） */
    otColl: false,        /* #720：旧約の箇所で「記録」の面に切り替えているか（スマホ幅だけ。保存しない） */
    recView: false,       /* #901：タブの列に記録の一覧を出しているか（PC だけ。保存しない） */
    wd: null,             /* #922：語の詳細に出している語（verseId）。null＝閉じている。保存しない */
    solo: null,           /* #927：新しいタブで開いた「中身だけのページ」。{ kind: 'word'（語の詳細）| 'use'（用例の結果）, key: '節.語の位置' }。null＝ふつうの画面 */
    side: null,           /* #901：左の面を、幅などで決まる状態と違うほうへ一時的に開いた・閉じた（null＝決まりどおり） */
    look: false,          /* #738：調べた結果・条件の質問の画面を、辞書タブの中に出しているか */
    otRead: null,         /* #705：「○○を読む」で選んでいるもの（'heb'｜'mine'＝自分の訳文｜'mine:訳名'）。null＝端末内の保存（compare_ot_read_v1）か既定のヘブライ語 */
    revealVid: null,      /* #616：語を押した直後（語タブで該当行を出して点滅させる対象） */
    roleLayer: false,     /* #682：「語の役割で読む」の独立レイヤーを開いている（この画面を開いている間だけ。先頭の本文の面に出す。本文のタブ・選択は変えない） */
    linkBack: null,       /* #685：並行箇所・相互参照から開いたときの、元の箇所（{ ref, span, label }）。箇所バーの「← 戻る」に使う。
                             #739：「調べる」の結果から開いたときは lk＝true・箇所の鍵 key・面 unit・その前の戻り先 prev も持つ（戻ると選んでいた語まで戻る）
                             #695：Greekn の検索から開いたときは、元の箇所で選んでいた語（sel：「節.語の位置」）も持つ */
    searchBack: null,     /* #695：Greekn の検索結果から開いたときの、検索結果の URL（/ja/search/…）。箇所バーの「← 検索結果に戻る」に使う */
    searchHit: '',        /* #695：検索結果から開いたときのヒットの語（「節.語の位置」）。再読み込みでも同じ語を選ぶため URL に残す */
    panel: null,          /* #775：スマホ幅のパネルで開いているタブ（'xref'｜'dict'｜'cmp'。null＝閉じている。保存しない） */
    pnR: null,            /* #775：パネルの高さ（画面の高さに対する比）。null＝既定（PN_DEF） */
    naFocus: null,        /* #969：「*」などから注記の面を開くとき、描き終えたら見える位置へ寄せる節 */
    xrefMore: '',         /* #685：相互参照を全部出している節（「書.章:節」）。既定は CompareLinks.XREF_DEFAULT 件まで */
    relSide: '',          /* #896・#948：「関連箇所」で並行箇所以外を選んでいる側と範囲（「側|書.章:節-節」。側＝xr｜bg）。ほかの範囲では既定の並行箇所 */
    wit: null,            /* #948：全文を開いている「背景と証言」の抜粋ID（PC は4つ目の面、スマホ幅はパネルの「関連」の中身と入れ替わる）。null＝開いていない */
    witMore: '',          /* #948：「もっと見る」で全部を出した見出し（「範囲|bg,later」） */
    anchors: null,        /* #664：レイアウトを組み直す前に控えた本文の位置（{ gen, map: { 単位 → 位置 } }）。描き終えた面から当てて消す */
  };

  /* ───────── 取得（キャッシュ付き。表示する単位が要るときだけ呼ぶ） ───────── */
  const _cache = new Map();
  /* オフライン化（#552）：つながらず端末にも無かった取得を覚えておき、失敗の表示を「接続が必要」に切り替える。
     /prep/sw.js はその場合に X-Prep-Offline 付きの 503 を返す。SW の無い環境ではブラウザのオフライン状態で判断する。
     失敗した取得は覚えない（つながったら開き直しで取り直せるように）。 */
  let _offlineMiss = false;
  function getJson(url) {
    if (!_cache.has(url)) {
      const p = fetch(url).then((r) => {
        if (r.ok) return url.startsWith('/bible_data/nt/') ? r.json().then(NtCorrections.apply) : r.json();   /* #827：新約原文の語の訂正表を重ねる */
        if (r.headers.get('X-Prep-Offline')) _offlineMiss = true;
        return null;
      }).catch(() => { if (navigator.onLine === false) _offlineMiss = true; return null; })
        .then((d) => { if (d == null) _cache.delete(url); return d; });
      _cache.set(url, p);
    }
    return _cache.get(url);
  }
  const isOffline = () => navigator.onLine === false || _offlineMiss;
  const OFFLINE_MSG = 'オフラインのため表示できません。この箇所のこの画面はまだ端末に保存されていません。接続してから開いてください。';
  /* 取得に失敗したときの面の文言（オフラインなら接続が必要な旨） */
  const failHtml = (msg) => `<p class="cmp-empty">${esc(isOffline() ? OFFLINE_MSG : msg)}</p>`;
  const chapterUrl = (b, c) => `/bible_data/nt/${b}/${c}.json`;
  const trUrl = (code, b, c) => `/translations/${code}/${b}/${c}.json`;
  /* #876：訳文の区間 → ギリシャ語の語の対応付け（リーダーと同じデータ）。FishGate で使うのは口語訳と WEB。ほかの訳は取得しない */
  const ALIGNED_TR = ['JA1955', 'WEB'];
  const alignOf = (code) => (ALIGNED_TR.includes(code) ? getJson(`/assets/data/alignment/${code}/${S.ref.book}/${S.ref.ch}.json`) : null);
  /* #595：旧約の物差し（節ごとの文字数だけ。scripts/build-compare-ruler.cjs の生成物）。書ごとに1ファイル、必要な書だけを取得する */
  const rulerUrl = (code, b) => `/assets/data/compare-ruler/${code}/${b}.json`;
  const isOT = (key) => typeof SB_BOOKS !== 'undefined' && Array.isArray(SB_BOOKS.ot) && SB_BOOKS.ot.some((b) => b.key === key);
  const dictData = {
    senseMap: () => getJson('/assets/data/igsd/sense-map.json'),
    alias: () => getJson('/assets/data/igsd/strong-alias.json'),
    proper: () => getJson('/assets/data/proper-nouns/identifications.json').then((d) => (d && d.entries) || null),
    na28: () => getJson('/assets/data/na28-judgments.json'),
    byAuthor: () => getJson('/assets/data/igsd/sense-by-author.json'),
    cooc: () => getJson('/assets/data/igsd/cooccurrence.json'),
    syntax: () => getJson('/assets/data/igsd/syntax-patterns.json'),
    domains: () => getJson('/assets/data/igsd/sense-domains.json'),
    index: () => getJson('/assets/data/igsd/index.json'),
    lemma: (strong) => getJson(`/assets/data/igsd/lemmas/${strong}.json`),
    registry: () => getJson('/assets/data/syntax-registry.json'),
    axes: () => getJson('/assets/data/grammar-axes.json'),
  };
  /* 取得済み lemma の同期参照（buildCards 用） */
  const _lemmaDone = new Map();
  async function ensureLemmas(strongs) {
    await Promise.all(strongs.map(async (s) => { if (!_lemmaDone.has(s)) _lemmaDone.set(s, await dictData.lemma(s)); }));
  }

  /* ───────── 語の役割で読む：公開可否 ─────────
     仕様（#543 改訂3）どおり rk-availability.json の章×デバイスの値だけで決める（PC＝pc、900px 以下＝sp）。
     リーダー本体の「PC では一旦非表示」（reading-support.js の _roleReadingAvailableFor、2026-10-31）は
     リーダーの方針なので、この画面では使わない。リーダーの描画部品が内部で呼ぶ同名関数は、この画面の中でだけ
     同じ規則に差し替える（リーダー本体のファイルは変えない）。 */
  function rkAvailable(book, ch) {
    const a = window._rkAvail;
    if (!a || !book || ch == null) return false;
    const dev = window.innerWidth <= 900 ? 'sp' : 'pc';
    return !!(a[book] && a[book][String(ch)] && a[book][String(ch)][dev]);
  }
  window._roleReadingAvailableFor = rkAvailable;
  const roleAvailableHere = () => !!S.ref && rkAvailable(S.ref.book, S.ref.ch);
  function unitAvailable(id) {
    return !!UNIT_LABEL[id];   /* 削除済みの単位（旧構成の使徒教父など）は無いものとして扱う */
  }
  /* #666：「○○を読む」でいま出すもの。取り込んだ訳はこの章に取り込んだものだけ。
     出せないときはギリシャ語を出す（保存した選択 cfg.read は変えない。出せる箇所へ移れば戻る） */
  function readNow(c = isMobile() ? 'read' : readCol()) {
    const k = c === 'read' ? cfg.read : (cfg.cv[c] && cfg.cv[c].nt) || readDef(c, readNow('read'), [MAT_GREEK, 'tr:JA1955', 'tr:WEB', MAT_WO]);
    if (isMineMat(k) && !mineChapterLabels().includes(k.slice(5))) return isMobile() ? ntTabs()[0] : MAT_GREEK;   /* #869：スマホはタブにあるものへ */
    return validRead(k) ? k : MAT_GREEK;
  }
  /* #955：2つ目からの本文の列の、まだ選んでいないときに読むもの：1つ目と違うものを順に（原文と日本語が並ぶ） */
  function readDef(c, first, list) { const a = list.filter((k) => k !== first); return a[(Number(c.split('~')[1]) - 2) % a.length] || first; }
  /* 1つ目の読むものを替える前に、2つ目からの列がいま出しているものを覚える（つられて替わらないように） */
  function readKeep() {
    const k = S.ot ? 'ot' : 'nt', cv = Object.assign({}, cfg.cv);
    for (const c of cfg.cols) if (colKind(c) === 'read' && c !== 'read' && !(cv[c] && cv[c][k])) cv[c] = Object.assign({}, cv[c], { [k]: S.ot ? otReadNow(c) : readNow(c) });
    return cv;
  }
  /* 本文の列 c（2つ目から）の読むものを替える。ほかの列は描き直さず、読んでいた節を保つ */
  function setReadCol(c, v) {
    const k = S.ot ? 'ot' : 'nt', now = S.ot ? otReadNow(c) : readNow(c);
    if (v === now || (!S.ot && !validRead(v))) return;
    const at = captureAnchor($('.cmp-body', colPane(c)));
    cfg = Object.assign({}, cfg, { cv: Object.assign({}, cfg.cv, { [c]: Object.assign({}, cfg.cv[c], { [k]: v }) }) });
    anchorNext(c, at);
    recols({});
  }
  /* これから作る列 c を、位置 at（別の本文の位置）で開く */
  function anchorNext(c, at) {
    if (!at || at.top != null) return;
    if (!S.anchors || S.anchors.gen !== S.gen) S.anchors = { gen: S.gen, map: {} };
    const u = colUnit(c);
    S.anchors.map[`${u}@${c}`] = at;
    if (S.anchors.used) S.anchors.used.delete(`${u}@${c}`);
  }
  function readName(k) {
    if (READ_NAMES[k]) return READ_NAMES[k];
    if (SLOT_NAMES[k]) return SLOT_NAMES[k];
    if (isTrMat(k)) return TR_BY_CODE[k.slice(3)].short;
    if (isMineMat(k)) return k.slice(5);
    return READ_NAMES.greek;
  }
  /* #869：この章で出せるタブ（手元の訳は章ごとの保存なので、この章に無い訳名は出さない。タブの保存は消さない） */
  function ntTabs() {
    const here = mineChapterLabels();
    const t = cfg.tabs.filter((k) => !isMineMat(k) || here.includes(k.slice(5)));
    return t.length ? t : [MAT_GREEK];
  }

  /* ───────── DOM ───────── */
  const $ = (sel, el) => (el || document).querySelector(sel);
  const root = $('#cmp-root');
  const main = $('#cmp-main');

  function isMobile() { return MOBILE_Q.matches; }

  /* 今の画面で表示している単位（PC＝面の割り当て、モバイル＝単独 or 上下分割） */
  function visibleUnits() {
    /* #595：旧約の箇所は、持ち込み本文のレーン（自分の訳文）だけを出す（原語・辞書など新約側のデータは無い）。
       #693：本人のアカウントで赤版を読める書（#975 から旧約39書）は、同じ1面のタブ［ヘブライ語｜自分の訳文］で切り替える。
       #701：そのタブに「1節ずつ比較して読む」（ヘブライ語と取り込んだ訳を節ごとに並べる）を足した［ヘブライ語｜1節ずつ比較して読む｜自分の訳文］ */
    if (S.ot) {
      /* #720：旧約でも「記録」を使える。スマホは記録の1面に切り替える。PC は新約と同じ列（#944） */
      if (isMobile()) return [S.otColl ? 'collected' : otFace()];
    } else if (isMobile()) {
      /* #775：土台は本文（read）か記録（collected）の1面だけ。保存済みの構成がほかの単位（比較・語義など）でも本文で開く（構成は書き換えない） */
      return [cfg.m.lane === 'collected' ? 'collected' : 'read'];
    }
    return colsNow().map(colUnit);
  }
  /* #730：口語訳を材料に足したので、ヘブライ語の有無（赤版）に関わらずタブ［○○を読む｜1節ずつ］を出す。読む面の中身は otReadNow() で決まる */
  function otFace(c) {
    const rn = otReadNow(c);
    return rn === 'heb' ? 'heb' : rn.startsWith('tr:') || rn === LXX_KEY ? 'otread' : 'mine';
  }
  /* PC で、その中身がいま見えているか */
  const showsUnit = (...us) => !isMobile() && !!S.ref && visibleUnits().some((u) => us.includes(u));

  /* ───────── 箇所バー ───────── */
  /* #595：旧約39書も並べる（ot＝true）。旧約は経路C（bible.com の共有）の貼り付けと「自分の訳文」のレーンだけで使う */
  function bookList() {
    if (typeof SB_BOOKS === 'undefined' || !SB_BOOKS.nt) return [];
    const nt = SB_BOOKS.nt.map((b) => ({ key: b.key, name: b.name, chapters: b.ch }));
    const ot = (SB_BOOKS.ot || []).map((b) => ({ key: b.key, name: b.name, chapters: b.ch, ot: true }));
    return nt.concat(ot);
  }
  function renderBar() {
    if (S.solo) return;   /* #927 */
    if (isMobile()) { renderMobileBar(); syncLook(); return; }
    const dl = $('#cmp-dockl');
    if (dl) { dl.innerHTML = ''; dl.hidden = true; }
    /* #941：PC のヘッダーは左の面の右側だけ。FishGate（ホームへの戻り）は左の面の一番上（paintSide）。
       #944：箇所名は1つ目の列の左端、命題の欄は2つ目の列の左端にそろえる（--cmp-c1。alignBar）。列が1つのときは箇所名のすぐ右。
       #954：前／次の範囲のボタンは置かない。箇所を移る入口は、箇所名を押して開く箇所シートの1つだけ（PC・スマホとも。本文の末尾にも置かない）
       右端は「メモ」（中身は syncPanelRec）と「書き出す」の2つだけ（#954：アイコン。読み上げの名前は「メモ」「書き出す」。書き出しは新しいタブ）。アカウントは左の面の「設定」の中（viewHtml） */
    $('#cmp-bar').innerHTML = `
      <div class="cmp-bar-place">
        ${barPlaceHtml()}
        ${chapterLinkHtml('cmp-chapter-bar app-btn app-btn--sm app-btn--ghost')}
        ${shelfOn() && !chapterLinkUrl() ? '<button type="button" class="cmp-btn app-btn app-btn--sm app-btn--ghost" data-act="shelf">' + shelfLabel() + '</button>' : ''}
        ${S.searchBack ? `<span class="cmp-bar-break" aria-hidden="true"></span><a class="cmp-btn cmp-linkback cmp-searchback app-btn app-btn--sm" href="${esc(S.searchBack)}" data-search-back title="検索結果に戻る（Greekn）" aria-label="検索結果に戻る"><span>← 戻る<span class="cmp-linkback-l">（検索結果）</span></span></a>` : ''}
        ${S.linkBack ? `<button type="button" class="cmp-btn cmp-linkback app-btn app-btn--sm" data-act="link-back" title="${esc(S.linkBack.label)}へ戻る" aria-label="${esc(S.linkBack.label)}へ戻る">← 戻る<span class="cmp-linkback-l">（${esc(S.linkBack.label)}）</span></button>` : ''}
      </div>
      <div class="cmp-bar-right">
        ${PE.fieldHtml('cmp-bar-prop')}
        <div class="cmp-bar-tools">
          <span class="cmp-pn-rec" role="status"></span>
          <a class="cmp-btn cmp-btn-primary cmp-export-b app-btn app-btn--primary app-btn--sm app-btn--icon app-btn--raised" data-act="export" href="${esc(exportUrl())}" target="_blank" rel="noopener" aria-label="書き出す" title="書き出す">${ICO('export', 20)}</a>
        </div>
      </div>
      ${placeSheetHtml()}`;
    syncPanelRec();
    if (S.placeOpen && S.pk) pkRender();
  }
  /* #941：ヘッダーの箇所名（「ヨハネの福音書 3:16–18」）。PC で箇所を開く入口はこれ1つ */
  function barPlaceHtml() {
    const r = S.ref;
    const name = (bookList().find((x) => x.key === r.book) || {}).name || r.book;
    const label = `${name} ${r.ch}:${r.from}${r.to !== r.from ? '–' + r.to : ''}`;
    return `<button type="button" class="cmp-barplace app-btn app-btn--ghost" data-act="place" aria-haspopup="dialog" aria-expanded="${!!S.placeOpen}" aria-controls="cmp-place" title="箇所を選ぶ（書・章・節）"><span>${esc(label)}</span>${ICO('down', 16)}</button>`;
  }
  /* #725・#808・#941：箇所シート（PC とスマホで同じ中身）。上の［書｜章｜節］で面を切り替える。書は一覧、章と節は5列の数字の格子。
     節は範囲で選び、「開く」で移る。面の中身は pkRender（選んでいる途中の状態 S.pk から描く。シートを開いたまま描き直しても選んでいる途中を失わない）。
     「残した箇所」（#880）はスマホだけ（PC は左の面のピン留めがある） */
  function placeSheetHtml() {
    return `<div class="cmp-sheet cmp-pk" id="cmp-place" role="dialog" aria-modal="true" aria-labelledby="cmp-place-h"${S.placeOpen ? '' : ' hidden'}>
        <div class="cmp-sheet-bg" data-act="place-close"></div>
        <div class="cmp-sheet-p cmp-pk-p">
          <div class="cmp-sheet-h"><b id="cmp-place-h">箇所</b><button type="button" class="cmp-ibtn app-btn app-btn--ghost app-btn--icon" data-act="place-close" aria-label="閉じる" title="閉じる">${ICO('close', 22)}</button></div>
          ${isMobile() ? '<div class="cmp-chips" id="cmp-chips" role="region" aria-label="残した箇所"></div>' : ''}
          <div class="cmp-pk-parts" id="cmp-pk-parts" role="group" aria-label="旧約・新約">${[['ot', '旧約'], ['nt', '新約']].map(([k, l]) => `<button type="button" class="cmp-pk-part app-menu-item" data-act="pk-part" data-v="${k}" aria-controls="cmp-pk-book">${l}</button>`).join('')}</div>
          <div class="cmp-pk-steps" id="cmp-pk-steps" role="group" aria-label="選ぶもの">${['book', 'ch', 'v'].map((k) => `<button type="button" class="cmp-pk-step app-menu-item" data-act="pk-step" data-v="${k}" aria-controls="cmp-pk-${k}"></button>`).join('')}</div>
          <p class="cmp-pk-hint" id="cmp-pk-hint" hidden>始めの節、続けて終わりの節を押すと範囲になります。</p>
          <div class="cmp-pk-cols">
            <div class="cmp-pk-col cmp-pk-cb" id="cmp-pk-book" role="group" aria-label="書" hidden></div>
            <div class="cmp-pk-col cmp-pk-grid" id="cmp-pk-ch" role="group" aria-label="章" hidden></div>
            <div class="cmp-pk-col cmp-pk-grid" id="cmp-pk-v" role="group" aria-label="節" hidden></div>
          </div>
          <div class="cmp-pk-foot">
            <button type="button" class="cmp-pk-go app-btn app-btn--primary app-btn--lg app-btn--raised" data-act="pk-go"></button>
          </div>
        </div>
      </div>`;
  }

  /* ───────── スマホの操作の置き場（#719 段階1 の1段の上部バーを、#723 段階2 で画面下へ移した）─────────
     上部バーは無い（本文が画面の上端から始まる）。操作は画面下に浮くピルの重なり（Apple Music のナビの上下の形）：
       ナビの上＝切り替えの帯（読む画面だけ。#775：renderPanel。閉じているあいだは左端に箇所のボタン）、
       ナビの行＝左に丸ボタン「…」（頻度の低い操作のメニュー）、右に下部ナビのピル（#cmp-mnav）。
       戻る（検索結果・並行箇所などから開く前の箇所へ）は、戻れるあいだだけ「…」がその場で「←」に替わる（dockLeftHtml。#880 で画面の上の行から移した）。
     #cmp-bar は見えない入れ物として、シート（箇所・メニュー・書き出す）だけを持つ（シートは画面に固定して出す）。
     #725・#808：箇所シートは書 → 章 → 節の順に1面ずつ（章と節は5列の数字の格子。#941 から PC も同じシート） */
  const ICO = (name, size, extra) => (window.PrepIcons ? window.PrepIcons.svg(name, Object.assign({ size: size || 20 }, extra || {})) : '');
  function placeShortName() {
    const r = S.ref;
    const short = (typeof BOOK_SHORT !== 'undefined' && BOOK_SHORT[r.book]) || ((bookList().find((x) => x.key === r.book) || {}).name) || r.book;
    return `${short} ${r.ch}:${r.from}${r.to !== r.from ? '–' + r.to : ''}`;
  }
  /* #719：アバター（共通部品 PrepIcons.avatar。ダッシュボードと同じ）。#723：スマホでは「…」のメニューの「アカウント」の中に出す */
  const acctUser = () => (window.Account && window.Account.user ? window.Account.user() : null);
  function avatarHtml() {
    return window.PrepIcons ? window.PrepIcons.avatar(acctUser()) : '';
  }
  /* #951：アカウントの入口の人の形を、画像か頭文字が出せるときだけアバターに替える（出せなければ今のアイコンのまま）。
     el はアイコンを入れる span（fallback はそのアイコンの HTML）。PC は「設定」の中の行がアバターを出す（#944。accountHtml） */
  function paintFace(el, fallback) {
    const PI = window.PrepIcons, u = acctUser();
    if (!el || !PI || !PI.hasFace(u)) return;
    el.innerHTML = PI.avatar(u, fallback);
    el.classList.add('fg-av');
    PI.bindAvatar(el, u, fallback);
  }
  /* 帯の箇所の名前。書の名前が4字以内（申命記・創世記など）ならそのまま、長ければ短い名前。まだ入らない分は書の名前を「…」で省き（頭の3字は残す）、
     それでも入らないときだけ節の終わり側を省く（CSS） */
  function placeBandParts() {
    const full = (bookList().find((x) => x.key === S.ref.book) || {}).name || '';
    const label = placeShortName(), i = label.lastIndexOf(' ');
    return { name: full && full.length <= 4 ? full : label.slice(0, i), num: label.slice(i) };
  }
  /* 箇所のボタン（閉じている帯の左端）。押すと箇所シート */
  function placeBtnHtml() {
    const p = placeBandParts();
    return `<button type="button" class="cmp-place-b" data-act="place" aria-haspopup="dialog" aria-expanded="${!!S.placeOpen}" aria-controls="cmp-place" title="箇所を選ぶ（書・章・節）"><span class="cmp-place-t"><span class="cmp-place-n${p.name.length <= 2 ? ' is-short' : ''}">${esc(p.name)}</span><span class="cmp-place-r">${esc(p.num)}</span></span>${ICO('down', 16)}</button>`;
  }
  /* ナビの行の左の丸ボタン。ふだんは「…」（メニュー）。#880（本人の決定）：相互参照・検索結果・箇所シート・残した箇所などから移ってきて、
     戻れるあいだだけ、同じ場所が「←」（戻る。濃い色）に替わる。戻り先が無くなると「…」に戻る。
     戻るは1つだけ：検索結果から開いたときは検索結果へ（直前の画面）、それ以外は元の箇所へ */
  function dockLeftHtml() {
    const b = S.linkBack;
    if (S.searchBack) return `<a class="cmp-cbtn is-back cmp-linkback cmp-searchback" href="${esc(S.searchBack)}" data-search-back title="検索結果に戻る（Greekn）" aria-label="検索結果に戻る">${ICO('back', 24)}</a>`;
    if (b) {
      const l = `元の箇所（${esc(chipLabel(b.path || CD.placePath(b.span || b.ref)))}）へ戻る`;
      return `<button type="button" class="cmp-cbtn is-back cmp-linkback" data-act="link-back" title="${l}" aria-label="${l}">${ICO('back', 24)}</button>`;
    }
    return `<button type="button" class="cmp-cbtn cmp-more-b" data-act="settings" aria-haspopup="dialog" aria-expanded="false" aria-controls="cmp-settings" aria-label="メニュー（アカウント・使い方・FishGateについて）" title="メニュー">${ICO('more', 24)}</button>`;
  }
  function renderMobileBar() {
    $('#cmp-bar').innerHTML = `
      <div class="cmp-settings cmp-sheet cmp-msheet" id="cmp-settings" role="dialog" aria-modal="true" aria-labelledby="cmp-menu-h" hidden><div class="cmp-sheet-bg" data-act="settings-close"></div><div class="cmp-sheet-p">${mobileMenuHtml()}</div></div>
      ${placeSheetHtml()}
      ${PE.panelHtml(true)}`;
    if (S.placeOpen && S.pk) pkRender();
    const dl = $('#cmp-dockl');
    if (dl) {
      const had = dl.contains(document.activeElement);
      dl.innerHTML = dockLeftHtml(); dl.hidden = false;
      if (had) dl.firstElementChild.focus({ preventScroll: true });   /* #880：戻るを押した後、焦点は替わった「…」へ */
    }
    /* 「…」のアカウントの円形のアバター：画像が読めなければ頭文字に戻す（#719 の上部バーのアバターと同じ） */
    if (window.PrepIcons) window.PrepIcons.bindAvatar($('#cmp-macct .cmp-avatar'), acctUser());
    /* #951：メニューの「アカウント」の行（スマホの入口）のアイコンも */
    const row = $('#cmp-settings [data-act="m-acct"] > svg');
    if (row && window.PrepIcons && window.PrepIcons.hasFace(acctUser())) {
      const face = document.createElement('span');
      face.className = 'cmp-avatar cmp-avatar-row';
      face.setAttribute('aria-hidden', 'true');
      const icon = row.outerHTML;
      row.replaceWith(face);
      paintFace(face, icon);
    }
    /* 帯の箇所名も写し直す（箇所を移ったとき・シートの開閉） */
    document.querySelectorAll('#cmp-pn .cmp-place-b').forEach((x) => { x.outerHTML = placeBtnHtml(); });
    document.querySelectorAll('#cmp-pn .cmp-pn-prop').forEach((x) => { x.outerHTML = PE.btnHtml('cmp-pn-prop'); });
    document.querySelectorAll('#cmp-pn .cmp-pn-ch').forEach((x) => { x.outerHTML = chapterLinkHtml('cmp-pn-ch'); });
    renderChips();   /* #880：箇所シートの中の「残した箇所」 */
  }
  /* ───────── #958：ワークスペース＝説教準備1件 ─────────
     1つのワークスペースが箇所を1つ以上と命題を1つ持ち、記録は作ったワークスペースの番号を持つ（app/prep/workspace-store.js）。
       ・開いた箇所を持つワークスペースのうち最後に開いたものを開く。無ければその箇所で作る（作る操作は置かない。入口は、これまでの「箇所を開く」だけ）。
       ・この画面の中で別の箇所へ移っても（箇所シート・前後・相互参照など）同じワークスペースのまま。箇所の一覧に入るのは「＋ この箇所を加える」を押したときと、そこで記録したとき。
       ・番号は URL の ?ws= に持つ（再読み込み・新しいタブ・ブラウザの「戻る」のため）。
     表が無い（SQL の実行前）・読めないときは S.ws が null のままで、これまでどおり箇所ごとに動く（履歴・残した箇所・箇所ごとの命題） */
  const WS = window.PrepWorkspaces || null;
  const WS_WAIT_MS = 4000;
  let wsWant = new URLSearchParams(location.search).get('ws') || '';   /* 起動時の URL の番号（1回だけ使う） */
  const work = () => (WS && S.ws ? WS.get(acct(), S.ws) : null);
  const wsNone = () => !WS || WS.state(acct()) === 'none';
  const workLabel = (w, max) => WS.label(w.places.map((p) => chipLabel(p.path)), max);
  const wsQuery = (extra) => { const q = [S.ws ? `ws=${S.ws}` : '', extra || ''].filter(Boolean).join('&'); return q ? `?${q}` : ''; };
  /* 開いた箇所のワークスペースを決める。1度決まったら、別のワークスペースを選ぶまで変わらない */
  async function settleWork(path) {
    const A1 = acct();
    if (!WS || !A1 || !A1.user()) return;
    if (!work()) {
      await Promise.race([WS.load(A1), new Promise((ok) => setTimeout(ok, WS_WAIT_MS))]);
      pickWork(path);
    }
    if (S.ws && !S.solo) WS.open(A1, S.ws, path);
  }
  let picking = false;
  function pickWork(path) {
    const A1 = acct();
    if (!WS.ready(A1)) return;
    picking = true;
    if (!S.solo) chipsMove();
    /* Greekn の検索結果から開いたときは、調べ始めた箇所のワークスペースのまま */
    const back = searchCtx && searchCtx.back && CD.placePath(searchCtx.back, searchCtx.back.to === Infinity);
    let w = WS.resolve(A1, back || path, wsWant);
    if (!w && back) w = WS.resolve(A1, path, '');
    if (!w && !S.solo) w = WS.create(A1, path);   /* 中身だけのページ（#927）では作らない */
    wsWant = '';
    S.ws = w ? w.id : null;
    picking = false;
  }
  /* 読み込みが後から終わった・ほかの端末の変更を読み直した・加えた・外した */
  if (WS) WS.onChange(() => {
    if (!S.ref || !S.shown || gated || picking) return;
    if (!work() && WS.ready(acct())) {
      pickWork(placePathNow());
      if (S.ws) { if (!S.solo) WS.open(acct(), S.ws, placePathNow()); writeUrl(); renderBar(); collRefresh(); if (S.solo && S.solo.kind === 'export') exportTab(); }
    }
    repaintSide(); renderChips(); PE.refresh();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && WS && !gated && S.ref && !S.solo) WS.load(acct(), 30000); });
  /* 記録した箇所は、そのワークスペースの箇所になる（移っただけの箇所で記録したとき） */
  if (WS && window.Account && window.Account.collected) window.Account.collected.onAdd = (row) => {
    const w = row && row.workspace_id && WS.get(acct(), row.workspace_id);
    if (!w || row.place_from == null) return;
    const same = (r) => r && r.book === row.book && Number(row.chapter) >= r.ch && Number(row.chapter) <= (r.ch2 || r.ch) && CD.inRecordPlace(row, CD.placeInChapter(r, row.chapter));
    if (w.places.some((p) => same(CD.parsePlacePath(p.path, bookList())))) return;
    const span = S.span && same(S.span);
    if (!span && row.place_to == null && Number(row.place_from) !== 1) return;   /* 章またぎの一部で、もうその範囲を開いていない */
    const path = span ? CD.placePath(S.span)
      : CD.placePath({ book: row.book, ch: Number(row.chapter), from: Number(row.place_from), to: Number(row.place_to) }, row.place_to == null);
    WS.add(acct(), w.id, path).catch(() => { /* 記録は保存できている。箇所は「＋ この箇所を加える」で加えられる */ });
  };
  const addPlace = () => WS.add(acct(), S.ws, placePathNow()).then(() => true, () => { showToast('箇所を加えられませんでした。接続を確かめて、もう一度お試しください。'); return false; });
  const dropPlace = (path) => WS.remove(acct(), S.ws, path).then(() => true, () => { showToast('箇所を外せませんでした。接続を確かめて、もう一度お試しください。'); return false; });
  /* 別のワークスペースを開く。最後に開いていた箇所から */
  function workGo(id) {
    const w = WS.get(acct(), id);
    if (!w || id === S.ws) return;
    const path = WS.has(w, w.last) ? w.last : w.places[0].path;
    const back = jumpBack();
    S.ws = id;
    placeGo(path, back);
  }

  /* ───────── #727・#880：残した箇所（スマホ幅だけ）─────────
     残しておきたい箇所を、箇所シートの上のほうに［箇所名 ×］のチップで並べる（横スクロール、スクロールバーなし）。
       ・#880（本人指示）：画面の上端の帯はやめて、箇所シート（下の帯の箇所名）の中へ移した。最初の箇所の自動追加（#869）もやめ、
         「＋ この箇所を残す」を押したときだけ入る。元の箇所へは「…」の場所に出る「←」で戻る（jumpBack）。
       ・#890：今開いている箇所は並べない（タブの［書／章／節］が示す。保存はそのまま）。残していない間だけ「＋ この箇所を残す」を出し、
         並べるものもボタンも無ければ枠ごと出さない。
       ・チップを押すとその箇所へ移ってシートを閉じる（材料・記録の対象は箇所に追随する）。×で外す。
     箇所は箇所URLのパス（/prep/rom/3-21-26・章全体 /prep/jhn/1・章またぎ /prep/luk/1-1-2-3）で持つ。
     保存はこの端末の localStorage（CHIPS_KEY）だけ。アカウントへは送らない。
     #958：ワークスペースがあるときは、同じ場所にこのワークスペースの箇所を並べる（「＋ この箇所を加える」・×で外す）。
     端末に残してあった箇所は、1度だけ、箇所1つずつのワークスペースにして一覧に加える（chipsMove。端末のデータは消さない） */
  const CHIPS_MOVED_KEY = 'prep_place_chips_moved_v1';
  function chipsMove() {
    let done = null;
    try { done = localStorage.getItem(CHIPS_MOVED_KEY); } catch (_) { return; }
    if (done) return;
    const list = (chipsLoad() || []).filter((p) => !WS.resolve(acct(), p));
    try { localStorage.setItem(CHIPS_MOVED_KEY, '1'); } catch (_) { return; }
    if (list.length) WS.adopt(acct(), list);
  }
  const CHIPS_KEY = 'prep_place_chips_v1';
  /* 残した箇所の一覧。まだ一度も保存していなければ null（最初の1回の判定に使う）。読めないパスは捨てる */
  function chipsLoad() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(CHIPS_KEY) || 'null'); } catch (_) { d = null; }
    if (!Array.isArray(d)) return null;
    const books = bookList();
    const out = [];
    for (const x of d) {
      const p = typeof x === 'string' ? CD.canonicalPlacePath(x, books) : '';   /* #952：旧形式で残した箇所は、今の形にそろえて読む */
      if (p && !out.includes(p)) out.push(p);
    }
    return out;
  }
  function chipsSave(list) {
    try { localStorage.setItem(CHIPS_KEY, JSON.stringify(list)); return true; } catch (_) { return false; }
  }
  /* 横スクロールの行の中で、x が見える位置まで行だけを寄せる */
  function showInRow(row, x) {
    if (!row || !x) return;
    const a = row.getBoundingClientRect(), b = x.getBoundingClientRect();
    if (b.left < a.left) row.scrollLeft -= a.left - b.left;
    else if (b.right > a.right) row.scrollLeft += Math.min(b.right - a.right, b.left - a.left);
  }
  function chipLabel(path) {
    const p = CD.parsePlacePath(path, bookList());
    if (!p) return path;
    const n = pkBookName(p.book);
    if (p.ch2 != null) return `${n} ${p.ch}:${p.from}–${p.ch2}:${p.to2}`;
    if (p.to === Infinity) return `${n} ${p.ch}章`;
    return `${n} ${p.ch}:${p.from}${p.to !== p.from ? '–' + p.to : ''}`;
  }
  function renderChips() {
    const el = $('#cmp-chips');
    if (!el || !S.ref) return;
    const now = placePathNow();
    const w = work();
    const saved = w ? w.places.map((p) => p.path) : chipsLoad() || [];
    const T = w ? { add: '加える', head: 'このワークスペースの箇所', off: 'このワークスペースから外す' } : { add: '残す', head: '残した箇所', off: '残した箇所から外す' };
    const isKept = saved.includes(now);
    const kept = saved.filter((p) => p !== now);   /* #890：今の箇所は並べない（保存データからは消さない） */
    const sc = el.querySelector('.cmp-chips-l');
    const keepLeft = sc ? sc.scrollLeft : null;
    /* #801：今の箇所を残していない間だけ「＋ この箇所を残す」を出す（残したあとはチップとして並び、×で外せる） */
    const addBtn = isKept ? '' : `<button type="button" class="cmp-chip-keep app-btn app-btn--sm" data-act="chip-add" aria-label="${esc(chipLabel(now))}を${T.add}">＋ この箇所を${T.add}</button>`;
    const chip = (p) => {
      const l = esc(chipLabel(p));
      return `<span class="cmp-chip" role="listitem"><button type="button" class="cmp-chip-b" data-act="chip-go" data-path="${esc(p)}" title="${l}を開く">${l}</button>`
        + (w && saved.length < 2 ? '</span>' : `<button type="button" class="cmp-chip-x" data-act="chip-x" data-path="${esc(p)}" aria-label="${l}を${T.off}" title="外す">${ICO('close', 16)}</button></span>`);
    };
    el.innerHTML = `<div class="cmp-chips-top">${kept.length ? `<span class="cmp-chips-h" id="cmp-chips-h">${T.head}</span>` : ''}${addBtn}</div>`
      + (kept.length ? `<div class="cmp-chips-l" role="list" aria-labelledby="cmp-chips-h">${kept.map(chip).join('')}</div>` : '');
    el.setAttribute('aria-label', T.head);
    el.hidden = !kept.length && !addBtn;   /* #890：出すものが無ければ枠ごと出さない */
    /* 横の位置は描き直しの前を保つ */
    const l2 = el.querySelector('.cmp-chips-l');
    if (l2 && keepLeft != null) l2.scrollLeft = keepLeft;
  }
  async function chipKeep() {
    const now = placePathNow();
    if (work()) { if (!(await addPlace())) return; } else {
      const list = chipsLoad() || [];
      if (!list.includes(now)) list.push(now);
      if (!chipsSave(list)) { showToast('この端末に保存できませんでした。'); return; }
    }
    renderChips();
    const x = $('#cmp-place [data-act="place-close"].cmp-ibtn');
    if (x) x.focus({ preventScroll: true });   /* 押したボタンは消える（今の箇所はチップにも出さない）ので、シートの「閉じる」へ */
    showToast(`${chipLabel(now)} を${work() ? '加えました' : '残しました'}`);
  }
  async function chipRemove(path, focusAfter) {
    const el = $('#cmp-chips');
    const items = el ? [...el.querySelectorAll('.cmp-chip-b')].map((x) => x.dataset.path) : [];
    const i = items.indexOf(path);
    if (work()) await dropPlace(path); else chipsSave((chipsLoad() || []).filter((x) => x !== path));
    renderChips();
    if (!focusAfter) return;
    /* ×で外したら、同じ並びの位置のチップ（無ければ「＋ この箇所を残す」）へ焦点を移す */
    const bs = el ? [...el.querySelectorAll('.cmp-chip-b')] : [];
    const f = bs[Math.min(Math.max(i, 0), bs.length - 1)] || $('#cmp-chips .cmp-chip-keep') || $('#cmp-place [data-act="place-close"].cmp-ibtn');
    if (f) f.focus({ preventScroll: true });
  }
  /* チップの箇所へ移る（箇所シートの「開く」と同じ移り方）。シートは閉じる */
  async function chipGo(path) {
    const p = CD.parsePlacePath(path, bookList());
    if (!p) return;
    const back = jumpBack();   /* シートを閉じる前の画面の状態を控える */
    setPlaceSheet(false);
    if (path !== placePathNow()) await placeGo(path, back);
  }
  async function placeGo(path, back) {
    const p = CD.parsePlacePath(path, bookList());
    if (!p) return;
    if (p.ch2 != null) {
      S.linkBack = back; S.searchBack = null; S.searchHit = '';
      S.span = { book: p.book, ch: p.ch, from: p.from, ch2: p.ch2, to2: p.to2 };
      loadSpanCollected();
      await navigate(spanSegment(p.ch), { keepSpan: true, prune: true });
    } else await navigate(p, { linkBack: back, prune: true });
  }
  /* ───────── #725・#808：箇所シートの選択 ─────────
     開くと章の面（今の章が分かる）。書の面・節の面へは上の［書｜章｜節］でも移れる。
     書を押す＝選ぶだけで章の面へ（今の書に戻したときは今の章）。章を押す＝選ぶだけで節の面へ（章を替えたら節の選択は外す）。
     節を押す＝1回目で1節、続けて別の節を押すとその間の範囲（同じ節をもう一度押すと1節のまま）。範囲ができた後に押すと、新しい1節から。
     節を選ばないときは章全体。「開く」で移り、シートを閉じる（移るまでは画面の箇所は変えない）。
     #944：［書｜章｜節］の上に［旧約｜新約］。書の一覧はその側だけを出し、開いたときは今の箇所の側。押すと書の面に移る。書を選ばずに章・節へ戻ったら、選んでいる書の側に戻す。
     節の一覧は章ごとに1回だけ取得する（新約＝本文データ、旧約＝口語訳の節。取れないときは節の面に知らせを出し、章全体で開ける） */
  const pkVerseCache = new Map();
  function pkInit() {
    const r = S.ref;
    const bk = bookList().find((x) => x.key === r.book);
    const cv = S.chapterVerses;
    const whole = !!cv.length && r.from === cv[0] && r.to === cv[cv.length - 1];   /* 章全体を開いているときは節を選ばない形（「○章を開く」） */
    S.pk = { part: pkPartOf(r.book), step: 'ch', book: r.book, ch: r.ch, max: bk ? bk.chapters : r.ch, from: whole ? null : r.from, to: whole ? null : r.to, anchor: null, verses: cv.slice(), req: 0 };
    pkVerseCache.set(r.book + '/' + r.ch, S.chapterVerses.slice());
  }
  const pkPartOf = (book) => (isOT(book) ? 'ot' : 'nt');
  const pkBookName = (key) => (typeof BOOK_SHORT !== 'undefined' && BOOK_SHORT[key]) || ((bookList().find((x) => x.key === key) || {}).name) || key;
  function pkLabel() {
    const p = S.pk;
    if (!p) return '';
    return p.from == null ? `${pkBookName(p.book)} ${p.ch}章` : `${pkBookName(p.book)} ${p.ch}:${p.from}${p.to !== p.from ? '–' + p.to : ''}`;
  }
  function pkRender(reveal) {
    const p = S.pk;
    if (!p) return;
    const item = (act, val, label, on, cls) => `<button type="button" class="cmp-pk-i${cls ? ' ' + cls : ''}${on ? ' on' : ''} app-menu-item" data-act="${act}" data-v="${esc(val)}" aria-pressed="${on}">${esc(label)}</button>`;
    const bc = $('#cmp-pk-book'), cc = $('#cmp-pk-ch'), vc = $('#cmp-pk-v');
    if (!bc || !cc || !vc) return;
    const keep = [bc, cc, vc].map((c) => c.scrollTop);   /* 描き直しで列のスクロール位置を失わない */
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('.cmp-pk-i');
    const focusKey = had ? had.dataset.act + ':' + had.dataset.v : '';
    bc.innerHTML = bookList().filter((x) => pkPartOf(x.key) === p.part).map((x) => item('pk-book', x.key, pkBookName(x.key), x.key === p.book)).join('');
    root.querySelectorAll('#cmp-pk-parts .cmp-pk-part').forEach((x) => { const on = x.dataset.v === p.part; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    cc.innerHTML = Array.from({ length: p.max }, (_, i) => item('pk-ch', i + 1, String(i + 1), i + 1 === p.ch, 'app-menu-item--cell')).join('');
    if (p.verses == null) vc.innerHTML = '<p class="cmp-pk-g" role="status">読み込んでいます…</p>';
    else if (!p.verses.length) vc.innerHTML = '<p class="cmp-pk-g" role="status">節の一覧を読み込めませんでした。章ごと開けます。</p>';
    else {
      vc.innerHTML = p.verses.map((v) => {
        const on = p.from != null && v >= p.from && v <= p.to;
        const edge = on && (v === p.from || v === p.to) ? ' is-edge' : '';
        return item('pk-v', v, String(v), on, 'app-menu-item--cell' + edge + (p.anchor === v ? ' is-anchor' : ''));
      }).join('');
    }
    bc.hidden = p.step !== 'book'; cc.hidden = p.step !== 'ch'; vc.hidden = p.step !== 'v';
    [bc, cc, vc].forEach((c, i) => { c.scrollTop = keep[i]; });
    /* #890：タブは値だけの短い形（マタイ／25章／全体）。何の選択かは読み上げ名に入れる */
    const stepText = { book: pkBookName(p.book), ch: `${p.ch}章`, v: p.from == null ? '全体' : `${p.from}${p.to !== p.from ? '–' + p.to : ''}節` };
    const stepName = { book: '書の選択', ch: '章の選択', v: '節の選択' };
    root.querySelectorAll('#cmp-pk-steps .cmp-pk-step').forEach((x) => {
      const on = x.dataset.v === p.step;
      x.textContent = stepText[x.dataset.v];
      x.setAttribute('aria-label', `${stepName[x.dataset.v]}：${stepText[x.dataset.v]}`);
      x.classList.toggle('on', on);
      x.setAttribute('aria-pressed', String(on));
    });
    const hint = $('#cmp-pk-hint');
    if (hint) hint.hidden = p.step !== 'v';
    if (focusKey) { const [fa, fv] = focusKey.split(':'); const f = root.querySelector(`#cmp-place .cmp-pk-i[data-act="${fa}"][data-v="${fv}"]`); if (f) f.focus({ preventScroll: true }); }
    const go = root.querySelector('#cmp-place [data-act="pk-go"]');
    if (go) go.textContent = p.from == null ? `${pkLabel()}を開く` : `${pkLabel()} を開く`;   /* 「ローマ 1章を開く」「ローマ 3:21–26 を開く」 */
    if (reveal) requestAnimationFrame(() => { for (const c of reveal) pkReveal(c); });
  }
  /* 面を替える。選んでいる項目が見える位置にし、焦点も新しい面へ移す（押した項目は隠れるので） */
  function pkStep(step) {
    S.pk.step = step;
    if (step !== 'book') S.pk.part = pkPartOf(S.pk.book);
    pkRender();
    pkReveal('#cmp-pk-' + step);
    pkFocus();
  }
  function pkFocus() {
    const c = '#cmp-pk-' + S.pk.step;
    const f = $(c + ' .cmp-pk-i.on') || $(c + ' .cmp-pk-i') || $(`#cmp-pk-steps [data-v="${S.pk.step}"]`);
    if (f) f.focus({ preventScroll: true });
  }
  /* 面の中で選んでいる項目が見えるように、面だけを動かす（ページは動かさない） */
  function pkReveal(col) {
    const c = $(col);
    if (!c) return;
    const on = c.querySelector('.cmp-pk-i.on');
    if (!on) { c.scrollTop = 0; return; }
    const top = on.offsetTop - c.offsetTop;
    if (top < c.scrollTop || top + on.offsetHeight > c.scrollTop + c.clientHeight) c.scrollTop = Math.max(0, top - (c.clientHeight - on.offsetHeight) / 2);
  }
  /* 章が替わったとき：節の列を先頭へ戻し、一覧が手元に無ければ取りに行く（取れたら節の列だけ描き直す） */
  function pkChapterChanged() {
    const p = S.pk;
    const key = p.book + '/' + p.ch;
    p.verses = pkVerseCache.has(key) ? pkVerseCache.get(key).slice() : null;
    pkRender();
    const vc = $('#cmp-pk-v');
    if (vc) vc.scrollTop = 0;
    if (p.verses == null) pkLoadVerses();
  }
  async function pkLoadVerses() {
    const p = S.pk;
    const key = p.book + '/' + p.ch;
    const req = ++p.req;
    let vs = [];
    try {
      vs = isOT(p.book) ? await otVerses(p.book, p.ch) : CD.verseNumbers(await getJson(chapterUrl(p.book, p.ch)) || []);
    } catch (_) { vs = []; }
    if (S.pk !== p || req !== p.req || key !== p.book + '/' + p.ch) return;
    if (vs.length) pkVerseCache.set(key, vs);
    p.verses = vs.slice();
    pkRender();
  }
  function pkAct(act, val) {
    const p = S.pk;
    if (!p) return;
    if (act === 'pk-step') pkStep(val);
    else if (act === 'pk-part') {
      p.part = val;
      p.step = 'book';
      pkRender();
      pkReveal('#cmp-pk-book');
    }
    else if (act === 'pk-book') {
      if (val === p.book) { pkStep('ch'); return; }
      const bk = bookList().find((x) => x.key === val);
      p.book = val; p.max = bk ? bk.chapters : 1;
      p.ch = val === S.ref.book ? S.ref.ch : 1;
      p.from = null; p.to = null; p.anchor = null;
      pkChapterChanged();
      pkStep('ch');
    } else if (act === 'pk-ch') {
      const n = Number(val);
      if (n !== p.ch) {
        p.ch = n; p.from = null; p.to = null; p.anchor = null;
        pkChapterChanged();
      }
      pkStep('v');
    } else if (act === 'pk-v') {
      const v = Number(val);
      if (p.anchor == null) { p.from = v; p.to = v; p.anchor = v; }
      else { p.from = Math.min(p.anchor, v); p.to = Math.max(p.anchor, v); p.anchor = null; }
      pkRender();
    } else if (act === 'pk-go') {
      const r = p.from == null ? { book: p.book, ch: p.ch, from: 1, to: Infinity } : { book: p.book, ch: p.ch, from: p.from, to: p.to };
      const back = jumpBack();
      setPlaceSheet(false);
      navigate(r, { linkBack: back, prune: true });
    }
  }
  function setPlaceSheet(open) {
    S.placeOpen = !!open;
    const sh = $('#cmp-place');
    const b = root.querySelector('#cmp-pn [data-act="place"], #cmp-bar .cmp-barplace');
    if (S.placeOpen) { pkInit(); pkRender(['#cmp-pk-ch']); }
    else S.pk = null;
    if (sh) sh.hidden = !S.placeOpen;
    if (S.placeOpen) { const c = $('#cmp-chips'); if (c) c.innerHTML = ''; renderChips(); }   /* #880：残した箇所は先頭から */
    if (b) b.setAttribute('aria-expanded', String(S.placeOpen));
    if (S.placeOpen) pkFocus();
    else if (b && sh && sh.contains(document.activeElement)) b.focus({ preventScroll: true });
  }
  /* 「…」のメニュー（#723）／PC のアイコンのメニュー（#647）の開閉ボタン */
  const settingsBtn = () => root.querySelector('[data-act="settings"]');
  function setSettingsOpen(open) {
    const p = $('#cmp-settings');
    if (!p) return;
    p.hidden = !open;
    const b = settingsBtn();
    if (b) b.setAttribute('aria-expanded', String(open));
    if (open) { const f = p.querySelector('.cmp-mi'); if (f) f.focus({ preventScroll: true }); }
  }
  /* ───────── 「…」のメニュー（スマホ、#723）─────────
     頻度の低い操作だけを置く：アカウント（契約の状態・学生の申告・ログアウト）／
     使い方（#961：この画面のまま開く使い方ガイド。よくある質問への送りはその最後）／FishGateについて（規約・プライバシー）／本棚で開く（#839。設定で本棚を選んだときだけ）。箇所・材料・読み方は箇所のピル、面の移動は下部ナビ、語の操作はパネルの辞書にあるので入れない。
     本文の文字サイズ（PC は本文の「表示」）もここの1行。自分の訳文の取り込みは記録のタブだけ、保存先の選択はアカウント設定だけ（#771） */
  const ACCESS_TEXT = { monitor: 'モニターとしてご利用中', student: '学生の申告によりご利用中（無料）', subscription: 'ご契約中', trial: '無料トライアル中', none: 'ご利用プランはまだありません', signed_out: 'ログインしていません', offline: 'ご利用の状態を確かめられませんでした（オフライン）', unknown: 'ご利用の状態を確かめられませんでした' };
  function mobileMenuHtml() {
    const mi = (act, ico, label, sub, extra) => `<button type="button" class="cmp-mi app-menu-item app-menu-item--2line" data-act="${act}"${extra || ''}>${ICO(ico, 22)}<span class="cmp-mi-t"><b>${esc(label)}</b><span class="cmp-mi-s">${esc(sub)}</span></span>${extra ? ICO('down', 18, { cls: 'cmp-mi-d' }) : ''}</button>`;
    return `<div class="cmp-sheet-h"><b id="cmp-menu-h">メニュー</b><button type="button" class="cmp-ibtn app-btn app-btn--ghost app-btn--icon" data-act="settings-close" aria-label="閉じる" title="閉じる">${ICO('close', 22)}</button></div>`
      + '<div class="cmp-mlist">'
      + (shelfOn() ? mi('shelf', 'shelf', shelfLabel(), chipLabel(placePathNow())) : '')   /* #839：スマホの入口はここだけ（PC は上部バー） */
      + fontChoicesHtml()
      + mi('m-acct', 'user', 'アカウント', '契約の状態・学生の申告・ログアウト', ' aria-expanded="false" aria-controls="cmp-macct"')
      + `<div class="cmp-msub" id="cmp-macct" hidden><div class="cmp-macct-who"><span class="cmp-avatar fg-av" aria-hidden="true">${avatarHtml()}</span><p class="cmp-macct-st" data-acct-status>確かめています…</p></div>`
      + `<a class="cmp-mlink app-menu-item" href="${esc(accountHref())}" data-acct-link>アカウント設定</a>`
      + '<a class="cmp-mlink app-menu-item" href="/account/student">学生の申告（申告だけで無料）</a>'
      + '<button type="button" class="cmp-mlink app-menu-item" data-act="m-logout">ログアウト</button></div>'
      + mi('guide', 'help', '使い方', '箇所を開くところから書き出すまで')
      + mi('m-about', 'info', 'FishGateについて', '紹介・利用規約・プライバシー', ' aria-expanded="false" aria-controls="cmp-mabout"')
      + '<div class="cmp-msub" id="cmp-mabout" hidden><a class="cmp-mlink app-menu-item" href="/prep">FishGate の紹介</a><a class="cmp-mlink app-menu-item" href="/terms">利用規約</a><a class="cmp-mlink app-menu-item" href="/privacy">プライバシーポリシー</a></div>'
      + '</div>';
  }
  async function fillAccountStatus() {
    const el = $('#cmp-settings [data-acct-status]');
    if (!el) return;
    const A1 = acct();
    const u = A1 && A1.user ? A1.user() : null;
    let acc = null;
    try { acc = A1 && A1.prepAccess ? await A1.prepAccess() : null; } catch (_) { acc = null; }
    const until = acc && acc.allowed && acc.until && acc.reason !== 'subscription' ? (() => { const d = new Date(acc.until); return isFinite(d) ? `（${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日まで）` : ''; })() : '';
    const st = acc ? (ACCESS_TEXT[acc.reason] || ACCESS_TEXT.unknown) + until : ACCESS_TEXT.unknown;
    el.textContent = u && u.email ? `${u.email}：${st}` : st;
    const lo = $('#cmp-settings [data-act="m-logout"]');
    if (lo) lo.hidden = !u;
  }
  function toggleMenuSub(btn) {
    const sub = $('#' + btn.getAttribute('aria-controls'));
    if (!sub) return;
    sub.hidden = !sub.hidden;
    btn.setAttribute('aria-expanded', String(!sub.hidden));
    if (!sub.hidden && sub.id === 'cmp-macct') fillAccountStatus();
  }
  /* #944：PC のアカウントの項目は、左の面の「設定」の中（入口はここ1つ）。保存先の選択はアカウント設定（/account）だけに置く（#771）。
     #945：「章全体 ↗」が出ているとき、本棚で開くはここに置く（出ていないときは箇所名の横） */
  function accountHtml() {
    const A1 = acct();
    const u = A1 && A1.user ? A1.user() : null;
    return '<div class="cmp-view-acct" role="group" aria-label="アカウント">'
      + (shelfOn() && chapterLinkUrl() ? '<button type="button" class="cmp-ami app-menu-item" data-act="shelf">' + shelfLabel() + '</button>' : '')
      + `<a class="cmp-ami cmp-ami-u app-menu-item" href="${esc(accountHref())}" data-acct-link><span class="cmp-avatar fg-av" aria-hidden="true">${avatarHtml()}</span><span class="cmp-ami-t">${u ? 'アカウント設定' : 'ログイン'}${u && u.email ? `<small>${esc(u.email)}</small>` : ''}</span></a>`
      + '<button type="button" class="cmp-ami app-menu-item" data-act="guide">使い方</button>'   /* #961：PC の使い方の入口はここ1つ */
      + '<a class="cmp-ami app-menu-item" href="/terms">利用規約</a><a class="cmp-ami app-menu-item" href="/privacy">プライバシーポリシー</a></div>';
  }
  const accountHref = () => '/account?return=' + encodeURIComponent(location.pathname + location.search);
  /* ───────── 本文の材料（#603） ───────── */
  /* 今の章で取り込み済みの訳の訳名（比較セットの順、続いてセット外） */
  function mineChapterLabels() {
    if (!S.ref || S.ot) return [];
    const ch = mineChapter();
    const r = ch.set.slice();
    for (const e of ch.entries) if (!r.includes(e.label)) r.push(e.label);
    return r;
  }
  /* 選ばれた材料を固定の順に並べる：ギリシャ語、語順、文の構造、各訳（TRANSLATIONS の順）、取り込んだ訳（比較セットの順）。
     取り込んだ訳は章ごとの保存なので、この章に取り込んでいない訳名は並べない（全節「（未入力）」の行を出さない）。
     ただし、それで材料が1つも残らないときだけは、選んだ順で並べる（白い面にしない） */
  function orderedMats() {
    /* #723：はじめの3問で決めた並び（cfg.matsKeep）は、選んだ順のまま並べる（取り込んでいない訳名を並べないのは同じ） */
    if (cfg.matsKeep) {
      const here = mineChapterLabels();
      const keep = cfg.mats.filter((k) => !isMineMat(k) || here.includes(k.slice(5)));
      return keep.length ? keep : cfg.mats.slice();
    }
    const sel = new Set(cfg.mats);
    const out = [];
    if (sel.has(MAT_GREEK)) out.push(MAT_GREEK);
    if (sel.has(MAT_WO)) out.push(MAT_WO);
    if (sel.has(MAT_DA)) out.push(MAT_DA);
    for (const t of CD.TRANSLATIONS) if (sel.has('tr:' + t.code)) out.push('tr:' + t.code);
    for (const k of [SLOT_IMP, SLOT_OWN]) if (sel.has(k)) out.push(k);
    const mineSel = cfg.mats.filter(isMineMat);
    if (mineSel.length) {
      for (const l of mineChapterLabels()) if (sel.has('mine:' + l)) out.push('mine:' + l);
      if (!out.length) out.push(...mineSel);
    }
    return out;
  }
  /* #925・#936：利用者が一覧の三本線で決めた順（構成の order。旧約は compare_ot_lanes_v1 の order）を当てる。順に無いものは、元の並びのまま末尾。
     slotOf＝置き場所（#723）を通して出ている訳の、置き場所の名前（順に訳名が無いときは、置き場所の位置に置く） */
  function byOrder(list, order, slotOf) {
    if (!Array.isArray(order) || !order.length) return list;
    const rank = (k) => {
      let i = order.indexOf(k);
      if (i < 0 && slotOf) i = order.indexOf(slotOf(k));
      return i < 0 ? order.length : i;
    };
    return list.slice().sort((a, b) => rank(a) - rank(b));
  }
  /* 新約の構成の並び：置き場所を中の訳に広げてから、順を当てる */
  function orderedShown(list) {
    const slot = list.find(isSlot);
    return byOrder(expandSlots(list), cfg.order, slot ? (k) => (isMineMat(k) && !cfg.mats.includes(k) ? slot : k) : null);
  }
  /* #936：順 base にあって out に無いもの（いま一覧に無い項目：ほかの章の手元の訳・空の置き場所）を、直前の項目の後ろに残す */
  function keepRest(base, out) {
    const res = out.slice();
    (Array.isArray(base) ? base : []).forEach((x, n) => {
      if (res.includes(x)) return;
      let at = 0;
      for (let m = n - 1; m >= 0; m--) { const q = res.indexOf(base[m]); if (q >= 0) { at = q + 1; break; } }
      res.splice(at, 0, x);
    });
    return res;
  }
  /* #936：一覧の並び。チェックの入った項目は比較の順（shown）のまま、外れている項目は保存した順の位置（順に無ければ元の並びの位置） */
  function listOrder(all, shown, order) {
    const saved = Array.isArray(order) ? order : [];
    const ref = keepRest(all, saved.filter((k) => all.includes(k) || shown.includes(k)));
    return keepRest(ref, shown);
  }
  /* 保存する順：一覧の行の順（rows）に、行に無い項目（full・前の順）を位置を保って足す */
  const savedOrder = (prev, full, rows) => keepRest(prev, keepRest(full, rows));
  /* #867：いま本文に出ている項目（置き場所は、埋まっていればその訳に替わる。訳が無い章では置き場所1つが残る） */
  function shownMats() { const om = orderedMats(); return orderedShown(om.length ? om : cfg.mats); }
  /* #936：「比較する翻訳」の一覧（新約）。原文・訳文・手元の訳を分けず1つにし、並びは比較の順。
     all＝行になる項目（元の並び）、full＝行の無い項目（空の置き場所）も含めた並び、rows＝行の並び */
  function matList() {
    const here = mineChapterLabels();
    const away = cfg.mats.filter(isMineMat).map((k) => k.slice(5)).filter((l) => !here.includes(l));
    const all = [MAT_GREEK, MAT_WO, MAT_DA, ...trChoices(cfg.mats).map((t) => 'tr:' + t.code), ...here.concat(away).map((l) => 'mine:' + l)];
    const full = listOrder(all, shownMats(), cfg.order);
    return { away, full, rows: full.filter((k) => all.includes(k)) };
  }
  /* #936：一覧の1行。チェックの行（label）と、右端の三本線（並び替えのつまみ。行を押すのはチェックの切り替え、つかんで動かすのは三本線だけ） */
  const matRowHtml = (k, name, box) => `<div class="cmp-mat-row" data-k="${esc(k)}">${box}<button type="button" class="cmp-mat-h" data-mat-h aria-label="「${esc(name)}」を並び替える（上下キーで動きます）" title="ドラッグで並び替え">${ICO('grip', 20)}</button></div>`;
  /* #867：「比較する翻訳（n）」の数。空の置き場所（案内だけの欄）は数えない（一覧のチェックの数と同じ） */
  const shownCount = () => shownMats().filter((k) => !isSlot(k)).length;
  /* #867：置き場所（slot:）を通して出ている訳（名前では選んでいないもの）。一覧ではチェックが入った状態で見せる */
  function slotFilled() { return new Set(shownMats().filter((k) => isMineMat(k) && !cfg.mats.includes(k))); }
  /* #867：「比較する翻訳」「読むもの」のシートから取り込みの流れ（#708 のポップアップ）を開くボタン（同じ部品） */
  const matsImportHtml = () => '<p class="cmp-mat-act"><button type="button" class="cmp-btn cmp-mat-imp app-btn app-btn--sm" data-act="mats-import" aria-haspopup="dialog">手元の訳を持ち込む</button></p>';
  const MINE_NONE = '<p class="cmp-note">この章の手元の訳はまだありません。</p>';
  /* #867：このシートから開いて取り込んだ訳は、チェックが入って比較に出る状態にする（外していた訳名の取り込み直しも同じ） */
  function matsShowImported(labels) {
    if (!labels.length) return;
    if (S.ot) {
      const o = otLanesLoad();
      otLanesSave({ heb: o.heb, off: o.off.filter((k) => !labels.includes(k)) });
      return;
    }
    const shown = new Set(shownMats());
    const add = labels.map((l) => 'mine:' + l).filter((k) => !shown.has(k));
    if (!add.length) return;
    cfg = Object.assign({}, cfg, { mats: cfg.mats.concat(add) });
    saveConfig();
  }
  /* 取り込み（貼る・取り込む）で新しく現れた訳名は、本文の材料にも加える（取り込んだ訳がすぐ本文に並ぶように）。旧約の箇所では加えない */
  function mineMatsAdd(labels) {
    if (S.ot) return;
    if (cfg.mats.some(isSlot)) return;   /* #723・#867：置き場所があれば、取り込んだ訳はそこに並ぶ */
    const add = labels.map((l) => 'mine:' + l).filter((k) => !cfg.mats.includes(k));
    if (!add.length) return;
    cfg = Object.assign({}, cfg, { mats: cfg.mats.concat(add) });
    saveConfig();
  }
  /* #887：材料の一覧の見出し。スマホはシートの見出し（sheetHeadHtml）があるので、ここは読み上げ用だけ（重ねて見せない）。
     #944：PC は見出しの右に「手元の訳を持ち込む」を置き、その下は一覧だけにする（説明文は置かない）。スマホは一覧の下のまま */
  const matHeadHtml = () => (isMobile() ? '<legend class="app-vh">比較する翻訳</legend>'
    : '<legend class="app-vh">比較する翻訳</legend><div class="cmp-mats-h"><b aria-hidden="true">比較する翻訳</b><button type="button" class="cmp-btn cmp-mat-imp app-btn app-btn--sm" data-act="mats-import" aria-haspopup="dialog">手元の訳を持ち込む</button></div>');
  /* 一覧の上の「訳文をすべて選ぶ／外す」（#893：全部選ばれている間は「外す」）。#959：旧約・スマホも同じ1つ */
  const trAllHtml = (on) => `<p class="cmp-mat-pre"><button type="button" class="cmp-mat-all" data-act="mats-all-tr"><span class="cmp-mat-all-i" aria-hidden="true">${ICO(on ? 'close' : 'check', 18)}</span><span>${on ? '訳文をすべて外す' : '訳文をすべて選ぶ'}</span></button></p>`;
  /* 「1節ずつ比較して読む」の材料メニュー（#603 追加仕様、#666 で密度の切り替えを外し「訳文をすべて選ぶ」を置いた） */
  function textMenuHtml(unit, idx) {
    if (unit !== 'text') return '';
    const sel = new Set(cfg.mats);
    /* off＝この章に本文が無い訳：チェック不可（disabled・未チェック）にし、理由をその行に出す（チェックが入っているのに出ない状態を作らない） */
    const viaSlot = slotFilled();
    /* #867：名前と補足は1つの箱（cmp-mat-l）に入れる。狭い幅では補足だけが下の行へ回り、名前は折れない */
    const box = (k, label, note, off) => matRowHtml(k, label, `<label${off ? ' class="is-off"' : ''}><input type="checkbox" name="cmp-mat" value="${esc(k)}"${!off && (sel.has(k) || viaSlot.has(k)) ? ' checked' : ''}${off ? ' disabled' : ''}> <span class="cmp-mat-l"${isTrMat(k) ? ' data-builtin' : ''}>${esc(label)}${note ? `<span class="cmp-note-i">${esc(note)}</span>` : ''}</span></label>`);
    const list = matList();
    const row = (k) => (isMineMat(k) && list.away.includes(k.slice(5)) ? box(k, k.slice(5), '（この章にはまだ持ち込んでいないため選べません）', true) : box(k, k === MAT_WO ? '語順' : k === MAT_DA ? '文の構造' : readName(k)));
    return `
      <fieldset class="cmp-mats">${matHeadHtml()}
        ${trAllHtml(allTrOn())}
        <div class="cmp-mat-list">${list.rows.map(row).join('')}</div>
        ${isMobile() ? matsImportHtml() : ''}
      </fieldset>`;
  }
  function refreshTextMenus() {
    const mob = isMobile();
    document.querySelectorAll('.cmp-pane .cmp-tmenu').forEach((m) => {
      const pane = m.closest('.cmp-pane');
      m.innerHTML = tmenuInnerHtml(pane.dataset.unit, Number(pane.dataset.idx));
    });
    document.querySelectorAll('.cmp-pane .cmp-tmenu-b').forEach((b) => {
      b.innerHTML = matBtnInner(b.closest('.cmp-pane').dataset.unit);   /* #719：スマホは材料名の1行（PC の入口は「比較 ▾」のタブ） */
    });
    if (mob) refreshLangTabs();   /* #869：手元の訳の増減に追随 */
    if (mob) return;   /* #719：スマホのタブは［読む｜比較］の固定の名前（選んでいるものは材料のボタンに出す） */
    refreshBodyTabs();   /* #966：取り込んだ訳の増減に本文タブも追随 */
  }
  /* メニューを開くもの：スマホは材料のボタン、PC の比較は「比較」のタブ（#941） */
  function menuOpener(m) {
    const pane = m.closest('.cmp-pane');
    return m.parentElement.querySelector('.cmp-tmenu-b') || (pane && pane.querySelector('.cmp-itab[data-itab="cmp"]'));
  }
  /* #941（PC）：比較を出しているときに「比較 ▾」のタブを押すと、翻訳の選択・並びのシートを出し入れする */
  function toggleCmpSheet(pane) {
    const menu = pane && pane.querySelector('.cmp-tmenu');
    if (!menu) return;
    closeTextMenus(menu);
    setViewOpen(false);
    menu.hidden = !menu.hidden;
    const tab = menuOpener(menu);
    if (tab) { tab.setAttribute('aria-expanded', String(!menu.hidden)); tab.focus({ preventScroll: true }); }
  }
  function closeTextMenus(except) {
    document.querySelectorAll('.cmp-pane .cmp-tmenu').forEach((m) => {
      if (m === except || m.hidden) return;
      m.hidden = true;
      const b = menuOpener(m);
      if (b) b.setAttribute('aria-expanded', 'false');
    });
  }
  const viewRadio = (name, v, on, label) => `<label><input type="radio" name="${name}" value="${v}"${on ? ' checked' : ''}> ${label}</label>`;
  /* #771：左の面の下の「設定」。文字の大きさと、アカウント（#944。accountHtml）（#918 で「辞書に出す語」を外した）。
     スマホの文字の大きさは「…」のメニュー（fontChoicesHtml） */
  function viewHtml() {
    return `<fieldset><legend>文字の大きさ</legend>${['小', '中', '大'].map((l, i) => viewRadio('cmp-fs', i, cfg.font === i, l)).join('')}</fieldset>${accountHtml()}`;
  }
  /* #941（PC）：入口は左の面の一番下の「設定」だけ */
  function viewBtnHtml() {
    return `<div class="cmp-side-foot"><button type="button" class="cmp-view-b app-menu-item app-menu-item--side" data-act="view" aria-haspopup="true" aria-expanded="false" aria-controls="cmp-view" aria-label="設定" title="設定"><span class="cmp-side-i" aria-hidden="true">${ICO('textsize', 20)}</span><span class="cmp-side-n">設定</span></button>`
      + `<div class="cmp-settings cmp-view" id="cmp-view" role="group" aria-label="設定" hidden>${viewHtml()}</div></div>`;
  }
  const viewOpen = () => { const p = $('#cmp-view'); return !!p && !p.hidden; };
  function viewFill(p) {
    p.innerHTML = viewHtml();
    if (window.PrepIcons) window.PrepIcons.bindAvatar($('.cmp-avatar', p), acctUser());
  }
  function setViewOpen(open, focus) {
    const p = $('#cmp-view');
    if (!p || p.hidden === !open) return;
    if (open) viewFill(p);   /* 戻り先（今の箇所）とログインの状態を、開くときに合わせる */
    p.hidden = !open;
    const b = p.parentElement.querySelector('.cmp-view-b');
    if (b) { b.setAttribute('aria-expanded', String(open)); if (focus) b.focus(); }
  }
  function refreshSettings() {
    const p = $('#cmp-view');
    if (p) viewFill(p);
    refreshTextMenus();
    renderSide();   /* #901：手元の訳の有無 */
  }

  /* ───────── 面の組み立て ───────── */
  function renderLayout() {
    const gen = ++S.gen;
    root.classList.toggle('is-solo', !!S.solo);
    if (S.solo) { renderSolo(gen); return; }
    soloBack(false);
    const lrow = main.querySelector(':scope > .cmp-pane .cmp-ltabs');
    if (lrow) langLeft = lrow.scrollLeft;
    if (!isMobile()) panelOff();
    lookHome();
    xLookHide();
    sideKeep();
    [...main.childNodes].forEach((x) => { if (x !== PN.el) x.remove(); });   /* #775：パネルの器（スマホ幅）は残す */
    main.className = 'cmp-main' + (isMobile() ? ' is-mobile' : '');
    main.dataset.panes = '1';   /* #660：列が1つのときだけ訳文の行長に上限（PC は syncCols が列の数にする） */
    root.classList.toggle('cmp-fs-0', cfg.font === 0);
    root.classList.toggle('cmp-fs-2', cfg.font === 2);
    if (isMobile()) {
      main.style.gridTemplateColumns = '';
      main.style.gridTemplateRows = '1fr';
      main.style.gridTemplateAreas = '"a"';
      if (S.ot) renderMobileNav();
      main.prepend(buildPane(visibleUnits()[0], null, gen));
      if (!S.ot) renderMobileNav();
      langTabsFit();
      renderPanel();
      syncFlowHint();
      return;
    }
    $('#cmp-mnav').innerHTML = '';
    syncFlowHint();
    S.roleLayer = cfg.role && !S.ot && roleAvailableHere();   /* #955 */
    /* #901・#944：左の面と、列（cfg.cols） */
    const side = document.createElement('aside');
    side.className = 'cmp-side';
    side.id = 'cmp-side';
    side.setAttribute('aria-label', '左の面');
    main.appendChild(side);
    syncCols();
    syncFrame();
    renderSide();
    syncFour();   /* スマホ幅で開いていた用例は、PC 幅では「用例」の列に出す */
  }

  /* ───────── 列の枠（PC、#901・#944）─────────
     左の面は、幅が広いとき（SIDE_Q。列が3つ以上なら WIDE_Q）に開く。それ以外では細い帯（件数とアイコンだけ）に自動で畳む。
     利用者の開閉：開いているはずのときに閉じたら覚える（cfg.sideClosed）。畳まれているときに開くのは、その条件のあいだだけ（S.side）。
     列は幅の比（colWeight）で分け、COL_MIN より細くはしない（入りきらなければ、列の並びを横に送る） */
  const SIDE_Q = window.matchMedia('(min-width: 1200px)');
  const WIDE_Q = window.matchMedia('(min-width: 1440px)');
  const SIDE_W = 208, RAIL_W = 48, GUTTER_W = 6, COL_MIN = 280;
  const manyCols = () => colsNow().length > 2;
  const sideAuto = () => SIDE_Q.matches && (WIDE_Q.matches || !manyCols());
  const sideOpen = () => (S.side != null ? S.side : sideAuto() && !cfg.sideClosed);
  const sideW = () => (sideOpen() ? SIDE_W : RAIL_W);
  function setCols() {
    root.style.setProperty('--cmp-side-w', sideW() + 'px');   /* #941：全高の左の面と、その右のヘッダー・列の位置 */
    main.style.gridTemplateColumns = colsNow().map((c) => `minmax(${COL_MIN}px, ${colWeight(c)}fr)`).join(` ${GUTTER_W}px `);
    alignBar();
  }
  /* #944：ヘッダーの命題の欄を、2つ目の列の左端にそろえる（列が1つのときは箇所名のすぐ右） */
  function alignBar() {
    if (isMobile() || S.solo) return;
    const b = colPane(colsNow()[1]);
    if (b) root.style.setProperty('--cmp-c1', `${b.offsetLeft - main.offsetLeft}px`); else root.style.removeProperty('--cmp-c1');
  }
  window.addEventListener('resize', alignBar);
  /* いまの構成（cfg.cols）と状態に、画面の列を合わせる。中身の変わらない列は作り直さない（本文の位置・開いているメニューを保つ） */
  function syncCols(gen = S.gen) {
    const cols = colsNow();
    main.dataset.panes = String(cols.length);
    main.querySelectorAll(':scope > .cmp-gutter').forEach((g) => g.remove());
    main.querySelectorAll(':scope > .cmp-pane').forEach((p) => {
      const c = p.dataset.col;
      if (cols.includes(c) && p.dataset.sig === colSig(c)) return;
      if (p.contains(lookEl)) lookHome();
      xLookHide(p.dataset.col);
      p.remove();
    });
    let next = null;
    for (let i = cols.length - 1; i >= 0; i--) {
      const c = cols[i];
      let p = colPane(c);
      if (!p) {
        const sig = colSig(c);
        p = colKind(c) === 'look' ? buildLookPane(gen, c) : buildPane(colUnit(c), c, gen);
        p.dataset.col = c;
        p.dataset.sig = sig;
        main.insertBefore(p, next);
      }
      p.style.gridArea = `1 / ${2 * i + 1}`;
      next = p;
      if (!i) break;
      const g = document.createElement('div');
      g.className = 'cmp-gutter is-v';
      g.style.gridArea = `1 / ${2 * i}`;
      g.dataset.g = String(i - 1);
      g.setAttribute('role', 'separator');
      g.setAttribute('aria-orientation', 'vertical');
      g.title = 'ドラッグで幅を調整';
      main.appendChild(g);
    }
    S.look = lookOn();
    main.querySelectorAll(':scope > .cmp-pane').forEach((p) => {
      if (colKind(p.dataset.col) !== 'read') return;
      const x = p.querySelector('.cmp-col-x');
      if (x) x.hidden = cols.length < 2;
      btShow(p);
    });
  }
  /* 列を作り直す必要があるかの印：中身と、帯に並ぶタブ */
  function colSig(c) {
    if (c === 'look') return wordShown() ? `word|${S.wd}` : witShown() ? `wit|${S.wit}` : lookOn() ? 'look' : '';
    if (colKind(c) === 'look') return `look|${xLookOn(c)}`;
    if (colKind(c) === 'read') return `${colUnit(c)}|${S.ot ? otReadNow(c) : readNow(c)}|${c === readCol()}`;
    return `${colUnit(c)}|${c === INSP ? groupTabs().map((t) => t.id).join() : ''}`;
  }
  /* 列の構成を変えて（change）、枠・左の面・ヘッダーをそろえる。中央の本文は描き直さない */
  function recols(patch) {
    if (patch && patch.cols) hideToast('pane');   /* 並びを替えたときだけ、前の「取り消す」を片づける */
    colMenuClose();
    if (patch) { cfg = Object.assign({}, cfg, patch); saveConfig(); }
    reframe(true, () => syncCols());
    syncPanelRec();
    syncLook();
  }
  let sideWas = null;   /* 前に枠を合わせたときの sideAuto。替わったら一時的な開閉は終わり */
  let sideHeld = null;   /* #930：列が増えて左を畳む前の、一時的な開閉（{ side, auto }）。畳んでいないあいだは null */
  function syncFrame() {
    if (isMobile() || !main.querySelector(':scope > .cmp-side')) return;
    const auto = sideAuto();
    /* #930：1440px 未満で列が3つ以上になったら、手で開いていた左の面も畳み、減ったら元の開閉に戻す */
    const fold = manyCols() && !WIDE_Q.matches;
    if (fold && !sideHeld) { sideHeld = { side: S.side, auto: sideWas === null ? auto : sideWas }; S.side = null; }
    else if (sideWas !== null && sideWas !== auto) S.side = null;
    if (!fold && sideHeld) { S.side = sideHeld.auto === auto ? sideHeld.side : null; sideHeld = null; }
    sideWas = auto;
    main.style.gridTemplateRows = 'minmax(0, 1fr)';
    main.style.gridTemplateAreas = '';
    setCols();
    main.querySelector(':scope > .cmp-side').classList.toggle('is-rail', !sideOpen());
  }
  /* 枠が変わる操作のあいだ、本文の位置を保つ（#664 と同じ控え方） */
  function reframe(redraw, change) {
    const anc = captureAnchors();
    if (change) change();
    syncFrame();
    if (redraw) renderSide();
    main.querySelectorAll(':scope > .cmp-pane').forEach((p) => {
      const a = anchorFor(anc, p), body = $('.cmp-body', p);
      if (a && body) applyAnchor(body, a);
    });
  }
  [SIDE_Q, WIDE_Q].forEach((q) => q.addEventListener('change', () => { if (S.ref && !gated && !isMobile()) reframe(true); }));
  function toggleSide() {
    const open = !sideOpen();
    if (sideAuto()) { S.side = null; setConfig({ sideClosed: !open }); } else S.side = open;
    reframe(true);
    const b = main.querySelector('.cmp-side [data-side-act="toggle"]');
    if (b) b.focus({ preventScroll: true });
  }

  /* ───────── 左の面（PC、#901・#930）─────────
     BibleGreen のメニューと同じ形（.app-menu-item--side の行。枠・カードは積まない）。見出しは付けず、アイコン＋言葉の行から始める。
     上の行は件数と節番号だけを出す（本文・記録の中身・達成の表示は出さない）。どの行も、右のタブ・記録の一覧・節の選択への近道で、ここだけの機能は無い：
       記録（種類別の件数）→ 記録の一覧　／　本文の違いのある節（*） → その節を選び、右の「比較」のその節へ
       並行箇所（件数） → 右の「関連」　／　手元の訳（あり・なし） → 右の「比較」
     その下に「ピン留め済み」（あるときだけ）と「最近開いた箇所」（日付の区切り、新しい順、件数の上限なし）。箇所名だけを出し、押すとその箇所へ移る。
     履歴とピン留めはアカウントの保存（app/prep/place-sync.js の history）だけで、端末には残さない。
     読めなかったものは行ごと出さない（静寂） */
  const REC_KINDS = [['memo', 'メモ'], ['word_card', '語'], ['link', '箇所'], ['passage', '節'], ['translation', '訳文'], ['pastel', '引用']];
  const recKindOf = (x) => (CD.LINK_KINDS.includes(x.kind) ? 'link' : x.kind);
  /* 開いている範囲の、本文の違いのある節（節番号 → 違いの一覧）。旧約・データが読めないときは null */
  async function diffVerses() {
    if (S.ot) return null;
    const r = S.ref, data = await dictData.na28();
    if (!data) return null;
    const m = new Map();
    for (const it of CD.na28ForRange(data, r)) {
      for (let v = Math.max(it.verseFrom, r.from); v <= Math.min(it.verseTo, r.to); v++) {
        if (!m.has(v)) m.set(v, []);
        m.get(v).push(it);
      }
    }
    return new Map([...m].sort((a, b) => a[0] - b[0]));
  }
  let sideGen = 0;
  async function renderSide() {
    const el = main.querySelector(':scope > .cmp-side');
    if (!el || !S.ref) return;
    const g = ++sideGen;
    if (el._h == null) paintSide(el, S.ot ? null : undefined, undefined);   /* 読み終わるまで「…」で枠だけ出す（undefined＝読み込み中） */
    if (placeHist && wsNone()) placeHist.load(acct());   /* 読み終わると repaintSide。#958：ワークスペースがあれば履歴は使わない */
    const [diff, par] = await Promise.all([diffVerses(), linkData('par', S.ref.book)]);
    if (g === sideGen && el.isConnected) paintSide(el, diff, par);
  }
  /* 前と同じ件数のまま描き直す（履歴・ピン留めだけが変わったとき） */
  function repaintSide() {
    const el = main.querySelector(':scope > .cmp-side');
    if (el && el._args && S.ref) paintSide(el, ...el._args);
  }
  /* 左の面は面を組み直すたびに作り直すので、同じ箇所にいる間はスクロールの位置を引き継ぐ（箇所を移ったら先頭から） */
  const sidePos = { path: '', top: 0 };
  function sideKeep() {
    const el = main.querySelector(':scope > .cmp-side');
    if (el && el._path) { sidePos.path = el._path; sidePos.top = el.scrollTop; }
  }
  const placeHist = window.PrepPlaces ? window.PrepPlaces.history : null;
  if (placeHist) {
    placeHist.onChange(() => repaintSide());
    /* 別の端末で開いた箇所・ピン留め：この画面に戻ってきたときに読み直す（30秒に1回まで） */
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !gated && !isMobile() && S.ref && wsNone()) placeHist.load(acct(), 30000); });
  }
  /* #958：このワークスペースの箇所と、ほかのワークスペース（ピン留め・最近）。履歴の置き場所と形のまま */
  function workHtml(w) {
    const now = placePathNow(), at = Date.now(), listed = WS.has(w, now);
    const go = (attr, l, cur) => `<button type="button" class="cmp-side-g app-menu-item app-menu-item--side" ${attr}${cur ? ' aria-current="page"' : ''} title="${l}"><span>${l}</span></button>`;
    const place = ({ path }) => {
      const l = esc(chipLabel(path));
      return `<li class="cmp-side-p">${go(`data-side-act="go" data-path="${esc(path)}"`, l, path === now)}`
        + (w.places.length > 1 ? `<button type="button" class="cmp-side-pin" data-side-act="drop" data-path="${esc(path)}" aria-label="${l}をこのワークスペースから外す" title="このワークスペースから外す">${ICO('close', 16)}</button>` : '') + '</li>';
    };
    const item = (r) => {
      const l = esc(workLabel(r)), pin = r.pinned > 0;
      return `<li class="cmp-side-p">${go(`data-side-act="work" data-id="${esc(r.id)}"`, l, r.id === w.id)}`
        + `<button type="button" class="cmp-side-pin" data-side-act="pin" data-id="${esc(r.id)}" aria-pressed="${pin}" aria-label="${l}をピン留め" title="${pin ? 'ピン留めを外す' : 'ピン留めする'}">${ICO('pin', 16, { fill: pin })}</button></li>`;
    };
    let h = `<h2 class="cmp-side-t">このワークスペースの箇所</h2><ul class="cmp-side-l">${w.places.map(place).join('')}</ul>`;
    if (!listed) h += `<button type="button" class="cmp-side-g cmp-side-add app-menu-item app-menu-item--side" data-side-act="add" aria-label="${esc(chipLabel(now))}をこのワークスペースに加える"><span>＋ この箇所を加える</span></button>`;
    const { pins, days } = placeHist.sections(WS.view(acct()) || [], at);
    if (pins.length) h += `<h2 class="cmp-side-t">ピン留め済み</h2><ul class="cmp-side-l">${pins.map(item).join('')}</ul>`;
    if (days.length) h += '<h2 class="cmp-side-t">最近のワークスペース</h2>' + days.map((d) => `<h3 class="cmp-side-d">${d.label}</h3><ul class="cmp-side-l">${d.rows.map(item).join('')}</ul>`).join('');
    return h;
  }
  function histHtml() {
    const w = work();
    if (w && placeHist) return workHtml(w);
    if (!wsNone()) return WS.state(acct()) === 'error' ? '<h2 class="cmp-side-t">このワークスペースの箇所</h2><p class="cmp-side-e">読み込めませんでした。</p>' : '';
    const rows = placeHist && placeHist.view(acct());
    if (!rows) return placeHist && placeHist.state(acct()) === 'error' ? '<h2 class="cmp-side-t">最近開いた箇所</h2><p class="cmp-side-e">読み込めませんでした。</p>' : '';
    const now = placePathNow(), at = Date.now(), books = bookList();
    const item = (r) => {
      const l = esc(chipLabel(r.path)), cur = r.path === now, pin = r.pinned > 0;
      return `<li class="cmp-side-p"><button type="button" class="cmp-side-g app-menu-item app-menu-item--side" data-side-act="go" data-path="${esc(r.path)}"${cur ? ' aria-current="page"' : ''} title="${l}"><span>${l}</span></button>`
        + `<button type="button" class="cmp-side-pin" data-side-act="pin" data-path="${esc(r.path)}" aria-pressed="${pin}" aria-label="${l}をピン留め" title="${pin ? 'ピン留めを外す' : 'ピン留めする'}">${ICO('pin', 16, { fill: pin })}</button></li>`;
    };
    const { pins, days } = placeHist.sections(rows.filter((r) => CD.parsePlacePath(r.path, books)), at);
    let h = pins.length ? `<h2 class="cmp-side-t">ピン留め済み</h2><ul class="cmp-side-l">${pins.map(item).join('')}</ul>` : '';
    if (days.length) h += '<h2 class="cmp-side-t">最近開いた箇所</h2>' + days.map((d) => `<h3 class="cmp-side-d">${d.label}</h3><ul class="cmp-side-l">${d.rows.map(item).join('')}</ul>`).join('');
    return h;
  }
  function paintSide(el, diff, par) {
    el._args = [diff, par];
    const open = sideOpen(), ready = collReady(), recs = collInRange();
    const kinds = REC_KINDS.map(([k, label]) => [label, recs.filter((x) => recKindOf(x) === k).length]).filter((x) => x[1]);
    const vs = diff ? [...diff.keys()] : [];
    const pn = par ? `${CL.parallelsForRange(par, S.ref).length}件` : par === undefined ? '…' : null;
    const mine = mineChapter().entries.length > 0;
    const act = S.recView ? 'rec' : '';
    const row = (id, ico, name, val, more = '', label = `${name} ${val}`) => `<button type="button" class="cmp-side-r app-menu-item app-menu-item--side${act === id ? ' on' : ''}" data-side-act="${id}" aria-label="${esc(label)}" title="${esc(label)}">`
      + `<span class="cmp-side-i" aria-hidden="true">${ico}</span><span class="cmp-side-n">${esc(name)}</span><b class="cmp-side-c">${esc(val)}</b>${more}</button>`;
    const kindTxt = kinds.map(([l, n]) => `${l} ${n}`).join('・');
    const tg = `左の面を${open ? '畳む' : '開く'}`;
    /* #941：一番上は「FishGate」（ホームへの戻り）。#954：畳んだ帯には家のアイコンを出さない（ホームへの入口は、開いたときの「FishGate」の1か所だけ） */
    let h = `<div class="cmp-side-h">${open ? '<a class="cmp-brand" href="/prep/home" title="ホーム：続きの箇所・記録のある箇所" aria-label="FishGate：ホーム"><b class="cmp-brand-n">FishGate</b></a>' : ''}`
      + `<button type="button" class="cmp-side-b" data-side-act="toggle" aria-expanded="${open}" aria-label="${tg}" title="${tg}">${SIDE_ICO}</button></div>`;
    h += row('rec', ICO('record', 20), '記録', ready ? `${recs.length}件` : COLL.state === 'error' ? '読み込めません' : '…',
      kinds.length ? `<span class="cmp-side-k">${kinds.map(([l, n]) => `<span>${esc(l)}<b>${n}</b></span>`).join('')}</span>` : '', `記録 ${ready ? `${recs.length}件` : ''}${kindTxt ? `（${kindTxt}）` : ''}`.trim());
    if (diff !== null) {
      /* 行を押すと最初の違いの節へ。節が2つ以上あれば、行の下の節番号からも選べる（1つのときも、どの節かを番号で示す） */
      h += row('diff', ICO('diff', 20), '本文の違い', !diff ? '…' : vs.length ? `${vs.length}節` : 'なし', '', diff ? `本文の違い ${vs.length ? `${vs.length}節（${vs.join('・')}節）` : 'なし'}` : '本文の違い')
        .replace('<button ', `<button ${vs.length ? `data-v="${vs[0]}" ` : 'disabled '}`);
      if (open && vs.length) h += `<div class="cmp-side-vs" role="group" aria-label="本文の違いのある節">${vs.map((v) => `<button type="button" class="cmp-side-v" data-side-act="diff" data-v="${v}" aria-label="${v}節の本文の違い（${diff.get(v).length}件）の注記へ移る">${v}節</button>`).join('')}</div>`;
    }
    if (pn != null) h += row('par', ICO('layers', 20), '並行箇所', pn);
    h += row('mine', ICO('import', 20), '手元の訳', mine ? 'あり' : 'なし');
    if (open) h += histHtml();
    h += viewBtnHtml();
    if (el._h === h) return;
    const wasView = viewOpen();
    const path = placePathNow(), top = el._path === path ? el.scrollTop : sidePos.path === path ? sidePos.top : 0;
    const f = el.contains(document.activeElement) ? document.activeElement : null, had = f && f.dataset.sideAct ? { cls: f.classList[0], act: f.dataset.sideAct, v: f.dataset.v, path: f.dataset.path, id: f.dataset.id } : null;
    el._h = h;
    el._path = path;
    el.innerHTML = h;
    el.scrollTop = top;
    if (wasView) setViewOpen(true);
    if (had) {
      const b = [...el.querySelectorAll('.' + had.cls)].find((x) => x.dataset.sideAct === had.act && x.dataset.v === had.v && x.dataset.path === had.path && x.dataset.id === had.id)
        || (['add', 'drop'].includes(had.act) && el.querySelector('.cmp-side-g[aria-current="page"]'));   /* 押したボタンが消えたら、今の箇所へ */
      if (b) b.focus({ preventScroll: true });
    }
  }
  const SIDE_ICO = '<svg class="cmp-panel-ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M9.5 5v14"/></svg>';
  main.addEventListener('click', (e) => {
    if (e.target.closest('.cmp-side [data-act="shelf"]')) { setViewOpen(false); openShelf(); return; }
    if (e.target.closest('.cmp-side [data-act="guide"]')) { setViewOpen(false); openGuide(); return; }   /* #961 */
    if (e.target.closest('.cmp-side [data-act="view"]')) { const to = !viewOpen(); closeTextMenus(); setViewOpen(to); return; }
    const b = e.target.closest('.cmp-side [data-side-act]');
    if (!b) return;
    const act = b.dataset.sideAct;
    if (act === 'toggle') toggleSide();
    else if (act === 'rec') openCollected();
    else if (act === 'diff') naGo(Number(b.dataset.v));
    else if (act === 'par') { S.relSide = ''; openInspector({ tab: 'xref' }); const p = paneOf('xref'); if (p) relSideShow($('.cmp-body', p)); }
    else if (act === 'mine') openInspector({ tab: 'cmp' });
    else if (act === 'go') chipGo(b.dataset.path);
    else if (act === 'work') workGo(b.dataset.id);
    else if (act === 'add') addPlace();
    else if (act === 'drop') dropPlace(b.dataset.path);
    else if (act === 'pin') {
      const on = b.getAttribute('aria-pressed') !== 'true';
      (b.dataset.id ? WS.pin(acct(), b.dataset.id, on) : placeHist.pin(acct(), b.dataset.path, on))
        .catch(() => showToast('ピン留めを保存できませんでした。接続を確かめて、もう一度お試しください。'));
    }
  });

  /* 本文の節番号に付ける印（PC の中央、#901）：記録のある節。左の面の件数と同じ、開いている範囲の記録から */
  function markRecVerses() {
    if (isMobile()) return;
    const vs = new Set();
    for (const x of collInRange()) for (let v = Number(x.verse), to = Number(x.verse_end || x.verse); v <= to; v++) vs.add(v);
    main.querySelectorAll(':scope > .cmp-pane[data-idx="0"] .cmp-vh[data-v]').forEach((b) => {
      const v = Number(b.dataset.v), on = vs.has(v);
      b.classList.toggle('has-rec', on);
      b.setAttribute('aria-label', `${v}節を選ぶ${on ? '（記録あり）' : ''}`);
    });
  }

  /* #682：独立レイヤーを出す面か。本文の面（PC は中央、モバイルは本文を出している1面）で、
     この章で語の役割が公開されているときだけ。出せない章へ移ったときは閉じる（公開可否は変えない） */
  function layerFor(unit, idx) {
    if (!S.roleLayer) return false;
    if (S.ot || !roleAvailableHere()) { S.roleLayer = false; return false; }   /* 旧約・出せない章：閉じる */
    if (idx !== 0) return false;   /* 本文の面以外は対象外（フラグは触らない） */
    if (!TEXT_UNITS.includes(unit)) return false;   /* 本文でない面（モバイルの語・記録）は出さない。フラグは残す */
    return true;
  }
  /* 入口：「○○を読む」のタブの操作に並べる。公開可の章の、先頭の本文の面だけ */
  function roleOpenHtml(idx) {
    if (S.ot || !roleAvailableHere()) return '';
    if (idx !== 0) return '';
    return `<button type="button" class="cmp-itab cmp-role-open${S.roleLayer ? ' on' : ''}" data-act="role-open" aria-pressed="${!!S.roleLayer}">語の役割で読む</button>`;
  }
  /* #966（PC）：本文の帯は［本文タブ…］［翻訳を追加］［語順｜文の構造｜語の役割で読む］。下線が付くのが今の読み方。
     本文タブは原語と翻訳（手元の訳を含む）だけで、列ごとに持つ（cfg.rt）。語順・文の構造は原文の見方なので、原語のタブに下線を残して切り替える。
     もう一度押すか、本文タブを押すと戻る。語の役割を読んでいる間も同じ（以前の「← 戻る」） */
  /* #955：PC では、選んでいる読み方を構成に残す（再読み込み・別の箇所から戻ったときも同じ。出せない章では選択を残したまま本文を出す） */
  function roleKeep() { if (!isMobile() && cfg.role !== S.roleLayer) { cfg = Object.assign({}, cfg, { role: S.roleLayer }); saveConfig(); } }
  const btKind = () => (S.ot ? 'ot' : 'nt');
  const btNow = (c) => (S.ot ? otReadNow(c) : langOf(readNow(c)));
  const btName = (k) => (S.ot ? otReadName(k) : readName(k));
  const btStored = (c) => ((cfg.rt[c] || {})[btKind()]) || [];
  /* いま出せるものだけ（章に無い手元の訳などは出さない。保存は消さない） */
  function btOk(k) {
    if (!S.ot) return k === MAT_GREEK || (isTrMat(k) && validRead(k)) || (isMineMat(k) && mineChapterLabels().includes(k.slice(5)));
    return k === 'heb' ? !!S.heb : k === 'mine' || k === LXX_KEY || otTrsNow().map(otTrKey).includes(k) || (k.startsWith('mine:') && otLanesNow().all.includes(k.slice(5)));
  }
  function bodyTabs(c) {
    const list = btStored(c).filter(btOk), cur = btNow(c);
    return list.includes(cur) ? list : list.concat(cur);
  }
  function btSave(c, list) { cfg = Object.assign({}, cfg, { rt: Object.assign({}, cfg.rt, { [c]: Object.assign({}, cfg.rt[c], { [btKind()]: list }) }) }); saveConfig(); }
  const btAll = (c, ...add) => btStored(c).concat(bodyTabs(c), add).filter((k, i, a) => a.indexOf(k) === i);
  function btAddHtml(c) {
    return `<button type="button" class="cmp-bt-add app-btn app-btn--ghost app-btn--icon app-btn--sm" data-act="bt-add" data-col="${c}" aria-haspopup="menu" aria-expanded="false" aria-label="翻訳を追加" title="翻訳を追加">${ICO('bookadd', 20)}</button>`;
  }
  function bodyHeadHtml(c) {
    const main_ = c === readCol(), layer = main_ && !!S.roleLayer && !S.ot && roleAvailableHere(), cur = btNow(c), list = bodyTabs(c);
    const tabs = list.map((k) => {
      const on = !layer && k === cur, name = esc(btName(k)), x = `「${name}」のタブを消す`;
      return `<span class="cmp-ctab cmp-bt${on ? ' on' : ''}" role="presentation" data-tab="${c}"><button type="button" class="cmp-itab${on ? ' on' : ''}${layer && k === cur ? ' cmp-layer-back' : ''}" data-act="${layer && k === cur ? 'role-back' : 'bt'}" data-k="${esc(k)}" aria-pressed="${on}"${layer && k === cur ? ' title="本文に戻る"' : ''}>${name}</button>`
        + (list.length > 1 ? `<button type="button" class="cmp-tab-x" data-act="bt-x" data-k="${esc(k)}" aria-label="${x}" title="${x}">${ICO('close', 14)}</button>` : '') + '</span>';
    }).join('');
    const view = (k) => { const on = !layer && readNow(c) === k; return `<button type="button" class="cmp-itab cmp-view-tgl${on ? ' on' : ''}" data-act="bt-view" data-k="${k}" aria-pressed="${on}">${READ_NAMES[k]}</button>`; };
    const views = S.ot ? '' : view(MAT_WO) + view(READ_DA) + (main_ ? roleOpenHtml(0) : '');
    return `<span class="cmp-btabs">${tabs}</span>${btAddHtml(c)}<span class="cmp-bviews">${views}</span>`;
  }
  /* 選んでいるタブを、横に送る帯の見える位置へ */
  function btShow(pane) {
    const strip = pane && pane.querySelector('.cmp-btabs'), on = strip && strip.querySelector('.cmp-ctab.on');
    if (!on) return;
    const a = strip.getBoundingClientRect(), r = on.getBoundingClientRect();
    if (r.left < a.left) strip.scrollLeft -= a.left - r.left; else if (r.right > a.right) strip.scrollLeft += r.right - a.right;
  }
  function refreshBodyTabs() {
    if (isMobile()) return;
    main.querySelectorAll(':scope > .cmp-pane .cmp-rctl[data-col]').forEach((el) => { el.innerHTML = bodyHeadHtml(el.dataset.col); btShow(el.closest('.cmp-pane')); });
  }
  function btFocus(c, sel) {
    const p = colPane(c), f = p && p.querySelector(sel || '.cmp-bt.on [data-act="bt"]');
    if (f) f.focus({ preventScroll: true });
  }
  /* 本文の列 c の読むものを v にする（タブに無ければ足す） */
  function bodyGo(c, v) {
    btSave(c, btAll(c, langOf(v)));
    const layer = c === readCol() && S.roleLayer;
    if (layer) { S.roleLayer = false; roleKeep(); }
    if (v !== (S.ot ? otReadNow(c) : readNow(c))) {
      if (c !== 'read') setReadCol(c, v);
      else if (S.ot) setOtRead({ value: v });
      else setRead({ value: v });
    }
    if (layer) renderLayout();
    refreshBodyTabs();
    colShow(c);
  }
  function btClose(c, k) {
    const list = bodyTabs(c), i = list.indexOf(k);
    if (list.length < 2 || i < 0) return;
    if (btNow(c) === k) bodyGo(c, list[i + 1] || list[i - 1]);
    btSave(c, btAll(c).filter((x) => x !== k));
    refreshBodyTabs();
    btFocus(c);
  }
  /* 「翻訳を追加」：本文タブに足すものを選ぶ一覧。宛先は、本文の列から押せばその列、ほかの列からは主となる本文の列 */
  function btMenuOpen(btn) {
    const was = btn.getAttribute('aria-expanded') === 'true';
    colMenuClose();
    if (was) return;
    closeTextMenus();
    setViewOpen(false);
    const from = btn.dataset.col, to = colKind(from) === 'read' ? from : readCol();
    const have = colsNow().includes(to) ? bodyTabs(to) : [];
    const item = (k) => `<button type="button" class="app-menu-item" role="menuitem" data-act="bt-pick" data-v="${esc(k)}"><span>${esc(k === 'mine' ? '手元の訳（すべて）' : btName(k))}</span>${have.includes(k) ? '<small>タブにあります</small>' : ''}</button>`;
    const group = (label, keys) => (keys.length ? `<p class="cmp-mat-g">${label}</p>${keys.map(item).join('')}` : '');
    const body = S.ot
      ? group('原文', S.heb ? ['heb'] : []) + group('日本語訳', otTrsNow().map(otTrKey)) + group('ギリシャ語訳', [LXX_KEY]) + group('手元の訳', ['mine', ...otLanesNow().all.map((l) => 'mine:' + l)])
      : group('原文', [MAT_GREEK]) + group('翻訳', trChoices(have.filter(isTrMat)).map((t) => 'tr:' + t.code)) + group('手元の訳', mineChapterLabels().map((l) => 'mine:' + l));
    btn.setAttribute('aria-expanded', 'true');
    btn.insertAdjacentHTML('afterend', `<div class="cmp-colm cmp-addm" role="menu" aria-label="本文タブに足す翻訳" data-col="${from}">${body}<button type="button" class="app-menu-item" role="menuitem" data-act="bt-import"><span>手元の訳を持ち込む</span></button></div>`);
    const m = btn.nextElementSibling, h = btn.closest('.cmp-pane-h').getBoundingClientRect(), a = main.getBoundingClientRect();
    /* ボタンの下に。横に送る幅で列が端にあっても、画面の中に収める */
    m.style.left = `${Math.max(a.left - h.left + 4, Math.min(btn.getBoundingClientRect().left - h.left, a.right - h.left - m.offsetWidth - 4))}px`;
    const f = m.querySelector('button');
    if (f) f.focus({ preventScroll: true });
  }
  /* 宛先の本文の列（本文の列が無ければ開く） */
  function btTarget(from) {
    if (colKind(from) === 'read' && colsNow().includes(from)) return from;
    if (!colsNow().some((c) => colKind(c) === 'read')) openCol('read');   /* 列が上限でも、本文の列は開く（ほかの入口と同じ） */
    return readCol();
  }
  function btPick(from, v) {
    colMenuClose();
    const to = btTarget(from);
    bodyGo(to, v);
    btFocus(to);
  }
  function setRoleLayer(on) {
    if (S.roleLayer === on) return;
    S.roleLayer = on;
    roleKeep();
    renderLayout();
  }

  /* ───────── スマホの本文の面の見出し（#719 段階1：材料の1行）─────────
     本文の直上に［現在の材料名 ▾］と［読む｜比較］の1行だけを出す。材料名を押すと下からシートが開き、そこで選ぶ。
     選べるものは PC と同じ：「読む」＝1つだけ（ギリシャ語／語順／文の構造／各翻訳／この章に取り込んだ訳。取り込み・管理への入口）、
     「比較」＝比較する翻訳を複数（PC の「比較する翻訳」のメニューと同じ中身）。「語の役割で読む」の入口もシートの中に置く。
     シートは PC の材料メニュー（.cmp-tmenu）と同じ要素・同じ開閉の処理（.cmp-tmenu-b）を使い、見た目だけをシートにする */
  function matSheetHtml(title, inner, cls = '') {
    return '<div class="cmp-sheet-bg" data-act="sheet-close"></div>'
      + `<div class="cmp-tmenu cmp-sheet-p${cls}" role="dialog" aria-label="${esc(title)}" hidden>${inner}</div>`;
  }
  function sheetHeadHtml(title) {
    return `<div class="cmp-sheet-h"><b>${esc(title)}</b><button type="button" class="cmp-ibtn app-btn app-btn--ghost app-btn--icon" data-act="sheet-close" aria-label="閉じる" title="閉じる">${ICO('close', 22)}</button></div>`;
  }
  /* #725：材料の一覧には、公開側で休眠している訳（RVR1909＝スペイン語は #722 で非公開、Karl XII＝スウェーデン語）を出さない。
     #726：PC の一覧（比較する翻訳・「○○を読む」のプルダウン・「訳文をすべて選ぶ」）もスマホと同じ扱いにした。
     データ（CompareData.TRANSLATIONS）はそのまま。保存済みの構成で選んでいるものだけは、外せるように一覧に残す */
  const DORMANT_TR = ['KARLXII1873', 'RVR1909'];
  function trChoices(keep) {
    return CD.TRANSLATIONS.filter((t) => !DORMANT_TR.includes(t.code) || keep.includes('tr:' + t.code));
  }
  /* 「読む」のシート：1つだけ選ぶ（ラジオ。PC の「○○を読む」のプルダウンと同じ選択肢） */
  function readChoicesHtml(idx) {
    const cur = readNow();
    const radio = (k, label) => `<label><input type="radio" name="cmp-read" value="${esc(k)}"${k === cur ? ' checked' : ''}> ${esc(label)}</label>`;
    const mine = mineChapterLabels();
    const role = roleOpenHtml(idx) ? `<p class="cmp-mat-act"><button type="button" class="cmp-sbtn app-btn app-btn--row" data-act="role-open">${ICO('role', 20)}<span>語の役割で読む</span></button></p>` : '';
    return `<fieldset class="cmp-mats"><legend class="app-vh">読むもの（1つ選ぶ）</legend>`
      + `<p class="cmp-mat-g">原文</p>${[MAT_GREEK, MAT_WO, READ_DA].map((k) => radio(k, READ_NAMES[k])).join('')}`
      + `<p class="cmp-mat-g">翻訳</p>${trChoices([cur]).map((t) => radio('tr:' + t.code, t.label)).join('')}`
      + `<p class="cmp-mat-g">手元の訳</p>${mine.map((l) => radio('mine:' + l, l)).join('')}${mine.length ? '' : MINE_NONE}${matsImportHtml()}`
      + `${role}</fieldset>`;
  }
  /* いま出している材料の名前（ボタンの1行）。比較は選んでいるものを「・」でつなぐ */
  function matNowName(unit) {
    if (unit === 'text') return shownMats().map(readName).join('・');
    return otLanesNow().seq.map(otReadName).join('・');
  }
  /* ───────── #869：本文の上の言語のタブ（スマホ幅）─────────
     箇所チップと同じ型の［名前 ×］を横に並べ、押すとその言語の本文に切り替わる。×でタブを消す（最後の1つには×を出さない）。
     足す入口は行の末尾の「読むもの」のシート1つ（選んだ言語がタブに加わる：setRead・otReadSave）。
     新約は構成の tabs、旧約はこの端末だけの一覧（OT_TABS_KEY。旧約の「読むもの」の選択と同じ扱い） */
  const OT_TABS_KEY = 'compare_ot_tabs_v1';
  function otTabsLoad() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(OT_TABS_KEY) || 'null'); } catch (_) { d = null; }
    if (Array.isArray(d)) return d.filter((k, i) => typeof k === 'string' && k && d.indexOf(k) === i);
    return [S.heb ? 'heb' : '', ...otTrsNow().map(otTrKey)].filter(Boolean);
  }
  function otTabsSave(list) { try { localStorage.setItem(OT_TABS_KEY, JSON.stringify(list)); } catch (_) { /* 静寂 */ } }
  function otTabs() {
    const mine = otLanesNow().all, trs = otTrsNow().map(otTrKey), cur = otReadNow();
    const ok = (k) => (k === 'heb' ? !!S.heb : k === 'mine' || k === LXX_KEY || trs.includes(k) || (k.startsWith('mine:') && mine.includes(k.slice(5))));
    const t = otTabsLoad().filter(ok);
    return t.includes(cur) ? t : t.concat(cur);
  }
  const langTabs = () => (S.ot ? otTabs() : ntTabs());
  const langNow = () => (S.ot ? otReadNow() : langOf(readNow()));
  function langTabsHtml() {
    const tabs = langTabs(), cur = langNow(), how = S.ot || readNow() === cur ? '' : readName(readNow());
    return tabs.map((k) => {
      const on = k === cur, n = esc(S.ot ? otReadName(k) : readName(k));
      return `<span class="cmp-ltab${on ? ' is-cur' : ''}${tabs.length > 1 ? '' : ' is-last'}" role="listitem"><button type="button" class="cmp-ltab-b" data-act="ltab" data-k="${esc(k)}"${on ? ' aria-current="true"' : ''}><span class="cmp-ltab-n">${n}</span>${on && how ? `<span class="cmp-ltab-s">${esc(how)}</span>` : ''}</button>`
        + (tabs.length > 1 ? `<button type="button" class="cmp-ltab-x" data-act="ltab-x" data-k="${esc(k)}" aria-label="${n}のタブを消す" title="タブを消す">${ICO('close', 16)}</button>` : '') + '</span>';
    }).join('');
  }
  let langLeft = 0;
  /* 描いた後：前の横の位置に戻し、いまのタブが見える位置まで寄せる */
  function langTabsFit() {
    const row = main.querySelector(':scope > .cmp-pane .cmp-ltabs');
    if (!row) return;
    row.scrollLeft = langLeft;
    showInRow(row, row.querySelector('.is-cur'));
  }
  function langTabGo(k) {
    if (S.ot) { setOtRead({ value: k }); return; }
    if (readNow() !== k) setRead({ value: k });
  }
  function langTabClose(k) {
    const tabs = langTabs(), i = tabs.indexOf(k);
    if (i < 0 || tabs.length < 2) return;
    const rest = tabs.filter((x) => x !== k), isCur = k === langNow();
    const next = rest[Math.min(i, rest.length - 1)];
    if (S.ot) {
      if (isCur) langTabGo(next);
      otTabsSave(otTabsLoad().filter((x) => x !== k));
      refreshLangTabs();
    } else if (isCur) setConfig({ tabs: cfg.tabs.filter((x) => x !== k), read: next }, { rerender: 'all' });
    else { setConfig({ tabs: cfg.tabs.filter((x) => x !== k) }); refreshLangTabs(); }
    const f = main.querySelector(`:scope > .cmp-pane .cmp-ltab-b[data-k="${CSS.escape(next)}"]`);
    if (f) f.focus({ preventScroll: true });
  }
  function refreshLangTabs() {
    const row = main.querySelector(':scope > .cmp-pane .cmp-ltabs');
    if (!row) return;
    langLeft = row.scrollLeft;
    row.innerHTML = langTabsHtml();
    langTabsFit();
  }
  function matBtnInner(unit) {
    if (unit !== 'text' && unit !== 'otcmp') return `<span class="cmp-mat-plus">${ICO('plus', 20)}</span>`;   /* #869：いま読んでいるものはタブに出る。#876：タブに足す入口なので「＋」（名前は aria-label・title） */
    /* #724：1節ずつ（ページ送り）のときは、材料ボタンを「比較する翻訳（n）」にする（#775：パネルの「比較」の見出し）。
       それ以外（読む・ページにならないとき）は従来どおり選んでいる材料の名前。どちらを見せるかは CSS（.cmp-paged の有無） */
    const cnt = unit === 'text' ? shownCount() : otLanesCount(otLanesNow());
    const short = `<span class="cmp-mat-s">${ICO('layers', 20)}<span class="cmp-mat-c">比較する翻訳（${cnt}）</span></span>`;
    return `<span class="cmp-mat-n">${esc(matNowName(unit))}</span>${short}${ICO('down', 18)}`;
  }
  /* 材料のシートの中身（見出し＋選択肢）。PC は従来どおり比較のメニューだけ（textMenuHtml・otMenuHtml） */
  /* 本文の文字サイズ（PC は本文の「表示」）。#725：スマホは「…」のメニューの1行（#723 では材料のシートの末尾に置いていた。
     材料のシートは「何を読む／比べるか」だけにする）。選んだ後の処理は PC と同じ（viewChange の cmp-fs） */
  function fontChoicesHtml() {
    return `<div class="cmp-mi cmp-mfs app-menu-item app-menu-item--2line is-static" role="radiogroup" aria-labelledby="cmp-mfs-h">${ICO('textsize', 22)}<span class="cmp-mi-t"><b id="cmp-mfs-h">本文の文字の大きさ</b></span>`
      + `<span class="cmp-mfs-seg">${['小', '中', '大'].map((l, i) => `<label><input type="radio" name="cmp-fs" value="${i}"${cfg.font === i ? ' checked' : ''}><span>${l}</span></label>`).join('')}</span></div>`;
  }
  function tmenuInnerHtml(unit, idx) {
    if (!isMobile()) return unit === 'otcmp' ? otMenuHtml() : textMenuHtml(unit, idx);
    if (unit === 'read') return sheetHeadHtml('読むもの') + readChoicesHtml(idx);
    if (unit === 'text') {
      const role = roleOpenHtml(idx) ? `<p class="cmp-mat-act"><button type="button" class="cmp-sbtn app-btn app-btn--row" data-act="role-open">${ICO('role', 20)}<span>語の役割で読む</span></button></p>` : '';
      return sheetHeadHtml('比較する翻訳') + textMenuHtml(unit, idx) + role;
    }
    if (unit === 'otcmp') return sheetHeadHtml('比較する翻訳') + otMenuHtml();
    return sheetHeadHtml('読むもの') + otReadChoicesHtml();
  }
  /* スマホの見出し。#775：本文の面は［箇所 ▾｜材料 ▾］の1行（画面の上）、比較のタブは［位置と前後｜比較する翻訳］（パネルの中。
     比較は1画面1節のページ送り：pageify）。材料のシートの中身と開閉の処理は共通 */
  function pagerHtml() {
    return '<div class="cmp-pager" role="group" aria-label="節の送り">'
      + `<button type="button" class="cmp-pg-b" data-act="pg-prev" aria-label="前の節" title="前の節">${ICO('prev', 18)}</button>`
      + `<span class="cmp-pg-n" aria-live="polite">${S.ref.ch}:${S.selMade && S.verses.includes(S.selVerse) ? S.selVerse : S.verses[0]}</span>`
      + `<button type="button" class="cmp-pg-b" data-act="pg-next" aria-label="次の節" title="次の節">${ICO('next', 18)}</button></div>`;
  }
  function mobileMatBtnHtml(unit, idx) {
    const cmp = unit === 'text' || unit === 'otcmp';
    return `${cmp ? '' : `<div class="cmp-ltabs" role="list" aria-label="開いている言語">${langTabsHtml()}</div>`}<button type="button" class="cmp-tmenu-b cmp-mat-b" aria-haspopup="dialog" aria-expanded="false" ${cmp ? 'title="比較する翻訳を選ぶ"' : 'aria-label="読むものを選んで足す" title="読むものを選んで足す"'}>${matBtnInner(unit)}</button>`
      + matSheetHtml(cmp ? '比較する翻訳' : '読むもの', tmenuInnerHtml(unit, idx), cmp ? ' cmp-mat-pop' : '');   /* #894：「比較する翻訳」は画面中央のポップアップ */
  }

  /* col：PC の列の id（スマホ幅の土台の面は null）。data-idx="0"＝本文、data-insp＝比較・関連・辞書のタブを持つ列 */
  function buildPane(unit, col, gen) {
    const pane = document.createElement('section');
    pane.className = 'cmp-pane';
    pane.dataset.unit = unit;
    if (col) pane.dataset.col = col;
    const isInsp = !!col && colKind(col) !== 'read', idx = isInsp ? 1 : 0;
    const role = isInsp || !col || col === readCol();   /* #955：「語の役割で読む」は主となる本文の列だけ */
    pane.dataset.idx = String(idx);
    if (isInsp) pane.dataset.insp = '1';
    if (!col) { pane.style.gridArea = 'a'; pane.dataset.area = 'a'; }
    const isText = !isInsp && TEXT_UNITS.includes(unit);
    const mob = isMobile();
    /* #682：「語の役割で読む」の独立レイヤー。先頭の本文の面を、図だけの面に差し替える（本文のタブ・選択・材料は変えない。右の面はそのまま） */
    const layerOn = role && layerFor(unit, idx);
    if (layerOn) pane.dataset.layer = 'role';
    const head = layerOn && mob
      ? '<button type="button" class="cmp-layer-back app-btn app-btn--sm" data-act="role-back" title="本文に戻る">← 戻る</button><span class="cmp-pane-t cmp-layer-t">語の役割で読む</span>'
      : layerOn ? `<div class="cmp-rctl" data-col="${col}">${bodyHeadHtml(col)}</div>${colEndHtml(col, false)}`
      : isInsp ? inspHeadHtml(col, unit)
      : unit === 'collected' ? '<span class="cmp-pane-t">記録</span>'   /* スマホ幅の記録の面 */
      : mob ? mobileMatBtnHtml(unit, idx)
      : `<div class="cmp-rctl" data-col="${col}">${bodyHeadHtml(col)}</div>${colEndHtml(col, false)}`;
    /* #775：スマホの本文の見出し（材料）は、画面の上の1行（cmp-pill-h。#723 では画面下のピルだったが、その位置は切り替えの帯に譲った） */
    const pill = mob && !layerOn && (TEXT_UNITS.includes(unit) || (S.ot && unit !== 'collected'));
    pane.innerHTML = `<header class="cmp-pane-h${layerOn ? ' cmp-layer-h' : ''}${isText || (S.ot && !isInsp && unit !== 'collected') ? ' cmp-text-h' : ' cmp-insp-h'}${pill ? ' cmp-pill-h' : ''}">${head}</header><div class="cmp-body" tabindex="-1"></div>`;
    const body = $('.cmp-body', pane);
    /* #941（PC）：右の面の帯はタブの1行だけ。タブの操作（比較する翻訳・記録の一覧の「戻る」）は、帯の下＝そのタブの中身の先頭に置く。
       本文の面（.cmp-body）の外に置くので、訳を選び直して本文を描き直しても、開いているメニューは残る */
    const tabCtl = isInsp && !mob ? $('.cmp-pane-h > .cmp-insp-2', pane) : null;
    if (tabCtl) body.before(tabCtl);
    renderUnit(unit, body, gen);
    return pane;
  }

  /* ───────── 列を増やす・閉じる（PC、#944・#955）─────────
     どの列の帯も、左からタブ（名前と×で1つ。ctabHtml）、そのすぐ右に＋（新しい列）。
       ・タブの×：そのタブだけを消す（closeTab）。タブが1つの列では、列もなくなる。列もタブも最後の1つのときは出さない
       ・列を閉じる：タブが2つ以上ある列の右端だけに出す（closeCol）。タブが1つの列では×と同じ結果になるので置かない
     ＋を押すと中身の一覧が出て、選ぶとその中身の列が、押した列の右に増える（本文は左端に入る。並びはドラッグで変えられる）。
     タブの列を閉じた後に、その列にあった中身を選ぶと、閉じたときのタブのまま開く */
  const colName = (c) => (c === INSP ? groupTabs().map((t) => t.label).join('・') : colKind(c) === 'read' ? (S.ot ? otReadName(otReadNow(c)) : readName(readNow(c))) : COL_OF[colKind(c)].label);
  /* タブ1つ分：中身（inner）と×。only＝その列のただ1つのタブ */
  function ctabHtml(id, inner, on, only = true, name = only ? colName(id) : COL_OF[id].label) {
    const x = `「${name}」のタブを消す`;
    return `<span class="cmp-ctab${on ? ' on' : ''}${only ? ' is-only' : ''}" role="presentation" data-tab="${id}">${inner}<button type="button" class="cmp-tab-x" data-act="tab-x" data-tab="${id}" aria-label="${x}" title="${x}">${ICO('close', 14)}</button></span>`;
  }
  /* #966：帯の右端は［列を閉じる］［列を追加の＋］。add＝本文でない列は、ここ（タブのすぐ右）に「翻訳を追加」も置く */
  function colEndHtml(c, add = true) {
    const x = `この列を閉じる（${colName(c)}）`, read = colKind(c) === 'read';
    const close = read || (c === INSP && groupTabs().length > 1)
      ? `<button type="button" class="cmp-col-x app-btn app-btn--ghost app-btn--icon" data-act="col-x" data-col="${c}" aria-label="${x}" title="${x}"${read && colsNow().length < 2 ? ' hidden' : ''}>${ICO('colclose', 20)}</button>` : '';
    return (add ? btAddHtml(c) : '')
      + `<span class="cmp-col-end">${close}<button type="button" class="cmp-col-add app-btn app-btn--ghost app-btn--icon" data-act="col-add" data-col="${c}" aria-haspopup="menu" aria-expanded="false" aria-label="新しい列" title="新しい列">${ICO('coladd', 20)}</button></span>`;
  }
  /* その中身を、新しい列として足せない理由（足せるなら ''）。#955：表示中の中身も、もう1つ足せる */
  function colOff(id) {
    if (S.ot && id === 'look') return '旧約にはありません';
    return colsNow().length >= COL_MAX ? `列は${COL_MAX}つまで` : '';
  }
  function colMenuOpen(btn) {
    const was = btn.getAttribute('aria-expanded') === 'true';
    colMenuClose();
    if (was) return;
    closeTextMenus();
    setViewOpen(false);
    btn.setAttribute('aria-expanded', 'true');
    btn.insertAdjacentHTML('afterend', `<div class="cmp-colm" role="menu" aria-label="新しい列に出すもの" data-col="${btn.dataset.col}">${COLS.map((c) => { const off = colOff(c.id); return `<button type="button" class="app-menu-item" role="menuitem" data-act="col-pick" data-v="${c.id}"${off ? ' disabled' : ''}>${ICO(c.ico, 18)}<span>${c.label}</span>${off ? `<small>${off}</small>` : ''}</button>`; }).join('')}</div>`);
    const m = btn.nextElementSibling, h = btn.closest('.cmp-pane-h').getBoundingClientRect();
    m.style.left = `${Math.max(4, Math.min(btn.getBoundingClientRect().left - h.left, h.width - m.offsetWidth - 4))}px`;   /* #955：押した＋の下 */
    const f = m.querySelector('button:not(:disabled)');
    if (f) f.focus({ preventScroll: true });
  }
  function colMenuClose(focusBack) {
    const m = main.querySelector('.cmp-colm');
    if (!m) return;
    const b = m.previousElementSibling;
    m.remove();
    b.setAttribute('aria-expanded', 'false');
    if (focusBack) b.focus({ preventScroll: true });
  }
  document.addEventListener('pointerdown', (e) => { if (!(e.target.closest && e.target.closest('.cmp-colm, [data-act="col-add"], [data-act="bt-add"]'))) colMenuClose(); }, true);
  /* その中身の、まだ使っていない列の id */
  function newCol(id) { let c = id; for (let n = 2; cfg.cols.includes(c); n++) c = `${id}~${n}`; return c; }
  /* 新しい列を1つ足したときの構成。after＝この列の右（無ければ右端） */
  function withCol(id, after) {
    const cols = cfg.cols.slice(), patch = {};
    let c = id;
    if (id === 'dict') S.otDict = true;   /* #956 */
    if (isTab(id) && !cols.includes(INSP) && cfg.grp.includes(id)) { c = INSP; patch.insp = Object.assign({}, cfg.insp, { tab: id }); }
    else c = newCol(id);
    const i = after ? cols.indexOf(after) : cols.length - 1;
    if (id === 'read' && !cols.some((x) => colKind(x) === 'read')) cols.unshift(c); else cols.splice(i + 1, 0, c);
    patch.cols = cols;
    return { c, patch };
  }
  /* タブの列から1つ外したときの構成。出していたタブを外すときは、右隣（無ければ左隣）を出す */
  function outOfGroup(id) {
    if (!cfg.grp.includes(id)) return {};
    const ts = groupTabs().map((t) => t.id), i = ts.indexOf(id), next = ts[i + 1] || ts[i - 1];
    return Object.assign({ grp: cfg.grp.filter((x) => x !== id) }, inspTab() === id && next ? { insp: Object.assign({}, cfg.insp, { tab: next }) } : {});
  }
  function addCol(id, after) {
    if (colOff(id)) return;
    const { c, patch } = withCol(id, after);
    const from = id === 'read' && colPane(readCol()), at = from && captureAnchor($('.cmp-body', from));   /* もう1つの本文は、いま読んでいる節で開く */
    if (id === 'read') patch.cv = readKeep();
    if (at) { const keep = cfg; cfg = Object.assign({}, cfg, patch); anchorNext(c, at); cfg = keep; }
    if (id === 'look' && c !== 'look') { const x = xLook(c); x.on = false; x.ui.toHome(); }
    recols(patch);
    if (id === 'read') { cfg = Object.assign({}, cfg, { cv: readKeep() }); saveConfig(); }   /* 最初に出したものを、その列の読むものとして覚える */
    colShow(c);
    if (id === 'look' && S.selVid) (c === 'look' ? LKUI : xLook(c).ui).runToken(S.selVid);   /* 語を選んでいれば、その語の用例から */
    const f = colPane(c) && colPane(c).querySelector('.cmp-ctab.on [data-act="tab-x"], .cmp-ctab.on button');
    if (f) f.focus({ preventScroll: true });
  }
  /* 横に送る幅のとき、その列を見える位置へ */
  function colShow(c) {
    const p = colPane(c);
    if (!p || main.scrollWidth <= main.clientWidth + 1) return;
    const a = main.getBoundingClientRect(), r = p.getBoundingClientRect();
    if (r.left < a.left) main.scrollLeft -= a.left - r.left; else if (r.right > a.right) main.scrollLeft += r.right - a.right;
  }
  /* 入口（用例を調べる・左の面の行など）から、まだ列の無い中身を開くとき。#955：開いているタブは×でしか閉じないので、
     列が COL_MAX あっても入れ替えずに足す（入りきらなければ横に送る） */
  function openCol(id) {
    if (!colOf(id)) recols(withCol(id, isTab(id) && cfg.cols.includes(readCol()) ? readCol() : null).patch);
    colShow(colOf(id));
  }
  /* #955：2つ目からの用例の列。列ごとに別の調べる面（compare-lookup.js の1組）を持ち、結果はほかの列の操作では替わらない。
     結果は保存しない（1つ目と同じ。再読み込みの後は使い方の1行） */
  const XL = new Map();   /* 列の id → { el, ui, on } */
  function xLook(c) {
    if (XL.has(c)) return XL.get(c);
    const el = document.createElement('section'), x = { el, ui: null, on: false };
    el.className = 'cmp-lookup';
    el.setAttribute('aria-label', '調べる');
    const show = () => { recols(null); colShow(c); };
    x.ui = window.CompareLookup.create(Object.assign({}, lookEnv, {
      panel: el, isOn: () => x.on, dictOn: () => !gated && !isMobile() && !S.solo && !!S.ref && !S.ot && colsNow().includes(c),
      enter() { if (!x.on) { x.on = true; show(); } }, flip() { x.on = x.ui.isOpen(); show(); },
    }));
    XL.set(c, x);
    return x;
  }
  const xLookOn = (c) => XL.has(c) && XL.get(c).on;
  const xLookEach = (f) => { if (!isMobile() && !S.solo) for (const c of colsNow()) if (c !== 'look' && xLookOn(c)) f(XL.get(c).ui); };
  function xLookHide(c) { for (const [k, x] of XL) if ((!c || k === c) && x.el.isConnected) x.ui.hide(); }
  /* 「用例を調べる」を出す面：まだ何も出していない用例の列があればそこ、無ければ1つ目 */
  function lookUI() {
    if (isMobile() || S.solo) return LKUI;
    const a = colsNow(), free = a.includes('look') && !lookOn() && !wordShown() && !witShown() ? null : a.find((c) => colKind(c) === 'look' && c !== 'look' && !xLookOn(c));
    return free ? xLook(free).ui : LKUI;
  }
  /* 用例の列の中身（結果・語の詳細）を手放す */
  function lookDrop() {
    S.wd = null;
    S.wit = null;
    if (lookOn()) { lookHome(); LKUI.toHome(); }
    S.look = false;
  }
  const colSnap = () => ({
    cfg: { cols: cfg.cols.slice(), grp: cfg.grp.slice(), cv: cfg.cv, rt: cfg.rt, role: cfg.role, insp: Object.assign({}, cfg.insp), colw: Object.assign({}, cfg.colw) }, recView: S.recView, wd: S.wd, wit: S.wit, look: lookOn() ? Object.assign({}, LKUI.state) : null, layer: S.roleLayer,
    /* #664：「取り消す」で選択と本文の位置も戻す */
    selVid: S.selVid, selVerse: S.selVerse, selMade: S.selMade, refKey: S.ref ? `${S.ref.book}.${S.ref.ch}.${S.ref.from}.${S.ref.to}` : '', anchors: captureAnchors(),
  });
  /* 列を閉じる（中のタブごと）。タブの並び（cfg.grp）は残るので、開き直すと同じタブで戻る */
  function closeCol(c) { shut(c, {}, colName(c), true); }
  /* タブを消す。その列に残るタブがあれば列は残る */
  function closeTab(id, c = colOf(id)) {
    if (!c) return;
    const name = c === INSP ? COL_OF[id].label : id === 'look' && c === 'look' && S.wd ? '語の詳細' : id === 'look' && c === 'look' && S.wit ? '背景と証言' : colName(c);
    if (c !== INSP) { shut(c, {}, name); return; }
    const patch = outOfGroup(id);
    if (groupTabs().length < 2) { shut(c, patch, name); return; }
    if (isMobile()) return;
    const prev = colSnap();
    S.recView = false;
    recols(patch);
    showUndoToast(prev, `「${name}」のタブを消しました。`);
    const f = colPane(INSP).querySelector('.cmp-itab.on');
    if (f) f.focus({ preventScroll: true });
  }
  function shut(c, patch, name, whole) {
    if (isMobile() || colsNow().length < 2 || !colsNow().includes(c)) return;
    const prev = colSnap();
    const from = c !== 'look' ? '' : S.wit ? `[data-wit="open"][data-id="${S.wit}"]` : `.cmp-card.is-open [data-entry="${S.wd ? 'word' : 'use'}"]`;   /* 用例の列は、開いた入口へフォーカスを戻す */
    if (S.recView && c === recCol()) S.recView = false;
    if (c === 'look') lookDrop();
    const keep = c === 'look' && S.ot && S.witHid;   /* 旧約で隠れている「用例」の列は、並びに残す（新約へ戻ると出る） */
    const cv = Object.assign({}, cfg.cv);
    delete cv[c];
    const rt = Object.assign({}, cfg.rt);
    delete rt[c];
    recols(Object.assign(patch, { cv, rt }, keep ? {} : { cols: cfg.cols.filter((x) => x !== c) }));
    showUndoToast(prev, whole ? `「${name}」の列を閉じました。` : `「${name}」のタブを消しました。`);
    const f = (from && main.querySelector(from)) || main.querySelector(':scope > .cmp-pane [data-act="col-add"]');
    if (f) f.focus({ preventScroll: true });
  }

  /* ───────── タブの移動（PC、#955）─────────
     帯のタブをつかんで動かす。落とし先は縦の線で示し、線が出ていないところで離すと何も変わらない（Esc でもやめる）。
       ・列と列の間：その位置の列になる。タブの列の1つのタブなら、そのタブが独立した列になる（列が COL_MAX あるときは独立できない）
       ・タブの列の帯の上：比較・関連・辞書は、その並びに入る（中の並び替えも同じ）
       ・帯のタブの無いところをつかむと、列ごと動く
     キーボード：タブで Alt＋Shift＋←／→。タブの列では中で1つずつ動き、端からは列ごと動く */
  const putBefore = (list, x, before) => { const a = list.filter((y) => y !== x), i = a.indexOf(before); a.splice(i < 0 ? a.length : i, 0, x); return a; };
  /* 列 c を、列 before の左（null＝右端）へ。動かす列の要素だけを移し、中のスクロールの位置を保つ */
  function moveCol(c, before) {
    const p = colPane(c), pos = [...p.querySelectorAll('*')].filter((e) => e.scrollTop || e.scrollLeft).map((e) => [e, e.scrollTop, e.scrollLeft]);
    main.insertBefore(p, before ? colPane(before) : null);
    recols({ cols: putBefore(cfg.cols, c, before) });
    pos.forEach(([e, t, l]) => { e.scrollTop = t; e.scrollLeft = l; });
    colShow(c);
  }
  /* タブ id を独立した列にして before の左へ */
  function tabToCol(id, before) {
    const c = newCol(id);
    recols(Object.assign(outOfGroup(id), { cols: putBefore(cfg.cols, c, before) }));
    colShow(c);
  }
  /* 列 c のタブ id を、タブの列の before の左（null＝最後）へ */
  function tabToGroup(id, c, before) {
    if (id === 'dict') S.otDict = true;   /* #956 */
    recols({ cols: cfg.cols.filter((x) => x === INSP || x !== c), grp: putBefore(cfg.grp, id, before), insp: Object.assign({}, cfg.insp, { tab: id }) });
    colShow(INSP);
  }
  const DRAG_PX = 5;
  let drag = null;   /* { x0, y0, id（タブ。帯をつかんだときは null）, col, alone（列ごと動く）, on, to, ghost, line } */
  const canDrag = (h) => !isMobile() && !S.solo && !!h && (colsNow().length > 1 || (h.closest('.cmp-pane').dataset.col === INSP && groupTabs().length > 1));
  function dropAt(x, y) {
    const cols = colsNow(), g = colPane(INSP), box = main.getBoundingClientRect();
    if (y < box.top - 24 || y > box.bottom) return null;
    if (g && drag.id && isTab(drag.id) && (drag.col === INSP || !cfg.grp.includes(drag.id))) {
      const h = $('.cmp-pane-h', g).getBoundingClientRect();
      if (x >= h.left && x <= h.right && y <= h.bottom + 8 && !(drag.col === INSP && drag.alone)) {
        const ts = [...g.querySelectorAll('.cmp-ctab')], k = ts.findIndex((t) => { const r = t.getBoundingClientRect(); return x < r.left + r.width / 2; });
        const i = ts.findIndex((t) => t.dataset.tab === drag.id), at = k < 0 ? ts.length : k;
        if (i >= 0 && (at === i || at === i + 1)) return null;
        const r = ts[Math.min(at, ts.length - 1)].getBoundingClientRect();
        return { group: true, before: k < 0 ? null : ts[k].dataset.tab, x: k < 0 ? r.right : r.left, y: h.top + 4, h: h.height - 8 };
      }
    }
    if (!drag.alone && cols.length >= COL_MAX) return null;
    const rs = cols.map((c) => colPane(c).getBoundingClientRect());
    let k = rs.findIndex((r) => x < r.left + r.width / 2);
    if (k < 0) k = cols.length;
    const i = cols.indexOf(drag.col);
    if (drag.alone && (k === i || k === i + 1)) return null;
    const at = k === cols.length ? rs[k - 1].right - 2 : k ? rs[k].left - GUTTER_W / 2 : rs[0].left + 2;
    return { before: cols[k] || null, x: Math.min(Math.max(at, box.left + 2), box.right - 2), y: box.top, h: box.height };
  }
  function dragMove(e) {
    if (!drag || e.pointerId !== drag.pid) return;
    if (!drag.on) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < DRAG_PX) return;
      closeTextMenus(); colMenuClose(); setViewOpen(false);
      drag.on = true;
      try { main.setPointerCapture(drag.pid); } catch (_) { /* 静寂 */ }
      drag.ghost = document.createElement('div');
      drag.ghost.className = 'cmp-drag-g';
      drag.ghost.setAttribute('aria-hidden', 'true');
      drag.ghost.textContent = drag.name;
      drag.line = document.createElement('div');
      drag.line.className = 'cmp-drag-l';
      document.body.append(drag.ghost, drag.line);
      root.classList.add('is-dragging');
      drag.src.classList.add('is-moving');
    }
    e.preventDefault();
    /* 列が横にはみ出しているときは、端に寄せると送る */
    const box = main.getBoundingClientRect();
    if (e.clientX > box.right - 32) main.scrollLeft += 12; else if (e.clientX < box.left + 32) main.scrollLeft -= 12;
    drag.ghost.style.transform = `translate(${e.clientX + 10}px, ${e.clientY + 10}px)`;
    const to = drag.to = dropAt(e.clientX, e.clientY);
    drag.line.hidden = !to;
    if (to) Object.assign(drag.line.style, { left: `${to.x - 1.5}px`, top: `${to.y}px`, height: `${to.h}px` });
  }
  function dragEnd(apply) {
    const d = drag;
    drag = null;
    if (!d || !d.on) return;
    d.ghost.remove(); d.line.remove();
    root.classList.remove('is-dragging');
    d.src.classList.remove('is-moving');
    /* 動かした後の click（×・タブの切り替え）は起こさない */
    const eat = (e) => { e.preventDefault(); e.stopPropagation(); };
    window.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', eat, true), 0);
    if (!apply || !d.to || isMobile() || !colsNow().includes(d.col)) return;
    if (d.to.group) tabToGroup(d.id, d.col, d.to.before); else if (d.alone) moveCol(d.col, d.to.before); else tabToCol(d.id, d.to.before);
  }
  main.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.cmp-pane-h');
    if (e.button !== 0 || !e.isPrimary || !canDrag(h) || e.target.closest('.cmp-col-add, .cmp-col-x, .cmp-bt-add, .cmp-colm, .cmp-tmenu, .cmp-insp-2')) return;
    const t = e.target.closest('.cmp-ctab'), col = h.closest('.cmp-pane').dataset.col, one = col !== INSP || groupTabs().length < 2;
    const id = one ? colKind(h.querySelector('.cmp-ctab').dataset.tab) : t ? t.dataset.tab : null, alone = one || !id;
    drag = { pid: e.pointerId, x0: e.clientX, y0: e.clientY, id, col, alone, src: alone ? h : t, name: alone ? (col === 'look' && S.wd ? '語の詳細' : col === 'look' && S.wit ? '背景と証言' : colName(col)) : COL_OF[id].label, on: false, to: null };
  });
  window.addEventListener('pointermove', dragMove);
  window.addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.pid) dragEnd(true); });
  window.addEventListener('pointercancel', (e) => { if (drag && e.pointerId === drag.pid) dragEnd(false); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag && drag.on) { e.preventDefault(); e.stopPropagation(); dragEnd(false); } }, true);
  main.addEventListener('keydown', (e) => {
    if (!e.altKey || !e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    const h = e.target.closest('.cmp-pane-h'), t = e.target.closest('.cmp-ctab');
    if (!t || !canDrag(h)) return;
    e.preventDefault(); e.stopPropagation();
    const id = t.dataset.tab, col = h.closest('.cmp-pane').dataset.col, d = e.key === 'ArrowRight' ? 1 : -1, isX = e.target.dataset.act === 'tab-x';
    const step = (a, x) => { const i = a.indexOf(x) + d; return i < 0 || i >= a.length ? undefined : a[d > 0 ? i + 1 : i] || null; };
    const ts = groupTabs().map((x) => x.id), inG = col === INSP ? step(ts, id) : undefined;
    if (inG !== undefined) recols({ grp: putBefore(cfg.grp, id, inG) });
    else { const to = step(colsNow(), col); if (to === undefined) return; moveCol(col, to); }
    const n = colPane(col).querySelector(`.cmp-ctab[data-tab="${id}"]`), f = n && n.querySelector(isX ? '[data-act="tab-x"]' : 'button, select, a') ;
    if (f) f.focus({ preventScroll: true });
  });
  /* #664：知らせ（トースト）は画面に1つだけ。面を閉じた・集めた・外した・削除したの4つで同じ形（文＋「取り消す」）を使う。
       ・新しい知らせを出すとき、古い知らせは消す（古い知らせの期限の処理＝保留中の削除の確定は、そのとき済ませる）。
       ・kind：'pane'（面の開閉）｜'coll'（集めたもの）｜'info'。レイアウトが変わったら 'pane' の知らせを消す（面を足した後に
         「面を閉じました」を残さない）。箇所を移ったら全部消す。
       ・onExpire：取り消されずに消えたときの処理（保留中の削除をサーバーへ送る）。undo：「取り消す」を押したときの処理 */
  const TOAST_MS = 7000;
  let toastTimer = 0;
  let toastCur = null;   /* { kind, onExpire } */
  function showToast(text, { kind = 'info', undo = null, onExpire = null } = {}) {
    hideToast();
    const el = document.createElement('div');
    el.className = 'cmp-toast'; el.id = 'cmp-toast'; el.setAttribute('role', 'status'); el.dataset.kind = kind;
    el.innerHTML = `<span class="cmp-toast-t">${esc(text)}</span>` + (undo ? '<button type="button" class="cmp-toast-b">取り消す</button>' : '');
    if (undo) {
      el.querySelector('button').addEventListener('click', () => {
        clearTimeout(toastTimer);
        toastCur = null;   /* 取り消したので期限の処理（onExpire）はしない */
        el.remove();
        undo();
      });
    }
    document.body.appendChild(el);
    toastCur = { kind, onExpire };
    toastTimer = setTimeout(() => hideToast(), TOAST_MS);
  }
  /* kind を渡したときは、その種類の知らせだけを消す */
  function hideToast(kind) {
    if (kind && !(toastCur && toastCur.kind === kind)) return;
    clearTimeout(toastTimer);
    const cur = toastCur;
    toastCur = null;
    const el = document.getElementById('cmp-toast');
    if (el) el.remove();
    if (cur && cur.onExpire) cur.onExpire();
  }
  /* #617／#664：列を閉じた・入れ替えた直後の知らせ。「取り消す」で列の並び・中身・選択（語・節）・本文の位置を前に戻す */
  function showUndoToast(prev, text) {
    showToast(text, {
      kind: 'pane',
      undo: () => {
        if (S.ref && prev.refKey === `${S.ref.book}.${S.ref.ch}.${S.ref.from}.${S.ref.to}`) {
          if (prev.selVid == null || S.byVid.has(prev.selVid)) { S.selVid = prev.selVid; S.selVerse = prev.selVerse; S.selMade = prev.selMade; }
          /* 戻す並びに「用例」の列が無ければ、その中身も手放す（残すと、もう一度列が開く） */
          if (!prev.cfg.cols.includes('look')) lookDrop();
          else { S.wd = prev.wd; S.wit = prev.wit; if (prev.look) LKUI.restore(prev.look); }
        }
        S.recView = prev.recView;
        S.roleLayer = prev.layer;
        setConfig(prev.cfg, { rerender: 'all', anchors: prev.anchors });
        applyHighlights();
        collSyncTarget();
      },
    });
  }

  /* ───────── 本文の位置を保つ（#664）─────────
     面の開閉・面の追加・配置の切り替え・分割幅の変更では、面を組み直す（または幅が変わって折り返しが変わる）ので、
     そのままだと本文が先頭へ戻ったり、見ていた節がずれたりする。操作の前に、本文系の面ごとに「どの節が、面の上端から何 px の所にあるか」を控え、
     組み直した後（描き終えたとき）に同じ所へ当てる。
       ・アンカーは選択中の節（利用者が選んでいて、いま面の中に見えているとき）。選んでいない・見えていないときは、面の上端に見えている最初の節。
       ・選択中の節は、当てた後も面の中に収まるようにする。
       ・節の印の無い面（読み込み中など）は scrollTop をそのまま控える。
     控えは描画世代（S.gen）つきで、その世代の描画にだけ使う（古い控えを後で当てない） */
  /* #955：PC は列ごとに控える（鍵は「単位@列」。同じ単位の列が2つあるため）。その列の控えが無ければ、同じ単位の1つ目の控えを使う。旧約の面も控える */
  const ANCHOR_UNITS = ['read', 'text', 'mine'], ANCHOR_PC = ['otread', 'otcmp', 'heb'];
  const aUnit = (pane) => (pane.dataset.view === 'mine' ? 'mine' : pane.dataset.unit);
  const aKey = (pane) => aUnit(pane) + (pane.dataset.col ? `@${pane.dataset.col}` : '');
  const anchorFor = (map, pane) => map[aKey(pane)] || map[aUnit(pane)];
  function verseEls(body) {
    const out = [];
    body.querySelectorAll('.cmp-verse[data-v], .cmp-run-v[data-v], .red-view .red-v[data-v], .cmp-role section.sd-sentence[data-vs]:not([hidden])').forEach((el) => {
      const from = Number(el.dataset.v || el.dataset.vs);
      if (!Number.isFinite(from)) return;
      const to = el.dataset.ve != null ? Number(el.dataset.ve) : from;
      out.push({ el, from, to: Number.isFinite(to) ? to : from });
    });
    return out;
  }
  /* ───────── 比較のページ送り（スマホ、#723 段階2）─────────
     スマホの「比較」（新約の text・旧約の otcmp）は、スクロールでなく1画面1節のページ送り。描き終えた本文の節（.cmp-verse）をそのまま頁にし、
     本文の面を横のスクロール（scroll-snap）にする。横スワイプでも、ピルの前・次のボタンでも送れる。長い節はその頁の中だけ縦にスクロールする。
     頁の見出し＝節の番号・箇所・「比較する翻訳 ▾」（材料のシート）。節より前の要素（注記・取り込みの入口）は最初の頁に、
     節より後の要素（本文の違い・並行箇所・相互参照・出典）は最後の「注釈」の頁にまとめる（中身は描いたまま。消さない）。
     今の頁の節が「選択節」（selectVerse）。読む⇄比較の切り替えでは、選択節（無ければ見えていた節）の頁で開く（captureAnchor／applyAnchor）。
     読む＝スクロール、比較＝ページ送り、と役割を分ける（読むは従来のまま） */
  const pagedPages = (body) => [...body.querySelectorAll(':scope > .cmp-page')];
  function pageIndex(body) {
    const n = pagedPages(body).length;
    const w = body.clientWidth || 1;
    return Math.max(0, Math.min(n - 1, Math.round(body.scrollLeft / w)));
  }
  function goPage(body, i, smooth) {
    const n = pagedPages(body).length;
    const k = Math.max(0, Math.min(n - 1, i));
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    body.dataset.pg = String(k);
    if (smooth && !reduce && typeof body.scrollTo === 'function') body.scrollTo({ left: k * body.clientWidth, behavior: 'smooth' });
    else body.scrollLeft = k * body.clientWidth;
    syncPager(body, k);
  }
  function pageStep(body, dir) { goPage(body, pageIndex(body) + dir, true); }
  /* 送りの行の節（章:節。#887）と前・次の押せる・押せない。注釈の頁では「注釈」 */
  function syncPager(body, i) {
    const pages = pagedPages(body);
    const k = i == null ? pageIndex(body) : i;
    const pane = body.closest('.cmp-pane');
    const pg = pages[k];
    if (pane) {
      const lab = pane.querySelector('.cmp-pg-n');
      if (lab) lab.textContent = pg && pg.dataset.v ? `${S.ref.ch}:${pg.dataset.v}` : '注釈';
      const pv = pane.querySelector('[data-act="pg-prev"]'), nx = pane.querySelector('[data-act="pg-next"]');
      if (pv) pv.disabled = k <= 0;
      if (nx) nx.disabled = k >= pages.length - 1;
    }
    /* #887：パネルの左上の対象の表示は、送りの行の節と重なるときは出さない（syncPanelRec） */
    const shown = (pg && pg.dataset.v) || '';
    if (body.dataset.pgv !== shown) { body.dataset.pgv = shown; syncPanelRec(); }
    return pg || null;
  }
  function pageOfVerse(body, v) {
    const pages = pagedPages(body);
    const i = pages.findIndex((p) => Number(p.dataset.v) === v);
    return i >= 0 ? i : 0;
  }
  function pageify(body, unit) {
    const items = [...body.children];
    const verses = items.filter((el) => el.matches('.cmp-verse[data-v]'));
    if (!verses.length) return;
    body.classList.add('cmp-paged');
    const lead = [], trail = [];
    /* 書名は箇所名（ピル）の1か所だけ。ページの見出しは章:節だけ（#647 M3 の決まり） */
    let seen = false;
    for (const el of items) { if (el.matches('.cmp-verse[data-v]')) { seen = true; continue; } (seen ? trail : lead).push(el); }
    verses.forEach((sec, i) => {
      sec.classList.add('cmp-page');
      /* #887：節の表示は送りの行（章:節）の1か所だけ。頁の中の節番号と見出しは出さない */
      const vh = sec.querySelector(':scope > .cmp-vh');
      if (vh) vh.remove();
      if (i === 0 && lead.length) {
        const box = document.createElement('div');
        box.className = 'cmp-page-lead';
        lead.forEach((x) => box.appendChild(x));
        sec.prepend(box);
      }
    });
    const rest = trail.filter((el) => !el.matches('.red-detail'));
    if (rest.length) {
      const x = document.createElement('section');
      x.className = 'cmp-page cmp-page-x';
      x.innerHTML = '<div class="cmp-page-h"><span class="cmp-page-ref">この箇所の注釈・並行箇所・相互参照</span></div>';
      rest.forEach((el) => x.appendChild(el));
      body.appendChild(x);
    }
    let t = 0;
    body.onscroll = () => {
      clearTimeout(t);
      syncPager(body);
      t = setTimeout(() => {
        const i = pageIndex(body);
        body.dataset.pg = String(i);
        const pg = syncPager(body, i);
        const v = pg && Number(pg.dataset.v);
        if (v && v !== S.selVerse) selectVerse(v);
      }, 140);
    };
    goPage(body, S.selMade && S.verses.includes(S.selVerse) ? pageOfVerse(body, S.selVerse) : 0, false);
  }
  window.addEventListener('resize', () => main.querySelectorAll('.cmp-body.cmp-paged').forEach((b) => goPage(b, Number(b.dataset.pg) || 0, false)));

  function captureAnchor(body) {
    if (body.classList.contains('cmp-paged')) {
      const pg = pagedPages(body)[pageIndex(body)];
      const v = pg && Number(pg.dataset.v);
      return v ? { v, off: 0, sel: S.selMade && v === S.selVerse } : { v: S.verses[S.verses.length - 1], off: 0, sel: false };
    }
    const br = body.getBoundingClientRect();
    if (!br.height) return null;
    const items = verseEls(body);
    if (!items.length) return { top: body.scrollTop };
    const seen = (r) => r.bottom > br.top + 1 && r.top < br.bottom - 1;
    if (S.selMade && S.selVerse != null) {
      const it = items.find((x) => x.from <= S.selVerse && S.selVerse <= x.to);
      if (it) { const r = it.el.getBoundingClientRect(); if (seen(r)) return { v: S.selVerse, off: r.top - br.top, sel: true }; }
    }
    for (const it of items) {
      const r = it.el.getBoundingClientRect();
      if (r.bottom > br.top + 1) return { v: it.from, off: r.top - br.top, sel: false };
    }
    return { top: body.scrollTop };
  }
  function captureAnchors() {
    const map = {};
    main.querySelectorAll('.cmp-pane').forEach((pane) => {
      const unit = aUnit(pane), key = aKey(pane);
      if (!(ANCHOR_UNITS.includes(unit) || (pane.dataset.col && ANCHOR_PC.includes(unit))) || map[key]) return;
      const body = $('.cmp-body', pane);
      const a = body ? captureAnchor(body) : null;
      if (a) { map[key] = a; if (!map[unit]) map[unit] = a; }
    });
    return map;
  }
  function applyAnchor(body, a) {
    if (!a) return;
    if (body.classList.contains('cmp-paged')) { goPage(body, a.v != null ? pageOfVerse(body, a.v) : 0, false); return; }   /* #723 */
    if (a.top != null) { body.scrollTop = a.top; return; }
    const it = verseEls(body).find((x) => x.from <= a.v && a.v <= x.to);
    if (!it) return;
    const br = body.getBoundingClientRect(), r = it.el.getBoundingClientRect();
    let off = a.off;
    if (a.sel) off = Math.max(0, Math.min(off, body.clientHeight - Math.min(r.height, 48)));   /* 選択中の節は面の中に収める */
    body.scrollTop += (r.top - br.top) - off;
  }
  /* 描き終えた面に、控えた位置を当てる（renderUnit の最後から） */
  function applyPendingAnchor(pane, body, gen) {
    const A = S.anchors;
    if (!A || A.gen !== gen || !pane) return;
    const key = aKey(pane), a = anchorFor(A.map, pane), used = A.used || (A.used = new Set());   /* 1つの面に当てるのは1回だけ */
    if (!a || used.has(key)) return;
    used.add(key);
    applyAnchor(body, a);
  }

  /* 比較・関連・辞書の列の帯（#901・#944・#955）：左からタブ（名前＋×）、＋（colEndHtml）。タブが1つの列は、アイコンと中身の名前。
     そのタブの操作（.cmp-insp-2）：比較＝比較する翻訳のシート（「比較 ▾」のタブで出し入れする。toggleCmpSheet）、記録の一覧＝戻る。buildPane が帯の下へ移す（#941） */
  function inspHeadHtml(col, unit) {
    const tabs = col === INSP ? groupTabs() : INSP_TABS.filter((t) => t.id === colKind(col));
    const on = S.recView && col === recCol() ? '' : col === INSP ? inspTab() : colKind(col);
    const h = tabs.map((t) => ctabHtml(col === INSP ? t.id : col, `<button type="button" role="tab" class="cmp-itab${t.id === on ? ' on' : ''}" data-itab="${t.id}" aria-selected="${t.id === on}"${t.id === 'cmp' ? ' aria-haspopup="true" aria-expanded="false" title="比較する翻訳を選ぶ"' : ''}>${tabs.length === 1 ? ICO(COL_OF[t.id].ico, 16) : ''}<span>${t.label}</span>${t.id === 'cmp' ? ICO('down', 14) : ''}</button>`, t.id === on, tabs.length === 1)).join('');
    let ctl = '';
    if (!on) ctl = '<button type="button" class="cmp-rec-back app-btn app-btn--sm" data-act="rec-back" title="一覧を閉じて、前のタブに戻る">← 戻る</button><span class="cmp-pane-t">記録</span>';
    else if (on === 'cmp') ctl = `<div class="cmp-rctl"><div class="cmp-tmenu" role="group" aria-label="比較する翻訳" hidden>${tmenuInnerHtml(unit, 1)}</div></div>`;
    return `<div class="cmp-insp-1"><div class="cmp-itabs" role="tablist" aria-label="${tabs.map((t) => t.label).join('・')}">${h}</div>${colEndHtml(col)}</div>${ctl ? `<div class="cmp-insp-2">${ctl}</div>` : ''}`;
  }

  /* ───────── 表示単位の描画 ───────── */
  async function renderUnit(unit, body, gen) {
    body.innerHTML = '<p class="cmp-loading">読み込み中…</p>';
    /* #954：比較は、並べ終わって選んでいる節の位置に着くまで見せない（途中の形を挟まない。見出しは初めから出来上がりの形。CSS の [data-wait]） */
    const wait = unit === 'text' || unit === 'otcmp' ? {} : null;
    body._wait = wait;
    body.toggleAttribute('data-wait', !!wait);
    try { await drawUnit(unit, body, gen); } finally { if (wait && body._wait === wait) body.removeAttribute('data-wait'); }
  }
  async function drawUnit(unit, body, gen) {
    /* 旧約の箇所の「自分の訳文」の面（unit＝mine、data-view="mine"）。#708：この面は表示だけで、入力（貼る・確認・管理）はポップアップの中 */
    const pane = body.closest('.cmp-pane');
    const inMine = unit === 'mine';
    if (pane) { if (inMine) pane.dataset.view = 'mine'; else delete pane.dataset.view; }
    /* #666：「○○を読む」でいま出しているもの（語の役割の横スクロールの帯など、見た目の切り替えに使う） */
    const inLayer = !!pane && pane.dataset.layer === 'role' && !inMine;   /* #682 */
    if (pane) { if (inLayer) pane.dataset.read = 'role'; else if (unit === 'read' && !inMine) pane.dataset.read = readNow(colAt(body)); else delete pane.dataset.read; }
    body.classList.remove('cmp-textlike', 'cmp-paged');
    body.onscroll = null;
    delete body.dataset.pg;
    body.scrollLeft = 0;
    try {
      if (inMine) renderMine(body);
      else if (unit === 'heb') renderHeb(body);
      else if (unit === 'otcmp' || unit === 'otread') {
        /* #757：七十人訳は、出すときにだけその章を取得する */
        const lxx = (unit === 'otcmp' ? otLanesNow().lxx : otReadNow(colAt(body)) === LXX_KEY) ? await loadLxx() : null;
        if (gen !== S.gen) return;
        if (unit === 'otcmp') renderOtCmp(body, lxx); else renderOtRead(body, lxx);
      }
      else if (inLayer) await renderRole(body, gen);
      else if (unit === 'text') await renderText(body, gen);
      else if (unit === 'read') await renderRead(body, gen);
      else if (unit === 'dict') await renderDict(body, gen);
      else if (unit === 'word') await renderWord(body);
      else if (unit === 'collected') await renderCollected(body, gen);
      else if (unit === 'xref') await renderXref(body, gen);
      else if (unit === 'witness') await renderWitness(body, gen);
    } catch (e) {
      if (gen === S.gen) body.innerHTML = failHtml('この画面を表示できませんでした。');
      console.error(e);
    }
    /* #723：スマホの比較は1画面1節のページ送り（本文・注釈を足し終えてから頁に分ける） */
    if (gen === S.gen && isMobile() && !inLayer && !inMine && (unit === 'text' || unit === 'otcmp') && !body.querySelector(':scope > .cmp-empty')) pageify(body, unit);
    /* #969：本文の違い。SBLGNT の節の下に注記、本文（読む）は節番号の横にも「*」 */
    if (gen === S.gen && TEXT_UNITS.includes(unit) && !inMine && !inLayer && !S.ot) await naMarks(body, unit, gen);
    if (gen === S.gen) {
      markRecVerses();
      applyHighlights();
      if (pane && !isMobile() && (unit === 'text' || unit === 'otcmp')) revealVerse(body);   /* #901：右の「比較」は、選んでいる節から */
      if (unit === 'otcmp' || unit === 'otread' || unit === 'heb') { otMark(); otDictSync(); }   /* #956：語の印と、辞書の面の語の情報 */
      if (unit === 'dict' && (S.revealVid || (S.selVid && !isMobile()))) revealSelected(body);   /* #616：語を押して語タブに切り替えたとき */
      else if (pane && PN.el && PN.el.contains(pane)) panelRestorePos(pane);   /* #776：閉じる前・タブを替える前に読んでいた位置へ */
      applyPendingAnchor(pane, body, gen);   /* #664：組み直す前の本文の位置へ */
      if (PN.reveal && pane && pane.parentElement === main) revealTarget();   /* #776 */
    }
  }

  const versesTokens = (v) => S.range.filter((t) => Number(t.verse) === v);
  function verseRep(v) {
    const words = versesTokens(v);
    const verse = buildVerse(S.ref.book, S.ref.ch, String(v), words);
    return { words, rep: buildRepresentation({ kind: 'wordOrder' }, verse, getAnalysis(verse)) };
  }
  function greekHtml(v) {
    const { words, rep } = verseRep(v);
    if (!words.length) return '<span class="cmp-missing">（この節の原語データはありません）</span>';
    return GreekTextRenderer.renderBodyColumn(rep, words);
  }

  /* #876：訳文1節分。対応付けのある区間は押せる要素（data-seg＝対応するギリシャ語の tokenId の並び）にする。
     対応の無い区間（補訳など）、対応付けの無い章・訳、本文と一致しない節は、素の文字のまま（案内も出さない）。
     区間の前後の空白は要素の外に置く（選択の枠が空白まで伸びない。文字の並びは変えない） */
  function trTextHtml(al, v, text) {
    const vo = al && al.verses ? al.verses[String(v)] : null;
    const segs = vo && Array.isArray(vo.segments) ? vo.segments : null;
    if (!segs || segs.map((x) => x.t).join('') !== text) return esc(text);
    const idOf = new Map(versesTokens(v).map((t) => [Number(t.tokenIndex), String(Number(t.tokenId))]));
    return segs.map((x) => {
      const ids = (x.tokens || []).map((n) => idOf.get(Number(n))).filter(Boolean);
      if (!ids.length) return esc(x.t);
      const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(x.t);
      return `${m[1]}<span class="cmp-seg" data-seg="${ids.join(' ')}">${esc(m[2])}</span>${m[3]}`;
    }).join('');
  }

  /* 本文（#603）：選んだ材料（orderedMats）を節ごとに並べる。材料が1つなら札なしの単一表示、2つ以上なら1節＝1ブロックに材料ごとの行を積む。
     語順の行は語順チップ（WordOrderRenderer._wlvChipsHTML）を節ごとに、取り込んだ訳の行は旧「自分の訳文」の節セル（mineCellHtml）をそのまま使う */
  /* #723：置き場所（slot:）を、この章の取り込んだ訳で埋める。置き場所が2つある構成では、印の無い訳を slot:imp の位置、
     印のある訳を slot:own の位置に出す（1つだけなら全部）。材料に名前で選んである訳（mine:）は、その位置に出すので重ねない。
     #867：この章に訳が1つも無いときだけ、置き場所を1つ見せる（2つは見せない） */
  const SLOT_EMPTY = '（手元の訳の置き場所です。「比較する翻訳」の「手元の訳を持ち込む」から持ち込むと、ここに並びます）';
  function expandSlots(list) {
    if (!list.some(isSlot)) return list;
    const here = mineChapterLabels();
    const own = ownLabels();
    const named = new Set(list.filter(isMineMat).map((k) => k.slice(5)));
    const both = list.includes(SLOT_IMP) && list.includes(SLOT_OWN);
    const out = [];
    let empty = false;
    for (const k of list) {
      if (!isSlot(k)) { out.push(k); continue; }
      const ls = here.filter((l) => !named.has(l) && (!both || (k === SLOT_OWN ? own.has(l) : !own.has(l))));
      if (ls.length) ls.forEach((l) => out.push('mine:' + l));
      else if (!here.length && !empty) { out.push(k); empty = true; }
    }
    return out.filter((k, i, a) => a.indexOf(k) === i);
  }
  async function renderText(body, gen) {
    if (gen !== S.gen) return;
    const om = orderedMats();
    const mats = orderedShown(om.length ? om : [MAT_GREEK]);
    const codes = mats.filter(isTrMat).map((k) => k.slice(3));
    const needSd = mats.includes(MAT_DA);
    const [trs, als, sd] = await Promise.all([Promise.all(codes.map((c) => getJson(trUrl(c, S.ref.book, S.ref.ch)))), Promise.all(codes.map(alignOf)), needSd ? _loadSrChapter(S.ref.book, S.ref.ch) : null]);
    if (gen !== S.gen) return;
    const trAt = Object.fromEntries(codes.map((c, i) => [c, i]));
    const trText = (i, v) => { const d = trs[i]; const t = d && d.verses ? d.verses[String(v)] : null; return t == null ? null : String(t); };
    const trCell = (i, v) => { const t = trText(i, v); return t == null ? `<span class="cmp-missing">${trs[i] == null && isOffline() ? '（オフラインのため、この訳は表示できません。接続してから開いてください）' : '（この訳にこの節はありません）'}</span>` : trTextHtml(als[i], v, t); };
    const mineLabs = mats.filter(isMineMat).map((k) => k.slice(5));
    const ch = mineLabs.length ? mineChapter() : null;
    const ents = Object.fromEntries(mineLabs.map((l) => [l, mineEntry(ch, l)]));
    const multi = mats.length > 1;
    /* #925：内蔵の訳の札には印（data-builtin。「内蔵」の字は CSS が足す） */
    const tag = (t, builtin) => (multi ? `<span class="cmp-tr-tag app-scripture-label" title="${esc(t)}${builtin ? '（内蔵）' : ''}"${builtin ? ' data-builtin' : ''}>${esc(t)}</span>` : '');
    /* #771：取り込んだ訳を並べていても、本文の面には取り込みのボタンを置かない（入口は「記録」のタブの1つ） */
    body.classList.add('cmp-textlike');
    let h = '';
    for (const v of S.verses) {
      h += `<section class="cmp-verse app-scripture-verse" data-v="${v}"><button type="button" class="cmp-vh" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button><div class="cmp-verse-b app-scripture-set">`;
      for (const k of mats) {
        if (k === MAT_GREEK) h += `<div class="cmp-gk app-scripture" data-v="${v}">${tag('SBLGNT')}${greekHtml(v)}</div>`;
        else if (k === MAT_WO) h += `<div class="cmp-wo-row" data-v="${v}">${tag('語順')}${woHtml(v)}</div>`;
        else if (k === MAT_DA) h += `<div class="cmp-da-row" data-v="${v}">${tag('文の構造')}${sd ? '<div class="cmp-da"></div>' : '<span class="cmp-missing">（この章の構文データがありません）</span>'}</div>`;
        else if (isTrMat(k)) { const c = k.slice(3); h += `<div class="cmp-tr app-scripture" data-v="${v}" data-code="${c}">${tag(TR_BY_CODE[c].short, true)}${trCell(trAt[c], v)}</div>`; }
        else if (isSlot(k)) h += `<div class="cmp-tr cmp-slot app-scripture" data-v="${v}" data-code="SLOT" data-slot="${k.slice(5)}">${tag(SLOT_NAMES[k])}<span class="cmp-missing">${esc(SLOT_EMPTY)}</span></div>`;
        else { const l = k.slice(5); h += `<div class="cmp-tr cmp-mine-t app-scripture" data-v="${v}" data-code="MINE" data-label="${esc(l)}">${tag(l)}${mineCellHtml(ents[l], v)}</div>`; }
      }
      if (mineLabs.length) h += mineMemoRows(v);
      h += '</div></section>';
    }
    body.innerHTML = h;
    if (!sd) return;
    /* 文の構造：リーダーの renderDAReadingView にその節のトークンだけを渡す（節をまたぐ文は、その節の部分だけが出る） */
    if (mats.includes(MAT_DA)) body.querySelectorAll('.cmp-da-row[data-v] .cmp-da').forEach((box) => renderDAReadingView(box, sd, versesTokens(Number(box.parentElement.dataset.v))));
  }

  /* #666：「読むもの」で選んだ1つを、箇所の範囲まるごと通して出す。節番号を押すとその節を選ぶ（PC は1節ずつの行、スマホ幅は1つの段落。#901）。
       ギリシャ語：リーダーのギリシャ語本文と同じ語の要素（.wlv-chip.gk-word と data-token-id。語を押すと語義が出る）を1つの段落に流す。
       語順：語順チップを1つの流れに並べる。文の構造・語の役割：リーダーの部品をそのまま（もともと範囲を通して描く）。
       各訳・取り込んだ訳：訳文を1つの段落に流す（#876：口語訳と WEB は、対応付けのある区間を押すと、その原語の語を押したのと同じ。取り込んだ訳の節の本文は旧「自分の訳文」の節セル mineCellHtml をそのまま使う） */
  async function renderRead(body, gen) {
    const k = readNow(colAt(body));
    if (k === READ_DA) { await renderDA(body, gen); return; }
    body.classList.add('cmp-textlike');
    const mob = isMobile();
    /* #901：PC の中央は1節ずつの行（左端に節番号）。スマホ幅は続けて読む1つの段落（節番号は文の中） */
    const vh = (v) => (mob ? `<button type="button" class="cmp-vh cmp-vh-in" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button>` : '');
    const run = (tag, cls, parts) => (mob ? `<${tag} class="cmp-run ${cls}">${parts.map((x) => x[1]).join(tag === 'p' ? ' ' : '')}</${tag}>`
      : parts.map(([v, x]) => `<section class="cmp-verse" data-v="${v}"><button type="button" class="cmp-vh" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button><div class="cmp-verse-b"><${tag} class="cmp-run ${cls}">${x}</${tag}></div></section>`).join(''));
    let h = '';
    if (k === MAT_GREEK) {
      h = run('p', 'cmp-run-gk gk-text app-scripture', S.verses.map((v) => {
        const words = versesTokens(v);
        const { rep } = verseRep(v);
        const inner = words.length ? rep.chips.map((c, i) => {
          const tid = isFinite(Number(c.tokenId)) ? String(Number(c.tokenId)) : '';
          return `<span class="wlv-chip gk-word" data-token-id="${tid}">${esc(c.greek)}</span>${esc((words[i] && words[i].after) || '')}`;
        }).join(' ') : '<span class="cmp-missing">（この節の原語データはありません）</span>';
        return [v, `<span class="cmp-run-v" data-v="${v}">${vh(v)}${inner}</span>`];
      }));
    } else if (k === MAT_WO) {
      h = run('div', 'cmp-run-wo wlv-flow-stream', S.verses.map((v) => {
        const { words, rep } = verseRep(v);
        const inner = words.length ? WordOrderRenderer._wlvChipsHTML(rep.chips, { stopPropagation: false }) : '<span class="cmp-missing">（この節の原語データはありません）</span>';
        return [v, (mob ? `<span class="cmp-run-v" data-v="${v}">${vh(v)}</span>` : '') + inner];
      }));
    } else if (isTrMat(k)) {
      const [d, al] = await Promise.all([getJson(trUrl(k.slice(3), S.ref.book, S.ref.ch)), alignOf(k.slice(3))]);
      if (gen !== S.gen) return;
      const miss = d == null && isOffline() ? '（オフラインのため、この訳は表示できません。接続してから開いてください）' : '（この訳にこの節はありません）';
      h = run('p', 'cmp-run-tr app-scripture', S.verses.map((v) => {
        const t = d && d.verses ? d.verses[String(v)] : null;
        return [v, `<span class="cmp-run-v" data-v="${v}">${vh(v)}${t == null ? `<span class="cmp-missing">${miss}</span>` : trTextHtml(al, v, String(t))}</span>`];
      }));
    } else if (isMineMat(k)) {
      const l = k.slice(5);
      const e = mineEntry(mineChapter(), l);
      h = run('p', 'cmp-run-tr cmp-mine-t app-scripture', S.verses.map((v) => [v, `<span class="cmp-run-v" data-v="${v}">${vh(v)}${mineCellHtml(e, v)}</span>`]));
    }
    if (gen !== S.gen) return;
    body.innerHTML = h;
    if (mob) keepVerseNumbers(body);
  }

  /* #939：続けて読む形の節番号（button）は、直後で折り返せてしまう（ボタンは前後に改行の余地を持つ）。番号と、その節の最初の語
     （日本語は最初の1字と後ろに付く句読点）を折り返さない1つの箱に入れる。語順は番号と最初の語チップを1つの箱に入れる。
     文字の並びは変えない。訳文の区間（.cmp-seg）の途中で切るときは、区間を同じ data-seg の2つに分ける（押す・選ぶは従来どおり） */
  const HEAD_UNIT = /^\s*(?:[「『（〔【〈《]*[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff][、。，．」』）〕】〉》々ーぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ]*|\S+)/u;
  function keepVerseNumbers(body) {
    body.querySelectorAll('.cmp-vh-in').forEach((num) => {
      const run = num.closest('.cmp-run-v');
      if (!run || num.parentElement.classList.contains('cmp-nw')) return;
      const box = document.createElement('span');
      box.className = 'cmp-nw';
      if (run.parentElement.classList.contains('cmp-run-wo')) {
        let chip = run.nextElementSibling;
        while (chip && chip.classList.contains('wlv-phrase-sep')) chip = chip.nextElementSibling;
        if (!chip || !chip.classList.contains('wlv-chip')) return;
        box.classList.add('cmp-nw-wo');
        run.before(box);
        box.append(run, chip);
        return;
      }
      const walker = document.createTreeWalker(run, NodeFilter.SHOW_TEXT);
      let text = null;
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!(num.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING) || !n.data.trim() || num.contains(n) || n.parentElement.closest('.cmp-mine-span, .cmp-vd')) continue;
        text = n;
        break;
      }
      const head = text && HEAD_UNIT.exec(text.data);
      if (!head) return;
      let host = text;
      while (host.parentNode !== run) host = host.parentNode;
      num.before(box);
      while (box.nextSibling !== host) box.append(box.nextSibling);
      const len = head[0].length;
      if (host === text) {
        if (len < text.length) text.splitText(len);
        box.append(text);
      } else if (len < text.length && text.parentNode === host) {
        const first = host.cloneNode(false);
        const rest = text.splitText(len);
        for (let n = host.firstChild; n && n !== rest;) { const nx = n.nextSibling; first.append(n); n = nx; }
        box.append(first);
      } else {
        box.append(host);
        /* 語のあとに続く句読点（ギリシャ語の after）も同じ箱へ */
        const tail = box.nextSibling;
        const m = tail && tail.nodeType === 3 && /^[^\s]+/.exec(tail.data);
        if (m) { if (m[0].length < tail.length) tail.splitText(m[0].length); box.append(tail); }
      }
    });
  }

  /* 語順の行：リーダーの語順チップ（WordOrderRenderer._wlvChipsHTML）を1節分 */
  function woHtml(v) {
    const { words, rep } = verseRep(v);
    return words.length ? `<div class="wlv-flow-stream">${WordOrderRenderer._wlvChipsHTML(rep.chips, { stopPropagation: false })}</div>` : '<span class="cmp-missing">（この節の原語データはありません）</span>';
  }

  /* 文の構造で読む：リーダーの renderDAReadingView に範囲のトークンを渡す（リーダーの StudyPanel と同じ再利用） */
  async function renderDA(body, gen) {
    const sd = await _loadSrChapter(S.ref.book, S.ref.ch);
    if (gen !== S.gen) return;
    if (!sd) { body.innerHTML = failHtml('この章の構文データがありません。'); return; }
    body.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'cmp-da';
    body.appendChild(box);
    renderDAReadingView(box, sd, S.range);
  }

  /* 語の役割で読む：リーダーの _renderRoleReadingView で章を描き、範囲外の文を隠す（文は節の途中で切れることがあるので、
     範囲に掛かる文は残す）。公開可の箇所でだけ選択肢に出る（unitAvailable） */
  async function renderRole(body, gen) {
    await window._rkAvailPromise;
    const sd = await _loadSrChapter(S.ref.book, S.ref.ch);
    if (gen !== S.gen) return;
    body.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'cmp-role';
    body.appendChild(box);
    const starts = sd && Array.isArray(sd.sentences) ? sd.sentences.map((s) => verseOfRef(s.ref)) : [];
    const hideOut = () => {
      box.querySelectorAll('section.sd-sentence').forEach((sec, i) => {
        if (sec.dataset.cmpChecked) return;
        sec.dataset.cmpChecked = '1';
        const st = starts[i], en = i + 1 < starts.length ? starts[i + 1] : Infinity;
        sec.dataset.vs = String(st);
        sec.dataset.ve = String(en);
        if (!(st <= S.ref.to && en >= S.ref.from)) sec.hidden = true;
      });
      applyHighlights();
    };
    new MutationObserver(hideOut).observe(box, { childList: true, subtree: true });
    await _renderRoleReadingView(box, sd, S.tokens);
    hideOut();
  }
  function verseOfRef(ref) { const m = String(ref || '').match(/:(\d+)/); return m ? Number(m[1]) : NaN; }

  /* 語・分布の面に出す節（未選択なら範囲の先頭節）。lemma の読み込みは節ごとに違い、後から始めた描画が先に終わることがあるので、
     各面は読み込みの後でもう一度これと照らし、替わっていたら今の節で描き直す（古い節で上書きしない） */
  const NO_SENSE = '<p class="cmp-empty">この節に、語義のある語はありません。</p>';
  const faceVerse = () => (S.selVerse != null ? S.selVerse : S.verses[0]);
  const dictCards = (toks, senseMap, alias, proper) => CD.buildCards(toks, {
    senseMap, alias, properNouns: proper,
    lemmaOf: (s) => _lemmaDone.get(s) || null,
    morphTextOf: (t) => CD.morphLabelJa(t, typeof decodeMorph === 'function' ? decodeMorph(t) : null),
  });
  /* 辞書（NTSJA）：選択節（未選択なら範囲の先頭節）のトークンを、すべて本文順にカード化。
     #918：語の並びだけの面。検索の欄・一覧・節の番号・語の絞り込みは置かない（用例は、開いた語の中の「用例を調べる」から） */
  async function renderDict(body, gen) {
    if (S.ot) { renderOtDict(body); return; }   /* #956 */
    const v = faceVerse();
    const toks = versesTokens(v);
    const [senseMap, alias, proper, diffs] = await Promise.all([dictData.senseMap(), dictData.alias(), dictData.proper(), diffVerses()]);
    await ensureLemmas(CD.lemmaStrongsFor(toks, senseMap, alias));
    if (gen !== S.gen) return;
    if (v !== faceVerse()) return renderDict(body, gen);   /* 読み込み中に節が替わった */
    const moved = S.dictVerse !== v || (!!body.dataset.dv && body.dataset.dv !== String(v));
    S.dictVerse = v;
    body.dataset.dv = String(v);   /* #955：辞書の列が2つ以上あるとき、列ごとに見る */
    const cards = dictCards(toks, senseMap, alias, proper);
    _dictCards.clear();
    for (const c of cards) _dictCards.set(c.vid, c);
    body.innerHTML = cards.length ? `<ol class="cmp-cards cmp-inter" aria-label="${v}節の語">${cards.map(cardHtml).join('')}</ol>${dictDiffHtml(v, cards, (diffs && diffs.get(v)) || [])}` : NO_SENSE;
    LKUI.sync();   /* 保存した探し方を、アカウントと合わせる（30秒に1回まで） */
    if (moved) { body.scrollTop = 0; dockClear(body); }   /* 別の節は先頭から */
    if (dockRO) dockRO.observe(body);
  }
  /* #923：語の並びの下の「本文の違い」。読みは比較の面と同じもの（naBoxHtml＝na28-judgments.json）。
     その下に、この節の本文の語のうち NA28 と違う語を、語の並びと同じ形で出す（開き方も同じ）。違いの無い節には何も出さない */
  function dictDiffHtml(v, cards, list) {
    if (!list.length) return '';
    const vids = new Set();
    for (const it of list) {
      const toks = S.tokens.filter((t) => Number(t.verse) >= it.verseFrom && Number(t.verse) <= it.verseTo);
      for (const t of CD.na28TextWords(it, toks)) vids.add(t.verseId);
    }
    const words = cards.filter((c) => vids.has(c.vid));
    return `<section class="cmp-dna" aria-label="${v}節の本文の違い">${naBoxHtml(list)}`
      + (words.length ? `<p class="cmp-dna-t">違いのある語</p><ol class="cmp-cards cmp-inter" aria-label="${v}節の違いのある語">${words.map(cardHtml).join('')}</ol>` : '')
      + '</section>';
  }
  /* スマホ幅。PC はその語のある行の下に開く（placeRow）。
     #924：開いた語の情報（.cmp-card-b）は、語の並びの上に重ねて出す（並びは動かさない。スクロールしない面 .cmp-pane が基準）。
     置く側は、選んだ語の下（面の下端）か上（面の上端）のうち、語を隠さず入る方。どちらにも入らなければ広い方で、中身を送る。
     並びを送るのは、選んだ語が見えていないときと、狭い画面で DOCK_MIN も取れないとき（1行分 DOCK_NUDGE まで）だけ。
     still：並びを送らずに置き直す（面の大きさが変わった・読んでいた位置へ戻した）。force：置いてあっても置き直す */
  const DOCK_GAP = 8, DOCK_MIN = 112, DOCK_NUDGE = 48;
  function dockClear(body) { delete body.dataset.dock; body.style.removeProperty('--dock-h'); }
  /* #930（PC）：開いた語の情報は、その語のある行の下に開き、下の行を押し下げる。
     行の切れ目は折り返しで決まるので、開くたび・幅が変わるたびに測り、次の行からの語（.is-after）を情報の後ろへ回す。同じ行の後ろの語は行に残る。
     開いた語の li は display:contents なので、位置は塊のボタンで測る */
  const headTop = (card) => $('.cmp-card-h', card).getBoundingClientRect().top;
  function arrangeInter(list) {
    const cards = [...list.children];
    cards.forEach((c) => c.classList.remove('is-after'));
    const i = cards.findIndex((c) => c.classList.contains('is-open'));
    if (i < 0) return;
    const top = headTop(cards[i]), from = cards.findIndex((c, j) => j > i && headTop(c) > top + 2);
    if (from > 0) cards.slice(from).forEach((c) => c.classList.add('is-after'));
  }
  const arrangeAll = (body) => body.querySelectorAll('.cmp-inter').forEach(arrangeInter);
  /* 開いた・押し直したときに、行と情報が見えていなければ並びを送る（情報の下端まで。面より高いときは行を上端に） */
  function placeRow(body, { still = false, force = false } = {}) {
    arrangeAll(body);
    const card = body.querySelector('.cmp-card.is-open'), box = card && $('.cmp-card-b', card);
    if (!box) { delete body.dataset.dock; return; }
    if (box.dataset.side) { delete box.dataset.side; box.style.maxHeight = box.style.top = ''; box.classList.remove('is-cut'); }   /* スマホ幅で置いたもの */
    body.style.removeProperty('--dock-h');
    const key = `${card.dataset.vid}|${card.closest('.cmp-dna') ? 'd' : ''}`, fresh = body.dataset.dock !== key;
    if (still || !(fresh || force) || !body.clientHeight) return;
    const b = body.getBoundingClientRect(), top = headTop(card) - b.top - DOCK_GAP, bottom = box.getBoundingClientRect().bottom - b.top - body.clientHeight + DOCK_GAP;
    if (top < 0) body.scrollTop += top; else if (bottom > 0) body.scrollTop += Math.min(top, bottom);
    body.dataset.dock = key;
  }
  /* 開いている語を替えると、上の行の情報が閉じて並びが詰まる。押した行がその場に留まるように、替える前の位置へ送り直す */
  function rowKeep() {
    if (isMobile() || !S.selVid) return () => {};
    const at = [...document.querySelectorAll('.cmp-pane[data-unit="dict"] > .cmp-body')].map((body) => {
      const c = [...body.querySelectorAll(`.cmp-card[data-vid="${CSS.escape(S.selVid)}"]`)].find((x) => !!x.closest('.cmp-dna') === !!S.selDiff);
      return c && [body, c, headTop(c)];
    }).filter(Boolean);
    return () => at.forEach(([body, c, y]) => { arrangeAll(body); body.scrollTop += headTop(c) - y; });
  }
  function placeDock(body, { still = false, force = false } = {}) {
    if (!isMobile()) { placeRow(body, { still, force }); return; }
    const card = body.querySelector('.cmp-card.is-open'), box = card && $('.cmp-card-b', card);
    if (!box) { delete body.dataset.dock; return; }   /* 末尾の余白（--dock-h）は残す。縮めると、閉じたときに並びがずれる */
    const key = `${card.dataset.vid}|${card.closest('.cmp-dna') ? 'd' : ''}`, fresh = body.dataset.dock !== key;
    if (!fresh && !force && box.dataset.side) return;
    const head = $('.cmp-card-h', card), H = body.clientHeight;
    box.style.maxHeight = '';
    box.classList.remove('is-cut');
    const full = box.offsetHeight;
    const need = Math.min(full, Math.round(H * 0.7));
    if (!need) return;   /* 面が隠れている間は置けない（出たときに置く） */
    const go = !still && (fresh || force);
    const room = () => { const b = body.getBoundingClientRect(), h = head.getBoundingClientRect(); return { above: h.top - b.top, below: b.top + H - h.bottom }; };
    const keep = Math.max(need + DOCK_GAP, parseFloat(body.style.getPropertyValue('--dock-h')) || 0);
    body.style.setProperty('--dock-h', `${keep}px`);
    let m = room();
    if (go && (m.above < 0 || m.below < 0)) {
      const h = head.offsetHeight;
      if (m.above < 0) body.scrollTop += m.above - DOCK_GAP;
      else body.scrollTop += m.below < -h ? m.above - DOCK_GAP : DOCK_GAP - m.below;
      m = room();
    }
    const fit = (x) => x - 2 * DOCK_GAP;
    let side = fit(m.below) >= need ? 'bottom' : fit(m.above) >= need ? 'top' : m.below >= m.above ? 'bottom' : 'top';
    const lack = Math.min(need, DOCK_MIN) - fit(m[side === 'top' ? 'above' : 'below']);
    if (go && fresh && lack > 0) {
      if (side === 'top' && body.scrollTop < Math.min(lack, DOCK_NUDGE)) side = 'bottom';
      const d = Math.min(DOCK_NUDGE, Math.min(need, DOCK_MIN) - fit(m[side === 'top' ? 'above' : 'below']));
      if (d > 0) body.scrollTop += side === 'top' ? -d : d;
      m = room();
    }
    box.dataset.side = side;
    box.style.maxHeight = `${Math.max(Math.min(need, 88), Math.min(need, Math.floor(fit(side === 'top' ? m.above : m.below))))}px`;
    box.style.top = side === 'top' ? `${body.offsetTop + DOCK_GAP}px` : '';
    box.classList.toggle('is-cut', parseFloat(box.style.maxHeight) < full);   /* 中を送るときは、文が「×」の下を通らない幅にする */
    body.dataset.dock = key;
  }
  const dockAll = (o) => document.querySelectorAll('.cmp-pane[data-unit="dict"] > .cmp-body').forEach((b) => placeDock(b, o));
  const dockRO = typeof ResizeObserver === 'function' ? new ResizeObserver((es) => es.forEach((e) => { if (e.target.isConnected) placeDock(e.target, { still: true, force: true }); else dockRO.unobserve(e.target); })) : null;
  if (document.fonts) document.fonts.addEventListener('loadingdone', () => dockAll({ still: true, force: true }));
  /* 著者プロファイル（#548）：語義の割り当て済みの語について、
     その語義の著者別の用例数（sense-by-author.json）を横棒と件数で出す。解釈・評価の文章は書かない（数と分布だけ）。
     割り当ての取得は辞書の面と同じ経路（sense-map＋strong-alias＋lemmas → CompareData.buildCards の kind='sense'）。 */
  /* #663：利用者向けの数は小数を出さない（表示だけ。データ・計算は変えない）。0 より大きく 1 未満（0.5 など、割り当てを分けた用例の取り分）は
     四捨五入で 0 や 1 に変わってしまうので「1未満」と書く */
  const numJa = (x) => { const v = Number(x); if (!isFinite(v)) return '0'; if (v > 0 && v < 1) return '1未満'; return Math.round(v).toLocaleString('ja-JP'); };
  /* #771：用例の各面の見出しは1行だけ（見出し語＋要る所だけ語義の名前＋数）。語形・Strong 番号・語義番号は「語義」のカードにだけ出す */
  function useHeadHtml(c, { sense = false, all = '' } = {}) {
    /* #928（中身だけのページ）：語と語義はページの先頭にあるので繰り返さない。語義の候補が複数で、どれの項目か要るときだけ名前を出す */
    if (S.solo) return sense && c.sense.candidate ? `<div class="cmp-acard-h"><b class="cmp-sense-l">${esc(c.sense.label)}</b>${all ? `<span class="cmp-acard-all">${all}</span>` : ''}</div>` : '';
    return `<div class="cmp-acard-h"><span class="cmp-gk-l cmp-acard-lem">${esc(c.lemma)}</span>`
      + (sense ? `${c.sense.candidate ? `<span class="cmp-badge is-cand" title="${esc(CD.SENSE_CANDIDATES_NOTE)}">候補</span>` : ''}<b class="cmp-sense-l">${esc(c.sense.label)}</b>` : '')
      + (all ? `<span class="cmp-acard-all">${all}</span>` : '') + '</div>';
  }
  /* この4つ（authorFace・coocFace・syntaxFace・domainsFace）は、語 t の1つ分を返す（#922：以前は節の語すべてを並べる面だった）。
     { items: 語義ごとの項目の HTML, note: 凡例, credit: 出典 }。語義の割り当てが無い語は items が空。
     読み込めない・データに無い書のときは { miss: 1行の HTML }（wordFacesHtml が見る） */
  const FACE_FAIL = () => ({ miss: failHtml('この項目を表示できませんでした。') });
  async function authorFace(t) {
    const toks = [t];
    const [senseMap, alias, data] = await Promise.all([dictData.senseMap(), dictData.alias(), dictData.byAuthor()]);
    await ensureLemmas(CD.lemmaStrongsFor(toks, senseMap, alias));
    if (!data) return FACE_FAIL();
    const author = CD.authorOfBook(data, S.ref.book);
    if (!author) return { miss: '<p class="cmp-empty">この書の著者は著者別データにありません。</p>' };
    const cards = CD.expandCandidates(CD.buildCards(toks, { senseMap, alias, lemmaOf: (s) => _lemmaDone.get(s) || null })
      .filter((c) => c.kind === 'sense'))
      .map((c) => Object.assign(c, { dist: CD.senseByAuthor(data, c.sense.strong, c.sense.id) }))
      .filter((c) => c.dist);
    const n = numJa;
    const solo = !!S.solo;
    const note = solo ? '' : `<b>太字</b>＝この書の著者（${esc(author.label)}）`;
    const items = [];
    let whole = null;
    for (const c of cards) {
      const max = Math.max(1, ...c.dist.map((d) => d.count));
      const all = c.dist.reduce((x, d) => x + d.count, 0);
      if (!c.sense.candidate) whole = { label: 'この語義の用例', n: n(all) };
      /* #928：用例のある著者を先に棒で出し、無い著者は名前だけを末尾の1行に（#929：棒の無い「0」を件数の列にそろえて置く） */
      const rows = solo ? c.dist.filter((d) => d.count) : c.dist, zero = solo ? c.dist.filter((d) => !d.count) : [];
      items.push(`<li class="cmp-acard app-card app-card--sm app-card--mark" data-vid="${esc(c.vid)}">${useHeadHtml(c, { sense: true, all: `この語義の用例 ${n(all)}` })}`
        + `<ol class="cmp-adist" aria-label="この語義の著者別の用例数">${rows.map((d) => `<li class="cmp-adist-r${d.id === author.id ? ' is-cur' : ''}"${solo && d.id === author.id ? ' aria-current="true"' : ''} data-author="${esc(d.id)}"><span class="cmp-adist-l">${esc(d.label)}</span><span class="cmp-adist-bar"><span style="width:${(d.count / max * 100).toFixed(1)}%"></span></span><span class="cmp-adist-n">${n(d.count)}</span></li>`).join('')}</ol>${zero.length ? `<p class="cmp-adist-zero"><span>${esc(zero.map((d) => d.label).join('・'))}</span><span class="cmp-adist-n">0</span></p>` : ''}</li>`);
    }
    return { items, note, all: whole };
  }
  /* 語別の共起分布（#549）：語義の割り当て済みの語について、
     同じ文（編集句読点 . · ; で区切った近似）に一緒に出る内容語（名詞・動詞・形容詞）の上位8件を横棒＋件数で出す。
     数は cooccurrence.json をそのまま出すだけ（並び替えの指標・解釈・評価の文は足さない）。
     相手のラベルは igsd/index.json の語義ラベル（表示言語に追随）を全部並べる（どれか1つの語義に決めない）。 */
  const COOC_TOP = 8;
  const COOC_CLASSES = new Set(['noun', 'verb', 'adj']);
  let _indexMap = null;
  async function coocFace(t) {
    const toks = [t];
    const [senseMap, alias, data, index] = await Promise.all([dictData.senseMap(), dictData.alias(), dictData.cooc(), dictData.index()]);
    await ensureLemmas(CD.lemmaStrongsFor(toks, senseMap, alias));
    if (!data) return FACE_FAIL();
    if (!_indexMap && index) _indexMap = CD.indexByStrong(index);
    const lang = (window.I18N && window.I18N.lang) || 'ja';
    const cards = CD.buildCards(toks, { senseMap, alias, lemmaOf: (s) => _lemmaDone.get(s) || null })
      .filter((c) => c.kind === 'sense')
      .map((c) => {
        const t = S.byVid.get(c.vid);
        const content = !!t && COOC_CLASSES.has(t.class);
        return Object.assign(c, { content, cooc: content ? CD.coocFor(data, c.strong, { limit: COOC_TOP, indexMap: _indexMap, alias, lang }) : null });
      });
    const n = numJa;
    const note = `同じ文に出る語・多い順に${COOC_TOP}語まで`;
    const items = [];
    for (const c of cards) {
      if (S.solo && !(c.cooc && c.cooc.pairs.length)) continue;   /* #928：無いものは説明せずに省く */
      const head = useHeadHtml(c, { all: c.cooc ? `この語の用例 ${n(c.cooc.total)}` : '' });
      let b;
      if (!c.content) b = '<p class="cmp-cooc-none">名詞・動詞・形容詞だけを数えています。</p>';
      else if (!c.cooc || !c.cooc.pairs.length) b = '<p class="cmp-cooc-none">同じ文に3回以上一緒に出る語はありません。</p>';
      else {
        const max = Math.max(1, ...c.cooc.pairs.map((p) => p.count));
        b = `<ol class="cmp-adist cmp-cdist" aria-label="同じ文に一緒に出る語と文の数">${c.cooc.pairs.map((p) => {
          const lab = p.labels.join('／');
          /* #929（中身だけのページ）：語・意味・件数を1行に並べ、意味は折り返して全部出す。棒はその下に細く */
          if (S.solo) return `<li class="cmp-adist-r" data-strong="${esc(p.strong)}"><span class="cmp-gk-l" lang="grc">${esc(p.lemma)}</span><span class="cmp-cdist-s">${esc(lab)}</span><span class="cmp-adist-n">${n(p.count)}</span><span class="cmp-adist-bar"><span style="width:${(p.count / max * 100).toFixed(1)}%"></span></span></li>`;
          return `<li class="cmp-adist-r" data-strong="${esc(p.strong)}"><span class="cmp-adist-l cmp-cdist-l"${lab ? ` title="${esc(lab)}"` : ''}><span class="cmp-gk-l">${esc(p.lemma)}</span>${lab ? `<span class="cmp-cdist-s">${esc(lab)}</span>` : ''}</span><span class="cmp-adist-bar"><span style="width:${(p.count / max * 100).toFixed(1)}%"></span></span><span class="cmp-adist-n">${n(p.count)}</span></li>`;
        }).join('')}</ol>`;
      }
      items.push(`<li class="cmp-acard cmp-ccard app-card app-card--sm app-card--mark" data-vid="${esc(c.vid)}" data-strong="${esc(c.strong)}">${head}${b}</li>`);
    }
    const c0 = cards.find((c) => c.cooc);
    return { items, note, all: c0 ? { label: 'この語の用例', n: n(c0.cooc.total) } : null };
  }
  /* 構文パターンの分布（#551）：語義の割り当て済みの語について。
     2層に分けて出す（本人決定）：
       確定層（見出しなし・通常の表示）＝ bible_data の値を数えたもの（syntax-patterns.json の comp・tense・voice・mood・case・prep・role）
         動詞：補語パターン上位＋主語の明示率、文に出る前置詞句（#551 追記。補語とは別ブロック・注記つき）、時制・態・法、役割（カバー率を併記）
         名詞・形容詞：格、前置詞支配、役割
       候補層（小見出し「構文候補」と注記を必ず付け、横棒を輪郭だけにして確定と見分けられるようにする）＝
         StudyPanel と同じ表示基準で SyntaxAnalyzer の候補を数えたもの（1用例が複数の候補に数えられる）
     数と割合はデータのまま出すだけ（評価・解釈の文は足さない）。 */
  const SYN_CAND_NOTE = 'ルール判定による候補の数です。確定した用法ではありません。';
  const SYN_NOMINAL = new Set(['noun', 'adj']);
  const SYN_PPSENT_NOTE = '同じ文に出る前置詞句です。その語の補語とは限りません。';
  async function syntaxFace(t) {
    const toks = [t];
    const [senseMap, alias, data] = await Promise.all([dictData.senseMap(), dictData.alias(), dictData.syntax()]);
    await ensureLemmas(CD.lemmaStrongsFor(toks, senseMap, alias));
    if (!data) return FACE_FAIL();
    const lang = (window.I18N && window.I18N.lang) || 'ja';
    const cards = CD.buildCards(toks, { senseMap, alias, lemmaOf: (s) => _lemmaDone.get(s) || null })
      .filter((c) => c.kind === 'sense')
      .map((c) => Object.assign(c, { tok: S.byVid.get(c.vid) || null, syn: CD.syntaxFor(data, c.strong) }));
    const n = numJa;
    /* 横棒の行。rows＝[{ label, count, key? }]、d＝割合の母数（0 なら割合を出さない） */
    const distHtml = (rows, d, { cand = false, gk = false, aria = '' } = {}) => {
      if (!rows.length) return '';
      const max = Math.max(1, ...rows.map((r) => r.count));
      return `<ol class="cmp-adist cmp-sdist${cand ? ' is-cand' : ''}"${aria ? ` aria-label="${esc(aria)}"` : ''}>${rows.map((r) => `<li class="cmp-adist-r"${r.key ? ` data-key="${esc(r.key)}"` : ''}><span class="cmp-adist-l cmp-sdist-l"${gk ? ' lang="el"' : ''} title="${esc(r.label)}">${esc(r.label)}</span><span class="cmp-adist-bar"><span style="width:${(r.count / max * 100).toFixed(1)}%"></span></span><span class="cmp-adist-n">${n(r.count)}${d ? `<span class="cmp-sdist-p">（${CD.pct(r.count, d)}）</span>` : ''}</span></li>`).join('')}</ol>`;
    };
    const sec = (title, note, inner, cls) => inner ? `<div class="cmp-syn-sec${cls ? ' ' + cls : ''}"><div class="cmp-syn-t">${esc(title)}${note ? `<span class="cmp-syn-tn">${esc(note)}</span>` : ''}</div>${inner}</div>` : '';
    const sumOf = (o) => Object.values(o || {}).reduce((a, x) => a + Number(x), 0);
    const items = [], solo = !!S.solo;
    for (const c of cards) {
      const syn = c.syn;
      const nOf = (label, k) => (solo && n(k) === n(syn.total) ? '' : label + n(k));   /* #928：分母が語の用例と同じなら繰り返さない */
      const cls = c.tok ? c.tok.class : '';
      const head = useHeadHtml(c, { all: syn ? `この語の用例 ${n(syn.total)}` : '' });
      let fixed = '';
      if (!syn) fixed = solo ? '' : '<p class="cmp-cooc-none">この語の集計はありません。</p>';
      else if (cls === 'verb') {
        if (syn.comp) {
          const rows = syn.comp.top.map(([sig, k]) => ({ key: sig, label: CD.synSigLabelJa(sig), count: Number(k) }));
          fixed += sec('補語パターン', `主語を除く項の形・項の順（上位${rows.length}）${nOf('／数えた用例 ', syn.comp.n)}`,
            distHtml(rows, syn.comp.n, { gk: true, aria: '補語パターンと件数' })
            + `<p class="cmp-syn-subj" data-subj="${syn.comp.subj}" data-n="${syn.comp.n}">主語が明示された用例 ${n(syn.comp.subj)}／${n(syn.comp.n)}（${CD.pct(syn.comp.subj, syn.comp.n)}）</p>`, 'cmp-syn-comp');
        }
        /* 文に出る前置詞句（#551 追記）：補語パターンとは別のブロック。その語の補語とは限らないので注記を必ず添える */
        if (syn.ppSentN && !(solo && !(syn.ppSent || []).length)) {
          const rows = (syn.ppSent || []).map(([p, cs, k]) => ({ key: `${p}|${cs}`, label: CD.synPrepLabelJa(`${p}|${cs}`), count: Number(k) }));
          fixed += sec('文に出る前置詞句', `この動詞を含む文 ${n(syn.ppSentN)}・上位${rows.length}（3件以上）`,
            `<p class="cmp-syn-ppnote">${esc(SYN_PPSENT_NOTE)}</p>`
            + (rows.length ? distHtml(rows, 0, { gk: true, aria: '同じ文に出る前置詞句と文の数' }) : '<p class="cmp-cooc-none">3件以上出る前置詞句はありません。</p>'), 'cmp-syn-ppsent');
        }
        for (const [k, title] of [['tense', '時制'], ['voice', '態'], ['mood', '法']]) {
          if (syn[k]) fixed += sec(title, '', distHtml(CD.synDist(syn[k], CD.MORPH_JA[k]), sumOf(syn[k]), { aria: title + 'の件数' }), 'cmp-syn-' + k);
        }
      } else if (SYN_NOMINAL.has(cls)) {
        if (syn.case) fixed += sec('格', '', distHtml(CD.synDist(syn.case, CD.MORPH_JA.case), sumOf(syn.case), { aria: '格の件数' }), 'cmp-syn-case');
        if (syn.prep) {
          const rows = syn.prep.top.map(([key, k]) => ({ key, label: CD.synPrepLabelJa(key), count: Number(k) }));
          if (rows.length || !solo) fixed += sec('前置詞支配', `前置詞＋格（上位${rows.length}）${nOf('／名詞・形容詞の用例 ', syn.prep.n)}`,
            rows.length ? distHtml(rows, syn.prep.n, { gk: true, aria: '前置詞と格ごとの件数' }) : '<p class="cmp-cooc-none">前置詞に支配される用例はありません。</p>', 'cmp-syn-prep');
        }
      } else if (!solo) {
        fixed += '<p class="cmp-cooc-none">補語・形態・格の集計は動詞・名詞・形容詞だけを数えています。</p>';
      }
      if (syn && syn.role) {
        const rows = CD.synDist(syn.role.d, CD.SYN_ROLE_JA);
        fixed += sec('役割', solo ? nOf('役割の分かる用例 ', syn.role.n) : `役割の分かる用例 ${n(syn.role.n)}／${n(syn.total)}（${CD.pct(syn.role.n, syn.total)}）`, distHtml(rows, syn.role.n, { aria: '役割の件数' }), 'cmp-syn-role');
      }
      let cand = '';
      if (syn) {
        const rows = syn.cand ? syn.cand.top.map(([id, k]) => ({ key: id, label: CD.synCandLabel(data, id, lang), count: Number(k) })) : [];
        /* #928：確定した値は棒、ルール判定の候補は件数だけの一覧 */
        if (solo) cand = rows.length ? `<section class="cmp-syn-cand" aria-label="構文候補"><div class="cmp-syn-ch">構文候補<span class="cmp-syn-tag">候補</span></div><p class="cmp-syn-note">${esc(SYN_CAND_NOTE)}</p><ul class="cmp-cand-l" aria-label="構文候補と候補件数">${rows.map((r) => `<li data-key="${esc(r.key)}"><span>${esc(r.label)}</span><span class="cmp-adist-n">${n(r.count)}</span></li>`).join('')}</ul></section>` : '';
        else cand = `<section class="cmp-syn-cand" aria-label="構文候補"><div class="cmp-syn-ch">構文候補<span class="cmp-syn-tag">候補</span><span class="cmp-syn-tn">判定した用例 ${n(syn.total)}</span></div><p class="cmp-syn-note">${esc(SYN_CAND_NOTE)}</p>`
          + (rows.length ? distHtml(rows, 0, { cand: true, aria: '構文候補と候補件数' }) : '<p class="cmp-cooc-none">2件以上の候補はありません。</p>') + '</section>';
      }
      if (!solo || fixed || cand) items.push(`<li class="cmp-acard cmp-scard app-card app-card--sm app-card--mark" data-vid="${esc(c.vid)}" data-strong="${esc(c.strong)}">${head}<div class="cmp-syn-fixed">${fixed}</div>${cand}</li>`);
    }
    const s0 = cards.find((c) => c.syn);
    return { items, all: s0 ? { label: 'この語の用例', n: n(s0.syn.total) } : null };
  }
  /* 意味領域の分布（#557）：語義の割り当て済みの語について。
     主表示＝その語義の領域パス（上位領域 › 小領域の日本語訳）＋Louw-Nida 番号（参照用・小さく）。
     「同じ領域の語義」＝同じ領域コードの他の語義（見出し語＋語義番号＋NTSJA の日本語ラベル、Strong 番号・語義番号の順、上位30件＋総件数）。
     同じ語の他の語義（領域の割り当てがあるもの）は語義番号＋領域の日本語訳で小さく。領域が無い語義は「意味領域の割り当てなし」の1行だけ。
     レーンの末尾に出典・ライセンスを常に出す（本人決定。文言を落とさない）。どの語義かを選び直したり、領域から意味を推したりしない。 */
  const DOM_SAME_MAX = 30;
  const DOM_CREDIT = '意味の分類は UBS Dictionary of the Greek New Testament（© United Bible Societies）に基づきます。この分類データは CC BY-SA 4.0 で提供します。NTSDB の語義への対応付けは本サイトによるものです。';
  const domCreditHtml = () => `<p class="cmp-dom-credit">${esc(DOM_CREDIT)} <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.ja" target="_blank" rel="noopener license">CC BY-SA 4.0</a></p>`;
  async function domainsFace(t) {
    const toks = [t];
    const [senseMap, alias, data, index] = await Promise.all([dictData.senseMap(), dictData.alias(), dictData.domains(), dictData.index()]);
    await ensureLemmas(CD.lemmaStrongsFor(toks, senseMap, alias));
    if (!data) return FACE_FAIL();
    if (!_indexMap && index) _indexMap = CD.indexByStrong(index);
    const cards = CD.expandCandidates(CD.buildCards(toks, { senseMap, alias, lemmaOf: (s) => _lemmaDone.get(s) || null })
      .filter((c) => c.kind === 'sense'))
      .map((c) => { const sid = `${c.sense.strong}:${c.sense.id}`; return Object.assign(c, { sid, dom: CD.domainFor(data, sid) }); });
    const n = numJa;
    const items = [];
    for (const c of cards) {
      const head = useHeadHtml(c, { sense: true });
      let b;
      if (!c.dom) b = S.solo ? '' : '<p class="cmp-dom-none">この語義の分類はありません。</p>';
      else {
        const d = c.dom;
        /* .cmp-dom-path の中は 上位の分類 › 今の語義が属する分類。#929：中身だけのページでは後ろだけを大きくする（CSS の .is-solo） */
        b = `<div class="cmp-dom-path" data-code="${esc(d.code)}"><span class="cmp-dom-top">${esc(d.top.ja)}</span>${d.sub ? `<span class="cmp-dom-sep" aria-hidden="true">›</span><span class="cmp-dom-sub">${esc(d.sub.ja)}</span>` : ''}</div>`;
        const same = CD.sameDomainSenses(data, c.sid, DOM_SAME_MAX);
        const shown = same.ids.length < same.total ? `・上位${same.ids.length}件` : '';
        if (same.ids.length || !S.solo) b += `<div class="cmp-syn-sec cmp-dom-same"><div class="cmp-syn-t">同じ分類の語義<span class="cmp-syn-tn" data-total="${same.total}">全${n(same.total)}件${shown}</span></div>`;
        if (same.ids.length) {
          b += `<ol class="cmp-dom-list">${same.ids.map((id) => {
            const e = CD.senseEntryOf(_indexMap, id);
            return `<li data-sid="${esc(id)}"><span class="cmp-gk-l" lang="el">${esc(e.lemma)}</span>${S.solo ? `<span class="cmp-dom-lab">${esc(e.label)}</span><span class="cmp-dom-num">語義 ${esc(e.num)}</span>` : `<span class="cmp-dom-num">語義 ${esc(e.num)}</span><span class="cmp-dom-lab">${esc(e.label)}</span>`}</li>`;
          }).join('')}</ol>`;
        } else if (!S.solo) b += '<p class="cmp-cooc-none">同じ分類の語義はほかにありません。</p>';
        if (same.ids.length || !S.solo) b += '</div>';
      }
      const others = CD.otherSensesOfWord(data, c.sid).filter((o) => o.dom);
      if (others.length) {
        b += `<div class="cmp-dom-others"><span class="cmp-dom-ot">この語の他の語義</span>${others.map((o) => `<span class="cmp-dom-o" data-sid="${esc(o.id)}">語義 ${esc(o.num)}：${esc(o.dom.sub ? o.dom.sub.ja : o.dom.top.ja)}</span>`).join('')}</div>`;
      }
      if (b || !S.solo) items.push(`<li class="cmp-acard cmp-dcard app-card app-card--sm app-card--mark" data-vid="${esc(c.vid)}" data-sid="${esc(c.sid)}">${head}${b}</li>`);
    }
    return { items, credit: domCreditHtml() };
  }
  /* 自分の訳文（#550、#561 で訳名つきの複数保持＋比較セット＋並列表示）：利用者が自分の持っている訳文を、自分の準備のために貼る面。
     本文はこの端末の localStorage（TEXTS_KEY）にだけ置く。取得・送信・共有はしない。貼られた本文は生成・改変しない（節に分けて並べるだけ）。
     形：{ "書.章": { entries: [{ label: 訳名, verses: { 節: 本文 } }], set: [比較セットの訳名（順序つき）] } }
     旧形式 compare_mytext_v1（{ "書.章": { 節: 本文 } }）は、v2 がまだ無いときに一度だけ「自分の訳文」という訳名で写す（旧キーは消さない）。
     連動は節の粒度まで（.cmp-tr／.cmp-vh の節単位の仕組みに乗せる）。原語との対応データが無いので語の粒度の連動は付けない。
     #565：拡張機能 v2 の保存分（訳）と観察メモ（#568）を、同じ端末の拡張から受け取れる（「拡張から受け取る」を押したときだけ。下の「拡張機能との橋渡し」）。 */
  const TEXTS_KEY = 'compare_texts_v2';
  const MINE_KEY_V1 = 'compare_mytext_v1';
  const MINE_DEFAULT_LABEL = '自分の訳文';   /* 旧形式（compare_mytext_v1）を写すときの訳名 */
  const MINE_NEW_LABEL = '手元の訳';   /* #867：新しく持ち込むときの訳名の初期値 */
  const MINE_SET_VIEW = '\u0001set';
  const mineChKey = () => `${S.ref.book}.${S.ref.ch}`;
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  function mineVersesOnly(o) {
    const r = {};
    if (isObj(o)) for (const [k, t] of Object.entries(o)) if (typeof t === 'string' && t !== '') r[k] = t;
    return r;
  }
  function textsFromV1(v1) {
    const d = {};
    for (const [k, vs] of Object.entries(v1)) {
      const verses = mineVersesOnly(vs);
      if (Object.keys(verses).length) d[k] = { entries: [{ label: MINE_DEFAULT_LABEL, verses }], set: [MINE_DEFAULT_LABEL] };
    }
    return d;
  }
  function textsSave(all) {
    try { localStorage.setItem(TEXTS_KEY, JSON.stringify(all)); return true; } catch (_) { return false; }
  }
  function textsLoad() {
    let raw = null;
    try { raw = localStorage.getItem(TEXTS_KEY); } catch (_) { return {}; }
    if (raw != null) {
      try { const d = JSON.parse(raw); return isObj(d) ? d : {}; } catch (_) { return {}; }
    }
    let v1 = null;
    try { v1 = JSON.parse(localStorage.getItem(MINE_KEY_V1) || 'null'); } catch (_) { v1 = null; }
    if (!isObj(v1)) return {};
    const d = textsFromV1(v1);
    textsSave(d);
    return d;
  }
  /* 章の分を正規化して返す（壊れた値は捨てる。訳名の重複は先のものを採る） */
  /* 合節（#575）：entry.spans＝{ 始めの節: 終わりの節 }。始めの節の本文が終わりの節までを占める（例 { "2": 3 }＝2–3節で1つの本文）。
     始めの節に本文が無いもの・覆う節に自前の本文があるもの（拡張機能の取り込みで上書きされた等）は捨てる */
  function mineSpansOnly(o, verses) {
    const r = {};
    if (!isObj(o)) return r;
    for (const [k, t] of Object.entries(o)) {
      const s = Number(k), e = Number(t);
      if (!Number.isInteger(s) || !Number.isInteger(e) || e <= s || typeof verses[String(s)] !== 'string') continue;
      let clash = false;
      for (let v = s + 1; v <= e; v++) if (typeof verses[String(v)] === 'string') { clash = true; break; }
      if (!clash) r[String(s)] = e;
    }
    return r;
  }
  function mineChapterOf(all, key = mineChKey()) {
    const c = all[key];
    const entries = [];
    const seen = new Set();
    if (isObj(c) && Array.isArray(c.entries)) {
      for (const e of c.entries) {
        if (!isObj(e) || typeof e.label !== 'string' || !e.label || seen.has(e.label)) continue;
        seen.add(e.label);
        const verses = mineVersesOnly(e.verses);
        const spans = mineSpansOnly(e.spans, verses);
        entries.push(Object.keys(spans).length ? { label: e.label, verses, spans } : { label: e.label, verses });
      }
    }
    const set = [];
    if (isObj(c) && Array.isArray(c.set)) for (const l of c.set) if (typeof l === 'string' && l && !set.includes(l)) set.push(l);
    return { entries, set };
  }
  /* #966：中身が入った・変わった訳を覚える（閉じたときに本文タブへ）。旧約の比較は「外した訳」以外を出すので、新しい訳は外す側に入れて増やさない */
  function btImported(prev, entries) {
    const was = (l) => JSON.stringify((mineEntry(prev, l) || {}).verses || {});
    const got = entries.filter((e) => JSON.stringify(e.verses) !== was(e.label)).map((e) => e.label);
    if (!got.length) return;
    MP.bt.got = got[got.length - 1];
    const to = colKind(MP.bt.from) === 'read' ? MP.bt.from : readCol();
    if (colsNow().includes(to)) btSave(to, btAll(to, ...got.map((l) => 'mine:' + l)));   /* 閉じ方（「その箇所を開く」など）に関わらず残る */
    if (!S.ot) return;
    const o = otLanesLoad(), fresh = got.filter((l) => !mineEntry(prev, l));
    otLanesSave({ heb: o.heb, off: o.off.concat(fresh.filter((l) => !o.off.includes(l))) });
  }
  function mineChapter(key) { return mineChapterOf(textsLoad(), key); }
  function mineStore(ch, key = mineChKey()) {
    const all = textsLoad();
    const prev = mineChapterOf(all, key);
    const before = new Set([...prev.set, ...prev.entries.map((e) => e.label)]);
    const entries = ch.entries.filter((e) => Object.keys(e.verses).length).map((e) => {
      const spans = mineSpansOnly(e.spans, e.verses);
      return Object.keys(spans).length ? { label: e.label, verses: e.verses, spans } : { label: e.label, verses: e.verses };
    });
    if (entries.length || ch.set.length) all[key] = { entries, set: ch.set }; else delete all[key];
    if (!textsSave(all)) return false;
    /* #740：自分の訳文を直した時刻（最近の備えの順）。本文は上げず、章と時刻だけをアカウントへ */
    if (window.PrepPlaces) {
      window.PrepPlaces.markTranslation(key, all[key] && all[key].entries.length ? Date.now() : 0);
      const [b, c] = key.split('.');
      savePlace(S.ref && key === mineChKey() ? placePathNow() : CD.placePath({ book: b, ch: Number(c) }, true), key, false);
    }
    /* #603：この章に新しく現れた訳名は本文の材料にも加える（今開いている章のときだけ） */
    if (MP.bt) btImported(prev, entries);   /* #966 */
    else if (S.ref && key === mineChKey()) mineMatsAdd([...ch.set, ...entries.map((e) => e.label)].filter((l, i, a) => !before.has(l) && a.indexOf(l) === i));
    /* #867：シートから取り込んだ（中身が入った・変わった）訳 */
    if (MP.fromMats && S.ref && key === mineChKey()) {
      const was = (l) => JSON.stringify((mineEntry(prev, l) || {}).verses || {});
      matsShowImported(entries.filter((e) => JSON.stringify(e.verses) !== was(e.label)).map((e) => e.label));
    }
    if (S.ref && key === mineChKey()) mineLaneRefresh();   /* #708：研究画面の表示をその場で更新する */
    return true;
  }
  const mineEntry = (ch, label) => ch.entries.find((e) => e.label === label) || null;
  /* 合節で覆われる節 → 始めの節 */
  function mineCovered(e) {
    const m = new Map();
    if (e && e.spans) for (const [k, t] of Object.entries(e.spans)) for (let v = Number(k) + 1; v <= t; v++) m.set(v, Number(k));
    return m;
  }
  const mineOwn = (e) => (e ? S.verses.filter((v) => typeof e.verses[String(v)] === 'string') : []);
  /* 本文のある節（合節で覆われる節も数える） */
  const mineHave = (e) => { if (!e) return []; const cov = mineCovered(e); return S.verses.filter((v) => typeof e.verses[String(v)] === 'string' || cov.has(v)); };
  /* #689・#935：「自分の訳として書き出す」の印。訳名ごと（章をまたいで同じ訳名に効く）に、この端末の localStorage にだけ置く。
     形：["訳名", …]。最初は印なし（印のある訳は、この箇所の書き出しの翻訳にはじめから選ばれる。印の無い訳は、本人がそこで選んだときだけ入る）。自分の訳か他の訳かを本文や訳名から推し量らない（本人の印だけで決める） */
  const OWN_KEY = 'compare_own_labels_v1';
  function ownLabels() {
    try { const d = JSON.parse(localStorage.getItem(OWN_KEY) || '[]'); return new Set(Array.isArray(d) ? d.filter((x) => typeof x === 'string' && x) : []); } catch (_) { return new Set(); }
  }
  function ownSet(label, on) {
    const s = ownLabels();
    if (on) s.add(label); else s.delete(label);
    try { localStorage.setItem(OWN_KEY, JSON.stringify([...s])); return true; } catch (_) { return false; }
  }
  /* その訳の from〜to の節（と、そこから始まる合節）を消す */
  function mineClear(e, from, to) {
    for (const k of Object.keys(e.verses)) if (Number(k) >= from && Number(k) <= to) delete e.verses[k];
    if (e.spans) for (const k of Object.keys(e.spans)) if (Number(k) >= from && Number(k) <= to) delete e.spans[k];
  }
  /* 1節分の表示：自前の本文（合節なら「2–3節」の札つき）／合節に含まれる節／未入力 */
  function mineCellHtml(e, v) {
    const t = e ? e.verses[String(v)] : null;
    if (typeof t === 'string') {
      const end = e.spans && e.spans[String(v)];
      return (end ? `<span class="cmp-mine-span">${v}–${end}節</span>` : '') + esc(t);
    }
    const s = mineCovered(e).get(v);
    return s ? `<span class="cmp-missing cmp-mine-inspan">（${s}節の本文に含む）</span>` : mineMissing;
  }
  /* 拡張機能の取り込みラベル「書 章:節–節（訳名／サイト名）」の形の1行目から訳名を読む（訳名不明は読まない） */
  function mineDetectLabel(text) {
    const lines = String(text || '').split(/\r?\n/);
    const i = lines.findIndex((l) => l.trim() !== '');
    if (i < 0) return null;
    const m = lines[i].trim().match(/^\S.*\s\d+:\d+(?:[–-]\d+)?（(.*)／([^／]*)）$/);
    if (!m) return null;
    const name = m[1].trim();
    return { name: name && name !== '訳名不明' ? name : '', rest: lines.slice(i + 1).join('\n') };
  }
  /* 表示の選択（章ごと・この画面を開いている間だけ）。null＝既定（比較セットが2訳以上なら並列、でなければ1訳） */
  let mineViewSel = null;
  function mineView(ch, c = 'read') {
    const known = mineKnownLabels(ch);
    const own = c === 'read' ? '' : otReadNow(c);   /* #955：2つ目からの列は、その列で選んだ訳 */
    const sel = own ? (own.startsWith('mine:') ? own.slice(5) : MINE_SET_VIEW) : mineViewSel && mineViewSel.key === mineChKey() ? mineViewSel.view : null;
    if (sel === MINE_SET_VIEW && ch.set.length >= 2) return sel;
    if (sel && sel !== MINE_SET_VIEW && known.includes(sel)) return sel;
    if (ch.set.length >= 2) return MINE_SET_VIEW;
    const withText = known.filter((l) => mineHave(mineEntry(ch, l)).length);
    return withText[0] || known[0] || null;
  }
  /* 比較セットの順に、続いてセット外で範囲に本文のある訳 */
  function mineKnownLabels(ch) {
    const r = ch.set.slice();
    for (const e of ch.entries) if (!r.includes(e.label) && mineHave(e).length) r.push(e.label);
    return r;
  }
  /* #987：保存先の一文（凍結文）は入力欄のすぐ下に1行で置き、残りの注意はこれまでの場所に置く（同じ趣旨を2回書かない） */
  const MINE_WHERE = 'この端末の中だけに保存されます。アカウントには保存されません。';
  const MINE_NOTE = '訳名ごとに分けて保存します。ブラウザのデータを消すと、貼った本文も消えます。';
  /* 「拡張から受け取る」（#565）：拡張機能が「ある」と合図したときだけ出す */
  const mineExtBtn = () => `<button type="button" data-mine="ext" class="cmp-mine-extb app-btn app-btn--sm"${extReady ? '' : ' hidden'} title="同じ端末の拡張機能に保存してある、この章の訳とメモを受け取ります">拡張から受け取る</button>`;
  /* 受け取った観察メモ（#565 仕様5）：その節のブロックの中、訳の行の下に出す（文章は受け取ったまま。手を加えない） */
  const MEMO_MODE_JA = { gloss: '対応表示', greek: 'ギリシャ語のみ' };
  function mineMemoRows(v) {
    return mineMemosNow().filter((m) => m.v === v).map((m) => {
      const ctx = [MEMO_MODE_JA[m.mode] || m.mode, m.pair && m.pair !== '-' ? m.pair : ''].filter(Boolean).join('・');
      return `<div class="cmp-tr cmp-mine-memo" data-v="${v}" data-code="MEMO"${ctx ? ` title="拡張機能のメモ（${esc(ctx)}）"` : ''}><span class="cmp-tr-tag app-scripture-label">メモ${m.mode === 'greek' ? '（ギリシャ語のみ）' : ''}</span>${esc(m.text)}</div>`;
    }).join('');
  }
  function mineAtText(at) {
    const t = new Date(at);
    if (Number.isNaN(t.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`;
  }
  function mineMemoNote() {
    const d = mineMemoStore()[mineChKey()];
    if (!d || !mineMemosNow().length) return '';
    return `<p class="cmp-mine-note cmp-mine-memonote">メモは、拡張機能から受け取った時点（${esc(mineAtText(d.at))}）の写しです。メモの書き直しは拡張機能のパネルで行い、もう一度受け取ってください。</p>`;
  }
  /* 本文が無いときの、受け取ったメモの一覧（入力欄の下） */
  function mineMemoList() {
    const ms = mineMemosNow();
    if (!ms.length) return '';
    let h = `<div class="cmp-mine-memos">${mineMemoNote()}`;
    for (const v of S.verses) {
      const rows = mineMemoRows(v);
      if (rows) h += `<section class="cmp-verse" data-v="${v}"><button type="button" class="cmp-vh" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button><div class="cmp-verse-b">${rows}</div></section>`;
    }
    return h + '</div>';
  }
  const mineMissing = '<span class="cmp-missing">（未入力）</span>';
  function mineRefText() {
    const bk = bookList().find((b) => b.key === S.ref.book);
    return `${esc(bk ? bk.name : S.ref.book)} ${S.ref.ch}:${S.ref.from === S.ref.to ? S.ref.from : `${S.ref.from}–${S.ref.to}`}`;
  }
  /* 比較セットの一覧（各訳の取り込み状況）と、セット外の訳・セットへの追加 */
  function mineSetHtml(ch) {
    const btn = (act, label, text, aria) => `<button type="button" class="app-btn app-btn--sm" data-mine="${act}" data-label="${esc(label)}"${aria ? ` aria-label="${esc(aria)}" title="${esc(aria)}"` : ''}>${text}</button>`;
    /* #689：訳名ごとの印（この端末だけ） */
    const own = ownLabels();
    const ownBox = (label) => `<label class="cmp-mine-own" title="${esc(`「${label}」を自分の訳として書き出す`)}"><input type="checkbox" class="cmp-mine-ownck" data-label="${esc(label)}"${own.has(label) ? ' checked' : ''} aria-label="${esc(`「${label}」を自分の訳として書き出す`)}">自分の訳として書き出す</label>`;
    let h = '<div class="cmp-mine-ctl"><span class="cmp-mine-sl">比較セット</span>';
    if (ch.set.length) {
      h += '<ol class="cmp-mine-set">';
      ch.set.forEach((l, i) => {
        const n = mineHave(mineEntry(ch, l)).length;
        h += `<li data-label="${esc(l)}"><span class="cmp-mine-lab">${esc(l)}</span><span class="cmp-mine-st${n ? '' : ' is-none'}">${n ? `取り込み済み（${n}節）` : 'まだ'}</span><span class="cmp-mine-act">`
          + btn('edit', l, n ? '貼り直す' : '貼る')
          + (n ? btn('delete', l, '訳文を削除', `「${l}」のこの箇所の訳文をこの端末から削除する`) : '')
          + (i > 0 ? btn('up', l, '↑', `「${l}」を前へ`) : '')
          + btn('unset', l, 'セットから外す', `「${l}」を比較セットから外す（訳文は残る）`) + '</span>' + ownBox(l) + '</li>';
      });
      h += '</ol>';
    } else h += '<span class="cmp-mine-st is-none">（まだありません）</span>';
    const outside = ch.entries.filter((e) => !ch.set.includes(e.label) && mineHave(e).length);
    if (outside.length) {
      h += '<ul class="cmp-mine-set cmp-mine-out">';
      for (const e of outside) {
        h += `<li data-label="${esc(e.label)}"><span class="cmp-mine-lab">${esc(e.label)}</span><span class="cmp-mine-st">セット外（${mineHave(e).length}節）</span><span class="cmp-mine-act">`
          + btn('addset', e.label, 'セットに加える') + btn('edit', e.label, '貼り直す') + btn('delete', e.label, '訳文を削除', `「${e.label}」のこの箇所の訳文をこの端末から削除する`) + '</span>' + ownBox(e.label) + '</li>';
      }
      h += '</ul>';
    }
    if (ch.set.length || outside.length) h += '<p class="cmp-mine-note">「セットから外す」は比較の並びから外すだけで、訳文は残ります。「訳文を削除」は、この箇所の訳文をこの端末から消します。</p>';
    if (ch.set.length || outside.length) h += '<p class="cmp-mine-note cmp-mine-ownnote">印を付けた訳が、「書き出す」の翻訳に、はじめから選ばれます（印の無い訳も、そこで選べます）。印はこの端末だけに保存します。</p>';
    h += '<span class="cmp-mine-add"><input type="text" class="cmp-mine-addin app-input app-input--sm" maxlength="60" placeholder="訳名" aria-label="比較セットに加える訳名">'
      + '<span class="cmp-mine-act"><button type="button" class="app-btn app-btn--sm" data-mine="plan">比較セットに加える</button></span></span></div>';
    return h;
  }
  /* 「自分の訳文」の表示（#708：研究画面の面は表示だけ）。入力系（貼り付け欄・訳名欄・貼り方の説明・拡張から受け取る・確認と修正・比較セットの管理・保存／やめる）は
     すべて入力のポップアップ（renderMinePop）の中にあり、ここに置くのは訳文の表示と、ポップアップを開くボタン「手元の訳を持ち込む」1つだけ */
  function renderMine(body) {
    body.classList.add('cmp-textlike');
    const ch = mineChapter();
    const refText = mineRefText();
    const anyText = ch.entries.some((e) => mineHave(e).length);
    if (!anyText) {
      body.innerHTML = `<div class="cmp-mine-entry cmp-mine-empty"><p class="cmp-mine-guide">${refText}の訳はまだありません。</p>${MINE_POP_BTN}</div>` + mineMemoList();
      return;
    }
    const view = mineView(ch, colAt(body));
    const known = mineKnownLabels(ch);
    const viewSel = known.length >= 2
      ? `<select class="cmp-mine-view app-input app-input--sm" aria-label="表示する訳">${ch.set.length >= 2 ? `<option value="${MINE_SET_VIEW}"${view === MINE_SET_VIEW ? ' selected' : ''}>比較セットを並べる（${ch.set.length}訳）</option>` : ''}`
        + known.map((l) => `<option value="${esc(l)}"${view === l ? ' selected' : ''}>${esc(l)}だけ</option>`).join('') + '</select>'
      : '';
    const open = `<span class="cmp-mine-act">${MINE_POP_BTN}</span>`;
    if (view !== MINE_SET_VIEW) {
      /* 1訳の表示（従来の形） */
      const e = mineEntry(ch, view);
      const have = mineHave(e);
      let h = `<div class="cmp-dict-h cmp-mine-h"><span class="cmp-dict-ref">${refText}</span><span class="cmp-mine-lab">${esc(view)}</span><span class="cmp-dict-n">${have.length}／${S.verses.length}節</span>${viewSel}${open}</div>`
        + mineMemoNote();
      for (const v of S.verses) {
        h += `<section class="cmp-verse" data-v="${v}"><button type="button" class="cmp-vh" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button><div class="cmp-verse-b">`
          + `<div class="cmp-tr cmp-mine-t app-scripture" data-v="${v}" data-code="MINE" data-label="${esc(view)}">${mineCellHtml(e, v)}</div>${mineMemoRows(v)}</div></section>`;
      }
      body.innerHTML = h;
      return;
    }
    /* 比較セットの並列表示：1節を1ブロックにし、その中に訳ごとの行を積む（列カラムにはしない。PC・モバイルとも同じ形で、スクロールは全体で1本）。
       各行に訳名の札を小さく付け、無い節は「（未入力）」の行を出す。節の選択・連動は .cmp-verse／.cmp-vh の節ブロック単位 */
    const labels = ch.set;
    const ents = labels.map((l) => mineEntry(ch, l));
    const cell = (i, v) => mineCellHtml(ents[i], v);
    let h = `<div class="cmp-dict-h cmp-mine-h"><span class="cmp-dict-ref">${refText}</span><span class="cmp-dict-n">${labels.length}訳を並べる</span>${viewSel}${open}</div>`
      + mineMemoNote();
    for (const v of S.verses) {
      h += `<section class="cmp-verse cmp-mine-par" data-v="${v}"><button type="button" class="cmp-vh" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button><div class="cmp-verse-b">`;
      labels.forEach((l, i) => { h += `<div class="cmp-tr cmp-mine-t app-scripture" data-v="${v}" data-code="MINE" data-label="${esc(l)}"><span class="cmp-tr-tag app-scripture-label">${esc(l)}</span>${cell(i, v)}</div>`; });
      h += mineMemoRows(v) + '</div></section>';
    }
    body.innerHTML = h;
  }
  /* 入力のポップアップの中身（#708）。確認画面（mineReview）の間はその画面、それ以外は比較セットの管理と貼り付け画面（#697 の形のまま）。
     label＝貼り付け画面の訳名（null＝比較セットのうち未取り込みの最初の訳、無ければ空。何も無い章は既定の訳名）。
     draft＝描き直す前に貼り付け欄・訳名欄にあった内容（比較セットの操作などで描き直しても、貼りかけの文を消さない） */
  function mineEditorHtml(label, msg, draft) {
    const ch = mineChapter();
    const refText = mineRefText();
    const anyText = ch.entries.some((x) => mineHave(x).length);
    const goBtn = mineGoto && mineGoto.msg === msg ? `<span class="cmp-mine-act"><button type="button" class="app-btn app-btn--sm" data-mine="goto" data-ref="${esc(mineGoto.ref)}">その箇所を開く</button></span>` : '';
    const msgHtml = `<p class="cmp-mine-msg" role="status">${msg ? esc(msg) : ''}${goBtn}</p>`;
    let lab = label;
    if (lab == null) lab = ch.set.find((l) => !mineHave(mineEntry(ch, l)).length) || (ch.entries.length || ch.set.length ? '' : MINE_NEW_LABEL);
    const e = mineEntry(ch, lab);
    const have = mineOwn(e);
    const pre = have.length ? have.map((v) => `${v} ${e.verses[String(v)]}`).join('\n') : '';
    let auto = label != null && have.length ? 'off' : 'on';
    /* 既定の値（defaultValue）は貼り直す前の文。いまの値が既定と違えば「未保存の内容がある」（minePopDirty） */
    const cur = draft ? draft.text : pre;
    const curLab = draft ? draft.label : lab;
    if (draft) auto = draft.auto;
    const sum = mineReadSummary(cur, curLab);
    /* #697：貼り方の説明（2段落）は1行の案内＋折りたたみ「貼り方」に入れる（文面は落とさない）。主ボタンは1つで、読み取り結果で名前が変わる。
       「やめる」は #697 のまま、取り込み済みの訳があるときだけ。#708：押すとポップアップを閉じる（未保存の内容があれば確かめる） */
    return (ch.set.length || ch.entries.length ? mineSetHtml(ch) : '')
      + `<div class="cmp-mine-ed"><p class="cmp-mine-guide">${refText} の訳文を貼ってください。アプリのコピーもそのまま貼れます。</p>`
      + '<details class="cmp-mine-how"><summary>貼り方</summary>'
      + `<p class="cmp-mine-guide">1節＝1行で、行の先頭に節番号（半角数字）を付けます（例「1 パウロは…」）。番号のない行は直前の節の続きになります。範囲外の節は取り込みません。訳名ごとに分けて保存し、同じ訳名で貼り直すと、この範囲の節が置き換わります。</p>`
      + `<p class="cmp-mine-guide">アプリのコピーもそのまま貼れます：新改訳アプリ（末尾に「書名　章節」の行）、ESV アプリ（先頭に「Matthew 1:1-3」、本文に [1] [2]）、bible.com の共有（末尾に URL）は、箇所を読み取って割り振りの確認画面を出します。印の無い文は、今開いている章の開始節から1行＝1節で割り振る確認画面になります（割れない段落は割りません）。</p></details>`
      + `<label class="cmp-mine-lrow"><span>訳名</span><input type="text" class="cmp-mine-label app-input app-input--sm" maxlength="60" value="${esc(lab)}" data-auto="${auto}" placeholder="例：新改訳2017" aria-label="訳名（ラベル）"></label>`
      + `<textarea class="cmp-mine-in app-input" rows="8" aria-label="手元の訳（${refText}）" spellcheck="false">${esc(pre)}</textarea>`
      + `<p class="cmp-mine-where">${MINE_WHERE}</p>`
      + `<p class="cmp-mine-sum" role="status"${sum ? '' : ' hidden'}>${sum ? esc(sum.text) : ''}</p>`
      + `<div class="cmp-mine-act cmp-mine-edbar"><button type="button" data-mine="import" class="is-primary app-btn app-btn--primary app-btn--sm">${sum && sum.review ? '確認して取り込む' : '取り込む'}</button>${anyText ? '<button type="button" class="app-btn app-btn--sm" data-mine="cancel">やめる</button>' : ''}${mineExtBtn()}</div>`
      + `<p class="cmp-mine-note">${MINE_NOTE}</p>${msgHtml}${minePendingHtml()}${mineMemoNote()}</div>`;
  }
  /* #697：貼った時点の読み取り結果の要約（1行）。review＝確認画面を挟む形か（主ボタンの名前を「確認して取り込む」にする）。
     判定は取り込み（mineImport）と同じ道筋：書き出しの見出し（mineDetectLabel）→ アプリのコピー・bible.com の共有（parseImported）→ 節番号つきの行。
     空なら null（何も出さない） */
  function mineSegSpan(segs) { return segs.reduce((a, x) => a + (x.gap | 0) + Math.max(1, x.n | 0), 0); }
  function mineReadSummary(text, typed) {
    if (!String(text || '').trim()) return null;
    const det = mineDetectLabel(text);
    const p = det ? null : CD.parseImported(text, bookList());
    if (!p || p.route === 'num') {
      const r = CD.parseMyText(det ? det.rest : text, S.verses);
      const n = Object.keys(r.byVerse).length;
      if (!n) return { review: false, text: '範囲内の節番号の付いた行が見つかりません。' };
      const parts = [`${[(typed || '').trim() || (det && det.name) || '', '節番号つきの行'].filter(Boolean).join('・')}として${n}節を読み取りました。`];
      if (r.outOfRange.length) parts.push(`範囲外の節（${r.outOfRange.join('・')}）は取り込みません。`);
      if (r.orphan) parts.push(`最初の節番号より前の${r.orphan}行は取り込みません。`);
      return { review: false, text: parts.join('') };
    }
    if (!p.segs.length) return { review: true, text: '貼った文に本文が見つかりません。' };
    const drop = p.dropped.length ? `取り込まない行${p.dropped.length}行。` : '';
    const label = (typed || '').trim() || p.label;
    if (!p.ref) return { review: true, text: `印の無い文として${p.segs.length}行を読み取りました。確認画面で節に割り振ります。${drop}` };
    const where = `${mineBookName(p.ref.book)}${p.ref.ch}:${p.ref.from === p.ref.to ? p.ref.from : `${p.ref.from}–${p.ref.to}`}`;
    const head = [label, where].filter(Boolean).join('・');
    if (p.route === 'C') return { review: true, text: `${head}を読み取りました（bible.com の共有。節の境目は確認画面で確かめます）。${drop}` };
    const span = p.ref.to - p.ref.from + 1;
    const occ = mineSegSpan(p.segs);
    return { review: true, text: occ === span && p.segs.length === span ? `${head}・${span}節として読み取りました。${drop}` : `${head}を読み取りました。範囲は${span}節、かたまりは${p.segs.length}個です。${drop}` };
  }
  /* 入力のたびに要約と主ボタンの名前を差し替える（入力中の本文・訳名には触れない） */
  function mineEdSummary(ed) {
    const ta = ed && ed.querySelector('.cmp-mine-in');
    const sp = ed && ed.querySelector('.cmp-mine-sum');
    if (!ta || !sp) return;
    const li = ed.querySelector('.cmp-mine-label');
    const sum = mineReadSummary(ta.value, li ? li.value : '');   /* 取り込みと同じく、訳名欄の今の値を先に使う */
    sp.hidden = !sum;
    sp.textContent = sum ? sum.text : '';
    const b = ed.querySelector('[data-mine="import"]');
    if (b) b.textContent = sum && sum.review ? '確認して取り込む' : '取り込む';
  }
  /* 入力欄の下の一文だけを差し替える（入力中の本文は消さない） */
  function mineEdMsg(body, msg) {
    const p = body.querySelector('.cmp-mine-ed .cmp-mine-msg');
    if (p) p.textContent = msg;
  }
  /* 取り込み（同じ訳名の貼り直しは上書き）：その訳の今の範囲の節だけを置き換える。範囲外の節・他の訳には触れない。新しい訳名は比較セットの末尾に加える。
     #575：貼られた形が節番号つきの行（#550 の形）なら従来どおりそのまま保存する（review＝true のときだけ確認画面へ）。
     アプリのコピー（経路A・B・C）と印の無い文は、割り振りの確認画面（mineReview）を挟む */
  function mineImport(body, { review = false } = {}) {
    const ta = body.querySelector('.cmp-mine-in');
    const li = body.querySelector('.cmp-mine-label');
    const text = ta ? ta.value : '';
    const det = mineDetectLabel(text);
    const typed = ((li && li.value) || '').trim();
    const p = det ? null : CD.parseImported(text, bookList());
    if (p && p.route !== 'num') {
      if (!p.segs.length) { mineEdMsg(body, '貼った文に本文がありませんでした。'); return; }
      if (p.route === 'C') {
        /* #587：文字数で割り振りの下書きを作ってから確認画面へ（作れなければ範囲のかたまりのまま） */
        mineEdMsg(body, '割り振りの下書きを作っています…');
        mineAutoC(p).then((auto) => mineReviewStart(p, typed || p.label, text, undefined, auto));
        return;
      }
      mineReviewStart(p, typed || p.label, text);
      return;
    }
    const label = typed || (det ? det.name : '');
    if (!label) { mineEdMsg(body, '訳名を入れてください（例：新改訳2017）。'); return; }
    const r = CD.parseMyText(det ? det.rest : text, S.verses);
    const n = Object.keys(r.byVerse).length;
    if (!n) { mineEdMsg(body, '範囲内の節番号の付いた行がありませんでした。'); return; }
    if (review) {
      /* 節番号つきの行を確認画面へ：番号の順にかたまりを並べ、番号の飛びは gap にする */
      const vs = Object.keys(r.byVerse).map(Number).sort((a, b) => a - b);
      const segs = vs.map((v, i) => ({ text: r.byVerse[v], n: 1, gap: i ? v - vs[i - 1] - 1 : 0 }));
      mineReviewStart({ route: 'num', ref: null, label, segs, dropped: [] }, label, text, vs[0]);
      return;
    }
    const ch = mineChapter();
    let e = mineEntry(ch, label);
    if (!e) { e = { label, verses: {} }; ch.entries.push(e); if (!ch.set.includes(label)) ch.set.push(label); }
    mineClear(e, S.ref.from, S.ref.to);
    for (const [v, t] of Object.entries(r.byVerse)) e.verses[String(v)] = t;
    if (!mineStore(ch)) { mineEdMsg(body, 'この端末に保存できませんでした。'); return; }
    const parts = [`「${label}」として${n}節を取り込みました。`];
    if (r.outOfRange.length) parts.push(`範囲外の節（${r.outOfRange.join('・')}）は取り込んでいません。`);
    if (r.orphan) parts.push(`最初の節番号より前の${r.orphan}行は取り込んでいません。`);
    importGuideDone();
    mineViewSel = null;
    MP.label = null;
    rerenderMine(parts.join(''), { fresh: true });
  }

  /* ───────── 割り振りの確認画面（#575） ─────────
     自動で割った下書き（segs＝[{ text, n, gap }]）を、保存の前に人が直す。できること：開始節を変える（全体をずらす）、
     かたまりの前に節を空ける（訳が節を欠いているところ）、次の節も含める（合節）、次のかたまりとつなぐ、
     カーソルの位置で分ける（bible.com の共有や印の無い段落に、節の境目を自分で置く）、除く（見出し・余計な行）。
     本文の中身はそのまま保存する（確認画面で利用者が書き換えた場合だけ、その文になる）。
     保存先：貼った文から箇所が読めたとき（経路A・B・C）はその章、読めないときは今開いている章。どちらも端末内（compare_texts_v2）だけ。 */
  let mineReview = null;
  let mineGoto = null;
  const MINE_ROUTE_JA = { A: '新改訳アプリのコピー', B: 'ESV アプリのコピー', C: 'bible.com の共有', num: '節番号つきの行', plain: '印の無い文（1行＝1節）' };
  /* ───────── 文字数による割り振り（#587） ─────────
     実測の記録：compare_charcounts_v1＝{ versions: { "<bible.com:版ID>": { name: 訳名, counts: { "<書>.<章>": { "<節>": 文字数 } } } } }。
     数字だけを持ち、本文は持たない（数え方は CompareData.countChars）。端末内だけ。将来のアカウント同期・拡張機能の計測もこの形に入れる。
     段階1：その訳・その箇所の全節の記録があり、貼った本文の文字数が記録の合計とほぼ一致するときだけ、記録に沿って割る（境目は近くの句読点）。
     段階2：記録が無い・合わないときは、アプリ収録の口語訳1955（日本語）／WEB（英語）の同じ箇所の節の長さの割合で見当をつけ、文末に吸着させる
            （1955年版は bible.com の口語訳と版が違うので、実測としては使わず割合の物差しとしてだけ使う）。
     どちらも合わなければ null（範囲のかたまりのまま）。結果は必ず確認画面の下書き（自動で保存しない） */
  const CC_KEY = 'compare_charcounts_v1';
  function ccLoad() {
    try { const d = JSON.parse(localStorage.getItem(CC_KEY) || 'null'); return isObj(d) && isObj(d.versions) ? d : { versions: {} }; } catch (_) { return { versions: {} }; }
  }
  function ccLookup(version, book, ch, from, to) {
    const v = ccLoad().versions[version.id];
    const c = v && isObj(v.counts) ? v.counts[`${book}.${ch}`] : null;
    if (!isObj(c)) return null;
    const w = [];
    for (let x = from; x <= to; x++) { const n = Number(c[String(x)]); if (!(n > 0)) return null; w.push(n); }
    return w;
  }
  function ccRecord(version, book, ch, items) {
    if (!items.length) return;
    const d = ccLoad();
    const v = d.versions[version.id] = isObj(d.versions[version.id]) ? d.versions[version.id] : { name: version.name, counts: {} };
    v.name = version.name;
    if (!isObj(v.counts)) v.counts = {};
    const key = `${book}.${ch}`;
    const c = v.counts[key] = isObj(v.counts[key]) ? v.counts[key] : {};
    for (const it of items) c[String(it.v)] = it.n;
    try { localStorage.setItem(CC_KEY, JSON.stringify(d)); } catch (_) { /* 記録できなくても保存は済んでいる */ }
  }
  async function mineAutoC(p) {
    const { book, ch, from, to } = p.ref;
    const text = p.segs[0] ? p.segs[0].text : '';
    if (!(to > from) || p.segs.length !== 1) return null;
    const ver = p.version;
    if (ver && ver.measured) {
      const w = ccLookup(ver, book, ch, from, to);
      const parts = w && CD.splitByWeights(text, w, { total: true, window: 0.15, minWin: 3 });
      if (parts) return { how: 'measured', parts };
    }
    const code = ver && ver.lang === 'en' ? 'WEB' : 'JA1955';
    const w = [];
    if (isOT(book)) {
      /* #595：旧約は節ごとの文字数だけのデータ（口語訳1955／WEB の旧約）。節が欠けていれば重みが0になり、割らない */
      const rd = await getJson(rulerUrl(code, book));
      const c = rd && isObj(rd.chapters) ? rd.chapters[String(ch)] : null;
      if (!isObj(c)) return null;
      for (let x = from; x <= to; x++) w.push(Number(c[String(x)]) || 0);
    } else {
      const tr = await getJson(trUrl(code, book, ch));
      if (!tr || !isObj(tr.verses)) return null;
      for (let x = from; x <= to; x++) w.push(CD.countChars(tr.verses[String(x)] || ''));
    }
    const parts = CD.splitByWeights(text, w);
    return parts ? { how: 'ruler', code, ot: isOT(book), parts } : null;
  }
  function mineReviewStart(p, label, raw, start, auto) {
    const fixed = !!p.ref;
    const ref = fixed ? p.ref : { book: S.ref.book, ch: S.ref.ch, from: S.ref.from, to: null };
    const last = S.chapterVerses.length ? S.chapterVerses[S.chapterVerses.length - 1] : null;
    mineReview = {
      route: p.route, fixed, label: label || '', raw,
      book: ref.book, ch: ref.ch, from: ref.from,
      /* 割り振れる上限：箇所が読めたときはその範囲の終わり、読めないときは今の章の最後の節 */
      limit: fixed ? ref.to : last,
      start: start || ref.from,
      segs: p.segs.map((x) => ({ text: x.text, n: Math.max(1, x.n | 0), gap: Math.max(0, x.gap | 0) })),
      dropped: p.dropped.slice(),
      version: p.version || null,
      auto: auto ? { how: auto.how, code: auto.code || '', ot: !!auto.ot } : null,
    };
    if (auto) mineReview.segs = auto.parts.map((t) => ({ text: t, n: 1, gap: 0 }));
    /* #697：見せ方。sum＝要約だけ（節数がぴったりのとき）／step＝1節ずつ（スマホの既定）／list＝一覧（PC の既定）。
       idx＝1節ずつで見ているかたまり、fix＝「直す」を開いているかたまり（-1＝閉じている）、checked＝1節ずつ最後まで見た */
    mineReview.mode = mineReviewFit(mineReview).fit ? 'sum' : (isMobile() ? 'step' : 'list');
    mineReview.idx = 0;
    mineReview.fix = -1;
    mineReview.checked = false;
    mineGoto = null;
    rerenderMine('');
    mineRefLoad(mineReview);
  }
  /* #926：確認画面の参考表示。かたまりが割り当たる節の口語訳（アプリ収録の 1955年版）を、かたまりの下に並べる。
     表示だけで、下書き（segs）にも保存にも入れない。読めなかったときは何も出さない。
     読み込みは後から終わるので、描き直さずに置き場だけを埋める（本文欄のカーソルと入力を保つ） */
  async function mineRefLoad(R) {
    const d = await getJson(trUrl('JA1955', R.book, R.ch));
    if (mineReview !== R || !d || !isObj(d.verses)) return;
    R.ref = d.verses;
    if (!MP.body) return;
    for (const el of MP.body.querySelectorAll('.cmp-mine-ref[data-from]')) el.innerHTML = mineRefInner(R, Number(el.dataset.from), Number(el.dataset.to));
  }
  function mineRefInner(R, from, to) {
    if (!R.ref) return '';
    let h = '<span class="cmp-mine-ref-t">参考：口語訳</span>';
    for (let v = from; v <= to; v++) {
      const t = R.ref[String(v)];
      h += `<p class="cmp-mine-ref-v"><span class="cmp-mine-ref-n">${v}</span>${t ? esc(String(t)) : '<span class="cmp-missing">（この訳にこの節はありません）</span>'}</p>`;
    }
    return h;
  }
  /* #697：節数が読み取った範囲とぴったり合っているか。合っていれば要約からそのまま保存できる。
     ぴったり＝箇所が貼った文から読めた（A・B・C）・開始節が範囲の始め・最後のかたまりが範囲の終わりで終わる（範囲外のかたまりが無い）・
     空きも合節も無い（かたまりの数＝範囲の節数）。bible.com の共有は、この訳の文字数の記録に沿って割れたときだけ（割合の見当や、割らないかたまりは確かめる）。
     note＝合わないときの1行 */
  function mineReviewFit(R) {
    const vs = CD.segVerses(R.segs, R.start);
    if (!R.fixed) return { fit: false, note: `箇所が貼った文から読めないため、開始節から順に割り振りました（かたまり${R.segs.length}個）。確かめてから保存してください。` };
    const span = R.limit - R.from + 1;
    const exact = vs.length > 0 && R.start === R.from && vs[vs.length - 1].to === R.limit && R.segs.every((x) => !x.gap && x.n === 1) && R.segs.length === span;
    if (!exact) {
      if (R.segs.length !== span) return { fit: false, note: `範囲は${span}節、かたまりは${R.segs.length}個です。確かめてから保存してください。` };
      return { fit: false, note: '割り振りに空き・合節・範囲外のかたまりがあります。確かめてから保存してください。' };
    }
    if (R.route === 'C' && !(R.auto && R.auto.how === 'measured')) return { fit: false, note: '節の境目は見当です。確かめてから保存してください。' };
    return { fit: true, note: `${span}節が範囲とぴったり合っています。` };
  }
  function mineBookName(key) { const bk = bookList().find((b) => b.key === key); return bk ? bk.name : key; }
  const mineRangeText = (a, b) => (a === b ? `${a}節` : `${a}–${b}節`);
  const RULER_JA = { JA1955: 'アプリ収録の口語訳（1955年版）', WEB: 'アプリ収録の WEB' };
  /* #595：旧約の物差し（節ごとの文字数だけのデータ。WEB の旧約本文はアプリに収録していない） */
  const RULER_OT_JA = { JA1955: '口語訳（1955年版）', WEB: 'WEB（World English Bible）' };
  function mineAutoNote(R) {
    const rec = R.version && R.version.measured
      ? '保存すると、1節ずつに分かれた節の文字数（数字だけ。本文は含みません）を、この訳の記録としてこの端末に残し、次に同じ箇所を貼ったときの割り振りに使います。'
      : '';
    if (R.auto && R.auto.how === 'measured') return `この訳のこの箇所の文字数の記録に沿って割り振り、境目を近くの句読点に合わせました。${rec}`;
    if (R.auto && R.auto.how === 'ruler') return `bible.com の共有には節の境目の印がないため、${(R.auto.ot ? RULER_OT_JA : RULER_JA)[R.auto.code] || R.auto.code}の節の長さの割合で見当をつけ、文末の句読点に合わせて割り振りました。訳も版も違うので、境目がずれていないか必ず確かめてください。${rec}`;
    return `bible.com の共有には節の境目の印がありません。範囲のかたまりのまま保存するか、本文の中にカーソルを置いて「ここで分ける」で境目を置いてください。${rec}`;
  }
  /* #697：確認画面。先頭に要約（訳名・箇所・節数・保存先・取り込まない行）。その下は見せ方（R.mode）ごと：
     sum＝主ボタン「このまま保存」（節数がぴったりのとき）／step＝1節ずつ（進捗・節番号・本文は表示だけ。「直す」で書き換えと5つの操作）／
     list＝一覧（行ごとの「直す」で開く。保存ボタンは画面下に固定）。修正の5つの操作と条件つきの表示は #575 のまま */
  function mineReviewHtml(msg) {
    const R = mineReview;
    const vs = CD.segVerses(R.segs, R.start);
    const fit = mineReviewFit(R);
    const mob = isMobile();
    const where = R.fixed
      ? `${esc(mineBookName(R.book))} ${R.ch}章 ${mineRangeText(R.from, R.limit)}`
      : `${esc(mineBookName(R.book))} ${R.ch}章（今開いている章。別の章なら、先に箇所を移ってから貼り直してください）`;
    const btn = (act, i, text, title, cls) => `<button type="button" data-mine="${act}"${i == null ? '' : ` data-i="${i}"`} class="${cls ? cls + ' app-btn--primary ' : ''}app-btn app-btn--sm"${title ? ` title="${esc(title)}"` : ''}>${text}</button>`;
    const vText = (i) => {
      const v = vs[i];
      const sg = R.segs[i];
      const out = R.limit != null && v.from > R.limit;
      const over = !out && R.limit != null && v.to > R.limit;
      return { out, from: v.from, to: over ? R.limit : v.to, text: out ? '範囲外（保存しない）' : mineRangeText(v.from, over ? R.limit : v.to) + (sg.gap ? `（前の${sg.gap}節は空ける）` : '') };
    };
    /* #926：範囲外のかたまりには参考を出さない */
    const refHtml = (vt) => (vt.out ? '' : `<div class="cmp-mine-ref" data-from="${vt.from}" data-to="${vt.to}">${mineRefInner(R, vt.from, vt.to)}</div>`);
    const rows = (t) => Math.min(8, Math.max(2, Math.ceil(t.length / 32)));
    /* 「直す」を開いたかたまりの本文（書き換えと「ここで分ける」のカーソルに使う）と5つの操作 */
    const fixHtml = (i, vt) => {
      const sg = R.segs[i];
      return `<textarea class="cmp-mine-rv-t app-input" data-i="${i}" rows="${rows(sg.text)}" aria-label="${esc(vt)}の本文" spellcheck="false">${esc(sg.text)}</textarea>`
        + '<span class="cmp-mine-act cmp-mine-fixops">'
        + btn('rv-gap+', i, '前に1節空ける', 'この訳がこの前の節を欠いているとき')
        + (sg.gap ? btn('rv-gap-', i, '空きを詰める') : '')
        + btn('rv-n+', i, '次の節も含める', '合節：このかたまりが次の節までを占める')
        + (sg.n > 1 ? btn('rv-n-', i, '含めるのを1節減らす') : '')
        + (i < R.segs.length - 1 ? btn('rv-join', i, '次とつなぐ') : '')
        + btn('rv-split', i, 'ここで分ける', '本文の中のカーソルの位置で2つに分けます')
        + btn('rv-drop', i, '除く', 'このかたまりを保存しない')
        + '</span>';
    };
    const textHtml = (i) => `<div class="cmp-mine-rv-x">${esc(R.segs[i].text)}</div>`;
    /* ── 要約 */
    let h = `<div class="cmp-mine-ed cmp-mine-rv" data-mode="${R.mode}">`
      + '<div class="cmp-mine-rv-sum">'
      + `<p class="cmp-mine-guide">割り振りの確認（${esc(MINE_ROUTE_JA[R.route] || R.route)}）</p>`
      + `<label class="cmp-mine-lrow"><span>訳名</span><input type="text" class="cmp-mine-label cmp-mine-rv-label app-input app-input--sm" maxlength="60" value="${esc(R.label)}" placeholder="例：新改訳2017" aria-label="訳名（ラベル）"></label>`
      + `<dl class="cmp-mine-rv-dl"><dt>箇所</dt><dd>${where}</dd>`
      + `<dt>節数</dt><dd>${R.fixed ? `${R.limit - R.from + 1}節の範囲に、かたまり${R.segs.length}個` : `かたまり${R.segs.length}個`}</dd>`
      + '<dt>保存先</dt><dd>この端末のブラウザだけ</dd></dl>'
      /* 開始節は、箇所が貼った文から読めないとき（印の無い文・節番号つきの行）だけ */
      + (R.fixed ? '' : `<label class="cmp-mine-lrow"><span>開始節</span><input type="number" class="cmp-mine-start app-input app-input--sm" min="1" max="${R.limit || 200}" value="${R.start}" aria-label="最初のかたまりの節"></label>`)
      + (R.dropped.length
        ? `<details class="cmp-mine-drop"><summary>取り込まない行（${R.dropped.length}行：参照行・権利の一文・見出し・URL）</summary><ul>${R.dropped.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></details>`
        : '')
      + (R.route === 'C' ? `<p class="cmp-mine-guide">${mineAutoNote(R)}</p>` : '')
      + `<p class="cmp-mine-fit${fit.fit ? ' is-fit' : ''}">${esc(fit.note)}</p>`
      + '</div>';
    const back = btn('rv-back', null, '貼り直しに戻る');
    if (R.mode === 'sum') {
      const look = mob ? btn('rv-mode-step', null, '1節ずつ確かめる') : btn('rv-mode-list', null, '一覧で確かめる');
      const other = mob ? btn('rv-mode-list', null, '一覧で見る') : btn('rv-mode-step', null, '1節ずつ確かめる');
      h += '<div class="cmp-mine-act cmp-mine-rv-main">'
        + btn('rv-save', null, fit.fit && !R.checked ? 'このまま保存' : 'この割り振りで保存', '', 'is-primary') + look + other + back + '</div>';
    } else if (R.mode === 'step') {
      const i = Math.min(Math.max(0, R.idx), R.segs.length - 1);
      const vt = vText(i);
      const open = R.fix === i;
      h += `<div class="cmp-mine-step${vt.out ? ' is-out' : ''}" data-i="${i}">`
        + `<div class="cmp-mine-step-h"><span class="cmp-mine-step-p">${i + 1}/${R.segs.length}</span><span class="cmp-mine-rv-v">${esc(vt.text)}</span></div>`
        + (open ? fixHtml(i, vt.text) : textHtml(i))
        + refHtml(vt)
        + '<div class="cmp-mine-act cmp-mine-step-nav">'
        + `<button type="button" class="app-btn app-btn--sm" data-mine="rv-prev"${i ? '' : ' disabled'}>← 前へ</button>`
        + btn('rv-fix', i, open ? '直すを閉じる' : '直す')
        + btn('rv-next', null, i < R.segs.length - 1 ? '合っている、次へ' : '合っている、保存へ', '', 'is-primary')
        + '</div></div>'
        + `<div class="cmp-mine-act cmp-mine-rv-sub">${btn('rv-mode-sum', null, '要約と保存へ')}${btn('rv-mode-list', null, '一覧で見る')}${back}</div>`;
    } else {
      h += '<ol class="cmp-mine-rows">';
      R.segs.forEach((sg, i) => {
        const vt = vText(i);
        const open = R.fix === i;
        h += `<li data-i="${i}" class="${vt.out ? 'is-out' : ''}${open ? ' is-fix' : ''}"><div class="cmp-mine-rv-h"><span class="cmp-mine-rv-v">${esc(vt.text)}</span>`
          + `<span class="cmp-mine-act">${btn('rv-fix', i, open ? '閉じる' : '直す')}</span></div>`
          + (open ? fixHtml(i, vt.text) : textHtml(i)) + refHtml(vt) + '</li>';
      });
      h += `</ol><div class="cmp-mine-act">${back}</div>`
        /* 保存ボタンは画面下に固定（スクロール位置によらず見える） */
        + '<div class="cmp-mine-act cmp-mine-rv-bar">'
        + btn('rv-save', null, 'この割り振りで保存', '', 'is-primary')
        + (mob ? btn('rv-mode-step', null, '1節ずつ見る') : '') + btn('rv-mode-sum', null, '要約へ') + '</div>';
    }
    h += `<p class="cmp-mine-msg" role="status">${msg ? esc(msg) : ''}</p></div>`;
    return h;
  }
  /* 確認画面の入力（訳名・開始節・本文）を下書きへ写す（描き直さない） */
  function mineReviewInput(t) {
    const R = mineReview;
    if (!R) return false;
    if (t.matches('.cmp-mine-rv-label')) { R.label = t.value; return true; }
    if (t.matches('.cmp-mine-rv-t')) { const sg = R.segs[Number(t.dataset.i)]; if (sg) sg.text = t.value; return true; }
    return false;
  }
  function mineReviewOp(act, i, body) {
    const R = mineReview;
    if (!R) return;
    const sg = R.segs[i];
    if (act === 'rv-back') {
      const raw = R.raw;
      const label = R.label;
      mineReview = null;
      MP.label = label;
      renderMinePop('', { text: raw, label, auto: 'off' });
      return;
    }
    if (act === 'rv-save') { mineReviewSave(); return; }
    /* #697：見せ方の切り替えと1節ずつの移動 */
    if (act === 'rv-mode-sum' || act === 'rv-mode-step' || act === 'rv-mode-list') {
      R.mode = act.slice(8);
      R.fix = -1;
      if (R.mode === 'step') R.idx = Math.min(Math.max(0, R.idx), R.segs.length - 1);
      mineReviewRerender(R.mode === 'step');
      return;
    }
    if (act === 'rv-prev' || act === 'rv-next') {
      R.fix = -1;
      if (act === 'rv-prev') R.idx = Math.max(0, R.idx - 1);
      else if (R.idx < R.segs.length - 1) R.idx++;
      else { R.mode = 'sum'; R.checked = true; }   /* 最後の節の次は要約と保存 */
      mineReviewRerender(true);
      return;
    }
    if (act === 'rv-fix') {
      R.fix = R.fix === i ? -1 : i;
      if (R.mode === 'step') R.idx = i;
      mineReviewRerender(false, R.fix);
      return;
    }
    if (!sg) return;
    if (act === 'rv-gap+') sg.gap++;
    else if (act === 'rv-gap-' && sg.gap > 0) sg.gap--;
    else if (act === 'rv-n+') sg.n++;
    else if (act === 'rv-n-' && sg.n > 1) sg.n--;
    else if (act === 'rv-join' && R.segs[i + 1]) {
      const nx = R.segs[i + 1];
      sg.text = sg.text + '\n' + nx.text;
      sg.n += nx.gap + nx.n;
      R.segs.splice(i + 1, 1);
    } else if (act === 'rv-split') {
      const ta = body && body.querySelector(`.cmp-mine-rv-t[data-i="${i}"]`);
      const at = ta ? ta.selectionStart : -1;
      const a = sg.text.slice(0, at).trim();
      const b = sg.text.slice(at).trim();
      if (!(at > 0) || !a || !b) { R.fix = i; mineReviewRerender(false, i, '分ける位置に、本文の中のカーソルを置いてから押してください。'); return; }
      R.segs.splice(i, 1, { text: a, n: 1, gap: sg.gap }, { text: b, n: Math.max(1, sg.n - 1), gap: 0 });
    } else if (act === 'rv-drop') {
      R.dropped.push(sg.text);
      R.segs.splice(i, 1);
    } else return;
    /* #697：操作の後は同じかたまり（除いたときは次のかたまり）に留まる。進捗と節番号は描き直しで割り振りに追随する */
    if (!R.segs.length) { R.mode = 'sum'; R.fix = -1; R.idx = 0; mineReviewRerender(false); return; }
    R.idx = Math.min(i, R.segs.length - 1);
    R.fix = act === 'rv-drop' ? -1 : Math.min(i, R.segs.length - 1);
    mineReviewRerender(false, R.fix);
  }
  /* 確認画面の描き直し。top＝1節ずつの枠を画面に入れる／keep＝「直す」を開いたかたまりを画面に入れる（一覧のスクロール位置は保つ） */
  function mineReviewRerender(top, keep, msg) {
    rerenderMine(msg || '');
    const b = MP.body;
    if (!b || !MP.open) return;
    const el = top ? b.querySelector('.cmp-mine-step, .cmp-mine-rv-sum')
      : (keep != null && keep >= 0 ? b.querySelector(`.cmp-mine-rows li[data-i="${keep}"], .cmp-mine-step`) : null);
    if (el && el.scrollIntoView) el.scrollIntoView({ block: top ? 'start' : 'nearest' });
  }
  function mineReviewSave() {
    const R = mineReview;
    const label = (R.label || '').trim();
    if (!label) { rerenderMine('訳名を入れてください（例：新改訳2017）。'); return; }
    const vs = CD.segVerses(R.segs, R.start);
    const put = [];
    let skipped = 0;
    R.segs.forEach((sg, i) => {
      const v = vs[i];
      const text = sg.text.trim();
      if (!text) return;
      if (R.limit != null && v.from > R.limit) { skipped++; return; }
      put.push({ from: v.from, to: R.limit != null ? Math.min(v.to, R.limit) : v.to, text });
    });
    if (!put.length) { rerenderMine('保存できるかたまりがありません（すべて範囲外か空です）。'); return; }
    const key = `${R.book}.${R.ch}`;
    const ch = mineChapter(key);
    let e = mineEntry(ch, label);
    if (!e) { e = { label, verses: {} }; ch.entries.push(e); }
    if (!ch.set.includes(label)) ch.set.push(label);
    /* 置き換える範囲：読み取った箇所の全体（A・B・C）か、割り振った最初から最後まで */
    const a = R.fixed ? Math.min(R.from, put[0].from) : put[0].from;
    const b = R.fixed ? Math.max(R.limit, put[put.length - 1].to) : put[put.length - 1].to;
    mineClear(e, a, b);
    e.spans = e.spans || {};
    for (const x of put) {
      e.verses[String(x.from)] = x.text;
      if (x.to > x.from) e.spans[String(x.from)] = x.to;
    }
    if (!mineStore(ch, key)) { rerenderMine('この端末に保存できませんでした。'); return; }
    importGuideDone();
    /* #587：記録の対象の訳なら、1節ずつに分かれたかたまりの文字数だけを記録する（合節のかたまりは節ごとの数が分からないので記録しない） */
    if (R.route === 'C' && R.version && R.version.measured) {
      ccRecord(R.version, R.book, R.ch, put.filter((x) => x.to === x.from).map((x) => ({ v: x.from, n: CD.countChars(x.text) })));
    }
    const where = `${mineBookName(R.book)} ${R.ch}:${a === b ? a : `${a}–${b}`}`;
    const parts = [`「${label}」として ${where} に${put.length}つのかたまりを保存しました。`];
    if (skipped) parts.push(`範囲外の${skipped}つは保存していません。`);
    const here = key === mineChKey();
    if (!here) parts.push('今開いている箇所とは別の箇所です。');
    /* #708：別の箇所に保存した訳名も本文の材料に加える（「その箇所を開く」で移った先の研究画面に、その訳が並ぶように。
       以前はその箇所でも取り込みの管理の画面が開いたままになり、そこで表示していた） */
    if (!here && !MP.bt) mineMatsAdd([label]);
    mineReview = null;
    mineViewSel = null;
    const msg = parts.join('');
    mineGoto = here ? null : { msg, ref: `${R.book}.${R.ch}.${a}-${b}` };
    MP.label = null;
    rerenderMine(msg, { fresh: true });
  }
  /* #768：削除の確認は、ブラウザ標準の confirm でなく、その行の中で出す（ホームの「消す」と同じ型）。取り消せないことを書く */
  function mineAskDelete(btnEl, label) {
    const li = btnEl.closest('li');
    if (!li) return;
    if (!li.querySelector('.cmp-mine-ask')) {
      const d = document.createElement('div');
      d.className = 'cmp-mine-ask';
      d.innerHTML = `<p class="cmp-mine-note">「${esc(label)}」のこの箇所（${mineRefText()}）の訳文を、この端末から削除します。取り消せません。</p>`
        + `<span class="cmp-mine-act"><button type="button" class="app-btn app-btn--sm" data-mine="delete-yes" data-label="${esc(label)}">削除する</button><button type="button" class="app-btn app-btn--sm" data-mine="delete-no" data-label="${esc(label)}">やめる</button></span>`;
      li.appendChild(d);
    }
    li.querySelector('[data-mine="delete-no"]').focus();
  }
  /* 削除はその訳のこの箇所の分だけ。章に何も残らなければ、その訳を比較セットからも外す */
  function mineDelete(label) {
    const ch = mineChapter();
    const e = mineEntry(ch, label);
    if (!e) return;
    mineClear(e, S.ref.from, S.ref.to);
    if (!Object.keys(e.verses).length) ch.set = ch.set.filter((l) => l !== label);
    mineStore(ch);
    rerenderMine(`「${label}」のこの箇所の分を削除しました。`);
  }
  function mineSetOp(act, label, body) {
    const ch = mineChapter();
    if (act === 'plan') {
      const inp = body.querySelector('.cmp-mine-addin');
      label = ((inp && inp.value) || '').trim();
      if (!label) return;
    }
    const i = ch.set.indexOf(label);
    if (act === 'up' && i > 0) ch.set.splice(i - 1, 2, ch.set[i], ch.set[i - 1]);
    else if (act === 'unset' && i >= 0) ch.set.splice(i, 1);
    else if ((act === 'addset' || act === 'plan') && i < 0) ch.set.push(label);
    else return;
    if (!mineStore(ch)) return;
    rerenderMine('');
  }
  /* 入力のポップアップを描き直す（開いているときだけ）。fresh＝保存の後（貼りかけの文を引き継がない）。
     研究画面の表示は、保存（mineStore）のたびに mineLaneRefresh が描き直す */
  function rerenderMine(msg, { fresh = false } = {}) {
    if (MP.open) renderMinePop(msg, fresh ? null : minePopDraft());
    refreshSettings();
  }

  /* ───────── 自分の訳文の入力のポップアップ（#708）─────────
     Notion のページピークの形：PC は中央のポップアップ（背景は薄暗く、研究画面はそのまま残る）、スマホは全画面シート。
     中身は #697 の入力フロー（貼る → 読み取り要約 → 訳名 →（必要なとき）確認 → 保存）と比較セットの管理・拡張から受け取る・端末内保存の注意文で、
     文言・判定・保存（compare_texts_v2、parseImported）は変えない。変えたのは入れ物だけ。
     開く：「手元の訳を持ち込む」（研究画面の面のボタン）・取り込みの案内。フォーカスはポップアップの中へ。
     閉じる：×・Esc・（PC）背景のクリック・「やめる」。貼った文や直しかけの内容が未保存なら、消える前に確かめる（控えは端末に置かない）。
     閉じたらフォーカスは開いたボタンへ戻す。研究画面の箇所・選択・スクロール位置は変えない（保存したときだけ、その場で表示を描き直す） */
  const MINE_POP_BTN = '<button type="button" class="cmp-btn cmp-mine-popb app-btn app-btn--sm" data-mine="pop" aria-haspopup="dialog">手元の訳を持ち込む</button>';
  const MP = { el: null, body: null, open: false, fromMats: false, bt: null, label: null, back: null, backKey: null, inert: [], ask: null, fitT: 0 };
  function minePopEnsure() {
    if (MP.el) return MP.el;
    const el = document.createElement('div');
    el.className = 'cmp-mpop';
    el.id = 'cmp-mpop';
    el.hidden = true;
    el.innerHTML = '<div class="cmp-mpop-bg" data-mpop="bg"></div>'
      + '<div class="cmp-mpop-dlg" role="dialog" aria-modal="true" aria-labelledby="cmp-mpop-h" tabindex="-1">'
      + '<div class="cmp-mpop-head"><h2 class="cmp-mpop-t" id="cmp-mpop-h">手元の訳を持ち込む</h2><span class="cmp-mpop-ref"></span>'
      + '<button type="button" class="cmp-x cmp-mpop-x app-btn app-btn--sm app-btn--ghost app-btn--icon" data-mpop="close" aria-label="閉じる" title="閉じる（Esc）">×</button></div>'
      /* 未保存の内容を消す前の確認（ポップアップの中に出す。「戻る」なら内容はそのまま） */
      + '<div class="cmp-mpop-cf" role="alertdialog" aria-labelledby="cmp-mpop-cf-t" hidden><p class="cmp-mpop-cf-t" id="cmp-mpop-cf-t"></p>'
      + '<span class="cmp-mine-act"><button type="button" data-mpop="cf-ok" class="is-primary app-btn app-btn--primary app-btn--sm"></button><button type="button" class="app-btn app-btn--sm" data-mpop="cf-no">戻る</button></span></div>'
      + '<div class="cmp-mpop-b cmp-textlike"></div></div>';
    document.body.appendChild(el);
    MP.el = el;
    MP.body = el.querySelector('.cmp-mpop-b');
    el.addEventListener('click', (e) => {
      const c = e.target.closest('[data-mpop]');
      if (c) {
        const k = c.dataset.mpop;
        if (k === 'close' || (k === 'bg' && !isMobile())) { e.preventDefault(); minePopRequestClose(); }
        else if (k === 'cf-ok') { e.preventDefault(); const f = MP.ask && MP.ask.ok; minePopAskHide(false); if (f) f(); }
        else if (k === 'cf-no') { e.preventDefault(); minePopAskHide(true); }
        return;
      }
      if (MP.ask) return;   /* 確認を出している間は、中の操作を受けない（「消して閉じる」か「戻る」を選ぶ） */
      const mb = e.target.closest('[data-mine]');
      if (mb) { e.stopPropagation(); mineAction(mb, MP.body); }
    });
    el.addEventListener('input', (e) => mineInput(e.target));
    el.addEventListener('change', (e) => mineChange(e.target));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (MP.ask) minePopAskHide(true); else minePopRequestClose(); return; }
      if (e.key !== 'Tab') return;
      /* フォーカスはポップアップの外へ抜けない（背景は inert にしてあるが、ブラウザの外枠へ抜ける Tab も中で回す） */
      const dlg = el.querySelector('.cmp-mpop-dlg');
      const f = [...dlg.querySelectorAll('button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')]
        .filter((x) => !x.disabled && !x.hidden && x.offsetParent !== null && !x.closest('[inert]'));
      if (!f.length) { e.preventDefault(); dlg.focus(); return; }
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dlg)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    if (window.visualViewport) {
      const vv = () => minePopFit();
      window.visualViewport.addEventListener('resize', vv);
      window.visualViewport.addEventListener('scroll', vv);
    }
    window.addEventListener('resize', () => minePopMode());
    /* #711：iOS Safari では、キーボードを閉じたときに visualViewport の resize が来ない（または閉じ終わる前に来る）ことがある。
       入力欄のフォーカスの出入りの後にも、少し間を置いて測り直す（縮んだ高さのまま残さない） */
    const refit = () => { clearTimeout(MP.fitT); requestAnimationFrame(() => minePopFit()); [120, 350, 700].forEach((ms, i) => { if (!i) MP.fitT = setTimeout(() => minePopFit(), ms); else setTimeout(() => minePopFit(), ms); }); };
    el.addEventListener('focusin', refit);
    el.addEventListener('focusout', refit);
    return el;
  }
  /* #711：スマホ（狭幅）は全画面の入力画面。研究画面は下に残すが見えない状態にする（visibility。箇所・選択・スクロール位置はそのまま）。
     PC は中央のポップアップのまま（背景は薄暗く、研究画面が見える） */
  function minePopMode() {
    if (!MP.open || !MP.el) return;
    const m = isMobile();
    MP.el.classList.toggle('is-mobile', m);
    MP.inert.forEach((x) => { x.classList.toggle('cmp-mpop-under', m); });
    minePopFit();
  }
  /* スマホ：キーボードが出ても保存ボタンが見えるよう、見えている範囲（visualViewport）がレイアウトより縮んでいる間だけ、
     入力画面をその範囲に合わせる。縮んでいなければ指定を外し、画面全体（CSS の 100%）に戻す */
  function minePopFit() {
    if (!MP.open || !MP.el) return;
    const dlg = MP.el.querySelector('.cmp-mpop-dlg');
    const vv = window.visualViewport;
    const kb = isMobile() && !!vv && (vv.height < window.innerHeight - 1 || vv.offsetTop > 0);
    MP.el.classList.toggle('is-kb', kb);
    if (kb) { dlg.style.top = vv.offsetTop + 'px'; dlg.style.height = vv.height + 'px'; }
    else { dlg.style.top = ''; dlg.style.height = ''; }
  }
  function renderMinePop(msg, draft) {
    if (!MP.body) return;
    MP.el.querySelector('.cmp-mpop-ref').textContent = S.ref ? mineRefPlain() : '';
    /* 押したボタンが描き直しで替わるので、同じ操作のボタンへフォーカスを当て直す（キーボードで続けて操作できる） */
    const a = document.activeElement;
    const was = a && MP.body.contains(a) && a.dataset && a.dataset.mine ? a.dataset.mine : '';
    if (mineReview) MP.body.innerHTML = mineReviewHtml(msg || '');
    else {
      MP.body.innerHTML = mineEditorHtml(MP.label, msg || '', draft);
      if (draft) {
        const ta = MP.body.querySelector('.cmp-mine-in');
        const li = MP.body.querySelector('.cmp-mine-ed .cmp-mine-label');
        if (ta) ta.value = draft.text;
        if (li) li.value = draft.label;
      }
    }
    /* 描き直しで押したボタンが消えたら、フォーカスはポップアップ自身へ（外へ落とさない。Esc・Tab が効き続ける） */
    if (MP.open && !MP.el.contains(document.activeElement)) {
      const same = was ? MP.body.querySelector(`[data-mine="${CSS.escape(was)}"]:not([disabled])`) : null;
      if (same) { same.focus({ preventScroll: true }); return; }
      MP.el.querySelector('.cmp-mpop-dlg').focus({ preventScroll: true });
    }
  }
  /* 描き直す前の貼り付け欄・訳名欄（貼りかけのときだけ） */
  function minePopDraft() {
    if (!MP.open || mineReview || !MP.body) return null;
    const ta = MP.body.querySelector('.cmp-mine-in');
    const li = MP.body.querySelector('.cmp-mine-ed .cmp-mine-label');
    if (!ta || ta.value === ta.defaultValue) return null;
    return { text: ta.value, label: li ? li.value : '', auto: li ? li.dataset.auto : 'on' };
  }
  /* 未保存の内容がある：確認画面の途中（貼った文を割り振っている）か、貼り付け欄が開いたときの文と違う */
  function minePopDirty() {
    if (!MP.open) return false;
    if (mineReview) return true;
    const ta = MP.body && MP.body.querySelector('.cmp-mine-in');
    return !!ta && ta.value.trim() !== ta.defaultValue.trim();
  }
  const MINE_POP_CONFIRM = '貼った内容はまだ保存していません。閉じると消えます。';
  /* ポップアップの中の確認：text の一文と「okLabel」「戻る」。戻るなら何もしない（内容はそのまま、フォーカスは元の場所へ） */
  function minePopAsk(text, okLabel, ok) {
    const cf = MP.el.querySelector('.cmp-mpop-cf');
    MP.ask = { ok, from: document.activeElement };
    cf.querySelector('.cmp-mpop-cf-t').textContent = text;
    cf.querySelector('[data-mpop="cf-ok"]').textContent = okLabel;
    cf.hidden = false;
    MP.body.setAttribute('aria-hidden', 'true');
    MP.body.inert = true;
    cf.querySelector('[data-mpop="cf-no"]').focus();
  }
  function minePopAskHide(back) {
    if (!MP.ask) return;
    const from = MP.ask.from;
    MP.ask = null;
    MP.el.querySelector('.cmp-mpop-cf').hidden = true;
    MP.body.removeAttribute('aria-hidden');
    MP.body.inert = false;
    if (back && from && from.isConnected && MP.el.contains(from)) from.focus();
  }
  function openMinePop(back) {
    if (!S.ref) return;
    minePopEnsure();
    MP.back = back && back.isConnected ? back : null;
    const pane = MP.back && MP.back.closest && MP.back.closest('.cmp-pane');
    MP.backKey = pane ? pane.dataset.unit : null;
    if (!MP.open) {
      MP.open = true;
      MP.label = null;
      minePending = minePending && minePending.key === mineChKey() ? minePending : null;
      /* 背景は操作できない（支援技術にもモーダルとして伝わる）。この画面の外枠（cmp-root）を inert にする */
      MP.inert = [...document.body.children].filter((x) => x !== MP.el && !x.inert && x.tagName !== 'SCRIPT');
      MP.inert.forEach((x) => { x.inert = true; });
      document.documentElement.classList.add('cmp-mpop-on');
    }
    MP.el.hidden = false;
    renderMinePop('');
    minePopMode();
    MP.body.scrollTop = 0;
    const f = MP.body.querySelector('.cmp-mine-in') || MP.body.querySelector('button, input, select, textarea');
    (f || MP.el.querySelector('.cmp-mpop-dlg')).focus({ preventScroll: true });
  }
  /* 閉じる操作（×・Esc・背景・やめる）。未保存の内容があれば確かめ、やめれば内容は残す */
  function minePopRequestClose() {
    if (!MP.open || MP.ask) return;
    if (minePopDirty()) { minePopAsk(MINE_POP_CONFIRM, '消して閉じる', () => minePopClose()); return; }
    minePopClose();
  }
  /* 閉じる（確かめない）。restore＝開いたボタンへフォーカスを戻す（箇所を移るときは戻さない） */
  function minePopClose({ restore = true } = {}) {
    if (!MP.open) return;
    minePopAskHide(false);
    MP.open = false;
    MP.fromMats = false;
    const bt = MP.bt;
    MP.bt = null;
    mineReview = null;
    mineGoto = null;
    MP.label = null;
    MP.body.innerHTML = '';
    MP.el.hidden = true;
    MP.inert.forEach((x) => { x.inert = false; x.classList.remove('cmp-mpop-under'); });
    MP.inert = [];
    MP.el.classList.remove('is-kb');
    document.documentElement.classList.remove('cmp-mpop-on');
    if (bt && bt.got && restore) { btPick(bt.from, 'mine:' + bt.got); MP.back = null; return; }
    if (restore) minePopRestoreFocus();
  }
  /* 開いたボタンへ戻す。保存で面を描き直して元のボタンが無くなっていたら、同じ面（無ければ最初）の「手元の訳を持ち込む」へ */
  function minePopRestoreFocus() {
    let b = MP.back && MP.back.isConnected && MP.back.offsetParent !== null ? MP.back : null;
    if (!b) {
      const pane = MP.backKey ? main.querySelector(`.cmp-pane[data-unit="${CSS.escape(MP.backKey)}"]`) : null;
      b = (pane && pane.querySelector('[data-mine="pop"]')) || main.querySelector('[data-mine="pop"]') || main.querySelector('[data-coll="mine"]');
    }
    MP.back = null;
    if (b) b.focus({ preventScroll: true });
  }
  function mineRefPlain() {
    const bk = bookList().find((x) => x.key === S.ref.book);
    return `${bk ? bk.name : S.ref.book} ${S.ref.ch}:${S.ref.from === S.ref.to ? S.ref.from : `${S.ref.from}–${S.ref.to}`}`;
  }
  /* 保存したとき、研究画面の表示（旧約の「自分の訳文」・「1節ずつ比較して読む」の面、新約の本文の面）を、その場で描き直す。
     ページは読み込み直さない。本文の位置は描き直す前に控えて当て直す（#664 の作法） */
  /* 「自分の訳文」の操作（data-mine）。研究画面の面からは「手元の訳を持ち込む」（pop）だけ、それ以外はポップアップの中から来る */
  const MINE_POP_SWITCH = '貼りかけの内容はまだ保存していません。別の訳の貼り付けに替えると消えます。';
  function mineAction(mb, body) {
    const act = mb.dataset.mine;
    const label = mb.dataset.label;
    if (act === 'pop' || act === 'mgr') { openMineMgr(mb); return; }
    if (act === 'cancel') { minePopRequestClose(); return; }
    if (act === 'edit' || act === 'new') {
      const go = () => {
        MP.label = act === 'new' ? '' : (label == null ? null : label);
        renderMinePop('');
        const ta = MP.body && MP.body.querySelector('.cmp-mine-in');
        if (ta) ta.focus();
      };
      if (minePopDirty()) minePopAsk(MINE_POP_SWITCH, '消して替える', go); else go();
      return;
    }
    if (act === 'import') mineImport(body);
    else if (act === 'review') mineImport(body, { review: true });
    else if (act.startsWith('rv-')) mineReviewOp(act, Number(mb.dataset.i), body);
    else if (act === 'goto' && mb.dataset.ref) { const r = CD.parseRef(mb.dataset.ref, bookList()); mineGoto = null; minePopClose({ restore: false }); if (r) navigate(r, { linkBack: jumpBack(), prune: true }); }
    else if (act === 'delete' && label != null) mineAskDelete(mb, label);
    else if (act === 'delete-yes' && label != null) mineDelete(label);
    else if (act === 'delete-no') { const li = mb.closest('li'); mb.closest('.cmp-mine-ask').remove(); const d = li && li.querySelector('[data-mine="delete"]'); if (d) d.focus(); }
    else if (act === 'up' || act === 'unset' || act === 'addset' || act === 'plan') mineSetOp(act, label, body);
    else if (act === 'ext') extReceive();
    else if ((act === 'ext-over' || act === 'ext-rename') && minePending) extApply(minePending.key, minePending.payload, act === 'ext-over' ? 'overwrite' : 'rename');
    else if (act === 'ext-cancel') { minePending = null; rerenderMine('受け取りをやめました（何も変えていません）。'); }
  }
  let mineLaneQueued = false;
  function mineLaneRefresh() {
    if (mineLaneQueued) return;
    mineLaneQueued = true;
    queueMicrotask(() => {
      mineLaneQueued = false;
      if (!S.ref) return;
      S.anchors = { gen: S.gen, map: captureAnchors() };
      const want = (u) => u === 'mine' || u === 'otcmp' || u === 'otread' || TEXT_UNITS.includes(u);
      document.querySelectorAll('.cmp-pane').forEach((pane) => {
        if (want(pane.dataset.unit)) renderUnit(pane.dataset.unit, $('.cmp-body', pane), S.gen);
      });
      refreshSettings();
    });
  }

  /* ───────── 拡張機能との橋渡し（#565。同じ端末の拡張機能 v2 から、この章の保存分と観察メモを受け取る） ─────────
     やりとりは window.postMessage だけで、宛先は常に自分のオリジン（location.origin）。受け取るのも、同じウィンドウ・同じオリジンからの合図だけ。
     拡張機能は、こちらが合図（request）を送ったときだけ返事をする（ページから拡張の保存を直接読む口は無い）。こちらから合図を送るのは
     「拡張から受け取る」を押したときだけ（起動時の ping は「拡張があるか」を聞くだけで、中身は来ない）。
     受け取った訳は compare_texts_v2 に、メモは EXT_MEMO_KEY に、この端末の localStorage にだけ置く。どこにも送信しない。 */
  const EXT_SRC = 'moreskosh-ext';
  const PAGE_SRC = 'moreskosh-prep';
  const EXT_PROTO = 1;
  const EXT_TIMEOUT = 4000;
  const EXT_MEMO_KEY = 'compare_ext_memos_v1'; /* { "書.章": { at: 受け取った日時, memos: [{ v, mode, pair, text }] } }。受け取るたびに章ごと置き換える */
  const EXT_ALT = '拡張';
  let extReady = false;
  const extWait = new Map();
  let minePending = null; /* 重なりがあり、本人の選択を待っている受け取り { key, payload, conflicts } */
  function mineMemoStore() {
    try { const d = JSON.parse(localStorage.getItem(EXT_MEMO_KEY) || '{}'); return isObj(d) ? d : {}; } catch (_) { return {}; }
  }
  function mineMemosNow() {
    const d = mineMemoStore()[mineChKey()];
    if (!isObj(d) || !Array.isArray(d.memos)) return [];
    return d.memos.filter((m) => isObj(m) && Number.isInteger(m.v) && typeof m.text === 'string' && m.text && S.verses.includes(m.v));
  }
  window.addEventListener('message', (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!isObj(d) || d.source !== EXT_SRC || d.proto !== EXT_PROTO) return;
    if (d.type === 'hello') {
      if (extReady) return;
      extReady = true;
      document.querySelectorAll('.cmp-mine-extb').forEach((b) => { b.hidden = false; });
    } else if (d.type === 'reply' && typeof d.id === 'string' && extWait.has(d.id)) {
      const done = extWait.get(d.id);
      extWait.delete(d.id);
      done(d);
    }
  });
  window.postMessage({ source: PAGE_SRC, proto: EXT_PROTO, type: 'ping' }, location.origin);
  function extRequest(book, chapter) {
    const id = `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => { extWait.delete(id); resolve(null); }, EXT_TIMEOUT);
      extWait.set(id, (d) => { clearTimeout(timer); resolve(d); });
      window.postMessage({ source: PAGE_SRC, proto: EXT_PROTO, type: 'request', id, book, chapter }, location.origin);
    });
  }
  /* 受け取った中身の検査（形が違うものは捨てる。本文は受け取ったまま） */
  function extCleanPayload(p, key) {
    if (!isObj(p) || p.key !== key || !Array.isArray(p.entries)) return null;
    const entries = [];
    const seen = new Set();
    for (const e of p.entries) {
      if (!isObj(e) || typeof e.label !== 'string' || !e.label.trim() || e.label.length > 60 || seen.has(e.label)) continue;
      const verses = mineVersesOnly(e.verses);
      if (!Object.keys(verses).length) continue;
      seen.add(e.label);
      entries.push({ label: e.label, verses });
    }
    const set = [];
    if (Array.isArray(p.set)) for (const l of p.set) if (typeof l === 'string' && l.trim() && l.length <= 60 && !set.includes(l)) set.push(l);
    const memos = [];
    if (Array.isArray(p.memos)) for (const m of p.memos) {
      if (!isObj(m) || !Number.isInteger(m.v) || m.v < 1 || typeof m.text !== 'string' || !m.text) continue;
      memos.push({ v: m.v, mode: typeof m.mode === 'string' ? m.mode : '', pair: typeof m.pair === 'string' ? m.pair : '', text: m.text });
    }
    return { entries, set, memos };
  }
  const sameVerses = (a, b) => { const ka = Object.keys(a); return ka.length === Object.keys(b).length && ka.every((k) => b[k] === a[k]); };
  function extConflicts(ch, p) {
    return p.entries.filter((e) => { const have = mineEntry(ch, e.label); return have && Object.keys(have.verses).length && !sameVerses(have.verses, e.verses); }).map((e) => e.label);
  }
  function extAltLabel(ch, label) {
    const used = new Set([...ch.entries.map((e) => e.label), ...ch.set]);
    for (let i = 1; ; i++) {
      const tail = `（${EXT_ALT}${i === 1 ? '' : i}）`;
      const name = label.slice(0, 60 - tail.length) + tail;
      if (!used.has(name)) return name;
    }
  }
  /* 取り込み：mode＝overwrite（重なる訳は受け取った節で上書き。受け取りに無い節は残す）／rename（重なる訳は「訳名（拡張）」で加える）。
     比較セットは今の順を保ち、無い訳名を末尾に加える。メモは章ごと置き換える */
  function extApply(key, p, mode) {
    if (key !== mineChKey()) return;
    const ch = mineChapter();
    let over = 0, added = 0;
    const renamed = [];
    const map = new Map();
    for (const e of p.entries) {
      let have = mineEntry(ch, e.label);
      const conflict = have && Object.keys(have.verses).length && !sameVerses(have.verses, e.verses);
      let label = e.label;
      if (conflict && mode === 'rename') { label = extAltLabel(ch, e.label); renamed.push(label); have = null; }
      else if (conflict) over++;
      else if (!have) added++;
      if (!have) { have = { label, verses: {} }; ch.entries.push(have); }
      Object.assign(have.verses, e.verses);
      map.set(e.label, label);
    }
    for (const l of p.set) { const name = map.get(l) || l; if (!ch.set.includes(name)) ch.set.push(name); }
    for (const l of map.values()) if (!ch.set.includes(l)) ch.set.push(l);
    if (!mineStore(ch)) { minePending = null; rerenderMine('この端末に保存できませんでした。'); return; }
    importGuideDone();
    const all = mineMemoStore();
    if (p.memos.length) all[key] = { at: new Date().toISOString(), memos: p.memos }; else delete all[key];
    try { localStorage.setItem(EXT_MEMO_KEY, JSON.stringify(all)); } catch (_) { /* メモの写しを置けなくても、訳の取り込みは済んでいる */ }
    minePending = null;
    mineViewSel = null;
    const parts = [`拡張機能から${p.entries.length}訳とメモ${p.memos.length}件を受け取りました。`];
    if (over) parts.push(`重なる${over}訳は上書きしました。`);
    if (renamed.length) parts.push(`重なる訳は別名で加えました（${renamed.map((l) => `「${l}」`).join('・')}）。`);
    rerenderMine(parts.join(''));
  }
  async function extReceive() {
    const key = mineChKey();
    minePending = null;
    rerenderMine('拡張機能に問い合わせています…');
    const d = await extRequest(S.ref.book, S.ref.ch);
    if (key !== mineChKey()) return;
    if (!d) { rerenderMine('拡張機能から応答がありませんでした。拡張機能が入っていて、この端末の Chrome で開いているか確かめてください。'); return; }
    const p = d.ok ? extCleanPayload(d.payload, key) : null;
    if (!p) { rerenderMine('拡張機能から受け取れませんでした。'); return; }
    if (!p.entries.length && !p.memos.length) { rerenderMine('拡張機能には、この章の保存分とメモがありませんでした。'); return; }
    const conflicts = extConflicts(mineChapter(), p);
    if (!conflicts.length) { extApply(key, p, 'overwrite'); return; }
    minePending = { key, payload: p, conflicts };
    rerenderMine('');
  }
  function minePendingHtml() {
    const p = minePending;
    if (!p || p.key !== mineChKey()) return '';
    return `<div class="cmp-mine-pend app-card app-card--sm" role="alert"><p>拡張機能から${p.payload.entries.length}訳とメモ${p.payload.memos.length}件を受け取りました。この端末に保存してある訳と、訳名が同じで本文が違うものがあります：${p.conflicts.map((l) => `「${esc(l)}」`).join('・')}。どうしますか。</p>`
      + '<span class="cmp-mine-act"><button type="button" class="app-btn app-btn--sm" data-mine="ext-over" title="受け取った節で上書きします（受け取りに無い節は残します）">上書きする</button>'
      + `<button type="button" class="app-btn app-btn--sm" data-mine="ext-rename" title="「訳名（${EXT_ALT}）」の訳名で加えます">別名で追加する</button><button type="button" class="app-btn app-btn--sm" data-mine="ext-cancel">やめる</button></span></div>`;
  }
  /* 貼り付けた1行目が拡張機能のラベルの形なら、訳名欄を訳名で埋める（本人が訳名欄を触った後は触らない） */
  main.addEventListener('input', (e) => {
    const t = e.target;
    /* #662：書き始めたら、そのときの対象で固定する（あとで別の節を選んでも無言では変わらない） */
    if (t.matches('.cmp-coll-form .cmp-coll-in')) {
      const tg = collTarget();
      COLL.draft.text = t.value;
      if (!COLL.draft.locked && t.value) { COLL.draft.locked = true; COLL.draft.from = tg.from; COLL.draft.to = tg.to; }
      collSyncTarget();
      return;
    }
    mineInput(t);
  });
  /* 入力のポップアップ（#708）の中の入力：確認画面の下書き・訳名欄・貼り付け欄 */
  function mineInput(t) {
    if (mineReviewInput(t)) return;
    if (t.matches('.cmp-mine-label')) { t.dataset.auto = 'off'; mineEdSummary(t.closest('.cmp-mine-ed')); return; }
    if (!t.matches('.cmp-mine-in')) return;
    const ed = t.closest('.cmp-mine-ed');
    if (!ed) return;
    const li = ed && ed.querySelector('.cmp-mine-label');
    if (li && li.dataset.auto !== 'off') {
      const det = mineDetectLabel(t.value);
      if (det && det.name) li.value = det.name;
      else {
        /* #575：アプリのコピーの権利の一文・bible.com の URL・ESV の略号から読めた訳名 */
        const p = det ? null : CD.parseImported(t.value, bookList());
        if (p && p.label) li.value = p.label;
      }
    }
    mineEdSummary(ed);   /* #697：読み取り結果の要約と主ボタンの名前 */
  }
  /* 本文の違い（#545）：範囲内の違いを、データにある読みと本人の一言だけで出す。
     印なし（no_effect）は違いの提示のみ（評価ラベルを付けない）。違いのある節だけに出す。データが読めないときは何も出さない（静寂） */
  /* #729：読みは違いの部分だけ（CD.na28Excerpt：違う語＋前後最小限の文脈、同じ語の長い連続は「…」）。データの長い読みをそのまま出さない。
     無い側（追加・欠落）は「（なし）」 */
  function na28ReadingDd(s) {
    return s ? `<dd class="cmp-gk-l">${esc(s)}</dd>` : '<dd class="cmp-na28-abs">（なし）</dd>';
  }
  function na28ItemHtml(it) {
    const marked = it.judgment === 'affects';
    const ex = CD.na28Excerpt(it);
    const vs = it.verseFrom === it.verseTo ? String(it.verseFrom) : `${it.verseFrom}–${it.verseTo}`;
    return `<li class="cmp-na28-i${marked ? ' is-marked' : ''} app-card app-card--sm${marked ? ' app-card--mark' : ''}" data-v="${it.verseFrom}"><div class="cmp-na28-h"><span class="cmp-na28-v">${esc(S.ref.ch)}:${esc(vs)}</span><span class="cmp-na28-t">${esc(it.diffType)}</span></div>`
      + `<dl class="cmp-na28-r"><dt>SBLGNT</dt>${na28ReadingDd(ex.sbl)}<dt>NA28</dt>${na28ReadingDd(ex.na28)}</dl>`
      + (marked && it.note ? `<p class="cmp-na28-n">${esc(it.note)}</p>` : '') + '</li>';
  }
  /* #969：本文の違いは、SBLGNT の節のすぐ下に小さく常時出す（比較の SBLGNT の行、PC の本文のギリシャ語）。
       節をまたぐ違い（例 22:19-20）は、またぐ各節に出す。違いの無い節には何も付けない。データが読めないときも何も出さない（静寂）
       本文（読む）：違いのある節の番号の横に「*」（#889）。押すとその節の下の注記へ寄せる（naGo）。
       スマホの本文は全節が1つの段落なので注記を差し込まない（2026-12-31 本人の判断）。「*」から比較のその節の注記へ移る */
  async function naMarks(body, unit, gen) {
    const byV = await diffVerses();
    if (gen !== S.gen || !byV || !body.isConnected) return;
    const read = unit === 'read';
    if (!read || (!isMobile() && readNow(colAt(body)) === MAT_GREEK)) {
      for (const [v, list] of byV) {
        const line = body.querySelector(read ? `.cmp-verse[data-v="${v}"] > .cmp-verse-b > .cmp-run-gk` : `.cmp-verse-b > .cmp-gk[data-v="${v}"]`);
        if (line) line.insertAdjacentHTML('afterend', naNoteHtml(v, list));
      }
      naHelpPlace(body);
    }
    if (read) {
      body.querySelectorAll('.cmp-vh[data-v]').forEach((b) => {
        const v = Number(b.dataset.v);
        const n = (byV.get(v) || []).length;
        if (!n || (b.nextElementSibling && b.nextElementSibling.matches('.cmp-vd'))) return;
        b.insertAdjacentHTML('afterend', `<button type="button" class="cmp-vd" data-act="vd-go" data-v="${v}" aria-label="${v}節に本文の違いがあります（${n}件）。注記へ移る" title="本文の違い（${n}件）：注記へ"></button>`);
      });
    }
    const focus = S.naFocus;
    const note = focus != null ? body.querySelector(`.cmp-nan[data-v="${focus}"]`) : null;
    if (note) { S.naFocus = null; requestAnimationFrame(() => naReveal(note)); }
  }
  /* #969：節の下の注記。違いの部分だけ（CD.na28Excerpt）。SBLGNT の読みは上の本文にあるので繰り返さない。
     ただし NA28 に無い（欠落）・NA28 の読みが SBLGNT の読みの一部だけのときは、SBLGNT 側が無いと読めないので対で出す。
     NA28 にだけある語は、置き換えと読み違えないように種類を添える。注記（note）は意味に影響する違いだけ、データのまま */
  function naLineHtml(it) {
    const ex = CD.na28Excerpt(it);
    const words = (x) => x.split(' ').filter((w) => w && w !== '…');
    const a = words(ex.sbl), b = words(ex.na28);
    const pair = !b.length || (a.length > b.length && b.every((w) => a.includes(w)));
    const side = (label, text) => `<span class="cmp-nan-l">${label}：</span>${text ? `<span class="cmp-gk-l" lang="grc">${esc(text)}</span>` : '（なし）'}`;
    const kind = a.length || !b.length ? '' : `（${esc(it.diffType)}）`;
    return (pair ? `${side('SBLGNT', ex.sbl)}<span class="cmp-nan-l"> ／ </span>` : '') + side(`NA28${kind}`, ex.na28)
      + (it.diffType.startsWith('同語') ? `<span class="cmp-nan-l">　${esc(it.diffType)}</span>` : '');
  }
  const naNoteHtml = (v, list) => `<div class="cmp-nan" data-v="${v}" role="note" aria-label="${v}節の本文の違い">${list.map((it) => {
    const marked = it.judgment === 'affects';
    return `<div class="cmp-nan-i${marked ? ' is-marked' : ''}"><p class="cmp-nan-r">${naLineHtml(it)}</p>${marked && it.note ? `<p class="cmp-nan-n">${esc(it.note)}</p>` : ''}</div>`;
  }).join('')}</div>`;
  /* #987：SBLGNT・NA28・「＊」の意味（凍結文）と、表示中の本文がどちらか。ヘルプの印は足さず、注記の中に文で置く。
       比較の面と PC の本文：面ごとに1か所（最初の注記。「*」などで注記へ寄せたら、その注記へ移す）。
       ページ送りの面（スマホ）：1画面に1節なので、どの節の注記にも置く。辞書の面：「本文の違い」の見出しの下 */
  const NA_HELP = '<div class="cmp-nan-help"><p>SBLGNTとNA28は、ギリシャ語本文の校訂版です。＊は、版によって読みが違う箇所を示します。</p><p>表示中の本文はSBLGNTです。</p></div>';
  function naHelpPlace(body) {
    const notes = [...body.querySelectorAll('.cmp-nan')];
    const at = body.classList.contains('cmp-paged') ? notes : notes.slice(0, 1);
    if (body.querySelector('.cmp-nan-help')) return;
    at.forEach((n) => n.insertAdjacentHTML('beforeend', NA_HELP));
  }
  /* #923：辞書の面の「本文の違い」のカード */
  const naBoxHtml = (list) => `<p class="cmp-vd-h">本文の違い<span class="cmp-vd-n">（${list.length}件）</span></p>${NA_HELP}<ol class="cmp-na28">${list.map(na28ItemHtml).join('')}</ol>`;
  /* #969：注記を見える位置へ寄せて、少しの間だけ色を付ける */
  let naTimer = 0;
  function naReveal(note) {
    const sc = note.closest('.cmp-page') || note.closest('.cmp-body');
    if (!sc) return;
    const paged = sc.classList.contains('cmp-page') ? sc.closest('.cmp-body') : null;
    if (paged) goPage(paged, pageOfVerse(paged, Number(note.dataset.v)), false);
    else {   /* #987：説明を、寄せた先の注記へ移す（高さが変わるので、位置を測る前に） */
      const help = sc.querySelector('.cmp-nan-help');
      if (help) note.appendChild(help);
    }
    const r = note.getBoundingClientRect(), br = sc.getBoundingClientRect();
    sc.scrollTop += (r.top - br.top) - sc.clientHeight / 4;
    main.querySelectorAll('.cmp-nan.is-target').forEach((el) => el.classList.remove('is-target'));
    note.classList.add('is-target');
    clearTimeout(naTimer);   /* 続けて押したとき、前の解除で早く消えないように */
    naTimer = setTimeout(() => note.classList.remove('is-target'), 2400);
  }
  const naShown = (v) => [...document.querySelectorAll(`.cmp-root .cmp-nan[data-v="${v}"]`)].find((x) => x.getClientRects().length);
  /* 本文の印・左の面の節番号から、その節の下の注記へ。見えている面に注記が無いとき（訳を読んでいる・スマホの本文）は比較を開く */
  function naGo(v) {
    if (!S.verses.includes(v)) return;
    viewedTrack(viewedVariants(v).then(recordViewed)).catch(() => {});
    selectVerse(v);
    S.naFocus = null;
    if (!isMobile()) {
      const here = naShown(v);
      if (here) { naReveal(here); return; }
    }
    S.naFocus = v;
    if (!shownMats().includes(MAT_GREEK)) showToast('本文の違いは、SBLGNT の節の下に出ます。「比較する翻訳」で SBLGNT を選んでください。');
    if (!isMobile()) {
      openInspector({ tab: 'cmp' });
      const there = naShown(v);
      if (there) { S.naFocus = null; naReveal(there); }
      return;
    }
    if (S.panel === 'cmp') renderPanel(); else setPanel('cmp');   /* #775：1節ずつはパネルの「比較」 */
  }
  /* #901（PC）：選んでいる節が面の外にあるときだけ、見える位置まで寄せる（force＝見えていても先頭へ）。描いている途中の面は、描き終わりに寄せる */
  function revealVerse(body, force) {
    if (!S.selMade || S.selVerse == null || !body) return;
    const it = verseEls(body).find((x) => x.from <= S.selVerse && S.selVerse <= x.to);
    if (!it) return;
    const br = body.getBoundingClientRect(), r = it.el.getBoundingClientRect();
    if (!force && r.bottom > br.top + 24 && r.top < br.bottom - 24) return;
    body.scrollTop += (r.top - br.top) - 8;
  }
  function revealVerses() {
    if (isMobile()) return;
    main.querySelectorAll(':scope > .cmp-pane:is([data-idx="0"], [data-unit="text"], [data-unit="otcmp"]) > .cmp-body').forEach((b) => revealVerse(b));
  }
  /* ───────── 並行箇所と相互参照（「関連」）（キュー #685）─────────
     並行箇所＝同じ出来事・同じ言葉の別の記録（UBS Parallel Passage Database）。開いている範囲に追随する。
     相互参照＝テーマ・言葉・出来事・人物でつながる箇所（OpenBible.info）。選択中の1節に追随する。
       どちらも「関連」（PC は右のタブ、スマホ幅はパネル。旧約の箇所も同じ。#901）に出す。投票の多い順に CompareLinks.XREF_DEFAULT 件＋「もっと見る」。
     境界：並行箇所の注釈に出た箇所は、相互参照の列に重ねて出さず、印（「並行箇所に出ています」）だけを付ける。
     箇所の出し方（箇所名＋本文の冒頭）・行き先（押すとこの画面でその箇所を開き、箇所バーの「← 戻る」で元の箇所へ）は両方で同じ。
     本文の冒頭は口語訳1955（新約・旧約とも）だけ（#895：ギリシャ語と語の対応の印はカードに出さない。ギリシャ語は移った先で読む）。
     データが読めないときは何も出さない（静寂）。データの無い書・節は「ありません」を1行で示す。 */
  const CL = window.CompareLinks || null;
  const LINK_DIRS = { par: '/assets/data/parallels/', xr: '/assets/data/xrefs/' };
  async function linkData(kind, book) {
    if (!CL || !book) return null;
    const idx = await getJson(LINK_DIRS[kind] + '_index.json');
    if (!idx || !Array.isArray(idx.books)) return null;
    if (!idx.books.includes(book)) return { g: {}, v: {} };
    return getJson(LINK_DIRS[kind] + book + '.json');
  }
  const bookNames = () => Object.fromEntries(bookList().map((b) => [b.key, b.name]));
  function placeText(r) {
    const bk = bookList().find((b) => b.key === r.book);
    return `${bk ? bk.name : r.book} ${r.ch}:${r.from}${r.to !== r.from ? '–' + r.to : ''}`;
  }
  /* #771：押すと移る行の右端に付ける矢印 */
  const GO_ICO = ICO('right', 16);
  /* 箇所1つ（並行箇所の注釈・相互参照の列で同じ形）。#771：行の全体（箇所名・本文の冒頭）を1つのボタンにし、右端の矢印で「移る」ことを形で示す。v＝つながりの起点の節（開いている箇所の中） */
  function linkItemHtml(kind, it, names) {
    const lab = CL.displayLabel(it.a, names);
    return `<li class="cmp-link-i app-card app-card--sm${kind === 'parallel' ? ' app-card--mark' : ''}" data-kind="${kind}" data-v="${Number(it.v)}">`
      + `<button type="button" class="cmp-link-go" data-link="go" data-ref="${esc(it.a)}"><span class="cmp-link-head"><span class="cmp-link-l">${kind === 'parallel' ? `<span class="cmp-na28-v">${esc(S.ref.ch)}:${esc(it.v)}</span>` : ''}${esc(lab)}</span>${GO_ICO}</span>`
      + `<span class="cmp-link-t" data-snip="${esc(it.a)}"></span>`
      + '</button></li>';
  }
  /* 本文（口語訳1955。#888：最初の節）を後から埋める */
  async function fillLinkTexts(box, gen) {
    const jobs = [];
    box.querySelectorAll('[data-snip]').forEach((el) => {
      const r = CL.placeOf(el.dataset.snip);
      if (!r) return;
      jobs.push(getJson(trUrl('JA1955', r.book, r.ch)).then((d) => {
        if (gen !== S.gen) return;
        const t = d && d.verses ? d.verses[String(r.from)] : '';
        if (!t) { el.remove(); return; }
        /* #888：切ったとき・範囲の最初の節だけを出すときは、その理由を添える */
        const x = CL.excerpt(t, LINK_TEXT_MAX);
        const many = r.to !== r.from;
        const why = x.cut ? (many ? `${r.from}節の途中まで` : '節の途中まで') : (many ? `${r.from}節のみ` : '');
        el.textContent = x.text + (x.cut ? '…' : '');
        if (why) el.insertAdjacentHTML('beforeend', `<span class="cmp-link-cut">（${esc(why)}）</span>`);
      }));
    });
    await Promise.all(jobs);
  }
  const LINK_TEXT_MAX = 72;   /* #888：これより長い節は途中で切る（従来の 48 字＋記録ボタンの行が空いた分。カードは従来より高くならない） */
  const linkSrc = (t) => `<p class="cmp-link-src">${esc(t)}</p>`;
  /* 中身の HTML（h）と、選択中の節の相互参照の件数（n）。読めないときは null */
  async function xrefInner(gen) {
    const v = S.selVerse;
    const [xd, pd] = await Promise.all([linkData('xr', S.ref.book), linkData('par', S.ref.book)]);
    if (gen !== S.gen || !xd || v == null) return null;
    const list = CL.markDupes(CL.xrefsForVerse(xd, S.ref.ch, v), pd ? CL.parallelsForRange(pd, S.ref) : []);
    const where = `${S.ref.ch}:${v}`;
    if (!list.length) return { n: 0, h: '' };
    const key = `${S.ref.book}.${where}`;
    const all = S.xrefMore === key;
    const shown = all ? list : list.slice(0, CL.XREF_DEFAULT);
    const names = bookNames();
    let h = '<ol class="cmp-link-list">';
    for (const x of shown) {
      const it = { a: x.ref, v };
      if (x.dup) {
        h += `<li class="cmp-link-i is-dup app-card app-card--sm app-card--dashed" data-kind="xref" data-v="${Number(v)}"><button type="button" class="cmp-link-go" data-link="go" data-ref="${esc(x.ref)}"><span class="cmp-link-head"><span class="cmp-link-l">${esc(CL.displayLabel(x.ref, names))}</span><span class="cmp-link-dup">並行箇所</span>${GO_ICO}</span></button></li>`;
      } else h += linkItemHtml('xref', it, names);
    }
    h += '</ol>';
    if (!all && list.length > shown.length) h += `<p class="cmp-link-more-p"><button type="button" class="cmp-btn cmp-link-more app-btn app-btn--sm" data-link="more" data-key="${esc(key)}">もっと見る（残り${list.length - shown.length}件）</button></p>`;
    return { n: list.length, h };
  }
  /* 右の欄の「関連箇所」（#771）：並行箇所（開いている範囲）と相互参照（選択中の節）。
     #896：先頭の1行の切り替え「並行箇所 n件｜相互参照 m件」で、選んだ側の一覧だけを出す（既定は並行箇所。件数は両方見せ、0件の側は押せない）。
     上のタブ（比較｜関連｜辞書）と同じ形にしない。出典は切り替えの外、末尾にまとめる（#888。どちらの側でも両方を出す） */
  const rangeKey = () => `${S.ref.book}.${S.ref.ch}:${S.ref.from}-${S.ref.to}`;
  function relSwitchHtml(n, m, v, k) {
    const b = (side, label, k, name) => `<button type="button" class="cmp-relsw-b" data-link="side" data-side="${side}" aria-label="${esc(name)}"${k ? '' : ' disabled'}>${label} ${k}件</button>`;
    return `<div class="cmp-relsw" role="group" aria-label="関連箇所の切り替え" data-par="${n}" data-xr="${m}" data-bg="${k || 0}">`
      + b('par', '並行箇所', n, `並行箇所 ${n}件`)
      + '<span class="cmp-relsw-sep" aria-hidden="true">｜</span>'
      + b('xr', '相互参照', m, `相互参照 ${m}件（${v}節）`)
      + (k == null ? '' : '<span class="cmp-relsw-sep" aria-hidden="true">｜</span>' + b('bg', '背景と証言', k, `背景と証言 ${k}件`))
      + `<span class="cmp-relsw-v">${esc(v)}節</span></div>`;
  }
  /* 選んだ側を出す。選んだ側が0件のときは、もう一方を出す（選択そのものは変えない） */
  function relSideShow(body) {
    const sw = body.querySelector(':scope > .cmp-relsw');
    if (!sw) return;
    const count = { par: Number(sw.dataset.par), xr: Number(sw.dataset.xr), bg: Number(sw.dataset.bg) };
    const [picked, at] = S.relSide.split('|');
    const side = at === rangeKey() && count[picked] ? picked : ['par', 'xr', 'bg'].find((x) => count[x]) || 'par';
    sw.querySelectorAll('[data-side]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.side === side)));
    sw.querySelector('.cmp-relsw-v').hidden = side !== 'xr';
    body.querySelectorAll(':scope > [data-rel]').forEach((el) => { el.hidden = el.dataset.rel !== side; });
  }
  async function renderXref(body, gen) {
    const v = S.selVerse;
    body.dataset.v = String(v);
    const [pd, r, wd] = await Promise.all([linkData('par', S.ref.book), xrefInner(gen), WIT.load(S.ref)]);
    if (gen !== S.gen || v !== S.selVerse) return;   /* 読み込み中に節が替わった（替わった節の描画が続く） */
    if (!pd && r == null && !(wd && wd.total)) { body.innerHTML = '<p class="cmp-empty">関連箇所を読み込めませんでした。</p>'; return; }
    const items = pd ? CL.parallelsForRange(pd, S.ref) : [];
    const names = bookNames();
    /* #776：スマホ幅で節（語）を選んでいるときは、その節の並行箇所を先に出し、箇所のほかの節の分はその下に分ける
       （#916：折りたたまず同じカードの一覧で出す。#940：こちらの一覧には見出しを付けない。件数は切り替えの行、節はカードで分かる。相互参照の前は #888 のまま） */
    const one = isMobile() && S.selMade;
    body.dataset.made = one ? '1' : '';
    const here = one ? items.filter((it) => Number(it.v) === v) : items;
    const rest = one ? items.filter((it) => Number(it.v) !== v) : [];
    const listHtml = (a) => `<ol class="cmp-link-list">${a.map((it) => linkItemHtml('parallel', it, names)).join('')}</ol>`;
    let h = '';
    /* #987：それぞれの一覧の先頭に、何の一覧かを1行で示す（凍結文。切り替えの側と一緒に出し分ける） */
    const def = (side, text) => `<p class="cmp-rel-def" data-rel="${side}">${text}</p>`;
    if (items.length) h += def('par', '同じ出来事や言葉を伝える箇所');
    /* #896：件数は切り替えの行にある。見出しは、選んだ節の分とほかの節の分が両方あるときの、選んだ節の分にだけ付ける（#940） */
    if (here.length) h += `<section class="cmp-xr cmp-xr-pl" data-rel="par">${rest.length ? `<h3 class="cmp-xr-t">${esc(v)}節の並行箇所（${here.length}件）</h3>` : ''}${listHtml(here)}</section>`;
    if (rest.length) h += `<section class="cmp-xr cmp-xr-rest" data-rel="par">${listHtml(rest)}</section>`;
    if (r && r.n) h += `${def('xr', '関連する箇所への参照')}<section class="cmp-xr cmp-xr-ref" data-rel="xr">${r.h}</section>`;
    if (wd && wd.total) h += `<section class="cmp-xr cmp-wit" data-rel="bg">${WIT.listHtml(wd, witMoreNow(), witHref)}</section>`;
    if (h) h = relSwitchHtml(items.length, r ? r.n : 0, v, wd ? wd.total : null) + h;
    const src = (items.length ? linkSrc(CL.PAR_NOTICE) : '') + (r && r.n ? linkSrc(CL.XREF_NOTICE) : '') + (wd && wd.excerpts ? linkSrc(window.CompareWitness.NOTICE) : '');
    if (src) h += `<div class="cmp-link-srcs">${src}</div>`;
    body.innerHTML = h || NO_LINKS;
    relSideShow(body);
    await fillLinkTexts(body, gen);
  }
  const NO_LINKS = '<p class="cmp-empty">関連箇所はありません。</p>';
  /* 選択中の節が替わったら、相互参照（列・節）を差し替える */
  async function syncXref() {
    const gen = S.gen;
    for (const body of main.querySelectorAll('.cmp-pane[data-unit="xref"] .cmp-body')) {
      if (body.dataset.v !== String(S.selVerse) || (isMobile() && (body.dataset.made || '') !== (S.selMade ? '1' : ''))) await renderXref(body, gen);
    }
  }
  async function linkAction(btn) {
    const act = btn.dataset.link;
    if (act === 'go') { viewedTrack(linkViewed(btn)).catch(() => {}); linkGo(btn.dataset.ref); return; }
    if (act === 'side') {   /* #896：描き直さずに出し分ける。切り替えた一覧は先頭から */
      S.relSide = btn.dataset.side === 'par' ? '' : `${btn.dataset.side}|${rangeKey()}`;
      main.querySelectorAll('.cmp-pane[data-unit="xref"] .cmp-body').forEach((b) => { relSideShow(b); b.scrollTop = 0; });
      return;
    }
    if (act === 'more') {
      S.xrefMore = btn.dataset.key || '';
      main.querySelectorAll('.cmp-pane[data-unit="xref"] .cmp-body').forEach((b) => { b.dataset.v = ''; });
      syncXref();
      return;
    }
  }
  /* ───────── 背景と証言（#948。compare-witness.js）─────────
     「関連」の3つ目の側。1件を押すと全文を開く：PC は「用例」の列（#944。用例の結果・語の詳細と同じ列で、どれか1つだけ）、
     スマホ幅はパネルの「関連」の中身と入れ替わる（「← 戻る」で一覧の同じ位置へ。箇所と選んだ節・語はそのまま）。
     記録は PasteL の引用と同じ行（kind＝pastel。/pastel の「記録する」と同じ形）なので、記録の一覧と書き出し（#935）にそのまま入る。
     同じ抜粋がこの章の記録にあれば「記録済み」（節の違いは問わない。/pastel で記録したものと重ねない）。
     #953：見るのは開いている範囲の記録と、範囲の分からない記録（/pastel の記録はこちら） */
  const WIT = window.CompareWitness.create({ esc, getJson,
    getHistory: (key) => { const A1 = acct(); return A1 && A1.fishgateHistory ? A1.fishgateHistory.get(key) : null; },   /* #986 */
  });
  /* 単独ページ（#927 の形）：同じ箇所の URL に #open=wit&id=（抜粋ID） */
  const witHref = (id) => `${CD.placePath(S.ref, wholeChapterNow())}${wsQuery()}#open=wit&id=${id}`;
  const witMoreNow = () => { const [at, keys] = S.witMore.split('|'); return new Set(at === rangeKey() && keys ? keys.split(',') : []); };
  function witMore(lane) {
    const more = witMoreNow().add(lane);
    S.witMore = `${rangeKey()}|${[...more].join(',')}`;
    main.querySelectorAll('.cmp-pane[data-unit="xref"] .cmp-body').forEach((b) => { b.dataset.v = ''; });
    syncXref();
  }
  const witShown = () => !!S.wit && !S.solo && (isMobile() ? S.panel === 'xref' : !gated && !wordShown());
  const witPane = () => main.querySelector(':scope > .cmp-pane[data-unit="witness"]');
  function witHeadHtml() {
    if (S.solo) return `<header class="cmp-pane-h cmp-word-h">${subjectHtml({ say: '背景と証言', place: placeText(S.ref) })}</header>`;
    if (!isMobile()) return lookHeadHtml('witness');
    return '<header class="cmp-pane-h cmp-word-h"><button type="button" class="app-btn app-btn--sm" data-word="close" title="関連に戻る">← 戻る</button><h2 class="cmp-word-t">背景と証言</h2></header>';
  }
  function buildWitPane(gen = S.gen) {
    const pane = document.createElement('section');
    pane.className = 'cmp-pane';
    pane.dataset.unit = 'witness';
    pane.setAttribute('aria-label', '背景と証言');
    pane.innerHTML = `${witHeadHtml()}<div class="cmp-body" tabindex="-1"></div>`;
    renderUnit('witness', $('.cmp-body', pane), gen);
    return pane;
  }
  async function renderWitness(body, gen) {
    const id = S.wit, data = await WIT.load(S.ref);
    const e = WIT.find(data, id), ja = e ? await WIT.textOf(e) : null;
    if (gen !== S.gen || id !== S.wit) return;
    if (ja == null) { body.innerHTML = failHtml('抜粋を読み込めませんでした。'); return; }
    body.innerHTML = WIT.detailHtml(e, ja);
    await loadCollected();
    witMark();
  }
  /* 全文の下の「記録する」を今の記録に合わせる */
  function witMark() {
    main.querySelectorAll('[data-wit="rec"]').forEach((b) => {
      const done = collReady() && CD.recordsInPlace(COLL.items, placeNow()).some((x) => x.kind === 'pastel' && x.citation === b.dataset.id);   /* #953：範囲ごと */
      b.textContent = done ? '記録済み' : '記録する';
      b.disabled = done || !collReady() || !!b.dataset.busy;
    });
  }
  async function witRecord(btn) {
    const A1 = acct(), key = COLL.key, ref = S.ref;
    if (!A1 || !collReady() || btn.dataset.busy) return;
    const say = (t) => { const m = btn.parentElement.querySelector('.cmp-wit-msg'); if (m) m.textContent = t; };
    btn.dataset.busy = '1'; btn.disabled = true; say('');
    try {
      const e = WIT.find(await WIT.load(ref), btn.dataset.id), ja = e && await WIT.textOf(e);
      /* 記録の節は、抜粋の節のうち開いている範囲の中の最初のもの（範囲の外の節に付くと、この箇所の一覧・書き出しに出ない） */
      const inRange = (v) => (v || []).filter((x) => x >= ref.from && x <= ref.to);
      const hit = ja && [inRange(e.main), inRange(e.verses), e.main].find((v) => v.length);
      const place = placeNow();
      const row = ja && CD.withPlace(CD.pastelRow(ref, Math.min(...hit), e.id, WIT.copyText(e, ja)), place);
      if (!row) throw new Error('no row');
      const have = await A1.collected.listByPlace(row.book, row.chapter);
      if (!CD.recordsInPlace(have, place).some((x) => x.kind === 'pastel' && x.citation === row.citation && !COLL.pendingDel.has(x.id))) {
        const saved = await A1.collected.add(row);
        if (COLL.key === key) COLL.items.push(saved);
        delete btn.dataset.busy;
        collRefresh();
        showToast(`${row.verse}節の引用を記録しました。`, { kind: 'coll', undo: () => collUndoAdd(saved, key) });
        return;
      }
      if (COLL.key === key) await loadCollected(true);   /* 別の画面で記録済みだった */
      delete btn.dataset.busy;
      witMark();
    } catch (err) {
      delete btn.dataset.busy;
      witMark();
      say('記録できませんでした。' + A1.saveFailText(err));
    }
  }
  function openWitness(id) {
    if (isMobile()) {
      const list = PN.el && PN.el.querySelector('.cmp-pane[data-unit="xref"] .cmp-body');
      witBackTop = list ? list.scrollTop : 0;
      S.wit = id;
      renderPanel();
      const b = PN.el.querySelector('[data-word="close"]');
      if (b) b.focus({ preventScroll: true });
      return;
    }
    if (lookOn()) { lookHome(); LKUI.toHome(); S.look = false; }
    if (!S.wit) S.witHid = S.ot && cfg.cols.includes('look');   /* #955：旧約で隠れている「用例」の列を借りた。閉じても並びからは外さない */
    S.wd = null; S.wit = id;
    if (colOf('look')) recols(); else openCol('look');
    colShow('look');
    const p = witPane();
    if (p) $('.cmp-body', p).focus({ preventScroll: true });
  }
  let witBackTop = 0;
  /* スマホ幅：全文の「← 戻る」（PC は列の×） */
  async function closeWitness() {
    const id = S.wit;
    S.wit = null;
    renderPanel();
    const body = PN.el.querySelector('.cmp-pane[data-unit="xref"] .cmp-body');
    if (!body) return;
    await renderXref(body, S.gen);
    body.scrollTop = witBackTop;
    const b = main.querySelector(`[data-wit="open"][data-id="${CSS.escape(id || '')}"]`);
    if (b) b.focus({ preventScroll: true });
  }
  /* #771：戻ったときに元どおりにするもの（選んでいた語・節、右の欄のタブ、スマホの面とパネル） */
  function viewNow() {
    return { sel: tokenKeyOf(selectedToken()), wd: wordShown(), verse: S.selMade ? S.selVerse : null, insp: Object.assign({}, cfg.insp), m: Object.assign({}, cfg.m), coll: S.otColl, rec: S.recView, panel: S.panel };
  }
  function viewBack(w) {
    if (isMobile()) {
      if (cfg.m.lane !== w.m.lane) setConfig({ m: Object.assign({}, cfg.m, { lane: w.m.lane }) }, { rerender: 'all' });
      setPanel(w.panel || null);
    }
    else if (w.rec) openCollected(); else if (colOf(w.insp.tab)) openInspector({ tab: w.insp.tab });
    if (S.ot && isMobile() && w.coll) setOtColl(true);
    anchorBack(w.at);
    if (w.sel) selectTokenKey(w.sel);
    else if (w.verse != null) selectVerse(w.verse);
    if (w.wd && S.selVid) openWord(S.selVid, { focus: false });
  }
  /* 土台の本文を、控えた位置に戻す（読み込み中なら、描いた後に当てる） */
  function anchorBack(at) {
    const body = baseBody();
    if (!at || !body) return;
    if (body.querySelector(':scope > .cmp-loading')) S.anchors = { gen: S.gen, map: { [body.closest('.cmp-pane').dataset.unit]: at } };
    else applyAnchor(body, at);
  }
  /* #777（スマホ幅）：調べた結果から移る前のパネル（条件・結果・プレビュー）と、土台の本文の位置。
     控えは画面の中だけに持つ（再読み込みの後は、履歴の項目に残した探し方で調べ直す） */
  const lkSnaps = new WeakMap();
  const baseBody = () => main.querySelector(':scope > .cmp-pane > .cmp-body');
  const lkqOf = (snap) => ({ q: JSON.parse(JSON.stringify(snap.q)), vid: snap.word.verseId });
  function lookViewNow(snap) {
    const body = baseBody();
    return Object.assign(viewNow(), { pnR: S.pnR, at: body ? captureAnchor(body) : null, lkq: lkqOf(snap) });
  }
  function lookViewBack(b) {
    const w = b.view, snap = lkSnaps.get(b);
    anchorBack(w.at);
    if (w.sel) selectTokenKey(w.sel);
    else if (w.verse != null) selectVerse(w.verse);
    if (snap) LKUI.restore(snap);
    if (S.panel === 'dict') renderPanel(); else setPanel('dict');
    if (w.pnR && S.panel) { S.pnR = w.pnR; panelHeight(w.pnR); }
    if (!snap && w.lkq) LKUI.rerun(w.lkq);
  }
  /* #880：箇所シート・残した箇所・取り込みの知らせ（その箇所を開く）から別の箇所へ移るときの戻り先。
     並行箇所・相互参照と同じ S.linkBack に載せ、前の戻り先は prev でつなぐ。同じ箇所は1つだけ持つ（往復しても溜まらない）。
     移った先と同じ箇所は、移った後に pruneBacks で外す */
  const placeKeyOf = (b) => `${CD.placePath(b.span || b.ref)}|${b.ws || ''}`;
  function dropBacks(b, off) {
    if (!b) return null;
    const prev = dropBacks(b.prev, off);
    if (off(b)) return prev;
    if (prev === (b.prev || null)) return b;
    const c = Object.assign({}, b, { prev });
    if (lkSnaps.has(b)) lkSnaps.set(c, lkSnaps.get(b));
    return c;
  }
  function jumpBack() {
    const here = { ws: S.ws, ref: Object.assign({}, S.ref), span: S.span ? Object.assign({}, S.span) : null };
    const body = baseBody(), key = placeKeyOf(here);
    return Object.assign(here, {
      jump: true, path: placePathNow(), label: placeNameOf(S.span || S.ref),
      view: Object.assign(viewNow(), { at: body ? captureAnchor(body) : null }),
      sb: S.searchBack, sh: S.searchHit, prev: dropBacks(S.linkBack, (b) => placeKeyOf(b) === key),
    });
  }
  /* 今いる箇所と同じ戻り先は外す（調べた結果の戻り先 lk は、箇所を選んで移ったとき（all）だけ） */
  function pruneBacks(all) {
    const key = placeKeyOf({ ws: S.ws, ref: S.ref, span: S.span });
    S.linkBack = dropBacks(S.linkBack, (b) => (all || !b.lk) && placeKeyOf(b) === key);
  }
  /* 箇所を開く（この画面で）。元の箇所を控えて、箇所バーの「← 戻る」で戻れるようにする */
  function linkGo(label) {
    const r = CL && CL.placeOf(label);
    if (!r || !bookList().some((b) => b.key === r.book)) return;
    const back = { ws: S.ws, ref: Object.assign({}, S.ref), span: S.span ? Object.assign({}, S.span) : null, label: placeText(S.ref), view: viewNow() };
    if (S.linkBack && (S.linkBack.lk || lookBacks().some((b) => b.jump))) back.prev = S.linkBack;   /* #739：調べた結果の節から相互参照を開いても、調べ始めた箇所まで戻れる。#880：箇所シートなどで移る前の箇所も同じ */
    navigate(r, { linkBack: back });
  }
  async function linkBackGo() {
    const b = S.linkBack;
    if (!b) return;
    const wd = !isMobile() && wordShown();
    S.linkBack = null;
    S.searchBack = null; S.searchHit = '';
    if (b.ws && WS && WS.get(acct(), b.ws)) S.ws = b.ws;   /* #958：移る前のワークスペースへ */
    if (b.solo) {   /* #927：中身だけのページから本文を開いていた。そのページに戻る */
      S.solo = b.solo;
      if (S.placeOpen) setPlaceSheet(false);
      S.panel = null; S.look = false;
      await navigate(b.ref, {});
      return soloUse({ snap: lkSnaps.get(b), lkq: b.view && b.view.lkq });
    }
    /* #739：前の戻り先（prev）があれば、戻った先でまた使えるように渡す。面（unit）は、開く前に出していた本文のタブに戻す */
    if (b.unit) { textUnitTo(); if (isMobile()) setPanel(null); }
    if (b.span) { S.span = b.span; S.linkBack = b.prev || null; loadSpanCollected(); await navigate(b.ref, { keepSpan: true }); }
    else await navigate(b.ref, { linkBack: b.prev || null, searchBack: b.sb || null, searchHit: b.sh || '' });
    if (b.view && b.view.lkq && isMobile()) lookViewBack(b);
    else if (b.view) viewBack(b.view);
    if (b.sel) { selectTokenKey(b.sel); if (wd && S.selVid) openWord(S.selVid, { focus: false }); }   /* #695：検索へ行く前に選んでいた語を選び直す（語義・記録のタブはそのまま） */
  }

  /* ───────── Greekn 連動（キュー #695・Phase A A3）─────────
     Greekn（/ja/search）は独立の画面のまま、同じタブで行き来する。検索エンジンをこの画面に持ち込まない。
     URL の約束（個人の蓄積は載せない。箇所・語の位置・検索条件の再現に要る分だけ）：
       Greekn → ワークスペース（比較で開く）：/prep/<書>/<章>-<節>?s=<検索結果の URL>&w=<節.語の位置>
         s の中の fg・fgw が元の箇所。fg が無い（Greekn へ直接来た）ときは元の箇所が無く、検索結果へ戻る操作だけを出す。
       #918：ワークスペースから Greekn を開く入口は無い（語の用例は、開いた語の「用例を調べる」）。fg・fgw の付いた以前の URL は、これまでどおり読む。
       元の箇所へ戻る（Greekn・ブラウザの「戻る」）：/prep/<元の箇所>#t=<節.語の位置>（起動の1回だけ読み、その語を選ぶ）
     戻りは二段：比較表示 → 検索結果（箇所バーの「← 検索結果に戻る」）→ 元の箇所（Greekn の「← 戻る」、または箇所バーの「← 元の箇所へ戻る」）。 */
  const SEARCH_URL_RE = /^\/(?:(?:ja|en|es|sv)\/)?search(?:\/[^?#]*)?(?:\?[^#]*)?$/;
  const TOKEN_KEY_RE = /^(\d{1,3})\.(\d{1,3})$/;
  /* トークン → 「節.語の位置」（bible_data の verse・tokenIndex） */
  const tokenKeyOf = (t) => (t && Number(t.verse) >= 1 && Number(t.tokenIndex) >= 1 ? `${Number(t.verse)}.${Number(t.tokenIndex)}` : '');
  function tokenByKey(key) {
    const m = TOKEN_KEY_RE.exec(String(key || ''));
    if (!m || S.ot || !Array.isArray(S.tokens)) return null;
    return S.tokens.find((t) => Number(t.verse) === Number(m[1]) && Number(t.tokenIndex) === Number(m[2])) || null;
  }
  /* 「節.語の位置」の語を選ぶ（範囲にあるときだけ。無ければ何もしない＝静寂） */
  function selectTokenKey(key) {
    const t = tokenByKey(key);
    if (t && S.verses.includes(Number(t.verse))) { selectToken(t.verseId); revealTarget(); }
  }
  const selectedToken = () => (S.selVid && !S.ot ? S.byVid.get(S.selVid) || null : null);
  function searchCtxQuery() {
    if (!S.searchBack) return wsQuery();
    const q = new URLSearchParams();
    q.set('s', S.searchBack);
    if (S.searchHit) q.set('w', S.searchHit);
    return wsQuery(q.toString());
  }
  /* 元の箇所の表示名（「ヨハネの福音書 1:1」「ルカの福音書 1章」「ルカの福音書 1:1–2:3」） */
  function placeNameOf(r) {
    const bk = bookList().find((b) => b.key === r.book);
    const n = bk ? bk.name : r.book;
    if (r.ch2 != null) return `${n} ${r.ch}:${r.from}–${r.ch2}:${r.to2}`;
    if (r.to === Infinity) return `${n} ${r.ch}章`;
    return `${n} ${r.ch}:${r.from}${r.to !== r.from ? '–' + r.to : ''}`;
  }
  /* 起動時の URL から、検索結果から開いたときの文脈を読む。読めないもの（形の違う s、存在しない箇所）は無かったことにする */
  function readSearchCtx() {
    let p;
    try { p = new URLSearchParams(location.search); } catch (_) { return null; }
    const s = p.get('s');
    if (!s || !SEARCH_URL_RE.test(s)) return null;
    const w = TOKEN_KEY_RE.test(p.get('w') || '') ? p.get('w') : '';
    let back = null;
    try {
      const sq = new URL(s, location.origin).searchParams;
      const o = CD.parsePlacePath(sq.get('fg') || '', bookList());
      if (o) {
        const sel = TOKEN_KEY_RE.test(sq.get('fgw') || '') ? sq.get('fgw') : '';
        back = o.ch2 != null
          ? { ref: { book: o.book, ch: o.ch, from: o.from, to: Infinity }, span: { book: o.book, ch: o.ch, from: o.from, ch2: o.ch2, to2: o.to2 }, label: placeNameOf(o), sel }
          : { ref: o, span: null, label: placeNameOf(o), sel };
      }
    } catch (_) { back = null; }
    return { s, w, back };
  }
  const searchCtx = readSearchCtx();
  /* 元の箇所へ戻ったとき（#t=節.語の位置）。起動の1回だけ読む（箇所URLへの書き換えで消える） */
  const tokenHash = /^#t=(\d{1,3}\.\d{1,3})(?:&open=(word|use))?$/.exec(location.hash);
  const expHash = /^#(?:open=export(?:&tr=([A-Z0-9]{1,12}))?|m=export)$/.exec(location.hash);   /* #954。#m=export は前の形のリンク */
  const witHash = /^#open=wit&id=(PL-[A-Za-z0-9]{1,8}-\d{4})$/.exec(location.hash);   /* #948 */
  /* 見出し語・語形・語義（辞書のカードと、#876 の語のメモのシートで同じもの。#924：辞書では語義を先に出す） */
  function cardInfoHtml(c, { senseFirst = false } = {}) {
    let sense;
    if (c.kind === 'sense' && c.sense.multi) {
      /* 複数割り振り：候補の語義をすべて示し、確定ではないことを注記する（どれか1つに決めない） */
      sense = `<div class="cmp-sense is-multi"><p class="cmp-sense-note">${esc(CD.SENSE_CANDIDATES_NOTE)}</p>`
        + c.sense.candidates.map((x) => `<div class="cmp-sense-c" data-sense="${esc(x.id)}"><span class="cmp-badge is-cand">語義 ${esc(x.id)}</span><b class="cmp-sense-l">${esc(x.label)}</b><p class="cmp-sense-d">${esc(x.def)}</p></div>`).join('')
        + '</div>';
    } else if (c.kind === 'sense') {
      sense = `<div class="cmp-sense"><span class="cmp-badge">語義 ${esc(c.sense.id)}</span><b class="cmp-sense-l">${esc(c.sense.label)}</b><p class="cmp-sense-d">${esc(c.sense.def)}</p></div>`;
    } else if (c.kind === 'proper') {
      sense = `<div class="cmp-fb"><span class="cmp-badge is-fb">固有名詞</span>${c.proper && c.proper.length ? c.proper.map((x) => `<span class="cmp-fb-id">${esc(x)}</span>`).join('') : ''}<span class="cmp-fb-g">${esc(c.gloss)}</span></div>`;
    } else {
      sense = `<div class="cmp-fb"><span class="cmp-badge is-fb">語義の記載なし</span><span class="cmp-fb-g">${esc(c.gloss)}</span></div>`;
    }
    const form = `<dl class="cmp-card-m"><dt>見出し語</dt><dd><span class="cmp-gk-l">${esc(c.lemma)}</span>（${esc(c.strong)}）</dd>${c.morphText ? `<dt>語形</dt><dd>${esc(c.morphText)}</dd>` : ''}</dl>`;
    return senseFirst ? sense + form : form + sense;
  }
  /* #899：スマホ幅の辞書は、語の塊（ギリシャ語・短い日本語訳）を本文順に並べる（インターリニア風）。
     短い訳は採用済みの bible_data.japanese だけ。無い語は空のまま（英語の gloss へは落とさない）。番号・読みは出さない。
     #924：文法情報は並びに出さず、開いた中の「語形」にだけ出す。語を押すと、その語の情報が並びに重なって出る（placeDock。PC はその語のある行の下に開く。#930）。
     もう一度押すか「×」で閉じ、別の語を押すと切り替わる。
     全角の括弧は半分が空白なので、端に来るときはその分を詰める（is-op・is-cl。「［冠詞］」が字下げに見えないように） */
  const brk = (s) => `${/^[［（「『〔【]/.test(s) ? ' is-op' : ''}${/[］）」』〕】]$/.test(s) ? ' is-cl' : ''}`;
  const blockSumHtml = (c) => {
    const t = S.byVid.get(c.vid), s = String((t && t.japanese) || '');
    return `<span class="cmp-card-ja${brk(s)}">${esc(s)}</span>`;
  };
  /* #930：PC の語の並びもスマホ幅と同じ形（枠の無い塊を文の流れに並べる） */
  function cardHtml(c) {
    return `<li class="cmp-card is-${c.kind} app-card app-card--sm${c.kind === 'sense' ? ' app-card--mark' : ''}" data-vid="${esc(c.vid)}" data-token-card="${esc(c.tokenId)}">
      <button type="button" class="cmp-card-h" aria-expanded="false"><span class="cmp-card-gk">${esc(c.text)}</span>${blockSumHtml(c)}</button>
      <div class="cmp-card-b"><div class="cmp-card-i">${cardInfoHtml(c, { senseFirst: true })}</div><div class="cmp-card-a">${LKUI.entryHtml(c.vid)}${wordEntryHtml(c.vid)}</div><button type="button" class="cmp-card-x app-btn app-btn--sm app-btn--ghost app-btn--icon" aria-label="${esc(c.text)}の情報を閉じる">${ICO('close', 18)}</button></div></li>`;
  }

  /* ───────── 語の詳細（#922）─────────
     開いた語の「もう少し見る」1つから開く。辞書のタブから外した6項目（構文の候補／著者ごと／一緒に出る語／役割ごと（中に「構文候補」）／
     意味の分類）を、その語のぶんだけ順に並べる。無料の語ページ（/ja/word/…）へは出ない。語義と語形は辞書のカードにあるので重ねない。
       ・PC：「用例」の列に出す（#944）。別の語を選ぶと、その語に替わる。列の「×」で閉じる。
       ・スマホ幅：パネルの「辞書」の中身と入れ替わって出る。「← 戻る」で、開いていた語と位置のまま辞書へ戻る。
     どちらも箇所を移ると閉じる（調べた結果との行き来では、出したまま語だけ替わる）。 */
  /* 開いた語の2つの入口（用例を調べる・もう少し見る）。行き先の URL は同じ画面の同じ箇所で、
     #t=（節.語の位置）で語を選び、&open= で語の詳細（word）か用例の結果（use）だけのページになる（#927、renderSolo）。
     #930・#944（PC）：開き方を選べる。ボタン本体＝この画面の「用例」の列（openEntry）、右端の ↗ と、本体の Cmd/Ctrl クリック＝新しいタブ。
     スマホ幅はボタン全体が新しいタブ（#923 のまま） */
  const entryLinkHtml = (vid, open, attr, icon, label) => {
    const t = S.byVid.get(vid);
    const href = `${CD.placePath(S.ref, wholeChapterNow())}${wsQuery()}#t=${tokenKeyOf(t)}&open=${open}`;
    if (!isMobile()) {
      return `<span class="cmp-entry"><a class="cmp-btn app-btn app-btn--sm app-btn--ghost" ${attr} data-entry="${open}" data-vid="${esc(vid)}" href="${esc(href)}">${ICO(icon, 16)}<span>${label}</span></a>`
        + `<a class="cmp-btn app-btn app-btn--sm app-btn--ghost app-btn--icon" data-entry-tab="${open}" href="${esc(href)}" target="_blank" rel="noopener" aria-label="${label}（新しいタブで開く）" title="新しいタブで開く"><span class="cmp-ext" aria-hidden="true">↗</span></a></span>`;
    }
    return `<a class="cmp-btn app-btn app-btn--sm app-btn--ghost" ${attr} data-vid="${esc(vid)}" href="${esc(href)}" target="_blank" rel="noopener" aria-label="${label}（新しいタブで開く）">${ICO(icon, 16)}<span>${label}</span><span class="cmp-ext" aria-hidden="true">↗</span></a>`;
  };
  const wordEntryHtml = (vid) => entryLinkHtml(vid, 'word', 'data-word="open"', 'sense', 'もう少し見る');
  /* ───────── 中身だけのページ（#927）─────────
     2つの入口から新しいタブで開いた先。箇所の帯・本文・左右の面・スマホのパネルと下部ナビは作らず、語の詳細か用例の結果だけを1枚で出す。
     中身は元の画面と同じ部品（renderWord／compare-lookup.js の #cmp-lookup）。閉じる先・戻る先の辞書が無いので「×」「← 戻る」は置かない。
     #961：ホーム画面から開いたときはブラウザの戻るボタンが無いので、4種（語の詳細・用例・背景と証言・書き出す）とも先頭に「← ワークスペースへ」を1つだけ置く（soloBack）。
     構成（cfg）は読むだけで変えない。再読み込みしても同じページになるよう、URL の #t=…&open=… は残す（soloHash）。
     用例の節を本文で開いたとき（env.open）だけ、ふつうの画面に替わる。その「← 戻る」でこのページに戻る（linkBackGo） */
  const soloHash = () => (!S.solo ? '' : S.solo.kind === 'export' ? exportHash(S.solo.key) : S.solo.kind === 'wit' ? `#open=wit&id=${S.solo.key}` : `#t=${S.solo.key}&open=${S.solo.kind}`);
  /* 開いた範囲にその語があるか確かめて選ぶ。無ければ、ふつうの画面で開く */
  function soloPick() {
    if (!S.solo || S.solo.kind === 'export') return;
    if (S.solo.kind === 'wit') { S.wit = S.solo.key; return; }   /* #948：抜粋は箇所の全体に当たるので、語は選ばない */
    const t = tokenByKey(S.solo.key);
    if (!t || !S.verses.includes(Number(t.verse))) { S.solo = null; return; }
    S.selVid = t.verseId; S.selVerse = Number(t.verse); S.selMade = true;
    S.wd = S.solo.kind === 'word' ? t.verseId : null;
  }
  /* #961：行き先は履歴でなく、いまの URL から決める（新しいタブ・再読み込み・直接開いたときも同じ所へ行く）：
     その箇所の、同じワークスペース（?ws=）。語の詳細・用例は、その語を選んだ状態で開く */
  const soloBackUrl = () => placePathNow() + wsQuery() + (S.solo.kind === 'word' || S.solo.kind === 'use' ? `#t=${S.solo.key}` : '');
  function soloBack(on) {
    const el = $('#cmp-soloback');
    el.hidden = !on;
    el.innerHTML = on ? `<a class="app-btn app-btn--sm" data-solo-back href="${esc(soloBackUrl())}">← ワークスペースへ</a>` : '';
  }
  $('#cmp-soloback').addEventListener('click', (e) => {
    const a = e.target.closest('[data-solo-back]');
    if (!a || !S.solo) return;
    a.href = soloBackUrl();
    hideToast('coll');   /* 消したつもりの記録（取り消し待ち）を確定してから離れる */
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    history.replaceState(null, '', a.href);   /* 違うのは # の後ろだけなので、読み込み直して作業台にする */
    location.reload();
  });
  function renderSolo(gen) {
    const use = S.solo.kind === 'use';
    soloBack(true);
    if (S.solo.kind === 'export' && $('#cmp-export')) return;   /* #954：画面の幅が替わっても、選んでいる途中の一覧は描き直さない */
    panelOff();
    main.innerHTML = '';
    main.className = 'cmp-main';
    main.style.cssText = '';
    root.classList.toggle('cmp-fs-0', cfg.font === 0);
    root.classList.toggle('cmp-fs-2', cfg.font === 2);
    $('#cmp-mnav').innerHTML = '';
    if (S.solo.kind === 'wit') {
      document.title = `背景と証言（${placeText(S.ref)}）｜FishGate`;
      main.appendChild(buildWitPane());
      syncLook();
      return;
    }
    if (S.solo.kind === 'export') { openExport(); return; }
    const t = selectedToken();
    document.title = `${t.lemma || t.text}：${use ? '用例' : '語の詳細'}（${placeText({ book: S.ref.book, ch: S.ref.ch, from: Number(t.verse), to: Number(t.verse) })}）｜FishGate`;
    if (use) main.innerHTML = '<p class="cmp-loading" role="status">調べています…</p>';   /* 結果が出るまで（出たら CSS で隠れる） */
    else main.appendChild(buildWordPane(gen));
    syncLook();
  }
  /* 用例の結果を出す。戻ってきたときは、離れる前の条件と結果のまま（snap・lkq）。何も残っていなければ、その語の最初の質問（#946） */
  async function soloUse({ snap = null, lkq = null } = {}) {
    if (!S.solo || S.solo.kind !== 'use' || !S.selVid || gated) return;
    if (snap) LKUI.restore(snap);
    if (LKUI.isOpen()) { S.look = true; syncLook(); return; }
    if (lkq) await LKUI.rerun(lkq); else await LKUI.runToken(S.selVid);
    if (S.solo && !S.look) main.innerHTML = failHtml('用例を表示できませんでした。ページを再読み込みしてください。');
  }
  /* 入口の行き先を同じ画面の中で開く：その語を選び、語の詳細か用例の結果を開く。PC は「用例」の列で、入口の本体を押したときに呼ぶ（#930・#944）。
     スマホ幅はパネルの辞書と入れ替わる形で、検証用の窓口（window.__compare）だけが呼ぶ */
  function openEntry(vid, open) {
    if (gated || S.ot || !S.byVid.has(vid)) return;
    if (S.selVid !== vid) selectToken(vid);
    if (isMobile()) { if (S.panel !== 'dict') openDictPanel(vid); }
    if (open === 'word') openWord(vid); else lookUI().runToken(vid);
  }
  /* ───────── PC の「用例」の列（#922・#930・#944）─────────
     用例の結果・条件の質問（調べる）か、語の詳細の、どちらか1つが入る。もう一方の入口・別の語から開き直すと、同じ列の中身が替わる（列は増えない）。
     まだ列が無ければ、入口を押したときに足す（openCol）。どちらも開いていないときは、使い方の1行だけを出す。
     語の詳細は本文で選んだ語を追いかける（followWord）。用例は、変えた条件が消えないよう、入口から開き直すまでそのまま残す */
  const lookPane = () => colPane('look');
  const lookOn = () => !isMobile() && !S.solo && !gated && !!S.ref && !S.ot && !wordShown() && !witShown() && LKUI.isOpen();
  /* 帯はほかの列と同じ形（アイコン＋中身の名前＋×で1つのタブ、その右に＋。#955）。語と節は、中身の側にある（#941）。
     kind＝中身（'lookup'｜'word'｜'witness'。#948） */
  const LOOK_HEAD = { lookup: ['search', '用例'], word: ['sense', '語の詳細'], witness: ['layers', '背景と証言'] };
  function lookHeadHtml(kind, c = 'look') {
    const [ico, label] = LOOK_HEAD[kind];
    return `<header class="cmp-pane-h cmp-insp-h"><div class="cmp-insp-1"><div class="cmp-itabs">${ctabHtml(c, `<h2 class="cmp-itab on">${ICO(ico, 16)}<span>${label}</span></h2>`, true, true, label)}</div>${colEndHtml(c)}</div></header>`;
  }
  function buildLookPane(gen, c = 'look') {
    if (c === 'look' && wordShown()) return buildWordPane(gen);
    if (c === 'look' && witShown()) return buildWitPane(gen);
    const pane = document.createElement('section');
    pane.className = 'cmp-pane';
    pane.dataset.unit = 'lookup';
    pane.setAttribute('aria-label', '用例');
    pane.innerHTML = lookHeadHtml('lookup', c);
    if (c === 'look' ? lookOn() : xLookOn(c)) pane.appendChild(c === 'look' ? lookEl : xLook(c).el);
    else pane.insertAdjacentHTML('beforeend', '<div class="cmp-body" tabindex="-1"><p class="cmp-empty">辞書で語を開いて「用例を調べる」か「もう少し見る」を押すと、ここに出ます。</p></div>');
    return pane;
  }
  /* 用例の列を、いまの状態（LKUI.isOpen）に合わせる */
  function syncFour() {
    if (isMobile() || S.solo) return;
    if (!gated && S.ref && !S.ot && LKUI.isOpen()) { S.wd = null; S.wit = null; }   /* 用例を開いたら、語の詳細・背景と証言と替わる */
    const on = lookOn(), was = lookEl.parentElement === lookPane() && !!lookPane();
    if (on !== was) {
      const at = document.activeElement;
      if (on && !colOf('look')) openCol('look'); else recols();
      if (on) colShow('look');
      if (on && at && at.closest && at.closest('[data-entry]')) { lookEl.tabIndex = -1; lookEl.focus({ preventScroll: true }); }
    }
    S.look = on;
    syncLook();
  }
  const wordToken = () => (S.wd && !S.ot ? S.byVid.get(S.wd) || null : null);
  const wordShown = () => !!wordToken() && (!isMobile() || S.wd === S.selVid);
  const wordPane = () => main.querySelector(':scope > .cmp-pane[data-unit="word"]');   /* PC の「用例」の列 */
  /* #928：中身だけのページの先頭。見出し語 → 語義（sense は HTML）→ 出発点の箇所。語が決まらない探し方では、条件の文（say）を見出しにする */
  const subjectHtml = ({ lemma, say = '', sense = '', place }) => `<div class="cmp-subj"><h2 class="cmp-word-t${lemma ? '' : ' is-say'}">${lemma ? `<span lang="grc">${esc(lemma)}</span>` : esc(say)}</h2><p class="cmp-subj-s"${sense ? '' : ' hidden'}>${sense}</p><p class="cmp-subj-p">${esc(place)}</p></div>`;
  /* その語の語義の名前。候補が複数なら全部を並べる（1つに決めない）。割り当てが無い・読めないときは空 */
  async function wordSenseHtml(t) {
    const [senseMap, alias] = await Promise.all([dictData.senseMap(), dictData.alias()]);
    await ensureLemmas(CD.lemmaStrongsFor([t], senseMap, alias));
    return CD.expandCandidates(CD.buildCards([t], { senseMap, alias, lemmaOf: (s) => _lemmaDone.get(s) || null }).filter((c) => c.kind === 'sense'))
      .map((c) => `<span>${esc(c.sense.label)}${c.sense.candidate ? `<span class="cmp-badge is-cand" title="${esc(CD.SENSE_CANDIDATES_NOTE)}">候補</span>` : ''}</span>`).join('');
  }
  function wordHeadHtml() {
    const t = wordToken();
    const name = `<h2 class="cmp-word-t"><span lang="grc">${esc(t.lemma || t.text)}</span> <span class="cmp-word-p">${Number(S.ref.ch)}:${Number(t.verse)}</span></h2>`;
    if (S.solo) return `<header class="cmp-pane-h cmp-word-h">${subjectHtml({ lemma: t.lemma || t.text, place: placeText({ book: S.ref.book, ch: S.ref.ch, from: Number(t.verse), to: Number(t.verse) }) })}</header>`;   /* #927・#928。語義は renderWord が入れる */
    if (!isMobile()) return lookHeadHtml('word');
    return `<header class="cmp-pane-h cmp-word-h"><button type="button" class="app-btn app-btn--sm" data-word="close" title="辞書に戻る">← 戻る</button>${name}</header>`;
  }
  function buildWordPane(gen = S.gen) {
    const pane = document.createElement('section');
    pane.className = 'cmp-pane';
    pane.dataset.unit = 'word';
    pane.setAttribute('aria-label', '語の詳細');
    pane.innerHTML = `${wordHeadHtml()}<div class="cmp-body" tabindex="-1"></div>`;
    renderUnit('word', $('.cmp-body', pane), gen);
    return pane;
  }
  function openWord(vid, { focus = true } = {}) {
    if (S.ot || !S.byVid.has(vid)) return;
    if (isMobile()) {
      S.wd = vid;
      renderPanel();
      const b = focus && PN.el.querySelector('[data-word="close"]');
      if (b) b.focus({ preventScroll: true });
      return;
    }
    if (S.wd !== vid || !wordPane()) {
      if (lookOn()) { lookHome(); LKUI.toHome(); S.look = false; }   /* #930：同じ列の中身を替える */
      S.wd = vid; S.wit = null;
      if (colOf('look')) recols(); else openCol('look');
    }
    colShow('look');
    if (focus) $('.cmp-body', wordPane()).focus({ preventScroll: true });
  }
  /* スマホ幅：語の詳細の「← 戻る」（PC は列の×） */
  function closeWord() {
    S.wd = null;
    renderPanel();
    const b = PN.el.querySelector('[data-pn="dict"]');
    if (b) b.focus({ preventScroll: true });
  }
  /* PC：選んでいる語が替わったら、出してある語の詳細もその語にする（節だけを選んだとき・語を閉じたときは、そのまま） */
  function followWord() {
    if (isMobile() || !S.selVid || S.selVid === S.wd || !wordPane()) return;
    openWord(S.selVid, { focus: false });
  }

  const WORD_FACES = [['author', '著者ごと', (t) => authorFace(t)], ['cooc', '一緒に出る語', (t) => coocFace(t)], ['syntax', '役割ごと', (t) => syntaxFace(t)], ['domains', '意味の分類', (t) => domainsFace(t)]];
  const _wordMemo = new Map();   /* 書.章:verseId → HTML（全部を読み込めたものだけ） */
  async function wordFacesHtml(t) {
    let complete = true;
    const sec = (id, title, inner, all) => `<section class="cmp-use-s" data-use="${id}"><h3 class="cmp-use-t">${esc(title)}${all ? `<span class="cmp-use-all">${esc(all.label)} ${all.n}</span>` : ''}</h3>${inner}</section>`;
    const parts = await Promise.all([
      grammarHtml(t).catch((e) => { console.error(e); return null; }).then((h) => {
        if (h !== null) return h;
        complete = false;
        return sec('grammar', '構文の候補', FACE_FAIL().miss);
      }),
      ...WORD_FACES.map(async ([id, title, face]) => {
        let f;
        try { f = await face(t); } catch (e) { console.error(e); f = FACE_FAIL(); }
        if (f.miss) { complete = false; return sec(id, title, f.miss); }
        if (!f.items.length) return '';
        return (all) => sec(id, title, (f.note ? `<p class="cmp-use-n">${f.note}</p>` : '') + `<ol class="cmp-acards">${f.items.join('')}</ol>` + (f.credit || ''), all(f.all));
      }),
    ]);
    /* #928（中身だけのページ）：用例の総数は節の見出しに1回。直前に出した数と同じなら繰り返さない */
    let last = '';
    const all = (a) => { if (!S.solo || !a || a.n === last) return null; last = a.n; return a; };
    return { html: parts.map((p) => (typeof p === 'function' ? p(all) : p)).join(''), complete };
  }
  async function renderWord(body) {
    const t = wordToken();
    if (!t) return;
    const key = `${S.solo ? 'solo ' : ''}${S.ref.book}.${S.ref.ch}:${t.verseId}`;
    if (S.solo) {   /* #928：見出し語の下の語義。読めなければ出さないだけ */
      const s = $('.cmp-subj-s', body.parentElement);
      wordSenseHtml(t).then((x) => { if (x && s && s.isConnected) { s.innerHTML = x; s.hidden = false; } }).catch((e) => console.error(e));
    }
    let h = _wordMemo.get(key);
    if (h === undefined) {
      const r = await wordFacesHtml(t);
      if (!body.isConnected) return;   /* 読み込み中に、ほかの語・箇所へ替わった */
      h = r.html;
      if (r.complete) _wordMemo.set(key, h);
    }
    body.dataset.v = t.verseId;
    body.innerHTML = h ? `<div class="cmp-use">${h}</div>` : '<p class="cmp-empty">この語について、ここに出せる情報はありません。</p>';
  }

  /* ───────── 構文の候補（#574）─────────
     語の詳細（#922。以前は辞書のカードの中）に、その語に立つ構文候補と判断軸を出す。判定はしない（決めるのは読者）。
     候補は構文パターンの分布の候補層と同じもの（SyntaxAnalyzer を同じ入力・同じ表示基準で呼ぶ。検出・確度には触らない）。
     中身：候補の一覧（レジストリの label_ja、確度の高い順・同点はレジストリの優先度順）と候補ごとの Wallace 参照（wallace_ref。本文は載せない）、
     対応表（grammar-axes.json）で判断ポイントに当たる候補があるときだけ、その点の判断軸テキスト（確定文のまま）、
     「確定した用法ではありません」の注記。確度の数字は出さない。候補が1つも無い語では節ごと出さない（従来どおり）。
     レジストリと軸データは、語の詳細を初めて開いたときにだけ取得する（既定の表示では取得しない）。 */
  const GC_NOTE = 'ルール判定による候補です。確定した用法ではありません。';
  let _gcSa = null;
  function gcAnalyzer(reg) {
    if (_gcSa) return _gcSa;
    const Cls = window.SyntaxAnalyzer || (window.App && window.App.syntax && window.App.syntax.Analyzer);
    if (!Cls || !reg) return null;
    try { _gcSa = new Cls(reg); } catch (_) { _gcSa = null; }
    return _gcSa;
  }
  /* エンジンのデバッグ出力を黙らせて analyze する（構文パターンの分布の生成と同じ）。例外は候補なし（静寂） */
  function gcAnalyze(sa, t) {
    const words = versesTokens(Number(t.verse));
    const i = words.indexOf(t);
    if (i < 0) return null;
    const c = console, keep = [c.log, c.warn, c.info, c.debug];
    c.log = c.warn = c.info = c.debug = () => {};
    try { return sa.analyze({ target: t, tokens: words, targetIdx: i }); } catch (_) { return null; } finally { [c.log, c.warn, c.info, c.debug] = keep; }
  }
  function gcHtml(cands, axes) {
    let h = `<section class="cmp-gc" aria-label="構文の候補"><div class="cmp-gc-h">構文の候補<span class="cmp-syn-tag">候補</span></div><p class="cmp-gc-note">${esc(GC_NOTE)}</p>`;
    h += '<ul class="cmp-gc-list">' + cands.map((c) => `<li class="cmp-gc-c" data-id="${esc(c.id)}"><span class="cmp-gc-l">${esc(c.label)}</span>${c.wallaceRef ? `<span class="cmp-gc-ref">Wallace ${esc(c.wallaceRef)}</span>` : ''}</li>`).join('') + '</ul>';
    for (const p of CD.grammarAxesFor(cands, axes)) {
      h += `<div class="cmp-gc-axis" data-axis="${esc(p.key)}"><div class="cmp-gc-at">判断軸：${esc(p.title)}</div>${p.paragraphs.map((x) => `<p class="cmp-gc-ap">${esc(x)}</p>`).join('')}</div>`;
    }
    return h + '</section>';
  }
  /* 語 t の構文の候補の HTML（候補が無ければ ''）。データを読めなければ null */
  async function grammarHtml(t) {
    const [reg, axes] = await Promise.all([dictData.registry(), dictData.axes()]);
    const sa = gcAnalyzer(reg);
    if (!sa || !axes) return null;
    const cands = CD.grammarCandidates(gcAnalyze(sa, t), CD.registryIndex(reg));
    return cands.length ? gcHtml(cands, axes) : '';
  }

  /* ───────── 枠1「集めたもの」（キュー #589。アカウント基盤の仕様 §5 枠1・最小形A）─────────
     集める：辞書のカードの「集める」（語カード）と、この面の欄（自分のメモ・自分の訳文）。保存先はアカウント（Account.collected →
       collected_items）。/prep はログインが必要なので、ここではいつもログイン中。保存先の切り替え（端末内／アカウント）は設定同期の
       ためのもので、集めたものには効かない（集めたものに端末内の置き場は無い）。
     保存する中身：語カードはポインタだけ（見出し語・Strong 番号・語義番号・箇所。CompareData.wordCardPointer）。聖書の本文・訳文・
       語義の定義は保存しない。語義の名前は表示のたびに今の辞書（lemmas/<Strong>.json）から引き直す。メモ・自分の訳文は本人が書いたもの。
     束ね方：箇所（書・章・節の範囲）。取得は章ごとに1回（listByPlace）で、表示は開いている範囲と節が重なるもの（CompareData.collectedForRange）。
       #953：記録は作ったときに開いていた範囲（placeNow）を持ち、その範囲の一覧・件数・印・書き出しにだけ出る。範囲の分からない記録（以前の記録など）は
       どの範囲でも出る。同じ章のほかの記録は、一覧の終わりの畳み（collOthers）から見られる。「記録済み」かどうかも範囲ごと（CompareData.recordsInPlace）。
       同じ箇所を開き直すと、箇所バーの「集めたもの」に件数が出て、この面（置いてあれば）に戻ってくる。
     「自分の訳文」レーン（#550。貼った訳文を端末内だけに置く）とは別のもの。あのレーンは「どこにも送信されません」と約束しているので、
       中身をアカウントへ移すことはしない（移行なし）。この面の注記でそのことを断る。
     失敗の扱い：読み込めない・保存できないときは、その旨を出すだけ（画面の他の面は止めない）。 */
  const COLL = { key: null, items: [], state: 'idle', gen: 0, editing: null, draft: { text: '', locked: false, from: null, to: null }, pendingDel: new Map(), out: '' };   /* out（#953）：「この章のほかの記録」を開いている範囲（placeKey） */   /* pendingDel（#664）：取り消しを待っている削除（id → { x, idx, key }） */   /* state：idle｜loading｜ready｜error */
  const _dictCards = new Map();   /* 辞書の面に出しているカード（verseId → カード）。「集める」のポインタを作るため */
  const acct = () => window.Account || null;
  const collKey = () => (S.ref ? `${S.ref.book}.${S.ref.ch}` : null);
  const collReady = () => COLL.state === 'ready' && COLL.key === collKey();
  /* #953：いま開いている範囲（記録に付ける・照らし合わせる）。章全体は終わりの節を持たない形にする */
  const withWs = (p) => (p && S.ws ? Object.assign(p, { workspace_id: S.ws }) : p);   /* #958：作ったワークスペースの番号も */
  const placeNow = () => (S.ref ? withWs(CD.recordPlace(S.ref, wholeChapterNow())) : null);
  const placeKey = () => { const p = placeNow(); return p ? `${p.book}.${p.chapter}.${p.place_from}-${p.place_to == null ? '' : p.place_to}|${p.workspace_id || ''}` : ''; };
  const collInRange = () => (collReady() ? CD.collectedForRange(COLL.items, S.ref, placeNow()) : []);
  async function loadCollected(force) {
    const A1 = acct();
    const key = collKey();
    if (!A1 || !A1.user() || !S.ref) { COLL.key = key; COLL.items = []; COLL.state = 'idle'; return; }
    if (!force && COLL.key === key && (COLL.state === 'ready' || COLL.state === 'loading')) return;
    const g = ++COLL.gen;
    COLL.key = key; COLL.items = []; COLL.state = 'loading'; COLL.editing = null;
    COLL.draft = { text: '', locked: false, from: null, to: null };   /* 別の章を開いたら書きかけは持ち越さない */
    try {
      const rows = await A1.collected.listByPlace(S.ref.book, S.ref.ch);
      if (g !== COLL.gen) return;
      /* #664：取り消しを待っている削除（まだサーバーにある行）は、一覧に戻さない */
      COLL.items = Array.isArray(rows) ? rows.filter((x) => !COLL.pendingDel.has(x.id)) : [];
      COLL.state = 'ready';
    } catch (_) {
      if (g !== COLL.gen) return;
      COLL.state = 'error';
    }
    collRefresh();
  }
  /* 読み込み・追加・削除のあとで、バーの件数・カードのボタン・「集めたもの」の面を今の状態にそろえる */
  function collRefresh(msg) {
    renderSide();        /* #901：左の面の件数 */
    markRecVerses();     /* #901：中央の、記録のある節の印 */
    xLookEach((ui) => ui.markRecords());
    LKUI.markRecords();   /* #739：調べた結果の行の「＋ 記録する」 */
    if (isMobile() && !gated && S.ref) renderMobileNav();   /* #646：下部ナビの「集めたもの」の件数 */
    main.querySelectorAll('.cmp-pane[data-unit="collected"] .cmp-body').forEach((body) => renderCollected(body, S.gen, msg));
    if (S.span) renderSpan();
    syncPanelRec();   /* #776：「メモ」の対象 */
    witMark();        /* #948：全文の下の「記録する」 */
    syncMemoFab();    /* #876：下端のメモのボタン */
  }
  /* #720：旧約の「記録」の面への切り替え（スマホ幅。保存しない状態） */
  function setOtColl(on) {
    if (!S.ot || S.otColl === !!on) return;
    S.otColl = !!on;
    renderBar();
    renderLayout();
  }
  /* 記録の一覧を出す。PC はタブの列に一時の表示として開き、「← 戻る」かタブで元へ戻る（#901） */
  function openCollected() {
    if (isMobile()) { if (S.ot) setOtColl(true); else if (visibleUnits()[0] !== 'collected') setPaneUnit(0, 'collected'); return; }
    if (S.recView && recCol()) return;
    S.recView = true;
    if (recCol()) recols(); else openCol(cfg.insp.tab === 'dict' ? 'cmp' : cfg.insp.tab);
    colShow(recCol());
  }
  function collVerseOpts(sel) { return S.verses.map((v) => `<option value="${v}"${v === sel ? ' selected' : ''}>${v}</option>`).join(''); }
  const COLL_NOTES = [
    '語カードは、見出し語・Strong 番号・語義番号・箇所と、自分で書いたメモだけを保存します。聖書の本文や訳文は保存しません。語義の名前は、表示のたびに辞書から引きます。',
  ];
  /* #771：保存先は、保存ボタンの横の1行だけに出す（本人決定。#661 の凍結文言3行の常時表示をやめた。
     自分の訳文＝この端末だけ、メモ・語カード＝アカウント、という区別は変えない） */
  const COLL_DEST_MEMO = 'アカウントに保存';   /* 入力シート（#740）はメモだけなので、自分の訳文には触れない */
  const COLL_DEST = 'アカウントに保存（手元の訳はこの端末だけ）';
  /* #662：書きかけメモの対象範囲。
       ・書き始める前：選択中の節（利用者が選んでいなければ、いま開いている箇所全体）に追随する。
       ・書き始めた後（または手で範囲を触った後）：固定（draft.locked）。別の節を選んでも無言では変えない。変えるのは「N節に変える」を押したときだけ。 */
  const collRangeText = (a, b) => (b > a ? `${a}–${b}節` : `${a}節`);
  function collTarget() {
    const d = COLL.draft;
    const ok = (v) => S.verses.includes(v);
    if (d.locked && ok(d.from) && ok(d.to)) return { from: d.from, to: d.to, locked: true };
    if (S.selMade && ok(S.selVerse)) return { from: S.selVerse, to: S.selVerse, locked: false, sel: true };
    return { from: S.ref.from, to: S.ref.to, locked: false, sel: false };
  }
  /* 対象は入力欄の見出し1つで示す（#771。「7節にメモ」「この箇所全体にメモ」）。変えられる操作だけをボタンで添え、説明の文は出さない */
  function collTargetHtml() {
    const t = collTarget();
    const whole = t.from === S.ref.from && t.to === S.ref.to && S.verses.length > 1;
    const other = t.locked && S.selMade && !(S.selVerse === t.from && S.selVerse === t.to) && S.verses.includes(S.selVerse);
    return `<h3 class="cmp-coll-tgt-main" id="cmp-coll-tgt-h">${esc(whole ? 'この箇所全体' : collRangeText(t.from, t.to))}にメモ</h3>`
      + '<span class="cmp-mine-act">'
      + (other ? `<button type="button" class="app-btn app-btn--sm" data-coll="retarget">${esc(collRangeText(S.selVerse, S.selVerse))}に変える</button>` : '')
      + (S.verses.length > 1 && !whole ? '<button type="button" class="app-btn app-btn--sm" data-coll="whole">全体に戻す</button>' : '') + '</span>';
  }
  /* 節の選択が変わったとき、書きかけの文は消さずに、見出し（対象）・節の欄・キャンセルだけをそろえる */
  function collSyncTarget() {
    const t = collTarget();
    main.querySelectorAll('.cmp-coll-form .cmp-coll-tgt').forEach((el) => { el.innerHTML = collTargetHtml(); });
    main.querySelectorAll('.cmp-coll-form .cmp-coll-f').forEach((el) => { el.value = String(t.from); });
    main.querySelectorAll('.cmp-coll-form .cmp-coll-t').forEach((el) => { el.value = String(t.to); });
    main.querySelectorAll('.cmp-coll-form [data-coll="cancel"]').forEach((el) => { el.hidden = !COLL.draft.text && !COLL.draft.locked; });
  }
  /* 節欄の値（手で広げたとき）を書きかけの対象として固定する */
  function collRangeInput(el) {
    const form = el.closest('.cmp-coll-form');
    const f = Number(form.querySelector('.cmp-coll-f').value), t = Number(form.querySelector('.cmp-coll-t').value);
    COLL.draft.locked = true; COLL.draft.from = Math.min(f, t); COLL.draft.to = Math.max(f, t);
    collSyncTarget();
  }
  async function renderCollected(body, gen, msg) {
    body.classList.add('cmp-coll');
    if (!collReady()) {
      if (COLL.state === 'error' && COLL.key === collKey()) {
        body.innerHTML = '<p class="cmp-empty">記録を読み込めませんでした。接続を確かめてください。</p><span class="cmp-mine-act"><button type="button" class="app-btn app-btn--sm" data-coll="reload">読み込み直す</button></span>';
      } else body.innerHTML = '<p class="cmp-loading">読み込み中…</p>';
      return;
    }
    const items = collInRange(), others = collOthers(items);
    const out = others.length > 0 && COLL.out === placeKey();
    await collLemmas(out ? items.concat(others) : items);
    if (gen !== S.gen) return;
    /* #771：メモの入力欄を先頭に置く。対象は見出し1つ（collTargetHtml）、保存先は保存ボタンの横の1行だけ */
    const tgt = collTarget();
    let h = `<div class="cmp-coll-form"><div class="cmp-coll-tgt" role="status">${collTargetHtml()}</div>`
      + `<textarea class="cmp-mine-in cmp-coll-in app-input" rows="3" maxlength="${CD.COLLECT_BODY_MAX}" aria-labelledby="cmp-coll-tgt-h">${esc(COLL.draft.text)}</textarea>`
      + (S.verses.length > 1 ? '<details class="cmp-coll-widen"><summary>節の範囲を選ぶ</summary><div class="cmp-coll-frow">'
        + `<select class="cmp-coll-f app-input app-input--sm" aria-label="開始節">${collVerseOpts(tgt.from)}</select><span>–</span><select class="cmp-coll-t app-input app-input--sm" aria-label="終了節">${collVerseOpts(tgt.to)}</select><span>節</span></div></details>` : '')
      + '<div class="cmp-coll-save"><span class="cmp-mine-act"><button type="button" class="is-primary app-btn app-btn--primary app-btn--sm" data-coll="save">保存する</button>'
      + `<button type="button" class="app-btn app-btn--sm" data-coll="cancel"${COLL.draft.text || COLL.draft.locked ? '' : ' hidden'}>キャンセル</button></span><span class="cmp-coll-dest">${esc(COLL_DEST)}</span></div>`
      + `<p class="cmp-mine-msg cmp-coll-msg" role="status"${msg ? '' : ' hidden'}>${esc(msg || '')}</p></div>`;
    h += `<p class="cmp-coll-lead">${items.length ? `この箇所の記録（${items.length}件）` : '記録はまだありません。'}</p>`;
    h += hlHereHtml();   /* #692：この箇所のハイライト（再浮上）。無い箇所では節ごと出さない */
    h += collListsHtml(items);
    /* #953：同じ章の、ここに出ていない記録（ほかの範囲で作ったもの・範囲の外の節のもの）。畳んでおき、開いたときに中身を作る */
    if (others.length) h += `<details class="cmp-coll-about cmp-coll-out"${out ? ' open' : ''}><summary>この章のほかの箇所の記録：${others.length}件</summary><div class="cmp-coll-outb">${out ? collListsHtml(others, true) : ''}</div></details>`;
    h += '<p class="cmp-coll-tr"><button type="button" class="cmp-btn app-btn app-btn--sm" data-coll="mine">手元の訳を持ち込む</button></p>';   /* #771：自分の訳文の取り込み・管理の入口（この端末だけ。アカウントへは送らない） */
    h += hlAllHtml();   /* #692：ハイライトの一覧（記録の箇所の束には混ぜない） */
    /* #741：保存する中身の説明は初めて知りたいときだけ開く（常時は見出し1行）。#771：語カードが無いときは出さない */
    if (items.some((x) => x.kind === 'word_card')) h += `<details class="cmp-coll-about"><summary>語カードに保存するもの</summary>${COLL_NOTES.map((t) => `<p class="cmp-mine-note">${esc(t)}</p>`).join('')}</details>`;
    body.innerHTML = h;
    hlFillTexts(body.querySelector('.cmp-hl-here'), gen);
    const outEl = body.querySelector('.cmp-coll-out');
    if (outEl) outEl.addEventListener('toggle', async () => {
      if (!outEl.isConnected) return;
      COLL.out = outEl.open ? placeKey() : '';
      const box = outEl.querySelector('.cmp-coll-outb');
      if (!outEl.open || box.firstChild) return;
      await collLemmas(others);
      if (outEl.isConnected && !box.firstChild) box.innerHTML = collListsHtml(others, true);
    });
    const all = body.querySelector('.cmp-hl-d');
    if (all) {
      if (all.open) hlFillTexts(all, gen);
      all.addEventListener('toggle', () => { HLS.open = all.open; if (all.open) hlFillTexts(all, S.gen); });
    }
  }
  /* 開いている章の記録のうち、一覧（shown）に出ていないもの。節の順 */
  function collOthers(shown) {
    const on = new Set(shown);
    return CD.collectedForRange(COLL.items, { book: S.ref.book, ch: S.ref.ch, from: 1, to: Infinity }).filter((x) => !on.has(x));
  }
  /* 語カードの語義の名前は今の辞書から引く（保存していない） */
  const collLemmas = (items) => ensureLemmas([...new Set(items.filter((x) => x.kind === 'word_card' && x.strong && x.sense_no != null).map((x) => x.strong))]);
  /* 記録の並び（種類ごと）。place（#953）：節の横に、作ったときの範囲も出す */
  function collListsHtml(items, place) {
    const cards = items.filter((x) => x.kind === 'word_card');
    let h = '';
    /* #638：sense_no は「3」（確定）または「1|2」（候補の集合）。null は語義の割り当てなし／旧い保存（そのまま表示できる） */
    const idsOf = (x) => (x.sense_no == null || x.sense_no === '' ? [] : String(x.sense_no).split('|'));
    const senseOf = (x, id) => {
      const lem = x.strong ? _lemmaDone.get(x.strong) : null;
      const s = lem && Array.isArray(lem.senses) ? lem.senses.find((y) => String(y.id) === String(id)) : null;
      return s ? s.label || '' : '';
    };
    const senseHtml = (x) => {
      const ids = idsOf(x);
      if (ids.length > 1) return ids.map((id) => { const l = senseOf(x, id); return `<span class="cmp-badge is-cand" title="${esc(CD.SENSE_CANDIDATES_NOTE)}">語義 ${esc(id)}（候補）</span>${l ? `<b class="cmp-sense-l">${esc(l)}</b>` : ''}`; }).join('');
      if (!ids.length) return '';
      const l = senseOf(x, ids[0]);
      return `<span class="cmp-badge">語義 ${esc(ids[0])}</span>${l ? `<b class="cmp-sense-l">${esc(l)}</b>` : ''}`;
    };
    const vtext = (x) => esc(CD.collectedVerseText(x)) + (place && x.place_from != null ? `<small class="cmp-coll-from">${esc(CD.recordPlaceText(x))}で作成</small>` : '')
      + (S.ws && x.workspace_id && x.workspace_id !== S.ws ? '<small class="cmp-coll-from">別のワークスペース</small>' : '');   /* #958 */
    /* #921：「調べる」の用例に付けたメモは、どの用例のメモかを添える */
    const lookupMemoHtml = (x) => {
      const u = window.AccountExport && window.AccountExport.lookupOfMemo(items, x);
      return u ? `<span class="cmp-coll-src">用例 ${esc(CL ? CL.displayLabel(u.citation, bookNames()) : u.citation)} のメモ</span>` : '';
    };
    /* 本文と「書き直す」の欄（メモ・手元の訳と、#876 の語カードのメモで共通） */
    const editHtml = (x, title) => `<div class="cmp-coll-ed"><textarea class="cmp-mine-in cmp-coll-in app-input" rows="4" maxlength="${CD.COLLECT_BODY_MAX}" aria-label="${title}を書き直す">${esc(x.body)}</textarea><span class="cmp-mine-act"><button type="button" class="app-btn app-btn--sm" data-coll="update" data-id="${esc(x.id)}">保存する</button><button type="button" class="app-btn app-btn--sm" data-coll="edit-cancel">やめる</button></span></div>`;
    const editBtn = (x) => `<button type="button" class="app-btn app-btn--sm" data-coll="edit" data-id="${esc(x.id)}">書き直す</button>`;
    if (cards.length) {
      h += '<h3 class="cmp-coll-h">語カード</h3><ul class="cmp-coll-list">';
      for (const x of cards) {
        h += `<li class="cmp-coll-i is-card app-card app-card--sm app-card--mark" data-id="${esc(x.id)}" data-v="${Number(x.verse)}"><span class="cmp-coll-v">${vtext(x)}</span><span class="cmp-gk-l">${esc(x.lemma)}</span>`
          + (x.strong ? `<span class="cmp-badge">${esc(x.strong)}</span>` : '')
          + senseHtml(x)
          + (x.strong ? `<a class="cmp-wordlink cmp-btn app-btn app-btn--sm" href="/ja/word/${esc(x.strong)}/" target="_blank" rel="noopener">語ページへ</a>` : '')
          + `<span class="cmp-mine-act">${x.body && COLL.editing !== x.id ? editBtn(x) : ''}<button type="button" class="app-btn app-btn--sm" data-coll="del" data-id="${esc(x.id)}">外す</button></span>`
          + (!x.body ? '' : COLL.editing === x.id ? editHtml(x, '語のメモ') : `<div class="cmp-coll-body">${esc(x.body)}</div>`) + '</li>';
      }
      h += '</ul>';
    }
    /* #685：並行箇所の注釈・相互参照の列から記録した箇所。押すとその箇所を開く（元の箇所へは箇所バーの「← 戻る」） */
    const links = items.filter((x) => CD.LINK_KINDS.includes(x.kind));
    if (links.length) {
      const names = bookNames();
      h += '<h3 class="cmp-coll-h">記録した箇所</h3><ul class="cmp-coll-list">';
      for (const x of links) {
        h += `<li class="cmp-coll-i is-link app-card app-card--sm" data-id="${esc(x.id)}" data-v="${Number(x.verse)}"><span class="cmp-coll-v">${vtext(x)}</span>`
          + `<span class="cmp-badge">${x.kind === 'parallel' ? '並行箇所' : x.kind === 'search' ? (CD.isLookupRow(x) ? '『調べる』から' : '検索から') : '相互参照'}</span>`
          + `<button type="button" class="cmp-link-go" data-link="go" data-ref="${esc(x.citation)}"><span class="cmp-link-l">${esc(CL ? CL.displayLabel(x.citation, names) : x.citation)}</span>${GO_ICO}</button>`
          + (x.kind === 'search' && x.body ? `<span class="cmp-coll-src" title="出典（記録したときの検索条件の要約）">${esc(x.body)}</span>` : '')
          + `<span class="cmp-mine-act"><button type="button" class="app-btn app-btn--sm" data-coll="del" data-id="${esc(x.id)}">外す</button></span></li>`;
      }
      h += '</ul>';
    }
    /* #692：ハイライトから記録した節（節単位・複数語の範囲のハイライトの昇格）。#776：以前の節の「＋ 記録する」で記録した節も同じ形。札はハイライトから来たものにだけ付ける */
    const fromHl = new Set(HLS.items.map((x) => x.promotedItemId).filter(Boolean));
    const passages = items.filter((x) => x.kind === 'passage');
    if (passages.length) {
      h += '<h3 class="cmp-coll-h">記録した節</h3><ul class="cmp-coll-list">';
      for (const x of passages) {
        h += `<li class="cmp-coll-i is-passage app-card app-card--sm" data-id="${esc(x.id)}" data-v="${Number(x.verse)}"><span class="cmp-coll-v">${vtext(x)}</span>${fromHl.has(x.id) ? '<span class="cmp-badge">ハイライトから</span>' : ''}`
          + `<span class="cmp-mine-act"><button type="button" class="app-btn app-btn--sm" data-coll="del" data-id="${esc(x.id)}">外す</button></span></li>`;
      }
      h += '</ul>';
    }
    /* #831：PasteL で出会った引用（翻訳状態・出典つきの訳文のまま） */
    const quotes = items.filter((x) => x.kind === 'pastel');
    if (quotes.length) {
      h += '<h3 class="cmp-coll-h">PasteL の引用</h3><ul class="cmp-coll-list">';
      for (const x of quotes) {
        h += `<li class="cmp-coll-i is-note app-card app-card--sm" data-id="${esc(x.id)}" data-v="${Number(x.verse)}"><div class="cmp-coll-ih"><span class="cmp-coll-v">${vtext(x)}</span>`
          + `<span class="cmp-mine-act"><button type="button" class="app-btn app-btn--sm" data-coll="del" data-id="${esc(x.id)}">外す</button></span></div><div class="cmp-coll-body">${esc(x.body)}</div></li>`;
      }
      h += '</ul>';
    }
    for (const [kind, title] of [['memo', '自分のメモ'], ['translation', '手元の訳']]) {
      const list = items.filter((x) => x.kind === kind);
      if (!list.length) continue;
      h += `<h3 class="cmp-coll-h">${title}</h3><ul class="cmp-coll-list">`;
      for (const x of list) {
        const editing = COLL.editing === x.id;
        h += `<li class="cmp-coll-i is-note app-card app-card--sm" data-id="${esc(x.id)}" data-v="${Number(x.verse)}"><div class="cmp-coll-ih"><span class="cmp-coll-v">${vtext(x)}</span>`
          + (editing ? '' : `<span class="cmp-mine-act">${editBtn(x)}<button type="button" class="app-btn app-btn--sm" data-coll="del" data-id="${esc(x.id)}">削除</button></span>`) + '</div>'
          + lookupMemoHtml(x)
          + (editing
            ? editHtml(x, title)
            : `<div class="cmp-coll-body">${esc(x.body)}</div>`)
          + '</li>';
      }
      h += '</ul>';
    }
    return h;
  }
  /* クリップボードへ書く。成功したら true。拒否・非対応は false（成功にしない）。
     書式つき：text/html と text/plain の両方。Markdown：text/plain だけ。
     Clipboard API が使えないブラウザでは、copy イベントで同じ型を入れる旧い方法を試す */
  async function collCopyWrite(fmt, doc) {
    const plain = fmt === 'md' ? doc.markdown : doc.text;
    const nav = navigator.clipboard;
    try {
      if (fmt === 'html' && nav && typeof nav.write === 'function' && typeof ClipboardItem === 'function') {
        await nav.write([new ClipboardItem({ 'text/html': new Blob([doc.html], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })]);
        return true;
      }
      if (fmt === 'md' && nav && typeof nav.writeText === 'function') { await nav.writeText(plain); return true; }
    } catch (_) { /* 下の旧い方法へ */ }
    let ok = false;
    const onCopy = (e) => {
      if (!e.clipboardData) return;
      e.clipboardData.setData('text/plain', plain);
      if (fmt === 'html') e.clipboardData.setData('text/html', doc.html);
      e.preventDefault();
      ok = true;
    };
    document.addEventListener('copy', onCopy, true);
    try { ok = document.execCommand('copy') && ok; } catch (_) { ok = false; }
    document.removeEventListener('copy', onCopy, true);
    return ok;
  }
  function collMsg(el, text) {
    const body = el && el.closest('.cmp-body');
    const m = body && body.querySelector('.cmp-coll-msg');
    if (m) { m.textContent = text; m.hidden = !text; }
  }
  /* #664：取り消しを待っている削除を、サーバーへ送る（知らせが取り消されずに消えたとき）。失敗したら行を画面に戻し、その旨を出す */
  async function collCommitDelete(id) {
    const p = COLL.pendingDel.get(id);
    if (!p || p.sending) return;
    p.sending = true;
    try {
      const A1 = acct();
      if (!A1) throw new Error('no account');
      await A1.collected.remove(id);
      COLL.pendingDel.delete(id);
      hlUnmarkItem(id);   /* #692：昇格の印はサーバー側で外れる（on delete set null）。手元の写しもそろえる */
    } catch (_) {
      COLL.pendingDel.delete(id);
      collRestore(p, '削除できませんでした（元に戻しました）。接続を確かめて、もう一度お試しください。');
    }
  }
  /* 取り消し：削除を送らずに、同じ行を元の位置へ戻す */
  function collUndoDelete(id) {
    const p = COLL.pendingDel.get(id);
    if (!p || p.sending) return;
    COLL.pendingDel.delete(id);
    collRestore(p, p.x.kind === 'word_card' ? '語カードを戻しました。' : CD.LINK_KINDS.includes(p.x.kind) ? '記録した箇所を戻しました。' : p.x.kind === 'passage' ? '記録した節を戻しました。' : p.x.kind === 'pastel' ? '引用を戻しました。' : `${p.x.kind === 'memo' ? 'メモ' : '訳文'}を戻しました。`);
  }
  function collRestore(p, msg) {
    if (COLL.key === p.key && !COLL.items.some((y) => y.id === p.x.id)) COLL.items.splice(Math.min(p.idx, COLL.items.length), 0, p.x);
    collRefresh(msg);
    showToast(msg);
  }
  /* 「集める」の取り消し：いま加えた行だけをサーバーから消す */
  /* quiet（#776）：押したその場の表示が戻るので、うまくいったときの知らせは出さない */
  async function collUndoAdd(row, key, { quiet = false } = {}) {
    try {
      const A1 = acct();
      if (!A1) throw new Error('no account');
      await A1.collected.remove(row.id);
      recDrop(key, row.id);
      hlUnmarkItem(row.id);
      collRefresh('記録を取り消しました。');
      if (!quiet) showToast('記録を取り消しました。');
      return true;
    } catch (_) {
      showToast('取り消せませんでした。接続を確かめて、「記録」の「外す」から外してください。');
      return false;
    }
  }
  /* 記録とメモを別の行で保存したときは、まとめて取り消す */
  async function collUndoRows(rows, key, opts) {
    for (const x of rows) if (!(await collUndoAdd(x, key, opts))) return;
  }
  /* ページを離れるときは、取り消しを待っている削除をここで送る（届かなければ行は残る＝失われない） */
  window.addEventListener('pagehide', () => hideToast());
  async function collAction(btn) {
    const A1 = acct();
    const act = btn.dataset.coll;
    if (act === 'reload') { loadCollected(true); collRefresh(); return; }
    /* #771：対象を、この箇所全体に戻す（節の選択もやめる。書きかけの文は残す） */
    if (act === 'whole') {
      Object.assign(COLL.draft, COLL.draft.text ? { locked: true, from: S.ref.from, to: S.ref.to } : { locked: false, from: null, to: null });
      clearVerse();
      return;
    }
    /* #771：書きかけをやめる。消した文は「取り消す」で戻せる */
    if (act === 'cancel') {
      const was = COLL.draft, key0 = COLL.key;
      COLL.draft = { text: '', locked: false, from: null, to: null };
      collRefresh();
      if (was.text) showToast('書きかけのメモを消しました。', { undo: () => { if (COLL.key === key0 && !COLL.draft.text) { COLL.draft = was; collRefresh(); } } });
      return;
    }
    /* #662：書きかけメモの対象を、いま選んでいる節に変える（利用者の明示操作） */
    if (act === 'retarget') {
      if (S.selMade && S.verses.includes(S.selVerse)) { COLL.draft.locked = true; COLL.draft.from = COLL.draft.to = S.selVerse; collSyncTarget(); }
      return;
    }
    /* #661：自分の訳文は既存の自分の訳文レーン（この端末の localStorage だけ）で貼る。アカウントへは何も送らない */
    if (act === 'mine') { openMineMgr(btn); return; }
    if (!A1 || !collReady()) return;
    if (act === 'edit') { COLL.editing = btn.dataset.id; collRefresh(); return; }
    if (act === 'edit-cancel') { COLL.editing = null; collRefresh(); return; }
    const key = COLL.key;
    btn.disabled = true;
    try {
      if (act === 'save') {
        const form = btn.closest('.cmp-coll-form');
        /* #662：対象は画面に示している対象（collTarget）。節欄の値を読み直さない */
        const tg = collTarget();
        /* 自分の訳文はアカウントへ送らない（本人決定 2026-12-10）。種類はメモに固定する */
        const row = CD.withPlace(CD.noteRow('memo', S.ref, tg.from, tg.to, form.querySelector('.cmp-coll-in').value), placeNow());
        if (!row) { collMsg(btn, '本文を書いてから保存してください。'); btn.disabled = false; return; }
        const saved = await A1.collected.add(row);
        if (COLL.key === key) COLL.items.push(saved);
        COLL.draft = { text: '', locked: false, from: null, to: null };
        collRefresh(`${collRangeText(tg.from, tg.to)}にメモを保存しました。`);
      } else if (act === 'update') {
        const li = btn.closest('.cmp-coll-i');
        const x = COLL.items.find((y) => y.id === btn.dataset.id);
        const text = String(li.querySelector('.cmp-coll-in').value).replace(/^\s+|\s+$/g, '');
        if (!x || (!text && x.kind !== 'word_card')) { collMsg(btn, '本文を書いてから保存してください。'); btn.disabled = false; return; }
        const saved = await A1.collected.update(x.id, { body: text || null });   /* 語カードのメモは空にできる（語の記録は残る） */
        if (COLL.key === key) Object.assign(x, saved);
        COLL.editing = null;
        collRefresh('書き直しを保存しました。');
      } else if (act === 'del') {
        /* #664：外す・削除は確認ダイアログを出さずに画面からすぐ消し、「取り消す」付きの知らせを出す。サーバーからの削除は、
           知らせが取り消されずに消えたとき（時間切れ・次の知らせ・箇所の移動・ページを閉じるとき）に送る（削除を遅らせる）。
           取り消せば、同じ行（id・内容・対象範囲）を元の並びの位置に戻す。サーバーの行には触れていないので、何も失われない */
        const x = COLL.items.find((y) => y.id === btn.dataset.id);
        if (!x) return;
        const idx = COLL.items.indexOf(x);
        COLL.items.splice(idx, 1);
        COLL.pendingDel.set(x.id, { x, idx, key });
        if (COLL.editing === x.id) COLL.editing = null;
        const what = x.kind === 'word_card' ? `語カード（${x.lemma || ''}）${x.body ? 'とメモ' : ''}を外しました。`
          : CD.LINK_KINDS.includes(x.kind) ? `記録した箇所（${CL ? CL.displayLabel(x.citation, bookNames()) : x.citation}）を外しました。`
          : x.kind === 'passage' ? `記録した節（${CD.collectedVerseText(x)}）を外しました。`
          : x.kind === 'pastel' ? `引用（${CD.collectedVerseText(x)}）を外しました。`
          : `${x.kind === 'memo' ? 'メモ' : '訳文'}（${CD.collectedVerseText(x)}）を削除しました。`;
        collRefresh(what);
        showToast(what, { kind: 'coll', undo: () => collUndoDelete(x.id), onExpire: () => collCommitDelete(x.id) });
      }
    } catch (err) {
      btn.disabled = false;
      collMsg(btn, '保存できませんでした。' + A1.saveFailText(err));
    }
  }

  /* ───────── ハイライト（キュー #692・Phase A A2 ハイライト連動）─────────
     読書モードで引いた線（アカウントの highlights。highlight-sync.js）を、記録タブの中に節を分けて出す（記録の箇所の束には混ぜない）。
       ・この箇所のハイライト：開いている範囲の線を、記録タブの上部に出す（再浮上）。無い箇所では節ごと出さない。
       ・ハイライト：すべての線の一覧（書・章・節・語の位置の順）。押すとその箇所をこの画面で開く（元の箇所へは箇所バーの「← 戻る」）。
     1件＝色の印＋箇所＋対象の語（語単位のとき。表層形）＋本文の冒頭（口語訳1955）＋「＋ 記録する」。色は読書モードと同じ4色のまま。
     昇格：「＋ 記録する」で記録を1件作り、その箇所の束に入れる（1語の線＝語カード、節単位・複数語の範囲＝記録した節）。線に昇格の印
       （promoted_item_id）を付け、二度作らない。同じ語カード・同じ節の記録が既にあれば新しく作らず、それに印を付ける。線は消えない。
     七十人訳の線は節の番号が口語訳と違うことがあるため、この画面では開かず記録もしない（一覧には出す）。
     ログインの時に、端末に残っている未取り込みの線を取り込み、件数を1回だけ知らせる（highlight-sync.js の importLocal）。 */
  const HS = window.HighlightSync || null;
  const HLS = { state: 'idle', items: [], gen: 0, open: false, busy: new Set() };   /* state：idle｜loading｜ready｜error */
  const HL_COLOR_JA = { yellow: '黄', blue: '青', green: '緑', red: '赤' };
  const hlKey = (h) => (HS ? HS.keyOf(h) : `${h.book}|${h.chapter}|${h.verse}|${h.tokenStart == null ? '' : h.tokenStart}|${h.tokenEnd == null ? '' : h.tokenEnd}`);
  const hlIsNT = (h) => !isOT(h.book);
  async function hlStartup() {
    const A1 = acct();
    if (!HS || !A1 || !A1.user()) return;
    const imp = await HS.importLocal(A1);
    if (imp.rows) { HLS.items = imp.rows.map(HS.fromRow); HLS.state = 'ready'; hlRefresh(); }
    if (imp.message) showToast(imp.message);
    else if (imp.error) showToast('この端末のハイライトを、アカウントへ取り込めませんでした。次に開いたときにもう一度試します。');
  }
  async function loadHighlights(force) {
    const A1 = acct();
    if (!HS || !A1 || !A1.user() || !A1.highlights) return;
    if (!force && HLS.state !== 'idle') return;
    const g = ++HLS.gen;
    HLS.state = 'loading';
    try {
      const items = await HS.listAccount(A1);
      if (g !== HLS.gen) return;
      HLS.items = items; HLS.state = 'ready';
    } catch (_) {
      if (g !== HLS.gen) return;
      HLS.state = 'error';
    }
    hlRefresh();
  }
  function hlRefresh() {
    main.querySelectorAll('.cmp-pane[data-unit="collected"] .cmp-body').forEach((body) => { if (collReady()) renderCollected(body, S.gen); });
  }
  function hlUnmarkItem(itemId) {
    let hit = false;
    for (const h of HLS.items) if (h.promotedItemId === itemId) { h.promotedItemId = null; hit = true; }
    if (hit) hlRefresh();
  }
  /* 範囲の中の記録に、この線の昇格先と同じものがあるか（印が付いていない古い記録・別の入口から作った記録を含む） */
  /* 戻り値：記録の行。昇格の印はあるが行をまだ読んでいない（別の章）ときは true。無ければ null */
  /* #953：開いている範囲の中の線は、その範囲（と範囲の分からない）記録とだけ照らし合わせる。ほかの範囲で記録した線は、ここではまだ記録していないものとして扱う */
  const hlPlace = (h) => { const p = placeNow(); return CD.withPlace({ book: h.book, chapter: h.chapter, verse: h.verse }, p).place_from == null ? null : p; };
  function hlRecorded(h) {
    const here = collReady() && COLL.key === `${h.book}.${h.chapter}`;
    if (h.promotedItemId) {
      const x = here ? COLL.items.find((y) => y.id === h.promotedItemId) : null;
      if (!x) return true;
      if (CD.inRecordPlace(x, hlPlace(h))) return x;
    }
    if (!here) return null;
    const one = h.tokenStart != null && Number(h.tokenEnd) === Number(h.tokenStart);
    if (one) return null;   /* 1語の線は語（見出し語）が分かってから照らし合わせる（押したとき） */
    return CD.recordsInPlace(COLL.items, hlPlace(h)).find((x) => x.kind === 'passage' && Number(x.verse) === Number(h.verse)) || null;
  }
  function hlItemHtml(h, here) {
    const names = bookNames();
    const place = `${names[h.book] || h.book} ${h.chapter}:${h.verse}`;
    const nt = hlIsNT(h);
    const k = hlKey(h);
    const done = hlRecorded(h);
    const busy = HLS.busy.has(k);
    const target = h.tokenStart == null
      ? '<span class="cmp-badge">節全体</span>'
      : `<span class="cmp-gk-l cmp-hl-w" data-hl-w="${esc(k)}">${esc(h.surface || '')}</span>`;
    const head = here
      ? `<span class="cmp-coll-v">${esc(h.verse)}節</span>`
      : (nt ? `<button type="button" class="cmp-link-go" data-hl="go" data-key="${esc(k)}" ><span class="cmp-link-l">${esc(place)}</span>${GO_ICO}</button>` : `<span class="cmp-coll-v">${esc(place)}</span><span class="cmp-badge">七十人訳</span>`);
    const rec = !nt ? ''
      : `<button type="button" class="cmp-coll-add cmp-hl-rec${done ? ' is-done' : ''} app-btn app-btn--sm" data-hl="rec" data-key="${esc(k)}"${busy ? ' disabled' : ''}>${!done ? '＋ 記録する' : done === true ? '記録済み・メモ' : RM.doneLabel(CD.recordsInPlace(COLL.items, hlPlace(h)), done)}</button>`;
    return `<li class="cmp-hl-i app-card app-card--sm app-card--dashed" data-key="${esc(k)}" data-color="${esc(h.color)}"><div class="cmp-hl-h">`
      + `<span class="cmp-hl-dot is-${esc(h.color)}" role="img" aria-label="${esc(HL_COLOR_JA[h.color] || '')}" title="${esc(HL_COLOR_JA[h.color] || '')}"></span>`
      + `${head}${target}${rec}</div>`
      + (nt ? `<p class="cmp-link-t cmp-hl-t" data-hl-snip="${esc(k)}"></p>` : '')
      + '</li>';
  }
  /* この箇所のハイライト（再浮上）。無ければ ''（節を出さない） */
  function hlHereHtml() {
    if (HLS.state === 'idle') loadHighlights();
    if (HLS.state !== 'ready' || !S.ref) return '';
    const list = CD.highlightsForRange(HLS.items, S.ref);
    if (!list.length) return '';
    return `<section class="cmp-hl-here" aria-label="この箇所のハイライト"><h3 class="cmp-coll-h">この箇所のハイライト（${list.length}件）</h3>`
      + `<ul class="cmp-coll-list cmp-hl-list">${list.map((h) => hlItemHtml(h, true)).join('')}</ul></section>`;
  }
  /* ハイライトの一覧（すべて）。#771：0件・読み込み中は節ごと出さない（失敗だけは1行で出す） */
  function hlAllHtml() {
    if (HLS.state !== 'error' && !(HLS.state === 'ready' && HLS.items.length)) return '';
    let h = '<section class="cmp-hl-all" aria-label="ハイライト"><h3 class="cmp-coll-h">ハイライト</h3>';
    if (HLS.state === 'error') h += '<p class="cmp-hl-empty" role="status">ハイライトを読み込めませんでした。接続を確かめてください。</p><span class="cmp-mine-act"><button type="button" class="app-btn app-btn--sm" data-hl="reload">読み込み直す</button></span>';
    else {
      const order = {};
      bookList().forEach((b, i) => { order[b.key] = i; });
      const list = HS.sortList(HLS.items, order);
      h += `<details class="cmp-hl-d"${HLS.open ? ' open' : ''}><summary>すべてのハイライト（${list.length}件）</summary>`
        + `<ul class="cmp-coll-list cmp-hl-list">${list.map((x) => hlItemHtml(x, false)).join('')}</ul>`
        + '<p class="cmp-mine-note">「＋ 記録する」で記録に入れたものだけが、コピーと書き出し（テキスト・Word）に出ます。線は記録しても残ります。</p></details>';
    }
    return h + '</section>';
  }
  /* 本文の冒頭（口語訳1955）と、表層形の無い語の線の語（ギリシャ語）を後から埋める（新約の線だけ） */
  async function hlFillTexts(box, gen) {
    if (!box || !HS) return;
    const byKey = new Map(HLS.items.map((h) => [hlKey(h), h]));
    const jobs = [];
    box.querySelectorAll('[data-hl-snip]').forEach((el) => {
      if (el.dataset.filled) return;
      const h = byKey.get(el.dataset.hlSnip);
      if (!h) return;
      el.dataset.filled = '1';
      jobs.push(getJson(trUrl('JA1955', h.book, h.chapter)).then((d) => {
        if (gen !== S.gen) return;
        const t = d && d.verses ? d.verses[String(h.verse)] : '';
        if (t) el.textContent = CL ? CL.snippet(t, 48) : String(t).slice(0, 48); else el.remove();
      }));
    });
    box.querySelectorAll('[data-hl-w]').forEach((el) => {
      if (el.textContent) return;
      const h = byKey.get(el.dataset.hlW);
      if (!h || !hlIsNT(h)) return;
      jobs.push(getJson(chapterUrl(h.book, h.chapter)).then((toks) => {
        if (gen !== S.gen) return;
        const v = HS.verifyOne(Array.isArray(toks) ? toks : null, h);
        if (v && v.ok && v.surface) el.textContent = v.surface;
        else el.textContent = `語${h.tokenStart}${h.tokenEnd !== h.tokenStart ? '–' + h.tokenEnd : ''}`;
      }));
    });
    await Promise.all(jobs);
  }
  async function hlAction(btn) {
    const act = btn.dataset.hl;
    if (act === 'reload') { loadHighlights(true); hlRefresh(); return; }
    const h = HLS.items.find((x) => hlKey(x) === btn.dataset.key);
    if (!h) return;
    if (act === 'go') {
      if (!hlIsNT(h)) return;
      linkGo(`${h.book} ${h.chapter}:${h.verse}`);
      return;
    }
    if (act === 'rec') await openHlRec(h, btn);
  }
  /* 昇格（#883：ポップアップを経由する）：保存を押したら、記録を1件作って（または既にある同じ記録を使って）線に印を付ける。線は消さない */
  async function openHlRec(h, btn) {
    const A1 = acct();
    if (!A1 || !A1.user() || !hlIsNT(h)) return;
    const k = hlKey(h);
    if (HLS.busy.has(k)) return;
    HLS.busy.add(k);
    btn.disabled = true;
    const ref = S.ref;
    try {
      let tok = null;
      if (h.tokenStart != null && Number(h.tokenEnd) === Number(h.tokenStart)) {
        const toks = await getJson(chapterUrl(h.book, h.chapter));
        tok = Array.isArray(toks) ? toks.find((t) => Number(t.verse) === Number(h.verse) && Number(t.tokenIndex) === Number(h.tokenStart)) : null;
        if (!tok) throw new Error('token');
      }
      const row = CD.highlightRecordRow(h, tok);
      if (!row) throw new Error('row');
      /* 同じ記録が既にあれば、それを使う（その章の記録を読む。開いている章なら手元の一覧） */
      const key = `${h.book}.${h.chapter}`;
      const open = () => collReady() && COLL.key === key;
      const box = open() ? null : await A1.collected.listByPlace(h.book, h.chapter, h.verse) || [];
      if (S.ref !== ref) return;   /* 読み込み中に箇所を移った（ボタンはもう無い） */
      const word = row.kind === 'word_card';
      const place = placeText({ book: h.book, ch: h.chapter, from: h.verse, to: h.verse });
      const marked = h.promotedItemId && CD.recordsInPlace(open() ? COLL.items : box, hlPlace(h)).some((x) => x.id === h.promotedItemId);   /* 線の印の記録が、この範囲にある */
      const what = word ? `語カード（${row.lemma}）` : `${place}（記録した節）`;
      openRec({
        id: `hl|${k}`, row, same: (x) => (marked ? x.id === h.promotedItemId : CD.sameHighlightRecord(x, row)), items: () => (open() ? COLL.items : box), box,
        name: what, snip: `${h.book} ${h.chapter}:${h.verse}`, from: 'ハイライトから',
        title: word ? `${place} の語` : place,
        info: word ? `<div class="cmp-memo-w is-place"><p class="cmp-card-gk" lang="grc">${esc(h.surface || tok.text)}</p><dl class="cmp-card-m"><dt>見出し語</dt><dd><span class="cmp-gk-l">${esc(row.lemma)}</span>${row.strong ? `（${esc(row.strong)}）` : ''}</dd></dl><p class="cmp-memo-snip"></p></div>` : '',
        made: (memo) => `ハイライトから${what}${memo ? 'とメモ' : ''}を記録しました。`,
        /* 線の印。もう付いていれば何もしない */
        after: async (rec) => {
          if (h.promotedItemId === rec.id) return '';
          Object.assign(h, HS.fromRow(await A1.highlights.setPromoted(h.id, rec.id)));
          return `${what}は記録済みでした。ハイライトに記録済みの印を付けました。`;
        },
        back: `[data-hl="rec"][data-key="${CSS.escape(k)}"]`,
      });
    } catch (_) {
      showToast('記録の準備ができませんでした。接続を確かめて、もう一度お試しください。');
    } finally {
      HLS.busy.delete(k);
      btn.disabled = false;
    }
  }

  /* ───────── 枠2「見たもの」（キュー #590 → #934：全期間・1項目1行）─────────
     利用者が次の操作をしたときだけ、自動で残す（Account.viewed.record → viewed_items）。画面に出ただけのもの・自動で選ばれたものは残さない。
       語：新約の語・七十人訳の語を押したとき（訳文の対応する区間を押したときも同じ語）
       本文の違い：その節の違いを開いたとき（本文の印・左の面。naGo）、または違う語を押したとき。その節の違いを全部見たものとする
       並行箇所・相互参照：行き先を開いたとき（linkAction）
     残すのは箇所と、項目を見分ける識別子だけ（形は compare-viewed.js）。語義・引用・本文・訳文・メモは入れない。日時はサーバーが付ける。
     記録は画面の動作を止めない（失敗しても黙って捨てる＝静寂）。続けて同じものを見たときは1回だけ送る。キーボードの前後移動は残さない。
     枠1「集めたもの」（collected_items）・設定同期（user_settings）とは別の表で、何も混ぜない。 */
  const CV = window.CompareViewed;
  let _viewedLast = '';
  /* #935：送っている途中の「見たもの」。書き出しの一覧は、これが終わってから履歴を読む（直前に見たものを落とさない。長くは待たない） */
  let _viewedBusy = Promise.resolve();
  const viewedTrack = (p) => { _viewedBusy = Promise.all([_viewedBusy, Promise.resolve(p).catch(() => {})]); return p; };
  async function viewedSettled() {
    const end = Date.now() + 3000;
    for (let p = null; p !== _viewedBusy && Date.now() < end;) { p = _viewedBusy; await Promise.race([p, new Promise((ok) => setTimeout(ok, end - Date.now()))]); }
  }
  function recordViewed(rows) {
    const A1 = window.Account;
    const items = rows.filter(Boolean);
    if (!A1 || !items.length || !A1.user()) return;
    const key = JSON.stringify(items);
    if (key === _viewedLast) return;
    _viewedLast = key;
    viewedTrack(Promise.resolve().then(() => A1.viewed.record(items))).catch(() => { if (_viewedLast === key) _viewedLast = ''; });
  }
  /* 節 v の本文の違い（全部）。word：押した語。渡したときは、その語が違う語のときだけ */
  async function viewedVariants(v, word = null) {
    const ref = Object.assign({}, S.ref), tokens = S.tokens;
    const list = ((await diffVerses()) || new Map()).get(v) || [];
    if (word && !list.some((it) => CD.na28TextWords(it, tokens.filter((t) => Number(t.verse) >= it.verseFrom && Number(t.verse) <= it.verseTo)).includes(word))) return [];
    return list.map((it) => CV.variant(ref, it));
  }
  async function wordViewed(t) {
    const row = CV.word(S.ref, t);
    recordViewed([row, ...await viewedVariants(Number(t.verse), t).catch(() => [])]);
  }
  /* 並行箇所・相互参照の行き先を開いた。押したボタンのある行（関連・記録の一覧）から、種類と起点の節を読む。検索から記録した箇所は対象外 */
  async function linkViewed(btn) {
    const li = btn.closest('li[data-v]');
    const x = li && li.dataset.id ? COLL.items.find((i) => String(i.id) === li.dataset.id) : null;
    const kind = li && (li.dataset.kind || (x && x.kind)), v = li && Number(li.dataset.v), label = btn.dataset.ref;
    const ref = x ? { book: x.book, ch: x.chapter } : Object.assign({}, S.ref);
    if (kind === 'xref') recordViewed([CV.xref(ref, v, label)]);
    else if (kind === 'parallel') recordViewed([CV.parallel(ref, await linkData('par', ref.book), v, label)]);
  }

  /* ───────── 選択とハイライト ───────── */
  /* lane：この語を押した面の表示単位。渡したとき（利用者が語を押したとき）だけ「見たもの」に残す。キーボードの前後移動・自動の選択では渡さない */
  /* reveal（#616）：本文・構造・役割の面で語を押したとき。PC では「辞書」を出し（無ければ列を足し）、該当行まで送って展開し、
     一瞬の枠の点滅で開いた場所を示す */
  function selectToken(vid, { fromDict = false, lane = null, reveal = false, inDiff = false } = {}) {
    const t = S.byVid.get(vid);
    if (!t) return;
    if (lane) viewedTrack(wordViewed(t));
    if (isMobile()) { S.wd = null; S.wit = null; }   /* #922：スマホ幅は、語を押したら辞書の語の塊へ */
    S.selVid = vid;
    S.selDiff = inDiff;   /* #923：同じ語が語の並びと「違いのある語」の両方にあるので、押した側を開く */
    S.selVerse = Number(t.verse);
    S.selMade = true;
    S.revealVid = reveal ? vid : null;
    /* #944：辞書の列もタブも無く、列が4つ埋まっているときは、ほかの列を替えずに選ぶだけにする */
    if (reveal && !isMobile() && !S.ot && !showsUnit('dict') && (colOf('dict') || colsNow().length < COL_MAX)) {
      /* 辞書の面を作り直す。描き終わりに renderUnit が該当行を出す（revealSelected） */
      openInspector({ tab: 'dict' });
      applyHighlights();
      revealVerses();   /* #955：本文を2つ並べているとき、もう一方もその節へ */
      return;
    }
    syncDict({ scroll: !fromDict });
    applyHighlights();
    collSyncTarget();
    selSynced();
  }
  /* #901（PC）：選択が替わったあと、ほかの面（中央・比較・調べた結果）をその節に合わせる */
  function selSynced() {
    if (isMobile()) return;
    revealVerses();
    LKUI.render();
    xLookEach((ui) => ui.render());
  }
  /* #616：辞書の面で選んだ語を見える位置に出し（#924：見えていれば並びは動かさない）、本文などから押した直後なら一瞬点滅させる */
  function revealSelected(body) {
    if (!S.selVid) return;
    const card = body.querySelector(`.cmp-card.is-open[data-vid="${CSS.escape(S.selVid)}"]`);
    if (!card) return;
    placeDock(body, { force: true });
    if (S.revealVid === S.selVid) {
      S.revealVid = null;
      card.classList.remove('cmp-flash');
      void card.offsetWidth;   /* 続けて押しても点滅をやり直す */
      card.classList.add('cmp-flash');
      setTimeout(() => card.classList.remove('cmp-flash'), 1000);
    }
  }
  /* #616：選択を外す（語の情報の右上の「×」。#924：右の面の上に出していた「← 戻る」の帯の代わり）。カードを畳み、本文側の語の枠も消す。節の選択はそのまま */
  function clearToken() {
    S.selVid = null;
    S.revealVid = null;
    applyHighlights();
    syncDict({ scroll: false });
  }
  /* ───────── 気づきメモ（#740 段階3c）─────────
     節か語を選んだとき（本文の面の右下の「3節にメモ」）から、その節に結び付いた入力シートを下から開く。
     保存先と形は記録の「加える」の自分のメモと同じ（Account.collected ← CompareData.noteRow）。保存したら元の画面のまま（面を変えない）。
     書きかけは節ごとにこの画面の中だけで持つ（閉じても、同じ節で開き直せば残っている）。
     #876：同じシートが「＋ 記録する」のポップアップになる（MEMO.rec がある間）。上に対象の情報、下にメモ欄。
       #883：「＋ 記録する」（調べた結果・ハイライト）はここ（openRec）を通り、「保存」を押すまで何も送らない。記録済みなら、メモだけを足す・直す。
       メモの持ち方と保存は record-memo.js（語カードは記録の行の body、ほかは起点の節のメモを別の行に）。
       #947：語・節を「記録する」だけの入口は無い（見たもの #934 に自動で残る）。メモの入口は画面ごとに1つ：
         PC はヘッダーの右上の「メモ」（語を選んでいれば語のメモ、なければ節のメモ。記録の一覧を出している間は一覧の入力欄だけ）、
         スマホは本文の下端の1つのボタン（語を選んでいれば「この語にメモ」、なければ「N節にメモ」）。どちらも空では保存できない。 */
  const MEMO = { open: false, book: null, ch: null, verse: null, place: null, rec: null, saving: false, drafts: new Map() };
  const memoEl = () => $('#cmp-memo');
  const memoKey = () => `${MEMO.book}.${MEMO.ch}.${MEMO.verse}${MEMO.rec ? `|${MEMO.rec.id}` : ''}`;
  const memoCanUse = () => !gated && !!S.ref && !!(acct() && acct().user());
  const memoPlace = () => { const bk = bookList().find((b) => b.key === MEMO.book); return `${bk ? bk.name : MEMO.book} ${MEMO.ch}:${MEMO.verse}`; };
  /* 節か語を選んでいるときのメモの入口（語なら「この語にメモ」＝語のメモ、節なら「N節にメモ」＝節のメモ。ボタンは1つ。#947）。本文の面（旧約は記録でない面）の下端の1行に置く（スマホ幅だけ。#883 から本文に重ね、本文の面は短くしない。最後の行まで送れる余白は CSS で取る）。
     #947：語を選んでいても同じボタン（節のメモ） */
  function syncMemoFab() {
    const show = isMobile() && memoCanUse() && S.selMade && S.verses.includes(S.selVerse) && (S.ot || TEXT_UNITS.includes(visibleUnits()[0]));
    const pane = show ? [...main.querySelectorAll('.cmp-pane')].find((x) => (S.ot ? x.dataset.unit !== 'collected' : TEXT_UNITS.includes(x.dataset.unit))) : null;
    let b = main.querySelector('.cmp-memofab');
    if (b && b.parentElement !== pane) { b.remove(); b = null; }
    main.querySelectorAll('.cmp-pane.has-memofab').forEach((x) => { if (x !== pane) x.classList.remove('has-memofab'); });
    if (!pane) return;
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.className = 'cmp-memofab';
      b.addEventListener('click', (e) => { e.stopPropagation(); const g = panelRecTarget(); if (g && g.vid) openWordRec(g.vid); else openMemo(S.selVerse); });
      pane.appendChild(b);
    }
    pane.classList.add('has-memofab');
    const g = panelRecTarget(), word = !!(g && g.vid);
    const label = word ? 'この語にメモ' : `${S.selVerse}節にメモ`;
    if (b.dataset.v !== label) { b.dataset.v = label; b.innerHTML = `${ICO('plus', 18)}<span>${esc(label)}</span>`; }
    if (word) b.setAttribute('aria-label', `この語にメモ（${g.name}）`); else b.removeAttribute('aria-label');
  }
  function openMemo(verse) {
    const v = Number(verse);
    const el = memoEl();
    if (!el || !memoCanUse() || !S.verses.includes(v)) return;
    Object.assign(MEMO, { open: true, book: S.ref.book, ch: Number(S.ref.ch), verse: v, place: placeNow(), rec: null, saving: false });
    memoShow(el, { title: `${memoPlace()} にメモ`, place: '気づいたことを書く', save: '保存する' });
    el.querySelector('textarea').focus({ preventScroll: true });
  }
  function memoShow(el, { title, info = '', place, save, text = '', note = COLL_DEST_MEMO }) {
    el.innerHTML = RM.sheetHtml({ title, info, place, save, note, close: ICO('close', 22) });
    el.hidden = false;
    memoUi.fit();
    const d = MEMO.drafts.get(memoKey());
    el.querySelector('textarea').value = d == null ? text : d;
  }
  /* 記録の読み書きができる状態か（できなければ理由を知らせる） */
  function recReady() {
    if (!memoEl() || !memoCanUse()) return false;
    if (COLL.state === 'error') { showToast('記録を読み込めていません。読み込み直しています。'); loadCollected(true); return false; }
    return collReady();
  }
  /* 手元の一覧（開いている章の COLL・調べ始めた章の LREC）を、保存した行・消した行にそろえる */
  const recLists = (key) => [COLL, LREC].filter((c) => c.key === key && c.state === 'ready');
  function recPut(key, row) { for (const c of recLists(key)) if (!c.items.some((x) => x.id === row.id)) c.items.push(row); }
  function recDrop(key, id) { for (const c of recLists(key)) c.items = c.items.filter((x) => x.id !== id); }
  /* #883：「＋ 記録する」のポップアップを開く。R：
       id（書きかけの鍵）・row（作る記録の行）・same(x)（同じ記録か）・items()（照らし合わせる一覧。既定は開いている章。読めていなければ null）・box（手元の一覧に無い章の行）
       name（知らせに出す名前）・title（見出しの対象。既定は name）・info（情報の HTML。既定は箇所名と from）・snip（冒頭を出す箇所の表記）・from（どこから記録するか）
       made(memo)（記録した知らせの文）・after(rec)（保存の後の処理。戻り値＝記録済みだったときの知らせ）・back（閉じた後に焦点を戻すボタン）
       memoOnly（#947：メモを書くためのシート。メモが空のままでは保存できず、対象だけの記録を作らない）
       place（#953：記録を入れる範囲。既定は開いている範囲。範囲の外の節・別の章の行には付かない＝範囲の分からない記録）。照らし合わせる記録も、その範囲のものだけ */
  function openRec(R) {
    const el = memoEl(), row = R.row = CD.withPlace(R.row, R.place === undefined ? placeNow() : R.place);
    const all = R.items || (() => (collReady() && COLL.key === `${row.book}.${row.chapter}` ? COLL.items : null));
    R.items = () => { const list = all(); return list && CD.recordsInPlace(list, row); };
    const items = R.items();
    if (!el || !items) return;
    Object.assign(MEMO, { open: true, book: row.book, ch: Number(row.chapter), verse: Number(row.verse), rec: R, saving: false });
    const was = items.find(R.same);
    memoShow(el, {
      title: `${R.title || R.name}${was || R.memoOnly ? 'のメモ' : 'を記録'}`, info: R.info || RM.placeInfoHtml(R.name, R.from), note: RM.destNote(row),
      place: was ? RM.PLACE_DONE : R.hint || RM.PLACE_NEW, save: '保存', text: RM.textOf(items, was),
    });
    /* スマホでは入力の盤で対象の情報が隠れるので、欄は押したときに開く */
    el.querySelector(isMobile() ? '.cmp-memo-p' : 'textarea').focus({ preventScroll: true });
    const r = R.snip && CL ? CL.placeOf(R.snip) : null;
    if (r) getJson(trUrl('JA1955', r.book, r.ch)).then((d) => {
      const p = MEMO.open && MEMO.rec === R ? el.querySelector('.cmp-memo-snip') : null;
      if (p && d && d.verses && d.verses[String(r.from)]) p.textContent = CL.snippet(d.verses[String(r.from)], 80);
    }).catch(() => { /* 冒頭が出ないだけ */ });
  }
  /* 語のメモ（#876・#947。PC の「メモ」で語を選んでいるとき。語カードの行の body に持つ） */
  async function openWordRec(vid) {
    const t = S.byVid.get(vid), ref = S.ref;
    if (!t || !recReady()) return;
    const c = recCard(vid) || await loadRecCard(vid);
    if (S.ref !== ref || !collReady()) return;   /* 読み込み中に箇所を移った */
    const row = c ? CD.wordCardPointer(c, S.ref) : null;
    if (!row) { showToast('語の情報を読み込めませんでした。接続を確かめて、もう一度お試しください。'); return; }
    openRec({
      id: vid, row, same: (x) => CD.sameWordCard(x, row), name: `語カード（${row.lemma}）`, memoOnly: true,
      title: `${placeText({ book: ref.book, ch: ref.ch, from: t.verse, to: t.verse })} の語`,
      info: `<div class="cmp-memo-w"><p class="cmp-card-gk" lang="grc">${esc(c.text)}</p>${cardInfoHtml(c)}</div>`,
      hint: RM.PLACE_DONE, made: () => '語のメモを保存しました。', back: '.cmp-memofab, [data-pnrec]',
    });
  }
  function closeMemo({ focus = true } = {}) {
    const el = memoEl();
    if (!MEMO.open || !el) return;
    MEMO.open = false;
    el.hidden = true;
    el.innerHTML = '';
    if (!focus) return;
    const back = [...root.querySelectorAll(MEMO.rec ? MEMO.rec.back : '.cmp-memofab, [data-pnrec]')].find((x) => x.offsetParent);
    if (back) back.focus({ preventScroll: true });
  }
  /* 記録とメモを保存する（#876・#883。中身は record-memo.js の save） */
  async function saveRec() {
    const el = memoEl(), A1 = acct(), R = MEMO.rec;
    if (!MEMO.open || MEMO.saving || !el || !A1) return;
    const key = `${MEMO.book}.${MEMO.ch}`, verse = MEMO.verse, draftKey = memoKey(), here = () => MEMO.open && MEMO.rec === R;
    const btn = el.querySelector('[data-memo="save"]'), msg = el.querySelector('.cmp-memo-msg');
    const text = el.querySelector('textarea').value.trim();
    const items = R.items(), word = R.row.kind === 'word_card';
    if (!items) { msg.textContent = '記録を読み込めていません。閉じて、もう一度お試しください。'; msg.hidden = false; return; }
    const was = items.find(R.same);
    if (R.memoOnly && !text && !RM.textOf(items, was)) { msg.textContent = '本文を書いてから保存してください。'; msg.hidden = false; return; }
    const made = [];
    let linked = false;   /* 記録とメモは保存できて、残りは after だけ */
    MEMO.saving = true; btn.disabled = true; msg.hidden = true;
    try {
      const { rec, changed, split } = await RM.save({
        collected: A1.collected, items, row: R.row, was, text, made,
        put: (x) => { recPut(key, x); if (R.box) R.box.push(x); },
        drop: (id) => { recDrop(key, id); if (R.box) R.box.splice(R.box.findIndex((x) => x.id === id), 1); },
      });
      linked = true;
      const already = R.after ? await R.after(rec) : '';
      MEMO.drafts.delete(draftKey);
      const note = `メモは語に付けて保存できなかったため、${verse}節のメモとして保存しました。`;
      hideToast('coll');   /* 前の記録の「取り消す」を残さない */
      collRefresh();
      if (here()) closeMemo();
      const undo = made.length ? () => collUndoRows(made, key) : null;
      const memoName = word ? '語のメモ' : 'メモ';
      if (was) {
        if (split) showToast(note, { kind: 'coll', undo });
        else if (changed) showToast(text ? `${memoName}を保存しました。` : `${memoName}を消しました。${word ? '語の' : ''}記録は残っています。`);
        else if (already) showToast(already);
      } else if (split) showToast(`${R.name}を記録しました。${note}`, { kind: 'coll', undo });
      else showToast(R.made ? R.made(!!text) : `${R.name}${text ? 'とメモ' : ''}を記録しました。`, { kind: 'coll', undo });
    } catch (err) {
      if (made.length) collRefresh();
      if (here()) {
        msg.textContent = linked ? '記録は保存しました。ハイライトに記録済みの印を付けられませんでした。もう一度お試しください。'
          : made.length ? `${word ? '語は' : ''}記録しました。メモは保存できませんでした。${A1.saveFailText(err)}` : '保存できませんでした。' + A1.saveFailText(err);
        msg.hidden = false; btn.disabled = false;
      }
    }
    MEMO.saving = false;
  }
  async function saveMemo() {
    if (MEMO.rec) { await saveRec(); return; }
    const el = memoEl();
    const A1 = acct();
    if (!MEMO.open || MEMO.saving || !el || !A1) return;
    const msg = el.querySelector('.cmp-memo-msg');
    const say = (t) => { msg.textContent = t; msg.hidden = false; };
    const row = CD.withPlace(CD.noteRow('memo', { book: MEMO.book, ch: MEMO.ch }, MEMO.verse, MEMO.verse, el.querySelector('textarea').value), MEMO.place);
    if (!row) { say('本文を書いてから保存してください。'); return; }
    const draftKey = memoKey();
    const key = `${MEMO.book}.${MEMO.ch}`;
    const verse = MEMO.verse;
    const btn = el.querySelector('[data-memo="save"]');
    MEMO.saving = true; btn.disabled = true; msg.hidden = true;
    try {
      const saved = await A1.collected.add(row);
      MEMO.drafts.delete(draftKey);
      if (COLL.key === key) { if (collReady()) COLL.items.push(saved); else loadCollected(true); }
      if (MEMO.open && memoKey() === draftKey) closeMemo();
      collRefresh();
      showToast(`${verse}節にメモを保存しました。`, { kind: 'coll', undo: () => collUndoAdd(saved, key) });
    } catch (err) {
      if (MEMO.open && memoKey() === draftKey) { say('保存できませんでした。' + A1.saveFailText(err)); btn.disabled = false; }
    }
    MEMO.saving = false;
  }
  const memoUi = memoEl() ? RM.bind(memoEl(), { onClose: () => closeMemo(), onSave: () => saveMemo(), onInput: (v) => MEMO.drafts.set(memoKey(), v) }) : null;

  /* ───────── 続きから・最近の備えのアカウント保存（#740。app/prep/place-sync.js） ─────────
     開くたびに上書き。自分の訳文は本文を上げず、訳文のある章と直した時刻だけ */
  /* #930：開いた箇所の履歴 */
  /* #958：「続きから」に残す箇所。移っただけの箇所は残さず、ワークスペースの最後の箇所のままにする */
  const lastPath = (path) => { const w = work(); return !w || WS.has(w, path) ? path : w.last || path; };
  function savePlace(path, key, opened) {
    const P = window.PrepPlaces;
    const A1 = acct();
    if (!P || !A1 || !A1.user()) return;
    const has = mineChapter(key).entries.some((e) => Object.keys(e.verses).length);
    if (opened && wsNone()) P.history.open(A1, path);   /* #958：ワークスペースがあれば、開いたことはワークスペースに残る（settleWork） */
    P.save(A1, { last: opened ? { path: lastPath(path), at: Date.now() } : null, tr: { path, has, at: P.trTimes()[key] || 0 } });
  }

  /* ───────── 切り替えの帯とパネル（スマホ幅、キュー #775）─────────
     「読む」の面では本文を土台として常に見せ、下部ナビの上に帯［比較｜辞書｜関連］を置く。項目を押すと下からパネルが上がり、
     同じ帯がパネルの上端に移る（要素は1つ。閉じているときは帯だけの浮くピル、開くとパネルの見出しになる）。
       ・閉じている帯の左端は箇所のボタン（押すと箇所シート）。開いているあいだは出さず、帯は3つのタブだけ。
       ・本文の面は描いたまま（パネルは上に重なるだけ）。タブを替えても本文は描き直さず、閉じると開く前と同じ位置のまま。
       ・中身は従来の面をそのまま使う：比較＝1節ずつ（pageify）、関連＝関連箇所（renderXref）、辞書＝語義と用例。
       ・高さは画面の6割が既定。帯とつまみを上下にドラッグして変え、ほぼ全画面（PN_MAX）まで広げられる。下へ払うか、低い位置で離すと閉じる。
         つまみを押すと6割⇄最大。開いているタブをもう一度押す・Esc でも閉じる（ドラッグできない環境のため）。
       ・#903・#918：「検索」タブは無い。検索の入口は、開いた語の中の「用例を調べる」1つだけ。
         結果と条件の質問の画面（compare-lookup.js の #cmp-lookup）は、辞書の中身と入れ替わって出る（S.look。どちらを出すかは LKUI.isOpen）。
       ・旧約の箇所には語義のデータが無いので、帯は［比較｜関連］の2つ（原語の語の詳細は従来どおり語を押して開く）。
     #776：本文との受け渡しと記録。
       ・本文の語を押すと「辞書」、節番号を押すと「関連」が、その語・節で開く。対象がパネルに隠れるときだけ本文を寄せる（revealTarget）。
       ・閉じても、選んだ語・節、最後のタブ（閉じた帯の印。帯を上へ払うとそのタブで開く）、各タブの読んでいた位置を保つ。箇所を移ると語・節の選択だけ外れる。
       ・#947：パネルの見出しに記録の入口は置かない。スマホのメモの入口は、本文の下端のボタン1つ（この語にメモ／N節にメモ）。 */
  const PN_TABS = [{ id: 'cmp', label: '比較' }, { id: 'dict', label: '辞書' }, { id: 'xref', label: '関連' }];   /* #961：比較 → 辞書 → 関連（#886 の 比較 → 関連 → 辞書 から並べ替え。PC の INSP_TABS は別） */
  const PN_DEF = 0.6, PN_MAX = 0.94, PN_MIN = 0.35;   /* 画面の高さに対する比。PN_MIN より低い所で離すと閉じる */
  const PN_FLICK = 0.4;   /* 払ったとみなす速さ（px/ms） */
  const PN = { el: null, moved: false, last: null, reveal: false, pos: new Map(), recGen: 0, card: null };
  const lookEl = $('#cmp-lookup');
  const panelAllowed = () => isMobile() && !S.solo && !gated && !!S.ref && (S.ot ? !S.otColl : visibleUnits()[0] === 'read');
  const panelUnit = () => (S.panel === 'cmp' ? (S.ot ? 'otcmp' : 'text') : S.panel === 'dict' ? (wordShown() ? 'word' : 'dict') : witShown() ? 'witness' : 'xref');
  /* #901：調べた結果・条件の質問の面は1つだけの要素。右の面・パネルを作り直す前に、元の場所へ戻しておく（結果の位置は控えてから） */
  function lookHome() {
    if (!main.contains(lookEl) || (PN.el && PN.el.contains(lookEl))) return;
    LKUI.hide();
    lookEl.hidden = true;
    root.insertBefore(lookEl, $('#cmp-dockl'));
  }
  function panelOff() {
    lookHome();
    if (PN.el && PN.el.contains(lookEl)) LKUI.hide();
    root.classList.remove('has-pn');
    if (!PN.el || !PN.el.isConnected) return;
    if (PN.el.contains(lookEl)) { lookEl.hidden = true; root.insertBefore(lookEl, $('#cmp-dockl')); }   /* 「調べる」の面は1つだけなので元の場所へ戻す */
    PN.el.remove();
  }
  /* #869：既定の高さ。小さい画面で上の行（箇所・戻る・言語のタブ）とメモの行を引いて本文が PN_KEEP より狭くなるときは、その分だけ低くする */
  const PN_KEEP = 132;
  function pnDef() {
    const body = main.querySelector(':scope > .cmp-pane > .cmp-body'), fab = main.querySelector(':scope > .cmp-pane > .cmp-memofab');
    if (!body) return PN_DEF;
    /* #947：下端のメモのボタンは語を選んでいても出る。まだ出ていないうちから同じ高さ（44px＋余白 8px）を見込み、開いたパネルの高さが途中で変わらないようにする */
    const room = window.innerHeight - body.getBoundingClientRect().top - (fab ? fab.offsetHeight : 44) - 8 - PN_KEEP;
    return Math.max(PN_MIN, Math.min(PN_DEF, room / window.innerHeight));
  }
  function panelHeight(r) {
    const k = Math.max(0.1, Math.min(PN_MAX, r));
    root.style.setProperty('--pn-h', `${Math.round(window.innerHeight * k)}px`);
    root.classList.toggle('is-pn-full', k > 0.8);
    const g = PN.el && PN.el.querySelector('.cmp-pn-grip');
    if (g) g.setAttribute('aria-valuenow', String(Math.round(k * 100)));
  }
  function panelCreate() {
    const el = document.createElement('section');
    el.className = 'cmp-pn';
    el.id = 'cmp-pn';
    el.setAttribute('aria-label', '本文と並べて見るもの');
    el.innerHTML = '<div class="cmp-pn-top"><div class="cmp-pn-h"><span class="cmp-pn-tgt"></span>'
      + `<div class="cmp-pn-grip" role="separator" tabindex="0" aria-orientation="horizontal" aria-label="パネルの高さ（上下にドラッグで変える。下へ払うと閉じる）" aria-valuemin="${PN_MIN * 100}" aria-valuemax="${PN_MAX * 100}"></div><span class="cmp-pn-rec" role="status"></span></div>`
      + '<div class="cmp-pn-band" role="group" aria-label="本文と並べて見るもの"></div></div><div class="cmp-pn-c" id="cmp-pn-c"></div>';
    panelBind(el);
    return el;
  }
  function renderPanel() {
    if (!panelAllowed()) { panelOff(); return; }
    if (!PN.el) PN.el = panelCreate();
    const el = PN.el;
    panelKeepPos();
    if (!el.isConnected) main.appendChild(el);
    const tabs = PN_TABS, has = (id) => tabs.some((t) => t.id === id);
    if (S.panel && !has(S.panel)) S.panel = 'cmp';   /* 新約で「辞書」を開いたまま旧約へ移ったとき（PC の右の面と同じ） */
    if (PN.last && !has(PN.last)) PN.last = 'cmp';
    S.look = !S.ot && S.panel === 'dict' && LKUI.isOpen();
    if (!S.look) LKUI.hide();   /* 隠れるとスクロールの位置が読めなくなるので、閉じる・替える前に結果の位置を控える */
    const open = !!S.panel;
    if (open) PN.last = S.panel;
    syncMemoFab();   /* 下端のメモのボタン（高さを決める前に） */
    const band = el.querySelector('.cmp-pn-band');
    const key = tabs.map((t) => t.id).join();
    if (band.dataset.key !== key) {
      band.dataset.key = key;
      band.innerHTML = placeBtnHtml() + chapterLinkHtml('cmp-pn-ch') + PE.btnHtml('cmp-pn-prop') + tabs.map((t) => `<button type="button" class="cmp-pn-b" data-pn="${t.id}" aria-controls="cmp-pn-c">${t.label}</button>`).join('');
    }
    band.querySelectorAll('.cmp-pn-b').forEach((b) => { const on = b.dataset.pn === S.panel; b.classList.toggle('on', on); b.classList.toggle('was', !open && b.dataset.pn === PN.last); b.setAttribute('aria-expanded', String(on)); });
    el.classList.toggle('is-open', open);
    root.classList.toggle('has-pn', open);
    if (open) panelHeight(S.pnR || pnDef());
    const c = el.querySelector('.cmp-pn-c');
    c.querySelectorAll(':scope > .cmp-pane').forEach((x) => x.remove());
    if (open && !S.look) c.appendChild(buildPanelPane(panelUnit()));
    if (S.look && lookEl.parentElement !== c) c.appendChild(lookEl);
    syncLook();
    syncPanelRec();
  }
  /* 閉じる・タブを替える前に、読んでいた位置を控える。鍵は面にいま出ている中身（箇所・節・語）なので、同じ中身を開き直したときだけ戻る */
  function panelPosKey(pane) {
    const unit = pane.dataset.unit, body = $('.cmp-body', pane);
    if (!S.ref || !body || TEXT_UNITS.includes(unit) || unit === 'otcmp' || body.querySelector('.cmp-loading')) return '';   /* 比較は選んでいる節の頁で開く */
    const card = body.querySelector('.cmp-card.is-open');
    const what = unit === 'dict' && S.ot ? body.dataset.sel || '' : unit === 'dict' ? `${S.dictVerse}|${card ? card.dataset.vid : ''}` : `${body.dataset.v || ''}|${body.dataset.sel || ''}`;
    return `${unit}|${S.ref.book}.${S.ref.ch}|${what}`;
  }
  function panelKeepPos() {
    const pane = PN.el && PN.el.querySelector('.cmp-pn-c > .cmp-pane');
    const k = pane && pane.offsetParent !== null ? panelPosKey(pane) : '';
    if (k) PN.pos.set(k.split('|')[0], { k, top: $('.cmp-body', pane).scrollTop });
  }
  function panelRestorePos(pane) {
    const was = PN.pos.get(pane.dataset.unit), body = $('.cmp-body', pane);
    if (was && was.k === panelPosKey(pane)) { body.scrollTop = was.top; if (pane.dataset.unit === 'dict') placeDock(body, { still: true, force: true }); }
    else if (S.selVid && pane.dataset.unit !== 'word' && pane.dataset.unit !== 'witness') revealSelected(body);
  }
  /* 対象の語（本文に無ければ節）がパネルに隠れているときだけ、見える位置まで土台の本文を寄せる。
     選んでいないとき・ほぼ全画面のときは動かさない。本文を描いている途中なら、描き終わりにやり直す（renderUnit） */
  function revealTarget() {
    PN.reveal = false;
    if (!S.panel || !S.selMade || !isMobile()) return;
    const body = main.querySelector(':scope > .cmp-pane > .cmp-body');
    if (!body) return;
    if (body.querySelector(':scope > .cmp-loading')) { PN.reveal = true; return; }
    const t = S.selVid ? S.byVid.get(S.selVid) : null;
    const word = t && [...body.querySelectorAll(`[data-token-id="${CSS.escape(String(Number(t.tokenId)))}"], [data-seg~="${CSS.escape(String(Number(t.tokenId)))}"]`)].find((x) => x.offsetParent);
    const otWord = S.ot && [...body.querySelectorAll('[data-red-w].on, [data-lxx-w].on')].find((x) => x.offsetParent);   /* #956 */
    let box = null;
    if (word || otWord) box = (word || otWord).getBoundingClientRect();
    else {
      const list = verseEls(body).filter((x) => x.el.offsetParent);
      const i = list.findIndex((x) => x.from <= S.selVerse && x.to >= S.selVerse);
      if (i < 0) return;
      const a = list[i].el.getBoundingClientRect();
      /* 続けて読む形は節番号の印しか無いので、次の節番号の行までをその節とみる */
      const nx = list[i].el.matches('.cmp-run-v, .cmp-vh') && list[i + 1] ? list[i + 1].el.getBoundingClientRect() : null;
      box = { top: a.top, bottom: Math.max(a.bottom, nx ? nx.bottom : a.bottom) };
    }
    const br = body.getBoundingClientRect();
    /* パネルは上がる動きの途中なので、位置ではなく高さから上端を出す。本文に重なる下端のボタン（#883）の下にも入れない */
    const fab = body.parentElement.querySelector(':scope > .cmp-memofab');
    const top = br.top + 12, bottom = Math.min(br.bottom, window.innerHeight - PN.el.offsetHeight - (fab ? fab.offsetHeight + 4 : 0)) - 12;
    if (bottom - top < 40) return;
    if (box.top < top) body.scrollTop -= top - box.top;
    else if (box.bottom > bottom) body.scrollTop += Math.min(box.bottom - bottom, box.top - top);
  }

  /* 見出しの表示（label）は節が先で、語はその右（節の場所が、語を開いても閉じても動かないように）。
     メモの対象（PC の「メモ」とスマホの見出しの表示）：選んでいる語。無ければ見ている節。旧約は節だけ */
  function panelRecTarget() {
    if (!S.ref) return null;
    const t = selectedToken(), book = S.ref.book, ch = Number(S.ref.ch);
    if (t && t.lemma) return { verse: Number(t.verse), short: `<span lang="grc">${esc(t.lemma)}</span>`, vid: t.verseId, label: `${ch}:${Number(t.verse)} <span lang="grc">${esc(t.lemma)}</span>`, name: `${t.lemma}（${ch}:${Number(t.verse)}）` };
    const v = Number(faceVerse());
    if (!Number.isInteger(v) || v < 1) return null;
    const w = otWordHtml();   /* #959：旧約も、見出しには選んでいる語まで出す（メモは節に付くので name は節のまま） */
    return { verse: v, short: w, vid: null, label: `${ch}:${v}${w ? ` ${w}` : ''}`, name: `${ch}:${v}` };
  }
  /* 語のメモに使う語のカード。辞書の面に出ていない語は、その語だけ読む */
  const recCard = (vid) => _dictCards.get(vid) || (PN.card && PN.card.vid === vid ? PN.card : null);
  async function loadRecCard(vid) {
    const t = S.byVid.get(vid);
    const g = ++PN.recGen;
    PN.card = null;
    let card = null;
    try {
      const [senseMap, alias, proper] = await Promise.all([dictData.senseMap(), dictData.alias(), dictData.proper()]);
      await ensureLemmas(CD.lemmaStrongsFor([t], senseMap, alias));
      card = dictCards([t], senseMap, alias, proper)[0] || null;
      if (g === PN.recGen) PN.card = card;
    } catch (_) { /* 語義を読めない間は開けないまま（もう一度押すとやり直す） */ }
    return card;
  }
  /* 「メモ」の置き場（PC はヘッダーの右上。#944。どの列を出していても残る）。スマホはパネルの見出しの対象だけ */
  function syncPanelRec() {
    const host = isMobile() ? S.panel && PN.el : $('#cmp-bar');
    const box = host ? host.querySelector('.cmp-pn-rec') : null;
    if (!box) return;
    const g = panelRecTarget();
    const tgt = box.parentElement.querySelector('.cmp-pn-tgt');
    /* #887：比較のタブで、送りの行に同じ節が出ているときは節を重ねて出さない（語を選んでいるときは語だけ） */
    const paged = isMobile() && S.panel === 'cmp' ? PN.el.querySelector('.cmp-pn-c .cmp-body.cmp-paged') : null;
    /* #941：PC の見出しには出さない（選んだ語は辞書の語の下線、節は本文で分かる。メモの対象はボタンの aria-label） */
    const lab = !g || !isMobile() ? '' : paged && Number(paged.dataset.pgv) === g.verse ? g.short : g.label;
    if (tgt && tgt.innerHTML !== lab) tgt.innerHTML = lab;
    /* #947：スマホは下端のメモのボタンだけ。PC も記録の一覧を出している間は、一覧の先頭の入力欄だけ */
    const off = !g || (!collReady() && COLL.state !== 'error');
    const h = isMobile() || S.recView ? ''
      : `<button type="button" class="app-btn app-btn--sm app-btn--icon" data-pnrec="memo" aria-label="メモ${g ? `（${esc(g.name)}）` : ''}" title="メモ"${off ? ' disabled' : ''}>${ICO('memo', 20)}</button>`;
    if (box.dataset.h === h) return;
    const had = box.contains(document.activeElement);
    box.dataset.h = h;
    box.innerHTML = h;
    if (had) { const b = box.querySelector('button:not([disabled])'); if (b) b.focus({ preventScroll: true }); }
  }
  /* PC の「メモ」：語を選んでいれば語のメモ、なければ節のメモ（スマホの下端のボタンと同じ記録） */
  function openPnMemo() {
    const g = panelRecTarget();
    if (!g || !recReady()) return;
    if (g.vid) openWordRec(g.vid); else openMemo(g.verse);
  }
  function buildPanelPane(unit) {
    const pane = document.createElement('section');
    pane.className = 'cmp-pane';
    pane.dataset.unit = unit;
    pane.dataset.idx = '1';
    const cmp = unit === 'text' || unit === 'otcmp';
    const head = cmp ? `<header class="cmp-pane-h cmp-text-h cmp-pill-h">${pagerHtml()}${mobileMatBtnHtml(unit, 1)}</header>`
      : unit === 'word' ? wordHeadHtml() : unit === 'witness' ? witHeadHtml() : '';
    pane.innerHTML = `${head}<div class="cmp-body" tabindex="-1"></div>`;
    renderUnit(unit, $('.cmp-body', pane), S.gen);
    return pane;
  }
  /* タブを開く・替える・閉じる（tab＝null）。土台の本文は描き直さない */
  function setPanel(tab) {
    const next = tab || null;
    if (S.panel === next) return;
    if (next && !S.panel) S.pnR = null;   /* 開くときは既定の高さから */
    S.panel = next;
    renderPanel();
    revealTarget();
  }
  /* 利用者の操作で閉じる（選んだ語・節とタブは残す） */
  function closePanel() {
    const b = PN.el && PN.el.contains(document.activeElement) ? PN.el.querySelector(`[data-pn="${S.panel}"]`) : null;
    setPanel(null);
    if (b) b.focus({ preventScroll: true });
  }
  /* 本文の語・ホームの「語から開く」：選んだ語の塊を開いて見せる。辞書を開いているときは、語だけ替わる（syncDict） */
  function openDictPanel(vid) {
    if (!vid || S.selVid !== vid || !isMobile() || S.ot) return;
    const was = S.panel === 'dict' && !!PN.el.querySelector('.cmp-pane[data-unit="dict"]');
    LKUI.toHome();   /* #903：結果・条件の質問を出していても、押した語の塊へ */
    if (was) { revealTarget(); return; }
    S.revealVid = vid;
    if (S.panel === 'dict') { renderPanel(); revealTarget(); } else setPanel('dict');
  }
  function panelBind(el) {
    const top = el.querySelector('.cmp-pn-top');
    const grip = el.querySelector('.cmp-pn-grip');
    const ratio = () => S.pnR || pnDef();
    const setR = (r) => { S.pnR = Math.max(PN_MIN, Math.min(PN_MAX, r)); panelHeight(S.pnR); };
    const toggle = () => setR(ratio() >= PN_MAX - 0.02 ? pnDef() : PN_MAX);
    let st = null;
    top.addEventListener('pointerdown', (e) => {
      PN.moved = false;
      if (e.button > 0 || (!S.panel && !PN.last)) return;
      st = { id: e.pointerId, y: e.clientY, shut: !S.panel, r: ratio(), now: ratio(), pts: [[e.timeStamp, e.clientY]] };
    });
    /* 動き・離しは window で受ける：速く動かすと、最初の動きがもう見出しの外に出ているため */
    window.addEventListener('pointermove', (e) => {
      if (!st || e.pointerId !== st.id) return;
      const dy = e.clientY - st.y;
      if (!PN.moved) {
        if (Math.abs(dy) < 6) return;
        PN.moved = true;
        if (!st.shut) el.classList.add('is-drag');
        try { top.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
      }
      if (st.shut) return;
      st.pts.push([e.timeStamp, e.clientY]);
      st.now = Math.min(PN_MAX, st.r - dy / window.innerHeight);
      panelHeight(st.now);
    });
    const end = (e, cancel) => {
      if (!st || e.pointerId !== st.id) return;
      const s0 = st;
      st = null;
      el.classList.remove('is-drag');
      if (!PN.moved) return;
      if (s0.shut) { if (!cancel && s0.y - e.clientY > 24) { setPanel(PN.last); } return; }   /* #776：閉じた帯を上へ払うと、最後に見ていたタブで開く */
      if (cancel) { panelHeight(s0.r); return; }
      /* 離す直前（100ms）の速さで「払った」かを見る */
      const p = s0.pts.filter((x) => e.timeStamp - x[0] <= 100);
      const v = p.length ? (e.clientY - p[0][1]) / Math.max(1, e.timeStamp - p[0][0]) : 0;
      if (s0.now < PN_MIN || (v > PN_FLICK && e.clientY > s0.y)) closePanel();
      else setR(v < -PN_FLICK ? PN_MAX : s0.now);
    };
    window.addEventListener('pointerup', (e) => end(e, false));
    window.addEventListener('pointercancel', (e) => end(e, true));
    /* 指のドラッグをブラウザのスクロール（慣性）として扱わせない。扱われると、払って閉じた直後の最初のタップが効かない（Chromium で確認） */
    top.addEventListener('touchmove', (e) => { if (st && e.cancelable) e.preventDefault(); }, { passive: false });
    top.addEventListener('click', (e) => {
      if (PN.moved) { PN.moved = false; return; }   /* ドラッグの終わりの click は、押したことにしない */
      if (e.target.closest('[data-act="place"]')) { setPlaceSheet(!S.placeOpen); return; }   /* 閉じている帯の左端の箇所 */
      const b = e.target.closest('[data-pn]');
      if (b) { if (b.dataset.pn === S.panel) closePanel(); else setPanel(b.dataset.pn); return; }
      if (e.target === grip) toggle();
    });
    grip.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') setR(ratio() + 0.08);
      else if (e.key === 'ArrowDown') setR(ratio() - 0.08);
      else if (e.key === 'Home') setR(PN_MIN);
      else if (e.key === 'End') setR(PN_MAX);
      else if (e.key === 'Enter' || e.key === ' ') toggle();
      else return;
      e.preventDefault(); e.stopPropagation();
    });
  }
  window.addEventListener('resize', () => { if (S.panel && isMobile()) panelHeight(S.pnR || pnDef()); });
  function selectVerse(v) {
    if (!S.verses.includes(v)) return;
    if (isMobile()) { S.wd = null; S.wit = null; }
    S.selVid = null;
    if (S.ot) setOtWord(null, null);   /* #956：節を選ぶと語が外れる（新約と同じ） */
    S.selVerse = v;
    S.selMade = true;
    syncDict({ scroll: false });
    applyHighlights();
    collSyncTarget();
    selSynced();
  }
  /* #771：節の選択をやめる（メモの対象は、この箇所全体に戻る）。右の欄に出している節の内容はそのまま */
  function clearVerse() {
    S.selVid = null;
    S.selMade = false;
    syncDict({ scroll: false });
    applyHighlights();
    collSyncTarget();
  }
  /* 辞書の面：選択節が替わったら差し替え、選択トークンのカードを表示位置に出して展開する */
  async function syncDict({ scroll }) {
    syncXref();   /* #685：相互参照（右の面の列・本文の面の中の節）は選択中の節に追随する */
    for (const body of document.querySelectorAll('.cmp-pane[data-unit="dict"] .cmp-body')) {
      if (S.ot) { renderOtDict(body); continue; }
      if (body.dataset.dv !== String(S.selVerse) || S.dictVerse !== S.selVerse || !body.querySelector('.cmp-cards')) await renderDict(body, S.gen);
      applyHighlights();
      if (scroll && S.selVid) revealSelected(body);
    }
  }
  function applyHighlights() {
    const t = S.selVid ? S.byVid.get(S.selVid) : null;
    const tid = t ? String(Number(t.tokenId)) : null;
    main.querySelectorAll('.cmp-sel').forEach((el) => el.classList.remove('cmp-sel'));
    main.querySelectorAll('.cmp-vsel').forEach((el) => el.classList.remove('cmp-vsel'));
    if (tid) main.querySelectorAll(`[data-token-id="${tid}"], [data-seg~="${tid}"]`).forEach((el) => el.classList.add('cmp-sel'));
    /* #771：利用者が選んでいない節（箇所を開いた直後の先頭節）には、選択の見た目を付けない（メモの対象＝この箇所全体と一致させる） */
    if (S.selMade && S.selVerse != null) {
      main.querySelectorAll(`.cmp-tr[data-v="${S.selVerse}"], .cmp-vh[data-v="${S.selVerse}"], .cmp-run-v[data-v="${S.selVerse}"]`).forEach((el) => el.classList.add('cmp-vsel'));
      if (!isMobile()) main.querySelectorAll(`:scope > .cmp-pane:is([data-idx="0"], [data-insp]) :is(.cmp-verse, .red-view .red-v)[data-v="${S.selVerse}"]`).forEach((el) => el.classList.add('cmp-vsel'));   /* #901：本文の1節の行。#941：比較のタブも */
      main.querySelectorAll('.cmp-role section.sd-sentence[data-vs]').forEach((sec) => {
        if (Number(sec.dataset.vs) <= S.selVerse && Number(sec.dataset.ve) >= S.selVerse) sec.classList.add('cmp-vsel');
      });
    }
    const diffOpen = !!S.selVid && !!S.selDiff && !!main.querySelector(`.cmp-dna .cmp-card[data-vid="${CSS.escape(S.selVid)}"]`);
    const keep = rowKeep();
    main.querySelectorAll('.cmp-card').forEach((card) => {
      const open = !!S.selVid && card.dataset.vid === S.selVid && !!card.closest('.cmp-dna') === diffOpen;
      card.classList.toggle('is-open', open);
      card.classList.toggle('cmp-sel', open);
      const btn = card.querySelector('.cmp-card-h');
      if (btn) btn.setAttribute('aria-expanded', String(open));
    });
    keep();
    dockAll();   /* #924 */
    /* #616：「1節を選ぶ」の数字ボタンは押下状態を持つ（選択中の節が分かる） */
    main.querySelectorAll('.cmp-vh').forEach((b) => b.setAttribute('aria-pressed', String(S.selMade && Number(b.dataset.v) === S.selVerse)));
    syncMemoFab();    /* #740 */
    syncPanelRec();   /* #776 */
    followWord();     /* #922 */
  }
  /* 面の中のクリック：リーダー部品の既定の動作（StudyPanel を開く等）は捕捉段階で止め、この画面の選択に置き換える */
  main.addEventListener('click', (e) => {
    const pane = e.target.closest('.cmp-pane');
    if (!pane || e.target.closest('.cmp-lookup')) return;   /* 調べた結果・条件の質問の面の操作は compare-lookup.js が受ける */
    const wb = e.target.closest('[data-word]');   /* #922：「もう少し見る」と、語の詳細の「← 戻る」「×」 */
    const en = e.target.closest('[data-entry]');   /* #930（PC）：入口の本体は「用例」の列。修飾キーつきはブラウザの既定（新しいタブ） */
    if (en && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) { e.stopPropagation(); e.preventDefault(); openEntry(en.dataset.vid, en.dataset.entry); return; }
    if (en || e.target.closest('[data-entry-tab]') || (wb && wb.tagName === 'A')) { e.stopPropagation(); return; }   /* #923：新しいタブで開く（既定の動作のまま） */
    if (wb) { e.stopPropagation(); e.preventDefault(); if (pane.dataset.unit === 'witness') closeWitness(); else closeWord(); return; }
    if (e.target.closest('[data-wit-tab]')) { e.stopPropagation(); return; }   /* #948：↗ は新しいタブ（既定の動作のまま） */
    const wt = e.target.closest('[data-wit]');   /* #948：背景と証言 */
    if (wt && wt.dataset.wit === 'open' && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) { e.stopPropagation(); return; }
    if (wt) {
      e.stopPropagation(); e.preventDefault();
      if (wt.dataset.wit === 'open') openWitness(wt.dataset.id);
      else if (wt.dataset.wit === 'more') witMore(wt.dataset.lane);
      else if (wt.dataset.wit === 'help') {   /* #986：開閉だけ（描き直さない） */
        const open = wt.getAttribute('aria-expanded') !== 'true';
        wt.setAttribute('aria-expanded', String(open));
        wt.closest('[data-lane]').querySelector('.cmp-wit-help').hidden = !open;
      }
      else witRecord(wt);
      return;
    }
    /* #693：ヘブライ語の語チップ・詳細を閉じる */
    const rw = e.target.closest('[data-red-w]');
    if (rw && S.heb && S.heb.data) { e.preventDefault(); tapOtWord('heb', rw.dataset.redW, rw); return; }
    const lw = e.target.closest('[data-lxx-w]');   /* #758：七十人訳の語 */
    if (lw) { e.preventDefault(); e.stopPropagation(); const wid = lw.dataset.lxxW; S.lxxFrom = lw.closest('.cmp-body'); if (tapOtWord('lxx', wid, lw)) recordViewed([CV.lxxWord(S.ref, S.lxx, wid)]); return; }
    if (e.target.closest('[data-lxx-d="close"], [data-red="close"]')) { e.preventDefault(); e.stopPropagation(); closeOtWord(); return; }
    if (e.target.closest('a, select, .cmp-pane-h, .cmp-insp-2')) {
      /* #723：比較の前・次の節 */
      const pg = e.target.closest('[data-act="pg-prev"], [data-act="pg-next"]');
      if (pg) { e.preventDefault(); const b2 = $('.cmp-body.cmp-paged', pane); if (b2) pageStep(b2, pg.dataset.act === 'pg-next' ? 1 : -1); return; }
      const cx = e.target.closest('[data-act="tab-x"], [data-act="col-x"], [data-act="col-add"], [data-act="col-pick"]');   /* #944・#955：タブの×・列を閉じる・＋と、中身の一覧 */
      if (cx) {
        e.preventDefault(); e.stopPropagation();
        if (cx.dataset.act === 'tab-x') closeTab(cx.dataset.tab, pane.dataset.col);
        else if (cx.dataset.act === 'col-x') closeCol(cx.dataset.col);
        else if (cx.dataset.act === 'col-add') colMenuOpen(cx);
        else addCol(cx.dataset.v, cx.closest('.cmp-colm').dataset.col);
        return;
      }
      /* #966：本文タブ・見方の切り替え・翻訳を追加 */
      const bx = e.target.closest('[data-act^="bt"]');
      if (bx) {
        e.preventDefault(); e.stopPropagation();
        const a = bx.dataset.act, c = colAt(bx);
        if (a === 'bt') { bodyGo(c, bx.dataset.k); btFocus(c); }
        else if (a === 'bt-x') btClose(c, bx.dataset.k);
        else if (a === 'bt-view') { const k = bx.dataset.k; bodyGo(c, readNow(c) === k && !(c === readCol() && S.roleLayer) ? MAT_GREEK : k); btFocus(c, `[data-act="bt-view"][data-k="${k}"]`); }
        else if (a === 'bt-add') btMenuOpen(bx);
        else if (a === 'bt-pick') btPick(bx.closest('.cmp-colm').dataset.col, bx.dataset.v);
        else if (a === 'bt-import') { const from = bx.closest('.cmp-colm').dataset.col, opener = bx.closest('.cmp-colm').previousElementSibling; colMenuClose(); openMineMgr(opener); if (MP.open) MP.bt = { from, got: null }; }
        return;
      }
      if (e.target.closest('[data-act="rec-back"]')) { e.preventDefault(); closeCollected(); return; }
      /* #682：語の役割で読む（独立レイヤー）への入口と戻り */
      if (e.target.closest('[data-act="role-open"]')) { e.preventDefault(); setRoleLayer(true); return; }
      if (e.target.closest('[data-act="role-back"]')) { e.preventDefault(); setRoleLayer(false); return; }
      /* #869：言語のタブ */
      const lt = e.target.closest('[data-act="ltab"], [data-act="ltab-x"]');
      if (lt) { e.preventDefault(); e.stopPropagation(); if (lt.dataset.act === 'ltab') langTabGo(lt.dataset.k); else langTabClose(lt.dataset.k); return; }
      /* #719：スマホの材料のシートを閉じる（×・背景） */
      if (e.target.closest('[data-act="sheet-close"]')) { e.preventDefault(); closeTextMenus(); return; }
      /* メニューの中身は描き直すので、押したボタンは外れる。文書の「外を押したら閉じる」に届かせない（メニューは開いたまま） */
      if (e.target.closest('.cmp-tmenu [data-act="mats-all-tr"]')) { e.preventDefault(); e.stopPropagation(); if (S.ot) otToggleAll(); else toggleAllTranslations(); return; }
      /* #867：シートから取り込みを開く（今開いている書・章が対象） */
      const mi = e.target.closest('.cmp-tmenu [data-act="mats-import"]');
      if (mi) { e.preventDefault(); e.stopPropagation(); openMineMgr(mi); MP.fromMats = MP.open; return; }
      /* 比較・関連・辞書のタブ */
      const it = e.target.closest('[data-itab]');
      if (it) {
        e.preventDefault();
        const sheet = it.dataset.itab === 'cmp' && !isMobile(), c = pane.dataset.col;
        if (sheet) e.stopPropagation();   /* 「外を押したら閉じる」に届かせない */
        if (it.classList.contains('on')) { if (sheet) toggleCmpSheet(pane); return; }
        /* #955：同じ中身の列がほかにあっても、押した列のタブを切り替える */
        S.recView = false;
        if (it.dataset.itab === 'dict') S.otDict = true;   /* #956 */
        recols(c === INSP ? { insp: Object.assign({}, cfg.insp, { tab: it.dataset.itab }) } : null);
        colShow(c);
        /* #954：ほかのタブから来たときは比較だけを出す（翻訳を選ぶ面は、比較を出しているときにもう一度押すと開く） */
        const p = colPane(c), nb = p && p.querySelector(`.cmp-itab[data-itab="${it.dataset.itab}"]`);
        if (nb) nb.focus({ preventScroll: true });
        return;
      }
      /* 本文の面のメニュー（#603 追加仕様） */
      const mb = e.target.closest('.cmp-tmenu-b');
      if (mb) {
        const menu = mb.parentElement.querySelector('.cmp-tmenu');
        closeTextMenus(menu);
        setViewOpen(false);
        menu.hidden = !menu.hidden;
        mb.setAttribute('aria-expanded', String(!menu.hidden));
        return;
      }
      return;
    }
    const vd = e.target.closest('[data-act="vd-go"]');
    if (vd) { e.stopPropagation(); e.preventDefault(); naGo(Number(vd.dataset.v)); return; }   /* #726：本文の違いの印 → 1節ずつのその節 */
    const lk = e.target.closest('[data-link]');
    if (lk) { e.stopPropagation(); e.preventDefault(); linkAction(lk); return; }
    const kb = e.target.closest('[data-lk]');
    if (kb) { e.stopPropagation(); e.preventDefault(); (kb.dataset.lk === 'run-token' ? lookUI() : LKUI).act(kb); return; }   /* #739：語の詳細の中の「調べる」の入口 */
    const hb = e.target.closest('[data-hl]');
    if (hb) { e.stopPropagation(); e.preventDefault(); hlAction(hb); return; }
    const cb = e.target.closest('[data-coll]');
    if (cb) { e.stopPropagation(); collAction(cb); return; }
    if (e.target.closest('.cmp-coll-form, .cmp-coll-ed, .cmp-coll-copyfb')) { e.stopPropagation(); return; }
    const mb = e.target.closest('[data-mine]');
    if (mb) { e.stopPropagation(); mineAction(mb, mb.closest('.cmp-body')); return; }
    if (e.target.closest('.cmp-mine-ed, .cmp-mine-ctl, .cmp-mine-pend')) { e.stopPropagation(); return; }
    const card = e.target.closest('.cmp-card');
    if (card) {
      e.stopPropagation();
      const x = e.target.closest('.cmp-card-x');
      if (x || e.target.closest('.cmp-card-h')) {
        if (x) { clearToken(); $('.cmp-card-h', card).focus({ preventScroll: true }); }
        else if (card.classList.contains('is-open')) { S.selVid = null; applyHighlights(); }
        else selectToken(card.dataset.vid, { fromDict: true, lane: pane.dataset.unit, inDiff: !!card.closest('.cmp-dna') });
      }
      return;
    }
    const tok = e.target.closest('[data-token-id], [data-seg]');   /* #876：訳文の区間は、対応する先頭の語 */
    if (tok) {
      e.stopPropagation(); e.preventDefault();
      const t = S.byTid.get(String(Number(tok.dataset.tokenId || tok.dataset.seg.split(' ')[0])));
      /* #930（PC）：辞書でその語が開いているときに本文で同じ語を押すと閉じる（別のタブにいるときは、辞書で開く） */
      if (t && !isMobile() && S.selVid === t.verseId && [...document.querySelectorAll('.cmp-pane[data-unit="dict"] .cmp-card.is-open > .cmp-card-h')].some((c) => c.getClientRects().length)) { clearToken(); return; }
      if (t) selectToken(t.verseId, { lane: pane.dataset.unit, reveal: true });   /* #616：辞書のタブで該当行を開く */
      if (t && isMobile() && TEXT_UNITS.includes(pane.dataset.unit)) openDictPanel(t.verseId);   /* #776：スマホはパネルの「辞書」をその語で開く */
      return;
    }
    const vh = e.target.closest('.cmp-vh, .da-ref');
    if (vh) {
      e.stopPropagation(); e.preventDefault();
      const v = Number(vh.dataset.v || vh.textContent.trim());
      if (!Number.isFinite(v)) return;
      const again = S.selMade && !S.selVid && S.selVerse === v;
      if (panelAllowed()) {   /* #776：スマホはパネルの「関連」をその節で開く（開いているときにもう一度押すと、選択をやめる） */
        if (again && S.panel === 'xref') { clearVerse(); return; }
        if (!again) selectVerse(v);
        setPanel('xref');
        revealTarget();
      } else if (again) clearVerse(); else selectVerse(v);   /* #771：選んでいる節の番号をもう一度押すと、選択をやめる */
      return;
    }
    /* #616：訳文の箱はクリックしても何もしない（#876：対応付けのある区間は上で受ける。選択を変えない。見た目もクリック不可） */
    const tr = e.target.closest('.cmp-tr[data-v]');
    if (tr) { e.stopPropagation(); return; }
    const sec = e.target.closest('.cmp-role section.sd-sentence');
    if (sec) {
      e.stopPropagation(); e.preventDefault();
      const v = Math.max(Number(sec.dataset.vs), S.ref.from);
      if (Number.isFinite(v)) selectVerse(Math.min(v, S.ref.to));
      return;
    }
    /* 面の中のそれ以外の操作（リーダー部品の内部ハンドラ）は止める */
    if (e.target.closest('.cmp-body')) e.stopPropagation();
  }, true);

  main.addEventListener('change', (e) => {
    if (viewChange(e.target)) return;   /* #771：本文の「表示」 */
    if (e.target.matches('.cmp-coll-f, .cmp-coll-t')) { collRangeInput(e.target); return; }
    const pane = e.target.closest('.cmp-pane');
    if (!pane) return;
    if (e.target.name === 'cmp-read') setRead(e.target);   /* #719：スマホの「読む」のシート */
    else if (e.target.name === 'cmp-otread') setOtRead(e.target);
    else if (e.target.name === 'cmp-otmat') otLanesFromMenu(e.target);
    else if (e.target.name === 'cmp-mat') {
      const menu = e.target.closest('.cmp-tmenu');
      let on = [...menu.querySelectorAll('input[name="cmp-mat"]:checked')].map((x) => x.value).filter(validMat);
      /* #867：置き場所を通して出ている訳の行は、構成には入れない。その行を外したときは、置き場所を中の訳の名前に置き換えて、その訳だけを外す */
      const viaSlot = slotFilled();
      if (viaSlot.has(e.target.value) && !e.target.checked) {
        on = cfg.mats.flatMap((k) => {
          const ls = isSlot(k) ? expandSlots([k]) : [k];
          return ls.includes(e.target.value) ? ls.filter((x) => x !== e.target.value) : [k];
        }).filter((k, i, a) => a.indexOf(k) === i);
      } else on = on.filter((k) => !viaSlot.has(k)).concat(cfg.mats.filter(isSlot));   /* 置き場所は一覧に行が無いので、そのまま残す */
      if (!expandSlots(on).some((k) => !isSlot(k))) { e.target.checked = true; return; } /* 材料は最低1つ */
      /* #723：はじめの3問で決めた並び（matsKeep）は保つ。新しく選んだものは末尾に足す */
      if (cfg.matsKeep) on = cfg.mats.filter((k) => on.includes(k)).concat(on.filter((k) => !cfg.mats.includes(k)));
      /* #936：切り替える前の一覧の並びを順として保存する（外しても付け直しても位置が変わらないように） */
      const full = matList().full;
      setConfig({ mats: on, order: savedOrder(cfg.order, full, full) }, { rerender: 'cmp' });
      refreshSettings();   /* 目安文・列並びの可否・取り込んだ訳の行を写し直す（メニューは開いたまま） */
    }
    else if (e.target.matches('.cmp-mine-view') && colAt(pane) !== 'read') setReadCol(colAt(pane), e.target.value === MINE_SET_VIEW ? 'mine' : `mine:${e.target.value}`);
    else if (e.target.matches('.cmp-mine-view')) { mineViewSel = { key: mineChKey(), view: e.target.value }; mineLaneRefresh(); }
  });
  /* 入力のポップアップ（#708）の中の変更：「自分の訳としてコピーに入れる」の印・確認画面の開始節 */
  function mineChange(t) {
    /* #689：「自分の訳としてコピーに入れる」の印（この端末だけに保存。アカウントへは送らない） */
    if (t.matches('.cmp-mine-ownck')) {
      const label = t.dataset.label || '';
      const on = t.checked;
      if (!label || !ownSet(label, on)) { t.checked = !on; rerenderMine('印を保存できませんでした（このブラウザに保存できません）。'); return; }
      rerenderMine(on ? `「${label}」を自分の訳として、「書き出す」の翻訳にはじめから選びます。` : `「${label}」の印を外しました。`);
      collRefresh();
      return;
    }
    if (t.matches('.cmp-mine-start') && mineReview) { const n = Math.floor(Number(t.value)); if (n >= 1 && n !== mineReview.start) { mineReview.start = n; rerenderMine(''); } }
  }

  /* スマホ幅の土台の面（本文・記録）の単位を替える */
  /* #666：本文の面のタブを替えるときは、その面の本文の位置（と選択中の節）を、新しいタブの面へ引き継ぐ（#664 の位置の控えは単位ごとなので、
     替わる2つの単位の控えを入れ替える） */
  function tabAnchors(from, to) {
    const a = captureAnchors();
    if (!TEXT_UNITS.includes(from) || !TEXT_UNITS.includes(to) || from === to) return a;
    const x = a[from], y = a[to];
    delete a[from]; delete a[to];
    if (x) a[to] = x;
    if (y) a[from] = y;
    return a;
  }
  function setPaneUnit(idx, unit) {
    const m = Object.assign({}, cfg.m);
    const anchors = tabAnchors(visibleUnits()[0], unit);
    if (idx === 0) { if (unit === m.lower) m.lower = m.lane; m.lane = unit; }
    else { if (unit === m.lane) m.lane = m.lower; m.lower = unit; }
    if (TEXT_UNITS.includes(unit)) m.text = unit;   /* #666：下部ナビの［本文］で戻るタブ */
    setConfig({ m }, { rerender: 'all', anchors });
  }
  /* 比較・関連・辞書のどれかを見せる：自分の列があればそこ、タブの列にあればそのタブ、無ければ列を足す。中央の本文は描き直さない */
  function openInspector({ tab } = {}) {
    if (isMobile()) return;
    const t = tab || inspTab();
    if (t === 'dict') S.otDict = true;
    const c = colOf(t);
    S.recView = false;
    if (!c) openCol(t);
    else {
      recols(c === INSP && cfg.insp.tab !== t ? { insp: Object.assign({}, cfg.insp, { tab: t }) } : null);
      colShow(c);
    }
  }
  /* 記録の一覧を閉じて、前のタブへ戻る */
  function closeCollected() {
    if (!S.recView) return;
    S.recView = false;
    recols();
    const b = main.querySelector('.cmp-side [data-side-act="rec"]');
    if (b) b.focus({ preventScroll: true });
  }
  /* 取り込んだ訳の管理を開く。#708：本文の面の中ではなく、入力のポップアップ（PC は中央、スマホは全画面シート）で開く。
     本文の面・箇所・選択・スクロール位置はそのまま。trigger＝閉じたときにフォーカスを戻す要素（メニューの中のボタンなら、そのメニューの開閉ボタン） */
  function openMineMgr(trigger) {
    let back = trigger || document.activeElement;
    const menu = back && back.closest && back.closest('.cmp-tmenu');
    if (menu) back = menuOpener(menu) || back;
    const sp = $('#cmp-settings');
    if (sp && !sp.hidden && back && sp.contains(back)) back = settingsBtn() || back;
    closeTextMenus();
    if (sp && !sp.hidden) { sp.hidden = true; const b = settingsBtn(); if (b) b.setAttribute('aria-expanded', 'false'); }
    openMinePop(back);
  }
  /* #666：「○○を読む」の選択を替える。タブの名前も変わるので面を組み直す（本文の位置は控えて当て直す。#771：取り込み・管理の入口は記録タブだけ） */
  function setRead(sel) {
    const v = sel.value;
    if (!validRead(v) || v === cfg.read) return;
    setConfig(Object.assign({ read: v, cv: readKeep() }, isMobile() ? { tabs: tabsFrom(cfg.tabs, cfg.mats, v) } : {}), { rerender: 'all' });   /* #869：スマホは選んだ言語がタブに加わる */
  }
  /* #666：「訳文をすべて選ぶ」（旧「全訳」の置き換え）。#893：全部選ばれている間は「訳文をすべて外す」。
     対象は一覧の「訳文」の組だけ。原文（ギリシャ語・語順・文の構造）と手元の訳は、選ぶときも外すときも触らない（本人の決定 2026-12-27） */
  /* #936：三本線で動かした一覧の並びを保存する。新約は構成の order、旧約は端末の { heb, off, order }。メニューは開いたまま */
  const matRowKeys = (menu) => [...menu.querySelectorAll('.cmp-mat-row')].map((x) => x.dataset.k);
  function commitOrder(menu) {
    const rows = matRowKeys(menu), top = menu.scrollTop;
    if (S.ot) {
      const o = otLanesLoad();
      otLanesSave({ heb: o.heb, off: o.off, order: savedOrder(o.order, otList(otLanesNow()).full, rows) });
      otLanesRedraw();
    } else {
      setConfig({ order: savedOrder(cfg.order, matList().full, rows) }, { rerender: 'cmp' });
      refreshSettings();
    }
    menu.scrollTop = top;
  }
  /* 上下キー：1つずつ動かす（動かした行の三本線にフォーカスを戻す） */
  function matKeyMove(handle, d) {
    const row = handle.closest('.cmp-mat-row'), menu = handle.closest('.cmp-tmenu');
    const other = d < 0 ? row.previousElementSibling : row.nextElementSibling;
    if (!other) return;
    if (d < 0) row.after(other); else row.before(other);
    const k = row.dataset.k;
    commitOrder(menu);
    const next = [...menu.querySelectorAll('.cmp-mat-row')].find((x) => x.dataset.k === k);
    if (next) $('.cmp-mat-h', next).focus();
  }
  /* 指・マウスのドラッグ。#937：ドラッグ中は DOM を組み替えない。つかんだ行だけが translateY で指に付き、間の行は1行分ずれて空きを作る
     （なめらかさは CSS の .is-sorting）。行の組み替え・保存・比較の描き直しは、離したときに1回だけ。上下の端に寄せると一覧を送る */
  function matDrag(e, handle) {
    const row = handle.closest('.cmp-mat-row'), list = row.parentElement, menu = handle.closest('.cmp-tmenu');
    const id = e.pointerId, y0 = e.clientY, grab = e.clientY - row.getBoundingClientRect().top;
    let y = y0, moved = false, raf = 0;
    let rows = null, box = null, from = 0, to = 0;   /* box＝動かす前の各行の位置（一覧の上端から） */
    const EDGE = 64;
    const start = () => {
      const lt = list.getBoundingClientRect().top;
      rows = [...list.children];
      box = rows.map((el) => { const r = el.getBoundingClientRect(); return { top: r.top - lt, h: r.height }; });
      from = to = rows.indexOf(row);
      list.classList.add('is-sorting'); row.classList.add('is-drag');
    };
    const place = () => {
      const lr = list.getBoundingClientRect(), me = box[from];
      const top = Math.max(0, Math.min(y - grab - lr.top, lr.height - me.h)), bottom = top + me.h;
      /* 上へはつかんだ行の上端、下へは下端が、ほかの行の（動かす前の）中ほどを越えたら、そこが行き先（高さが違っても端まで運べて、行き来しない） */
      const center = (i) => box[i].top + box[i].h / 2;
      to = from;
      while (to > 0 && top < center(to - 1)) to--;
      while (to < rows.length - 1 && bottom > center(to + 1)) to++;
      rows.forEach((el, i) => {
        const d = el === row ? top - me.top : i >= to && i < from ? me.h : i > from && i <= to ? -me.h : 0;
        el.style.transform = d ? `translateY(${d}px)` : '';
      });
    };
    const tick = () => {
      if (!row.isConnected) { end(true); return; }
      const m = menu.getBoundingClientRect();
      const d = y < m.top + EDGE ? -6 : y > m.bottom - EDGE ? 6 : 0;
      if (moved && d) { const was = menu.scrollTop; menu.scrollTop += d; if (menu.scrollTop !== was) place(); }
      raf = requestAnimationFrame(tick);
    };
    const move = (ev) => {
      if (ev.pointerId !== id) return;
      y = ev.clientY;
      if (!moved && Math.abs(y - y0) < 4) return;
      if (!moved) { moved = true; start(); }
      ev.preventDefault();
      place();
    };
    const up = (ev) => { if (ev.pointerId === id) end(false); };
    const cancel = (ev) => { if (ev.pointerId === id) end(true); };
    const key = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); end(true); } };
    const L = [['pointermove', move], ['pointerup', up], ['pointercancel', cancel], ['keydown', key]];
    function end(abort) {
      L.forEach(([t, f]) => window.removeEventListener(t, f, true));
      cancelAnimationFrame(raf);
      if (!moved) return;
      /* 先に移り変わりを切ってから位置の指定を外す（戻る動きを見せない） */
      list.classList.remove('is-sorting'); row.classList.remove('is-drag');
      rows.forEach((el) => { el.style.transform = ''; });
      /* 離した先の click は、押したことにしない（一覧の外で離しても閉じない） */
      const eat = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
      window.addEventListener('click', eat, true);
      setTimeout(() => window.removeEventListener('click', eat, true), 0);
      if (abort || to === from || !row.isConnected) return;
      if (to < from) rows[to].before(row); else rows[to].after(row);
      commitOrder(menu);
    }
    L.forEach(([t, f]) => window.addEventListener(t, f, true));
    raf = requestAnimationFrame(tick);
  }
  main.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.cmp-tmenu [data-mat-h]');
    if (!h || e.button > 0 || !e.isPrimary) return;
    e.preventDefault(); e.stopPropagation();   /* 下のパネルのドラッグ（見出し）に渡さない */
    matDrag(e, h);
  }, true);
  main.addEventListener('keydown', (e) => {
    const h = (e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.target.closest('.cmp-tmenu [data-mat-h]');
    if (!h) return;
    e.preventDefault(); e.stopPropagation();
    matKeyMove(h, e.key === 'ArrowUp' ? -1 : 1);
  }, true);
  const allTrKeys = () => trChoices([]).map((t) => 'tr:' + t.code);   /* #725・#726：休眠の訳は足さない */
  const allTrOn = () => allTrKeys().every((k) => cfg.mats.includes(k));
  function toggleAllTranslations() {
    let mats;
    if (allTrOn()) {
      mats = cfg.mats.filter((k) => !isTrMat(k));   /* 選んだまま一覧に残っている休眠の訳も外す */
      /* 材料は最低1つ（チェックを1つずつ外すときと同じ）。ほかに何も出なくなるときは、一覧の先頭の訳を残す */
      if (!expandSlots(mats).some((k) => !isSlot(k))) mats = mats.concat(allTrKeys()[0]);
    } else {
      const all = allTrKeys();
      mats = cfg.mats.filter((k) => !all.includes(k)).concat(all);
    }
    const full = matList().full;
    setConfig({ mats, order: savedOrder(cfg.order, full, full) }, { rerender: 'cmp' });
    refreshSettings();
  }
  /* 検証用の窓口：列の並びをじかに決める */
  function setLayout(lid) { const cols = (Array.isArray(lid) ? normCols(lid) : PANES[lid] || COL_DEF).slice(); setConfig({ cols, cv: normCv(cfg.cv, cols), grp: normGrp(null, cols) }, { rerender: 'all' }); }

  function setConfig(patch, { rerender, anchors } = {}) {
    cfg = Object.assign({}, cfg, patch);
    saveConfig();
    if (rerender === 'all') {
      /* #664：組み直す前の本文の位置を控え、次の描画世代で当てる。面の配置が変わったので、面を閉じた知らせは消す */
      S.anchors = { gen: S.gen + 1, map: Object.assign({}, anchors || captureAnchors()) };
      hideToast('pane');
      renderBar(); renderLayout();
    }
    else if (rerender) {
      rerenderUnits(rerender);
      syncFlowHint();
    }
  }
  function rerenderUnits(kind) {
    /* #775・#901：'cmp'（比較する翻訳・並べ方が変わった）は比較だけを描き直す（本文の位置を動かさない） */
    const match = (u) => u === kind || (kind === 'cmp' && u === 'text');
    document.querySelectorAll('.cmp-pane').forEach((pane) => {
      if (match(pane.dataset.unit)) renderUnit(pane.dataset.unit, $('.cmp-body', pane), S.gen);
    });
  }

  /* ───────── 書き出す（#660）─────────
     #954：「書き出す」は新しいタブで開く（中身だけのページ。S.solo.kind＝export、URL は箇所のパス?ws=…#open=export）。元の画面には一覧を重ねない。
     新しい書き出し方式は作らない。アカウント設定の「データの書き出し」（#601。app/account/account-page.js）のテキスト・Word と同じ処理。
     #935：範囲は［この箇所｜すべての箇所］の2つ。この箇所＝命題・翻訳・記録・見たものから選ぶ一覧（compare-export.js）、すべての箇所＝従来の書き出し。
       記録の一覧にあったコピー（書式つき・Markdown）は、この箇所の側へ移した（入口はこの「書き出す」1つ）。
     #771：すべての箇所で書き出すのは読み返せる形（メモ・訳文・記録した箇所）だけ。入るものは項目と件数で見せ、入らないものの説明文は置かない。
     「全部の控え」（JSON。語カード・ハイライトを含む機械用）はアカウント設定だけにあり、ここにはそこへの行を1つ置く。
     「すべての箇所」を開いたときに件数を数える（collected.listAll）。数えられないときも、書き出しの操作は止めない（押したときの失敗はその旨を出す） */
  const EXP = { tab: 'here', state: 'idle', gen: 0, n: null, msg: '', busy: '' };   /* state：idle｜loading｜ready｜error */
  function exportCounts(rows) {
    const n = { memo: 0, translation: 0, link: 0, pastel: 0 };
    for (const r of rows || []) {
      if (r.kind === 'memo' || (r.kind === 'word_card' && r.body)) n.memo++;   /* #876：語カードに付けたメモも書き出しに出る */
      else if (r.kind === 'translation') n.translation++;
      else if (r.kind === 'pastel') n.pastel++;
      else if (CD.LINK_KINDS.includes(r.kind)) n.link++;   /* #685：記録した箇所（並行箇所・相互参照） */
    }
    return n;
  }
  function exportHtml() {
    const n = EXP.n;
    const items = n ? [['自分のメモ', n.memo], ['手元の訳', n.translation], ['記録した箇所', n.link], ['PasteL の引用', n.pastel]].filter((x) => x[1]) : [];
    let h = '<h1 class="cmp-exp-h" id="cmp-export-h">書き出す</h1>'
      + `<div class="cmp-exp-tabs" role="group" aria-label="書き出す範囲">${[['here', work() ? 'このワークスペース' : 'この箇所'], ['all', 'すべての箇所']].map(([k, l]) => `<button type="button" class="cmp-relsw-b" data-exp-tab="${k}" aria-pressed="${EXP.tab === k}">${l}</button>`).join('')}</div>`;
    if (EXP.tab === 'here') return `${h}<p class="cmp-exp-place">${esc(work() ? workLabel(work()) : placeText(S.ref))}</p><div id="cmp-pex"></div>`;
    if (EXP.state === 'loading') h += '<p class="cmp-note" role="status">書き出せるものを数えています…</p>';
    else if (EXP.state === 'error') h += '<p class="cmp-note" role="status">件数を確かめられませんでした。書き出しはそのまま試せます。</p>';
    if (EXP.state === 'ready' && !items.length) {
      h += '<p class="cmp-exp-empty">書き出せるメモ・訳文はまだありません。</p>'
        + '<p class="cmp-exp-act"><button type="button" class="cmp-btn app-btn app-btn--sm" data-exp="coll">記録を開く</button></p>';
    } else {
      if (items.length) h += `<p class="cmp-exp-lead" id="cmp-exp-l">すべての箇所の記録</p><ul class="cmp-exp-items" aria-labelledby="cmp-exp-l">${items.map((x) => `<li><span>${x[0]}</span><b>${x[1]}件</b></li>`).join('')}</ul>`;
      const dis = (k) => (EXP.busy ? ' disabled' : '') + (EXP.busy === k ? ' aria-busy="true"' : '');
      h += `<p class="cmp-exp-act"><button type="button" class="cmp-btn app-btn app-btn--sm" data-exp="txt"${dis('txt')}>テキストで書き出す</button><button type="button" class="cmp-btn app-btn app-btn--sm" data-exp="docx"${dis('docx')}>Word で書き出す</button></p>`;
    }
    if (EXP.msg) h += `<p class="cmp-exp-msg" role="alert">${esc(EXP.msg)}</p>`;
    h += `<a class="cmp-exp-all app-card" href="${esc(accountHref())}#acct-export-h"><span>全部の控え<small>語カード・ハイライト・命題を含む</small></span><span class="cmp-exp-go">アカウント設定${ICO('next', 18)}</span></a>`;
    return h;
  }
  function renderExport() {
    const p = $('#cmp-export');
    if (p) p.innerHTML = exportHtml();
  }
  /* #954：入口（PC はヘッダー、スマホは下部ナビ）の行き先。tr＝いま表示している訳（書き出しの翻訳の、はじめのチェック） */
  const exportHash = (tr) => `#open=export${tr ? `&tr=${tr.slice(3)}` : ''}`;
  const exportUrl = () => placePathNow() + wsQuery() + exportHash(shownTr());
  /* 押した時点の行き先にし、消したつもりの記録（取り消し待ち）を確定してから、ブラウザに新しいタブで開かせる */
  root.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-act="export"], a[data-pnav="export"]');
    if (!a) return;
    a.href = exportUrl();
    hideToast('coll');
  }, true);
  function openExport() {
    document.title = `書き出す（${work() ? workLabel(work()) : placeText(S.ref)}）｜FishGate`;
    main.innerHTML = '<section class="cmp-export" id="cmp-export" aria-labelledby="cmp-export-h"></section>';
    EXP.tab = 'here';
    exportTab();
  }
  /* 出している側（この箇所｜すべての箇所）を描き、中身を読む */
  async function exportTab() {
    const p = $('#cmp-export');
    EXP.msg = ''; EXP.busy = ''; EXP.n = null; EXP.state = 'loading';
    const g = ++EXP.gen;
    renderExport();
    p.scrollTop = 0;
    hideToast('coll');   /* #664：保留中の削除を確定してから数える（書き出しに、消したつもりの行を含めない） */
    if (EXP.tab === 'here') { PE.open(); return; }
    PE.close();
    const A1 = acct();
    try {
      if (!A1 || !A1.user()) throw new Error('no user');
      const rows = (await A1.collected.listAll()).filter((x) => !COLL.pendingDel.has(x.id));
      if (g !== EXP.gen) return;
      EXP.n = exportCounts(rows); EXP.state = 'ready';
    } catch (_) {
      if (g !== EXP.gen) return;
      EXP.state = 'error';
    }
    renderExport();
  }
  function exportStamp() {
    const d = new Date();
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  }
  function exportDownload(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  /* 形と名前はアカウント設定（account-page.js の runExport）と同じ */
  async function runExportKind(kind) {
    const A1 = acct();
    const AE = window.AccountExport;
    if (!A1 || !AE) throw new Error('unavailable');
    const data = await A1.exportData();
    if (kind === 'txt') exportDownload(`moreskosh-notes-${exportStamp()}.txt`, '﻿' + AE.toText(data), 'text/plain;charset=utf-8');
    else if (kind === 'docx') exportDownload(`moreskosh-notes-${exportStamp()}.docx`, AE.toDocx(data), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  }
  /* ───────── この箇所の書き出し（#935）─────────
     一覧・選択・命題の欄は compare-export.js。ここでは、その箇所のデータを集めて渡す。どれか1つが読めなくても、残りは出す（読めなかった種類は名前で示す） */
  async function collRowsNow() {
    const key = collKey();
    if (!collReady() && !(COLL.key === key && COLL.state === 'loading')) loadCollected(true);
    while (COLL.key === key && COLL.state === 'loading') await new Promise((ok) => setTimeout(ok, 50));
    if (!collReady() || COLL.key !== key) throw new Error('records');
    return COLL.items.slice();
  }
  /* いま表示している内蔵の訳（読んでいる訳。なければ、出ている比較の先頭の訳） */
  function shownTr() {
    if (S.solo) return S.solo.key;   /* #954：開いた元の画面で出していた訳 */
    const k = S.ot ? otReadNow() : readNow();
    if (k.startsWith('tr:')) return k;
    const cmpOn = isMobile() ? S.panel === 'cmp' : showsUnit('text', 'otcmp');
    return (cmpOn && (S.ot ? otLanesNow().seq : shownMats()).find((x) => x.startsWith('tr:'))) || '';
  }
  /* ワークスペースの箇所。加えた順。章をまたぐ箇所は章ごと */
  function workSpots(w) {
    const list = [];
    for (const { path } of w.places) {
      const p = CD.parsePlacePath(path, bookList());
      for (let c = p ? p.ch : 1; p && c <= (p.ch2 || p.ch); c++) list.push({ path, ch: c, key: `${path}|${c}`, ref: { book: p.book, ch: c, from: c === p.ch ? p.from : 1, to: c === p.ch2 ? p.to2 : p.ch2 ? Infinity : p.to } });
    }
    return list;
  }
  /* #960：アウトラインで選べる節 [{ label, keys: ['JHN.3.16', …] }]。箇所ごと（章をまたぐ箇所は章ごと） */
  const spanLabel = (x) => `${pkBookName(x.book)} ${x.ch}:${x.from}${x.to > x.from ? '–' + x.to : ''}`;
  const workVerses = (w) => Promise.all(workSpots(w).map(async ({ ref: r }) => {
    const vs = isOT(r.book) ? await otVerses(r.book, r.ch) : CD.verseNumbers(await getJson(chapterUrl(r.book, r.ch)));
    if (!vs.length) throw new Error('verses');
    const here = vs.filter((v) => v >= r.from && v <= r.to);
    return { label: here.length ? spanLabel({ book: r.book, ch: r.ch, from: here[0], to: here[here.length - 1] }) : '', keys: here.map((v) => `${r.book}.${r.ch}.${v}`) };
  })).then((l) => l.filter((x) => x.keys.length));
  /* 選んだ節の表示（「ヨハネ 3:16–17・申命 2:24」）。箇所の順。外した箇所の節は終わりに並ぶ */
  function verseLabel(keys) {
    const spots = work() ? workSpots(work()) : [];
    const rank = (b, c, v) => { const i = spots.findIndex(({ ref: r }) => r.book === b && r.ch === c && v >= r.from && v <= r.to); return i < 0 ? spots.length : i; };
    return WS.label(window.CompareCopy.verseRuns(keys, rank).map(spanLabel));
  }
  /* #958：ワークスペースの箇所のぶんだけ並べる（章をまたぐ箇所は章ごと）。ワークスペースが無ければ、開いている箇所だけ */
  async function exportParts() {
    const w = work(), now = placePathNow();
    if (!w) return [await exportGather(partNow('', ''))];
    return Promise.all(workSpots(w).map(async (x) => exportGather(x.path === now && x.ch === S.ref.ch ? partNow(x.key, x.path) : await partAt(x))));
  }
  const partNow = (key, path) => ({ key, path, now: true, ref: Object.assign({}, S.ref), whole: wholeChapterNow(), ot: S.ot, tokens: S.tokens, verses: S.verses.slice(), otTrs: S.ot ? otTrsNow() : [], records: collRowsNow(), lxx: S.ot ? loadLxx() : null });
  /* 開いていない箇所の材料 */
  async function partAt({ key, path, ref: r }) {
    const ot = isOT(r.book), tokens = ot ? [] : await getJson(chapterUrl(r.book, r.ch));
    const vs = ot ? await otVerses(r.book, r.ch) : CD.verseNumbers(tokens);
    if (!vs.length) throw new Error('chapter');
    const ref = CD.clampRange(r, vs), data = ot ? await loadOtTr(r.book, r.ch) : null;
    return {
      key, path, now: path === placePathNow(), ref, whole: ref.from === vs[0] && ref.to === vs[vs.length - 1], ot, tokens, verses: vs.filter((v) => v >= ref.from && v <= ref.to),
      otTrs: OT_TRS.filter((t) => data && data[t.code]).map((t) => t.code),
      records: acct().collected.listByPlace(ref.book, ref.ch).then((l) => l.filter((x) => !COLL.pendingDel.has(x.id))),
      lxx: ot ? LX.load(getJson, ref.book, ref.ch, vs) : null,
    };
  }
  async function exportGather(part) {
    const { ref, ot, tokens, verses } = part, place = withWs(CD.recordPlace(ref, part.whole)), names = bookNames(), A1 = acct();
    const ch = mineChapter(`${ref.book}.${ref.ch}`), own = ownLabels();
    const trs = (ot ? part.otTrs.map((c) => ({ id: otTrKey(c), name: otTrName(otTrKey(c)) })) : trChoices(shownMats()).map((t) => ({ id: 'tr:' + t.code, name: t.short })))
      .concat(mineKnownLabels(ch).filter((l) => mineHave(mineEntry(ch, l)).length).map((l) => ({ id: 'mine:' + l, name: l, mine: true, own: own.has(l), verses: mineEntry(ch, l).verses, spans: mineEntry(ch, l).spans })));
    const shown = shownTr();
    const safe = (p) => Promise.resolve(p).catch(() => null);
    const [records, viewed, index, senses, na, par, xr, lxx, lxxIndex] = await Promise.all([
      part.records,
      safe(viewedSettled().then(() => A1.viewed.listByRange(ref.book, ref.ch, ref.from, ref.to))),
      safe(dictData.index()), ot ? null : safe(dictData.senseMap()), ot ? null : safe(dictData.na28()),
      safe(linkData('par', ref.book)), safe(linkData('xr', ref.book)),
      ot ? safe(part.lxx) : null, ot ? safe(LX.loadSenseIndex(getJson)) : null,
    ]);
    const byStrong = CD.indexByStrong(index);
    return {
      key: part.key, path: part.path, now: !!part.now, label: placeText(ref), url: location.origin + CD.placePath(ref, part.whole),
      ref: { book: ref.book, chapter: Number(ref.ch), verse_from: Number(ref.from), verse_to: Number(ref.to) },
      trs, shown, verses, viewedFail: !viewed,
      fails: [!ot && !(index && senses) ? '語義' : ot && !index ? '語義の名前' : '', !ot && !na ? '本文の違い' : '', par ? '' : '並行箇所', xr ? '' : '相互参照', ot && !(lxx && lxx.ok) ? '七十人訳の語' : '', ot && lxx && lxx.ok && !lxxIndex ? '七十人訳の語の Strong 番号' : ''].filter(Boolean),
      input: {
        ref, place, records, viewed: viewed || [], tokens, par, xr, lxx, lxxIndex,
        variants: na ? CD.na28ForRange(na, ref) : [],
        senseOf: (t) => (senses ? CD.parseSenseValue(senses[t.verseId]) : null),
        senseLabel: (strong, id) => { const e = byStrong.get(strong), x = e && (e.senses || []).find((y) => String(y.id) === String(id)); return x ? x.label || '' : ''; },
        linkLabel: (c) => (CL ? CL.displayLabel(c, names) : c),
        wordUrl: (strong) => (byStrong.has(strong) ? `${location.origin}/ja/word/${encodeURIComponent(strong)}/` : ''),
      },
    };
  }
  const PE = window.CompareExport.create({
    esc, lib: { CC: window.CompareCopy, CD, CL, CV, LX }, acct, host: main, settled: viewedSettled,
    /* #958：命題と選択を結び付けるワークスペース（compare-export.js） */
    work: () => { const w = work(), st = WS ? WS.state(acct()) : 'none'; return w ? { state: 'ok', id: w.id, prop: w.prop, outline: w.outline, outlineOn: WS.outlineReady(acct()), legacy: w.prop == null && w.places.length === 1 && w.places[0].path === placePathNow() } : { state: st === 'none' || st === 'error' ? st : 'wait' }; },
    workLabel: () => (work() ? workLabel(work()) : ''), workReload: () => WS.load(acct(), 0),
    workProp: (id, text) => WS.setProp(acct(), id, text), workOutline: (id, list) => WS.setOutline(acct(), id, list),
    placesKey: () => (work() ? work().places.map((p) => p.path).join() : ''), workVerses: () => workVerses(work()), verseLabel, icon: ICO, workChoices: (id) => WS.choices(acct(), id), workChoice: (id, path, map) => WS.putChoice(acct(), id, path, map),
    ref: () => (S.ref && !gated ? S.ref : null), label: () => placeText(S.ref),
    gather: exportParts, trLoad: (code, r) => getJson(trUrl(code, r.book, r.chapter)),
    copy: collCopyWrite, download: exportDownload, toDocx: (rows) => window.AccountExport.parasToDocx(rows),
    fileName: (parts) => { const r = parts[0].ref; return `moreskosh-${r.book}-${r.chapter}-${r.verse_from}${r.verse_to > r.verse_from ? '-' + r.verse_to : ''}${parts.length > 1 ? `-plus${parts.length - 1}` : ''}-${exportStamp()}`; },
    /* #775：スマホ幅では、記録の面への入口はここだけ（下部ナビの「記録する」を外した） */
    closeIcon: () => ICO('close', 22),
    collButton: () => (isMobile() && visibleUnits()[0] !== 'collected' ? '<p class="cmp-exp-act"><button type="button" class="cmp-btn app-btn app-btn--sm" data-exp="coll">記録を開く</button></p>' : ''),
  });
  main.addEventListener('click', async (e) => {
    const t = e.target.closest('#cmp-export [data-exp-tab]');
    if (t) { if (EXP.tab !== t.dataset.expTab) { EXP.tab = t.dataset.expTab; exportTab(); const n = $(`#cmp-export [data-exp-tab="${EXP.tab}"]`); if (n) n.focus({ preventScroll: true }); } return; }
    const b = e.target.closest('#cmp-export [data-exp]');
    if (!b || b.disabled) return;
    const kind = b.dataset.exp;
    if (kind === 'coll') { history.pushState(null, '', placePathNow() + wsQuery() + '#m=collected'); location.reload(); return; }   /* #954：このタブが作業台の記録の面になる（「戻る」で書き出しへ） */
    EXP.busy = kind; EXP.msg = '';
    renderExport();
    try { await runExportKind(kind); } catch (_) { EXP.msg = '書き出せませんでした。接続を確かめて、もう一度押してください。'; }
    EXP.busy = '';
    renderExport();
  });

  /* ───────── 箇所バーの操作 ───────── */
  const bar = $('#cmp-bar');
  function barAct(e) {
    if (e.target.closest('[data-pnrec]')) { openPnMemo(); return; }   /* #944：PC の右上の「メモ」 */
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'place') { setPlaceSheet(!S.placeOpen); }   /* #719：スマホの箇所シート */
    else if (act === 'place-close') setPlaceSheet(false);
    else if (act === 'pk-part' || act === 'pk-step' || act === 'pk-book' || act === 'pk-ch' || act === 'pk-v' || act === 'pk-go') pkAct(act, b.dataset.v);   /* #725・#808：箇所シート */
    else if (act === 'shelf') { setSettingsOpen(false); openShelf(); }   /* #839（スマホ。PC は左の面の「設定」の中） */
    else if (act === 'guide') { setSettingsOpen(false); openGuide(); }   /* #961（スマホ。PC は左の面の「設定」の中） */
    else if (act === 'settings') { setSettingsOpen($('#cmp-settings').hidden); }
    else if (act === 'settings-close') { setSettingsOpen(false); const sb = settingsBtn(); if (sb) sb.focus({ preventScroll: true }); }   /* #723：「…」のメニューの×・背景 */
    else if (act === 'm-acct' || act === 'm-about') toggleMenuSub(b);
    else if (act === 'chip-go') chipGo(b.dataset.path);
    else if (act === 'chip-add') chipKeep();   /* #801：「＋ この箇所を残す」 */
    else if (act === 'chip-x') chipRemove(b.dataset.path, true);
    else if (act === 'm-logout') { const A1 = acct(); b.disabled = true; Promise.resolve(A1 && A1.signOut ? A1.signOut('local') : null).catch(() => {}).then(() => location.reload()); }
    else if (act === 'link-back') linkBackGo();
  }
  bar.addEventListener('click', barAct);
  /* #723：ナビの行の左の丸ボタン（戻る・「…」）も同じ処理 */
  if ($('#cmp-dockl')) $('#cmp-dockl').addEventListener('click', barAct);
  bar.addEventListener('change', (e) => { viewChange(e.target); });
  /* 見せ方の設定（PC は本文の「表示」、スマホの文字の大きさは「…」のメニュー） */
  function viewChange(t) {
    if (t.name === 'cmp-fs') { setConfig({ font: Number(t.value) }); applyFont(); }
    else return false;
    return true;
  }
  function applyFont() {
    root.classList.toggle('cmp-fs-0', cfg.font === 0);
    root.classList.toggle('cmp-fs-2', cfg.font === 2);
  }
  /* #941（PC）：比較のシートは、外を押し始めたときに閉じる（本文の面の中の押下は click が届かないので pointerdown で見る）。
     「比較」のタブはそのタブの処理で出し入れする */
  document.addEventListener('pointerdown', (e) => {
    if (isMobile() || !main.querySelector('.cmp-pane[data-insp] .cmp-tmenu:not([hidden])')) return;
    if (!e.target.closest('.cmp-tmenu, .cmp-pane[data-insp] [data-itab="cmp"]')) closeTextMenus();
  }, true);
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.cmp-tmenu, .cmp-tmenu-b')) closeTextMenus();
    if (!e.target.closest('.cmp-view, .cmp-view-b')) setViewOpen(false);
    const p = $('#cmp-settings');
    if (p && !p.hidden && !e.target.closest('#cmp-settings, [data-act="settings"]')) {
      p.hidden = true;
      const b = settingsBtn();
      if (b) b.setAttribute('aria-expanded', 'false');
    }
  });

  /* ───────── モバイルの下部ナビ（#775：ホーム／読む／書き出す） ───────── */
  function renderMobileNav() {
    const nav = $('#cmp-mnav');
    if (!window.PrepNav || S.solo) { nav.innerHTML = ''; return; }
    nav.hidden = false;
    nav.innerHTML = window.PrepNav.html({
      current: mobileNavOf(visibleUnits()[0]),
      href: { home: '/prep/home', export: exportUrl() }, blank: { export: true },   /* #954：書き出しは新しいタブ */
      badge: { export: collInRange().length },
      disabled: {},
    });
  }

  /* ───────── 調べる（#738・#901・#903）─────────
     PC は「用例」の列（#944）、スマホ幅はパネルの辞書の中身と入れ替わって出る。中身は compare-lookup.js（1つだけの要素 #cmp-lookup） */
  const lookAllowed = () => !gated && !!S.ref && (S.solo ? S.solo.kind === 'use' : !isMobile() || panelAllowed());
  function syncLook() {
    const on = lookAllowed() && S.look;
    if (!on) LKUI.hide();   /* 結果の位置を控えてから隠す */
    lookEl.hidden = !on;
    if (on) {
      LKUI.render();
    }
    xLookEach((ui) => ui.render());
    syncMemoFab();   /* #740 */
  }
  /* PC で結果から離れるのは、利用者が閉じたか、語の詳細を開いたときだけ（結果の節を開いても、結果は「用例」の列に残る） */
  function setLook(on) {
    if (S.solo) { S.look = !!on; syncLook(); return; }   /* #927 */
    if (!isMobile()) { if (on) syncFour(); return; }
    if (S.look === !!on) return;
    if (!on) setPanel(null); else if (S.panel === 'dict') renderPanel(); else setPanel('dict');
  }

  /* ───────── #739：調べる（語から条件を1問ずつ答え、節の行で返す）─────────
     描画と操作は compare-lookup.js、照合は lookup-core.js。ここでは、箇所・語の選択・記録・移動だけを渡す。
     結果の節を開くと、元の箇所（箇所・語の選択・本文のタブ）を S.linkBack に控える。戻る操作は既存の「← 戻る」の1つだけ */
  /* スマホ幅の土台を本文にする（PC の中央はいつも本文）。描き直しは、このあとの navigate が行う */
  function textUnitTo() {
    if (!isMobile()) return;
    cfg = Object.assign({}, cfg, { m: Object.assign({}, cfg.m, { lane: 'read' }) });
    saveConfig();
  }
  function lookPlace() {
    const bk = bookList().find((b) => b.key === S.ref.book);
    const ref = S.span || S.ref, name = bk ? bk.name : S.ref.book, label = placeNameOf(ref);
    return { ws: S.ws, ref: Object.assign({}, ref), place: placeNow(), seg: Object.assign({}, S.ref), span: S.span ? Object.assign({}, S.span) : null, ch: S.ref.ch, verse: S.selVerse, sel: tokenKeyOf(selectedToken()), key: placePathNow(), label, short: label.slice(name.length + 1), bookName: name };
  }
  const lookBacks = () => { const a = []; for (let b = S.linkBack; b; b = b.prev) a.push(b); return a; };
  const LREC = { key: '', items: [], state: 'idle' };   /* 調べ始めた箇所の章が、いま開いている章と違うときの記録（記録済みの判定だけに使う） */
  const lookRec = (o) => (COLL.key === `${o.ref.book}.${o.ch}` ? COLL : LREC.key === `${o.ref.book}.${o.ch}` ? LREC : null);
  const lookEnv = {
    account: acct, copy: (text) => collCopyWrite('md', { markdown: text }),   /* #752：保存した探し方のアカウント保存、検索式のコピー */
    panel: $('#cmp-lookup'), esc, ICO, getJson, dict: dictData, offline: isOffline,
    toast: (t, o) => showToast(t, o), bookName: (k) => { const b = bookList().find((x) => x.key === k); return b ? b.name : k; }, domCredit: domCreditHtml, placeName: placeNameOf, place: lookPlace,
    isMobile, solo: () => !!S.solo, subject: subjectHtml, flip: () => (S.solo ? null : isMobile() ? renderPanel() : syncFour()),   /* #903：スマホ幅は辞書タブ。#930：PC は「用例」の列 */
    dictOn: () => (S.solo ? S.solo.kind === 'use' && !gated : isMobile() ? S.panel === 'dict' && panelAllowed() : !gated && !!S.ref && !S.ot),
    tokenOf: (vid) => S.byVid.get(vid) || null,
    entryLink: entryLinkHtml,   /* #923：「用例を調べる」のリンク（新しいタブ） */
    isOn: () => S.look && !!S.ref && lookAllowed(),
    backKeys: () => lookBacks().map((b) => b.key).filter(Boolean),
    enter() { if (!S.look || !isMobile()) setLook(true); },
    async open(r, o, snap) {
      /* 結果の節にいるあいだに別の行を開いても、戻り先は調べ始めた箇所のまま */
      const back = lookBacks().find((b) => b.key === o.key)
        || { lk: true, ws: o.ws, key: o.key, ref: o.seg, span: o.span, label: o.label, sel: o.sel, unit: TEXT_UNITS.find((u) => visibleUnits().includes(u)) || '', prev: S.linkBack, sb: S.searchBack, sh: S.searchHit };
      if (snap && isMobile()) {
        /* #777：「この箇所を読む」は本文を移すだけ（パネルは閉じる）。「← 戻る」で、元の箇所とパネルの状態に戻る。
           戻り先をもう持っているとき（移った先で調べ直した等）は、語・節と本文の位置は最初に離れたときのもの、パネルは今のもの */
        const first = back.view, now = lookViewNow(snap);
        back.view = first ? Object.assign(now, { sel: first.sel, verse: first.verse, at: first.at }) : now;
        back.sel = '';
        lkSnaps.set(back, snap);
      }
      const wd = !isMobile() && wordShown();
      if (S.solo && snap && !back.view) back.view = { lkq: lkqOf(snap) };   /* #946：PC も、本文側で再読み込みした後に、答えた条件で調べ直せるように */
      if (S.solo) { back.solo = S.solo; S.solo = null; S.wd = null; S.wit = null; S.look = false; LKUI.hide(); }   /* #927：ここからは、ふつうの画面 */
      S.roleLayer = false;
      roleKeep();
      setLook(false);
      textUnitTo();
      await navigate({ book: r.book, ch: r.ch, from: r.v, to: r.v }, { linkBack: back });
      if (r.hits.length) selectTokenKey(`${r.v}.${r.hits[0].i}`);
      if (wd && S.selVid) openWord(S.selVid, { focus: false });   /* #922：語の詳細を出していたら、当たった語に替えて出したまま */
    },
    async loadRecords(o) {
      const key = `${o.ref.book}.${o.ch}`, A1 = acct();
      if (COLL.key === key || !A1 || (LREC.key === key && LREC.state === 'ready')) return;
      LREC.key = key; LREC.items = []; LREC.state = 'loading';
      try { const rows = await A1.collected.listByPlace(o.ref.book, o.ch); if (LREC.key === key) { LREC.items = Array.isArray(rows) ? rows : []; LREC.state = 'ready'; } } catch (_) { if (LREC.key === key) LREC.state = 'error'; }
    },
    recordState(o, row) {
      const c = lookRec(o);
      if (!c || !row || c.state === 'loading' || c.state === 'idle') return 'wait';
      if (c.state === 'error') return 'error';
      return CD.recordsInPlace(c.items, o.place).some((x) => CD.sameLink(x, row)) ? 'done' : 'ready';
    },
    recordLabel(o, row) { const c = lookRec(o), items = c ? CD.recordsInPlace(c.items, o.place) : [], x = items.find((y) => CD.sameLink(y, row)); return x ? RM.doneLabel(items, x) : ''; },
    /* #883：ポップアップを経由する（起点は調べ始めた箇所の節） */
    record(row, label, o, back) {
      const c = lookRec(o);
      if (!acct() || !c || c.state !== 'ready') return;
      openRec({
        id: `search|${RM.tagOf(row)}`, row, same: (x) => CD.sameLink(x, row), items: () => { const n = lookRec(o); return n && n.state === 'ready' ? n.items : null; },
        place: o.place || null, hint: 'この用例が根拠になる理由（空のままでも記録できます）',   /* #921 */
        name: label, snip: row.citation, from: `${o.bookName} ${o.ch}:${row.verse}の記録へ：${row.body}`,
        made: (memo) => `${label}${memo ? 'とメモ' : ''}を、${o.bookName} ${o.ch}:${row.verse}の記録に加えました。`, back,
      });
    },
  };
  const LKUI = window.CompareLookup.create(lookEnv);
  /* 下部ナビの項目を開く。すでにその項目の面なら何もしない */
  function openMobileNav(id) {
    if (S.ot) { setOtColl(false); return; }   /* #720：旧約は記録の面から本文へ */
    if (visibleUnits()[0] === 'read') return;
    setConfig({ m: Object.assign({}, cfg.m, { lane: 'read' }) }, { rerender: 'all' });
  }
  $('#cmp-mnav').addEventListener('click', (e) => {
    /* #716：旧約で無効の項目（語・記録）を押したら、title だけに頼らず理由を1行で出す（既存の知らせ。同じ種類は置き換わるので何度押しても1行） */
    const off = e.target.closest('.pnav-i.is-off');
    if (off) { if (off.title) showToast(off.title, { kind: 'info' }); return; }
    const b = e.target.closest('button[data-pnav]');
    if (!b) return;
    openMobileNav(b.dataset.pnav);
  });

  /* ───────── 区切りのドラッグ（両隣の2つの列の幅の比を替える。cfg.colw に保存） ───────── */
  main.addEventListener('pointerdown', (e) => {
    const g = e.target.closest('.cmp-gutter');
    if (!g) return;
    e.preventDefault();
    const cols = colsNow(), a = cols[Number(g.dataset.g)], b = cols[Number(g.dataset.g) + 1];
    const wa = colPane(a).offsetWidth, two = wa + colPane(b).offsetWidth, min = Math.min(COL_MIN, two / 2);
    /* いま見えている幅を重みにしてから動かす（細すぎて比のとおりに出ていない列があっても、つかんだ所から動く） */
    const w0 = Object.fromEntries(cols.map((c) => [c, colPane(c).offsetWidth / main.clientWidth * cols.length]));
    const start = e.clientX;
    g.setPointerCapture(e.pointerId);
    g.classList.add('dragging');
    /* #664：幅が変わると本文の折り返しが変わるので、ドラッグの前の位置を控え、動かすたびに当て直す */
    const anc = captureAnchors();
    const reanchor = () => main.querySelectorAll('.cmp-pane').forEach((pane) => {
      const a = anchorFor(anc, pane);
      const body = $('.cmp-body', pane);
      if (a && body) applyAnchor(body, a);
    });
    const move = (ev) => {
      const x = Math.min(Math.max(wa + ev.clientX - start, min), two - min), sum = w0[a] + w0[b];
      cfg.colw = Object.assign({}, cfg.colw, w0, { [a]: sum * x / two, [b]: sum * (1 - x / two) });
      setCols();
      reanchor();
    };
    const up = () => {
      g.removeEventListener('pointermove', move);
      g.removeEventListener('pointerup', up);
      g.classList.remove('dragging');
      saveConfig();
    };
    g.addEventListener('pointermove', move);
    g.addEventListener('pointerup', up);
  });

  /* ───────── キーボード：左右で前後の語へ（努力目標） ───────── */
  document.addEventListener('keydown', (e) => {
    if (S.solo) return;   /* #927：閉じる面・移る語が無い */
    if (e.key === 'Escape') {   /* 本文の面のメニュー・「表示」パネル・「書き出す」を閉じ、開いたボタンへ戻す */
      if (S.placeOpen) { setPlaceSheet(false); return; }   /* #719：箇所シート */
      if (main.querySelector('.cmp-colm')) { colMenuClose(true); return; }   /* #944 */
      const sp = $('#cmp-settings'), spOpen = !!sp && !sp.hidden;
      if (sp && !sp.hidden) {
        sp.hidden = true;
        const sb = settingsBtn();
        if (sb) { sb.setAttribute('aria-expanded', 'false'); sb.focus(); }
      }
      if (viewOpen()) setViewOpen(false, true);
      const open = e.target.closest && e.target.closest('.cmp-tmenu:not([hidden])');
      const menuOpen = !!main.querySelector('.cmp-tmenu:not([hidden])');
      closeTextMenus();
      if (open) { const b = menuOpener(open); if (b) b.focus(); }
      else if (S.panel && isMobile() && !menuOpen && !(sp && spOpen)) closePanel();   /* #775：シートが開いていれば、先にシートだけを閉じる */
      return;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (S.look && isMobile()) return;
    if (S.placeOpen) return;   /* #941：箇所シートを開いている間は、後ろの本文の語を動かさない */
    if (e.target.closest('input, select, textarea, [data-token-id], [data-lxx-w]') || !S.selVid) return;   /* 語の上のときは下の「語の面のキーボード操作」が扱う */
    const i = S.range.findIndex((t) => t.verseId === S.selVid);
    const j = i + (e.key === 'ArrowRight' ? 1 : -1);
    if (i < 0 || j < 0 || j >= S.range.length) return;
    e.preventDefault();
    selectToken(S.range[j].verseId);
  });

  /* ───────── 語の面のキーボード操作（FishGate Phase A・A4、#707）─────────
     ギリシャ語の語（[data-token-id]）は、面（.cmp-body）ごとに Tab の止まり場を1つだけ持つ（選択中の語があればそこ、無ければ先頭の語）。
     面の中は ←／→（と Home／End）で前後の語へフォーカスを動かし、Enter／Space で選ぶ（クリックと同じ処理に流す）。
     語の数だけ Tab を押す形にはしない。クリック・タップの挙動・見た目は変えない（tabindex と role を足すだけ）。
     描き直しで要素が入れ替わるので、MutationObserver で付け直し、Enter／Space で選んだ直後は同じ語へフォーカスを戻す */
  const WORD_SEL = ':is([data-token-id], [data-lxx-w])';   /* #758：七十人訳の語も同じ操作 */
  const KB = { keep: null, raf: 0 };
  function syncWordStops() {
    KB.raf = 0;
    main.querySelectorAll('.cmp-body').forEach((body) => {
      const words = [...body.querySelectorAll(WORD_SEL)].filter((w) => w.dataset.tokenId || w.dataset.lxxW);
      if (!words.length) return;
      const act = words.find((w) => w === document.activeElement) || words.find((w) => w.classList.contains('cmp-sel') || w.classList.contains('on')) || words[0];
      words.forEach((w) => {
        if (!w.hasAttribute('role')) w.setAttribute('role', 'button');
        const want = w === act ? '0' : '-1';
        if (w.getAttribute('tabindex') !== want) w.setAttribute('tabindex', want);
      });
    });
    if (KB.keep) {
      const k = KB.keep;
      KB.keep = null;
      const pane = main.querySelector(`.cmp-pane[data-unit="${CSS.escape(k.unit)}"]${k.col ? `[data-col="${CSS.escape(k.col)}"]` : ''}`);
      const el = pane && pane.querySelector(`[data-token-id="${CSS.escape(k.tid)}"]`);
      if (el && document.activeElement !== el) el.focus({ preventScroll: true });
    }
  }
  new MutationObserver(() => { if (!KB.raf) KB.raf = requestAnimationFrame(syncWordStops); }).observe(main, { childList: true, subtree: true });
  main.addEventListener('focusin', (e) => {
    const w = e.target.closest && e.target.closest(WORD_SEL + '[tabindex]');
    if (!w) return;
    const body = w.closest('.cmp-body');
    if (body) body.querySelectorAll(WORD_SEL + '[tabindex="0"]').forEach((o) => { if (o !== w) o.setAttribute('tabindex', '-1'); });
    w.setAttribute('tabindex', '0');
  });
  main.addEventListener('keydown', (e) => {
    const w = e.target.closest && e.target.closest(WORD_SEL + '[tabindex]');
    if (!w || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault(); e.stopPropagation();
      const pane = w.closest('.cmp-pane');
      if (w.dataset.tokenId) KB.keep = { tid: w.dataset.tokenId, unit: pane ? pane.dataset.unit : '', col: (pane && pane.dataset.col) || '' };   /* 七十人訳の語は面を描き直さず、詳細へ移る */
      w.click();
      if (KB.keep) setTimeout(() => { KB.keep = null; }, 800);
      return;
    }
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'Home' ? 'first' : e.key === 'End' ? 'last' : 0;
    if (!dir) return;
    const body = w.closest('.cmp-body');
    const words = body ? [...body.querySelectorAll(WORD_SEL + '[tabindex]')] : [];
    const i = words.indexOf(w);
    const j = dir === 'first' ? 0 : dir === 'last' ? words.length - 1 : i + dir;
    e.preventDefault(); e.stopPropagation();
    if (j < 0 || j >= words.length || j === i) return;
    words[j].focus();
    words[j].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });

  /* ───────── 赤版（ヘブライ語本文、#693。#980 から FishGate の利用者全員） ─────────
     入口（旧約の面のタブ「ヘブライ語」）は、Account.redEdition.has()（DB の has_red_edition_access()）が true のときだけ出す。
     データは非公開バケットから読む（RLS が同じ判定の利用者だけに許す）。判定が false・判定できない・赤版に無い書では何もしない（従来の旧約の面のまま）。
     読めなかったときは「ヘブライ語」のタブに失敗の文を出し、自分の訳文のタブはそのまま使える */
  async function loadHeb(book, ch) {
    const RE = A && A.redEdition;
    if (!RE || !RE.BOOKS[book] || !A.user()) return null;
    if (!(await RE.has())) return null;
    try { return { data: await RE.chapter(book, ch), sel: null }; } catch (e) { return { error: (e && e.code) || 'red_fetch_failed', sel: null }; }
  }
  /* #696：読めなかったとき、どの段で止まったかを添える（ここに来るのは判定が true のときだけ。false のアカウントには何も出さない） */
  const HEB_FAIL_JA = {
    red_fetch_failed: 'データを取得できませんでした',
    red_bad_data: 'データの形を読めませんでした',
  };
  /* ───────── #705：旧約の「○○を読む」で読むものの選択 ─────────
     新約の「○○を読む」（プルダウンで1つ選ぶ。タブ名は選んだものに追随）と同じ形。選べるのは、ヘブライ語／自分の訳文（取り込み・管理の面）／この章に取り込んだ訳（訳名ごと）。
     既定はヘブライ語。選択はこの端末だけに置く（compare_ot_read_v1）。新約の構成（cfg・アカウント同期）には入れない。
     選んだ訳名がこの章に無いときは、保存した選択は変えずにヘブライ語を出す（出せる章へ移れば戻る） */
  const OT_READ_KEY = 'compare_ot_read_v1';
  function otReadLoad() {
    try { const v = JSON.parse(localStorage.getItem(OT_READ_KEY) || 'null'); return typeof v === 'string' && v ? v : 'heb'; } catch (_) { return 'heb'; }
  }
  function otReadSave(v) {
    const tabs = otTabsLoad();
    if (isMobile() && !tabs.includes(v)) otTabsSave(tabs.concat(v));   /* #869：スマホは選んだものがタブに加わる（#966：PC の本文タブは cfg.rt） */
    S.otRead = v;
    try { localStorage.setItem(OT_READ_KEY, JSON.stringify(v)); } catch (_) { /* 静寂 */ }
  }
  /* #730：読むものの既定。ヘブライ語を出せるときはヘブライ語、出せないときは口語訳（口語訳を読めない章では自分の訳文）。
     保存済みの選択（compare_ot_read_v1）は尊重する。選んだものが出せないとき（ヘブライ語が無いアカウント・訳の読み込み失敗など）だけ既定へ落とす（保存は書き換えない） */
  const otReadDefault = () => (S.heb ? 'heb' : otTrsNow().includes('JA1955') ? otTrKey('JA1955') : 'mine');
  function otReadNow(c = isMobile() ? 'read' : readCol()) {
    const k = c === 'read' ? S.otRead || otReadLoad() : (cfg.cv[c] && cfg.cv[c].ot) || readDef(c, otReadNow('read'), [S.heb ? 'heb' : '', ...otTrsNow().map(otTrKey), LXX_KEY].filter(Boolean));
    if (k === 'heb') return S.heb ? 'heb' : otReadDefault();
    if (k === 'mine' || k === LXX_KEY) return k;
    if (k.startsWith('tr:')) return otTrsNow().some((c) => otTrKey(c) === k) ? k : otReadDefault();
    if (k.startsWith('mine:') && otLanesNow().all.includes(k.slice(5))) return k;
    return otReadDefault();
  }
  const otTrName = (k) => { const t = OT_TRS.find((x) => otTrKey(x.code) === k); return t ? t.label : k.slice(3); };
  function otReadName(k) { return k === 'heb' ? 'ヘブライ語' : k === 'mine' ? '手元の訳' : k === LXX_KEY ? LX.LABEL : k.startsWith('tr:') ? otTrName(k) : k.slice(5); }
  /* いまの章で出せる内蔵の訳（コード）。読めなかった訳は含めない */
  const otTrsNow = () => OT_TRS.filter((t) => S.otTr && S.otTr[t.code]).map((t) => t.code);
  /* #719：スマホの「読む」のシート（ラジオ） */
  function otReadChoicesHtml() {
    const cur = otReadNow();
    const radio = (k, label) => `<label><input type="radio" name="cmp-otread" value="${esc(k)}"${k === cur ? ' checked' : ''}> ${esc(label)}</label>`;
    const trs = otTrsNow().map((c) => radio(otTrKey(c), otTrName(otTrKey(c)))).join('');
    return `<fieldset class="cmp-mats"><legend class="app-vh">読むもの（1つ選ぶ）</legend>${S.heb ? `<p class="cmp-mat-g">原文</p>${radio('heb', 'ヘブライ語')}` : ''}`
      + (trs ? `<p class="cmp-mat-g">日本語訳</p>${trs}` : '')
      + `<p class="cmp-mat-g">ギリシャ語訳</p>${radio(LXX_KEY, LX.LABEL)}`
      + `<p class="cmp-mat-g">手元の訳</p>${radio('mine', '手元の訳（すべて）')}${otLanesNow().all.map((l) => radio('mine:' + l, l)).join('')}${matsImportHtml()}</fieldset>`;
  }
  function setOtRead(sel) {
    const v = sel.value;
    if (!S.ot || v === otReadNow()) return;
    if (v.startsWith('mine:')) mineViewSel = { key: mineChKey(), view: v.slice(5) };   /* 取り込んだ訳の面で、その訳を出す */
    if (!isMobile()) { cfg = Object.assign({}, cfg, { cv: readKeep() }); saveConfig(); S.anchors = { gen: S.gen + 1, map: captureAnchors() }; }   /* #955：並べたほかの列の読むものと位置を保つ */
    otReadSave(v);
    renderLayout();
  }

  /* ───────── #701：旧約の「1節ずつ比較して読む」の比較する翻訳 ─────────
     新約の「比較する翻訳」（cfg.mats）と同じ作法のチェックの一覧。選べるのは、ヘブライ語と、この章に取り込んだ訳（比較セットの順、続いてセット外で範囲に本文のある訳）。
     選択はこの端末だけに置く（compare_ot_lanes_v1＝{ heb: false のときだけ外す, off: [外した訳名] }）。新約の構成（cfg・アカウント同期）には入れない。
     既定はすべて出す（ヘブライ語も出す）。外した訳名だけを覚えるので、あとから取り込んだ訳は出る側に入る。
     すべて外すことはできない（最低1つ。新約と同じ） */
  const OT_LANES_KEY = 'compare_ot_lanes_v1';
  function otLanesLoad() {
    try {
      const d = JSON.parse(localStorage.getItem(OT_LANES_KEY) || 'null');
      const strs = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x) : []);
      return { heb: !(isObj(d) && d.heb === false), off: strs(isObj(d) && d.off), order: strs(isObj(d) && d.order) };
    } catch (_) { return { heb: true, off: [], order: [] }; }
  }
  function otLanesSave(o) {
    /* #925：order を渡さない保存（チェックの出し入れ・取り込み）では、保存済みの並びを残す */
    const order = o.order || otLanesLoad().order;
    try { localStorage.setItem(OT_LANES_KEY, JSON.stringify(Object.assign({ heb: !!o.heb, off: o.off }, order.length ? { order } : {}))); return true; } catch (_) { return false; }
  }
  /* 今の章で選べる訳名と、いま出すもの */
  function otLanesNow() {
    const all = mineKnownLabels(mineChapter());
    const o = otLanesLoad();
    const labels = all.filter((l) => !o.off.includes(l));
    /* #730：内蔵の訳（口語訳）。外した印は 'tr:コード' で覚える（既存の保存 { heb, off } の形のまま。保存が無い・古い保存でも口語訳は出る側に入る） */
    const trs = otTrsNow().map(otTrKey).filter((k) => !o.off.includes(k));
    const lxx = !o.off.includes(LXX_KEY);   /* #757：七十人訳も外した印だけを覚える（はじめは出す側） */
    const heb = !!S.heb && (o.heb || (!labels.length && !trs.length && !lxx));   /* 何も残らないときはヘブライ語を出す（白い面にしない）。ヘブライ語は判定が true のときだけ */
    /* #925：seq＝比較に並べる順（はじめはヘブライ語、内蔵の訳、七十人訳、手元の訳） */
    const seq = byOrder([heb ? 'heb' : '', ...trs, lxx ? LXX_KEY : '', ...labels.map((l) => 'mine:' + l)].filter(Boolean), o.order);
    return { all, heb, labels, trs, lxx, seq };
  }
  const otLanesCount = (n) => (n.heb ? 1 : 0) + n.trs.length + (n.lxx ? 1 : 0) + n.labels.length;
  /* #936：旧約の一覧（新約の matList と同じ形）。並びは比較の順で、外れている項目は保存した順の位置 */
  function otList(n) {
    const all = [S.heb ? 'heb' : '', ...otTrsNow().map(otTrKey), LXX_KEY, ...n.all.map((l) => 'mine:' + l)].filter(Boolean);
    const full = listOrder(all, n.seq, otLanesLoad().order);
    return { full, rows: full.filter((k) => all.includes(k)) };
  }
  function otMenuHtml() {
    const n = otLanesNow();
    const on = new Set(n.seq);
    const row = (k) => matRowHtml(k, otReadName(k), `<label><input type="checkbox" name="cmp-otmat" value="${esc(k)}"${on.has(k) ? ' checked' : ''}> <span class="cmp-mat-l"${k.startsWith('tr:') ? ' data-builtin' : ''}>${esc(otReadName(k))}</span></label>`);
    return `
      <fieldset class="cmp-mats">${matHeadHtml()}
        ${trAllHtml(otTrAllOn(n))}
        <div class="cmp-mat-list">${otList(n).rows.map(row).join('')}</div>
        ${isMobile() ? matsImportHtml() : ''}
      </fieldset>`;
  }
  /* #959：旧約の「訳文をすべて選ぶ／外す」（新約の toggleAllTranslations と同じ決まり）。対象は内蔵の訳と七十人訳。原文と手元の訳は変えない */
  const otTrKeysNow = () => otTrsNow().map(otTrKey).concat(LXX_KEY);
  const otTrAllOn = (n) => otTrKeysNow().every((k) => n.seq.includes(k));
  function otToggleAll() {
    const n = otLanesNow(), keys = otTrKeysNow(), rows = otList(n).full, prev = otLanesLoad();
    let off = prev.off.filter((k) => !keys.includes(k));
    if (otTrAllOn(n)) off = off.concat(n.heb || n.labels.length ? keys : keys.slice(1));   /* 最低1つ */
    otLanesSave({ heb: prev.heb, off, order: savedOrder(prev.order, rows, rows) });
    otLanesRedraw();
  }
  function otLanesFromMenu(input) {
    const menu = input.closest('.cmp-tmenu');
    const on = new Set([...menu.querySelectorAll('input[name="cmp-otmat"]:checked')].map((x) => x.value));
    if (!on.size) { input.checked = true; return; }   /* 最低1つ */
    const now = otLanesNow(), all = now.all;
    const rows = otList(now).full;   /* #936：切り替える前の並び（外しても付け直しても位置が変わらないように保存する） */
    const trKeys = otTrsNow().map(otTrKey).concat(LXX_KEY);
    const prev = otLanesLoad();
    /* この章に無い訳名の「外した」は残す（別の章で外したものを、ここで戻さない） */
    const off = prev.off.filter((l) => !all.includes(l) && !trKeys.includes(l)).concat(all.filter((l) => !on.has('mine:' + l)), trKeys.filter((k) => !on.has(k)));
    otLanesSave({ heb: S.heb ? on.has('heb') : prev.heb, off, order: savedOrder(prev.order, rows, rows) });   /* ヘブライ語の箱が無いアカウントでは、保存済みの heb の印は変えない */
    otLanesRedraw();
  }
  function otLanesRedraw() {
    refreshTextMenus();
    for (const pane of main.querySelectorAll('.cmp-pane[data-unit="otcmp"]')) {
      const body = pane.querySelector('.cmp-body');
      const top = body.scrollTop;
      renderUnit('otcmp', body, S.gen).then(() => { body.scrollTop = top; });
    }
  }
  /* #730：旧約の内蔵の訳（口語訳）の1節分。節の番号は口語訳の番号（節ブロックの番号と同じ）。その節が無いときは、空白で落とさず無い旨を出す */
  function otTrCellHtml(code, v) {
    const d = S.otTr && S.otTr[code];
    const t = d && d.verses ? d.verses[String(v)] : null;
    if (typeof t === 'string' && t !== '') return esc(t);
    return `<span class="cmp-missing">（この節の${esc(otTrName(otTrKey(code)))}の本文はありません）</span>`;
  }
  /* 「○○を読む」で内蔵の訳（口語訳）を選んだときの面（unit＝otread）。節ごとのブロックに1行 */
  /* #757：いまの章の七十人訳。同じ章の間は持っておく（読めなかったときは持たず、次に描くときに取り直す） */
  async function loadLxx() {
    const { book, ch } = S.ref;
    if (S.lxx && S.lxx.book === book && S.lxx.ch === ch) return S.lxx;
    const d = await LX.load(getJson, book, ch, S.chapterVerses);
    if (d.ok && S.ref.book === book && S.ref.ch === ch) S.lxx = d;
    return d;
  }
  /* #956：旧約の語の情報は、新約と同じ「辞書」の面に出す（PC は辞書の列・タブ、スマホはパネルの「辞書」）。
     語義の索引と NTSDB の見出し（#758、七十人訳）は、語を押したときにだけ取得する。本文の面は描き直さない */
  let lxxSx = null;
  const otSel = () => (S.heb && S.heb.sel) || S.lxxSel || null;
  function otWordHtml() {
    if (!S.ot) return '';
    const h = S.heb && S.heb.sel && S.heb.data && window.RedReader ? window.RedReader.findWord(S.heb.data, S.heb.sel) : null;
    if (h) return `<span dir="rtl" lang="hbo">${esc(window.RedReader.wordText(h.w))}</span>`;
    const x = S.lxxSel && S.lxx ? LX.findWord(S.lxx, S.lxxSel) : null;
    return x ? `<span lang="grc">${esc(x.w[0])}</span>` : '';
  }
  /* 押している語の印を、出ている全部の面にそろえる */
  function otMark() {
    const put = (x, on) => { x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); };
    main.querySelectorAll('[data-red-w]').forEach((x) => put(x, !!S.heb && x.dataset.redW === S.heb.sel));
    main.querySelectorAll('[data-lxx-w]').forEach((x) => put(x, x.dataset.lxxW === S.lxxSel));
  }
  const otDictSync = () => main.querySelectorAll('.cmp-pane[data-unit="dict"] .cmp-body').forEach(renderOtDict);
  /* 辞書の面の中身。語を選んでいなければ、1行だけ */
  function renderOtDict(body) {
    if (S.lxxSel && !(otLanesNow().lxx || (isMobile() ? otReadNow() === LXX_KEY : colsNow().some((c) => colKind(c) === 'read' && otReadNow(c) === LXX_KEY)))) S.lxxSel = null;   /* 七十人訳を外したら、その語も外す */
    body.dataset.sel = otSel() || '';
    if (S.heb && S.heb.sel && S.heb.data && window.RedReader) body.innerHTML = window.RedReader.detailHtml(S.heb.data, S.heb.sel);
    else if (S.lxxSel) lxxDetail(body);
    else body.innerHTML = `<p class="cmp-empty">${esc(LX.TEXT.noDict)}</p>`;
  }
  async function lxxDetail(body) {
    const wid = S.lxxSel, L = S.lxx;
    const put = (o) => {
      const top = body.scrollTop;
      body.innerHTML = LX.detailHtml(L, wid, o);
      body.scrollTop = top;
      return !!body.querySelector('.cmp-lxx-d');
    };
    const entryOf = (s) => (_lemmaDone.has(s) ? _lemmaDone.get(s) : undefined);
    if (!put({ sx: lxxSx, entryOf })) return;
    const still = () => S.lxxSel === wid && S.lxx === L && body.dataset.sel === wid;   /* スマホのパネルは、差し込む前に描く（isConnected は見ない） */
    if (!lxxSx) lxxSx = await LX.loadSenseIndex(getJson);
    if (!still()) return;
    if (!lxxSx) { put({ failed: true }); return; }
    const need = LX.describe(LX.findWord(L, wid).w, lxxSx).groups.flatMap((g) => g.strongs || []);
    need.forEach((s) => { if (_lemmaDone.get(s) === null) _lemmaDone.delete(s); });   /* 前に読めなかったものは読み直す */
    await ensureLemmas(need);
    if (still()) put({ sx: lxxSx, entryOf });
  }
  /* 語の選択（kind＝'heb'｜'lxx'。id＝null で外す）。ヘブライ語と七十人訳はどちらか1つ */
  function setOtWord(kind, id) {
    if (S.heb) S.heb.sel = kind === 'heb' ? id : null;
    S.lxxSel = kind === 'lxx' ? id : null;
    otMark();
  }
  /* 本文の語を押した（新約の語を押したときと同じ振る舞い）：辞書を開く。PC で辞書にその語が出ているときに同じ語を押すと外す。
     戻り値：選んだら true */
  function tapOtWord(kind, id, el) {
    const same = otSel() === id;
    if (same && !isMobile() && [...main.querySelectorAll('.cmp-pane[data-unit="dict"] .red-detail')].some((x) => x.getClientRects().length)) { closeOtWord(); return false; }
    const v = Number((el.closest('[data-v]') || {}).dataset?.v);
    setOtWord(kind, id);
    if (S.verses.includes(v)) { S.selVerse = v; S.selMade = true; }
    applyHighlights();
    if (isMobile()) {
      if (S.panel === 'dict') { otDictSync(); revealTarget(); } else setPanel('dict');
    } else if (!showsUnit('dict') && (colOf('dict') || colsNow().length < COL_MAX)) openInspector({ tab: 'dict' });
    else otDictSync();
    collSyncTarget();
    selSynced();
    return true;
  }
  /* 語の情報の「×」：語を外す（節の選択と辞書の面はそのまま。新約の clearToken と同じ） */
  function closeOtWord() {
    const id = otSel(), attr = S.lxxSel ? 'data-lxx-w' : 'data-red-w';
    setOtWord(null, null);
    otDictSync();
    const w = id && [...main.querySelectorAll(`[${attr}="${CSS.escape(id)}"]`)].find((x) => x.getClientRects().length);
    if (w) w.focus({ preventScroll: true });
  }
  /* #757：七十人訳を通して読む面。並びは日本語訳の節番号。題字と、七十人訳だけにある節も本文の流れの中に出す */
  function renderLxxRead(body, L) {
    if (!L || !L.ok) { body.innerHTML = failHtml(LX.TEXT.fail) + LX.headHtml(S.ref.book); return; }
    const rows = LX.rowsFor(L, S.verses);
    body.innerHTML = rows.map((r) => `<section class="cmp-verse" data-v="${r.v}"><button type="button" class="cmp-vh" data-v="${r.v}" aria-label="${r.v}節を選ぶ">${r.v}</button><div class="cmp-verse-b">`
      + `${LX.extraHtml(L, r.before, r.v)}<div class="cmp-tr cmp-lxx-row app-scripture" data-v="${r.v}" data-code="LXX">${LX.mainHtml(L, r)}</div>${LX.extraHtml(L, r.after, r.v)}</div></section>`).join('') + LX.headHtml(L.book) + LX.creditHtml(L, rows);   /* #954：説明は本文の終わり */
  }
  function renderOtRead(body, lxx) {
    const k = otReadNow(colAt(body));
    if (k === LXX_KEY) { body.classList.add('cmp-textlike'); renderLxxRead(body, lxx); return; }
    const code = k.startsWith('tr:') ? k.slice(3) : '';
    body.classList.add('cmp-textlike');
    if (!code || !S.otTr || !S.otTr[code]) { body.innerHTML = failHtml('この訳の本文を読み込めませんでした。時間をおいて開き直してください。'); return; }
    let h = '';
    if (isMobile()) {   /* #959：スマホ幅は、新約の訳（renderRead）と同じ、続けて読む1つの段落 */
      body.innerHTML = `<p class="cmp-run cmp-run-tr app-scripture">${S.verses.map((v) => `<span class="cmp-run-v cmp-ot-tr" data-v="${v}" data-code="${esc(code)}"><button type="button" class="cmp-vh cmp-vh-in" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button>${otTrCellHtml(code, v)}</span>`).join(' ')}</p>`;
      keepVerseNumbers(body);
      return;
    }
    for (const v of S.verses) {
      h += `<section class="cmp-verse" data-v="${v}"><button type="button" class="cmp-vh" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button><div class="cmp-verse-b">`
        + `<div class="cmp-tr cmp-ot-tr app-scripture" data-v="${v}" data-code="${esc(code)}">${otTrCellHtml(code, v)}</div></div></section>`;
    }
    body.innerHTML = h;
  }
  /* 旧約の章の内蔵の訳を読む（読めなかった訳は null＝静寂。面には読めなかった旨を出し、ほかの材料はそのまま使える） */
  async function loadOtTr(book, ch) {
    const out = {};
    for (const t of OT_TRS) {
      const d = await getJson(trUrl(t.code, book, ch));
      out[t.code] = d && isObj(d.verses) ? { verses: d.verses } : null;
    }
    return out;
  }
  /* 1節ずつ比較して読む（旧約・赤版）。並べ方は新約の段組（1節＝1ブロックに材料ごとの行を積む）と同じ形。
     節は日本語訳（口語訳）の番号で並べ、ヘブライ語の行はその番号の節（配信データの v）を出す。ヘブライ語本文の番号が違う節（74節）も、
     配信データが日本語訳の番号で持っているので、同じ節が同じブロックに並ぶ。番号が違う節には［ヘブライ語 章:節］を添える */
  function renderOtCmp(body, lxx) {
    const RR = window.RedReader;
    const n = otLanesNow();
    const ok = !!(RR && S.heb && !S.heb.error && S.heb.data);
    const d = ok ? S.heb.data : null;
    const multi = otLanesCount(n) > 1;
    const lxRows = n.lxx && lxx ? (lxx.ok ? LX.rowsFor(lxx, S.verses) : []) : null;   /* #757 */
    const tag = (t, builtin) => (multi ? `<span class="cmp-tr-tag app-scripture-label" title="${esc(t)}${builtin ? '（内蔵）' : ''}"${builtin ? ' data-builtin' : ''}>${esc(t)}</span>` : '');
    const ch = mineChapter();
    const ents = Object.fromEntries(n.labels.map((l) => [l, mineEntry(ch, l)]));
    body.classList.add('cmp-textlike');
    let h = '';
    if (n.heb && !ok) {
      const why = S.heb && HEB_FAIL_JA[S.heb.error];
      h += failHtml(`ヘブライ語本文を読み込めませんでした${why ? `（${why}）` : ''}。時間をおいて開き直してください。ほかの行はそのまま使えます。`);
    }
    if (lxRows && !lxx.ok) h += failHtml(`${LX.TEXT.fail}ほかの行はそのまま使えます。`);
    for (const v of S.verses) {
      h += `<section class="cmp-verse app-scripture-verse" data-v="${v}"><button type="button" class="cmp-vh" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button><div class="cmp-verse-b app-scripture-set">`;
      for (const k of n.seq) {   /* #925：「並べる順」で積む */
        if (k === 'heb') {
          const row = ok ? RR.verseRowHtml(d, v, S.heb.sel, S.chapterVerses[S.chapterVerses.indexOf(v) - 1] ?? -1) : null;
          const miss = ok ? '（この節のヘブライ語本文はありません）' : '（ヘブライ語本文を読み込めませんでした）';
          h += `<div class="cmp-heb-row" data-v="${v}" data-code="HEB">${tag('ヘブライ語')}${row || `<span class="cmp-missing">${miss}</span>`}</div>`;
        } else if (k === LXX_KEY) {
          /* #757：七十人訳だけにある節は、対応節の行のすぐ下（題字は上）に、別の行として置く */
          if (!lxRows) continue;
          const r = lxRows.find((x) => x.v === v) || { v, before: [], main: [], after: [] };
          h += `${LX.extraHtml(lxx, r.before, v)}<div class="cmp-tr cmp-lxx-row app-scripture" data-v="${v}" data-code="LXX">${tag(LX.tagName(S.ref.book))}${LX.mainHtml(lxx, r)}</div>${LX.extraHtml(lxx, r.after, v)}`;
        } else if (k.startsWith('tr:')) {
          h += `<div class="cmp-tr cmp-ot-tr app-scripture" data-v="${v}" data-code="${esc(k.slice(3))}">${tag(otTrName(k), true)}${otTrCellHtml(k.slice(3), v)}</div>`;
        } else {
          const l = k.slice(5);
          h += `<div class="cmp-tr cmp-mine-t app-scripture" data-v="${v}" data-code="MINE" data-label="${esc(l)}">${tag(l)}${mineCellHtml(ents[l], v)}</div>`;
        }
      }
      if (n.labels.length) h += mineMemoRows(v);
      h += '</div></section>';
    }
    /* #959：手元の訳が無い章の案内と持ち込みのボタン（#919）は、新約の比較と同じく本文に置かない。入口は「比較する翻訳」のシートの中の1つ */
    /* #954：訳ごとの説明は、本文の終わりに出典と並べる（ヘブライ語の説明と出典 → 七十人訳の説明と出典） */
    if (n.heb && ok) h += RR.noteHtml(RR.versesIn(d, S.ref.from, S.ref.to), d) + RR.sourceHtml(d);
    if (lxRows) h += LX.headHtml(S.ref.book) + (lxx.ok ? LX.creditHtml(lxx, lxRows) : '');
    body.innerHTML = h;
  }
  function renderHeb(body) {
    const RR = window.RedReader;
    if (!RR || !S.heb || S.heb.error || !S.heb.data) {
      const why = S.heb && HEB_FAIL_JA[S.heb.error];
      body.innerHTML = failHtml(`ヘブライ語本文を読み込めませんでした${why ? `（${why}）` : ''}。時間をおいて開き直してください。`);
      return;
    }
    const d = S.heb.data;
    body.innerHTML = `<div class="red-view">${RR.textHtml(d, S.ref.from, S.ref.to, S.heb.sel, S.verses)}${RR.noteHtml(RR.versesIn(d, S.ref.from, S.ref.to), d)}${RR.sourceHtml(d)}</div>`;
  }
  /* ───────── 箇所の読み込み ───────── */
  /* #595：旧約の章の節番号は、物差しのデータ（口語訳1955 の旧約の節ごとの文字数）から取る。原語のデータは読まない */
  async function otVerses(book, ch) {
    const rd = await getJson(rulerUrl('JA1955', book));
    const c = rd && isObj(rd.chapters) ? rd.chapters[String(ch)] : null;
    return isObj(c) ? Object.keys(c).map(Number).filter((n) => n > 0).sort((a, b) => a - b) : [];
  }
  async function navigateOT(r, strict) {
    const vs = await otVerses(r.book, r.ch);
    if (!vs.length) { showError(isOffline() ? 'オフラインのため、この箇所は開けません。まだ端末に保存されていない箇所です。接続してから開いてください。' : 'この箇所の節のデータを読み込めませんでした。'); return false; }
    if (strict && !CD.rangeExists(r, vs)) { showNotFound(); return false; }
    S.ot = true;
    S.lxxSel = null;
    S.otDict = false;
    S.heb = await loadHeb(r.book, r.ch);
    S.otTr = await loadOtTr(r.book, r.ch);   /* #730 */
    S.tokens = [];
    S.chapterVerses = vs;
    S.ref = CD.clampRange(r, vs);
    S.range = [];
    S.verses = vs.filter((v) => v >= S.ref.from && v <= S.ref.to);
    S.byTid = new Map();
    S.byVid = new Map();
    S.wd = null;
    S.wit = null;
    S.selVid = null;
    S.selVerse = S.verses[0];
    S.selMade = false;
    S.dictVerse = null;
    return true;
  }
  /* opts.keepSpan：章またぎの箇所（S.span）の中の章を開くとき（#643）。それ以外の移動（箇所バー・前後・集めたものから等）では
     章またぎを解いて、開いた1章の範囲を箇所とする。opts.strict：URL から開くとき。節が章に無ければ、丸めずに「見つからない」案内にする */
  async function navigate(r, opts) {
    const o = opts || {};
    if (MP.open) minePopClose({ restore: false });   /* #708：箇所を移るときは入力のポップアップを閉じる（その箇所の入力なので） */
    if (!o.keepSpan) S.span = null;
    if (!o.keepSpan) S.linkBack = o.linkBack || null;   /* #685：並行箇所・相互参照から開いたときだけ、元の箇所を持つ */
    if (!o.keepSpan) { S.searchBack = o.searchBack || null; S.searchHit = o.searchHit || ''; }   /* #695：検索結果から開いたときだけ（他の操作で移ると消える） */
    if (isOT(r.book)) {
      if (!(await navigateOT(r, o.strict))) return;
      return navigateDone(o.prune);
    }
    const tokens = await getJson(chapterUrl(r.book, r.ch));
    if (!Array.isArray(tokens) || !tokens.length) { showError(isOffline() ? 'オフラインのため、この箇所は開けません。まだ端末に保存されていない箇所です。接続してから開いてください。' : 'この箇所の本文データを読み込めませんでした。'); return; }
    if (o.strict && !CD.rangeExists(r, CD.verseNumbers(tokens))) { showNotFound(); return; }
    S.ot = false;
    S.otColl = false;   /* #720 */
    S.heb = null;
    S.otTr = null;   /* #730 */
    S.tokens = tokens;
    S.chapterVerses = CD.verseNumbers(tokens);
    S.ref = CD.clampRange(r, S.chapterVerses);
    S.range = tokens.filter((t) => { const v = Number(t.verse); return v >= S.ref.from && v <= S.ref.to; });
    S.verses = S.chapterVerses.filter((v) => v >= S.ref.from && v <= S.ref.to);
    S.byTid = new Map(tokens.map((t) => [String(Number(t.tokenId)), t]));
    S.byVid = new Map(tokens.map((t) => [t.verseId, t]));
    S.wd = null;
    S.wit = null;
    S.selVid = null;
    S.selVerse = S.verses[0];
    S.selMade = false;
    S.dictVerse = null;
    /* リーダー部品が AppState.location を参照する箇所（語の役割で読む等）のために、この画面の中でだけ現在地を入れる */
    try {
      const sb = (typeof SB_BOOKS !== 'undefined') ? SB_BOOKS.nt.find((b) => b.key === S.ref.book) : null;
      AppState.location.testament = 'nt';
      AppState.location.book = sb || { key: S.ref.book };
      AppState.location.chapter = S.ref.ch;
    } catch (_) { /* 参照できなくても本文・辞書は出る */ }
    return navigateDone(o.prune);
  }
  /* 開いている範囲が章全体か */
  function wholeChapterNow() {
    const cv = S.chapterVerses;
    return !!cv.length && S.ref.from === cv[0] && S.ref.to === cv[cv.length - 1];
  }
  /* 今の箇所のパス（章全体なら章のみの形、章またぎの間は章またぎの形） */
  function placePathNow() {
    return S.span ? CD.placePath(S.span) : CD.placePath(S.ref, wholeChapterNow());
  }
  /* #839：本棚で開く。同じ箇所を、選んだ本棚（Logos／Accordance）で新しいタブに開く。この画面の箇所・記録の対象は変えない */
  const shelfOn = () => !!window.ShelfLink && window.ShelfLink.get() !== 'none';
  const shelfLabel = () => (window.ShelfLink ? window.ShelfLink.label(window.ShelfLink.get()) : '');
  function openShelf() {
    const u = window.ShelfLink.url(window.ShelfLink.get(), S.span || S.ref, !S.span && wholeChapterNow());
    if (u) window.open(u, '_blank', 'noopener');
  }
  /* #945：章全体 ↗。開いている書・章の章全体を、設定で選んだ外部サイトの新しいタブで開く（リンクだけ。この画面は変えない）。
     「なし」・外部に無い箇所では隠す。章またぎで開いている間は、いま S.ref にある章 */
  const chapterLinkUrl = () => (window.ChapterLink && S.ref ? window.ChapterLink.url(window.ChapterLink.get(), S.ref) : null);
  function chapterLinkHtml(cls) {
    const u = chapterLinkUrl();
    const t = u ? `章全体を${window.ChapterLink.siteName(window.ChapterLink.get())}で開く（新しいタブ）` : '';
    return `<a class="cmp-chapter ${cls}"${u ? ` href="${esc(u)}" target="_blank" rel="noopener noreferrer" title="${esc(t)}" aria-label="${esc(t)}"` : ' hidden'}>章全体 ↗</a>`;
  }
  async function navigateDone(prune) {
    if (gated) return;  /* 読み込みの途中でログアウトした：案内のままにする（#588） */
    /* 箇所URL（#643）：画面の中で箇所を移ると、URL もその箇所のパスに替える（履歴は積まない）。
       章またぎで開いている間は、章またぎのパスのまま。章全体を開いているときは章のみの形（/prep/LUK/1） */
    const path = placePathNow();
    /* #695：検索結果から開いている間は、検索結果へ戻る先（?s=）とヒットの語（&w=）を URL に残す（再読み込み・ブラウザの「戻る」でも保つ） */
    /* #739：調べた結果から開いている間は、元の箇所を履歴の項目に持たせる（再読み込みしても戻れる。URL には出さない） */
    soloPick();   /* #927 */
    await settleWork(path);   /* #958：ワークスペースを決める（読み終わるまで待つのは最初の1回だけ） */
    if (gated || path !== placePathNow()) return;
    pruneBacks(prune);   /* #880 */
    writeUrl();
    S.shown = true;
    /* #646：最後に開いた箇所（端末だけ）。ダッシュボードの下部ナビの「本文・語・集めたもの」が、ここへ戻る先に使う */
    try { localStorage.setItem(LAST_PLACE_KEY, lastPath(path)); localStorage.setItem(LAST_PLACE_AT_KEY, String(Date.now())); } catch (_) { /* 静寂 */ }
    closeMemo({ focus: false });   /* #740：箇所を移ったらシートは閉じる（書きかけは節ごとに残る） */
    savePlace(path, mineChKey(), true);   /* #740：続きからをアカウントにも（待たない） */
    const bk = bookList().find((b) => b.key === S.ref.book);
    const placeName = `${bk ? bk.name : S.ref.book} ${S.ref.ch}:${S.ref.from}${S.ref.to !== S.ref.from ? '–' + S.ref.to : ''}`;
    document.title = `FishGate：${placeName}`;
    $('#cmp-h1').textContent = placeName;   /* #833：画面に見えない大見出し */
    $('#cmp-h1').hidden = false;
    await window._rkAvailPromise;
    hideToast();   /* #664：箇所を移ったら古い知らせは消す（保留中の削除はここで確定する） */
    S.anchors = null;
    renderBar();
    renderSpan();
    renderLayout();
    loadCollected();
  }
  function writeUrl() {
    history.replaceState(Object.assign({ ws: 1 }, lookBacks().some((b) => b.lk || b.jump) ? { lkBack: S.linkBack } : null), '', placePathNow() + searchCtxQuery() + soloHash());
  }
  function showError(msg) {
    panelOff();
    main.innerHTML = `<p class="cmp-empty">${esc(msg)}</p>`;
  }

  MOBILE_Q.addEventListener('change', () => { if (S.ref && !gated) { renderBar(); renderLayout(); } });
  /* #839：アカウント設定で本棚を選び直したら（別のタブ・別の端末）、入口（PC は上部バー、スマホは「…」のメニュー）の有無をそろえる */
  if (window.ShelfLink) window.ShelfLink.link(() => { if (S.ref && !gated) renderBar(); });
  if (window.ChapterLink) window.ChapterLink.link(() => { if (S.ref && !gated) renderBar(); });

  /* 起動：/prep はログインが必要（アカウント基盤の仕様 §6、キュー #588）。#594 から、ログインに加えて
     「学生の申告が有効」か「サブスクが有効」が必要（#665 で「モニター付与が有効」、#667 で「無料トライアル中」を追加。判定は Account.prepAccess() の1か所）。使えないときは本文を読み込まず、
     ご利用プランの案内を出す（解約後も、アカウントの持ち物は /account から書き出せる＝書き出し専用）。
     ログインの確認（Account.init）は箇所の読み込みより先に済ませる。navigateDone が URL を書き換えると、
     ログインから戻ったときの URL の一時的な情報（#access_token=…）が読まれる前に消えてしまうため。
     未ログインなら本文・訳・辞書のデータは読み込まず、ログインの案内だけを出す。ログイン後は ?return= で同じ箇所へ戻る。
     リーダー（本文を読む）と検索はこの画面の外で、ログインなしのまま（ここでは何も変えない）
     箇所は URL のパス（/prep/{書名コード}/{章}/{範囲}、#643・#952）から読む。読めないもの・存在しない箇所は、ダッシュボードへ戻る案内にする */
  const place = CD.parsePlacePath(location.pathname, bookList());
  /* #952：旧形式の URL は、起動してすぐ今の形に替える（履歴は積まない。?・# はそのまま。ログインの案内の間も今の形になる） */
  const canonicalPath = CD.canonicalPlacePath(location.pathname, bookList());
  if (canonicalPath && canonicalPath !== location.pathname) history.replaceState(history.state, '', canonicalPath + location.search + location.hash);
  /* #646：ダッシュボードの下部ナビから来たとき（#m=text|word|collected）は、スマホ幅ならその項目の面で開く。
     #719：ダッシュボードの下部ナビから「語」は降ろした。古いリンクの #m=word は本文で開く（語を選んでいないので語の詳細は開かない＝visibleUnits）。
     読むのは起動の1回だけ（箇所URLへの書き換えで消える）。起動時は構成を保存しない（アカウントとの設定同期の前後関係を変えないため）。
     次に構成を変えたときに、ほかの設定と一緒に保存される */
  const navHash = /^#m=(text|word|collected|cmp)$/.exec(location.hash);
  /* #720：旧約の箇所を開くときの #m=collected は、記録の面で開く（navigate の前に S.otColl だけ立てる。新約の箇所なら navigate が閉じる） */
  if (navHash && navHash[1] === 'collected' && isMobile() && place && isOT(place.book)) S.otColl = true;
  if (navHash && navHash[1] !== 'cmp' && isMobile()) {
    const want = MOBILE_NAV[navHash[1]] || MOBILE_NAV.text;
    if (!want.includes(cfg.m.lane)) { cfg = Object.assign({}, cfg, { m: Object.assign({}, cfg.m, { lane: want[0] }) }); }
  }
  /* #671：ダッシュボードの「語から開く」カードから来たとき（#w=G＋Strong 番号）は、開いた範囲でその語の最初の出現を選んだ状態にする
     （PC は右の面を語義タブで開き、スマホ幅は語の面で開く）。読むのは起動の1回だけ（箇所URLへの書き換えで消える）。
     範囲にその語が無いときは何もしない（静寂）。見たもの（viewed_items）には記録しない（利用者が押した選択ではないため） */
  const wordHash = /^#w=(G[0-9]{1,5})$/.exec(location.hash);   /* #719：スマホは語を選んだ後に語の詳細を開く（selectWordFromHash） */
  function selectWordFromHash() {
    if (!wordHash || gated || S.ot || !Array.isArray(S.range)) return;
    const want = wordHash[1];
    const t = S.range.find((x) => x && String(x.strong || '').toUpperCase() === want);
    if (!t) return;
    selectToken(t.verseId, { reveal: true });
    if (isMobile()) openDictPanel(t.verseId);   /* #775：スマホはパネルの「辞書」で開く */
  }
  const A = window.Account;
  let gated = false;
  let gateKind = '';  /* 'login'：ログインの案内／'plan'：ご利用プランの案内 */
  async function start() {
    if (!place) { showNotFound(); return; }
    if (expHash) S.solo = { kind: 'export', key: expHash[1] ? `tr:${expHash[1]}` : '' };   /* #954 */
    if (place.ch2 != null) {
      /* 章またぎ：終わりの章に終わりの節があるかを先に確かめ、始めの章から開く */
      const vs2 = isOT(place.book) ? await otVerses(place.book, place.ch2) : CD.verseNumbers(await getJson(chapterUrl(place.book, place.ch2)));
      if (!vs2.length) { showError(isOffline() ? 'オフラインのため、この箇所は開けません。まだ端末に保存されていない箇所です。接続してから開いてください。' : 'この箇所の本文データを読み込めませんでした。'); return; }
      if (!CD.rangeExists({ from: 1, to: place.to2 }, vs2)) { showNotFound(); return; }
      S.span = { book: place.book, ch: place.ch, from: place.from, ch2: place.ch2, to2: place.to2 };
      loadSpanCollected();
      if (history.state && history.state.lkBack && history.state.lkBack.ref) S.linkBack = history.state.lkBack;   /* #880：再読み込みしても戻れる */
      await navigate(spanSegment(place.ch), { keepSpan: true, strict: true });
      if (S.solo) return;
    } else {
      /* #695：Greekn の検索結果から開いたとき（?s=…）は、元の箇所（箇所バーの「← 戻る」）と検索結果へ戻る先を持ち、ヒットの語を選ぶ */
      const sc = searchCtx;
      const kept = !sc && history.state && history.state.lkBack;   /* #739：調べた結果の節を再読み込みしたとき */
      if (witHash) S.solo = { kind: 'wit', key: witHash[1] };   /* #948：背景と証言の ↗ から */
      if (tokenHash && tokenHash[2]) S.solo = { kind: tokenHash[2], key: tokenHash[1] };   /* #923・#927：2つの入口から新しいタブで来たとき */
      await navigate(place, kept && kept.ref ? { strict: true, linkBack: kept } : sc ? { strict: true, linkBack: sc.back, searchBack: sc.s, searchHit: sc.w } : { strict: true });
      if (S.solo) { await soloUse(); return; }
      selectWordFromHash();
      if (sc && sc.w) selectTokenKey(sc.w);
      else if (tokenHash) selectTokenKey(tokenHash[1]);
    }
    /* #738：ホームの「過去の記録を探す」から来たとき（#m=collected）は、PC 幅でもその箇所の記録の面を開く（スマホ幅は起動前に面を決めてある） */
    if (navHash && navHash[1] === 'collected' && !isMobile() && !gated && S.ref) openCollected();
    if (navHash && navHash[1] === 'cmp' && panelAllowed()) setPanel('cmp');   /* #869：はじめの3問の完成画面が「1節ずつの比較」を見せたとき、スマホは比較を開いた形で始める（PC は構成の左の面） */
    showArrivalHint();
  }
  function placeLabel() {
    const r = place;
    if (!r) return '';
    const bk = bookList().find((b) => b.key === r.book);
    if (r.ch2 != null) return `${bk ? bk.name : r.book} ${r.ch}:${r.from}–${r.ch2}:${r.to2}`;
    if (r.to === Infinity) return `${bk ? bk.name : r.book} ${r.ch}章`;
    return `${bk ? bk.name : r.book} ${r.ch}:${r.from}${r.to !== r.from ? '–' + r.to : ''}`;
  }
  /* 存在しない書名・範囲（#643）：壊れたページにせず、ホームへ戻る案内を出す */
  function showNotFound() {
    gated = true; gateKind = 'notfound';
    hideChrome();
    main.innerHTML = `<section class="cmp-gate" aria-labelledby="cmp-gate-h">
      <h1 id="cmp-gate-h">この箇所は見つかりませんでした</h1>
      <p>URL の書名か範囲が、聖書の箇所として読み取れませんでした。範囲は /prep/LUK/1/1-2（ルカ 1:1–2）の形で指定します。</p>
      <a class="cmp-gate-btn app-btn app-btn--primary app-btn--lg" href="/prep/home" data-gate-dashboard>ホームへ戻る</a>
      <p class="cmp-gate-sub">本文を読むことと検索は、ログインなしで使えます。</p>
    </section>`;
    document.title = 'FishGate：箇所が見つかりません';
  }

  /* ───────── 章またぎの箇所（#643） ─────────
     作業台は1章ずつ開く（面・レーンは1章の範囲で動く）。章またぎの URL（/prep/luk/1-1-2-3）で開いたときは、
     範囲に含まれる章を並べた行を箇所バーの下に出し、押すとその章の分（始めの章は始めの節から章末、終わりの章は1節から終わりの節）を開く。
     その間 URL は章またぎのパスのまま。箇所バー・前後の移動で別の範囲を開くと、章またぎを解く。
     集めたもの（語カード・メモ・自分の訳文）は、範囲の章すべてから引いて、章ごとの件数を添える */
  function spanSegment(c) {
    const sp = S.span;
    if (c === sp.ch) return { book: sp.book, ch: c, from: sp.from, to: Infinity };
    if (c === sp.ch2) return { book: sp.book, ch: c, from: 1, to: sp.to2 };
    return { book: sp.book, ch: c, from: 1, to: Infinity };
  }
  const SPAN = { key: '', items: null };
  async function loadSpanCollected() {
    const A1 = acct();
    const sp = S.span;
    if (!sp || !A1 || !A1.user() || isOT(sp.book) || !A1.collected.listByChapters) return;
    const key = `${sp.book}.${sp.ch}-${sp.ch2}`;
    SPAN.key = key; SPAN.items = null;
    try {
      const rows = await A1.collected.listByChapters(sp.book, sp.ch, sp.ch2);
      if (SPAN.key !== key) return;
      SPAN.items = Array.isArray(rows) ? rows : [];
    } catch (_) { if (SPAN.key === key) SPAN.items = null; }
    renderSpan();
  }
  function spanSegmentCount(c) {
    const seg = spanSegment(c);
    /* 開いている章は、追加・削除がすぐ映る「集めたもの」の読み込み分を使う */
    if (S.ref && S.ref.ch === c && collReady()) return collInRange().length;
    return SPAN.items ? CD.collectedForRange(SPAN.items, seg, withWs(CD.placeInChapter(S.span, c))).length : 0;
  }
  function renderSpan() {
    const el = $('#cmp-span');
    if (!el) return;
    const sp = S.span;
    if (!sp || gated || !S.ref) { el.hidden = true; el.innerHTML = ''; return; }
    const bk = bookList().find((b) => b.key === sp.book);
    let total = 0;
    let h = `<span>${esc(bk ? bk.name : sp.book)} ${sp.ch}:${sp.from}–${sp.ch2}:${sp.to2} は${sp.ch2 - sp.ch + 1}章にわたります。章ごとに開きます：</span>`;
    for (let c = sp.ch; c <= sp.ch2; c++) {
      const seg = spanSegment(c);
      const on = S.ref.ch === c;
      const n = spanSegmentCount(c);
      total += n;
      const vs = seg.to === Infinity ? `${seg.from}節–` : `${seg.from}–${seg.to}節`;
      h += `<button type="button" class="cmp-btn${on ? ' on' : ''} app-btn app-btn--sm" data-span-ch="${c}" aria-pressed="${on}">${c}章 <span class="cmp-span-n">${vs}</span>${n ? `<span class="cmp-coll-n" aria-label="記録${n}件">${n}</span>` : ''}</button>`;
    }
    if (SPAN.items) h += `<span class="cmp-span-n">この範囲の記録：${total}件</span>`;
    el.innerHTML = h;
    el.hidden = false;
  }
  $('#cmp-span') && $('#cmp-span').addEventListener('click', (e) => {
    const b = e.target.closest('[data-span-ch]');
    if (!b || !S.span) return;
    const c = Number(b.dataset.spanCh);
    if (S.ref && S.ref.ch === c) return;
    navigate(spanSegment(c), { keepSpan: true });
  });
  function hideChrome() {
    panelOff();
    $('#cmp-h1').hidden = true;   /* 案内の画面は自分の大見出しを持つ */
    S.look = false; S.solo = null;
    root.classList.remove('is-solo');
    soloBack(false);
    closeMemo({ focus: false });
    main.querySelectorAll('.cmp-memofab').forEach((b) => b.remove());
    for (const id of ['#cmp-bar', '#cmp-lookup', '#cmp-span', '#cmp-mnav', '#cmp-hint', '#cmp-dockl']) { const el = $(id); if (el) { el.innerHTML = ''; el.hidden = true; } }
    main.className = 'cmp-main';
    main.style.cssText = '';
  }
  /* ご利用プランの案内（#594）：ログイン済みだが、モニター・学生の申告・サブスク・無料トライアルのどれも有効でないとき。
     #667：トライアルをまだ始めていない（acc.trial === 'available'）ときだけ「2週間無料ではじめる」を出す。押すと start_trial() で始め、
     成功したらこの箇所を開き直す。始めたことがある（期限切れ）ときはボタンを出さず、見出しの下の文に「無料トライアルは終了しました。」を加える */
  function showPlanGate(acc) {
    gated = true; gateKind = 'plan';
    hideChrome();
    const back = location.pathname + location.search;
    const ended = acc && acc.subscription && acc.subscription.status;  /* 申し込んだことがある＝解約後など */
    const offline = acc && (acc.reason === 'offline' || acc.reason === 'unknown');
    const trialOk = !offline && acc && acc.trial === 'available';
    const trialEnded = !offline && acc && acc.trial === 'used';
    main.innerHTML = `<section class="cmp-gate" aria-labelledby="cmp-gate-h">
      <h1 id="cmp-gate-h">${offline ? 'ご利用の状態を確かめられません' : 'ご利用プランが必要です'}</h1>
      ${offline
        ? '<p>ご利用プランの状態を確かめられませんでした。通信できるところで開き直してください。</p>'
        : `<p>FishGate は、ご利用プラン（月 ¥1,000・年 ¥9,800）でお使いいただけます。学生の方は、申告だけで無料です。${trialEnded ? '無料トライアルは終了しました。' : ''}${ended ? 'ご利用プランは終了しています。' : ''}</p>
      ${trialOk ? `<button type="button" class="cmp-gate-btn app-btn app-btn--primary app-btn--lg" data-gate-trial>2週間無料ではじめる</button>
      <p class="cmp-gate-note" data-gate-trial-note>カードの登録は要りません。終わったあとは月 ¥1,000 で続けられます。学生の方は申告だけで無料です。</p>
      <p class="cmp-gate-msg err" data-gate-trial-err role="status" hidden></p>` : ''}
      <a class="cmp-gate-btn${trialOk ? ' sub' : ' app-btn--primary'} app-btn app-btn--lg" href="/account?return=${encodeURIComponent(back)}#acct-billing" data-gate-plan>ご利用プランを見る</a>
      <a class="cmp-gate-btn sub app-btn app-btn--lg" href="/account/student" data-gate-student>学生の申告</a>`}
      <p class="cmp-gate-sub">これまでに保存したものは、<a href="/account">アカウント</a>からいつでも書き出せます。<br>本文を読むことと検索は、無料で使えます。</p>
    </section>`;
    document.title = 'FishGate：ご利用プラン';
    const tb = main.querySelector('[data-gate-trial]');
    if (tb) {
      tb.addEventListener('click', async () => {
        const err = main.querySelector('[data-gate-trial-err]');
        tb.disabled = true; tb.textContent = 'はじめています…';
        if (err) err.hidden = true;
        try {
          await A.trial.start();
          location.reload();  /* 判定（prepAccess）からやり直して、この箇所のワークスペースを開く */
        } catch (_) {
          tb.disabled = false; tb.textContent = '2週間無料ではじめる';
          if (err) { err.textContent = 'はじめられませんでした。時間をおいてもう一度お試しください。'; err.hidden = false; }
        }
      });
    }
  }
  function showLoginGate(notice) {
    gated = true; gateKind = 'login';
    hideChrome();
    const back = location.pathname + location.search;
    const place = placeLabel();
    main.innerHTML = `<section class="cmp-gate" aria-labelledby="cmp-gate-h">
      <h1 id="cmp-gate-h">ログインが必要です</h1>
      ${notice ? `<p class="cmp-gate-msg${notice.err ? ' err' : ''}" role="status">${esc(notice.text)}</p>` : ''}
      <p>FishGate はログインしてお使いいただけます。${place ? `ログインすると、${esc(place)} に戻ります。` : 'ログインすると、この画面に戻ります。'}</p>
      ${A ? '<div class="cmp-gate-login" data-gate-login></div>' : ''}
      <p class="cmp-gate-sub">本文を読むことと検索は、ログインなしで使えます。</p>
      <p class="cmp-gate-legal"><a href="/terms">利用規約</a>・<a href="/privacy">プライバシーポリシー</a></p>
    </section>`;
    /* #878：ここで直接ログインする（/account を経由しない）。戻り先はこの箇所 */
    if (A) window.LoginMethods.mount(main.querySelector('[data-gate-login]'), { returnTo: back, prefix: 'cmp-gate' });
    document.title = 'FishGate：ログイン';
  }
  if (!A) {
    showLoginGate({ err: true, text: 'ログインの機能を読み込めませんでした。時間をおいて開き直してください。' });
  } else {
    A.init().then(async (st) => {
      if (st && st.user) {
        if (WS) WS.load(A);   /* #958：本文の読み込みと並べて読んでおく */
        const acc = await A.prepAccess();
        if (acc.allowed) { start(); hlStartup(); } else showPlanGate(acc);
      } else showLoginGate(window.LoginMethods.notice());
      /* 開いている間にログアウトした（別のタブ・/account を含む）ら案内に切り替え、ログインの案内の間にログインしたら開き直す */
      A.onChange((s) => {
        if (!s || !s.ready) return;
        if (!s.user && gateKind !== 'login') showLoginGate(null);
        else if (s.user && gateKind === 'login') location.reload();
      });
    }, () => showLoginGate({ err: true, text: 'ログインの状態を確かめられませんでした。時間をおいて開き直してください。' }));
  }

  /* #660：初回だけの順路の案内（1行）。閉じたらこの端末では再表示しない。旧約の箇所（語を押せない）では出さない */
  const FLOW_HINT_KEY = 'prep_hint_flow_done_v1';
  const FLOW_HINT_TEXT = '語を押すと、意味と次の操作が出ます。気になるものは記録して、最後に書き出せます。';   /* #776：スマホはパネルの辞書、PC は右の面の語義。#947：「＋ 記録する」は外し、メモの入口は PC の「メモ」とスマホの下端のボタン。「記録して」は調べた結果・ハイライトの記録が残るので文は変えない */
  function flowHintDone() { try { return localStorage.getItem(FLOW_HINT_KEY) === '1'; } catch (_) { return false; } }
  /* #719 段階1：スマホ幅では、本文の上の説明文は初回だけ（出した時点で「出した」をこの端末に残し、次からは出さない。閉じればその場で消える）。
     PC 幅は従来どおり（閉じるまで出す） */
  const markShownOnMobile = (key) => { if (isMobile()) { try { localStorage.setItem(key, '1'); } catch (_) { /* 静寂 */ } } };
  /* #869：押せる語（原文と、#876 から口語訳・WEB）が本文に出ているときだけ出す。押せない訳を読んでいる間は隠し、替えたら出す（スマホの「初回だけ」は、出した時に数える） */
  let flowHint = '';   /* ''＝まだ箇所を開いていない｜'wait'｜'on'｜'off'＝閉じた・前に出した */
  function wordsPressable() {
    if (S.ot || !S.ref) return false;
    const u = visibleUnits(), gk = (k) => langOf(k) === MAT_GREEK || (isTrMat(k) && ALIGNED_TR.includes(k.slice(3)));
    return (u.includes('read') && gk(readNow())) || (u.includes('text') && shownMats().some(gk));
  }
  function syncFlowHint() {
    const el = $('#cmp-hint');
    if (!el || !flowHint || flowHint === 'off') return;
    if (!wordsPressable()) { el.hidden = true; return; }
    if (flowHint === 'wait') { flowHint = 'on'; showFlowHint(el); }
    el.hidden = false;
  }
  function showFlowHint(el) {
    markShownOnMobile(FLOW_HINT_KEY);
    el.innerHTML = `<span class="cmp-hint-t">${esc(FLOW_HINT_TEXT)}</span>`
      + '<button type="button" class="cmp-x cmp-hint-x app-btn app-btn--sm app-btn--ghost app-btn--icon" data-hint="close" aria-label="案内を閉じる（次からは出しません）" title="閉じる（次からは出しません）">×</button>';
    el.dataset.kind = 'flow';
    el.onclick = (e) => {
      if (!e.target.closest('[data-hint="close"]')) return;
      el.hidden = true;
      flowHint = 'off';
      try { localStorage.setItem(FLOW_HINT_KEY, '1'); } catch (_) { /* 保存できない環境では次回も出る（静寂） */ }
    };
  }
  /* #961：取り込みの案内（1行）。はじめの3問で「取り込む」を選んだ人だけに、ワークスペースを開いたときに出す。
     出す印は app/prep/start-page.js が置く（ほかの人には印が無いので出ない）。押すと、いつもの取り込みのポップアップ（openMineMgr）が開く。
     「×」で閉じるか、訳を1つ取り込むと印を消し、次からは出さない。すでに取り込んだ訳がある端末でも出さない。
     順路の案内と同じ場所を使い、これが出ている間は順路の案内を重ねない（順路の案内は、次に開いたときに出る） */
  const IMPORT_GUIDE_KEY = 'prep_import_guide_v1';
  function importedAny() {
    return Object.values(textsLoad()).some((ch) => isObj(ch) && Array.isArray(ch.entries) && ch.entries.some((e) => e && e.label !== MINE_DEFAULT_LABEL && Object.keys(e.verses || {}).length));
  }
  function importGuideDone() {
    try { localStorage.removeItem(IMPORT_GUIDE_KEY); } catch (_) { /* 静寂 */ }
    const el = $('#cmp-hint');
    if (el && el.dataset.kind === 'import') { el.hidden = true; el.innerHTML = ''; el.dataset.kind = ''; }
  }
  function showImportGuide() {
    let on = false;
    try { on = localStorage.getItem(IMPORT_GUIDE_KEY) === '1'; } catch (_) { on = false; }
    if (!on) return false;
    if (importedAny()) { importGuideDone(); return false; }
    const el = $('#cmp-hint');
    el.innerHTML = '<span class="cmp-hint-t">いつも使う訳を持ち込むと、本文と並べて読めます。</span>'
      + '<button type="button" class="cmp-btn app-btn app-btn--sm" data-hint="import" aria-haspopup="dialog">手元の訳を持ち込む</button>'
      + '<button type="button" class="cmp-x cmp-hint-x app-btn app-btn--sm app-btn--ghost app-btn--icon" data-hint="close" aria-label="案内を閉じる（次からは出しません）" title="閉じる（次からは出しません）">×</button>';
    el.dataset.kind = 'import';
    el.onclick = (e) => {
      const b = e.target.closest('[data-hint]');
      if (!b) return;
      if (b.dataset.hint === 'close') { importGuideDone(); return; }
      openMineMgr(b);
      MP.fromMats = MP.open;   /* 取り込んだ訳は、比較に出る状態にする（「比較する翻訳」から開いたときと同じ） */
    };
    el.hidden = false;
    return true;
  }
  /* #961：使い方。BibleGreen の「使い方」と同じ使い方ガイド（app/ui/guide-mode.js）を、この画面のまま開く（中身は app/compare/compare-guide.js）。
     スマホは、開いている面を閉じてから、下部ナビの上に出す */
  function openGuide() {
    if (!window.GuideMode) return;
    closeTextMenus();
    if (isMobile() && S.panel) setPanel(null);
    window.GuideMode.open('fishgate');
  }
  function showArrivalHint() {
    if (!S.ref) return;
    if (showImportGuide()) { flowHint = 'off'; return; }
    flowHint = flowHintDone() ? 'off' : 'wait';
    syncFlowHint();
  }

  /* 検証用の窓口（画面からは使わない） */
  window.__compare = {
    state: S, get config() { return cfg; }, setLayout, openEntry, selectToken, selectVerse, visibleUnits, orderedMats, readNow,
    /* ジャンルごとの、今の箇所で選べる単位（#603） */
    genres: () => GENRES.map((g) => ({ id: g.id, label: g.label, units: g.units.filter(unitAvailable) })),
    cols: colsNow, addCol, closeCol, closeTab,
    /* タブの列があるか（無ければ idx -1）と、その中身 */
    inspector: () => { const on = !isMobile() && colsNow().includes(INSP); return { idx: on ? 1 : -1, tab: cfg.insp.tab, dist: cfg.insp.dist, unit: on ? colUnit(INSP) : null }; },
  };
})();
