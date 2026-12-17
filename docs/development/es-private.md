# スペイン語の全面非公開＋英語の未確認明示（キュー #722）

状態：実装済み・PR 作成まで（マージは合図待ち）。Change Type：FEATURE（表示の取り下げ）＋DOCUMENTATION。

## 決定（2026-12-17、本人承認済み）
判定者は現時点でどの言語にも不在。英語は明示して残す。スペイン語は全面非公開（眠らせて残す）。スウェーデン語は現行のまま（2027年1月中旬に別途判断）。#721 は本項目に統合。

## 変更
| 面 | 内容 |
|---|---|
| `public/_worker.js` | `/es`・`/es/*` は 410（Gone）。日本語へ寄せない。`X-Robots-Tag: noindex`。語ページの中継・他言語の OGP より先に判定 |
| `public/assets/js/i18n.js` | `SUPPORTED` から es を外す（保存済み・ブラウザ言語が es でも en に落ちる）。`/es` を言語プレフィックスとして扱わない |
| `public/index.html`・`public/search-tool.html` | 言語メニューの es ボタンを外す（4か所） |
| `public/sitemap-core.xml` | `/es`・`/es/search` の URL と全 `hreflang="es"` を外す |
| `scripts/build-static-pages.cjs` | `LANGS`・`WORD_LANGS` から es を外す。生成物（`public/sitemap-pages.xml`・ja/en/sv の語ページと章ページの hreflang）を再生成。`words/_headers` に `/es/*` の noindex を追加 |
| 英語の未確認の明示（凍結文） | 英語の全語ページの h1 直後（生成）、`en.json` の `page.appinfo` の AI 節 |
| 日本語の未確認の明示（凍結文） | `app-shell.js` の出典・ポリシーの AI 節 |

## 眠らせて残したもの（削除していない）
`words/es/`（4,800 語ページ）、`public/es/book/`（260 章）、`public/assets/i18n/es.json`、assets/data 内の es 系データ、`T.es`・`CREDITS.es` ほか生成器の es 辞書、アプリ内の `I18N.lang === 'es'` 分岐。`public/sw.js` の SHELL にも es.json が残る（無害。変えていない）。

## 復活の手順
1. `_worker.js` の `GONE_PATH` を外す。
2. `i18n.js` の `SUPPORTED` とプレフィックスの正規表現へ es を戻す。
3. `index.html`・`search-tool.html` の es ボタン、`sitemap-core.xml` の es を戻す。
4. `build-static-pages.cjs` の `LANGS`・`WORD_LANGS` へ es を戻して再生成する。

## 検証
`node tests/verify-es-private.mjs`（57 件）。ブラウザ確認の写真：`dev/es-private-722/screenshots/`。

## 追記：Preview で英語の語ページに凍結文が出なかった件（2026-12-17）
- 原因：生成側（`words/en/word/*`）には入っていた（ブランチ上の全 4,800 件）。ただし `/en/word/*` は Worker が語ページ側のプロジェクト（`moreskosh-words`）の**本番**へ中継するため、本体のプレビューには本番の古い語ページ（凍結文なし。2026-12-17 に本番の語ページ側で確認）が出ていた。
- 修正：Preview（`<ブランチ>.moreskosh.pages.dev`）では、同じブランチ名の語ページ側のプレビュー（`<ブランチ>.moreskosh-words.pages.dev`）を先に見て、200/304 でなければ本番へ落とす。本番・ハッシュ付き URL・`WORDS_ORIGIN` 指定は従来どおり。
- 本番への反映は、このブランチのマージ後に語ページ側のプロジェクトが再デプロイされた時点。
