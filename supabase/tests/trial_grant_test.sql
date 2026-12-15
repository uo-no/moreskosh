-- FishGate の2週間無料トライアル（キュー #667）の DB 検証：開始で開始日を含めて14日・2回目の開始で期限が延びない（期限切れの後も再開始できない）・
-- 本人だけ読める・表へ直接は書けない・期限日（日本時間）まで有効・期限切れで無効（行は残る）・運営者の一覧・匿名は何も使えない・退会で消える・
-- 列は3つだけ・何度流してもよい
-- 実行：空の Postgres に stub-supabase.sql → 20261208000000_account_base.sql → 20261215000000_trial_grant.sql → このファイル。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
insert into auth.users (id, email) values (:A, 'a@example.com'), (:B, 'b@example.com');

-- 列は user_id・started_at・expires_on の3つだけ（本人決定 2026-12-15）
do $$ begin
  assert (select array_agg(column_name::text order by ordinal_position) from information_schema.columns
           where table_schema = 'public' and table_name = 'trial_grants') = array['user_id', 'started_at', 'expires_on'], '列は3つだけ';
  raise notice 'PASS trial_grants の列は user_id・started_at・expires_on の3つだけ';
end $$;

-- 開始の前：A はトライアル中ではなく、行も無い
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.is_trial() = false, '開始の前はトライアル中ではない';
  assert (select count(*) from public.trial_grants) = 0, '開始の前は行が無い';
  raise notice 'PASS 開始の前はトライアル中ではない';
end $$;

-- 開始：期限は開始日（日本時間）＋13日＝開始日を含めて14日。started は true
do $$
declare r record; today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  select * into r from public.start_trial();
  assert r.started = true, '1回目は始まる';
  assert r.expires_on = today + 13, '期限は開始日＋13日';
  assert r.expires_on - today + 1 = 14, '開始日を含めて14日';
  assert public.is_trial() = true, '開始後はトライアル中';
  assert (select count(*) from public.trial_grants) = 1, '本人は自分の行を読める';
  assert (select expires_on from public.trial_grants) = today + 13, '読める期限も同じ';
  raise notice 'PASS 開始で開始日を含めて14日（期限＝開始日＋13日）になり、トライアル中になる';
end $$;

-- 2回目の開始：期限は延びず、started は false（既存の行を返す）
do $$
declare r record; before date := (select expires_on from public.trial_grants);
begin
  select * into r from public.start_trial();
  assert r.started = false, '2回目は始まらない';
  assert r.expires_on = before, '2回目は既存の期限を返す';
  assert (select expires_on from public.trial_grants) = before, '2回目で期限は変わらない';
  assert (select count(*) from public.trial_grants) = 1, '行は1つのまま';
  raise notice 'PASS 2回目の開始では期限が延びない（既存の期限を返す）';
end $$;

-- 他人（B）：A の行は見えず、B はトライアル中ではない
select set_config('request.jwt.claim.sub', :B, false);
do $$ begin
  assert (select count(*) from public.trial_grants) = 0, '他人の行は見えない';
  assert public.is_trial() = false, '始めていない B はトライアル中ではない';
  raise notice 'PASS 他人の行は見えず、始めていない利用者はトライアル中ではない';
end $$;

-- 表へ直接は書けない（始めていない B も、始めた A も）
do $$ begin
  begin insert into public.trial_grants (user_id) values ('bbbbbbbb-0000-0000-0000-000000000002'); assert false, '直接 insert できてはいけない'; exception when insufficient_privilege then null; end;
  begin update public.trial_grants set expires_on = '2099-12-31'; assert false, '更新できてはいけない'; exception when insufficient_privilege then null; end;
  begin delete from public.trial_grants; assert false, '削除できてはいけない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 始めていない利用者は表へ直接書けない（insert・update・delete）';
end $$;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  begin update public.trial_grants set expires_on = '2099-12-31'; assert false, '本人も延ばせない'; exception when insufficient_privilege then null; end;
  begin delete from public.trial_grants; assert false, '本人も消せない（消せると再開始できてしまう）'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 始めた本人も、延長・削除はできない';
end $$;
reset role;

-- 期限：当日（日本時間）までは有効、前日に切れていれば無効（行は残る）
update public.trial_grants set expires_on = (now() at time zone 'Asia/Tokyo')::date where user_id = :A;
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.is_trial() = true, '期限日の当日（日本時間）は有効（14日目）';
  raise notice 'PASS 期限日の当日（日本時間＝14日目）は有効';
