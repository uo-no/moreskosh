-- 記録の範囲（キュー #953）の DB 検証：列の追加だけで、既存の行・形の制約・RLS・書き出しの関数が変わらない
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/*.sql（名前の順。20261230010000_collected_place.sql の手前まで）→ このファイル。
--   このファイルが、前の形の行を作ってから移行を2回流す。失敗はすべて例外で止まる。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.com'), ('aaaaaaaa-0000-0000-0000-000000000002', 'b@example.com');
insert into public.monitor_grants (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001'), ('aaaaaaaa-0000-0000-0000-000000000002');
insert into public.collected_items (user_id, kind, book, chapter, verse, body) values ('aaaaaaaa-0000-0000-0000-000000000001', 'memo', 'ROM', 1, 3, '前の記録');
create temp table before_row as select to_jsonb(c) as j from public.collected_items c;
create temp table before_meta as
  select (select jsonb_agg(pg_get_constraintdef(oid) order by conname) from pg_constraint where conrelid = 'public.collected_items'::regclass) as cons,
         (select jsonb_agg(to_jsonb(p) order by policyname) from pg_policies p where tablename = 'collected_items') as pols,
         pg_get_functiondef('public.export_my_fishgate_records()'::regprocedure) as fn;
\ir ../migrations/20261230010000_collected_place.sql
\ir ../migrations/20261230010000_collected_place.sql

do $$ begin
  assert (select to_jsonb(c) - 'place_from' - 'place_to' from public.collected_items c) = (select j from before_row), '既存の行が変わった';
  assert (select place_from is null and place_to is null from public.collected_items), '既存の行は範囲不明のまま';
  assert (select pols from before_meta) = (select jsonb_agg(to_jsonb(p) order by policyname) from pg_policies p where tablename = 'collected_items'), 'RLS が変わった';
  assert (select fn from before_meta) = pg_get_functiondef('public.export_my_fishgate_records()'::regprocedure), '関数が変わった';
  assert (select cons from before_meta) <@ (select jsonb_agg(pg_get_constraintdef(oid)) from pg_constraint where conrelid = 'public.collected_items'::regclass), '前の制約が残っていない';
  assert (select count(*) from pg_constraint where conrelid = 'public.collected_items'::regclass) = (select jsonb_array_length(cons) + 2 from before_meta), '2回流しても制約は2つだけ増える';
  raise notice 'PASS 2回流しても、既存の行・制約・RLS・書き出しの関数は変わらない';
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
create function pg_temp.refused(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when check_violation then return true; end $$;
do $$
declare head constant text := 'insert into public.collected_items (kind, book, chapter, verse, body, place_from, place_to) values (''memo'', ''ROM'', 1, 3, ''x'', ';
begin
  insert into public.collected_items (kind, book, chapter, verse, body, place_from, place_to) values ('memo', 'ROM', 1, 3, '範囲', 1, 7), ('memo', 'ROM', 1, 3, '章全体', 1, null), ('memo', 'ROM', 1, 3, '1節だけ', 3, 3);
  insert into public.collected_items (kind, book, chapter, verse, body) values ('memo', 'ROM', 1, 3, '前の画面から');
  raise notice 'PASS 範囲・章全体・1節だけ・範囲なし（前の画面）を保存できる';
  assert pg_temp.refused(head || 'null, 7)'), '終わりだけ';
  assert pg_temp.refused(head || '7, 1)'), '逆順';
  assert pg_temp.refused(head || '0, 7)'), '0節';
  assert pg_temp.refused(head || '1, 201)'), '上限';
  raise notice 'PASS 終わりだけ・逆順・0節・201節は入らない';
end $$;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000002', false);
do $$ begin
  assert (select count(*) from public.collected_items) = 0, '他人の行が見える';
  raise notice 'PASS 他の利用者の行は読めない';
  raise notice 'ALL PASS';
end $$;
reset role;
