/*
 * red-reader.js — 赤版（ヘブライ語聖書）の章を読む面と、語の詳細（キュー #693、段階2：基盤表示）。window.RedReader を公開する。
 *
 * 位置づけ：FishGate の作業台（compare-page.js）の旧約の箇所で出す「ヘブライ語」の中身。出すのは Account.redEdition.has() が true のとき（#980 から FishGate の利用者全員。それまでは本人のアカウントだけ）。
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
 *   - 語義（#975）：配信データが形態素ごとに持つ状態をそのまま出す。割り当て済み＝語義のラベルと定義（必ず「照合済み」か「下書き」と添える）、
 *     未決定＝「未決定」と理由、対象外＝「対象外」と区分（固有名詞・冠詞など）。日本語グロスは語義のラベルそのもので、別には作らない。
 *     未決定の用例には、ありうる語義を「候補」として並べる（#979）。決定済みの語義とは、点線の枠・字の太さ・「候補」の印で分ける。
 *     並びは語義の番号順で、順位ではない。候補の入っていない古い配信データでは、これまでどおり理由だけ。
 *     「照合済み」（#982）＝語義の区分を BDB と照らし合わせたもの（配信データの senses の3つめの値が 1）。用例への当てはめを確かめた意味ではなく、「確認済み」とは言わない。
 *     印の無い語義と、印の入っていない古い配信データでは「下書き」。候補・同定には照合の印を出さない。
 *     語義の入っていない古い配信データでは「未割り当て」。英語グロスは表示しない（配信データにも入れていない。空欄の代わりにも使わない）。
 *   - 同定（#981）：固有名詞・民族名は語義を割り当てず、誰・何の名かを「同定」の欄に出す（名の形・種類・一文。必ず「下書き」と添える）。
 *     名の形は口語訳・文語訳の本文にある形だけ。同じ名の別の人・所に決められない用例は、語義の候補と同じ形で「候補」を並べるか、理由だけを出す。
 *     同定の入っていない古い配信データでは、欄そのものを出さない。
 *   - 詩篇の表題は、日本語訳では番号が無いので節 0 で届く。1節から読むときに、1節の前に「表題」として出す。
 *   - 文の構造（#989）：配信データの trees（MACULA Hebrew の構文の木。ヘブライ語の1節＝1つの木）を、右から左の入れ子の一覧で出す。語の詳細の最後に置き、
 *     選んだ語とそこまでの道筋に印を付ける。同じ道筋を「文の中の位置」の1行にも出す。葉は形態素で、2つ以上に分かれる語には内訳の表と同じ役割（接頭辞・本体・接尾辞）を添える。
 *     札は素材の種類と役割を日本語にしたものだけ。規則名と意味領域（SDBH）は配信データにも入れていない。木の入っていない古い配信データでは何も出さない。
 *   - ケティヴ／ケレ（#991）：違いのある語の直後に、本文に出ている形の側（ケレ・ケティヴ）を小さく添え、語の詳細で両方の形を並べる。
 *     ケティヴは子音字だけで出す（書かれた形に固有の母音記号は伝わっておらず、素材の記号は補われたもの）。
 *     語に結び付いていない違いは、どの語のことかを推測せず、本文の終わりの説明に節の番号と2つの形だけを出す。データに無ければ何も出さない。
 *   - 形態の名前は、素材の値を決まった表で日本語にする。表に無い値はそのまま出し、「unknown」の値は出さない（未判定を埋めない）。
 */
