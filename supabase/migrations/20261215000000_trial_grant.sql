-- FishGate（/prep）の2週間無料トライアル（キュー #667）：本人がボタンで1回だけ始める、期限つきの無料利用の記録と判定
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（20261208000000_account_base.sql の後。何度実行してもよい）。
--
-- 原則
--   - 形はモニター付与（#665、20261212000000_monitor_grant.sql）と同じ：別表・利用者は自分の行の select のみ・判定 RPC・運営者の一覧 view。
--     違いは「始めるのが本人の操作（start_trial()）であること」だけ。
--   - 1アカウント1回（user_id が主キー）。start_trial() は行が無ければ作り、あれば何も変えずに既存の行を返す（再開始・延長はできない）。
--   - 期間は開始日（日本時間）を含めて14日：expires_on（有効な最終日）＝開始日＋13日。期限日の当日（日本時間）まで有効。
--   - 期限が過ぎても行は消さない（再開始の防止と、画面の「無料トライアルは終了しました」の根拠）。判定は読み取り時に日付で行う。
--   - 列は user_id・started_at・expires_on の3つだけ（本人決定 2026-12-15）。開始経路・控え（note）・更新日時は持たない。
--   - 書き込みは start_trial()（security definer）だけ。利用者が表へ直接 insert／update／delete することはできない。匿名には何も許さない。
--   - 退会（auth.users の削除）で on delete cascade により消える。再登録すれば再び始められる（意図して許容する。本人決定 2026-12-15）。
--   - カードは取らない（Stripe のトライアル機能は使わない）。終わっても自動で課金されない。
--   - /prep を使える条件の組み立ては画面側の1か所（public/assets/js/account.js の Account.prepAccess()）。ここは「トライアルが有効か」だけを答える。
--   - 運営者は SQL Editor から view trial_grants_admin で一覧を見る。API（anon・authenticated）からは読めない。
--   - 運用の SQL（一覧・延長・リセット）は docs/development/billing.md §6。

create table if not exists public.trial_grants (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  started_at  timestamptz not null default now(),
  expires_on  date not null default ((now() at time zone 'Asia/Tokyo')::date + 13)  -- 有効な最終日（日本時間）。開始日を含めて14日
);

revoke all on public.trial_grants from anon, public, authenticated;
grant select on public.trial_grants to authenticated;   -- 書き込みは start_trial()（本人の開始）と SQL Editor（運営者）だけ

alter table public.trial_grants enable row level security;
drop policy if exists trial_grants_own_select on public.trial_grants;
create policy trial_grants_own_select on public.trial_grants for select to authenticated
  using (user_id = (select auth.uid()));

-- トライアルを始める（自分について）：行が無ければ作る（期限は表の既定値＝開始日（日本時間）＋13日）。あれば何も変えない。
-- 戻り値は1行：expires_on（有効な最終日）と started（今回始めたなら true、既に始めていた＝期限切れを含むなら false）。
create or replace function public.start_trial()
returns table (expires_on date, started boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  d   date;
begin
  if uid is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  insert into public.trial_grants (user_id) values (uid)
  on conflict (user_id) do nothing
  returning public.trial_grants.expires_on into d;
  if d is not null then
    return query select d, true;
  else
    return query select g.expires_on, false from public.trial_grants g where g.user_id = uid;
  end if;
end;
$$;
revoke all on function public.start_trial() from anon, public;
grant execute on function public.start_trial() to authenticated;

-- トライアルが有効か（自分について）：行があり、期限日（日本時間）が今日以後。未ログイン・未開始・期限切れは false。
create or replace function public.is_trial()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select g.expires_on >= (now() at time zone 'Asia/Tokyo')::date
       from public.trial_grants g
      where g.user_id = (select auth.uid())),
    false);
$$;
revoke all on function public.is_trial() from anon, public;
grant execute on function public.is_trial() to authenticated;

-- 運営者向けの一覧（SQL Editor＝postgres ロールで見る。API からは触れない）：誰が・いつ始めて・いつまで・今有効か
create or replace view public.trial_grants_admin
with (security_invoker = true) as
  select g.user_id, u.email::text as email, g.started_at, g.expires_on,
         (g.expires_on >= (now() at time zone 'Asia/Tokyo')::date) as is_trial_now
    from public.trial_grants g
    join auth.users u on u.id = g.user_id
   order by g.started_at desc;
revoke all on public.trial_grants_admin from anon, authenticated, public;
