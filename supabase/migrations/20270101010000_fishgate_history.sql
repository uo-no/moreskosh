-- FishGate「背景と証言」の「後代の読み」に出す解釈史（キュー #986。最初はマタイ16:18の1件）
--
-- 適用方法：マージ後、Supabase 管理画面の SQL Editor に全文を貼って1回実行する（何度実行してもよい）。このファイルはスキーマのみで、本文は含まない。
-- 前提（実行済みであること）：20261222010000_fishgate_access_rls（has_fishgate_access()）。欠けていればエラーで止まり、何も変わらない。
-- 実行するまで：画面には何も増えない（読めないときは区画を出さない）。
--
-- 原則
--   - 読めるのは FishGate の利用資格がある利用者だけ（has_fishgate_access()：モニター・学生・サブスク・無料トライアルのどれか）。条件はここで書き直さない。
--   - 利用者は読むだけ。匿名には何も許さない。書くのは運営者（SQL Editor）だけ。
--   - 本文は公開の静的ファイル（public/）に置かない。画面はこの表から取り、端末には保存しない。
--   - 本文はリポジトリに置かない（公開リポジトリのため）。本文の正本は私的な控え（Notion キュー #986 の文案と試作ファイル）で、投入はマージ後に私的な控えから行う。
--

begin;

create table if not exists public.fishgate_history (
  key  text primary key,   -- 書.章.節
  body jsonb not null      -- { title, note, question, items: [文字列] }
);

revoke all on public.fishgate_history from anon, public, authenticated;
grant select on public.fishgate_history to authenticated;

alter table public.fishgate_history enable row level security;
drop policy if exists fishgate_history_read on public.fishgate_history;
create policy fishgate_history_read on public.fishgate_history for select to authenticated
  using ((select public.has_fishgate_access()));

commit;
