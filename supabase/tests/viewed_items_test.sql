-- 枠2「見たもの」（キュー #590）の DB 検証：記録の形・200件の頭打ち・利用者ごとに独立・編集不可・枠1と別の表
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/20261208000000_account_base.sql → このファイル（docs/development/account-base.md「検証」）。
-- 失敗はすべて例外で止まる（psql -v ON_ERROR_STOP=1）。最後に「ALL PASS」を出す。
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''

insert into auth.users (id, email) values (:A, 'a@example.com'), (:B, 'b@example.com');

do $$
declare
  cols text;
begin
  -- 保存する欄は 日時・箇所・語（見出し語と Strong）・レーン だけ（本文・メモの欄は持てない）
  select string_agg(column_name, ',' order by column_name) into cols
    from information_schema.columns where table_schema = 'public' and table_name = 'viewed_items';
  assert cols = 'book,chapter,id,lane,lemma,strong,user_id,verse,viewed_at', '枠2の欄：' || cols;
  raise notice 'PASS 枠2の欄は日時・箇所・語（見出し語・Strong）・レーン・利用者・id だけ（本文・メモの欄なし）';
end $$;

-- ───── 利用者 B：先に3件（A の頭打ちが B に及ばないことの確認用） ─────
set role authenticated;
select set_config('request.jwt.claim.sub', :B, false);
insert into public.viewed_items (book, chapter, verse, lemma, strong, lane) values
  ('JHN', 1, 1, 'λόγος', 'G3056', 'dict'), ('JHN', 1, 2, 'θεός', 'G2316', 'text'), ('JHN', 1, 3, 'ζωή', 'G2222', 'dict');

-- ───── 利用者 A：ちょうど200件までは間引かれない → 201件目で最古が消える → 500件入れても200件 ─────
select set_config('request.jwt.claim.sub', :A, false);
do $$
declare ok boolean;
begin
  for i in 1..200 loop
    insert into public.viewed_items (viewed_at, book, chapter, verse, lemma, strong, lane)
    values (timestamptz '2026-12-01 00:00:00+00' + make_interval(secs => i), 'ROM', 1, 1 + (i % 30), 'λόγος', 'G3056', 'dict');
  end loop;
  assert (select count(*) from public.viewed_items) = 200, 'ちょうど200件までは間引かれない';
  assert (select count(*) from public.viewed_items where viewed_at = timestamptz '2026-12-01 00:00:01+00') = 1, '200件のとき最古はまだ残る';
  raise notice 'PASS 200件までは間引かれない';

  insert into public.viewed_items (viewed_at, book, chapter, verse, lemma, strong, lane)
  values (timestamptz '2026-12-01 00:00:00+00' + make_interval(secs => 201), 'ROM', 1, 1, 'ἀγάπη', 'G26', 'text');
  assert (select count(*) from public.viewed_items) = 200, '201件目で200件のまま';
  assert (select count(*) from public.viewed_items where viewed_at = timestamptz '2026-12-01 00:00:01+00') = 0, '最古の1件が消える';
  assert (select count(*) from public.viewed_items where lemma = 'ἀγάπη') = 1, '新しい1件は残る';
  raise notice 'PASS 201件目で最古の1件だけが消え、200件のまま';

  for i in 202..500 loop
    insert into public.viewed_items (viewed_at, book, chapter, verse, lemma, strong, lane)
    values (timestamptz '2026-12-01 00:00:00+00' + make_interval(secs => i), 'ROM', 2, 1 + (i % 20), 'νόμος', 'G3551', 'greek');
  end loop;
  assert (select count(*) from public.viewed_items) = 200, '500件入れても200件';
  assert (select min(viewed_at) from public.viewed_items) = timestamptz '2026-12-01 00:00:00+00' + make_interval(secs => 301), '残るのは新しい200件（301〜500）';
  assert (select max(viewed_at) from public.viewed_items) = timestamptz '2026-12-01 00:00:00+00' + make_interval(secs => 500), '最新は残る';
  raise notice 'PASS 500件入れても新しい200件だけが残る（頭打ち）';

  -- 編集はできない
  begin update public.viewed_items set lane = 'x'; ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '枠2は update できない';
  raise notice 'PASS 枠2は編集できない';

  -- 枠1・設定の表には何も入らない（別枠）
  assert (select count(*) from public.collected_items) = 0 and (select count(*) from public.user_settings) = 0, '枠1・設定は空のまま';
  raise notice 'PASS 枠2の記録は枠1（collected_items）・設定同期（user_settings）に入らない';
end $$;

-- ───── 他の利用者への影響なし ─────
select set_config('request.jwt.claim.sub', :B, false);
do $$
begin
  assert (select count(*) from public.viewed_items) = 3, 'B の3件は A の頭打ちで消えない';
  raise notice 'PASS 頭打ちは利用者ごと（他の利用者の分は消えない）';
end $$;
reset role;

do $$ begin raise notice 'ALL PASS'; end $$;
