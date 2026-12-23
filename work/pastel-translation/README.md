# PasteL 抜粋翻訳 作業フォルダ

教父引用とヨセフス背景の引用級当たり抜粋（1,084抜粋）の日本語下訳作業。

- `SPEC.md`：翻訳仕様（用語集、バッチ入出力、機械検査、状態と公開条件）
- `ledger.md`：進捗台帳（正本）
- `input/<項目>/batch-NN.jsonl`：入力抜粋（1行1抜粋、書き換え禁止）
- `input/<項目>/glossary-candidates.tsv`：用語集候補（見出し語の頻度表）。
  オリゲネスの候補は `input/04-origen-a/` にのみ置く（05-origen-b と共通）
- `glossary/<author-slug>.tsv`：著者ごとの用語集（実行時に作成）
- `output/<項目>/batch-NN.jsonl`：下訳出力（実行時に作成）
- `reports/<項目>.json`：機械検査結果（実行時に作成）
- `check_translation.py`：機械検査スクリプト

入力抜粋の出典は各レコードの `source_corpus` と `licence` にある
（GLAUx / First1KGreek、いずれも CC BY-SA 4.0）。節ラベルが空の抜粋が
419件ある（主にオリゲネス『ケルソス反駁』。元データに節情報が無い）。
イレナイオスの節ラベルは TEI の div 番号で、標準参照と一致する保証はない。
