/**
 * page-split.js — 冊子のページ数の測定と、続き方式の切り出し（キュー #466。ブラウザ専用）
 *
 * measure(html)  冊子の HTML（booklet-builder.js の印刷用ビュー）を、印刷レイアウトと同じ大きさ（A4・余白 16/14mm の本文領域
 *                182×265mm）の「ページ」に並べて、本文の塊ごとにどのページに載るかを測る。
 *                方法：隠した iframe の中で、本文全体を「高さ265mm・幅182mmの1段組（column-fill: auto）」に入れる。
 *                あふれた分は右の段（＝次のページ）に流れるので、要素の左端の位置からページ番号が分かる。
 *                冊子の組版は変えない（測るための入れ物を足すだけ）。Chromium の印刷との一致は tests/browser/verify-pdf-quota.cjs で確かめる。
 * build(html, plan, label)  label は柱（右）のページ番号の手前に置く文字（例「全体 4〜6 / 35ページ　」）。plan（pdf-quota.js の decide の結果）の塊の範囲だけを残した HTML を返す。
 *                塊より前を消すだけで、残りの塊の組版（段組・字の大きさ・余白）は一括生成と同じ。
 *                #482：箇所中心形の文ごとの本文ブロック（main の中の section.tx）の節も塊。続きでは残りの節だけを残し、空になった本文ブロック・
 *                項目の段（div.ents）は枠ごと外す。
 *                続き（i0 > 0）は、表紙の見出し・使い方の枠を外し、続く塊の先頭の上の余白をゼロにする（ページの先頭と同じ扱い）。
 *                最後まででない冊子は出典欄を外し、柱に出典の要約と「全体の何ページ目か」を足す。
 *                途中で切る冊子の最後の塊の外側の枠（下の余白・罫線）は消す（一括生成では次のページに続く部分なので）。
 *                #483：measure が明示的なページ組（paged）を返したときは、それを渡す。一括生成のページの枠（.pg）のうち from〜to だけを残す
 *                （ページの切れ目は塊の切れ目と一致するので、塊の範囲＝枠の範囲）。
 *
 * #483 明示的なページ組（paginate。measure の中で作る）：
 *   iPhone（WebKit）は印刷のとき CSS の段組（column-count）を無視して1段組に落とす（WebKit Bug 122214、#481 で2手を打っても直らなかった）。
 *   そこで印刷用の HTML を段組に頼らない形に組み直す：A4 1ページ＝固定寸法の枠（.pg、182×265mm の本文領域）、その中に
 *   全幅の帯（表紙・使い方・本文ブロック・単語中心形の項目・出典）と、左右2段の帯（項目）を絶対位置で置く。
 *   どの塊がどのページのどの段のどの高さに来るかは、上の測定（段組で組んだ一括生成のレイアウト）の実測をそのまま使う。
 *   そのため、ページ数・ページの切れ目・段の切れ目は段組の一括生成と同じになる（ページ数の数え方・分割・続き方式は変わらない）。
 *   塊（LEAF_SEL）より細かくは割らない。段やページにまたがる塊が一つでもあれば（＝塊の途中で割らないと再現できない）、
 *   明示的なページ組は作らず、従来の段組の HTML を使う（paged: null）。
 */
