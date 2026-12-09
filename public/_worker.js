/*
 * Cloudflare Pages の _worker.js（advanced mode）。
 * このファイルがあると functions/ ディレクトリは無視されるので、Worker の処理はすべてここに置く。
 *
 * 1. 語ページの中継：/{ja,en,es,sv}/word/* は第2の Pages プロジェクト（公開ルートはリポジトリの words/）から返す。
 *    URL は変えない。env.WORDS_ORIGIN で中継先を差し替えられる。
 * 2. 言語別 OGP の書き換え（/en, /es, /sv）。
 * 3. /api/billing/*：/prep のサブスクリプション（Stripe。キュー #594）。申し込み・お支払いの管理・退会前の解約・Webhook。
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
 * /prep のサブスクリプション（Stripe。キュー #594）。docs/development/prep-billing.md が正本。
 *
 * 売るのはサイト内での /prep の利用だけ（読むこと・検索は無料のまま）。価格は Stripe の管理画面で作った Price（月 ¥1,000・年 ¥9,800）を
 * 環境変数で指す。学生は Stripe を通さない（申告だけで無料。判定は DB の is_student()）。
 * /prep を使える条件そのものは、ブラウザ側の Account.prepAccess()（account.js）の1か所にまとめてある。ここは Stripe と DB の橋渡しだけ。
 *
 * 秘密情報はコードに書かない。Cloudflare Pages の環境変数（Production / Preview で別々に設定できる）から読む：
 *   STRIPE_SECRET_KEY       Stripe のシークレットキー（テストは sk_test_…）
 *   STRIPE_WEBHOOK_SECRET   Webhook の署名シークレット（whsec_…）
 *   STRIPE_PRICE_MONTHLY    月額 ¥1,000 の Price ID（price_…）
 *   STRIPE_PRICE_YEARLY     年額 ¥9,800 の Price ID
 *   SUPABASE_SECRET_KEY     Supabase の Secret key（prep_subscriptions へ書くためだけに使う。ブラウザには出さない）
 *   PREP_PAYWALL            'on' のときだけ /prep に課金の壁を置く（未設定＝壁なし。ログインだけで使える従来どおり）
 *   BILLING_LIVE            本番のキー（sk_live_…）を使ってよいという合図。'on' でなければ本番のキーでは申し込みを受け付けない
 *
 * 経路（すべて JSON。Cache-Control: no-store）：
 *   GET  /api/billing/config      壁の有無と、申し込みを受け付けられるか（off / test / live）。ログイン不要
 *   POST /api/billing/checkout    { plan: 'monthly'|'yearly', return } → { url }（Stripe の決済画面）。要ログイン
 *   POST /api/billing/portal      { return } → { url }（Stripe のお支払いの管理画面＝解約・カードの変更・領収書）。要ログイン
 *   POST /api/billing/cancel-now  退会の前に、有効な申し込みをその場で解約する。要ログイン
 *   POST /api/billing/webhook     Stripe からの知らせ（署名を確かめてから、サブスクリプションを Stripe から取り直して DB に写す）
 */
const SUPABASE_URL = 'https://qtybsbykpkdkpbfvxnwa.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_EBJgv4wDXdGifZ8JH_o7CA_hxpISl67';
const STRIPE_API = 'https://api.stripe.com';
const PLANS = ['monthly', 'yearly'];
const ACTIVE = ['active', 'trialing'];
const DEFAULT_RETURN = '/account';  /* 戻り先が無い・不正なときはアカウントの画面へ（/prep から申し込むときは、画面がその箇所を return で渡す） */
const SIG_TOLERANCE_SEC = 300;

function jsonRes(status, data) {
    return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}
const fail = (status, code) => jsonRes(status, { error: code });

/* 申し込みを受け付けられるか：'off'（未設定・本番キーで合図なし）／'test'／'live' */
function billingMode(env) {
    const key = env.STRIPE_SECRET_KEY || '';
    if (!key || !env.STRIPE_PRICE_MONTHLY || !env.STRIPE_PRICE_YEARLY || !env.SUPABASE_SECRET_KEY) return 'off';
    if (/^(sk|rk)_test_/.test(key)) return 'test';
    if (/^(sk|rk)_live_/.test(key)) return env.BILLING_LIVE === 'on' ? 'live' : 'off';
    return 'off';
}

