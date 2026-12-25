#!/usr/bin/env node
/**
 * verify-lxx-strong.cjs — 七十人訳の Strong 番号と、枝番・複合番号が画面で落ちないこと（キュー #832）
 *
 *  A. データ：番号の無い語・新約に無い番号・代表番号のずれ（規則との一致は scripts/fill-lxx-strong.cjs --check）
 *  B. 読書モード：語を押したときの番号と、辞書の見出しが、その語のものになる（枝番 G3618a が G3618 にならない。新約の枝番・複合番号も）
 *  C. 検索：G1473 で七十人訳の ἐγώ が引ける。G3618 と G3618a が混ざらない。複合番号でも引ける
 *
 * 実行：node tests/browser/verify-lxx-strong.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve, openPage } = require('./lib/screen-env.cjs');

const PUB = path.resolve(__dirname, '..', '..', 'public');
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fail = 0;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const J = (p) => JSON.parse(fs.readFileSync(path.join(PUB, p), 'utf8'));
const corpus = (c) => fs.readdirSync(path.join(PUB, 'bible_data', c)).flatMap((b) => fs.readdirSync(path.join(PUB, 'bible_data', c, b)).filter((f) => /^\d+\.json$/.test(f)).flatMap((f) => J(`bible_data/${c}/${b}/${f}`)));

const lxxBy = new Map();   /* 番号 → 七十人訳の語数 */
function checkData() {
  const nt = new Set(corpus('nt').map((t) => t.strong.replace(/^G/, '')));
  const lxx = corpus('lxx');
  for (const t of lxx) if (t.strong) lxxBy.set(t.strong, (lxxBy.get(t.strong) || 0) + 1);
  const has = lxx.filter((t) => t.strong).length;
  check('A1 番号のある語が 92.5% 以上', has / lxx.length >= 0.925, `${has}／${lxx.length}＝${(100 * has / lxx.length).toFixed(2)}%`);
  const none = lxx.filter((t) => ['κριός', 'πεδίον', 'Μωάβ'].includes(t.lemma));
  check('A2 新約に無い語（κριός・πεδίον・Μωάβ）は空のまま', none.length > 0 && none.every((t) => t.strong === ''), `${none.length}語`);
  const old = ['οἰκοδόμος:3618a', 'ὁμίχλη:3658', 'φάρμακον:5331a', 'πρῶτον:4412a', 'πλύνω:4150', 'ῥίπτω:4496'].map((x) => x.split(':'));
  for (const [l, s] of old) { const ts = lxx.filter((t) => t.lemma === l); check(`A3 ${l} は全部 ${s}`, ts.length > 0 && ts.every((t) => t.strong === s), `${ts.length}語`); }
  const unknown = [...lxxBy.keys()].filter((s) => !nt.has(s));
  check('A4 新約に無い番号は、今の新約に無い見出しの古い番号だけ', unknown.length <= 12, unknown.join(' '));
}

