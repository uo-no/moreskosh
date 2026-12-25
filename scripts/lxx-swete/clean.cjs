'use strict';
/*
 * TEI 本文の転記ノイズ修正（キュー #756）。直した箇所は1件ずつ log に渡す。
 *   機械   … 規則だけで閉じるもの（このファイル）
 *   半機械 … 規則が候補を出し、語形の一覧（GLAUx 0527 の全語形）に照らして決めるもの（このファイルの lex を使う枝）
 *   人手   … fixes/ に箇所ごとに書いたもの
 * 上記の種類に当たらない誤読は直さない。電子化で抜けた節の補完は swete.cjs（fixes/ の fills）、残る脱落の疑いは報告書に出す。
 */
const { key0 } = require('./lib.cjs');

const ROMAN = '(?:X{0,3}(?:IX|IV|V?I{0,3})|XL|L)';
const GREEK = /[\u0370-\u03ff\u1f00-\u1fff]/;
const LATIN = /[A-Za-z\u00c0-\u024f\u1e00-\u1eff\u048f\u1d43-\u1d49]/;
/* 字形の似たラテン文字 → ギリシア文字。1字ずつ機械で決まるもの */
const HOMO = { A: 'Α', B: 'Β', E: 'Ε', H: 'Η', I: 'Ι', K: 'Κ', M: 'Μ', N: 'Ν', O: 'Ο', P: 'Ρ', T: 'Τ', X: 'Χ', Y: 'Υ', Z: 'Ζ', o: 'ο', v: 'ν', l: 'Ι' };
const BREATH = { '’': '\u0313', '‘': '\u0314' };
const DIG = '0-9\\u00b9\\u00b2\\u00b3\\u2070-\\u2079';
const SUP = { '⁰': 0, '¹': 1, '²': 2, '³': 3, '⁴': 4, '⁵': 5, '⁶': 6, '⁷': 7, '⁸': 8, '⁹': 9 };
const KIND = { // 種別 → [分類, 説明]
  sign: ['機械', '段落記号・行間記号の除去'], digit: ['機械', '数字・上付き数字・対照節番号の除去'], verseLetter: ['機械', '英字節の頭に付いた a/b… の除去'],
  roman: ['機械', '章末・章頭に入った欄外の章番号（ローマ数字）の除去'], bracket: ['機械', '校訂の角括弧の印を外す（語は残す）'],
  breathing: ['機械', '語頭に独立した気息記号を母音へ戻す'], punct: ['機械', '独立した句読点を前の語へ併合'], midCapital: ['機械', '語中の大文字を小文字へ（ΙΙ→Π を含む）'],
  stray: ['機械', '孤立した記号の除去'], sigma: ['機械', '語中の ς・語末の σ の直し'], homo: ['半機械', '字形の似たラテン文字 → ギリシア文字'],
  innerPunct: ['半機械', '語の中に入った句読点の除去、または語の分割'], mergeSigma: ['半機械', '語末の ς で癒着した2語の分割'], siglum: ['半機械', '欄外の写本記号（単独の1字）の除去'],
  fragment: ['半機械', '行末で切れた語の断片（単独の ἑ）の除去'], semi: ['半機械', '同じ誤読の一括置換（fixes/common.json の semi）'], iota: ['半機械', '下書きのイオタの欠けを補う'],
  latin: ['人手', 'ラテン文字の混入'], glyph: ['人手', '壊れた字形'], merge: ['人手', '癒着・分断'], apparatus: ['人手', '脚注（異読欄）の混入の除去'], dup: ['人手', '電子化で重複した語の除去'], supply: ['人手', '電子化で抜けた語・字を印刷版で確かめて補う'],
  move: ['人手', '隣の章・節に入った文を正しい章・節へ移動'], relabel: ['人手', '節番号の誤植'], annotation: ['人手', 'GLAUx の見出し語・形態の誤り（本文は変えない）'], split: ['機械', '本文に残る節番号の印で節を分ける'],
};

