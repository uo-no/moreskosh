/*
 * Cloudflare Pages の _worker.js（advanced mode）。
 * このファイルがあると functions/ ディレクトリは無視されるので、Worker の処理はすべてここに置く。
 *
 * 1. 語ページの中継：/{ja,en,es,sv}/word/* は第2の Pages プロジェクト（公開ルートはリポジトリの words/）から返す。
 *    URL は変えない。env.WORDS_ORIGIN で中継先を差し替えられる。
 * 2. 言語別 OGP の書き換え（/en, /es, /sv）。
 * 3. /prep の有料化（キュー #594）：/api/billing/*（申し込み・お支払いの管理・Stripe からの通知）。
 * 4. それ以外は静的アセットをそのまま返す。
 *
 * 呼び出されるパスは public/_routes.json の include に限る。
 */
const WORDS_ORIGIN = 'https://moreskosh-words.pages.dev';
const WORD_PATH = /^\/(ja|en|es|sv)\/word\//;
/* 中継先へ渡すのは内容の選択と再検証に要るヘッダーだけ（Cookie などは渡さない） */
const PASS_HEADERS = ['accept', 'accept-language', 'if-none-match', 'if-modified-since'];

async function relayWord(request, env, url) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    const origin = env.WORDS_ORIGIN || WORDS_ORIGIN;
    const headers = new Headers();
    for (const h of PASS_HEADERS) { const v = request.headers.get(h); if (v) headers.set(h, v); }
    try {
        const res = await fetch(origin + url.pathname + url.search, { method: request.method, headers, redirect: 'manual' });
        const out = new Response(res.body, res);
        /* 末尾スラッシュ補完などの転送先が中継先の絶対 URL なら、本体の URL に直す */
        const loc = out.headers.get('Location');
        if (loc && loc.startsWith(origin + '/')) out.headers.set('Location', loc.slice(origin.length));
        return out;
    } catch (_) {
        return new Response('Bad Gateway', { status: 502 });
    }
}

/*
 * 言語別 OGP（共有カード）の書き換え（旧 functions/_middleware.js）。
 *
 * 共有 URL は /en/... ・/es/... ・/sv/... のように言語プレフィックスを含む（アプリ側 i18n.js が
 * プレフィックスから UI 言語を決め、履歴からは取り除く）。LINE・SNS のクローラーは
 * JavaScript を実行せず静的 HTML のメタだけを読むため、そのままでは EN/ES の共有でも
 * 日本語のカードが出る。ここで index.html を取得し、その言語のメタ
 * （title / description / og:* / twitter:*）へ書き換えて返す。
 *
 * - 文言は assets/i18n/<lang>.json の meta.title / meta.description を正本とする
 *   （実行時に applyMeta が使う文字列と同一。新しいコピーはここに持たない）。
 * - 辞書が取れない・必要キーが無い場合は 本来の静的応答へ落とし、従来の静的 HTML（日本語）を返す（静寂）。
 * - /en/search・/es/search（正規）、/en|es|sv/search/<クエリ>（検索結果。OGP は検索画面共通でクエリ別には作らない。#74）と /en|es|sv/search-tool（.html 付き可・従来）は検索画面（/search-tool）を取得し、
 *   search.meta.title / search.meta.description で書き換える（EN は #30、ES は #58）。他の /en/*・/es/*・/sv/* は変更なし。
 * - 日本語の画面・通常アセットは書き換えない。
 */
const LANGS = {
    en: { locale: 'en_US', image: '/assets/ogp-en.png' },
    es: { locale: 'es_ES', image: '/assets/ogp-es.png' },
    sv: { locale: 'sv_SE', image: '/assets/ogp-sv.png' },
};

