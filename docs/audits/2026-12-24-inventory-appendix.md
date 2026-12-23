# 全体の棚卸し 2026-12-24：付録（未使用の全一覧）

本文は [2026-12-24-inventory.md](2026-12-24-inventory.md)。対象のコミットは `19151f74f`。行番号もこの時点のもの。

## 1. 未使用の関数・変数

読み方：`名前:行(行数)`。行数のないもの（`v`）は変数。`*` は、ほかの未使用関数からだけ呼ばれているもの（連鎖）。`T` は、画面では使わないが `tests/` か `scripts/` に名前があるもの（消す前にそちらの確認が必要）。

確かめ方：`git grep -nw -e '名前' -- public/app public/core public/assets/js ':(glob)public/assets/data/*.js' ':(glob)public/*.html'`。定義・公開の書き出し（`window.X = { 名前 }` など）・コメントのほかに出ない（`*` は、呼び出し元も一覧にある）。同じ名前が別ファイルの局所変数やコメントにも使われているもの（`attach`・`loadBook` など）は、出た行を見て判断する。

| ファイル | 関数 | 行数 | 変数 | 名前 |
|---|---:|---:|---:|---|
| `app/boot.js` | 2 | 18 | 2 | `_rafs:441v*` `_onScroll:478(9)*` `_ro:489v*` `attach:496(9)` |
| `app/compare/compare-data.js` | 2 | 17 | 0 | `formatRef:68(5)` `authorSummary:395(12)` |
| `app/compare/compare-page.js` | 0 | 0 | 1 | `OT_LANES:74v` |
| `app/loaders/chapter-loaders.js` | 2 | 12 | 3 | `_apparatusJaData:5v*` `_apparatusJaLoadP:6v*` `_flowTreeChapterCache:57v*` `_loadFlowTreeChapter:58(3)` `_loadApparatusJaData:80(9)T` |
| `app/prep/landing-fit.js` | 0 | 0 | 1 | `PHONE_W:22v` |
| `app/prep/prep-icons.js` | 0 | 0 | 1 | `NAMES:50vT` |
| `app/search/search-tool.js` | 15 | 127 | 3 | `_indexPromise:133v` `shardStartedAt:625v` `_rebuildLemmaIndexIfNeeded:1165(8)` `searchByMorph:1186(4)T` `_rebuildMorphIndexIfNeeded:1200(8)` `_findConceptByQuery:1543(4)` `_patDesc:1699(1)*` `_renderPatternChips:1714(9)` `toggleLayer:2392(5)` `activateLayer:2397(7)` `_toggleAdvanced:4926(10)` `_toggleMobilePanel:4940(1)` `_DISCOVERY_THEMES:6039v*` `_easterUTC:6052(17)*` `_adventStartUTC:6071(4)*` `getCurrentSeason:6077(15)*` `_dayOfYear:6094(6)*` `getDiscoveryThemes:6109(28)` |
| `app/state/app-state.js` | 0 | 0 | 2 | `TRANS_LIST:25v` `TRANS_LABELS:26v` |
| `app/ui/app-shell.js` | 6 | 62 | 1 | `COMPARE_TARGETS:247v*` `_renderExternalCompareMenu:254(25)` `_openCompareTarget:290(13)` `_currentVerseRef:360(9)T` `_bookChapterLabel:926(5)` `_rnFmtRef:931(9)*` `sbGoBack:987(1)` |
| `app/ui/highlight.js` | 1 | 5 | 0 | `_hlCurrentContext:129(5)` |
| `app/ui/mobile-nav.js` | 1 | 4 | 0 | `loadBook:1(4)` |
| `app/ui/mobile-word-detail.js` | 1 | 22 | 4 | `synopticRefs:400v` `paulineRefs:401v` `PERSON_JP_MC:477v` `shownLabel:501v` `_buildGreekTabHTML:549(22)` |
| `app/ui/reading-support.js` | 0 | 0 | 1 | `_wlvChipData:635v` |
| `app/ui/study-panel.js` | 12 | 325 | 6 | `JPN_MAP:319v` `_inspectDataProxy:353v*` `_inspectData:367v*` `toggleSidePanel:398(9)` `closeAnalysis:411(3)` `synopticRefs:1306v` `paulineRefs:1307v` `PERSON_JP:1374v` `getTokens:1566(3)*` `getLemmaIndex:1570(1)*` `_giListFromLemmaIndex:1589(12)*` `_buildConcordanceHTML:1616(75)` `_rnToggleDeep:1693(1)` `_renderMorphTab:1707(39)` `_renderSyntaxTab:1747(17)` `_renderSemanticsTab:1765(43)` `_renderFlowTab:1819(119)` `_wlvSwitchTab:2135(3)` |
| `app/ui/word-detail.js` | 10 | 115 | 1 | `_fetchFlowAI:4(3)` `_renderMeaningTab:13(21)` `_buildMeaningSignals:39(56)` `_fetchMeaningAI:99(3)` `_fetchSyntaxAI:109(3)` `updateReadingCoreBar:113(3)` `_getCurrentVerseRef:117(7)` `showDetail:367(6)` `goMorphSearch:378(3)` `_wlvResonanceGen:631v*` `_fillWlvResonance:637(10)` |
| `assets/data/daily-verses.js` | 1 | 7 | 1 | `DAILY_VERSES_365:11v*` `getDailyVerse:2247(7)` |
| `assets/data/phrase-keywords.js` | 0 | 0 | 1 | `PHRASE_KEYWORDS:10v` |
| `assets/js/account-badge.js` | 1 | 12 | 2 | `mounted:39v*` `subscribed:95v*` `mount:96(12)` |
| `assets/js/app-storage.js` | 8 | 99 | 0 | `addBookmark:279(21)T` `removeBookmark:301(8)` `saveNote:310(26)T` `deleteNote:338(11)` `restoreNote:351(11)` `purgeNote:364(8)` `getNotes:392(7)` `getDeletedNotes:401(7)` |
| `assets/js/book-master.js` | 2 | 9 | 1 | `codeToKey:48v` `requireLoaded:69(5)` `folderFor:79(4)` |
| `assets/js/onboarding.js` | 35 | 889 | 15 | `HINT_AUTO_DISMISS_MS:432v*` `PULSE_DELAY_MS:433v` `ONBOARDING_VERSE:434v` `showHint:636(3)` `markSeen:640(6)` `resetAndReload:654(9)` `_showHintBelowFlow:1742(23)` `_clearHintBelowFlow:1766(7)` `_showHint:2070(32)` `_positionNearElement:2103(32)` `_showFocusOverlay:2158(61)` `_showMobileHint:2250(15)` `_showFlowHint:2267(21)` `_showWelcomeBanner:2393(3)` `_showWelcomeBannerFirstWord:2397(3)` `_hideWelcomeBanner:2401(3)` `_showLevelPrompt:2406(3)` `_renderLevelCard:2410(54)` `_showPurposePrompt:2466(3)` `_renderPurposeCard:2470(35)` `_hidePurposePrompt:2506(3)` `_showAchievement:2511(41)` `_waitForAnchorAndPulse:2557(15)` `_attachPulseToFirstWord:2577(40)` `_showGarConnectionHint:2619(29)` `_attachPulseToVerse16:2650(23)` `_showGar17ConnectionEffect:2781(3)` `_attachPulse:2876(13)` `_showAnchorFallbackHint:2891(35)` `_showEmptyState:2928(42)` `_hideEmptyState:2971(6)` `_showReadingAreaHint:2979(39)` `_hideReadingAreaHint:3019(7)` `_WORD_INSIGHTS_SV:3032v*` `_DEFAULT_INSIGHT_SV:3045v*` `_WORD_INSIGHTS_EXPERIENCED_SV:3047v*` `_DEFAULT_INSIGHT_EXPERIENCED_SV:3060v*` `_WORD_INSIGHTS_EN:3062v*` `_DEFAULT_INSIGHT_EN:3075v*` `_WORD_INSIGHTS_EXPERIENCED_EN:3077v*` `_DEFAULT_INSIGHT_EXPERIENCED_EN:3090v*` `_WORD_INSIGHTS:3093v*` `_DEFAULT_INSIGHT:3106v*` `_WORD_INSIGHTS_EXPERIENCED:3109v*` `_DEFAULT_INSIGHT_EXPERIENCED:3122v*` `_getReaderLevel:3129(4)*` `_getWordInsight:3134(18)*` `_showWordInsight:3153(112)` `_showCompletionCTA:3266(106)` `_showContinuationNudge:3374(40)` |
| `assets/js/shared-insight.js` | 19 | 372 | 2 | `calcDistribution:27(16)*` `renderDistBar:54(23)*` `_PATTERN_HINTS:83v*` `lightweightPatternSummary:104(4)*` `lightweightReadingHint:121(37)*` `insertInsightCard:170(12)` `buildXscPanelShared:196(54)` `classifyParticipleLiteShared:268(98)` `calcCoocNeighbors:370(18)` `renderExplainability:450(15)` `buildCompactInsight:466(9)` `_detectPrimaryInsight:475(5)` `_detectSecondaryInsight:480(8)` `_computeInsightConfidence:488(8)` `_buildQuickGuide:496(5)` `buildRepresentativeExamples:502(22)` `buildMeaningContrast:525(5)` `buildRoleSummary:531(5)` `ASPECT_INFO:537v*` `renderAspectTag:545(13)` `buildSemanticShift:605(15)` |
| `assets/js/shared-ui.js` | 1 | 23 | 0 | `buildInfoCard:50(23)` |
| `core/reading-projection.js` | 0 | 0 | 1 | `candidateCount:190v` |
| `core/rk-reading-adapter.js` | 4 | 107 | 0 | `_clean:736(3)*` `_morphStr:740(6)*` `adaptSentence:756(81)` `buildClickMap:847(17)` |
| `core/syntax-analyzer.js` | 2 | 24 | 5 | `_findPerceptionVerb:3496(6)*` `perceptionLemmas:3851v*` `perceptionVerb:3852v` `givingLemmas:3858v*` `hasGivingVerb:3863v` `_resolveConditionToSignal:4822(18)` `_original_evaluateType:4842v` |
| `core/url-import-engine.js` | 3 | 24 | 1 | `_generatePrsShinkai2017:222(8)*` `_generateBibleComKyodo:233(7)*` `COMPARE_TARGET_GENERATORS:244v*` `generateExternalUrl:289(9)` |
| **合計（27ファイル）** | **128** | **2,273** | **55** | |

