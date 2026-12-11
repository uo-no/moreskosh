# /pdf の有料化の基盤：クレジット台帳・Stripe 都度払い・残高API（キュー #634、2026-12-10）

**Change Type**: FEATURE。**状態**：実装済み・テストモードの実地確認は未実施（Supabase・Stripe・Cloudflare の設定は本人の作業）。
画面の表示（残高・パック一覧・購入導線・特定商取引法表記）は #635（§6）。

## 0. 凍結仕様（キュー #634。変更しない）

- 無料枠：1日3ページ、毎日リセット、登録なし。続き方式も現行のまま（端末の localStorage で数える。サーバーは関与しない）。
- 有料分：¥40/ページ。1回の生成で引く有料分は最大10ページ分（料金上限 ¥400相当）。生成の大きさの上限は章まで。
- 支払い：期限なしクレジットの前払い（単位はページ分）。パックは税込。

  | パック | 価格 | 中身 |
  |---|---|---|
  | `p25` | ¥1,000 | 25ページ分 |
  | `p90` | ¥3,000 | 90ページ分（75＋ボーナス15） |
  | `unlimited` | ¥15,000 | 使い放題（買い切り。将来のデータ更新も含む。版には紐づけない） |

  累計の天井：実際に払った金額の累計が ¥18,000 に達したら以降は使い放題。ボーナスは累計に数えない。
- 購入時のみログイン。消費は無料枠が先、その後に有料分。再ダウンロードは何も消費しない。
- 生成失敗：引いた有料分を戻す（判定は #630／#631 の印刷の成功・失敗の扱いと同じ）。
- LXX の用例本文は有料 PDF にも入れない（冊子の中身は変えていない）。

## 1. 仕組み

```text
購入（画面は #635）：Account.pdfCredits.checkout(pack)
  → POST /api/billing/pdf-checkout（Worker。トークンを確かめ、既に使い放題なら 409、Stripe の都度払い Checkout を作る。
      metadata：kind=pdf_credit・user_id・pack。顧客は /prep と同じ Stripe の顧客を使い回す）
  → Stripe の支払い画面 → 戻り：元の /pdf の道 ＋ credit=success（取り消しは credit=cancel）
Stripe → POST /api/billing/webhook（checkout.session.completed／async_payment_succeeded・mode=payment）
  → Stripe から Checkout を取り直し（line_items つき）、支払い済み・JPY・パックの価格が合うときだけ
     pdf_credit_record_purchase（service_role だけ）で台帳に purchase（p90 は bonus も）を記録。再送は stripe_session_id の一意で何も足さない
印刷（/pdf の「印刷・PDF に保存」）：
  ログイン中で残高 > 0 か使い放題、かつ無料枠だけでは最後まで印刷できないとき
  → PdfQuota.planPaid（無料枠が先・有料は1回10ページ分まで・残高不足は作れる分まで）
  → pdf_credit_consume(generation_id, 有料分)（サーバーが正。引けたページ数を返す。足りなければその数で範囲を決め直す）
  → 印刷。印刷画面を出せなかったら無料枠・続きの位置・有料分（pdf_credit_restore）を戻す
残高API：pdf_credit_status() → { balance, yen_paid, unlimited }（Account.pdfCredits.status()）
```

| 置き場所 | 中身 |
|---|---|
| `supabase/migrations/20261210010000_pdf_credit_ledger.sql` | 台帳 `pdf_credit_ledger`、`pdf_credit_status()`（残高API）、`pdf_credit_consume()`・`pdf_credit_restore()`（利用者が呼ぶ）、`pdf_credit_record_purchase()`（service_role だけ）、`pdf_credit_outstanding()`（未使用残高の総額。SQL Editor だけ） |
| `public/_worker.js` | `/api/billing/pdf-checkout`、`/api/billing/webhook` の都度払いの分岐（`pdfCreditWebhook`） |
| `public/assets/js/account.js` | `Account.pdfCredits`（`status`・`consume`・`restore`・`history`・`checkout`・`PACKS`） |
| `public/app/pdf/pdf-quota.js` | `planPaid`（無料枠と有料分の割り振り。DOM 非依存）、`MAX_PAID_PER_GEN`=10、`PRICE_PER_PAGE`=40 |
| `public/app/pdf/pdf-page.js` | 印刷の経路（`printPaid`）。クレジットが無い・読めない・未ログインのときは従来の経路をそのまま通る |

### 1.1 台帳と導出

