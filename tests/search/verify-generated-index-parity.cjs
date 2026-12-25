#!/usr/bin/env node
'use strict';

// Streaming full-corpus integrity check: generated book shards must reproduce
// the browser indexer's token mapping and postings without retaining the corpus twice.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { isDeepStrictEqual, inspect } = require('node:util');
require('../../public/app/state/nt-corrections.js');

const arg = (name, fallback) => {
    const i = process.argv.indexOf(name);
    return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const root = path.resolve(arg('--root', path.resolve(__dirname, '../..')));
const indexDir = path.resolve(arg('--index-dir', path.join(root, 'public/search-index')));
const booksPath = fs.existsSync(path.join(root, 'public/books.json'))
    ? path.join(root, 'public/books.json') : path.join(root, 'books.json');
const booksMaster = JSON.parse(fs.readFileSync(booksPath, 'utf8'));
const dataRoot = fs.existsSync(path.join(root, 'public/bible_data'))
    ? path.join(root, 'public/bible_data') : path.join(root, 'bible_data');
const ntKeys = new Set(booksMaster.NT.map(b => b.key));
const meta = JSON.parse(fs.readFileSync(path.join(indexDir, 'meta.json'), 'utf8'));
assert.equal(meta.schemaVersion, 3);

let globalIdx = 0;
let chapterCount = 0;
let tokenCount = 0;
let esGlossJoined = 0;
let svGlossJoined = 0;
const textToJpByCorpus = { NT: new Map(), LXX: new Map() };

/* 語末がかっこ書きの見出し語（ἔξεστι(ν) など）は、かっこ無し・中身ありの形でも引けるようにする（#827。public/app/search/search-tool.js の lemmaKeys と同じ規則） */
function lemmaKeys(lemma) {
    const k = normalizeGreek(lemma);
    if (!k) return [];
    const m = k.match(/^([^()]+)\(([^()]+)\)$/);
    return m ? [k, m[1], m[1] + m[2]] : [k];
}
function normalizeGreek(str) {
    return String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[⸀⸁⸂⸃⌈⌉.,;:·]/g, '').replace(/ς/g, 'σ').toLowerCase().trim();
}
function normalizeStrong(value) {
    const m = /^(?:grc:)?G?(\d+(?:[a-z]|(?:\+\d+)+)?)$/i.exec(String(value == null ? '' : value).trim());
    return m ? 'G' + m[1].toLowerCase() : '';
}
function lxxVerseFromRef(ref) {   /* #94：scripts/build-search-index.js と同じ規則 */
    const m = /:(\d+)([a-z]*)!/.exec(String(ref || ''));
    if (!m) return null;
    return m[2] ? m[1] + m[2] : Number(m[1]);
}
/* 語単位グロスのサイドカー（NT のみ。#61b の glossEs／#118 の glossSv）。生成器と同じく、無い章は結合しない。 */
function readTokenGlosses(translation, bookKey, ch) {
    const file = path.join(root, 'public/assets/data/gloss-token', translation, bookKey, `${ch}.json`);
    return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')).glosses || null) : null;
}
/* 比較の範囲と厳密さは assert.deepStrictEqual と同じ。
   deepStrictEqual は不一致のとき全体の差分文字列を作り、1書分のトークンでも 10GB を超えて強制終了される（#778）。
   そのため判定と報告を分け、不一致のときは最初に食い違う1件だけを示す。 */
function assertSame(actual, expected, label) {
    if (isDeepStrictEqual(actual, expected)) return;
    const show = value => inspect(value, { depth: 4, maxArrayLength: 20, maxStringLength: 200 });
    if (actual === null || typeof actual !== 'object') assert.fail(`${label}: actual is ${show(actual)}`);
    const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
    for (const key of keys) {
        const inActual = Object.hasOwn(actual, key), inExpected = Object.hasOwn(expected, key);
        if (inActual && inExpected && isDeepStrictEqual(actual[key], expected[key])) continue;
        assert.fail(`${label}: first difference at [${key}]\n`
            + `  actual:   ${inActual ? show(actual[key]) : '(missing)'}\n`
            + `  expected: ${inExpected ? show(expected[key]) : '(missing)'}`);
    }
    assert.fail(`${label}: values differ in type or prototype`);
}
function add(map, key, idx) {
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(idx);
}
function asObject(map) {
    const result = {};
    for (const [key, value] of map) result[key] = value;
    return result;
}

