#!/usr/bin/env node
/**
 * verify-billing-worker.mjs — /prep の有料化（キュー #594）のサーバー側（public/_worker.js の /api/billing/*）の単体検証
 *
 * Worker をそのまま import し、Stripe と Supabase への通信は globalThis.fetch の差し替えで模擬する（実際の Stripe・Supabase には接続しない）。
 * 確かめること：
 *   A. 設定が無い・本番の鍵（sk_live_）で許可（BILLING_ALLOW_LIVE=1）が無いときは 503 で何もしない（本番の課金は合図まで有効化しない）
 *   B. 申し込み：未ログインは 401／学生・無料モニター（#665）は 409（Stripe を通さない）／月・年の価格で Checkout を作る（顧客を作り user_id を結びつける・戻り先は /account）／既に有効なら 409／他のサイトからは 403
 *   C. お支払いの管理・解約：顧客があればカスタマーポータルの URL（戻り先 /account）／無ければ 404
 *   D. 通知：署名が無い・違う・古い（5分超）は 400 で書かない／正しい署名なら Stripe から最新の状態を取り直して subscriptions に書く
 *      （申し込み完了→active、解約予約→cancel_at_period_end、期間終了→canceled。期間の終わりは新しい API 版の items 側にも対応）
 *   E. GET などは 405。他の経路（語ページ・OGP）には影響しない
 *   F. /pdf のパック（キュー #634）：未ログイン 401・知らないパック 400・価格の設定が無ければ 503・既に使い放題なら 409／
 *      都度払いの Checkout（mode=payment・metadata に user_id・pack・kind・戻り先は /pdf の道だけ）／
 *      通知は Stripe から Checkout を取り直し、支払い済み・JPY・価格が合うときだけ台帳に記録（service_role の RPC）。再送しても二重に付与しない。
 *      サブスクの通知の処理は変わらない
 *
 * 実行：node tests/verify-billing-worker.mjs
 */
import assert from 'assert';
import crypto from 'crypto';

const worker = (await import('../public/_worker.js')).default;
const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const ORIGIN = 'https://moreskosh.com';
const ENV = {
  STRIPE_SECRET_KEY: 'sk_test_dummy', STRIPE_WEBHOOK_SECRET: 'whsec_testsecret', SUPABASE_SERVICE_ROLE_KEY: 'service-role-dummy',
  STRIPE_PRICE_MONTHLY: 'price_month', STRIPE_PRICE_YEARLY: 'price_year',
  STRIPE_PRICE_PDF_P25: 'price_p25', STRIPE_PRICE_PDF_P90: 'price_p90', STRIPE_PRICE_PDF_UNLIMITED: 'price_unl',
  ASSETS: { fetch: async () => new Response('asset', { status: 200 }) },
};
const USER = { id: '11111111-2222-3333-4444-555555555555', email: 'reader@example.com' };

