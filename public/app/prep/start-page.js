/*
 * start-page.js — FishGate のはじめの3問（/prep/start、キュー #668）
 *
 * LP の CTA「あなただけのワークスペースをつくろう」の行き先。登録なしで3問に答え、完成したワークスペースの要約を見せ、
 * 「保存して、2週間無料ではじめる」で登録（既存の Google／メールリンク）→ 「2週間無料ではじめる」（#667 の start_trial）→ dashboard。
 *
 * 回答は端末内（localStorage の prep_start_answers_v1）だけに置く。登録前はどこにも送らない。回答時刻は持たない。
 * 回答は、ワークスペースの構成（compare_config_v1）の mats・read・insp へ変換して書く（形は app/compare/compare-page.js の loadConfig が読む形）。
 *   mats の並び：ギリシャ語 → 日本語 → 英語 → その他（スウェーデン語・スペイン語）。read の初期値はギリシャ語、無ければ選んだ訳の先頭。
 *   Q3（#700：「横に何を置くか」。回答は side）：tool（調べるソフトの横）→ 左面「1節ずつ比較して読む」・右面 語義／paper（紙の聖書・注解書の横）→ 左面「○○を読む」・右面 語義（分布は著者別が最初）／
 *       see（まず見てみたい）→ 左面「○○を読む」・右面 語義。Q3 は最初に開く面だけを決め、Q1 の材料（mats・read）は替えない。
 *       旧 Q3（look＝dict／dist）の回答が残る端末：完了済みは look のまま完成画面から再開でき、構成は書き換えない。未完了の旧 look は捨てて答え直す。
 * 既に構成が保存された端末では、書き換える前に確認する（変えない選択もできる）。
 * ワークスペース（dashboard）を開く直前に回答キーを削除する（構成は残す）。登録の途中で離れたときは回答キーを残し、完成画面から再開する。
 * 既に使える状態（学生・モニター・契約・トライアル中）のアカウントでは、アンケートを出さず dashboard へ送る。
 * 解析・推論はしない。回答を構成の材料名へ置き換えるだけ（訳の語義選びや言語の自動判定はしない）。
 */
