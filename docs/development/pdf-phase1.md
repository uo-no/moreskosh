# /pdf Phase 1 試作（無料のみ）— 設計と検証（キュー #438）

Greekn（moreskosh.com）の URL を貼ると、そこに出る語の小さな辞書（冊子、NTSJA）を作り、ブラウザの印刷で PDF にするページ。
冊子の仕様（組版）は #411〜#419（＋#434・#435）の組版サンプル `docs/samples/ngsd-pdf/` が正で、本実装はそれを本番の画面に移したもの。

- 画面：`public/pdf-page.html`（`/pdf`。`_redirects` の `/pdf /pdf-page 200` で配信。検索ツールの `/search /search-tool 200` と同じ形。書き換え先を `.html` の実ファイル名にすると Pages の正規化 308 とループする）。アプリ内の独立ページ（本文アプリ・検索画面とは別。日本語のみ）
- 対象：箇所 URL・単語 URL・検索 URL。新約のみ（LXX は含めない）、1回の生成は章まで
- 入れていないもの（Phase 3）：課金・アカウント・無料枠（1日3ページ）。有料化の選択肢は画面に出さない

## 生成方式：ブラウザ側生成（データファイルを取得して組み立て、印刷用ビューから PDF 化）

| 方式 | 静的ホスティング（Cloudflare Pages）で成立するか | 判断 |
| --- | --- | --- |
| **A. ブラウザ側生成**（採用） | 成立。公開データ（JSON）を `fetch` して HTML を組み、`window.print()` で PDF に保存 | 実測で ROM 1（35 ページ）が約 0.4 秒（データ取得を除く組版＋表示）。下表 |
| B. 事前生成（全箇所の PDF を置く） | 箇所は理屈の上では可能だが、検索 URL は組み合わせが無限で事前に作れない | 不採用。参考：ROM 1 の PDF は 1.95 MB。新約 260 章＋7,939 節を作ると数 GB 規模になり、データ更新のたびに作り直しになる |
| C. サーバー側生成（Chromium で印刷） | Pages の静的配信だけでは不可（Workers の Browser Rendering など別サービス・課金が要る） | 不採用（Phase 1 は無料・静的のまま） |

### 実測（このコンテナ、ヘッドレス Chromium。`tests/browser/verify-pdf-page.cjs`）

回線の制限なし・圧縮なし（ローカル配信）：

| 入力 | 冊子 | 生成時間（URL を開いてからプレビュー表示まで） | 取得ファイル | 取得量（未圧縮） | PDF |
| --- | --- | --- | --- | --- | --- |
| moreskosh.com/ROM/1/1 | 10 見出し語 | 0.5 秒 | 13 | 5.4 M 文字 | 2 ページ・479 KB |
| moreskosh.com/ja/ROM/1 | 230 見出し語 | 0.7 秒 | 219 | 6.9 M 文字 | 35 ページ・1,954 KB |
| moreskosh.com/ja/word/G3056/ | 1 見出し語（全7語義） | 0.4 秒 | 6 | 4.9 M 文字 | 1 ページ |
| moreskosh.com/ja/search/羊飼い | 1 見出し語 | 15.5 秒（うち検索画面 15.1 秒） | 6 | 4.9 M 文字 | 1 ページ |
| moreskosh.com/ja/search/G4412 | 3 見出し語（新約 60 語・本文 55 章） | 14.9 秒（うち検索画面 14.1 秒） | 63 | 33.0 M 文字 | 2 ページ |

本番に近い条件（gzip 配信・20 Mbps・遅延 40 ms。`--net 20,40`）：

| 入力 | 生成時間 | うち検索画面 |
| --- | --- | --- |
| moreskosh.com/ROM/1/1 | 1.4 秒 | — |
| moreskosh.com/ja/ROM/1 | 3.0 秒 | — |
| moreskosh.com/ja/word/G3056/ | 1.1 秒 | — |
| moreskosh.com/ja/search/羊飼い | 28.1 秒 | 26.8 秒 |
| moreskosh.com/ja/search/G4412 | 28.9 秒 | 26.7 秒 |

データ量（gzip）：共通の5ファイル（books・NTSDB 索引・割り当て・集計・同定）0.96 MB、本文1章 約 38 KB（ROM 1）、ROM 1 の語義ファイル 213 件 0.51 MB、G4412 の本文 55 章 2.32 MB。
検索 URL の時間の大半は、検索画面そのものが本文（新約＋LXX）を読み込む時間で、検索画面を直接開いたときと同じ（#418 のハーネスでも各 14〜20 秒）。

### 選定理由

