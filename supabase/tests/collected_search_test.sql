-- Greekn 連動（キュー #695）の DB 検証：記録の種類 search（検索結果のヒットから記録した箇所）の形の制約と、既存の行の形が変わらないこと
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/20261208000000_account_base.sql → ../migrations/20261216010000_collected_links.sql
--       → ../migrations/20261216020000_highlights.sql → ../migrations/20261216040000_collected_search.sql → このファイル。
-- 失敗はすべて例外で止まる（psql -v ON_ERROR_STOP=1）。最後に「ALL PASS」を出す。
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''

insert into auth.users (id, email) values (:A, 'a@example.com'), (:B, 'b@example.com');
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);

-- 記録できる形（起点＝元の箇所の節、行き先＝ヒットの節、要約）
insert into public.collected_items (kind, book, chapter, verse, citation, body) values ('search', 'JHN', 1, 1, 'JHN 1:14', '検索「λόγος」');
insert into public.collected_items (kind, book, chapter, verse, citation, body) values ('search', 'JHN', 1, 14, 'JHN 1:14', '検索「λόγος」（絞り込みあり）');
-- 既存の形はそのまま
insert into public.collected_items (kind, book, chapter, verse, lemma, strong, sense_no, citation) values ('word_card', 'JHN', 1, 1, 'λόγος', 'G3056', null, null);
insert into public.collected_items (kind, book, chapter, verse, body) values ('memo', 'JHN', 1, 1, '自分のメモ');
insert into public.collected_items (kind, book, chapter, verse, citation) values ('xref', 'JHN', 1, 1, 'GEN 1:1');
insert into public.collected_items (kind, book, chapter, verse) values ('passage', 'JHN', 1, 3);

do $$
declare ok boolean;
begin
  assert (select count(*) from public.collected_items where kind = 'search') = 2, '検索から記録した箇所が2件入る';
  raise notice 'PASS 検索から記録した箇所（search）を保存できる';

  begin insert into public.collected_items (kind, book, chapter, verse, citation) values ('search', 'JHN', 1, 1, 'JHN 1:14'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '要約の無い記録は入らない'; raise notice 'PASS 要約（body）の無い記録は入らない';

  begin insert into public.collected_items (kind, book, chapter, verse, body) values ('search', 'JHN', 1, 1, '検索「λόγος」'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '行き先の無い記録は入らない'; raise notice 'PASS 行き先（citation）の無い記録は入らない';

  begin insert into public.collected_items (kind, book, chapter, verse, citation, body) values ('search', 'JHN', 1, 1, 'JHN 1:14', repeat('あ', 201)); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '長すぎる要約は入らない'; raise notice 'PASS 長すぎる要約（201字）は入らない';

  begin insert into public.collected_items (kind, book, chapter, verse, citation, body) values ('search', 'JHN', 1, 1, 'JHN 1:14', ''); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '空の要約は入らない'; raise notice 'PASS 空の要約は入らない';

  begin insert into public.collected_items (kind, book, chapter, verse, citation, body, lemma) values ('search', 'JHN', 1, 1, 'JHN 1:14', '検索「λόγος」', 'λόγος'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '見出し語は持てない'; raise notice 'PASS 検索から記録した箇所は見出し語を持てない';

  begin insert into public.collected_items (kind, book, chapter, verse, citation, body) values ('search', 'JHN', 1, 1, repeat('X', 65), '検索'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '長すぎる行き先は入らない'; raise notice 'PASS 長すぎる行き先は入らない';

  begin insert into public.collected_items (kind, book, chapter, verse, citation, body) values ('xref', 'JHN', 1, 1, 'GEN 1:1', '本文'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '相互参照は従来どおり本文を持てない'; raise notice 'PASS 既存の形（相互参照は本文を持てない）はそのまま';

  begin insert into public.collected_items (kind, book, chapter, verse, citation) values ('passage', 'JHN', 1, 1, 'JHN 1:14'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '記録した節は従来どおり表記を持てない'; raise notice 'PASS 既存の形（記録した節は表記を持てない）はそのまま';
end $$;

-- 他の利用者からは見えない（RLS は既存の collected_own のまま）
select set_config('request.jwt.claim.sub', :B, false);
do $$ begin
  assert (select count(*) from public.collected_items) = 0, '他人の記録は見えない';
  raise notice 'PASS 他人の検索の記録は見えない（RLS）';
end $$;

reset role;
-- 移行は何度実行してもよい
\ir ../migrations/20261216040000_collected_search.sql
do $$ begin
  assert (select count(*) from public.collected_items) = 6, '再実行してもデータは変わらない';
  raise notice 'PASS 移行の再実行でデータは変わらない';
  raise notice 'ALL PASS';
end $$;
