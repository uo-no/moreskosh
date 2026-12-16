# 赤版・申命記の基盤表示（段階2、本人のアカウント限定）（キュー #693）

赤版（ヘブライ語聖書）の工程案（本人承認 2026-12-16）の段階2。段階0（棚卸し実測）と段階1（データ変換）は #684（PR #1319）で `hebrew/` に置いた。
本項目では、そのデータを**本人のアカウントでログインしているときだけ**、FishGate の作業台で章として読み、語を押して詳細を開けるようにした。

- 語義目録・日本語グロス・語義割り当て（段階3・4）、文の構造図、固有名詞の同定、ケティブ／ケレの注記、意味領域（SDBH）・LXX、検索・PDF・辞書データベース面、申命記以外の書は**対象外**。
- 赤版の公開、本人のアカウント以外への開放もしない。

## 1. 本人のアカウントの判定

- 既存の「運営者判定」は無い。`pdf_print_unlimited`（#633。作者アカウントの印刷上限なし）は**目的の違う印**なので流用しない（兼ねると、どちらかを外すときにもう一方も外れ、記録が嘘になる）。
- 新しい別表 `public.red_edition_access`（`supabase/migrations/20261216030000_red_edition.sql`）を作った。形は #633・#665（モニター付与）と同じ「別表・select のみ」：
  - 印は「この表に自分の行がある」こと。1アカウント最大1行。メールアドレスはコードにも表にも持たない。
  - 利用者（authenticated）は自分の行を読むことだけができる。付ける・外す・書き換えるのは SQL Editor（運営者）だけ。利用者が自分に印を付けられる形（profiles の列など）にはしていない。
  - 匿名は表・判定・データのどれにも触れない。退会で消える（on delete cascade）。
  - 判定の関数 `public.has_red_edition_access()`（security invoker）。運営者向けの一覧 `public.red_edition_access_admin`（API からは読めない）。
- 画面の判定（#696 で変更）：`Account.redEdition.has()` は、まず表 `red_edition_access` の自分の行を読む（RLS で自分の行だけ。#633 と同じ形）。表を読めなかったときだけ `has_red_edition_access()` を呼ぶ。どちらでも判定できないときは false（入口を出さない）。
  - 経緯：2026-12-16 の本番で、表・一覧・バケットはあるのに、API（PostgREST）からこの関数だけが見えず（`PGRST202`、匿名での問い合わせで実測。同じ形の `is_student()` 等は「権限なし」＝関数はある、と返る）、本人でも判定が false になって入口が出なかった。表を読む形は関数の見え方に左右されない。データの読み取り（Storage の RLS）は DB の中で関数を使うので、API の見え方とは別。

## 2. データ配信の経路

```text
hebrew/data/DEU/<ヘブライ語の章>.json（#684 の変換データ。リポジトリ内、public/ の外）
  ↓ hebrew/tools/build-deu-delivery.cjs（--check で一致確認）
hebrew/dist/DEU/<日本語訳の章>.json（配信用。英語グロス等を落とした小さい形。public/ の外）
  ↓ 本人が置く（管理画面からフォルダごと、または hebrew/tools/upload-deu.cjs）
Supabase Storage 非公開バケット red-edition の DEU/<日本語訳の章>.json
  ↓ storage.objects の RLS：bucket_id = 'red-edition' かつ has_red_edition_access()
画面（Account.redEdition.chapter() → supabase-js の storage.download）
```

- `public/` 配下にはコピーしない。Cloudflare Pages の静的配信・Worker のどちらにもデータは無い。
- 公開 URL（`/storage/v1/object/public/…`）では読めない（`public = false`）。未ログイン・印の無いアカウントからの直接の取得は RLS で拒まれる（DB 検証で確認）。
- 取得したデータはその画面の間だけメモリに置く。端末（localStorage・Service Worker のキャッシュ）には保存しない（`/prep/sw.js` は同じオリジンの要求しか扱わない）。
- 配信用ファイルに入れるのは、本文の形・語の後ろの文字・吸収された冠詞の印・拡張 Strong 番号・lemma・形態コード・品詞・語幹・人称・性・数・状態・形の種類だけ（許可リスト）。**英語グロス（english・gloss）は入れない**（表示で代用しない。画面にも届けない）。意味領域・sensenumber・LXX 対応は #684 の時点で入っていない。
- 1つの日本語訳の章＝1ファイル。日本語訳 12章のファイルには、ヘブライ語 13:1 の本文が 12:32 として入る（作業台は日本語訳の節番号で箇所を開くため）。ヘブライ語の番号は、ずれる節にだけ `hc`・`hv` として持つ。
- 大きさ：34 ファイルで計 3.5MB（最大 28章の約 250KB）。バケットの上限は1ファイル 2MB、形式は JSON だけ。
- 注意（事実の記録）：GitHub のリポジトリ `uo-no/moreskosh` は公開リポジトリなので、`hebrew/data`・`hebrew/dist` 自体は GitHub 上で誰でも見られる（素材は CC BY 4.0 で、再配布の条件は満たしている）。「本人のアカウント限定」は**アプリからの配信**についての制限。

## 3. 画面

