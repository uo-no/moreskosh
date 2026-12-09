-- /prep のサブスクリプション（キュー #594）の DB 検証：利用者は読むだけ・有効の判定（状態・期間・猶予）・解約予約中も有効・他人の行は見えない・匿名は不可・退会で消える
-- 実行：空の Postgres に stub-supabase.sql → 20261208000000_account_base.sql → 20261209010000_student_declaration.sql → 20261209020000_prep_subscription.sql → このファイル。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
insert into auth.users (id, email) values (:A, 'a@example.com'), (:B, 'b@example.com');

set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.has_active_subscription() = false, '行が無ければ無効';
  raise notice 'PASS 申し込みの行が無ければ無効';
end $$;

-- 利用者は書けない（書くのはサーバーの Secret key だけ）
do $$ begin
  begin
    insert into public.prep_subscriptions (user_id, stripe_customer_id, status, plan, current_period_end)
    values ('aaaaaaaa-0000-0000-0000-000000000001', 'cus_self', 'active', 'monthly', now() + interval '30 days');
    assert false, '利用者が自分で有効の行を作れてはいけない';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS 利用者は自分の行を作れない（insert 不可）';
end $$;

-- サーバー（RLS を通らないロール）が書く
reset role;
insert into public.prep_subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status, plan, current_period_end)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'cus_A', 'sub_A', 'active', 'monthly', now() + interval '30 days'),
       ('bbbbbbbb-0000-0000-0000-000000000002', 'cus_B', 'sub_B', 'active', 'yearly', now() + interval '300 days');

set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.has_active_subscription() = true, 'active で期間内は有効';
  assert (select count(*) from public.prep_subscriptions) = 1, '自分の行だけが見える';
  assert (select plan from public.prep_subscriptions) = 'monthly', '自分の行（月額）';
  raise notice 'PASS active・期間内は有効／他人の行は見えない';
end $$;
do $$ begin
  begin
    update public.prep_subscriptions set status = 'active', current_period_end = now() + interval '999 days';
    assert false, '利用者が自分の行を書き換えられてはいけない';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.prep_subscriptions;
    assert false, '利用者が自分の行を消せてはいけない';
  exception when insufficient_privilege then null;
  end;
  raise notice 'PASS 利用者は自分の行を更新・削除できない';
end $$;

-- 解約の予約中は期間の終わりまで有効
reset role;
update public.prep_subscriptions set cancel_at_period_end = true where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.has_active_subscription() = true, '解約予約中も期間内は有効';
  raise notice 'PASS 解約の予約中も、期間の終わりまでは有効';
end $$;

-- 期間の終わり＋2日の猶予
reset role;
update public.prep_subscriptions set current_period_end = now() - interval '1 day' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.has_active_subscription() = true, '期間の終わりから1日は猶予の内';
  raise notice 'PASS 期間の終わりから2日までは猶予（更新の知らせの遅れで切らない）';
end $$;
reset role;
update public.prep_subscriptions set current_period_end = now() - interval '3 days' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.has_active_subscription() = false, '猶予を過ぎたら無効';
  raise notice 'PASS 猶予を過ぎたら無効';
end $$;

-- 解約（canceled）・支払いの失敗（past_due）・未完了（incomplete）は無効
reset role;
do $$
declare st text;
begin
  foreach st in array array['canceled', 'past_due', 'incomplete', 'unpaid', 'none'] loop
    update public.prep_subscriptions set status = st, current_period_end = now() + interval '20 days' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
    perform set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', true);
    set local role authenticated;
    assert public.has_active_subscription() = false, st || ' は無効';
    reset role;
  end loop;
  update public.prep_subscriptions set status = 'trialing' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
  set local role authenticated;
  assert public.has_active_subscription() = true, 'trialing は有効';
  reset role;
  raise notice 'PASS canceled・past_due・incomplete・unpaid・none は無効、trialing は有効';
end $$;

-- 匿名は表も関数も使えない
set role anon;
do $$ begin
  begin perform public.has_active_subscription(); assert false, '匿名は関数を呼べない'; exception when insufficient_privilege then null; end;
  begin perform 1 from public.prep_subscriptions; assert false, '匿名は表を読めない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 匿名は表も関数も使えない';
end $$;
reset role;

-- 運営者の一覧は API（authenticated）からは読めない
set role authenticated;
do $$ begin
  begin perform 1 from public.prep_subscriptions_admin; assert false, '利用者は運営者の一覧を読めない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 運営者の一覧は利用者から読めない';
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.prep_subscriptions_admin) = 2, '運営者（SQL Editor）は全員分を見られる';
  raise notice 'PASS 運営者の一覧（SQL Editor）は全員分';
end $$;

-- 退会で消える（他の利用者は残る）
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
select public.delete_my_account();
reset role;
do $$ begin
  assert not exists (select 1 from public.prep_subscriptions where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'), '退会で申し込みの行も消える';
  assert exists (select 1 from public.prep_subscriptions where user_id = 'bbbbbbbb-0000-0000-0000-000000000002'), '他の利用者の行は残る';
  raise notice 'PASS 退会で申し込みの行も消え、他の利用者は残る';
end $$;
\echo ALL PASS
