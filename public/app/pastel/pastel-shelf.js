/*
 * pastel-shelf.js — PasteL の「集まったもの」（/pastel#collection、キュー #831）と、貼る面の証人の声・初めての出会いの場面（#852）。window.PastelShelf を公開する。
 *
 * 集まったものの並び：貼った箇所のヒートマップ → 文書の棚（教父を時代順に。まだ出会っていない人は、名前を出さず時代と土地だけを畳んで置く） → 背景：ヨセフス（出会った場合だけ） → 貼った箇所の一覧 → 書き出し・削除（その場で。#873）。
 * 点数・達成率・催促・肖像・作った台詞は置かない。人が語る言葉は、出会った引用そのものだけ（一行も訳文の切り出し）。紹介は pastel-authors.js（出典つき）。時代の表示はどのカードも索引（index.json の層）の「時代の目安」にそろえる（#872）。
 * PasteL の画面にはキャラの絵を出さない（#873。区別は小さな色の印）。キャラと段階の姿は /biblue に置く（voices・scenes の once でない形が使う。絵は pastel-figure.js）。
 * 著者ごとの5段階（#851）は、PasteL では棚の棒と、80% から添える代表の引用で見せる。件数・割合・段階の名前は出さない。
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
    const chips = h.map((b) => [b, b.levels.flatMap((l, i) => (l ? [i + 1] : []))]).filter(([, c]) => c.length)
      .map(([b, c]) => `<span class="pl-hit">${esc(short(b.name))} ${c.join('・')}章</span>`).join('');
    return `<h3>貼った箇所の広がり</h3>
      <p class="pl-hits">${chips}</p>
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

  /* ───────── 証人の声と、初めての出会いの場面（貼る面） ─────────
     o：{ list（C.witnesses の戻り値）, text（訳文）, pasted, stageOf(author_en), place（出会った箇所の表記。/biblue の出会いカードだけが渡す） }
     once＝1つの引用を画面に1回だけ出す形（/pastel、キュー #872）。抜粋は証人のカードにだけ置き（出典・記録する・コピーつき、「全文を読む」はその場で開く）、
       初めての出会いは紹介だけにする。shown() は、証人のカードを描き直した後に呼ぶ */
  const line = (e, o) => esc(C.lineOf(o.text[e.id], o.pasted).text);
  const full = (e) => `<button type="button" class="app-btn app-btn--sm" data-full="${esc(e.id)}">全文を読む</button>`;
  const lane = (e) => (e.lane === 'josephus' ? 'pl-josephus' : 'pl-fathers');
  const mark = '<i class="pl-mark" aria-hidden="true"></i>';
  const close = '<button type="button" class="app-btn app-btn--sm" data-close>閉じる</button>';
  function said(o, key) {
    const e = o.list.find((x) => x.author_en === key);
    const meta = `<div class="pl-meta"><span class="pl-src">${from(e)}</span>${chip(e)}</div>`;
    const foot = !o.once ? meta + full(e)
      : `${meta}<div class="pl-meta">${credit(e)}${acts(e)}</div>${line(e, o) === esc(o.text[e.id]) ? '' : full(e)}`;
    return `<div class="app-card app-card--mark pl-said ${lane(e)}"${o.once ? ` data-id="${esc(e.id)}" tabindex="-1"` : ''}>${o.once ? '' : Figure.scene(e.author_ja, Math.max(2, o.stageOf(key)))}
      <div><p class="pl-who">${o.once ? mark : ''}${esc(e.author_ja)}は、こう書いています</p><p class="pl-src">時代の目安 ${esc(e.era)}</p>
      <p class="pl-quote">${line(e, o)}</p>
      ${foot}</div></div>`;
  }
  function voices(box, o) {
    box.hidden = !o.list.length;
    if (!o.list.length) { box.innerHTML = ''; return; }
    box.innerHTML = `<h2>今回出会った証人</h2><div class="pl-faces">${o.list.map((e, i) => `<button type="button" class="${o.once ? 'pl-namebtn' : 'pl-facebtn'} ${lane(e)}" data-face="${esc(e.author_en)}" aria-pressed="${!i}" aria-label="${esc(e.author_ja)}">${o.once ? mark + esc(e.author_ja) : Figure.face(e.author_ja)}</button>`).join('')}</div><div aria-live="polite">${said(o, o.list[0].author_en)}</div>`;
    box.onclick = (ev) => {
      const more = o.once && ev.target.closest('[data-full]');
      if (more) {   /* 開いた抜粋は、上と下の「閉じる」で、開いた場所のまま閉じられる（#873） */
        const card = more.closest('.pl-said'), q = card.querySelector('.pl-quote');
        q.textContent = o.text[more.dataset.full];
        q.insertAdjacentHTML('beforebegin', close);
        q.insertAdjacentHTML('afterend', close);
        more.hidden = true;
        card.focus({ preventScroll: true });
        return;
      }
      const shut = o.once && ev.target.closest('[data-close]');
      if (shut) {
        const card = shut.closest('.pl-said'), back = card.querySelector('[data-full]');
        card.querySelector('.pl-quote').innerHTML = line(o.list.find((x) => x.id === back.dataset.full), o);
        card.querySelectorAll('[data-close]').forEach((x) => x.remove());
        back.hidden = false;
        back.focus({ preventScroll: true });
        card.scrollIntoView({ block: 'nearest' });
        return;
      }
      const b = ev.target.closest('[data-face]');
      if (!b) return;
      for (const x of box.querySelectorAll('[data-face]')) x.setAttribute('aria-pressed', String(x === b));
      box.lastElementChild.innerHTML = said(o, b.dataset.face);
      if (o.shown) o.shown();
    };
  }
  /* first＝初めて出会った著者の author_en（Set）。時代順に1枚ずつ */
  function scenes(box, o, first) {
    const list = o.list.filter((e) => first.has(e.author_en));
    box.hidden = !list.length;
    box.innerHTML = !list.length ? '' : `<h2>初めての出会い</h2><ul class="pl-list">${list.map((e) => {
      const i = Authors[e.author_en];
      const who = `<p class="pl-who">${esc(e.author_ja)}</p>
        <span class="pl-src">時代の目安 ${esc(e.era)}</span><span class="pl-src">土地 ${esc(i.land)}</span>${o.place ? `<span class="pl-src">出会った箇所 ${esc(o.place)}</span>` : ''}<p class="pl-intro">${esc(i.intro)}</p>`;
      if (o.once) return `<li class="app-card app-card--mark pl-scene is-brief ${lane(e)}"><div>${who}</div></li>`;
      return `<li class="app-card app-card--mark pl-scene ${lane(e)}">${Figure.scene(e.author_ja, 1)}<div>${who}</div>
        <div class="pl-line"><p class="pl-quote">${line(e, o)}</p><div class="pl-meta"><span class="pl-src">${from(e)}</span>${chip(e)}</div>${credit(e)}</div></li>`;
    }).join('')}</ul>`;
  }

  /* ───────── 集まったもの ───────── */
  /* 代表の引用。長いものは途中までで、全文は同じカードの棚の中にある（まだ出会っていない抜粋のこともある） */
  function repHtml(e) {
    return `<div class="pl-rep" data-rep="${esc(e.id)}">
      <div class="pl-head"><span class="pl-era">『${esc(e.work_ja)}』 ${esc(C.section(e))}${e.grade === 'B' ? `（${esc(e.gradeLabel)}）` : ''}</span><span class="app-chip">${esc(e.statusLabel)}</span></div>
      <p class="pl-quote" data-ja="${esc(e.id)}" data-file="${esc(e.file)}"></p>
      <span class="pl-src">出典 ${esc(e.source)} ・ ${esc(e.licence)}</span>
    </div>`;
  }
  /* 初めての出会いの記録：日・貼った箇所・そのときの一行 */
  function metHtml(m, name) {
    return `<div class="pl-met"><h4>初めての出会い</h4><p class="pl-src">${esc(day(m.row.created_at))} ・ ${esc(name(m.row))}</p>
      <p class="pl-quote" data-ja="${esc(m.e.id)}" data-file="${esc(m.e.file)}" data-row="${esc(m.row.id)}"></p>
      <div class="pl-meta"><span class="pl-src">${from(m.e)}</span>${chip(m.e)}</div></div>`;
  }
  /* まだ出会っていない人：時代・土地だけの小さな行。名前と、名前の分かるもの（鍵・紹介・出典の URL）は、画面の裏にも置かない */
  const unmetHtml = (a) => `<li class="pl-unmet">${mark}<span class="pl-src">時代の目安 ${esc(a.era)}</span><span class="pl-src">土地 ${esc(Authors[a.key].land)}</span></li>`;
  /* p＝その著者の段階（pastel-collection.js の progress）。棚は文書ごとに1段 */
  function authorHtml(a, name, p, o) {
    const i = Authors[a.key], next = C.nextDoc(p);
    const head = `<span class="pl-who">${mark}${esc(a.name)}</span>`
      + `<span class="pl-src">時代の目安 ${esc(a.era)}</span><span class="pl-src">土地 ${esc(i.land)}</span><span class="pl-intro">${esc(i.intro)}</span>`
      + `<span class="pl-shelves">${[...p.docs].map(([doc, w]) => `<span class="pl-src">『${esc(o.index.docs[doc].work_ja)}』</span>${Figure.shelf(w.got, w.total, doc === next)}`).join('')}</span>`;
    const src = `<a class="app-btn app-btn--sm" href="${esc(i.source.url)}" target="_blank" rel="noopener">紹介の出典</a>`;
    const rep = p.stage >= 4 && C.representative(Index, o.index, a.key), met = C.firstMeeting(Index, o.index, o.rows, a.key);
    return `<li class="app-card app-card--mark" data-stage="${p.stage}"><details class="pl-author" data-author="${esc(a.key)}"><summary>${head}</summary>${metHtml(met, name)}${worksHtml(a, name)}${src}</details>${rep ? repHtml(rep) : ''}</li>`;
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

  /* 削除の確認。押した行の中（すべての時は書き出し・削除の欄）に1つだけ出す（#873） */
  function ask(o, name, btn) {
    o.box.querySelector('.pl-confirm')?.remove();
    const id = btn.dataset.del, r = o.rows.find((x) => x.id === id);
    const what = r ? `${name(r)}（${day(r.created_at)}）を削除します。` : `貼った文を${o.rows.length}件、すべて削除します。`;
    btn.closest('li, section').insertAdjacentHTML('beforeend', `<div class="app-card app-card--danger pl-confirm"><p>${esc(what)}削除すると元に戻せません。</p><div class="pl-acts"><button type="button" class="app-btn app-btn--sm app-btn--danger-fill" data-go="${esc(id)}">削除する</button><button type="button" class="app-btn app-btn--sm" data-cancel>やめる</button></div></div>`);
    o.box.querySelector('[data-cancel]').focus();
  }

  /* o：{ box, rows, index, books, short, load, body(id)＝その行の貼った文（全文）, open(id), save()＝書き出す, remove(id | 'all') } */
  function render(o) {
    const name = (r) => { const b = o.books.find((x) => x.key === r.book); return C.placeText(r, b ? o.short(b.name) : r.book); };
    const steps = C.progress(o.index, o.rows);
    const people = (lane) => C.shelves(Index, o.index, o.rows, lane), met = (a) => steps.get(a.key).stage > 0;
    const cards = (l) => (l.length ? `<ul class="pl-list">${l.map((a) => authorHtml(a, name, steps.get(a.key), o)).join('')}</ul>` : '');
    const fathers = people('fathers'), seen = fathers.filter(met), unmet = fathers.filter((a) => !met(a)), josephus = people('josephus').filter(met);
    const shelves = `<section class="pl-fathers"><h3>文書の棚</h3>${seen.length ? '<p class="pl-src">棒1本が抜粋1つ。色のある棒は、出会ったもの</p>' : ''}${cards(seen)}`
      + (unmet.length ? `<details class="pl-unmets"><summary>まだ出会っていない人</summary><ul class="pl-list">${unmet.map(unmetHtml).join('')}</ul></details>` : '')
      + `</section>${josephus.length ? `<section class="pl-josephus"><h3>背景：ヨセフス</h3>${cards(josephus)}</section>` : ''}`;
    const del = (id, label, about) => (o.remove ? `<button type="button" class="app-btn app-btn--sm app-btn--danger" data-del="${esc(id)}"${about ? ` aria-label="${esc(about)}"` : ''}>${label}</button>` : '');
    o.box.innerHTML = !o.rows.length ? `<p class="pl-none">まだありません</p>${shelves}` : `
      <section>${heatHtml(o.rows, o.books, o.short)}</section>
      ${shelves}
      <section><h3>貼った箇所</h3><ul class="pl-list" id="pl-rows">${o.rows.map((r) => `<li><button type="button" class="app-btn app-btn--row" data-open="${esc(r.id)}"><span class="pl-row"><b>${esc(name(r))}</b><span class="pl-row-t">${esc(r.head)}</span><time class="pl-src" datetime="${esc(r.created_at)}">${esc(day(r.created_at))}</time></span></button>${del(r.id, '削除', `${name(r)}を削除`)}</li>`).join('')}</ul></section>
      ${o.remove ? `<section id="pl-manage"><h3>書き出し・削除</h3><div class="pl-acts"><button type="button" class="app-btn" data-save>書き出す（.txt）</button>${del('all', 'すべて削除')}<a class="app-btn app-btn--sm app-btn--ghost" href="/account?return=${encodeURIComponent('/pastel#collection')}#pastel">アカウント設定</a></div></section>` : ''}`;
    for (const d of o.box.querySelectorAll('details[data-author]')) d.addEventListener('toggle', () => { if (d.open) fill(d, o); });
    for (const rep of o.box.querySelectorAll('.pl-rep')) fill(rep, o);
    o.box.onclick = (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.open) o.open(b.dataset.open, b);
      else if (b.dataset.del) ask(o, name, b);
      else if (b.dataset.go) o.remove(b.dataset.go, b);
      else if (b.hasAttribute('data-cancel')) b.closest('.pl-confirm').remove();
      else if (b.hasAttribute('data-save')) o.save(b);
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
      <section class="pl-lane pl-fathers"><h2>「集まったもの」の見え方（見本の記録）</h2><div class="pl-coll" id="pl-sample"></div></section>`;
    /* 著者ごとに、次の段階の少し手前・ちょうど・まだ、が混ざるように集めた割合 */
    const plan = { 'Clement of Rome': 0.82, 'Ignatius of Antioch': 1, 'Didache (anonymous)': 0.5, 'Polycarp of Smyrna': 1, 'Hermas': 0.36, 'Justin Martyr': 0.39, 'Irenaeus of Lyons': 0.12, 'Clement of Alexandria': 0.4, 'Origen': 0.004, 'Josephus': 0.3 };
    const rows = Object.entries(plan).flatMap(([key, r], n) => {
      const ids = Object.keys(o.index.excerpts).filter((id) => o.index.docs[o.index.excerpts[id][0]].author_en === key);
      return [{ id: 's' + n, book: 'LUK', chapter: n + 1, verse: null, verse_end: null, head: '見本の記録', body: '', created_at: `2026-12-${10 + n}T03:00:00Z`, quotes: ids.slice(0, Math.max(1, Math.round(ids.length * r))).map((id) => ({ id })) }];
    });
    render({ ...o, box: box.querySelector('#pl-sample'), rows, body: async () => '', open() {} });
  }

  window.PastelShelf = { render, quoteLane, voices, scenes, day, samples };
})();
