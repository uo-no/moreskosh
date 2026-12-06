#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:8765';
// lexicalResource は「辞書的意味を見る」の中身の期待値（#429 / PR #1073 の仕様）。
//   'ntsdb-link'  : NTSDB 収録語（igsd/lemmas/G{n}.json がある）。Abbott-Smith 本文は出さず、語のページへのリンクを出す。
//   'abbott-text' : NTSDB 未収録語。Abbott-Smith 本文を従来どおり出す。
// 両方の経路を残すため、未収録語を少なくとも1語含める（#555）。
const TARGETS = [
  { chapter:3, verse:16, text:'θεὸς', strong:'G2316', lexicalResource:'ntsdb-link', expectMorphCandidates:false },
  { chapter:3, verse:16, text:'κόσμον', strong:'G2889', lexicalResource:'ntsdb-link', expectMorphCandidates:false },
  { chapter:3, verse:16, text:'ἠγάπησεν', strong:'G25', lexicalResource:'ntsdb-link', expectMorphCandidates:false },
  { chapter:3, verse:16, text:'μονογενῆ', strong:'G3439', lexicalResource:'ntsdb-link', expectMorphCandidates:false },
  // JHN 3:16 αὐτὸν（αὐτός）：NTSDB 未収録。Abbott-Smith 本文が出る経路の検査用。節内に1回だけ現れる。
  { chapter:3, verse:16, text:'αὐτὸν', strong:'G846', lexicalResource:'abbott-text', expectMorphCandidates:false },
  // JHN 15:27: μαρτυρεῖτε permits a present indicative / imperative analysis.
  { chapter:15, verse:27, text:'μαρτυρεῖτε', strong:'G3140', lexicalResource:'ntsdb-link', expectMorphCandidates:true }
];
const SHOTS = process.env.TEST_SCREENSHOT_DIR || '/tmp/moreskosh-layer3';
const NTSDB_LEMMA_DIR = path.join(__dirname, '..', '..', 'public', 'assets', 'data', 'igsd', 'lemmas');

// 前提の確認：各対象語の lexicalResource が、現在のデータ上の NTSDB 収録状況と合っていること。
// 合わない場合はブラウザ上の待機でタイムアウトさせず、ここで理由を示して止める（#554 の再発防止）。
function assertTargetPremises() {
  for (const target of TARGETS) {
    const inNtsdb = fs.existsSync(path.join(NTSDB_LEMMA_DIR, `${target.strong}.json`));
    const expected = inNtsdb ? 'ntsdb-link' : 'abbott-text';
    assert.equal(target.lexicalResource, expected,
      `Test premise mismatch: ${target.text} (${target.strong}) is ${inNtsdb ? '' : 'not '}an NTSDB entry, so lexicalResource must be '${expected}'. Update TARGETS.`);
  }
  assert.ok(TARGETS.some(target => target.lexicalResource === 'abbott-text'),
    'Test premise mismatch: at least one NTSDB-unregistered target is needed to keep the Abbott-Smith text path covered.');
  assert.ok(TARGETS.some(target => target.lexicalResource === 'ntsdb-link'),
    'Test premise mismatch: at least one NTSDB entry is needed to cover the word-page link path.');
}

fs.mkdirSync(SHOTS, { recursive:true });

