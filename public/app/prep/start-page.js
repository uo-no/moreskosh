/*
 * start-page.js — FishGate のはじめの3問（/prep/start、キュー #668）
 *
 * LP の CTA「あなただけのワークスペースをつくろう」の行き先。登録なしで3問に答え、完成したワークスペースの要約を見せ、
 * 「保存して、2週間無料ではじめる」で登録（既存の Google／メールリンク）→ 「2週間無料ではじめる」（#667 の start_trial）→ dashboard。
 *
 * 回答は端末内（localStorage の prep_start_answers_v1）だけに置く。登録前はどこにも送らない。回答時刻は持たない。
 * 回答は、ワークスペースの構成（compare_config_v1）の mats・read・insp へ変換して書く（形は app/compare/compare-page.js の loadConfig が読む形）。
 *   mats の並び：ギリシャ語 → 日本語 → 英語 → その他（スウェーデン語・スペイン語）。read の初期値はギリシャ語、無ければ選んだ訳の先頭。
 *   Q3：語義を確かめる → insp.tab='dict'／使い方の分布まで見る → insp.tab='dist'・insp.dist='author'。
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
  function defaults() { return { v: 1, step: 1, langs: ['ja', 'grc'], others: [], imp: null, look: null, done: false, applied: false }; }
  function readAnswers() {
    let o = null;
    try { o = JSON.parse(localStorage.getItem(ANS_KEY) || 'null'); } catch (_) { o = null; }
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    const d = defaults();
    d.step = [1, 2, 3].includes(o.step) ? o.step : 1;
    d.langs = Array.isArray(o.langs) ? o.langs.filter((x, i, a) => LANGS.includes(x) && a.indexOf(x) === i) : d.langs;
    d.others = Array.isArray(o.others) ? o.others.filter((x, i, a) => OTHERS.includes(x) && a.indexOf(x) === i) : [];
    d.imp = o.imp === 'yes' || o.imp === 'later' ? o.imp : null;
    d.look = o.look === 'dict' || o.look === 'dist' ? o.look : null;
    d.done = o.done === true && d.langs.length > 0 && d.imp !== null && d.look !== null;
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
    const insp = a.look === 'dist' ? { tab: 'dist', dist: 'author', distPicked: true } : { tab: 'dict' };
    return { mats, read: mats.includes('greek') ? 'greek' : (mats[0] || null), insp };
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
    document.title = which === 'done' ? 'FishGate：ワークスペースができました' : `FishGate：はじめの3問（${which} / 3）`;
    if (which !== 'done') {
      $('st-back').hidden = which === 1;
      $('st-next').textContent = which === 3 ? 'ワークスペースをつくる' : '進む';
      renderStep(which);
    }
  }
  function msg(id, text, err) { const el = $(id); el.textContent = text || ''; el.classList.toggle('err', !!err); }

  function renderStep(n) {
    if (n === 1) {
      document.querySelectorAll('input[name=lang]').forEach((i) => { i.checked = ans.langs.includes(i.value); });
      document.querySelectorAll('input[name=other]').forEach((i) => { i.checked = ans.others.includes(i.value); });
      $('st-other').hidden = !ans.langs.includes('other');
    } else if (n === 2) {
      document.querySelectorAll('input[name=imp]').forEach((i) => { i.checked = ans.imp === i.value; });
    } else {
      document.querySelectorAll('input[name=look]').forEach((i) => { i.checked = ans.look === i.value; });
      $('st-overwrite').hidden = true;
    }
    syncNext();
  }
  function syncNext() {
    const n = ans.step;
    let ok = true, why = '';
    if (n === 1) { ok = ans.langs.length > 0; why = ok ? '' : '使う言語を1つ以上選んでください。'; }
    if (n === 2) { ok = ans.imp !== null; why = ok ? '' : 'どちらかを選んでください。'; }
    if (n === 3) { ok = ans.look !== null; why = ok ? '' : 'どちらかを選んでください。'; }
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
  document.querySelectorAll('input[name=imp]').forEach((i) => i.addEventListener('change', () => { ans.imp = i.value; saveAnswers(ans); syncNext(); }));
  document.querySelectorAll('input[name=look]').forEach((i) => i.addEventListener('change', () => { ans.look = i.value; $('st-overwrite').hidden = true; pendingTarget = null; saveAnswers(ans); syncNext(); }));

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
  $('st-redo').addEventListener('click', () => { ans.done = false; ans.step = 1; saveAnswers(ans); show(1); });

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
    if (tab === 'dist') out.push('分布');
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
