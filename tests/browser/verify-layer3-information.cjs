#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const BASE = process.env.TEST_BASE_URL || 'http://127.0.0.1:8765';
const TARGETS = [
  { chapter:3, verse:16, text:'θεὸς', expectMorphCandidates:false },
  { chapter:3, verse:16, text:'κόσμον', expectMorphCandidates:false },
  { chapter:3, verse:16, text:'ἠγάπησεν', expectMorphCandidates:false },
  { chapter:3, verse:16, text:'μονογενῆ', expectMorphCandidates:false },
  // JHN 15:27: μαρτυρεῖτε permits a present indicative / imperative analysis.
  { chapter:15, verse:27, text:'μαρτυρεῖτε', expectMorphCandidates:true }
];
const SHOTS = process.env.TEST_SCREENSHOT_DIR || '/tmp/moreskosh-layer3';

fs.mkdirSync(SHOTS, { recursive:true });

async function openTarget(browser, mobile, targetCase, captureScreenshot) {
  const { chapter, verse, text:target, expectMorphCandidates } = targetCase;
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

  const dictionarySelector = mobile
    ? '#mvv-abbott-slot .rn-dict-full-text'
    : '#reading-notes-area [data-study-section="lexical"] .rn-dict-full-text';
  await page.waitForFunction(selector => {
    const el = document.querySelector(selector);
    return !!el && (el.textContent || '').trim().length > 20;
  }, dictionarySelector, { timeout:20000 });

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
  }, dictionarySelector, { timeout:10000 });

  const state = await page.evaluate(mobile => {
    const scope = mobile
      ? document.querySelector('#mobile-inspector-area')
      : document.querySelector('#reading-notes-area');
    const morphology = mobile
      ? scope?.querySelector('details[data-study-section="morphology"]')
      : scope?.querySelector('details[data-study-section="morphology"]');
    const candidates = scope?.querySelector('[data-study-section="candidates"] .rn-mc-details, [data-study-section="candidates"] .rn-mc-list, .rn-mc-details');
    const dictionary = mobile
      ? scope?.querySelector('[data-study-section=\"lexical\"] .rn-dict-full-text, #mvv-abbott-slot .rn-dict-full-text')
      : scope?.querySelector('[data-study-section=\"lexical\"] .rn-dict-full-text');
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
      dictionaryVisible: visible(dictionary),
      dictionaryTextLength: (dictionary?.textContent || '').trim().length,
      dictionaryTextSample: (dictionary?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40),
      lexicalGroupOpen: !!scope?.querySelector('[data-study-group="lexical"]')?.open,
      usageTrendsTextPresent: scopeText.includes('使用傾向'),
      semanticSectionPresent: !!scope?.querySelector('[data-study-section="semantic"]'),
      researchLinksPresent: !!scope?.querySelector('.rn-research-links'),
      visibleGroups,
      emptyWrappers
    };
  }, mobile);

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
  assert.equal(state.dictionaryVisible, true,
    `${mobile ? 'Mobile' : 'Desktop'}: dictionary text should be visible when the lexical entry is open for ${target}`);
  assert.ok(state.dictionaryTextLength > 20,
    `${mobile ? 'Mobile' : 'Desktop'}: Abbott-Smith dictionary text must remain in the DOM for ${target}`);
  assert.equal(state.lexicalGroupOpen, false,
    `${mobile ? 'Mobile' : 'Desktop'}: lexical resources are a heading group, not a nested disclosure, for ${target}`);
  const lexicalGroup = state.visibleGroups.find(group => group.key === 'lexical');
  const analysisGroup = state.visibleGroups.find(group => group.key === 'analysis');
  assert.ok(lexicalGroup, `${mobile ? 'Mobile' : 'Desktop'}: lexical resources group should exist for ${target}`);
  const normalizeGroupText = value => String(value || '').replace(/\s+/g, ' ').trim();
  if (state.dictionaryTextSample && lexicalGroup) {
    assert.ok(normalizeGroupText(lexicalGroup.text).includes(normalizeGroupText(state.dictionaryTextSample)),
      `${mobile ? 'Mobile' : 'Desktop'}: Abbott-Smith dictionary content must belong to the lexical-resources group for ${target}`);
  }
  if (state.dictionaryTextSample && analysisGroup) {
    assert.equal(normalizeGroupText(analysisGroup.text).includes(normalizeGroupText(state.dictionaryTextSample)), false,
      `${mobile ? 'Mobile' : 'Desktop'}: analysis group must not duplicate Abbott-Smith dictionary content for ${target}`);
  }
  const dictionaryVisibleWhenExpanded = await page.evaluate(selector => {
    const el = document.querySelector(selector);
    return !!el && !el.closest('details:not([open])') && el.getBoundingClientRect().height > 0;
  }, dictionarySelector);
  assert.equal(dictionaryVisibleWhenExpanded, true,
    `${mobile ? 'Mobile' : 'Desktop'}: dictionary text must be readable inside the lexical entry for ${target}`);
  await lexicalEntry.locator(':scope > summary').click();
  assert.equal(await lexicalEntry.evaluate(el => el.open), false,
    `${mobile ? 'Mobile' : 'Desktop'}: lexical entry should close on second activation for ${target}`);
  assert.equal(await page.evaluate(selector => {
    const el = document.querySelector(selector);
    return !!el && !!el.closest('details:not([open])');
  }, dictionarySelector), true,
    `${mobile ? 'Mobile' : 'Desktop'}: closing the lexical entry should hide long dictionary content for ${target}`);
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

  console.log(`PASS: ${mobile ? 'Mobile 390×844' : 'Desktop 1280×900'} — JHN ${chapter}:${verse} ${target}: dictionary preserved; lexical disclosure works; duplicate/disabled sections absent.`);
  console.log(`AUDIT: ${mobile ? 'Mobile' : 'Desktop'} JHN ${chapter}:${verse} ${target}: morphology=${state.morphologyTag}, visible=${state.morphologyVisible}, inside <details>=${state.morphologyInsideDetails}, candidates=${state.morphCandidatesPresent}, empty wrappers=${JSON.stringify(state.emptyWrappers)}`);
  await context.close();
}


