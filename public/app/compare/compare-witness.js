/**
 * compare-witness.js — 「関連」の「背景と証言」（キュー #948）。window.CompareWitness を公開する。
 *
 * 材料は PasteL の抜粋索引だけ（assets/data/pastel/。引き方は app/pastel/pastel-index.js、引用の書き方は pastel-collection.js）。
 * ここでは訳文も背景の説明も作らない。並べるのは、開いている範囲に当たる抜粋の出典と、索引にある下訳と、次の解釈史だけ。
 *
 *   ・1件の開き方は、この画面の面（パネル）か、新しいタブの単独ページ
 *   ・2つの見出しに分け、混ぜない：同時代・背景（ヨセフス）／後代の読み（教父）
 *   ・重なる抜粋は PasteL と同じ規則で畳む（PastelIndex.fold）。/pastel の上位5件の選び方は使わず、当たったものを全部出す
 *   ・並び：当たった最初の節 → 時代の層 → 抜粋ID。各見出しは LIMIT 件まで出し、残りは「もっと見る」
 *   ・解釈史（#986）：範囲が HISTORY の箇所と重なるとき、「後代の読み」の抜粋の後ろに1件として加える。本文はこのファイルにも公開ファイルにも置かず、
 *     資格のある利用者だけが読める表から d.getHistory で受け取る（読めないときは何も出さない）
 *   ・索引の節番号は口語訳（JA1955）。開いている箇所の節番号とそのまま突き合わせる
 *
 * 画面の状態（開いている抜粋・記録済みか）は compare-page.js が持つ。ここは読み込みと HTML だけ。
 */
