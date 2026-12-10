#!/usr/bin/env node
/*
 * export-ntsdb.cjs — NTSDB data-repo exporter.
 *
 * Reads the published NTSDB data from this repo (public/assets/data/igsd/)
 * READ-ONLY and writes a versioned, rights-filtered export into the data
 * repo working directory (default: ~/workspace/bible-app/ntsdb).
 *
 * The filter config lives in scripts/ntsdb-export-manifest.json and doubles
 * as the rights filter: which layers ship, which fields are excluded, and
 * which residue scans must pass. Validation runs on a staging copy; if any
 * check fails, nothing is written to the output directory.
 *
 * Output is deterministic (same input bytes -> same output bytes) for every
 * file except export.json, which carries the export timestamp.
 *
 * Usage:
 *   node scripts/export-ntsdb.cjs [--out DIR] [--repo-root DIR]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

function parseArgs(argv) {
  const args = { out: path.join(os.homedir(), 'workspace/bible-app/ntsdb'), repoRoot: path.resolve(__dirname, '..') };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--out') args.out = path.resolve(argv[++i]);
    else if (argv[i] === '--repo-root') args.repoRoot = path.resolve(argv[++i]);
    else if (argv[i] === '--source-commit') args.sourceCommit = argv[++i];
    else if (argv[i] === '--source-branch') args.sourceBranch = argv[++i];
    else throw new Error('unknown argument: ' + argv[i]);
  }
  return args;
}

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

function stableJson(obj) {
  return JSON.stringify(obj, null, 2) + '\n';
}

function fail(msg) {
  throw new Error('VALIDATION FAILED: ' + msg);
}

function main() {
  const args = parseArgs(process.argv);
  const repoRoot = args.repoRoot;
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'ntsdb-export-manifest.json'), 'utf8'));
  const dataDir = path.join(repoRoot, config.source.dataDir);

  // ---- collect input files and hash them (before) ----
  const indexPath = path.join(dataDir, 'index.json');
  const senseMapPath = path.join(dataDir, 'sense-map.json');
  const reversePaths = config.include.reverse.map((f) => path.join(dataDir, f));
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));

  const layerOf = (entry) => (entry && Object.prototype.hasOwnProperty.call(entry, 'collation') ? 'extended' : 'core');
  const strongLayer = new Map();
  for (const e of index) strongLayer.set(e.strong, layerOf(e));
  for (const e of index) for (const s of e.strongs || []) if (!strongLayer.has(s)) strongLayer.set(s, layerOf(e));
  const coreEntries = index.filter((e) => layerOf(e) === 'core');
  const coreStrongs = new Set();
  for (const e of coreEntries) { coreStrongs.add(e.strong); for (const s of e.strongs || []) coreStrongs.add(s); }
  const lemmaPaths = coreEntries.map((e) => path.join(dataDir, 'lemmas', e.strong + '.json'));
  const extEntries = index.filter((e) => layerOf(e) === 'extended');
  const extStrongs = new Set();
  for (const e of extEntries) { extStrongs.add(e.strong); for (const s of e.strongs || []) extStrongs.add(s); }
  const extLemmaPaths = extEntries.map((e) => path.join(dataDir, 'lemmas', e.strong + '.json'));
  const properNounsPath = path.join(repoRoot, config.source.properNounsFile);
  const properNouns = JSON.parse(fs.readFileSync(properNounsPath, 'utf8'));
  const properNounEntries = Object.keys(properNouns.entries || {}).length;
  const dividedPath = path.join(dataDir, 'divided.json');
  const divided = JSON.parse(fs.readFileSync(dividedPath, 'utf8'));
  const dividedEntries = (divided.entries || []).length;
  const dividedTokens = Object.keys(divided.byGi || {}).length;

  const inputFiles = [indexPath, senseMapPath, ...reversePaths, ...lemmaPaths, ...extLemmaPaths, properNounsPath, dividedPath];
  const hashBefore = {};
  for (const p of inputFiles) hashBefore[p] = sha256File(p);

  // ---- count checks against the manifest expectations ----
  const exp = config.layers.core.expected;
  const coreSenseCount = coreEntries.reduce((n, e) => n + (e.senses || []).length, 0);
  if (coreEntries.length !== exp.lemmas) fail(`core lemma count ${coreEntries.length} != expected ${exp.lemmas}`);
  if (coreSenseCount !== exp.senses) fail(`core sense count ${coreSenseCount} != expected ${exp.senses}`);
  const expExt = config.layers.extended.expected;
  const extSenseCount = extEntries.reduce((n, e) => n + (e.senses || []).length, 0);
  if (extEntries.length !== expExt.lemmas) fail(`extended lemma count ${extEntries.length} != expected ${expExt.lemmas}`);
  if (extSenseCount !== expExt.senses) fail(`extended sense count ${extSenseCount} != expected ${expExt.senses}`);

  // ---- build the filtered sense-map (from the published sense-map.json) ----
  const senseMap = JSON.parse(fs.readFileSync(senseMapPath, 'utf8'));
  const coreSenseMap = {};
  for (const key of Object.keys(senseMap).sort()) {
    const strong = String(senseMap[key]).split(':')[0];
    if (strongLayer.get(strong) === 'core') coreSenseMap[key] = senseMap[key];
  }
  const coreSenseMapCount = Object.keys(coreSenseMap).length;

  // Cross-check: lemma-file assignments must agree with the sense-map.
  // Since 0.5.0 a lemma file has two kinds of assignment (see the 0.5.0 CHANGELOG entry):
  //   assignments       {token: senseId}               single decisions -> sense-map "<Strong>:<id>"
  //   multi_assignments {token: {senses: [...], by}}   candidate sets   -> sense-map "<Strong>:<id1>|<id2>" (ids ascending)
  // The two never share a token. Both are cross-checked, and the breakdown is recorded in export.json.
  const assignmentBreakdown = () => ({ single: 0, multi: 0, multiBy: {}, total: 0 });
  const lemmaAssignmentEntries = (lemma, label) => {
    const out = [];
    const single = lemma.assignments || {};
    for (const [tok, sid] of Object.entries(single)) out.push([tok, String(sid), null]);
    for (const [tok, m] of Object.entries(lemma.multi_assignments || {})) {
      if (Object.prototype.hasOwnProperty.call(single, tok)) fail(`${label}: token ${tok} is in both assignments and multi_assignments`);
      const ids = (m && Array.isArray(m.senses) ? m.senses : []).map(String);
      if (ids.length < 2 || new Set(ids).size !== ids.length) fail(`${label}: multi_assignments ${tok} must list two or more distinct senses`);
      if (!m.by) fail(`${label}: multi_assignments ${tok} has no 'by' tag`);
      out.push([tok, ids.sort((a, b) => Number(a) - Number(b)).join('|'), m.by]);
    }
    return out;
  };
  const tally = (b, by) => {
    b.total++;
    if (by === null) b.single++;
    else { b.multi++; b.multiBy[by] = (b.multiBy[by] || 0) + 1; }
  };
  let lemmaAssignCount = 0;
  const coreBreakdown = assignmentBreakdown();
  const lemmaTokens = new Set();
  for (const e of coreEntries) {
    const lemma = JSON.parse(fs.readFileSync(path.join(dataDir, 'lemmas', e.strong + '.json'), 'utf8'));
    for (const [tok, sid, by] of lemmaAssignmentEntries(lemma, e.strong)) {
      lemmaAssignCount++;
      tally(coreBreakdown, by);
      lemmaTokens.add(tok);
      const expect = e.strong + ':' + sid;
      if (coreSenseMap[tok] !== expect) fail(`assignment mismatch at ${tok}: lemma file ${expect} vs sense-map ${coreSenseMap[tok]}`);
    }
  }
  // tokens present in the published sense-map but not in any core lemma file
  // (known: 3 alias-strong tokens, recorded in export.json)
  const senseMapOnly = Object.keys(coreSenseMap).filter((tok) => !lemmaTokens.has(tok)).map((tok) => tok + '=' + coreSenseMap[tok]);

  // ---- extended layer: filtered sense-map + the same cross-check ----
  const extSenseMap = {};
  for (const key of Object.keys(senseMap).sort()) {
    const strong = String(senseMap[key]).split(':')[0];
    if (strongLayer.get(strong) === 'extended') extSenseMap[key] = senseMap[key];
  }
  const extSenseMapCount = Object.keys(extSenseMap).length;
  let extAssignCount = 0;
  const extBreakdown = assignmentBreakdown();
  const extLemmaTokens = new Set();
  const extLemmaFileOnly = [];
  for (const e of extEntries) {
    const lemma = JSON.parse(fs.readFileSync(path.join(dataDir, 'lemmas', e.strong + '.json'), 'utf8'));
    for (const [tok, sid, by] of lemmaAssignmentEntries(lemma, e.strong)) {
      extAssignCount++;
      tally(extBreakdown, by);
      extLemmaTokens.add(tok);
      const expect = e.strong + ':' + sid;
      if (extSenseMap[tok] === undefined) extLemmaFileOnly.push(tok + '=' + expect);
      else if (extSenseMap[tok] !== expect) fail(`extended assignment mismatch at ${tok}: lemma file ${expect} vs sense-map ${extSenseMap[tok]}`);
    }
  }
  const extSenseMapOnly = Object.keys(extSenseMap).filter((tok) => !extLemmaTokens.has(tok)).map((tok) => tok + '=' + extSenseMap[tok]);

  // The assignment breakdown must account for every assignment: single + multi = total, the per-tag
  // counts sum to multi, and the sense-map's candidate-set values ('|') match the multi count.
  for (const [label, b, map] of [['core', coreBreakdown, coreSenseMap], ['extended', extBreakdown, extSenseMap]]) {
    const byTag = Object.values(b.multiBy).reduce((n, x) => n + x, 0);
    if (b.single + b.multi !== b.total || byTag !== b.multi) fail(`${label} assignment breakdown does not add up: ${JSON.stringify(b)}`);
  }
  const multiInMap = (map, tokens) => Object.keys(map).filter((tok) => tokens.has(tok) && String(map[tok]).includes('|')).length;
  if (multiInMap(coreSenseMap, lemmaTokens) !== coreBreakdown.multi) fail('core multi-assignment count differs between lemma files and sense-map');
  if (multiInMap(extSenseMap, extLemmaTokens) !== extBreakdown.multi) fail('extended multi-assignment count differs between lemma files and sense-map');
  const sortTags = (b) => Object.assign(b, { multiBy: Object.fromEntries(Object.keys(b.multiBy).sort().map((k) => [k, b.multiBy[k]])) });
  sortTags(coreBreakdown);
  sortTags(extBreakdown);

  // ---- staging ----
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'ntsdb-export-'));
  const write = (rel, content) => {
    const p = path.join(staging, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  };
  const copyVerbatim = (src, rel) => {
    const p = path.join(staging, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.copyFileSync(src, p);
  };

  // core layer
  write('core/index.json', stableJson(coreEntries));
  for (const e of coreEntries) copyVerbatim(path.join(dataDir, 'lemmas', e.strong + '.json'), path.join('core/lemmas', e.strong + '.json'));
  write('core/sense-map.json', stableJson(coreSenseMap));
  // reverse (exported as-is; scope note lives in the manifest)
  for (const f of config.include.reverse) copyVerbatim(path.join(dataDir, f), path.join('reverse', f));
  // extended layer
  write('extended/index.json', stableJson(extEntries));
  for (const e of extEntries) copyVerbatim(path.join(dataDir, 'lemmas', e.strong + '.json'), path.join('extended/lemmas', e.strong + '.json'));
  write('extended/sense-map.json', stableJson(extSenseMap));
  write('extended/README.md', EXTENDED_README);
  // proper nouns (the published identification set, verbatim)
  copyVerbatim(properNounsPath, 'proper-nouns/identifications.json');
  write('proper-nouns/README.md', PROPER_NOUNS_README);
  // divided occurrences (rival readings + reasons, verbatim)
  copyVerbatim(dividedPath, 'divided/divided.json');
  write('divided/README.md', DIVIDED_README);
  // skeleton
  write('README.md', README_MD);
  write('LICENSE', LICENSE_TEXT);
  write('CHANGELOG.md', CHANGELOG_MD);
  write('VERSION', config.releaseVersion + '\n');
  write('versions.json', JSON.stringify({
    snapshot: config.releaseVersion,
    edition: '2026年版',
    languages: config.languageVersions,
    note: 'Per-language text versions. Japanese is the author’s checked text (1.0.1); the other languages are pre-native-check drafts and move to 1.0.0 when their native-speaker checks complete.',
  }, null, 2) + '\n');
  write('provenance/SOURCES.md', SOURCES_MD);
  const appliedManifest = {
    configVersion: config.configVersion,
    scriptVersion: config.scriptVersion,
    releaseVersion: config.releaseVersion,
    languageVersions: config.languageVersions,
    source: config.source,
    layersExported: {
      core: { lemmas: coreEntries.length, senses: coreSenseCount, senseMapEntries: coreSenseMapCount },
      extended: { lemmas: extEntries.length, senses: extSenseCount, senseMapEntries: extSenseMapCount },
    },
    reverseExported: config.include.reverse,
    reverseScopeNote: config.include.reverseScopeNote,
    properNounsExported: true,
    properNounsNote: config.include.properNounsNote,
    dividedExported: true,
    dividedEntries,
    dividedTokens,
    dividedNote: config.include.dividedNote,
    excludeFields: config.excludeFields,
    excludedMaterial: config.excludedMaterial,
  };
  write('provenance/manifest.json', stableJson(appliedManifest));

  // ---- validation on the staging copy ----
  // 1. recount exported core
  const outIndex = JSON.parse(fs.readFileSync(path.join(staging, 'core/index.json'), 'utf8'));
  if (outIndex.length !== exp.lemmas) fail('exported core index recount mismatch');
  if (outIndex.reduce((n, e) => n + (e.senses || []).length, 0) !== exp.senses) fail('exported core sense recount mismatch');
  const outMap = JSON.parse(fs.readFileSync(path.join(staging, 'core/sense-map.json'), 'utf8'));
  if (Object.keys(outMap).length !== coreSenseMapCount) fail('exported sense-map recount mismatch');
  const exportedLemmaFiles = fs.readdirSync(path.join(staging, 'core/lemmas')).filter((f) => f.endsWith('.json'));
  if (exportedLemmaFiles.length !== exp.lemmas) fail('exported lemma file count mismatch');
  const outExtIndex = JSON.parse(fs.readFileSync(path.join(staging, 'extended/index.json'), 'utf8'));
  if (outExtIndex.length !== expExt.lemmas) fail('exported extended index recount mismatch');
  if (outExtIndex.reduce((n, e) => n + (e.senses || []).length, 0) !== expExt.senses) fail('exported extended sense recount mismatch');
  const outExtMap = JSON.parse(fs.readFileSync(path.join(staging, 'extended/sense-map.json'), 'utf8'));
  if (Object.keys(outExtMap).length !== extSenseMapCount) fail('exported extended sense-map recount mismatch');
  const exportedExtFiles = fs.readdirSync(path.join(staging, 'extended/lemmas')).filter((f) => f.endsWith('.json'));
  if (exportedExtFiles.length !== expExt.lemmas) fail('exported extended lemma file count mismatch');
  const outProper = JSON.parse(fs.readFileSync(path.join(staging, 'proper-nouns/identifications.json'), 'utf8'));
  if (Object.keys(outProper.entries || {}).length !== properNounEntries) fail('exported proper-nouns recount mismatch');
  const outDivided = JSON.parse(fs.readFileSync(path.join(staging, 'divided/divided.json'), 'utf8'));
  if ((outDivided.entries || []).length !== dividedEntries) fail('exported divided recount mismatch');
  if (Object.keys(outDivided.byGi || {}).length !== dividedTokens) fail('exported divided token recount mismatch');

  // 2. excluded-field residue scan (walk every exported JSON)
  const forbiddenFields = new Set((config.residueScan.forbiddenFieldNames || []).map((s) => s.toLowerCase()));
  const fieldHits = [];
  const walk = (node, trail) => {
    if (Array.isArray(node)) node.forEach((v, i) => walk(v, trail + '[' + i + ']'));
    else if (node && typeof node === 'object') {
      for (const k of Object.keys(node)) {
        if (forbiddenFields.has(k.toLowerCase())) fieldHits.push(trail + '.' + k);
        walk(node[k], trail + '.' + k);
      }
    }
  };
  const jsonFiles = [];
  const collect = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) collect(p);
      else if (name.endsWith('.json')) jsonFiles.push(p);
    }
  };
  collect(staging);
  for (const p of jsonFiles) {
    if (p.endsWith('provenance/manifest.json') || p.endsWith('export.json')) continue;
    walk(JSON.parse(fs.readFileSync(p, 'utf8')), path.relative(staging, p));
  }
  if (fieldHits.length) fail('forbidden fields present in export: ' + fieldHits.slice(0, 10).join(', '));

  // 3. third-party text residue scan over the exported DATA payload only
  // (core/ and reverse/). Provenance documents legitimately *name* the
  // third-party sources when explaining what was withheld, so they are
  // out of scope for this scan; the field-name scan above still covers
  // every exported JSON file.
  const forbiddenStrings = config.residueScan.forbiddenStrings || [];
  const stringHits = [];
  const infoCounts = {};
  const scanText = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) { scanText(p); continue; }
      const text = fs.readFileSync(p, 'utf8');
      for (const s of forbiddenStrings) if (text.includes(s)) stringHits.push(path.relative(staging, p) + ' contains ' + s);
      for (const s of config.residueScan.informationalStrings || []) {
        const n = text.split(s).length - 1;
        if (n) infoCounts[s] = (infoCounts[s] || 0) + n;
      }
    }
  };
  for (const layerDir of ['core', 'reverse']) scanText(path.join(staging, layerDir));
  // extended/ and proper-nouns/: the scan covers the data payload (JSON).
  // Their README files are documentation that legitimately names the
  // sources in the attribution, like the provenance documents.
  const scanJson = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) { scanJson(p); continue; }
      if (!name.endsWith('.json')) continue;
      const text = fs.readFileSync(p, 'utf8');
      for (const s of forbiddenStrings) if (text.includes(s)) stringHits.push(path.relative(staging, p) + ' contains ' + s);
      for (const s of config.residueScan.informationalStrings || []) {
        const n = text.split(s).length - 1;
        if (n) infoCounts[s] = (infoCounts[s] || 0) + n;
      }
    }
  };
  scanJson(path.join(staging, 'extended'));
  scanJson(path.join(staging, 'proper-nouns'));
  if (stringHits.length) fail('forbidden third-party markers present: ' + stringHits.slice(0, 10).join('; '));

  // ---- publish staging into the output directory ----
  const managed = ['core', 'reverse', 'extended', 'proper-nouns', 'divided', 'provenance', 'README.md', 'LICENSE', 'CHANGELOG.md', 'VERSION', 'versions.json'];
  fs.mkdirSync(args.out, { recursive: true });
  for (const rel of managed) {
    const src = path.join(staging, rel);
    const dst = path.join(args.out, rel);
    fs.rmSync(dst, { recursive: true, force: true });
    if (fs.statSync(src).isDirectory()) fs.cpSync(src, dst, { recursive: true });
    else fs.copyFileSync(src, dst);
  }

  // ---- export.json (the only file carrying a timestamp) ----
  let sourceCommit = args.sourceCommit || null, sourceBranch = args.sourceBranch || null, sourceDirty = null;
  try {
    sourceCommit = execFileSync('git', ['-C', repoRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    sourceBranch = execFileSync('git', ['-C', repoRoot, 'branch', '--show-current'], { encoding: 'utf8' }).trim();
    sourceDirty = execFileSync('git', ['-C', repoRoot, 'status', '--porcelain', '--', config.source.dataDir], { encoding: 'utf8' }).trim().length > 0;
  } catch (_) { /* git metadata unavailable; fields stay null */ }
  const exportRecord = {
    version: config.releaseVersion,
    languageVersions: config.languageVersions,
    exportedAt: new Date().toISOString(),
    exporter: { script: 'scripts/export-ntsdb-data.cjs', scriptVersion: config.scriptVersion, configVersion: config.configVersion },
    source: { repo: config.source.repo, commit: sourceCommit, branch: sourceBranch, dataDir: config.source.dataDir, workingTreeDirty: sourceDirty },
    layers: {
      core: { lemmas: coreEntries.length, senses: coreSenseCount, senseMapEntries: coreSenseMapCount, lemmaFileAssignments: lemmaAssignCount, assignmentBreakdown: coreBreakdown, senseMapOnlyTokens: senseMapOnly },
      extended: { exported: true, lemmas: extEntries.length, senses: extSenseCount, senseMapEntries: extSenseMapCount, lemmaFileAssignments: extAssignCount, assignmentBreakdown: extBreakdown, senseMapOnlyTokens: extSenseMapOnly, lemmaFileOnlyTokens: extLemmaFileOnly },
      assignments: {
        total: coreBreakdown.total + extBreakdown.total,
        single: coreBreakdown.single + extBreakdown.single,
        multi: coreBreakdown.multi + extBreakdown.multi,
        note: 'single = assignments (one sense); multi = multi_assignments (a candidate set of senses, not a settled sense). The two never share a token.',
      },
      reverse: { files: config.include.reverse, scope: 'all 4,800 lemmas (generated from the full index)' },
      properNouns: { exported: true, entries: properNounEntries, file: 'proper-nouns/identifications.json' },
      divided: { exported: true, entries: dividedEntries, tokens: dividedTokens, file: 'divided/divided.json' },
    },
    validation: {
      coreCountsMatch: true,
      forbiddenFieldHits: 0,
      forbiddenStringHits: 0,
      informationalStringCounts: infoCounts,
      informationalNote: "Bare 'LXX' occurrences are the project's own Japanese prose inside idiom glosses (e.g. 'LXX由来のヘブライ的文体'); no LXX-derived data or text is exported.",
    },
  };
  fs.writeFileSync(path.join(args.out, 'export.json'), stableJson(exportRecord));

  // ---- verify inputs unchanged ----
  const changed = inputFiles.filter((p) => sha256File(p) !== hashBefore[p]);
  if (changed.length) fail('input files changed during export: ' + changed.join(', '));

  fs.rmSync(staging, { recursive: true, force: true });
  console.log(JSON.stringify({ ok: true, out: args.out, version: config.releaseVersion, core: exportRecord.layers.core, inputsUnchanged: true }, null, 2));
}

