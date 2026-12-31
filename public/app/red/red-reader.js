/*
 * red-reader.js — 赤版（ヘブライ語聖書）の章を読む面と、語の詳細（キュー #693、段階2：基盤表示）。window.RedReader を公開する。
 *
 * 位置づけ：FishGate の作業台（compare-page.js）の旧約の箇所で、本人のアカウント（red_edition_access に行がある）だけに出す「ヘブライ語」のタブの中身。
 * #701：「1節ずつ比較して読む」のタブのヘブライ語の行（verseRowHtml）も、同じ語チップ（chipsHtml）と詳細（detailHtml）を使う。
 * データは Account.redEdition.chapter() が非公開バケットから読む、日本語訳の章ごとのファイル（hebrew/tools/build-delivery.cjs の生成物）。
 *
 * 決めごと
 *   - 本文の範囲だけを右から左（dir="rtl"）にする。画面全体の向きは変えない。
 *   - 語チップは語単位（wordId）。接頭辞・本体・代名詞接尾辞は1つのチップになり、押すと詳細で形態素に開く。
 *     語の切れ目はチップの区切りで示す（素材の空白には頼らない。素材で語の後ろに空白の無い 96 箇所でも語は分かれる）。
 *   - 前置詞に吸収された冠詞（文字の無い形態素）はチップにしない。詳細の形態素の一覧には出す。
 *   - 語の後ろの文字（マケフ ־・ソフ・パスーク ׃・パセク ׀・段落記号 ס／פ）はチップの外に、素材のまま置く。マケフの後ろだけは空白を入れない。
 *   - 節番号は日本語訳（口語訳・文語訳）の番号。ヘブライ語本文の番号が違う節には［ヘブライ語 章:節］を添える。
 *   - 形態素の役割は位置だけで決める：接尾辞＝形態コードが S で始まるもの（語末にだけ現れる。実測で例外0）、
 *     本体＝接尾辞を除いた最後の文字のある形態素、接頭辞＝本体より前のもの。意味からは判断しない。
 *   - 語義（#975）：形態素ごとに、割り当てた語義のラベル（日本語グロスを兼ねる）と定義／未決定とその理由／対象外とその区分のどれかを必ず出す。すべて下書きと明示する。
 *     語全体の訳は作らない（形態素のラベルをつながない）。語義の入っていない古い配信データでは、従来どおり「未割り当て」。
 *     英語グロスは表示しない（配信データにも入れていない）。
 *   - 詩篇の表題（配信データの節 0）は1節の前に「表題」として出す。口語訳に番号の無い節は、口語訳がまとめている次の節の所に［n節］と添えて出す（落とさない）。
 *   - 形態の名前は、素材の値を決まった表で日本語にする。表に無い値はそのまま出し、「unknown」の値は出さない（未判定を埋めない）。
 */
