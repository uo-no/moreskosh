# FishGate「はじめの3問」（/prep/start、キュー #668）

Change Type: FEATURE（UX）。仕様の正本は Notion「Claude 実行キュー」#668。トライアルの仕組みは #667（billing.md §6）。

## 流れ

LP の CTA「あなただけのワークスペースをつくろう」→ `/prep/start`（登録なしで3問）→ 完成画面（材料の要約チップ）→
「保存して、2週間無料ではじめる」→ 登録（Google／メールリンク。戻り先は `/prep/start`）→ 「2週間無料ではじめる」（`Account.trial.start()`）→ `/prep/dashboard`。
学生・モニター・契約・トライアル中（`Account.prepAccess().allowed`）のアカウントは、`/prep/start` を開くとアンケートを出さず dashboard へ送る。

## 端末内の保存（サーバーには何も送らない）

| キー | 中身 | 消える時 |
| --- | --- | --- |
| `prep_start_answers_v1` | Q1 言語（ja/en/grc/other）・その他（sv/es/own）・Q2（yes/later）・Q3（dict/dist）・step・done・applied。回答時刻は持たない | dashboard（使える状態）を開く直前。`/prep/start` 経由（トライアル開始・既に使える状態）と、dashboard-page.js が使える状態で開かれたとき（学生の申告から直接来た人）。登録の途中で離れた人（使えない状態）は残り、完成画面から再開する |
| `compare_config_v1`（既存） | ワークスペース構成。回答は `mats`・`read`・`insp` へ変換して書く（既にある構成は、この3つだけ替える） | 消さない |
| `prep_start_import_hint_v1` | Q2「取り込む」の人に、ワークスペースを初めて開いたとき取り込み案内を1回だけ出す印 | 案内を出した時点（compare-page.js の showArrivalHint） |

アンケートの回答・集計のためのテーブル・列は足さない。サーバーに届くのは、登録後に「保存先＝アカウント」を選んだ場合の構成（`user_settings` の `prep.compare_config`）だけで、既存の仕組みのまま。

## 回答 → 構成（app/prep/start-page.js の planOf）

- 日本語→`tr:JA1955`、英語→`tr:WEB`、ギリシャ語→`greek`、スウェーデン語→`tr:KARLXII1873`、スペイン語→`tr:RVR1909`。並びは ギリシャ語 → 日本語 → 英語 → その他。
- `read`：ギリシャ語があれば `greek`、なければ並びの先頭。材料が1つも決まらないとき（その他だけを選び、追加を選ばない等）は `mats`・`read` を書かない（未判定を埋めない）。
- Q3：語義を確かめる→`insp.tab='dict'`。使い方の分布まで見る→`insp.tab='dist'`・`insp.dist='author'`。
- 既に構成がある端末は、書く前に確認する（「今のワークスペースの並びを、回答に合わせて変えますか」。変えない選択もできる）。この画面が書いた構成（`applied`）は確認なしで書き直す。

## 仕様どおり・仕様の外（結果欄にも記載）

- 辞書の言語切替は対象外：英語だけを選んでも語義は日本語（NTSJA）で出る。
- 「自分の訳を取り込む」（Q1 その他の追加選択）は材料を増やさない（訳名が未定のため）。取り込み案内の対象は Q2「取り込む」の人だけ（仕様どおり）。
- 回答のサーバー送信・集計は将来の検討事項（同意文言と匿名集計の設計が別途必要）。

## 検証

`tests/browser/verify-prep-start.cjs`（S1〜S10）。既存の verify-prep-landing・verify-prep-login・verify-compare-page は CTA の行き先と `_redirects` の期待値だけ更新。
