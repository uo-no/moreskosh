-- FishGate の中心命題と、「この箇所の書き出し一覧」の選択（キュー #935）
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（何度実行してもよい。保存済みのデータは変えない・消さない）。
--   画面の公開より先でも後でもよい（実行前は、中心命題の欄が出ず、書き出しの選択がこの画面を開いている間だけになる。記録と書き出しは従来どおり動く）。
-- 前提：20261229000000_viewed_items_all_time.sql（#934）まで実行済みであること。まだなら、このファイルはエラーで止まり、何も変わらない。
-- 注意：20261229000000 以前のファイルを後から流し直すと、書き出しの関数が前の形（中心命題なし）に戻る。流し直したら、このファイルも流し直す。
-- 実行後の確認・戻し方：docs/development/fishgate-place-export-935.md
--
-- 箇所（書・章・開始節・終了節）ごとに1行。同じ書の別の範囲とは別の行で、中身を流用しない。
--   proposition：その箇所の中心命題（本人が書いた文だけ。空でもよい）
--   choice：書き出し一覧で本人が手で変えた選択だけ。{ "tr": [選んだ翻訳], "on": [入れた項目], "off": [外した項目] }
--     tr が無い＝初期値のまま（空の配列＝翻訳を入れない）。項目は識別子だけで、聖書本文・訳文・記録の中身は持たない。
--     手元の訳は訳名だけ（訳文は端末の外へ出さない）。
-- 命題と選択は別々に保存できる（送った列だけを上書きする upsert）。
-- どの行も user_id = auth.uid() の本人だけが読み書き・削除でき、FishGate の利用資格があるときだけ使える（#745 と同じ restrictive の方針）。
-- 匿名（anon）には何も許さない。退会で行も消える。

begin;

do $$ begin
  if to_regprocedure('public.has_fishgate_access()') is null or to_regprocedure('public.touch_updated_at()') is null
     or to_regprocedure('public.record_viewed_items(jsonb)') is null or to_regclass('public.prep_place_history') is null then
    raise exception '先に 20261229000000_viewed_items_all_time.sql までを実行してください。何も変えていません。';
  end if;
end $$;

create table if not exists public.place_drafts (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  book        text not null check (book ~ '^[1-3]?[A-Z]{2,3}$'),
  chapter     int  not null check (chapter between 1 and 200),
  verse_from  int  not null check (verse_from between 1 and 200),
  verse_to    int  not null check (verse_to between 1 and 200),
  proposition text  not null default '' check (char_length(proposition) <= 2000),
  choice      jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (user_id, book, chapter, verse_from, verse_to),
  constraint place_drafts_range check (verse_to >= verse_from),
  constraint place_drafts_choice check (
    case when jsonb_typeof(choice) = 'object' then
      (choice - array['tr', 'on', 'off']) = '{}'::jsonb
      and coalesce(jsonb_typeof(choice -> 'tr'), 'array') = 'array'
      and coalesce(jsonb_typeof(choice -> 'on'), 'array') = 'array'
      and coalesce(jsonb_typeof(choice -> 'off'), 'array') = 'array'
      and octet_length(choice::text) <= 400000
    else false end)
);
drop trigger if exists place_drafts_touch on public.place_drafts;
create trigger place_drafts_touch before update on public.place_drafts
  for each row execute function public.touch_updated_at();

revoke all on public.place_drafts from anon, public;
grant select, insert, update, delete on public.place_drafts to authenticated;
alter table public.place_drafts enable row level security;
drop policy if exists place_drafts_own on public.place_drafts;
create policy place_drafts_own on public.place_drafts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists place_drafts_fishgate on public.place_drafts;
create policy place_drafts_fishgate on public.place_drafts as restrictive for all to authenticated
  using ((select public.has_fishgate_access())) with check ((select public.has_fishgate_access()));

-- 書き出し専用の関数（#745〜#934）に、中心命題と選択を足す。ほかの5つは #934 のまま（資格は見ない。自分の行だけ）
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
        from public.place_drafts d where d.user_id = uid), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.export_my_fishgate_records() from anon, public;
grant execute on function public.export_my_fishgate_records() to authenticated;

commit;
