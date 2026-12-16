/**
 * highlight-sync.js — ハイライトの端末保存とアカウント保存をつなぐ（キュー #692・FishGate Phase A A2）。window.HighlightSync を公開する。
 *
 * 決定（本人 2026-12-16）：ハイライトはアカウントに保存する（メモと同じ扱い）。未登録の間は端末（app-storage.js の app_user_data.highlights）に置き、
 *   ログイン時に取り込む。取り込んだ後も端末の線は消さずに控えとして残し、取り込み済みの印（importedFor）で二度取り込まない。
 *   置き場所は記録（collected_items）とは別の表 highlights（Account.highlights）。色だけを運ぶ（色の意味づけ＝ラベルは持たない）。
 *
 * 1. 取り込み（importLocal）：ログインしている画面（読書モード・FishGate・/account）で、まだ取り込んでいない端末の線を取り込む。
 *    - 対象の検証：線の指す節・語が本文データ（/bible_data/{nt|lxx}/<書>/<章>.json）にあるかを確かめ、語単位なら語の表層形（surface）を添える
 *      （トークン位置がデータの更新でずれたときの照合の材料）。見つからない線は取り込まず、件数を出して端末に残す（黙って落とさない）。
 *      本文データを読めなかった線は、今回は取り込まず次の機会にもう一度試す。
 *    - 重複：同じ対象（書・章・節・トークン位置）・同じ色＝同じ線とみなし、作らない。同じ対象で色が違えば、後に付けた方（端末の updatedAt と
 *      アカウントの updated_at を比べる）の色を残す（後勝ち）。
 *    - 取り込んだ件数・重複で省いた件数などを1回だけ文にして返す（画面が知らせる）。何も無ければ null（黙って取り込まない＝取り込んだときは必ず知らせる）。
 *    - 2つの画面で同時に動かないよう、端末に短い鍵（hl_import_lock_v1）を置く。
 * 2. 読書モードの線の置き場所（App.highlights）：ログイン中はアカウントの線を表示・編集する（引く・消す・色替えはアカウントへ保存）。
 *    未登録（この端末にログインの情報が無い）なら従来どおり端末（App.storage）。読書モードの見た目・操作は変えない。
 *    - アカウントの読み込みは、ログインの情報があるときだけ supabase.js と account.js を後から読み込んで行う（未登録の読書の重さは変えない）。
 *    - 前回読み込んだアカウントの線を端末に写しておき（hl_account_cache_v1。ログアウトで消す）、起動直後はそれを出す（線が消えて見えない）。
 *    - 書き込みは画面に先に反映し、保存できなければ元に戻して知らせる（成功したことにしない）。読み込み中は書き込みを受け付けずに知らせる。
 * DOM には触れない（知らせは onNotice で画面へ渡す）。純粋な部分（planImport など）は Node から検証できる（tests/verify-highlight-sync.cjs）。
 */
