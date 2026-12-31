-- ワークスペースの非表示（キュー #965）の DB 検証：既存の行の不変・流し直し・RLS・書き出し
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/*.sql（名前の順。20261231000000_prep_workspaces_hidden.sql の手前まで）→ このファイル。
--   失敗はすべて例外で止まる。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
\set a '''aaaaaaaa-0000-0000-0000-000000000001'''
\set b '''aaaaaaaa-0000-0000-0000-000000000002'''
insert into auth.users (id, email) values (:a, 'a@example.com'), (:b, 'b@example.com');
insert into public.monitor_grants (user_id) values (:a), (:b);
insert into public.prep_workspaces (user_id, id, proposition, last_path, pinned_at) values (:a, 'aaaaaaaaaa', '命題', '/prep/jhn/3-16-18', now()), (:b, 'bbbbbbbbbb', null, null, null);
create temp table was as select jsonb_agg(to_jsonb(w) order by id) w from public.prep_workspaces w;
\ir ../migrations/20261231000000_prep_workspaces_hidden.sql
\ir ../migrations/20261231000000_prep_workspaces_hidden.sql
do $$ begin
  assert (select w from was) = (select jsonb_agg(to_jsonb(w) - 'hidden_at' order by id) from public.prep_workspaces w), '元の行は不変';
  assert (select bool_and(hidden_at is null) from public.prep_workspaces), '初めは null';
  raise notice 'PASS 既存の行は変わらない・2回流せる';
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', :a, false);
do $$
declare j jsonb; n int;
begin
  update public.prep_workspaces set hidden_at = now() where id = 'aaaaaaaaaa';
  assert (select hidden_at is not null and pinned_at is not null and proposition = '命題' from public.prep_workspaces where id = 'aaaaaaaaaa'), '非表示にしても、ピン留めと命題は残る';
  update public.prep_workspaces set hidden_at = now() where id = 'bbbbbbbbbb';
  get diagnostics n = row_count;
  assert n = 0, '他人の行は変えられない';
  j := public.export_my_fishgate_records();
  assert j->'prep_workspaces'->0->>'hidden_at' is not null and j->'prep_workspaces'->0 ? 'outline', '書き出しに入る';
  update public.prep_workspaces set hidden_at = null where id = 'aaaaaaaaaa';
  assert (select hidden_at is null from public.prep_workspaces where id = 'aaaaaaaaaa'), '復元';
  raise notice 'PASS 本人だけが非表示・復元でき、書き出しに入る';
end $$;
reset role;
\echo ALL PASS
