# FishGate の入口ページを今の画面と4段の流れに改修（#957）

2026-12-30。変更種別：UX・DOCUMENTATION。FishGate 本体の画面・機能は変えていない。

## 変えたこと

- 流れを4段にした：箇所を開く → 語と節を見る → 命題を自分の言葉で書く → 見たものから選んで書き出す。
- 冒頭の説明を1文にした（meta description も同じ文）。
- 外したもの：端末の再現画面とスクロール演出（`landing-fit.js` は削除。上の帯の出し入れは `landing.js` へ）、研究ソフト／紙への足し方の2枚、比較表、「どんな道具か」の机の横の段落。以前の文面は git の履歴にある。
- 残したもの：スポルジョンの引用3つ（文面は不変）、ネヘミヤ記 3:3、「AI が聖書を翻訳することはありません。」、持たないもの、現在のご案内、よくある質問、しないこと。
- 画像：`public/assets/img/prep/`（PC の列表示1枚とスマホ4画面）。撮り直しは `node scripts/capture-prep-screens.cjs`。
- 入口は増やしていない（`/prep/start` のボタン2つ、語ページへのリンク1つ、フッターと /about）。

## 公開前の条件

「記録はワークスペースごとに分かれます」は #953 の列（`collected_items.place_from`・`place_to`）が本番にあって成り立つ。2026-12-30 の時点で本番には無い（公開キーでの読み取りが `column does not exist`）。マージの前に `docs/development/fishgate-record-place-953.md` §5 を実行する。

## 並行する作業との関係

画像は #955・#956・#958 が入る前の画面。列のタブの帯（#955）やワークスペースの単位（#958）が変わったら撮り直す。

## 検査

- `tests/browser/verify-prep-landing.cjs`：受け入れ条件に合わせて書き直した。
- `tests/browser/verify-prep-yellow.cjs`：段の数（3→4）と、旧見本画面の確認の削除。
- `tests/visual-baseline/lp-{sp,pc}.png`：撮り直した（ほかの画面の基準画像は変えていない）。
