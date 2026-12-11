-- FishGate の無料モニター付与（キュー #665）の DB 検証：本人だけ読める・本人も付けられない／延ばせない／外せない・期限日（日本時間）まで有効・
-- 期限切れで無効（行は残る）・既定の期限は付与から1年・運営者の一覧・匿名は何も使えない・退会で消える・何度流してもよい
-- 実行：空の Postgres に stub-supabase.sql → 20261208000000_account_base.sql → 20261212000000_monitor_grant.sql → このファイル。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
insert into auth.users (id, email) values (:A, 'a@example.com'), (:B, 'b@example.com');

-- 付与の前：A はモニターではない
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.is_monitor() = false, '付与の前はモニターではない';
  raise notice 'PASS 付与の前はモニターではない';
end $$;
reset role;

-- 運営者（SQL Editor）がメールアドレスから A に1年分を付ける（docs/development/billing.md §4 の付与の SQL と同じ形）
insert into public.monitor_grants (user_id, note)
select id, '紹介者' from auth.users where email = 'a@example.com'
on conflict (user_id) do nothing;
do $$ begin
  assert (select expires_on from public.monitor_grants) = ((now() at time zone 'Asia/Tokyo')::date + interval '1 year')::date, '既定の期限は付与日（日本時間）から1年';
  raise notice 'PASS 既定の期限は付与日（日本時間）から1年';
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.is_monitor() = true, '付与された本人はモニター';
  assert (select count(*) from public.monitor_grants) = 1, '本人は自分の行を読める';
  raise notice 'PASS 付与された本人はモニターで、自分の行（期限）を読める';
end $$;

-- 他人（B）：A の行は見えず、B はモニターではない
select set_config('request.jwt.claim.sub', :B, false);
do $$ begin
  assert (select count(*) from public.monitor_grants) = 0, '他人の行は見えない';
  assert public.is_monitor() = false, '付与されていない B はモニターではない';
  raise notice 'PASS 他人の付与は見えず、付与されていない利用者はモニターではない';
end $$;

-- 利用者は付けられない・延ばせない・外せない（付与のない B も、付与のある A も）
do $$ begin
  begin insert into public.monitor_grants (user_id) values ('bbbbbbbb-0000-0000-0000-000000000002'); assert false, '自分で付けられてはいけない'; exception when insufficient_privilege then null; end;
  begin update public.monitor_grants set expires_on = '2099-12-31'; assert false, '更新できてはいけない'; exception when insufficient_privilege then null; end;
  begin delete from public.monitor_grants; assert false, '削除できてはいけない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 付与のない利用者は自分に付けられない・更新も削除もできない';
end $$;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  begin insert into public.monitor_grants (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001'); assert false, '本人も付け直せない'; exception when insufficient_privilege then null; end;
  begin update public.monitor_grants set expires_on = '2099-12-31'; assert false, '本人も延ばせない'; exception when insufficient_privilege then null; end;
  begin delete from public.monitor_grants; assert false, '本人も外せない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 付与のある本人も、付け直し・延長・取り消しはできない';
end $$;
reset role;

-- 期限：当日（日本時間）までは有効、前日に切れていれば無効（行は残る）
update public.monitor_grants set expires_on = (now() at time zone 'Asia/Tokyo')::date where user_id = :A;
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.is_monitor() = true, '期限日の当日（日本時間）は有効';
  raise notice 'PASS 期限日の当日（日本時間）は有効';
end $$;
reset role;
update public.monitor_grants set expires_on = (now() at time zone 'Asia/Tokyo')::date - 1 where user_id = :A;
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.is_monitor() = false, '期限日を過ぎたら無効';
  assert (select count(*) from public.monitor_grants) = 1, '期限切れでも記録は残る';
  raise notice 'PASS 期限日を過ぎると自動で無効になる（記録は残る）';
end $$;
reset role;

-- 運営者の延長（billing.md §4 の延長の SQL と同じ形）で有効に戻る
update public.monitor_grants set expires_on = ((now() at time zone 'Asia/Tokyo')::date + interval '1 year')::date
 where user_id = (select id from auth.users where email = 'a@example.com');
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.is_monitor() = true, '延長すれば有効に戻る';
  raise notice 'PASS 運営者が延長すれば有効に戻る';
end $$;
reset role;

-- 運営者の一覧：誰が・いつまで・今有効か。API（authenticated・anon）からは読めない
do $$ begin
  assert (select email from public.monitor_grants_admin) = 'a@example.com'
     and (select is_monitor_now from public.monitor_grants_admin) = true
     and (select note from public.monitor_grants_admin) = '紹介者', '運営者は一覧を見られる';
  raise notice 'PASS 運営者は SQL Editor で、誰が・いつまで・今有効かを一覧で見られる';
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  begin perform 1 from public.monitor_grants_admin; assert false, '利用者は一覧を読めてはいけない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 利用者（本人も）は運営者の一覧を読めない';
end $$;
reset role;
set role anon;
do $$ begin
  begin perform 1 from public.monitor_grants; assert false, '匿名は表を読めてはいけない'; exception when insufficient_privilege then null; end;
  begin perform public.is_monitor(); assert false, '匿名は判定を使えてはいけない'; exception when insufficient_privilege then null; end;
  begin perform 1 from public.monitor_grants_admin; assert false, '匿名は一覧を読めてはいけない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 匿名は表・判定・一覧のどれも使えない';
end $$;
reset role;

-- 取り消し（billing.md §4 の取り消しの SQL と同じ形）
delete from public.monitor_grants where user_id = (select id from auth.users where email = 'a@example.com');
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.is_monitor() = false and (select count(*) from public.monitor_grants) = 0, '取り消すとモニターではなくなる';
  raise notice 'PASS 運営者が取り消すとモニターではなくなる';
end $$;
reset role;

-- 退会で消える
insert into public.monitor_grants (user_id) values (:B);
delete from auth.users where id = :B;
do $$ begin
  assert not exists (select 1 from public.monitor_grants), '退会で付与も消える';
  raise notice 'PASS 退会で付与も消える';
end $$;

-- 何度流してもよい（マイグレーションの再実行で行・権限が変わらない）
insert into public.monitor_grants (user_id, expires_on) values (:A, '2030-01-31');
\ir ../migrations/20261212000000_monitor_grant.sql
do $$ begin
  assert (select expires_on from public.monitor_grants) = date '2030-01-31', '再実行で既存の付与は変わらない';
  raise notice 'PASS マイグレーションを再実行しても既存の付与は変わらない';
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.is_monitor() = true, '再実行後も判定は働く';
  begin insert into public.monitor_grants (user_id) values ('aaaaaaaa-0000-0000-0000-000000000003'); assert false, '再実行後も書けない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 再実行後も本人は読めるだけ（書けない）';
end $$;
reset role;
\echo ALL PASS
