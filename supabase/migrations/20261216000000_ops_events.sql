-- 異常の記録と通知（キュー #672）：Worker（public/_worker.js）の処理のどこで落ちたかを残す表 ops_events と、通知の抑制の判定
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（何度実行してもよい。他のマイグレーションに依存しない）。
--
-- 原則
--   - 記録するのは Worker の3つの発火点だけ：Stripe webhook の署名検証失敗（webhook_signature_failure）・webhook 処理の例外（webhook_processing_error）・
--     課金／台帳 API の 5xx 例外（billing_api_error）。認証（Supabase Auth）は Worker を通らないのでここには来ない。
--   - 列は id・kind・detail・created_at・notified。detail には秘密の値・個人情報（メールアドレスを含む）を入れない（Worker 側で入れない形にしている）。
--     id は通知メールに載せる行の番号。notified は「この行で通知メールを出した」の印（同じ kind の通知を1時間に1通に抑えるための根拠）。
--   - 読み書きは service_role（Cloudflare の Worker）と SQL Editor（運営者）だけ。RLS は有効・ポリシーなし。anon・authenticated・public には何も許さない。
--   - 記録は全件残す（抑制するのは通知だけ）。古い行の削除は運営者が SQL Editor で行う（自動では消さない）。
--   - 運用の SQL（一覧・掃除）は docs/development/ops-events.md。

create table if not exists public.ops_events (
  id          bigint generated always as identity primary key,
  kind        text not null,
  detail      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  notified    boolean not null default false
);
create index if not exists ops_events_kind_created_idx on public.ops_events (kind, created_at desc);

revoke all on public.ops_events from anon, public, authenticated;
alter table public.ops_events enable row level security;   -- ポリシーは作らない（service_role は RLS を通らない）
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update on public.ops_events to service_role;
  end if;
end $$;

-- 通知の権利を取る（service_role だけ：Worker が記録の直後に呼ぶ）
-- 同じ kind で直近1時間に通知済みの行が無ければ、この行に notified = true を付けて true を返す。あれば何もせず false（＝通知しない）。
-- 同じ kind の同時の呼び出しは advisory lock で順に処理する（外から何度でも起こせる署名検証失敗でも、通知は1時間に1通に収まる）。
-- 通知メールの送信に失敗したときは、Worker がこの行の notified を false に戻す（次の発生で改めて通知できるように）。
create or replace function public.ops_claim_notification(p_id bigint)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  k text;
begin
  select e.kind into k from public.ops_events e where e.id = p_id;
  if k is null then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ops_events:' || k, 0));
  if exists (
    select 1 from public.ops_events e
    where e.kind = k and e.notified and e.created_at > now() - interval '1 hour' and e.id <> p_id
  ) then
    return false;
  end if;
  update public.ops_events set notified = true where id = p_id;
  return true;
end;
$$;
revoke all on function public.ops_claim_notification(bigint) from anon, public, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.ops_claim_notification(bigint) to service_role;
  end if;
end $$;
