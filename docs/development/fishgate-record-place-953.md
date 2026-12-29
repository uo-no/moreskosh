# FishGate の記録を、範囲（ワークスペース）ごとに分ける（#953）

2026-12-30。変更種別：UX・DATA（列の追加のみ）。

記録（`collected_items`）に、作ったときに開いていた範囲を持たせ、一覧・件数・この箇所の書き出しを範囲ごとに分ける。
**SQL は未適用。本番への適用は本人の合図を待つ。** 適用前でも画面は動く（範囲なしの記録として、これまでどおり保存・表示する）。

## 1. データの形

`supabase/migrations/20261230010000_collected_place.sql`。列を2つ足すだけ。書・章は行の `book`・`chapter` と同じ。

| place_from | place_to | 意味 | 見える範囲 |
| --- | --- | --- | --- |
| null | null | 範囲が分からない（これまでの記録、ワークスペースの外で作った記録） | その節を含むどの範囲でも見える |
| 1 | null | 章全体 | 章全体を開いているときだけ |
| a | b | a〜b 節 | a〜b 節を開いているときだけ |

- 既存の行は null のまま。移行で書き換えない。
- 章またぎの間は、範囲を章ごとに持つ（ルカ 1:78–2:3 の1章の側は 78〜80 節）。`place_drafts` と同じく、開いている章の分で見分ける。
- 「記録済み」の表示・同じ語のメモの照合も範囲ごと。別の範囲で同じ語にメモを書くと新しい記録になり、元の範囲の記録は書き換えない。
- `place_drafts`・`viewed_items` の保存形式は変えない。

判定は `public/app/compare/compare-data.js` の `recordPlace`・`withPlace`・`inRecordPlace`・`recordsInPlace`・`collectedForRange` にまとめた。

## 2. ほかの範囲の記録（逃げ道）

残した。記録の一覧の終わりに「この章のほかの箇所の記録：N件」を畳んで置く。以前からあった「この章のほかの節の記録：N件」の行を置き換えたもので、入口は増えていない。
開くと同じ形のカードに「1–7節で作成」のように作った範囲が付き、その場で書き直す・外すができる。件数・節の印・書き出しには入らない。範囲を替えると閉じた状態に戻る。

残した理由：範囲を1節変えただけで記録が見えなくなり、消えたと受け取られるのを避けるため。

## 3. 保存入口と範囲

| 入口 | 送る範囲 |
| --- | --- |
| 記録の一覧のメモ・訳文、節のメモ、語カードとそのメモ | 開いている範囲 |
| ハイライトの「＋ 記録する」とそのメモ | 開いている範囲。1本の線が指せる記録は1件（従来の形）なので、別の範囲で記録すると線の印は新しい記録へ移る。元の記録は残る |
| 「用例を調べる」の用例とそのメモ | 開いている範囲 |
| Greekn（検索のヒット・語のページ） | URL の元の箇所（`fg=`）の範囲。元の箇所が無いときは null |
| PasteL・BiBlue のページ（`/pastel`・`/biblue`） | null（ワークスペースの外で、範囲が無い） |
| 見たものからの記録（`Account.viewed.promote`。画面からは未使用） | null |

範囲の外の節・別の章に作る行も null にする（どこからも見えなくなるのを避けるため）。

## 4. ほかの画面への影響

- **ホーム**：件数は範囲ごと。範囲の分かる記録が履歴に無い範囲のものなら、章ではなくその範囲の行を出す。過去の記録の検索結果は、作った範囲を開く。章またぎの途中から始まる箇所の件数だけは、ホームでは始めの節の一致で数える（章の終わりの節を持たないため）。
- **この箇所の書き出し**：開いている範囲の記録と、範囲の分からない記録だけ。
- **すべての箇所の書き出し（テキスト・Word）**：変更なし。全範囲の記録が入る。範囲の表示は足していない。
- **全部の控え（JSON）**：範囲の分かる記録に `place_from`・`place_to` が付く。書き出し専用の関数（`export_my_fishgate_records`）は決まった列だけを返すので、表から読んで足している。**利用資格が終わった人の控えには範囲が入らない**（表は読めず、関数だけが読めるため）。入れるには関数の変更が要り、「列の追加のみ」を外れるので行っていない。記録そのものは入る。
- **記録の全削除・退会**：変更なし。範囲に関係なく全部消える。
- **プライバシーポリシー**：「記録」の行に、作ったときに開いていた範囲を保存することを足した。

## 5. 本番への適用（本人の合図の後）

1. Supabase 管理画面の SQL Editor に `supabase/migrations/20261230010000_collected_place.sql` の全文を貼って1回実行する。画面の公開より先でも後でもよい。何度実行してもよい。
2. 確かめる。2行（どちらも `integer`・`YES`）が返り、件数は両方 0 になる。

   ```sql
   select column_name, data_type, is_nullable from information_schema.columns
    where table_schema = 'public' and table_name = 'collected_items' and column_name in ('place_from', 'place_to');
   select count(place_from), count(place_to) from public.collected_items;
   ```

3. FishGate を開き直して 1:1–7 でメモを1件作り、1:1–4 で見えないことを確かめる。作った記録に範囲が付かないときは `notify pgrst, 'reload schema';` を実行して開き直す。

実行する前に開いていた画面は、開き直すまで範囲なしで保存する。

### 戻し方

- 画面だけ戻す：このブランチのコミットを revert する。列は残してよい（以前の画面は列を読まない）。範囲ごとの記録は、以前と同じく節の重なりで全部見える。
- 列も戻す：画面を戻してから次を実行する。記録は残り、範囲の情報だけが失われる。

  ```sql
  alter table public.collected_items drop column if exists place_to, drop column if exists place_from;
  ```

## 6. 検査

- `supabase/tests/collected_place_test.sql`：移行を2回流しても同じ、既存の行は不変・null、値の制約、RLS。
- `tests/browser/verify-prep-record-place.cjs`：範囲ごとの一覧・件数・節の印・書き出し、保存入口、Greekn、ホーム、控え、SQL の実行前、スマホ幅。
- `verify-prep-collected.cjs`：文言の変更（ほかの節→ほかの箇所）と、送ってよい列に範囲の2列を足した。

未確認：iPhone 実機、本番の Supabase。

## 7. マージ時の注意

- `public/prep/sw.js` の版は 95。#944・#948 と重なったら、後でマージする側で上げる。
- #948 の PasteL の保存入口（`compare-page.js` の `CD.pastelRow(...)` → `A1.collected.add(row)`）は、マージ後に `CD.withPlace(row, placeNow())` を通し、記録済みの照合に `CD.recordsInPlace(items, placeNow())` を足す。足さなくても壊れないが、その記録は範囲なし（どの範囲でも見える）になる。
