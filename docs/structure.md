# 構造の説明：画面・データ・配信のつながり

> 調べた時点：2026-12-23（UTC）、`main` の `59d02307b`。件数はこの時点の実測。
> 直し方・作り直し方・公開の手順は [maintenance.md](maintenance.md)。ディレクトリごとの責務と禁止事項は [architecture-rules.md](architecture-rules.md)、解析エンジンの層は [../CLAUDE.md](../CLAUDE.md) §6〜7。ここには写さない。

## 1. 全体図

```
GitHub main
  │ マージすると Cloudflare Pages が自動でデプロイする
  ├─▶ Pages「moreskosh」        public/ を配信（moreskosh.com）
  │      ├ _redirects   URL を各 HTML へ振り分ける（どれにも当たらない URL は index.html を 200 で返す）
  │      ├ _headers     CSP とキャッシュの指定
  │      ├ _routes.json Worker を通すパスの一覧
  │      └ _worker.js ─┬ /{ja,en,sv}/word/*  ─▶ Pages「moreskosh-words」（words/ を配信）
  │                    ├ /en・/sv の OGP 書き換え、/es は 410
  │                    ├ /ja/{書}/{章}[/{節}]：index.html に箇所名と口語訳の冒頭を差し込む
  │                    └ /api/billing/*      ─▶ Stripe・Supabase・Resend
  ├─▶ Pages「moreskosh-words」   words/ を配信（語ページ）
  └─▶ Pages「bible-text」        用途は未確認（コミットのチェックに出るだけで、リポジトリに設定がない）

ブラウザ ── 静的ファイルを読む ── public/
         └─ ログイン中の機能 ──── Supabase（認証・DB・Storage。定義は supabase/migrations/）
```

- デプロイ先の設定（ビルドコマンド、出力ディレクトリ、環境変数）は Cloudflare の管理画面にあり、リポジトリには無い。
- 本番の `search-index/` はリポジトリに無いのに配信されている。`meta.json` の `sourceVersion` が `main` の内容から作ったものと一致したので、デプロイ時に `node scripts/build-search-index.js` が走っている（設定の中身は未確認。手順は [search/prebuilt-index-migration.md](search/prebuilt-index-migration.md)）。

## 2. 画面（URL と担当ファイル）

`public/` 直下の HTML は 22 枚。URL との対応の正本は `public/_redirects`。

| URL | HTML | 主なスクリプト |
|---|---|---|
| `/`、`/{書}/{章}`、`/ja/…`・`/en/…`・`/sv/…`（上記以外すべて） | `index.html`（読書モード） | `app/state/` `app/loaders/` `app/renderers/` `app/ui/` `app/boot.js` |
| `/search`、`/ja/search` | `search-tool.html` | `app/search/search-tool.js`（旧約のヘブライ語は `hebrew-search.js`） |
| `/prep` | `prep-page.html`（案内） | `app/prep/` |
| `/prep/start`、`/prep/home` | `prep-start.html`、`prep-dashboard.html` | `app/prep/` |
| `/prep/{書}/{章}/{範囲}`（章全体は `/prep/{書}/{章}`） | `prep-workbench.html`（FishGate の作業台） | `app/compare/`、`app/red/` |
| `/pdf`、`/pdf/pricing` | `pdf-page.html`、`pdf-pricing-page.html` | `app/pdf/` |
| `/pastel`（`#collection`＝集まったもの） | `pastel-page.html` | `app/pastel/` |
| `/biblue`（試作。どこからもリンクしない） | `biblue-page.html` | `app/biblue/`（引用の表示は `app/pastel/`） |
| `/biblered/{書}/{章}`（旧約のヘブライ語。ログイン不要） | `index.html`（読書画面の「ヘブライ語で読む」） | `app/red/hebrew-mode.js`・`red-reader.js`（一時非公開。データは `/api/biblered/…`＝`_worker.js`。章・節の URL は、`_worker.js` が題・説明・正規 URL を入れる） |
| `/account`、`/account/student` | `account-page.html`、`account-student-page.html` | `app/account/`、`assets/js/account.js` |
| `/about` `/about-ntsdb` `/about-lxx` `/ntsdb-divided` `/ntsdb-license` `/privacy` `/terms` `/tokushoho` | 同名の `*-page.html` | 主に静的な HTML |
| `/{ja,en,sv}/word/{Strong}/` | `words/{lang}/word/{Strong}/index.html`（生成物） | なし（JS なしで読める） |
| `/{ja,en}/book/{書}/{章}/` | `public/{lang}/book/…`（生成物） | なし |
| `/ja/blog/…` | `public/ja/blog/…`（生成物） | なし |

