/*
 * workspace-store.js — FishGate のワークスペース＝説教準備1件（キュー #958）
 *
 * 1つのワークスペースが、箇所を1つ以上と、命題を1つ持つ。記録は作ったワークスペースの番号（collected_items.workspace_id）を持つ。
 * 保存はアカウントだけ（Account.prepWorkspaces → 表 prep_workspaces・prep_workspace_places。設計は docs/development/fishgate-workspaces-958.md）。
 *
 * 行：{ id, prop（命題。まだ書いていなければ null）, outline（#960：アウトライン [{ t, v }]。まだ書いていなければ null）, last（最後に開いた箇所）, opened, pinned, hidden（#965：ホームの一覧から非表示にした時刻。0＝非表示でない）, created, places: [{ path, added }] }
 *     時刻はミリ秒（pinned 0＝なし）。箇所は画面の URL の形（/prep/DEU/2/24-37）で持ち、アカウントとの出し入れのときに読み替える（place-sync.js）。
 * state：''＝読んでいない｜'ready'｜'none'＝表が無い（SQL の実行前。画面はこれまでどおり箇所ごとに動く）｜'error'＝読めなかった（次の機会に読み直す）
 *
 * rows はアカウントから読んだ行、ops はまだ届いていない変更。画面には rows に ops を重ねたものを出す（読み直しと行き違っても、押した結果が消えない）。
 * アカウントへは1本ずつ順に送る。開いたこと（open・create）は失敗してもこの画面の間は残し、次に送るときに作り直す。それ以外の失敗は元に戻して例外。
 */
