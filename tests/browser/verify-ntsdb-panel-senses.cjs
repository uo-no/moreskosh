#!/usr/bin/env node
'use strict';
/*
 * #620：本文の語パネル「辞書的意味を見る」→「語義・語彙資料」に、タップしたトークンの NTSDB の語義をその場で出す。
 *   - 単一の割り当て（assignments）：その語義だけ（「この箇所の語義」）。候補の注記は出さない。
 *   - 複数割り振り（multi_assignments）：候補の語義すべて＋未確定の注記。
 *   - どちらにも無いトークン：従来どおりリンクのみ（語義を出さない）。
 *   - NTSDB 未収録語：Abbott-Smith 本文が従来どおり（語義を出さない・リンクも出さない。#429）。
 *   - 「語のページを見る ›」リンクは残る。件数（按分）は出さない。
 * 期待値は lemma ファイル（public/assets/data/igsd/lemmas/）から作る。PC（1280×900）とモバイル（390×844）の両方。
 *
 * 使い方：public/ を 127.0.0.1:8765 で配信して `node tests/browser/verify-ntsdb-panel-senses.cjs`
 *   --dump <file>：各ケースの「語義・語彙資料」の HTML（#620 の語義ブロックを除いたもの）を書き出す。
 *                  main と比べて、語義ブロック以外（リンク・語源・Abbott-Smith）が変わっていないことの確認に使う。
 */
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:8765';
const LEMMAS = path.join(__dirname, '..', '..', 'public', 'assets', 'data', 'igsd', 'lemmas');
const dumpIdx = process.argv.indexOf('--dump');
const DUMP = dumpIdx > 0 ? process.argv[dumpIdx + 1] : null;

const CASES = [
  { id: 'heb-6-17', book: 'HEB', ch: 6, v: 17, text: 'βουλόμενος', strong: 'G1014', vid: 'n58006017004', kind: 'multi', senses: ['1', '2'] },
  { id: 'mrk-15-15', book: 'MRK', ch: 15, v: 15, text: 'βουλόμενος', strong: 'G1014', vid: 'n41015015004', kind: 'single', senses: ['1'] },
  { id: 'luk-1-15', book: 'LUK', ch: 1, v: 15, text: 'πλησθήσεται', strong: 'G4130', vid: 'n42001015017', kind: 'multi', senses: ['1', '2', '3', '4'] },
  /* 複合語（語源の表示がある）の NTSDB 収録語 */
  { id: 'jhn-3-16-monogene', book: 'JHN', ch: 3, v: 16, text: 'μονογενῆ', strong: 'G3439', kind: 'single' },
  /* NTSDB 収録語だが、このトークンはどちらの割り当てにも無い → リンクのみ */
  { id: 'jhn-1-41-proton', book: 'JHN', ch: 1, v: 41, text: 'πρῶτον', strong: 'G4412', vid: 'n43001041003', kind: 'none' },
  /* #822：同じ Strong 番号の別の語は、枝番の見出しの語義とリンクになる（strong は開くべき見出し。原文の番号は順に
     G1904・G2206・G681・G4851・G4894・G925）。同じ番号のもう一方の語（ACT 5:2 σύνοιδα）は元の番号のまま */
  { id: 'luk-21-35', book: 'LUK', ch: 21, v: 35, text: 'ἐπεισελεύσεται', strong: 'G1904a', vid: 'n42021035003', kind: 'single', senses: ['1'] },
  { id: 'rev-3-19', book: 'REV', ch: 3, v: 19, text: 'ζήλευε', strong: 'G2206a', vid: 'n66003019008', kind: 'multi', senses: ['1', '2', '3'] },
  { id: 'luk-22-55', book: 'LUK', ch: 22, v: 55, text: 'περιαψάντων', strong: 'G681a', vid: 'n42022055001', kind: 'single', senses: ['1'] },
  { id: '1co-7-35', book: '1CO', ch: 7, v: 35, text: 'σύμφορον', strong: 'G4851a', vid: 'n46007035007', kind: 'multi', senses: ['1', '2'] },
  { id: 'act-12-12', book: 'ACT', ch: 12, v: 12, text: 'Συνιδών', strong: 'G4894a', vid: 'n44012012001', kind: 'single', senses: ['1'] },
  { id: 'act-5-2', book: 'ACT', ch: 5, v: 2, text: 'συνειδυίης', strong: 'G4894', vid: 'n44005002006', kind: 'single', senses: ['1'] },
  { id: 'luk-21-34', book: 'LUK', ch: 21, v: 34, text: 'βαρηθῶσιν', strong: 'G916', vid: 'n42021034005', kind: 'single', senses: ['2'] },
  /* NTSDB 未収録語 → Abbott-Smith 本文が従来どおり */
  { id: 'jhn-3-16-auton', book: 'JHN', ch: 3, v: 16, text: 'αὐτὸν', strong: 'G846', kind: 'abbott' },
];
const NOTE_JA = 'この箇所の語義は1つに確定していません。候補を示しています。';
const NOTE_EN = "This occurrence is not assigned to a single sense; the candidates are shown (not a settled sense).";

