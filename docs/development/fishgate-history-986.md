# FishGate の解釈史：マタイ16:18（キュー #986）

**Change Type**: FEATURE（本人の指示 2027-01-01。試用開始条件⑤の例外）。**状態**：実装済み。本番の DB への適用はマージ後（本人の作業・未実施）。

- SQL：`supabase/migrations/20270101010000_fishgate_history.sql`（表と本文）
- DB の検証：`supabase/tests/fishgate_history_test.sql`
- 画面：`public/app/compare/compare-witness.js`（表示）・`public/assets/js/account.js`（`Account.fishgateHistory`）
- ブラウザの検証：`tests/browser/verify-prep-history.cjs`

## 1. 棚卸し（#948 の実装）

- 「背景と証言」は「関連」の3つ目の側で、開いている**範囲**に当たる PasteL の抜粋を「同時代・背景」「後代の読み」に分けて出す。
- 抜粋のデータ（`assets/data/pastel/`）は公開の静的ファイルで、解釈史は置けない。
- 16:18 だけを開いた範囲には抜粋が0件（マタイ16章全体では8件）。

## 2. 置き場所と表示

- 「後代の読み」の抜粋の後ろに、見出し・注記・問い・12項目を1件として加える。件数（切り替えと見出し）は解釈史を1件と数える。16:18 だけの範囲は「背景と証言 1件」になる。
- 条件：開いている範囲が MAT 16:18 を含む。
- タブ・切り替え・ボタンは増やしていない。増えるのは文案にある出典の外部リンク2件だけ。
- 既存の抜粋の並び・「もっと見る」・全文・記録・書き出しは変えていない。解釈史は記録・書き出しの対象外。

## 3. 資格

表 `fishgate_history` を RLS（既存の `has_fishgate_access()`）で読ませる。新しい判定は無い。本文は `public/` に置かず、端末にも保存しない（Service Worker は別オリジンに介入しない）。リポジトリ内の SQL には本文がある。

## 4. 適用の手順（マージ後）

1. `https://moreskosh.com/assets/js/account.js` に `#986` の文字があることを確かめる。
2. SQL Editor で `supabase/migrations/20270101010000_fishgate_history.sql` の全文を実行する。
3. `/prep/MAT/16` の「関連」→「背景と証言」に出ること、`/prep/MAT/18` に出ないことを確かめる。

SQL の実行前は画面に何も増えない（マタイ16:18を含む範囲を開くと、コンソールに 404 が残る）。

戻し方：`delete from public.fishgate_history where key = 'MAT.16.18';`

## 5. 文案の扱い

表示文案はキュー #986 のまま。仕様の欄名「見出し：」「注記：」は画面に出さず、「問い：」は出している。「1世紀」「中世（西方）」「変化の要因」の3項目には「出典：」の記載が文案に無く、足していない。

## 6. 未確認

本番の Supabase への適用と実アカウントでの表示、DB の検証の実行（Postgres の無い環境で作ったため）、iPhone 実機。
