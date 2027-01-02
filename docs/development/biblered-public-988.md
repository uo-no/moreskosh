# BibleRed の公開画面：色・旧約選択からの移動・ログイン不要（#988）

旧約39書のヘブライ語本文を、ログインなしで読む画面 `/biblered/{書}/{章}[/{節}]`。語義・割り当てのデータは変えていない。

## 1. 色

- 基はハイライトの赤 `--hl-red`（#eb6100）。白地での比は 3.36:1 で、文字には足りない。線・印だけに使う（`--br-main`）。
- 文字・ボタン・選択中は、同じ色相で暗くした `--br-ink`（#bd3d00）。白地 5.48:1、淡い地（`--br-tint`）4.84:1。
- 値は `public/css/tokens.css`、割り当ては `public/css/biblered.css`。この画面には FishGate の黄色を出さない。
- 語と詳細の形（`.red-*`）は `public/css/red-reader.css` に移し、FishGate の作業台と共通にした。中身は変えていない。

## 2. 行き来

- 入口は増やしていない。BibleGreen の箇所選択に前からあり、隠してあった「旧約聖書」を出した（PC のサイドメニュー）。スマホの箇所選択には、同じ区分の切り替えを付けた。重なる入口は無いので、消したものも無い。
- 旧約を選ぶと `/biblered/…` の同じ書・章（スマホは節まで）へ移る。ふつうのページ移動なので、戻る1回で元の箇所に戻る。スマホの箇所選択が積む履歴は、遷移先で置き換える。
- BibleRed の箇所選択で新約を選ぶと、BibleGreen の同じ箇所へ移る。
- 章の移動は履歴に1つ積む。節の選択は積まず、URL だけ直す。節を選ぶと、その節の文の構造が出る（#989。[biblered-syntax-989.md](biblered-syntax-989.md)）。
- 節番号は口語訳の番号。
- 相互の渡し（#995。初回だけの案内文は、これに置き換えて外した）：BibleRed のヘッダー右端の「七十人訳で見る」→ BibleGreen のギリシャ語表示（`/GR`）。BibleGreen の旧約のヘッダー右端の「ヘブライ語はBibleRed」（760px 以下は、旧約のときだけ題とこの渡しのヘッダーを出す）→ BibleRed。どちらもふつうのリンクで、戻るで元の画面に戻る。
- 番号の読み替え（#995）：詩篇・エレミヤ書などは日本語訳と七十人訳で章の番号が違うので、`app/state/ot-bridge.js` が `versemap.json` で同じ箇所へ渡す（`/biblered/PSA/23` ⇔ `/PSA/22/GR`）。BibleGreen の日本語訳の表示は日本語訳の番号なので読み替えない。
- BibleGreen の旧約の題は「（七十人訳）」を添える（日本語の画面）。
- 旧約の選択が出るのは日本語の画面だけ（BibleRed が日本語だけのため）。英語・スウェーデン語の画面は変わらない。
- 変えていないもの：BibleGreen の旧約の URL（`/GEN/1` など）は、これまでどおり七十人訳を開く。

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
| `/biblered`、無い書・章・節、小文字の書コード | 元の画面のまま（`noindex`） |
| 配信データが読めない・5秒で返らない | 元の画面のまま（`noindex`）。全章が同じ題で索引されることはない |
| `/api/biblered/…` | `X-Robots-Tag: noindex` のまま |

- 作り方：`public/biblered-page.html` の `robots` は残し、`public/_worker.js` の `bibleredPage()` が、配信データで章（と節）を確かめられたときだけ外す。静的ファイルは作らない（§3 の上限）。差し込んだ本文は画面には見えず、描画のときに置き換わる。
- 題と h1 の書名は `public/books.json`、本文は配信データの冒頭の節。説明には「語義は下書きを含みます」を必ず入れる。
- 章があるかは配信データで決める。`books.json` の章数は詩篇 151・ヨエル書 4 で、BibleRed（150・3）と違う。
- 書名の違い：サムエル記・列王記・歴代誌（上下）とコヘレトの7書は、画面の描画後の題・見出しが `book-data.js` の書名（「サムエル記 第一」「伝道者の書」など）に変わる。
- sitemap：`public/sitemap-biblered.xml`（929 URL。末尾のスラッシュなし）。`scripts/build-static-pages.cjs` が作り、`public/sitemap.xml` から指す。
- 語ごとのページは作っていない。語の選択は URL に出ない（検索ツールの結果から来たときだけ `?w=` が付く。[search-ot-990.md](search-ot-990.md)）。

## 5. 確かめ方

- `node tests/verify-biblered-worker.mjs`（Worker 単体。章のページは929章すべて）
- `node tests/verify-sitemap-languages.mjs`（sitemap に929章だけが載ること）
- `node tests/browser/verify-biblered.cjs`（未ログイン・ログイン済み、PC・スマホ幅。Supabase だけ模擬）

## 6. 配置の前後に見ること（未確認）

- Cloudflare の `SUPABASE_SERVICE_ROLE_KEY`（課金の Worker が使う値）で、Storage を読めるか。Preview にも設定があるか。無ければ画面は「読み込めませんでした」になる。
- バケットの中身が最新か（`hebrew/tools/upload-delivery.cjs --check`）。
- エッジのためおきが実際に効くか。iPhone の実機での表示。

## 7. 戻し方

このブランチの変更を revert する。データ・SQL・バケットには手を入れていないので、ほかに戻すものは無い。
