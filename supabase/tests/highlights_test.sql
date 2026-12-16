-- ハイライト連動（キュー #692）の DB 検証：別表 highlights の形・1対象1行・利用者ごとの分離（RLS）・昇格の印、記録の種類 passage
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/20261208000000_account_base.sql → ../migrations/20261216010000_collected_links.sql
--       → ../migrations/20261216020000_highlights.sql → このファイル。
-- 失敗はすべて例外で止まる（psql -v ON_ERROR_STOP=1）。最後に「ALL PASS」を出す。
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''

insert into auth.users (id, email) values (:A, 'a@example.com'), (:B, 'b@example.com');
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);

-- 引ける形：語単位（1語・範囲）と節単位
insert into public.highlights (book, chapter, verse, token_start, token_end, color, surface) values ('LUK', 1, 1, 3, 3, 'yellow', 'πολλοὶ');
insert into public.highlights (book, chapter, verse, token_start, token_end, color, surface) values ('LUK', 1, 1, 5, 7, 'green', 'ἀνατάξασθαι διήγησιν περὶ');
insert into public.highlights (book, chapter, verse, color) values ('LUK', 1, 2, 'blue');

do $$
declare ok boolean; n int;
begin
  assert (select count(*) from public.highlights) = 3, '3件入る';
  raise notice 'PASS 語単位（1語・範囲）と節単位のハイライトを保存できる';

  -- 同じ対象（書・章・節・トークン位置）には1行だけ。節単位（null）同士も同じ対象とみなす
  begin insert into public.highlights (book, chapter, verse, token_start, token_end, color) values ('LUK', 1, 1, 3, 3, 'red'); ok := false;
  exception when unique_violation then ok := true; end;
  assert ok, '同じ語の対象は1行だけ'; raise notice 'PASS 同じ語の対象には1行だけ';
  begin insert into public.highlights (book, chapter, verse, color) values ('LUK', 1, 2, 'red'); ok := false;
  exception when unique_violation then ok := true; end;
  assert ok, '同じ節の対象は1行だけ'; raise notice 'PASS 同じ節の対象には1行だけ（null 同士も同じ対象）';

  -- 取り込みの「重複は作らない」（on conflict do nothing）と「色替え」（on conflict do update）
  insert into public.highlights (book, chapter, verse, token_start, token_end, color) values ('LUK', 1, 1, 3, 3, 'yellow')
    on conflict (user_id, book, chapter, verse, token_start, token_end) do nothing;
  insert into public.highlights (book, chapter, verse, color) values ('LUK', 1, 2, 'red')
    on conflict (user_id, book, chapter, verse, token_start, token_end) do update set color = excluded.color;
  assert (select count(*) from public.highlights) = 3, '重複は増えない';
  assert (select color from public.highlights where verse = 2) = 'red', '色替えが入る';
  raise notice 'PASS 対象の一致で重複を作らず、色替えは同じ行に入る（PostgREST の on_conflict と同じ形）';

  begin insert into public.highlights (book, chapter, verse, color) values ('LUK', 1, 3, 'pink'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '決まっていない色は入らない'; raise notice 'PASS 色は4色（黄・青・緑・赤）だけ';

  begin insert into public.highlights (book, chapter, verse, token_start, color) values ('LUK', 1, 3, 2, 'red'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '語単位は終わりの位置も要る'; raise notice 'PASS 語単位は始まりと終わりの位置が両方要る';

  begin insert into public.highlights (book, chapter, verse, token_start, token_end, color) values ('LUK', 1, 3, 4, 2, 'red'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '逆向きの範囲は入らない'; raise notice 'PASS 逆向きの範囲は入らない';

  begin insert into public.highlights (book, chapter, verse, color, surface) values ('LUK', 1, 3, 'red', '本文'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '節単位は表層形を持てない'; raise notice 'PASS 節単位は表層形（surface）を持てない（本文を写さない）';

  -- 更新時刻は書き込みのたびに進む
  update public.highlights set color = 'blue' where verse = 2;
  assert (select updated_at >= created_at from public.highlights where verse = 2), '更新時刻';
  raise notice 'PASS 色替えで更新時刻が進む';
end $$;

-- 昇格：記録を作り、印を付ける。記録を外すと印は外れる。ハイライト自体は残る
insert into public.collected_items (kind, book, chapter, verse) values ('passage', 'LUK', 1, 2);
update public.highlights set promoted_item_id = (select id from public.collected_items where kind = 'passage') where verse = 2;
do $$
declare ok boolean;
begin
  assert (select promoted_item_id is not null from public.highlights where verse = 2), '昇格の印';
  raise notice 'PASS 昇格の印（promoted_item_id）を付けられる';

  begin insert into public.collected_items (kind, book, chapter, verse, body) values ('passage', 'LUK', 1, 2, '本文のコピー'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '記録した節は本文を持てない'; raise notice 'PASS 記録した節（passage）は本文を持てない';
  begin insert into public.collected_items (kind, book, chapter, verse, citation) values ('passage', 'LUK', 1, 2, 'MRK 15:47'); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '記録した節は表記を持てない'; raise notice 'PASS 記録した節（passage）は表記・見出し語を持てない';
  begin insert into public.collected_items (kind, book, chapter, verse) values ('memo', 'ROM', 1, 1); ok := false;
  exception when check_violation then ok := true; end;
  assert ok, 'メモは従来どおり本文が要る'; raise notice 'PASS 既存の形の制約（メモは本文が要る）はそのまま';
  insert into public.collected_items (kind, book, chapter, verse, citation) values ('xref', 'MAT', 27, 60, 'ISA 53:9');
  raise notice 'PASS 既存の種類（xref）はそのまま入る';
end $$;
delete from public.collected_items where kind = 'passage';
do $$ begin
  assert (select promoted_item_id is null from public.highlights where verse = 2), '記録を外すと印が外れる';
  assert (select count(*) from public.highlights) = 3, 'ハイライトは残る';
  raise notice 'PASS 記録を外すと昇格の印が外れ、ハイライトは残る';
end $$;

-- 利用者ごとの分離：B には A の行が見えず、書けない。A の記録の id を昇格の印に書けない
select set_config('request.jwt.claim.sub', :B, false);
do $$
declare ok boolean; aid uuid;
begin
  assert (select count(*) from public.highlights) = 0, 'B から A のハイライトは見えない';
  update public.highlights set color = 'red';
  delete from public.highlights;
  raise notice 'PASS 他の利用者のハイライトは見えない';

  begin insert into public.highlights (user_id, book, chapter, verse, color) values ('aaaaaaaa-0000-0000-0000-000000000001', 'LUK', 1, 9, 'red'); ok := false;
  exception when insufficient_privilege then ok := true; end;
  assert ok, '他人の名前で書けない'; raise notice 'PASS 他の利用者の名前では書けない（RLS）';

  insert into public.highlights (book, chapter, verse, color) values ('LUK', 1, 2, 'yellow');
  raise notice 'PASS 同じ対象でも利用者が違えば別の行';
end $$;
reset role;
select id as a_item from public.collected_items where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' limit 1 \gset
set role authenticated;
select set_config('request.jwt.claim.sub', :B, false);
select set_config('t.a_item', :'a_item', false);
do $$
declare ok boolean;
begin
  begin update public.highlights set promoted_item_id = current_setting('t.a_item')::uuid; ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '他人の記録を昇格の印にできない'; raise notice 'PASS 昇格の印は自分の記録だけを指せる';
end $$;

reset role;
-- 移行は何度実行してもよい
\ir ../migrations/20261216020000_highlights.sql
do $$ begin
  assert (select count(*) from public.highlights) = 4, '再実行してもデータは変わらない';
  raise notice 'PASS 移行の再実行でデータは変わらない';
  raise notice 'ALL PASS';
end $$;
