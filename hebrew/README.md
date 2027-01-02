# 赤版（ヘブライ語聖書）データ：旧約39書（申命記はキュー #684、残り38書は #967）

赤版は FishGate 内のフラグの内側で先に作り、説教準備で使って確かめてから公開を判断する（本人決定 2026-12-14）。このフォルダは旧約39書の棚卸し実測と変換データを置く。最初に**申命記34章**（段階0＋1）を作り、#967 で残り38書を同じ形で足した。38書ぶんの違いと注意は末尾の「申命記以外の38書」にまとめ、そこに書いていないことは申命記と同じ。

`public/` の外に置いているので、サイトの公開 URL からは見えない。表示（段階2、キュー #693）では、`dist/` の配信用ファイルを Supabase Storage の非公開バケット `red-edition` に置き、**FishGate の利用者（ログイン済みで利用資格のある人）だけ**が FishGate の作業台で読む（本人決定 2027-01-01、#980。それまでは本人のアカウントだけ。未ログインには出さない。詳細は `docs/development/red-edition-fishgate-access.md`）。#988 から、同じファイルを Worker が読んで公開画面 BibleRed（`/biblered`、ログイン不要）にも出す（`docs/development/biblered-public-988.md`）。

## ファイル

| パス | 内容 |
| --- | --- |
| `data/DEU/<章>.json` | 申命記の章ごとのトークン（34ファイル）。形は下の「形式」 |
| `data/DEU/verse-map.json` | 節番号の対応。ヘブライ語の「章:節」→ 日本語訳（口語訳・文語訳）の「章:節」。全959節 |
| `data/<書>/<章>.json`・`verse-map.json` | 残り38書（#967）。`tools/convert-ot.cjs` の生成物 |
| `data/ketiv-qere/<書>.json` | 39書のケティブ／ケレ（#967）。配信データの `kq` に入れ、画面に出す（#991。ファイルの `description` は作ったときのまま） |
| `inventory/DEU.json` | 棚卸しの実測値。各項目に数え方の定義（`def`）と値（`value`） |
| `inventory/DEU.md` | 実測値の表（報告用） |
| `inventory/OT.json`・`OT.md` | 旧約39書の棚卸し実測（キュー #964）。両方とも `tools/inventory-ot.cjs` の生成物 |
| `tools/inventory-ot.cjs` | 旧約39書の実測。`--check` で再生成結果との一致を確かめる |
| `catalog/OT-100.json` | **語義目録の下書き**（キュー #968）。旧約全体で100回以上の lemma。見出し・語義・区分の根拠・代表用例と、未決定の見出し。生成物 |
| `catalog/evidence/*.json` | 用例の束（出現箇所・共起する語・TAHOT の意味タグの記号・MACULA の英語グロスの分布）。生成物。内部材料で、表示用ではない |
| `catalog/REPORT.md`・`REPORT.json` | 件数報告（全数照合・未決定の一覧）。生成物 |
| `catalog/source/senses-*.txt` | 語義区分の下書き原稿。**目録を直すときはここを直して再生成する** |
| `tools/build-sense-catalog.cjs` | 目録の生成。`--lint` で原稿の検査、`--check` で再生成結果との一致確認 |
| `assignments/data/<書>.json` | **用例割り当ての下書き**（キュー #969）。目録の931見出しの全用例を、目録の語義か「未決定」に置いたもの。生成物 |
| `assignments/conditions.json`・`chapters.json` | 語義ごとの割り当て条件と件数／章ごとの完了率（割り当て済み・対象外・未決定）。生成物 |
| `assignments/REPORT.md`・`REPORT.json` | 件数報告（全数照合・未決定の理由）。生成物 |
| `assignments/source/conditions.txt` | 割り当て条件の原稿。**割り当てを直すときはここを直して再生成する** |
| `tools/build-assignments.cjs` | 割り当ての生成。`--lint` で原稿の検査、`--check` で一致確認 |
| `tools/lib-candidates.cjs`・`tools/measure-candidates.cjs` | 未決定に置く候補の作り方（前者。`signals/kinds.txt` も使う）と、読んだ判定との突き合わせ（後者。表を出すだけ） |
| `catalog/OT-20-99.json`・`catalog/evidence/20-99/`・`catalog/REPORT-20-99.*` | **20〜99回の lemma の語義目録の下書き**（キュー #971）。形は OT-100 と同じ。生成物。原稿は `catalog/source/20-99/senses-*.txt` |
| `assignments/20-99/` | **20〜99回の lemma の用例割り当ての下書き**（キュー #971）。中の形は `assignments/` と同じ。生成物。条件の原稿は `assignments/source/conditions-20-99.txt` |
| `catalog/OT-5-19.json`・`catalog/evidence/5-19/`・`catalog/REPORT-5-19.*` | **5〜19回の lemma の語義目録の下書き**（キュー #972）。形は OT-100 と同じ。生成物。原稿は `catalog/source/5-19/senses-*.txt` |
| `assignments/5-19/` | **5〜19回の lemma の用例割り当ての下書き**（キュー #972）。中の形は `assignments/` と同じ。生成物。条件の原稿は `assignments/source/conditions-5-19.txt` |
| `catalog/OT-1-4.json`・`catalog/evidence/1-4/`・`catalog/REPORT-1-4.*` | **1〜4回の lemma の語義目録の下書き**（キュー #973）。形は OT-100 と同じ。生成物。原稿は `catalog/source/1-4/senses-*.txt` |
| `assignments/1-4/` | **1〜4回の lemma の用例割り当ての下書き**（キュー #973）。中の形は `assignments/` と同じ。生成物。条件の原稿は `assignments/source/conditions-1-4.txt` |
| `assignments/REPORT-974.md`・`UNDECIDED-974.tsv` | **未決定の詰めの記録**（キュー #974）。未決定の開始前・終了後を見出し別・理由別に示し、変えた割り当ての件数と理由を書いたもの。生成器は書き直さない |
| `assignments/REPORT-978.md`・`READINGS-978.tsv` | **4見出し377件と מַלְאָךְ 42件の確かめ直しの記録**（キュー #978）。別の標本の的中、条件にした・しなかった基準、件数、残した理由。手で書いたもので、生成器は書き直さない |
| `assignments/REPORT-979.md` | **未決定の候補の記録**（キュー #979）。候補の作り方と基準、件数、読んだ判定との突き合わせ。手で書いたもので、生成器は書き直さない |
| `assignments/REPORT-985.md` | **לֹא と שָׁמַיִם の条件の直しの記録**（キュー #985）。前後の件数、変えた割り当ての件数と理由、標本、残した未決定。手で書いたもので、生成器は書き直さない |
| `assignments/REPORT-993.md`・`READINGS-993.tsv` | **公開前の標本点検と、誤りの集中した21語義の条件の直しの記録**（キュー #993）。標本の取り方、誤りの割合、前後の件数と理由、残した誤り。手で書いたもので、生成器は書き直さない |
| `catalog/bdb/source/*.tsv`・`catalog/bdb/checked.json`・`stats.json`・`catalog/REPORT-982.md` | **BDB との照合**（キュー #982）。判定の原稿、照合済みの語義の一覧と件数（生成物）、報告。生成器は `tools/build-bdb-check.cjs` |
| `names/identities.json`・`names/data/<書>.json`・`names/stats.json` | **固有名詞・民族名の同定の下書き**（キュー #981）。誰・何の名か、日本語の名の形、根拠。用例ごとに決定・候補・未決定のどれか1つ。語義の割り当てとは別の層。生成物 |
| `names/source/` | 同定の原稿：`identities-*.txt`（文）、`rules.cjs`（分け方と個々の決定）、`forms.txt`（日本語の名の形と根拠の節）。**同定を直すときはここを直して再生成する** |
| `names/REPORT-981.md` | 同定の報告（件数・決め方・未決定の理由・説明文を写していないことの確かめ方）。手で書いたもの |
| `tools/build-names.cjs`・`tools/lib-names.cjs`・`tools/lint-names.cjs` | 同定の生成・素材（TIPNR・TAHOT）の読み込み・検査。`--check` で一致確認、`--lint` は素材なしで動く |
| `entry-undecided/data.json` | **見出しごと未決定だった446件の処理の下書き**（キュー #983）。用例ごとに決定・候補・同定・対象外のどれか1つと、根拠・理由。目録・割り当て・同定は変えず、配信の生成で上に重ねる。生成物 |
| `entry-undecided/source/` | 上の原稿：`decisions.txt`（見出しごとの処理と根拠）、`names.txt`（`names/identities.json` に無くて足した同定）。**処理を直すときはここを直して再生成する** |
| `entry-undecided/REPORT-983.md` | 上の報告（件数・決め方・残したもの）。手で書いたもの |
| `tools/build-entry-undecided.cjs` | 上の生成と検査（欠け・重複・番号の実在・名の形・文面）。素材は要らない。`--check` で一致確認、`--stats` で件数 |
| `signals/` | **未決定に効く手がかりの実測**（キュー #977）。まとめは `REPORT-977.md`。測っただけで、割り当てには使っていない。`kinds.txt`（名詞の種類）と `readings.tsv`（読んだ用例）は手で書いたもの、ほかの TSV と `summary.json` は生成物 |
| `tools/measure-signals.cjs` | 上の実測。`--check` は #977 の時点の割り当てでだけ一致する（#978 で割り当てが変わった） |
| `tools/lib-catalog.cjs` | 目録と割り当ての共通部品（素材・目録原稿の読み込みと条件の照合） |
| `tools/convert-ot.cjs`・`tools/lib-ot.cjs` | 38書の変換とケティブ／ケレの抜き出し。`--check` で一致確認。申命記は書かず、既存の章ファイルと1バイトも違わないことを毎回確かめる |
| `tools/verify-ot.cjs` | 39書の検査（`inventory/OT.json` との件数照合・残渣・収録しない欄・素材との全欄照合） |
| `tools/lib.cjs` | 素材の読み込み（MACULA lowfat XML・TVTMS） |
| `tools/convert-deu.cjs` | 変換。`--check` で、再生成した結果と置いてあるファイルの一致を確かめる |
| `tools/inventory-deu.cjs` | 実測。`inventory/` の2ファイルのうち JSON を書く（md は手で書いた報告） |
| `tools/verify-deu.cjs` | 変換結果の検査（件数・識別子・残渣・収録しない欄・素材との一字一句の照合） |
| `dist/DEU/<章>.json` | 配信用（#693。語義の下書きは #975）。**日本語訳の章ごと**（34ファイル）。英語グロス・role 等を落とした許可リストの形。ヘブライ語の番号はずれる節にだけ `hc`・`hv` |
| `dist/<書>/<章>.json` | 残り38書の配信用（#975）。`tools/build-delivery.cjs` で作る。リポジトリには置かない（`.gitignore`） |
| `syntax/<書>.json` | 節ごとの構文の木（キュー #989）。MACULA lowfat の木を本文の語順に並べ直したもの。`tools/build-syntax.cjs` の生成物（`--check` で一致確認、`--verify` は素材なしで変換データと突き合わせ）。意味領域（SDBH）・規則名は入れていない |
| `tools/build-delivery.cjs` | `data/`・`catalog/`・`assignments/`・`names/`・`entry-undecided/`・`syntax/` → `dist/` の生成（39書、#975）。`--check` で一致確認、`--stats` で容量 |
| `tools/upload-delivery.cjs` | `dist/` を非公開バケット `red-edition` の `<書>/<章>.json` に置く。手順は `docs/development/red-edition-ot-display.md`（本人が service role の鍵で実行。`--check` で一致確認） |