/* 戻り先：同じサイトのパスだけ（//evil や \ を含むものは既定へ） */
function safeReturn(r) {
    const s = typeof r === 'string' ? r : '';
    return /^\/(?![/\\])[^\\\s]*$/.test(s) && s.length <= 500 ? s : DEFAULT_RETURN;
}
function withParam(origin, path, key, value) {
    const u = new URL(path, origin);
    u.searchParams.set(key, value);
    return u.toString();
}

/* ───────── Stripe（SDK は使わず REST を直接。form-encoded） ───────── */
function formEncode(obj, prefix, out) {
    out = out || new URLSearchParams();
    for (const [k, v] of Object.entries(obj)) {
        if (v === undefined || v === null) continue;
        const key = prefix ? `${prefix}[${k}]` : k;
        if (typeof v === 'object') formEncode(v, key, out);
        else out.append(key, String(v));
    }
    return out;
}
async function stripe(env, method, path, params) {
    const init = { method, headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } };
    if (params && method !== 'GET') {
        init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
        init.body = formEncode(params).toString();
    }
    const res = await fetch(STRIPE_API + path, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error('stripe ' + res.status + ' ' + ((data.error && data.error.message) || '')), { status: res.status, stripe: data.error });
    return data;
}

/* ───────── Supabase ───────── */
async function getUser(request) {
    const m = /^Bearer\s+(\S+)$/.exec(request.headers.get('Authorization') || '');
    if (!m) return null;
    const res = await fetch(SUPABASE_URL + '/auth/v1/user', { headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${m[1]}` } });
    if (!res.ok) return null;
    const u = await res.json().catch(() => null);
    return u && u.id ? { id: u.id, email: u.email || '' } : null;
}
/* Secret key（sb_secret_…）は apikey ヘッダーだけで送る。旧式の service_role（JWT）なら Authorization にも載せる */
function adminHeaders(env, extra) {
    const h = Object.assign({ apikey: env.SUPABASE_SECRET_KEY }, extra || {});
    if (/^eyJ/.test(env.SUPABASE_SECRET_KEY)) h.Authorization = `Bearer ${env.SUPABASE_SECRET_KEY}`;
    return h;
}
const SUB_COLS = 'user_id,stripe_customer_id,stripe_subscription_id,status,plan,current_period_end,cancel_at_period_end';
async function getRow(env, column, value) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/prep_subscriptions?${column}=eq.${encodeURIComponent(value)}&select=${SUB_COLS}`, { headers: adminHeaders(env) });
    if (!res.ok) throw new Error('supabase select ' + res.status);
    const rows = await res.json();
    return rows[0] || null;
}
async function upsertRow(env, row) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/prep_subscriptions?on_conflict=user_id`, {
        method: 'POST',
        headers: adminHeaders(env, { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(row),
    });
    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw Object.assign(new Error('supabase upsert ' + res.status), { pgCode: body.code });
    }
}
function rowActive(row) {
    return !!(row && ACTIVE.includes(row.status) && row.current_period_end && Date.parse(row.current_period_end) + 2 * 86400000 > Date.now());
}

/* ───────── 経路 ───────── */
async function checkout(request, env, url) {
    const user = await getUser(request);
    if (!user) return fail(401, 'not_signed_in');
    const body = await request.json().catch(() => ({}));
    const plan = body && body.plan;
    if (!PLANS.includes(plan)) return fail(400, 'invalid_plan');
    const ret = safeReturn(body.return);
    const row = await getRow(env, 'user_id', user.id);
    if (rowActive(row)) return fail(409, 'already_subscribed');
    let customer = row && row.stripe_customer_id;
    if (!customer) {
        const c = await stripe(env, 'POST', '/v1/customers', { email: user.email || undefined, metadata: { user_id: user.id } });
        customer = c.id;
        await upsertRow(env, { user_id: user.id, stripe_customer_id: customer, status: 'none' });
    }
    const session = await stripe(env, 'POST', '/v1/checkout/sessions', {
        mode: 'subscription',
        customer,
        client_reference_id: user.id,
        line_items: { 0: { price: plan === 'yearly' ? env.STRIPE_PRICE_YEARLY : env.STRIPE_PRICE_MONTHLY, quantity: 1 } },
        subscription_data: { metadata: { user_id: user.id } },
        metadata: { user_id: user.id },
        locale: 'ja',
        success_url: withParam(url.origin, ret, 'billing', 'done'),
        cancel_url: withParam(url.origin, ret, 'billing', 'cancel'),
    });
    return jsonRes(200, { url: session.url });
}

async function portal(request, env, url) {
    const user = await getUser(request);
    if (!user) return fail(401, 'not_signed_in');
    const body = await request.json().catch(() => ({}));
    const row = await getRow(env, 'user_id', user.id);
    if (!row || !row.stripe_customer_id) return fail(404, 'no_customer');
    const s = await stripe(env, 'POST', '/v1/billing_portal/sessions', { customer: row.stripe_customer_id, return_url: new URL(safeReturn(body && body.return || '/account'), url.origin).toString() });
    return jsonRes(200, { url: s.url });
}

/* 退会の前：有効な（または支払い待ちの）申し込みをその場で解約する。解約できなければ退会を止められるよう、失敗は 5xx で返す */
async function cancelNow(request, env) {
    const user = await getUser(request);
    if (!user) return fail(401, 'not_signed_in');
    const row = await getRow(env, 'user_id', user.id);
    if (!row || !row.stripe_subscription_id || ['canceled', 'incomplete_expired', 'none'].includes(row.status)) return jsonRes(200, { ok: true, canceled: false });
    try {
        await stripe(env, 'DELETE', '/v1/subscriptions/' + encodeURIComponent(row.stripe_subscription_id));
    } catch (e) {
        if (!(e.status === 404 || (e.stripe && /canceled/i.test(e.stripe.message || '')))) throw e;  /* 既に解約済み・存在しないなら続けてよい */
    }
    await upsertRow(env, { user_id: user.id, stripe_customer_id: row.stripe_customer_id, status: 'canceled', cancel_at_period_end: false });
    return jsonRes(200, { ok: true, canceled: true });
}

/* Stripe の署名（Stripe-Signature: t=…,v1=…）。HMAC-SHA256(secret, `${t}.${body}`) を v1 のいずれかと比べ、時刻のずれは5分まで */
async function verifyStripeSignature(payload, header, secret, nowSec) {
    if (!header || !secret) return false;
    let t = null; const v1 = [];
    for (const part of header.split(',')) {
        const i = part.indexOf('=');
        const k = part.slice(0, i).trim(), v = part.slice(i + 1).trim();
        if (k === 't') t = v; else if (k === 'v1') v1.push(v);
    }
    if (!t || !/^\d+$/.test(t) || !v1.length) return false;
    const now = nowSec == null ? Math.floor(Date.now() / 1000) : nowSec;
    if (Math.abs(now - Number(t)) > SIG_TOLERANCE_SEC) return false;
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${t}.${payload}`)));
    const hex = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
    return v1.some((s) => {
        if (s.length !== hex.length) return false;
        let d = 0;
        for (let i = 0; i < s.length; i++) d |= s.charCodeAt(i) ^ hex.charCodeAt(i);
        return d === 0;
    });
}

