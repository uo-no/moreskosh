// moreskosh ギリシャ語並列パネル（拡張 v2）— 閲覧中のサイトのページに触れる処理は、すべてこのファイルに集める
//
// 守る線：ページの本文テキストは読まない。読むのは
//   ・節の識別子（PRS の id、YouVersion の data-usfm、BibleGateway の class 名）と、その要素の位置・大きさ
//   ・（ドック表示のためだけに）要素の位置・大きさ・スタイルの値
// だけ。textContent / innerText / innerHTML などでページの文字を取り出す処理は置かない（検証で静的にも確かめる）。
// 書くのは、ドック表示でページ本体を押し縮めるためのインライン style と、節へのスクロールだけ。
// 節の識別子は #558 のサイト調査で確定したもの：
//   PRS         div.v[id="LUK.2.1"]
//   YouVersion  [data-usfm="LUK.2.1"]（章全体は data-usfm="LUK.2"。節が「LUK.2.1+LUK.2.2」のことがある）
//   BibleGateway span.text.<書名>-<章>-<節>（見出しの中の同じ class は除く）
(function (root) {
  "use strict";

  function siteOf(hostname) {
    const h = String(hostname || "").toLowerCase();
    if (h === "prs.app" || h.endsWith(".prs.app")) return "prs";
    if (h === "bible.com" || h.endsWith(".bible.com")) return "yv";
    if (h === "biblegateway.com" || h.endsWith(".biblegateway.com")) return "bg";
    return null; // moreskosh など：節の同期は行わない（静寂）
  }

  const verseIn = (id, book, chapter) => {
    const m = String(id || "").match(new RegExp(`^${book}\\.${chapter}\\.(\\d+)(?:[+\\-]|$)`));
    return m ? Number(m[1]) : null;
  };

  // BibleGateway の class 名「<書名>-<章>-<節>」。書名の部分は推測せず、ページにあるものから1種類だけ採る
  function bgNodes(chapter) {
    const prefixes = new Set();
    const found = [];
    for (const el of document.querySelectorAll("span.text")) {
      if (el.closest("h1, h2, h3, h4, h5, h6")) continue;
      if (el.parentElement && el.parentElement.closest("span.text")) continue;
      for (const c of el.classList) {
        const m = c.match(/^(.+)-(\d+)-(\d+)$/);
        if (m && Number(m[2]) === chapter) { prefixes.add(m[1]); found.push([Number(m[3]), el]); }
      }
    }
    return prefixes.size === 1 ? found : [];
  }

  // 節ごとの要素：Map<節, 要素[]>（識別子から。本文は見ない）
  function verseNodes(site, book, chapter) {
    const map = new Map();
    const add = (v, el) => { if (v != null) { if (!map.has(v)) map.set(v, []); map.get(v).push(el); } };
    if (site === "prs") {
      for (const el of document.querySelectorAll(`div.v[id^="${book}.${chapter}."]`)) add(verseIn(el.id, book, chapter), el);
    } else if (site === "yv") {
      for (const el of document.querySelectorAll(`[data-usfm^="${book}.${chapter}."]`)) add(verseIn(el.getAttribute("data-usfm"), book, chapter), el);
    } else if (site === "bg") {
      for (const [v, el] of bgNodes(chapter)) add(v, el);
    }
    return map;
  }

  // 位置のある（表示されている）最初の要素の上端。無ければ null
  function topOf(els) {
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.height > 0 || r.width > 0) return r.top;
    }
    return null;
  }

  // 今読んでいる節：画面の上から少し下に引いた「読み線」に届いている最後の節（どれも届かなければ最初の節）
  function currentVerse(site, book, chapter) {
    const map = verseNodes(site, book, chapter);
    if (!map.size) return null;
    const line = Math.min(window.innerHeight * 0.3, 240);
    let best = null, first = null, firstTop = Infinity;
    for (const v of [...map.keys()].sort((a, b) => a - b)) {
      const t = topOf(map.get(v));
      if (t == null) continue;
      if (t < firstTop) { firstTop = t; first = v; }
      if (t <= line) best = v;
    }
    return best != null ? best : first;
  }

  // クリックされた場所の節（識別子だけ。祖先をたどる）
  function verseOfNode(site, node, book, chapter) {
    if (!node || !node.closest) return null;
    if (site === "prs") {
      const a = node.closest("div.v[id]");
      if (a) return verseIn(a.id, book, chapter);
      const f = node.closest("[for]");
      return f ? verseIn(f.getAttribute("for"), book, chapter) : null;
    }
    if (site === "yv") {
      const a = node.closest("[data-usfm]");
      return a ? verseIn(a.getAttribute("data-usfm"), book, chapter) : null;
    }
    if (site === "bg") {
      const a = node.closest("span.text");
      if (!a || a.closest("h1, h2, h3, h4, h5, h6")) return null;
      for (const c of a.classList) {
        const m = c.match(/^(.+)-(\d+)-(\d+)$/);
        if (m && Number(m[2]) === chapter) return Number(m[3]);
      }
    }
    return null;
  }

  // その節へスクロールする。節が見つからなければ何もしない（false）
  function scrollToVerse(site, book, chapter, v) {
    const els = verseNodes(site, book, chapter).get(v);
    if (!els) return false;
    const el = els.find((e) => { const r = e.getBoundingClientRect(); return r.height > 0 || r.width > 0; });
    if (!el) return false;
    el.scrollIntoView({ block: "start", inline: "nearest", behavior: "auto" });
    return true;
  }

  // ══════════════════════════════════════════════════════════════════
  // 分割ビュー（ドック）：ページ本体を左へ押し縮める（旧 extension の作りを引き継ぐ）
  // <html> の右マージンだけでは動かない要素があるため、次を組み合わせる。
  //  1) html に margin-right + max-width（本文を押し縮める / width:100% / 100vw 対策）
  //  2) パネル領域にはみ出す要素を検出して対処する（scan）
  //     - position:fixed、body 自身が fixed、ICB 基準の absolute → right を寄せる
  //     - 通常フローで親の右端を越える要素 → 右端がパネルの左端に収まるよう max-width を決める
  // 変更したインラインスタイルは全て記録し、unsqueeze() で元に戻す。
  // ══════════════════════════════════════════════════════════════════
  const touched = new Map();     // 要素 -> Map(プロパティ -> 元のインライン値)
  const fixedBase = new Map();   // 位置をずらした要素 -> 元の「ビューポート右端からの距離」(px)
  const clamped = new Set();     // 幅を収めた要素
  let dockW = 0;
  let scanTimer = null, fitRaf = 0, bodyObs = null, watchTimer = null, pageEvtTimer = null, lastRefit = 0;
  let skipFn = null;             // パネル自身（content.js の host）は対象にしない

  function setImp(el, prop, value) {
    let m = touched.get(el);
    if (!m) touched.set(el, (m = new Map()));
    if (!m.has(prop)) m.set(prop, { value: el.style.getPropertyValue(prop), priority: el.style.getPropertyPriority(prop) });
    el.style.setProperty(prop, value, "important");
  }

  function fitAll() {
    fitRaf = 0;
    if (!dockW) return;
    const edge = window.innerWidth - dockW;
    for (const [el, base] of fixedBase) {
      setImp(el, "right", (base + dockW) + "px");
      setImp(el, "max-width", `calc(100% - ${dockW}px)`);
    }
    for (const el of clamped) setImp(el, "max-width", "100%");
    for (const el of [...fixedBase.keys(), ...clamped]) {
      const r = el.getBoundingClientRect();
      if (r.right <= edge + 1) continue;
      const cs = getComputedStyle(el);
      const extra = cs.boxSizing === "border-box" ? 0
        : ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"].reduce((s, k) => s + (parseFloat(cs[k]) || 0), 0);
      setImp(el, "max-width", Math.max(80, Math.floor(edge - r.left - extra)) + "px");
    }
  }
  function scheduleFit() { if (!fitRaf) fitRaf = requestAnimationFrame(fitAll); }

  const PX_CAP = /^\d+(\.\d+)?px$/;
  function checkFit(force) {
    if (!dockW) return;
    const now = Date.now();
    if (!force && now - lastRefit < 1000) return;
    const edge = window.innerWidth - dockW;
    for (const el of [...fixedBase.keys(), ...clamped]) {
      if (!el.isConnected) continue;
      const r = el.getBoundingClientRect();
      const capped = PX_CAP.test(el.style.getPropertyValue("max-width"));
      if (r.right > edge + 1 || (capped && r.right < edge - 2)) { lastRefit = now; fitAll(); scheduleScan(); return; }
    }
  }
  function onPageEvent(e) {
    if (!dockW) return;
    clearTimeout(pageEvtTimer);
    const scan = e.type === "click";
    pageEvtTimer = setTimeout(() => { checkFit(true); if (scan) scheduleScan(); }, 150);
  }

  function translateX(cs) {
    if (!cs.transform || cs.transform === "none" || typeof DOMMatrix === "undefined") return 0;
    try { return new DOMMatrix(cs.transform).m41; } catch (e) { return 0; }
  }

  function scanPass() {
    const body = document.body;
    const vw = document.documentElement.clientWidth;
    const edge = window.innerWidth - dockW;
    const bodyStatic = getComputedStyle(body).position === "static";
    let added = false;
    for (const el of [body, ...body.getElementsByTagName("*")]) {
      if (fixedBase.has(el) || clamped.has(el) || (skipFn && skipFn(el))) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.right <= edge + 1 || r.left >= vw - 8) continue;
      const cs = getComputedStyle(el);
      const pos = cs.position;
      if (pos === "fixed" || (el !== body && pos === "absolute" && bodyStatic && el.offsetParent === body)) {
        if (r.left < -1) continue;
        if (Math.abs(translateX(cs)) > 1) continue;
        if (cs.right === "auto" && cs.left !== "0px") continue;
        fixedBase.set(el, Math.max(0, vw - r.right));
        added = true;
      } else if (el !== body && pos !== "absolute" && cs.display !== "inline") {
        const p = el.parentElement;
        if (!p || r.right <= p.getBoundingClientRect().right + 1) continue;
        const po = getComputedStyle(p).overflowX;
        if (po === "auto" || po === "scroll") continue;
        if ((po === "hidden" || po === "clip") && r.width > vw * 1.05) continue;
        if (cs.minWidth !== "auto" && cs.minWidth !== "0px") setImp(el, "min-width", "0");
        clamped.add(el);
        added = true;
      }
    }
    return added;
  }

  function scanOverflow() {
    scanTimer = null;
    if (!dockW || !document.body) return;
    for (const el of fixedBase.keys()) if (!el.isConnected) fixedBase.delete(el);
    for (const el of clamped) if (!el.isConnected) clamped.delete(el);
    for (let pass = 0; pass < 4; pass++) {
      if (!scanPass()) break;
      fitAll();
    }
  }
  function scheduleScan() { if (!dockW || scanTimer) return; scanTimer = setTimeout(scanOverflow, 300); }

  function watchPage() {
    // SPA 遷移などで後から追加される要素を拾う。要素が加わったことだけを見る（中身の文字は見ない）
    if (!bodyObs && document.body) {
      bodyObs = new MutationObserver((muts) => {
        if (muts.some((m) => Array.from(m.addedNodes).some((n) => n.nodeType === 1))) scheduleScan();
      });
      bodyObs.observe(document.body, { childList: true, subtree: true });
    }
    if (!watchTimer) {
      watchTimer = setInterval(() => { if (!document.hidden) checkFit(false); }, 400);
      document.addEventListener("click", onPageEvent, true);
      document.addEventListener("transitionend", onPageEvent, true);
    }
  }

  function squeeze(w, skip) {
    dockW = w;
    skipFn = skip || null;
    const rootEl = document.documentElement;
    setImp(rootEl, "margin-right", w + "px");
    setImp(rootEl, "max-width", `calc(100% - ${w}px)`);
    if (document.body) setImp(document.body, "max-width", "100%");
    for (const el of [rootEl, document.body]) {
      if (!el) continue;
      const mw = getComputedStyle(el).minWidth;
      if (mw !== "auto" && mw !== "0px") setImp(el, "min-width", "0");
    }
    scheduleFit();
    scheduleScan();
    watchPage();
  }

  function unsqueeze() {
    if (!dockW) return;
    dockW = 0;
    clearTimeout(scanTimer); scanTimer = null;
    if (fitRaf) { cancelAnimationFrame(fitRaf); fitRaf = 0; }
    clearInterval(watchTimer); watchTimer = null;
    clearTimeout(pageEvtTimer); pageEvtTimer = null;
    document.removeEventListener("click", onPageEvent, true);
    document.removeEventListener("transitionend", onPageEvent, true);
    if (bodyObs) { bodyObs.disconnect(); bodyObs = null; }
    for (const [el, props] of touched) {
      for (const [prop, orig] of props) {
        el.style.removeProperty(prop);
        if (orig.value) el.style.setProperty(prop, orig.value, orig.priority);
      }
    }
    touched.clear();
    fixedBase.clear();
    clamped.clear();
  }

  // ── メニュー・広告・バナーを隠す（#573）──
  // サイトごとの「隠す要素」の CSS セレクタ。2026-12-07 に各サイトの実ページ（取得した HTML）で確認した要素だけを載せる（推測では書かない）。
  // 隠すのは display:none の付け外しだけ（要素は消さない。OFF で元に戻る）。本文・節の表示に関わる要素と、迷う要素（ヘッダーの書・訳の選択、検索、PRS の左メニュー等）は隠さない。
  // サイト側のマークアップが変わるとセレクタはずれる（保守が要る）。広告リクエストの遮断はしない。ページの文字は読まない
  const HIDE = {
    // bible.com：左のナビゲーションレール（aside の中に nav を持つのはこれだけ）／画面下のクイックナビ／ページ末尾のフッター／ヘッダーの「アプリを入手」
    yv: ["aside:has(nav)", "#bottom-widgets", "#main ~ footer", "header a[href$='/app']"],
    // BibleGateway：Raptive 広告の枠（data-raptive-ad・sponsor-ad・pushdown・本文の途中と末尾の広告区画）／広告だけが入る左サイドレール／ヘッダーの上部メニュー（Read・Study…）／フッター
    bg: ["[data-raptive-ad]", ".sponsor-ad", "#biblegateway_pushdown", ".passage-middle-ad", ".passage-bottom-ad", "aside.sidebar-left", ".desktop-menu", ".an-mobile-menu-closed", "footer.footer-flex-row"],
    // PRS：簡素なので、フッターだけ（クラス名の後ろのハッシュは変わるため、前半だけで当てる）
    prs: ["footer[class*='Footer_footer__']"]
  };
  // 本文を隠さない保証（#581）：節本文の要素を「自分自身」「子孫」に持つ要素は、どの HIDE セレクタに当たっても隠さない。
  // 本文のコンテナ（祖先）まで巻き込んで消えるのを、セレクタ個別の目視ではなく構造で防ぐ。クラス名・属性の有無だけで判定し、文字は読まない
  const VERSE = { yv: "[data-usfm]", prs: "div.v", bg: ".passage-text, span.text" };
  function hideSelectors(site) {
    const sels = HIDE[site], v = VERSE[site];
    if (!sels || !v) return null;
    return sels.map((s) => `${s}:not(:is(${v})):not(:has(${v}))`);
  }
  let hideSheet = null;
  function setHidden(site, on) {
    const sels = hideSelectors(site);
    if (hideSheet) {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== hideSheet);
      hideSheet = null;
    }
    if (!on || !sels) return false;
    try {
      hideSheet = new CSSStyleSheet();
      hideSheet.replaceSync(`${sels.join(",\n")} { display: none !important; }`);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, hideSheet]; // ページに要素もスタイル属性も足さない（シートの付け外しだけ）
      return true;
    } catch (e) { hideSheet = null; return false; }
  }

  // ページを開いた直後の箇所が「サイト内の移動」で来たものか（#583 タブを揃える）。同じサイトのページから来て、再読み込みではないとき true。
  // 見るのはリンク元の URL のホスト名と読み込みの種類だけ（ページの文字は読まない）。新しく開いたタブ・ブックマーク・別サイトからは false
  function arrivedBySiteMove(site) {
    try {
      const nav = performance.getEntriesByType("navigation")[0];
      if (nav && nav.type === "reload") return false;
      return !!site && !!document.referrer && siteOf(new URL(document.referrer).hostname) === site;
    } catch (e) { return false; }
  }

  const api = { HIDE, arrivedBySiteMove, VERSE, hideSelectors, setHidden, siteOf, verseNodes, currentVerse, verseOfNode, scrollToVerse, squeeze, unsqueeze };
  root.GVA2Site = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
