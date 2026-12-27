/*
 * pastel-shelf.js — PasteL の「集まったもの」（/pastel#collection、キュー #831）と、貼る面の証人の声・初めての出会いの場面（#852）。window.PastelShelf を公開する。
 *
 * 集まったものの並び：貼った箇所のヒートマップ → 出会った教父（時代順。まだ出会っていない人は、名前を出さず時代・土地だけを畳んで置く） → 背景：ヨセフス（出会ったときだけ） → 貼った箇所の一覧 → 書き出し・削除（その場で）。
 * 点数・達成率・催促・肖像・作った台詞は置かない。人が語る言葉は、出会った引用そのものだけ（一行も訳文の切り出し）。紹介は pastel-authors.js（出典つき）。時代の表示はどのカードも索引（index.json の層）の「時代の目安」にそろえる（#872）。
 * PasteL の画面にはキャラの絵も段階の変化も出さない（#873。どちらも /biblue に集める）。区別は小さな色の印（pastel-figure.js のキャラの差し色）だけ。
 *   声と出会いの場面は /biblue も使う。絵が出るのは once でないとき（/biblue）と、見本（?characters）だけ。
 * まとめ方・段階の判定・一行の切り出しは pastel-collection.js。ここは描くだけ。
 */
(function () {
  'use strict';
  const C = window.PastelCollection, Index = window.PastelIndex, Authors = window.PastelAuthors, Figure = window.PastelFigure;
  const esc = (s) => _escH(s);
  const day = (iso) => new Date(iso).toLocaleDateString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric' });

  function heatHtml(rows, books, short) {
    const h = C.heat(rows, books);
    const hit = h.flatMap((b) => b.levels.map((l, i) => (l ? `${short(b.name)} ${i + 1}章` : '')).filter(Boolean));
    const cell = (l) => `<i class="pl-cell" data-l="${l}"></i>`;
    return `<h3>貼った箇所の広がり</h3>
      <div class="pl-heat" role="img" aria-label="貼った章：${esc(hit.join('、'))}">${h.map((b) => `<span class="pl-heat-b${b.levels.some(Boolean) ? ' is-hit' : ''}">${esc(short(b.name))}</span>${b.levels.map(cell).join('')}`).join('')}</div>
      <p class="pl-legend" aria-hidden="true">${[[1, '1回'], [2, '2回'], [3, '3–4回'], [4, '5回以上']].map(([l, t]) => `<span>${cell(l)}${t}</span>`).join('')}</p>`;
  }

  function quoteHtml(e, name) {
    const seen = new Set();
    const places = e.rows.filter((r) => { const t = name(r); if (seen.has(t)) return false; seen.add(t); return true; });
    return `<li class="pl-q" data-id="${esc(e.id)}">
      <div class="pl-head"><span class="pl-era">${esc(C.section(e))}</span><span class="app-chip">${esc(e.statusLabel)}</span></div>
      <p class="pl-quote" data-ja="${esc(e.id)}" data-file="${esc(e.file)}"></p>
      <div class="pl-places">${places.map((r) => `<button type="button" class="app-btn app-btn--sm" data-open="${esc(r.id)}">${esc(name(r))}</button>`).join('')}</div>
    </li>`;
  }
  const worksHtml = (a, name) => a.works.map((w) => `<h4>『${esc(w.name)}』</h4><ul class="pl-list">${w.quotes.map((q) => quoteHtml(q, name)).join('')}</ul>`).join('');
  const chip = (e) => `<span class="pl-chips">${e.grade === 'B' ? `<span class="app-chip">${esc(e.gradeLabel)}</span>` : ''}<span class="app-chip">${esc(e.statusLabel)}</span></span>`;
  const from = (e) => `『${esc(e.work_ja)}』 ${esc(C.section(e))}`;
  const credit = (e) => `<span class="pl-src">出典 ${esc(e.source)} ・ ${esc(e.licence)}</span>`;
  const acts = (e) => `<span class="pl-acts"><button type="button" class="app-btn app-btn--sm" data-rec="${esc(e.id)}" hidden>記録する</button><button type="button" class="app-btn app-btn--sm" data-copy="${esc(e.id)}">コピー</button></span>`;

  /* ───────── 引用カードと段（/pastel の結果と /biblue のステップで同じもの。押したときの動きは pastel-record.js） ───────── */
  function card(e, ja) {
    return `<li class="app-card app-card--mark" data-id="${esc(e.id)}" tabindex="-1">
      <div class="pl-head"><span class="pl-era">時代の目安 ${esc(e.era)}</span><span class="app-chip">${esc(e.statusLabel)}</span></div>
      <p class="pl-who">${esc(C.who(e))}</p>
      <p class="pl-quote">${esc(ja)}</p>
      <div class="pl-meta">${credit(e)}${acts(e)}</div>
    </li>`;
  }
  /* 直接引用の段、言及の段（言及は「言及」と明記して二段目） */
  function quoteLane(title, items, text) {
    const list = (grade) => items.filter((e) => e.grade === grade);
    const ol = (l) => `<ol class="pl-list">${l.map((e) => card(e, text[e.id])).join('')}</ol>`;
    const a = list('A'), b = list('B');
    return `<h2>${esc(title)}</h2>`
      + (a.length ? ol(a) : '')
      + (b.length ? `<h3>${esc(b[0].gradeLabel)}</h3>${ol(b)}` : '');
  }

  /* 区別用の小さな色の印（#873）。キャラの絵の代わり。ヨセフスはレーンの砂色 */
  const dot = (name, key) => `<i class="pl-dot" aria-hidden="true" style="--dot:var(${key === 'Josephus' ? '--pastel-josephus' : `--pastel-fig-${Figure.CAST[name].accent}`})"></i>`;

  /* ───────── 証人の声と、初めての出会いの場面（貼る面） ─────────
     o：{ list（C.witnesses の戻り値）, text（訳文）, pasted, stageOf(author_en)（/biblue）, place（出会った箇所の表記。/biblue の出会いカードだけが渡す） }
     once＝/pastel の形。1つの引用を画面に1回だけ出し（キュー #872）、キャラの絵を出さない（#873）。抜粋は証人のカードにだけ置き
       （出典・記録する・コピーつき、「全文を読む」はその場で開き、抜粋の上と下の「閉じる」で一行に戻る）、初めての出会いは紹介だけにする。shown() は、証人のカードを描き直した後に呼ぶ */
  const line = (e, o) => esc(C.lineOf(o.text[e.id], o.pasted).text);
  const full = (e) => `<button type="button" class="app-btn app-btn--sm" data-full="${esc(e.id)}">全文を読む</button>`;
  const lane = (e) => (e.lane === 'josephus' ? 'pl-josephus' : 'pl-fathers');
  function said(o, key) {
    const e = o.list.find((x) => x.author_en === key);
    const meta = `<div class="pl-meta"><span class="pl-src">${from(e)}</span>${chip(e)}</div>`;
    const foot = !o.once ? meta + full(e)
      : `${meta}<div class="pl-meta">${credit(e)}${acts(e)}</div>${line(e, o) === esc(o.text[e.id]) ? '' : full(e)}`;
    return `<div class="app-card app-card--mark pl-said ${lane(e)}"${o.once ? ` data-id="${esc(e.id)}" tabindex="-1"` : ''}>${o.once ? '' : Figure.scene(e.author_ja, Math.max(2, o.stageOf(key)))}
      <div><p class="pl-who">${o.once ? dot(e.author_ja, e.author_en) : ''}${esc(e.author_ja)}は、こう書いています</p><p class="pl-src">時代の目安 ${esc(e.era)}${o.once ? ` ・ 土地 ${esc(Authors[e.author_en].land)}` : ''}</p>
      <p class="pl-quote">${line(e, o)}</p>
      ${foot}</div></div>`;
  }
  function voices(box, o) {
    box.hidden = !o.list.length;
    if (!o.list.length) { box.innerHTML = ''; return; }
    const pick = (e, i) => `<button type="button" class="${o.once ? 'app-btn app-btn--sm pl-namebtn' : 'pl-facebtn'} ${lane(e)}" data-face="${esc(e.author_en)}" aria-pressed="${!i}"${o.once ? '' : ` aria-label="${esc(e.author_ja)}"`}>${o.once ? dot(e.author_ja, e.author_en) + esc(e.author_ja) : Figure.face(e.author_ja)}</button>`;
    box.innerHTML = `<h2>今回出会った証人</h2><div class="pl-faces">${o.list.map(pick).join('')}</div><div aria-live="polite">${said(o, o.list[0].author_en)}</div>`;
    box.onclick = (ev) => {
      const more = o.once && ev.target.closest('[data-full]');
      if (more) { openFull(o, more); return; }
      const close = o.once && ev.target.closest('[data-close]');
      if (close) { closeFull(o, close.closest('.pl-said')); return; }
      const b = ev.target.closest('[data-face]');
      if (!b) return;
      for (const x of box.querySelectorAll('[data-face]')) x.setAttribute('aria-pressed', String(x === b));
      box.lastElementChild.innerHTML = said(o, b.dataset.face);
      if (o.shown) o.shown();
    };
  }
  /* 全文は抜粋の場所に開き、その上と下に「閉じる」を置く（#873）。カードは描き直さない（「記録済み」などを保つ） */
  function openFull(o, more) {
    const card = more.closest('.pl-said'), q = card.querySelector('.pl-quote');
    const close = '<button type="button" class="app-btn app-btn--sm pl-close" data-close>閉じる</button>';
    q.textContent = o.text[more.dataset.full];
    q.insertAdjacentHTML('beforebegin', close);
    q.insertAdjacentHTML('afterend', close);
    more.hidden = true;
    card.focus({ preventScroll: true });
  }
  function closeFull(o, card) {
    const e = o.list.find((x) => x.id === card.dataset.id), more = card.querySelector('[data-full]');
    card.querySelectorAll('[data-close]').forEach((x) => x.remove());
    card.querySelector('.pl-quote').textContent = C.lineOf(o.text[e.id], o.pasted).text;
    more.hidden = false;
    more.focus({ preventScroll: true });
    card.scrollIntoView({ block: 'nearest' });
  }
  /* first＝初めて出会った著者の author_en（Set）。時代順に1枚ずつ */
  function scenes(box, o, first) {
    const list = o.list.filter((e) => first.has(e.author_en));
    box.hidden = !list.length;
    box.innerHTML = !list.length ? '' : `<h2>初めての出会い</h2><ul class="pl-list">${list.map((e) => {
      const i = Authors[e.author_en];
      const who = `<p class="pl-who">${o.once ? dot(e.author_ja, e.author_en) : ''}${esc(e.author_ja)}</p>
        <span class="pl-src">時代の目安 ${esc(e.era)}</span><span class="pl-src">土地 ${esc(i.land)}</span>${o.place ? `<span class="pl-src">出会った箇所 ${esc(o.place)}</span>` : ''}<p class="pl-intro">${esc(i.intro)}</p>`;
      if (o.once) return `<li class="app-card app-card--mark pl-scene is-brief ${lane(e)}"><div>${who}</div></li>`;
      return `<li class="app-card app-card--mark pl-scene ${lane(e)}">${Figure.scene(e.author_ja, 1)}<div>${who}</div>
        <div class="pl-line"><p class="pl-quote">${line(e, o)}</p><div class="pl-meta"><span class="pl-src">${from(e)}</span>${chip(e)}</div>${credit(e)}</div></li>`;
    }).join('')}</ul>`;
  }

  /* ───────── 集まったもの ───────── */
  /* 初めての出会いの記録：日・貼った箇所・そのときの一行 */
  function metHtml(m, name) {
    return `<div class="pl-met"><h4>初めての出会い</h4><p class="pl-src">${esc(day(m.row.created_at))} ・ ${esc(name(m.row))}</p>
      <p class="pl-quote" data-ja="${esc(m.e.id)}" data-file="${esc(m.e.file)}" data-row="${esc(m.row.id)}"></p>
      <div class="pl-meta"><span class="pl-src">${from(m.e)}</span>${chip(m.e)}</div></div>`;
  }
  /* まだ出会っていない人：時代・土地だけの小さな行。名前と、名前の分かるもの（鍵・紹介・出典の URL・色の印）は、画面の裏にも置かない */
  const unmetHtml = (a) => `<li class="pl-unmet"><span class="pl-src">時代の目安 ${esc(a.era)} ・ 土地 ${esc(Authors[a.key].land)}</span></li>`;
  function authorHtml(a, name, o) {
    const i = Authors[a.key];
    const head = `<span class="pl-who">${dot(a.name, a.key)}${esc(a.name)}</span><span class="pl-src">時代の目安 ${esc(a.era)} ・ 土地 ${esc(i.land)}</span><span class="pl-intro">${esc(i.intro)}</span>`;
    const src = `<a class="app-btn app-btn--sm" href="${esc(i.source.url)}" target="_blank" rel="noopener">紹介の出典</a>`;
    const met = C.firstMeeting(Index, o.index, o.rows, a.key);
    return `<li class="app-card app-card--mark"><details class="pl-author" data-author="${esc(a.key)}"><summary>${head}</summary>${metHtml(met, name)}${worksHtml(a, name)}${src}</details></li>`;
  }

  /* 開いた棚の訳文を入れる。data-row が付くものは、その行の貼った文に合わせた一行にする。読めなければその旨を出し、開き直すともう一度読む */
  async function fill(box, o) {
    await Promise.all([...box.querySelectorAll('[data-ja]:not(.is-ready)')].map(async (el) => {
      try {
        const ja = (await o.load(el.dataset.file)).ja[el.dataset.ja];
        el.textContent = el.dataset.row ? C.lineOf(ja, await o.body(el.dataset.row)).text : ja;
        el.classList.add('is-ready');
      }
      catch (_) { el.textContent = '読み込めませんでした。開き直してください'; }
    }));
  }

  /* 書き出し・削除の欄（#873）。削除は欄の中の確認を挟む。アカウント設定への移動は補助として残す */
  const manageHtml = () => `<section class="pl-manage"><h3>書き出し・削除</h3>
      <div class="pl-acts"><button type="button" class="app-btn" data-export="txt">書き出す（.txt）</button><button type="button" class="app-btn" data-export="json">書き出す（.json）</button></div>
      <p class="pl-msg" data-export-msg role="alert"></p>
      <div class="pl-acts"><button type="button" class="app-btn" data-del="all">すべて削除</button></div>
      <div id="pl-confirm" hidden><p class="pl-none"></p><div class="pl-acts"><button type="button" class="app-btn" data-yes>削除する</button><button type="button" class="app-btn" data-no>やめる</button></div></div>
      <a class="app-btn app-btn--sm" id="pl-manage" href="/account?return=${encodeURIComponent('/pastel#collection')}#pastel">アカウント設定で見る</a></section>`;

  /* o：{ box, rows, index, books, short, load, body(id)＝その行の貼った文（全文）, open(id), remove(id)（省くと全部）, exportAs(kind), note } */
  function render(o) {
    const name = (r) => { const b = o.books.find((x) => x.key === r.book); return C.placeText(r, b ? o.short(b.name) : r.book); };
    const steps = C.progress(o.index, o.rows), met = (a) => steps.get(a.key).stage > 0;
    const authors = (lane) => C.shelves(Index, o.index, o.rows, lane);
    const list = (l) => `<ul class="pl-list">${l.map((a) => authorHtml(a, name, o)).join('')}</ul>`;
    const fathers = authors('fathers'), unmet = fathers.filter((a) => !met(a)), josephus = authors('josephus').filter(met);
    const people = `<section class="pl-fathers"><h3>出会った教父</h3>${list(fathers.filter(met))}${unmet.length ? `<details class="pl-rest"><summary>まだ出会っていない教父</summary><ul class="pl-list">${unmet.map(unmetHtml).join('')}</ul></details>` : ''}</section>`
      + (josephus.length ? `<section class="pl-josephus"><h3>背景：ヨセフス</h3>${list(josephus)}</section>` : '');
    const note = o.note ? `<p class="pl-src" role="status">${esc(o.note)}</p>` : '';
    o.box.innerHTML = !o.rows.length ? `${note}<p class="pl-none">まだありません</p>${people.replace('<h3>出会った教父</h3><ul class="pl-list"></ul>', '')}` : `${note}
      <section>${heatHtml(o.rows, o.books, o.short)}</section>
      ${people}
      <section><h3>貼った箇所</h3><ul class="pl-list" id="pl-rows">${o.rows.map((r) => `<li class="pl-item"><button type="button" class="app-btn app-btn--row" data-open="${esc(r.id)}"><span class="pl-row"><b>${esc(name(r))}</b><span class="pl-row-t">${esc(r.head)}</span><time class="pl-src" datetime="${esc(r.created_at)}">${esc(day(r.created_at))}</time></span></button><button type="button" class="app-btn app-btn--sm" data-del="${esc(r.id)}" aria-label="${esc(name(r))}を削除">削除</button></li>`).join('')}</ul></section>
      ${manageHtml()}`;
    for (const d of o.box.querySelectorAll('details[data-author]')) d.addEventListener('toggle', () => { if (d.open) fill(d, o); });
    let target = null;
    const confirm = o.box.querySelector('#pl-confirm');
    o.box.onclick = async (ev) => {
      const t = (sel) => ev.target.closest(sel);
      const open = t('[data-open]'), del = t('[data-del]'), out = t('[data-export]');
      if (open) { o.open(open.dataset.open, open); return; }
      if (del) {
        target = del.dataset.del;
        const r = o.rows.find((x) => x.id === target);
        confirm.querySelector('p').textContent = (target === 'all' ? `貼った文を${o.rows.length}件、すべて消します。` : `${name(r)}（${day(r.created_at)}）を消します。`) + '消すと元に戻せません。';
        confirm.hidden = false;
        confirm.querySelector('[data-no]').focus();
        confirm.scrollIntoView({ block: 'nearest' });
      }
      if (t('[data-no]')) confirm.hidden = true;
      const yes = t('[data-yes]');
      if (yes) { yes.disabled = true; await o.remove(target === 'all' ? null : target); yes.disabled = false; confirm.hidden = true; }
      if (out) {
        const msg = o.box.querySelector('[data-export-msg]');
        out.disabled = true;
        msg.textContent = '';
        try { await o.exportAs(out.dataset.export); } catch (_) { msg.textContent = '書き出せませんでした。接続を確かめて、もう一度お試しください。'; }
        out.disabled = false;
      }
    };
  }

  /* 見本（#852）。/pastel?characters だけで開く確認用で、どこからもリンクしない。保存はしない。
     上は大きい形の14体×5段階と、小さい形の32px。下は「集まったもの」を、見本の記録で描いたもの（o は render と同じ。rows はここで作る） */
  /* 案内役「おしゃべりロバ」の試作（#861）。上から、顔と表情・小さい形の実寸・タブでの見え方・全身の3姿・二足と四足・証人14体と並べた大きさ */
  function guideSamples() {
    const fig = (cls, items) => `<div class="pl-chars ${cls}">${items.map(([t, pic]) => `<figure>${pic}<figcaption>${esc(t)}</figcaption></figure>`).join('')}</div>`;
    const icon = (px) => `<span class="pl-icon" data-px="${px}">${Figure.donkeyFace()}</span>`, tab = (cls) => `<div class="pl-tabs ${cls}"><span class="pl-tab">${icon(16)}BiBlue</span><span class="pl-tab-rest">${icon(16)}${icon(32)}</span></div>`;
    return `<section class="pl-lane pl-fathers" id="pl-guide"><h2>おしゃべりロバ（案内役の試作）</h2>
      <h3>顔（アプリの顔）と表情</h3>${fig('is-faces', [['通常', 'normal'], ['喋っている', 'talk'], ['半開き', 'sleepy'], ['うるんだ目', 'teary']].map(([t, k]) => [t, Figure.donkeyFace(k, true)]))}
      <h3>小さい形（実寸 16px・32px と、拡大）</h3><div class="pl-icons">${icon(16)}${icon(32)}${icon(96)}</div>
      <h3>ファビコンの見本（ブラウザのタブ、明るい面と暗い面）</h3>${tab('')}${tab('is-dark')}
      <h3>全身</h3>${fig('is-guide', [['立っている', Figure.donkey('stand')], ['歩いている', Figure.donkey('walk')], ['喋っている', Figure.donkey('talk')]])}
      <h3>二足と四足</h3>${fig('is-legs', [['二足（採用）', Figure.donkey('stand')], ['四足（見比べ用）', Figure.donkey('four')]])}
      <h3>証人14体と並べた大きさ</h3>${fig('is-together', [['おしゃべりロバ', Figure.donkey('stand')], ...Figure.cast.map((n) => [n, Figure.scene(n, 3)])])}</section>`;
  }
  function samples(box, o) {
    const steps = [['出会い', 0.02], ['10%', 0.1], ['40%', 0.4], ['80%', 0.8], ['100%', 1]];
    const row = (cls, name) => `<div class="pl-chars ${cls}">${steps.map(([t, ratio], i) => `<figure>${cls === 'is-large' ? Figure.scene(name, i + 1) : Figure.character(name, i + 1, { ratio })}<figcaption>${t}</figcaption></figure>`).join('')}</div>`;
    box.innerHTML = `<h1 class="pl-title">キャラの見本</h1>` + guideSamples() + Figure.cast.map((name) => `<section class="pl-lane ${name === 'ヨセフス' ? 'pl-josephus' : 'pl-fathers'}"><h2>${esc(name)}</h2>${row('is-large', name)}</section>`).join('')
      + `<section class="pl-lane pl-fathers"><h2>小さい表示（32px）</h2>${Figure.cast.map((name) => row('is-small', name)).join('')}</section>
      <section class="pl-lane pl-fathers"><h2>「集まったもの」の見え方（見本の記録。絵は出さない）</h2><div class="pl-coll" id="pl-sample"></div></section>`;
    /* 著者ごとに、次の段階の少し手前・ちょうど・まだ、が混ざるように集めた割合 */
    const plan = { 'Clement of Rome': 0.82, 'Ignatius of Antioch': 1, 'Didache (anonymous)': 0.5, 'Polycarp of Smyrna': 1, 'Hermas': 0.36, 'Justin Martyr': 0.39, 'Irenaeus of Lyons': 0.12, 'Clement of Alexandria': 0.4, 'Origen': 0.004, 'Josephus': 0.3 };
    const rows = Object.entries(plan).flatMap(([key, r], n) => {
      const ids = Object.keys(o.index.excerpts).filter((id) => o.index.docs[o.index.excerpts[id][0]].author_en === key);
      return [{ id: 's' + n, book: 'LUK', chapter: n + 1, verse: null, verse_end: null, head: '見本の記録', body: '', created_at: `2026-12-${10 + n}T03:00:00Z`, quotes: ids.slice(0, Math.max(1, Math.round(ids.length * r))).map((id) => ({ id })) }];
    });
    render({ ...o, box: box.querySelector('#pl-sample'), rows, body: async () => '', open() {}, async remove() {}, async exportAs() {} });
  }

  window.PastelShelf = { render, quoteLane, voices, scenes, day, samples };
})();
