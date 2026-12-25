# 保守の手引き

> 調べた時点：2026-12-23（UTC）、`main` の `59d02307b`。どこに何があるかは [structure.md](structure.md)。

## 1. はじめに（手元で動かす）

```bash
npm ci
python3 -m http.server 8765 --directory public     # http://127.0.0.1:8765/
```

- この簡易サーバーは `_redirects`・`_headers`・`_worker.js` を適用しない。`/prep` などの URL は `prep-page.html` のようにファイル名で開く。振り分けや CSP まで確かめるときはプレビュー（§5）を使う。
- Node は 18 以上（`package.json`）。

## 2. 画面の文言を直す

### 2-1. 直す場所

| どの文言か | 直す場所 |
|---|---|
| アプリ画面の日本語 | コード中の `T('キー', '日本語')` の第2引数。HTML の `data-i18n` を持つ要素は中の文字 |
| 同じ文言の英語・スウェーデン語 | `public/assets/i18n/en.json`・`sv.json` の同じキー |
| 使い方・出典とポリシー（長文） | 日本語は `public/app/ui/app-shell.js`、他の言語は各辞書の `page.howto`・`page.appinfo` |
| `/about` `/privacy` `/terms` `/tokushoho` など | 各 `public/*-page.html`（日本語を直接書いてある） |
| 語ページ・章ページ | `scripts/build-static-pages.cjs` を直して再生成（`words/`・`public/{ja,en}/book/` は直接直さない） |
| 判断が分かれる箇所の一覧 | `scripts/build-divided-page.cjs` を直して再生成 |
| ブログ | `tools/blog/content/` の Markdown を直して再生成 |
| 語義の日本語・英語ラベル | `public/assets/data/igsd/lemmas/*.json` を直して §3 の順に再生成 |

- 辞書にキーが無い言語では日本語が出る（`assets/js/i18n.js`）。
- スペイン語（`es.json`）は非公開で眠らせてある。直さなくてよい（[development/es-private.md](development/es-private.md)）。

### 2-2. 手順

1. 直したい文言を全部の場所で探す：`git grep -n '直したい文言' -- public scripts tools`
2. キーがあれば、そのキーでも探して各言語の辞書を合わせる：`git grep -n 'キー名' -- public`
3. 固定した文言を検査しているテストを探す：`git grep -n '直す前の文言' -- tests scripts`。該当があればテストも直す（`/about` は `tests/browser/verify-about.cjs`、規約類は `verify-legal-pages.cjs`）。
4. 生成元を直した場合は再生成し、`git diff --stat` で想定したファイルだけが変わったことを見る。

## 3. 入口（ボタン・リンク・メニュー）を増やすとき

増やす前に、同じ行き先や同じ働きの入口がすでに無いかを確かめる。

1. 行き先で探す（例は `/prep`）：

   ```bash
   git grep -nE "href=[\"'](/(ja|en|sv))?/prep([\"'/?#]|$)|(location\.href|location\.assign\().*'/prep" -- public ':!public/*/book' ':!public/*/blog'
   ```

2. 呼び名で探す（日本語とキー）：`git grep -n '呼び名' -- public/app public/*.html public/assets/i18n`
3. 既知の重複と表記ゆれは [audits/2026-12-24-inventory.md](audits/2026-12-24-inventory.md) §3。
4. 重ならないことを仕様に1行書く（[architecture-rules.md](architecture-rules.md) の設計原則）。
5. 入力欄・ボタン・カード・メニュー項目は共通部品を使い、`node tests/verify-shared-parts.cjs` を通す。

## 4. データを作り直す

生成器の一覧は [../scripts/README.md](../scripts/README.md) §2-C。

### 4-1. 共通の手順

1. 正本（手で直すファイルか生成器）を直す。生成物を直接直さない。
2. 生成器を実行する。
3. `git diff --stat` と中身を見て、想定した差分だけか確かめる。
4. `--check` がある生成器は、実行して終了コード 0 を確かめる。

辞書の見出し語・語義を直したときの順：

