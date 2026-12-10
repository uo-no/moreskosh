-- /pdf のクレジット台帳（キュー #634）の DB 検証
-- 実行：空の Postgres に stub-supabase.sql → 20261208000000_account_base.sql → 20261210010000_pdf_credit_ledger.sql → このファイル。最後に「ALL PASS」。
-- 確かめること：
--   購入の記録（p25／p90＋ボーナス／使い放題）・webhook の再送で二重に付与しない・利用者は台帳に直接書けない・他人の台帳は見えない
--   消費：残高まで・1回10ページ分まで・二重送信（同じ generation_id）は前回の結果・使い放題は引かない・累計 ¥18,000 で使い放題（ボーナスは数えない）
--   復元：引いた分まで・二重に戻さない・他人の生成は戻せない・1時間を過ぎたら戻さない
--   返金（手作業）・未使用残高の総額・退会で台帳も消える・匿名は何もできない
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
\set C '''cccccccc-0000-0000-0000-000000000003'''
insert into auth.users (id, email) values (:A, 'a@example.com'), (:B, 'b@example.com'), (:C, 'c@example.com');

-- Worker（service_role 相当＝ここでは所有者）が購入を記録する
do $$ begin
  assert public.pdf_credit_record_purchase('aaaaaaaa-0000-0000-0000-000000000001', 'p25', 1000, 'cs_test_A1', 'pi_A1') = true, '1回目は記録する';
  assert public.pdf_credit_record_purchase('aaaaaaaa-0000-0000-0000-000000000001', 'p25', 1000, 'cs_test_A1', 'pi_A1') = false, '再送は記録しない';
  assert (select count(*) from public.pdf_credit_ledger where stripe_session_id = 'cs_test_A1') = 1, 'p25 は1行';
  assert public.pdf_credit_record_purchase('bbbbbbbb-0000-0000-0000-000000000002', 'p90', 3000, 'cs_test_B1') = true;
  assert public.pdf_credit_record_purchase('bbbbbbbb-0000-0000-0000-000000000002', 'p90', 3000, 'cs_test_B1') = false, '再送は記録しない（ボーナスも）';
  assert (select count(*) from public.pdf_credit_ledger where stripe_session_id = 'cs_test_B1') = 2, 'p90 は purchase 75＋bonus 15 の2行';
  assert (select sum(pages) from public.pdf_credit_ledger where stripe_session_id = 'cs_test_B1') = 90, 'p90 は 90 ページ分';
  assert (select yen_paid from public.pdf_credit_ledger where stripe_session_id = 'cs_test_B1' and kind = 'bonus') = 0, 'ボーナスは支払額に数えない';
  begin perform public.pdf_credit_record_purchase('aaaaaaaa-0000-0000-0000-000000000001', 'p999', 1, 'cs_test_X'); assert false, '知らないパックは断る'; exception when raise_exception then null; end;
  raise notice 'PASS 購入の記録：p25=25／p90=75+15（ボーナスは支払額0）／再送で二重に付与しない／知らないパックは断る';
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ declare s record; begin
  select * into s from public.pdf_credit_status();
  assert s.balance = 25 and s.yen_paid = 1000 and not s.unlimited, 'A の残高は 25・支払 ¥1,000';
  assert (select count(*) from public.pdf_credit_ledger) = 1, 'A は自分の台帳だけ読める（B の行は見えない）';
  raise notice 'PASS 残高API：自分の残高・累計支払額・使い放題か／他人の台帳は見えない';
end $$;
do $$ begin
  begin insert into public.pdf_credit_ledger (user_id, kind, pages) values ('aaaaaaaa-0000-0000-0000-000000000001', 'adjust', 1000); assert false, '台帳に直接書けてはいけない'; exception when insufficient_privilege then null; end;
  begin update public.pdf_credit_ledger set pages = 1000; assert false, '更新できてはいけない'; exception when insufficient_privilege then null; end;
  begin delete from public.pdf_credit_ledger; assert false, '削除できてはいけない'; exception when insufficient_privilege then null; end;
  begin perform public.pdf_credit_record_purchase('aaaaaaaa-0000-0000-0000-000000000001', 'p25', 1000, 'cs_test_self'); assert false, '購入の記録は呼べない'; exception when insufficient_privilege then null; end;
  begin perform public.pdf_credit_status_of('bbbbbbbb-0000-0000-0000-000000000002'); assert false, '他人の残高は引けない'; exception when insufficient_privilege then null; end;
  begin perform public.pdf_credit_outstanding(current_date); assert false, '総額は利用者から呼べない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 利用者は台帳に直接書けない・購入を記録できない・他人の残高や総額を引けない';