let fail = 0;
const ok = (cond, label) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`); if (!cond) fail++; };
const lemma = (strong) => { const f = path.join(LEMMAS, strong + '.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };

/* 前提：データ上の割り当てがケースの想定どおりであること（データが変わったらここで止める） */
function premises() {
  for (const c of CASES) {
    const d = lemma(c.strong);
    if (c.kind === 'abbott') { ok(!d, `前提：${c.strong} は NTSDB 未収録`); continue; }
    ok(!!d, `前提：${c.strong} は NTSDB 収録語`);
    if (!d || !c.vid) continue;
    const single = (d.assignments || {})[c.vid];
    const multi = (d.multi_assignments || {})[c.vid];
    if (c.kind === 'single') ok(single != null && String(single) === c.senses[0] && !multi, `前提：${c.id} ${c.vid} は単一の割り当て（語義 ${c.senses[0]}）`);
    if (c.kind === 'multi') ok(single == null && multi && [...multi.senses].map(String).sort().join(',') === c.senses.join(','), `前提：${c.id} ${c.vid} は複数割り振り（${c.senses.join('・')}）`);
    if (c.kind === 'none') ok(single == null && !multi, `前提：${c.id} ${c.vid} はどちらの割り当てにも無い`);
  }
}

async function open(browser, c, { mobile, locale }) {
  const context = await browser.newContext(mobile ? {
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  } : { viewport: { width: 1280, height: 900 }, locale });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/?book=${c.book}&ch=${c.ch}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('#bible-text-area .verse-block .v-num', { timeout: 20000 });
  await page.waitForTimeout(1200);
  const clickedVerse = await page.evaluate((verse) => {
    for (const block of document.querySelectorAll('#bible-text-area .verse-block:not(.verse-pair-right)')) {
      if (block.querySelector('.v-num')?.textContent.trim() === String(verse)) { block.click(); return true; }
    }
    return false;
  }, String(c.v));
  if (!clickedVerse) throw new Error(`${c.id}: verse not found`);
  await page.waitForSelector(mobile ? '#mobile-inspector-area .wlv-chip' : '#word-list-view .wlv-chip', { timeout: 15000 });
  const clicked = await page.evaluate((target) => {
    const n = (s) => String(s || '').normalize('NFC').trim();
    const chip = [...document.querySelectorAll('#word-list-view .wlv-chip, #mobile-inspector-area .wlv-chip')]
      .find((el) => n(el.dataset.greek) === target || n(el.getAttribute('title')) === target || n(el.textContent).includes(target));
    if (!chip) return false;
    chip.click();
    return true;
  }, c.text.normalize('NFC'));
  if (!clicked) throw new Error(`${c.id}: chip not found`);
  await page.waitForSelector('#wlv-detail-drawer.visible', { timeout: 15000 });
  await page.waitForTimeout(200);
  await page.evaluate(() => document.getElementById('wlv-dd-study-btn')?.click());
  const scope = mobile ? '#mvv-abbott-slot' : '#reading-notes-area [data-study-section="lexical"]';
  await page.waitForFunction((sel) => !!document.querySelector(`${sel} .rn-ntsdb-word-link, ${sel} .rn-dict-full-text`), scope, { timeout: 20000 });
  const lexical = page.locator(mobile ? '#mobile-inspector-area details[data-study-section="lexical"]' : '#reading-notes-area details[data-study-section="lexical"]');
  if (!(await lexical.evaluate((el) => el.open))) await lexical.locator(':scope > summary').click();
  await page.waitForTimeout(150);
  const st = await page.evaluate(({ scope, mobile }) => {
    const root = document.querySelector(scope);
    const box = root?.querySelector('.rn-ntsdb-senses');
    const vis = (el) => !!el && el.getBoundingClientRect().height > 0 && !el.closest('details:not([open])');
    /* 比較用：語義・語彙資料（PC は lexical の節、モバイルは語源と辞書のスロット）から #620 の語義ブロックを除いた HTML */
    const strip = (el) => { if (!el) return null; const c = el.cloneNode(true); c.querySelectorAll('.rn-ntsdb-senses').forEach((x) => x.remove()); return c.innerHTML; };
    const lexHTML = mobile
      ? [strip(document.getElementById('mvv-etymology-slot')), strip(document.getElementById('mvv-abbott-slot'))]
      : [strip(document.querySelector('#reading-notes-area [data-study-section="lexical"]'))];
    return {
      kind: box?.dataset.ntsdb || null,
      visible: vis(box),
      senses: [...(box?.querySelectorAll('.rn-ntsdb-sense') || [])].map((s) => ({
        id: s.dataset.sense,
        no: s.querySelector('.rn-ntsdb-sense-no')?.textContent.trim() || '',
        label: s.querySelector('.rn-ntsdb-sense-label')?.textContent.trim() || '',
        def: s.querySelector('.rn-ntsdb-sense-def')?.textContent.trim() || '',
      })),
      note: box?.querySelector('.rn-ntsdb-note')?.textContent.trim() || '',
      here: box?.querySelector('.rn-ntsdb-here')?.textContent.trim() || '',
      link: root?.querySelector('.rn-ntsdb-word-link')?.getAttribute('href') || null,
      abbott: (root?.querySelector('.rn-dict-full-text')?.textContent || '').trim().length,
      etym: (document.querySelector(mobile ? '#mvv-etymology-slot .rn-etymology' : '#reading-notes-area .rn-etymology')?.textContent || '').trim(),
      boxText: (box?.textContent || ''),
      lexHTML,
    };
  }, { scope, mobile });
  st.errors = errors;
  await context.close();
  return st;
}

function check(c, st, { mobile, en }) {
  const tag = `${mobile ? 'モバイル' : 'PC'}${en ? '（英語 UI）' : ''} ${c.id}`;
  ok(!st.errors.length, `${tag}：ページエラーなし${st.errors.length ? '（' + st.errors.join('; ') + '）' : ''}`);
  const d = lemma(c.strong);
  if (c.kind === 'abbott') {
    ok(!st.kind && st.abbott > 20 && !st.link, `${tag}：NTSDB 未収録語は Abbott-Smith 本文のまま（本文 ${st.abbott} 字・語義ブロック ${st.kind || 'なし'}・リンク ${st.link || 'なし'}）`);
    return;
  }
  ok(st.link === `/${en ? 'en' : 'ja'}/word/${c.strong}/`, `${tag}：語のページへのリンクが残る（${st.link}）`);
  ok(st.abbott === 0, `${tag}：NTSDB 収録語に Abbott-Smith 本文を出さない（#429）`);
  if (c.kind === 'none') { ok(!st.kind, `${tag}：どちらの割り当てにも無いトークンは語義を出さない（リンクのみ）`); return; }
  const want = c.senses || [String(d.assignments[st.vid || ''] || '')];
  const lk = en ? '_en' : '';
  const exp = (sid) => { const s = d.senses.find((x) => String(x.id) === sid); return { label: s['label' + lk] || s.label, def: s['def' + lk] || s.def }; };
  if (c.kind === 'single') {
    const ids = st.senses.map((s) => s.id);
    ok(st.kind === 'single' && st.visible && ids.length === 1 && (!c.senses || ids[0] === c.senses[0]), `${tag}：単一の割り当ては語義1つだけ（${ids.join(',')}）`);
    ok(!st.note && st.here === (en ? 'Sense in this passage' : 'この箇所の語義'), `${tag}：候補の注記なし・「${st.here}」の見出し`);
    if (ids.length === 1) { const e = exp(ids[0]); ok(st.senses[0].label === e.label && st.senses[0].def === e.def, `${tag}：語義 ${ids[0]} のラベル・定義が lemma ファイルと一致`); }
  } else {
    ok(st.kind === 'multi' && st.visible && st.senses.map((s) => s.id).join(',') === want.join(','), `${tag}：候補 ${st.senses.map((s) => s.id).join('・')}（期待 ${want.join('・')}）`);
    ok(st.note === (en ? NOTE_EN : NOTE_JA), `${tag}：未確定の注記「${st.note}」`);
    ok(st.senses.every((s) => { const e = exp(s.id); return s.label === e.label && s.def === e.def; }), `${tag}：各候補のラベル・定義が lemma ファイルと一致`);
    ok(st.senses.every((s) => s.no === (en ? `Sense ${s.id}` : `語義 ${s.id}`)), `${tag}：語義番号の表示（${st.senses.map((s) => s.no).join('／')}）`);
  }
  ok(!/\(\d+(\.\d+)?\)|\d+(\.\d+)? ?回/.test(st.boxText), `${tag}：件数（按分）を出さない`);
}