## 出典とライセンス

- **本文・形態・lemma・Strong 番号・英語グロス**：MACULA Hebrew Linguistic Datasets, available at https://github.com/Clear-Bible/macula-hebrew/ （© 2022-2024 Biblica, Inc.、**CC BY 4.0**）。使った版はコミット `47db250bd55d0d8577f2a94fba114ef16c35b23c` の `WLC/lowfat/05-Deu-*-lowfat.xml`。MACULA の本文は Westminster Leningrad Codex、形態は OpenScriptures Hebrew Bible（CC BY 4.0）、英語グロスは Cherith Glosses（Andi Wu, Cherith Analytics, CC BY 4.0）に由来する。
  - 変更点：属性の取捨（下の「収録しないもの」）と欄名の付け替え、トークンを xml:id の順に並べ直したこと、日本語訳の節番号を足したこと。本文の文字は一字も変えていない。
- **節番号の対応**（`verse-map.json`）：TVTMS（Translators Versification Traditions with Methodology for Standardisation）, Tyndale House Cambridge / STEPBible.org（**CC BY 4.0**）、https://github.com/STEPBible/STEPBible-Data （コミット `5de0a47f35f0fc13dfe1430d104e5db8a4285f9c`）から作成。
- **TAHOT**（Tyndale House Cambridge / STEPBible.org, CC BY 4.0）は、異読の件数、ケティブ／ケレ（`data/ketiv-qere/`、1,323語）、節の途中で日本語訳の節が変わる箇所の区切りに使った。TAHOT のファイル自体は「コピーを他所に置かないでほしい」と求めているので、リポジトリには入れていない（リポジトリに置くのは、件数・箇所の参照と、ケティブ／ケレの行から抜き出した欄だけ）。
- **TIPNR**（Translators Individualised Proper Names with all References）, Tyndale House Cambridge / STEPBible.org（**CC BY 4.0**）、https://github.com/STEPBible/STEPBible-Data 。固有名詞の同定（`names/`、#981）に、事実の欄（個体の区別・家族関係・部族・参照箇所・番号）だけを使った。説明文の欄は使わず、文は自前で書いた。個体の結び付けには TAHOT の印を使った。
- 素材のファイル（XML・TSV）はリポジトリに入れていない。MACULA の素材には、権利確認まで再配布しない意味領域（SDBH）と LXX 対応が含まれるため。

