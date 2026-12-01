# 静的ページのデザイン改訂サンプル 第2ラウンド（キュー #436）

状態：**サンプルのみ・未承認**。本番の `public/css/static-pages.css` と生成器 `scripts/build-static-pages.cjs` は変更していない。全ページの再生成・本番反映は、承認後に別アクションで行う。第1ラウンド（#410、不採用）は `dev/static-pages-410/` に残してある。

第1ラウンドへのユーザー判断：「デザインが古くさく見える。説明文を足すのではなく、読まなくても分かるデザインにしたい」。今回の方針は、本文アプリの見た目に寄せることと、アプリへの導線をページ上部に置き、押せることが一目で分かる形にすること。

## サンプル

| 種別 | 本番 URL | サンプル | 現行（比較用） |
| --- | --- | --- | --- |
| 語ページ | `/ja/word/G26/`（ἀγάπη） | `sample-word-G26.html` | `current-word-G26.html` |
| 章ページ | `/ja/book/JHN/1/`（ヨハネ 1章） | `sample-chapter-JHN-1.html` | `current-chapter-JHN-1.html` |

- 提案 CSS：`static-pages.css`
- スクリーンショット：`screenshots/`（幅 1280px と 375px、現行とサンプル）
- ローカルで見るとき：リポジトリのルートで静的サーバーを起動し、`/dev/static-pages-436/sample-*.html` を開く。CSS が相対パスで `public/` 内のトークンとフォントを読むため、ファイルを直接開くとフォントが効かない場合がある。

## 取り入れたアプリ側の見た目

調べたもの：`public/index.html` のインライン CSS、`css/components.css`、`css/tokens.css`、`assets/fonts/fonts.css`。ローカルで動かしたアプリの画面（ヨハネ 1章、PC とスマートフォン）も確認した。

| 要素 | アプリ側の出どころ | 静的ページでの使い方 |
| --- | --- | --- |
| 書体 | `fonts.css`（自前配信の Noto Sans JP / Noto Serif JP / Gentium Plus）、`--font-ui` / `--font-prose` / `--font-greek` | UI は Noto Sans JP、日本語訳はアプリ本文と同じ Noto Serif JP、ギリシャ語は Gentium Plus。CSS の `@import` で読み込むので HTML は変えない |
| ヘッダー | `.app-header`（高さ 51px・白・下罫線 `--border`）、モバイルでは見出しを中央寄せ | 同じ高さと罫線で上部に固定。モバイルではサイト名を中央寄せ |
| 節の組 | `.v-num`（12px・淡色・左の余白）と本文の広い行間（`--line-height-reading-ja`） | 節番号を左の余白に小さく置き、訳文はアプリと同じ行間 |
| 主ボタン | FAB と初回ガイド（`--accent` の緑・pill 形・影） | 「この章をアプリで読む」「この語の用例をすべて見る（Greekn）」 |
| 副ボタン | ピークカードの「詳しく見る」（`.word-peek-more`：`--highlight-light` の面・緑の文字・角丸 4px・600） | 用例ごとの「…をアプリで読む」 |
| チップ・pill | 語チップ `.wlv-chip`（pill・ホバーで `--accent-light`）、言語切替 `.lang-dd-btn`（白・細い罫線・pill） | 「この章の頻出語」はチップ（チップ全体を押せる）、前後の章は白い pill、Strong 番号は小さな pill |
| 見出しラベル | `.ui-section-label`（12px・600・字間 `--tracking-label`・`--text-hint`） | 各セクションの h2 |
| カード | `.ui-card`（白・`--border`・`--radius-m`） | 用例 |
| 選択行の左バー | ピークカードで選択中の行・`.reading-block` の左罫線 | 語義の各項目 |
| 音訳 | `.translit`（斜体・淡色） | 見出し語の音訳 |

## アプリへの導線を上に置く方法

`.sp-main` を縦並びの flex にし、`order` で「見出し → 導線（`.sp-bridge`）→ 本文 → 前後の章」の順に表示する。章ページの導線はもともと見出しの直後にある。語ページの Greekn へのリンクは HTML では末尾にあるが、画面上は見出しのすぐ下に出る。

注意：`order` で変わるのは表示上の位置だけ。スクリーンリーダーの読み上げ順と Tab キーでの移動順は HTML の順のまま（語ページの Greekn リンクは最後）になる。読み上げ順も揃えるには、承認後に生成器の出力順を入れ替える必要がある。この入れ替えは HTML の並びを変えるので、別途判断が要る。

## 内容・文言・URL が現行と同一であることの確認

サンプル HTML は生成器の現行出力の複製で、差し替えたのは**スタイルシートの参照 2 行だけ**。`<body>` 以下はバイト単位で同一（md5 一致）。

```
$ diff public/ja/book/JHN/1/index.html dev/static-pages-436/sample-chapter-JHN-1.html
17,18c17,18
< <link rel="stylesheet" href="/css/tokens.css">
< <link rel="stylesheet" href="/css/static-pages.css">
---
> <link rel="stylesheet" href="../../public/css/tokens.css">
> <link rel="stylesheet" href="static-pages.css">
```

語ページも同じ 2 行だけの差分。CSS の擬似要素で文字は足していない（ヘッダーの丸とチップの押せる範囲を広げる `::after` は、どちらも文字のない装飾）。

## 本番適用時のメモ（承認後）

- `@import` のパスは `/assets/fonts/fonts.css` に変える。中継の対象は `/{ja,en,es}/word/*` だけで、`/assets/*` は本体プロジェクトから配信される（`public/_worker.js`）。そのため語ページからでもこのパスで解決する見込みだが、本番での実地確認はしていない。
- `:has()` を使っている（頻出語チップのホバー）。対応していないブラウザではホバー表示が出ないだけで、表示や操作には影響しない。
