# FishGate 閲覧履歴を全期間の「見たもの」に（#934、2026-12-28）

仕様の正本：Notion「Claude 実行キュー」#934。前の形は [comparison-view-phase-a.md](comparison-view-phase-a.md) の「枠2『見たもの』」（#590）。

「自分が何を見たか」を、あとの書き出しで選べる材料にする。画面に入口や一覧は足していない。

## 1. 何が変わったか

| | 前（#590） | 今（#934） |
|---|---|---|
| 残る量 | 直近200件 | 上限なし（全期間） |
| 同じものを見直したとき | 行が増える | 1行のまま。最後に見た日時だけ変わる |
| 種類 | 新約の語だけ | 新約の語・七十人訳の語・本文の違い・並行箇所・相互参照 |
| 語の区別 | 節＋見出し語 | 節の中の何番目の語かまで |

## 2. データの形（`viewed_items`）

| 列 | 中身 |
|---|---|
| `kind` | `word`（新約の語）／`lxx_word`（七十人訳の語）／`variant`（本文の違い）／`parallel`（並行箇所）／`xref`（相互参照） |
| `book`・`chapter`・`verse`・`verse_end` | 項目の付く箇所。`verse_end` は節をまたぐ違いだけ |
| `lemma`・`strong` | 見出し語と Strong 番号（`lxx_word` は見出し語だけ） |
| `pos` | 節の中の何番目の語か（1から。`lxx_word` は七十人訳の節の中で数える） |
| `target` | `lxx_word`＝七十人訳の「章:節」／`variant`＝読みの内容から作る16進14桁／`parallel`・`xref`＝行き先の箇所 |
| `first_viewed_at`・`viewed_at` | 最初・最後に見た日時（サーバーが付ける） |
| `lane` | 前の形の行にだけ残る「見た面」。新しい記録では入れない（面が違っても1項目1行にするため） |

- 1項目1行は一意索引 `viewed_items_one_per_item` が守る。識別子の形は CHECK `viewed_items_shape` が決まった形だけを通すので、本文・訳文・辞書の説明・メモは入らない。
- `variant` の識別子は箇所と両方の読みから作る。違いのデータの並びが変わっても同じ項目を指し、読みそのものを直したときだけ別の項目になる。
- 前の行は、書・章・節・見出し語・Strong ごとに1行へまとめる。どの出現かは分からないので `pos` は空のまま（推測しない）。同じ語を新しく見ると、位置の分かる行が別にできる。
- 作る場所：`public/app/compare/compare-viewed.js`（行の形だけ。DOM・通信なし）→ `compare-page.js` の `recordViewed` → `Account.viewed.record` → DB の関数 `record_viewed_items`。
- 書き出しの一覧が使う読み出し：`Account.viewed.listByRange(書, 章, 始めの節, 終わりの節)`。1000件を超えても全部読む。

## 3. 「見た」とするとき・しないとき

| 種類 | 残すとき |
|---|---|
| 新約の語 | 語を押したとき。訳文の対応する区間・辞書のカードから選んだときも同じ語 |
| 七十人訳の語 | 語を押したとき |
| 本文の違い | 違いの印から開いたとき、または違う語を押したとき。その節の違いを全部残す |
| 並行箇所・相互参照 | 行き先を開いたとき（記録の一覧にあるものの行き先も同じ） |

残さない：箇所を開いただけ／節の選択／印や一覧が画面に出ただけ／`#w=` や復元による自動の選択／キーボードの前後移動／ヘブライ語の語（仕様の種類に無い）／用例の検索・語の詳細／記録を作ったこと（二重に数えない）。

記録の失敗は画面を止めない。次の操作からまた残す。

## 4. 消す・書き出す・終わった後

- `/account` の「FishGate の記録」に「見たものを全部消す」。記録・手元の訳・続きからと履歴は残る。「記録を全部消す」では見たものは消えない。
- 利用資格の扱いは記録と同じ（`viewed_items_fishgate`、#745）。利用が終わると読む・残す・消すはできず、「全部の控え」の書き出しと退会はできる。
- 「全部の控え」（JSON）の `viewed` に、足した列も入る。
- プライバシーポリシーの「見たもの」の行を、種類・全期間・消し方に合わせて直した。

## 5. 本番への適用（本人の作業。合図があるまで実行しない）

