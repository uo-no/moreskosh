# FishGate Phase A・A2：ハイライト連動（キュー #692）

> 状態：実装済み（PR 作成時点）。DB の変更（SQL）は本人が Supabase の SQL Editor で実行し、確認の後にマージする。
> 本人の決定（2026-12-16）：別表 `highlights`・色だけ（ラベルなし）・ログイン中の読書モードはアカウントの線を出して編集する・取り込み後も端末に控え（取り込み済みの印）・記録タブに別の「ハイライト」の節・保存先の説明に1行追加。

## 1. 目的

読書モードで引いた線（ハイライト）を、FishGate の記録タブにも出す。読みながら気になった語・節を、準備の場で再び見る（再浮上）。
線そのものは「読んだ跡」で、記録（コピー・書き出しに出るもの）ではない。「＋ 記録する」で選んだものだけが記録になる。

線を引く・色を替えるだけで、語義・解釈は足さない（L-0）。

## 2. 実測：端末の線の形（移行の元）

`localStorage['app_user_data'].highlights`（`public/assets/js/app-storage.js`）。

| 欄 | 形 | 備考 |
|---|---|---|
| book | 書名コード（`LUK`・`GEN` 等） | 新約・七十人訳の両方 |
| chapter・verse | 数 | |
| tokenStart・tokenEnd | 数。節単位は null | 新約は bible_data の `tokenIndex`、七十人訳は ref の `!N`。口語訳の区切り（ja-seg）を続けて選ぶと範囲、飛び飛びに選ぶと語ごとの1語の線 |
| color | yellow・blue・green・red | 旧 pink は red へ移行済み |
| createdAt | ミリ秒 | |
| （#692 で追加）updatedAt・importedFor[]・importInvalid | | 取り込みの判定用。線を引き直す・色を替えると空に戻る |

- 同じ対象（書・章・節・tokenStart・tokenEnd）には1本（色は1つ）。色は対象の一部ではない。
- 一覧は新しい順。利用者の端末のデータそのものはここからは測れないため、取り込みの件数はログイン時に画面で数えて知らせる（§4）。

## 3. 表と移行の対応（`supabase/migrations/20261216020000_highlights.sql`）

| 端末 | 表 `public.highlights` |
|---|---|
| book・chapter・verse | 同名 |
| tokenStart・tokenEnd | token_start・token_end（節単位は両方 null） |
| color | color（4色の check） |
| （無し） | surface：語単位の線の語の表層形（bible_data の text）。トークン位置がデータ更新でずれたときの照合用。節の本文は持たない |
| （無し） | promoted_item_id：「＋ 記録する」で作った記録（collected_items）。記録を外すと null（on delete set null）。自分の記録だけを指せる（トリガー） |
| createdAt・updatedAt | created_at・updated_at（後に書いた方が残る：last-write-wins） |

- 一意：`unique nulls not distinct (user_id, book, chapter, verse, token_start, token_end)`（PG15+）。書き込みは PostgREST の upsert（on_conflict に同じ列）。
- RLS：自分の行だけ（`highlights_own`）。anon は権限なし。
- collected_items の kind に `passage`（ハイライトから記録した節）を加える。箇所だけを持ち、本文・見出し語・表記は持たない。1語の線は既存の語カード（word_card、sense_no は空）として記録する。
- 注意：この後に旧い `collected_links.sql`（#685）を流し直すと、kind の check から passage が落ちる。流し直すときはこのファイルも続けて流す。

## 4. 取り込み（ログイン時。`public/assets/js/highlight-sync.js` の importLocal）

- 端末の線のうち、この利用者にまだ取り込んでいないもの（importedFor に利用者が無い）を対象にする。
- 照合：新約は本文データの対象の位置に語があるか確かめる（無ければ「本文のデータに見つからなかった」として取り込まず、端末に残す＝importInvalid）。章のデータを読めなければ次回に回す（deferred）。
- 同じ箇所＋同じ対象＋同じ色＝重複（省く）。同じ対象で色が違えば、更新時刻の新しい方の色にする。
- 送り方は「無い対象だけ作る」（ignore-duplicates）。別の画面が同時に入れた分は重複として数える。
- 知らせは1回だけ：「この端末のハイライトを、アカウントにN件取り込みました（重複していたM件は省きました）。」＋色を替えた件数・取り込まなかった件数・次回に回した件数（0件の項目は出さない）。黙って落とすものは無い。
- 取り込んだ線は端末に残り（控え）、取り込み済みの印が付く（二度取り込まない）。同時に2つの画面で走らないよう、端末に短い鍵を置く。
- 入口：読書モード・FishGate・/account のどれでも、ログインして最初に開いた画面で1回。

## 5. 画面

### 読書モード（`index.html`・`app/ui/highlight.js`）