(function (root) {
  'use strict';
  const PP = () => root.PrepPlaces;
  const ms = (iso) => Date.parse(iso || '') || 0;
  const iso = (t) => (t ? new Date(t).toISOString() : null);
  const uidOf = (A) => { const u = A && A.prepWorkspaces && A.user ? A.user() : null; return u ? u.id : null; };
  const ID_RE = /^[a-z0-9]{10}$/;

  const W = { uid: null, state: '', at: 0, cleared: 0, rows: new Map(), ops: [], unsent: new Set(), chain: Promise.resolve(), loading: null, cbs: [] };
  function user(A) {
    const uid = uidOf(A);
    if (uid !== W.uid) Object.assign(W, { uid, state: '', at: 0, cleared: 0, rows: new Map(), ops: [], unsent: new Set(), loading: null });
    return uid;
  }
  const emit = () => W.cbs.forEach((f) => f());

  /* 読めない箇所は捨てる。箇所は加えた順 */
  function rowOf(x) {
    const places = (x.prep_workspace_places || []).map((p) => ({ path: PP().urlPath(p.path), added: ms(p.added_at) })).filter((p) => p.path)
      .sort((a, b) => a.added - b.added || (a.path < b.path ? -1 : 1));
    return { id: x.id, prop: typeof x.proposition === 'string' ? x.proposition : null, outline: Array.isArray(x.outline) ? x.outline : null, last: PP().urlPath(x.last_path), opened: ms(x.opened_at), pinned: ms(x.pinned_at), hidden: ms(x.hidden_at), created: ms(x.created_at), places };
  }
  function now() {
    const m = new Map(W.rows);
    W.ops.forEach((o) => o.apply(m));
    return m;
  }
  const edit = (id, f) => (m) => { const r = m.get(id); if (r) m.set(id, Object.assign({}, r, f(r))); };

  /* 1つの変更を送る。run(uid が同じ間だけ呼ぶ) は true／false（表が無い）／例外 */
  function send(A, op, run, keep) {
    const uid = W.uid;
    W.ops.push(op);
    emit();
    const p = W.chain.then(async () => {
      if (uid !== W.uid) return false;
      let ok = false, err = null;
      if (W.state !== 'none') { try { ok = await run(); } catch (e) { err = e; } }
      if (uid !== W.uid) return false;
      if (ok || (err && keep)) op.apply(W.rows);
      W.ops = W.ops.filter((x) => x !== op);
      if (!ok && !err) W.state = 'none';
      emit();
      if (err && !keep) throw err;
      return ok;
    });
    W.chain = p.catch(() => {});
    return p;
  }
  /* 作ったことがまだ届いていないワークスペースは、先に作る */
  async function ensure(A, id) {
    if (!W.unsent.has(id)) return true;
    const r = W.rows.get(id) || now().get(id);
    if (!r) return true;
    if (!(await A.prepWorkspaces.put({ id, last_path: PP().storePath(r.last) || null, opened_at: iso(r.opened) }))) return false;
    for (const p of r.places) if (!(await A.prepWorkspaces.putPlace(id, PP().storePath(p.path), { added_at: iso(p.added) }))) return false;
    W.unsent.delete(id);
    return true;
  }
  const after = (A, id, f) => async () => (await ensure(A, id)) && f();

  function newId() {
    const c = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let s = '';
    while (s.length < 10) for (const b of root.crypto.getRandomValues(new Uint8Array(16))) if (b < 252 && s.length < 10) s += c[b % 36];
    return s;
  }
  const byOpened = (a, b) => b.opened - a.opened || (a.id < b.id ? -1 : 1);

  const api = {
    onChange(cb) { W.cbs.push(cb); },
    state(A) { return user(A) ? W.state : 'none'; },
    ready(A) { return api.state(A) === 'ready'; },
    /* maxAge：前に読んでからこのミリ秒を過ぎていれば読み直す（省くと、まだ読めていないときだけ） */
    load(A, maxAge) {
      const uid = user(A);
      if (!uid || W.state === 'none' || (W.state === 'ready' && !(maxAge != null && Date.now() - W.at > maxAge))) return Promise.resolve();
      if (W.loading) return W.loading;
      const p = W.chain.then(async () => {
        let list = null, err = false, cleared = 0;
        try {
          list = await A.prepWorkspaces.list();
          if (list) cleared = await PP().clearedAt(A);
        } catch (_) { err = true; }
        if (uid !== W.uid) return;
        W.loading = null;
        if (err) { if (W.state !== 'ready') W.state = 'error'; } else if (!list) W.state = 'none';
        else {
          const m = new Map(list.map((x) => [x.id, rowOf(x)]));
          W.unsent.forEach((id) => { if (W.rows.has(id)) m.set(id, W.rows.get(id)); });
          Object.assign(W, { rows: m, cleared, state: 'ready', at: Date.now() });
        }
        emit();
      });
      W.loading = p;
      W.chain = p.catch(() => {});
      return p;
    },
    /* すべて（新しく開いた順）。読めていなければ null */
    all(A) { return api.ready(A) ? [...now().values()].sort(byOpened) : null; },
    /* 一覧に出す行：「続きからと履歴を消す」より前に開いたきりのものは出さない（ピン留めは出す） */
    view(A) { const l = api.all(A); return l && l.filter((r) => r.places.length && (r.pinned || !W.cleared || r.opened > W.cleared)); },
    get(A, id) { return api.ready(A) ? now().get(id) || null : null; },
    has: (r, path) => !!r && r.places.some((p) => p.path === path),
    /* その箇所を開くワークスペース：指定（want）があればそれ。なければ、その箇所を持つもののうち最後に開いたもの（一覧から隠れたものも含む） */
    resolve(A, path, want) {
      const l = api.all(A);
      if (!l) return null;
      return (ID_RE.test(want || '') && l.find((r) => r.id === want)) || l.find((r) => api.has(r, path)) || null;
    },
    /* 新しいワークスペース（箇所1つから）。at：開いた時刻（省くと今） */
    create(A, path, at) {
      const id = newId(), t = at || Date.now();
      const r = { id, prop: null, outline: null, last: path, opened: t, pinned: 0, hidden: 0, created: t, places: [{ path, added: t }] };
      W.unsent.add(id);
      send(A, { apply: (m) => { if (!m.has(id)) m.set(id, r); } }, () => ensure(A, id), true);
      return r;
    },
    /* #965：ホームの記録・訳文だけの行を操作するときに、その箇所のワークスペースを作る。
       at（その行に最後に触れた時刻）で作るが、今あるもののいちばん新しい時刻より後にはしない（「続きから」を入れ替えない）。戻り値＝番号 */
    make(A, path, at) {
      const l = api.view(A) || [];
      const top = l.length ? l[0].opened - 1 : Date.now();
      return api.create(A, path, Math.max(Math.min(at || top, top), W.cleared + 1)).id;
    },
    /* 端末に「残した箇所」（#880）を、箇所1つずつのワークスペースにする。順は今あるもののいちばん後ろ */
    adopt(A, paths) {
      const l = api.view(A) || [];
      let t = (l.length ? Math.min(...l.map((r) => r.opened)) : Date.now()) - 1;
      paths.forEach((p) => { api.create(A, p, Math.max(t--, W.cleared + 1)); });
    },
    /* 開いた。箇所の一覧に無い箇所（前後の章などへ移っただけ）は、最後の箇所にも残さない */
    open(A, id, path) {
      const t = Date.now(), listed = api.has(api.get(A, id), path);
      return send(A, { apply: edit(id, (r) => ({ opened: Math.max(r.opened, t), last: listed ? path : r.last })) },
        after(A, id, () => A.prepWorkspaces.put(Object.assign({ id, opened_at: iso(t) }, listed ? { last_path: PP().storePath(path) } : null))), true);
    },
    add(A, id, path) {
      if (api.has(api.get(A, id), path)) return Promise.resolve(true);
      const added = Date.now();
      return send(A, { apply: edit(id, (r) => (api.has(r, path) ? {} : { places: [...r.places, { path, added }], last: path })) },
        after(A, id, async () => (await A.prepWorkspaces.putPlace(id, PP().storePath(path), { added_at: iso(added) })) && A.prepWorkspaces.put({ id, last_path: PP().storePath(path) })));
    },
    /* 箇所を外す（記録は消えない）。最後の1つは外せない */
    remove(A, id, path) {
      const r = api.get(A, id);
      if (!api.has(r, path) || r.places.length < 2) return Promise.resolve(false);
      const rest = r.places.filter((p) => p.path !== path), last = r.last === path ? rest[rest.length - 1].path : r.last;
      return send(A, { apply: edit(id, (x) => ({ places: x.places.filter((p) => p.path !== path), last })) },
        after(A, id, async () => (await A.prepWorkspaces.removePlace(id, PP().storePath(path))) && (last === r.last || A.prepWorkspaces.put({ id, last_path: PP().storePath(last) }))));
    },
    pin(A, id, on) {
      const t = on ? Date.now() : 0;
      return send(A, { apply: edit(id, () => ({ pinned: t })) }, after(A, id, () => A.prepWorkspaces.put({ id, pinned_at: iso(t) })));
    },
    /* #965：非表示の列があるか（SQL の実行前は false。非表示は保存できない） */
    hiddenReady(A) { return api.ready(A) && A.prepWorkspaces.hasHidden(); },
    /* ホームの一覧から非表示にする・復元する（削除ではない。ピン留めは変えない） */
    hide(A, id, on) {
      const t = on ? Date.now() : 0;
      return send(A, { apply: edit(id, () => ({ hidden: t })) }, after(A, id, () => A.prepWorkspaces.put({ id, hidden_at: iso(t) })));
    },
    setProp(A, id, text) {
      return send(A, { apply: edit(id, () => ({ prop: text })) }, after(A, id, () => A.prepWorkspaces.put({ id, proposition: text })));
    },
    /* #960：アウトラインの列があるか（SQL の実行前は false。画面は欄を出さない） */
    outlineReady(A) { return api.ready(A) && A.prepWorkspaces.hasOutline(); },
    setOutline(A, id, outline) {
      return send(A, { apply: edit(id, () => ({ outline })) }, after(A, id, () => A.prepWorkspaces.putOutline(id, outline)));
    },
    /* 書き出しの選択：箇所 → { "<章>": 選択 }（まだ変えていない箇所は無い）。表が無ければ null */
    async choices(A, id) {
      await W.chain;
      const l = W.unsent.has(id) ? [] : await A.prepWorkspaces.choices(id);
      return l && new Map(l.filter((x) => x.choice).map((x) => [PP().urlPath(x.path), x.choice]));
    },
    putChoice(A, id, path, choice) {
      return send(A, { apply() {} }, after(A, id, () => A.prepWorkspaces.putPlace(id, PP().storePath(path), { choice })));
    },
    /* 次に使うときに読み直す（「消す」・「元に戻す」の後） */
    reset() { W.state = W.state === 'none' ? 'none' : ''; W.rows = new Map(); },
    /* 箇所の表示名をつなぐ：同じ書が続くときは書の名前を1回だけ出す（「申命記 2:24–37・3:1–11」）。max を超える分は「ほかn箇所」 */
    label(names, max) {
      const shown = max && names.length > max ? names.slice(0, max) : names;
      let book = '', out = '';
      shown.forEach((n, i) => {
        const at = n.lastIndexOf(' '), b = at < 0 ? '' : n.slice(0, at);
        out += (i ? '・' : '') + (b && b === book ? n.slice(at + 1) : n);
        book = b;
      });
      return names.length > shown.length ? `${out} ほか${names.length - shown.length}箇所` : out;
    },
  };
  root.PrepWorkspaces = api;
})(window);
