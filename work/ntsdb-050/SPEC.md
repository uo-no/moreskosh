# 実装仕様（凍結）― NTSDB 0.5.0 移行：複数割り振りの本番反映

決定（D20、2026-12-10）：データ・索引・アプリ表示・輸出を **1つのリリースで同時完了** させる。
sense-map の表現は (i) 集合をそのまま載せる。分布・件数の数え方は **按分**（複数トークン1件を候補数で割って各語義に配る）。

## 1. データ形式（lemma ファイル）

対象ファイル（頻度50以下の 4,526 ファイル）だけが変わる。頻度51以上の 274 ファイルは無変更。

- `assignments`：単一決定のみ `{tokenId: senseId}`。値は現行と全件一致（変更ゼロ）。
- `assignment_sources`：`{tokenId: タグ}`。単一決定の出所（cite:N / gloss / ln / sdgnt / single / ln-sense / ln-role / single-sense / multi）。
- `multi_assignments`：`{tokenId: {senses: [...], by: タグ, ...}}`。タグは multi / multi-div / multi-conflict / multi-lemma / multi-inventory。対立（multi-conflict）は rule_sense・rule_by・current を保持。一覧保留（multi-inventory）は class（A1/NONE）と、ある場合は attested / thin を保持。
- 被覆不変条件：`assignments` ∪ `multi_assignments` ＝ 従来の `assignments` のトークン集合と一致し、重ならない。全ファイルで検証済み。
- 件数（対象帯 26,010 件）：単一 20,668 ／ 複数 5,342（multi 974、multi-div 2,501、multi-conflict 803、multi-lemma 571、multi-inventory 493）／未決定 0。
- 実質変更は 285 件のみ：現行値が候補集合の外に出る 229 件（`switch-impact.md`）＋ 単一→対立に回した 56 件（データ内に note つき）。

## 2. ペイロード（このブランチ work/ntsdb-050-migration）

- `work/ntsdb-050/lemmas/core/*.json`（482）、`work/ntsdb-050/lemmas/extended/*.json`（4,318）
- リポジトリの `public/assets/data/igsd/lemmas/` は1ディレクトリ構成なので、core と extended をファイル名で合流させる（名前の重複は無いことを確認済み）。
- 274 ファイルは現行と同一内容のコピー。置き換えても差分は出ない。

## 3. 索引ビルダー（scripts/build-igsd-index.cjs）

- 被覆チェック：final の被覆判定を `assignments` ＋ `multi_assignments` に拡張する。senseId の実在チェックは両方に行う。
- sense-map / sense-map-gi：複数トークンは `"<Strong>:<id1>|<id2>"` の形で1値に入れる（語義 id は数値昇順、区切りは `|`）。単一トークンは従来どおり。
- index.json の語義別 count：複数トークンは按分（1/候補数ずつ）。小数になり得る。語内の count 合計 ＝ その語のトークン総数と一致すること。

## 4. アプリ表示

- sense-map の複数値（`|` を含む）を読む箇所すべてで、候補集合として解釈する（本文の語カード、辞書表示、検索ツール）。
- 語カードでは、候補の語義をすべて示し、確定ではないことが分かる注記を付ける（文言は /prep の「ルール判定による候補です。確定した用法ではありません。」の流儀に合わせる）。
- 検索ツール（sense-map-gi 経由）は、複数トークンが候補のどの語義でも引けるようにする。

## 5. 輸出（pn-work/scripts/export-ntsdb-data.cjs と ntsdb）

- lemma ファイルと sense-map の突合せを新形式に合わせて更新し、検証を通す。
- ntsdb を 0.5.0 として再生成：VERSION と versions.json の snapshot を 0.5.0 に（言語別バージョンは本文無変更のため据え置き）。
- CHANGELOG に 0.5.0 の項を追加する。内容：割り当ての出所記録（assignment_sources）と複数割り振り（multi_assignments）の導入、対象帯 26,010 件の内訳、値が変わる単一割り当ては無いこと、集合の外に出る 229 件の存在。

## 6. 本の生成（fulldict-edition）

- `assignments` の読み取りを新形式に対応（multi_assignments を読む）。
- 分布の集計は按分。合計がトークン総数と一致することを確認する。

## 7. 受け入れ条件

- ビルダーの selftest と検証がエラーなしで通る。
- NT 全体で被覆不変条件が保たれる（トークンの過不足ゼロ）。
- プレビューで実例確認：βούλομαι HEB 6:17 が語義1・2の候補として表示される／πίμπλημι の用例が4候補で表示される／単一トークンの表示は従来と変わらない。
- 輸出の検証が通り、ntsdb 0.5.0 の assignments 総数表記が新形式の内訳と一致する。
- 本の生成が最後まで通り、分布の合計が一致する。

## 8. 範囲外

- 単一割り当ての値の変更（今回はゼロ）。
- 区別不能ペア 669 組の見直し、対立・保留メモのチェック、BDAG 最終検証（いずれも後続の任意作業）。
