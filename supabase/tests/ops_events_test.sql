-- 異常の記録と通知（キュー #672）の DB 検証：ops_events の権限（service_role だけ）と、通知の抑制（同じ kind は1時間に1通）
-- 実行：空の Postgres に stub-supabase.sql → 20261216000000_ops_events.sql → このファイル。最後に「ALL PASS」。
-- （service_role が無い環境では、Worker 相当＝ここでは所有者として検証する。stub は anon・authenticated だけを作る）
\set ON_ERROR_STOP 1

-- 利用者（anon・authenticated）は読めない・書けない・判定を呼べない
set role authenticated;
do $$
declare ok boolean;
begin
  begin perform 1 from public.ops_events; ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, 'authenticated は読めない';
  begin insert into public.ops_events (kind) values ('x'); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, 'authenticated は書けない';
  begin perform public.ops_claim_notification(1); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, 'authenticated は通知の判定を呼べない';
  raise notice 'PASS authenticated は ops_events を読めず書けず、ops_claim_notification も呼べない';
end $$;
reset role;
set role anon;
do $$
declare ok boolean;
begin
  begin perform 1 from public.ops_events; ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon は読めない';
  begin insert into public.ops_events (kind) values ('x'); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon は書けない';
  raise notice 'PASS anon は ops_events を読めず書けない';
end $$;
reset role;

do $$
begin
  assert (select relrowsecurity from pg_class where oid = 'public.ops_events'::regclass), 'RLS が有効';
  assert not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'ops_events'), 'ポリシーは無い';
  raise notice 'PASS RLS 有効・ポリシーなし';
end $$;

-- 抑制：同じ kind は直近1時間に通知済みの行があれば通知しない。別の kind は別。1時間を過ぎれば再び通知する
do $$
declare a bigint; b bigint; c bigint; d bigint;
begin
  insert into public.ops_events (kind, detail) values ('webhook_signature_failure', '{"has_signature_header":true}') returning id into a;
  assert (select created_at is not null and notified = false from public.ops_events where id = a), '既定値（created_at・notified=false）';
  assert public.ops_claim_notification(a) = true, '1件目は通知する';
  assert (select notified from public.ops_events where id = a), '1件目に通知済みの印';
  assert public.ops_claim_notification(a) = true, '同じ行への再度の呼び出しは自分を数えない（再試行で詰まらない）';
  insert into public.ops_events (kind) values ('webhook_signature_failure') returning id into b;
  assert public.ops_claim_notification(b) = false, '1時間以内の2件目は通知しない';
  assert (select notified = false from public.ops_events where id = b), '2件目は印なし（記録は残る）';
  insert into public.ops_events (kind) values ('billing_api_error') returning id into c;
  assert public.ops_claim_notification(c) = true, '別の kind は別に通知する';
  -- 1件目を1時間より前にずらすと、同じ kind でも再び通知する
  update public.ops_events set created_at = now() - interval '61 minutes' where id = a;
  insert into public.ops_events (kind) values ('webhook_signature_failure') returning id into d;
  assert public.ops_claim_notification(d) = true, '1時間を過ぎれば再び通知する';
  assert public.ops_claim_notification(999999) = false, '無い行は false';
  assert (select count(*) from public.ops_events) = 4, '記録は全件残る';
  -- 送れなかったとき：Worker が印を戻すと、次の発生で改めて通知できる
  update public.ops_events set notified = false where id = d;
  insert into public.ops_events (kind) values ('webhook_signature_failure') returning id into b;
  assert public.ops_claim_notification(b) = true, '印を戻した後の発生は通知する';
  raise notice 'PASS 通知の抑制：同じ kind は1時間に1通・別の kind は別・1時間後は再び・印を戻せば次で通知';
end $$;

-- 何度実行してもよい（もう一度流しても壊れない）
\i supabase/migrations/20261216000000_ops_events.sql
do $$ begin
  assert (select count(*) from public.ops_events) = 5, '再実行で行が消えない';
  raise notice 'PASS マイグレーションの再実行で行も関数も壊れない';
end $$;

\echo ALL PASS
