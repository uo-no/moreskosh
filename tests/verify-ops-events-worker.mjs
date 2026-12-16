#!/usr/bin/env node
/**
 * verify-ops-events-worker.mjs — 異常の記録と通知（キュー #672）のサーバー側（public/_worker.js）の単体検証
 *
 * Worker をそのまま import し、Stripe・Supabase・Resend への通信は globalThis.fetch の差し替えで模擬する（実際には接続しない）。
 * Supabase の ops_events と ops_claim_notification（1時間に1通の判定）は、マイグレーションと同じ規則で模擬する
 * （SQL そのものの検証は supabase/tests/ops_events_test.sql）。
 * 確かめること：
 *   A. Preview（<ブランチ>.moreskosh.pages.dev）で署名不正の webhook を送ると ops_events に1行記録され、通知は送らない。応答は従来どおり 400
 *   B. 本番（moreskosh.com）では記録の後に Resend で1通。件名「[moreSkosh] <kind>」、本文は時刻・概要・行 id だけ（秘密の値・メールアドレスを含まない）
 *   C. 抑制：同じ kind で1時間以内に2件目が来ても通知は1通だけ（記録は2行）。別の kind は別に通知する。1時間を過ぎれば再び通知する
 *   D. RESEND_API_KEY／ALERT_EMAIL 未設定でも本処理は落ちない（記録だけ）。サービスキーが無い・ops_events が無い（マイグレーション未実行）・
 *      Resend が落ちている・例外を投げる、のどれでも応答は従来どおり。送れなかったときは通知済みの印を戻す
 *   E. webhook 処理の例外は webhook_processing_error（event_type・status つき、応答 502）、課金 API の例外は billing_api_error（応答 502）。
 *      detail にメールアドレス・鍵を入れない
 *   F. ctx.waitUntil があれば記録・通知は応答の後に回す（応答を待たせない）
 *   G. 正常な処理（申し込み・正しい署名の通知）では何も記録しない
 *   H. 本番の判定：BILLING_ALLOW_LIVE=1 または本番のホスト。鍵が無ければ送らない
 *
 * 実行：node tests/verify-ops-events-worker.mjs
 */
import assert from 'assert';
import crypto from 'crypto';

const mod = await import('../public/_worker.js');
const worker = mod.default;
const { _ops } = mod;
const SB = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const PROD = 'https://moreskosh.com';
const PREVIEW = 'https://claude-test.moreskosh.pages.dev';
const BASE_ENV = {
  STRIPE_SECRET_KEY: 'sk_test_dummy', STRIPE_WEBHOOK_SECRET: 'whsec_testsecret', SUPABASE_SERVICE_ROLE_KEY: 'service-role-dummy',
  STRIPE_PRICE_MONTHLY: 'price_month', STRIPE_PRICE_YEARLY: 'price_year',
  ASSETS: { fetch: async () => new Response('asset', { status: 200 }) },
};
const ALERT = { RESEND_API_KEY: 're_dummykey123', ALERT_EMAIL: 'owner@example.com' };
const USER = { id: '11111111-2222-3333-4444-555555555555', email: 'reader@example.com' };

