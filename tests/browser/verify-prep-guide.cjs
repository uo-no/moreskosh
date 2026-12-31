#!/usr/bin/env node
/**
 * verify-prep-guide.cjs — 使い方・取り込みの案内・中身だけのページの戻る操作・スマホのタブの順（キュー #961）のブラウザ検証
 *
 *   I. 取り込みの案内：はじめの3問で「取り込む」→ 開いたワークスペースに1行。「あとで」には出ない。× と取り込みで消え、開き直しても出ない。
 *      ボタンはいつもの取り込みのポップアップ。順路の案内と重ならない
 *   G. 使い方：入口は1つ（スマホ＝「…」、PC＝設定）。6段。スマホは下部ナビの位置が変わらず、隠れず、押せる。パネルを開くと隠れ、閉じると戻る
 *   T. スマホのタブは 比較・辞書・関連、PC は 比較・関連・辞書 のまま。語を押すと辞書、節番号を押すと関連
 *   B. 中身だけの4ページ（用例・語の詳細・背景と証言・書き出す）に戻る操作が1つ。直接開いても、その箇所・そのワークスペースへ戻る
 *   R. 用例ごとの「＋ 記録する」は枠のあるボタン。上は「探し方を保存」
 * 実行：node tests/browser/verify-prep-guide.cjs  （ONLY=I,G,T,B,R で絞れる。SHOTS=<dir> で画像を保存）
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { newDb, newPage, newWorks } = require('./lib/prep-export-mock.cjs');
const { STORAGE_KEY, sessionJson } = require('./lib/account-session.cjs');
const SHOTS = process.env.SHOTS || '', ONLY = (process.env.ONLY || 'I,G,T,B,R').split(',');
const ID = 'aaaaaaaaaa', JHN = '/prep/jhn/1-1-3', SEEN = { prep_hint_flow_done_v1: '1' }, KEY = 'prep_import_guide_v1';
const SIZES = [['PC', { viewport: { width: 1280, height: 800 } }], ['スマホ', { viewport: { width: 390, height: 844 }, mobile: true }]];
const results = [];
const check = (name, ok, info) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  — ' + JSON.stringify(info)}`); };

(async () => {
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}`, browser = await chromium.launch();
  const ready = async (p) => { await p.waitForFunction(() => window.__compare && window.__compare.state.ref && !window.__compare.state.solo && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }); await p.waitForTimeout(700); };
  const db = () => newDb({ works: newWorks([{ id: ID, places: [JHN], opened: 0 }]) });
  const open = async (o, storage, url = JHN) => { const p = await newPage(browser, db(), { ...o, storage: { ...storage } }); await p.goto(base + url); return p; };
  const shot = (p, n) => (SHOTS ? p.screenshot({ path: path.join(SHOTS, n + '.png') }) : null);
  const hint = (p) => p.evaluate(() => { const e = document.querySelector('#cmp-hint'); return !e.hidden && e.checkVisibility() ? e.dataset.kind : ''; });

  const run = { async I([name, o]) {
    const start = async (imp) => {
      /* 使っている人は /prep/start からホームへ送られるので、ログイン前に3問に答え、登録して戻ってきた形にする */
      const p = await open(o, {}, '/terms');
      await p.evaluate((k) => localStorage.setItem(k, 'null'), STORAGE_KEY);
      await p.goto(base + '/prep/start');
      await p.waitForSelector('#st-q1:not([hidden])');
      await p.click('#st-next');
      await p.click(`#st-q2 label:has(input[value="${imp}"])`); await p.click('#st-next');
      await p.click('#st-q3 label:has(input[value="see"])'); await p.click('#st-next');
      await p.waitForSelector('#st-done:not([hidden])');
      await p.evaluate(([k, v]) => { localStorage.setItem(k, v); localStorage.setItem('acct_last_used_v1', String(Date.now())); }, [STORAGE_KEY, sessionJson()]);
      await p.reload();
      await p.waitForURL(/\/prep\/[A-Za-z0-9]+\/\d/, { timeout: 20000 });
      await ready(p);
      return p;
    };
    const a = await start('later');
    check(`I ${name}：「あとで」の人には取り込みの案内が出ない`, await hint(a) !== 'import', await hint(a));
    await a.context().close();
    const p = await start('yes');
    check(`I ${name}：「取り込む」の人が最初に開いた画面に出る（順路の案内とは重ならない）`, await hint(p) === 'import' && await p.locator('#cmp-hint [data-hint="import"]').count() === 1, await hint(p));
    await shot(p, `import-${name}`);
    await p.click('#cmp-hint [data-hint="import"]');
    check(`I ${name}：ボタンで、いつもの取り込みのポップアップが開く`, await p.locator('.cmp-mine-in').isVisible());
    await p.fill('.cmp-mine-label', 'わたしの訳'); await p.fill('.cmp-mine-in', '1 一節の文\n2 二節の文');
    await p.locator('.cmp-mpop-dlg button:text-is("取り込む"), .cmp-mpop-dlg [data-mine="import"]').first().click();
    await p.waitForTimeout(600);
    check(`I ${name}：取り込むと消え、印も消える`, await hint(p) === '' && await p.evaluate((k) => localStorage.getItem(k), KEY) === null, await hint(p));
    await p.reload(); await ready(p);
    check(`I ${name}：開き直しても出ない`, await hint(p) !== 'import', await hint(p));
    await p.context().close();
    const x = await open(o, { [KEY]: '1' }); await ready(x);
    await x.click('#cmp-hint [data-hint="close"]'); const gone = await hint(x);
    await x.reload(); await ready(x);
    check(`I ${name}：× で閉じると、次からも出ない`, gone === '' && await hint(x) !== 'import', gone);
    check(`I ${name}：画面のエラーなし`, !p.errors.length && !x.errors.length, [p.errors, x.errors]);
    await x.context().close();
  },
  async G([name, o]) {
    const sp = !!o.mobile, p = await open(o, { ...SEEN, [KEY]: '1' }); await ready(p);
    const nav = () => p.evaluate(() => ['#cmp-mnav', '#cmp-dockl'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); }));
    const top = (q) => p.evaluate((s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return e.contains(t); }, q);
    const n0 = await nav();
    if (sp) await p.click('[data-act="settings"]'); else await p.click('.cmp-view-b');
    const e = await p.evaluate(() => [...document.querySelectorAll('a, button')].filter((x) => x.checkVisibility() && /^使い方/.test(x.textContent.trim())).length);
    check(`G ${name}：使い方の入口は1つ`, e === 1, e);
    await p.locator('[data-act="guide"]:visible').click();
    await p.waitForSelector('.guide-mode');
    const titles = [];
    for (let i = 0; i < 6; i++) {
      await p.waitForTimeout(150);
      titles.push(await p.textContent('.gm-title'));
      if (sp) {
        const g = await p.evaluate(() => { const f = document.querySelector('.gm-foot').getBoundingClientRect(), b = document.querySelector('.gm-body'), N = document.querySelector('#cmp-mnav').getBoundingClientRect(); return { above: f.bottom <= N.top, over: getComputedStyle(b).overflowY, end: innerHeight - N.bottom }; });
        check(`G ${name}：${i + 1}段目　ナビは下端のまま動かず、隠れない。案内はその上`, JSON.stringify(await nav()) === JSON.stringify(n0) && g.above && g.end <= 40 && await top('#cmp-mnav [data-pnav="export"]') && await top('[data-act="settings"]'), { n0, n: await nav(), g });
      }
      if (i === 0) await shot(p, `guide-${name}`);
      if (i < 5) await p.click('.gm-next');
    }
    check(`G ${name}：6段（箇所・語と節・命題とアウトライン・記録・書き出し・手元の訳）`, titles.join() === '箇所を開く,語と節を見る,命題とアウトラインを書く,記録する,書き出す,手元の訳を取り込む', titles);
    check(`G ${name}：横にはみ出さない`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (sp) {
      /* 本文は、案内を出したままでも最後まで送れる */
      const q = await open(o, SEEN, '/prep/jhn/1'); await ready(q);
      await q.click('[data-act="settings"]'); await q.click('[data-act="guide"]'); await q.waitForTimeout(300);
      const last = await q.evaluate(() => { const b = document.querySelector('.cmp-pane[data-unit="read"] .cmp-page, .cmp-pane[data-unit="read"] .cmp-body'); b.scrollTop = b.scrollHeight; const w = [...b.querySelectorAll('.gk-word')].pop().getBoundingClientRect(); return { word: w.bottom, pill: document.querySelector('#cmp-pn').getBoundingClientRect().top }; });
      check(`G ${name}：本文は最後の語まで、案内の上に出せる`, last.word <= last.pill, last);
      await q.context().close();
      await p.locator('.gk-word').first().tap(); await p.waitForTimeout(500);
      const hid = await p.locator('.guide-mode').isVisible();
      await p.evaluate(() => document.querySelector('#cmp-pn [data-pn="dict"]').click()); await p.waitForTimeout(500);
      check(`G ${name}：語を押すと辞書が出て案内は隠れ、閉じると戻る`, !hid && await p.locator('.guide-mode').isVisible());
    }
    await p.click('.gm-close');
    check(`G ${name}：閉じると、元の配置に戻る`, await p.locator('.guide-mode').count() === 0 && JSON.stringify(await nav()) === JSON.stringify(n0) && await p.evaluate(() => document.documentElement.className.indexOf('guide-') < 0));
    /* 下書きの取り込み先（手元の訳を持ち込む）が、書いてあるとおりの所にある */
    if (sp) await p.locator('.cmp-mat-b:visible, .cmp-tmenu-b:visible').last().click(); else await p.click('.cmp-pane[data-insp] [data-act="mats-open"]');
    await p.waitForTimeout(300);
    check(`G ${name}：案内どおりの所に「手元の訳を持ち込む」がある`, await p.locator('[data-act="mats-import"]:visible').count() === 1, await p.locator('[data-act="mats-import"]:visible').count());
    check(`G ${name}：画面のエラーなし`, !p.errors.length, p.errors);
    await p.context().close();
  },
  async T([name, o]) {
    const sp = !!o.mobile, p = await open(o, SEEN); await ready(p);
    const tabs = await p.evaluate((q) => [...document.querySelectorAll(q)].filter((x) => x.checkVisibility()).map((x) => x.textContent.trim()).join(), sp ? '#cmp-pn [data-pn]' : '[data-itab]');
    check(`T ${name}：タブの順`, tabs === (sp ? '比較,辞書,関連' : '比較,関連,辞書'), tabs);
    const now = () => p.evaluate(() => [window.__compare.state.panel, window.__compare.inspector().tab]);
    if (sp) check(`T ${name}：開いた直後は、パネルは閉じている`, (await now())[0] === null, await now());
    await p.locator('.gk-word').nth(4).click(); await p.waitForTimeout(600);
    check(`T ${name}：語を押すと辞書`, (await now())[sp ? 0 : 1] === 'dict', await now());
    if (sp) for (const [k, l] of [['cmp', '比較'], ['xref', '関連'], ['dict', '辞書']]) { await p.click(`#cmp-pn [data-pn="${k}"]`); await p.waitForTimeout(300); check(`T ${name}：「${l}」の中身は今までどおり`, (await now())[0] === k && await p.locator(`#cmp-pn .cmp-pane[data-unit="${k === 'cmp' ? 'text' : k}"]`).count() === 1, await now()); }
    await p.context().close();
  },
  async B([name, o]) {
    const at = `?ws=${ID}`;
    await Promise.all([['用例', JHN + at + '#t=1.5&open=use', /\/prep\/JHN\/1\/1-3\?ws=aaaaaaaaaa(#t=1\.5)?$/i, 'n43001001005'], ['語の詳細', JHN + at + '#t=1.5&open=word', /\/prep\/JHN\/1\/1-3\?ws=aaaaaaaaaa(#t=1\.5)?$/i, 'n43001001005'],
      ['書き出す', JHN + at + '#open=export', /\/prep\/JHN\/1\/1-3\?ws=aaaaaaaaaa$/i, null], ['背景と証言', '/prep/MAT/11#open=wit&id=PL-T1-0063', /\/prep\/MAT\/11(\?ws=\w+)?$/, null]].map(async ([kind, url, want, vid]) => {
      const p = await open(o, SEEN, url);
      await p.waitForSelector('[data-solo-back]', { timeout: 30000 }); await p.waitForTimeout(1500);
      const s = await p.evaluate(() => { const a = [...document.querySelectorAll('[data-solo-back]')].filter((x) => x.checkVisibility()), r = a[0].getBoundingClientRect(); return { n: a.length, t: a[0].textContent, h: r.height, y: r.top, hit: a[0].contains(document.elementFromPoint(r.x + 8, r.y + r.height / 2)), over: document.documentElement.scrollWidth > innerWidth }; });
      check(`B ${name}・${kind}：戻る操作が先頭に1つ（44px）`, s.n === 1 && s.t === '← ワークスペースへ' && s.h >= 44 && s.y < 20 && s.hit && !s.over, s);
      await p.click('[data-solo-back]'); await p.waitForTimeout(300); await ready(p);
      const z = await p.evaluate(() => ({ url: location.pathname + location.search + location.hash, vid: window.__compare.state.selVid, back: document.querySelector('#cmp-soloback').checkVisibility(), place: document.querySelector('.cmp-barplace, #cmp-pn .cmp-place-b').checkVisibility() }));
      check(`B ${name}・${kind}：押すと、その箇所・そのワークスペースの画面へ`, want.test(z.url) && (z.vid || null) === vid && !z.back && z.place, z);
      check(`B ${name}・${kind}：画面のエラーなし`, !p.errors.length, p.errors);
      await p.context().close();
    }));
  },
  async R([name, o]) {
    const p = await open(o, SEEN, JHN + '#t=1.5&open=use');
    await p.locator('#cmp-lookup .app-btn--primary').first().click({ timeout: 60000 });
    await p.waitForSelector('.cmp-lk-r [data-lk="rec"]:not([disabled])', { timeout: 60000 });
    const r = await p.evaluate(() => { const c = (e) => { const s = getComputedStyle(e), b = e.getBoundingClientRect(); return { t: e.textContent.trim(), line: s.textDecorationLine, border: parseFloat(s.borderTopWidth), h: Math.round(b.height), right: Math.round(e.closest('.cmp-lk-r') ? e.closest('.cmp-lk-r').getBoundingClientRect().right - b.right : 0) }; };
      return { rec: [...document.querySelectorAll('.cmp-lk-r [data-lk="rec"]')].map(c), pin: [...document.querySelectorAll('[data-lk="pin"]')].filter((x) => x.checkVisibility()).map(c), rows: document.querySelectorAll('.cmp-lk-r').length }; });
    check(`R ${name}：用例ごとの「＋ 記録する」は、行に1つの枠のあるボタン（右端・44px・下線なし）`, r.rec.length === r.rows && r.rec.every((x) => x.t === '＋ 記録する' && x.border > 0 && x.line === 'none' && x.h >= 44 && x.right < 4), r);
    check(`R ${name}：上は「探し方を保存」1つ`, r.pin.length === 1 && r.pin[0].t === '探し方を保存', r.pin);
    await p.click('[data-lk="pin"]'); await p.waitForTimeout(400);
    check(`R ${name}：押すと「保存済み」。行の記録は変わらない`, /保存済み/.test(await p.textContent('[data-lk="pin"]')) && await p.locator('.cmp-lk-r [data-lk="rec"]:text-is("＋ 記録する")').count() === r.rows);
    await p.context().close();
  } };
  try {
    for (const size of SIZES) await Promise.all(ONLY.map((k) => run[k](size).catch((e) => check(`${k} ${size[0]}：最後まで進む`, false, String(e).slice(0, 400)))));
  } finally { await browser.close(); srv.close(); }
  const bad = results.filter((x) => !x).length;
  console.log(`\n${results.length - bad}/${results.length} PASS`);
  process.exit(bad ? 1 : 0);
})();
