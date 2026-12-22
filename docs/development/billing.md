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
- 無料モニター（#665）：`monitor.isMonitor()`（`is_monitor()`）が true なら、サブスクを見ずに使える。Worker もモニターの申し込みは 409 で断る。付与・期限・運用は §5。
- 無料トライアル（#667）：`trial.isTrial()`（`is_trial()`）が true なら、サブスクを見ずに使える。始めるのは本人（`start_trial()`）。Worker はトライアル中の申し込みを断らない。仕組み・運用は §6。
- 重なったときの表示の優先（`prepAccess()` の `reason`）：モニター → 学生 → サブスク → トライアル。サブスクが残っていれば、どの表示でも「お支払いの管理・解約」は出す。

### 1.2 オフライン（#552）

- `prepAccess()` は、オンラインで確かめて「使える」だった結果を端末（localStorage `acct_prep_access_v1`）に残し、オフラインや通信の失敗のときは、その期限（学生は卒業月の末日、サブスクは期間の終わり、モニター・トライアルは期限日の終わり）まで使う。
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
   - URL：`https://moreskosh.com/api/billing/webhook`（プレビューで試すなら、そのプレビューの URL）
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
- ブラウザ：`node tests/browser/verify-billing.cjs`（申し込む → 利用できる → 解約予約 → 期間終了で書き出し専用、学生、退会の止め、無料モニター（#665）の有効・期限切れ・重なり）。
- DB（#665）：`supabase/tests/monitor_grant_test.sql`（stub → account_base → `20261212000000_monitor_grant.sql` の後。本人だけ読める・本人も書けない・期限日まで有効・期限切れで無効・運営者の一覧・匿名不可・退会で消える・再実行してよい）。
- 既存の /prep の検証は「サブスクが有効な利用者」で流す（`tests/browser/lib/account-session.cjs` の `ACCESS_CHECK`・`ACTIVE_SUB`）。オフラインは `verify-prep-login.cjs` の G・G2。
- ※ 実際の Stripe・Cloudflare での動作（テストモードの一通り）は、2 の設定の後に本人の確認が要る。

## 3.1 /pdf の有料分（#634）

/pdf のページ分のクレジット（都度払い）は同じ Worker・同じ webhook のエンドポイントで扱う（`/api/billing/pdf-checkout`、`checkout.session.completed` の mode=payment）。設定・運用は [pdf-credit.md](pdf-credit.md)。

## 3.2 異常の記録と通知（#672）

課金まわりの Worker の失敗（webhook の署名検証失敗・webhook 処理の例外・課金 API の例外）は Supabase の `ops_events` に記録し、本番では Resend で運営者へ通知する（同じ種類は1時間に1通）。応答コードは変えない。設定・運用は [ops-events.md](ops-events.md)。

## 4. 残り（この PR に入れていないもの）

- ~~DB 側での書き込みの制限~~：#745 で実装した（[fishgate-access-rls.md](fishgate-access-rls.md)。FishGate だけが使う表に利用資格の RLS を足す。本番の DB への適用は本人の作業）。
- 書き出し（全部の控え＝JSON）にサブスクの記録を入れるか：#601 で中身を変えないと決めたため入れていない（記録の正本は Stripe）。
- /privacy・/terms の文面の確定（2.5-3）。

## 5. 無料モニター（キュー #665、2026-12-12）

**Change Type**: FEATURE。紹介者への無料モニターの依頼のため、カード登録なしで運営者が /prep（FishGate）を使えるようにする手続き。

- 決定（本人、2026-12-12）：運営者が SQL Editor で付ける。期限は付与から1年（期限日の当日・日本時間まで有効）。学生の申告の流用は記録が嘘になるので使わない。Stripe の100%クーポンはカード入力の画面を通るので使わない。
- 置き場所：`supabase/migrations/20261212000000_monitor_grant.sql`（表 `monitor_grants`・判定 `is_monitor()`・運営者の一覧 `monitor_grants_admin`）。`/pdf` の `pdf_print_unlimited`（#633）と同じ「別表・利用者は自分の行を読むだけ」の形。`profiles` の列にすると本人が自分に印を付けられるので使わない。
- 期限が過ぎると、`/prep` は通常の案内（ご利用プランが必要です）に、`/account` は申し込みの表示に自動で戻る（行は消さない）。集めたもの・メモ・自分の訳文の書き出しは、期限後も解約後と同じくいつでもできる。
- 表がまだ無い（マイグレーション未実行）ときは、画面も Worker も「付与なし」として動く（学生・サブスクの判定を止めない）。

### 5.1 判定の箇所（/prep を使えるか・申し込めるかを決めているところ）

