/**
 * account.js — サイト共通のアカウント基盤（キュー #580）。window.Account を公開する。
 *
 * 方式：Supabase（Auth＋Postgres＋Storage）。認証・保存は自前で作らない。ブラウザに置くのは Project URL と
 *   Publishable key（公開キー）だけで、読み書きできる範囲は DB 側の RLS（supabase/migrations/…_account_base.sql）が決める。
 *   Secret key は使わない。
 * 依存：/assets/vendor/supabase/supabase.js（window.supabase）を先に読み込むこと。
 *
 * ログイン方式は2つだけ（パスワード方式は作らない）：
 *   - Google ログイン（主）            signInWithGoogleToken(token, nonce)＝このサイトで受けた ID トークンを渡す（#878）／
 *                                     signInWithGoogle()＝Supabase 経由で Google へ移動する従来の方式。使い分けは login-methods.js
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
  const HL_CACHE_KEY = 'hl_account_cache_v1';       // #692：読書モードが写しておくアカウントのハイライト（highlight-sync.js）。ログアウト・退会で消す
  const PDF_BUCKET = 'pdf-exports';
  const BOOKLET_MAX_COUNT = 50;                  /* 保存できる冊子の数（#606）。超えたら作成日時の古い順に自動で削除 */
  const BOOKLET_MAX_BYTES = 20 * 1024 * 1024;   /* Storage のバケツの1ファイル上限（DB 側の設定と同じ） */
  const SERVICES = ['prep', 'pdf'];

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
    /* #719：表示名とプロフィール画像（Google ログインの user_metadata。無いときは空）。FishGate のスマホの右上の円形アバター（app/prep/prep-icons.js の avatar()）に使う。
       画像は https の URL だけを受ける（それ以外は空にして、頭文字のアバターにする） */
    const md = (user && user.user_metadata) || {};
    const pic = String(md.avatar_url || md.picture || '');
    const u = user ? {
      id: user.id, email: user.email || '', providers: (user.app_metadata && user.app_metadata.providers) || [],
      name: String(md.full_name || md.name || ''), avatar: /^https:\/\//.test(pic) ? pic : '',
    } : null;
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
  /* #878：このサイトの上で Google から受け取った ID トークンでログインする。署名・宛先・期限・nonce の検証は Supabase のサーバーが行う
     （ここで中身を読んで判定に使わない）。同じ Google アカウントなら、従来の方式で作ったのと同じ利用者になる */
  async function signInWithGoogleToken(token, nonce) {
    if (!token || !nonce) throw new Error('account: ID トークンまたは nonce がありません');
    const { error } = await getClient().auth.signInWithIdToken({ provider: 'google', token, nonce });
    if (error) throw error;
    markUsed(Date.now());
    ls.del(EXPIRED_KEY);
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
    ls.del(ACCESS_KEY);
    ls.del(HL_CACHE_KEY);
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
    /* #628：/pdf の保存先はアカウントに統一（セレクト廃止）。過去に端末内を選んだ値が残っていても、ここでは使わない（値そのものは消さない） */
    if (service === 'pdf') return 'account';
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
  /* 列は後から足したものがある：範囲（#953。20261230010000）とワークスペース（#958。20261230020000）。SQL の実行前と分かったら、この画面の間は足りない列を外して読み書きする
     （その分の分からない記録になる）。列が無いときの読み書きは丸ごと失敗しているので、やり直しても二重にはならない */
  const COLLECTED_COLS = 'id,kind,book,chapter,verse,verse_end,lemma,strong,sense_no,citation,body,created_at,updated_at';
  const COLLECTED_ADDED = [['place_from', 'place_to'], ['workspace_id']];
  let collectedLv = COLLECTED_ADDED.length;   /* 使える段。足した順に実行するので、前の段が無ければ後の段も無いとみなす */
  const missingLv = (e) => (e && ['42703', 'PGRST204'].includes(e.code) ? COLLECTED_ADDED.findIndex((cols) => cols.some((c) => String(e.message || '').includes(c))) : -1);
  /* run(cols, extra)：cols＝読む列、extra＝送る行に入れてよい、足した列 */
  async function collectedQuery(run) {
    let lv = collectedLv;
    for (;;) {
      const extra = COLLECTED_ADDED.slice(0, lv).flat();
      const { data, error } = await run([COLLECTED_COLS, ...extra].join(','), extra);
      if (!error) return data;
      const miss = missingLv(error);
      if (miss < 0 || miss >= lv) throw error;
      lv = miss;
      collectedLv = Math.min(collectedLv, lv);
    }
  }
  /* 保存に失敗した理由：'check'＝DB の制約（内容の形）で断られた、'net'＝保存先に届いていない、'other'＝そのほか（権限・保存先の不調など） */
  function saveFailKind(e) {
    if (e && String(e.code) === '23514') return 'check';
    if (navigator.onLine === false) return 'net';
    return e && !/^[0-9A-Z]{5,}$/.test(String(e.code || '')) && /Failed to fetch|Load failed|NetworkError|network connection was lost|FetchError|AbortError/i.test(`${e.name || ''} ${e.message || ''}`) ? 'net' : 'other';
  }
  /* 「保存できませんでした。」などの後ろに続ける、理由と次にすること */
  const saveFailText = (e) => ({
    check: '保存先の決まりに合わない内容のため、受け付けられませんでした（接続の問題ではありません）。',
    net: '接続を確かめて、もう一度お試しください。',
    other: '保存先でエラーが起きました。時間をおいて、もう一度お試しください。',
  })[saveFailKind(e)];
  const collected = {
    async listByPlace(book, chapter, verse) {
      requireUser();
      return collectedQuery((cols) => {
        let q = getClient().from('collected_items').select(cols).eq('book', book).eq('chapter', chapter);
        if (verse != null) q = q.eq('verse', verse);
        return q.order('verse').order('created_at');
      });
    },
    /* 章またぎの箇所（#643）：書の chFrom 章から chTo 章までをまとめて引く */
    async listByChapters(book, chFrom, chTo) {
      requireUser();
      return collectedQuery((cols) => getClient().from('collected_items').select(cols).eq('book', book).gte('chapter', chFrom).lte('chapter', chTo)
        .order('chapter').order('verse').order('created_at'));
    },
    async listAll() {
      requireUser();
      return collectedQuery((cols) => getClient().from('collected_items').select(cols).order('book').order('chapter').order('verse').order('created_at'));
    },
    /* #953：書き出し専用の関数（export_my_fishgate_records）の結果に、記録の範囲を足す。関数が範囲を返すのは #958 の SQL の実行後だけ。
       利用資格が終わっていると表を読めない（RLS で0件）ので、そのときは範囲なしのまま */
    async addPlaces(rows) {
      requireUser();
      if (collectedLv < 1 || !rows || !rows.length) return rows;
      const at = new Map(), PAGE = 1000;   /* 1回の応答の上限（PostgREST の既定） */
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await getClient().from('collected_items').select('id,place_from,place_to').not('place_from', 'is', null).order('id').range(from, from + PAGE - 1);
        if (missingLv(error) === 0) { collectedLv = 0; return rows; }
        if (error) throw error;
        for (const x of data || []) at.set(x.id, { place_from: x.place_from, place_to: x.place_to });
        if (!data || data.length < PAGE) break;
      }
      return rows.map((r) => Object.assign({}, r, at.get(r.id)));
    },
    /* item：{ kind:'word_card', book, chapter, verse, lemma, strong, sense_no, citation, body?（語のメモ。#876） } ／ { kind:'memo'|'translation', book, chapter, verse, body }
       ／ #685：{ kind:'parallel'|'xref', book, chapter, verse, citation }（citation＝行き先の箇所の表記。本文は持たない）
       #953：どの種類も place_from・place_to（作ったときに開いていた範囲。CompareData.withPlace）を持てる。無ければ範囲の分からない記録
       #958：workspace_id（作ったワークスペース）も同じ。保存できたら onAdd（画面が入れる）に行を渡す */
    onAdd: null,
    async add(item) {
      requireUser();
      const row = pick(item, ['kind', 'book', 'chapter', 'verse', 'verse_end', 'lemma', 'strong', 'sense_no', 'citation', 'body']);
      const insert = (withPlace) => collectedQuery((cols, extra) => getClient().from('collected_items').insert(Object.assign({}, row, withPlace ? pick(item, extra) : {})).select(cols).single());
      let saved;
      try { saved = await insert(true); } catch (e) {
        /* 安全網：DB の制約（check）で断られたら、範囲とワークスペースの番号を外して1度だけ送り直す。記録の中身を失わないため。
           保存できた行は、範囲の分からない記録（どの範囲でも見える）になる。断られた行は入っていないので、二重にはならない */
        if (saveFailKind(e) !== 'check' || !COLLECTED_ADDED.flat().some((k) => item[k] != null)) throw e;
        saved = await insert(false);
      }
      if (collected.onAdd) { try { collected.onAdd(saved); } catch (_) { /* 記録は保存できている */ } }
      return saved;
    },
    async update(id, patch) {
      requireUser();
      return collectedQuery((cols) => getClient().from('collected_items').update(pick(patch, ['body', 'sense_no', 'citation', 'verse_end'])).eq('id', id).select(cols).single());
    },
    async remove(id) {
      requireUser();
      const { error } = await getClient().from('collected_items').delete().eq('id', id);
      if (error) throw error;
    },
    /* #768：「記録を全部消す」。自分の訳文（kind = translation）は残す。本人の行だけになるのは RLS（collected_own）が守る。
       #935：命題と書き出しの選択（place_drafts）も一緒に消す。
       ハイライト・保存した探し方は別の表なので触れない。戻り値＝消した記録の件数。利用資格が無いと RLS で1件も見えず 0 になる */
    async removeAllRecords() {
      const u = requireUser();
      await placeDrafts.removeAll();
      await prepWorkspaces.clearDrafts();   /* #958 */
      const { error, count } = await getClient().from('collected_items').delete({ count: 'exact' }).eq('user_id', u.id).neq('kind', 'translation');
      if (error) throw error;
      return Number(count) || 0;
    },
  };

  /* ───────── ハイライト（#692。記録とは別の表 highlights。1つの対象（書・章・節・トークン位置）に1行） ─────────
     row：{ book, chapter, verse, token_start, token_end, color, surface }。節単位は token_start・token_end・surface が null。
     読み書きは対象で決まる（id は昇格の印を付けるときだけ使う）。同じ対象への書き込みは on_conflict で同じ行に入る（後に書いた方が残る） */
  const HL_COLS = 'id,book,chapter,verse,token_start,token_end,color,surface,promoted_item_id,created_at,updated_at';
  const HL_CONFLICT = 'user_id,book,chapter,verse,token_start,token_end';
  const hlRow = (r) => pick(r, ['book', 'chapter', 'verse', 'token_start', 'token_end', 'color', 'surface']);
  const hlTarget = (q, t) => {
    q = q.eq('book', t.book).eq('chapter', t.chapter).eq('verse', t.verse);
    return t.token_start == null ? q.is('token_start', null).is('token_end', null) : q.eq('token_start', t.token_start).eq('token_end', t.token_end);
  };
  const highlights = {
    async list() {
      requireUser();
      const { data, error } = await getClient().from('highlights').select(HL_COLS).order('book').order('chapter').order('verse').order('token_start', { nullsFirst: true });
      if (error) throw error;
      return data;
    },
    /* 引く・色を替える（同じ対象があれば色を上書き） */
    async put(row) {
      requireUser();
      const { data, error } = await getClient().from('highlights').upsert(hlRow(row), { onConflict: HL_CONFLICT }).select(HL_COLS).single();
      if (error) throw error;
      return data;
    },
    /* 端末からの取り込み：無い対象だけを作る（既にある対象には触れない） */
    async insertMissing(rows) {
      requireUser();
      if (!rows.length) return [];
      const { data, error } = await getClient().from('highlights').upsert(rows.map(hlRow), { onConflict: HL_CONFLICT, ignoreDuplicates: true }).select(HL_COLS);
      if (error) throw error;
      return data || [];
    },
    async setColor(id, color) {
      requireUser();
      const { data, error } = await getClient().from('highlights').update({ color }).eq('id', id).select(HL_COLS).single();
      if (error) throw error;
      return data;
    },
    /* 消す（対象で指定） */
    async remove(target) {
      requireUser();
      const { error } = await hlTarget(getClient().from('highlights').delete(), target);
      if (error) throw error;
    },
    /* 昇格の印（記録の id。null で外す） */
    async setPromoted(id, itemId) {
      requireUser();
      const { data, error } = await getClient().from('highlights').update({ promoted_item_id: itemId || null }).eq('id', id).select(HL_COLS).single();
      if (error) throw error;
      return data;
    },
  };

  /* ───────── 枠2「見たもの」（#934：全期間・1項目1行。残す・読む・枠1へ上げる・消すだけで、中身の編集はさせない） ─────────
     行の形は app/compare/compare-viewed.js。日時はサーバーが付ける（first_viewed_at＝最初、viewed_at＝最後に見た日時）。
     SQL（20261229000000_viewed_items_all_time.sql）の実行前は、従来どおり新約の語だけを残し、足した列なしで読む */
  const VIEWED_COLS_OLD = 'id,viewed_at,book,chapter,verse,lemma,strong,lane';
  const VIEWED_COLS = VIEWED_COLS_OLD + ',first_viewed_at,kind,verse_end,pos,target';
  const VIEWED_PAGE = 1000;   /* 1回の応答の上限（PostgREST の既定） */
  let viewedOld = false;      /* SQL の実行前と分かったら、この画面の間は前の形で扱う */
  /* 全部のページを読む。narrow：絞り込みを足す関数 (query, old) => query */
  async function readViewed(narrow) {
    requireUser();
    for (;;) {
      const old = viewedOld, out = [];
      for (let from = 0; ; from += VIEWED_PAGE) {
        const { data, error } = await narrow(getClient().from('viewed_items').select(old ? VIEWED_COLS_OLD : VIEWED_COLS), old)
          .order('viewed_at', { ascending: false }).order('id', { ascending: false }).range(from, from + VIEWED_PAGE - 1);
        if (error && !old && error.code === '42703') { viewedOld = true; break; }   /* 列がまだ無い */
        if (error) throw error;
        out.push(...(data || []));
        if (!data || data.length < VIEWED_PAGE) return out;
      }
    }
  }
  const viewed = {
    /* 1つの操作で見た項目をまとめて残す（同じ項目は、最後に見た日時だけが替わる） */
    async record(rows) {
      requireUser();
      const items = rows.map((r) => pick(r, ['kind', 'book', 'chapter', 'verse', 'verse_end', 'lemma', 'strong', 'pos', 'target']));
      if (!items.length) return;
      if (!viewedOld) {
        const { error, status } = await getClient().rpc('record_viewed_items', { items });
        if (!error) return;
        if (!notDeployed(error, status)) throw error;
        viewedOld = true;
      }
      for (const r of items.filter((x) => x.kind === 'word')) {
        const { error } = await getClient().from('viewed_items').insert(pick(r, ['book', 'chapter', 'verse', 'lemma', 'strong']));
        if (error) throw error;
      }
    },
    /* 全期間（新しい順） */
    async list() { return readViewed((q) => q); },
    /* 1つの章の from〜to 節にかかるものだけ（節をまたぐ項目は、一部でもかかれば入る） */
    async listByRange(book, chapter, from, to) {
      return readViewed((q, old) => {
        const x = q.eq('book', book).eq('chapter', Number(chapter)).lte('verse', Number(to));
        return old ? x.gte('verse', Number(from)) : x.or(`verse.gte.${Number(from)},verse_end.gte.${Number(from)}`);
      });
    },
    async count() {
      requireUser();
      const { error, count } = await getClient().from('viewed_items').select('id', { count: 'exact', head: true });
      if (error) throw error;
      return Number(count) || 0;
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
    /* 見たものだけを全部消す（記録・ハイライト・続きからと履歴は別の表なので触れない）。戻り値＝消した件数 */
    async removeAll() {
      const u = requireUser();
      const { error, count } = await getClient().from('viewed_items').delete({ count: 'exact' }).eq('user_id', u.id);
      if (error) throw error;
      return Number(count) || 0;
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

  /* ───────── 続きから・最近の備え（#740。表 prep_places。利用者ごとに1行で、開くたびに上書き。分析には使わない） ─────────
     表がまだ無い環境（SQL の実行前）では get() が null を返し、put() は何もしない（画面は端末内の保存だけで動く） */
  const PLACES_COLS = 'last_path,last_at,recent,cleared_at';
  const prepPlaces = {
    async get() {
      requireUser();
      const { data, error, status } = await getClient().from('prep_places').select(PLACES_COLS).maybeSingle();
      if (error) { if (notDeployed(error, status)) return null; throw error; }
      return data || {};
    },
    /* row：{ last_path, last_at, recent, cleared_at }。戻り値 false＝表がまだ無い */
    async put(row) {
      const u = requireUser();
      const full = Object.assign({ user_id: u.id }, pick(row, ['last_path', 'last_at', 'recent', 'cleared_at']));
      const { error, status } = await getClient().from('prep_places').upsert(full, { onConflict: 'user_id' });
      if (error) { if (notDeployed(error, status)) return false; throw error; }
      return true;
    },
  };

  /* ───────── 開いた箇所の履歴とピン留め（#930。表 prep_place_history。箇所ごとに1行、件数の上限なし。分析には使わない） ─────────
     表がまだ無い環境（SQL の実行前）では list() が null、書き込みは false を返す（画面は履歴を出さないだけ）。
     行：{ path, opened_at, pinned_at }。画面側の持ち方は app/prep/place-sync.js の history */
  const HISTORY_PAGE = 1000;   /* 1回の応答の上限（PostgREST の既定） */
  const prepHistory = {
    async list() {
      requireUser();
      const out = [];
      for (let from = 0; ; from += HISTORY_PAGE) {
        const { data, error, status } = await getClient().from('prep_place_history').select('path,opened_at,pinned_at')
          .order('opened_at', { ascending: false }).order('path').range(from, from + HISTORY_PAGE - 1);
        if (error) { if (notDeployed(error, status)) return null; throw error; }
        out.push(...(data || []));
        if (!data || data.length < HISTORY_PAGE) return out;
      }
    },
    /* 送った列だけを上書きする（開いた時刻だけを送れば、ピン留めは残る） */
    async put(rows) {
      const u = requireUser();
      for (let i = 0; i < rows.length; i += HISTORY_PAGE) {
        const part = rows.slice(i, i + HISTORY_PAGE).map((r) => Object.assign({ user_id: u.id }, pick(r, ['path', 'opened_at', 'pinned_at'])));
        const { error, status } = await getClient().from('prep_place_history').upsert(part, { onConflict: 'user_id,path' });
        if (error) { if (notDeployed(error, status)) return false; throw error; }
      }
      return true;
    },
    /* ピン留めしていない行だけを消す */
    async clearUnpinned() {
      const u = requireUser();
      const { error, status } = await getClient().from('prep_place_history').delete().eq('user_id', u.id).is('pinned_at', null);
      if (error) { if (notDeployed(error, status)) return false; throw error; }
      return true;
    },
  };

  /* ───────── 命題と、この箇所の書き出しの選択（#935。表 place_drafts。箇所＝書・章・開始節・終了節ごとに1行） ─────────
     place：{ book, chapter, verse_from, verse_to }。行：place ＋ { proposition, choice: { tr?, on?, off? } }。形は app/compare/compare-copy.js。
     表がまだ無い環境（SQL の実行前）では get()・list() が null、書き込みは false を返す（画面は命題の欄を出さず、選択は開いている間だけになる） */
  const DRAFT_KEYS = ['book', 'chapter', 'verse_from', 'verse_to'];
  const DRAFT_COLS = 'book,chapter,verse_from,verse_to,proposition,choice,created_at,updated_at';
  const placeDrafts = {
    /* まだ何も書いていない箇所は {} */
    async get(place) {
      requireUser();
      let q = getClient().from('place_drafts').select(DRAFT_COLS);
      for (const k of DRAFT_KEYS) q = q.eq(k, place[k]);
      const { data, error, status } = await q.maybeSingle();
      if (error) { if (notDeployed(error, status)) return null; throw error; }
      return data || {};
    },
    /* patch：{ proposition } か { choice }。送った列だけを上書きする（命題の保存で選択は変わらない。逆も同じ） */
    async put(place, patch) {
      const u = requireUser();
      const row = Object.assign({ user_id: u.id }, pick(place, DRAFT_KEYS), pick(patch, ['proposition', 'choice']));
      const { error, status } = await getClient().from('place_drafts').upsert(row, { onConflict: 'user_id,' + DRAFT_KEYS.join(',') });
      if (error) { if (notDeployed(error, status)) return false; throw error; }
      return true;
    },
    async list() {
      requireUser();
      const out = [];
      for (let from = 0; ; from += HISTORY_PAGE) {
        let q = getClient().from('place_drafts').select(DRAFT_COLS);
        for (const k of DRAFT_KEYS) q = q.order(k);
        const { data, error, status } = await q.range(from, from + HISTORY_PAGE - 1);
        if (error) { if (notDeployed(error, status)) return null; throw error; }
        out.push(...(data || []));
        if (!data || data.length < HISTORY_PAGE) return out;
      }
    },
    async removeAll() {
      const u = requireUser();
      const { error, status } = await getClient().from('place_drafts').delete().eq('user_id', u.id);
      if (error) { if (notDeployed(error, status)) return false; throw error; }
      return true;
    },
  };

  /* ───────── ワークスペース＝説教準備1件（#958。表 prep_workspaces と、その中の箇所 prep_workspace_places） ─────────
     表がまだ無い環境（SQL の実行前）では list()・choices() が null、書き込みは false を返す（画面はこれまでどおり箇所ごとに動く）。
     画面側の持ち方は app/prep/workspace-store.js。どの put も、送った列だけを上書きする */
  const wsWrite = async (q) => {
    const { error, status } = await q;
    if (error) { if (notDeployed(error, status)) return false; throw error; }
    return true;
  };
  const wsTable = () => getClient().from('prep_workspaces');
  /* #960：アウトラインの列は後から足した（20261230030000）。SQL の実行前と分かったら、この画面の間は列を外して読む（画面は欄を出さない） */
  let wsOutline = true;
  const noOutline = (e) => !!e && ['42703', 'PGRST204'].includes(e.code) && /outline/.test(String(e.message || ''));
  /* #965：非表示にした時刻の列も後から足した（20261231000000）。扱いはアウトラインの列と同じ（実行前は非表示を保存できない） */
  let wsHidden = true;
  const noHidden = (e) => !!e && ['42703', 'PGRST204'].includes(e.code) && /hidden_at/.test(String(e.message || ''));
  const wsPlaces = () => getClient().from('prep_workspace_places');
  const prepWorkspaces = {
    /* アウトラインの列があるか（list() で読んだ後に決まる） */
    hasOutline: () => wsOutline,
    hasHidden: () => wsHidden,
    /* 行：{ id, proposition, outline?, last_path, opened_at, pinned_at, hidden_at?, created_at, prep_workspace_places: [{ path, added_at }] } */
    async list() {
      requireUser();
      const out = [];
      for (let from = 0; ; from += HISTORY_PAGE) {
        const read = () => wsTable().select(`id,proposition,${wsOutline ? 'outline,' : ''}last_path,opened_at,pinned_at,${wsHidden ? 'hidden_at,' : ''}created_at,prep_workspace_places(path,added_at)`)
          .order('opened_at', { ascending: false }).order('id').range(from, from + HISTORY_PAGE - 1);
        let { data, error, status } = await read();
        /* 列の欠けは1つずつ知らされるので、無い列を外しながら読み直す */
        while ((wsOutline && noOutline(error)) || (wsHidden && noHidden(error))) {
          if (noOutline(error)) wsOutline = false; else wsHidden = false;
          ({ data, error, status } = await read());
        }
        if (error) { if (notDeployed(error, status)) return null; throw error; }
        if (!Array.isArray(data)) return null;   /* 一覧の形でない応答は、表が無いときと同じに扱う */
        out.push(...data);
        if (data.length < HISTORY_PAGE) return out;
      }
    },
    /* row：{ id, proposition?, last_path?, opened_at?, pinned_at?, hidden_at? } */
    async put(row) {
      const u = requireUser();
      return wsWrite(wsTable().upsert(Object.assign({ user_id: u.id }, pick(row, ['id', 'proposition', 'last_path', 'opened_at', 'pinned_at', 'hidden_at'])), { onConflict: 'user_id,id' }));
    },
    /* アウトライン（#960）：[{ t: 文, v: ['JHN.3.16', …] }]｜null。列が無いときも例外にする（ワークスペースの表が無い、と取り違えない） */
    async putOutline(id, outline) {
      const u = requireUser();
      const { error } = await wsTable().upsert({ user_id: u.id, id, outline }, { onConflict: 'user_id,id' });
      if (error) throw error;
      return true;
    },
    async remove(ids) {
      const u = requireUser();
      for (let i = 0; i < ids.length; i += 100) if (!(await wsWrite(wsTable().delete().eq('user_id', u.id).in('id', ids.slice(i, i + 100))))) return false;
      return true;
    },
    /* patch：{ added_at } か { choice }（章ごとの選択。形は app/compare/compare-copy.js） */
    async putPlace(id, path, patch) {
      const u = requireUser();
      return wsWrite(wsPlaces().upsert(Object.assign({ user_id: u.id, workspace_id: id, path }, pick(patch, ['added_at', 'choice'])), { onConflict: 'user_id,workspace_id,path' }));
    },
    async removePlace(id, path) {
      const u = requireUser();
      return wsWrite(wsPlaces().delete().eq('user_id', u.id).eq('workspace_id', id).eq('path', path));
    },
    /* 書き出しの選択 [{ path, choice }]（choice が null＝まだ変えていない） */
    async choices(id) {
      requireUser();
      const { data, error, status } = await wsPlaces().select('path,choice').eq('workspace_id', id);
      if (error) { if (notDeployed(error, status)) return null; throw error; }
      return data || [];
    },
    /* 命題・アウトラインか、書き出しの選択があるワークスペースの番号（「記録を全部消す」の件数）。表が無ければ空 */
    async withDraft() {
      requireUser();
      const out = new Set();
      for (const [q, k] of [[wsTable().select('id').not('proposition', 'is', null), 'id'], [wsPlaces().select('workspace_id').not('choice', 'is', null), 'workspace_id'], [wsTable().select('id').not('outline', 'is', null), 'id']]) {
        const { data, error, status } = await q;
        if (noOutline(error)) continue;
        if (error) { if (notDeployed(error, status)) return out; throw error; }
        (data || []).forEach((x) => out.add(x[k]));
      }
      return out;
    },
    /* 記録か、書き出しの選択があるワークスペースの番号 */
    async used() {
      requireUser();
      const out = new Set();
      for (const [q, by] of [[() => wsPlaces().select('workspace_id').not('choice', 'is', null), 'path'], [() => getClient().from('collected_items').select('workspace_id').not('workspace_id', 'is', null), 'id']]) {
        for (let from = 0; ; from += HISTORY_PAGE) {
          const { data, error } = await q().order('workspace_id').order(by).range(from, from + HISTORY_PAGE - 1);
          if (error) throw error;
          (data || []).forEach((x) => out.add(x.workspace_id));
          if (!data || data.length < HISTORY_PAGE) break;
        }
      }
      return out;
    },
    /* 「記録を全部消す」：命題・アウトラインと書き出しの選択だけを空にする（ワークスペースと箇所は残る） */
    async clearDrafts() {
      const u = requireUser();
      const { error, status } = await wsTable().update({ outline: null }).eq('user_id', u.id).not('outline', 'is', null);
      if (error && !noOutline(error)) { if (notDeployed(error, status)) return false; throw error; }
      return (await wsWrite(wsTable().update({ proposition: null }).eq('user_id', u.id).not('proposition', 'is', null)))
        && wsWrite(wsPlaces().update({ choice: null }).eq('user_id', u.id).not('choice', 'is', null));
    },
  };

  /* ───────── 保存した探し方（#752。表 saved_lookups。1件1行。名前・条件・並び順だけで、聖書本文も結果も持たない） ─────────
     表がまだ無い環境（SQL の実行前）では list() が null を返す（画面は端末内の保存だけで動く）。合わせ方は app/compare/lookup-core.js の mergeSaved */
  const savedLookups = {
    async list() {
      requireUser();
      const { data, error, status } = await getClient().from('saved_lookups').select('id,name,q,ord,created_at').order('ord');
      if (error) { if (notDeployed(error, status)) return null; throw error; }
      return data || [];
    },
    /* rows：[{ id, name, q, ord }]。同じ id は上書き */
    async put(rows) {
      const u = requireUser();
      const { error } = await getClient().from('saved_lookups').upsert(rows.map((r) => Object.assign({ user_id: u.id }, pick(r, ['id', 'name', 'q', 'ord']))), { onConflict: 'user_id,id' });
      if (error) throw error;
    },
    async remove(ids) {
      requireUser();
      const { error } = await getClient().from('saved_lookups').delete().in('id', ids);
      if (error) throw error;
    },
  };

  /* ───────── PasteL で貼った文（#831。表 pastel_pastes。1回貼るごとに1行。無料なので利用資格は要らない） ─────────
     row：{ book, chapter, verse, verse_end（章全体は verse が null）, body, quotes: [{ id, status, grade }] }。訳文は持たない。
     表がまだ無い環境（SQL の実行前）では list()・listFull() が null を返す（画面は保存の表示も操作も出さない） */
  const PASTEL_COLS = 'id,book,chapter,verse,verse_end,head,quotes,created_at';
  const PASTEL_FULL = 'id,book,chapter,verse,verse_end,body,quotes,created_at,updated_at';
  async function pastelPages(cols) {
    requireUser();
    const out = [];
    for (let from = 0; ; from += 1000) {   /* API は1回に1000件まで */
      const { data, error, status } = await getClient().from('pastel_pastes').select(cols).order('created_at', { ascending: false }).order('id').range(from, from + 999);
      if (error) { if (notDeployed(error, status)) return null; throw error; }
      out.push(...(data || []));
      if (!data || data.length < 1000) return out;
    }
  }
  const pastel = {
    BODY_MAX: 20000,   /* DB の check（pastel_pastes.body）と同じ上限 */
    list() { return pastelPages(PASTEL_COLS); },       /* 新しい順。本文は先頭（head）だけ */
    listFull() { return pastelPages(PASTEL_FULL); },   /* 書き出し用 */
    async get(id) {
      requireUser();
      const { data, error } = await getClient().from('pastel_pastes').select(PASTEL_FULL).eq('id', id).single();
      if (error) throw error;
      return data;
    },
    async add(row) {
      requireUser();
      const { data, error } = await getClient().from('pastel_pastes').insert(pick(row, ['id', 'book', 'chapter', 'verse', 'verse_end', 'body', 'quotes'])).select(PASTEL_COLS).single();
      if (error) throw error;
      return data;
    },
    /* 箇所を直したとき（貼った文は変えない） */
    async update(id, row) {
      requireUser();
      const { data, error } = await getClient().from('pastel_pastes').update(pick(row, ['book', 'chapter', 'verse', 'verse_end', 'quotes'])).eq('id', id).select(PASTEL_COLS).single();
      if (error) throw error;
      return data;
    },
    async remove(id) {
      requireUser();
      const { error } = await getClient().from('pastel_pastes').delete().eq('id', id);
      if (error) throw error;
    },
    async removeAll() {
      const u = requireUser();
      const { error } = await getClient().from('pastel_pastes').delete().eq('user_id', u.id);
      if (error) throw error;
    },
  };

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
      if (row.pdf_path) { try { await pdfHistory.pruneBooklets(); } catch (_) { /* 整理できなくても保存は成功（次の保存で再び整理される） */ } }
      return data;
    },
    /* 保存した冊子が上限（BOOKLET_MAX_COUNT）を超えていたら、作成日時の古い順に超過分を消す（Storage の実ファイルと履歴の行の両方。#606）。
       数えるのは冊子（.html の実体がある行）だけ。消した行数を返す */
    async pruneBooklets() {
      const rows = (await pdfHistory.list()).filter((r) => pdfHistory.isBooklet(r));   /* list() は新しい順 */
      const over = rows.slice(BOOKLET_MAX_COUNT);
      let n = 0;
      for (const r of over) { try { await pdfHistory.remove(r); n++; } catch (_) { /* 消せなかった分は次の保存で再び対象になる */ } }
      return n;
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
    maxBooklets: BOOKLET_MAX_COUNT,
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
  /* ───────── FishGate（/prep）の無料モニター付与（#665）：monitor_grants に自分の行があり、期限日（日本時間）が今日以後。
     付ける・延ばす・取り消すのは運営者（SQL Editor）だけ。利用者は読むだけ。判定は DB の is_monitor()（期限が過ぎても記録は残る）。
     表・関数がまだ無い（マイグレーション未実行＝404）ときは「付与なし」として扱い、学生・サブスクの判定を止めない ───────── */
  const MONITOR_COLS = 'expires_on,granted_at';
  const notDeployed = (error, status) => status === 404 || ['PGRST202', 'PGRST205', '42P01', '42883'].includes(error && error.code);
  const monitor = {
    /* 自分の付与（無ければ null）{ expires_on: 'YYYY-MM-DD', granted_at } */
    async get() {
      requireUser();
      const { data, error, status } = await getClient().from('monitor_grants').select(MONITOR_COLS).maybeSingle();
      if (error) { if (notDeployed(error, status)) return null; throw error; }
      return data;
    },
    /* 今、モニターの扱いか（/prep を使える条件 prepAccess() が読む） */
    async isMonitor() {
      requireUser();
      const { data, error, status } = await getClient().rpc('is_monitor');
      if (error) { if (notDeployed(error, status)) return false; throw error; }
      return data === true;
    },
  };
  /* ───────── FishGate（/prep）の2週間無料トライアル（#667）：trial_grants に自分の行があり、期限日（日本時間）が今日以後。
     始めるのは本人（start()＝DB の start_trial()）。1アカウント1回で、2回目以降は何も変えずに既存の期限を返す（再開始・延長はできない）。
     期間は開始日を含めて14日（期限日＝開始日＋13日）。期限が過ぎても記録は残る（「終了しました」の表示の根拠）。カードは取らない。
     表・関数がまだ無い（マイグレーション未実行＝404）ときは「始められない・トライアルなし」として扱い、ほかの判定を止めない ───────── */
  const TRIAL_COLS = 'started_at,expires_on';
  const trial = {
    /* 自分の記録（始めていなければ null）{ started_at, expires_on: 'YYYY-MM-DD' }。表が無い（未実行）ときは undefined */
    async get() {
      requireUser();
      const { data, error, status } = await getClient().from('trial_grants').select(TRIAL_COLS).maybeSingle();
      if (error) { if (notDeployed(error, status)) return undefined; throw error; }
      return data;
    },
    /* 今、トライアル中か（/prep を使える条件 prepAccess() が読む） */
    async isTrial() {
      requireUser();
      const { data, error, status } = await getClient().rpc('is_trial');
      if (error) { if (notDeployed(error, status)) return false; throw error; }
      return data === true;
    },
    /* 始める。戻り値 { expires_on: 'YYYY-MM-DD', started: 今回始めたか }。既に始めていた（期限切れを含む）なら started は false で期限は変わらない */
    async start() {
      requireUser();
      const { data, error } = await getClient().rpc('start_trial');
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row || !row.expires_on) throw Object.assign(new Error('trial_failed'), { code: 'trial_failed' });
      ls.del(ACCESS_KEY);  /* 次の prepAccess() で確かめ直す */
      return { expires_on: row.expires_on, started: row.started === true };
    },
  };
  /* ───────── /pdf の印刷上限なしの印（#633）：pdf_print_unlimited に自分の行があるか。付け外しは運営者（SQL Editor）だけ。
     読めない（表が無い・通信失敗・未ログイン）ときは false ＝通常の枠で動く（印刷を止めない） */
  const pdfUnlimited = {
    async has() {
      try {
        if (!current.user) return false;
        const { data, error } = await getClient().from('pdf_print_unlimited').select('user_id').maybeSingle();
        return !error && !!data;
      } catch (_) { return false; }
    },
  };
  /* ───────── 赤版（ヘブライ語聖書）・旧約39書（#693 は申命記だけ、#975 で39書）：FishGate の利用者全員が読める（#980。それまでは本人のアカウントだけ） ─────────
     判定：DB の has_red_edition_access() に聞く。範囲を決めるのはこの関数だけで、データの読み取り（Storage の RLS）も同じ関数を見る。
     #980 の SQL の実行後は「FishGate の利用資格がある（has_fishgate_access()）」、実行前と戻した後は「red_edition_access に自分の行がある」。画面はどちらでも同じコードで動く。
     関数が答えないときだけ、表 red_edition_access の自分の行を読む（#696：2026-12-16 の本番で、この関数だけが API から見えず（PGRST202）本人にも入口が出なかった）。
     データは非公開バケット red-edition の <書>/<日本語訳の章>.json（hebrew/dist/ の配信用ファイル）
     （ここでの判定は入口を出すかどうかにだけ効く）。読めない（未ログイン・資格なし・通信失敗）ときは false ＝入口を出さない（静寂）。
     取得したデータはこの画面の間だけメモリに置く（端末には保存しない） */
  const RED_BUCKET = 'red-edition';
  /* #975：旧約39書（値は日本語訳の章の数）。書を足しても、読める人の範囲は変わらない（判定も RLS もバケット全体に1つ） */
  const RED_BOOKS = Object.freeze({
    GEN: 50, EXO: 40, LEV: 27, NUM: 36, DEU: 34, JOS: 24, JDG: 21, RUT: 4, '1SA': 31, '2SA': 24, '1KI': 22, '2KI': 25, '1CH': 29, '2CH': 36,
    EZR: 10, NEH: 13, EST: 10, JOB: 42, PSA: 150, PRO: 31, ECC: 12, SNG: 8, ISA: 66, JER: 52, LAM: 5, EZK: 48, DAN: 12,
    HOS: 14, JOL: 3, AMO: 9, OBA: 1, JON: 4, MIC: 7, NAH: 3, HAB: 3, ZEP: 3, HAG: 2, ZEC: 14, MAL: 4,
  });
  const redCache = { uid: null, ok: null, chapters: new Map() };
  const redEdition = {
    BOOKS: RED_BOOKS,
    async has() {
      const u = current.user;
      if (!u) return false;
      if (redCache.uid !== u.id) { redCache.uid = u.id; redCache.ok = null; redCache.chapters.clear(); }
      if (redCache.ok !== null) return redCache.ok;
      const c = getClient();
      let ok = null;
      try {
        const { data, error } = await c.rpc('has_red_edition_access');
        if (!error && typeof data === 'boolean') ok = data;
      } catch (_) { /* 次の手段へ */ }
      if (ok === null) {
        try {
          const { data, error } = await c.from('red_edition_access').select('user_id').maybeSingle();
          if (!error) ok = !!data;
        } catch (_) { /* 判定できない */ }
      }
      if (ok === null) return false;   /* 判定できないときは出さない（読めるかどうかが分からないため。次の呼び出しで確かめ直す） */
      redCache.ok = ok;
      return ok;
    },
    /* 日本語訳の章ごとのデータ { book, chapter, verses: [{ v, hc?, hv?, words: [{ id, m: [形態素] }] }] }。読めなければ例外 */
    async chapter(book, ch) {
      requireUser();
      const n = Number(ch);
      if (!RED_BOOKS[book] || !(n >= 1 && n <= RED_BOOKS[book])) throw Object.assign(new Error('red_not_available'), { code: 'red_not_available' });
      const key = `${book}/${n}`;
      if (redCache.chapters.has(key)) return redCache.chapters.get(key);
      const { data, error } = await getClient().storage.from(RED_BUCKET).download(`${key}.json`);
      if (error || !data) throw Object.assign(new Error('red_fetch_failed'), { code: 'red_fetch_failed' });
      const json = JSON.parse(await data.text());
      if (!json || !Array.isArray(json.verses)) throw Object.assign(new Error('red_bad_data'), { code: 'red_bad_data' });
      redCache.chapters.set(key, json);
      return json;
    },
  };

  /* ───────── FishGate の解釈史（#986） ─────────
     表 fishgate_history の1行。読めるのは FishGate の利用資格がある利用者だけ（RLS の has_fishgate_access()）。
     読めない（未ログイン・資格なし・表がまだ無い・通信失敗）ときは null。取得した本文はこの画面の間だけメモリに置く（端末には保存しない） */
  const histCache = { uid: null, rows: new Map() };
  const fishgateHistory = {
    async get(key) {
      const u = current.user;
      if (!u) return null;
      if (histCache.uid !== u.id) { histCache.uid = u.id; histCache.rows.clear(); }
      if (histCache.rows.has(key)) return histCache.rows.get(key);
      try {
        const { data, error } = await getClient().from('fishgate_history').select('body').eq('key', key).maybeSingle();
        const b = !error && data && data.body;
        if (!b || !Array.isArray(b.items)) return null;
        histCache.rows.set(key, b);
        return b;
      } catch (_) { return null; }
    },
  };

  /* ───────── /prep の有料化（#594）：Stripe のサブスクリプション ─────────
     状態は Supabase の subscriptions（自分の行を読むだけ。書くのは Worker が Stripe の通知を受けて）。
     申し込み・お支払いの管理（解約）は Worker の /api/billing/* が Stripe の画面の URL を返し、そこへ移る。カード情報はこのサイトを通らない */
  const SUB_COLS = 'status,plan,current_period_end,cancel_at_period_end,updated_at';
  async function accessToken() {
    const { data } = await getClient().auth.getSession();
    const t = data && data.session && data.session.access_token;
    if (!t) throw Object.assign(new Error('ログインしていません'), { code: 'not_signed_in' });
    return t;
  }
  async function billingApi(path, body) {
    const res = await fetch('/api/billing/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await accessToken()) },
      body: JSON.stringify(body || {}),
      credentials: 'same-origin',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.url) throw Object.assign(new Error(data.error || 'billing_failed'), { code: data.error || 'billing_failed', status: res.status });
    return data.url;
  }
  /* 有効か：状態が active／trialing で、期間の終わりが過ぎていない（DB の has_active_subscription() と同じ規則） */
  function subIsActive(row) {
    return !!row && (row.status === 'active' || row.status === 'trialing') && (!row.current_period_end || Date.parse(row.current_period_end) > Date.now());
  }
  const billing = {
    PLANS: Object.freeze({ monthly: { label: '月額', price: 1000 }, yearly: { label: '年額', price: 9800 } }),
    /* 自分のサブスクの状態（申し込んだことが無ければ null） */
    async get() {
      requireUser();
      const { data, error } = await getClient().from('subscriptions').select(SUB_COLS).maybeSingle();
      if (error) throw error;
      return data;
    },
    isActive: subIsActive,
    /* 申し込み：Stripe の申し込み画面（Checkout）へ移る。plan：'monthly' | 'yearly' */
    async checkout(plan) { requireUser(); location.assign(await billingApi('checkout', { plan })); },
    /* お支払いの管理・解約：Stripe のカスタマーポータルへ移る */
    async portal() { requireUser(); location.assign(await billingApi('portal')); },
  };

  /* ───────── /pdf の有料分（#634）：ページ分のクレジット ─────────
     台帳は Supabase の pdf_credit_ledger（自分の行を読むだけ）。残高・累計支払額・使い放題は DB の pdf_credit_status() が台帳から導出する。
     消費・復元は DB の関数（pdf_credit_consume／pdf_credit_restore。自分の分だけ・1回10ページ分まで・同じ generation_id は二重に引かない）。
     購入は Worker の /api/billing/pdf-checkout が Stripe の画面（都度払い）の URL を返し、そこへ移る。記録は Stripe の通知（webhook）で Worker が書く。
     無料枠を先に使う判断は画面側（app/pdf/pdf-quota.js の planPaid）。画面の表示（残高・パック・表記）は #635 */
  const PDF_LEDGER_COLS = 'id,kind,pages,yen_paid,pack,generation_id,created_at';
  const pdfCredits = {
    PACKS: Object.freeze({
      p25: Object.freeze({ price: 1000, pages: 25, bonus: 0 }),
      p90: Object.freeze({ price: 3000, pages: 75, bonus: 15 }),
      unlimited: Object.freeze({ price: 15000, pages: 0, bonus: 0, unlimited: true }),
    }),
    PRICE_PER_PAGE: 40,
    UNLIMITED_AT_YEN: 18000,
    /* 自分の残高 { balance, yen_paid, unlimited }。未ログイン・読めない（表が無い・通信失敗）ときは null（＝有料分なしで動く） */
    async status() {
      try {
        if (!current.user) return null;
        const { data, error } = await getClient().rpc('pdf_credit_status');
        if (error) return null;
        const r = Array.isArray(data) ? data[0] : data;
        if (!r) return null;
        return { balance: Number(r.balance) || 0, yen_paid: Number(r.yen_paid) || 0, unlimited: r.unlimited === true };
      } catch (_) { return null; }
    },
    /* 有料分を引く。generationId は1回の生成（印刷の操作）ごとの UUID。返り値 { granted, balance, unlimited, replayed }。失敗は例外 */
    async consume(generationId, pages) {
      requireUser();
      const { data, error } = await getClient().rpc('pdf_credit_consume', { p_generation_id: generationId, p_pages: pages });
      if (error) throw error;
      const r = Array.isArray(data) ? data[0] : data;
      return { granted: Number(r && r.granted) || 0, balance: Number(r && r.balance) || 0, unlimited: !!(r && r.unlimited), replayed: !!(r && r.replayed) };
    },
    /* 生成に失敗したとき、その生成で引いた分を戻す（pages を省くと残り全部）。返り値 { restored, balance }。失敗は例外 */
    async restore(generationId, pages) {
      requireUser();
      const args = { p_generation_id: generationId };
      if (pages != null) args.p_pages = pages;
      const { data, error } = await getClient().rpc('pdf_credit_restore', args);
      if (error) throw error;
      const r = Array.isArray(data) ? data[0] : data;
      return { restored: Number(r && r.restored) || 0, balance: Number(r && r.balance) || 0 };
    },
    /* 購入・消費の履歴（新しい順。/account の表示は #635） */
    async history(limit) {
      requireUser();
      const { data, error } = await getClient().from('pdf_credit_ledger').select(PDF_LEDGER_COLS).order('created_at', { ascending: false }).limit(limit || 100);
      if (error) throw error;
      return data || [];
    },
    /* パックの購入：Stripe の申し込み画面（都度払い）へ移る。pack：'p25' | 'p90' | 'unlimited'。returnPath：戻る /pdf の道（既定は今の /pdf） */
    async checkout(pack, returnPath) {
      requireUser();
      const rp = returnPath || (typeof location !== 'undefined' && /^\/pdf(\/|$)/.test(location.pathname) ? location.pathname + location.search : '/pdf');
      location.assign(await billingApi('pdf-checkout', { pack, returnPath: rp }));
    },
  };

  /* ───────── /prep を使える条件（#594。判定はここ1か所） ─────────
     ログイン済み、かつ（モニター付与が有効な間＝monitor.isMonitor()。#665）または（学生の申告が有効な間＝student.isStudent()）
     または（サブスクが有効な間）または（無料トライアルの間＝trial.isTrial()。#667）。モニター・学生・トライアルは Stripe を通さない。
     重なったときの reason（表示）の優先順位は monitor → student → subscription → trial（無料の理由を先に。サブスクが残っていれば
     /account は「お支払いの管理・解約」も出す。トライアル中に申し込んだら契約の表示を優先する）。将来の条件はこの並びに1つ足す。
     結果は { allowed, reason: 'monitor'|'student'|'subscription'|'trial'|'none'|'signed_out', until, cached }。
     使えないとき（reason 'none'）は trial: 'available'（まだ始めていない）|'used'（始めたことがある＝期限切れ）|'unavailable'（確かめられない・未実行）
     を添える（画面の「2週間無料ではじめる」と「無料トライアルは終了しました。」の出し分け）。
     オフライン（#552）や通信の失敗では、この端末で前に確かめた「使える」の結果を、その期限（モニターの期限日・卒業月の末日・期間の終わり・
     トライアルの期限日）まで使う。
     この結果は画面の出し分けに使う。保存先（collected_items・viewed_items・prep_places・prep_place_history・saved_lookups・place_drafts・prep_workspaces・prep_workspace_places）は DB の has_fishgate_access() が同じ条件で守る（#745）。
     条件を足す・外すときは両方を直す */
  const ACCESS_KEY = 'acct_prep_access_v1';
  async function prepAccess() {
    const u = current.user;
    if (!u) return { allowed: false, reason: 'signed_out' };
    const cachedOk = () => {
      const c = readJson(ACCESS_KEY, null);
      if (c && c.uid === u.id && c.allowed && Date.parse(c.until) > Date.now()) return { allowed: true, reason: c.reason, until: c.until, cached: true };
      return null;
    };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return cachedOk() || { allowed: false, reason: 'offline' };
    let res;
    try {
      const [mon, stu, sub, tri] = await Promise.all([monitor.isMonitor(), student.isStudent(), billing.get(), trial.isTrial()]);
      if (mon) {
        const g = await monitor.get().catch(() => null);
        res = { allowed: true, reason: 'monitor', until: g && g.expires_on ? g.expires_on + 'T23:59:59+09:00' : null, subscription: sub };
      } else if (stu) {
        const d = await student.get().catch(() => null);
        res = { allowed: true, reason: 'student', until: d && d.student_until ? d.student_until + 'T23:59:59+09:00' : null };
      } else if (subIsActive(sub)) {
        res = { allowed: true, reason: 'subscription', until: sub.current_period_end || null, subscription: sub };
      } else if (tri) {
        const t = await trial.get().catch(() => null);
        res = { allowed: true, reason: 'trial', until: t && t.expires_on ? t.expires_on + 'T23:59:59+09:00' : null, subscription: sub };
      } else {
        const t = await trial.get().catch(() => undefined);
        res = { allowed: false, reason: 'none', subscription: sub, trial: t === undefined ? 'unavailable' : (t ? 'used' : 'available') };
      }
    } catch (_) {
      return cachedOk() || { allowed: false, reason: 'unknown' };
    }
    if (res.allowed) ls.set(ACCESS_KEY, JSON.stringify({ uid: u.id, allowed: true, reason: res.reason, until: res.until || new Date(Date.now() + 86400e3).toISOString() }));
    else ls.del(ACCESS_KEY);
    return res;
  }

  function ymToDate(ym) {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(ym || '').trim());
    if (!m) { const e = new Error('invalid_ym'); e.code = 'invalid_ym'; throw e; }
    return `${m[1]}-${m[2]}-01`;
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

  /* 書き出す FishGate の持ち物 [記録, 見たもの, 続きから, 保存した探し方, 開いた箇所の履歴, 命題と書き出しの選択, ワークスペース]（#745・#752・#930・#935・#958）。表は利用資格が無いと読めない（RLS）が、書き出しは利用が終わった後もできる
     約束なので、書き出し専用の関数から読む。関数がまだ無い（SQL の実行前）ときは、従来どおり表から読む。
     関数が保存した探し方・履歴・命題を返さないとき（#752・#930・#935 の SQL の実行前）は、表もまだ無いので読みに行かない */
  async function fishgateRecords() {
    const { data, error, status } = await getClient().rpc('export_my_fishgate_records');
    if (!error && data) return [await collected.addPlaces(data.collected), data.viewed, data.prep_places, data.saved_lookups || null, data.prep_place_history || null, data.place_drafts || null, data.prep_workspaces || null];
    if (error && !notDeployed(error, status)) throw error;
    return Promise.all([collected.listAll(), viewed.list(), prepPlaces.get(), savedLookups.list(), prepHistory.list(), placeDrafts.list(), null]);
  }

  /* ───────── 書き出し（#592：自分の持ち物＝枠1・枠2・設定・/pdf の生成履歴のすべて。#692 からハイライトも。機械用の控え（JSON）の中身）
     読み返せる形（.txt・Word）は画面側（app/account/account-export.js）がこの結果から作る。保存した冊子の HTML 自体は /pdf から開く ───────── */
  async function exportData() {
    const u = requireUser();
    const [[items, seen, places, lookups, history, drafts, works], sets, pdfs, stu, hls, pastes] = await Promise.all([fishgateRecords(), settings.listAll(), pdfHistory.list(), student.get(), highlights.list(), pastel.listFull()]);
    const out = {
      format: 'moreskosh-account-export',
      version: 3,
      exported_at: new Date().toISOString(),
      account: { email: u.email },
      collected: items,
      viewed: seen,
      settings: sets,
      pdf_history: pdfs,
      student_declaration: stu,  // #599：申告していなければ null
      highlights: hls,           // #692：ハイライト（記録に昇格していないものも含む。色だけ。聖書本文は含まない）
    };
    /* #740：続きから・最近の備え（箇所と時刻だけ）。保存したものがある利用者だけに入る */
    if (places && (places.last_path || (places.recent || []).length)) out.prep_places = places;
    if (history && history.length) out.prep_place_history = history;   /* #930：開いた箇所とピン留め（箇所と時刻だけ） */
    if (drafts && drafts.length) out.place_drafts = drafts;   /* #935：命題（本人の文）と書き出しの選択（項目の識別子と翻訳の名前だけ）。あるときだけ */
    if (works && works.length) out.prep_workspaces = works;   /* #958：ワークスペース（中の箇所・命題・アウトライン・書き出しの選択）。番号は記録の workspace_id と対応する */
    if (lookups && lookups.length) out.saved_lookups = lookups;   /* #752：保存した探し方（名前と条件）。保存したものがある利用者だけに入る */
    if (pastes && pastes.length) out.pastel = pastes;   /* #831：PasteL で貼った文・箇所・日時・出会った引用。引用の訳文は画面側（app/pastel/pastel-collection.js の expand）が足す */
    return out;
  }

  /* ───────── 退会（その場で全削除・復旧期間なし） ───────── */
  async function deleteAccount() {
    requireUser();
    const files = await listOwnPdfFiles();
    for (let i = 0; i < files.length; i += 100) {
      const { error } = await getClient().storage.from(PDF_BUCKET).remove(files.slice(i, i + 100));
      if (error) throw error;
    }
    const { error } = await getClient().rpc('delete_my_account');
    if (error) throw error;
    try { await getClient().auth.signOut({ scope: 'local' }); } catch (_) { /* 利用者は既に無い */ }
    for (const k of [LAST_USED_KEY, LAST_TOUCH_KEY, SYNC_KEY, TARGET_KEY, EXPIRED_KEY, ACCESS_KEY, HL_CACHE_KEY]) ls.del(k);
    setUser(null);
  }

  function pick(o, keys) { const r = {}; for (const k of keys) if (o && o[k] !== undefined) r[k] = o[k]; return r; }

  window.Account = {
    CONFIG: Object.freeze({ url: CONFIG.url }),
    IDLE_LIMIT_MS,
    init, onChange, user,
    signInWithGoogle, signInWithGoogleToken, signInWithEmail, signOut, returnUrl,
    takeIdleExpiredNotice, takeAuthError,
    getSaveTarget, getSaveTargetSetting, setSaveTarget,
    collected, saveFailText, highlights, viewed, settings, prepPlaces, prepHistory, placeDrafts, prepWorkspaces, savedLookups, pastel, pdfHistory, student, monitor, trial, billing, prepAccess, pdfUnlimited, pdfCredits, redEdition, fishgateHistory,
    linkLocalSetting, notifyLocalChange,
    exportData, deleteAccount,
    _isIdleExpired: isIdleExpired,  // 検証用
  };
})();