/* 模擬：Supabase の subscriptions（1行の表）・is_student・/auth/v1/user と、Stripe の顧客・Checkout・ポータル・サブスクリプション */
function mock(state) {
  state.calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const method = init.method || 'GET';
    const h = new Headers(init.headers || {});
    const body = init.body;
    state.calls.push({ method, url: url.href, headers: Object.fromEntries(h), body });
    const j = (status, data) => new Response(data === undefined ? '' : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.origin === SB) {
      if (url.pathname === '/auth/v1/user') return h.get('Authorization') === 'Bearer good-token' ? j(200, USER) : j(401, { msg: 'bad' });
      if (url.pathname === '/rest/v1/rpc/is_student') return j(200, !!state.student);
      if (url.pathname === '/rest/v1/rpc/is_monitor') {  /* #665。monitorMissing：マイグレーション未実行（関数が無い＝404） */
        assert.strictEqual(h.get('Authorization'), 'Bearer good-token', 'モニターの判定は利用者自身のトークンで読む');
        return state.monitorMissing ? j(404, { code: 'PGRST202' }) : j(200, !!state.monitor);
      }
      if (url.pathname === '/rest/v1/rpc/pdf_credit_status') {
        assert.strictEqual(h.get('Authorization'), 'Bearer good-token', '残高は利用者自身のトークンで読む');
        return j(200, [state.credit || { balance: 0, yen_paid: 0, unlimited: false }]);
      }
      if (url.pathname === '/rest/v1/rpc/pdf_credit_record_purchase') {
        assert.strictEqual(h.get('apikey'), 'service-role-dummy', '購入の記録はサービスキーで');
        assert.strictEqual(h.get('Authorization'), 'Bearer service-role-dummy');
        const a = JSON.parse(body);
        if (state.userGone) return j(409, { code: '23503' });
        state.ledger = state.ledger || [];
        if (state.ledger.some((x) => x.p_session_id === a.p_session_id)) return j(200, false);
        state.ledger.push(a);
        return j(200, true);
      }
      if (url.pathname === '/rest/v1/subscriptions') {
        assert.strictEqual(h.get('apikey'), 'service-role-dummy', 'subscriptions はサービスキーで読み書きする');
        if (method === 'GET') {
          const uid = url.searchParams.get('user_id'); const cus = url.searchParams.get('stripe_customer_id');
          const r = state.row && ((uid && 'eq.' + state.row.user_id === uid) || (cus && 'eq.' + state.row.stripe_customer_id === cus)) ? [state.row] : [];
          return j(200, r);
        }
        if (method === 'POST') {
          const row = JSON.parse(body);
          if (state.userGone) return j(409, { code: '23503' });
          state.row = Object.assign({}, state.row || {}, row);
          state.writes = (state.writes || 0) + 1;
          return new Response('', { status: 201 });
        }
      }
      return j(404, {});
    }
    if (url.origin === 'https://api.stripe.com') {
      assert.strictEqual(h.get('Authorization'), 'Bearer sk_test_dummy');
      const form = new URLSearchParams(body || '');
      if (url.pathname === '/v1/customers' && method === 'POST') { state.customerForm = form; return j(200, { id: 'cus_New1' }); }
      if (url.pathname === '/v1/checkout/sessions' && method === 'POST') { state.checkoutForm = form; return j(200, { id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' }); }
      if (url.pathname === '/v1/billing_portal/sessions' && method === 'POST') { state.portalForm = form; return j(200, { url: 'https://billing.stripe.com/p/session/1' }); }
      if (url.pathname.startsWith('/v1/subscriptions/') && method === 'GET') return j(200, state.stripeSub);
      if (url.pathname.startsWith('/v1/checkout/sessions/') && method === 'GET') { state.sessionGetQuery = url.search; return j(200, state.stripeSession); }
      return j(404, { error: { message: 'not mocked' } });
    }
    throw new Error('想定外の通信: ' + url.href);
  };
}
const req = (path, opts = {}) => new Request(ORIGIN + path, Object.assign({ method: 'POST', headers: Object.assign({ Origin: ORIGIN, Authorization: 'Bearer good-token', 'Content-Type': 'application/json' }, opts.headers || {}) }, opts.body !== undefined ? { body: opts.body } : {}, opts.method ? { method: opts.method } : {}));
const call = async (r, env) => { const res = await worker.fetch(r, env || ENV); const t = await res.text(); return { status: res.status, data: t ? JSON.parse(t) : null }; };
function sign(raw, t, secret) {
  const sig = crypto.createHmac('sha256', secret || 'whsec_testsecret').update(`${t}.${raw}`).digest('hex');
  return `t=${t},v1=${sig}`;
}
const now = () => Math.floor(Date.now() / 1000);

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('PASS  ' + name); };

await ok('A 設定が無いときは 503（何もしない）', async () => {
  const s = {}; mock(s);
  const r = await call(req('/api/billing/checkout', { body: '{"plan":"monthly"}' }), { ASSETS: ENV.ASSETS });
  assert.strictEqual(r.status, 503); assert.strictEqual(r.data.error, 'billing_not_configured'); assert.strictEqual(s.calls.length, 0);
});
await ok('A 本番の鍵（sk_live_）は BILLING_ALLOW_LIVE=1 が無ければ使わない（本番の課金は合図まで有効化しない）', async () => {
  const s = {}; mock(s);
  const env = Object.assign({}, ENV, { STRIPE_SECRET_KEY: 'sk_live_x' });
  for (const p of ['/api/billing/checkout', '/api/billing/portal', '/api/billing/webhook']) {
    const r = await call(req(p, { body: '{"plan":"monthly"}' }), env);
    assert.strictEqual(r.status, 503, p); assert.strictEqual(r.data.error, 'live_billing_disabled');
  }
  assert.strictEqual(s.calls.length, 0, 'Stripe にも Supabase にも触れない');
});
await ok('B 申し込み：未ログイン（トークンなし・無効）は 401', async () => {
  const s = {}; mock(s);
  assert.strictEqual((await call(req('/api/billing/checkout', { body: '{"plan":"monthly"}', headers: { Authorization: '' } }))).status, 401);
  assert.strictEqual((await call(req('/api/billing/checkout', { body: '{"plan":"monthly"}', headers: { Authorization: 'Bearer bad' } }))).status, 401);
});
await ok('B 申し込み：学生は 409（Stripe を通さない）・知らないプランは 400', async () => {
  const s = { student: true }; mock(s);
  const r = await call(req('/api/billing/checkout', { body: '{"plan":"monthly"}' }));
  assert.strictEqual(r.status, 409); assert.strictEqual(r.data.error, 'student');
  assert.ok(!s.calls.some((c) => c.url.startsWith('https://api.stripe.com')), 'Stripe に問い合わせない');
  const s2 = {}; mock(s2);
  assert.strictEqual((await call(req('/api/billing/checkout', { body: '{"plan":"weekly"}' }))).status, 400);
});
await ok('B 申し込み：無料モニター（#665）は 409（Stripe を通さない）。判定の関数が無い（未実行）なら従来どおり申し込める', async () => {
  const s = { monitor: true }; mock(s);
  const r = await call(req('/api/billing/checkout', { body: '{"plan":"monthly"}' }));
  assert.strictEqual(r.status, 409); assert.strictEqual(r.data.error, 'monitor');
  assert.ok(!s.calls.some((c) => c.url.startsWith('https://api.stripe.com')), 'Stripe に問い合わせない');
  const s2 = { monitorMissing: true }; mock(s2);
  const r2 = await call(req('/api/billing/checkout', { body: '{"plan":"monthly"}' }));
  assert.strictEqual(r2.status, 200, '関数が無くても申し込みは止めない');
});
await ok('B 申し込み（月 ¥1,000）：顧客を作って user_id を結びつけ、定期支払いの Checkout の URL を返す。戻り先は /account', async () => {
  const s = {}; mock(s);
  const r = await call(req('/api/billing/checkout', { body: '{"plan":"monthly"}' }));
  assert.strictEqual(r.status, 200); assert.strictEqual(r.data.url, 'https://checkout.stripe.com/c/pay/cs_1');
  assert.strictEqual(s.customerForm.get('metadata[user_id]'), USER.id);
  assert.strictEqual(s.row.stripe_customer_id, 'cus_New1', '顧客 ID を先に記録（通知を利用者に結びつけるため）');
  const f = s.checkoutForm;
  assert.strictEqual(f.get('mode'), 'subscription'); assert.strictEqual(f.get('customer'), 'cus_New1');
  assert.strictEqual(f.get('line_items[0][price]'), 'price_month'); assert.strictEqual(f.get('line_items[0][quantity]'), '1');
  assert.strictEqual(f.get('client_reference_id'), USER.id); assert.strictEqual(f.get('subscription_data[metadata][user_id]'), USER.id);
  assert.strictEqual(f.get('success_url'), ORIGIN + '/account?billing=success'); assert.strictEqual(f.get('cancel_url'), ORIGIN + '/account?billing=cancel');
});
await ok('B 申し込み（年 ¥9,800）：既存の顧客を使い回す（顧客を作り直さない）', async () => {
  const s = { row: { user_id: USER.id, stripe_customer_id: 'cus_Old1', status: 'canceled' } }; mock(s);
  const r = await call(req('/api/billing/checkout', { body: '{"plan":"yearly"}' }));
  assert.strictEqual(r.status, 200); assert.ok(!s.customerForm);
  assert.strictEqual(s.checkoutForm.get('customer'), 'cus_Old1'); assert.strictEqual(s.checkoutForm.get('line_items[0][price]'), 'price_year');
});
await ok('B 申し込み：既に有効なら 409（二重に申し込ませない）・他のサイトからは 403', async () => {
  const s = { row: { user_id: USER.id, stripe_customer_id: 'cus_Old1', status: 'active' } }; mock(s);
  assert.strictEqual((await call(req('/api/billing/checkout', { body: '{"plan":"monthly"}' }))).data.error, 'already_subscribed');
  assert.strictEqual((await call(req('/api/billing/checkout', { body: '{"plan":"monthly"}', headers: { Origin: 'https://evil.example' } }))).status, 403);
});
await ok('C お支払いの管理・解約：顧客があればカスタマーポータルの URL（戻り先 /account）、無ければ 404', async () => {
  const s = { row: { user_id: USER.id, stripe_customer_id: 'cus_Old1', status: 'active' } }; mock(s);
  const r = await call(req('/api/billing/portal', { body: '{}' }));
  assert.strictEqual(r.status, 200); assert.strictEqual(r.data.url, 'https://billing.stripe.com/p/session/1');
  assert.strictEqual(s.portalForm.get('customer'), 'cus_Old1'); assert.strictEqual(s.portalForm.get('return_url'), ORIGIN + '/account');
  const s2 = {}; mock(s2);
  assert.strictEqual((await call(req('/api/billing/portal', { body: '{}' }))).status, 404);
});

const subObj = (over) => Object.assign({ id: 'sub_A1', customer: 'cus_New1', status: 'active', cancel_at_period_end: false, metadata: { user_id: USER.id }, items: { data: [{ price: { id: 'price_month' }, current_period_end: now() + 30 * 86400 }] } }, over);
const hook = (event, opts = {}) => {
  const raw = JSON.stringify(event);
  const t = opts.t || now();
  return req('/api/billing/webhook', { body: raw, headers: { Origin: '', Authorization: '', 'Stripe-Signature': opts.sig === undefined ? sign(raw, t, opts.secret) : opts.sig } });
};
await ok('D 通知：署名が無い・違う鍵・古い（5分超）は 400 で、何も書かない', async () => {
  const s = { stripeSub: subObj() }; mock(s);
  const ev = { type: 'customer.subscription.updated', data: { object: { id: 'sub_A1' } } };
  assert.strictEqual((await call(hook(ev, { sig: '' }))).status, 400);
  assert.strictEqual((await call(hook(ev, { secret: 'whsec_other' }))).status, 400);
  assert.strictEqual((await call(hook(ev, { t: now() - 600 }))).status, 400);
  assert.ok(!s.writes);
});
await ok('D 通知：申し込み完了（checkout.session.completed）→ 最新の状態を取り直し、active・月額・期間の終わりを書く', async () => {
  const s = { row: { user_id: USER.id, stripe_customer_id: 'cus_New1' }, stripeSub: subObj() }; mock(s);
  const r = await call(hook({ type: 'checkout.session.completed', data: { object: { mode: 'subscription', subscription: 'sub_A1', client_reference_id: USER.id } } }));
  assert.strictEqual(r.status, 200);
  assert.ok(s.calls.some((c) => c.url === 'https://api.stripe.com/v1/subscriptions/sub_A1'), 'Stripe から取り直す');
  assert.strictEqual(s.row.status, 'active'); assert.strictEqual(s.row.plan, 'monthly'); assert.strictEqual(s.row.stripe_subscription_id, 'sub_A1');
  assert.ok(new Date(s.row.current_period_end) > new Date(Date.now() + 29 * 86400e3)); assert.strictEqual(s.row.cancel_at_period_end, false);
});
await ok('D 通知：解約の予約（updated・cancel_at_period_end）→ 期間の終わりまでは active のまま予約だけ記録', async () => {
  const s = { row: { user_id: USER.id, stripe_customer_id: 'cus_New1', status: 'active' }, stripeSub: subObj({ cancel_at_period_end: true, current_period_end: now() + 5 * 86400, items: { data: [{ price: { id: 'price_year' } }] } }) }; mock(s);
  await call(hook({ type: 'customer.subscription.updated', data: { object: { id: 'sub_A1' } } }));
  assert.strictEqual(s.row.status, 'active'); assert.strictEqual(s.row.cancel_at_period_end, true); assert.strictEqual(s.row.plan, 'yearly');
});
await ok('D 通知：期間の終わり（deleted）→ canceled。metadata が無くても顧客 ID から利用者を引ける', async () => {
  const s = { row: { user_id: USER.id, stripe_customer_id: 'cus_New1', status: 'active' }, stripeSub: subObj({ status: 'canceled', metadata: {} }) }; mock(s);
  await call(hook({ type: 'customer.subscription.deleted', data: { object: { id: 'sub_A1' } } }));
  assert.strictEqual(s.row.status, 'canceled');
});
await ok('D 通知：関係ない種類は受け取るだけ・退会済みの利用者は書かずに 200（Stripe に再送させない）', async () => {
  const s = { stripeSub: subObj() }; mock(s);
  const r = await call(hook({ type: 'invoice.paid', data: { object: {} } }));
  assert.strictEqual(r.status, 200); assert.ok(!s.writes);
  const s2 = { stripeSub: subObj(), userGone: true }; mock(s2);
  assert.strictEqual((await call(hook({ type: 'customer.subscription.updated', data: { object: { id: 'sub_A1' } } }))).status, 200);
});
await ok('E GET は 405。課金以外の経路は従来どおり（静的アセットへ）', async () => {
  const s = {}; mock(s);
  assert.strictEqual((await worker.fetch(new Request(ORIGIN + '/api/billing/checkout'), ENV)).status, 405);
  const r = await worker.fetch(new Request(ORIGIN + '/ja/search'), ENV);
  assert.strictEqual(await r.text(), 'asset');
});

/* ───────── F. /pdf のパック（キュー #634） ───────── */
await ok('F パック：未ログイン 401・知らないパック 400・価格の設定が無ければ 503・既に使い放題なら 409（Stripe に触れない）', async () => {
  const s = {}; mock(s);
  assert.strictEqual((await call(req('/api/billing/pdf-checkout', { body: '{"pack":"p25"}', headers: { Authorization: '' } }))).status, 401);
  assert.strictEqual((await call(req('/api/billing/pdf-checkout', { body: '{"pack":"p40"}' }))).status, 400);
  const env = Object.assign({}, ENV, { STRIPE_PRICE_PDF_P90: '' });
  assert.strictEqual((await call(req('/api/billing/pdf-checkout', { body: '{"pack":"p90"}' }), env)).status, 503);
  const s2 = { credit: { balance: 0, yen_paid: 18000, unlimited: true } }; mock(s2);
  const r = await call(req('/api/billing/pdf-checkout', { body: '{"pack":"p25"}' }));
  assert.strictEqual(r.status, 409); assert.strictEqual(r.data.error, 'already_unlimited');
  assert.ok(!s2.calls.some((c) => c.url.startsWith('https://api.stripe.com')), 'Stripe に問い合わせない');
});
await ok('F パック：都度払いの Checkout（mode=payment・価格・metadata）を作る。既存の顧客を使い回す。戻り先は /pdf の道（元の冊子）に credit=… を付ける', async () => {
  const s = { row: { user_id: USER.id, stripe_customer_id: 'cus_Old1', status: 'active' } }; mock(s);
  const r = await call(req('/api/billing/pdf-checkout', { body: JSON.stringify({ pack: 'p90', returnPath: '/pdf?url=moreskosh.com%2FROM%2F1' }) }));
  assert.strictEqual(r.status, 200); assert.strictEqual(r.data.url, 'https://checkout.stripe.com/c/pay/cs_1');
  assert.ok(!s.customerForm, '顧客を作り直さない（サブスクが有効でもパックは買える）');
  const f = s.checkoutForm;
  assert.strictEqual(f.get('mode'), 'payment'); assert.strictEqual(f.get('customer'), 'cus_Old1');
  assert.strictEqual(f.get('line_items[0][price]'), 'price_p90'); assert.strictEqual(f.get('line_items[0][quantity]'), '1');
  assert.strictEqual(f.get('metadata[kind]'), 'pdf_credit'); assert.strictEqual(f.get('metadata[pack]'), 'p90'); assert.strictEqual(f.get('metadata[user_id]'), USER.id);
  assert.strictEqual(f.get('payment_intent_data[metadata][user_id]'), USER.id);
  assert.strictEqual(f.get('client_reference_id'), USER.id);
  assert.strictEqual(f.get('success_url'), ORIGIN + '/pdf?url=moreskosh.com%2FROM%2F1&credit=success');
  assert.strictEqual(f.get('cancel_url'), ORIGIN + '/pdf?url=moreskosh.com%2FROM%2F1&credit=cancel');
  const s2 = {}; mock(s2);
  await call(req('/api/billing/pdf-checkout', { body: JSON.stringify({ pack: 'unlimited', returnPath: 'https://evil.example/pdf' }) }));
  assert.strictEqual(s2.customerForm.get('metadata[user_id]'), USER.id, '顧客が無ければ作る');
  assert.strictEqual(s2.checkoutForm.get('line_items[0][price]'), 'price_unl');
  assert.strictEqual(s2.checkoutForm.get('success_url'), ORIGIN + '/pdf?credit=success', '他のサイト・/pdf 以外の戻り先は /pdf にする');
  const s3 = {}; mock(s3);
  assert.strictEqual((await call(req('/api/billing/pdf-checkout', { body: '{"pack":"p25"}', headers: { Origin: 'https://evil.example' } }))).status, 403);
});
const sess = (over) => Object.assign({ id: 'cs_test_P1', mode: 'payment', payment_status: 'paid', currency: 'jpy', amount_total: 3000, payment_intent: 'pi_P1', client_reference_id: USER.id, metadata: { kind: 'pdf_credit', user_id: USER.id, pack: 'p90' }, line_items: { data: [{ price: { id: 'price_p90' } }] } }, over);
const paidEvent = { type: 'checkout.session.completed', data: { object: { id: 'cs_test_P1', mode: 'payment' } } };
await ok('F 通知：支払い済みの Checkout を取り直し（line_items つき）、台帳に記録する。再送しても二重に付与しない', async () => {
  const s = { stripeSession: sess() }; mock(s);
  const r = await call(hook(paidEvent));
  assert.strictEqual(r.status, 200); assert.strictEqual(r.data.credited, true);
  assert.ok(/expand/.test(decodeURIComponent(s.sessionGetQuery)) && /line_items/.test(s.sessionGetQuery), 'line_items をつけて取り直す');
  assert.deepStrictEqual(s.ledger[0], { p_user: USER.id, p_pack: 'p90', p_yen_paid: 3000, p_session_id: 'cs_test_P1', p_payment_intent_id: 'pi_P1' });
  const r2 = await call(hook(paidEvent));
  assert.strictEqual(r2.status, 200); assert.strictEqual(r2.data.credited, false); assert.strictEqual(s.ledger.length, 1, '再送では足さない');
  assert.ok(!s.writes, 'subscriptions には書かない');
});
await ok('F 通知：未払い・JPY 以外・価格の不一致・知らないパック・pdf 以外の都度払いは記録しない（200 で受け取るだけ）', async () => {
  for (const [over, why] of [[{ payment_status: 'unpaid' }, 'unpaid'], [{ currency: 'usd' }, 'currency'], [{ line_items: { data: [{ price: { id: 'price_p25' } }] } }, 'price_mismatch'],
    [{ metadata: { kind: 'pdf_credit', user_id: USER.id, pack: 'p1000' } }, 'unknown_pack'], [{ metadata: {} }, 'not_pdf_credit']]) {
    const s = { stripeSession: sess(over) }; mock(s);
    const r = await call(hook(paidEvent));
    assert.strictEqual(r.status, 200); assert.strictEqual(r.data.ignored, why, why); assert.ok(!s.ledger, why);
  }
  const s = { stripeSession: sess({ payment_status: 'paid' }) }; mock(s);
  const r = await call(hook({ type: 'checkout.session.async_payment_succeeded', data: { object: { id: 'cs_test_P1', mode: 'payment' } } }));
  assert.strictEqual(r.data.credited, true, '後払いの支払い完了でも記録する');
  const s2 = { stripeSession: sess(), userGone: true }; mock(s2);
  assert.strictEqual((await call(hook(paidEvent))).status, 200, '退会済みは書かずに 200');
});
await ok('F 通知：サブスクの申し込み完了は従来どおり subscriptions に書く（パックの処理に入らない）', async () => {
  const s = { row: { user_id: USER.id, stripe_customer_id: 'cus_New1' }, stripeSub: subObj() }; mock(s);
  await call(hook({ type: 'checkout.session.completed', data: { object: { mode: 'subscription', subscription: 'sub_A1', client_reference_id: USER.id } } }));
  assert.strictEqual(s.row.status, 'active'); assert.ok(!s.ledger); assert.ok(!s.sessionGetQuery);
});

console.log(`\n${n}/20 PASS`);
