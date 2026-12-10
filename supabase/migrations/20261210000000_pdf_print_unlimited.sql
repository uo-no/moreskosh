-- /pdf の印刷上限を外す印（キュー #633）：作者アカウントだけ、1日3ページの上限なしで印刷できるようにする
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（20261208000000_account_base.sql の後。何度実行してもよい）。
--
-- 原則
--   - 印は「この表に自分の行がある」こと。1アカウントにつき最大1行（user_id が主キー）。メールアドレスはコードにも表にも持たない。
--   - 利用者（authenticated）は自分の行を読むことだけができる。追加・更新・削除は権限ごと与えない（付ける・外すのは SQL Editor／service role だけ）。
--   - 匿名には何も許さない。退会（auth.users の削除）で on delete cascade により消える。
--   - この表がまだ無い・読めないときは、画面側は通常の枠（1日3ページ）で動く（印刷を止めない）。

create table if not exists public.pdf_print_unlimited (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  granted_at timestamptz not null default now()
);

revoke all on public.pdf_print_unlimited from anon, public, authenticated;
grant select on public.pdf_print_unlimited to authenticated;

alter table public.pdf_print_unlimited enable row level security;
drop policy if exists pdf_print_unlimited_own_select on public.pdf_print_unlimited;
create policy pdf_print_unlimited_own_select on public.pdf_print_unlimited for select to authenticated
  using (user_id = (select auth.uid()));
