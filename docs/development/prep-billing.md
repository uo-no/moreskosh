# /prep のサブスクリプション（キュー #594）

> Change Type：FEATURE。/prep を使える条件（#588 の「ログインだけ」）を差し替え、Stripe のサブスクリプションと学生の申告（#599）を1か所の判定にまとめる。
> 本番の課金は、本人の合図（Cloudflare の環境変数 `BILLING_LIVE=on`）があるまで有効にならない。

## 1. 決まっていること（Notion のキュー #594 が正本）

- 価格：一般は月 ¥1,000・年 ¥9,800。学生は申告だけで無料（Stripe を通さない）。
- 売るのはサイト内での /prep の利用。本文や版の買い切りとは混ぜない。読むことと検索は無料のまま。課金の壁は /prep だけ。
- 解約後：サイト内の利用は止まるが、アカウントは自分の持ち物の書き出し専用の状態で残る。
- 秘密情報（Stripe のシークレットキー等）はコードにも Notion にも書かない。本人が Stripe と Cloudflare の管理画面で設定する。
- 置き場所は静的サイト＋Cloudflare Pages（このリポジトリは `_worker.js` の advanced mode なので、`functions/` ではなく `_worker.js` に置く）。

## 2. 構成

```text
ブラウザ（/prep・/account・/account/student）
  │  Account.prepAccess()   ← /prep を使える条件はここだけ（account.js）
  │    ログイン済み かつ（student.isStudent() または billing.isActive()）
  │    壁を置くか：GET /api/billing/config の paywall
  │
  ├─ Supabase（publishable key・RLS）：rpc is_student / rpc has_active_subscription / prep_subscriptions（自分の行を読むだけ）
  └─ Cloudflare _worker.js /api/billing/*（要ログイン：Supabase のアクセストークンを Authorization で送る）
        checkout   → Stripe Checkout（mode=subscription）の URL
        portal     → Stripe のお支払いの管理（解約・カード・領収書）の URL
        cancel-now → 退会の前に、その場で解約
        webhook    ← Stripe の知らせ。署名を確かめ、サブスクを Stripe から取り直して prep_subscriptions に写す（Supabase の Secret key）
```

### 2.1 DB（`supabase/migrations/20261209020000_prep_subscription.sql`）

- `prep_subscriptions`（1アカウント1行。`user_id` が主キー、退会で連鎖削除）：Stripe の顧客ID・サブスクID・状態・プラン（monthly／yearly）・今の期間の終わり・解約予定・更新日時だけ。カード情報は持たない。
- 利用者（authenticated）は自分の行を**読むだけ**（insert／update／delete の権限なし）。書くのは Worker（Secret key）だけ。匿名は不可。
- `has_active_subscription()`：状態が `active`／`trialing` で、今の期間の終わり＋2日（知らせの遅れの猶予）より前なら true。解約の予約中（`cancel_at_period_end`）も期間の終わりまでは true。`past_due`・`canceled`・`incomplete`・`unpaid` は false。
- 運営者の一覧：SQL Editor で `select * from public.prep_subscriptions_admin;`。

### 2.2 Worker（`public/_worker.js` の `/api/billing/*`。`_routes.json` に `/api/*` を追加）

