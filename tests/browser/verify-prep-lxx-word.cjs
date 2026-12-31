#!/usr/bin/env node
/**
 * verify-prep-lxx-word.cjs — 七十人訳の語の詳細（キュー #758）のブラウザ検証
 *
 * 全部の語の出し分けと数は scripts/lxx-swete/verify-words.cjs が見る。ここでは画面を見る。
 *   A. 語の種類ごとの中身（形態・新約での語義・冠詞・代名詞・固有名詞・未割り当て・推定・未付与・態の同形）
 *   B. 開け閉め・別の語・キーボード・遅延読み込み・箇所の移動
 *   C. 取得に失敗したとき
 *   D. 1節ずつの面、ヘブライ語の語の詳細との入れ替わり
 *   E. スマホ幅
 * 実行：node tests/browser/verify-prep-lxx-word.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { openTab } = require('./lib/prep-mobile-nav.cjs');
const { signInContext, SB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const PUB = path.join(ROOT, 'public');
const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const J = (f) => JSON.parse(fs.readFileSync(path.join(PUB, f), 'utf8'));
const LXX = (b, c) => J(`assets/data/lxx-swete/${b}/${c}.json`);
const READ = { compare_ot_read_v1: 'lxx:swete' };
const NOTE = '新約聖書での語義の一覧です。この箇所への割り当てではありません。';

(async () => {
  const srv = await serve(); const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 }).then(() => page.waitForTimeout(250));
  async function open(url, o = {}) {
    const ctx = await browser.newContext(o.phone ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } : { viewport: { width: 1400, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    await ctx.addInitScript((st) => { for (const [k, v] of Object.entries(st)) if (localStorage.getItem(k) == null) localStorage.setItem(k, JSON.stringify(v)); }, o.store || READ);
    await signInContext(ctx);
    await ctx.route(SB + '/**', (route) => {
      const u = route.request().url(); const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (route.request().method() !== 'GET' || !o.owner) return route.fallback();
      if (/\/rest\/v1\/red_edition_access(\?|$)/.test(u)) return route.fulfill({ status: 200, contentType: 'application/json', headers: h, body: '[{"user_id":"owner"}]' });
      const m = /\/storage\/v1\/object\/red-edition\/DEU\/(\d+\.json)/.exec(u);
      if (m) return route.fulfill({ status: 200, contentType: 'application/json', headers: h, body: fs.readFileSync(path.join(ROOT, 'hebrew', 'dist', 'DEU', m[1]), 'utf8') });
      return route.fallback();
    });
    if (o.route) await o.route(ctx);
    const page = await ctx.newPage(); page.errors = []; page.got = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('request', (r) => { const m = /(lxx-swete\/sense-index|igsd\/lemmas\/G\d+)/.exec(r.url()); if (m) page.got.push(m[1]); });
    await page.goto(base + url); await settle(page);
    return { ctx, page };
  }
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const tap = async (page, id) => { await page.click(`[data-lxx-w="${id}"]`); await page.waitForFunction(() => !document.querySelector('[data-lxx-s="wait"]')); await page.waitForTimeout(50); };
  const see = (page) => page.evaluate(() => { const d = document.querySelector('.cmp-lxx-d'); if (!d) return null; const q = (s) => [...d.querySelectorAll(s)];
    return { src: d.dataset.lxxSrc, w: d.querySelector('.cmp-lxx-dw').textContent, at: d.querySelector('.red-d-at').textContent, dt: q('dt').map((x) => x.textContent).join(), dd: q('dd').map((x) => x.textContent.trim()), h: q('h3').map((x) => x.textContent).join(), s: q('[data-lxx-s]').map((x) => x.dataset.lxxS).join(), sense: q('.cmp-lxx-sg li b').map((x) => x.textContent), link: q('.cmp-lxx-sg a').map((x) => x.getAttribute('href')).join(), t: d.textContent, on: [...new Set([...document.querySelectorAll('[data-lxx-w].on')].map((x) => x.dataset.lxxW))].join() }; });
  /* 章の中で条件に合う最初の語 */
  const find = (b, c, f) => { for (const v of LXX(b, c).verses) { const i = v.w.findIndex(f); if (i >= 0) return `${c}:${v.v}/${i}`; } return null; };
  const labels = (s) => J(`assets/data/igsd/lemmas/${s}.json`).senses.map((x) => x.label).join();

  const partA = async () => {
    const { ctx, page } = await open('/prep/GEN/1');
    check('B 開いただけでは語義の索引も見出しも取得しない。詳細も出ない', !page.got.length && !(await see(page)));
    await tap(page, '1:1/4'); let s = await see(page);
    check('A θεὸς：語形・見出し語・形態と「新約での語義」。割り当てでない旨と語ページへのリンク', s.w === 'θεὸς' && s.at === '七十人訳 1:1' && s.dt === '見出し語,形態' && s.dd.join() === 'θεός,名詞／主格／男性／単数' && s.h === '新約での語義' && s.t.includes(NOTE) && s.sense.join() === labels('G2316') && s.link === '/ja/word/G2316/' && s.on === '1:1/4', JSON.stringify(s).slice(0, 200));
    check('B 押した語の分だけ取得する', page.got.sort().join() === 'igsd/lemmas/G2316,lxx-swete/sense-index', page.got.join());
    await shot(page, 'pc-gen-1-theos');
    await tap(page, '1:1/3'); s = await see(page);
    check('A 冠詞：品詞と形態だけ。語義の欄は出ない。別の語を押すと入れ替わる', s.w === 'ὁ' && s.dd[1] === '冠詞／主格／男性／単数' && !s.s && !s.h && s.on === '1:1/3' && (await page.$$('.cmp-lxx-d')).length === 1);
    await shot(page, 'pc-gen-1-article');
    await tap(page, find('GEN', '1', (w) => w[2] === 'A' && w[3] === 'γίγνομαι')); s = await see(page);
    check('A γίγνομαι：表記の違う見出し（γίνομαι）の語義が引ける。見出し語は出典のまま', s.dd[0] === 'γίγνομαι' && s.link === '/ja/word/G1096/' && /γίνομαι/.test(s.t));
    await tap(page, find('GEN', '1', (w) => w[2] === 'A' && w[4][0] === 'p' && !/^(πᾶς|ἄλλος|ἕτερος|ἕκαστος|ἅπας)$/.test(w[3]))); s = await see(page);
    check('A 真の代名詞：語義の欄は出ない', /^代名詞/.test(s.dd[1]) && !s.s);
    /* 閉じる */
    await page.click('.cmp-lxx-d [data-lxx-d="close"]');
    check('B 閉じると詳細も語の印も消え、元の語（押した面）へ戻る', !(await see(page)) && !(await page.$('[data-lxx-w].on')) && await page.evaluate(() => !!document.activeElement.dataset.lxxW && document.activeElement.closest('.cmp-pane').dataset.idx === '0'));
    await page.keyboard.press('ArrowRight'); const at = await page.evaluate(() => document.activeElement.dataset.lxxW); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
    check('B キーボード：→で次の語、Enter で開く。Tab の止まり場は面ごとに1つ', (await see(page)).on === at && (await page.$$('.cmp-pane[data-idx="0"] [data-lxx-w][tabindex="0"]')).length === 1);
    await page.keyboard.press('Escape'); check('B #956：PC の Esc では語を外さない（新約と同じ）', !!(await see(page)));
    await page.click('.cmp-lxx-d [data-lxx-d="close"]');
    await tap(page, '1:1/4'); await page.click('[data-lxx-w="1:1/4"]'); check('B 同じ語をもう一度押すと閉じる', !(await see(page)));
    check('A エラーなし', !page.errors.length, page.errors.join('|')); await ctx.close();
  };
  const partA2 = async () => {
    const pick = async (b, c, f, name, test, sh) => {
      const id = find(b, c, f); if (!id) { check(name, false, '該当する語が無い'); return; }
      const { ctx, page } = await open(`/prep/${b}/${c}`); await tap(page, id); const s = await see(page);
      check(name, s && test(s) && !page.errors.length, `${b} ${id} ${s ? s.t.slice(0, 110) : ''}`); if (sh) await shot(page, sh); await ctx.close();
    };
    const sx = J('assets/data/lxx-swete/sense-index.json').senses;
    await Promise.all([
      pick('GEN', '5', (w) => w[2] === 'A' && w[3] === 'Σήθ', 'A 固有名詞：その旨だけ。語義は出ない', (s) => s.s === 'name' && /固有名詞です/.test(s.t) && !s.h, 'pc-gen-5-name'),
      pick('GEN', '1', (w) => w[2] === 'A' && w[4][0] === 'n' && !sx[w[3]] && !/^\p{Lu}/u.test(w[3]), 'A NTSDB に無い語：「語義は未割り当てです」', (s) => s.s === 'none' && /語義は未割り当てです/.test(s.t) && !s.h && s.dt === '見出し語,形態', 'pc-gen-1-none'),
      pick('GEN', '2', (w) => w[2] === 'B' && w[3].length === 1 && sx[w[3][0]], 'A 推定：札と説明。形態の欄は無い', (s) => s.src === 'guess' && s.dt === '見出し語' && /語形からの推定/.test(s.t) && /活用は出していません/.test(s.t), 'pc-gen-2-guess'),
      pick('GEN', '21', (w) => w[0] === 'ἐὰν' && w[2] === 'B' && w[3].length > 1, 'A 推定で候補が複数：並べて出し、1つに決めない', (s) => s.src === 'guess' && s.dd[0].includes('／'), 'pc-gen-21-guess-many'),
      pick('GEN', '4', (w) => w[2] === 'N', 'A 未付与：その旨を出す', (s) => s.src === 'none' && /見出し語と活用の情報が付いていません/.test(s.t) && !s.dt, 'pc-gen-4-noparse'),
      pick('GEN', '4', (w) => w[2] === 'P', 'A 未付与（大文字）：固有名詞とみられる旨を出す', (s) => s.src === 'name' && /固有名詞とみられる語です/.test(s.t) && !s.dt),
    ]);
    await Promise.all([
      pick('DEU', '28', (w) => w[0].startsWith('γεγραμμέν'), 'A 完了の中動・受動：どちらかに決めない', (s) => /完了／.*中動・受動同形／/.test(s.dd[1]), 'pc-deu-28-voice'),
      pick('GEN', '1', (w) => w[3] === 'εἷς', 'A εἷς は「一」の見出しに当たり、εἰς に当たらない', (s) => s.link === '/ja/word/G1520/'),
      pick('ECC', '1', (w) => w[3] === 'ματαιότης', 'A 伝道者の書（印刷版の書き取り）も同じに出る', (s) => s.src === 'tag' && s.h === '新約での語義'),
    ]);
    /* #760：追加分は1画面ずつ開く（並べて開くと C の読み込みの検査が時間切れになる） */
    for (const [b, c, l, st, sh] of [['GEN', '1', 'πᾶς', 'G3956', 'pc-gen-1-pas'], ['GEN', '2', 'ἕτερος', 'G2087'], ['GEN', '4', 'ἕκαστος', 'G1538'], ['GEN', '8', 'ἄλλος', 'G243'], ['DEU', '22', 'ἅπας', 'G537']]) {
      const f = (w) => w[2] === 'A' && w[3] === l && w[4][0] === 'p';
      const hit = [c, ...Array.from({ length: 50 }, (_, i) => String(i + 1))].find((n) => find(b, n, f));
      await pick(b, hit, f, `A ${l}（GLAUx では代名詞）：「新約での語義」と割り当てでない旨が出る`, (s) => /^代名詞／/.test(s.dd[1]) && s.h === '新約での語義' && s.t.includes(NOTE) && s.sense.join() === labels(st), sh);
    }
    await pick('GEN', '4', (w) => w[3] === 'οὗτος', 'A οὗτος：語義の欄は出ない', (s) => !s.s && !s.h);
    {
      let at = null; const f = (w) => !!w[4] && w[4].startsWith('v') && w[4][3] === 't' && w[4][5] === 'm';
      for (const { code } of J('assets/data/lxx-swete/meta.json').books) { for (const n of fs.readdirSync(path.join(PUB, 'assets/data/lxx-swete', code))) { const c = n.replace('.json', ''); if (/^\d+$/.test(c) && find(code, c, f)) { at = [code, c]; break; } } if (at) break; }
      await pick(at[0], at[1], f, 'A 未来完了の中動：「中動・受動同形」', (s) => /未来完了／中動・受動同形／/.test(s.dd[1]), 'pc-future-perfect');
    }
    const { ctx, page } = await open('/prep/PSA/23'); await tap(page, find('PSA', '22', (w) => w[3] === 'κύριος')); const s = await see(page);
    check('A 詩篇23篇：詳細の番号は七十人訳のもの（22篇）', /^七十人訳 22/.test(s.at), s.at);
    check('A #956：辞書の欄は「旧約の語義はまだありません」の1行', (await page.$$eval('.cmp-pane[data-unit="dict"] .red-nodict', (x) => x.map((e) => e.textContent))).join() === '旧約の語義はまだありません');
    await page.click('.cmp-vh[data-v="3"]'); check('A #956：節を選ぶと語が外れ、辞書の面は1行だけになる（新約と同じ）', !(await see(page)) && !(await page.$('[data-lxx-w].on')) && (await page.$eval('.cmp-pane[data-unit="dict"] .cmp-body', (b) => b.textContent.trim())) === '旧約の語義はまだありません');
    await page.evaluate(() => window.scrollTo(0, 0)); await ctx.close();
  };
  const partC = async () => {
    for (const [label, re] of [['索引', /sense-index\.json/], ['見出し', /igsd\/lemmas\/G2316\.json/]]) {
      const { ctx, page } = await open('/prep/GEN/1/1-3', { route: (c) => c.route(re, (r) => r.fulfill({ status: 500, body: '' })) });
      await tap(page, '1:1/4'); const s = await see(page);
      check(`C ${label}を読めないとき：見出し語と形態は出て、語義は「読み込めませんでした」（未割り当てとは出さない）`, s.dd.length === 2 && s.s === 'fail' && /語義を読み込めませんでした/.test(s.t) && !/未割り当て/.test(s.t), s.t.slice(0, 90));
      await ctx.unroute(re); await page.click('[data-lxx-w="1:1/4"]'); await tap(page, '1:1/4'); await page.waitForSelector('[data-lxx-s="senses"]', { timeout: 5000 }).catch(() => {});   /* 取り直しが終わるまで待つ */
      check(`C ${label}：開き直すと読み直す`, (await see(page)).s === 'senses'); await ctx.close();
    }
  };
  const partD = async () => {
    {   /* #956：詳細は「辞書」の列・タブに1つ。語の印は出ている面に付く */
      const { ctx, page } = await open('/prep/GEN/1/1-3');
      await tap(page, '1:1/4');
      const a = await page.evaluate(() => ({ tab: document.querySelector('.cmp-itab.on[data-itab]').dataset.itab, at: [...document.querySelectorAll('.cmp-lxx-d')].map((d) => d.closest('.cmp-pane').dataset.unit).join(), on: document.querySelectorAll('[data-lxx-w].on').length }));
      check('D 中央の語を押すと右が「辞書」になり、詳細はそこに1つだけ', a.tab === 'dict' && a.at === 'dict' && a.on === 1, JSON.stringify(a));
      await page.click('.cmp-itab[data-itab="cmp"]'); await settle(page);
      check('D 「比較」に戻すと、比較の面の同じ語にも印。詳細は本文の下には出ない', (await page.$$('[data-lxx-w].on')).length === 2 && !(await page.$('.cmp-lxx-d')));
      await ctx.close();
    }
    const { ctx, page } = await open('/prep/DEU/13/1-5', { owner: true }); await page.click('.cmp-itab[data-itab="cmp"]'); await settle(page);
    const toCmp = async () => { if (!(await page.$('.cmp-pane[data-unit="otcmp"]'))) { await page.click('.cmp-itab[data-itab="cmp"]'); await settle(page); } if (await page.$('.cmp-tmenu:not([hidden])')) { await page.keyboard.press('Escape'); await page.waitForTimeout(100); } };
    await toCmp();
    const id = await page.$eval('.cmp-lxx-row[data-v="1"] [data-lxx-w]', (x) => x.dataset.lxxW);
    await tap(page, id); check('D 1節ずつの面で押しても「辞書」に同じ詳細', !!(await see(page)));
    await toCmp();
    await page.click('.cmp-pane[data-unit="otcmp"] .red-w[data-red-w]'); await page.waitForTimeout(150);
    check('D ヘブライ語の語を押すと入れ替わる', !(await see(page)) && (await page.$$('.red-detail')).length === 1 && !(await page.$('[data-lxx-w].on')));
    await toCmp(); await tap(page, id); check('D 七十人訳の語へ戻すとヘブライ語の詳細は閉じる', !!(await see(page)) && (await page.$$('.red-detail')).length === 1 && !(await page.$('.red-w.on')));
    await shot(page, 'pc-deu-13-compare');
    await toCmp();
    if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane[data-insp] [data-act="mats-open"]');
    await page.click('input[name="cmp-otmat"][value="tr:BUN"]'); await settle(page);
    check('D 材料を変えて描き直しても、選んだ語の印はそのまま', (await page.$$eval('.cmp-pane[data-unit="otcmp"] [data-lxx-w].on', (x) => x.map((e) => e.dataset.lxxW))).join() === id);
    if (!(await page.$('.cmp-tmenu:not([hidden])'))) await page.click('.cmp-pane[data-insp] [data-act="mats-open"]');
    await page.click('input[name="cmp-otmat"][value="lxx:swete"]'); await settle(page);
    check('D 比較の七十人訳を外しても、中央が七十人訳なので語は残る', !(await page.$('.cmp-pane[data-unit="otcmp"] [data-lxx-w]')) && !!(await page.$('.cmp-pane[data-idx="0"] [data-lxx-w].on')) && !page.errors.length, page.errors.join('|')); await ctx.close();
  };
  const partE = async () => {
    const { ctx, page } = await open('/prep/GEN/1/1-5', { phone: true });
    const last = await page.$$eval('.cmp-lxx-row[data-v="3"] [data-lxx-w]', (x) => x[1].dataset.lxxW);
    await tap(page, last); let s = await see(page);
    const box = () => page.evaluate((id) => { const d = document.querySelector('.cmp-lxx-d').getBoundingClientRect(), w = document.querySelector(`[data-lxx-w="${id}"]`).getBoundingClientRect(); return { over: document.documentElement.scrollWidth - innerWidth, pt: Math.round(document.querySelector('#cmp-pn').getBoundingClientRect().top), dt: Math.round(d.top), db: Math.round(d.bottom), wb: Math.round(w.bottom), vh: innerHeight }; }, last);
    const b = await box();
    check('E スマホ：パネルの「辞書」に出て、横にはみ出さず、押した語が隠れない', !!s && b.over <= 0 && b.wb <= b.pt && b.dt >= b.pt && b.dt < b.vh, JSON.stringify(b)); await shot(page, 'phone-gen-1-read');
    await page.click('.cmp-lxx-d [data-lxx-d="close"]'); await openTab(page, 'cmp'); await settle(page);
    const f = await page.$eval('.cmp-page[data-v="1"] .cmp-lxx-row [data-lxx-w]', (x) => x.dataset.lxxW); await tap(page, f); s = await see(page);
    check('E スマホ：パネルの「比較」の頁で押しても「辞書」に出て、読み込みが終わる（#956）', !!s && !s.s.includes('wait') && !page.errors.length, page.errors.join('|')); await shot(page, 'phone-gen-1-compare'); await ctx.close();
  };
  const run = (n, f) => f().catch((e) => check(n + '（中断）', false, e.message.slice(0, 200)));
  await Promise.all([run('A', partA), run('A2', partA2), run('C', partC), run('D', partD), run('E', partE)]);
  await browser.close(); srv.close();
  const ng = results.filter((x) => !x).length; console.log(`\n${results.length - ng}/${results.length} PASS`); process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