(function (root) {
  'use strict';
  const DIR = '/assets/data/pastel/';
  const LIMIT = 5;
  const LANES = [['josephus', '同時代・背景', 'bg'], ['fathers', '後代の読み', 'later']];
  const NOTICE = '抜粋の訳文：GLAUx・First1KGreek の本文からの機械による下訳（CC BY-SA 4.0）';

  /* 解釈史のある箇所。key＝先頭の節、from・to＝箇所の初めと終わり [章, 節]（両端を含む）。開いている範囲と1節でも重なれば出す（#994） */
  const HISTORY = [
    { key: 'GEN.1.1', book: 'GEN', from: [1, 1], to: [2, 3] },
    { key: 'ISA.52.13', book: 'ISA', from: [52, 13], to: [53, 12] },
    { key: 'MAT.16.18', book: 'MAT', from: [16, 18], to: [16, 18] },
    { key: 'MAT.26.26', book: 'MAT', from: [26, 26], to: [26, 28] },
    { key: 'JHN.1.1', book: 'JHN', from: [1, 1], to: [1, 14] },
    { key: 'ROM.3.21', book: 'ROM', from: [3, 21], to: [3, 28] },
  ];
  const notAfter = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]);
  const historyAt = (r) => HISTORY.find((x) => x.book === r.book && notAfter(x.from, [Number(r.ch), r.to]) && notAfter([Number(r.ch), r.from], x.to));

  /* 「後代の読み」の見出し脇の「？」の文（#986。凍結文案）。解釈史がある箇所では2つ目を続ける */
  const HELP = '初代教会に近い時代の人たちが、この箇所をどう読んだかを見るための参考です。結論を示すものではありません。抜粋は未確認の下訳です。';
  const HELP_HISTORY = '解釈史は、時代と伝統による広がりを見て、注解書で確かめるための地図です。編集・未確認の要約で、出典を付けています。';

  function create(d) {
    const { esc, getJson, getHistory } = d;
    const P = root.PastelIndex, C = root.PastelCollection;

    const first = (e) => Math.min(...e.verses);
    const order = (a, b) => first(a) - first(b) || a.order - b.order || (a.id < b.id ? -1 : 1);

    /* r＝{ book, ch, from, to }。索引を読めないときは null（区画そのものを出さない） */
    async function load(r) {
      const index = await getJson(DIR + 'index.json');
      if (!index || !index.excerpts) return null;
      const all = P.find(index, r.book, r.ch, r.from, r.to);
      const lanes = LANES.map(([lane, title, key]) => ({ key, title, items: P.fold(all.filter((e) => e.lane === lane)).sort(order) }));
      const h = historyAt(r);
      const history = h && getHistory ? await getHistory(h.key) : null;
      if (history) lanes.find((l) => l.key === 'later').history = history;
      const excerpts = lanes.reduce((n, l) => n + l.items.length, 0);
      return { lanes, excerpts, total: excerpts + (history ? 1 : 0) };
    }
    const find = (data, id) => (data ? data.lanes.flatMap((l) => l.items).find((e) => e.id === id) || null : null);

    /* 「3節」「3–5節」「3・7節」 */
    function verseText(e) {
      const v = [...new Set(e.verses)].sort((a, b) => a - b), parts = [];
      for (const x of v) {
        const last = parts[parts.length - 1];
        if (last && x === last[1] + 1) last[1] = x; else parts.push([x, x]);
      }
      return parts.map(([a, z]) => (a === z ? String(a) : `${a}–${z}`)).join('・') + '節';
    }
    const metaHtml = (e) => `<span class="cmp-wit-meta"><span>${esc(verseText(e))}</span><span>${esc(e.gradeLabel)}</span><span class="app-chip">${esc(e.statusLabel)}</span></span>`;

    /* 開き方は2つ（「用例を調べる」「もう少し見る」と同じ）：本体＝この画面で全文、右端の ↗ と本体の Cmd/Ctrl クリック＝新しいタブ */
    function itemHtml(e, href) {
      return `<li class="cmp-link-i app-card app-card--sm" data-wit-item="${esc(e.id)}"><div class="cmp-wit-row">`
        + `<a class="cmp-link-go" data-wit="open" data-id="${esc(e.id)}" href="${esc(href)}"><span class="cmp-link-head"><span class="cmp-link-l">${esc(C.who(e))}</span></span>${metaHtml(e)}</a>`
        + `<a class="cmp-btn app-btn app-btn--sm app-btn--ghost app-btn--icon" data-wit-tab href="${esc(href)}" target="_blank" rel="noopener" aria-label="${esc(C.who(e))}（新しいタブで開く）" title="新しいタブで開く"><span class="cmp-ext" aria-hidden="true">↗</span></a>`
        + '</div></li>';
    }
    /* 解釈史（#986）。文案は受け取ったまま出す（行頭の「時代（伝統）：」を太字にし、URL をリンクにするだけ） */
    const linkify = (s) => esc(s).replace(/https:\/\/[A-Za-z0-9._~\/-]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
    function historyHtml(x) {
      const li = (t) => {
        const at = t.indexOf('：') + 1;
        return `<li class="cmp-link-i app-card app-card--sm"><p class="cmp-hist-t"><b>${esc(t.slice(0, at))}</b>${linkify(t.slice(at))}</p></li>`;
      };
      return `<section class="cmp-hist" data-history><h4 class="cmp-hist-h">${esc(x.title)}</h4><p class="cmp-hist-note">${esc(x.note)}</p><p class="cmp-hist-q">${esc(x.question)}</p>`
        + `<ol class="cmp-link-list">${x.items.map(li).join('')}</ol></section>`;
    }
    /* more＝「もっと見る」を押した見出し（Set の 'bg'｜'later'）。hrefOf＝抜粋ID → 単独ページの URL */
    function listHtml(data, more, hrefOf) {
      return data.lanes.filter((l) => l.items.length || l.history).map((l) => {
        const all = more.has(l.key), shown = all ? l.items : l.items.slice(0, LIMIT);
        const h3 = `<h3 class="cmp-xr-t">${esc(l.title)}（${l.items.length + (l.history ? 1 : 0)}件）</h3>`;
        const head = l.key !== 'later' ? h3 : `<div class="cmp-wit-h">${h3}<button type="button" class="cmp-btn app-btn app-btn--sm app-btn--ghost app-btn--icon" data-wit="help" aria-expanded="false" aria-label="後代の読みについて">？</button></div>`
          + `<p class="cmp-wit-help" hidden>${esc(HELP + (l.history ? HELP_HISTORY : ''))}</p>`;
        return `<div class="cmp-wit-lane" data-lane="${l.key}">${head}`
          + (shown.length ? `<ol class="cmp-link-list">${shown.map((e) => itemHtml(e, hrefOf(e.id))).join('')}</ol>` : '')
          + (shown.length < l.items.length ? `<p class="cmp-link-more-p"><button type="button" class="cmp-btn app-btn app-btn--sm" data-wit="more" data-lane="${l.key}">もっと見る（残り${l.items.length - shown.length}件）</button></p>` : '')
          + (l.history ? historyHtml(l.history) : '')
          + '</div>';
      }).join('');
    }

    async function textOf(e) {
      const f = await getJson(`${DIR}${e.file}.json`);
      return f && f.ja && f.ja[e.id] ? f.ja[e.id] : null;
    }
    function detailHtml(e, ja) {
      const lane = LANES.find((l) => l[0] === e.lane);
      return `<article class="cmp-wit-full" data-wit-full="${esc(e.id)}"><p class="cmp-wit-kind">${esc(lane ? lane[1] : '')}</p>`
        + `<h3 class="cmp-wit-who">${esc(C.who(e))}</h3>${metaHtml(e)}<p class="cmp-wit-era">時代の目安：${esc(e.era)}</p>`
        + `<p class="cmp-wit-text">${esc(ja)}</p>`
        + `<p class="cmp-link-src">出典 ${esc(e.source)} ・ ${esc(e.licence)} ／ 日本語は機械による${esc(e.statusLabel)}</p>`
        + `<p class="cmp-wit-act"><button type="button" class="cmp-btn app-btn app-btn--sm" data-wit="rec" data-id="${esc(e.id)}" disabled>記録する</button><span role="status" class="cmp-wit-msg"></span></p></article>`;
    }
    const copyText = (e, ja) => C.copyText(e, ja);

    return { load, find, listHtml, detailHtml, textOf, copyText };
  }

  root.CompareWitness = { create, NOTICE };
})(typeof window !== 'undefined' ? window : globalThis);