/* 模擬：Supabase（ops_events・ops_claim_notification・課金の最小限）、Stripe、Resend */
function mock(state) {
  state.calls = []; state.ops = state.ops || []; state.mails = []; state.nextId = state.nextId || 1;
  state.now = state.now || Date.now();
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const method = init.method || 'GET';
    const h = new Headers(init.headers || {});
    const body = init.body;
    state.calls.push({ method, url: url.href, body });
    const j = (status, data) => new Response(data === undefined ? '' : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.origin === SB) {
      if (url.pathname === '/rest/v1/ops_events') {
        assert.strictEqual(h.get('apikey'), 'service-role-dummy', 'ops_events はサービスキーで書く');
        assert.strictEqual(h.get('Authorization'), 'Bearer service-role-dummy');
        if (state.opsMissing) return j(404, { code: 'PGRST205' });
        if (method === 'POST') {
          assert.strictEqual(url.searchParams.get('select'), 'id,created_at');
          assert.match(h.get('Prefer') || '', /return=representation/);
          const b = JSON.parse(body);
          const row = { id: state.nextId++, kind: b.kind, detail: b.detail, created_at: new Date(state.now).toISOString(), notified: false };
          state.ops.push(row);
          return j(201, [{ id: row.id, created_at: row.created_at }]);
        }
        if (method === 'PATCH') {
          const id = Number((url.searchParams.get('id') || '').replace(/^eq\./, ''));
          const r = state.ops.find((x) => x.id === id);
          if (r) Object.assign(r, JSON.parse(body));
          return new Response('', { status: 204 });
        }
      }
      if (url.pathname === '/rest/v1/rpc/ops_claim_notification') {
        assert.strictEqual(h.get('apikey'), 'service-role-dummy', '通知の判定はサービスキーで');
        const { p_id } = JSON.parse(body);
        const r = state.ops.find((x) => x.id === p_id);
        if (!r) return j(200, false);
        const t = Date.parse(r.created_at);
        const recent = state.ops.some((x) => x.id !== p_id && x.kind === r.kind && x.notified && t - Date.parse(x.created_at) < 3600e3);
        if (recent) return j(200, false);
        r.notified = true;
        return j(200, true);
      }
      if (url.pathname === '/auth/v1/user') return h.get('Authorization') === 'Bearer good-token' ? j(200, USER) : j(401, {});
      if (url.pathname === '/rest/v1/rpc/is_student' || url.pathname === '/rest/v1/rpc/is_monitor') return j(200, false);
      if (url.pathname === '/rest/v1/subscriptions') {
        if (method === 'GET') return j(200, state.row ? [state.row] : []);
        if (state.subWriteFails) return j(500, { message: 'db down' });
        state.row = Object.assign({}, state.row || {}, JSON.parse(body));
        return new Response('', { status: 201 });
      }
      return j(404, {});
    }
    if (url.origin === 'https://api.stripe.com') {
      if (url.pathname === '/v1/customers' && method === 'POST') {
        if (state.stripeDown) return j(500, { error: { message: `Server error for ${USER.email} using key sk_test_dummy` } });
        return j(200, { id: 'cus_New1' });
      }
      if (url.pathname === '/v1/checkout/sessions' && method === 'POST') return j(200, { id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' });
      if (url.pathname.startsWith('/v1/subscriptions/') && method === 'GET') {
        if (state.stripeDown) return j(500, { error: { message: 'stripe unavailable' } });
        return j(200, state.stripeSub);
      }
      return j(404, { error: { message: 'not mocked' } });
    }
    if (url.href === 'https://api.resend.com/emails') {
      assert.strictEqual(method, 'POST');
      assert.strictEqual(h.get('Authorization'), 'Bearer re_dummykey123');
      if (state.resendThrows) throw new Error('network');
      if (state.resendDown) return j(500, { message: 'resend down' });
      state.mails.push(JSON.parse(body));
      return j(200, { id: 'email_1' });
    }
    throw new Error('想定外の通信: ' + url.href);
  };
}
const webhookReq = (origin, raw, sig) => new Request(origin + '/api/billing/webhook', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, sig === undefined ? {} : { 'Stripe-Signature': sig }), body: raw });
const apiReq = (origin, path, body) => new Request(origin + path, { method: 'POST', headers: { Origin: origin, Authorization: 'Bearer good-token', 'Content-Type': 'application/json' }, body });
const call = async (r, env, ctx) => { const res = await worker.fetch(r, env, ctx); const t = await res.text(); return { status: res.status, data: t ? JSON.parse(t) : null }; };
const sign = (raw, t, secret) => `t=${t},v1=${crypto.createHmac('sha256', secret || 'whsec_testsecret').update(`${t}.${raw}`).digest('hex')}`;
const nowSec = () => Math.floor(Date.now() / 1000);
const BAD_RAW = JSON.stringify({ id: 'evt_1', type: 'customer.subscription.updated', data: { object: { id: 'sub_1' } } });
const noLeak = (s, label) => {
  assert.ok(!/@/.test(s), `${label}：メールアドレスを含まない`);
  for (const secret of ['sk_test_dummy', 'whsec_testsecret', 'service-role-dummy', 're_dummykey123']) assert.ok(!s.includes(secret), `${label}：秘密の値を含まない（${secret}）`);
};

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('PASS  ' + name); };

await ok('A Preview で署名不正の webhook：ops_events に1行記録・通知なし（鍵があっても送らない）・応答は 400 のまま', async () => {
  const s = {}; mock(s);
  const r = await call(webhookReq(PREVIEW, BAD_RAW, 't=1,v1=deadbeef'), Object.assign({}, BASE_ENV, ALERT));
  assert.deepStrictEqual([r.status, r.data.error], [400, 'bad_signature']);
  assert.strictEqual(s.ops.length, 1);
  assert.strictEqual(s.ops[0].kind, 'webhook_signature_failure');
  assert.deepStrictEqual(s.ops[0].detail, { path: '/api/billing/webhook', has_signature_header: true });
  assert.strictEqual(s.ops[0].notified, false);
  assert.strictEqual(s.mails.length, 0, 'Preview では通知しない');
  assert.ok(!s.calls.some((c) => c.url.includes('ops_claim_notification')), 'Preview では通知の判定にも進まない');
});

