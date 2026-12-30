-- FishGate のワークスペースを「説教準備1件」の単位にし、箇所を複数持てるようにする（キュー #958）
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する。途中で失敗したら何も変わらない。
--   画面の公開の後に実行する（先に実行すると、公開までの間に開いた箇所が新しい表に入らない。そのときは公開の後にもう一度実行すれば足される）。
--   実行前でも画面は動く（これまでどおり、箇所ごとの表示・保存になる）。
-- 前提：20261230010000_collected_place.sql（#953）まで実行済みであること。まだなら、このファイルはエラーで止まり、何も変わらない。
-- 注意：20261230000000 以前のファイルを後から流し直すと、書き出しの関数が前の形（ワークスペースなし）に戻る。流し直したら、このファイルも流し直す。
-- 実行後の確認・戻し方：docs/development/fishgate-workspaces-958.md
--
-- prep_workspaces：1行＝説教準備1件
--   id：画面が作る10字の番号（URL の ?ws=。利用者ごとに一意）／proposition：中心命題（null＝まだこの単位で書いていない）
--   last_path：中で最後に開いた箇所／opened_at：最後に開いた時刻／pinned_at：ピン留めした時刻
-- prep_workspace_places：その中の箇所。1行＝1箇所。並びは added_at
--   path：箇所URLのパス（prep_place_history と同じ形）／choice：書き出しで本人が手で変えた選択。章ごと { "3": { "tr": [], "on": [], "off": [] } }。null＝まだ変えていない
-- collected_items.workspace_id：記録を作ったワークスペース。null＝以前の記録・ワークスペースの外で作った記録で、範囲の合うどのワークスペースでも見える
-- 既存の表（prep_place_history・place_drafts・collected_items）の行は書き換えない・消さない。
-- どの行も本人だけが、FishGate の利用資格があるときだけ使える（#745 と同じ restrictive の方針）。匿名には何も許さない。退会で消える。

begin;

do $$ begin
  if to_regprocedure('public.has_fishgate_access()') is null or to_regprocedure('public.touch_updated_at()') is null
     or to_regclass('public.prep_places') is null or to_regclass('public.prep_place_history') is null or to_regclass('public.place_drafts') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'collected_items' and column_name = 'place_to') then
    raise exception '先に 20261230010000_collected_place.sql までを実行してください。何も変えていません。';
  end if;
end $$;

create table if not exists public.prep_workspaces (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id          text not null check (id ~ '^[a-z0-9]{10}$'),
  proposition text check (char_length(proposition) <= 2000),
  last_path   text check (char_length(last_path) <= 64 and last_path ~ '^/prep/[1-3]?[a-z]{2,3}/[0-9]+(-[0-9]+){0,3}$'),
  opened_at   timestamptz not null default now(),
  pinned_at   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists prep_workspaces_recent on public.prep_workspaces (user_id, opened_at desc, id);
drop trigger if exists prep_workspaces_touch on public.prep_workspaces;
create trigger prep_workspaces_touch before update on public.prep_workspaces
  for each row execute function public.touch_updated_at();

create table if not exists public.prep_workspace_places (
  user_id      uuid not null default auth.uid(),
  workspace_id text not null,
  path         text not null check (char_length(path) <= 64 and path ~ '^/prep/[1-3]?[a-z]{2,3}/[0-9]+(-[0-9]+){0,3}$'),
  choice       jsonb check (choice is null or (jsonb_typeof(choice) = 'object' and octet_length(choice::text) <= 400000)),
  added_at     timestamptz not null default now(),
  primary key (user_id, workspace_id, path),
  foreign key (user_id, workspace_id) references public.prep_workspaces (user_id, id) on delete cascade
);

alter table public.collected_items
  add column if not exists workspace_id text check (workspace_id is null or workspace_id ~ '^[a-z0-9]{10}$');

do $$
declare t text;
begin
  foreach t in array array['prep_workspaces', 'prep_workspace_places'] loop
    execute format('revoke all on public.%I from anon, public', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_own', t);
    execute format('create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t || '_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_fishgate', t);
    execute format('create policy %I on public.%I as restrictive for all to authenticated using ((select public.has_fishgate_access())) with check ((select public.has_fishgate_access()))', t || '_fishgate', t);
  end loop;
end $$;

-- 移行：これまでの「箇所1つ＝ワークスペース1つ」を、箇所1つのワークスペースとして写す（元の行は残す）。
--   番号はパスから決めるので、もう一度流しても二重にならない。すでにどれかのワークスペースに入っている箇所は写さない。
--   履歴に無く、中心命題だけがある箇所も写す（「続きからと履歴を消す」より前に書いたものは出さない。その箇所を開けば命題は出る）。
--   中心命題も写す。章全体・章またぎの箇所は範囲がパスから決まらないので空（null）のまま写し、画面がその箇所を開いたときに引き継ぐ。
with src as (
  select h.user_id, h.path, h.opened_at, h.pinned_at from public.prep_place_history h
  union all
  select d.user_id, q.path, d.updated_at, null
    from public.place_drafts d
    cross join lateral (select '/prep/' || lower(d.book) || '/' || d.chapter || '-' || d.verse_from
                             || case when d.verse_to > d.verse_from then '-' || d.verse_to else '' end as path) q
    left join public.prep_places p on p.user_id = d.user_id
   where btrim(d.proposition) <> '' and (p.cleared_at is null or d.updated_at > p.cleared_at)
     and not exists (select 1 from public.prep_place_history h where h.user_id = d.user_id
                      and (h.path = q.path or (d.verse_from = 1 and h.path = '/prep/' || lower(d.book) || '/' || d.chapter)))
), fresh as (
  select s.* from src s
   where not exists (select 1 from public.prep_workspace_places w where w.user_id = s.user_id and w.path = s.path)
), ins as (
  insert into public.prep_workspaces (user_id, id, proposition, last_path, opened_at, pinned_at, created_at)
  select f.user_id, substr(md5(f.path), 1, 10),
         (select d.proposition from public.place_drafts d
           where d.user_id = f.user_id and btrim(d.proposition) <> '' and char_length(d.proposition) <= 2000
             and f.path = '/prep/' || lower(d.book) || '/' || d.chapter || '-' || d.verse_from || case when d.verse_to > d.verse_from then '-' || d.verse_to else '' end),
         f.path, f.opened_at, f.pinned_at, f.opened_at from fresh f
  on conflict do nothing
  returning user_id, id, last_path, created_at
)
insert into public.prep_workspace_places (user_id, workspace_id, path, added_at)
select user_id, id, last_path, created_at from ins
on conflict do nothing;

-- 書き出し専用の関数（#745〜#935）に、ワークスペースと、記録の範囲・ワークスペースを足す（資格は見ない。自分の行だけ）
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
               'id', w.id, 'proposition', w.proposition, 'last_path', w.last_path, 'opened_at', w.opened_at, 'pinned_at', w.pinned_at, 'created_at', w.created_at,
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

commit;
