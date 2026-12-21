-- FishGate 段階3c（キュー #740）：「続きから」と「最近の備え」のアカウント保存
--
-- 利用者1人につき1行だけ。開くたびに上書きし、履歴は積まない（recent は最大5件を DB でも保証）。分析には使わない。
--   last_path・last_at：最後に開いた箇所（箇所URLのパス。例：/prep/luk/1-1-2）と開いた時刻
--   recent            ：自分の訳文のある箇所と、その訳文を最後に直した時刻 [{ "path": "...", "at": ミリ秒 }]（最大5件）。
--                       訳文の本文は持たない（訳文はその端末だけに置く）。記録（collected_items）のある箇所は記録の側から分かるので、ここには持たない
--   cleared_at        ：利用者が「消す」を押した時刻。これより前の「続きから」「最近の備え」は出さない（記録そのものは消さない）
--
-- どの行も user_id = auth.uid() の本人だけが読み書き・削除できる（RLS）。匿名（anon）には何も許さない。退会で行も消える。
-- 何度実行してもよい（表・方針・トリガーは「無ければ作る／作り直す」。データは変えない）。
-- 前提：20261208000000_account_base.sql（public.touch_updated_at）を実行済み。

create table if not exists public.prep_places (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  last_path  text check (last_path is null or (char_length(last_path) <= 64 and last_path ~ '^/prep/[1-3]?[a-z]{2,3}/[0-9]+(-[0-9]+){0,3}$')),
  last_at    timestamptz,
  recent     jsonb not null default '[]'::jsonb
             check (jsonb_typeof(recent) = 'array' and jsonb_array_length(recent) <= 5 and pg_column_size(recent) <= 2000),
  cleared_at timestamptz,
  updated_at timestamptz not null default now()
);

drop trigger if exists prep_places_touch on public.prep_places;
create trigger prep_places_touch before update on public.prep_places
  for each row execute function public.touch_updated_at();

revoke all on public.prep_places from anon, public;
grant select, insert, update, delete on public.prep_places to authenticated;
alter table public.prep_places enable row level security;
drop policy if exists prep_places_own on public.prep_places;
create policy prep_places_own on public.prep_places for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