end $$;

-- 消費
do $$ declare r record; begin
  select * into r from public.pdf_credit_consume('00000000-0000-0000-0000-0000000000a1', 7);
  assert r.granted = 7 and r.balance = 18 and not r.replayed, '7 ページ分を引く';
  select * into r from public.pdf_credit_consume('00000000-0000-0000-0000-0000000000a1', 7);
  assert r.granted = 7 and r.balance = 18 and r.replayed, '同じ generation_id は二重に引かない（前回の結果）';
  select * into r from public.pdf_credit_consume('00000000-0000-0000-0000-0000000000a2', 25);
  assert r.granted = 10 and r.balance = 8, '1回の生成で引くのは最大10ページ分';
  select * into r from public.pdf_credit_consume('00000000-0000-0000-0000-0000000000a3', 9);
  assert r.granted = 8 and r.balance = 0, '残高が足りなければ残高まで（引けたページ数を返す）';
  select * into r from public.pdf_credit_consume('00000000-0000-0000-0000-0000000000a4', 3);
  assert r.granted = 0 and r.balance = 0, '残高 0 なら 0（台帳に書かない）';
  assert not exists (select 1 from public.pdf_credit_ledger where generation_id = '00000000-0000-0000-0000-0000000000a4'), '0 のときは行を作らない';
  select * into r from public.pdf_credit_consume('00000000-0000-0000-0000-0000000000a5', -5);
  assert r.granted = 0, '負の数は 0';
  raise notice 'PASS 消費：残高まで・1回10ページ分まで・二重送信は前回の結果・残高0や負の数は引かない';
end $$;

-- 復元
do $$ declare r record; begin
  select * into r from public.pdf_credit_restore('00000000-0000-0000-0000-0000000000a2', 4);
  assert r.restored = 4 and r.balance = 4, '一部を戻す';
  select * into r from public.pdf_credit_restore('00000000-0000-0000-0000-0000000000a2');
  assert r.restored = 6 and r.balance = 10, '残り全部を戻す（引いた 10 まで）';
  select * into r from public.pdf_credit_restore('00000000-0000-0000-0000-0000000000a2');
  assert r.restored = 0 and r.balance = 10, '二重には戻さない';
  select * into r from public.pdf_credit_restore('00000000-0000-0000-0000-0000000000ff');
  assert r.restored = 0, '引いていない生成は戻さない';
  raise notice 'PASS 復元：引いた分まで・二重に戻さない・引いていない生成は戻さない';
end $$;
reset role;
-- 1時間を過ぎた消費は戻さない（created_at を過去にする）
update public.pdf_credit_ledger set created_at = now() - interval '2 hours' where generation_id = '00000000-0000-0000-0000-0000000000a1';
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ declare r record; begin
  select * into r from public.pdf_credit_restore('00000000-0000-0000-0000-0000000000a1');
  assert r.restored = 0 and r.balance = 10, '1時間を過ぎたら戻さない';
  raise notice 'PASS 復元：引いてから1時間を過ぎたら戻さない';
end $$;

-- B から A の生成は戻せない・A の generation_id を流用できない
select set_config('request.jwt.claim.sub', :B, false);
do $$ declare r record; begin
  select * into r from public.pdf_credit_restore('00000000-0000-0000-0000-0000000000a3');
  assert r.restored = 0 and r.balance = 90, '他人の生成は戻せない';
  begin perform public.pdf_credit_consume('00000000-0000-0000-0000-0000000000a3', 3); assert false, '他人の generation_id は使えない'; exception when raise_exception then null; end;
  raise notice 'PASS 他人の生成は戻せない・他人の generation_id は使えない';
end $$;

-- 連続して消費しても残高を超えて引かない（合計は残高まで。並行の呼び出しは関数内の advisory lock で1本ずつ通す）
do $$ declare g integer := 0; r record; i integer; begin
  for i in 1..12 loop
    select * into r from public.pdf_credit_consume(gen_random_uuid(), 10);
    g := g + r.granted;
  end loop;
  assert g = 90, '合計は残高（90）まで';
  assert (select balance from public.pdf_credit_status()) = 0, '残高は 0（負にならない）';
  raise notice 'PASS 連続の消費でも合計は残高まで・残高は負にならない';
end $$;
reset role;

