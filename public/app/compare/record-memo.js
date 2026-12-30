/**
 * record-memo.js — 「＋ 記録する」のポップアップの共通部分（キュー #883）。window.RecordMemo を公開する。
 *
 * 「＋ 記録する」はどの入口でも、対象の情報・メモ欄・「保存」1つのシートを通る。保存を押すまで何も送らない。
 * ここに置くのは、ワークスペース（compare-page.js）と Greekn（fishgate-link.js）で同じでなければならないものだけ：
 *   ・メモの持ち方と、記録＋メモの保存（save）
 *   ・シートの HTML（sheetHtml）と、閉じる・Esc・Tab・入力の盤の扱い（bind）。見た目は css/record-sheet.css
 *
 * メモの持ち方：
 *   語カード（word_card）  … 記録の行の body（#876）。DB が受け付けないときだけ、節のメモとして別の行に保存する。
 *   それ以外（並行箇所・相互参照・検索のヒット・節）… これらの行は body にメモを持てない（DB の制約。検索は要約が入っている）ので、
 *     起点の節のメモ（memo）を別の行に作る。どの記録のメモかは、メモの行の citation（記録した箇所の表記。節の記録ではその節の表記）で結ぶ。
 *     citation の無いメモ（「N節にメモ」・記録の面から書いたもの）は、この結び付けの対象にしない。
 */
