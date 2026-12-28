#!/usr/bin/env node
/**
 * verify-word-dist.cjs — キュー #920：FishGate の辞書から外した用例の分布が、日本語の語ページにあること
 *   著者ごと・一緒に出る語・役割ごと（構文候補を含む）・意味の分類を、元データと突き合わせる。
 * 実行：node tests/verify-word-dist.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, 'public', p), 'utf8'));
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const page = (lang, s) => fs.readFileSync(path.join(ROOT, 'words', lang, 'word', s, 'index.html'), 'utf8');
const sec = (html, key) => { const m = new RegExp(`<section class="sp-dist" data-dist="${key}">([\\s\\S]*?)</section>`).exec(html); return m ? m[1] : ''; };

const author = readJson('assets/data/igsd/sense-by-author.json');
const cooc = readJson('assets/data/igsd/cooccurrence.json');
const syn = readJson('assets/data/igsd/syntax-patterns.json');
const dom = readJson('assets/data/igsd/sense-domains.json');

const g25 = page('ja', 'G25');
check('G25：4つの節がこの順にある', [...g25.matchAll(/data-dist="(\w+)"/g)].map((m) => m[1]).join() === 'author,cooc,syntax,domains');
const paul = author.meta.groups.find((g) => g.id === 'paul');
const n = author.lemmas.G25.senses['1'].paul;
check('G25：著者ごとの件数がデータと一致（パウロ・語義1）', sec(g25, 'author').includes(`<span>${paul.label}</span> <span class="sp-cnt">${Math.round(n)}</span>`), String(n));
const [top, count] = cooc.G25.pairs[0];
check('G25：一緒に出る語の先頭がデータと一致', sec(g25, 'cooc').includes(`lang="grc">${cooc[top].lemma}</span>`) && sec(g25, 'cooc').includes(`<span class="sp-cnt">${count}</span>`), `${cooc[top].lemma} ${count}`);
const s = sec(g25, 'syntax');
check('G25（動詞）：補語パターン・前置詞句・時制・態・法・役割・構文候補がある', ['補語パターン', '文に出る前置詞句', '時制', '態', '法', '役割', '構文候補', '確定した用法ではありません'].every((t) => s.includes(t)));
check('G25：態の件数がデータと一致', s.includes(`<span>能動</span> <span class="sp-cnt">${syn.words.G25.voice.active}（`), String(syn.words.G25.voice.active));
const d = sec(g25, 'domains');
check('G25：意味の分類と出典・ライセンス', d.includes(dom.domains[dom.senses['G25:1'][0].slice(0, 3)][1]) && d.includes('CC BY-SA 4.0'));
const g26 = page('ja', 'G26');
check('G26（名詞）：格・前置詞支配がある', ['格', '前置詞支配'].every((t) => sec(g26, 'syntax').includes(`<h3>${t}`)));
const g1510 = fs.existsSync(path.join(ROOT, 'words/ja/word/G2258/index.html')) ? page('ja', 'G2258') : '';
check('εἰμί（番号が分かれる語）：番号ごとに分けて出す', /G\d+ の形/.test(sec(g1510, 'syntax')));
check('確度の数字を出さない', !/confidence|確度/.test(g25 + g26 + g1510));
check('英語・スウェーデン語の語ページは変えない', !page('en', 'G25').includes('sp-dist') && !page('sv', 'G25').includes('sp-dist'));

const fail = results.filter((r) => !r).length;
console.log(`\n${results.length - fail}/${results.length} PASS`);
process.exit(fail ? 1 : 0);