for (const book of [...booksMaster.NT, ...booksMaster.OT]) {
    const corpus = ntKeys.has(book.key) ? 'NT' : 'LXX';
    const folder = ntKeys.has(book.key) ? 'nt' : (booksMaster.corpora?.OT || 'lxx');
    const descriptorIndex = corpusDataBookIndex(corpus, book.key);
    const descriptor = meta.corpora[corpus].books[descriptorIndex];
    assert.ok(descriptor, `${corpus} manifest missing ${book.key}`);
    assert.equal(descriptor.bookKey, book.key, `${corpus} manifest order at ${descriptorIndex}`);

    const expectedTokens = [];
    const postings = { lemma: new Map(), text: new Map(), strong: new Map(), morph: new Map() };
    const chapterStartIdx = globalIdx;
    for (let ch = 1; ch <= Number(book.chapters); ch++) {
        const chapterPath = path.join(dataRoot, folder, book.key, `${ch}.json`);
        const rows = JSON.parse(fs.readFileSync(chapterPath, 'utf8'));
        NtCorrections.apply(rows);   /* #827：画面と同じく、新約原文の語の訂正表を重ねてから比べる */
        assert.ok(Array.isArray(rows), `Expected array: ${chapterPath}`);
        chapterCount++;
        const esGlosses = corpus === 'NT' ? readTokenGlosses('RVR1909', book.key, ch) : null;
        const svGlosses = corpus === 'NT' ? readTokenGlosses('KARLXII1873', book.key, ch) : null;
        for (const w of rows) {
            const tok = {
                ref: w.ref || `${book.key} ${ch}:${w.verse ?? '?'}`,
                bookKey: book.key,
                ch: Number(ch),
                verse: w.verse != null ? Number(w.verse) : (corpus === 'LXX' ? lxxVerseFromRef(w.ref) : null),   /* #94 */
                text: w.text || '',
                lemma: w.lemma || w.text || '',
                morph: w.morph ?? null,
                japanese: w.japanese || w.gloss_ja || w.gloss || null,
                gloss: w.gloss || w.gloss_ja || null,
                strong: w.strong || w.strongs || null,
                language: 'grc',
                corpusId: corpus,
                lemmaId: w.lemmaId ?? w.lemma_id ?? null,
                globalIdx,
            };
            const glossEs = esGlosses?.[tok.ref], glossSv = svGlosses?.[tok.ref];
            if (typeof glossEs === 'string' && glossEs) { tok.glossEs = glossEs; esGlossJoined++; }
            if (typeof glossSv === 'string' && glossSv) { tok.glossSv = glossSv; svGlossJoined++; }
            expectedTokens.push(tok);
            add(postings.text, tok.text, globalIdx);
            add(postings.lemma, tok.lemma, globalIdx);
            const nt = normalizeGreek(tok.text);
            for (const nl of lemmaKeys(tok.lemma)) if (nl !== tok.lemma) add(postings.lemma, nl, globalIdx);
            if (nt && nt !== tok.text) add(postings.text, nt, globalIdx);
            add(postings.strong, tok.strong != null ? normalizeStrong(tok.strong) : null, globalIdx);
            if (tok.morph) add(postings.morph, tok.morph, globalIdx);

            const jpVals = tok.japanese ? (Array.isArray(tok.japanese) ? tok.japanese : [tok.japanese]) : (tok.gloss ? [tok.gloss] : []);
            const textToJp = textToJpByCorpus[corpus];
            if (tok.text && jpVals.length && !textToJp.has(tok.text)) textToJp.set(tok.text, jpVals[0]);
            globalIdx++;
            tokenCount++;
        }
    }

    const shard = JSON.parse(fs.readFileSync(path.join(indexDir, descriptor.path), 'utf8'));
    assert.equal(shard.sourceVersion, meta.sourceVersion);
    assert.equal(shard.corpus, corpus);
    assert.equal(shard.bookKey, book.key);
    assertSame(shard.tokens, expectedTokens, `${corpus}/${book.key} token mapping`);
    assert.equal(shard.tokenCount, expectedTokens.length);
    assert.equal(shard.globalIdxStart, chapterStartIdx);
    assert.equal(shard.globalIdxEnd, globalIdx - 1);
    for (const name of ['lemma', 'text', 'strong', 'morph']) {
        assertSame(shard.index[name], asObject(postings[name]), `${corpus}/${book.key} ${name} postings`);
    }
    const japanesePartial = new Map();
    for (const tok of expectedTokens) {
        const jpVals = tok.japanese ? (Array.isArray(tok.japanese) ? tok.japanese : [tok.japanese]) : (tok.gloss ? [tok.gloss] : []);
        const seenForToken = new Set();
        for (const value of jpVals) {
            if (typeof value !== 'string' || !value) continue;
            const maxLen = Math.min(value.length, 8);
            for (let start = 0; start < value.length; start++) {
                for (let length = 1; length <= maxLen - start; length++) {
                    const term = value.slice(start, start + length);
                    if (seenForToken.has(term)) continue;
                    seenForToken.add(term);
                    if (!japanesePartial.has(term)) japanesePartial.set(term, []);
                    japanesePartial.get(term).push(tok.globalIdx);
                }
            }
        }
    }
    assertSame(shard.index.japanesePartial, asObject(japanesePartial), `${corpus}/${book.key} Japanese partial postings`);
    const expectedTextToJp = {};
    for (const tok of expectedTokens) {
        if (tok.text && textToJpByCorpus[corpus].has(tok.text)) {
            expectedTextToJp[tok.text] = textToJpByCorpus[corpus].get(tok.text);
        }
    }
    assertSame(shard.index.textToJp, expectedTextToJp, `${corpus}/${book.key} textToJp`);
}
function corpusDataBookIndex(corpus, bookKey) {
    return meta.corpora[corpus].books.findIndex(b => b.bookKey === bookKey);
}

assert.equal(meta.chapterCount, chapterCount);
assert.equal(meta.tokenCount, tokenCount);
console.log(`PASS: full-corpus shard parity (${chapterCount.toLocaleString()} chapters, ${tokenCount.toLocaleString()} tokens, every token and posting; glosses ES ${esGlossJoined.toLocaleString()}, SV ${svGlossJoined.toLocaleString()})`);
