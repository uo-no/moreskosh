# docs/development/ — 索引（INDEX）

このフォルダの 243 件を、移動せずに分類して示す索引です（2026-11-07 新設、実測ベース）。

- **動かさない理由**: 現行コード（`public/app/`・`public/core/` 等）のコメントが、設計正典・根拠としてこのフォルダの文書をパス名で参照しています（実測 46 件・計 91 参照）。移動する場合はコード側の参照も同時に直すこと。
- **参照切れ 1 件**: `reading-japanese-plural-pronoun-number-adoption.md` は `scripts/re-phase1-regression.cjs` のコメントから参照されているが、現行ツリーに実在しない（A 群の表ではリンクなしで示した）。文書の復元か参照の修正かは別途判断。
- **分類の軸**: A = コードから参照される設計文書（現行仕様の正典級）／ B = 完了フェーズの作業記録（接頭辞シリーズ）／ C = その他の設計・仕様・監査。
- knowledge-library（構想・未設立）を作る場合は、B 群が移行の第一候補で、本索引がそのまま移行台帳になります。

## A. コードから参照される設計文書（46 件・計 91 参照）

| 文書 | 参照数 |
|---|---:|
| [verse-representation-design.md](verse-representation-design.md) | 14 |
| [flow-tree-adapter-design.md](flow-tree-adapter-design.md) | 9 |
| [flow-tree-representation-schema.md](flow-tree-representation-schema.md) | 8 |
| [neighborhood-view-design.md](neighborhood-view-design.md) | 8 |
| [flow-rendering.md](flow-rendering.md) | 3 |
| [reading-observation-information-architecture.md](reading-observation-information-architecture.md) | 3 |
| [morph-rule-engine-v1-frozen.md](morph-rule-engine-v1-frozen.md) | 2 |
| [reading-semantic.md](reading-semantic.md) | 2 |
| [relative-syntax-rule-design.md](relative-syntax-rule-design.md) | 2 |
| [semantic-completion-design.md](semantic-completion-design.md) | 2 |
| [studypanel-scope-definition.md](studypanel-scope-definition.md) | 2 |
| [syntax-completion-design.md](syntax-completion-design.md) | 2 |
| [P6-D_final_report.md](P6-D_final_report.md) | 1 |
| [P6-D_relative_connector_production_audit.md](P6-D_relative_connector_production_audit.md) | 1 |
| [P6-D_relative_connector_relationship_matrix.md](P6-D_relative_connector_relationship_matrix.md) | 1 |
| [P6-D_test_matrix.md](P6-D_test_matrix.md) | 1 |
| [P6-E_design_options.md](P6-E_design_options.md) | 1 |
| [P6-E_final_report.md](P6-E_final_report.md) | 1 |
| [P6-E_relationship_matrix.md](P6-E_relationship_matrix.md) | 1 |
| [P6-E_visual_grammar_gap_audit.md](P6-E_visual_grammar_gap_audit.md) | 1 |
| [P6-F.1_final_report.md](P6-F.1_final_report.md) | 1 |
| [P6-F.1_pp_diagonal_audit.md](P6-F.1_pp_diagonal_audit.md) | 1 |
| [P6-F.1_pp_relationship_matrix.md](P6-F.1_pp_relationship_matrix.md) | 1 |
| [P6-F.1_test_matrix.md](P6-F.1_test_matrix.md) | 1 |
| [P6-G.11.3_slot_content_implementation_report.md](P6-G.11.3_slot_content_implementation_report.md) | 1 |
| [P6-G.1_final_report.md](P6-G.1_final_report.md) | 1 |
| [P6-G.1_priority_matrix.md](P6-G.1_priority_matrix.md) | 1 |
| [P6-G.1_relationship_coverage_matrix.md](P6-G.1_relationship_coverage_matrix.md) | 1 |
| [P6-G.1_visual_grammar_gap_audit.md](P6-G.1_visual_grammar_gap_audit.md) | 1 |
| [P6-G.2_final_report.md](P6-G.2_final_report.md) | 1 |
| [P6-G.2_io_raised_platform_audit.md](P6-G.2_io_raised_platform_audit.md) | 1 |
| [P6-G.2_io_relationship_matrix.md](P6-G.2_io_relationship_matrix.md) | 1 |
| [P6-G.2_test_matrix.md](P6-G.2_test_matrix.md) | 1 |
| [alphautos-morph-rule-design.md](alphautos-morph-rule-design.md) | 1 |
| [discourse-boundary-classification.md](discourse-boundary-classification.md) | 1 |
| [morph-gap-resolution-design.md](morph-gap-resolution-design.md) | 1 |
| [morph-rule-engine-implementation-spec.md](morph-rule-engine-implementation-spec.md) | 1 |
| [reading-flow-gloss-policy.md](reading-flow-gloss-policy.md) | 1 |
| [reading-japanese-improvement-framework.md](reading-japanese-improvement-framework.md) | 1 |
| reading-japanese-plural-pronoun-number-adoption.md | 1 |
| [reflexive-morph-rule-design.md](reflexive-morph-rule-design.md) | 1 |
| [relative-morph-rule-design.md](relative-morph-rule-design.md) | 1 |
| [search-design-system.md](search-design-system.md) | 1 |
| [studypanel-layer3-audit-inventory.md](studypanel-layer3-audit-inventory.md) | 1 |
| [studypanel-layer3-information-audit.md](studypanel-layer3-information-audit.md) | 1 |
| [tis-morph-rule-design.md](tis-morph-rule-design.md) | 1 |

## B. 完了フェーズの作業記録 — P6 系（関係表示・スロット・同格 等）（115 件）

