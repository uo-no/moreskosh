# アカウント基盤（キュー #580）

サイト全体で1つのアカウント基盤（ログイン・利用者別保存・端末間接続の土台）。/prep の最小形A（別途仕様化）と /pdf の生成済み PDF 再ダウンロードは、この基盤の上に乗る。

- 仕様の正本：Notion「Claude 実行キュー」#580 の埋め込み（確定版・2026-12-08、本人の決定）。同じ内容がブランチ `work/account-base-spec` の `account-base/spec.md` にある。
- Supabase プロジェクト：moreskosh（Northeast Asia (Tokyo)、無料プラン）。Project URL `https://qtybsbykpkdkpbfvxnwa.supabase.co`。ブラウザには Publishable key（公開キー）だけを置く。**Secret key は使わない・リポジトリに置かない。**

## 1. 構成

| ファイル | 役割 |
|---|---|
| `supabase/migrations/20261208000000_account_base.sql` | テーブル・RLS・Storage バケツと方針・RPC（何度流しても同じ結果） |
| `supabase/tests/stub-supabase.sql`・`supabase/tests/account_base_test.sql` | DB の検証（素の Postgres に auth・storage の模擬を作って流す） |
| `public/assets/vendor/supabase/` | `@supabase/supabase-js` 2.120.0 の UMD 配布物（改変なし・MIT。`VERSION.txt`・`LICENSE`） |
| `public/assets/js/account.js` | `window.Account`：ログイン・ログアウト・無活動30日・保存先・枠1/枠2/設定/生成履歴の読み書き・書き出し・退会 |
| `public/assets/js/login-methods.js`・`tests/browser/verify-google-login.cjs` | ログイン方法の共通部品（#878。1.5）と、Google の新しい方式の検証 |
| `public/assets/js/account-badge.js` | 既存画面に足す「ログイン状態の表示」と「保存先の切り替え（端末内→アカウント）」 |
| `public/account-page.html`・`public/app/account/account-page.js` | アカウント設定の最小画面（`/account`）：ログイン／ログアウト・書き出し・退会 |
| `public/_redirects` | `/account` → `account-page.html` |
| `public/_headers` | 全体の CSP の `connect-src` に Supabase の URL を足す |
| `supabase/tests/student_declaration_test.sql` | 学生の申告（#599）の DB 検証 |
| `supabase/tests/billing_test.sql`・`tests/verify-billing-worker.mjs`・`tests/browser/verify-billing.cjs` | /prep の有料化（#594）の DB・Worker・ブラウザの検証（[billing.md](billing.md)） |
| `supabase/tests/ops_events_test.sql`・`tests/verify-ops-events-worker.mjs` | 異常の記録と通知（#672）の DB・Worker の検証（[ops-events.md](ops-events.md)） |
| `supabase/migrations/20261212000000_monitor_grant.sql`・`supabase/tests/monitor_grant_test.sql` | FishGate の無料モニター付与（#665）の表・判定と DB 検証（運用は [billing.md](billing.md) §5） |
| `supabase/migrations/20261215000000_trial_grant.sql`・`supabase/tests/trial_grant_test.sql` | FishGate の2週間無料トライアル（#667）の表・開始・判定と DB 検証（運用は [billing.md](billing.md) §6） |
| `tests/browser/verify-account.cjs` | ブラウザ検証（Supabase への通信は模擬） |
| `tests/browser/verify-prep-login.cjs`・`tests/browser/lib/account-session.cjs` | /prep のログイン必須化の検証（#588）と、検証で「ログイン中」を作る部品 |
| `tests/browser/verify-prep-collected.cjs`・`tests/verify-compare-collected.cjs` | /prep の枠1「集めたもの」の検証（#589） |
| `tests/browser/verify-prep-viewed.cjs`・`supabase/tests/viewed_items_test.sql` | /prep の枠2「見たもの」の記録（#590）のブラウザ検証と、200件の頭打ちの DB 検証 |

### 1.1 データの形（Postgres、すべて利用者IDに紐づけ、RLS で本人の行だけ）

