#!/usr/bin/env node
/**
 * verify-billing-worker.mjs — /prep のサブスクリプション（キュー #594）の Worker 側（public/_worker.js の /api/billing/*）の検証
 *
 * 実際の Stripe・Supabase には接続しない。globalThis.fetch を差し替え、Stripe（顧客・決済画面・サブスクリプション・お支払いの管理画面）と
 * Supabase（auth/v1/user・prep_subscriptions）を手元の模擬で返す。Webhook は本物と同じ形の署名（HMAC-SHA256）を付けて送る。
 *
 * 流れ：申し込む → 決済の完了の知らせ → 有効 → 解約の予約 → 期間の終わりの知らせ（canceled）→ 書き出し専用（無効）
 * ほか：署名の誤り・古い知らせ・本番キーの合図・戻り先の検査・退会前の解約・設定なし
 *
 * 実行：node tests/verify-billing-worker.mjs
 */
import worker from '../public/_worker.js';

const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const ORIGIN = 'https://moreskosh.pages.dev';
const USER = { id: 'aaaaaaaa-0000-0000-0000-000000000001', email: 'reader@example.com' };
const ENV = {
  STRIPE_SECRET_KEY: 'sk_test_dummy',
  STRIPE_WEBHOOK_SECRET: 'whsec_dummy',
  STRIPE_PRICE_MONTHLY: 'price_month',
  STRIPE_PRICE_YEARLY: 'price_year',
  SUPABASE_SECRET_KEY: 'sb_secret_dummy',
  PREP_PAYWALL: 'on',
};

/* ───────── 模擬：Stripe と Supabase ───────── */
const db = new Map();          // user_id → 行
const stripeSubs = new Map();  // sub id → サブスクリプション
const log = [];
let seq = 0;
const NOW = Math.floor(Date.now() / 1000);

function subObject(id, customer, price, status, extra) {
  return Object.assign({ id, object: 'subscription', customer, status, metadata: { user_id: USER.id }, cancel_at_period_end: false, cancel_at: null,
    items: { data: [{ price: { id: price, recurring: { interval: price === 'price_year' ? 'year' : 'month' } }, current_period_end: NOW + 30 * 86400 }] } }, extra || {});
}
const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const method = (init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers || {});
  const body = init.body;
  log.push({ method, url: url.toString(), headers, body });
  /* Supabase auth */
  if (url.origin === SB && url.pathname === '/auth/v1/user') {
    return headers.get('Authorization') === 'Bearer good-token' ? json(200, { id: USER.id, email: USER.email }) : json(401, { msg: 'bad jwt' });
  }
  /* Supabase REST（Secret key だけを受け付ける） */
  if (url.origin === SB && url.pathname === '/rest/v1/prep_subscriptions') {
    if (headers.get('apikey') !== ENV.SUPABASE_SECRET_KEY) return json(401, { message: 'no key' });
    if (method === 'GET') {
      const [col, val] = [...url.searchParams.entries()].find(([k]) => k !== 'select');
      const v = val.replace(/^eq\./, '');
      return json(200, [...db.values()].filter((r) => r[col] === v));
    }
    if (method === 'POST') {
      const row = JSON.parse(body);
      if (row.user_id === 'gone') return json(409, { code: '23503', message: 'fk' });
      db.set(row.user_id, Object.assign({ status: 'none', cancel_at_period_end: false }, db.get(row.user_id) || {}, row));
      return new Response(null, { status: 201 });
    }
  }
  /* Stripe */
  if (url.origin === 'https://api.stripe.com') {
    if (headers.get('Authorization') !== `Bearer ${ENV.STRIPE_SECRET_KEY}`) return json(401, { error: { message: 'bad key' } });
    const form = new URLSearchParams(body || '');
    if (method === 'POST' && url.pathname === '/v1/customers') return json(200, { id: 'cus_' + (++seq), email: form.get('email'), metadata: { user_id: form.get('metadata[user_id]') } });
    if (method === 'POST' && url.pathname === '/v1/checkout/sessions') return json(200, { id: 'cs_' + (++seq), url: 'https://checkout.stripe.com/c/pay/cs_test_' + seq, form: Object.fromEntries(form) });
    if (method === 'POST' && url.pathname === '/v1/billing_portal/sessions') return json(200, { url: 'https://billing.stripe.com/p/session/test_' + (++seq), form: Object.fromEntries(form) });
    const m = url.pathname.match(/^\/v1\/subscriptions\/(.+)$/);
    if (m) {
      const s = stripeSubs.get(decodeURIComponent(m[1]));
      if (!s) return json(404, { error: { message: 'No such subscription' } });
      if (method === 'DELETE') { s.status = 'canceled'; return json(200, s); }
      return json(200, s);
    }
  }
  return json(404, { error: 'not mocked ' + url });
};