## 2. 未使用の CSS クラス・ID（275種）

数字は最初に出る行。確かめ方：`git grep -nP '(?<![\w-])クラス名(?![\w-])' -- public/app public/core public/assets/js public/css ':(glob)public/*.html'`（ハイフンを含むので `-w` では一部だけの一致が混ざる）。CSS の定義とコメントのほかに出ない。

- `about-ntsdb-page.html`（1）：`.ab-tbl:49`
- `account-page.html`（1）：`.acct-list:52`
- `design-system.html`（1）：`.muted:11`
- `index.html`（179）：`.ui-label:39` `.rcb-container:353` `.rn-usage-trends:690` `.rn-usage-group-label:690` `.rn-usage-list:699` `.mvv-l3-heading:926` `.rn-level-arrow:965` `.sidebar-section:1010` `.menu-item:1013` `.sb-layer-header:1031` `.sb-back-arrow:1037` `.sb-layer-title:1038` `.sb-ot-note:1047` `.mbp-ot-note:1047` `.info-lang-btn:1092` `.verse-grid-spacer-left:1416` `.verse-grid-footer-left:1418` `.app-footer:1439` `.footer-copy:1448` `.footer-links:1453` `.rn-word-head:1632` `.rn-greek:1636` `.rn-glosses:1648` `.rn-glosses-label:1653` `.rn-glosses-text:1657` `.rn-dict-table:1662` `.rn-dict-key:1671` `.rn-dict-val:1680` `.rn-dict-comp:1690` `.rn-notes:1695` `.rn-deep-section:1726` `.rn-deep-toggle:1727` `.rn-deep-body:1728` `.rn-deep-prose:1736` `.rn-deep-prose-text:1741` `.rn-grammar-label:1746` `.rn-l3-disclosure:1762` `.rn-lexicon:1846` `.rn-lexicon-label:1854` `.rn-ref-section:2017` `.rn-ref-toggle:2020` `.rn-ref-body:2045` `.rn-search-links:2071` `.rn-search-link:2079` `.rn-flat:2163` `.rn-layer-intro:2164` `.rn-layer-intro-note:2172` `.ac-entry-desc:2275` `.ac-table:2290` `.ac-td-greek:2312` `.ac-morph-row:2323` `.ac-morph-search-row:2363` `.ac-loading:2381` `.list-item-action-btn:2559` `.list-page-header:2811` `.list-page-header-link:2817` `.greek-word:2940` `.imperative-text:2947` `.grammar-legend:2949` `.tag-jp:2950` `.strong-num:2951` `.rn-save-btn:2953` `.btn-icon:2958` `.rcb-chip-sm:2994` `.rcb-label-sm:3000` `.rcb-sep-sm:3005` `.no-greek-badge:3007` `#study-close-btn:3023` `.flow-ai-area:3055` `.flow-ai-content:3059` `.flow-ai-label:3069` `.meaning-strong:3082` `.meaning-prose:3089` `.meaning-prose-label:3097` `.semantics-abbott:3110` `.semantics-note:3116` `.semantics-note-label:3124` `.flow-signal:3135` `.sig-caution:3152` `.sig-culture:3153` `.sd-attribution:3162` `.sd-hint:3168` `.sd-hint-title:3176` `.sd-hint-sub:3177` `.sd-sentence-ref--dg:3202` `.sd-node:3212` `.sd-node-hd:3219` `.sd-node-body:3227` `.sd-foldable:3231` `.sd-fold-arrow:3243` `.sd-token-row:3256` `.sd-fn-label:3270` `.sd-fn-badge:3280` `.sd-cn-label:3292` `.sd-morph-badge:3303` `.sd-greek:3314` `.sd-gloss:3322` `.flow-signal-kind:3348` `.flow-ai-prose:3352` `.flow-ai-prose-label:3360` `.syntax-reading:3372` `.syntax-reading-label:3379` `.syntax-ai-prose:3391` `.syntax-ai-label:3400` `.study-details:3412` `.study-summary:3417` `.study-summary-inner:3431` `.study-summary-sub:3436` `.morph-grid-expand:3444` `.morph-grid-expand-btn:3449` `.morph-grid-extra:3466` `.study-details-body:3485` `.wlv-flow-section:3530` `.wlv-flow-label:3534` `.wlv-detail-morph:3838` `.wlv-detail-signals:3842` `.wlv-signal-tag:3845` `.wlv-flow-hint:3908` `.wlv-normal-hint:3919` `.rn-level-heading:4485` `.sf-flow:4535` `.sf-cap:4537` `.sf-has-frame:4548` `.sf-has-ref:4549` `.sf-two-row:4551` `.sf-row-bottom:4551` `.sf-frame-note:4558` `.sf-rel-row:4568` `.sf-rel-arrow:4569` `.sf-role-cap:4572` `.sf-rel-link:4583` `.sf-rel-band:4584` `.sf-ctx:4598` `.sf-caprole:4607` `.sf-note:4609` `.sf-note-h:4614` `.sf-l1:4624` `.sf-verb-wrap:4626` `.sf-branches:4629` `.sf-branch:4630` `.sf-frame:4640` `.sf-branch-role:4641` `.sf-nested:4644` `.sf-subj-struct:4648` `.sf-subj-seg:4649` `.sf-token-chip:4655` `.sf-nested-item:4660` `.rn-usage-label:4670` `.rn-dict-label:4670` `.rn-usage-group:4812` `.rn-research-item-label:4984` `.rn-research-links:4993` `.rn-research-link:5001` `.rn-research-link-title:5011` `.rn-research-link-desc:5012` `.relation-view-wrapper:5024` `.relation-view:5028` `.relation-edge-layer:5031` `.relation-node-layer:5038` `.relation-node:5045` `.relation-node-role:5055` `.relation-node-marker:5063` `.relation-node-pred:5068` `.relation-node-arg:5076` `.relation-node-phrase:5081` `.relation-view-empty:5087` `#research-side-panel:5100` `.research-panel-header:5122` `.research-panel-title:5130` `.research-panel-close-btn:5137` `.research-panel-content:5152` `.research-panel-iframe:5160` `.research-panel-loading:5168` `.research-panel-placeholder:5180` `.research-panel-placeholder-title:5190` `.research-panel-placeholder-body:5196` `.research-open:5222` `#mobile-reading-area-pad:5616` `.local-rel-legend:5675`
- `prep-dashboard.html`（1）：`.dsh-item-c:92`
- `prep-page.html`（5）：`.fg-cap:110` `.fg-lead:203` `.fg-needs:204` `.fg-uses:212` `.fg-steps:303`
- `prep-start.html`（4）：`.st-opt-body:40` `.st-opt-note:41` `.st-sub:43` `.st-sublead:45`
- `prep-workbench.html`（9）：`.cmp-genre:224` `.cmp-insp-t:244` `.cmp-tm-units:248` `.cmp-mine-back:305` `.cmp-xr-d:496` `.cmp-coll-sub:630` `.cmp-coll-guide:631` `.cmp-seg:712` `.cmp-gate-logo:966`
- `privacy-page.html`（2）：`.lg-draft:23` `.lg-todo:34`
- `search-tool.html`（24）：`.s-lemma-toggle:261` `.s-adv-arrow:288` `.s-advanced-panel-inner:304` `.s-advanced-panel-body:307` `.layers-block:438` `.layers-grid:441` `.chip-jp:774` `.ci-header:942` `.r-badge:1092` `.lg-cooc-sec:1272` `.igsd-link:1307` `.hit-top:1368` `.hit-top-right:1372` `.hit-ref-link:1376` `.hit-ref-plain:1382` `.hit-type-badges:1388` `.hit-greek-row:1430` `#refinement-banner:1434` `.hit-snippet-hidden:1879` `.ci-concept-title:1883` `.advanced-layers:1918` `.advanced-layers-toggle:1921` `.advanced-layers-badge:1947` `.advanced-layers-body:1960`
- `css/components.css`（38）：`.app-card-ja:80` `.app-section:92` `.app-section-title:93` `.app-chip:105` `.app-chip--active:114` `.app-chip--toggle:121` `.app-badge:133` `.app-badge--neutral:138` `.app-badge--accent:142` `.app-badge--green:146` `.app-badge--amber:150` `.discovery-card:307` `.discovery-card-title:312` `.discovery-word:317` `.discovery-rows:322` `.discovery-row:323` `.discovery-arrow:327` `.discovery-text:328` `.nav-next-list:335` `.nav-next-btn:336` `.nav-next-body:344` `.nav-next-title:345` `.nav-next-sub:346` `.nav-next-arrow:347` `.nav-inherit-card:350` `.nav-inherit-label:354` `.nav-inherit-chips:359` `.nav-inherit-chip:360` `.nav-inherit-chip-key:365` `.nav-inherit-chip-val:366` `.nav-inherit-note:368` `.help-btn:374` `.breadcrumb-tail:387` `.help-popup:391` `.help-popup-title:400` `.help-popup-body:405` `.help-popup-examples:406` `.help-popup-tag:407`
- `css/layout.css`（9）：`.section-block:63` `.section-title:64` `.section-divider:71` `.loading-greek:92` `.loading-bar-wrap:96` `.loading-bar:100` `.loading-text:104` `.fade-up:125` `.book-section-sep:131`
- `css/static-pages.css`（1）：`.sp-dict:46`

