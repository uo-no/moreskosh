-- /pdf の有料化の基盤（キュー #634）：クレジット（ページ分）の台帳・残高の導出・消費と復元・購入の記録
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（20261208000000_account_base.sql の後。何度実行してもよい）。
--
-- 凍結仕様（キュー #634）
--   - 無料枠：1日3ページ（端末側で数える。ここには入れない）。有料分は ¥40/ページ。1回の生成で引く有料分は最大10ページ分。
--   - 支払い：期限なしクレジットの前払い（単位はページ分）。
--       p25       ¥1,000  = 25ページ分
--       p90       ¥3,000  = 90ページ分（75ページ分＋15ページのボーナス。ボーナスは別の行 kind='bonus'）
--       unlimited ¥15,000 = 使い放題（買い切り。版には紐づけない）
--     累計の天井：実際に払った金額（yen_paid）の累計が ¥18,000 に達したら以降は使い放題。ボーナスは累計に数えない（yen_paid=0）。
--   - 消費の順序（無料枠が先）は画面側（public/app/pdf/pdf-quota.js の planPaid）。ここは有料分の引き落としだけ。
--   - 生成失敗：引いた有料分を戻す（restore）。
--
-- 原則
--   - 残高・累計支払額・使い放題は、台帳（pdf_credit_ledger）から導出する（pdf_credit_status()）。残高の表は持たない。
--   - 利用者（authenticated）は自分の台帳を読むだけ。表への直接の書き込み権限は与えない。
--     書き込みは、(1) 購入・ボーナス・返金・調整：service_role（Cloudflare の Worker／SQL Editor）だけが呼べる関数、
--     (2) 消費・復元：利用者が呼べる関数（pdf_credit_consume／pdf_credit_restore。security definer で、自分の分だけ・量を検査して書く）。
--     クライアント改変への完全な防御は目指さない（無料枠の緩い実装と同じ割り切り。キュー #634）。
--   - 二重送信：消費は generation_id の一意（kind='consume'）で、購入は stripe_session_id の一意（kind ごと）で防ぐ（webhook の再送に冪等）。
--   - 消費は原子的（利用者ごとの advisory lock の中で、残高の計算と引き落としを1つの関数で行う）。
--   - 匿名には何も許さない。退会（auth.users の削除）で台帳も消える（on delete cascade。未使用残高も消える。画面での明示は #635）。

create table if not exists public.pdf_credit_ledger (
  id                       bigint generated always as identity primary key,
  user_id                  uuid not null references auth.users (id) on delete cascade,
  kind                     text not null check (kind in ('purchase', 'bonus', 'consume', 'restore', 'refund', 'adjust')),
  pages                    integer not null,                 -- 増減（ページ分）。purchase/bonus/restore は 0 以上、consume は負
  yen_paid                 integer not null default 0,       -- 実際に払った金額（円・税込）。purchase は正、refund は負、他は 0。累計の天井の判定用
  pack                     text check (pack is null or pack in ('p25', 'p90', 'unlimited')),
  stripe_session_id        text check (stripe_session_id is null or stripe_session_id ~ '^cs_[A-Za-z0-9_]+$'),
  stripe_payment_intent_id text check (stripe_payment_intent_id is null or stripe_payment_intent_id ~ '^pi_[A-Za-z0-9_]+$'),
  generation_id            uuid,
  note                     text,
  created_at               timestamptz not null default now(),
  constraint pdf_credit_ledger_sign check (
    (kind in ('purchase', 'bonus', 'restore') and pages >= 0)
    or (kind = 'consume' and pages < 0)
    or kind in ('refund', 'adjust')),
  constraint pdf_credit_ledger_yen check (
    (kind = 'purchase' and yen_paid >= 0)
    or (kind = 'refund' and yen_paid <= 0)
    or (kind not in ('purchase', 'refund') and yen_paid = 0)),
  constraint pdf_credit_ledger_gen check (kind not in ('consume', 'restore') or generation_id is not null)
);

create index if not exists pdf_credit_ledger_user_idx on public.pdf_credit_ledger (user_id, created_at);
-- 二重送信の防止：1回の生成（generation_id）につき消費は1行
create unique index if not exists pdf_credit_ledger_consume_once on public.pdf_credit_ledger (generation_id) where kind = 'consume';
-- webhook の再送：1つの Checkout につき purchase・bonus はそれぞれ1行
create unique index if not exists pdf_credit_ledger_session_once on public.pdf_credit_ledger (stripe_session_id, kind) where stripe_session_id is not null and kind in ('purchase', 'bonus');

revoke all on public.pdf_credit_ledger from anon, public, authenticated;
grant select on public.pdf_credit_ledger to authenticated;   -- 書き込みは下の関数だけ
alter table public.pdf_credit_ledger enable row level security;
drop policy if exists pdf_credit_ledger_own_select on public.pdf_credit_ledger;
create policy pdf_credit_ledger_own_select on public.pdf_credit_ledger for select to authenticated
  using (user_id = (select auth.uid()));

