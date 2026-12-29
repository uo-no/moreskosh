#!/usr/bin/env node
/**
 * verify-prep-workspace-top.cjs — FishGate ワークスペース上部の順路と書き出し・LP に寄せた見た目（キュー #660）のブラウザ検証
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium（ログイン中）で確かめる。
 *   V1. 上部は左＝FishGate（ホーム＝/prep/home）、中央＝箇所指定、右＝集めたもの（件数）・書き出す・アカウント（PC）
 *   V2. 「書き出す」は既存の書き出し（Account.exportData → AccountExport）を開くパネル。対象（アカウントの全部・この箇所だけではない）が見出しの下に読める。
 *       アカウント設定の「データの書き出し」は残り、パネルからもリンクする
 *   V3. 書き出せるものが無いとき：無反応にせず、1行で伝え、「記録」へ1操作で行ける
 *   V4. メモがあるとき：テキストで書き出すと、アカウント設定と同じ名前・中身（自分のメモを箇所ごとに）のファイルが保存される。JSON も同じ形
 *   V5. 語カードだけのとき：全部の控え（アカウント設定）への行に語カードを含むと読める
 *   V6. 初回だけ本文の上に1行の案内（凍結文言）。閉じたらこの端末では再表示しない。旧約の箇所では出さない
 *   V7. 見た目：上部・面の見出しに有彩色（緑）が無い。主操作（書き出す）だけ黒いピル＋白文字＋影、他は罫だけのピル。カードの角丸は小さめ（4px）。
 *       文字の3段（見出し語＝セリフ体で大きい＞語義＝ゴシック中程度＞番号・出典＝灰で小さい）
 *   V8. 1面表示では本文の行長に上限（約 44 字分）。2面では変えない
 *   V9. スマホ：（#719 で1段に）箇所名・書き出す・アバターが1段で画面内、書・章・節・前後は箇所シート。横にはみ出さない。集めたものは下部ナビ（件数）。
 *       書き出すのパネルも画面内
 *   V10（#715→#719）. スマホ：上部バーは1段で高さ 48px 以下（#715 の2段 65px から）。箇所名・書き出すは 40px 以上、アバターは 32px の円。
 *       ホームの入口（上部の FishGate と下部ナビの「ホーム」）が見えている
 *
 * 実行：node tests/browser/verify-prep-workspace-top.cjs  （SHOTS=<dir> でスクリーンショットを保存）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { signInBrowser, SB } = require('./lib/account-session.cjs');
const { serve } = require('./lib/pdf-static-server.cjs');

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const PC = { width: 1400, height: 900 };
const SP = { width: 390, height: 844 };
const FLOW = '語を押すと、意味と次の操作が出ます。気になるものは記録して、最後に書き出せます。';   /* #713：実挙動（スマホは語のカード）に合わせて書き換えた */