const README_MD = `# ntsdb — NTSDB data repository

Versioned data exports of **NTSDB (New Testament Sense Database)**, the
sense dictionary built by the moreSkosh project. This repository holds the
data only; the working master is the app repository
(\`uo-no/moreskosh\`), and every release here is produced from it by an
export script. **Do not edit this repository directly** — corrections are
made on the app side and arrive with the next export.

## What the data is

For each Greek headword (lemma) of the New Testament, NTSDB records a set
of senses (definitions in Japanese, English, Spanish and Swedish) and an
assignment for every occurrence (token) of that word in the New
Testament. Most occurrences are assigned exactly one sense
(\`assignments\`); since v0.5.0, an occurrence that the evidence does not
settle on one sense is recorded with its set of candidate senses instead
(\`multi_assignments\`; in sense-map.json the value is
\`"<Strong>:<id1>|<id2>"\`). A candidate set is not a settled sense. Each
single assignment also records how it was decided (\`assignment_sources\`). Token IDs refer to the SBLGNT-based tokenisation
used by moreSkosh; no base text is included in this repository.

## Layers

| Folder | Contents | Status |
| --- | --- | --- |
| \`core/\` | Rights layer A: the 482 core lemmas (NT frequency ≥ 26) — index, per-lemma files, and the token→sense map for those lemmas | exported |
| \`extended/\` | Rights layer B: the 4,318 low-frequency lemmas | **exported** (see \`extended/README.md\`) |
| \`reverse/\` | Reverse dictionaries (JA/EN/ES/SV): meaning → headword. Generated from the full index (all 4,800 lemmas) | exported |
| \`proper-nouns/\` | Proper-noun identification data: who/what each name refers to, with Japanese rendering variants | exported (see \`proper-nouns/README.md\`) |
| \`divided/\` | Occurrences whose reading genuinely divides: the rival readings and the reason for the assignment, for 61 senses / 88 tokens (Japanese) | exported (see \`divided/README.md\`) |
| \`provenance/\` | \`SOURCES.md\` (sources and rights per layer) and \`manifest.json\` (the export filter that produced this release, in machine-readable form) | — |

## Versions

- The current version is in \`VERSION\` and in \`export.json\`, which also
  records the app-repo commit this release was exported from, the export
  date, and the per-layer counts.
- Version numbers are \`v<major>.<minor>.<patch>\`: major = format or
  layer-structure change, minor = added data or widened coverage,
  patch = corrections.
- Cite a release by its version number (and git tag, where present) plus
  the counts in \`export.json\`.

## Feedback

If you find an error, please report it with the headword, the sense
number, and the verse reference. Fixes are made in the app repository and
shipped in the next export; the change is recorded in \`CHANGELOG.md\`.

## Licence

See \`LICENSE\` (terms decided 2026-12-01). In brief: non-commercial
use is free with attribution, redistribution is permitted with
attribution, and commercial use requires prior consultation.

## Contact

moreSkosh (the project name used for all public contact).
`;