- `/fish-gate` は `/prep` へ 301。`/es…` は Worker が 410 を返す（[development/es-private.md](development/es-private.md)）。`public/es/` と `words/es/` はデータを残してあるだけ。
- 単独で開く画面：`bookmarklet.html`、`design-system.html`。
- 共通部品：`css/tokens.css`（色・寸法の正本）、`css/layout.css`、`css/components.css`、`assets/js/`（`i18n.js`・`shared-ui.js`・`morph-decoder.js`・`account.js` など）。解析エンジンは `core/`。
- Service Worker は2つ：`public/sw.js`（読書モード）と `public/prep/sw.js`（`/prep`）。仕組みは [development/offline-foundation.md](development/offline-foundation.md)。

## 3. データ（どこから来て、どこに置くか）

`scripts/` 配下の生成器の一覧と入出力は [../scripts/README.md](../scripts/README.md) §2-C が正本。出典とライセンスは [DATA_LICENSE.md](DATA_LICENSE.md)。

### 3-1. 聖書本文

| データ | 置き場（`public/` 配下） | 実測 | 出どころと生成 |
|---|---|---|---|
| ギリシャ語新約（語ごと） | `bible_data/nt/{書}/{章}.json` | 27書・260章（260ファイル） | MACULA Greek SBLGNT から再構成（DATA_LICENSE §2）。**生成器はリポジトリに無い**＝原本として扱い、表示の都合で書き換えない |
| 七十人訳（読書モード） | `bible_data/lxx/{書}/{章}.json` | 39書・931章 | DATA_LICENSE §7-7。生成器はリポジトリに無い。strong 欄だけは `scripts/fill-lxx-strong.cjs`（入力 `bible_data/strong_dict.json`・`bible_data/nt/`・`scripts/data/lxx-strong/lemmas.json`）で作り直せる（#832）。語に tokenId・verse 欄は無く、読書モードが章の読み込み時に補う（`app/loaders/data-loaders.js` の `_withTokenIds`、#818） |
| 翻訳本文 | `translations/{訳}/{書}/{章}.json` | JA1955・BUN は各66書・1,189章。WEB・RVR1909・KARLXII1873 は各27書・260章 | 取り込み元は DATA_LICENSE §7-2・§7-5。取り込みは一度きりで、生成器は無い |
| 書の一覧 | `books.json` | NT 27書・260章、OT 39書・931章 | 手で管理 |
| 七十人訳 Swete 版（FishGate 用） | `assets/data/lxx-swete/` | — | `scripts/lxx-swete/build.cjs`。入力（First1KGreek・GLAUx）はリポジトリの外。[../scripts/lxx-swete/README.md](../scripts/lxx-swete/README.md) |

### 3-2. 辞書（NTSDB ほか）

