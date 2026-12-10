# /prep の有料化：Stripe のサブスクリプション（キュー #594、2026-12-09）

**Change Type**: FEATURE。**状態**：実装済み・テストモードの実地確認は未実施（Stripe・Cloudflare の設定は本人の作業）。本番の課金は有効化していない。

## 0. 決定事項（本人）

- 価格：一般は月 ¥1,000・年 ¥9,800。学生は #599 の申告だけで無料（Stripe を通さない）。
- 売るのはサイト内での /prep の利用。本文や版そのものの買い切りとは混ぜない。読むことと検索は無料のまま。課金の壁は /prep だけ。
- 解約後：サイト内の利用（/prep）は止まるが、アカウントは残り、持ち物の書き出し（/account）はいつでもできる＝書き出し専用。
- 秘密情報（Stripe のシークレットキー等）はコードにも Notion にも書かない。本人が Stripe と Cloudflare の管理画面で設定する。
- 置き場所は静的サイト＋Cloudflare Pages の Worker（`public/_worker.js`。advanced mode のため functions/ は使えない）。

## 1. 仕組み

```text
/account「月 ¥1,000 で申し込む」
  → POST /api/billing/checkout（Worker。本人の Supabase トークンを確かめ、Stripe の顧客を作って user_id を結びつけ、Checkout を作る）
  → Stripe の申し込み画面（カード情報はこのサイトを通らない）
  → 戻り：/account?billing=success
Stripe → POST /api/billing/webhook（署名を確かめ、Stripe から最新のサブスクを取り直して Supabase の subscriptions に書く）
/prep を開く → Account.prepAccess()：ログイン済み かつ（学生の申告が有効 または サブスクが有効）
/account「お支払いの管理・解約」→ POST /api/billing/portal → Stripe のカスタマーポータル（解約・カードの変更・領収書）
```

| 置き場所 | 中身 |
|---|---|
| `supabase/migrations/20261209030000_billing.sql` | `subscriptions`（顧客 ID・サブスク ID・状態・プラン・期間の終わり・解約予約・更新日時。利用者は自分の行を読むだけ、書くのは Worker）、`has_active_subscription()`、`delete_my_account()` の差し替え（続いているサブスクがあれば退会を止める） |
| `public/_worker.js` | `/api/billing/checkout`・`/api/billing/portal`・`/api/billing/webhook`。`public/_routes.json` の include に `/api/billing/*` |
| `public/assets/js/account.js` | `Account.billing`（状態の読み込み・申し込み・ポータル）、`Account.prepAccess()`（/prep を使える条件の**唯一の判定**） |
| `public/app/compare/compare-page.js` | /prep の入口：ログインの案内（#588）に加え、使えないときは「ご利用プランが必要です」の案内（本文は読み込まない） |
| `public/account-page.html`・`public/app/account/account-page.js` | /account「ご利用プラン（/prep）」の欄（状態・申し込み・お支払いの管理と解約） |

### 1.1 有効の規則

- サブスクが有効：状態が `active` か `trialing` で、期間の終わり（`current_period_end`）が過ぎていない。DB（`has_active_subscription()`）と画面（`Account.billing.isActive`）で同じ規則。
- 解約の予約（ポータルの既定は「期間の終わりに解約」）をしても、期間の終わりまでは有効。期間が終わると Stripe が `customer.subscription.deleted` を通知し、`canceled` になって /prep は案内に戻る。通知が遅れても、期間の終わりを過ぎれば無効になる。
- `past_due`（支払いの失敗）は無効として扱う（ポータルでカードを直すと `active` に戻る）。
- 学生：`student.isStudent()`（#599 の `is_student()`）が true なら、サブスクを見ずに使える。Worker も学生の申し込みは 409 で断る。

### 1.2 オフライン（#552）

- `prepAccess()` は、オンラインで確かめて「使える」だった結果を端末（localStorage `acct_prep_access_v1`）に残し、オフラインや通信の失敗のときは、その期限（学生は卒業月の末日、サブスクは期間の終わり）まで使う。
- 一度もオンラインで確かめていない端末がオフラインで開くと、「ご利用の状態を確かめられません」の案内（ログアウト扱いにはしない）。
- ログアウト・退会で、この記録も消す。画面の出し分けにしか効かない（データの範囲は RLS が決める）。

### 1.3 退会との関係

- 続いている（解約の予約もしていない）サブスクがあると、`delete_my_account()` が退会を止め、画面は「先に『お支払いの管理・解約』で解約してから」と案内する。アカウントだけ消えて課金が続く事態を防ぐ。
- 解約の予約後は退会できる（Stripe 側は期間の終わりに終わり、その通知は書く先が無いので受け取るだけ）。

### 1.4 本番の課金を有効化しない仕組み

- Worker は、`STRIPE_SECRET_KEY` が本番の鍵（`sk_live_…`）のとき、`BILLING_ALLOW_LIVE=1` が無ければ 503 を返して何もしない。テストの鍵（`sk_test_…`）だけで動く。
- 本人の合図があるまで、本番の鍵も `BILLING_ALLOW_LIVE` も設定しない。

## 2. 本人の設定（Stripe・Cloudflare・Supabase の管理画面。リポジトリからはできない作業）

秘密の値（★）は Cloudflare の環境変数の「暗号化（Secret）」に入れ、リポジトリ・Notion・チャットには書かない。

### 2.1 Supabase

1. SQL Editor に `supabase/migrations/20261209030000_billing.sql` を貼って1回実行する（何度実行してもよい）。
2. Project Settings → API keys で **Secret key（service_role）★** を確かめる（Cloudflare に入れる。ブラウザ側では使わない）。

### 2.2 Stripe（まずテストモードで）