const MEMO = { id: 'm1', kind: 'memo', book: 'ROM', chapter: 1, verse: 16, verse_end: null, lemma: null, strong: null, sense_no: null, citation: null, body: '福音は力である。', created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z' };
const CARD = { id: 'k1', kind: 'word_card', book: 'ROM', chapter: 1, verse: 1, verse_end: null, lemma: 'εὐαγγέλιον', strong: 'G2098', sense_no: '1', citation: null, body: null, created_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z' };

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = signInBrowser(await chromium.launch());

  /* 書き出し（exportData）が読む表だけを、ここで返す（それ以外は account-session.cjs の既定へ回す） */
  async function open(url, vp, { collected, storage } = {}) {
    const ctx = await browser.newContext({ viewport: vp, acceptDownloads: true });
    const cors = { 'access-control-allow-origin': '*' };
    await ctx.route(SB + '/rest/v1/**', (route) => {
      const req = route.request();
      /* #745：書き出し専用の関数（POST） */
      if (req.method() === 'POST' && req.url() === SB + '/rest/v1/rpc/export_my_fishgate_records') return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ collected: collected || [], viewed: [], prep_places: null }) });
      if (req.method() !== 'GET') return route.fallback();
      const p = new URL(req.url()).pathname;
      const json = (d) => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(d) });
      if (p === '/rest/v1/collected_items') return json(collected || []);
      if (p === '/rest/v1/viewed_items' || p === '/rest/v1/user_settings' || p === '/rest/v1/pdf_history' || p === '/rest/v1/highlights' || p === '/rest/v1/pastel_pastes') return json([]);   /* highlights：#692、pastel_pastes：#831 */
      if (p === '/rest/v1/student_declarations') return /vnd\.pgrst\.object/.test(req.headers().accept || '') ? route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: 'null' }) : json([]);
      return route.fallback();
    });
    if (storage) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__seeded')) { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); sessionStorage.setItem('__seeded', '1'); } }, storage);
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/clarity/.test(m.text())) page.errors.push(m.text()); });
    await page.goto(base + url);
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
    await page.waitForTimeout(400);
    return { ctx, page };
  }
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  /* #935：書き出しは「この箇所」から始まる。ここで見るのは「すべての箇所」（この箇所は verify-prep-place-export.cjs） */
  const openExport = async (page) => {
    /* #775：スマホでは書き出すは下部ナビ（#723 の「…」のメニューから移した） */
    if (await page.isVisible('#cmp-mnav [data-pnav="export"]')) await page.click('#cmp-mnav [data-pnav="export"]');
    else await page.click('#cmp-bar [data-act="export"]');
    await page.click('#cmp-export [data-exp-tab="all"]');
    await page.waitForFunction(() => !document.getElementById('cmp-export').hidden && !/数えています/.test(document.getElementById('cmp-export').textContent), null, { timeout: 10000 });
  };
  const exp = (page) => page.evaluate(() => {
    const p = document.getElementById('cmp-export');
    const btn = (k) => { const b = p.querySelector(`[data-exp="${k}"]`); return b ? (b.disabled ? 'off' : 'on') : 'none'; };
    return { open: !p.hidden, role: p.getAttribute('role'), h: (p.querySelector('h2') || {}).textContent, t: p.textContent, txt: btn('txt'), docx: btn('docx'), json: btn('json'), items: [...p.querySelectorAll('.cmp-exp-items li')].map((x) => x.textContent).join(), x: !!p.querySelector('[data-act="export-close"][aria-label="閉じる"]'), coll: btn('coll'),
      acct: (p.querySelector('a[href^="/account?return="][href$="#acct-export-h"]') || {}).textContent || '', expanded: document.querySelector('[data-act="export"]').getAttribute('aria-expanded') };
  });

  /* ───── V1・V6・V7・V8：PC（初めての端末） ───── */
  {
    const { ctx, page } = await open('/prep/rom/1-1-31', PC);
    await shot(page, 'pc-first');
    const L = await page.evaluate(() => {
      const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, cx: (b.left + b.right) / 2, t: b.top, b: b.bottom }; };
      const brand = document.querySelector('.cmp-side .cmp-brand');
      return {
        bar: r('#cmp-bar'), side: r('.cmp-side'), brand: r('.cmp-side .cmp-brand'), place: r('#cmp-bar .cmp-bar-place'), toolsBox: r('#cmp-bar .cmp-bar-tools'),
        brandText: brand ? brand.textContent.trim() : '', brandHref: brand ? brand.getAttribute('href') : '',
        tools: [...document.querySelectorAll('#cmp-bar .cmp-bar-tools > *')].map((e) => e.dataset.act || e.className),
        exportText: (document.querySelector('[data-act="export"]') || {}).textContent,
      };
    });
    check('V1 左の面の一番上に「FishGate」（行き先は /prep/home）。左の面は画面の上端から下端まで、ヘッダーはその右（#941）', L.brandText === 'FishGate' && L.brandHref === '/prep/home' && L.side.t === 0 && L.side.b === PC.height && L.bar.l === L.side.r && L.brand.t < 48, JSON.stringify({ t: L.brandText, h: L.brandHref }));
    check('V1 箇所指定は中央（中心のずれが 40px 以内）', Math.abs(L.place.cx - (L.bar.l + L.bar.r) / 2) <= 40, JSON.stringify({ place: L.place.cx, bar: (L.bar.l + L.bar.r) / 2 }));
    check('V1 右は「書き出す」アカウントの順（#901：検索は右の面のタブ・記録は左の面）で、箇所指定より右', L.tools.join() === 'export,settings' && L.exportText === '書き出す' && L.place.r < L.toolsBox.l, JSON.stringify(L.tools));
    /* V6：初回の案内 */
    const h = await page.evaluate(() => ({ shown: !document.getElementById('cmp-hint').hidden, t: (document.querySelector('#cmp-hint .cmp-hint-t') || {}).textContent, x: (document.querySelector('#cmp-hint .cmp-hint-x') || {}).textContent, rows: Math.round(document.getElementById('cmp-hint').getBoundingClientRect().height) }));
    check('V6 初回は本文の上に順路の案内（凍結文言どおり）と閉じる「×」', h.shown && h.t === FLOW && h.x === '×', JSON.stringify(h));
    check('V6 案内は1行（高さ 40px 以下）', h.rows <= 40, String(h.rows));
    /* V7：見た目（語義のカードは「辞書」のタブで） */
    await page.click('.cmp-itab[data-itab="dict"]'); await page.waitForSelector('.cmp-pane[data-insp="1"] .cmp-card', { timeout: 15000 }); await page.waitForTimeout(300);
    const V = await page.evaluate(() => {
      const cs = (e) => getComputedStyle(e);
      const chroma = (c) => { const m = c.match(/[\d.]+/g); if (!m) return 0; const [r, g, b] = m.map(Number); if (['117,70,0', '134,97,15', '203,189,152', '60,48,20'].includes(`${r},${g},${b}`)) return 0; /* #744：黄色版の差し色 */ return Math.max(r, g, b) - Math.min(r, g, b); };
      const els = [...document.querySelectorAll('#cmp-bar, #cmp-bar *, #cmp-hint, .cmp-pane-h, .cmp-pane-h *, .cmp-itab')];
      let worst = 0; let at = '';
      for (const e of els) for (const k of ['color', 'backgroundColor', 'borderTopColor', 'borderBottomColor']) { const v = chroma(cs(e)[k]); if (v > worst) { worst = v; at = (e.className || e.tagName) + ' ' + k + ' ' + cs(e)[k]; } }
      const ex = cs(document.querySelector('[data-act="export"]'));
      const co = cs(document.querySelector('#cmp-bar [data-act="settings"]'));
      const card = document.querySelector('.cmp-pane[data-insp="1"] .cmp-card');
      const gk = card && card.querySelector('.cmp-card-gk'); const sum = card && card.querySelector('.cmp-card-ja'); const n = card && card.querySelector('.cmp-card-m dt');
      return {
        worst, at,
        ex: { bg: ex.backgroundColor, fg: ex.color, rad: parseFloat(ex.borderTopLeftRadius), shadow: ex.boxShadow },
        co: { bg: co.backgroundColor, rad: parseFloat(co.borderTopLeftRadius), shadow: co.boxShadow, border: co.borderTopWidth },
        cardRad: card ? cs(card).borderTopLeftRadius : '', cardShadow: card ? cs(card).boxShadow : '',
        gk: gk ? { f: cs(gk).fontFamily, s: parseFloat(cs(gk).fontSize) } : null,
        sum: sum ? { f: cs(sum).fontFamily, s: parseFloat(cs(sum).fontSize) } : null,
        n: n ? { s: parseFloat(cs(n).fontSize), c: cs(n).color } : null,
        bg: cs(document.body).backgroundColor, bar: cs(document.getElementById('cmp-bar')).backgroundColor,
      };
    });
    check('V7 上部・案内・面の見出しに差し色以外の有彩色（緑）が無い（RGB の差 14 以下）', V.worst <= 14, `${V.worst} ${V.at}`);
    check('V7 主操作「書き出す」だけ黄土色のピル＋白文字＋薄い影（#744）', V.ex.bg === 'rgb(134, 97, 15)' && V.ex.fg === 'rgb(255, 255, 255)' && V.ex.rad >= 100 && V.ex.shadow !== 'none', JSON.stringify(V.ex));
    check('V7 その他のボタン（アカウント）は罫だけの静かなピル（白地・影なし）', V.co.bg === 'rgb(253, 253, 252)' && V.co.rad >= 100 && V.co.shadow === 'none' && V.co.border === '1px', JSON.stringify(V.co));
    check('V7 上部は白、語の塊は影なし（#930：枠の無い塊の流れ）', V.bar === 'rgb(253, 253, 252)' && V.cardShadow === 'none', JSON.stringify({ bar: V.bar, r: V.cardRad, s: V.cardShadow }));
    check('V7 文字の3段：ギリシャ語はセリフ体、日本語訳はゴシックで同じ大きさ（#930：スマホと同じ）、項目名は灰で小さい', V.gk && /Gentium/.test(V.gk.f) && V.sum && /Noto Sans JP/.test(V.sum.f) && V.n && V.gk.s === V.sum.s && V.sum.s > V.n.s && V.n.c === 'rgb(77, 77, 77)', JSON.stringify({ gk: V.gk, sum: V.sum, n: V.n }));
    /* V8：行長。2面では上限なし、1面では上限 */
    const padOf = () => page.evaluate(() => { const b = document.querySelector('.cmp-pane[data-unit="read"] .cmp-body'); const c = getComputedStyle(b); const em = parseFloat(getComputedStyle(document.querySelector('.cmp-pane[data-unit="read"] .cmp-verse')).fontSize); return { w: b.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), pl: parseFloat(c.paddingLeft), em, panes: document.getElementById('cmp-main').dataset.panes }; });
    const two = await padOf();
    await page.evaluate(() => window.__compare.setLayout('1'));
    await page.waitForFunction(() => document.querySelectorAll('.cmp-pane').length === 1 && !document.querySelector('.cmp-loading'));
    await page.waitForTimeout(300);
    const one = await padOf();
    await shot(page, 'pc-one-pane');
    check('V8 1面表示では本文の行長に上限（本文幅 ≤ 44em 相当・中央寄せ）', one.panes === '1' && one.w <= 44 * 16 + 2 && one.pl > 100, JSON.stringify(one));
    check('V8 2面表示では行長の上限を付けない（ふだんの余白のまま）', two.panes === '2' && two.pl <= 17, JSON.stringify(two));
    await page.evaluate(() => window.__compare.setLayout('2h'));
    await page.waitForTimeout(300);
    /* V6：閉じたら再表示しない */
    await page.click('#cmp-hint [data-hint="close"]');
    check('V6 「×」で案内が消える', await page.$eval('#cmp-hint', (e) => e.hidden));
    await page.reload();
    await page.waitForFunction(() => window.__compare && document.querySelector('.cmp-pane .cmp-body') && !document.querySelector('.cmp-loading'), null, { timeout: 20000 });
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({ key: localStorage.getItem('prep_hint_flow_done_v1'), t: document.getElementById('cmp-hint').hidden ? '' : document.getElementById('cmp-hint').textContent }));
    check('V6 閉じた後は開き直しても順路の案内を出さない（同じ端末）', after.key === '1' && !after.t.includes('語を押すと'), JSON.stringify(after));
    check('V1・V6〜V8 PC：ページのエラーなし', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }

  /* ───── V2・V3：書き出せるものが無い ───── */
  {
    const { ctx, page } = await open('/prep/rom/1-1-31', PC, { storage: { prep_hint_flow_done_v1: '1' } });
    await openExport(page);
    await shot(page, 'pc-export-empty');
    const e = await exp(page);
    check('V2 「書き出す」でパネルが開き、見出しは「書き出す」', e.open && e.role === 'dialog' && e.h === '書き出す' && e.expanded === 'true', JSON.stringify({ open: e.open, h: e.h }));
    check('V2 閉じる（×）があり、入らないものの説明文は無い（#771）', e.x && !/含まれません|入りません|「読む」/.test(e.t), e.t.slice(0, 120));
    check('V2 「全部の控え」はアカウント設定への行として出る（名前で区別。#771）', /全部の控え/.test(e.acct) && /アカウント設定/.test(e.acct), e.acct);
    check('V3 書き出せるものが無いとき：1行で伝え、書き出しのボタンは並べず「記録を開く」を出す', /書き出せるメモ・訳文はまだありません/.test(e.t) && e.txt === 'none' && e.docx === 'none' && e.json === 'none' && e.coll === 'on', JSON.stringify({ txt: e.txt, coll: e.coll }));
    await page.click('#cmp-export [data-exp="coll"]');
    await page.waitForTimeout(500);
    const c = await page.evaluate(() => ({ hidden: document.getElementById('cmp-export').hidden, insp: window.__compare.inspector() }));
    check('V3 「集めたものを開く」で右の面に集めたものが出て、パネルは閉じる', c.hidden && c.insp.unit === 'collected', JSON.stringify(c));
    await openExport(page);
    await page.keyboard.press('Escape');
    const esc = await page.evaluate(() => ({ hidden: document.getElementById('cmp-export').hidden, focus: document.activeElement && document.activeElement.dataset.act }));
    check('V2 Esc でパネルが閉じ、「書き出す」へ戻る', esc.hidden && esc.focus === 'export', JSON.stringify(esc));
    await openExport(page);
    await page.click('#cmp-export [data-act="export-close"]');
    check('V2 「×」でパネルが閉じ、「書き出す」へ戻る（#771）', await page.evaluate(() => document.getElementById('cmp-export').hidden && document.activeElement.dataset.act === 'export'));
    await openExport(page);
    await page.mouse.click(300, 600);
    check('V2 パネルの外を押すと閉じる', await page.$eval('#cmp-export', (x) => x.hidden));
    const acct = fs.readFileSync(path.join(__dirname, '../../public/account-page.html'), 'utf8');
    check('V2 アカウント設定側の「データの書き出し」（3つのボタン）は残っている', /id="acct-export-h">データの書き出し</.test(acct) && /id="acct-export-txt"/.test(acct) && /id="acct-export-docx"/.test(acct) && /id="acct-export"/.test(acct));
    check('V2・V3：ページのエラーなし', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }

  /* ───── V4：メモがある ───── */
  {
    const { ctx, page } = await open('/prep/rom/1-1-31', PC, { collected: [MEMO, CARD], storage: { prep_hint_flow_done_v1: '1' } });
    await openExport(page);
    await shot(page, 'pc-export-items');
    const e = await exp(page);
    check('V4 入るものだけが項目と件数で読める（自分のメモ1件。入らない語カードは並べない。#771）', e.items === '自分のメモ1件' && /すべての箇所の記録/.test(e.t), e.items);
    check('V4 テキスト・Word が押せる。全部の控え（JSON）はアカウント設定だけ（#771）', e.txt === 'on' && e.docx === 'on' && e.json === 'none', JSON.stringify(e));
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.click('#cmp-export [data-exp="txt"]')]);
    const txt = fs.readFileSync(await dl.path(), 'utf8');
    check('V4 テキストで書き出すと、アカウント設定と同じ名前（moreskosh-notes-日付.txt）で保存される', /^moreskosh-notes-\d{8}\.txt$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    check('V4 中身は既存の書き出しと同じ形（表題・箇所・自分のメモの本文そのまま）', /moreskosh 書き出し：自分のメモと手元の訳/.test(txt) && /ローマ人への手紙 1:16/.test(txt) && txt.includes('福音は力である。'), txt.slice(0, 160).replace(/\s+/g, ' '));
    /* 全部の控え（JSON）はアカウント設定だけ（#771）。書き出しの中身は同じ処理（Account.exportData）で変わらない（#692 の v3） */
    const j = await page.evaluate(() => window.Account.exportData());
    check('V4 全部の控えの中身は従来と同じ形式（moreskosh-account-export v3・集めたもの2件）', j.format === 'moreskosh-account-export' && j.version === 3 && j.collected.length === 2 && Array.isArray(j.highlights), j.format);
    const [dd] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.click('#cmp-export [data-exp="docx"]')]);
    const buf = fs.readFileSync(await dd.path());
    check('V4 Word で書き出す（.docx・ZIP の先頭）', /^moreskosh-notes-\d{8}\.docx$/.test(dd.suggestedFilename()) && buf[0] === 0x50 && buf[1] === 0x4b, dd.suggestedFilename());
    check('V4：ページのエラーなし', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }

  /* ───── V5：語カードだけ ───── */
  {
    const { ctx, page } = await open('/prep/rom/1-1-31', PC, { collected: [CARD], storage: { prep_hint_flow_done_v1: '1' } });
    await openExport(page);
    const e = await exp(page);
    check('V5 語カードだけのとき：書き出せるメモ・訳文が無いことが読め、語カードを含む全部の控え（アカウント設定）へ行ける', e.txt === 'none' && e.docx === 'none' && /書き出せるメモ・訳文はまだありません/.test(e.t) && /語カード/.test(e.acct), JSON.stringify({ txt: e.txt, docx: e.docx, json: e.json }));
    await ctx.close();
  }

  /* ───── V6：旧約の箇所では順路の案内を出さない ───── */
  {
    const ctx = await browser.newContext({ viewport: PC });
    const page = await ctx.newPage();
    await page.goto(base + '/prep/gen/1-1-3');
    await page.waitForFunction(() => window.__compare && window.__compare.state.ref && document.querySelector('.cmp-pane .cmp-body'), null, { timeout: 20000 });
    await page.waitForTimeout(400);
    const o = await page.evaluate(() => ({ hint: document.getElementById('cmp-hint').hidden, brand: !!document.querySelector('.cmp-side .cmp-brand'), ex: !!document.querySelector('#cmp-bar [data-act="export"]') }));
    check('V6 旧約の箇所（語を押せない）では順路の案内を出さない。上部の FishGate と書き出すは出る', o.hint && o.brand && o.ex, JSON.stringify(o));
    await ctx.close();
  }

  /* ───── V9：スマホ ───── */
  {
    const { ctx, page } = await open('/prep/rom/1-1-31', SP, { collected: [MEMO] });
    await page.waitForTimeout(400);
    await shot(page, 'sp-first');
    const m = await page.evaluate(() => {
      const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), vis: !!(e.offsetWidth || e.offsetHeight) }; };
      return {
        w: innerWidth, sw: document.documentElement.scrollWidth,
        barH: document.getElementById('cmp-bar').getBoundingClientRect().height, homeNav: r('#cmp-mnav [data-pnav="home"]'),
        brand: r('#cmp-bar .cmp-brand'), placeB: r('#cmp-pn [data-act="place"]'), ex: r('#cmp-bar [data-act="export"]'), menu: r('#cmp-dockl [data-act="settings"]'), navR: r('#cmp-mnav'), place: r('#cmp-bar .cmp-bar-place'), next: r('#cmp-bar [data-act="next"]'), book: r('#cmp-book'),
        badge: (document.querySelector('#cmp-mnav [data-pnav="export"] .pnav-n') || {}).textContent || '',
        hint: (document.querySelector('#cmp-hint .cmp-hint-t') || {}).textContent || '', hintX: r('#cmp-hint .cmp-hint-x'), hintT: r('#cmp-hint .cmp-hint-t'),
      };
    });
    const inside = (x) => x && x.vis && x.l >= 0 && x.r <= m.w;
    /* #719：上部バーは1段（左＝箇所名、右＝書き出す・アバター）。FishGate のロゴは外し（ホームは下部ナビ）、書・章・節・前後は箇所シートへ移した。
     * #660・#715 の「上段に FishGate・下段に箇所指定」「2段のまま 65px」は、この1段化で置き換わった */
    /* #723：上部バーは外した。箇所名はナビの上のピル、書き出す・アカウントはナビの行の丸い「…」のメニューの中（V9・V10 の期待値を直した） */
    check('V9 スマホ：上部バーは無く、箇所名は帯の左端（#775 追加）、「…」はナビの行の左（画面内）。FishGate のロゴは無い（#723）', !m.brand && !(m.ex && m.ex.vis) && inside(m.placeB) && inside(m.menu) && m.placeB.b <= m.menu.t && m.menu.r <= m.navR.l && Math.abs(m.menu.b - m.navR.b) < 6, JSON.stringify({ brand: m.brand, placeB: m.placeB, ex: m.ex, menu: m.menu, nav: m.navR }));
    check('V9 スマホ：書・章・節と前後の範囲はバーに出ず、箇所シートの中（#719）', !(m.book && m.book.vis) && !(m.next && m.next.vis), JSON.stringify({ book: m.book, next: m.next }));
    check('V10 スマホ：上部バーの高さ 0（#723 で外した。#719 の1段 48px から）', m.barH === 0, `${m.barH}px`);
    check('V10 スマホ：箇所名は 36px 以上（ピルの中）、「…」は 56px の丸（ナビと同じ高さ。#723）', m.placeB.b - m.placeB.t >= 36 && m.menu.b - m.menu.t === 56 && m.menu.r - m.menu.l === 56, JSON.stringify({ place: m.placeB.b - m.placeB.t, menu: [m.menu.r - m.menu.l, m.menu.b - m.menu.t] }));
    check('V10 スマホ：ホームの入口（下部ナビ「ホーム」）が見えている', m.homeNav && m.homeNav.vis, JSON.stringify(m.homeNav));
    await page.click('#cmp-pn [data-act="place"]');
    await page.waitForTimeout(200);
    await page.click('#cmp-pk-steps [data-v="book"]');
    const sh = await page.evaluate(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), vis: !!(e.offsetWidth || e.offsetHeight) }; }; const bk = document.querySelector('#cmp-pk-book .cmp-pk-i.on'); return { book: r('#cmp-pk-book .cmp-pk-i.on'), bookFit: !!bk && bk.scrollWidth <= bk.clientWidth, go: r('#cmp-bar [data-act="pk-go"]'), navN: document.querySelectorAll('#cmp-bar [data-act="next"]').length, w: innerWidth, h: innerHeight }; });
    /* #725・#808：箇所シートの書の面（略称。切れずに入ること） */
    check('V9 スマホ：箇所シートの書の列で今の書（ローマ）が切れずに見え、「開く」まで画面内（前後の範囲はシートに無い。#890）', sh.book && sh.book.vis && sh.bookFit && sh.go && sh.go.vis && sh.go.r <= sh.w && sh.go.b <= sh.h && sh.navN === 0, JSON.stringify(sh));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    check('V9 スマホ：集めたもの（件数）は下部ナビに残る（書き出すと両方に届く）', m.badge === '1', m.badge);
    check('V9 スマホ：横にはみ出さない', m.sw <= m.w, `${m.sw} / ${m.w}`);
    check('V9 スマホ：案内の「×」は案内の文と同じ行の右端', m.hint === FLOW && m.hintX && m.hintX.t < m.hintT.b && m.hintX.r <= m.w, JSON.stringify({ x: m.hintX, t: m.hintT }));
    await openExport(page);
    await shot(page, 'sp-export');
    const p = await page.evaluate(() => { const b = document.getElementById('cmp-export').getBoundingClientRect(); return { l: b.left, r: b.right, w: innerWidth, b: b.bottom, h: innerHeight }; });
    check('V9 スマホ：書き出すのパネルが画面内', p.l >= 0 && p.r <= p.w && p.b <= p.h, JSON.stringify(p));
    check('V9 スマホ：ページのエラーなし', page.errors.length === 0, page.errors.join(' / '));
    await ctx.close();
  }

  await browser.close();
  srv.close();
  const fail = results.filter((r) => !r.ok);
  console.log(`\n${results.length - fail.length}/${results.length} PASS`);
  process.exit(fail.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
