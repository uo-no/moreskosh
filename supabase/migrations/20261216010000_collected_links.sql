-- 枠1「集めたもの」に、FishGate で記録した箇所（キュー #685）を加える。
--   parallel：本文の下の「並行箇所」の注釈から記録した箇所（UBS Parallel Passage Database 由来の組み合わせ）
--   xref    ：右の面の「相互参照」の列から記録した箇所（OpenBible.info 由来の組み合わせ）
-- 起点は開いている箇所の節（book・chapter・verse）、行き先は箇所の表記（citation。例："MRK 15:47"・"PSA 104:24-25"・"DEU 12:32-13:1"）。
-- 本文（body）・見出し語（lemma）は持たない。既存の行（word_card・memo・translation）の形は変えない。
-- 何度実行してもよい（制約を作り直すだけ。データは変えない）。

alter table public.collected_items drop constraint if exists collected_items_kind_check;
alter table public.collected_items add constraint collected_items_kind_check
  check (kind in ('word_card', 'memo', 'translation', 'parallel', 'xref'));

alter table public.collected_items drop constraint if exists collected_items_shape;
alter table public.collected_items add constraint collected_items_shape check (
  (kind = 'word_card' and lemma is not null and body is null)
  or (kind in ('memo', 'translation') and body is not null)
  or (kind in ('parallel', 'xref') and citation is not null and char_length(citation) between 5 and 64 and body is null and lemma is null)
);