旧約39書の実測（キュー #964）は、同じコミットで `WLC/lowfat/` 全体、TAHOT 全4ファイル、TVTMS、TBESH を取得して実行する。

```sh
git -C macula-hebrew sparse-checkout set --no-cone '/WLC/lowfat/'
git -C STEPBible-Data sparse-checkout set --no-cone '/Translators Amalgamated OT+NT/TAHOT*' '/Versification/TVTMS*' '/Lexicons/TBESH*'
node hebrew/tools/inventory-ot.cjs --macula macula-hebrew/WLC/lowfat --stepbible STEPBible-Data   # --check で一致確認
```

## 形式（`data/DEU/<章>.json`）

緑版 `public/bible_data/nt/<書>/<章>.json` と同じく、章ごとにトークンの配列を持つ。トークンは **MACULA の xml:id の順（＝本文の語順）** に並ぶ。lowfat XML の要素の並びは構文木の順で、26節で本文の語順と違うため、並べ直している。

| 欄 | 内容 |
| --- | --- |
| `corpusId` / `language` | `"OT"` / `"hbo"`（古典ヘブライ語） |
| `tokenId` | **MACULA の xml:id そのもの**（例 `o050060010011`）。`o`＋書2桁＋章3桁＋節3桁＋語3桁＋形態素1桁。前置詞に吸収された冠詞は末尾に `ה` が付く（例 `o050010010111ה`）。**以後の語義割り当てはこの値に結び付けるので、変えない** |
| `wordId` | 語単位への束ねキー＝`tokenId` の先頭12字（書・章・節・語番号）。同じ `wordId` の形態素が1つの語（接頭辞・本体・接尾辞）。マケフ（־）で結ばれた語は別の `wordId` |
| `ref` | MACULA の ref（`DEU 6:1!2`＝6章1節の2語目） |
| `book` / `chapter` / `verse` | 書・章・節。**ヘブライ語の節番号**（文字列） |
| `chapterJa` / `verseJa` | 日本語訳（口語訳・文語訳）の章・節。ずれない節は `chapter`・`verse` と同じ |
| `text` | 本文（母音記号・アクセント記号つき。MACULA の `<w>` の中身のまま。Unicode 正規化はしていない） |
| `after` | 語の後ろに来る文字（空白・マケフ ־・ソフ・パスーク ׃・パセク ׀・段落記号 ס／פ）。MACULA の after のまま |
| `elided` | 前置詞に吸収されて文字の無い冠詞なら `true`（`text` は空） |
| `strong` | 拡張 Strong 番号。MACULA の strongnumberx に `H` を付けたもの（例 `H2050b`）。ギリシャ語の `G…` と区別するため。複合固有名詞の一部（29件）は MACULA に値が無く空 |
| `lemma` / `strongLemma` | MACULA の lemma / stronglemma |
| `morph` | 形態コード（OpenScriptures Hebrew Bible 方式。例 `Vqp3ms`） |
| `pos` / `class` / `type` | 品詞・分類（MACULA の値のまま） |
| `stem` | 語幹（qal・piel・hiphil 等。動詞のみ）。MACULA が `unknown: v`・`unknown: u` とする8件もそのまま |
| `person` / `gender` / `number` / `state` | 人称・性・数・状態（絶対形／連語形）。MACULA の値のまま（`unknown: x` 等を含む） |
| `role` | 構文上の役割（MACULA の role。付いているトークンだけ） |
| `lang` | `H`（ヘブライ語）。申命記にアラム語は無い |
| `english` / `gloss` | **英語グロス。語義割り当ての照合材料で、表示用ではない。** `english` は MACULA の english（Cherith Glosses。形態素単位、無いトークンがある）、`gloss` は MACULA の gloss（語の位置に合わせて句単位で付く値。`[is].the` のような形を含む） |
| `japanese` | 日本語グロス欄。**空で始める**（段階3以降で埋める） |