async function verifyUserDrivenTokenSwitch(browser, mobile) {
  const context = await browser.newContext(mobile ? {
    viewport:{ width:390, height:844 }, isMobile:true, hasTouch:true,
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
  } : { viewport:{ width:1280, height:900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const label = mobile ? 'Mobile' : 'Desktop';
  const dictionarySelector = mobile
    ? '#mvv-abbott-slot .rn-dict-full-text'
    : '#reading-notes-area #rn-level2-details .rn-dict-full-text';

  try {
    await page.goto(`${BASE}/?book=JHN&ch=3`, { waitUntil:'domcontentloaded', timeout:30000 });
    await page.waitForSelector('#bible-text-area .verse-block .v-num', { timeout:20000 });
    await page.waitForTimeout(1200);
    const verseClicked = await page.evaluate(() => {
      for (const block of document.querySelectorAll('#bible-text-area .verse-block:not(.verse-pair-right)')) {
        if (block.querySelector('.v-num')?.textContent.trim() === '16') {
          block.click();
          return true;
        }
      }
      return false;
    });
    assert.ok(verseClicked, `${label}: JHN 3:16 exists for token-switch regression`);
    await page.waitForSelector(mobile ? '#mobile-verse-view.open' : '#bottom-depth-panel.open', { timeout:12000 });
    await page.waitForSelector(mobile ? '#mobile-inspector-area .wlv-chip' : '#word-list-view .wlv-chip', { timeout:12000 });

    const clickToken = async target => {
      const selector = mobile ? '#mobile-inspector-area .wlv-chip' : '#word-list-view .wlv-chip';
      const index = await page.locator(selector).evaluateAll((chips, target) => {
        const normalize = value => String(value || '').normalize('NFC').trim();
        return chips.findIndex(el => normalize(el.dataset.greek) === target ||
          normalize(el.getAttribute('title')) === target || normalize(el.textContent).includes(target));
      }, target);
      assert.ok(index >= 0, `${label}: ${target} chip exists in the active word list`);
      await page.locator(selector).nth(index).click();
      await page.waitForSelector('#wlv-detail-drawer.visible', { timeout:12000 });
      await page.waitForTimeout(200);
      const clickedStudy = await page.evaluate(() => {
        const btn = document.getElementById('wlv-dd-study-btn');
        if (!btn) return false;
        btn.click();
        return true;
      });
      assert.ok(clickedStudy, `${label}: StudyPanel entry can be activated for ${target}`);
      // The dictionary text remains in the DOM while its Layer 3 disclosure is closed;
      // open the same disclosure a reader would open before reading it.
      const layer3Entry = page.locator(mobile
        ? '#mobile-inspector-area [data-study-section="morphology"]'
        : '#reading-notes-area #rn-level2-details');
      await layer3Entry.waitFor({ state:'visible', timeout:12000 });
      if (!(await layer3Entry.evaluate(el => el.open))) {
        await layer3Entry.locator(':scope > summary').click();
      }
      await page.waitForFunction(selector => {
        const el = document.querySelector(selector);
        return !!el && !el.closest('details:not([open])') &&
          el.getBoundingClientRect().height > 0 && (el.textContent || '').trim().length > 20;
      }, dictionarySelector, { timeout:20000 });
      return page.locator(dictionarySelector).innerText();
    };

    const firstText = await clickToken('θεὸς');
    const firstSample = firstText.replace(/\s+/g, ' ').trim().slice(0, 80);
    assert.ok(firstSample.length > 20, `${label}: first token dictionary content is populated`);

    // Close the word-detail drawer before choosing another token, as a reader would
    // when returning to the verse word list. The prior drawer overlay can intercept
    // clicks on the next chip even though that chip is still present in the DOM.
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => {
      const drawer = document.getElementById('wlv-detail-drawer');
      return !drawer || !drawer.classList.contains('visible');
    }, null, { timeout: 8000 }).catch(async () => {
      // Some layouts do not bind Escape to the drawer; use its visible close control.
      const drawer = page.locator('#wlv-detail-drawer');
      const close = drawer.locator('button').last();
      if (await close.count()) await close.click();
      await page.waitForFunction(() => {
        const drawer = document.getElementById('wlv-detail-drawer');
        return !drawer || !drawer.classList.contains('visible');
      }, null, { timeout: 8000 });
    });

    // Opening a token detail can close/collapse the verse word list. Reopen JHN 3:16
    // through the same verse interaction before locating the next chip.
    const reopenedVerse = await page.evaluate(mobile => {
      const block = [...document.querySelectorAll('#bible-text-area .verse-block:not(.verse-pair-right)')]
        .find(el => el.querySelector('.v-num')?.textContent.trim() === '16');
      if (!block) return false;
      const panel = document.querySelector(mobile ? '#mobile-verse-view' : '#bottom-depth-panel');
      if (!panel?.classList.contains('open')) block.click();
      return true;
    }, mobile);
    assert.ok(reopenedVerse, `${label}: can return to JHN 3:16 word list after closing token details`);
    await page.waitForSelector(mobile ? '#mobile-verse-view.open' : '#bottom-depth-panel.open', { timeout:12000 });
    await page.waitForSelector(mobile ? '#mobile-inspector-area .wlv-chip' : '#word-list-view .wlv-chip', { timeout:12000 });

    const secondText = await clickToken('κόσμον');
    const secondSample = secondText.replace(/\s+/g, ' ').trim().slice(0, 80);
    assert.ok(secondSample.length > 20, `${label}: second token dictionary content is populated`);
    assert.notEqual(secondSample, firstSample,
      `${label}: dictionary content must update after an actual chip switch; first=${JSON.stringify(firstSample)}, second=${JSON.stringify(secondSample)}`);

    const finalState = await page.evaluate(({ mobile }) => {
      const scope = mobile ? document.querySelector('#mobile-inspector-area') : document.querySelector('#reading-notes-area');
      return {
        drawerVisible: document.getElementById('wlv-detail-drawer')?.classList.contains('visible') || false,
        targetChipExists: [...document.querySelectorAll(mobile ? '#mobile-inspector-area .wlv-chip' : '#word-list-view .wlv-chip')]
          .some(el => String(el.dataset.greek || '').normalize('NFC').trim() === 'κόσμον'),
        dictionaryLength: (scope?.querySelector(mobile ? '#mvv-abbott-slot .rn-dict-full-text' : '#rn-level2-details .rn-dict-full-text')?.textContent || '').trim().length
      };
    }, { mobile });
    assert.ok(finalState.targetChipExists, `${label}: second target chip remains a real selectable word`);
    assert.ok(finalState.dictionaryLength > 20, `${label}: switched token's dictionary content remains populated`);
    console.log(`PASS: ${label} — actual chip switch θεὸς → κόσμον updates StudyPanel dictionary content on the same page (${firstSample.length} / ${secondSample.length} sample chars).`);
  } finally {
    await context.close();
  }
}


(async () => {
  const browser = await chromium.launch({ headless:true, args:['--no-sandbox'] });
  try {
    for (const mobile of [false, true]) {
      for (let i = 0; i < TARGETS.length; i++) {
        await openTarget(browser, mobile, TARGETS[i], i === 0);
      }
    }
    for (const mobile of [false, true]) {
      await verifyUserDrivenTokenSwitch(browser, mobile);
    }
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
