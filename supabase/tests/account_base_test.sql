-- アカウント基盤（キュー #580）の DB 検証：RLS・枠2の上限・形の制約・退会の連鎖削除
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/20261208000000_account_base.sql → このファイル（docs/development/account-base.md「検証」）。
-- 失敗はすべて例外で止まる（psql -v ON_ERROR_STOP=1）。最後に「ALL PASS」を出す。
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''

insert into auth.users (id, email) values (:A, 'a@example.com'), (:B, 'b@example.com');

do $$ begin
  assert (select count(*) from public.profiles) = 2, '利用者の作成で profiles の行ができる';
  raise notice 'PASS 利用者の作成で profiles の行ができる';
end $$;

-- ───── 利用者 A として ─────
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);

insert into public.collected_items (kind, book, chapter, verse, lemma, strong, sense_no, citation)
values ('word_card', 'ROM', 1, 1, 'εὐαγγέλιον', 'G2098', '1', 'NTSJA 2026年版 p.12');
insert into public.collected_items (kind, book, chapter, verse, body) values ('memo', 'ROM', 1, 1, '自分のメモ');
insert into public.user_settings (key, value) values ('prep.compare_config', '{"layout":"3h"}');
insert into public.user_settings (key, value) values ('prep.compare_config', '{"layout":"2v"}')
  on conflict (user_id, key) do update set value = excluded.value;
insert into public.pdf_history (target_label, target_url, pages) values ('ローマ 1:1', '/pdf?url=ROM%201%3A1', 2);
insert into storage.objects (bucket_id, name) values ('pdf-exports', 'aaaaaaaa-0000-0000-0000-000000000001/1.pdf');

do $$
declare ok boolean;
begin
  -- 語カードに本文（body）は持てない
  begin
    insert into public.collected_items (kind, book, chapter, verse, lemma, body) values ('word_card', 'ROM', 1, 1, 'λόγος', '本文のコピー');
    ok := false;
  exception when check_violation then ok := true; end;
  assert ok, '語カードは本文を持てない'; raise notice 'PASS 語カードは本文を持てない（check）';

  -- 他人の user_id では書けない
  begin
    insert into public.collected_items (user_id, kind, book, chapter, verse, body) values ('bbbbbbbb-0000-0000-0000-000000000002', 'memo', 'ROM', 1, 1, 'なりすまし');
    ok := false;
  exception when insufficient_privilege then ok := true; end;
  assert ok, '他人の user_id では書けない'; raise notice 'PASS 他人の user_id では書けない（RLS）';

  -- 設定は (user_id, key) で1行
  assert (select count(*) from public.user_settings) = 1 and (select value->>'layout' from public.user_settings) = '2v', '設定の upsert';
  raise notice 'PASS 設定は (利用者, キー) で1行・upsert で上書き';

  -- 枠2：上限200件、古いものから間引く
  for i in 1..205 loop
    insert into public.viewed_items (viewed_at, book, chapter, verse, lemma, strong, lane)
    values (now() - make_interval(secs => 1000 - i), 'ROM', 1, 1 + (i % 30), 'λόγος', 'G3056', 'dict');
  end loop;
  assert (select count(*) from public.viewed_items) = 200, '枠2は200件まで';
  assert (select min(viewed_at) from public.viewed_items) = (select max(viewed_at) from public.viewed_items) - interval '199 seconds', '残るのは新しい200件';
  raise notice 'PASS 枠2は200件まで・古いものから自動で間引く';

  -- 枠2は書き込み（編集）させない
  begin
    update public.viewed_items set lane = 'x';
    ok := false;
  exception when insufficient_privilege then ok := true; end;
  assert ok, '枠2は update できない'; raise notice 'PASS 枠2は編集できない（update の権限なし）';

  -- Storage：自分のフォルダ以外には置けない
  begin
    insert into storage.objects (bucket_id, name) values ('pdf-exports', 'bbbbbbbb-0000-0000-0000-000000000002/x.pdf');
    ok := false;
  exception when insufficient_privilege then ok := true; end;
  assert ok, '他人のフォルダには置けない'; raise notice 'PASS Storage は自分のフォルダ {user_id}/ だけ';

  -- 最終利用日時
  perform public.touch_last_active();
  assert (select count(*) from public.profiles) = 1, '自分の profiles だけ見える';
  raise notice 'PASS touch_last_active・profiles は自分の行だけ見える';
end $$;

-- ───── 利用者 B として：A のデータは見えない ─────
select set_config('request.jwt.claim.sub', :B, false);
insert into public.collected_items (kind, book, chapter, verse, body) values ('translation', 'JHN', 1, 1, 'B の訳文');
do $$ begin
  assert (select count(*) from public.collected_items) = 1, 'B には自分の1行だけ';
  assert (select count(*) from public.viewed_items) = 0 and (select count(*) from public.user_settings) = 0 and (select count(*) from public.pdf_history) = 0, 'B には A の枠2・設定・履歴が見えない';
  assert (select count(*) from storage.objects) = 0, 'B には A の PDF が見えない';
  raise notice 'PASS 他人のデータは見えない（枠1・枠2・設定・履歴・PDF）';
end $$;

-- ───── 匿名：何もできない ─────
reset role;
set role anon;
do $$
declare ok boolean;
begin
  begin perform 1 from public.collected_items; ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '匿名は読めない';
  begin perform public.delete_my_account(); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '匿名は退会 RPC を呼べない';
  raise notice 'PASS 匿名（anon）は表も RPC も使えない';
end $$;

-- ───── 退会：PDF が残っていれば止める → 消してから退会 → 連鎖削除 ─────
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$
declare ok boolean;
begin
  begin perform public.delete_my_account(); ok := false; exception when raise_exception then ok := true; end;
  assert ok, 'PDF が残っていれば退会を止める';
  raise notice 'PASS PDF 実体が残っていれば退会を止める';
end $$;
delete from storage.objects where name like 'aaaaaaaa-0000-0000-0000-000000000001/%';
select public.delete_my_account();

reset role;
do $$ begin
  assert not exists (select 1 from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'A の利用者が消える';
  assert not exists (select 1 from public.profiles where user_id = 'aaaaaaaa-0000-0000-0000-000000000001')
     and not exists (select 1 from public.collected_items where user_id = 'aaaaaaaa-0000-0000-0000-000000000001')
     and not exists (select 1 from public.viewed_items where user_id = 'aaaaaaaa-0000-0000-0000-000000000001')
     and not exists (select 1 from public.user_settings where user_id = 'aaaaaaaa-0000-0000-0000-000000000001')
     and not exists (select 1 from public.pdf_history where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'A の預かりデータがすべて消える';
  assert (select count(*) from public.collected_items where user_id = 'bbbbbbbb-0000-0000-0000-000000000002') = 1, 'B のデータは残る';
  raise notice 'PASS 退会：アカウントと預かったデータ（枠1・枠2・設定・履歴）がその場で消え、他の利用者は残る';
end $$;

\echo ALL PASS
