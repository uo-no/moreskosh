/*
 * place-sync.js — 「続きから」と「最近の備え」のアカウント保存（FishGate 段階3c、キュー #740）
 *
 * アカウントに置くのは1人1行（Account.prepPlaces → 表 prep_places）だけで、開くたびに上書きする。分析には使わない。
 *   last   ：最後に開いた箇所のパスと時刻
 *   recent ：自分の訳文のある章と、その訳文を最後に直した時刻（最大5件）。訳文の本文は上げない（端末だけ）。
 *            記録（collected_items）のある箇所はアカウントの記録から分かるので、ここには持たない
 *   cleared：利用者が「消す」を押した時刻。これより前の続きから・最近の備えは出さない（記録と訳文は消さない）
 * 表がまだ無い（SQL の実行前）・つながらないときは、端末内の保存だけで従来どおり動く（静寂）。
 */
(function (root) {
  'use strict';
  const LAST_KEY = 'prep_last_place_v1';          /* #646：端末の最後の箇所（作業台が残す） */
  const LAST_AT_KEY = 'prep_last_place_at_v1';    /* #738 */
  const CLEARED_KEY = 'prep_places_cleared_v1';   /* { uid, at }：この端末で知っている「消した時刻」 */
  const TR_AT_KEY = 'compare_texts_at_v1';        /* { "書.章": 自分の訳文を最後に直した時刻（ミリ秒） } */
  const PATH_RE = /^\/prep\/([1-3]?[a-z]{2,3})\/([0-9]+)(?:-[0-9]+){0,3}$/;
  const RECENT_MAX = 5;

  const read = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const write = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) { /* 静寂 */ } };
  const json = (k) => { try { const v = JSON.parse(read(k) || 'null'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (_) { return {}; } };
  const ms = (iso) => Date.parse(iso || '') || 0;
  const validPath = (p) => typeof p === 'string' && p.length <= 64 && PATH_RE.test(p);
  /* パス → "書.章"（書名コードは大文字） */
  function chapterKey(path) {
    const m = PATH_RE.exec(String(path || ''));
    return m ? `${m[1].toUpperCase()}.${Number(m[2])}` : null;
  }
  const uidOf = (A) => { const u = A && A.user ? A.user() : null; return u ? u.id : null; };

  function clearedLocal(uid) {
    const c = json(CLEARED_KEY);
    return uid && c.uid === uid ? Number(c.at) || 0 : 0;
  }
  function trTimes() { return json(TR_AT_KEY); }
  function markTranslation(key, at) {
    const t = trTimes();
    if (at) t[key] = at; else delete t[key];
    write(TR_AT_KEY, JSON.stringify(t));
  }
  function localLast() {
    const path = read(LAST_KEY);
    return validPath(path) ? { path, at: Number(read(LAST_AT_KEY)) || 0 } : null;
  }
  const cleanRecent = (list) => (Array.isArray(list) ? list : [])
    .filter((x) => x && validPath(x.path) && Number(x.at) > 0)
    .map((x) => ({ path: x.path, at: Number(x.at) }));

  /* 端末と アカウントの行を合わせた「今の状態」。row は null（保存先が無い・読めない）でもよい */
  function view(row, uid) {
    const r = row || {};
    const cleared = Math.max(clearedLocal(uid), ms(r.cleared_at));
    const alive = (x) => !!x && (!cleared || x.at > cleared);
    const remote = validPath(r.last_path) ? { path: r.last_path, at: ms(r.last_at) } : null;
    const lasts = [localLast(), remote].filter(alive);
    lasts.sort((a, b) => b.at - a.at);
    return { last: lasts[0] || null, recent: cleanRecent(r.recent).filter(alive), cleared };
  }

  const getRow = async (A) => (A && A.prepPlaces && uidOf(A) ? A.prepPlaces.get() : null);
  async function load(A) {
    let row = null;
    try { row = await getRow(A); } catch (_) { row = null; }
    return view(row, uidOf(A));
  }

  /* 書き込みは1本ずつ順に（続けて開いたときに、古い読み出しで上書きしない） */
  let chain = Promise.resolve();
  const queue = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p; };

  /* 箇所を開いた／自分の訳文が変わった。
     o.last：{ path, at }（開いた箇所） ／ o.tr：{ path, at, has }（その章の訳文の有無。at が 0 なら、前の時刻を保つ） */
  function save(A, o) {
    return queue(async () => {
      const uid = uidOf(A);
      const row = await getRow(A);
      if (!row) return false;
      const cleared = Math.max(clearedLocal(uid), ms(row.cleared_at));
      let recent = cleanRecent(row.recent).filter((x) => !cleared || x.at > cleared);
      let last = validPath(row.last_path) && ms(row.last_at) > cleared ? { path: row.last_path, at: ms(row.last_at) } : null;
      if (o.last && validPath(o.last.path) && (!last || o.last.at >= last.at)) last = o.last;
      if (o.tr && validPath(o.tr.path)) {
        const key = chapterKey(o.tr.path);
        const prev = recent.find((x) => chapterKey(x.path) === key);
        recent = recent.filter((x) => x !== prev);
        if (o.tr.has) {
          const at = Math.max(Number(o.tr.at) || 0, prev ? prev.at : 0) || Date.now();
          if (!cleared || at > cleared) recent.push({ path: o.tr.path, at });
        }
      }
      recent = recent.sort((a, b) => b.at - a.at).slice(0, RECENT_MAX);
      return A.prepPlaces.put({
        last_path: last ? last.path : null,
        last_at: last ? new Date(last.at).toISOString() : null,
        recent,
        cleared_at: cleared ? new Date(cleared).toISOString() : null,
      });
    }).catch(() => false);
  }

  /* 利用者の「消す」。アカウントの分を先に消し、消せなければ例外（端末の分もそのままにして、知らせる）。
     保存先がまだ無い環境では、端末の分だけを消す。戻り値は「元に戻す」（#768）のための、消す前の控え */
  function clear(A) {
    return queue(async () => {
      const uid = uidOf(A);
      const at = Date.now();
      const row = uid && A.prepPlaces ? await A.prepPlaces.get() : null;
      const before = { uid, at, row, last: read(LAST_KEY), lastAt: read(LAST_AT_KEY), cleared: read(CLEARED_KEY) };
      if (uid && A.prepPlaces) await A.prepPlaces.put({ last_path: null, last_at: null, recent: [], cleared_at: new Date(at).toISOString() });
      write(CLEARED_KEY, JSON.stringify({ uid, at }));
      write(LAST_KEY, null);
      write(LAST_AT_KEY, null);
      return before;
    });
  }
  /* 「消す」を元に戻す。消した後に開いた箇所があれば、それも残す */
  function restore(A, before) {
    return queue(async () => {
      if (!before || uidOf(A) !== before.uid) throw new Error('place-sync: 戻せる控えがありません');
      if (before.row) {
        const cur = (await A.prepPlaces.get()) || {};
        const old = before.row;
        const useCur = cur.last_path && ms(cur.last_at) > ms(old.last_at);
        const by = new Map();
        for (const x of [...cleanRecent(old.recent), ...cleanRecent(cur.recent)]) {
          const k = chapterKey(x.path);
          if (!by.has(k) || by.get(k).at < x.at) by.set(k, x);
        }
        await A.prepPlaces.put({
          last_path: (useCur ? cur.last_path : old.last_path) || null,
          last_at: (useCur ? cur.last_at : old.last_at) || null,
          recent: [...by.values()].sort((a, b) => b.at - a.at).slice(0, RECENT_MAX),
          cleared_at: old.cleared_at || null,
        });
      }
      write(CLEARED_KEY, before.cleared);
      if (!read(LAST_KEY)) { write(LAST_KEY, before.last); write(LAST_AT_KEY, before.lastAt); }
    });
  }

  root.PrepPlaces = { load, save, clear, restore, view, chapterKey, trTimes, markTranslation, RECENT_MAX };
})(window);
