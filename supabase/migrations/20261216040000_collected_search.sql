-- FishGate Phase A・A3：Greekn 連動（キュー #695）
--
-- collected_items の kind に search（Greekn の検索結果のヒットから記録した箇所）を加える。
--   形は並行箇所・相互参照（#685 の parallel・xref）と同じ「記録した箇所」：
--     起点 book・chapter・verse＝ワークスペースで開いていた箇所の節（ワークスペースを経由せずに Greekn へ来たときは、ヒットの節そのもの）
--     citation＝ヒットの箇所の表記（例："JHN 1:14"。1節）
--   それに、検索条件の要約（body。例：「検索「λόγος」」）を出典として1行だけ添える。検索条件そのもの（URL 等）は持たない。
--   本文・見出し語（lemma）は持たない。
-- 既存の行（word_card・memo・translation・parallel・xref・passage）の形は変えない。
-- 語のページからの「＋ 記録する」は既存の語カード（word_card）として作る（形は変えない）。
--
-- 何度実行してもよい（制約を作り直すだけ。データは変えない）。
-- 注意：この後に古い 20261216010000_collected_links.sql（#685）や 20261216020000_highlights.sql（#692）を流し直すと、
--       kind の check から search が落ちる。流し直したときはこのファイルも続けて流す。
-- 実行の順：PR 作成 → 本人が Supabase の SQL Editor でこのファイルの全文を実行 → 確認の後にマージ
--           （DB が種類を受け付けないまま本番のコードが出ると、検索からの「＋ 記録する」が「記録できませんでした」になる。画面の他の部分は動く）。

alter table public.collected_items drop constraint if exists collected_items_kind_check;
alter table public.collected_items add constraint collected_items_kind_check
  check (kind in ('word_card', 'memo', 'translation', 'parallel', 'xref', 'passage', 'search'));

alter table public.collected_items drop constraint if exists collected_items_shape;
alter table public.collected_items add constraint collected_items_shape check (
  (kind = 'word_card' and lemma is not null and body is null)
  or (kind in ('memo', 'translation') and body is not null)
  or (kind in ('parallel', 'xref') and citation is not null and char_length(citation) between 5 and 64 and body is null and lemma is null)
  or (kind = 'passage' and body is null and lemma is null and citation is null)
  or (kind = 'search' and citation is not null and char_length(citation) between 5 and 64 and lemma is null
      and body is not null and char_length(body) between 1 and 200)
);
