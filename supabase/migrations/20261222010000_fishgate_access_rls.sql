-- FishGate の利用資格をサーバー側（RLS）でも判定する（キュー #745）
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（何度実行してもよい。データは変えない・消さない）。
-- 実行の順：マージ → 本番に新しい account.js が出たことを確認 → このファイルを実行。
--   （先に実行すると、利用が終わった方の書き出しが空になる。新しい account.js は、このファイルの実行前でも従来どおり動く）
-- 前提（すべて実行済みであること）：20261208000000_account_base・20261209010000_student_declaration・20261209030000_billing・
--   20261212000000_monitor_grant・20261215000000_trial_grant・20261222000000_prep_places。欠けていればエラーで止まり、何も変わらない。
-- 実行前の確認・実行後の確認・戻し方：docs/development/fishgate-access-rls.md
--
-- 原則
--   - 資格の条件は画面側（public/assets/js/account.js の Account.prepAccess()）の写し：モニター付与・学生の申告・有効なサブスク・無料トライアルの
--     どれか1つ。条件ごとの規則は既存の関数（is_monitor・is_student・has_active_subscription・is_trial）をそのまま使い、ここで書き直さない。
--     prepAccess() に条件を足す・外すときは、has_fishgate_access() も同時に直す。
--   - 対象は FishGate だけが使う表：collected_items・viewed_items・prep_places。
--     highlights（読書モードの無料の線）・user_settings（共通の設定同期）は対象にしない。
--   - 既存の本人限定の方針（user_id = auth.uid()）には触れず、restrictive（AND で効く）方針を1つずつ足す。
--     別の名前なので、古いマイグレーションを流し直して本人限定の方針が作り直されても、資格の条件は外れない。
--   - 資格が無い間も行は残る（読めない・書けないだけ）。資格を得れば再び読める。退会による削除は従来どおり。
--   - 自分の持ち物の書き出しは、利用が終わった後もできる（/terms 5・7、/privacy 6・8 の約束）。表は閉じるので、書き出し専用の関数で返す。

begin;

-- 今の利用者に FishGate の資格があるか。未ログインは false
create or replace function public.has_fishgate_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
     and (public.is_monitor() or public.is_student() or public.has_active_subscription() or public.is_trial());
$$;
revoke all on function public.has_fishgate_access() from anon, public;
grant execute on function public.has_fishgate_access() to authenticated;   -- 方針の中で利用者の権限で呼ばれるため必要

drop policy if exists collected_items_fishgate on public.collected_items;
create policy collected_items_fishgate on public.collected_items as restrictive for all to authenticated
  using ((select public.has_fishgate_access())) with check ((select public.has_fishgate_access()));

drop policy if exists viewed_items_fishgate on public.viewed_items;
create policy viewed_items_fishgate on public.viewed_items as restrictive for all to authenticated
  using ((select public.has_fishgate_access())) with check ((select public.has_fishgate_access()));

drop policy if exists prep_places_fishgate on public.prep_places;
create policy prep_places_fishgate on public.prep_places as restrictive for all to authenticated
  using ((select public.has_fishgate_access())) with check ((select public.has_fishgate_access()));

-- 書き出し専用：自分の記録・見たもの・続きから を1つの JSON で返す（資格は見ない。読み取りだけで、他人の行は返さない）。
-- 列と並びは account.js の collected.listAll()・viewed.list()・prepPlaces.get() と同じ。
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
        from public.prep_places p where p.user_id = uid)
  );
end;
$$;
revoke all on function public.export_my_fishgate_records() from anon, public;
grant execute on function public.export_my_fishgate_records() to authenticated;

commit;
