// moreskosh ギリシャ語並列パネル（拡張 v2）— メモと設定の保存先（#569）
// 保存先は Chrome の仕組みだけ：chrome.storage.sync（同じ Google アカウントの Chrome 同士で同期）と、
// 同期に載らない分を置く chrome.storage.local。自前サーバーへの送信は無い。訳文は扱わない（メモ＝本人の文章だけ）。
//
// 形：
//   sync  "gva2m|<メモのキー>" … メモ1件＝1項目（1項目あたり約8KB の上限に収める。箇所ごとに分かれる）
//   sync  "gva2_ui"           … パネルの設定
//   local "gva2_memo"         … 同期に載せられなかったメモ（{メモのキー: 文章}）。#568 までの全メモもここにあった（移行元）
// 同期の上限（全体約100KB・1項目約8KB・512項目）に収まらない分は local に残す。黙って捨てない：保存の結果と使用量を返す。
(function (root) {
  "use strict";
  const PREFIX = "gva2m|";
  const LOCAL_KEY = "gva2_memo";
  const UI_KEY = "gva2_ui";
  // Chrome の上限：QUOTA_BYTES 102400、QUOTA_BYTES_PER_ITEM 8192（キー＋JSON 化した値）、MAX_ITEMS 512。余裕を持って下回らせる
  const LIMIT = { total: 100000, item: 8000, items: 500 };
  const WARN_RATIO = 0.8;

  const bytesOf = (s) => new TextEncoder().encode(s).length;
  const itemBytes = (key, value) => bytesOf(key) + bytesOf(JSON.stringify(value));
  const isObj = (o) => o && typeof o === "object" && !Array.isArray(o);

  function create(areas) {
    const sync = areas.sync, local = areas.local;

    async function readLocalMemos() {
      const got = await local.get(LOCAL_KEY);
      return isObj(got && got[LOCAL_KEY]) ? { ...got[LOCAL_KEY] } : {};
    }
    async function readSyncMemos() {
      const all = await sync.get(null);
      const out = {};
      for (const k of Object.keys(all || {})) if (k.startsWith(PREFIX) && typeof all[k] === "string") out[k.slice(PREFIX.length)] = all[k];
      return { memos: out, count: Object.keys(all || {}).length };
    }

    // 使用量。overflow＝同期に載っていない（この端末だけの）メモの件数
    async function usage() {
      let used = 0, count = 0;
      try { used = await sync.getBytesInUse(null); count = Object.keys((await sync.get(null)) || {}).length; } catch (e) { /* 取得できなければ 0 のまま */ }
      const overflow = Object.keys(await readLocalMemos()).length;
      const ratio = used / LIMIT.total;
      return { used, total: LIMIT.total, items: count, ratio, overflow, near: ratio >= WARN_RATIO || count >= LIMIT.items * WARN_RATIO || overflow > 0 };
    }

    // 全メモ（sync と local の合算。同じキーがあれば sync を優先）
    async function loadMemos() {
      const s = await readSyncMemos();
      const l = await readLocalMemos();
      const localOnly = Object.keys(l).filter((k) => !(k in s.memos));
      return { data: { ...l, ...s.memos }, localOnly };
    }

    // 1件を同期に載せられるか（載せるとき：項目の大きさ・全体の容量・項目数）
    async function fits(key, text) {
      const k = PREFIX + key;
      const size = itemBytes(k, text);
      if (size > LIMIT.item) return { ok: false, reason: "item" };
      const total = await sync.getBytesInUse(null);
      const mine = await sync.getBytesInUse(k);
      if (total - mine + size > LIMIT.total) return { ok: false, reason: "total" };
      if (!mine) {
        const count = Object.keys((await sync.get(null)) || {}).length;
        if (count + 1 > LIMIT.items) return { ok: false, reason: "items" };
      }
      return { ok: true };
    }

    // メモ1件の保存。戻り値 { where: "sync"|"local"|"removed", reason? }。どちらにも書けなければ例外（呼び出し側が「保存できませんでした」を出す）
    async function saveMemo(key, text) {
      if (!text) {
        await sync.remove(PREFIX + key);
        const l = await readLocalMemos();
        if (key in l) { delete l[key]; await local.set({ [LOCAL_KEY]: l }); }
        return { where: "removed" };
      }
      let why = null;
      try {
        const f = await fits(key, text);
        if (f.ok) {
          await sync.set({ [PREFIX + key]: text });
          const l = await readLocalMemos();
          if (key in l) { delete l[key]; await local.set({ [LOCAL_KEY]: l }); }
          return { where: "sync" };
        }
        why = f.reason;
      } catch (e) { why = "error"; } // 書き込み回数の制限などで同期に書けない場合も、この端末には残す
      const l = await readLocalMemos();
      l[key] = text;
      await local.set({ [LOCAL_KEY]: l });
      await sync.remove(PREFIX + key).catch(() => {}); // 古い版が同期に残っていると、そちらが優先されてしまうため
      return { where: "local", reason: why };
    }

    // 移行：local のメモ（#568 までの全メモを含む）を、載る分だけ sync へ移す。載らない分は local に残す。何度走っても同じ結果。
    // 先に sync へ書いてから local を更新する（途中で止まっても、どちらかには必ず残る）
    async function migrateMemos() {
      const l = await readLocalMemos();
      const keys = Object.keys(l);
      let moved = 0, kept = 0;
      const rest = { ...l };
      for (const key of keys) {
        const text = l[key];
        if (typeof text !== "string" || !text) { delete rest[key]; continue; }
        try {
          const cur = await sync.get(PREFIX + key);
          if (cur && cur[PREFIX + key] !== undefined && cur[PREFIX + key] !== text) { kept++; continue; } // 同期側に別の内容がある：どちらも消さない
          if (cur && cur[PREFIX + key] === text) { delete rest[key]; moved++; continue; }
          const f = await fits(key, text);
          if (!f.ok) { kept++; continue; }
          await sync.set({ [PREFIX + key]: text });
          delete rest[key]; moved++;
        } catch (e) { kept++; }
      }
      if (moved || Object.keys(rest).length !== keys.length) {
        if (Object.keys(rest).length) await local.set({ [LOCAL_KEY]: rest }); else await local.remove(LOCAL_KEY);
      }
      return { moved, kept };
    }

    // パネルの設定：sync に置く。sync に無く local にあれば、local のものを sync へ移す
    async function loadUi() {
      const s = await sync.get(UI_KEY);
      if (isObj(s && s[UI_KEY])) return s[UI_KEY];
      const l = await local.get(UI_KEY);
      return isObj(l && l[UI_KEY]) ? l[UI_KEY] : null;
    }
    async function saveUi(ui) { await sync.set({ [UI_KEY]: ui }); }
    async function migrateUi() {
      const l = await local.get(UI_KEY);
      if (!isObj(l && l[UI_KEY])) return { moved: false };
      const s = await sync.get(UI_KEY);
      if (!isObj(s && s[UI_KEY])) await sync.set({ [UI_KEY]: l[UI_KEY] });
      await local.remove(UI_KEY);
      return { moved: true };
    }

    return { loadMemos, saveMemo, migrateMemos, loadUi, saveUi, migrateUi, usage };
  }

  const api = { create, PREFIX, LOCAL_KEY, UI_KEY, LIMIT, WARN_RATIO, itemBytes };
  root.GVA2Store = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