- Stripe は SDK を使わず REST を直接呼ぶ（ビルド工程を持たないため）。金額はコードに持たず、Price ID を環境変数で指す。
- Webhook は署名（`Stripe-Signature`、HMAC-SHA256、時刻のずれ5分まで）を確かめる。知らせの中身は信用せず、サブスクを Stripe から取り直して写す（順番の入れ替わり・古い知らせに強くする）。別の申し込みが有効な間に古い申し込みの終了の知らせが来ても、有効な方を上書きしない。
- 扱う知らせ：`checkout.session.completed`、`customer.subscription.created／updated／deleted／paused／resumed`。ほかは 200 で受け取って何もしない。
- 期間の終わりは、古い API 版（サブスク直下の `current_period_end`）と新しい版（items 側）の両方を読む。解約予定は `cancel_at_period_end` と `cancel_at` の両方を見る。
- **本番の合図**：`STRIPE_SECRET_KEY` が本番（`sk_live_…`／`rk_live_…`）のときは、`BILLING_LIVE=on` が無ければ申し込み・ポータル・解約を受け付けない（503）。
- **壁の有無**：`PREP_PAYWALL=on` のときだけ /prep に壁を置く。未設定なら壁なし（ログインだけで使える #588 のまま）。この PR を本番へ出しても、環境変数を入れるまで /prep の挙動は変わらない。
- 戻り先（決済の後）は同じサイトのパスだけ（`//…`・`\` は既定の `/account` に直す）。

### 2.3 画面

- **/prep の入口**（`app/compare/compare-page.js`）：ログイン済みなら `Account.prepAccess()` を待ってから開く。使えないときは本文の代わりに「/prep のご利用」の案内：申し込み（月額・年額）と「学生の方は、申告だけで無料で使えます」（`/account/student?return=<この箇所>`）を並べる。解約後（`ended`）は「書き出し専用」の文面とアカウントの画面への入口。決済から戻った直後（`?billing=done`）は、知らせが届くまで最大20秒「確かめています」で待つ。`?billing=cancel` は「お申し込みは完了していません。」。
- **/account/student**（`app/account/student-page.js`）：`?return=/prep/…` で来たら、申告して学生の扱いになった時点で、そのまま /prep のその箇所へ戻る。
- **/account**（`account-page.html`・`app/account/account-page.js`）：「/prep の利用とお支払い」の欄。プランの状態（無料／学生（期限つき）／月額／年額、解約予定・書き出し専用）と、学生の申告の1行（状態＋「申告する」／「変更・取り消し」）を同じ欄に出す。独立した「学生の申告」の欄はやめた。入口は、申し込み（未申し込み・学生でないとき）と「お支払いの管理・解約」（Stripe に記録があるとき）。申し込みの後は /account に戻り、反映を待って読み直す（/account から /prep への新しい導線は足していない）。
- **退会**：有効な申し込みがあれば、先に `/api/billing/cancel-now` で解約する。解約できなければ退会を止める（請求だけが続く事態を防ぐ）。

### 2.4 オフライン（/prep のオフライン化 #552）

- オフラインでは判定を確かめられないので、この端末で最後に確かめた結果を、その有効期限（サブスクは今の期間の終わり、学生・壁なしは数日）まで使う。結果が端末に無ければ通す。
- `/api/billing/config` が取れないとき（ローカルの静的配信・Worker の障害）は壁なしとして扱う。払っている人を締め出すより、壁が一時的に開く方を選んだ。

### 2.5 守っていないもの（設計上の判断）

- これは画面の出し分けで、/prep の配信（静的ファイル）と、本文・訳・辞書の公開データは止めていない（#588 と同じ）。利用者のデータの読み書きの範囲は RLS が決める。解約後に枠1・枠2へ書き込めないようにする DB 側の制限は入れていない（書き込みは /prep の画面からだけで、その画面が止まるため）。

## 3. 本人の作業（設定の一覧）

秘密情報はこの文書にも書かない。値は各管理画面で作り、Cloudflare の環境変数（**暗号化**）に入れる。

### 3.1 Supabase

1. SQL Editor で `supabase/migrations/20261209020000_prep_subscription.sql` を1回実行する（account_base・student_declaration の後）。
2. Settings → API Keys で **Secret key**（`sb_secret_…`）を1つ作る（名前は例えば `cloudflare-billing`）。Cloudflare の `SUPABASE_SECRET_KEY` にだけ入れる。

### 3.2 Stripe（まずテストモード）

1. 管理画面の「テストモード」をオンにする。
2. 商品を1つ（例：「/prep の利用」）作り、価格を2つ：**月額 ¥1,000（毎月）**・**年額 ¥9,800（毎年）**。それぞれの Price ID（`price_…`）を控える。
3. 開発者 → API キーで、テスト用シークレットキー（`sk_test_…`）を控える（制限付きキーでもよい：Customers・Checkout Sessions・Subscriptions・Customer portal の書き込み）。
4. 開発者 → Webhook → エンドポイントを追加：URL は `https://<プレビューのホスト>/api/billing/webhook`（本番は `https://moreskosh.pages.dev/api/billing/webhook`）。イベントは `checkout.session.completed`・`customer.subscription.created`・`customer.subscription.updated`・`customer.subscription.deleted`。署名シークレット（`whsec_…`）を控える。
5. 設定 → Billing → カスタマーポータル：一度「保存」して有効にする。解約を許可し、**解約は「請求期間の終わりに」**を選ぶ（画面の文面「解約しても、期間の終わりまでは使えます」と合わせるため）。プランの切り替え（月額⇄年額）を許すかは任意（許すなら2つの価格を登録）。
6. 設定 → ビジネス情報・公開情報（明細に出る名前など）、日本の特定商取引法の表記が要るかは本人の判断（コードは関与しない）。

