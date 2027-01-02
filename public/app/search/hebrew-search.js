/**
 * hebrew-search.js — 検索ツール（/search）の「旧約（ヘブライ語）」（キュー #990）。window.HebrewSearch を公開する。
 *
 * 入口は検索ツールの1つだけ。検索窓も1つで、窓の下の切り替え（#corpus-switch）で探す本文を替える。
 *   新約・七十人訳＝これまでの検索（search-tool.js）。辞書は NTSDB。
 *   旧約（ヘブライ語）＝ここ。辞書は赤版の語義目録（hebrew/catalog）。結果からは BibleRed（/biblered/{書}/{章}/{節}?w=<語の id>）の語の詳細へ渡す。
 *
 * 探せるもの（1語ずつ）
 *   ヘブライ文字：見出し語と、本文に出る形（接頭辞・接尾辞の付いた形も）。母音記号は有っても無くてもよい。アクセントは見ない
 *   Strong 番号：H430・430。枝番を省くと、その番号の見出しをすべて出す
 *   日本語：語義のラベルと、固有名詞の名の形。定義の文は探さない
 * 切り替えを省ける入力：ヘブライ文字と H の番号は旧約、ギリシャ文字と G の番号は新約と決まるので、自動で替える。
 *
 * 表示の決めごとは red-reader.js と同じ：語義には「照合済み」か「下書き」、同定には「下書き」を必ず添える。未決定は未決定のまま出す。英語グロスは使わない。
 * 索引：/search-index/hebrew/（scripts/build-hebrew-search-index.cjs が配置時に作る）。旧約で検索したときだけ読む。
 * URL：/search/<語>?corpus=ot[&e=<見出し>][&s=<語義>][&f=1][&b=<書>]。出すのは日本語の画面だけ（BibleRed が日本語だけのため）。
 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = _escH;
  /* 一時非公開（2027-01-02）：BibleRed の骨格を BibleGreen にそろえる #1001 の完了まで、結果から BibleRed へ渡さない。
     false の間は箇所を文字だけ出し、「BibleRed で開く」は出さない。復活は true に戻す
     （_worker.js・app-shell.js の同名の値と sitemap も戻す）。 */
  const BIBLERED_PUBLIC = false;
  const BASE = '/search-index/hebrew/', PAGE = 20, ROWS = 30;
  const POS = { noun: '名詞', verb: '動詞', adjective: '形容詞', adverb: '副詞', pronoun: '代名詞', preposition: '前置詞', conjunction: '接続詞', particle: '小辞', suffix: '接尾辞' };
  /* red-reader.js の STEM と同じ */
  const STEM = {
    qal: 'カル', niphal: 'ニファル', piel: 'ピエル', pual: 'プアル', hiphil: 'ヒフィル', hophal: 'ホファル', hithpael: 'ヒトパエル',
    polel: 'ポレル', poel: 'ポエル', hithpolel: 'ヒトポレル', nithpael: 'ニトパエル',
    'qal passive': 'カル受動', pilpel: 'ピルペル', polpal: 'ポルパル', hithpalpel: 'ヒトパルペル', poal: 'ポアル', polal: 'ポラル', pulal: 'プラル', palel: 'パレル', pilel: 'ピレル', pealal: 'ペアルアル',
    peal: 'ペアル', peil: 'ペイル', pael: 'パエル', haphel: 'ハフェル', aphel: 'アフェル', shaphel: 'シャフェル', saphel: 'サフェル',
    hithpeel: 'ヒトペエル', hithpaal: 'ヒトパアル', hishtaphel: 'ヒシュタフェル', ithpeel: 'イトペエル', ithpaal: 'イトパアル', ithpoel: 'イトポエル',
  };
  const NAME_KIND = { 人: '人の名', 地: '地名', 民: '民・氏族の名', 部族: '部族の名', 神: '神の名', ほか: 'そのほかの名' };

  /* ───────── 文字の正規化（scripts/build-hebrew-search-index.cjs と同じ規則） ───────── */
  const ACCENT = /[\u0591-\u05AF\u05BD\u05BF\u05C0\u05C4\u05C5]/g;
  const pointed = (s) => s.normalize('NFD').replace(/[\u034F\u200C-\u200F\u2060]/g, '').replace(ACCENT, '');
  const consonants = (s) => s.normalize('NFD').replace(/[^\u05D0-\u05EA]/g, '');
  const HEB = /[\u05D0-\u05EA]/;
  const kindOf = (q) => (HEB.test(q.normalize('NFD')) ? 'heb' : /^H\s?\d+[a-z]?$/i.test(q) ? 'strong' : /^\d+[a-z]?$/i.test(q) ? 'number' : /^G\d/i.test(q) || /\p{Script=Greek}/u.test(q) ? 'greek' : 'ja');

  const isJa = () => !window.I18N || !I18N.lang || I18N.lang === 'ja';
  const S = { q: '', e: '', s: '', f: false, b: '', show: PAGE, rows: ROWS };
  const api = { on: false, takes, run, lobby };
  window.HebrewSearch = api;

  /* ───────── データ（失敗は覚えない） ───────── */
  const kept = new Map();
  function load(name) {
    if (!kept.has(name)) {
      const p = fetch(BASE + name).then((r) => { if (!r.ok) throw new Error(`${name} ${r.status}`); return r.json(); });
      kept.set(name, p);
      p.catch(() => kept.delete(name));
    }
    return kept.get(name);
  }
  const lexicon = () => load('lexicon.json');

  /* ───────── 探す ───────── */
  const parts = (label) => label.split(/[、，,・／/（）()「」〜～…\s]+/).filter(Boolean);
  const strongNo = (s) => String(s || '').replace(/^H0*/, '').toLowerCase();
  /* 返り値：[{ i 見出しの位置, how: 'lemma'|'form'|'strong'|'sense', senses: [当たった語義の位置] }]。loose：母音記号が合わず、子音だけで探した */
  function find(L, q) {
    const kind = kindOf(q);
    if (kind === 'heb') {
      const c = consonants(q), p = pointed(q).replace(/[^\u05B0-\u05EA]/g, ''), vowels = p !== c;
      const list = (L.forms[c] || []).map((i) => ({ i, how: consonants(L.entries[i].l) === c ? 'lemma' : 'form', senses: [] }));
      const known = new Set(list.map((x) => x.i));
      L.entries.forEach((e, i) => { if (!known.has(i) && consonants(e.l) === c) list.push({ i, how: 'lemma', senses: [] }); });   /* 見出しの形が本文に出ない語 */
      list.sort((a, b) => (a.how === b.how ? a.i - b.i : a.how === 'lemma' ? -1 : 1));
      const same = vowels ? list.filter((x) => pointed(L.entries[x.i].l) === p) : [];
      return { kind, list: same.length ? same.concat(list.filter((x) => !same.includes(x))) : list, vowels };
    }
    if (kind === 'strong' || kind === 'number') {
      const n = strongNo(q.replace(/\s/g, '').replace(/^h?/i, 'H')), bare = /^\d+$/.test(n);
      return { kind, list: L.entries.flatMap((e, i) => { const s = strongNo(e.s); return s === n || (bare && s.replace(/[a-z]$/, '') === n) ? [{ i, how: 'strong', senses: [] }] : []; }) };
    }
    const w = q.normalize('NFKC').toLowerCase(), list = [];
    L.entries.forEach((e, i) => {
      let best = 0;
      const senses = [];
      e.se.forEach((s, j) => {
        const label = s[1].normalize('NFKC').toLowerCase();
        const rank = !label.includes(w) ? 0 : label === w || parts(label).includes(w) ? 3 : parts(label).some((x) => x.startsWith(w)) ? 2 : 1;
        if (rank) { senses.push([j, rank]); best = Math.max(best, rank); }
      });
      if (best) list.push({ i, how: 'sense', rank: best, senses: senses.filter((x) => x[1] === best).concat(senses.filter((x) => x[1] !== best)).map((x) => x[0]) });
    });
    const uses = (x) => x.senses.reduce((n, j) => n + L.entries[x.i].se[j][4], 0);
    return { kind, list: list.sort((a, b) => b.rank - a.rank || uses(b) - uses(a) || a.i - b.i) };
  }

  /* ───────── URL（検索ツールの決まりどおり、履歴は積まずに書き直す） ───────── */
  function sync() {
    const p = new URLSearchParams({ corpus: 'ot' });
    if (S.q) for (const [k, v] of [['e', S.e], ['s', S.s], ['f', S.f ? '1' : ''], ['b', S.b]]) if (v) p.set(k, v);
    if (window.FishGateLink) for (const [k, v] of FishGateLink.urlParams()) p.set(k, v);
    const lang = window.I18N && I18N.lang === 'ja' ? '/ja' : (window.I18N && I18N.pathPrefix) || '';
    history.replaceState(null, '', `${lang}/search${S.q ? `/${encodeURIComponent(S.q)}` : ''}?${p}`);
  }

  /* ───────── 表示 ───────── */
  const heb = (t, cls) => `<span class="${cls || 'heb-w'}" dir="rtl" lang="hbo">${esc(t)}</span>`;
  const num = (n) => Number(n).toLocaleString('ja-JP');
  const posText = (e) => [e.a ? 'アラム語' : '', e.nm ? '固有名詞・民族名' : String(e.p || '').split('/').map((x) => POS[x] || x).join('・'), e.st && !/^unknown/.test(e.st) ? `${STEM[e.st] || e.st}語幹` : ''].filter(Boolean).join('・');
  const strongText = (e) => String(e.s || '').replace(/^H0*/, 'H');
  const tag = (e, s) => `<span class="heb-tag">${!e.nm && s[3] ? '照合済み' : '下書き'}</span>`;
  const senseName = (e, s) => s[1] || (e.nm ? NAME_KIND[s[5]] || '名' : '');
  const btn = (act, v, inner, cls) => `<button type="button" class="${cls}" data-heb="${act}" data-v="${esc(v)}">${inner}</button>`;
  function paint(html) { $('heb-panel').innerHTML = html; }
  const message = (t, sub, more) => paint(`<div class="heb-msg"><p class="heb-msg-t">${esc(t)}</p>${sub ? `<p>${esc(sub)}</p>` : ''}${more || ''}</div>`);
  const HOW = 'ヘブライ文字（母音記号はなくてもかまいません）、Strong 番号、日本語で、1語ずつ探せます。';

  function lobbyHtml() {
    const ex = ['契約', 'ברית', 'H1285', 'アブラハム'];
    return `<div class="heb-lobby"><p>${HOW}<br>結果から、BibleRed の本文と語の詳細へ移れます。語義は下書きを含みます。</p>`
      + `<div class="heb-ex">${ex.map((x) => btn('example', x, HEB.test(x) ? heb(x) : esc(x), 'heb-chip')).join('')}</div></div>`;
  }

  /* 見出しの一覧 */
  function listHtml(L, r) {
    const rows = r.list.slice(0, S.rows).map((x) => {
      const e = L.entries[x.i], shown = (x.senses.length ? x.senses : e.se.map((_, j) => j)).slice(0, 4), rest = (x.senses.length || e.se.length) - shown.length;
      const why = x.how === 'form' ? '<span class="heb-note">この形で本文に出る語</span>' : '';
      return `<li class="heb-row">${btn('entry', e.k, `${heb(e.l, 'heb-lemma')}<span class="heb-sub">${esc([strongText(e), posText(e)].filter(Boolean).join('　'))}</span><span class="heb-n">${num(e.n)}か所</span>`, 'heb-open')}${why}`
        + `<ul class="heb-ss">${shown.map((j) => { const s = e.se[j]; return `<li>${s[4] ? btn('sense', `${e.k} ${s[0]}`, esc(senseName(e, s)), 'heb-link') : esc(senseName(e, s))} ${s[4] ? `<span class="heb-c">${num(s[4])}</span>` : '<span class="heb-note">候補としてだけ挙がっています</span>'}</li>`; }).join('')}${rest > 0 ? `<li class="heb-note">ほか ${rest}</li>` : ''}${e.r ? '<li class="heb-note">語義は未決定です</li>' : ''}</ul></li>`;
    }).join('');
    return `<h2 class="heb-h">「${HEB.test(S.q) ? heb(S.q) : esc(S.q)}」に当たる語 <span class="heb-n">${num(r.list.length)}語</span></h2><ul class="heb-list">${rows}</ul>`
      + (r.list.length > S.rows ? btn('rows', '', `さらに表示（残り ${num(r.list.length - S.rows)}語）`, 'heb-more app-btn') : '');
  }

  /* 用例を [語の通し番号, 語義の位置, 形, 語全体の形] に戻す */
  function hitsOf(rec) {
    const out = [];
    for (let j = 0, g = 0; j < rec.h.length; j += 4) { g += rec.h[j]; out.push([g, rec.h[j + 1], rec.f[rec.h[j + 2]], rec.h[j + 3] < 0 ? '' : rec.f[rec.h[j + 3]]]); }
    return out;
  }
  const bookAt = (L, g) => L.books.find((b) => g >= b[1] && g < b[1] + b[2]);
  const bookName = (k) => { const b = SB_BOOKS.ot.find((x) => x.key === k); return b ? b.name : k; };
  function verseAt(T, n) {
    if (!T.starts) { let c = 0; T.starts = T.verses.map((v) => { const a = c; v.words = v[4].split('/'); c += v.words.length; return a; }); }
    let lo = 0, hi = T.starts.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (T.starts[m] <= n) lo = m; else hi = m - 1; }
    const v = T.verses[lo], k = n - T.starts[lo];
    return { v, k, id: Array.isArray(v[3]) ? v[3][k] : v[3].slice(0, 9) + String(Number(v[3].slice(9)) + k).padStart(3, '0') };
  }
  async function cardHtml(L, e, h) {
    const b = bookAt(L, h[0]), at = verseAt(await load(`text/${b[0]}.json`), h[0] - b[1]), [ch, v, ref] = at.v;
    const url = `/biblered/${b[0]}/${ch}${v ? `/${v}` : ''}?w=${at.id}`, place = `${bookName(b[0])} ${ch}${v ? `:${v}` : ' 表題'}`;
    const text = at.v.words.map((w, i) => { const [t, after = ''] = w.split('_'); return `${i === at.k ? `<mark>${esc(t)}</mark>` : esc(t)}${esc(after)}${after.endsWith('\u05BE') ? '' : ' '}`; }).join('');   /* 記号と空白は red-reader.js の trailing と同じ */
    const s = h[1] < 0 ? null : e.se[h[1]];
    return `<li class="heb-hit"><div class="heb-hit-h">${BIBLERED_PUBLIC ? `<a class="heb-at" href="${esc(url)}">${esc(place)}</a>` : `<span class="heb-at">${esc(place)}</span>`}${ref ? `<span class="heb-note">［ヘブライ語 ${esc(ref)}］</span>` : ''}<span class="heb-hit-s">${s ? `${esc(senseName(e, s))} ${tag(e, s)}` : '<span class="heb-note">未決定</span>'}</span></div>`
      + `<p class="heb-text" dir="rtl" lang="hbo">${text}</p>${v ? `<p class="heb-ja" data-ja="${b[0]} ${ch} ${v}"></p>` : ''}${BIBLERED_PUBLIC ? `<a class="heb-go" href="${esc(url)}" aria-label="${esc(place)}を BibleRed で開く">BibleRed で開く</a>` : ''}</li>`;
  }
  /* 口語訳の同じ節を添える。取れなければ何も出さない */
  function fillJa() {
    $('heb-panel').querySelectorAll('[data-ja]:empty').forEach((p) => {
      const [b, c, v] = p.dataset.ja.split(' ');
      getJa(b, c).then((d) => { const t = d && d.verses && d.verses[v]; if (t) p.textContent = `${t}（口語訳）`; }).catch(() => {});
    });
  }
  const jaKept = new Map();
  function getJa(b, c) {
    const k = `${b}/${c}`;
    if (!jaKept.has(k)) { const p = fetch(`/translations/JA1955/${k}.json`).then((r) => (r.ok ? r.json() : null)); jaKept.set(k, p); p.catch(() => jaKept.delete(k)); }
    return jaKept.get(k);
  }

  /* 1つの見出し */
  async function entryHtml(L, r, i) {
    const e = L.entries[i], rec = (await load(`hits/${i % L.shards}.json`))[i], all = hitsOf(rec);
    const isHeb = r.kind === 'heb', c = consonants(S.q), p = pointed(S.q).replace(/[^\u05B0-\u05EA]/g, '');
    const fits = (h) => (r.vowels && r.exact ? h[2] === p || h[3] === p : consonants(h[2]) === c || consonants(h[3]) === c);
    r.exact = isHeb && r.vowels && all.some((h) => h[2] === p || h[3] === p);
    const formN = isHeb ? all.filter(fits).length : 0;
    if (S.f && !formN) S.f = false;
    const inForm = S.f ? all.filter(fits) : all;
    const si = S.s === 'u' ? -1 : S.s ? e.se.findIndex((s) => s[0] === S.s) : null;
    const inSense = si === null ? inForm : inForm.filter((h) => h[1] === si);
    const byBook = new Map();
    for (const h of inSense) { const b = bookAt(L, h[0])[0]; byBook.set(b, (byBook.get(b) || 0) + 1); }
    if (S.b && !byBook.has(S.b)) S.b = '';
    const hits = S.b ? inSense.filter((h) => bookAt(L, h[0])[0] === S.b) : inSense;
    const cards = (await Promise.all(hits.slice(0, S.show).map((h) => cardHtml(L, e, h)))).join('');
    const pick = (v, n, inner) => `<li>${btn('pick', v, `${inner}<span class="heb-c">${num(n)}</span>`, 'heb-sense')}</li>`;
    const nIn = (j) => inForm.filter((h) => h[1] === j).length;
    let h = r.list.length > 1 ? btn('list', '', `‹ 当たった ${num(r.list.length)}語の一覧へ`, 'heb-link heb-back') : '';
    h += `<header class="heb-eh"><h2 class="heb-lemma">${heb(e.l)}</h2><span class="heb-sub">${esc([strongText(e), posText(e)].filter(Boolean).join('　'))}</span><span class="heb-n">旧約 ${num(e.n)}か所</span></header>`;
    if (isHeb && formN && formN < all.length) h += `<div class="heb-form" role="group" aria-label="形の絞り込み">${btn('form', '', `すべての形 ${num(all.length)}`, 'heb-chip')}${btn('form', '1', `${heb(r.exact ? p : c)} の形だけ ${num(formN)}`, 'heb-chip')}</div>`;
    h += `<h3 class="heb-h3">${e.nm ? '同定（誰・何の名か）' : '語義'}</h3><ul class="heb-senses">${pick('', inForm.length, '<span class="heb-sl">すべて</span>')}`
      + e.se.map((s, j) => (s[4] ? pick(s[0], nIn(j), `<span class="heb-sl">${esc(senseName(e, s))}</span> ${e.nm && NAME_KIND[s[5]] ? `<span class="heb-note">${esc(NAME_KIND[s[5]])}</span> ` : ''}${tag(e, s)}<span class="heb-def">${esc(s[2])}</span>`)
        : `<li class="heb-zero"><span class="heb-sl">${esc(senseName(e, s))}</span> ${tag(e, s)}<span class="heb-def">${esc(s[2])}${s[2] ? '。' : ''}決まった用例はありません</span></li>`)).join('')
      + (e.u ? pick('u', nIn(-1), `<span class="heb-sl">未決定</span><span class="heb-def">どの${e.nm ? '人・所の名' : '語義'}か決めていない用例。候補は BibleRed の語の詳細にあります</span>`) : '') + '</ul>'
      + `<p class="heb-note">${e.nm ? '同定は下書きです。' : '「照合済み」は、語義の分け方を辞書（BDB）と照らし合わせたものです。用例への当てはめは下書きです。'}</p>`;
    h += `<div class="heb-hh"><h3 class="heb-h3">用例 ${num(hits.length)}か所</h3>${byBook.size > 1 ? `<label class="heb-bk">書 <select class="app-input" data-heb-book><option value="">すべて</option>${[...byBook].map(([k, n]) => `<option value="${k}"${k === S.b ? ' selected' : ''}>${esc(bookName(k))}（${num(n)}）</option>`).join('')}</select></label>` : ''}</div>`;
    h += `<ol class="heb-hits">${cards}</ol>${hits.length > S.show ? btn('more', '', `さらに表示（残り ${num(hits.length - S.show)}か所）`, 'heb-more app-btn') : ''}<p class="heb-src">${esc(L.source)}</p>`;
    return h;
  }

  let token = 0;
  async function draw(focus) {
    const t = ++token;
    sync();
    if (!S.q) { paint(lobbyHtml()); return; }
    if (/\s/.test(S.q) && !/^H\s\d/i.test(S.q)) { message('旧約は、1語ずつ探せます。', '語の間の空白を取って、もう一度探してください。'); return; }
    const wait = setTimeout(() => { if (t === token) message('検索中…'); }, 150);   /* 読み込み済みのときは出さない */
    try {
      const L = await lexicon(), r = find(L, S.q);
      let html, i = S.e ? L.entries.findIndex((e) => e.k === S.e) : -1;
      if (i < 0 && r.list.length === 1) {
        i = r.list[0].i;
        S.e = L.entries[i].k;
        S.f = r.list[0].how === 'form';
      }
      if (t !== token) return;
      if (i >= 0) html = await entryHtml(L, r, i);
      else if (r.list.length) html = listHtml(L, r);
      if (t !== token) return;
      clearTimeout(wait);
      if (!html) { message(`「${S.q}」に当たる語はありません。`, `${HOW}冠詞・接続詞 וְ・代名詞の接尾辞は、語義を割り当てていないので探せません。`); return; }
      sync();
      paint(html);
      const P = $('heb-panel');
      P.querySelectorAll('[data-heb="pick"]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === S.s)));
      P.querySelectorAll('[data-heb="form"]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === (S.f ? '1' : ''))));
      const el = focus && P.querySelector(focus);
      if (el) { if (!el.matches('button,a,select')) el.tabIndex = -1; el.focus({ preventScroll: true }); }
      fillJa();
    } catch (err) {
      clearTimeout(wait);
      if (t !== token) return;
      console.warn('[hebrew-search]', err);
      message('旧約の検索データを読み込めませんでした。', '接続を確かめて、もう一度お試しください。', btn('retry', '', 'もう一度読み込む', 'app-btn'));
    }
  }

  /* ───────── 検索画面との受け渡し ───────── */
  function paintMode() {
    const ja = isJa();
    $('corpus-switch').hidden = !ja;
    $('corpus-switch').querySelectorAll('[data-corpus]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.corpus === 'ot') === api.on)));
    document.body.classList.toggle('is-heb', api.on);
    $('heb-panel').hidden = !api.on;
    const inp = $('unified-search-input');
    if (api.on) { if (!inp.dataset.ntHint) inp.dataset.ntHint = inp.placeholder; inp.placeholder = '契約・ברית・H1285 …'; } else if (inp.dataset.ntHint) { inp.placeholder = inp.dataset.ntHint; delete inp.dataset.ntHint; }
  }
  function setOn(on) { if (api.on !== on) { api.on = on; Object.assign(S, { q: '', e: '', s: '', f: false, b: '', show: PAGE, rows: ROWS }); } paintMode(); }
  /* この入力を旧約の検索が受け取るか。文字と番号の種類で決まるものは、ここで切り替える */
  function takes(q) {
    if (!isJa()) { if (api.on) setOn(false); return false; }
    const k = q ? kindOf(q) : '';
    if (k === 'heb' || k === 'strong') setOn(true); else if (k === 'greek') setOn(false);
    return api.on;
  }
  function run(q) {
    if (q && q !== S.q) Object.assign(S, { q, e: first.e || '', s: first.s || '', f: !!first.f, b: first.b || '', show: PAGE, rows: ROWS });
    else if (!q) { $('unified-search-input').focus(); return undefined; }
    for (const k of Object.keys(first)) delete first[k];
    window.scrollTo({ top: 0, behavior: 'instant' });
    $('state-empty').style.display = 'none';   /* ロビーの配置を外す（search-tool.js の監視が body.is-lobby を直す） */
    return draw();
  }
  /* 検索のはじめに戻る */
  function lobby() { if (!api.on) return; Object.assign(S, { q: '', e: '', s: '', f: false, b: '' }); draw(); }

  const first = {};   /* 開いたときの URL の見出し・語義・絞り込み。最初の検索でだけ使う */
  const p = new URLSearchParams(location.search);
  if (p.get('corpus') === 'ot' && isJa()) {
    Object.assign(first, { e: p.get('e'), s: p.get('s'), f: p.get('f') === '1', b: p.get('b') });
    api.on = true;
  }
  paintMode();
  if (api.on) paint(lobbyHtml());

  $('corpus-switch').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-corpus]');
    if (!b || (b.dataset.corpus === 'ot') === api.on) return;
    setOn(b.dataset.corpus === 'ot');
    /* 入力はそのまま、もう一方で探し直す。文字の種類がもう一方のもの（ヘブライ文字など）なら、入力を空にして始めから */
    const inp = $('unified-search-input'), k = kindOf(inp.value.trim());
    if (!inp.value.trim() || (api.on ? k === 'greek' : k === 'heb' || k === 'strong')) { _returnToLobby(); if (!api.on) { _lastQuery = ''; syncURL(); _ensureFullIndex(); } } else unifiedSearch();
  });
  $('heb-panel').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-heb]');
    if (!b) return;
    const v = b.dataset.v, act = b.dataset.heb;
    const top = () => window.scrollTo({ top: 0, behavior: 'instant' });
    if (act === 'example') { $('unified-search-input').value = v; unifiedSearch(); }
    else if (act === 'entry') { openEntry(v, ''); top(); }
    else if (act === 'sense') { openEntry(v.slice(0, v.lastIndexOf(' ')), v.slice(v.lastIndexOf(' ') + 1)); top(); }
    else if (act === 'list') { Object.assign(S, { e: '', s: '', f: false, b: '', show: PAGE }); draw('.heb-h'); top(); }
    else if (act === 'pick') { Object.assign(S, { s: v, b: '', show: PAGE }); draw(`[data-heb="pick"][data-v="${CSS.escape(v)}"]`); }
    else if (act === 'form') { Object.assign(S, { f: v === '1', s: '', b: '', show: PAGE }); draw(`[data-heb="form"][data-v="${v}"]`); }
    else if (act === 'more') { const n = S.show; S.show += PAGE; draw(`.heb-hit:nth-child(${n + 1}) a`); }
    else if (act === 'rows') { const n = S.rows; S.rows += ROWS; draw(`.heb-row:nth-child(${n + 1}) button`); }
    else if (act === 'retry') draw();
  });
  function openEntry(k, s) {
    lexicon().then((L) => {
      const x = find(L, S.q).list.find((y) => L.entries[y.i].k === k);
      Object.assign(S, { e: k, s, f: !!x && x.how === 'form', b: '', show: PAGE });
      draw('.heb-eh h2');
    }).catch(() => draw());
  }
  $('heb-panel').addEventListener('change', (ev) => { if (ev.target.matches('[data-heb-book]')) { S.b = ev.target.value; S.show = PAGE; draw('[data-heb-book]'); } });
})();