- [P6-A_final_report.md](P6-A_final_report.md)
- [P6-A_relationship_matrix.md](P6-A_relationship_matrix.md)
- [P6-A_sr_diagram_readiness_audit.md](P6-A_sr_diagram_readiness_audit.md)
- [P6-A_test_matrix.md](P6-A_test_matrix.md)
- [P6-B.1_antecedent_case_matrix.md](P6-B.1_antecedent_case_matrix.md)
- [P6-B.1_antecedent_source_audit.md](P6-B.1_antecedent_source_audit.md)
- [P6-B.1_final_report.md](P6-B.1_final_report.md)
- [P6-B.1_test_matrix.md](P6-B.1_test_matrix.md)
- [P6-B.2_final_report.md](P6-B.2_final_report.md)
- [P6-B.2_referent_connector_audit.md](P6-B.2_referent_connector_audit.md)
- [P6-B.2_relationship_matrix.md](P6-B.2_relationship_matrix.md)
- [P6-B.2_test_matrix.md](P6-B.2_test_matrix.md)
- [P6-B_final_report.md](P6-B_final_report.md)
- [P6-B_relative_clause_schema_audit.md](P6-B_relative_clause_schema_audit.md)
- [P6-B_relative_relationship_matrix.md](P6-B_relative_relationship_matrix.md)
- [P6-B_test_matrix.md](P6-B_test_matrix.md)
- [P6-C_final_report.md](P6-C_final_report.md)
- [P6-C_nt_wide_audit.md](P6-C_nt_wide_audit.md)
- [P6-C_relative_connector_design.md](P6-C_relative_connector_design.md)
- [P6-C_test_matrix.md](P6-C_test_matrix.md)
- [P6-D_final_report.md](P6-D_final_report.md)
- [P6-D_relative_connector_production_audit.md](P6-D_relative_connector_production_audit.md)
- [P6-D_relative_connector_relationship_matrix.md](P6-D_relative_connector_relationship_matrix.md)
- [P6-D_test_matrix.md](P6-D_test_matrix.md)
- [P6-E_design_options.md](P6-E_design_options.md)
- [P6-E_final_report.md](P6-E_final_report.md)
- [P6-E_relationship_matrix.md](P6-E_relationship_matrix.md)
- [P6-E_visual_grammar_gap_audit.md](P6-E_visual_grammar_gap_audit.md)
- [P6-F.1_final_report.md](P6-F.1_final_report.md)
- [P6-F.1_pp_diagonal_audit.md](P6-F.1_pp_diagonal_audit.md)
- [P6-F.1_pp_relationship_matrix.md](P6-F.1_pp_relationship_matrix.md)
- [P6-F.1_test_matrix.md](P6-F.1_test_matrix.md)
- [P6-G-2_final_report.md](P6-G-2_final_report.md)
- [P6-G.10.1_object2_engine_audit.md](P6-G.10.1_object2_engine_audit.md)
- [P6-G.10.1_object2_final_report.md](P6-G.10.1_object2_final_report.md)
- [P6-G.10.1_object2_relationship_matrix.md](P6-G.10.1_object2_relationship_matrix.md)
- [P6-G.10.1_object2_test_matrix.md](P6-G.10.1_object2_test_matrix.md)
- [P6-G.10.2_object2_final_report.md](P6-G.10.2_object2_final_report.md)
- [P6-G.10.2_object2_implementation_spec.md](P6-G.10.2_object2_implementation_spec.md)
- [P6-G.10.2_object2_repair_design.md](P6-G.10.2_object2_repair_design.md)
- [P6-G.10.2_object2_test_matrix.md](P6-G.10.2_object2_test_matrix.md)
- [P6-G.10.3_object2_implementation_final_report.md](P6-G.10.3_object2_implementation_final_report.md)
- [P6-G.10.4_object2_residual_audit.md](P6-G.10.4_object2_residual_audit.md)
- [P6-G.10.4_object2_residual_final_report.md](P6-G.10.4_object2_residual_final_report.md)
- [P6-G.10.4_object2_residual_relationship_matrix.md](P6-G.10.4_object2_residual_relationship_matrix.md)
- [P6-G.10.4_object2_residual_test_matrix.md](P6-G.10.4_object2_residual_test_matrix.md)
- [P6-G.10.5_group_second_clause_audit.md](P6-G.10.5_group_second_clause_audit.md)
- [P6-G.10.5_group_second_clause_final_report.md](P6-G.10.5_group_second_clause_final_report.md)
- [P6-G.10.5_group_second_clause_repair_design.md](P6-G.10.5_group_second_clause_repair_design.md)
- [P6-G.10.5_group_second_clause_test_matrix.md](P6-G.10.5_group_second_clause_test_matrix.md)
- [P6-G.10.6_group_second_clause_implementation_final_report.md](P6-G.10.6_group_second_clause_implementation_final_report.md)
- [P6-G.11.1_slot_content_audit.md](P6-G.11.1_slot_content_audit.md)
- [P6-G.11.1_slot_content_final_report.md](P6-G.11.1_slot_content_final_report.md)
- [P6-G.11.1_slot_content_relationship_matrix.md](P6-G.11.1_slot_content_relationship_matrix.md)
- [P6-G.11.1_slot_content_test_matrix.md](P6-G.11.1_slot_content_test_matrix.md)
- [P6-G.11.2_slot_content_final_report.md](P6-G.11.2_slot_content_final_report.md)
- [P6-G.11.2_slot_content_implementation_spec.md](P6-G.11.2_slot_content_implementation_spec.md)
- [P6-G.11.2_slot_content_repair_design.md](P6-G.11.2_slot_content_repair_design.md)
- [P6-G.11.2_slot_content_test_matrix.md](P6-G.11.2_slot_content_test_matrix.md)
- [P6-G.11.3_slot_content_implementation_report.md](P6-G.11.3_slot_content_implementation_report.md)
- [P6-G.11.4_final_report.md](P6-G.11.4_final_report.md)
- [P6-G.11.4_residual_decision_matrix.md](P6-G.11.4_residual_decision_matrix.md)
- [P6-G.11.4_residual_reachability_audit.md](P6-G.11.4_residual_reachability_audit.md)
- [P6-G.11.4_residual_relationship_matrix.md](P6-G.11.4_residual_relationship_matrix.md)
- [P6-G.12_final_report.md](P6-G.12_final_report.md)
- [P6-G.12_release_readiness_audit.md](P6-G.12_release_readiness_audit.md)
- [P6-G.12_release_risk_register.md](P6-G.12_release_risk_register.md)
- [P6-G.12_release_test_matrix.md](P6-G.12_release_test_matrix.md)
- [P6-G.1_final_report.md](P6-G.1_final_report.md)
- [P6-G.1_priority_matrix.md](P6-G.1_priority_matrix.md)
- [P6-G.1_relationship_coverage_matrix.md](P6-G.1_relationship_coverage_matrix.md)
- [P6-G.1_visual_grammar_gap_audit.md](P6-G.1_visual_grammar_gap_audit.md)
- [P6-G.2_final_report.md](P6-G.2_final_report.md)
- [P6-G.2_io_raised_platform_audit.md](P6-G.2_io_raised_platform_audit.md)
- [P6-G.2_io_relationship_matrix.md](P6-G.2_io_relationship_matrix.md)
- [P6-G.2_test_matrix.md](P6-G.2_test_matrix.md)
- [P6-G.4_content_clause_repair_design.md](P6-G.4_content_clause_repair_design.md)
- [P6-G.4_content_clause_root_cause_audit.md](P6-G.4_content_clause_root_cause_audit.md)
- [P6-G.4_design_final_report.md](P6-G.4_design_final_report.md)
- [P6-G.4_final_report.md](P6-G.4_final_report.md)
- [P6-G.4_implementation_final_report.md](P6-G.4_implementation_final_report.md)
- [P6-G.4_implementation_spec.md](P6-G.4_implementation_spec.md)
- [P6-G.4_implementation_test_matrix.md](P6-G.4_implementation_test_matrix.md)
- [P6-G.4_repair_design_review.md](P6-G.4_repair_design_review.md)
- [P6-G.4_test_matrix.md](P6-G.4_test_matrix.md)
- [P6-G.5_current_relationship_coverage_matrix.md](P6-G.5_current_relationship_coverage_matrix.md)
- [P6-G.5_final_report.md](P6-G.5_final_report.md)
- [P6-G.5_priority_matrix.md](P6-G.5_priority_matrix.md)
- [P6-G.5_remaining_visual_grammar_gap_audit.md](P6-G.5_remaining_visual_grammar_gap_audit.md)
- [P6-G.6.1_apposition_audit.md](P6-G.6.1_apposition_audit.md)
- [P6-G.6.1_apposition_final_report.md](P6-G.6.1_apposition_final_report.md)
- [P6-G.6.1_apposition_relationship_matrix.md](P6-G.6.1_apposition_relationship_matrix.md)
- [P6-G.6.1_apposition_test_matrix.md](P6-G.6.1_apposition_test_matrix.md)
- [P6-G.6.2_apposition_final_report.md](P6-G.6.2_apposition_final_report.md)
- [P6-G.6.2_apposition_implementation_spec.md](P6-G.6.2_apposition_implementation_spec.md)
- [P6-G.6.2_apposition_repair_design.md](P6-G.6.2_apposition_repair_design.md)
- [P6-G.6.2_apposition_test_matrix.md](P6-G.6.2_apposition_test_matrix.md)
- [P6-G.6.3_apposition_implementation_final_report.md](P6-G.6.3_apposition_implementation_final_report.md)
- [P6-G.7_final_report.md](P6-G.7_final_report.md)
- [P6-G.7_priority_matrix.md](P6-G.7_priority_matrix.md)
- [P6-G.7_relationship_coverage_matrix.md](P6-G.7_relationship_coverage_matrix.md)
- [P6-G.7_remaining_gap_audit.md](P6-G.7_remaining_gap_audit.md)
- [P6-G.8.1_nominalized_clause_audit.md](P6-G.8.1_nominalized_clause_audit.md)
- [P6-G.8.1_nominalized_clause_final_report.md](P6-G.8.1_nominalized_clause_final_report.md)
- [P6-G.8.1_nominalized_clause_relationship_matrix.md](P6-G.8.1_nominalized_clause_relationship_matrix.md)
- [P6-G.8.1_nominalized_clause_test_matrix.md](P6-G.8.1_nominalized_clause_test_matrix.md)
- [P6-G.8.2_nominalized_clause_final_report.md](P6-G.8.2_nominalized_clause_final_report.md)
- [P6-G.8.2_nominalized_clause_implementation_spec.md](P6-G.8.2_nominalized_clause_implementation_spec.md)
- [P6-G.8.2_nominalized_clause_repair_design.md](P6-G.8.2_nominalized_clause_repair_design.md)
- [P6-G.8.2_nominalized_clause_test_matrix.md](P6-G.8.2_nominalized_clause_test_matrix.md)
- [P6-G.8.3_nominalized_clause_implementation_final_report.md](P6-G.8.3_nominalized_clause_implementation_final_report.md)
- [P6-G.9_final_report.md](P6-G.9_final_report.md)
- [P6-G.9_priority_matrix.md](P6-G.9_priority_matrix.md)
- [P6-G.9_relationship_coverage_matrix.md](P6-G.9_relationship_coverage_matrix.md)
- [P6-G.9_remaining_gap_audit.md](P6-G.9_remaining_gap_audit.md)

