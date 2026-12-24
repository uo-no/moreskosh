# PasteL の索引の生成（キュー #828）

出力は `public/assets/data/pastel/`（`index.json` と訳文 `<層>-<番号>.json`）と `report/`。直接編集しない。
設計・実測値・選び方の規則は [docs/development/pastel-index.md](../../docs/development/pastel-index.md)、ライセンスは [docs/DATA_LICENSE.md](../../docs/DATA_LICENSE.md) §7-10。

## 作り直し方

入力は作業ブランチ `work/pastel-translation` にあり、`main` には入れていない（**このブランチを消すと作り直せない**）。版は `sources.json` のコミット。リポジトリの外に取り出して使う。

```bash
mkdir -p ../pastel-src && git fetch origin work/pastel-translation && git archive c511a9997ce3c0eebc4b464ab38da8b772118b7a work/pastel-translation | tar -x -C ../pastel-src
```

```bash
node scripts/pastel/build.cjs ../pastel-src/work/pastel-translation
```

`--check` を付けると書き込まず、今の生成物と1バイトも違わないかを調べる。入力の中身は `sources.json` のハッシュ（git の blob ID）と照合し、違えば止まる。
生成物だけの検査は `npm run test:pastel`（`-- --show` で例を表示）。

## ファイル

| ファイル | 役割 |
|---|---|
| `build-text.cjs` | 箇所の特定（#830）に使う口語訳の全文 `data/pastel-text/ja1955.json` を作る。ほかの入力は要らない。口語訳か `pastel-place.js` の `strip` を変えたら作り直す |
| `build.cjs` | 生成。層の表 `TIERS`、区分・状態の名前もここ |
| `refs.cjs` | 当たりの聖書箇所を口語訳の番号に直す |
| `ref-hand.json` | 番号の人手の判定（理由つき） |
| `review.json` | 人が確認した抜粋。ここに足して作り直すと状態が変わる |
| `sources.json` | 入力の版とハッシュ |
| `report/summary.json`・`report/refs.tsv` | 件数／番号を読み替えた当たり・語が合いきらない当たり・箇所を付けられなかった当たりの全件 |

## よくある変更

- **人が確認した**：`review.json` の `excerpts` に `"PL-T0-0001": {"status":"human_checked","date":"…","glossary_version":1}` を足して作り直す。
- **訳文が直った**：入力を取り出し直し、`--write-sources <新しいコミット>` を付けて作り直す。
- **4世紀以降の層を足す**：`TIERS` に行を足し、入力の `tier` を合わせる。既存の訳文ファイルは変わらない。