(function (root) {
  'use strict';
  const Q = root.PdfQuota;

  const GAP_MM = 10;
  const PAGE_TOL = 2; // px
  function djb2(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }

  function measure(html) {
    return new Promise((resolve, reject) => {
      const fr = document.createElement('iframe');
      fr.setAttribute('aria-hidden', 'true');
      fr.tabIndex = -1;
      fr.style.cssText = 'position:absolute;left:-10000px;top:0;width:1000px;height:1000px;border:0;visibility:hidden';
      let done = false;
      const fin = (fn, v) => { if (done) return; done = true; clearTimeout(timer); fr.remove(); fn(v); };
      const timer = setTimeout(() => fin(reject, new Error('ページ数を測れませんでした（時間切れ）。')), 30000);
      fr.addEventListener('load', async () => {
        try {
          const doc = fr.contentDocument;
          try { await doc.fonts.ready; } catch (_) { /* noop */ }
          const body = doc.body;
          const st = doc.createElement('style');
          st.textContent = `@media screen { html { background: #fff; } body { width: auto !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; box-shadow: none !important; } }
#__pager { width: 182mm; height: 265mm; column-count: 1; column-gap: ${GAP_MM}mm; column-fill: auto; }`;
          doc.head.appendChild(st);
          const pager = doc.createElement('div');
          pager.id = '__pager';
          while (body.firstChild) pager.appendChild(body.firstChild);
          body.appendChild(pager);
          await new Promise((r) => requestAnimationFrame(() => r()));
          try { await doc.fonts.ready; } catch (_) { /* noop */ }
          const cs = fr.contentWindow.getComputedStyle(pager);
          const W = parseFloat(cs.width), gap = parseFloat(cs.columnGap);
          const stride = W + gap;
          const x0 = pager.getBoundingClientRect().left;
          /* ページ番号：左端の位置から。後ろのページほど小数の誤差がたまる（38ページ目で約1px）ので 2px の余裕を見る（ページ間は 10mm） */
          const pageOf = (x) => Math.floor((x - x0 + PAGE_TOL) / stride) + 1;
          const leaves = [];
          for (const el of doc.querySelectorAll(Q.LEAF_SEL)) {
            const rs = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
            if (!rs.length) { leaves.push({ f: leaves.length ? leaves[leaves.length - 1].l : 1, l: leaves.length ? leaves[leaves.length - 1].l : 1 }); continue; }
            leaves.push({ f: pageOf(rs[0].left), l: pageOf(rs[rs.length - 1].left) });
          }
          const pages = Math.max(1, Math.round((pager.scrollWidth + gap) / stride));
          const main = doc.querySelector('main'); // #482：本文ブロック（section.tx）も main の中にある
          const sig = `${pages}:${leaves.length}:${djb2(main ? main.textContent : '')}`;
          /* #483：明示的なページ組。作れないとき（段・ページにまたがる塊など）は null で、従来の段組の HTML を使う */
          let paged = null, pagedWhy = '';
          try { const r = paginate(html, doc, pager, { W, H: parseFloat(cs.height), gap, stride, x0, pages }); paged = r.html; pagedWhy = r.why || ''; } catch (e) { pagedWhy = 'error: ' + (e && e.message); }
          fin(resolve, { pages, leaves, sig, paged, pagedWhy });
        } catch (e) { fin(reject, e); }
      }, { once: true });
      fr.srcdoc = html; // 先に設定してから挿入する（挿入時の about:blank の load と取り違えない）
      document.body.appendChild(fr);
    });
  }

  /* ───────── #483 明示的なページ組 ─────────
     units：塊（LEAF_SEL）と、塊を含まない最大の部分木（表紙・使い方・出典欄など）。本文の順。
     各 unit の位置（ページ・段組の入れ物・段）を実測から決め、ページごとに
       全幅の帯：pager 直下の要素（header・.howto・main・footer）ごとに、その要素のそのページでの断片の上端に置く
       段の帯：段組の入れ物（column-count > 1 の main／.ents）のそのページでの断片の上端に、段ごとに置く（段の間の罫線も描く）
     帯の中身は、unit とその祖先（帯の根まで）を浅く複製して組み立てる。ページをまたいで続く祖先は、続きの側の上の余白・罫線、
     続く前の側の下の余白・罫線を消す（段組の断片と同じ見た目）。帯の先頭の要素の上マージンは消す（実測の上端に置くため）。 */
  function paginate(html, doc, pager, g) {
    const win = doc.defaultView;
    const LEAF = Q.LEAF_SEL;
    const isLeaf = (el) => el.matches(LEAF);
    const hasLeaf = (el) => !!el.querySelector(LEAF);
    const units = [];
    let why = '';
    (function walk(el) {
      for (const n of el.childNodes) {
        if (n.nodeType === 3) { if (n.textContent.trim()) why = why || 'text outside units'; continue; }
        if (n.nodeType !== 1) continue;
        if (isLeaf(n) || !hasLeaf(n)) units.push(n); else walk(n);
      }
    })(pager);
    if (why) return { html: null, why };
    const colBox = (el) => { // 段組の入れ物（column-count > 1）
      for (let a = el.parentElement; a && a !== pager; a = a.parentElement) {
        const c = win.getComputedStyle(a);
        const n = parseInt(c.columnCount, 10);
        if (n > 1) return { el: a, n, gap: parseFloat(c.columnGap) || 0 };
      }
      return null;
    };
    const pageOf = (x) => Math.floor((x - g.x0 + PAGE_TOL) / g.stride); // measure と同じ判定（0 始まり）
    const rectsOn = (el, p) => [...el.getClientRects()].filter((r) => (r.width > 0 || r.height > 0) && pageOf(r.left) === p);
    /* 全幅の帯の位置の基準（根）：pager 直下の要素。ただし段組の入れ物を中に含む要素（箇所中心形の main）は全幅の帯と段の帯を
       交互に含み、ページの先頭から続くので、その一つ下（本文ブロック section.tx）を根にする */
    const hasCols = new Set();
    for (const el of pager.querySelectorAll('*')) {
      if (parseInt(win.getComputedStyle(el).columnCount, 10) > 1) for (let a = el.parentElement; a && a !== pager; a = a.parentElement) hasCols.add(a);
    }
    const topRoot = (el) => { let a = el; while (a.parentElement && a.parentElement !== pager && !hasCols.has(a.parentElement)) a = a.parentElement; return a; };
    /* 段・ページをまたぐ塊の断片：塊のボックスの断片（段・ページごとに1つ）を、位置の順に並べ、塊の中での上端（off）と高さ（h）を出す。
       行の箱が段・ページごとに1つずつ（同じ段に2つ以上ない）ときだけ。→ [{ p, c, cr?, off, h, first, last }] | null */
    function pieces(u, rs, where) {
      const fr = rs.map((r) => Object.assign({ r }, where(r)));
      const keys = fr.map((x) => x.p + ':' + x.c);
      if (new Set(keys).size !== fr.length) return null;
      fr.sort((a, b) => a.p - b.p || a.c - b.c);
      const st = win.getComputedStyle(u);
      if (st.display !== 'block' && st.display !== 'list-item') return null;
      /* 断片の箱は段・ページの下端まで伸びることがある（中身の行より高い）。断片の中身の高さは、その断片に入った行（文字の箱）の下端まで。
         最後の断片だけは箱の下端（下の余白・罫線を含む） */
      const rg = u.ownerDocument.createRange();
      rg.selectNodeContents(u);
      const lines = [...rg.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      let off = 0;
      const out = [];
      for (let i = 0; i < fr.length; i++) {
        const x = fr[i], last = i === fr.length - 1;
        const ls = lines.filter((r) => { const w = where(r); return w.p === x.p && w.c === x.c; });
        if (!ls.length) return null;
        /* 行の箱の高さ（line-height）の整数倍で切る（文字の箱の下端で切ると、行の箱との差の分だけ次の断片の行がずれる）。
           最初の断片は上の余白（padding-top）を含める。line-height が数値で取れないときは文字の箱の下端まで */
        const lh = parseFloat(st.lineHeight);
        const pt = i === 0 ? (parseFloat(st.paddingTop) || 0) + (parseFloat(st.borderTopWidth) || 0) : 0;
        const tops = ls.map((r) => r.top), bots = ls.map((r) => r.bottom);
        const nLines = lh > 0 ? Math.round((Math.max(...bots) - Math.min(...tops) - (Math.max(...bots) - Math.max(...tops))) / lh) + 1 : 0;
        const h = last ? x.r.height : lh > 0 ? pt + nLines * lh : Math.max(...bots) - x.r.top;
        out.push({ p: x.p, c: x.c, cr: x.cr, off, h, first: i === 0, last });
        off += h;
      }
      return out;
    }
    const info = [];
    for (const u of units) {
      const rs = [...u.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (!rs.length) { if (u.textContent.trim()) return { html: null, why: 'unit without box' }; continue; }
      const cb = colBox(u);
      const p = pageOf(rs[0].left);
      let c = 0;
      if (cb) {
        /* 段組の入れ物の左端・幅は最初の断片から（どのページでもページの左端からの位置は同じ）。
           ページをまたいだ続きの断片は getClientRects に出ないことがある（入れ子の段組）ので、上端は帯の中身から決める（下） */
        const c0 = [...cb.el.getClientRects()].find((r) => r.width > 0) || cb.el.getBoundingClientRect(); // 最初の断片（getBoundingClientRect は断片を合わせた外接矩形になる）
        const p0 = pageOf(c0.left);
        const cr = { left: c0.left - p0 * g.stride + p * g.stride, width: c0.width, top: p0 === p ? c0.top : null };
        const cw = (cr.width - cb.gap * (cb.n - 1)) / cb.n;
        const colOf = (x) => Math.max(0, Math.min(cb.n - 1, Math.floor((x - cr.left + cb.gap / 2) / (cw + cb.gap))));
        c = colOf(rs[0].left);
        if (rs.some((r) => pageOf(r.left) !== p || colOf(r.left) !== c)) {
          /* 段・ページをまたぐ塊（検索の冊子の長い定義など。段組では行の間で割れる）：断片ごとに、塊の全体を複製して
             その断片の高さの窓で切り取り、前の断片の高さだけ上にずらして置く（行は隙間なく積まれるので、段組と同じ行が見える） */
          const pcs = pieces(u, rs, (r) => { const pp = pageOf(r.left); const c1 = { left: c0.left - p0 * g.stride + pp * g.stride, width: c0.width, top: p0 === pp ? c0.top : null }; return { p: pp, c: Math.max(0, Math.min(cb.n - 1, Math.floor((r.left - c1.left + cb.gap / 2) / (cw + cb.gap)))), cr: c1 }; });
          if (!pcs) return { html: null, why: 'unit straddles columns (not a single block)' };
          for (const pc of pcs) info.push({ u, p: pc.p, cb, c: pc.c, cr: pc.cr, cw, stop: cb.el, piece: pc });
          continue;
        }
        info.push({ u, p, cb, c, cr, cw, stop: cb.el });
      } else {
        if (rs.some((r) => pageOf(r.left) !== p)) {
          const pcs = pieces(u, rs, (r) => ({ p: pageOf(r.left), c: 0 }));
          if (!pcs) return { html: null, why: 'unit straddles pages (not a single block)' };
          for (const pc of pcs) info.push({ u, p: pc.p, cb: null, c: 0, stop: pager, root: topRoot(u), piece: pc });
          continue;
        }
        info.push({ u, p, cb: null, c: 0, stop: pager, root: topRoot(u) });
      }
    }
    if (!info.length) return { html: null, why: 'no units' };

    /* 帯（band）：同じページの、同じ段組の入れ物・同じ段（段の帯）、または同じ pager 直下の要素（全幅の帯）の連続 */
    const bands = [];
    for (const x of info) {
      const key = x.cb ? `${x.p}|c|${units.indexOf(x.cb.el) /* -1 */}|${x.c}` : `${x.p}|f`;
      const last = bands[bands.length - 1];
      const same = last && last.p === x.p && (x.cb ? last.cb && last.cb.el === x.cb.el && last.c === x.c : !last.cb && last.root === x.root);
      if (same) last.items.push(x);
      else bands.push({ p: x.p, cb: x.cb, c: x.c, cr: x.cr, cw: x.cw, root: x.root, stop: x.stop, key, items: [x] });
    }
    if (bands.some((b) => b.p < 0 || b.p >= g.pages)) return { html: null, why: 'page out of range' };

    /* 出力の文書（元の HTML から。測定用の変更を含まない） */
    const out = new DOMParser().parseFromString(html, 'text/html');
    const ob = out.body;
    while (ob.firstChild) ob.removeChild(ob.firstChild);
    const frames = Array.from({ length: g.pages }, () => { const f = out.createElement('div'); f.className = 'pg'; ob.appendChild(f); return f; });
    const seen = new Map(); // 祖先 → 複製した帯の番号の並び
    const clonesOf = new Map(); // 祖先 → [{ band, clone }]
    /* Chromium の配置の単位（LayoutUnit＝1/64px）にそろえて書く（小数3桁に丸めると段の幅が 1/64px 狭くなり、改行が変わることがある） */
    const px = (v) => `${Math.round(v * 64) / 64}px`;
    const imp = (el, prop, v) => el.style.setProperty(prop, v, 'important');
    bands.forEach((b, bi) => {
      const box = out.createElement('div');
      box.className = b.cb ? 'bd col' : 'bd';
      const map = new Map(), src = new Map(); // 元の要素 → 複製、複製 → 元の要素
      for (const x of b.items) {
        const chain = [];
        for (let a = x.u.parentElement; a && a !== b.stop; a = a.parentElement) chain.unshift(a);
        let parent = box;
        for (const a of chain) {
          if (!map.has(a)) {
            const c = out.importNode(a, false);
            parent.appendChild(c);
            map.set(a, c); src.set(c, a);
            if (!clonesOf.has(a)) clonesOf.set(a, []);
            clonesOf.get(a).push({ band: bi, clone: c });
          }
          parent = map.get(a);
        }
        const uc = out.importNode(x.u, true);
        src.set(uc, x.u);
        if (x.piece) {
          /* 断片の窓：高さ＝断片の高さ（最初の断片は塊の上マージンも含める）。中の塊は前の断片の高さだけ上にずらす。
             窓は overflow: hidden で独立した整形文脈になる（中の塊のマージンは窓の外に出ない） */
          const mt = parseFloat(win.getComputedStyle(x.u).marginTop) || 0;
          const w = out.createElement('div');
          w.className = 'sp';
          w.style.cssText = `height:${px(x.piece.h + (x.piece.first ? mt : 0))};overflow:hidden`;
          if (!x.piece.first) imp(uc, 'margin-top', px(-x.piece.off));
          imp(uc, 'margin-bottom', '0');
          w.appendChild(uc);
          parent.appendChild(w);
        } else parent.appendChild(uc);
      }
      /* 位置：段の帯は入れ物の断片の上端・段の左端。全幅の帯は根（pager 直下の要素）の断片の上端と左端 */
      const pageLeft = g.x0 + b.p * g.stride;
      const pageTop = pager.getBoundingClientRect().top;
      let top, left, width;
      if (b.cb) {
        /* 入れ物がこのページで始まるならその上端、前のページから続くならページの上端（段組の続きはページの先頭から） */
        top = b.cr.top != null ? b.cr.top - pageTop : 0;
        /* 段の左端・幅は、その段の最初の項目（入れ物の直下の要素）の実測の箱から取る（段の幅を割り算で出すと小数の差で改行が変わる） */
        let a = b.items[0].u; while (a.parentElement && a.parentElement !== b.cb.el) a = a.parentElement;
        const inCol = (r) => Math.max(0, Math.min(b.cb.n - 1, Math.floor((r.left - b.cr.left + b.cb.gap / 2) / (b.cw + b.cb.gap)))) === b.c;
        const ar = rectsOn(a, b.p).find((r) => r.width > 0 && inCol(r)); // 前の段から続く項目は、この段の断片の箱を使う
        if (ar) { left = ar.left - pageLeft; width = ar.width; }
        else { left = Math.max(0, b.cr.left - pageLeft + b.c * (b.cw + b.cb.gap)); width = b.cw; }
      } else {
        /* 根のこのページの断片（高さのあるもの。前のページの末尾に高さ0の断片が出ることがある）。無ければ帯の最初の塊 */
        const rr = rectsOn(b.root, b.p).filter((r) => r.height > 0);
        const r0 = rr.length ? rr[0] : b.items[0].u.getClientRects()[0];
        top = Math.min(...(rr.length ? rr : [r0]).map((r) => r.top)) - pageTop;
        left = Math.max(0, r0.left - pageLeft); width = Math.min(r0.width, g.W - left); // 本文領域の幅を超えない（超えると印刷が縮小される）
      }
      box.style.cssText = `top:${px(top)};left:${px(left)};width:${px(width)}`;
      /* 帯の先頭の要素の上マージンを消す（上の余白・罫線のある要素の中までは降りない） */
      for (let e = box.firstElementChild; e; e = e.firstElementChild) {
        imp(e, 'margin-top', '0');
        const o = src.get(e); // out は表示されないので、元の要素の計算値で判定する
        if (!o) break;
        const st = win.getComputedStyle(o);
        if (parseFloat(st.paddingTop) > 0 || parseFloat(st.borderTopWidth) > 0) break;
      }
      /* 帯の末尾の要素の下マージンも消す（段組では段・ページの切れ目で消える。帯は絶対位置なので、後ろの帯の位置には影響しない） */
      for (let e = box.lastElementChild; e; e = e.lastElementChild) {
        imp(e, 'margin-bottom', '0');
        const o = src.get(e);
        if (!o) break;
        const st = win.getComputedStyle(o);
        if (parseFloat(st.paddingBottom) > 0 || parseFloat(st.borderBottomWidth) > 0) break;
      }
      frames[b.p].appendChild(box);
      b.box = box;
    });
    /* 段の罫線：段組の入れ物の断片ごとに、段の間に入れ物の断片の高さで描く */
    const ruled = new Set();
    for (const b of bands) {
      if (!b.cb || b.c !== 0) continue;
      const k = b.p + '|' + bands.indexOf(b);
      if (ruled.has(k)) continue;
      ruled.add(k);
      const st = win.getComputedStyle(b.cb.el);
      const rw = parseFloat(st.columnRuleWidth) || 0;
      if (!rw || st.columnRuleStyle === 'none') continue;
      const has = bands.some((o) => o.cb && o.cb.el === b.cb.el && o.p === b.p && o.c > 0);
      if (!has) continue; // 右の段が空なら罫線を描かない（段組と同じ）
      const pageLeft = g.x0 + b.p * g.stride, pageTop = pager.getBoundingClientRect().top;
      /* 罫線の高さ：このページの、この入れ物の段の中身の下端の最大まで（段組の罫線は段の中身の高さまで） */
      const rTop = b.cr.top != null ? b.cr.top - pageTop : 0;
      let rBot = rTop;
      for (const o of bands) {
        if (!o.cb || o.cb.el !== b.cb.el || o.p !== b.p) continue;
        for (const x of o.items) {
          let a = x.u; while (a.parentElement && a.parentElement !== b.cb.el) a = a.parentElement;
          for (const r of [...rectsOn(a, b.p), ...rectsOn(x.u, b.p)]) rBot = Math.max(rBot, r.bottom - pageTop);
        }
      }
      for (let c = 1; c < b.cb.n; c++) {
        const ru = out.createElement('div');
        ru.className = 'cr';
        ru.style.cssText = `top:${px(rTop)};height:${px(rBot - rTop)};left:${px(b.cr.left - pageLeft + c * (b.cw + b.cb.gap) - b.cb.gap / 2 - rw / 2)};border-left:${px(rw)} ${st.columnRuleStyle} ${st.columnRuleColor}`;
        frames[b.p].appendChild(ru);
      }
    }
    /* ページ・段をまたいで続く祖先：続きの側は上、続く前の側は下の余白・罫線を消す */
    for (const list of clonesOf.values()) {
      list.forEach(({ clone }, i) => {
        if (i > 0) { imp(clone, 'margin-top', '0'); imp(clone, 'padding-top', '0'); imp(clone, 'border-top-width', '0'); imp(clone, 'border-top-left-radius', '0'); imp(clone, 'border-top-right-radius', '0'); }
        if (i < list.length - 1) { imp(clone, 'margin-bottom', '0'); imp(clone, 'padding-bottom', '0'); imp(clone, 'border-bottom-width', '0'); imp(clone, 'border-bottom-left-radius', '0'); imp(clone, 'border-bottom-right-radius', '0'); }
      });
    }
    const st = out.createElement('style');
    st.textContent = `
/* ── 明示的なページ組（/pdf、キュー #483）：段組（column-count）を使わず、A4 1ページ＝固定寸法の枠に、実測の位置で帯・段を置く ── */
.pg { position: relative; width: ${px(g.W)}; height: ${px(g.H)}; overflow: visible; break-after: page; page-break-after: always; break-inside: avoid; page-break-inside: avoid; }
.pg:last-child { break-after: auto; page-break-after: auto; }
.pg > .bd { position: absolute; margin: 0; }
.pg > .cr { position: absolute; width: 0; }
main, .ents { -webkit-column-count: auto !important; column-count: auto !important; }
@media screen { .pg { outline: 0.3mm dashed #ccc; outline-offset: 0; } .pg + .pg { margin-top: 32mm; } }
`;
    out.head.appendChild(st);
    return { html: '<!doctype html>\n' + out.documentElement.outerHTML, why: '' };
  }

  const css = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

  function build(html, plan, label) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (doc.querySelector('body > .pg')) return buildPaged(doc, plan, label);
    const leaves = [...doc.querySelectorAll(Q.LEAF_SEL)];
    const { i0, i1, final } = plan;
    if (plan.whole) return html;
    const main = doc.querySelector('main');

    /* 外す前に、途中で切る側の入れ物（最後に残す塊の祖先で、後ろに塊が続くもの）を控える */
    const cut = [];
    if (i1 < leaves.length && i1 > i0) {
      for (let a = leaves[i1 - 1].parentElement; a && a !== main && a !== doc.body; a = a.parentElement) {
        if (leaves.slice(i1).some((l) => a.contains(l))) cut.push(a);
      }
    }
    const first = leaves[i0];
    leaves.forEach((el, i) => { if (i < i0 || i >= i1) el.remove(); });
    /* 空になった入れ物を片づける */
    for (const el of [...doc.querySelectorAll('.en .cs, .en .id, .en ul.here, article.en, div.ents, section.tx')]) {
      if (!el.querySelector(Q.LEAF_SEL) && !el.matches(Q.LEAF_SEL)) el.remove();
    }
    const imp = (el, prop, v) => el.style.setProperty(prop, v, 'important');
    if (i0 > 0) {
      for (const el of doc.querySelectorAll('header.cv, .howto')) el.remove();
      /* 一括生成ではページの先頭にあたる位置：先頭の塊とその祖先の上の余白をゼロにする */
      for (let a = first; a && a !== main && a !== doc.body; a = a.parentElement) imp(a, 'margin-top', '0');
    }
    for (const a of cut) { imp(a, 'padding-bottom', '0'); imp(a, 'margin-bottom', '0'); imp(a, 'border-bottom', '0'); imp(a, 'border-bottom-left-radius', '0'); imp(a, 'border-bottom-right-radius', '0'); }
    if (!final) { const f = doc.querySelector('footer.cr'); if (f) f.remove(); }

    /* 柱：右（ページ番号の手前）に「全体の何ページ目か」、中央に出典の要約（出典欄を載せない冊子のみ） */
    const st = doc.createElement('style');
    let extra = '';
    if (label) extra += `@page { @bottom-right { content: ${css(label)} counter(page) " / " counter(pages); } }\n`;
    if (!final) extra += `@page { @bottom-center { content: ${css('出典：NTSDB／Abbott-Smith／SBLGNT／MACULA Greek／GLAUx（CC BY-SA 4.0）')}; font-size: 5.6pt; color: #666; font-family: "Noto Serif CJK JP", "Noto Serif JP", serif; vertical-align: middle; } }\n`;
    st.textContent = extra;
    doc.head.appendChild(st);
    return '<!doctype html>\n' + doc.documentElement.outerHTML;
  }

  /* #483：明示的なページ組の切り出し。一括生成の枠（.pg）のうち from〜to だけを残す */
  function buildPaged(doc, plan, label) {
    if (plan.whole) return '<!doctype html>\n' + doc.documentElement.outerHTML;
    [...doc.querySelectorAll('body > .pg')].forEach((f, i) => { if (i + 1 < plan.from || i + 1 > plan.to) f.remove(); });
    if (!plan.final) { const f = doc.querySelector('footer.cr'); if (f) f.remove(); }
    const st = doc.createElement('style');
    let extra = '';
    if (label) extra += `@page { @bottom-right { content: ${css(label)} counter(page) " / " counter(pages); } }\n`;
    if (!plan.final) extra += `@page { @bottom-center { content: ${css('出典：NTSDB／Abbott-Smith／SBLGNT／MACULA Greek／GLAUx（CC BY-SA 4.0）')}; font-size: 5.6pt; color: #666; font-family: "Noto Serif CJK JP", "Noto Serif JP", serif; vertical-align: middle; } }\n`;
    st.textContent = extra;
    doc.head.appendChild(st);
    return '<!doctype html>\n' + doc.documentElement.outerHTML;
  }

  /* #484・#485：iOS（WebKit）で印刷するときの紙への載せ方。明示的なページ組（body > .pg）の HTML にだけ効く。枠の中の組版は変えない。
     WebKit の印刷（PrintContext）は、@page の寸法どおりにページを切らない：文書の幅（documentRect の幅。最低でも
     印刷可能幅の 1.25 倍）× 紙の印刷可能域の縦横比でページの高さを決め（整数 px に切り捨て）、その幅を紙の幅に縮めて載せる。
     枠（182×265mm）を A4・余白 16/14mm の印刷可能域（182×265mm）にちょうどで載せると、ページの高さは枠の高さを1px ほど下回り、
     さらに枠の下端の項目は下の余白・罫線が枠の下に数px 出ている（段組の段の切れ目で消える分。ローマ1:1 の1枚目で 5px）。
     その分が次の紙にこぼれ、枠の後の改ページでもう1枚進むので、枠ごとに白紙同然の紙が挟まる（2026-12-02 の実機の4ページ）。
     そこで iOS の印刷用ドキュメントでは：@page の余白を 0 にし、文書の幅を A4 の幅 210mm に固定し、枠の上・左に透明の罫
     （絶対位置の帯は罫の内側を基準にするので、枠の中の位置は変わらない）を置いて、紙の余白をつくる。
     #485：A4 前提（レターは対象外）。文書の幅＝紙の幅なので A4 の全面では縮尺 210/210＝100%。透明の罫の幅がそのまま刷り上がりの余白になる：
     上 16mm・左 14mm（右は 210−14−182＝14mm）＝設計どおりの余白（従来の @page の余白 16/14mm と同じ）。
     ページの高さ＝210mm×A4 の縦横比（1.414）＝297mm（切り捨てで 1px 未満減る）。枠の上端から中身の下端まで（16mm＋265mm＋はみ出し約 5px ≒ 282.3mm）を
     約 14mm の余裕で収める。レター（縦横比 1.29、ページの高さ約 272mm）では収まらず、こぼれが再発しうる（対象外）。
     #484 の値（幅 220mm・上 12mm・左 19mm）は A4 とレターの両対応で、A4 の縮尺が約 95% になっていた。柱（@page の余白の箱）は WebKit では出ない。 */
  const IOS_SHEET_MM = 210, IOS_TOP_MM = 16, IOS_FRAME_W_MM = 182;
  const IOS_SIDE_MM = (IOS_SHEET_MM - IOS_FRAME_W_MM) / 2; // 14
  function forIOSPrint(html) {
    if (typeof html !== 'string' || !/<div class="pg"/.test(html)) return html;
    const st = `<style>
/* ── iOS の印刷（/pdf、キュー #484・#485）：枠1つ＝A4 1枚・縮尺100%。@page の余白を 0、文書の幅を A4 の幅 ${IOS_SHEET_MM}mm に固定し、枠の上 ${IOS_TOP_MM}mm・左 ${IOS_SIDE_MM}mm を透明の罫で空ける ── */
@page { size: A4; margin: 0; }
html, body { margin: 0 !important; padding: 0 !important; }
body { width: ${IOS_SHEET_MM}mm !important; min-width: ${IOS_SHEET_MM}mm !important; }
.pg { box-sizing: content-box !important; border-style: solid; border-color: transparent; border-width: ${IOS_TOP_MM}mm 0 0 ${IOS_SIDE_MM}mm; }
</style>
`;
    const i = html.lastIndexOf('</head>');
    return i < 0 ? html : html.slice(0, i) + st + html.slice(i);
  }

  /* #485：iOS の別ウィンドウ印刷のあと、印刷用ドキュメントのタブが残る問題。
     印刷の完了（afterprint）でそのウィンドウ自身が閉じる試行をし、閉じられない場合に備えて、画面表示にだけ見える（印刷には出ない）
     「印刷が終わったら、このタブを閉じてください」の一文と、window.close() を呼ぶ閉じるボタンを置く。
     一文は body の先頭に置く（末尾に置くと .pg:last-child が外れ、最後の枠の後に改ページが入るため）。スクリプトは head に置く。
     印刷では display: none なので、紙面・ページ数は変わらない。別ウィンドウ印刷（iOS）の文書にだけ使う */
  /* #631：iOS で先に開いたウィンドウ（部分印刷）は、親側から print() を呼ぶと印刷シートが出ないことがあった。印刷用ドキュメント自身が、
     自分の load と フォント待ち（最長1.5秒）と描画2フレームのあとに自分の print() を1回だけ呼ぶ。失敗したら opener へ pdfPrintFailed を送る（枠を戻すため） */
  const AUTO_PRINT_SCRIPT = `<script>(function () {
  var done = false;
  function fire() {
    if (done) return; done = true;
    try { window.focus(); window.print(); } catch (e) { try { window.opener.postMessage({ pdfPrintFailed: 1 }, location.origin); } catch (_) { /* noop */ } }
  }
  function go() {
    setTimeout(fire, 1500);
    var f = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    f.then(function () { requestAnimationFrame(function () { requestAnimationFrame(function () { setTimeout(fire, 100); }); }); }, fire);
  }
  if (document.readyState === 'complete') go(); else addEventListener('load', go);
})();</script>
`;
  const IOS_CLOSE_TEXT = '印刷が終わったら、このタブを閉じてください';
  function withCloseNote(html, autoPrint) {
    if (typeof html !== 'string') return html;
    const h = html.lastIndexOf('</head>');
    const b = /<body[^>]*>/i.exec(html);
    if (h < 0 || !b || b.index < h) return html;
    const head = `<style>
/* ── 別ウィンドウ印刷のタブを閉じる案内（/pdf、キュー #485）：画面表示だけ。印刷には出ない ── */
.pdf-close { display: flex; align-items: center; gap: 4mm; flex-wrap: wrap; position: sticky; top: 0; z-index: 10; box-sizing: border-box; padding: 3mm 4mm; background: #f4f1ea; border-bottom: 0.3mm solid #bbb; font: 15px/1.5 "Noto Sans JP", "Hiragino Sans", sans-serif; color: #222; }
.pdf-close button { font: inherit; padding: 1.5mm 5mm; border: 0.3mm solid #888; border-radius: 1.5mm; background: #fff; color: #222; }
@media print { .pdf-close { display: none !important; } }
</style>
<script>addEventListener('afterprint', function () { try { window.close(); } catch (e) { /* noop */ } });</script>
${autoPrint ? AUTO_PRINT_SCRIPT : ''}`;
    const note = `<div class="pdf-close" role="note"><span>${IOS_CLOSE_TEXT}</span><button type="button" onclick="window.close()">閉じる</button></div>`;
    const at = b.index + b[0].length;
    return html.slice(0, h) + head + html.slice(h, at) + note + html.slice(at);
  }

  /* #781：アカウントに保存した冊子を開き直すとき、冊子には無いはずの要素・属性（スクリプト・埋め込み・イベント属性・http(s) 以外のリンク等）を落とす。
     保存した HTML は作った時点の中身のままなので、いまの組み立てが正しくても、開くときに確かめる。
     DOMParser の文書は動かない（スクリプトも読み込みも走らない）。落とすものが無ければ、渡された HTML をそのまま返す（紙面を変えない） */
  const SAVED_DROP = 'script,noscript,template,iframe,frame,frameset,object,embed,applet,base,form,svg,math,meta[http-equiv],link:not([rel="stylesheet"])';
  const URL_ATTRS = ['href', 'src', 'action', 'formaction', 'xlink:href', 'srcdoc'];
  function cleanSaved(html) {
    const doc = new DOMParser().parseFromString(String(html), 'text/html');
    let n = 0;
    doc.querySelectorAll(SAVED_DROP).forEach((e) => { e.remove(); n++; });
    doc.querySelectorAll('*').forEach((e) => {
      for (const a of [...e.attributes]) {
        const nm = a.name.toLowerCase();
        /* 冊子の URL は語ページへの https と、フォントの CSS（同じサイトの / で始まるパス）だけ */
        const bad = nm.startsWith('on') || (URL_ATTRS.includes(nm) && !/^(?:https?:\/\/|\/(?![\/\\]))/i.test(a.value));
        if (bad) { e.removeAttribute(a.name); n++; }
      }
    });
    return n ? '<!doctype html>\n' + doc.documentElement.outerHTML : html;
  }

  root.PdfPageSplit = { measure, build, paginate, forIOSPrint, withCloseNote, cleanSaved, IOS_SHEET_MM, IOS_TOP_MM, IOS_SIDE_MM, IOS_CLOSE_TEXT };
})(typeof globalThis !== 'undefined' ? globalThis : this);
