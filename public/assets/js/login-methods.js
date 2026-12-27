/**
 * login-methods.js — ログイン方法の共通部品（キュー #878）。window.LoginMethods を公開する。
 *
 * 使う画面：ワークスペースとホームの案内（ログインが必要です）・/account・/prep/start（Google のボタンだけ）。
 * 認証そのものは account.js（window.Account）が持つ。ここは「どの方法を、どう見せるか」だけを持つ。
 * 依存：/assets/js/account.js を先に読み込むこと。見た目は css/components.css の .login-*。
 *
 * Google のボタンは2通り：
 *   popup    moreskosh.com の上で Google の既製ボタン（Google Identity Services）を出し、受け取った ID トークンを Supabase に渡す。
 *            Google の画面に出る行き先は、supabase.co ではなくこのサイトになる。
 *   redirect 従来の方式（Supabase 経由で Google へ移動する）。
 * どちらにするかは googleMode() の1か所で決める：
 *   - 既定は popup（iPhone・iPad も。2026-12-27 に iPhone 実機で動くことを確認し、GIS_ON_IOS を true にした）。
 *   - Google に登録した生成元（GIS_ORIGINS）以外（プレビュー・手元）は redirect。
 *   - URL に ?google=popup ／ ?google=redirect を付けると、その画面だけ方式を指定できる（実機での確認用）。
 *   - Google の部品を読み込めないとき（通信の遮断など）は redirect のボタンに替える。
 * 戻し方：GIS_ENABLED を false にする（全端末が従来の方式に戻る）。
 *
 * ID トークンは変数で受けて Supabase に渡すだけ（中身を読んで判定に使わない。URL・ログ・localStorage に残さない）。
 */
