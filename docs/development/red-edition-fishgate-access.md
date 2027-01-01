# 赤版の表示を FishGate の利用者全員に広げる（キュー #980）

**Change Type**: FEATURE（見える範囲の変更。本人決定 2027-01-01）。**状態**：実装済み。本番の DB への適用はマージ後（未実施）。

赤版（旧約39書のヘブライ語本文・語義とグロスの下書き・未決定の候補）を、本人のアカウント限定から、**FishGate にログインして使える利用者全員**に広げる。未ログインには出さない。入口・画面の形・下書きと候補の示し方は変えていない。

- SQL：`supabase/migrations/20270101000000_red_edition_fishgate.sql`
- DB の検証：`supabase/tests/red_edition_fishgate_test.sql`
- 画面側：`public/assets/js/account.js` の `redEdition.has()`

## 1. 見える範囲

「FishGate の利用者」は、既にある利用資格の判定 `has_fishgate_access()`（[fishgate-access-rls.md](fishgate-access-rls.md)）をそのまま使う。

| 利用者 | 画面 | データ（バケット `red-edition`） |
| --- | --- | --- |
| ログイン済みで利用資格あり（モニター・学生・サブスク・無料トライアルのどれか） | 出る | 読める |
| ログイン済みで利用資格なし・期限切れ | 出ない（ご利用プランの案内で止まる） | 読めない |
| 未ログイン | 出ない（ログインの案内で止まる） | 読めない |

ログインしただけで利用資格の無いアカウントは FishGate 自体を開けないので、データ側も同じ線で閉じる。

## 2. 仕組み

- 範囲を決めるのは DB の関数 `has_red_edition_access()` の1か所。中身を「`red_edition_access` に自分の行がある」から「`has_fishgate_access()`」に替えた。
- バケットの読み取り方針 `red_edition_read` は前からこの関数を見ている。方針は変えずに、画面の判定とデータの読み取りが同時に同じ範囲になる。バケットは非公開のまま、書き込み・削除の方針も無いまま。
- 画面は先にこの関数へ聞き、関数が答えないときだけ印の表を読む（これまでと順が逆）。表を先に読む形では、印の無い利用者に出せないため。#696 で表を先にした理由（2026-12-16 の本番で関数が API から見えなかった）は、2027-01-01 の匿名の問い合わせで解消を確認した（`PGRST202`「見つからない」ではなく `42501`「権限なし」が返る）。
- **SQL を実行するまでは本人だけのまま。** 新しい画面も同じ関数に聞くので、マージと SQL の間に「入口は出るが読めない」状態は起きない。
- 印の表 `red_edition_access` は残す。戻したときに、そのまま本人だけの判定に使う。

### 入口の重なり

入口は増やしていない。ヘブライ語が出るのは、これまで本人に出ていた場所だけ：ワークスペースの旧約の箇所の「読む」の選択肢と、「比較」の比較する翻訳の1項目。どちらも判定が false のアカウントでは項目ごと無く、true なら1つだけ出る。

### 広がった利用者で変わる既定

本人と同じ決まり（#730）がそのまま当たる。

- 旧約の箇所の「読む」は、自分で読むものを選んだことが無ければ、口語訳ではなく**ヘブライ語**が最初に出る。選んだことがあれば、その選択のまま。
- 「比較」は、ヘブライ語の行が加わった形が既定になる（外せる）。

## 3. 適用の手順（マージ後）

1. 本番に新しい画面が出たことを確かめる：`https://moreskosh.com/assets/js/account.js` に `#980` の文字がある。
2. SQL Editor で `supabase/migrations/20270101000000_red_edition_fishgate.sql` の全文を実行する（何度実行してもよい）。
3. 実行後の確認（SQL Editor）。1行目は `select public.has_fishgate_access();` を含み、2行目は `red_edition_read | SELECT` の1行、3行目は `false` であること。
   ```sql
   select prosrc from pg_proc where oid = 'public.has_red_edition_access()'::regprocedure;
   select policyname, cmd from pg_policies where schemaname = 'storage' and tablename = 'objects' and qual like '%red-edition%';
   select public from storage.buckets where id = 'red-edition';
   ```
