/*
 * pastel-save.js — PasteL のアカウント保存（キュー #831）。window.PastelSave を公開する。画面は持たない（pastel-page.js が描く）。
 *
 * Supabase と account.js は、この端末にログインの情報があるときと、ログインから戻ってきたときだけ読む（未ログインの通信を増やさない）。
 * failed はログイン中なのに読めなかったとき（通信の失敗）。表がまだ無い（SQL の実行前）ときは on も failed も false。
 * on が true になるのは、ログイン中で、保存先の表を実際に読めたときだけ。画面はこれを見て保存の表示・保存・「記録する」を出す。
 * 書き込みは1つずつ順に送る（保存の途中で箇所を直しても、同じ1行に入る）。
 */
(function () {
  'use strict';
  const SESSION_KEY = 'sb-qtybsbykpkdkpbfvxnwa-auth-token';   /* account.js の Supabase の保存キー（fishgate-link.js と同じ） */
  const listeners = [];
  const S = { on: false, failed: false, checking: true, user: null, rows: [], ready: null };
  const emit = () => listeners.forEach((f) => f(S));

  function loadScript(src) {
    return new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = src; s.onload = ok; s.onerror = () => no(new Error(src));
      document.head.appendChild(s);
    });
  }
  function maybeSignedIn() {
    try { if (localStorage.getItem(SESSION_KEY)) return true; } catch (_) { /* 使えない端末は未ログインとして扱う */ }
    return /(^#|&)access_token=/.test(location.hash);
  }

  /* 自分の一覧を読む。表がまだ無い（SQL の実行前）なら保存は出さないまま */
  let turn = 0;
  async function refresh() {
    const t = ++turn, user = S.user;
    let rows = null, failed = false;
    if (user) { try { rows = await window.Account.pastel.list(); } catch (_) { failed = true; } }
    if (t !== turn) return;
    S.checking = false; S.on = !!rows; S.failed = failed; S.rows = rows || [];
    emit();
  }
  async function start() {
    if (!maybeSignedIn()) { S.checking = false; emit(); return; }
    try {
      if (!window.supabase) await loadScript('/assets/vendor/supabase/supabase.js');
      if (!window.Account) await loadScript('/assets/js/account.js');
      const st = await window.Account.init();
      S.user = st.user;
      window.Account.onChange((x) => {
        if ((x.user && x.user.id) === (S.user && S.user.id)) return;
        S.user = x.user; S.on = false; S.failed = false; S.rows = [];
        emit();
        refresh();
      });
    } catch (_) { S.user = null; }
    await refresh();
  }

  /* id はこちらで決める。届いたのに返事だけ失われたとき、もう一度送っても2行にならない
     rec：{ uid, id（保存するまで null）, body, place: { book, chapter, verse, verse_end }, quotes }。戻り値＝保存した行 */
  let queue = Promise.resolve();
  function save(rec) {
    const job = queue.then(async () => {
      if (!S.user || S.user.id !== rec.uid) throw new Error('user changed');
      const data = { ...rec.place, quotes: rec.quotes };
      const P = window.Account.pastel;
      rec.key = rec.key || crypto.randomUUID();
      const add = () => P.add({ ...data, id: rec.key, body: rec.body }).catch((e) => { if (e && e.code === '23505') return P.update(rec.key, data); throw e; });
      const row = rec.id ? await P.update(rec.id, data) : await add();
      rec.id = row.id;
      const i = S.rows.findIndex((x) => x.id === row.id);
      if (i < 0) S.rows.unshift(row); else S.rows[i] = row;
      return row;
    });
    queue = job.catch(() => {});
    return job;
  }

  /* id の1件（省くと自分の分すべて）を消す。保存と同じ順番待ちに並べ、書き込み中の1件が消した後に戻らないようにする */
  function remove(id) {
    const job = queue.then(async () => {
      if (!S.user) throw new Error('signed out');
      if (id) await window.Account.pastel.remove(id); else await window.Account.pastel.removeAll();
      S.rows = id ? S.rows.filter((x) => x.id !== id) : [];
    });
    queue = job.catch(() => {});
    return job;
  }

  window.PastelSave = {
    state: S, save, remove, refresh,
    onChange(f) { listeners.push(f); },
    start() { S.ready = S.ready || start(); return S.ready; },
  };
})();
