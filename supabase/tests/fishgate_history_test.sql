-- 解釈史（キュー #986）の DB 検証：資格のある4種は読める／資格なし・期限切れ・利用者番号なし・匿名は読めない／誰も書き換えられない
-- 実行：空の Postgres に stub-supabase.sql → ../migrations/*.sql（名前の順）→ このファイル。最後に「ALL PASS」。
\set ON_ERROR_STOP 1

insert into auth.users (id, email)
  select ('aaaaaaaa-0000-0000-0000-00000000000' || n)::uuid, 'u' || n || '@example.com' from generate_series(1, 6) n;
-- 1 サブスク／2 トライアル／3 モニター／4 学生／5 資格なし／6 期限切れ
insert into public.subscriptions (user_id, status, plan, current_period_end, cancel_at_period_end) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'active', 'monthly', now() + interval '10 days', false),
  ('aaaaaaaa-0000-0000-0000-000000000006', 'active', 'monthly', now() - interval '1 minute', false);
insert into public.trial_grants (user_id) values ('aaaaaaaa-0000-0000-0000-000000000002');
insert into public.monitor_grants (user_id) values ('aaaaaaaa-0000-0000-0000-000000000003');
insert into public.student_declarations (user_id, school, grade, graduation_ym) values
  ('aaaaaaaa-0000-0000-0000-000000000004', '神学校', '2年', date_trunc('month', now() at time zone 'Asia/Tokyo')::date);

-- 本文はリポジトリに無いため、検証用の仮の行を入れる（実本文ではない）
insert into public.fishgate_history (key, body) values ('MAT.16.18', '{"title":"検証用","note":"検証用","question":"検証用","items":["検証用の項目1","検証用の項目2"]}'::jsonb)
on conflict (key) do update set body = excluded.body;

set role authenticated;
do $$
declare n int;
begin
  for n in 1..6 loop
    perform set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-00000000000' || n, false);
    assert (select count(*) from public.fishgate_history) = (case when n <= 4 then 1 else 0 end), 'user' || n;
  end loop;
  perform set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
  assert (select jsonb_array_length(body -> 'items') from public.fishgate_history where key = 'MAT.16.18') = 2, '検証用の2項目';
  begin update public.fishgate_history set body = '{}'; assert false, '書き換えられてはいけない'; exception when insufficient_privilege then null; end;
  begin delete from public.fishgate_history; assert false, '消せてはいけない'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', '', false);
  assert (select count(*) from public.fishgate_history) = 0, '利用者番号が無ければ読めない';
end $$;
reset role;
set role anon;
do $$ begin
  begin perform 1 from public.fishgate_history; assert false, '匿名は読めてはいけない'; exception when insufficient_privilege then null; end;
end $$;
reset role;
\echo ALL PASS
