-- 開いた箇所の履歴とピン留め（キュー #930）の DB 検証：同じ箇所は1行・件数の上限なし・本人だけ・資格があるときだけ・匿名は不可・書き出し・退会で消える
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/*.sql（名前の順）→ 20261228000000_prep_place_history.sql をもう一度 → このファイル。
-- 失敗はすべて例外で止まる。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
insert into auth.users (id, email)
  select ('aaaaaaaa-0000-0000-0000-00000000000' || n)::uuid, 'u' || n || '@example.com' from generate_series(1, 3) n;
-- 1・2＝資格あり（モニター）、3＝資格なし（前に開いた行あり）
insert into public.monitor_grants (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001'), ('aaaaaaaa-0000-0000-0000-000000000002');
insert into public.prep_place_history (user_id, path) values ('aaaaaaaa-0000-0000-0000-000000000003', '/prep/rom/8');

set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
insert into public.prep_place_history (path, opened_at) values ('/prep/luk/1-1-2', '2026-12-01');
update public.prep_place_history set pinned_at = '2026-12-02' where path = '/prep/luk/1-1-2';
-- 開き直し：PostgREST の upsert と同じ形（送った列だけを上書きする）
insert into public.prep_place_history (user_id, path, opened_at) values (auth.uid(), '/prep/luk/1-1-2', '2026-12-03')
  on conflict (user_id, path) do update set user_id = excluded.user_id, path = excluded.path, opened_at = excluded.opened_at;
do $$
declare s text; j jsonb;
begin
  assert (select count(*) from public.prep_place_history) = 1, '同じ箇所は1行';
  assert (select opened_at = '2026-12-03' and pinned_at = '2026-12-02' from public.prep_place_history), '開き直してもピン留めは残る';
  raise notice 'PASS 同じ箇所は1行で、開き直すと時刻だけが替わる（ピン留めは残る）';
  insert into public.prep_place_history (path) select '/prep/psa/' || c || '-' || v from generate_series(1, 60) c, generate_series(1, 25) v;
  assert (select count(*) from public.prep_place_history) = 1501, '件数の上限なし';
  raise notice 'PASS 1500件を超えても入る';
  foreach s in array array['https://example.com/', '/prep/LUK/1', '/prep/luk', '/prep/luk/1-1-2-3-4', ''] loop
    begin insert into public.prep_place_history (path) values (s); raise exception '通ってしまった：%', s using errcode = 'P0004'; exception when check_violation then null; end;
  end loop;
  insert into public.prep_place_history (path) values ('/prep/1co/13-1-14-1');
  raise notice 'PASS 箇所のパスだけが入る（章またぎも）';
  j := public.export_my_fishgate_records();
  assert jsonb_array_length(j -> 'prep_place_history') = 1502 and not (j #> '{prep_place_history,0}') ? 'user_id', '書き出し';
  assert j ?& array['collected', 'viewed', 'prep_places', 'saved_lookups'], 'ほかの書き出しは残る';
  raise notice 'PASS 書き出しに、自分の分だけが入る';
  delete from public.prep_place_history where pinned_at is null;
  assert (select string_agg(path, ',') from public.prep_place_history) = '/prep/luk/1-1-2', 'ピン留め以外を消す';
  raise notice 'PASS ピン留め以外だけを消せる';
end $$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000002', false);
do $$
declare n int; ok boolean;
begin
  assert (select count(*) from public.prep_place_history) = 0, '他人の行は見えない';
  update public.prep_place_history set pinned_at = now(); get diagnostics n = row_count; assert n = 0, '他人の行は変えられない';
  delete from public.prep_place_history; get diagnostics n = row_count; assert n = 0, '他人の行は消せない';
  begin insert into public.prep_place_history (user_id, path) values ('aaaaaaaa-0000-0000-0000-000000000001', '/prep/rom/1'); ok := false;
  exception when insufficient_privilege then ok := true; end;
  assert ok, '他人の行は作れない';
  raise notice 'PASS 他の利用者の行は読めない・変えられない・消せない・作れない';
end $$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000003', false);
do $$
declare ok boolean;
begin
  assert (select count(*) from public.prep_place_history) = 0, '資格が無ければ読めない';
  begin insert into public.prep_place_history (path) values ('/prep/rom/1'); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '資格が無ければ書けない';
  assert jsonb_array_length(public.export_my_fishgate_records() -> 'prep_place_history') = 1, '資格が無くても書き出せる';
  raise notice 'PASS 利用資格が無いと読み書きできない。書き出しはできる';
end $$;

reset role;
set role anon;
do $$
declare ok boolean;
begin
  begin perform 1 from public.prep_place_history; ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '匿名は読めない'; raise notice 'PASS 匿名は読めない';
end $$;
reset role;

delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001';
do $$ begin
  assert (select count(*) from public.prep_place_history) = 1, '退会で消える'; raise notice 'PASS 退会で行も消える（ほかの利用者の行は残る）';
  raise notice 'ALL PASS';
end $$;
