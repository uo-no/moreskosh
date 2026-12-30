/*
 * start-page.js — FishGate のはじめの3問（/prep/start、キュー #668）
 *
 * LP の CTA「あなただけのワークスペースをつくろう」の行き先。登録なしで3問に答え、最初の画面の見本（ヨハネ 1:1）を見せ、
 * 「登録して開く」で登録（既存の Google／メールリンク）→ トライアルを始めて、ワークスペースの箇所へ直接（#723。ホームは通さない）。
 *
 * 回答は端末内（localStorage の prep_start_answers_v1）だけに置く。登録前はどこにも送らない。回答時刻は持たない。
 * 回答は、ワークスペースの構成（compare_config_v1）の mats・read・matsKeep・panes・m・insp へ変換して書く（形は app/compare/compare-page.js の loadConfig が読む形）。
 *   並び（#723 プリセット）は planOf の注記を参照。各問の下に「選ぶと、最初の画面に○○が置かれます」を出す。
 *   旧 Q3（look＝dict／dist）の回答が残る端末：完了済みは look のまま完成画面から再開でき、並びは #700 以前のまま。未完了の旧 look は捨てて答え直す。
 * 既に構成が保存された端末では、書き換える前に確認する（変えない選択もできる）。
 * ワークスペースを開く直前に回答キーを削除する（構成は残す）。登録の途中で離れたときは回答キーを残し、完成画面から再開する。
 * 既に使える状態（学生・モニター・契約・トライアル中）のアカウントがこの画面を開いたときは、アンケートを出さずホーム（dashboard）へ送る（従来どおり）。
 *   ただし、3問に答え終えてからログインした人（既存のアカウントを含む）は、答えを捨てずに完成画面の続きからワークスペースへ直接（#869）。
 * #869：完成画面が「1節ずつの比較」を見せたときは、スマホ幅でも比較を開いた形で始める（箇所の URL に #m=cmp を付ける。最初の1回だけ）。
 *   設定の保存先が「アカウント」で、アカウントに保存済みの並びがあるときは、変えるかどうかを聞いてから開く（無言で書き換えない・無言で答えを捨てない）。
 * 解析・推論はしない。回答を構成の材料名へ置き換えるだけ（訳の語義選びや言語の自動判定はしない）。
 */
