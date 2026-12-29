-- 中心命題と書き出しの選択（キュー #935）の DB 検証：箇所ごとに1行・命題と選択を別々に保存・形と長さ・本人だけ・資格があるときだけ・匿名は不可・書き出し・退会で消える
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/*.sql（名前の順）→ 20261230000000_place_drafts.sql をもう一度 → このファイル。
-- 失敗はすべて例外で止まる。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
insert into auth.users (id, email)
  select ('aaaaaaaa-0000-0000-0000-00000000000' || n)::uuid, 'u' || n || '@example.com' from generate_series(1, 3) n;
-- 1・2＝資格あり（モニター）、3＝資格なし（前に書いた行あり）
insert into public.monitor_grants (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001'), ('aaaaaaaa-0000-0000-0000-000000000002');
insert into public.place_drafts (user_id, book, chapter, verse_from, verse_to, proposition) values ('aaaaaaaa-0000-0000-0000-000000000003', 'ROM', 1, 16, 17, '前に書いた命題');

set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
-- PostgREST の upsert と同じ形（送った列だけを上書きする）
insert into public.place_drafts (user_id, book, chapter, verse_from, verse_to, proposition) values (auth.uid(), 'DEU', 3, 1, 5, '命題 A');
insert into public.place_drafts (user_id, book, chapter, verse_from, verse_to, choice) values (auth.uid(), 'DEU', 3, 1, 5, '{"tr":["tr:JA1955"],"off":["rec:1"]}')
  on conflict (user_id, book, chapter, verse_from, verse_to) do update set user_id = excluded.user_id, choice = excluded.choice;
do $$
declare s text; j jsonb; n int;
begin
  assert (select proposition = '命題 A' and choice -> 'off' = '["rec:1"]' from public.place_drafts), '命題と選択は別々に保存できる';
  insert into public.place_drafts (user_id, book, chapter, verse_from, verse_to, proposition) values (auth.uid(), 'DEU', 3, 1, 5, '')
    on conflict (user_id, book, chapter, verse_from, verse_to) do update set proposition = excluded.proposition;
  assert (select count(*) = 1 and bool_and(proposition = '' and choice -> 'off' = '["rec:1"]') from public.place_drafts), '空の命題も保存でき、選択は残る';
  raise notice 'PASS 箇所ごとに1行で、命題と選択を別々に保存できる（命題は空でもよい）';
  insert into public.place_drafts (book, chapter, verse_from, verse_to, proposition) values ('DEU', 3, 1, 6, '別の範囲'), ('DEU', 3, 2, 5, '別の範囲2');
  assert (select count(*) from public.place_drafts) = 3, '範囲が違えば別の行';
  raise notice 'PASS 範囲が違えば別の命題';
  foreach s in array array['[]', '"x"', 'null', '{"body":["x"]}', '{"on":"x"}', '{"tr":{}}', jsonb_build_object('on', jsonb_build_array(repeat('x', 400001)))::text] loop
    begin update public.place_drafts set choice = s::jsonb where verse_to = 6; raise exception '通ってしまった：%', left(s, 40) using errcode = 'P0004'; exception when check_violation then null; end;
  end loop;
  begin update public.place_drafts set proposition = repeat('あ', 2001); raise exception '通ってしまった' using errcode = 'P0004'; exception when check_violation then null; end;
  begin insert into public.place_drafts (book, chapter, verse_from, verse_to) values ('DEU', 3, 5, 1); raise exception '通ってしまった' using errcode = 'P0004'; exception when check_violation then null; end;
  begin insert into public.place_drafts (book, chapter, verse_from, verse_to) values ('deu', 3, 1, 5); raise exception '通ってしまった' using errcode = 'P0004'; exception when check_violation then null; end;
  update public.place_drafts set proposition = repeat('あ', 2000) where verse_to = 6;
  raise notice 'PASS 決めた形・長さだけが入る';
  j := public.export_my_fishgate_records();
  assert jsonb_array_length(j -> 'place_drafts') = 3 and not (j #> '{place_drafts,0}') ? 'user_id', '書き出し';
  assert j ?& array['collected', 'viewed', 'prep_places', 'saved_lookups', 'prep_place_history'], 'ほかの書き出しは残る';
  raise notice 'PASS 書き出しに、自分の分だけが入る';
end $$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000002', false);
do $$
declare n int; ok boolean;
begin
  assert (select count(*) from public.place_drafts) = 0, '他人の行は見えない';
  update public.place_drafts set proposition = 'x'; get diagnostics n = row_count; assert n = 0, '他人の行は変えられない';
  delete from public.place_drafts; get diagnostics n = row_count; assert n = 0, '他人の行は消せない';
  begin insert into public.place_drafts (user_id, book, chapter, verse_from, verse_to) values ('aaaaaaaa-0000-0000-0000-000000000001', 'ROM', 1, 1, 1); ok := false;
  exception when insufficient_privilege then ok := true; end;
  assert ok, '他人の行は作れない';
  raise notice 'PASS 他の利用者の行は読めない・変えられない・消せない・作れない';
end $$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000003', false);
do $$
declare ok boolean;
begin
  assert (select count(*) from public.place_drafts) = 0, '資格が無ければ読めない';
  begin insert into public.place_drafts (book, chapter, verse_from, verse_to) values ('ROM', 1, 1, 1); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '資格が無ければ書けない';
  assert public.export_my_fishgate_records() #>> '{place_drafts,0,proposition}' = '前に書いた命題', '資格が無くても書き出せる';
  raise notice 'PASS 利用資格が無いと読み書きできない。書き出しはできる';
end $$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
delete from public.place_drafts where user_id = auth.uid();
do $$ begin
  assert (select count(*) from public.place_drafts) = 0, '自分の分をまとめて消せる';
  raise notice 'PASS 自分の分をまとめて消せる';
end $$;
reset role;
do $$ begin assert (select count(*) from public.place_drafts) = 1, '他の利用者の行は残る'; end $$;
set role anon;
do $$
declare ok boolean;
begin
  begin perform 1 from public.place_drafts; ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '匿名は読めない'; raise notice 'PASS 匿名は読めない';
end $$;
reset role;

delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000003';
do $$ begin
  assert (select count(*) from public.place_drafts) = 0, '退会で消える';
  raise notice 'PASS 退会で行も消える';
  raise notice 'ALL PASS';
end $$;
