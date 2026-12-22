-- FishGate の利用資格の RLS（キュー #745）の DB 検証：資格なしは読めない・書けない、4つの資格はどれも通常どおり、他人の行は資格があっても不可、
-- 無料面（highlights・user_settings）は変わらない、資格が切れても行は残り戻れば読める、書き出しは資格なしでも自分の分だけ、退会で消える
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/*.sql（名前の順）→ 20261222010000_fishgate_access_rls.sql をもう一度
--       → 20261208000000_account_base.sql をもう一度（流し直しても資格の条件が外れないこと）→ このファイル。最後に「ALL PASS」。
\set ON_ERROR_STOP 1

insert into auth.users (id, email)
  select ('aaaaaaaa-0000-0000-0000-00000000000' || n)::uuid, 'u' || n || '@example.com' from generate_series(1, 9) n;
-- 1 サブスク／2 トライアル／3 モニター／4 学生／5 資格なし（記録あり）／6 期限切れだけ／7 解約予約（期間内）／8 trialing／9 期限日が今日のモニター
insert into public.subscriptions (user_id, status, plan, current_period_end, cancel_at_period_end) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'active', 'monthly', now() + interval '10 days', false),
  ('aaaaaaaa-0000-0000-0000-000000000006', 'active', 'monthly', now() - interval '1 minute', false),
  ('aaaaaaaa-0000-0000-0000-000000000007', 'active', 'yearly', now() + interval '1 day', true),
  ('aaaaaaaa-0000-0000-0000-000000000008', 'trialing', 'monthly', null, false);
insert into public.trial_grants (user_id) values ('aaaaaaaa-0000-0000-0000-000000000002');
insert into public.trial_grants (user_id, expires_on) values ('aaaaaaaa-0000-0000-0000-000000000006', (now() at time zone 'Asia/Tokyo')::date - 1);
insert into public.monitor_grants (user_id) values ('aaaaaaaa-0000-0000-0000-000000000003');
insert into public.monitor_grants (user_id, expires_on) values
  ('aaaaaaaa-0000-0000-0000-000000000006', (now() at time zone 'Asia/Tokyo')::date - 1),
  ('aaaaaaaa-0000-0000-0000-000000000009', (now() at time zone 'Asia/Tokyo')::date);
insert into public.student_declarations (user_id, school, grade, graduation_ym) values
  ('aaaaaaaa-0000-0000-0000-000000000004', '神学校', '2年', date_trunc('month', now() at time zone 'Asia/Tokyo')::date),
  ('aaaaaaaa-0000-0000-0000-000000000006', '神学校', '4年', (date_trunc('month', now() at time zone 'Asia/Tokyo') - interval '1 month')::date);
-- 資格なし（5・6）が前に保存していた分
insert into public.collected_items (user_id, kind, book, chapter, verse, body)
  select ('aaaaaaaa-0000-0000-0000-00000000000' || n)::uuid, 'memo', 'ROM', 8, 1, 'memo' || n from unnest(array[5, 6]) n;
insert into public.viewed_items (user_id, book, chapter, verse, lemma) values ('aaaaaaaa-0000-0000-0000-000000000005', 'ROM', 8, 1, 'χάρις');
insert into public.prep_places (user_id, last_path) values ('aaaaaaaa-0000-0000-0000-000000000005', '/prep/rom/8'), ('aaaaaaaa-0000-0000-0000-000000000006', '/prep/rom/8');

set role authenticated;

-- 資格あり：どの種別でも、記録・見たもの・続きからの読み書きと削除ができる。他人の行には届かない
do $$
declare n int; k int; ok boolean; i uuid;
begin
  foreach n in array array[1, 2, 3, 4, 7, 8, 9] loop
    perform set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-00000000000' || n, false);
    assert public.has_fishgate_access(), 'user' || n || ' は資格あり';
    insert into public.collected_items (kind, book, chapter, verse, body) values ('memo', 'JHN', 1, 1, 'x') returning id into i;
    update public.collected_items set body = 'y' where id = i; get diagnostics k = row_count; assert k = 1, 'update';
    assert (select array_agg(body) from public.collected_items) = array['y'], '自分の行だけ読める';
    insert into public.viewed_items (book, chapter, verse) values ('JHN', 1, 1);
    assert (select count(*) from public.viewed_items) = 1, '見たものも自分の行だけ';
    insert into public.prep_places (last_path) values ('/prep/jhn/1');
    insert into public.prep_places (user_id, last_path) values (auth.uid(), '/prep/jhn/2') on conflict (user_id) do update set last_path = excluded.last_path;
    assert (select array_agg(last_path) from public.prep_places) = array['/prep/jhn/2'], '続きから';
    update public.collected_items set body = 'z' where user_id <> auth.uid(); get diagnostics k = row_count; assert k = 0, '他人の行は変えられない';
    delete from public.collected_items where user_id <> auth.uid(); get diagnostics k = row_count; assert k = 0, '他人の行は消せない';
    begin
      insert into public.collected_items (user_id, kind, book, chapter, verse, body) values ('aaaaaaaa-0000-0000-0000-000000000005', 'memo', 'JHN', 1, 1, 'x'); ok := false;
    exception when insufficient_privilege then ok := true; end;
    assert ok, '他人の行は作れない';
    delete from public.collected_items; get diagnostics k = row_count; assert k = 1, 'delete';
    delete from public.viewed_items; get diagnostics k = row_count; assert k = 1, 'delete viewed';
    delete from public.prep_places; get diagnostics k = row_count; assert k = 1, 'delete places';
    raise notice 'PASS user%：資格ありは通常どおり（他人の行は不可）', n;
  end loop;
end $$;

-- 資格なし（5＝何も無い、6＝4種とも期限切れ）
do $$
declare n int; k int; j jsonb; q text;
begin
  foreach n in array array[5, 6] loop
    perform set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-00000000000' || n, false);
    assert not public.has_fishgate_access(), '資格なし';
    assert (select count(*) from public.collected_items) = 0 and (select count(*) from public.viewed_items) = 0
       and (select count(*) from public.prep_places) = 0, '読み取りは返らない';
    foreach q in array array[
      $q$insert into public.collected_items (kind, book, chapter, verse, body) values ('memo', 'JHN', 1, 1, 'x')$q$,
      $q$insert into public.viewed_items (book, chapter, verse) values ('JHN', 1, 1)$q$,
      $q$insert into public.prep_places (user_id, last_path) values (auth.uid(), '/prep/jhn/1') on conflict (user_id) do update set last_path = excluded.last_path$q$
    ] loop
      begin
        execute q;
        raise exception 'insert が通った：%', q using errcode = 'P0004';
      exception when insufficient_privilege then null; end;
    end loop;
    update public.collected_items set body = 'z'; get diagnostics k = row_count; assert k = 0, 'update は届かない';
    update public.prep_places set last_path = null; get diagnostics k = row_count; assert k = 0, 'update は届かない（places）';
    delete from public.collected_items; get diagnostics k = row_count; assert k = 0, 'delete は届かない';
    delete from public.viewed_items; get diagnostics k = row_count; assert k = 0, 'delete は届かない（viewed）';
    delete from public.prep_places; get diagnostics k = row_count; assert k = 0, 'delete は届かない（places）';
    raise notice 'PASS user%：資格なしは読めない・作れない・変えられない・消せない', n;

    j := public.export_my_fishgate_records();
    assert jsonb_array_length(j -> 'collected') = 1 and j #>> '{collected,0,body}' = 'memo' || n, '書き出しは自分の分だけ';
    assert j #>> '{prep_places,last_path}' = '/prep/rom/8';
    assert not (j #> '{collected,0}') ? 'user_id', '余計な列は返さない';
    raise notice 'PASS user%：書き出しは資格なしでもでき、自分の分だけ', n;

    insert into public.highlights (book, chapter, verse, color) values ('JHN', 1, 1, 'yellow');
    update public.highlights set color = 'blue'; get diagnostics k = row_count; assert k = 1;
    assert (select count(*) from public.highlights) = 1;
    delete from public.highlights; get diagnostics k = row_count; assert k = 1;
    insert into public.user_settings (key, value) values ('t.x', '{}'); delete from public.user_settings;
    raise notice 'PASS user%：無料面のハイライト・設定は変わらない', n;
  end loop;
end $$;

-- 利用者は自分に資格を付けられない（課金・モニター・トライアルの表に書けない）
do $$
declare q text;
begin
  foreach q in array array[
    'insert into public.subscriptions (user_id, status) values (auth.uid(), ''active'')',
    'insert into public.monitor_grants (user_id) values (auth.uid())',
    'insert into public.trial_grants (user_id) values (auth.uid())'] loop
    begin execute q; raise exception '書けてしまった：%', q using errcode = 'P0004';
    exception when insufficient_privilege then null; end;
  end loop;
  raise notice 'PASS 課金・モニター・トライアルの表に利用者は書けない';
end $$;

-- トライアルを始めると、前の記録がそのまま戻る。切れるとまた読めない
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000005', false);
select * from public.start_trial();
do $$ begin
  assert (select body from public.collected_items) = 'memo5' and (select count(*) from public.viewed_items) = 1 and (select count(*) from public.prep_places) = 1;
  raise notice 'PASS 資格を得ると、残っていた記録が再び読める';
end $$;
reset role;
update public.trial_grants set expires_on = (now() at time zone 'Asia/Tokyo')::date - 1 where user_id = 'aaaaaaaa-0000-0000-0000-000000000005';
set role authenticated;
do $$ begin
  assert (select count(*) from public.collected_items) = 0; raise notice 'PASS 期限が過ぎると読めなくなる';
end $$;

-- 資格なしのまま退会できる
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000005', false);
select public.delete_my_account();

-- 未ログイン（authenticated で uid なし）と匿名
select set_config('request.jwt.claim.sub', '', false);
do $$ declare ok boolean; begin
  assert public.has_fishgate_access() is false, 'uid なしは false';
  begin perform public.export_my_fishgate_records(); ok := false; exception when others then ok := sqlerrm = 'not_signed_in'; end;
  assert ok, 'uid なしの書き出しは不可';
end $$;
reset role;
set role anon;
do $$ declare q text; begin
  foreach q in array array['select public.has_fishgate_access()', 'select public.export_my_fishgate_records()', 'select 1 from public.collected_items'] loop
    begin execute q; raise exception '匿名で通った：%', q using errcode = 'P0004'; exception when insufficient_privilege then null; end;
  end loop;
  raise notice 'PASS 匿名は判定・書き出し・表のどれも使えない';
end $$;
reset role;
do $$ begin
  assert not exists (select 1 from public.collected_items where body = 'memo5'), '退会で行も消える';
  assert exists (select 1 from public.collected_items where body = 'memo6'), '資格なしの行は消えていない';
  assert (select count(*) from pg_policies where schemaname = 'public' and policyname in ('collected_own', 'viewed_own_select', 'viewed_own_insert', 'viewed_own_delete', 'prep_places_own') and permissive = 'PERMISSIVE') = 5, '本人限定の方針が残っている';
  assert (select count(*) from pg_policies where schemaname = 'public' and policyname in ('collected_items_fishgate', 'viewed_items_fishgate', 'prep_places_fishgate') and permissive = 'RESTRICTIVE') = 3;
  raise notice 'PASS 退会で消える・資格なしの行は残る・本人限定の方針はそのまま';
  raise notice 'ALL PASS';
end $$;