1. 静的ホスティングのまま成立する（サーバー処理なし）。箇所・単語は 1 秒未満、検索も検索画面を開くのと同じ時間で済む。
2. 検索 URL は事前生成できない（B 不可）。ヒット集合は検索画面そのものから取るので、検索の実装を写し直さずに #418／#419 の定義と一致する。
3. 組版はサンプル生成器と同じ部品をブラウザで動かすので、サンプルと同一の HTML になる（バイト単位で照合）。

## 構成

| ファイル | 役割 |
| --- | --- |
| `public/pdf-page.html` | 画面の殻（HTML/CSS、インライン JS なし） |
| `public/app/pdf/pdf-page.js` | 画面：取得・検索の実行・プレビュー・印刷。計測値は `window.__pdfMetrics` |
| `public/app/pdf/booklet-builder.js` | 冊子の組版（DOM 非依存。ブラウザと Node で共用）。`scripts/build-ngsd-pdf-sample.cjs` の日本語・範囲／ヒットモードを移したもの＋単語中心形＋印刷用ビュー |
| `public/app/pdf/pdf-request.js` | URL の解釈と、検索のヒット集合から冊子の入力を作る部分（DOM 非依存。`scripts/build-pattern-samples.cjs` の組み立てと同じ規則） |
| `public/app/pdf/search-extract.js` | 検索画面の iframe に差し込む取り出し口（`scripts/search-hits-harness.cjs` と同じ内部状態を読む） |
| `public/assets/data/booklet/nt-stats.json` | 生成物：NTSDB 未収録語の新約出現数、見出し語ごとの品詞、章ごとの globalIdx の範囲、最長の章 |
| `public/assets/data/proper-nouns/identifications.json` | 生成物：固有名詞の同定（`proper-nouns/drafts/` 全 540 レンマ。表示する項目だけ） |
| `public/assets/fonts/notoserif/` | Noto Serif（ギリシャ文字・翻字）の部分集合 woff2（OFL）。印刷用ビューだけが読む |
| `scripts/build-booklet-data.cjs` | 上の2つの生成物を作る（`--check` で一致確認） |
| `scripts/build-booklet.cjs` | 組版部品を Node で動かす（照合・PDF のページ数確認用。本番 UI からは参照しない） |
| `scripts/check-booklet-parity.cjs` | サンプル生成器との照合（範囲2件・検索11件の HTML のバイト一致、検索状態からの組み立て） |
| `tests/browser/verify-pdf-page.cjs` | ブラウザ検証（本番の `_redirects`・`_headers` を再現した配信で /pdf を動かす） |
| `public/_headers` | 検索画面（`/search-tool`・`/search…`・`/ja/search…`）だけ同じオリジンからの埋め込みを許す（他オリジンは従来どおり拒否） |

### サンプルとの差（ユーザー決定）

- 出典欄に「LXX・教父の裏づけ判定は GLAUx（Alek Keersmaekers, KU Leuven, CC BY-SA 4.0）のコーパスに基づく」の1行を入れる（2026-12-01 ユーザー決定。サンプルには無い行で、「サンプルと同一」より優先）。全モード（箇所・単語・検索）の出典欄の2行目。`scripts/check-booklet-parity.cjs` はこの1行だけを除いてバイト照合し、行が1回あることも確かめる。追加後もページ数は変わらない（ROM 1＝35・ROM 1:1＝2・羊飼い＝1・G4412＝2）

### 印刷用ビュー

サンプルは Playwright の `page.pdf()`（その環境の Noto Serif CJK JP・Noto Serif、柱は footerTemplate）で印刷していた。ブラウザの印刷では同じものが無いので、
印刷用ビューは組版はそのままに次だけを足す（`scripts/check-booklet-parity.cjs` が「追加部分を除けば同一」を確認）：

- 書体：自前配信の Noto Serif JP（既存の `assets/fonts/fonts.css`）と Noto Serif（`assets/fonts/notoserif/`）を、同名の書体の後ろ（ローカルに無いとき）に足す
- 柱：CSS の `@page` の余白ボックス（左下「NTSJA　範囲」、右下「ページ / 総ページ」）

## URL の解釈（#418／#419 の決定どおり）

| URL | 冊子 |
| --- | --- |
| 箇所 `/{書}/{章}[/{節}]`（`/ja/` などの言語の前置き、旧形式 `?book=&ch=&verse=` も可） | 箇所中心形（#411〜#417）。章または1節。LXX の書は受け付けない |
| 単語 `/{言語}/word/G{番号}/` | 単語中心形：その語の全語義を全文（単語 URL の既定。#418）。本文の用例と形は載せない（NTSSV の単語中心形サンプル `docs/samples/ntssv-pdf/logos-g3056` と同じ構成）。NTSDB に項目のない語は受け付けない |
| 検索 `/{言語}/search/…` | 検索から（#418・#419）。ヒット集合は検索画面そのもの。`?dist=`・`?lemma_tab=` はヒット集合の定義に含める |