const LICENSE_TEXT = `NTSDB データ利用条件
Terms of Use for the NTSDB Data

====================================================================
日本語（正文）
====================================================================

本データは、moreSkosh が作成する NTSDB (New Testament Sense
Database) の書き出しデータです。2026-12-01 に決定し、2026-12-04
に改訂した。データの外部提供がまだ行われていないため、この改訂
は v0.4.0 を含む現行の版に適用する。暫定の条件ではありません。
本条件の日本語文を正文とし、英語文は参考訳です。

1. 非商用利用（帰属表示を条件に可）
   研究・教育・個人の学び、翻訳・説教の準備、語義のチェック作業
   など、商用でない利用は、帰属表示（第2項）を条件に自由にでき
   ます。事前の連絡は不要です。

2. 帰属表示
   本データを利用・引用・再配布する際は、出所として次の表示を
   明示してください。
       NTSDB (New Testament Sense Database), moreSkosh
   特定の版を利用する場合は、版番号（VERSION ファイルおよび
   export.json に記載）も併記してください。

3. 再配布（出典明記で可）
   本データの全部または一部を再配布できます。再配布の際は、
   (a) 第2項の帰属表示と出所の明記、(b) 本条件の全文の同梱、
   を条件とします。再配布を受けた者にも本条件が適用されます
   （商用利用については第4項のとおり）。

4. 商用利用（事前相談）
   販売、商用製品・サービスへの組み込み、有料での配布など、
   商用利用をする場合は、事前にプロジェクト（moreSkosh）へ
   相談し、許諾を得てください。

5. 翻訳文の生成への利用（不可）
   本データを、聖書の翻訳文を生成する目的で利用することは
   できません。機械翻訳、生成 AI、その他の自動生成の手段を
   問いません。学習用データとしての利用、生成の過程への入力
   としての利用も含みます。第1項の「翻訳の準備」は、人が翻訳
   作業のために本データを参照することを指し、翻訳文の生成
   そのものは含みません。

6. 含まれない素材についての注意
   本データには、別条件の素材（LXX 由来の素材など）は含まれて
   いません。将来の版で別条件の層を含める場合は、その層の
   フォルダ内に個別の条件ファイル（例：LICENSE.extended）を
   置き、CHANGELOG に明記します。その層については、個別条件が
   本条件に優先します。

7. 版と条件の固定
   各版のデータには、その版に同梱された本条件が適用されます。
   条件が後に改訂されても、既に受け取った版の条件は変わりま
   せん。

8. 無保証
   本データは現状のまま提供されます。内容の正確さには努めて
   いますが、本データの利用によって生じた結果について、
   プロジェクトは責任を負いません。

連絡先：moreSkosh

====================================================================
English (translation for reference; the Japanese text governs)
====================================================================

These data are an export of NTSDB (New Testament Sense Database),
created by moreSkosh. These terms were decided on 2026-12-01 and
revised on 2026-12-04. As the data has not yet been provided
externally, this revision applies to the current releases,
including v0.4.0. They are not provisional. The Japanese text
above is the authoritative version; this English text is a
translation for reference.

1. Non-commercial use (permitted, with attribution)
   Non-commercial use — research, education, personal study,
   preparation for translation or preaching, sense-checking work,
   and the like — is freely permitted, provided the attribution in
   section 2 is given. No prior notice is required.

2. Attribution
   When you use, cite, or redistribute this data, credit the
   source in the following form:
       NTSDB (New Testament Sense Database), moreSkosh
   If you use a specific release, give its version number as well
   (recorded in the VERSION file and in export.json).

3. Redistribution (permitted, with attribution)
   You may redistribute this data, in whole or in part. Any
   redistribution must (a) carry the attribution and source credit
   of section 2 and (b) include the full text of these terms.
   These terms also apply to anyone who receives a redistribution
   (for commercial use, see section 4).

4. Commercial use (prior consultation)
   Commercial use — sale, incorporation into a commercial product
   or service, distribution for a fee, and the like — requires
   prior consultation with, and permission from, the project
   (moreSkosh).

5. No use for generating translation texts
   You may not use this data for the purpose of generating a
   Bible translation text, whether by machine translation,
   generative AI, or any other automated means. This includes
   use as training data and use as input to a generation
   process. The "preparation for translation" in section 1
   means a person consulting this data in the course of
   translation work; it does not include generating the
   translation text itself.

6. Materials not included
   This data does not contain material under separate terms (such
   as LXX-derived material). If a future release includes a layer
   under separate terms, that layer's folder will carry its own
   terms file (e.g. LICENSE.extended) and the CHANGELOG will say
   so; for that layer, the separate terms take precedence over
   these terms.

7. Terms fixed per release
   The terms shipped with a release govern that release. Later
   revisions of these terms do not change the terms of a release
   already received.

8. No warranty
   This data is provided as is. While care is taken with its
   accuracy, the project accepts no responsibility for results
   arising from its use.

Contact: moreSkosh
`;

