-- 学生の申告の受け皿（キュー #599）：自己申告だけで /prep を無料で使えるようにするための保存先と判定
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（20261208000000_account_base.sql の後。何度実行してもよい）。
--
-- 原則
--   - 保存するのは「学校名・学年・卒業年月」の3項目と、申告・更新の日時だけ。証明書類は求めない・持たない。
--   - 1アカウントにつき1行（user_id が主キー）。自分の行だけを読み書きできる（RLS）。匿名には何も許さない。
--   - 学生の扱いは、申告した卒業年月の末日まで。過ぎたら自動で終わる（判定は読み取り時に日付で行う。行は消さない）。
--   - 取り消し（学生でなくなった場合）は、本人が自分の行を消す。退会（auth.users の削除）でも on delete cascade で消える。
--   - 運営者は SQL Editor から view student_declarations_admin で一覧を見る。他の利用者・匿名からは見えない。

create table if not exists public.student_declarations (
  user_id         uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  school          text not null check (char_length(btrim(school)) between 1 and 100),
  grade           text not null check (char_length(btrim(grade)) between 1 and 30),   -- 自由記述（例：大学3年・神学校2年）。選択肢に縛らない
  graduation_ym   date not null check (extract(day from graduation_ym) = 1),         -- 卒業年月（その月の1日で持つ。画面では「2027-03」の形）
  student_until   date generated always as ((graduation_ym + interval '1 month' - interval '1 day')::date) stored,  -- 学生の扱いの最終日＝卒業月の末日
  declared_at     timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

drop trigger if exists student_declarations_touch on public.student_declarations;
create trigger student_declarations_touch before update on public.student_declarations
  for each row execute function public.touch_updated_at();

revoke all on public.student_declarations from anon, public;
grant select, insert, update, delete on public.student_declarations to authenticated;
-- 列の更新は申告の3項目だけ（日時・user_id は書き換えさせない。updated_at はトリガーが更新する）
revoke update on public.student_declarations from authenticated;
grant update (school, grade, graduation_ym) on public.student_declarations to authenticated;

alter table public.student_declarations enable row level security;
drop policy if exists student_declarations_own on public.student_declarations;
create policy student_declarations_own on public.student_declarations for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 学生の扱いか（今日が卒業月の末日以前か）。/prep の「学生は無料」の判定はこれを読む（組み込みは #594 と合わせるか別に提案：#599 の結果を参照）。
-- 自分についてだけ答える。未ログイン・未申告・期限切れは false。
create or replace function public.is_student()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select d.student_until >= (now() at time zone 'Asia/Tokyo')::date
       from public.student_declarations d
      where d.user_id = (select auth.uid())),
    false);
$$;
revoke all on function public.is_student() from anon, public;
grant execute on function public.is_student() to authenticated;

-- 運営者向けの一覧（SQL Editor＝postgres ロールで見る。API からは触れない）：誰が・いつまで学生か
create or replace view public.student_declarations_admin
with (security_invoker = true) as
  select d.user_id, u.email::text as email, d.school, d.grade, d.graduation_ym, d.student_until,
         (d.student_until >= (now() at time zone 'Asia/Tokyo')::date) as is_student_now,
         d.declared_at, d.updated_at
    from public.student_declarations d
    join auth.users u on u.id = d.user_id
   order by d.student_until, d.declared_at;
revoke all on public.student_declarations_admin from anon, authenticated, public;
