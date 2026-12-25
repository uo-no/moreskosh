# 七十人訳 Swete 版のデータ生成（キュー #756）

出力は `public/assets/data/lxx-swete/`（章ごと JSON・meta.json・versemap.json・lemma-map.json・sense-index.json）と `report/`。
設計と実測値は [docs/development/fishgate-lxx-swete-data.md](../../docs/development/fishgate-lxx-swete-data.md)、ライセンスは [docs/DATA_LICENSE.md](../../docs/DATA_LICENSE.md) §7-9。

## 作り直し方

入力はリポジトリに入れていない。版は `sources.json` のコミットに合わせる（リポジトリの外に置く）。

```bash
git clone --filter=blob:none --no-checkout https://github.com/OpenGreekAndLatin/First1KGreek f1k && git -C f1k sparse-checkout set data/tlg0527 && git -C f1k checkout 7e515cb79f2a3cab7ee9789c27ba7bd08ebb7888
```

```bash
git clone --filter=blob:none --no-checkout https://github.com/alekkeersmaekers/glaux glaux && git -C glaux sparse-checkout set --no-cone '/xml/0527-*.xml' /metadata.txt && git -C glaux checkout b077d8f6ff429a5c7245954bc16bb7d1d7948823
```

```bash
node scripts/lxx-swete/build.cjs --tei f1k/data/tlg0527 --glaux glaux/xml
```

`--check` を付けると書き込まず、今の生成物と1バイトも違わないかを調べる。節対応の規則を作り直すときだけ、先に次を実行する（TVTMS は STEPBible-Data の `Versification/`）。

```bash
node scripts/lxx-swete/derive-rules.cjs f1k/data/tlg0527 TVTMS.txt glaux/xml --audit
```

生成物だけの検査（入力は要らない）：

```bash
npm run test:lxx-swete
```

## ファイル

| ファイル | 役割 |
|---|---|
| `lib.cjs` | 書の表、TEI・GLAUx の読み込み、照合キー、整列 |
| `clean.cjs` | 転記ノイズの修正（機械・半機械の規則） |
| `fixes.json` | 人手で決めた修正、同じ誤読の一括置換（`semi`）、電子化で抜けた節の補完（`fills`）、GLAUx の見出し語・形態の誤りの直し（`annotations`）。**直すときはここに足す**（生成物は直接直さない）。抜けた語・字を補うとき（`supply`）は、Swete の印刷版で確かめる |
| `swete.cjs` | 1書ぶんの読み込み・修正・整列。整列をまとめる章の表（`UNITS`） |
| `verse-hand.json` | 節対応の人手の上書き（理由つき） |
| `verse-rules.json` | 節対応の規則（`derive-rules.cjs` の生成物） |
| `lemma-map.json` | GLAUx と NTSDB の見出し語の対応表。`distinct`＝綴りは同じでも別の語、`capital`＝大文字でも固有名詞でない見出し（#758） |
| `sense-index.cjs` | 見出し語 → NTSDB の索引 `sense-index.json` を作る（#758）。**NTSDB の見出しを増減したら `node scripts/lxx-swete/sense-index.cjs` で作り直す**（原典の取り寄せは要らない） |
| `verify-words.cjs` | 語の詳細を全部の語で検査し、割合を数える（`--books` で書ごとの表、#758） |
| `build.cjs`・`verify.cjs` | 生成・検査 |
| `verify-display.cjs` | 画面での並べ方（`public/app/compare/compare-lxx.js`、#757）を全章で検査。対応なしの件数と空欄の件数の一致など |
| `sources.json` | 入力の版・取得日・ライセンス |
| `report/` | 修正の全件（fixes.tsv）、補完した節（fills.tsv）、書別の件数・付与率・節対応・脱落の疑い、照合キーの衝突（生成物） |
