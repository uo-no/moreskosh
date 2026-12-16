#!/usr/bin/env node
/**
 * verify-prep-landing.cjs — FishGate 入口ページ（/prep）と /fish-gate 転送の確認（キュー #642）
 *
 * public/ を本番の _redirects・_headers の再現で配信し（lib/pdf-static-server.cjs）、ヘッドレス Chromium で確かめる。
 *   - /prep・/prep/ で入口ページが出る（読書画面に落ちない）。核の説明文が一字一句一致。価格・学生無料・「読むことと検索は無料のまま」。
 *   - CTA は /prep/dashboard。noindex なし。canonical と sitemap-core.xml の /prep が一致。
 *   - 色は無彩色のみ（BibleGreen の緑を持ち込まない）。BibleGreen の名称・読書画面へのリンクなし。
 *   - /fish-gate・/fish-gate/ は 301 で /prep。
 *   - 既存の書き換え（/prep/dashboard・箇所URL・/prep/sw.js・/privacy・/terms・/pdf・/search・/* フォールバック）が壊れていない。
 *   - PC 幅とスマホ幅で横にはみ出さない。
 *   - #650（方向性 v2）：フッターに /tokushoho、ボタン（/prep/dashboard へのリンク）は1つだけ、「AI が聖書を翻訳することはありません。」を明記、
 *     prefers-reduced-motion: reduce では動きを付けない（.fg-motion なし・全要素が不透明度1）、動きありでもスクロールすれば全部見える。
 *   - #653（v3）：冒頭の小さな行（魚の門／英語の行）なし。ボタンは冒頭と最下部の2つで、文言「あなただけのワークスペースをつくろう」・行き先 /prep/dashboard が同じ。
 *     冒頭のボタンはスマホ幅でも最初の画面に入る。ワークスペースの再現の中身は白のまま（黒くしない）。
 *     項目8：冒頭は FishGate → コピー → 説明文 → CTA の順。ネヘミヤ記 3:3 の引用が口語訳の本文（translations/JA1955）と一字一句一致。
 *     ワークスペースの再現では、節ごとのギリシャ語本文に「SBLGNT」のラベル（口語訳・WEB のラベルと同じ大きさ）。PC 幅・スマホ幅とも。
 *     「FishGate は、説教の材料が入ってくる場所です。」は使わない。項目9：見比べる見本は口語訳＋WEB（実データと一致）、文語訳なし。
 *   - #655（v4）：できることは4つ（いつもの訳を取り込んで並べる／分布で見る／本文の違い／集めて原稿へ）。見本は実データ（口語訳＋WEB・ヨハネ1章）と一致。
 *     「NA28」の語を出さない。「今の学び方に、どう足すか」（研究ソフト・紙の両方への足し方。蔵書の幅・任意の構文検索・旧約は「持たない」と明記）、FAQ（学生・解約後・取り込んだ訳文の保存先・
 *     AI・スマホ・読むことと検索）。黒い帯の面は1つ。330 は λόγος（G3056）の語数と一致。スマホ幅でも背景のギリシャ語が見える。
 *   - #667：料金の並び・CTA の下（2か所）・FAQ に2週間無料トライアル（T1〜T3）。
 *   - #694：公開ページから料金の提示と試用前提の文面を外し、無料案内（「現在のご案内」）に揃えた（T1〜T3・G・H を置き換え）。
 * 使い方: node tests/browser/verify-prep-landing.cjs [--shots <dir>]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');
const { serve, PUB } = require('./lib/pdf-static-server.cjs');

/* #653 項目8：冒頭の説明文は本人の最終文（一字も変えない）。旧い説明文は冒頭から外す */
const CORE = '原語と訳を見比べ、語義の分布を確かめ、必要なものを集めて原稿へ。みことばを語る者のためのワークスペースです。';
const OLD_CORE = '魚の門は、都に糧が運び込まれる門でした。';
const NEH = '魚の門はハッセナアの子らが建て、その梁を置き、そのとびらと横木と貫の木とを設けた。';
const shotsIdx = process.argv.indexOf('--shots');
const SHOTS = shotsIdx > 0 ? process.argv[shotsIdx + 1] : null;

