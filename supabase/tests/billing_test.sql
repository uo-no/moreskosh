-- /prep の有料化（キュー #594）の DB 検証：subscriptions の RLS・書き込み不可・有効の判定・退会の止め
-- 実行：空の Postgres に stub-supabase.sql → 20261208000000_account_base.sql → 20261209030000_billing.sql → このファイル。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
insert into auth.users (id, email) values (:A, 'a@example.com'), (:B, 'b@example.com');

-- Worker（service_role 相当＝ここでは所有者）が書く
insert into public.subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status, plan, current_period_end)
values (:A, 'cus_TestA1', 'sub_TestA1', 'active', 'monthly', now() + interval '20 days');

set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$
declare ok boolean;
begin
  assert public.has_active_subscription() = true, '有効なサブスク';
  assert (select count(*) from public.subscriptions) = 1, '自分の行は読める';
  begin update public.subscriptions set status = 'active', current_period_end = now() + interval '10 years'; ok := false;
  exception when insufficient_privilege then ok := true; end;
  assert ok, '利用者は自分の行でも書き換えられない';
  begin insert into public.subscriptions (user_id, status) values ('aaaaaaaa-0000-0000-0000-000000000001', 'active'); ok := false;
  exception when insufficient_privilege then ok := true; end;
  assert ok, '利用者は行を作れない';
  begin delete from public.subscriptions; ok := false;
  exception when insufficient_privilege then ok := true; end;
  assert ok, '利用者は行を消せない';
  raise notice 'PASS 有効なサブスクは has_active_subscription() が true。利用者は読むだけで、作る・書き換える・消すはできない';
end $$;

select set_config('request.jwt.claim.sub', :B, false);
do $$ begin
  assert (select count(*) from public.subscriptions) = 0 and public.has_active_subscription() = false, 'B には A の行が見えず、B は無効';
  raise notice 'PASS 他人の記録は見えない・記録の無い人は無効';
end $$;

-- 状態ごとの判定
reset role;
do $$
declare st text; expect boolean; got boolean;
begin
  for st, expect in select * from (values ('active', true), ('trialing', true), ('past_due', false), ('canceled', false), ('unpaid', false), ('incomplete', false), ('incomplete_expired', false), ('paused', false)) v(a, b) loop
    update public.subscriptions set status = st, current_period_end = now() + interval '5 days' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
    perform set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
    execute 'set role authenticated';
    got := public.has_active_subscription();
    execute 'reset role';
    assert got = expect, format('状態 %s → %s（期待 %s）', st, got, expect);
  end loop;
  -- 解約の予約中は期間の終わりまで有効、期間が過ぎたら無効
  update public.subscriptions set status = 'active', cancel_at_period_end = true, current_period_end = now() + interval '3 days' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
  execute 'set role authenticated'; got := public.has_active_subscription(); execute 'reset role';
  assert got, '解約予約中でも期間内は有効';
  update public.subscriptions set current_period_end = now() - interval '1 minute' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
  execute 'set role authenticated'; got := public.has_active_subscription(); execute 'reset role';
  assert not got, '期間の終わりを過ぎたら無効（通知が遅れても）';
  raise notice 'PASS 有効は active／trialing で期間内だけ。解約予約中は期間の終わりまで有効';
end $$;

-- 退会：続いているサブスクがあれば止める／解約の予約後は退会できる
update public.subscriptions set status = 'active', cancel_at_period_end = false, current_period_end = now() + interval '5 days' where user_id = :A;
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$
declare ok boolean;
begin
  begin perform public.delete_my_account(); ok := false; exception when raise_exception then ok := true; end;
  assert ok, '続いているサブスクがあれば退会を止める';
  raise notice 'PASS 続いているサブスクがあれば退会を止める（課金だけが残る事態を防ぐ）';
end $$;
reset role;
update public.subscriptions set cancel_at_period_end = true where user_id = :A;
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
select public.delete_my_account();
reset role;
do $$ begin
  assert not exists (select 1 from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001')
     and not exists (select 1 from public.subscriptions where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'), '解約予約後は退会でき、記録も消える';
  raise notice 'PASS 解約の予約後は退会でき、サブスクの記録も消える';
end $$;

-- 匿名
set role anon;
do $$
declare ok boolean;
begin
  begin perform 1 from public.subscriptions; ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '匿名は読めない';
  begin perform public.has_active_subscription(); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '匿名は判定を呼べない';
  raise notice 'PASS 匿名は表も判定も使えない';
end $$;
\echo ALL PASS