end $$;
reset role;
update public.trial_grants set expires_on = (now() at time zone 'Asia/Tokyo')::date - 1 where user_id = :A;
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$
declare r record;
begin
  assert public.is_trial() = false, '期限日を過ぎたら無効（15日目）';
  assert (select count(*) from public.trial_grants) = 1, '期限切れでも記録は残る';
  -- 期限切れの後に開始しても、再開始・延長はされない
  select * into r from public.start_trial();
  assert r.started = false and r.expires_on = (now() at time zone 'Asia/Tokyo')::date - 1, '期限切れの後も再開始できない';
  assert public.is_trial() = false, '再開始を試みても無効のまま';
  raise notice 'PASS 期限日を過ぎると無効になり（記録は残る）、もう一度始めることもできない';
end $$;
reset role;

-- 運営者の延長（billing.md §6 の延長の SQL と同じ形）で有効に戻る
update public.trial_grants set expires_on = (now() at time zone 'Asia/Tokyo')::date + 6
 where user_id = (select id from auth.users where email = 'a@example.com');
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.is_trial() = true, '延長すれば有効に戻る';
  raise notice 'PASS 運営者が延長すれば有効に戻る';
end $$;
reset role;

-- 運営者の一覧：誰が・いつ始めて・いつまで・今有効か。API（authenticated・anon）からは読めない
do $$ begin
  assert (select email from public.trial_grants_admin) = 'a@example.com'
     and (select is_trial_now from public.trial_grants_admin) = true
     and (select started_at from public.trial_grants_admin) is not null, '運営者は一覧を見られる';
  raise notice 'PASS 運営者は SQL Editor で、誰が・いつ始めて・いつまで・今有効かを一覧で見られる';
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  begin perform 1 from public.trial_grants_admin; assert false, '利用者は一覧を読めてはいけない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 利用者（本人も）は運営者の一覧を読めない';
end $$;
reset role;
set role anon;
do $$ begin
  begin perform 1 from public.trial_grants; assert false, '匿名は表を読めてはいけない'; exception when insufficient_privilege then null; end;
  begin perform public.is_trial(); assert false, '匿名は判定を使えてはいけない'; exception when insufficient_privilege then null; end;
  begin perform public.start_trial(); assert false, '匿名は開始できてはいけない'; exception when insufficient_privilege then null; end;
  begin perform 1 from public.trial_grants_admin; assert false, '匿名は一覧を読めてはいけない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 匿名は表・開始・判定・一覧のどれも使えない';
end $$;
reset role;

-- 未ログイン（sub なし）の authenticated では始められない
set role authenticated;
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  begin perform public.start_trial(); assert false, '未ログインでは始められない'; exception when invalid_authorization_specification then null; end;
  raise notice 'PASS 利用者が特定できないときは始められない';
end $$;
reset role;

-- 運営者のリセット（billing.md §6 のリセットの SQL と同じ形）：行を消すと、もう一度始められる
delete from public.trial_grants where user_id = (select id from auth.users where email = 'a@example.com');
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$
declare r record;
begin
  assert public.is_trial() = false, 'リセット直後はトライアル中ではない';
  select * into r from public.start_trial();
  assert r.started = true and r.expires_on = (now() at time zone 'Asia/Tokyo')::date + 13, 'リセット後はもう一度始められる';
  raise notice 'PASS 運営者がリセット（行の削除）すると、もう一度始められる';
end $$;
reset role;

-- 退会で消える（B も始めてから退会）
set role authenticated;
select set_config('request.jwt.claim.sub', :B, false);
select * from public.start_trial();
reset role;
delete from auth.users where id = :B;
do $$ begin
  assert not exists (select 1 from public.trial_grants where user_id = 'bbbbbbbb-0000-0000-0000-000000000002'), '退会でトライアルの記録も消える';
  assert exists (select 1 from public.trial_grants where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'ほかの利用者の記録は残る';
  raise notice 'PASS 退会でトライアルの記録も消える（ほかの利用者の分は残る）';
end $$;

-- 何度流してもよい（マイグレーションの再実行で行・権限が変わらない）
update public.trial_grants set expires_on = '2030-01-31' where user_id = :A;
\ir ../migrations/20261215000000_trial_grant.sql
do $$ begin
  assert (select expires_on from public.trial_grants) = date '2030-01-31', '再実行で既存の記録は変わらない';
  raise notice 'PASS マイグレーションを再実行しても既存の記録は変わらない';
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$
declare r record;
begin
  assert public.is_trial() = true, '再実行後も判定は働く';
  select * into r from public.start_trial();
  assert r.started = false and r.expires_on = date '2030-01-31', '再実行後も2回目の開始で期限は変わらない';
  begin insert into public.trial_grants (user_id) values ('aaaaaaaa-0000-0000-0000-000000000003'); assert false, '再実行後も直接は書けない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 再実行後も本人は読むことと開始だけができる';
end $$;
reset role;
\echo ALL PASS