(function () {
  'use strict';

  const GIS_ENABLED = true;
  const GIS_ON_IOS = true;   /* 2026-12-27：iPhone 実機で ?google=popup が動くことを本人が確認 */
  const GIS_ORIGINS = ['https://moreskosh.com'];   /* Google Cloud の「承認済みの JavaScript 生成元」と同じ */
  /* OAuth クライアント ID（公開の値。Supabase の Google プロバイダに登録したものと同じ）。Client Secret はここに置かない */
  const GOOGLE_CLIENT_ID = '675683977846-626jueiv8qj4dutc5g4ckjk66sov2trb.apps.googleusercontent.com';
  const GIS_SRC = 'https://accounts.google.com/gsi/client';
  const GIS_TIMEOUT_MS = 8000;

  const A = () => window.Account;

  /* iPad の Safari は Mac を名乗るので、指で触れる Mac を iPad とみなす */
  function isIOS() {
    const n = navigator;
    return /iPhone|iPad|iPod/.test(n.userAgent) || (/Macintosh/.test(n.userAgent) && n.maxTouchPoints > 1);
  }
  function googleMode() {
    if (!GIS_ENABLED) return 'redirect';
    const q = new URLSearchParams(location.search).get('google');
    if (q === 'popup' || q === 'redirect') return q;
    if (!GIS_ORIGINS.includes(location.origin)) return 'redirect';
    return isIOS() && !GIS_ON_IOS ? 'redirect' : 'popup';
  }

  /* ───────── 文言 ───────── */
  function errText(e) {
    const code = (e && (e.code || e.error_code)) || '';
    if (code === 'invalid_email') return 'メールアドレスの形が正しくありません。';
    if (code === 'over_email_send_rate_limit' || (e && e.status === 429)) return '送信が続いたため、しばらく時間をおいてからお試しください。';
    return 'うまくいきませんでした。時間をおいてもう一度お試しください。';
  }
  /* 案内に出す知らせ：リンクの期限切れ・ログインの失敗で戻ってきたとき、無活動30日でログアウトした直後（どちらも一度だけ） */
  function notice() {
    const err = A().takeAuthError();
    if (err) {
      return { err: true, text: err.code === 'otp_expired' ? 'ログイン用のリンクの期限が切れているか、すでに使われています。もう一度ログインしてください。' : 'ログインできませんでした。もう一度お試しください。' };
    }
    if (A().takeIdleExpiredNotice()) return { text: '30日間お使いがなかったため、ログアウトしました。もう一度ログインしてください。' };
    return null;
  }

  /* ───────── Google Identity Services ───────── */
  let gisPromise = null;
  function loadGis() {
    if (gisPromise) return gisPromise;
    gisPromise = new Promise((resolve, reject) => {
      const ready = () => !!(window.google && window.google.accounts && window.google.accounts.id);
      if (ready()) { resolve(window.google.accounts.id); return; }
      const s = document.createElement('script');
      const t = setTimeout(() => reject(new Error('gis: timeout')), GIS_TIMEOUT_MS);
      s.src = GIS_SRC; s.async = true;
      s.onload = () => { clearTimeout(t); if (ready()) resolve(window.google.accounts.id); else reject(new Error('gis: not ready')); };
      s.onerror = () => { clearTimeout(t); reject(new Error('gis: load failed')); };
      document.head.appendChild(s);
    });
    return gisPromise;
  }
  const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  /* 毎回つくり直す。Google にはハッシュ（SHA-256・16進）、Supabase には元の値を渡し、Supabase が突き合わせる */
  async function newNonce() {
    const raw = hex(crypto.getRandomValues(new Uint8Array(32)));
    return { raw, hashed: hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))) };
  }

  /* ログインできたら、従来の方式で戻ってきたときと同じく、戻り先を開き直す */
  function goBack(returnTo) {
    const to = A().returnUrl(returnTo);
    if (to === location.href.split('#')[0]) location.reload(); else location.assign(to);
  }

  /* Google のボタンを host の中に置く。
     o：{ returnTo, id（従来ボタンの id）, signup（「登録」の文言にする）, onStart（押したとき）, onMsg(text, isErr) } */
  function google(host, o) {
    const say = o.onMsg || (() => {});
    const start = () => { if (o.onStart) o.onStart(); };
    host.classList.add('login-google');

    function redirectButton() {
      host.dataset.google = 'redirect';
      host.innerHTML = '';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'login-btn app-btn app-btn--primary app-btn--lg';
      if (o.id) b.id = o.id;
      b.textContent = o.signup ? 'Google で登録' : 'Google でログイン';
      b.addEventListener('click', async () => {
        b.disabled = true;
        start();
        try { await A().signInWithGoogle(o.returnTo); } catch (e) { say(errText(e), true); b.disabled = false; }
      });
      host.appendChild(b);
    }
    if (googleMode() === 'redirect') { redirectButton(); return; }

    host.dataset.google = 'loading';
    let gis = null;
    let busy = false;
    let width = 0;
    /* 幅は px でしか指定できない（200〜400）。host の幅に合わせる */
    const fit = () => Math.min(400, Math.max(200, Math.floor(host.clientWidth)));
    function draw() {
      width = fit();
      host.innerHTML = '';
      const slot = document.createElement('div');
      slot.className = 'login-google-slot';
      host.appendChild(slot);
      gis.renderButton(slot, {
        type: 'standard', theme: 'outline', size: 'large', shape: 'pill', logo_alignment: 'center',
        text: o.signup ? 'signup_with' : 'signin_with', locale: 'ja', width, click_listener: start,
      });
      host.dataset.google = 'popup';
    }
    async function setup() {
      const nonce = await newNonce();
      gis.initialize({
        client_id: GOOGLE_CLIENT_ID, ux_mode: 'popup', auto_select: false, nonce: nonce.hashed,
        callback: async (res) => {
          if (busy) return;
          busy = true;
          say('ログインしています…', false);
          try {
            await A().signInWithGoogleToken(res && res.credential, nonce.raw);
            goBack(o.returnTo);
          } catch (e) {
            say(errText(e), true);
            try { await setup(); } catch (_) { redirectButton(); }   /* 次の試みは新しい nonce で */
            busy = false;
          }
        },
      });
      draw();
    }
    /* 見えるようになってから読み込む（ログイン済みの人や、登録の欄を開いていない人の画面では Google に通信しない） */
    let started = false;
    const ro = new ResizeObserver(() => {
      if (!host.clientWidth) return;
      if (!started) {
        started = true;
        loadGis().then((g) => { gis = g; return setup(); }).catch(() => { ro.disconnect(); redirectButton(); });
      } else if (gis && host.dataset.google === 'popup' && fit() !== width) draw();
    });
    ro.observe(host);
  }

  /* 方法選びの一式（Google のボタン・「メールでログイン」とその場で開く入力欄）を host の中に置く。
     o：{ returnTo, prefix（id の頭）, onMsg（省くと、この中に知らせの行を置く） } */
  function mount(host, o) {
    const p = o.prefix;
    host.classList.add('login-methods');
    host.dataset.return = o.returnTo;
    host.innerHTML = `<div data-login-google></div>
      <button class="login-btn login-email-open app-btn app-btn--lg" id="${p}-email-open" type="button" aria-expanded="false" aria-controls="${p}-email-form">メールでログイン</button>
      <form class="login-email" id="${p}-email-form" autocomplete="on" hidden>
        <input class="app-input app-input--lg" id="${p}-email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" aria-label="メールアドレス" required>
        <button class="login-btn app-btn app-btn--primary app-btn--lg" id="${p}-email-go" type="submit">リンクを送る</button>
      </form>
      ${o.onMsg ? '' : `<p class="login-msg" id="${p}-login-msg" role="status" aria-live="polite" hidden></p>`}`;
    const el = (id) => host.querySelector(`#${p}-${id}`);
    const say = o.onMsg || ((text, isErr) => { const m = el('login-msg'); m.textContent = text || ''; m.classList.toggle('err', !!isErr); m.hidden = !text; });
    google(host.querySelector('[data-login-google]'), { returnTo: o.returnTo, id: `${p}-google`, onMsg: say });
    /* メール欄は「メールでログイン」を押したときだけ、同じ画面の中に出す */
    el('email-open').addEventListener('click', () => {
      el('email-form').hidden = false;
      el('email-open').hidden = true;
      el('email-open').setAttribute('aria-expanded', 'true');
      el('email').focus();
    });
    el('email-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = el('email-go');
      btn.disabled = true;
      try {
        await A().signInWithEmail(el('email').value, o.returnTo);
        say('ログイン用のリンクを送りました。メールを開いてリンクを押してください（15分間・1回だけ有効）。', false);
      } catch (e) { say(errText(e), true); }
      btn.disabled = false;
    });
  }

  window.LoginMethods = { mount, google, notice, errText, googleMode };
})();