### 収録しないもの

`sdbh`・`lexdomain`・`coredomain`・`contextualdomain`（意味領域）、`sensenumber`、`greek`・`greekstrong`（LXX 対応）は**収録しない**。意味領域と LXX 表示は権利確認が済むまで表示・再配布しない決定（2026-12-15）のため。棚卸しでは sensenumber の付いたトークンの**件数だけ**を数えた。

あわせて、`mandarin`・`frame`・`subjref`・`participantref`（後の三つは #974 から割り当ての条件の照合にだけ使う。データには書かない）、素材に「**」の印や置換文字が混じる値のある `transliteration`、`text` と同じ文字を形態素の切り方だけ変えて持つ `unicode` も収録しない。変換器は許可リスト方式で、想定外の属性が素材に現れたら止まる。

## 再生成

```sh
# 素材の取得（データファイルだけ。素材側のスクリプトは使わない）
git clone --filter=blob:none --no-checkout https://github.com/Clear-Bible/macula-hebrew
git -C macula-hebrew sparse-checkout set --no-cone '/WLC/lowfat/05-Deu-*' '/sources/Cherith/'
git -C macula-hebrew checkout 47db250bd55d0d8577f2a94fba114ef16c35b23c
git clone --filter=blob:none --no-checkout https://github.com/STEPBible/STEPBible-Data
git -C STEPBible-Data sparse-checkout set --no-cone '/Translators Amalgamated OT+NT/TAHOT Gen-Deu*' '/Versification/TVTMS*'
git -C STEPBible-Data checkout 5de0a47f35f0fc13dfe1430d104e5db8a4285f9c

M=macula-hebrew/WLC/lowfat
T="$(ls STEPBible-Data/Versification/TVTMS*.txt)"
A="$(ls STEPBible-Data/Translators\ Amalgamated\ OT+NT/TAHOT\ Gen-Deu*.txt)"
node hebrew/tools/convert-deu.cjs --macula $M --tvtms "$T"            # 変換（--check で一致確認）
node hebrew/tools/verify-deu.cjs --macula $M                          # 検査
node hebrew/tools/inventory-deu.cjs --macula $M --tahot "$A" --tvtms "$T" \
     --cherith macula-hebrew/sources/Cherith/glosses/wlc-gloss.tsv   # 実測
```