- 列：`id`・`user_id`・`kind`（purchase／bonus／consume／restore／refund／adjust）・`pages`（増減）・`yen_paid`（実際に払った金額。purchase は正、refund は負）・`pack`・`stripe_session_id`・`stripe_payment_intent_id`・`generation_id`・`note`・`created_at`。
- 残高＝`pages` の合計（0 未満は 0）。累計支払額＝`yen_paid` の合計。使い放題＝累計 ≥ ¥18,000、または `unlimited` の purchase が refund より多い。残高の表は持たない。
- 書き込み：利用者は表に直接書けない（select だけ・RLS で自分の行）。消費・復元は security definer の関数で、自分の分だけ・量を検査して書く。購入・ボーナスは service_role だけが呼べる関数。返金・調整は SQL Editor から。
- 原子性：消費・復元・購入の記録は、利用者ごとの advisory lock の中で残高の計算と書き込みをする（並行の4回の消費 10×4 を残高 25 に当てても 10・10・5・0 で止まることを確認）。
- 二重送信：同じ `generation_id` の消費は1行だけ（一意インデックス）。2回目は前回の結果を返す。他人の `generation_id` は使えない。
- 復元：その生成で引いた分まで・二重に戻さない・引いてから1時間以内だけ（後から戻して有料分を取り返す使い方を狭める）。
- クライアント改変への完全な防御は目指さない（無料枠の緩い実装と同じ割り切り。キュー #634）。

### 1.2 印刷の割り振り（planPaid）

- 無料枠で最後まで収まる → 有料分は使わない（従来の `decide` のまま）。
- 残りのページ（無料枠の後）を `need` とすると、引くのは `min(need, 10)`。残高がそれ以上あれば、最後まで印刷する（料金の上限）。
- 残高が `min(need, 10)` に足りない → 無料枠＋残高のページまで（区切りは `decide` と同じ。続きを保存）。
- 使い放題 → 無料枠を先に使い、有料分は引かずに最後まで。
- サーバーで引けた数が見込みより少ない（別の端末で使った等）→ 引けた数を残高として決め直し、決め直した有料分より多く引けていれば差を戻す。
- 未ログイン・残高 0・残高を読めない・`pdf_credit_status` が無い（SQL 実行前）→ 従来の経路をそのまま通る（マージしても壊れない）。
- 試用モード（#480）・作者の印（#633）は従来どおり先に判定する（数えない・引かない）。standalone の案内（#632）も従来どおり先。
- #634 の時点では画面の文言は変えていなかった。有料分を使い切った後の打ち切りは従来の文A・B（凍結のまま。#635 でも文は変えず、下に購入の案内を添える）。生成前の見込み・残高の表示・購入の導線は #635（§6）。

## 2. 本人の設定（管理画面での作業）

秘密の値（★）は Cloudflare の環境変数の「暗号化（Secret）」に入れる。既存の #594 の値（`STRIPE_SECRET_KEY` ほか）はそのまま使う。

### 2.1 Supabase

1. SQL Editor に `supabase/migrations/20261210010000_pdf_credit_ledger.sql` の全文を貼って1回実行する（何度実行してもよい）。
2. 確認：`select * from public.pdf_credit_outstanding(current_date);` が1行（すべて 0）を返す。

### 2.2 Stripe（まずテストモード）

1. 商品カタログで商品「/pdf のページ分」を作り、**一回限り**の価格を3つ作る（JPY・税込）：¥1,000、¥3,000、¥15,000。それぞれの価格 ID（`price_…`）を控える。
   - 税込表示：Stripe Tax を使わないなら、価格そのものを税込の額にする（現行の /prep と同じ扱い）。
2. 開発者 → Webhook → 既存のエンドポイント（`/api/billing/webhook`）を開き、送るイベントに **`checkout.session.async_payment_succeeded`** を追加する（`checkout.session.completed` は #594 で登録済み）。カード払いだけなら追加しなくても動く。
3. 本番では、本番モードで 1・2 をやり直す。

### 2.3 Cloudflare Pages（Settings → Variables and Secrets。まず Preview、問題なければ Production）

| 名前 | 値 | 種類 |
|---|---|---|
| `STRIPE_PRICE_PDF_P25` | ¥1,000 の `price_…` | 平文 |
| `STRIPE_PRICE_PDF_P90` | ¥3,000 の `price_…` | 平文 |
| `STRIPE_PRICE_PDF_UNLIMITED` | ¥15,000 の `price_…` | 平文 |

