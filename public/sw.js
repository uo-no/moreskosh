/*
 * オフライン化の土台：ルートの Service Worker（キュー #553）。/sw.js、scope は /。登録はリーダーのページ（index.html の
 * app/ui/offline.js）だけから行う。
 *
 * 範囲（本人決定 2026-12-05）：オフライン対応はリーダーと /prep だけ。この SW が受け持つのはリーダー。
 *   - 検索（/search…）・語のページ（/{ja,en,es,sv}/word/…）・静的な書ページ（/{ja,en,es}/book/…）・/pdf・/about-ntsdb 等は
 *     何もしない（応答に介入しない＝キャッシュもしない）。検索はオフラインで部分的な結果を返さないよう、画面ごと開けないままにする。
 *   - /prep は自分の SW（/prep/sw.js、scope=/prep/、#552）が受け持つ。ここでは /prep の画面にも、その画面からの取得にも介入しない。
 *
 * キャッシュ＝役割別のバケツ（名前は「持ち主-役割-v版」。持ち主 app＝配信側。すべて配信データで、利用者の蓄積は入れない）：
 *   1. app-shell-v{APP_VERSION}：リーダーの HTML（入口 /）・JS・CSS・アイコン・UI 辞書。install で先読み。フォントもここ（実行時）。
 *   2. app-text-v{TEXT_VERSION}：章ごとのデータ（/bible_data/・/translations/・/assets/data/<種類>/…/<BOOK>/<章>.json）。実行時。
 *      開いた章が残る。全量（NT 113MB＋LXX 266MB）の先読みはしない。
 *   3. app-dict-v{DICT_VERSION}：章によらない全体データ（/assets/data/ のそれ以外：辞書・語彙・設定類）。実行時（開いた画面で使った分）。
 * 取得の順（判断を含む。docs/development/offline-foundation.md に記録）：
 *   - シェル・章データ・全体データは「ネット優先、つながらなければキャッシュ」。オンラインの表示・動作は従来と同じ
 *     （常に配信中の最新を使う。データ修正やリーダーの部品の更新が、版の上げ忘れで端末に古いまま残る事故を作らない）。
 *   - フォント（ファイル名に内容のハッシュを含み、中身が変わらない）だけはキャッシュ優先。
 * 利用者の蓄積：開いた章の記録（どの章を開いたか）を IndexedDB「moreskosh-user」の opened に、持ち主 user として分けて持つ。
 *   中身（章のデータ）は配信側のキャッシュにだけ置き、利用者の側は「何を開いたか」だけを持つ。将来のアカウント同期はこちらだけを対象にできる。
 *
 * 版上げ（手順の正本は docs/development/offline-foundation.md）：
 *   - APP_VERSION：SHELL の一覧（index.html の読み込み）を変えたとき、または端末のシェルを入れ替えたいとき。
 *   - TEXT_VERSION／DICT_VERSION：データの形が変わり、端末に残った古いデータと新しい画面が噛み合わなくなるとき。
 *   - activate では、上の3つのバケツの旧い版だけを消す（prep-* など他のキャッシュ、利用者の記録には触らない）。
 *   - この sw.js は _headers で Cache-Control: no-cache（毎回再検証）にしてあり、版を上げるとすぐ届く。
 */
'use strict';

const APP_VERSION = 9;   /* 2：#692 で highlight-sync.js を加えた。3：#774 で components.css と、共通部品のクラスを付けた画面側（index.html・app/ui・UI 辞書）を対で入れ替えるため。4：#834 で初回ツアー（onboarding.js）を一覧から外した。5：#827 で nt-corrections.js を加えた。6：#833 で reading-keys.js を加えた。7：#849 で shared-insight.js を外した。8：#995 で ot-bridge.js を加えた。9：#1003 で読書画面に旧約のヘブライ語（red-reader・hebrew-mode）を加えた */
const TEXT_VERSION = 1;
const DICT_VERSION = 1;
const BUCKETS = { shell: 'app-shell-v', text: 'app-text-v', dict: 'app-dict-v' };
const CACHE = { shell: BUCKETS.shell + APP_VERSION, text: BUCKETS.text + TEXT_VERSION, dict: BUCKETS.dict + DICT_VERSION };

/* リーダーの入口（リーダーの全 URL は同じ index.html を返す。ナビゲーションはこれ1つで返す） */
const ENTRY = '/';