4. 下の「見え方の確かめ方」を行う。

注意：`20261216030000_red_edition.sql` を流し直すと、関数が本人だけの判定に戻る。流し直したら、#980 のファイルも流し直す。

## 4. 戻し方（本人だけに戻す）

SQL Editor で次を実行する。すぐ効き、データ・印は変わらない。画面のコードを戻す必要は無い（既に開いている画面は、開き直すと戻る）。

```sql
begin;
create or replace function public.has_red_edition_access()
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.red_edition_access a where a.user_id = (select auth.uid()));
$$;
commit;
select * from public.red_edition_access_admin;   -- 本人の1行だけであること
```

もう一度広げるときは、#980 のファイルを流し直す。

## 5. 見え方の確かめ方（本番、SQL の実行後）

- **別のアカウント**：本人でない、利用資格のあるアカウント（無料トライアル中でよい）でログインし、`/prep/GEN/1` を開く。「読む」にヘブライ語があり、語を押すと語義に「下書き」と「語義とグロスは下書きです。確認前のもので、誤りを含みます。」が出ること。未決定の語では「未決定」と「候補」が出ること。`/prep/DEU/6` と「比較」も開く。
- **利用資格の無いアカウント**：同じ URL で「ご利用プランが必要です」になること。
- **未ログイン**：シークレットウィンドウで同じ URL を開き、「ログインが必要です」になること。次の2つが、どちらも本文を返さず 400 番台になること。
  ```bash
  curl -s -o /dev/null -w '%{http_code}\n' https://qtybsbykpkdkpbfvxnwa.supabase.co/storage/v1/object/public/red-edition/GEN/1.json
  ```
  ```bash
  curl -s -o /dev/null -w '%{http_code}\n' https://qtybsbykpkdkpbfvxnwa.supabase.co/storage/v1/object/red-edition/GEN/1.json
  ```

## 6. 検証

ブラウザの検証は Supabase を模擬して行う（実アカウントではない）。別のアカウントは「印の表に行が無く、関数が true を返す利用者」、適用前・戻した後は「関数が false を返す利用者」、未ログインはセッションの無い状態で再現する。

- `tests/browser/verify-prep-red-deu.cjs`（139項目）：印の無い利用者に申命記の本文・比較・下書きの印が本人と同じに出る。利用資格なし・未ログインでは、判定もデータの取得も起きない。関数が false・答えないときは出ない。申命記の既存の表示と比較。
- `tests/browser/verify-prep-red-ot.cjs`（94項目）：印の無い利用者に創世記1章の本文が出て、決定済み＝「下書き」、未決定＝「候補」の区別が保たれる（PC・スマホ幅）。39書の既存の表示。
- 周辺の16本（比較タブ・七十人訳・手元の訳・資格の案内・オフラインなど）：新しい失敗は無い。失敗した4件（`verify-compare-page` 2件、`verify-prep-lxx-word` 1件、`verify-prep-place-url` 1件）は、変更前の main でも同じ項目が失敗する。
- 本番への匿名の問い合わせ（2027-01-01、適用前）：関数は `42501`（権限なし）、データの2つの URL はどちらも HTTP 400 で本文を返さない。
- DB の検証 `red_edition_fishgate_test.sql`：4つの資格の種別・資格なし・期限切れ・印だけ・匿名・書き換え・戻し方・流し直し。**まだ実行していない**（作った環境に Postgres が無いため）。適用の前に、ファイルの冒頭の手順で流して `ALL PASS` を確かめる。
- 未確認：本番の Supabase での適用後の動作、実際の別アカウントでの表示、iPhone 実機。