const CHANGELOG_MD = `# Changelog

## 0.5.0 — assignment sources and multiple (candidate-set) assignments

A format addition to the lemma files and the sense maps. Headwords
(4,800), senses (7,062) and the text of every sense are unchanged;
the per-language versions in versions.json stay as they were.

- \`assignment_sources\` (NEW): for each single assignment, a tag
  recording how it was decided (\`cite:N\`, \`gloss\`, \`ln\`, \`sdgnt\`,
  \`single\`, \`ln-sense\`, \`ln-role\`, \`single-sense\`, \`multi\`).
- \`multi_assignments\` (NEW): an occurrence that the evidence does not
  settle on one sense is recorded with its set of candidate senses,
  \`{token: {senses: [...], by: tag, ...}}\`, instead of a single sense.
  Tags: \`multi\`, \`multi-div\`, \`multi-conflict\` (keeps \`rule_sense\`,
  \`rule_by\` and \`current\`), \`multi-lemma\`, \`multi-inventory\` (keeps
  \`class\` A1/NONE and, where present, \`attested\` / \`thin\`). A
  candidate set is not a settled sense.
- \`assignments\` now holds the single decisions only. The two never
  share a token, and together they cover exactly the tokens assigned
  before (97,165; none added, none lost).
- sense-map.json: a candidate-set token has the value
  \`"<Strong>:<id1>|<id2>"\` (ids ascending, separated by \`|\`); single
  tokens are unchanged.
- index.json: a sense's \`count\` now shares out each candidate-set
  token equally among its candidates (1/k each), so a count can be
  fractional (rounded to four decimals; the counts of a headword still
  sum exactly to its \`total\`).
- Scope: only the 4,526 headwords with NT frequency 50 or less change;
  the 274 more frequent headwords are unchanged. In that band (26,010
  tokens): single 20,668; multiple 5,342 (multi 974, multi-div 2,501,
  multi-conflict 803, multi-lemma 571, multi-inventory 493); undecided 0.
- Assignments overall (export.json \`layers.assignments\`): 97,165 =
  single 91,823 + multiple 5,342 (core 76,107 + 2,509; extended
  15,716 + 2,833).
- No single assignment changes its value. 229 tokens have a candidate
  set that does not include their former sense; 56 tokens whose single
  decision disagreed with the former value are kept as \`multi-conflict\`
  with both senses as candidates (each carries a note in the data).
- divided/: two senses (G1024 sense 3, G1907 sense 3) are no longer
  listed, because at their places the former sense is no longer among
  the candidates; 61 senses / 88 tokens remain. See
  \`_meta.droppedByMulti\` in divided.json.
- export.json records the assignment breakdown per layer
  (\`assignmentBreakdown\`) and in total (\`layers.assignments\`).

## License revision — 2026-12-04

The terms of use (LICENSE) were revised on 2026-12-04. A new section 5
prohibits use of the data for generating Bible translation texts,
whether by machine translation, generative AI, or any other automated
means, including use as training data and use as input to a generation
process; the sections after it were renumbered. As the data has not
yet been provided externally, this revision applies to the current
releases, including v0.4.0.

## 0.4.0 — the 2026 edition (Japanese wording revision)

A revision of the Japanese wording across the whole snapshot. The
structure, the headwords (4,800) and the assignments (97,165) are
unchanged. Japanese rises to 1.0.1; the other languages stay at 0.4.0.

- The project's writing rules were applied to every sense: each
  definition opens from its label's rendering and continues with its
  qualification; definition style follows the part of speech; labels
  use ・ for parallel renderings and reserve ／ for choices on the
  Greek side (app PRs #1148–#1158).
- G1078 γένεσις: the former sense 3 was split in two — 「生まれつき」
  (JAS 1:23) and 「生の巡り」 (JAS 3:6) — bringing the sense total
  from 7,061 to 7,062 (app PR #1147).
- A readability packet reworded labels and definitions whose Japanese
  fell outside the Kougo-yaku wording standard (app PR #1146).

## 0.3.0 — the 2026 edition (pre-native-check)

The first fixed edition of NTSDB. From this release the data is cited by
edition: this snapshot is the 2026 edition (2026年版); the live app keeps
evolving, and later substantive revisions within the edition are struck
as numbered revisions of it.

The version number stays in the 0.x line: the native-speaker checks
for the other languages (English, Spanish, Swedish) are not yet done;
those texts are still drafts. The Japanese is the author’s own text,
checked by him throughout. Version 1.0.0 will mark the point where
the remaining checks are complete. Language versions are tracked
per language in versions.json: Japanese is already 1.0.0.

- divided/: NEW — the divided-occurrence data (63 senses, 91 tokens):
  where the reading genuinely divides, the rival readings and the
  Japanese reason for the assignment (app PRs #1127, #1129).
- Unassigned tokens are now zero. The 73 sense-map leaks were closed
  (app PR #1125), and the Strong numbering for νεφέλη / ὁμίχλη was
  aligned to the standard: νεφέλη is G3507 with a new 3-sense entry,
  ὁμίχλη moved to G3658, and ἀπασπάζομαι was created as G575+782
  (app PR #1126). Headwords are now 4,800; assignments 97,165.
- Sixteen Japanese sense labels were aligned to the wording the
  Japanese New Testament (Kougo-yaku) itself uses (app PR #1132).
- The reading-side lemmaId for 2PE 2:17 now matches its Strong number
  (G3658), and lexicon-lite counts νεφέλη at 25 (app PR #1135).
- The stance of the database is stated on the app’s making-of page:
  an assignment is this database’s judgment and does not replace the
  reader’s; where a reading divides, the rivals and the reason are
  shown (app PR #1130).

## 0.2.3 — two Japanese sense texts revised (deferred pair decisions)

- core/: the two deferred pairs from the similar-sense review were
  decided on 2026-12-01 and applied in the app by PR #1104: G1391
  sense 4 definition gains a note on the singular variant reading at
  JUD 1:8, and G1722 sense 7's label is rewritten in meaning-first
  form. Assignments, sense counts and the other languages are
  unchanged.

## 0.2.2 — five Japanese sense texts revised

- core/: five Japanese sense texts revised after the similar-sense pair
  review (all 118 label-similar pairs judged on 2026-12-01; applied in
  the app by PR #1103): G1492 sense 2 label, G2776 sense 3 label and
  definition, G3498 sense 2 label and definition, G599 sense 2 label,
  G5043 sense 2 label. Assignments, sense counts and the other
  languages are unchanged.

## 0.2.1 — one sense-map assignment restored

- extended/sense-map.json gains one entry: n41007011012 = G2878:2
  (MRK 7:11). The assignment existed in the lemma file but had been
  missing from the app repository's sense-map.json since PR #1064
  (a regeneration that was never committed); fixed there by PR #1098
  and re-exported here. The two layers now partition the published
  sense map exactly at 78,614 + 18,478 = 97,092. No other data changed.

## 0.2.0 — extended layer and proper nouns added

- extended/: rights layer B — the 4,316 low-frequency lemmas (index,
  per-lemma files, token→sense map), added after the rights inventory
  concluded (2026-12-01) that the GLAUx share-alike condition does not
  reach these senses. Attribution to GLAUx is carried in
  provenance/SOURCES.md and extended/README.md; no separate terms file
  is needed for this layer.
- proper-nouns/: the finalised identification set (540 lemmas) as
  published in the app, including the Japanese rendering variants
  verified against modern translations (Shinkaiyaku 2017 / Shinkyodoyaku).
- core/ and reverse/ are unchanged in scope; their content is refreshed
  from the current app data. One correction: 3 tokens that v0.1.0 filed
  in core/sense-map.json under alias strongs (G2068, G3596, G4412)
  belong to extended-band entries and are now in extended/sense-map.json.
  The two layers now partition the published sense map exactly
  (78,614 + 18,477 = 97,091).

## 0.1.0 — initial trial export

- First export from uo-no/moreskosh (see export.json for the source
  commit and counts).
- core/: layer A — 482 core lemmas, 1,443 senses, and the token→sense
  assignments for those lemmas.
- reverse/: reverse dictionaries (JA/EN/ES/SV), generated from the full
  index.
- extended/ withheld pending the rights inventory; proper-nouns/ not yet
  exported.
`;