/* シェル：入口＋アイコン・マニフェスト＋index.html が読み込む CSS・JS（同じ並び。tests/browser/verify-offline-reader.cjs が一致を検査）＋UI 辞書 */
const SHELL = [
  ENTRY,
  '/favicon.svg',
  '/apple-touch-icon.png',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/assets/fonts/fonts.css',
  '/css/tokens.css',
  '/css/layout.css',
  '/css/components.css',
  '/css/red-reader.css',
  '/css/hebrew-mode.css',
  '/assets/js/shared-ui.js',
  '/assets/js/i18n.js',
  '/assets/js/lang-dropdown.js',
  '/core/url-import-engine.js',
  '/assets/js/translit.js',
  '/assets/js/morph-decoder.js',
  '/core/syntax-analyzer.js',
  '/core/reading-context.js',
  '/core/phrase-analyzer.js',
  '/core/clause-analyzer.js',
  '/core/reading-projection.js',
  '/assets/data/reading-lexicon-data.js',
  '/assets/data/reading-semantic-data.js',
  '/assets/data/reading-ln-final-data.js',
  '/core/reading-lexicon.js',
  '/core/reading-engine.js',
  '/core/phrase-renderer.js',
  '/core/presentation-policy.js',
  '/core/flow-tree-adapter.js',
  '/core/rk-reading-adapter.js',
  '/core/role-reading-layout.js',
  '/core/role-reading-layout-l3s.js',
  '/core/role-reading-adapter.js',
  '/core/discourse-reading-renderer.js',
  '/app/state/book-data.js',
  '/app/state/nt-corrections.js',
  '/app/state/app-state.js',
  '/app/state/router.js',
  '/app/state/ot-bridge.js',
  '/app/loaders/data-loaders.js',
  '/app/loaders/chapter-loaders.js',
  '/app/renderers/phrase-renderers.js',
  '/app/renderers/word-renderers.js',
  '/app/renderers/role-renderers.js',
  '/app/renderers/column-renderers.js',
  '/app/ui/study-panel.js',
  '/app/ui/word-detail.js',
  '/app/ui/related-passages.js',
  '/app/ui/peek-guide.js',
  '/app/ui/guide-mode.js',
  '/app/ui/mobile-word-detail.js',
  '/app/ui/panel-pages.js',
  '/app/ui/app-shell.js',
  '/app/ui/chapter-scroll.js',
  '/app/ui/mobile-verse-view.js',
  '/app/ui/reading-support.js',
  '/app/ui/mobile-nav.js',
  '/app/red/red-reader.js',
  '/app/red/hebrew-mode.js',
  '/app/ui/reading-keys.js',
  '/app/boot.js',
  '/assets/js/app-config.js',
  '/assets/js/app-storage.js',
  '/assets/js/highlight-sync.js',
  '/app/ui/offline.js',
  '/app/ui/highlight.js',
  '/assets/i18n/en.json',
  '/assets/i18n/es.json',
  '/assets/i18n/sv.json',
];
const SHELL_SET = new Set(SHELL);

/* リーダーの画面の URL：/、/ROM/1、/ROM/1/5、/ROM/1/5/WEB、/en、/en/JHN/3 … （書は大文字の略号。小文字で始まる /search・/pdf・
   /ja/book/… 等は該当しない） */
const READER_PATH = /^\/(?:(?:en|es|sv|ja)(?:\/|$))?(?:[1-4]?[A-Z]{2,3}(?:\/[0-9]+(?:\/[0-9A-Za-z+-]+){0,2})?\/?)?$/;
const isReaderPage = (p) => p === '/index.html' || READER_PATH.test(p);

/* 章ごとのデータ：/bible_data/<nt|lxx>/<BOOK>/<章>.json、/translations/<訳>/<BOOK>/<章>.json、/assets/data/<種類>/…/<BOOK>/<章>.json */
const CHAPTER_FILE = /\/[1-4]?[A-Z]{2,3}\/[0-9]+\.json$/;
function bucketOf(p) {
  if (SHELL_SET.has(p)) return 'shell';
  if (p.startsWith('/assets/fonts/')) return 'font';
  if (p.startsWith('/bible_data/') || p.startsWith('/translations/')) return 'text';
  if (p.startsWith('/assets/data/')) return CHAPTER_FILE.test(p) ? 'text' : 'dict';
  return null;
}

/* つながらず、キャッシュにも無いときの応答（リーダーの各読み込みは 5xx を「一時的な失敗」として扱い、キャッシュに固定しない） */
const offlineResponse = () => new Response('', { status: 503, statusText: 'Offline', headers: { 'X-App-Offline': '1' } });
const cacheable = (res) => res && res.ok && res.type === 'basic' && !res.redirected;