(function () {
  'use strict';
  const A = window.Account;
  const CD = window.CompareData;
  const ANS_KEY = 'prep_start_answers_v1';
  const CFG_KEY = 'compare_config_v1';
  const IMPORT_HINT_KEY = 'prep_start_import_hint_v1';   /* Q2「取り込む」の人に、ワークスペースを初めて開いたとき1回だけ案内を出す印（compare-page.js が読む） */
  const DASH = '/prep/dashboard';
  const $ = (id) => document.getElementById(id);
  const LANGS = ['ja', 'en', 'grc', 'other'];
  const OTHERS = ['sv', 'es', 'own'];

  /* ───────── 回答（端末内だけ） ───────── */
  function defaults() { return { v: 1, step: 1, langs: ['ja', 'grc'], others: [], imp: null, side: null, look: null, done: false, applied: false }; }
  const SIDES = ['tool', 'paper', 'see'];
  function readAnswers() {
    let o = null;
    try { o = JSON.parse(localStorage.getItem(ANS_KEY) || 'null'); } catch (_) { o = null; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const d = defaults();
    d.step = [1, 2, 3].includes(o.step) ? o.step : 1;
    d.langs = Array.isArray(o.langs) ? o.langs.filter((x, i, a) => LANGS.includes(x) && a.indexOf(x) === i) : d.langs;
    d.others = Array.isArray(o.others) ? o.others.filter((x, i, a) => OTHERS.includes(x) && a.indexOf(x) === i) : [];
    d.imp = o.imp === 'yes' || o.imp === 'later' ? o.imp : null;
    d.side = SIDES.includes(o.side) ? o.side : null;
    /* 旧 Q3（look）は、完了済みの回答でだけ持ち越す（完成画面から再開するため）。未完了の旧 look は捨てる */
    d.look = d.side === null && o.done === true && (o.look === 'dict' || o.look === 'dist') ? o.look : null;
    d.done = o.done === true && d.langs.length > 0 && d.imp !== null && (d.side !== null || d.look !== null);
    d.applied = o.applied === true;
    return d;
  }
  function saveAnswers(a) { try { localStorage.setItem(ANS_KEY, JSON.stringify(a)); } catch (_) { /* 保存できない環境でも、この画面の中では続けられる（静寂） */ } }
  function clearAnswers() { try { localStorage.removeItem(ANS_KEY); } catch (_) { /* 静寂 */ } }

  /* ───────── 回答 → 構成 ───────── */
  const TR_OF = { ja: 'tr:JA1955', en: 'tr:WEB', sv: 'tr:KARLXII1873', es: 'tr:RVR1909' };
  function planOf(a) {
    const has = (x) => a.langs.includes(x);
    const oth = has('other') ? a.others : [];
    const mats = [];
    if (has('grc')) mats.push('greek');
    if (has('ja')) mats.push(TR_OF.ja);
    if (has('en')) mats.push(TR_OF.en);
    if (oth.includes('sv')) mats.push(TR_OF.sv);
    if (oth.includes('es')) mats.push(TR_OF.es);
    /* #700：Q3 は最初に開く面だけを決める（左面の初期タブ left と右面 insp）。材料（mats・read）には触れない。
       tool＝左面「1節ずつ比較して読む」（text）／それ以外＝「○○を読む」（read）。右面は常に語義（dict）。paper は分布を開いたとき著者別が最初に出る（insp.dist='author'） */
    const left = a.side === 'tool' ? 'text' : 'read';
    const insp = a.side === 'paper' ? { tab: 'dict', dist: 'author', distPicked: true }
      : a.look === 'dist' ? { tab: 'dist', dist: 'author', distPicked: true } : { tab: 'dict' };
    return { mats, read: mats.includes('greek') ? 'greek' : (mats[0] || null), insp, left };
  }
  function readConfig() {
    let c = null;
    try { c = JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); } catch (_) { c = null; }
    return c && typeof c === 'object' && !Array.isArray(c) ? c : null;
  }
  /* 構成へ書く。既にある構成は、材料・「読む」の選択・右の面の初期タブだけを替え、ほかの設定（配置・文字サイズ等）は触らない。
     材料が1つも決まらなかったとき（その他だけを選んだ等）は、材料と「読む」を書かない（未判定を埋めない） */
  function writeConfig(p) {
    const cur = readConfig();
    const c = cur || { layout: '2h', panes: ['text', 'insp'], uiv: 615, rv: 666 };
    if (p.mats.length) { c.mats = p.mats; c.read = p.read; }
    c.insp = p.insp;
    /* 左面の初期タブ：構成の panes（左の本文面の単位。read／text）と、スマホの本文の初期タブ（m.lane）に持つ。新しい項目は足さない。
       配置・インスペクタの位置・ほかの面の単位は触らない（もう一方の本文面が left を持っていたら入れ替える） */
    if (p.left) {
      const panes = Array.isArray(c.panes) ? c.panes.slice() : ['text', 'insp'];
      const isText = (x) => x === 'text' || x === 'read';
      const i = panes.findIndex(isText);
      if (i >= 0) {
        const j = panes.findIndex((x, k) => k !== i && x === p.left);
        if (j >= 0) panes[j] = panes[i];
        panes[i] = p.left;
        c.panes = panes;
      }
      c.m = Object.assign({}, c.m || {}, { lane: p.left });
    }
    try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch (_) { /* 静寂 */ }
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
      document.querySelectorAll('input[name=other]').forEach((i) => { i.checked = ans.others.includes(i.value); });
      $('st-other').hidden = !ans.langs.includes('other');
    } else if (n === 2) {
      document.querySelectorAll('input[name=imp]').forEach((i) => { i.checked = ans.imp === i.value; });
      $('st-q2-confirm').textContent = IMP_CONFIRM[ans.imp] || '';
    } else {
      document.querySelectorAll('input[name=side]').forEach((i) => { i.checked = ans.side === i.value; });
      $('st-overwrite').hidden = true;
    }
    syncNext();
  }
  function syncNext() {
    const n = ans.step;
    let ok = true, why = '';
    if (n === 1) { ok = ans.langs.length > 0; why = ok ? '' : '使う言語を1つ以上選んでください。'; }
    if (n === 2) { ok = ans.imp !== null; why = ok ? '' : 'どちらかを選んでください。'; }
    if (n === 3) { ok = ans.side !== null; why = ok ? '' : 'どちらかを選んでください。'; }
    $('st-next').disabled = !ok;
    msg(`st-q${n}-msg`, why, false);
  }

  /* ───────── 入力 ───────── */
  document.querySelectorAll('input[name=lang]').forEach((i) => i.addEventListener('change', () => {
    ans.langs = [...document.querySelectorAll('input[name=lang]:checked')].map((x) => x.value);
    if (!ans.langs.includes('other')) ans.others = [];
    $('st-other').hidden = !ans.langs.includes('other');
    if (!ans.langs.includes('other')) document.querySelectorAll('input[name=other]').forEach((x) => { x.checked = false; });
    saveAnswers(ans); syncNext();
  }));
  document.querySelectorAll('input[name=other]').forEach((i) => i.addEventListener('change', () => {
    ans.others = [...document.querySelectorAll('input[name=other]:checked')].map((x) => x.value);
    saveAnswers(ans);
  }));
  document.querySelectorAll('input[name=imp]').forEach((i) => i.addEventListener('change', () => { ans.imp = i.value; $('st-q2-confirm').textContent = IMP_CONFIRM[ans.imp] || ''; saveAnswers(ans); syncNext(); }));
  document.querySelectorAll('input[name=side]').forEach((i) => i.addEventListener('change', () => { ans.side = i.value; ans.look = null; $('st-overwrite').hidden = true; pendingTarget = null; saveAnswers(ans); syncNext(); }));

  $('st-back').addEventListener('click', () => { if (ans.step > 1) { ans.step -= 1; saveAnswers(ans); show(ans.step); } });
  $('st-next').addEventListener('click', () => {
    if ($('st-next').disabled) return;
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
  const MAT_LABEL = { greek: 'ギリシャ語', wo: '語順', da: '文の構造', role: '語の役割' };
  function matLabel(k) {
    if (MAT_LABEL[k]) return MAT_LABEL[k];
    if (k.startsWith('tr:')) { const t = CD && CD.TRANSLATIONS.find((x) => x.code === k.slice(3)); return t ? t.short : null; }
    if (k.startsWith('mine:')) return k.slice(5);
    return null;
  }
  function chipsOf() {
    /* 要約は、端末の構成（今のワークスペースの並び）から作る。変えない選択をしたときは、今の並びのまま */
    const cfg = readConfig();
    let mats = cfg && Array.isArray(cfg.mats) ? cfg.mats : planOf(ans).mats;
    let tab = cfg && cfg.insp && cfg.insp.tab ? cfg.insp.tab : planOf(ans).insp.tab;
    const out = mats.map(matLabel).filter(Boolean);
    /* Q3 の回答（side）をこの画面が構成へ書いたときは、回答に対応するチップ（比較／語義／分布）。
       「変えない」を選んだとき・旧回答（look）は、端末の今の構成の右の面のタブから（従来どおり） */
    if (ans.side && ans.applied) {
      if (ans.side === 'tool') out.push('比較', '語義');
      else if (ans.side === 'paper') out.push('語義', '分布');
      else out.push('語義');
    } else if (tab === 'dist') out.push('分布');
    else if (tab === 'dict') out.push('語義');
    return out;
  }
  function showDone() {
    show('done');
    $('st-chips').innerHTML = chipsOf().map((t) => `<li class="st-chip">${_escH(t)}</li>`).join('');
    $('st-import-note').hidden = ans.imp !== 'yes';
    /* 取り込みへの案内を、ワークスペースを初めて開くときに1回だけ出す（compare-page.js が読む） */
    try { if (ans.imp === 'yes') localStorage.setItem(IMPORT_HINT_KEY, '1'); else localStorage.removeItem(IMPORT_HINT_KEY); } catch (_) { /* 静寂 */ }
    renderAccount();
  }

  /* ───────── 登録・開始 ───────── */
  function openWorkspace() { clearAnswers(); location.assign(DASH); }
  async function renderAccount() {
    $('st-acct-wait').hidden = false; $('st-out').hidden = true; $('st-in').hidden = true;
    let st = null;
    try { st = await A.init(); } catch (_) { st = null; }
    $('st-acct-wait').hidden = true;
    if (!st || !st.user) { $('st-out').hidden = false; return; }
    $('st-in').hidden = false;
    let acc;
    try { acc = await A.prepAccess(); } catch (_) { acc = { allowed: false, reason: 'unknown' }; }
    if (acc && acc.allowed) { openWorkspace(); return; }
    const offline = !acc || acc.reason === 'offline' || acc.reason === 'unknown';
    $('st-trial').hidden = offline || acc.trial !== 'available';
    $('st-trial-note').hidden = $('st-trial').hidden;
    $('st-used-note').hidden = offline || acc.trial !== 'used';
    $('st-plan').hidden = !$('st-trial').hidden;
    if (offline) { msg('st-in-msg', 'ご利用の状態を確かめられませんでした。時間をおいて開き直してください。', true); $('st-in-msg').hidden = false; }
  }
  $('st-save').addEventListener('click', () => { $('st-login').hidden = false; $('st-save').setAttribute('aria-expanded', 'true'); $('st-email').focus(); });
  $('st-google').addEventListener('click', async (ev) => {
    ev.currentTarget.disabled = true;
    try { await A.signInWithGoogle('/prep/start'); } catch (e) { msg('st-login-msg', loginErr(e), true); ev.currentTarget.disabled = false; }
  });
  $('st-email-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = $('st-email-go');
    btn.disabled = true;
    try {
      await A.signInWithEmail($('st-email').value, '/prep/start');
      msg('st-login-msg', 'ログイン用のリンクを送りました。メールを開いてリンクを押すと、この画面に戻ります（15分間・1回だけ有効）。', false);
    } catch (e) { msg('st-login-msg', loginErr(e), true); }
    btn.disabled = false;
  });
  function loginErr(e) {
    const code = e && e.code;
    if (code === 'invalid_email') return 'メールアドレスの形が正しくありません。';
    if (code === 'over_email_send_rate_limit' || (e && e.status === 429)) return '送信が続いたため、しばらく時間をおいてからお試しください。';
    return 'うまくいきませんでした。時間をおいてもう一度お試しください。';
  }
  $('st-trial').addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true; b.textContent = 'はじめています…'; $('st-in-msg').hidden = true;
    try { await A.trial.start(); openWorkspace(); }
    catch (_) { b.disabled = false; b.textContent = '2週間無料ではじめる'; msg('st-in-msg', 'はじめられませんでした。時間をおいてもう一度お試しください。', true); $('st-in-msg').hidden = false; }
  });

  /* ───────── 起動 ───────── */
  async function boot() {
    if (A) {
      /* 既に使える状態のアカウントは、アンケートを出さず dashboard へ（回答キーは開く直前に消す） */
      let st = null;
      try { st = await A.init(); } catch (_) { st = null; }
      if (st && st.user) {
        let acc = null;
        try { acc = await A.prepAccess(); } catch (_) { acc = null; }
        if (acc && acc.allowed) { openWorkspace(); return; }
      }
    }
    if (ans.done) showDone(); else show(ans.step);
  }
  boot();
})();
