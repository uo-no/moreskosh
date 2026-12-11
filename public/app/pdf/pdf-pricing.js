/**
 * pdf-pricing.js — /pdf/pricing（ページ分の購入欄）の画面（キュー #659）
 *
 * 購入欄は /pdf から分けた（道具の画面に価格を全文で載せない）。文言・価格・返金条件は #635 のまま。
 * 購入の流れは変えない：Account.pdfCredits.checkout（Stripe の都度払い）→ 戻り（credit=success|cancel）→ 残高への反映の確認。
 * 戻り先は今のページ（/pdf/pricing?url=…）。「← Make PDF に戻る」で元の冊子（url=…）の /pdf へ戻る。
 * 購入前の控えは /pdf と同じキー（PdfCreditUi.readPending／writePending）：購入ページから先に戻っても /pdf が続きを確かめる。
 * 表示だけ。判断（反映済みか・文言）は app/pdf/pdf-credit-ui.js、引き落としはサーバー（docs/development/pdf-credit.md）。
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const U = window.PdfCreditUi;
  if (!U) return;
  let acctCredit = null;

  const loggedIn = () => !!(window.Account && window.Account.user && window.Account.user());
  const loginHref = () => '/account?return=' + encodeURIComponent(location.pathname + location.search);
  function creditMsg(t) { const e = $('pdf-credit-msg'); e.textContent = t || ''; e.hidden = !t; }
  function buyMsg(t) { const e = $('pdf-buy-msg'); e.textContent = t || ''; e.hidden = !t; }

  /* 元の冊子（url=…）へ戻るリンク */
  (function backLink() {
    const u = new URLSearchParams(location.search).get('url');
    if (u) $('pdf-back').setAttribute('href', '/pdf?url=' + encodeURIComponent(u));
  })();

  function renderCredit() {
    const user = loggedIn();
    const unl = !!(user && acctCredit && acctCredit.unlimited);
    const bt = user ? U.balanceText(acctCredit) : null;
    $('pdf-balance').textContent = bt || '';
    $('pdf-balance').hidden = !bt;
    /* 使い放題なら購入の導線を隠す。未ログインは「ログインして購入」 */
    $('pdf-packs').hidden = unl;
    $('pdf-buy-unlimited').hidden = !unl;
    document.querySelectorAll('[data-buy]').forEach((b) => { b.textContent = user ? '購入する' : 'ログインして購入'; });
  }

  document.querySelectorAll('[data-buy]').forEach((b) => b.addEventListener('click', () => buy(b.dataset.buy, b)));
  async function buy(pack, btn) {
    if (!loggedIn()) { location.href = loginHref(); return; }
    const A = window.Account.pdfCredits;
    if (!A) return;
    buyMsg('');
    btn.disabled = true;
    try {
      const st = await A.status();
      U.writePending({ ts: Date.now(), pack, yen_paid: st ? st.yen_paid : 0, balance: st ? st.balance : 0, unlimited: !!(st && st.unlimited) });
      await A.checkout(pack); // Stripe の画面へ移る（戻りは今のページ /pdf/pricing?… ＋ credit=success|cancel）
    } catch (e) {
      U.writePending(null);
      buyMsg(U.errText(e));
      btn.disabled = false;
    }
  }

  /* 購入から戻った直後の表示（credit=success|cancel）。クエリは外す（url= は残す＝元の冊子に戻れる） */
  (function takeReturn() {
    const q = new URLSearchParams(location.search);
    const r = q.get('credit');
    if (!r) return;
    q.delete('credit');
    try { history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q.toString() : '')); } catch (_) { /* noop */ }
    if (r === 'cancel') { U.writePending(null); creditMsg(U.TEXT_CANCEL); return; }
    if (r === 'success') { if (!U.readPending()) U.writePending({ ts: Date.now() }); creditMsg(U.TEXT_PENDING); }
  })();

  /* 購入の反映を確かめる：最長30秒（3秒おき）。反映されなければ「少し時間がかかっています」を出して、控えは残す（再読み込みで続きを確かめる） */
  let settling = false;
  async function settlePending() {
    const pend = U.readPending();
    if (!pend || settling || !loggedIn() || !window.Account.pdfCredits) return;
    settling = true;
    try {
      creditMsg(U.TEXT_PENDING);
      for (let i = 0; i < 10; i++) {
        const v = i === 0 ? acctCredit : await window.Account.pdfCredits.status();
        if (U.reflected(pend, v)) { acctCredit = v; U.writePending(null); renderCredit(); creditMsg(U.textReflected(v)); return; }
        await new Promise((r) => setTimeout(r, 3000));
      }
      creditMsg(U.TEXT_PENDING_LATE);
    } finally { settling = false; }
  }

  { const ah = document.querySelector('[data-account-header]'); if (ah && window.AccountBadge) window.AccountBadge.mountHeader(ah); }
  /* ログイン状態が変わるたびに残高を読み直す（ログアウト・別アカウントでは null）。読めなければ null＝残高は出さない */
  if (window.Account && window.Account.pdfCredits) {
    let seq = 0;
    window.Account.onChange(async (st) => {
      const n = ++seq;
      const v = st && st.user ? await window.Account.pdfCredits.status() : null;
      if (n !== seq) return;
      acctCredit = v;
      renderCredit();
      settlePending();
    });
    window.Account.init();
  }
  renderCredit();
})();