async function ogp(request, env) {
    const next = () => env.ASSETS.fetch(request);
    if (request.method !== 'GET' && request.method !== 'HEAD') return next();

    const url = new URL(request.url);
    const m = url.pathname.match(/^\/(en|es|sv)(?=\/|$)/);
    if (!m) return next();
    // 生成済みの静的ページ（語ページ・章ページ。#214）は実ファイルをそのまま返す（SPA の index に差し替えない）。
    if (/^\/(en|es|sv)\/(word|book)\//.test(url.pathname)) return next();
    const lang = m[1];
    const cfg = LANGS[lang];
    // /{en,es,sv}/search と /{en,es,sv}/search/<クエリ>（正規）と /{en,es,sv}/search-tool(.html)（従来）のみ検索画面。他は従来どおり本体 index。
    const isSearch = /^\/(en|es|sv)\/(search-tool(\.html)?|search(\/.*)?)$/.test(url.pathname);
    const pagePath = isSearch ? '/search-tool' : '/';
    const titleKey = isSearch ? 'search.meta.title' : 'meta.title';
    const descKey = isSearch ? 'search.meta.description' : 'meta.description';

    try {
        const [pageRes, dictRes] = await Promise.all([
            env.ASSETS.fetch(new URL(pagePath, url)),
            env.ASSETS.fetch(new URL(`/assets/i18n/${lang}.json`, url)),
        ]);
        if (!pageRes.ok || !dictRes.ok) return next();
        const dict = await dictRes.json();
        const title = dict[titleKey];
        const desc = dict[descKey];
        if (typeof title !== 'string' || typeof desc !== 'string') return next();

        const image = url.origin + cfg.image;
        const pageUrl = url.origin + url.pathname;
        const setContent = (value) => ({ element(el) { el.setAttribute('content', value); } });

        const rewritten = new HTMLRewriter()
            .on('html', { element(el) { el.setAttribute('lang', lang); } })
            .on('title', { element(el) { el.setInnerContent(title); } })
            .on('meta[name="description"]', setContent(desc))
            .on('meta[property="og:title"]', setContent(title))
            .on('meta[property="og:description"]', setContent(desc))
            .on('meta[property="og:image"]', setContent(image))
            .on('meta[property="og:locale"]', setContent(cfg.locale))
            .on('meta[property="og:url"]', setContent(pageUrl))
            .on('meta[name="twitter:title"]', setContent(title))
            .on('meta[name="twitter:description"]', setContent(desc))
            .on('meta[name="twitter:image"]', setContent(image))
            .transform(pageRes);

        const headers = new Headers(rewritten.headers);
        headers.set('Content-Type', 'text/html; charset=utf-8');
        return new Response(rewritten.body, { status: 200, headers });
    } catch (_) {
        return next();
    }
}

/*
 * /prep の有料化（キュー #594）：Stripe のサブスクリプション
 *
 * 価格：一般は月 ¥1,000・年 ¥9,800（Stripe の価格 ID を環境変数で渡す）。学生は #599 の申告で無料（ここは通らない）。
 * 売るのはサイト内での /prep の利用。読むことと検索は無料のまま。
 *
 *   POST /api/billing/checkout  { plan: 'monthly' | 'yearly' }  ログイン中の利用者の Stripe Checkout（定期支払い）を作り、その URL を返す
 *   POST /api/billing/portal                                     お支払いの管理・解約の画面（Stripe のカスタマーポータル）の URL を返す
 *   POST /api/billing/webhook                                    Stripe からの通知。署名を確かめ、サブスクの最新の状態を Supabase の subscriptions に書く
 *
 * 利用者の確認：Authorization: Bearer <Supabase のアクセストークン> を Supabase の /auth/v1/user で確かめる（自前で JWT を解かない）。
 * 秘密の値はすべて Cloudflare Pages の環境変数（暗号化）で渡し、リポジトリには置かない（docs/development/billing.md）：
 *   STRIPE_SECRET_KEY（sk_test_…）・STRIPE_WEBHOOK_SECRET（whsec_…）・SUPABASE_SERVICE_ROLE_KEY
 *   STRIPE_PRICE_MONTHLY・STRIPE_PRICE_YEARLY（price_…。秘密ではない）
 *   BILLING_ALLOW_LIVE：'1' のときだけ本番の鍵（sk_live_…）を使う。本人の合図があるまで設定しない（本番の課金を有効化しない）
 * 設定が欠けている・本番の鍵で許可が無いときは 503 を返し、何もしない（静寂）。
 */
const SUPABASE_URL = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_EBJgv4wDXdGifZ8JH_o7CA_hxpISl67';  // 公開キー（account.js と同じ）
const STRIPE_API = 'https://api.stripe.com/v1';
const WEBHOOK_TOLERANCE_SEC = 300;
const LIVE_STATUSES = ['trialing', 'active', 'past_due', 'unpaid', 'paused', 'incomplete'];

const jsonRes = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

function billingConfig(env) {
    const key = env.STRIPE_SECRET_KEY || '';
    const cfg = {
        key,
        webhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
        serviceKey: env.SUPABASE_SERVICE_ROLE_KEY || '',
        supabaseUrl: env.SUPABASE_URL || SUPABASE_URL,
        prices: { monthly: env.STRIPE_PRICE_MONTHLY || '', yearly: env.STRIPE_PRICE_YEARLY || '' },
    };
    if (!/^(sk|rk)_(test|live)_/.test(key) || !cfg.serviceKey) return { error: 'billing_not_configured' };
    if (/^(sk|rk)_live_/.test(key) && env.BILLING_ALLOW_LIVE !== '1') return { error: 'live_billing_disabled' };
    return cfg;
}

/* Stripe の API（form 形式）。入れ子は a[b][c] の名前に平らにする */
function formEncode(obj, prefix, out) {
    out = out || new URLSearchParams();
    for (const [k, v] of Object.entries(obj)) {
        if (v === undefined || v === null) continue;
        const name = prefix ? `${prefix}[${k}]` : k;
        if (Array.isArray(v)) v.forEach((x, i) => (typeof x === 'object' ? formEncode(x, `${name}[${i}]`, out) : out.append(`${name}[${i}]`, String(x))));
        else if (typeof v === 'object') formEncode(v, name, out);
        else out.append(name, String(v));
    }
    return out;
}
async function stripe(cfg, method, path, params, idem) {
    const headers = { Authorization: `Bearer ${cfg.key}` };
    let body;
    if (method !== 'GET') { headers['Content-Type'] = 'application/x-www-form-urlencoded'; body = formEncode(params || {}).toString(); }
    if (idem) headers['Idempotency-Key'] = idem;
    const res = await fetch(STRIPE_API + path + (method === 'GET' && params ? '?' + formEncode(params).toString() : ''), { method, headers, body });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error((data.error && data.error.message) || `stripe ${res.status}`); e.status = res.status; throw e; }
    return data;
}

