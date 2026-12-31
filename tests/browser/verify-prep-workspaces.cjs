#!/usr/bin/env node
/**
 * verify-prep-workspaces.cjs — FishGate のワークスペース＝説教準備1件（キュー #958）のブラウザ検証
 *
 * public/ を配信し、Supabase は横取りして模擬する（lib/prep-export-mock.cjs の works。実プロジェクトには接続しない）。
 *   A. PC：箇所を開くと、その箇所を持つワークスペースで開く（無ければ1つ作る）。別の箇所へ移っても同じワークスペースのまま。加える・切り替える・外す。命題は1つ
 *   B. 記録は番号を持ち、同じ箇所を持つ別のワークスペースには混ざらない。以前の記録（番号なし）はどちらにも出る。移っただけの箇所で記録すると、その箇所が入る
 *   C. 書き出し：ワークスペースの箇所をすべて並べ、題名と命題は1回。選択は箇所ごとに残る。箇所が1つなら、これまでと同じ形
 *   D. ほかのワークスペースへの切り替え・ピン留め・「← 戻る」・再読み込み。知らない番号・番号なしの URL
 *   H. #955 の列（本文2列）が、箇所・ワークスペースの切り替えと再読み込みで残る
 *   E. スマホ幅：箇所シートの中の箇所。端末に残した箇所の引き継ぎ（1度だけ）。横にはみ出さない
 *   F. ホーム：行はワークスペースごと。続きから・以前のワークスペース・件数・過去の記録の行き先。箇所を入れて開くと、あるものを開き直す
 *   R. ホームの行の「…」（#965）：ピン留め・非表示・復元。メニューの閉じ方。記録だけの行。続きからは変わらない。列が無いとき・保存できないとき
 *   G. 「続きからと履歴を消す」：開いただけのものは消え、中身のあるものは隠れるだけ。元に戻せる。「記録を全部消す」で命題も空になる
 *   N. SQL の実行前（表が無い）：番号を付けず、これまでの画面のまま。読めないとき・保存できないとき
 * 実行：node tests/browser/verify-prep-workspaces.cjs（ONLY=pc,rec… で一部だけ。SHOTS=<dir> でスクリーンショット）
 */
'use strict';
const pickPlace = require('./lib/pick-place.cjs');
const { openExport, closeExport, exportHere } = require('./lib/export-tab.cjs');   /* #954 */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./lib/pdf-static-server.cjs');
const { newDb, newPage, newWorks } = require('./lib/prep-export-mock.cjs');