- ログイン中：アカウントの線を出し、引く・色替え・消すはアカウントへ書く（画面に先に反映し、失敗したら元に戻して知らせる）。読み込み中・失敗は一覧の上に1行で出す（成功したことにしない）。前回読んだ線は端末に写しを置き、起動直後に出す。
- 未登録：従来どおり端末に保存。ハイライト一覧の上に1行だけログインの案内（日本語の画面だけ。/account と FishGate が日本語だけのため）。
- ログアウトすると端末の線（控え）に戻る。ログイン中に引いた線はログアウト後には出ない（アカウントにある）。
- `/assets/vendor/supabase/supabase.js` と `account.js` は、端末にログインのセッションがあるときだけ読む（未登録の利用者には通信が増えない）。

### FishGate の記録タブ（`app/compare/compare-page.js`）

- 「この箇所のハイライト（N件）」：開いている範囲の線。無ければ節ごと出さない。
- 「ハイライト」の節：「すべてのハイライト（N件）」（折りたたみ。書の順→章→節）。空のときは「ハイライトはまだありません。読書モードで本文の語や節に色をつけると、ここに出ます。」。読み込み中・失敗は1行（失敗には「読み込み直す」）。
- 各行：色の点・箇所（一覧では押すとその箇所を開く）・語（1語の線）または「節全体」・口語訳の冒頭・「＋ 記録する」／「記録済み」。
- 七十人訳の線は一覧に出すが、開く・記録はしない（節の番号が口語訳と違うことがあるため）。
- 下部ナビ（スマホ）は増やさない（記録の面の中に出す）。

### 記録・コピー・書き出し

- 「＋ 記録する」で作った記録だけがコピー（書式つき・Markdown）とテキスト・Word の書き出しに出る（「記録した節」の節）。
- JSON の全データ（`Account.exportData`）は version 3 になり、`highlights`（記録していない線を含む）を加えた。

## 6. 保存先の説明の場所（全件）

| 場所 | 対応 |
|---|---|
| FishGate 記録タブの保存先の説明（`compare-page.js` の COLL_DEST） | 3行目に追加：「ハイライト：アカウントに保存します。未登録の間はこの端末に保存し、ログイン時に取り込みます。」（既存2行は変えない） |
| /account | 保存先の説明は元から無い（書き出しの欄は「1行の説明＋3つのボタンだけ」：#594、`verify-account.cjs` F2）。追加しない。退会の説明の削除するデータに「ハイライト」を追加 |
| /privacy §2（表）・§4（端末に置くもの）・§6（書き出し・削除） | ハイライトの行・段落を追加。最終更新 2026-12-16 |
| /about §5 | **変えていない**：本文が全文版の凍結文（`verify-about.cjs` が一字一句照合）。追記するかは本人の判断 |
| /prep の案内（`prep-page.html`「自分の訳文は、この端末だけに保存します。」） | 変えていない（保存先の一覧ではなく、訳文の1文だけのため） |
| /terms | 保存先の一覧が無い（対象外） |

## 7. ダッシュボードの数え方

`app/prep/dashboard-page.js` の KIND_LABEL にある種類だけを数える。#692 で `passage`（記録した節）を加えた。
並行箇所・相互参照（parallel・xref、#685）は従来どおり数えていない（#685 の残り。本件では変えない）。ハイライトそのものは記録ではないので数えない。

## 8. 検証

- DB：`supabase/tests/highlights_test.sql`（PG16、stub-supabase → account_base → collected_links → 本移行）ALL PASS。対象ごとに1行・節単位の一意・on_conflict・色・形・RLS の分離・昇格の印と記録の削除・他人の記録を指せない・再実行。
- Node：`tests/verify-highlight-sync.cjs` 39/39。
- ブラウザ：`tests/browser/verify-prep-highlights.cjs` ALL PASS（取り込み・二度取り込まない・再浮上・空・昇格・コピー・JSON・読書モードの読み書き・ログアウト・スマホ幅）。
- 既存の関連ブラウザ検証の前後比較は PR に記載。

スクリーンショット：`dev/fishgate-highlights-692/screenshots/`（PC：記録タブのハイライト・昇格の後・空の状態、読書モードのログイン中・一覧（端末／アカウント）。スマホ幅：記録の面のハイライト・すべてのハイライト）。

## 9. 本人作業（順序）

1. PR を作る（済）。
2. Supabase の SQL Editor で `supabase/migrations/20261216020000_highlights.sql` の全文を実行する（何度実行してもよい）。
3. 表 `highlights` と、collected_items の kind に passage があることを確かめる。
4. マージ（表が無いまま本番のコードが出ないように、この順）。

## 10. 範囲外

A3（Greekn）・色のラベル・ハイライトへのメモ・共有・A4。