| 表 | 中身 | 仕様 |
|---|---|---|
| `profiles` | 最終利用日時 `last_active_at`・3年無ログイン削除の予告を送った日時 `inactivity_notice_sent_at`（#592） | §4・§7（長期未使用の判定の材料） |
| `collected_items` | 枠1「集めたもの」：`kind` = `word_card`（見出し語・Strong・語義番号・引用ポインタ。**本文は持てない**＝check 制約）／`memo`／`translation`。箇所（書名・章・節）で束ねる索引 | §5 枠1 |
| `pastel_pastes`（#831） | PasteL で貼った文・箇所・日時・出会った引用の番号と翻訳状態。無料なので利用資格は見ない。形と方針は [pastel-page.md](pastel-page.md) §5 | — |
| `viewed_items` | 枠2「見たもの」：日時・箇所・語（見出し語＋Strong）・レーンのみ。**update の権限なし**（書き込みさせない）。挿入のたびに新しい200件だけ残す（トリガー） | §5 枠2 |
| `user_settings` | 設定同期：`(利用者, キー)` に JSON 1つ。資産とは別の表 | §5 設定同期 |
| `pdf_history` | /pdf 生成履歴：日時・対象（冊子の題・`/pdf?url=…`）・ページ数・保存した冊子のパス（任意。#591 から入る） | §5 /pdf |
| Storage `pdf-exports` | 保存した冊子（印刷用 HTML・`text/html`。旧設計の `application/pdf` も受け付ける）。非公開・1ファイル20MB まで。`{利用者ID}/…` のフォルダの中だけ読み書き | §5 /pdf |

決済情報は持たない。どの表も匿名（anon）には権限なし。利用者の削除で全表の行が `on delete cascade` で消える。

### 1.2 ログインとセッション

- **方式は2つだけ**：Google（#878 から `signInWithIdToken`。iPhone などは `signInWithOAuth`。下の 1.5）とメールリンク（`signInWithOtp`）。パスワード方式の画面・処理は作っていない。
- **紐づけ**：同じ検証済みアドレスなら Supabase の自動リンクで同一アカウント（Supabase の既定の動作。未検証のアドレスでは紐づかない）。手動リンク（Manual linking）は有効にしない。
- **メールリンクの流れ**：implicit（リンクの戻り先の URL に一時的にトークンが付き、`account.js` が読み取ってすぐ URL から消す）。PKCE だと「リンクを申し込んだのと同じブラウザで開く」必要があり、メールアプリ内のブラウザで開くと失敗するため、受け皿としての到達性を優先した。
- **無活動30日**：Supabase の無活動上限は Pro 機能のため、端末ごとの最終利用日時（`localStorage` の `acct_last_used_v1`）で判定する。起動時に30日を超えていれば**この端末だけ**ログアウトし、次の画面で一度だけ知らせる。使うたび（起動・画面に戻ったとき・ログイン）に更新するので、使っている限りは切れない。絶対期限は付けない（Supabase 側の Time-box も設定しない）。
- **ログアウト**：この端末＝`signOut({ scope: 'local' })`、全端末＝`signOut({ scope: 'global' })`。
- **オフライン**（#588）：期限切れのトークンを更新できないとき（オフライン・通信の失敗）は、ログアウトではないので端末に残っているセッションで続ける。`navigator.onLine === false` のときは更新を待たない（supabase-js は更新を約30秒くり返すため）。見えるデータの範囲は RLS が決めるので、これは画面の出し分けにしか効かない。

### 1.3 既存画面に足したもの（§8：ログイン状態の表示と保存先の切り替えだけ）

- **/pdf**：面の右上にバッジ。登録は任意（未ログインでも従来どおり使える）。保存先が「アカウント」のときだけ、印刷の操作ごとに生成履歴を記録し、**冊子の印刷用 HTML を Storage へ保存する**（#591。/pdf は PDF ファイルを作らず、ブラウザの印刷で PDF にするため、保存するのは HTML）。ログイン中の既定は「アカウント」（「この端末」に切り替えれば保存しない）。再ダウンロード＝保存した冊子を開いて印刷（PDF 保存）で、1日3ページの枠は生成の印刷でだけ消費する。詳細は [pdf-phase1.md](pdf-phase1.md)「保存と再ダウンロード（#591）」。
- **/prep（作業台 /prep/{書}/{範囲}・ダッシュボード /prep/dashboard。#643 以前は /prep/compare）**：**ログインが必要**（§6、#588。下の 1.4）。箇所バーの右にバッジ。保存先が「アカウント」のとき、画面の構成（面の配置・表示単位・訳・文字サイズ等＝「レーン構成・表示設定」）を設定同期の対象 `prep.compare_config` としてアカウントへ上げる。起動時にアカウント側が新しければ端末へ反映し、一度だけ読み込み直す（同じタブでは繰り返さない）。シェルの読み込みが増えたので `/prep/sw.js` の `SHELL_VERSION` を 2 に上げた。
  - #771 から：作業台にはログイン状態のバッジと保存先の選択を出さない（人型のアイコンはアカウントの項目だけ。保存先はアカウント設定だけ）。`AccountBadge` の読み込みも外した。
