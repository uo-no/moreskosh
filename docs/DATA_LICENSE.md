# DATA LICENSE

本ドキュメントは、本リポジトリに含まれるデータの出典・利用形態・加工内容を整理したものである。

本リポジトリに含まれるデータは複数の外部由来データおよび独自生成データから構成されており、それぞれ性質が異なるため分離して記載する。

---

## 1. macula-greek-SBLGNT

### ■ 出典
MACULA Greek Linguistic Datasets, available at https://github.com/Clear-Bible/macula-greek/

### ■ データ概要
macula-greek-SBLGNTを基にした派生データ。

### ■ 加工内容
- token単位の解析情報を保持
- lemma・形態素情報を保持
- 節（verse）単位で再構成
- 表示用データ構造へ正規化

### ■ 再構成・正規化の定義
macula-greek-SBLGNTのtoken・lemma・形態素情報を保持したまま、節（verse）単位で再構成し、アプリケーション表示用データ構造へ変換する処理。

### ■ 元データとの関係
- 原データの逐次コピーではない
- 構造変換および再集約を含む派生データ
- token単位からverse単位への再構成を含む

---

## 2. bible_data

### ■ データ概要
聖書表示用の内部データ構造。

### ■ 生成元
macula-greek-SBLGNTを基に再構成されたデータ。

### ■ 特徴
- 節単位で整理された表示用データ
- アプリケーション表示用途に最適化された構造
- 原典データそのものではない

---

## 3. Abbott-Smith Dictionary Data

### ■ データ概要
Abbott-Smith辞書データ（lexical reference）を基に構造化したデータ。

### ■ 加工内容
- 英語辞書データを参照
- 日本語説明を追加（人手およびAI支援による生成）
- 辞書データとしての再構成を実施

### ■ データ性質
- 辞書情報を基盤とした派生データ
- 日本語部分は独自生成データを含む

---

## 4. 外部意味領域注釈（削除済み・2026-11-21 #196）

### ■ 経緯
MACULA Greek Linguistic Datasets に含まれる意味領域注釈（UBS MARBLE 由来）を参照していた。MACULA 全体のライセンス表記だけでは、本アプリが公開している加工済みデータの再配布条件が確定しないため、2026-11-21 のユーザー決定により分離保持ではなく**削除**とした。

### ■ 削除したもの（2026-11-21 完了）
- `bible_data` 全トークンの注釈コード（旧 `ln` / `domain` フィールド）
- `lexicon-lite.json` の注釈コード（旧 `ln` / `domains` フィールド）
- `assets/data/index/` の語索引・クラスター索引・表示ラベル（3 ファイル）
- `search-concepts.json` の注釈コード（旧 `domains`）
- 注釈を前提とした「関連する語／意味グループ」UI 一式と、その読み込み処理
- 語彙データ・監査出力・IGSD 注記に含まれていた注釈番号の記述

### ■ 置き換えたもの
読書エンジンの照合（語順で読むの語義置換・前置詞句の助詞照合・semanticInfo）は、注釈コードを**不透明な内部キー**へ置換して維持した。
- `token.sense`：(lemmaId, 注釈) 単位のセンスキー（`s<n>`）
- `token.senseGroup`：主ドメイン単位のグループキー（`g<n>`）

キーは乱数順に割り当てた無意味な連番で、元の番号体系・分類名・ラベルを表さない。コード→キーの対応表は移行時にメモリ内でのみ生成し、保存していない（コミット・作業ファイルのいずれにも残していない）。エンジンはキーを等値比較するだけで、照合結果は移行前とバイト単位で同一であることを全 NT トークンで確認した。

### ■ 再混入の防止
- 置換は `scripts/migrate-semantic-keys.cjs` で恒常化している。上流から `bible_data` を取り直して注釈が再混入した場合は、本スクリプトを実行すると既存キーを引き継いで内部キーへ置換する
- `node scripts/migrate-semantic-keys.cjs --check`（`npm run check:semantic-keys`）で、公開データに注釈コード・旧フィールド・削除済み索引が残っていないことを検査する

### ■ 残る事項
- Git の履歴には削除前のデータが残る（履歴の書き換えは行っていない）

---

## 5. SBLGNT Apparatus（テキスト批判装置）

