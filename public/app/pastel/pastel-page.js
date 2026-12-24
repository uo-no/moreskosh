/*
 * pastel-page.js — PasteL（/pastel）の画面（キュー #829）
 *
 * 貼った本文はこの画面の中だけで持つ（送らない・端末に書かない・URL に載せない）。アカウントへの保存は #831。
 * 箇所は直接指定する（本文からの特定は #830 がここにつなぐ）。表記の読み取りは FishGate と同じ app/prep/place-input.js。
 * 引用の選び方・順番は app/pastel/pastel-index.js。
 */
(function () {
  'use strict';
  const DATA = '/assets/data/pastel/';
  const SOURCE_URL = { GLAUx: 'https://github.com/alekkeersmaekers/glaux', First1KGreek: 'https://github.com/OpenGreekAndLatin/First1KGreek' };
  const LICENCE_URL = { 'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/' };
  const Index = window.PastelIndex, Place = window.PrepPlaceInput, CD = window.CompareData;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => _escH(s);
  const BOOKS = SB_BOOKS.nt.concat(SB_BOOKS.ot || []).map((b) => ({ key: b.key, name: b.name, chapters: b.ch }));
  const EXAMPLE = '書名と章で指定してください（例：ルカ 2章、ルカ 2:1–7）';

  const cache = new Map();
  function load(name) {
    if (!cache.has(name)) {
      cache.set(name, fetch(DATA + name + '.json').then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
        .catch((e) => { cache.delete(name); throw e; }));
    }
    return cache.get(name);
  }

  function placeLabel(p) {
    const name = Place.shortName(BOOKS.find((b) => b.key === p.book).name);
    if (p.to === Infinity) return `${name} ${p.ch}章`;
    return `${name} ${p.ch}:${p.from}${p.to !== p.from ? '–' + p.to : ''}`;
  }
  const section = (e) => (e.section_start ? e.section_start + (e.section_end && e.section_end !== e.section_start ? '–' + e.section_end : '') : '');
  const who = (e) => `${e.author_ja}『${e.work_ja}』${section(e) ? ' ' + section(e) : ''}`;

  /* コピー：下訳の状態を先頭と末尾の両方に残す（一部だけ切り取って使われにくいように） */
  function copyText(e, ja) {
    return [
      `【${e.statusLabel}】${e.grade === 'B' ? `（${e.gradeLabel}）` : ''}`,
      ja,
      `— ${who(e)}（${e.era}）`,
      `出典：${e.source} ${SOURCE_URL[e.source] || ''}（${e.licence} ${LICENCE_URL[e.licence] || ''}）／日本語は機械による${e.statusLabel}`,
    ].join('\n');
  }
  const copies = new Map();

  function card(e, ja) {
    copies.set(e.id, copyText(e, ja));
    return `<li class="app-card app-card--mark" data-id="${esc(e.id)}">
      <div class="pl-head"><span class="pl-era">${esc(e.era)}</span><span class="app-chip">${esc(e.statusLabel)}</span></div>
      <p class="pl-who">${esc(who(e))}</p>
      <p class="pl-quote">${esc(ja)}</p>
      <div class="pl-meta"><span class="pl-src">出典 ${esc(e.source)} ・ ${esc(e.licence)}</span><button type="button" class="app-btn app-btn--sm" data-copy="${esc(e.id)}">コピー</button></div>
    </li>`;
  }
  /* 直接引用の段、言及の段（言及は「言及」と明記して二段目） */
  function lane(title, items, text) {
    const list = (grade) => items.filter((e) => e.grade === grade);
    const ol = (l) => `<ol class="pl-list">${l.map((e) => card(e, text[e.id])).join('')}</ol>`;
    const a = list('A'), b = list('B');
    return `<h2>${esc(title)}</h2>`
      + (a.length ? ol(a) : '')
      + (b.length ? `<h3>${esc(b[0].gradeLabel)}</h3>${ol(b)}` : '');
  }

  async function quotes(p) {
    const index = await load('index');
    const r = Index.select(index, p.book, p.ch, p.to === Infinity ? null : p.from, p.to === Infinity ? null : p.to);
    const all = r.fathers.concat(r.background);
    const files = await Promise.all([...new Set(all.map((e) => e.file))].map(load));
    const text = Object.assign({}, ...files.map((f) => f.ja));
    return { r, text };
  }

  function render(p, pasted, r, text) {
    copies.clear();
    $('pl-ref').textContent = placeLabel(p);
    $('pl-pasted').textContent = pasted;
    $('pl-pasted').hidden = !pasted;
    const f = $('pl-fathers'), j = $('pl-josephus');
    const nothing = !r.fathers.length && !r.background.length;
    f.innerHTML = r.fathers.length ? lane('教父', r.fathers, text) : `<p class="pl-none" id="pl-none">この箇所の教父の引用はありません</p>`;
    j.innerHTML = r.background.length ? lane('背景：ヨセフス', r.background, text) : '';
    j.hidden = !r.background.length;
    $('pl-foot').hidden = nothing;
    $('pl-form').hidden = true;
    $('pl-result').hidden = false;
    $('pl-ref').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  $('pl-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const msg = $('pl-msg'), go = $('pl-go');
    const p = Place.parse($('pl-place').value, BOOKS, CD);
    if (!p || p.ch2 != null) { msg.textContent = EXAMPLE; $('pl-place').focus(); return; }
    msg.textContent = '';
    go.disabled = true;
    try {
      const { r, text } = await quotes(p);
      render(p, $('pl-input').value.trim(), r, text);
    } catch (_) {
      msg.textContent = '読み込めませんでした。もう一度押してください';
    } finally { go.disabled = false; }
  });

  $('pl-again').addEventListener('click', () => {
    $('pl-result').hidden = true;
    $('pl-form').hidden = false;
    $('pl-input').value = '';
    $('pl-place').value = '';
    $('pl-input').focus();
  });

  $('pl-result').addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-copy]');
    if (!btn) return;
    try { await navigator.clipboard.writeText(copies.get(btn.dataset.copy)); btn.textContent = 'コピーしました'; }
    catch (_) { btn.textContent = 'コピーできません'; }
    setTimeout(() => { btn.textContent = 'コピー'; }, 2000);
  });

  if (window.Account) {
    window.Account.onChange((st) => { $('pl-saved').hidden = !st.user; });
    window.Account.init().catch(() => { /* ログインの確認に失敗しても、貼って見るのは続けられる */ });
  }
})();
