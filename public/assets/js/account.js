/**
 * account.js — サイト共通のアカウント基盤（キュー #580）。window.Account を公開する。
 *
 * 方式：Supabase（Auth＋Postgres＋Storage）。認証・保存は自前で作らない。ブラウザに置くのは Project URL と
 *   Publishable key（公開キー）だけで、読み書きできる範囲は DB 側の RLS（supabase/migrations/…_account_base.sql）が決める。
 *   Secret key は使わない。
 * 依存：/assets/vendor/supabase/supabase.js（window.supabase）を先に読み込むこと。
 *
 * ログイン方式は2つだけ（パスワード方式は作らない）：
 *   - Google ログイン（主）            signInWithGoogle()
 *   - メールリンク（受け皿・15分・1回限り）signInWithEmail(address)  ※有効期限は Supabase 側の設定（docs/development/account-base.md）
 *   同じ検証済みアドレスなら、どちらで入っても同一アカウント（Supabase の自動リンク）。
 *
 * セッション：無活動30日で切る。Supabase の無活動上限は Pro 機能のため、この端末の最終利用日時（localStorage）で判定し、
 *   30日を超えていたら次回の起動時にこの端末だけログアウトする。使っている限りは切れない。絶対期限は付けない。
 *   最終利用日時はサーバー（profiles.last_active_at）にも1日1回まで記録する（長期未使用の扱いの材料）。
 * ログアウト：signOut('local')＝この端末、signOut('global')＝全端末。
 *
 * 保存先の切り替え（サービスごと。既定は端末内）：getSaveTarget(service) / setSaveTarget(service, 'device'|'account')。
 *   ログインしていなければ実効値は常に 'device'。
 *
 * 失敗の扱い：ネットワーク・未設定などで失敗しても画面を落とさない（各関数は reject するが、呼び出し側は静かに端末内へ落とせる）。
 *
 * /prep を使える条件（#594）：prepAccess() の1か所だけで決める。申し込み・解約は billing（Cloudflare の /api/billing/* 経由で Stripe）。
 *   docs/development/prep-billing.md が正本。
 */
