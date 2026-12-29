-- アカウント基盤（キュー #580）：利用者別保存のテーブル・RLS・Storage・退会／最終利用日時の RPC
--
-- 適用方法：Supabase 管理画面の SQL Editor にこのファイル全体を貼って1回実行する（docs/development/account-base.md「適用手順」）。
-- 何度実行しても同じ結果になるよう、create は if not exists／or replace、policy は drop してから作る。
--
-- 原則
--   - どのテーブルも user_id = auth.uid() の行だけを読み書きできる（RLS）。匿名（anon）には何も許さない。
--   - 利用者の削除（auth.users の行の削除）で、預かったデータの行はすべて消える（on delete cascade）。
--   - 決済情報は持たない。本文（聖書テキスト）のコピーは持たない（語カードは見出し語・Strong・語義番号・引用ポインタだけ）。
--   - Secret key（service_role）は使わない。ブラウザは Publishable key＋利用者のログインで、この RLS の範囲だけを操作する。

-- ───────── 利用者の付帯情報（最終利用日時） ─────────
create table if not exists public.profiles (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  created_at     timestamptz not null default now(),
  last_active_at timestamptz not null default now()  -- 長期未使用（3年）の判定の材料。無活動30日の判定は各端末側で行う
);

-- 利用者が作られたら付帯情報の行を作る
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────── 枠1「集めたもの」：語カード／自分のメモ／自分の訳文（箇所ごとに束ねる） ─────────
create table if not exists public.collected_items (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('word_card', 'memo', 'translation')),
  book       text not null check (char_length(book) between 1 and 16),  -- 書名コード（例：ROM）
  chapter    integer not null check (chapter >= 1),
  verse      integer not null check (verse >= 1),
  verse_end  integer check (verse_end is null or verse_end >= verse),    -- 範囲のとき（任意）
  lemma      text,       -- 語カード：見出し語
  strong     text,       -- 語カード：Strong 番号（例：G2098）
  sense_no   text,       -- 語カード：語義番号
  citation   text,       -- 語カード：引用ポインタ（例：「NTSJA 2026年版 p.○○」）。本文のコピーは持たない
  body       text check (body is null or char_length(body) <= 20000),   -- メモ・自分の訳文の本文（利用者自身が書いたもの）
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint collected_items_shape check (
    (kind = 'word_card' and lemma is not null and body is null)
    or (kind in ('memo', 'translation') and body is not null)
  )
);
create index if not exists collected_items_place_idx on public.collected_items (user_id, book, chapter, verse);

-- ───────── 枠2「見たもの」：日時・箇所・語・レーンのみ。上限200件（古いものから自動で間引く） ─────────
create table if not exists public.viewed_items (
  id        bigint generated always as identity primary key,
  user_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  viewed_at timestamptz not null default now(),
  book      text not null check (char_length(book) between 1 and 16),
  chapter   integer not null check (chapter >= 1),
  verse     integer not null check (verse >= 1),
  lemma     text,
  strong    text,
  lane      text check (lane is null or char_length(lane) <= 64)
);
create index if not exists viewed_items_user_time_idx on public.viewed_items (user_id, viewed_at desc, id desc);

create or replace function public.trim_viewed_items()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.viewed_items v
   where v.user_id = new.user_id
     and v.id not in (
       select k.id from public.viewed_items k
        where k.user_id = new.user_id
        order by k.viewed_at desc, k.id desc
        limit 200
     );
  return null;
end;
$$;

-- #934（20261229000000_viewed_items_all_time.sql）で200件の上限はなくなった。その後にこのファイルを流し直しても、
-- トリガーを付け直さない（付け直すと、次に語を選んだときに古い履歴が消える）。
drop trigger if exists viewed_items_trim on public.viewed_items;
do $$ begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'viewed_items' and column_name = 'first_viewed_at') then
    create trigger viewed_items_trim
      after insert on public.viewed_items
      for each row execute function public.trim_viewed_items();
  end if;
end $$;

