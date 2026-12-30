/**
 * account-page.js — アカウント設定の最小画面（/account、キュー #580）
 *
 * 置くもの：ログイン（Google／メールリンク）、ログアウト（この端末／全端末）、書き出し（#601：テキスト（.txt）・Word（.docx）・全部の控え（JSON））、退会（確認1段）。
 * 認証・保存の処理はすべて /assets/js/account.js（window.Account）に任せ、この画面は表示と操作の受け付けだけを持つ。
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const A = window.Account;

  /* 戻り先：?return=/pdf?url=… のような同じサイト内のパスだけを受け付ける */
  function returnPath() {
    const r = new URLSearchParams(location.search).get('return');
    if (!r || !/^\/(?!\/)/.test(r) || /^\/account(\/?|\?.*)$/.test(r)) return null;
    /* #769：「/\…」や「/<タブ>/…」を、ブラウザは別のサイトの URL（//…）として読む。同じサイトに解決されるものだけを通す */
    try { if (new URL(r, location.origin).origin !== location.origin) return null; } catch (_) { return null; }
    return r;
  }
  const back = returnPath();
  /* 戻るリンクは、アカウント配下の画面（/account/student）には向けない（未ログインだとこの画面へ戻ってきてしまうため） */
  if (back && !/^\/account\//.test(back)) $('acct-back').href = back;
  /* ログイン後の戻り先：戻り先があればそこへ、無ければこの画面へ */
  const afterLogin = back ? location.origin + back : location.origin + '/account';

  function msg(text, isErr) {
    const m = $('acct-msg');
    m.textContent = text || '';
    m.classList.toggle('err', !!isErr);
    m.hidden = !text;
  }
  function errText(e) {
    const code = (e && (e.code || e.error_code)) || '';
    if (code === 'invalid_email') return 'メールアドレスの形が正しくありません。';
    if (code === 'over_email_send_rate_limit' || (e && e.status === 429)) return '送信が続いたため、しばらく時間をおいてからお試しください。';
    if (code === 'invalid_ym') return '卒業年月は「2027-03」のような年と月で入力してください。';
    if (code === '23514') return '入力の内容を確かめてください（学校名・学年が空、または長すぎます）。';
    if (code === 'billing_not_configured' || code === 'live_billing_disabled') return 'お申し込みの受け付けは、まだ始まっていません。';
    if (code === 'already_subscribed') return 'すでにご利用プランが有効です。';
    if (code === 'student') return '学生の申告が有効なので、お申し込みは要りません（無料で使えます）。';
    if (code === 'monitor') return 'モニターとしてご利用中なので、お申し込みは要りません（無料で使えます）。';
    if (code === 'otp_expired') return 'ログイン用のリンクの期限が切れているか、すでに使われています。もう一度リンクを送ってください。';
    return 'うまくいきませんでした。時間をおいてもう一度お試しください。';
  }
  function busy(btn, on) { if (btn) btn.disabled = !!on; }

  function show(st) {
    $('acct-loading').hidden = true;
    const signedIn = !!(st && st.user);
    $('acct-signin').hidden = signedIn;
    $('acct-in').hidden = !signedIn;
    if (signedIn) {
      const via = (st.user.providers || []).map((p) => (p === 'google' ? 'Google' : p === 'email' ? 'メールリンク' : p)).join('・');
      $('acct-who').textContent = st.user.email + (via ? `（${via}）` : '');
      loadPdfs();
      loadStudentStatus();
      loadBilling();
      loadCredit();
      loadPastel();
      $('acct-target').value = A.getSaveTarget('prep');
      $('acct-shelf').value = window.ShelfLink.get();
      $('acct-chapter').value = window.ChapterLink.get();
      scrollToSection();
    } else {
      clearReset();
      $('acct-confirm').hidden = true;
      recClose(); recMsg('');
    }
  }

  /* ───────── ログイン ───────── */
  /* #878：方法選びは FishGate の案内と同じ共通部品。知らせはこの画面の上の帯（#acct-msg）に出す */
  if (A) window.LoginMethods.mount($('acct-methods'), { returnTo: afterLogin, prefix: 'acct', onMsg: msg });

  /* ───────── ログアウト ───────── */
  $('acct-out-local').addEventListener('click', async (ev) => {
    busy(ev.currentTarget, true);
    try { await A.signOut('local'); msg('この端末でログアウトしました。'); } catch (e) { msg(errText(e), true); }
    busy(ev.currentTarget, false);
  });
  $('acct-out-global').addEventListener('click', async (ev) => {
    busy(ev.currentTarget, true);
    try { await A.signOut('global'); msg('すべての端末でログアウトしました。'); } catch (e) { msg(errText(e), true); }
    busy(ev.currentTarget, false);
  });

  /* ───────── ご利用プラン（#594）：状態の表示・申し込み（Stripe の画面へ）・お支払いの管理と解約（Stripe のカスタマーポータルへ） ───────── */
  function ymd(iso) { const d = new Date(iso); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`; }
  async function loadBilling() {
    const st = $('acct-billing-status');
    const plans = $('acct-billing-plans');
    const manage = $('acct-billing-manage');
    let acc;
    try { acc = await A.prepAccess(); } catch (_) { acc = { allowed: false, reason: 'unknown' }; }
    let sub = acc.subscription || null;
    if (!sub && acc.reason !== 'subscription') { try { sub = await A.billing.get(); } catch (_) { /* 読めなくても表示は続ける */ } }
    plans.hidden = true; manage.hidden = true;
    if (acc.reason === 'trial') {
      /* #667：本人が始めた2週間無料トライアル。申し込みボタンは出さない（期限が過ぎたら下の「申し込み」の表示に自動で戻る） */
      st.textContent = `無料トライアル中です${acc.until ? `（${ymd(acc.until)}まで）` : ''}。カードの登録は要りません。終わったあとは月 ¥1,000 で続けられます。`;
      if (sub && sub.status && sub.status !== 'canceled') manage.hidden = false;
    } else if (acc.reason === 'monitor') {
      /* #665：運営者が付けた無料モニター。申し込みボタンは出さない（期限が過ぎたら下の「申し込み」の表示に自動で戻る） */
      st.textContent = `モニターとして、FishGate を無料で使えます${acc.until ? `（${ymd(acc.until)}まで）` : ''}。`;
      if (sub && sub.status && sub.status !== 'canceled') manage.hidden = false;  /* 付与の前からのサブスクを止められるように */
    } else if (acc.reason === 'student') {
      st.textContent = `学生の申告により、FishGate を無料で使えます${acc.until ? `（${ymd(acc.until)}まで）` : ''}。`;
      if (sub && sub.status && sub.status !== 'canceled') manage.hidden = false;  /* 申告の前からのサブスクを止められるように */
    } else if (acc.reason === 'subscription') {
      const p = A.billing.PLANS[sub && sub.plan];
      const end = sub && sub.current_period_end ? ymd(sub.current_period_end) : '';
      st.textContent = sub && sub.cancel_at_period_end
        ? `${p ? p.label + 'プラン' : 'ご利用プラン'}は解約の手続き済みです。${end ? end + 'まで' : '期間の終わりまで'} FishGate を使えます。その後も、持ち物の書き出しはできます。`
        : `${p ? p.label + 'プラン' : 'ご利用プラン'}をご利用中です${end ? `（次の更新：${end}）` : ''}。`;
      manage.hidden = false;
    } else if (acc.reason === 'unknown' || acc.reason === 'offline') {
      st.textContent = 'ご利用プランの状態を確かめられませんでした。時間をおいて開き直してください。';
    } else {
      st.textContent = sub && sub.status
        ? 'ご利用プランは終了しています。FishGate をまた使うには、もう一度申し込んでください。持ち物の書き出しは、このページからいつでもできます。'
        : 'FishGate は、ご利用プランでお使いいただけます。学生の方は、申告だけで無料です。';
      /* #667：トライアルの状態を同じ言い方で添える（始めるのは /prep の案内から） */
      if (acc.reason === 'none' && acc.trial === 'available') st.textContent += '2週間無料で試せます（FishGate を開くと始められます）。';
      else if (acc.reason === 'none' && acc.trial === 'used') st.textContent = '無料トライアルは終了しました。' + st.textContent;
      plans.hidden = false;
      if (sub && sub.status && ['past_due', 'unpaid', 'incomplete', 'paused'].includes(sub.status)) manage.hidden = false;
    }
  }
  function billingNotice() {
    const q = new URLSearchParams(location.search).get('billing');
    if (!q) return;
    const u = new URL(location.href); u.searchParams.delete('billing'); history.replaceState(null, '', u.pathname + u.search + u.hash);
    if (q === 'success') {
      msg('お申し込みを受け付けました。反映まで少しかかることがあります。');
      /* Stripe からの通知（webhook）が届くまで、少しの間だけ確かめ直す */
      let n = 0;
      const t = setInterval(async () => { n++; await loadBilling(); if (n >= 5 || !$('acct-billing-manage').hidden) clearInterval(t); }, 3000);
    } else if (q === 'cancel') msg('お申し込みは完了していません（お支払いは行われていません）。');
  }
  for (const [id, plan] of [['acct-buy-monthly', 'monthly'], ['acct-buy-yearly', 'yearly']]) {
    $(id).addEventListener('click', async (ev) => {
      busy(ev.currentTarget, true);
      try { await A.billing.checkout(plan); } catch (e) { msg(errText(e), true); busy(ev.currentTarget, false); }
    });
  }
  $('acct-portal').addEventListener('click', async (ev) => {
    busy(ev.currentTarget, true);
    try { await A.billing.portal(); } catch (e) { msg(errText(e), true); busy(ev.currentTarget, false); }
  });

  /* ───────── 学生の申告（#600：入力は /account/student）。#594 で「ご利用プラン」の欄の1行（状態＋申告・変更へのリンク）に畳んだ ───────── */
  function lastDayOf(ym) {  // 'YYYY-MM-DD'（月初）→ その月の末日（'YYYY年M月D日'）
    const [y, m] = ym.slice(0, 7).split('-').map(Number);
    return `${y}年${m}月${new Date(y, m, 0).getDate()}日`;
  }
  function todayJst() { return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10); }
  async function loadStudentStatus() {
    const st = $('acct-student-status');
    const link = $('acct-student-link');
    let d;
    try { d = await A.student.get(); } catch (_) { return; /* 静かに既定の文のまま */ }
    if (d) {
      st.textContent = d.student_until >= todayJst() ? `申告済み（${lastDayOf(d.graduation_ym)}まで）` : `期限切れ（卒業年月 ${d.graduation_ym.slice(0, 7)} を過ぎています）`;
      link.textContent = '変更・取り消し';
    } else {
      st.textContent = '未申告（学生の方は、申告だけで無料で使えます）';
      link.textContent = '申告する';
    }
  }

  /* ───────── 書き出し（#601：テキストで／Word で／全部の控え（JSON）の3つ） ───────── */
  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  function stamp() {
    const d = new Date();
    return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  }
  /* 3つの形（#601）。読み返せる形は .txt と Word（.docx。中身は同じ：自分のメモと自分の訳文を箇所ごとに）、全部の控えは JSON。
     書き出しの欄と、退会の確認の中（#594：消す前に書き出せます）の両方のボタン（data-export）が同じ処理を使う */
  async function runExport(kind) {
    const data = await A.exportData();
    /* #831：PasteL の引用に、書誌・翻訳状態・訳文を足す（読めなかった分は番号と状態のまま） */
    if (data.pastel) {
      data.pastel = await window.PastelCollection.expand(window.PastelIndex, data.pastel, (f) => fetch(`/assets/data/pastel/${f}.json`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }));
      data.pastel_notice = '引用の訳文（pastel の quotes の ja と、collected のうち kind が pastel の body）は、' + window.AccountExport.PASTEL_SOURCE + 'CC BY-SA 4.0 が及ぶのは、この訳文だけです。';
    }
    if (kind === 'json') download(`moreskosh-account-${stamp()}.json`, JSON.stringify(data, null, 2), 'application/json');
    /* 先頭に BOM：Windows のメモ帳が UTF-8 と判る */
    else if (kind === 'txt') download(`moreskosh-notes-${stamp()}.txt`, '\uFEFF' + window.AccountExport.toText(data), 'text/plain;charset=utf-8');
    else if (kind === 'docx') download(`moreskosh-notes-${stamp()}.docx`, window.AccountExport.toDocx(data), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  }
  for (const btn of document.querySelectorAll('[data-export]')) {
    btn.addEventListener('click', async () => {
      busy(btn, true);
      try { await runExport(btn.dataset.export); } catch (e) { msg(errText(e), true); }
      busy(btn, false);
    });
  }
  async function loadPdfs() {
    const ul = $('acct-pdfs');
    ul.textContent = '';
    ul.hidden = true;
    let rows;
    try { rows = await A.pdfHistory.list(); } catch (_) { return; }
    const withFile = rows.filter((r) => r.pdf_path);
    if (!withFile.length) return;
    for (const r of withFile) {
      const li = document.createElement('li');
      const when = new Date(r.created_at).toLocaleString('ja-JP');
      const label = document.createElement('span');
      label.textContent = `${when}　${r.target_label}`;
      const a = document.createElement('a');
      if (A.pdfHistory.isBooklet(r)) {
        /* #591：保存してあるのは冊子の印刷用 HTML。/pdf の「保存した冊子」から開いて印刷（PDF 保存）する */
        a.href = '/pdf';
        a.textContent = '/pdf で開いて印刷';
      } else {
        a.href = '#';
        a.textContent = 'PDF をダウンロード';
        a.addEventListener('click', async (ev) => {
          ev.preventDefault();
          try { location.href = await A.pdfHistory.downloadUrl(r.pdf_path); } catch (e) { msg(errText(e), true); }
        });
      }
      li.append(label, a);
      ul.appendChild(li);
    }
    ul.hidden = false;
  }

  /* ───────── MakePDF のページ分（#635）：残高・累計の支払い・使い放題・購入と使用の履歴。読めなければ静かに「確かめられませんでした」 ───────── */
  const CU = window.PdfCreditUi;
  let creditNow = null;
  async function loadCredit() {
    const bal = $('acct-credit-balance'), paid = $('acct-credit-paid'), unl = $('acct-credit-unlimited'), ul = $('acct-credit-history');
    if (!A.pdfCredits || !CU) { $('acct-credit').hidden = true; return; }
    const st = await A.pdfCredits.status();
    creditNow = st;
    if (!st) {
      bal.textContent = '残高を確かめられませんでした。時間をおいて開き直してください。';
      paid.textContent = '—'; unl.textContent = '—'; ul.hidden = true;
      return;
    }
    bal.textContent = `${st.balance}ページ分`;
    paid.textContent = CU.yen(st.yen_paid) + '（税込）';
    unl.textContent = st.unlimited ? '使い放題です（有料分は引きません）' : `いいえ（お支払いの累計が ${CU.yen(A.pdfCredits.UNLIMITED_AT_YEN)} に達すると、使い放題になります）`;
    $('acct-credit-buy').hidden = !!st.unlimited || !CU.PURCHASE_LINKS_VISIBLE; // 購入再開まで隠す（#673）
    let rows = [];
    try { rows = await A.pdfCredits.history(30); } catch (_) { /* 履歴が読めなくても残高は出す */ }
    ul.textContent = '';
    for (const r of rows) {
      const li = document.createElement('li');
      const t = document.createElement('span');
      t.textContent = CU.historyLine(r);
      const d = document.createElement('time');
      d.dateTime = r.created_at;
      d.textContent = new Date(r.created_at).toLocaleString('ja-JP');
      li.append(t, d);
      ul.appendChild(li);
    }
    ul.hidden = rows.length === 0;
  }

  /* ───────── FishGate の記録を全部消す（#768。退会とは別。自分の訳文・ハイライト・保存した探し方は残す） ───────── */
  const RECORD_KINDS = ['word_card', 'memo', 'parallel', 'xref', 'search', 'passage', 'pastel'];
  function recMsg(text) { const m = $('acct-rec-msg'); m.textContent = text || ''; m.hidden = !text; }
  function recClose() { $('acct-rec-confirm').hidden = true; $('acct-rec-delete').hidden = false; }
  $('acct-rec-delete').addEventListener('click', async (ev) => {
    const open = ev.currentTarget;
    const count = $('acct-rec-count'), go = $('acct-rec-go');
    recMsg(''); open.hidden = true; go.disabled = true;
    count.textContent = '記録を確かめています…';
    $('acct-rec-confirm').hidden = false; $('acct-rec-cancel').focus();
    try {
      /* 利用が終わっていると、記録は読めも消せもしない（RLS）。0件と取り違えないよう、先に確かめる */
      const acc = await A.prepAccess();
      if (!acc.allowed) { count.textContent = 'FishGate のご利用中でないため、記録は消せません。書き出しはできます。すべて消すには退会してください。'; return; }
      const n = (await A.collected.listAll()).filter((r) => RECORD_KINDS.includes(r.kind)).length;
      const d = ((await A.placeDrafts.list()) || []).length;   /* #935：中心命題・書き出しの選択だけがあるときも消せる */
      const w = (await A.prepWorkspaces.withDraft()).size;   /* #958：ワークスペースの分。移した元の行（place_drafts）と重なるので、足さずに多いほうを示す */
      const also = d || w ? '中心命題・アウトラインと書き出しの選択' : '', many = w ? `${w}件のワークスペースの分` : `${d}箇所分`;
      count.textContent = n ? `記録を${n >= 1000 ? '1000件以上' : n + '件'}${also && `と、${also}（${many}）を`}、すべて消します。` : also ? `${also}（${many}）を消します。記録はありません。` : '消せる記録はありません。';
      go.disabled = !n && !d && !w;
    } catch (e) { count.textContent = '記録を確かめられませんでした。時間をおいてもう一度お試しください。'; }
  });
  $('acct-rec-cancel').addEventListener('click', () => { recClose(); $('acct-rec-delete').focus(); });
  $('acct-rec-go').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    busy(btn, true);
    try {
      const n = await A.collected.removeAllRecords();
      recClose();
      recMsg(n ? `記録を${n}件消しました。` : '中心命題・アウトラインと書き出しの選択を消しました。');
    } catch (e) { $('acct-rec-count').textContent = '消せませんでした。接続を確かめて、もう一度お試しください。'; busy(btn, false); }
  });

  /* ───────── 見たもの（閲覧履歴）だけを全部消す（#934。記録・続きからと履歴は残す） ───────── */
  function seenMsg(text) { const m = $('acct-seen-msg'); m.textContent = text || ''; m.hidden = !text; }
  function seenClose() { $('acct-seen-confirm').hidden = true; $('acct-seen-delete').hidden = false; }
  $('acct-seen-delete').addEventListener('click', async (ev) => {
    const open = ev.currentTarget;
    const count = $('acct-seen-count'), go = $('acct-seen-go');
    seenMsg(''); open.hidden = true; go.disabled = true;
    count.textContent = '見たものを確かめています…';
    $('acct-seen-confirm').hidden = false; $('acct-seen-cancel').focus();
    try {
      /* 記録と同じく、利用が終わっていると読めも消せもしない（RLS） */
      const acc = await A.prepAccess();
      if (!acc.allowed) { count.textContent = 'FishGate のご利用中でないため、見たものは消せません。書き出しはできます。すべて消すには退会してください。'; return; }
      const n = await A.viewed.count();
      count.textContent = n ? `見たものを${n}件、すべて消します。` : '消せる「見たもの」はありません。';
      go.disabled = !n;
    } catch (e) { count.textContent = '見たものを確かめられませんでした。時間をおいてもう一度お試しください。'; }
  });
  $('acct-seen-cancel').addEventListener('click', () => { seenClose(); $('acct-seen-delete').focus(); });
  $('acct-seen-go').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    busy(btn, true);
    try {
      const n = await A.viewed.removeAll();
      seenClose();
      seenMsg(`見たものを${n}件消しました。`);
    } catch (e) { $('acct-seen-count').textContent = '消せませんでした。接続を確かめて、もう一度お試しください。'; busy(btn, false); }
  });
  /* /account#records・#fishgate で来たときは、その欄まで送る（欄はログインの確認の後に出るので、ここで送る） */
  let toSection = ['#records', '#fishgate', '#pastel'].includes(location.hash) ? location.hash.slice(1) : null;
  function scrollToSection() {
    if (!toSection) return;
    const id = toSection;
    toSection = null;
    requestAnimationFrame(() => $(id).scrollIntoView());
  }

  /* ───────── PasteL で貼った文（#831）：1件ずつ・まとめて消す。確認は欄の中の1つを使い回す ───────── */
  const PASTEL_STEP = 20;
  const pastelBox = { rows: [], shown: PASTEL_STEP, target: null };
  function pastelSay(text) { const m = $('acct-pastel-msg'); m.textContent = text || ''; m.hidden = !text; }
  function pastelName(r) {
    const b = SB_BOOKS.nt.concat(SB_BOOKS.ot).find((x) => x.key === r.book);
    return window.PastelCollection.placeText(r, b ? b.name : r.book);
  }
  function pastelDraw() {
    const ul = $('acct-pastel-list'), P = pastelBox;
    ul.textContent = '';
    for (const r of P.rows.slice(0, P.shown)) {
      const li = document.createElement('li'), t = document.createElement('span'), row = document.createElement('div'), b = document.createElement('button');
      t.textContent = `${new Date(r.created_at).toLocaleString('ja-JP')}　${pastelName(r)}　${r.head}`;
      row.className = 'acct-row';
      b.type = 'button'; b.className = 'app-btn app-btn--sm'; b.textContent = '削除'; b.dataset.id = r.id;
      b.setAttribute('aria-label', `${pastelName(r)}を削除`);
      row.append(b); li.append(t, row); ul.append(li);
    }
    ul.hidden = !P.rows.length;
    $('acct-pastel-more').hidden = P.rows.length <= P.shown;
    $('acct-pastel-delete').hidden = !P.rows.length;
    $('acct-pastel-confirm').hidden = true;
  }
  async function loadPastel() {
    $('pastel').hidden = true;
    let rows;
    try { rows = await A.pastel.list(); } catch (_) { return; }
    if (!rows) return;   /* 保存先の表がまだ無い */
    Object.assign(pastelBox, { rows, shown: PASTEL_STEP, target: null });
    pastelSay(rows.length ? '' : 'まだありません。');
    pastelDraw();
    $('pastel').hidden = false;
    if (location.hash === '#pastel') requestAnimationFrame(() => $('pastel').scrollIntoView());
  }
  function pastelAsk(target) {
    pastelBox.target = target;
    pastelSay('');
    $('acct-pastel-ask').textContent = (target === 'all' ? `貼った文を${pastelBox.rows.length}件、すべて消します。` : `${pastelName(target)}（${new Date(target.created_at).toLocaleString('ja-JP')}）を消します。`) + '消すと元に戻せません。';
    $('acct-pastel-delete').hidden = true;
    $('acct-pastel-confirm').hidden = false;
    $('acct-pastel-cancel').focus();
  }
  $('acct-pastel-list').addEventListener('click', (ev) => { const b = ev.target.closest('[data-id]'); if (b) pastelAsk(pastelBox.rows.find((r) => r.id === b.dataset.id)); });
  $('acct-pastel-more').addEventListener('click', () => { pastelBox.shown += PASTEL_STEP; pastelDraw(); });
  $('acct-pastel-delete').addEventListener('click', () => pastelAsk('all'));
  $('acct-pastel-cancel').addEventListener('click', pastelDraw);
  $('acct-pastel-go').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget, t = pastelBox.target;
    busy(btn, true);
    try {
      if (t === 'all') await A.pastel.removeAll(); else await A.pastel.remove(t.id);
      pastelBox.rows = t === 'all' ? [] : pastelBox.rows.filter((r) => r !== t);
      pastelDraw();
      pastelSay('消しました。');
    } catch (_) { pastelDraw(); pastelSay('消せませんでした。接続を確かめて、もう一度お試しください。'); }
    busy(btn, false);
  });

  /* ───────── FishGate の保存先（#770：ホームのメニューから移した。意味と動作は同じ） ───────── */
  $('acct-target').addEventListener('change', (ev) => { A.setSaveTarget('prep', ev.target.value); });

  /* ───────── 本棚で開く（#839）：ワークスペースの「本棚で開く」の行き先。既定は「使わない」（ボタンを出さない） ───────── */
  $('acct-shelf').addEventListener('change', (ev) => { window.ShelfLink.set(ev.target.value); });
  window.ShelfLink.link(() => { $('acct-shelf').value = window.ShelfLink.get(); });
  /* #945：章全体 ↗ の行き先。既定は「なし」（入口を出さない） */
  $('acct-chapter').addEventListener('change', (ev) => { window.ChapterLink.set(ev.target.value); });
  window.ChapterLink.link(() => { $('acct-chapter').value = window.ChapterLink.get(); });

  /* ───────── 続きからと履歴を消す（#740。#770：ホームから移した） ─────────
     消すのは保存してある「最後の箇所」と「履歴」だけ（アカウントと端末）。記録と自分の訳文は消えない */
  const PP = window.PrepPlaces;
  let clearUndo = null;
  function clearSay(text) {
    const m = $('acct-clear-msg');
    m.textContent = text || '';
    m.hidden = !text;
    $('acct-clear-undo').hidden = !clearUndo;
  }
  function clearClose() { $('acct-clear-confirm').hidden = true; $('acct-clear').hidden = false; }
  function clearReset() { clearUndo = null; clearClose(); clearSay(''); }
  $('acct-clear').addEventListener('click', (ev) => {
    ev.currentTarget.hidden = true;
    $('acct-clear-msg').hidden = true;
    $('acct-clear-undo').hidden = true;
    $('acct-clear-confirm').hidden = false;
    $('acct-clear-cancel').focus();
  });
  $('acct-clear-cancel').addEventListener('click', () => { clearClose(); clearSay($('acct-clear-msg').textContent); $('acct-clear').focus(); });
  $('acct-clear-go').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    busy(btn, true);
    let text;
    try {
      clearUndo = await PP.clear(A);
      text = '消しました。記録と手元の訳は残っています。';
    } catch (_) {
      clearUndo = null;
      text = '消せませんでした。接続を確かめて、もう一度お試しください。';
    }
    busy(btn, false);
    clearClose();
    clearSay(text);
  });
  $('acct-clear-undo').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    busy(btn, true);
    let text;
    try {
      await PP.restore(A, clearUndo);
      clearUndo = null;
      text = '元に戻しました。';
    } catch (_) {
      text = '元に戻せませんでした。接続を確かめて、もう一度お試しください。';
    }
    busy(btn, false);
    clearSay(text);
  });

  /* ───────── 退会（確認1段） ───────── */
  $('acct-delete').addEventListener('click', async () => {
    $('acct-confirm').hidden = false; $('acct-delete-go').focus();
    /* 未使用のページ分があるときは、削除すると消えることを、残高とともに明示する（#635） */
    let st = creditNow;
    try { if (A.pdfCredits) st = (await A.pdfCredits.status()) || creditNow; } catch (_) { /* 前に読めた値で */ }
    const w = CU ? CU.deleteWarn(st) : null;
    $('acct-delete-credit').textContent = w || '';
    $('acct-delete-credit').hidden = !w;
  });
  $('acct-delete-cancel').addEventListener('click', () => { $('acct-confirm').hidden = true; });
  $('acct-delete-go').addEventListener('click', async (ev) => {
    busy(ev.currentTarget, true);
    try { await A.deleteAccount(); msg('退会しました。アカウントと預かったデータをすべて削除しました。'); } catch (e) {
      /* #594：続いているご利用プランがあれば、DB 側が退会を止める（課金だけが残る事態を防ぐ） */
      msg(/subscription active/.test((e && e.message) || '') ? 'ご利用プランが続いています。先に「お支払いの管理・解約」で解約してから退会してください。' : errText(e), true);
    }
    busy(ev.currentTarget, false);
  });

  /* ───────── 起動 ───────── */
  if (!A) { msg('アカウントの機能を読み込めませんでした。', true); return; }
  A.init().then((st) => {
    const err = A.takeAuthError();
    if (err) msg(errText({ code: err.code }), true);
    else if (A.takeIdleExpiredNotice()) msg('30日間お使いがなかったため、ログアウトしました。もう一度ログインしてください。');
    show(st);
    if (st && st.user) billingNotice();
    if (st && st.user) importHighlights();
    A.onChange(show);
  });
  /* #692：ログインしたとき、この端末のハイライトのうち未取り込みのものをアカウントへ取り込み、件数を1回だけ知らせる（highlight-sync.js）。
     取り込むものが無ければ何も出さない。失敗はその旨を出す（取り込んだことにしない。次に開いたときにもう一度試す） */
  async function importHighlights() {
    const HS = window.HighlightSync;
    if (!HS) return;
    const r = await HS.importLocal(A);
    if (r.message) msg(r.message);
    else if (r.error) msg('この端末のハイライトを、アカウントへ取り込めませんでした。次に開いたときにもう一度試します。', true);
  }
})();
