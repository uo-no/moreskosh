# オフライン化の土台（ルート Service Worker）とリーダーのオフライン対応 実装記録

キュー #553（2026-12-05）。本人決定：アプリのオフライン対応の対象は**リーダーと /prep だけ**。土台は面ごとに作らず、ルートに Service Worker を1つ置く。本項目は土台とリーダー分の実装。/prep 分は #552（`/prep/sw.js`、scope=`/prep/`）。

## 範囲

- **対象**：リーダー（読書モード。`index.html` が返るすべての URL：`/`、`/ROM/1`、`/ROM/1/5/WEB`、`/en/JHN/3` など）。
- **対象外（SW は応答に介入しない＝キャッシュもしない）**：検索（`/search…`・`/ja/search…`・`/search-tool`）、語のページ（`/{ja,en,es,sv}/word/…`）、静的な書ページ（`/{ja,en,es}/book/…`）、`/pdf`（Make PDF の生成）、`/about-ntsdb`・`/ntsdb-divided`・`/ntsdb-license`、`/prep/…`（#552 の SW が受け持つ）。
  - 検索をオフラインで開くと、ブラウザの「接続なし」の画面になる（SW が何も返さない）。キャッシュ済みの範囲だけの部分的な結果を、完全な結果のように出すことはない（受け入れテストで確認）。「オフラインでは検索できません」の専用表示は付けていない（仕様の「必要なら」の範囲として見送り）。

## ファイル

| ファイル | 役割 |
|---|---|
| `public/sw.js` | ルートの Service Worker（scope=`/`）。バケツと版、取得の順、利用者の記録 |
| `public/app/ui/offline.js` | リーダーから SW を登録する。初回の表示で取得済みのデータを SW に渡す。オフラインで開けない章の表示（`_isOfflineNow`・`_offlineChapterNoticeHTML`） |
| `public/index.html` | `offline.js` の読み込み（`shared-insight.js` の直後）と、表示のクラス `.offline-chapter-notice`（トークンのみ） |
| `public/app/boot.js`・`public/app/ui/panel-pages.js` | 章を開けなかったときの表示を、オフラインなら「接続が必要」に切り替える（オンラインの失敗は従来の「データが見つかりません」のまま） |
| `public/assets/i18n/{en,es,sv}.json` | `ui.offlineChapter`（ja は `offline.js` の既定文） |
| `public/_headers` | `/sw.js` に `Cache-Control: no-cache` |
| `tests/browser/verify-offline-reader.cjs` | 受け入れ条件のブラウザ検証（23項目） |

## キャッシュ：役割別のバケツ

名前は「持ち主-役割-v版」。持ち主 `app` は配信側（版で固定された配信データ）。

| バケツ | 中身 | 入れ方 |
|---|---|---|
| `app-shell-v{APP_VERSION}` | 入口 `/`（リーダーの全 URL が同じ index.html）、アイコン・マニフェスト、index.html が読み込む CSS・JS（同じ並び）、UI 辞書 `assets/i18n/*.json`。フォント（woff2） | install で先読み（フォントは実行時） |
| `app-text-v{TEXT_VERSION}` | 章ごとのデータ：`/bible_data/<nt\|lxx>/<BOOK>/<章>.json`、`/translations/<訳>/<BOOK>/<章>.json`、`/assets/data/<種類>/…/<BOOK>/<章>.json`（アラインメント・グロス・sr・flow-tree・rk-offsets など） | 実行時（開いた章が残る）。全量（NT 113MB＋LXX 266MB）の先読みはしない |
| `app-dict-v{DICT_VERSION}` | 章によらない全体データ：`/assets/data/` のそれ以外（lexicon・abbott-smith・igsd・rk-availability・reading-hints など） | 実行時（使った分が残る）。先読みはしていない（下の判断を参照） |

- SW が画面を制御する前（初回の表示）に取得済みだったデータは、画面が `performance` の記録から URL を SW に渡し、該当のバケツに入れる。初回に開いた章も、次からオフラインで読める。
- 取得元がリーダーの画面かは、要求の `referrer`（同一オリジンは URL 全体が付く：`Referrer-Policy: strict-origin-when-cross-origin`）で判定する。検索・/prep などの画面からの取得には介入しない。フォントは `fonts.css` からの取得なので、取得元が `fonts.css` のものは受け持つ。

## 判断の記録（要確認を含む）