(function (root) {
  'use strict';

  const SESSION_KEY = 'sb-qtybsbykpkdkpbfvxnwa-auth-token';   /* account.js の Supabase の保存キー（ログインの情報） */
  const CACHE_KEY = 'hl_account_cache_v1';                      /* { uid, items }：前回読み込んだアカウントの線（読書モードの起動直後の表示用） */
  const LOCK_KEY = 'hl_import_lock_v1';
  const LOCK_MS = 60 * 1000;
  const COLORS = ['yellow', 'blue', 'green', 'red'];
  const NT_BOOKS = ['MAT', 'MRK', 'LUK', 'JHN', 'ACT', 'ROM', '1CO', '2CO', 'GAL', 'EPH', 'PHP', 'COL', '1TH', '2TH', '1TI', '2TI', 'TIT', 'PHM', 'HEB', 'JAS', '1PE', '2PE', '1JN', '2JN', '3JN', 'JUD', 'REV'];
  const SURFACE_MAX = 400;

  const ls = {
    get(k) { try { return root.localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { root.localStorage.setItem(k, v); return true; } catch (_) { return false; } },
    del(k) { try { root.localStorage.removeItem(k); } catch (_) { /* noop */ } },
  };

  /* ───────── 純粋な部分 ───────── */
  const numOrNull = (v) => (v == null || v === '' ? null : Number(v));
  /* 対象の鍵（端末の形 tokenStart・アカウントの形 token_start のどちらでも） */
  function keyOf(h) {
    const ts = numOrNull(h.tokenStart !== undefined ? h.tokenStart : h.token_start);
    const te = numOrNull(h.tokenEnd !== undefined ? h.tokenEnd : h.token_end);
    return [String(h.book), Number(h.chapter), Number(h.verse), ts == null ? '' : ts, te == null ? '' : te].join('|');
  }
  const ms = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : 0; };
  /* アカウントの行 → 読書モードの形（App.storage と同じ名前）＋ id・surface・昇格の印 */
  function fromRow(r) {
    return {
      id: r.id,
      book: String(r.book), chapter: Number(r.chapter), verse: Number(r.verse),
      tokenStart: numOrNull(r.token_start), tokenEnd: numOrNull(r.token_end),
      color: COLORS.includes(r.color) ? r.color : 'yellow',
      surface: r.surface || null,
      promotedItemId: r.promoted_item_id || null,
      createdAt: ms(r.created_at) || Date.now(),
      updatedAt: ms(r.updated_at) || ms(r.created_at) || Date.now(),
    };
  }
  function toRow(h, surface) {
    const ts = numOrNull(h.tokenStart);
    const te = numOrNull(h.tokenEnd);
    return {
      book: String(h.book), chapter: Number(h.chapter), verse: Number(h.verse),
      token_start: ts, token_end: ts == null ? null : (te == null ? ts : te),
      color: COLORS.includes(h.color) ? h.color : 'yellow',
      surface: ts == null ? null : (surface ? String(surface).slice(0, SURFACE_MAX) : null),
    };
  }
  const tokenIndexOf = (t) => {
    if (t && t.tokenIndex != null && t.tokenIndex !== '') return Number(t.tokenIndex);
    const m = /!(\d+)$/.exec(String((t && t.ref) || ''));
    return m ? Number(m[1]) : NaN;
  };
  /* 本文データ（章のトークン列）で線の対象を確かめる。
     → { ok:true, surface } ／ { ok:false }（節・語が無い） ／ null（本文データが無い＝確かめられない） */
  function verifyOne(tokens, h) {
    if (!Array.isArray(tokens)) return null;
    const vs = tokens.filter((t) => Number(t.verse != null ? t.verse : (/:(\d+)!/.exec(String(t.ref || '')) || [])[1]) === Number(h.verse));
    if (!vs.length) return { ok: false };
    const ts = numOrNull(h.tokenStart);
    if (ts == null) return { ok: true, surface: null };
    const te = numOrNull(h.tokenEnd) == null ? ts : Number(h.tokenEnd);
    const words = [];
    for (let i = ts; i <= te; i++) {
      const t = vs.find((x) => tokenIndexOf(x) === i);
      if (!t) return { ok: false };
      words.push(String(t.text || t.normalized || ''));
    }
    return { ok: true, surface: words.join(' ').slice(0, SURFACE_MAX) };
  }
  /*
   * 取り込みの計画（通信しない）。local：端末の線（App.storage.getHighlights()）、rows：アカウントの行、uid：利用者、
   * verdicts：Map（keyOf → verifyOne の結果）。
   * → { inserts:[行], recolors:[{ id, color }], dupes, done:[端末の線＝取り込み済みにする], invalid:[端末の線], deferred:[端末の線] }
   */
  function planImport(local, rows, uid, verdicts) {
    const acct = new Map((rows || []).map((r) => [keyOf(r), r]));
    const out = { inserts: [], recolors: [], dupes: 0, done: [], invalid: [], deferred: [] };
    const seen = new Set();
    for (const h of local || []) {
      if (!h || (Array.isArray(h.importedFor) && h.importedFor.includes(uid))) continue;
      const k = keyOf(h);
      if (seen.has(k)) continue;
      seen.add(k);
      const v = verdicts ? verdicts.get(k) : null;
      if (v == null) { out.deferred.push(h); continue; }
      if (!v.ok) { out.invalid.push(h); continue; }
      const a = acct.get(k);
      if (!a) out.inserts.push(toRow(h, v.surface));
      else if (a.color === h.color) out.dupes++;
      else if (Number(h.updatedAt || h.createdAt || 0) > ms(a.updated_at)) out.recolors.push({ id: a.id, color: h.color });
      else out.dupes++;
      out.done.push(h);
    }
    return out;
  }
  /* 取り込みの結果を1回だけ知らせる文。知らせることが無ければ null */
  function importMessage(r) {
    if (!r) return null;
    const { inserted = 0, dupes = 0, recolored = 0, invalid = 0, deferred = 0 } = r;
    if (!inserted && !dupes && !recolored && !invalid && !deferred) return null;
    let s = `この端末のハイライトを、アカウントに${inserted}件取り込みました（重複していた${dupes}件は省きました）。`;
    if (recolored) s += `色が違っていた${recolored}件は、後から付けた方の色にしました。`;
    if (invalid) s += `本文のデータに見つからなかった${invalid}件は取り込まず、この端末に残しました。`;
    if (deferred) s += `${deferred}件は確かめられなかったため、次に開いたときにもう一度取り込みます。`;
    return s;
  }
  /* 並び：書（新約・旧約の書の並び。SB_BOOKS があれば）→ 章 → 節 → 節単位を先・語の位置順 */
  function sortList(list, bookOrder) {
    const ord = (b) => (bookOrder && b in bookOrder ? bookOrder[b] : 1e6);
    return list.slice().sort((a, b) => ord(a.book) - ord(b.book) || String(a.book).localeCompare(String(b.book))
      || a.chapter - b.chapter || a.verse - b.verse
      || (a.tokenStart == null ? 0 : a.tokenStart) - (b.tokenStart == null ? 0 : b.tokenStart));
  }

  /* ───────── 通信を伴う部分 ───────── */
  function storedUserId() {
    try {
      const s = JSON.parse(ls.get(SESSION_KEY) || 'null');
      return s && s.user && s.user.id && s.refresh_token ? String(s.user.id) : null;
    } catch (_) { return null; }
  }
  const _chapters = new Map();
  function fetchChapter(book, ch) {
    const k = `${book}/${ch}`;
    if (!_chapters.has(k)) {
      const dir = NT_BOOKS.includes(book) ? 'nt' : 'lxx';
      _chapters.set(k, fetch(`/bible_data/${dir}/${encodeURIComponent(book)}/${encodeURIComponent(ch)}.json`)
        .then((r) => (r.ok ? r.json() : (r.status === 404 ? [] : null)))
        .catch(() => null)
        .then((d) => { if (d == null) _chapters.delete(k); return d; }));
    }
    return _chapters.get(k);
  }
  /* list の各線を本文データで確かめる → Map（keyOf → 結果） */
  async function verifyAll(list) {
    const byCh = new Map();
    for (const h of list) { const k = `${h.book}/${h.chapter}`; if (!byCh.has(k)) byCh.set(k, []); byCh.get(k).push(h); }
    const out = new Map();
    await Promise.all([...byCh.values()].map(async (hs) => {
      const toks = await fetchChapter(hs[0].book, hs[0].chapter);
      for (const h of hs) out.set(keyOf(h), verifyOne(toks, h));
    }));
    return out;
  }
  function takeLock() {
    const now = Date.now();
    const v = Number(ls.get(LOCK_KEY));
    if (Number.isFinite(v) && v > 0 && now - v < LOCK_MS) return false;
    ls.set(LOCK_KEY, String(now));
    return true;
  }
  function saveCache(uid, items) {
    if (!uid) return;
    ls.set(CACHE_KEY, JSON.stringify({ uid, items: items.map((h) => Object.assign({}, h)) }));
  }
  function readCache(uid) {
    try {
      const c = JSON.parse(ls.get(CACHE_KEY) || 'null');
      return c && c.uid === uid && Array.isArray(c.items) ? c.items : null;
    } catch (_) { return null; }
  }
  function clearCache() { ls.del(CACHE_KEY); }

  /*
   * 端末の線のうち、まだこの利用者に取り込んでいないものを取り込む。A＝window.Account（ログイン中）。
   * → { rows（取り込みの後のアカウントの行。取り込むものが無ければ null）, result, message, error }
   */
  async function importLocal(A) {
    const u = A && A.user && A.user();
    const storage = root.App && root.App.storage;
    if (!u || !storage || !A.highlights) return { rows: null, result: null, message: null };
    const local = storage.getHighlights().filter((h) => !(Array.isArray(h.importedFor) && h.importedFor.includes(u.id)));
    if (!local.length) return { rows: null, result: null, message: null };
    if (!takeLock()) return { rows: null, result: null, message: null, busy: true };
    try {
      const rows = await A.highlights.list();
      const plan = planImport(local, rows, u.id, await verifyAll(local));
      const made = plan.inserts.length ? await A.highlights.insertMissing(plan.inserts) : [];
      for (const r of plan.recolors) await A.highlights.setColor(r.id, r.color);
      storage.markHighlightsImported(plan.done, u.id, false);
      storage.markHighlightsImported(plan.invalid, u.id, true);
      const result = {
        inserted: made.length,
        dupes: plan.dupes + Math.max(0, plan.inserts.length - made.length),   /* 同時に別の画面が入れた分は重複として数える */
        recolored: plan.recolors.length,
        invalid: plan.invalid.length,
        deferred: plan.deferred.length,
      };
      const fresh = await A.highlights.list();
      saveCache(u.id, fresh.map(fromRow));
      return { rows: fresh, result, message: importMessage(result) };
    } catch (e) {
      return { rows: null, result: null, message: null, error: true };
    } finally {
      ls.del(LOCK_KEY);
    }
  }
  async function listAccount(A) {
    const rows = await A.highlights.list();
    const items = rows.map(fromRow);
    if (A.user()) saveCache(A.user().id, items);
    return items;
  }

  /* ───────── 読書モードの線の置き場所（App.highlights） ───────── */
  const R = { mode: 'device', state: 'idle', uid: null, items: null, listeners: new Set(), noticeFns: new Set(), q: Promise.resolve() };
  function emit() { for (const fn of R.listeners) { try { fn(status()); } catch (_) { /* noop */ } } }
  function notice(text, kind) { for (const fn of R.noticeFns) { try { fn(text, kind || 'info'); } catch (_) { /* noop */ } } }
  function status() { return { mode: R.mode, state: R.state, cached: R.mode === 'account' && !!R.items }; }
  const device = () => root.App && root.App.storage;
  const copy = (h) => Object.assign({}, h);
  function getHighlights() {
    if (R.mode === 'account' && R.items) return R.items.map(copy);
    const d = device();
    return d ? d.getHighlights() : [];
  }
  /* アカウントの線を書き換えられるか。読めていないときは理由を知らせて false */
  function accountWritable() {
    if (R.items && R.state !== 'loading') return true;
    notice(R.state === 'error'
      ? T('hl.acctUnavailable', 'アカウントのハイライトを読み込めていないため、保存できません。接続を確かめてください。')
      : T('hl.acctWait', 'アカウントのハイライトを読み込んでいます。読み込みが終わってから、もう一度お試しください。'), 'error');
    return false;
  }
  function T(key, fb) { return typeof root.T === 'function' ? root.T(key, fb) : fb; }
  /* 書き込み：画面に先に反映 → 順に送る → 失敗したらその対象を元に戻して知らせる */
  function write(k, next, send) {
    const i = R.items.findIndex((x) => keyOf(x) === k);
    const prev = i >= 0 ? copy(R.items[i]) : null;
    if (next) { if (i >= 0) R.items[i] = next; else R.items.unshift(next); } else if (i >= 0) R.items.splice(i, 1);
    saveCache(R.uid, R.items);
    emit();
    R.q = R.q.then(send).then((row) => {
      if (row && R.items) { const j = R.items.findIndex((x) => keyOf(x) === k); if (j >= 0) R.items[j] = fromRow(row); saveCache(R.uid, R.items); }
    }, () => {
      if (!R.items) return;
      const j = R.items.findIndex((x) => keyOf(x) === k);
      if (prev) { if (j >= 0) R.items[j] = prev; else R.items.push(prev); } else if (j >= 0) R.items.splice(j, 1);
      saveCache(R.uid, R.items);
      emit();
      notice(T('hl.saveFailed', 'ハイライトをアカウントに保存できませんでした（元に戻しました）。接続を確かめて、もう一度お試しください。'), 'error');
    });
    return true;
  }
  function addHighlight(h) {
    if (R.mode !== 'account') return device() ? device().addHighlight(h) : false;
    if (!accountWritable() || !h) return false;
    const now = Date.now();
    const item = { id: null, book: String(h.book), chapter: Number(h.chapter), verse: Number(h.verse), tokenStart: numOrNull(h.tokenStart), tokenEnd: numOrNull(h.tokenStart) == null ? null : numOrNull(h.tokenEnd == null ? h.tokenStart : h.tokenEnd), color: COLORS.includes(h.color) ? h.color : 'yellow', surface: null, promotedItemId: null, createdAt: now, updatedAt: now };
    const A = root.Account;
    return write(keyOf(item), item, async () => {
      const v = (await verifyAll([item])).get(keyOf(item));
      return A.highlights.put(toRow(item, v && v.ok ? v.surface : null));
    });
  }
  function updateHighlightColor(h, color) {
    if (R.mode !== 'account') return device() ? device().updateHighlightColor(h, color) : false;
    if (!accountWritable() || !COLORS.includes(color)) return false;
    const k = keyOf(h);
    const cur = R.items.find((x) => keyOf(x) === k);
    if (!cur) return false;
    const next = Object.assign(copy(cur), { color, updatedAt: Date.now() });
    const A = root.Account;
    return write(k, next, () => A.highlights.put(toRow(next, next.surface)));
  }
  function removeHighlight(h) {
    if (R.mode !== 'account') return device() ? device().removeHighlight(h) : false;
    if (!accountWritable()) return false;
    const k = keyOf(h);
    const row = toRow(h);
    const A = root.Account;
    return write(k, null, () => A.highlights.remove(row).then(() => null));
  }
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.async = false;
      s.onload = () => resolve(); s.onerror = () => reject(new Error('load ' + src));
      document.head.appendChild(s);
    });
  }
  async function ensureAccount() {
    if (root.Account) return root.Account;
    if (!root.supabase) await loadScript('/assets/vendor/supabase/supabase.js');
    await loadScript('/assets/js/account.js');
    return root.Account;
  }
  /* アカウントの線を読み直す（画面に戻ったとき＝別の端末での変更を拾う） */
  async function refresh() {
    const A = root.Account;
    if (R.mode !== 'account' || !A || !A.user()) return;
    try {
      await R.q;
      const items = await listAccount(A);
      R.items = items; R.state = 'ready';
      emit();
    } catch (_) { /* 読み直せなくても今の表示で続ける */ }
  }
  /* 読書モードの起動（highlight.js が1回呼ぶ） */
  let started = null;
  function startReader() {
    if (started) return started;
    started = (async () => {
      const uid = storedUserId();
      if (!uid) { clearCache(); R.mode = 'device'; R.state = 'idle'; emit(); return status(); }
      R.mode = 'account'; R.uid = uid;
      R.items = readCache(uid);
      R.state = R.items ? 'syncing' : 'loading';
      emit();
      let A;
      try { A = await ensureAccount(); await A.init(); } catch (_) { R.state = 'error'; emit(); return status(); }
      const u = A.user();
      if (!u) { clearCache(); R.mode = 'device'; R.items = null; R.uid = null; R.state = 'idle'; emit(); return status(); }
      if (u.id !== uid) { R.uid = u.id; R.items = readCache(u.id); }
      try {
        if (device() && device().getHighlights().some((h) => !(h.importedFor || []).includes(u.id))) { R.state = R.items ? 'syncing' : 'importing'; emit(); }
        const imp = await importLocal(A);
        const items = imp.rows ? imp.rows.map(fromRow) : await listAccount(A);
        R.items = items; R.state = 'ready';
        emit();
        if (imp.message) notice(imp.message, 'import');
        if (imp.error) notice(T('hl.importFailed', 'この端末のハイライトを、アカウントへ取り込めませんでした。次に開いたときにもう一度試します。'), 'error');
      } catch (_) {
        R.state = 'error';
        emit();
      }
      A.onChange((st) => {
        if (st.user || R.mode !== 'account') return;
        /* この画面でログアウトした：端末の線（控え）に戻る */
        clearCache(); R.mode = 'device'; R.items = null; R.uid = null; R.state = 'idle'; emit();
      });
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
      return status();
    })();
    return started;
  }

  const api = {
    SESSION_KEY, CACHE_KEY, COLORS, NT_BOOKS,
    keyOf, fromRow, toRow, verifyOne, planImport, importMessage, sortList,
    storedUserId, verifyAll, importLocal, listAccount, saveCache, clearCache,
    startReader, status,
    onChange(fn) { R.listeners.add(fn); return () => R.listeners.delete(fn); },
    onNotice(fn) { R.noticeFns.add(fn); return () => R.noticeFns.delete(fn); },
  };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.HighlightSync = api;
  /* 読書モードの線の置き場所。App.storage と同じ名前の4つ（highlight.js・mobile-verse-view.js が使う） */
  root.App = root.App || {};
  if (!root.App.highlights) root.App.highlights = { getHighlights, addHighlight, removeHighlight, updateHighlightColor, status };
})(typeof window !== 'undefined' ? window : globalThis);