### ■ 出典
jjmccollum/sblgnt-tei, available at https://github.com/jjmccollum/sblgnt-tei

### ■ 帰属表示
The Greek New Testament: SBL Edition © 2010 Society of Biblical Literature and Logos Bible Software.
Apparatus encoded in TEI XML by Joey McCollum (2021).

### ■ ライセンス
CC BY 4.0（クリエイティブ・コモンズ 表示 4.0 国際）ライセンスのもとで利用可能であることを確認済み。
ライセンス原文: https://github.com/jjmccollum/sblgnt-tei/blob/main/LICENSE

### ■ ソースファイル
`work/apparatus/sblgnt_tei.xml`（本リポジトリ内に保存、生成スクリプトの入力）

### ■ 生成物
`public/assets/data/apparatus.json`（`scripts/build-apparatus.cjs` により生成）

### ■ データ概要
SBLGNT（SBL Greek New Testament）本文に対するテキスト批判装置。
SBLGNT の採用読みと、WH・Treg・NA27・TR・RP・ECM 等の主要版における異読を収録。

### ■ 収録範囲（実測値）
- 異読エントリ数: 6,929件（NT全27書巻）
- 代替読み数: 14,132件
- 参照版: ECM / Greeven / Holmes(SBLGNT) / NA(NA27) / NIV(Reader's GNT) / RP(Byzantine) / TR / Treg / Tregmarg / WH / WHapp / WHmarg / WHspur

### ■ 加工内容
- TEI XML を構造化 JSON へ変換
- 既存 bible_data（macula-greek-SBLGNT由来）のトークン参照を付加
- Unicode NFC正規化によるギリシャ語文字照合
- 元データの内容・読みは変更しない

### ■ 元データとの関係
- SBLGNT テキスト自体は bible_data（項目1・2）がすでに収録
- 本データはその異読情報のみを追加
- SBL Errata に記録された誤りは Joey McCollum による修正（@resp="#JJM"）が適用済み

### ■ 個別写本データについて
本データは版（edition）レベルの証人情報のみを収録する。
個別写本（パピルス・大文字写本・小文字写本）の読みは含まない。
写本レベルのデータは INTF/DBG が著作権を保持しており、公開再配布可能な形では入手できない（2026-10現在）。

---

## 6. AIの利用範囲

本プロジェクトではAIを以下の用途で使用している：

- コード生成の補助
- 翻訳作業の補助
- データ構造整理の補助
- 語義の分け方・説明文の下書き、他の言語への下訳（NTSDB）
- 語義の仕分け・集計を行うプログラムのコード作成（NTSDB）

AI の出力は下書きであり、そのまま採用していない。未決定として残された用例と下書きは人が1件ずつ確認して確定させ、最終的なデータ構造および仕様決定も人間によって行われている。工程の正本は `docs/ntsdb-process-canonical-2026-11-30.md`。

---

## 6. データの位置づけまとめ

本リポジトリのデータは以下の3分類に整理される：

- 外部由来データ（macula / Abbott-Smith。外部意味領域注釈は §4 のとおり削除済み）
- 派生・再構成データ（bible_data）
- 補助生成データ（AI支援による日本語説明等）

---

## 7. ライセンス・利用条件

各データのライセンスおよび再配布条件は提供元の規約に従う。

### SBLGNT

SBL Greek New Testament (SBLGNT) は、Faithlife / Logos Bible Software が Michael W. Holmes 編集のもとで公開している。CC BY 4.0（クリエイティブ・コモンズ 表示 4.0 国際）ライセンスのもとで利用可能であることを確認済み。

### MACULA Greek Linguistic Datasets

MACULA Greek Linguistic Datasets は © Biblica, Inc. である。CC BY 4.0（クリエイティブ・コモンズ 表示 4.0 国際）ライセンスのもとで利用可能であることを確認済み。

本リポジトリは CC BY 4.0 の帰属表示義務を満たすよう管理する。

### GLAUx

語ページの「裏づけ」タグ（新約・LXX・教父）のうち、LXX・教父の分は GLAUx（Greek Language Automatically Under Xamination）のコーパスに基づく。作成者は Alek Keersmaekers（KU Leuven）。ライセンスは CC BY-SA 4.0（表示・継承）。

- 帰属文の基本形：「LXX・教父の裏づけ判定は GLAUx（Alek Keersmaekers, KU Leuven, CC BY-SA 4.0）のコーパスに基づく」（JA／EN／ES）。
- 表示面：静的な語ページのクレジット欄（`scripts/build-static-pages.cjs` の CREDITS）、検索ツールの語ページ（拡張照合行の直下）。
- 本プロジェクトは GLAUx 本体を再配布せず、裏づけ判定の結果（語義ごとの layers）のみを保持する。
- CC BY-SA 4.0 の継承条件の適用範囲（派生データの扱い）は《要確認》。

---

## 7-2. 翻訳本文：Karl XII:s bibel (1873)

### ■ 出典
- 版：Karl XII:s bibel（1873年改訂版。英国外国聖書協会 BFBS 印刷版の OCR を1976年の再版で照合したテキスト）。
- 入手元：CrossWire SWORD Project のモジュール **SweKarlXII1873**（Distribution License: Public Domain、OSIS 形式、UTF-8）。取り込みに使ったコピーは GitHub scrollmapper/bible_databases の `sources/sv/SweKarlXII1873`（CrossWire モジュール由来）。

### ■ ライセンス
パブリックドメイン。

### ■ 加工内容
- OSIS マークアップを除去し、書・章・節の構造へ変換（`scripts/karlxii1873/convert.py`）。新約27書・260章・7,954節。節区切りの差は `scripts/karlxii1873/VERSIFICATION.md` に記録。
- 訳文とギリシャ語トークンの対応表（`public/assets/data/alignment/KARLXII1873/`）は本プロジェクトの独自作成データ（モデル支援で章別 spec を作成し、`scripts/karlxii1873/build.py` の機械検証を通したもの）。

### ■ 配置
- 本文：`public/translations/KARLXII1873/`
- 対応表：`public/assets/data/alignment/KARLXII1873/`

---

## 7-3. 関連箇所データ（UBS Parallel Passage Database）

### ■ 出典
UBS Parallel Passage Database © 2023 United Bible Societies。入手元：https://github.com/ubsicap/ubs-open-license （`parallel passages/ParallelPassages.xml`）。

### ■ ライセンス
CC BY-SA 4.0（クリエイティブ・コモンズ 表示-継承 4.0 国際）。ライセンス原文：https://creativecommons.org/licenses/by-sa/4.0/

### ■ 加工内容
- 並行箇所グループを新約の節単位に再構成し、旧約の参照先は本プロジェクトの LXX 本文（`public/bible_data/lxx`）の章・節に照らして遷移先を決定（`scripts/build-related-passages.cjs`）。
- 派生物であり、同じ CC BY-SA 4.0 で提供する（生成物の `_notice` に明記）。

### ■ 生成物・表示
- 生成物：`public/assets/data/related-passages.json`（直接編集しない）。
- 表示：リーダーの「並行箇所」（#685 で「関連する箇所」から改称）に出典行を表示（`public/app/ui/related-passages.js`）。アプリ情報ページの出典表にも記載。

### ■ FishGate の並行箇所（#685）
- 加工内容：グループをそのまま書ごとに持ち直し、旧約の節番号をヘブライ語本文（MT）の番号から口語訳1955 の番号へ合わせた（`scripts/lib/versification-mt-en.cjs`）。語の対応の数字（0〜5）は UBS のまま持ち、数字の長さが本プロジェクトのトークン数と一致する新約の箇所に印を付けた（`scripts/build-fishgate-parallels.cjs`）。
- 生成物：`public/assets/data/parallels/<書>.json`・`_index.json`、`scripts/data/parallels/_report.json`（直接編集しない。`_notice` に CC BY-SA 4.0 と変更内容を明記）。
- 表示：FishGate の本文の下の注釈「並行箇所」に出典行（CC BY-SA 4.0）。
- 書き出し：記録した並行箇所は、書き出し（.txt／.docx）で他の部分と別の節に分け、その節だけに CC BY-SA 4.0 の注記を付ける（`public/app/account/account-export.js`）。BY-SA が他の部分（利用者のメモ・相互参照）に及ばないようにするため。

---

## 7-3b. 相互参照データ（OpenBible.info Cross References、#685）

### ■ 出典
OpenBible.info の Cross References（https://www.openbible.info/labs/cross-references/）。入手元：https://a.openbible.info/data/cross-references.zip（`cross_references.txt`。取得時のヘッダ：`#www.openbible.info CC-BY 2026-12-14`）。土台はパブリックドメインの Treasury of Scripture Knowledge で、利用者の投票による重みが付いている。

### ■ ライセンス
CC BY 4.0（クリエイティブ・コモンズ 表示 4.0 国際）。ライセンス原文：https://creativecommons.org/licenses/by/4.0/

### ■ 加工内容
- 起点の節の書ごとに分け、節ごとに投票の多い順（同数は聖書の順）に並べた（`scripts/build-openbible-xrefs.cjs`）。
- 節番号は英語訳（KJV 系）の番号から本プロジェクトの番号へ合わせた（新約は `bible_data/nt`、旧約は口語訳1955。既知のずれ 2CO 13:13–14 → 13:12–13 を吸収）。本プロジェクトに無い節を含むリンクと、投票数が負のリンクは落とし、件数を `_report.json` に出した。
- 派生物には CC BY 4.0 と変更内容を `_notice` に明記。

### ■ 生成物・表示
- 生成物：`public/assets/data/xrefs/<書>.json`・`_index.json`、`scripts/data/xrefs/_report.json`（直接編集しない）。
- 表示：FishGate の右の面の「相互参照」（スマホ幅・旧約の箇所では本文の面の中の節）に出典行。読書モード（リーダー）には出さない。
- 書き出し：記録した相互参照は、書き出しで出典（CC BY 4.0）を付けた節にまとめる。

---

## 7-4. Cherith Glosses（英語グロス）

### ■ 出典
Cherith Glosses（Andi Wu）、© 2023 Cherith Analytics。

### ■ ライセンス
CC BY 4.0（アプリ情報ページの出典表の記載に従う）。

### ■ 表示上の帰属
アプリ情報ページの出典表（JA／EN／ES／SV）と、検索ツール（Greekn）の入口画面に出典行を表示する。

### ■ 取り込み経路（2026-11-21 確認）
本アプリの `english` フィールドは MACULA Greek（Clear-Bible/macula-greek）の単語属性 `english` に対応し、MACULA のコンポーネント表記により Cherith Glosses 由来であることを確認した。すなわち Cherith Glosses は MACULA 経由で取り込まれており、単独の配布元から直接取得したものではない。出典 URL は MACULA のリポジトリ https://github.com/Clear-Bible/macula-greek とする。bible_data のリポジトリへの取り込みは 2026-07-01（コミット a8eef8c2）。2026-11-21 に ROM 1:1 のトークンで現行 MACULA の属性値と照合し、一致を確認した。

---

## 7-5. 翻訳本文の出典

アプリ情報ページの出典表に記載している内容を、ここにも記録する。取り込み元については 2026-11-21 に本文照合を行い、下記の「取り込み元の記録」のとおり確認した。

| 翻訳ID | 名称 | 出典表の記載 | 配置 |
| --- | --- | --- | --- |
| WEB | World English Bible | Public domain（EN の出典表） | `public/translations/WEB/` |
| RVR1909 | Reina-Valera 1909 | Dominio público — texto obtenido de eBible.org（ES の出典表） | `public/translations/RVR1909/` |
| JA1955 | 聖書 口語訳 | 日本聖書協会、1955年 | `public/translations/JA1955/` |
| BUN | 聖書 文語訳 | 日本聖書協会、1917年改訳 | `public/translations/BUN/` |

### ■ 取り込み元の記録（2026-11-21、本文照合により確認）

- WEB: 配布元は eBible.org（engwebp、USFM 形式で配布）。2026-11-21 に ROM 1章の全32節を eBible.org の現行 USFM と照合し、一致を確認した。リポジトリへの取り込みは 2026-11-05（コミット 83aa0df4）。
- RVR1909: 配布元は eBible.org（spaRV1909）。同日、ROM 1章の全32節を照合し、一致を確認した。取り込みは 2026-11-07（コミット d34a91ac）。
- JA1955: scrollmapper/bible_databases の JapKougo（「口語訳『聖書』(1954/1955年版)」と表記）と GEN 全1,533節を照合し、文言の一致を確認した（差異は句読点後の空白の有無のみ）。版の同定は下記の開発者確認による。
- BUN: 取り込み元は scrollmapper/bible_databases の JapBungo と特定した（GEN 全1,533節を照合し実質一致。唯一の差異は配布側データへのバックスラッシュ混入1件で、本アプリのデータには含まれていない）。同リポジトリの版表記は「明治元訳『舊約聖書』(1953年版)／大正改訳『新約聖書』」であり、出典表の記載（日本聖書協会、1917年改訳）は新約の改訳年を指すものと整合する。リポジトリへの取り込みは 2026-07-01（コミット a8eef8c2）。明治・大正期の翻訳であり、著作権の保護期間は満了している。
  - 2026-12-24（キュー #786）：取り込みで落ちていた2SA 19:25と2CH 2:12を、取り込み元の JapBungo（`formats/json/JapBungo.json`）から補った。配布側では 2SA 19:25 は19:26の頭に、2CH 2:13 は2:12の末尾に、空白1つで続けて入っているので、その空白で分けた（文字は変えていない）。同日、全書を節単位で突き合わせ、本文が落ちていた箇所はこの2か所だけだった。紙の底本との照合はしていない。
  - 2026-12-24（キュー #814）：JHN 19:14 の「第十時」を、取り込み元の JapBungo に合わせて「第六時」に直した（原文も ἕκτη）。同日、全書の文字を取り込み元と突き合わせ（`JapBungo.json` の sha256 は `5b5d0e4d…91a8d8262`）、文言の食い違いはこの1字だけだった。残る違いは、節の割り方・見出しの位置・括弧・空白・字体（JHN 10:33・10:36 の「涜」と「瀆」）・配布側に混入した記号で、直していない。紙の底本との照合はしていない。

- WEB 旧約（節ごとの文字数だけ、2026-12-08、キュー #595）：/prep の比較画面の割り振りの物差しとして、`public/assets/data/compare-ruler/WEB/` に旧約39書の節ごとの文字数だけを置く。WEB の本文は収録していない。数え元は World English Bible（パブリックドメイン、配布元 eBible.org）の USFX で、入手元は github.com/seven1m/open-bibles の `eng-web.usfx.xml`（コミット 3c3298f0。sha256 は `compare-ruler/meta.json` に記録）。日本語側（`compare-ruler/JA1955/`）は、上記の JA1955 の旧約を数えたもの。

JA1955（口語訳）は、1955年版の本文として収録する。日本聖書協会は、1955年版の保護期間は終了したと明記する一方、「聖書語句訂正一覧（口語訳聖書）」の訂正後の語句（1975・1984・2002年の訂正）は今も保護され、使うには許諾申請が要るとしている（https://www.bible.or.jp/read/bible_copyright.html 、 https://www.bible.or.jp/read/si_word_correction/jc_word_correction.html ）。

- 2026-11-19：収録データが1955年版そのものであることを開発者が確認した。
- 2027-01-02（キュー #992）：訂正一覧と照合し、詩篇31:17の1節にだけ1984年の訂正後の語句が入っていることが分かった（取り込み元の JapKougo も同じ語句）。
- 2027-01-02（キュー #998）：詩篇31:17を訂正前の語句「彼らをおしのようにして」を含む元の文に戻した（`public/translations/JA1955/PSA/31.json` と、そこから作る `public/assets/data/pastel-text/ja1955.json`）。この1節は JapKougo と一致しない。
  - 確認方法：上記の訂正一覧の詩31:17「訂正前」の欄と、1955年版と表示して本文を載せる2つのサイト（ https://christianos.net/archives/205 、 https://bible.religious-life.com/psa-31/ ）の節全体を照合した。紙の1955年版との照合はしていない。
  - 直した後、訂正一覧の132行（旧約98・新約34）を収録データの該当節と照合し直し、訂正後の語句が残る行は0だった。調べたのは一覧に載る箇所だけで、一覧に無い違いは確認していない。

Karl XII:s bibel (1873) は 7-2 を参照。

---

## 7-6. 異読データの表示上の帰属

項目5（SBLGNT Apparatus、CC BY 4.0）の帰属表示は、データの `_meta.attribution` と本書に加え、リーダーの「本文の異読」の末尾の出典行、およびアプリ情報ページの出典表にも表示する。

---

## 7-7. 七十人訳（LXX）ギリシャ語旧約聖書

### ■ 出典
- データ: `public/bible_data/lxx/`（正典39書、章別 JSON、NT と同じトークン構造）
- 本文の底本: Septuaginta, ed. A. Rahlfs（Stuttgart: Württembergische Bibelanstalt, 1935）。TLG（カリフォルニア大学アーバイン校）が電子化し、CATSS が Göttingen の個別版への適合を進めたテキスト
- 形態解析: CATSS LXXM（morphologically analyzed Septuagint、CCAT = ペンシルベニア大学 Center for Computer Analysis of Texts、R. Kraft らのチームによる）
- 取り込み元: GitHub リポジトリ nathans/lxxmorph-unicode（LXXM の Unicode 変換、Nathan D. Smith）。2026-11-21 の照合で、GEN 1章（741トークン）、JOS 1章（441トークン）、JDG 1章（939トークン）、DAN 1章（498トークン）の text／morph／lemma がすべて一致することを確認し、出所を特定した。ヨシュア記・士師記は B テキスト、ダニエル書は Theodotion 版を収録している。配布物に含まれる続編等のファイルは取り込んでいない。リポジトリへの取り込みは 2026-07-01（コミット a8eef8c2）

### ■ アプリ側の加工
トークン構造への正規化と xml:id の付与。Strong 番号は原データに含まれておらず、アプリ側で新約の原文（`public/bible_data/nt/`）の番号に合わせて付与した（付与できない語は空欄）。見出し語は、新約の見出し語 → Strong 番号の表 `public/bible_data/strong_dict.json` と、書き方の違う912見出し語の一覧 `scripts/data/lxx-strong/lemmas.json` で新約に当て、番号が2つ以上ある語は新約の同じ語形の番号を使う（`scripts/fill-lxx-strong.cjs`。2026-12-25 に作り直し、#832）。一覧は、規則での組み立てと Swete 版の見出し（§7-9 の GLAUx）が一致したもの。ナホム書の `ref` の書コードは 2026-12-24 に `NAM` から `NAH` にそろえた（`xml:id` は `nam` のまま）。english／japanese／gloss は空。

### ■ 利用条件
CCAT の配布条件（配布物の 0-readme.txt／0-user-declaration.txt）では、このデータは学生・教師・研究者の学習・教育目的での利用を前提として配布され、商用利用には権利者・開発者の事前の書面同意が必要とされる。再配布にも条件がある。本アプリは現在、無償・非商用で公開している。

### ■ 対応状況
アプリ内クレジットへの LXX の出典表示は、アプリ情報ページの出典表に追加した（2026-11-21、全言語）。収益化を行う場合は、事前に同意取得の要否を確認する（未対応）。

### ■ 商用利用に関するメモ（2026-11-21）
- 本アプリは現在、無償・非商用で公開しているため、CCAT への同意確認は収益化を判断する時点まで保留する（2026-11-21、開発者判断）。現時点の残課題としては扱わない。
- 流通している Rahlfs 系の電子データの多くは CCAT（CATSS）由来であり、派生リポジトリが MIT や CC 等のライセンスを掲げていても、上流の CCAT の利用条件は消えない。本データの商用利用の可否は、取り込み元リポジトリの表示ではなく CCAT の条件で判断する。個別リポジトリのライセンス表示は、利用する段で一次確認する。
- 代替案：同意が得られない場合の逃げ道として、Swete 版（底本はパブリックドメイン）をベースにしたオープンデータ（OpenGreekAndLatin／nathans/lxx-swete、CC BY-SA 4.0）への底本差し替えがあり得る。ただし CATSS 級の形態素解析データの同等物は存在しないため、差し替えは形態素の再構築を伴う大規模作業になる。検討の順序は「まず CCAT へ同意確認 → 不可なら Swete 差し替え」。


---

## 7-8. MACULA Hebrew・TVTMS（赤版・申命記、2026-12-16 キュー #684）

### ■ 出典
- MACULA Hebrew Linguistic Datasets, available at https://github.com/Clear-Bible/macula-hebrew/ （© 2022-2024 Biblica, Inc.、CC BY 4.0）。本文は Westminster Leningrad Codex、形態は OpenScriptures Hebrew Bible（CC BY 4.0）、英語グロスは Cherith Glosses（CC BY 4.0）に由来する。
- TVTMS（節番号の対応）：Tyndale House Cambridge / STEPBible.org（CC BY 4.0）、https://github.com/STEPBible/STEPBible-Data
- TIPNR・TAHOT（固有名詞・民族名の同定、#981）：Tyndale House Cambridge / STEPBible.org（CC BY 4.0）、同上。事実の欄だけを使い、説明文は使わない。同定の文は FishGate が作成。画面では本文の下の出典に出す
- 構文の木（`hebrew/syntax/`、#989）：MACULA Hebrew Linguistic Datasets（同上、CC BY 4.0）。木は The J. Alan Groves Center for Advanced Biblical Research の Westminster Hebrew Syntax without Morphology（CC BY 4.0）に由来する。変更点は、本文の語順への並べ直し、札の無い1つだけの入れ物を省いたこと、札の日本語化。
- BDB（語義目録の照合、#982）：Brown-Driver-Briggs（1906年、パブリックドメイン）。電子データは Open Scriptures Hebrew Bible Project の HebrewLexicon（CC BY 4.0）、https://github.com/openscriptures/HebrewLexicon 。照合の記録（`hebrew/catalog/bdb/`）に項目の id と短い説明を載せる。語義の文は FishGate が作成。画面では本文の下の出典に出す

### ■ 置き場と公開状態
`hebrew/`（`public/` の外）。公開 URL（サイトの静的配信）からは見えない。

#693（2026-12-16）から、配信用に形を変えた `hebrew/dist/DEU/<日本語訳の章>.json`（英語グロス等を落とした許可リストの形）を、Supabase Storage の非公開バケット `red-edition` に置き、FishGate の利用者（ログイン済みで利用資格のある人。#980、2027-01-01 から。それまでは本人のアカウントだけ）だけが FishGate の作業台で読む。本文の下に出典（MACULA Hebrew・TVTMS、CC BY 4.0）を出す。なお、GitHub のリポジトリは公開なので、`hebrew/` のファイル自体は GitHub 上で見られる（CC BY 4.0 の条件の範囲）。詳細は `docs/development/red-edition-deu-display.md`。#975 で残り38書も同じ形・同じ制限で配信できるようにした（語義の下書きつき。38書の生成物はリポジトリに置かない。`docs/development/red-edition-ot-display.md`）。#988 から、同じファイルを公開画面 BibleRed（`/biblered`、ログイン不要）でも出す。出典の表示は同じ（`docs/development/biblered-public-988.md`）。

### ■ 加工内容
申命記34章の MACULA lowfat XML を、緑版 bible_data と同型の章単位 JSON に変換した。属性の取捨・欄名の付け替え・語順への並べ直し・日本語訳の節番号の付加のみで、本文の文字は変えていない。詳細は `hebrew/README.md`。

### ■ 収録しないもの
意味領域（SDBH 由来の sdbh・lexdomain・coredomain・contextualdomain）、sensenumber、LXX 対応（greek・greekstrong）。権利確認まで表示・再配布しない（2026-12-15 決定）。素材の XML 自体もリポジトリに入れていない。TAHOT（STEPBible）は異読の件数を数えるのにだけ使い、ファイルは入れていない。

---

## 7-9. 七十人訳 Swete 版（FishGate 用、2026-12-22 キュー #756）

読書モードの七十人訳（§7-7、CATSS 系）とは別のデータ。`public/assets/data/lxx-swete/`。表示は FishGate の旧約の材料「七十人訳（LXX）」だけ（#757）。画面での帰属は、面の下の短い表示と、情報ページ `/about-lxx`（完全形）。

### ■ 出典とライセンス
- **本文（下の印刷版からの書き取りと、補った11節を除く）**：H. B. Swete, *The Old Testament in Greek according to the Septuagint*（底本はパブリックドメイン）。電子化は Open Greek and Latin Project の First1KGreek（https://github.com/OpenGreekAndLatin/First1KGreek 、`data/tlg0527`）、**CC BY-SA 4.0**
- **本文（伝道者の書の全体と、ダニエル12:5–13）**：上の電子化に本文が無いため、Swete の印刷版（パブリックドメイン。第2巻480〜505頁・第3巻575頁）から書き取った（#931）。`scripts/lxx-swete/ecc-print.tsv`・`dan12-print.tsv`
- **本文（補った11節）**：GLAUx の本文（Greek Wikisource 由来）、**CC BY-SA 3.0**。Swete の電子化に本文が無いため。**底本が Swete ではない**。出エジプト20:1、民数17:1・19:1、詩篇118:28–35（番号は七十人訳。一覧は `meta.json` の `supplied` と `scripts/lxx-swete/report/fills.tsv`）。データでは節の `base` が `"glaux"`
- **lemma・形態**：GLAUx（A. Keersmaekers ほか、https://github.com/alekkeersmaekers/glaux ）の注釈、**CC BY-SA 4.0**。手作業の注釈は創世記（Pedalion）だけで、ほかの書は自動解析
- **節対応**：TVTMS（STEPBible.org、**CC BY 4.0**）から作った規則。元の表は再配布しない
- **生成した JSON**：**CC BY-SA 4.0**（MIT の対象外）。各章のファイルに出典・ライセンス・改変の表示が入っている

版（コミット）と取得日は `scripts/lxx-swete/sources.json`。

### ■ 加工内容（改変の表示）
TEI から章ごとの JSON へ変換、転記ノイズの修正（1件ずつ `scripts/lxx-swete/report/fixes.tsv` に記録。電子化で抜けた語・字の補いは Swete の印刷版で確かめた）、GLAUx との整列による lemma・形態の移植、その lemma・形態の誤りの修正（2語。同じ fixes.tsv に記録）、付かない語への lemma 候補の補完（語形だけで引いたもの）、電子化に無い伝道者の書とダニエル12:5–13の印刷版からの書き取り、電子化で抜けた11節の GLAUx からの補完、節番号の対応づけ。すべて機械処理と人手の修正表で、AI が文を作った箇所は無い。

### ■ 使っていないもの
CATSS、lxx-morph、Eliran Wong の LXX データ、nathans/lxx-swete、GLAUx の sense・head・relation。

### ■ 留保
- GLAUx の `metadata.txt` には、書ごとの注釈のライセンスの列が無い（SOURCE_LICENSE は本文のライセンス）。注釈のライセンスはリポジトリ全体の表示に従った。
- GLAUx の README は、自動解析の学習材料に非商用（NC-SA）のツリーバンクを含むと述べている。配布物のライセンス表示は CC BY-SA 4.0 なのでそれに従うが、収益化を判断するときに見直す。

---

## 7-10. PasteL の教父・ヨセフスの抜粋（2026-12-24 キュー #828）

`public/assets/data/pastel/`。`/pastel` の引用表示に使う日本語の下訳と索引。

### ■ 出典とライセンス
- **抜粋のギリシャ語**（訳の元。配布データには入れていない）：GLAUx（A. Keersmaekers ほか、https://github.com/alekkeersmaekers/glaux ）、First1KGreek（Open Greek and Latin Project、https://github.com/OpenGreekAndLatin/First1KGreek 。ユスティノスとイレナイオス）。どちらも **CC BY-SA 4.0**（入力の各抜粋の `licence` による）
- **節番号の対応**：§7-9 の `versemap.json`（TVTMS、STEPBible.org、**CC BY 4.0**）
- **生成した JSON**：**CC BY-SA 4.0**（MIT の対象外）。各ファイルの `_notice` に出典・ライセンス・改変の表示が入っている。抜粋ごとの出典は `index.json` の `docs`

### ■ 加工内容（改変の表示）
聖書と重なる箇所の前後を抜き出し、日本語に訳した（**機械による下訳。人の確認はまだ**）。聖書箇所を口語訳の番号に直した。口語訳などの既存の訳文は写していない。

### ■ 箇所の特定の照合データ（2026-12-24 キュー #830）
`public/assets/data/pastel-text/ja1955.json`。§7 の表の JA1955（口語訳、1955年）の全文を1ファイルにまとめ、句読点とかっこを除いたもの。照合だけに使い、画面には出さない。上の CC BY-SA 4.0 の対象ではない。

---

## 8. 注意事項

- 本データは研究・学習用途を想定している
- 正確性・完全性は保証されない
- 出典情報は可能な範囲で整理しているが、未確定項目を含む
- 利用・再配布の判断は利用者の責任で行うこと