- **取得の順：シェル・章データ・全体データは「ネット優先、つながらなければキャッシュ」にした**（仕様は章データを cache-first と指定）。理由：
  1. 「オンライン時のリーダーの表示・動作を変えない」（仕様の前提）を守るため。cache-first では、配信側でデータを直したとき（`bible_data.japanese` の修正、語義ラベルの差し替え、訳文の修正など。最近も頻繁にある）、一度開いた章が端末で古いまま残り、版を上げない限りオンラインでも直らない。
  2. 版の上げ忘れがそのまま利用者の誤表示になる運用は、事故を防げない。シェルの JS も同じ（リーダーの部品の更新のたびに版を上げる必要が出る）。
  - ネット優先でもオフラインの要件（開いた章が読める・シェルで起動する・開いていない章は接続が必要な旨）は満たす。オンラインの取得は従来どおりブラウザの HTTP キャッシュ（Pages の再検証）を通るので、通信量も従来と同じ。
  - cache-first に戻す場合は、`sw.js` の fetch で `text`（または `dict`）を `cacheFirst` に替えるだけ（関数は用意してある）。その場合は、データを直すデプロイのたびに `TEXT_VERSION`／`DICT_VERSION` を上げる運用が要る。
  - フォントはファイル名に内容のハッシュを含み中身が変わらないので、キャッシュ優先。
- **data-dict の先読みはしない**（仕様は「先読み可」）。全体データは各1〜8MB（abbott-smith.tsv 7.8MB、igsd 36MB 等）で、使わない人にも install 時に数十MB を落とすことになる。リーダーが起動時・章の表示で取得する分（lexicon-lite・abbott-smith・reading-hints・rk-availability など）は、表示のたびに dict に入るので、開いた章を読むのに必要な分はそろう（abbott-smith は #577 から TSV 全体ではなく語ごとの `abbott-smith/{Strong}.json` で、章の表示後にその章で引く語の分だけを先読みする）。単語の詳細などで初めて使う辞書データは、オフラインでは出ない（従来の失敗時と同じ静かな扱い）。
- **オフラインの判定**：章の表示の失敗時に `navigator.onLine === false` を見る。機内モードでは false になる（Playwright の `setOffline` でも同じ）。つながっているのにサーバーに届かない状態（電波が弱いなど）は、従来どおり「データが見つかりません」になる。SW は、つながらずキャッシュにも無い取得に `X-App-Offline: 1` 付きの 503 を返す（リーダーの読み込みは 5xx を一時的な失敗として扱い、画面内のキャッシュに固定しない＝つながれば取り直す）。
- **ナビゲーション**：リーダーの URL はネット優先で、つながらなければ先読みした入口 `/` を返す（`/en/…` も同じ。言語は URL の接頭辞から i18n.js が決め、UI 辞書はシェルにある）。英語等の OGP 書き換え（_worker.js）はオフラインでは効かないが、共有カードのためのものなので影響しない。

## 利用者の蓄積との分離（アカウント同期の見越し）

- 配信データ（章のデータ・全体データ・シェル）は `app-*` のバケツにだけ置く。版で固定され、版上げで丸ごと入れ替わる。
- 利用者の蓄積は持ち主 `user` として別に持つ：
  - **開いた章の記録**：IndexedDB `moreskosh-user` の `opened`（キー `path`。`{ path, bucket: 'text', owner: 'user', firstAt, lastAt }`。本文と訳の章ファイルだけ）。中身は持たず「何を開いたか」だけ。版上げで配信側のキャッシュが消えても残る。将来のアカウント同期では、この記録を同期すれば、別の端末で同じ章を取り寄せられる。
  - メモ・ハイライト・ブックマーク・設定は従来どおり localStorage（`app-storage.js`）。SW は読み書きしない。
- 同期の対象は持ち主 `user` のものだけ、と切り分けられる。

## /prep（#552）との関係・最終形

- ブラウザは、より具体的な scope の SW を優先する。`/prep/…` は `/prep/sw.js` が制御し、それ以外は `/sw.js` が制御する。`/prep/sw.js` が入る前の端末では `/sw.js` が `/prep/compare` を制御することがあるが、この SW は `/prep` の画面にもその取得にも介入しないので、従来どおり（ネットのみ）になる。
- キャッシュ名は重ならない（`app-*` と `prep-*`）。互いの activate は自分の接頭辞の旧版だけを消す（受け入れテストで `prep-*` が残ることを確認）。
- 1つの土台へ寄せるときは：`/sw.js` の受け持ちに作業台の箇所URL（#643。旧 `/prep/compare`）を加え（入口とシェルの一覧を足す）、`prep-shell-*`→`app-shell`、`prep-data-*`→`app-text`／`app-dict`（同じ規則で振り分け）に引き取る。`/prep/sw.js` は、登録解除（`self.registration.unregister()`）と `prep-*` の削除だけをする中身に差し替えて残し、すでに入っている端末から外す。`compare-offline.js` の登録先を `/sw.js` に変える。

## 版上げの手順

