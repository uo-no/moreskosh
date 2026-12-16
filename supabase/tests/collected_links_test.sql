-- FishGate で記録した箇所（キュー #685）の DB 検証：新しい種類（parallel・xref）の形の制約と、既存の行の形が変わらないこと
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/20261208000000_account_base.sql → ../migrations/20261216010000_collected_links.sql → このファイル。
-- 失敗はすべて例外で止まる（psql -v ON_ERROR_STOP=1）。最後に「ALL PASS」を出す。
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''

insert into auth.users (id, email) values (:A, 'a@example.com');
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);

-- 記録できる形
insert into public.collected_items (kind, book, chapter, verse, citation) values ('parallel', 'MAT', 27, 61, 'MRK 15:47');
insert into public.collected_items (kind, book, chapter, verse, citation) values ('xref', 'MAT', 27, 60, 'ISA 53:9');
insert into public.collected_items (kind, book, chapter, verse, citation) values ('xref', 'MAT', 27, 60, 'DEU 12:32-13:1');
-- 既存の形はそのまま
insert into public.collected_items (kind, book, chapter, verse, lemma, strong, sense_no, citation) values ('word_card', 'ROM', 1, 1, 'εὐαγγέλιον', 'G2098', '1', null);
insert into public.collected_items (kind, book, chapter, verse, body) values ('memo', 'ROM', 1, 1, '自分のメモ');

do $$
declare ok boolean;
begin
  assert (select count(*) from public.collected_items where kind in ('parallel', 'xref')) = 3, '記録した箇所が3件入る';
  raise notice 'PASS 記録した箇所（parallel・xref）を保存できる';

  begin insert into public.collected_items (kind, book, chapter, verse) values ('parallel', 'MAT', 27, 61); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '行き先の無い記録は入らない'; raise notice 'PASS 行き先（citation）の無い記録は入らない';

  begin insert into public.collected_items (kind, book, chapter, verse, citation, body) values ('xref', 'MAT', 27, 61, 'MRK 15:47', '本文のコピー'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '記録した箇所は本文を持てない'; raise notice 'PASS 記録した箇所は本文を持てない';

  begin insert into public.collected_items (kind, book, chapter, verse, citation, lemma) values ('xref', 'MAT', 27, 61, 'MRK 15:47', 'λόγος'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '記録した箇所は見出し語を持てない'; raise notice 'PASS 記録した箇所は見出し語を持てない';

  begin insert into public.collected_items (kind, book, chapter, verse, citation) values ('xref', 'MAT', 27, 61, repeat('X', 65)); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '長すぎる行き先は入らない'; raise notice 'PASS 長すぎる行き先は入らない';

  begin insert into public.collected_items (kind, book, chapter, verse, citation) values ('note', 'MAT', 27, 61, 'MRK 15:47'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '決まっていない種類は入らない'; raise notice 'PASS 決まっていない種類は入らない';

  begin insert into public.collected_items (kind, book, chapter, verse, lemma, body) values ('word_card', 'ROM', 1, 1, 'λόγος', '本文'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '語カードは従来どおり本文を持てない'; raise notice 'PASS 既存の形の制約（語カードは本文を持てない）はそのまま';

  begin insert into public.collected_items (kind, book, chapter, verse) values ('memo', 'ROM', 1, 1); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, 'メモは従来どおり本文が要る'; raise notice 'PASS 既存の形の制約（メモは本文が要る）はそのまま';
end $$;

reset role;
-- 移行は何度実行してもよい
\ir ../migrations/20261216010000_collected_links.sql
do $$ begin
  assert (select count(*) from public.collected_items) = 5, '再実行してもデータは変わらない';
  raise notice 'PASS 移行の再実行でデータは変わらない';
  raise notice 'ALL PASS';
end $$;