`verify-deu.cjs` は `--macula` なしでも、置いてあるデータだけで件数・識別子・残渣・収録しない欄の検査ができる。

## 素材について分かっていること（表示・割り当ての段階への申し送り）

事実の記録で、判断はしていない。詳細は `inventory/DEU.md`。

- **語間の区切りが欠ける箇所**：語末の形態素の `after` が空なのに次の語が続く箇所が96件ある（MACULA の節本文 `<p>` も同じく空白が無い）。十戒（5:6–19）に集中し、6:4（シェマー「שְׁמַ֖עיִשְׂרָאֵ֑ל」）も含む。パセク（׀）の after 76件は、前後に空白が無い。変換は素材のまま。表示の段階で語の区切りをどう扱うかを決める必要がある。
- **複合固有名詞**：`<c>` でまとめられた複合名（קָדֵשׁ בַּרְנֵעַ 等）14箇所は、語ごとに別のトークン（計29）になり、lemma は名前全体（例 `קָדֵשׁ בַּרְנֵעַ`）、strong は空。
- **代名詞接尾辞の lemma**：人称・性・数によらず `הוּא` が付く（5件は `מִן`）。区別は strong（接尾辞の字ごとの番号。例：ךָ は `H3509b`、כֶם は `H3641b`）と morph（例 `Sp2ms`）にある。
- **lemma の表記揺れ**：同じ Strong 番号で母音記号の有無だけが違う lemma がある（`הָלַךְ`／`הלך`〈H1980〉、`חָיָה`／`חיה`〈H2421〉等）。