## B. 完了フェーズの作業記録 — P5 系（視覚文法・レンダラー）（16 件）

- [P5-C.1_final_report.md](P5-C.1_final_report.md)
- [P5-C.1_test_matrix.md](P5-C.1_test_matrix.md)
- [P5-C.1_visual_grammar_hardening.md](P5-C.1_visual_grammar_hardening.md)
- [P5-C_final_report.md](P5-C_final_report.md)
- [P5-C_findings.md](P5-C_findings.md)
- [P5-C_visual_grammar_audit.md](P5-C_visual_grammar_audit.md)
- [P5-C_visual_matrix.md](P5-C_visual_matrix.md)
- [P5-D.1_final_report.md](P5-D.1_final_report.md)
- [P5-D.1_sr_coverage_boundary.md](P5-D.1_sr_coverage_boundary.md)
- [P5-D.1_test_matrix.md](P5-D.1_test_matrix.md)
- [P5-D_final_report.md](P5-D_final_report.md)
- [P5-D_test_matrix.md](P5-D_test_matrix.md)
- [P5-D_visual_grammar_core.md](P5-D_visual_grammar_core.md)
- [P5-E_final_report.md](P5-E_final_report.md)
- [P5-E_renderer_coverage.md](P5-E_renderer_coverage.md)
- [P5-E_test_matrix.md](P5-E_test_matrix.md)

## B. 完了フェーズの作業記録 — P40 系（9 件）

- [P40-C5_final_report.md](P40-C5_final_report.md)
- [P40-C_final_report.md](P40-C_final_report.md)
- [P40-E_final_report.md](P40-E_final_report.md)
- [P40-F_final_report.md](P40-F_final_report.md)
- [P40-G_final_report.md](P40-G_final_report.md)
- [P40-H_final_report.md](P40-H_final_report.md)
- [P40-I2_final_report.md](P40-I2_final_report.md)
- [P40-I_final_report.md](P40-I_final_report.md)
- [P40-J_final_report.md](P40-J_final_report.md)

## B. 完了フェーズの作業記録 — C-17 系（構造図・視覚設計）（7 件）

- [C-17-S2A_visual_design_freeze.md](C-17-S2A_visual_design_freeze.md)
- [C-17-S2C_design_decisions.md](C-17-S2C_design_decisions.md)
- [C-17-S2D_visual_grammar_redesign.md](C-17-S2D_visual_grammar_redesign.md)
- [C-17-S4_final_report.md](C-17-S4_final_report.md)
- [C-17-S5A_design_report.md](C-17-S5A_design_report.md)
- [C-17-S5B_qa_report.md](C-17-S5B_qa_report.md)
- [C-17-structural-diagram-split-design.md](C-17-structural-diagram-split-design.md)

