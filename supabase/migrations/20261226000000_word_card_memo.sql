-- FishGate：語の記録（語カード）にメモを付けられるようにする（キュー #876）
--
-- collected_items の形の制約（collected_items_shape）のうち、word_card の「body は null」だけを緩める。
--   word_card の body＝利用者がその語に付けたメモ（無ければ null。空文字は入れない）。上限 20000 字は列の check のまま。
-- ほかの種類の形・種類の一覧・RLS・既存の行は変えない。
--
-- 何度実行してもよい（制約を作り直すだけ。データは変えない）。
-- 注意：この後に古い 20261208000000〜20261224000000 の collected_items の制約を流し直すと、word_card の body がまた null 固定に戻る
--       （メモ付きの語カードがあると、その流し直しは失敗する）。流し直したときはこのファイルも続けて流す。
-- 実行の前後どちらでも画面は動く：実行前は、メモを付けた語の記録が「語カード＋節のメモ」の2件に分けて保存され、その旨が画面に出る。

begin;

alter table public.collected_items drop constraint if exists collected_items_shape;
alter table public.collected_items add constraint collected_items_shape check (
  (kind = 'word_card' and lemma is not null and (body is null or char_length(body) >= 1))
  or (kind in ('memo', 'translation') and body is not null)
  or (kind in ('parallel', 'xref') and citation is not null and char_length(citation) between 5 and 64 and body is null and lemma is null)
  or (kind = 'passage' and body is null and lemma is null and citation is null)
  or (kind = 'search' and citation is not null and char_length(citation) between 5 and 64 and lemma is null
      and body is not null and char_length(body) between 1 and 200)
  or (kind = 'pastel' and citation is not null and citation ~ '^PL-[A-Za-z0-9]{1,8}-[0-9]{4}$' and lemma is null and body is not null)
);

commit;