```bash
node scripts/build-igsd-index.cjs
node scripts/build-igsd-sense-distribution.cjs --expect-total 97165   # 割り当て総数が変わる直しなら、新しい数にする
node scripts/build-igsd-reverse.cjs
node scripts/build-igsd-alias.cjs
node scripts/build-igsd-divided.cjs && node scripts/build-divided-page.cjs
node scripts/build-static-pages.cjs
node scripts/build-booklet-data.cjs
node scripts/check-igsd-unassigned.cjs
node scripts/check-booklet-parity.cjs
node scripts/lxx-swete/sense-index.cjs        # 見出し語を増減したとき
node scripts/build-lookup-index.cjs           # --check で差が出るとき
```

`abbott-smith.tsv` を直したら、次を順に実行する。

```bash
node scripts/build-abbott-smith-entries.cjs
node scripts/build-lexicon-lite.cjs
node scripts/build-gloss-en-senses.cjs
node scripts/build-igsd-etymology.cjs
node scripts/build-reading-lexicon.cjs
node scripts/build-static-pages.cjs
```

同じ番号の行が2つあるとき、どちらを使うかは `assets/data/lexicon/dict-other-word.json` の `duplicates` に書く（#824）。書いていない重複があると、上の生成器は止まる。
番号の行が別の語のとき（`entries`、#825）と、1つの番号を2語で使い説明を語ごとに分けるとき（`split`、#837）も同じファイルに書く。元の行に無い説明や短い意味を語ごとに書くとき（`words`、#844）も同じ。見出し語の取り違えは、本文データではなく訂正表 `public/app/state/nt-corrections.js` で直す。語の詳細の見出しと短い意味を語ごとに分ける番号は `scripts/build-reading-lexicon.cjs` の `SPLIT_WORD_IDS`。

### 4-2. 改行コードと末尾の改行

- データには CRLF のファイルと LF のファイルが混ざっている。Git に CRLF のまま入っているのは 370 ファイル（`bible_data/nt` 260＝全部、`bible_data/lxx` 58／931、`translations/JA1955` 50／1,189、ほか 2）。確かめ方：`git ls-files --eol public/bible_data | grep crlf`。
- 末尾に改行の無い JSON も多い。
- スクリプトやエディタで書き直すと、中身が同じでも全行の差分になることがある。元の改行と末尾をそのまま保つ。`git diff --stat` の行数が直した量より大きければ疑う。

### 4-3. 再生成すると日付や中身が変わる生成器（2026-12-23 に使い捨ての複製で実行して確認）

| 生成器 | 起きること |
|---|---|
| `build-sr.cjs --all` | 260ファイルの `source.buildDate` が今日になる（1CO 1章で中身を比べ、全体でも変わった項目は `buildDate` だけ） |
| `build-apparatus*.cjs`、`build-reading-lexicon.cjs` | 生成日の行が今日になる |
| `build-apparatus-lem-ja.cjs`・`-rdg-ja.cjs`・`-lem-en.cjs` | 日付のほか、**置いてあるファイルと中身が違う**（日本語の lem 9件／6,929、rdg 8件／6,788、英語の lem 1件／6,929）。置いてある方が `bible_data` より古い。直すときは差分を確かめてから |
| `build-gloss-sv-senses.cjs` | `G127a.json` の形を受け付けず停止する（今は作り直せない） |
| `build-flow-tree.cjs` | 出力先を消してから書く。先に `--dry` |

日付だけの差分はコミットしない（`git checkout -- <ファイル>`）。

### 4-4. 件数の数え方

数は必ず分母と数えた対象を添える。

| 数えたいもの | 数え方 | 2026-12-23 の値 |
|---|---|---|
| 章 | `find public/bible_data/nt -name '*.json' \| wc -l` | 新約 260、七十人訳 931、口語訳 1,189 |
| 新約の語（トークン） | `build-booklet-data.cjs --check` の `NT tokens` | 137,741 |
| 検索索引の語 | `search-index/meta.json` の `tokenCount` | 617,364（新約＋七十人訳） |
| 見出し語と語義 | `build-igsd-reverse.cjs --check` | 見出し語 4,812（1語が複数の Strong を束ねる）、語義 7,092（2026-12-24、#822 の後） |
| 語ページ | `ls words/ja/word \| wc -l` | ja・en・sv 各 4,812（2026-12-24、#822 の後。es の 4,800 は非公開で残置） |