await ok('A 署名ヘッダーなしも記録する（has_signature_header=false）', async () => {
  const s = {}; mock(s);
  const r = await call(webhookReq(PREVIEW, BAD_RAW), BASE_ENV);
  assert.strictEqual(r.status, 400);
  assert.deepStrictEqual(s.ops.map((x) => x.detail.has_signature_header), [false]);
});

await ok('B 本番：記録してから Resend で1通。件名・本文（時刻・概要・行 id だけ）・送信元・宛先', async () => {
  const s = { nextId: 41, now: Date.parse('2026-12-16T01:02:03Z') }; mock(s);
  const r = await call(webhookReq(PROD, BAD_RAW, sign(BAD_RAW, nowSec(), 'whsec_wrong')), Object.assign({}, BASE_ENV, ALERT));
  assert.strictEqual(r.status, 400);
  assert.strictEqual(s.ops.length, 1); assert.strictEqual(s.ops[0].notified, true);
  assert.strictEqual(s.mails.length, 1);
  const m = s.mails[0];
  assert.strictEqual(m.from, 'moreSkosh <noreply@moreskosh.com>');
  assert.deepStrictEqual(m.to, ['owner@example.com']);
  assert.strictEqual(m.subject, '[moreSkosh] webhook_signature_failure');
  const lines = m.text.trim().split('\n');
  assert.deepStrictEqual(lines.map((l) => l.split('：')[0]), ['時刻', '概要', 'ops_events の行 id']);
  assert.strictEqual(lines[0], '時刻：2026-12-16 10:02:03（日本時間）');
  assert.strictEqual(lines[2], 'ops_events の行 id：41');
  noLeak(m.text + m.subject, '本文');
  noLeak(JSON.stringify(s.ops), 'detail');
  const order = s.calls.map((c) => new URL(c.url).pathname);
  assert.ok(order.indexOf('/rest/v1/ops_events') < order.indexOf('/emails'), '記録してから通知する');
});

await ok('C 抑制：同じ kind の2件目（1時間以内）は記録するが通知しない。別の kind は通知する。1時間を過ぎれば再び通知する', async () => {
  const s = { now: Date.parse('2026-12-16T00:00:00Z') }; mock(s);
  const env = Object.assign({}, BASE_ENV, ALERT);
  await call(webhookReq(PROD, BAD_RAW, 't=1,v1=00'), env);
  s.now += 30 * 60e3;
  await call(webhookReq(PROD, BAD_RAW, 't=1,v1=00'), env);
  assert.strictEqual(s.ops.length, 2, '記録は全件残す');
  assert.strictEqual(s.mails.length, 1, '同じ kind の通知は1時間に1通');
  assert.deepStrictEqual(s.ops.map((x) => x.notified), [true, false]);
  // 別の kind（課金 API の例外）は別に通知する
  s.stripeDown = true;
  const r = await call(apiReq(PROD, '/api/billing/checkout', '{"plan":"monthly"}'), env);
  assert.strictEqual(r.status, 502);
  assert.deepStrictEqual(s.mails.map((m) => m.subject), ['[moreSkosh] webhook_signature_failure', '[moreSkosh] billing_api_error']);
  // 最初の通知から1時間を過ぎれば、同じ kind でも再び通知する
  s.now += 31 * 60e3;
  await call(webhookReq(PROD, BAD_RAW, 't=1,v1=00'), env);
  assert.strictEqual(s.mails.length, 3);
  assert.strictEqual(s.mails[2].subject, '[moreSkosh] webhook_signature_failure');
});

await ok('C 抑制：同時に2件来ても通知は1通（判定は DB の ops_claim_notification に任せる）', async () => {
  const s = {}; mock(s);
  const env = Object.assign({}, BASE_ENV, ALERT);
  await Promise.all([call(webhookReq(PROD, BAD_RAW, 't=1,v1=00'), env), call(webhookReq(PROD, BAD_RAW, 't=1,v1=00'), env)]);
  assert.strictEqual(s.ops.length, 2);
  assert.strictEqual(s.mails.length, 1);
});