(function () {
  'use strict';
  const esc = (s) => (typeof _escH === 'function' ? _escH(s) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));

  const POS = { noun: '名詞', verb: '動詞', adjective: '形容詞', adverb: '副詞', pronoun: '代名詞', preposition: '前置詞', conjunction: '接続詞', particle: '小辞', suffix: '接尾辞' };
  const STEM = {
    qal: 'カル', niphal: 'ニファル', piel: 'ピエル', pual: 'プアル', hiphil: 'ヒフィル', hophal: 'ホファル', hithpael: 'ヒトパエル',
    polel: 'ポレル', poel: 'ポエル', hithpolel: 'ヒトポレル', nithpael: 'ニトパエル',
    'qal passive': 'カル受動', pilpel: 'ピルペル', polpal: 'ポルパル', hithpalpel: 'ヒトパルペル', poal: 'ポアル', polal: 'ポラル', pulal: 'プラル', palel: 'パレル', pilel: 'ピレル', pealal: 'ペアルアル',
    /* アラム語 */
    peal: 'ペアル', peil: 'ペイル', pael: 'パエル', haphel: 'ハフェル', aphel: 'アフェル', shaphel: 'シャフェル', saphel: 'サフェル',
    hithpeel: 'ヒトペエル', hithpaal: 'ヒトパアル', hishtaphel: 'ヒシュタフェル', ithpeel: 'イトペエル', ithpaal: 'イトパアル', ithpoel: 'イトポエル',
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
  /* 語の後ろの文字（空白を除く）。素材の after のまま */
  const trailing = (w) => String((w.m[w.m.length - 1] || {}).a || '').replace(/\s+/g, '');

  /* 母音記号・アクセント記号などの点と線を外す。文字と、マケフ ־・パセク ׀・ソフ・パスーク ׃ は残す（#991） */
  const plain = (s) => String(s).replace(/[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g, '');

  /* ───────── ケティヴ／ケレ（#991。配信データの語の kq・節の kq。無ければ何も出さない） ───────── */
  const KQ_MARK = { q: 'ケレ', a: 'ケレ', k: 'ケティヴ', b: 'ケティヴ・ケレ' };
  const KQ_BODY = {
    q: '本文に出しているのは、ケレ（読む形）です。', k: '本文に出しているのは、ケティヴ（書かれた形）の文字です。', b: '2つの形は子音字が同じです。',
    a: 'ケレでは、書かれていない語を読み足します。本文には、読み足す語（次の語）も出しています。',
  };
  const heb = (s) => `<span dir="rtl" lang="hbo">${esc(s)}</span>`;
  const qereHtml = (q) => (q ? heb(q) : 'なし（書かれているが、読まない語）');
  function kqHtml(w) {
    if (!w.kq) return '';
    const [is, k, q, spelling] = w.kq;
    return `<dl class="red-d-dl red-d-kq" data-red-kq="${esc(is)}"><dt>ケティヴ（書かれた形）</dt><dd>${heb(plain(k))}</dd><dt>ケレ（読む形）</dt><dd>${qereHtml(q)}</dd></dl>`
      + `<p class="red-t-note">${KQ_BODY[is] || ''}${spelling ? '綴りだけの違いです。' : ''}</p>`;
  }
  /* 本文の終わりの説明に足す文 */
  function kqNote(vs) {
    const loose = vs.flatMap((v) => (v.kq || []).map(([k, q]) => `<span class="red-def" data-red-kq-loose>${esc(verseNo(v))}${v.v ? '節' : ''}：ケティヴ ${heb(plain(k))}／ケレ ${qereHtml(q)}</span>`));
    return (vs.some((v) => v.words.some((w) => w.kq)) ? '<span class="red-def">「ケレ」「ケティヴ」の印は、書かれた形（ケティヴ）と読む形（ケレ）が違う語に付き、本文に出ている方を示します。語を押すと両方の形が出ます。</span>' : '')
      + (loose.length ? `<span class="red-def">次の違いは、本文のどの語に当たるかを決めていません。</span>${loose.join('')}` : '');
  }

  /* 章のデータから、表示する節（日本語訳の番号の範囲）を取り出す */
  function versesIn(data, from, to) {
    return (data && Array.isArray(data.verses) ? data.verses : []).filter((v) => (v.v >= from || (v.v === 0 && from <= 1)) && v.v <= to);
  }
  /* ヘブライ語本文の番号（日本語訳と違う節だけ。hs は、ヘブライ語の複数の節が1つの節に当たるとき） */
  const hebNo = (v) => v.hs || (v.hc ? `${v.hc}:${v.hv}` : '');
  const verseNo = (v) => (v.v === 0 ? '表題' : String(v.v));

  /* 1節の語チップ（と語の後ろの文字）。selId：選んでいる語の wordId */
  /* head：節番号の HTML。最初の語（と後ろに付く記号）と1つの箱に入れ、番号だけが行末に残らないようにする（#939） */
  function chipsHtml(v, selId, head) {
    let h = '';
    let open = false;
    for (const w of v.words) {
      const tx = wordText(w);
      if (!tx) continue;
      const on = w.id === selId;
      if (head || w.kq) { h += `<span class="red-nw">${head ? `${head} ` : ''}`; head = ''; open = true; }   /* 印も語から切り離さない（#991） */
      h += `<button type="button" class="red-w${on ? ' on' : ''}" data-red-w="${esc(w.id)}" aria-pressed="${on}">${esc(tx)}</button>`;
      const tr = trailing(w), mark = w.kq && KQ_MARK[w.kq[0]];
      if (mark) h += `<span class="red-kq" dir="ltr" lang="ja">${mark}</span>`;
      if (tr) h += `<span class="red-p" aria-hidden="true">${esc(tr)}</span>`;
      if (open) { h += '</span>'; open = false; }
      if (!/־$/.test(tr)) h += ' ';   /* マケフ（־）で結ばれた語は詰める（語のチップは別のまま） */
    }
    return head ? `${head} ${h}` : h;
  }
  const hebMark = (v) => (hebNo(v) ? `<span class="red-vh" title="ヘブライ語本文の節番号">［ヘブライ語 ${esc(hebNo(v))}］</span>` : '');
  /* 本文の終わりに置く説明（#954。節番号の決まりと、語を押すと出るもの） */
  function noteHtml(vs, data) {
    const shifted = vs.some(hebNo);
    return `<p class="red-note">節番号は日本語訳（口語訳）の番号です。${shifted ? 'ヘブライ語本文の番号が違う節には、［ヘブライ語 章:節］を添えています。' : ''}語を押すと、${data && data.draft ? '語義（下書きを含みます）と、' : ''}形と形態素の内訳${data && data.trees ? '、文の構造' : ''}が出ます。${kqNote(vs)}</p>`;
  }

  /* 本文（RTL）。selId：選んでいる語の wordId。known：画面が選べる節の番号（口語訳にある節）。
     口語訳が前後の節にまとめていて番号の無い節（14節）と詩篇の表題は、番号を押せない字で出す */
  function textHtml(data, from, to, selId, known) {
    const vs = versesIn(data, from, to);
    if (!vs.length) return '<p class="cmp-empty">この範囲のヘブライ語本文はありません。</p>';
    let h = '<div class="red-text app-scripture" dir="rtl" lang="hbo">';
    for (const v of vs) {
      h += `<p class="red-v" data-v="${v.v}">`;
      const no = v.v > 0 && (!known || known.includes(v.v)) ? `<button type="button" class="red-vj cmp-vh" data-v="${esc(v.v)}" aria-label="${esc(v.v)}節を選ぶ">${esc(v.v)}</button>` : esc(verseNo(v));
      h += chipsHtml(v, selId, `<span class="red-vn" dir="ltr" lang="ja">${no}${hebMark(v)}</span>`);
      h += '</p>';
    }
    h += '</div>';
    return h;
  }

  /* #701：「1節ずつ比較して読む」の1節分（日本語訳の節番号 vNum の行）。節番号は比較の節の見出しが持つので、ここでは出さない。
     ヘブライ語本文の番号が違う節だけ［ヘブライ語 章:節］を添える。データにその節が無ければ null（呼び出し側が「無い」と出す） */
  /* prev：この行の1つ前の節の番号（章の先頭の行なら -1）。間にある節＝詩篇の表題（0）と、口語訳がこの節にまとめている節は、
     失わないように同じ行の前に、番号を添えて出す（#975） */
  function verseRowHtml(data, vNum, selId, prev) {
    const vs = ((data && data.verses) || []).filter((v) => v.v === vNum || (prev != null && v.v > prev && v.v < vNum));
    if (!vs.length) return null;
    return `<div class="red-text app-scripture" dir="rtl" lang="hbo">${vs.map((v) => {
      const no = v.v === vNum ? '' : esc(verseNo(v)), mark = hebMark(v);
      return `<p class="red-v" data-v="${v.v}">${chipsHtml(v, selId, no || mark ? `<span class="red-vn" dir="ltr" lang="ja">${no}${mark}</span>` : '')}</p>`;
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

  /* ───────── 語義の状態（#975。配信データの se・un・ue・ex。どれも無ければ古いデータ＝未割り当て） ───────── */
  const EXCLUDED = { Np: '固有名詞', Ng: '民族名・地名からの語', Sp: '代名詞接尾辞', Td: '冠詞', C: '接続詞 וְ', Nx: '固有名の一部' };
  const WHY_USE = {
    X: '手がかりどうしが別の語義を指していて、決められていません', S: '同じ手がかりの用例がほかの語義にもあり、分けられていません',
    N: 'どの語義の条件にも当てはまっていません', D: '読みが分かれる箇所です',
  };
  const WHY_ENTRY = {
    A: '素材の lemma・番号・品詞が合っていません', B: '1つの形態素に2つの番号が付いています', C: '素材で語幹が分かりません', D: '本文または語の理解が分かれます',
    N: '固有名の一部と見られます', M: '別の見出しと同じ語と見られ、まとめるかどうかが決まっていません',
  };
  function senseOf(data, m) {
    if (m.se) {
      const s = data.senses && data.senses[m.se];
      if (s) return { state: 'assigned', label: s[0], def: s[1], checked: s[2] === 1 };
    }
    if (m.un) {
      const cands = (m.uc || []).map((k) => data.senses && data.senses[k]).filter(Boolean).map((s) => ({ label: s[0], def: s[1] }));
      return { state: 'undecided', why: WHY_USE[m.un] || '', cands, by: m.ub || '' };
    }
    if (m.ue) {
      const n = (data.notes && data.notes[m.ue]) || [];
      /* #983：候補のある未決定は、注（読みの分かれ方）を理由として出す。候補の無い古いデータでは、これまでどおり理由と注 */
      const cands = (m.uc || []).map((k) => data.senses && data.senses[k]).filter(Boolean).map((s) => ({ label: s[0], def: s[1] }));
      if (cands.length || m.nc) return { state: 'undecided', entry: true, why: n[1] || WHY_ENTRY[n[0]] || '', cands, by: '', names: (m.nc || []).length };
      return { state: 'undecided', entry: true, why: WHY_ENTRY[n[0]] || '', note: n[1] || '' };
    }
    if (m.ex) return { state: 'excluded', kind: EXCLUDED[m.ex] || '' };
    return { state: 'unassigned' };
  }
  /* 候補の説明（#979）。どの形でも、決まった語義ではないことを言う */
  function candNote(s) {
    if (s.names) return '名としての候補は「同定」の欄にあります。どれも決まったものではなく、並びは順位ではありません。';   /* #983 */
    if (s.cands.length === 1) return '候補は1つだけですが、決まった語義ではありません。';
    if (s.by === 'a') return '候補を絞れていないので、この語の語義をすべて挙げています。決まった語義ではありません。';
    return '複数の語義の候補です。決まった語義ではなく、ほかの語義のこともあります。';
  }
  /* 詳細の「語義」の欄 */
  function senseHtml(s) {
    if (s.state === 'assigned') return `<dd data-red-state="assigned"><strong class="red-sense">${esc(s.label)}</strong> <span class="red-tag">${s.checked ? '照合済み' : '下書き'}</span><span class="red-def">${esc(s.def)}</span></dd>`;
    if (s.state === 'undecided' && s.cands && s.cands.length) return `<dd class="red-unassigned" data-red-state="undecided">未決定<span class="red-def">${esc(s.why)}。${esc(candNote(s))}</span>`
      + `<ul class="red-cands" aria-label="語義の候補">${s.cands.map((c) => `<li class="red-cand"><span class="red-tag is-cand">候補</span> <span class="red-cand-l">${esc(c.label)}</span>${c.def ? `<span class="red-def">${esc(c.def)}</span>` : ''}</li>`).join('')}</ul></dd>`;
    if (s.state === 'undecided') return `<dd class="red-unassigned" data-red-state="undecided">未決定<span class="red-def">${esc([s.why, s.note].filter(Boolean).join('。'))}${s.names ? `。${esc(candNote(s))}` : ''}</span></dd>`;
    if (s.state === 'excluded') return `<dd class="red-unassigned" data-red-state="excluded">対象外（${esc(s.kind)}）<span class="red-def">語義を割り当てない区分です</span></dd>`;
    return '<dd class="red-unassigned" data-red-state="unassigned">未割り当て</dd>';
  }
  /* 形態素の内訳の「グロス」の欄＝語義のラベル */
  /* sub＝語の本体でない形態素。見出しごとの未決定の理由は語義の欄に出ないので、ここに添える（#983） */
  function glossHtml(s, sub) {
    return glossOf(s) + (sub && s.entry ? `<span class="red-none red-def">${esc([s.why, s.note].filter(Boolean).join('。'))}</span>` : '');
  }
  function glossOf(s) {
    if (s.state === 'undecided' && s.cands && s.cands.length) {   /* 接頭辞の候補は語義の欄に出ないので、ここで挙げる。多いときは畳む */
      const list = s.cands.map((c) => `<li>${esc(c.label)}</li>`).join('');
      const ul = `<ul class="red-cand-g">${list}</ul>`;
      return '<span class="red-none">未決定</span>' + (s.cands.length > 4 ? `<details class="red-cand-d"><summary>候補 ${s.cands.length}（すべての語義）</summary>${ul}</details>` : `<span class="red-cand-h">候補${s.by === 'a' && s.cands.length > 1 ? '（すべての語義）' : ''}</span>${ul}`);
    }
    return s.state === 'assigned' ? esc(s.label) + (s.checked ? '' : '<span class="red-none">（下書き）</span>') : `<span class="red-none">${s.state === 'undecided' ? '未決定' : `対象外（${esc(s.kind)}）`}</span>`;
  }

  /* ───────── 固有名詞・民族名の同定（#981。配信データの nm・nc・nu。無ければ null＝古いデータか、固有名詞でない） ───────── */
  const NAME_KIND = { 人: '人の名', 地: '地名', 民: '民・氏族の名', 部族: '部族の名', 神: '神の名', ほか: 'そのほかの名' };
  const WHY_NAME = {
    K: '同じ名の人や所がほかにもあり、本文の手がかりだけでは決められません', S: '同じ名の人が多く、候補を絞れていません',
    N: '名ではなく、ふつうの語とも読まれる箇所です', T: '本文の伝わり方が分かれていて、どちらの名か決められません',
  };
  function identityOf(data, m) {
    const at = (k) => { const n = data.names && data.names[k]; return n && { kind: NAME_KIND[n[0]] || '', ja: n[1], bun: n[2], text: n[3] }; };
    if (m.nm) { const n = at(m.nm); return n ? { state: 'named', n } : null; }
    if (m.nu) return { state: 'undecided', why: WHY_NAME[m.nu] || '', cands: (m.nc || []).map(at).filter(Boolean) };
    return null;
  }
  /* 名の形。口語訳の形を先に出し、文語訳だけの違う形は添える。どちらにも無ければ出さない */
  const nameJa = (n) => (n.ja.length ? n.ja : n.bun).join('・');
  const nameBun = (n) => { const b = n.bun.filter((x) => !n.ja.includes(x)); return n.ja.length && b.length ? `（文語訳 ${b.join('・')}）` : !n.ja.length && n.bun.length ? '（文語訳）' : ''; };
  function identityHtml(i) {
    const one = (n, cls) => `${nameJa(n) ? `<span class="${cls}">${esc(nameJa(n))}</span>${nameBun(n) ? `<span class="red-none">${esc(nameBun(n))}</span>` : ''} ` : ''}<span class="red-none">${esc(n.kind)}</span>`;
    if (i.state === 'named') return `<dd data-red-name="named">${one(i.n, 'red-sense')} <span class="red-tag">下書き</span><span class="red-def">${esc(i.n.text)}</span></dd>`;
    if (!i.cands.length) return `<dd class="red-unassigned" data-red-name="undecided">未決定<span class="red-def">${esc(i.why)}。</span></dd>`;
    return `<dd class="red-unassigned" data-red-name="undecided">未決定<span class="red-def">${esc(i.why)}。下の候補は決まったものではなく、並びは順位ではありません。</span>`
      + `<ul class="red-cands" aria-label="同定の候補">${i.cands.map((n) => `<li class="red-cand"><span class="red-tag is-cand">候補</span> ${one(n, 'red-cand-l')}<span class="red-def">${esc(n.text)}</span></li>`).join('')}</ul></dd>`;
  }

  /* ───────── 文の構造（#989。配信データの trees。無ければ何も出さない） ───────── */
  const T_CLASS = { np: '名詞句', cl: '文', pp: '前置詞句', relp: '関係詞句', adjp: '形容詞句', nump: '数詞句', cjp: '接続詞句', vp: '動詞句', advp: '副詞句', ijp: '間投詞句', c: '複合の固有名' };
  const T_ROLE = { s: '主語', v: '動詞', o: '目的語', o2: '第二の目的語', p: '述語', pp: '前置詞句', adv: '副詞' };
  /* 語の識別子（o＋書2桁＋章3桁＋節3桁＋語3桁）から、ヘブライ語の節 */
  const refOf = (id) => `${Number(id.slice(3, 6))}:${Number(id.slice(6, 9))}`;
  /* 木を表示の形にする：{ role, cls: [種類…], kids } と葉 { role, m, w, part }。子が1つだけで役割の無い入れ物は、上とまとめる */
  function treeModel(data, ref, prefix) {
    const words = new Map();
    for (const v of data.verses) for (const w of v.words) words.set(w.id, w);
    for (const w of data.treeWords || []) words.set(w.id, w);
    const make = (n) => {
      const [key, role] = (Array.isArray(n) ? n[0] : n).split(':');
      if (!Array.isArray(n)) {
        const w = words.get(prefix + key.slice(0, 3)), i = w ? w.m.findIndex((m) => m.id === prefix + key) : -1;
        if (i < 0) return null;
        return { role, w, m: w.m[i], part: w.m.length > 1 ? (w.m[i].e ? '冠詞（文字なし）' : ROLE_LABEL[roles(w)[i]]) : '' };
      }
      const kids = n.slice(1).map(make).filter(Boolean), only = kids.length === 1 && kids[0].kids && !kids[0].role ? kids[0] : null;
      const cls = key ? [key] : [];
      return only ? { role, cls: cls.concat(only.cls.filter((c) => !cls.includes(c))), kids: only.kids } : { role, cls, kids };
    };
    return make(data.trees[ref]);
  }
  const leavesOf = (n) => (n.kids ? n.kids.flatMap(leavesOf) : [n]);
  const classText = (n) => { const c = n.cls.map((k) => T_CLASS[k] || k); return c[0] ? c[0] + (c.length > 1 ? `（${c.slice(1).join('・')}）` : '') : ''; };
  /* 役割の札。種類と同じことを2度言わない（前置詞句・副詞句）。述語の前置詞句などは両方出す */
  const roleText = (n) => {
    if (!n.role || (n.kids && ((n.role === 'pp' && n.cls[0] === 'pp') || (n.role === 'adv' && n.cls[0] === 'advp')))) return '';
    return n.role === 'adv' && n.kids ? '副詞的' : T_ROLE[n.role] || n.role;
  };
  const has = (n, id) => leavesOf(n).some((l) => l.w.id === id);
  function leafHtml(l, selId) {
    const on = l.w.id === selId, sub = [roleText(l), l.part].filter(Boolean).join('・');
    return `<span class="red-tw${on ? ' on' : ''}" data-red-tm="${esc(l.m.id)}"${on ? ' aria-current="true"' : ''}>${l.m.e ? '' : `<span class="red-tf">${esc(l.m.t)}</span>`}${sub ? `<span class="red-tp" dir="ltr" lang="ja">${esc(sub)}</span>` : ''}</span>`;
  }
  /* まとまり1つ。先頭に続く葉は札と同じ行に置き、残りは1段下げる */
  function nodeHtml(n, selId) {
    if (!n.kids) return `<li class="red-tn is-leaf">${leafHtml(n, selId)}</li>`;
    const cut = n.kids.findIndex((k) => k.kids), lead = cut < 0 ? n.kids : n.kids.slice(0, cut), rest = cut < 0 ? [] : n.kids.slice(cut);
    const r = roleText(n), c = classText(n);
    return `<li class="red-tn${selId && has(n, selId) ? ' is-path' : ''}"><span class="red-tr">${r || c ? `<span class="red-tl" dir="ltr" lang="ja">${r ? `<b>${esc(r)}</b>` : ''}${r && c ? ' ' : ''}${esc(c)}</span>` : ''}${lead.map((l) => leafHtml(l, selId)).join('')}</span>`
      + (rest.length ? `<ul>${rest.map((k) => nodeHtml(k, selId)).join('')}</ul>` : '') + '</li>';
  }
  /* ヘブライ語の1節の木。v：画面の節（木がその節の外の語も含むときに断る） */
  function treeHtml(data, ref, prefix, v, selId) {
    const t = treeModel(data, ref, prefix), ls = leavesOf(t), own = new Set(v.words.map((w) => w.id));
    const notes = [
      ls.some((l) => !own.has(l.w.id)) ? `この図は、ヘブライ語本文の ${ref} 全体のものです。日本語訳で前後の節に入る語も含みます。` : '',
      ls.some((l, i) => i && l.m.id < ls[i - 1].m.id) ? '離れた語が1つのまとまりになる所があり、図の並びは本文の語順と違います。' : '',
    ].filter(Boolean);
    return notes.map((x) => `<p class="red-t-note" data-red-tnote>${esc(x)}</p>`).join('')
      + `<ul class="red-tree" dir="rtl" lang="hbo" data-red-tree="${esc(ref)}">${t.cls.length || t.role || !t.kids ? nodeHtml(t, selId) : t.kids.map((k) => nodeHtml(k, selId)).join('')}</ul>`;
  }
  const TREE_NOTE = '<p class="red-t-note">右から左、上から下へ読みます。「文」は主語や述語のまとまりのことで、聖書の節ではありません。区切り方は、本文の下に記した出典の分析です。別の読み方もあります。</p>';
  /* 文の中の位置：上のまとまりから、語の本体まで */
  function placeHtml(data, w, main) {
    const path = [];
    const walk = (n) => {
      if (!n.kids) { if (n.m.id !== main.id) return false; if (roleText(n)) path.unshift(roleText(n)); return true; }
      if (!n.kids.some(walk)) return false;
      const r = roleText(n), c = classText(n);
      if (r || c) path.unshift(r && c ? `${r}（${c}）` : r || c);
      return true;
    };
    walk(treeModel(data, refOf(w.id), w.id.slice(0, 9)));
    return path.length ? path.map(esc).join(' › ') : 'いちばん外側（ほかのまとまりに入っていません）';
  }
  /* 1節の文の構造だけの面（節を選んだとき）。木の無いデータでは空 */
  function verseTreeHtml(data, vNum) {
    const v = data && data.trees && data.verses.find((x) => x.v === vNum);
    if (!v) return '';
    const heads = [...new Set(v.words.map((w) => w.id.slice(0, 9)))];
    return `<section class="red-detail red-d-tree" tabindex="-1" aria-label="${esc(vNum)}節の文の構造"><header class="red-d-h"><h2 class="red-t-h">文の構造</h2><span class="red-d-at">${esc(data.chapter)}:${esc(vNum)}${hebNo(v) ? `<span class="red-vh">［ヘブライ語 ${esc(hebNo(v))}］</span>` : ''}</span>`
      + '<button type="button" class="cmp-x red-d-x app-btn app-btn--sm app-btn--ghost app-btn--icon" data-red="close" aria-label="文の構造を閉じる" title="文の構造を閉じる">×</button></header>'
      + heads.map((p) => treeHtml(data, refOf(p), p, v, '')).join('') + TREE_NOTE + '</section>';
  }

  /* 語の詳細 */
  function detailHtml(data, id) {
    const hit = findWord(data, id);
    if (!hit) return '';
    const { v, w } = hit;
    const rs = roles(w);
    const mainIdx = rs.indexOf('main');
    const main = w.m[mainIdx >= 0 ? mainIdx : 0];
    const where = `${esc(data.chapter)}${v.v === 0 ? ' 表題' : `:${esc(v.v)}`}${hebNo(v) ? `<span class="red-vh">［ヘブライ語 ${esc(hebNo(v))}］</span>` : ''}`;
    const drafts = !!data.draft;
    const ident = drafts ? identityOf(data, main) : null;
    const anyChecked = drafts && w.m.some((m) => senseOf(data, m).checked);   /* #982 */
    let h = '<section class="red-detail" tabindex="-1" aria-label="選んだ語の詳細">';
    h += '<header class="red-d-h">'
      + `<span class="red-d-w" dir="rtl" lang="hbo">${esc(wordText(w))}</span>`
      + `<span class="red-d-at">${where}</span>`
      + '<button type="button" class="cmp-x red-d-x app-btn app-btn--sm app-btn--ghost app-btn--icon" data-red="close" aria-label="語を閉じる" title="語を閉じる">×</button>'
      + '</header>'
      + (drafts ? '<p class="red-nodict" data-red-draft>' + (anyChecked ? '「照合済み」は、語義の分け方を辞書（BDB）と照らし合わせたものです。この箇所への当てはめと、そのほかの語義' + (ident ? '、固有名詞の同定' : '') + 'は下書きで、誤りを含みます。'
          : '語義とグロス' + (ident ? '、固有名詞の同定' : '') + 'は下書きです。確認前のもので、誤りを含みます。') + '</p>'   /* #975・#982 */
        : '<p class="red-nodict">旧約の語義はまだありません</p>');   /* #956：語義の入っていない配信データ */
    h += kqHtml(w);
    h += '<dl class="red-d-dl">'
      + (drafts ? `<dt>語義</dt>${senseHtml(senseOf(data, main))}` : '')
      + (ident ? `<dt>同定</dt>${identityHtml(ident)}` : '')
      + `<dt>lemma</dt><dd><span dir="rtl" lang="hbo">${esc(main.l || '')}</span></dd>`
      + `<dt>Strong 番号</dt><dd>${main.s ? esc(main.s) : '<span class="red-none">（番号なし）</span>'}</dd>`
      + `<dt>形態</dt><dd><code>${esc(main.mo || '')}</code>${morphLine(main, true) ? ` ${esc(morphLine(main, true))}` : ''}</dd>`
      + (name(STEM, main.st) ? `<dt>語幹</dt><dd>${esc(name(STEM, main.st))}</dd>` : '')
      + (drafts ? '' : `<dt>語義</dt>${senseHtml({ state: 'unassigned' })}`)
      + (data.trees ? `<dt>文の中の位置</dt><dd data-red-place>${placeHtml(data, w, main)}</dd>` : '')
      + '</dl>';
    h += '<table class="red-d-ms"><caption>形態素の内訳</caption><thead><tr><th scope="col">役割</th><th scope="col">形</th><th scope="col">lemma</th><th scope="col">Strong</th><th scope="col">形態</th>' + (drafts ? '<th scope="col">グロス</th>' : '') + '</tr></thead><tbody>';
    w.m.forEach((m, i) => {
      const role = m.e ? '接頭辞' : ROLE_LABEL[rs[i]];
      const form = m.e ? '<span class="red-none">（前置詞に吸収された冠詞。文字なし）</span>' : `<span dir="rtl" lang="hbo">${esc(m.t)}</span>`;
      h += `<tr data-red-m="${esc(m.id)}" data-role="${m.e ? 'elided' : rs[i]}"><td>${esc(role)}</td><td>${form}</td><td><span dir="rtl" lang="hbo">${esc(m.l || '')}</span></td>`
        + `<td>${m.s ? esc(m.s) : '<span class="red-none">—</span>'}</td><td><code>${esc(m.mo || '')}</code>${morphLine(m) ? `<br><span class="red-ml">${esc(morphLine(m))}</span>` : ''}</td>${drafts ? `<td data-red-gloss="${senseOf(data, m).state}">${glossHtml(senseOf(data, m), i !== mainIdx)}</td>` : ''}</tr>`;
    });
    h += '</tbody></table>';
    if (data.trees) h += `<h3 class="red-t-h">文の構造</h3>${treeHtml(data, refOf(w.id), w.id.slice(0, 9), v, w.id)}${TREE_NOTE}`;
    h += '</section>';
    return h;
  }

  function sourceHtml(data) {
    const s = (data && data.source) || {};
    return `<p class="red-src">本文・形態：${esc(s.text || '')}。節の対応：${esc(s.versification || '')}。${s.names ? `固有名詞の同定：${esc(s.names)}。` : ''}${s.syntax ? `文の構造：${esc(s.syntax)}。` : ''}${s.lexicon ? `語義の照合：${esc(s.lexicon)}。` : ''}${s.kq ? `ケティヴ・ケレ：${esc(s.kq)}。` : ''}</p>`;
  }

  window.RedReader = { textHtml, verseRowHtml, noteHtml, detailHtml, verseTreeHtml, sourceHtml, roles, wordText, plain, versesIn, findWord, _name: name };
})();