**順番：マージ（公開）→ SQL。** 公開から SQL の実行までの間も画面は動くが、残るのは新約の語・直近200件だけで、プライバシーポリシーの文面より少ない。公開したら続けて実行する。

1. 実行前の確認（SQL Editor）。行数と、まとめた後に残るはずの行数を控える。

   ```sql
   select count(*) as rows_now,
          count(distinct (user_id, book, chapter, verse, lemma, strong)) as rows_after
     from public.viewed_items;
   select to_regclass('public.prep_place_history');  -- null なら 20261228000000 が未実行。先にそちらを流す
   ```

2. まとめる前の控え。戻すときに使う。**確認が済んだら消す**（消すまでは、利用者が消した履歴や退会した人の履歴がここに残る）。

   ```sql
   create table public.viewed_items_before_934 as select * from public.viewed_items;
   alter table public.viewed_items_before_934 enable row level security;
   revoke all on public.viewed_items_before_934 from anon, authenticated;
   ```

3. `supabase/migrations/20261229000000_viewed_items_all_time.sql` の全文を貼って実行する。途中で失敗したら何も変わらない。何度実行してもよい。

4. 実行後の確認。

   ```sql
   -- 手順1の rows_after と同じ（実行の間に見た分だけ増えることはある）
   select count(*) from public.viewed_items;
   -- 0行＝間引きのトリガーが無い
   select tgname from pg_trigger where tgrelid = 'public.viewed_items'::regclass and tgname = 'viewed_items_trim';
   -- 1行＝記録の関数がある
   select proname from pg_proc where proname = 'record_viewed_items';
   -- viewed_items_fishgate（restrictive）が残っている
   select policyname, permissive, cmd from pg_policies where tablename = 'viewed_items';
   ```

   関数が見つからない（404）と画面が言い続けるときは、`notify pgrst, 'reload schema';` を1回実行する。画面は開き直してから試す（開いたままの画面は、前の形で残し続ける）。

5. 画面の確認（ログインして）：申命記3:1 で七十人訳の語を押し、並行箇所か相互参照の行き先を開く。ローマ1:16–17 で語を押す。ローマ10:5 で本文の違いの印を押す。その後に次を見る。同じ操作を繰り返して行が増えなければよい。

   ```sql
   select kind, book, chapter, verse, lemma, pos, target, first_viewed_at, viewed_at
     from public.viewed_items order by viewed_at desc limit 20;
   ```

6. 控えを消す：`drop table public.viewed_items_before_934;`

## 6. 戻し方

- **画面だけ戻す**：マージを取り消す。前の画面は、新しい表の形のままでも動く（同じ語の2回目は重複として断られ、画面はそれを無視する）。
- **記録を止める**：`drop function public.record_viewed_items(jsonb);`。画面は前の形（新約の語だけ）で残すようになる。
- **間引きのトリガーは付け直さない**。付けると、次の1件で200件を超えた分が消え、元に戻らない。足した列も残してよい。
- **まとめる前の行に戻す**：手順2の控えを使う。まとめた後に増えた分を失うので、まとめ方に誤りが見つかったときだけにする。
- `20261208000000_account_base.sql` は、流し直しても間引きを付け直さないようにした（`first_viewed_at` 列があれば付けない）。
- `20261222010000`・`20261222020000`・`20261228000000` を流し直すと書き出しの関数が前の形に戻る。その後に `20261229000000` も流し直す。

## 7. 検査

| 検査 | 確かめること |
|---|---|
| `supabase/tests/viewed_items_test.sql`（20261228 までのマイグレーションの後に流す） | まとめ・流し直し・1500件・1項目1行・別の出現・種類・他人／資格なし／匿名・書き出し・履歴だけの削除・退会 |
| `node tests/verify-compare-viewed.cjs` | 実データ全件で、識別子が重ならず DB の形に合う |
| `node tests/browser/verify-prep-viewed.cjs` | 残すとき・残さないとき・再読み込み・範囲の読み出し・SQL の実行前・スマホ幅 |
| `node tests/browser/verify-account.cjs`（G3） | 「見たものを全部消す」 |

## 8. 判断したこと・未確認

- ローマ1章には本文の違いのデータが無い（`na28-judgments.json`）。違いの検査はローマ10:5 で行った。
- `public/prep/sw.js` の `SHELL_VERSION` は 77（#931 の 76 の次）。先に別の変更が入って番号がぶつかったら、後からマージする側で上げる。
- 未確認：本番の Supabase での実行、iPhone の実機。
