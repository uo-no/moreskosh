# BibleRed：色・読書画面への統合・ログイン不要の配信（#988・#1003）

旧約39書のヘブライ語本文を、ログインなしで読む `/biblered/{書}/{章}[/{節}]`。2027-01-02 から一時非公開（§2 の終わり）。語義・割り当てのデータは変えていない。

## 1. 色

- 基はハイライトの赤 `--hl-red`（#eb6100）。白地での比は 3.36:1 で、文字には足りない。線・印だけに使う（`--br-main`）。
- 文字・ボタン・選択中は、同じ色相で暗くした `--br-ink`（#bd3d00）。白地 5.48:1、淡い地（`--br-tint`）4.84:1。
- 値は `public/css/tokens.css`、割り当ても同じファイルの `:root[data-testament="ot"]`。この表示には FishGate の黄色を出さない。
- 語と詳細の形（`.red-*`）は `public/css/red-reader.css` に移し、FishGate の作業台と共通にした。中身は変えていない。

## 2. 読書画面は1つ（#1003）

赤専用の画面（`biblered-page.html`・`app/red/biblered-page.js`・`css/biblered.css`）は廃止した。`/biblered/…` も読書画面（`index.html`）で開き、書物で配色だけが替わる。

- 骨格（ヘッダー・下部バー・箇所と読み方の選択・案内の一文・下の詳細パネル・続きの章の読み足し）は新約と同じもの。ヘブライ語だけの部分は `public/app/red/hebrew-mode.js`（読み方の ID は `HEBREW_TEXT`）と `public/css/hebrew-mode.css`。
- 配色：`app-shell.js` の `_syncTestament` が `<html data-testament="ot|nt">` を付け、`tokens.css` の `:root[data-testament="ot"]` が差し色を赤系へ替える。七十人訳・口語訳で開いた旧約（`/GEN/1` など）も赤系になる。スマホの起動画面（緑）は製品の顔なので替えない。
- 書名は新約と同じ略し方（「申命 6章」）。タブの題は「申命 6章｜BibleRed」。
- 右書きはヘブライ語本文（`.red-text`）と、木・語の形だけ。画面は左書き。
- ヘブライ語の表示で出さないもの：言語の切り替え（日本語の画面だけのため）、使い方ガイド（新約の語を押す手順のため）、節のハイライトの一覧ボタン。

行き来：

- 箇所の選択で旧約を選ぶと `/biblered/…` の同じ書・章（スマホは節まで）へ移る。戻る1回で元の箇所に戻る。新約を選ぶと `/{書}/{章}` へ移る。
- 章の移動は履歴に1つ積む。節の選択は積まず、URL だけ直す。節を選ぶと、その節の文の構造が出る（#989。[biblered-syntax-989.md](biblered-syntax-989.md)）。スマホの全画面の詳細は、端末の「戻る」で詳細だけが閉じる。
- 七十人訳との行き来（#995）は、読み方の一覧（PC はサイドメニュー、スマホは下部バーの「読み方」）の「七十人訳で見る」「ヘブライ語で読む」。ヘッダー右端の渡し（「ヘブライ語はBibleRed」など）は無くした。
- 番号の読み替え（#995）：詩篇・エレミヤ書などは日本語訳と七十人訳で章の番号が違うので、`app/state/ot-bridge.js` が `versemap.json` で同じ箇所へ渡す（`/biblered/PSA/23` ⇔ `/PSA/22/GR`）。日本語訳の表示は日本語訳の番号なので読み替えない。ヘブライ語の節番号は口語訳の番号。
- 旧約を七十人訳・口語訳で開いているときは、題に「（七十人訳）」を添える（日本語の画面）。
- 旧約の選択が出るのは日本語の画面だけ。`/biblered/…` は、選んだ言語を変えずに日本語の画面で開く。

公開のゲート：`_worker.js` の `BIBLERED_PUBLIC`、`app-shell.js` の `_BIBLERED_PUBLIC`、`hebrew-search.js` の `BIBLERED_PUBLIC`（一時非公開の間は false）。false の間は、上の入口・印が出ず、`/biblered…` は 404、画面側も `/biblered` の URL を読まない。公開へ戻すのは #1005、旧約の読み方5つは #1004。

## 3. データの置き場と取得