- 入口：FishGate の作業台で申命記の箇所（`/prep/deu/<範囲>`）を開いたとき、旧約の面（#595。従来は「自分の訳文」だけ）の見出しが、タブ［ヘブライ語｜自分の訳文］になる。**判定が true のときだけ**。それ以外（ほかのアカウント・関数が未実行・通信失敗・未ログイン）は従来の面のまま。申命記以外の書では判定もしない。
- 本文の範囲（`.red-text`）だけを `dir="rtl"`・`lang="hbo"` にする。画面全体・面の見出し・詳細の表は左から右のまま。
- 語チップは語単位（`wordId`）。接頭辞・本体・代名詞接尾辞は1つのチップ。語の切れ目はチップの区切りで示すので、素材で語の後ろに空白の無い箇所（6:4 の שְׁמַ֖ע｜יִשְׂרָאֵ֑ל など）でも語は分かれる。マケフ（־）で結ばれた語は詰めて並べる（チップは別）。
- 前置詞に吸収された冠詞（文字の無い形態素、316 件）はチップにしない。詳細の形態素の内訳に「（前置詞に吸収された冠詞。文字なし）」として出る。
- **節番号の表示**：節番号は日本語訳（口語訳）の番号。ヘブライ語本文の番号が違う節（74 節）には、番号の横に［ヘブライ語 章:節］を添える。本文の上に「節番号は日本語訳（口語訳）の番号です。…」の1行。詳細の見出しにも同じ形で両方の番号。
- 語を押すと、面の下に詳細（スクロールしても下に残る帯）：本文の形、箇所、lemma、Strong 番号（`H` 付き。無い語は「（番号なし）」）、形態（コード＋日本語の名前）、語幹（動詞）、語義「未割り当て」、形態素の内訳（役割・形・lemma・Strong・形態）。もう一度押すか「×」で閉じる。
  - 形態素の役割は位置だけで決める：接尾辞＝形態コードが `S` で始まるもの（申命記では語末にだけ現れる。実測で例外 0）、本体＝接尾辞を除いた最後の文字のある形態素、接頭辞＝本体より前。
  - 形態の日本語の名前は、素材の値を決まった表で置き換える（`public/app/red/red-reader.js`）。表に無い値はそのまま出し、`unknown: …` の値は出さない（未判定を埋めない）。
  - 辞典（TBESH の日本語定義）は段階3で作るので、**置き場所も作っていない**。
- 本文の下に出典（MACULA Hebrew・TVTMS、いずれも CC BY 4.0）。
- 取得に失敗したときは「ヘブライ語本文を読み込めませんでした。…」を出す（成功したことにしない）。自分の訳文のタブはそのまま使える。
- スマホ幅：同じ1面のタブ。下部ナビは4項目のまま。
- 書体：`--font-hebrew`（`css/tokens.css`）。Web フォントは配っていない（端末の書体。SBL Hebrew・Ezra SIL・Taamey Frank CLM・Noto Serif Hebrew・Times New Roman の順）。

## 4. 本人の作業（マージ前）

順序：PR 作成 →（1）SQL 実行 →（2）自分に印 →（3）データを置く →（4）Preview で確認 → マージ。表やバケットが無い状態でコードが先に出ても、判定が false になるだけで入口は出ない（従来どおり）。

1. Supabase の SQL Editor で `supabase/migrations/20261216030000_red_edition.sql` の全文を実行する（何度実行してもよい）。
2. 自分に印を付ける（メールアドレスは自分のもの）：
   ```sql
   insert into public.red_edition_access (user_id) select id from auth.users where email = 'あなたのメールアドレス' on conflict (user_id) do nothing;
   select * from public.red_edition_access_admin;   -- 1行出ることを確かめる
   ```
3. データを置く（どちらか）：
   - 管理画面：Storage → `red-edition` → `hebrew/dist/DEU` のフォルダごとアップロード（置き場が `DEU/1.json` … `DEU/34.json` になること）。
   - 手元で：`SUPABASE_SERVICE_ROLE_KEY=<鍵> node hebrew/tools/upload-deu.cjs`、確認は同じく `--check`。
4. Preview で `/prep/deu/6` を開き、タブ「ヘブライ語」と本文・語の詳細が出ることを確かめる。別のアカウント（印なし）では出ないこと。

印を外す：`delete from public.red_edition_access where user_id = (select id from auth.users where email = 'あなたのメールアドレス');`

## 5. 検証

- DB：`supabase/tests/red_edition_test.sql`（stub-supabase.sql → 20261208000000_account_base.sql → 20261216030000_red_edition.sql → このファイル）。ALL PASS（13 項目）。
- 配信用ファイル：`node hebrew/tools/build-deu-delivery.cjs --check`（34 ファイルが再生成の結果と一致）。
- ブラウザ：`tests/browser/verify-prep-red-deu.cjs`（61 項目。#696 で 70 項目：関数が API から見えない状態・表を読めない状態・どちらも答えない状態の判定と、失敗時の文に止まった段を添えること）。入口と取得（本人／ほかのアカウント／未実行／未ログイン／新約・ほかの旧約）、公開配信に無いこと、確認箇所（1章・3:1・5章・6章と 6:4・日本語訳 12:32〜13章・32章）、語の詳細、英語グロスが出ないこと、失敗時、スマホ幅。スクリーンショットは `dev/red-deu-693/screenshots/`。
- 未確認：実際の Supabase（SQL 実行・データ配置の後に本人）、iPhone 実機での書体と表示。