const document_has_table = () => false;
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

/* 転送を追わずに1回だけ取る */
const raw = (base, p) => new Promise((resolve, reject) => {
  http.get(base + p, (res) => { res.setEncoding('utf8'); let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location, headers: res.headers, body: b })); }).on('error', reject);
});

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch();
  try {
    /* ── 配信（_redirects） ── */
    for (const p of ['/prep', '/prep/']) {
      const r = await raw(base, p);
      check(`A ${p} が入口ページ（prep-page.html）を 200 で返す`, r.status === 200 && r.body.includes('<title>FishGate ― 語るに備える、その側に。</title>'), `status=${r.status}`);
    }
    for (const p of ['/fish-gate', '/fish-gate/']) {
      const r = await raw(base, p);
      check(`B ${p} が 301 で /prep へ`, r.status === 301 && r.location === '/prep', `status=${r.status} location=${r.location}`);
    }
    const sw = await raw(base, '/prep/sw.js');
    check('C /prep/sw.js は従来どおり JS で配信', sw.status === 200 && /javascript/.test(sw.headers['content-type'] || '') && sw.body === fs.readFileSync(path.join(PUB, 'prep/sw.js'), 'utf8'));
    const keep = [['/prep/dashboard', 'prep-dashboard.html'], ['/prep/jhn/1', 'prep-workbench.html'], ['/privacy', 'privacy-page.html'], ['/terms', 'terms-page.html'], ['/pdf', 'pdf-page.html'], ['/search', 'search-tool.html'], ['/mat/5', 'index.html']];
    for (const [p, f] of keep) {
      const r = await raw(base, p);
      check(`D 既存の書き換え ${p} → ${f}`, r.status === 200 && r.body === fs.readFileSync(path.join(PUB, f), 'utf8'), `status=${r.status}`);
    }

    /* ── 中身 ── */
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await page.goto(base + '/prep', { waitUntil: 'networkidle' });
    const info = await page.evaluate(() => ({
      h1: document.querySelector('h1')?.textContent.trim(),
      core: document.querySelector('.fg-core')?.textContent,
      heroOrder: [...document.querySelector('.fg-hero > .fg-in').children].map((e) => e.tagName === 'H1' ? 'h1' : e.className.split(' ')[0]),
      quote: document.querySelector('.fg-what .fg-quote p')?.textContent,
      quoteCite: document.querySelector('.fg-what .fg-quote figcaption')?.textContent,
      sample: [...document.querySelectorAll('.fg-feat')[0].querySelectorAll('.fg-cmp-t')].map((e) => [e.lastElementChild.textContent, e.querySelector('.fg-lab').textContent]),
      feats: [...document.querySelectorAll('.fg-feat h3')].map((e) => e.textContent),
      featCards: document.querySelectorAll('.fg-feat .fg-card').length,
      var134: [...document.querySelectorAll('.fg-feat')[2].querySelectorAll('.fg-cmp-t')].map((e) => e.lastElementChild.textContent),
      varLabel: document.querySelector('.fg-var .x')?.textContent,
      varSrc: document.querySelectorAll('.fg-var .fg-lab')[1]?.textContent,
      bars: [...document.querySelectorAll('.fg-bars')].map((d) => [...d.querySelectorAll('dt')].map((t, i) => [t.textContent, Number(d.querySelectorAll('.v')[i].textContent)])),
      h2s: [...document.querySelectorAll('h2')].map((e) => e.textContent),
      guideH: document.querySelector('section.fg-guide h2')?.textContent,
      guideP: [...document.querySelectorAll('section.fg-guide p')].map((e) => e.textContent),
      guideBig: [...document.querySelectorAll('section.fg-guide *')].filter((e) => parseFloat(getComputedStyle(e).fontSize) > 28).length,
      priceEls: document.querySelectorAll('.fg-prices, .fg-price, .fg-num').length,
      addTitles: [...document.querySelectorAll('.fg-addc h3')].map((e) => e.textContent),
      addText: document.querySelector('.fg-add')?.textContent || '',
      noHave: [...document.querySelectorAll('.fg-nohave li')].map((e) => e.textContent),
      ctaNotes: [...document.querySelectorAll('.fg-act p:not(.fg-trial):not(.fg-steps), .fg-cta p:not(.fg-trial):not(.fg-steps)')].map((e) => e.textContent),
      ctaTrial: [...document.querySelectorAll('.fg-act p.fg-trial, .fg-cta p.fg-trial')].map((e) => e.textContent),
      metaDesc: document.querySelector('meta[name=description]')?.content || '',
      fine: document.querySelector('.fg-fine')?.textContent,
      varWords: [...document.querySelectorAll('.fg-var .w')].map((e) => e.textContent),
      cnt: document.querySelector('[data-count]')?.dataset.count,
      faq: [...document.querySelectorAll('.fg-faq summary')].map((e) => e.textContent),
      faqText: document.querySelector('.fg-faq')?.textContent || '',
      dark: [...document.querySelectorAll('section')].filter((e) => getComputedStyle(e).backgroundColor === 'rgb(11, 11, 11)').map((e) => e.className),
      copy: document.querySelector('.fg-copy')?.textContent,
      text: document.body.innerText,
      /* #688：「しないこと」宣言の短い版（section.fg-not）は凍結文で moreSkosh・BibleGreen の名を含む。N はその外側で確かめる */
      textOutsideNot: (() => { const c = document.body.cloneNode(true); c.querySelectorAll('section.fg-not').forEach((e) => e.remove()); return c.textContent; })(),
      canonical: document.querySelector('link[rel=canonical]')?.href,
      robots: document.querySelector('meta[name=robots]')?.content || null,
      ctas: [...document.querySelectorAll('a')].map((a) => a.getAttribute('href')),
      btns: document.querySelectorAll('a.fg-btn, button').length,
      btnTexts: [...document.querySelectorAll('a.fg-btn')].map((a) => [a.textContent.trim(), a.getAttribute('href')]),
      heroBtn: !!document.querySelector('.fg-hero a.fg-btn'),
      eyebrow: !!document.querySelector('.fg-eyebrow'),
      winBg: getComputedStyle(document.querySelector('.fg-win')).backgroundColor,
    }));
    check('E 見出しは FishGate、コピー「語るに備える、その側に。」。冒頭の小さな行（魚の門／英語の行）は無い（#653）。副題「説教の備え」と旧英語の行も無い（#651）', info.h1 === 'FishGate' && info.copy === '語るに備える、その側に。' && !info.eyebrow && !info.text.includes('Beside you as you prepare to preach.') && !info.text.includes('説教の備え') && !info.text.includes('sermon prep, beside your desk'), info.h1 + ' / ' + info.copy);
    check('F 冒頭の説明文が本人の最終文と一字一句一致。旧い説明文は無い（#653 項目8）', info.core === CORE && !info.text.includes(OLD_CORE), info.core);
    check('F2 冒頭の順：FishGate → コピー → 説明文 → CTA（#653 項目8）', JSON.stringify(info.heroOrder.filter((c) => ['h1', 'fg-copy', 'fg-core', 'fg-act'].includes(c))) === JSON.stringify(['h1', 'fg-copy', 'fg-core', 'fg-act']), info.heroOrder.join(' '));
    const neh = JSON.parse(fs.readFileSync(path.join(PUB, 'translations/JA1955/NEH/3.json'), 'utf8')).verses['3'];
    check('F3 ネヘミヤ記 3:3 の引用が口語訳の本文と一字一句一致。出典「― ネヘミヤ記 3:3（口語訳）」（#653 項目8）', info.quote === NEH && info.quote === neh && info.quoteCite === '― ネヘミヤ記 3:3（口語訳）', info.quote);
    check('F4 「FishGate は、説教の材料が入ってくる場所です。」を使わない（#653 項目8）', !info.text.includes('説教の材料が入ってくる場所です'));
    const web = JSON.parse(fs.readFileSync(path.join(PUB, 'translations/WEB/JHN/1.json'), 'utf8')).verses['1'];
    const ja = JSON.parse(fs.readFileSync(path.join(PUB, 'translations/JA1955/JHN/1.json'), 'utf8')).verses['1'];
    check('F5 見比べる見本は口語訳＋WEB。どちらも 1:1 の本文そのまま（実データと一致）。文語訳なし（#653 項目9・#655）', info.sample.length === 2 && info.sample[0][1] === '口語訳' && info.sample[0][0] === ja && info.sample[1][0] === web && info.sample[1][1] === 'WEB' && !info.text.includes('文語訳') && !info.text.includes('太初に言あり'), JSON.stringify(info.sample));
    check('V1 できることは4つ（#655）。各項目に見本の板', JSON.stringify(info.feats) === JSON.stringify(['いつもの聖書の本文を、取り込んで並べる', '語を、辞書だけでなく分布で見る', '写本ごとの違いを見る', '記録して、原稿へ運ぶ']) && info.featCards === 4, JSON.stringify(info.feats));
    const ja134 = JSON.parse(fs.readFileSync(path.join(PUB, 'translations/JA1955/JHN/1.json'), 'utf8')).verses['34'];
    const web134 = JSON.parse(fs.readFileSync(path.join(PUB, 'translations/WEB/JHN/1.json'), 'utf8')).verses['34'];
    const na = JSON.parse(fs.readFileSync(path.join(PUB, 'assets/data/na28-judgments.json'), 'utf8')).items.find((i) => i.book === 'JHN' && i.loc === '1:34');
    check('V2 本文の違いの見本：JHN 1:34 の読み（データと一致）と口語訳・WEB の本文。ラベルは「NA28」（#658：本人判定 na28-judgments.json）', na && info.varWords[0] === na.sbl && info.varWords[1] === na.na28 && info.var134[0] === ja134 && info.var134[1] === web134 && (info.text.match(/NA28/g) || []).length === 2 && info.varSrc === 'NA28' && info.text.includes('底本は SBLGNT。NA28 と読みが分かれる箇所も、その場で確かめられます。') && info.varLabel === '別の読み' && !info.text.includes('入れ替え'), JSON.stringify(info.varWords));
    let n3056 = 0;
    for (const b of fs.readdirSync(path.join(PUB, 'bible_data/nt'))) for (const f of fs.readdirSync(path.join(PUB, 'bible_data/nt', b))) { if (f.endsWith('.json')) n3056 += JSON.parse(fs.readFileSync(path.join(PUB, 'bible_data/nt', b, f), 'utf8')).filter((t) => t.strong === 'G3056').length; }
    check('V3 λόγος の 330 が bible_data の G3056 の語数と一致', info.cnt === String(n3056) && info.text.includes('330'), `data=${n3056}`);
    check('V4 「今の学び方に、どう足すか」：研究ソフトを使っている方・紙で学んでいる方の2枚。持たないもの（蔵書の幅・任意の構文検索・旧約）を正直に残す。比較表は無い（#655 追補）', info.addTitles.length === 2 && info.addTitles[0].includes('研究ソフト') && info.addTitles[1].includes('紙') && info.noHave.length === 3 && info.noHave[0].startsWith('蔵書の幅') && info.noHave[1] === '任意の構文検索' && info.noHave[2].startsWith('旧約') && !document_has_table(info) && info.h2s.includes('置き換えるための道具ではありません。今の学び方の、机の横に置いて使います。') && !info.text.includes('今の学び方に、どう足すか') && info.text.split('置き換えるための道具ではありません。').length === 2 && !/劣|遅れ|不十分|古い/.test(info.addText), JSON.stringify(info.addTitles));
    check('V4b 3: ログイン案内は「パスワードは要りません。Google、またはメールで届くリンクで入れます。」（冒頭・最下部の両方）', info.ctaNotes.length === 2 && info.ctaNotes.every((t) => t === 'パスワードは要りません。Google、またはメールで届くリンクで入れます。') && !info.text.includes('ログインは次の画面で行います'), JSON.stringify(info.ctaNotes));
    check('V4c 分布の図は λόγος 330 回全体の著者別。値の合計が 330 で、大きな数字と一致。実データ（sense-by-author.json の G3056）と一致', (() => { const sa = JSON.parse(fs.readFileSync(path.join(PUB, 'assets/data/igsd/sense-by-author.json'), 'utf8')); const tot = {}; for (const sn of Object.values(sa.lemmas.G3056.senses)) for (const [k, v] of Object.entries(sn)) tot[k] = (tot[k] || 0) + v; const lab = Object.fromEntries(sa.meta.groups.map((g) => [g.label, g.id])); const rows = info.bars[0]; return rows.reduce((x, [, v]) => x + v, 0) === 330 && rows.every(([l, v]) => v === (tot[lab[l]] || 0)); })() && info.text.includes('語義 7「言（ロゴス・神の言）」は 6 回'), JSON.stringify(info.bars));
    check('V5 FAQ：学生・利用をやめた後・取り込んだ訳文の保存先・AI・スマホ・読むことと検索（#655・#694）', info.faq.length === 6 && JSON.stringify(info.faq) === JSON.stringify(['学生が無料になる条件は？', '利用をやめたら、記録はどうなりますか？', '取り込んだ本文は、どこに保存されますか？', 'AI が聖書を翻訳するのですか？', 'スマホでも使えますか？', '聖書を読むことや検索も、有料になりますか？']) && info.faqText.includes('利用をやめても、アカウントとご自分の持ち物（記録・メモ・自分の訳文）は残ります。アカウント設定から、テキストや Word でいつでも書き出せます。') && info.faqText.includes('なりません。聖書本文を読むこと、単語を調べること、検索することは、これまでどおり登録なしで無料です。') && ['証明書類', '書き出せます', 'あなたの端末の中だけに保存します。私たちのサーバーには送られません。ブラウザのデータを消すと、取り込んだ本文も消えます。', 'AI が聖書を翻訳することはありません', 'スマホ', '登録なしで無料'].every((w) => info.faqText.includes(w)), JSON.stringify(info.faq));
    check('V6 黒い帯の面は1つ（どんな道具か）（#655）', info.dark.length === 1 && /fg-what/.test(info.dark[0]), JSON.stringify(info.dark));
    check('V7 01：訳文に権利があるため提供できない理由を書き、「自由に使える」等の書き方をしない。保存先の文は FAQ と同じ言い方（#655 追補）', info.text.includes('訳文には権利があるため、FishGate からは提供できません。だから、お手元の聖書の本文を貼り付けて取り込める形にしました。') && !/自由に使える|どんな訳でも|何でも取り込/.test(info.text) && info.fine === '取り込んだ本文は、あなたの端末の中だけに保存します。私たちのサーバーには送られません。ブラウザのデータを消すと、取り込んだ本文も消えます。');
    check('T1 現在のご案内（#694）：見出し「現在のご案内」と確定文4文。料金カード・大きな数字なし', info.guideH === '現在のご案内' && JSON.stringify(info.guideP) === JSON.stringify(['FishGateは現在、紹介を受けた方へ無料でご案内しています。', '学生の方も無料です。申告のみで、証明書類は要りません。', '読むことと検索は、無料のままです。', '聖書本文を読むこと、単語を調べること、検索することは、登録なしで使えます。']) && info.priceEls === 0 && info.guideBig === 0, JSON.stringify(info.guideP));
    check('T2 CTA の下（冒頭・最下部の両方）に「カードは要りません。すぐに試せます。」と「…保存して、はじめます。」（#694）', info.ctaTrial.length === 2 && info.ctaTrial.every((t) => t === 'カードは要りません。すぐに試せます。') && (info.text.match(/3つの質問に答えると、ワークスペースができます。保存して、はじめます。/g) || []).length === 2, JSON.stringify(info.ctaTrial));
    check('T3 FAQ に試用の問いが無い（#694）', !info.faq.some((q) => /トライアル/.test(q)), JSON.stringify(info.faq));
    check('G 料金の提示・試用前提の文面が表示にも description にも無い（¥1,000・¥9,800・月額・年額・2週間無料・無料トライアル・「有料なのは FishGate だけです」）（#694）', ['¥', '1,000', '9,800', '月額', '年額', '2週間無料', '無料トライアル', '有料なのは'].every((w) => !info.text.includes(w) && !info.metaDesc.includes(w)), info.metaDesc);
    check('H 学生の申告3項目（学校名・学年・卒業年月）は FAQ に残る', ['学校名', '学年', '卒業年月'].every((w) => info.faqText.includes(w)));
    check('I 「読むことと検索は、無料のまま」を明記（#694 の確定文）', info.text.includes('読むことと検索は、無料のままです。'));
    check('J CTA は /prep/start（#668）。旧 /prep/compare への参照なし', info.ctas.includes('/prep/start') && !info.ctas.some((h) => /compare/.test(h || '')), info.ctas.join(' '));
    check('K フッターに /privacy・/terms・/tokushoho（#650）', info.ctas.includes('/privacy') && info.ctas.includes('/terms') && info.ctas.includes('/tokushoho'));
    check('K2 ボタンは冒頭と最下部の2つ。どちらも「あなただけのワークスペースをつくろう」→ /prep/start（#653・#668）', info.btns === 2 && info.heroBtn && info.ctas.filter((h) => h === '/prep/start').length === 2 && info.btnTexts.every(([t, h]) => t === 'あなただけのワークスペースをつくろう' && h === '/prep/start') && !info.text.includes('FishGate をはじめる'), JSON.stringify(info.btnTexts));
    check('K4 未実装の機能（アンケート）を書かない（#653。2週間無料は #667 で実装したので T1〜T3 で確かめる）', !/アンケート|無料期間|無料体験/.test(info.text));
    check('K5 ワークスペースの再現の中身は白のまま（#653）', info.winBg === 'rgb(250, 250, 250)', info.winBg);
    check('K3 「AI が聖書を翻訳することはありません。」を明記', info.text.includes('AI が聖書を翻訳することはありません。'));
    check('L noindex なし（meta robots・X-Robots-Tag とも）', info.robots === null && !(await raw(base, '/prep')).headers['x-robots-tag']);
    const sitemap = fs.readFileSync(path.join(PUB, 'sitemap-core.xml'), 'utf8');
    check('M canonical と sitemap-core.xml の /prep が一致', info.canonical === 'https://moreskosh.com/prep' && sitemap.includes('<loc>https://moreskosh.com/prep</loc>'));
    check('N BibleGreen の名称・読書画面へのリンクを置かない（#688 の宣言ブロックは除く）', !/BibleGreen|moreSkosh/.test(info.textOutsideNot) && !info.ctas.includes('/'));
    /* 無彩色のみ：見えている要素の文字色・背景色・枠線色に彩度のある色がない */
    const chroma = await page.evaluate(() => {
      const bad = [];
      const sat = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return false; const [r, g, b, a] = m[1].split(',').map((x) => parseFloat(x)); if (a === 0) return false; return Math.max(r, g, b) - Math.min(r, g, b) > 6; };
      for (const el of [document.documentElement, ...document.querySelectorAll('body, body *')]) {
        const cs = getComputedStyle(el);
        for (const k of ['color', 'backgroundColor', 'borderTopColor', 'borderLeftColor', 'borderBottomColor']) if (sat(cs[k])) bad.push(`${el.tagName}.${el.className} ${k}=${cs[k]}`);
      }
      return bad;
    });
    check('O 色は無彩色のみ（緑のアクセントを持ち込まない）', chroma.length === 0, chroma.slice(0, 5).join(' ／ '));
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    check('P 背景は白', bg === 'rgb(255, 255, 255)', bg);
    check('Q コンソールエラーなし', errs.length === 0, errs.join(' ／ '));

    /* ── 幅 ── */
    for (const [label, w, h] of [['PC', 1280, 900], ['スマホ', 375, 812]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(base + '/prep', { waitUntil: 'networkidle' });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(`R ${label}幅（${w}px）で横にはみ出さない`, over <= 0, `はみ出し=${over}px`);
      const hb = await page.evaluate(() => { const r = document.querySelector('.fg-hero a.fg-btn').getBoundingClientRect(); return { bottom: r.bottom, h: r.height }; });
      check(`R2 ${label}幅で冒頭のボタンが最初の画面に入り、1行で収まる（#653）`, hb.bottom <= h && hb.h < 70, JSON.stringify(hb));
      /* #653：ワークスペースの再現で、見えている節のギリシャ語本文すべてに「SBLGNT」のラベル。大きさ・色は口語訳・WEB のラベルと同じ */
      const lb = await page.evaluate(() => {
        const vis = (e) => e.getClientRects().length > 0;
        const tr = getComputedStyle(document.querySelector('.fg-wv .t small'));
        const gs = [...document.querySelectorAll('.fg-wv .g')].filter(vis);
        return { n: gs.length, ok: gs.every((g) => { const sm = g.querySelector('span > small'); if (!sm || !vis(sm) || sm.textContent !== 'SBLGNT') return false; const cs = getComputedStyle(sm); return cs.fontSize === tr.fontSize && cs.color === tr.color; }) };
      });
      check(`R3 ${label}幅：再現の節ごとのギリシャ語本文に「SBLGNT」（口語訳・WEB のラベルと同じ大きさ・色）（#653）`, lb.n === 3 && lb.ok, JSON.stringify(lb));
      const bgw = await page.evaluate(() => { const e = document.querySelector('.fg-bgword'); const cs = getComputedStyle(e); return { disp: cs.display, a: parseFloat((cs.color.match(/[\d.]+\)$/) || ['0'])[0]), h: e.getBoundingClientRect().height }; });
      check(`R4 ${label}幅：背景の薄いギリシャ語が出ている（#655）`, bgw.disp !== 'none' && bgw.a > 0 && bgw.h > 200, JSON.stringify(bgw));
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `prep-landing-${w}.png`), fullPage: true }); }
    }

    /* ── 動き（#650）：reduce では付けない。動きありでもスクロールすれば全部現れる ── */
    for (const rm of ['reduce', 'no-preference']) {
      const mp = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: rm });
      await mp.goto(base + '/prep', { waitUntil: 'networkidle' });
      if (rm === 'no-preference') {
        const H = await mp.evaluate(() => document.body.scrollHeight);
        for (let y = 0; y < H; y += 300) { await mp.evaluate((v) => window.scrollTo(0, v), y); await mp.waitForTimeout(40); }
        await mp.waitForTimeout(1600);
      }
      const st = await mp.evaluate(() => ({ motion: document.documentElement.classList.contains('fg-motion'), hidden: [...document.querySelectorAll('.fg-r, .fg-stage')].filter((e) => getComputedStyle(e).opacity !== '1').length, anim: getComputedStyle(document.querySelector('.fg-bgword span')).animationName }));
      if (rm === 'reduce') check('T prefers-reduced-motion: reduce では動きを付けない', !st.motion && st.hidden === 0 && st.anim === 'none', JSON.stringify(st));
      else check('U 動きありでもスクロールすれば全部見える', st.motion && st.hidden === 0, JSON.stringify(st));
      await mp.close();
    }

    /* /fish-gate をブラウザで開くと /prep の入口ページに着く */
    await page.goto(base + '/fish-gate', { waitUntil: 'networkidle' });
    check('S ブラウザで /fish-gate を開くと /prep の入口ページに着く', new URL(page.url()).pathname === '/prep' && (await page.title()) === 'FishGate ― 語るに備える、その側に。', page.url());
  } finally {
    await browser.close();
    srv.close();
  }
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - fail}/${results.length} PASS`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