| 箇所 | 役目 | #665 の変更 |
|---|---|---|
| `public/assets/js/account.js` の `Account.prepAccess()` | /prep を使える条件の唯一の組み立て（/prep の入口・ホーム・/account が読む） | モニター付与を3つ目の条件として追加（優先：モニター → 学生 → サブスク） |
| `public/app/compare/compare-page.js`（/prep の入口） | `prepAccess().allowed` で本文を開くか案内を出すか | 変更なし（`prepAccess()` を読むだけ） |
| `public/app/prep/dashboard-page.js`（/prep/dashboard） | ご利用の状態の表示・申し込みへのボタンの出し分け | モニターの表示を追加・ボタンを出さない |
| `public/app/account/account-page.js`（/account） | ご利用プランの欄の表示・申し込みボタン | モニターの表示を追加・申し込みボタンを出さない・Worker の 409 の文 |
| `public/_worker.js` の `/api/billing/checkout` | 学生（`is_student()`）は申し込みを 409 で断る | モニター（`is_monitor()`）も 409 で断る（二重の支払いを防ぐ） |
| DB `has_active_subscription()` | 「サブスクが有効か」だけを答える関数（画面の `billing.isActive` と同じ規則） | 変更なし。どの RLS・関数からも参照されておらず、/prep の可否を決めていない。サブスクの意味を保つため、モニターは別の関数 `is_monitor()` で答える |
| DB の RLS（枠1・枠2・設定など） | 本人の行だけ読み書き（サブスクの有無は見ない） | 変更なし（§4 のとおり、可否は入口の出し分けで決めている） |

### 5.2 運用の手順（運営者）

1. 相手に、moreskosh.com でアカウントを登録（ログイン）してもらう。
2. 相手から、登録したメールアドレスを運営者へ知らせてもらう。
3. 運営者が Supabase の SQL Editor で、以下を実行する（`'相手のメールアドレス'` を置き換える）。

付与（今日から1年。既に付与があれば何もしない）：

```sql
insert into public.monitor_grants (user_id, note)
select id, '紹介：○○' from auth.users where email = '相手のメールアドレス'
on conflict (user_id) do nothing
returning user_id, expires_on;
```

結果が0行なら、そのメールアドレスのアカウントがまだ無い（登録の前・綴りの違い）か、既に付与がある（一覧で確かめる）。

延長（今日から1年に延ばす。日付を直接指定してもよい：`expires_on = '2028-03-31'`）：

```sql
update public.monitor_grants
   set expires_on = ((now() at time zone 'Asia/Tokyo')::date + interval '1 year')::date
 where user_id = (select id from auth.users where email = '相手のメールアドレス')
returning user_id, expires_on;
```

取り消し（その場で終わる。持ち物は消えない）：

```sql
delete from public.monitor_grants
 where user_id = (select id from auth.users where email = '相手のメールアドレス')
returning user_id;
```

一覧（誰が・いつまで・今有効か）：

```sql
select * from public.monitor_grants_admin;
```

- 反映：相手の画面は、次に /prep・/account を開いたときに変わる（取り消しも同じ。オフラインの端末は、前に確かめた期限まで前の結果を使う：§1.2）。
- 退会すると付与の行も消える（on delete cascade）。
- 秘密の値は使わない（SQL Editor は運営者のログインで開く）。

### 5.3 法務ページ

- /privacy：預かるデータを網羅的に列挙しているため、無料モニターの記録が載っていない食い違いがあった。最小限の追記をした：§2 の冒頭の文と表に「無料モニター」（運営者が付与した方だけ：有効な最終日・付与の日時・運営者の控え）、§3 の利用の目的、退会で消えるものの一覧、§8 に「無料モニター」の段落（運営者が付与・期限1年・本人は見るだけ・一覧は運営者だけ・退会で消える）。
- /terms：変更していない。「7. ご利用プラン（FishGate）」の「学生は、6 の申告で無料です」は料金・学生の条件の記述で、運営者が個別に無料の利用を認める手続きはそれと食い違わない（一般の料金・学生の条件は変えていない）。


## 6. 2週間無料トライアル（キュー #667、2026-12-15）

**Change Type**: FEATURE。FishGate の入口（本人決定 2026-12-11：CTA → アンケート〈#668〉→ 完成したワークスペース → 登録＋2週間無料・カード不要 → 2週間後に課金画面）の前提となる、トライアルの仕組みだけを作る。

