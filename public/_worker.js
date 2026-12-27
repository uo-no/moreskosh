/*
 * Cloudflare Pages の _worker.js（advanced mode）。
 * このファイルがあると functions/ ディレクトリは無視されるので、Worker の処理はすべてここに置く。
 *
 * 1. 語ページの中継：/{ja,en,es,sv}/word/* は第2の Pages プロジェクト（公開ルートはリポジトリの words/）から返す。
 *    URL は変えない。env.WORDS_ORIGIN で中継先を差し替えられる。
 * 2. 言語別 OGP の書き換え（/en, /sv。/es は #722 で 410 に閉じた）。
 * 3. /prep の有料化（キュー #594）：/api/billing/*（申し込み・お支払いの管理・Stripe からの通知）。
 *    /pdf の有料化の基盤（キュー #634）：/api/billing/pdf-checkout（ページ分のパックの都度払い）と、同じ webhook でのクレジットの記録。
 * 4. 異常の記録と通知（キュー #672）：課金まわりで落ちたところを Supabase の ops_events に記録し、本番では Resend で運営者へメールする。
 * 5. 日本語の章・節の URL（/ja/{書}/{章}[/{節}]）：JS の実行前の HTML に、箇所名と本文の冒頭（口語訳）を入れる（キュー #905）。
 * 6. それ以外は静的アセットをそのまま返す。
 *
 * 呼び出されるパスは public/_routes.json の include に限る。
 */
const WORDS_ORIGIN = 'https://moreskosh-words.pages.dev';
const WORD_PATH = /^\/(ja|en|es|sv)\/word\//;
/*
 * スペイン語（/es, /es/*）の全面非公開（キュー #722）：既存 URL は日本語ページへ寄せず 410（Gone）で閉じる。
 * データ（words/es・public/es・assets/i18n/es.json ほか）とコードは消さず眠らせてある。復活するときは
 * この GONE_PATH を外し、i18n.js の SUPPORTED・言語メニューの es ボタン・sitemap・hreflang を戻す。
 * 他言語の OGP・語ページ中継は変えない（ogp() の es 分岐は到達しないが、復活用に残す）。
 */
const GONE_PATH = /^\/es(\/|$)/;
function gone() {
    return new Response('410 Gone', {
        status: 410,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Robots-Tag': 'noindex' },
    });
}

/* 中継先へ渡すのは内容の選択と再検証に要るヘッダーだけ（Cookie などは渡さない） */
const PASS_HEADERS = ['accept', 'accept-language', 'if-none-match', 'if-modified-since'];

/*
 * Preview（<ブランチ>.moreskosh.pages.dev）の語ページ：同じブランチ名の語ページ側のプレビュー
 * （<ブランチ>.moreskosh-words.pages.dev）を先に見る。無い・落ちているときは従来どおり本番の語ページ側へ落とす。
 * これが無いと、ブランチで語ページの生成物（words/）を変えても、プレビューには本番の古い語ページが出る（キュー #722）。
 * env.WORDS_ORIGIN があればそれが最優先（従来どおり）。本番（moreskosh.com 等）・ハッシュ付き URL は対象外。
 */
function previewWordsOrigin(url) {
    const m = /^([a-z0-9-]+)\.moreskosh\.pages\.dev$/.exec(url.hostname);
    if (!m || /^[0-9a-f]{8}$/.test(m[1])) return null;
    return 'https://' + m[1] + '.moreskosh-words.pages.dev';
}

