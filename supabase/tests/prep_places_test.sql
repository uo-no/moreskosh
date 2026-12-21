-- 続きから・最近の備え（キュー #740）の DB 検証：1人1行・最大5件・利用者ごとの分離（RLS）・匿名は不可
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/20261208000000_account_base.sql → ../migrations/20261222000000_prep_places.sql（2回）→ このファイル。
-- 失敗はすべて例外で止まる（psql -v ON_ERROR_STOP=1）。最後に「ALL PASS」を出す。
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''

insert into auth.users (id, email) values (:A, 'a@example.com'), (:B, 'b@example.com');
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);

insert into public.prep_places (last_path, last_at, recent) values ('/prep/luk/1-1-2', now(), '[{"path":"/prep/rom/8","at":1}]');
-- 上書き（PostgREST の upsert と同じ形）
insert into public.prep_places (user_id, last_path, last_at) values (:A, '/prep/jhn/3-16', now())
  on conflict (user_id) do update set last_path = excluded.last_path, last_at = excluded.last_at;

do $$
declare ok boolean;
begin
  assert (select count(*) from public.prep_places) = 1, '1人1行';
  assert (select last_path from public.prep_places) = '/prep/jhn/3-16', '上書き';
  raise notice 'PASS 1人1行で、開くたびに上書きできる';

  begin update public.prep_places set recent = '[1,2,3,4,5,6]'; ok := false; exception when check_violation then ok := true; end;
  assert ok, '6件は入らない'; raise notice 'PASS 最近の備えは5件まで';
  begin update public.prep_places set recent = '{"a":1}'; ok := false; exception when check_violation then ok := true; end;
  assert ok, '配列だけ'; raise notice 'PASS recent は配列だけ';
  begin update public.prep_places set last_path = 'https://example.com/'; ok := false; exception when check_violation then ok := true; end;
  assert ok, '箇所のパスだけ'; raise notice 'PASS last_path は箇所のパスだけ';
  update public.prep_places set last_path = '/prep/1co/13-1-14-1';
  raise notice 'PASS 章またぎのパスも入る';
end $$;

select set_config('request.jwt.claim.sub', :B, false);
do $$
declare n int; ok boolean;
begin
  assert (select count(*) from public.prep_places) = 0, '他人の行は見えない'; raise notice 'PASS 他の利用者の行は読めない';
  update public.prep_places set last_path = null; get diagnostics n = row_count; assert n = 0, '他人の行は変えられない';
  delete from public.prep_places; get diagnostics n = row_count; assert n = 0, '他人の行は消せない';
  raise notice 'PASS 他の利用者の行は変えられない・消せない';
  begin insert into public.prep_places (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001'); ok := false;
  exception when insufficient_privilege or unique_violation then ok := true; end;
  assert ok, '他人の行は作れない'; raise notice 'PASS 他の利用者の行は作れない';
end $$;

select set_config('request.jwt.claim.sub', :A, false);
do $$
declare n int;
begin
  delete from public.prep_places; get diagnostics n = row_count; assert n = 1, '本人は消せる'; raise notice 'PASS 本人は消せる';
end $$;

reset role;
set role anon;
do $$
declare ok boolean;
begin
  begin perform 1 from public.prep_places; ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '匿名は読めない'; raise notice 'PASS 匿名は読めない';
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
insert into public.prep_places (last_path) values ('/prep/luk/1');
reset role;
delete from auth.users where id = :A;
do $$ begin
  assert (select count(*) from public.prep_places) = 0, '退会で消える'; raise notice 'PASS 利用者の削除で行も消える';
  raise notice 'ALL PASS';
end $$;