## 申命記以外の38書（キュー #967）

トークンの欄と並びは申命記と同じ。違いは次のとおり。

- **書コード**：`book` はリポジトリの書コード。`ref` は MACULA の値のままなので、ナホム書だけ `book` が `NAH`、`ref` が `NAM …` になる。
- **アラム語**：`lang` が `A` のトークン（7,549。創世記2・エズラ記1,835・エレミヤ書25・ダニエル書5,687）は `language` を `arc` にした。
- **`strong` が2値のもの**：素材が `|` で2つ持つ3件は `H…|H…`。
- **英語グロスの数字**：`english`・`gloss` に「200」のような数字だけの値が18ある（数詞の訳。素材のまま）。

### 節番号（`verse-map.json`・`chapterJa`・`verseJa`）

- **詩篇の表題**は `verseJa` を `"0"` とした（日本語訳では番号が無い）。リポジトリの口語訳・文語訳の JSON は、表題を1節の先頭にかっこ書きで入れているので、訳文を引くときは1節を見る。
- **1つの節が日本語訳の2つの節に当たる箇所**は59ある（詩篇で表題が1節の中にある53と、列王紀上18:34・20:3・22:21、ネヘミヤ記7:67、詩篇13:6、イザヤ書63:19）。`hebrewToJa` の値は配列になり、`splits` に語の範囲がある。各トークンの `chapterJa`・`verseJa` は語の単位で分けてある。区切りは TAHOT の参照により、表題以外の6箇所は口語訳・文語訳の本文でも同じ位置で切れることを読んで確かめた。
- **番号は英語 KJV 系**。リポジトリの口語訳（JA1955）の JSON だけの違いは写していない：次の節にまとめられて番号が無い節（民数記15:4、歴代志上16:12、詩篇49:8・58:4・63:5・65:2・76:8・89:50・105:5・106:21・132:3・132:4、箴言26:18、イザヤ書4:3）と、47:9 を2つに分けた詩篇47:10。文語訳は出エジプト記7:25が無い。

### ケティブ／ケレ（`data/ketiv-qere/<書>.json`）

| 欄 | 内容 |
| --- | --- |
| `tahotRef` | TAHOT の参照（英語の節番号。違うときはかっこ内にヘブライ語の節番号） |
| `chapter`・`verse`／`chapterJa`・`verseJa` | ヘブライ語／日本語訳の章節 |
| `kind` | `meaning`＝TAHOT の Q(K)（意味に関わる違い、1,013）、`spelling`＝Q(k)（綴りだけ、310） |
| `wordId` | 対応する本文の語。子音字がケレかケティブのどちらかと一致した語だけに付ける。28件は空（ケレが無い語や、切れ目が違って2語に分かれる語など。推測で結ばない） |
| `textIs` | MACULA の本文がどちらの子音字か（`qere` 1,230・`ketiv` 61・`both` 4・空 28） |
| `qere`・`ketiv` | `text`・`strong`（TAHOT の番号体系。MACULA の番号とは違う）・`morph`。`spelling` のケティブは TAHOT に番号・形態が無い。ケレが無い語（書かれているが読まない）は `qere` が空 |
| `leningrad` | レニングラード写本の文字（ケティブの子音字にケレの母音記号） |

申命記の26語もここに入れた（`data/DEU/` は変えていない）。TAHOT の復元（R）と七十人訳からの補い（X）は入れていない。

### 再生成