/* ───────── 呼び出しの補助 ───────── */
const call = (path, { method = 'GET', body, token, headers, env } = {}) => {
  const h = new Headers(headers || {});
  if (token) h.set('Authorization', 'Bearer ' + token);
  if (body !== undefined && typeof body !== 'string') h.set('Content-Type', 'application/json');
  const req = new Request(ORIGIN + path, { method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) });
  return worker.fetch(req, env || ENV);
};
async function sign(payload, secret, t) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${t}.${payload}`)));
  return `t=${t},v1=${Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}
async function sendEvent(type, object, opt = {}) {
  const payload = JSON.stringify({ id: 'evt_' + (++seq), type, data: { object } });
  const sig = opt.badSig ? 't=1,v1=00' : await sign(payload, opt.secret || ENV.STRIPE_WEBHOOK_SECRET, opt.t || Math.floor(Date.now() / 1000));
  return call('/api/billing/webhook', { method: 'POST', body: payload, headers: { 'Stripe-Signature': sig, 'Content-Type': 'application/json' } });
}
const rowActive = (r) => !!(r && ['active', 'trialing'].includes(r.status) && Date.parse(r.current_period_end) + 2 * 86400000 > Date.now());

/* ───────── 1. 設定 ───────── */
{
  let r = await (await call('/api/billing/config')).json();
  check('1a config：壁あり・テストモード', r.paywall === true && r.billing === 'test', JSON.stringify(r));
  r = await (await call('/api/billing/config', { env: {} })).json();
  check('1b config：環境変数なし＝壁なし・申し込み off（未設定のまま公開しても /prep は従来どおり）', r.paywall === false && r.billing === 'off', JSON.stringify(r));
  r = await (await call('/api/billing/config', { env: Object.assign({}, ENV, { STRIPE_SECRET_KEY: 'sk_live_x' }) })).json();
  check('1c 本番キーでも BILLING_LIVE=on の合図が無ければ off', r.billing === 'off', JSON.stringify(r));
  r = await (await call('/api/billing/config', { env: Object.assign({}, ENV, { STRIPE_SECRET_KEY: 'sk_live_x', BILLING_LIVE: 'on' }) })).json();
  check('1d 本番キー＋BILLING_LIVE=on で live', r.billing === 'live');
  const res = await call('/api/billing/checkout', { method: 'POST', body: { plan: 'monthly' }, token: 'good-token', env: Object.assign({}, ENV, { STRIPE_SECRET_KEY: 'sk_live_x' }) });
  check('1e 合図なしの本番キーでは申し込みを受け付けない（503・Stripe へ一切送らない）', res.status === 503 && !log.some((l) => l.url.startsWith('https://api.stripe.com')));
  check('1f config の応答は no-store', (await call('/api/billing/config')).headers.get('Cache-Control') === 'no-store');
}

