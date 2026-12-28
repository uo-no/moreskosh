-- FishGate の閲覧履歴「見たもの」を、全期間・1項目1行に作り直す（キュー #934）
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（何度実行してもよい）。
--   画面の公開（マージ）の後に実行する。実行前でも画面は従来どおり動く（新約の語だけが、直近200件まで残る）。
-- 前提：20261228000000_prep_place_history.sql まで実行済みであること。まだなら、このファイルはエラーで止まり、何も変わらない。
-- 注意：20261222010000・20261222020000・20261228000000 を後から流し直すと、書き出しの関数が前の形に戻る。流し直したら、このファイルも流し直す。
-- 実行前後の確認・戻し方：docs/development/fishgate-viewed-934.md
--
-- すること
--   1. 「新しい200件だけを残す」トリガーと関数をやめる。
--   2. 既存の行を、書・章・節・見出し語・Strong 番号ごとに1行へまとめる（最初に見た日時＝いちばん古い日時、最後に見た日時＝いちばん新しい日時）。
--      まとめた行の pos（語の位置）は null のまま＝「その節のその語のどれか」。どの出現かは推測で決めない。
--   3. 種類を広げる列を足す。本文・訳文・辞書の説明・メモを入れる列は作らない。
--        kind：word＝新約の語／lxx_word＝七十人訳の語／variant＝本文の違い／parallel＝並行箇所／xref＝相互参照
--        verse・verse_end：項目の付く節（またがるときだけ verse_end。章の中だけ）
--        pos：その節の何番目の語か（1から。lxx_word では七十人訳の節の中で数える）
--        target：対象の識別子。lxx_word＝七十人訳の「章:節」、variant＝読みの内容から作る16進14桁、parallel・xref＝行き先の箇所（例：MRK 1:2-3）
--        first_viewed_at：最初に見た日時。viewed_at は最後に見た日時
--        lane：前の形の行に残る「見た面」。新しい記録では入れない（面が違っても同じ項目は1行にするため）
--   4. 記録は record_viewed_items() で行う（無ければ作り、あれば viewed_at だけを今にする）。日時はサーバーが付ける。
-- 本人の行だけ・FishGate の利用資格があるときだけ、は前のまま（#745 の restrictive の方針 viewed_items_fishgate に触れない）。

begin;

do $$ begin
  if to_regprocedure('public.has_fishgate_access()') is null or to_regclass('public.prep_place_history') is null then
    raise exception '先に 20261228000000_prep_place_history.sql までを実行してください。何も変えていません。';
  end if;
end $$;

-- まとめている間に新しい行が入らないようにする（読み込みは止めない）
lock table public.viewed_items in share row exclusive mode;

drop trigger if exists viewed_items_trim on public.viewed_items;
drop function if exists public.trim_viewed_items();

alter table public.viewed_items
  add column if not exists first_viewed_at timestamptz,
  add column if not exists kind text not null default 'word',
  add column if not exists verse_end integer,
  add column if not exists pos integer,
  add column if not exists target text;

-- 同じ項目を、いちばん新しい行へまとめる
with g as (
  select id,
         min(coalesce(first_viewed_at, viewed_at)) over w as first_at,
         row_number() over (partition by user_id, book, chapter, verse, kind, target, lemma, strong, pos order by viewed_at desc, id desc) as n
    from public.viewed_items
  window w as (partition by user_id, book, chapter, verse, kind, target, lemma, strong, pos)
), gone as (
  delete from public.viewed_items v using g where g.id = v.id and g.n > 1
)
update public.viewed_items v set first_viewed_at = g.first_at
  from g where g.id = v.id and g.n = 1 and v.first_viewed_at is distinct from g.first_at;

alter table public.viewed_items
  alter column first_viewed_at set default now(),
  alter column first_viewed_at set not null;

-- 種類ごとの形。識別子は決まった形だけを受け付ける（本文や自由な文を入れられないように）
alter table public.viewed_items drop constraint if exists viewed_items_shape;
alter table public.viewed_items add constraint viewed_items_shape check (
  (verse_end is null or verse_end > verse) and (pos is null or pos >= 1)
  and case kind
    when 'word'     then target is null and verse_end is null
    when 'lxx_word' then target is not null and target ~ '^(prologue|[0-9]{1,3}):[0-9]{1,3}[a-z]?$' and pos is not null and strong is null and lane is null
    when 'variant'  then target is not null and target ~ '^[0-9a-f]{14}$' and num_nonnulls(lemma, strong, pos, lane) = 0
    when 'parallel' then target is not null and target ~ '^[1-3]?[A-Z]{2,3} [0-9][0-9:;, -]{0,60}$' and num_nonnulls(lemma, strong, pos, lane) = 0
    when 'xref'     then target is not null and target ~ '^[1-3]?[A-Z]{2,3} [0-9][0-9:;, -]{0,60}$' and num_nonnulls(lemma, strong, pos, lane) = 0
    else false
  end
);

-- 1項目1行。範囲を読むとき（利用者・書・章・節）にもこの索引が効く
create unique index if not exists viewed_items_one_per_item
  on public.viewed_items (user_id, book, chapter, verse, kind, target, lemma, strong, pos) nulls not distinct;

-- 見直したときに書き換えられるのは「最後に見た日時」だけ
revoke update on public.viewed_items from authenticated;
grant update (viewed_at) on public.viewed_items to authenticated;
drop policy if exists viewed_own_update on public.viewed_items;
create policy viewed_own_update on public.viewed_items for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- 見たものを残す。items：[{ kind, book, chapter, verse, verse_end?, lemma?, strong?, pos?, target? }]。利用者の権限で動く（RLS がそのまま効く）
create or replace function public.record_viewed_items(items jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) > 100 then
    raise exception 'items must be an array of at most 100' using errcode = '22023';
  end if;
  insert into public.viewed_items (kind, book, chapter, verse, verse_end, lemma, strong, pos, target)
  select distinct on (x.kind, x.book, x.chapter, x.verse, x.target, x.lemma, x.strong, x.pos)
         x.kind, x.book, x.chapter, x.verse, x.verse_end, x.lemma, x.strong, x.pos, x.target
    from jsonb_to_recordset(items) as x(kind text, book text, chapter integer, verse integer, verse_end integer, lemma text, strong text, pos integer, target text)
  on conflict (user_id, book, chapter, verse, kind, target, lemma, strong, pos) do update set viewed_at = now();
end;
$$;
revoke all on function public.record_viewed_items(jsonb) from anon, public;
grant execute on function public.record_viewed_items(jsonb) to authenticated;

-- 書き出し専用の関数（#745・#752・#930）の「見たもの」に、足した列を入れる。ほかは #930 のまま（資格は見ない。自分の行だけ）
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
        from public.prep_place_history h where h.user_id = uid), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.export_my_fishgate_records() from anon, public;
grant execute on function public.export_my_fishgate_records() to authenticated;

commit;
