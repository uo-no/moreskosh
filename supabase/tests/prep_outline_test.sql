-- アウトライン（キュー #960）の DB 検証：既存の行の不変・流し直し・形の制約・RLS・書き出し
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/*.sql（名前の順。20261230030000_prep_outline.sql の手前まで）→ このファイル。
--   失敗はすべて例外で止まる。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
\set a '''aaaaaaaa-0000-0000-0000-000000000001'''
\set b '''aaaaaaaa-0000-0000-0000-000000000002'''
insert into auth.users (id, email) values (:a, 'a@example.com'), (:b, 'b@example.com');
insert into public.monitor_grants (user_id) values (:a);
insert into public.prep_workspaces (user_id, id, proposition, last_path) values (:a, 'aaaaaaaaaa', '前の命題', '/prep/jhn/3-16-18'), (:b, 'bbbbbbbbbb', '終わった人の命題', null);
insert into public.prep_workspace_places (user_id, workspace_id, path, choice) values (:a, 'aaaaaaaaaa', '/prep/jhn/3-16-18', '{"3":{"off":["x"]}}');
create temp table was as select (select jsonb_agg(to_jsonb(w) order by id) from public.prep_workspaces w) w, (select jsonb_agg(to_jsonb(p)) from public.prep_workspace_places p) p;
\ir ../migrations/20261230030000_prep_outline.sql
do $$ begin
  assert (select w from was) = (select jsonb_agg(to_jsonb(w) - 'outline' order by id) from public.prep_workspaces w) and (select p from was) = (select jsonb_agg(to_jsonb(p)) from public.prep_workspace_places p), '元の行は不変';
  assert (select bool_and(outline is null) from public.prep_workspaces), '初めは null';
  raise notice 'PASS 既存の行は変わらない';
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', :a, false);
create function pg_temp.refused(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when check_violation or insufficient_privilege then return true; end $$;
do $$
declare j jsonb; v text;
begin
  insert into public.prep_workspaces (id, outline) values ('aaaaaaaaaa', '[{"t":"一つ目","v":["JHN.3.16"]},{"t":"","v":[]}]') on conflict (user_id, id) do update set outline = excluded.outline;
  assert (select proposition = '前の命題' and jsonb_array_length(outline) = 2 from public.prep_workspaces where id = 'aaaaaaaaaa'), '送った列だけを上書き';
  foreach v in array array['{}', '"x"', '[]', '[1,2,3,4,5,6,7,8,9,10,11]', '["' || repeat('a', 200000) || '"]'] loop
    assert pg_temp.refused(format('update public.prep_workspaces set outline = %L', v)), '形：' || left(v, 20);
  end loop;
  j := public.export_my_fishgate_records();
  assert j #>> '{prep_workspaces,0,outline,0,t}' = '一つ目' and j #>> '{prep_workspaces,0,proposition}' = '前の命題' and j #>> '{prep_workspaces,0,places,0,choice,3,off,0}' = 'x', '書き出し';
  assert j ?& array['collected', 'viewed', 'prep_places', 'saved_lookups', 'prep_place_history', 'place_drafts'], 'ほかの書き出しは残る';
  raise notice 'PASS 読み書き・形の制約・書き出し';
end $$;
select set_config('request.jwt.claim.sub', :b, false);
do $$ begin
  assert (select count(*) from public.prep_workspaces) = 0 and pg_temp.refused('insert into public.prep_workspaces (id, outline) values (''cccccccccc'', ''[1]'')'), '資格が無ければ使えない・他人の行は見えない';
  raise notice 'PASS 利用資格と本人だけの行';
end $$;
reset role;
\ir ../migrations/20261230030000_prep_outline.sql
do $$ begin
  assert (select outline #>> '{0,t}' from public.prep_workspaces where id = 'aaaaaaaaaa') = '一つ目' and (select count(*) from pg_constraint where conname like 'prep_workspaces_outline%') = 1, '流し直しても同じ';
  raise notice 'PASS 流し直し';
  raise notice 'ALL PASS';
end $$;
