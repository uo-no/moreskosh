# 説教ビルダー：比較表示 Phase A（/prep/compare）実装記録

キュー #543（2026-12-05）。凍結仕様「説教ビルダー：比較表示 Phase A 仕様（2026-12-05 凍結）」＋改訂2（並列表示のレイアウト全パターン）＋改訂3（読み方モードを表示単位に）の実装。

## 位置づけ

- 研究モード（作る側の道具）。読書モード（リーダー）の表示・動作は変えない。課金・アクセス制御は含めない。
- **非公開**（2026-12-05 本人指示）：公開側の画面（リーダー・トップ・メニュー・語ページ等）からの導線は付けない。sitemap にも載せない。ページは `noindex`。URL を知っている場合だけ届く。公開の判断は後で本人がする。

## ファイル

| ファイル | 役割 |
|---|---|
| `public/prep-compare.html` | 画面の殻（HTML/CSS）。リーダーの描画部品を読み込む（boot.js・モバイル画面・ガイド等の起動系は読み込まない） |
| `public/app/compare/compare-prelude.js` | リーダー部品より前に読む準備（日本語で動かす／StudyPanel 用の関数の空実装） |
| `public/app/compare/compare-data.js` | DOM 非依存：箇所の解析、辞書カードの組み立て、形態の日本語ラベル |
| `public/app/compare/compare-page.js` | 画面：面の配置・表示単位・選択連動・構成の保存 |
| `public/_redirects` | `/prep/compare` → `prep-compare.html` の書き換えと、旧パス `/build/compare` からの 301（catch-all の前） |
| `tests/browser/verify-compare-page.cjs` | 受け入れ条件のブラウザ検証 |

## 材料（既存資産のみ・新規データ生成なし）

- 本文：`bible_data/nt/<BOOK>/<ch>.json`。訳：`translations/<CODE>/<BOOK>/<ch>.json`（JA1955・BUN・WEB・KARLXII1873・RVR1909）。
- 語義：`assets/data/igsd/sense-map.json`（verseId → `G…:語義ID`）＋`igsd/lemmas/<Strong>.json` の senses＋`igsd/strong-alias.json`。リポジトリ内は lemmas が1フォルダ（4,800件）で、core／extended の区別は各ファイルの `collation`。
- 固有名詞：`assets/data/proper-nouns/identifications.json`（540件）。その節を refs に含む同定だけを出す（どの人物かをこちらで決めない）。
- 構造・役割：`assets/data/sr/`、公開可否 `assets/data/rk-availability.json`。
- 描画：リーダーの `buildRepresentation`・`WordOrderRenderer`・`GreekTextRenderer`・`renderDAReadingView`・`_renderRoleReadingView` をそのまま呼ぶ。リーダー側のファイルは変更していない。読書モードの見た目の CSS は index.html の該当規則を `.cmp-root` の下に写した（値は同じ。リーダー側を変えたら揃える）。

## 判断の記録

- **語の役割で読むの公開可否**：仕様（改訂3）どおり `rk-availability.json` の章×デバイス（PC＝pc、900px 以下＝sp）だけで決める。リーダー本体の「PC では一旦非表示」（`reading-support.js`、2026-10-31 のユーザー方針）はリーダーの方針として、この画面では使わない。そのためリーダー部品が内部で呼ぶ `_roleReadingAvailableFor` を、この画面の中でだけ同じ規則に差し替えている。現データでは PC は全章可、モバイルは全章不可。**リーダーの方針をこの画面にも及ぼすべきかは本人確認事項**。
- **言語**：日本語の画面として動かす（i18n.js の前に app_lang を 'ja' にし、読み終えたら元に戻す。利用者のリーダーの言語設定は変えない）。
- **形態**：`morph-decoder.js` の `decodeMorph`（正準）で値を取り、PDF 冊子と同じ日本語ラベル表で名前を置き換える。
- **訳の節ハイライト**：語単位の対応データがないので節単位まで。
- **語の役割で読むの範囲**：章を描いて、範囲に掛からない文を隠す（文は節の途中で切れるので、範囲に掛かる文は残す）。
- **使徒教父レーンの削除（#544、2026-12-05 本人決定）**：単位の選択肢・空状態の面・モバイル下部ナビの「教父」を取り除いた（下部ナビは本文・辞書の2項目）。面の仕組みは汎用のまま残す。既定の構成は横2分割（本文＋辞書、55/45）。旧構成（localStorage）に残る `fathers` は、PC では面の復元時に他の単位へ置き換わり、モバイルでは本文／辞書に落ちる。
- **底本の違い（#545）**：校異レーンの最初の実装。面の単位「底本の違い（SBLGNT／NA28）」。材料は本人が全件判定済みの `assets/data/na28-judgments.json`（566件、affects 61件・no_effect 505件。入力ブランチ `work/na28-judgments-data` の `data/na28-judgments.json` とバイト同一。内容は変更していない）。表示は選択範囲に重なる項目（loc は「章:節」か「章:節-節」）の SBLGNT の読み・NA28 の読み・種別（diffType）。affects の項目だけ本人の一言（note）をそのまま出し、no_effect は読みの提示のみ（評価ラベル・主張文なし）。範囲内に違いがなければ「この範囲に底本の違いはありません。」だけ。取得はこの単位を表示したときだけ（静的 fetch）。節の選択に連動して節単位でハイライト。モバイルは既存の単位と同じく分割の下段で選べる。既存の校異装置（apparatus）とは別物。

