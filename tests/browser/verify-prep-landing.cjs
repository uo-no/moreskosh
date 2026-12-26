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
 *   - #731：機能説明から備えの流れへ。冒頭の副文（F）・「こんな備えに」3項目（W1）・「備えの流れ」3段階と小さく添える機能名（W2）・
 *     スポルジョンの引用2つと出典（W3、ほかの講の引用なし）を凍結文と照合。見本画面は現在のワークスペース（W4、PC 幅2面・スマホ幅1面）。
 *     旧「できること」4項目と見本の板（V1〜V3・V4c・V7・F5 の見本の板・V2 の NA28）は外したので、それらの確認は W1〜W4 に置き換えた。
 *     冒頭のボタンは PC（1280×900・1366×768）とスマホ（375×812・375×667）で最初の一画面に入る（R2）。
 *   - #733：文字を減らした（CTA 下1行・「こんな備えに」なし・流れは1行説明で機能名の添え書きなし・カード短縮・FAQ 3問・現在のご案内2行）。
 *     見本画面は PC・スマホの両方を常に見せる（W5）。W1 は「無い」確認に、W2・T1・T2・V4b・V5 は新しい文面に置き換えた。
 *   - #734：冒頭は FishGate（小さめの製品名の行）→ コピー（大きく横一列1行）→ CTA → ボタン下の1行。副文は見本画面の下・「説教準備の流れ」の前（F2・W8）。
 *   - #735：冒頭のスペースと配置を Apple に寄せる（W9・W9b）。製品名の上の余白・小さめ中央ピルの CTA・軽いボタン下の1行・見本画面までの余白・上部の帯の FishGate の出し入れ。
 *   - #736：見本画面を Apple の製品写真の構図に。ごく淡い無彩色の無地（追加指示2でミントから変更）の上に、右後方にノートPC（薄いベゼル・上部中央のカメラの点・横長）、左前方にスマホが重なる（W5）。
 *   - #737：見本はスクロール連動（開始＝スマホ画面の寄り → 終了＝#736 の両端末構図）。W5 系は終了状態で検査、W10＝3状態、W11＝reduce・JS無しは最終形を静止表示。
 *   - #756：W19＝開いた直後のスマホは中央で、従来より大きい。
 *   - #870：スマホ幅は CTA のすぐ下に、1画面に収まる読める構図（W20）。W10・W19 と「高さは PC の約 80%」は PC 幅だけ。
 *   - #879：スマホ幅はスクロールで動き、読める構図で画面の中に一度止まる（W20・W21。止まる区間は画面に対する実測から求める。#877 の「枠の中でだけ止まる」形は置き換え）。W23＝動きの量。W14・W15 はスマホ幅でも見る。
 *   - #736（追加指示6）：端末の落ち影・スマホの影がPCの上に落ちる・床の接地と反射（W5d）。
 *   - #736（追加指示5）：meta description も新しい副文に揃える（W6b）。
 *   - #736（追加指示3・4）：副文は「…原稿へ運ぶ。みことばを語る者のためのワークスペースです。」。見出し「説教準備の流れ」は無く、副文の直後に3段階（W2）。見本画面のキャプションは無い（W6）。
 *   - #736（追加指示2）：緑をやめて淡い無彩色の無地。PC の画面はデスクトップ（メニューバー・Dock）＋角丸ブラウザ窓、スマホは縦長で高さは PC の約 80%（W5・W5c）。
 *   - #736（追加指示）：実物の端末らしく。PC＝ブラウザ窓・カメラ・ヒンジ・本体、スマホ＝ステータス表示・Dynamic Island・側面のボタン（W5b）。O は信号色のボタンのみ例外、W5 は左前方・ミントのパネルに書き換え。
 *   - #743：3段階のそれぞれに実画面の画像（public/assets/img/prep/。端末の枠なし・角丸と影だけ）。PC 幅は言葉の右、スマホ幅は言葉の下。
 *     PC 幅は 500px 以上、スマホ幅は面の実寸（387px）の 0.9 倍以上で表示する（W12）。見出し・キャプションは戻さない（W2・W6）。引用・1行説明・副文の凍結文は W2・W3。
 *   - #755：3枚は同寸・同比率（9:19.5）のスマホ画面（W12）、副文は PC 幅で3行・文言不変（W16）、「現在のご案内」と比較表の間を詰める（W17）。W12 の #743 の寸法は置き換えた。
 *   - #881：W24＝入る区間の振り付け（縮みの前倒し・左への滑り込み・ノートPC の横移動・2台同時の着地）を進み具合ごとに実測する。
 *     W25＝止まったあと、画面の中で横並び（スマホが左に小さく・ノートPC が大きい）まで引いてから流れる（追加修正）。
 *   - #753：スクロール中はレイアウトを測らず transform・opacity だけを書き換える。影は box-shadow（filter を使わない。W5d・W14）。
 *     アドレスバーの伸縮で見本が飛ばない（W15）。
 * 使い方: node tests/browser/verify-prep-landing.cjs [--shots <dir>]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');
const { serve, PUB } = require('./lib/pdf-static-server.cjs');

/* #653 項目8：冒頭の説明文は本人の最終文（一字も変えない）。旧い説明文は冒頭から外す */
/* #731：冒頭の副文は凍結文（一字も変えない）。#653 の旧い副文は外した */
const CORE = '普段使っている翻訳のそばで原文と語の意味を確かめ、気づきを記録して、原稿へ運ぶ。みことばを語る者のためのワークスペースです。';
const OLD_CORE2 = '原語と訳を見比べ、語義の分布を確かめ、必要なものを集めて原稿へ。';
const STEPS = [
  ['箇所を開く', 'いつもの聖書の本文を取り込んで、原文と並べます。'],
  ['本文を確かめる', '本文に記される語ごとに、その箇所での意味の判定と根拠を確かめます。'],
  ['記録して、原稿へ運ぶ', '気づきを箇所ごとに記録して、原稿へ運びます。'],
];
const SP6 = ['敬虔な心は、本文の選択が、誤りやすい自分自身の理解にではなく、全知の神の御霊に委ねられることを常に願います。', '― スポルジョン『私の学生たちへの講義』第六講（本サイト訳）'];
const SP5 = ['説教は原則として本文から湧き出るべきであり、それが明らかであればあるほどよいのです。', '― スポルジョン『私の学生たちへの講義』第五講（本サイト訳）'];
const SP27 = ['材料を集め、異なる見出しのもとに整理することに注意深かったので、必要な点にすぐに戻り、記憶を新たにし、引用を確かめることができたのです。', '― スポルジョン『私の学生たちへの講義』第二十七講（本サイト訳）', 'スポルジョンは、ピューリタンたちがつけていた記録について、こう書いています。'];
/* #759：研究ソフトのカード・紙のカード・机の横の段落は凍結文（\n は指定の改行位置） */
const BROKEN = {
  soft: '注解書の数と検索の自由度は、研究ソフトの強みです。FishGateは、1節ずつ見比べて、記録を原稿へ運ぶことを\n手早く・手軽にするための道具です。',
  paper: '紙の聖書や注解書は、そのままで。\n開いた箇所のギリシャ語と、\nお手元の本文を1節ずつ並べて確かめます。',
  desk: '説教の準備をする机の横に開いておく道具です。\n研究ソフトの代わりでも、説教を書くエディタでもありません。\n原稿は、使い慣れた場所で書いてください。\nFishGate は、そこへ運ぶ材料を備える場所です。',
};
const OLD_CORE = '魚の門は、都に糧が運び込まれる門でした。';
const NEH = '魚の門はハッセナアの子らが建て、その梁を置き、そのとびらと横木と貫の木とを設けた。';
const shotsIdx = process.argv.indexOf('--shots');
const SHOTS = shotsIdx > 0 ? process.argv[shotsIdx + 1] : null;

/* #743 追加指示2：比較表の凍結文（列・行・各欄。一字一句） */
const CMP = [
  ['', '研究ソフト', '紙の聖書や注解書', 'FishGate'],
  ['いつもの翻訳を原文と並べる', 'ソフトの本棚の中で並べる', '手元の聖書をそれぞれ広げる', '手元の聖書を取り込んで並べる'],
  ['この箇所の語の意味', '辞典と用例検索', '辞典を引く', 'その用例の語義を、日本語で'],
  ['探し方', '自由に組み立て', 'コンコーダンスで引く', '語から組み立てて、保存'],
  ['気づきの記録場所', 'ソフトの中', '書き込みとノート', '箇所ごとに記録'],
  ['原稿への運び方', 'ソフトの中で原稿まで', '書き写す', '記録をまとめて書き出す'],
  ['注解書や辞典の本棚', '広い', '手元の本だけ', '持たない'],
];
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

/* 転送を追わずに1回だけ取る */
const raw = (base, p) => new Promise((resolve, reject) => {
  http.get(base + p, (res) => { res.setEncoding('utf8'); let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location, headers: res.headers, body: b })); }).on('error', reject);
});

