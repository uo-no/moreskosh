-- 3年無ログイン削除の予告の仕組み（キュー #592）
--
-- 適用方法：Supabase 管理画面の SQL Editor にこのファイル全体を貼って1回実行する（何度流しても同じ結果）。
-- 前提：20261208000000_account_base.sql を適用済み。
--
-- 決め事（docs/development/account-data-lifecycle.md）
--   - 基準は profiles.last_active_at（各端末が1日1回まで touch_last_active で記録。ログインして使えば更新される）。
--   - 最後に使ってから3年で削除の対象になる。その30日前に、メールで予告する。
--   - 予告の後にログインして使えば、予告は取り消し（inactivity_notice_sent_at を空に戻す）になり、また3年先へ延びる。
--   - この段階では「誰に予告するか」「誰が削除の対象か」を一覧にし、予告の送信を記録するところまで。
--     実際の削除はしない（削除の関数も置かない）。メールの送信は運営者が行う（文面：supabase/templates/inactivity-notice-ja.txt）。
--   - どの関数も利用者（authenticated）・匿名（anon）からは呼べない。SQL Editor（postgres）からだけ使う。

alter table public.profiles add column if not exists inactivity_notice_sent_at timestamptz;  -- 予告メールを送った日時（未送信・取り消し済みは null）

-- 最終利用日時の記録：使ったら予告は取り消し（3年の起点が今に戻る）
create or replace function public.touch_last_active()
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.profiles (user_id, last_active_at) values (auth.uid(), now())
  on conflict (user_id) do update set last_active_at = now(), inactivity_notice_sent_at = null;
$$;

-- 予告を送る相手：3年の期限まで p_notice_days 日以内に入り、まだ予告していない利用者
create or replace function public.inactivity_notice_targets(p_notice_days integer default 30)
returns table (user_id uuid, email text, last_active_at timestamptz, delete_after timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id, u.email::text, p.last_active_at, p.last_active_at + interval '3 years'
    from public.profiles p
    join auth.users u on u.id = p.user_id
   where p.inactivity_notice_sent_at is null
     and p.last_active_at + interval '3 years' <= now() + make_interval(days => p_notice_days)
   order by p.last_active_at;
$$;

-- 予告を送ったことを記録する（送った相手の user_id を渡す）。その間に使った利用者・既に記録済みの利用者は変えない。戻り値は記録した件数
create or replace function public.mark_inactivity_notice_sent(p_user_ids uuid[], p_notice_days integer default 30)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare n integer;
begin
  update public.profiles p
     set inactivity_notice_sent_at = now()
   where p.user_id = any (p_user_ids)
     and p.inactivity_notice_sent_at is null
     and p.last_active_at + interval '3 years' <= now() + make_interval(days => p_notice_days);
  get diagnostics n = row_count;
  return n;
end;
$$;

-- 削除の対象（一覧だけ。削除はしない）：3年使っておらず、予告から p_notice_days 日以上たった利用者
create or replace function public.inactivity_deletion_candidates(p_notice_days integer default 30)
returns table (user_id uuid, email text, last_active_at timestamptz, inactivity_notice_sent_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id, u.email::text, p.last_active_at, p.inactivity_notice_sent_at
    from public.profiles p
    join auth.users u on u.id = p.user_id
   where p.last_active_at + interval '3 years' <= now()
     and p.inactivity_notice_sent_at is not null
     and p.inactivity_notice_sent_at <= now() - make_interval(days => p_notice_days)
   order by p.last_active_at;
$$;

revoke all on function public.inactivity_notice_targets(integer) from anon, authenticated, public;
revoke all on function public.mark_inactivity_notice_sent(uuid[], integer) from anon, authenticated, public;
revoke all on function public.inactivity_deletion_candidates(integer) from anon, authenticated, public;