(function () {
  'use strict';
  const A = window.Account;
  const CD = window.CompareData;
  const ANS_KEY = 'prep_start_answers_v1';
  const CFG_KEY = 'compare_config_v1';
    const $ = (id) => document.getElementById(id);
  const LANGS = ['ja', 'en', 'grc'];
  const OLD_LANGS = ['other'];   /* 旧 Q1「その他」（#703 で外した）。端末に残る旧回答の読み取りだけに使う */

  /* ───────── 回答（端末内だけ） ───────── */
  function defaults() { return { v: 1, step: 1, langs: ['ja', 'grc'], imp: null, side: null, look: null, done: false, applied: false }; }
  const SIDES = ['tool', 'paper', 'see'];
  function readAnswers() {
    let o = null;
    try { o = JSON.parse(localStorage.getItem(ANS_KEY) || 'null'); } catch (_) { o = null; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const d = defaults();
    d.step = [1, 2, 3].includes(o.step) ? o.step : 1;
    d.langs = Array.isArray(o.langs) ? o.langs.filter((x, i, a) => LANGS.includes(x) && a.indexOf(x) === i) : d.langs;
    /* #703：旧回答の other／others は捨てる。ただし other だけで完了していた旧回答も、完成画面から再開できるよう完了の判定には数える */
    const hadLang = d.langs.length > 0 || (Array.isArray(o.langs) && o.langs.some((x) => OLD_LANGS.includes(x)));
    d.imp = o.imp === 'yes' || o.imp === 'later' ? o.imp : null;
    d.side = SIDES.includes(o.side) ? o.side : null;
    /* 旧 Q3（look）は、完了済みの回答でだけ持ち越す（完成画面から再開するため）。未完了の旧 look は捨てる */
    d.look = d.side === null && o.done === true && (o.look === 'dict' || o.look === 'dist') ? o.look : null;
    d.done = o.done === true && hadLang && d.imp !== null && (d.side !== null || d.look !== null);
    d.applied = o.applied === true;
    /* 未完了で Q1 の選択が空（旧回答で other だけ等）なら、Q1 から選び直す */
    if (!d.done && d.langs.length === 0) d.step = 1;
    return d;
  }
  function saveAnswers(a) { try { localStorage.setItem(ANS_KEY, JSON.stringify(a)); } catch (_) { /* 保存できない環境でも、この画面の中では続けられる（静寂） */ } }
  function clearAnswers() { try { localStorage.removeItem(ANS_KEY); } catch (_) { /* 静寂 */ } }

  /* ───────── 回答 → 構成 ───────── */
  /* #723：回答から「最初の画面」を決める（プリセット）。
     最初に置く列は最大3つ。並びは Q3（side）× Q2（imp）で決まり、Q1 で選ばなかった言語の列は置かない（残りは材料シートから足せる）。
       tool（Q2 はどちらでも）：比較で開く。原語 → 持ち込んだ訳 → 内蔵の訳
       paper＋取り込む：比較で開く。持ち込んだ訳 → 原語 → 自分の訳文
       paper＋あとで：読むで開く。比較の列は 内蔵の訳 → 原語 → 自分の訳文
       see＋取り込む：比較で開く。持ち込んだ訳 → 原語
       see＋あとで：読むで開く（語を押す案内つき。案内は作業台の初回の案内）。比較の列は 内蔵の訳 → 原語
     原語＝ギリシャ語（Q1 で選んだときだけ）。内蔵の訳＝Q1 の日本語なら口語訳（JA1955）、英語だけなら WEB。
     #869（本人決定）：日本語と英語の両方を選んだ人には、どの組み合わせでも口語訳と WEB の両方を続けて並べる（このときは3つを超えてよい）。
     「持ち込んだ訳」「自分の訳文」は場所（slot:imp／slot:own）。取り込む前・書く前は、作業台が空欄として出す（compare-page.js の expandSlots）。
     列が場所だけになる組み合わせ（例：日本語だけ＋see＋取り込む）では、内蔵の訳を1つ足す（本文の無い画面を作らない）。
     右の面（PC）の最初のタブ：比較で開く人 → 比較（#901）、読むで開く人 → 語義。語を選ぶ前は、どちらも最初の節の語が対象（作業台の既定）。
     旧 Q3（look）の完了済み回答は従来どおり（材料＝ギリシャ語 → 日本語 → 英語、読むで開く） */
  const TR_OF = { ja: 'tr:JA1955', en: 'tr:WEB' };
  const SLOT_IMP = 'slot:imp', SLOT_OWN = 'slot:own';
  const MAX_COLS = 3;
  function builtInOf(a) { return a.langs.includes('ja') ? TR_OF.ja : a.langs.includes('en') ? TR_OF.en : null; }
  function planOf(a) {
    const has = (x) => a.langs.includes(x);
    const G = has('grc') ? 'greek' : null;
    const B = builtInOf(a);
    let order, start;
    if (a.side === 'tool') { order = [G, SLOT_IMP, B]; start = 'text'; }
    else if (a.side === 'paper') { order = a.imp === 'yes' ? [SLOT_IMP, G, SLOT_OWN] : [B, G, SLOT_OWN]; start = a.imp === 'yes' ? 'text' : 'read'; }
    else if (a.side === 'see') { order = a.imp === 'yes' ? [SLOT_IMP, G] : [B, G]; start = a.imp === 'yes' ? 'text' : 'read'; }
    else {
      /* 旧 Q3（look）の回答：#700 以前の並び */
      const mats = [];
      if (G) mats.push(G);
      if (has('ja')) mats.push(TR_OF.ja);
      if (has('en')) mats.push(TR_OF.en);
      const insp = a.look === 'dist' ? { tab: 'dist', dist: 'author', distPicked: true } : { tab: 'dict' };
      return { mats, read: G || mats[0] || null, insp, left: 'read', keep: false };
    }
    let mats = order.filter((x, i, l) => x && l.indexOf(x) === i);
    if (!mats.some((x) => !x.startsWith('slot:')) && B) mats.push(B);
    mats = mats.slice(0, MAX_COLS);
    if (has('ja') && has('en')) {
      const i = mats.indexOf(TR_OF.ja);
      if (i >= 0) mats.splice(i + 1, 0, TR_OF.en); else mats.push(TR_OF.ja, TR_OF.en);
    }
    const real = mats.filter((x) => !x.startsWith('slot:'));
    const insp = a.side === 'tool' ? { tab: 'dist', dist: 'author', distPicked: true }
      : a.side === 'paper' ? { tab: 'dict', dist: 'author', distPicked: true } : { tab: 'dict' };
    return { mats: real.length ? mats : [], read: G || real[0] || null, insp, left: start, keep: true };
  }
  function readConfig() {
    let c = null;
    try { c = JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); } catch (_) { c = null; }
    return c && typeof c === 'object' && !Array.isArray(c) ? c : null;
  }
  /* 構成へ書く。既にある構成は、材料・「読む」の選択・右の面の初期タブだけを替え、ほかの設定（配置・文字サイズ等）は触らない。
     材料が1つも決まらなかったとき（旧回答で other だけ等）は、材料と「読む」を書かない（未判定を埋めない） */
  /* #869：いつも読む言語 → スマホの本文の上のタブ（構成の tabs。形は compare-page.js の tabsFrom が読む形） */
  function tabsOf(a) {
    return [a.langs.includes('grc') ? 'greek' : null, a.langs.includes('ja') ? TR_OF.ja : null, a.langs.includes('en') ? TR_OF.en : null].filter(Boolean);
  }
  function writeConfig(p, base) {
    const cur = base || readConfig();
    const c = cur || { layout: '2h', panes: ['read', 'insp'], uiv: 901, rv: 666 };
    if (p.mats.length) {
      c.mats = p.mats; c.read = p.read;
      /* #723：最初の列の並びは回答どおりに保つ（作業台が既定の並び替えをしない）。旧回答の並びは従来どおり */
      if (p.keep) c.matsKeep = true; else delete c.matsKeep;
      delete c.order;   /* #925：並びを答えで決め直すので、作業台で変えた順は引き継がない */
    }
    const tabs = tabsOf(ans);
    if (tabs.length) c.tabs = tabs;
    /* #901：1節ずつの比較で始める人は、PC の右の面を「比較」で開く（中央はいつも本文）。#901 より前の構成は、作業台の読み替え（一度だけ）を通さずここで3面の形にする */
    c.insp = p.left === 'text' ? Object.assign({}, p.insp, { tab: 'cmp' }) : p.insp;
    if (c.uiv !== 901) { c.layout = c.uiv === 615 && c.layout === '1' ? '1' : '2h'; c.panes = c.layout === '1' ? ['read'] : ['read', 'insp']; c.uiv = 901; }
    /* スマホの本文の初期タブ（m.lane）。新しい項目は足さない */
    if (p.left) c.m = Object.assign({}, c.m || {}, { lane: p.left, text: p.left });
    try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch (_) { /* 静寂 */ }
    return c;
  }

  /* ───────── 画面の状態 ───────── */
  let ans = readAnswers() || defaults();
  let pendingTarget = null;   /* 上書き確認の待ち */
  const steps = { 1: $('st-q1'), 2: $('st-q2'), 3: $('st-q3') };

  function show(which) {   /* 1|2|3|'done' */
    $('st-loading').hidden = true;
    for (const k of [1, 2, 3]) steps[k].hidden = which !== k;
    $('st-nav').hidden = which === 'done';
    $('st-done').hidden = which !== 'done';
    $('st-prog').textContent = which === 'done' ? '完成' : `${which} / 3`;
    syncBar(which);
    document.title = which === 'done' ? 'FishGate：ワークスペースができました' : `FishGate：はじめの3問（${which} / 3）`;
    if (which !== 'done') {
      $('st-back').hidden = which === 1;
      $('st-next').textContent = which === 3 ? 'ワークスペースをつくる' : '進む';
      renderStep(which);
    }
  }
  /* #700：進捗バー。質問画面（1〜3）だけに出す。点いている区切りの数＝今の問数。区切りは装飾（読み上げは progressbar 全体で「3問中○問目」） */
  function syncBar(which) {
    const bar = $('st-bar');
    const n = which === 1 || which === 2 || which === 3 ? which : 0;
    bar.hidden = n === 0;
    if (!n) return;
    bar.setAttribute('aria-valuenow', String(n));
    bar.setAttribute('aria-valuetext', `3問中${n}問目`);
    bar.querySelectorAll('i').forEach((el, k) => el.classList.toggle('on', k < n));
  }
  const IMP_CONFIRM = { yes: '取り込みはワークスペースの中で行います。ここでは選ぶだけなので、このまま進んでください。', later: 'あとからいつでも取り込めます。' };
  function msg(id, text, err) { const el = $(id); el.textContent = text || ''; el.classList.toggle('err', !!err); }

  function renderStep(n) {
    if (n === 1) {
      document.querySelectorAll('input[name=lang]').forEach((i) => { i.checked = ans.langs.includes(i.value); });
    } else if (n === 2) {
      document.querySelectorAll('input[name=imp]').forEach((i) => { i.checked = ans.imp === i.value; });
      $('st-q2-confirm').textContent = IMP_CONFIRM[ans.imp] || '';
    } else {
      document.querySelectorAll('input[name=side]').forEach((i) => { i.checked = ans.side === i.value; });
      $('st-overwrite').hidden = true;
    }
    syncEffect(n);
    syncNext();
  }
  /* #723：各問の下の効果の1行「選ぶと、最初の画面に○○が置かれます」。今の選択から、置かれる列を名前で示す（選ぶ前は一般形） */
  const COL_NAME = { greek: '原語', 'tr:JA1955': '口語訳', 'tr:WEB': 'WEB', [SLOT_IMP]: '手元の訳', [SLOT_OWN]: '手元の訳' };
  /* #867：置き場所は画面では分けない（2つあっても「手元の訳」1つ） */
  const oneSlot = (list) => list.filter((k, i, a) => !(k.startsWith('slot:') && a.findIndex((x) => x.startsWith('slot:')) !== i));
  const colsText = (list) => oneSlot(list).map((k) => COL_NAME[k] || k).join('・');
  function effectText(n) {
    if (n === 1) {
      const cols = [ans.langs.includes('grc') ? 'greek' : null, ans.langs.includes('ja') ? TR_OF.ja : null, ans.langs.includes('en') ? TR_OF.en : null].filter(Boolean);
      return cols.length ? `選ぶと、最初の画面に${colsText(cols)}が置かれます。` : '選ぶと、最初の画面にその言語の本文が置かれます。';
    }
    if (n === 2) {
      if (ans.imp === 'yes') return '選ぶと、最初の画面に手元の訳の欄が置かれます（持ち込むまでは空欄です）。';
      const b = ['ja', 'en'].filter((x) => ans.langs.includes(x)).map((x) => TR_OF[x]);
      if (ans.imp === 'later') return `選ぶと、最初の画面に${b.length ? colsText(b) : '内蔵の訳'}が置かれます。`;
      return '選ぶと、最初の画面に置かれる訳が決まります。';
    }
    if (!ans.side) return '選ぶと、最初の画面に置かれるものが決まります。';
    const p = planOf(ans);
    if (!p.mats.length) return '選ぶと、最初の画面が決まります。';
    return p.left === 'text'
      ? `選ぶと、最初の画面に1節ずつの比較（${colsText(p.mats)}）が置かれます。`
      : `選ぶと、最初の画面に本文（${COL_NAME[p.read] || '本文'}）が置かれます。比較には${colsText(p.mats)}が並びます。`;
  }
  function syncEffect(n) { const el = $(`st-q${n}-eff`); if (el) el.textContent = effectText(n); }
  /* #869：未選択の知らせは、選ばないまま進もうとしたときにだけ出す（開いた直後には出さない）。選ぶと消える */
  function missing(n) {
    if (n === 1 && !ans.langs.length) return '使う言語を1つ以上選んでください。';
    if (n === 2 && ans.imp === null) return 'どちらかを選んでください。';
    if (n === 3 && ans.side === null) return 'どれか1つ選んでください。';
    return '';
  }
  function syncNext() { $('st-next').disabled = false; msg(`st-q${ans.step}-msg`, '', false); }

  /* ───────── 入力 ───────── */
  document.querySelectorAll('input[name=lang]').forEach((i) => i.addEventListener('change', () => {
    ans.langs = [...document.querySelectorAll('input[name=lang]:checked')].map((x) => x.value);
    saveAnswers(ans); syncEffect(1); syncNext();
  }));
  document.querySelectorAll('input[name=imp]').forEach((i) => i.addEventListener('change', () => { ans.imp = i.value; $('st-q2-confirm').textContent = IMP_CONFIRM[ans.imp] || ''; saveAnswers(ans); syncEffect(2); syncNext(); }));
  document.querySelectorAll('input[name=side]').forEach((i) => i.addEventListener('change', () => { ans.side = i.value; ans.look = null; $('st-overwrite').hidden = true; pendingTarget = null; saveAnswers(ans); syncEffect(3); syncNext(); }));

  $('st-back').addEventListener('click', () => { if (ans.step > 1) { ans.step -= 1; saveAnswers(ans); show(ans.step); } });
  $('st-next').addEventListener('click', () => {
    if ($('st-next').disabled) return;
    const why = missing(ans.step);
    if (why) { msg(`st-q${ans.step}-msg`, why, true); return; }
    if (ans.step < 3) { ans.step += 1; saveAnswers(ans); show(ans.step); return; }
    finish();
  });

  /* ───────── 完成：構成へ反映（既にある構成は確認してから） ───────── */
  function finish() {
    const cur = readConfig();
    /* この画面が書いた構成（applied）は、確認なしで書き直す。ほかで作られた構成が端末にあれば、書き換える前に確認する */
    if (cur && !ans.applied) { $('st-overwrite').hidden = false; $('st-ow-yes').focus(); $('st-next').disabled = true; return; }
    complete(true);
  }
  $('st-ow-yes').addEventListener('click', () => { $('st-overwrite').hidden = true; complete(true); });
  $('st-ow-no').addEventListener('click', () => { $('st-overwrite').hidden = true; complete(false); });
  function complete(apply) {
    if (apply) { writeConfig(planOf(ans)); ans.applied = true; }
    ans.done = true; ans.step = 3;
    saveAnswers(ans);
    showDone();
  }
  $('st-redo').addEventListener('click', () => { ans.done = false; ans.look = null; ans.step = 1; saveAnswers(ans); show(1); });

  /* ───────── 完成画面 ───────── */
  /* #723：完成画面は「最初の画面の形」をそのまま小さく見せる（ヨハネ 1:1 の実データ）。
     比較で開く人＝材料を縦に重ねた1節。読むで開く人＝本文の書き出し。列の並びは構成（compare_config_v1）の並び（最大3）。
     原語を置いた人は λόγος を選んだ状態にし、その箇所での語義を1行で出す（作業台の語のカードと同じ経路：CompareData.buildCards）。
     チップは実際に置いたものだけ。調べ方の名前は Q3 ごと（原語を選ばなかった人には語を起点にするものを出さない）。
     「変えない」を選んだときは、端末の今の構成から作る（並び・開く面・右の面のタブ） */
  const MAT_LABEL = { greek: '原語', wo: '語順', da: '文の構造', role: '語の役割', [SLOT_IMP]: '手元の訳', [SLOT_OWN]: '手元の訳' };
  function matLabel(k) {
    if (MAT_LABEL[k]) return MAT_LABEL[k];
    if (k.startsWith('tr:')) {
      if (COL_NAME[k]) return COL_NAME[k];
      const t = CD && CD.TRANSLATIONS.find((x) => x.code === k.slice(3)); return t ? t.short : null;
    }
    if (k.startsWith('mine:')) return k.slice(5);
    return null;
  }
  const WAYS = {
    tool: [{ t: 'この語義の用例だけ', w: 1 }, { t: '著者別の分布', w: 1 }, { t: '同じ構文の用例', w: 1 }],
    paper: [{ t: 'この語義の用例だけ', w: 1 }, { t: 'この箇所の相互参照・並行箇所', w: 0 }],
    see: [{ t: 'この語義の用例だけ', w: 1 }],
  };
  /* 完成画面に出す「最初の画面」：構成から読む。構成が無いときは回答から */
  function viewOf() {
    const cfg = readConfig();
    const p = planOf(ans);
    const mats = (cfg && Array.isArray(cfg.mats) ? cfg.mats : p.mats).filter((k) => matLabel(k)).slice(0, Math.max(MAX_COLS, p.mats.length));
    const read = cfg && typeof cfg.read === 'string' && matLabel(cfg.read) ? cfg.read : p.read;
    const isLane = (x) => x === 'text' || x === 'read';
    /* #901 より前の構成で中央に「1節ずつ比較」を出していた人は、作業台が右の「比較」に読み替える（compare-page.js の migrateThree と同じ） */
    const oldCmp = !!cfg && cfg.uiv !== 901 && !(cfg.uiv === 615 && Array.isArray(cfg.panes) && cfg.panes.find(isLane) === 'read');
    const tab = oldCmp ? 'cmp' : cfg && cfg.insp && cfg.insp.tab ? cfg.insp.tab : p.insp.tab;
    const start = cfg && cfg.m && isLane(cfg.m.lane) ? cfg.m.lane : tab === 'cmp' ? 'text' : p.left;
    return { mats, read, start, tab, grc: mats.includes('greek') || read === 'greek' };
  }
  function chipsOf(v) {
    const out = [v.start === 'text' ? '1節ずつの比較' : '読む'];
    out.push(...oneSlot(v.mats).map(matLabel));
    /* 右の面（PC）の最初のタブ。語を起点にする面なので、原語を置いた人にだけ出す */
    if (v.grc) out.push({ cmp: '1節ずつの比較', dist: '用例', xref: '関連' }[v.tab] || '語義');
    return out.filter((x, i, l) => x && l.indexOf(x) === i);
  }
  function waysOf(v) {
    const side = ans.side || (ans.look ? 'see' : null);
    return (WAYS[side] || []).filter((x) => v.grc || !x.w).map((x) => x.t);
  }

  /* ヨハネ 1:1 の実データ（本文・訳・語義）。失敗したら見本を出さない（静寂） */
  const SAMPLE = { book: 'JHN', ch: 1, v: 1, vid: 'n43001001005', name: 'ヨハネ 1:1' };
  const getJson = (u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  let _sample = null;
  function loadSample() {
    if (_sample) return _sample;
    _sample = (async () => {
      const [toks, ja, web] = await Promise.all([
        getJson(`/bible_data/nt/${SAMPLE.book}/${SAMPLE.ch}.json`),
        getJson(`/translations/JA1955/${SAMPLE.book}/${SAMPLE.ch}.json`),
        getJson(`/translations/WEB/${SAMPLE.book}/${SAMPLE.ch}.json`),
      ]);
      const vt = Array.isArray(toks) ? toks.filter((t) => Number(t.verse) === SAMPLE.v) : [];
      let card = null;
      try {
        const [senseMap, alias] = await Promise.all([getJson('/assets/data/igsd/sense-map.json'), getJson('/assets/data/igsd/strong-alias.json')]);
        const strongs = CD.lemmaStrongsFor(vt.filter((t) => t.verseId === SAMPLE.vid), senseMap, alias);
        const lem = new Map();
        await Promise.all(strongs.map(async (st) => { const d = await getJson(`/assets/data/igsd/lemmas/${st}.json`); if (d) lem.set(st, d); }));
        card = CD.buildCards(vt, { senseMap, alias, lemmaOf: (x) => lem.get(x) || null }).find((c) => c.vid === SAMPLE.vid) || null;
      } catch (_) { card = null; }
      const tr = (d) => (d && d.verses && typeof d.verses[String(SAMPLE.v)] === 'string' ? d.verses[String(SAMPLE.v)] : '');
      return { toks: vt, card, text: { 'tr:JA1955': tr(ja), 'tr:WEB': tr(web) } };
    })();
    return _sample;
  }
  const SLOT_SAMPLE = { [SLOT_IMP]: '持ち込むと、ここに手元の訳が並びます', [SLOT_OWN]: '持ち込むと、ここに手元の訳が並びます' };
  function sampleText(k, d, sel) {
    if (k === 'greek') {
      return `<span class="st-gk" lang="grc">${d.toks.map((t) => `<span${sel && t.verseId === SAMPLE.vid ? ' class="st-sel"' : ''}>${_escH(t.text || '')}</span>${_escH(t.after || '')}`).join(' ')}</span>`;
    }
    if (SLOT_SAMPLE[k]) return `<span class="st-ph">${_escH(SLOT_SAMPLE[k])}</span>`;
    return _escH(d.text[k] || '');
  }
  function senseLineHtml(c) {
    if (!c) return '';
    const head = `<span class="st-wc-gk" lang="grc">${_escH(c.text)}</span>`;
    if (c.kind === 'sense' && !c.sense.multi) return `<div class="st-wc">${head}<b>${_escH(c.sense.label)}</b></div>`;
    if (c.kind === 'sense') return `<div class="st-wc">${head}<b>${_escH(c.sense.label)}</b><span class="st-wc-n">候補</span></div>`;
    return c.gloss ? `<div class="st-wc">${head}<span>${_escH(c.gloss)}</span></div>` : '';
  }
  async function renderSample(v) {
    const el = $('st-sample');
    el.hidden = true; el.innerHTML = '';
    if (!CD || !v.mats.length) return;
    let d = null;
    try { d = await loadSample(); } catch (_) { d = null; }
    if (!d || !d.toks.length) return;
    const sel = v.grc && !!d.card;
    let body;
    if (v.start === 'text') {
      body = `<ol class="st-mats">${oneSlot(v.mats).map((k) => `<li class="st-mat${k.startsWith('slot:') ? ' is-slot' : ''}"><span class="st-mat-t">${_escH(matLabel(k))}</span><div class="st-mat-x">${sampleText(k, d, sel)}</div></li>`).join('')}</ol>`;
    } else {
      const r = v.read && (v.read === 'greek' || d.text[v.read]) ? v.read : v.mats.find((k) => !k.startsWith('slot:'));
      body = `<div class="st-read"><span class="st-mat-t">${_escH(matLabel(r) || '')}</span><p class="st-read-x"><sup>1</sup>${sampleText(r, d, sel && r === 'greek')}</p></div>`;
    }
    const mode = v.start === 'text' ? '1節ずつの比較' : '読む';
    el.innerHTML = `<div class="st-sample-h"><span>${_escH(SAMPLE.name)}</span><span class="st-sample-m">${_escH(mode)}</span></div>${body}${sel ? senseLineHtml(d.card) : ''}`;
    el.hidden = false;
  }
  function showDone() {
    show('done');
    const v = viewOf();
    $('st-chips').innerHTML = chipsOf(v).map((t) => `<li class="st-chip">${_escH(t)}</li>`).join('');
    const ways = waysOf(v);
    $('st-ways').hidden = !ways.length;
    $('st-ways-l').innerHTML = ways.map((t) => `<li class="st-chip is-way">${_escH(t)}</li>`).join('');
    $('st-import-note').hidden = ans.imp !== 'yes';
    renderSample(v);
    renderAccount();
  }

  /* ───────── 登録・開始 ───────── */
  /* #723：登録のあとはホームを通さず、ワークスペースの箇所へ直接。続き（この端末で最後に開いた箇所）があればそこ、無ければヨハネ1章（1:1 から） */
  const LAST_PLACE_KEY = 'prep_last_place_v1';
  /* #952：今の形（/prep/DEU/2/24-37）と、前に残した旧形式（/prep/deu/2-24-37。開くと作業台が今の形に替える） */
  const PLACE_RE = /^\/prep\/[1-3]?[A-Za-z]{2,3}\/(?:[0-9]+(?:-[0-9]+){0,3}|[0-9]+\/[0-9]+(?:-[0-9]+){0,2})$/;
  const FIRST_PLACE = '/prep/JHN/1';
  function workspacePath() {
    let v = null;
    try { v = localStorage.getItem(LAST_PLACE_KEY); } catch (_) { v = null; }
    return typeof v === 'string' && PLACE_RE.test(v) ? v : FIRST_PLACE;
  }
  /* 「登録して開く」から登録に出たことの印（登録から戻ったら、トライアルを始めてそのまま開く）。
     メールのリンクは別のタブで開くことがあるので端末（localStorage）に置き、1日で無効にする。開いたら消す */
  const REG_KEY = 'prep_start_reg_v1';
  const REG_TTL = 24 * 60 * 60 * 1000;
  const regPending = () => { try { const t = Number(localStorage.getItem(REG_KEY)); return t > 0 && Date.now() - t < REG_TTL; } catch (_) { return false; } };
  const setReg = (on) => { try { if (on) localStorage.setItem(REG_KEY, String(Date.now())); else localStorage.removeItem(REG_KEY); } catch (_) { /* 静寂 */ } };
  /* #961：「取り込む」を選んだ人には、最初に開いたワークスペースで取り込みの案内を1度出す（印だけをこの端末に置く。出し方・消し方は app/compare/compare-page.js の showImportGuide） */
  function markImportGuide() {
    try { if (ans.imp === 'yes') localStorage.setItem('prep_import_guide_v1', '1'); else localStorage.removeItem('prep_import_guide_v1'); } catch (_) { /* 静寂 */ }
  }
  function openWorkspace(promised) { markImportGuide(); clearAnswers(); setReg(false); location.assign(workspacePath() + (promised ? '#m=cmp' : '')); }
  /* #869：使える状態になった後の開き方。設定の保存先が「アカウント」のとき、作業台は起動時にアカウントの構成で端末の構成を置き換える。
     そこに保存済みの並びがあれば、答えに合わせて変えるかを先に聞く（変えるときはアカウント側へも書く） */
  const SETTING_KEY = 'prep.compare_config';
  let remoteCfg = null;
  async function enterWorkspace() {
    const cmp = viewOf().start === 'text';
    remoteCfg = null;
    if (ans.applied && A.getSaveTarget('prep') === 'account') {
      try { const row = await A.settings.get(SETTING_KEY); remoteCfg = row && row.value && typeof row.value === 'object' && !Array.isArray(row.value) ? row.value : null; } catch (_) { remoteCfg = null; }
    }
    /* 並びが今の端末と同じなら聞かない（アカウント側は項目の順が変わりうるので、項目を並べ替えて比べる） */
    const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));
    if (!remoteCfg || canon(remoteCfg) === canon(readConfig())) { openWorkspace(cmp); return; }
    for (const id of ['st-trial', 'st-trial-note', 'st-used-note', 'st-plan', 'st-in-msg']) $(id).hidden = true;
    $('st-acct-wait').hidden = true; $('st-out').hidden = true; $('st-in').hidden = false;
    $('st-remote').hidden = false;
    $('st-rm-yes').focus();
  }
  $('st-rm-yes').addEventListener('click', async () => {
    $('st-rm-yes').disabled = true; $('st-in-msg').hidden = true;
    const p = planOf(ans);
    try {
      await A.settings.put(SETTING_KEY, writeConfig(p, JSON.parse(JSON.stringify(remoteCfg))));
      openWorkspace(p.left === 'text');
    } catch (_) {
      $('st-rm-yes').disabled = false;
      msg('st-in-msg', '保存できませんでした。時間をおいてもう一度お試しください。', true); $('st-in-msg').hidden = false;
    }
  });
  $('st-rm-no').addEventListener('click', () => {
    try { localStorage.setItem(CFG_KEY, JSON.stringify(remoteCfg)); } catch (_) { /* 静寂 */ }
    openWorkspace(false);
  });
  async function renderAccount() {
    $('st-acct-wait').hidden = false; $('st-out').hidden = true; $('st-in').hidden = true;
    let st = null;
    try { st = await A.init(); } catch (_) { st = null; }
    $('st-acct-wait').hidden = true;
    if (!st || !st.user) { $('st-out').hidden = false; return; }
    $('st-in').hidden = false;
    let acc;
    try { acc = await A.prepAccess(); } catch (_) { acc = { allowed: false, reason: 'unknown' }; }
    if (acc && acc.allowed) { await enterWorkspace(); return; }
    const offline = !acc || acc.reason === 'offline' || acc.reason === 'unknown';
    /* #723：「登録して開く」から登録して戻ってきた人は、トライアルを始めてそのまま開く（ボタンを2度押させない）。
       失敗したとき・印が無いとき（別の経路で登録済みの人）は、従来どおりボタンで始める */
    if (!offline && acc.trial === 'available' && regPending()) {
      setReg(false);
      $('st-in-msg').hidden = true;
      try { await A.trial.start(); await enterWorkspace(); return; }
      catch (_) { msg('st-in-msg', 'はじめられませんでした。下のボタンからもう一度お試しください。', true); $('st-in-msg').hidden = false; }
    }
    $('st-trial').hidden = offline || acc.trial !== 'available';
    $('st-trial-note').hidden = $('st-trial').hidden;
    $('st-used-note').hidden = offline || acc.trial !== 'used';
    $('st-plan').hidden = !$('st-trial').hidden;
    if (offline) { setReg(false); msg('st-in-msg', 'ご利用の状態を確かめられませんでした。時間をおいて開き直してください。', true); $('st-in-msg').hidden = false; }
  }
  $('st-save').addEventListener('click', () => { $('st-login').hidden = false; $('st-save').setAttribute('aria-expanded', 'true'); $('st-email').focus(); });
  /* #878：Google のボタンは共通部品（login-methods.js）。押したときに「登録して開く」の途中の印を付ける */
  if (A) window.LoginMethods.google($('st-google-slot'), { returnTo: '/prep/start', id: 'st-google', signup: true, onStart: () => setReg(true), onMsg: (text, isErr) => msg('st-login-msg', text, isErr) });
  $('st-email-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = $('st-email-go');
    btn.disabled = true;
    setReg(true);
    try {
      await A.signInWithEmail($('st-email').value, '/prep/start');
      msg('st-login-msg', 'ログイン用のリンクを送りました。メールを開いてリンクを押すと、この画面に戻ります（15分間・1回だけ有効）。', false);
    } catch (e) { msg('st-login-msg', window.LoginMethods.errText(e), true); }
    btn.disabled = false;
  });
  $('st-trial').addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true; b.textContent = 'はじめています…'; $('st-in-msg').hidden = true;
    try { await A.trial.start(); await enterWorkspace(); }
    catch (_) { b.disabled = false; b.textContent = '2週間無料ではじめる'; msg('st-in-msg', 'はじめられませんでした。時間をおいてもう一度お試しください。', true); $('st-in-msg').hidden = false; }
  });

  /* ───────── 起動 ───────── */
  async function boot() {
    if (A) {
      /* 既に使える状態のアカウントは、アンケートを出さずホームへ（回答キーは開く直前に消す）。
         #869：3問に答え終えてからログインした人は送らない（下の完成画面の続き＝renderAccount が、答えの形でワークスペースを開く） */
      let st = null;
      try { st = await A.init(); } catch (_) { st = null; }
      if (st && st.user) {
        let acc = null;
        try { acc = await A.prepAccess(); } catch (_) { acc = null; }
        if (acc && acc.allowed && !ans.done) { clearAnswers(); setReg(false); location.assign('/prep/home'); return; }
      }
    }
    if (ans.done) showDone(); else show(ans.step);
  }
  boot();
})();
