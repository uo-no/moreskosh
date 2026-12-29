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
| `fixes/` | 人手で決めた修正（#862 で書ごとに分けた）。`common.json`＝説明と、同じ誤読の一括置換（`semi`）。`GEN.json` など＝底本の書ごとの `edits`（箇所別の置換）・`moves`・`relabel`・`fills`（電子化で抜けた節の補完）・`annotations`（GLAUx の見出し語・形態の誤りの直し）。**直すときはここに足す**（生成物は直接直さない）。抜けた語・字を補うとき（`supply`）は、Swete の印刷版で確かめる。書き方は下の「直しの書き方」 |
| `collated.tsv`・`collated.cjs` | 印刷版と節の全文を照合し終えた節の一覧と、その読み書き。`verify.cjs` が一覧のハッシュと生成物を比べる。`node scripts/lxx-swete/collated.cjs` で書ごとの進みが出る |
| `ecc-print.tsv` | **伝道者の書の本文の正本**（#931）。電子化に本文が無いので、印刷版（第2巻480〜505頁、222節）を書き取ったこの表から生成する。列は、節（印刷版の番号）・頁・本文・見出し語と形態を移す相手の GLAUx の節（空白区切りで複数可） |
| `dan12-print.tsv` | **ダニエル書12:5〜13の本文の正本**（#931）。電子化が12:4で終わっているので、印刷版（第3巻575頁、9節）を書き取ったこの表から生成する。列は同じ |
| `collate.cjs`・`collate-crop.py` | 印刷版のスキャンと照合するときの道具（下の「印刷版との照合」） |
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

## 直しの書き方

- 書は**底本の書**で分ける。ネヘミヤ記は第2エズラ書なので、`EZR.json` に `EZR 11:1` 以降の番号で書く（`NEH.json` を置くと止まる）。まだ直しの無い書は、ファイルを新しく作ってよい。
- 1件1行。同じ節の直しは、書いた順に効く。
- `why` は、印刷版で確かめた直しでは**頁だけ**を「巻.頁」で書く（`"why": "1.320"`＝第1巻320頁）。特別な事情があるときだけ、その後ろに短く足す。#862 より前の書き方のものは、そのまま残してある（変えると `report/fixes.tsv` が変わる）。
- 下書きのイオタは、GLAUx と合わない語に生成のときに自動で補われる。印刷版に無いと確かめた所は、`from` と `to` に同じ形を書くと補われない（#874）。
- 伝道者の書とダニエル書12:5〜13の本文は、`fixes/` ではなく `ecc-print.tsv`・`dan12-print.tsv` を直す（#931）。書いた形のまま入り、転記の修正もイオタの補いもかからない。直したら作り直し、`collated.cjs --rehash` で改める。`verify.cjs` が表と生成物を1字ずつ比べる。
- 数字の印は `΄`（U+0384）で持つ。`fixes/` に `ιδʹ`（U+02B9・U+0374）と書いても、生成のときに `ιδ΄` になる。

## 印刷版との照合

要るもの：`curl`、`tesseract` 5 と古典ギリシア語（Ubuntu なら次の1行）、Python 3 と Pillow。TEI は「作り直し方」で取ったものを使う。

```bash
apt-get install -y tesseract-ocr tesseract-ocr-grc
```

1. **用意する。** 画像を1頁ずつ取り、OCR をかけ、データと違う語を挙げる。`--work` はリポジトリの外に置く（中だと止まる）。1回30頁が目安。取った画像と OCR は使い回す。

   ```bash
   node scripts/lxx-swete/collate.cjs prep --vol 1 --pages 538-544 --tei f1k/data/tlg0527 --work /tmp/collate-rut
   ```

   できるもの：読む画像 `1.538-上.png`・`1.538-下.png`、挙げた語の表 `flags.tsv`、読んだ形を書く表 `read.tsv`。
2. **全文を読む。** 画像を見て、`read.tsv` の「印刷版の形」に節の全文を書く（節の番号と脚注は書かない）。今のデータのとおりなら `=`、未読は `?` のまま。**先に `flags.tsv` だけを見て済ませない**（OCR の候補だけでは済ませない決まり）。直さないと決めた違いがあれば「残り」に短く書く。
3. **見落としを点検する。** 読んだ形を OCR と突き合わせ、食い違う語を `check.tsv` に挙げる。語ごとの拡大画像が `check/` にできる。拡大して見直し、`read.tsv` を直して、もう一度かける。未読の節があると終了コードが1になる。

   ```bash
   node scripts/lxx-swete/collate.cjs check --work /tmp/collate-rut
   ```
4. **直す。** `fixes/` に足し、`build.cjs` で作り直す。
5. **記録する。** データが読んだ形と一致した節だけを `collated.tsv` に足す。一致しない節は、どこが違うかを出して入れない（直し忘れの点検を兼ねる）。

   ```bash
   node scripts/lxx-swete/collate.cjs done --work /tmp/collate-rut --queue 863
   ```

気をつけること：

- **節の切れ目は判定しない。** 節番号は OCR でほとんど読めない（標本274節中7節）。表の節は今のデータの切れ目をそのまま使っているだけなので、切れ目が印刷版と合うかは画像で確かめる。節の境の「抜けの疑い」は、どちらの節かを決めずに両方を書く。
- 頁の端で切れる節は `read.tsv` に入らない（名前は出る）。隣の頁も一緒に取ると入る。
- 原寸が配信の途中で切れる頁は、半分の大きさで取り直す（その頁の番号が出る）。
- 印刷がかすれた所は別の本で見る：`--item oldtestamentingr01swet --leaf N`（`N`＝閲覧の口の番号−頁。本ごとに確かめる。`--work` は主スキャンと分ける）。第2巻の別の本は、許可されていないサーバーにある（調査の報告書 §2）。
- 照合を終えた節の本文を後から直すと `verify.cjs` が落ちる。印刷版で確かめたうえで、`node scripts/lxx-swete/collated.cjs --rehash GEN 38:4` で改める。
