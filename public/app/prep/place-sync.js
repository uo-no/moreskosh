/*
 * place-sync.js — 「続きから」と「最近の備え」のアカウント保存（FishGate 段階3c、キュー #740）
 *
 * アカウントに置くのは1人1行（Account.prepPlaces → 表 prep_places）だけで、開くたびに上書きする。分析には使わない。
 *   last   ：最後に開いた箇所のパスと時刻
 *   recent ：自分の訳文のある章と、その訳文を最後に直した時刻（最大5件）。訳文の本文は上げない（端末だけ）。
 *            記録（collected_items）のある箇所はアカウントの記録から分かるので、ここには持たない
 *   cleared：利用者が「消す」を押した時刻。これより前の続きから・最近の備えは出さない（記録と訳文は消さない）
 * もう1つ、箇所ごとに1行の「開いた箇所の履歴とピン留め」（#930。Account.prepHistory → 表 prep_place_history。件数の上限なし）を下の history で扱う。
 * 表がまだ無い（SQL の実行前）・つながらないときは、端末内の保存だけで従来どおり動く（静寂）。
 */
(function (root) {
  'use strict';
  const LAST_KEY = 'prep_last_place_v1';          /* #646：端末の最後の箇所（作業台が残す） */
  const LAST_AT_KEY = 'prep_last_place_at_v1';    /* #738 */
  const CLEARED_KEY = 'prep_places_cleared_v1';   /* { uid, at }：この端末で知っている「消した時刻」 */
  const TR_AT_KEY = 'compare_texts_at_v1';        /* { "書.章": 自分の訳文を最後に直した時刻（ミリ秒） } */
  /* #952：画面の URL は /prep/DEU/2/24-37。アカウントの表（prep_places・prep_place_history。DB の check 制約あり）には
     これまでの形 /prep/deu/2-24-37 のまま置き（SQL の変更なし・行が二重にならない）、ここで出し入れのときに読み替える。
     受け取るのはどちらの形でもよい。画面へ返すのは今の形だけ */
  const PATH_RE = /^\/prep\/([1-3]?[A-Za-z]{2,3})\/(?:([0-9]+(?:-[0-9]+){0,3})|([0-9]+)\/([0-9]+(?:-[0-9]+){0,2}))$/;
  function parts(path) {
    const m = PATH_RE.exec(String(path || ''));
    if (!m) return null;
    let n = (m[2] || `${m[3]}-${m[4]}`).split('-').map(Number);
    if (n.length === 4 && n[2] === n[0]) n = [n[0], n[1], n[3]];
    if (n.length === 3 && n[1] === n[2]) n = [n[0], n[1]];
    return { code: m[1], n };
  }
  function storePath(path) {
    const p = parts(path);
    return p ? `/prep/${p.code.toLowerCase()}/${p.n.join('-')}` : '';
  }
  function urlPath(path) {
    const p = parts(path);
    if (!p) return '';
    const [ch, ...rest] = p.n;
    return `/prep/${p.code.toUpperCase()}/${ch}${rest.length ? '/' + rest.join('-') : ''}`;
  }
  const RECENT_MAX = 5;

  const read = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const write = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) { /* 静寂 */ } };
  const json = (k) => { try { const v = JSON.parse(read(k) || 'null'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (_) { return {}; } };
  const ms = (iso) => Date.parse(iso || '') || 0;
  const validPath = (p) => typeof p === 'string' && p.length <= 64 && !!parts(p);
  /* パス → "書.章"（書名コードは大文字） */
  function chapterKey(path) {
    const p = parts(path);
    return p ? `${p.code.toUpperCase()}.${p.n[0]}` : null;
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
    const out = (x) => ({ path: urlPath(x.path), at: x.at });
    return { last: lasts[0] ? out(lasts[0]) : null, recent: cleanRecent(r.recent).filter(alive).map(out), cleared };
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
      if (o.last && validPath(o.last.path) && (!last || o.last.at >= last.at)) last = { path: storePath(o.last.path), at: o.last.at };
      if (o.tr && validPath(o.tr.path)) {
        const key = chapterKey(o.tr.path);
        const prev = recent.find((x) => chapterKey(x.path) === key);
        recent = recent.filter((x) => x !== prev);
        if (o.tr.has) {
          const at = Math.max(Number(o.tr.at) || 0, prev ? prev.at : 0) || Date.now();
          if (!cleared || at > cleared) recent.push({ path: storePath(o.tr.path), at });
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

  /* ───────── 開いた箇所の履歴とピン留め（#930） ─────────
     出すのは PC の左の面と、ホーム（/prep/home）の「以前のワークスペース」（#950。ピン留めの操作はスマホ幅）。開いたことの保存は、どの幅でもする（別の端末でも同じ履歴になる）。端末には保存しない。
     rows：アカウントから読んだ行（path → { path, opened, pinned }、時刻はミリ秒。pinned 0＝なし）。
     ops ：まだアカウントに届いていない変更。画面には rows に ops を重ねたものを出す（読み直しと行き違っても、押した結果が消えない）。
     state：''＝読んでいない｜'ready'｜'none'＝表が無い（以後この画面では何もしない）｜'error'＝読めなかった（次の機会に読み直す） */
  const HOLD_MS = 4000;
  const H = { uid: null, state: '', at: 0, rows: new Map(), ops: [], chain: Promise.resolve(), cb: null };
  function hUser(A) {
    const uid = A && A.prepHistory ? uidOf(A) : null;
    if (uid !== H.uid) { H.ops.forEach((o) => clearTimeout(o.timer)); Object.assign(H, { uid, state: '', at: 0, rows: new Map(), ops: [] }); }
    return uid;
  }
  const hEmit = () => { if (H.cb) H.cb(); };
  function hMerge(map, o) {
    const r = map.get(o.path) || { path: o.path, opened: 0, pinned: 0 };
    map.set(o.path, { path: o.path, opened: Math.max(r.opened, o.opened || 0), pinned: o.pinned === undefined ? r.pinned : o.pinned });
  }
  /* アカウントへは1本ずつ順に。終わったら ops から外し、rows に移す（keep：失敗しても、この画面の間は残す） */
  function hSend(A, o, row, keep) {
    const uid = H.uid;
    const p = H.chain.then(async () => {
      if (uid !== H.uid || H.state === 'none' || !H.ops.includes(o)) return false;
      let ok = false, err = null;
      try { ok = await A.prepHistory.put([Object.assign({}, row, { path: storePath(row.path) })]); } catch (e) { err = e; }
      if (uid !== H.uid) return false;
      H.ops = H.ops.filter((x) => x !== o);
      if (ok || (err && keep)) hMerge(H.rows, o);
      if (!ok && !err) H.state = 'none';
      hEmit();
      if (err && !keep) throw err;
      return ok;
    });
    H.chain = p.catch(() => {});
    return p;
  }
  /* 日付の区切り：今日・昨日・過去7日間・過去30日間、それより前は月ごと（この端末の暦日） */
  function dayGroup(at, now) {
    const day = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
    const n = Math.round((day(now) - day(at)) / 86400000);
    if (n <= 0) return '今日';
    if (n === 1) return '昨日';
    if (n <= 7) return '過去7日間';
    if (n <= 30) return '過去30日間';
    const d = new Date(at);
    return `${d.getFullYear()}年${d.getMonth() + 1}月`;
  }
  const history = {
    /* 一覧の分け方（PC の左の面とスマホのホームで同じ。#938）：ピン留め済みと、日付の区切りごとの残り。rows は view() の並びのまま */
    sections(rows, now) {
      const days = [];
      rows.filter((r) => !r.pinned).forEach((r) => {
        const d = dayGroup(r.opened, now);
        if (!days.length || days[days.length - 1].label !== d) days.push({ label: d, rows: [] });
        days[days.length - 1].rows.push(r);
      });
      return { pins: rows.filter((r) => r.pinned), days };
    },
    onChange(cb) { H.cb = cb; },
    /* 出す行（新しい順）。null＝出せない（読んでいない・表が無い） */
    view(A) {
      if (!hUser(A) || H.state !== 'ready') return null;
      const m = new Map(H.rows);
      H.ops.forEach((o) => hMerge(m, o));
      return [...m.values()].sort((a, b) => b.opened - a.opened || (a.path < b.path ? -1 : 1));
    },
    state(A) { return hUser(A) ? H.state : 'none'; },
    /* maxAge：前に読んでからこのミリ秒を過ぎていれば読み直す（省くと、まだ読めていないときだけ） */
    load(A, maxAge) {
      const uid = hUser(A);
      if (!uid || H.state === 'none' || H.loading || (H.state === 'ready' && !(maxAge != null && Date.now() - H.at > maxAge))) return Promise.resolve();
      H.loading = true;
      const p = H.chain.then(async () => {
        let list = null, err = false;
        try { list = await A.prepHistory.list(); } catch (_) { err = true; }
        H.loading = false;
        if (uid !== H.uid) return;
        if (err) { if (H.state !== 'ready') H.state = 'error'; } else if (!list) H.state = 'none';
        else {
          H.rows = new Map();
          list.filter((r) => r && validPath(r.path)).forEach((r) => hMerge(H.rows, { path: urlPath(r.path), opened: ms(r.opened_at), pinned: ms(r.pinned_at) }));
          H.state = 'ready'; H.at = Date.now();
        }
        hEmit();
      });
      H.chain = p.catch(() => {});
      return p;
    },
    /* 箇所を開いた。hold：書・章・節を1つずつ選んでいる途中かもしれないので、少し置いてから残す（置いている間に次の箇所を開いたら残さない） */
    open(A, path, hold) {
      if (!hUser(A) || H.state === 'none' || !validPath(path)) return;
      path = urlPath(path);
      const held = H.ops.find((x) => x.timer);
      if (held) { clearTimeout(held.timer); H.ops = H.ops.filter((x) => x !== held); }
      const o = { path, opened: Date.now() };
      H.ops.push(o);
      const send = () => { clearTimeout(o.timer); o.timer = 0; o.send = null; hSend(A, o, { path, opened_at: new Date(o.opened).toISOString() }, true); };
      if (hold) { o.send = send; o.timer = setTimeout(send, HOLD_MS); } else send();
      hEmit();
    },
    /* ピン留めする・外す。アカウントに残せなければ元に戻して例外 */
    pin(A, path, on) {
      const r = (history.view(A) || []).find((x) => x.path === path);
      if (!r) return Promise.resolve(false);
      const o = { path, opened: r.opened, pinned: on ? Date.now() : 0 };
      H.ops.push(o);
      const p = hSend(A, o, { path, pinned_at: on ? new Date(o.pinned).toISOString() : null }, false);
      hEmit();
      return p;
    },
  };

  /* 置いている間に画面を離れるときは、すぐ残す */
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') H.ops.forEach((o) => { if (o.send) o.send(); }); });

  /* #958：「消す」で消すワークスペース＝開いただけのもの（ピン留めなし・箇所1つ・命題なし・アウトラインなし・書き出しの選択なし・記録なし）。
     ほかのワークスペースは消さず、一覧（続きから・以前のワークスペース）から隠すだけ（消した時刻より前に開いたきりのものを出さない。workspace-store.js） */
  async function emptyWorkspaces(A, uid) {
    if (!uid || !A.prepWorkspaces) return [];
    const list = await A.prepWorkspaces.list();
    const cand = (list || []).filter((w) => !w.pinned_at && !w.proposition && !w.outline && (w.prep_workspace_places || []).length < 2);
    if (!cand.length) return [];
    const used = await A.prepWorkspaces.used();
    return cand.filter((w) => !used.has(w.id));
  }
  async function putWorkspaces(A, list) {
    for (const w of list || []) {
      await A.prepWorkspaces.put(Object.assign({ id: w.id, last_path: w.last_path, opened_at: w.opened_at }, w.hidden_at ? { hidden_at: w.hidden_at } : null));   /* #965：非表示のまま戻す */
      for (const p of w.prep_workspace_places || []) await A.prepWorkspaces.putPlace(w.id, p.path, { added_at: p.added_at });
    }
  }

  /* 利用者の「消す」。アカウントの分を先に消し、消せなければ例外（端末の分もそのままにして、知らせる）。
     #930：開いた箇所の履歴も消す（ピン留めした箇所は、利用者が選んで残したものなので消さない）。
     保存先がまだ無い環境では、端末の分だけを消す。戻り値は「元に戻す」（#768）のための、消す前の控え */
  function clear(A) {
    return queue(async () => {
      const uid = uidOf(A);
      const at = Date.now();
      const row = uid && A.prepPlaces ? await A.prepPlaces.get() : null;
      const hist = uid && A.prepHistory ? await A.prepHistory.list() : null;
      const works = await emptyWorkspaces(A, uid);
      const before = { uid, at, row, works, history: (hist || []).filter((r) => !r.pinned_at), last: read(LAST_KEY), lastAt: read(LAST_AT_KEY), cleared: read(CLEARED_KEY) };
      if (uid && A.prepPlaces) await A.prepPlaces.put({ last_path: null, last_at: null, recent: [], cleared_at: new Date(at).toISOString() });
      if (before.history.length || works.length) {
        try {
          if (works.length) await A.prepWorkspaces.remove(works.map((w) => w.id));
          if (before.history.length) await A.prepHistory.clearUnpinned();
        } catch (e) {
          await putWorkspaces(A, works).catch(() => {});
          if (row) await A.prepPlaces.put({ last_path: row.last_path || null, last_at: row.last_at || null, recent: cleanRecent(row.recent), cleared_at: row.cleared_at || null }).catch(() => {});
          throw e;
        }
      }
      write(CLEARED_KEY, JSON.stringify({ uid, at }));
      if (root.PrepWorkspaces) root.PrepWorkspaces.reset();
      write(LAST_KEY, null);
      write(LAST_AT_KEY, null);
      return before;
    });
  }
  /* 「消す」を元に戻す。消した後に開いた箇所があれば、それも残す */
  function restore(A, before) {
    return queue(async () => {
      if (!before || uidOf(A) !== before.uid) throw new Error('place-sync: 戻せる控えがありません');
      await putWorkspaces(A, before.works);
      if (before.history.length) {
        /* 消した後に開き直した箇所は、新しい時刻のまま */
        const now = new Set(((await A.prepHistory.list()) || []).map((r) => r.path));
        await A.prepHistory.put(before.history.filter((r) => !now.has(r.path)).map((r) => ({ path: r.path, opened_at: r.opened_at })));
      }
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
      if (root.PrepWorkspaces) root.PrepWorkspaces.reset();
      if (!read(LAST_KEY)) { write(LAST_KEY, before.last); write(LAST_AT_KEY, before.lastAt); }
    });
  }

  /* 「消す」を押した時刻（ミリ秒。#958：ワークスペースの一覧も、これより前に開いたきりのものを出さない） */
  async function clearedAt(A) {
    const row = await getRow(A).catch(() => null);
    return Math.max(clearedLocal(uidOf(A)), ms(row && row.cleared_at));
  }

  root.PrepPlaces = { load, save, clear, restore, view, chapterKey, storePath, urlPath, clearedAt, trTimes, markTranslation, history, RECENT_MAX };
})(window);
