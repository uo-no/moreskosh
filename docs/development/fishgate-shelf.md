# FishGate「本棚で開く」（キュー #839）

> 状態：実装済み（PR 作成時点）。マージは本人の合図待ち。

## 1. 位置づけ

FishGate は作業と記録がたまる机、Logos／Accordance は注解書・辞典を取りに行く本棚。FishGate で開いている箇所を、ボタン1つで本棚の同じ箇所として開く。
開くのは箇所だけで、本文・注解書・辞典は取り込まない。逆向き（本棚 → FishGate）と、語の単位の移動は含まない。

## 2. 形

- 入口は画面ごとに1つだけ。PC は上部バーの道具の並び（`.cmp-bar-tools`）、スマホ幅（760px 以下。上部バーが無い）は「…」のメニューの行（「この箇所を残す」の下。副題は今の箇所の名前）。帯と下部ナビには足さない。`/account` の「FishGate の設定」で Logos／Accordance を選んだときだけ出る（既定は「使わない」）。「章全体 ↗」（#945、fishgate-chapter-link.md）が出ている間は、PC のボタンは上部バーではなくアカウントのメニューの中。
- 900px 以下の PC 幅でボタンがあるときは、箇所指定を2段目に置く。
- 押すと新しいタブで開く（PC・スマホとも同じ動き。スマホではメニューを閉じる）。FishGate の箇所・URL・記録の対象は変えない。
- 保存：端末内（localStorage の `prep_shelf_v1`）。保存先が「アカウント」のときは既存の設定同期（`user_settings` の `prep.shelf`）に乗る。新しいテーブルは無い。

実装は `public/app/prep/shelf-link.js`、テストは `tests/verify-prep-shelf.cjs`・`tests/browser/verify-prep-shelf.cjs`。

## 3. リンクの形

| | Logos | Accordance |
|---|---|---|
| ヨハネ3:16 | `https://ref.ly/Jn3.16` | `https://accordance.bible/link/read/John_3:16` |
| 創世記1:1-4 | `https://ref.ly/Ge1.1-4` | `https://accordance.bible/link/read/Gen_1:1-4` |
| ヨハネ1章（章全体） | `https://ref.ly/Jn1` | `https://accordance.bible/link/read/John_1` |
| ルカ1:1-2:3（章またぎ） | `https://ref.ly/Lk1.1-2.3` | `https://accordance.bible/link/read/Luke_1:1-2:3` |

1章だけの書（オバデヤ・ピレモン・第二／第三ヨハネ・ユダ）は、章だけの形が「1節」とも読めるので、章全体でも節の範囲（`Jud1.1-25`）で渡す。

## 4. 番号のずれ

画面に出ている章・節の番号をそのまま渡し、変換表は持たない。七十人訳を表示しているときも、七十人訳の番号ではなく同じ箇所の通常の番号で渡す。
本棚側の既定の本文がヘブライ語本文や番号付けの違う訳のとき（詩篇の表題、ヨエル書・マラキ書の章の分け方など）はずれ得る。その場合は本棚側で前後を見る前提。

## 5. 略称の表の根拠