/* 節の列に対する修正：節番号の誤植 → 箇所別の置換 → 章境の移動 → 本文内の節番号での分割 */
function fixVerses(book, verses, fixes, log) {
  const mine = (at) => at.startsWith(book + ' ');
  const of = (at) => { const [c, v] = at.slice(book.length + 1).split(':'); return verses.filter((e) => e.ch === c && e.v === v); };
  const one = (at) => { const e = of(at); if (e.length !== 1) throw new Error('fixes/: 節が1つに決まらない ' + at); return e[0]; };
  for (const e of verses) e.text = e.text.replace(/[\u0080-\u009f]/g, '').replace(/\s+/g, ' ').normalize('NFC').replace(/\u037e/g, ';').replace(/\u0387/g, '·').replace(/[\u02bc]/g, '’').trim();
  for (const r of fixes.relabel.filter((x) => mine(x.at)).map((r) => [r, one(r.at)])) { log('relabel', r[1], r[1].ch + ':' + r[1].v, r[1].ch + ':' + r[0].to); r[1].v = r[0].to; }
  for (const x of fixes.edits.filter((y) => mine(y.at))) {
    const e = one(x.at); const n = e.text.split(x.from.normalize('NFC')).length - 1;
    if (n !== 1) throw new Error(`fixes/: ${x.at} に「${x.from}」が ${n} 回`);
    const i = e.text.indexOf(x.from.normalize('NFC'));
    const z = x.until ? e.text.indexOf(x.until.normalize('NFC'), i) + x.until.normalize('NFC').length : i + x.from.normalize('NFC').length;
    if (x.until && z < i + x.until.length) throw new Error('fixes/: until が無い ' + x.at);
    log(x.kind, e, e.text.slice(i, z), x.to, x.why);
    e.text = e.text.slice(0, i) + x.to.normalize('NFC') + e.text.slice(z);
  }
  for (const x of fixes.moves.filter((y) => mine(y.from))) {
    const a = one(x.from), z = one(x.to); const i = x.at ? a.text.lastIndexOf(x.at.normalize('NFC')) : 0;
    if (i < 0) throw new Error('fixes/: 移動の起点が無い ' + x.from);
    const tail = a.text.slice(i).replace(new RegExp(' ?' + ROMAN + '$'), '');
    a.text = a.text.slice(0, i).trim(); z.text = x.append ? z.text + ' ' + tail : tail + ' ' + z.text.replace(new RegExp('^' + ROMAN + '(?![A-Za-z])'), '');
    log('move', z, x.from + ' ' + tail, x.to + ' ' + tail);
  }
  const out = [];
  for (const e of verses) {
    if (e.v === '' && !e.text) continue;
    let cur = e; out.push(e);
    const have = (n) => verses.some((y) => y.ch === e.ch && parseInt(y.v, 10) === n);
    for (let guard = 0; guard < 5; guard++) {
      const v = parseInt(cur.v, 10); let hit = null;
      for (const m of cur.text.matchAll(new RegExp(`[(*]?([${DIG}]+)\\)?`, 'g'))) {
        const n = +[...m[1]].map((c) => (c in SUP ? SUP[c] : c)).join('');
        if (m.index > 1 && n > v && n <= v + 2 && !have(n)) { hit = [m, n]; break; }
      }
      if (!hit) break;
      const next = { ch: e.ch, v: String(hit[1]), text: cur.text.slice(hit[0].index + hit[0][0].length).trim() };
      cur.text = cur.text.slice(0, hit[0].index).trim();
      log('split', next, `${cur.v} ${hit[0][0]}`, `${cur.v}／${next.v}`);
      out.push(next); cur = next;
    }
  }
  return out;
}

