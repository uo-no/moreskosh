# ブログ（/ja/blog/）の記事の追加と公開

キュー #623 で作った最小構成のブログ。SEO/AEO の実験として運用し、効果は Search Console のページ群別の実測で判断する。

## 置き場所

| もの | パス | 種別 |
|---|---|---|
| 記事ソース（正本） | `tools/blog/content/ja/<cluster>/<slug>.md`（カテゴリー記事）・`tools/blog/content/ja/case/<slug>.md`（判断ケース記事） | 手で書く |
| 設定（表示名・説明文・クラスタ・判断ケースの節の見出し） | `tools/blog/blog.config.json` | 手で書く |
| 生成器 | `scripts/build-blog.cjs` | コード |
| ページ | `public/ja/blog/…/index.html` | 生成物（直接編集しない） |
| リンクレジストリ | `public/assets/data/blog/link-registry.json` | 生成物 |
| サイトマップ | `public/sitemap-blog.xml`（公開済みの URL があるときだけ）と `public/sitemap.xml` への登録 | 生成物 |
| 見た目 | `public/css/blog.css`（`/css/static-pages.css` の後に読む。値はトークンのみ） | コード |

## 記事を追加する

1. 上の置き場所に Markdown を1つ置く。フロントマターは次のとおり。

   | 項目 | 必須 | 内容 |
   |---|---|---|
   | `title` | ○ | 記事の題（本文に `#` の見出しは書かない） |
   | `slug` | ○ | URL の末尾。カテゴリー記事は英小文字・数字・ハイフン。判断ケース記事は `<book>-<chapter>[-<verse>]-g<strong>-<lemma>`（例 `hebrews-2-g1024-brachy`） |
   | `series` | ○ | `category` か `case` |
   | `cluster` | カテゴリー記事のみ | `blog.config.json` の `clusters` の `id`（例 `infinitive`） |
   | `order` | 任意 | クラスタ索引での並び（小さい順。無ければ末尾に slug 順） |
   | `description` | ○ | meta description と一覧の説明文 |
   | `datePublished` | ○ | `YYYY-MM-DD`。未公開の間は `""` でよいが、公開するときは必須 |
   | `dateModified` | ○ | `YYYY-MM-DD` |
   | `query` | ○ | 担当する検索クエリ（ページには出さない） |
   | `lemmas` | ○ | 関連する Strong 番号の配列（例 `["G1024"]`。無ければ `[]`） |
   | `refs` | ○ | 関連する箇所の配列（例 `["HEB 2:7"]`。新約の書の略号＋章:節） |
   | `faq` | 判断ケース記事のみ | `- q: "問い"` と `  a: "答え"` の組の並び。ページの可視 FAQ と FAQPage の構造化データの両方に同じ文字列で使う |
   | `published` | ○ | `true` / `false` |

2. 本文で使える書き方：`##`・`###` の見出し、段落、`>` の引用、`|` の表、`-` と `1.` の箇条書き（字下げで入れ子）、`---`、`**強調**`、`[文字](URL)`。ブロック内の改行はそのまま改行として表示される。
3. 判断ケース記事は構成の順が決まっている。最初の `##` の前に「答えの要約」の段落を1つだけ置き、その後の `##` の見出しは `blog.config.json` の `caseSections` と同じ順・同じ文言にする（違うと生成器が止まる）。関連リンクと FAQ は生成器が末尾に付ける。

## 公開する・非公開に戻す

1. `published: true` にし、`datePublished` を入れる（非公開に戻すときは `published: false`）。
2. `node scripts/build-blog.cjs` を実行する。記事ページ・索引・サイトマップ・リンクレジストリが作り直され、非公開に戻した記事のページは消える。
3. `node scripts/build-blog.cjs --check` が差分なしで終わることを確かめ、ソースと生成物をまとめてコミットする。

`published: false` の記事はページを作らず、トップ・索引・サイトマップ・リンクレジストリのどれにも載らない。公開済みの記事が1本もない索引ページは noindex になり、サイトマップにも載らない。

## 生成器が付けるもの

- カテゴリー記事：JSON-LD（Article＋BreadcrumbList）、パンくず、「原文をアプリで読む」（`refs` の各節をアプリのリーダーで開く `/ja/<BOOK>/<章>/<節>`。語ページ・章ページの橋渡しと同じ形）、関連リンク（同じクラスタの前後の記事、`lemmas` のうち語ページがある語、`refs` の章ページ）。
- 判断ケース記事：上記に加え、見出し直下の答えの要約（`.bl-answer`）と FAQ（可視テキスト）。JSON-LD は Article＋FAQPage＋BreadcrumbList。
- ギリシャ文字：本文・表・索引の説明文・パンくず・FAQ のギリシャ文字の連なりを `<span lang="grc" class="bl-grc">` で囲む（記事に HTML を書く必要はない）。書体は Noto Serif（`--font-greek-inline`。/pdf 用に自前配信済みの部分集合を使う）（キュー #675）。
- 表の列幅：どの列も最小幅（約6字）を持つ。本文のセルがすべて8字以下の列には `.bl-short` を付け、その列は折り返さない（キュー #675）。列幅を記事に書く必要はない。
- リンクレジストリ：`byStrong`（Strong 番号→記事 URL）と `byChapter`（`"BOOK 章"`→記事 URL）。公開済み記事のみ。語ページ・章ページから記事へ戻るリンク（消費側）は未実装（第2段階）。

## 表示名・説明文を変える

`blog.config.json` の `series`（シリーズの表示名と説明）、`clusters`（クラスタの表示名と説明。新しいクラスタはここに足す）、`labels`（見出し・リンクの文言）、`footerLinks`（ブログトップとクラスタ索引のフッターの導線。キュー #910）を編集して再生成する。判断ケースシリーズの表示名 `series.case.label` は「判断の分かれる用例」（2026-12-14 本人決定）。
