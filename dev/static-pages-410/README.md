# 静的ページのデザイン改善サンプル（キュー #410）

状態：**サンプルのみ・未承認**。本番の `public/css/static-pages.css` と生成器 `scripts/build-static-pages.cjs` は変更していない。全ページの再生成・本番反映は、承認後に別アクションで行う。

## サンプル

| 種別 | 本番 URL | サンプル | 現行（比較用） |
| --- | --- | --- | --- |
| 語ページ | `/ja/word/G26/`（ἀγάπη） | `sample-word-G26.html` | `current-word-G26.html` |
| 章ページ | `/ja/book/JHN/1/`（ヨハネ 1章） | `sample-chapter-JHN-1.html` | `current-chapter-JHN-1.html` |

- 提案 CSS：`static-pages.css`（承認されたら `public/css/static-pages.css` をこれで置き換える想定）
- スクリーンショット：`screenshots/`（幅 1280px と 375px、現行とサンプルの両方）
- ローカルで開くとき：リポジトリを取得し、上の HTML をブラウザで直接開く（`../../public/css/tokens.css` を相対参照する）。ページ内リンク（アプリ本文・語ページ等）はサイトのルート絶対パスのため、ローカルでは辿れない。

## 内容・文言・URL が現行と同一であることの確認

サンプル HTML は、生成器の現行出力（`words/ja/word/G26/index.html`、`public/ja/book/JHN/1/index.html`）をそのまま複製し、**スタイルシートの参照 2 行だけ**をプレビュー用の相対パスに差し替えたもの。

```
$ diff words/ja/word/G26/index.html dev/static-pages-410/sample-word-G26.html
17,18c17,18
< <link rel="stylesheet" href="/css/tokens.css">
< <link rel="stylesheet" href="/css/static-pages.css">
---
> <link rel="stylesheet" href="../../public/css/tokens.css">
> <link rel="stylesheet" href="static-pages.css">
```

章ページも同じ 2 行のみの差分。また `node scripts/build-static-pages.cjs --check` は `changedFiles: 0`（コミット済みの生成物が生成器の現行出力と一致）。CSS の擬似要素で文字を足すこともしていない（語義の番号は従来の `<ol>` の番号の見た目を変えただけ、ヘッダーの丸は装飾）。

## 変えた点（見た目のみ）

1. **着地した人への案内**：上部のサイト名「Bible Green」をワードマーク風に強調し、スクロールしても上部に残す。「この章をアプリで読む」「この語の用例をすべて見る（Greekn）」をボタン表示に、用例ごとの「…をアプリで読む」を下線付きリンクとして整理。
2. **見出しの階層**：h1（語ページはギリシャ語見出し語を大きく、翻字・Strong 番号を従に）→ セクション見出し h2 は小さなラベル体＋区切り線、という 2 段に整理。
3. **タイポグラフィ**：ギリシャ語はセリフ体で一段大きく、訳文は一段小さく淡く。数値は等幅数字。
4. **余白**：本文幅を 720px に絞り、セクション間を広げる。用例はカード、出現形は罫線付きの行、章の頻出語はグリッド、前後の章は枠付きリンク。
5. **画面幅への対応**：480px 以下で見出し縮小・ボタン全幅・節番号を本文の上へ・頻出語 2 列・前後の章を縦積み。1024px 以上で上下の余白を拡大。印刷時はヘッダー固定を解除。
6. 値は `css/tokens.css` のトークンを参照（レイアウト幅・ブレークポイント等のみ生値）。新しいトークンは定義していない。
