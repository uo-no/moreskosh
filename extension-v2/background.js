// moreskosh ギリシャ語並列パネル（拡張 v2）— サービスワーカー
// ・ツールバーアイコン／Alt+Shift+G で、対応サイトのタブのパネルを開閉する
// ・章データの取得：moreskosh の bible_data を GET するだけ（送信はしない）。ページ側から直接取得させないので、
//   閲覧中サイトの CSP・CORS の影響を受けない（host_permissions は moreskosh.com と moreskosh.pages.dev だけ）
importScripts("books.js", "view.js", "store.js", "importer.js");

const DATA_BASE = "https://moreskosh.com/bible_data/nt";

async function toggle(tab) {
  if (!tab || tab.id == null) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "gva2:toggle" });
    chrome.action.setBadgeText({ tabId: tab.id, text: "" });
  } catch (e) {
    // 対応サイト以外（content script が入っていないタブ）。注入の権限は持たないので、印だけ付ける
    chrome.action.setBadgeText({ tabId: tab.id, text: "×" });
    chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: "#888888" });
  }
}
// 廃止した「自分の訳文」欄の保存データ（gva2_mine）を、起動時に削除する（#572。中身はメモへ移さない。gva2_memo には触れない）。何度走っても同じ結果
function cleanupRetired() { chrome.storage.local.remove("gva2_mine").catch(() => {}); }
// 保存先の移行（#569）：local にあるメモ（#568 までの全メモ）と設定を、載る分だけ chrome.storage.sync へ移す。載らない分は local に残す（失わない）。何度走っても同じ結果
const gva2Store = GVA2Store.create({ sync: chrome.storage.sync, local: chrome.storage.local });
function migrateStorage() { return Promise.all([gva2Store.migrateMemos(), gva2Store.migrateUi()]).catch(() => {}); }
chrome.runtime.onStartup.addListener(cleanupRetired);
chrome.runtime.onInstalled.addListener(cleanupRetired);
chrome.runtime.onStartup.addListener(migrateStorage);
chrome.runtime.onInstalled.addListener(migrateStorage);

chrome.action.onClicked.addListener(toggle);
chrome.commands.onCommand.addListener((command, tab) => { if (command === "toggle-panel") toggle(tab); });

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "gva2:getChapter") return;
  const book = String(msg.book || "");
  const chapter = Number(msg.chapter);
  const max = GVA2Ref.CHAPTERS[book];
  if (!max || !Number.isInteger(chapter) || chapter < 1 || chapter > max) {
    sendResponse({ ok: false, error: "箇所の指定が正しくありません" });
    return;
  }
  const url = `${DATA_BASE}/${book}/${chapter}.json`;
  fetch(url, { method: "GET", credentials: "omit", cache: "no-cache" })
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((raw) => sendResponse({ ok: true, url, data: GVA2View.pickChapter(raw) }))
    .catch((e) => sendResponse({ ok: false, url, error: String((e && e.message) || e) }));
  return true; // 非同期で応答する
});

// ── 辞書（#571）：NTSDB の語義一覧を、レンマ（Strong 番号）単位で GET するだけ ──
// moreskosh が既に配信している igsd/lemmas/G{n}.json（1語＝1ファイル）を使う。新しいデータは作らない。
// 統合された別名の Strong（例 G1510 → G2258）は igsd/strong-alias.json で正規の番号に直してから引く（アプリの data-loaders.js と同じ規則）。
// 返すのは日本語の語義（id・label・def）だけ。用例ごとの割り当て（assignments）は返さない：この箇所の語義を断定しないため。
// 辞書に無い語・取得の失敗は data: null（パネルは静かに1行表示へ戻る）
const IGSD_BASE = "https://moreskosh.com/assets/data/igsd";
let aliasPromise = null;
function loadAliases() {
  if (!aliasPromise) {
    aliasPromise = fetch(`${IGSD_BASE}/strong-alias.json`, { method: "GET", credentials: "omit" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d && d.aliases && typeof d.aliases === "object" ? d.aliases : {}))
      .catch(() => { aliasPromise = null; return {}; });
  }
  return aliasPromise;
}
const senseCache = new Map();
function loadSenses(strong) {
  const raw = String(strong || "").replace(/^(grc:)?G/i, "");
  if (!/^\d+[a-z]?$/i.test(raw)) return Promise.resolve(null);
  if (!senseCache.has(raw)) {
    const p = loadAliases().then((aliases) => {
      const canon = Object.prototype.hasOwnProperty.call(aliases, "G" + raw) ? String(aliases["G" + raw]).replace(/^G/, "") : raw;
      return fetch(`${IGSD_BASE}/lemmas/G${canon}.json`, { method: "GET", credentials: "omit" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => GVA2View.pickSenses(d, canon));
    }).catch(() => { senseCache.delete(raw); return null; });
    senseCache.set(raw, p);
  }
  return senseCache.get(raw);
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "gva2:getSenses") return;
  loadSenses(msg.strong).then((data) => sendResponse({ ok: true, data })).catch(() => sendResponse({ ok: true, data: null }));
  return true;
});

// ── 有効化の判定（#564 仕様6・判定方法 B、本人決定 2026-12-08） ──
// Chrome にログイン中の Google アカウントのアドレスを chrome.identity で読み、その SHA-256 が本人のもの（importer.js の OWNER_HASH）と
// 一致するかだけを返す。アドレスは返さない・保存しない・送らない。ログインしていない・読めない場合は false（取り込みの UI を出さない）
async function ownerStatus() {
  try {
    const info = await chrome.identity.getProfileUserInfo({ accountStatus: "ANY" });
    const email = info && info.email;
    if (!email) return false;
    return GVA2Import.isOwnerHash(await GVA2Import.hashEmail(email));
  } catch (e) { return false; }
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== "gva2:owner") return;
  ownerStatus().then((owner) => sendResponse({ owner })).catch(() => sendResponse({ owner: false }));
  return true;
});
