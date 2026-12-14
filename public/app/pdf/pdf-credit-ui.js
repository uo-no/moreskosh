/**
 * pdf-credit-ui.js — /pdf の有料分の画面の文言と判断（キュー #635）。DOM 非依存（Node からも読める）。
 *
 * 基盤（台帳・Stripe・残高API）は #634（docs/development/pdf-credit.md）。ここは画面に出す文だけを持つ。
 * 割り振りの判断は pdf-quota.js の planPaid（無料枠が先・有料分は1回10ページ分まで）。ここでは数えない。

 * 購入の欄そのものは /pdf/pricing（pdf-pricing-page.html・app/pdf/pdf-pricing.js。キュー #659）。/pdf には残高・見込み・購入ページへのリンクだけが残る。
 * 返金の文言は凍結（キュー #635）。一字一句変えない。
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PdfCreditUi = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* 凍結：返金の文言（キュー #635） */
  const REFUND_TEXT = '購入したページ分は期限なく使えます。生成が完了した分の返金には応じません。生成に失敗した場合は、引いたページ分を戻します。未使用のまま誤って購入した場合は、購入から8日以内にご連絡いただければ未使用分を返金します。サービスを終了する場合は、未使用分を払い戻します。';

  /* パック（表示用。金額・中身の正は Account.pdfCredits.PACKS と台帳の関数。テストで一致を確かめる）。価格はすべて税込 */
  const PACKS = [
    { id: 'p25', label: '25ページ分', yen: 1000, detail: '25ページ分' },
    { id: 'p90', label: '90ページ分', yen: 3000, detail: '75ページ分＋ボーナス15ページ分' },
    { id: 'unlimited', label: '使い放題（買い切り）', yen: 15000, detail: '将来のデータ更新も含みます' },
  ];
  const yen = (n) => '¥' + Number(n).toLocaleString('en-US');

  /* 残高の表示（ログイン中で、読めたときだけ）。読めない・未ログインは null（何も出さない） */
  function balanceText(credit) {
    if (!credit) return null;
    if (credit.unlimited) return '使い放題';
    return `ページ分の残高 ${Math.max(0, Math.floor(Number(credit.balance) || 0))}ページ分`;
  }

  /* 生成前の見込み（planPaid の結果）。有料分を使う・使い放題で無料枠の先まで印刷するときだけ出す。それ以外は null（静寂） */
  function planText(plan) {
    if (!plan) return null;
    if (plan.unlimited) {
      return plan.free > 0 ? `無料枠 ${plan.free} ページ＋使い放題で、最後まで印刷します（有料分は引きません）` : '使い放題で、最後まで印刷します（有料分は引きません）';
    }
    if (plan.paid > 0) {
      const base = `無料枠 ${plan.free} ページ＋有料分 ${plan.paid} ページ分を使います`;
      return plan.dec && plan.dec.final === false ? `${base}（残高の分までです。残りは続きから）` : base;
    }
    return null;
  }

  /* 購入の導線を出すか：無料枠・残高を使い切って続きが残るとき。使い放題・試用・上限なしでは出さない */
  /* 購入導線の表示スイッチ（キュー #673）。購入は2026-12-13から隠蔽中（/pdf/pricing は転送）。再開するときは true に戻す */
  const PURCHASE_LINKS_VISIBLE = false;

  function showBuy(ctx) {
    return PURCHASE_LINKS_VISIBLE && !!ctx && !ctx.unlimited && !ctx.noLimit;
  }

  /* 打ち切りの画面に添える文（文言は実装時にユーザー確認：キュー #635。ここは暫定案） */
  const BUY_LEAD = 'ページ分を購入すると、今日のうちに続きを作れます。';
  const BUY_NEED_LOGIN = '購入にはログインが必要です。';

  /* 購入の直後の表示 */
  const TEXT_PENDING = 'お支払いを受け付けました。ページ分の残高に反映しています…';
  const TEXT_PENDING_LATE = '反映に少し時間がかかっています。しばらくしてからページを再読み込みすると、残高を確かめられます。';
  const TEXT_CANCEL = 'お支払いは完了していません（購入は行われていません）。';
  const textReflected = (credit) => (credit && credit.unlimited ? '使い放題になりました。' : `ページ分を残高に反映しました（残高 ${credit ? credit.balance : 0}ページ分）。`);

  function errText(e) {
    const code = (e && (e.code || e.error_code)) || '';
    if (code === 'billing_not_configured' || code === 'live_billing_disabled') return 'ページ分の購入の受け付けは、まだ始まっていません。';
    if (code === 'already_unlimited') return 'すでに使い放題です。購入は要りません。';
    if (code === 'not_signed_in') return 'ログインしてから購入してください。';
    return '購入の画面を開けませんでした。時間をおいて、もう一度お試しください。';
  }

  /* 購入の前に控えた値（購入ページ /pdf/pricing が書き、/pdf も読む。同じキー）。24時間で失効。使えない環境では何もしない */
  const PENDING_KEY = 'pdf_credit_pending_v1';
  function readPending() { try { const p = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); return p && Date.now() - p.ts < 864e5 ? p : null; } catch (_) { return null; } }
  function writePending(p) { try { if (p) localStorage.setItem(PENDING_KEY, JSON.stringify(p)); else localStorage.removeItem(PENDING_KEY); } catch (_) { /* 使えなくても続ける */ } }

  /* 購入の反映の確認：購入前に控えた値（pending）と今の残高を比べる。反映済みなら true */
  function reflected(pending, credit) {
    if (!pending || !credit) return false;
    if (pending.yen_paid == null) return !!credit.unlimited || Number(credit.yen_paid) > 0; // 購入前の控えがない（別の端末・控えが消えた）：支払いの記録が1件でもあれば反映済みとみなす
    if (credit.unlimited && !pending.unlimited) return true;
    return Number(credit.yen_paid) > Number(pending.yen_paid || 0);
  }

  /* /account の履歴の1行の文（kind：purchase／bonus／consume／restore／refund／adjust） */
  const KIND_JA = { purchase: '購入', bonus: 'ボーナス', consume: '使用', restore: '戻し', refund: '返金', adjust: '調整' };
  const PACK_JA = { p25: '25ページ分', p90: '90ページ分', unlimited: '使い放題' };
  function historyLine(r) {
    const kind = KIND_JA[r.kind] || r.kind;
    const pages = Number(r.pages) || 0;
    const parts = [kind];
    if (r.pack && PACK_JA[r.pack]) parts.push(PACK_JA[r.pack]);
    if (pages) parts.push(`${pages > 0 ? '+' : '−'}${Math.abs(pages)}ページ分`);
    if (Number(r.yen_paid)) parts.push(`${Number(r.yen_paid) > 0 ? '' : '−'}${yen(Math.abs(Number(r.yen_paid)))}`);
    return parts.join('　');
  }

  /* 退会の確認に出す、残高の説明（残高がないときは null） */
  function deleteWarn(credit) {
    if (!credit) return null;
    if (credit.unlimited) return '使い放題の権利と、購入・使用の記録（台帳）が消えます。元に戻せず、返金もしません。';
    if (Number(credit.balance) > 0) return `未使用のページ分が ${Number(credit.balance)}ページ分あります。退会すると、ページ分も購入・使用の記録（台帳）も消えます。元に戻せず、返金もしません。`;
    return null;
  }

  return { PURCHASE_LINKS_VISIBLE, REFUND_TEXT, PACKS, yen, balanceText, planText, showBuy, BUY_LEAD, BUY_NEED_LOGIN, TEXT_PENDING, TEXT_PENDING_LATE, TEXT_CANCEL, textReflected, errText, PENDING_KEY, readPending, writePending, reflected, historyLine, deleteWarn, KIND_JA };
});
