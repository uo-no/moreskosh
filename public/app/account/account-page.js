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
    if (!r || !/^\/(?!\/)/.test(r) || /^\/account(\/|\?|$)/.test(r)) return null;
    return r;
  }
  const back = returnPath();
  if (back) $('acct-back').href = back;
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
      loadStudent();
    } else {
      $('acct-confirm').hidden = true;
      if ($('acct-email-form').hidden) $('acct-email-open').hidden = false;
    }
  }

  /* ───────── ログイン ───────── */
  $('acct-google').addEventListener('click', async (ev) => {
    busy(ev.currentTarget, true);
    try { await A.signInWithGoogle(afterLogin); } catch (e) { msg(errText(e), true); busy(ev.currentTarget, false); }
  });
  /* メール欄は「メールでログイン」を押したときだけ、同じ画面の中に出す */
  $('acct-email-open').addEventListener('click', (ev) => {
    $('acct-email-form').hidden = false;
    ev.currentTarget.hidden = true;
    ev.currentTarget.setAttribute('aria-expanded', 'true');
    $('acct-email').focus();
  });
  $('acct-email-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = $('acct-email-go');
    busy(btn, true);
    try {
      await A.signInWithEmail($('acct-email').value, afterLogin);
      msg('ログイン用のリンクを送りました。メールを開いてリンクを押してください（15分間・1回だけ有効）。');
    } catch (e) { msg(errText(e), true); }
    busy(btn, false);
  });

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

  /* ───────── 学生の申告（#599）：申告・変更・取り消し。学生の扱いは卒業月の末日まで ───────── */
  function lastDay(ym) {  // 'YYYY-MM-DD'（月初）→ その月の末日の表示（'YYYY年M月D日'）
    const [y, m] = ym.slice(0, 7).split('-').map(Number);
    return `${y}年${m}月${new Date(y, m, 0).getDate()}日`;
  }
  function todayJst() { return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10); }
  async function loadStudent() {
    const st = $('acct-student-status');
    let d;
    try { d = await A.student.get(); } catch (_) { st.hidden = true; return; }
    $('acct-st-school').value = d ? d.school : '';
    $('acct-st-grade').value = d ? d.grade : '';
    $('acct-st-ym').value = d ? d.graduation_ym.slice(0, 7) : '';
    $('acct-st-save').textContent = d ? '申告を変更する' : '申告する';
    $('acct-st-cancel').hidden = !d;
    st.hidden = !d;
    if (d) {
      st.textContent = d.student_until >= todayJst()
        ? `申告を受け付けています。${lastDay(d.graduation_ym)}まで、学生の扱いです。`
        : `申告の卒業年月（${d.graduation_ym.slice(0, 7)}）を過ぎたため、学生の扱いは終わっています。続けて学生の場合は、卒業年月を直してください。`;
    }
  }
  $('acct-student-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = $('acct-st-save');
    busy(btn, true);
    try {
      await A.student.save({ school: $('acct-st-school').value, grade: $('acct-st-grade').value, ym: $('acct-st-ym').value });
      await loadStudent();
      msg('学生の申告を保存しました。');
    } catch (e) { msg(errText(e), true); }
    busy(btn, false);
  });
  $('acct-st-cancel').addEventListener('click', async (ev) => {
    busy(ev.currentTarget, true);
    try {
      await A.student.cancel();
      await loadStudent();
      msg('学生の申告を取り消しました。');
    } catch (e) { msg(errText(e), true); }
    busy(ev.currentTarget, false);
  });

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
  $('acct-export').addEventListener('click', async (ev) => {
    busy(ev.currentTarget, true);
    try {
      const data = await A.exportData();
      download(`moreskosh-account-${stamp()}.json`, JSON.stringify(data, null, 2), 'application/json');
    } catch (e) { msg(errText(e), true); }
    busy(ev.currentTarget, false);
  });
  /* #601：読み返せる形は .txt と Word（.docx）。中身はどちらも同じ（自分のメモと自分の訳文を箇所ごとに） */
  $('acct-export-txt').addEventListener('click', async (ev) => {
    busy(ev.currentTarget, true);
    try {
      const data = await A.exportData();
      /* 先頭に BOM：Windows のメモ帳が UTF-8 と判る */
      download(`moreskosh-notes-${stamp()}.txt`, '\uFEFF' + window.AccountExport.toText(data), 'text/plain;charset=utf-8');
    } catch (e) { msg(errText(e), true); }
    busy(ev.currentTarget, false);
  });
  $('acct-export-docx').addEventListener('click', async (ev) => {
    busy(ev.currentTarget, true);
    try {
      const data = await A.exportData();
      download(`moreskosh-notes-${stamp()}.docx`, window.AccountExport.toDocx(data), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    } catch (e) { msg(errText(e), true); }
    busy(ev.currentTarget, false);
  });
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

  /* ───────── 退会（確認1段） ───────── */
  $('acct-delete').addEventListener('click', () => { $('acct-confirm').hidden = false; $('acct-delete-go').focus(); });
  $('acct-delete-cancel').addEventListener('click', () => { $('acct-confirm').hidden = true; });
  $('acct-delete-go').addEventListener('click', async (ev) => {
    busy(ev.currentTarget, true);
    try { await A.deleteAccount(); msg('退会しました。アカウントと預かったデータをすべて削除しました。'); } catch (e) { msg(errText(e), true); }
    busy(ev.currentTarget, false);
  });

  /* ───────── 起動 ───────── */
  if (!A) { msg('アカウントの機能を読み込めませんでした。', true); return; }
  A.init().then((st) => {
    const err = A.takeAuthError();
    if (err) msg(errText({ code: err.code }), true);
    else if (A.takeIdleExpiredNotice()) msg('30日間お使いがなかったため、ログアウトしました。もう一度ログインしてください。');
    show(st);
    A.onChange(show);
  });
})();
