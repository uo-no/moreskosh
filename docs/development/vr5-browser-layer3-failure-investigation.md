# VR-5 ゲート browser-layer3 失敗の切り分け（キュー #554・調査のみ）

調査日：2026-12-06／対象：現行 main（a3ceead）／種別：調査（コード変更・PR なし）

## 結論

**分類：(b) 監査側の前提ずれ。** Layer 3 の回帰（a）でも環境起因（c）でもない。

PR #1073（キュー #429、21199c9、2026-11-30 マージ）は、意図した仕様変更として次を入れた。NTSDB 収録語では StudyPanel とモバイル語詳細に Abbott-Smith 本文（`.rn-dict-full-text`）を出さない。代わりに語のページへのリンク（`.rn-ntsdb-word-link`）を出す。

`tests/browser/verify-layer3-information.cjs` はこの変更の後も更新されていない。このため、Abbott-Smith 本文が DOM にあることを前提に待ち続け、タイムアウトする。テストの5対象語（θεός G2316・κόσμος G2889・ἀγαπάω G25・μονογενής G3439・μαρτυρέω G3140）は、どれも当時から NTSDB 収録語（`igsd/lemmas/G{n}.json` が存在）である。そのため5語とも本文が出ず、最初の対象（デスクトップ θεὸς）で止まる。

## 根拠

### 1. CI の失敗内容（原文）

最初に失敗したラン（46485899011、PR ブランチ 2329677）と最新のラン（47574283635、main a3ceead）の出力は、どちらも次のとおり同一。

```
page.waitForFunction: Timeout 20000ms exceeded.
    at openTarget (.../tests/browser/verify-layer3-information.cjs:84:14)
    at async .../tests/browser/verify-layer3-information.cjs:268:9 {
  log: [],
  name: 'TimeoutError'
}
```

失敗したのは assert ではない。84行目の待機が失敗している。

- 待っているもの：`#reading-notes-area [data-study-section="lexical"] .rn-dict-full-text`（モバイルでは `#mvv-abbott-slot .rn-dict-full-text`）の本文が20文字を超えること。
- 期待値：Abbott-Smith 本文が存在する。
- 実際：要素が存在しない。

### 2. 失敗の始まり（CI 履歴）

| ラン | コミット | Layer 3 ステップ |
|---|---|---|
| 2026-11-30 12:32 push main | 1cd834f | success（最後の全緑） |
| 2026-11-30 18:35 PR | 2329677（#1073 のブランチ） | **failure（最初の失敗）** |
| 2026-11-30 20:59 push main | 21199c9（#1073 のマージ） | failure |
| 以後 2026-12-05 21:59 push main | a3ceead まで | 全ラン failure（他ステップは緑） |

キュー項目の背景には「PR #1191 のラン（2026-12-05）から」と書かれていた。実際の開始はそれより5日早い 2026-11-30 の #1073 である。#1073 は PR 時点で VR-5 が赤のままマージされている。

### 3. ローカル再現（port 8765 のサーバあり、CI と同じ条件）

| 条件 | 結果 |
|---|---|
| 現行 main a3ceead | exit 1。CI と同じ 84行目の TimeoutError |
| 1cd834f（#1073 の直前） | exit 0。PC・モバイル×5語＝10件すべて `PASS: … dictionary preserved; …` |
| 21199c9（#1073 のマージ） | exit 1。84行目の TimeoutError |

- テストファイルは 1cd834f から HEAD まで変更されていない（diff なし）。
- 1つ前のコミットで PASS、次のコミットで FAIL となり、境界が1コミットに特定できた。
- #553 で起きたタイムアウトも同じ原因と考えてよい（INFERRED）。#553 ではサーバの条件が理由と見られていたが、正しい条件でも同じ箇所で落ちることを確認した。

### 4. タイムアウト時点の DOM（現行 main、JHN 3:16 θεὸς）

- PC：lexical の `<details>` の中は `<div data-study-section="abbott"><div class="rn-dict-full-section"><a class="rn-ntsdb-word-link" href="/ja/word/G2316/">語のページを見る ›</a></div></div>`。`.rn-dict-full-text` は0件。
- モバイル：`#mvv-abbott-slot` の中は同じリンク1つ。`.rn-dict-full-text` は0件。
- どちらも pageerror は0件。「形と関係を見る」（morphology）の見出しは正常に出ている。
- 画面は #1073 の仕様どおりに描画されており、表示の破損はない。

## 補足（判断材料。修正はしていない）

84行目の待機を通しても、テストには #1073 以前の前提に立つ assert が他にも残っている。

- 177〜180行目：辞書本文が見えること、20文字を超えること（"Abbott-Smith dictionary text must remain in the DOM"）
- 187〜208行目：辞書本文が語彙資料グループに属すること、開閉で見え方が切り替わること
- 258行目の PASS 文言：「dictionary preserved」

直す方針の候補は次の3つ。どれにするかは本人の判断事項。

- (i) NTSDB 収録語では、辞書本文の代わりに `.rn-ntsdb-word-link` を検査するようテストを #1073 の仕様に合わせる。
- (ii) 本文検査用に NTSDB 未収録の対象語を加える（未収録語では Abbott-Smith 本文が今も出る）。
- (iii) (i) と (ii) の併用。

morphology の「形と関係を見る」・入れ子なし・既定で開く、などの Layer 3 本体の検査は、84行目より後にあるため現在は実行されていない。これらの状態は今のところ NOT VERIFIED である。ただし 1cd834f までは PASS しており、#1073 は morphology 側に触れていない。

## 未確認事項

- 1cd834f 以降に、Layer 3 本体（morphology 側）を壊す別の変更が混ざっていないか。上記のとおり、84行目で止まるため後段の検査は走っていない。テストを直したあとの初回ランで確認できる。
