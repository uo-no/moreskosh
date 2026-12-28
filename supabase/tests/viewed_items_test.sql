-- 閲覧履歴「見たもの」（キュー #590 → #934）の DB 検証：既存行のまとめ・上限なし・1項目1行・語の位置の区別・種類・識別子の形・本人だけ・資格・匿名・書き出し・削除・退会
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/*.sql（名前の順。20261229000000_viewed_items_all_time.sql の手前まで）→ このファイル。
--   20261229000000 は、前の形の行を入れた後に、このファイルの中で2回流す（流し直しても変わらないことの確認）。
-- 失敗はすべて例外で止まる。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
insert into auth.users (id, email)
  select ('aaaaaaaa-0000-0000-0000-00000000000' || n)::uuid, 'u' || n || '@example.com' from generate_series(1, 4) n;
-- 1・2＝資格あり（モニター）、3＝資格なし（前に見た行あり）、4＝資格あり（前の形の行だけ）
insert into public.monitor_grants (user_id) select ('aaaaaaaa-0000-0000-0000-00000000000' || n)::uuid from unnest(array[1, 2, 4]) n;

-- ───── 前の形の行 ─────
insert into public.viewed_items (user_id, viewed_at, book, chapter, verse, lemma, strong, lane) values
  ('aaaaaaaa-0000-0000-0000-000000000004', '2026-12-01', 'ROM', 1, 17, 'πίστις', 'G4102', 'read'),
  ('aaaaaaaa-0000-0000-0000-000000000004', '2026-12-03', 'ROM', 1, 17, 'πίστις', 'G4102', 'dict'),
  ('aaaaaaaa-0000-0000-0000-000000000004', '2026-12-02', 'ROM', 1, 17, 'πίστις', 'G4102', 'read'),
  ('aaaaaaaa-0000-0000-0000-000000000004', '2026-12-02', 'ROM', 1, 16, 'πιστεύω', 'G4100', 'read'),
  ('aaaaaaaa-0000-0000-0000-000000000004', '2026-12-04', 'ROM', 1, 16, 'πιστεύω', null, null),
  ('aaaaaaaa-0000-0000-0000-000000000004', '2026-12-05', 'ROM', 1, 16, 'πιστεύω', null, null),
  ('aaaaaaaa-0000-0000-0000-000000000003', '2026-12-01', 'ROM', 1, 17, 'πίστις', 'G4102', 'read');

\ir ../migrations/20261229000000_viewed_items_all_time.sql
create temp table snap as select * from public.viewed_items;
\ir ../migrations/20261229000000_viewed_items_all_time.sql

do $$
declare u4 uuid := 'aaaaaaaa-0000-0000-0000-000000000004'; cols text;
begin
  assert (select count(*) from public.viewed_items where user_id = u4) = 3, '4番の6行は3項目にまとまる';
  assert (select first_viewed_at = '2026-12-01' and viewed_at = '2026-12-03' and lane = 'dict' and kind = 'word' and pos is null and target is null
            from public.viewed_items where user_id = u4 and lemma = 'πίστις'), '最初と最後の日時を持ち、位置は推測しない';
  assert (select first_viewed_at = '2026-12-04' and viewed_at = '2026-12-05' from public.viewed_items where user_id = u4 and lemma = 'πιστεύω' and strong is null), 'Strong の無い行どうしもまとまる';
  assert (select count(*) from public.viewed_items where user_id = 'aaaaaaaa-0000-0000-0000-000000000003') = 1, '利用者をまたいでまとめない';
  raise notice 'PASS 既存の行は、書・章・節・見出し語・Strong ごとに1行にまとまる（出現位置は不明のまま）';
  assert not exists ((table public.viewed_items except table snap) union all (table snap except table public.viewed_items)), '流し直しで変わらない';
  raise notice 'PASS 流し直してもデータは変わらない';
  assert not exists (select 1 from pg_trigger where tgrelid = 'public.viewed_items'::regclass and not tgisinternal), 'トリガーは無い';
  select string_agg(column_name, ',' order by column_name) into cols from information_schema.columns where table_schema = 'public' and table_name = 'viewed_items';
  assert cols = 'book,chapter,first_viewed_at,id,kind,lane,lemma,pos,strong,target,user_id,verse,verse_end,viewed_at', '欄：' || cols;
  raise notice 'PASS 本文・訳文・辞書・メモの欄は無い';
end $$;

-- ───── 利用者 1 ─────
set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
do $$
declare ok boolean; s text; t0 timestamptz; id0 bigint;
begin
  -- 1500件見ても、最初の1件が残る
  for i in 0..14 loop
    perform public.record_viewed_items((select jsonb_agg(jsonb_build_object('kind', 'word', 'book', 'ROM', 'chapter', 1 + i, 'verse', 1 + n / 10, 'lemma', 'λόγος', 'strong', 'G3056', 'pos', 1 + n)) from generate_series(0, 99) n));
  end loop;
  assert (select count(*) from public.viewed_items) = 1500, '件数の上限なし';
  assert (select count(*) from public.viewed_items where chapter = 1 and verse = 1 and pos = 1) = 1, '最初に見たものが残る';
  raise notice 'PASS 201件を超えても（1500件）古い項目は消えない';
  delete from public.viewed_items;

  -- 1項目1行
  perform public.record_viewed_items('[{"kind":"word","book":"ROM","chapter":1,"verse":17,"lemma":"πίστις","strong":"G4102","pos":8}]');
  select viewed_at, id into t0, id0 from public.viewed_items;
  update public.viewed_items set viewed_at = '2026-01-01';
  for i in 1..5 loop
    perform public.record_viewed_items('[{"kind":"word","book":"ROM","chapter":1,"verse":17,"lemma":"πίστις","strong":"G4102","pos":8},{"kind":"word","book":"ROM","chapter":1,"verse":17,"lemma":"πίστις","strong":"G4102","pos":8}]');
  end loop;
  assert (select count(*) = 1 and min(id) = id0 and min(viewed_at) = now() and min(first_viewed_at) = t0 from public.viewed_items), '何度見ても1行で、最後に見た日時だけが進む';
  raise notice 'PASS 同じ項目は何度見ても1行（最後に見た日時だけが替わる）';

  -- 同じ節の同じ語の別の出現
  perform public.record_viewed_items('[{"kind":"word","book":"ROM","chapter":1,"verse":17,"lemma":"πίστις","strong":"G4102","pos":10}]');
  assert (select array_agg(pos order by pos) from public.viewed_items where lemma = 'πίστις') = array[8, 10], '出現ごとに別';
  raise notice 'PASS 同じ節の同じ見出し語でも、別の出現は別の項目';

  -- 種類
  perform public.record_viewed_items('[
    {"kind":"lxx_word","book":"DEU","chapter":3,"verse":1,"lemma":"ὁδός","pos":4,"target":"3:1"},
    {"kind":"lxx_word","book":"DEU","chapter":3,"verse":1,"pos":9,"target":"3:1"},
    {"kind":"variant","book":"ROM","chapter":1,"verse":16,"target":"0123456789abcd"},
    {"kind":"parallel","book":"DEU","chapter":3,"verse":1,"verse_end":2,"target":"NUM 21:33-34"},
    {"kind":"xref","book":"DEU","chapter":3,"verse":1,"target":"NUM 21:33-34"}]');
  assert (select count(*) from public.viewed_items where kind <> 'word') = 5, '七十人訳の語・本文の違い・並行箇所・相互参照';
  raise notice 'PASS 七十人訳の語・本文の違い・並行箇所・相互参照が残る（同じ行き先でも並行箇所と相互参照は別）';

  -- 決まった形の識別子だけ
  foreach s in array array[
    '{"kind":"memo","book":"ROM","chapter":1,"verse":1}',
    '{"kind":"word","book":"ROM","chapter":1,"verse":1,"lemma":"x","target":"本文"}',
    '{"kind":"lxx_word","book":"DEU","chapter":3,"verse":1,"pos":1}',
    '{"kind":"variant","book":"ROM","chapter":1,"verse":16,"target":"Χριστοῦ"}',
    '{"kind":"parallel","book":"DEU","chapter":3,"verse":1}',
    '{"kind":"xref","book":"DEU","chapter":3,"verse":1,"target":"民数記 21:33"}',
    '{"kind":"xref","book":"DEU","chapter":3,"verse":1,"lemma":"x","target":"NUM 21:33"}',
    '{"kind":"parallel","book":"DEU","chapter":3,"verse":2,"verse_end":1,"target":"NUM 21:33"}'] loop
    begin perform public.record_viewed_items(jsonb_build_array(s::jsonb)); raise exception '通ってしまった：%', s using errcode = 'P0004'; exception when check_violation then null; end;
  end loop;
  begin perform public.record_viewed_items((select jsonb_agg('{}'::jsonb) from generate_series(1, 101))); ok := false; exception when invalid_parameter_value then ok := true; end;
  assert ok, '1回100件まで';
  raise notice 'PASS 決まった形の識別子だけが入る（本文や自由な文は入らない）';

  -- 前の画面（この変更の前の account.js）からの記録：初めての語は入り、同じ語は重ならない
  insert into public.viewed_items (book, chapter, verse, lemma, strong, lane) values ('ROM', 1, 16, 'δύναμις', 'G1411', 'read');
  begin insert into public.viewed_items (book, chapter, verse, lemma, strong, lane) values ('ROM', 1, 16, 'δύναμις', 'G1411', 'dict'); ok := false; exception when unique_violation then ok := true; end;
  assert ok, '前の画面からでも重ならない';
  raise notice 'PASS 前の画面からの記録でも、同じ項目は重ならない';

  begin update public.viewed_items set lemma = 'x'; ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '日時のほかは書き換えられない';
  begin update public.viewed_items set first_viewed_at = now(); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '最初に見た日時は書き換えられない';
  raise notice 'PASS 書き換えられるのは「最後に見た日時」だけ';

  assert (select count(*) = 8 and count(*) filter (where v ->> 'kind' = 'parallel' and v ->> 'target' = 'NUM 21:33-34' and v ->> 'verse_end' = '2') = 1
             and count(*) filter (where v ? 'user_id') = 0 and count(*) filter (where v ? 'first_viewed_at' and v ? 'pos') = 8
            from jsonb_array_elements(public.export_my_fishgate_records() -> 'viewed') v), '書き出し';
  assert public.export_my_fishgate_records() ?& array['collected', 'prep_places', 'saved_lookups', 'prep_place_history'], 'ほかの書き出しは残る';
  raise notice 'PASS 書き出しに、足した欄まで入る';
end $$;

-- ───── 利用者 2：1番の行に触れない ─────
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000002', false);
do $$
declare n int; ok boolean;
begin
  assert (select count(*) from public.viewed_items) = 0, '他人の行は見えない';
  update public.viewed_items set viewed_at = now(); get diagnostics n = row_count; assert n = 0, '他人の行は変えられない';
  delete from public.viewed_items; get diagnostics n = row_count; assert n = 0, '他人の行は消せない';
  begin insert into public.viewed_items (user_id, book, chapter, verse, lemma) values ('aaaaaaaa-0000-0000-0000-000000000001', 'ROM', 1, 1, 'x'); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '他人の行は作れない';
  perform public.record_viewed_items('[{"kind":"word","book":"ROM","chapter":1,"verse":17,"lemma":"πίστις","strong":"G4102","pos":8}]');
  assert (select count(*) from public.viewed_items) = 1, '同じ項目でも利用者ごとに1行';
  raise notice 'PASS 他の利用者の行は読めない・変えられない・消せない・作れない';
end $$;

-- ───── 利用者 3：資格なし ─────
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000003', false);
do $$
declare n int; ok boolean;
begin
  assert (select count(*) from public.viewed_items) = 0, '資格が無ければ読めない';
  begin perform public.record_viewed_items('[{"kind":"word","book":"ROM","chapter":1,"verse":1,"lemma":"x","pos":1}]'); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '資格が無ければ残せない';
  delete from public.viewed_items; get diagnostics n = row_count; assert n = 0, '資格が無ければ消せない（記録と同じ）';
  assert jsonb_array_length(public.export_my_fishgate_records() -> 'viewed') = 1, '資格が無くても書き出せる';
  raise notice 'PASS 利用資格が無いと読み書き・削除ができない。書き出しはできる';
end $$;

reset role;
set role anon;
do $$
declare ok boolean;
begin
  begin perform 1 from public.viewed_items; ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '匿名は読めない';
  begin perform public.record_viewed_items('[]'); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '匿名は残せない';
  raise notice 'PASS 匿名は読めない・残せない';
end $$;
reset role;

-- ───── 履歴だけを消す（ほかの記録は残る） ─────
set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
insert into public.collected_items (kind, book, chapter, verse, body) values ('memo', 'ROM', 1, 16, 'メモ');
delete from public.viewed_items where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
reset role;
do $$ begin
  assert (select count(*) from public.viewed_items where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 0
     and (select count(*) from public.viewed_items where user_id = 'aaaaaaaa-0000-0000-0000-000000000002') = 1
     and (select count(*) from public.collected_items) = 1, '自分の履歴だけが消える';
  raise notice 'PASS 履歴だけを消せる（記録と、ほかの利用者の履歴は残る）';
end $$;

-- ───── 土台のマイグレーションを流し直しても、200件の上限は戻らない ─────
\ir ../migrations/20261208000000_account_base.sql
do $$ begin
  assert not exists (select 1 from pg_trigger where tgrelid = 'public.viewed_items'::regclass and not tgisinternal), '間引きのトリガーは戻らない';
  raise notice 'PASS 土台の SQL を流し直しても、古い履歴は間引かれない';
end $$;

delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000002';
do $$ begin
  assert not exists (select 1 from public.viewed_items where user_id = 'aaaaaaaa-0000-0000-0000-000000000002')
     and (select count(*) from public.viewed_items where user_id = 'aaaaaaaa-0000-0000-0000-000000000004') = 3, '退会で消える';
  raise notice 'PASS 退会で行も消える（ほかの利用者の行は残る）';
  raise notice 'ALL PASS';
end $$;
