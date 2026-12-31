#!/usr/bin/env node
/**
 * verify-prep-red-ot.cjs — 赤版・全39書の表示と語義の下書き（キュー #975、本人のアカウント限定）のブラウザ検証
 *
 * Supabase は Playwright で横取りする（実プロジェクトには接続しない）。配信データは hebrew/tools/build-delivery.cjs でその場で作って返す。
 *   A. 本人：39書それぞれの1章が、同じ入口（FishGate の旧約の箇所の「ヘブライ語」）で開く。取得はその章の1ファイルだけ
 *   B. ほかのアカウント・未ログイン：ヘブライ語は出ず、データを取りに行かない。public/ に赤版のデータは無い
 *   C. 番号のずれ：詩篇の表題・表題が2節分の篇・口語訳に番号の無い節・2節が1節に当たる箇所・章の境が違う書（読む面と比較の面）
 *   D. 語の詳細：割り当て済み・未決定（用例／見出しごと）・対象外が区別され、理由と「下書き」が出る。アラム語。英語グロスは出ない
 *   E. 語義の入っていない古い申命記のデータ（配置の前）でも、従来どおり「未割り当て」で開く。まだ置いていない書は失敗の文
 *   F. スマホ幅：はみ出さず、詳細が画面内に出る
 * 実行：node tests/browser/verify-prep-red-ot.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 * 全929章の全語が落ちずに描かれることは tests/verify-red-delivery.cjs（ブラウザなし）が確かめる。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { signInContext, SB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');
const { BOOKS, buildBook } = require('../../hebrew/tools/build-delivery.cjs');
const PUB = path.resolve(__dirname, '..', '..', 'public');
const SHOTS = process.env.SHOTS || '';
let fails = 0;
const check = (name, ok, detail) => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const PC = { width: 1400, height: 900 }, PHONE = { width: 390, height: 844 };
const made = new Map();
const text = (b, ch) => { if (!made.has(b)) made.set(b, new Map(buildBook(b))); return made.get(b).get(Number(ch)); };
const data = (b, ch) => JSON.parse(text(b, ch));
const wordOf = (w) => w.m.filter((m) => !m.e).map((m) => m.t).join('');
const find = (d, f) => { for (const v of d.verses) for (const w of v.words) if (wordOf(w) && w.m.some(f)) return w; return null; };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  const settle = (page) => page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 30000 }).then(() => page.waitForTimeout(250));
  async function open(url, who, o = {}) {
    const ctx = await browser.newContext({ viewport: o.viewport || PC });
    const log = { judge: 0, obj: [] };
    if (who === 'signedout') await ctx.route(SB + '/**', (r) => r.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
    else await signInContext(ctx);
    await ctx.route(SB + '/**', (route) => {
      const q = route.request(), u = q.url().split('?')[0], cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (q.method() === 'OPTIONS') return route.fallback();
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body });
      if (/\/red_edition_access$/.test(u)) { log.judge++; return json(who === 'owner' ? '[{"user_id":"owner"}]' : '[]'); }
      if (/\/rpc\/has_red_edition_access$/.test(u)) { log.judge++; return json(String(who === 'owner')); }
      const m = /\/storage\/v1\/object\/red-edition\/(\w+)\/(\d+)\.json$/.exec(u);
      if (!m) return route.fallback();
      log.obj.push(`${m[1]}/${m[2]}`);
      if (who !== 'owner' || o.missing) return json('{"error":"not_found"}', 400);
      return json(o.body ? o.body(m[1], m[2]) : text(m[1], m[2]));
    });
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    await page.goto(base + url);
    if (who === 'signedout') await page.waitForSelector('[data-gate-login]', { timeout: 30000 }); else await settle(page);
    return { ctx, page, log };
  }
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const rowsOf = (page, sel) => page.$$eval(sel, (ps) => ps.map((p) => ({ v: +p.dataset.v, no: (p.querySelector('.red-vj') || {}).textContent || '', marks: [...p.querySelectorAll('.red-vh')].map((x) => x.textContent), ids: [...p.querySelectorAll('.red-w')].map((b) => b.dataset.redW) })));
  const READ = '.cmp-pane[data-idx="0"] .red-v', CMP = '.cmp-pane[data-unit="otcmp"] .red-v';
  const detail = async (page, id) => {
    await page.click(`.red-w[data-red-w="${id}"] >> nth=0`);
    await page.waitForSelector('.red-detail');
    return page.$eval('.red-detail', (d) => ({ text: d.innerText, plain: (() => { const c = d.cloneNode(true); c.querySelectorAll('code').forEach((x) => x.remove()); return c.textContent; })(), at: d.querySelector('.red-d-at').textContent, badge: !!d.querySelector('.red-draft'), dl: Object.fromEntries([...d.querySelectorAll('.red-d-dl dt')].map((t) => [t.textContent, t.nextElementSibling.textContent])),
      sn: Object.fromEntries([...d.querySelectorAll('[data-red-s]')].map((x) => [x.dataset.redS, { state: x.dataset.redState, label: x.querySelector('.red-sn-g').textContent, text: (x.querySelector('.red-sn-d') || {}).textContent || '' }])),
      box: (() => { const r = d.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, sw: d.scrollWidth - d.clientWidth }; })() }));
  };

  /* A と B〜F は互いに独立なので、並べて動かす */
  const partA = async () => {
    const list = Object.keys(BOOKS), bad = [];
    const worker = async () => {
      for (let b; (b = list.shift());) {
        const ch = Math.min(2, BOOKS[b]), { ctx, page, log } = await open(`/prep/${b.toLowerCase()}/${ch}`, 'owner');
        const got = (await rowsOf(page, READ)).flatMap((r) => r.ids), want = data(b, ch).verses.flatMap((v) => v.words.filter(wordOf).map((w) => w.id));
        if (got.join() !== want.join() || log.obj.join() !== `${b}/${ch}` || log.judge !== 1 || page.errors.length) bad.push(`${b} ${ch} ${got.length}/${want.length} ${log.obj} ${page.errors}`);
        await ctx.close();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    check('A 本人：39書すべてが従来の入口で開き、全語が出る。取得はその章の1ファイルだけ', !bad.length, bad.slice(0, 5).join(' / '));
  };
  const partB = async () => {
    for (const u of ['/prep/gen/1', '/prep/psa/23', '/prep/deu/6']) {
      const { ctx, page, log } = await open(u, 'other');
      check(`B ほかのアカウント ${u}：ヘブライ語が出ず、データを取りに行かない（口語訳は従来どおり）`, !(await page.$('.red-w, .red-text')) && !log.obj.length && !!(await page.$('.cmp-ot-tr')), JSON.stringify(log));
      await ctx.close();
    }
    const { ctx, page, log } = await open('/prep/gen/1', 'signedout');
    check('B 未ログイン：ログインの案内だけで、判定もデータの取得も無い', !(await page.$('.red-w')) && !log.obj.length && !log.judge);
    await ctx.close();
    const leak = [];
    const walk = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) walk(p); else if (/\.(json|js)$/.test(n.name) && /"o[0-3]\d{10,11}"/.test(fs.readFileSync(p, 'utf8'))) leak.push(p); } };
    walk(path.join(PUB, 'app')); walk(path.join(PUB, 'assets'));
    check('B 公開配信（public/app・public/assets）に赤版のデータが無い', !leak.length, leak.slice(0, 3).join());
  };
  const partC = async () => {
    const both = async (url, name, f) => {
      const { ctx, page } = await open(url, 'owner');
      const r = await rowsOf(page, READ), c = await rowsOf(page, CMP), note = await page.$eval('.red-note', (x) => x.textContent);
      f(r, c, note); await shot(page, name); await ctx.close();
    };
    await both('/prep/psa/3', 'pc-psa-3', (r, c) => check('C 詩篇3篇：表題が1節の前に出る（節番号のボタンは1節から。比較の面でも1節の中）', r[0].marks.join() === '表題,［ヘブライ語 3:1］' && !r[0].no && r[0].v === 1 && r[1].no === '1' && r.length === 9 && c.length === 9 && c[0].v === 1 && c[0].marks[0] === '表題', JSON.stringify(r.slice(0, 2).map((x) => [x.no, x.marks]))));
    await both('/prep/psa/51', 'pc-psa-51', (r) => check('C 詩篇51篇：表題がヘブライ語の2節分', r.slice(0, 3).map((x) => x.marks.join('')).join('|') === '表題［ヘブライ語 51:1］|表題［ヘブライ語 51:2］|［ヘブライ語 51:3］'));
    await both('/prep/isa/4', 'pc-isa-4', (r, c, note) => check('C イザヤ書4:3（口語訳に番号が無い節）：4節の所に［3節］として出て、落ちない。説明も出る', r.length === 6 && r[2].v === 4 && !r[2].no && r[2].marks[0] === '［3節］' && r[3].no === '4' && c.filter((x) => x.v === 4).length === 2 && /番号が無い節/.test(note), note));
    await both('/prep/num/26-1-3', 'pc-num-26', (r, c) => check('C 民数記26:1（ヘブライ語の 25:19 と 26:1）：節番号は1回、両方の本文が出る', r[0].no === '1' && r[1].no === '' && r[0].marks.join() === '［ヘブライ語 25:19］' && r[1].v === 1 && c.filter((x) => x.v === 1).length === 2, JSON.stringify(r.map((x) => [x.v, x.no, x.marks]))));
    await both('/prep/jol/3', 'pc-jol-3', (r) => check('C ヨエル書3章＝ヘブライ語4章', r[0].marks.join() === '［ヘブライ語 4:1］' && r.length === 21));
    await both('/prep/mal/4', 'pc-mal-4', (r) => check('C マラキ書4章＝ヘブライ語3:19–', r[0].marks.join() === '［ヘブライ語 3:19］' && r.length === 6));
  };
  const partD = async () => {
    const { ctx, page } = await open('/prep/gen/1', 'owner'), d = data('GEN', 1);
    const empty = await page.$$eval('.cmp-pane[data-unit="dict"] .cmp-empty', (x) => x.map((e) => e.textContent).join());
    const pick = async (key, name, ok, pg = page, dd = d) => { const w = find(dd, (m) => m[key] && !m.e), m = w.m.find((x) => x[key] && !x.e), r = await detail(pg, w.id), s = r.sn[m.id]; check(name, r.badge && Object.keys(r.sn).length === w.m.length && ok(s, m, r), JSON.stringify(s)); return r; };
    const one = await pick('ss', 'D 割り当て済み：語義のラベルと定義が、下書きの印つきで出る', (s, m) => s.state === 'draft' && s.label === d.senses[m.ss][0] && s.text === d.senses[m.ss][1]);
    check('D 誤りが残っている旨と、英語グロスが出ないこと', /確定前の下書きで、誤りが残っています/.test(one.text) && !/[A-Za-z]{3,}/.test(one.plain.replace(/Strong|lemma/g, '')));
    await shot(page, 'pc-gen-1-draft');
    await pick('su', 'D 用例が未決定：「未決定」と理由', (s) => s.state === 'undecided' && s.label === '未決定' && s.text.length > 5);
    await shot(page, 'pc-gen-1-undecided');
    await pick('sx', 'D 対象外：「対象外」と区分（冠詞・接続詞など）', (s) => s.state === 'excluded' && s.label === '対象外' && /^(固有名詞|民族名|代名詞接尾辞|冠詞|接続詞)/.test(s.text));
    check('D 語を選んでいないときの辞書の面は、語を押す案内', !empty || /語義の下書き/.test(empty), empty);
    await ctx.close();
    const hit = (() => { for (const [ch, t] of buildBook('PSA')) { const x = JSON.parse(t); if (find(x, (m) => m.sn)) return [ch, x]; } })();
    const p = await open(`/prep/psa/${hit[0]}`, 'owner');
    await pick('sn', `D 見出しごと未決定（詩篇${hit[0]}篇）：注が出る`, (s, m) => s.state === 'undecided' && s.text.includes(hit[1].notes[m.sn][1]), p.page, hit[1]);
    await p.ctx.close();
    const a = await open('/prep/dan/2', 'owner'), dn = data('DAN', 2), aw = find(dn, (m) => m.ar && m.p === 'verb' && m.st === 'peal'), ad = await detail(a.page, aw.id);
    check('D ダニエル書2章：アラム語と出て、語幹の名前が日本語。語は lang="arc"', ad.dl['言語'] === 'アラム語' && ad.dl['語幹'] === 'ペアル' && await a.page.$eval(`.red-w[data-red-w="${aw.id}"]`, (b) => b.lang === 'arc'), JSON.stringify(ad.dl));
    await shot(a.page, 'pc-dan-2-aramaic'); await a.ctx.close();
  };
  const partE = async () => {
    const strip = (b, ch) => { const d = data(b, ch); delete d.status; delete d.senses; delete d.notes; for (const v of d.verses) for (const w of v.words) for (const m of w.m) for (const k of ['ss', 'su', 'sn', 'sx']) delete m[k]; return JSON.stringify(d); };
    const { ctx, page } = await open('/prep/deu/6', 'owner', { body: strip }), w = data('DEU', 6).verses[3].words[0], r = await detail(page, w.id);
    check('E 語義の入っていない古い申命記のデータでも開き、従来どおり「未割り当て」', r.dl['語義'] === '未割り当て' && /旧約の語義はまだありません/.test(r.text) && !Object.keys(r.sn).length && !page.errors.length);
    await ctx.close();
    const m = await open('/prep/gen/1', 'owner', { missing: true });
    check('E まだ置いていない書：失敗の文が出て、口語訳は使える', /ヘブライ語本文を読み込めませんでした/.test(await m.page.$eval('.cmp-pane .cmp-body', (b) => b.textContent)) && !!(await m.page.$('.cmp-ot-tr')) && !m.page.errors.length);
    await m.ctx.close();
  };
  const partF = async () => {
    for (const [u, b, ch] of [['/prep/gen/1', 'GEN', 1], ['/prep/psa/119-1-16', 'PSA', 119]]) {
      const { ctx, page } = await open(u, 'owner', { viewport: PHONE }), d = data(b, ch);
      const over = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      const o1 = await over(); await shot(page, `phone-${b.toLowerCase()}-${ch}`);
      const w = d.verses[1].words.find((x) => x.m.length >= 2 && x.m.some((m) => m.ss)), r = await detail(page, w.id);
      await page.waitForTimeout(400); await shot(page, `phone-${b.toLowerCase()}-${ch}-detail`);
      check(`F スマホ幅 ${b} ${ch}：横にはみ出さず、語義の下書きが画面内に出る`, o1 <= 0 && await over() <= 0 && r.box.l >= 0 && r.box.r <= 390 && r.box.t < 844 && r.badge && !page.errors.length, JSON.stringify(r.box));
      await ctx.close();
    }
  };
  await Promise.all([partA(), partB().then(partC), partD().then(partE).then(partF)]);
  await browser.close(); srv.close();
  console.log(fails ? `\n${fails} 件 FAIL` : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