/* 語を押して、画面の番号と辞書の見出しを見る */
const WORDS = [
  ['1CH', 14, '1', 13, 'G3618a', 'οἰκοδόμος'], ['ISA', 29, '18', 19, 'G3658', 'ὁμίχλη'], ['2KI', 9, '22', 27, 'G5331a', 'φάρμακον'], ['ISA', 8, '23', 11, 'G4412a', 'πρῶτον'],
  ['1CH', 9, '27', 6, 'G3924a', 'παρεμβάλλω'], ['ACT', 4, '11', 10, 'G3618a', 'οἰκοδόμος'], ['1TH', 3, '10', 4, 'G5228+1537+4053', 'ὑπερεκπερισσοῦ'],
];
async function reader(browser, base, vp) {
  for (const [b, c, v, i, strong, head] of WORDS) {
    const { ctx, page } = await openPage(browser, base, vp);
    const n = `B ${vp} ${b} ${c}:${v} ${strong}`;
    try {
      await page.goto(`${base}/${b}/${c}/GR`);
      const chip = page.locator(`#bible-text-area .verse-block[data-vnum="${v}"] .wlv-chip`).nth(i - 1);
      await chip.waitFor({ timeout: 30000 });
      await page.waitForFunction(() => !document.body.classList.contains('app-first-load'));
      await chip.scrollIntoViewIfNeeded();
      await page.waitForTimeout(1500);   /* 章の終わりの語は、次の章の読み込みで位置が動く。落ち着いてから押す */
      await chip.click({ timeout: 8000 });
      await page.waitForSelector('#word-peek', { timeout: 8000 });
      const r = await page.evaluate(() => { const d = AppState.inspect.data || {}, id = _resolveLemmaId(d.strong || ''); return { ref: d.ref, strong: d.strong, head: id && _lexiconData[id].headword }; });
      check(`${n}：番号と辞書の見出し`, r.ref === `${b} ${c}:${v}!${i}` && r.strong === strong && r.head === head, JSON.stringify(r));
      await page.locator('#word-peek').getByText('詳しく見る').click({ timeout: 8000 });
      await page.waitForTimeout(1200);
      const t = await page.evaluate(() => [...document.querySelectorAll('#mobile-inspector-area, #bottom-depth-panel')].filter((x) => x.getClientRects().length).map((x) => x.textContent).join(' '));
      /* 別の語（枝番を落とした番号）の説明が出ていないこと：G3618 は「家を建てる、建てる」、G5331 は φαρμακεύω */
      check(`${n}：詳細に別の語の説明が出ない`, t.trim().length > 5 && !/家を建てる、建てる|φαρμακεύω/.test(t), '');
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${vp}-${b}${c}-${strong}.png`) });
      check(`${n}：画面のエラーなし`, !page.errors.length, page.errors[0]);
    } finally { await ctx.close(); }
  }
}

async function search(browser, base) {
  const { ctx, page } = await openPage(browser, base, 'pc');
  try {
    await page.goto(base + '/ja/search/G3618a');
    await page.waitForFunction(() => typeof ALL_TOKENS !== 'undefined' && ALL_TOKENS.length >= 137741 + 479623, null, { timeout: 120000 });
    const q = await page.evaluate(() => Object.fromEntries(['G1473', 'G2257', 'G3618', 'G3618a', '3618A', 'G5228+3029'].map((k) => {
      const ts = [...searchStrong(ALL_TOKENS, k)].map((g) => ALL_TOKENS[g]);
      return [k, { type: detectQueryType(k), nt: ts.filter((t) => t.corpusId === 'NT').length, lxx: ts.filter((t) => t.corpusId === 'LXX').length, lemmas: [...new Set(ts.map((t) => t.lemma.normalize('NFC')))] }];
    })));
    check('C1 G1473 で七十人訳の ἐγώ が引ける', q.G1473.lxx === lxxBy.get('1473') && q.G1473.lxx > 0 && q.G1473.lemmas.join() === 'ἐγώ', JSON.stringify(q.G1473));
    check('C2 G2257 は ἡμῶν の語だけ', q.G2257.lxx === lxxBy.get('2257') && q.G2257.lxx < 2000, JSON.stringify(q.G2257));
    check('C3 G3618 に οἰκοδόμος が混ざらない', q.G3618.nt > 0 && q.G3618.lxx > 0 && !q.G3618.lemmas.includes('οἰκοδόμος'), JSON.stringify(q.G3618));
    check('C4 G3618a・3618A で οἰκοδόμος だけ', [q.G3618a, q['3618A']].every((x) => x.type === 'strong' && x.nt === 1 && x.lxx === 8 && x.lemmas.join() === 'οἰκοδόμος'), JSON.stringify(q.G3618a));
    check('C5 複合番号 G5228+3029', q['G5228+3029'].type === 'strong' && q['G5228+3029'].nt === 2 && q['G5228+3029'].lemmas.join() === 'ὑπερλίαν', JSON.stringify(q['G5228+3029']));
    await page.goto(base + '/ja/search/G3618a');
    await page.waitForSelector('.hit-card', { timeout: 120000 });
    await page.waitForTimeout(1500);
    const t = await page.locator('.hit-card').first().innerText();
    check('C6 G3618a の検索結果が画面に出る', /使徒|4:11/.test(t), t.replace(/\s+/g, ' ').slice(0, 60));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'search-G3618a.png') });
    check('C 画面のエラーなし', !page.errors.length, page.errors[0]);
  } finally { await ctx.close(); }
}

(async () => {
  checkData();
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try { await Promise.all([reader(browser, base, 'pc'), reader(browser, base, 'sp'), search(browser, base)].map((p) => p.catch((e) => check('途中で止まった', false, e.message.split('\n')[0])))); } finally { await browser.close(); srv.close(); }
  console.log(fail ? `\nFAIL ${fail} 件` : '\nすべて PASS');
  process.exit(fail ? 1 : 0);
})();