async function relayWord(request, env, url) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    const headers = new Headers();
    for (const h of PASS_HEADERS) { const v = request.headers.get(h); if (v) headers.set(h, v); }
    const fetchFrom = async (origin) => {
        const res = await fetch(origin + url.pathname + url.search, { method: request.method, headers, redirect: 'manual' });
        const out = new Response(res.body, res);
        /* 末尾スラッシュ補完などの転送先が中継先の絶対 URL なら、本体の URL に直す */
        const loc = out.headers.get('Location');
        if (loc && loc.startsWith(origin + '/')) out.headers.set('Location', loc.slice(origin.length));
        return out;
    };
    const prod = env.WORDS_ORIGIN || WORDS_ORIGIN;
    const preview = env.WORDS_ORIGIN ? null : previewWordsOrigin(url);
    if (preview) {
        try {
            const out = await fetchFrom(preview);
            if (out.status === 200 || out.status === 304) return out;
        } catch (_) { /* 本番の語ページ側へ */ }
    }
    try {
        return await fetchFrom(prod);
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
 * 価格：一般は月 ¥1,000・年 ¥9,800（Stripe の価格 ID を環境変数で渡す）。学生は #599 の申告で無料、モニターは #665 の運営者の付与で無料（どちらもここは通らない）。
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
        /* #634：/pdf のパック（都度払い・税込）。price_… は秘密ではない */
        pdfPrices: { p25: env.STRIPE_PRICE_PDF_P25 || '', p90: env.STRIPE_PRICE_PDF_P90 || '', unlimited: env.STRIPE_PRICE_PDF_UNLIMITED || '' },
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

/* 無料モニター付与が有効か（#665 の is_monitor()。利用者自身のトークンで呼ぶ）。モニターも Stripe を通さない。
   関数がまだ無い（マイグレーション未実行）・読めないときは false（＝従来どおり申し込める） */
async function isMonitor(cfg, user) {
    const res = await fetch(cfg.supabaseUrl + '/rest/v1/rpc/is_monitor', { method: 'POST', headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' }, body: '{}' });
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
    if (await isMonitor(cfg, user)) return jsonRes(409, { error: 'monitor' });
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

async function billingWebhook(request, env, report) {
    const cfg = billingConfig(env);
    if (cfg.error) return jsonRes(503, { error: cfg.error });
    const raw = await request.text();
    if (!(await verifyStripeSignature(raw, request.headers.get('Stripe-Signature'), cfg.webhookSecret))) {
        /* #672：記録（本番では通知）。応答は従来どおり 400 */
        if (report) await report('webhook_signature_failure', { has_signature_header: !!request.headers.get('Stripe-Signature') });
        return jsonRes(400, { error: 'bad_signature' });
    }
    let event;
    try { event = JSON.parse(raw); } catch (_) { return jsonRes(400, { error: 'bad_payload' }); }
    /* #672：処理中の例外に通知の種類を添える（記録用。処理と応答は変えない） */
    try { return await billingWebhookEvent(cfg, event); } catch (e) {
        if (e && typeof e === 'object' && event && typeof event.type === 'string') e.opsEventType = event.type;
        throw e;
    }
}
async function billingWebhookEvent(cfg, event) {
    const obj = (event.data && event.data.object) || {};
    /* #634：/pdf のパック（都度払い）。サブスクとは別に処理する */
    if (/^checkout\.session\.(completed|async_payment_succeeded)$/.test(event.type) && obj.mode === 'payment') return pdfCreditWebhook(cfg, obj);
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

/*
 * /pdf の有料化の基盤（キュー #634）：ページ分のクレジットの都度払い
 *
 *   POST /api/billing/pdf-checkout  { pack: 'p25' | 'p90' | 'unlimited', returnPath?: '/pdf…' }
 *     ログイン中の利用者の Stripe Checkout（都度払い・mode=payment）を作り、その URL を返す。
 *     metadata に user_id・パック（pack）・kind=pdf_credit を入れる。戻り先は returnPath（/pdf で始まる同じサイトの道だけ。既定は /pdf）に
 *     credit=success／credit=cancel を足したもの（購入後に元の冊子へ戻れるように。画面側の扱いは #635）。
 *     既に使い放題なら 409。顧客は /prep と同じ Stripe の顧客を使い回す（subscriptions の stripe_customer_id）。
 *   webhook（/api/billing/webhook）：checkout.session.completed／async_payment_succeeded で mode=payment・kind=pdf_credit のものを、
 *     Stripe から Checkout を取り直し（line_items つき）、支払い済み・JPY・パックの価格が合うときだけ、
 *     Supabase の pdf_credit_record_purchase（service_role だけが呼べる）で台帳に purchase（p90 は bonus も）を記録する。
 *     同じ Checkout の再送は、台帳の一意制約（stripe_session_id）で何も足さない。
 *   パックの中身（ページ数・ボーナス）は DB 側の関数が決める。ここではパック名と実際に払った金額（amount_total）を渡すだけ。
 * 環境変数：STRIPE_PRICE_PDF_P25（¥1,000）・STRIPE_PRICE_PDF_P90（¥3,000）・STRIPE_PRICE_PDF_UNLIMITED（¥15,000）。どれも price_…（秘密ではない）。
 */
const PDF_PACKS = Object.freeze({ p25: { yen: 1000 }, p90: { yen: 3000 }, unlimited: { yen: 15000 } });
/* 戻り先：/pdf で始まる同じサイトの道だけ（それ以外は /pdf）。credit=… は付け直す */
function pdfReturnPath(p, result) {
    let u;
    try { u = new URL(typeof p === 'string' && p ? p : '/pdf', 'https://x.invalid'); } catch (_) { u = new URL('/pdf', 'https://x.invalid'); }
    if (u.origin !== 'https://x.invalid' || !/^\/pdf(\/|$)/.test(u.pathname) || typeof p !== 'string' || !p.startsWith('/') || p.startsWith('//')) u = new URL('/pdf', 'https://x.invalid');
    u.searchParams.delete('credit');
    u.searchParams.set('credit', result);
    u.hash = '';
    return u.pathname + u.search;
}
/* 自分の残高（利用者自身のトークンで pdf_credit_status を呼ぶ）。読めなければ null */
async function pdfCreditStatus(cfg, user) {
    const res = await fetch(cfg.supabaseUrl + '/rest/v1/rpc/pdf_credit_status', { method: 'POST', headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' }, body: '{}' });
    if (!res.ok) return null;
    const d = await res.json().catch(() => null);
    return Array.isArray(d) ? d[0] || null : d;
}

async function pdfCheckout(request, env) {
    const cfg = billingConfig(env);
    if (cfg.error) return jsonRes(503, { error: cfg.error });
    const user = await authUser(request, cfg);
    if (!user) return jsonRes(401, { error: 'not_signed_in' });
    const body = await request.json().catch(() => ({}));
    const pack = body && body.pack;
    if (!Object.prototype.hasOwnProperty.call(PDF_PACKS, pack)) return jsonRes(400, { error: 'invalid_pack' });
    const price = cfg.pdfPrices[pack];
    if (!price) return jsonRes(503, { error: 'billing_not_configured' });
    const st = await pdfCreditStatus(cfg, user);
    if (st && st.unlimited) return jsonRes(409, { error: 'already_unlimited' });
    let row = await getSubRow(cfg, user.id);
    let customer = row && row.stripe_customer_id;
    if (!customer) {
        const c = await stripe(cfg, 'POST', '/customers', { email: user.email || undefined, metadata: { user_id: user.id } }, `cus-${user.id}`);
        customer = c.id;
        await upsertSubRow(cfg, { user_id: user.id, stripe_customer_id: customer });
    }
    const base = sameOriginBase(request);
    const meta = { kind: 'pdf_credit', user_id: user.id, pack };
    const session = await stripe(cfg, 'POST', '/checkout/sessions', {
        mode: 'payment',
        customer,
        client_reference_id: user.id,
        line_items: [{ price, quantity: 1 }],
        payment_intent_data: { metadata: meta },
        metadata: meta,
        locale: 'ja',
        success_url: base + pdfReturnPath(body.returnPath, 'success'),
        cancel_url: base + pdfReturnPath(body.returnPath, 'cancel'),
    });
    return jsonRes(200, { url: session.url });
}

async function pdfCreditWebhook(cfg, obj) {
    if (!obj.id || !/^cs_[A-Za-z0-9_]+$/.test(obj.id)) return jsonRes(200, { received: true, ignored: 'no_session' });
    /* 届いた中身ではなく、Stripe から Checkout を取り直す（支払いの状態・金額・品目） */
    const s = await stripe(cfg, 'GET', `/checkout/sessions/${encodeURIComponent(obj.id)}`, { expand: ['line_items'] });
    const meta = s.metadata || {};
    if (meta.kind !== 'pdf_credit') return jsonRes(200, { received: true, ignored: 'not_pdf_credit' });
    if (s.payment_status !== 'paid') return jsonRes(200, { received: true, ignored: 'unpaid' });   // 後払い（コンビニ等）は async_payment_succeeded で記録
    const pack = meta.pack;
    if (!Object.prototype.hasOwnProperty.call(PDF_PACKS, pack)) return jsonRes(200, { received: true, ignored: 'unknown_pack' });
    const userId = meta.user_id || s.client_reference_id || null;
    if (!userId) return jsonRes(200, { received: true, ignored: 'unknown_user' });
    if (String(s.currency || '').toLowerCase() !== 'jpy') return jsonRes(200, { received: true, ignored: 'currency' });
    const items = (s.line_items && s.line_items.data) || [];
    const want = cfg.pdfPrices[pack];
    if (want && !items.some((it) => it.price && it.price.id === want)) return jsonRes(200, { received: true, ignored: 'price_mismatch' });
    const pi = typeof s.payment_intent === 'string' ? s.payment_intent : (s.payment_intent && s.payment_intent.id) || null;
    try {
        const inserted = await sbAdmin(cfg, 'POST', 'rpc/pdf_credit_record_purchase', {
            p_user: userId, p_pack: pack, p_yen_paid: Number(s.amount_total) || 0, p_session_id: s.id, p_payment_intent_id: pi && /^pi_[A-Za-z0-9_]+$/.test(pi) ? pi : null,
        });
        return jsonRes(200, { received: true, credited: inserted === true });
    } catch (e) {
        /* 退会済み（auth.users に無い）利用者の通知は、書く先が無いので受け取っただけにする（返金は手作業。docs/development/pdf-credit.md） */
        if (e.status === 409 || e.status === 400) return jsonRes(200, { received: true, ignored: 'no_user_row' });
        throw e;
    }
}

async function billing(request, env, url, ctx) {
    if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } });
    /* 申し込み・管理は同じサイトの画面からだけ（Origin を確かめる）。通知は Stripe から（署名で確かめる） */
    if (url.pathname !== '/api/billing/webhook') {
        const origin = request.headers.get('Origin');
        if (origin && origin !== url.origin) return jsonRes(403, { error: 'bad_origin' });
    }
    try {
        if (url.pathname === '/api/billing/checkout') return await billingCheckout(request, env);
        if (url.pathname === '/api/billing/portal') return await billingPortal(request, env);
        if (url.pathname === '/api/billing/pdf-checkout') return await pdfCheckout(request, env);
        if (url.pathname === '/api/billing/webhook') return await billingWebhook(request, env, (kind, detail) => opsReport(env, ctx, url, kind, detail));
    } catch (e) {
        /* #672：記録（本番では通知）。応答は従来どおり 502 */
        const kind = url.pathname === '/api/billing/webhook' ? 'webhook_processing_error' : 'billing_api_error';
        await opsReport(env, ctx, url, kind, opsErrorDetail(e));
        return jsonRes(502, { error: 'upstream' });
    }
    return jsonRes(404, { error: 'not_found' });
}

/*
 * 異常の記録と通知（キュー #672）
 *
 * 発火点は3つ（どれも課金まわり。認証は Supabase が直接受けるので Worker を通らない）：
 *   webhook_signature_failure  Stripe からの通知の署名を確かめられなかった（応答 400 は従来どおり）
 *   webhook_processing_error   通知の処理中の例外（サブスク・クレジット台帳の更新失敗を含む。応答 502 は従来どおり）
 *   billing_api_error          申し込み・管理・パック購入の API の例外（応答 502 は従来どおり）
 *
 * 1. 記録：Supabase の ops_events（supabase/migrations/20261216000000_ops_events.sql）に1行足す（サービスキー。全件残す）。
 * 2. 通知：本番だけ、Resend で ALERT_EMAIL へ1通。件名「[moreSkosh] <kind>」、本文は時刻・概要・ops_events の行 id だけ。
 *    同じ kind の通知は1時間に1通まで（DB の ops_claim_notification が直近の通知済みの行で判定する）。送れなかったら印を戻す。
 *    本番の判定：BILLING_ALLOW_LIVE=1（本番の課金の合図）か、本番のホスト（moreskosh.com・www.moreskosh.com・moreskosh.pages.dev）。
 *    Preview（<ブランチ>.moreskosh.pages.dev など）では送らない（記録だけ）。RESEND_API_KEY・ALERT_EMAIL が無ければ送らない（記録だけ）。
 * 3. detail・本文に秘密の値・個人情報（メールアドレスを含む）を入れない。例外の文言は伏せ字にして短く切る。
 * 4. 記録・通知の失敗で本処理を落とさない：ctx.waitUntil で応答の後に回し、例外はすべて握る。応答コードは変えない。
 */
const RESEND_API = 'https://api.resend.com/emails';
const ALERT_FROM = 'moreSkosh <noreply@moreskosh.com>';
const OPS_PROD_HOSTS = ['moreskosh.com', 'www.moreskosh.com', 'moreskosh.pages.dev'];
const OPS_SUMMARY = Object.freeze({
    webhook_signature_failure: 'Stripe からの通知（/api/billing/webhook）の署名を確かめられなかった（署名なし・不一致・期限切れ）。応答は 400。',
    webhook_processing_error: 'Stripe からの通知（/api/billing/webhook）の処理中に例外が起きた（サブスク・クレジット台帳の更新失敗を含む）。応答は 502。Stripe が再送する。',
    billing_api_error: '課金・台帳の API（/api/billing/*）で例外が起きた。応答は 502。',
});

/* 例外の文言から秘密の値・個人情報らしいものを伏せ、短く切る */
function opsScrub(s) {
    return String(s == null ? '' : s)
        .replace(/[^\s@'"<>(),;:]+@[^\s@'"<>(),;:]+/g, '[email]')
        .replace(/\b(sk|rk|pk|whsec|sb_secret|sb_publishable)_[A-Za-z0-9_]+/g, '[key]')
        .replace(/Bearer\s+\S+/gi, 'Bearer [token]')
        .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[jwt]')
        .slice(0, 200);
}
function opsErrorDetail(e) {
    const d = {};
    if (e && Number.isInteger(e.status)) d.status = e.status;
    if (e && typeof e.opsEventType === 'string') d.event_type = opsScrub(e.opsEventType).slice(0, 80);
    d.message = opsScrub(e && e.message !== undefined ? e.message : e);
    return d;
}
function opsNotifyEnabled(env, url) {
    if (!env.RESEND_API_KEY || !env.ALERT_EMAIL) return false;
    return env.BILLING_ALLOW_LIVE === '1' || OPS_PROD_HOSTS.includes(url.hostname);
}
function opsJst(iso) {
    const d = new Date(iso || Date.now());
    if (Number.isNaN(d.getTime())) return String(iso);
    const j = new Date(d.getTime() + 9 * 3600 * 1000).toISOString();
    return j.slice(0, 10) + ' ' + j.slice(11, 19) + '（日本時間）';
}
function opsMail(kind, row) {
    return {
        subject: `[moreSkosh] ${kind}`,
        text: `時刻：${opsJst(row.created_at)}\n概要：${OPS_SUMMARY[kind] || kind}\nops_events の行 id：${row.id}\n`,
    };
}
async function opsRecordAndNotify(env, url, kind, detail) {
    const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
    if (!serviceKey) return { recorded: false, notified: false };
    const cfg = { serviceKey, supabaseUrl: env.SUPABASE_URL || SUPABASE_URL };
    const rows = await sbAdmin(cfg, 'POST', 'ops_events?select=id,created_at', { kind, detail: Object.assign({ path: url.pathname }, detail || {}) }, { Prefer: 'return=representation' });
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (!row || row.id == null) return { recorded: false, notified: false };
    if (!opsNotifyEnabled(env, url)) return { recorded: true, notified: false };
    const claimed = await sbAdmin(cfg, 'POST', 'rpc/ops_claim_notification', { p_id: row.id });
    if (claimed !== true) return { recorded: true, notified: false, suppressed: true };
    const mail = opsMail(kind, row);
    let sent = false;
    try {
        const res = await fetch(RESEND_API, {
            method: 'POST',
            headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ from: ALERT_FROM, to: [env.ALERT_EMAIL], subject: mail.subject, text: mail.text }),
        });
        sent = res.ok;
    } catch (_) { sent = false; }
    if (!sent) {
        /* 送れなかった：印を戻し、次の発生で改めて通知できるようにする */
        await sbAdmin(cfg, 'PATCH', `ops_events?id=eq.${encodeURIComponent(row.id)}`, { notified: false }, { Prefer: 'return=minimal' }).catch(() => {});
    }
    return { recorded: true, notified: sent };
}
/* 本処理から呼ぶ入口。例外は握る。ctx があれば応答の後に回し、無いとき（検証）はその場で待てるよう Promise を返す */
function opsReport(env, ctx, url, kind, detail) {
    let p;
    try { p = opsRecordAndNotify(env, url, kind, detail).catch(() => ({ recorded: false, notified: false })); } catch (_) { return undefined; }
    if (ctx && typeof ctx.waitUntil === 'function') {
        try { ctx.waitUntil(p); return undefined; } catch (_) { /* 落とさない */ }
    }
    return p;
}

export const _ops = { opsScrub, opsErrorDetail, opsNotifyEnabled, opsMail, opsJst, opsRecordAndNotify, OPS_SUMMARY };  // 検証用

export const _billing = { verifyStripeSignature, rowFromSubscription, formEncode, PDF_PACKS, pdfReturnPath };  // 検証用

/*
 * 章・節の URL（キュー #905）：リーダーは全 URL が同じ index.html で、JS を実行しないクローラーには題も本文も箇所が分からない。
 * /ja/{書}/{章}[/{節}[/{語の番号}]][/{読み方}] に限り、title・説明・OGP・見出し・本文欄へ箇所名と口語訳の冒頭を入れて返す。
 * 本文欄の中身はリーダーが描画のときに置き換える（画面には出さないクラス app-vh を付ける）。節ごとの静的ファイルは作らない
 * （配信ファイル数の上限 20,000）。訳文は translations/JA1955 をそのまま使う。無い書・章・節や読めないときは従来の応答。
 */
const PASSAGE_PATH = /^\/ja\/([A-Z0-9]{3})\/(\d{1,3})(?:\/(\d{1,3}))?(?:\/\d+)?(?:\/[A-Z0-9+]+)?\/?$/;
const PASSAGE_VERSES = 3; // 章の URL に入れる冒頭の節数
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function passage(request, env, url) {
    const next = () => env.ASSETS.fetch(request);
    const m = PASSAGE_PATH.exec(url.pathname);
    if (!m || (request.method !== 'GET' && request.method !== 'HEAD')) return next();
    const [, key, chapter, verse] = m;
    try {
        const json = async (path) => {
            const res = await env.ASSETS.fetch(new URL(path, url));
            return res.ok ? res.json() : null;
        };
        const books = await json('/books.json');
        const book = books && [...books.NT, ...books.OT].find((b) => b.key === key);
        if (!book || Number(chapter) < 1 || Number(chapter) > book.chapters) return next();
        const [page, data] = await Promise.all([
            env.ASSETS.fetch(new URL('/', url)),
            json(`/translations/JA1955/${key}/${Number(chapter)}.json`),
        ]);
        if (!page.ok || !data || !data.verses) return next();
        const nums = verse
            ? [String(Number(verse))]
            : Object.keys(data.verses).sort((a, b) => Number(a) - Number(b)).slice(0, PASSAGE_VERSES);
        const texts = nums.filter((n) => data.verses[n]).map((n) => [n, data.verses[n]]);
        if (!texts.length) return next();

        const label = verse ? `${book.name} ${Number(chapter)}:${Number(verse)}` : `${book.name} ${Number(chapter)}章`;
        const title = `${label}｜BibleGreen`;
        const desc = `${label}（口語訳）：${texts.map((t) => t[1]).join('')}`.slice(0, 120);
        const body = `<div class="app-vh" id="passage-text"><h2>${escHtml(label)}（口語訳）</h2>`
            + texts.map(([n, t]) => `<p>${n}節 ${escHtml(t)}</p>`).join('') + '</div>';
        const setContent = (value) => ({ element(el) { el.setAttribute('content', value); } });

        const rewritten = new HTMLRewriter()
            .on('title', { element(el) { el.setInnerContent(title); } })
            .on('meta[name="description"]', setContent(desc))
            .on('meta[property="og:title"]', setContent(title))
            .on('meta[property="og:description"]', setContent(desc))
            .on('meta[property="og:url"]', setContent(url.origin + url.pathname))
            .on('meta[name="twitter:title"]', setContent(title))
            .on('meta[name="twitter:description"]', setContent(desc))
            .on('h1#reading-h1', { element(el) { el.setInnerContent(label); } })
            .on('div#bible-text-area', { element(el) { el.append(body, { html: true }); } })
            .transform(page);

        const headers = new Headers(rewritten.headers);
        headers.set('Content-Type', 'text/html; charset=utf-8');
        headers.delete('ETag'); // index.html の版の印は、書き換えた応答には使わない
        return new Response(rewritten.body, { status: 200, headers });
    } catch (_) {
        return next();
    }
}

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        if (url.pathname.startsWith('/api/billing/')) return billing(request, env, url, ctx);
        if (GONE_PATH.test(url.pathname)) return gone();
        if (WORD_PATH.test(url.pathname)) return relayWord(request, env, url);
        if (PASSAGE_PATH.test(url.pathname)) return passage(request, env, url);
        return ogp(request, env);
    },
};
