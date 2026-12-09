-- /prep のサブスクリプション（キュー #594）：Stripe の申し込みの状態を、アカウントごとに1行で持つ
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（20261208000000_account_base.sql・20261209010000_student_declaration.sql の後。何度実行してもよい）。
--
-- 原則
--   - 書き込むのはサーバー（Cloudflare Pages の _worker.js が Stripe の Webhook を受けて、Secret key で書く）だけ。利用者（authenticated）は自分の行を読むだけ。匿名には何も許さない。
--   - 持つのは Stripe の顧客ID・サブスクリプションID・状態・プラン（月額／年額）・今の期間の終わり・解約予定かどうか・更新日時だけ。カード番号などの支払い情報は持たない（Stripe が持つ）。
--   - 学生は Stripe を通さない（判定は is_student()。この表には行を作らない）。
--   - 退会（auth.users の削除）で on delete cascade で消える。Stripe 側の解約は、退会の前に画面が /api/billing/cancel-now で済ませる。

create table if not exists public.prep_subscriptions (
  user_id                 uuid primary key references auth.users (id) on delete cascade,
  stripe_customer_id      text not null unique,
  stripe_subscription_id  text unique,
  status                  text not null default 'none',   -- Stripe の status（active / trialing / past_due / canceled / incomplete …）。申し込み前は 'none'
  plan                    text check (plan in ('monthly', 'yearly')),
  current_period_end      timestamptz,
  cancel_at_period_end    boolean not null default false,
  updated_at              timestamptz not null default now()
);

drop trigger if exists prep_subscriptions_touch on public.prep_subscriptions;
create trigger prep_subscriptions_touch before update on public.prep_subscriptions
  for each row execute function public.touch_updated_at();

revoke all on public.prep_subscriptions from anon, authenticated, public;
grant select on public.prep_subscriptions to authenticated;

alter table public.prep_subscriptions enable row level security;
drop policy if exists prep_subscriptions_own_select on public.prep_subscriptions;
create policy prep_subscriptions_own_select on public.prep_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));

-- サブスクリプションが有効か（自分についてだけ答える）。/prep を使える条件は account.js の Account.prepAccess() の1か所で、
-- 「ログイン済み かつ（is_student() または has_active_subscription()）」。
-- 有効＝状態が active / trialing で、今の期間の終わり（＋2日の猶予：更新の知らせが少し遅れても切らない）より前。
-- 解約の予約（cancel_at_period_end）をしても、期間の終わりまでは active のまま＝使える。期間が終わると Stripe が canceled にする。
create or replace function public.has_active_subscription()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select s.status in ('active', 'trialing')
            and s.current_period_end is not null
            and s.current_period_end + interval '2 days' > now()
       from public.prep_subscriptions s
      where s.user_id = (select auth.uid())),
    false);
$$;
revoke all on function public.has_active_subscription() from anon, public;
grant execute on function public.has_active_subscription() to authenticated;

-- 運営者向けの一覧（SQL Editor＝postgres ロールで見る。API からは触れない）
create or replace view public.prep_subscriptions_admin
with (security_invoker = true) as
  select s.user_id, u.email::text as email, s.status, s.plan, s.current_period_end, s.cancel_at_period_end,
         s.stripe_customer_id, s.stripe_subscription_id, s.updated_at
    from public.prep_subscriptions s
    join auth.users u on u.id = s.user_id
   order by s.updated_at desc;
revoke all on public.prep_subscriptions_admin from anon, authenticated, public;
