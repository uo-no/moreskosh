-- FishGate（/prep）の無料モニター付与（キュー #665）：運営者が SQL Editor から付ける、期限つきの無料利用の印と判定
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（20261208000000_account_base.sql の後。何度実行してもよい）。
--
-- 原則
--   - 印は「この表に自分の行があり、期限日（日本時間）が今日以後」であること。1アカウントにつき最大1行（user_id が主キー）。
--   - 付ける・延ばす・取り消すのは運営者だけ（SQL Editor＝postgres ロール）。利用者（authenticated）は自分の行を読むことだけができる
--     （/pdf の pdf_print_unlimited と同じ「別表・select のみ」の形。profiles の列にすると本人が自分に印を付けられてしまうため使わない）。
--   - 匿名には何も許さない。退会（auth.users の削除）で on delete cascade により消える。
--   - 期限は付与から1年（既定値）。期限日の当日（日本時間）まで有効で、過ぎたら自動で終わる（判定は読み取り時に日付で行う。行は消さない）。
--   - 学生の申告（student_declarations）・Stripe のサブスク（subscriptions）とは別の記録。学生の記録を流用しない（記録が嘘になる）。
--   - /prep を使える条件の組み立ては画面側の1か所（public/assets/js/account.js の Account.prepAccess()）。ここは「モニター付与が有効か」だけを答える。
--   - 運営者は SQL Editor から view monitor_grants_admin で一覧を見る。API（anon・authenticated）からは読めない。
--   - 運用の SQL（付与・延長・取り消し・一覧）は docs/development/billing.md §5。

create table if not exists public.monitor_grants (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  expires_on  date not null default (((now() at time zone 'Asia/Tokyo')::date + interval '1 year')::date),  -- 有効な最終日（日本時間）
  granted_at  timestamptz not null default now(),
  note        text check (note is null or char_length(note) <= 200)  -- 運営者の控え（例：紹介者・依頼の経緯）。利用者の画面には出さない
);

revoke all on public.monitor_grants from anon, public, authenticated;
grant select on public.monitor_grants to authenticated;   -- 書き込みは SQL Editor（運営者）だけ

alter table public.monitor_grants enable row level security;
drop policy if exists monitor_grants_own_select on public.monitor_grants;
create policy monitor_grants_own_select on public.monitor_grants for select to authenticated
  using (user_id = (select auth.uid()));

-- モニター付与が有効か（自分について）：行があり、期限日（日本時間）が今日以後。未ログイン・付与なし・期限切れは false。
create or replace function public.is_monitor()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select g.expires_on >= (now() at time zone 'Asia/Tokyo')::date
       from public.monitor_grants g
      where g.user_id = (select auth.uid())),
    false);
$$;
revoke all on function public.is_monitor() from anon, public;
grant execute on function public.is_monitor() to authenticated;

-- 運営者向けの一覧（SQL Editor＝postgres ロールで見る。API からは触れない）：誰が・いつまで・今有効か
create or replace view public.monitor_grants_admin
with (security_invoker = true) as
  select g.user_id, u.email::text as email, g.expires_on,
         (g.expires_on >= (now() at time zone 'Asia/Tokyo')::date) as is_monitor_now,
         g.granted_at, g.note
    from public.monitor_grants g
    join auth.users u on u.id = g.user_id
   order by g.expires_on, g.granted_at;
revoke all on public.monitor_grants_admin from anon, authenticated, public;
