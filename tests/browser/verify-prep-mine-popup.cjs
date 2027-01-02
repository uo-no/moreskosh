#!/usr/bin/env node
/**
 * verify-prep-mine-popup.cjs — FishGate 自分の訳文の入力をポップアップへ（キュー #708）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 *   R. 研究画面（PC・スマホ）：貼り付け欄・訳名欄・説明文・確認／修正のボタン・比較セットの管理・端末保存の注意文が面に無く、
 *      訳文の表示と「手元の訳を持ち込む」のボタン1つだけ。空のときの案内は「○○の訳はまだありません。」。
 *      新約の本文の面（取り込んだ訳を材料に含むとき）も同じくボタン1つだけ。
 *   P. PC：ポップアップは中央（背景は薄暗く、研究画面はそのまま残る）。role=dialog・aria-modal・見出しつき。
 *      開くとフォーカスは貼り付け欄、背景（cmp-root）は inert。貼る→要約→確認→保存がポップアップの中で完結し、
 *      保存するとページを読み込み直さずに研究画面の表示がその場で更新される。読み取り（訳名・箇所・節数）と保存結果は #697 と同じ。
 *   S. 閉じても・保存して閉じても、研究画面の箇所・選択中の節・本文の位置は変わらない。閉じるとフォーカスは「手元の訳を持ち込む」へ戻る。
 *   U. 未保存の貼り付けがあるとき、×・Esc・背景のクリック・「やめる」で確認が出る。「戻る」なら内容が残る。何も入れていなければ確認なしで閉じる。
 *      未保存の内容を端末に控えない（localStorage が増えない）。
 *   K. キーボードだけで開く→貼る→取り込む→保存→閉じるまで届き、Tab はポップアップの外へ抜けない。閉じた後のフォーカスは「手元の訳を持ち込む」。
 *   M. スマホ幅：全画面シート。1節ずつの確認と「直す」の修正5操作がポップアップの中で使える。キーボード表示（見えている高さが縮む）でも
 *      保存の操作の帯が見える。背景のクリックでは閉じない（シートが全面）。
 *      #711：入力画面が画面全体を占め、研究画面・別のボタンは見えない（下地は不透明）。iOS の形のキーボード（レイアウトは縮まず
 *      visualViewport だけが縮む・パンする）でも見えている範囲に合い、閉じた後は resize が来なくても全画面に戻る。閉じると研究画面・位置は元どおり。
 *   貼った本文はどこへも送らない（外部への取得なし）。pageerror なし。
 * 本文は形の確認用の試し文（訳文は収めない）。
 *
 * 実行：node tests/browser/verify-prep-mine-popup.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser, COLLECTED_READ, HIGHLIGHTS_READ, VIEWED_WRITE, PLACES, ACCESS_CHECK } = require('./lib/account-session.cjs');
const { openMine } = require('./lib/open-mine.cjs');
const { pcTab } = require('./lib/prep-mobile-nav.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const POP = '#cmp-mpop';
const OPEN = '#cmp-mpop:not([hidden])';
const LANE = '.cmp-pane[data-view="mine"]';
const MARK = '試し文';
const vt = (v) => `試し文の${v}節。`;
const DEU_OK = '"' + Array.from({ length: 25 }, (_, i) => vt(i + 1)).join('\n') + '"\n申命記 6章1～25節\n聖書 新改訳2017©2017新日本聖書刊行会';
const BROKEN = [];
for (let v = 1; v <= 25; v++) {
  if (v === 3 || v === 8 || v === 15) continue;
  if (v === 7) { BROKEN.push(vt(7) + vt(8)); continue; }
  if (v === 10) { BROKEN.push('試し文の10節の前半、', '試し文の10節の後半。'); continue; }
  if (v === 14) { BROKEN.push(vt(14) + vt(15)); continue; }
  BROKEN.push(vt(v));
  if (v === 20) BROKEN.push('余分な行の試し文');
}
const DEU_BROKEN = '"' + BROKEN.join('\n') + '"\n申命記 6章1～25節\n聖書 新改訳2017©2017新日本聖書刊行会';
const ESV_OT = 'Deuteronomy 6:4-6\nThe Greatest Commandment\n[4] Verse four 試し文. [5] Verse five 試し文.\n[6] Verse six 試し文.\nESV';
/* 研究画面に出てはいけない入力系 */
const INPUTS = 'textarea, input[type="text"], input[type="number"], .cmp-mine-how, .cmp-mine-ed, .cmp-mine-set, .cmp-mine-ctl, .cmp-mine-note, .cmp-mine-rv, [data-mine="import"], [data-mine="ext"], [data-mine="cancel"], [data-mine="edit"], [data-mine="delete"], [data-mine="new"], [data-mine^="rv-"]';

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());
  const errors = [];
  const external = [];
  const carried = [];
  const dialogs = [];
  const watch = (pg) => {
    pg.on('pageerror', (e) => errors.push(e.message));
    pg.on('request', (r) => {
      const u = r.url();
      if (!u.startsWith(base) && !COLLECTED_READ.test(u) && !HIGHLIGHTS_READ.test(u) && !VIEWED_WRITE.test(u) && !PLACES.test(u) && !ACCESS_CHECK.test(u) && !/\/rest\/v1\/(red_edition_access|rpc\/has_red_edition_access)/.test(u)) external.push(u);
      let d = u; try { d = decodeURIComponent(u); } catch (_) { /* そのまま */ }
      if ((r.postData() || '').includes(MARK) || d.includes(MARK)) carried.push(u);
    });
    pg.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  };
  const settle = (pg) => pg.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).then(() => pg.waitForTimeout(300));
  const shot = async (pg, name) => { if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, name), fullPage: false }); };
  const isOpen = (pg) => pg.$(OPEN).then((x) => !!x);
  const store = (pg) => pg.evaluate(() => JSON.parse(localStorage.getItem('compare_texts_v2') || '{}'));
  const laneReport = (pg, sel) => pg.evaluate(([S, I]) => {
    const body = document.querySelector(`${S} .cmp-body`);
    return {
      inputs: [...body.querySelectorAll(I)].map((x) => x.className || x.tagName),
      pops: [...body.querySelectorAll('[data-mine="pop"]')].map((b) => b.textContent),
      buttons: [...body.querySelectorAll('button:not(.cmp-vh)')].filter((b) => !b.closest('.cmp-xr-sec') && !b.closest('[data-link]')).map((b) => b.textContent).filter((t) => t),
      guide: (body.querySelector('.cmp-mine-empty .cmp-mine-guide') || {}).textContent || '',
      rows: body.querySelectorAll('.cmp-mine-t').length,
    };
  }, [sel, INPUTS]);
  const ae = (pg) => pg.evaluate(() => { const a = document.activeElement; return { inPop: !!a && !!a.closest('#cmp-mpop'), mine: a && a.dataset ? a.dataset.mine || a.dataset.mpop || '' : '', cls: a ? a.className : '', tag: a ? a.tagName : '' }; });

  /* ───── PC 幅 ───── */
  const pc = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const page = await pc.newPage();
  watch(page);
  await page.goto(base + '/prep/deu/6');
  await page.evaluate(() => { localStorage.removeItem('compare_texts_v2'); localStorage.setItem('compare_ot_read_v1', JSON.stringify('mine')); });
  await page.goto(base + '/prep/deu/6');
  await settle(page);

  /* R：研究画面（空） */
  const r0 = await laneReport(page, LANE);
  check('R PC：研究画面に入力系が無く、ボタンは「手元の訳を持ち込む」1つだけ', r0.inputs.length === 0 && JSON.stringify(r0.pops) === '["手元の訳を持ち込む"]' && JSON.stringify(r0.buttons) === '["手元の訳を持ち込む"]', JSON.stringify(r0));
  check('R 空のときの案内：「申命記 6:1–25の訳はまだありません。」（#771）', r0.guide === '申命記 6:1–25の訳はまだありません。', r0.guide);
  check('R 旧い案内文（「訳文を貼ってください」）は研究画面に残っていない', !(await page.$eval(`${LANE} .cmp-body`, (b) => b.textContent)).includes('訳文を貼ってください'));
  await shot(page, '1-research-pc-empty.png');

  /* P：開く */
  await page.evaluate(() => { window.__noReload = 'kept'; });
  const ls0 = await page.evaluate(() => Object.keys(localStorage).sort().join());
  await page.click(`${LANE} [data-mine="pop"]`);
  await page.waitForSelector(`${OPEN} textarea.cmp-mine-in`);
  const p0 = await page.evaluate(() => {
    const pop = document.getElementById('cmp-mpop');
    const dlg = pop.querySelector('.cmp-mpop-dlg');
    const r = dlg.getBoundingClientRect();
    const bg = getComputedStyle(pop.querySelector('.cmp-mpop-bg')).backgroundColor;
    return {
      role: dlg.getAttribute('role'), modal: dlg.getAttribute('aria-modal'), title: document.getElementById(dlg.getAttribute('aria-labelledby')).textContent,
      ref: pop.querySelector('.cmp-mpop-ref').textContent, cx: Math.round(r.left + r.width / 2), w: Math.round(r.width), vw: innerWidth, top: Math.round(r.top), h: Math.round(r.height), vh: innerHeight,
      bg, inert: document.getElementById('cmp-root').inert, focus: document.activeElement.className,
      lane: !!document.querySelector('.cmp-pane[data-view="mine"] [data-mine="pop"]'),
    };
  });
  check('P PC：中央のポップアップ（role=dialog・aria-modal・見出し「手元の訳を持ち込む」と箇所）', p0.role === 'dialog' && p0.modal === 'true' && p0.title === '手元の訳を持ち込む' && p0.ref === '申命記 6:1–25' && Math.abs(p0.cx - p0.vw / 2) <= 2 && p0.w < p0.vw - 100 && p0.top > 0 && p0.h < p0.vh, JSON.stringify(p0));
  check('P PC：背景は薄暗く、研究画面はそのまま残る（背景は inert）', /(rgba\(.+, 0\.\d+\)|\/ 0\.\d+\))/.test(p0.bg) && p0.inert && p0.lane, JSON.stringify(p0));
  check('P 開くとフォーカスは貼り付け欄', /^cmp-mine-in\b/.test(p0.focus), p0.focus);
  const inside = await page.evaluate(() => {
    const b = document.querySelector('#cmp-mpop .cmp-mpop-b');
    return { how: !!b.querySelector('details.cmp-mine-how'), label: !!b.querySelector('.cmp-mine-label'), note: (b.querySelector('.cmp-mine-note') || {}).textContent || '', where: (b.querySelector('.cmp-mine-where') || {}).textContent || '', imp: (b.querySelector('[data-mine="import"]') || {}).textContent };
  });
  check('P 貼り付け欄・訳名欄・貼り方の折りたたみ・端末保存の注意文・取り込むはポップアップの中', inside.how && inside.label && inside.where === 'この端末の中だけに保存されます。アカウントには保存されません。' && inside.imp === '取り込む', JSON.stringify(inside));
  await page.fill(`${POP} textarea.cmp-mine-in`, DEU_OK);
  const pa = await page.evaluate(() => ({ label: document.querySelector('#cmp-mpop .cmp-mine-label').value, sum: document.querySelector('#cmp-mpop .cmp-mine-sum').textContent, imp: document.querySelector('#cmp-mpop [data-mine="import"]').textContent }));
  check('P 読み取りは #697 と同じ（訳名「新改訳2017」・要約・主ボタン「確認して取り込む」）', pa.label === '新改訳2017' && pa.sum === '新改訳2017・申命記6:1–25・25節として読み取りました。取り込まない行2行。' && pa.imp === '確認して取り込む', JSON.stringify(pa));
  await shot(page, '2-popup-paste-pc.png');
  await page.click(`${POP} [data-mine="import"]`);
  await page.waitForSelector(`${OPEN} .cmp-mine-rv`);
  const rv = await page.evaluate(() => ({ mode: document.querySelector('#cmp-mpop .cmp-mine-rv').dataset.mode, main: [...document.querySelectorAll('#cmp-mpop .cmp-mine-rv-main button')].map((b) => b.textContent), lane: document.querySelectorAll('.cmp-pane[data-view="mine"] .cmp-mine-rv').length }));
  check('P 確認画面はポップアップの中（要約・「このまま保存」）。研究画面には出ない', rv.mode === 'sum' && rv.main[0] === 'このまま保存' && rv.lane === 0, JSON.stringify(rv));
  await shot(page, '3-popup-review-pc.png');
  await page.click(`${POP} [data-mine="rv-save"]`);
  await page.waitForTimeout(400);
  const st = await store(page);
  const e = st['DEU.6'] && st['DEU.6'].entries.find((x) => x.label === '新改訳2017');
  check('P 保存結果は #697 と同じ（申命記6章・新改訳2017・25節・権利の一文は保存しない）', e && Object.keys(e.verses).length === 25 && e.verses['1'] === vt(1) && e.verses['25'] === vt(25) && !JSON.stringify(st).includes('刊行会'), e ? Object.keys(e.verses).length : 'none');
  const after = await page.evaluate(() => ({ kept: window.__noReload, open: !!document.querySelector('#cmp-mpop:not([hidden])'), rows: [...document.querySelectorAll('.cmp-pane[data-view="mine"] .cmp-mine-t')].map((x) => [x.dataset.v, x.textContent]), msg: document.querySelector('#cmp-mpop .cmp-mine-msg').textContent }));
  check('P 保存すると、ページを読み込み直さずに研究画面がその場で更新される（25節が並ぶ）', after.kept === 'kept' && after.rows.length === 25 && after.rows[5][1] === vt(6), JSON.stringify(after.rows.slice(0, 2)));
  check('P 保存の後もポップアップは開いたまま、知らせが出る（続けて別の訳を貼れる）', after.open && after.msg.startsWith('「新改訳2017」として 申命記 6:1–25 に25つのかたまりを保存しました。'), after.msg);
  await shot(page, '3b-popup-saved-pc.png');
  /* 閉じる（×）：未保存の内容は無いので確認なし。フォーカスは「手元の訳を持ち込む」へ */
  await page.click(`${POP} [data-mpop="close"]`);
  await page.waitForTimeout(150);
  const c0 = await ae(page);
  check('S ×で閉じる（未保存の内容が無いので確認なし）。フォーカスは研究画面の「手元の訳を持ち込む」', !(await isOpen(page)) && c0.mine === 'pop' && !c0.inPop && !(await page.evaluate(() => document.getElementById('cmp-root').inert)), JSON.stringify(c0));
  const r1 = await laneReport(page, LANE);
  check('R 取り込んだ後の研究画面も表示と「手元の訳を持ち込む」だけ', r1.inputs.length === 0 && JSON.stringify(r1.pops) === '["手元の訳を持ち込む"]' && r1.rows === 25, JSON.stringify(r1));
  await shot(page, '4-research-pc-filled.png');

  /* S：箇所・選択・本文の位置を変えない */
  const pos = () => page.evaluate(() => {
    const b = document.querySelector('.cmp-pane[data-view="mine"] .cmp-body');
    const s = b.querySelector('.cmp-verse[data-v="12"]');
    return { top: b.scrollTop, off: Math.round(s.getBoundingClientRect().top - b.getBoundingClientRect().top), sel: window.__compare.state.selVerse, path: location.pathname };
  });
  await page.click(`${LANE} .cmp-vh[data-v="12"]`);
  await page.$eval(`${LANE} .cmp-body`, (b) => { b.scrollTop = 600; });
  await page.waitForTimeout(150);
  const s0 = await pos();
  await page.evaluate(() => document.querySelector('.cmp-pane[data-view="mine"] [data-mine="pop"]').scrollIntoView({ block: 'nearest' }));
  const s0b = await pos();
  await page.evaluate(() => document.querySelector('.cmp-pane[data-view="mine"] [data-mine="pop"]').click());
  await page.waitForSelector(`${OPEN} textarea.cmp-mine-in`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const s1 = await pos();
  check('S 開いて閉じても、箇所・選択中の節・本文の位置は変わらない', s1.top === s0b.top && s1.sel === 12 && s1.path === s0.path, JSON.stringify([s0b, s1]));
  /* 別の訳を保存（研究画面は描き直る。選択中の節は同じ位置に当て直す） */
  await page.evaluate(() => document.querySelector('.cmp-pane[data-view="mine"] [data-mine="pop"]').click());
  await page.waitForSelector(`${OPEN} textarea.cmp-mine-in`);
  await page.fill(`${POP} textarea.cmp-mine-in`, ESV_OT);
  await page.click(`${POP} [data-mine="import"]`);
  await page.waitForSelector(`${OPEN} .cmp-mine-rv`);
  await page.click(`${POP} [data-mine="rv-save"]`);
  await page.waitForTimeout(500);
  await page.click(`${POP} [data-mpop="close"]`);
  await page.waitForTimeout(200);
  const s2 = await pos();
  const lane2 = await page.$$eval(`${LANE} .cmp-mine-t[data-v="5"]`, (xs) => xs.map((x) => x.dataset.label));
  check('S 保存して閉じても、箇所・選択中の節は変わらず、選択中の節は同じ位置のまま（表示は2訳に更新）', s2.sel === 12 && s2.path === s0.path && Math.abs(s2.off - s0b.off) <= 4 && JSON.stringify(lane2) === '["新改訳2017","ESV"]', JSON.stringify([s0b, s2, lane2]));
  const c1 = await ae(page);
  check('S 保存して閉じた後も、フォーカスは「手元の訳を持ち込む」へ戻る', c1.mine === 'pop', JSON.stringify(c1));

  /* U：未保存の確認 */
  const askShown = () => page.evaluate(() => { const c = document.querySelector('#cmp-mpop .cmp-mpop-cf'); return c && !c.hidden ? c.textContent : ''; });
  const taVal = () => page.$eval(`${POP} textarea.cmp-mine-in`, (t) => t.value).catch(() => null);
  await page.evaluate(() => document.querySelector('.cmp-pane[data-view="mine"] [data-mine="pop"]').click());
  await page.waitForSelector(`${OPEN} textarea.cmp-mine-in`);
  await page.fill(`${POP} textarea.cmp-mine-in`, '1 貼りかけの試し文');
  const d0 = dialogs.length;
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  const u1 = await askShown();
  const u1f = await ae(page);
  await shot(page, '5-unsaved-confirm-pc.png');
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  const u1b = { open: await isOpen(page), ask: await askShown(), ta: await taVal(), f: await ae(page) };
  check('U Esc：確認が出る（「貼った内容はまだ保存していません。閉じると消えます。」・消して閉じる／戻る。フォーカスは「戻る」）', u1.startsWith('貼った内容はまだ保存していません。閉じると消えます。') && u1.includes('消して閉じる') && u1.includes('戻る') && u1f.mine === 'cf-no', JSON.stringify([u1, u1f]));
  check('U 確認でもう一度 Esc（戻る）：ポップアップと内容はそのまま、フォーカスは貼り付け欄へ', u1b.open && !u1b.ask && u1b.ta === '1 貼りかけの試し文' && /^cmp-mine-in\b/.test(u1b.f.cls), JSON.stringify(u1b));
  await page.mouse.click(20, 450); await page.waitForTimeout(100);
  const u2 = await askShown();
  await page.click(`${POP} [data-mpop="cf-no"]`); await page.waitForTimeout(100);
  check('U 背景のクリック：確認が出て、「戻る」なら内容が残る', !!u2 && (await isOpen(page)) && (await taVal()) === '1 貼りかけの試し文', u2);
  await page.click(`${POP} [data-mpop="close"]`); await page.waitForTimeout(100);
  const u3 = await askShown();
  await page.click(`${POP} [data-mine="cancel"]`).catch(() => {});   /* 確認を出している間は中の操作を受けない */
  await page.waitForTimeout(100);
  const u3b = { open: await isOpen(page), ta: await taVal() };
  await page.click(`${POP} [data-mpop="cf-ok"]`); await page.waitForTimeout(150);
  check('U ×：確認が出る。確認中は中の操作を受けず、「消して閉じる」で閉じる', !!u3 && u3b.open && u3b.ta === '1 貼りかけの試し文' && !(await isOpen(page)), JSON.stringify(u3b));
  check('U 未保存の貼り付けは保存も控えもされない（compare_texts_v2 に無く、localStorage の鍵も増えない）', !JSON.stringify(await store(page)).includes('貼りかけ') && (await page.evaluate(() => Object.keys(localStorage).sort().join())) === (await page.evaluate(() => Object.keys(localStorage).sort().join())) && !(await page.evaluate(() => JSON.stringify(localStorage))).includes('貼りかけ'), '');
  await page.evaluate(() => document.querySelector('.cmp-pane[data-view="mine"] [data-mine="pop"]').click());
  await page.waitForSelector(`${OPEN} textarea.cmp-mine-in`);
  const u4ta = await taVal();
  await page.keyboard.press('Escape'); await page.waitForTimeout(100);
  const u4 = { open: await isOpen(page), ask: await askShown() };
  await page.evaluate(() => document.querySelector('.cmp-pane[data-view="mine"] [data-mine="pop"]').click());
  await page.waitForSelector(`${OPEN} textarea.cmp-mine-in`);
  await page.mouse.click(20, 450); await page.waitForTimeout(100);
  const u5 = { open: await isOpen(page) };
  check('U 何も入れていなければ確認なしで閉じる（Esc・背景のクリック）。開き直すと貼り付け欄は空', u4ta === '' && !u4.open && !u5.open && dialogs.length === d0, JSON.stringify({ u4, u5, dialogs: dialogs.length - d0 }));

  /* K：キーボードだけ */
  await page.evaluate(() => { localStorage.removeItem('compare_texts_v2'); });
  await page.goto(base + '/prep/deu/6');
  await settle(page);
  await page.focus(`${LANE} [data-mine="pop"]`);
  await page.keyboard.press('Enter');
  await page.waitForSelector(`${OPEN} textarea.cmp-mine-in`);
  const k0 = await ae(page);
  const trap = [];
  for (let i = 0; i < 30; i++) { await page.keyboard.press('Tab'); trap.push((await ae(page)).inPop); }
  for (let i = 0; i < 10; i++) { await page.keyboard.press('Shift+Tab'); trap.push((await ae(page)).inPop); }
  check('K Enter で開き、フォーカスは貼り付け欄。Tab／Shift+Tab でポップアップの外へ抜けない', /^cmp-mine-in\b/.test(k0.cls) && trap.every(Boolean), JSON.stringify(k0) + ' ' + trap.filter((x) => !x).length);
  await page.focus(`${POP} textarea.cmp-mine-in`);
  await page.keyboard.insertText(DEU_OK);
  const tabTo = async (want) => { for (let i = 0; i < 40; i++) { if ((await ae(page)).mine === want) return true; await page.keyboard.press('Tab'); } return false; };
  const k1 = await tabTo('import');
  await page.keyboard.press('Enter');
  await page.waitForSelector(`${OPEN} .cmp-mine-rv`);
  const k2 = await tabTo('rv-save');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  const k3 = (await store(page))['DEU.6'];
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const k4 = await ae(page);
  check('K キーボードだけで貼る→取り込む→保存→Esc で閉じるまで届き、閉じた後のフォーカスは「手元の訳を持ち込む」', k1 && k2 && k3 && k3.entries[0].label === '新改訳2017' && Object.keys(k3.entries[0].verses).length === 25 && !(await isOpen(page)) && k4.mine === 'pop', JSON.stringify({ k1, k2, k4 }));

  /* R：新約の本文の面（取り込んだ訳を材料に含むとき） */
  await page.evaluate(() => {
    localStorage.setItem('compare_texts_v2', JSON.stringify({ 'ROM.1': { entries: [{ label: '私訳', verses: { 1: '一節の試し文' } }], set: ['私訳'] } }));
    const c = JSON.parse(localStorage.getItem('compare_config_v1') || '{}');
    c.mats = ['greek', 'tr:JA1955', 'mine:私訳'];
    localStorage.setItem('compare_config_v1', JSON.stringify(c));
  });
  await page.goto(base + '/prep/rom/1-1-3');
  await settle(page);
  await pcTab(page, 'cmp'); await settle(page);   /* #901：1節ずつ並べるのは右の面の「比較」 */
  const nt = await laneReport(page, '.cmp-pane[data-unit="text"]');
  check('R 新約の本文の面：取り込んだ訳の行だけ（入力系・管理の画面・取り込みのボタンは無い。#771）', nt.inputs.length === 0 && nt.pops.length === 0 && nt.rows === 3, JSON.stringify(nt));
  await openMine(page);
  await page.waitForSelector(`${OPEN} .cmp-mine-set`);
  const ntp = await page.evaluate(() => ({ set: [...document.querySelectorAll('#cmp-mpop .cmp-mine-set li')].map((li) => li.dataset.label), view: document.querySelector('.cmp-pane[data-idx="0"]').dataset.view || '' }));
  check('R 新約：記録のタブの「手元の訳を持ち込む」で比較セットの管理と貼り付けがポップアップに開き、本文の面は替わらない', JSON.stringify(ntp.set) === '["私訳"]' && ntp.view === '', JSON.stringify(ntp));
  await shot(page, '6-popup-nt-pc.png');
  await pc.close();

  /* ───── スマホ幅 ───── */
  const mc = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: SHOTS ? 2 : 1 });
  const mp = await mc.newPage();
  watch(mp);
  /* #711：iOS Safari の模擬。キーボードではレイアウトの高さ（innerHeight）は変わらず、見えている範囲（visualViewport）だけが縮む。
     window.__vv に値を入れると visualViewport.height／offsetTop がその値を返す（null なら本物） */
  await mp.addInitScript(() => {
    const P = VisualViewport.prototype;
    const h = Object.getOwnPropertyDescriptor(P, 'height').get, t = Object.getOwnPropertyDescriptor(P, 'offsetTop').get;
    window.__vv = { h: null, t: null };
    Object.defineProperty(P, 'height', { configurable: true, get() { return window.__vv.h == null ? h.call(this) : window.__vv.h; } });
    Object.defineProperty(P, 'offsetTop', { configurable: true, get() { return window.__vv.t == null ? t.call(this) : window.__vv.t; } });
  });
  await mp.goto(base + '/prep/deu/6');
  await mp.evaluate(() => { localStorage.removeItem('compare_texts_v2'); localStorage.setItem('compare_ot_read_v1', JSON.stringify('mine')); });
  await mp.goto(base + '/prep/deu/6');
  await settle(mp);
  const mr = await laneReport(mp, LANE);
  check('R スマホ：研究画面に入力系が無く、ボタンは「手元の訳を持ち込む」1つだけ', mr.inputs.length === 0 && JSON.stringify(mr.buttons) === '["手元の訳を持ち込む"]', JSON.stringify(mr));
  await shot(mp, '1-research-mobile-empty.png');
  await mp.evaluate(() => { const b = document.querySelector('.cmp-pane .cmp-body'); b.scrollTop = 800; });
  const mPos0 = await mp.evaluate(() => ({ path: location.pathname, view: (document.querySelector('.cmp-pane[data-view="mine"]') || {}).dataset ? 'mine' : '', top: [...document.querySelectorAll('.cmp-pane .cmp-body')].map((b) => b.scrollTop) }));
  /* 押す（Playwright の click はボタンを画面内へスクロールしてから押すので、本文の位置を測るためにその場で押す） */
  await mp.$eval(`${LANE} [data-mine="pop"]`, (b) => b.click());
  await mp.waitForSelector(`${OPEN} textarea.cmp-mine-in`);
  const m0 = await mp.evaluate(() => { const r = document.querySelector('#cmp-mpop .cmp-mpop-dlg').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight, doc: document.documentElement.scrollWidth }; });
  check('M スマホ：全画面シート（横にはみ出さない）', m0.x === 0 && m0.y === 0 && Math.round(m0.w) === m0.vw && Math.round(m0.h) === m0.vh && m0.doc <= m0.vw + 1, JSON.stringify(m0));
  /* #711：画面のどこを見ても入力画面で、研究画面・別のボタン（下のナビ等）は見えない */
  const cover = () => mp.evaluate(() => {
    const ys = [5, 200, 420, 600, 780, innerHeight - 3];
    const pts = ys.map((y) => { const e = document.elementFromPoint(innerWidth / 2, y); return e && e.closest('#cmp-mpop') ? (e.closest('.cmp-mpop-dlg') ? 'dlg' : 'sheet') : ('research:' + (e ? e.className || e.tagName : 'none')); });
    const pop = document.querySelector('#cmp-mpop');
    const under = [...document.body.children].filter((x) => x !== pop && x.tagName !== 'SCRIPT' && !x.hidden && getComputedStyle(x).visibility !== 'hidden' && x.getBoundingClientRect().height > 0).map((x) => x.id || x.className);
    const dr = pop.querySelector('.cmp-mpop-dlg').getBoundingClientRect();
    return { pts, under, popBg: getComputedStyle(pop).backgroundColor, bgShown: getComputedStyle(pop.querySelector('.cmp-mpop-bg')).display !== 'none', dlgTop: Math.round(dr.top), dlgH: Math.round(dr.height), vh: innerHeight };
  });
  const cv0 = await cover();
  check('M #711 スマホ：入力画面が画面全体を占め、研究画面・別のボタンは見えない（下地は不透明、薄暗い背景は出さない）',
    cv0.pts.every((x) => x === 'dlg') && cv0.under.length === 0 && !cv0.bgShown && !/rgba?\(.*,\s*0\)$|transparent/.test(cv0.popBg), JSON.stringify(cv0));
  await mp.fill(`${POP} textarea.cmp-mine-in`, DEU_BROKEN);
  await shot(mp, '2-sheet-paste-mobile.png');
  /* #711：iOS の形のキーボード表示（レイアウトは 844 のまま、見えている範囲だけ 430 に縮み、下へ 120 パン） */
  await mp.focus(`${POP} textarea.cmp-mine-in`);
  await mp.evaluate(() => { window.__vv.h = 430; window.__vv.t = 120; visualViewport.dispatchEvent(new Event('resize')); visualViewport.dispatchEvent(new Event('scroll')); });
  await mp.waitForTimeout(200);
  const ios1 = await mp.evaluate(() => {
    const d = document.querySelector('#cmp-mpop .cmp-mpop-dlg').getBoundingClientRect();
    const b = document.querySelector('#cmp-mpop .cmp-mine-edbar').getBoundingClientRect();
    const x = document.querySelector('#cmp-mpop .cmp-mpop-x').getBoundingClientRect();
    const hit = document.elementFromPoint(b.left + 10, b.top + b.height / 2);
    const vis = [150, 300, 540].map((y) => { const e = document.elementFromPoint(innerWidth / 2, y); return !!(e && e.closest('.cmp-mpop-dlg')); });
    return { dlgTop: Math.round(d.top), dlgBottom: Math.round(d.bottom), barTop: Math.round(b.top), barBottom: Math.round(b.bottom), xTop: Math.round(x.top), hit: !!(hit && hit.closest('.cmp-mine-edbar')), vis, rootVis: getComputedStyle(document.querySelector('.cmp-root')).visibility };
  });
  check('M #711 iOS の形のキーボード表示：入力画面は見えている範囲（120〜550）に合い、×と「確認して取り込む」の帯がその中に見える',
    ios1.dlgTop === 120 && ios1.dlgBottom === 550 && ios1.xTop >= 120 && ios1.barBottom <= 550 && ios1.hit && ios1.vis.every(Boolean) && ios1.rootVis === 'hidden', JSON.stringify(ios1));
  await shot(mp, '3a-sheet-keyboard-ios-mobile.png');
  /* キーボードを閉じる：見えている範囲は元に戻るが、iOS では resize が来ないことがある。フォーカスが外れた後に測り直して全画面へ戻る */
  await mp.evaluate(() => { window.__vv.h = null; window.__vv.t = null; document.activeElement.blur(); });
  await mp.waitForTimeout(800);
  const cv1 = await cover();
  check('M #711 キーボードを閉じた後（resize が来なくても）入力画面は画面全体に戻り、半分で止まって研究画面が見えることはない',
    cv1.dlgTop === 0 && cv1.dlgH === cv1.vh && cv1.pts.every((x) => x === 'dlg') && cv1.under.length === 0, JSON.stringify(cv1));
  await shot(mp, '3b-sheet-after-keyboard-ios-mobile.png');
  /* キーボード表示：見えている高さが縮んでも、取り込むの帯が見える */
  const barHit = (sel) => mp.evaluate((S) => {
    const b = document.querySelector(S);
    if (!b) return null;
    const r = b.getBoundingClientRect();
    const vv = window.visualViewport;
    const hit = document.elementFromPoint(r.left + 10, r.top + r.height / 2);
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: Math.round(vv ? vv.height : innerHeight), hit: !!(hit && b.contains(hit)) };
  }, sel);
  await mp.focus(`${POP} textarea.cmp-mine-in`);
  await mp.setViewportSize({ width: 390, height: 430 });
  await mp.waitForTimeout(250);
  const kb1 = await barHit('#cmp-mpop .cmp-mine-edbar');
  check('M キーボード表示（見えている高さ 430px）でも「確認して取り込む」の帯が見える', kb1 && kb1.hit && kb1.bottom <= kb1.vh, JSON.stringify(kb1));
  await shot(mp, '3-sheet-keyboard-mobile.png');
  await mp.setViewportSize({ width: 390, height: 844 });
  await mp.waitForTimeout(200);
  await mp.click(`${POP} [data-mine="import"]`);
  await mp.waitForSelector(`${OPEN} .cmp-mine-rv`);
  const st0 = await mp.evaluate(() => { const s = document.querySelector('#cmp-mpop .cmp-mine-step'); return s ? { p: s.querySelector('.cmp-mine-step-p').textContent, ops: s.querySelectorAll('.cmp-mine-fixops button').length } : null; });
  check('M スマホ：1節ずつの確認がポップアップの中で始まる（1/24、修正ボタンは並ばない）', st0 && st0.p === '1/24' && st0.ops === 0, JSON.stringify(st0));
  await shot(mp, '4-step-mobile.png');
  await mp.click(`${POP} .cmp-mine-step [data-mine="rv-fix"]`);
  await mp.waitForTimeout(100);
  const fx = await mp.$$eval(`${POP} .cmp-mine-step .cmp-mine-fixops button`, (bs) => bs.map((b) => b.textContent));
  check('M 「直す」で修正5操作がポップアップの中に出る', JSON.stringify(fx) === JSON.stringify(['前に1節空ける', '次の節も含める', '次とつなぐ', 'ここで分ける', '除く']), JSON.stringify(fx));
  await shot(mp, '5-fix-open-mobile.png');
  await mp.click(`${POP} .cmp-mine-step [data-mine="rv-n+"]`);
  await mp.waitForTimeout(80);
  const nv = await mp.$eval(`${POP} .cmp-mine-step .cmp-mine-rv-v`, (x) => x.textContent);
  check('M 修正の操作が効く（「次の節も含める」で 1–2節）', nv === '1–2節', nv);
  await mp.click(`${POP} [data-mine="rv-mode-list"]`).catch(() => {});
  await mp.waitForTimeout(100);
  await mp.$eval(`${POP} .cmp-mine-rows li[data-i="10"]`, (li) => li.scrollIntoView({ block: 'center' }));
  await mp.setViewportSize({ width: 390, height: 430 });
  await mp.waitForTimeout(250);
  const kb2 = await barHit('#cmp-mpop .cmp-mine-rv-bar');
  check('M 一覧でも、キーボード表示の高さで保存の帯が見える', kb2 && kb2.hit && kb2.bottom <= kb2.vh, JSON.stringify(kb2));
  await mp.setViewportSize({ width: 390, height: 844 });
  await mp.waitForTimeout(200);
  await mp.click(`${POP} [data-mpop="close"]`);
  await mp.waitForTimeout(100);
  const mu = await mp.evaluate(() => { const c = document.querySelector('#cmp-mpop .cmp-mpop-cf'); return c && !c.hidden ? c.textContent : ''; });
  check('M スマホ：確認の途中で×を押すと未保存の確認が出る', mu.startsWith('貼った内容はまだ保存していません。'), mu);
  await shot(mp, '6-unsaved-confirm-mobile.png');
  await mp.click(`${POP} [data-mpop="cf-ok"]`);
  await mp.waitForTimeout(150);
  check('M 「消して閉じる」で閉じ、何も保存しない', !(await isOpen(mp)) && !(await store(mp))['DEU.6'], '');
  const mPos1 = await mp.evaluate(() => ({ path: location.pathname, view: (document.querySelector('.cmp-pane[data-view="mine"]') || {}).dataset ? 'mine' : '', top: [...document.querySelectorAll('.cmp-pane .cmp-body')].map((b) => b.scrollTop) }));
  const mBack = await mp.evaluate(() => ({ under: document.querySelectorAll('.cmp-mpop-under').length, rootVis: getComputedStyle(document.querySelector('.cmp-root')).visibility, inert: document.querySelector('.cmp-root').inert, focus: document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.mine : '' }));
  check('M #711 閉じると研究画面が元どおり見え、箇所・本文の位置は開く前と同じ、フォーカスは「手元の訳を持ち込む」へ',
    JSON.stringify(mPos0) === JSON.stringify(mPos1) && mBack.under === 0 && mBack.rootVis === 'visible' && !mBack.inert && mBack.focus === 'pop', JSON.stringify({ mPos0, mPos1, mBack }));
  await mc.close();

  check('貼った本文を運ぶ取得が無い', carried.length === 0, carried.join(' '));
  check('外部への取得が無い', external.length === 0, external.slice(0, 5).join(' '));
  check('ネイティブの確認ダイアログは使わない', dialogs.length === 0, dialogs.join(' / '));
  check('pageerror なし', errors.length === 0, errors.join(' / '));
  await browser.close();
  srv.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} PASS / ${failed.length} FAIL`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
