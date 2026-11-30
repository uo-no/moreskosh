# NTSSV サンプル分 SV文言修正パケット（2026-11-30）

対象：明日のNTSSVサンプルに載る14語義（ローマ1:1の7語義＋λόγος 全7語義）のスウェーデン語文言（と、付随する英語の忠実度2件）。
根拠：ポポ・ChatGPT・Claude の3者チェック（2026-11-30）。語義の選択と区分は全項目合格で、修正はすべて文言の層。
適用先：本番データ（igsd lemma files の label_sv / def_sv、指定のある箇所は label_en / def_en）。適用後にサンプルを生成すること。

## 1. 文法誤り（必須）
- G2316 θεός 語義1 def_sv：「den ende verkligheten」→「den enda verkligheten」（verklighet は共性名詞）
- G3056 λόγος 語義6 def_sv：「den legitima orsak」→「den legitima orsaken」（定形）

## 2. 意味の忠実度（日本語原文とのずれ）
- G1401 δοῦλος 語義1 def_sv：「Den som står i tjänst hos en herre」→「Den som står i tjänsteställning hos en herre」（原文の「身分」が脱落していた）
- G3056 語義2 def_sv：「som getts av Gud, Herren eller Kristus」→「som anses ha getts av Gud, Herren eller Kristus」（原文の「とされる」の脱落）
- G3056 語義2 def_en：「given by God, the Lord, or Christ」→「regarded as given by God, the Lord, or Christ」（同上）
- G3056 語義2 def_sv：「i förkunnelse och lärjungaskap」→「i förkunnelse och lärjungafostran」（「弟子形成」が「弟子であること」にずれていた）
- G3056 語義4 label_en：「matter / affair」→「matter / issue」／ label_sv：「sak / angelägenhet」→「sak / fråga」（原文ラベルの「問題」に対応語がなかった）
- G1519 εἰς 語義6 label_sv：「för / som (syfte / ändamål)」→「för / som (syfte / bruk)」（原文の「用途」がなく、syfte と ändamål が重複）

## 3. 語義内の用語統一・係り受け
- G873 ἀφορίζω 語義2 def_sv：冒頭「Att utse till en tjänst」→「Att avskilja för en uppgift eller tjänst」（ラベル avskilja と統一）
- G873 語義2 def_sv：引用「han som utvalde mig redan i moderlivet」→「han som avskilde mig redan i moderlivet」
- G652 ἀπόστολος 語義1 def_sv：「Apostelämbetet, utvalt och utsänt av Kristus」→「Apostelns ämbete, som innehas av dem som utvalts och sänts av Kristus」（分詞が「職」に係って読めるため）
- G3056 語義5 def_sv：「som krävs som "ansvarighet"」→「som krävs i form av redovisningsskyldighet」（ラベルの語と統一）

## 4. 自然さ・誤解の回避
- G2316 語義1 def_sv：「upprättas inte som en särskild betydelse utan hanteras inom denna」→「ställs inte upp som en egen betydelse utan hanteras inom denna」
- G3056 語義1 def_sv：「för inre tanke」→「för en inre tanke」
- G3056 語義2 label_sv：「ordet / evangelii ord」→「ordet / evangeliets ord」（古風な属格を現代形に）
- G3056 語義3 label_sv：「tal / framställning (samtal / tal)」→「tal / diskurs (samtal / anförande)」
- G3056 語義3 def_sv：「ett sätt eller en förmåga att uttrycka sig」→「ett sätt eller en förmåga att tala」（uttrycka sig は書くことも含み、直後の「skrift との対比」と矛盾する）
- G3056 語義4 def_sv：「Ett mål, en sak eller en fråga」→「Ett ärende, en sak eller en fråga」（mål の「目標・訴訟」への偏り回避）
- G3056 語義4 def_sv：「Förekommer vitt, från …」→「Förekommer i vitt skilda sammanhang, från …」
- G3056 語義5 label_sv：「räkning / uppgörelse / redovisningsskyldighet」→「räkenskap / uppgörelse / redovisningsskyldighet」（räkning は「請求書」が先に立つ）
- G3056 語義6 def_sv：「för en handling eller dom」→「för en handling eller bedömning」（dom は「判決」に寄る）
- G3056 語義7 def_sv：「framställt personligt」→「framställt som en person」（「個人的に」と読めるため）

## 5. 任意（様式・体裁）
- G1519 語義6 def_en：直線引用符 "As a testimony," "as a memorial," → “ ” に統一
- G3056 語義7 def_sv：「Guds Ord」→「Guds ord」（ラベル表記と統一）
- G3056 語義1 def_sv：「med sammanhängande mening」→「med en sammanhängande innebörd」（mening の曖昧さ回避。ChatGPTのみの指摘）

## 対象外（3者とも合格）
- G2822 κλητός 語義1、G2098 εὐαγγέλιον 語義1：指摘なし
- 語義の選択（ローマ1:1の割り当て7件）と λόγος の語義区分：全項目妥当
- ChatGPTの「εἰς に英語 and が混入」は誤読（実文は ändamål／ändamålet）と確認済み。本パケットに含めない
