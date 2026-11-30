# NTSSV 辞書 PDF サンプル（スウェーデン語版）

サンプルです（本番反映ではありません）。日本語版 NTSJA（`../ngsd-pdf/`）と同じ組版で、言語だけを `--lang sv` に切り替えて生成。

| ファイル | 形 | ページ数（A4） |
| --- | --- | --- |
| `rom-1-1.pdf`（`.html`） | 箇所中心形：ローマ 1:1（10語、うち NTSDB 7） | 2 |
| `logos-g3056.pdf`（`.html`） | 単語中心形：λόγος（G3056）全7語義を全文 | 1 |

```sh
node scripts/build-ngsd-pdf-sample.cjs --lang sv --range "ROM 1:1" --out docs/samples/ntssv-pdf/rom-1-1 --date 2026-11-30
node scripts/build-ngsd-pdf-sample.cjs --lang sv --hits <λόγος の hits.json: {title,url,allSenses:true,gis:[G3056 の globalIdx 全件]}> --no-here --out docs/samples/ntssv-pdf/logos-g3056 --date 2026-11-30
```

- 語義のラベル・定義は lemma 原データの `label_sv` / `def_sv`（修正パケット適用後）をそのまま使用。
- 単語中心形は `--no-here`（用例・形の列を省く）で、1 見出し語なので 1 段組。
- **要レビュー**：NTSDB のデータに sv が無い、同定（Παῦλος・Χριστός・Ἰησοῦς）とフレーズ注釈（θεός・εἰς・λόγος）の文言は、日本語原文に対応するサンプル用の対訳を `build-ngsd-pdf-sample.cjs` の `SVT.ident` / `SVT.gloss` に置いている（データ本体には書き戻さない）。同定の「表記」（日本語の表記形）は sv では出さない。
