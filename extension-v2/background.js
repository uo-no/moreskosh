// moreskosh ギリシャ語並列パネル（拡張 v2）— サービスワーカー
// ・ツールバーアイコン／Alt+Shift+G で、対応サイトのタブのパネルを開閉する
// ・章データの取得：moreskosh の bible_data を GET するだけ（送信はしない）。ページ側から直接取得させないので、
//   閲覧中サイトの CSP・CORS の影響を受けない（host_permissions は moreskosh.pages.dev だけ）
importScripts("books.js", "view.js");

const DATA_BASE = "https://moreskosh.pages.dev/bible_data/nt";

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
