# NTSJA-2026.pdf 生成仕様

辞書 PDF（NTSJA『新約聖書ギリシア語辞典』2026年版、副題「全用例に語義を割り当てた日本語辞書」）を、リポジトリのデータから作るための仕様。作業フォルダは本ファイルのある `fulldict-edition/`。

## 一発で作る

```bash
cd ~/workspace/bible-app/2026-11-24-ngsd-dictionary/fulldict-edition
bash make.sh
```

- 密度は確定済みの dense（余白14mm・本文9.5pt・行間1.45）が既定。広い組版は `DENSITY=spacious bash make.sh`（余白22mm・10.5pt・行間1.7、約1,034ページ）。
- 所要は約4分（印刷2回）。終わると検証値（ページ数と語義マーカー数）が出る。**ページ数1,209前後／マーカー7,062** が正常（データ版が変われば数字は変わる）。

## 入力データ

| 入力 | 場所 | 内容 |
|---|---|---|
| 語義データ | `~/workspace/bible-app/ntsdb/`（データリポジトリ ntsdb のエクスポート一式、v0.3.0＝2026年版） | `core/lemmas/*.json`、`extended/lemmas/*.json`（ラベル・定義・全用例の割り当て） |
| 固有名詞の同定 | 同 `proper-nouns/identifications.json` | 540語、同定文と訳語形 |
| 両候補・理由 | 同 `divided/divided.json` | 63件（読みが分かれる箇所と理由） |
| 逆引き | 同 `reverse/reverse-ja.json` | 日本語索引の見出しと対応語義 |
| 活用形 | `~/workspace/bible-app/ntsdb-src/public/bible_data/nt/*/*.json` | アプリ本体 main の抽出（形の行を作る） |
| 索引の読み | `index-readings-edition.json`（本フォルダ） | 6,710件。人手で確定した読み表。データ更新時も原則そのまま使う |

データ側を更新したら、ntsdb の再エクスポート（`~/workspace/bible-app/pn-work/scripts/export-ntsdb-data.cjs`）で `ntsdb/` を入れ替え、`ntsdb-src/` はアプリ main の新しい抽出に差し替えてから `make.sh` を回す。

## 手順（make.sh の中身）

1. `build-edition.py` — 語義データから本文 HTML（`fulldict-ja.html`）とタイトル（`title.html`）を生成。項目数・語義数・割り当て数を表示する。
2. `build-book.py` — タイトル＋前書き（この辞書について／作り方／目次）＋本文＋日本語索引を1つの `book.html`（dense 時は `book-dense.html`）に組む。前書きの文章はこのスクリプト内に固定で持つ。
3. 仮印刷 — headless Chromium で `book-pass1.pdf` を印刷。
4. `scan-book.py` — 仮印刷を読み、目次用のページ番号（`toc-numbers.json`）と語義→ページ対応（`sense-page-index.json`）を測定する。
5. `build-book.py` を再実行して番号を流し込み、本印刷 → `NTSJA-2026.pdf`。

1冊を1つの HTML から印刷するのは、ページ番号（フッター）と目次・索引の番号を全編で一致させるため。

## 本の構成

- タイトルページ：NTSJA（ブランド表記）／新約聖書ギリシア語辞典／全用例に語義を割り当てた日本語辞書／2026年版
- この辞書について：数字ブロック（見出し語・語義・語義を割り当てた用例）＋版の説明＋立場表明＋出典
- 作り方：/about-ntsdb の全文（節見出しは 01〜04＋補足）。ただし日本語の確認範囲の文だけ確定済みの言い換えを使う
- 目次：点線リーダー付き、ギリシャ文字は2列
- 本文：ギリシャ語アルファベット順。**文字が替わるごとに改ページ**し、大きな文字＋文字名＋罫線の見出しを置く。項目＝見出し語＋Strong番号、形の行（活用形と出現数）、語義（ラベル・定義・全用例の出典を書名ごとにまとめて列挙）、固有名詞は同定文のみ。両候補の注記と理由は該当する語義に付く
- 日本語索引：五十音順（読み付き）、各見出しから語義とページへ引ける
- 全ページ下部中央にページ番号（タイトルページのみ無し）

## 組版の数値（dense＝確定）

| 項目 | dense（確定） | spacious |
|---|---|---|
| 余白 | 14mm | 22mm |
| 本文 | 9.5pt／行間1.45 | 10.5pt／行間1.7 |
| 出典列挙 | 8pt | 9pt |
| 索引 | 8pt・3段 | 8.5pt・3段 |
| ページ数 | 1,209 | 1,034 |

- フォント：本文は明朝（"Hiragino Mincho ProN", "Yu Mincho", **"Noto Serif CJK JP"**, serif）。**Noto Serif CJK JP を名指しすること**。無いと太字の明朝がゴシックに化ける（この環境の既定の代替がゴシック太字のため）。
- 前書きの見出しはゴシック（"Hiragino Sans", "Noto Sans JP"）。

## 前提ツール

- python3
- headless Chromium：`~/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell`
- poppler（`pdftotext`、`pdfinfo`）

## 注意

- 前書きの立場表明などの文言は決定済みの固定文。言い換えない。
- 目次・索引の番号は必ず仮印刷から実測する（推測で入れない）。密度を切り替えたら、その密度で測り直す。密度ごとの測定値は `toc-numbers-dense.json` / `toc-numbers-spacious.json`（索引も同様）に控えがある。
- ファイル名は `NTSJA-2026.pdf`（外に出すため英字のみ。「2026年版」の表記は本の中にある）。

## 派生ファイル（2026-12-03）

- サンプル（NTSJA-2026-sample.pdf）：完成品の最初の10ページ（表紙込み）を pypdf で切り出したもの。pdfseparate/pdfunite はフォントがページごとに重複して巨大になるので使わない。
- アンケートお礼版（NTSJA-2026-freq100.pdf）：`build-gift.py` で生成。頻度100回以上の153語だけを収録した抜粋版。