/* Supabase：サービスキーで subscriptions を読み書きする（RLS を通らない。Worker の中だけ） */
async function sbAdmin(cfg, method, path, body, extraHeaders) {
    const res = await fetch(cfg.supabaseUrl + '/rest/v1/' + path, {
        method,
        headers: Object.assign({ apikey: cfg.serviceKey, Authorization: `Bearer ${cfg.serviceKey}`, 'Content-Type': 'application/json' }, extraHeaders || {}),
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) { const e = new Error(`supabase ${res.status}`); e.status = res.status; throw e; }
    const t = await res.text();
    return t ? JSON.parse(t) : null;
}
const getSubRow = async (cfg, userId) => (await sbAdmin(cfg, 'GET', `subscriptions?user_id=eq.${encodeURIComponent(userId)}&select=*`))[0] || null;
const upsertSubRow = (cfg, row) => sbAdmin(cfg, 'POST', 'subscriptions?on_conflict=user_id', row, { Prefer: 'resolution=merge-duplicates,return=minimal' });

/* 利用者の確認：アクセストークンを Supabase に問い合わせる */
async function authUser(request, cfg) {
    const m = /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') || '');
    if (!m) return null;
    const res = await fetch(cfg.supabaseUrl + '/auth/v1/user', { headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${m[1]}` } });
    if (!res.ok) return null;
    const u = await res.json().catch(() => null);
    return u && u.id ? { id: u.id, email: u.email || '', token: m[1] } : null;
}
/* 学生の申告が有効か（#599 の is_student()。利用者自身のトークンで呼ぶ）。学生は Stripe を通さない */
async function isStudent(cfg, user) {
    const res = await fetch(cfg.supabaseUrl + '/rest/v1/rpc/is_student', { method: 'POST', headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' }, body: '{}' });
    if (!res.ok) return false;
    return (await res.json().catch(() => false)) === true;
}

function sameOriginBase(request) { return new URL(request.url).origin; }

async function billingCheckout(request, env) {
    const cfg = billingConfig(env);
    if (cfg.error) return jsonRes(503, { error: cfg.error });
    const user = await authUser(request, cfg);
    if (!user) return jsonRes(401, { error: 'not_signed_in' });
    const body = await request.json().catch(() => ({}));
    const plan = body && body.plan;
    const price = cfg.prices[plan];
    if (!price) return jsonRes(400, { error: 'invalid_plan' });
    if (await isStudent(cfg, user)) return jsonRes(409, { error: 'student' });
    let row = await getSubRow(cfg, user.id);
    if (row && LIVE_STATUSES.includes(row.status) && row.status !== 'incomplete') return jsonRes(409, { error: 'already_subscribed' });
    let customer = row && row.stripe_customer_id;
    if (!customer) {
        const c = await stripe(cfg, 'POST', '/customers', { email: user.email || undefined, metadata: { user_id: user.id } }, `cus-${user.id}`);
        customer = c.id;
        await upsertSubRow(cfg, { user_id: user.id, stripe_customer_id: customer });
    }
    const base = sameOriginBase(request);
    const session = await stripe(cfg, 'POST', '/checkout/sessions', {
        mode: 'subscription',
        customer,
        client_reference_id: user.id,
        line_items: [{ price, quantity: 1 }],
        subscription_data: { metadata: { user_id: user.id } },
        metadata: { user_id: user.id },
        locale: 'ja',
        success_url: `${base}/account?billing=success`,
        cancel_url: `${base}/account?billing=cancel`,
    });
    return jsonRes(200, { url: session.url });
}

async function billingPortal(request, env) {
    const cfg = billingConfig(env);
    if (cfg.error) return jsonRes(503, { error: cfg.error });
    const user = await authUser(request, cfg);
    if (!user) return jsonRes(401, { error: 'not_signed_in' });
    const row = await getSubRow(cfg, user.id);
    if (!row || !row.stripe_customer_id) return jsonRes(404, { error: 'no_customer' });
    const s = await stripe(cfg, 'POST', '/billing_portal/sessions', { customer: row.stripe_customer_id, return_url: `${sameOriginBase(request)}/account` });
    return jsonRes(200, { url: s.url });
}

/* Stripe-Signature: t=<秒>,v1=<hex>[,v1=…]。HMAC-SHA256(secret, "<t>.<生の本文>") と比べる（定数時間） */
async function verifyStripeSignature(raw, header, secret, nowSec) {
    if (!header || !secret) return false;
    const parts = header.split(',').map((x) => x.split('='));
    const t = (parts.find((p) => p[0] === 't') || [])[1];
    const sigs = parts.filter((p) => p[0] === 'v1').map((p) => p[1]);
    if (!t || !sigs.length || !/^\d+$/.test(t)) return false;
    if (Math.abs((nowSec == null ? Math.floor(Date.now() / 1000) : nowSec) - Number(t)) > WEBHOOK_TOLERANCE_SEC) return false;
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${t}.${raw}`)));
    const hex = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
    return sigs.some((s) => {
        if (s.length !== hex.length) return false;
        let d = 0; for (let i = 0; i < hex.length; i++) d |= hex.charCodeAt(i) ^ s.charCodeAt(i);
        return d === 0;
    });
}

