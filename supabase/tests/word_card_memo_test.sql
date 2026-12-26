-- 語カードのメモ（キュー #876）の DB 検証：word_card が body を持てる・ほかの種類の形は変わらない
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/*.sql（名前の順）→ 20261226000000_word_card_memo.sql をもう一度 → このファイル。
-- 失敗はすべて例外で止まる。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
insert into auth.users (id, email) values ('aaaaaaaa-0000-0000-0000-000000000001', 'a@example.com');
insert into public.monitor_grants (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001');
set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);

insert into public.collected_items (kind, book, chapter, verse, lemma, strong) values ('word_card', 'MAT', 25, 1, 'τότε', 'G5119');
insert into public.collected_items (kind, book, chapter, verse, lemma, strong, body) values ('word_card', 'MAT', 25, 1, 'νυμφίος', 'G3566', '花婿');
insert into public.collected_items (kind, book, chapter, verse, lemma, body) values ('word_card', 'MAT', 25, 2, 'πέντε', repeat('あ', 20000));
update public.collected_items set body = '後から' where lemma = 'τότε';
update public.collected_items set body = null where lemma = 'νυμφίος';

create function pg_temp.refused(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when check_violation then return true; end $$;
do $$
declare head constant text := 'insert into public.collected_items (kind, book, chapter, verse, lemma, citation, body) values ';
begin
  assert (select body from public.collected_items where lemma = 'τότε') = '後から' and (select body is null from public.collected_items where lemma = 'νυμφίος');
  raise notice 'PASS 語カードは、メモなし・メモつき（20000字まで）・後から足す・消す、ができる';
  assert pg_temp.refused(head || $q$('word_card','MAT',25,1,'x',null,'')$q$), '空文字';
  assert pg_temp.refused(head || $q$('word_card','MAT',25,1,'x',null,repeat('あ',20001))$q$), '上限';
  assert pg_temp.refused(head || $q$('word_card','MAT',25,1,null,null,'x')$q$), '見出し語なし';
  raise notice 'PASS 空文字・20001字・見出し語の無い語カードは入らない';
  assert pg_temp.refused(head || $q$('memo','MAT',25,1,null,null,null)$q$), 'memo';
  assert pg_temp.refused(head || $q$('xref','MAT',25,1,null,'GEN 1:1','x')$q$), 'xref';
  assert pg_temp.refused(head || $q$('passage','MAT',25,1,null,null,'x')$q$), 'passage';
  assert pg_temp.refused(head || $q$('search','MAT',25,1,null,'GEN 1:1',repeat('x',201))$q$), 'search';
  assert pg_temp.refused(head || $q$('pastel','MAT',25,1,null,'x','x')$q$), 'pastel';
  insert into public.collected_items (kind, book, chapter, verse, citation) values ('xref', 'MAT', 25, 1, 'GEN 1:1');
  insert into public.collected_items (kind, book, chapter, verse, body) values ('memo', 'MAT', 25, 1, 'メモ');
  insert into public.collected_items (kind, book, chapter, verse) values ('passage', 'MAT', 25, 1);
  raise notice 'PASS ほかの種類の形は従来どおり';
  raise notice 'ALL PASS';
end $$;
reset role;