await ok('D RESEND_API_KEY／ALERT_EMAIL 未設定：本処理は落ちず、記録だけ（Resend に触れない）', async () => {
  for (const extra of [{}, { RESEND_API_KEY: 're_dummykey123' }, { ALERT_EMAIL: 'owner@example.com' }]) {
    const s = {}; mock(s);
    const env = Object.assign({}, BASE_ENV, extra);
    const r1 = await call(webhookReq(PROD, BAD_RAW, 't=1,v1=00'), env);
    assert.strictEqual(r1.status, 400);
    s.stripeDown = true;
    const r2 = await call(apiReq(PROD, '/api/billing/checkout', '{"plan":"monthly"}'), env);
    assert.deepStrictEqual([r2.status, r2.data.error], [502, 'upstream']);
    assert.strictEqual(s.ops.length, 2);
    assert.strictEqual(s.mails.length, 0);
    assert.ok(!s.calls.some((c) => c.url.startsWith('https://api.resend.com')), JSON.stringify(extra));
  }
});

await ok('D 記録・通知が失敗しても応答は従来どおり（ops_events が無い・Resend が 500・Resend が例外）。送れなかったら印を戻す', async () => {
  const env = Object.assign({}, BASE_ENV, ALERT);
  let s = { opsMissing: true }; mock(s);
  assert.strictEqual((await call(webhookReq(PROD, BAD_RAW, 't=1,v1=00'), env)).status, 400);
  assert.strictEqual(s.mails.length, 0, '記録できなければ通知もしない（行 id が無い）');
  for (const flag of ['resendDown', 'resendThrows']) {
    s = { [flag]: true }; mock(s);
    assert.strictEqual((await call(webhookReq(PROD, BAD_RAW, 't=1,v1=00'), env)).status, 400, flag);
    assert.strictEqual(s.ops.length, 1);
    assert.strictEqual(s.ops[0].notified, false, `${flag}：送れなかったので通知済みの印を戻す`);
    // 次の発生では改めて通知できる
    delete s[flag];
    await call(webhookReq(PROD, BAD_RAW, 't=1,v1=00'), env);
    assert.strictEqual(s.mails.length, 1, `${flag}：回復後の次の発生で通知する`);
  }
});

await ok('D サービスキーが無いときは記録も通知もしない（課金の設定が無いので 503 のまま）', async () => {
  const s = {}; mock(s);
  const env = Object.assign({}, BASE_ENV, ALERT); delete env.SUPABASE_SERVICE_ROLE_KEY;
  const r = await call(webhookReq(PROD, BAD_RAW, 't=1,v1=00'), env);
  assert.strictEqual(r.status, 503);
  assert.strictEqual(s.calls.length, 0);
  const res = await _ops.opsRecordAndNotify(env, new URL(PROD + '/api/billing/webhook'), 'billing_api_error', {});
  assert.deepStrictEqual(res, { recorded: false, notified: false });
});

await ok('E webhook 処理の例外（Stripe から取り直せない・subscriptions に書けない）：webhook_processing_error（event_type・status）・応答 502 のまま', async () => {
  const env = Object.assign({}, BASE_ENV, ALERT);
  const raw = JSON.stringify({ id: 'evt_2', type: 'customer.subscription.updated', data: { object: { id: 'sub_X1' } } });
  let s = { stripeDown: true }; mock(s);
  let r = await call(webhookReq(PROD, raw, sign(raw, nowSec())), env);
  assert.deepStrictEqual([r.status, r.data.error], [502, 'upstream']);
  assert.strictEqual(s.ops.length, 1);
  assert.strictEqual(s.ops[0].kind, 'webhook_processing_error');
  assert.deepStrictEqual(s.ops[0].detail, { path: '/api/billing/webhook', status: 500, event_type: 'customer.subscription.updated', message: 'stripe unavailable' });
  assert.strictEqual(s.mails[0].subject, '[moreSkosh] webhook_processing_error');
  s = { subWriteFails: true, stripeSub: { id: 'sub_X1', status: 'active', customer: 'cus_1', metadata: { user_id: USER.id }, items: { data: [{ price: { id: 'price_month' }, current_period_end: nowSec() + 86400 }] } } }; mock(s);
  r = await call(webhookReq(PROD, raw, sign(raw, nowSec())), env);
  assert.strictEqual(r.status, 502);
  assert.deepStrictEqual(s.ops.map((x) => [x.kind, x.detail.status, x.detail.message]), [['webhook_processing_error', 500, 'supabase 500']]);
});

