// moreskosh ギリシャ語並列パネル（拡張 v2）— /prep との橋渡し（#565 仕様1・5）
// moreskosh.com・moreskosh.pages.dev（とそのプレビュー *.moreskosh.pages.dev）の /prep ページでだけ動く。
// ページが合図（window.postMessage）を送ったときだけ、その章の保存分（訳 gva2_texts）と観察メモ（#568）をページへ返す。
//   - 応じるのは、同じウィンドウ（e.source === window）・同じオリジン（e.origin === location.origin）・
//     許可したページ（GVA2Transfer.bridgeAllowed）からの合図だけ。返事の宛先も location.origin に限る（他のオリジンには届かない）
//   - こちらから自発的に送るのは「拡張がある」という合図（hello）だけで、中身は含めない
//   - サーバーへの送信はしない。ページ側から拡張の保存を直接読む口は作らない
(function () {
  "use strict";
  const T = globalThis.GVA2Transfer;
  if (!T || !T.bridgeAllowed(location.origin, location.pathname)) return;
  const PAGE = "moreskosh-prep";  // ページ → 拡張
  const EXT = "moreskosh-ext";    // 拡張 → ページ
  const PROTO = 1;
  const store = globalThis.GVA2Store.create({ sync: chrome.storage.sync, local: chrome.storage.local });
  const alive = () => { try { return !!(chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  const post = (msg) => window.postMessage({ source: EXT, proto: PROTO, ...msg }, location.origin);
  const hello = () => post({ type: "hello" });

  async function payloadFor(book, chapter) {
    const got = await chrome.storage.local.get(globalThis.GVA2Import.TEXTS_KEY);
    const all = got && got[globalThis.GVA2Import.TEXTS_KEY];
    const memos = await store.loadMemos().then((m) => m.data).catch(() => ({}));
    return T.bridgePayload(all && typeof all === "object" ? all : {}, memos, book, chapter);
  }

  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    if (!T.bridgeAllowed(location.origin, location.pathname)) return; // SPA でパスが変わった場合も確かめ直す
    const d = e.data;
    if (!d || typeof d !== "object" || d.source !== PAGE || d.proto !== PROTO) return;
    if (!alive()) return;
    if (d.type === "ping") { hello(); return; }
    if (d.type !== "request") return;
    const id = typeof d.id === "string" ? d.id.slice(0, 64) : "";
    const book = String(d.book || ""), chapter = Number(d.chapter);
    if (!id || !T.validKey(`${book}.${chapter}`)) { post({ type: "reply", id, ok: false, error: "bad-request" }); return; }
    payloadFor(book, chapter)
      .then((payload) => post({ type: "reply", id, ok: !!payload, payload: payload || null }))
      .catch(() => post({ type: "reply", id, ok: false, error: "read-failed" }));
  });
  hello();
})();
