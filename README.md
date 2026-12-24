# moreskosh

ギリシャ語新約聖書・七十人訳（LXX）を、原語に触れながら読み進めるための**静的Webアプリ**。
画面はビルドなしの静的ファイルで、ブラウザ上で動作する。本番: https://moreskosh.com
（配信には Cloudflare Pages の Worker とデプロイ時の検索索引の生成、アカウント機能には Supabase を使う。[docs/structure.md](docs/structure.md)）

**「1タップで、翻訳の向こう側へ。One tap, BEYOND TRANSLATION.」**

> この README は**案内板**である。詳細は持たず、行き先だけを示す。
> 規則は [CLAUDE.md](CLAUDE.md)、仕様と履歴は [docs/](docs/)、コマンドは `package.json` を正とする。

---

## Quick Start

1. **コードを書く前に [CLAUDE.md](CLAUDE.md) を読む。** 目的・設計思想・禁止事項がそこにある。
2. 画面はビルド不要。`public/` を静的配信すれば動く（URL の振り分けと Worker は適用されない。[docs/maintenance.md](docs/maintenance.md) §1）。
3. 実行できる作業（監査・テスト・ビルド）は `package.json` の scripts を参照する。生成・監査スクリプトの運用は [scripts/README.md](scripts/README.md)。

---

## 目的

**「聖書がよく分かった」＝原著者の意図がより正確に理解できること。** アプリの成否はこの一点で測る。
研究の網羅性ではなく、**読む体験**を中心に置く。解析は読書を助ける手段であって、目的ではない。
（First Principle の詳細は [CLAUDE.md](CLAUDE.md)。）

---

## 現在の姿

- **画面**: 本文閲覧（`public/index.html`）、統合検索（`/search`）、説教準備の FishGate（`/prep`）、冊子の PDF（`/pdf`）ほか。一覧は [docs/structure.md](docs/structure.md) §2。
- **言語入口**: URL のパス接頭辞 `/ja/`・`/en/`・`/sv/` で UI 言語が決まる（接頭辞 ＞ 保存済み設定 ＞ 初回はブラウザ判定）。スペイン語は非公開（`/es` は 410）。
- **収録データ**: `public/bible_data/`（新約・七十人訳）と `public/translations/`（口語訳・文語訳・WEB・RVR1909・Karl XII）。
- **読み方**: 口語訳／語順で読む／文の構造で読む／語の役割で読む、と StudyPanel による語の分析。

---

## 正本として管理する範囲

**GitHub を唯一の正本とする。** 本リポジトリが持つのは、アプリを成立させるもの一式：

- アプリのコード・配信データ（`public/`）
- 生成・監査スクリプト（`scripts/`）とテスト（`tests/`）、CI（`.github/`）
- 現行仕様・設計原則・履歴（`docs/`）／ 開発ルール（`CLAUDE.md`）

> **3リポジトリ体制について（2026-11-07 実態に合わせて修正）**: 構想上の gnt-editorial（SNS運用）／ knowledge-library（研究背景・完了監査・判断履歴）は**まだ設立されていない**。設立されるまでの間、完了記録・判断履歴は本リポジトリの `docs/archive/` と `docs/development/` に置く。設立時に [docs/development/INDEX.md](docs/development/INDEX.md) の分類を移行台帳として使う。
> ローカル専用データは `.gitignore` を正とする。

---

## ディレクトリ構成（トップレベル）

```
moreskosh/
├── public/            配信されるもの（moreskosh.com）
├── words/             語ページの生成物（別の Pages プロジェクトで配信）
├── scripts/           生成・監査・回帰テスト（scripts/README.md）
├── tests/             ブラウザテスト・検索テスト
├── supabase/          アカウント基盤の SQL と検査
├── docs/              設計・仕様・手引き・履歴（docs/README.md）
├── tools/             ブログの記事ソース
├── work/              生成の源泉データ（lowfat XML、apparatus TEI）
├── proper-nouns/      固有名詞の同定の源泉
├── semantic-domains/  意味領域の割り当ての源泉
├── hebrew/            赤版（申命記）のデータと変換
├── ntsja-book/        辞書を本にする生成器
├── design-system/     設計側のトークン・文書
├── dev/               作業ごとの写真・試作
├── .github/           CI
└── .claude/           エージェント定義
```

---

## どこを読むか

| 文書 | 役割 |
|---|---|
| **README.md**（本書） | 全体像・現在地・行き先の案内板 |
| **CLAUDE.md** | 開発ルール・設計思想・禁止事項（**書く前に必ず**） |
| **docs/structure.md** | 画面・データ・配信のつながり |
| **docs/maintenance.md** | 文言の直し方・データの作り直し・公開の手順 |
| **docs/** | アプリ仕様・アーキテクチャルール・AI作業フロー・現行仕様・完了記録（入口は docs/README.md） |
| **scripts/README.md** | スクリプトの区分・生成手順・データ書き込みのガード規約 |
| **package.json** | 実行できるコマンド（監査・テスト・ビルド） |

原則：**README は詳細を持たない。** 書きたくなったら CLAUDE.md か docs/ に置き、ここからは指すだけにする。

---

## 将来方針

- 正本は常に GitHub。ローカルは clone / 作業場として扱う。
- 機能追加は「読むことを助けるか」で判断する。
- 仕様は docs の現行仕様へ、完了記録は履歴へ。gnt-editorial / knowledge-library が設立されたら、その時点で責務に応じて移す。
- 公開条件・ライセンスは `docs/` の該当文書を正とする。権利確認前に公開範囲を広げない。
- 原則が現実と矛盾したら、思想を曲げず、まず CLAUDE.md / 本 README を更新する議論から始める。