const EXTENDED_README = `# extended/ — rights layer B

The 4,318 low-frequency lemmas (NT frequency below the core band):
index.json (the index entries for this band), lemmas/ (one file per
headword, in the app's published format), and sense-map.json (the
token→sense assignments for this band's lemmas).

The senses in this band are the project's own work. Their attestation
basis was checked against corpora including GLAUx:

LXX・教父の裏づけ判定は GLAUx（Alek Keersmaekers, KU Leuven, CC BY-SA 4.0）のコーパスに基づく
(The LXX / Apostolic-Fathers attestation checks are based on the GLAUx
corpus by Alek Keersmaekers, KU Leuven, CC BY-SA 4.0.)

The project's rights inventory (2026-12-01) concluded that the GLAUx
share-alike condition does not reach these senses: only attestation
facts were taken from GLAUx, which has no sense divisions or
definitions of its own. This layer is therefore distributed under the
repository LICENSE, with the attribution above.
`;

const PROPER_NOUNS_README = `# proper-nouns/ — identification data

identifications.json is the finalised set of proper-noun
identifications as published in the moreSkosh app (all 540 proper-noun
lemmas; 539 with identifications, one excluded lemma with none).

For each name it records who or what the name refers to (split by
referent where one name covers several people or places), the
occurrence count and references per identification, and the Japanese
rendering variants (variants.ja) — the name forms verified against
published translations: the draft-era translations used when the
identifications were built, plus the modern Shinkaiyaku 2017 and
Shinkyodoyaku forms verified in December 2026 and merged into this
file. Which translation uses which form is not recorded in the
published data; the per-form sources are kept in the app repository.

The per-entry "status" field is an app-side pipeline label and carries
no meaning for users of this export.
`;