- **`APP_VERSION`（シェル）**：`index.html` の読み込み（CSS・JS）を足す・外す・名前を変えるとき、アイコン・マニフェスト・UI 辞書のファイルが増減するときは、`sw.js` の `SHELL` を同じ並びに直し、`APP_VERSION` を1つ上げる。一覧と index.html がずれると `verify-offline-reader.cjs` が FAIL にする。中身だけの変更はネット優先なので上げなくても届くが、端末のシェルを強制的に入れ替えたいときにも上げてよい。
- **`TEXT_VERSION`／`DICT_VERSION`（データ）**：データの**形**が変わり、端末に残った古いデータと新しい画面が噛み合わなくなるとき（例：章の JSON の構造の変更、画面が新しい項目を前提にする変更）に上げる。中身の修正だけならネット優先で届くので上げなくてよい。上げると、その種類の旧いバケツが消え、利用者が開いた章は次に開いたときに取り直される（開いた章の記録は残る）。
- 上げると activate で `app-shell-v*`／`app-text-v*`／`app-dict-v*` のうち現在の版以外だけを消す。`prep-*`、他のキャッシュ、利用者の記録（IndexedDB）には触らない。新しい SW は待たずに有効化し（`skipWaiting`）、開いている画面も引き取る（`clients.claim`）。
- `sw.js` は `_headers` で `Cache-Control: no-cache` なので、版を上げた `sw.js` はブラウザの更新確認（ページを開いたとき）ですぐ届く。
- 版を上げたら `node tests/browser/verify-offline-reader.cjs` を流す（キャッシュ名は `sw.js` の定数から組み立てて検査し、版上げで旧版が消えて新しい版に切り替わることも、版を1つ上げた sw.js を配信して確かめる）。

## 確認

- `verify-offline-reader.cjs` 23/23 PASS：
  - 静的：版・バケツ名、シェルの一覧と index.html の一致、登録は1か所、`no-cache`、UI 辞書の文言
  - オンライン：SW の制御、3つのバケツ、自分の旧版だけを消して `prep-*`・他を残す、開いた章が text・全体データが dict、利用者の記録（owner=user）
  - オフライン：同じ章を開き直してリーダーが起動し、本文が一致（PC の ROM 1、モバイルの JHN 3、英語 UI の `/en/JHN/3`）。開いていない章は接続が必要な旨（リーダー内の章移動＝panel-pages.js の経路、直接開く＝boot.js の経路、英語 UI）。検索はオフラインで開けない
  - 範囲外：検索・/prep の画面の取得をキャッシュしない
  - 版上げ：`APP_VERSION` を上げた sw.js に更新すると `app-shell-v1` が消えて v2 に切り替わり、text・dict・利用者の記録は残る
  - オンラインの表示は SW の有無で同じ（EPH 1 の本文の DOM テキストが一致）
- 既存の29スイート：変更前後で結果が同じ（下の「回帰」）。
- 未確認：本番（Cloudflare Pages）・ブランチプレビューでの登録と更新、iPhone 実機（Safari の SW、ホーム画面から起動したときのオフライン起動）。

## 回帰

既存の29スイート（`package.json` の `test:*` から `:verbose` を除いたもの）を、同じ条件（ブラウザのスイート用に `python3 -m http.server 8765 --directory public`）で変更前（main 07b115cc3）と変更後に流し、結果が同じであることを確認した。

- 変更前後とも PASS（21）：re-phase2・re-phase5・re-stageA・re-stageB・flow-dom・re-stageD・re-syntax-completion・re-semantic-completion・re-flowtree-adapter・re-flowtree-adapter-realdata・re-apparatus・re-apparatus-ja・re-apparatus-reproduce（xmldom が無く SKIP 扱いで exit 0）・re-apparatus-ja-phase2・re-apparatus-ja-phase3・syntax-perfect-dramatic・syntax-registry-condition-links・syntax-evidence-gating・studypanel-evidence-notes・browser-evidence-notes・browser-selector-contract（browser-evidence-notes は SW が有効な状態でも PASS）
- 変更前から FAIL で、変更後も同じ件数・同じ箇所（8）：genitive（PASS 1878／FAIL 99）、re-phase1（1件）、re-phase3（2件）、re-stageE（1件）、re-apparatus-ja-auto（1件）、re-apparatus-rdggen（1件）、syntax-perfect-dramatic-compare、browser-layer3（同じ待ちでのタイムアウト）
- テストの実行で書き換わる生成物（`scripts/output/`・`apparatus-*-rdggen.json`）は main の内容に戻してあり、この変更には含めていない。
- /prep の受け入れテスト（`verify-compare-page.cjs`）も 107/107 PASS のまま。