### 未使用の CSS 変数（18）

- `--acct-line-strong`：account-page.html:67、
- `--surface-2`：design-system.html:10、
- `--hint`：design-system.html:10、
- `--shadow`：design-system.html:10、
- `--app-header-h`：index.html:146、
- `--bg-sub`：index.html:6121、css/tokens.css:201、
- `--s-lh-base`：search-tool.html:137、
- `--s-sp-6`：search-tool.html:146、
- `--s-dur-base`：search-tool.html:159、
- `--core`：css/fishgate.css:11、css/tokens.css:139（scripts、に同名の文字列あり）
- `--mod`：css/fishgate.css:11、css/tokens.css:140（scripts、に同名の文字列あり）
- `--adv`：css/fishgate.css:11、css/tokens.css:141、
- `--structural-function-ink`：css/fishgate.css:13、css/tokens.css:132、
- `--structural-construction-ink`：css/fishgate.css:14、css/tokens.css:134、
- `--structural-morphology-ink`：css/fishgate.css:15、css/tokens.css:136、
- `--rhythm-macro-max`：css/tokens.css:90、
- `--bg-sidebar`：css/tokens.css:199、
- `--ink-muted`：css/tokens.css:208

### 未使用の keyframes（2）

- `slideUp`：index.html:3020
- `wlvDrawerIn`：index.html:3796

### 未使用としなかったもの

- 接頭辞から組み立てられている可能性があるもの：22種（`hl-verse-yellow` `hl-verse-blue` `hl-verse-green` `hl-verse-red` `hl-word-green` `hl-word-red` `is-focus` `is-scope` `is-yellow` `is-blue` `is-green` `is-red` `layer-check` `layer-row` `active-lemma` `active-phrase` `active-prox` `active-morph` `layer-info` `layer-name` `layer-desc` `fg-ico-f-read`）
- 画面のコードにはないが、生成ページか生成スクリプトに名前があるもの：34種（`bl-*`・`sp-*` など）