## B. 完了フェーズの作業記録 — SF 系（構造フロー）（18 件）

- [SF-1-structure-audit.md](SF-1-structure-audit.md)
- [SF-10-relation-display-design.md](SF-10-relation-display-design.md)
- [SF-11-relation-transport-implementation.md](SF-11-relation-transport-implementation.md)
- [SF-12-relation-visual-refinement.md](SF-12-relation-visual-refinement.md)
- [SF-13-frame-connector-design-audit.md](SF-13-frame-connector-design-audit.md)
- [SF-14-frame-connector-implementation-structure.md](SF-14-frame-connector-implementation-structure.md)
- [SF-15-structure-flow-layout-redesign.md](SF-15-structure-flow-layout-redesign.md)
- [SF-16-structure-flow-layout-implementation.md](SF-16-structure-flow-layout-implementation.md)
- [SF-17-structure-flow-2row-layout-design.md](SF-17-structure-flow-2row-layout-design.md)
- [SF-18-structure-flow-2row-implementation.md](SF-18-structure-flow-2row-implementation.md)
- [SF-19-structure-flow-vertical-implementation.md](SF-19-structure-flow-vertical-implementation.md)
- [SF-2-john-6-37-structure.md](SF-2-john-6-37-structure.md)
- [SF-20-structure-flow-baseline-freeze.md](SF-20-structure-flow-baseline-freeze.md)
- [SF-27-long-branch-summary.md](SF-27-long-branch-summary.md)
- [SF-29-first-layer-robust-layout.md](SF-29-first-layer-robust-layout.md)
- [SF-3-structure-flow-design.md](SF-3-structure-flow-design.md)
- [SF-8-relation-flow-audit.md](SF-8-relation-flow-audit.md)
- [SF-9-relation-data-audit.md](SF-9-relation-data-audit.md)

## C. その他の設計・仕様・監査（78 件）

Reading Japanese の方針・設計、discourse、daily-verse、検索、StudyPanel の範囲定義など、シリーズ接頭辞を持たない文書群。現行仕様として生きているものと完了記録が混在するため、個別の判断なしに archive へ移さないこと。

