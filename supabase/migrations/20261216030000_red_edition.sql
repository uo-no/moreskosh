-- 赤版（ヘブライ語聖書）・申命記の基盤表示（キュー #693）：本人のアカウントだけが読める印と、非公開バケット red-edition
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（20261208000000_account_base.sql の後。何度実行してもよい）。
-- 実行の順：PR 作成 → 本人がこの SQL を実行 → 自分に印を付ける（下の「運用」）→ データを置く → 画面で確認 → マージ。
--
-- 原則
--   - 印は「この表に自分の行がある」こと。1アカウントにつき最大1行（user_id が主キー）。メールアドレスはコードにも表にも持たない。
--   - 付ける・外すのは運営者だけ（SQL Editor＝postgres ロール）。利用者（authenticated）は自分の行を読むことだけができる
--     （#633 の pdf_print_unlimited・#665 の monitor_grants と同じ「別表・select のみ」の形。profiles の列にすると本人が自分に印を付けられてしまうため使わない）。
--   - pdf_print_unlimited（印刷上限なし）は流用しない。目的の違う印を兼ねると、どちらかを外すときにもう一方も外れ、記録が嘘になるため。
--   - 匿名には何も許さない。退会（auth.users の削除）で on delete cascade により消える。
--   - データ（申命記の配信用 JSON、hebrew/dist/DEU/<章>.json）は非公開バケット red-edition の DEU/<章>.json に置く。
--     読めるのは印のある利用者だけ（storage.objects の RLS）。書き込み・削除の方針は作らない（置くのは運営者が管理画面か service role で）。
--   - 公開 URL（/storage/v1/object/public/…）では読めない（public = false）。
--
-- 運用（SQL Editor で実行する。メールアドレスは自分のものに置き換える）
--   印を付ける：insert into public.red_edition_access (user_id) select id from auth.users where email = 'あなたのメールアドレス' on conflict (user_id) do nothing;
--   確かめる  ：select * from public.red_edition_access_admin;
--   外す      ：delete from public.red_edition_access where user_id = (select id from auth.users where email = 'あなたのメールアドレス');

create table if not exists public.red_edition_access (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  granted_at timestamptz not null default now(),
  note       text check (note is null or char_length(note) <= 200)  -- 運営者の控え。利用者の画面には出さない
);

revoke all on public.red_edition_access from anon, public, authenticated;
grant select on public.red_edition_access to authenticated;   -- 書き込みは SQL Editor（運営者）だけ

alter table public.red_edition_access enable row level security;
drop policy if exists red_edition_access_own_select on public.red_edition_access;
create policy red_edition_access_own_select on public.red_edition_access for select to authenticated
  using (user_id = (select auth.uid()));

-- 赤版を読めるか（自分について）：自分の行がある。未ログイン・印なしは false。
create or replace function public.has_red_edition_access()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (select 1 from public.red_edition_access a where a.user_id = (select auth.uid()));
$$;
revoke all on function public.has_red_edition_access() from anon, public;
grant execute on function public.has_red_edition_access() to authenticated;

-- 運営者向けの一覧（SQL Editor＝postgres ロールで見る。API からは触れない）
create or replace view public.red_edition_access_admin
with (security_invoker = true) as
  select a.user_id, u.email::text as email, a.granted_at, a.note
    from public.red_edition_access a
    join auth.users u on u.id = a.user_id
   order by a.granted_at;
revoke all on public.red_edition_access_admin from anon, authenticated, public;

-- ───────── Storage：配信用データ（非公開バケット。印のある利用者だけ読める） ─────────
-- 1ファイルの上限は 2MB（申命記の最大は約 250KB）。形式は JSON だけ。
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('red-edition', 'red-edition', false, 2097152, array['application/json'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists red_edition_read on storage.objects;
create policy red_edition_read on storage.objects for select to authenticated
  using (bucket_id = 'red-edition' and public.has_red_edition_access());
