-- 赤版（ヘブライ語聖書）の表示を、本人のアカウント限定から FishGate の利用者全員に広げる（キュー #980、本人決定 2027-01-01）
--
-- 適用方法：マージ後、Supabase 管理画面の SQL Editor に全文を貼って1回実行する（何度実行してもよい。データ・印は変えない・消さない）。
-- 実行の順：マージ → 本番に新しい account.js が出たことを確認 → このファイルを実行。
--   実行するまでは、これまでどおり印のあるアカウント（本人）だけに出る（新しい画面も同じ関数に聞くため、途中の状態で壊れた表示は出ない）。
-- 前提（実行済みであること）：20261216030000_red_edition・20261222010000_fishgate_access_rls。欠けていればエラーで止まり、何も変わらない。
-- 確認の手順：docs/development/red-edition-fishgate-access.md
--
-- 原則
--   - 読める範囲＝ログイン済みで FishGate の利用資格がある利用者（has_fishgate_access()：モニター・学生・サブスク・無料トライアルのどれか）。
--     条件はここで書き直さない。FishGate を開けない利用者（未ログイン・資格なし・期限切れ）は、API から直接取りに行っても読めない。
--   - 変えるのは判定の関数 has_red_edition_access() の中身だけ。バケット red-edition の読み取り方針 red_edition_read はこの関数を見ているので、
--     画面の判定とデータの読み取りが同時に同じ範囲になる。バケットは非公開のまま、書き込み・削除の方針も無いまま。
--   - 印の表 red_edition_access は残す（戻したときに、そのまま本人だけの判定に使うため）。この関数の間は判定に使わない。
--
-- 戻し方（本人のアカウントだけに戻す。SQL Editor で実行。すぐ効き、データ・印は変わらない）
--   begin;
--   create or replace function public.has_red_edition_access()
--   returns boolean language sql stable security invoker set search_path = '' as $$
--     select exists (select 1 from public.red_edition_access a where a.user_id = (select auth.uid()));
--   $$;
--   commit;
--   戻した後に select * from public.red_edition_access_admin; が本人の1行だけであることを確かめる。
--
-- 注意：20261216030000_red_edition.sql を流し直すと、関数が本人だけの判定に戻る。流し直したら、このファイルも流し直す。

begin;

create or replace function public.has_red_edition_access()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select public.has_fishgate_access();
$$;
revoke all on function public.has_red_edition_access() from anon, public;
grant execute on function public.has_red_edition_access() to authenticated;

commit;
