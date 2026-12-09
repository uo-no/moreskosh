-- 学生の申告（キュー #599）の DB 検証：RLS・3項目だけ・卒業月末日までの判定・変更と取り消し・運営者の一覧・退会の連鎖削除
-- 実行：空の Postgres に stub-supabase.sql → 20261208000000_account_base.sql → 20261209010000_student_declaration.sql → このファイル。最後に「ALL PASS」。
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
insert into auth.users (id, email) values (:A, 'a@example.com'), (:B, 'b@example.com');

set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.is_student() = false, '未申告は学生ではない';
  raise notice 'PASS 未申告は学生の扱いにならない';
end $$;

-- 卒業月＝来月 → 学生
insert into public.student_declarations (school, grade, graduation_ym)
values ('テスト神学校', '2年', (date_trunc('month', now() at time zone 'Asia/Tokyo') + interval '1 month')::date);
do $$
begin
  assert public.is_student() = true, '卒業月の前は学生';
  raise notice 'PASS 卒業月の前は学生の扱い';
end $$;

-- 卒業月の末日の計算
reset role;
do $$ begin
  update public.student_declarations set graduation_ym = '2028-02-01' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
  assert (select student_until from public.student_declarations) = date '2028-02-29', '閏年の2月は29日';
  update public.student_declarations set graduation_ym = '2027-03-01' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
  assert (select student_until from public.student_declarations) = date '2027-03-31', '3月は31日';
  update public.student_declarations set graduation_ym = '2026-12-01' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001';
  assert (select student_until from public.student_declarations) = date '2026-12-31', '12月は12-31（年またぎ）';
  raise notice 'PASS 学生の扱いの最終日は卒業月の末日（閏年・年またぎを含む）';
end $$;

-- 判定：過去の卒業月 → 学生でない（行は残る）
update public.student_declarations set graduation_ym = '2020-03-01';
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$ begin
  assert public.is_student() = false, '卒業月の末日を過ぎたら学生ではない';
  assert (select count(*) from public.student_declarations) = 1, '期限切れでも記録は消えない';
  raise notice 'PASS 期限が過ぎると学生の扱いが自動で終わる（記録は残る）';
end $$;

-- 変更（進級・卒業年月）：3項目だけ更新できる。日時・user_id は書き換えられない
do $$
declare ok boolean; before_decl timestamptz; before_upd timestamptz;
begin
  select declared_at, updated_at into before_decl, before_upd from public.student_declarations;
  perform pg_sleep(0.05);
  update public.student_declarations set grade = '3年', graduation_ym = (date_trunc('month', now()) + interval '2 months')::date;
  assert public.is_student() = true, '卒業年月を延ばせば学生に戻る';
  assert (select declared_at from public.student_declarations) = before_decl, 'declared_at は変わらない';
  assert (select updated_at from public.student_declarations) > before_upd, 'updated_at は更新される';
  begin update public.student_declarations set declared_at = now() - interval '5 years'; ok := false;
  exception when insufficient_privilege then ok := true; end;
  assert ok, '申告日時は書き換えられない';
  begin update public.student_declarations set user_id = 'bbbbbbbb-0000-0000-0000-000000000002'; ok := false;
  exception when insufficient_privilege then ok := true; end;
  assert ok, 'user_id は書き換えられない';
  raise notice 'PASS 3項目だけ変更でき、日時は申告時のまま・更新日時は自動で進む';
end $$;

-- 形の制約
do $$
declare ok boolean;
begin
  begin update public.student_declarations set school = '  '; ok := false; exception when check_violation then ok := true; end;
  assert ok, '学校名は空にできない';
  begin update public.student_declarations set graduation_ym = '2027-03-15'; ok := false; exception when check_violation then ok := true; end;
  assert ok, '卒業年月は月初の日付だけ';
  raise notice 'PASS 空の学校名・月初でない日付は入らない';
end $$;

-- 他人からは見えない・書けない
select set_config('request.jwt.claim.sub', :B, false);
do $$
declare ok boolean;
begin
  assert (select count(*) from public.student_declarations) = 0, 'B には A の申告が見えない';
  assert public.is_student() = false, 'B は学生ではない';
  begin insert into public.student_declarations (user_id, school, grade, graduation_ym) values ('aaaaaaaa-0000-0000-0000-000000000001', 'x', 'y', '2030-03-01'); ok := false;
  exception when insufficient_privilege or unique_violation then ok := true; end;
  assert ok, '他人の行は作れない';
  update public.student_declarations set school = '乗っ取り';
  raise notice 'PASS 他人の申告は見えず・書き換えられない';
end $$;
reset role;
do $$ begin
  assert (select school from public.student_declarations where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 'テスト神学校', 'A の学校名は B の更新で変わらない';
end $$;

-- 運営者の一覧は API（authenticated・anon）から見えない／postgres からは見える
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
do $$
declare ok boolean;
begin
  begin perform 1 from public.student_declarations_admin; ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '利用者は運営者の一覧を読めない';
end $$;
reset role;
set role anon;
do $$
declare ok boolean;
begin
  begin perform 1 from public.student_declarations; ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '匿名は読めない';
  begin perform public.is_student(); ok := false; exception when insufficient_privilege then ok := true; end;
  assert ok, '匿名は判定を呼べない';
  raise notice 'PASS 匿名・一般の利用者は一覧を読めない';
end $$;
reset role;
do $$ begin
  assert (select email from public.student_declarations_admin where user_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 'a@example.com'
     and (select is_student_now from public.student_declarations_admin) = true, '運営者は誰が・いつまで学生かを見られる';
  raise notice 'PASS 運営者は SQL Editor から一覧（誰が・いつまで）を見られる';
end $$;

-- 取り消し：本人が自分の行を消す
set role authenticated;
select set_config('request.jwt.claim.sub', :A, false);
delete from public.student_declarations;
do $$ begin
  assert public.is_student() = false and (select count(*) from public.student_declarations) = 0, '取り消すと学生ではなくなり、記録も消える';
  raise notice 'PASS 取り消し（本人が自分の申告を消す）';
end $$;

-- 退会で消える
insert into public.student_declarations (school, grade, graduation_ym) values ('テスト', '1年', '2030-03-01');
select public.delete_my_account();
reset role;
do $$ begin
  assert not exists (select 1 from public.student_declarations where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'), '退会で申告も消える';
  raise notice 'PASS 退会で申告も消える';
end $$;
\echo ALL PASS