- 保存先の既定は「この端末」。ログインしていなければ常に「この端末」。

### 1.4 /prep のログイン必須化（#588）

- 対象：/prep の画面（作業台の箇所URLとダッシュボード。#643 以前は `/prep/compare` だけ）。リーダー（本文を読む）・検索・/pdf は対象外で、ログインなしのまま。
- `compare-page.js` は起動時に**箇所の読み込みより先に** `Account.init()` を待つ。未ログインなら本文・訳・辞書のデータは読み込まず、本文の代わりにログインの案内（箇所バー・下部ナビも出さない）を出す。#878 から、案内の中で直接「Google でログイン」「メールでログイン」ができる（`/account` を経由しない。1.5）。
- 戻り先：案内からのログインは元の箇所（ホームは `/prep/dashboard`）。/account はログインの戻り先（Google・メールリンクとも）を `?return=` の箇所にする。戻ってきた URL の `#access_token=…` は `account.js` が読んでから消す。
  - **直した不具合**：以前は `Account.init()` が箇所の読み込みの後（箇所バーのバッジを描くとき）に初めて呼ばれ、その前に `navigateDone` が URL を `?ref=` だけに書き換えていた。このため /prep に戻ってきたときのトークンが読まれずに消え、**ログインしたのに未ログインのまま**になっていた（戻り先がずれて見える原因）。
- 開いている間にログアウト（/account・別のタブ）すると案内に切り替わる。案内の間にログインすると開き直す。
- 案内に出す知らせ：無活動30日でログアウトした直後（一度だけ）、ログイン用のリンクの期限切れ・使用済みで戻ってきたとき。#878 から、ホームの案内にも同じ知らせを出す（`LoginMethods.notice()`）。
- これは画面の出し分けで、配信そのもの（静的ファイル）は止めていない。本文・訳・辞書のデータは公開のデータで、利用者のデータは RLS が守る。
- 既存の /prep の検証（`verify-compare-page.cjs`・`verify-compare-import.cjs`）は、`lib/account-session.cjs` で端末にセッションを置いた「ログイン中」で流す（Supabase への通信は起きない）。

### 1.5 ログイン方法の共通部品と Google の方式（#878）

- **部品**：`public/assets/js/login-methods.js`（`window.LoginMethods`。見た目は `css/components.css` の `.login-*`）。ワークスペースの案内・ホームの案内・`/account` は一式（`mount`）、`/prep/start` は Google のボタンだけ（`google`。メール欄は「登録」の文言と常に開いた形が違うため、画面側のまま）を使う。
- **Google の方式は2通り**：
  - `popup`：このサイトの上で Google の既製ボタン（Google Identity Services）を出し、受け取った ID トークンを `signInWithIdToken` で Supabase に渡す。Google の画面に出る行き先が supabase.co でなくなる。
  - `redirect`：従来の `signInWithOAuth`。
- **どちらになるか**（`googleMode()` の1か所）：既定は `popup`。次のときは `redirect`。
  - iPhone・iPad（`GIS_ON_IOS = false`）。ポップアップが動くことを実機で確かめるまで、従来のままにしてある。
  - `https://moreskosh.com` 以外（プレビュー・手元）。Google Cloud に登録した生成元（`GIS_ORIGINS`）だけで使える。
  - Google の部品を8秒以内に読み込めないとき。
  - URL に `?google=popup`／`?google=redirect` を付けると、その画面だけ指定できる。
- **nonce**：ボタンを出すたびに作り直す。Google には SHA-256（16進）、Supabase には元の値を渡す。Supabase の Skip nonce checks は OFF のまま。
- **ID トークン**は変数で受けて Supabase に渡すだけ。中身を読まず、URL・ログ・localStorage に残さない。検証は Supabase のサーバーが行う。
- **通信**：Google の部品は、ボタンが見えるときにだけ読む（ログイン済みの `/account`・登録の欄を開く前の `/prep/start` では読まない）。`popup` の画面では、ボタンを押す前に Google への通信が起きる。
- **ヘッダ**：`_headers` の `/*` の CSP に `https://accounts.google.com/gsi/…` を足した（script・style・connect・frame）。COOP は付けていない（既定のまま）。
- **戻し方**：`login-methods.js` の `GIS_ENABLED` を `false` にすると、全端末が従来の方式に戻る。Google Cloud に足した生成元は残しても害がない。