function planOf(env, sub) {
    const item = sub.items && sub.items.data && sub.items.data[0];
    const price = item && item.price && item.price.id;
    if (price && price === env.STRIPE_PRICE_YEARLY) return 'yearly';
    if (price && price === env.STRIPE_PRICE_MONTHLY) return 'monthly';
    const iv = item && item.price && item.price.recurring && item.price.recurring.interval;
    return iv === 'year' ? 'yearly' : iv === 'month' ? 'monthly' : null;
}
/* 期間の終わり：古い API 版はサブスクリプション直下、2025 年以降の版は items 側にある。どちらでも読む */
function periodEndOf(sub) {
    const item = sub.items && sub.items.data && sub.items.data[0];
    const sec = sub.current_period_end || (item && item.current_period_end) || null;
    return sec ? new Date(sec * 1000).toISOString() : null;
}

/* 知らせの中身は信用せず（順番の入れ替わり・古い版の知らせがある）、サブスクリプションを Stripe から取り直して写す */
async function syncSubscription(env, subId, userHint) {
    const sub = await stripe(env, 'GET', '/v1/subscriptions/' + encodeURIComponent(subId));
    const customer = typeof sub.customer === 'string' ? sub.customer : sub.customer && sub.customer.id;
    let userId = (sub.metadata && sub.metadata.user_id) || userHint || null;
    if (!userId && customer) { const r = await getRow(env, 'stripe_customer_id', customer); userId = r && r.user_id; }
    if (!userId) return 'no_user';
    const row = await getRow(env, 'user_id', userId);
    /* 別の申し込みが有効な間に、古い申し込みの終了の知らせが来ても、有効な方を上書きしない */
    if (row && row.stripe_subscription_id && row.stripe_subscription_id !== sub.id && rowActive(row) && !ACTIVE.includes(sub.status)) return 'stale';
    try {
        await upsertRow(env, {
            user_id: userId,
            stripe_customer_id: customer,
            stripe_subscription_id: sub.id,
            status: sub.status,
            plan: planOf(env, sub),
            current_period_end: periodEndOf(sub),
            cancel_at_period_end: !!(sub.cancel_at_period_end || sub.cancel_at),
        });
    } catch (e) {
        if (e.pgCode === '23503') return 'user_gone';  /* 退会済みのアカウント：写す先が無い（再送させない） */
        throw e;
    }
    return 'synced';
}