- [alphautos-morph-rule-design.md](alphautos-morph-rule-design.md)
- [bible-data-japanese-policy.md](bible-data-japanese-policy.md)
- [church-calendar-season-resolver.md](church-calendar-season-resolver.md)
- [context-layer.md](context-layer.md)
- [daily-verse-first100.md](daily-verse-first100.md)
- [daily-verse-schema.md](daily-verse-schema.md)
- [daily-verse-selection-policy.md](daily-verse-selection-policy.md)
- [daily-verse-slots.md](daily-verse-slots.md)
- [daily-verse-year-plan.md](daily-verse-year-plan.md)
- [demonstrative-morph-rule-design.md](demonstrative-morph-rule-design.md)
- [design-qa-process.md](design-qa-process.md)
- [discourse-analysis-design.md](discourse-analysis-design.md)
- [discourse-boundary-classification.md](discourse-boundary-classification.md)
- [discourse-connection-representation-audit.md](discourse-connection-representation-audit.md)
- [discourse-feature-closure-audit.md](discourse-feature-closure-audit.md)
- [discourse-nested-unit-ux-audit.md](discourse-nested-unit-ux-audit.md)
- [discourse-semantic-relation-audit.md](discourse-semantic-relation-audit.md)
- [discourse-unit-representation-audit.md](discourse-unit-representation-audit.md)
- [discourse-unit-representation-schema.md](discourse-unit-representation-schema.md)
- [discovery-theme-resolver.md](discovery-theme-resolver.md)
- [discovery-themes-spec.md](discovery-themes-spec.md)
- [display-label.md](display-label.md)
- [display-policy-design.md](display-policy-design.md)
- [external-bible-view-spec.md](external-bible-view-spec.md)
- [flow-rendering.md](flow-rendering.md)
- [flow-tree-adapter-design.md](flow-tree-adapter-design.md)
- [flow-tree-representation-schema.md](flow-tree-representation-schema.md)
- [guide-mode-design.md](guide-mode-design.md)
- [dead-click-674.md](dead-click-674.md)
- [search-fixes-747.md](search-fixes-747.md)（検索履歴の層ラベルの JS エラーと、入口の一文のデッドクリック、#747）
- [interrogative-relative-morph-rule-design.md](interrogative-relative-morph-rule-design.md)
- [comparison-view-phase-a.md](comparison-view-phase-a.md)
- [fishgate-links.md](fishgate-links.md)（FishGate Phase A・A1：並行箇所（UBS）と相互参照（OpenBible.info）、#685。生成レポートの数値・相互参照の既定件数の根拠・読書モードの「関連する箇所」との整理・DB の本人作業）
- [red-edition-deu-display.md](red-edition-deu-display.md)（赤版・申命記の基盤表示（段階2、本人のアカウント限定）、#693。本人の判定の別表・非公開バケットでの配信・節番号の表示・本人の作業の順序）
- [red-edition-ot-display.md](red-edition-ot-display.md)（赤版・旧約39書の表示と語義・グロスの下書き（本人のアカウント限定）、#975。見えない仕組み・配信データの容量・節番号・配置の手順と確認）
- [red-edition-fishgate-access.md](red-edition-fishgate-access.md)（赤版の表示を本人のアカウント限定から FishGate の利用者全員へ、#980。判定・適用の手順・戻し方・別アカウントと未ログインの確かめ方）
- [biblered-public-988.md](biblered-public-988.md)（BibleRed /biblered、#988・#1003。色・読書画面への統合（骨格は1つ、書物で配色を切り替え）・ログイン不要の配信（置き場・容量・取得）・検索エンジンへの出し方・未確認）
- [biblered-syntax-989.md](biblered-syntax-989.md)（BibleRed の文の構造（構文の木）、#989。置き場所・表し方・データ・配置・確かめ方）
- [search-ot-990.md](search-ot-990.md)（検索ツールの旧約〈ヘブライ語〉の検索、#990。切り替え・探せるもの・索引の作り方・確かめ方）
- [fishgate-history-986.md](fishgate-history-986.md)（FishGate、#986：「背景と証言」の「後代の読み」にマタイ16:18の解釈史。配り方・適用の手順・戻し方）
- [fishgate-copy.md](fishgate-copy.md)（FishGate Phase A・A5：記録の書式つきコピー・Markdown コピー、#686。中身の並び・失敗時・判断事項（出典のページ番号・自分の訳文の範囲）・未確認の実機確認）
- [fishgate-import-review.md](fishgate-import-review.md)（FishGate 取り込み確認の整理、#697。旧約のアプリコピー（経路A・B）の判定、貼り付け画面の要約と主ボタン1つ、確認画面の要約・1節ずつ・一覧と「直す」・判断事項（次とつなぐの意味））
- [fishgate-mine-popup.md](fishgate-mine-popup.md)（FishGate 自分の訳文の入力をポップアップへ、#708。スマホは全画面の入力画面に、#711。変更前のレーンの入力要素の調査・研究画面は表示と「入れる／直す」だけ・ポップアップの開閉とフォーカス・未保存の確認・新しい文言と i18n の扱い）
- [fishgate-highlights.md](fishgate-highlights.md)（FishGate Phase A・A2：ハイライト連動、#692。端末の線の実測と表への対応・取り込みの規則・記録タブの出し方・保存先の説明の場所の一覧・ダッシュボードの数え方・DB の本人作業の順序）
- [fishgate-greekn.md](fishgate-greekn.md)（FishGate Phase A・A3：Greekn 連動、#695。Greekn・ワークスペースの URL と状態の実測・URL の約束（戻りの2段）・記録の形（kind search と語カード）・未ログインの案内・DB の本人作業の順序）
- [fishgate-mobile-wordcard.md](fishgate-mobile-wordcard.md)（FishGate スマホ：語タップの下部カード・下部ナビの「検索」・Greekn 導線の整理、#713。カードの中身と閉じ方・PC で上部バーの検索を残した理由・検索中の表示と Greekn の白さの実測・検索結果の主操作と凡例・期待値を直したテスト）
- [fishgate-mobile-topbar.md](fishgate-mobile-topbar.md)（FishGate スマホ：上部バーの高さを詰める、#715。比べた案と落とした理由（1段化は書名の幅が足りない）・ホームの重複と書き出すの置き方の判断・本文の高さの実測）
- [fishgate-relation-coverage.md](fishgate-relation-coverage.md)（FishGate 検索拡張1：関係データの実測、#748。関係ごとの付与率・確信度、品詞ごとの候補の型、薄い関係の扱いの提案。表は [fishgate-relation-coverage-data.md](fishgate-relation-coverage-data.md)）
- [fishgate-mobile-skeleton.md](fishgate-mobile-skeleton.md)（FishGate スマホ UI/UX 段階1：骨格、#719。下部ナビ4項目の浮くピル・全画面の語の詳細・1段の上部バーと箇所シート・材料シート・初回だけの案内・カードの並び・アイコン一式と一覧・円形アバター・本文の広さの実測・期待値を直したテストと理由）
- [fishgate-mobile-stage2.md](fishgate-mobile-stage2.md)（FishGate スマホ UI/UX 段階2、#723。上部バーを外しナビの上のピル［箇所｜材料｜読む／比較］・丸い「…」と戻る・比較の1節ずつのページ送り・はじめの3問のプリセット（対応表）と効果の1行・ヨハネ 1:1 の見本の完成画面・登録後にワークスペースへ直接・期待値を直したテストと理由）
- [fishgate-memo-places.md](fishgate-memo-places.md)（FishGate 段階3c：気づきメモの入口と、続きから・最近の備えのアカウント保存、#740。保存する中身・「消す」の範囲・DB の本人作業）
- [fishgate-access-rls.md](fishgate-access-rls.md)（FishGate の利用資格をサーバー側（RLS）でも判定、#745。資格の条件・対象の表・終了後の書き出し・DB の本人作業）
- [reader-mobile-pill.md](reader-mobile-pill.md)（BibleGreen スマホ読書モードの下部ピル［箇所｜読み方｜⋯］・FishGate 上段ピルの拡大（52/44/14.4px）・「本文／1節ずつ」・「比べるもの」を比較側のピルへ、#724。箇所シートの向きの読み替えと未確認を記載）
- [fishgate-place-sheet.md](fishgate-place-sheet.md)（FishGate スマホの箇所シートを書｜章｜節の3列スクロール＋節の範囲選択（2回押し）＋「○○を開く」に、#725。本文の文字の大きさを材料シートから「…」へ、材料の一覧から休眠の訳（Karl XII・RVR1909）を外す、シートの間は下部ナビを隠す。PC は不変）
- [fishgate-place-grid.md](fishgate-place-grid.md)（FishGate 箇所選択シートを［書｜章｜節］の切り替え＋章と節の5列・正方形の数字格子に、#808。入口の確認と PC をそろえない理由を記載）
- [fishgate-mat-zone.md](fishgate-mat-zone.md)（FishGate スマホの節の材料の置き場所、#726：並行箇所・相互参照を本文の面の下の別の領域へ（見出し＋横スクロールのカード、境目のドラッグで配分・押すと見出しだけ）。本文の違いは1節ずつの各節の頁へ、本文側は印だけ（押すと1節ずつのその節）。PC の材料の一覧からも休眠の訳を外す）
- [fishgate-compare-panel-887.md](fishgate-compare-panel-887.md)（FishGate スマホ「読む」の比較のパネル、#887：節の表示は送りの行の1か所、下の余りの続きの節は #915 で廃止、「表示するもの」を「比較する翻訳」に改名、訳の名前を小さく）
- [fishgate-na28-excerpt.md](fishgate-na28-excerpt.md)（FishGate 本文の違い、#729：SBLGNT・NA28 とも違いの部分＋前後1語だけを出し、同じ部分の長い連続は「…」（LUK 22:19–20 は約30語→「… τὸ ἐκχυννόμενον」）。追加・欠落は語句だけで無い側は「（なし）」。データの語中空白3件（LUK 22:19-20・ROM 2:8・TIT 2:4）を修正。全件の語数の分布）
- [fishgate-shelf.md](fishgate-shelf.md)（FishGate「本棚で開く」、#839：開いている箇所を Logos／Accordance の同じ箇所として開く。設定・リンクの形・番号のずれの前提・略称の表66書と未確認の点）
- [fishgate-chapter-link.md](fishgate-chapter-link.md)（FishGate「章全体 ↗」、#945：開いている書の章を新共同訳／新改訳2017の外部サイトで開く。設定・URL の形・章番号の違い）
- [fishgate-place-chips.md](fishgate-place-chips.md)（FishGate スマホの箇所チップ、#727：残した箇所を画面の上端に［箇所名 ×］のチップで並べる（横スクロール、今の箇所は濃く、右端にアバター）。残すのは「…」の「この箇所を残す」だけ（最初の1回だけ開いた箇所を1つ出す）、押すと移る、端末に保存。PC は不変）
- [fishgate-device-check-869.md](fishgate-device-check-869.md)（FishGate iPhone 実機確認の残り、#869：3問の答えを既存アカウントでも反映、言語のタブ、最初の箇所の自動チップ、戻ると今の箇所の行、メモのボタンの置き場所、案内と未選択の知らせの出し方）
- [fishgate-kept-places-880.md](fishgate-kept-places-880.md)（FishGate スマホ「読む」、#880：上端の箇所チップの帯をやめて残した箇所を箇所シートへ、戻れるあいだだけ下部の「…」が「←」に替わる、ホーム画面から開いたときの上下の端の帯）
- [fishgate-edge-haze-885.md](fishgate-edge-haze-885.md)（FishGate スマホ「読む」、#885：ホーム画面から開いたときの上下の端の帯を実要素にし、`navigator.standalone` でも判定する。検査は `verify-prep-place-chips.cjs` の M1）
- [fishgate-home-keyboard-882.md](fishgate-home-keyboard-882.md)（FishGate ホームのスマホ幅、#882：キーボードの開閉の途中は下部の枠を見せない、表示中は学生の申告の行を入力の上へ、iPhone のアドレスの小さな表示の分を空ける。検査は `verify-prep-dashboard.cjs` の D13）
- [fishgate-lp-flow.md](fishgate-lp-flow.md)（FishGate LP（/prep）、#731：機能説明から備えの流れへ。冒頭の副文を凍結文に、冒頭を締めてボタンを最初の一画面に、見本画面を現在のワークスペースに差し替え、「こんな備えに」3項目＋「備えの流れ」3段階＋スポルジョンの引用2つ（第五講・第二十七講）。見本の板4枚は外した。テストの期待値変更の理由つき）
- [fishgate-lp-hero-start.md](fishgate-lp-hero-start.md)（FishGate LP（/prep）、#756：開いた直後の見本のスマホが左に寄って小さく出る不具合を直し、開始の大きさを一段上げた。終了の構図は同じ）
- [fishgate-lp-mobile-entry.md](fishgate-lp-mobile-entry.md)（FishGate LP（/prep）、#881：スマホ幅の見本の入る区間。スマホは先に縮んでから左下へ滑り込み、ノートPC は右から滑り込んで、2台が同時に着地する。止まったあとは画面の中で横並びまで引いてから次へ流れる。止まり方と読む構図は [#879](fishgate-lp-mobile-pin.md) のまま）
- [fishgate-ot-ja1955.md](fishgate-ot-ja1955.md)（FishGate 旧約の材料に口語訳、#730：旧約の「読む」「1節ずつ比べる」に内蔵の口語訳を足す。旧約データの実測（口語訳39書あり・WEB旧約なし）、ヘブライ語を持たないアカウントにもタブが出る、既定の扱いと判断理由、テスト期待値の変更理由）
- [fishgate-lxx-swete-data.md](fishgate-lxx-swete-data.md)（FishGate LXX 1：Swete 版39書のデータ生成、#756。データの形・形態の付与率・転記ノイズの修正・節対応の作り方と未解決の範囲・ファイル数の残り・#757 #758 への申し送り）
- [fishgate-lxx-display.md](fishgate-lxx-display.md)（FishGate LXX 2：表示、#757。旧約の「読む」「1節ずつ」に七十人訳（LXX）を足す。節の並べ方の決まり・画面の文言・既存の面の実測・検査・未確認）
- [fishgate-lxx-word.md](fishgate-lxx-word.md)（FishGate LXX 3：語の詳細と語義注記、#758。形態の適合確認・語義の引き方・出し分けと文言・書ごとの割合・検査・未確認）
- [pastel-index.md](pastel-index.md)（PasteL の索引、#828：教父・ヨセフスの下訳1,084件を口語訳の節番号で引く。データの形・上位5件の選び方・節番号の読み替え・配信のファイル数）
- [pastel-page.md](pastel-page.md)（PasteL の画面 /pastel、#829：貼る面と引用表示、空振り、コピーの形、入口の重複の確認、残した課題。#830：貼った文からの箇所の特定、確信の基準と実測、箇所入力が出る条件。#831：アカウント保存と RLS、集まったもの、FishGate への記録、削除と書き出し、SQL の実行と確認）
- [biblue-page.md](biblue-page.md)（BiBlue の土地マップと道 /biblue の試作、#865・#866：島と土地、状態の見分け、ユニット1の7箇所と証人、集まったもの、現在地の動き、端末内の保存、入口の重複の確認）
- [fishgate-lookup.md](fishgate-lookup.md)（FishGate「調べる」の実行、#739：語から組み立てた条件で新約の節を返す。照合・画面・索引の分担、件数・候補・役割の扱い、戻り先と保存の決めごと。#742：自由な組み立て・著者の選択・分布・保存の名前と並べ替え。#749：検索式の編集。#750：語と語の関係の条件、否定と距離、主語の出所の3択。#751：主語と相手の語・補語の同時指定、節の肯定・否定。#752：いまの語への当て直し、検索式のコピー・貼り付け、保存のアカウント化と SQL の適用手順）
- [fishgate-mobile-panel.md](fishgate-mobile-panel.md)（FishGate スマホ表示1、#775：下部ナビ3つ・切り替えの帯・下から出るパネル。消した重複の入口・テストの直し・未確認）
- [fishgate-mobile-panel-2.md](fishgate-mobile-panel-2.md)（FishGate スマホ表示2、#776：本文の語→辞書・節→関連の受け渡し、閉じても続きから、右上の「＋ 記録する」。消した重複の入口・テストの直し・未確認）
- [fishgate-mobile-panel-3.md](fishgate-mobile-panel-3.md)（FishGate スマホ表示3、#777：検索結果はパネル内でプレビュー→「この箇所を読む」、戻ると元の箇所とパネルの状態に復帰）
- [fishgate-dict-search-903.md](fishgate-dict-search-903.md)（FishGate スマホ、#903：検索タブを辞書タブに統合してタブを3つに。入口の置き場所・戻り先・結果の並び・共通部品とスマホ専用部品の分かれ方・残る「検索」の文言）
- [fishgate-lookup-entry-918.md](fishgate-lookup-entry-918.md)（FishGate、#918：検索の入口を開いた語の「この語の用例を調べる」1つに。保存・最近・組み立ては結果の画面の中、同じ語の押し直しは条件を保つ、旧約は入口なし、辞書タブの節の表示と出す語の切り替えを外した）
- [fishgate-lookup-ask-946.md](fishgate-lookup-ask-946.md)（FishGate、#946：「用例を調べる」の条件を1問ずつ答える形に。質問の順・飛ばす質問・結果で外すチップ・取り除いた旧い操作）
- [fishgate-word-detail-922.md](fishgate-word-detail-922.md)（FishGate、#922：開いた語の「もう少し見る」の先に、構文の候補・著者ごと・一緒に出る語・役割ごと・意味の分類を置く。PC は4つ目の面、スマホは辞書と入れ替わり。辞書は語義と2つの入口だけ（#920 を含む）、検索は `/prep` の中で完結）
- [fishgate-solo-page-927.md](fishgate-solo-page-927.md)（FishGate、#927：「用例を調べる」「もう少し見る」を新しいタブで開いた先は、箇所の帯・本文・パネルの無い、中身だけのページ）
- [fishgate-solo-look-928.md](fishgate-solo-look-928.md)（FishGate、#928：新しいタブで開いた2ページは、語・語義・箇所を先頭に置き、説明・枠・ボタンを減らす）
- [fishgate-solo-weight-929.md](fishgate-solo-weight-929.md)（FishGate、#929：新しいタブで開いた2ページは、最初の用例を先に見せ、一緒に出る語・0件の著者・意味の分類の強弱を整え、茶色と丸い枠を決めた所だけに残す）
- [fishgate-dict-calm-924.md](fishgate-dict-calm-924.md)（FishGate、#924：辞書タブの語の並びはギリシャ語と日本語訳の2段。語の情報は並びに重ねて出し、並びを動かさない）
- [fishgate-dict-na28-923.md](fishgate-dict-na28-923.md)（FishGate、#923：辞書の語の並びの下に本文の違いと違いのある語。「用例を調べる」「もう少し見る」は新しいタブで開く）
- [fishgate-dict-flow-907.md](fishgate-dict-flow-907.md)（FishGate スマホ、#907：辞書タブの語の塊の枠と影を外して文の流れに並べる。文字の大きさの関係・行の下に開く仕組み・押せる範囲）
- [fishgate-word-tap-record.md](fishgate-word-tap-record.md)（FishGate「読む」、#876：口語訳・WEB の語のタップ、語とメモをまとめた「＋ 記録する」のポップアップ、言語を足す「＋」。SQL・直した検査・未確認）
- [fishgate-record-popup-883.md](fishgate-record-popup-883.md)（FishGate、#883：「＋ 記録する」は必ずポップアップ経由、入口ごとのメモの入る所、パネルを閉じた後の白い帯。SQL は無し）
- [fishgate-lookup-record-921.md](fishgate-lookup-record-921.md)（FishGate、#921：「用例を調べる」の結果の「＋ 記録する」に見出し語・語義の識別を残し、メモと用例を結び付ける。一覧・書き出し・コピーにも出る。SQL は無し）
- [fishgate-words-741.md](fishgate-words-741.md)（FishGate 段階4a：言葉と文字の点検、#741：見本の旧ナビを3面に、「面」の言い方を整理、並行箇所・相互参照のカードと語順チップを訳文の大きさに、記録の面の常時説明を減らす。変更前→後の一覧と判断待ちの候補）
- [fishgate-pc-three.md](fishgate-pc-three.md)（FishGate PCワークスペースの3面、#901：左の面・中央の本文・右［比較｜関連｜辞書（「調べる」を含む）］と固定の「＋記録する」。旧構成の読み替えと、無くした配置・入口の一覧）
- [fishgate-pc-side-930.md](fishgate-pc-side-930.md)（FishGate PC、#930：左の面を件数の行・ピン留め済み・最近開いた箇所に。アカウント保存の表と SQL の適用手順、「用例を調べる」「もう少し見る」を4つ目の面か新しいタブで開く、辞書の語をスマホと同じ流れに並べて行の下に開く、中央・右の面の見た目の強弱、検査・未確認）
- [fishgate-pc-columns-944.md](fishgate-pc-columns-944.md)（FishGate PC、#944：列を1〜4つにして、中身を本文・比較・関連・辞書・用例から選ぶ。＋と×、幅と並びの保存、旧構成の読み替え、ヘッダーのメモ・命題の欄、「設定」のアカウント、箇所シートの旧約・新約、比較のシートの整理）
- [fishgate-pc-tabs-955.md](fishgate-pc-tabs-955.md)（FishGate PC、#955：列のタブを名前と×で一体に。タブを消す・列を閉じるの分離、ドラッグとキーボードでの移動、同じ中身の列〔本文2列・用例2列〕と連動の範囲、保存に足した項目。SQL は無し）
- [fishgate-home-history-938.md](fishgate-home-history-938.md)（FishGate スマホ、#938：ホーム右上の「…」→「履歴」。PC の左の面と同じ保存のピン留め・最近開いた箇所）
- [fishgate-home-workspaces-950.md](fishgate-home-workspaces-950.md)（FishGate ホーム、#950：続きから・以前のワークスペース・新しく開く入力を分ける。#938 の「…」→「履歴」は一覧へ統合）
- [fishgate-mat-order-936.md](fishgate-mat-order-936.md)（FishGate、#936：「比較する翻訳」の選択と並び替えを1つの一覧に。三本線のドラッグ、保存の形は不変、検査・未確認）
- [fishgate-viewed-934.md](fishgate-viewed-934.md)（FishGate 閲覧履歴を全期間の「見たもの」に、#934：データの形・見たとするとき／しないとき・消し方・本番 SQL の適用と確認・戻し方）
- [fishgate-place-export-935.md](fishgate-place-export-935.md)（FishGate 中心命題と、この箇所の書き出し一覧、#935：入口・項目と初期チェック・選択の残り方・データと権限・本番 SQL の適用と確認・戻し方）
- [fishgate-record-entries-943.md](fishgate-record-entries-943.md)（FishGate の記録入口の棚卸し、#943：入口ごとの代替可否と失うもの・重複・メモの置き場所・案A〜Dと推奨。§8 が案D の実装、#947）
- [fishgate-record-place-953.md](fishgate-record-place-953.md)（FishGate、#953：記録を作ったときの範囲ごとに分ける。列の意味・保存入口ごとの範囲・保存の安全網と失敗の理由・ホームや書き出しへの影響・本番 SQL の適用と戻し方）
- [fishgate-workspaces-958.md](fishgate-workspaces-958.md)（FishGate、#958：ワークスペースを説教準備1件の単位にし、箇所を複数持つ。保存の形・決まり・入口の置き換え・移行・本番 SQL の適用と戻し方）
- [fishgate-parity-959.md](fishgate-parity-959.md)（FishGate、#959：旧約と新約、PC とスマホの表示の違いの表。そろえた点・そろえられない点と理由・取り除いた置き場所）
- [fishgate-outline-960.md](fishgate-outline-960.md)（FishGate、#960：命題とは別のアウトラインの欄。3つが基本・節の選択・書き出し・保存の形・本番 SQL の適用と戻し方）
- [fishgate-home-hide-965.md](fishgate-home-hide-965.md)（FishGate、#965：ホームの行の「…」メニュー・非表示と復元。記録だけの行の扱い・SQL の実行前の画面・本番 SQL の適用と戻し方）
- [fishgate-lp-957.md](fishgate-lp-957.md)（FishGate、#957：入口ページを今の画面と4段の流れに改修。外した節・画像の撮り直し・公開前の条件）
- [fishgate-design-954.md](fishgate-design-954.md)（FishGate、#954：全体の見た目の整え。画面ごとの前後の値・書き出しの新しいタブ・アウトラインごとの選択・文字の重なりと一瞬の別画面の原因と直し方）
- [fishgate-ogp-lp-guide-961.md](fishgate-ogp-lp-guide-961.md)（FishGate、#961：共有画像のタグ・LP の画像と文・取り込みの案内・使い方・スマホのタブ順・中身だけのページの戻る操作・「探し方を保存」と「＋ 記録する」）
- [fishgate-export-outline-962.md](fishgate-export-outline-962.md)（FishGate、#962：書き出しの本文をアウトラインの区画に分ける。設定していない節・重なる節・複数の箇所の扱い）
- [account-base.md](account-base.md)（アカウント基盤：Supabase 認証＋利用者別保存、#580。管理画面での適用手順を含む）
- [grammar-presentation/spec.md](grammar-presentation/spec.md)（提示の形：/prep の語の詳細「構文の候補」の仕様、#574）・[grammar-presentation/axis-texts.md](grammar-presentation/axis-texts.md)（判断軸テキストの確定文・正本）
- [morph-gap-resolution-design.md](morph-gap-resolution-design.md)
- [morph-rule-engine-design.md](morph-rule-engine-design.md)
- [morph-rule-engine-implementation-spec.md](morph-rule-engine-implementation-spec.md)
- [morph-rule-engine-v1-frozen.md](morph-rule-engine-v1-frozen.md)
- [neighborhood-view-design.md](neighborhood-view-design.md)
- [pdf-phase1.md](pdf-phase1.md)
- [role-diagram-adapter.md](role-diagram-adapter.md)（文の関係図：変換側の機能情報の復元と計測、#669。`scripts/check-role-diagram.cjs` の使い方と変更前後の数値）
- [role-diagram-rk.md](role-diagram-rk.md)（文の関係図：Reed-Kellogg の見せ方、#670。原語の併記・冠詞と前置詞の置き方・線の形・凡例・FishGate の連動と、NT 全体の幾何チェックの前後の数値）
- [role-diagram-luk-3-23.md](role-diagram-luk-3-23.md)（文の関係図：LUK 3:23 の「配置が終わらない」の切り分け、#710。原因は計測スクリプトの SR の受け渡し。面ごとの描画時間の実測）
- [pdf-credit.md](pdf-credit.md)（/pdf の有料化の基盤：クレジット台帳・Stripe 都度払い・残高API、#634。管理画面での設定・返金と年2回の残高確認の手順を含む）
- [ops-events.md](ops-events.md)（異常の記録と通知：課金まわりの Worker の失敗を ops_events に記録し、本番では Resend で通知。1時間に1通の抑制、#672。本人の設定と運用の SQL を含む）
- [phase-N-ux-audit-freeze.md](phase-N-ux-audit-freeze.md)
- [phrase-reading.md](phrase-reading.md)
- [phrase-rendering.md](phrase-rendering.md)
- [presentation-policy.md](presentation-policy.md)
- [reading-flow-gloss-policy.md](reading-flow-gloss-policy.md)
- [reading-hint-candidate-selection-rules.md](reading-hint-candidate-selection-rules.md)
- [reading-hint-data-model-design.md](reading-hint-data-model-design.md)
- [reading-hint-editorial-specification.md](reading-hint-editorial-specification.md)
- [reading-hint-unit-trigger-design.md](reading-hint-unit-trigger-design.md)
- [reading-japanese-adoption-decision-framework.md](reading-japanese-adoption-decision-framework.md)
- [reading-japanese-baseline.md](reading-japanese-baseline.md)
- [reading-japanese-builder-adoption-integration-freeze.md](reading-japanese-builder-adoption-integration-freeze.md)
- [reading-japanese-builder-design.md](reading-japanese-builder-design.md)
- [reading-japanese-data-layer-boundary-freeze.md](reading-japanese-data-layer-boundary-freeze.md)
- [reading-japanese-data-role-migration-freeze.md](reading-japanese-data-role-migration-freeze.md)
- [reading-japanese-editorial-review-framework.md](reading-japanese-editorial-review-framework.md)
- [reading-japanese-improvement-framework.md](reading-japanese-improvement-framework.md)
- [reading-japanese-policy.md](reading-japanese-policy.md)
- [reading-japanese-quality-v1.md](reading-japanese-quality-v1.md)
- [reading-lexicon.md](reading-lexicon.md)
- [reading-observation-information-architecture.md](reading-observation-information-architecture.md)
- [reading-policy.md](reading-policy.md)
- [reading-semantic.md](reading-semantic.md)
- [reading-word-separation-design.md](reading-word-separation-design.md)
- [reflexive-morph-rule-design.md](reflexive-morph-rule-design.md)
- [relative-morph-rule-design.md](relative-morph-rule-design.md)
- [relative-syntax-rule-design.md](relative-syntax-rule-design.md)
- [search-corpus-presentation-spec.md](search-corpus-presentation-spec.md)
- [search-design-system.md](search-design-system.md)
- [semantic-completion-design.md](semantic-completion-design.md)
- [studypanel-layer3-audit-inventory.md](studypanel-layer3-audit-inventory.md)
- [studypanel-layer3-display-contract.md](studypanel-layer3-display-contract.md)
- [studypanel-layer3-implementation-gap-audit.md](studypanel-layer3-implementation-gap-audit.md)
- [studypanel-layer3-information-audit.md](studypanel-layer3-information-audit.md)
- [studypanel-scope-definition.md](studypanel-scope-definition.md)
- [syntax-completion-design.md](syntax-completion-design.md)
- [syntax-evidence-audit-batching.md](syntax-evidence-audit-batching.md)
- [syntax-gap-boundary-freeze.md](syntax-gap-boundary-freeze.md)
- [syntax-gap-resolution-design.md](syntax-gap-resolution-design.md)
- [tis-morph-rule-design.md](tis-morph-rule-design.md)
- [todays-discovery-selection-spec.md](todays-discovery-selection-spec.md)
- [verse-representation-design.md](verse-representation-design.md)
