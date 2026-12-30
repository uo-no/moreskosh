-- FishGate の記録に、作ったときに開いていた範囲（ワークスペース）を持たせる（キュー #953）
--
-- 適用方法：Supabase 管理画面の SQL Editor に全文を貼って1回実行する（何度実行してもよい）。
--   列を2つ足すだけ。既存の行・制約・RLS・関数は変えない（既存の行は2列とも null のまま）。
--   画面の公開より先でも後でもよい（実行前は、これまでどおり範囲を持たない記録として保存・表示する）。
-- 前提：20261208000000_account_base.sql（collected_items）を実行済み。
-- 実行後の確認・戻し方：docs/development/fishgate-record-place-953.md
--
-- 書・章は行の book・chapter と同じ（別の章の範囲は持たない）。
--   place_from is null                      … 範囲が分からない（この列より前の記録、ワークスペースの外で作った記録）。どの範囲でも見える
--   place_from = 1,  place_to is null       … 章全体（章の終わりの節の番号に頼らない。箇所URL /prep/ROM/1 と同じ持ち方）
--   place_from = a,  place_to = b           … a〜b 節

begin;

alter table public.collected_items
  add column if not exists place_from integer check (place_from is null or place_from between 1 and 200);
alter table public.collected_items
  add column if not exists place_to integer check (place_to is null or (place_from is not null and place_to between place_from and 200));

commit;