/* ───────── 2. 申し込む ───────── */
{
  let res = await call('/api/billing/checkout', { method: 'POST', body: { plan: 'monthly' } });
  check('2a 未ログインは 401', res.status === 401);
  res = await call('/api/billing/checkout', { method: 'POST', body: { plan: 'monthly' }, token: 'bad-token' });
  check('2b 無効なトークンは 401', res.status === 401);
  res = await call('/api/billing/checkout', { method: 'POST', body: { plan: 'weekly' }, token: 'good-token' });
  check('2c 未知のプランは 400', res.status === 400);
  res = await call('/api/billing/checkout', { method: 'GET', token: 'good-token' });
  check('2d GET は 405', res.status === 405);

  log.length = 0;
  res = await call('/api/billing/checkout', { method: 'POST', body: { plan: 'monthly', return: '/prep/compare?ref=ROM.1.1-7' }, token: 'good-token' });
  const out = await res.json();
  const cust = log.find((l) => l.url.endsWith('/v1/customers'));
  const sess = log.find((l) => l.url.endsWith('/v1/checkout/sessions'));
  const form = sess ? new URLSearchParams(sess.body) : new URLSearchParams();
  check('2e 申し込み：Stripe の決済画面の URL を返す', res.status === 200 && /^https:\/\/checkout\.stripe\.com\//.test(out.url), out.url);
  check('2f 顧客を作り（メール・user_id）、DB に顧客IDの行（status none）を置く', !!cust && new URLSearchParams(cust.body).get('metadata[user_id]') === USER.id && db.get(USER.id).stripe_customer_id === 'cus_1' && db.get(USER.id).status === 'none');
  check('2g 決済画面：サブスク・月額の Price・数量1・user_id を client_reference_id と subscription metadata に', form.get('mode') === 'subscription' && form.get('line_items[0][price]') === 'price_month' && form.get('line_items[0][quantity]') === '1' && form.get('client_reference_id') === USER.id && form.get('subscription_data[metadata][user_id]') === USER.id && form.get('locale') === 'ja');
  check('2h 戻り先：同じ箇所の /prep に billing=done／cancel を付けて', form.get('success_url') === ORIGIN + '/prep/compare?ref=ROM.1.1-7&billing=done' && form.get('cancel_url') === ORIGIN + '/prep/compare?ref=ROM.1.1-7&billing=cancel', form.get('success_url'));
  check('2i 金額はコードに持たない（Price ID だけを送る）', !/amount|unit_amount/.test(sess.body));

  log.length = 0;
  res = await call('/api/billing/checkout', { method: 'POST', body: { plan: 'yearly', return: '//evil.example/x' }, token: 'good-token' });
  const f2 = new URLSearchParams(log.find((l) => l.url.endsWith('/v1/checkout/sessions')).body);
  check('2j 2回目は顧客を作り直さない（同じ顧客）／年額の Price', !log.some((l) => l.url.endsWith('/v1/customers')) && f2.get('customer') === 'cus_1' && f2.get('line_items[0][price]') === 'price_year');
  check('2k 他サイトへの戻り先（//evil…）は既定の /account に直す', f2.get('success_url') === ORIGIN + '/account?billing=done', f2.get('success_url'));
}

/* ───────── 3. 決済の完了の知らせ → 有効 ───────── */
{
  stripeSubs.set('sub_1', subObject('sub_1', 'cus_1', 'price_month', 'active'));
  let res = await sendEvent('checkout.session.completed', { id: 'cs_x', mode: 'subscription', subscription: 'sub_1', client_reference_id: USER.id }, { badSig: true });
  check('3a 署名が合わない知らせは 400 で捨てる（DB は変わらない）', res.status === 400 && db.get(USER.id).status === 'none');
  res = await sendEvent('checkout.session.completed', { id: 'cs_x', mode: 'subscription', subscription: 'sub_1', client_reference_id: USER.id }, { secret: 'whsec_other' });
  check('3b 別のシークレットで署名した知らせも 400', res.status === 400);
  res = await sendEvent('checkout.session.completed', { id: 'cs_x', mode: 'subscription', subscription: 'sub_1' }, { t: Math.floor(Date.now() / 1000) - 3600 });
  check('3c 1時間前の時刻の署名（再送攻撃）は 400', res.status === 400);
  res = await sendEvent('checkout.session.completed', { id: 'cs_x', mode: 'subscription', subscription: 'sub_1', client_reference_id: USER.id });
  const r = db.get(USER.id);
  check('3d 正しい知らせ：サブスクを取り直して行を有効に（active・月額・期間の終わり）', res.status === 200 && r.status === 'active' && r.plan === 'monthly' && r.stripe_subscription_id === 'sub_1' && Math.abs(Date.parse(r.current_period_end) / 1000 - (NOW + 30 * 86400)) < 2 && rowActive(r), JSON.stringify(r));
  res = await call('/api/billing/checkout', { method: 'POST', body: { plan: 'monthly' }, token: 'good-token' });
  check('3e 有効な間の二重の申し込みは 409', res.status === 409);
  log.length = 0;
  res = await call('/api/billing/portal', { method: 'POST', body: {}, token: 'good-token' });
  const p = await res.json();
  const pf = new URLSearchParams(log.find((l) => l.url.endsWith('/v1/billing_portal/sessions')).body);
  check('3f お支払いの管理（解約の入口）：Stripe のポータルの URL、戻り先は /account', res.status === 200 && /^https:\/\/billing\.stripe\.com\//.test(p.url) && pf.get('customer') === 'cus_1' && pf.get('return_url') === ORIGIN + '/account');
  res = await sendEvent('invoice.created', { id: 'in_1' });
  check('3g 扱わない種類の知らせは 200 で受け取って何もしない', res.status === 200 && (await res.json()).result === 'ignored');
}

/* ───────── 4. 解約する → 期間の終わりまでは使える → 終わると書き出し専用 ───────── */
{
  const s = stripeSubs.get('sub_1');
  s.cancel_at_period_end = true;
  await sendEvent('customer.subscription.updated', { id: 'sub_1', metadata: { user_id: USER.id } });
  let r = db.get(USER.id);
  check('4a 解約の予約：cancel_at_period_end が立ち、期間の終わりまでは有効のまま', r.cancel_at_period_end === true && rowActive(r));
  s.cancel_at_period_end = false; s.cancel_at = NOW + 10 * 86400;
  await sendEvent('customer.subscription.updated', { id: 'sub_1' });
  check('4b 新しい形の解約予約（cancel_at）も解約予定として写す', db.get(USER.id).cancel_at_period_end === true);
  s.status = 'canceled';
  /* 知らせの中身は古い（active のまま）が、取り直した Stripe 側は canceled */
  await sendEvent('customer.subscription.deleted', { id: 'sub_1', status: 'active' });
  r = db.get(USER.id);
  check('4c 期間の終わりの知らせ：canceled になり無効（＝/prep は止まる。アカウントと行は残る）', r.status === 'canceled' && !rowActive(r) && r.stripe_customer_id === 'cus_1');
  const res = await call('/api/billing/checkout', { method: 'POST', body: { plan: 'monthly' }, token: 'good-token' });
  check('4d 解約後はもう一度申し込める（同じ顧客で決済画面へ）', res.status === 200);
}

/* ───────── 5. 古い知らせが新しい申し込みを上書きしない ───────── */
{
  stripeSubs.set('sub_2', subObject('sub_2', 'cus_1', 'price_year', 'active'));
  await sendEvent('customer.subscription.created', { id: 'sub_2' });
  check('5a 新しい申し込み（年額）が有効になる', db.get(USER.id).stripe_subscription_id === 'sub_2' && db.get(USER.id).plan === 'yearly' && rowActive(db.get(USER.id)));
  await sendEvent('customer.subscription.deleted', { id: 'sub_1' });
  check('5b 古い申し込み（sub_1）の終了の知らせが遅れて来ても、有効な sub_2 を上書きしない', db.get(USER.id).stripe_subscription_id === 'sub_2' && rowActive(db.get(USER.id)));
  stripeSubs.set('sub_g', Object.assign(subObject('sub_g', 'cus_g', 'price_month', 'active'), { metadata: { user_id: 'gone' } }));
  const res = await sendEvent('customer.subscription.updated', { id: 'sub_g' });
  check('5c 退会済みのアカウントの知らせは 200（再送させない）', res.status === 200 && (await res.json()).result === 'user_gone');
  const res2 = await sendEvent('customer.subscription.updated', { id: 'sub_missing' });
  check('5d Stripe から取り直せない知らせは 5xx（Stripe に再送させる）', res2.status >= 500);
}

/* ───────── 6. 退会の前の解約 ───────── */
{
  let res = await call('/api/billing/cancel-now', { method: 'POST', body: {} });
  check('6a 未ログインは 401', res.status === 401);
  log.length = 0;
  res = await call('/api/billing/cancel-now', { method: 'POST', body: {}, token: 'good-token' });
  const o = await res.json();
  check('6b 有効な申し込みをその場で解約（DELETE /v1/subscriptions/sub_2）し、行を canceled に', res.status === 200 && o.canceled === true && log.some((l) => l.method === 'DELETE' && l.url.endsWith('/v1/subscriptions/sub_2')) && db.get(USER.id).status === 'canceled');
  log.length = 0;
  res = await call('/api/billing/cancel-now', { method: 'POST', body: {}, token: 'good-token' });
  check('6c 解約済みなら Stripe へ送らずに ok', res.status === 200 && (await res.json()).canceled === false && !log.some((l) => l.url.startsWith('https://api.stripe.com')));
  res = await call('/api/billing/cancel-now', { method: 'POST', body: {}, token: 'good-token', env: {} });
  check('6d 設定が無いときは 503（画面は退会を止められる）', res.status === 503);
}

/* ───────── 7. 部品 ───────── */
{
  const B = worker._billing;
  check('7a 戻り先の検査', B.safeReturn('/prep/compare?ref=ROM.1.1') === '/prep/compare?ref=ROM.1.1' && B.safeReturn('https://evil') === '/account' && B.safeReturn('/\\evil') === '/account' && B.safeReturn('//evil') === '/account' && B.safeReturn(null) === '/account');
  check('7b 期間の終わり：古い形（直下）と新しい形（items 側）の両方を読む', B.periodEndOf({ current_period_end: 100 }) === new Date(100000).toISOString() && B.periodEndOf({ items: { data: [{ current_period_end: 200 }] } }) === new Date(200000).toISOString() && B.periodEndOf({}) === null);
  check('7c Webhook の秘密が無ければ 503', (await call('/api/billing/webhook', { method: 'POST', body: '{}', env: {} })).status === 503);
  check('7d 未知の経路は 404', (await call('/api/billing/nothing', { method: 'POST', body: {}, token: 'good-token' })).status === 404);
  check('7e Secret key は Supabase の REST にだけ送り、Stripe・auth には送らない', !log.concat([]).some((l) => !l.url.includes('/rest/v1/') && [...l.headers.values()].some((v) => v.includes(ENV.SUPABASE_SECRET_KEY))));
}

const failed = results.filter((x) => !x).length;
console.log(`\n${results.length - failed}/${results.length} PASS`);
if (failed) process.exit(1);
console.log('ALL PASS');
