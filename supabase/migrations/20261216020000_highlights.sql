-- FishGate Phase A・A2：ハイライト連動（キュー #692）
--
-- 1. ハイライトの別表 public.highlights を新設する（collected_items には混ぜない。本人決定 2026-12-16）。
--    ハイライトは本文への注釈層（引く・消す・色替えの書き込みが頻繁）。記録（collected_items）は「＋ 記録する」で選んで入れたものの置き場所で、性質が違う。
--    1行＝1つの線：箇所（書・章・節）、対象（語単位ならトークン位置 token_start〜token_end、節単位なら両方 null）、色、作成・更新時刻。
--    surface：語単位のとき、その位置の語の表層形（bible_data の text を空白でつないだもの）。照合の材料（トークン位置がデータ更新でずれたときに確かめるため）。
--      聖書本文の節を写したものではない（語単位の線の語だけ。節単位では持たない）。
--    promoted_item_id：「＋ 記録する」で作った記録（collected_items の行）。昇格済みの印。記録を外すと null に戻る（on delete set null）。
--    色の意味づけ（ラベル）は持たない（本人決定：色だけを運ぶ。ラベル欄も先回りで足さない）。
--    同じ対象（書・章・節・トークン位置）には1行だけ（読書モードの端末保存と同じ：1つの対象に色は1つ）。
-- 2. collected_items の kind に passage（ハイライトから記録した節）を加える。
--    節単位のハイライト・複数語の範囲のハイライトを「＋ 記録する」で昇格したときの記録。箇所（book・chapter・verse）だけを持ち、本文・見出し語・表記は持たない。
--    1語のハイライトの昇格は、既存の語カード（word_card）として作る（形は変えない）。
--
-- 何度実行してもよい（表・索引・方針・制約は「無ければ作る／作り直す」。データは変えない）。
-- 注意：この後に 20261216010000_collected_links.sql（#685）を流し直すと kind の check から passage が落ちる。流し直したときはこのファイルも続けて流す。
-- 実行の順：PR 作成 → 本人が Supabase の SQL Editor でこのファイルの全文を実行 → 確認の後にマージ（表が無い状態で本番のコードが先に出ないようにする）。

-- ───────── 1. ハイライト ─────────
create table if not exists public.highlights (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book             text not null check (char_length(book) between 1 and 16),   -- 書名コード（例：LUK）
  chapter          integer not null check (chapter >= 1),
  verse            integer not null check (verse >= 1),
  token_start      integer check (token_start is null or token_start >= 1),     -- 語単位：節の中のトークン位置（bible_data の tokenIndex）。節単位は null
  token_end        integer,
  color            text not null check (color in ('yellow', 'blue', 'green', 'red')),
  surface          text check (surface is null or char_length(surface) <= 400),
  promoted_item_id uuid references public.collected_items (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint highlights_target check (
    (token_start is null and token_end is null and surface is null)
    or (token_start is not null and token_end is not null and token_end >= token_start)
  ),
  constraint highlights_one_per_target unique nulls not distinct (user_id, book, chapter, verse, token_start, token_end)
);
create index if not exists highlights_place_idx on public.highlights (user_id, book, chapter, verse);

drop trigger if exists highlights_touch on public.highlights;
create trigger highlights_touch before update on public.highlights
  for each row execute function public.touch_updated_at();

revoke all on public.highlights from anon, public;
grant select, insert, update, delete on public.highlights to authenticated;
alter table public.highlights enable row level security;
drop policy if exists highlights_own on public.highlights;
create policy highlights_own on public.highlights for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 昇格の印は自分の記録だけを指せる（他人の記録の id を書けないように）
create or replace function public.highlights_check_promoted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.promoted_item_id is not null and not exists (
    select 1 from public.collected_items c where c.id = new.promoted_item_id and c.user_id = new.user_id
  ) then
    raise exception 'promoted_item_id は自分の記録だけを指せます' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function public.highlights_check_promoted() from public, anon, authenticated;
drop trigger if exists highlights_promoted_own on public.highlights;
create trigger highlights_promoted_own before insert or update of promoted_item_id on public.highlights
  for each row execute function public.highlights_check_promoted();

-- ───────── 2. 記録の種類に passage（ハイライトから記録した節）を加える ─────────
alter table public.collected_items drop constraint if exists collected_items_kind_check;
alter table public.collected_items add constraint collected_items_kind_check
  check (kind in ('word_card', 'memo', 'translation', 'parallel', 'xref', 'passage'));

alter table public.collected_items drop constraint if exists collected_items_shape;
alter table public.collected_items add constraint collected_items_shape check (
  (kind = 'word_card' and lemma is not null and body is null)
  or (kind in ('memo', 'translation') and body is not null)
  or (kind in ('parallel', 'xref') and citation is not null and char_length(citation) between 5 and 64 and body is null and lemma is null)
  or (kind = 'passage' and body is null and lemma is null and citation is null)
);
