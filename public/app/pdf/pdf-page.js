/**
 * pdf-page.js — /pdf の画面（キュー #438、Phase 1 試作・無料のみ）
 *
 * 生成方式：ブラウザ側生成。公開データ（JSON）を取得して冊子の HTML を組み（app/pdf/booklet-builder.js）、
 * 印刷用ビュー（プレビューの iframe）からブラウザの印刷で PDF にする。サーバー処理は持たない（静的ホスティングのまま）。
 *
 *   箇所 URL：bible_data の1章＋NTSDB の索引・割り当て・語義ファイル（範囲に出る見出し語の分）＋集計＋固有名詞の同定
 *   単語 URL：NTSDB の索引・語義ファイル1つ＋集計＋節の索引（booklet/nt-verses.json）＋代表例の節の章（#445）
 *   検索 URL：検索画面（/ja/search…）を同じオリジンの隠し iframe で開き、検索の確定後にヒット集合を取り出す
 *             （app/pdf/search-extract.js。検索の実装は写さない）。ヒットのある章の本文だけを読む。
 *             全文の語義の代表例（#445）のため、節の索引と代表例の節の章（ヒットの章と重なれば取得は1回）も読む。
 *
 * 直接入力（#440・#444）：ギリシャ語の単語・Strong 番号・文字で打った箇所・日本語の単語（app/pdf/pdf-request.js）。
 *   箇所は箇所 URL と同じ冊子。日本語の単語は逆引き辞書（igsd/reverse-ja.json）と語義ラベル（igsd/index.json）で見出し語を引き、
 *   1語なら単語 URL と同じ冊子、複数なら画面内の候補ボタンで選ばせる。
 *
 * 1日3ページの制限（#466・#474）：プレビュー（生成）は無制限。残量は「印刷・PDF に保存」の下の3分割バーに常時出し、打ち切りの瞬間だけ文A・文B（#477）。印刷（PDF 化）の時点で、印刷レイアウトのページ数（app/pdf/page-split.js）と
 *   その日の累計から、今日の残りのページ数までだけを印刷する。残りは、別の日にもう一度印刷すると続きから（app/pdf/pdf-quota.js）。ブラウザの localStorage だけで数える緩い実装。
 *   ライブラリは入れない。
 * 有料分（#634）：ログイン中で、アカウントにページ分のクレジット（残高）か使い放題があるときだけ、無料枠を使い切った先を有料分で印刷する
 *   （判断は app/pdf/pdf-quota.js の planPaid、引き落としはサーバーの pdf_credit_consume。1回の生成で引くのは10ページ分まで。印刷画面を出せなければ戻す）。
 *   未ログイン・残高0・残高を読めないときは従来どおり（無料枠だけ）。残高・パックの表示と購入の導線は #635。
 * アカウント基盤（#580）：登録は任意。ログイン状態の表示はヘッダー右端（アバター／「ログイン」。assets/js/account-badge.js の mountHeader）。保存先はアカウントに統一（#628。セレクトは廃止）。
 *   ログイン中だけ、印刷の操作ごとに生成履歴（日時・冊子の題・/pdf?url=…・ページ数）をアカウントへ記録する。
 *   PDF はブラウザの印刷で作るため、PDF 実体（ファイル）はこの画面では受け取れず保存しない（pdf_path は空）。1日3ページの制限は従来どおり端末内で数える。
 * 計測値は window.__pdfMetrics に置く（画面には出さない）。
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const B = window.BookletBuilder, R = window.PdfRequest, Q = window.PdfQuota, S = window.PdfPageSplit, U = window.PdfCreditUi;
  const SEARCH_TIMEOUT_MS = 180000;

  /* 取得（同じファイルは1回だけ）。計測用に件数・時間・転送量を数える */
  const cache = new Map();
  let M = null;
  function getJson(p) {
    if (!cache.has(p)) {
      cache.set(p, (async () => {
        const t = performance.now();
        const res = await fetch('/' + p);
        if (!res.ok) throw new Error(`データを読み込めませんでした（${p}：${res.status}）`);
        const text = await res.text();
        if (M) { M.files++; M.bytes += text.length; M.fetchMs += performance.now() - t; }
        return JSON.parse(text);
      })());
      cache.get(p).catch(() => cache.delete(p));
    }
    return cache.get(p);
  }

  /* 制限の保存先。localStorage が使えないときはこのページを開いている間だけ数える */
  const mem = (() => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; })();
  const store = () => { try { const t = '__pdf_q'; localStorage.setItem(t, '1'); localStorage.removeItem(t); return localStorage; } catch (_) { return mem; } };
  let bulkHtml = '', flowHtml = '';
  let cur = null; // いま表示しているプレビュー：{ out, info, key }（印刷時に制限を判断する）
  window.__pdfBulk = () => bulkHtml; // 検証用：一括生成の印刷用 HTML（#483 以降は明示的なページ組。分割の合計との照合）
  window.__pdfFlow = () => flowHtml; // 検証用：組版部品の出力そのもの（段組の HTML。Node の組版部品との照合）

  function setStatus(s) { $('pdf-status').textContent = s || ''; }
  function showError(e) {
    $('pdf-error-why').textContent = e.reason || String(e);
    $('pdf-error-guide').textContent = e.guide || '';
    $('pdf-error-guide').hidden = !e.guide;
    $('pdf-error').hidden = false;
    setStatus('');
  }
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  /* 検索画面を隠し iframe で開いて、ヒット集合を取り出す */
  function runSearch(framePath) {
    let savedLang = null, hadLang = false;
    try { savedLang = localStorage.getItem('app_lang'); hadLang = savedLang !== null; } catch (_) { /* 使えなくても続ける */ }
    const fr = document.createElement('iframe');
    fr.setAttribute('aria-hidden', 'true');
    fr.tabIndex = -1;
    fr.style.cssText = 'position:absolute;left:-10000px;top:0;width:1024px;height:768px;border:0;visibility:hidden';
    const cleanup = () => {
      fr.remove();
      /* 検索画面は /ja/… で開くと UI 言語（app_lang）を ja に書き換えるので、元に戻す */
      try { if (hadLang) localStorage.setItem('app_lang', savedLang); else localStorage.removeItem('app_lang'); } catch (_) { /* noop */ }
    };
    return new Promise((resolve, reject) => {
      const t0 = performance.now();
      let timer = null, readyAt = 0;
      const fin = (fn, v) => { clearTimeout(timer); cleanup(); fn(v); };
      fr.addEventListener('load', () => {
        let doc;
        try { doc = fr.contentDocument; } catch (_) { doc = null; }
        if (!doc) { fin(reject, new Error('検索画面を開けませんでした。')); return; }
        const sc = doc.createElement('script');
        sc.src = '/app/pdf/search-extract.js';
        sc.onerror = () => fin(reject, new Error('検索画面からヒットを取り出せませんでした。'));
        sc.onload = () => {
          const poll = () => {
            if (performance.now() - t0 > SEARCH_TIMEOUT_MS) { fin(reject, new Error('検索が時間内に終わりませんでした。時間をおいてもう一度お試しください。')); return; }
            let r;
            try { r = fr.contentWindow.__pdfSearchExtract(); } catch (e) { r = { ready: false }; }
            if (r && r.ready) {
              /* 逆引きタブの判定（非同期）を待ってから確定（scripts/search-hits-harness.cjs と同じ 1.5 秒） */
              if (r.kind === 'syntax') { fin(resolve, Object.assign(r, { ms: performance.now() - t0 })); return; }
              if (!readyAt) readyAt = performance.now();
              if (performance.now() - readyAt >= 1500) {
                let r2; try { r2 = fr.contentWindow.__pdfSearchExtract(); } catch (_) { r2 = r; }
                fin(resolve, Object.assign(r2 && r2.ready ? r2 : r, { ms: performance.now() - t0 }));
                return;
              }
            } else readyAt = 0;
            timer = setTimeout(poll, 500);
          };
          poll();
        };
        doc.body.appendChild(sc);
      }, { once: true });
      fr.src = framePath;
      document.body.appendChild(fr);
    });
  }

  /* 残量のバー（#477）：印刷したページ数だけマスを埋め、残りのページ数をラベルに出す。ページを開いたときも保存済みの状態を反映する */
  /* 試用モード（#480）：クエリ trial=family2026 で有効化し localStorage に保存。以後は上限なし（印刷は一括・数えない・続きを使わない） */
  let trial = false;
  /* #633：ログイン中で、アカウントに「印刷上限なし」の印があるとき。試用モードと同じ扱い（数えない・続きを使わない・常に全体を印刷）。
     印は非同期に読むので、読めるまで・読めなかったときは通常の枠。端末ローカルの試用（trial）とは別に持つ */
  let acctUnlimited = false;
  const noLimit = () => trial || acctUnlimited;
  /* #634：ログイン中のクレジット { balance, yen_paid, unlimited }。読めるまで・読めない・未ログインは null（有料分なし＝従来どおり）。
     引き落としの正はサーバー。ここは印刷の範囲を決める見込みにだけ使う */
  let acctCredit = null;
  let printing = false;
  function renderQuota() {
    if (noLimit()) {
      $('pdf-meter').hidden = true;
      $('pdf-quota-label').textContent = Q.TEXT_TRIAL;
      renderCredit();
      return;
    }
    $('pdf-meter').hidden = false;
    const used = Math.min(Q.DAILY_PAGES, Q.usedToday(store(), Q.today()));
    const left = Q.DAILY_PAGES - used;
    [...$('pdf-meter').children].forEach((c, i) => c.classList.toggle('on', i < used));
    const label = left > 0 ? Q.textLeft(left) : Q.TEXT_DONE;
    $('pdf-quota-label').textContent = label;
    $('pdf-meter').setAttribute('aria-label', label);
    renderCredit();
  }
  /* 打ち切りの文。buy を true にすると、続きを今日のうちに作る購入の導線（#635）も添える（使い放題・上限なしでは出さない） */
  function showCut(text, buy) {
    const e = $('pdf-limit'); e.textContent = text; e.hidden = false;
    if (buy) renderBuyHint(); else $('pdf-buy-hint').hidden = true;
  }
  function hideCut() { $('pdf-limit').hidden = true; $('pdf-buy-hint').hidden = true; }

  let busy = false;
  async function generate(input, pre) {
    if (busy) return;
    busy = true;
    $('pdf-go').disabled = true;
    $('pdf-error').hidden = true;
    $('pdf-result').hidden = true;
    $('pdf-choices').hidden = true;
    hideCut();
    M = { start: performance.now(), files: 0, bytes: 0, fetchMs: 0, searchMs: 0, buildMs: 0, renderMs: 0, totalMs: 0 };
    window.__pdfMetrics = null;
    try {
      setStatus('入力を確かめています…');
      const books = await getJson('books.json');
      let req = pre && pre.strongs ? { ok: true, kind: 'word', strongs: pre.strongs } : R.interpret(input, { originHost: location.hostname, ntBooks: books.NT, otBooks: books.OT || [], bookNames: bookNames() });
      if (!req.ok) { showError(req); return; }
      if (!pre) try { history.replaceState(null, '', '/pdf?url=' + encodeURIComponent(input)); } catch (_) { /* noop */ }

      /* 直接入力（#440）：単語・Strong 番号を見出し語に解決する。1つに定まれば単語 URL と同じ冊子、
         複数にまたがれば検索 URL と同じ冊子（該当語義のみ全文）、活用形の候補が複数なら画面内のボタンで選ばせる */
      /* 日本語の単語（#444）：逆引き辞書を主に、NTSDB の語義ラベルを補完として見出し語を引く。1語なら単語 URL と同じ冊子、複数なら候補ボタン */
      if (req.kind === 'direct-ja') {
        setStatus('見出し語を確かめています…');
        const [rev, igsdIndex0] = await Promise.all([getJson('assets/data/igsd/reverse-ja.json'), getJson('assets/data/igsd/index.json')]);
        const j = R.resolveJapanese(req, rev, igsdIndex0);
        if (!j.ok) { showError(j); return; }
        if (j.choices) {
          showChoices({
            why: `「${j.word}」に当たる見出し語が ${j.choices.length} 語あります。どの語をプレビューしますか。`,
            items: j.choices.map((c) => ({ label: c.lemma, lang: 'grc', note: `（${c.strong}）`, value: `${R.DISPLAY_HOST}/ja/word/${c.strong}/`, strong: c.strong })),
            multi: true, // #468：複数選んで1冊にできる（候補の出し方・並びは変えない）
          });
          return;
        }
        req = { ok: true, kind: 'word', strong: j.strong };
      }

      if (req.kind === 'direct-strong' || req.kind === 'direct-greek') {
        setStatus('見出し語を確かめています…');
        const dIndex = await getJson('assets/data/booklet/direct-index.json');
        let d = R.resolveDirect(req, dIndex);
        if (!d.ok) { showError(d); return; }
        if (d.formLookup) {
          setStatus('活用形として検索画面で引いています…（はじめは本文の読み込みに数十秒かかります）');
          const ts = performance.now();
          const r = await runSearch(d.framePath);
          M.searchMs += performance.now() - ts; // 活用形の引き当て分
          const a = R.afterFormLookup(r, req);
          if (!a.ok) { showError(a); return; }
          if (a.choices) {
            showChoices({
              why: `「${a.form}」は複数の見出し語の活用形です。どの語をプレビューしますか。`,
              items: a.choices.map((c) => ({ label: c.lemma, lang: 'grc', note: `（この形は${Number(c.n).toLocaleString('en-US')}件）`, value: c.lemma })),
            });
            return;
          }
          /* 候補が1つに定まる活用形（κλητοί → κλητός）：形の URL（/ja/search/<形>）と同じ冊子にする（#440 追加指示）。
             冒頭に「（形）は（見出し語）の形です」、用例で入力した形を太字。いま引いた検索がその URL の検索そのものなので、結果をそのまま使う。
             ただし見出し語が NTSDB に無い語（固有名詞など）は、単語・番号の直接入力と同じく理由と案内を出す */
          const again = R.interpret(a.lemma, {});
          const chk = again.ok && again.kind === 'direct-greek' ? R.resolveDirect(again, dIndex) : again;
          if (!chk.ok) { showError(chk); return; }
          if (chk.formLookup) { showError({ reason: `「${req.word}」の見出し語「${a.lemma}」は新約に見つかりませんでした。`, guide: '新約に出る単語を入れてください。' }); return; }
          d = Object.assign({}, d, { prefetched: r });
        }
        req = d.action === 'word' ? { ok: true, kind: 'word', strong: d.strong } : d;
      }

      setStatus('データを読み込んでいます…');
      const [igsdIndex, senseMap, stats, pn] = await Promise.all([
        getJson('assets/data/igsd/index.json'), getJson('assets/data/igsd/sense-map-gi.json'),
        getJson('assets/data/booklet/nt-stats.json'), getJson('assets/data/proper-nouns/identifications.json'),
      ]);
      const D = { books: books.NT, igsdIndex, senseMap, stats, properNouns: pn.entries, translit: window.Translit.of };
      const opts = { date: today(), printView: true, assetBase: '/' };

      if (req.kind === 'range') {
        opts.mode = 'range';
        opts.range = { book: req.book, ch: req.ch, v1: req.verse, v2: req.verse2 != null ? req.verse2 : req.verse };
        /* #482：本文ブロック（口語訳を主の行に、対応するギリシャ語を真下に）。口語訳・アラインメントが読めなければその分は静寂 */
        [D.chTokens, D.align, D.jaText] = await Promise.all([
          getJson(`bible_data/nt/${req.book}/${req.ch}.json`),
          getJson(`assets/data/alignment/JA1955/${req.book}/${req.ch}.json`).catch(() => null),
          getJson(`translations/JA1955/${req.book}/${req.ch}.json`).catch(() => null),
        ]);
        /* 文字で打った箇所（#444）：章に無い節は理由を出す（箇所 URL の扱いは変えない） */
        if (req.text && req.verse != null) {
          const last = D.chTokens.reduce((mx, t) => Math.max(mx, Number(t.verse) || 0), 0);
          const v = Math.max(req.verse, opts.range.v2);
          if (v > last) {
            const b = books.NT.find((x) => x.key === req.book);
            showError({ reason: `${b ? b.name : req.book} ${req.ch}章に ${v} 節はありません（${last} 節まで）。`, guide: '' });
            return;
          }
        }
      } else if (req.kind === 'word' && !req.strongs) {
        const e = igsdIndex.find((x) => x.strong === req.strong) || igsdIndex.find((x) => (x.strongs || []).includes(req.strong));
        if (!e) {
          showError({ reason: `${req.strong} は NTSDB に項目がない語です（固有名詞・冠詞・代名詞など）。単語の冊子は NTSDB の語義を全文で載せる形なので、作れません。`, guide: `検索の URL（例 moreskosh.com/ja/search/${req.strong}）なら、用例と、固有名詞は同定を載せた冊子を作れます。` });
          return;
        }
        opts.mode = 'word';
        opts.word = { strong: e.strong };
      } else if (req.kind === 'word' && req.strongs) {
        /* 複数語（#468）：選んだ語を Strong 番号順に並べた1冊（並べ替えは booklet-builder.js） */
        opts.mode = 'word';
        opts.word = { strongs: req.strongs };
      } else {
        setStatus('検索画面で検索しています…（はじめは本文の読み込みに数十秒かかります）');
        const ts = performance.now();
        const r = req.prefetched || await runSearch(req.framePath);
        M.searchMs += performance.now() - ts;
        const res = R.hitsFromSearch(r, req, { igsdIndex, senseMap, maxTokens: stats.maxChapterTokens, maxChapterRef: refJa(books, stats.maxChapterRef) });
        if (!res.ok) { showError(res); return; }
        opts.mode = 'hits';
        opts.hits = res.hits;
        setStatus('本文を読み込んでいます…');
        const need = new Map();
        for (const g of res.hits.gis) {
          const c = stats.chapters.find((x) => g >= x[2] && g <= x[3]);
          if (c) need.set(c[0] + ' ' + c[1], c);
        }
        const chs = [...need.values()].sort((a, b) => a[2] - b[2]);
        const arrs = await Promise.all(chs.map((c) => getJson(`bible_data/nt/${c[0]}/${c[1]}.json`)));
        D.tokens = arrs.flat();
        M.chapters = chs.length;
      }

      /* #488：判断が分かれる箇所の競合（箇所・単語の冊子のみ）。読めなければ何も出さない（静寂） */
      if (opts.mode === 'range' || opts.mode === 'word') D.divided = await getJson('assets/data/igsd/divided.json').catch(() => null);

      setStatus('冊子を組んでいます…');
      const tb = performance.now();
      const plan = B.plan(opts, D);
      const lemmas = await Promise.all(plan.needLemmas.map((s) => getJson(`assets/data/igsd/lemmas/${s}.json`)));
      const lm = new Map(plan.needLemmas.map((s, i) => [s, lemmas[i]]));
      D.lemma = (s) => lm.get(s);
      /* 代表例（#445）：単語・ヒットの冊子の全文の語義に付ける。節の索引から節を選び（規則は booklet-builder.js）、選んだ節の章の本文を読む。
         箇所中心形には付けない（取得も増やさない） */
      if (plan.EX) {
        D.verseIndex = await getJson('assets/data/booklet/nt-verses.json');
        const exChs = B.planExamples(plan, D);
        D.exTokens = (await Promise.all(exChs.map((c) => getJson(`bible_data/nt/${c[0]}/${c[1]}.json`)))).flat();
        /* #482：代表例に口語訳を添える（その章のアラインメント。読めない章は口語訳なし） */
        const exAl = await Promise.all(exChs.map((c) => getJson(`assets/data/alignment/JA1955/${c[0]}/${c[1]}.json`).catch(() => null)));
        D.exAlign = new Map(exChs.map((c, i) => [`${c[0]} ${c[1]}`, exAl[i]]));
        M.exChapters = exChs.length;
      }
      const out = B.render(plan, D);
      M.buildMs = performance.now() - tb;

      /* プレビュー（#474）：制限なしで一括生成の全体を表示する。1日3ページの制限は印刷の時点で判断する（printBooklet）。
         ページ数は、印刷時に今日の分を切り出すために測っておく */
      setStatus('ページ数を測っています…');
      const tq = performance.now();
      const info = await S.measure(out.html);
      /* #483：印刷・プレビューは明示的なページ組（段組を使わない）。作れなかったときは従来の段組の HTML */
      const html = info.paged || out.html;
      bulkHtml = html;
      flowHtml = out.html;
      cur = { out, info, html, key: Q.keyOf(out.title, out.stats) };
      M.splitMs = performance.now() - tq;
      M.paged = !!info.paged; M.pagedWhy = info.pagedWhy || '';

      const tr = performance.now();
      await showPreview({ html, title: out.title });
      renderCredit(); // #635：生成前の見込み（無料枠＋有料分）を、できた冊子に合わせて出す
      M.renderMs = performance.now() - tr;
      M.totalMs = performance.now() - M.start;
      M.kind = req.kind; M.headwords = out.stats.headwords; M.tokens = out.stats.tokens; M.htmlBytes = out.html.length;
      M.bulkPages = info.pages;
      window.__pdfMetrics = Object.assign({}, M);
      $('pdf-summary').textContent = `${out.rangeJa}　収録見出し語 ${out.stats.headwords.toLocaleString('en-US')}　全${info.pages}ページ`;
      setStatus('');
      setStatus('');
    } catch (e) {
      showError({ reason: e && e.name === 'BookletError' ? '冊子を組めませんでした（データの不整合）。' : (e && e.message) || String(e), guide: e && e.name === 'BookletError' ? String(e.message) : '' });
    } finally {
      busy = false;
      $('pdf-go').disabled = false;
    }
  }
  const refJa = (books, ref) => { const m = /^(\S+)\s+(\d+)$/.exec(ref || ''); const b = m && books.NT.find((x) => x.key === m[1]); return b ? `${b.name} ${m[2]}章` : ref; };

  /* 書名の別名（#444）：画面の書名データ（app/state/book-data.js の SB_BOOKS の正式名・BOOK_SHORT の略称）。読み込まれていなければ books.json だけで引く */
  function bookNames() {
    try {
      if (typeof SB_BOOKS === 'undefined') return [];
      const short = typeof BOOK_SHORT === 'undefined' ? {} : BOOK_SHORT;
      return [...SB_BOOKS.nt, ...SB_BOOKS.ot].map((b) => ({ key: b.key, names: [b.name, short[b.key]].filter(Boolean) }));
    } catch (_) { return []; }
  }

  /* 候補が複数のとき：候補を画面内のボタンで出し、選ぶとその入力で生成に進む（別ページへは送らない）。
     活用形（#440）：候補と件数は検索画面の候補提示（_resolveFormToLemma）と同じもの。選ぶとその見出し語で生成。
     日本語の単語（#444）：逆引き辞書・語義ラベルで当たった見出し語。選ぶとその単語 URL で生成（単語 URL と同じ冊子） */
  function showChoices(a) {
    const box = $('pdf-choices-list');
    box.textContent = '';
    $('pdf-choices-why').textContent = a.why;
    const chosen = new Set();
    const chips = [];
    let go = null, all = null;
    const sync = () => {
      chips.forEach(({ b, c }) => b.setAttribute('aria-pressed', chosen.has(c.strong) ? 'true' : 'false'));
      if (!go) return;
      go.hidden = chosen.size < 1;
      go.textContent = `選んだ ${chosen.size} 語をプレビュー`;
      all.textContent = chosen.size === a.items.length ? 'すべて解除' : 'すべて選択';
    };
    for (const c of a.items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pdf-btn sub pdf-choice';
      if (c.lang) b.lang = c.lang;
      b.textContent = c.label;
      const n = document.createElement('span');
      n.className = 'n';
      n.textContent = c.note;
      b.appendChild(n);
      if (a.multi) {
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', () => { if (chosen.has(c.strong)) chosen.delete(c.strong); else chosen.add(c.strong); sync(); });
        chips.push({ b, c });
      } else {
        b.addEventListener('click', () => { $('pdf-url').value = c.value; generate(c.value); });
      }
      box.appendChild(b);
    }
    const bar = $('pdf-choices-bar');
    bar.textContent = '';
    bar.hidden = !a.multi;
    if (a.multi) {
      all = document.createElement('button');
      all.type = 'button';
      all.className = 'pdf-btn sub';
      all.addEventListener('click', () => {
        if (chosen.size === a.items.length) chosen.clear(); else a.items.forEach((c) => chosen.add(c.strong));
        sync();
      });
      go = document.createElement('button');
      go.type = 'button';
      go.className = 'pdf-btn';
      go.addEventListener('click', () => {
        const picked = a.items.filter((c) => chosen.has(c.strong));
        if (!picked.length) return;
        /* 1語だけなら従来の単語冊子と同じ（単語 URL で生成） */
        if (picked.length === 1) { $('pdf-url').value = picked[0].value; generate(picked[0].value); return; }
        generate($('pdf-url').value, { strongs: picked.map((c) => c.strong) });
      });
      bar.append(all, go);
      sync();
    }
    $('pdf-choices').hidden = false;
    setStatus('');
  }

  let currentTitle = '';
  let currentHtml = '';
  function showPreview(out) {
    const fr = $('pdf-preview');
    currentTitle = out.title;
    currentHtml = out.html;
    return new Promise((resolve) => {
      fr.addEventListener('load', async () => {
        try { await fr.contentDocument.fonts.ready; } catch (_) { /* noop */ }
        $('pdf-result').hidden = false;
        resolve();
      }, { once: true });
      fr.srcdoc = out.html;
    });
  }

  /* Firefox は srcdoc の iframe の print() で親ページ（ツール画面）全体を印刷してしまう（キュー #460）。
     Firefox だけ、冊子だけを載せた別ウィンドウで印刷する。冊子の HTML・組版は変えない。
     iOS 版 Firefox の UA は「FxiOS/」なので判定に含める（#461）。
     Safari・Chrome は従来どおり iframe の print()。ウィンドウを開けない（ポップアップ遮断）ときも従来の経路に戻る */
  const isFirefox = /\b(?:Firefox|FxiOS)\//.test(navigator.userAgent || '') && !/\bSeamonkey\//.test(navigator.userAgent || '');
  /* iPhone / iPad / iPod（iOS の WebKit。FxiOS 等も同じ WebKit）：iframe の print() だと段組（column-count）が落ちて1段組になる（#481、WebKit Bug 122214）。
     Firefox と同じ別ウィンドウ印刷の経路を使う。iPadOS は UA が Macintosh なのでタッチ点数で拾う */
  const ua = navigator.userAgent || '';
  const isIOS = /\b(?:iPhone|iPad|iPod)\b/.test(ua) || (/\bMacintosh\b/.test(ua) && navigator.maxTouchPoints > 1);
  const useWindowPrint = isFirefox || isIOS;
  /* #484：iOS では、枠1つ（.pg）が紙1枚に収まるよう、印刷用ドキュメントの @page・文書の幅・枠の上の余白を iOS 向けにする（page-split.js の forIOSPrint）。
     枠の中の組版・ページ数は変えない。iOS 以外（Chromium・Firefox）は従来の HTML のまま */
  const forPrint = (html) => (isIOS ? S.forIOSPrint(html) : html);
  /* #485：iOS の別ウィンドウ印刷の文書には、印刷後にタブを閉じる案内（画面表示だけ・閉じるボタン付き）と afterprint での自動クローズを足す。Firefox は従来のまま */
  const forWindow = (html, auto) => (isIOS ? S.withCloseNote(S.forIOSPrint(html), auto) : html);
  /* #630：html を渡すとその HTML を、省略すると現在のプレビュー（currentHtml）を載せる。pre は、タップの直後に先に開いておいた空のウィンドウ。
     onFail は、印刷画面を出せなかったとき（print() の例外）に呼ぶ。枠を戻すために使う */
  function printInWindow(html, pre, onFail) {
    const src = html || currentHtml;
    const w = pre || (src ? window.open('', '_blank') : null);
    /* #631：iOS の部分印刷（先に開いたウィンドウ）は、印刷用ドキュメント自身が print() を呼ぶ。親側は呼ばず、失敗の知らせだけ受ける */
    const selfPrint = !!(pre && isIOS);
    if (!src || !w) { if (w) { try { w.close(); } catch (_) { /* noop */ } } return false; }
    try {
      w.document.open();
      w.document.write(forWindow(src, selfPrint));
      w.document.close();
    } catch (_) { try { w.close(); } catch (__) { /* noop */ } return false; }
    if (selfPrint) {
      if (onFail) window.addEventListener('message', (ev) => { if (ev.source === w && ev.data && ev.data.pdfPrintFailed) onFail(); }, { once: false });
      return true;
    }
    const go = async () => {
      /* フォントの読み込みが終わらないと print() まで進めないので、待つのは最長1.5秒（#630） */
      try { await Promise.race([w.document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]); } catch (_) { /* noop */ }
      try {
        w.addEventListener('afterprint', () => { try { w.close(); } catch (_) { /* noop */ } }, { once: true });
        w.focus();
        w.print();
      } catch (_) { try { w.close(); } catch (__) { /* noop */ } if (onFail) onFail(); }
    };
    if (w.document.readyState === 'complete') go(); else w.addEventListener('load', go, { once: true });
    return true;
  }

  /* 今日の分だけを印刷するとき（プレビューとは別の HTML）：Firefox は別ウィンドウ、他は隠し iframe で印刷する */
  function printHtml(html, title, pre, onFail) {
    if (useWindowPrint && printInWindow(html, pre, onFail)) return;
    printInIframe(html, title, onFail);
  }

  /* 隠し iframe での印刷（今日の分だけの印刷、iOS で別ウィンドウを開けないとき） */
  function printInIframe(html, title, onFail) {
    const fr = document.createElement('iframe');
    fr.setAttribute('aria-hidden', 'true');
    fr.tabIndex = -1;
    fr.style.cssText = 'position:absolute;left:-10000px;top:0;width:1024px;height:768px;border:0;visibility:hidden';
    const old = document.title;
    const done = () => { document.title = old; fr.remove(); };
    fr.addEventListener('load', async () => {
      const w = fr.contentWindow;
      try { await fr.contentDocument.fonts.ready; } catch (_) { /* noop */ }
      document.title = title || old;
      w.addEventListener('afterprint', done, { once: true });
      try { w.focus(); w.print(); } catch (_) { done(); if (onFail) onFail(); return; }
      setTimeout(done, 60000);
    }, { once: true });
    fr.srcdoc = forPrint(html);
    document.body.appendChild(fr);
  }

  /* 1日3ページの制限（#466・#474）：印刷（PDF 化）の操作をした時点で、その日の累計ページ数と今回の冊子のページ数で判定する。
     上限を超えるときは今日の分（上限まで）だけを印刷し、残りは翌日に回す（続き方式）。印刷のたびに数える */
  /* #632：ホーム画面に追加したウェブアプリ（standalone）では iOS の仕様で印刷シートが出ない。印刷の処理に入らず、枠・続きに触れず、案内だけを出す。
     iOS Safari の navigator.standalone と display-mode: standalone の両方を見る。通常のブラウザでは常に false */
  const isStandalone = () => {
    try { if (navigator.standalone === true) return true; } catch (_) { /* noop */ }
    try { return !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches); } catch (_) { return false; }
  };
  function printBooklet() {
    if (!cur) return;
    if (isStandalone()) { showCut(Q.TEXT_STANDALONE); return; }
    const st = store(), day = Q.today();
    if (noLimit()) { // 試用（#480）・アカウントの印（#633）：分割せず・数えず・続きを読み書きせず、常に全体を印刷する。使い切りの保存状態でも印刷できる
      hideCut();
      window.__pdfPrint = { trial: !!trial, unlimited: noLimit(),  from: 1, to: cur.info.pages, pages: cur.info.pages, final: true, whole: true, html: cur.html };
      recordHistory(cur.info.pages, cur.html);
      printWhole();
      return;
    }
    if (printing) return;
    /* #634：クレジット（残高・使い放題）があり、無料枠だけでは最後まで印刷できないときは有料分の経路へ。それ以外は従来どおり */
    if (acctCredit && window.Account && window.Account.pdfCredits) {
      const plan = Q.planPaid(cur.info, Q.progressOf(st, cur.key), Q.usedToday(st, day), Q.DAILY_PAGES, acctCredit);
      if (plan.paid > 0 || plan.unlimited) { printPaid(plan, st, day); return; }
    }
    const dec = Q.decide(cur.info, Q.progressOf(st, cur.key), Q.usedToday(st, day), Q.DAILY_PAGES);
    hideCut();
    if (dec.kind === 'limit') {
      /* 文A：この冊子に続き（未印刷分）が残っている／文B：この冊子はまだ1ページも印刷しておらず、押した時点で残量が0 */
      const prog = Q.progressOf(st, cur.key);
      const hasRest = !!(prog && prog.sig === cur.info.sig && Number.isInteger(prog.leaf) && prog.leaf > 0 && prog.leaf < cur.info.leaves.length);
      showCut(hasRest ? Q.TEXT_CUT_A : Q.TEXT_CUT_B, true);
      renderQuota();
      return;
    }
    const partial = !dec.whole;
    /* #630：iOS・Firefox の別ウィンドウ印刷は、タップ直後に（組版・保存などの処理より前に）ウィンドウを開く。あとで開くと、iOS のポップアップ判定に外れうる */
    const pre = partial && useWindowPrint ? window.open('', '_blank') : null;
    const prevProg = Q.progressOf(st, cur.key);
    const range = dec.from === dec.to ? `${dec.from}` : `${dec.from}〜${dec.to}`;
    const html = partial ? S.build(cur.html, dec, `全体 ${range} / ${cur.info.pages}ページ　`) : cur.html;
    Q.addUsed(st, day, dec.pages);
    Q.setProgress(st, cur.key, dec.final ? null : { leaf: dec.next.leaf, page: dec.next.page, sig: cur.info.sig, total: cur.info.pages });
    renderQuota();
    if (!dec.final && Q.usedToday(st, day) >= Q.DAILY_PAGES) showCut(Q.TEXT_CUT_A, true);
    window.__pdfPrint = { from: dec.from, to: dec.to, pages: dec.pages, final: dec.final, whole: dec.whole, clean: dec.clean, resumed: dec.resumed, i0: dec.i0, i1: dec.i1, leaves: cur.info.leaves.length, overrun: !!dec.overrun, html };
    recordHistory(dec.pages, html);
    if (partial) {
      /* 印刷画面を出せなかったときは、数えた枠と続きの位置を元に戻す（#630：枠だけ消費される状態を作らない） */
      const undo = () => {
        Q.addUsed(st, day, -dec.pages);
        Q.setProgress(st, cur.key, prevProg ? { leaf: prevProg.leaf, page: prevProg.page, sig: prevProg.sig, total: prevProg.total } : null);
        window.__pdfPrint = null;
        renderQuota();
        showCut('印刷画面を開けませんでした。今日の枠は減っていません。もう一度お試しください。');
      };
      printHtml(html, currentTitle, pre, undo);
      return;
    }
    printWhole();
  }

  /* 有料分の印刷（#634）：無料枠を先に使い、残りを有料分で。サーバーで引けた数が見込みより少なければ、その数で範囲を決め直す。
     iOS・Firefox の別ウィンドウ印刷は、タップ直後（サーバーへの問い合わせより前）にウィンドウを開いておく（#630 と同じ理由）。
     印刷画面を出せなかったとき（#630・#631 の判定と同じ：print() の例外・失敗の知らせ）は、無料枠・続きの位置・引いた有料分を戻す */
  const newGenerationId = () => {
    try { if (crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (_) { /* noop */ }
    const b = new Uint8Array(16); crypto.getRandomValues(b); b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  };
  async function printPaid(plan0, st, day) {
    printing = true;
    hideCut();
    const A = window.Account.pdfCredits;
    const pre = useWindowPrint ? window.open('', '_blank') : null;
    const closePre = () => { if (pre) { try { pre.close(); } catch (_) { /* noop */ } } };
    const gen = newGenerationId();
    const prog = Q.progressOf(st, cur.key);
    const used = Q.usedToday(st, day);
    let plan = plan0, r = null;
    try {
      const want = plan0.unlimited ? Math.min(plan0.need, Q.MAX_PAID_PER_GEN) : plan0.paid;
      try { r = await A.consume(gen, want); } catch (_) { r = null; }
      if (r) acctCredit = Object.assign({}, acctCredit, { balance: r.balance, unlimited: r.unlimited });
      /* サーバーでは使い放題だった（見込みは残高で決めていた）：使い放題として決め直す（引いていない） */
      if (r && r.unlimited && !plan0.unlimited) plan = Q.planPaid(cur.info, prog, used, Q.DAILY_PAGES, { balance: 0, unlimited: true });
      if (!(r && r.unlimited) && !(r && !plan0.unlimited && r.granted >= plan0.paid)) {
        /* 引けた数（通信の失敗は 0）を残高として決め直す。決め直した有料分が引けた数より少なければ、差を戻す */
        const got = r ? r.granted : 0;
        plan = Q.planPaid(cur.info, prog, used, Q.DAILY_PAGES, { balance: got, unlimited: false });
        if (got > plan.paid) A.restore(gen, got - plan.paid).then((x) => { acctCredit = Object.assign({}, acctCredit, { balance: x.balance }); }).catch(() => { /* noop */ });
        if (plan.dec.kind === 'limit') {
          closePre();
          const hasRest = !!(prog && prog.sig === cur.info.sig && Number.isInteger(prog.leaf) && prog.leaf > 0 && prog.leaf < cur.info.leaves.length);
          showCut(hasRest ? Q.TEXT_CUT_A : Q.TEXT_CUT_B, true);
          renderQuota();
          return;
        }
      }
      const dec = plan.dec;
      const paid = r && r.unlimited ? 0 : plan.paid;
      const free = plan.paid > 0 || plan.unlimited ? plan.free : dec.pages;
      const partial = !dec.whole;
      const range = dec.from === dec.to ? `${dec.from}` : `${dec.from}〜${dec.to}`;
      const html = partial ? S.build(cur.html, dec, `全体 ${range} / ${cur.info.pages}ページ　`) : cur.html;
      Q.addUsed(st, day, free);
      Q.setProgress(st, cur.key, dec.final ? null : { leaf: dec.next.leaf, page: dec.next.page, sig: cur.info.sig, total: cur.info.pages });
      renderQuota();
      if (!dec.final) showCut(Q.TEXT_CUT_A, true);
      window.__pdfPrint = { from: dec.from, to: dec.to, pages: dec.pages, final: dec.final, whole: dec.whole, clean: dec.clean, resumed: dec.resumed, i0: dec.i0, i1: dec.i1, leaves: cur.info.leaves.length, overrun: !!dec.overrun, html,
        free, paid, generationId: gen, unlimitedPaid: !!(r && r.unlimited) };
      recordHistory(dec.pages, html);
      const undo = () => {
        Q.addUsed(st, day, -free);
        Q.setProgress(st, cur.key, prog ? { leaf: prog.leaf, page: prog.page, sig: prog.sig, total: prog.total } : null);
        if (paid > 0) A.restore(gen).then((x) => { acctCredit = Object.assign({}, acctCredit, { balance: x.balance }); }).catch(() => { /* noop */ });
        window.__pdfPrint = null;
        renderQuota();
        showCut('印刷画面を開けませんでした。今日の枠は減っていません。もう一度お試しください。');
      };
      if (pre || !dec.whole) printHtml(html, currentTitle, pre, undo);
      else printWhole();
    } finally {
      printing = false;
    }
  }

  /* アカウント基盤（#580）・保存と再ダウンロード（#591）：ログイン中で保存先が「アカウント」（/pdf の既定）のときだけ、印刷した冊子の
     印刷用 HTML と生成履歴をアカウントへ保存する。未ログイン・保存先が「この端末」・失敗時は何もしない（印刷は止めない）。
     保存するのは実際に印刷した HTML（今日の分だけを印刷したときはその分）。再ダウンロード（下の openSaved）は生成ではないので、ここを通らない */
  function recordHistory(pages, html) {
    if (!window.Account) return;
    const entry = { target_label: currentTitle || document.title, target_url: location.pathname + location.search, pages };
    window.Account.pdfHistory.recordIfEnabled(entry, html).then((row) => { if (row) refreshSaved(); }).catch(() => { /* 記録できなくても印刷は続ける */ });
  }

  /* ───────── 保存した冊子（#591）：ログイン中だけ。「開いて印刷」で保存した HTML を取り出し、今の印刷の経路（printHtml）で印刷する ─────────
     取り出して印刷するだけで、新しい保存も履歴も作らず、1日3ページの枠（pdf_quota_v1・続き）にも触れない。枠の消費は生成の印刷（printBooklet）の時だけ */
  const savedBox = $('pdf-saved');
  let savedRows = [];
  const setSavedMsg = (t) => { const m = $('pdf-saved-msg'); if (m) { m.textContent = t || ''; m.hidden = !t; } };
  function renderSaved() {
    const A = window.Account;
    if (!A || !savedBox) return;
    const st = A.user();
    const ul = $('pdf-saved-list');
    ul.textContent = '';
    /* #628：保存先はアカウントに統一。未ログインでは保存せず、ログインすると保存できる旨の案内を出す（印刷・無料枠は従来どおり） */
    if (!st) {
      savedBox.hidden = false;
      $('pdf-saved-empty').hidden = false;
      $('pdf-saved-empty').textContent = 'ログインすると、印刷した冊子をアカウントに保存して、あとで開き直せます。ログインしなくても印刷できます（この場合、冊子は保存されません）。';
      return;
    }
    savedBox.hidden = false;
    const rows = savedRows.filter((r) => A.pdfHistory.isBooklet(r));
    $('pdf-saved-empty').hidden = rows.length > 0;
    $('pdf-saved-empty').textContent = 'まだありません。冊子を印刷すると、ここに保存されます。';
    for (const r of rows) {
      const li = document.createElement('li');
      const label = document.createElement('span');
      label.className = 'lab';
      const when = new Date(r.created_at).toLocaleString('ja-JP');
      label.textContent = `${r.target_label}${r.pages ? `（${r.pages}ページ）` : ''}`;
      const t = document.createElement('time');
      t.dateTime = r.created_at;
      t.textContent = when;
      const open = document.createElement('button');
      open.type = 'button'; open.className = 'pdf-btn sub'; open.dataset.saved = 'open'; open.textContent = '開いて印刷';
      open.addEventListener('click', () => openSaved(r, open));
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'pdf-btn sub'; del.dataset.saved = 'delete'; del.textContent = '削除';
      del.addEventListener('click', () => deleteSaved(r, del));
      li.append(label, t, open, del);
      ul.appendChild(li);
    }
  }
  async function refreshSaved() {
    const A = window.Account;
    if (!A || !A.user()) { savedRows = []; renderSaved(); return; }
    try { savedRows = await A.pdfHistory.list(); } catch (_) { return; }  /* 読めなければ今の表示のまま（静寂） */
    renderSaved();
  }
  async function openSaved(row, btn) {
    if (isStandalone()) { setSavedMsg(Q.TEXT_STANDALONE); return; } /* #632：枠に触れない経路だが、同じ制限を受ける */
    btn.disabled = true;
    setSavedMsg('保存した冊子を開いています…');
    try {
      const html = await window.Account.pdfHistory.openBooklet(row);
      window.__pdfReprint = { id: row.id, bytes: html.length, html };
      printHtml(html, row.target_label);
      setSavedMsg('');
    } catch (_) {
      setSavedMsg('保存した冊子を開けませんでした。接続を確かめて、もう一度お試しください。');
    }
    btn.disabled = false;
  }
  async function deleteSaved(row, btn) {
    if (!window.confirm(`「${row.target_label}」の保存した冊子を、アカウントから削除します。`)) return;
    btn.disabled = true;
    try { await window.Account.pdfHistory.remove(row); setSavedMsg(''); await refreshSaved(); } catch (_) { setSavedMsg('削除できませんでした。接続を確かめて、もう一度お試しください。'); btn.disabled = false; }
  }
  if (window.Account && savedBox) { window.Account.onChange(() => refreshSaved()); window.Account.init(); }
  /* #633：ログイン状態が変わるたびに印を読み直す（ログアウト・別アカウントでは外れる）。読めなければ通常の枠 */
  if (window.Account && window.Account.pdfUnlimited) {
    let seq = 0;
    window.Account.onChange(async (st) => {
      const n = ++seq;
      const v = st && st.user ? await window.Account.pdfUnlimited.has() : false;
      if (n !== seq || v === acctUnlimited) return;
      acctUnlimited = v;
      renderQuota();
    });
  }

  /* #634：ログイン状態が変わるたびにクレジットを読み直す（ログアウト・別アカウントでは null）。読めなければ null＝従来どおり */
  if (window.Account && window.Account.pdfCredits) {
    let seq = 0;
    window.Account.onChange(async (st) => {
      const n = ++seq;
      const v = st && st.user ? await window.Account.pdfCredits.status() : null;
      if (n !== seq) return;
      acctCredit = v;
      renderCredit();
      settlePending();
    });
  }

  /* ───────── 残高・購入の表示（#635） ─────────
     表示だけ。割り振りの判断は Q.planPaid、引き落としはサーバー（#634）。購入は Account.pdfCredits.checkout（Stripe の都度払い）。
     購入の前に、その時点の累計払い額を端末に控え（PENDING_KEY）、戻ってきたら残高が増えたかで「反映中」か「反映済み」かを出す。再読み込みしても続きを確かめる */
  const PENDING_KEY = 'pdf_credit_pending_v1';
  const loggedIn = () => !!(window.Account && window.Account.user && window.Account.user());
  const loginHref = () => '/account?return=' + encodeURIComponent(location.pathname + location.search);
  const readPending = () => { try { const p = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); return p && Date.now() - p.ts < 864e5 ? p : null; } catch (_) { return null; } };
  const writePending = (p) => { try { if (p) localStorage.setItem(PENDING_KEY, JSON.stringify(p)); else localStorage.removeItem(PENDING_KEY); } catch (_) { /* 使えなくても続ける */ } };
  function creditMsg(t) { const e = $('pdf-credit-msg'); e.textContent = t || ''; e.hidden = !t; }
  function buyMsg(t) { const e = $('pdf-buy-msg'); e.textContent = t || ''; e.hidden = !t; }

  function renderCredit() {
    if (!U) return;
    const user = loggedIn();
    const unl = !!(user && acctCredit && acctCredit.unlimited);
    /* 残高（ログイン中で読めたときだけ） */
    const bt = user ? U.balanceText(acctCredit) : null;
    $('pdf-balance').textContent = bt || '';
    $('pdf-balance').hidden = !bt;
    /* 生成前の見込み：無料枠だけでは最後まで印刷できず、有料分を使う（または使い放題）ときだけ */
    let pt = null;
    if (user && acctCredit && cur && !noLimit() && window.Account && window.Account.pdfCredits) {
      const st = store();
      pt = U.planText(Q.planPaid(cur.info, Q.progressOf(st, cur.key), Q.usedToday(st, Q.today()), Q.DAILY_PAGES, acctCredit));
    }
    $('pdf-plan').textContent = pt || '';
    $('pdf-plan').hidden = !pt;
    /* パック一覧：使い放題なら購入の導線を隠す。未ログインは「ログインして購入」 */
    $('pdf-packs').hidden = unl;
    $('pdf-buy-unlimited').hidden = !unl;
    document.querySelectorAll('[data-buy]').forEach((b) => { b.textContent = user ? '購入する' : 'ログインして購入'; });
    if (!$('pdf-buy-hint').hidden) renderBuyHint();
  }
  function renderBuyHint() {
    const h = $('pdf-buy-hint');
    if (!U || !U.showBuy({ unlimited: !!(acctCredit && acctCredit.unlimited), noLimit: noLimit() })) { h.hidden = true; return; }
    const user = loggedIn();
    $('pdf-buy-hint-text').textContent = U.BUY_LEAD + (user ? '' : U.BUY_NEED_LOGIN);
    const go = $('pdf-buy-hint-go');
    go.textContent = user ? 'ページ分を購入する' : 'ログインして購入';
    go.setAttribute('href', user ? '#pdf-buy' : loginHref());
    h.hidden = false;
  }
  $('pdf-buy-hint-go').addEventListener('click', (ev) => {
    if (!loggedIn()) return; // 未ログインは /account へのリンクのまま
    ev.preventDefault();
    const sec = $('pdf-buy');
    try { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) { sec.scrollIntoView(); }
    const first = sec.querySelector('[data-buy]'); if (first) first.focus({ preventScroll: true });
  });
  document.querySelectorAll('[data-buy]').forEach((b) => b.addEventListener('click', () => buy(b.dataset.buy, b)));
  async function buy(pack, btn) {
    if (!loggedIn()) { location.href = loginHref(); return; }
    const A = window.Account.pdfCredits;
    if (!A) return;
    buyMsg('');
    btn.disabled = true;
    try {
      const st = await A.status();
      writePending({ ts: Date.now(), pack, yen_paid: st ? st.yen_paid : 0, balance: st ? st.balance : 0, unlimited: !!(st && st.unlimited) });
      await A.checkout(pack); // Stripe の画面へ移る（戻りは今の /pdf?url=… ＋ credit=success|cancel）
    } catch (e) {
      writePending(null);
      buyMsg(U.errText(e));
      btn.disabled = false;
    }
  }
  /* 購入から戻った直後の表示（credit=success|cancel）。クエリは外す（url= など他の条件は残す＝元の冊子に戻れる） */
  (function takeReturn() {
    const q = new URLSearchParams(location.search);
    const r = q.get('credit');
    if (!r) return;
    q.delete('credit');
    try { history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q.toString() : '')); } catch (_) { /* noop */ }
    if (r === 'cancel') { writePending(null); creditMsg(U.TEXT_CANCEL); return; }
    if (r === 'success') { if (!readPending()) writePending({ ts: Date.now() }); creditMsg(U.TEXT_PENDING); }
  })();
  /* 購入の反映を確かめる：最長30秒（3秒おき）。反映されなければ「少し時間がかかっています」を出して、控えは残す（再読み込みで続きを確かめる） */
  let settling = false;
  async function settlePending() {
    const pend = readPending();
    if (!pend || settling || !loggedIn() || !window.Account.pdfCredits) return;
    settling = true;
    try {
      creditMsg(U.TEXT_PENDING);
      for (let i = 0; i < 10; i++) {
        const v = i === 0 ? acctCredit : await window.Account.pdfCredits.status();
        if (U.reflected(pend, v)) { acctCredit = v; writePending(null); renderCredit(); creditMsg(U.textReflected(v)); return; }
        await new Promise((r) => setTimeout(r, 3000));
      }
      creditMsg(U.TEXT_PENDING_LATE);
    } finally { settling = false; }
  }

  /* 冊子全体の印刷（プレビューの iframe／Firefox は別ウィンドウ）。通常は一括で収まるときの経路、試用モードは常にこちら */
  function printWhole() {
    if (useWindowPrint && printInWindow()) return;
    /* #484：iOS で別ウィンドウを開けないときは、プレビューではなく iOS 向けの印刷用ドキュメントを隠し iframe で印刷する */
    if (isIOS) { printInIframe(currentHtml, currentTitle); return; }
    const fr = $('pdf-preview');
    const w = fr.contentWindow;
    if (!w) return;
    /* 保存される PDF のファイル名に冊子の題を使わせる（印刷の間だけ親の題を差し替える） */
    const old = document.title;
    document.title = currentTitle || old;
    const restore = () => { document.title = old; };
    w.addEventListener('afterprint', restore, { once: true });
    w.focus();
    w.print();
    setTimeout(restore, 60000);
  }

  { const ah = document.querySelector('[data-account-header]'); if (ah && window.AccountBadge) window.AccountBadge.mountHeader(ah); }
  trial = Q.isTrial(store(), location.search);
  renderQuota();
  $('pdf-form').addEventListener('submit', (ev) => { ev.preventDefault(); generate($('pdf-url').value); });
  $('pdf-print').addEventListener('click', printBooklet);
  const q = new URLSearchParams(location.search).get('url');
  if (q) { $('pdf-url').value = q; generate(q); }
})();