const DIVIDED_README = `# divided/ — occurrences whose reading divides

\`divided.json\` records the places where the reading of an occurrence
genuinely divides. NTSDB assigns a sense (or, since v0.5.0, a set of
candidate senses) to every occurrence; for these 61 senses (88 tokens) a
rival reading is a real possibility,
so the data carries the rivals openly, together with a short Japanese
reason for the assignment that was made.

Two kinds of entries:

- \`reading\`: the sense is fixed, but at this occurrence two concrete
  readings compete (for example ἱλαστήριον at ROM 3:25). The entry
  lists the candidate readings; the assigned one is the sense the
  token is filed under.
- \`sense\`: a rival *sense* of the same lemma could also be read at
  this occurrence; the entry names that sense, and the display works
  both ways (the rival sense's occurrence list marks the token too).

Places where only the referent or a nuance is open — not the reading
itself — are not listed here; the definitions say so in place. Places
divided by a textual variant are likewise not listed; the definitions
carry the variant note.

Keys: \`entries\` lists the divided senses; \`byGi\` maps the app’s
global token index to the verse ID, as in the published asset. The
reason texts are Japanese; the underlying sense data is one and the
same across all four languages.
`;

const SOURCES_MD = `# Sources and rights, per layer

This file summarises where each layer in this repository comes from and
the rights position as currently understood. The full record lives in
\`docs/DATA_LICENSE.md\` in the app repository (uo-no/moreskosh); this is
the public-facing summary for the exported layers.

| Layer | Content | Origin | Rights position |
| --- | --- | --- | --- |
| core/ (senses & definitions, JA/EN/ES/SV) | Sense divisions and definitions for the 482 core lemmas | Created by the project: programmatic collation of all NT occurrences, AI-assisted drafts, human determination. For the core 482 only, Abbott-Smith's (public domain) sense divisions were used as a starting hypothesis and re-tested against every occurrence | Project's own work |
| core/sense-map.json | Token→sense assignments for the core lemmas | The project's own determinations: one sense per occurrence, or (since v0.5.0) a set of candidate senses where one sense is not settled | Project's own work |
| reverse/ | Meaning→headword dictionaries | Generated mechanically from the published index | Derived from the project's own data |
| extended/ | Low-frequency band (4,316 lemmas) | Project's work, but collation involved GLAUx (CC BY-SA 4.0) | Included from v0.2.0 (see the attribution note below) |
| proper-nouns/ | Identifications and rendering variants | Project's work; variants verified against published translations | Included from v0.2.0 |

Attribution for the extended layer: LXX・教父の裏づけ判定は GLAUx（Alek Keersmaekers, KU Leuven, CC BY-SA 4.0）のコーパスに基づく — the LXX / Apostolic-Fathers attestation checks behind this band's sense-basis tags are based on the GLAUx corpus (Alek Keersmaekers, KU Leuven, CC BY-SA 4.0). Only attestation facts were taken from GLAUx, which has no sense divisions or definitions of its own; the project's rights inventory (2026-12-01) concluded that its share-alike condition does not reach these senses.

The per-token \`assignment_sources\` tags and the \`by\` tags of
\`multi_assignments\` (v0.5.0) name the method by which an assignment was
decided (for example \`cite:N\`, \`gloss\`, \`ln-sense\`); they are labels
only, and no third-party text or data is included with them.

Not included in this repository, by design of the export filter:

- LXX-derived examples and materials (CATSS terms require prior written
  consent for commercial use; confirmation outstanding).
- Collation intermediates (GLAUx/CATSS raw data, judgment tables, drafts).
- Base texts (SBLGNT text, the Abbott-Smith full text) and token-level
  glosses.
- App code and generated pages.

Token IDs in the sense map refer to the SBLGNT-based tokenisation used
by moreSkosh (derived from MACULA Greek / SBLGNT data in the app
repository); no base text is redistributed here.
`;

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(err.message || err);
    process.exit(1);
  }
}
