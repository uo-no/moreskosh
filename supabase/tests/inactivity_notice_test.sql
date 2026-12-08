-- 3年無ログイン削除の予告（キュー #592）の DB 検証：予告の相手・送信の記録・使えば取り消し・削除の対象の一覧・利用者からは呼べない・削除はしない
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/20261208000000_account_base.sql → ../migrations/20261209000000_inactivity_notice.sql → このファイル。
-- 失敗はすべて例外で止まる（psql -v ON_ERROR_STOP=1）。最後に「ALL PASS」を出す。
\set ON_ERROR_STOP 1

-- A：3年と10日前（期限切れ）／B：3年前の20日後（あと20日で期限・予告の範囲）／C：3年前の60日後（範囲外）／D：昨日使った
insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.com'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@example.com'),
  ('cccccccc-0000-0000-0000-000000000003', 'c@example.com'),
  ('dddddddd-0000-0000-0000-000000000004', 'd@example.com');
update public.profiles set last_active_at = now() - interval '3 years' - interval '10 days' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
update public.profiles set last_active_at = now() - interval '3 years' + interval '20 days' where user_id = 'bbbbbbbb-0000-0000-0000-000000000002';
update public.profiles set last_active_at = now() - interval '3 years' + interval '60 days' where user_id = 'cccccccc-0000-0000-0000-000000000003';
update public.profiles set last_active_at = now() - interval '1 day' where user_id = 'dddddddd-0000-0000-0000-000000000004';
insert into public.collected_items (user_id, kind, book, chapter, verse, body) values ('aaaaaaaa-0000-0000-0000-000000000001', 'memo', 'ROM', 1, 1, 'A のメモ');

do $$
declare ids text;
begin
  select string_agg(email, ',' order by email) into ids from public.inactivity_notice_targets();
  assert ids = 'a@example.com,b@example.com', '予告の相手は期限まで30日以内（期限切れを含む）でまだ予告していない利用者：' || coalesce(ids, '');
  assert (select delete_after from public.inactivity_notice_targets() where email = 'b@example.com')
       = (select last_active_at + interval '3 years' from public.profiles where user_id = 'bbbbbbbb-0000-0000-0000-000000000002'), '削除予定日は最終利用の3年後';
  select string_agg(email, ',' order by email) into ids from public.inactivity_notice_targets(90);
  assert ids = 'a@example.com,b@example.com,c@example.com', '予告の日数を変えられる';
  raise notice 'PASS 予告の相手：期限まで30日以内でまだ予告していない利用者（最近使った人・範囲外は入らない）';
end $$;

do $$
declare n integer;
begin
  assert not exists (select 1 from public.inactivity_deletion_candidates()), '予告していない利用者は、期限切れでも削除の対象にならない';
  n := public.mark_inactivity_notice_sent(array['aaaaaaaa-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000002','dddddddd-0000-0000-0000-000000000004']::uuid[]);
  assert n = 2, '範囲外（D）は記録しない：' || n;
  assert (select inactivity_notice_sent_at from public.profiles where user_id = 'dddddddd-0000-0000-0000-000000000004') is null, 'D は記録しない';
  assert not exists (select 1 from public.inactivity_notice_targets()), '記録した相手には二重に送らない';
  assert public.mark_inactivity_notice_sent(array['aaaaaaaa-0000-0000-0000-000000000001']::uuid[]) = 0, '記録済みは上書きしない';
  assert not exists (select 1 from public.inactivity_deletion_candidates()), '予告から30日たつまでは削除の対象にならない';
  raise notice 'PASS 予告の記録：範囲内だけ・二重に送らない・予告直後は削除の対象にしない';
end $$;

-- 予告から31日たったことにする
update public.profiles set inactivity_notice_sent_at = now() - interval '31 days' where inactivity_notice_sent_at is not null;
do $$
declare ids text;
begin
  select string_agg(email, ',' order by email) into ids from public.inactivity_deletion_candidates();
  assert ids = 'a@example.com', '削除の対象：3年を過ぎ、予告から30日以上たった利用者だけ（B はまだ3年に達していない）：' || coalesce(ids, '');
  assert exists (select 1 from auth.users where email = 'a@example.com') and exists (select 1 from public.collected_items where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'), '一覧を出すだけで、利用者もデータも消さない';
  raise notice 'PASS 削除の対象の一覧：3年経過かつ予告から30日以上。一覧だけで削除はしない';
end $$;

-- ───── 予告の後に使えば取り消し（利用者 A として touch_last_active） ─────
set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select public.touch_last_active();
do $$
declare ok boolean;
begin
  begin perform public.inactivity_notice_targets(); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '利用者は予告の相手の一覧を呼べない';
  begin perform public.mark_inactivity_notice_sent(array[]::uuid[]); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '利用者は予告の記録を呼べない';
  begin perform public.inactivity_deletion_candidates(); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '利用者は削除の対象の一覧を呼べない';
  raise notice 'PASS 予告・削除の対象の関数は利用者からは呼べない（他人のメールアドレスは見えない）';
end $$;
reset role;
set role anon;
do $$
declare ok boolean;
begin
  begin perform public.inactivity_notice_targets(); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '匿名は呼べない';
  raise notice 'PASS 匿名も呼べない';
end $$;
reset role;

do $$ begin
  assert (select inactivity_notice_sent_at from public.profiles where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') is null, '使えば予告は取り消し';
  assert (select last_active_at from public.profiles where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') > now() - interval '1 minute', '最終利用日時が今になる';
  assert not exists (select 1 from public.inactivity_deletion_candidates() where email = 'a@example.com'), '使った利用者は削除の対象から外れる';
  assert not exists (select 1 from public.inactivity_notice_targets() where email = 'a@example.com'), '使った利用者は予告の相手からも外れる（3年先へ延びる）';
  raise notice 'PASS 予告の後に使えば取り消し・期限は3年先へ延びる';
end $$;

\echo ALL PASS