受け付けない URL（理由と案内を表示）：別のサイト、LXX の箇所、書全体、複数候補の活用形（φιλῶν など）、語なしの形態検索、
ラテン文字のグロス検索（冊子は日本語版）、新約にヒットが無い検索（LXX だけのものを含む）、上限超え、NTSDB に項目のない語の単語 URL。

上限「章まで」：箇所は章まで。検索は、新約の語数が新約でいちばん長い章（マタイ 26章、1,240 語）を超えるものを受け付けない。

## 直接入力（キュー #440）

URL のほかに、ギリシャ語の単語1語（見出し語形・活用形）と Strong 番号（`G3056`・`3056`）を入力欄で受け付ける。細かい条件（関係・構文・NOT・形態）は従来どおり URL からのみ。

| 入力 | 冊子 |
| --- | --- |
| 見出し語・番号が NTSDB の見出し語1つに定まる（λόγος・G3056・3056、εἰμί・G1510 → G2258 など） | 単語 URL と同じ冊子（単語中心形：全語義を全文） |
| 番号・見出し語が複数の見出し語にまたがる（G4412 型） | 検索 URL（`/ja/search/G4412`）と同じ冊子（箇所扱い：該当語義のみ全文） |
| 活用形（新約の見出し語形でない） | 検索画面で引き、候補が複数（φιλῶν など）なら /pdf の画面内に候補ボタンを出す。選ぶとその見出し語で生成に進む（上の2行）。候補と件数は検索画面の候補提示（`_resolveFormToLemma`）そのもの。候補が1つに定まる場合（κλητοί → κλητός）は、形の URL（`/ja/search/κλητοί`）と同じ冊子：冒頭に「κλητοί は κλητός の形です」、用例で入力した形を太字（#440 追加指示、2026-12-01）。見出し語が NTSDB に無い語は理由と案内 |
| NTSDB に項目のない語・番号（Παῦλος・G3972） | 理由と案内（単語 URL で未収録語を受けたときと同じ） |
| 新約に無い番号、日本語・2語以上など | 理由と案内 |

見出し語の判定は生成物 `public/assets/data/booklet/direct-index.json`（`scripts/build-booklet-data.cjs`）：新約のトークンを、検索画面と同じ正規化（`normalizeGreek`）の lemma ごと、Strong 番号の数字部分ごとにまとめ、sense-map-gi の割り当て先の見出し語を並べたもの（検索画面でその語・番号を引いたときの新約ヒットの見出し語の集合と同じ定義）。見出し語形・番号は検索画面を開かずに判定するので 0.4 秒程度。活用形と複数見出し語の番号は検索画面を開くので 15 秒程度（ローカル・制限なし）。

## 検証

```sh
node scripts/build-booklet-data.cjs --check      # 生成物の一致
node scripts/check-booklet-parity.cjs            # サンプル生成器とのバイト照合（範囲2件・検索11件）
node tests/browser/verify-pdf-page.cjs           # ブラウザ検証（冊子の一致・ページ数・受け付けない URL・UI 言語）
node tests/browser/verify-pdf-page.cjs --net 20,40   # 同、gzip 配信・20 Mbps・遅延 40 ms での計測
```

フォントのページ数への影響：この環境にはローカルの Noto Serif CJK JP・Noto Serif がある（サンプルを作った環境と同じ）。
ローカルの Noto を使わない場合（`local()` を外し自前配信の書体だけで組む）でも、ROM 1＝35・ROM 1:1＝2・羊飼い＝1・G4412＝2 ページで変わらない。

## 既知の制約・未確認

- 印刷の経路はヘッドレス Chromium で確認した。Safari・Firefox の印刷（`@page` の余白ボックスに未対応のものがある）での柱・ページ数は未確認。ブラウザの印刷設定（余白「なし」・倍率・ヘッダーとフッター）を変えると結果は変わる
- 検索 URL は、隠し iframe で検索画面を開くため、検索画面の解析（Clarity）に1回分の閲覧として記録される
- 固有名詞の同定は `proper-nouns/drafts/`（status: draft）をそのまま使う。`renderings-ja-modern.json`（新改訳2017・新共同訳の表記）は組版サンプルと同じく統合していない
- 語義ラベル照合は部分一致（#419 のとおり。羊飼いでは語義3が括弧内の語で当たる）
