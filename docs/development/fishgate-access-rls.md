# FishGate の利用資格をサーバー側（RLS）でも判定する（キュー #745）

**Change Type**: CORRECTNESS（画面だけだった利用資格の判定を、保存先の DB でも行う）。**状態**：実装済み。本番の DB への適用は本人の作業（未実施）。

- SQL：`supabase/migrations/20261222010000_fishgate_access_rls.sql`
- DB の検証：`supabase/tests/fishgate_access_rls_test.sql`
- 画面側：`public/assets/js/account.js` の `exportData()`（書き出しの読み先だけ。出し分けは変えていない）

## 1. 資格の条件（`Account.prepAccess()` の写し）

| 条件 | 画面側 | DB 側（既存の関数。規則は変えていない） |
|---|---|---|
| モニター付与 | `monitor.isMonitor()` | `is_monitor()`：期限日（日本時間）が今日以後 |
| 学生の申告 | `student.isStudent()` | `is_student()`：卒業月の末日（日本時間）が今日以後 |
| サブスク | `subIsActive()` | `has_active_subscription()`：状態が active／trialing、かつ期間の終わりが未設定か未来 |
| 無料トライアル | `trial.isTrial()` | `is_trial()`：期限日（日本時間）が今日以後 |

どれか1つで資格あり。`has_fishgate_access()` はこの4つを OR で結ぶだけ。条件を足す・外すときは `prepAccess()` と両方を直す。

- **本人・管理者だけの条件は無い。** 本人のアカウントも、上の4つのどれかが要る（今の画面の判定と同じ）。`red_edition_access`（赤版）と `pdf_print_unlimited`（印刷）は別の機能の印で、FishGate の資格ではない。

## 2. 対象の表

| 表 | 対象 | 理由 |
|---|---|---|
| `collected_items` | ○ | 書き込むのは FishGate のワークスペースと、検索画面の「＋ 記録する」（`fishgate-link.js`。`prepAccess()` で出し分け済み） |
| `viewed_items` | ○ | 書き込むのはワークスペースだけ（語を選んだときの記録） |
| `prep_places` | ○ | 続きから・最近の備え。FishGate だけ |
| `saved_lookups` | ○ | 「調べる」の保存した探し方。表と方針は後から `20261222020000_saved_lookups.sql` で加えた（#752） |
| `prep_place_history` | ○ | 左の面の「最近開いた箇所」とピン留め。表と方針は後から `20261228000000_prep_place_history.sql` で加えた（#930） |
| `highlights` | × | 読書モード（無料）の線と共有 |
| `user_settings` | × | サイト共通の設定同期の表。今の中身は画面の構成（`prep.compare_config`）だけで、記録・メモは入らない |
| `pdf_history`・Storage `pdf-exports`・`pdf_credit_ledger` | × | MakePDF |
| `student_declarations`・`trial_grants`・`monitor_grants`・`subscriptions`・`profiles` | × | 資格の判定の材料・アカウント共通。閉じると申告も判定もできない |

## 3. 形

- 本人限定の方針（`collected_own` など）はそのまま。資格の条件は **restrictive**（AND で効く）の方針 `*_fishgate` として足す。別の名前なので、`20261208000000_account_base.sql` などを流し直しても外れない（検証で確認）。
- 資格が無い間：読むと0件、作る操作はエラー、変える・消す操作は0件。**行は消えない**。資格を得ると再び読める。退会は従来どおりできる。

## 4. 書き出し（終了後もできる約束との両立）

/terms 5・7、/privacy 6・8、/tokushoho、/account、/prep の FAQ は「ご利用プランが終わった後も、自分の持ち物はいつでも書き出せる」と約束している。表の読み取りを閉じるだけだと、書き出しが**エラーも出ずに空**になる。

そこで、自分の記録・見たもの・続きからを1つの JSON で返す読み取り専用の関数 `export_my_fishgate_records()` を置き、`exportData()` はこれを読む。資格は見ない。関数がまだ無い環境では従来どおり表から読む。

残る性質：資格が無くても、API からこの関数で**自分の**控えを一括で読むことはできる（約束している書き出しそのもの）。書き込みと、表からの読み取り（ワークスペースの表示・検索・絞り込み）はできない。

## 5. 適用の手順（本人）