**iPhone での確認（本人）**：どちらかの URL を iPhone で開き、Google でログインする。

- 本番に出てから：`https://moreskosh.com/prep/dashboard?google=popup`（`?google=popup` を付けない人の iPhone は従来のまま）
- 本番に出す前：プレビューの生成元（`https://<ブランチ名の別名>.moreskosh.pages.dev`）を Google Cloud の「承認済みの JavaScript 生成元」に一時的に足し、プレビューの `/prep/dashboard?google=popup` を開く

動いたら `GIS_ON_IOS` を `true` にする。動かなければ、従来のまま（iPhone の Google の画面には supabase.co が出る）か、redirect mode の受け口を作るかを本人が決める。

## 2. 適用手順（Supabase 管理画面。リポジトリからは実行できない作業）

> 実装からは Publishable key しか使わないため、DB の作成（DDL）や認証の設定はリポジトリ側から実行できない。以下は本人（管理者）が管理画面で行う。

1. **SQL を流す**：SQL Editor に `supabase/migrations/` の各ファイル（`20261208000000_account_base.sql` → `20261208010000_pdf_booklet_html.sql`（#591）→ `20261209000000_inactivity_notice.sql`（#592）→ `20261209010000_student_declaration.sql`（#599）→ `20261209030000_billing.sql`（#594。Stripe の設定とあわせて [billing.md](billing.md) §2））の全文を、この順に貼って実行する（どれも何度実行してもよい）。
2. **URL の設定**（Authentication → URL Configuration）：
   - Site URL：`https://moreskosh.com`
   - Redirect URLs：`https://moreskosh.com/**`（プレビュー環境で試すなら、その URL も足す）
3. **Google ログイン**（Authentication → Sign In / Providers → Google）：Google Cloud で OAuth クライアント（Web アプリ）を作り、承認済みのリダイレクト URI に `https://qtybsbykpkdkpbfvxnwa.supabase.co/auth/v1/callback` を入れる。#878 から、「承認済みの JavaScript 生成元」に `https://moreskosh.com` も入れる（1.5）。Client ID／Client Secret を Supabase に登録して有効にする（この Client Secret は Supabase の管理画面にだけ入れ、リポジトリには置かない）。
4. **メールリンク**（Providers → Email）：
   - Email provider を有効、「Confirm email」を有効（未検証アドレスでの紐づけを防ぐ）。
   - Email OTP Expiration を **900 秒（15分）** にする（1回限りは Supabase の既定）。
   - パスワードでの新規登録・ログインの画面はこちらでは作らない（API 側の Email ＋パスワードは使わない）。
5. **メール送信**（Authentication → Emails → SMTP Settings）：自前の SMTP を設定する（内蔵の送信は1時間2通まで）。送信ドメインの DNS に **SPF・DKIM・DMARC** を設定する（送信事業者の案内どおり）。テンプレート「Magic Link」の文面は日本語にする。
6. **無料プランの一時停止**：1週間まったくアクセスがないとプロジェクトが一時停止する。開発中に空白ができたら管理画面から再開する（データは消えない）。

## 3. 検証

- DB：素の Postgres（16 で確認）に `supabase/tests/stub-supabase.sql` → マイグレーション → `supabase/tests/account_base_test.sql` の順に `psql -v ON_ERROR_STOP=1` で流す。最後に `ALL PASS`。
  確かめる内容：利用者作成で profiles ができる／語カードは本文を持てない／他人の user_id で書けない／設定は (利用者, キー) で1行／枠2は200件まで・古いものから間引く／枠2は編集できない／Storage は自分のフォルダだけ／他人のデータは見えない／匿名は表も RPC も使えない／PDF が残っていれば退会を止める／退会で預かりデータがすべて消え他の利用者は残る。
  枠2の200件の頭打ち（ちょうど200件までは残る・201件目で最古が消える・500件でも新しい200件・利用者ごと・欄は日時／箇所／語／レーンだけ）は `supabase/tests/viewed_items_test.sql`（#590）が単独で確かめる（同じ手順で、最後に `ALL PASS`）。
  3年無ログイン削除の予告（#592）は `supabase/tests/inactivity_notice_test.sql`（3つのマイグレーションの後に流す）。
  ※ auth・storage は模擬。実際の Supabase での動作は適用後に確認が要る。
