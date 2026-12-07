# moreskosh 訳文比較（拡張機能 v2）

閲覧中の聖書ページ（PRS／YouVersion／BibleGateway／moreskosh）の箇所に合わせて、ギリシャ語本文を節ごとに表示する Chrome 拡張（Manifest V3）。
旧 `extension/`（Greek Verb Analyzer、v1）を全面的に作り直したもので、画面は「箇所選択／取り込み／比較並列表示」の3つだけにする。

この版（0.1.0、キュー #563）は土台。

- パネルの枠：Shadow DOM。右上に開き、ヘッダーの空きをドラッグして移動、折りたたみ、✕で閉じる。ツールバーアイコンか Alt+Shift+G で開閉する。位置と開閉状態は `chrome.storage.local`（`gva2_ui`）に記憶する
- 箇所選択：ページの URL から箇所を読んで追従する（SPA の URL 書き換えも 600ms ごとに確認）。タイトルを押すと書・章・節のピッカー。◀ ▶ で節を移動する（章・書をまたぐ）
- ギリシャ語：表示中の節から章末まで、1節＝1ブロック。各ブロックに「ギリシャ語」の札つきの行を出す。語をタップすると、グロス・レンマ・語形を1行だけ出す。節番号を押すと、その節のブロックを選ぶ

取り込みと端末内保存・比較セットは #564、/prep 連携と書き出しは #565 で足す。訳の行は `GVA2View.compareHtml(chapter, from, entries)` の `entries`（`[{ label, verses: { 節: 本文 } }]`）を渡すと、各ブロックのギリシャ語の行の下に積む（無い節は「（未入力）」）。

## データと通信

- 本文データは同梱しない。`https://moreskosh.pages.dev/bible_data/nt/<BOOK>/<章>.json` を章ごとに GET する（background.js が取得し、content script へ渡す。閲覧中サイトの CSP・CORS の影響を受けない）
- 取得した章から text / after / lemma / morph / japanese / verse / tokenIndex だけを抜いて、章ごとにメモリに持つ。verse・tokenIndex は文字列なので Number() に直して比べる
- 取得に失敗した章はエラーの一文を出す（空のパネルにしない）
- サーバーへの通信はこの GET だけ。権限は `storage` と、`host_permissions` の `https://moreskosh.pages.dev/*` だけ
- 新約のみ。書ごとの章数は `books.js` の表（moreskosh の `public/bible_data/nt` の章ファイル数）

## ファイル

| ファイル | 役割 |
| --- | --- |
| `manifest.json` | MV3。content script の対象は prs.app／bible.com／biblegateway.com／moreskosh.pages.dev |
| `background.js` | 開閉（アイコン・ショートカット）と章データの取得 |
| `books.js` | 書の一覧・章数、URL → 箇所の解析（v1 の parsePageUrl を流用し、moreskosh の URL を追加） |
| `view.js` | 章データの整形（pickChapter）と比較表示の HTML（DOM に触れない純粋な関数） |
| `content.js` | パネル（Shadow DOM）、箇所の同期・ピッカー・節移動、語の詳細 |
| `icons/` | v1 のアイコンを流用 |
| `tests/verify-v2.cjs` | ヘッドレス Chromium に拡張を読み込んで確かめる検証 |

## 読み込み方（開発用）

chrome://extensions を開き、「デベロッパーモード」を ON にしてから、「パッケージ化されていない拡張機能を読み込む」でこの `extension-v2/` フォルダを選ぶ。

## 検証

```bash
node extension-v2/tests/verify-v2.cjs
```

既定では章データを本番（moreskosh.pages.dev）から取得する。`MOCK=1` を付けると、リポジトリの `public/bible_data` を返して確かめる。対応サイトのページは中身のない HTML に差し替えるので、サイトそのものには接続しない。