(function () {
  'use strict';
  const esc = (s) => (typeof _escH === 'function' ? _escH(s) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  const POS = { noun: '名詞', verb: '動詞', adjective: '形容詞', adverb: '副詞', pronoun: '代名詞', preposition: '前置詞', conjunction: '接続詞', particle: '小辞', suffix: '接尾辞' };
  const STEM = {
    qal: 'カル', niphal: 'ニファル', piel: 'ピエル', pual: 'プアル', hiphil: 'ヒフィル', hophal: 'ホファル', hithpael: 'ヒトパエル',
    polel: 'ポレル', poel: 'ポエル', hithpolel: 'ヒトポレル', nithpael: 'ニトパエル',
    'qal passive': 'カル受動', pilpel: 'ピルペル', polpal: 'ポルパル', poal: 'ポアル', pulal: 'プラル', polal: 'ポラル', palel: 'パレル', pilel: 'ピレル',
    pealal: 'ペアルアル', hithpalpel: 'ヒトパルペル', hishtaphel: 'ヒシュタフェル',
    /* アラム語 */
    peal: 'ペアル', peil: 'ペイル', pael: 'パエル', haphel: 'ハフェル', aphel: 'アフェル', shaphel: 'シャフェル', saphel: 'サフェル',
    hithpeel: 'ヒトペエル', ithpeel: 'イトペエル', hithpaal: 'ヒトパアル', ithpaal: 'イトパアル', ithpoel: 'イトポエル',
  };
  const TYPE = {
    qatal: 'カタル形', yiqtol: 'イクトル形', wayyiqtol: 'ワイクトル形', weqatal: 'ウェカタル形', imperative: '命令形', jussive: '指示形', cohortative: '勧誘形',
    'infinitive construct': '不定詞連語形', 'infinitive absolute': '不定詞独立形', 'participle active': '分詞（能動）', 'participle passive': '分詞（受動）',
    common: '普通名詞', proper: '固有名詞', gentilic: '民族名', adjective: '形容詞', 'cardinal number': '基数', 'ordinal number': '序数',
    'definite article': '定冠詞', 'direct object marker': '目的語の標識', negative: '否定', interrogative: '疑問', relative: '関係詞',
    demonstrative: '指示', personal: '人称代名詞', pronominal: '代名詞接尾辞', 'directional he': '方向のへー', 'paragogic nun': '付加のヌン',
    'paragogic he': '付加のへー', affirmation: '肯定', interjection: '間投詞', exhortation: '促し', indefinite: '不定',
  };
  const PERSON = { first: '1人称', second: '2人称', third: '3人称' };
  const GENDER = { masculine: '男性', feminine: '女性', common: '通性', both: '男性・女性' };
  const NUMBER = { singular: '単数', plural: '複数', dual: '双数' };
  const STATE = { absolute: '絶対形', construct: '連語形', determined: '限定形' };
  /* 表の日本語名。表に無い値はそのまま。unknown の値・空は出さない */
  const name = (table, v) => (!v || /^unknown/.test(v) ? '' : table[v] || v);

  const isSuffix = (m) => /^S/.test(m.mo || '');
  /* 語の形態素に役割を付ける（位置だけで決める） */
  function roles(w) {
    const ms = w.m;
    let main = -1;
    for (let i = ms.length - 1; i >= 0; i--) { if (!isSuffix(ms[i]) && !ms[i].e) { main = i; break; } }
    return ms.map((m, i) => (isSuffix(m) ? 'suffix' : i === main ? 'main' : i < main ? 'prefix' : 'main'));
  }
  const ROLE_LABEL = { prefix: '接頭辞', main: '本体', suffix: '接尾辞' };
  const wordText = (w) => w.m.filter((m) => !m.e).map((m) => m.t).join('');
  const aramaic = (w) => w.m.some((m) => m.ar);
  /* 語の後ろの文字（空白を除く）。素材の after のまま */
  const trailing = (w) => String((w.m[w.m.length - 1] || {}).a || '').replace(/\s+/g, '');

  /* 章のデータから、表示する節（日本語訳の番号の範囲）を取り出す */
  /* nums：その章の口語訳の節番号。表題（0）は最初の節に、口語訳に番号の無い節は次の節（無ければ最後の節）に置く */
  function placeOf(v, nums) {
    const ns = nums && nums.length ? nums : null;
    if (v.v === 0) return ns ? ns[0] : 1;
    if (!ns || ns.includes(v.v)) return v.v;
    return ns.find((n) => n > v.v) || ns[ns.length - 1];
  }
  function versesIn(data, from, to, nums) {
    return (data && Array.isArray(data.verses) ? data.verses : []).filter((v) => { const p = placeOf(v, nums); return p >= from && p <= to; });
  }
  const hebRef = (data, v) => (v.hc ? `${v.hc}:${v.hv}` : `${data.chapter}:${v.v}`);

  /* 1節の語チップ（と語の後ろの文字）。selId：選んでいる語の wordId */
  /* head：節番号の HTML。最初の語（と後ろに付く記号）と1つの箱に入れ、番号だけが行末に残らないようにする（#939） */
  function chipsHtml(v, selId, head) {
    let h = '';
    let open = false;
    for (const w of v.words) {
      const tx = wordText(w);
      if (!tx) continue;
      const on = w.id === selId;
      if (head) { h += `<span class="red-nw">${head} `; head = ''; open = true; }
      h += `<button type="button" class="red-w${on ? ' on' : ''}"${aramaic(w) ? ' lang="arc"' : ''} data-red-w="${esc(w.id)}" aria-pressed="${on}">${esc(tx)}</button>`;
      const tr = trailing(w);
      if (tr) h += `<span class="red-p" aria-hidden="true">${esc(tr)}</span>`;
      if (open) { h += '</span>'; open = false; }
      if (!/־$/.test(tr)) h += ' ';   /* マケフ（־）で結ばれた語は詰める（語のチップは別のまま） */
    }
    return head ? `${head} ${h}` : h;
  }
  const hebMark = (v) => (v.hc ? `<span class="red-vh" title="ヘブライ語本文の節番号">［ヘブライ語 ${esc(v.hc)}:${esc(v.hv)}］</span>` : '');
  /* 本文の終わりに置く説明（#954。節番号の決まりと、語を押すと出るもの） */
  function noteHtml(vs, nums) {
    const shifted = vs.some((v) => v.hc);
    const merged = vs.some((v) => v.v !== 0 && placeOf(v, nums) !== v.v);
    return `<p class="red-note">節番号は日本語訳（口語訳）の番号です。${shifted ? 'ヘブライ語本文の番号が違う節には、［ヘブライ語 章:節］を添えています。' : ''}${merged ? '口語訳で番号が無い節は、まとめられている次の節の所に［n節］と添えて置いています。' : ''}語を押すと、形と形態素の内訳が出ます。</p>`;
  }

  /* 節の頭に添える印：表題・口語訳に番号の無い節・ヘブライ語の番号 */
  const headMark = (v, nums) => (v.v === 0 ? '<span class="red-vh">表題</span>' : placeOf(v, nums) !== v.v ? `<span class="red-vh" title="口語訳ではこの節の番号が無い">［${esc(v.v)}節］</span>` : '') + hebMark(v);

  /* 本文（RTL）。selId：選んでいる語の wordId */
  function textHtml(data, from, to, selId, nums) {
    const vs = versesIn(data, from, to, nums);
    if (!vs.length) return '<p class="cmp-empty">この範囲のヘブライ語本文はありません。</p>';
    let h = '<div class="red-text app-scripture" dir="rtl" lang="hbo">';
    let last = null;
    for (const v of vs) {
      const no = v.v !== last && placeOf(v, nums) === v.v;   /* 節番号は、その番号の節の最初の1回だけ（ヘブライ語の2節が1節に当たる箇所） */
      if (no) last = v.v;
      const mark = headMark(v, nums);
      h += `<p class="red-v" data-v="${placeOf(v, nums)}">`;
      h += chipsHtml(v, selId, no || mark ? `<span class="red-vn" dir="ltr" lang="ja">${no ? `<button type="button" class="red-vj cmp-vh" data-v="${esc(v.v)}" aria-label="${esc(v.v)}節を選ぶ">${esc(v.v)}</button>` : ''}${mark}</span>` : '');
      h += '</p>';
    }
    h += '</div>';
    return h;
  }

  /* #701：「1節ずつ比較して読む」の1節分（日本語訳の節番号 vNum の行）。節番号は比較の節の見出しが持つので、ここでは出さない。
     ヘブライ語本文の番号が違う節だけ［ヘブライ語 章:節］を添える。データにその節が無ければ null（呼び出し側が「無い」と出す） */
  function verseRowHtml(data, vNum, selId, nums) {
    const vs = versesIn(data, vNum, vNum, nums);
    if (!vs.length) return null;
    return `<div class="red-text app-scripture" dir="rtl" lang="hbo">${vs.map((v) => {
      const mark = headMark(v, nums);
      return `<p class="red-v" data-v="${vNum}">${chipsHtml(v, selId, mark ? `<span class="red-vn" dir="ltr" lang="ja">${mark}</span>` : '')}</p>`;
    }).join('')}</div>`;
  }

  function findWord(data, id) {
    for (const v of (data && data.verses) || []) for (const w of v.words) if (w.id === id) return { v, w };
    return null;
  }

  /* 形態の欄（品詞・語幹・形・人称・性・数・状態）を1行に */
  function morphLine(m, noStem) {
    const parts = [name(POS, m.p), !noStem && name(STEM, m.st) && `${name(STEM, m.st)}語幹`, name(TYPE, m.ty), name(PERSON, m.pe), name(GENDER, m.g), name(NUMBER, m.n), name(STATE, m.sa)].filter(Boolean);
    return parts.join('・');
  }

  /* ───── 語義の下書き（#975） ─────
     形態素の状態は、配信データが必ずどれか1つを持つ：ss（割り当て済み）・su（用例が未決定）・sn（見出しごと未決定）・sx（対象外）。
     語義の入っていない古い配信データでは null */
  const WHY = {
    X: '手がかりが別々の語義を指していて、決められません。',
    S: '同じ手がかりの用例がほかの語義にもあり、分けられません。',
    N: 'どの語義の条件にも当てはまりません。',
    D: '読みが分かれる箇所です。',
  };
  const OUT = { 1: '固有名詞', 2: '民族名・地名からの形容', 3: '代名詞接尾辞', 4: '冠詞', 5: '接続詞 וְ' };
  function senseOf(data, m) {
    if (m.ss) { const s = (data.senses || {})[m.ss]; return s ? { state: 'draft', label: s[0], text: s[1] } : { state: 'undecided', label: '未決定', text: '語義のデータを読めませんでした。' }; }
    if (m.su) return { state: 'undecided', label: '未決定', text: WHY[m.su] || '' };
    if (m.sn) { const n = (data.notes || {})[m.sn]; return { state: 'undecided', label: '未決定', text: `見出しの語義をまだ立てていません。${n ? n[1] : ''}` }; }
    if (m.sx) return { state: 'excluded', label: '対象外', text: `${OUT[m.sx] || ''}には語義を付けていません。` };
    return null;
  }
  function sensesHtml(data, w) {
    return '<section class="red-sn" aria-label="語義（下書き）"><h3 class="red-sn-h">語義 <span class="red-draft">下書き</span></h3>'
      + '<p class="red-sn-n">確定前の下書きで、誤りが残っています。</p><dl class="red-sn-l">'
      + w.m.map((m) => {
        const s = senseOf(data, m) || { state: 'unassigned', label: '未割り当て', text: '' };
        return `<div data-red-s="${esc(m.id)}" data-red-state="${s.state}"><dt>${m.e ? '<span class="red-none">（冠詞）</span>' : `<span dir="rtl" lang="${m.ar ? 'arc' : 'hbo'}">${esc(m.t)}</span>`}</dt>`
          + `<dd><span class="red-sn-g">${esc(s.label)}</span>${s.text ? `<span class="red-sn-d">${esc(s.text)}</span>` : ''}</dd></div>`;
      }).join('') + '</dl></section>';
  }

  /* 語の詳細 */
  function detailHtml(data, id) {
    const hit = findWord(data, id);
    if (!hit) return '';
    const { v, w } = hit;
    const rs = roles(w);
    const mainIdx = rs.indexOf('main');
    const main = w.m[mainIdx >= 0 ? mainIdx : 0];
    const drafted = w.m.some((m) => senseOf(data, m));
    const where = `${esc(data.chapter)}${v.v === 0 ? ' 表題' : `:${esc(v.v)}`}${v.hc ? `<span class="red-vh">［ヘブライ語 ${esc(hebRef(data, v))}］</span>` : ''}`;
    let h = '<section class="red-detail" tabindex="-1" aria-label="選んだ語の詳細">';
    h += '<header class="red-d-h">'
      + `<span class="red-d-w" dir="rtl" lang="hbo">${esc(wordText(w))}</span>`
      + `<span class="red-d-at">${where}</span>`
      + '<button type="button" class="cmp-x red-d-x app-btn app-btn--sm app-btn--ghost app-btn--icon" data-red="close" aria-label="語を閉じる" title="語を閉じる">×</button>'
      + '</header>'
      + (drafted ? sensesHtml(data, w) : '<p class="red-nodict">旧約の語義はまだありません</p>');   /* #956：辞書の欄（旧約の辞書は無い）。#975：語義の下書き */
    h += '<dl class="red-d-dl">'
      + (aramaic(w) ? '<dt>言語</dt><dd>アラム語</dd>' : '')
      + `<dt>lemma</dt><dd><span dir="rtl" lang="hbo">${esc(main.l || '')}</span></dd>`
      + `<dt>Strong 番号</dt><dd>${main.s ? esc(main.s) : '<span class="red-none">（番号なし）</span>'}</dd>`
      + `<dt>形態</dt><dd><code>${esc(main.mo || '')}</code>${morphLine(main, true) ? ` ${esc(morphLine(main, true))}` : ''}</dd>`
      + (name(STEM, main.st) ? `<dt>語幹</dt><dd>${esc(name(STEM, main.st))}</dd>` : '')
      + (drafted ? '' : '<dt>語義</dt><dd class="red-unassigned" data-red-state="unassigned">未割り当て</dd>')
      + '</dl>';
    h += '<table class="red-d-ms"><caption>形態素の内訳</caption><thead><tr><th scope="col">役割</th><th scope="col">形</th><th scope="col">lemma</th><th scope="col">Strong</th><th scope="col">形態</th></tr></thead><tbody>';
    w.m.forEach((m, i) => {
      const role = m.e ? '接頭辞' : ROLE_LABEL[rs[i]];
      const form = m.e ? '<span class="red-none">（前置詞に吸収された冠詞。文字なし）</span>' : `<span dir="rtl" lang="hbo">${esc(m.t)}</span>`;
      h += `<tr data-red-m="${esc(m.id)}" data-role="${m.e ? 'elided' : rs[i]}"><td>${esc(role)}</td><td>${form}</td><td><span dir="rtl" lang="hbo">${esc(m.l || '')}</span></td>`
        + `<td>${m.s ? esc(m.s) : '<span class="red-none">—</span>'}</td><td><code>${esc(m.mo || '')}</code>${morphLine(m) ? `<br><span class="red-ml">${esc(morphLine(m))}</span>` : ''}</td></tr>`;
    });
    h += '</tbody></table></section>';
    return h;
  }

  function sourceHtml(data) {
    const s = (data && data.source) || {};
    return `<p class="red-src">本文・形態：${esc(s.text || '')}。節の対応：${esc(s.versification || '')}。</p>`;
  }

  window.RedReader = { textHtml, verseRowHtml, noteHtml, detailHtml, sourceHtml, roles, wordText, versesIn, findWord, senseOf, _name: name };
})();