### 3.3 Cloudflare Pages（moreskosh → 設定 → 変数とシークレット）

Production と Preview は別々に設定できる。**テストはまず Preview だけ**に入れる。

| 名前 | 値 | 種類 |
|---|---|---|
| `STRIPE_SECRET_KEY` | `sk_test_…`（本番に移るとき `sk_live_…`） | シークレット |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…`（テスト用と本番用で別） | シークレット |
| `STRIPE_PRICE_MONTHLY` | 月額の `price_…` | テキスト |
| `STRIPE_PRICE_YEARLY` | 年額の `price_…` | テキスト |
| `SUPABASE_SECRET_KEY` | `sb_secret_…` | シークレット |
| `PREP_PAYWALL` | `on`（/prep に壁を置く。未設定なら壁なし） | テキスト |
| `BILLING_LIVE` | 本番の合図。**本人が決めるまで入れない** | テキスト |

変数を変えたら、再デプロイ（そのブランチの最新を再実行）で反映される。

### 3.4 テストモードでの確かめ方（完了条件の流れ）

1. Preview の URL で /account にログインし、/prep/compare を開く → 「/prep のご利用」の案内が出る。
2. 「月額で申し込む」→ Stripe の決済画面でテストカード `4242 4242 4242 4242`（期限は未来の任意・CVC 任意）→ /prep に戻り、「確かめています」の後に本文が開く。
3. /account →「/prep の利用とお支払い」が「月額（次の更新：…）」。→「お支払いの管理・解約」→ Stripe のポータルで解約 → /account が「月額（…で解約。それまでは使えます）」。
4. 期間の終わりを待たずに確かめるには、Stripe の管理画面でそのサブスクを「今すぐキャンセル」する（または Stripe CLI の Test clock）→ /prep が「書き出し専用」の案内になり、/account の書き出しは使える。
5. 別のアカウントで、/prep の案内 →「学生の申告へ」→ 申告 → そのまま /prep に入れる。/account に「学生（…まで）」と学生の行が同じ欄に出る。

### 3.5 本番へ移すとき（本人の合図の後）

1. Stripe を本番モードにして、価格・Webhook（本番の URL）・ポータルを同じように作る。
2. Cloudflare の **Production** に本番の値と `PREP_PAYWALL=on`・`BILLING_LIVE=on` を入れる。
3. /privacy・/terms の【要確認】（Stripe・返金の扱い・料金）を確定する。

## 4. 検証

- DB：`supabase/tests/prep_subscription_test.sql`（stub-supabase → account_base → student_declaration → prep_subscription → このファイル。最後に `ALL PASS`）。
- Worker：`node tests/verify-billing-worker.mjs`（Stripe・Supabase は fetch の差し替えで模擬。署名は本物と同じ作り方）。
- ブラウザ：`node tests/browser/verify-prep-billing.cjs`（Supabase と /api/billing/* は Playwright で模擬）。既存の `verify-account.cjs` は /account の欄の変更に合わせて K0・K6b を更新。
- 未確認：実際の Stripe（テストモード）と実際の Supabase での通し。§3.4 の手順で本人の環境で確かめる。

## 5. 残り

- 返金の扱い（期間の途中の解約・退会）：今の作りは日割りの返金をしない（Stripe の既定）。/terms の【要確認】で本人が決める。
- 3年無ログイン削除（#592）で、有効な申し込みのあるアカウントを消すときの解約：削除の実行は未着手（account-data-lifecycle.md）。実行を作るときに、`cancel-now` と同じ解約を先に入れること。
- Stripe 側の顧客の記録は、退会後も Stripe に残る（会計の記録として）。消すかは本人の判断。
