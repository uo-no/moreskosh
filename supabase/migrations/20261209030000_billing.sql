-- /prep の有料化（キュー #594）：Stripe のサブスクリプションの状態を持つ表と、有効かどうかの判定
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（20261208000000_account_base.sql の後。何度実行してもよい）。
--
-- 原則
--   - カード情報は持たない（決済は Stripe）。持つのは、Stripe の顧客 ID・サブスクリプション ID・状態・プラン・期間の終わり・解約予約の有無と更新日時だけ。
--   - 書き込むのは Cloudflare Pages の Worker（public/_worker.js）だけ。Worker は Stripe の通知（webhook）を受けて、Secret key（service_role）で書く。
--     利用者（authenticated）は自分の行を読むだけ。匿名には何も許さない。
--   - 学生は Stripe を通さない（#599 の学生の申告で判定する）。ここには学生の情報は入れない。
--   - /prep を使える条件の組み立ては画面側の1か所（public/assets/js/account.js の Account.prepAccess()）。ここは「サブスクが有効か」だけを答える。

create table if not exists public.subscriptions (
  user_id                uuid primary key references auth.users (id) on delete cascade,
  stripe_customer_id     text unique check (stripe_customer_id is null or stripe_customer_id ~ '^cus_[A-Za-z0-9]+$'),
  stripe_subscription_id text check (stripe_subscription_id is null or stripe_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  status                 text check (status is null or status in ('incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused')),
  plan                   text check (plan is null or plan in ('monthly', 'yearly')),
  current_period_end     timestamptz,
  cancel_at_period_end   boolean not null default false,
  updated_at             timestamptz not null default now()
);

drop trigger if exists subscriptions_touch on public.subscriptions;
create trigger subscriptions_touch before update on public.subscriptions
  for each row execute function public.touch_updated_at();

revoke all on public.subscriptions from anon, authenticated, public;
grant select on public.subscriptions to authenticated;   -- 書き込みは service_role（Worker）だけ
alter table public.subscriptions enable row level security;
drop policy if exists subscriptions_own_select on public.subscriptions;
create policy subscriptions_own_select on public.subscriptions for select to authenticated using (user_id = (select auth.uid()));

-- サブスクが有効か（自分について）：状態が active／trialing で、期間の終わりが過ぎていない。
-- 解約の予約（cancel_at_period_end）をしても、期間の終わりまでは有効。期間が終わると Stripe が canceled を通知し、無効になる。
create or replace function public.has_active_subscription()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select s.status in ('active', 'trialing') and (s.current_period_end is null or s.current_period_end > now())
       from public.subscriptions s
      where s.user_id = (select auth.uid())),
    false);
$$;
revoke all on function public.has_active_subscription() from anon, public;
grant execute on function public.has_active_subscription() to authenticated;

-- 退会：続いている（解約の予約もしていない）サブスクがあれば止める。アカウントだけ消えて課金が続く事態を防ぐ。
-- それ以外は #580 の delete_my_account と同じ（Storage の冊子が残っていれば止める → auth.users を消して連鎖削除）。
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if exists (select 1 from public.subscriptions s
              where s.user_id = uid
                and s.status in ('trialing', 'active', 'past_due', 'unpaid', 'paused', 'incomplete')
                and not s.cancel_at_period_end) then
    raise exception 'subscription active' using hint = '先に「お支払いの管理・解約」で解約してください';
  end if;
  if exists (select 1 from storage.objects o where o.bucket_id = 'pdf-exports' and (storage.foldername(o.name))[1] = uid::text) then
    raise exception 'pdf files remain' using hint = 'Storage の pdf-exports/{user_id}/ を先に消してください';
  end if;
  delete from auth.users where id = uid;  -- profiles・枠1・枠2・設定・生成履歴・学生の申告・サブスクの記録は on delete cascade で消える
end;
$$;
revoke all on function public.delete_my_account() from anon, public;
grant execute on function public.delete_my_account() to authenticated;
