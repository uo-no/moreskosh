# moreskosh ギリシャ語並列パネル（拡張機能 v2）

聖書サイト（PRS／YouVersion／BibleGateway／moreskosh）で開いている箇所に合わせて、新約聖書のギリシャ語本文を節ごとに表示する Chrome 拡張（Manifest V3）。
訳文を並べて比べるための土台として、ギリシャ語の行を 1節＝1ブロックで出し、同じ箇所で moreskosh の比較画面（/prep）を開けます。

## できること

- **パネル**：ページとは分離した（Shadow DOM）パネル。ツールバーのアイコンか Alt+Shift+G で開閉する（✕でも閉じる）。2つの表示を切り替えられる（ヘッダーの ◧／❐ ボタン）
  - **右に固定（既定）**：パネルを右端に固定し、ページ本体を左へ押し縮めて、本文と並べて見られる。左端のつまみをドラッグして幅を変えられる（280px〜画面の7割）
  - **フローティング**：ページに重ねて浮かべる。ヘッダーの空きをドラッグして移動、折りたたみができる
  - 表示の種類・幅・位置・開閉状態は `chrome.storage.local` に記憶する
- **箇所の同期**：開いているページの URL から箇所を読んで追従する。タイトルを押すと書・章・節を選べ、◀ ▶ で節を移動する（章・書をまたぐ）
- **ギリシャ語の表示**：章全体を、1節＝1ブロックで「ギリシャ語」の行を出す。選んだ節がハイライトされる。語を押すと、グロス・レンマ・語形を1行だけ出す
- **節の同期**（PRS／YouVersion／BibleGateway の上で、ヘッダーの ⇄ ボタンで切り替え。既定は ON）：サイトで読んでいる節（スクロール位置）やクリックした節にパネルが追従する。パネルで節番号を押す・◀ ▶ で動かすと、サイトがその節へスクロールする。節を知るために読むのは、節の識別子（PRS の id、YouVersion の data-usfm、BibleGateway の class 名）とその位置だけ
- **選択画面**：パネルを開くと、まず選択画面が出る（前回どの画面で閉じても、開く時はここから）。箇所はページの URL から自動で入り、その場で変えられる。行き先はボタン1回で移れる：単独表示（ギリシャ語を読む）／bible.com の上でだけ「1節で比較」（`https://www.bible.com/ja/bible/compare/LUK.2.7`）と「章を並べて比較」（`https://www.bible.com/ja/bible/1820/LUK.2.口語訳?parallel=1819`、訳の組は新共同訳・口語訳・リビングバイブル・新改訳第3版から選べて記憶される）／/prep で開く。単独表示の中にも「← 選択」と比較への切り替えを常に置く。bible.com へはリンクを作って新しいタブで開くだけで、bible.com の本文は読まない・取得しない。節の比較は bible.com 側の固定一覧（訳は選べない）
- **タブを揃える**（選択画面と単独表示のスイッチ。既定は OFF、設定として保存）：ON の間、パネルで箇所を変えると、開いている bible.com・PRS・BibleGateway の他のタブが、そのサイト自身の URL の形のまま同じ箇所へ移動する（タブの訳・版はそのまま）。粒度はサイト次第：bible.com は節まで、PRS と BibleGateway は章まで。ページは再読み込みになる。クリックやスクロールの模倣は使わず、URL を書き換えるだけ。操作したタブ自身と、対応外のサイト・箇所を持たないページには触れない。仕組み：箇所だけを `chrome.storage.local`（`gva2_navreq`）に書き、各タブの拡張が受けて自分の URL を書き換える（タブの一覧を読む権限は不要）
- **対応表示**：ヘッダーの「あ」ボタンで ON/OFF（既定は ON、状態は記憶）。ギリシャ語の各語の下に、moreskosh の bible_data の日本語グロスを小さく添えるインターリニア式。パネルの幅に合わせて折り返す。OFF ならギリシャ語だけの表示。語タップの詳細1行は今のまま
- **メモ**：表示中の節のメモを書ける欄（節を動かすとその節のメモに替わる。メモのある節には ✎ の目印）。保存先は `chrome.storage.local` の `gva2_memo` で、キーは「箇所｜表示方法｜訳の組」（例 `LUK.2.7|gloss|yv:1819`）、値は本人の文章だけ。表示方法は対応表示（gloss）かギリシャ語のみ（greek）、訳の組は閲覧中サイトの URL から読む（bible.com の版 ID、PRS・BibleGateway の版コード。URL に無ければ「-」）。別の組み合わせのメモは、同じ節の「別のメモ」から開ける。「一覧をコピー」「一覧を保存」で全メモをテキストに書き出せる（読み込みは未実装）
- **/prep で開く**：パネル下のボタンで、表示中の箇所の moreskosh 比較画面（`https://moreskosh.pages.dev/prep/compare?ref=LUK.2.1` の形）を新しいタブで開く

対応は新約のみ。対応サイトは prs.app、bible.com、biblegateway.com、moreskosh.pages.dev。

## できないこと

- **サイトに表示されている訳文を読み取ることはしません。** ページの本文テキストは読みません。読むのはページの URL と、節の位置を知るための節の識別子（要素の id・属性・class 名）とその位置・大きさだけです（ドックで本文を押し縮めるときも、要素の位置と大きさを見るだけです）。訳文の取り込み・保存・書き出しの機能もありません
- 旧約・七十人訳は扱いません

## プライバシー

- 利用者のデータの収集・送信はしません。
- ネットワークに出るのは、moreskosh の公開データ（`https://moreskosh.pages.dev/bible_data/nt/<書>/<章>.json`）を取得する GET だけです。閲覧中のページの内容・URL・利用状況は送りません。
- 「/prep で開く」は、リンクを新しいタブで開くだけです（箇所が URL に入ります）。
- 保存するのは、メモ（節ごと）、タブを揃える依頼（箇所だけ）、パネルの表示（右に固定／フローティング）・幅・位置・開閉状態・節の同期の ON／OFF、最後に開いた箇所だけで、`chrome.storage.local`（この端末のブラウザ内）に置きます。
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
| `site.js` | 閲覧中のページに触れる処理はここだけ：節の識別子と位置の読み取り、節へのスクロール、ドックでのページ本体の押し縮め（本文テキストは読まない） |
| `content.js` | パネル（Shadow DOM）、選択画面と bible.com 比較へのリンク、箇所の同期・ピッカー・節移動、ドックの切り替え、節の同期、語の詳細、「/prep で開く」、出典の表示 |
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