素材の取得は上の「旧約39書の実測」と同じ（TBESH は不要）。

```sh
node hebrew/tools/convert-ot.cjs --macula macula-hebrew/WLC/lowfat --stepbible STEPBible-Data   # --check で一致確認
node hebrew/tools/verify-ot.cjs --macula macula-hebrew/WLC/lowfat                              # --macula なしでも件数・形の検査はできる
```

## 用例割り当ての下書き（キュー #969）

すべて下書きで、確定したものは無い。公開面には出さない。

- **行の形**：`data/<書>.json` の `verses` は、節ごとに `[tokenId, 見出しの番号, 語義の番号, 根拠]` を並べる。根拠は、数字＝`conditions.json` の条件の番号、`p`＝目録に挙げた箇所、`o`＝見出しの語義が一つだけ。語義が `null` の行は未決定で、根拠の欄が理由（`X` 条件の食い違い、`S` 条件が分けない、`N` 条件なし、`D` 読みが分かれる）。
- **未決定の候補**（#979）：未決定の行は後ろに二つの欄が付く。`[tokenId, 見出しの番号, null, 理由, [候補の語義の番号], 作り方]`。作り方は `c` 合った条件・`e` 手がかりで絞った・`a` 見出しの全語義（絞れていない）・`1` 語義が一つだけ。**候補は決定ではない**（一つだけでも同じ）。並びは番号順で、順位ではない。
- **日本語グロス**は持たない。割り当てた語義のラベル（目録）から引く。未決定は空。
- **「残り」は根拠にしない**：目録で「残り」だった語義は、条件を書くか、未決定に残すかを語義ごとに決めた（`conditions.json` の `rest`）。
- 条件は標本を目で見て直したもので、全用例を人が読んで確かめたものではない。

```sh
A="--macula macula-hebrew/WLC/lowfat --stepbible STEPBible-Data"
node hebrew/tools/build-assignments.cjs $A          # --lint で原稿の検査、--check で一致確認
```

## 20〜99回の lemma（キュー #971）

目録と割り当てを、100回以上の帯とは別のファイルに分けた。原稿と条件の書き方、生成器は同じで、`--band 20-99` を付けて動かす。帯の定義は `tools/lib-catalog.cjs` の `BANDS`。

- **見出しの番号は全帯の通し番号**：100回以上が 1〜1038、この帯が 1039〜2922。二つの帯の割り当てを合わせても番号はぶつからない。
- **100回以上の目録・割り当ては変えていない**（生成物は1バイトも変わらない）。`assignments/chapters.json` の `below100` には、この帯の分がそのまま入っている。この帯の `chapters.json` では、ほかの帯の lemma を `otherBand` に数える。
- **「残り」を根拠にした語義は無い**。語義が二つ以上の見出しには、すべての語義に条件か箇所を書いた。条件に合わない用例は未決定に残した。語義が一つだけの見出しは、100回以上の帯と同じく根拠を `o` とした。
- 語義区分は用例（出現箇所と MACULA の英語グロス）をもとに書いた。BDB との照合は #982 で行った（下の「BDB との照合」）。
- 条件は標本を口語訳と並べて見て直したもので、全用例を人が読んで確かめたものではない。

```sh
A="--macula macula-hebrew/WLC/lowfat --stepbible STEPBible-Data --band 20-99"
node hebrew/tools/build-sense-catalog.cjs $A        # 先に目録（--lint・--check も同じ）
node hebrew/tools/build-assignments.cjs $A
```

## 5〜19回の lemma（キュー #972）

20〜99回の帯と同じ形で、さらに別のファイルに分けた。`--band 5-19` を付けて動かす。

- **見出しの番号は 2923〜5219**（1〜2922 は上の二つの帯）。上の二つの帯の目録・割り当ては1バイトも変えていない。
- **語義が一つだけの見出しが多い**（1,725見出し）。根拠は `o`（lemma・Strong・語幹の一致）で、ほかの語義と分ける条件があるわけではない。まとめた語義をさらに分けるべき見出しが残っている可能性がある。
- **固有名の一部と見た見出し**（「バテシバ」「ラブシャケ」など）は目録に語義を立てず、未決定（`N`）に残した。対象外にするかどうかは決めていない。
- **読みが分かれる箇所**は、目録の「要確認」の注に箇所を書き、割り当てでは未決定（`D`）に残した。
- 語義区分は用例（出現箇所と MACULA の英語グロス）をもとに書いた。BDB との照合は #982 で行った（下の「BDB との照合」）。
- 標本を口語訳と並べて見て直したもので、全用例を人が読んで確かめたものではない。

