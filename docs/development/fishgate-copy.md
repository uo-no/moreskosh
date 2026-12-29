# FishGate Phase A・A5：出力先ごとの整形（最小形）（キュー #686）

> **#935（2026-12-29）で、記録タブのコピーのボタンは「書き出す」→「この箇所」の一覧へ移した。** 中身の並びも節ごとに変わった。今の形は [fishgate-place-export-935.md](fishgate-place-export-935.md)。以下は #686・#689 の時点の記録。
>
> 状態：実装済み（PR 作成時点）。マージは本人の合図待ち。
> 本人の決定（2026-12-16）：コピーは箇所単位、置き場所は記録タブ、語カードは語義＋出典＋リンクまで（用例なし）、ボタン名は下の2つ。

## 1. 目的と位置づけ

FishGate は原稿を書く場所ではなく、備える場所。原稿は Word／Pages／Notion など外にある。記録を開いている原稿へその場で貼れるように、記録タブにコピーを2形だけ足した。既存の書き出し（/account の .txt／.docx／JSON、FishGate の「書き出す」）はそのまま。

| ボタン | クリップボードに入れるもの | 行き先 |
|---|---|---|
| 書式つきでコピー（Word・Pages向け） | text/html（見出し・段落・箇条書き・リンク・強調だけ）＋ text/plain（そのまま読める形） | Word・Pages・Google ドキュメント |
| Markdownでコピー（Notion・Obsidian向け） | text/plain（Markdown） | Notion・Obsidian |

## 2. 中身

単位は箇所（記録タブで開いている箇所＝記録タブに出ている行と同じもの）。並びは両形共通で、無い項目は節ごと出さない。

1. 箇所名（見出し。FishGate のその箇所の URL＝`/prep/…` へのリンク）
2. 自分の訳文（記録タブに出ているもの）
3. 自分のメモ
4. 語カード：見出し語・Strong 番号・語義（記録タブと同じく今の辞書の語義の名前。候補の集合は1つに決めず候補を全部「候補」として並べる）・出典「NTSJA（2026年版）」（語ページ `/ja/word/<Strong>/` へのリンク）。用例・定義文は入れない。
5. 記録した相互参照／記録した並行箇所：出典ごとの別節。注記の文は書き出し（`account-export.js` の `LINK_SECTIONS`）をそのまま使い、CC BY-SA 4.0 の注記は並行箇所の節にだけ置く。

- 利用者の本文は一字も変えない（Markdown でも記号を逃がさない。HTML では逃がすだけで、改行は `<br>`）。
- リンクは既存の URL だけ。語ページに語義ごとのアンカーは無いので、語ページへのリンクまで（アンカーを作らない）。
- コピーは端末のクリップボードへ渡すだけで、通信は起きない（自分の訳文もこの端末の外へ出ない）。保存先の凍結文言は変えていない。
- 課金状態では止めない（記録が見られる状態ならコピーできる）。
- 記録が無い箇所ではボタンを出さない（コピーできる中身が無ければ組み立ては null）。

## 3. 失敗時

Clipboard API（`navigator.clipboard.write`／`writeText`）が拒否・非対応のときは、copy イベントで同じ型を入れる旧い方法を試す。それも失敗したら、成功表示は出さず、記録タブの中に「コピーできませんでした…」と、選んでコピーできる文（textarea。全選択した状態）と「閉じる」を出す。

成功したら知らせを1つ：「ローマ人への手紙 1:1–7の記録を書式つきでコピーしました。」／「…をMarkdownでコピーしました。」

## 4. 実装

| ファイル | 変更 |
|---|---|
| `public/app/compare/compare-copy.js`（新規） | 組み立て（DOM・通信に触れない。Node から検証できる） |
| `public/app/compare/compare-page.js` | 記録タブにボタン2つ、クリップボードへの書き込み、失敗時の代わりの文 |
| `public/app/account/account-export.js` | `LINK_SECTIONS`（注記の文）を公開するだけ。書き出しの中身は不変 |
| `public/prep-workbench.html` | スクリプト1行・CSS 4行 |
| `public/prep/sw.js` | シェルに `compare-copy.js` を足し、`SHELL_VERSION` 6 → 7 |

