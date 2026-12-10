/**
 * pdf-quota.js — /pdf の「1日3ページ」の制限と、続きから作る方式の判断（キュー #466）
 *
 * DOM に依存しない（Node の検証からも使う）。ページの数え方・冊子の切り出しは app/pdf/page-split.js（ブラウザ）が担当し、
 * ここは「今日あと何ページ作れるか」「どこからどこまでを今回の冊子にするか」を決めるだけ。
 *
 * 考え方（ブラウザ側の緩い実装。ユーザーが保存データを消せば枠は戻る。登録・ライブラリ・課金は持たない）：
 *   - 冊子は一括で組み、印刷レイアウトのページ数を測る（page-split.js）。1ページ＝一括生成で数えた A4 の1ページ。
 *   - 今回の冊子は、一括生成のページの切れ目で区切る。そうすると、分割した冊子のページ数の合計は一括生成のページ数に等しい
 *     （区切りの前後で流れ方が変わらないため）。
 *   - 続きは、同じ入力を別の日（枠が戻った後）にもう一度作ると、前回の終わりの次の塊から始まる。
 *
 * info（page-split.js の measure の結果）：
 *   { pages: N, sig: 内容の指紋, leaves: [{ f: 最初のページ, l: 最後のページ }, …] }  leaves は本文の塊（見出し・語義・用例など）を流れの順に
 *
 * decide(info, prog, used, daily) → { kind:'limit' } | { kind:'chunk', i0, i1, from, to, pages, final, whole, clean, resumed, next }
 *   i0〜i1 が今回の塊の範囲（i1 は含まない）。from〜to が一括生成でのページ。final は最後までという意味（出典欄を載せる）。
 *   whole は一括生成そのもの（何も削らない）。clean は区切りが一括生成のページの切れ目と一致している、という意味。
 *   next は次回の開始位置（{ leaf, page }）。final のときは無い。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PdfQuota = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DAILY_PAGES = 3;
  const USAGE_KEY = 'pdf_quota_v1';
  const PROGRESS_KEY = 'pdf_progress_v1';
  const MAX_PROGRESS = 20;
  /* 試用モード（キュー #480）：クエリ trial=family2026 で有効化し、このキーに "1" を保存して以後そのブラウザでは上限なし */
  const TRIAL_KEY = 'pdf_trial_v1';
  const TRIAL_TOKEN = 'family2026';

  /* 本文の塊（これ以上は分けない単位）。冊子の組版（booklet-builder.js）の末端の要素。
     これらで本文の文字がすべて覆われること（page-split.js の検証で確かめる）。
     #482：箇所中心形の文ごとの本文ブロック（main の中の section.tx）の節（1節＝1塊。文の途中で切れる節はその部分が1塊） */
  const LEAF_SEL = '.tx .ba-h, .tx .vs, .en .hw, .en .cl, .en .df, .en .ex, .en .rl, .en .ot, .en .fm, .en .url, .en .id, .en ul.here > li';

  const pad = (n) => String(n).padStart(2, '0');
  const today = (d) => { d = d || new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

  /* ───────── 分割の判断 ───────── */
  function decide(info, prog, used, daily) {
    daily = daily == null ? DAILY_PAGES : daily;
    const remaining = daily - (used || 0);
    if (remaining <= 0) return { kind: 'limit' };
    const L = info.leaves, N = info.pages;
    if (!L.length) return { kind: 'chunk', i0: 0, i1: 0, from: 1, to: N, pages: N, final: true, whole: true, clean: true, resumed: false };

    let i0 = 0, resumed = false;
    if (prog && prog.sig === info.sig && Number.isInteger(prog.leaf) && prog.leaf > 0 && prog.leaf < L.length) { i0 = prog.leaf; resumed = true; }
    const from = i0 === 0 ? 1 : L[i0].f;

    /* 残りが今日の枠に収まる：最後まで（出典欄つき）。続きが無く最初からなら一括生成そのもの */
    if (N - from + 1 <= remaining) {
      return { kind: 'chunk', i0, i1: L.length, from, to: N, pages: N - from + 1, final: true, whole: i0 === 0, clean: true, resumed };
    }

    const q = from + remaining - 1; // 今日の枠の最後のページ（一括生成のページ番号）
    const tail = (i1, to, clean) => {
      if (i1 >= L.length) { // 塊は尽きたが出典欄が次のページに回る：出典欄までを今回に含める（最大1ページはみ出す）
        return { kind: 'chunk', i0, i1: L.length, from, to: N, pages: N - from + 1, final: true, whole: i0 === 0, clean: true, resumed, overrun: N - from + 1 > remaining };
      }
      return { kind: 'chunk', i0, i1, from, to, pages: to - from + 1, final: false, whole: false, clean, resumed, next: { leaf: i1, page: L[i1].f } };
    };

    /* 一括生成のページの切れ目（前のページで終わる塊と、次のページで始まる塊の間）を、枠の最後から手前へ探す */
    for (let p = q; p >= from; p--) {
      let i1 = i0;
      while (i1 < L.length && L[i1].f <= p) i1++;
      if (i1 <= i0) continue;
      let clean = true;
      for (let k = i0; k < i1; k++) if (L[k].l > p) { clean = false; break; }
      if (clean) return tail(i1, p, true);
    }

    /* 切れ目がページをまたぐ塊に当たる場合だけ：枠に収まる塊までを今回にし、またぐ塊は次回の先頭に回す
       （この場合、合計ページ数は一括生成より増えうる。最低1塊は進める） */
    let i1 = i0;
    while (i1 < L.length && L[i1].l <= q) i1++;
    if (i1 === i0) i1 = i0 + 1;
    const to = Math.max(L[i1 - 1].l, from);
    return tail(i1, to, false);
  }

  /* ───────── 保存（ブラウザの localStorage。使えないときは枠なしで続ける＝緩い実装） ───────── */
  function readJson(storage, key) {
    try { const s = storage.getItem(key); return s ? JSON.parse(s) : null; } catch (_) { return null; }
  }
  function writeJson(storage, key, v) {
    try { if (v == null) storage.removeItem(key); else storage.setItem(key, JSON.stringify(v)); return true; } catch (_) { return false; }
  }
  /* 試用モードか。search に trial=<トークン> があれば保存して有効化。無い・違うときは保存済みの印だけを見る（従来動作は変えない） */
  function isTrial(storage, search) {
    let t = null;
    try { t = new URLSearchParams(search || '').get('trial'); } catch (_) { /* noop */ }
    if (t === TRIAL_TOKEN) { writeJson(storage, TRIAL_KEY, '1'); return true; }
    return readJson(storage, TRIAL_KEY) === '1';
  }
  /* 今日使ったページ数（日付が変わっていれば0） */
  function usedToday(storage, date) {
    const u = readJson(storage, USAGE_KEY);
    return u && u.date === date && Number.isFinite(u.used) ? u.used : 0;
  }
  function addUsed(storage, date, pages) {
    writeJson(storage, USAGE_KEY, { date, used: usedToday(storage, date) + pages });
  }
  const progressOf = (storage, key) => { const m = readJson(storage, PROGRESS_KEY) || {}; return m[key] || null; };
  function setProgress(storage, key, v) {
    const m = readJson(storage, PROGRESS_KEY) || {};
    if (v == null) delete m[key]; else m[key] = Object.assign({}, v, { ts: Date.now() });
    const keys = Object.keys(m).sort((a, b) => m[b].ts - m[a].ts);
    for (const k of keys.slice(MAX_PROGRESS)) delete m[k];
    writeJson(storage, PROGRESS_KEY, Object.keys(m).length ? m : null);
  }
  /* 続きの照合用のキー：冊子の題と収録の規模。内容の指紋（info.sig）が違えば続きとして使わない */
  const keyOf = (title, stats) => `${title}|${stats ? stats.headwords : ''}|${stats ? stats.tokens : ''}`;

  /* 凍結文案（ユーザー決定、キュー #466・#477）。画面の説明文はここと pdf-page.html の2箇所だけ */
  const TEXT_CUT_A = '今日の分（3ページ）はここまでです。残りは明日、続きから印刷できます。';
  const TEXT_CUT_B = '今日の印刷分（3ページ）は終わりました。この冊子の印刷は明日できます。';
  const TEXT_STANDALONE = 'ホーム画面のウェブアプリからは印刷できません。Safari で moreskosh.com/pdf を開いて印刷してください。';
  const TEXT_DONE = '今日の印刷分は終わりました';
  const textLeft = (n) => `今日の印刷分 あと${n}ページ`;
  const TEXT_TRIAL = '試用中（上限なし）';
  const TEXT_NOTE = '必要な分だけを取り出して使う形にしています。印刷は1日3ページまでです。';

  return { DAILY_PAGES, USAGE_KEY, PROGRESS_KEY, LEAF_SEL, today, decide, usedToday, addUsed, progressOf, setProgress, keyOf, TEXT_CUT_A, TEXT_CUT_B, TEXT_STANDALONE, TEXT_DONE, textLeft, TEXT_NOTE, TRIAL_KEY, TRIAL_TOKEN, TEXT_TRIAL, isTrial };
});
