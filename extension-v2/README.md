# moreskosh ギリシャ語並列パネル（拡張機能 v2）

聖書サイト（PRS／YouVersion／BibleGateway／moreskosh）で開いている箇所に合わせて、新約聖書のギリシャ語本文を節ごとに表示する Chrome 拡張（Manifest V3）。
訳文を並べて比べるための土台として、ギリシャ語の行を 1節＝1ブロックで出し、同じ箇所で moreskosh の比較画面（/prep）を開けます。

## できること

- **パネル**：ページとは分離した（Shadow DOM）パネルが右上に開く。ヘッダーの空きをドラッグして移動、折りたたみ、✕で閉じる。ツールバーのアイコンか Alt+Shift+G で開閉する。位置と開閉状態は `chrome.storage.local` に記憶する
- **箇所の同期**：開いているページの URL から箇所を読んで追従する。タイトルを押すと書・章・節を選べ、◀ ▶ で節を移動する（章・書をまたぐ）
- **ギリシャ語の表示**：表示中の節から章末まで、1節＝1ブロックで「ギリシャ語」の行を出す。語を押すと、グロス・レンマ・語形を1行だけ出す
- **/prep で開く**：パネル下のボタンで、表示中の箇所の moreskosh 比較画面（`https://moreskosh.pages.dev/prep/compare?ref=LUK.2.1` の形）を新しいタブで開く

対応は新約のみ。対応サイトは prs.app、bible.com、biblegateway.com、moreskosh.pages.dev。

## できないこと

- **サイトに表示されている訳文を読み取ることはしません。** ページの本文（DOM）には触れず、読むのはページの URL だけです。訳文の取り込み・保存・書き出しの機能もありません
- 旧約・七十人訳は扱いません

## プライバシー

- 利用者のデータの収集・送信はしません。
- ネットワークに出るのは、moreskosh の公開データ（`https://moreskosh.pages.dev/bible_data/nt/<書>/<章>.json`）を取得する GET だけです。閲覧中のページの内容・URL・利用状況は送りません。
- 「/prep で開く」は、リンクを新しいタブで開くだけです（箇所が URL に入ります）。
- 保存するのは、パネルの位置と開閉状態、最後に開いた箇所だけで、`chrome.storage.local`（この端末のブラウザ内）に置きます。
- 権限は `storage` と、`host_permissions` の `https://moreskosh.pages.dev/*` だけです。

## データの出典

- ギリシャ語テキスト：SBL Greek New Testament (SBLGNT)、CC BY 4.0
- 形態・解析データ：MACULA Greek Linguistic Datasets（© Biblica, Inc.）、CC BY 4.0
- 出典の詳細は、moreskosh リポジトリの `docs/DATA_LICENSE.md`（§2・§7）を参照

パネルの下にも同じ出典を表示します。

## 仕組み

- 本文データは同梱せず、章ごとに moreskosh の `bible_data` を GET する（background.js が取得し、content script へ渡す。閲覧中サイトの CSP・CORS の影響を受けない）
- 取得した章から text / after / lemma / morph / japanese / verse / tokenIndex だけを抜いて、章ごとにメモリに持つ。verse・tokenIndex は文字列なので Number() に直して比べる
- 取得に失敗した章はエラーの一文を出す（空のパネルにしない）

## ファイル

| ファイル | 役割 |
| --- | --- |
| `manifest.json` | MV3。content script の対象は prs.app／bible.com／biblegateway.com／moreskosh.pages.dev |
| `background.js` | 開閉（アイコン・ショートカット）と章データの取得 |
| `books.js` | 書の一覧・章数、URL → 箇所の解析（v1 の parsePageUrl を流用し、moreskosh の URL を追加） |
| `view.js` | 章データの整形（pickChapter）と比較表示の HTML（DOM に触れない純粋な関数） |
| `content.js` | パネル（Shadow DOM）、箇所の同期・ピッカー・節移動、語の詳細、「/prep で開く」、出典の表示 |
| `icons/` | アイコン（16・32・48・128） |
| `tests/verify-v2.cjs` | ヘッドレス Chromium に拡張を読み込んで確かめる検証（配布物には含めない） |

`view.js` の `compareHtml(chapter, from, entries)` は、`entries`（`[{ label, verses: { 節: 本文 } }]`）を渡すと、各ブロックのギリシャ語の行の下に訳の行を積む形になっている。この配布版は `entries` を渡さない。

## 読み込み方（開発用）

chrome://extensions を開き、「デベロッパーモード」を ON にしてから、「パッケージ化されていない拡張機能を読み込む」でこの `extension-v2/` フォルダを選ぶ。

## 検証

```bash
node extension-v2/tests/verify-v2.cjs
```

既定では章データを本番（moreskosh.pages.dev）から取得する。`MOCK=1` を付けると、リポジトリの `public/bible_data` を返して確かめる。対応サイトのページは中身のない HTML に差し替えるので、サイトそのものには接続しない。
