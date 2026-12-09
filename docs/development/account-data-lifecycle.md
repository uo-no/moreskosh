# 書き出し・退会・3年無ログイン削除（キュー #592、2026-12-09）

アカウント基盤（[account-base.md](account-base.md)）の上で、利用者が自分の持ち物を持ち出し、消し、長く使わなければ予告のうえ消えるまでの仕組み。

**Change Type**: FEATURE（書き出し・予告）／DOCUMENTATION（退会は既存の確認）。

## 1. 書き出し（/account「データの書き出し」）

自分の持ち物（枠1「集めたもの」・枠2「見たもの」・設定・/pdf の生成履歴・学生の申告）を、いつでも書き出せる。#592（2026-12-08）で2種類（Markdown／JSON）にしたのを、#601（2026-12-09 本人決定）で次の3つにした。形式名ではなく用途の名前で呼ぶ。利用者向けの .md は廃止。

| ボタン | 中身 | ファイル |
|---|---|---|
| テキストで書き出す | 箇所ごと（聖書の順：旧約→新約・章・節）に、**自分の訳文**と**自分のメモ**を、書いたとおりに並べる。記号の書き方（# など）は使わず、箇所は罫線で区切り、訳文/メモは【自分の訳文（日時）】の行で示す。UTF-8・先頭に BOM・改行 CRLF（メモ帳でそのまま読める） | `moreskosh-notes-YYYYMMDD.txt` |
| Word で書き出す | 上と同じ内容の .docx。表題＝Title、箇所＝見出し1、訳文/メモ＝見出し2（Word のナビゲーションに出る）。本文は1行＝1段落 | `moreskosh-notes-YYYYMMDD.docx` |
| 全部の控えを書き出す | 持ち物のすべて：`collected`（枠1）・`viewed`（枠2）・`settings`・`pdf_history`・`student_declaration`（#599）。`format: "moreskosh-account-export"`, `version: 2`。#601 で中身は変えていない | `moreskosh-account-YYYYMMDD.json` |

- .txt と .docx は同じ組み立て（`buildDoc`）から作るので、箇所の並び・メモと訳文は必ず一致する。利用者の本文は一字も変えない（足さない・整えない。改行の統一だけ。.docx では XML に置けない制御文字だけは落とす）。語カード・見たもの・設定・生成履歴・学生の申告は入れない（全部の控えにだけ入る）。聖書本文は保存していないので、どれにも入らない。
- 生成は画面側の `public/app/account/account-export.js`（DOM 非依存）。.docx は外部ライブラリを使わず、ブラウザ内で無圧縮 ZIP と最小限の WordprocessingML（`[Content_Types].xml`・`_rels/.rels`・`word/document.xml`・`word/_rels/document.xml.rels`・`word/styles.xml`）を組む。書名は `app/state/book-data.js`。表に無い書名コードはそのまま。
- JSON は #580 の版 1 から `viewed`（枠2）を足して版 2 にした（#592 の仕様が枠2を書き出しの範囲に含めたため）。
- 保存した冊子（#591 の印刷用 HTML）自体は書き出しに入れない。/pdf の「保存した冊子」から開いて印刷する（生成履歴は JSON に入る）。
- 再取り込み（JSON を読み込んで戻す）の画面は無い（JSON は持ち出し・将来の取り込みの保証用の控え）。

## 2. 退会（確認1回・即時・完全）

既存（#580）のまま。「退会する」→ 確認（1回）→「削除して退会する」で、その場で次をすべて消す。復旧の期間は置かない。

1. Storage `pdf-exports/{利用者ID}/` のファイル（旧 PDF・#591 の冊子 HTML）をブラウザが Storage API で消す。
2. RPC `delete_my_account`：ファイルが残っていれば止める（実体だけ残る事態を防ぐ）。残っていなければ `auth.users` の行を消し、`profiles`・枠1・枠2・設定・生成履歴は `on delete cascade` で消える。
3. 端末の付帯情報（最終利用日時・同期の印・保存先・無活動の知らせ）を消してログアウト。

確認：`supabase/tests/account_base_test.sql`（全表で本人の行が残らない・他の利用者は残る・ファイルが残れば止める）、`tests/browser/verify-account.cjs` G（確認1回・ファイル→RPC の順・冊子 HTML も消す・端末の情報も消える）。

## 3. 3年無ログイン削除の予告

規約（#593）に「最後に使ってから3年で削除。その前にメールで予告する」を盛り込む前提の仕組み。**この段階では仕組みと文面まで。実際の削除はしない（削除の関数も置いていない）。**

### 決め事
- 基準は `profiles.last_active_at`（ログイン中の端末が1日1回まで `touch_last_active` で記録）。
- 最後に使ってから**3年**で削除の対象。その**30日前**に予告メール（30日は提案。関数の引数で変えられる）。
- 予告の後に一度でもログインして使えば、予告は取り消し（`inactivity_notice_sent_at` を空に戻す）、期限は3年先へ延びる。

### DB（`supabase/migrations/20261209000000_inactivity_notice.sql`）
| 関数 | 役割 |
|---|---|
| `inactivity_notice_targets(p_notice_days = 30)` | 予告を送る相手：期限まで30日以内（期限切れを含む）で、まだ予告していない利用者。`user_id`・`email`・`last_active_at`・`delete_after`（削除予定日）|
| `mark_inactivity_notice_sent(p_user_ids, p_notice_days = 30)` | 送ったことを記録（範囲外・記録済みは変えない）。二重送信を防ぐ |
| `inactivity_deletion_candidates(p_notice_days = 30)` | 削除の対象の**一覧だけ**：3年を過ぎ、予告から30日以上たった利用者 |

どれも利用者・匿名からは呼べない（他人のメールアドレスが見えないように）。SQL Editor（postgres）からだけ使う。

### 予告メール
- 文面の正本：`supabase/templates/inactivity-notice-ja.txt`（件名・本文。差し込み：宛先・最終利用日・削除予定日・/account の URL）。続けて使う場合／データを残したい場合（書き出し）／このままでよい場合、を案内する。
- 差し込み：`node scripts/render-inactivity-notices.cjs <targets の結果（JSON/CSV）> [--out <フォルダ>]`。文面を作るだけで、ネットワーク・鍵・送信・DB には触れない。最後に、送信後に流す `mark_inactivity_notice_sent(…)` の SQL を出す。

### 運営者の手順（月1回の想定）
1. SQL Editor：`select * from public.inactivity_notice_targets();` → 結果を CSV（または JSON）で保存。
2. `node scripts/render-inactivity-notices.cjs targets.csv --out notices/` で文面を作る。
3. 送信用のアドレス（認証メールと同じ送信ドメイン）から1通ずつ送る。
4. 送れた相手について、手順 2 が出した `select public.mark_inactivity_notice_sent(array[…]::uuid[]);` を実行。

## 4. 残り（この項目の範囲外）

- **予告の自動送信**（FUTURE・要判断）：Supabase の Edge Function＋定期実行（pg_cron）＋送信サービスの API で自動化できる。送信サービス・費用・鍵の置き場の判断が要る。
- **実際の削除**（要判断・規約の確定後）：`inactivity_deletion_candidates()` の利用者について、Storage のファイル（Storage API）→ 利用者の削除。SQL から Storage の実体は消せないため、Edge Function か管理画面での作業になる。
- 規約・ポリシーの条項（#593）。