(function (root) {
  'use strict';

  const CD = () => root.CompareData;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isWord = (row) => row.kind === 'word_card';
  const trim = (s) => String(s == null ? '' : s).replace(/^\s+|\s+$/g, '');

  /* ───────── メモの結び付け ───────── */
  const tagOf = (row) => CD().memoTag(row);
  /* 記録 row に付けたメモの行（語カードは記録の行そのものが持つので null） */
  function memoOf(items, row) {
    if (isWord(row)) return null;
    const tag = tagOf(row);
    return (items || []).filter((x) => x.kind === 'memo' && x.citation === tag && x.book === row.book
      && Number(x.chapter) === Number(row.chapter) && Number(x.verse) === Number(row.verse)).pop() || null;
  }
  /* いま付いているメモの文（無ければ ''） */
  function textOf(items, rec) {
    if (!rec) return '';
    if (isWord(rec)) return rec.body || '';
    const m = memoOf(items, rec);
    return m ? m.body : '';
  }
  const doneLabel = (items, rec) => (textOf(items, rec) ? '記録済み・メモを直す' : '記録済み・メモを足す');

  /* ───────── 保存 ───────── */
  /* 語の記録にメモを付けられない DB（制約を緩める SQL の実行前）か */
  const isShapeError = (e) => !!e && String(e.code) === '23514';
  /* 記録 row（was＝既にある同じ記録）とメモ text を保存する。
       put(row)・drop(id)：保存できた・消した行を手元の一覧にそろえる。made：作った行を順に積む（途中で失敗しても呼び出し側に残る。先頭は記録そのもの）
     戻り値 { rec, changed, split }：changed＝既にある記録のメモが変わった、split＝語のメモを節のメモとして保存した */
  async function save({ collected, items, row, was, text, put, drop, made }) {
    /* #953：メモの行の範囲は、付ける相手の記録 of と同じにする（記録だけ見えてメモが見えない範囲を作らない） */
    const note = (of, extra) => collected.add(Object.assign(CD().noteRow('memo', { book: row.book, ch: row.chapter }, row.verse, row.verse, text), of.place_from == null ? {} : { place_from: of.place_from, place_to: of.place_to }, of.workspace_id ? { workspace_id: of.workspace_id } : {}, extra));
    const add = async (p) => { const x = await p; put(x); made.push(x); return x; };
    text = trim(text);
    if (text === textOf(items, was) && was) return { rec: was, changed: false, split: false };
    if (isWord(row)) {
      try {
        if (was) Object.assign(was, await collected.update(was.id, { body: text || null }));
        else was = await add(collected.add(text ? Object.assign({}, row, { body: text }) : row));
      } catch (e) {
        if (!isShapeError(e) || !text) throw e;
        if (!was) was = await add(collected.add(row));
        await add(note(was));
        return { rec: was, changed: true, split: true };
      }
      return { rec: was, changed: true, split: false };
    }
    const rec = was || await add(collected.add(row));
    const memo = memoOf(items, rec);   /* 既にある記録のメモは、その記録の結び付けで探す（語を持たない以前の「調べる」の行。#921） */
    if (memo && text) { if (text !== memo.body) Object.assign(memo, await collected.update(memo.id, { body: text })); }
    else if (memo) { await collected.remove(memo.id); drop(memo.id); }
    else if (text) await add(note(rec, { citation: tagOf(rec) }));
    return { rec, changed: true, split: false };
  }

  /* ───────── シート ───────── */
  function sheetHtml({ title, info = '', place, save: label, note, close }) {
    return '<div class="cmp-memo-bg" data-memo="close"></div>'
      + '<div class="cmp-memo-p" role="dialog" aria-modal="true" aria-labelledby="cmp-memo-h" tabindex="-1">'
      + `<div class="cmp-memo-top"><h2 id="cmp-memo-h">${esc(title)}</h2><button type="button" class="cmp-ibtn app-btn app-btn--ghost app-btn--icon" data-memo="close" aria-label="メモを閉じる" title="閉じる（書きかけは残ります）">${close}</button></div>${info}`
      + `<textarea class="cmp-mine-in cmp-memo-in app-input" rows="4" maxlength="${CD().COLLECT_BODY_MAX}" aria-label="メモの本文（自分で書いたもの）" placeholder="${esc(place)}"></textarea>`
      + '<p class="cmp-memo-msg" role="status" hidden></p>'
      + `<button type="button" class="cmp-btn cmp-btn-primary cmp-memo-save app-btn app-btn--primary" data-memo="save">${esc(label)}</button><p class="cmp-memo-note">${esc(note)}</p></div>`;
  }
  /* 記録の対象が箇所のときの情報（箇所名・どこから記録するか・本文の冒頭。冒頭は後から .cmp-memo-snip に入れる） */
  const placeInfoHtml = (name, from) => `<div class="cmp-memo-w is-place"><p class="cmp-memo-pl">${esc(name)}</p>${from ? `<p class="cmp-memo-from">${esc(from)}</p>` : ''}<p class="cmp-memo-snip"></p></div>`;
  const PLACE_NEW = 'メモ（空のままでも記録できます）', PLACE_DONE = '気づいたことを書く';
  /* メモが別の行になる記録では、入る場所をシートに書く */
  const destNote = (row) => (isWord(row) ? 'アカウントに保存' : `アカウントに保存（メモは${Number(row.verse)}節の「自分のメモ」に入ります）`);

  /* シートの操作（要素は使い回す。1回だけ呼ぶ）。fit() は開いた直後に呼ぶ */
  function bind(el, { onClose, onSave, onInput }) {
    /* 文字入力の盤が出ている間は、隠れる下の分（--memo-kb）と、画面が上へ送られた分（--memo-top。#902）を除いた所にシートを置く */
    const vv = root.visualViewport;
    const fit = () => {
      if (!vv || el.hidden) return;
      el.style.setProperty('--memo-kb', `${Math.max(0, Math.round(root.innerHeight - vv.height - vv.offsetTop))}px`);
      el.style.setProperty('--memo-top', `${Math.max(0, Math.round(vv.offsetTop))}px`);
      /* #933：盤が出ている＝見えている高さがレイアウトより大きく縮んでいる（指で広げただけの分は scale で戻して除く）。
         このときはスマホ縦の CSS が、下端に Safari のアドレス表示の分を空けて上に寄せる */
      el.style.setProperty('--memo-vh', `${Math.round(vv.height)}px`);
      el.classList.toggle('is-kb', vv.height * (vv.scale || 1) < Math.max(root.innerHeight, document.documentElement.clientHeight) - 120);
    };
    if (vv) {
      vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
      /* iOS Safari は盤を閉じたときに resize が来ないことがある（#711 と同じ）。焦点の出入りの後にも測り直す */
      const refit = () => [120, 350, 700].forEach((ms) => setTimeout(fit, ms));
      el.addEventListener('focusin', refit); el.addEventListener('focusout', refit);
    }
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-memo]');
      if (!b) return;
      if (b.dataset.memo === 'close') onClose(); else onSave();
    });
    el.addEventListener('input', (e) => { if (e.target.matches('textarea')) onInput(e.target.value); });
    el.addEventListener('keydown', (e) => {
      e.stopPropagation();   /* シートの中の打鍵は、本文の節移動などへ伝えない */
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      if (e.key !== 'Tab') return;
      const f = [...el.querySelectorAll('button:not([disabled]), textarea')];
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || !f.includes(document.activeElement))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    return { fit };
  }

  const api = { tagOf, memoOf, textOf, doneLabel, save, sheetHtml, placeInfoHtml, destNote, bind, PLACE_NEW, PLACE_DONE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.RecordMemo = api;
})(typeof window !== 'undefined' ? window : globalThis);