/* #839 の凍結文言（2026-12-24、本人の承認） */
const SHELF_A = 'できます。FishGateでは、普段使っている翻訳のそばで原文を読み、語ごとに、その箇所での意味の判定と根拠を確かめます。ワークスペースの「本棚で開く」から同じ箇所をLogosやAccordanceで開いて、戻ってきたら、気づきを自分の言葉で記録し、原稿へ運びます。';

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
      coreAfterBand: !!(document.querySelector('.fg-band').compareDocumentPosition(document.querySelector('.fg-core')) & Node.DOCUMENT_POSITION_FOLLOWING),
      coreBeforeFlow: !!(document.querySelector('.fg-core').compareDocumentPosition(document.querySelector('.fg-flow')) & Node.DOCUMENT_POSITION_FOLLOWING),
      heroOrder: [...document.querySelector('.fg-hero > .fg-in').children].map((e) => e.tagName === 'H1' ? 'h1' : e.className.split(' ')[0]),
      quote: document.querySelector('.fg-what .fg-quote p')?.textContent,
      quoteCite: document.querySelector('.fg-what .fg-quote figcaption')?.textContent,
      sample: [...document.querySelectorAll('.fg-pc-only .fg-wv')[0].querySelectorAll('.t')].map((e) => [e.lastChild.textContent, e.querySelector('small').textContent]),
      needs: document.querySelectorAll('.fg-needs, .fg-uses').length,
      faqTexts: [...document.querySelectorAll('.fg-faq p')].map((e) => e.textContent),
      phone: (() => { const st = document.querySelector('.fg-stage').getBoundingClientRect(); const ph = document.querySelector('.fg-phone').getBoundingClientRect(); const vw = document.documentElement.clientWidth; return { phW: Math.round(ph.width), left: Math.round(ph.left), right: Math.round(ph.right), vw, pcW: Math.round(st.width), pcVisible: st.width > 0 && st.height > 0, phVisible: ph.width > 0 && ph.height > 0, phTop: Math.round(ph.top), pcTop: Math.round(st.top), pcBottom: Math.round(st.bottom), phBottom: Math.round(ph.bottom), pcRight: Math.round(st.right), phLeft: Math.round(ph.left), phoneText: document.querySelector('.fg-phone').textContent.replace(/\s+/g, ' ') }; })(),
      cap: document.querySelector('.fg-cap')?.textContent,
      capGone: !document.querySelector('.fg-cap') && !document.body.textContent.includes('ワークスペース ― ヨハネの福音書') && !document.querySelector('.fg-band figcaption, .fg-band p'),
      flowNoHeading: !document.querySelector('.fg-flow').closest('section').querySelector('h2') && !document.querySelector('#fg1'),
      flowRightAfterCore: document.querySelector('.fg-core').closest('section').nextElementSibling === document.querySelector('.fg-flow').closest('section'),
      steps: [...document.querySelectorAll('.fg-flow > .fg-step')].map((e) => [e.querySelector('h3').textContent, e.querySelector('div > p').textContent, e.querySelector('.fg-sp blockquote')?.textContent.trim() || null, e.querySelector('.fg-sp figcaption')?.textContent || null, e.querySelector('.fg-sp .fg-intro')?.textContent || null]),
      quotes: document.querySelectorAll('blockquote').length,
      oldFeat: document.querySelectorAll('.fg-feat, .fg-card, .fg-tag').length,
      wsPc: [...document.querySelectorAll('.fg-pc-only .fg-wtabs')].map((e) => [...e.children].map((c) => c.textContent).filter(Boolean)),
      wsBar: document.querySelector('.fg-pc-only .fg-wbar')?.textContent || '',
      wsArt: [...document.querySelectorAll('.fg-pc-only .fg-wlist div.art')].map((e) => e.lastChild.textContent),
      wsSp: document.querySelector('.fg-sp-only')?.textContent.replace(/\s+/g, ' ').trim() || '',
      h2s: [...document.querySelectorAll('h2')].map((e) => e.textContent),
      guideH: document.querySelector('section.fg-guide h2')?.textContent,
      guideP: [...document.querySelectorAll('section.fg-guide p')].map((e) => e.textContent),
      guideBig: [...document.querySelectorAll('section.fg-guide *')].filter((e) => parseFloat(getComputedStyle(e).fontSize) > 28).length,
      priceEls: document.querySelectorAll('.fg-prices, .fg-price, .fg-num').length,
      addTitles: [...document.querySelectorAll('.fg-addc h3')].map((e) => e.textContent),
      addText: document.querySelector('.fg-add')?.textContent || '',
      noHaveBoxes: [...document.querySelectorAll('.fg-nohave')].map((e) => [e.querySelector('b').textContent, [...e.querySelectorAll('li')].map((l) => l.textContent)]),
      ctaNotes: [...document.querySelectorAll('.fg-act p:not(.fg-trial):not(.fg-steps), .fg-cta p:not(.fg-trial):not(.fg-steps)')].map((e) => e.textContent),
      ctaTrial: [...document.querySelectorAll('.fg-act p.fg-trial, .fg-cta p.fg-trial')].map((e) => e.textContent),
      metaDesc: document.querySelector('meta[name=description]')?.content || '',
      cmp: [...document.querySelectorAll('.fg-cmp tr')].map((tr) => [...tr.children].map((c) => c.textContent)),
      cmpBeforeFaq: document.querySelector('.fg-cmpsec')?.nextElementSibling?.id === 'faq' && document.querySelectorAll('table').length === 1,
      cmpHeads: document.querySelectorAll('.fg-cmpsec h2, .fg-cmpsec h3, .fg-cmpsec caption').length,
      cmpOwn: (() => { const bg = (c) => getComputedStyle(c).backgroundColor; return [...document.querySelectorAll('.fg-cmp tbody tr')].every((tr) => bg(tr.lastElementChild) !== bg(tr.children[1]) && bg(tr.children[1]) === bg(tr.children[2])); })(),
      faq: [...document.querySelectorAll('.fg-faq summary')].map((e) => e.textContent),
      faqText: document.querySelector('.fg-faq')?.textContent || '',
      dark: [...document.querySelectorAll('section')].filter((e) => getComputedStyle(e).backgroundColor === 'rgb(38, 37, 33)')   /* #744：黄色版の濃い面（--fg-y-night） */.map((e) => e.className),
      copy: document.querySelector('.fg-copy')?.textContent,
      text: document.body.innerText,
      textNoFaq: (() => { const c = document.body.cloneNode(true); c.querySelectorAll('.fg-faq, script, style').forEach((e) => e.remove()); return c.textContent; })(),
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
    check('F 冒頭の副文が凍結文と一字一句一致。旧い説明文（#653 以前・#653）は無い（#731）', info.core === CORE && !info.text.includes(OLD_CORE) && !info.text.includes(OLD_CORE2), info.core);
    check('F2 冒頭の順：FishGate → コピー → CTA。副文（説明文）は冒頭に無く、見本画面の下・3段階の流れの前に置く（#734 追加指示。#736 追加指示3で見出しは無くなった）', JSON.stringify(info.heroOrder.filter((c) => ['h1', 'fg-copy', 'fg-core', 'fg-act'].includes(c))) === JSON.stringify(['h1', 'fg-copy', 'fg-act']) && info.coreAfterBand && info.coreBeforeFlow, info.heroOrder.join(' '));
    const neh = JSON.parse(fs.readFileSync(path.join(PUB, 'translations/JA1955/NEH/3.json'), 'utf8')).verses['3'];
    check('F3 ネヘミヤ記 3:3 の引用が口語訳の本文と一字一句一致。出典「― ネヘミヤ記 3:3（口語訳）」（#653 項目8）', info.quote === NEH && info.quote === neh && info.quoteCite === '― ネヘミヤ記 3:3（口語訳）', info.quote);
    check('F4 「FishGate は、説教の材料が入ってくる場所です。」を使わない（#653 項目8）', !info.text.includes('説教の材料が入ってくる場所です'));
    const web = JSON.parse(fs.readFileSync(path.join(PUB, 'translations/WEB/JHN/1.json'), 'utf8')).verses['1'];
    const ja = JSON.parse(fs.readFileSync(path.join(PUB, 'translations/JA1955/JHN/1.json'), 'utf8')).verses['1'];
    check('F5 見本画面の 1:1 は口語訳＋WEB の本文そのまま（実データと一致）。文語訳なし（#653 項目9・#731）', info.sample.length === 2 && info.sample[0][1] === '口語訳' && info.sample[0][0] === ja && info.sample[1][0] === web && info.sample[1][1] === 'WEB' && !info.text.includes('文語訳') && !info.text.includes('太初に言あり'), JSON.stringify(info.sample));
    check('W1 「こんな備えに」の節と、機能名の添え書き（.fg-uses）は無い（#733）', !info.h2s.includes('こんな備えに') && info.needs === 0 && !info.text.includes('手元に置ける本や資料には限りがある'), JSON.stringify(info.h2s));
    check('W2 3段階：見出し「説教準備の流れ」は無く（代替見出しもない・#736 追加指示3）、副文の直後に並ぶ。各段の見出しと1行の説明が凍結文どおり（機能名の添え書きなし・#733）。旧「できること」と見本の板・札は無い（#731）', !info.h2s.includes('説教準備の流れ') && info.flowNoHeading && info.flowRightAfterCore && !info.h2s.includes('備えの流れ') && !info.h2s.includes('できること') && JSON.stringify(info.steps.map((x) => x.slice(0, 2))) === JSON.stringify(STEPS) && info.oldFeat === 0, JSON.stringify(info.steps.map((x) => x[0])));
    check('W3 スポルジョンの引用は3つ（#733 追加指示で第六講を足した）：「箇所を開く」の下に第六講、「本文を確かめる」の下に第五講、「記録して、原稿へ運ぶ」の下に前置きの一文と第二十七講。訳の表記はすべて「（本サイト訳）」で「新規訳」は無い。ほかの講（第十三講）は使わない（#731・#733）',
      info.steps[0][2] === SP6[0] && info.steps[0][3] === SP6[1] && info.steps[0][4] === null && info.steps[1][2] === SP5[0] && info.steps[1][3] === SP5[1] && info.steps[2][2] === SP27[0] && info.steps[2][3] === SP27[1] && info.steps[2][4] === SP27[2]
      && (info.text.match(/スポルジョン『/g) || []).length === 3 && !/第十三講|少ない中から多くを得なさい|新規訳/.test(info.text) && info.quotes === 3, JSON.stringify(info.steps.map((x) => x[3])));
    check('W4 見本画面は現在のワークスペース（#723〜#729 後）：上部バー（ホーム・記録・本文／調べる・書き出す。#741）、本文の面のタブ、右の面（記録・語義・分布・相互参照）、冠詞は［冠詞］、スマホ幅の箇所ピルと下部ピル（#731）',
      JSON.stringify(info.wsPc) === JSON.stringify([['ギリシャ語を読む', '1節ずつ比較して読む', '比べるもの（3） ▾', '語の役割で読む'], ['記録', '語義', '分布', '相互参照', '× 本文だけにする']])
      && ['FishGate', 'ホーム', 'ヨハネの福音書', '記録', '本文', '調べる', '書き出す'].every((w) => info.wsBar.includes(w)) && info.wsArt.length === 2 && info.wsArt.every((t) => t === '［冠詞］')
      && ['箇所', 'ヨハネ 1:1–3', '1/3', '本文', '1節ずつ', 'ホーム', '読む', '記録する', '調べる'].every((w) => info.wsSp.includes(w)), JSON.stringify(info.wsPc));
    check('W6 見本画面にキャプションは無い（文言も代替も置かない・#736 追加指示4）。副文は見本画面の下に残る', info.capGone && info.coreAfterBand, String(info.cap));
    check('V4 今の学び方の節（#733 本人決定・案2）：見出しは1文「今の学び方を置き換えず、その横に置いて使います。」（旧2行は無い）。研究ソフトのカードと、紙の聖書や注解書のカード。「FishGate が持たないもの：注解書や辞典の本棚」と「まだ入れていないもの：旧約の語義と検索」（#743 追加指示4）に分けて正直に残す', info.addTitles.length === 2 && info.addTitles[0] === '研究ソフトを使っている方へ' && info.addTitles[1] === '紙の聖書や注解書で学んでいる方へ' && info.addText.includes(BROKEN.soft.replace('\n', '')) && !info.text.includes('蔵書と検索の自由度') && JSON.stringify(info.noHaveBoxes) === JSON.stringify([['FishGate が持たないもの', ['注解書や辞典の本棚']], ['まだ入れていないもの', ['旧約の語義と検索']]]) && info.h2s.includes('今の学び方を置き換えず、その横に置いて使います。') && !info.text.includes('置き換えるための道具ではありません') && !info.text.includes('机の横に置いて使います') && !info.text.includes('蔵書の幅') && !/劣|遅れ|不十分|古い/.test(info.addText), JSON.stringify(info.addTitles));
    check('V4b CTA（冒頭・最下部の両方）の下の注意書きは「カード登録なし。3つの質問ですぐ試せます。」の1行だけ。ログイン案内・流れの行は外した（#733）', info.ctaNotes.length === 0 && info.ctaTrial.length === 2 && info.ctaTrial.every((t) => t === 'カード登録なし。3つの質問ですぐ試せます。') && !info.text.includes('パスワードは要りません') && !info.text.includes('保存して、はじめます'), JSON.stringify(info.ctaTrial));
    check('V5 FAQ は5問：学生が無料になる条件・利用をやめたら・取り込んだ本文の保存先・パソコンとスマホ（#743）・Logos／Accordance との併用（#839、凍結文どおり）。AI・有料化の問いは外した（#733）。従来の答えはそのまま', JSON.stringify(info.faq) === JSON.stringify(['学生が無料になる条件は？', '利用をやめたら、記録はどうなりますか？', '取り込んだ本文は、どこに保存されますか？', 'パソコンでもスマホでも使えますか？', 'LogosやAccordanceを使っています。併用できますか。']) && info.faqTexts[4] === SHELF_A && info.faqText.includes('ブラウザで開けば、どちらでも使えます。続きは、アカウントでそろいます。') && info.faqText.includes('利用をやめても、アカウントとご自分の持ち物（記録・メモ・手元の訳）は残ります。アカウント設定から、テキストや Word でいつでも書き出せます。') && info.faqText.includes('あなたの端末の中だけに保存します。私たちのサーバーには送られません。') && info.faqText.includes('証明書類や収入の確認は求めません。') && !/聖書を翻訳するのですか|有料になりますか/.test(info.faqText + info.faq.join('')), JSON.stringify(info.faq));
    check('V7 比較表は FAQ の直前に1つ。列と行と各欄が凍結文どおり。FishGate の列だけ色が違う。見出しは無く、会社名・製品名・「研究ツール」は出さない（#743 追加指示2。製品名は FAQ の併用の1件だけ・#839）', JSON.stringify(info.cmp) === JSON.stringify(CMP) && info.cmpBeforeFaq && info.cmpHeads === 0 && info.cmpOwn && !/Logos|Accordance|BibleWorks|研究ツール/.test(info.textNoFaq), JSON.stringify(info.cmp));
    check('V6 黒い帯の面は1つ（どんな道具か）（#655）', info.dark.length === 1 && /fg-what/.test(info.dark[0]), JSON.stringify(info.dark));
    check('T1 現在のご案内（#694・#733）：見出し「現在のご案内」と2行。料金カード・大きな数字なし', info.guideH === '現在のご案内' && JSON.stringify(info.guideP) === JSON.stringify(['FishGateは現在、紹介を受けた方へ無料でご案内しています。', '読むことと検索は、登録なしで無料のままです。']) && info.priceEls === 0 && info.guideBig === 0, JSON.stringify(info.guideP));
    check('T2 CTA の下（冒頭・最下部の両方）に「カード登録なし。3つの質問ですぐ試せます。」（#694・#733・#743）', info.ctaTrial.length === 2 && info.ctaTrial.every((t) => t === 'カード登録なし。3つの質問ですぐ試せます。'), JSON.stringify(info.ctaTrial));
    check('T3 FAQ に試用の問いが無い（#694）', !info.faq.some((q) => /トライアル/.test(q)), JSON.stringify(info.faq));
    check('W6b meta description は新しい副文に揃う：「…原稿へ運ぶ。みことばを語る者のためのワークスペースです。」で、「ための道具です」は無い（#736 追加指示5）', info.metaDesc.includes('原稿へ運ぶ。みことばを語る者のためのワークスペースです。') && !info.metaDesc.includes('ための道具です'), info.metaDesc);
    check('G 料金の提示・試用前提の文面が表示にも description にも無い（¥1,000・¥9,800・月額・年額・2週間無料・無料トライアル・「有料なのは FishGate だけです」）（#694）', ['¥', '1,000', '9,800', '月額', '年額', '2週間無料', '無料トライアル', '有料なのは'].every((w) => !info.text.includes(w) && !info.metaDesc.includes(w)), info.metaDesc);
    check('H 学生の申告3項目（学校名・学年・卒業年月）は FAQ に残る', ['学校名', '学年', '卒業年月'].every((w) => info.faqText.includes(w)));
    check('I 「読むことと検索は、登録なしで無料のまま」を明記（#694・#733）', info.text.includes('読むことと検索は、登録なしで無料のままです。'));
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
      const sat = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return false; const [r, g, b, a] = m[1].split(',').map((x) => parseFloat(x)); if (a === 0) return false; if (['117,70,0', '134,97,15', '203,189,152'].includes(`${r},${g},${b}`)) return false; return Math.max(r, g, b) - Math.min(r, g, b) > 14; };
      for (const el of [document.documentElement, ...document.querySelectorAll('body, body *')]) {
        if (el.closest('.fg-chrome .dots')) continue; /* #736：ブラウザ窓の信号色の3つのボタン（端末の再現）だけは例外 */
        const cs = getComputedStyle(el);
        for (const k of ['color', 'backgroundColor', 'borderTopColor', 'borderLeftColor', 'borderBottomColor']) if (sat(cs[k])) bad.push(`${el.tagName}.${el.className} ${k}=${cs[k]}`);
      }
      return bad;
    });
    check('O 文字・面・枠の色は中立色と黄色版の差し色（琥珀・黄土）だけ（#744。緑は持ち込まない）。見本画面の背景のミント色のパネルは背景グラデーションの装飾、ブラウザ窓の信号色の3つのボタンは端末の再現で、いずれも #736 の指示による', chroma.length === 0, chroma.slice(0, 5).join(' ／ '));
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    check('P 背景は白に近い中立色（#744）', bg === 'rgb(253, 253, 252)', bg);
    await page.evaluate(() => window.scrollTo(0, 1400)); await page.waitForTimeout(500);
    check('W9b 冒頭が外れるまでスクロールすると、上部の帯の FishGate が現れる（導線は残る。#735）', await page.evaluate(() => getComputedStyle(document.querySelector('.fg-top b')).opacity) === '1');
    await page.evaluate(() => window.scrollTo(0, 0));
    check('Q コンソールエラーなし', errs.length === 0, errs.join(' ／ '));

    /* ── 幅 ── */
    for (const [label, w, h] of [['PC', 1280, 900], ['PC', 1366, 768], ['スマホ', 375, 812], ['スマホ', 375, 667], ['スマホ', 390, 844]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(base + '/prep', { waitUntil: 'networkidle' });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(`R ${label}幅（${w}×${h}）で横にはみ出さない`, over <= 0, `はみ出し=${over}px`);
      const hb = await page.evaluate(() => { const r = document.querySelector('.fg-hero a.fg-btn').getBoundingClientRect(); return { bottom: r.bottom, h: r.height }; });
      check(`R2 ${label}幅（${w}×${h}）で冒頭のボタンが最初の画面に入り、1行で収まる（#653・#731）`, hb.bottom <= h && hb.h < 70, JSON.stringify(hb));
      /* #743：比較表は表の中だけが横に動き、ページは動かない。端まで送ると FishGate の列が全部見える */
      const cmp = await page.evaluate(() => { const b = document.querySelector('.fg-cmp'); const seen = () => { const r = b.getBoundingClientRect(); const o = b.querySelector('thead .fg-own').getBoundingClientRect(); return o.left >= r.left - 1 && o.right <= r.right + 1; }; const first = seen(); b.scrollLeft = b.scrollWidth; const r = b.getBoundingClientRect(); const out = { l: r.left, r: r.right, vw: document.documentElement.clientWidth, ownIn: first && seen(), scroll: b.scrollWidth - b.clientWidth }; b.scrollLeft = 0; return out; });
      check(`W13 ${label}幅（${w}×${h}）：比較表が画面内に収まり、FishGate の列は最初から見え、横に送っても残る（#743 追加指示2）`, cmp.l >= 0 && cmp.r <= cmp.vw && cmp.ownIn && (w > 760 ? cmp.scroll <= 0 : true), JSON.stringify(cmp));
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await (await page.$('.fg-cmpsec')).scrollIntoViewIfNeeded();
        await page.waitForTimeout(1200);
        await (await page.$('.fg-cmpsec')).screenshot({ path: path.join(SHOTS, `prep-compare-${w}x${h}.png`), style: '.fg-top { visibility: hidden; }' });
      }
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        const add = await page.$('.fg-nohaves');
        const sec = await add.evaluateHandle((e) => e.closest('section'));
        for (const box of await page.$$('#fg4, .fg-add, .fg-nohave')) { await box.scrollIntoViewIfNeeded(); await page.waitForTimeout(600); }
        await page.waitForTimeout(1200);
        await sec.screenshot({ path: path.join(SHOTS, `prep-add-${w}x${h}.png`), style: '.fg-top { visibility: hidden; }' });
      }
      /* #743：3段階の実画面。遅延読み込みなので各画像までスクロールして読ませてから測る */
      for (const img of await page.$$('.fg-flow .fg-shot')) {
        await img.scrollIntoViewIfNeeded();
        await img.evaluate((e) => e.decode().catch(() => {}));
      }
      await page.waitForTimeout(1200);
      const shots = await page.evaluate(() => [...document.querySelectorAll('.fg-flow > .fg-step')].map((li) => {
        const img = li.querySelector(':scope > img.fg-shot');
        const words = li.querySelector(':scope > .fg-words');
        if (!img || !words) return null;
        const i = img.getBoundingClientRect();
        const t = words.getBoundingClientRect();
        const cs = getComputedStyle(img);
        return {
          src: img.getAttribute('src'), loaded: img.complete && img.naturalWidth > 0,
          ratio: img.getAttribute('width') / img.getAttribute('height'), natural: img.naturalWidth / img.naturalHeight,
          w: i.width, l: i.left, r: i.right, beside: i.left >= t.right, below: i.top >= t.bottom,
          h: i.height, border: parseFloat(cs.borderTopWidth), radius: parseFloat(cs.borderTopLeftRadius), shadow: cs.boxShadow !== 'none',
          framed: !!img.closest('.fg-stage, .fg-phone, .fg-win, figure'), vw: document.documentElement.clientWidth,
        };
      }));
      const narrow = w <= 760;
      const shotOk = (x, n) => x && x.src === '/assets/img/prep/step-' + (n + 1) + '.png' && x.loaded && Math.abs(x.ratio - x.natural) < 0.01
        && (narrow ? x.below : x.beside) && x.border === 1 && x.radius === 36 && x.shadow && !x.framed && Math.abs(x.w - (narrow ? Math.min(300, x.vw * 0.8) : 310)) <= 1 && Math.abs(x.h / x.w - 19.5 / 9) < 0.01 && x.l >= 0 && x.r <= x.vw;
      check(`W12 ${label}幅（${w}×${h}）：3段階それぞれに実画面（${narrow ? '言葉の下' : '言葉の右'}）。3枚が同寸・同比率（9:19.5、PC 幅 310px・スマホ幅 min(300px, 80vw)）で角丸36px・細い境界線・影、横にはみ出さない（#743・#755・#757）`,
        shots.length === 3 && shots.every(shotOk) && new Set(shots.map((x) => Math.round(x.w) + 'x' + Math.round(x.h))).size === 1, JSON.stringify(shots));
      /* #755 W16：副文は文言そのままで、PC 幅は指定の3行、スマホ幅は改行の指定を外す。W17：「現在のご案内」最後の文と比較表の間は詰まっている */
      const v = await page.evaluate(() => {
        const core = document.querySelector('.fg-core');
        const lines = []; let top = null; const r = document.createRange();
        const walk = document.createTreeWalker(core, NodeFilter.SHOW_TEXT);
        for (let n; (n = walk.nextNode());) for (let i = 0; i < n.length; i++) {
          r.setStart(n, i); r.setEnd(n, i + 1); const y = r.getClientRects()[0].top;
          if (top === null || y - top > 8) { lines.push(''); top = y; }
          lines[lines.length - 1] += n.data[i];
        }
        const ps = document.querySelectorAll('section.fg-guide p');
        return { text: core.textContent, lines, gap: Math.round(document.querySelector('.fg-cmp').getBoundingClientRect().top - ps[ps.length - 1].getBoundingClientRect().bottom), br: [...core.querySelectorAll('br')].map((e) => getComputedStyle(e).display) };
      });
      check(`W16 ${label}幅（${w}×${h}）：副文は文言不変。${narrow ? '改行の指定を外して自然に折り返す' : '指定の3行'}（#755）`,
        v.text === CORE && (narrow ? v.br.every((d) => d === 'none') : JSON.stringify(v.lines) === JSON.stringify(['普段使っている翻訳のそばで原文と語の意味を確かめ、', '気づきを記録して、原稿へ運ぶ。', 'みことばを語る者のためのワークスペースです。'])), JSON.stringify(v.lines));
      /* #759 W18：3つの段落は凍結文どおりで、指定の位置で改行する。折り返しが増えても、短い切れ端の行を作らない */
      const para = await page.evaluate(() => {
        const [soft, paper] = document.querySelectorAll('.fg-addc p');
        return Object.fromEntries(Object.entries({ soft, paper, desk: document.querySelector('.fg-what .fg-quote + p') }).map(([k, p]) => {
          const text = [...p.childNodes].map((n) => (n.nodeName === 'BR' ? '\n' : n.textContent)).join('');
          const lines = []; let top = null; const r = document.createRange();
          const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
          for (let n; (n = walk.nextNode());) for (let i = 0; i < n.length; i++) {
            r.setStart(n, i); r.setEnd(n, i + 1); const y = r.getClientRects()[0].top;
            if (top === null || y - top > 8) { lines.push(''); top = y; }
            lines[lines.length - 1] += n.data[i];
          }
          return [k, { text, lines }];
        }));
      });
      check(`W18 ${label}幅（${w}×${h}）：研究ソフト・紙のカードと机の横の段落は凍結文と指定の改行位置どおりで、短い切れ端の行が無い（#759）`,
        Object.entries(BROKEN).every(([k, s]) => para[k].text === s && para[k].lines.every((l) => l.trim().length >= 5)), JSON.stringify(Object.fromEntries(Object.entries(para).map(([k, x]) => [k, x.lines]))));
      check(`W17 ${label}幅（${w}×${h}）：「現在のご案内」と比較表の間は、節の余白1つ分（${narrow ? 72 : 120}px 以下）（#755）`, v.gap > 40 && v.gap <= (narrow ? 72 : 120), `gap=${v.gap}`);
      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        /* 固定の上部帯が写り込まないよう、撮影の間だけ隠す */
        await (await page.$('.fg-flowsec')).screenshot({ path: path.join(SHOTS, `prep-steps-${w}x${h}.png`), style: '.fg-top { visibility: hidden; }' });
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(800);
      /* #734 W8：FishGate は小さめの製品名の行、コピーは大きく横一列1行（どの幅でも）。副文は最初の一画面に入らない。最初の一画面は製品名・コピー・ボタン・ボタン下の1行だけ */
      const hv = await page.evaluate(() => {
        const c = document.querySelector('.fg-copy'); const r = document.createRange(); r.selectNodeContents(c);
        const lines = new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
        const h1 = parseFloat(getComputedStyle(document.querySelector('h1')).fontSize); const cp = parseFloat(getComputedStyle(c).fontSize);
        const cb = c.getBoundingClientRect(); const vw = document.documentElement.clientWidth;
        return { lines, h1, cp, ratio: +(cp / h1).toFixed(2), fits: cb.left >= 0 && cb.right <= vw && c.scrollWidth <= c.clientWidth + 1, coreTop: Math.round(document.querySelector('.fg-core').getBoundingClientRect().top), note: Math.round(document.querySelector('.fg-hero .fg-act p').getBoundingClientRect().bottom) };
      });
      check(`W8 ${label}幅（${w}×${h}）：「FishGate」は小さめの製品名の行、コピーは大きく横一列1行で収まる（製品名の1.2倍以上）。副文は最初の一画面の外。ボタン下の1行まで最初の一画面に入る（#734）`, hv.lines === 1 && hv.fits && hv.ratio >= 1.2 && hv.coreTop >= h && hv.note <= h, JSON.stringify(hv));
      /* #735 W9：冒頭のスペースと配置（Apple に寄せる）。製品名の上に大きな余白、製品名→コピーは近く、CTA は小さめの中央ピル、ボタン下の1行は CTA より小さく軽い、CTA から見本画面までに余白。上部の帯の FishGate は冒頭の製品名と重ならない */
      const sp = await page.evaluate(() => {
        const q = (x) => document.querySelector(x); const r = (x) => (typeof x === 'string' ? q(x) : x).getBoundingClientRect(); const vw = document.documentElement.clientWidth;
        const btn = q('.fg-hero a.fg-btn'); const note = q('.fg-hero .fg-act p'); const bs = getComputedStyle(btn); const ns = getComputedStyle(note);
        const centre = (r(btn).left + r(btn).right) / 2;
        return { topGap: Math.round(r('.fg-hero h1').top - r('.fg-top').bottom), nameCopy: Math.round(r('.fg-copy').top - r('.fg-hero h1').bottom), btnW: Math.round(r(btn).width), btnH: Math.round(r(btn).height), vw, centred: Math.abs(centre - vw / 2) <= 2, btnFs: parseFloat(bs.fontSize), noteFs: parseFloat(ns.fontSize), noteW: parseInt(ns.fontWeight, 10), btnW6: parseInt(bs.fontWeight, 10), noteToBand: Math.round((window.innerWidth <= 760 ? r('.fg-band .fg-phone') : r('.fg-band .fg-stage')).top - r(note).bottom) /* #877：スマホ幅は最初に見えるのがスマホ */, headBrand: getComputedStyle(q('.fg-top b')).opacity, bgAlpha: parseFloat((getComputedStyle(q('.fg-bgword')).color.match(/[\d.]+\)$/) || ['1'])[0]) };
      });
      const mob = w <= 760;
      check(`W9 ${label}幅（${w}×${h}）：製品名の上に余白（${mob ? 64 : 88}px 以上）、製品名→コピーは近い（24px 以下）、CTA は小さめの中央ピル（横幅 ${mob ? '85%' : '420px'} 以下・高さ 44px 以上）、ボタン下の1行は CTA より小さく軽い、見本画面まで ${mob ? '16〜48px（#870）' : '56px 以上'}、上部の帯の FishGate は冒頭では隠れる、背景の透かしは薄い（#735）`,
        sp.topGap >= (mob ? 64 : 88) && sp.nameCopy <= 24 && sp.btnH >= 44 && sp.centred && (mob ? sp.btnW <= sp.vw * 0.85 : sp.btnW <= 420) && sp.noteFs < sp.btnFs && sp.noteW <= sp.btnW6 - 200 && (mob ? sp.noteToBand >= 16 && sp.noteToBand <= 48 : sp.noteToBand >= 56) && sp.headBrand === '0' && sp.bgAlpha <= 0.05, JSON.stringify(sp));
      /* #653：ワークスペースの再現で、見えている節のギリシャ語本文すべてに「SBLGNT」のラベル。大きさ・色は口語訳・WEB のラベルと同じ */
      const lb = await page.evaluate(() => {
        const vis = (e) => e.getClientRects().length > 0;
        const tr = getComputedStyle(document.querySelector('.fg-wv .t small'));
        const gs = [...document.querySelectorAll('.fg-wv .g')].filter(vis);
        return { n: gs.length, ok: gs.every((g) => { const sm = g.querySelector('span > small'); if (!sm || !vis(sm) || sm.textContent !== 'SBLGNT') return false; const cs = getComputedStyle(sm); return cs.fontSize === tr.fontSize && cs.color === tr.color; }) };
      });
      check(`R3 ${label}幅（${w}×${h}）：再現の節ごとのギリシャ語本文に「SBLGNT」（口語訳・WEB のラベルと同じ大きさ・色）。PC の画面3節＋スマホの画面1節＝どの幅でも4つ（#653・#733）`, lb.n === 4 && lb.ok, JSON.stringify(lb));
      const bgw = await page.evaluate(() => { const e = document.querySelector('.fg-bgword'); const cs = getComputedStyle(e); return { disp: cs.display, a: parseFloat((cs.color.match(/[\d.]+\)$/) || ['0'])[0]), h: e.getBoundingClientRect().height }; });
      check(`R4 ${label}幅（${w}×${h}）：背景の薄いギリシャ語が出ている（#655）`, bgw.disp !== 'none' && bgw.a > 0 && bgw.h > 200, JSON.stringify(bgw));
      /* #737：見本はスクロール連動（開始＝スマホ寄り → 終了＝両端末の構図）。構図の検査は終了状態（パネルが画面の中央に来た位置）で行う */
      const toEnd = async () => { await page.evaluate(() => { if (window.innerWidth <= 760) { window.scrollTo(0, document.querySelector('.fg-band').getBoundingClientRect().top + window.scrollY + 0.5 * window.innerHeight); return; } /* #879：スマホ幅は止まっている間 */ const r = document.querySelector('.fg-panel').getBoundingClientRect(); window.scrollTo(0, r.top + window.scrollY - (window.innerHeight - r.height) / 2); }); await page.waitForTimeout(350); };
      await toEnd();
      /* #733 W5：どの幅でも PC の画面とスマホの画面の両方が見え、画面内に収まる。PC 幅はスマホを PC の右下に重ね、スマホ幅は PC の下に少し重ねる */
      const dv = await page.evaluate(() => { const st = document.querySelector('.fg-stage').getBoundingClientRect(); const phEl = document.querySelector('.fg-phone'); const ph = phEl.getBoundingClientRect(); const vw = document.documentElement.clientWidth; return { pcW: Math.round(st.width), pcH: Math.round(st.height), pcRatio: +(st.width / st.height).toFixed(2), phW: Math.round(ph.width), phH: Math.round(ph.height), phRatio: +(ph.height / ph.width).toFixed(2), phL: Math.round(ph.left), phR: Math.round(ph.right), pcL: Math.round(st.left), pcR: Math.round(st.right), vw, radius: parseFloat(getComputedStyle(phEl).borderTopLeftRadius), panelOk: (() => { const pn = document.querySelector('.fg-panel'); const cs = getComputedStyle(pn); const m = cs.backgroundColor.match(/rgb\((\d+), (\d+), (\d+)\)/); const pr = pn.getBoundingClientRect(); const st2 = document.querySelector('.fg-stage').getBoundingClientRect(); return !!m && Math.max(+m[1], +m[2], +m[3]) - Math.min(+m[1], +m[2], +m[3]) <= 4 && +m[2] >= 235 && cs.backgroundImage === 'none' && pr.left >= 0 && pr.right <= vw && st2.left >= pr.left && st2.right <= pr.right + 1 && document.querySelector('.fg-lapbase') !== null; })(), overlap: ph.top < st.bottom && ph.top > st.top, phLeftFront: ph.left < st.left + st.width * 0.4 && ph.right > st.left && (ph.left + ph.right) / 2 < (st.left + st.right) / 2, scale: getComputedStyle(document.querySelector('.fg-pcfit')).transform }; });
      const wide = label === 'PC';
      check(`W5 ${label}幅（${w}×${h}）：PC の画面は横長の比率（1.3 以上）のまま全体が収まり、スマホの画面は縦長（1.5 以上）で丸い枠（角丸 24px 以上）。両方が見え、横にはみ出さず、スマホが PC の左前方に重なる。背景はごく淡い無彩色の無地（緑・ミントなし。#736 追加指示2）`, dv.pcRatio >= 1.3 && dv.phRatio >= 1.5 && dv.radius >= 24 && dv.pcL >= 0 && dv.pcR <= dv.vw && dv.phL >= 0 && dv.phR <= dv.vw && dv.phW > 60 && dv.overlap && dv.phLeftFront && dv.panelOk, JSON.stringify(dv));
      /* #736（追加指示）W5b：実物の端末らしさ。PC＝ブラウザ窓（信号色の3つのボタン・アドレスバー）・カメラ・ヒンジ・本体、スマホ＝ステータス表示・Dynamic Island・側面のボタン */
      const dev = await page.evaluate(() => { const q = (s) => document.querySelector(s); const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }; const pb = getComputedStyle(q('.fg-phone'), '::before'); const pa = getComputedStyle(q('.fg-phone'), '::after'); const isl = getComputedStyle(q('.fg-phone-win'), '::before'); const cam = getComputedStyle(q('.fg-pcfit .fg-stage'), '::before'); const hinge = getComputedStyle(q('.fg-lapbase'), '::after'); return { dots: q('.fg-chrome .dots') ? q('.fg-chrome .dots').children.length : 0, chrome: vis(q('.fg-chrome')), addr: (q('.fg-chrome .addr') || {}).textContent || '', base: vis(q('.fg-lapbase')), cam: cam.content !== 'none', hinge: hinge.content !== 'none', status: vis(q('.fg-phone .fg-status')), statusText: (q('.fg-phone .fg-status .t') || {}).textContent || '', island: isl.content !== 'none', sideL: pb.content !== 'none', sideR: pa.content !== 'none' }; });
      /* #736（追加指示2）W5c：ノートPC の画面はデスクトップ（壁紙・メニューバー・Dock）を残し、その内側に角丸のブラウザ窓。スマホは縦長（高さ÷幅 2.1〜2.25）で高さはノートPC全体の約 75〜85%。背景に緑なし */
      const dk = await page.evaluate(() => { const q = (s) => document.querySelector(s); const R = (s) => q(s).getBoundingClientRect(); const d = R('.fg-desk'), bw = R('.fg-bwin'), mb = R('.fg-menubar'), dc = R('.fg-dock'), ph = R('.fg-phone'), pc = R('.fg-pcfit'); const sat = (c) => { const m = c.match(/rgba?\(([^)]+)\)/g) || []; return m.some((x) => { const v = x.match(/[\d.]+/g).map(Number); return Math.max(v[0], v[1], v[2]) - Math.min(v[0], v[1], v[2]) > 6 && (v[3] === undefined || v[3] > 0); }); }; let green = []; for (const el of document.querySelectorAll('.fg-panel, .fg-panel *')) { if (el.closest('.fg-chrome .dots')) continue; const cs = getComputedStyle(el); if (sat(cs.backgroundImage)) green.push(el.className); } const sc = parseFloat(getComputedStyle(q('.fg-pcfit')).transform.split('(')[1]) || 1; return { inset: bw.left - d.left > d.width * 0.03 && d.right - bw.right > d.width * 0.03 && bw.top >= mb.bottom - 1 && bw.bottom <= dc.top + dc.height, deskVisible: dc.bottom <= d.bottom + 1 && dc.top > d.top + d.height * 0.7 && mb.height > d.height * 0.02 && dc.height > d.height * 0.06, radius: parseFloat(getComputedStyle(q('.fg-bwin')).borderTopLeftRadius), phRatio: +(ph.height / ph.width).toFixed(2), phToPc: +(ph.height / pc.height).toFixed(2), green }; });
      check(`W5c ${label}幅（${w}×${h}）：画面の中にデスクトップ（メニューバー・Dock・壁紙）が残り、その内側に角丸（8px 以上）のブラウザ窓。スマホは縦長（2.1〜2.25）${mob ? '' : 'で高さはノートPC全体の 75〜85%'}。背景に彩度のある色なし`, dk.inset && dk.deskVisible && dk.radius >= 8 && dk.phRatio >= 2.1 && dk.phRatio <= 2.25 && (mob || (dk.phToPc >= 0.75 && dk.phToPc <= 0.85)) && dk.green.length === 0, JSON.stringify(dk));
      /* #736（追加指示6）W5d：端末の落ち影（ノートPC・スマホ）、スマホの影がノートPCの上に落ちる、床面の接地・反射。色は無彩色のみ */
      const sh = await page.evaluate(() => { const q = (s) => document.querySelector(s); const neutral = (c) => (c.match(/rgba?\(([^)]+)\)/g) || []).every((x) => { const v = x.match(/[\d.]+/g).map(Number); return Math.max(v[0], v[1], v[2]) - Math.min(v[0], v[1], v[2]) <= 4; }); const st = getComputedStyle(q('.fg-pcfit .fg-stage')).boxShadow, lb = getComputedStyle(q('.fg-lapbase')).boxShadow, ps = getComputedStyle(q('.fg-phone')); const fb = getComputedStyle(q('.fg-floor'), '::before'), fa = getComputedStyle(q('.fg-floor'), '::after'); const ph = q('.fg-phone').getBoundingClientRect(), pc = q('.fg-pcfit .fg-stage').getBoundingClientRect(); return { stage: st !== 'none' && neutral(st), base: lb !== 'none' && neutral(lb), phoneShadow: /16px 10px 28px/.test(ps.boxShadow) && /30px 22px 68px/.test(ps.boxShadow) && neutral(ps.boxShadow) && ps.filter === 'none', floorPc: fb.content !== 'none' && fb.backgroundImage !== 'none', floorPh: fa.content !== 'none' && fa.backgroundImage !== 'none', overPc: ph.right > pc.left && ph.zIndex !== 0, z: getComputedStyle(q('.fg-phone')).zIndex > getComputedStyle(q('.fg-pcfit')).zIndex || getComputedStyle(q('.fg-phone')).zIndex === '2' }; });
      check(`W5d ${label}幅（${w}×${h}）：ノートPC・スマホに無彩色の柔らかい落ち影。スマホの影はノートPCの上（スマホが前面）に落ち、端末の下に床の接地影・反射がある`, sh.stage && sh.base && sh.phoneShadow && sh.floorPc && sh.floorPh && sh.z, JSON.stringify(sh));
      if (wide) {
      /* #737 W10：スクロール連動の3状態。開始＝スマホ画面の寄り（大きく、文字が読める大きさ。ノートPC はまだ見えない）、途中＝両方が見える、終了＝#736 の構図。transform と opacity だけで動く */
      const stateAt = async (frac) => { await page.evaluate((f) => { const r = document.querySelector('.fg-panel').getBoundingClientRect(); const vh = window.innerHeight; window.scrollTo(0, r.top + window.scrollY + r.height / 2 - f * vh); }, frac); await page.waitForTimeout(350); return page.evaluate(() => { const ph = document.querySelector('.fg-phone').getBoundingClientRect(), pc = document.querySelector('.fg-pcfit'), pr = document.querySelector('.fg-panel').getBoundingClientRect(), vw = document.documentElement.clientWidth; const fs = parseFloat(getComputedStyle(document.querySelector('.fg-phone .fg-wv-sp .g'), null).fontSize) * (ph.width / document.querySelector('.fg-phone').offsetWidth); return { phW: Math.round(ph.width), phH: Math.round(ph.height), pcOp: +getComputedStyle(pc).opacity, inPanel: ph.left >= pr.left - 1 && ph.right <= pr.right + 1 && ph.top >= pr.top - 1 && ph.bottom <= pr.bottom + 1, over: document.documentElement.scrollWidth - vw, fs: +fs.toFixed(1), tr: document.querySelector('.fg-phone').style.transform.slice(0, 40) }; }); };
      const s0 = await stateAt(0.99), s1 = await stateAt(0.72), s2 = await stateAt(0.5);
      check(`W10 ${label}幅（${w}×${h}）：スクロール連動の3状態。開始＝スマホが大きく（文字は実寸 11px 以上）ノートPC はまだ見えない、途中＝スマホが縮みノートPC が現れ始める、終了＝最終の構図。パネルの中に収まり横はみ出しなし`, s0.phW > s2.phW * 1.25 && s0.pcOp < 0.1 && s0.fs >= 11 && s0.inPanel && s1.phW < s0.phW && s1.phW > s2.phW && s1.pcOp > 0 && s1.pcOp < 1 && s2.pcOp === 1 && s2.inPanel && s0.over <= 0 && s1.over <= 0 && s2.over <= 0, JSON.stringify([s0, s1, s2]));
      await toEnd();
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); for (const [nm, fr] of [['start', 0.99], ['mid', 0.72], ['end', 0.5]]) { await stateAt(fr); await page.screenshot({ path: path.join(SHOTS, `prep-scroll-${nm}-${w}x${h}.png`) }); } }
      await page.evaluate(() => window.scrollTo(0, 0));
      }
      if (wide) {
      /* #756 W19：開いた直後（scrollY=0）のスマホは画面の中央にあり、従来（スマホ幅で最大 272px・PC 幅で 341px）より大きい。ノートPC はまだ見えない */
      await page.waitForTimeout(350);
      const first = await page.evaluate(() => { const ph = document.querySelector('.fg-phone').getBoundingClientRect(), vw = document.documentElement.clientWidth; return { y: window.scrollY, off: +((ph.left + ph.right) / 2 - vw / 2).toFixed(1), phW: Math.round(ph.width), pcOp: +getComputedStyle(document.querySelector('.fg-pcfit')).opacity, over: document.documentElement.scrollWidth - vw }; });
      check(`W19 ${label}幅（${w}×${h}）：開いた直後のスマホは画面の中央（ずれ 1px 以内）で、従来より大きい（スマホ幅 295px 以上・PC 幅 380px 以上）。ノートPC は見えず、横はみ出しなし（#756）`, first.y === 0 && Math.abs(first.off) <= 1 && first.phW >= (wide ? 380 : 295) && first.pcOp === 0 && first.over <= 0, JSON.stringify(first));
      } else {
      /* #879 W20・W21：スマホ幅はスクロールで動き、読める構図で画面の中に一度止まる。10px ずつスクロールして、画面（ビューポート）に対する端末とパネルの位置・大きさを実測し、
         変わらない区間（最初との差が 0.5px 未満）のうち最も長いものを「止まる区間」とみなす（実装の値は読まない）。枠の中でだけ止まる形（#877）は、画面に対して動くので落ちる */
      const mo = await page.evaluate(async () => {
        const ph = document.querySelector('.fg-phone'), pc = document.querySelector('.fg-pcfit'), pn = document.querySelector('.fg-panel'), act = document.querySelector('.fg-hero .fg-act'), next = document.querySelector('.fg-lede .fg-core');
        const sizes = { grc: '.g', ja: '.t[lang=ja]', en: '.t[lang=en]' }, base = {}, rows = [];
        for (const k in sizes) base[k] = parseFloat(getComputedStyle(ph.querySelector('.fg-wv-sp ' + sizes[k])).fontSize);
        const settle = () => new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
        window.scrollTo({ top: 0, behavior: 'instant' }); await settle();
        const ctaGap = pn.getBoundingClientRect().top - act.getBoundingClientRect().bottom;
        for (let y = 0; y <= 2200; y += 10) { /* #881 追加修正：引いて流れ出すところまで */
          window.scrollTo({ top: y, behavior: 'instant' }); await settle();
          const P = pn.getBoundingClientRect(), a = ph.getBoundingClientRect(), c = pc.getBoundingClientRect(), k = a.width / ph.offsetWidth;
          rows.push({ y: window.scrollY, g: [a.left, a.top, a.width, c.left, c.top, c.width, P.top], rel: [a.left - P.left, a.top - P.top, a.width, c.left - P.left, c.top - P.top, c.width], op: +getComputedStyle(pc).opacity, k,
            inView: a.left >= 0 && a.right <= window.innerWidth && a.top >= P.top, inPanel: a.left >= P.left && a.right <= P.right && a.top >= P.top && a.bottom <= P.bottom && c.left >= P.left && c.right <= P.right, seen: P.top >= 48 && P.bottom <= window.innerHeight,
            nextGap: next.getBoundingClientRect().top - P.bottom, over: document.documentElement.scrollWidth - document.documentElement.clientWidth });
        }
        return { rows, base, panelH: pn.offsetHeight, ctaGap, vh: window.innerHeight };
      });
      const R = mo.rows, diff = (key, i, j) => Math.max(...R[i][key].map((v, k) => Math.abs(v - R[j][key][k])));
      let h0 = 0, h1 = 0;
      for (let i = 0; i < R.length; i++) { let j = i; while (j + 1 < R.length && diff('g', i, j + 1) < 0.5) j++; if (R[j].y - R[i].y > R[h1].y - R[h0].y) { h0 = i; h1 = j; } }
      const hold = R.slice(h0, h1 + 1), holdPx = R[h1].y - R[h0].y, minK = Math.min(...R.slice(0, h1 + 1).map((x) => x.k));
      const px = Object.fromEntries(Object.entries(mo.base).map(([k, v]) => [k, +(v * minK).toFixed(1)]));
      const step = Math.max(...R.slice(1).map((_, i) => diff('rel', i, i + 1))), endGap = R[R.length - 1].nextGap;
      const w0 = R[0].g[2], w1 = hold[0].g[2], shift = (R[0].g[0] + w0 / 2) - (hold[0].g[0] + w1 / 2);
      const note = JSON.stringify({ start: { w: +w0.toFixed(1), k: +R[0].k.toFixed(3) }, still: { w: +w1.toFixed(1), k: +hold[0].k.toFixed(3) }, shrink: +(1 - w1 / w0).toFixed(2), shift: Math.round(shift), hold: [R[h0].y, R[h1].y], holdPx, before: +diff('rel', 0, h0).toFixed(1), after: +diff('rel', h1, R.length - 1).toFixed(1), step: +step.toFixed(1), px, panelH: mo.panelH, ctaGap: Math.round(mo.ctaGap), endGap: Math.round(endGap), op: [R[0].op, hold[0].op] });
      check(`W20 ${label}幅（${w}×${h}）：止まった構図は、ノートPC とスマホの両方が見え、パネル全体が画面に入り、本文はギリシャ語・日本語・英語とも実寸 11px 以上（止まるまでの動きの間も）。CTA のすぐ下（60px 以内）から始まり、抜けたあと次の文章までは 80px 以内（#870・#879）`,
        hold.every((x) => x.op === 1 && x.seen) && Object.values(px).every((v) => v >= 11) && mo.ctaGap >= 0 && mo.ctaGap <= 60 && endGap <= 80, note);
      check(`W21 ${label}幅（${w}×${h}）：スクロールで端末が動き、画面の高さの 70% 以上のスクロールの間、画面に対して位置・大きさが変わらず止まる（ずれ 0.5px 未満）。その前後では 20px 以上動く。飛びがなく（10px のスクロールで 15px 未満）、画面の左右からはみ出さず、止まってからはパネルに収まる（#879）`,
        h0 > 0 && h1 < R.length - 1 && holdPx >= 0.7 * mo.vh && diff('rel', 0, h0) >= 20 && diff('rel', h1, R.length - 1) >= 20 && step < 15 && R.every((x) => x.inView && x.over <= 0) && R.slice(h0).every((x) => x.inPanel), note);
      check(`W23 ${label}幅（${w}×${h}）：動きの量。開始は中央（ずれ 1px 以内）で画面の幅の 90% 以上のスマホ（ノートPC は見えない）、止まるまでに幅が 30% 以上縮み、40px 以上左へ寄り、ノートPC が現れる（#879 追加要件）`,
        w0 >= 0.9 * w && Math.abs(R[0].g[0] + w0 / 2 - w / 2) <= 1 && R[0].op === 0 && 1 - w1 / w0 >= 0.3 && shift >= 40 && hold[0].op === 1, note);
      /* #881 W24：入る区間の振り付け。止まる位置を 1px 単位で求め（止まった構図との差が 0.02px 以上になる最初の所）、進み具合（スクロール量の割合）ごとに実測する */
      const en = await page.evaluate(async ([yHold, yFrom]) => {
        const ph = document.querySelector('.fg-phone'), pc = document.querySelector('.fg-pcfit');
        const at = async (y) => { window.scrollTo({ top: y, behavior: 'instant' }); await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f))); const a = ph.getBoundingClientRect(), c = pc.getBoundingClientRect(), P = document.querySelector('.fg-panel').getBoundingClientRect(); return { k: a.width / ph.offsetWidth, cx: a.left + a.width / 2, bottom: a.bottom - P.top, op: +getComputedStyle(pc).opacity, right: c.right, pcW: c.width, pcBottom: c.bottom - P.top }; };
        const end = await at(yHold); let still = yFrom;
        for (; still > 0; still--) { const v = await at(still - 1); if (Object.keys(end).some((k) => Math.abs(v[k] - end[k]) >= (k === 'k' || k === 'op' ? 0.0002 : 0.02))) break; }
        const rows = []; for (const p of [0, 0.25, 0.5, 0.75, 0.9, 1]) rows.push({ p, ...(await at(Math.round(still * p))) });
        return { still, end, rows, shadow: getComputedStyle(pc, '::after').backgroundImage !== 'none' };
      }, [(R[h0].y + R[h1].y) / 2, R[h0].y + 20]);
      const E = en.end, Z = en.rows[0], T = en.rows.map((v) => ({ p: v.p, k: +v.k.toFixed(3), cx: +v.cx.toFixed(1), shrunk: +((Z.k - v.k) / (Z.k - E.k)).toFixed(3), moved: +((Z.cx - v.cx) / (Z.cx - E.cx)).toFixed(3), op: +v.op.toFixed(3), pcX: +(v.right - E.right).toFixed(1), pcLeft: +((v.right - E.right) / (Z.right - E.right)).toFixed(3), pcK: +(v.pcW / E.pcW).toFixed(3), pcY: +(v.pcBottom - E.pcBottom).toFixed(1) }));
      const [, , t50, t75, t90, t100] = T;
      check(`W24 ${label}幅（${w}×${h}）：入る区間の振り付け。スマホは半分の時点で縮みの 60% 以上・左移動の 50% 以上が済む。ノートPC は右から 100px 以上滑り込み、進み具合 0.75 で不透明度 0.85 以上・横移動の残り 25% 以下、下端は最終位置から 16px 以内。0.9 では2台ともまだ動いていて（残り 1〜10%）、1.0 で同時に最終の構図（ずれ 1px・倍率 0.01 以内）。行き過ぎて戻らない。ノートPC に接地影（#881）`,
        t50.shrunk >= 0.6 && t50.moved >= 0.5 && T[0].pcX >= 100 && t75.op >= 0.85 && t75.pcLeft <= 0.25 && T.every((v) => Math.abs(v.pcY) <= 16)
        && [1 - t90.moved, t90.pcLeft].every((v) => v >= 0.01 && v <= 0.1)
        && Math.abs(en.rows[5].cx - E.cx) <= 1 && Math.abs(t100.pcX) <= 1 && Math.abs(t100.pcY) <= 1 && Math.abs(t100.k - E.k) <= 0.01 && Math.abs(t100.pcK - 1) <= 0.01 && t100.op === 1
        && T.slice(1).every((v, i) => v.k <= T[i].k && v.moved >= T[i].moved && v.pcX <= T[i].pcX) && en.shadow, JSON.stringify({ still: en.still, rows: T }));
      /* #881 追加修正 W25：止まる区間のあと、もう一度止まる区間（横並びの構図）を実測から求める */
      let e0 = h1 + 1, e1 = h1 + 1;
      for (let i = h1 + 1; i < R.length; i++) { let j = i; while (j + 1 < R.length && diff('g', i, j + 1) < 0.5) j++; if (R[j].y - R[i].y > R[e1].y - R[e0].y) { e0 = i; e1 = j; } }
      const F = R[e1].g, H = hold[0].g, mids = R.slice(h1, e0 + 1), phC = (g) => g[0] + g[2] / 2, at90 = mids[Math.floor((mids.length - 1) * 0.9)].g;
      const left90 = [(phC(at90) - phC(F)) / (phC(H) - phC(F)), (at90[4] - F[4]) / (H[4] - F[4])]; /* スマホの左移動・ノートPC の移動の残り */
      const end = { phone: { x: +F[0].toFixed(1), y: +F[1].toFixed(1), w: +F[2].toFixed(1), pct: +(F[2] / w).toFixed(3) }, pc: { x: +F[3].toFixed(1), y: +F[4].toFixed(1), w: +F[5].toFixed(1), pct: +(F[5] / w).toFixed(3), center: +(F[3] + F[5] / 2).toFixed(1) }, holdPc: +H[5].toFixed(1), pull: [R[h1].y, R[e0].y], rest: [R[e0].y, R[e1].y], left90: left90.map((v) => +v.toFixed(3)) };
      check(`W25 ${label}幅（${w}×${h}）：止まったあと、貼り付いたまま横並びまで引く。スマホは画面の幅の 20〜30% で左端に、ノートPC は 75% 以上で止まる構図より大きく、中心は画面の中央から 10px 以内。スマホが隠すのはノートPC の幅の 25% 以下。引く間はパネルが画面に対して動かず、縮みは半分の時点で 60% 以上、2台は同時に着地し（9割の時点で残り 1〜10%）、横並びで画面の高さの 10% 以上止まってから次へ流れる（#881 追加修正）`,
        end.phone.pct >= 0.2 && end.phone.pct <= 0.3 && F[0] >= 16 && F[0] <= 32 && end.pc.pct >= 0.75 && F[5] > H[5] && Math.abs(end.pc.center - w / 2) <= 10 && (F[0] + F[2] - F[3]) / F[5] <= 0.25
        && mids.every((x) => Math.abs(x.g[6] - H[6]) < 0.5 && x.op === 1) && mids.slice(1).every((x, i) => x.g[2] <= mids[i].g[2] + 0.01 && x.g[5] >= mids[i].g[5] - 0.01)
        && (H[2] - mids[Math.round((mids.length - 1) / 2)].g[2]) / (H[2] - F[2]) >= 0.6 && left90.every((v) => v >= 0.01 && v <= 0.1) && R[e1].y - R[e0].y >= 0.1 * mo.vh && R[R.length - 1].g[6] < F[6] - 20, JSON.stringify(end));
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); for (const [nm, y] of [['start', 0], ['mid', R[h0].y / 2], ['hold', (R[h0].y + R[h1].y) / 2], ['pull', (R[h1].y + R[e0].y) / 2], ['end', R[e1].y], ['after', R[e1].y + 150]]) { await page.evaluate((v) => window.scrollTo({ top: v, behavior: 'instant' }), y); await page.waitForTimeout(350); await page.screenshot({ path: path.join(SHOTS, `prep-scroll-${nm}-${w}x${h}.png`) }); } }
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      }
      check(`W5b ${label}幅（${w}×${h}）：PC は ブラウザ窓（信号色の3つのボタン・アドレスバー）・カメラ・ヒンジ・本体を持ち、スマホは ステータス表示・Dynamic Island・側面のボタン（左右）を持つ`, dev.dots === 3 && dev.chrome && /prep\/jhn\/1-1-3/.test(dev.addr) && dev.base && dev.cam && dev.hinge && dev.status && dev.statusText === '9:41' && dev.island && dev.sideL && dev.sideR, JSON.stringify(dev));
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `prep-landing-${w}x${h}.png`), fullPage: true }); }
    }

    /* #733 W7：スマホ幅（375・390）で日本語の折り返しが不自然でない。折り返した段落・見出しに、1〜2文字だけの行（1語・助詞だけの孤立）が無い。横はみ出しも無い */
    for (const [w, h] of [[375, 812], [390, 844]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto(base + '/prep', { waitUntil: 'networkidle' });
      await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
      const lb = await page.evaluate(() => {
        const bad = [];
        const els = document.querySelectorAll('.fg-core, .fg-copy, .fg-cap, .fg-sec h2, .fg-sec h3, .fg-sec p, .fg-sec li, .fg-sec figcaption, .fg-faq .fg-q');
        for (const el of els) {
          const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); const lines = new Map(); let n;
          while ((n = tw.nextNode())) for (let i = 0; i < n.length; i++) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); const q = r.getClientRects()[0]; if (!q || !q.width) continue; const k = Math.round(q.top / 4); lines.set(k, (lines.get(k) || '') + n.data[i]); }
          const ls = [...lines.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1].trim());
          if (ls.length > 1) for (const l of ls) if (l.replace(/[、。．，・…]/g, '').length <= 2) bad.push(`${el.tagName}.${el.className}「${l}」← ${ls.join('/')}`);
        }
        return { bad, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      check(`W7 スマホ幅（${w}×${h}）：日本語の折り返しに1〜2文字だけの行が無く、横にはみ出さない（#733）`, lb.bad.length === 0 && lb.over <= 0, lb.bad.slice(0, 4).join(' ／ ') + ` over=${lb.over}`);
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `prep-landing-lines-${w}.png`), fullPage: true }); }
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

    /* #737：prefers-reduced-motion: reduce と JS 無しでは、最終形の両端末構図を静止表示（演出が無くても内容は欠けない） */
    for (const mode of ['reduce', 'nojs']) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: mode === 'reduce' ? 'reduce' : 'no-preference', javaScriptEnabled: mode !== 'nojs' });
      const sp = await ctx.newPage(); await sp.goto(base + '/prep', { waitUntil: 'networkidle' });
      const f = await sp.evaluate(() => { const ph = document.querySelector('.fg-phone').getBoundingClientRect(), pc = document.querySelector('.fg-pcfit').getBoundingClientRect(), pn = document.querySelector('.fg-panel'); return { op: getComputedStyle(document.querySelector('.fg-pcfit')).opacity, anim: pn.classList.contains('fg-anim'), ratio: +(ph.height / pc.height).toFixed(2), phLeftFront: ph.left < pc.left + pc.width * 0.4 && ph.right > pc.left, over: document.documentElement.scrollWidth - document.documentElement.clientWidth, minH: pn.getBoundingClientRect().height }; });
      check(`W11 ${mode === 'reduce' ? 'prefers-reduced-motion: reduce' : 'JavaScript 無効'}：演出は付かず、最終形（ノートPC が見え、スマホが左前方）を静止表示。横はみ出しなし`, f.op === '1' && !f.anim && f.phLeftFront && f.over <= 0 && f.minH <= 844 - 48, JSON.stringify(f));
      await ctx.close();
    }

    /* #753 W14：スクロール中はレイアウトを測らず、書き換えるのは transform と opacity だけ。影は拡大率に合わせて描き直される filter を使わない。
       アドレスバーの伸縮（タッチ端末の高さだけの resize）で、同じスクロール位置のスマホが飛ばない */
    for (const [vw, vh, taller, turned] of [[1024, 700, 781, [781, 1024]], [390, 750, 831, [831, 390]]]) {
      const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, isMobile: true, hasTouch: true });
      const sp = await ctx.newPage(); await sp.goto(base + '/prep', { waitUntil: 'networkidle' }); await sp.evaluate(() => document.fonts.ready); await sp.waitForTimeout(500);
      const r = await sp.evaluate(async () => {
        const panel = document.querySelector('.fg-panel');
        const rect = panel.getBoundingClientRect(), c = rect.top + window.scrollY + rect.height / 2, vh = window.innerHeight;
        const reads = [], writes = new Set(), undo = [];
        const spy = (obj, name) => { const d = Object.getOwnPropertyDescriptor(obj, name); if (!d) return; const n = { ...d }; const hit = () => reads.push(name); if (d.get) n.get = function () { hit(); return d.get.call(this); }; else n.value = function (...a) { hit(); return d.value.apply(this, a); }; Object.defineProperty(obj, name, n); undo.push(() => Object.defineProperty(obj, name, d)); };
        for (const k of ['offsetWidth', 'offsetHeight', 'offsetTop', 'offsetLeft']) spy(HTMLElement.prototype, k);
        for (const k of ['clientWidth', 'clientHeight', 'getBoundingClientRect']) spy(Element.prototype, k);
        spy(window, 'getComputedStyle'); spy(window, 'innerHeight');
        const before = new Map([...panel.querySelectorAll('*')].map((e) => [e, e.style.cssText]));
        const mo = new MutationObserver((ms) => { for (const m of ms) { const e = m.target, was = before.get(e) || ''; const tmp = document.createElement('i'); tmp.style.cssText = was; for (const p of new Set([...e.style, ...tmp.style])) if (e.style.getPropertyValue(p) !== tmp.style.getPropertyValue(p)) writes.add(p); } });
        mo.observe(panel, { subtree: true, attributes: true, attributeFilter: ['style'] });
        for (let i = 0; i <= 30; i++) { window.scrollTo({ top: window.innerWidth <= 760 ? 60 * i : c - (0.95 - 0.45 * i / 30) * vh, behavior: 'instant' }); await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f))); }
        mo.disconnect(); undo.forEach((f) => f());
        window.scrollTo({ top: window.innerWidth <= 760 ? 80 : c - 0.7 * vh, behavior: 'instant' }); await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
        return { reads: [...new Set(reads)], writes: [...writes].sort(), filter: getComputedStyle(document.querySelector('.fg-phone')).filter };
      });
      const tr = () => sp.evaluate(() => document.querySelector('.fg-phone').style.transform);
      if (vw <= 760) { /* #879：止まっている間にアドレスバーが縮んでも、貼り付いた位置は変わらない */
        const topAt = () => sp.evaluate(() => document.querySelector('.fg-phone').getBoundingClientRect().top);
        await sp.evaluate(() => window.scrollTo({ top: 700, behavior: 'instant' })); await sp.waitForTimeout(200); const p0 = await topAt();
        await sp.setViewportSize({ width: vw, height: taller }); await sp.waitForTimeout(300); const p1 = await topAt(), y1 = await sp.evaluate(() => window.scrollY);
        check(`W22 ${vw}×${vh}：止まっている間のアドレスバーの伸縮で、端末の位置が変わらない（#879）`, y1 === 700 && Math.abs(p0 - p1) < 0.5, JSON.stringify([p0, p1, y1]));
        await sp.setViewportSize({ width: vw, height: vh }); await sp.evaluate(() => window.scrollTo({ top: 80, behavior: 'instant' })); await sp.waitForTimeout(300);
      }
      const t0 = await tr(); await sp.setViewportSize({ width: vw, height: taller }); await sp.waitForTimeout(300); const t1 = await tr();
      await sp.setViewportSize({ width: turned[0], height: turned[1] }); await sp.waitForTimeout(300); const t2 = await tr();
      check(`W14 ${vw}×${vh}：スクロール中はレイアウト測定なし、書き換えは transform と opacity だけ。スマホ枠に filter なし（#753）`, r.reads.length === 0 && r.writes.join() === 'opacity,transform' && r.filter === 'none', JSON.stringify(r));
      check(`W15 ${vw}×${vh}：タッチ端末の高さだけの小さな resize（アドレスバーの伸縮）ではスマホが飛ばず、向きの変更では測り直す（#753）`, t0 === t1 && t2 !== t1, JSON.stringify([t0, t1, t2]));
      await ctx.close();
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