## 5. 判断事項（仕様どおりにできなかった点。勝手に変えていない）

1. **出典のページ番号（p.○○）**：辞書 PDF のページ番号のデータが実行時に無く、語カードの `citation` は保存時から null（`compare-data.js` の既存方針「推測で埋めない」）。そのため出典は「NTSJA（2026年版）」までで、記録の行に「p.12」のような citation が入っている場合だけページを付ける。ページ番号を出すには、版ごとの「Strong・語義 → ページ」の表を ntsja-book の組版から出して runtime データに置く別作業が要る。
2. **自分の訳文の範囲**：コピーに入る「自分の訳文」は、記録タブに出ているもの（アカウントの旧い translation 行）だけ。本文の面の「自分の訳文」レーン（この端末だけ・訳名つき）は記録タブに出ておらず、他の訳（新改訳アプリのコピー等）も同じレーンに入るため、どれが自分の訳文かを訳名から決められない。レーンをコピーに含めるかは本人の判断が要る。

## 6. 検証

| 検証 | 内容 |
|---|---|
| `node tests/verify-compare-copy.cjs` | 並び・無い項目は出さない・空は null・語カード（候補・ページ番号を推測しない・アンカーを作らない）・HTML の要素・Markdown の形・注記の節分け・本文を変えない（28件） |
| `node tests/browser/verify-prep-copy.cjs` | ボタンの有無・書式つき（html＋plain）・Markdown・確認表示・コピー中の通信ゼロ・リンク先が開ける・失敗時の代わりの文・スマホ幅・本物のクリップボード（Chromium）で読み戻し（18件） |

Markdown の出力は CommonMark のパーサー（markdown-it 14）で HTML にすると、書式つきの HTML と同じ構造（h2 のリンク・h3・ul/li・a・strong）になることを確かめた（作業時の一時確認。リポジトリには入れていない）。

スクリーンショット：`dev/fishgate-copy-686/screenshots/`（PC：ボタン・コピー後・失敗時、スマホ幅：ボタン・コピー後）。

### 6.1 未確認（本人の実機で確かめること）

- Word／Pages／Google ドキュメントへ貼って、見出し・リンク・箇条書きが保たれること。
- Notion／Obsidian へ貼って、見出し・箇条書き・リンクが崩れないこと。
- iPhone（Safari）で両方のボタンが使え、原稿アプリへ貼れること（Safari 13.4 以降は ClipboardItem に対応。押した操作の中で書き込んでいる）。

### 6.2 既存テストの回帰（変更前の main と比べた）

ブラウザの既存テスト16本（verify-account・verify-compare-page・verify-offline-reader・verify-prep-collected-entry・verify-prep-collected・verify-prep-inspector・verify-prep-links・verify-prep-memo-target・verify-prep-menu・verify-prep-place-url・verify-prep-undo-scroll・verify-prep-word-tab・verify-prep-workspace-top・verify-prep-dashboard・verify-prep-viewed・verify-compare-import）と Node のテスト2本（verify-account-export・verify-compare-links）を、変更前と変更後の両方で走らせた。

- 変更後に新しく落ちたものは無い。
- 変更前から落ちていて、変更後も同じ落ち方のもの：
  - verify-compare-page #552 の2件（リーダーにも SW がある）
  - verify-prep-inspector AC4（「語の役割」がプルダウンに無い）
  - verify-offline-reader D（キャッシュ名の並びが違う。違いは prep-shell の版が 6 から 7 になっただけ）
- verify-compare-page #557「本文の語の選択に連動」は、変更後の1回目だけ落ち（選択が間に合わなかった）、再実行2回はどちらも PASS。時間による揺らぎと見ている。