1. **PR をマージし、本番に出るのを待つ。** `https://moreskosh.com/assets/js/account.js` を開き、`export_my_fishgate_records` の文字があることを確かめる。SQL を先に流すと、その間、利用が終わった方の書き出しが空になる。
2. **実行前の確認**（SQL Editor）。記録があるのに資格が無い＝適用後に読めなくなるアカウントの一覧。**本人のアカウントやモニターの方が出たら、先に付与する**（`docs/development/billing.md` §5）。

```sql
with d as (select (now() at time zone 'Asia/Tokyo')::date as today)
select u.email,
       (select count(*) from public.collected_items c where c.user_id = u.id) as collected,
       (select last_active_at from public.profiles p where p.user_id = u.id) as last_active_at
  from auth.users u, d
 where (exists (select 1 from public.collected_items c where c.user_id = u.id)
        or exists (select 1 from public.viewed_items v where v.user_id = u.id)
        or exists (select 1 from public.prep_places p where p.user_id = u.id))
   and not exists (select 1 from public.monitor_grants m where m.user_id = u.id and m.expires_on >= d.today)
   and not exists (select 1 from public.student_declarations s where s.user_id = u.id and s.student_until >= d.today)
   and not exists (select 1 from public.trial_grants t where t.user_id = u.id and t.expires_on >= d.today)
   and not exists (select 1 from public.subscriptions b where b.user_id = u.id and b.status in ('active', 'trialing')
                    and (b.current_period_end is null or b.current_period_end > now()))
 order by collected desc;
```

3. `supabase/migrations/20261222010000_fishgate_access_rls.sql` の全文を貼って実行する（何度実行してもよい。前提の表が欠けていればエラーで止まり、何も変わらない）。
   - #752 の `20261222020000_saved_lookups.sql` を実行した後にこれを流し直したら、そちらも流し直す（書き出しの関数が前の形に戻るため）。#930 の `20261228000000_prep_place_history.sql` を実行した後なら、最後にそれも流し直す。
4. **実行後の確認**。3行（#752 の実行後は `saved_lookups` を加えた4行、#930 の実行後は `prep_place_history` も加えた5行）とも `RESTRICTIVE`、2つの関数が出ればよい。

```sql
select tablename, policyname, permissive, cmd from pg_policies
 where schemaname = 'public' and policyname like '%\_fishgate' order by tablename;
select proname, prosecdef from pg_proc
 where pronamespace = 'public'::regnamespace and proname in ('has_fishgate_access', 'export_my_fishgate_records');
```

5. 本人のアカウントで /prep を開き、前の記録が見えること、メモを1つ記録して消せること、/account の書き出しに中身があることを確かめる。

**戻し方**（資格の条件だけを外す。データは変わらない）：

```sql
drop policy if exists collected_items_fishgate on public.collected_items;
drop policy if exists viewed_items_fishgate on public.viewed_items;
drop policy if exists prep_places_fishgate on public.prep_places;
-- #752 の実行後だけ：
drop policy if exists saved_lookups_fishgate on public.saved_lookups;
-- #930 の実行後だけ：
drop policy if exists prep_place_history_fishgate on public.prep_place_history;
```

## 6. 適用後に変わる見え方（資格が無い利用者だけ）

- ホーム（/prep/home）は資格が無くても開けるが、過去の記録と、アカウントに保存した「続きから」が出なくなる（この端末に残る分は出る）。「消す」は保存先に書けないため失敗の知らせになる。画面側は変えない決まりなので、文言は足していない。
- ワークスペースを開いたまま期限をまたぐと、その後の記録は失敗の知らせになる（開き直すとご利用プランの案内）。

## 7. 検証

- DB：`fishgate_access_rls_test.sql`（資格の種別ごとの読み書き・期限の境目・4種とも期限切れ・他人の行・無料の表・書き出し・退会・匿名）。方針を外した SQL では落ちることも確かめた。
- ブラウザ：`tests/browser/verify-billing.cjs` の E2（表が空で返っても書き出しに中身がある／読み込みの失敗で空のファイルを渡さない）。
- 未確認：本番の Supabase への適用と、実アカウントでの動作。
- SQL の実行前は、書き出しのたびにコンソールへ 404 が1件残る（関数がまだ無いため。書き出しは従来の経路で動く）。`verify-prep-workspace-top.cjs` はコンソールのエラーなしを確かめるので、模擬に関数を加えた（期待値は変えていない）。
