// moreskosh ギリシャ語並列パネル（拡張 v2）— ページに注入するパネル
// Shadow DOM の中に UI を作るので、閲覧中のサイトの CSS とは互いに影響しない。
// 閲覧中のページに触れる処理（節の位置・スクロール・ドックでの押し縮め）は site.js に集めてある。ここでは本文を読まない。
(() => {
  "use strict";
  if (window.__gva2Loaded) return; // 二重注入の防止
  window.__gva2Loaded = true;

  const R = globalThis.GVA2Ref;
  const S = globalThis.GVA2Site;
  const V = globalThis.GVA2View;
  const store = globalThis.GVA2Store.create({ sync: chrome.storage.sync, local: chrome.storage.local }); // メモ・設定の保存先（#569。同期は Chrome の仕組みだけ）
  const { BOOK_ORDER, BOOK_SHORT_JA, BOOK_NAME_JA, CHAPTERS } = R;
  const esc = V.esc;

  const UI_KEY = "gva2_ui";
  // メモ（#568）：{ "LUK.2.7|gloss|yv:1819": "本人の文章" }。#569 から1件＝1項目で chrome.storage.sync（"gva2m|キー"）に置き、同期に載らない分だけ local の gva2_memo に残す（store.js）。キー＝箇所＋表示方法（gloss＝対応表示／greek＝ギリシャ語のみ）＋訳の組（閲覧中サイトの訳。URL から読む）。値は文章だけ
  const MEMO_KEY = "gva2_memo";
  const MEMO_PREFIX = globalThis.GVA2Store.PREFIX;
  // タブを揃える（#572）：パネルで箇所を変えたら、gva2_navreq に箇所だけを書く。対応サイトの他のタブの content script がそれを受けて、自分の URL をそのサイトの形のまま同じ箇所に書き換える
  // （タブの一覧を読む権限は要らない。クリックやスクロールの模倣はしない。ページは再読み込みになる）
  const NAV_KEY = "gva2_navreq";
  const PAGE_ID = Math.random().toString(36).slice(2);
  // 同じ箇所で moreskosh の /prep 比較画面を開く（?ref=BOOK.CH.VERSE）。リンクを開くだけで、送るデータは無い
  const PREP_URL = "https://moreskosh.pages.dev/prep/compare";
  // データの出典（README と同じ文面。根拠は moreskosh の docs/DATA_LICENSE.md §2・§7）
  const CREDIT = "ギリシャ語テキスト：SBL Greek New Testament (SBLGNT)、CC BY 4.0。形態・解析データ：MACULA Greek Linguistic Datasets（© Biblica, Inc.）、CC BY 4.0。語義：NTSDB (New Testament Sense Database), moreSkosh。出典の詳細は moreskosh リポジトリの docs/DATA_LICENSE.md。";
  const PANEL_NAME = "moreskosh ギリシャ語並列パネル";
  const PANEL_W = 400;
  // bible.com の比較への行き先（URL の組み立てとリンクだけ。bible.com の本文は読まない・取得しない）。
  // 版 ID と URL の形は 2026-12-07 に bible.com の実物で確認：/ja/bible/compare/LUK.2.7（固定一覧）、
  // /ja/bible/1820/LUK.2.口語訳?parallel=1819（並行表示）。新改訳第3版（4869）は bible.com の日本語の版一覧にあり、4869/LUK.2.新改訳第3版?parallel=1819 が開くことを確認済み
  const BC_BASE = "https://www.bible.com/ja/bible";
  const BC_VERSIONS = [
    { id: 1819, slug: "新共同訳", name: "新共同訳" },
    { id: 1820, slug: "口語訳", name: "口語訳" },
    { id: 83, slug: "JCB", name: "リビングバイブル" },
    { id: 4869, slug: "新改訳第3版", name: "新改訳第3版" }
  ];
  const BC_DEFAULT_PAR = { a: 1820, b: 1819 };
  const DOCK_MIN = 280;
  // dock＝右端に固定してページ本体を左へ押し縮める（既定）／ false＝ページに重ねて浮かべる。sync＝サイトと節を同期する
  const DEFAULT_UI = { visible: true, collapsed: false, dock: true, dockWidth: 420, sync: true, align: false, hide: false, gloss: true, par: { ...BC_DEFAULT_PAR }, left: null, top: null, ref: { book: "MAT", chapter: 1, verse: 1 } };
  const SITE = S.siteOf(location.hostname);
  const ON_BC = SITE === "yv"; // bible.com の上でだけ、比較への行き先を出す
  let view = "hub";        // 開くたびに選択画面（hub）から始める。read＝単独表示

  let ui = { ...DEFAULT_UI };
  let host = null, els = null;
  let cur = null;          // 表示中の箇所 { book, chapter, verse }
  let curChapter = null;   // 表示中の章のデータ（pickChapter の形）
  let suppressUntil = 0;   // パネルがサイトをスクロールした直後は、サイト側のスクロールを節の同期に使わない
  let syncTimer = null;
  let openWord = null;     // 詳細を出している語 "節:語順"
  let entries = [];        // 訳の行（#564 で保存データから入れる。この版では常に空）
  let lastUrlKey = "";
  let pollTimer = null;
  let showGen = 0;

  const alive = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  let saveTimer = null;
  function saveUi() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { if (alive()) store.saveUi(ui).catch(() => {}); }, 200);
  }

  // ── 章データ（background 経由で取得し、章ごとにメモリに持つ） ──
  const chapterCache = new Map();
  function loadChapter(book, chapter) {
    const key = `${book}.${chapter}`;
    if (!chapterCache.has(key)) {
      const p = chrome.runtime.sendMessage({ type: "gva2:getChapter", book, chapter }).then((res) => {
        if (!res || !res.ok) throw new Error((res && res.error) || "データを読み込めませんでした");
        return res.data;
      });
      p.catch(() => chapterCache.delete(key));
      chapterCache.set(key, p);
    }
    return chapterCache.get(key);
  }

  // ── 見た目 ──
  const CSS = `
:host { all: initial; }
.panel { box-sizing: border-box; position: fixed; z-index: 2147483646; width: ${PANEL_W}px; max-width: calc(100vw - 16px); max-height: calc(100vh - 32px);
  display: flex; flex-direction: column; background: #fff; color: #222; border: 1px solid #d6d3cc; border-radius: 8px;
  box-shadow: 0 6px 24px rgba(0,0,0,.18); font: 14px/1.6 system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif; }
.panel[hidden] { display: none; }
.hd { display: flex; align-items: center; gap: 4px; padding: 6px 8px; border-bottom: 1px solid #e6e3dc; cursor: move; user-select: none; background: #f7f6f2; border-radius: 8px 8px 0 0; }
.panel.is-collapsed .hd { border-bottom: none; border-radius: 8px; }
.hd button { font: inherit; border: 1px solid transparent; background: none; color: #444; border-radius: 4px; cursor: pointer; padding: 0 6px; min-width: 26px; height: 26px; }
.hd button:hover { border-color: #ccc; background: #fff; }
.grip { flex: 1 1 auto; align-self: stretch; min-width: 24px; }
.ttl { flex: 0 1 auto; text-align: left; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pick { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px; border-bottom: 1px solid #e6e3dc; font-size: 13px; }
.pick[hidden] { display: none; }
.pick select, .pick button { font: inherit; font-size: 13px; }
.bd { overflow-y: auto; padding: 4px 10px 12px; flex: 1 1 auto; min-height: 0; }
.panel.is-collapsed .bd, .panel.is-collapsed .pick { display: none; }
.msg { margin: 8px 0; color: #666; font-size: 13px; }
.msg.err { color: #a33; }
.blk { display: grid; grid-template-columns: 2.2em 1fr; gap: 0 6px; padding: 6px 0; border-bottom: 1px solid #eeebe4; }
.vh { font: inherit; font-size: 12px; color: #777; background: none; border: none; border-radius: 4px; cursor: pointer; align-self: start; padding: 2px 0; text-align: right; }
.blk.is-sel .vh { color: #7a4b00; font-weight: 700; background: #fbefd5; }
.blk.is-sel .rows { background: #fdf8ec; }
.rows { display: flex; flex-direction: column; gap: 2px; border-radius: 4px; }
.row { padding: 2px 4px; }
.tag { display: inline-block; font-size: 11px; color: #888; margin-right: 6px; vertical-align: 1px; }
.gk { font-family: "Gentium Plus", "SBL Greek", "Noto Serif", "Times New Roman", serif; font-size: 16px; }
.w { cursor: pointer; border-radius: 3px; }
.w:hover { background: #eef3f8; }
.w.is-open { background: #dbe8f5; outline: 1px solid #9bb8d6; }
.wd { margin: 2px 4px 2px; padding: 3px 6px; font-size: 13px; background: #f3f6f9; border-radius: 4px; }
.wd-line { white-space: nowrap; overflow-x: auto; }
.wd-more { font: inherit; font-size: 11px; color: #1f4f82; border: 1px solid #b9c9db; border-radius: 4px; padding: 0 6px; margin-left: 8px; background: #fff; cursor: pointer; }
.wm { margin-top: 4px; padding-top: 4px; border-top: 1px solid #dde4ec; white-space: normal; }
.wm-h { font-size: 12px; color: #555; }
.wm-note { font-size: 11px; color: #888; margin-left: 6px; }
.wm-list { margin: 2px 0 0; padding-left: 1.6em; }
.wm-list li { margin: 1px 0; line-height: 1.5; }
.wm-def { color: #444; margin-left: 6px; }
.wd .gk { font-size: 14px; }
.wd-w { font-weight: 600; margin-right: 8px; }
.wd-k { font-size: 11px; color: #888; margin: 0 3px 0 8px; }
.miss { color: #999; font-size: 12px; }
.iw { display: inline-flex; flex-direction: column; align-items: flex-start; vertical-align: top; margin: 0 6px 4px 0; }
.iw-g { white-space: nowrap; }
.iw .gl { font-size: 11px; line-height: 1.3; color: #6a6a6a; max-width: 14em; overflow-wrap: anywhere; }
.blk.has-memo .vh::after { content: "✎"; display: block; font-size: 10px; color: #7a4b00; line-height: 1; }
.memo { border-top: 1px solid #e6e3dc; padding: 6px 10px 6px; background: #fff; }
.memo-t { box-sizing: border-box; width: 100%; height: 3.6em; resize: vertical; font: inherit; font-size: 13px; line-height: 1.5; padding: 4px 6px; border: 1px solid #ccc; border-radius: 4px; color: #222; background: #fffefb; }
.memo-t:focus { outline: 2px solid #9bb8d6; border-color: #9bb8d6; }
.memo-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 3px; font-size: 12px; color: #555; }
.memo-tools button { font: inherit; font-size: 12px; color: #1f4f82; border: 1px solid #b9c9db; border-radius: 4px; padding: 0 8px; background: #fff; cursor: pointer; }
.memo-tools button:hover { background: #eef3f8; }
.memo-tools button[aria-pressed="true"] { background: #e3edf7; }
.memo-others { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 3px; font-size: 12px; color: #555; }
.memo-others[hidden] { display: none; }
.memo-q { margin-top: 3px; font-size: 12px; color: #8a3b00; }
.memo-q[hidden] { display: none; }
.memo-others button { font: inherit; font-size: 12px; color: #7a4b00; border: 1px solid #e2c88f; border-radius: 4px; padding: 0 8px; background: #fdf8ec; cursor: pointer; }
.panel.is-collapsed .memo { display: none; }
.ft { border-top: 1px solid #e6e3dc; padding: 6px 10px 8px; background: #faf9f6; border-radius: 0 0 8px 8px; }
.panel.is-collapsed .ft { display: none; }
.open-prep { display: inline-block; font: inherit; font-size: 13px; color: #1f4f82; text-decoration: none; border: 1px solid #b9c9db; border-radius: 4px; padding: 1px 10px; background: #fff; }
.open-prep:hover { background: #eef3f8; }
.credit { margin: 6px 0 0; font-size: 11px; line-height: 1.5; color: #777; }
.hd button[aria-pressed="true"] { background: #e3edf7; border-color: #9bb8d6; color: #1f4f82; }
.hd button[hidden] { display: none; }
.dock-handle { display: none; position: absolute; left: -4px; top: 0; bottom: 0; width: 8px; cursor: ew-resize; z-index: 2; touch-action: none; }
.dock-handle:hover, .dock-handle.dragging { background: rgba(31, 79, 130, .28); }
.panel.docked { top: 0; right: 0; left: auto; height: 100vh; max-height: none; max-width: none; border-width: 0 0 0 1px; border-radius: 0; box-shadow: -2px 0 8px rgba(0,0,0,.08); }
.panel.docked .dock-handle { display: block; }
.panel.docked .hd, .panel.docked .ft { border-radius: 0; }
.panel.docked .hd { cursor: default; }
.nav { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 8px; border-bottom: 1px solid #e6e3dc; font-size: 13px; }
.nav button[hidden], .dest[hidden] { display: none; }
.nav button[aria-pressed="true"], .dest[aria-pressed="true"] { background: #e3edf7; border-color: #9bb8d6; }
.nav button, .nav a { font: inherit; font-size: 13px; color: #1f4f82; text-decoration: none; border: 1px solid #b9c9db; border-radius: 4px; padding: 1px 10px; background: #fff; cursor: pointer; }
.nav button:hover, .nav a:hover { background: #eef3f8; }
.hub { display: none; overflow-y: auto; padding: 8px 10px 12px; flex: 1 1 auto; min-height: 0; }
.panel.is-hub .hub { display: block; }
.panel.is-hub .bd, .panel.is-hub .nav, .panel.is-hub .open-prep { display: none; }
.panel:not(.is-hub) .hub { display: none; }
.panel.is-hub [data-act="prev"], .panel.is-hub [data-act="next"] { display: none; }
.hub-ref { margin: 0 0 2px; font-weight: 600; }
.hub-note { margin: 0 0 8px; font-size: 12px; color: #777; }
.dest { display: block; box-sizing: border-box; width: 100%; text-align: left; font: inherit; color: #1f4f82; text-decoration: none; border: 1px solid #b9c9db; border-radius: 6px; padding: 6px 10px; margin: 0 0 6px; background: #fff; cursor: pointer; }
.dest:hover { background: #eef3f8; }
.dest small { display: block; font-size: 11px; color: #777; margin-top: 1px; }
.par { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin: -2px 0 8px; font-size: 12px; color: #555; }
.par select { font: inherit; font-size: 12px; }
`;

  function refTitle(ref) { return `${BOOK_SHORT_JA[ref.book] || ref.book} ${ref.chapter}:${ref.verse}`; }

  function buildUi() {
    const panel = document.createElement("div");
    panel.className = "panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", PANEL_NAME);
    panel.innerHTML = `
<div class="dock-handle" title="ドラッグで幅を変える" aria-hidden="true"></div>
<div class="hd">
  <button type="button" class="ttl" data-act="pick" aria-haspopup="true" aria-expanded="false" title="書・章・節を選ぶ">…</button>
  <span class="grip" aria-hidden="true" title="${PANEL_NAME}"></span>
  <button type="button" data-act="prev" aria-label="前の節" title="前の節">◀</button>
  <button type="button" data-act="next" aria-label="次の節" title="次の節">▶</button>
  <button type="button" data-act="sync" aria-pressed="true" title="サイトの節と同期（読んでいる節・クリックした節にパネルが追従し、パネルで選んだ節へサイトがスクロールする）" aria-label="サイトの節と同期">⇄</button>
  <button type="button" data-act="gloss" aria-pressed="true" title="語の下に日本語グロスを添える（対応表示）。切ると、ギリシャ語だけの表示" aria-label="対応表示">あ</button>
  <button type="button" data-act="dock" aria-label="右に固定" title="右に固定してページを左へ押し縮める">◧</button>
  <button type="button" data-act="collapse" aria-label="折りたたむ" title="折りたたむ">–</button>
  <button type="button" data-act="close" aria-label="閉じる" title="閉じる（Alt+Shift+G で再表示）">✕</button>
</div>
<div class="nav">
  <button type="button" data-act="hub" title="選択画面に戻る">← 選択</button>
  <button type="button" data-act="hide" aria-pressed="false" title="サイトのメニュー・広告・バナー・フッターを隠す（本文は隠さない。OFFで元に戻る）">メニュー・広告を隠す：<span class="hd-st">OFF</span></button>
  <button type="button" data-act="align" aria-pressed="false" title="ONの間、パネルで箇所を変えると、開いている対応サイトの他のタブも同じ箇所へ移動する（各タブの訳は変わらない）">タブを揃える：<span class="al-st">OFF</span></button>${ON_BC ? `
  <a data-link="verse" target="_blank" rel="noopener noreferrer" title="bible.com の節の比較を新しいタブで開く">1節で比較</a>
  <a data-link="par" target="_blank" rel="noopener noreferrer" title="bible.com の並行表示を新しいタブで開く">章を並べて比較</a>` : ""}
</div>
<div class="pick" hidden>
  <select class="p-book" aria-label="書">${BOOK_ORDER.map((b) => `<option value="${b}">${esc(BOOK_NAME_JA[b])}</option>`).join("")}</select>
  <select class="p-ch" aria-label="章"></select><span>章</span>
  <select class="p-v" aria-label="節"></select><span>節</span>
  <button type="button" data-act="go">移動</button>
</div>
<div class="hub">
  <p class="hub-ref"></p>
  <p class="hub-note">箇所はページの URL から自動で読み込みます。下の選択でも変えられます。</p>
  <button type="button" class="dest" data-act="read">単独表示<small>この箇所のギリシャ語をパネルで読む</small></button>${ON_BC ? `
  <a class="dest" data-link="verse" target="_blank" rel="noopener noreferrer">1節で比較<small>bible.com の固定の比較一覧を開きます（訳は選べません）</small></a>
  <a class="dest" data-link="par" target="_blank" rel="noopener noreferrer">章を並べて比較<small>bible.com の並行表示を開きます（章全体・下で訳を選ぶ）</small></a>
  <div class="par"><select class="par-a" aria-label="左の訳">${BC_VERSIONS.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select> と <select class="par-b" aria-label="右の訳">${BC_VERSIONS.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select></div>` : ""}
  <button type="button" class="dest" data-act="align" aria-pressed="false">タブを揃える：<span class="al-st">OFF</span><small>ONの間、パネルで箇所を変えると、開いている bible.com・PRS・BibleGateway の他のタブも同じ箇所へ移動します（各タブの訳は変わらず、ページは読み込み直しになります）</small></button>
  <button type="button" class="dest" data-act="hide" aria-pressed="false">メニュー・広告を隠す：<span class="hd-st">OFF</span><small>ONの間、サイトのメニュー・広告・バナー・フッターを非表示にします（本文は隠しません。OFFで元に戻ります）。</small></button>
  <a class="dest" data-link="prep" href="${PREP_URL}" target="_blank" rel="noopener noreferrer">/prep で開く<small>この箇所で moreskosh の比較画面を開きます</small></a>
</div>
<div class="bd" tabindex="-1"></div>
<div class="memo">
  <div class="mine-h"><label for="gva2-memo-t"><b>メモ</b> <span class="memo-ref"></span></label><span class="memo-st mine-st" role="status"></span></div>
  <textarea id="gva2-memo-t" class="memo-t" rows="2" placeholder="この節のメモ（Chrome の同期で保存。サイトには送りません）" spellcheck="false"></textarea>
  <div class="memo-others" hidden></div>
  <div class="memo-q" role="status" hidden></div>
  <div class="memo-tools"><span class="memo-combo"></span><button type="button" data-act="memo-copy" title="メモの一覧をテキストでコピー">一覧をコピー</button><button type="button" data-act="memo-dl" title="メモの一覧をテキストファイルで保存">一覧を保存</button></div>
</div>
<div class="ft">
  <a class="open-prep" href="${PREP_URL}" target="_blank" rel="noopener noreferrer">/prep で開く</a>
  <p class="credit">${esc(CREDIT)}</p>
</div>`;
    return panel;
  }

  function q(sel) { return host.shadowRoot.querySelector(sel); }

  function mount() {
    if (host) return;
    host = document.createElement("div");
    host.id = "gva2-root";
    const shadow = host.attachShadow({ mode: "open" });
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      shadow.adoptedStyleSheets = [sheet];
    } catch (e) {
      const style = document.createElement("style");
      style.textContent = CSS;
      shadow.append(style);
    }
    shadow.append(buildUi());
    document.documentElement.append(host);
    els = { memoT: q(".memo-t"), memoRef: q(".memo-ref"), memoSt: q(".memo-st"), memoOthers: q(".memo-others"), memoQ: q(".memo-q"), memoCombo: q(".memo-combo"), hubRef: q(".hub-ref"), parA: q(".par-a"), parB: q(".par-b"), handle: q(".dock-handle"), prep: q(".open-prep"), panel: q(".panel"), ttl: q(".ttl"), pick: q(".pick"), pBook: q(".p-book"), pCh: q(".p-ch"), pV: q(".p-v"), bd: q(".bd") };
    // サイト側のショートカットキーが、パネル操作中に反応しないようにする
    ["keydown", "keyup", "keypress"].forEach((t) => host.addEventListener(t, (e) => e.stopPropagation()));
    els.panel.addEventListener("click", onClick);
    els.panel.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.closest(".w")) { e.preventDefault(); onWord(e.target.closest(".w")); } });
    els.pBook.addEventListener("change", () => fillPicker(els.pBook.value, 1, 1));
    els.pCh.addEventListener("change", () => fillPicker(els.pBook.value, Number(els.pCh.value), 1));
    els.memoT.addEventListener("input", onMemoInput);
    els.memoT.addEventListener("blur", () => flushMemo());
    if (els.parA) {
      els.parA.addEventListener("change", () => setPar("a", Number(els.parA.value)));
      els.parB.addEventListener("change", () => setPar("b", Number(els.parB.value)));
    }
    setupDrag();
    setupDockResize();
    window.addEventListener("resize", onResize);
    window.addEventListener("pagehide", () => { flushMemo(); });
    applyUi();
  }

  // ── 位置・開閉 ──
  function applyPos() {
    if (!els || ui.dock) return { left: ui.left, top: ui.top }; // 右に固定しているときは位置を持たない
    const w = els.panel.offsetWidth || PANEL_W;
    const h = els.panel.offsetHeight || 40;
    let left = ui.left == null ? window.innerWidth - w - 16 : ui.left;
    let top = ui.top == null ? 16 : ui.top;
    left = Math.max(8, Math.min(left, window.innerWidth - Math.min(w, 120)));
    top = Math.max(8, Math.min(top, window.innerHeight - h - 8)); // 下端（「/prep で開く」と出典）が画面の外に出ないようにする
    els.panel.style.left = `${left}px`;
    els.panel.style.top = `${top}px`;
    return { left, top };
  }
  const maxDock = () => Math.max(DOCK_MIN, Math.floor(window.innerWidth * 0.7));
  function applyUi() {
    const docked = !!ui.dock;
    els.panel.hidden = !ui.visible;
    els.panel.classList.toggle("docked", docked);
    els.panel.classList.toggle("is-collapsed", !docked && !!ui.collapsed);
    const cb = els.panel.querySelector('[data-act="collapse"]');
    cb.hidden = docked; // 右に固定しているときは折りたたまない
    cb.textContent = ui.collapsed ? "+" : "–";
    cb.setAttribute("aria-label", ui.collapsed ? "広げる" : "折りたたむ");
    cb.title = cb.getAttribute("aria-label");
    const db = els.panel.querySelector('[data-act="dock"]');
    db.textContent = docked ? "❐" : "◧";
    db.title = docked ? "フローティング表示に戻す（ページに重ねて浮かべる）" : "右に固定してページを左へ押し縮める";
    db.setAttribute("aria-label", db.title);
    db.setAttribute("aria-pressed", String(docked));
    els.panel.querySelectorAll('[data-act="align"]').forEach((b) => { b.setAttribute("aria-pressed", String(!!ui.align)); const st = b.querySelector(".al-st"); if (st) st.textContent = ui.align ? "ON" : "OFF"; });
    els.panel.querySelectorAll('[data-act="hide"]').forEach((b) => {
      b.hidden = !SITE; // 隠す対象があるのは対応サイトだけ
      b.setAttribute("aria-pressed", String(!!ui.hide));
      const st = b.querySelector(".hd-st"); if (st) st.textContent = ui.hide ? "ON" : "OFF";
    });
    const gb = els.panel.querySelector('[data-act="gloss"]');
    gb.setAttribute("aria-pressed", String(!!ui.gloss));
    const sb = els.panel.querySelector('[data-act="sync"]');
    sb.hidden = !SITE; // 対応サイト（PRS／YouVersion／BibleGateway）の上でだけ節を同期できる
    sb.setAttribute("aria-pressed", String(!!ui.sync));
    if (docked) {
      ui.dockWidth = Math.min(Math.max(DOCK_MIN, Number(ui.dockWidth) || 420), maxDock());
      els.panel.style.width = `${ui.dockWidth}px`;
      els.panel.style.left = "";
      els.panel.style.top = "";
      if (ui.visible) S.squeeze(ui.dockWidth); else S.unsqueeze();
    } else {
      S.unsqueeze();
      els.panel.style.width = "";
      if (ui.visible) applyPos();
    }
  }
  function onResize() { if (els && ui.visible) { if (ui.dock) applyUi(); else applyPos(); } }
  function setupDockResize() {
    els.handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      els.handle.setPointerCapture(e.pointerId);
      els.handle.classList.add("dragging");
      const move = (ev) => {
        ui.dockWidth = Math.min(Math.max(DOCK_MIN, window.innerWidth - ev.clientX), maxDock());
        els.panel.style.width = `${ui.dockWidth}px`;
        S.squeeze(ui.dockWidth);
      };
      const up = () => {
        els.handle.classList.remove("dragging");
        els.handle.removeEventListener("pointermove", move);
        els.handle.removeEventListener("pointerup", up);
        els.handle.removeEventListener("pointercancel", up);
        saveUi();
      };
      els.handle.addEventListener("pointermove", move);
      els.handle.addEventListener("pointerup", up);
      els.handle.addEventListener("pointercancel", up);
    });
  }
  function setupDrag() {
    const hd = els.panel.querySelector(".hd");
    let start = null;
    hd.addEventListener("pointerdown", (e) => {
      if (ui.dock || e.button !== 0 || e.target.closest("button")) return;
      const r = els.panel.getBoundingClientRect();
      start = { x: e.clientX, y: e.clientY, left: r.left, top: r.top };
      hd.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    hd.addEventListener("pointermove", (e) => {
      if (!start) return;
      ui.left = start.left + e.clientX - start.x;
      ui.top = start.top + e.clientY - start.y;
      const p = applyPos();
      ui.left = p.left; ui.top = p.top; // 画面内に収めた位置を記憶する
    });
    const end = () => { if (start) { start = null; saveUi(); } };
    hd.addEventListener("pointerup", end);
    hd.addEventListener("pointercancel", end);
  }
  function setVisible(v) {
    ui.visible = v;
    if (v) view = "hub"; // 前回どの画面で閉じたかは問わず、開く時は選択画面から
    if (v && !host) mount();
    if (els) { applyUi(); applyView(); }
    if (v) { startPolling(); startSync(); checkUrl(true); if (!cur) showRef(ui.ref.book, ui.ref.chapter, ui.ref.verse); }
    else { stopPolling(); stopSync(); }
    saveUi();
  }

  // ── 表示 ──
  function setMessage(text, err) {
    els.bd.innerHTML = `<p class="msg${err ? " err" : ""}" role="${err ? "alert" : "status"}">${esc(text)}</p>`;
  }
  // 箇所を表示する。章が同じなら描き直さず、節の選択（ハイライトとパネル内のスクロール）だけを動かす。
  // toSite＝パネルで選んだ節へサイトもスクロールする（サイトの URL・スクロール由来のときは false）
  async function showRef(book, chapter, verse, { toSite = false, align = toSite } = {}) {
    if (!CHAPTERS[book] || chapter < 1 || chapter > CHAPTERS[book]) return;
    if (cur && curChapter && cur.book === book && cur.chapter === chapter && curChapter.verses.includes(verse)) {
      setCurrent(verse, { toSite, align });
      return;
    }
    const gen = ++showGen;
    const prevKey = cur ? `${cur.book}.${cur.chapter}` : "";
    cur = { book, chapter, verse };
    ui.ref = { ...cur };
    saveUi();
    els.ttl.textContent = refTitle(cur);
    syncLinks();
    if (prevKey !== `${book}.${chapter}`) { curChapter = null; openWord = null; setMessage("読み込み中…"); }
    try {
      const ch = await loadChapter(book, chapter);
      if (gen !== showGen) return;
      curChapter = ch;
      // 範囲外の節は、章の最初／最後の節に寄せる
      const v = ch.verses.includes(verse) ? verse : (verse > ch.verses[ch.verses.length - 1] ? ch.verses[ch.verses.length - 1] : ch.verses[0]);
      render();
      setCurrent(v, { toSite, align });
      if (!els.pick.hidden) fillPicker(cur.book, cur.chapter, cur.verse);
      syncLinks();
      applyPos();
    } catch (e) {
      if (gen !== showGen) return;
      curChapter = null;
      setMessage(`${refTitle(cur)} のギリシャ語本文を取得できませんでした（${String((e && e.message) || e)}）。接続を確かめて、もう一度開いてください。`, true);
    }
  }
  const refKeyOf = (c) => `${c.book}.${c.chapter}.${c.verse}`; // 節のキー "LUK.2.3"

  // ── メモ（節ごと。表示方法・訳の組ごとに別のメモ。保存先は chrome.storage.sync、載らない分は local の gva2_memo） ──
  const MODE_LABEL = { gloss: "対応表示", greek: "ギリシャ語のみ" };
  const SITE_LABEL = { yv: "bible.com", prs: "PRS", bg: "BibleGateway" };
  const modeNow = () => (ui.gloss ? "gloss" : "greek");
  const pairNow = () => R.pageVersion(location.href);
  function pairLabel(p) { const m = String(p).match(/^(\w+):(.+)$/); return m ? `${SITE_LABEL[m[1]] || m[1]} ${m[2]}` : "訳の指定なし"; }
  function comboLabel(key) { const [, m, p] = key.split("|"); return `${MODE_LABEL[m] || m}・${pairLabel(p)}`; }
  let memoData = {};
  let memoKey = "";          // 入力欄が今対応しているキー
  let memoOverride = null;   // 別の組み合わせのメモを開いているときのキー
  let memoTimer = null, memoDirty = false, memoChain = Promise.resolve();
  const memoCurKey = () => (cur ? `${refKeyOf(cur)}|${modeNow()}|${pairNow()}` : "");
  const memoWantKey = () => memoOverride || memoCurKey();
  function memoStatus(t) { if (els) els.memoSt.textContent = t; }
  function quotaText(u) {
    const kb = (n) => Math.round(n / 1024);
    const parts = [];
    if (u.overflow > 0) parts.push(`同期に載らず、この端末だけにあるメモ：${u.overflow}件`);
    if (u.ratio >= 0.8 || u.items >= 400) parts.push(`同期の使用量：${kb(u.used)}KB／約${kb(u.total)}KB${u.ratio >= 0.95 ? "（上限です。これ以上は同期に載りません）" : "（上限に近づいています）"}`);
    return parts.join("　");
  }
  async function refreshQuota() {
    if (!els || !alive()) return;
    try { const t = quotaText(await store.usage()); els.memoQ.textContent = t; els.memoQ.hidden = !t; } catch (e) { /* 使用量が読めないときは出さない */ }
  }
  const WHERE_NOTE = { item: "このメモは1件の上限（約8KB）を超えるため", total: "同期の容量の上限のため", items: "同期の項目数の上限のため", error: "同期に書けなかったため" };
  function writeMemo(key, text) {
    memoChain = memoChain.then(async () => {
      if (!alive()) return;
      const r = await store.saveMemo(key, text);
      if (text) memoData[key] = text; else delete memoData[key];
      applyMemoMarks();
      renderMemoOthers();
      if (key === memoKey) memoStatus(r.where === "local" ? `${WHERE_NOTE[r.reason] || "同期に載せられないため"}、同期せず、この端末だけに保存しました` : "保存しました");
      refreshQuota();
    }).catch(() => memoStatus("保存できませんでした"));
  }
  function flushMemo() {
    clearTimeout(memoTimer); memoTimer = null;
    if (memoDirty && memoKey) { memoDirty = false; writeMemo(memoKey, els.memoT.value); }
  }
  function onMemoInput() {
    if (!memoKey) return;
    memoDirty = true; memoStatus("…");
    clearTimeout(memoTimer); memoTimer = setTimeout(flushMemo, 500);
  }
  function refreshMemo() {
    if (!els || !cur) return;
    const key = memoWantKey();
    if (key === memoKey) return;
    flushMemo();
    memoKey = key;
    els.memoT.value = memoData[key] || "";
    els.memoRef.textContent = refTitle(cur);
    els.memoCombo.textContent = comboLabel(key);
    memoStatus("");
    renderMemoOthers();
  }
  // この節の、別の組み合わせのメモ（あれば）を、押すと開ける形で並べる
  function renderMemoOthers() {
    if (!els || !cur) return;
    const prefix = `${refKeyOf(cur)}|`;
    const others = Object.keys(memoData).filter((k) => k.startsWith(prefix) && k !== memoKey);
    const box = els.memoOthers;
    if (!others.length && !memoOverride) { box.hidden = true; box.innerHTML = ""; return; }
    box.hidden = false;
    box.innerHTML = (memoOverride ? '<button type="button" data-act="memo-back">← 今の組み合わせのメモ</button>' : "")
      + (others.length ? `<span>この節の別のメモ：</span>${others.map((k) => `<button type="button" data-act="memo-open" data-key="${esc(k)}">${esc(comboLabel(k))}</button>`).join("")}` : "");
  }
  function applyMemoMarks() {
    if (!els || !cur) return;
    els.bd.querySelectorAll(".blk").forEach((b) => {
      const pre = `${cur.book}.${cur.chapter}.${b.dataset.v}|`;
      b.classList.toggle("has-memo", Object.keys(memoData).some((k) => k.startsWith(pre) && memoData[k]));
    });
  }
  function memoExportText() {
    const bi = (b) => BOOK_ORDER.indexOf(b);
    const rows = Object.keys(memoData).filter((k) => memoData[k]).map((k) => { const [ref, m, p] = k.split("|"); const [b, c, v] = ref.split("."); return { k, b, c: Number(c), v: Number(v), m, p }; })
      .sort((x, y) => bi(x.b) - bi(y.b) || x.c - y.c || x.v - y.v || x.k.localeCompare(y.k));
    const d = new Date(); const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const body = rows.map((r) => `${BOOK_NAME_JA[r.b] || r.b} ${r.c}:${r.v}　［表示：${MODE_LABEL[r.m] || r.m}／訳：${pairLabel(r.p)}］\n${memoData[r.k]}`).join("\n\n");
    return { n: rows.length, ymd, text: `moreskosh メモ（${ymd}）${rows.length}件\n${"=".repeat(24)}\n\n${body}\n` };
  }
  async function memoCopy() {
    const { n, text } = memoExportText();
    if (!n) { memoStatus("メモはまだありません"); return; }
    try { await navigator.clipboard.writeText(text); memoStatus(`${n}件をコピーしました`); }
    catch (e) { memoStatus("コピーできませんでした（「一覧を保存」を使ってください）"); }
  }
  function memoDownload() {
    const { n, ymd, text } = memoExportText();
    if (!n) { memoStatus("メモはまだありません"); return; }
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = `moreskosh-memo-${ymd}.txt`;
    document.documentElement.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    memoStatus(`${n}件を保存しました`);
  }

  // 行き先のリンクを今の箇所に合わせる（リンクを組み立てるだけで、サイトの本文は読まない）
  function bcVer(id) { return BC_VERSIONS.find((x) => x.id === id) || BC_VERSIONS[0]; }
  function bcVerseUrl(c) { return `${BC_BASE}/compare/${c.book}.${c.chapter}.${c.verse}`; }
  function bcParallelUrl(c, par) {
    const a = bcVer(par.a), b = bcVer(par.b);
    return `${BC_BASE}/${a.id}/${c.book}.${c.chapter}.${encodeURIComponent(a.slug)}?parallel=${b.id}`;
  }
  function setPar(side, id) {
    ui.par = { ...BC_DEFAULT_PAR, ...(ui.par || {}), [side]: id };
    saveUi();
    syncLinks();
  }
  function syncLinks() {
    if (!els || !cur) return;
    const prepUrl = `${PREP_URL}?ref=${cur.book}.${cur.chapter}.${cur.verse}`;
    els.prep.href = prepUrl;
    els.hubRef.textContent = refTitle(cur);
    if (memoOverride && memoOverride.split("|")[0] !== refKeyOf(cur)) memoOverride = null; // 節が変わったら、別の組み合わせの表示は閉じる
    refreshMemo();
    const par = { ...BC_DEFAULT_PAR, ...(ui.par || {}) };
    if (els.parA) { els.parA.value = String(bcVer(par.a).id); els.parB.value = String(bcVer(par.b).id); }
    const same = par.a === par.b; // 同じ訳の組は並行表示にならないので、リンクを無効にして案内する
    host.shadowRoot.querySelectorAll("[data-link]").forEach((a) => {
      const k = a.dataset.link;
      if (k === "prep") a.href = prepUrl;
      else if (k === "verse") a.href = bcVerseUrl(cur);
      else if (k === "par") {
        if (same) { a.removeAttribute("href"); a.setAttribute("aria-disabled", "true"); a.title = "左右で別の訳を選んでください"; }
        else { a.href = bcParallelUrl(cur, par); a.removeAttribute("aria-disabled"); a.title = "bible.com の並行表示を新しいタブで開く"; }
      }
    });
  }
  // 画面の切り替え：hub＝選択画面、read＝単独表示（ギリシャ語を読む）
  function applyView() {
    if (!els) return;
    els.panel.classList.toggle("is-hub", view === "hub");
    if (view === "hub") { els.pick.hidden = false; els.ttl.setAttribute("aria-expanded", "false"); if (cur) fillPicker(cur.book, cur.chapter, cur.verse); }
    else { els.pick.hidden = true; if (curChapter) scrollPanelTo(cur.verse); }
    syncLinks();
  }
  function setView(v) { view = v; applyView(); }
  // 表示は章全体（同じ節がいつも見比べられる位置にあるように、節の選択だけを動かす）
  function render() {
    els.bd.innerHTML = V.compareHtml(curChapter, 0, entries, { gloss: !!ui.gloss });
    if (openWord) {
      const [v, i] = openWord.split(":").map(Number);
      const tok = (curChapter.byVerse[v] || []).find((t) => t.tokenIndex === i);
      const w = els.bd.querySelector(`.w[data-v="${v}"][data-i="${i}"]`);
      if (tok && w) { w.classList.add("is-open"); w.closest(".row").insertAdjacentHTML("afterend", V.wordDetailHtml({ ...tok, morphJa: V.morphJa(tok, globalThis.decodeMorph) }, moreStateOf(tok))); }
      else openWord = null;
    }
    applySel();
    applyMemoMarks();
  }
  function applySel() {
    els.bd.querySelectorAll(".blk").forEach((b) => b.classList.toggle("is-sel", cur && Number(b.dataset.v) === cur.verse));
  }
  function scrollPanelTo(v) {
    const b = els.bd.querySelector(`.blk[data-v="${v}"]`);
    if (!b) return;
    els.bd.scrollTop = Math.max(0, b.getBoundingClientRect().top - els.bd.getBoundingClientRect().top + els.bd.scrollTop - 4);
  }
  // 節を選ぶ：タイトル・/prep リンク・ハイライト・パネル内の位置。toSite なら、サイトも同じ節へスクロールする
  function setCurrent(v, { toSite = false, align = toSite } = {}) {
    cur.verse = v;
    ui.ref = { ...cur };
    saveUi();
    els.ttl.textContent = refTitle(cur);
    syncLinks();
    applySel();
    scrollPanelTo(v);
    if (toSite && ui.sync && SITE) {
      suppressUntil = Date.now() + 800; // このスクロールで節の同期が逆に走らないようにする
      S.scrollToVerse(SITE, cur.book, cur.chapter, v);
    }
    if (align) emitNav();
  }
  // ── タブを揃える ──
  let navTimer = null;
  function emitNav() {
    if (!ui.align || !cur) return;
    clearTimeout(navTimer);
    navTimer = setTimeout(() => { // ◀▶ を続けて押したときは、最後の箇所だけを送る
      if (!ui.align || !cur || !alive()) return;
      chrome.storage.local.set({ [NAV_KEY]: { from: PAGE_ID, at: Date.now(), book: cur.book, chapter: cur.chapter, verse: cur.verse } }).catch(() => {});
    }, 400);
  }
  function onNavReq(req) {
    if (!SITE || !req || req.from === PAGE_ID || !(Date.now() - Number(req.at) < 15000)) return; // 対応サイトのタブだけ。送った本人のタブと古い依頼は動かさない
    const ref = { book: String(req.book), chapter: Number(req.chapter), verse: Number(req.verse) };
    store.loadUi().then((saved) => {
      if (!(saved && saved.align)) return; // OFF の間は動かさない
      const cu = R.parsePageUrl(location.href);
      if (cu && cu.book === ref.book && cu.chapter === ref.chapter && (SITE !== "yv" || cu.verse === ref.verse)) return; // もう同じ箇所
      const url = R.buildPageUrl(location.href, ref);
      if (url && url !== location.href) location.assign(url);
    }).catch(() => {});
  }
  // ── 辞書の展開（#571）：語の詳細の「詳しく」で、そのレンマの語義の一覧を出す ──
  // 取得は background 経由の GET（レンマ単位）。辞書に無い語・取得の失敗は、エラーを出さず1行表示へ戻し、その語ではボタンを出さない
  let moreOpen = false;            // 開いている語の詳細で、辞書の展開を開いているか
  const senseData = new Map();     // strong → 語義の一覧（{…}）／ null（辞書に無い）
  function moreStateOf(tok) {
    if (!tok.strong || senseData.get(tok.strong) === null) return undefined;
    if (!moreOpen) return false;
    return senseData.has(tok.strong) ? senseData.get(tok.strong) : "loading";
  }
  function rerenderKeep() { const st = els.bd.scrollTop; render(); els.bd.scrollTop = st; }
  function toggleMore() {
    if (!openWord || !curChapter) return;
    const [v, i] = openWord.split(":").map(Number);
    const tok = (curChapter.byVerse[v] || []).find((t) => t.tokenIndex === i);
    if (!tok || !tok.strong) return;
    moreOpen = !moreOpen;
    rerenderKeep();
    if (!moreOpen || senseData.has(tok.strong)) return;
    const word = openWord;
    chrome.runtime.sendMessage({ type: "gva2:getSenses", strong: tok.strong })
      .then((res) => (res && res.ok ? res.data : null))
      .catch(() => null)
      .then((data) => {
        if (data) senseData.set(tok.strong, data);
        else { senseData.set(tok.strong, null); if (openWord === word) moreOpen = false; } // 静かに1行表示へ
        if (els && openWord === word) rerenderKeep();
      });
  }
  function onWord(w) {
    const key = `${w.dataset.v}:${w.dataset.i}`;
    openWord = openWord === key ? null : key;
    moreOpen = false;
    const st = els.bd.scrollTop;
    render();
    els.bd.scrollTop = st;
  }

  // ── サイトとの節の同期 ──
  // サイト側で読んでいる節（スクロール位置）・クリックした節にパネルが追従する。読むのは節の識別子と位置だけ（site.js）
  function onSiteScroll() {
    if (!ui.sync || !SITE || !cur || !curChapter || syncTimer) return;
    syncTimer = setTimeout(() => {
      syncTimer = null;
      if (Date.now() < suppressUntil) return;
      const v = S.currentVerse(SITE, cur.book, cur.chapter);
      if (v != null && v !== cur.verse && curChapter.verses.includes(v)) setCurrent(v);
    }, 120);
  }
  function onSiteClick(e) {
    if (!ui.sync || !SITE || !cur || !curChapter) return;
    if (e.composedPath && e.composedPath().includes(host)) return;
    const v = S.verseOfNode(SITE, e.target, cur.book, cur.chapter);
    if (v != null && curChapter.verses.includes(v)) setCurrent(v);
  }
  function startSync() {
    stopSync();
    if (!SITE) return;
    window.addEventListener("scroll", onSiteScroll, { capture: true, passive: true });
    document.addEventListener("click", onSiteClick, true);
  }
  function stopSync() {
    window.removeEventListener("scroll", onSiteScroll, true);
    document.removeEventListener("click", onSiteClick, true);
    clearTimeout(syncTimer); syncTimer = null;
  }

  // ── 節の移動（章・書またぎ） ──
  async function step(dir) {
    if (!cur) return;
    const ch = curChapter || await loadChapter(cur.book, cur.chapter).catch(() => null);
    if (ch) {
      const i = ch.verses.indexOf(cur.verse);
      const j = i + dir;
      if (i >= 0 && j >= 0 && j < ch.verses.length) { showRef(cur.book, cur.chapter, ch.verses[j], { toSite: true }); return; }
    }
    let b = cur.book, c = cur.chapter + dir;
    if (c < 1 || c > CHAPTERS[b]) {
      const bi = BOOK_ORDER.indexOf(b) + dir;
      if (bi < 0 || bi >= BOOK_ORDER.length) return; // 新約の先頭・末尾
      b = BOOK_ORDER[bi];
      c = dir > 0 ? 1 : CHAPTERS[b];
    }
    if (dir > 0) { showRef(b, c, 1, { align: true }); return; }
    try {
      const pc = await loadChapter(b, c);
      showRef(b, c, pc.verses[pc.verses.length - 1], { align: true });
    } catch (e) {
      showRef(b, c, 1, { align: true }); // 取得失敗はエラー表示にまかせる
    }
  }

  // ── 箇所ピッカー ──
  async function fillPicker(book, chapter, verse) {
    els.pBook.value = book;
    els.pCh.innerHTML = Array.from({ length: CHAPTERS[book] }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join("");
    els.pCh.value = String(chapter);
    els.pV.innerHTML = "";
    els.pV.disabled = true;
    try {
      const ch = await loadChapter(book, chapter);
      if (els.pBook.value !== book || els.pCh.value !== String(chapter)) return;
      els.pV.innerHTML = ch.verses.map((v) => `<option value="${v}">${v}</option>`).join("");
      els.pV.value = String(ch.verses.includes(verse) ? verse : ch.verses[0]);
      els.pV.disabled = false;
    } catch (e) {
      els.pV.innerHTML = '<option value="1">1</option>';
      els.pV.disabled = false;
    }
  }
  function togglePicker(open) {
    els.pick.hidden = !open;
    els.ttl.setAttribute("aria-expanded", String(open));
    if (open && cur) fillPicker(cur.book, cur.chapter, cur.verse);
  }

  function onClick(e) {
    const a = e.target.closest("[data-act]");
    if (a) {
      const act = a.dataset.act;
      if (act === "pick") { if (view !== "hub") togglePicker(els.pick.hidden); }
      else if (act === "hub") setView("hub");
      else if (act === "hide") { ui.hide = !ui.hide; S.setHidden(SITE, !!ui.hide); applyUi(); saveUi(); }
      else if (act === "align") { ui.align = !ui.align; applyUi(); saveUi(); }
      else if (act === "gloss") { ui.gloss = !ui.gloss; applyUi(); saveUi(); memoOverride = null; if (curChapter) { const st = els.bd.scrollTop; render(); els.bd.scrollTop = st; } refreshMemo(); }
      else if (act === "memo-open") { memoOverride = a.dataset.key; flushMemo(); refreshMemo(); }
      else if (act === "memo-back") { memoOverride = null; flushMemo(); refreshMemo(); }
      else if (act === "memo-copy") memoCopy();
      else if (act === "memo-dl") memoDownload();
      else if (act === "wd-more") toggleMore();
      else if (act === "read") setView("read");
      else if (act === "prev") step(-1);
      else if (act === "next") step(1);
      else if (act === "collapse") { ui.collapsed = !ui.collapsed; applyUi(); saveUi(); }
      else if (act === "dock") { ui.dock = !ui.dock; applyUi(); saveUi(); }
      else if (act === "sync") {
        ui.sync = !ui.sync; applyUi(); saveUi();
        if (ui.sync && SITE && cur && curChapter) { const v = S.currentVerse(SITE, cur.book, cur.chapter); if (v != null && curChapter.verses.includes(v)) setCurrent(v); }
      }
      else if (act === "close") setVisible(false);
      else if (act === "go") {
        if (view !== "hub") togglePicker(false); // 選択画面では箇所の選択を出したままにする
        showRef(els.pBook.value, Number(els.pCh.value), Number(els.pV.value) || 1, { toSite: true });
      }
      return;
    }
    const w = e.target.closest(".w");
    if (w) { onWord(w); return; }
    const vh = e.target.closest(".vh");
    if (vh) setCurrent(Number(vh.dataset.v), { toSite: true });
  }

  // ── ページとの同期（SPA の URL 変更も検知。v1 の考え方を流用） ──
  function checkUrl(force) {
    if (!els) return;
    if (!alive()) { stopPolling(); setMessage("拡張機能が更新されました。ページを再読み込みしてください。", true); return; }
    refreshMemo(); // 同じ節のまま、サイトの訳（URL）だけ変わった場合も、その組み合わせのメモに替える
    const ref = R.parsePageUrl(location.href);
    if (!ref) return;
    const key = `${ref.book}.${ref.chapter}.${ref.verse}`;
    if (!force && key === lastUrlKey) return; // 同じ箇所なら動かさない（◀▶ で動かした位置を保つ）
    lastUrlKey = key;
    showRef(ref.book, ref.chapter, ref.verse);
  }
  function onNav() { checkUrl(false); }
  function startPolling() {
    stopPolling();
    pollTimer = setInterval(() => { if (!document.hidden) checkUrl(false); }, 600);
    window.addEventListener("popstate", onNav);
    window.addEventListener("hashchange", onNav);
  }
  function stopPolling() {
    clearInterval(pollTimer); pollTimer = null;
    window.removeEventListener("popstate", onNav);
    window.removeEventListener("hashchange", onNav);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[NAV_KEY] && alive()) onNavReq(changes[NAV_KEY].newValue);
    if (area === "sync" && changes[UI_KEY] && SITE && alive()) { // 別のタブで切り替えた「隠す」も、このタブに反映する
      const nv = changes[UI_KEY].newValue;
      if (nv && !!nv.hide !== !!ui.hide) { ui.hide = !!nv.hide; S.setHidden(SITE, ui.hide); if (els) applyUi(); }
    }
    // 別の端末・別のタブで書いたメモ（同期）を、このタブにも反映する。書きかけの入力欄は上書きしない
    if ((area === "sync" || area === "local") && alive() && Object.keys(changes).some((k) => k.startsWith(MEMO_PREFIX) || k === MEMO_KEY)) {
      store.loadMemos().then((m) => {
        memoData = m.data;
        if (!els) return;
        applyMemoMarks(); renderMemoOthers(); refreshQuota();
        if (!memoDirty && memoKey && els.memoT !== host.shadowRoot.activeElement) els.memoT.value = memoData[memoKey] || "";
      }).catch(() => {});
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === "gva2:toggle") setVisible(!(ui.visible && host));
  });

  // ── 起動 ──
  Promise.all([store.loadUi(), store.loadMemos()]).then(([saved, m]) => {
    memoData = m.data;
    if (saved && typeof saved === "object") ui = { ...DEFAULT_UI, ...saved, ref: { ...DEFAULT_UI.ref, ...(saved.ref || {}) } };
    if (SITE) S.setHidden(SITE, !!ui.hide); // 隠す設定はパネルの開閉とは別に、ページを開いた時から効かせる
    if (ui.visible) setVisible(true);
    refreshQuota();
  }).catch(() => {});
})();
