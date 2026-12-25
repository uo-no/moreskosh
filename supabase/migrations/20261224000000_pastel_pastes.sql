-- PasteL（/pastel）で貼った文のアカウント保存と、出会った引用の FishGate への記録（キュー #831）
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（何度実行してもよい。保存済みのデータは変えない・消さない）。
--   画面の公開より先に実行する（実行前に画面が出ても、保存の表示・保存・「記録する」は出ないだけで、貼って見ることはこれまでどおりできる）。
-- 前提：20261208000000_account_base.sql と 20261216040000_collected_search.sql まで実行済みであること。
--   まだなら、このファイルはエラーで止まり、何も変わらない。
-- 注意：20261216010000・20261216020000・20261216040000 を後から流し直すと、記録の種類から pastel が落ちる。流し直したら、このファイルも流し直す。
-- 実行後の確認・戻し方：docs/development/pastel-page.md「保存（#831）」
--
-- pastel_pastes：1回貼るごとに1行。
--   book・chapter・verse・verse_end：特定した箇所（口語訳の番号。章全体は verse が null）
--   body：貼った文そのまま／head：その先頭60字（一覧用。body から自動で作る）
--   quotes：そのとき出会った引用 [{ id: 抜粋ID, status: 翻訳状態, grade: 'A'|'B' }]。訳文は持たない
-- どの行も user_id = auth.uid() の本人だけが読み書き・削除できる。無料の機能なので、FishGate の利用資格は見ない。
-- 匿名（anon）には何も許さない。退会で行も消える。

begin;

do $$ begin
  if to_regprocedure('public.touch_updated_at()') is null or to_regclass('public.collected_items') is null then
    raise exception '先に 20261208000000_account_base.sql を実行してください。何も変えていません。';
  end if;
end $$;

-- 出会った引用の形（check 制約の中では副問い合わせが使えないので関数にする）
create or replace function public.pastel_quotes_ok(q jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(q) is distinct from 'array' then false
    when jsonb_array_length(q) > 20 then false
    else not exists (
      select 1 from jsonb_array_elements(q) as e(v)
       where case when jsonb_typeof(v) is distinct from 'object' then true
         else coalesce(v ->> 'id', '') !~ '^PL-[A-Za-z0-9]{1,8}-[0-9]{4}$'
           or coalesce(v ->> 'status', '') !~ '^[a-z_]{1,40}$'
           or coalesce(v ->> 'grade', '') !~ '^[AB]$'
           or (v - 'id' - 'status' - 'grade') <> '{}'::jsonb
         end)
    end
$$;
revoke all on function public.pastel_quotes_ok(jsonb) from anon, public;
grant execute on function public.pastel_quotes_ok(jsonb) to authenticated;

create table if not exists public.pastel_pastes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book       text not null check (book ~ '^[1-3]?[A-Z]{2,3}$'),
  chapter    integer not null check (chapter between 1 and 150),
  verse      integer check (verse >= 1),
  verse_end  integer,
  body       text not null check (char_length(body) between 1 and 20000),
  head       text generated always as (left(body, 60)) stored,
  quotes     jsonb not null default '[]'::jsonb check (public.pastel_quotes_ok(quotes)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pastel_pastes_range check (verse_end is null or (verse is not null and verse_end > verse))
);
create index if not exists pastel_pastes_recent_idx on public.pastel_pastes (user_id, created_at desc);

drop trigger if exists pastel_pastes_touch on public.pastel_pastes;
create trigger pastel_pastes_touch before update on public.pastel_pastes
  for each row execute function public.touch_updated_at();

revoke all on public.pastel_pastes from anon, public;
grant select, insert, update, delete on public.pastel_pastes to authenticated;
alter table public.pastel_pastes enable row level security;
drop policy if exists pastel_pastes_own on public.pastel_pastes;
create policy pastel_pastes_own on public.pastel_pastes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- FishGate の記録（collected_items）に、PasteL の引用（kind = 'pastel'）を足す。
--   citation＝抜粋ID、body＝翻訳状態・出典つきの訳文（コピーと同じ形）。利用資格と本人限定は、この表の既存の方針のまま。
--   ほかの種類の形は変えない。
alter table public.collected_items drop constraint if exists collected_items_kind_check;
alter table public.collected_items add constraint collected_items_kind_check
  check (kind in ('word_card', 'memo', 'translation', 'parallel', 'xref', 'passage', 'search', 'pastel'));

alter table public.collected_items drop constraint if exists collected_items_shape;
alter table public.collected_items add constraint collected_items_shape check (
  (kind = 'word_card' and lemma is not null and body is null)
  or (kind in ('memo', 'translation') and body is not null)
  or (kind in ('parallel', 'xref') and citation is not null and char_length(citation) between 5 and 64 and body is null and lemma is null)
  or (kind = 'passage' and body is null and lemma is null and citation is null)
  or (kind = 'search' and citation is not null and char_length(citation) between 5 and 64 and lemma is null
      and body is not null and char_length(body) between 1 and 200)
  or (kind = 'pastel' and citation is not null and citation ~ '^PL-[A-Za-z0-9]{1,8}-[0-9]{4}$' and lemma is null and body is not null)
);

commit;