- 決定（本人）：期間は開始日（日本時間）を含めて14日。1アカウント1回（再開始・延長は本人にはできない）。カードは取らない（Stripe のトライアル機能は使わない）。終わっても自動で課金しない。列は `user_id`・`started_at`・`expires_on` の3つだけ、新規テーブルは `trial_grants` のみ（2026-12-15）。退会で消え、再登録すれば再び始められるのは意図して許容する（2026-12-15）。
- 置き場所：`supabase/migrations/20261215000000_trial_grant.sql`（表 `trial_grants`・開始 `start_trial()`・判定 `is_trial()`・運営者の一覧 `trial_grants_admin`）。形は §5 のモニター付与と同じで、違いは「始めるのが本人の操作（`start_trial()`、security definer）」であることだけ。利用者は表へ直接は書けない。
- 期限が過ぎても行は消さない（再開始の防止と、画面の「無料トライアルは終了しました。」の根拠）。期限後は /prep が通常の案内（ご利用プランが必要です）に戻る。集めたもの・メモ・自分の訳文の書き出しは、解約後と同じくいつでもできる。
- 表がまだ無い（マイグレーション未実行）ときは、画面は「トライアルなし・始められない」として動く（開始ボタンを出さない。ほかの判定を止めない）。
- DB の検証：`supabase/tests/trial_grant_test.sql`（stub-supabase.sql → 20261208000000_account_base.sql → 20261215000000_trial_grant.sql → このファイル。最後に `ALL PASS`）。

### 6.1 判定と表示の箇所

| 箇所 | #667 の変更 |
|---|---|
| `public/assets/js/account.js` の `Account.prepAccess()` | トライアルを4つ目の条件として追加（優先：モニター → 学生 → サブスク → トライアル）。`until` は期限日の 23:59:59（日本時間）。使えないとき（`reason: 'none'`）は `trial: 'available'｜'used'｜'unavailable'` を添える。`Account.trial`（`get`・`isTrial`・`start`）を追加 |
| `public/app/compare/compare-page.js` の `showPlanGate()`（/prep の入口） | `trial === 'available'` のときだけ「2週間無料ではじめる」を出す。押すと `start_trial()` → 開き直し。`'used'` のときはボタンを出さず「無料トライアルは終了しました。」を加える |
| `public/app/prep/dashboard-page.js`（/prep/dashboard） | トライアル中は「無料トライアル中です（◯月◯日まで）。…」、申し込みボタンは出さない。未使用で使えないときは案内に「2週間無料で試せます。」を加える |
| `public/app/account/account-page.js`（/account） | トライアル中・未使用・終了の表示を同じ言い方で追加。トライアル中は申し込みボタンを出さない（モニター・学生と同じ） |
| `public/_worker.js` の `/api/billing/checkout` | 変更なし。トライアル中でも申し込みは断らない（トライアルの後に続けるための申し込みを止めない。学生・モニターと違い、無料が続く扱いではないため） |

### 6.2 運用の手順（運営者）

適用：Supabase 管理画面の SQL Editor に `supabase/migrations/20261215000000_trial_grant.sql` の全文を貼って1回実行する（何度実行してもよい）。確かめ：`select * from public.trial_grants_admin;` がエラーなく0行以上を返す。

一覧（誰が・いつ始めて・いつまで・今有効か。新しい順）：

```sql
select * from public.trial_grants_admin;
```

延長（例外の対応。日付を直接指定する）：

```sql
update public.trial_grants
   set expires_on = '2027-01-31'
 where user_id = (select id from auth.users where email = '相手のメールアドレス')
returning user_id, expires_on;
```

リセット（もう一度始められるようにする。行を消すと、次に /prep を開いたとき開始ボタンが出る）：

```sql
delete from public.trial_grants
 where user_id = (select id from auth.users where email = '相手のメールアドレス')
returning user_id;
```

- 延長・リセットは運営者だけが SQL Editor で行う。変更の履歴は持たない（`updated_at` を足さない。§5 と同じ）。
- 開始数の推移は `started_at`、期限後の契約への移行は `subscriptions` と `user_id` で結んで数える（集計用のテーブルは作らない）。
- 反映：相手の画面は、次に /prep・/account を開いたときに変わる（オフラインの端末は、前に確かめた期限まで前の結果を使う：§1.2）。

### 6.3 法務ページ

- /terms「7. ご利用プラン」：トライアルの期間（開始日を含めて14日）・カード不要・自動課金なし・1アカウント1回・開始日時と期限日を記録することを1項目追記。
- /privacy：§2 の冒頭の文と表に「無料トライアル」（始めた方だけ：開始の日時と有効な最終日）、§3 の利用の目的、退会で消えるものの一覧、§8 に「無料トライアル」の段落。預かるのは開始日時と期限日の2つだけで、開始の経路などは記録しないことを明記（アンケート回答〈#668、端末内のみ〉やワークスペース構成の同期とは別の記録）。
- /tokushoho「2. 販売価格」：トライアルの期間・1回限り・カード不要・自動課金なしを1段落追記。
