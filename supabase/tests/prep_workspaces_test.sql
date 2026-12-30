-- ワークスペース（キュー #958）の DB 検証：既存の箇所の移行・流し直し・形の制約・RLS・書き出し・退会
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/*.sql（名前の順。20261230020000_prep_workspaces.sql の手前まで）→ このファイル。
--   失敗はすべて例外で止まる。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
\set a '''aaaaaaaa-0000-0000-0000-000000000001'''
\set b '''aaaaaaaa-0000-0000-0000-000000000002'''
\set c '''aaaaaaaa-0000-0000-0000-000000000003'''
insert into auth.users (id, email) values (:a, 'a@example.com'), (:b, 'b@example.com'), (:c, 'c@example.com');
insert into public.monitor_grants (user_id) values (:a), (:b);
insert into public.prep_place_history (user_id, path, opened_at, pinned_at) values
  (:a, '/prep/deu/2-24-37', '2026-12-28T00:00:00Z', null), (:a, '/prep/rom/1', '2026-12-27T00:00:00Z', '2026-12-27T01:00:00Z'), (:b, '/prep/rom/1', '2026-12-20T00:00:00Z', null);
insert into public.place_drafts (user_id, book, chapter, verse_from, verse_to, proposition) values
  (:a, 'DEU', 2, 24, 37, '履歴にある命題'), (:a, 'ROM', 1, 1, 32, '章全体の命題'), (:a, 'JHN', 3, 16, 16, '命題だけの箇所'), (:a, 'JHN', 3, 1, 5, ' '), (:c, 'ROM', 1, 16, 17, '消した後');
insert into public.prep_places (user_id, cleared_at) values (:c, now() + interval '1 hour');
insert into public.collected_items (user_id, kind, book, chapter, verse, body, place_from, place_to) values (:a, 'memo', 'DEU', 2, 25, '前の記録', 24, 37);
create temp table was as select (select jsonb_agg(to_jsonb(h) order by path) from public.prep_place_history h) h, (select jsonb_agg(to_jsonb(d) order by book, chapter, verse_from) from public.place_drafts d) d, (select jsonb_agg(to_jsonb(c)) from public.collected_items c) c;
\ir ../migrations/20261230020000_prep_workspaces.sql
create temp table once as select jsonb_agg(to_jsonb(w) order by user_id, id) w from public.prep_workspaces w;
\ir ../migrations/20261230020000_prep_workspaces.sql

do $$
declare a uuid := 'aaaaaaaa-0000-0000-0000-000000000001';
begin
  assert (select count(*) from public.prep_workspaces where user_id = a) = 3, '履歴2件＋命題だけの1件';
  assert (select array_agg(path order by path) from public.prep_workspace_places where user_id = a) = array['/prep/deu/2-24-37', '/prep/jhn/3-16', '/prep/rom/1'], '箇所1つずつ';
  assert (select pinned_at = '2026-12-27T01:00:00Z' and opened_at = '2026-12-27T00:00:00Z' and proposition is null from public.prep_workspaces where user_id = a and last_path = '/prep/rom/1'), '時刻とピン留めを写す';
  assert (select proposition from public.prep_workspaces where user_id = a and last_path = '/prep/deu/2-24-37') = '履歴にある命題' and (select proposition from public.prep_workspaces where user_id = a and last_path = '/prep/jhn/3-16') = '命題だけの箇所', '命題を写す（章全体は画面が引き継ぐ）';
  assert (select count(*) from public.prep_workspaces where user_id = 'aaaaaaaa-0000-0000-0000-000000000003') = 0, '消した履歴は戻さない';
  assert (select h from was) = (select jsonb_agg(to_jsonb(h) order by path) from public.prep_place_history h) and (select d from was) = (select jsonb_agg(to_jsonb(d) order by book, chapter, verse_from) from public.place_drafts d), '元の行は不変';
  assert (select c from was) = (select jsonb_agg(to_jsonb(c) - 'workspace_id') from public.collected_items c) and (select bool_and(workspace_id is null) from public.collected_items), '記録は不変';
  assert (select w from once) = (select jsonb_agg(to_jsonb(w) order by user_id, id) from public.prep_workspaces w), '流し直しても同じ';
  raise notice 'PASS 移行（件数・時刻・ピン留め・元の行・流し直し）';
end $$;

-- まとめた後・新しく開いた後に流し直す
insert into public.prep_workspace_places (user_id, workspace_id, path) select user_id, id, '/prep/jhn/4' from public.prep_workspaces where user_id = :a and last_path = '/prep/deu/2-24-37';
insert into public.prep_place_history (user_id, path) values (:a, '/prep/jhn/4'), (:a, '/prep/jhn/5');
\ir ../migrations/20261230020000_prep_workspaces.sql
do $$ begin
  assert (select count(*) from public.prep_workspaces where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 4, '増えた履歴だけ足す（まとめてある箇所は足さない）';
  raise notice 'PASS 公開の後の流し直しは、足りない箇所だけを足す';
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', :a, false);
create function pg_temp.refused(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when check_violation or insufficient_privilege or foreign_key_violation then return true; end $$;
do $$
declare j jsonb;
begin
  insert into public.prep_workspaces (id, last_path) values ('abcdefghij', '/prep/deu/3');
  insert into public.prep_workspace_places (workspace_id, path) values ('abcdefghij', '/prep/deu/3'), ('abcdefghij', '/prep/luk/1-1-2-3');
  insert into public.prep_workspaces (id, proposition) values ('abcdefghij', '命題') on conflict (user_id, id) do update set proposition = excluded.proposition;
  insert into public.prep_workspace_places (workspace_id, path, choice) values ('abcdefghij', '/prep/deu/3', '{"3":{"off":["rec:1"]}}') on conflict (user_id, workspace_id, path) do update set choice = excluded.choice;
  assert (select proposition = '命題' and last_path = '/prep/deu/3' from public.prep_workspaces where id = 'abcdefghij'), '送った列だけを上書き';
  insert into public.collected_items (kind, book, chapter, verse, body, place_from, workspace_id) values ('memo', 'DEU', 3, 1, 'x', 1, 'abcdefghij');
  assert pg_temp.refused('insert into public.prep_workspaces (id) values (''ABC'')'), '番号の形';
  assert pg_temp.refused('insert into public.prep_workspaces (id, last_path) values (''aaaaaaaaaa'', ''https://x'')'), 'パスの形';
  assert pg_temp.refused('insert into public.prep_workspace_places (workspace_id, path) values (''zzzzzzzzzz'', ''/prep/rom/1'')'), '無いワークスペース';
  assert pg_temp.refused('insert into public.prep_workspace_places (workspace_id, path, choice) values (''abcdefghij'', ''/prep/rom/1'', ''[]'')'), '選択の形';
  assert pg_temp.refused('insert into public.collected_items (kind, book, chapter, verse, body, workspace_id) values (''memo'', ''DEU'', 3, 1, ''x'', ''?'')'), '記録の番号の形';
  j := public.export_my_fishgate_records();
  assert jsonb_array_length(j -> 'prep_workspaces') = 5 and exists (select 1 from jsonb_array_elements(j -> 'prep_workspaces') w where w ->> 'proposition' = '命題' and jsonb_array_length(w -> 'places') = 2), '書き出し';
  assert exists (select 1 from jsonb_array_elements(j -> 'collected') c where c ->> 'workspace_id' = 'abcdefghij' and c ->> 'place_from' = '1'), '記録の範囲とワークスペース';
  assert j ?& array['viewed', 'prep_places', 'saved_lookups', 'prep_place_history', 'place_drafts'], 'ほかの書き出しは残る';
  raise notice 'PASS 本人の読み書き・形の制約・書き出し';
end $$;
select set_config('request.jwt.claim.sub', :b, false);
do $$ begin
  assert (select count(*) from public.prep_workspaces) = 1 and (select count(*) from public.prep_workspace_places) = 1, '自分の行だけ';
  assert pg_temp.refused('insert into public.prep_workspaces (user_id, id) values (''aaaaaaaa-0000-0000-0000-000000000001'', ''bbbbbbbbbb'')'), '他人の行は作れない';
  raise notice 'PASS 他の利用者の行は見えない・作れない';
end $$;
reset role;
insert into public.prep_workspaces (user_id, id, proposition) values (:c, 'cccccccccc', '終わった人の命題');
set role authenticated;
select set_config('request.jwt.claim.sub', :c, false);
do $$ begin
  assert (select count(*) from public.prep_workspaces) = 0 and pg_temp.refused('insert into public.prep_workspaces (id) values (''dddddddddd'')'), '資格が無ければ使えない';
  assert public.export_my_fishgate_records() #>> '{prep_workspaces,0,proposition}' = '終わった人の命題', '資格が無くても書き出せる';
  raise notice 'PASS 利用資格';
end $$;
reset role;
do $$ begin
  assert not has_table_privilege('anon', 'public.prep_workspaces', 'select') and not has_table_privilege('anon', 'public.prep_workspace_places', 'select'), '匿名';
  delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001';
  assert (select count(*) from public.prep_workspaces where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 0 and (select count(*) from public.prep_workspace_places where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 0, '退会で消える';
  raise notice 'PASS 匿名・退会';
  raise notice 'ALL PASS';
end $$;