(function () {
  'use strict';

  const CONFIG = {
    url: 'https://qtybsbykpkdkpbfvxnwa.supabase.co',
    publishableKey: 'sb_publishable_EBJgv4wDXdGifZ8JH_o7CA_hxpISl67',
  };
  const IDLE_LIMIT_MS = 30 * 24 * 60 * 60 * 1000;  // 無活動30日
  const TOUCH_INTERVAL_MS = 24 * 60 * 60 * 1000;   // サーバーへの最終利用日時の記録は1日1回まで
  const LAST_USED_KEY = 'acct_last_used_v1';        // この端末の最終利用日時（ms）
  const LAST_TOUCH_KEY = 'acct_last_touch_v1';      // サーバーへ記録した日時（ms）
  const EXPIRED_KEY = 'acct_idle_expired_v1';       // 無活動で切ったことの記録（次の画面で一度だけ知らせる）
  const TARGET_KEY = 'acct_save_target_v1';         // { prep: 'device'|'account', pdf: … }
  const SYNC_KEY = 'acct_settings_sync_v1';         // 設定同期：{ [設定キー]: 端末に反映したサーバー側の updated_at }
  const PDF_BUCKET = 'pdf-exports';
  const BOOKLET_MAX_BYTES = 20 * 1024 * 1024;   /* Storage のバケツの1ファイル上限（DB 側の設定と同じ） */
  const VIEWED_LIMIT = 200;
  const SERVICES = ['prep', 'pdf'];
  const ACCESS_CACHE_KEY = 'acct_prep_access_v1';  // /prep を使えるかの最後の判定（オフライン用）：{ uid, allowed, reason, until }

  /* localStorage が使えない環境（プライベートモード等）でも落とさない */
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (_) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (_) { /* noop */ } },
  };
  const readJson = (k, d) => { try { const v = JSON.parse(ls.get(k) || 'null'); return v && typeof v === 'object' ? v : d; } catch (_) { return d; } };

  let client = null;
  function getClient() {
    if (client) return client;
    if (!window.supabase || typeof window.supabase.createClient !== 'function') throw new Error('account: supabase-js が読み込まれていません');
    client = window.supabase.createClient(CONFIG.url, CONFIG.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
    });
    return client;
  }

  /* ───────── 状態の購読 ───────── */
  const listeners = new Set();
  let current = { ready: false, user: null };
  function emit() { for (const fn of listeners) { try { fn(current); } catch (_) { /* noop */ } } }
  function onChange(fn) { listeners.add(fn); if (current.ready) { try { fn(current); } catch (_) { /* noop */ } } return () => listeners.delete(fn); }
  function setUser(user) {
    const u = user ? { id: user.id, email: user.email || '', providers: (user.app_metadata && user.app_metadata.providers) || [] } : null;
    const changed = !current.ready || (current.user && current.user.id) !== (u && u.id);
    current = { ready: true, user: u };
    if (changed) emit();
  }

  /* ───────── 無活動30日の判定（端末ごと） ───────── */
  function isIdleExpired(now, lastUsed) {
    return Number.isFinite(lastUsed) && lastUsed > 0 && now - lastUsed > IDLE_LIMIT_MS;
  }
  function markUsed(now) { ls.set(LAST_USED_KEY, String(now)); }
  async function touchServer(now) {
    const last = Number(ls.get(LAST_TOUCH_KEY));
    if (Number.isFinite(last) && now - last < TOUCH_INTERVAL_MS) return;
    const { error } = await getClient().rpc('touch_last_active');
    if (!error) ls.set(LAST_TOUCH_KEY, String(now));
  }

  /* URL に残ったログインの情報（#access_token=… や ?error=…）を履歴から取り除く */
  function cleanAuthParams() {
    try {
      const u = new URL(location.href);
      let dirty = false;
      if (/(^|&)(access_token|refresh_token|error|error_code|error_description|type|expires_in|expires_at|token_type|provider_token)=/.test(u.hash.slice(1))) { u.hash = ''; dirty = true; }
      for (const k of ['code', 'error', 'error_code', 'error_description']) if (u.searchParams.has(k)) { u.searchParams.delete(k); dirty = true; }
      if (dirty) history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    } catch (_) { /* noop */ }
  }
  /* ログイン失敗の理由（リンク切れ等）を URL から拾う。cleanAuthParams の前に読む */
  function readAuthError() {
    try {
      const h = new URLSearchParams(location.hash.slice(1));
      const q = new URLSearchParams(location.search);
      const code = h.get('error_code') || q.get('error_code') || h.get('error') || q.get('error');
      const desc = h.get('error_description') || q.get('error_description');
      return code ? { code, description: desc || '' } : null;
    } catch (_) { return null; }
  }

  function storedSession(sb) {
    const s = readJson(sb.auth.storageKey, null);
    return s && s.user && s.user.id && s.refresh_token ? s : null;
  }

  let readyPromise = null;
  let lastAuthError = null;
  /* 起動：セッションの復元・URL からのログイン完了・無活動30日の判定。何度呼んでも1回だけ動く */
  function init() {
    if (readyPromise) return readyPromise;
    readyPromise = (async () => {
      lastAuthError = readAuthError();
      let sb;
      try { sb = getClient(); } catch (e) { setUser(null); return current; }
      let session = null;
      let gsErr = null;
      /* オフライン（#552 の /prep を含む）では、期限切れのトークンを更新できない。supabase-js はセッションを消さずに null を返すが、
         更新を約30秒くり返してから返すので、オフラインと分かっているときは待たずに端末に残っているセッションで続ける。
         オンラインでも更新が通信の失敗で終わったときは同じく続ける。ログアウトではないため（読み書きは通信が戻るまで失敗するだけ。
         見えるデータの範囲はサーバー側の RLS が決めるので、ここでの扱いは画面の出し分けにしか効かない）。#588 */
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (offline) session = storedSession(sb);
      if (!session) {
        try { ({ data: { session }, error: gsErr } = await sb.auth.getSession()); } catch (_) { session = null; }
        if (!session && gsErr && gsErr.name === 'AuthRetryableFetchError') session = storedSession(sb);
      }
      cleanAuthParams();
      const now = Date.now();
      if (session) {
        const lastUsed = Number(ls.get(LAST_USED_KEY));
        if (isIdleExpired(now, lastUsed)) {
          try { await sb.auth.signOut({ scope: 'local' }); } catch (_) { /* noop */ }
          ls.del(LAST_USED_KEY);
          ls.set(EXPIRED_KEY, '1');
          session = null;
        } else {
          markUsed(now);
          touchServer(now).catch(() => { /* 記録できなくても続ける */ });
        }
      }
      setUser(session ? session.user : null);
      sb.auth.onAuthStateChange((event, s) => {
        /* セッションが無いという知らせは、ログアウト（SIGNED_OUT）のときだけ受け取る。オフラインでは最初の知らせ（INITIAL_SESSION）が
           トークンを更新できずに空で届くが、ログアウトではない（#588） */
        if (!s && event !== 'SIGNED_OUT') return;
        if (s && s.user) { markUsed(Date.now()); ls.del(EXPIRED_KEY); }
        setUser(s ? s.user : null);
      });
      /* 使っている間は最終利用日時を進める（画面に戻ったとき） */
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && current.user) markUsed(Date.now()); });
      return current;
    })();
    return readyPromise;
  }

  /* 無活動で切った直後か（一度読むと消える） */
  function takeIdleExpiredNotice() { const v = ls.get(EXPIRED_KEY) === '1'; if (v) ls.del(EXPIRED_KEY); return v; }
  function takeAuthError() { const e = lastAuthError; lastAuthError = null; return e; }

  /* ───────── ログイン／ログアウト ───────── */
  function returnUrl(to) {
    const u = new URL(to || location.href, location.origin);
    if (u.origin !== location.origin) return location.origin + '/account';
    u.hash = '';
    return u.toString();
  }
  async function signInWithGoogle(redirectTo) {
    const { error } = await getClient().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: returnUrl(redirectTo) } });
    if (error) throw error;
  }
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  async function signInWithEmail(address, redirectTo) {
    const email = String(address || '').trim();
    if (!EMAIL_RE.test(email)) throw Object.assign(new Error('メールアドレスの形が正しくありません'), { code: 'invalid_email' });
    const { error } = await getClient().auth.signInWithOtp({ email, options: { emailRedirectTo: returnUrl(redirectTo), shouldCreateUser: true } });
    if (error) throw error;
  }
  /* scope：'local'＝この端末だけ／'global'＝全端末（他の端末のログインもすべて無効にする） */
  async function signOut(scope) {
    const s = scope === 'global' ? 'global' : 'local';
    const { error } = await getClient().auth.signOut({ scope: s });
    ls.del(LAST_USED_KEY);
    ls.del(LAST_TOUCH_KEY);
    ls.del(SYNC_KEY);
    ls.del(ACCESS_CACHE_KEY);
    if (error && s === 'global') throw error;
    setUser(null);
  }
  function user() { return current.user; }
  function requireUser() { if (!current.user) throw Object.assign(new Error('ログインしていません'), { code: 'not_signed_in' }); return current.user; }

  /* ───────── 保存先の切り替え（端末内／アカウント） ───────── */
  function getSaveTargetSetting(service) {
    const t = readJson(TARGET_KEY, {});
    /* /pdf（キュー #591）は、ログイン中は生成した冊子を保存するのが既定（仕様：ログイン中は再ダウンロードできる）。「この端末」を選んだときだけ保存しない。
       /prep は従来どおり既定が端末内（設定同期のため） */
    if (service === 'pdf') return t[service] === 'device' ? 'device' : 'account';
    return t[service] === 'account' ? 'account' : 'device';
  }
  function getSaveTarget(service) { return current.user ? getSaveTargetSetting(service) : 'device'; }
  function setSaveTarget(service, target) {
    if (!SERVICES.includes(service)) throw new Error('account: 未知のサービス ' + service);
    const t = readJson(TARGET_KEY, {});
    t[service] = target === 'account' ? 'account' : 'device';
    ls.set(TARGET_KEY, JSON.stringify(t));
    emit();
  }

  /* ───────── 枠1「集めたもの」 ───────── */
  const COLLECTED_COLS = 'id,kind,book,chapter,verse,verse_end,lemma,strong,sense_no,citation,body,created_at,updated_at';
  const collected = {
    async listByPlace(book, chapter, verse) {
      requireUser();
      let q = getClient().from('collected_items').select(COLLECTED_COLS).eq('book', book).eq('chapter', chapter);
      if (verse != null) q = q.eq('verse', verse);
      const { data, error } = await q.order('verse').order('created_at');
      if (error) throw error;
      return data;
    },
    async listAll() {
      requireUser();
      const { data, error } = await getClient().from('collected_items').select(COLLECTED_COLS).order('book').order('chapter').order('verse').order('created_at');
      if (error) throw error;
      return data;
    },
    /* item：{ kind:'word_card', book, chapter, verse, lemma, strong, sense_no, citation } ／ { kind:'memo'|'translation', book, chapter, verse, body } */
    async add(item) {
      requireUser();
      const row = pick(item, ['kind', 'book', 'chapter', 'verse', 'verse_end', 'lemma', 'strong', 'sense_no', 'citation', 'body']);
      const { data, error } = await getClient().from('collected_items').insert(row).select(COLLECTED_COLS).single();
      if (error) throw error;
      return data;
    },
    async update(id, patch) {
      requireUser();
      const { data, error } = await getClient().from('collected_items').update(pick(patch, ['body', 'sense_no', 'citation', 'verse_end'])).eq('id', id).select(COLLECTED_COLS).single();
      if (error) throw error;
      return data;
    },
    async remove(id) {
      requireUser();
      const { error } = await getClient().from('collected_items').delete().eq('id', id);
      if (error) throw error;
    },
  };

  /* ───────── 枠2「見たもの」（書き込み＝編集はさせない。記録・一覧・枠1へ上げる・削除だけ） ───────── */
  const VIEWED_COLS = 'id,viewed_at,book,chapter,verse,lemma,strong,lane';
  const viewed = {
    LIMIT: VIEWED_LIMIT,
    async record(v) {
      requireUser();
      const { error } = await getClient().from('viewed_items').insert(pick(v, ['book', 'chapter', 'verse', 'lemma', 'strong', 'lane']));
      if (error) throw error;
    },
    async list() {
      requireUser();
      const { data, error } = await getClient().from('viewed_items').select(VIEWED_COLS).order('viewed_at', { ascending: false }).order('id', { ascending: false }).limit(VIEWED_LIMIT);
      if (error) throw error;
      return data;
    },
    /* ワンタップで枠1へ上げる：語があれば語カード（語義番号・引用は後から枠1側で足す） */
    async promote(v) {
      if (!v || !v.lemma) throw Object.assign(new Error('語のない記録は語カードにできません'), { code: 'no_lemma' });
      return collected.add({ kind: 'word_card', book: v.book, chapter: v.chapter, verse: v.verse, lemma: v.lemma, strong: v.strong || null });
    },
    async remove(id) {
      requireUser();
      const { error } = await getClient().from('viewed_items').delete().eq('id', id);
      if (error) throw error;
    },
  };

  /* ───────── 設定同期（資産とは別枠） ───────── */
  const SETTING_KEY_RE = /^[a-z0-9_.-]{1,64}$/;
  const settings = {
    async get(key) {
      requireUser();
      const { data, error } = await getClient().from('user_settings').select('key,value,updated_at').eq('key', key).maybeSingle();
      if (error) throw error;
      return data; // { key, value, updated_at } | null
    },
    async put(key, value) {
      requireUser();
      if (!SETTING_KEY_RE.test(key)) throw new Error('account: 設定キーの形が正しくありません');
      const { data, error } = await getClient().from('user_settings').upsert({ key, value }, { onConflict: 'user_id,key' }).select('key,updated_at').single();
      if (error) throw error;
      const s = readJson(SYNC_KEY, {}); s[key] = data.updated_at; ls.set(SYNC_KEY, JSON.stringify(s));
      return data;
    },
    async listAll() {
      requireUser();
      const { data, error } = await getClient().from('user_settings').select('key,value,updated_at').order('key');
      if (error) throw error;
      return data;
    },
  };

  /*
   * 端末内の設定（localStorage の1キー）をアカウントの設定と結ぶ。保存先が 'account' のときだけ動く。
   *   - 起動時：サーバー側が、この端末で最後に反映した版より新しく、内容が違えば、端末内へ書き込んで onRemoteApplied() を呼ぶ
   *     （画面は起動時に端末内の設定を読む作りなので、呼び出し側は再読み込みなどで反映する）。
   *     サーバーに無ければ端末内の設定を上げる。
   *   - 変更時：push(storageKey) を呼ぶと、少し待ってからサーバーへ上げる（連続した変更はまとめる）。
   */
  const linked = new Map();
  function linkLocalSetting(opt) {
    const o = Object.assign({ delayMs: 1500 }, opt);
    linked.set(o.storageKey, o);
    onChange(async (st) => {
      if (!st.user || getSaveTarget(o.service) !== 'account') return;
      try {
        const remote = await settings.get(o.settingKey);
        const localRaw = ls.get(o.storageKey);
        if (!remote) { if (localRaw) await settings.put(o.settingKey, JSON.parse(localRaw)); return; }
        const seen = readJson(SYNC_KEY, {})[o.settingKey];
        const remoteRaw = JSON.stringify(remote.value);
        if (remote.updated_at !== seen) {
          const s = readJson(SYNC_KEY, {}); s[o.settingKey] = remote.updated_at; ls.set(SYNC_KEY, JSON.stringify(s));
          if (remoteRaw !== localRaw) { ls.set(o.storageKey, remoteRaw); if (typeof o.onRemoteApplied === 'function') o.onRemoteApplied(remote.value); }
        }
      } catch (_) { /* 同期できなくても端末内の設定で続ける（静寂） */ }
    });
  }
  const pushTimers = new Map();
  function notifyLocalChange(storageKey) {
    const o = linked.get(storageKey);
    if (!o || !current.user || getSaveTarget(o.service) !== 'account') return;
    clearTimeout(pushTimers.get(storageKey));
    pushTimers.set(storageKey, setTimeout(() => {
      const raw = ls.get(storageKey);
      if (!raw) return;
      let v; try { v = JSON.parse(raw); } catch (_) { return; }
      settings.put(o.settingKey, v).catch(() => { /* 次の変更で再送 */ });
    }, o.delayMs));
  }

  /* ───────── /pdf 生成履歴＋PDF 実体（Storage） ───────── */
  const PDF_COLS = 'id,created_at,target_label,target_url,pages,pdf_path';
  const pdfHistory = {
    /* entry：{ target_label, target_url, pages }、file：PDF の Blob（任意。あれば Storage の {user_id}/{id}.pdf に置く） */
    async add(entry, file) {
      const u = requireUser();
      const row = pick(entry, ['target_label', 'target_url', 'pages']);
      if (file) {
        const name = `${u.id}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.pdf`;
        const { error: upErr } = await getClient().storage.from(PDF_BUCKET).upload(name, file, { contentType: 'application/pdf', upsert: false });
        if (upErr) throw upErr;
        row.pdf_path = name;
      }
      const { data, error } = await getClient().from('pdf_history').insert(row).select(PDF_COLS).single();
      if (error) throw error;
      return data;
    },
    /* 生成した冊子の印刷用 HTML を保存する（キュー #591。/pdf は PDF ファイルを作らず、ブラウザの印刷で PDF にするため、保存するのは HTML）。
       Storage の {user_id}/{時刻}-{乱数}.html（text/html）＋生成履歴の1行。保存に失敗しても履歴の行は残す（pdf_path なし＝再ダウンロードは出ない）。
       1ファイルの上限（20MB）を超えるときは保存せず履歴だけ。再ダウンロード（openBooklet）では呼ばない（履歴も保存も増やさない） */
    async addBooklet(entry, html) {
      const u = requireUser();
      const row = pick(entry, ['target_label', 'target_url', 'pages']);
      if (typeof html === 'string' && html) {
        const blob = new Blob([html], { type: 'text/html' });
        if (blob.size <= BOOKLET_MAX_BYTES) {
          const name = `${u.id}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.html`;
          const { error: upErr } = await getClient().storage.from(PDF_BUCKET).upload(name, blob, { contentType: 'text/html', upsert: false });
          if (!upErr) row.pdf_path = name;
        }
      }
      const { data, error } = await getClient().from('pdf_history').insert(row).select(PDF_COLS).single();
      if (error) {
        if (row.pdf_path) { try { await getClient().storage.from(PDF_BUCKET).remove([row.pdf_path]); } catch (_) { /* 孤児は退会時にまとめて消える */ } }
        throw error;
      }
      return data;
    },
    /* 保存先が 'account' でログイン中のときだけ記録する。それ以外は何もしない（null）。html があれば冊子の HTML も保存する */
    async recordIfEnabled(entry, html) {
      if (!current.user || getSaveTarget('pdf') !== 'account') return null;
      return typeof html === 'string' ? pdfHistory.addBooklet(entry, html) : pdfHistory.add(entry);
    },
    /* 保存した冊子の印刷用 HTML を取り出す（再ダウンロード。印刷はページ側）。生成ではないので、履歴も無料枠も触らない */
    async openBooklet(row) {
      requireUser();
      if (!row || !row.pdf_path || !/\.html$/.test(row.pdf_path)) throw Object.assign(new Error('保存した冊子がありません'), { code: 'no_booklet' });
      const { data, error } = await getClient().storage.from(PDF_BUCKET).download(row.pdf_path);
      if (error) throw error;
      return data.text();
    },
    isBooklet(row) { return !!(row && row.pdf_path && /\.html$/.test(row.pdf_path)); },
    async list() {
      requireUser();
      const { data, error } = await getClient().from('pdf_history').select(PDF_COLS).order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
    /* 生成済み PDF の再ダウンロード用の一時 URL（既定10分） */
    async downloadUrl(pdfPath, seconds) {
      requireUser();
      const { data, error } = await getClient().storage.from(PDF_BUCKET).createSignedUrl(pdfPath, seconds || 600, { download: true });
      if (error) throw error;
      return data.signedUrl;
    },
    async remove(row) {
      requireUser();
      if (row.pdf_path) {
        const { error: rmErr } = await getClient().storage.from(PDF_BUCKET).remove([row.pdf_path]);
        if (rmErr) throw rmErr;
      }
      const { error } = await getClient().from('pdf_history').delete().eq('id', row.id);
      if (error) throw error;
    },
  };

  /* ───────── 学生の申告（#599）：学校名・学年・卒業年月の3項目だけ。自己申告のみ・証明書類は求めない。
     学生の扱いは卒業月の末日まで（判定は DB の is_student()。期限が過ぎても記録は残す）。取り消しは行を消す ───────── */
  const STUDENT_COLS = 'school,grade,graduation_ym,student_until,declared_at,updated_at';
  const student = {
    /* 自分の申告（無ければ null） */
    async get() {
      requireUser();
      const { data, error } = await getClient().from('student_declarations').select(STUDENT_COLS).maybeSingle();
      if (error) throw error;
      return data;
    },
    /* ym：'YYYY-MM'。申告も変更も同じ（行は1アカウント1行） */
    async save({ school, grade, ym }) {
      const u = requireUser();
      const row = { school: String(school || '').trim(), grade: String(grade || '').trim(), graduation_ym: ymToDate(ym) };
      const { data: cur, error: e1 } = await getClient().from('student_declarations').select('user_id').maybeSingle();
      if (e1) throw e1;
      const q = cur
        ? getClient().from('student_declarations').update(row).eq('user_id', u.id)
        : getClient().from('student_declarations').insert(row);
      const { data, error } = await q.select(STUDENT_COLS).single();
      if (error) throw error;
      return data;
    },
    /* 学生でなくなった場合：申告を取り消す（記録も消える） */
    async cancel() {
      const u = requireUser();
      const { error } = await getClient().from('student_declarations').delete().eq('user_id', u.id);
      if (error) throw error;
    },
    /* 今、学生の扱いか（/prep を使える条件 prepAccess() が読む。#594） */
    async isStudent() {
      requireUser();
      const { data, error } = await getClient().rpc('is_student');
      if (error) throw error;
      return data === true;
    },
  };
  function ymToDate(ym) {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(ym || '').trim());
    if (!m) { const e = new Error('invalid_ym'); e.code = 'invalid_ym'; throw e; }
    return `${m[1]}-${m[2]}-01`;
  }

  /* ───────── /prep のサブスクリプション（#594）。申し込み・お支払いの管理・退会前の解約は Cloudflare の /api/billing/*（_worker.js）が
     Stripe と話す。状態の行（prep_subscriptions）はサーバーだけが書き、ここは自分の行を読むだけ ───────── */
  const PLANS = Object.freeze({
    monthly: Object.freeze({ label: '月額', price: '月 ¥1,000' }),
    yearly: Object.freeze({ label: '年額', price: '年 ¥9,800' }),
  });
  const SUB_COLS = 'status,plan,current_period_end,cancel_at_period_end,updated_at';
  let configPromise = null;
  /* 壁の有無（paywall）と、申し込みを受け付けられるか（billing：off／test／live）。取れなければ壁なしとして扱う（静寂。
     払っている人を締め出すより、壁が一時的に開く方を選ぶ。ローカルの静的配信でも /prep は従来どおり開く） */
  function billingConfig() {
    if (configPromise) return configPromise;
    configPromise = (async () => {
      try {
        const res = await fetch('/api/billing/config', { cache: 'no-store', headers: { Accept: 'application/json' } });
        const d = res.ok ? await res.json() : null;
        if (d && typeof d.paywall === 'boolean' && typeof d.billing === 'string') return { paywall: d.paywall, billing: d.billing };
      } catch (_) { /* 下へ */ }
      return { paywall: false, billing: 'off', unknown: true };
    })();
    return configPromise;
  }
  async function apiPost(path, body) {
    requireUser();
    const { data } = await getClient().auth.getSession();
    const token = data && data.session && data.session.access_token;
    if (!token) throw Object.assign(new Error('ログインしていません'), { code: 'not_signed_in' });
    let res;
    try {
      res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body || {}) });
    } catch (e) { throw Object.assign(new Error('通信できませんでした'), { code: 'network' }); }
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(d.error || ('HTTP ' + res.status)), { code: d.error || 'billing_failed', status: res.status });
    return d;
  }
  const billing = {
    PLANS,
    config: billingConfig,
    /* 自分の申し込みの行（無ければ null）：{ status, plan, current_period_end, cancel_at_period_end } */
    async get() {
      requireUser();
      const { data, error } = await getClient().from('prep_subscriptions').select(SUB_COLS).maybeSingle();
      if (error) throw error;
      return data;
    },
    async isActive() {
      requireUser();
      const { data, error } = await getClient().rpc('has_active_subscription');
      if (error) throw error;
      return data === true;
    },
    /* 申し込み：Stripe の決済画面の URL を返す（移動は呼び出し側）。returnPath は決済の後に戻る同じサイトのパス */
    async checkout(plan, returnPath) {
      if (!PLANS[plan]) throw Object.assign(new Error('未知のプラン'), { code: 'invalid_plan' });
      const d = await apiPost('/api/billing/checkout', { plan, return: returnPath || location.pathname + location.search });
      return d.url;
    },
    /* お支払いの管理（解約・カードの変更・領収書）：Stripe のポータルの URL を返す */
    async portal(returnPath) {
      const d = await apiPost('/api/billing/portal', { return: returnPath || '/account' });
      return d.url;
    },
    /* 退会の前に、有効な申し込みをその場で解約する */
    async cancelNow() { return apiPost('/api/billing/cancel-now', {}); },
  };

  /* ───────── /prep を使える条件（#594。この1か所だけで決める） ─────────
     ログイン済み かつ（学生の申告が有効な間：student.isStudent() または サブスクが有効な間：billing.isActive()）。
     壁を置くかは /api/billing/config の paywall（Cloudflare の環境変数 PREP_PAYWALL）。壁が無ければログインだけで使える（#588 のまま）。
     オフラインでは確かめられないので、この端末で最後に確かめた結果を、その有効期限まで使う（無ければ通す。/prep のオフライン化 #552）。
     返す値：{ allowed, reason, billing, subscription }
       reason：'signed_out' | 'open'（壁なし）| 'student' | 'subscription' | 'none'（未申し込み）| 'ended'（解約・期限切れ＝書き出し専用）| 'error' | 'offline' */
  function readAccessCache(uid) {
    const c = readJson(ACCESS_CACHE_KEY, null);
    return c && c.uid === uid && Number(c.until) > Date.now() ? c : null;
  }
  function writeAccessCache(uid, r, untilMs) {
    ls.set(ACCESS_CACHE_KEY, JSON.stringify({ uid, allowed: r.allowed, reason: r.reason, until: untilMs }));
  }
  async function prepAccess() {
    const u = current.user;
    if (!u) return { allowed: false, reason: 'signed_out', billing: 'off', subscription: null };
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (offline) {
      const c = readAccessCache(u.id);
      if (c) return { allowed: !!c.allowed, reason: c.reason, billing: 'off', subscription: null, cached: true };
      return { allowed: true, reason: 'offline', billing: 'off', subscription: null };
    }
    const cfg = await billingConfig();
    const DAY = 24 * 60 * 60 * 1000;
    if (!cfg.paywall) {
      const r = { allowed: true, reason: 'open', billing: cfg.billing, subscription: null };
      writeAccessCache(u.id, r, Date.now() + 7 * DAY);
      return r;
    }
    try {
      const [isStu, active, sub] = await Promise.all([student.isStudent(), billing.isActive(), billing.get()]);
      let r;
      if (active) r = { allowed: true, reason: 'subscription' };
      else if (isStu) r = { allowed: true, reason: 'student' };
      else r = { allowed: false, reason: sub && sub.status && sub.status !== 'none' ? 'ended' : 'none' };
      r.billing = cfg.billing;
      r.subscription = sub;
      const end = sub && sub.current_period_end ? Date.parse(sub.current_period_end) : 0;
      writeAccessCache(u.id, r, r.reason === 'subscription' && end > Date.now() ? end : Date.now() + (r.allowed ? 3 * DAY : DAY));
      return r;
    } catch (_) {
      const c = readAccessCache(u.id);
      if (c) return { allowed: !!c.allowed, reason: c.reason, billing: cfg.billing, subscription: null, cached: true };
      return { allowed: false, reason: 'error', billing: cfg.billing, subscription: null };
    }
  }

  async function listOwnPdfFiles() {
    const u = requireUser();
    const out = [];
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await getClient().storage.from(PDF_BUCKET).list(u.id, { limit: 100, offset });
      if (error) throw error;
      for (const f of data || []) if (f && f.name && f.id) out.push(`${u.id}/${f.name}`);
      if (!data || data.length < 100) break;
    }
    return out;
  }

  /* ───────── 書き出し（#592：自分の持ち物＝枠1・枠2・設定・/pdf の生成履歴のすべて。機械用の控え（JSON）の中身）
     読み返せる形（.txt・Word）は画面側（app/account/account-export.js）がこの結果から作る。保存した冊子の HTML 自体は /pdf から開く ───────── */
  async function exportData() {
    const u = requireUser();
    const [items, seen, sets, pdfs, stu] = await Promise.all([collected.listAll(), viewed.list(), settings.listAll(), pdfHistory.list(), student.get()]);
    return {
      format: 'moreskosh-account-export',
      version: 2,
      exported_at: new Date().toISOString(),
      account: { email: u.email },
      collected: items,
      viewed: seen,
      settings: sets,
      pdf_history: pdfs,
      student_declaration: stu,  // #599：申告していなければ null
    };
  }

  /* ───────── 退会（その場で全削除・復旧期間なし） ───────── */
  async function deleteAccount() {
    requireUser();
    /* #594：有効な申し込みが残っていれば、先に Stripe 側で解約する（解約できなければ退会を止める：請求だけが続く事態を防ぐ）。
       行を読めない（表がまだ無い等）なら申し込みも無いので、そのまま続ける */
    let sub = null;
    try { sub = await billing.get(); } catch (_) { sub = null; }
    if (sub && !['none', 'canceled', 'incomplete_expired'].includes(sub.status)) await billing.cancelNow();
    const files = await listOwnPdfFiles();
    for (let i = 0; i < files.length; i += 100) {
      const { error } = await getClient().storage.from(PDF_BUCKET).remove(files.slice(i, i + 100));
      if (error) throw error;
    }
    const { error } = await getClient().rpc('delete_my_account');
    if (error) throw error;
    try { await getClient().auth.signOut({ scope: 'local' }); } catch (_) { /* 利用者は既に無い */ }
    for (const k of [LAST_USED_KEY, LAST_TOUCH_KEY, SYNC_KEY, TARGET_KEY, EXPIRED_KEY, ACCESS_CACHE_KEY]) ls.del(k);
    setUser(null);
  }

  function pick(o, keys) { const r = {}; for (const k of keys) if (o && o[k] !== undefined) r[k] = o[k]; return r; }

  window.Account = {
    CONFIG: Object.freeze({ url: CONFIG.url }),
    IDLE_LIMIT_MS,
    init, onChange, user,
    signInWithGoogle, signInWithEmail, signOut,
    takeIdleExpiredNotice, takeAuthError,
    getSaveTarget, getSaveTargetSetting, setSaveTarget,
    collected, viewed, settings, pdfHistory, student, billing, prepAccess,
    linkLocalSetting, notifyLocalChange,
    exportData, deleteAccount,
    _isIdleExpired: isIdleExpired,  // 検証用
  };
})();