| 本棚 | 根拠 | 確認の状態 |
|---|---|---|
| Logos | [COM API Bible Book Abbreviations](https://wiki.logos.com/COM_API_Bible_Book_Abbreviations)（Logos Wiki） | 検索結果の要約で一致を確認。ページそのものは開けていない（作業環境の通信制限）。COM API の一覧であり、ref.ly が同じ略称を受け付けることは、例のある書（Jn・Ge・Ro・Pr など）以外は**未確認** |
| Accordance | [Verse Searches](https://accordancefiles2.com/helpfiles/Win13/content/topics/04_gswa/verse_searches.htm)（公式ヘルプの標準の略称。リンクには標準の略称を使う） | 検索結果の要約で確認（ヨブ記は一覧に出ず、書名そのまま `Job`）。ページそのものは開けていない。`Phil` はピリピ、ピレモンは `Philem` |

リンクを実際に開いての確認は、66書とも**未確認**（ref.ly・accordance.bible に作業環境から接続できない）。章またぎの形も、両方とも公式の例は見つかっていない。
Accordance のデスクトップで中間のページを挟むかどうかも、実機では未確認。

## 6. 略称の表（66書）

| 書 | キー | Logos | Accordance |
|---|---|---|---|
| 創世記 | GEN | Ge | Gen |
| 出エジプト記 | EXO | Ex | Ex |
| レビ記 | LEV | Le | Lev |
| 民数記 | NUM | Nu | Num |
| 申命記 | DEU | Dt | Deut |
| ヨシュア記 | JOS | Jos | Josh |
| 士師記 | JDG | Jdg | Judg |
| ルツ記 | RUT | Ru | Ruth |
| サムエル記 第一 | 1SA | 1Sa | 1Sam |
| サムエル記 第二 | 2SA | 2Sa | 2Sam |
| 列王記 第一 | 1KI | 1Ki | 1Kings |
| 列王記 第二 | 2KI | 2Ki | 2Kings |
| 歴代誌 第一 | 1CH | 1Ch | 1Chr |
| 歴代誌 第二 | 2CH | 2Ch | 2Chr |
| エズラ記 | EZR | Ezr | Ezra |
| ネヘミヤ記 | NEH | Ne | Neh |
| エステル記 | EST | Es | Esth |
| ヨブ記 | JOB | Job | Job |
| 詩篇 | PSA | Ps | Psa |
| 箴言 | PRO | Pr | Prov |
| 伝道者の書 | ECC | Ec | Eccl |
| 雅歌 | SNG | So | Song |
| イザヤ書 | ISA | Is | Is |
| エレミヤ書 | JER | Je | Jer |
| 哀歌 | LAM | La | Lam |
| エゼキエル書 | EZK | Eze | Ezek |
| ダニエル書 | DAN | Da | Dan |
| ホセア書 | HOS | Ho | Hos |
| ヨエル書 | JOL | Joe | Joel |
| アモス書 | AMO | Am | Amos |
| オバデヤ書 | OBA | Ob | Obad |
| ヨナ書 | JON | Jon | Jonah |
| ミカ書 | MIC | Mic | Mic |
| ナホム書 | NAH | Na | Nah |
| ハバクク書 | HAB | Hab | Hab |
| ゼパニヤ書 | ZEP | Zep | Zeph |
| ハガイ書 | HAG | Hag | Hag |
| ゼカリヤ書 | ZEC | Zec | Zech |
| マラキ書 | MAL | Mal | Mal |
| マタイの福音書 | MAT | Mt | Matt |
| マルコの福音書 | MRK | Mk | Mark |
| ルカの福音書 | LUK | Lk | Luke |
| ヨハネの福音書 | JHN | Jn | John |
| 使徒の働き | ACT | Ac | Acts |
| ローマ人への手紙 | ROM | Ro | Rom |
| コリント人への手紙 第一 | 1CO | 1Co | 1Cor |
| コリント人への手紙 第二 | 2CO | 2Co | 2Cor |
| ガラテヤ人への手紙 | GAL | Ga | Gal |
| エペソ人への手紙 | EPH | Eph | Eph |
| ピリピ人への手紙 | PHP | Php | Phil |
| コロサイ人への手紙 | COL | Col | Col |
| テサロニケ人への手紙 第一 | 1TH | 1Th | 1Th |
| テサロニケ人への手紙 第二 | 2TH | 2Th | 2Th |
| テモテへの手紙 第一 | 1TI | 1Ti | 1Tim |
| テモテへの手紙 第二 | 2TI | 2Ti | 2Tim |
| テトスへの手紙 | TIT | Tt | Titus |
| ピレモンへの手紙 | PHM | Phm | Philem |
| ヘブル人への手紙 | HEB | Heb | Heb |
| ヤコブの手紙 | JAS | Jas | James |
| ペテロの手紙 第一 | 1PE | 1Pe | 1Pet |
| ペテロの手紙 第二 | 2PE | 2Pe | 2Pet |
| ヨハネの手紙 第一 | 1JN | 1Jn | 1John |
| ヨハネの手紙 第二 | 2JN | 2Jn | 2John |
| ヨハネの手紙 第三 | 3JN | 3Jn | 3John |
| ユダの手紙 | JUD | Jud | Jude |
| 黙示録 | REV | Re | Rev |