- 「見出し語の数」と「Strong 番号の数」と「語義の数」は別のもの。
- 公開ページ「NTSDB について」（`public/about-ntsdb-page.html`）の件数と割合は手書き。割り当て（`assets/data/igsd/lemmas/`）を変えたら `node scripts/audit-data-integrity.cjs --show B25 30` を実行し、該当があればページの文を直す。
- **ファイル数の上限に注意**：Cloudflare Pages は1プロジェクト 20,000 ファイルまで（`build-static-pages.cjs` の冒頭の記述）。`git ls-files public | wc -l` は 19,696、`words` は 19,202。`public/` はデプロイ時に検索索引 67 ファイルが加わるので、残りは約 240。ファイルを多数増やす変更の前に必ず数える。

## 5. 公開の手順

### 5-1. プレビュー

ブランチを push すると Cloudflare Pages がプレビューを作る。

```
https://<ブランチ名を整えたもの>.moreskosh.pages.dev/
```

整え方：小文字にして、英数字以外を `-` にし、先頭28文字、末尾の `-` を除く（`.github/workflows/search-phrase-preview-test.yml` と同じ規則）。

- プレビューの語ページは、同じブランチ名の `moreskosh-words` のプレビューから出る。無ければ**本番の**語ページが出る（`_worker.js`）。
- プレビューの Supabase は本番と同じ接続先（`assets/js/account.js` に固定）。テストの操作で本番のデータを触らないこと。

### 5-2. テスト

`npm run` の一覧は `package.json`、直接実行するものは `scripts/README.md` §2、画面の検査は `tests/`。CI は `.github/workflows/` の6本。
画面を変えたら、主要動線と見た目の自動比較（`npm run test:flows`・`npm run test:visual`。[testing.md](testing.md)）も流す。意図して見た目を変えたときは基準画像を撮り直す。
変更した範囲のテストは、**直す前の状態でも実行して**、もともと落ちるものと区別する。

シェルの構成を変えたときは版を上げる：`public/sw.js` の `APP_VERSION`（[development/offline-foundation.md](development/offline-foundation.md)）、`/prep` は `public/prep/sw.js` の `SHELL_VERSION`。

Supabase の SQL（`supabase/migrations/`）は自動では流れない。SQL Editor で実行してから、それを前提とする画面を公開する。

### 5-3. 本番への反映と確認

`main` へのマージで本番へ反映される。完了はコミットのチェックで見る。

```bash
gh api repos/uo-no/moreskosh/commits/<SHA>/check-runs --jq '.check_runs[] | [.name,.conclusion,.completed_at] | @tsv'
```

マージのコミット時刻からデプロイ完了まで（直近の5件で実測）：`moreskosh` は約1.5〜3分、`moreskosh-words` は約3.5〜6.5分。**語ページは本体より遅れて変わる。**

確認で気をつけること：

- **HTTP 200 は目印にならない。** 存在しないファイルの URL にも `index.html` が 200 で返る（`_redirects` の末尾）。中身か `content-type` で確かめる。
- 目印は「今回の変更で初めて現れる文字列」を、「その文字列を実際に配っているファイル」で探す。前からある言葉や、画面の JS が組み立てる文言（HTML を取得しても入っていない）は使わない。
- ファイルを丸ごと比べるのが確実：

  ```bash
  curl -s https://moreskosh.com/app/boot.js | sha1sum
  git show origin/main:public/app/boot.js | sha1sum
  ```

- 検索索引は `https://moreskosh.com/search-index/meta.json` の `generatedAt`。
- キャッシュ：HTML・JS・CSS・データ・フォントは `max-age=0, must-revalidate`（2026-12-23 に本番のヘッダーで確認）。`/es` の 410 は1時間。
- 開いたままのタブは古い JS を持っている。再読み込みして見る。Service Worker はネット優先だが、つながらないときは古いキャッシュが出る。

### 5-4. 元に戻す

該当のマージを打ち消すコミットを `main` に入れる（`git revert -m 1 <マージのSHA>` を別ブランチで行い PR にする）。データベースの変更は戻らない。Cloudflare の管理画面から以前のデプロイに戻す操作は、この手引きでは未確認。