async function webhook(request, env) {
    if (!env.STRIPE_WEBHOOK_SECRET || !env.STRIPE_SECRET_KEY || !env.SUPABASE_SECRET_KEY) return fail(503, 'billing_not_configured');
    const payload = await request.text();
    if (!(await verifyStripeSignature(payload, request.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET))) return fail(400, 'bad_signature');
    let event;
    try { event = JSON.parse(payload); } catch (_) { return fail(400, 'bad_payload'); }
    const obj = (event.data && event.data.object) || {};
    let result = 'ignored';
    if (event.type === 'checkout.session.completed' && obj.mode === 'subscription' && obj.subscription) {
        result = await syncSubscription(env, typeof obj.subscription === 'string' ? obj.subscription : obj.subscription.id, obj.client_reference_id || (obj.metadata && obj.metadata.user_id));
    } else if (/^customer\.subscription\.(created|updated|deleted|paused|resumed)$/.test(event.type) && obj.id) {
        result = await syncSubscription(env, obj.id, obj.metadata && obj.metadata.user_id);
    }
    return jsonRes(200, { received: true, result });
}

async function billing(request, env, url) {
    const route = url.pathname.replace(/^\/api\/billing\//, '');
    try {
        if (route === 'config') {
            if (request.method !== 'GET' && request.method !== 'HEAD') return fail(405, 'method_not_allowed');
            return jsonRes(200, { paywall: env.PREP_PAYWALL === 'on', billing: billingMode(env) });
        }
        if (request.method !== 'POST') return fail(405, 'method_not_allowed');
        if (route === 'webhook') return await webhook(request, env);
        if (billingMode(env) === 'off') return fail(503, 'billing_not_configured');
        if (route === 'checkout') return await checkout(request, env, url);
        if (route === 'portal') return await portal(request, env, url);
        if (route === 'cancel-now') return await cancelNow(request, env);
        return fail(404, 'not_found');
    } catch (e) {
        console.error('billing', route, e && e.message);
        return fail(502, 'billing_failed');
    }
}

const worker = {
    async fetch(request, env) {
        const url = new URL(request.url);
        if (WORD_PATH.test(url.pathname)) return relayWord(request, env, url);
        if (url.pathname.startsWith('/api/billing/')) return billing(request, env || {}, url);
        return ogp(request, env);
    },
};
/* 検証用（tests/verify-billing-worker.mjs）。Worker の動作には使わない */
Object.defineProperty(worker, '_billing', { value: { billingMode, safeReturn, verifyStripeSignature, formEncode, planOf, periodEndOf }, enumerable: false });
export default worker;
