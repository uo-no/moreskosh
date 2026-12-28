# FishGate 段階3c：気づきメモの入口と、続きから・最近の備えのアカウント保存（#740）

## 気づきメモ
- 入口は2つ。節を選んでいるときの本文の面の「N節にメモ」（`.cmp-memofab`）と、スマホ幅の語のカードの「メモ」。下から入力シート（`#cmp-memo`）が開く。
- 保存先と形は記録の「加える」の自分のメモと同じ（`collected_items` の `kind=memo`）。新しい形式は足していない。保存後は元の画面のまま。知らせから取り消せる。
- 書きかけは節ごとに画面の中だけで持つ。AI の生成・要約・提案は付けない。

## 続きから・最近の備え
- 表 `prep_places`（1人1行、RLS で本人だけ）。`supabase/migrations/20261222000000_prep_places.sql`。開くたびに上書きし、分析には使わない。
- 持つもの：最後の箇所と時刻／自分の訳文のある章と直した時刻（最大5件。**本文は上げない**）／「消す」を押した時刻。
- 記録のある箇所は `collected_items` から分かるので持たない。並びは記録の更新時刻と訳文の更新時刻（`compare_texts_at_v1`）の新しい順。
- 「消す」（ホーム）は保存した箇所だけを消し、記録と訳文は残す。消した時刻より前に触れた箇所は、ホームの続きから・最近の備えに出さない（過去の記録を探すには出る）。
- 表が無い（SQL の実行前）ときは、端末内の保存だけで従来どおり動く。このとき読み込みの 404 がブラウザのコンソールに出る。

- PC の左の面の「最近開いた箇所」とピン留め（#930）は、別の表 `prep_place_history` に持つ。[fishgate-pc-side-930.md](fishgate-pc-side-930.md)

## 本人が実行する手順
1. Supabase の SQL Editor で上のマイグレーションの全文を実行する（何度実行してもよい）。
2. 確認：`select polname from pg_policy where polrelid = 'public.prep_places'::regclass;` が `prep_places_own` の1件。
3. 実ログインで箇所を開き、`select last_path, last_at from public.prep_places;` に1行あることを確かめる。

## テスト
- `tests/browser/verify-prep-places.cjs`（画面写真：`SHOTS=dev/fishgate-740/screenshots`）
- `supabase/tests/prep_places_test.sql`
