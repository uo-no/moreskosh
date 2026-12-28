#!/usr/bin/env node
/* #905・#909：日本語の語ページの冒頭の一文・title・description・内部リンクと、章・節 URL の Worker 経路の設定を検査する。 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let pass = 0, fail = 0;
const check = (name, ok, extra = '') => { ok ? pass++ : fail++; if (!ok) console.log(`FAIL ${name} ${extra}`); };

const index = JSON.parse(read('public/assets/data/igsd/index.json'));
const page = (s) => read(`words/ja/word/${s}/index.html`);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
let links = 0;
for (const e of index) {
  const html = page(e.strong);
  const n = e.total.toLocaleString('en-US');
  const answer = (/<\/h1>\n<p class="sp-answer">([^<]*)<\/p>/.exec(html) || [])[1] || '';
  check(`${e.strong} 冒頭の一文の回数`, answer.includes(`新約聖書に${n}回現れ`) && html.includes(`<p class="sp-num">${n}回</p>`), answer);
  check(`${e.strong} 語義の数`, e.senses.length === 1 ? answer.includes('の1つです') : answer.includes(`語義は${e.senses.length}つ`), answer);
  check(`${e.strong} 語義の回数の合計`, Math.round(e.senses.reduce((a, s) => a + s.count, 0)) === e.total);
  check(`${e.strong} title`, html.includes(`（${e.strong}）の意味・語義と用例｜BibleGreen</title>`));
  check(`${e.strong} description は1つ`, html.split('<meta name="description"').length === 2);
  const desc = (/<meta name="description" content="([^"]*)">/.exec(html) || [])[1] || '';
  const ld = JSON.parse((/<script type="application\/ld\+json">(.*?)<\/script>/.exec(html) || [])[1] || '{}');
  check(`${e.strong} 一文と description に小数・約0回が無い（#909）`, ![answer, desc].some((x) => /\d\.\d+回|約0回/.test(x)), `${answer} / ${desc}`);
  check(`${e.strong} JSON-LD の description は meta と同じ（#909）`, ld.description !== undefined && esc(ld.description) === desc, desc);
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  const to = [...main.matchAll(/href="\/ja\/word\/([^/"]+)\/"/g)].map((m) => m[1]);
  links += to.length;
  check(`${e.strong} リンク先の実在`, to.every((s) => fs.existsSync(path.join(ROOT, 'words/ja/word', s, 'index.html'))));
  check(`${e.strong} 同じ語への重複リンクなし・自分へのリンクなし`, new Set(to).size === to.length && !to.includes(e.strong));
  const related = (/<h2>関連する語<\/h2><ul class="sp-forms">(.*?)<\/ul>/.exec(main) || [])[1];
  check(`${e.strong} 関連する語は1〜8件か、節ごと無し`, related === undefined ? !main.includes('関連する語') : (related.match(/<li>/g) || []).length >= 1 && (related.match(/<li>/g) || []).length <= 8);
}
check('G4102 の一文', page('G4102').includes('πίστιςは新約聖書に242回現れ、語義は6つに分けられます。最も多いのは『信仰・信頼』で202回です。'));
check('G3056 の語源リンク', page('G3056').includes('<a href="/ja/word/G3004/" lang="grc">λέγω</a>'));
check('G1024 は同数の2語義を並べ、候補の配分と注記する', page('G1024').includes('それぞれ約3回（候補の配分を含む）') && page('G1024').includes('<span class="sp-cnt">(2.58)</span>'));
check('英語の語ページは対象外', !read('words/en/word/G4102/index.html').includes('sp-answer'));

const routes = JSON.parse(read('public/_routes.json'));
const books = JSON.parse(read('public/books.json'));
check('_routes：全書の章・節 URL が Worker を通る', [...books.NT, ...books.OT].every((b) => routes.include.includes(`/ja/${b.key}/*`)));
check('_routes：規則は100以内', routes.include.length + routes.exclude.length <= 100);
check('index.html に仮の文字が残らない', !/>placeholder</.test(read('public/index.html')));

console.log(`${fail ? 'FAIL' : 'ALL PASS'} ${pass} 件 PASS / ${fail} 件 FAIL（語ページ ${index.length}・内部リンク ${links}）`);
process.exit(fail ? 1 : 0);