設定後は再デプロイ。価格が未設定のパックは 503（`billing_not_configured`）で何もしない。

### 2.4 テストモードでの確認（画面は #635 で付く。それまではブラウザの開発者ツールのコンソールから）

1. /pdf をログインして開き、コンソールで `await Account.pdfCredits.status()` → `{ balance: 0, yen_paid: 0, unlimited: false }`。
2. `Account.pdfCredits.checkout('p25')` → Stripe の画面でテストカード `4242 4242 4242 4242` → /pdf?credit=success に戻る → 数秒後に `status()` が `balance: 25, yen_paid: 1000`。
3. Webhook の配信履歴で同じイベントを「再送」しても、`status()` の残高は 25 のまま（二重に付与しない）。
4. 4ページ以上の冊子（例：ROM 1）を作って印刷 → 今日の無料枠3＋有料分（最大10）で印刷され、`status()` の残高が減る。台帳は `await Account.pdfCredits.history()`。
5. `checkout('p90')` → 残高 +90（75＋15）、`yen_paid` は +3,000。`checkout('unlimited')` → `unlimited: true`、以後の印刷で残高は減らない。もう一度 `checkout(...)` は 409（`already_unlimited`）。

## 3. 運用メモ

### 3.1 返金（当面は手作業。自動化しない）

誤購入（未使用のまま・購入から8日以内）の返金：

1. Stripe ダッシュボード → 支払い → 該当の支払いで「返金」（全額または未使用分）。
2. SQL Editor で台帳に refund を記録する（`pages` は戻した未使用ページ分を負で、`yen_paid` は返金額を負で）：

```sql
-- 例：p25（¥1,000）を未使用のまま全額返金
insert into public.pdf_credit_ledger (user_id, kind, pages, yen_paid, pack, stripe_session_id, stripe_payment_intent_id, note)
select user_id, 'refund', -25, -1000, pack, stripe_session_id, stripe_payment_intent_id, '誤購入・8日以内・全額'
  from public.pdf_credit_ledger where stripe_session_id = 'cs_…' and kind = 'purchase';
-- p90 は -90（ボーナス分も戻す）・-3000。使い放題（unlimited）は pages 0・-15000（pack='unlimited' の refund で使い放題が外れる）
-- 確認
select kind, pages, yen_paid, pack, created_at from public.pdf_credit_ledger
 where user_id = (select user_id from public.pdf_credit_ledger where stripe_session_id = 'cs_…' limit 1) order by created_at;
```

- 生成に失敗した分は、画面が自動で戻す（restore）。生成が完了した分は返金しない（返金文言は #635）。
- 調整（障害の補填など）は `kind='adjust'`（`pages` は増減、`yen_paid` は 0）。

### 3.2 未使用残高の総額（年2回：3月31日・9月30日）

前払式支払手段の届出要否の判定用（基準日の未使用残高が 1,000万円を超えた場合のみ届出）。基準日の後に SQL Editor で：

```sql
select * from public.pdf_credit_outstanding('2027-03-31');   -- 9月は '2027-09-30'
```

- `unused_pages`：基準日の終わり（日本時間）までの台帳での、利用者ごとの残高（0 未満は 0）の合計。
- `unused_yen_at_40`：¥40/ページでの換算（額面の上限。p90 の実質単価やボーナスを含むため多めに出る。判定が際どいときは別途精査）。
- `unlimited_users`：使い放題の人数（参考。使い放題は残高に数えない）。

### 3.3 退会

- 退会（`delete_my_account()`）で台帳も消える（on delete cascade）。未使用残高も消える。削除確認画面での残高の明示は #635。
- 退会後に届いた購入の通知は、書く先が無いので受け取るだけ（200）。その場合は Stripe 側で返金する。

## 4. 検証

- DB：`supabase/tests/pdf_credit_ledger_test.sql`（stub → account_base → このマイグレーションの後）。購入の記録と再送・書き込み不可・残高API・消費（残高まで・10まで・二重送信・負の数）・復元（引いた分まで・二重に戻さない・1時間）・他人の生成・累計 ¥18,000（ボーナスは数えない）・¥15,000 一括・手作業の返金・未使用残高の総額・匿名・退会。
- サーバー：`node tests/verify-billing-worker.mjs` の F（パックの Checkout・戻り先・既に使い放題・通知の取り直しと検査・再送）。
- 判断：`node scripts/check-pdf-quota.cjs` の「有料：」（planPaid の境界）。
- ブラウザ：`node tests/browser/verify-pdf-credit.cjs`（未ログイン・残高0は従来どおり、残高あり・使い切った日・残高不足・見込みとのずれ・使い放題・印刷失敗の復元・二度押し）。
- ※ 実際の Stripe・Supabase での一通り（2.4）は、2 の設定の後に本人の確認が要る。

