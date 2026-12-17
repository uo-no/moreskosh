# Greekn 検索画面の初期描画（白画面対策）（キュー #717）

> 状態：実装済み（PR 作成時点）。マージは本人の合図待ち。
> Change Type：PERFORMANCE（＋REFACTOR：本体スクリプトの置き場所の移動。中身は変えていない）。
> L-0：表示の順番だけの変更で、検索の機能・結果の内容・並び順・データは変えない。

## 1. 原因（実測）

#713 の実測（遅い回線で最初の描画まで約5.4秒、白画面）を、同じ条件で再現して切り分けた。
条件：390×844、回線 1.6Mbps・遅延150ms・CPU 4倍遅、`/ja/search/λόγος?fg=/prep/jhn/1-1-5&fgw=1.6`。

- `search-tool.html` は約480KB（gzip 約135KB）。うち本体のインラインスクリプトが約340KB、head の CSS が約96KB。
- `assets/fonts/fonts.css` は約450KB（gzip 約124KB。525個の @font-face）で、head の通常の stylesheet＝**最初の描画を止める**。
- 5.4秒は「非圧縮で配信・キャッシュなし」（検証用サーバー `tests/browser/lib/pdf-static-server.cjs` は gzip しない）の値。
  HTML（480KB）と fonts.css（450KB）を同じ回線で取り合い、両方が届くまで何も描けない。
- 本番相当（gzip）でも、初めて来たとき（キャッシュなし）は約1.8秒白い。FishGate から来たとき（共通の CSS がキャッシュ済み）は
  約0.45秒で上部が描かれるが、本体スクリプトが動くまで（約1.8秒）読み込み中の表示が何も無い。

## 2. 変更

1. 本体のインラインスクリプトを、中身を変えずに `public/app/search/search-tool.js` へ移した（HTML は約130KB）。
   読み込みは従来と同じ位置（body の末尾、共通部品の後）の通常の script。グローバル名・実行の順番は従来どおり。
2. 起動中の表示：上部・検索窓の直後に `#s-boot-ind`（従来の読み込み表示と同じ部品で「検索中…」）を置き、画面の中ほどに固定。
   本体が DOMContentLoaded の処理を終えたら `<html>` に `s-booted` を付けて外す（本体の最後の1行 `__sBoot.done()`）。
   起動中は従来の空の状態（`#state-empty`）を出さない。本体が自分の読み込み表示（`#state-loading`）を出したら重ねない（`:has()`）。
3. 最初の描画は `<link rel="expect" href="<今の URL>#s-boot-ind" blocking="render">` で、骨格＋「検索中…」を読み終えるまで待つ
   （HTML の途中までで上部だけ・空のコマを出さない）。`<base href="/">` のため `#s-boot-ind` だけでは今の文書に当たらないので、
   head の小さなスクリプトで今の URL を付けて書き出す。対応していないブラウザでは無視され、従来どおり読めた所から描く。
4. `fonts.css` は `media="print" onload="this.media='all'"` で最初の描画を止めない読み込みにした（`noscript` に通常の読み込み）。
   書体は `font-display: swap` なので、従来も woff2 が届くまでは代替の書体で描いていた。差し替わりの流れは同じ。
5. 失敗の表示：本体スクリプトの読み込みに失敗したとき（すぐ）、またはページの読み込みが全部終わっても起動が終わらないとき
   （本体が頼る共通部品が欠けて途中で止まった等）は、「検索画面を読み込めませんでした。接続を確かめて、再読み込みしてください。」＋
   「再読み込み」を出す（EN/ES/SV は `search.boot.failed`・`search.boot.reload`）。本体が起動できる欠け（例：i18n.js だけが無く
   日本語の既定文言で動く）は失敗にしない。
6. 検索データ（索引）の読み込みは従来どおり本体が後から行う（「新約聖書の検索データを読み込み中です…」）。データの作り直し・削減はしない。

付随：ソースから関数を抜き出す検査（`scripts/check-booklet-parity.cjs`・`search-cooc-test.cjs`・`search-term-test.cjs`・
`tests/search/nt-index-priority-regression.cjs`・`build-search-index.test.cjs`）は HTML と search-tool.js を合わせて読む。
CI の対象パス（search-index-generator-test・search-phrase-preview-test）に search-tool.js を足した。

## 3. 実測（変更前 → 変更後）

最初の描画（FCP）の中央値（3回）。390×844、1.6Mbps・遅延150ms・CPU 4倍遅。`/ja/search/λόγος?fg=…`。

| 条件 | 変更前 | 変更後 | 変更後の最初の描画で見えるもの |
|---|---|---|---|
| #713 と同じ（非圧縮・キャッシュなし） | 5,352ms（それまで白） | 1,460ms | 上部・検索窓・タブ＋「検索中…」 |
| 本番相当 gzip・初めて来たとき | 1,804ms（それまで白） | 508ms | 同上 |
| 本番相当 gzip・FishGate から（共通の CSS がキャッシュ済み） | 448ms（ただし読み込みの表示は約1.8秒まで無し） | 400ms | 同上 |
| 制限なし・結果が出るまで（λόγος、LXX 込み） | 約11.9〜12.4秒 | 約12.4〜12.8秒 | （検索全体の完了は対象外。差は測定のぶれの範囲と見ているが、未確定） |

コマ送り（変更前／変更後）：`dev/greekn-initial-paint-717/screenshots/strip-*.png`
（nocache＝#713 と同じ条件、cold＝gzip・初めて、warm＝FishGate から、direct＝Greekn に直接）。
非圧縮・キャッシュなしでは、HTML（約130KB）が届くまでの約1.4秒はまだ白い（本番は gzip で約0.5秒）。

## 4. 検証

- `node tests/browser/verify-greekn-boot.cjs`（新規）：B1 静的、B2 遅い回線で最初の描画に骨格＋「検索中…」（FishGate から・直接）、
  B3 通常の回線で従来の画面へ置き換わる（語の検索・入口・戻る帯・fonts.css 適用）、B4 読み込み失敗の表示と「再読み込み」。
- FishGate との往復：`tests/browser/verify-prep-greekn.cjs`。
- `scripts/check-search-tool-styles.cjs`（jsdom 要）：変更前と同じ 5 件の FAIL（既存）で、増減なし。
