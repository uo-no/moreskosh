-- /pdf の印刷上限なしの印（キュー #633）の DB 検証：自分の印だけ読める・自分で付けられない／外せない／書き換えられない・匿名は読めない・退会で消える
-- 実行：空の Postgres に stub-supabase.sql → 20261208000000_account_base.sql → 20261210000000_pdf_print_unlimited.sql → このファイル。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
insert into auth.users (id, email) values (:A, 'a@example.com'), (:B, 'b@example.com');
-- 運営者（SQL Editor）が A に印を付ける
insert into public.pdf_print_unlimited (user_id) select id from auth.users where email = 'a@example.com';

set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert (select count(*) from public.pdf_print_unlimited) = 1, '印のある利用者は自分の印を読める';
  raise notice 'PASS 印のある利用者は自分の印を読める';
end $$;
select set_config('request.jwt.claim.sub', :B, false);
do $$ begin
  assert (select count(*) from public.pdf_print_unlimited) = 0, '印のない利用者は何も読めない（他人の印も見えない）';
  raise notice 'PASS 印のない利用者は読めない・他人の印は見えない';
end $$;
do $$ begin
  begin insert into public.pdf_print_unlimited (user_id) values ('bbbbbbbb-0000-0000-0000-000000000002'); assert false, '自分で印を付けられてはいけない'; exception when insufficient_privilege then null; end;
  begin update public.pdf_print_unlimited set granted_at = now(); assert false, '更新できてはいけない'; exception when insufficient_privilege then null; end;
  begin delete from public.pdf_print_unlimited; assert false, '削除できてはいけない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 利用者は印を付けられない・更新できない・外せない';
end $$;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  begin delete from public.pdf_print_unlimited; assert false, '印のある本人も外せない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 印のある本人も自分で外せない';
end $$;
reset role;
set role anon;
do $$ begin
  begin perform 1 from public.pdf_print_unlimited; assert false, '匿名は読めてはいけない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 匿名は何も読めない';
end $$;
reset role;
delete from auth.users where id = :A;
do $$ begin
  assert not exists (select 1 from public.pdf_print_unlimited), '退会で印も消える';
  raise notice 'PASS 退会で印も消える';
end $$;
\echo ALL PASS