-- 累計 ¥18,000 で使い放題（ボーナスは数えない）：C が p90 を6回（¥18,000、ボーナス 90 は支払額に入らない）
do $$ declare i integer; begin
  for i in 1..5 loop perform public.pdf_credit_record_purchase('cccccccc-0000-0000-0000-000000000003', 'p90', 3000, 'cs_test_C' || i); end loop;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub', :C, false);
do $$ declare s record; r record; begin
  select * into s from public.pdf_credit_status();
  assert s.yen_paid = 15000 and not s.unlimited, '¥15,000（p90×5。ボーナスは数えない）ではまだ使い放題でない';
end $$;
reset role;
select public.pdf_credit_record_purchase(:C, 'p90', 3000, 'cs_test_C6');
set role authenticated;
select set_config('request.jwt.claim.sub', :C, false);
do $$ declare s record; r record; b integer; begin
  select * into s from public.pdf_credit_status();
  assert s.yen_paid = 18000 and s.unlimited, '累計 ¥18,000 で使い放題';
  b := s.balance;
  select * into r from public.pdf_credit_consume(gen_random_uuid(), 10);
  assert r.granted = 10 and r.unlimited and r.balance = b, '使い放題は引かない（残高も減らない）';
  raise notice 'PASS 累計 ¥18,000 で使い放題（ボーナスは数えない）・使い放題は引かない';
end $$;
reset role;

-- ¥15,000 一括で使い放題・返金（手作業）で外れる
select public.pdf_credit_record_purchase(:B, 'unlimited', 15000, 'cs_test_B2', 'pi_B2');
set role authenticated;
select set_config('request.jwt.claim.sub', :B, false);
do $$ declare s record; r record; begin
  select * into s from public.pdf_credit_status();
  assert s.unlimited and s.balance = 0, '¥15,000 一括で使い放題（残高 0 でも）';
  select * into r from public.pdf_credit_consume(gen_random_uuid(), 10);
  assert r.granted = 10 and r.unlimited, '使い放題は残高 0 でも求めた分を返す';
  raise notice 'PASS ¥15,000 一括で使い放題';
end $$;
reset role;
-- 返金の手順（docs/development/pdf-credit.md §4）：Stripe で返金した後、SQL Editor で refund を記録する
insert into public.pdf_credit_ledger (user_id, kind, pages, yen_paid, pack, stripe_session_id, stripe_payment_intent_id, note)
values (:B, 'refund', 0, -15000, 'unlimited', 'cs_test_B2', 'pi_B2', '誤購入（8日以内）');
set role authenticated;
select set_config('request.jwt.claim.sub', :B, false);
do $$ declare s record; begin
  select * into s from public.pdf_credit_status();
  assert not s.unlimited and s.yen_paid = 3000, '返金で使い放題が外れ、累計からも差し引く';
  raise notice 'PASS 返金（手作業の refund 行）で使い放題が外れ、累計から差し引く';
end $$;
reset role;

-- 未使用残高の総額（基準日）：A 10・B 0・C 540（=90×6、10 は使い放題で引いていない）
do $$ declare o record; begin
  select * into o from public.pdf_credit_outstanding(current_date);
  assert o.unused_pages = 10 + 0 + 540, '未使用残高の合計 ' || o.unused_pages;
  assert o.unused_yen_at_40 = o.unused_pages * 40;
  assert o.unlimited_users = 1, '使い放題は C だけ';
  select * into o from public.pdf_credit_outstanding(current_date - 1);
  assert o.unused_pages = 0, '基準日より後の行は数えない';
  raise notice 'PASS 未使用残高の総額（基準日の終わりまで・¥40 換算・使い放題の人数）';
end $$;

set role anon;
do $$ begin
  begin perform 1 from public.pdf_credit_ledger; assert false, '匿名は読めない'; exception when insufficient_privilege then null; end;
  begin perform public.pdf_credit_status(); assert false, '匿名は残高を引けない'; exception when insufficient_privilege then null; end;
  begin perform public.pdf_credit_consume(gen_random_uuid(), 1); assert false, '匿名は消費できない'; exception when insufficient_privilege then null; end;
  raise notice 'PASS 匿名は何もできない';
end $$;
reset role;

delete from auth.users where id = :A;
do $$ begin
  assert not exists (select 1 from public.pdf_credit_ledger where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'), '退会で台帳も消える';
  raise notice 'PASS 退会で台帳も消える';
end $$;
\echo ALL PASS
