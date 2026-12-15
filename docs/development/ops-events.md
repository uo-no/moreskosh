# 異常の記録と通知（キュー #672、2026-12-16）

課金まわりの Worker（`public/_worker.js` の `/api/billing/*`）で落ちたところを Supabase の `ops_events` に記録し、本番では Resend で運営者へメールする。
新しいサービスは足さず、既存の Supabase と Resend（送信ドメイン moreskosh.com 認証済み）で閉じる。

## 1. 何を記録するか

| kind | 発火点 | 応答（従来どおり） |
| --- | --- | --- |
| `webhook_signature_failure` | Stripe からの通知（`/api/billing/webhook`）の署名を確かめられなかった（署名なし・不一致・期限切れ） | 400 |
| `webhook_processing_error` | 通知の処理中の例外（Stripe から取り直せない・subscriptions／クレジット台帳に書けない等） | 502（Stripe が再送する） |
| `billing_api_error` | 申し込み・お支払いの管理・パック購入の API（`/api/billing/checkout`・`portal`・`pdf-checkout`）の例外 | 502 |

- `detail`（jsonb）：`path` と、例外なら `status`・`message`（伏せ字のうえ 200 字まで）、webhook なら `event_type`、署名失敗なら `has_signature_header`。
  秘密の値・個人情報（メールアドレスを含む）は入れない（`opsScrub` でメールアドレス・鍵・トークン・JWT を伏せる）。
- 対象外：認証（Supabase Auth は Worker を通らない。Supabase のログが正本）、日次サマリー・新規登録数の監視・Cloudflare のレート制限との連動（第2段）。

## 2. 通知

- 本番だけ、Resend（`https://api.resend.com/emails`）で `ALERT_EMAIL` へ1通。送信元 `moreSkosh <noreply@moreskosh.com>`。
- 件名「`[moreSkosh] <kind>`」、本文は **時刻（日本時間）・概要・ops_events の行 id** の3行だけ。
- 抑制：同じ kind の通知は1時間に1通まで。判定は DB の `ops_claim_notification(id)`（直近1時間に同じ kind で `notified = true` の行があれば通知しない。advisory lock で同時の呼び出しも1通に収める）。記録は全件残す。
  送信に失敗したら、その行の `notified` を false に戻す（次の発生で改めて通知する）。
- 本番の判定：`BILLING_ALLOW_LIVE=1`（本番の課金の合図）か、ホストが `moreskosh.com`・`www.moreskosh.com`・`moreskosh.pages.dev`。
  Preview（`<ブランチ>.moreskosh.pages.dev` 等）では送らない（記録だけ）。
- 記録・通知は `ctx.waitUntil` で応答の後に回し、例外はすべて握る（本処理と応答コードは変わらない）。

## 3. 本人の設定

1. Supabase：SQL Editor で `supabase/migrations/20261216000000_ops_events.sql` の全文を1回実行する（何度実行してもよい）。
   確認：`select count(*) from public.ops_events;` が 0。
   未実行のあいだも Worker は落ちない（記録できず、通知もしない）。
2. Cloudflare Pages の **Production** に Secret で2つ登録し、再デプロイする：
   - `RESEND_API_KEY`（Resend の API キー。送信権限だけのキーでよい）
   - `ALERT_EMAIL`（通知を受け取るメールアドレス）
   未設定なら通知は送らず記録だけ。Preview には入れなくてよい（入れても Preview では送らない）。

## 4. 運用の SQL（SQL Editor）

```sql
-- 直近の記録
select id, kind, created_at at time zone 'Asia/Tokyo' as jst, notified, detail
from public.ops_events order by id desc limit 50;

-- 種類ごとの件数（直近7日）
select kind, count(*), max(created_at) from public.ops_events
where created_at > now() - interval '7 days' group by kind order by 2 desc;

-- 古い記録の掃除（自動では消さない。例：90日より前）
delete from public.ops_events where created_at < now() - interval '90 days';
```

## 5. 検証

- サーバー：`node tests/verify-ops-events-worker.mjs`（Worker を直接呼び、Stripe・Supabase・Resend は fetch の差し替えで模擬。Preview は記録のみ・本番は1通・1時間の抑制・同時2件で1通・鍵の未設定や記録／送信の失敗で本処理が落ちない・発火点3つの kind と detail・伏せ字・waitUntil）。
- DB：`supabase/tests/ops_events_test.sql`（stub → `20261216000000_ops_events.sql` の後。anon・authenticated は読み書き不可・RLS 有効でポリシーなし・抑制の規則・再実行してよい）。
- 既存：`node tests/verify-billing-worker.mjs` が変わらず通ること。
- ※ 実際の Preview での確認（署名不正の webhook を送って1行記録されること）と、本番でのメール受信は、3 の設定の後に本人が行う。
  Preview での送り方の例：`curl -X POST https://<ブランチ>.moreskosh.pages.dev/api/billing/webhook -H 'Stripe-Signature: t=1,v1=00' -d '{}'`（Preview に Stripe・Supabase の設定がある場合。無ければ 503 で何も記録しない）。
