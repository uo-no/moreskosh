-- FishGate「調べる」の保存した探し方のアカウント保存（キュー #752）
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（何度実行してもよい。保存済みのデータは変えない・消さない）。
--   画面の公開より先でも後でもよい（実行前は、保存した探し方はこれまでどおり端末だけに残る。実行後に「調べる」を開くと、端末の分がアカウントに入る）。
-- 前提：20261222010000_fishgate_access_rls.sql（public.has_fishgate_access・export_my_fishgate_records）を実行済みであること。
--   まだなら、このファイルはエラーで止まり、何も変わらない。先にそちらを実行する。
-- 注意：20261222010000 を後から流し直すと、書き出しの関数が前の形（保存した探し方なし）に戻る。流し直したら、このファイルも流し直す。
-- 実行後の確認・戻し方：docs/development/fishgate-lookup.md「保存のアカウント化（#752）」
--
-- 1件1行。id は条件から決まる短い文字列（画面側で作る。同じ条件なら、どの端末で保存しても同じ行になる）。
--   name：利用者が付けた名前（空でもよい）／q：条件（見出し語・語義・形・関係・範囲など）／ord：一覧の並び順
--   聖書本文・調べた結果・「最近の探し方」は持たない。結果の記録（collected_items の kind = 'search'）とは別のもの。
-- どの行も user_id = auth.uid() の本人だけが読み書き・削除でき、FishGate の利用資格があるときだけ使える（#745 と同じ restrictive の方針）。
-- 匿名（anon）には何も許さない。退会で行も消える。

begin;

do $$ begin
  if to_regprocedure('public.has_fishgate_access()') is null or to_regprocedure('public.export_my_fishgate_records()') is null then
    raise exception '先に 20261222010000_fishgate_access_rls.sql を実行してください（has_fishgate_access がありません）。何も変えていません。';
  end if;
end $$;

create table if not exists public.saved_lookups (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null check (id ~ '^[a-z0-9]{1,24}$'),
  name       text not null default '' check (char_length(name) <= 60),
  q          jsonb not null check (jsonb_typeof(q) = 'object' and octet_length(q::text) <= 65536),
  ord        integer not null default 0 check (ord >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

drop trigger if exists saved_lookups_touch on public.saved_lookups;
create trigger saved_lookups_touch before update on public.saved_lookups
  for each row execute function public.touch_updated_at();

revoke all on public.saved_lookups from anon, public;
grant select, insert, update, delete on public.saved_lookups to authenticated;
alter table public.saved_lookups enable row level security;
drop policy if exists saved_lookups_own on public.saved_lookups;
create policy saved_lookups_own on public.saved_lookups for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists saved_lookups_fishgate on public.saved_lookups;
create policy saved_lookups_fishgate on public.saved_lookups as restrictive for all to authenticated
  using ((select public.has_fishgate_access())) with check ((select public.has_fishgate_access()));

-- 書き出し専用の関数（#745）に、保存した探し方を足す。ほかの3つは #745 のまま（資格は見ない。自分の行だけ）
create or replace function public.export_my_fishgate_records()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  return jsonb_build_object(
    'collected', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'kind', c.kind, 'book', c.book, 'chapter', c.chapter, 'verse', c.verse, 'verse_end', c.verse_end,
               'lemma', c.lemma, 'strong', c.strong, 'sense_no', c.sense_no, 'citation', c.citation, 'body', c.body,
               'created_at', c.created_at, 'updated_at', c.updated_at)
             order by c.book, c.chapter, c.verse, c.created_at)
        from public.collected_items c where c.user_id = uid), '[]'::jsonb),
    'viewed', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', v.id, 'viewed_at', v.viewed_at, 'book', v.book, 'chapter', v.chapter, 'verse', v.verse,
               'lemma', v.lemma, 'strong', v.strong, 'lane', v.lane)
             order by v.viewed_at desc, v.id desc)
        from public.viewed_items v where v.user_id = uid), '[]'::jsonb),
    'prep_places', (
      select jsonb_build_object('last_path', p.last_path, 'last_at', p.last_at, 'recent', p.recent, 'cleared_at', p.cleared_at)
        from public.prep_places p where p.user_id = uid),
    'saved_lookups', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'q', s.q, 'ord', s.ord, 'created_at', s.created_at) order by s.ord, s.created_at)
        from public.saved_lookups s where s.user_id = uid), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.export_my_fishgate_records() from anon, public;
grant execute on function public.export_my_fishgate_records() to authenticated;

commit;
