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
 */
(function (root) {
  'use strict';
  const Q = root.PdfQuota;

  const GAP_MM = 10;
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
          const pageOf = (x) => Math.floor((x - x0 + 0.5) / stride) + 1;
          const leaves = [];
          for (const el of doc.querySelectorAll(Q.LEAF_SEL)) {
            const rs = [...el.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
            if (!rs.length) { leaves.push({ f: leaves.length ? leaves[leaves.length - 1].l : 1, l: leaves.length ? leaves[leaves.length - 1].l : 1 }); continue; }
            leaves.push({ f: pageOf(rs[0].left), l: pageOf(rs[rs.length - 1].left) });
          }
          const pages = Math.max(1, Math.round((pager.scrollWidth + gap) / stride));
          const main = doc.querySelector('main'); // #482：本文ブロック（section.tx）も main の中にある
          fin(resolve, { pages, leaves, sig: `${pages}:${leaves.length}:${djb2(main ? main.textContent : '')}` });
        } catch (e) { fin(reject, e); }
      }, { once: true });
      fr.srcdoc = html; // 先に設定してから挿入する（挿入時の about:blank の load と取り違えない）
      document.body.appendChild(fr);
    });
  }

  const css = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

  function build(html, plan, label) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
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
    for (const a of cut) { imp(a, 'padding-bottom', '0'); imp(a, 'margin-bottom', '0'); imp(a, 'border-bottom', '0'); }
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

  root.PdfPageSplit = { measure, build };
})(typeof globalThis !== 'undefined' ? globalThis : this);