| 案 | 判断 |
| --- | --- |
| `public/` に静的ファイルで置く | 不可。Cloudflare Pages の上限は無料で 20,000 ファイル。`public/` は 19,728、配置時に検索索引 67 が加わる。929 章を足すと超える |
| 公開バケットを作る | 本番の SQL が要る（この作業の範囲外） |
| **今の非公開バケットを Worker が読んで返す** | 採用。SQL・再アップロード・ファイルの追加が要らない。FishGate の読み方も変わらない |

- 置き場：Supabase Storage の非公開バケット `red-edition`（FishGate と同じもの）。
- 取得：`GET /api/biblered/{書}/{章}.json`（`public/_worker.js`）。サービスキーは Worker の中だけで使い、読める先は旧約39書の章に限る。ブラウザに5分、エッジに1時間ためる指定を付ける。
- 容量：39書・929ファイルで 98.82MB（gzip 17.12MB）。1章の中央値は約 95KB（gzip 約16KB）、最大 361KB（実測は [red-edition-ot-display.md](red-edition-ot-display.md)）。
- データを置き直したとき、最大で約1時間、前の版が出ることがある。
- 応答：形の違うパス 404、GET・HEAD 以外 405、鍵が無い 503、Storage の失敗 502。

## 4. 検索エンジン

出すのは章のページ（39書929章）だけ（#997）。節・語のページとしては出さない。

| URL | 応答 |
| --- | --- |
| `/biblered/{書}/{章}` | `noindex` なし。章の題・説明・正規 URL・OGP・h1・冒頭3節の本文が、JS なしで読める |
| `/biblered/{書}/{章}/{節}`、`?w=` など問い合わせ文字列付き、末尾のスラッシュ付き | 上と同じ中身。正規 URL は章の URL |
| `/biblered`、無い書・章・節、小文字の書コード | 読書画面のまま（`X-Robots-Tag: noindex`） |
| 配信データが読めない・5秒で返らない | 読書画面のまま（`X-Robots-Tag: noindex`）。全章が同じ題で索引されることはない |
| `/api/biblered/…` | `X-Robots-Tag: noindex` のまま |

- 作り方：`public/_worker.js` の `bibleredPage()` が、配信データで章（と節）を確かめられたときだけ `index.html` の題・説明・OGP を書き換えて返し、確かめられないときは `noindex` を付けて返す。静的ファイルは作らない（§3 の上限）。差し込んだ本文は画面には見えず、描画のときに置き換わる。
- 題と h1 の書名は `public/books.json`、本文は配信データの冒頭の節。説明には「語義は下書きを含みます」を必ず入れる。
- 章があるかは配信データで決める。`books.json` の章数は詩篇 151・ヨエル書 4 で、BibleRed（150・3）と違う。
- 書名の違い：描画後の題・見出しは、新約と同じく `book-data.js` の略し方（「申命 6章」「第一サムエル 1章」など）に変わる。
- sitemap：`public/sitemap-biblered.xml`（929 URL。末尾のスラッシュなし）。`scripts/build-static-pages.cjs` が作り、`public/sitemap.xml` から指す。
- 語ごとのページは作っていない。語の選択は URL に出ない（検索ツールの結果から来たときだけ `?w=` が付く。[search-ot-990.md](search-ot-990.md)）。

## 5. 確かめ方

- `node tests/verify-biblered-worker.mjs`（Worker 単体。章のページは929章すべて）
- `node tests/verify-sitemap-languages.mjs`（sitemap に929章だけが載ること）
- `node tests/browser/verify-biblered.cjs`（骨格の比較、未ログイン・ログイン済み、PC・スマホ幅、非公開のときの確認。Supabase だけ模擬し、公開のゲートはテストの中だけで開ける＝`tests/browser/lib/red-gate.cjs`）

## 6. 配置の前後に見ること（未確認）

- Cloudflare の `SUPABASE_SERVICE_ROLE_KEY`（課金の Worker が使う値）で、Storage を読めるか。Preview にも設定があるか。無ければ画面は「読み込めませんでした」になる。
- バケットの中身が最新か（`hebrew/tools/upload-delivery.cjs --check`）。
- エッジのためおきが実際に効くか。iPhone の実機での表示。

## 7. 戻し方

このブランチの変更を revert する。データ・SQL・バケットには手を入れていないので、ほかに戻すものは無い。