await ok('E 課金 API の例外：billing_api_error・応答 502 のまま。detail のメールアドレス・鍵は伏せる', async () => {
  const s = { stripeDown: true }; mock(s);
  const r = await call(apiReq(PROD, '/api/billing/checkout', '{"plan":"monthly"}'), Object.assign({}, BASE_ENV, ALERT));
  assert.deepStrictEqual([r.status, r.data.error], [502, 'upstream']);
  assert.strictEqual(s.ops.length, 1);
  assert.strictEqual(s.ops[0].kind, 'billing_api_error');
  assert.strictEqual(s.ops[0].detail.path, '/api/billing/checkout');
  assert.strictEqual(s.ops[0].detail.status, 500);
  assert.strictEqual(s.ops[0].detail.message, 'Server error for [email] using key [key]');
  noLeak(JSON.stringify(s.ops) + s.mails.map((m) => m.subject + m.text).join(''), 'detail と本文');
});

await ok('E 伏せ字：メールアドレス・鍵・トークン・JWT を伏せ、200 字で切る', async () => {
  const x = _ops.opsScrub('a.b+c@example.co.jp sk_live_abc rk_test_1 whsec_z sb_secret_q Bearer abc.def eyJhbGci.eyJzdWIi.sig ' + 'x'.repeat(300));
  assert.ok(x.startsWith('[email] [key] [key] [key] [key] Bearer [token] [jwt] '), x);
  assert.strictEqual(x.length, 200);
  assert.deepStrictEqual(_ops.opsErrorDetail('boom'), { message: 'boom' });
});

await ok('F ctx.waitUntil があれば記録・通知は応答の後に回す（応答を待たせない）', async () => {
  const s = {}; mock(s);
  const pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  const r = await call(webhookReq(PROD, BAD_RAW, 't=1,v1=00'), Object.assign({}, BASE_ENV, ALERT), ctx);
  assert.strictEqual(r.status, 400);
  assert.strictEqual(pending.length, 1, 'waitUntil に渡す');
  await Promise.all(pending);
  assert.strictEqual(s.ops.length, 1); assert.strictEqual(s.mails.length, 1);
  // waitUntil が例外を投げても落ちない
  const r2 = await call(webhookReq(PROD, BAD_RAW, 't=1,v1=00'), Object.assign({}, BASE_ENV, ALERT), { waitUntil: () => { throw new Error('x'); } });
  assert.strictEqual(r2.status, 400);
});

await ok('G 正常な処理（申し込み・正しい署名の通知）では何も記録しない', async () => {
  const s = { stripeSub: { id: 'sub_X1', status: 'active', customer: 'cus_1', metadata: { user_id: USER.id }, items: { data: [{ price: { id: 'price_month' }, current_period_end: nowSec() + 86400 }] } } }; mock(s);
  const env = Object.assign({}, BASE_ENV, ALERT);
  assert.strictEqual((await call(apiReq(PROD, '/api/billing/checkout', '{"plan":"monthly"}'), env)).status, 200);
  const raw = JSON.stringify({ id: 'evt_3', type: 'customer.subscription.updated', data: { object: { id: 'sub_X1' } } });
  assert.strictEqual((await call(webhookReq(PROD, raw, sign(raw, nowSec())), env)).status, 200);
  assert.strictEqual(s.ops.length, 0);
  assert.ok(!s.calls.some((c) => c.url.includes('ops_') || c.url.startsWith('https://api.resend.com')));
});

await ok('H 本番の判定：本番のホスト、または BILLING_ALLOW_LIVE=1。Preview は送らない。鍵が無ければ送らない', async () => {
  const u = (o) => new URL(o + '/api/billing/webhook');
  assert.strictEqual(_ops.opsNotifyEnabled(ALERT, u('https://moreskosh.com')), true);
  assert.strictEqual(_ops.opsNotifyEnabled(ALERT, u('https://www.moreskosh.com')), true);
  assert.strictEqual(_ops.opsNotifyEnabled(ALERT, u('https://moreskosh.pages.dev')), true);
  assert.strictEqual(_ops.opsNotifyEnabled(ALERT, u('https://abc123.moreskosh.pages.dev')), false);
  assert.strictEqual(_ops.opsNotifyEnabled(ALERT, u('https://claude-x.moreskosh.pages.dev')), false);
  assert.strictEqual(_ops.opsNotifyEnabled(Object.assign({ BILLING_ALLOW_LIVE: '1' }, ALERT), u('https://abc123.moreskosh.pages.dev')), true);
  assert.strictEqual(_ops.opsNotifyEnabled({}, u('https://moreskosh.com')), false);
  assert.deepStrictEqual(Object.keys(_ops.OPS_SUMMARY).sort(), ['billing_api_error', 'webhook_processing_error', 'webhook_signature_failure']);
});

console.log(`\n${n}/${n} PASS`);