```
assets/data/igsd/lemmas/*.json（1ファイル＝1見出し語。手で直す正本）
  ├─ build-igsd-index.cjs ─▶ index.json・sense-map.json・sense-map-gi.json
  │     ├─ build-igsd-sense-distribution.cjs ─▶ 書物別・著者別の分布
  │     ├─ build-igsd-reverse.cjs ─▶ 逆引き reverse-*.json
  │     ├─ build-static-pages.cjs ─▶ words/（語ページ）・public/{ja,en}/book/・sitemap-pages-{ja,en,sv}.xml・sitemap-pastel.xml・sitemap-biblered.xml
  │     └─ build-booklet-data.cjs ─▶ assets/data/booklet/（/pdf の冊子）
  └─ build-igsd-divided.cjs ─▶ divided.json ─ build-divided-page.cjs ─▶ /ntsdb-divided

assets/data/abbott-smith.tsv（手で直す正本）
  └─ build-abbott-smith-entries.cjs ─▶ abbott-smith/{Strong}.json（5,435ファイル）・keys.json
```

- 見出し語は 4,812、語義は 7,092（`build-igsd-reverse.cjs --check` の出力）。
- `assets/data/lexicon/lexicon-lite.json` の語数（`count`）と項目の有無は、`build-lexicon-lite.cjs` で新約原文に合わせる（`--check` で差の確認）。全体を一から作る生成器は無く、グロス・説明の欄の作り方は未確認。
- `gloss/`、`gloss-token/`、`alignment/` は、生成器がリポジトリに見当たらない（作り方は未確認）。
- 固有名詞：`proper-nouns/drafts/` → `build-booklet-data.cjs` → `assets/data/proper-nouns/identifications.json`。
- 意味領域：`semantic-domains/` → `build-sense-domains.cjs` → `assets/data/igsd/sense-domains.json`。
- 赤版（旧約39書）：`hebrew/`。配信物は Supabase の非公開バケットで、`public/` には置かない（[../hebrew/README.md](../hebrew/README.md)）。FishGate はログインして直接、BibleRed は Worker 経由でログインなしで読む（[development/biblered-public-988.md](development/biblered-public-988.md)）。

### 3-3. 解析・注記・参照

| データ | 入力 → 出力（`assets/data/` 配下） |
|---|---|
| 文の構造 | `work/SBLGNT/lowfat/*.xml` → `flow-tree/`・`sr/` |
| 本文批判の注 | `work/apparatus/sblgnt_tei.xml` → `apparatus*.json` |
| FishGate の「調べる」 | `bible_data/nt`・`sr/` → `lookup/` |
| 並行箇所・相互参照 | UBS・OpenBible の外部ファイル → `parallels/`・`related-passages.json`・`xrefs/` |
| PasteL の引用（教父・ヨセフス） | 作業ブランチ `work/pastel-translation` → `pastel/`（[development/pastel-index.md](development/pastel-index.md)） |
| PasteL の箇所の特定（口語訳の全文） | `translations/JA1955/` → `pastel-text/`（[development/pastel-page.md](development/pastel-page.md) §4） |
| 検索索引 | `bible_data/` → `public/search-index/`（コミットしない。67ファイル・約183MB、生成は約15秒）。旧約のヘブライ語は `hebrew/` → `public/search-index/hebrew/`（57ファイル・約15MB。[development/search-ot-990.md](development/search-ot-990.md)） |
| ブログ | `tools/blog/content/` → `public/ja/blog/`（[../tools/blog/README.md](../tools/blog/README.md)） |
| ロードマップ・更新情報 | `roadmap.json`・`changelog.json`（手で直す） |

## 4. 利用者のデータと秘密の値

- 端末内：`localStorage`（`assets/js/app-storage.js`）と IndexedDB。
- ログイン中：Supabase。テーブルと権限の定義は `supabase/migrations/`、検査は `supabase/tests/`。
- 秘密の値はリポジトリに書かない。置き場は Cloudflare Pages の環境変数（`_worker.js` が読む `env.*`：`SUPABASE_SERVICE_ROLE_KEY`、`STRIPE_*`、`RESEND_API_KEY`、`ALERT_EMAIL` など）。各値の扱いは [development/billing.md](development/billing.md)・[development/ops-events.md](development/ops-events.md)。
