-- 赤版を FishGate の利用者全員に広げる（キュー #980）の DB 検証：適用前は印のある本人だけ／適用後は4つの資格のどれでも読める・
-- 資格なしと期限切れは読めない（印だけあっても読めない）・匿名は読めない・誰も書き換えられない・戻すと本人だけに戻る・何度流してもよい
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/*.sql（名前の順。20270101000000_red_edition_fishgate.sql を含む）→ このファイル。最後に「ALL PASS」。
\set ON_ERROR_STOP 1

insert into auth.users (id, email)
  select ('aaaaaaaa-0000-0000-0000-00000000000' || n)::uuid, 'u' || n || '@example.com' from generate_series(1, 7) n;
-- 1 サブスク（印あり＝本人）／2 トライアル／3 モニター／4 学生／5 資格なし／6 4種とも期限切れ／7 印だけあって資格なし
insert into public.subscriptions (user_id, status, plan, current_period_end, cancel_at_period_end) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'active', 'monthly', now() + interval '10 days', false),
  ('aaaaaaaa-0000-0000-0000-000000000006', 'active', 'monthly', now() - interval '1 minute', false);
insert into public.trial_grants (user_id) values ('aaaaaaaa-0000-0000-0000-000000000002');
insert into public.trial_grants (user_id, expires_on) values ('aaaaaaaa-0000-0000-0000-000000000006', (now() at time zone 'Asia/Tokyo')::date - 1);
insert into public.monitor_grants (user_id) values ('aaaaaaaa-0000-0000-0000-000000000003');
insert into public.monitor_grants (user_id, expires_on) values ('aaaaaaaa-0000-0000-0000-000000000006', (now() at time zone 'Asia/Tokyo')::date - 1);
insert into public.student_declarations (user_id, school, grade, graduation_ym) values
  ('aaaaaaaa-0000-0000-0000-000000000004', '神学校', '2年', date_trunc('month', now() at time zone 'Asia/Tokyo')::date),
  ('aaaaaaaa-0000-0000-0000-000000000006', '神学校', '4年', (date_trunc('month', now() at time zone 'Asia/Tokyo') - interval '1 month')::date);
insert into public.red_edition_access (user_id) values ('aaaaaaaa-0000-0000-0000-000000000001'), ('aaaaaaaa-0000-0000-0000-000000000007');
insert into storage.objects (bucket_id, name) values ('red-edition', 'DEU/6.json'), ('red-edition', 'GEN/1.json'), ('pdf-exports', 'aaaaaaaa-0000-0000-0000-000000000005/x.html');

-- 判定と読める件数が、どの利用者でも want（読める番号の配列）のとおりか
create function pg_temp.check_who(want int[], label text) returns void language plpgsql as $$
declare n int; ok boolean;
begin
  for n in 1..7 loop
    perform set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-00000000000' || n, false);
    ok := n = any (want);
    assert public.has_red_edition_access() is not distinct from ok, label || '：user' || n || ' の判定は ' || ok;
    assert (select count(*) from storage.objects where bucket_id = 'red-edition') = (case when ok then 2 else 0 end), label || '：user' || n || ' が読める件数（判定と一致）';
  end loop;
  raise notice 'PASS %：読めるのは user% だけ（判定とデータの読み取りが一致）', label, want;
end $$;

set role authenticated;
select pg_temp.check_who(array[1, 2, 3, 4], '適用後');
reset role;

-- 利用者は、読めてもデータを置く・消すことはできず、自分に印を付けられない。他人の冊子は読めない
set role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000002', false);
do $$ begin
  begin insert into storage.objects (bucket_id, name) values ('red-edition', 'DEU/99.json'); assert false, 'データを置けてはいけない'; exception when insufficient_privilege then null; end;
  delete from storage.objects where bucket_id = 'red-edition';
  assert (select count(*) from storage.objects where bucket_id = 'red-edition') = 2, '消そうとしても消えない';
  assert (select count(*) from storage.objects where bucket_id = 'pdf-exports') = 0, '他人の冊子は読めない';
  assert (select count(*) from public.red_edition_access) = 0, '他人の印は見えない';
  begin insert into public.red_edition_access (user_id) values ('aaaaaaaa-0000-0000-0000-000000000002'); assert false, '自分に印を付けられてはいけない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 読める利用者も、データを置く・消す、印を付ける、他人の印や冊子を見ることはできない';
end $$;
reset role;

-- 未ログイン：匿名ロールは判定もデータも触れない。利用者番号の無い authenticated も読めない
set role anon;
do $$ begin
  begin perform public.has_red_edition_access(); assert false, '匿名は判定を呼べてはいけない'; exception when insufficient_privilege then null; end;
  begin perform 1 from storage.objects; assert false, '匿名は storage.objects を読めてはいけない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 匿名は判定・データのどちらにも触れない';
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  assert public.has_red_edition_access() = false and (select count(*) from storage.objects where bucket_id = 'red-edition') = 0, '利用者番号が無ければ読めない';
  raise notice 'PASS 利用者番号の無い要求は読めない';
end $$;
reset role;
do $$ begin
  assert (select public from storage.buckets where id = 'red-edition') = false, 'バケットは非公開のまま';
  assert (select array_agg(policyname::text || ':' || cmd) from pg_policies where schemaname = 'storage' and tablename = 'objects' and (qual like '%red-edition%' or with_check like '%red-edition%')) = array['red_edition_read:SELECT'], 'バケットの方針は読み取りの1つだけ';
  raise notice 'PASS バケットは非公開のまま、方針は読み取りの1つだけ';
end $$;

-- 戻し方（マイグレーションの「戻し方」と同じ SQL）：印のあるアカウントだけに戻る。印・データは変わらない
begin;
create or replace function public.has_red_edition_access()
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.red_edition_access a where a.user_id = (select auth.uid()));
$$;
commit;
set role authenticated;
select pg_temp.check_who(array[1, 7], '戻した後（＝適用前と同じ判定）');
reset role;
set role anon;
do $$ begin
  begin perform public.has_red_edition_access(); assert false, '戻した後も匿名は判定を呼べてはいけない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 戻した後も匿名は判定を呼べない';
end $$;
reset role;

-- もう一度適用する（2回流す）
\ir ../migrations/20270101000000_red_edition_fishgate.sql
\ir ../migrations/20270101000000_red_edition_fishgate.sql
set role authenticated;
select pg_temp.check_who(array[1, 2, 3, 4], '流し直した後');
reset role;
do $$ begin
  assert (select count(*) from public.red_edition_access) = 2 and (select count(*) from storage.objects where bucket_id = 'red-edition') = 2, '印とデータは変わらない';
  raise notice 'PASS 何度流しても印・データは変わらない';
end $$;
\echo ALL PASS