/* サブスクリプション（Stripe のオブジェクト）→ subscriptions の行。期間の終わりは新しい API 版では items 側にある */
function rowFromSubscription(sub, cfg, userId) {
    const item = sub.items && sub.items.data && sub.items.data[0];
    const priceId = item && item.price && item.price.id;
    const end = sub.current_period_end || (item && item.current_period_end) || null;
    return {
        user_id: userId,
        stripe_customer_id: typeof sub.customer === 'string' ? sub.customer : (sub.customer && sub.customer.id),
        stripe_subscription_id: sub.id,
        status: sub.status,
        plan: priceId === cfg.prices.monthly ? 'monthly' : priceId === cfg.prices.yearly ? 'yearly' : null,
        current_period_end: end ? new Date(end * 1000).toISOString() : null,
        cancel_at_period_end: !!(sub.cancel_at_period_end || sub.cancel_at),
    };
}

async function billingWebhook(request, env) {
    const cfg = billingConfig(env);
    if (cfg.error) return jsonRes(503, { error: cfg.error });
    const raw = await request.text();
    if (!(await verifyStripeSignature(raw, request.headers.get('Stripe-Signature'), cfg.webhookSecret))) return jsonRes(400, { error: 'bad_signature' });
    let event;
    try { event = JSON.parse(raw); } catch (_) { return jsonRes(400, { error: 'bad_payload' }); }
    const obj = (event.data && event.data.object) || {};
    let subId = null;
    if (event.type === 'checkout.session.completed' && obj.mode === 'subscription') subId = obj.subscription;
    else if (/^customer\.subscription\.(created|updated|deleted|paused|resumed)$/.test(event.type)) subId = obj.id;
    if (!subId) return jsonRes(200, { received: true, ignored: event.type });
    /* 通知の順番は前後するので、届いた中身ではなく Stripe から最新の状態を取り直して書く */
    const sub = await stripe(cfg, 'GET', `/subscriptions/${encodeURIComponent(subId)}`);
    let userId = (sub.metadata && sub.metadata.user_id) || obj.client_reference_id || null;
    if (!userId) {
        const cus = typeof sub.customer === 'string' ? sub.customer : sub.customer && sub.customer.id;
        const r = await sbAdmin(cfg, 'GET', `subscriptions?stripe_customer_id=eq.${encodeURIComponent(cus)}&select=user_id`);
        userId = r && r[0] && r[0].user_id;
    }
    if (!userId) return jsonRes(200, { received: true, ignored: 'unknown_user' });
    try {
        await upsertSubRow(cfg, rowFromSubscription(sub, cfg, userId));
    } catch (e) {
        /* 退会済み（auth.users に無い）利用者の通知は、書く先が無いので受け取っただけにする */
        if (e.status === 409 || e.status === 400) return jsonRes(200, { received: true, ignored: 'no_user_row' });
        throw e;
    }
    return jsonRes(200, { received: true });
}

async function billing(request, env, url) {
    if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } });
    /* 申し込み・管理は同じサイトの画面からだけ（Origin を確かめる）。通知は Stripe から（署名で確かめる） */
    if (url.pathname !== '/api/billing/webhook') {
        const origin = request.headers.get('Origin');
        if (origin && origin !== url.origin) return jsonRes(403, { error: 'bad_origin' });
    }
    try {
        if (url.pathname === '/api/billing/checkout') return await billingCheckout(request, env);
        if (url.pathname === '/api/billing/portal') return await billingPortal(request, env);
        if (url.pathname === '/api/billing/webhook') return await billingWebhook(request, env);
    } catch (_) {
        return jsonRes(502, { error: 'upstream' });
    }
    return jsonRes(404, { error: 'not_found' });
}

export const _billing = { verifyStripeSignature, rowFromSubscription, formEncode };  // 検証用

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        if (url.pathname.startsWith('/api/billing/')) return billing(request, env, url);
        if (WORD_PATH.test(url.pathname)) return relayWord(request, env, url);
        return ogp(request, env);
    },
};
