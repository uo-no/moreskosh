/**
 * student-page.js — 学生の申告の画面（/account/student、キュー #600。#599 で /account に置いた欄を専用ページに移したもの）
 *
 * 申告のデータと仕組み（student_declarations・is_student()・account.js の student API）は #599 のまま。ここは画面の置き場所だけ。
 * 未ログインなら、/account のログインへ送る（ログイン後にこのページへ戻る）。
 * #594：/prep の案内から来たとき（?return=/prep/…）は、申告して学生の扱いになったら、そのまま /prep のその箇所へ戻る。
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const A = window.Account;

  /* 戻り先（#594）：/prep の画面だけを受け付ける（同じサイトのパス。//… や \ は不可） */
  function prepReturn() {
    const r = new URLSearchParams(location.search).get('return');
    return r && /^\/prep(\/|\?|$)/.test(r) && !/[\\\s]/.test(r) ? r : null;
  }
  const back = prepReturn();
  if (back) $('acct-back').href = back;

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
      if (back && d.student_until >= todayJst()) {
        st.textContent = `申告を受け付けています。${lastDay(d.graduation_ym)}まで、学生の扱いです。`;
        const a = document.createElement('a');
        a.href = back; a.id = 'acct-st-return'; a.textContent = '/prep に戻る';
        st.append(' ', a);
        return d;
      }
      st.textContent = d.student_until >= todayJst()
        ? `申告を受け付けています。${lastDay(d.graduation_ym)}まで、学生の扱いです。`
        : `申告の卒業年月（${d.graduation_ym.slice(0, 7)}）を過ぎたため、学生の扱いは終わっています。続けて学生の場合は、卒業年月を直してください。`;
    }
    return d;
  }
  $('acct-student-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = $('acct-st-save');
    busy(btn, true);
    try {
      const saved = await A.student.save({ school: $('acct-st-school').value, grade: $('acct-st-grade').value, ym: $('acct-st-ym').value });
      /* /prep の案内から来て、学生の扱いになったなら、そのまま /prep へ（#594） */
      if (back && saved && saved.student_until >= todayJst()) { msg('学生の申告を保存しました。/prep に戻ります。'); location.assign(back); return; }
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

  /* ───────── 起動 ───────── */
  const LOGIN = '/account?return=' + encodeURIComponent('/account/student' + (back ? '?return=' + encodeURIComponent(back) : ''));
  function show(st) {
    $('acct-loading').hidden = true;
    if (!(st && st.user)) { location.replace(LOGIN); return; }
    $('acct-in').hidden = false;
    loadStudent();
  }
  if (!A) { $('acct-loading').hidden = true; msg('アカウントの機能を読み込めませんでした。', true); return; }
  A.init().then((st) => {
    show(st);
    A.onChange(show);
  });
})();
