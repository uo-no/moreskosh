/*
 * pastel-record.js — 引用カードの「記録する」（FishGate へ、#831）と「コピー」。window.PastelRecord を公開する。
 * /pastel と /biblue で同じカード（pastel-shelf.js の quoteLane）に付ける。キュー #865 で pastel-page.js から移した。
 *
 * wire(box, back)：box の中のカードのボタンに動きを付ける。back＝ご利用プランの画面からの戻り先。
 *   set(place, items, text)  いま出している引用（place＝{ book, ch }）
 *   mark()                   「記録する」を、保存先を読めているときだけ出し、記録済みのものに印を付ける
 */
(function () {
  'use strict';
  const C = window.PastelCollection, CD = window.CompareData, S = window.PastelSave.state;
  const esc = (s) => _escH(s);
  const FAIL = '記録できませんでした。接続を確かめて、もう一度お試しください。';

  function wire(box, back) {
    const copies = new Map();
    let current = null;
    const buttons = () => [...box.querySelectorAll('[data-rec]')];
    const setRecorded = (btn) => { btn.textContent = '記録済み'; btn.disabled = true; };
    const rowOf = (btn) => { const c = copies.get(btn.dataset.rec); return CD.pastelRow({ book: current.book, ch: current.ch }, c.verse, btn.dataset.rec, c.text); };

    function set(place, items, text) {
      current = place;
      copies.clear();
      for (const e of items) copies.set(e.id, { text: C.copyText(e, text[e.id]), verse: Math.min(...e.main) });
    }
    async function mark() {
      const p = current;
      for (const btn of buttons()) btn.hidden = !S.on;
      if (!S.on || !buttons().length) return;
      let have;
      try { have = await window.Account.collected.listByPlace(p.book, p.ch); } catch (_) { return; }   /* 分からないときは「記録する」のまま。押したときにもう一度確かめる */
      if (current !== p) return;
      for (const btn of buttons()) if (have.some((x) => CD.samePastel(x, rowOf(btn)))) setRecorded(btn);
    }
    function say(btn, text, plan) {
      const li = btn.closest('li, .pl-said');
      li.querySelectorAll('.pl-rec-msg').forEach((x) => x.remove());
      if (!text) return;
      li.insertAdjacentHTML('beforeend', `<div class="pl-rec-msg" role="status"><span class="pl-src">${esc(text)}</span>${plan ? `<a class="app-btn app-btn--sm" href="/account?return=${encodeURIComponent(back)}#acct-billing">ご利用プランを見る</a>` : ''}</div>`);
    }
    async function record(btn) {
      const row = rowOf(btn), A = window.Account;
      say(btn, '');
      btn.disabled = true;
      try {
        const acc = await A.prepAccess();
        if (!acc.allowed) {
          btn.disabled = false;
          if (acc.reason === 'none') say(btn, '記録は FishGate のご利用プランで使えます（学生は無料）。', true);
          else say(btn, FAIL);
          return;
        }
        const have = await A.collected.listByPlace(row.book, row.chapter, row.verse);
        if (!have.some((x) => CD.samePastel(x, row))) await A.collected.add(row);
        setRecorded(btn);
      } catch (err) {
        btn.disabled = false;
        say(btn, '記録できませんでした。' + A.saveFailText(err));
      }
    }
    box.addEventListener('click', async (ev) => {
      const save = ev.target.closest('[data-rec]');
      if (save) { record(save); return; }
      const btn = ev.target.closest('[data-copy]');
      if (!btn) return;
      try { await navigator.clipboard.writeText(copies.get(btn.dataset.copy).text); btn.textContent = 'コピーしました'; }
      catch (_) { btn.textContent = 'コピーできません'; }
      setTimeout(() => { btn.textContent = 'コピー'; }, 2000);
    });
    return { set, mark };
  }
  window.PastelRecord = { wire };
})();
