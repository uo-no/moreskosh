-- 保存した探し方（キュー #752）の DB 検証：本人だけ・資格があるときだけ・匿名は不可・形の制約・書き出し・退会で消える
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/*.sql（名前の順）→ 20261222020000_saved_lookups.sql をもう一度 → このファイル。
-- 失敗はすべて例外で止まる。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
insert into auth.users (id, email)
  select ('aaaaaaaa-0000-0000-0000-00000000000' || n)::uuid, 'u' || n || '@example.com' from generate_series(1, 3) n;
-- 1・2＝資格あり（モニター）、3＝資格なし（前に保存した行あり）
insert into public.monitor_grants (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001'), ('aaaaaaaa-0000-0000-0000-000000000002');
insert into public.saved_lookups (user_id, id, name, q) values ('aaaaaaaa-0000-0000-0000-000000000003', 'q3', '前の分', '{"scope":"nt"}');

set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
-- PostgREST の upsert と同じ形
insert into public.saved_lookups (user_id, id, name, q, ord) values
  (auth.uid(), 'qa', 'A', '{"scope":"nt"}', 0), (auth.uid(), 'qb', '', '{"scope":"book"}', 1)
  on conflict (user_id, id) do update set name = excluded.name, q = excluded.q, ord = excluded.ord;
insert into public.saved_lookups (user_id, id, name, q, ord) values (auth.uid(), 'qa', 'A2', '{"scope":"nt"}', 2)
  on conflict (user_id, id) do update set name = excluded.name, q = excluded.q, ord = excluded.ord;
do $$
declare s text; j jsonb;
begin
  assert (select string_agg(id || ':' || name || ':' || ord, ',' order by ord) from public.saved_lookups) = 'qb::1,qa:A2:2', '上書き';
  raise notice 'PASS 本人は保存・上書きでき、同じ id は1行';
  foreach s in array array[
    $q$insert into public.saved_lookups (id, q) values ('Q-1', '{}')$q$,
    $q$insert into public.saved_lookups (id, q) values ('x1', '[]')$q$,
    $q$insert into public.saved_lookups (id, q, name) values ('x1', '{}', repeat('あ', 61))$q$,
    $q$insert into public.saved_lookups (id, q, ord) values ('x1', '{}', -1)$q$,
    $q$insert into public.saved_lookups (id, q) values ('x1', jsonb_build_object('a', repeat('x', 70000)))$q$] loop
    begin execute s; raise exception '通ってしまった：%', s using errcode = 'P0004'; exception when check_violation then null; end;
  end loop;
  raise notice 'PASS 形の合わない行は入らない';
  j := public.export_my_fishgate_records();
  assert jsonb_array_length(j -> 'saved_lookups') = 2 and j #>> '{saved_lookups,1,name}' = 'A2' and not (j #> '{saved_lookups,0}') ? 'user_id', '書き出し';
  assert j ?& array['collected', 'viewed', 'prep_places'], 'ほかの書き出しは残る';
  raise notice 'PASS 書き出しに、自分の分だけが並び順で入る';
end $$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000002', false);
do $$
declare k int;
begin
  assert (select count(*) from public.saved_lookups) = 0, '他人の行は見えない';
  update public.saved_lookups set name = 'z'; get diagnostics k = row_count; assert k = 0;
  delete from public.saved_lookups; get diagnostics k = row_count; assert k = 0;
  begin insert into public.saved_lookups (user_id, id, q) values ('aaaaaaaa-0000-0000-0000-000000000001', 'x1', '{}'); raise exception 'x' using errcode = 'P0004';
  exception when insufficient_privilege then null; end;
  insert into public.saved_lookups (id, q) values ('qa', '{}');
  delete from public.saved_lookups; get diagnostics k = row_count; assert k = 1, '自分の行だけ消える';
  raise notice 'PASS 他の利用者の行は、読めない・変えられない・消せない・作れない（同じ id でも別の行）';
end $$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000003', false);
do $$
declare k int;
begin
  assert (select count(*) from public.saved_lookups) = 0, '資格なしは読めない';
  delete from public.saved_lookups; get diagnostics k = row_count; assert k = 0;
  begin insert into public.saved_lookups (id, q) values ('x1', '{}'); raise exception 'x' using errcode = 'P0004'; exception when insufficient_privilege then null; end;
  assert public.export_my_fishgate_records() #>> '{saved_lookups,0,name}' = '前の分', '資格なしでも書き出せる';
  raise notice 'PASS 資格なしは読み書きできないが、行は残り、書き出しはできる';
end $$;
reset role;

set role anon;
do $$ begin
  begin perform 1 from public.saved_lookups; raise exception 'x' using errcode = 'P0004'; exception when insufficient_privilege then null; end;
  begin perform public.export_my_fishgate_records(); raise exception 'x' using errcode = 'P0004'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 匿名は読めない・書き出せない';
end $$;
reset role;

delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001';
do $$ begin
  assert (select count(*) from public.saved_lookups) = 1, '退会で消える';
  raise notice 'PASS 利用者の削除で行も消える';
  raise notice 'ALL PASS';
end $$;