const SHOTS = process.env.SHOTS || '';
const T = { timeout: 25000 };
const MOBILE = { viewport: { width: 390, height: 844 }, mobile: true };
let fail = 0, base = '', browser = null;
const check = (name, ok, detail) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 900)}`); };
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };

const ready = async (page) => { await page.waitForFunction(() => window.__compare && window.__compare.state.ref && window.__compare.state.shown && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 40000 }); await page.waitForTimeout(500); };
const goto = async (page, url) => { await page.goto(base + url); await ready(page); };
const side = (page) => page.evaluate(() => {
  const el = document.querySelector('.cmp-side'), out = {};
  let h = '';
  for (const x of el.children) {
    if (x.matches('h2')) { h = x.textContent; out[h] = out[h] || []; }
    if (x.matches('ul')) out[h].push(...[...x.querySelectorAll('.cmp-side-g')].map((b) => b.textContent + (b.getAttribute('aria-current') ? '*' : '')));
  }
  return Object.assign(out, { add: !!el.querySelector('[data-side-act="add"]'), drop: el.querySelectorAll('[data-side-act="drop"]').length, rec: el.querySelector('[data-side-act="rec"] .cmp-side-c').textContent });
});
const HERE = 'このワークスペースの箇所', RECENT = '最近のワークスペース';
const wsOf = (page) => new URL(page.url()).searchParams.get('ws');
const settle = (page) => page.waitForTimeout(700);
const row = (o) => Object.assign({ id: 'r' + Math.random().toString(36).slice(2, 8), kind: 'memo', book: 'JHN', chapter: 3, verse: 16, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: 'メモ', created_at: '2026-12-29T00:00:00Z', updated_at: '2026-12-29T00:00:00Z', place_from: 16, place_to: 18, workspace_id: null }, o);
const pathsOf = (db, id) => [...db.works.places.values()].filter((x) => x.workspace_id === id).sort((a, b) => (a.added_at < b.added_at ? -1 : 1)).map((x) => x.path);
const JHN = '/prep/jhn/3-16-18', LUK = '/prep/luk/15-1-7', DEU = '/prep/deu/2-24-37';
/* 同じ章の隣の範囲へ、箇所シートで移る（前／次のボタンは #954 で外した） */
const goPlace = async (page) => {
  const r = await page.evaluate(() => { const { ref, chapterVerses } = window.__compare.state; return { from: ref.from, to: ref.to, last: chapterVerses[chapterVerses.length - 1] }; });
  const n = r.to - r.from;
  await pickPlace(page, r.to + 1 + n <= r.last ? { from: r.to + 1, to: r.to + 1 + n } : { from: 1, to: 1 + n });
  await page.waitForFunction((f) => window.__compare.state.ref.from !== f, r.from, T); await ready(page);
};

const PARTS = {
  async pc() {
    const db = newDb({ works: newWorks() });
    const page = await newPage(browser, db);
    await goto(page, '/prep/JHN/3/16-18');
    await settle(page);
    const id = wsOf(page);
    check('A1 無ければ、その箇所で1つ作る', db.works.rows.size === 1 && db.works.rows.has(id) && pathsOf(db, id).join() === JHN, [...db.works.rows.values()]);
    let s = await side(page);
    check('A2 左の面：このワークスペースの箇所と、最近のワークスペース。1つだけなら外すボタンは無い', s[HERE].join() === 'ヨハネ 3:16–18*' && s[RECENT].join() === 'ヨハネ 3:16–18*' && !s.add && s.drop === 0, s);
    await shot(page, 'pc-1');
    await goPlace(page);
    await settle(page);
    s = await side(page);
    check('A3 移っただけでは増えない（同じワークスペースのまま。「＋ この箇所を加える」が出る）', wsOf(page) === id && db.works.rows.size === 1 && pathsOf(db, id).length === 1 && s.add && s[HERE].length === 1 && !s[HERE][0].endsWith('*'), s);
    check('A4 続きからには、移っただけの箇所を残さない', db.works.rows.get(id).last_path === JHN && db.place.last_path === JHN && await page.evaluate(() => localStorage.getItem('prep_last_place_v1')) === '/prep/JHN/3/16-18', db.place);
    await page.click('.cmp-side [data-side-act="add"]', T);
    await settle(page);
    s = await side(page);
    check('A5 加えると並び、名前は書を1回だけ書く', pathsOf(db, id).length === 2 && !s.add && s.drop === 2 && s[HERE][1].endsWith('*') && /^ヨハネ 3:16–18・3:\d+–\d+\*$/.test(s[RECENT][0]), s);
    await shot(page, 'pc-2');
    await page.fill('.cmp-bar-prop [data-prop="in"]', '神は世を愛された');
    await page.click('.cmp-bar-prop [data-prop="save"]', T);
    await settle(page);
    check('A6 命題はワークスペースに保存する（箇所ごとの表には書かない）', db.works.rows.get(id).proposition === '神は世を愛された' && db.drafts.size === 0, db.works.rows.get(id));
    await page.click('.cmp-side [data-side-act="go"][data-path="/prep/JHN/3/16-18"]', T);
    await ready(page);
    check('A7 箇所を切り替えても命題は同じ', await page.inputValue('.cmp-bar-prop [data-prop="in"]') === '神は世を愛された' && page.url().includes('/prep/JHN/3/16-18?ws=' + id), page.url());
    await page.click('.cmp-side [data-side-act="drop"] >> nth=1', T);
    await settle(page);
    s = await side(page);
    check('A8 外すと一覧から消え、最後の1つは外せない', pathsOf(db, id).join() === JHN && s.drop === 0, s);
    check('A9 履歴の表には書かない', !db.log.some((x) => x.path === 'prep_place_history'), db.log.filter((x) => x.path === 'prep_place_history'));
    check('A10 画面のエラーは無い', !page.errors.length, page.errors);
    await page.context().close();
  },
  async rec() {
    const db = newDb({ works: newWorks([{ id: 'aaaaaaaaaa', places: [JHN, LUK], opened: 1000 }, { id: 'bbbbbbbbbb', places: [JHN], opened: 9000 }]),
      records: [row({ body: '甲の記録', workspace_id: 'aaaaaaaaaa' }), row({ body: '乙の記録', workspace_id: 'bbbbbbbbbb' }), row({ body: '以前の記録' }), row({ body: '範囲なし', place_from: null, place_to: null })] });
    const page = await newPage(browser, db);
    const lane = async () => { await page.click('.cmp-side [data-side-act="rec"]', T); await page.waitForSelector('.cmp-pane[data-unit="collected"] .cmp-coll-lead', T); return page.evaluate(() => [...document.querySelectorAll('.cmp-pane[data-unit="collected"] .cmp-coll-list')].filter((x) => !x.closest('details')).map((x) => x.textContent).join('|')); };
    await goto(page, '/prep/JHN/3/16-18');
    let t = await lane();
    check('B1 最後に開いたほうで開き、番号の違う記録は混ざらない。以前の記録は出る', wsOf(page) === 'aaaaaaaaaa' && /甲の記録/.test(t) && /以前の記録/.test(t) && /範囲なし/.test(t) && !/乙の記録/.test(t) && (await side(page)).rec === '3件', t);
    await page.click('.cmp-coll-out > summary', T); await page.waitForTimeout(400);
    check('B2 別のワークスペースの記録は、この章のほかの箇所の記録から見られる', await page.evaluate(() => /乙の記録/.test(document.querySelector('.cmp-coll-outb').textContent) && /別のワークスペース/.test(document.querySelector('.cmp-coll-outb').textContent)));
    await shot(page, 'rec-1');
    await goto(page, '/prep/JHN/3/16-18?ws=bbbbbbbbbb');
    t = await lane();
    check('B3 番号で開いたほうの記録だけになる', /乙の記録/.test(t) && !/甲の記録/.test(t) && /以前の記録/.test(t), t);
    await goPlace(page);
    const now = await page.evaluate(() => location.pathname);
    await lane();
    await page.fill('.cmp-pane[data-unit="collected"] .cmp-coll-form .cmp-coll-in', '次の箇所のメモ');
    await page.click('.cmp-pane[data-unit="collected"] .cmp-coll-form [data-coll="save"]', T);
    await settle(page);
    const last = db.records[db.records.length - 1];
    check('B4 記録に番号と範囲が付き、記録した箇所はワークスペースに入る', last.body === '次の箇所のメモ' && last.workspace_id === 'bbbbbbbbbb' && last.place_from != null && pathsOf(db, 'bbbbbbbbbb').length === 2 && (await side(page))[HERE].length === 2, { last, p: pathsOf(db, 'bbbbbbbbbb'), now });
    check('B5 以前の記録は書き換えない', db.records.filter((r) => r.workspace_id == null).length === 2 && !db.log.some((x) => x.path === 'collected_items' && x.method === 'PATCH'));
    check('B6 画面のエラーは無い', !page.errors.length, page.errors);
    await page.context().close();
  },
  async exp() {
    const db = newDb({ works: newWorks([{ id: 'aaaaaaaaaa', places: [JHN, DEU], proposition: '約束を果たす神', opened: 0 }]),
      records: [row({ body: 'ヨハネのメモ', workspace_id: 'aaaaaaaaaa' }), row({ book: 'DEU', chapter: 2, verse: 30, place_from: 24, place_to: 37, body: '申命記のメモ', workspace_id: 'aaaaaaaaaa' }), row({ book: 'DEU', chapter: 2, verse: 30, place_from: 24, place_to: 37, body: '別件のメモ', workspace_id: 'zzzzzzzzzz' })] });
    let page = await newPage(browser, db);
    await goto(page, '/prep/JHN/3/16-18');
    const openExp = async () => { page = await openExport(page); await page.waitForSelector('#cmp-pex [data-pex-foot]', T); };
    const md = async () => { await page.evaluate(() => { window.__clip = null; }); await page.click('#cmp-pex [data-pex="md"]', T); await page.waitForFunction(() => window.__clip, null, T); return page.evaluate(() => window.__clip.text); };
    await openExp();
    check('C1 タブは「このワークスペース」。箇所ごとにまとまり、開いている箇所だけ開いている', await page.evaluate(() => document.querySelector('[data-exp-tab="here"]').textContent === 'このワークスペース' && document.querySelector('.cmp-exp-place').textContent === 'ヨハネ 3:16–18・申命 2:24–37' && [...document.querySelectorAll('.cmp-pex-part')].map((x) => x.open).join() === 'true,false'), await page.evaluate(() => document.querySelector('#cmp-export').textContent.slice(0, 300)));
    await shot(page, 'exp-1');
    let t = await md();
    check('C2 題名と命題は1回、箇所ごとの見出し、出典は最後に1つ', t.startsWith('## ヨハネ 3:16–18・申命 2:24–37\n') && t.split('約束を果たす神').length === 2 && /## \[ヨハネの福音書 3:16–18\]/.test(t) && /## \[申命記 2:24–37\]/.test(t) && t.split('### 出典').length === 2 && t.indexOf('ヨハネのメモ') < t.indexOf('申命記のメモ') && !t.includes('別件のメモ'), t);
    await page.click('.cmp-pex-part:nth-of-type(2) > summary', T);
    const rec = db.records[1].id;
    await page.uncheck(`#cmp-pex [data-pex-item="rec:${rec}"]`, T);
    await page.waitForTimeout(900);
    check('C3 選択は箇所ごとに残す', JSON.stringify(db.works.places.get(`aaaaaaaaaa|${DEU}`).choice) === JSON.stringify({ 2: { off: [`rec:${rec}`] } }) && db.works.places.get(`aaaaaaaaaa|${JHN}`).choice === null && db.drafts.size === 0, [...db.works.places.values()]);
    t = await md();
    check('C4 外した項目は入らない', !t.includes('申命記のメモ') && t.includes('ヨハネのメモ'), t);
    await page.reload(); await page.waitForSelector('#cmp-pex [data-pex-foot]', T);
    check('C5 開き直しても残る', await page.evaluate((r) => !document.querySelector(`[data-pex-item="rec:${r}"]`).checked, rec));
    const [dl] = await Promise.all([page.waitForEvent('download', T), page.click('#cmp-pex [data-pex="txt"]', T)]);
    const txt = fs.readFileSync(await dl.path(), 'utf8');
    check('C6 テキストの箇所の見出しと、ファイルの名前', /◆ ヨハネの福音書 3:16–18/.test(txt) && /^moreskosh-JHN-3-16-18-plus1-\d{8}\.txt$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    page = await closeExport(page);
    await page.click('.cmp-side [data-side-act="drop"][data-path="/prep/DEU/2/24-37"]', T);
    await settle(page); await openExp();
    t = await md();
    check('C7 箇所が1つなら、まとまりの見出しは無い（これまでの形）', !(await page.$('.cmp-pex-part')) && t.startsWith('## [ヨハネの福音書 3:16–18](') && t.includes('ヨハネのメモ'), t);
    check('C8 外した箇所の記録は消えない', db.records.length === 3);
    check('C9 画面のエラーは無い', !page.errors.length, page.errors);
    await page.context().close();
  },
  async nav() {
    const db = newDb({ works: newWorks([{ id: 'aaaaaaaaaa', places: [JHN], opened: 5000, proposition: '甲' }, { id: 'bbbbbbbbbb', places: [LUK, DEU], last: DEU, opened: 90000, proposition: '乙' }]) });
    const page = await newPage(browser, db);
    await goto(page, '/prep/JHN/3/16-18');
    await page.click('.cmp-side [data-side-act="work"][data-id="bbbbbbbbbb"]', T);
    await ready(page);
    check('D1 別のワークスペースは、最後の箇所から開く', page.url().endsWith('/prep/DEU/2/24-37?ws=bbbbbbbbbb') && await page.inputValue('.cmp-bar-prop [data-prop="in"]') === '乙', page.url());
    await page.click('[data-act="link-back"]', T); await ready(page);
    check('D2 「← 戻る」で、元のワークスペースの元の箇所へ', page.url().endsWith('/prep/JHN/3/16-18?ws=aaaaaaaaaa') && await page.inputValue('.cmp-bar-prop [data-prop="in"]') === '甲', page.url());
    await page.click('.cmp-side [data-side-act="pin"][data-id="bbbbbbbbbb"]', T); await settle(page);
    check('D3 ピン留めはワークスペースに付く', !!db.works.rows.get('bbbbbbbbbb').pinned_at && (await side(page))['ピン留め済み'].join() === 'ルカ 15:1–7・申命 2:24–37', await side(page));
    await goPlace(page); const u = page.url();
    await page.reload(); await ready(page);
    check('D4 移っただけの箇所で再読み込みしても、同じワークスペース', page.url() === u && db.works.rows.size === 2, [u, page.url()]);
    await goto(page, '/prep/LUK/15/1-7?ws=cccccccccc');
    check('D5 知らない番号は使わず、その箇所のワークスペースで開く', wsOf(page) === 'bbbbbbbbbb' && db.works.rows.size === 2, page.url());
    await goto(page, '/prep/LUK/15/1-7?ws=%22%3E%3Cb%3E');
    check('D6 読めない番号も同じ', wsOf(page) === 'bbbbbbbbbb', page.url());
    await page.click('.cmp-pane[data-idx="0"] .cmp-body [data-token-id] >> nth=0', T); await page.waitForSelector('.cmp-card.is-open [data-entry-tab]', T);
    const href = await page.getAttribute('.cmp-card.is-open [data-entry-tab]', 'href');
    check('D7 新しいタブで開く先にも番号が付く', /\?ws=bbbbbbbbbb#t=/.test(href || ''), href);
    if (href) { await page.goto(base + '/privacy'); await page.goto(base + href); await page.waitForSelector('.is-solo', T); await page.waitForTimeout(1200); check('D8 中身だけのページでは作らない・開いたことを残さない', db.works.rows.size === 2 && wsOf(page) === 'bbbbbbbbbb', page.url()); }
    db.fail.works = 'write';
    await goto(page, '/prep/JHN/3/16-18');
    await page.fill('.cmp-bar-prop [data-prop="in"]', '書き直し'); await page.click('.cmp-bar-prop [data-prop="save"]', T); await settle(page);
    check('D9 保存できないときは知らせ、書いた文は残る', /保存できませんでした/.test(await page.textContent('.cmp-bar-prop .cmp-prop-msg')) && await page.inputValue('.cmp-bar-prop [data-prop="in"]') === '書き直し' && db.works.rows.get('aaaaaaaaaa').proposition === '甲');
    db.fail = {};
    const draft = (b, c, f, t, x) => db.drafts.set(`${b}.${c}.${f}.${t}`, { user_id: 'u', book: b, chapter: c, verse_from: f, verse_to: t, proposition: x, choice: { off: ['x'] } });
    draft('ROM', 1, 16, 17, '前に箇所で書いた命題'); draft('LUK', 15, 1, 7, '前の命題2');
    db.works.rows.get('bbbbbbbbbb').proposition = null;
    await goto(page, '/prep/ROM/1/16-17'); await settle(page);
    check('D11 箇所ごとに書いていた命題は、箇所が1つのワークスペースへ引き継ぐ', await page.inputValue('.cmp-bar-prop [data-prop="in"]') === '前に箇所で書いた命題' && db.works.rows.get(wsOf(page)).proposition === '前に箇所で書いた命題', [...db.works.rows.values()]);
    await page.fill('.cmp-bar-prop [data-prop="in"]', ''); await page.click('.cmp-bar-prop [data-prop="save"]', T); await settle(page);
    await page.reload(); await ready(page); await settle(page);
    check('D12 空にして保存したら、前の命題は戻らない', await page.inputValue('.cmp-bar-prop [data-prop="in"]') === '' && db.works.rows.get(wsOf(page)).proposition === '', db.works.rows.get(wsOf(page)));
    await goto(page, '/prep/LUK/15/1-7'); await settle(page);
    check('D13 箇所が2つ以上あるワークスペースには引き継がない（どれの命題か決められない）', wsOf(page) === 'bbbbbbbbbb' && await page.inputValue('.cmp-bar-prop [data-prop="in"]') === '' && db.works.rows.get('bbbbbbbbbb').proposition === null);
    check('D10 画面のエラーは無い', !page.errors.length, page.errors);
    await page.context().close();
  },
  /* H：#955（列のタブ・同じ中身の列）と合わせて使う */
  async cols() {
    const db = newDb({ works: newWorks([{ id: 'aaaaaaaaaa', places: [JHN, LUK], opened: 1000 }, { id: 'bbbbbbbbbb', places: ['/prep/rom/1-16-17'], opened: 9000 }]) });
    const page = await newPage(browser, db, { viewport: { width: 1720, height: 900 } });
    const cols = () => page.evaluate(() => [...document.querySelectorAll('.cmp-pane')].map((x) => x.dataset.col).join());
    await goto(page, '/prep/JHN/3/16-18');
    await page.click('[data-act="col-add"] >> nth=0', T); await page.click('[data-act="col-pick"][data-v="read"]', T); await ready(page);
    const c0 = await cols();
    check('H1 本文を2列にできる（#955）', /read~2/.test(c0) && wsOf(page) === 'aaaaaaaaaa', c0);
    await shot(page, 'pc-cols');
    await page.click('.cmp-side [data-side-act="go"][data-path="/prep/LUK/15/1-7"]', T); await ready(page);
    const c1 = await cols();
    await page.click('.cmp-side [data-side-act="work"][data-id="bbbbbbbbbb"]', T); await ready(page);
    const c2 = await cols(), u2 = page.url();
    check('H2 箇所を切り替えても、ワークスペースを切り替えても、列は同じ', c1 === c0 && c2 === c0 && u2.endsWith('/prep/ROM/1/16-17?ws=bbbbbbbbbb'), [c0, c1, c2, u2]);
    const body = await page.evaluate(() => [...document.querySelectorAll('.cmp-pane[data-unit="read"], .cmp-pane[data-col^="read"]')].map((x) => /16/.test(x.textContent) && !/15:1/.test(x.textContent)));
    check('H3 どちらの本文の列も、切り替えた先の箇所になる', body.length === 2 && body.every(Boolean), body);
    await page.click('[data-act="link-back"]', T); await ready(page);
    await page.reload(); await ready(page);
    check('H4 戻る・再読み込みでも、箇所とワークスペースと列が残る', page.url().endsWith('/prep/LUK/15/1-7?ws=aaaaaaaaaa') && await cols() === c0, [page.url(), await cols()]);
    await exportHere(page); await page.waitForSelector('#cmp-pex [data-pex-foot]', T);
    check('H5 書き出しは箇所ごとのまま。はみ出しとエラーは無い', await page.evaluate(() => document.querySelectorAll('.cmp-pex-part').length === 2 && document.documentElement.scrollWidth <= innerWidth + 1) && !page.errors.length, page.errors);
    await page.context().close();
  },
  async sp() {
    const db = newDb({ works: newWorks([{ id: 'aaaaaaaaaa', places: [JHN, LUK], opened: 5000 }]) });
    const page = await newPage(browser, db, Object.assign({}, MOBILE, { storage: { prep_place_chips_v1: JSON.stringify(['/prep/LUK/15/1-7', '/prep/ROM/1/16-17', '/prep/GEN/1/1-5']) } }));
    await goto(page, '/prep/JHN/3/16-18');
    const chips = () => page.evaluate(() => ({ head: (document.querySelector('#cmp-chips .cmp-chips-h') || {}).textContent, l: [...document.querySelectorAll('.cmp-chip-b')].map((x) => x.textContent), x: document.querySelectorAll('.cmp-chip-x').length, add: (document.querySelector('.cmp-chip-keep') || {}).textContent }));
    const sheet = async () => { await page.click('#cmp-pn [data-act="place"]', T); await page.waitForSelector('#cmp-place:not([hidden])', T); await page.waitForTimeout(300); };
    await settle(page);
    const names = [...db.works.rows.keys()].filter((k) => k !== 'aaaaaaaaaa').map((k) => pathsOf(db, k).join());
    check('E1 端末に残した箇所は、どのワークスペースにも無いものだけを1つずつのワークスペースにする', names.sort().join() === '/prep/gen/1-1-5,/prep/rom/1-16-17' && wsOf(page) === 'aaaaaaaaaa', names);
    await sheet();
    let c = await chips();
    check('E2 箇所シートに、このワークスペースのほかの箇所が並ぶ', c.head === 'このワークスペースの箇所' && c.l.join() === 'ルカ 15:1–7' && c.x === 1 && !c.add, c);
    await shot(page, 'sp-1');
    await page.click('.cmp-chip-b', T); await ready(page);
    check('E3 押すとその箇所へ移る', page.url().endsWith('/prep/LUK/15/1-7?ws=aaaaaaaaaa'), page.url());
    await sheet();
    await page.click('[data-act="pk-step"][data-v="ch"]', T); await page.click('#cmp-pk-ch [data-v="10"]', T); await page.click('[data-act="pk-go"]', T); await ready(page);
    await sheet();
    c = await chips();
    check('E4 移った先では「＋ この箇所を加える」。押すと入る', c.add === '＋ この箇所を加える' && c.l.length === 2, c);
    await shot(page, 'sp-2');
    await page.click('.cmp-chip-keep', T); await settle(page);
    check('E5 加わる', pathsOf(db, 'aaaaaaaaaa').includes('/prep/luk/10') && !(await chips()).add, pathsOf(db, 'aaaaaaaaaa'));
    await page.click('.cmp-chip-x >> nth=0', T); await settle(page);
    check('E6 ×で外れる', pathsOf(db, 'aaaaaaaaaa').length === 2, pathsOf(db, 'aaaaaaaaaa'));
    check('E7 横にはみ出さない', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const n = db.works.rows.size;
    await page.reload(); await ready(page); await settle(page);
    check('E8 引き継ぎは1度だけ。端末のデータは消さない', db.works.rows.size === n && await page.evaluate(() => JSON.parse(localStorage.getItem('prep_place_chips_v1')).length) === 3);
    await exportHere(page); await page.waitForSelector('#cmp-pex [data-pex-foot]', T);
    await shot(page, 'sp-3');
    check('E9 書き出しも横にはみ出さない・画面のエラーは無い', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && document.querySelectorAll('.cmp-pex-part').length === 2) && !page.errors.length, page.errors);
    await page.context().close();
  },
  async home() {
    for (const [name, opt] of [['PC', {}], ['スマホ幅', MOBILE]]) {
      const db = newDb({ works: newWorks([{ id: 'aaaaaaaaaa', places: [JHN, '/prep/jhn/4-1-6', LUK, DEU], last: LUK, opened: 5000 }, { id: 'bbbbbbbbbb', places: [JHN], opened: 90000 }]),
        records: [row({ workspace_id: 'aaaaaaaaaa' }), row({ workspace_id: 'bbbbbbbbbb', body: '乙だけ' }), row({}), row({ book: 'ROM', chapter: 1, verse: 16, place_from: 16, place_to: 17, body: '行き場のない記録' })] });
      const page = await newPage(browser, db, opt);
      const load = async () => { await page.goto(base + '/prep/home'); await page.waitForSelector('#dsh-cont', T); await page.waitForFunction(() => !document.querySelector('.dsh-wait, .dsh-hold'), null, T); await page.waitForTimeout(400); };
      const see = () => page.evaluate(() => ({ cont: document.querySelector('.dsh-cont-p').textContent, meta: document.querySelector('#dsh-cont').textContent, href: document.querySelector('#dsh-cont').getAttribute('href'), rows: [...document.querySelectorAll('#dsh-recent .dsh-item')].map((x) => [x.querySelector('.dsh-item-t').textContent, x.getAttribute('href'), x.querySelector('.dsh-item-m').textContent]) }));
      await load();
      let s = await see();
      check(`F1 ${name}：続きから＝最後に開いたワークスペース（箇所をつないだ名前。最後の箇所を開く）`, s.cont === 'ヨハネ 3:16–18・4:1–6・ルカ 15:1–7 ほか1箇所' && s.href === '/prep/LUK/15/1-7?ws=aaaaaaaaaa' && /メモ 2/.test(s.meta), s);
      check(`F2 ${name}：以前のワークスペースは1件1行。どこにも入らない記録は箇所の行で残る`, s.rows.length === 2 && s.rows.some((r) => r[0] === 'ヨハネ 3:16–18' && r[1] === '/prep/JHN/3/16-18?ws=bbbbbbbbbb') && s.rows.some((r) => r[1] === '/prep/ROM/1/16-17'), s.rows);
      await shot(page, `home-${name === 'PC' ? 'pc' : 'sp'}`);
      if (name !== 'PC') {
        await page.click('.dsh-more[data-key="bbbbbbbbbb"]', T); await page.click('.dsh-rowmenu [data-act="pin"]', T); await settle(page);
        check('F3 スマホ幅：ピン留め', !!db.works.rows.get('bbbbbbbbbb').pinned_at && await page.evaluate(() => /ピン留め済み/.test(document.querySelector('#dsh-recent').textContent)));
      } else {
        await page.fill('#dsh-past-q', '乙だけ'); await page.waitForTimeout(300);
        check('F4 過去の記録は、そのワークスペースで開く', await page.getAttribute('#dsh-past .dsh-item', 'href') === '/prep/JHN/3/16-18?ws=bbbbbbbbbb#m=collected');
      }
      await page.fill('#dsh-q', 'ヨハネ 3:16-18'); await page.press('#dsh-q', 'Enter'); await ready(page); await settle(page);
      check(`F5 ${name}：入れた箇所のワークスペースがあれば、最後に開いたものを開き直す`, wsOf(page) === 'aaaaaaaaaa' && db.works.rows.size === 2, page.url());
      await load();
      await page.fill('#dsh-q', 'ローマ 8:1-4'); await page.press('#dsh-q', 'Enter'); await ready(page); await settle(page);
      check(`F6 ${name}：無ければ新しく作る`, db.works.rows.size === 3 && pathsOf(db, wsOf(page)).join() === '/prep/rom/8-1-4', page.url());
      await load(); s = await see();
      check(`F7 ${name}：続きからが替わり、前のものは一覧へ。はみ出しとエラーは無い`, s.cont === 'ローマ 8:1–4' && s.rows.length === 3 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1) && !page.errors.length, [s, page.errors]);
      await page.context().close();
    }
  },
  async hide() {
    const make = (extra) => newDb(Object.assign({ works: newWorks([{ id: 'aaaaaaaaaa', places: [JHN], opened: 5000 }, { id: 'bbbbbbbbbb', places: [LUK], opened: 60000, proposition: '命題', outline: [{ t: '一', v: [] }] }, { id: 'cccccccccc', places: [DEU], opened: 90000, pinned: true }]),
      records: [row({ book: 'LUK', chapter: 15, verse: 1, place_from: 1, place_to: 7, workspace_id: 'bbbbbbbbbb' }), row({ book: 'ROM', chapter: 1, verse: 16, place_from: 16, place_to: 17, body: '行き場のない記録' })] }, extra));
    const load = async (page) => { await page.goto(base + '/prep/home'); await page.waitForSelector('#dsh-recent .dsh-item', T); await page.waitForFunction(() => !document.querySelector('.dsh-wait, .dsh-hold'), null, T); await page.waitForTimeout(400); };
    const see = (page) => page.evaluate(() => {
      const t = (q) => [...document.querySelectorAll(q)].map((x) => x.querySelector('.dsh-item-t').textContent);
      return { cont: document.querySelector('.dsh-cont-p').textContent, pins: t('#dsh-recent .dsh-pins .dsh-row'), rows: t('#dsh-recent > .dsh-list .dsh-row'), hidden: t('.dsh-hidden .dsh-row'), head: !!document.querySelector('.dsh-hidden'), open: !!document.querySelector('.dsh-hidden[open]'), menu: [...document.querySelectorAll('.dsh-rowmenu button')].map((b) => b.textContent), over: document.documentElement.scrollWidth - innerWidth };
    });
    const act = async (page, key, a) => { await page.click(`.dsh-more[data-key="${key}"]`, T); await page.click(`.dsh-rowmenu [data-act="${a}"]`, T); await settle(page); };
    const ROM = '/prep/ROM/1/16-17';
    for (const [name, opt, tag] of [['PC', {}, 'pc'], ['スマホ幅', MOBILE, 'sp']]) {
      const db = make();
      const page = await newPage(browser, db, opt);
      await load(page);
      let s = await see(page);
      check(`R1 ${name}：各行の右端は「…」1つだけ。非表示0件では見出しが無い`, !s.head && s.pins.join() === '申命記 2:24–37' && s.rows.join() === 'ルカ 15:1–7,ローマ 1:16–17' && await page.evaluate(() => [...document.querySelectorAll('#dsh-recent .dsh-row')].every((r) => r.querySelectorAll('button').length === 1 && r.querySelector('.dsh-more[aria-label$="の操作"][aria-expanded="false"]')) && !document.querySelector('.dsh-pin')), s);
      await page.click('.dsh-more[data-key="bbbbbbbbbb"]', T); await page.waitForTimeout(200);
      s = await see(page);
      check(`R2 ${name}：「…」は開かずにメニュー（aria-expanded）`, s.menu.join() === 'ピン留めする,非表示にする' && /\/prep\/home$/.test(page.url()) && await page.getAttribute('.dsh-more[data-key="bbbbbbbbbb"]', 'aria-expanded') === 'true' && s.over <= 0, [s, page.url()]);
      await shot(page, `home965-${tag}-menu`);
      await page.keyboard.press('Escape');
      const esc = !(await see(page)).menu.length && await page.evaluate(() => document.activeElement.dataset.key === 'bbbbbbbbbb');
      await page.click('.dsh-more[data-key="bbbbbbbbbb"]', T); await page.click('#dsh-recent-h');
      const out = !(await see(page)).menu.length;
      await page.click('.dsh-more[data-key="cccccccccc"]', T);
      const pinned = (await see(page)).menu.join() === 'ピン留めを外す,非表示にする';
      await page.click('.dsh-more[data-key="cccccccccc"]', T);
      check(`R3 ${name}：Esc・外側・もう一度の「…」で閉じる。ピン留め中は「外す」`, esc && out && pinned && !(await see(page)).menu.length, [esc, out, pinned]);
      await act(page, 'cccccccccc', 'hide');
      s = await see(page);
      check(`R4 ${name}：非表示にするとピン留め済みからも外れ、畳んだ見出しが出る。ピンは保持・何も消えない`, !s.menu.length && !s.pins.length && !s.rows.includes('申命記 2:24–37') && s.head && !s.open && s.hidden.join() === '申命記 2:24–37' && !!db.works.rows.get('cccccccccc').hidden_at && !!db.works.rows.get('cccccccccc').pinned_at && db.works.rows.size === 3 && db.records.length === 2, [s, db.works.rows.get('cccccccccc')]);
      await act(page, 'bbbbbbbbbb', 'hide');
      s = await see(page);
      check(`R5 ${name}：記録・命題・アウトラインのあるものも、残ったまま非表示。記録の行に化けない`, s.hidden.length === 2 && s.rows.join() === 'ローマ 1:16–17' && s.cont === 'ヨハネ 3:16–18' && db.works.rows.get('bbbbbbbbbb').proposition === '命題' && !!db.works.rows.get('bbbbbbbbbb').outline && db.records.length === 2, s);
      await load(page);
      s = await see(page);
      check(`R6 ${name}：開き直しても非表示のまま（畳んである）`, s.hidden.length === 2 && !s.open && s.rows.join() === 'ローマ 1:16–17', s);
      await page.click('.dsh-hidden summary', T);
      await shot(page, `home965-${tag}-hidden`);
      await page.click('.dsh-restore[data-id="cccccccccc"]', T); await settle(page);
      s = await see(page);
      check(`R7 ${name}：復元すると元のまとまり（ピン留め済み）に戻る。一覧は開いたまま`, s.pins.join() === '申命記 2:24–37' && s.hidden.join() === 'ルカ 15:1–7' && s.open && db.works.rows.get('cccccccccc').hidden_at === null, s);
      await page.click('.dsh-restore[data-id="bbbbbbbbbb"]', T); await settle(page);
      s = await see(page);
      check(`R8 ${name}：全部復元すると見出しが消える`, !s.head && s.rows.join() === 'ルカ 15:1–7,ローマ 1:16–17', s);
      await act(page, ROM, 'hide');
      s = await see(page);
      const made = [...db.works.rows.values()].find((r) => r.last_path === '/prep/rom/1-16-17');
      check(`R9 ${name}：記録だけの行も非表示にできる（その箇所のワークスペースを作る）。続きからは変わらない`, !!made && !!made.hidden_at && s.cont === 'ヨハネ 3:16–18' && s.hidden.join() === 'ローマ 1:16–17' && !s.rows.includes('ローマ 1:16–17') && db.records.length === 2, [s, made]);
      await load(page); s = await see(page);
      await page.click('.dsh-hidden summary', T); await page.click('.dsh-restore', T); await settle(page);
      const back = await see(page);
      check(`R10 ${name}：読み直しても続きからは同じ。復元すると行が戻る`, s.cont === 'ヨハネ 3:16–18' && !back.head && back.rows.includes('ローマ 1:16–17') && !page.errors.length, [s, back, page.errors]);
      await page.click('#dsh-recent .dsh-row .dsh-item', T); await page.waitForURL((u) => u.pathname !== '/prep/home');
      check(`R11 ${name}：行を押すと開く`, true);
      await page.context().close();
    }
    const d2 = make(); d2.works.noHidden = true;
    const p2 = await newPage(browser, d2);
    await load(p2);
    await act(p2, 'bbbbbbbbbb', 'hide');
    let s = await see(p2);
    check('R12 非表示の列が無いとき：一覧はそのまま出て、非表示は保存できないと知らせる。何も書かない', await p2.textContent('#dsh-row-msg') === '非表示は保存できません。' && !s.head && s.rows.length === 2 && !d2.log.some((x) => x.path === 'prep_workspaces' && x.method !== 'GET') && !p2.errors.length, [s, p2.errors]);
    await act(p2, 'bbbbbbbbbb', 'pin');
    check('R13 非表示の列が無くても、ピン留めはできる', !!d2.works.rows.get('bbbbbbbbbb').pinned_at && (await see(p2)).pins.includes('ルカ 15:1–7') && !(await p2.textContent('#dsh-row-msg')));
    await p2.context().close();
    const d3 = make();
    const p3 = await newPage(browser, d3);
    await load(p3);
    d3.fail = { works: 'write' };
    await act(p3, 'bbbbbbbbbb', 'hide');
    s = await see(p3);
    check('R14 保存に失敗したら行を戻して知らせる', /非表示を保存できませんでした/.test(await p3.textContent('#dsh-row-msg')) && !s.head && s.rows.includes('ルカ 15:1–7'), s);
    await p3.context().close();
    const d4 = newDb({ works: newWorks([]), records: [row({ book: 'ROM', chapter: 1, verse: 16, place_from: 16, place_to: 17 }), row({ book: 'JHN', chapter: 3, updated_at: '2026-12-01T00:00:00Z', created_at: '2026-12-01T00:00:00Z' })] });
    const p4 = await newPage(browser, d4);
    await p4.goto(base + '/prep/home'); await p4.waitForSelector('#dsh-recent .dsh-item', T); await p4.waitForTimeout(600);
    const before = (await see(p4));
    await p4.click('.dsh-more', T); await p4.click('.dsh-rowmenu [data-act="hide"]', T); await settle(p4);
    s = await see(p4);
    check('R15 ワークスペースが1つも無いときも、続きからは入れ替わらない', s.cont === before.cont && s.hidden.join() === before.rows[0] && !p4.errors.length, [before, s, p4.errors]);
    await p4.context().close();
  },
  async clear() {
    const db = newDb({ place: { last_path: JHN, last_at: new Date().toISOString(), recent: [], cleared_at: null }, works: newWorks([
      { id: 'aaaaaaaaaa', places: ['/prep/jhn/1-1-5'], opened: 5000 }, { id: 'bbbbbbbbbb', places: [JHN], opened: 6000, proposition: '命題' }, { id: 'cccccccccc', places: [LUK], opened: 7000 }, { id: 'dddddddddd', places: [DEU], opened: 8000, pinned: true },
      { id: 'eeeeeeeeee', places: ['/prep/rom/1-16-17', '/prep/rom/3-21-26'], opened: 9000 }]), records: [row({ book: 'LUK', chapter: 15, verse: 1, place_from: 1, place_to: 7, workspace_id: 'cccccccccc' })] });
    const page = await newPage(browser, db);
    const clear = async () => { await page.goto(base + '/account'); await page.click('#acct-clear', T); await page.click('#acct-clear-go', T); await page.waitForFunction(() => !document.querySelector('#acct-clear-msg').hidden, null, T); };
    await clear();
    check('G1 開いただけのものだけを消す（命題・記録・ピン留め・2箇所以上は残る）', [...db.works.rows.keys()].sort().join() === 'bbbbbbbbbb,cccccccccc,dddddddddd,eeeeeeeeee', [...db.works.rows.keys()]);
    await page.click('#acct-clear-undo', T); await page.waitForFunction(() => /元に戻しました/.test(document.querySelector('#acct-clear-msg').textContent), null, T);
    check('G2 元に戻すと、箇所ごと戻る', db.works.rows.size === 5 && pathsOf(db, 'aaaaaaaaaa').join() === '/prep/jhn/1-1-5' && !db.place.cleared_at, [...db.works.rows.keys()]);
    await clear();
    await page.goto(base + '/prep/home'); await page.waitForSelector('#dsh-cont', T); await page.waitForTimeout(900);
    check('G3 ホームにはピン留めだけが残る', await page.evaluate(() => document.querySelector('.dsh-cont-p').textContent + document.querySelectorAll('#dsh-recent .dsh-item').length) === '申命記 2:24–370', await page.evaluate(() => document.querySelector('#dsh-main').innerText.slice(0, 400)));
    await goto(page, '/prep/JHN/3/16-18');
    check('G4 隠れたものも、箇所を開くと命題ごと戻る', wsOf(page) === 'bbbbbbbbbb' && await page.inputValue('.cmp-bar-prop [data-prop="in"]') === '命題', page.url());
    await page.goto(base + '/account'); await page.click('#acct-rec-delete', T); await page.waitForFunction(() => !/確かめています/.test(document.querySelector('#acct-rec-count').textContent), null, T);
    check('G5 「記録を全部消す」の件数に、命題のあるワークスペースを含める', /記録を1件と、命題・アウトラインと書き出しの選択（1件のワークスペースの分）を、すべて消します/.test(await page.textContent('#acct-rec-count')), await page.textContent('#acct-rec-count'));
    await page.click('#acct-rec-go', T); await page.waitForTimeout(900);
    check('G6 命題が空になり、ワークスペースと箇所は残る', !db.records.length && [...db.works.rows.values()].every((r) => r.proposition === null) && db.works.rows.size === 4 && db.works.places.size === 5, [...db.works.rows.values()]);
    await page.context().close();
  },
  async none() {
    const db = newDb({ records: [row({ body: '以前の記録' })] });
    const page = await newPage(browser, db);
    await goto(page, '/prep/JHN/3/16-18');
    const s = await side(page);
    check('N1 番号を付けず、これまでの画面のまま', wsOf(page) === null && !s[HERE] && s.rec === '1件' && await page.evaluate(() => !/[?]ws=/.test(document.querySelector('[data-act="export"]').getAttribute('href'))), [page.url(), s]);
    await page.fill('.cmp-bar-prop [data-prop="in"]', '箇所の命題'); await page.click('.cmp-bar-prop [data-prop="save"]', T); await settle(page);
    check('N2 命題は箇所ごとの表へ', [...db.drafts.values()].map((x) => x.proposition).join() === '箇所の命題');
    check('N3 表が無いと分かった後は、もう読みに行かない・書かない', db.log.filter((x) => /^prep_workspace/.test(x.path)).length === 1, db.log.filter((x) => /^prep_workspace/.test(x.path)));
    check('N4 履歴はこれまでどおり残す', db.log.some((x) => x.path === 'prep_place_history' && x.method === 'POST'));
    await page.context().close();
    const db2 = newDb({ works: newWorks([{ id: 'aaaaaaaaaa', places: [JHN], opened: 5000, proposition: '甲' }]), fail: { works: true } });
    const p2 = await newPage(browser, db2);
    await goto(p2, '/prep/JHN/3/16-18');
    check('N5 読めないときは、命題を空と見せずに読み込み直しを出す', /読み込めませんでした/.test(await p2.textContent('.cmp-bar-prop')) && db2.works.rows.size === 1, await p2.textContent('.cmp-bar-prop'));
    db2.fail = {};
    await p2.click('.cmp-bar-prop [data-prop="reload"]', T); await settle(p2); await settle(p2);
    check('N6 読み込み直すと、ワークスペースで開いた状態になる', wsOf(p2) === 'aaaaaaaaaa' && await p2.inputValue('.cmp-bar-prop [data-prop="in"]') === '甲' && !p2.errors.length, [p2.url(), p2.errors]);
    await p2.context().close();
  },
};

(async () => {
  const srv = await serve();
  base = `http://127.0.0.1:${srv.address().port}`;
  browser = await chromium.launch();
  const names = (process.env.ONLY || Object.keys(PARTS).join()).split(',');
  /* 流れは互いに独立（context も模擬の表も別）。2つずつ同時に動かす */
  const run = async () => { for (let k = names.shift(); k; k = names.shift()) { try { await PARTS[k](); } catch (e) { check(`${k}：最後まで動く`, false, String(e.message).slice(0, 600)); } } };
  await Promise.all([run(), run()]);
  await browser.close(); srv.close();
  console.log(fail ? `FAIL ${fail}` : 'ALL PASS');
  process.exit(fail ? 1 : 0);
})();