-- ───────── 残高の導出（内部用。利用者 ID を引数に取るので、利用者からは直接呼ばせない） ─────────
-- balance：ページ分の合計（0 未満にはしない）／yen_paid：払った金額の累計（返金を差し引く）
-- unlimited：累計 ¥18,000 以上、または使い放題パック（unlimited）を買って返金していない
create or replace function public.pdf_credit_status_of(p_user uuid)
returns table (balance integer, yen_paid integer, unlimited boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(coalesce(sum(l.pages), 0), 0)::integer,
         coalesce(sum(l.yen_paid), 0)::integer,
         (coalesce(sum(l.yen_paid), 0) >= 18000
          or coalesce(sum(case when l.pack = 'unlimited' and l.kind = 'purchase' then 1
                               when l.pack = 'unlimited' and l.kind = 'refund' then -1 else 0 end), 0) > 0)
    from public.pdf_credit_ledger l
   where l.user_id = p_user;
$$;
revoke all on function public.pdf_credit_status_of(uuid) from anon, public, authenticated;

-- ───────── 残高API（自分について）：{ balance, yen_paid, unlimited } ─────────
create or replace function public.pdf_credit_status()
returns table (balance integer, yen_paid integer, unlimited boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select s.balance, s.yen_paid, s.unlimited from public.pdf_credit_status_of((select auth.uid())) s
   where (select auth.uid()) is not null;
$$;
revoke all on function public.pdf_credit_status() from anon, public;
grant execute on function public.pdf_credit_status() to authenticated;

-- ───────── 消費（自分について）：1回の生成で有料分を引く ─────────
-- p_pages：画面側が求める有料分（無料枠を先に使った残り）。1回の生成で引くのは最大10ページ分（ここでも切り詰める）。
-- 返り値：granted（引けたページ数。残高が足りなければ残高まで。使い放題なら求めた数をそのまま返し、台帳には書かない）、
--         balance（引いた後の残高）、unlimited、replayed（同じ generation_id で既に引いていた＝二重送信。前回の結果を返す）。
-- 残高 0・求める数 0 以下なら何も書かずに granted=0。
create or replace function public.pdf_credit_consume(p_generation_id uuid, p_pages integer)
returns table (granted integer, balance integer, unlimited boolean, replayed boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  want integer;
  st record;
  prev integer;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if p_generation_id is null then
    raise exception 'generation_id required';
  end if;
  -- 同じ利用者の消費・復元を1本ずつ通す（残高の確認と引き落としの間に割り込ませない）
  perform pg_advisory_xact_lock(hashtextextended('pdf_credit:' || uid::text, 0));
  select -l.pages into prev from public.pdf_credit_ledger l
   where l.generation_id = p_generation_id and l.kind = 'consume' and l.user_id = uid;
  select * into st from public.pdf_credit_status_of(uid);
  if prev is not null then
    return query select prev, st.balance, st.unlimited, true;
    return;
  end if;
  if exists (select 1 from public.pdf_credit_ledger l where l.generation_id = p_generation_id and l.kind = 'consume') then
    raise exception 'generation_id already used';   -- 他人の generation_id（UUID の衝突・流用）
  end if;
  want := least(greatest(coalesce(p_pages, 0), 0), 10);
  if st.unlimited then
    return query select want, st.balance, true, false;
    return;
  end if;
  want := least(want, st.balance);
  if want <= 0 then
    return query select 0, st.balance, false, false;
    return;
  end if;
  insert into public.pdf_credit_ledger (user_id, kind, pages, generation_id)
  values (uid, 'consume', -want, p_generation_id);
  return query select want, st.balance - want, false, false;
end;
$$;
revoke all on function public.pdf_credit_consume(uuid, integer) from anon, public;
grant execute on function public.pdf_credit_consume(uuid, integer) to authenticated;

-- ───────── 復元（自分について）：生成（印刷）に失敗したとき、その生成で引いた有料分を戻す ─────────
-- p_pages を省略（null）すると、その生成で引いた分の残り全部を戻す。戻せるのは引いた分まで（復元済みを差し引く）。
-- 戻せるのは引いてから1時間以内（印刷画面を出せなかった直後に戻す用途。後から戻して有料分を取り返す使い方を狭める）。
-- 返り値：restored（今回戻したページ数）、balance（戻した後の残高）。
create or replace function public.pdf_credit_restore(p_generation_id uuid, p_pages integer default null)
returns table (restored integer, balance integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  taken integer;
  taken_at timestamptz;
  back integer;
  n integer;
  st record;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('pdf_credit:' || uid::text, 0));
  select -l.pages, l.created_at into taken, taken_at from public.pdf_credit_ledger l
   where l.generation_id = p_generation_id and l.kind = 'consume' and l.user_id = uid;
  if taken is null or taken_at < now() - interval '1 hour' then
    select * into st from public.pdf_credit_status_of(uid);
    return query select 0, st.balance;
    return;
  end if;
  select coalesce(sum(l.pages), 0) into back from public.pdf_credit_ledger l
   where l.generation_id = p_generation_id and l.kind = 'restore' and l.user_id = uid;
  n := least(taken - back, greatest(coalesce(p_pages, taken - back), 0));
  if n > 0 then
    insert into public.pdf_credit_ledger (user_id, kind, pages, generation_id)
    values (uid, 'restore', n, p_generation_id);
  else
    n := 0;
  end if;
  select * into st from public.pdf_credit_status_of(uid);
  return query select n, st.balance;
end;
$$;
revoke all on function public.pdf_credit_restore(uuid, integer) from anon, public;
grant execute on function public.pdf_credit_restore(uuid, integer) to authenticated;

-- ───────── 購入の記録（service_role だけ：Worker が Stripe の webhook を受けて呼ぶ） ─────────
-- パックの中身はここで決める（Worker はパック名と実際に払った金額を渡すだけ）。同じ Checkout（stripe_session_id）の再送では何も足さない。
-- 返り値：inserted（今回記録したか。再送なら false）
create or replace function public.pdf_credit_record_purchase(
  p_user uuid, p_pack text, p_yen_paid integer, p_session_id text, p_payment_intent_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  base integer;
  bonus integer;
  n integer;
begin
  if p_pack = 'p25' then base := 25; bonus := 0;
  elsif p_pack = 'p90' then base := 75; bonus := 15;
  elsif p_pack = 'unlimited' then base := 0; bonus := 0;
  else raise exception 'unknown pack %', p_pack;
  end if;
  if p_user is null or p_session_id is null or p_yen_paid is null or p_yen_paid < 0 then
    raise exception 'invalid purchase';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('pdf_credit:' || p_user::text, 0));
  insert into public.pdf_credit_ledger (user_id, kind, pages, yen_paid, pack, stripe_session_id, stripe_payment_intent_id)
  values (p_user, 'purchase', base, p_yen_paid, p_pack, p_session_id, p_payment_intent_id)
  on conflict (stripe_session_id, kind) where stripe_session_id is not null and kind in ('purchase', 'bonus') do nothing;
  get diagnostics n = row_count;
  if n > 0 and bonus > 0 then
    insert into public.pdf_credit_ledger (user_id, kind, pages, yen_paid, pack, stripe_session_id, stripe_payment_intent_id, note)
    values (p_user, 'bonus', bonus, 0, p_pack, p_session_id, p_payment_intent_id, 'p90 のボーナス')
    on conflict (stripe_session_id, kind) where stripe_session_id is not null and kind in ('purchase', 'bonus') do nothing;
  end if;
  return n > 0;
end;
$$;
revoke all on function public.pdf_credit_record_purchase(uuid, text, integer, text, text) from anon, public, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.pdf_credit_record_purchase(uuid, text, integer, text, text) to service_role;
  end if;
end $$;

-- ───────── 未使用残高の総額（年2回：3月31日・9月30日に SQL Editor で確認する。前払式支払手段の届出要否の判定用） ─────────
-- 基準日の終わり時点の、利用者ごとの残高（0 未満は 0）の合計。円換算は ¥40/ページ（額面の上限。p90 の実質単価・ボーナスを含むため多めに出る）。
-- 使い放題の利用者の残高も含めて出す（unlimited_users は参考）。SQL Editor（postgres）からだけ呼ぶ。
create or replace function public.pdf_credit_outstanding(p_as_of date)
returns table (as_of date, users integer, unused_pages bigint, unused_yen_at_40 bigint, unlimited_users integer)
language sql
stable
security definer
set search_path = ''
as $$
  with per as (
    select l.user_id,
           greatest(sum(l.pages), 0) as pages,
           (sum(l.yen_paid) >= 18000
            or sum(case when l.pack = 'unlimited' and l.kind = 'purchase' then 1
                        when l.pack = 'unlimited' and l.kind = 'refund' then -1 else 0 end) > 0) as unl
      from public.pdf_credit_ledger l
     where l.created_at < (p_as_of + 1)::timestamp at time zone 'Asia/Tokyo'
     group by l.user_id)
  select p_as_of,
         count(*) filter (where pages > 0)::integer,
         coalesce(sum(pages), 0)::bigint,
         coalesce(sum(pages), 0)::bigint * 40,
         count(*) filter (where unl)::integer
    from per;
$$;
revoke all on function public.pdf_credit_outstanding(date) from anon, public, authenticated;