(async () => {
  premises();
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const dump = {};
  try {
    for (const mobile of [false, true]) {
      for (const c of CASES) {
        const st = await open(browser, c, { mobile, locale: 'ja-JP' });
        dump[`${mobile ? 'm' : 'd'}:${c.id}`] = { lexHTML: st.lexHTML, etym: st.etym };
        if (!DUMP) check(c, st, { mobile, en: false });
        if (c.id === 'jhn-3-16-monogene' && !DUMP) ok(!!st.etym, `${mobile ? 'モバイル' : 'PC'} ${c.id}：複合語の語源が表示される（${st.etym}）`);
      }
    }
    if (!DUMP) {
      /* 英語 UI：ラベル・定義は英語、注記は語のページの表現（not assigned to a single sense / candidates / not a settled sense）に揃う */
      for (const mobile of [false, true]) {
        const c = CASES[0];
        check(c, await open(browser, c, { mobile, locale: 'en-US' }), { mobile, en: true });
      }
    }
  } finally {
    await browser.close();
  }
  if (DUMP) { fs.writeFileSync(DUMP, JSON.stringify(dump, null, 1)); console.log(`dump → ${DUMP}`); return; }
  console.log(fail ? `FAIL ${fail}` : 'ALL PASS');
  process.exitCode = fail ? 1 : 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
