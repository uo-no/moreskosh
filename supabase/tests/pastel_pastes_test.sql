-- PasteL の保存（キュー #831）の DB 検証：本人だけ・資格なしでも使える・匿名は不可・形の制約・記録の種類・退会で消える
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/*.sql（名前の順）→ 20261224000000_pastel_pastes.sql をもう一度 → このファイル。
-- 失敗はすべて例外で止まる。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
insert into auth.users (id, email)
  select ('aaaaaaaa-0000-0000-0000-00000000000' || n)::uuid, 'u' || n || '@example.com' from generate_series(1, 2) n;
-- 1＝FishGate の資格あり（モニター）、2＝資格なし
insert into public.monitor_grants (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001');

set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
insert into public.pastel_pastes (book, chapter, verse, verse_end, body, quotes) values
  ('LUK', 2, 1, 7, repeat('あ', 100), '[{"id":"PL-T3b-0001","status":"draft_unconfirmed","grade":"A"}]');
insert into public.pastel_pastes (book, chapter, body) values ('ISA', 53, '章全体');
insert into public.collected_items (kind, book, chapter, verse, citation, body) values ('pastel', 'LUK', 2, 1, 'PL-T3b-0001', '【未確認の下訳】…');
do $$
declare s text;
begin
  assert (select count(*) from public.pastel_pastes) = 2, '本人は読める';
  assert (select char_length(head) from public.pastel_pastes where book = 'LUK') = 60, '先頭の60字';
  update public.pastel_pastes set chapter = 3, verse = null, verse_end = null, quotes = '[]' where book = 'LUK';
  assert (select chapter from public.pastel_pastes where book = 'LUK') = 3, '箇所を直せる';
  raise notice 'PASS 本人は保存・読み出し・箇所の修正ができる';
  foreach s in array array[
    $q$insert into public.pastel_pastes (book, chapter, body) values ('LUK', 1, '')$q$,
    $q$insert into public.pastel_pastes (book, chapter, body) values ('LUK', 1, repeat('あ', 20001))$q$,
    $q$insert into public.pastel_pastes (book, chapter, body) values ('ルカ', 1, 'a')$q$,
    $q$insert into public.pastel_pastes (book, chapter, body) values ('LUK', 0, 'a')$q$,
    $q$insert into public.pastel_pastes (book, chapter, verse_end, body) values ('LUK', 1, 3, 'a')$q$,
    $q$insert into public.pastel_pastes (book, chapter, verse, verse_end, body) values ('LUK', 1, 3, 3, 'a')$q$,
    $q$insert into public.pastel_pastes (book, chapter, body, quotes) values ('LUK', 1, 'a', '{}')$q$,
    $q$insert into public.pastel_pastes (book, chapter, body, quotes) values ('LUK', 1, 'a', '["x"]')$q$,
    $q$insert into public.pastel_pastes (book, chapter, body, quotes) values ('LUK', 1, 'a', '[{"id":"PL-T0-0001","grade":"A"}]')$q$,
    $q$insert into public.pastel_pastes (book, chapter, body, quotes) values ('LUK', 1, 'a', '[{"id":"PL-T0-0001","status":"draft_unconfirmed","grade":"A","ja":"x"}]')$q$,
    $q$insert into public.collected_items (kind, book, chapter, verse, citation) values ('pastel', 'LUK', 2, 1, 'PL-T0-0001')$q$,
    $q$insert into public.collected_items (kind, book, chapter, verse, citation, body) values ('pastel', 'LUK', 2, 1, 'MRK 1:1', 'x')$q$,
    $q$insert into public.collected_items (kind, book, chapter, verse, body) values ('pastel', 'LUK', 2, 1, 'x')$q$] loop
    begin execute s; raise exception '通ってしまった：%', s using errcode = 'P0004'; exception when check_violation then null; end;
  end loop;
  raise notice 'PASS 形の合わない行は入らない';
  insert into public.collected_items (kind, book, chapter, verse, citation, body) values ('search', 'LUK', 2, 1, 'JHN 1:14', '検索');
  insert into public.collected_items (kind, book, chapter, verse, citation) values ('xref', 'LUK', 2, 1, 'JHN 1:14'), ('parallel', 'LUK', 2, 1, 'MRK 1:14');
  insert into public.collected_items (kind, book, chapter, verse) values ('passage', 'LUK', 2, 1);
  insert into public.collected_items (kind, book, chapter, verse, body) values ('memo', 'LUK', 2, 1, 'm');
  raise notice 'PASS ほかの種類の記録は、これまでどおり入る';
  assert (select count(*) from jsonb_array_elements(public.export_my_fishgate_records() -> 'collected') x where x ->> 'kind' = 'pastel') = 1, '記録の書き出し';
  raise notice 'PASS 記録した引用が、書き出しに入る';
end $$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000002', false);
do $$
declare k int;
begin
  assert (select count(*) from public.pastel_pastes) = 0, '他人の行は見えない';
  update public.pastel_pastes set body = 'z'; get diagnostics k = row_count; assert k = 0;
  delete from public.pastel_pastes; get diagnostics k = row_count; assert k = 0;
  begin insert into public.pastel_pastes (user_id, book, chapter, body) values ('aaaaaaaa-0000-0000-0000-000000000001', 'LUK', 1, 'a'); raise exception 'x' using errcode = 'P0004';
  exception when insufficient_privilege then null; end;
  raise notice 'PASS 他の利用者の行は、読めない・変えられない・消せない・作れない';
  insert into public.pastel_pastes (book, chapter, body) values ('JHN', 1, 'b');
  begin update public.pastel_pastes set user_id = 'aaaaaaaa-0000-0000-0000-000000000001'; raise exception 'x' using errcode = 'P0004';
  exception when insufficient_privilege then null; end;
  delete from public.pastel_pastes; get diagnostics k = row_count; assert k = 1, '自分の行は消せる';
  raise notice 'PASS FishGate の利用資格が無くても、保存と削除ができる';
  begin insert into public.collected_items (kind, book, chapter, verse, citation, body) values ('pastel', 'LUK', 2, 1, 'PL-T0-0001', 'x'); raise exception 'x' using errcode = 'P0004';
  exception when insufficient_privilege then null; end;
  raise notice 'PASS FishGate への記録は、利用資格が要る';
end $$;
reset role;

set role anon;
do $$ begin
  begin perform 1 from public.pastel_pastes; raise exception 'x' using errcode = 'P0004'; exception when insufficient_privilege then null; end;
  begin insert into public.pastel_pastes (book, chapter, body) values ('LUK', 1, 'a'); raise exception 'x' using errcode = 'P0004'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 匿名は読めない・書けない';
end $$;
reset role;

delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001';
do $$ begin
  assert (select count(*) from public.pastel_pastes) = 0, '退会で消える';
  raise notice 'PASS 利用者の削除で行も消える';
  raise notice 'ALL PASS';
end $$;
