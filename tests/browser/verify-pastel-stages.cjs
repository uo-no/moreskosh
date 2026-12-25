#!/usr/bin/env node
/**
 * verify-pastel-stages.cjs — PasteL の著者ごとの5段階（キュー #851）のブラウザ検証。Supabase は横取りする（実プロジェクトには接続しない）。
 *   1. 集まったもの：段階の違う著者を並べ、姿と棚の形が段階ごとに変わること。PC 幅と iPhone 幅ではみ出さないこと
 *   2. 数字・バッジ・説明文を出さないこと。全部集まった著者だけに、実際の引用が1つ、下訳の状態と出典つきで出ること
 *   3. 知らせ：保存されて段階が上がったときだけ1行。上がらない・保存に失敗・未ログインでは出ない
 * 実行：node tests/browser/verify-pastel-stages.cjs（SHOTS=<dir> で画像を保存）
 */
'use strict';
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const { serve } = require('./lib/pdf-static-server.cjs');
const { STORAGE_KEY, USER, SB, sessionJson } = require('./lib/account-session.cjs');
const PUB = path.join(__dirname, '../../public');
const mod = (f) => { const m = { exports: {} }; new Function('module', fs.readFileSync(path.join(PUB, f), 'utf8'))(m); return m.exports; };
const PI = mod('app/pastel/pastel-index.js'), C = mod('app/pastel/pastel-collection.js');
const json = (f) => JSON.parse(fs.readFileSync(path.join(PUB, 'assets/data/pastel', f + '.json'), 'utf8'));
const ix = json('index');
let ng = 0;
const check = (name, ok, detail) => { if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? '  — ' + detail : ''}`); };

const idsOf = (key) => Object.keys(ix.excerpts).filter((id) => ix.docs[ix.excerpts[id][0]].author_en === key);
let no = 0;
/* 抜粋 ID を20件ずつの行にする（1行の上限は DB と同じ20件） */
function rowsOf(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 20) {
    no++;
    out.push({ id: `00000000-0000-4000-8000-${String(no).padStart(12, '0')}`, user_id: USER.id, book: 'LUK', chapter: 1 + (no % 24), verse: null, verse_end: null, body: '貼った文', head: '貼った文', created_at: '2026-12-24T01:00:00Z', updated_at: '2026-12-24T01:00:00Z',
      quotes: ids.slice(i, i + 20).map((id) => ({ id, status: 'draft_unconfirmed', grade: 'A' })) });
  }
  return out;
}
/* その段階の境目ちょうどの件数 */
const count = (key, stage) => { const n = idsOf(key).length; return stage === 1 ? 1 : Math.ceil(n * [0, 0, 0.1, 0.4, 0.8, 1][stage]); };
const at = (key, stage) => rowsOf(idsOf(key).slice(0, count(key, stage)));

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const errors = [];
  async function open(be, opts) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
    ctx.setDefaultTimeout(10000);
    await ctx.route(SB + '/**', async (route) => {
      const req = route.request(), t = new URL(req.url()).pathname.replace('/rest/v1/', '');
      const headers = { 'access-control-allow-origin': '*', 'access-control-expose-headers': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
      const send = (status, body) => route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (t !== 'pastel_pastes') return send(200, /^rpc/.test(t) ? false : []);
      if (req.method() === 'GET') { const u = new URL(req.url()), o = +(u.searchParams.get('offset') || 0); return send(200, be.rows.slice(o, o + +(u.searchParams.get('limit') || 1000))); }
      if (be.fail) return send(500, { message: 'x' });
      const row = { user_id: USER.id, verse_end: null, created_at: '2026-12-25T01:00:00Z', updated_at: '2026-12-25T01:00:00Z', ...req.postDataJSON() };
      be.rows.unshift(row);
      return send(200, /vnd\.pgrst\.object/.test(req.headers().accept || '') ? row : [row]);
    });
    if (!be.out) await ctx.addInitScript(({ key, s }) => { try { localStorage.setItem(key, s); const n = String(Date.now()); localStorage.setItem('acct_last_used_v1', n); localStorage.setItem('acct_last_touch_v1', n); } catch (_) { /* about:blank */ } }, { key: STORAGE_KEY, s: sessionJson() });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base + '/pastel');
    await page.waitForFunction(() => window.PastelSave && !window.PastelSave.state.checking);
    return { ctx, page };
  }
  const fits = (pg) => pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const shot = async (pg, name) => { if (process.env.SHOTS) await pg.locator('#pl-coll-body').screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); };
  const stages = (pg) => pg.$$eval('#pl-coll details[data-author]', (l) => Object.fromEntries(l.map((d) => [d.dataset.author, +d.closest('li').dataset.stage])));

  /* 1・2. 段階を並べる */
  const PLAN = { 'Origen': 1, 'Clement of Alexandria': 2, 'Justin Martyr': 3, 'Irenaeus of Lyons': 4, 'Clement of Rome': 5, 'Didache (anonymous)': 3, 'Polycarp of Smyrna': 5, 'Josephus': 3 };
  const rows = Object.entries(PLAN).flatMap(([k, s]) => at(k, s));
  for (const [name, opts] of [['PC', { deviceScaleFactor: 2 }], ['iPhone', { ...devices['iPhone 13'], defaultBrowserType: undefined }]]) {
    const { ctx, page } = await open({ rows }, opts);
    await page.click('#pl-door'); await page.waitForSelector('#pl-rows');
    const got = await stages(page);
    check(`1 ${name}：境目ちょうどの件数で、その段階になる`, Object.entries(PLAN).every(([k, s]) => got[k] === s) && Object.keys(got).length === Object.keys(PLAN).length, JSON.stringify(got));
    const pic = await page.$$eval('#pl-coll details[data-author]', (l) => l.map((d) => { const f = d.querySelector('.pl-figure'), s = d.querySelector('.pl-shelf'), r = s.getBoundingClientRect(), g = f && f.lastElementChild.getBoundingClientRect(); return { key: d.dataset.author, stage: +d.closest('li').dataset.stage, h: g && g.height, shelf: s.innerHTML, fill: [...s.querySelectorAll('[data-fill]')].reduce((n, x) => n + +x.getAttribute('width'), 0) / 192, color: getComputedStyle(s).color, inside: r.right <= d.closest('li').getBoundingClientRect().right && r.width > 200 }; }));
    const steps = PLAN && ['Origen', 'Clement of Alexandria', 'Justin Martyr', 'Irenaeus of Lyons', 'Clement of Rome'].map((k) => pic.find((p) => p.key === k));
    check(`1 ${name}：段階が進むほど、姿が大きくなり、棚が割合どおりに埋まる`, steps.every((p, i) => !i || (p.h > steps[i - 1].h && p.fill > steps[i - 1].fill)) && pic.every((p) => Math.abs(p.fill - count(p.key, p.stage) / idsOf(p.key).length) < 0.001), JSON.stringify(steps.map((p) => [p.h, p.fill])));
    const jos = pic.find((p) => p.key === 'Josephus');
    check(`1 ${name}：ヨセフスは砂色の棚だけで、姿は無く、教父の一覧に混ざらない`, jos.h == null && jos.color === 'rgb(179, 150, 104)' && steps.every((p) => p.color === 'rgb(42, 103, 159)') && (await page.locator('.pl-fathers details[data-author="Josephus"]').count()) === 0 && (await page.locator('.pl-josephus details[data-author]').count()) === 1);
    check(`1 ${name}：棚がカードに収まり、横にはみ出さない`, pic.every((p) => p.inside) && (await fits(page)));
    await page.waitForFunction(() => [...document.querySelectorAll('.pl-rep .pl-quote')].every((x) => x.classList.contains('is-ready')));
    const reps = await page.$$eval('.pl-rep', (l) => l.map((x) => ({ key: x.closest('li').querySelector('details').dataset.author, id: x.dataset.rep, ja: x.querySelector('.pl-quote').textContent, text: x.textContent })));
    check(`2 ${name}：全部集まった著者だけに、代表の引用が1つ、実際の訳文・未確認の下訳・出典つきで出る`, reps.map((r) => r.key).sort().join() === 'Clement of Rome,Polycarp of Smyrna'
      && reps.every((r) => { const e = C.representative(PI, ix, r.key); return r.id === e.id && r.ja === json(e.file).ja[e.id] && r.text.includes('未確認の下訳') && r.text.includes('出典 ' + e.source) && r.text.includes('CC BY-SA 4.0'); }));
    const words = await page.evaluate(() => { const c = document.getElementById('pl-coll-body').cloneNode(true); c.querySelectorAll('.pl-quote, .pl-row-t, .pl-src, .pl-era').forEach((x) => x.remove()); return c.textContent; });
    check(`2 ${name}：件数・割合・順位・バッジ・段階の説明が無い`, !/％|%|点|位|段階|レベル|バッジ|達成|\d+\s*\/\s*\d+|\d+件/.test(words) && (await page.locator('#pl-coll img, #pl-coll .app-badge, #pl-coll svg text').count()) === 0);
    check(`2 ${name}：まだ出会っていない教父には、姿も棚も出さない`, (await page.locator('.pl-rest svg').count()) === 0 && (await page.locator('.pl-rest li').count()) > 0);
    await shot(page, 'stages-' + name);
    const top = page.locator('details[data-author="Clement of Rome"]');
    await top.locator('summary').click();
    const rep = reps.find((r) => r.key === 'Clement of Rome');
    check(`2 ${name}：代表の引用の全文は、同じカードの棚の中にある`, (await top.locator(`.pl-quote[data-ja="${rep.id}"]`).count()) === 1 && (await fits(page)));
    await ctx.close();
  }

  /* すべての教父とヨセフスを、同じ段階にそろえて見る */
  const all = [...new Set(Object.values(ix.docs).map((d) => d.author_en))];
  await Promise.all([1, 2, 3, 4, 5].map(async (s) => {
    const { ctx, page } = await open({ rows: all.flatMap((k) => at(k, s)) }, { ...devices['iPhone 13'], defaultBrowserType: undefined });
    await page.click('#pl-door'); await page.waitForSelector('#pl-rows');
    const got = await stages(page);
    /* 1件だけで上の段階に入る、母数の小さい著者は、その段階になる */
    check(`1 全員を段階${s}の件数にそろえる（iPhone 幅ではみ出さない）`, all.every((k) => got[k] === C.stageOf(count(k, s), idsOf(k).length) && got[k] >= s) && (await fits(page)), JSON.stringify(got));
    await shot(page, 'stage-all-' + s);
    await ctx.close();
  }));

  /* 3. 知らせ。ヨハネ 1:1–14 に出るオリゲネスの抜粋を1つだけ残し、あと1件で 10% にする */
  const TEXT = '手元の翻訳の目印\nことばは神であった。\nヨハネ 1:1–14';
  const shown = PI.select(ix, 'JHN', 1, 1, 14).fathers;
  const mine = new Set(shown.filter((e) => e.author_en === 'Origen').map((e) => e.id));
  const near = idsOf('Origen').filter((id) => !mine.has(id)).slice(0, count('Origen', 2) - 1);
  const others = [...new Set(shown.map((e) => e.author_en))].filter((k) => k !== 'Origen').flatMap((k) => rowsOf(idsOf(k)));
  check('3 前提：この箇所にオリゲネスが出る', mine.size > 0);
  const paste = async (pg) => { if (await pg.locator('#pl-again').isVisible()) await pg.click('#pl-again'); await pg.fill('#pl-input', TEXT); await pg.click('#pl-go'); await pg.waitForFunction(() => !document.getElementById('pl-go').disabled && document.getElementById('pl-save-t').textContent !== '保存しています'); };
  const line = async (pg) => ((await pg.locator('#pl-grown').isVisible()) ? pg.textContent('#pl-grown') : '');
  {
    const be = { rows: rowsOf(near).concat(others), fail: true };
    const { ctx, page } = await open(be, { ...devices['iPhone 13'], defaultBrowserType: undefined });
    await paste(page);
    check('3 保存に失敗したら、知らせない', (await page.textContent('#pl-save-t')) === '保存できませんでした' && !(await line(page)));
    be.fail = false;
    await page.click('#pl-save-go'); await page.waitForFunction(() => document.getElementById('pl-save-t').textContent === '保存しました');
    check('3 保存されて段階が上がったら、1行だけ知らせる', (await line(page)) === 'オリゲネスの姿がはっきりしてきました' && !(await page.locator('#pl-first').isVisible()) && (await fits(page)), await line(page));
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, 'grown-iPhone.png') });
    await paste(page);
    check('3 同じ箇所をもう一度貼っても、知らせない', !(await line(page)));
    check('3 /pastel に増えた入口・ボタンは無い', (await page.locator('a[href="#collection"], a[href="#paste"]').count()) === 1);
    await ctx.close();
  }
  {
    const { ctx, page } = await open({ rows: [], out: true });
    await paste(page);
    check('3 未ログインでは、知らせない', !(await line(page)) && !(await page.locator('#pl-save').isVisible()));
    await ctx.close();
  }

  /* キャラの見本（#852）。ログインなしで開け、検索に載せない */
  for (const [name, opts] of [['PC', {}], ['iPhone', { ...devices['iPhone 13'], defaultBrowserType: undefined }]]) {
    const ctx = await browser.newContext(opts), page = await ctx.newPage(), out = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('request', (r) => { if (!r.url().startsWith(base)) out.push(r.url()); });
    await page.goto(base + '/pastel?characters');
    const v = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('i')), color = (k) => { probe.style.color = `var(${k})`; return getComputedStyle(probe).color; };
      const root = [...document.styleSheets].flatMap((s) => [...s.cssRules]).filter((r) => r.style).flatMap((r) => [...r.style]).filter((k) => k.startsWith('--pastel-fig-'));
      const ok = new Set(root.map(color));
      return { colors: ok.size, stray: [...document.querySelectorAll('.pl-char path')].filter((x) => !ok.has(getComputedStyle(x).fill)).length, small: [...document.querySelectorAll('.is-small .pl-char')].map((x) => x.getBoundingClientRect().width), n: document.querySelectorAll('.is-large .pl-char').length, robots: (document.querySelector('meta[name=robots]') || {}).content };
    });
    check(`4 ${name}：見本に5段階と32px の表示が並び、画面に出た色がすべて定義の29色`, v.n % 5 === 0 && v.n > 0 && v.small.length === v.n && v.small.every((w) => w === 32) && v.colors === 29 && v.stray === 0, JSON.stringify(v));
    /* 骨格の実測（段階2。画布は 100×100）。部位は data-part。太さは、面の内側に入る一番大きい円の直径 */
    const m = await page.evaluate(() => [...document.querySelectorAll('.is-large .pl-char[data-stage="2"]')].map((c) => {
      const of = (k) => [...c.querySelectorAll(`.pf-base [data-part="${k}"], .pf-face [data-part="${k}"], .pf-item [data-part="${k}"]`)];
      const box = (x) => { const b = x.getBBox(); return { x: b.x, y: b.y, w: b.width, h: b.height, end: b.y + b.height }; };
      const thick = (el) => {
        const b = el.getBBox(), L = el.getTotalLength(), edge = Array.from({ length: 160 }, (_, i) => el.getPointAtLength(L * i / 160)); let max = 0;
        for (let x = b.x; x <= b.x + b.width; x += 0.2) for (let y = b.y; y <= b.y + b.height; y += 0.2) if (el.isPointInFill(new DOMPoint(x, y))) max = Math.max(max, Math.min(...edge.map((q) => Math.hypot(q.x - x, q.y - y))));
        return max * 2;
      };
      const [head] = of('head').map(box), [body] = of('body').map(box), [foot] = of('foot').map(box), t = (foot.end - head.y) / 10, pupils = of('pupil').map(box);
      return { ratio: [head.h / t, (body.end - head.end) / t, (foot.end - body.end) / t], headW: head.w, headH: head.h / t / 10, foot: foot.end, limbs: of('arm').concat(of('leg')).map(thick), hands: of('hand').map((x) => box(x).w),
        eyes: of('eye').map(box).map((e, i) => ({ tall: e.h / e.w, w: e.w / head.w, h: e.h / head.w, pupil: pupils[i].w / e.w, inside: pupils[i].x >= e.x && pupils[i].x + pupils[i].w <= e.x + e.w && pupils[i].y >= e.y && pupils[i].end <= e.end })), lights: of('light').length };
    }));
    const every = (f) => m.length > 0 && m.every(f), near = (x, want, d) => Math.abs(x - want) <= d, within = (x, a, b) => x >= a && x <= b, d = JSON.stringify(m);
    check(`4 ${name}：頭：胴：脚＝7：2：1、頭の幅は画布の68〜75%・高さは全高の60〜70%、足元は下から15%`, every((k) => k.ratio.every((x, i) => near(x, [7, 2, 1][i], 0.2)) && within(k.headW, 68, 75) && within(k.headH, 0.6, 0.7) && near(k.foot, 85, 0.3)), d);
    check(`4 ${name}：白目は縦長（1.3〜1.5：1）で、幅は頭の14〜18%・高さは20〜25%。瞳は白目の幅の半分ほどで白目の中、光の点は1つずつ`, every((k) => k.eyes.length === 2 && k.lights === 2 && k.eyes.every((e) => within(e.tall, 1.3, 1.5) && within(e.w, 0.14, 0.18) && within(e.h, 0.2, 0.25) && near(e.pupil, 0.5, 0.06) && e.inside)), d);
    check(`4 ${name}：腕2本・脚2本の太さは画布の4%以下、手は小さい`, every((k) => k.limbs.length === 4 && k.limbs.every((w) => within(w, 2, 4)) && k.hands.length === 2 && k.hands.every((w) => w <= 8)), d);
    check(`4 ${name}：はみ出さない・外部への通信なし・noindex`, (await fits(page)) && !out.length && v.robots === 'noindex');
    await ctx.close();
  }

  check('画面のエラーなし', !errors.length, errors.slice(0, 3).join(' / '));
  await browser.close();
  srv.close();
  console.log(ng ? `\n${ng} 件 FAIL` : '\nすべて PASS');
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