async function openTarget(browser, mobile, targetCase, captureScreenshot) {
  const { chapter, verse, text:target, strong, lexicalResource, expectMorphCandidates } = targetCase;
  const usesNtsdbLink = lexicalResource === 'ntsdb-link';
  const resourceLabel = usesNtsdbLink ? 'NTSDB word-page link' : 'Abbott-Smith dictionary text';
  // 期待値は日本語 UI の文言。i18n.js は初回訪問時にブラウザ言語で UI 言語を
  // 自動判定する（d6224caa3, 2026-11-05）ため、日本語ブラウザとして開くことを明示する。
  // 既定のヘッドレス Chromium（en-US）のままだと英語 UI になる（#203）。
  const context = await browser.newContext(mobile ? {
    viewport:{ width:390, height:844 },
    isMobile:true,
    hasTouch:true,
    locale:'ja-JP',
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
  } : { viewport:{ width:1280, height:900 }, locale:'ja-JP' });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const consoleErrors = [];
  page.on('pageerror', error => consoleErrors.push(error.message));

  await page.goto(`${BASE}/?book=JHN&ch=${chapter}`, { waitUntil:'domcontentloaded', timeout:30000 });
  await page.waitForSelector('#bible-text-area .verse-block .v-num', { timeout:20000 });
  await page.waitForTimeout(1200);

  const clickedVerse = await page.evaluate(verse => {
    for (const block of document.querySelectorAll('#bible-text-area .verse-block:not(.verse-pair-right)')) {
      if (block.querySelector('.v-num')?.textContent.trim() === String(verse)) {
        block.click();
        return true;
      }
    }
    return false;
  }, String(verse));
  assert.ok(clickedVerse, `${mobile ? 'Mobile' : 'Desktop'}: JHN ${chapter}:${verse} exists`);

  await page.waitForSelector(mobile ? '#mobile-verse-view.open' : '#bottom-depth-panel.open', { timeout:12000 });
  await page.waitForSelector(mobile ? '#mobile-inspector-area .wlv-chip' : '#word-list-view .wlv-chip', { timeout:12000 });

  const clickedToken = await page.evaluate(target => {
    const normalize = s => String(s || '').normalize('NFC').trim();
    const selector = '#word-list-view .wlv-chip, #mobile-inspector-area .wlv-chip';
    const chip = [...document.querySelectorAll(selector)].find(el =>
      normalize(el.dataset.greek) === target ||
      normalize(el.getAttribute('title')) === target ||
      normalize(el.textContent).includes(target)
    );
    if (!chip) return false;
    chip.click();
    return true;
  }, target);
  assert.ok(clickedToken, `${mobile ? 'Mobile' : 'Desktop'}: ${target} chip exists`);

  await page.waitForSelector('#wlv-detail-drawer.visible', { timeout:12000 });
  await page.waitForTimeout(200);
  const clickedStudy = await page.evaluate(() => {
    const btn = document.getElementById('wlv-dd-study-btn');
    if (!btn) return false;
    btn.click();
    return true;
  });
  assert.ok(clickedStudy, `${mobile ? 'Mobile' : 'Desktop'}: StudyPanel entry exists for ${target} (JHN ${chapter}:${verse})`);

  const lexicalResourceScope = mobile
    ? '#mvv-abbott-slot'
    : '#reading-notes-area [data-study-section="lexical"]';
  const dictionarySelector = `${lexicalResourceScope} .rn-dict-full-text`;
  const ntsdbLinkSelector = `${lexicalResourceScope} .rn-ntsdb-word-link`;
  const resourceSelector = usesNtsdbLink ? ntsdbLinkSelector : dictionarySelector;
  await page.waitForFunction(({ selector, minLength }) => {
    const el = document.querySelector(selector);
    return !!el && (el.textContent || '').trim().length > minLength;
  }, { selector:resourceSelector, minLength:usesNtsdbLink ? 0 : 20 }, { timeout:20000 });

  const layer3Entry = page.locator(mobile
    ? '#mobile-inspector-area details[data-study-section="morphology"]'
    : '#reading-notes-area details[data-study-section="morphology"]');
  const lexicalEntry = page.locator(mobile
    ? '#mobile-inspector-area details[data-study-section="lexical"]'
    : '#reading-notes-area details[data-study-section="lexical"]');

  assert.equal(await layer3Entry.evaluate(el => el.tagName), 'DETAILS',
    `${mobile ? 'Mobile' : 'Desktop'}: morphology Layer 3 entry should be a native disclosure for ${target}`);
  assert.equal(await layer3Entry.locator(':scope > summary').innerText(), '形と関係を見る',
    `${mobile ? 'Mobile' : 'Desktop'}: morphology entry label should match the current UI for ${target}`);
  assert.equal(await layer3Entry.evaluate(el => el.open), true,
    `${mobile ? 'Mobile' : 'Desktop'}: morphology entry should be open by default for ${target}`);
  assert.equal(await layer3Entry.locator('details').count(), 0,
    `${mobile ? 'Mobile' : 'Desktop'}: morphology entry must not contain nested disclosures for ${target}`);

  assert.equal(await lexicalEntry.evaluate(el => el.tagName), 'DETAILS',
    `${mobile ? 'Mobile' : 'Desktop'}: lexical resources should have a separate native disclosure for ${target}`);
  assert.equal(await lexicalEntry.locator(':scope > summary').innerText(), '辞書的意味を見る',
    `${mobile ? 'Mobile' : 'Desktop'}: lexical entry label should match the current UI for ${target}`);
  assert.equal(await lexicalEntry.evaluate(el => el.open), false,
    `${mobile ? 'Mobile' : 'Desktop'}: long lexical resources should be collapsed by default for ${target}`);
  await lexicalEntry.locator(':scope > summary').click();
  await page.waitForFunction(selector => {
    const el = document.querySelector(selector);
    return !!el && el.getBoundingClientRect().height > 0 && !el.closest('details:not([open])');
  }, resourceSelector, { timeout:10000 });

  const state = await page.evaluate(({ mobile, resourceSelector, dictionarySelector, ntsdbLinkSelector }) => {
    const scope = mobile
      ? document.querySelector('#mobile-inspector-area')
      : document.querySelector('#reading-notes-area');
    const morphology = mobile
      ? scope?.querySelector('details[data-study-section="morphology"]')
      : scope?.querySelector('details[data-study-section="morphology"]');
    const candidates = scope?.querySelector('[data-study-section="candidates"] .rn-mc-details, [data-study-section="candidates"] .rn-mc-list, .rn-mc-details');
    // 「辞書的意味を見る」の中身：NTSDB 収録語は語のページへのリンク、未収録語は Abbott-Smith 本文（#429）。
    const resource = document.querySelector(resourceSelector);
    const ntsdbLink = document.querySelector(ntsdbLinkSelector);
    const visible = el => {
      const closedAncestor = el?.closest('details:not([open])');
      if (!el || (closedAncestor && closedAncestor !== el)) return false;
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    const scopeText = scope?.innerText || '';
    const visibleGroups = [...(scope?.querySelectorAll('[data-study-group]') || [])]
      .filter(visible)
      .map(el => {
        const body = el.cloneNode(true);
        body.querySelectorAll('.rn-l3-group-label').forEach(label => label.remove());
        return { key:el.getAttribute('data-study-group'), label:el.querySelector('.rn-l3-group-label')?.innerText.trim() || '', text:(body.textContent || '').trim() };
      });
    const emptyWrappers = [...(scope?.querySelectorAll('.rn-word-head, .rn-glosses, .mvv-l3-word, .rn-level-heading') || [])]
      .filter(el => !(el.textContent || '').trim())
      .map(el => ({ className:el.className?.baseVal || el.className || '', visible:visible(el) }));
    return {
      morphologyTag: morphology?.tagName || null,
      morphologyVisible: visible(morphology),
      morphologyInsideDetails: !!morphology?.closest('details'),
      morphCandidatesPresent: !!candidates && visible(candidates),
      resourceVisible: visible(resource),
      resourceTextLength: (resource?.textContent || '').trim().length,
      resourceTextSample: (resource?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40),
      dictionaryTextPresent: !!document.querySelector(dictionarySelector),
      ntsdbLinkPresent: !!ntsdbLink,
      ntsdbLinkHref: ntsdbLink?.getAttribute('href') || null,
      ntsdbLinkText: (ntsdbLink?.textContent || '').trim(),
      lexicalGroupOpen: !!scope?.querySelector('[data-study-group="lexical"]')?.open,
      usageTrendsTextPresent: scopeText.includes('使用傾向'),
      semanticSectionPresent: !!scope?.querySelector('[data-study-section="semantic"]'),
      researchLinksPresent: !!scope?.querySelector('.rn-research-links'),
      visibleGroups,
      emptyWrappers
    };
  }, { mobile, resourceSelector, dictionarySelector, ntsdbLinkSelector });

  assert.ok(state.morphologyTag, `${mobile ? 'Mobile' : 'Desktop'}: morphology section exists for ${target}`);
  const groupKeys = state.visibleGroups.map(group => group.key);
  assert.ok(groupKeys.includes('facts'), `${mobile ? 'Mobile' : 'Desktop'}: original-language facts group is visible for ${target}`);
  const groupOrder = ['facts', 'analysis', 'lexical'];
  const orderPositions = groupKeys.map(key => groupOrder.indexOf(key)).filter(index => index >= 0);
  assert.deepEqual(orderPositions, [...orderPositions].sort((a, b) => a - b), `${mobile ? 'Mobile' : 'Desktop'}: visible Layer 3 groups must preserve facts → analysis → lexical order for ${target}: ${JSON.stringify(groupKeys)}`);
  assert.ok(state.visibleGroups.every(group => group.text.length > 0), `${mobile ? 'Mobile' : 'Desktop'}: visible Layer 3 groups must not be empty for ${target}`);
  if (state.visibleGroups.some(group => group.key === 'analysis')) {
    assert.equal(state.visibleGroups.find(group => group.key === 'analysis').label, '分析候補・統語情報',
      `${mobile ? 'Mobile' : 'Desktop'}: analysis group label must describe displayed candidates/labels, not imply explicit evidence for ${target}`);
  }
  if (expectMorphCandidates) {
    assert.ok(state.morphCandidatesPresent, `${mobile ? 'Mobile' : 'Desktop'}: expected alternative morphology candidates for ${target} (JHN ${chapter}:${verse})`);
  }
  assert.equal(state.resourceVisible, true,
    `${mobile ? 'Mobile' : 'Desktop'}: ${resourceLabel} should be visible when the lexical entry is open for ${target}`);
  if (usesNtsdbLink) {
    // #429: NTSDB 収録語は Abbott-Smith 本文を出さず、語のページへの導線だけを出す。
    assert.equal(state.ntsdbLinkHref, `/ja/word/${strong}/`,
      `${mobile ? 'Mobile' : 'Desktop'}: NTSDB word-page link should point to the Japanese word page for ${target}`);
    assert.equal(state.ntsdbLinkText, '語のページを見る ›',
      `${mobile ? 'Mobile' : 'Desktop'}: NTSDB word-page link label should match the current UI for ${target}`);
    assert.equal(state.dictionaryTextPresent, false,
      `${mobile ? 'Mobile' : 'Desktop'}: Abbott-Smith dictionary text must not render for an NTSDB entry (${target})`);
  } else {
    assert.ok(state.resourceTextLength > 20,
      `${mobile ? 'Mobile' : 'Desktop'}: Abbott-Smith dictionary text must remain in the DOM for ${target}`);
    assert.equal(state.ntsdbLinkPresent, false,
      `${mobile ? 'Mobile' : 'Desktop'}: an NTSDB-unregistered word must not show the word-page link (${target})`);
  }
  assert.equal(state.lexicalGroupOpen, false,
    `${mobile ? 'Mobile' : 'Desktop'}: lexical resources are a heading group, not a nested disclosure, for ${target}`);
  const lexicalGroup = state.visibleGroups.find(group => group.key === 'lexical');
  const analysisGroup = state.visibleGroups.find(group => group.key === 'analysis');
  assert.ok(lexicalGroup, `${mobile ? 'Mobile' : 'Desktop'}: lexical resources group should exist for ${target}`);
  const normalizeGroupText = value => String(value || '').replace(/\s+/g, ' ').trim();
  if (state.resourceTextSample && lexicalGroup) {
    assert.ok(normalizeGroupText(lexicalGroup.text).includes(normalizeGroupText(state.resourceTextSample)),
      `${mobile ? 'Mobile' : 'Desktop'}: ${resourceLabel} must belong to the lexical-resources group for ${target}`);
  }
  if (state.resourceTextSample && analysisGroup) {
    assert.equal(normalizeGroupText(analysisGroup.text).includes(normalizeGroupText(state.resourceTextSample)), false,
      `${mobile ? 'Mobile' : 'Desktop'}: analysis group must not duplicate ${resourceLabel} for ${target}`);
  }
  const resourceVisibleWhenExpanded = await page.evaluate(selector => {
    const el = document.querySelector(selector);
    return !!el && !el.closest('details:not([open])') && el.getBoundingClientRect().height > 0;
  }, resourceSelector);
  assert.equal(resourceVisibleWhenExpanded, true,
    `${mobile ? 'Mobile' : 'Desktop'}: ${resourceLabel} must be readable inside the lexical entry for ${target}`);
  await lexicalEntry.locator(':scope > summary').click();
  assert.equal(await lexicalEntry.evaluate(el => el.open), false,
    `${mobile ? 'Mobile' : 'Desktop'}: lexical entry should close on second activation for ${target}`);
  assert.equal(await page.evaluate(selector => {
    const el = document.querySelector(selector);
    return !!el && !!el.closest('details:not([open])');
  }, resourceSelector), true,
    `${mobile ? 'Mobile' : 'Desktop'}: closing the lexical entry should hide the ${resourceLabel} for ${target}`);
  await lexicalEntry.locator(':scope > summary').click();
  assert.equal(state.usageTrendsTextPresent, false,
    `${mobile ? 'Mobile' : 'Desktop'}: Usage Trends should stay in the search tool, not duplicate in StudyPanel`);
  assert.equal(state.semanticSectionPresent, false,
    `${mobile ? 'Mobile' : 'Desktop'}: related-words semantic section was removed (#196) and must not render`);
  assert.equal(state.researchLinksPresent, false,
    `${mobile ? 'Mobile' : 'Desktop'}: current markup should not claim a Research Links section without a rendered implementation`);
  assert.deepEqual(state.emptyWrappers, [],
    `${mobile ? 'Mobile' : 'Desktop'}: StudyPanel should not generate empty Layer 3 identity/heading wrappers for ${target}`);
  assert.equal(consoleErrors.length, 0,
    `${mobile ? 'Mobile' : 'Desktop'}: page errors for ${target}: ${consoleErrors.join('; ')}`);

  if (captureScreenshot) {
    await page.screenshot({
      path:path.join(SHOTS, mobile ? 'layer3-mobile.png' : 'layer3-desktop.png'),
      fullPage:false
    });
  }

  // Controlled race regression: force an older syntax result to resolve after the newer one.
  // This tests the generation guard deterministically; it is not a substitute for full user-driven token-switch coverage.
  if (captureScreenshot && mobile) {
    const staleResult = await page.evaluate(async () => {
      const fill = window._fillMvvSyntaxSlot;
      const build = window._buildSyntaxLabelHTML;
      const slot = document.getElementById('mvv-syntax-slot');
      if (typeof fill !== 'function' || typeof build !== 'function' || !slot) {
        return { supported:false, fillType:typeof fill, buildType:typeof build, slotPresent:!!slot };
      }
      window._buildSyntaxLabelHTML = async (_words, ref) => {
        await new Promise(resolve => setTimeout(resolve, ref === 'stale-old' ? 100 : 5));
        return `<span>${ref}</span>`;
      };
      try {
        const oldRequest = window._fillMvvSyntaxSlot([], 'stale-old');
        const newRequest = window._fillMvvSyntaxSlot([], 'current-new');
        await Promise.all([oldRequest, newRequest]);
        return { supported:true, text:slot.textContent.trim() };
      } finally {
        window._buildSyntaxLabelHTML = build;
      }
    });
    assert.equal(staleResult.supported, true,
      `Mobile: syntax stale-result test hooks must be available: ${JSON.stringify(staleResult)}`);
    assert.equal(staleResult.text, 'current-new',
      `Mobile: a late syntax result for an old token must not overwrite the current token: ${JSON.stringify(staleResult)}`);
    console.log('PASS: Mobile — delayed stale syntax result cannot overwrite the current token result.');
  }

  console.log(`PASS: ${mobile ? 'Mobile 390×844' : 'Desktop 1280×900'} — JHN ${chapter}:${verse} ${target}: lexical resource (${resourceLabel}) as specified; lexical disclosure works; duplicate/disabled sections absent.`);
  console.log(`AUDIT: ${mobile ? 'Mobile' : 'Desktop'} JHN ${chapter}:${verse} ${target}: morphology=${state.morphologyTag}, visible=${state.morphologyVisible}, inside <details>=${state.morphologyInsideDetails}, candidates=${state.morphCandidatesPresent}, empty wrappers=${JSON.stringify(state.emptyWrappers)}`);
  await context.close();
}

(async () => {
  assertTargetPremises();
  const browser = await chromium.launch({ headless:true, args:['--no-sandbox'] });
  try {
    for (const mobile of [false, true]) {
      for (let i = 0; i < TARGETS.length; i++) {
        await openTarget(browser, mobile, TARGETS[i], i === 0);
      }
    }
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