1. ダッシュボードを **テストモード** にする。
2. 商品カタログで商品「/prep の利用」を作り、価格を2つ作る：**¥1,000・毎月**、**¥9,800・毎年**（通貨 JPY・定期）。それぞれの価格 ID（`price_…`）を控える。
3. 開発者 → API キーで **シークレットキー（`sk_test_…`）★** を控える。
4. 開発者 → Webhook → エンドポイントを追加：
   - URL：`https://moreskosh.pages.dev/api/billing/webhook`（プレビューで試すなら、そのプレビューの URL）
   - 送るイベント：`checkout.session.completed`、`customer.subscription.created`、`customer.subscription.updated`、`customer.subscription.deleted`
   - 作ったエンドポイントの **署名シークレット（`whsec_…`）★** を控える。
5. 設定 → Billing → カスタマーポータル：有効にし、「サブスクリプションのキャンセル」を許可（既定の「請求期間の終了時」でよい）。カードの更新・請求書の履歴も許可。戻り先は既定のままでよい（Worker が `/account` を指定する）。
6. （任意）設定 → ブランディングで表示名「moreSkosh」等。

### 2.3 Cloudflare Pages（moreskosh プロジェクト → Settings → Variables and Secrets）

まず **Preview** 環境に入れて試し、問題がなければ Production にも入れる。

| 名前 | 値 | 種類 |
|---|---|---|
| `STRIPE_SECRET_KEY` | `sk_test_…`（2.2-3） | ★ Secret |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…`（2.2-4） | ★ Secret |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase の Secret key（2.1-2） | ★ Secret |
| `STRIPE_PRICE_MONTHLY` | 月 ¥1,000 の `price_…` | 平文 |
| `STRIPE_PRICE_YEARLY` | 年 ¥9,800 の `price_…` | 平文 |
| `BILLING_ALLOW_LIVE` | **設定しない**（本番の課金を始める合図のときだけ `1`） | 平文 |

設定後は再デプロイ（環境変数は次のデプロイから効く）。

### 2.4 テストモードでの確認（完了条件の流れ）

1. 学生の申告をしていないアカウントでログインし、/prep を開く →「ご利用プランが必要です」。
2. /account →「月 ¥1,000 で申し込む」→ Stripe の画面でテストカード `4242 4242 4242 4242`（期限は未来の任意、CVC 任意）→ /account に戻り「お申し込みを受け付けました」→ 数秒で「月額プランをご利用中」。
3. /prep が開く（利用できる）。
4. /account →「お支払いの管理・解約」→ ポータルで解約 →「解約の手続き済み、○○まで使える」。期間の終わりまでは /prep が開く。
5. 書き出し専用の確認：ダッシュボードのテストモードで、そのサブスクを「今すぐキャンセル」する（または Stripe CLI の Test clock で期間を進める）→ /prep が案内に戻る（「ご利用プランは終了しています」）→ /account から書き出し（テキスト・Word・全部の控え）ができる。
6. Webhook の配信履歴（開発者 → Webhook → エンドポイント）がすべて 200 であること。
7. 学生の申告をしたアカウントでは、申し込みなしで /prep が開き、/account に申し込みボタンが出ないこと。

### 2.5 本番の課金を始めるとき（本人の合図の後）

1. Stripe を本番モードにして 2.2 の 2〜5 をやり直す（価格・Webhook・ポータルは本番で別に作る）。
2. Cloudflare の Production に本番の `sk_live_…`・`whsec_…`・本番の価格 ID を入れ、`BILLING_ALLOW_LIVE=1` を設定して再デプロイ。
3. /privacy・/terms の有料化の節（「予定」「Stripe を予定」）を確定の文に改め、利用者へ知らせる（ポリシー §8「有料化を始める前に、このポリシーと規約を改めてお知らせします」）。預かる範囲に「Stripe の顧客 ID・サブスクの状態と期間」を書き足す。

## 3. 検証

- サーバー：`node tests/verify-billing-worker.mjs`（Worker を直接呼び、Stripe と Supabase は fetch の差し替えで模擬。署名の検証・本番の鍵の拒否・学生の拒否・Checkout とポータルの中身・通知の反映）。
- DB：`supabase/tests/billing_test.sql`（stub → account_base → billing の後。RLS・書き込み不可・有効の規則・退会の止め）。
- ブラウザ：`node tests/browser/verify-billing.cjs`（申し込む → 利用できる → 解約予約 → 期間終了で書き出し専用、学生、退会の止め）。
- 既存の /prep の検証は「サブスクが有効な利用者」で流す（`tests/browser/lib/account-session.cjs` の `ACCESS_CHECK`・`ACTIVE_SUB`）。オフラインは `verify-prep-login.cjs` の G・G2。
- ※ 実際の Stripe・Cloudflare での動作（テストモードの一通り）は、2 の設定の後に本人の確認が要る。

## 3.1 /pdf の有料分（#634）

/pdf のページ分のクレジット（都度払い）は同じ Worker・同じ webhook のエンドポイントで扱う（`/api/billing/pdf-checkout`、`checkout.session.completed` の mode=payment）。設定・運用は [pdf-credit.md](pdf-credit.md)。

## 4. 残り（この PR に入れていないもの）

- DB 側での書き込みの制限（解約後に枠1・枠2・設定へ書けないようにする RLS）：今は /prep の入口の出し分けで止めている（解約後は /prep を開けないので書く画面が無い）。必要なら別アクション（FUTURE）。
- 書き出し（全部の控え＝JSON）にサブスクの記録を入れるか：#601 で中身を変えないと決めたため入れていない（記録の正本は Stripe）。
- /privacy・/terms の文面の確定（2.5-3）。
