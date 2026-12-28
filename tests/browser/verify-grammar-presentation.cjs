#!/usr/bin/env node
/**
 * verify-grammar-presentation.cjs — 構文の候補の判断軸データ（キュー #574）の検証
 *
 * /prep の語の詳細の「構文の候補」は #920 で画面から外した（辞書は語義と2つの入口だけ）。画面の検証は
 * verify-compare-page.cjs の #920。ここには、残しているデータ grammar-axes.json の検証だけを置く。
 *   A. grammar-axes.json が生成スクリプトの再生成と一致し、軸テキストが正本（axis-texts.md）と一字一句一致。
 *      対応表が仕様 docs/development/grammar-presentation/spec.md §5 とレジストリの全型で一致
 *
 * 実行：node tests/browser/verify-grammar-presentation.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { PUB, ROOT } = require('./lib/pdf-static-server.cjs');

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(PUB, rel), 'utf8'));
const REG = readJson('assets/data/syntax-registry.json');
const AXES = readJson('assets/data/grammar-axes.json');
const REGI = new Map();
(function walk(o) {
  if (Array.isArray(o)) return o.forEach(walk);
  if (!o || typeof o !== 'object') return;
  if (typeof o.id === 'string' && o.label_ja && !REGI.has(o.id)) REGI.set(o.id, o);
  for (const k of Object.keys(o)) if (k !== 'detection') walk(o[k]);
})(REG.categories);
/* 仕様 §5 の対応表（データとは別に、仕様の文面から書き起こしたもの） */
const SPEC_POINT = (id) => {
  if (['genitive.subjective', 'genitive.objective', 'genitive.plenary'].includes(id)) return 'genitive';
  if (id === 'verb.purpose_clause') return 'hina';
  if (id === 'participle.genitive_absolute' || /^participle\.adverbial_(attendant|manner|purpose_result|conditional|concessive|temporal|causal|means)$/.test(id)) return 'participle';
  if (id.startsWith('infinitive.')) return 'infinitive';
  if (id.startsWith('dative.')) return 'dative';
  if (/^verb\.(historical_present|imperfect_ingressive|imperative_customary|perfect_extensive|perfect_intensive|present_progressive|present_customary|imperfect_progressive|imperative_constative|imperative_ingressive)$/.test(id)) return 'tense';
  return null;
};

(() => {
  /* ───── A ───── */
  const run = (args) => { try { return execFileSync('node', [path.join(ROOT, 'scripts/build-grammar-axes.cjs'), ...args], { encoding: 'utf8' }); } catch (e) { return String(e.stdout || e.message); } };
  const chk = run(['--check']);
  check('A grammar-axes.json は再生成と一致し、軸テキストは正本と一字一句一致（--check）', chk.startsWith('PASS'), chk.trim());
  const st = run(['--selftest']);
  check('A 生成スクリプトの自己テスト（--selftest）', /PASS selftest/.test(st), st.trim().split('\n').pop());
  check('A 判断ポイントのキーは genitive／hina／participle／infinitive／dative／tense', AXES.points.map((p) => p.key).join(',') === 'genitive,hina,participle,infinitive,dative,tense', AXES.points.map((p) => p.key).join(','));
  {
    const ids = [...REGI.keys()];
    const bad = ids.filter((id) => { const k = (AXES.types[id] || Object.entries(AXES.prefixes).find(([p]) => id.startsWith(p))?.[1] || null); return k !== SPEC_POINT(id); });
    check('A 対応表（データ）が仕様 §5 とレジストリの全型で一致（conjunction.subordinating_purpose・所有属格・大完了は対象外）', !bad.length, bad.join(',') || `型 ${ids.length} 件で一致`);
  }

  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})();
