# 画面のテスト（主要動線と見た目の自動比較）

キュー #782 で追加した2つの検査の使い方。どちらも `public/` を手元で配信して確かめる。本番のアカウント・実データ・決済には接続しない
（Supabase は `tests/browser/lib/screen-env.cjs` の小さな模擬、外部の書体・解析などへの要求は止める）。

| 検査 | 中身 | 実行 |
|---|---|---|
| 主要動線（`tests/browser/verify-main-flows.cjs`） | A 箇所を開く→語を押す→記録する→書き出す／B 検索→箇所へ→戻る／C 比較の節送り。スマホ幅と PC 幅 | `npm run test:flows` |
| 見た目（`tests/browser/verify-visual.cjs`） | 8画面×スマホ幅（390×844）・PC 幅（1280×800）の16枚を基準画像と比べる | `npm run test:visual` |

撮る画面：`home`（`/`）、`read`（`/JHN/3`）、`search`（検索結果）、`lp`（`/prep`、未ログイン）、`dashboard`（`/prep/dashboard`）、
`workspace`（`/prep/jhn/3-16-18`）、`export`（ワークスペースの「書き出す」）、`pdf`（`/pdf`）。撮るのは開いた直後の見える範囲だけで、
スクロールした先、開いていないパネル、`/account` などの画面は比べていない。

## 見た目の比較は Docker の中で行う

書体と Chromium が違うと画素が変わるので、Playwright の公式イメージ（`mcr.microsoft.com/playwright:v1.63.0-noble`）の中で撮る。
手元（`tests/browser/run-in-docker.sh`）と CI（`.github/workflows/screen-tests.yml`）は同じイメージを使う。
`docker` が動いていない環境では、先に `dockerd` を起動する。

1画素の色の差が16以下なら同じとみなし、違う画素が60を超えた画面を FAIL にする。FAIL のときは `test-results/visual/` に
今の画像（`*.actual.png`）と違いを赤で塗った画像（`*.diff.png`）が出る。CI では同じものが成果物 `visual-diff` になる。

## 基準画像の更新手順

基準画像は `tests/visual-baseline/`（`<画面>-<sp|pc>.png`）。**意図して見た目を変えたときだけ**撮り直す。

1. `npm run test:visual` を実行し、FAIL した画面の差分が意図した変化だけであることを `*.diff.png`・`*.actual.png` で確かめる。
2. `npm run test:visual:update` で撮り直す（一部だけなら `ONLY=read,workspace npm run test:visual:update`）。
3. 変わった PNG を開いて確かめ、画面の変更と同じ PR に入れる。PR の説明に、どの画面がなぜ変わったかを書く。

本文・辞書などのデータを変えると、画面に出る文字が変わって FAIL になることがある。その場合も同じ手順。
Playwright の版を上げるときは、`package.json`・`run-in-docker.sh`・`screen-tests.yml` の版をそろえて、全部撮り直す。

## テストを足すとき

- 画面を足す：`verify-visual.cjs` の `SCREENS` に1行。日時・乱数は `screen-env.cjs` が固定する（`Date` だけをずらす。`page.clock` は検索画面が動かなくなるので使わない）。
- 画面に写る日付は固定値で書く。実際の今日から計算すると、画面を変えていなくても日替わりで FAIL になる（#846。例：`account-session.cjs` の `SUB_PERIOD_END`）。
- データは `screen-env.cjs` の `ROWS` のような数行にとどめる。大きな固定データを読み込んで差分を作る形にしない（#778 のメモリ不足）。