-- ───────── 設定同期：レーン構成のプリセット・表示設定（資産とは別枠） ─────────
create table if not exists public.user_settings (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key        text not null check (key ~ '^[a-z0-9_.-]{1,64}$'),  -- 例：prep.compare_config
  value      jsonb not null check (pg_column_size(value) <= 65536),
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- ───────── /pdf 生成履歴（日時・対象箇所）＋ PDF 実体（Storage の pdf-exports/{user_id}/…） ─────────
create table if not exists public.pdf_history (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at   timestamptz not null default now(),
  target_label text not null check (char_length(target_label) <= 300),  -- 対象箇所の表示名（冊子の題）
  target_url   text check (target_url is null or char_length(target_url) <= 2000),  -- 再生成用の /pdf?url=…
  pages        integer check (pages is null or pages >= 0),
  pdf_path     text check (pdf_path is null or char_length(pdf_path) <= 300)  -- Storage 上のパス（PDF 実体を保存したときだけ）
);
create index if not exists pdf_history_user_time_idx on public.pdf_history (user_id, created_at desc);

-- updated_at の自動更新
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists collected_items_touch on public.collected_items;
create trigger collected_items_touch before update on public.collected_items
  for each row execute function public.touch_updated_at();
drop trigger if exists user_settings_touch on public.user_settings;
create trigger user_settings_touch before update on public.user_settings
  for each row execute function public.touch_updated_at();

-- ───────── 権限（Data API）と RLS ─────────
revoke all on public.profiles, public.collected_items, public.viewed_items, public.user_settings, public.pdf_history from anon, public;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.collected_items to authenticated;
grant select, insert, delete on public.viewed_items to authenticated;  -- 枠2は書き込み（編集）させない：update は許さない
grant select, insert, update, delete on public.user_settings to authenticated;
grant select, insert, delete on public.pdf_history to authenticated;

alter table public.profiles        enable row level security;
alter table public.collected_items enable row level security;
alter table public.viewed_items    enable row level security;
alter table public.user_settings   enable row level security;
alter table public.pdf_history     enable row level security;

drop policy if exists profiles_own_select on public.profiles;
create policy profiles_own_select on public.profiles for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists profiles_own_update on public.profiles;
create policy profiles_own_update on public.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists collected_own on public.collected_items;
create policy collected_own on public.collected_items for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists viewed_own_select on public.viewed_items;
create policy viewed_own_select on public.viewed_items for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists viewed_own_insert on public.viewed_items;
create policy viewed_own_insert on public.viewed_items for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists viewed_own_delete on public.viewed_items;
create policy viewed_own_delete on public.viewed_items for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists settings_own on public.user_settings;
create policy settings_own on public.user_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists pdf_history_own_select on public.pdf_history;
create policy pdf_history_own_select on public.pdf_history for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists pdf_history_own_insert on public.pdf_history;
create policy pdf_history_own_insert on public.pdf_history for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists pdf_history_own_delete on public.pdf_history;
create policy pdf_history_own_delete on public.pdf_history for delete to authenticated using (user_id = (select auth.uid()));

-- ───────── Storage：生成した冊子（非公開バケツ。自分のフォルダ {user_id}/ の中だけ） ─────────
-- #591：/pdf は PDF ファイルを作らない（ブラウザの印刷で PDF にする）ため、保存するのは冊子の印刷用 HTML（text/html）。PDF（application/pdf）も受け付ける。
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pdf-exports', 'pdf-exports', false, 20971520, array['application/pdf', 'text/html'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists pdf_exports_own_select on storage.objects;
create policy pdf_exports_own_select on storage.objects for select to authenticated
  using (bucket_id = 'pdf-exports' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists pdf_exports_own_insert on storage.objects;
create policy pdf_exports_own_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'pdf-exports' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists pdf_exports_own_delete on storage.objects;
create policy pdf_exports_own_delete on storage.objects for delete to authenticated
  using (bucket_id = 'pdf-exports' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ───────── RPC ─────────
-- 最終利用日時の記録（各端末が1日1回まで呼ぶ）
create or replace function public.touch_last_active()
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.profiles (user_id, last_active_at) values (auth.uid(), now())
  on conflict (user_id) do update set last_active_at = now();
$$;

-- profiles の insert は RPC の upsert 経由だけ（自分の行のみ）
grant insert on public.profiles to authenticated;
drop policy if exists profiles_own_insert on public.profiles;
create policy profiles_own_insert on public.profiles for insert to authenticated with check (user_id = (select auth.uid()));

-- 退会：その場でアカウントと預かったデータをすべて消す（復旧期間なし）。
-- Storage の PDF 実体は、呼び出し前にブラウザが Storage API で消しておく（storage.objects の直接削除は Supabase が禁止しているため）。
-- 消し残しがあれば退会を止める（実体が残ったままアカウントだけ消える事態を防ぐ）。
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  if exists (select 1 from storage.objects o where o.bucket_id = 'pdf-exports' and (storage.foldername(o.name))[1] = uid::text) then
    raise exception 'pdf files remain' using hint = 'Storage の pdf-exports/{user_id}/ を先に消してください';
  end if;
  delete from auth.users where id = uid;  -- profiles・枠1・枠2・設定・生成履歴は on delete cascade で消える
end;
$$;

revoke all on function public.touch_last_active() from anon, public;
revoke all on function public.delete_my_account() from anon, public;
revoke all on function public.handle_new_user() from anon, public, authenticated;
revoke all on function public.trim_viewed_items() from anon, public, authenticated;
grant execute on function public.touch_last_active() to authenticated;
grant execute on function public.delete_my_account() to authenticated;
