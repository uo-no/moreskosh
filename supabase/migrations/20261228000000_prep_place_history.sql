-- FishGate PC の左の面「最近開いた箇所」とピン留めのアカウント保存（キュー #930）
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（何度実行してもよい。保存済みのデータは変えない・消さない）。
--   画面の公開より先でも後でもよい（実行前は、左の面に履歴とピン留めが出ないだけで、ほかは従来どおり動く。実行した後に開いた箇所から残る）。
-- 前提：20261222020000_saved_lookups.sql まで実行済みであること。まだなら、このファイルはエラーで止まり、何も変わらない。
-- 注意：20261222010000・20261222020000 を後から流し直すと、書き出しの関数が前の形（履歴なし）に戻る。流し直したら、このファイルも流し直す。
-- 実行後の確認・戻し方：docs/development/fishgate-pc-side-930.md
--
-- prep_places（1人1行）は変えない。recent は「訳文のある章」で最大5件（DB の制約）、開いた箇所は last_path の1つだけなので、
-- 件数を限らない履歴とピン留めを入れる場所が無い。そこで、箇所ごとに1行の表を足す。
--   path：箇所URLのパス（例：/prep/luk/1-1-2）。同じ箇所は1行だけ（開き直すと opened_at を上書き）
--   opened_at：最後に開いた時刻／pinned_at：ピン留めした時刻（null＝ピン留めしていない）
--   本文・訳文・記録の中身は持たない。件数の上限は無い。分析には使わない。
-- どの行も user_id = auth.uid() の本人だけが読み書き・削除でき、FishGate の利用資格があるときだけ使える（#745 と同じ restrictive の方針）。
-- 匿名（anon）には何も許さない。退会で行も消える。

begin;

do $$ begin
  if to_regprocedure('public.has_fishgate_access()') is null or to_regclass('public.saved_lookups') is null then
    raise exception '先に 20261222010000_fishgate_access_rls.sql と 20261222020000_saved_lookups.sql を実行してください。何も変えていません。';
  end if;
end $$;

create table if not exists public.prep_place_history (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  path       text not null check (char_length(path) <= 64 and path ~ '^/prep/[1-3]?[a-z]{2,3}/[0-9]+(-[0-9]+){0,3}$'),
  opened_at  timestamptz not null default now(),
  pinned_at  timestamptz,
  primary key (user_id, path)
);
create index if not exists prep_place_history_recent on public.prep_place_history (user_id, opened_at desc, path);

revoke all on public.prep_place_history from anon, public;
grant select, insert, update, delete on public.prep_place_history to authenticated;
alter table public.prep_place_history enable row level security;
drop policy if exists prep_place_history_own on public.prep_place_history;
create policy prep_place_history_own on public.prep_place_history for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists prep_place_history_fishgate on public.prep_place_history;
create policy prep_place_history_fishgate on public.prep_place_history as restrictive for all to authenticated
  using ((select public.has_fishgate_access())) with check ((select public.has_fishgate_access()));

-- 書き出し専用の関数（#745・#752）に、開いた箇所の履歴を足す。ほかの4つは #752 のまま（資格は見ない。自分の行だけ）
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
        from public.saved_lookups s where s.user_id = uid), '[]'::jsonb),
    'prep_place_history', coalesce((
      select jsonb_agg(jsonb_build_object('path', h.path, 'opened_at', h.opened_at, 'pinned_at', h.pinned_at) order by h.opened_at desc, h.path)
        from public.prep_place_history h where h.user_id = uid), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.export_my_fishgate_records() from anon, public;
grant execute on function public.export_my_fishgate_records() to authenticated;

commit;
