#!/usr/bin/env node
/**
 * verify-pastel-stages.cjs — PasteL の著者ごとの5段階（キュー #851）と、キャラ14体・証人の声・初めての出会い（#852）のブラウザ検証。Supabase は横取りする（実プロジェクトには接続しない）。
 *   1. 集まったもの：段階の違う著者を並べ、キャラと棚が段階ごとに変わること。まだ出会っていない人の名前が画面の裏にも無いこと。PC 幅と iPhone 幅ではみ出さないこと
 *   2. 数字・バッジ・説明文を出さないこと。80%からの著者だけに、実際の引用が1つ、下訳の状態と出典つきで出ること
 *   3. 知らせ：保存されて段階が上がったときだけ1行。上がらない・保存に失敗・未ログインでは出ない
 *   4. 見本（14体×5段階と32px）：色・骨格の実測
 *      案内役のロバ（#861）：骨格・足元・色と、16px・32px の実寸で耳・目・青が残ること
 *   5. 証人の声と場面：顔の列・切り替え・一行・ヨセフスの分離・全文へのスクロール・未ログイン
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
  const HIDDEN = [...new Map(Object.values(ix.docs).filter((d) => !(d.author_en in PLAN)).map((d) => [d.author_en, d])).values()];
  const rows = Object.entries(PLAN).flatMap(([k, s]) => at(k, s));
  await Promise.all([['PC', { deviceScaleFactor: 2 }], ['iPhone', { ...devices['iPhone 13'], defaultBrowserType: undefined }]].map(async ([name, opts]) => {
    const { ctx, page } = await open({ rows }, opts);
    await page.click('#pl-door'); await page.waitForSelector('#pl-rows');
    const got = await stages(page);
    check(`1 ${name}：境目ちょうどの件数で、その段階になる`, Object.entries(PLAN).every(([k, s]) => got[k] === s) && Object.keys(got).length === Object.keys(PLAN).length, JSON.stringify(got));
    const pic = await page.$$eval('#pl-coll details[data-author]', (l) => l.map((d) => { const s = [...d.querySelectorAll('.pl-shelf')], n = (k) => s.reduce((a, x) => a + ((x.querySelector(k) || { getAttribute: () => '' }).getAttribute('d').match(/M/g) || []).length, 0), c = d.querySelector('.pl-char'), w = c.querySelector('[data-part="water"]').getBBox(), r = s[0].getBoundingClientRect(); return { key: d.dataset.author, char: c.dataset.stage, name: c.getAttribute('aria-label'), water: w.height / 94, got: n('.is-got'), rest: n('.is-rest'), docs: s.length, color: getComputedStyle(s[0]).color, inside: r.right <= d.closest('li').getBoundingClientRect().right && r.width > 200 }; }));
    const steps = ['Origen', 'Clement of Alexandria', 'Justin Martyr', 'Irenaeus of Lyons', 'Clement of Rome'].map((k) => pic.find((p) => p.key === k));
    check(`1 ${name}：キャラはその段階の姿で、水位は割合の平方根`, pic.every((p) => +p.char === PLAN[p.key] && Math.abs(p.water - Math.sqrt(count(p.key, PLAN[p.key]) / idsOf(p.key).length)) < 0.01) && steps.every((p, i) => !i || p.water > steps[i - 1].water), JSON.stringify(pic));
    check(`1 ${name}：棚は文書ごとに分かれ、背が出会った抜粋の数だけ立つ`, pic.every((p) => p.got === count(p.key, PLAN[p.key]) && p.got + p.rest === idsOf(p.key).length && p.docs === new Set(idsOf(p.key).map((id) => ix.excerpts[id][0])).size));
    const jos = pic.find((p) => p.key === 'Josephus');
    check(`1 ${name}：ヨセフスは砂色の棚で、教父の一覧に混ざらない`, jos.color === 'rgb(179, 150, 104)' && steps.every((p) => p.color === 'rgb(42, 103, 159)') && (await page.locator('.pl-fathers details[data-author="Josephus"]').count()) === 0 && (await page.locator('.pl-josephus details[data-author]').count()) === 1);
    check(`1 ${name}：棚がカードに収まり、横にはみ出さない`, pic.every((p) => p.inside) && (await fits(page)));
    await page.waitForFunction(() => [...document.querySelectorAll('.pl-rep .pl-quote')].every((x) => x.classList.contains('is-ready')));
    const reps = await page.$$eval('.pl-rep', (l) => l.map((x) => ({ key: x.closest('li').querySelector('details').dataset.author, id: x.dataset.rep, ja: x.querySelector('.pl-quote').textContent, text: x.textContent })));
    check(`2 ${name}：80%からの著者だけに、代表の引用が1つ、実際の訳文・未確認の下訳・出典つきで出る`, reps.map((r) => r.key).sort().join() === 'Clement of Rome,Irenaeus of Lyons,Polycarp of Smyrna'
      && reps.every((r) => { const e = C.representative(PI, ix, r.key); return r.id === e.id && r.ja === json(e.file).ja[e.id] && r.text.includes('未確認の下訳') && r.text.includes('出典 ' + e.source) && r.text.includes('CC BY-SA 4.0'); }));
    const words = await page.evaluate(() => { const c = document.getElementById('pl-coll-body').cloneNode(true); c.querySelectorAll('.pl-quote, .pl-row-t, .pl-src, .pl-era').forEach((x) => x.remove()); return c.textContent; });
    check(`2 ${name}：件数・割合・順位・バッジ・段階の説明が無い`, !/％|%|点|位|段階|レベル|バッジ|達成|\d+\s*\/\s*\d+|\d+件/.test(words) && (await page.locator('#pl-coll img, #pl-coll .app-badge, #pl-coll svg text').count()) === 0);
    const un = await page.$$eval('.pl-unmet', (l) => l.map((x) => ({ html: x.outerHTML, text: x.textContent, svg: x.querySelectorAll('svg.pl-still').length, colors: new Set([...x.querySelectorAll('path')].map((p) => p.getAttribute('fill'))).size })));
    const coll = await page.evaluate(() => { const c = document.getElementById('pl-coll-body').cloneNode(true); c.querySelectorAll('.pl-quote, .pl-intro').forEach((x) => x.remove()); return c.innerHTML; });
    check(`2 ${name}：まだ出会っていない人は、影と時代・土地だけ。名前は、読み上げ・属性・リンクにも無い`, un.length === HIDDEN.length && un.every((u) => u.svg === 1 && u.colors === 1 && /時代 .+土地 /.test(u.text) && !/aria-label|data-author|href/.test(u.html)) && HIDDEN.every((d) => !coll.includes(d.author_ja) && !coll.includes(d.author_en) && !coll.includes(d.work_ja)), JSON.stringify(un.map((u) => u.text)));
    await shot(page, 'stages-' + name);
    const top = page.locator('details[data-author="Clement of Rome"]');
    await top.locator('summary').click();
    const rep = reps.find((r) => r.key === 'Clement of Rome');
    const met = top.locator('.pl-met');
    await met.locator('.pl-quote.is-ready').waitFor();
    const line = (await met.locator('.pl-quote').textContent()).replace(/……$/, ''), mid = await met.locator('.pl-quote').getAttribute('data-ja');
    check(`2 ${name}：著者カードの冒頭に、初めて出会った日・貼った箇所・そのときの一行（訳文の一部）が残る`, line.length > 0 && json(PI.entry(ix, mid).file).ja[mid].includes(line) && /12月|2026/.test(await met.textContent()) && (await met.textContent()).includes('ルカ') && (await met.textContent()).includes('未確認の下訳'), await met.textContent());
    check(`2 ${name}：代表の引用の全文は、同じカードの棚の中にある`, (await top.locator(`.pl-quote[data-ja="${rep.id}"]`).count()) === 1 && (await fits(page)));
    await ctx.close();
  }));

  /* 著者カードの冒頭の記録と、次の段階の影 */
  {
    const { ctx, page } = await open({ rows: rowsOf(idsOf('Origen').slice(0, count('Origen', 2) - 1)).concat(rowsOf(idsOf('Justin Martyr').slice(0, 5))) });
    await page.click('#pl-door'); await page.waitForSelector('#pl-rows');
    const v = await page.$$eval('#pl-coll details[data-author]', (l) => Object.fromEntries(l.map((d) => [d.dataset.author, [d.querySelectorAll('.pl-char .is-next').length, d.querySelectorAll('.pl-shelf .is-next').length]])));
    check('1 次の段階が近い人だけに、次のレイヤーの影と、次の1冊が淡く出る', v.Origen[0] > 0 && v.Origen[1] === 1 && !v['Justin Martyr'][0] && !v['Justin Martyr'][1], JSON.stringify(v));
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
    check('3 保存されて段階が上がったら、1行だけ知らせる', (await line(page)) === 'オリゲネスの姿がはっきりしてきました' && !(await page.locator('#pl-meet').isVisible()) && (await fits(page)), await line(page));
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
  await Promise.all([['PC', {}], ['iPhone', { ...devices['iPhone 13'], defaultBrowserType: undefined }]].map(async ([name, opts]) => {
    const ctx = await browser.newContext(opts), page = await ctx.newPage(), out = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('request', (r) => { if (!r.url().startsWith(base)) out.push(r.url()); });
    await page.goto(base + '/pastel?characters');
    await page.waitForSelector('#pl-sample #pl-rows');
    const v = await page.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('i')), color = (k) => { probe.style.color = `var(${k})`; return getComputedStyle(probe).color; };
      const root = [...document.styleSheets].flatMap((s) => [...s.cssRules]).filter((r) => r.style).flatMap((r) => [...r.style]).filter((k) => k.startsWith('--pastel-fig-'));
      const ok = new Set(root.map(color));
      return { colors: ok.size, stray: [...document.querySelectorAll('.pl-char path, .pl-scene-pic path')].filter((x) => !ok.has(getComputedStyle(x).fill)).length, small: [...document.querySelectorAll('.is-small .pl-char')].map((x) => x.getBoundingClientRect().width), n: document.querySelectorAll('.is-large .pl-scene-pic').length, robots: (document.querySelector('meta[name=robots]') || {}).content };
    });
    check(`4 ${name}：見本に14体の5段階と32px の表示が並び、画面に出た色がすべて定義の43色`, v.n === 70 && v.small.length === v.n && v.small.every((w) => w === 32) && v.colors === 43 && v.stray === 0, JSON.stringify(v));
    /* 案内役のロバ（#861）。骨格の比率・足元の線・色と、16px・32px の実寸で耳・目・青が画素として残ること */
    const donkey = await page.evaluate(async () => {
      const root = document.querySelector('#pl-guide'), one = (c, k) => c.querySelector(`[data-part="${k}"]`), bb = (c, k) => one(c, k).getBBox();
      const probe = document.body.appendChild(document.createElement('i')), rgb = (k) => { probe.style.color = `var(--pastel-fig-${k})`; return getComputedStyle(probe).color.match(/\d+/g).map(Number); };
      const known = new Set(window.PastelFigure && [...document.styleSheets].flatMap((x) => [...x.cssRules]).filter((r) => r.style).flatMap((r) => [...r.style]).filter((k) => k.startsWith('--pastel-fig-')).map((k) => { probe.style.color = `var(${k})`; return getComputedStyle(probe).color; }));
      const big = [...root.querySelectorAll('.is-guide .pl-scene-pic')].map((c) => {
        const v = c.getBoundingClientRect(), h = bb(c, 'head'), b = bb(c, 'body'), eye = bb(c, 'eye'), pupil = bb(c, 'pupil'), low = Math.max(...[...c.querySelectorAll('[data-part="foot"]')].map((x) => x.getBoundingClientRect().bottom));
        return { pose: c.dataset.guide, head: h.width, tall: h.height, body: b.y + b.height - h.y - h.height, eye: [eye.height / eye.width, eye.width / h.width, eye.height / h.width, pupil.width / eye.width], foot: (low - v.top) / v.height * 100, /* 傾けた耳は外接の四角だと実際より大きく出るので、輪郭の点で測る */
          out: [...c.querySelectorAll('path')].filter((x) => { const L = x.getTotalLength(), m = x.getScreenCTM(); return Array.from({ length: 120 }, (_, i) => x.getPointAtLength(L * i / 120).matrixTransform(m)).some((o) => o.x < v.left - 0.5 || o.x > v.right + 0.5 || o.y < v.top - 0.5 || o.y > v.bottom + 0.5); }).length };
      });
      const mix = (a, b, k) => a.map((v, i) => Math.round(v * (1 - k) + b[i] * k)), ink = rgb('ink');
      const want = { fur: mix(rgb('hair-4'), ink, 0.33), inner: rgb('skin-1'), white: rgb('eye-white'), pale: rgb('hair-4'), ink, blue: rgb('blue-deep') };
      const measure = async (c, n, want) => {
        const src = [...c.querySelectorAll('path')], g = c.cloneNode(true); g.setAttribute('width', n); g.setAttribute('height', n); g.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        [...g.querySelectorAll('path')].forEach((x, i) => x.setAttribute('fill', getComputedStyle(src[i]).fill));
        const img = new Image(); img.src = 'data:image/svg+xml,' + encodeURIComponent(g.outerHTML); await img.decode();
        const x = Object.assign(document.createElement('canvas'), { width: n, height: n }).getContext('2d'); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, n, n).data;
        const count = (k, x0, x1, y0, y1) => { let m = 0; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = (j * n + i) * 4, X = (i + 0.5) / n, Y = (j + 0.5) / n; if (X >= x0 && X < x1 && Y >= y0 && Y < y1 && d[p + 3] > 128 && Math.hypot(d[p] - want[k][0], d[p + 1] - want[k][1], d[p + 2] - want[k][2]) < 70) m++; } return m; };
        /* 耳は上の3割5分、左右それぞれ。span は耳の画素がある行の数の割合で、短い塊に潰れると小さくなる。耳の間は青い面が見える */
        const span = (x0, x1) => { let m = 0; for (let j = 0; j < n * 0.45; j++) if (count('fur', x0, x1, j / n, (j + 1) / n) + count('inner', x0, x1, j / n, (j + 1) / n)) m++; return m / n; };
        return { n, w: c.getBoundingClientRect().width, ears: [count('fur', 0, 0.4, 0, 0.35) + count('inner', 0, 0.4, 0, 0.35), count('fur', 0.6, 1, 0, 0.35) + count('inner', 0.6, 1, 0, 0.35)], span: [span(0, 0.42), span(0.58, 1)], muzzle: count('pale', 0.2, 0.8, 0.75, 1), gap: count('blue', 0.4, 0.6, 0, 0.2), pupils: [count('ink', 0.15, 0.5, 0.4, 0.75), count('ink', 0.5, 0.85, 0.4, 0.75)], whites: [count('white', 0.15, 0.5, 0.4, 0.72), count('white', 0.5, 0.85, 0.4, 0.72)], blue: count('blue', 0, 1, 0, 1) };
      };
      const small = await Promise.all([16, 32].map((n) => measure(root.querySelector(`.pl-icons [data-px="${n}"] svg`), n, want)));
      /* 色比べ：段階ごとの見た目の色と、9組み合わせの実寸 16px・32px */
      const { fur, ground } = window.PastelFigure.TONES, coats = Object.fromEntries(Object.entries(fur).map(([k, o]) => [k, mix(rgb('hair-4'), ink, o)])), blues = Object.fromEntries(Object.entries(ground).map(([k, [t, o]]) => [k, mix(rgb(t), ink, o)]));
      const figs = [...root.querySelectorAll('.is-tones figure')], top = figs.map((f) => Math.round(f.getBoundingClientRect().top));
      const tones = { coats, blues, labels: figs.map((f) => f.querySelector('figcaption').textContent), rows: new Set(top).size, cells: await Promise.all(figs.flatMap((f) => [16, 32].map(async (n) => ({ tone: f.dataset.tone, ...await measure(f.querySelector(`[data-px="${n}"] svg`), n, { ...want, fur: coats[f.dataset.tone[0]], blue: blues[f.dataset.tone[1]] }) })))) };
      /* 顔は正方形いっぱい：頭の幅、耳の先の高さ、頭と耳が占める割合 */
      const faces = [...root.querySelectorAll('.is-faces .pl-guide-face')].map((c) => {
        const v = c.getBoundingClientRect(), of = (k) => [...c.querySelectorAll(`[data-part="${k}"]`)], shapes = of('head').concat(of('ear')).map((x) => [x, x.getScreenCTM().inverse()]), e = bb(c, 'eye'); let k = 0;
        for (let i = 0.5; i < 40; i++) for (let j = 0.5; j < 40; j++) { const pt = new DOMPoint(v.left + v.width * i / 40, v.top + v.height * j / 40); if (shapes.some(([x, inv]) => x.isPointInFill(pt.matrixTransform(inv)))) k++; }
        return { square: Math.abs(v.width - v.height) < 0.5, head: bb(c, 'head').width, ear: Math.min(...of('ear').map((x) => (x.getBoundingClientRect().top - v.top) / v.height * 100)), eye: e.height / e.width, fill: k / 1600 };
      });
      const stray = [...root.querySelectorAll('svg path')].filter((x) => !known.has(getComputedStyle(x).fill)).length; probe.remove();
      return { big, small, tones, faces, stray, links: root.querySelectorAll('a, button').length, together: root.querySelectorAll('.is-together figure').length };
    });
    console.log('      ロバの小さい形の画素：' + JSON.stringify(donkey.small));
    check(`4 ${name}：ロバの3姿は、頭の幅が画布の68〜75%で、頭：胴＝7：2、目の比率も14体と同じ範囲。足元は下から15%で、絵の枠に収まる`, donkey.big.length === 3 && donkey.big.every((q) => q.head >= 68 && q.head <= 75 && Math.abs(q.tall / 8 - 7) < 0.2 && Math.abs(q.body / 8 - 2) < 0.2 && q.eye[0] >= 1.3 && q.eye[0] <= 1.5 && q.eye[1] >= 0.14 && q.eye[1] <= 0.18 && q.eye[2] >= 0.2 && q.eye[2] <= 0.25 && Math.abs(q.eye[3] - 0.5) < 0.06 && Math.abs(q.foot - 85) < 1.6 && !q.out), JSON.stringify(donkey.big));
    const remains = (q) => q.w === q.n && q.ears.every((k) => k >= q.n / 2) && q.span.every((k) => k >= 0.3) && q.muzzle >= q.n / 2 && q.gap >= 1 && q.pupils.every((k) => k >= 1) && q.whites.every((k) => k >= 1) && q.blue >= q.n / 2;
    const T = donkey.tones, stepGaps = (o) => { const [a, b, c] = Object.values(o), far = (x, y) => Math.hypot(...x.map((v, i) => v - y[i])); return [far(a, b), far(b, c)].map(Math.round); };
    console.log(`      ロバの色比べ：灰 ${JSON.stringify(T.coats)} 差 ${stepGaps(T.coats)}／青 ${JSON.stringify(T.blues)} 差 ${stepGaps(T.blues)}`);
    check(`4 ${name}：ロバの色比べは3×3で並び、ラベルで組み合わせが分かる（「今の版」の印は1つだけ）。段階どうしの色は離れていて、どれも実寸 16px・32px で耳・瞳・白目・鼻先・青が残る`, T.rows === 3 && T.labels.join() === ['薄', '今', '濃'].flatMap((a) => ['淡', '今', '濃'].map((b) => `灰-${a}×青-${b}${a + b === '今今' ? '今の版' : ''}`)).join() && stepGaps(T.coats).concat(stepGaps(T.blues)).every((d) => d >= 35) && T.cells.length === 18 && T.cells.every(remains), JSON.stringify(T));
    check(`4 ${name}：ロバの小さい形は、16px と 32px の実寸で、左右の長い耳（面の高さの3割以上）・瞳・白目・白っぽい鼻先・青が画素として残る`, donkey.small.every(remains), JSON.stringify(donkey.small));
    check(`4 ${name}：ロバの顔4表情は、正方形で、頭の幅が8割5分以上、耳が上から3割以内まで届き、頭と耳で面の6割以上を占める（長い耳の場所を空けるため、頭は前の版より小さい）。白目は縦長`, donkey.faces.length === 4 && donkey.faces.every((q) => q.square && q.head >= 85 && q.ear <= 30 && q.fill >= 0.6 && q.eye >= 1.3 && q.eye <= 1.5), JSON.stringify(donkey.faces));
    check(`4 ${name}：ロバの見本に範囲外の色・入口・ボタンが無く、14体と並ぶ。横にはみ出さない`, !donkey.stray && !donkey.links && donkey.together === 15 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), JSON.stringify(donkey));
    /* 骨格の実測（ポーズを取った 40%。姿は 80%・100% も同じ。画布は 100×100）。部位は data-part。太さは、面の内側に入る一番大きい円の直径 */
    const m = await page.evaluate(() => [...document.querySelectorAll('.is-small .pl-char[data-stage="3"]')].map((c) => {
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
    const every = (f) => m.length === 14 && m.every(f), near = (x, want, d) => Math.abs(x - want) <= d, within = (x, a, b) => x >= a && x <= b, d = JSON.stringify(m);
    check(`4 ${name}：頭：胴：脚＝7：2：1、頭の幅は画布の68〜75%（巻物は紙の面の幅で59%から）・高さは全高の60〜70%、足元は下から15%`, every((k) => k.ratio.every((x, i) => near(x, [7, 2, 1][i], 0.2)) && within(k.headW, 59, 75) && within(k.headH, 0.6, 0.7) && near(k.foot, 85, 0.3)), d);
    check(`4 ${name}：白目は縦長（1.3〜1.5：1）で、幅は頭の14〜18%・高さは20〜25%。瞳は白目の幅の半分ほどで白目の中、光の点は1つずつ`, every((k) => k.eyes.length === 2 && k.lights === 2 && k.eyes.every((e) => within(e.tall, 1.3, 1.5) && within(e.w, 0.14, 0.18) && within(e.h, 0.2, 0.25) && near(e.pupil, 0.5, 0.06) && e.inside)), d);
    check(`4 ${name}：腕2本・脚2本の太さは画布の4%以下、手は小さい`, every((k) => k.limbs.length === 4 && k.limbs.every((w) => within(w, 2, 4)) && k.hands.length === 2 && k.hands.every((w) => w <= 8)), d);
    /* 仕様G：軸が顔にかからない・脚が2本に見える・胴と脚が足場や持ち物に隠れない。両方の形・全段階で、隠れ具合は形の中の点を数えて測る */
    const seen = await page.evaluate(() => [...document.querySelectorAll('.is-small .pl-char, .is-large .pl-scene-pic')].map((c) => {
      const all = (k) => [...c.querySelectorAll(`[data-part="${k}"]`)], order = [...c.querySelectorAll('path')], unit = c.getBoundingClientRect().width / c.viewBox.baseVal.width;
      /* 体の座標（傾ける前）で比べる。軸と顔は同じ傾きの中にある */
      const base = all('roller')[0] && all('roller')[0].getScreenCTM().inverse(), bb = (x) => { const b = x.getBBox(), t = base ? base.multiply(x.getScreenCTM()) : { e: 0, f: 0 }; return [b.x + t.e, b.y + t.f, b.x + b.width + t.e, b.y + b.height + t.f]; }, gap = (a, b) => Math.max(a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3]);
      const axis = all('roller').concat(all('rod')).map(bb), marks = ['mouth', 'eye'].flatMap(all).map(bb);
      const clear = axis.length ? Math.min(...axis.flatMap((a) => marks.map((m) => gap(a, m)))) : null;
      /* 足場・持ち物・小物に覆われる割合 */
      const blocks = order.filter((x) => x.closest('[data-part="perch"], [data-part="hold"], .pf-item, .pf-extra') && !['arm', 'hand', 'row'].includes(x.dataset.part));
      const hidden = (el) => {
        const later = blocks.filter((x) => order.indexOf(x) > order.indexOf(el)).map((x) => [x, x.getScreenCTM().inverse()]), b = el.getBBox(), m = el.getScreenCTM(); let n = 0, h = 0;
        for (let i = 0.5; i < 10; i++) for (let j = 0.5; j < 10; j++) { const q = new DOMPoint(b.x + b.width * i / 10, b.y + b.height * j / 10); if (!el.isPointInFill(q)) continue; n++; const s = q.matrixTransform(m); if (later.some(([x, inv]) => x.isPointInFill(s.matrixTransform(inv)))) h++; }
        return h / n;
      };
      const [l, r] = all('leg').map((x) => x.getBoundingClientRect()), [f, k] = all('foot').map((x) => x.getBoundingClientRect());
      return { name: c.getAttribute('aria-label'), stage: +c.dataset.stage, big: c.matches('.pl-scene-pic'), clear, legs: (r.left - l.right) / unit, feet: (k.left - f.right) / unit, body: hidden(all('body')[0]), leg: Math.max(...all('leg').map(hidden)) };
    }));
    const bad = (f) => JSON.stringify(seen.filter((q) => !f(q)).slice(0, 8)), all140 = (f) => seen.length === 140 && seen.every(f);
    const face = (q) => (q.clear === null) === !/匿名|帰属/.test(q.name) && (q.clear === null || q.clear >= 4), two = (q) => q.legs >= 2 && q.feet >= 1, open = (q) => q.body <= 0.35 && q.leg <= 0.2;
    const worst = (k, m) => Math.round(m(...seen.map((q) => q[k]).filter((x) => x !== null)) * 100) / 100;
    console.log(`      実測の一番悪い値：軸と顔の間 ${worst('clear', Math.min)}、脚の間 ${worst('legs', Math.min)}、足の間 ${worst('feet', Math.min)}、胴の隠れ ${worst('body', Math.max)}、脚の隠れ ${worst('leg', Math.max)}`);
    check(`4 ${name}：巻物の軸は、口・目から離れている（両方の形・全段階）`, all140(face), bad(face));
    check(`4 ${name}：脚と足は2本ずつ、間をあけて見える（14体・両方の形・全段階）`, all140(two), bad(two));
    check(`4 ${name}：胴と脚が、足場・持ち物に隠れない（胴は6割5分以上、脚は8割以上が見える）`, all140(open), bad(open));
    /* 仕様H：足元の線・頭の高さ・大きさ。輪郭の点を画布の座標に直して測る */
    const line = await page.evaluate(() => [...document.querySelectorAll('.is-small .pl-char, .is-large .pl-scene-pic')].map((c) => {
      const v = c.getBoundingClientRect(), ys = (k) => [...c.querySelectorAll(`[data-part="${k}"]`)].flatMap((x) => { const L = x.getTotalLength(), m = x.getScreenCTM(); return Array.from({ length: 80 }, (_, i) => (x.getPointAtLength(L * i / 80).matrixTransform(m).y - v.top) / v.height * 100); });
      return { name: c.getAttribute('aria-label'), stage: +c.dataset.stage, big: c.matches('.pl-scene-pic'), foot: Math.max(...ys('foot')), top: Math.min(...ys('head')) };
    }));
    const tops = line.filter((q) => !q.big && q.stage >= 3).map((q) => q.top), h = (q, s) => { const o = line.find((x) => x.name === q.name && x.big === q.big && x.stage === s); return o.foot - o.top; };
    console.log(`      足元の線 ${Math.min(...line.map((q) => q.foot)).toFixed(2)}〜${Math.max(...line.map((q) => q.foot)).toFixed(2)}、完成形の頭の高さ ${Math.min(...tops).toFixed(2)}〜${Math.max(...tops).toFixed(2)}`);
    check(`4 ${name}：足元の線は、全員・全段階・両方の形で、下から15%に揃う`, line.length === 140 && line.every((q) => near(q.foot, 85, 0.4)), JSON.stringify(line.filter((q) => !near(q.foot, 85, 0.4)).slice(0, 8)));
    check(`4 ${name}：棚の形は、40%からの頭の高さが全員で揃う（差3以内）`, tops.length === 42 && Math.max(...tops) - Math.min(...tops) <= 3, JSON.stringify(tops));
    check(`4 ${name}：棚の人物の背は、出会いが完成形の70%、10%が85%。どの形も段階が上がると大きくなる`, line.filter((q) => q.stage === 1).every((q) => (q.big || /匿名|帰属/.test(q.name) || near(h(q, 1) / h(q, 3), 0.7, 0.02) && near(h(q, 2) / h(q, 3), 0.85, 0.02)) && h(q, 1) < h(q, 2) - 5 && h(q, 2) < h(q, 3) - 3));
    /* 大きい形：人物（頭・手）が、足場・持ち物と実際に重なっているか。体の傾きも測る */
    const poses = await page.evaluate(() => [...document.querySelectorAll('.is-large .pl-scene-pic')].map((c) => {
      const rect = (x) => x.getBoundingClientRect(), hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom, all = (k) => [...c.querySelectorAll(`[data-part="${k}"]`)];
      const touch = (k) => all(k).some((g) => [...g.querySelectorAll('path')].some((x) => ['head', 'body', 'hand', 'foot'].some((b) => all(b).some((y) => hit(rect(x), rect(y))))));
      const m = c.querySelector('[data-part="head"]').getScreenCTM(), v = rect(c), pic = c.viewBox.baseVal;
      const out = [...c.querySelectorAll('path')].filter((x) => { const r = rect(x), e = 1; return r.left < v.left - e || r.right > v.right + e || r.top < v.top - e || r.bottom > v.bottom + e; }).length;
      return { name: c.getAttribute('aria-label'), stage: +c.dataset.stage, perch: touch('perch'), hold: touch('hold'), turn: Math.abs(Math.atan2(m.b, m.a) * 180 / Math.PI), hands: all('hand').length, out };
    }));
    check(`4 ${name}：大きい形は14体すべてが傾いた動きのある姿で、40%からは足場と、10%からは持ち物とも重なり、絵の枠に収まる`, poses.length === 70 && poses.every((q) => q.perch === (q.stage >= 3) && q.hold === (q.stage > 1) && q.hands === 2 && !q.out), JSON.stringify(poses.filter((q) => !(q.perch === (q.stage >= 3) && q.hold === (q.stage > 1) && q.hands === 2 && !q.out)).slice(0, 6)));
    /* 32px：実際に描いた絵の画素で、瞳・白目・差し色が残っているか */
    const px = await page.evaluate(async () => Promise.all([...document.querySelectorAll('.is-small .pl-char[data-stage="2"], .is-small .pl-char[data-stage="3"]')].map(async (c) => {
      const probe = document.createElement('i'); document.body.append(probe);
      const s = c.cloneNode(true); s.setAttribute('width', 32); s.setAttribute('height', 32); s.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      const src = [...c.querySelectorAll('path')]; [...s.querySelectorAll('path')].forEach((x, i) => x.setAttribute('fill', getComputedStyle(src[i]).fill));
      const img = new Image(); img.src = 'data:image/svg+xml,' + encodeURIComponent(s.outerHTML); await img.decode();
      const cv = Object.assign(document.createElement('canvas'), { width: 32, height: 32 }), x = cv.getContext('2d'); x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, 32, 32).data, name = c.getAttribute('aria-label');
      probe.style.color = `var(--pastel-fig-${window.PastelFigure.CAST[name].accent})`; const want = getComputedStyle(probe).color.match(/\d+/g).map(Number); probe.remove();
      let dark = 0, accent = 0, rod = 0; const nears = []; const scroll = !!c.querySelector('[data-part="roller"]'), wood = [156, 102, 66];
      for (let i = 0; i < d.length; i += 4) { const [r, g, b] = [d[i], d[i + 1], d[i + 2]], y = Math.floor(i / 4 / 32); if (y > 5 && y < 20 && r < 110 && g < 110 && b < 110) dark++; if (Math.hypot(r - want[0], g - want[1], b - want[2]) < 70) accent++; }
      /* 巻き軸の断面4つ：それぞれの中に、木の色に近い画素がある */
      if (scroll) for (const el of c.querySelectorAll('[data-part="roller"]')) { const e = el.getBoundingClientRect(), o = c.getBoundingClientRect(), X = (e.left + e.width / 2 - o.left) / o.width * 100, Y = (e.top + e.height / 2 - o.top) / o.height * 100, R = e.width / o.width * 50 + 1.57;   /* 断面の半径＋画素の半分 */ let near = 0; for (let y = 0; y < 32; y++) for (let k = 0; k < 32; k++) { const i = (y * 32 + k) * 4, px = (k + 0.5) / 0.32, py = (y + 0.5) / 0.32; if (Math.hypot(px - X, py - Y) < R && Math.hypot(d[i] - wood[0], d[i + 1] - wood[1], d[i + 2] - wood[2]) < 70) near++; } if (near >= 2) rod++; nears.push(near); }
      /* 白目：左右それぞれの目の枠の中で、肌・紙・背景より明るい画素を数え、少ない方を取る */
      const whites = [...c.querySelectorAll('[data-part="eye"]')].map((el) => { const e = el.getBoundingClientRect(), o = c.getBoundingClientRect(), X = (v) => (v - o.left) / o.width * 32, Y = (v) => (v - o.top) / o.height * 32; let k = 0; for (let y = Math.floor(Y(e.top)); y < Y(e.bottom); y++) for (let x = Math.floor(X(e.left)); x < X(e.right); x++) { const i = (y * 32 + x) * 4; if (Math.min(d[i], d[i + 1], d[i + 2]) > 218) k++; } return k; }), white = Math.min(...whites);
      return { name, stage: +c.dataset.stage, dark, white, accent, scroll, rod, nears };
    })));
    check(`4 ${name}：32px でも、瞳・白目・差し色が画素として残る（14体の10%と40%）。巻物は軸の断面4つも残る`, px.length === 28 && px.every((q) => q.dark >= 2 && q.white >= 2 && q.accent >= 3 && q.rod === (q.scroll ? 4 : 0)), JSON.stringify(px));
    /* 32px で、隣の段階との差が見えるか：水位を除いた絵を白地に描き、はっきり違う画素を数える（全体は1024） */
    const steps = await page.evaluate(async () => Promise.all(window.PastelFigure.cast.map(async (n) => {
      const shots = await Promise.all([1, 2, 3, 4, 5].map(async (s) => {
        const box = document.createElement('div'); box.innerHTML = window.PastelFigure.character(n, s); document.body.append(box);
        const g = box.firstChild; g.setAttribute('width', 32); g.setAttribute('height', 32); g.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); g.querySelectorAll('path').forEach((x) => x.setAttribute('fill', getComputedStyle(x).fill));
        const img = new Image(); img.src = 'data:image/svg+xml,' + encodeURIComponent(g.outerHTML); await img.decode(); box.remove();
        const cv = Object.assign(document.createElement('canvas'), { width: 32, height: 32 }), x = cv.getContext('2d'); x.fillStyle = 'white'; x.fillRect(0, 0, 32, 32); x.drawImage(img, 0, 0); return x.getImageData(0, 0, 32, 32).data;
      }));
      return { n, diff: [0, 1, 2, 3].map((i) => { let k = 0; for (let j = 0; j < 4096; j += 4) if (Math.hypot(shots[i][j] - shots[i + 1][j], shots[i][j + 1] - shots[i + 1][j + 1], shots[i][j + 2] - shots[i + 1][j + 2]) > 60) k++; return k; }) };
    })));
    console.log(`      32px で隣の段階と違う画素の最小（出会い→10%→40%→80%→100%）：${[0, 1, 2, 3].map((i) => Math.min(...steps.map((q) => q.diff[i]))).join('、')}`);
    check(`4 ${name}：32px でも隣の段階と見分けられる。10%と40%は画素の2割以上が違う`, steps.length === 14 && steps.every((q) => q.diff.every((k) => k >= 80) && q.diff[1] >= 205), JSON.stringify(steps));
    await page.waitForSelector('#pl-sample #pl-rows');
    check(`4 ${name}：はみ出さない・外部への通信なし・noindex`, (await fits(page)) && !out.length && v.robots === 'noindex');
    await ctx.close();
  }));

  /* 5. 証人の声と、初めての出会いの場面。使徒 8章：教父4人とヨセフス */
  const ACTS = '手元の翻訳の目印\n使徒 8章', w = C.witnesses(PI.select(ix, 'ACT', 8, null, null)), pasted = ACTS;
  await Promise.all([['PC', { deviceScaleFactor: 2 }], ['iPhone', { ...devices['iPhone 13'], defaultBrowserType: undefined }]].map(async ([name, opts]) => {
    const { ctx, page } = await open({ rows: [], out: true }, opts);
    await page.fill('#pl-input', ACTS); await page.click('#pl-go'); await page.waitForSelector('#pl-voice [data-face]');
    const faces = await page.$$eval('#pl-voice [data-face]', (l) => l.map((x) => ({ key: x.dataset.face, label: x.getAttribute('aria-label'), on: x.getAttribute('aria-pressed'), w: x.querySelector('svg').getBoundingClientRect().width, jos: x.classList.contains('pl-josephus') })));
    check(`5 ${name}：未ログインでも、証人の顔が時代順に並ぶ（32〜48px）。既定は一番古い人。ヨセフスは最後に分ける`, w.length === 5 && faces.map((f) => f.key).join() === w.map((e) => e.author_en).join() && faces.map((f) => f.on).join() === 'true,false,false,false,false' && faces.every((f, i) => f.w >= 32 && f.w <= 48 && f.jos === (i === 4) && f.label === w[i].author_ja), JSON.stringify(faces));
    let ok = true;
    for (const e of w) {
      await page.locator(`#pl-voice [data-face="${e.author_en}"]`).click();
      const s = await page.$eval('.pl-said', (x) => ({ who: x.querySelector('.pl-who').textContent, line: x.querySelector('.pl-quote').textContent, text: x.textContent, big: x.querySelector('.pl-scene-pic').getBoundingClientRect().width / 1.2, up: x.querySelector('.pl-scene-pic').getBoundingClientRect().top < x.getBoundingClientRect().top }));
      const ja = json(e.file).ja[e.id], body = s.line.replace(/……$/, '');
      ok = ok && s.who === `${e.author_ja}は、こう書いています` && ja.includes(body) && body.length <= 60 && s.line === C.lineOf(ja, pasted).text && s.text.includes(`『${e.work_ja}』`) && s.text.includes('未確認の下訳') && s.text.includes('言及') === (e.grade === 'B') && s.text.includes(e.era) && s.big >= 96 && s.up;
    }
    check(`5 ${name}：顔を押すと切り替わり、大きい絵はカードの縁に重なる。一行は実際の訳文の一部（出典・未確認の下訳・言及の印つき）`, ok);
    const sc = await page.$$eval('#pl-meet .pl-scene', (l) => l.map((x) => ({ who: x.querySelector('.pl-who').textContent, w: x.querySelector('.pl-scene-pic').getBoundingClientRect().width / 1.2, stage: x.querySelector('.pl-scene-pic').dataset.stage, text: x.textContent })));
    check(`5 ${name}：初めて出会った証人の場面が、時代順に出る（出会いの姿・時代・土地・紹介・一行・出典・未確認）`, sc.map((x) => x.who).join() === w.map((e) => e.author_ja).join() && sc.every((x) => x.w >= 128 && x.stage === '1' && /時代 .*土地 .*出典 /s.test(x.text) && x.text.includes('未確認の下訳')), JSON.stringify(sc.map((x) => x.who)));
    const words = await page.evaluate(() => ['pl-voice', 'pl-meet'].map((i) => { const c = document.getElementById(i).cloneNode(true); c.querySelectorAll('.pl-quote, .pl-src, .pl-intro').forEach((x) => x.remove()); return c.textContent; }).join(''));
    check(`5 ${name}：数字・割合・段階の言葉が無く、はみ出さない`, !/\d|％|%|段階|あと|バッジ/.test(words) && (await fits(page)), words);
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `voice-${name}.png`), fullPage: true });
    await page.locator('#pl-voice [data-full]').click(); await page.waitForFunction(() => { const r = document.activeElement.getBoundingClientRect(); return document.activeElement.dataset.id && r.top < innerHeight && r.bottom > 0; }, null, { timeout: 5000 }).catch(() => {});
    check(`5 ${name}：「全文を読む」で、同じ引用のカードへ移る`, (await page.evaluate(() => document.activeElement.dataset.id)) === w[4].id && (await page.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; })));
    await page.click('#pl-again'); await page.fill('#pl-input', ACTS); await page.click('#pl-go'); await page.waitForSelector('#pl-voice [data-face]');
    check(`5 ${name}：同じ画面でもう一度貼っても、場面は出ない`, !(await page.locator('#pl-meet').isVisible()));
    await ctx.close();
  }));

  check('画面のエラーなし', !errors.length, errors.slice(0, 3).join(' / '));
  await browser.close();
  srv.close();
  console.log(ng ? `\n${ng} 件 FAIL` : '\nすべて PASS');
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