```sh
A="--macula macula-hebrew/WLC/lowfat --stepbible STEPBible-Data --band 5-19"
node hebrew/tools/build-sense-catalog.cjs $A        # 先に目録（--lint・--check も同じ）
node hebrew/tools/build-assignments.cjs $A
```

## 1〜4回の lemma（キュー #973）

上の帯と同じ形で、さらに別のファイルに分けた。`--band 1-4` を付けて動かす。

- **見出しの番号は 5220〜8785**（1〜5219 は上の三つの帯）。上の三つの帯の目録・割り当ては1バイトも変えていない。
- **用例が少ないので、無理に分けなかった**。目録の3,536見出しのうち3,418は語義が一つだけで、根拠は `o`（lemma・Strong・語幹の一致）。ほかの語義と分ける条件があるわけではない。
- **意味がはっきりしない語・読みが分かれる語**は、多くを語義一つに寄せ、定義に「意味ははっきりしない」「読みは分かれる」などと書いた。割り当て済みでも、意味が確かという印ではない。
- **固有名の一部と見た見出し**（「エビル・メロダク」「ミルコム」など）は `N`、二つに分けて書かれ番号もグロスも無い語などは `A`、本文の理解が分かれるものは `D` として、目録に語義を立てず未決定に残した。
- 語義区分は用例（出現箇所と MACULA の英語グロス）をもとに書いた。BDB との照合は #982 で行った（下の「BDB との照合」）。
- 標本を口語訳と並べて見たもので、全用例を人が読んで確かめたものではない。

```sh
A="--macula macula-hebrew/WLC/lowfat --stepbible STEPBible-Data --band 1-4"
node hebrew/tools/build-sense-catalog.cjs $A        # 先に目録（--lint・--check も同じ）
node hebrew/tools/build-assignments.cjs $A
```

## BDB との照合（キュー #982）

目録の全語義を BDB と照らし合わせ、合った 10,880 語義を画面で「照合済み」と出す。残りの 577 語義は「下書き」のまま。件数・ずれ・割り当ての標本点検は `catalog/REPORT-982.md`。

- 「照合済み」は語義の分け方についてだけの印で、用例への割り当ては下書きのまま。「確認済み」とは書かない。
- 判定は `catalog/bdb/source/checks.tsv`（1語義1行）。**目録のラベルか定義を変えたら、BDB と照らし直してこの行も直す**（直さないと生成器が止まる）。
- 順番：目録 → 割り当て → `build-bdb-check.cjs` → `build-delivery.cjs`。

```sh
node hebrew/tools/build-bdb-check.cjs            # --check で一致だけ確かめる。--bdb <HebrewLexicon> で BDB の項目 id も確かめる
```

## 未決定の詰め（キュー #974）

四つの帯の未決定を見直し、根拠を条件に書けるものだけを割り当てた。件数と理由は `assignments/REPORT-974.md`、見出し別の全件は `assignments/UNDECIDED-974.tsv`。割り当てはすべて下書きのまま。

- **条件の部品を足した**：素材の構文木と `frame`・`subjref`・`participantref` から、かかる動詞・前置詞句の中心の名詞・主語・目的語・代名詞の指す相手を引けるようにした。書き方は `assignments/source/conditions.txt` の冒頭。これらの値は照合にだけ使い、生成物には書かない。意味領域（SDBH）・LXX 対応・`sensenumber` は使わない。
- **目録の区分を変えた**：לְ に「〜に（位置）」「〜で、〜のさまで」、בְּ に「〜に、〜を（動作や思いの対象）」を足した。
- **すでに割り当てていた用例も変えた**：前置詞の「to」だけで受け手や方向に入れていたものなど。件数と理由は報告にある。
- 残した未決定は、文脈を読まないと決まらないもの。条件をこれ以上細かくすると、誤った割り当てが増える。
