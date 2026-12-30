-- FishGate のワークスペース（説教準備1件）に、アウトラインを足す（キュー #960）
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する。途中で失敗したら何も変わらない。何度実行しても同じ結果になる。
--   画面の公開と、どちらが先でもよい（実行前の画面はアウトラインの欄を出さず、命題・記録・書き出しはこれまでどおり動く）。
-- 前提：20261230020000_prep_workspaces.sql（#958）まで実行済みであること。まだなら、このファイルはエラーで止まり、何も変わらない。
-- 注意：20261230020000 以前のファイルを後から流し直すと、書き出しの関数が前の形（アウトラインなし）に戻る。流し直したら、このファイルも流し直す。
-- 実行後の確認・戻し方：docs/development/fishgate-outline-960.md
--
-- prep_workspaces.outline：並び [{ "t": 本人の文, "v": 選んだ節 ["JHN.3.16", …] }]。null＝まだ書いていない。聖書本文は持たない
--   上限：10件・全体で 200,000 バイト（画面は1件の文を 1,000 字までにする）
-- 行ごとの権限（本人だけ・利用資格）は表の方針がそのまま効く。既存の行・列は書き換えない・消さない。

begin;

do $$ begin
  if to_regclass('public.prep_workspaces') is null or to_regclass('public.prep_workspace_places') is null then
    raise exception '先に 20261230020000_prep_workspaces.sql までを実行してください。何も変えていません。';
  end if;
end $$;

alter table public.prep_workspaces add column if not exists outline jsonb;
alter table public.prep_workspaces drop constraint if exists prep_workspaces_outline_check;
alter table public.prep_workspaces add constraint prep_workspaces_outline_check check (
  case when outline is null then true
       when jsonb_typeof(outline) <> 'array' then false
       else jsonb_array_length(outline) between 1 and 10 and octet_length(outline::text) <= 200000 end);

-- 書き出し専用の関数（#745〜#958）に、アウトラインを足す（資格は見ない。自分の行だけ）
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
               'place_from', c.place_from, 'place_to', c.place_to, 'workspace_id', c.workspace_id,
               'created_at', c.created_at, 'updated_at', c.updated_at)
             order by c.book, c.chapter, c.verse, c.created_at)
        from public.collected_items c where c.user_id = uid), '[]'::jsonb),
    'viewed', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', v.id, 'viewed_at', v.viewed_at, 'first_viewed_at', v.first_viewed_at, 'kind', v.kind,
               'book', v.book, 'chapter', v.chapter, 'verse', v.verse, 'verse_end', v.verse_end,
               'lemma', v.lemma, 'strong', v.strong, 'pos', v.pos, 'target', v.target, 'lane', v.lane)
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
        from public.prep_place_history h where h.user_id = uid), '[]'::jsonb),
    'place_drafts', coalesce((
      select jsonb_agg(jsonb_build_object(
               'book', d.book, 'chapter', d.chapter, 'verse_from', d.verse_from, 'verse_to', d.verse_to,
               'proposition', d.proposition, 'choice', d.choice, 'created_at', d.created_at, 'updated_at', d.updated_at)
             order by d.book, d.chapter, d.verse_from, d.verse_to)
        from public.place_drafts d where d.user_id = uid), '[]'::jsonb),
    'prep_workspaces', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', w.id, 'proposition', w.proposition, 'outline', w.outline, 'last_path', w.last_path, 'opened_at', w.opened_at, 'pinned_at', w.pinned_at, 'created_at', w.created_at,
               'places', coalesce((
                 select jsonb_agg(jsonb_build_object('path', p.path, 'choice', p.choice, 'added_at', p.added_at) order by p.added_at, p.path)
                   from public.prep_workspace_places p where p.user_id = uid and p.workspace_id = w.id), '[]'::jsonb))
             order by w.opened_at desc, w.id)
        from public.prep_workspaces w where w.user_id = uid), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.export_my_fishgate_records() from anon, public;
grant execute on function public.export_my_fishgate_records() to authenticated;

-- 画面から新しい列がすぐ見えるようにする
notify pgrst, 'reload schema';

commit;