- 書き出しの .txt・Word（#601）：`node tests/verify-account-export.cjs`（Word で開けるかは LibreOffice の変換と python-docx で確かめる）。予告メールの差し込み：`node scripts/render-inactivity-notices.cjs --selftest`。
- ブラウザ：`node tests/browser/verify-account.cjs`（本番の `_redirects`・`_headers` を再現して配信。Supabase への通信は Playwright で模擬するので、CSP がその接続を許していることも同時に確かめる）。

## 3.5 学生の申告（#599）

- **目的**：学生が自己申告だけで /prep を無料で使えるようにするための受け皿。証明書類は求めない・持たない。
- **画面**：専用ページ /account/student（#600 で /account から分離。/account には入口ボタンと状態の1行だけ。未ログインなら /account のログインへ送り、ログイン後に戻る）。入力は学校名・学年・卒業年月の3項目だけ。申告・変更（同じ欄で上書き）・取り消しができる。
- **保存**：`student_declarations`（1アカウント1行。`user_id` が主キー）。列は学校名・学年・卒業年月（月初の日付）・`student_until`（卒業月の末日。自動計算）・申告日時・更新日時だけ。RLS で自分の行だけ。更新できる列は3項目だけ。取り消しは行の削除（記録も消える）。退会で連鎖削除。
- **学生の扱い**：卒業月の末日（日本時間）まで。過ぎると `is_student()` が false を返し、自動で終わる（行は消さない）。
- **運営者の一覧**：SQL Editor で `select * from public.student_declarations_admin;`（誰が・いつまで学生か・今学生か）。API（利用者・匿名）からは読めない。
- **書き出し**：JSON の `student_declaration` に入る（未申告は null）。テキスト・Word の書き出しには含めない。
- **/prep の判定への組み込み（提案・未実装）**：判定は `rpc('is_student')`（`Account.student.isStudent()`）を読むだけで済む。組み込みの場所は #594（Stripe）の「/prep を使える条件」と同じ1か所にまとめるのが素直なので、#594 で入れることを提案する。この PR では /prep の挙動を変えていない。
- **検証**：DB は `supabase/tests/student_declaration_test.sql`（account_base → このマイグレーションの後に流す。最後に `ALL PASS`）。ブラウザは `tests/browser/verify-account.cjs` の K。
- **文面**：/privacy §8・/terms §6 に、申告の項目・期限・変更と取り消し・運営者だけが見ることを反映（判定への組み込みは未実装のため【要確認】は残す）。

## 4. 残り（この基盤の上に乗るもの・本人の作業）

- **保存の上限（提案・未実装）**：#591 の PR で「直近50件、古いものから自動で削除（枠2と同じ方式）」を提案。利用者の承認後に別アクションで実装する。それまでは1ファイル20MB の既存上限だけ。
- **#591・#592 の適用**：上の「適用手順」1 のとおり、`20261208010000_pdf_booklet_html.sql`（バケツに `text/html` を許可）と `20261209000000_inactivity_notice.sql`（3年無ログインの予告）を SQL Editor で1回ずつ実行。
- **書き出し・退会・3年無ログイン削除**（#592）：[account-data-lifecycle.md](account-data-lifecycle.md)。予告の自動送信と、実際の削除の実行は未着手（同文書「残り」）。
- **/prep の枠1・枠2の画面**：枠1「集めたもの」は #589 で済み（[comparison-view-phase-a.md](comparison-view-phase-a.md)「枠1『集めたもの』」。語カードの引用ポインタ `citation` は、辞書 PDF のページ番号のデータが実行時に無いので `null` のまま）。枠2「見たもの」の**記録**は #590 で済み（同じ文書「枠2『見たもの』」）。一覧の表示と枠1へ上げる操作は未着手（FUTURE）。登録必須化は #588 で済み（1.4）。
- **プライバシーポリシーと利用規約**（#593：下書きを /privacy・/terms に掲載済み。[legal-pages.md](legal-pages.md)。確定は本人）：下書きの確定。§7 の削除・長期未使用（3年ログインなし→30日前にメールで予告のうえ削除）の条項を利用規約に入れる。予告の仕組みは #592（account-data-lifecycle.md）。
- 上の「適用手順」2〜5。