/* ───────── 利用者の蓄積：開いた章の記録（持ち主 user。配信データとは別に持つ） ───────── */
const USER_DB = 'moreskosh-user';
let _db = null;
function userDb() {
  if (_db) return _db;
  _db = new Promise((resolve) => {
    let req;
    try { req = indexedDB.open(USER_DB, 1); } catch (_) { resolve(null); return; }
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('opened')) req.result.createObjectStore('opened', { keyPath: 'path' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  return _db;
}
async function recordOpened(path, bucket) {
  const db = await userDb();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction('opened', 'readwrite');
      const st = tx.objectStore('opened');
      const g = st.get(path);
      g.onsuccess = () => {
        const now = Date.now();
        const prev = g.result;
        st.put({ path, bucket, owner: 'user', firstAt: prev ? prev.firstAt : now, lastAt: now });
      };
      tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
    } catch (_) { resolve(); }
  });
}

/* ───────── ライフサイクル ───────── */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE.shell)
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const keep = new Set(Object.values(CACHE));
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((k) => {
        /* 消すのは自分のバケツの旧い版だけ */
        if (Object.values(BUCKETS).some((b) => k.startsWith(b)) && !keep.has(k)) return caches.delete(k);
        return null;
      })))
      .then(() => self.clients.claim())
  );
});

/* ───────── 取得 ───────── */
async function networkFirst(request, cacheName, key) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (cacheable(res)) await cache.put(key || request, res.clone());
    return res;
  } catch (_) {
    const hit = await cache.match(key || request);
    return hit || offlineResponse();
  }
}
async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const res = await fetch(request);
    if (cacheable(res)) await cache.put(request, res.clone());
    return res;
  } catch (_) {
    return offlineResponse();
  }
}

/* 取得元の画面がリーダーか（検索・語ページ・/prep 等の画面からの取得には介入しない）。
   フォントは CSS（fonts.css）からの取得で、取得元は CSS になる */
function fromReader(request) {
  let ref;
  try { ref = new URL(request.referrer); } catch (_) { return false; }
  if (ref.origin !== self.location.origin) return false;
  return isReaderPage(ref.pathname) || ref.pathname === '/assets/fonts/fonts.css';
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    if (isReaderPage(url.pathname)) event.respondWith(networkFirst(req, CACHE.shell, ENTRY));
    return;
  }
  if (!fromReader(req)) return;
  const b = bucketOf(url.pathname);
  if (!b) return;
  if (b === 'font') { event.respondWith(cacheFirst(req, CACHE.shell)); return; }
  if (b === 'shell') { event.respondWith(networkFirst(req, CACHE.shell, url.search ? undefined : url.pathname)); return; }
  if (b === 'text') {
    event.respondWith(networkFirst(req, CACHE.text).then((res) => {
      if (res.ok && /^\/(bible_data|translations)\//.test(url.pathname)) event.waitUntil(recordOpened(url.pathname, 'text'));
      return res;
    }));
    return;
  }
  event.respondWith(networkFirst(req, CACHE.dict));
});

/* SW が画面を制御する前（初回の表示）に取得済みだったデータを、画面から受け取って該当のバケツに入れる。
   初回に開いた章も、次からオフラインで読めるようにするため */
self.addEventListener('message', (event) => {
  const d = event.data;
  if (!d || d.type !== 'app-cache-urls' || !Array.isArray(d.urls)) return;
  event.waitUntil((async () => {
    for (const u of d.urls) {
      let url;
      try { url = new URL(u, self.location.origin); } catch (_) { continue; }
      if (url.origin !== self.location.origin) continue;
      const b = bucketOf(url.pathname);
      if (b !== 'text' && b !== 'dict' && b !== 'font') continue;
      const cache = await caches.open(b === 'font' ? CACHE.shell : CACHE[b]);
      if (await cache.match(url.href)) continue;
      try {
        const res = await fetch(url.href);
        if (cacheable(res)) {
          await cache.put(url.href, res);
          if (b === 'text' && /^\/(bible_data|translations)\//.test(url.pathname)) await recordOpened(url.pathname, 'text');
        }
      } catch (_) { /* 次の機会に */ }
    }
    if (event.source && event.source.postMessage) event.source.postMessage({ type: 'app-cache-urls-done' });
  })());
});