## 未実装（仕様どおり）

- 自由度レベル2（カタログからのレーン追加・リンクセット・名前付きプリセット等）、Abbott-Smith の並置（Phase B）。
- モバイル分割の高さのドラッグ変更（努力目標）は未実装（50/50 固定）。キーボード左右での語の移動（努力目標）は実装。

## ホーム画面アイコン（#546、2026-12-05）

- /build は独立したサービスとして、BibleGreen とは別のアイコンを持つ。比較画面の HTML だけに `apple-touch-icon`（`/icons/build-apple-touch-icon.png`、180×180）と `apple-mobile-web-app-title`（「比較表示」）を指定した。リーダー側・本体アイコンは不変。
- 図柄は V5E（2026-12-05 本人決定）：白背景に黒い線画（線幅50/1280、角丸71）。左に縦長の面、右に上下2段の面。文字・帯は入れない。原稿は `public/icons/build-icon.svg`。
- PNG はヘッドレス Chromium で原稿から書き出した（180px）。

## パスの変更（#547、2026-12-05）

- 本人の決定：この道具は原稿を「作る」ものではなく、調べる場所から書く場所へ繋ぐハブなので、`/build` は実態に合わない。正規のパスを `/prep/compare` に変更した（名称そのものは未定。ホーム画面の名前「比較表示」は据え置き）。
- 実ファイル：`public/build-compare.html` → `public/prep-compare.html`。`public/app/compare/` と、アイコン `public/icons/build-icon.svg`・`build-apple-touch-icon.png` は置き場も名前も変えていない（`build-` は内部名として残す）。
- `_redirects`：`/prep/compare` の書き換え（200）、`/prep/compare/` → `/prep/compare`（301）、旧パス `/build/compare`・`/build/compare/` → `/prep/compare`（301）。301 は素のステータスコードで書き、末尾に `!` を付けない。クエリ（`ref`）は Cloudflare Pages のリダイレクトで引き継がれる。ホーム画面に置かれた旧パスのアイコンが開けるようにするため。
- 非公開の前提は維持（公開側からの導線・sitemap への追加なし、noindex は現行のまま）。

## 著者別の語義分布・タイトル・ファビコン（#548、2026-12-05）

- 本人の決定：凍結解除した Green 派生の1件目「著者別の語彙プロファイル」は、独立ページではなく比較表示の面の単位として入れる。
- 面の単位「著者別の語義分布」（`author`。当初の表示名「著者プロファイル」は分かりづらいため、2026-12-05 の本人決定で変更）を `UNITS` の「辞書（NTSJA）」の直後に追加（選択肢でも辞書の直下）。`FILL_ORDER` には入れず、既定の構成は変えない。保存構成（`compare_config_v1`）に `author` があれば復元される。
- 材料は既存の `assets/data/igsd/sense-by-author.json`（`scripts/build-igsd-sense-distribution.cjs` の生成物。新しい生成はしていない）。この単位を表示したときだけ取得する。
- 描画は辞書の面と同じ作法：選択節（未選択なら範囲の先頭節）の語のうち、語義の割り当て済みの語（`CompareData.buildCards` の `kind='sense'`。sense-map＋strong-alias＋lemmas の経路をそのまま使う）だけをカードにし、その語義の著者別の用例数を9著者の横棒と件数で出す。横棒の長さはその語義の中の最大件数を基準にする。今の書の著者の行を強調する。解釈・評価の文章は書かない（数と分布だけ）。
- 見出し：今の書の著者（`meta.groups` で `books` に書コードを含むもの）、その著者の総用例数（全語義の件数の合計）、その著者が使う見出し語数、対象の節と語義の割り当て件数。著者が引けない書・割り当て済みの語が無い節は空状態の文言だけ。
- 選択連動：本文の語を押すと、著者の面はその語の節に差し替わり、該当カードが選択状態になって表示位置に来る。カードを押すと語を選ぶ。
- モバイル：下部ナビには足さない（分割の下段など、既存の単位の選び方で選べる）。
- タイトルを仮に「/prep」とした（名称は未定。パスと揃える）：`<title>/prep</title>`、動的タイトルは「/prep：ローマ人への手紙 1:1–7」の形、`apple-mobile-web-app-title` も「/prep」。
- ファビコンはこのページだけ `/icons/build-icon.svg`（#546 の原稿）に変えた。新しいアイコンファイルは作っていない。リーダー等のファビコン・タイトルは不変。