## 5. 範囲外（キュー #634）

サーバー側 PDF 生成、購入コード、残高の譲渡・期限設定、学生割引の /pdf への適用、/prep とのセット割引、画面表示（#635）。

## 6. 画面と表記（キュー #635、2026-12-11）

**Change Type**: FEATURE（UX・DOCUMENTATION）。基盤（§1〜§4）は変えていない。

| 置き場所 | 中身 |
|---|---|
| `public/app/pdf/pdf-credit-ui.js` | 画面の文言と判断（DOM 非依存）。返金文言（凍結）・パック表示・残高の文・生成前の見込み（`planText`）・購入の反映の判定（`reflected`）・/account の履歴の文・退会の注意（`deleteWarn`） |
| `public/pdf-page.html`・`public/app/pdf/pdf-page.js` | 残高（ヘッダー）・生成前の見込み・打ち切りに添える購入の案内・「ページ分の購入」欄（パック・返金文言・リンク）・購入の戻りの表示 |
| `public/account-page.html`・`public/app/account/account-page.js` | 「MakePDF のページ分」（残高・累計・使い放題・履歴30件）・退会の確認の残高表示 |
| `public/tokushoho-page.html`（`/tokushoho`） | 特定商取引法に基づく表記（MakePDF のクレジットと /prep のサブスク）。`_redirects`・`sitemap-core.xml` に追加 |
| `public/terms-page.html`・`public/privacy-page.html` | ページ分の節・台帳の預かり・退会で残高が消える旨・サービス停止時の保証 |

- **無料枠・続き方式・再ダウンロードは変えていない**（打ち切りの文A・Bも凍結のまま）。購入の案内は文の下に別の要素として添える。
- **生成前の見込み**：ログイン中・クレジットあり・無料枠だけでは最後まで印刷できないとき、「無料枠 n ページ＋有料分 m ページ分を使います」（残高不足なら「残高の分までです。残りは続きから」）。使い放題は「使い放題で、最後まで印刷します（有料分は引きません）」。判断は `planPaid` と同じ（二重に計算しない）。
- **購入の導線**：打ち切り（文A・B）の下に出す。未ログインは「ログインして購入」（`/account?return=…` へ。ログイン後に元の冊子へ戻る）、ログイン済みは購入欄へ移動。使い放題・試用・アカウントの印では出さない。パック一覧は使い放題なら隠す。
- **購入の戻り**：Checkout の戻り先は元の `/pdf?url=…`（#634）。戻ると `credit=success|cancel` を URL から外し（`url=` は残す）、元の冊子を自動で生成する。購入の直前に累計払い額を端末に控え（localStorage `pdf_credit_pending_v1`、24時間）、戻ったあと3秒おきに最長30秒、残高が増えたかを確かめる。増えるまで「反映しています」、30秒を過ぎたら「少し時間がかかっています。しばらくしてからページを再読み込みすると確かめられます」を出し、控えは残す（再読み込みで続きを確かめる）。
- **アカウント削除**：確認画面に、未使用のページ分（または使い放題の権利）が消え、元に戻せず返金もしない旨を、残高とともに出す。残高 0 では何も足さない。
- **既知の制約（NOT VERIFIED を含む）**：複数語を選んで作った冊子（候補ボタンから複数選択）は、URL に条件が入らないため、購入から戻った後は自動では再生成されない（入力欄の語から選び直す）。実際の Stripe・Supabase・iPhone 実機は未確認（§2.4 のあと本人）。

### 6.1 ユーザー確認が残る文言（キュー #635「文言は実装時にユーザー確認」）

- 打ち切りに添える案内（暫定）：「ページ分を購入すると、今日のうちに続きを作れます。」（未ログインは「購入にはログインが必要です。」を続ける）。
- 規約・ポリシーの追記文（ページ分の節・停止時の保証の言い回し）。「未使用クレジットは有償分を払い戻す」は、ボーナス分を払い戻しの対象外と解釈して書いた。
- 入力欄の上の導入文「印刷は1日3ページまでです。」は凍結文（verify-pdf-quota の FROZEN_NOTE）のまま。有料化後は「無料は1日3ページまで」の意味になるため、言い換えるかは本人の判断。
