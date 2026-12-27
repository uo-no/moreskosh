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
 * 面はジャンルで組み立てない（#615）：標準は「左＝本文（固定）／右＝インスペクタ」。インスペクタはタブ［語｜分布｜集めたもの］、分布タブの中はチップ［著者｜共起｜構文｜意味領域］。
 * 本文ジャンルの面はタブ［○○を読む｜1節ずつ比較して読む］（#666）。比較はギリシャ語・語順・各訳・取り込んだ訳を「材料」として選ぶ（下の「表示単位と配置」）。
 * 本文の違いは、どちらのタブでも本文の下の注釈（#666）。
 * 構成（面の配置・各面の表示単位・本文の材料・絞り込み・文字サイズ・区切りの比率）は localStorage に自動保存し、次回復元する。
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
    { id: 'author', label: '著者ごと' },
    { id: 'cooc', label: '一緒に出る語' },
    { id: 'syntax', label: '役割ごと' },
    { id: 'domains', label: '意味の分類' },
    { id: 'collected', label: '記録' },
    { id: 'xref', label: '関連箇所' },   /* #771：並行箇所と相互参照をここにまとめる。#685：選択中の節の相互参照（OpenBible.info）。PC の右の面のタブだけ */
  ];
  const UNIT_LABEL = Object.fromEntries(UNITS.map((u) => [u.id, u.label]));
  const TAB2_LABEL = '1節ずつ比較して読む';
  /* #730：旧約の箇所で材料に出せる内蔵の訳。口語訳（JA1955）・文語訳（BUN）は旧約39書すべてあり、WEB は旧約の本文を収録していないので並べない。
     キーは 'tr:コード'（取り込んだ訳の 'mine:訳名' と別の名前空間） */
  const OT_TRS = [{ code: 'JA1955', label: '口語訳' }, { code: 'BUN', label: '文語訳' }];
  const otTrKey = (code) => 'tr:' + code;
  /* #757：七十人訳（LXX、Swete 版）。データの読み込み・節の並べ方・文言は compare-lxx.js。どの章でも選択肢に出し、読めなかったときは面の中に出す */
  const LXX_KEY = 'lxx:swete';
  const LX = window.CompareLxx;
  const GENRES = [
    { id: 'text', label: '本文', units: ['read', 'text'] },
    { id: 'dict', label: '辞書', units: ['dict'] },
    { id: 'dist', label: '用例', units: ['author', 'cooc', 'syntax', 'domains'] },
    { id: 'collected', label: '記録', units: ['collected'] },
    { id: 'xref', label: '関連箇所', units: ['xref'] },
  ];
  const genreOf = (unit) => GENRES.find((g) => g.units.includes(unit)) || GENRES[0];
  /* #615（UIUX-2）：PC の面はジャンルで組み立てない。標準は「左＝本文（固定）／右＝インスペクタ」。
     インスペクタは cfg.panes の中の 'insp' という印で置き、中身はタブ［語｜分布｜集めたもの］（cfg.insp.tab）と、
     分布タブの中のチップ［著者｜共起｜構文｜意味領域］（cfg.insp.dist）で決まる。インスペクタ以外の面は本文ジャンルの単位だけ
     （辞書・分布・集めたものを左の面に置くことはできない。意図した削減）。モバイルは下部ナビのまま（面の見出しはタブとチップ）。 */
  const INSP = 'insp';
  const TEXT_UNITS = GENRES[0].units;   /* read・text */
  const TEXT_FILL = ['text', 'read'];
  /* #661：PC の右の面のタブは、語の選択状態にかかわらず［集めたもの｜語義｜分布］の3つに固定する（#647 で外した「集めたもの」を戻す。
     語を選ぶと語義へ移る便利さはそのまま。集めたものへは1操作で戻れる）。箇所バーの「集めたもの（件数）」は同じタブを開くショートカット。
     スマホ幅の辞書はタブを持たない（#899。語を押すと、その語の下に語義と用例が開く）。
     「語」は左の「語の役割」と名前が重なるため、辞書のタブは中身の名前「語義」にする（#647） */
  /* #685：右の面のタブの並びは［記録｜語義｜分布｜相互参照］。
     スマホ幅では下部ナビを増やさず、相互参照はパネルの「関連」に出す */
  const INSP_TABS = [{ id: 'collected', label: '記録' }, { id: 'dict', label: '語義' }, { id: 'dist', label: '用例' }, { id: 'xref', label: '関連箇所' }];
  /* #771：画面に出す名前は、タブ＝［記録｜語義｜用例｜関連箇所］、用例の中＝［著者ごと｜一緒に出る語｜役割ごと｜意味の分類］
     （内部の id と、上のコメントの「分布」「共起」「意味領域」はそのまま） */
  const DIST_CHIPS = ['author', 'cooc', 'syntax', 'domains'].map((id) => ({ id, label: UNIT_LABEL[id] }));
  const DIST_UNITS = DIST_CHIPS.map((c) => c.id);
  const INSP_UNITS = ['dict', ...DIST_UNITS, 'collected', 'xref'];
  const UI_VERSION = 615;   /* この版より前に保存された構成は、初回だけ標準レイアウトで開き直す（#615 仕様5） */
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
  const MATS_SOFT_MAX = 5;   /* 並列はこの数までが見やすい目安（硬い上限は置かない） */
  /* #666：「○○を読む」の選択肢。材料（ギリシャ語・語順・各訳・取り込んだ訳／自分の訳文）に、文の構造（da）を加えたもの（語の役割は #683 で外した） */
  const READ_DA = MAT_DA;
  const READ_NAMES = { greek: 'SBLGNT', wo: '語順', da: '文の構造' };
  const validRead = (k) => validMat(k) && !isSlot(k);   /* 置き場所（#723）は「読む」には選べない */
  const READ_VERSION = 666;   /* この版より前に保存された構成（面の単位×訳文の密度）は、一度だけ二本立ての形へ読み替える */
  /* 面の配置（PC）。areas は面の並び（a,b,c,d＝panes[0..3]） */
  const LAYOUTS = {
    '1': { label: '本文だけ', cols: 1, rows: 1, areas: [['a']] },
    '2h': { label: '横2分割', cols: 2, rows: 1, areas: [['a', 'b']] },
    '3h': { label: '横3並び', cols: 3, rows: 1, areas: [['a', 'b', 'c']] },
    'L2R1': { label: '左が上下2段・右が1つ', cols: 2, rows: 2, areas: [['a', 'b'], ['c', 'b']] },
    'R2L1': { label: '右が上下2段・左が1つ', cols: 2, rows: 2, areas: [['a', 'b'], ['a', 'c']] },
    '4': { label: '4分割（田型）', cols: 2, rows: 2, areas: [['a', 'b'], ['c', 'd']] },
    '2c': { label: '本文を2つ', cols: 2, rows: 1, areas: [['a', 'b']] },   /* #617：本文の2面（インスペクタなし）。本文面は最大2面・左配置 */
  };
  /* #617：レイアウトは名前付きプリセットのドロップダウンで選ぶ。本文面は最大2面・左配置の制約（#615 引き継ぎ）を満たす3つだけを出す。
     3h・L2R1・R2L1・4 の定義は、保存済みの構成を読めるように残す（プリセットには出さない。残すかどうかは本人の確認待ち） */
  /* #647：名前は何が並ぶかが言葉から分かるものにする（候補。本人の確認で決める）。旧：標準（本文＋道具）／本文ワイド／比較（2面） */
  const PRESETS = [
    { id: '2h', label: '本文と右の欄' },
    { id: '1', label: '本文だけ' },
    { id: '2c', label: '本文を2つ並べる' },
  ];
  /* 各配置でインスペクタを置く面の番号（右側の面。1面はインスペクタなし＝本文だけ） */
  const INSP_SLOT = { '1': -1, '2h': 1, '3h': 2, 'L2R1': 1, 'R2L1': 1, '4': 1, '2c': -1 };
  const paneCount = (lid) => new Set(LAYOUTS[lid].areas.flat()).size;
  /* #666：本文の面の単位は2つ（読む・比較）だけなので、本文の面が3つ要る配置（田型。プリセットには出していない旧配置）は、
     面を閉じたときと同じ形（左が上下2段＋右1面）で開く */
  const fitLayout = (lid) => (LAYOUTS[lid] && paneCount(lid) - (INSP_SLOT[lid] >= 0 ? 1 : 0) > TEXT_UNITS.length ? 'L2R1' : lid);
  /* モバイルの下部ナビ（app/prep/prep-nav.js の項目）。#775 からホーム／読む／書き出すの3つ。ホームは /prep/home へのリンク、書き出すは書き出すシート。
     読む（id は text）の土台は本文（read）の1面だけ。比較／関連／辞書は、本文の上に重なるパネル（renderPanel）の中に出す。
     記録の面（collected）は、書き出すシートの「記録を開く」から開く */
  const MOBILE_NAV = { text: ['read'], collected: ['collected'] };
  const mobileNavOf = (unit) => (unit === 'collected' ? 'export' : 'text');

  const DEFAULT_CONFIG = {
    layout: '2h',
    panes: ['text', INSP],
    insp: { tab: 'dict', dist: 'author' },   /* #615：インスペクタのタブと、分布タブのチップ */
    uiv: UI_VERSION,
    sizes: {},                /* #647：分割の初期値は同じ幅（50:50）。区切りをドラッグした比率だけを配置ごとに保存する */
    mats: ['greek', 'tr:JA1955', 'tr:WEB'],   /* 「1節ずつ比較して読む」の材料（#603） */
    tabs: ['greek', 'tr:JA1955', 'tr:WEB'],   /* #869：スマホの本文の上に並べる言語のタブ（tabsFrom） */
    read: 'greek',            /* #666：「○○を読む」で選んでいるもの（validRead） */
    rv: READ_VERSION,
    textLayout: 'stack',      /* stack＝段組（節ごとに材料の行を縦に）／ columns＝列並び（ギリシャ語と各訳を横の列に。材料がギリシャ語と訳だけのとき） */
    dictFilter: 'all',        /* all＝全トークン／ assigned＝割り当て済みの語だけ */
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
    out.sizes = Object.assign({}, DEFAULT_CONFIG.sizes, c.sizes || {});
    if (!LAYOUTS[out.layout]) out.layout = DEFAULT_CONFIG.layout;
    const fitted = fitLayout(out.layout);
    if (fitted !== out.layout) out.layout = fitted;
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
    /* 旧単位（greek・tr:<訳>・mine・wo）の面は本文（text）に読み替える。重なりは normalizePanes（TEXT_FILL）で解く */
    out.panes = normalizePanes((Array.isArray(out.panes) ? out.panes : []).map(legacyUnit), out.layout);
    out.insp = normalizeInsp(c.insp);
    /* #615 仕様5：インスペクタより前の構成（ジャンルで組んだ面）は、初回だけ標準レイアウト（左＝本文／右＝インスペクタの語タブ）で開く。
       材料・文字サイズ・幅などの見せ方の設定はそのまま。モバイルの構成（m）も変えない */
    const resetLayout = c.uiv !== UI_VERSION;
    if (resetLayout) {
      out.layout = DEFAULT_CONFIG.layout;
      out.panes = DEFAULT_CONFIG.panes.slice();
      out.insp = Object.assign({}, DEFAULT_CONFIG.insp);
      out.uiv = UI_VERSION;
    }
    out.m.lane = legacyUnit(out.m.lane);
    out.m.lower = legacyUnit(out.m.lower);
    if (![0, 1, 2].includes(out.font)) out.font = 1;
    if (!['stack', 'columns'].includes(out.textLayout)) out.textLayout = 'stack';
    if (!['all', 'assigned'].includes(out.dictFilter)) out.dictFilter = 'all';
    /* #647：#646 までの既定値（横2分割の 0.55:0.45）は構成と一緒に保存されていたため、ドラッグした値と区別できない形で残っている。
       ちょうどこの値のものは旧既定値とみなして捨て、同じ幅で開く（ドラッグで決めた比率はこの値にまずならないので、そのまま使う） */
    const s2h = out.sizes['2h'];
    const oldDefault = s2h && Array.isArray(s2h.cols) && s2h.cols.length === 2 && s2h.cols[0] === 0.55 && s2h.cols[1] === 0.45 && !s2h.rows;
    if (oldDefault) { out.sizes = Object.assign({}, out.sizes); delete out.sizes['2h']; }
    syncLegacy(out);
    /* 移行は一度だけ：読み替えた構成を端末へ書き戻す（アカウントへの送信はしない。次に構成を変えたときに上がる） */
    if (migrated || resetLayout || oldDefault || readMig || hadRole) { try { localStorage.setItem(STORE_KEY, JSON.stringify(out)); } catch (_) { /* 静寂 */ } }
    return out;
  }
  function normalizeInsp(x) {
    const o = x && typeof x === 'object' ? x : {};
    return {
      tab: INSP_TABS.some((t) => t.id === o.tab) ? o.tab : DEFAULT_CONFIG.insp.tab,
      /* #663：分布の初期チップは左端。利用者が自分でチップを選んだ（distPicked）ときだけ、その選択を次回も持ち越す */
      dist: o.distPicked && DIST_UNITS.includes(o.dist) ? o.dist : DIST_CHIPS[0].id,
      distPicked: !!o.distPicked && DIST_UNITS.includes(o.dist),
    };
  }
  /* インスペクタの今の中身（表示単位） */
  const inspUnit = () => (cfg.insp.tab === 'dist' ? cfg.insp.dist : cfg.insp.tab);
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
    const panes = (Array.isArray(c.panes) ? c.panes : DEFAULT_CONFIG.panes).map((p) => {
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
    const srcs = [...(Array.isArray(c.panes) ? c.panes : DEFAULT_CONFIG.panes), m.lane, m.split ? m.lower : null].filter((x) => typeof x === 'string');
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
    return o;
  }
  function saveConfig() {
    syncLegacy(cfg);
    try { localStorage.setItem(STORE_KEY, JSON.stringify(cfg)); } catch (_) { /* 保存できない環境では復元しない（静寂） */ }
    /* アカウント基盤（#580）：保存先が「アカウント」のときだけ、構成（設定同期）をアカウントへも上げる */
    if (window.Account) window.Account.notifyLocalChange(STORE_KEY);
  }
  /* #615：面の並びを配置に合わせる。インスペクタは配置ごとの右側の面（INSP_SLOT）に1つだけ、ほかの面は本文ジャンルの単位
     （保存済みの順を保ち、足りなければ TEXT_FILL の順で補う）。辞書・分布・集めたものが残っていた面は本文ジャンルで埋める */
  function normalizePanes(panes, lid) {
    const n = paneCount(lid);
    const slot = INSP_SLOT[lid];
    const texts = [];
    for (const p of Array.isArray(panes) ? panes : []) if (TEXT_UNITS.includes(p) && !texts.includes(p)) texts.push(p);
    for (const p of TEXT_FILL) if (!texts.includes(p)) texts.push(p);
    const out = [];
    for (let i = 0; i < n; i++) out.push(i === slot ? INSP : texts.shift());
    return out;
  }
  function sizesFor(lid) {
    const L = LAYOUTS[lid];
    const s = cfg.sizes[lid] || {};
    const eq = (k) => Array.from({ length: k }, () => 1 / k);
    const cols = Array.isArray(s.cols) && s.cols.length === L.cols ? s.cols : eq(L.cols);
    const rows = Array.isArray(s.rows) && s.rows.length === L.rows ? s.rows : eq(L.rows);
    return { cols, rows };
  }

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
    heb: null,            /* #693：赤版（本人のアカウントだけ）。旧約の箇所でヘブライ語本文を出すとき { data, sel }、読めなかったとき { error }。出さないときは null */
    otTr: null,           /* #730：旧約の箇所の内蔵の訳（口語訳）。{ JA1955: { verses } | null }。読めなかった訳は null（失敗の文を出す）。新約の箇所では null */
    lxx: null,            /* #757：旧約の箇所の七十人訳（CompareLxx.load の戻り値。出す章だけ）。読めた章だけを持つ */
    lxxSel: null,         /* #758：詳細を開いている七十人訳の語（「七十人訳の節/語の位置」） */
    otLane: 'read',       /* #705：旧約の面のタブ（'read'＝○○を読む｜'otcmp'＝1節ずつ比較して読む（#701））。heb が null のときは常に自分の訳文 */
    otColl: false,        /* #720：旧約の箇所で「記録」の面を出しているか（PC は本文の右に並べる・スマホは1面に切り替える。保存しない） */
    look: false,          /* #738：読むの中の切り替え。true＝「調べる」側（本文の面はそのまま下に残す。保存しない） */
    otRead: null,         /* #705：「○○を読む」で選んでいるもの（'heb'｜'mine'＝自分の訳文｜'mine:訳名'）。null＝端末内の保存（compare_ot_read_v1）か既定のヘブライ語 */
    revealVid: null,      /* #616：語を押した直後（語タブで該当行を出して点滅させる対象） */
    roleLayer: false,     /* #682：「語の役割で読む」の独立レイヤーを開いている（この画面を開いている間だけ。先頭の本文の面に出す。本文のタブ・選択は変えない） */
    plClosed: false,      /* #685：本文の下の「並行箇所」の注釈を閉じた（この画面を開いている間だけ。既定は開く） */
    linkBack: null,       /* #685：並行箇所・相互参照から開いたときの、元の箇所（{ ref, span, label }）。箇所バーの「← 戻る」に使う。
                             #739：「調べる」の結果から開いたときは lk＝true・箇所の鍵 key・面 unit・その前の戻り先 prev も持つ（戻ると選んでいた語まで戻る）
                             #695：Greekn の検索から開いたときは、元の箇所で選んでいた語（sel：「節.語の位置」）も持つ */
    searchBack: null,     /* #695：Greekn の検索結果から開いたときの、検索結果の URL（/ja/search/…）。箇所バーの「← 検索結果に戻る」に使う */
    searchHit: '',        /* #695：検索結果から開いたときのヒットの語（「節.語の位置」）。再読み込みでも同じ語を選ぶため URL に残す */
    panel: null,          /* #775：スマホ幅のパネルで開いているタブ（'xref'｜'dict'｜'cmp'。null＝閉じている。保存しない） */
    pnR: null,            /* #775：パネルの高さ（画面の高さに対する比）。null＝既定（PN_DEF） */
    naFocus: null,        /* #726：本文の「本文の違い」の印から1節ずつへ移るとき、その節の「本文の違い」を見える位置へ寄せる */
    xrefMore: '',         /* #685：相互参照を全部出している節（「書.章:節」）。既定は CompareLinks.XREF_DEFAULT 件まで */
    relXref: '',          /* #896：「関連箇所」で相互参照の側を選んでいる範囲（「書.章:節-節」）。ほかの範囲では既定の並行箇所 */
    na28Closed: false,    /* #666：本文の下の「本文の違い」の注釈を閉じた（この画面を開いている間だけ。既定は開く） */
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
  function readNow() {
    const k = cfg.read;
    if (isMineMat(k) && !mineChapterLabels().includes(k.slice(5))) return isMobile() ? ntTabs()[0] : MAT_GREEK;   /* #869：スマホはタブにあるものへ */
    return validRead(k) ? k : MAT_GREEK;
  }
  function readName(k) {
    if (READ_NAMES[k]) return READ_NAMES[k];
    if (SLOT_NAMES[k]) return SLOT_NAMES[k];
    if (isTrMat(k)) return TR_BY_CODE[k.slice(3)].short;
    if (isMineMat(k)) return k.slice(5);
    return READ_NAMES.greek;
  }
  const readTabLabel = () => `${readName(readNow())}を読む`;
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
       #693：本人のアカウントで赤版を読める書（申命記）は、同じ1面のタブ［ヘブライ語｜自分の訳文］で切り替える。
       #701：そのタブに「1節ずつ比較して読む」（ヘブライ語と取り込んだ訳を節ごとに並べる）を足した［ヘブライ語｜1節ずつ比較して読む｜自分の訳文］ */
    if (S.ot) {
      /* #730：口語訳を材料に足したので、ヘブライ語の有無（赤版）に関わらずタブ［○○を読む｜1節ずつ］を出す。読む面の中身は otReadNow() で決まる */
      const rn = otReadNow();
      const face = S.otLane === 'otcmp' && !isMobile() ? 'otcmp' : rn === 'heb' ? 'heb' : rn.startsWith('tr:') || rn === LXX_KEY ? 'otread' : 'mine';
      /* #720：旧約でも「記録」を使える。スマホは記録の1面に切り替え（下ナビ）、PC は本文の右に記録の面を並べる（箇所バーの「記録」） */
      if (S.otColl) return isMobile() ? ['collected'] : [face, 'collected'];
      return [face];
    }
    if (isMobile()) {
      /* #775：土台は本文（read）か記録（collected）の1面だけ。保存済みの構成がほかの単位（比較・語義など）でも本文で開く（構成は書き換えない） */
      return [cfg.m.lane === 'collected' ? 'collected' : 'read'];
    }
    /* #615：インスペクタの面は今のタブ（分布ならチップ）の単位。本文ジャンルの面で選べない単位（役割の非公開箇所）は本文ジャンルで埋める */
    return cfg.panes.map((p) => (p === INSP ? inspUnit() : unitAvailable(p) ? p : null))
      .map((p, i, arr) => p || TEXT_FILL.find((f) => !arr.includes(f) && unitAvailable(f)));
  }
  const inspIdx = () => (isMobile() || S.ot ? -1 : cfg.panes.indexOf(INSP));

  /* ───────── 箇所バー ───────── */
  /* #595：旧約39書も並べる（ot＝true）。旧約は経路C（bible.com の共有）の貼り付けと「自分の訳文」のレーンだけで使う */
  function bookList() {
    if (typeof SB_BOOKS === 'undefined' || !SB_BOOKS.nt) return [];
    const nt = SB_BOOKS.nt.map((b) => ({ key: b.key, name: b.name, chapters: b.ch }));
    const ot = (SB_BOOKS.ot || []).map((b) => ({ key: b.key, name: b.name, chapters: b.ch, ot: true }));
    return nt.concat(ot);
  }
  function renderBar() {
    const books = bookList();
    const r = S.ref;
    const b = books.find((x) => x.key === r.book);
    const bookOpts = (list) => list.map((x) => `<option value="${x.key}"${x.key === r.book ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
    const vOpts = (sel) => S.chapterVerses.map((v) => `<option value="${v}"${v === sel ? ' selected' : ''}>${v}</option>`).join('');
    const mob = isMobile();
    if (mob) { renderMobileBar(books, b, bookOpts, vOpts); syncLook(); return; }
    const dl = $('#cmp-dockl');
    if (dl) { dl.innerHTML = ''; dl.hidden = true; }
    /* #660：上部は3つの区画。左＝FishGate（ホーム＝ダッシュボードへの導線）、中央＝箇所指定、右＝調べる・書き出す・アカウント（#771：記録は右の欄のタブだけ）。
       主作業の出口「書き出す」だけを黒いピルにする */
    $('#cmp-bar').innerHTML = `
      <a class="cmp-brand" href="/prep/home" title="ホーム：続きの箇所・記録のある箇所"><b class="cmp-brand-n">FishGate</b><span class="cmp-brand-h">ホーム</span></a>
      <div class="cmp-bar-place">
        <button type="button" class="cmp-btn cmp-nav app-btn app-btn--sm app-btn--ghost app-btn--icon" data-act="prev" aria-label="${navTitle(-1)}" title="${navTitle(-1)}"${navDest(-1) ? '' : ' disabled'}>‹</button>
        <select class="app-input app-input--sm" id="cmp-book" aria-label="書">${bookOpts(books.filter((x) => !x.ot))}${books.some((x) => x.ot) ? `<optgroup label="旧約（手元の訳だけ）">${bookOpts(books.filter((x) => x.ot))}</optgroup>` : ''}</select>
        <select class="app-input app-input--sm" id="cmp-ch" aria-label="章">${Array.from({ length: b ? b.chapters : 1 }, (_, i) => `<option value="${i + 1}"${i + 1 === r.ch ? ' selected' : ''}>${i + 1}章</option>`).join('')}</select>
        <select class="app-input app-input--sm" id="cmp-vf" aria-label="開始節">${vOpts(r.from)}</select><span class="cmp-dash">–</span>
        <select class="app-input app-input--sm" id="cmp-vt" aria-label="終了節">${vOpts(r.to)}</select><span class="cmp-unit-s">節</span>
        <button type="button" class="cmp-btn cmp-nav app-btn app-btn--sm app-btn--ghost app-btn--icon" data-act="next" aria-label="${navTitle(1)}" title="${navTitle(1)}"${navDest(1) ? '' : ' disabled'}>›</button>
        ${S.searchBack ? `<span class="cmp-bar-break" aria-hidden="true"></span><a class="cmp-btn cmp-linkback cmp-searchback app-btn app-btn--sm" href="${esc(S.searchBack)}" data-search-back title="検索結果に戻る（Greekn）" aria-label="検索結果に戻る"><span>← 戻る<span class="cmp-linkback-l">（検索結果）</span></span></a>` : ''}
        ${S.linkBack ? `<button type="button" class="cmp-btn cmp-linkback app-btn app-btn--sm" data-act="link-back" title="${esc(S.linkBack.label)}へ戻る" aria-label="${esc(S.linkBack.label)}へ戻る">← 戻る<span class="cmp-linkback-l">（${esc(S.linkBack.label)}）</span></button>` : ''}
      </div>
      <div class="cmp-bar-tools">
        ${mob ? '' : lookSegHtml()}
        ${shelfOn() ? '<button type="button" class="cmp-btn app-btn app-btn--sm" data-act="shelf">本棚で開く</button>' : ''}
        <button type="button" class="cmp-btn cmp-btn-primary cmp-export-b app-btn app-btn--primary app-btn--sm app-btn--raised" data-act="export" aria-haspopup="dialog" aria-expanded="false" aria-controls="cmp-export" title="記録したメモ・訳文を、テキストや Word に書き出します">書き出す</button>
        <button type="button" class="cmp-btn cmp-menu-b app-btn app-btn--sm" data-act="settings" aria-haspopup="true" aria-expanded="false" aria-label="アカウント" title="アカウント">${MENU_ICON}</button>
      </div>
      <div class="cmp-settings" id="cmp-settings" role="group" aria-label="アカウント" hidden>${menuHtml()}</div>
      <div class="cmp-settings cmp-export" id="cmp-export" role="dialog" aria-labelledby="cmp-export-h" hidden></div>`;
    syncLook();   /* #738 */
  }
  /* ───────── スマホの操作の置き場（#719 段階1 の1段の上部バーを、#723 段階2 で画面下へ移した）─────────
     上部バーは無い（本文が画面の上端から始まる）。操作は画面下に浮くピルの重なり（Apple Music のナビの上下の形）：
       ナビの上＝切り替えの帯（読む画面だけ。#775：renderPanel。閉じているあいだは左端に箇所のボタン）、
       ナビの行＝左に丸ボタン「…」（頻度の低い操作のメニュー）、右に下部ナビのピル（#cmp-mnav）。
       戻る（検索結果・並行箇所などから開く前の箇所へ）は、戻れるあいだだけ「…」がその場で「←」に替わる（dockLeftHtml。#880 で画面の上の行から移した）。
     #cmp-bar は見えない入れ物として、シート（箇所・メニュー・書き出す）だけを持つ（シートは画面に固定して出す）。
     #725・#808：箇所シートは書 → 章 → 節の順に1面ずつ（章と節は5列の数字の格子。PC の select とは別の部品。移る処理は同じ navigate） */
  const ICO = (name, size, extra) => (window.PrepIcons ? window.PrepIcons.svg(name, Object.assign({ size: size || 20 }, extra || {})) : '');
  function placeShortName() {
    const r = S.ref;
    const short = (typeof BOOK_SHORT !== 'undefined' && BOOK_SHORT[r.book]) || ((bookList().find((x) => x.key === r.book) || {}).name) || r.book;
    return `${short} ${r.ch}:${r.from}${r.to !== r.from ? '–' + r.to : ''}`;
  }
  /* #719：アバター（共通部品 PrepIcons.avatar。ダッシュボードと同じ）。#723：スマホでは「…」のメニューの「アカウント」の中に出す */
  function avatarHtml() {
    const u = window.Account && window.Account.user ? window.Account.user() : null;
    return window.PrepIcons ? window.PrepIcons.avatar(u) : '';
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
  function renderMobileBar(books, b, bookOpts, vOpts) {
    const open = !!S.placeOpen;
    /* #725・#808：箇所シートは上の［書｜章｜節］で面を切り替える。書は一覧、章と節は5列の数字の格子。節は範囲で選び、「開く」で移る。
       面の中身は pkRender（選んでいる途中の状態 S.pk から描く。シートを開いたまま描き直しても選んでいる途中を失わない） */
    $('#cmp-bar').innerHTML = `
      <div class="cmp-settings cmp-sheet cmp-msheet" id="cmp-settings" role="dialog" aria-modal="true" aria-labelledby="cmp-menu-h" hidden><div class="cmp-sheet-bg" data-act="settings-close"></div><div class="cmp-sheet-p">${menuHtml()}</div></div>
      <div class="cmp-settings cmp-export" id="cmp-export" role="dialog" aria-labelledby="cmp-export-h" hidden></div>
      <div class="cmp-sheet cmp-pk" id="cmp-place" role="dialog" aria-modal="true" aria-labelledby="cmp-place-h"${open ? '' : ' hidden'}>
        <div class="cmp-sheet-bg" data-act="place-close"></div>
        <div class="cmp-sheet-p cmp-pk-p">
          <div class="cmp-sheet-h"><b id="cmp-place-h">箇所</b><button type="button" class="cmp-ibtn app-btn app-btn--ghost app-btn--icon" data-act="place-close" aria-label="閉じる" title="閉じる">${ICO('close', 22)}</button></div>
          <div class="cmp-chips" id="cmp-chips" role="region" aria-label="残した箇所"></div>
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
    if (open && S.pk) pkRender();
    const dl = $('#cmp-dockl');
    if (dl) {
      const had = dl.contains(document.activeElement);
      dl.innerHTML = dockLeftHtml(); dl.hidden = false;
      if (had) dl.firstElementChild.focus({ preventScroll: true });   /* #880：戻るを押した後、焦点は替わった「…」へ */
    }
    /* 「…」のアカウントの円形のアバター：画像が読めなければ頭文字に戻す（#719 の上部バーのアバターと同じ） */
    if (window.PrepIcons) window.PrepIcons.bindAvatar($('#cmp-macct .cmp-avatar'), window.Account && window.Account.user ? window.Account.user() : null);
    /* 帯の箇所名も写し直す（箇所を移ったとき・シートの開閉） */
    document.querySelectorAll('#cmp-pn .cmp-place-b').forEach((x) => { x.outerHTML = placeBtnHtml(); });
    renderChips();   /* #880：箇所シートの中の「残した箇所」 */
  }
  /* ───────── #727・#880：残した箇所（スマホ幅だけ）─────────
     残しておきたい箇所を、箇所シートの上のほうに［箇所名 ×］のチップで並べる（横スクロール、スクロールバーなし）。
       ・#880（本人指示）：画面の上端の帯はやめて、箇所シート（下の帯の箇所名）の中へ移した。最初の箇所の自動追加（#869）もやめ、
         「＋ この箇所を残す」を押したときだけ入る。元の箇所へは「…」の場所に出る「←」で戻る（jumpBack）。
       ・#890：今開いている箇所は並べない（タブの［書／章／節］が示す。保存はそのまま）。残していない間だけ「＋ この箇所を残す」を出し、
         並べるものもボタンも無ければ枠ごと出さない。
       ・チップを押すとその箇所へ移ってシートを閉じる（材料・記録の対象は箇所に追随する）。×で外す。
     箇所は箇所URLのパス（/prep/rom/3-21-26・章全体 /prep/jhn/1・章またぎ /prep/luk/1-1-2-3）で持つ。
     保存はこの端末の localStorage（CHIPS_KEY）だけ。アカウントへは送らない */
  const CHIPS_KEY = 'prep_place_chips_v1';
  /* 残した箇所の一覧。まだ一度も保存していなければ null（最初の1回の判定に使う）。読めないパスは捨てる */
  function chipsLoad() {
    let d = null;
    try { d = JSON.parse(localStorage.getItem(CHIPS_KEY) || 'null'); } catch (_) { d = null; }
    if (!Array.isArray(d)) return null;
    const books = bookList();
    const out = [];
    for (const x of d) if (typeof x === 'string' && !out.includes(x) && CD.parsePlacePath(x, books)) out.push(x);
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
    const saved = chipsLoad() || [];
    const isKept = saved.includes(now);
    const kept = saved.filter((p) => p !== now);   /* #890：今の箇所は並べない（保存データからは消さない） */
    const sc = el.querySelector('.cmp-chips-l');
    const keepLeft = sc ? sc.scrollLeft : null;
    /* #801：今の箇所を残していない間だけ「＋ この箇所を残す」を出す（残したあとはチップとして並び、×で外せる） */
    const addBtn = isKept ? '' : `<button type="button" class="cmp-chip-keep app-btn app-btn--sm" data-act="chip-add" aria-label="${esc(chipLabel(now))}を残す">＋ この箇所を残す</button>`;
    const chip = (p) => {
      const l = esc(chipLabel(p));
      return `<span class="cmp-chip" role="listitem"><button type="button" class="cmp-chip-b" data-act="chip-go" data-path="${esc(p)}" title="${l}を開く">${l}</button>`
        + `<button type="button" class="cmp-chip-x" data-act="chip-x" data-path="${esc(p)}" aria-label="${l}を残した箇所から外す" title="外す">${ICO('close', 16)}</button></span>`;
    };
    el.innerHTML = `<div class="cmp-chips-top">${kept.length ? '<span class="cmp-chips-h" id="cmp-chips-h">残した箇所</span>' : ''}${addBtn}</div>`
      + (kept.length ? `<div class="cmp-chips-l" role="list" aria-labelledby="cmp-chips-h">${kept.map(chip).join('')}</div>` : '');
    el.hidden = !kept.length && !addBtn;   /* #890：出すものが無ければ枠ごと出さない */
    /* 横の位置は描き直しの前を保つ */
    const l2 = el.querySelector('.cmp-chips-l');
    if (l2 && keepLeft != null) l2.scrollLeft = keepLeft;
  }
  function chipKeep() {
    const now = placePathNow();
    const list = chipsLoad() || [];
    if (!list.includes(now)) list.push(now);
    if (!chipsSave(list)) { showToast('この端末に保存できませんでした。'); return; }
    renderChips();
    const x = $('#cmp-place [data-act="place-close"].cmp-ibtn');
    if (x) x.focus({ preventScroll: true });   /* 押したボタンは消える（今の箇所はチップにも出さない）ので、シートの「閉じる」へ */
    showToast(`${chipLabel(now)} を残しました`);
  }
  function chipRemove(path, focusAfter) {
    const list = (chipsLoad() || []).filter((x) => x !== path);
    const el = $('#cmp-chips');
    const items = el ? [...el.querySelectorAll('.cmp-chip-b')].map((x) => x.dataset.path) : [];
    const i = items.indexOf(path);
    chipsSave(list);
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
    if (path === placePathNow()) return;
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
     節の一覧は章ごとに1回だけ取得する（新約＝本文データ、旧約＝口語訳の節。取れないときは節の面に知らせを出し、章全体で開ける） */
  const pkVerseCache = new Map();
  function pkInit() {
    const r = S.ref;
    const bk = bookList().find((x) => x.key === r.book);
    const cv = S.chapterVerses;
    const whole = !!cv.length && r.from === cv[0] && r.to === cv[cv.length - 1];   /* 章全体を開いているときは節を選ばない形（「○章を開く」） */
    S.pk = { step: 'ch', book: r.book, ch: r.ch, max: bk ? bk.chapters : r.ch, from: whole ? null : r.from, to: whole ? null : r.to, anchor: null, verses: cv.slice(), req: 0 };
    pkVerseCache.set(r.book + '/' + r.ch, S.chapterVerses.slice());
  }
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
    const books = bookList();
    const nt = books.filter((x) => !x.ot), ot = books.filter((x) => x.ot);
    const bc = $('#cmp-pk-book'), cc = $('#cmp-pk-ch'), vc = $('#cmp-pk-v');
    if (!bc || !cc || !vc) return;
    const keep = [bc, cc, vc].map((c) => c.scrollTop);   /* 描き直しで列のスクロール位置を失わない */
    const had = document.activeElement && document.activeElement.closest && document.activeElement.closest('.cmp-pk-i');
    const focusKey = had ? had.dataset.act + ':' + had.dataset.v : '';
    bc.innerHTML = nt.map((x) => item('pk-book', x.key, pkBookName(x.key), x.key === p.book)).join('')
      + (ot.length ? '<p class="cmp-pk-g">旧約（手元の訳だけ）</p>' + ot.map((x) => item('pk-book', x.key, pkBookName(x.key), x.key === p.book)).join('') : '');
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
    const b = root.querySelector('#cmp-pn [data-act="place"]');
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
    if (open && !isMobile()) p.innerHTML = menuHtml();   /* 戻り先（今の箇所）とログインの状態を、開くときに合わせる */
    p.hidden = !open;
    const b = settingsBtn();
    if (b) b.setAttribute('aria-expanded', String(open));
    if (open && isMobile()) { const f = p.querySelector('.cmp-mi'); if (f) f.focus({ preventScroll: true }); }
  }
  /* ───────── 「…」のメニュー（スマホ、#723）─────────
     頻度の低い操作だけを置く：アカウント（契約の状態・学生の申告・ログアウト）／
     使い方／FishGateについて（規約・プライバシー）／本棚で開く（#839。設定で本棚を選んだときだけ）。箇所・材料・読み方は箇所のピル、面の移動は下部ナビ、語の操作はパネルの辞書にあるので入れない。
     本文の文字サイズ（PC は本文の「表示」）もここの1行。自分の訳文の取り込みは記録のタブだけ、保存先の選択はアカウント設定だけ（#771） */
  const ACCESS_TEXT = { monitor: 'モニターとしてご利用中', student: '学生の申告によりご利用中（無料）', subscription: 'ご契約中', trial: '無料トライアル中', none: 'ご利用プランはまだありません', signed_out: 'ログインしていません', offline: 'ご利用の状態を確かめられませんでした（オフライン）', unknown: 'ご利用の状態を確かめられませんでした' };
  function mobileMenuHtml() {
    const mi = (act, ico, label, sub, extra) => `<button type="button" class="cmp-mi app-menu-item app-menu-item--2line" data-act="${act}"${extra || ''}>${ICO(ico, 22)}<span class="cmp-mi-t"><b>${esc(label)}</b><span class="cmp-mi-s">${esc(sub)}</span></span>${extra ? ICO('down', 18, { cls: 'cmp-mi-d' }) : ''}</button>`;
    return `<div class="cmp-sheet-h"><b id="cmp-menu-h">メニュー</b><button type="button" class="cmp-ibtn app-btn app-btn--ghost app-btn--icon" data-act="settings-close" aria-label="閉じる" title="閉じる">${ICO('close', 22)}</button></div>`
      + '<div class="cmp-mlist">'
      + (shelfOn() ? mi('shelf', 'shelf', '本棚で開く', chipLabel(placePathNow())) : '')   /* #839：スマホの入口はここだけ（PC は上部バー） */
      + fontChoicesHtml()
      + mi('m-acct', 'user', 'アカウント', '契約の状態・学生の申告・ログアウト', ' aria-expanded="false" aria-controls="cmp-macct"')
      + `<div class="cmp-msub" id="cmp-macct" hidden><div class="cmp-macct-who"><span class="cmp-avatar fg-av" aria-hidden="true">${avatarHtml()}</span><p class="cmp-macct-st" data-acct-status>確かめています…</p></div>`
      + `<a class="cmp-mlink app-menu-item" href="${esc(accountHref())}" data-acct-link>アカウント設定</a>`
      + '<a class="cmp-mlink app-menu-item" href="/account/student">学生の申告（申告だけで無料）</a>'
      + '<button type="button" class="cmp-mlink app-menu-item" data-act="m-logout">ログアウト</button></div>'
      + `<a class="cmp-mi app-menu-item app-menu-item--2line" href="/prep#faq">${ICO('help', 22)}<span class="cmp-mi-t"><b>使い方</b><span class="cmp-mi-s">よくある質問</span></span></a>`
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
  /* #771：PC の人型のアイコンはアカウントの項目だけ（ホームのメニューと同じ、行全体が押せる形）。画面の並び・文字の大きさなどは本文の「表示」、
     保存先の選択はアカウント設定（/account）だけに置く */
  const MENU_ICON = '<svg class="cmp-menu-ico" viewBox="0 0 14 14" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="7" cy="4.6" r="2.6"/><path d="M1.8 13c0-3 2.3-4.8 5.2-4.8s5.2 1.8 5.2 4.8z"/></svg>';
  function menuHtml() {
    if (isMobile()) return mobileMenuHtml();   /* #723：スマホは「…」のメニュー */
    const A1 = acct();
    const u = A1 && A1.user ? A1.user() : null;
    return `<a class="cmp-ami app-menu-item" href="${esc(accountHref())}" data-acct-link>${u ? 'アカウント設定' : 'ログイン'}${u && u.email ? `<small>${esc(u.email)}</small>` : ''}</a>`
      + '<a class="cmp-ami app-menu-item" href="/terms">利用規約</a><a class="cmp-ami app-menu-item" href="/privacy">プライバシーポリシー</a>';
  }
  const accountHref = () => '/account?return=' + encodeURIComponent(location.pathname + location.search);
  /* #617：配置のプリセット（名前で選ぶ。現在値が選択状態で見える）。プリセット以外の旧配置は「旧配置」として現在値だけ表示する */
  function presetHtml() {
    const known = PRESETS.some((p) => p.id === cfg.layout);
    const opts = PRESETS.map((p) => `<option value="${p.id}"${p.id === cfg.layout ? ' selected' : ''}>${esc(p.label)}</option>`).join('');
    const legacy = known ? '' : `<option value="" selected disabled>以前の並び（${esc(LAYOUTS[cfg.layout].label)}）</option>`;
    return `<fieldset class="cmp-preset"><legend>画面の並び</legend><select class="app-input app-input--sm" id="cmp-preset" aria-label="画面の並び">${legacy}${opts}</select></fieldset>`;
  }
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
  /* #867：いま本文に出ている項目（置き場所は、埋まっていればその訳に替わる。訳が無い章では置き場所1つが残る） */
  function shownMats() { const om = orderedMats(); return expandSlots(om.length ? om : cfg.mats); }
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
  /* #666：「1節ずつ比較して読む」の材料メニューのボタン。今いくつ選んでいるかを添える（旧「訳文（全訳）▾」の置き換え） */
  function tmenuLabelHtml() {
    return `比較する翻訳<span class="cmp-tmenu-cur">（${shownCount()}）</span><span aria-hidden="true"> ▾</span>`;
  }
  /* #666：「○○を読む」の選択（1つだけ）。選択肢：ギリシャ語／語順／文の構造／各翻訳／この章に取り込んだ訳（自分の訳文）。
     取り込み・管理（どの訳を使えるか・取り込み・削除）への入口も同じプルダウンの末尾に置く（選ぶと管理の画面を開く） */
  function readSelectHtml() {
    const cur = readNow();
    const opt = (k, label) => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(label)}</option>`;
    const gk = [MAT_GREEK, MAT_WO, READ_DA].map((k) => opt(k, READ_NAMES[k])).join('');
    const trs = trChoices([cur]).map((t) => opt('tr:' + t.code, t.label)).join('');   /* #726：休眠の訳は出さない（選んでいるものは残す） */
    const mine = mineChapterLabels().map((l) => opt('mine:' + l, l)).join('');
    return `<select class="cmp-read-sel app-input app-input--sm" aria-label="読むもの（1つ選ぶ）">`
      + `<optgroup label="原文">${gk}</optgroup><optgroup label="翻訳">${trs}</optgroup>`
      + (mine ? `<optgroup label="手元の訳">${mine}</optgroup>` : '') + '</select>';
  }
  /* 列並びは、材料がギリシャ語と訳だけのときだけ */
  const columnsAllowed = (mats) => mats.every((k) => k === MAT_GREEK || isTrMat(k));
  /* 取り込み（貼る・取り込む）で新しく現れた訳名は、本文の材料にも加える（取り込んだ訳がすぐ本文に並ぶように）。旧約の箇所では加えない */
  function mineMatsAdd(labels) {
    if (S.ot) return;
    if (cfg.mats.some(isSlot)) return;   /* #723・#867：置き場所があれば、取り込んだ訳はそこに並ぶ */
    const add = labels.map((l) => 'mine:' + l).filter((k) => !cfg.mats.includes(k));
    if (!add.length) return;
    cfg = Object.assign({}, cfg, { mats: cfg.mats.concat(add) });
    saveConfig();
  }
  /* #887：材料の一覧の見出し。スマホはシートの見出し（sheetHeadHtml）があるので、ここは読み上げ用だけ（重ねて見せない）。PC はこれが唯一の見出し */
  const matLegendHtml = () => `<legend${isMobile() ? ' class="app-vh"' : ''}>比較する翻訳</legend>`;
  /* 「1節ずつ比較して読む」の材料メニュー（#603 追加仕様、#666 で密度の切り替えを外し「訳文をすべて選ぶ」を置いた） */
  function textMenuHtml(unit, idx) {
    if (unit !== 'text') return '';
    const sel = new Set(cfg.mats);
    /* off＝この章に本文が無い訳：チェック不可（disabled・未チェック）にし、理由をその行に出す（チェックが入っているのに出ない状態を作らない） */
    const viaSlot = slotFilled();
    /* #893：訳文が全部選ばれている間は、まとめの行を「訳文をすべて外す」にする */
    const allOn = allTrOn();
    const allLabel = allOn ? '訳文をすべて外す' : '訳文をすべて選ぶ';
    /* #867：名前と補足は1つの箱（cmp-mat-l）に入れる。狭い幅では補足だけが下の行へ回り、名前は折れない */
    const box = (k, label, note, off) => `<label${off ? ' class="is-off"' : ''}><input type="checkbox" name="cmp-mat" value="${esc(k)}"${!off && (sel.has(k) || viaSlot.has(k)) ? ' checked' : ''}${off ? ' disabled' : ''}> <span class="cmp-mat-l">${esc(label)}${note ? `<span class="cmp-note-i">${esc(note)}</span>` : ''}</span></label>`;
    const here = mineChapterLabels();
    const away = cfg.mats.filter(isMineMat).map((k) => k.slice(5)).filter((l) => !here.includes(l));
    return `
      <fieldset class="cmp-mats">${matLegendHtml()}
        <p class="cmp-mat-g">原文</p>
        ${box(MAT_GREEK, READ_NAMES.greek)}${box(MAT_WO, '語順')}${box(MAT_DA, '文の構造')}
        <p class="cmp-mat-g">訳文</p>
        <p class="cmp-mat-pre">${isMobile()
          ? `<button type="button" class="cmp-mat-all" data-act="mats-all-tr"><span class="cmp-mat-all-i" aria-hidden="true">${ICO(allOn ? 'close' : 'check', 18)}</span><span>${allLabel}</span></button>`
          : `<button type="button" class="cmp-btn app-btn app-btn--sm" data-act="mats-all-tr">${allLabel}</button>`}</p>
        ${trChoices(cfg.mats).map((t) => box('tr:' + t.code, t.label)).join('')}
        <p class="cmp-mat-g">手元の訳</p>
        ${here.map((l) => box('mine:' + l, l)).join('')}${away.map((l) => box('mine:' + l, l, '（この章にはまだ持ち込んでいないため選べません）', true)).join('')}
        ${here.length || away.length ? '' : MINE_NONE}
        ${matsImportHtml()}
        <p class="cmp-note">訳文のチェックをすべて外すと、訳文は出ません。</p>
        ${cfg.mats.length > MATS_SOFT_MAX ? `<p class="cmp-note cmp-mat-many" role="status">並列は${MATS_SOFT_MAX}件までが見やすい目安です</p>` : ''}
      </fieldset>`;
  }
  function refreshTextMenus() {
    const mob = isMobile();
    document.querySelectorAll('.cmp-pane .cmp-tmenu').forEach((m) => {
      const pane = m.closest('.cmp-pane');
      m.innerHTML = tmenuInnerHtml(pane.dataset.unit, Number(pane.dataset.idx));
    });
    document.querySelectorAll('.cmp-pane .cmp-tmenu-b').forEach((b) => {
      const unit = b.closest('.cmp-pane').dataset.unit;
      b.innerHTML = mob ? matBtnInner(unit) : unit === 'otcmp' ? otMenuLabelHtml() : tmenuLabelHtml();   /* #719：スマホは材料名の1行 */
    });
    if (mob) refreshLangTabs();   /* #869：手元の訳の増減に追随 */
    if (mob) return;   /* #719：スマホのタブは［読む｜比較］の固定の名前（選んでいるものは材料のボタンに出す） */
    /* 取り込んだ訳が増減したら「○○を読む」の選択肢とタブの名前も写し直す */
    document.querySelectorAll('.cmp-pane .cmp-read-sel').forEach((x) => { x.outerHTML = readSelectHtml(); });
    document.querySelectorAll('.cmp-pane .cmp-rtab[data-rtab="read"]').forEach((b) => { b.textContent = readTabLabel(); });
    /* #705：旧約の「○○を読む」も同じ（この章に取り込んだ訳の増減に追随） */
    document.querySelectorAll('.cmp-pane .cmp-otread-sel').forEach((x) => { x.outerHTML = otReadSelectHtml(); });
    document.querySelectorAll('.cmp-pane .cmp-rtab[data-otlane="read"]').forEach((b) => { b.textContent = otReadTabLabel(); });
  }
  function closeTextMenus(except) {
    document.querySelectorAll('.cmp-pane .cmp-tmenu').forEach((m) => {
      if (m === except || m.hidden) return;
      m.hidden = true;
      const b = m.parentElement.querySelector('.cmp-tmenu-b');
      if (b) b.setAttribute('aria-expanded', 'false');
    });
  }
  /* #771：本文の面の「表示」。見せ方の設定（#603）だけを置く：画面の並び・1節ずつの並べ方（そのタブのときだけ）・文字の大きさ・語義タブに出す語。
     旧約には並びと語義のタブが無いので、文字の大きさだけ。スマホの文字の大きさは「…」のメニュー（fontChoicesHtml） */
  function viewHtml(unit) {
    const radio = (name, v, on, label, dis) => `<label><input type="radio" name="${name}" value="${v}"${on ? ' checked' : ''}${dis ? ' disabled' : ''}> ${label}</label>`;
    const colsOk = columnsAllowed(orderedMats());
    const tl = colsOk ? cfg.textLayout : 'stack';
    const fs = `<fieldset><legend>文字の大きさ</legend>${['小', '中', '大'].map((l, i) => radio('cmp-fs', i, cfg.font === i, l)).join('')}</fieldset>`;
    if (S.ot) return fs;
    return presetHtml()
      + (unit === 'text' ? `<fieldset><legend>訳文の並べ方</legend>${radio('cmp-tl', 'stack', tl === 'stack', '縦に重ねる')}${radio('cmp-tl', 'columns', tl === 'columns', '横に並べる', !colsOk)}
        ${colsOk ? '' : '<p class="cmp-note cmp-tl-note">横に並べられるのは、SBLGNT と内蔵の訳だけを選んでいるときです。</p>'}</fieldset>` : '')
      + fs
      + `<fieldset><legend>語義タブに出す語</legend>${radio('cmp-df', 'all', cfg.dictFilter === 'all', 'すべての語')}${radio('cmp-df', 'assigned', cfg.dictFilter === 'assigned', '語義のある語')}</fieldset>`;
  }
  function viewBtnHtml(unit, idx) {
    if (isMobile() || idx !== 0) return '';
    return `<button type="button" class="cmp-view-b app-btn app-btn--sm" data-act="view" aria-haspopup="true" aria-expanded="false" aria-controls="cmp-view">表示</button><div class="cmp-settings cmp-view" id="cmp-view" role="group" aria-label="表示" hidden>${viewHtml(unit)}</div>`;
  }
  const viewOpen = () => { const p = $('#cmp-view'); return !!p && !p.hidden; };
  function setViewOpen(open, focus) {
    const p = $('#cmp-view');
    if (!p || p.hidden === !open) return;
    if (open) p.innerHTML = viewHtml(p.closest('.cmp-pane').dataset.unit);
    p.hidden = !open;
    const b = p.parentElement.querySelector('.cmp-view-b');
    if (b) { b.setAttribute('aria-expanded', String(open)); if (focus) b.focus(); }
  }
  function refreshSettings() {
    const p = $('#cmp-view');
    if (p) p.innerHTML = viewHtml(p.closest('.cmp-pane').dataset.unit);
    refreshTextMenus();
  }

  /* ───────── 面の組み立て ───────── */
  function renderLayout() {
    const gen = ++S.gen;
    const lrow = main.querySelector(':scope > .cmp-pane .cmp-ltabs');
    if (lrow) langLeft = lrow.scrollLeft;
    if (!isMobile()) panelOff();
    [...main.childNodes].forEach((x) => { if (x !== PN.el) x.remove(); });   /* #775：パネルの器（スマホ幅）は残す */
    main.className = 'cmp-main' + (isMobile() ? ' is-mobile' : '');
    main.dataset.panes = String(S.ot && !isMobile() && S.otColl ? 2 : S.ot || isMobile() ? 1 : new Set(LAYOUTS[cfg.layout].areas.flat()).size);   /* #660：1面のときだけ訳文の行長に上限 */
    root.classList.toggle('cmp-fs-0', cfg.font === 0);
    root.classList.toggle('cmp-fs-2', cfg.font === 2);
    const units = visibleUnits();
    if (!isMobile()) syncLook();   /* #738（スマホ幅は renderPanel から） */
    if (S.ot) {
      /* #595：旧約は1面（自分の訳文）だけ。保存済みの配置（cfg）は変えない */
      const two = !isMobile() && units.length === 2;   /* #720：PC で記録の面を出しているとき */
      main.style.gridTemplateColumns = two ? 'minmax(0, 1fr) minmax(0, 1fr)' : '';
      main.style.gridTemplateRows = '1fr';
      main.style.gridTemplateAreas = two ? '"a b"' : '"a"';
      if (isMobile()) renderMobileNav(); else $('#cmp-mnav').innerHTML = '';
      main.prepend(buildPane(units[0], 'a', 0, gen));
      if (two) main.appendChild(buildPane(units[1], 'b', 1, gen));
      if (isMobile()) { langTabsFit(); renderPanel(); }
      syncFlowHint();
      return;
    }
    if (isMobile()) {
      main.style.gridTemplateColumns = '';
      main.style.gridTemplateRows = '1fr';
      main.style.gridTemplateAreas = '"a"';
      main.prepend(buildPane(units[0], 'a', 0, gen));
      renderMobileNav();
      langTabsFit();
      renderPanel();
      syncFlowHint();
      return;
    }
    $('#cmp-mnav').innerHTML = '';
    syncFlowHint();
    const L = LAYOUTS[cfg.layout];
    const { cols, rows } = sizesFor(cfg.layout);
    /* 区切り（ドラッグで動かす）を列・行のトラックとして挟む */
    const gutterPx = '6px';
    main.style.gridTemplateColumns = cols.map((f) => `minmax(0, ${f}fr)`).join(` ${gutterPx} `);
    main.style.gridTemplateRows = rows.map((f) => `minmax(0, ${f}fr)`).join(` ${gutterPx} `);
    const grid = [];
    for (let ri = 0; ri < L.rows; ri++) {
      const line = [];
      for (let ci = 0; ci < L.cols; ci++) {
        line.push(L.areas[ri][ci]);
        if (ci < L.cols - 1) line.push(L.areas[ri][ci] === L.areas[ri][ci + 1] ? L.areas[ri][ci] : `v${ci}r${ri}`);
      }
      grid.push(line);
      if (ri < L.rows - 1) {
        const g = [];
        for (let ci = 0; ci < L.cols; ci++) {
          g.push(L.areas[ri][ci] === L.areas[ri + 1][ci] ? L.areas[ri][ci] : `h${ri}c${ci}`);
          if (ci < L.cols - 1) {
            const up = grid[grid.length - 1][g.length];
            g.push(L.areas[ri][ci] === L.areas[ri + 1][ci] && L.areas[ri][ci + 1] === L.areas[ri][ci] ? L.areas[ri][ci] : (up.startsWith('v') ? '.' : '.'));
          }
        }
        grid.push(g);
      }
    }
    main.style.gridTemplateAreas = grid.map((l) => `"${l.join(' ')}"`).join(' ');
    const names = [...new Set(L.areas.flat())];
    names.forEach((n, i) => main.appendChild(buildPane(units[i], n, i, gen)));
    const gutters = new Set(grid.flat().filter((n) => /^[vh]\d/.test(n)));
    for (const g of gutters) {
      const el = document.createElement('div');
      el.className = 'cmp-gutter ' + (g[0] === 'v' ? 'is-v' : 'is-h');
      el.style.gridArea = g;
      el.dataset.idx = g[0] === 'v' ? g.slice(1, g.indexOf('r')) : g.slice(1, g.indexOf('c'));
      el.setAttribute('role', 'separator');
      el.setAttribute('aria-orientation', g[0] === 'v' ? 'vertical' : 'horizontal');
      el.title = 'ドラッグで幅を調整';
      main.appendChild(el);
    }
  }

  /* #682：独立レイヤーを出す面か。先頭の本文の面（PC は先頭の非インスペクタ面、モバイルは本文を出している1面）で、
     この章で語の役割が公開されているときだけ。出せない章へ移ったときは閉じる（公開可否は変えない） */
  function layerFor(unit, idx) {
    if (!S.roleLayer) return false;
    if (S.ot || !roleAvailableHere()) { S.roleLayer = false; return false; }   /* 旧約・出せない章：閉じる */
    if (idx !== (isMobile() ? 0 : cfg.panes.findIndex((p) => p !== INSP))) return false;   /* 先頭の本文の面以外は対象外（フラグは触らない） */
    if (!TEXT_UNITS.includes(unit)) return false;   /* 本文でない面（モバイルの語・記録）は出さない。フラグは残す */
    return true;
  }
  /* 入口：「○○を読む」のタブの操作に並べる。公開可の章の、先頭の本文の面だけ */
  function roleOpenHtml(idx) {
    if (S.ot || !roleAvailableHere()) return '';
    if (idx !== (isMobile() ? 0 : cfg.panes.findIndex((p) => p !== INSP))) return '';
    return '<button type="button" class="cmp-role-open app-btn app-btn--sm" data-act="role-open">語の役割で読む</button>';
  }
  function setRoleLayer(on) {
    if (S.roleLayer === on) return;
    S.roleLayer = on;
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
    const n = otLanesNow();
    return [n.heb ? 'ヘブライ語' : '', ...n.trs.map(otTrName), n.lxx ? LX.LABEL : '', ...n.labels].filter(Boolean).join('・');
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
      + '<span class="cmp-pg-n" aria-live="polite"></span>'
      + `<button type="button" class="cmp-pg-b" data-act="pg-next" aria-label="次の節" title="次の節">${ICO('next', 18)}</button></div>`;
  }
  function mobileMatBtnHtml(unit, idx) {
    const cmp = unit === 'text' || unit === 'otcmp';
    return `${cmp ? '' : `<div class="cmp-ltabs" role="list" aria-label="開いている言語">${langTabsHtml()}</div>`}<button type="button" class="cmp-tmenu-b cmp-mat-b" aria-haspopup="dialog" aria-expanded="false" ${cmp ? 'title="比較する翻訳を選ぶ"' : 'aria-label="読むものを選んで足す" title="読むものを選んで足す"'}>${matBtnInner(unit)}</button>`
      + matSheetHtml(cmp ? '比較する翻訳' : '読むもの', tmenuInnerHtml(unit, idx), cmp ? ' cmp-mat-pop' : '');   /* #894：「比較する翻訳」は画面中央のポップアップ */
  }

  function buildPane(unit, area, idx, gen) {
    const pane = document.createElement('section');
    pane.className = 'cmp-pane';
    pane.style.gridArea = area;
    pane.dataset.area = area;
    pane.dataset.unit = unit;
    pane.dataset.idx = String(idx);
    /* #615：ジャンルのセレクトは撤去。本文ジャンルの面は読み方の segmented、それ以外（PC のインスペクタ、モバイルの辞書・分布・集めたもの）は
       タブ［語｜分布｜集めたもの］＋分布タブの中のチップ */
    const g = genreOf(unit);
    const isInsp = idx === inspIdx();
    if (isInsp) pane.dataset.insp = '1';
    /* #666：本文ジャンルの面は、タブ［○○を読む｜1節ずつ比較して読む］（1つ目の名前は選んでいるものに追随する）。
       「読む」のタブではプルダウンで1つだけ選び、「比較」のタブでは「比較する翻訳」のメニュー（複数選択のチェック）で材料を選ぶ */
    const rtab = (u, label) => `<button type="button" role="tab" class="cmp-rtab${u === unit ? ' on' : ''}" data-rtab="${u}" aria-selected="${u === unit}">${esc(label)}</button>`;
    const tabs = g.id === 'text'
      ? `<div class="cmp-rtabs" role="tablist" aria-label="本文の読み方">${rtab('read', readTabLabel())}${rtab('text', TAB2_LABEL)}</div>` : '';
    const unitSel = g.id === 'text' && isMobile()
      ? mobileMatBtnHtml(unit, idx)
      : g.id === 'text'
      ? `${tabs}<div class="cmp-rctl">${unit === 'read' ? readSelectHtml() + roleOpenHtml(idx)
        : `<button type="button" class="cmp-tmenu-b" aria-haspopup="true" aria-expanded="false" title="比較する翻訳を選ぶ">${tmenuLabelHtml()}</button><div class="cmp-tmenu" role="group" aria-label="比較する翻訳" hidden>${textMenuHtml(unit, idx)}</div>${roleOpenHtml(idx)}`}</div>`
      : inspHeadHtml(unit);
    const mob = isMobile();
    /* #682：「語の役割で読む」の独立レイヤー。先頭の本文の面を、図だけの面に差し替える（本文のタブ・選択・材料は変えない。右の面はそのまま） */
    const layerOn = layerFor(unit, idx);
    if (layerOn) pane.dataset.layer = 'role';
    /* 左の先頭の本文面は固定（閉じない）。インスペクタを閉じると本文だけの1面になる */
    /* #771：右の欄の開閉は、同じ形のアイコン（PANEL_ICO）を同じ位置（見出しの右端）に出す。文字は出さず aria-label で伝える */
    const closeLabel = isInsp ? '右の欄を閉じる' : 'この欄を閉じる';
    const close = (!mob && cfg.panes.length > 1 && idx > 0)
      ? (isInsp
        ? panelBtnHtml('close', closeLabel, true)
        : `<button type="button" class="cmp-x app-btn app-btn--sm app-btn--ghost app-btn--icon" data-act="close" aria-label="${closeLabel}" title="${closeLabel}">×</button>`)
      : '';
    const head = layerOn
      ? '<button type="button" class="cmp-layer-back app-btn app-btn--sm" data-act="role-back" title="本文に戻る">← 戻る</button><span class="cmp-pane-t cmp-layer-t">語の役割で読む</span>'
      : S.ot && unit === 'collected'
      ? `<span class="cmp-pane-t">記録</span>${mob ? '' : panelBtnHtml('close', '右の欄を閉じる', true)}`
      : S.ot
      ? otLaneTabsHtml(unit) + viewBtnHtml(unit, idx) + addPaneHtml(idx)
      : `${unitSel}${g.id === 'text' ? viewBtnHtml(unit, idx) : ''}${close}${addPaneHtml(idx)}`;
    /* #616：辞書の面は、語を開いているあいだ、スクロールしない帯を上に置く。#771：帯には「← 戻る」だけを出し、語の情報は下のカード1枚に任せる
       （スマホ幅の語の詳細は、見出しに本文への「← 戻る」があるので出さない） */
    const wsel = unit === 'dict' && !S.ot && !mob ? '<div class="cmp-wsel" hidden></div>' : '';
    /* #775：スマホの本文の見出し（材料）は、画面の上の1行（cmp-pill-h。#723 では画面下のピルだったが、その位置は切り替えの帯に譲った） */
    const pill = mob && !layerOn && (TEXT_UNITS.includes(unit) || (S.ot && unit !== 'collected'));
    pane.innerHTML = `<header class="cmp-pane-h${layerOn ? ' cmp-layer-h' : ''}${g.id === 'text' ? ' cmp-text-h' : g.id === 'text' ? '' : ' cmp-insp-h'}${pill ? ' cmp-pill-h' : ''}">${head}</header>${wsel}<div class="cmp-body" tabindex="-1"></div>`;
    const body = $('.cmp-body', pane);
    renderUnit(unit, body, gen);
    return pane;
  }

  /* #771：右の欄の開閉のアイコン（枠と右側の仕切り） */
  const PANEL_ICO = '<svg class="cmp-panel-ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="14" rx="1.5"/><path d="M14.5 5v14"/></svg>';
  const panelBtnHtml = (act, label, open) => `<button type="button" class="cmp-panel-b${open ? ' on' : ''} app-btn app-btn--sm app-btn--icon" data-act="${act}" aria-label="${label}" title="${label}">${PANEL_ICO}</button>`;
  /* #617：面の復活の恒常導線。本文だけの1面（インスペクタを閉じた後など）のとき、その面のヘッダー末尾に右の欄を開くアイコンを出す（#771）。
     押すと直前に閉じた配置（無ければ標準）へ戻る。PC のみ。2面そろっているときは出さない */
  function addPaneHtml(idx) {
    if (isMobile() || idx !== 0 || (S.ot ? S.otColl : cfg.panes.length !== 1)) return '';   /* 旧約の右の欄は記録だけ（#720） */
    return panelBtnHtml('add-pane', '右の欄を開く', false);
  }
  function addPane() {
    if (S.ot) { setOtColl(true); return; }
    if (cfg.panes.length !== 1) return;
    const lid = PRESETS.some((p) => p.id === S.lastMulti && p.id !== '1') ? S.lastMulti : '2h';
    setLayout(lid);
  }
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
  /* #617／#664：面を閉じた直後の知らせ。「取り消す」で面の配置・インスペクタの中身・選択（語・節）・本文の位置を閉じる前に戻す */
  function showUndoToast(prev) {
    showToast(prev.wasInsp ? '右の欄を閉じました。' : '欄を閉じました。', {
      kind: 'pane',
      undo: () => {
        if (S.ref && prev.refKey === `${S.ref.book}.${S.ref.ch}.${S.ref.from}.${S.ref.to}`) {
          if (prev.selVid == null || S.byVid.has(prev.selVid)) { S.selVid = prev.selVid; S.selVerse = prev.selVerse; S.selMade = prev.selMade; }
        }
        setConfig({ layout: prev.layout, panes: prev.panes, insp: prev.insp }, { rerender: 'all', anchors: prev.anchors });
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
  const ANCHOR_UNITS = ['read', 'text', 'mine'];
  function verseEls(body) {
    const out = [];
    body.querySelectorAll('.cmp-verse[data-v], .cmp-cols .cmp-vh[data-v], .cmp-run-v[data-v], .cmp-role section.sd-sentence[data-vs]:not([hidden])').forEach((el) => {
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
  /* #887：頁の下の余った所に、続きの節を薄く出す（1節が短いと下半分が空くため）。高さは CSS で余りの分だけ（余りが無ければ出ない）。
     本文の字だけの写しで、選択・語のタップ・読み上げの対象にしない（data-*・共通の class を持たせない） */
  const NEXT_PREVIEW = 4;
  function nextPreview(secs) {
    const box = document.createElement('div');
    box.className = 'cmp-next';
    box.setAttribute('aria-hidden', 'true');
    box.inert = true;
    for (const sec of secs) {
      const rows = [...sec.querySelectorAll(':scope > .cmp-verse-b > :is(.cmp-gk, .cmp-tr):not(.cmp-mine-memo)')];
      if (!rows.length) continue;
      const v = document.createElement('div');
      v.className = 'cmp-next-v';
      v.innerHTML = `<span class="cmp-next-n">${esc(sec.dataset.v)}</span>` + rows.map((row) => {
        const c = row.cloneNode(true);
        const tag = c.querySelector('.cmp-tr-tag');
        const name = tag ? tag.textContent.trim() : '';
        c.querySelectorAll('.cmp-tr-tag, .v-num, button').forEach((x) => x.remove());
        return `<p class="${row.matches('.cmp-gk') ? 'is-gk' : ''}">${name ? `<span class="cmp-next-t">${esc(name)}</span>` : ''}${esc(c.textContent.trim())}</p>`;
      }).join('');
      box.appendChild(v);
    }
    return box.firstChild ? box : null;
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
    verses.forEach((sec, i) => { const nx = nextPreview(verses.slice(i + 1, i + 1 + NEXT_PREVIEW)); if (nx) sec.appendChild(nx); });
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
      const unit = pane.dataset.view === 'mine' ? 'mine' : pane.dataset.unit;
      if (!ANCHOR_UNITS.includes(unit) || map[unit]) return;
      const body = $('.cmp-body', pane);
      const a = body ? captureAnchor(body) : null;
      if (a) map[unit] = a;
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
    const unit = pane.dataset.view === 'mine' ? 'mine' : pane.dataset.unit;
    if (!A.map[unit]) return;
    applyAnchor(body, A.map[unit]);
    delete A.map[unit];
  }

  /* #615：インスペクタの見出し。タブ［集めたもの｜語義｜分布］（#661。集めたものには件数）と、分布タブのときだけチップ［著者｜共起｜構文｜意味領域］。
     どちらも現在値が常に押下状態で見える */
  function inspHeadHtml(unit) {
    const tab = DIST_UNITS.includes(unit) ? 'dist' : unit;
    /* #646：モバイルは下部ナビに「集めたもの」（件数つき）があるので、「集めたもの」の面は名前だけ（語の面の見出しはスマホには無い。#899） */
    if (isMobile() && tab === 'collected') return '<span class="cmp-pane-t">記録</span>';
    const tabs = INSP_TABS.map((t) => {
      const on = t.id === tab;
      const n = t.id === 'collected' ? collInRange().length : 0;
      const badge = t.id === 'collected' ? `<span class="cmp-itab-n" aria-label="${n}件"${n ? '' : ' hidden'}>${n || ''}</span>` : '';
      return `<button type="button" role="tab" class="cmp-itab${on ? ' on' : ''}" data-itab="${t.id}" aria-selected="${on}">${esc(t.label)}${badge}</button>`;
    }).join('');
    const chips = tab === 'dist'
      ? `<div class="cmp-ichips" role="group" aria-label="用例の見方">${DIST_CHIPS.map((c) => `<button type="button" class="cmp-ichip${c.id === unit ? ' on' : ''}" data-idist="${c.id}" aria-pressed="${c.id === unit}">${esc(c.label)}</button>`).join('')}</div>`
      : '';
    return `<div class="cmp-itabs" role="tablist" aria-label="記録・語義・用例・関連箇所">${tabs}</div>${chips}`;
  }
  /* インスペクタのタブ・チップを替える。PC はインスペクタの中身（cfg.insp）だけを替え、面の並びは変えない。モバイルはその面の単位を替える */
  function setInspView(idx, { tab, dist }) {
    const cur = visibleUnits()[idx];
    const nextTab = tab || (DIST_UNITS.includes(cur) ? 'dist' : cur);
    const nextDist = dist || (DIST_UNITS.includes(cur) ? cur : cfg.insp.dist);
    if (idx !== inspIdx()) { setPaneUnit(idx, nextTab === 'dist' ? nextDist : nextTab); return; }
    if (nextTab === cfg.insp.tab && nextDist === cfg.insp.dist) return;
    setConfig({ insp: { tab: nextTab, dist: nextDist, distPicked: !!(cfg.insp.distPicked || dist) } });
    replaceInspPane();
  }
  /* インスペクタの面だけを作り直す（左の本文面はそのまま。スクロール位置も選択も保つ） */
  function replaceInspPane() {
    const i = inspIdx();
    const old = i >= 0 ? main.querySelector(`.cmp-pane[data-idx="${i}"]`) : null;
    if (!old) { renderBar(); renderLayout(); return; }
    const pane = buildPane(visibleUnits()[i], old.dataset.area, i, S.gen);
    old.replaceWith(pane);
    syncCollCount();
  }

  /* ───────── 表示単位の描画 ───────── */
  async function renderUnit(unit, body, gen) {
    body.innerHTML = '<p class="cmp-loading">読み込み中…</p>';
    /* 旧約の箇所の「自分の訳文」の面（unit＝mine、data-view="mine"）。#708：この面は表示だけで、入力（貼る・確認・管理）はポップアップの中 */
    const pane = body.closest('.cmp-pane');
    const inMine = unit === 'mine';
    if (pane) { if (inMine) pane.dataset.view = 'mine'; else delete pane.dataset.view; }
    /* #666：「○○を読む」でいま出しているもの（語の役割の横スクロールの帯など、見た目の切り替えに使う） */
    const inLayer = !!pane && pane.dataset.layer === 'role' && !inMine;   /* #682 */
    if (pane) { if (inLayer) pane.dataset.read = 'role'; else if (unit === 'read' && !inMine) pane.dataset.read = readNow(); else delete pane.dataset.read; }
    body.classList.remove('cmp-textlike', 'cmp-paged');
    body.onscroll = null;
    delete body.dataset.pg;
    body.scrollLeft = 0;
    try {
      if (inMine) renderMine(body);
      else if (unit === 'heb') renderHeb(body);
      else if (unit === 'otcmp' || unit === 'otread') {
        /* #757：七十人訳は、出すときにだけその章を取得する */
        const lxx = (unit === 'otcmp' ? otLanesNow().lxx : otReadNow() === LXX_KEY) ? await loadLxx() : null;
        if (gen !== S.gen) return;
        if (unit === 'otcmp') renderOtCmp(body, lxx); else renderOtRead(body, lxx);
      }
      else if (inLayer) await renderRole(body, gen);
      else if (unit === 'text') await renderText(body, gen);
      else if (unit === 'read') await renderRead(body, gen);
      else if (unit === 'dict') await renderDict(body, gen);
      else if (unit === 'author') await renderAuthor(body, gen);
      else if (unit === 'cooc') await renderCooc(body, gen);
      else if (unit === 'syntax') await renderSyntax(body, gen);
      else if (unit === 'domains') await renderDomains(body, gen);
      else if (unit === 'collected') await renderCollected(body, gen);
      else if (unit === 'xref') await renderXref(body, gen);
      /* #666：本文の違いは、どちらのタブでも本文の下に注釈として出す（取り込みの管理を開いている面には出さない）。
         #726：スマホ幅では本文の下に出さず、1節ずつの各節の行に付け、本文側は違いのある節に印だけを付ける（naMobile。頁に分けた後） */
      if (TEXT_UNITS.includes(unit) && !inMine && !inLayer && !isMobile() && gen === S.gen) await appendNa28(body, gen);
      /* #685：並行箇所も同じ形の注釈で、本文の違いの下に出す。旧約の箇所（自分の訳文のレーン）にも出す。
         右の面が無いところ（旧約の箇所）では、相互参照をこの面の中の節として続けて出す。
      */
      const textFace = (TEXT_UNITS.includes(unit) && !inMine && !inLayer) || (S.ot && (unit === 'mine' || unit === 'otcmp' || unit === 'otread'));
      if (textFace && gen === S.gen) {
        /* #775：スマホ幅の並行箇所・相互参照は、パネルの「関連」（renderXref）に出す */
        if (!isMobile()) {
          /* #771：新約の箇所の並行箇所は、右の欄の「関連箇所」へ移した。右の欄が無い旧約の箇所だけ、本文の下に続けて出す */
          if (S.ot) await appendParallels(body, gen);
          if (S.ot && gen === S.gen) await appendXrefSection(body, gen);
        }
      }
    } catch (e) {
      if (gen === S.gen) body.innerHTML = failHtml('この画面を表示できませんでした。');
      console.error(e);
    }
    /* #723：スマホの比較は1画面1節のページ送り（本文・注釈を足し終えてから頁に分ける） */
    if (gen === S.gen && isMobile() && !inLayer && !inMine && (unit === 'text' || unit === 'otcmp') && !body.querySelector(':scope > .cmp-empty')) pageify(body, unit);
    /* #726：本文の違い（スマホ幅）。1節ずつ＝その節の頁に「本文の違い」、本文＝違いのある節の番号の横に小さい印 */
    if (gen === S.gen && isMobile() && TEXT_UNITS.includes(unit) && !inMine && !inLayer && !S.ot) await naMobile(body, unit, gen);
    /* #890：前後の範囲（スマホ幅の土台の本文だけ。パネルの中・ページ送り・語の役割のレイヤーには置かない） */
    if (gen === S.gen && isMobile() && !inLayer && pane && pane.dataset.idx === '0' && !body.classList.contains('cmp-paged')) appendRangeNav(body);
    if (gen === S.gen) {
      applyHighlights();
      if (unit === 'otcmp') hebDetailSync(body);   /* #701：語の詳細は、並行箇所などを足し終えた本文の末尾に置く（下に残る帯） */
      if (S.lxxSel && (unit === 'otcmp' || unit === 'otread')) lxxDetail(body);   /* #758：七十人訳の語の詳細も同じ */
      if (unit === 'dict' && S.revealVid) revealSelected(body);   /* #616：語を押して語タブに切り替えたとき */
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
     列並び（textLayout＝columns）は、材料がギリシャ語と訳だけのとき（PC）だけ。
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
    const mats = expandSlots(om.length ? om : [MAT_GREEK]);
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
    const tag = (t) => (multi ? `<span class="cmp-tr-tag" title="${esc(t)}">${esc(t)}</span>` : '');
    /* #771：取り込んだ訳を並べていても、本文の面には取り込みのボタンを置かない（入口は「記録」のタブの1つ） */
    body.classList.add('cmp-textlike');
    const columns = !isMobile() && cfg.textLayout === 'columns' && multi && columnsAllowed(mats);
    if (columns) {
      const heads = mats.map((k) => (k === MAT_GREEK ? READ_NAMES.greek : TR_BY_CODE[k.slice(3)].short));
      const n = heads.length;
      let h = `<div class="cmp-cols" style="grid-template-columns: 2.5em repeat(${n}, minmax(0, 1fr));"><div class="cmp-col-h"></div>${heads.map((x) => `<div class="cmp-col-h">${esc(x)}</div>`).join('')}`;
      for (const v of S.verses) {
        h += `<button type="button" class="cmp-vh cmp-cell" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button>`;
        for (const k of mats) {
          if (k === MAT_GREEK) h += `<div class="cmp-cell cmp-gk" data-v="${v}">${greekHtml(v)}</div>`;
          else { const c = k.slice(3); h += `<div class="cmp-cell cmp-tr" data-v="${v}" data-code="${c}">${trCell(trAt[c], v)}</div>`; }
        }
      }
      body.innerHTML = h + '</div>';
      return;
    }
    let h = '';
    for (const v of S.verses) {
      h += `<section class="cmp-verse" data-v="${v}"><button type="button" class="cmp-vh" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button><div class="cmp-verse-b">`;
      for (const k of mats) {
        if (k === MAT_GREEK) h += `<div class="cmp-gk" data-v="${v}">${tag('SBLGNT')}${greekHtml(v)}</div>`;
        else if (k === MAT_WO) h += `<div class="cmp-wo-row" data-v="${v}">${tag('語順')}${woHtml(v)}</div>`;
        else if (k === MAT_DA) h += `<div class="cmp-da-row" data-v="${v}">${tag('文の構造')}${sd ? '<div class="cmp-da"></div>' : '<span class="cmp-missing">（この章の構文データがありません）</span>'}</div>`;
        else if (isTrMat(k)) { const c = k.slice(3); h += `<div class="cmp-tr" data-v="${v}" data-code="${c}">${tag(TR_BY_CODE[c].short)}${trCell(trAt[c], v)}</div>`; }
        else if (isSlot(k)) h += `<div class="cmp-tr cmp-slot" data-v="${v}" data-code="SLOT" data-slot="${k.slice(5)}">${tag(SLOT_NAMES[k])}<span class="cmp-missing">${esc(SLOT_EMPTY)}</span></div>`;
        else { const l = k.slice(5); h += `<div class="cmp-tr cmp-mine-t" data-v="${v}" data-code="MINE" data-label="${esc(l)}">${tag(l)}${mineCellHtml(ents[l], v)}</div>`; }
      }
      if (mineLabs.length) h += mineMemoRows(v);
      h += '</div></section>';
    }
    body.innerHTML = h;
    if (!sd) return;
    /* 文の構造：リーダーの renderDAReadingView にその節のトークンだけを渡す（節をまたぐ文は、その節の部分だけが出る） */
    if (mats.includes(MAT_DA)) body.querySelectorAll('.cmp-da-row[data-v] .cmp-da').forEach((box) => renderDAReadingView(box, sd, versesTokens(Number(box.parentElement.dataset.v))));
  }

  /* #666：「○○を読む」。選んだ1つを、箇所の範囲まるごと通して出す（節ごとに区切って並べない）。節番号は文の中に小さく置き、押すとその節を選ぶ。
       ギリシャ語：リーダーのギリシャ語本文と同じ語の要素（.wlv-chip.gk-word と data-token-id。語を押すと語義が出る）を1つの段落に流す。
       語順：語順チップを1つの流れに並べる。文の構造・語の役割：リーダーの部品をそのまま（もともと範囲を通して描く）。
       各訳・取り込んだ訳：訳文を1つの段落に流す（#876：口語訳と WEB は、対応付けのある区間を押すと、その原語の語を押したのと同じ。取り込んだ訳の節の本文は旧「自分の訳文」の節セル mineCellHtml をそのまま使う） */
  async function renderRead(body, gen) {
    const k = readNow();
    if (k === READ_DA) { await renderDA(body, gen); return; }
    body.classList.add('cmp-textlike');
    const vh = (v) => `<button type="button" class="cmp-vh cmp-vh-in" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button>`;
    let h = '';
    if (k === MAT_GREEK) {
      h = '<p class="cmp-run cmp-run-gk gk-text">' + S.verses.map((v) => {
        const words = versesTokens(v);
        const { rep } = verseRep(v);
        const inner = words.length ? rep.chips.map((c, i) => {
          const tid = isFinite(Number(c.tokenId)) ? String(Number(c.tokenId)) : '';
          return `<span class="wlv-chip gk-word" data-token-id="${tid}">${esc(c.greek)}</span>${esc((words[i] && words[i].after) || '')}`;
        }).join(' ') : '<span class="cmp-missing">（この節の原語データはありません）</span>';
        return `<span class="cmp-run-v" data-v="${v}">${vh(v)}${inner}</span>`;
      }).join(' ') + '</p>';
    } else if (k === MAT_WO) {
      h = '<div class="cmp-run cmp-run-wo wlv-flow-stream">' + S.verses.map((v) => {
        const { words, rep } = verseRep(v);
        const inner = words.length ? WordOrderRenderer._wlvChipsHTML(rep.chips, { stopPropagation: false }) : '<span class="cmp-missing">（この節の原語データはありません）</span>';
        return `<span class="cmp-run-v" data-v="${v}">${vh(v)}</span>${inner}`;
      }).join('') + '</div>';
    } else if (isTrMat(k)) {
      const [d, al] = await Promise.all([getJson(trUrl(k.slice(3), S.ref.book, S.ref.ch)), alignOf(k.slice(3))]);
      if (gen !== S.gen) return;
      const miss = d == null && isOffline() ? '（オフラインのため、この訳は表示できません。接続してから開いてください）' : '（この訳にこの節はありません）';
      h = '<p class="cmp-run cmp-run-tr">' + S.verses.map((v) => {
        const t = d && d.verses ? d.verses[String(v)] : null;
        return `<span class="cmp-run-v" data-v="${v}">${vh(v)}${t == null ? `<span class="cmp-missing">${miss}</span>` : trTextHtml(al, v, String(t))}</span>`;
      }).join(' ') + '</p>';
    } else if (isMineMat(k)) {
      const l = k.slice(5);
      const e = mineEntry(mineChapter(), l);
      h = '<p class="cmp-run cmp-run-tr cmp-mine-t">' + S.verses.map((v) => `<span class="cmp-run-v" data-v="${v}">${vh(v)}${mineCellHtml(e, v)}</span>`).join(' ') + '</p>';
    }
    if (gen !== S.gen) return;
    body.innerHTML = h;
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
  /* 辞書（NTSJA）：選択節（未選択なら範囲の先頭節）のトークンを本文順にカード化 */
  async function renderDict(body, gen) {
    const tools = isMobile() ? '<section class="cmp-dt" aria-label="語を探す"></section>' : '';   /* #903：語を探す欄・組み立て・保存した探し方（compare-lookup.js の toolsHtml） */
    const mountTools = () => { if (tools) LKUI.mount($('.cmp-dt', body)); };
    if (S.ot) {   /* 旧約（スマホ幅だけ）：語の塊・語からの用例は無い */
      await null;   /* 読むものが無く、待たないと画面に付く前に上部を描くことになる */
      if (gen !== S.gen) return;
      body.innerHTML = tools; mountTools();
      return;
    }
    const v = faceVerse();
    const toks = versesTokens(v);
    const [senseMap, alias, proper] = await Promise.all([dictData.senseMap(), dictData.alias(), dictData.proper()]);
    await ensureLemmas(CD.lemmaStrongsFor(toks, senseMap, alias));
    if (gen !== S.gen) return;
    if (v !== faceVerse()) return renderDict(body, gen);   /* 読み込み中に節が替わった */
    S.dictVerse = v;
    const cards = dictCards(toks, senseMap, alias, proper);
    /* #776：スマホ幅では、本文で押した語は「語義のある語」に絞っていても必ず出す */
    const shown = cfg.dictFilter === 'assigned' ? cards.filter((c) => c.kind === 'sense' || (isMobile() && c.vid === S.selVid)) : cards;
    _dictCards.clear();
    for (const c of cards) _dictCards.set(c.vid, c);
    /* #771：数は切り替えのボタンに1か所だけ出す（すべての語／語義のある語）。用例の面には語数を出さない（基準の違う数を並べない） */
    const df = (id, label, k) => `<button type="button" data-df="${id}" class="${cfg.dictFilter === id ? 'on' : ''}" aria-pressed="${cfg.dictFilter === id}">${label} ${k}</button>`;
    let h = `${tools}<div class="cmp-dict-h"><span class="cmp-dict-ref">${v}節</span><span class="cmp-dict-f" role="group" aria-label="出す語">${df('all', 'すべての語', cards.length)}${df('assigned', '語義のある語', cards.filter((c) => c.kind === 'sense').length)}</span></div><ol class="cmp-cards${isMobile() ? ' cmp-inter' : ''}">`;
    for (const c of shown) h += cardHtml(c);
    h += '</ol>';
    if (!shown.length) h += NO_SENSE;
    body.innerHTML = h;
    mountTools();
    const list = $('.cmp-inter', body);
    if (list && interRO) interRO.observe(list);
  }
  /* #907：スマホ幅の語の流れで、開いた語の中身を「その語の行」の下に置く。同じ行の後ろの語は行に残し、
     次の行からの語だけを中身の下へ回す。行の切れ目は折り返しで決まるので、開くたび・幅が変わるたびに測り直す */
  function arrangeInter(list) {
    const cards = [...list.children];
    cards.forEach((c) => c.classList.remove('is-after'));
    const i = cards.findIndex((c) => c.classList.contains('is-open'));
    if (i < 0) return;
    /* 開いた語は display:contents なので、位置は塊のボタンで測る */
    const top = $('.cmp-card-h', cards[i]).getBoundingClientRect().top;
    const from = cards.findIndex((c, j) => j > i && c.getBoundingClientRect().top > top + 2);
    if (from > 0) cards.slice(from).forEach((c) => c.classList.add('is-after'));
  }
  const interRO = typeof ResizeObserver === 'function' ? new ResizeObserver((es) => es.forEach((e) => { if (e.target.isConnected) arrangeInter(e.target); else interRO.unobserve(e.target); })) : null;
  if (document.fonts) document.fonts.addEventListener('loadingdone', () => document.querySelectorAll('.cmp-inter').forEach(arrangeInter));
  /* 著者プロファイル（#548）：選択節（未選択なら範囲の先頭節）の語のうち、語義の割り当て済みの語だけをカード化し、
     その語義の著者別の用例数（sense-by-author.json）を横棒と件数で出す。解釈・評価の文章は書かない（数と分布だけ）。
     割り当ての取得は辞書の面と同じ経路（sense-map＋strong-alias＋lemmas → CompareData.buildCards の kind='sense'）。 */
  /* #663：利用者向けの数は小数を出さない（表示だけ。データ・計算は変えない）。0 より大きく 1 未満（0.5 など、割り当てを分けた用例の取り分）は
     四捨五入で 0 や 1 に変わってしまうので「1未満」と書く */
  const numJa = (x) => { const v = Number(x); if (!isFinite(v)) return '0'; if (v > 0 && v < 1) return '1未満'; return Math.round(v).toLocaleString('ja-JP'); };
  /* #663：分布の語の並び。選んだ語（S.selVid）があれば、その語のグラフを先頭に固定して見える位置に置き、節内のほかの語は
     その下の折りたたみ（開閉は利用者の操作だけ）に回す。選んだ語が無い（または割り当てが無い）ときは、本文順のまま全部を出す。
     items＝[{ vid, html }] */
  function pinnedListHtml(items) {
    const pin = S.selVid ? items.filter((i) => i.vid === S.selVid) : [];
    if (!pin.length || pin.length === items.length) return `<ol class="cmp-acards">${items.map((i) => i.html).join('')}</ol>`;
    const rest = items.filter((i) => i.vid !== S.selVid);
    return `<ol class="cmp-acards cmp-pinned">${pin.map((i) => i.html).join('')}</ol>`
      + `<details class="cmp-rest"><summary>この節のほかの語</summary><ol class="cmp-acards">${rest.map((i) => i.html).join('')}</ol></details>`;
  }
  /* #771：用例の各面の見出しは1行だけ（見出し語＋要る所だけ語義の名前＋数）。語形・Strong 番号・語義番号は「語義」のカードにだけ出す */
  function useHeadHtml(c, { sense = false, all = '' } = {}) {
    return `<button type="button" class="cmp-acard-h"><span class="cmp-gk-l cmp-acard-lem">${esc(c.lemma)}</span>`
      + (sense ? `${c.sense.candidate ? `<span class="cmp-badge is-cand" title="${esc(CD.SENSE_CANDIDATES_NOTE)}">候補</span>` : ''}<b class="cmp-sense-l">${esc(c.sense.label)}</b>` : '')
      + (all ? `<span class="cmp-acard-all">${all}</span>` : '') + '</button>';
  }
  async function renderAuthor(body, gen) {
    const v = faceVerse();
    const toks = versesTokens(v);
    const [senseMap, alias, data] = await Promise.all([dictData.senseMap(), dictData.alias(), dictData.byAuthor()]);
    await ensureLemmas(CD.lemmaStrongsFor(toks, senseMap, alias));
    if (gen !== S.gen) return;
    if (v !== faceVerse()) return renderAuthor(body, gen);   /* 読み込み中に節が替わった */
    body.dataset.v = String(v);
    body.dataset.sel = S.selVid || '';
    if (!data) { body.innerHTML = failHtml('この画面を表示できませんでした。'); return; }
    const author = CD.authorOfBook(data, S.ref.book);
    if (!author) { body.innerHTML = '<p class="cmp-empty">この書の著者は著者別データにありません。</p>'; return; }
    const cards = CD.expandCandidates(CD.buildCards(toks, { senseMap, alias, lemmaOf: (s) => _lemmaDone.get(s) || null })
      .filter((c) => c.kind === 'sense'))
      .map((c) => Object.assign(c, { dist: CD.senseByAuthor(data, c.sense.strong, c.sense.id) }))
      .filter((c) => c.dist);
    const n = numJa;
    const h = `<div class="cmp-dict-h cmp-author-h"><span class="cmp-dict-ref">${v}節</span><span class="cmp-dict-n cmp-legend"><b>太字</b>＝この書の著者（${esc(author.label)}）</span></div>`;
    if (!cards.length) { body.innerHTML = h + NO_SENSE; return; }
    const items = [];
    for (const c of cards) {
      const max = Math.max(1, ...c.dist.map((d) => d.count));
      const all = c.dist.reduce((x, d) => x + d.count, 0);
      items.push({ vid: c.vid, html: `<li class="cmp-acard app-card app-card--sm app-card--mark" data-vid="${esc(c.vid)}">${useHeadHtml(c, { sense: true, all: `この語義の用例 ${n(all)}` })}`
        + `<ol class="cmp-adist" aria-label="この語義の著者別の用例数">${c.dist.map((d) => `<li class="cmp-adist-r${d.id === author.id ? ' is-cur' : ''}" data-author="${esc(d.id)}"><span class="cmp-adist-l">${esc(d.label)}</span><span class="cmp-adist-bar"><span style="width:${(d.count / max * 100).toFixed(1)}%"></span></span><span class="cmp-adist-n">${n(d.count)}</span></li>`).join('')}</ol></li>` });
    }
    body.innerHTML = h + pinnedListHtml(items);
  }
  /* 語別の共起分布（#549）：選択節（未選択なら範囲の先頭節）の語義の割り当て済みの語ごとに1行。
     同じ文（編集句読点 . · ; で区切った近似）に一緒に出る内容語（名詞・動詞・形容詞）の上位8件を横棒＋件数で出す。
     数は cooccurrence.json をそのまま出すだけ（並び替えの指標・解釈・評価の文は足さない）。
     相手のラベルは igsd/index.json の語義ラベル（表示言語に追随）を全部並べる（どれか1つの語義に決めない）。 */
  const COOC_TOP = 8;
  const COOC_CLASSES = new Set(['noun', 'verb', 'adj']);
  let _indexMap = null;
  async function renderCooc(body, gen) {
    const v = faceVerse();
    const toks = versesTokens(v);
    const [senseMap, alias, data, index] = await Promise.all([dictData.senseMap(), dictData.alias(), dictData.cooc(), dictData.index()]);
    await ensureLemmas(CD.lemmaStrongsFor(toks, senseMap, alias));
    if (gen !== S.gen) return;
    if (v !== faceVerse()) return renderCooc(body, gen);   /* 読み込み中に節が替わった */
    body.dataset.v = String(v);
    body.dataset.sel = S.selVid || '';
    if (!data) { body.innerHTML = failHtml('この画面を表示できませんでした。'); return; }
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
    const h = `<div class="cmp-dict-h cmp-cooc-h"><span class="cmp-dict-ref">${v}節</span><span class="cmp-dict-n">同じ文に出る語・多い順に${COOC_TOP}語まで</span></div>`;
    if (!cards.length) { body.innerHTML = h + NO_SENSE; return; }
    const items = [];
    for (const c of cards) {
      const head = useHeadHtml(c, { all: c.cooc ? `この語の用例 ${n(c.cooc.total)}` : '' });
      let b;
      if (!c.content) b = '<p class="cmp-cooc-none">名詞・動詞・形容詞だけを数えています。</p>';
      else if (!c.cooc || !c.cooc.pairs.length) b = '<p class="cmp-cooc-none">同じ文に3回以上一緒に出る語はありません。</p>';
      else {
        const max = Math.max(1, ...c.cooc.pairs.map((p) => p.count));
        b = `<ol class="cmp-adist cmp-cdist" aria-label="同じ文に一緒に出る語と文の数">${c.cooc.pairs.map((p) => {
          const lab = p.labels.join('／');
          return `<li class="cmp-adist-r" data-strong="${esc(p.strong)}"><span class="cmp-adist-l cmp-cdist-l"${lab ? ` title="${esc(lab)}"` : ''}><span class="cmp-gk-l">${esc(p.lemma)}</span>${lab ? `<span class="cmp-cdist-s">${esc(lab)}</span>` : ''}</span><span class="cmp-adist-bar"><span style="width:${(p.count / max * 100).toFixed(1)}%"></span></span><span class="cmp-adist-n">${n(p.count)}</span></li>`;
        }).join('')}</ol>`;
      }
      items.push({ vid: c.vid, html: `<li class="cmp-acard cmp-ccard app-card app-card--sm app-card--mark" data-vid="${esc(c.vid)}" data-strong="${esc(c.strong)}">${head}${b}</li>` });
    }
    body.innerHTML = h + pinnedListHtml(items);
  }
  /* 構文パターンの分布（#551）：選択節（未選択なら範囲の先頭節）の語義の割り当て済みの語ごとに1枚。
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
  async function renderSyntax(body, gen) {
    const v = faceVerse();
    const toks = versesTokens(v);
    const [senseMap, alias, data] = await Promise.all([dictData.senseMap(), dictData.alias(), dictData.syntax()]);
    await ensureLemmas(CD.lemmaStrongsFor(toks, senseMap, alias));
    if (gen !== S.gen) return;
    if (v !== faceVerse()) return renderSyntax(body, gen);   /* 読み込み中に節が替わった */
    body.dataset.v = String(v);
    body.dataset.sel = S.selVid || '';
    if (!data) { body.innerHTML = failHtml('この画面を表示できませんでした。'); return; }
    const lang = (window.I18N && window.I18N.lang) || 'ja';
    const cards = CD.buildCards(toks, { senseMap, alias, lemmaOf: (s) => _lemmaDone.get(s) || null })
      .filter((c) => c.kind === 'sense')
      .map((c) => Object.assign(c, { tok: S.byVid.get(c.vid) || null, syn: CD.syntaxFor(data, c.strong) }));
    const n = numJa;
    const h = `<div class="cmp-dict-h cmp-syn-h"><span class="cmp-dict-ref">${v}節</span></div>`;
    if (!cards.length) { body.innerHTML = h + NO_SENSE; return; }
    /* 横棒の行。rows＝[{ label, count, key? }]、d＝割合の母数（0 なら割合を出さない） */
    const distHtml = (rows, d, { cand = false, gk = false, aria = '' } = {}) => {
      if (!rows.length) return '';
      const max = Math.max(1, ...rows.map((r) => r.count));
      return `<ol class="cmp-adist cmp-sdist${cand ? ' is-cand' : ''}"${aria ? ` aria-label="${esc(aria)}"` : ''}>${rows.map((r) => `<li class="cmp-adist-r"${r.key ? ` data-key="${esc(r.key)}"` : ''}><span class="cmp-adist-l cmp-sdist-l"${gk ? ' lang="el"' : ''} title="${esc(r.label)}">${esc(r.label)}</span><span class="cmp-adist-bar"><span style="width:${(r.count / max * 100).toFixed(1)}%"></span></span><span class="cmp-adist-n">${n(r.count)}${d ? `<span class="cmp-sdist-p">（${CD.pct(r.count, d)}）</span>` : ''}</span></li>`).join('')}</ol>`;
    };
    const sec = (title, note, inner, cls) => inner ? `<div class="cmp-syn-sec${cls ? ' ' + cls : ''}"><div class="cmp-syn-t">${esc(title)}${note ? `<span class="cmp-syn-tn">${esc(note)}</span>` : ''}</div>${inner}</div>` : '';
    const sumOf = (o) => Object.values(o || {}).reduce((a, x) => a + Number(x), 0);
    const items = [];
    for (const c of cards) {
      const syn = c.syn;
      const cls = c.tok ? c.tok.class : '';
      const head = useHeadHtml(c, { all: syn ? `この語の用例 ${n(syn.total)}` : '' });
      let fixed = '';
      if (!syn) fixed = '<p class="cmp-cooc-none">この語の集計はありません。</p>';
      else if (cls === 'verb') {
        if (syn.comp) {
          const rows = syn.comp.top.map(([sig, k]) => ({ key: sig, label: CD.synSigLabelJa(sig), count: Number(k) }));
          fixed += sec('補語パターン', `主語を除く項の形・項の順（上位${rows.length}）／数えた用例 ${n(syn.comp.n)}`,
            distHtml(rows, syn.comp.n, { gk: true, aria: '補語パターンと件数' })
            + `<p class="cmp-syn-subj" data-subj="${syn.comp.subj}" data-n="${syn.comp.n}">主語が明示された用例 ${n(syn.comp.subj)}／${n(syn.comp.n)}（${CD.pct(syn.comp.subj, syn.comp.n)}）</p>`, 'cmp-syn-comp');
        }
        /* 文に出る前置詞句（#551 追記）：補語パターンとは別のブロック。その語の補語とは限らないので注記を必ず添える */
        if (syn.ppSentN) {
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
          fixed += sec('前置詞支配', `前置詞＋格（上位${rows.length}）／名詞・形容詞の用例 ${n(syn.prep.n)}`,
            rows.length ? distHtml(rows, syn.prep.n, { gk: true, aria: '前置詞と格ごとの件数' }) : '<p class="cmp-cooc-none">前置詞に支配される用例はありません。</p>', 'cmp-syn-prep');
        }
      } else {
        fixed += '<p class="cmp-cooc-none">補語・形態・格の集計は動詞・名詞・形容詞だけを数えています。</p>';
      }
      if (syn && syn.role) {
        const rows = CD.synDist(syn.role.d, CD.SYN_ROLE_JA);
        fixed += sec('役割', `役割の分かる用例 ${n(syn.role.n)}／${n(syn.total)}（${CD.pct(syn.role.n, syn.total)}）`, distHtml(rows, syn.role.n, { aria: '役割の件数' }), 'cmp-syn-role');
      }
      let cand = '';
      if (syn) {
        const rows = syn.cand ? syn.cand.top.map(([id, k]) => ({ key: id, label: CD.synCandLabel(data, id, lang), count: Number(k) })) : [];
        cand = `<section class="cmp-syn-cand" aria-label="構文候補"><div class="cmp-syn-ch">構文候補<span class="cmp-syn-tag">候補</span><span class="cmp-syn-tn">判定した用例 ${n(syn.total)}</span></div><p class="cmp-syn-note">${esc(SYN_CAND_NOTE)}</p>`
          + (rows.length ? distHtml(rows, 0, { cand: true, aria: '構文候補と候補件数' }) : '<p class="cmp-cooc-none">2件以上の候補はありません。</p>') + '</section>';
      }
      items.push({ vid: c.vid, html: `<li class="cmp-acard cmp-scard app-card app-card--sm app-card--mark" data-vid="${esc(c.vid)}" data-strong="${esc(c.strong)}">${head}<div class="cmp-syn-fixed">${fixed}</div>${cand}</li>` });
    }
    body.innerHTML = h + pinnedListHtml(items);
  }
  /* 意味領域の分布（#557）：選択節（未選択なら範囲の先頭節）の語義の割り当て済みの語ごとに1枚。
     主表示＝その語義の領域パス（上位領域 › 小領域の日本語訳）＋Louw-Nida 番号（参照用・小さく）。
     「同じ領域の語義」＝同じ領域コードの他の語義（見出し語＋語義番号＋NTSJA の日本語ラベル、Strong 番号・語義番号の順、上位30件＋総件数）。
     同じ語の他の語義（領域の割り当てがあるもの）は語義番号＋領域の日本語訳で小さく。領域が無い語義は「意味領域の割り当てなし」の1行だけ。
     レーンの末尾に出典・ライセンスを常に出す（本人決定。文言を落とさない）。どの語義かを選び直したり、領域から意味を推したりしない。 */
  const DOM_SAME_MAX = 30;
  const DOM_CREDIT = '意味の分類は UBS Dictionary of the Greek New Testament（© United Bible Societies）に基づきます。この分類データは CC BY-SA 4.0 で提供します。NTSDB の語義への対応付けは本サイトによるものです。';
  const domCreditHtml = () => `<p class="cmp-dom-credit">${esc(DOM_CREDIT)} <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.ja" target="_blank" rel="noopener license">CC BY-SA 4.0</a></p>`;
  async function renderDomains(body, gen) {
    const v = faceVerse();
    const toks = versesTokens(v);
    const [senseMap, alias, data, index] = await Promise.all([dictData.senseMap(), dictData.alias(), dictData.domains(), dictData.index()]);
    await ensureLemmas(CD.lemmaStrongsFor(toks, senseMap, alias));
    if (gen !== S.gen) return;
    if (v !== faceVerse()) return renderDomains(body, gen);   /* 読み込み中に節が替わった */
    body.dataset.v = String(v);
    body.dataset.sel = S.selVid || '';
    if (!data) { body.innerHTML = failHtml('この画面を表示できませんでした。'); return; }
    if (!_indexMap && index) _indexMap = CD.indexByStrong(index);
    const cards = CD.expandCandidates(CD.buildCards(toks, { senseMap, alias, lemmaOf: (s) => _lemmaDone.get(s) || null })
      .filter((c) => c.kind === 'sense'))
      .map((c) => { const sid = `${c.sense.strong}:${c.sense.id}`; return Object.assign(c, { sid, dom: CD.domainFor(data, sid) }); });
    const n = numJa;
    const h = `<div class="cmp-dict-h cmp-dom-h"><span class="cmp-dict-ref">${v}節</span></div>`;
    if (!cards.length) { body.innerHTML = h + NO_SENSE + domCreditHtml(); return; }
    const items = [];
    for (const c of cards) {
      const head = useHeadHtml(c, { sense: true });
      let b;
      if (!c.dom) b = '<p class="cmp-dom-none">この語義の分類はありません。</p>';
      else {
        const d = c.dom;
        b = `<div class="cmp-dom-path" data-code="${esc(d.code)}"><span class="cmp-dom-top">${esc(d.top.ja)}</span>${d.sub ? `<span class="cmp-dom-sep" aria-hidden="true">›</span><span class="cmp-dom-sub">${esc(d.sub.ja)}</span>` : ''}</div>`;
        const same = CD.sameDomainSenses(data, c.sid, DOM_SAME_MAX);
        const shown = same.ids.length < same.total ? `・上位${same.ids.length}件` : '';
        b += `<div class="cmp-syn-sec cmp-dom-same"><div class="cmp-syn-t">同じ分類の語義<span class="cmp-syn-tn" data-total="${same.total}">全${n(same.total)}件${shown}</span></div>`;
        if (same.ids.length) {
          b += `<ol class="cmp-dom-list">${same.ids.map((id) => {
            const e = CD.senseEntryOf(_indexMap, id);
            return `<li data-sid="${esc(id)}"><span class="cmp-gk-l" lang="el">${esc(e.lemma)}</span><span class="cmp-dom-num">語義 ${esc(e.num)}</span><span class="cmp-dom-lab">${esc(e.label)}</span></li>`;
          }).join('')}</ol>`;
        } else b += '<p class="cmp-cooc-none">同じ分類の語義はほかにありません。</p>';
        b += '</div>';
      }
      const others = CD.otherSensesOfWord(data, c.sid).filter((o) => o.dom);
      if (others.length) {
        b += `<div class="cmp-dom-others"><span class="cmp-dom-ot">この語の他の語義</span>${others.map((o) => `<span class="cmp-dom-o" data-sid="${esc(o.id)}">語義 ${esc(o.num)}：${esc(o.dom.sub ? o.dom.sub.ja : o.dom.top.ja)}</span>`).join('')}</div>`;
      }
      items.push({ vid: c.vid, html: `<li class="cmp-acard cmp-dcard app-card app-card--sm app-card--mark" data-vid="${esc(c.vid)}" data-sid="${esc(c.sid)}">${head}${b}</li>` });
    }
    body.innerHTML = h + pinnedListHtml(items) + domCreditHtml();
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
      savePlace(S.ref && key === mineChKey() ? placePathNow() : `/prep/${b.toLowerCase()}/${c}`, key, false);
    }
    /* #603：この章に新しく現れた訳名は本文の材料にも加える（今開いている章のときだけ） */
    if (S.ref && key === mineChKey()) mineMatsAdd([...ch.set, ...entries.map((e) => e.label)].filter((l, i, a) => !before.has(l) && a.indexOf(l) === i));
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
  /* #689：「自分の訳としてコピーに入れる」の印。訳名ごと（章をまたいで同じ訳名に効く）に、この端末の localStorage にだけ置く。
     形：["訳名", …]。最初は印なし（印の無い訳名は記録のコピーに入らない）。自分の訳か他の訳かを本文や訳名から推し量らない（本人の印だけで決める） */
  const OWN_KEY = 'compare_own_labels_v1';
  function ownLabels() {
    try { const d = JSON.parse(localStorage.getItem(OWN_KEY) || '[]'); return new Set(Array.isArray(d) ? d.filter((x) => typeof x === 'string' && x) : []); } catch (_) { return new Set(); }
  }
  function ownSet(label, on) {
    const s = ownLabels();
    if (on) s.add(label); else s.delete(label);
    try { localStorage.setItem(OWN_KEY, JSON.stringify([...s])); return true; } catch (_) { return false; }
  }
  /* #689：コピーに渡す分（印のある訳名の、いま開いている範囲の節だけ）。並びは比較セットの順、続いてセット外の訳 */
  function mineOwnForCopy() {
    if (!S.ref || S.ot) return [];
    const own = ownLabels();
    if (!own.size) return [];
    const ch = mineChapter();
    const labels = [...ch.set, ...ch.entries.map((e) => e.label)].filter((l, i, a) => own.has(l) && a.indexOf(l) === i);
    const out = [];
    for (const l of labels) {
      const e = mineEntry(ch, l);
      if (!e) continue;
      const verses = [];
      for (const v of S.verses) {
        const t = e.verses[String(v)];
        if (typeof t !== 'string' || t === '') continue;
        const end = e.spans && e.spans[String(v)];
        verses.push(end ? { v, end: Number(end), text: t } : { v, text: t });
      }
      if (verses.length) out.push({ label: l, verses });
    }
    return out;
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
  function mineView(ch) {
    const known = mineKnownLabels(ch);
    const sel = mineViewSel && mineViewSel.key === mineChKey() ? mineViewSel.view : null;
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
  const MINE_NOTE = '貼った本文はこの端末のブラウザにだけ保存され、どこにも送信されません。訳名ごとに分けて保存します。ブラウザのデータを消すと、貼った本文も消えます。';
  /* 「拡張から受け取る」（#565）：拡張機能が「ある」と合図したときだけ出す */
  const mineExtBtn = () => `<button type="button" data-mine="ext" class="cmp-mine-extb app-btn app-btn--sm"${extReady ? '' : ' hidden'} title="同じ端末の拡張機能に保存してある、この章の訳とメモを受け取ります">拡張から受け取る</button>`;
  /* 受け取った観察メモ（#565 仕様5）：その節のブロックの中、訳の行の下に出す（文章は受け取ったまま。手を加えない） */
  const MEMO_MODE_JA = { gloss: '対応表示', greek: 'ギリシャ語のみ' };
  function mineMemoRows(v) {
    return mineMemosNow().filter((m) => m.v === v).map((m) => {
      const ctx = [MEMO_MODE_JA[m.mode] || m.mode, m.pair && m.pair !== '-' ? m.pair : ''].filter(Boolean).join('・');
      return `<div class="cmp-tr cmp-mine-memo" data-v="${v}" data-code="MEMO"${ctx ? ` title="拡張機能のメモ（${esc(ctx)}）"` : ''}><span class="cmp-tr-tag">メモ${m.mode === 'greek' ? '（ギリシャ語のみ）' : ''}</span>${esc(m.text)}</div>`;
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
    const ownBox = (label) => `<label class="cmp-mine-own" title="${esc(`「${label}」を記録のコピーに入れる`)}"><input type="checkbox" class="cmp-mine-ownck" data-label="${esc(label)}"${own.has(label) ? ' checked' : ''} aria-label="${esc(`「${label}」を記録のコピーに入れる`)}">記録のコピーに入れる</label>`;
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
    if (ch.set.length || outside.length) h += '<p class="cmp-mine-note cmp-mine-ownnote">印を付けた訳名だけが、記録のコピー（書式つき・Markdown）に入ります。印はこの端末だけに保存します。</p>';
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
    const view = mineView(ch);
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
          + `<div class="cmp-tr cmp-mine-t" data-v="${v}" data-code="MINE" data-label="${esc(view)}">${mineCellHtml(e, v)}</div>${mineMemoRows(v)}</div></section>`;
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
      labels.forEach((l, i) => { h += `<div class="cmp-tr cmp-mine-t" data-v="${v}" data-code="MINE" data-label="${esc(l)}"><span class="cmp-tr-tag">${esc(l)}</span>${cell(i, v)}</div>`; });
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
      return { out, text: out ? '範囲外（保存しない）' : mineRangeText(v.from, over ? R.limit : v.to) + (sg.gap ? `（前の${sg.gap}節は空ける）` : '') };
    };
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
          + (open ? fixHtml(i, vt.text) : textHtml(i)) + '</li>';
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
    if (!here) mineMatsAdd([label]);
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
  const MP = { el: null, body: null, open: false, fromMats: false, label: null, back: null, backKey: null, inert: [], ask: null, fitT: 0 };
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
    mineReview = null;
    mineGoto = null;
    MP.label = null;
    MP.body.innerHTML = '';
    MP.el.hidden = true;
    MP.inert.forEach((x) => { x.inert = false; x.classList.remove('cmp-mpop-under'); });
    MP.inert = [];
    MP.el.classList.remove('is-kb');
    document.documentElement.classList.remove('cmp-mpop-on');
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
  /* 本文の違い（#545。#666 で面の単位から、本文の下の注釈へ）：範囲内の違いを、データにある読みと本人の一言だけで出す。
     印なし（no_effect）は違いの提示のみ（評価ラベルを付けない）。違いのある節だけを節番号つきで出し、折りたためる（既定は開く。
     この画面を開いている間は、閉じた・開いたを覚えておく）。違いが無い範囲では1行で示す。データが読めないときは何も出さない（静寂） */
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
  /* #726：スマホ幅の本文の違い。置き場所を移すだけで、出す中身（読み・本人の一言・違いの種類）は PC の注釈と同じ（na28ItemHtml）。
       1節ずつ（頁に分けた比較）：その節の頁の翻訳の一覧の上に「本文の違い（n件）」（#898）。節をまたぐ違い（例 22:19-20）は、またぐ各節の頁に出す。
       本文（読む）：違いのある節の番号の横に「*」（#889）。押すと1節ずつのその節の頁を開き、「本文の違い」を見える位置へ寄せる（S.naFocus）。
     違いの無い節には何も付けない。データが読めないときも何も出さない（静寂） */
  async function naMobile(body, unit, gen) {
    const data = await dictData.na28();
    if (gen !== S.gen || !data || !body.isConnected) return;
    const byV = new Map();
    for (const it of CD.na28ForRange(data, S.ref)) {
      for (let v = Math.max(it.verseFrom, S.ref.from); v <= Math.min(it.verseTo, S.ref.to); v++) {
        if (!byV.has(v)) byV.set(v, []);
        byV.get(v).push(it);
      }
    }
    if (unit === 'text') {
      const focus = S.naFocus;
      S.naFocus = null;
      if (!body.classList.contains('cmp-paged')) return;
      for (const pg of body.querySelectorAll(':scope > .cmp-page[data-v]')) {
        const v = Number(pg.dataset.v);
        const list = byV.get(v);
        if (!list) continue;
        const box = document.createElement('div');
        box.className = 'cmp-vd-box';
        box.innerHTML = `<p class="cmp-vd-h">本文の違い<span class="cmp-vd-n">（${list.length}件）</span></p><ol class="cmp-na28">${list.map(na28ItemHtml).join('')}</ol>`;
        pg.insertBefore(box, pg.querySelector(':scope > .cmp-verse-b'));
        if (focus === v) requestAnimationFrame(() => { pg.scrollTop = Math.max(0, box.offsetTop - pg.offsetTop - 8); });
      }
      return;
    }
    body.querySelectorAll('.cmp-vh[data-v]').forEach((b) => {
      const v = Number(b.dataset.v);
      const n = (byV.get(v) || []).length;
      if (!n || (b.nextElementSibling && b.nextElementSibling.matches('.cmp-vd'))) return;
      b.insertAdjacentHTML('afterend', `<button type="button" class="cmp-vd" data-act="vd-go" data-v="${v}" aria-label="${v}節に本文の違いがあります（${n}件）。1節ずつでその節を開く" title="本文の違い（${n}件）：1節ずつで見る"></button>`);
    });
  }
  /* 本文の印から、1節ずつのその節へ */
  function naGo(pane, v) {
    if (!S.verses.includes(v)) return;
    selectVerse(v);
    S.naFocus = v;
    if (S.panel === 'cmp') renderPanel(); else setPanel('cmp');   /* #775：1節ずつはパネルの「比較」 */
  }
  async function appendNa28(body, gen) {
    const data = await dictData.na28();
    if (gen !== S.gen || !data || !body.isConnected) return;
    const items = CD.na28ForRange(data, S.ref);
    const box = document.createElement('div');
    box.className = 'cmp-na28-note';
    if (!items.length) {
      box.innerHTML = '<p class="cmp-na28-none">本文の違いはありません</p>';
      body.appendChild(box);
      return;
    }
    const h = `<details class="cmp-na28-d"${S.na28Closed ? '' : ' open'}><summary class="cmp-na28-s">本文の違い（${items.length}件）</summary><ol class="cmp-na28">`
      + items.map(na28ItemHtml).join('');
    box.innerHTML = h + '</ol></details>';
    box.querySelector('details').addEventListener('toggle', (e) => { S.na28Closed = !e.target.open; });
    body.appendChild(box);
  }
  /* ───────── 並行箇所（本文の下の注釈）と相互参照（右の面の列）（キュー #685）─────────
     並行箇所＝同じ出来事・同じ言葉の別の記録（UBS Parallel Passage Database）。開いている範囲に追随し、本文の違いと同じ形の注釈で出す。
     相互参照＝テーマ・言葉・出来事・人物でつながる箇所（OpenBible.info）。選択中の1節に追随し、右の面のタブ「相互参照」に出す
       （右の面が無いスマホ幅・旧約の箇所では、本文の面の中の「相互参照」の節）。投票の多い順に CompareLinks.XREF_DEFAULT 件＋「もっと見る」。
     境界：並行箇所の注釈に出た箇所は、相互参照の列に重ねて出さず、印（「並行箇所に出ています」）だけを付ける。
     箇所の出し方（箇所名＋本文の冒頭）・「＋ 記録する」・行き先（押すとこの画面でその箇所を開き、箇所バーの「← 戻る」で元の箇所へ）は両方で同じ。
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
  /* 「＋ 記録する」（#720：旧約の箇所でも。集めたものを読み込めていないあいだは押せない） */
  function linkRecHtml(kind, v, label) {
    const row = CD.linkRow(kind, S.ref, v, label);
    if (!row) return '';
    const done = collReady() && COLL.items.find((x) => CD.sameLink(x, row));
    return `<button type="button" class="cmp-coll-add cmp-link-rec${done ? ' is-done' : ''} app-btn app-btn--sm" data-link="rec" data-kind="${esc(kind)}" data-v="${Number(v)}" data-ref="${esc(label)}"${!collReady() ? ' disabled' : ''}>${done ? RM.doneLabel(COLL.items, done) : '＋ 記録する'}</button>`;
  }
  /* #771：押すと移る行の右端に付ける矢印 */
  const GO_ICO = ICO('right', 16);
  /* 箇所1つ（並行箇所の注釈・相互参照の列で同じ形）。#771：行の全体（箇所名・本文の冒頭）を1つのボタンにし、右端の矢印で「移る」ことを形で示す。v＝つながりの起点の節（開いている箇所の中） */
  function linkItemHtml(kind, it, names) {
    const lab = CL.displayLabel(it.a, names);
    return `<li class="cmp-link-i app-card app-card--sm${kind === 'parallel' ? ' app-card--mark' : ''}" data-kind="${kind}" data-v="${Number(it.v)}">`
      + `<button type="button" class="cmp-link-go" data-link="go" data-ref="${esc(it.a)}"><span class="cmp-link-head"><span class="cmp-link-l">${kind === 'parallel' ? `<span class="cmp-na28-v">${esc(S.ref.ch)}:${esc(it.v)}</span>` : ''}${esc(lab)}</span>${GO_ICO}</span>`
      + `<span class="cmp-link-t" data-snip="${esc(it.a)}"></span>`
      + `</button>${linkRecHtml(kind, it.v, it.a)}</li>`;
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
  const LINK_TEXT_MAX = 72;   /* #888：これより長い節は途中で切る（従来の 48 字＋「＋ 記録する」の行が空いた分。カードは従来より高くならない） */
  const linkSrc = (t) => `<p class="cmp-link-src">${esc(t)}</p>`;
  /* 並行箇所の注釈（開いている範囲に追随。#771 から旧約の箇所の PC 幅だけ） */
  /* 本文の末尾に足す。注釈を足し終える前に語を押して詳細（下に残る帯）が開いているときは、その前に入れる（#758） */
  const addFaceNote = (body, box) => body.insertBefore(box, body.querySelector(':scope > .red-detail'));
  async function appendParallels(body, gen) {
    const data = await linkData('par', S.ref.book);
    if (gen !== S.gen || !data || !body.isConnected) return;
    const items = CL.parallelsForRange(data, S.ref);
    if (!items.length) return;   /* #771：0件の見出しは出さない */
    const box = document.createElement('div');
    box.className = 'cmp-face-note cmp-pl-note';
    const names = bookNames();
    box.innerHTML = `<details class="cmp-na28-d"${S.plClosed ? '' : ' open'}><summary class="cmp-na28-s">並行箇所（${items.length}件）</summary>`
      + `<ol class="cmp-link-list">${items.map((it) => linkItemHtml('parallel', it, names)).join('')}</ol><p class="cmp-link-src">${esc(CL.PAR_NOTICE)}</p></details>`;
    box.querySelector('details').addEventListener('toggle', (e) => { S.plClosed = !e.target.open; });
    addFaceNote(body, box);
    await fillLinkTexts(box, gen);
  }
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
  function relSwitchHtml(n, m, v) {
    const b = (side, label, k, name) => `<button type="button" class="cmp-relsw-b" data-link="side" data-side="${side}" aria-label="${esc(name)}"${k ? '' : ' disabled'}>${label} ${k}件</button>`;
    return `<div class="cmp-relsw" role="group" aria-label="関連箇所の切り替え" data-par="${n}" data-xr="${m}">`
      + b('par', '並行箇所', n, `並行箇所 ${n}件`)
      + '<span class="cmp-relsw-sep" aria-hidden="true">｜</span>'
      + b('xr', '相互参照', m, `相互参照 ${m}件（${v}節）`)
      + `<span class="cmp-relsw-v">${esc(v)}節</span></div>`;
  }
  /* 選んだ側を出す。選んだ側が0件のときは、もう一方を出す（選択そのものは変えない） */
  function relSideShow(body) {
    const sw = body.querySelector(':scope > .cmp-relsw');
    if (!sw) return;
    const n = Number(sw.dataset.par), m = Number(sw.dataset.xr);
    const side = m && (S.relXref === rangeKey() || !n) ? 'xr' : 'par';
    sw.querySelectorAll('[data-side]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.side === side)));
    sw.querySelector('.cmp-relsw-v').hidden = side !== 'xr';
    body.querySelectorAll(':scope > [data-rel]').forEach((el) => { el.hidden = el.dataset.rel !== side; });
  }
  async function renderXref(body, gen) {
    const v = S.selVerse;
    body.dataset.v = String(v);
    const [pd, r] = await Promise.all([linkData('par', S.ref.book), xrefInner(gen)]);
    if (gen !== S.gen || v !== S.selVerse) return;   /* 読み込み中に節が替わった（替わった節の描画が続く） */
    if (!pd && r == null) { body.innerHTML = '<p class="cmp-empty">関連箇所を読み込めませんでした。</p>'; return; }
    const items = pd ? CL.parallelsForRange(pd, S.ref) : [];
    const names = bookNames();
    /* #776：スマホ幅で節（語）を選んでいるときは、その節の並行箇所を先に出し、箇所のほかの節の分は折りたたみに回す
       （#888：折りたたみは相互参照の前。件数つきの見出しは閉じていても見える） */
    const one = isMobile() && S.selMade;
    body.dataset.made = one ? '1' : '';
    const here = one ? items.filter((it) => Number(it.v) === v) : items;
    const rest = one ? items.filter((it) => Number(it.v) !== v) : [];
    const listHtml = (a) => `<ol class="cmp-link-list">${a.map((it) => linkItemHtml('parallel', it, names)).join('')}</ol>`;
    let h = '';
    /* #896：件数は切り替えの行にある。見出しは、選んだ節の分とほかの節の分が両方あるときの、選んだ節の分にだけ付ける */
    if (here.length) h += `<section class="cmp-xr cmp-xr-pl" data-rel="par">${rest.length ? `<h3 class="cmp-xr-t">${esc(v)}節の並行箇所（${here.length}件）</h3>` : ''}${listHtml(here)}</section>`;
    if (rest.length) {
      if (!here.length && !(r && r.n)) h += `<p class="cmp-empty" data-rel="par">${esc(v)}節の関連箇所はありません。</p>`;
      h += `<details class="cmp-xr cmp-xr-rest cmp-rest" data-rel="par"><summary>この箇所のほかの節の並行箇所（${rest.length}件）</summary>${listHtml(rest)}</details>`;
    }
    if (r && r.n) h += `<section class="cmp-xr cmp-xr-ref" data-rel="xr">${r.h}</section>`;
    if (h) h = relSwitchHtml(items.length, r ? r.n : 0, v) + h;
    const src = (items.length ? linkSrc(CL.PAR_NOTICE) : '') + (r && r.n ? linkSrc(CL.XREF_NOTICE) : '');
    if (src) h += `<div class="cmp-link-srcs">${src}</div>`;
    body.innerHTML = h || NO_LINKS;
    relSideShow(body);
    await fillLinkTexts(body, gen);
  }
  const NO_LINKS = '<p class="cmp-empty">関連箇所はありません。</p>';
  /* 本文の面の中の「相互参照」の節（PC 幅の旧約の箇所）。見出し＋中身をそのまま出す。
     スマホ幅は #775 からパネルの「関連」（renderXref。PC の右の欄の「関連箇所」と同じ中身） */
  function fillXrefSection(box, r) {
    box.dataset.v = String(S.selVerse);
    box.hidden = !r.n;
    box.innerHTML = r.n ? `<h3 class="cmp-na28-s cmp-xr-h">${esc(S.selVerse)}節の相互参照（${r.n}件）</h3><div class="cmp-xr">${r.h}${linkSrc(CL.XREF_NOTICE)}</div>` : '';
  }
  async function appendXrefSection(body, gen) {
    const r = await xrefInner(gen);
    if (gen !== S.gen || r == null || !body.isConnected) return;
    const box = document.createElement('section');
    box.className = 'cmp-face-note cmp-xr-sec';
    fillXrefSection(box, r);
    addFaceNote(body, box);
    await fillLinkTexts(box, gen);
  }
  /* 選択中の節が替わったら、相互参照（列・節）を差し替える */
  async function syncXref() {
    const gen = S.gen;
    for (const body of main.querySelectorAll('.cmp-pane[data-unit="xref"] .cmp-body')) {
      if (body.dataset.v !== String(S.selVerse) || (isMobile() && (body.dataset.made || '') !== (S.selMade ? '1' : ''))) await renderXref(body, gen);
    }
    for (const sec of main.querySelectorAll('.cmp-xr-sec')) {
      if (sec.dataset.v === String(S.selVerse)) continue;
      const r = await xrefInner(gen);
      if (gen !== S.gen || r == null) return;
      fillXrefSection(sec, r);
      await fillLinkTexts(sec, gen);
    }
  }
  async function linkAction(btn) {
    const act = btn.dataset.link;
    if (act === 'go') { linkGo(btn.dataset.ref); return; }
    if (act === 'side') {   /* #896：描き直さずに出し分ける（開いた折りたたみはそのまま）。切り替えた一覧は先頭から */
      S.relXref = btn.dataset.side === 'xr' ? rangeKey() : '';
      main.querySelectorAll('.cmp-pane[data-unit="xref"] .cmp-body').forEach((b) => { relSideShow(b); b.scrollTop = 0; });
      return;
    }
    if (act === 'more') {
      S.xrefMore = btn.dataset.key || '';
      main.querySelectorAll('.cmp-pane[data-unit="xref"] .cmp-body').forEach((b) => { b.dataset.v = ''; });
      main.querySelectorAll('.cmp-xr-sec').forEach((b) => { b.dataset.v = ''; });
      syncXref();
      return;
    }
    if (act === 'rec') openLinkRec(btn);
  }
  /* #771：戻ったときに元どおりにするもの（選んでいた語・節、右の欄のタブ、スマホの面とパネル） */
  function viewNow() {
    return { sel: tokenKeyOf(selectedToken()), verse: S.selMade ? S.selVerse : null, insp: Object.assign({}, cfg.insp), m: Object.assign({}, cfg.m), coll: S.otColl, panel: S.panel };
  }
  function viewBack(w) {
    if (isMobile()) {
      if (cfg.m.lane !== w.m.lane) setConfig({ m: Object.assign({}, cfg.m, { lane: w.m.lane }) }, { rerender: 'all' });
      setPanel(w.panel || null);
    }
    else if (!S.ot && inspIdx() >= 0) openInspector({ tab: w.insp.tab, dist: w.insp.dist });
    if (S.ot && w.coll) setOtColl(true);
    anchorBack(w.at);
    if (w.sel) selectTokenKey(w.sel);
    else if (w.verse != null) selectVerse(w.verse);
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
  function lookViewNow(snap) {
    const body = baseBody();
    return Object.assign(viewNow(), { pnR: S.pnR, at: body ? captureAnchor(body) : null, lkq: { q: JSON.parse(JSON.stringify(snap.q)), vid: snap.vid } });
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
  const placeKeyOf = (b) => CD.placePath(b.span || b.ref);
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
    const here = { ref: Object.assign({}, S.ref), span: S.span ? Object.assign({}, S.span) : null };
    const body = baseBody(), key = placeKeyOf(here);
    return Object.assign(here, {
      jump: true, path: placePathNow(), label: placeNameOf(S.span || S.ref),
      view: Object.assign(viewNow(), { at: body ? captureAnchor(body) : null }),
      sb: S.searchBack, sh: S.searchHit, prev: dropBacks(S.linkBack, (b) => placeKeyOf(b) === key),
    });
  }
  /* 今いる箇所と同じ戻り先は外す（調べた結果の戻り先 lk は、箇所を選んで移ったとき（all）だけ） */
  function pruneBacks(all) {
    const key = placeKeyOf({ ref: S.ref, span: S.span });
    S.linkBack = dropBacks(S.linkBack, (b) => (all || !b.lk) && placeKeyOf(b) === key);
  }
  /* 箇所を開く（この画面で）。元の箇所を控えて、箇所バーの「← 戻る」で戻れるようにする */
  function linkGo(label) {
    const r = CL && CL.placeOf(label);
    if (!r || !bookList().some((b) => b.key === r.book)) return;
    const back = { ref: Object.assign({}, S.ref), span: S.span ? Object.assign({}, S.span) : null, label: placeText(S.ref), view: viewNow() };
    if (S.linkBack && (S.linkBack.lk || lookBacks().some((b) => b.jump))) back.prev = S.linkBack;   /* #739：調べた結果の節から相互参照を開いても、調べ始めた箇所まで戻れる。#880：箇所シートなどで移る前の箇所も同じ */
    navigate(r, { linkBack: back });
  }
  async function linkBackGo() {
    const b = S.linkBack;
    if (!b) return;
    S.linkBack = null;
    S.searchBack = null; S.searchHit = '';
    /* #739：前の戻り先（prev）があれば、戻った先でまた使えるように渡す。面（unit）は、開く前に出していた本文のタブに戻す */
    if (b.unit) { textUnitTo(b.unit); if (isMobile()) setPanel(null); }
    if (b.span) { S.span = b.span; S.linkBack = b.prev || null; loadSpanCollected(); await navigate(b.ref, { keepSpan: true }); }
    else await navigate(b.ref, { linkBack: b.prev || null, searchBack: b.sb || null, searchHit: b.sh || '' });
    if (b.view && b.view.lkq && isMobile()) lookViewBack(b);
    else if (b.view) viewBack(b.view);
    if (b.sel) selectTokenKey(b.sel);   /* #695：検索へ行く前に選んでいた語を選び直す（語義・記録のタブはそのまま） */
  }

  /* ───────── Greekn 連動（キュー #695・Phase A A3）─────────
     Greekn（/ja/search）は独立の画面のまま、同じタブで行き来する。検索エンジンをこの画面に持ち込まない。
     URL の約束（個人の蓄積は載せない。箇所・語の位置・検索条件の再現に要る分だけ）：
       ワークスペース → Greekn：/ja/search/<選択中の語の見出し語>?fg=<元の箇所のパス>&fgw=<節.語の位置>
         （選択が無いときは /ja/search?fg=…。fgw は語を選んでいるときだけ）
       Greekn → ワークスペース（比較で開く）：/prep/<書>/<章>-<節>?s=<検索結果の URL>&w=<節.語の位置>
         s の中の fg・fgw が元の箇所。fg が無い（Greekn へ直接来た）ときは元の箇所が無く、検索結果へ戻る操作だけを出す。
       元の箇所へ戻る（Greekn・ブラウザの「戻る」）：/prep/<元の箇所>#t=<節.語の位置>（起動の1回だけ読み、その語を選ぶ）
     戻りは二段：比較表示 → 検索結果（箇所バーの「← 検索結果に戻る」）→ 元の箇所（Greekn の「← 戻る」、または箇所バーの「← 元の箇所へ戻る」）。 */
  const SEARCH_ICON = '<svg class="cmp-search-ico" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false"><circle cx="6.75" cy="6.75" r="4.25" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10 10l3.5 3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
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
  /* 題は語の選択によらず同じ（箇所バーは語を選ぶたびには描き直さない） */
  const searchTitle = () => 'Greekn で検索します（語を選んでいれば、その語の検索結果を開きます。この箇所へ戻れます）';
  /* 検索の入口（#738：読むの「調べる」側のボタン。PC だけ。#713）。同じタブで Greekn を開く。
     いまの履歴の項目には選んでいる語を #t= で残し、ブラウザの「戻る」で戻っても同じ語を選んだ状態で開くようにする。
     #713：押した直後に「Greeknを開いています…」を出す（押したボタンの文字を替え、画面に1行。白い画面のまま待たせない） */
  function goSearch(btn) {
    if (!S.ref) return;
    searchBusy(btn);
    const t = selectedToken();
    const key = tokenKeyOf(t);
    const q = new URLSearchParams();
    q.set('fg', placePathNow());
    if (key) q.set('fgw', key);
    const href = `/ja/search${t && t.lemma ? '/' + encodeURIComponent(t.lemma) : ''}?${q.toString()}`;
    try { history.replaceState(history.state, '', location.pathname + location.search + (key ? '#t=' + key : '')); } catch (_) { /* 静寂 */ }
    location.assign(href);
  }
  function searchBusy(btn) {
    if (btn && !btn.dataset.label) {
      btn.dataset.label = btn.innerHTML;
      btn.textContent = '開いています…';
      btn.setAttribute('aria-busy', 'true');
      btn.disabled = true;
    }
    let line = document.getElementById('pnav-busy');
    if (!line) {
      line = document.createElement('div');
      line.id = 'pnav-busy'; line.className = 'pnav-busy'; line.setAttribute('role', 'status');
      document.body.appendChild(line);
    }
    line.textContent = 'Greeknを開いています…';
    line.hidden = false;
  }
  /* ブラウザの「戻る」でこの画面が戻ってきたとき（bfcache）は、押したボタンと1行を元に戻す */
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    document.querySelectorAll('[aria-busy="true"][data-label]').forEach((b) => { b.innerHTML = b.dataset.label; delete b.dataset.label; b.disabled = false; b.removeAttribute('aria-busy'); });
    const line = document.getElementById('pnav-busy');
    if (line) line.hidden = true;
  });
  function searchCtxQuery() {
    if (!S.searchBack) return '';
    const q = new URLSearchParams();
    q.set('s', S.searchBack);
    if (S.searchHit) q.set('w', S.searchHit);
    return '?' + q.toString();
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
  const tokenHash = /^#t=(\d{1,3}\.\d{1,3})$/.exec(location.hash);
  /* 並行箇所・相互参照の「＋ 記録する」（#883：ポップアップを経由する） */
  function openLinkRec(btn) {
    if (!recReady()) return;
    const { kind, v, ref } = btn.dataset;
    const row = CD.linkRow(kind, S.ref, Number(v), ref);
    if (!row) return;
    openRec({
      id: `${kind}|${row.citation}`, row, same: (x) => CD.sameLink(x, row), name: CL.displayLabel(row.citation, bookNames()), snip: row.citation,
      from: `${placeText({ book: row.book, ch: row.chapter, from: row.verse, to: row.verse })} の${kind === 'parallel' ? '並行箇所' : '相互参照'}`,
      back: `[data-link="rec"][data-kind="${kind}"][data-v="${row.verse}"][data-ref="${CSS.escape(ref)}"]`,
    });
  }
  /* #776：スマホ幅では、語の記録はパネルの右上の「＋ 記録する」だけにする（同じ対象の入口を2つ置かない） */
  /* 見出し語・語形・語義（辞書のカードと、#876 の「＋ 記録する」のポップアップで同じもの） */
  function cardInfoHtml(c) {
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
    return `<dl class="cmp-card-m"><dt>見出し語</dt><dd><span class="cmp-gk-l">${esc(c.lemma)}</span>（${esc(c.strong)}）</dd>${c.morphText ? `<dt>語形</dt><dd>${esc(c.morphText)}</dd>` : ''}</dl>${sense}`;
  }
  /* #899：スマホ幅の辞書は、語の塊（ギリシャ語・短い日本語訳・語情報の略記）を本文順に並べる（インターリニア風）。
     短い訳は採用済みの bible_data.japanese だけ。無い語は空のまま（英語の gloss へは落とさない）。番号・読みは出さない。
     語情報は法・態・時制・人称・格・性・数（動詞以外は品詞も）の略記（CD.morphShortJa）。省かない呼び名は開いた中の「語形」に出る。
     押した語の語義と用例は、同じ行の下に開く（開き方・閉じ方はカードのまま：もう一度押すと閉じ、別の語を押すと切り替わる） */
  const blockSumHtml = (c) => {
    if (!isMobile()) return `<span class="cmp-card-sum">${esc(c.kind === 'sense' ? c.sense.label : c.gloss)}</span>`;
    const t = S.byVid.get(c.vid);
    const mo = t ? CD.morphShortJa(t, typeof decodeMorph === 'function' ? decodeMorph(t) : null) : '';
    return `<span class="cmp-card-ja">${esc((t && t.japanese) || '')}</span><span class="cmp-card-mo">${esc(mo)}</span>`;
  };
  function cardHtml(c) {
    const link = c.linkStrong ? `<a class="cmp-wordlink cmp-btn app-btn app-btn--sm" href="/ja/word/${esc(c.linkStrong)}/" target="_blank" rel="noopener">語ページへ</a>` : '';
    return `<li class="cmp-card is-${c.kind} app-card app-card--sm${c.kind === 'sense' ? ' app-card--mark' : ''}" data-vid="${esc(c.vid)}" data-token-card="${esc(c.tokenId)}">
      <button type="button" class="cmp-card-h" aria-expanded="false"><span class="cmp-card-gk">${esc(c.text)}</span>${blockSumHtml(c)}</button>
      <div class="cmp-card-b">${cardInfoHtml(c)}<div class="cmp-card-a">${LKUI.entryHtml(c.vid)}${isMobile() ? '' : collBtnHtml(c)}${link}</div><section class="cmp-gc" aria-label="構文の候補" hidden></section>${isMobile() && c.kind === 'sense' ? '<section class="cmp-use" aria-label="用例" hidden></section>' : ''}</div></li>`;
  }

  /* ───────── 開いた語の用例（スマホ幅、#899）─────────
     以前の「用例」タブの4面（著者ごと・一緒に出る語・役割ごと・意味の分類）を、その語のぶんだけ順に並べる。
     中身は PC の用例の面と同じ描画を画面の外で行い、開いた語の項目と、面の凡例・出典を写す（データ・文言は変えない）。 */
  const _useMemo = new Map();
  async function useHtmlFor(vid, gen) {
    let complete = true;
    const faces = [['author', renderAuthor], ['cooc', renderCooc], ['syntax', renderSyntax], ['domains', renderDomains]];
    const parts = await Promise.all(faces.map(async ([id, render]) => {
      const tmp = document.createElement('div');
      try { await render(tmp, gen); } catch (e) { console.error(e); tmp.innerHTML = failHtml('この画面を表示できませんでした。'); }
      const head = tmp.querySelector('.cmp-dict-h');
      const items = [...tmp.querySelectorAll(`.cmp-acard[data-vid="${CSS.escape(vid)}"]`)];
      let inner = '';
      if (items.length) {
        for (const li of items) {
          const b = li.querySelector(':scope > .cmp-acard-h');   /* 面ではこの行が語を閉じるボタン。ここでは閉じる操作は語の塊だけ */
          const d = document.createElement('div');
          d.className = 'cmp-acard-h';
          d.innerHTML = b.innerHTML;
          b.replaceWith(d);
        }
        const note = head && head.querySelector('.cmp-dict-n');
        const credit = tmp.querySelector('.cmp-dom-credit');
        inner = (note ? `<p class="cmp-use-n">${note.innerHTML}</p>` : '') + `<ol class="cmp-acards">${items.map((li) => li.outerHTML).join('')}</ol>` + (credit ? credit.outerHTML : '');
      } else if (!head) {
        complete = false;   /* 読み込めない・著者データに無い書：面が出す1行をそのまま（覚えない） */
        inner = tmp.innerHTML;
      }
      return inner ? `<div class="cmp-use-s" data-use="${id}"><h3 class="cmp-use-t">${esc(UNIT_LABEL[id])}</h3>${inner}</div>` : '';
    }));
    return { html: parts.join(''), complete };
  }
  async function fillUse(card) {
    const sec = card && card.querySelector('.cmp-use');
    if (!sec || sec.dataset.state) return;
    const vid = card.dataset.vid;
    const t = S.byVid.get(vid);
    if (!t || Number(t.verse) !== faceVerse()) return;
    const key = `${S.ref.book}.${S.ref.ch}:${vid}`;
    let h = _useMemo.get(key);
    if (h === undefined) {
      sec.dataset.state = 'loading';
      sec.hidden = false;
      sec.innerHTML = '<p class="cmp-loading">読み込み中…</p>';
      const gen = S.gen;
      const r = await useHtmlFor(vid, gen);
      if (gen !== S.gen || Number(t.verse) !== faceVerse()) { delete sec.dataset.state; sec.innerHTML = ''; sec.hidden = true; return; }
      h = r.html;
      if (r.complete) _useMemo.set(key, h);
    }
    sec.dataset.state = h ? 'shown' : 'none';
    sec.innerHTML = h;
    sec.hidden = !h;
  }

  /* ───────── 構文の候補（#574）─────────
     語の詳細（辞書のカード）を開いたときに、その語に立つ構文候補と判断軸を出す。判定はしない（決めるのは読者）。
     候補は構文パターンの分布の候補層と同じもの（SyntaxAnalyzer を同じ入力・同じ表示基準で呼ぶ。検出・確度には触らない）。
     中身：候補の一覧（レジストリの label_ja、確度の高い順・同点はレジストリの優先度順）と候補ごとの Wallace 参照（wallace_ref。本文は載せない）、
     対応表（grammar-axes.json）で判断ポイントに当たる候補があるときだけ、その点の判断軸テキスト（確定文のまま）、
     「確定した用法ではありません」の注記。確度の数字は出さない。候補が1つも無い語では節ごと出さない（従来どおり）。
     レジストリと軸データは、カードを初めて開いたときにだけ取得する（既定の表示では取得しない）。 */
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
  const _gcMemo = new Map();   /* verseId → 節の HTML（候補なしは ''） */
  function gcHtml(cands, axes) {
    let h = `<div class="cmp-gc-h">構文の候補<span class="cmp-syn-tag">候補</span></div><p class="cmp-gc-note">${esc(GC_NOTE)}</p>`;
    h += '<ul class="cmp-gc-list">' + cands.map((c) => `<li class="cmp-gc-c" data-id="${esc(c.id)}"><span class="cmp-gc-l">${esc(c.label)}</span>${c.wallaceRef ? `<span class="cmp-gc-ref">Wallace ${esc(c.wallaceRef)}</span>` : ''}</li>`).join('') + '</ul>';
    for (const p of CD.grammarAxesFor(cands, axes)) {
      h += `<div class="cmp-gc-axis" data-axis="${esc(p.key)}"><div class="cmp-gc-at">判断軸：${esc(p.title)}</div>${p.paragraphs.map((x) => `<p class="cmp-gc-ap">${esc(x)}</p>`).join('')}</div>`;
    }
    return h;
  }
  async function fillGrammar(card) {
    const sec = card && card.querySelector('.cmp-gc');
    if (!sec || sec.dataset.state) return;
    const vid = card.dataset.vid;
    const t = S.byVid.get(vid);
    if (!t) return;
    sec.dataset.state = 'loading';
    if (!_gcMemo.has(vid)) {
      const [reg, axes] = await Promise.all([dictData.registry(), dictData.axes()]);
      const sa = gcAnalyzer(reg);
      if (!sa || !axes) { delete sec.dataset.state; return; }   /* 取得できなければ節を出さない（次に開いたとき取り直す） */
      const cands = CD.grammarCandidates(gcAnalyze(sa, t), CD.registryIndex(reg));
      _gcMemo.set(vid, cands.length ? gcHtml(cands, axes) : '');
    }
    const h = _gcMemo.get(vid);
    sec.dataset.state = h ? 'shown' : 'none';
    if (h) { sec.innerHTML = h; sec.hidden = false; }
  }

  /* ───────── 枠1「集めたもの」（キュー #589。アカウント基盤の仕様 §5 枠1・最小形A）─────────
     集める：辞書のカードの「集める」（語カード）と、この面の欄（自分のメモ・自分の訳文）。保存先はアカウント（Account.collected →
       collected_items）。/prep はログインが必要なので、ここではいつもログイン中。保存先の切り替え（端末内／アカウント）は設定同期の
       ためのもので、集めたものには効かない（集めたものに端末内の置き場は無い）。
     保存する中身：語カードはポインタだけ（見出し語・Strong 番号・語義番号・箇所。CompareData.wordCardPointer）。聖書の本文・訳文・
       語義の定義は保存しない。語義の名前は表示のたびに今の辞書（lemmas/<Strong>.json）から引き直す。メモ・自分の訳文は本人が書いたもの。
     束ね方：箇所（書・章・節の範囲）。取得は章ごとに1回（listByPlace）で、表示は開いている範囲と節が重なるもの（CompareData.collectedForRange）。
       同じ箇所を開き直すと、箇所バーの「集めたもの」に件数が出て、この面（置いてあれば）に戻ってくる。
     「自分の訳文」レーン（#550。貼った訳文を端末内だけに置く）とは別のもの。あのレーンは「どこにも送信されません」と約束しているので、
       中身をアカウントへ移すことはしない（移行なし）。この面の注記でそのことを断る。
     失敗の扱い：読み込めない・保存できないときは、その旨を出すだけ（画面の他の面は止めない）。 */
  const COLL = { key: null, items: [], state: 'idle', gen: 0, editing: null, draft: { text: '', locked: false, from: null, to: null }, pendingDel: new Map() };   /* pendingDel（#664）：取り消しを待っている削除（id → { x, idx, key }） */   /* state：idle｜loading｜ready｜error */
  const _dictCards = new Map();   /* 辞書の面に出しているカード（verseId → カード）。「集める」のポインタを作るため */
  const acct = () => window.Account || null;
  const collKey = () => (S.ref ? `${S.ref.book}.${S.ref.ch}` : null);
  const collReady = () => COLL.state === 'ready' && COLL.key === collKey();
  const collInRange = () => (collReady() ? CD.collectedForRange(COLL.items, S.ref) : []);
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
  /* 右の欄の「記録」タブの件数（#771：ヘッダーのボタンは外し、記録の入口はこのタブだけ。スマホは下部ナビ） */
  function syncCollCount() {
    const n = collInRange().length;
    main.querySelectorAll('.cmp-itab[data-itab="collected"] .cmp-itab-n').forEach((b) => { b.textContent = n ? String(n) : ''; b.setAttribute('aria-label', `${n}件`); b.hidden = !n; });
  }
  /* 辞書のカードの「集める」ボタン（語の無いカードには出さない）。#876：押すとポップアップ（openWordRec） */
  function collBtnHtml(c) {
    const ptr = CD.wordCardPointer(c, S.ref);
    if (!ptr) return '';
    const done = collReady() && COLL.items.find((x) => CD.sameWordCard(x, ptr));
    const label = done ? RM.doneLabel(COLL.items, done) : '＋ 記録する';   /* 記録済みは、メモだけ後から足せる・直せる */
    return `<button type="button" class="cmp-coll-add${done ? ' is-done' : ''} app-btn app-btn--sm" data-coll="card" data-vid="${esc(c.vid)}"${!collReady() ? ' disabled' : ''}${!done && COLL.state === 'error' ? ' title="記録を読み込めていません（「記録」の「読み込み直す」）"' : ''}>${label}</button>`;
  }
  /* 読み込み・追加・削除のあとで、バーの件数・カードのボタン・「集めたもの」の面を今の状態にそろえる */
  function collRefresh(msg) {
    syncCollCount();
    LKUI.markRecords();   /* #739：調べた結果の行の「＋ 記録する」 */
    if (isMobile() && !gated && S.ref) renderMobileNav();   /* #646：下部ナビの「集めたもの」の件数 */
    main.querySelectorAll('.cmp-coll-add[data-vid]').forEach((b) => {
      const c = _dictCards.get(b.dataset.vid);
      const h = c ? collBtnHtml(c) : '';
      if (h) b.outerHTML = h; else b.remove();
    });
    /* #685：並行箇所・相互参照の「＋ 記録する」 */
    main.querySelectorAll('[data-link="rec"]').forEach((b) => {
      const h = linkRecHtml(b.dataset.kind, Number(b.dataset.v), b.dataset.ref);
      if (h) b.outerHTML = h; else b.remove();
    });
    main.querySelectorAll('.cmp-pane[data-unit="collected"] .cmp-body').forEach((body) => renderCollected(body, S.gen, msg));
    if (S.span) renderSpan();
    syncPanelRec();   /* #776：パネルの右上の「＋ 記録する」 */
    syncMemoFab();    /* #876：語を選んでいるときの「＋ 記録する」 */
  }
  /* 「集めたもの」の面を出す（もう出ていればそこへ移るだけ） */
  /* #720：旧約の「記録」の面の出し入れ（保存しない状態。箇所を移っても保つ。新約へ移ると閉じる） */
  function setOtColl(on) {
    if (!S.ot || S.otColl === !!on) return;
    S.otColl = !!on;
    renderBar();
    renderLayout();
  }
  function openCollected() {
    if (S.ot) { if (isMobile() || !S.otColl) setOtColl(true); else { const pane = main.querySelector('.cmp-pane[data-unit="collected"]'); if (pane) pane.scrollIntoView({ block: 'nearest' }); } return; }
    const units = visibleUnits();
    const i = units.indexOf('collected');
    if (i >= 0) { const pane = main.querySelector(`.cmp-pane[data-idx="${i}"]`); if (pane) pane.scrollIntoView({ block: 'nearest' }); return; }
    if (isMobile()) { setPaneUnit(0, 'collected'); return; }
    /* #615（PC）：面を置き換えず、インスペクタの「集めたもの」タブを開く（インスペクタを閉じていたら右に出す） */
    openInspector({ tab: 'collected' });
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
    const items = collInRange();
    const cards = items.filter((x) => x.kind === 'word_card');
    /* 語義の名前は今の辞書から引く（保存していない） */
    await ensureLemmas([...new Set(cards.filter((x) => x.strong && x.sense_no != null).map((x) => x.strong))]);
    if (gen !== S.gen) return;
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
    const vtext = (x) => esc(CD.collectedVerseText(x));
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
    /* #692：ハイライトから記録した節（節単位・複数語の範囲のハイライトの昇格）。#776：パネルの「＋ 記録する」で記録した節も同じ形。札はハイライトから来たものにだけ付ける */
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
          + (editing
            ? editHtml(x, title)
            : `<div class="cmp-coll-body">${esc(x.body)}</div>`)
          + '</li>';
      }
      h += '</ul>';
    }
    /* #686：箇所の記録を原稿へ渡すコピー（2形だけ）。コピーできる中身が無い箇所では出さない */
    if (collCopyDoc()) {
      h += '<div class="cmp-coll-copy" role="group" aria-label="この箇所の記録をコピー">'
        + '<button type="button" class="cmp-btn app-btn app-btn--sm" data-coll="copy-html">書式つきでコピー（Word・Pages向け）</button>'
        + '<button type="button" class="cmp-btn app-btn app-btn--sm" data-coll="copy-md">Markdownでコピー（Notion・Obsidian向け）</button></div>'
        + '<div class="cmp-coll-copyfb" hidden></div>';
    }
    const outside = COLL.items.length - items.length;
    if (outside > 0) h += `<p class="cmp-mine-note">この章のほかの節の記録：${outside}件</p>`;
    h += '<p class="cmp-coll-tr"><button type="button" class="cmp-btn app-btn app-btn--sm" data-coll="mine">手元の訳を持ち込む</button></p>';   /* #771：自分の訳文の取り込み・管理の入口（この端末だけ。アカウントへは送らない） */
    h += hlAllHtml();   /* #692：ハイライトの一覧（記録の箇所の束には混ぜない） */
    /* #741：保存する中身の説明は初めて知りたいときだけ開く（常時は見出し1行）。#771：語カードが無いときは出さない */
    if (cards.length) h += `<details class="cmp-coll-about"><summary>語カードに保存するもの</summary>${COLL_NOTES.map((t) => `<p class="cmp-mine-note">${esc(t)}</p>`).join('')}</details>`;
    body.innerHTML = h;
    hlFillTexts(body.querySelector('.cmp-hl-here'), gen);
    const all = body.querySelector('.cmp-hl-d');
    if (all) {
      if (all.open) hlFillTexts(all, gen);
      all.addEventListener('toggle', () => { HLS.open = all.open; if (all.open) hlFillTexts(all, S.gen); });
    }
  }
  /* #686：コピーの中身（compare-copy.js）。記録タブに出ている行（collInRange）と同じものを、語義の名前は読み込み済みの辞書から引いて並べる。
     クリップボードへ渡すだけで、どこへも送らない（自分の訳文もこの端末の外へは出ない） */
  function collCopyDoc() {
    const CC = window.CompareCopy;
    if (!CC || !S.ref) return null;
    const cv = S.chapterVerses;
    const whole = cv.length && S.ref.from === cv[0] && S.ref.to === cv[cv.length - 1];
    const names = bookNames();
    return CC.build({
      place: { label: placeText(S.ref), url: location.origin + CD.placePath(S.ref, whole) },
      items: collInRange(),
      mine: mineOwnForCopy(),   /* #689：印のある訳名の分（この端末の localStorage から。どこへも送らない） */
      origin: location.origin,
      senseLabel: (strong, id) => {
        const lem = strong ? _lemmaDone.get(strong) : null;
        const sn = lem && Array.isArray(lem.senses) ? lem.senses.find((y) => String(y.id) === String(id)) : null;
        return sn ? sn.label || '' : '';
      },
      linkLabel: (c) => (CL ? CL.displayLabel(c, names) : c),
    });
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
  async function collCopy(btn, fmt) {
    const doc = collCopyDoc();
    const body = btn.closest('.cmp-body');
    const fb = body && body.querySelector('.cmp-coll-copyfb');
    if (fb) { fb.hidden = true; fb.innerHTML = ''; }
    if (!doc) return;
    const how = fmt === 'md' ? 'Markdownで' : '書式つきで';
    if (await collCopyWrite(fmt, doc)) { showToast(`${doc.label}の記録を${how}コピーしました。`); return; }
    /* 書けなかった：成功にしない。選んで手でコピーできる形で出す */
    if (!fb) return;
    fb.innerHTML = '<p class="cmp-mine-note" role="status">コピーできませんでした（このブラウザでは自動でコピーできません）。下の文を選んでコピーしてください。</p>'
      + `<textarea class="cmp-mine-in cmp-coll-copyta app-input" rows="8" readonly aria-label="コピーする文（${esc(how)}）">${esc(fmt === 'md' ? doc.markdown : doc.text)}</textarea>`
      + '<span class="cmp-mine-act"><button type="button" class="app-btn app-btn--sm" data-coll="copy-close">閉じる</button></span>';
    fb.hidden = false;
    const ta = fb.querySelector('textarea');
    try { ta.focus(); ta.select(); } catch (_) { /* 選べなくても文は見える */ }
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
    if (act === 'copy-html' || act === 'copy-md') { collCopy(btn, act === 'copy-md' ? 'md' : 'html'); return; }
    if (act === 'copy-close') { const fb = btn.closest('.cmp-coll-copyfb'); if (fb) { fb.hidden = true; fb.innerHTML = ''; } return; }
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
    if (act === 'card') { openWordRec(btn.dataset.vid); return; }   /* #876 */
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
        const row = CD.noteRow('memo', S.ref, tg.from, tg.to, form.querySelector('.cmp-coll-in').value);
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
    } catch (_) {
      btn.disabled = false;
      collMsg(btn, '保存できませんでした。接続を確かめて、もう一度お試しください。');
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
  function hlRecorded(h) {
    const here = collReady() && COLL.key === `${h.book}.${h.chapter}`;
    if (h.promotedItemId) return (here && COLL.items.find((x) => x.id === h.promotedItemId)) || true;
    if (!here) return null;
    const one = h.tokenStart != null && Number(h.tokenEnd) === Number(h.tokenStart);
    if (one) return null;   /* 1語の線は語（見出し語）が分かってから照らし合わせる（押したとき） */
    return COLL.items.find((x) => x.kind === 'passage' && Number(x.verse) === Number(h.verse)) || null;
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
      : `<button type="button" class="cmp-coll-add cmp-hl-rec${done ? ' is-done' : ''} app-btn app-btn--sm" data-hl="rec" data-key="${esc(k)}"${busy ? ' disabled' : ''}>${!done ? '＋ 記録する' : done === true ? '記録済み・メモ' : RM.doneLabel(COLL.items, done)}</button>`;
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
      const what = word ? `語カード（${row.lemma}）` : `${place}（記録した節）`;
      openRec({
        id: `hl|${k}`, row, same: (x) => (h.promotedItemId ? x.id === h.promotedItemId : CD.sameHighlightRecord(x, row)), items: () => (open() ? COLL.items : box), box,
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

  /* ───────── 枠2「見たもの」（キュー #590。アカウント基盤の仕様 §5 枠2）─────────
     /prep で語を選ぶたびに、自動で1行ずつ貯める（Account.viewed.record → viewed_items）。
     保存するのは 日時（サーバーが付ける）・箇所（書・章・節）・語（見出し語と Strong 番号）・見たレーン（その語を押した面の表示単位）だけ。
       語義カード・引用・本文・訳文・メモは入れない。編集の窓口は作らない（DB も update を許さない）。
     上限 200 件はサーバー側（挿入のたびに古いものから自動で間引くトリガー。supabase/migrations/…_account_base.sql）が守る。
     枠1「集めたもの」（collected_items）・設定同期（user_settings）とは別の表で、何も混ぜない。
     記録は画面の動作を止めない（失敗しても黙って捨てる＝静寂）。同じ語を同じ面で続けて押したときは1回だけ。語の無い選択（節の選択）は記録しない。
     旧約の箇所（語の単位の選択が無い）・ログインしていないときは何もしない。
     この項目では記録だけ。一覧の表示・枠1へ上げる操作は別の作業（FUTURE）。 */
  let _viewedLast = '';
  function recordViewed(t, lane) {
    const A1 = window.Account;
    if (!A1 || S.ot || !S.ref || !t || !t.lemma || !A1.user()) return;
    const row = { book: S.ref.book, chapter: Number(S.ref.ch), verse: Number(t.verse), lemma: t.lemma, strong: t.strong || null, lane: String(lane).slice(0, 64) };
    if (!Number.isInteger(row.verse) || row.verse < 1) return;
    const key = [row.book, row.chapter, row.verse, row.lemma, row.strong, row.lane].join('|');
    if (key === _viewedLast) return;
    _viewedLast = key;
    Promise.resolve().then(() => A1.viewed.record(row)).catch(() => { if (_viewedLast === key) _viewedLast = ''; });
  }

  /* ───────── 選択とハイライト ───────── */
  /* lane：この語を押した面の表示単位（枠2「見たもの」の「見たレーン」。キーボードの前後移動など面が決まらないときは渡さず、記録しない） */
  /* reveal（#616）：本文・構造・役割の面で語を押したとき。PC ではインスペクタを「語」タブにし（閉じていれば出し）、該当行まで送って展開し、
     一瞬の枠の点滅で開いた場所を示す */
  function selectToken(vid, { fromDict = false, lane = null, reveal = false } = {}) {
    const t = S.byVid.get(vid);
    if (!t) return;
    if (lane) recordViewed(t, lane);
    S.selVid = vid;
    S.selVerse = Number(t.verse);
    S.selMade = true;
    S.revealVid = reveal ? vid : null;
    if (reveal && !isMobile() && !S.ot && (inspIdx() < 0 || cfg.insp.tab !== 'dict')) {
      /* 語タブの面を作り直す。描き終わりに renderUnit が該当行を出す（revealSelected） */
      openInspector({ tab: 'dict' });
      applyHighlights();
      return;
    }
    syncDict({ scroll: !fromDict });
    applyHighlights();
    collSyncTarget();
  }
  /* #899：スマホ幅で開いている語の塊は、塊（見出しのボタン）と中身が別々に並ぶので、位置は塊のボタンで測る */
  const cardRect = (card) => ((card.closest('.cmp-inter') && card.querySelector('.cmp-card-h')) || card).getBoundingClientRect();
  /* #616：辞書の面で選んだ語の行を表示位置に送り、押した直後なら枠を一瞬点滅させる */
  function revealSelected(body) {
    if (!S.selVid) return;
    const card = body.querySelector(`.cmp-card[data-vid="${CSS.escape(S.selVid)}"], .cmp-acard[data-vid="${CSS.escape(S.selVid)}"]`);
    if (!card) return;
    const br = body.getBoundingClientRect(), cr = cardRect(card);
    body.scrollTop += (cr.top - br.top) - 8;
    if (S.revealVid === S.selVid && card.classList.contains('cmp-card')) {
      S.revealVid = null;
      card.classList.remove('cmp-flash');
      void card.offsetWidth;   /* 続けて押しても点滅をやり直す */
      card.classList.add('cmp-flash');
      setTimeout(() => card.classList.remove('cmp-flash'), 1000);
    }
  }
  /* #616：選択を外す（語の見出しの「× 語を閉じる」。#664 で文言を結果に合わせた）。カードを畳み、本文側の語の枠も消す。節の選択はそのまま */
  function clearToken() {
    S.selVid = null;
    S.revealVid = null;
    applyHighlights();
    syncDict({ scroll: false });   /* #663：分布の先頭固定も外す */
  }
  /* ───────── 気づきメモ（#740 段階3c）─────────
     節か語を選んだとき（本文の面の右下の「3節にメモ」）から、その節に結び付いた入力シートを下から開く。
     保存先と形は記録の「加える」の自分のメモと同じ（Account.collected ← CompareData.noteRow）。保存したら元の画面のまま（面を変えない）。
     書きかけは節ごとにこの画面の中だけで持つ（閉じても、同じ節で開き直せば残っている）。
     #876：同じシートが「＋ 記録する」のポップアップになる（MEMO.rec がある間）。上に対象の情報、下にメモ欄。メモは空でもよい。
       #883：どの入口の「＋ 記録する」もここ（openRec）を通り、「保存」を押すまで何も送らない。記録済みなら、メモだけを足す・直す。
       メモの持ち方と保存は record-memo.js（語カードは記録の行の body、ほかは起点の節のメモを別の行に）。
       入口は語ごとに1つ：スマホはパネルの右上（閉じている間は本文の下端の1行）、PC は辞書のカード（カードが出ていなければ本文の下端の1行）。 */
  const MEMO = { open: false, book: null, ch: null, verse: null, rec: null, saving: false, drafts: new Map() };
  const memoEl = () => $('#cmp-memo');
  const memoKey = () => `${MEMO.book}.${MEMO.ch}.${MEMO.verse}${MEMO.rec ? `|${MEMO.rec.id}` : ''}`;
  const memoCanUse = () => !gated && !!S.ref && !!(acct() && acct().user());
  const memoPlace = () => { const bk = bookList().find((b) => b.key === MEMO.book); return `${bk ? bk.name : MEMO.book} ${MEMO.ch}:${MEMO.verse}`; };
  /* 節（語）を選んでいるときの入口。本文の面（旧約は記録でない面）の下端の1行に置く（PC は本文の下の1行。スマホは #883 から本文に重ね、本文の面は短くしない。最後の行まで送れる余白は CSS で取る） */
  function syncMemoFab() {
    const mob = isMobile();
    const show = memoCanUse() && S.selMade && S.verses.includes(S.selVerse) && !root.classList.contains('is-look')
      && (S.ot ? true : !mob || TEXT_UNITS.includes(visibleUnits()[0]));
    const pane = show ? [...main.querySelectorAll('.cmp-pane')].find((x) => (S.ot ? x.dataset.unit !== 'collected' : TEXT_UNITS.includes(x.dataset.unit))) : null;
    const t = selectedToken(), vid = t && t.lemma ? t.verseId : null;
    const shown = !!pane && !(vid && (mob ? !!S.panel : dictHasRec(vid)));   /* #876：語の「＋ 記録する」がほかに出ている間は置かない */
    let b = main.querySelector('.cmp-memofab');
    if (b && b.parentElement !== pane) { b.remove(); b = null; }
    main.querySelectorAll('.cmp-pane.has-memofab').forEach((x) => { if (!shown || x !== pane) x.classList.remove('has-memofab'); });
    if (!shown) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.className = 'cmp-memofab';
      b.addEventListener('click', (e) => { e.stopPropagation(); if (b.dataset.vid) openWordRec(b.dataset.vid); else openMemo(S.selVerse); });
      pane.appendChild(b);
    }
    pane.classList.add('has-memofab');
    const g = vid ? panelRecTarget() : null;
    if (g && !g.row) needRecCard(vid);
    const done = g && g.row && collReady() ? COLL.items.find((x) => sameRecord(x, g.row)) : null;
    const label = !vid ? `${S.selVerse}節にメモ` : done ? RM.doneLabel(COLL.items, done) : '記録する';
    b.dataset.vid = vid || '';
    b.disabled = !!vid && !collReady() && COLL.state !== 'error';
    if (b.dataset.v !== label) { b.dataset.v = label; b.innerHTML = `${done ? '' : ICO('plus', 18)}<span>${esc(label)}</span>`; }
  }
  /* PC：辞書の面に、その語のカードの記録ボタンが出ているか（描いている途中は、出るものとみなす） */
  function dictHasRec(vid) {
    const body = main.querySelector('.cmp-pane[data-unit="dict"] .cmp-body');
    return !!body && !!body.querySelector(`.cmp-loading, .cmp-card[data-vid="${CSS.escape(vid)}"] .cmp-coll-add`);
  }
  function openMemo(verse) {
    const v = Number(verse);
    const el = memoEl();
    if (!el || !memoCanUse() || !S.verses.includes(v)) return;
    Object.assign(MEMO, { open: true, book: S.ref.book, ch: Number(S.ref.ch), verse: v, rec: null, saving: false });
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
       made(memo)（記録した知らせの文）・after(rec)（保存の後の処理。戻り値＝記録済みだったときの知らせ）・pnKey（パネルの右上の対象の鍵）・back（閉じた後に焦点を戻すボタン） */
  function openRec(R) {
    const el = memoEl(), row = R.row;
    if (!R.items) R.items = () => (collReady() && COLL.key === `${row.book}.${row.chapter}` ? COLL.items : null);
    const items = R.items();
    if (!el || !items) return;
    Object.assign(MEMO, { open: true, book: row.book, ch: Number(row.chapter), verse: Number(row.verse), rec: R, saving: false });
    const was = items.find(R.same);
    memoShow(el, {
      title: `${R.title || R.name}${was ? 'のメモ' : 'を記録'}`, info: R.info || RM.placeInfoHtml(R.name, R.from), note: RM.destNote(row),
      place: was ? RM.PLACE_DONE : R.place || RM.PLACE_NEW, save: '保存', text: RM.textOf(items, was),
    });
    /* スマホでは入力の盤で対象の情報が隠れるので、欄は押したときに開く */
    el.querySelector(isMobile() ? '.cmp-memo-p' : 'textarea').focus({ preventScroll: true });
    const r = R.snip && CL ? CL.placeOf(R.snip) : null;
    if (r) getJson(trUrl('JA1955', r.book, r.ch)).then((d) => {
      const p = MEMO.open && MEMO.rec === R ? el.querySelector('.cmp-memo-snip') : null;
      if (p && d && d.verses && d.verses[String(r.from)]) p.textContent = CL.snippet(d.verses[String(r.from)], 80);
    }).catch(() => { /* 冒頭が出ないだけ */ });
  }
  /* 語（#876） */
  async function openWordRec(vid) {
    const t = S.byVid.get(vid), ref = S.ref;
    if (!t || !recReady()) return;
    const c = recCard(vid) || await loadRecCard(vid);
    if (S.ref !== ref || !collReady()) return;   /* 読み込み中に箇所を移った */
    const row = c ? CD.wordCardPointer(c, S.ref) : null;
    if (!row) { showToast('語の情報を読み込めませんでした。接続を確かめて、もう一度お試しください。'); return; }
    openRec({
      id: vid, row, same: (x) => CD.sameWordCard(x, row), name: `語カード（${row.lemma}）`, pnKey: `${ref.book}.${ref.ch}:${vid}`,
      title: `${placeText({ book: ref.book, ch: ref.ch, from: t.verse, to: t.verse })} の語`,
      info: `<div class="cmp-memo-w"><p class="cmp-card-gk" lang="grc">${esc(c.text)}</p>${cardInfoHtml(c)}</div>`,
      place: 'メモ（空のままでも、語だけ記録できます）',
      back: `[data-pnrec], .cmp-coll-add[data-vid="${CSS.escape(vid)}"], .cmp-memofab`,
    });
  }
  /* 節（語を選んでいないときの、パネルの右上の「＋ 記録する」。#883） */
  function openPassageRec(g) {
    if (!g.row || !recReady()) return;
    openRec({
      id: 'passage', row: g.row, same: (x) => CD.sameHighlightRecord(x, g.row), pnKey: g.key, from: '節', snip: RM.tagOf(g.row),
      name: placeText({ book: g.row.book, ch: g.row.chapter, from: g.row.verse, to: g.row.verse }), back: '[data-pnrec]',
    });
  }
  function closeMemo({ focus = true } = {}) {
    const el = memoEl();
    if (!MEMO.open || !el) return;
    MEMO.open = false;
    el.hidden = true;
    el.innerHTML = '';
    if (!focus) return;
    const back = [...root.querySelectorAll(MEMO.rec ? MEMO.rec.back : '.cmp-memofab')].find((x) => x.offsetParent);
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
      const g = R.pnKey && isMobile() && S.panel ? panelRecTarget() : null;
      const inPanel = !!g && g.key === R.pnKey;   /* パネルの右上が「記録しました・取り消す」に替わる */
      if (!was && R.pnKey) PN.rec = { key: R.pnKey, rows: made };
      collRefresh();
      if (here()) closeMemo();
      const undo = made.length ? () => collUndoRows(made, key) : null;
      const memoName = word ? '語のメモ' : 'メモ';
      if (was) {
        if (split) showToast(note, { kind: 'coll', undo });
        else if (changed) showToast(text ? `${memoName}を保存しました。` : `${memoName}を消しました。${word ? '語の' : ''}記録は残っています。`);
        else if (already) showToast(already);
      } else if (split) showToast(`${R.name}を記録しました。${note}`, { kind: 'coll', undo: inPanel ? null : undo });
      else if (!inPanel) showToast(R.made ? R.made(!!text) : `${R.name}${text ? 'とメモ' : ''}を記録しました。`, { kind: 'coll', undo });
    } catch (_) {
      if (made.length) collRefresh();
      if (here()) {
        msg.textContent = linked ? '記録は保存しました。ハイライトに記録済みの印を付けられませんでした。もう一度お試しください。'
          : made.length ? `${word ? '語は' : ''}記録しました。メモは保存できませんでした。もう一度お試しください。` : '保存できませんでした。接続を確かめて、もう一度お試しください。';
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
    const row = CD.noteRow('memo', { book: MEMO.book, ch: MEMO.ch }, MEMO.verse, MEMO.verse, el.querySelector('textarea').value);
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
    } catch (_) {
      if (MEMO.open && memoKey() === draftKey) { say('保存できませんでした。接続を確かめて、もう一度お試しください。'); btn.disabled = false; }
    }
    MEMO.saving = false;
  }
  const memoUi = memoEl() ? RM.bind(memoEl(), { onClose: () => closeMemo(), onSave: () => saveMemo(), onInput: (v) => MEMO.drafts.set(memoKey(), v) }) : null;

  /* ───────── 続きから・最近の備えのアカウント保存（#740。app/prep/place-sync.js） ─────────
     開くたびに上書き。自分の訳文は本文を上げず、訳文のある章と直した時刻だけ */
  function savePlace(path, key, opened) {
    const P = window.PrepPlaces;
    const A1 = acct();
    if (!P || !A1 || !A1.user()) return;
    const has = mineChapter(key).entries.some((e) => Object.keys(e.verses).length);
    P.save(A1, { last: opened ? { path, at: Date.now() } : null, tr: { path, has, at: P.trTimes()[key] || 0 } });
  }

  /* ───────── 切り替えの帯とパネル（スマホ幅、キュー #775）─────────
     「読む」の面では本文を土台として常に見せ、下部ナビの上に帯［比較｜関連｜辞書］を置く。項目を押すと下からパネルが上がり、
     同じ帯がパネルの上端に移る（要素は1つ。閉じているときは帯だけの浮くピル、開くとパネルの見出しになる）。
       ・閉じている帯の左端は箇所のボタン（押すと箇所シート）。開いているあいだは出さず、帯は3つのタブだけ。
       ・本文の面は描いたまま（パネルは上に重なるだけ）。タブを替えても本文は描き直さず、閉じると開く前と同じ位置のまま。
       ・中身は従来の面をそのまま使う：比較＝1節ずつ（pageify）、関連＝関連箇所（renderXref）、辞書＝語義と用例。
       ・高さは画面の6割が既定。帯とつまみを上下にドラッグして変え、ほぼ全画面（PN_MAX）まで広げられる。下へ払うか、低い位置で離すと閉じる。
         つまみを押すと6割⇄最大。開いているタブをもう一度押す・Esc でも閉じる（ドラッグできない環境のため）。
       ・#903：「検索」タブは無い。語を探す欄・保存した探し方・「条件を組み立てる」は辞書の上部、語からの用例は開いた語の中。
         結果と組み立ての画面（compare-lookup.js の #cmp-lookup）は、辞書の中身と入れ替わって出る（S.look。どちらを出すかは LKUI.isOpen）。
       ・旧約の箇所には語義のデータが無いので、「辞書」は上部の入口だけ（原語の語の詳細は従来どおり語を押して開く）。
     #776：本文との受け渡しと記録。
       ・本文の語を押すと「辞書」、節番号を押すと「関連」が、その語・節で開く。対象がパネルに隠れるときだけ本文を寄せる（revealTarget）。
       ・閉じても、選んだ語・節、最後のタブ（閉じた帯の印。帯を上へ払うとそのタブで開く）、各タブの読んでいた位置を保つ。箇所を移ると語・節の選択だけ外れる。
       ・見出しの右上に「＋ 記録する」（どのタブでも同じ場所）。対象は選んでいる語（語カード）、無ければ見ている節（箇所だけの記録）。
         どちらもポップアップを経由する（#883）。記録した後はパネルを閉じず、同じ場所が「記録しました・取り消す」に替わる。 */
  const PN_TABS = [{ id: 'cmp', label: '比較' }, { id: 'xref', label: '関連' }, { id: 'dict', label: '辞書' }];   /* #886：左の2つは節の分析、右は語の分析 */
  const PN_DEF = 0.6, PN_MAX = 0.94, PN_MIN = 0.35;   /* 画面の高さに対する比。PN_MIN より低い所で離すと閉じる */
  const PN_FLICK = 0.4;   /* 払ったとみなす速さ（px/ms） */
  const PN = { el: null, moved: false, last: null, reveal: false, pos: new Map(), recGen: 0, card: null, cardFor: '', rec: null, recBusy: false };
  const lookEl = $('#cmp-lookup');
  const panelAllowed = () => isMobile() && !gated && !!S.ref && (S.ot ? !S.otColl : visibleUnits()[0] === 'read');
  const panelUnit = () => (S.panel === 'cmp' ? (S.ot ? 'otcmp' : 'text') : S.panel === 'dict' ? 'dict' : 'xref');
  function panelOff() {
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
    const room = window.innerHeight - body.getBoundingClientRect().top - (fab ? fab.offsetHeight + 8 : 0) - PN_KEEP;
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
    if (!PN_TABS.some((t) => t.id === S.panel)) S.panel = null;
    S.look = S.panel === 'dict' && LKUI.isOpen();
    if (!S.look) LKUI.hide();   /* 隠れるとスクロールの位置が読めなくなるので、閉じる・替える前に結果の位置を控える */
    const open = !!S.panel;
    if (open) PN.last = S.panel;
    syncMemoFab();   /* #876：語の「＋ 記録する」はパネルの開閉で場所が替わる（高さを決める前に） */
    const band = el.querySelector('.cmp-pn-band');
    const key = PN_TABS.map((t) => t.id).join();
    if (band.dataset.key !== key) {
      band.dataset.key = key;
      band.innerHTML = placeBtnHtml() + PN_TABS.map((t) => `<button type="button" class="cmp-pn-b" data-pn="${t.id}" aria-controls="cmp-pn-c">${t.label}</button>`).join('');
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
    const what = unit === 'dict' ? `${S.dictVerse}|${card ? card.dataset.vid : ''}` : `${body.dataset.v || ''}|${body.dataset.sel || ''}`;
    return `${unit}|${S.ref.book}.${S.ref.ch}|${what}`;
  }
  /* #903：辞書は上部（保存した探し方・最近）の高さが変わるので、開いた語があれば、その見えていた高さも控える */
  function cardTop(body) {
    const c = body.querySelector('.cmp-inter .cmp-card.is-open');
    return c ? cardRect(c).top - body.getBoundingClientRect().top : null;
  }
  function panelKeepPos() {
    const pane = PN.el && PN.el.querySelector('.cmp-pn-c > .cmp-pane');
    const k = pane && pane.offsetParent !== null ? panelPosKey(pane) : '';
    if (k) PN.pos.set(k.split('|')[0], { k, top: $('.cmp-body', pane).scrollTop, card: cardTop($('.cmp-body', pane)) });
  }
  function panelRestorePos(pane) {
    const was = PN.pos.get(pane.dataset.unit), body = $('.cmp-body', pane);
    if (was && was.k === panelPosKey(pane)) { body.scrollTop = was.top; if (was.card !== null) body.scrollTop += cardTop(body) - was.card; }
    else if (S.selVid) revealSelected(body);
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
    let box = null;
    if (word) box = word.getBoundingClientRect();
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

  /* 「＋ 記録する」の対象：選んでいる語（語カード）。無ければ見ている節（箇所だけの記録 passage）。旧約は節だけ */
  function panelRecTarget() {
    if (!S.ref) return null;
    const t = selectedToken(), book = S.ref.book, ch = Number(S.ref.ch);
    if (t && t.lemma) {
      const c = recCard(t.verseId);
      return { key: `${book}.${ch}:${t.verseId}`, verse: Number(t.verse), short: `<span lang="grc">${esc(t.lemma)}</span>`, vid: t.verseId, label: `<span lang="grc">${esc(t.lemma)}</span> ${ch}:${Number(t.verse)}`, name: `${t.lemma}（${ch}:${Number(t.verse)}）`, row: c ? CD.wordCardPointer(c, S.ref) : null };
    }
    const v = Number(faceVerse());
    if (!Number.isInteger(v) || v < 1) return null;
    return { key: `${book}.${ch}:${v}`, verse: v, short: '', vid: null, label: `${ch}:${v}`, name: `${ch}:${v}`, row: { kind: 'passage', book, chapter: ch, verse: v } };
  }
  const sameRecord = (a, b) => (b.kind === 'word_card' ? CD.sameWordCard(a, b) : CD.sameHighlightRecord(a, b));
  /* 記録に使う語のカード。辞書の面に出ていない語は、その語だけ読む */
  const recCard = (vid) => _dictCards.get(vid) || (PN.card && PN.card.vid === vid ? PN.card : null);
  function needRecCard(vid) { if (!recCard(vid) && PN.cardFor !== vid) loadRecCard(vid); }
  async function loadRecCard(vid) {
    const t = S.byVid.get(vid);
    const g = ++PN.recGen;
    PN.card = null;
    PN.cardFor = vid;
    let card = null;
    try {
      const [senseMap, alias, proper] = await Promise.all([dictData.senseMap(), dictData.alias(), dictData.proper()]);
      await ensureLemmas(CD.lemmaStrongsFor([t], senseMap, alias));
      card = dictCards([t], senseMap, alias, proper)[0] || null;
      if (g !== PN.recGen) return card;
      PN.card = card;
    } catch (_) { /* 語義を読めない間は記録できないまま（語を選び直すとやり直す） */ }
    if (g !== PN.recGen) return card;
    PN.cardFor = '';
    if (PN.card) { syncPanelRec(); syncMemoFab(); }
    return card;
  }
  function syncPanelRec() {
    const box = PN.el && PN.el.querySelector('.cmp-pn-rec');
    if (!box || !S.panel) return;
    const g = panelRecTarget();
    const tgt = PN.el.querySelector('.cmp-pn-tgt');
    /* #887：比較のタブで、送りの行に同じ節が出ているときは節を重ねて出さない（語を選んでいるときは語だけ） */
    const paged = S.panel === 'cmp' ? PN.el.querySelector('.cmp-pn-c .cmp-body.cmp-paged') : null;
    const lab = !g ? '' : paged && Number(paged.dataset.pgv) === g.verse ? g.short : g.label;
    if (tgt.innerHTML !== lab) tgt.innerHTML = lab;
    if (g && g.vid && !g.row) needRecCard(g.vid);
    if (g && PN.rec && PN.rec.key !== g.key) PN.rec = null;   /* 対象が替わったら「取り消す」は終わり（戻ると「記録済み」） */
    const mine = g && PN.rec && collReady() && COLL.items.some((x) => x.id === PN.rec.rows[0].id);
    const done = g && g.row && collReady() && COLL.items.find((x) => sameRecord(x, g.row));
    const btn = (act, text, off) => `<button type="button" class="app-btn app-btn--sm" data-pnrec="${act}"${act !== 'undo' && !done && g ? ` aria-label="${esc(g.name)}を記録する"` : ''}${off ? ' disabled' : ''}>${text}</button>`;
    const h = mine ? `<span class="cmp-pn-ok">記録しました</span>${btn('undo', '取り消す', PN.recBusy)}`
      : done ? btn(g.vid ? 'word' : 'add', RM.doneLabel(COLL.items, done), PN.recBusy)
        : btn(g && g.vid ? 'word' : 'add', '＋ 記録する', PN.recBusy || !g || (collReady() ? !g.row : COLL.state !== 'error'));
    if (box.dataset.h === h) return;
    const had = box.contains(document.activeElement);
    box.dataset.h = h;
    box.innerHTML = h;
    if (had) { const b = box.querySelector('button:not([disabled])'); if (b) b.focus({ preventScroll: true }); }
  }
  async function panelRecAction(act) {
    const A1 = acct(), g = panelRecTarget();
    if (!A1 || !g || PN.recBusy) return;
    if (act === 'word') { openWordRec(g.vid); return; }   /* #876 */
    if (act === 'add') { openPassageRec(g); return; }     /* #883 */
    if (act !== 'undo' || !PN.rec || !recReady()) return;
    PN.recBusy = true;
    await collUndoRows(PN.rec.rows, COLL.key, { quiet: true });
    PN.recBusy = false;
    collRefresh();
  }
  function buildPanelPane(unit) {
    const pane = document.createElement('section');
    pane.className = 'cmp-pane';
    pane.dataset.unit = unit;
    pane.dataset.idx = '1';
    const cmp = unit === 'text' || unit === 'otcmp';
    const head = cmp ? `<header class="cmp-pane-h cmp-text-h cmp-pill-h">${pagerHtml()}${mobileMatBtnHtml(unit, 1)}</header>`
      : '';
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
    const was = S.panel === 'dict' && !S.look;
    LKUI.toHome();   /* #903：結果・組み立てを出していても、押した語の塊へ */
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
      if (s0.shut) { if (!cancel && s0.y - e.clientY > 24) { closeExport(); setPanel(PN.last); } return; }   /* #776：閉じた帯を上へ払うと、最後に見ていたタブで開く */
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
      const rb = e.target.closest('[data-pnrec]');
      if (rb) { panelRecAction(rb.dataset.pnrec); return; }
      if (e.target.closest('[data-act="place"]')) { closeExport(); setPlaceSheet(!S.placeOpen); return; }   /* 閉じている帯の左端の箇所 */
      const b = e.target.closest('[data-pn]');
      if (b) { closeExport(); if (b.dataset.pn === S.panel) closePanel(); else setPanel(b.dataset.pn); return; }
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
    S.selVid = null;
    S.selVerse = v;
    S.selMade = true;
    syncDict({ scroll: false });
    applyHighlights();
    collSyncTarget();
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
    const bodies = [...document.querySelectorAll('.cmp-pane[data-unit="dict"] .cmp-body, .cmp-pane[data-unit="author"] .cmp-body, .cmp-pane[data-unit="cooc"] .cmp-body, .cmp-pane[data-unit="syntax"] .cmp-body, .cmp-pane[data-unit="domains"] .cmp-body')];
    for (const body of bodies) {
      const unit = body.closest('.cmp-pane').dataset.unit;
      if (unit === 'author') { if (body.dataset.v !== String(S.selVerse) || (body.dataset.sel || '') !== (S.selVid || '')) await renderAuthor(body, S.gen); }
      else if (unit === 'cooc') { if (body.dataset.v !== String(S.selVerse) || (body.dataset.sel || '') !== (S.selVid || '')) await renderCooc(body, S.gen); }
      else if (unit === 'syntax') { if (body.dataset.v !== String(S.selVerse) || (body.dataset.sel || '') !== (S.selVid || '')) await renderSyntax(body, S.gen); }
      else if (unit === 'domains') { if (body.dataset.v !== String(S.selVerse) || (body.dataset.sel || '') !== (S.selVid || '')) await renderDomains(body, S.gen); }
      else if (S.ot) continue;
      else if (S.dictVerse !== S.selVerse || !body.querySelector('.cmp-cards') || (isMobile() && S.selVid && !body.querySelector(`.cmp-card[data-vid="${CSS.escape(S.selVid)}"]`))) await renderDict(body, S.gen);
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
      main.querySelectorAll(`.cmp-tr[data-v="${S.selVerse}"], .cmp-vh[data-v="${S.selVerse}"], .cmp-run-v[data-v="${S.selVerse}"], .cmp-na28-i[data-v="${S.selVerse}"]`).forEach((el) => el.classList.add('cmp-vsel'));
      main.querySelectorAll('.cmp-role section.sd-sentence[data-vs]').forEach((sec) => {
        if (Number(sec.dataset.vs) <= S.selVerse && Number(sec.dataset.ve) >= S.selVerse) sec.classList.add('cmp-vsel');
      });
    }
    main.querySelectorAll('.cmp-card').forEach((card) => {
      const open = !!S.selVid && card.dataset.vid === S.selVid;
      card.classList.toggle('is-open', open);
      card.classList.toggle('cmp-sel', open);
      const btn = card.querySelector('.cmp-card-h');
      if (btn) btn.setAttribute('aria-expanded', String(open));
      if (open) { fillGrammar(card); fillUse(card); }
    });
    main.querySelectorAll('.cmp-inter').forEach(arrangeInter);
    main.querySelectorAll('.cmp-acard').forEach((card) => card.classList.toggle('cmp-sel', !!S.selVid && card.dataset.vid === S.selVid));
    /* #616：「1節を選ぶ」の数字ボタンは押下状態を持つ（選択中の節が分かる） */
    main.querySelectorAll('.cmp-vh').forEach((b) => b.setAttribute('aria-pressed', String(S.selMade && Number(b.dataset.v) === S.selVerse)));
    updateWordBars();
    syncMemoFab();    /* #740 */
    syncPanelRec();   /* #776 */
  }
  /* #616：辞書の面の上部（見出しのすぐ下・スクロールしない帯）に、語を閉じる「← 戻る」（#771） */
  function updateWordBars() {
    const t = S.selVid ? S.byVid.get(S.selVid) : null;
    main.querySelectorAll('.cmp-pane[data-unit="dict"] .cmp-wsel').forEach((bar) => {
      if (!t) { bar.hidden = true; bar.innerHTML = ''; return; }
      if (!bar.firstChild) bar.innerHTML = '<button type="button" class="cmp-wsel-x app-btn app-btn--sm" data-act="wsel-close" title="語を閉じて、節の語の一覧に戻る">← 戻る</button>';
      bar.hidden = false;
    });
  }

  /* 面の中のクリック：リーダー部品の既定の動作（StudyPanel を開く等）は捕捉段階で止め、この画面の選択に置き換える */
  main.addEventListener('click', (e) => {
    const pane = e.target.closest('.cmp-pane');
    if (!pane) return;
    if (e.target.closest('.cmp-wsel-x')) { e.stopPropagation(); e.preventDefault(); clearToken(); return; }
    if (e.target.closest('[data-rednote="close"]')) { e.stopPropagation(); e.preventDefault(); redNoteThisLoad = false; main.querySelectorAll('.red-note').forEach((x) => x.remove()); return; }   /* #719 */
    /* #693：旧約の面のタブ［ヘブライ語｜自分の訳文］（#701 で「1節ずつ比較して読む」を足した）と、ヘブライ語の語チップ・詳細を閉じる */
    const ol = e.target.closest('[data-otlane]');
    if (ol) { e.preventDefault(); setOtLane(ol.dataset.otlane); return; }
    const rw = e.target.closest('[data-red-w]');
    if (rw && S.heb && S.heb.data) { e.preventDefault(); if (S.lxxSel) selectLxxWord(null); selectHebWord(S.heb.sel === rw.dataset.redW ? null : rw.dataset.redW); return; }
    const lw = e.target.closest('[data-lxx-w]');   /* #758：七十人訳の語 */
    if (lw) { e.preventDefault(); e.stopPropagation(); if (S.heb && S.heb.sel) selectHebWord(null); selectLxxWord(S.lxxSel === lw.dataset.lxxW ? null : lw.dataset.lxxW); return; }
    if (e.target.closest('[data-lxx-d="close"]')) { e.preventDefault(); e.stopPropagation(); selectLxxWord(null, { focus: true }); return; }
    if (e.target.closest('[data-red="close"]') && S.heb) { e.preventDefault(); selectHebWord(null); return; }
    const rn = e.target.closest('.cmp-range [data-act]');   /* #890：本文の末尾の前後の範囲 */
    if (rn) { e.preventDefault(); e.stopPropagation(); shift(rn.dataset.act === 'next' ? 1 : -1); return; }
    if (e.target.closest('a, select, .cmp-pane-h')) {
      /* #723：比較の前・次の節 */
      const pg = e.target.closest('[data-act="pg-prev"], [data-act="pg-next"]');
      if (pg) { e.preventDefault(); const b2 = $('.cmp-body.cmp-paged', pane); if (b2) pageStep(b2, pg.dataset.act === 'pg-next' ? 1 : -1); return; }
      const x = e.target.closest('[data-act="close"]');
      if (x) { e.preventDefault(); closePane(Number(pane.dataset.idx)); return; }
      if (e.target.closest('[data-act="view"]')) { e.preventDefault(); const to = !viewOpen(); closeTextMenus(); setViewOpen(to); return; }
      if (e.target.closest('[data-act="add-pane"]')) { e.preventDefault(); addPane(); return; }
      /* #682：語の役割で読む（独立レイヤー）への入口と戻り */
      if (e.target.closest('[data-act="role-open"]')) { e.preventDefault(); setRoleLayer(true); return; }
      if (e.target.closest('[data-act="role-back"]')) { e.preventDefault(); setRoleLayer(false); return; }
      /* #869：言語のタブ */
      const lt = e.target.closest('[data-act="ltab"], [data-act="ltab-x"]');
      if (lt) { e.preventDefault(); e.stopPropagation(); if (lt.dataset.act === 'ltab') langTabGo(lt.dataset.k); else langTabClose(lt.dataset.k); return; }
      /* #719：スマホの材料のシートを閉じる（×・背景） */
      if (e.target.closest('[data-act="sheet-close"]')) { e.preventDefault(); closeTextMenus(); return; }
      /* #666：本文の面のタブ［○○を読む｜1節ずつ比較して読む］ */
      const rt = e.target.closest('.cmp-rtab');
      if (rt) { e.preventDefault(); if (!rt.classList.contains('on')) setPaneUnit(Number(pane.dataset.idx), rt.dataset.rtab); return; }
      /* メニューの中身は描き直すので、押したボタンは外れる。文書の「外を押したら閉じる」に届かせない（メニューは開いたまま） */
      if (e.target.closest('.cmp-tmenu [data-act="mats-all-tr"]')) { e.preventDefault(); e.stopPropagation(); toggleAllTranslations(); return; }
      /* #867：シートから取り込みを開く（今開いている書・章が対象） */
      const mi = e.target.closest('.cmp-tmenu [data-act="mats-import"]');
      if (mi) { e.preventDefault(); e.stopPropagation(); openMineMgr(mi); MP.fromMats = MP.open; return; }
      /* #615：インスペクタのタブ・分布のチップ */
      const it = e.target.closest('.cmp-itab');
      if (it) { e.preventDefault(); if (it.classList.contains('on')) return; setInspView(Number(pane.dataset.idx), { tab: it.dataset.itab }); return; }
      const ic = e.target.closest('.cmp-ichip');
      if (ic) { e.preventDefault(); if (ic.classList.contains('on')) return; setInspView(Number(pane.dataset.idx), { tab: 'dist', dist: ic.dataset.idist }); return; }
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
    if (vd) { e.stopPropagation(); e.preventDefault(); naGo(pane, Number(vd.dataset.v)); return; }   /* #726：本文の違いの印 → 1節ずつのその節 */
    const lk = e.target.closest('[data-link]');
    if (lk) { e.stopPropagation(); e.preventDefault(); linkAction(lk); return; }
    const kb = e.target.closest('[data-lk]');
    if (kb) { e.stopPropagation(); e.preventDefault(); LKUI.act(kb); return; }   /* #739：語の詳細の中の「調べる」の入口 */
    const hb = e.target.closest('[data-hl]');
    if (hb) { e.stopPropagation(); e.preventDefault(); hlAction(hb); return; }
    const cb = e.target.closest('[data-coll]');
    if (cb) { e.stopPropagation(); collAction(cb); return; }
    if (e.target.closest('.cmp-coll-form, .cmp-coll-ed, .cmp-coll-copyfb')) { e.stopPropagation(); return; }
    const mb = e.target.closest('[data-mine]');
    if (mb) { e.stopPropagation(); mineAction(mb, mb.closest('.cmp-body')); return; }
    if (e.target.closest('.cmp-mine-ed, .cmp-mine-ctl, .cmp-mine-pend')) { e.stopPropagation(); return; }
    const df = e.target.closest('[data-df]');
    if (df) { e.stopPropagation(); setConfig({ dictFilter: df.dataset.df }, { rerender: 'dict' }); return; }
    const card = e.target.closest('.cmp-card');
    if (card) {
      e.stopPropagation();
      if (e.target.closest('.cmp-card-h')) {
        const body = card.closest('.cmp-inter') && card.closest('.cmp-body');
        const before = body ? cardRect(card).top : 0;
        if (S.selVid === card.dataset.vid) { S.selVid = null; applyHighlights(); }
        else selectToken(card.dataset.vid, { fromDict: true, lane: pane.dataset.unit });
        if (body && card.isConnected) body.scrollTop += cardRect(card).top - before;
      }
      return;
    }
    const acard = e.target.closest('.cmp-acard');
    if (acard) {
      e.stopPropagation();
      if (e.target.closest('.cmp-acard-h')) {
        if (S.selVid === acard.dataset.vid) { S.selVid = null; applyHighlights(); syncDict({ scroll: false }); }
        else selectToken(acard.dataset.vid, { fromDict: true, lane: pane.dataset.unit });
      }
      return;
    }
    const tok = e.target.closest('[data-token-id], [data-seg]');   /* #876：訳文の区間は、対応する先頭の語 */
    if (tok) {
      e.stopPropagation(); e.preventDefault();
      const t = S.byTid.get(String(Number(tok.dataset.tokenId || tok.dataset.seg.split(' ')[0])));
      if (t) selectToken(t.verseId, { lane: pane.dataset.unit, reveal: true });   /* #616：インスペクタを語タブにして該当行を開く */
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
    if (e.target.matches('.cmp-unit')) setPaneUnit(Number(pane.dataset.idx), e.target.value);
    else if (e.target.matches('.cmp-tu')) setPaneUnit(Number(pane.dataset.idx), e.target.value);
    else if (e.target.matches('.cmp-otread-sel')) setOtRead(e.target);
    else if (e.target.matches('.cmp-read-sel')) setRead(e.target);
    else if (e.target.name === 'cmp-read') setRead(e.target);   /* #719：スマホの「読む」のシート */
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
      setConfig({ mats: on }, { rerender: matsKind() });
      refreshSettings();   /* 目安文・列並びの可否・取り込んだ訳の行を写し直す（メニューは開いたまま） */
    }
    else if (e.target.matches('.cmp-mine-view')) { mineViewSel = { key: mineChKey(), view: e.target.value }; mineLaneRefresh(); }
  });
  /* 入力のポップアップ（#708）の中の変更：「自分の訳としてコピーに入れる」の印・確認画面の開始節 */
  function mineChange(t) {
    /* #689：「自分の訳としてコピーに入れる」の印（この端末だけに保存。アカウントへは送らない） */
    if (t.matches('.cmp-mine-ownck')) {
      const label = t.dataset.label || '';
      const on = t.checked;
      if (!label || !ownSet(label, on)) { t.checked = !on; rerenderMine('印を保存できませんでした（このブラウザに保存できません）。'); return; }
      rerenderMine(on ? `「${label}」を記録のコピーに入れます。` : `「${label}」の印を外しました。記録のコピーには入りません。`);
      collRefresh();
      return;
    }
    if (t.matches('.cmp-mine-start') && mineReview) { const n = Math.floor(Number(t.value)); if (n >= 1 && n !== mineReview.start) { mineReview.start = n; rerenderMine(''); } }
  }

  /* 面の表示単位を替える。同じ単位を2面に置かない（別の面で選んだら入れ替わる） */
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
    if (isMobile()) {
      const m = Object.assign({}, cfg.m);
      const anchors = tabAnchors(visibleUnits()[0], unit);
      if (idx === 0) { if (unit === m.lower) m.lower = m.lane; m.lane = unit; }
      else { if (unit === m.lane) m.lane = m.lower; m.lower = unit; }
      if (TEXT_UNITS.includes(unit)) m.text = unit;   /* #666：下部ナビの［本文］で戻るタブ */
      setConfig({ m }, { rerender: 'all', anchors });
      return;
    }
    /* #615（PC）：インスペクタの単位（辞書・分布・集めたもの）はインスペクタのタブで出す。本文ジャンルの単位はインスペクタ以外の面どうしで入れ替える */
    if (INSP_UNITS.includes(unit)) { openInspector(DIST_UNITS.includes(unit) ? { tab: 'dist', dist: unit } : { tab: unit }); return; }
    if (!TEXT_UNITS.includes(unit)) return;
    if (idx === inspIdx()) idx = cfg.panes.findIndex((p) => p !== INSP);
    const panes = visibleUnits().map((u, i) => (cfg.panes[i] === INSP ? INSP : u));
    const anchors = tabAnchors(panes[idx], unit);
    const j = panes.indexOf(unit);
    if (j >= 0 && j !== idx) panes[j] = panes[idx];
    panes[idx] = unit;
    setConfig({ panes }, { rerender: 'all', anchors });
  }
  /* #615：インスペクタを出して、指定のタブ（分布ならチップも）を開く。インスペクタを閉じていたら標準の配置（左＝本文／右＝インスペクタ）に戻す。
     左の本文面は置き換えない */
  function openInspector({ tab, dist } = {}) {
    const insp = { tab: tab || cfg.insp.tab, dist: dist || cfg.insp.dist, distPicked: !!(cfg.insp.distPicked || dist) };
    if (inspIdx() < 0) {
      const lid = cfg.layout === '1' ? '2h' : cfg.layout;
      setConfig({ insp, layout: lid, panes: normalizePanes(cfg.panes, lid) }, { rerender: 'all' });
    } else if (insp.tab !== cfg.insp.tab || insp.dist !== cfg.insp.dist || insp.distPicked !== !!cfg.insp.distPicked) {
      setConfig({ insp });
      replaceInspPane();
    }
    const pane = main.querySelector(`.cmp-pane[data-idx="${inspIdx()}"]`);
    if (pane) pane.scrollIntoView({ block: 'nearest' });
  }
  /* 取り込んだ訳の管理を開く。#708：本文の面の中ではなく、入力のポップアップ（PC は中央、スマホは全画面シート）で開く。
     本文の面・箇所・選択・スクロール位置はそのまま。trigger＝閉じたときにフォーカスを戻す要素（メニューの中のボタンなら、そのメニューの開閉ボタン） */
  function openMineMgr(trigger) {
    let back = trigger || document.activeElement;
    const menu = back && back.closest && back.closest('.cmp-tmenu');
    if (menu) back = menu.parentElement.querySelector('.cmp-tmenu-b') || back;
    const sp = $('#cmp-settings');
    if (sp && !sp.hidden && back && sp.contains(back)) back = settingsBtn() || back;
    closeTextMenus();
    if (sp && !sp.hidden) { sp.hidden = true; const b = settingsBtn(); if (b) b.setAttribute('aria-expanded', 'false'); }
    openMinePop(back);
  }
  /* 面を閉じる（非表示）：残りの単位の順を保って、面の少ない配置へ */
  /* #615：インスペクタを閉じると本文だけの1面（先頭の本文面）。本文面を閉じたときは、残りの面数の配置へ（インスペクタは右側に残る） */
  function closePane(idx) {
    if (S.ot) { setOtColl(false); return; }   /* #720：旧約で閉じられる面は記録の面だけ */
    const prev = {
      layout: cfg.layout, panes: cfg.panes.slice(), insp: Object.assign({}, cfg.insp), wasInsp: idx === inspIdx(),
      /* #664：「取り消す」で選択と本文の位置も戻す */
      selVid: S.selVid, selVerse: S.selVerse, selMade: S.selMade, refKey: S.ref ? `${S.ref.book}.${S.ref.ch}.${S.ref.from}.${S.ref.to}` : '',
      anchors: captureAnchors(),
    };
    S.lastMulti = cfg.layout;
    closePaneNow(idx);
    showUndoToast(prev);
  }
  function closePaneNow(idx) {
    if (idx === inspIdx()) { setConfig({ layout: '1', panes: normalizePanes(cfg.panes, '1') }, { rerender: 'all' }); return; }
    const panes = visibleUnits().map((u, i) => (cfg.panes[i] === INSP ? INSP : u)).filter((_, i) => i !== idx);
    const layout = panes.length >= 3 ? (cfg.layout === '4' ? 'L2R1' : '3h') : panes.length === 2 ? '2h' : '1';
    setConfig({ layout, panes: normalizePanes(panes, layout) }, { rerender: 'all' });
  }
  /* #666：「○○を読む」の選択を替える。タブの名前も変わるので面を組み直す（本文の位置は控えて当て直す。#771：取り込み・管理の入口は記録タブだけ） */
  function setRead(sel) {
    const v = sel.value;
    if (!validRead(v) || v === cfg.read) return;
    setConfig({ read: v, tabs: tabsFrom(cfg.tabs, cfg.mats, v) }, { rerender: 'all' });   /* #869：選んだ言語はタブに加わる */
  }
  /* #666：「訳文をすべて選ぶ」（旧「全訳」の置き換え）。#893：全部選ばれている間は「訳文をすべて外す」。
     対象は一覧の「訳文」の組だけ。原文（ギリシャ語・語順・文の構造）と手元の訳は、選ぶときも外すときも触らない（本人の決定 2026-12-27） */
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
    setConfig({ mats }, { rerender: matsKind() });
    refreshSettings();
  }
  function setLayout(lid) {
    if (!LAYOUTS[lid]) return;
    lid = fitLayout(lid);
    setConfig({ layout: lid, panes: normalizePanes(visibleUnits().map((u, i) => (cfg.panes[i] === INSP ? INSP : u)), lid) }, { rerender: 'all' });
  }

  function setConfig(patch, { rerender, anchors } = {}) {
    cfg = Object.assign({}, cfg, patch);
    saveConfig();
    if (rerender === 'all') {
      /* #664：組み直す前の本文の位置を控え、次の描画世代で当てる。面の配置が変わったので、面を閉じた知らせは消す */
      S.anchors = { gen: S.gen + 1, map: Object.assign({}, anchors || captureAnchors()) };
      hideToast('pane');
      renderBar(); renderLayout();
    }
    else if (rerender) { rerenderUnits(rerender); syncFlowHint(); }
  }
  /* #775：「比較する翻訳」を替えたとき、スマホ幅では比較のタブだけを描き直す（土台の本文の位置を動かさない） */
  const matsKind = () => (isMobile() ? 'cmp' : 'text');
  function rerenderUnits(kind) {
    /* #666：'text'（本文の材料・取り込んだ訳が変わった）は、本文の面の両タブ（read・text）を描き直す */
    const match = (u) => u === kind || (kind === 'cmp' && u === 'text') || (kind === 'text' && TEXT_UNITS.includes(u));
    document.querySelectorAll('.cmp-pane').forEach((pane) => {
      if (match(pane.dataset.unit)) renderUnit(pane.dataset.unit, $('.cmp-body', pane), S.gen);
    });
  }

  /* ───────── 書き出す（#660）─────────
     新しい書き出し方式は作らない。アカウント設定の「データの書き出し」（#601。app/account/account-page.js）のテキスト・Word と同じ処理。
     #771：ここで書き出すのは読み返せる形（メモ・訳文・記録した箇所）だけ。入るものは項目と件数で見せ、入らないものの説明文は置かない。
     「全部の控え」（JSON。語カード・ハイライトを含む機械用）はアカウント設定だけにあり、ここにはそこへの行を1つ置く。
     開いたときに件数を数える（collected.listAll）。数えられないときも、書き出しの操作は止めない（押したときの失敗はその旨を出す） */
  const EXP = { state: 'idle', gen: 0, n: null, msg: '', busy: '' };   /* state：idle｜loading｜ready｜error */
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
    let h = `<button type="button" class="cmp-ibtn cmp-exp-x app-btn app-btn--ghost app-btn--icon" data-act="export-close" aria-label="閉じる" title="閉じる">${ICO('close', 22)}</button>`
      + '<h2 class="cmp-exp-h" id="cmp-export-h">書き出す</h2>';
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
    /* #775：スマホ幅では、記録の面への入口はここだけ（下部ナビの「記録する」を外した） */
    if (isMobile() && !(EXP.state === 'ready' && !items.length) && visibleUnits()[0] !== 'collected') h += '<p class="cmp-exp-act"><button type="button" class="cmp-btn app-btn app-btn--sm" data-exp="coll">記録を開く</button></p>';
    if (EXP.msg) h += `<p class="cmp-exp-msg" role="alert">${esc(EXP.msg)}</p>`;
    h += `<a class="cmp-exp-all app-card" href="${esc(accountHref())}#acct-export-h"><span>全部の控え<small>語カード・ハイライトを含む</small></span><span class="cmp-exp-go">アカウント設定${ICO('next', 18)}</span></a>`;
    return h;
  }
  function renderExport() {
    const p = $('#cmp-export');
    if (p) p.innerHTML = exportHtml();
  }
  const exportBtn = () => (isMobile() ? $('#cmp-mnav [data-pnav="export"]') : bar.querySelector('[data-act="export"]'));   /* #775：スマホ幅は下部ナビの「書き出す」 */
  async function openExport() {
    const p = $('#cmp-export');
    if (!p) return;
    const sp = $('#cmp-settings');
    if (sp && !sp.hidden) { sp.hidden = true; const sb = settingsBtn(); if (sb) sb.setAttribute('aria-expanded', 'false'); }
    EXP.msg = ''; EXP.busy = ''; EXP.n = null; EXP.state = 'loading';
    const g = ++EXP.gen;
    renderExport();
    p.hidden = false;
    const b = exportBtn();
    if (b) b.setAttribute('aria-expanded', 'true');
    const A1 = acct();
    hideToast('coll');   /* #664：保留中の削除を確定してから数える（書き出しに、消したつもりの行を含めない） */
    try {
      if (!A1 || !A1.user()) throw new Error('no user');
      const rows = (await A1.collected.listAll()).filter((x) => !COLL.pendingDel.has(x.id));
      if (g !== EXP.gen) return;
      EXP.n = exportCounts(rows); EXP.state = 'ready';
    } catch (_) {
      if (g !== EXP.gen) return;
      EXP.state = 'error';
    }
    if (!p.hidden) renderExport();
  }
  function closeExport(focus) {
    const p = $('#cmp-export');
    if (!p || p.hidden) return;
    p.hidden = true;
    EXP.gen++;
    const b = exportBtn();
    if (b) { b.setAttribute('aria-expanded', 'false'); if (focus) b.focus(); }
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
  $('#cmp-bar').addEventListener('click', async (e) => {
    const b = e.target.closest('#cmp-export [data-exp]');
    if (!b || b.disabled) return;
    const kind = b.dataset.exp;
    if (kind === 'coll') { closeExport(); openCollected(); return; }
    EXP.busy = kind; EXP.msg = '';
    renderExport();
    try { await runExportKind(kind); } catch (_) { EXP.msg = '書き出せませんでした。接続を確かめて、もう一度押してください。'; }
    EXP.busy = '';
    renderExport();
  });

  /* ───────── 箇所バーの操作 ───────── */
  const bar = $('#cmp-bar');
  function barAct(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'prev' || act === 'next') shift(act === 'next' ? 1 : -1);
    else if (act === 'place') { closeExport(); setPlaceSheet(!S.placeOpen); }   /* #719：スマホの箇所シート */
    else if (act === 'place-close') setPlaceSheet(false);
    else if (act === 'pk-step' || act === 'pk-book' || act === 'pk-ch' || act === 'pk-v' || act === 'pk-go') pkAct(act, b.dataset.v);   /* #725・#808：箇所シート */
    else if (act === 'shelf') { if (isMobile()) setSettingsOpen(false); openShelf(); }   /* #839 */
    else if (act === 'settings') { closeExport(); setSettingsOpen($('#cmp-settings').hidden); }
    else if (act === 'settings-close') { setSettingsOpen(false); const sb = settingsBtn(); if (sb) sb.focus({ preventScroll: true }); }   /* #723：「…」のメニューの×・背景 */
    else if (act === 'm-acct' || act === 'm-about') toggleMenuSub(b);
    else if (act === 'chip-go') chipGo(b.dataset.path);
    else if (act === 'chip-add') chipKeep();   /* #801：「＋ この箇所を残す」 */
    else if (act === 'chip-x') chipRemove(b.dataset.path, true);
    else if (act === 'm-logout') { const A1 = acct(); b.disabled = true; Promise.resolve(A1 && A1.signOut ? A1.signOut('local') : null).catch(() => {}).then(() => location.reload()); }
    else if (act === 'export-close') closeExport(true);
    else if (act === 'look') setLook(b.dataset.look === 'lookup');
    else if (act === 'link-back') linkBackGo();
    else if (act === 'search') goSearch(b);
    else if (act === 'export') { if ($('#cmp-export').hidden) openExport(); else closeExport(true); }
  }
  bar.addEventListener('click', barAct);
  /* #723：ナビの行の左の丸ボタン（戻る・「…」）も同じ処理 */
  if ($('#cmp-dockl')) $('#cmp-dockl').addEventListener('click', barAct);
  if ($('#cmp-look')) $('#cmp-look').addEventListener('click', barAct);   /* #738：本文／調べる */
  if ($('#cmp-lookup')) $('#cmp-lookup').addEventListener('click', barAct);
  bar.addEventListener('change', (e) => {
    const t = e.target;
    if (viewChange(t)) return;
    if (t.id === 'cmp-book') navigate({ book: t.value, ch: 1, from: 1, to: Infinity });
    else if (t.id === 'cmp-ch') navigate({ book: S.ref.book, ch: Number(t.value), from: 1, to: Infinity });
    else if (t.id === 'cmp-vf') { const f = Number(t.value); navigate({ book: S.ref.book, ch: S.ref.ch, from: f, to: Math.max(f, S.ref.to) }); }
    else if (t.id === 'cmp-vt') { const to = Number(t.value); navigate({ book: S.ref.book, ch: S.ref.ch, from: Math.min(S.ref.from, to), to }); }
  });
  /* 見せ方の設定（PC は本文の「表示」、スマホの文字の大きさは「…」のメニュー） */
  function viewChange(t) {
    if (t.id === 'cmp-preset') { if (t.value) setLayout(t.value); }
    else if (t.name === 'cmp-tl') setConfig({ textLayout: t.value }, { rerender: 'text' });
    else if (t.name === 'cmp-fs') { setConfig({ font: Number(t.value) }); applyFont(); }
    else if (t.name === 'cmp-df') setConfig({ dictFilter: t.value }, { rerender: 'dict' });
    else return false;
    return true;
  }
  function applyFont() {
    root.classList.toggle('cmp-fs-0', cfg.font === 0);
    root.classList.toggle('cmp-fs-2', cfg.font === 2);
  }
  /* #660：「書き出す」のパネルは、外を押し始めたときに閉じる（click ではなく pointerdown で見る。書き出しの保存に使う一時リンクの
     click や、パネルの中の描き直しで外れた要素を「外」と取り違えないため） */
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#cmp-export, [data-act="export"], [data-pnav="export"]')) closeExport();
  });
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

  /* 前／次の範囲の行き先（常時テキスト）。前の章の末尾へ戻るときは節数が非同期でしか分からないので「章末」までとする */
  function navDest(dir) {
    if (!S.ref) return '';
    const bk = bookList().find((b) => b.key === S.ref.book);
    const last = S.chapterVerses[S.chapterVerses.length - 1];
    const n = CD.shiftRange(S.ref, dir, last, bk ? bk.chapters : 1);
    if (!n) return '';
    const nm = bk ? bk.name : S.ref.book;
    if (n.fromEnd) return `${nm} ${n.ch}章の終わり`;
    return `${nm} ${n.ch}:${n.from}${n.to !== n.from ? '–' + n.to : ''}`;
  }
  /* #647：箇所名は画面の題（箇所指定）の1か所だけに出す。前／次の行き先は、ボタンの文字にせず、名前（読み上げ）と吹き出しに入れる */
  const navTitle = (dir) => { const t = navDest(dir); return esc((dir < 0 ? '前の範囲' : '次の範囲') + (t ? '（' + t + '）' : '（ありません。この書の' + (dir < 0 ? '初め' : '終わり') + 'です）')); };
  async function shift(dir) {
    const bk = bookList().find((b) => b.key === S.ref.book);
    const last = S.chapterVerses[S.chapterVerses.length - 1];
    const n = CD.shiftRange(S.ref, dir, last, bk ? bk.chapters : 1);
    if (!n) return;
    if (n.fromEnd) {
      const vs = S.ot ? await otVerses(n.book, n.ch) : CD.verseNumbers(await getJson(chapterUrl(n.book, n.ch)));
      const lv = vs[vs.length - 1] || 1;
      const len = -n.from;
      navigate({ book: n.book, ch: n.ch, from: Math.max(1, lv - len + 1), to: lv }, { linkBack: S.linkBack, prune: true });
      return;
    }
    navigate(n, { linkBack: S.linkBack, prune: true });   /* #880：続けて読む移動なので戻り先は足さない。持っている戻り先はそのまま（元の箇所へ戻れる） */
  }

  /* #890：スマホ幅の前後の範囲は、本文の末尾の1か所だけ（箇所シートの中には置かない）。行き先は章と節で出す（書はまたがないので、
     書名は画面の上の箇所名に任せる）。PC は上部バーの‹ ›のまま */
  function appendRangeNav(body) {
    const bk = bookList().find((b) => b.key === S.ref.book);
    const btn = (dir) => {
      const t = navDest(dir);
      const sub = `<span class="cmp-sheet-sub">${esc(t ? t.slice(bk ? bk.name.length : 0).trim() : 'ありません')}</span>`;
      const label = `<span><b>${dir < 0 ? '前の範囲' : '次の範囲'}</b>${sub}</span>`;
      return `<button type="button" class="cmp-sbtn cmp-nav app-btn app-btn--row" data-act="${dir < 0 ? 'prev' : 'next'}" aria-label="${navTitle(dir)}"${t ? '' : ' disabled'}>${dir < 0 ? ICO('prev', 20) + label : label + ICO('next', 20)}</button>`;
    };
    body.insertAdjacentHTML('beforeend', `<nav class="cmp-sheet-nav cmp-range" aria-label="前後の範囲">${btn(-1)}${btn(1)}</nav>`);
  }

  /* ───────── モバイルの下部ナビ（#775：ホーム／読む／書き出す） ───────── */
  function renderMobileNav() {
    const nav = $('#cmp-mnav');
    if (!window.PrepNav) { nav.innerHTML = ''; return; }
    nav.hidden = false;
    nav.innerHTML = window.PrepNav.html({
      current: mobileNavOf(visibleUnits()[0]),
      href: { home: '/prep/home' },
      badge: { export: collInRange().length },
      disabled: {},
    });
  }

  /* ───────── #738：読むの中の切り替え［本文｜調べる］─────────
     調べるは読むの延長で、独立した面ではない。「調べる」側に移っても本文の面は描いたまま下に隠すだけ（visibility）なので、
     箇所・選択中の節と語・材料・スクロールの位置は、戻ったときにそのまま。
     中身は #739 から検索の実行（compare-lookup.js）。PC は箇所バーに置く。スマホ幅は、結果・組み立ての画面だけを辞書タブの中に出す（#903） */
  function lookSegHtml() {
    const b = (id, label) => `<button type="button" class="cmp-look-b${(id === 'lookup') === S.look ? ' on' : ''}" data-act="look" data-look="${id}" aria-pressed="${(id === 'lookup') === S.look}">${label}</button>`;
    return `<div class="cmp-look-seg" role="group" aria-label="本文と調べるの切り替え">${b('read', '本文')}${b('lookup', '調べる')}</div>`;
  }
  /* 読むの面（記録・語の詳細ではない）にいるときだけ切り替えを出す */
  const lookAllowed = () => !gated && !!S.ref && (!isMobile() || panelAllowed());
  function syncLook() {
    const row = $('#cmp-look');
    const panel = $('#cmp-lookup');
    if (!row || !panel) return;
    const ok = lookAllowed();
    const on = ok && S.look;
    row.hidden = true; row.innerHTML = '';   /* スマホ幅の入口は辞書タブの中（#903） */
    const pc = $('#cmp-bar .cmp-look-seg');
    if (pc) pc.outerHTML = lookSegHtml();
    root.classList.toggle('is-look', on && !isMobile());
    if (!on) LKUI.hide();   /* 結果の位置を控えてから隠す */
    panel.hidden = !on;
    if (on) { if (!isMobile()) placeLook(); LKUI.render(); }
    syncMemoFab();   /* #740 */
  }
  /* 切り替えの下から画面の下まで。幅・高さが変わったとき（スマホの文字入力でも起きる）は位置だけを直し、中身は描き直さない */
  function placeLook() { const p = $('#cmp-lookup'); if (p && !p.hidden) p.style.top = `${Math.round(main.getBoundingClientRect().top)}px`; }
  function setLook(on) {
    if (isMobile()) { if (S.look === !!on) return; if (!on) setPanel(null); else if (S.panel === 'dict') renderPanel(); else setPanel('dict'); return; }   /* スマホ幅はパネルの「辞書」の中（#903） */
    if (S.look === !!on) return;
    const focused = document.activeElement && document.activeElement.closest ? document.activeElement.closest('[data-look]') : null;
    S.look = !!on;
    syncLook();
    if (focused) { const b = [...document.querySelectorAll(`[data-look="${focused.dataset.look}"]`)].find((x) => x.offsetParent); if (b) b.focus({ preventScroll: true }); }
  }
  window.addEventListener('resize', () => { if (S.look && !isMobile()) placeLook(); });

  /* ───────── #739：調べる（語から組み立て、節の行で返す）─────────
     描画と操作は compare-lookup.js、照合は lookup-core.js。ここでは、箇所・語の選択・記録・移動だけを渡す。
     結果の節を開くと、元の箇所（箇所・語の選択・本文のタブ）を S.linkBack に控える。戻る操作は既存の「← 戻る」の1つだけ */
  /* 本文の面を1節ずつ（text）か読む（read）にする。描き直しは、このあとの navigate が行う */
  function textUnitTo(unit) {
    if (isMobile()) { cfg = Object.assign({}, cfg, { m: Object.assign({}, cfg.m, { lane: 'read' }) }); }
    else if (!cfg.panes.some((p) => p === unit)) {
      const i = cfg.panes.findIndex((p) => TEXT_UNITS.includes(p));
      if (i >= 0) cfg = Object.assign({}, cfg, { panes: cfg.panes.map((p, k) => (k === i ? unit : p)) });
    }
    saveConfig();
  }
  function lookPlace() {
    const bk = bookList().find((b) => b.key === S.ref.book);
    const ref = S.span || S.ref, name = bk ? bk.name : S.ref.book, label = placeNameOf(ref);
    return { ref: Object.assign({}, ref), seg: Object.assign({}, S.ref), span: S.span ? Object.assign({}, S.span) : null, ch: S.ref.ch, verse: S.selVerse, sel: tokenKeyOf(selectedToken()), key: placePathNow(), label, short: label.slice(name.length + 1), bookName: name };
  }
  const lookBacks = () => { const a = []; for (let b = S.linkBack; b; b = b.prev) a.push(b); return a; };
  const LREC = { key: '', items: [], state: 'idle' };   /* 調べ始めた箇所の章が、いま開いている章と違うときの記録（記録済みの判定だけに使う） */
  const lookRec = (o) => (COLL.key === `${o.ref.book}.${o.ch}` ? COLL : LREC.key === `${o.ref.book}.${o.ch}` ? LREC : null);
  const LKUI = window.CompareLookup.create({
    account: acct, copy: (text) => collCopyWrite('md', { markdown: text }),   /* #752：保存した探し方のアカウント保存、検索式のコピー */
    panel: $('#cmp-lookup'), esc, ICO, getJson, dict: dictData, isOT, offline: isOffline, searchTitle, searchIcon: SEARCH_ICON,
    toast: (t, o) => showToast(t, o), bookName: (k) => { const b = bookList().find((x) => x.key === k); return b ? b.name : k; }, domCredit: domCreditHtml, placeName: placeNameOf, place: lookPlace,
    isMobile, dictOn: () => S.panel === 'dict' && panelAllowed(), flip: renderPanel,   /* #903：スマホ幅の辞書タブ */
    selected: selectedToken, tokenOf: (vid) => S.byVid.get(vid) || null,
    isOn: () => S.look && !!S.ref && lookAllowed(),
    backKeys: () => lookBacks().map((b) => b.key).filter(Boolean),
    enter() { if (!S.look) setLook(true); },
    async open(r, o, snap) {
      /* 結果の節にいるあいだに別の行を開いても、戻り先は調べ始めた箇所のまま */
      const back = lookBacks().find((b) => b.key === o.key)
        || { lk: true, key: o.key, ref: o.seg, span: o.span, label: o.label, sel: o.sel, unit: TEXT_UNITS.find((u) => visibleUnits().includes(u)) || '', prev: S.linkBack, sb: S.searchBack, sh: S.searchHit };
      if (snap && isMobile()) {
        /* #777：「この箇所を読む」は本文を移すだけ（パネルは閉じる）。「← 戻る」で、元の箇所とパネルの状態に戻る。
           戻り先をもう持っているとき（移った先で調べ直した等）は、語・節と本文の位置は最初に離れたときのもの、パネルは今のもの */
        const first = back.view, now = lookViewNow(snap);
        back.view = first ? Object.assign(now, { sel: first.sel, verse: first.verse, at: first.at }) : now;
        back.sel = '';
        lkSnaps.set(back, snap);
      }
      S.roleLayer = false;
      setLook(false);
      textUnitTo(snap ? 'read' : 'text');
      await navigate({ book: r.book, ch: r.ch, from: r.v, to: r.v }, { linkBack: back });
      if (r.hits.length) selectTokenKey(`${r.v}.${r.hits[0].i}`);
    },
    async back(o) {
      setLook(false);
      if (placePathNow() !== o.key) {
        const b = lookBacks().find((x) => x.key === o.key);
        if (!b) return;
        S.linkBack = b;
        await linkBackGo();
      } else if (o.sel && !S.selVid) selectTokenKey(o.sel);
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
      return c.items.some((x) => CD.sameLink(x, row)) ? 'done' : 'ready';
    },
    recordLabel(o, row) { const c = lookRec(o), x = c && c.items.find((y) => CD.sameLink(y, row)); return x ? RM.doneLabel(c.items, x) : ''; },
    /* #883：ポップアップを経由する（起点は調べ始めた箇所の節） */
    record(row, label, o, back) {
      const c = lookRec(o);
      if (!acct() || !c || c.state !== 'ready') return;
      openRec({
        id: `search|${row.citation}`, row, same: (x) => CD.sameLink(x, row), items: () => { const n = lookRec(o); return n && n.state === 'ready' ? n.items : null; },
        name: label, snip: row.citation, from: `${o.bookName} ${o.ch}:${row.verse}の記録へ：${row.body}`,
        made: (memo) => `${label}${memo ? 'とメモ' : ''}を、${o.bookName} ${o.ch}:${row.verse}の記録に加えました。`, back,
      });
    },
  });
  /* 下部ナビの項目を開く。すでにその項目の面なら何もしない */
  function openMobileNav(id) {
    if (id === 'export') { if ($('#cmp-export').hidden) openExport(); else closeExport(true); return; }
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

  /* ───────── 区切りのドラッグ（比率は配置ごとに保存） ───────── */
  main.addEventListener('pointerdown', (e) => {
    const g = e.target.closest('.cmp-gutter');
    if (!g) return;
    e.preventDefault();
    const vertical = g.classList.contains('is-v');
    const k = Number(g.dataset.idx);
    const sz = sizesFor(cfg.layout);
    const arr = (vertical ? sz.cols : sz.rows).slice();
    const rect = main.getBoundingClientRect();
    const total = vertical ? rect.width : rect.height;
    const start = vertical ? e.clientX : e.clientY;
    const a0 = arr[k], b0 = arr[k + 1];
    const sum = arr.reduce((x, y) => x + y, 0);
    g.setPointerCapture(e.pointerId);
    g.classList.add('dragging');
    /* #664：幅が変わると本文の折り返しが変わるので、ドラッグの前の位置を控え、動かすたびに当て直す */
    const anc = captureAnchors();
    const reanchor = () => main.querySelectorAll('.cmp-pane').forEach((pane) => {
      const a = anc[pane.dataset.view === 'mine' ? 'mine' : pane.dataset.unit];
      const body = $('.cmp-body', pane);
      if (a && body) applyAnchor(body, a);
    });
    const move = (ev) => {
      const d = ((vertical ? ev.clientX : ev.clientY) - start) / total * sum;
      const min = 0.08 * sum;
      const a = Math.min(Math.max(a0 + d, min), a0 + b0 - min);
      arr[k] = a; arr[k + 1] = a0 + b0 - a;
      const s = Object.assign({}, sz, vertical ? { cols: arr } : { rows: arr });
      cfg.sizes = Object.assign({}, cfg.sizes, { [cfg.layout]: s });
      if (vertical) main.style.gridTemplateColumns = arr.map((f) => `minmax(0, ${f}fr)`).join(' 6px ');
      else main.style.gridTemplateRows = arr.map((f) => `minmax(0, ${f}fr)`).join(' 6px ');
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
    if (e.key === 'Escape') {   /* 本文の面のメニュー・「表示」パネル・「書き出す」を閉じ、開いたボタンへ戻す */
      if (S.lxxSel && e.target.closest && e.target.closest('.cmp-lxx-d, [data-lxx-w]')) { selectLxxWord(null, { focus: true }); return; }   /* #758 */
      if (S.placeOpen) { setPlaceSheet(false); return; }   /* #719：箇所シート */
      const ep = $('#cmp-export'), epOpen = !!ep && !ep.hidden;
      if (epOpen) closeExport(true);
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
      if (open) { const b = open.parentElement.querySelector('.cmp-tmenu-b'); if (b) b.focus(); }
      else if (S.panel && isMobile() && !menuOpen && !(ep && epOpen) && !(sp && spOpen)) closePanel();   /* #775：シートが開いていれば、先にシートだけを閉じる */
      return;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (S.look) return;   /* #738：「調べる」側では、隠れている本文の語を動かさない */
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
      const pane = main.querySelector(`.cmp-pane[data-unit="${CSS.escape(k.unit)}"]`);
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
      if (w.dataset.tokenId) KB.keep = { tid: w.dataset.tokenId, unit: pane ? pane.dataset.unit : '' };   /* 七十人訳の語は面を描き直さず、詳細へ移る */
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

  /* ───────── 赤版（ヘブライ語本文、#693。本人のアカウントだけ） ─────────
     入口（旧約の面のタブ「ヘブライ語」）は、Account.redEdition.has()（DB の has_red_edition_access()）が true のときだけ出す。
     データは非公開バケットから読む（RLS が印のある利用者だけに許す）。印が無い・判定できない書・アカウントでは何もしない（従来の旧約の面のまま）。
     読めなかったときは「ヘブライ語」のタブに失敗の文を出し、自分の訳文のタブはそのまま使える */
  async function loadHeb(book, ch) {
    const RE = A && A.redEdition;
    if (!RE || !RE.BOOKS[book] || !A.user()) return null;
    if (!(await RE.has())) return null;
    try { return { data: await RE.chapter(book, ch), sel: null }; } catch (e) { return { error: (e && e.code) || 'red_fetch_failed', sel: null }; }
  }
  /* #696：読めなかったとき、どの段で止まったかを添える（ここに来るのは判定が true の本人だけ。ほかのアカウントには何も出さない） */
  const HEB_FAIL_JA = {
    red_fetch_failed: 'データを取得できませんでした',
    red_bad_data: 'データの形を読めませんでした',
  };
  /* #701：タブ［ヘブライ語｜1節ずつ比較して読む｜自分の訳文］。「ヘブライ語」は章をまとめて読む面（#693 のまま）、
     「1節ずつ比較して読む」はヘブライ語と取り込んだ訳を節ごとに並べる面、「自分の訳文」は取り込み・管理の面（#595 のまま） */
  function otLaneTabsHtml(unit) {
    const tab = (id, label, on) => `<button type="button" role="tab" class="cmp-rtab${on ? ' on' : ''}" data-otlane="${id}" aria-selected="${on}">${esc(label)}</button>`;
    if (isMobile()) return mobileMatBtnHtml(unit, 0);   /* #775：新約と同じ［材料 ▾］。箇所は帯の左端。1節ずつはパネルの「比較」 */
    const tabs = `<div class="cmp-rtabs" role="tablist" aria-label="旧約の本文">${tab('read', otReadTabLabel(), unit !== 'otcmp')}${tab('otcmp', TAB2_LABEL, unit === 'otcmp')}</div>`;
    if (unit !== 'otcmp') return `${tabs}<div class="cmp-rctl">${otReadSelectHtml()}</div>`;
    return `${tabs}<div class="cmp-rctl"><button type="button" class="cmp-tmenu-b" aria-haspopup="true" aria-expanded="false" title="比較する翻訳（ヘブライ語・手元の訳）を選ぶ">${otMenuLabelHtml()}</button><div class="cmp-tmenu" role="group" aria-label="比較する翻訳" hidden>${otMenuHtml()}</div></div>`;
  }
  /* #705：タブは2つ。'heb'・'mine' は「読む」のタブでその中身を選ぶ入口（「手元の訳を持ち込む」のボタンなど）として受ける */
  function setOtLane(lane) {
    if (!S.ot || (!['read', 'otcmp', 'heb', 'mine'].includes(lane))) return;
    if (lane === 'heb' && !S.heb) return;   /* #730：ヘブライ語は赤版のアカウントだけ */
    const nextRead = lane === 'heb' || lane === 'mine' ? lane : null;
    const nextLane = lane === 'otcmp' ? 'otcmp' : 'read';
    if (S.otLane === nextLane && (!nextRead || otReadNow() === nextRead)) return;
    S.otLane = nextLane;
    if (nextRead) otReadSave(nextRead);
    renderLayout();
  }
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
    if (!tabs.includes(v)) otTabsSave(tabs.concat(v));   /* #869：選んだものはタブに加わる */
    S.otRead = v;
    try { localStorage.setItem(OT_READ_KEY, JSON.stringify(v)); } catch (_) { /* 静寂 */ }
  }
  /* #730：読むものの既定。赤版のアカウントはヘブライ語、それ以外は口語訳（口語訳を読めない章では自分の訳文）。
     保存済みの選択（compare_ot_read_v1）は尊重する。選んだものが出せないとき（ヘブライ語が無いアカウント・訳の読み込み失敗など）だけ既定へ落とす（保存は書き換えない） */
  const otReadDefault = () => (S.heb ? 'heb' : otTrsNow().includes('JA1955') ? otTrKey('JA1955') : 'mine');
  function otReadNow() {
    const k = S.otRead || otReadLoad();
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
  const otReadTabLabel = () => `${otReadName(otReadNow())}を読む`;
  function otReadSelectHtml() {
    const cur = otReadNow();
    const opt = (k, label) => `<option value="${esc(k)}"${k === cur ? ' selected' : ''}>${esc(label)}</option>`;
    const mine = otLanesNow().all.map((l) => opt('mine:' + l, l)).join('');
    const trs = otTrsNow().map((c) => opt(otTrKey(c), otTrName(otTrKey(c)))).join('');
    return `<select class="cmp-otread-sel app-input app-input--sm" aria-label="読むもの（1つ選ぶ）">${S.heb ? `<optgroup label="原文">${opt('heb', 'ヘブライ語')}</optgroup>` : ''}`
      + (trs ? `<optgroup label="日本語訳">${trs}</optgroup>` : '')
      + `<optgroup label="ギリシャ語訳">${opt(LXX_KEY, LX.LABEL)}</optgroup>`
      + `<optgroup label="手元の訳">${opt('mine', '手元の訳（すべて）')}${mine}</optgroup></select>`;
  }
  /* #719：スマホの「読む」のシート（ラジオ。otReadSelectHtml と同じ選択肢） */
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
    otReadSave(v);
    S.otLane = 'read';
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
      return { heb: !(isObj(d) && d.heb === false), off: isObj(d) && Array.isArray(d.off) ? d.off.filter((x) => typeof x === 'string' && x) : [] };
    } catch (_) { return { heb: true, off: [] }; }
  }
  function otLanesSave(o) {
    try { localStorage.setItem(OT_LANES_KEY, JSON.stringify({ heb: !!o.heb, off: o.off })); return true; } catch (_) { return false; }
  }
  /* 今の章で選べる訳名と、いま出すもの */
  function otLanesNow() {
    const all = mineKnownLabels(mineChapter());
    const o = otLanesLoad();
    const labels = all.filter((l) => !o.off.includes(l));
    /* #730：内蔵の訳（口語訳）。外した印は 'tr:コード' で覚える（既存の保存 { heb, off } の形のまま。保存が無い・古い保存でも口語訳は出る側に入る） */
    const trs = otTrsNow().map(otTrKey).filter((k) => !o.off.includes(k));
    const lxx = !o.off.includes(LXX_KEY);   /* #757：七十人訳も外した印だけを覚える（はじめは出す側） */
    const heb = !!S.heb && (o.heb || (!labels.length && !trs.length && !lxx));   /* 何も残らないときはヘブライ語を出す（白い面にしない）。ヘブライ語は赤版のアカウントだけ */
    return { all, heb, labels, trs, lxx };
  }
  const otLanesCount = (n) => (n.heb ? 1 : 0) + n.trs.length + (n.lxx ? 1 : 0) + n.labels.length;
  function otMenuLabelHtml() {
    const n = otLanesNow();
    return `比較する翻訳<span class="cmp-tmenu-cur">（${otLanesCount(n)}）</span><span aria-hidden="true"> ▾</span>`;
  }
  function otMenuHtml() {
    const n = otLanesNow();
    const box = (k, label, on) => `<label><input type="checkbox" name="cmp-otmat" value="${esc(k)}"${on ? ' checked' : ''}> ${esc(label)}</label>`;
    return `
      <fieldset class="cmp-mats">${matLegendHtml()}
        ${S.heb ? box('heb', 'ヘブライ語', n.heb) : ''}
        ${otTrsNow().length ? `<p class="cmp-mat-g">日本語訳</p>${otTrsNow().map((c) => box(otTrKey(c), otTrName(otTrKey(c)), n.trs.includes(otTrKey(c)))).join('')}` : ''}
        <p class="cmp-mat-g">ギリシャ語訳</p>${box(LXX_KEY, LX.LABEL, n.lxx)}
        <p class="cmp-mat-g">手元の訳</p>
        ${n.all.map((l) => box('mine:' + l, l, n.labels.includes(l))).join('')}
        ${n.all.length ? '' : MINE_NONE}
        ${matsImportHtml()}
      </fieldset>`;
  }
  function otLanesFromMenu(input) {
    const menu = input.closest('.cmp-tmenu');
    const on = new Set([...menu.querySelectorAll('input[name="cmp-otmat"]:checked')].map((x) => x.value));
    if (!on.size) { input.checked = true; return; }   /* 最低1つ */
    const all = otLanesNow().all;
    const trKeys = otTrsNow().map(otTrKey).concat(LXX_KEY);
    const prev = otLanesLoad();
    /* この章に無い訳名の「外した」は残す（別の章で外したものを、ここで戻さない） */
    const off = prev.off.filter((l) => !all.includes(l) && !trKeys.includes(l)).concat(all.filter((l) => !on.has('mine:' + l)), trKeys.filter((k) => !on.has(k)));
    otLanesSave({ heb: S.heb ? on.has('heb') : prev.heb, off });   /* ヘブライ語の箱が無いアカウントでは、保存済みの heb の印は変えない */
    refreshTextMenus();
    const pane = main.querySelector('.cmp-pane[data-unit="otcmp"]');
    if (pane) {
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
  /* #758：七十人訳の語の詳細。置き方はヘブライ語の語の詳細（本文の面の下に残る帯・スマホは下に浮く）と同じ。
     語義の索引と NTSDB の見出しは、語を押したときにだけ取得する。面は描き直さない */
  let lxxSx = null;
  async function lxxDetail(body, { focus = false, reveal = false } = {}) {
    body.querySelectorAll('[data-lxx-w]').forEach((x) => { const on = x.dataset.lxxW === S.lxxSel; if (on || x.classList.contains('on')) x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    const wid = S.lxxSel, L = S.lxx;
    const put = (o) => {
      const old = body.querySelector('.cmp-lxx-d');
      const top = old ? old.scrollTop : 0, had = !!old && old.contains(document.activeElement);
      if (old) old.remove();
      if (!wid || !body.querySelector('[data-lxx-w].on')) return false;
      body.insertAdjacentHTML('beforeend', LX.detailHtml(L, wid, o));
      const el = body.querySelector('.cmp-lxx-d');
      if (!el) return false;
      el.scrollTop = top;
      if (focus || had) el.focus({ preventScroll: true });
      return true;
    };
    const entryOf = (s) => (_lemmaDone.has(s) ? _lemmaDone.get(s) : undefined);
    if (!put({ sx: lxxSx, entryOf })) return;
    focus = false;
    const still = () => S.lxxSel === wid && S.lxx === L && body.isConnected;
    if (!lxxSx) lxxSx = await LX.loadSenseIndex(getJson);
    if (!still()) return;
    if (!lxxSx) { put({ failed: true }); return; }
    const need = LX.describe(LX.findWord(L, wid).w, lxxSx).groups.flatMap((g) => g.strongs || []);
    need.forEach((s) => { if (_lemmaDone.get(s) === null) _lemmaDone.delete(s); });   /* 前に読めなかったものは読み直す */
    await ensureLemmas(need);
    if (still() && put({ sx: lxxSx, entryOf }) && reveal) lxxEnsureVisible(body);   /* 語義が入って帯が高くなった後で確かめる */
  }
  function selectLxxWord(wid, { focus = false } = {}) {
    const prev = S.lxxSel;
    S.lxxSel = wid || null;
    /* #775：スマホ幅では本文とパネルの「比較」が並ぶことがある。手前にある比較の面に出す */
    const body = main.querySelector('.cmp-pane[data-unit="otcmp"] .cmp-body') || main.querySelector('.cmp-pane[data-unit="otread"] .cmp-body');
    if (!body) return;
    lxxDetail(body, { focus: !!wid, reveal: !!wid });
    if (!wid && focus && prev) { const w = body.querySelector(`[data-lxx-w="${CSS.escape(prev)}"]`); if (w) w.focus({ preventScroll: true }); }
    if (wid) lxxEnsureVisible(body);
  }
  /* 押した語が詳細の帯に隠れるときだけ、見える位置まで本文を送る */
  function lxxEnsureVisible(body) {
    const w = body.querySelector('[data-lxx-w].on'), d = body.querySelector('.cmp-lxx-d');
    if (!w || !d) return;
    const sc = w.closest('.cmp-page') || body;
    const over = w.getBoundingClientRect().bottom + 8 - d.getBoundingClientRect().top;
    if (over > 0) sc.scrollTop += over;
  }
  /* #757：七十人訳を通して読む面。並びは日本語訳の節番号。題字と、七十人訳だけにある節も本文の流れの中に出す */
  function renderLxxRead(body, L) {
    if (!L || !L.ok) { body.innerHTML = LX.headHtml(S.ref.book) + failHtml(LX.TEXT.fail); return; }
    const rows = LX.rowsFor(L, S.verses);
    body.innerHTML = LX.headHtml(L.book) + rows.map((r) => `<section class="cmp-verse" data-v="${r.v}"><button type="button" class="cmp-vh" data-v="${r.v}" aria-label="${r.v}節を選ぶ">${r.v}</button><div class="cmp-verse-b">`
      + `${LX.extraHtml(L, r.before, r.v)}<div class="cmp-tr cmp-lxx-row" data-v="${r.v}" data-code="LXX">${LX.mainHtml(L, r)}</div>${LX.extraHtml(L, r.after, r.v)}</div></section>`).join('') + LX.creditHtml(L, rows);
  }
  function renderOtRead(body, lxx) {
    const k = otReadNow();
    if (k === LXX_KEY) { body.classList.add('cmp-textlike'); renderLxxRead(body, lxx); return; }
    const code = k.startsWith('tr:') ? k.slice(3) : '';
    body.classList.add('cmp-textlike');
    if (!code || !S.otTr || !S.otTr[code]) { body.innerHTML = failHtml('この訳の本文を読み込めませんでした。時間をおいて開き直してください。'); return; }
    let h = '';
    for (const v of S.verses) {
      h += `<section class="cmp-verse" data-v="${v}"><button type="button" class="cmp-vh" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button><div class="cmp-verse-b">`
        + `<div class="cmp-tr cmp-ot-tr" data-v="${v}" data-code="${esc(code)}">${otTrCellHtml(code, v)}</div></div></section>`;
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
    const tag = (t) => (multi ? `<span class="cmp-tr-tag" title="${esc(t)}">${esc(t)}</span>` : '');
    const ch = mineChapter();
    const ents = Object.fromEntries(n.labels.map((l) => [l, mineEntry(ch, l)]));
    body.classList.add('cmp-textlike');
    let h = '';
    if (n.heb) {
      if (ok) h += RR.noteHtml(RR.versesIn(d, S.ref.from, S.ref.to));
      else {
        const why = S.heb && HEB_FAIL_JA[S.heb.error];
        h += failHtml(`ヘブライ語本文を読み込めませんでした${why ? `（${why}）` : ''}。時間をおいて開き直してください。ほかの行はそのまま使えます。`);
      }
    }
    if (lxRows) h += LX.headHtml(S.ref.book) + (lxx.ok ? '' : failHtml(`${LX.TEXT.fail}ほかの行はそのまま使えます。`));
    if (!n.all.length) h += '<p class="cmp-note cmp-otcmp-none">この章の手元の訳はまだありません。 ' + MINE_POP_BTN + '</p>';
    for (const v of S.verses) {
      h += `<section class="cmp-verse" data-v="${v}"><button type="button" class="cmp-vh" data-v="${v}" aria-label="${v}節を選ぶ">${v}</button><div class="cmp-verse-b">`;
      if (n.heb) {
        const row = ok ? RR.verseRowHtml(d, v, S.heb.sel) : null;
        const miss = ok ? '（この節のヘブライ語本文はありません）' : '（ヘブライ語本文を読み込めませんでした）';
        h += `<div class="cmp-heb-row" data-v="${v}" data-code="HEB">${tag('ヘブライ語')}${row || `<span class="cmp-missing">${miss}</span>`}</div>`;
      }
      for (const k of n.trs) h += `<div class="cmp-tr cmp-ot-tr" data-v="${v}" data-code="${esc(k.slice(3))}">${tag(otTrName(k))}${otTrCellHtml(k.slice(3), v)}</div>`;
      /* #757：七十人訳だけにある節は、対応節の行のすぐ下（題字は上）に、別の行として置く */
      if (lxRows) {
        const r = lxRows.find((x) => x.v === v) || { v, before: [], main: [], after: [] };
        h += `${LX.extraHtml(lxx, r.before, v)}<div class="cmp-tr cmp-lxx-row" data-v="${v}" data-code="LXX">${tag(LX.tagName(S.ref.book))}${LX.mainHtml(lxx, r)}</div>${LX.extraHtml(lxx, r.after, v)}`;
      }
      for (const l of n.labels) h += `<div class="cmp-tr cmp-mine-t" data-v="${v}" data-code="MINE" data-label="${esc(l)}">${tag(l)}${mineCellHtml(ents[l], v)}</div>`;
      if (n.labels.length) h += mineMemoRows(v);
      h += '</div></section>';
    }
    if (n.heb && ok) h += RR.sourceHtml(d);
    if (lxRows && lxx.ok) h += LX.creditHtml(lxx, lxRows);
    body.innerHTML = h;
    redNotePolicy(body);
  }
  /* #719 段階1：ヘブライ語の本文の上の注記（節番号の決まり・語を押すと出るもの。RedReader.noteHtml）は、スマホ幅では初回だけ。
     初めて出した読み込みの間は出し（「×」で閉じられる）、次に開いたときからは出さない（この端末に残す）。PC 幅は従来どおり */
  const RED_NOTE_KEY = 'prep_hint_rednote_done_v1';
  let redNoteThisLoad = null;   /* null＝未判定、true＝この読み込みでは出す、false＝出さない */
  function redNotePolicy(body) {
    if (!isMobile()) return;
    const notes = body.querySelectorAll('.red-note');
    if (!notes.length) return;
    if (redNoteThisLoad === null) {
      let done = false;
      try { done = localStorage.getItem(RED_NOTE_KEY) === '1'; } catch (_) { /* 静寂 */ }
      redNoteThisLoad = !done;
      if (!done) { try { localStorage.setItem(RED_NOTE_KEY, '1'); } catch (_) { /* 静寂 */ } }
    }
    if (!redNoteThisLoad) { notes.forEach((x) => x.remove()); return; }
    notes.forEach((x) => {
      if (!x.querySelector('[data-rednote]')) x.insertAdjacentHTML('beforeend', `<button type="button" class="cmp-ibtn red-note-x app-btn app-btn--ghost app-btn--icon" data-rednote="close" aria-label="閉じる（次からは出しません）" title="閉じる（次からは出しません）">${ICO('close', 18)}</button>`);
    });
  }
  /* 比較の面の語の選択：チップの印を付け替え、詳細（下に残る帯）を本文の末尾に置き直す（面は描き直さない。スクロール位置を保つ） */
  function hebDetailSync(body) {
    const RR = window.RedReader;
    if (!RR || !S.heb || !S.heb.data) return;
    const sel = S.heb.sel;
    body.querySelectorAll('.red-w[data-red-w]').forEach((b) => { const on = b.dataset.redW === sel; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    const old = body.querySelector('.red-detail:not(.cmp-lxx-d)');   /* 七十人訳の語の詳細（#758）には触らない */
    if (old) old.remove();
    if (!sel) return null;
    body.insertAdjacentHTML('beforeend', RR.detailHtml(S.heb.data, sel));
    return body.querySelector('.red-detail');
  }
  function renderHeb(body) {
    const RR = window.RedReader;
    if (!RR || !S.heb || S.heb.error || !S.heb.data) {
      const why = S.heb && HEB_FAIL_JA[S.heb.error];
      body.innerHTML = failHtml(`ヘブライ語本文を読み込めませんでした${why ? `（${why}）` : ''}。時間をおいて開き直してください。`);
      return;
    }
    const d = S.heb.data;
    const det = S.heb.sel ? RR.detailHtml(d, S.heb.sel) : '';
    body.innerHTML = `<div class="red-view">${RR.textHtml(d, S.ref.from, S.ref.to, S.heb.sel)}${RR.sourceHtml(d)}</div>${det}`;
    redNotePolicy(body);
  }
  function selectHebWord(id) {
    if (!S.heb) return;
    S.heb.sel = id || null;
    const cb = main.querySelector('.cmp-pane[data-unit="otcmp"] .cmp-body');
    if (cb) {
      const det = hebDetailSync(cb);
      main.querySelectorAll('.cmp-pane[data-unit="heb"] .red-w[data-red-w]').forEach((b) => b.classList.toggle('on', b.dataset.redW === S.heb.sel));   /* #775 */
      if (det) det.focus({ preventScroll: true });
      return;
    }
    const body = main.querySelector('.cmp-pane[data-unit="heb"] .cmp-body');
    if (!body) return;
    const top = body.scrollTop;
    renderHeb(body);
    body.scrollTop = top;
    const det = body.querySelector('.red-detail');
    if (det) det.focus({ preventScroll: true });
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
    S.heb = await loadHeb(r.book, r.ch);
    S.otTr = await loadOtTr(r.book, r.ch);   /* #730 */
    S.tokens = [];
    S.chapterVerses = vs;
    S.ref = CD.clampRange(r, vs);
    S.range = [];
    S.verses = vs.filter((v) => v >= S.ref.from && v <= S.ref.to);
    S.byTid = new Map();
    S.byVid = new Map();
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
  function openShelf() {
    const u = window.ShelfLink.url(window.ShelfLink.get(), S.span || S.ref, !S.span && wholeChapterNow());
    if (u) window.open(u, '_blank', 'noopener');
  }
  async function navigateDone(prune) {
    if (gated) return;  /* 読み込みの途中でログアウトした：案内のままにする（#588） */
    /* 箇所URL（#643）：画面の中で箇所を移ると、URL もその箇所のパスに替える（履歴は積まない）。
       章またぎで開いている間は、章またぎのパスのまま。章全体を開いているときは章のみの形（/prep/luk/1） */
    const path = placePathNow();
    /* #695：検索結果から開いている間は、検索結果へ戻る先（?s=）とヒットの語（&w=）を URL に残す（再読み込み・ブラウザの「戻る」でも保つ） */
    /* #739：調べた結果から開いている間は、元の箇所を履歴の項目に持たせる（再読み込みしても戻れる。URL には出さない） */
    pruneBacks(prune);   /* #880 */
    history.replaceState(Object.assign({ ws: 1 }, lookBacks().some((b) => b.lk || b.jump) ? { lkBack: S.linkBack } : null), '', path + searchCtxQuery());
    /* #646：最後に開いた箇所（端末だけ）。ダッシュボードの下部ナビの「本文・語・集めたもの」が、ここへ戻る先に使う */
    try { localStorage.setItem(LAST_PLACE_KEY, path); localStorage.setItem(LAST_PLACE_AT_KEY, String(Date.now())); } catch (_) { /* 静寂 */ }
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
  function showError(msg) {
    panelOff();
    main.innerHTML = `<p class="cmp-empty">${esc(msg)}</p>`;
  }

  MOBILE_Q.addEventListener('change', () => { if (S.ref && !gated) { renderBar(); renderLayout(); } });
  /* #839：アカウント設定で本棚を選び直したら（別のタブ・別の端末）、入口（PC は上部バー、スマホは「…」のメニュー）の有無をそろえる */
  if (window.ShelfLink) window.ShelfLink.link(() => { if (S.ref && !gated) renderBar(); });

  /* 起動：/prep はログインが必要（アカウント基盤の仕様 §6、キュー #588）。#594 から、ログインに加えて
     「学生の申告が有効」か「サブスクが有効」が必要（#665 で「モニター付与が有効」、#667 で「無料トライアル中」を追加。判定は Account.prepAccess() の1か所）。使えないときは本文を読み込まず、
     ご利用プランの案内を出す（解約後も、アカウントの持ち物は /account から書き出せる＝書き出し専用）。
     ログインの確認（Account.init）は箇所の読み込みより先に済ませる。navigateDone が URL を書き換えると、
     ログインから戻ったときの URL の一時的な情報（#access_token=…）が読まれる前に消えてしまうため。
     未ログインなら本文・訳・辞書のデータは読み込まず、ログインの案内だけを出す。ログイン後は ?return= で同じ箇所へ戻る。
     リーダー（本文を読む）と検索はこの画面の外で、ログインなしのまま（ここでは何も変えない）
     箇所は URL のパス（/prep/{書名コード}/{範囲}、#643）から読む。読めないもの・存在しない箇所は、ダッシュボードへ戻る案内にする */
  const place = CD.parsePlacePath(location.pathname, bookList());
  /* #646：ダッシュボードの下部ナビから来たとき（#m=text|word|collected）は、スマホ幅ならその項目の面で開く。
     #719：ダッシュボードの下部ナビから「語」は降ろした。古いリンクの #m=word は本文で開く（語を選んでいないので語の詳細は開かない＝visibleUnits）。
     読むのは起動の1回だけ（箇所URLへの書き換えで消える）。起動時は構成を保存しない（アカウントとの設定同期の前後関係を変えないため）。
     次に構成を変えたときに、ほかの設定と一緒に保存される */
  const navHash = /^#m=(text|word|collected|export|cmp)$/.exec(location.hash);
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
    if (place.ch2 != null) {
      /* 章またぎ：終わりの章に終わりの節があるかを先に確かめ、始めの章から開く */
      const vs2 = isOT(place.book) ? await otVerses(place.book, place.ch2) : CD.verseNumbers(await getJson(chapterUrl(place.book, place.ch2)));
      if (!vs2.length) { showError(isOffline() ? 'オフラインのため、この箇所は開けません。まだ端末に保存されていない箇所です。接続してから開いてください。' : 'この箇所の本文データを読み込めませんでした。'); return; }
      if (!CD.rangeExists({ from: 1, to: place.to2 }, vs2)) { showNotFound(); return; }
      S.span = { book: place.book, ch: place.ch, from: place.from, ch2: place.ch2, to2: place.to2 };
      loadSpanCollected();
      if (history.state && history.state.lkBack && history.state.lkBack.ref) S.linkBack = history.state.lkBack;   /* #880：再読み込みしても戻れる */
      await navigate(spanSegment(place.ch), { keepSpan: true, strict: true });
    } else {
      /* #695：Greekn の検索結果から開いたとき（?s=…）は、元の箇所（箇所バーの「← 戻る」）と検索結果へ戻る先を持ち、ヒットの語を選ぶ */
      const sc = searchCtx;
      const kept = !sc && history.state && history.state.lkBack;   /* #739：調べた結果の節を再読み込みしたとき */
      await navigate(place, kept && kept.ref ? { strict: true, linkBack: kept } : sc ? { strict: true, linkBack: sc.back, searchBack: sc.s, searchHit: sc.w } : { strict: true });
      selectWordFromHash();
      if (sc && sc.w) selectTokenKey(sc.w);
      else if (tokenHash) selectTokenKey(tokenHash[1]);
    }
    /* #738：ホームの「過去の記録を探す」から来たとき（#m=collected）は、PC 幅でもその箇所の記録の面を開く（スマホ幅は起動前に面を決めてある） */
    if (navHash && navHash[1] === 'collected' && !isMobile() && !gated && S.ref) openCollected();
    if (navHash && navHash[1] === 'cmp' && panelAllowed()) setPanel('cmp');   /* #869：はじめの3問の完成画面が「1節ずつの比較」を見せたとき、スマホは比較を開いた形で始める（PC は構成の左の面） */
    if (navHash && navHash[1] === 'export' && !gated && S.ref) openExport();   /* #775：ホームの下部ナビの「書き出す」 */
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
      <p>URL の書名か範囲が、聖書の箇所として読み取れませんでした。範囲は /prep/luk/1-1-2（ルカ 1:1–2）の形で指定します。</p>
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
    if (S.ref && S.ref.ch === c && collReady()) return CD.collectedForRange(COLL.items, seg).length;
    return SPAN.items ? CD.collectedForRange(SPAN.items, seg).length : 0;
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
    S.look = false; root.classList.remove('is-look');
    closeMemo({ focus: false });
    main.querySelectorAll('.cmp-memofab').forEach((b) => b.remove());
    for (const id of ['#cmp-bar', '#cmp-look', '#cmp-lookup', '#cmp-span', '#cmp-mnav', '#cmp-hint', '#cmp-dockl']) { const el = $(id); if (el) { el.innerHTML = ''; el.hidden = true; } }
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
  const FLOW_HINT_TEXT = '語を押すと、意味と次の操作が出ます。気になるものは記録して、最後に書き出せます。';   /* #776：スマホはパネルの辞書と右上の「＋ 記録する」、PC は右の面の語義（どちらも「＋ 記録する」がある）。実挙動に合わせた */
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
  /* #771：取り込みへの案内の帯は撤去した（自分の訳文の取り込みの入口は、記録のタブの1つだけ） */
  function showArrivalHint() {
    if (!S.ref) return;
    flowHint = flowHintDone() ? 'off' : 'wait';
    syncFlowHint();
  }

  /* 検証用の窓口（画面からは使わない） */
  window.__compare = {
    state: S, get config() { return cfg; }, setLayout, selectToken, selectVerse, visibleUnits, orderedMats, readNow,
    /* ジャンルごとの、今の箇所で選べる単位（#603） */
    genres: () => GENRES.map((g) => ({ id: g.id, label: g.label, units: g.units.filter(unitAvailable) })),
    /* #615：インスペクタの面の番号（無ければ -1）と、その中身 */
    inspector: () => ({ idx: inspIdx(), tab: cfg.insp.tab, dist: cfg.insp.dist, unit: inspIdx() >= 0 ? inspUnit() : null }),
  };
})();