/* 節の文字列 → 語（raw）の並び。ctx: v, edge（章の最初か最後の節）, lex（語形の一覧 key0→回数）, semi */
function tokenize(raw, ctx, log) {
  const { lex } = ctx;
  /* 数字の印は ΄（U+0384）の1つの字にそろえる。ʹ（U+02B9・U+0374）は文字の扱いなので、そのままだと ιςʹ の ς が語中とみなされ、語形の検査にも通らない（#862） */
  const s = raw.replace(/[\u02b9\u0374]/g, '΄').replace(/(\p{L}\p{M}*)-\s+’?(?=\p{Script=Greek})/gu, '$1'); // 行末ハイフンの連結（組版の復元。件数に入れない）
  const out = [];
  const queue = s.split(/\s+/).filter(Boolean);
  while (queue.length) {
    let t = queue.shift();
    const step = (kind, next) => { if (next !== t) { log(kind, t, next); t = next; } };
    step('sign', t.replace(/[§¶•|*"/\\>+^√£~�]|\?\?/g, ''));
    if (!t) continue;
    step('breathing', t.replace(/^’1(?=[οα])/, 'Ἰ')); // 「’1」は Ἰ の誤読
    if (new RegExp(`[${DIG}]`).test(t)) step('digit', t.replace(new RegExp(`\\(?[${DIG}][${DIG},b-]*[a-e]?\\)?`, 'g'), ''));
    const lv = /[a-u]$/.exec(ctx.v);
    if (lv && !out.length) step('verseLetter', t.replace(new RegExp('^(?:' + lv[0] + '|' + ({ a: 'ᵃ', b: 'ᵇ' }[lv[0]] || lv[0]) + ')(?=$|\\P{Script=Latin})', 'u'), ''));
    if (!t) continue;
    if (ctx.edge) {
      if (new RegExp('^' + ROMAN + '$').test(t)) { step('roman', ''); continue; }
      const m = out.length ? null : new RegExp('^' + ROMAN + '(?=[\\u0370-\\u03ff\\u1f00-\\u1fff])').exec(t);
      if (m && m[0]) step('roman', t.slice(m[0].length));
    }
    if (/[[\]]/.test(t)) step('bracket', t.replace(/[[\]]/g, ''));
    if (!t) continue;
    t = t.replace(/[\u1fbd\u1fbf\u0027]/g, '’').replace(/[\u2018\u1ffe]/g, '‘');
    if (/^‘γπ/.test(t) && ctx.semi[t]) step('semi', ctx.semi[t]);
    const b = /^([’‘])([Α-ΩA-Za-zα-ωl])/u.exec(t);
    if (b) {
      const L0 = HOMO[b[2]] || b[2];
      if (/[ΑΕΗΙΟΥΩΡαεηιουω]/.test(L0)) step('breathing', (L0 + (L0 === 'Ρ' ? BREATH['‘'] : BREATH[b[1]])).normalize('NFC') + t.slice(2));
      else step('stray', t.slice(1));
    } else if (/^[’‘](?=[\u1f00-\u1fff\u0386-\u038f])/u.test(t)) step('breathing', t.slice(1));
    /* 語の外側・内側の余分な印 */
    if (/\p{L}/u.test(t)) {
      if (/^[,]/.test(t) && out.length) { log('punct', out[out.length - 1] + ' ' + t, out[out.length - 1] + ', …'); out[out.length - 1] += ','; t = t.slice(1); }
      step('stray', t.replace(/^[·.:;?\u0384\u00a8´-]+/u, '').replace(/(\p{L})[‘]+(?=\p{L})/gu, '$1').replace(/῎$/, '').replace(/^([^(]*)\)/, '$1'));
    }
    step('stray', t.replace(/([.,·;:])’$/, '$1'));
    /* 語の中に入った句読点：つなげて語形一覧にあれば除く。両側が語なら分ける */
    const ip = /^([\p{L}\p{M}’]+)([.,·;:]+)([\p{L}\p{M}’]+)(.*)$/u.exec(t);
    if (ip) {
      const has = (x) => lex.has(key0(x));
      if (!has(ip[1] + ip[3]) && ip[3].length > 1 && (has(ip[3]) || has(ip[1]))) { log('innerPunct', t, ip[1] + ip[2] + ' ' + ip[3] + ip[4]); queue.unshift(ip[3] + ip[4]); t = ip[1] + ip[2]; } else step('innerPunct', ip[1] + ip[3] + ip[4]);
    }
    if (LATIN.test(t) && GREEK.test(t)) step('homo', [...t].map((c) => HOMO[c] || c).join('').normalize('NFC'));
    if (/^[A-Za-zΑΒ]$/.test(t)) { step('siglum', ''); continue; }
    if (t === 'ἑ') { step('fragment', ''); continue; }
    /* 語中の大文字（全部大文字の語＝書や巻の冒頭の組みは残す） */
    if (/^[ΙΤ]Ι(?=\p{Ll})/u.test(t)) step('midCapital', 'Π' + t.slice(2));
    const letters = [...t.normalize('NFD')].filter((c) => /\p{L}/u.test(c));
    const upper = letters.filter((c) => c !== c.toLowerCase()).length;
    if (upper && letters.length > 1 && upper !== letters.length) {
      let seen = false;
      step('midCapital', [...t].map((c) => { if (!/\p{L}/u.test(c)) return c; if (!seen) { seen = true; return c; } return c.toLowerCase(); }).join(''));
    }
    { const c = /^(.*?)([.,·;:]*)$/.exec(t); if (ctx.semi[c[1]]) step('semi', ctx.semi[c[1]] + c[2]); }
    /* ς と σ */
    if (/ς\p{L}/u.test(t)) {
      const cut = [...t.matchAll(/ς(?=\p{L}{2}|ὁ)/gu)].map((m) => [t.slice(0, m.index + 1), t.slice(m.index + 1)])
        .find(([x, y]) => !lex.has(key0(t)) && lex.has(key0(x)) && lex.has(key0(y)) && (lex.get(key0(y)) > 1) && [...key0(x)].length > 2);
      if (cut) { log('mergeSigma', t, cut.join(' ')); queue.unshift(cut[1]); t = cut[0]; } else step('sigma', t.replace(/ςς$/, 'ς').replace(/ς(?=\p{L})/gu, 'σ').replace(/σσ$/, 'ς'));
    }
    if (/σ(?=[.,·;]*$)/.test(t) && letters.length > 2) step('sigma', t.replace(/σ(?=[.,·;]*$)/, 'ς'));
    if (!/\p{L}/u.test(t)) {
      const p = t.replace(/[^.,·;:!]/g, '');
      if (p && out.length) { log('punct', out[out.length - 1] + ' ' + t, out[out.length - 1] + p); out[out.length - 1] += p; } else log('stray', t, '');
      continue;
    }
    out.push(t);
  }
  return out;
}

/* 語形と、前後の句読点に分ける。数を表す記号 ΄ と ͵（千の位）は語形に含める。ʹ は tokenize で ΄ にそろえてある */
function split(raw) {
  const m = /^([(]?)(͵?[\p{L}\p{M}’]+΄?)([.,·;:!)-]*)$/u.exec(raw);
  return m && !LATIN.test(m[2]) ? { form: m[2], pre: m[1], after: m[3] } : null;
}

module.exports = { fixVerses, tokenize, split, KIND };
