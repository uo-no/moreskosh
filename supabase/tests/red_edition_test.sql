-- 赤版・申命記の配信（キュー #693）の DB 検証：印のある本人だけがデータを読める・印のない利用者と匿名は読めない・
-- 利用者は印を付けられない／外せない・データを書き換えられない・公開バケットではない・退会で印が消える・何度流してもよい
-- 実行：空の Postgres に stub-supabase.sql → 20261208000000_account_base.sql → 20261216030000_red_edition.sql → このファイル。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
insert into auth.users (id, email) values (:A, 'a@example.com'), (:B, 'b@example.com');
-- 運営者がデータを置く（管理画面・service role の代わりに postgres ロールで）
insert into storage.objects (bucket_id, name) values ('red-edition', 'DEU/6.json'), ('red-edition', 'DEU/12.json'), ('pdf-exports', 'bbbbbbbb-0000-0000-0000-000000000002/x.html');

do $$ begin
  assert (select public from storage.buckets where id = 'red-edition') = false, 'red-edition は非公開バケット';
  assert (select allowed_mime_types from storage.buckets where id = 'red-edition') = array['application/json'], 'JSON だけを受け付ける';
  raise notice 'PASS red-edition は非公開バケットで、JSON だけを受け付ける';
end $$;

-- 印を付ける前：A も読めない
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.has_red_edition_access() = false, '印を付ける前は false';
  assert (select count(*) from storage.objects where bucket_id = 'red-edition') = 0, '印を付ける前はデータを読めない';
  raise notice 'PASS 印を付ける前は、判定が false でデータも読めない';
end $$;
reset role;

-- 運営者（SQL Editor）がメールアドレスから A に印を付ける（マイグレーションの「運用」の SQL と同じ形）
insert into public.red_edition_access (user_id) select id from auth.users where email = 'a@example.com' on conflict (user_id) do nothing;

set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.has_red_edition_access() = true, '印のある本人は true';
  assert (select count(*) from public.red_edition_access) = 1, '本人は自分の行を読める';
  assert (select count(*) from storage.objects where bucket_id = 'red-edition') = 2, '印のある本人は申命記のデータを読める';
  assert (select count(*) from storage.objects where bucket_id = 'pdf-exports') = 0, '印があっても他人の冊子は読めない';
  raise notice 'PASS 印のある本人は判定が true で、申命記のデータを読める（他人の冊子は読めない）';
end $$;

-- 印のある本人も、データを書き換えられない・消せない・印を付け直せない／外せない
do $$ begin
  begin insert into storage.objects (bucket_id, name) values ('red-edition', 'DEU/99.json'); assert false, 'データを置けてはいけない'; exception when insufficient_privilege then null; end;
  assert (select count(*) from storage.objects where bucket_id = 'red-edition') = 2, '置こうとしても増えない';
  delete from storage.objects where bucket_id = 'red-edition';
  assert (select count(*) from storage.objects where bucket_id = 'red-edition') = 2, '消そうとしても消えない（削除の方針が無い）';
  begin insert into public.red_edition_access (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001'); assert false, '印を付け直せてはいけない'; exception when insufficient_privilege then null; end;
  begin update public.red_edition_access set note = 'x'; assert false, '印を書き換えられてはいけない'; exception when insufficient_privilege then null; end;
  begin delete from public.red_edition_access; assert false, '印を外せてはいけない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 印のある本人も、データを置く・消す、印を付け直す・書き換える・外すことはできない';
end $$;
reset role;
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'red-edition') = 2, 'データは2件のまま';
  raise notice 'PASS 運営者から見てもデータは置いたまま';
end $$;

-- 印のない利用者（B）：判定は false、データも A の印も見えない、自分に印を付けられない
set role authenticated;
select set_config('request.jwt.claim.sub', :B, false);
do $$ begin
  assert public.has_red_edition_access() = false, '印のない利用者は false';
  assert (select count(*) from storage.objects where bucket_id = 'red-edition') = 0, '印のない利用者はデータを読めない（直接の取得も RLS で拒まれる）';
  assert (select count(*) from public.red_edition_access) = 0, '他人の印は見えない';
  assert (select count(*) from storage.objects where bucket_id = 'pdf-exports') = 1, '自分の冊子は今までどおり読める（既存の方針を壊さない）';
  begin insert into public.red_edition_access (user_id) values ('bbbbbbbb-0000-0000-0000-000000000002'); assert false, '自分に印を付けられてはいけない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 印のない利用者は判定が false、データも他人の印も見えず、自分に印を付けられない';
end $$;
reset role;

-- 匿名：表も関数も使えず、データも読めない
set role anon;
do $$ begin
  begin perform 1 from public.red_edition_access; assert false, '匿名は表を読めてはいけない'; exception when insufficient_privilege then null; end;
  begin perform public.has_red_edition_access(); assert false, '匿名は判定を呼べてはいけない'; exception when insufficient_privilege then null; end;
  begin perform 1 from storage.objects; assert false, '匿名は storage.objects を読めてはいけない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 匿名は印の表・判定・データのどれにも触れない';
end $$;
reset role;

-- 運営者向けの一覧は API から読めない
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  begin perform 1 from public.red_edition_access_admin; assert false, '一覧は API から読めてはいけない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 運営者向けの一覧は利用者から読めない';
end $$;
reset role;
do $$ begin
  assert (select email from public.red_edition_access_admin) = 'a@example.com', '運営者は一覧でメールアドレスを確かめられる';
  raise notice 'PASS 運営者は一覧で印のあるアカウントを確かめられる';
end $$;

-- 何度流してもよい：再実行で印もデータも変わらず、判定・方針は働く
\ir ../migrations/20261216030000_red_edition.sql
do $$ begin
  assert (select count(*) from public.red_edition_access) = 1, '再実行で印は変わらない';
  assert (select count(*) from storage.buckets where id = 'red-edition') = 1, '再実行でバケットは1つのまま';
  raise notice 'PASS マイグレーションを再実行しても印・バケットは変わらない';
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.has_red_edition_access() = true and (select count(*) from storage.objects where bucket_id = 'red-edition') = 2, '再実行後も本人は読める';
  raise notice 'PASS 再実行後も本人は読める';
end $$;
select set_config('request.jwt.claim.sub', :B, false);
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'red-edition') = 0, '再実行後も印のない利用者は読めない';
  raise notice 'PASS 再実行後も印のない利用者は読めない';
end $$;
reset role;

-- 退会（auth.users の削除）で印が消える
delete from auth.users where id = :A;
do $$ begin
  assert (select count(*) from public.red_edition_access) = 0, '退会で印が消える';
  raise notice 'PASS 退会で印が消える';
end $$;
\echo ALL PASS
