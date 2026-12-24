'use strict';
/*
 * refs.cjs — 当たりの聖書箇所（入力の番号）を、アプリの番号（新約＝bible_data/nt、旧約＝口語訳1955）に直す部品（キュー #828）
 *
 * 旧約の当たりは七十人訳の番号で付いている（例：詩篇118:121 ＝ 口語訳119:121）。貼られるのは日本語訳なので、口語訳の番号でないと引けない。
 * 入力の番号は箇所によって版が違う（ラルフス系・Swete 系・ヘブライ語系）。読み方の候補を3つに限って本文で確かめる（resolve の注）。
 * 決まらないものには口語訳の箇所を付けない。番号から推測で埋めない。人が判定したものは ref-hand.json（理由つき）。
 * Swete の節 → 口語訳の節は、既存の対応表 lxx-swete/versemap.json だけで決める。
 */
const fs = require('fs');
const path = require('path');
const { ranges, outBook } = require('../lxx-swete/verses.cjs');

const BOOKS = {
  Genesis: 'GEN', Exodus: 'EXO', Leviticus: 'LEV', Numbers: 'NUM', Deuteronomy: 'DEU', Joshua: 'JOS', Judges: 'JDG', Ruth: 'RUT',
  '1 Samuel': '1SA', '2 Samuel': '2SA', '1 Kings': '1KI', '2 Kings': '2KI', '1 Chronicles': '1CH', '2 Chronicles': '2CH',
  'Ezra-Nehemiah': 'EZR', Esther: 'EST', Job: 'JOB', Psalms: 'PSA', Proverbs: 'PRO', Ecclesiastes: 'ECC', 'Song of Songs': 'SNG',
  Isaiah: 'ISA', Jeremiah: 'JER', Lamentations: 'LAM', Ezekiel: 'EZK', Daniel: 'DAN', Hosea: 'HOS', Joel: 'JOL', Amos: 'AMO',
  Obadiah: 'OBA', Jonah: 'JON', Micah: 'MIC', Nahum: 'NAH', Habakkuk: 'HAB', Zephaniah: 'ZEP', Haggai: 'HAG', Zechariah: 'ZEC', Malachi: 'MAL',
  Matthew: 'MAT', Mark: 'MRK', Luke: 'LUK', John: 'JHN', Acts: 'ACT', Romans: 'ROM', '1 Corinthians': '1CO', '2 Corinthians': '2CO',
  Galatians: 'GAL', Ephesians: 'EPH', Philippians: 'PHP', Colossians: 'COL', '1 Thessalonians': '1TH', '2 Thessalonians': '2TH',
  '1 Timothy': '1TI', '2 Timothy': '2TI', Titus: 'TIT', Philemon: 'PHM', Hebrews: 'HEB', James: 'JAS', '1 Peter': '1PE', '2 Peter': '2PE',
  '1 John': '1JN', '2 John': '2JN', '3 John': '3JN', Jude: 'JUD', Revelation: 'REV',
};
const ORDER = Object.values(BOOKS);
ORDER.splice(ORDER.indexOf('EZR') + 1, 0, 'NEH');
const SAME_MIN = 0.6, MOVE_MIN = 0.6; // 節どうしの近さ
const HIT_MIN = 0.6; // 当たりの語が節に在る割合
const NT_FIX = { 'JHN 1:52': 'JHN 1:51' }; // 1:38 を2つに分ける版の番号
const WIDE = new Set(['PRO', '1KI', 'EXO', 'JER']); // 章ごと並びが違う書は書全体から探す

/* 照合キー：アクセント・大文字・語末形・省略記号を落とす */
const key = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ς/g, 'σ').replace(/[^α-ω]/g, '');
const cmpV = (a, b) => { const A = /^(\d+)(.*)$/.exec(a), B = /^(\d+)(.*)$/.exec(b); return A[1] - B[1] || (A[2] < B[2] ? -1 : A[2] > B[2] ? 1 : 0); };

const byRef = (a, b) => { const A = a.split(/[ :]/), B = b.split(/[ :]/); return ORDER.indexOf(A[0]) - ORDER.indexOf(B[0]) || parseInt(A[1]) - parseInt(B[1]) || cmpV(A[2], B[2]); };

function makeResolver(root, hand) {
  const pub = path.join(root, 'public');
  const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
  const vm = read(path.join(pub, 'assets/data/lxx-swete/versemap.json'));
  const merged = new Set(vm.merged);
  const fwd = new Map(), back = new Map(); // fwd：口語訳の節 → Swete の節。back： Swete の節 → 口語訳の節（複数あり得る）
  for (const [book, rows] of Object.entries(vm.lxx)) for (const [ja, lx] of rows) {
    const a = ranges.expand(ja), b = ranges.expand(lx);
    b.forEach((v, i) => { const k = book + ' ' + v; if (!back.has(k)) back.set(k, []); back.get(k).push(book + ' ' + a[i]);
      const j = book + ' ' + a[i]; if (!fwd.has(j)) fwd.set(j, []); fwd.get(j).push(k); });
  }
  for (const [ref, r] of Object.entries(hand.swete || {})) back.set(ref, r.ja);
  const chapters = new Map();
  const jaHas = (ref) => {
    const [, b, c, v] = /^(\w+) (\d+):(\w+)$/.exec(ref);
    const k = b + '/' + c;
    if (!chapters.has(k)) { const p = path.join(pub, 'translations/JA1955', b, c + '.json'); chapters.set(k, fs.existsSync(p) ? read(p).verses : {}); }
    return Object.prototype.hasOwnProperty.call(chapters.get(k), v);
  };

  /* 本文：書 → 節の列 [{ ref, ch, words:[[語形のキー, 見出し語のキー…]…] }]（印刷順）。kind：nt／swete／rahlfs（読書モードの七十人訳） */
  const DIRS = { nt: 'bible_data/nt', swete: 'assets/data/lxx-swete', rahlfs: 'bible_data/lxx' };
  const texts = new Map();
  function text(kind, book) {
    const id = kind + '/' + book;
    if (texts.has(id)) return texts.get(id);
    const list = [];
    const dir = path.join(pub, DIRS[kind], book);
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => /^\d+\.json$/.test(x)).sort((x, y) => parseInt(x) - parseInt(y)) : []) {
      const ch = parseInt(f), j = read(path.join(dir, f));
      if (kind === 'swete') for (const v of j.verses) list.push({ ref: `${book} ${ch}:${v.v}`, ch, words: v.w.map((w) => [key(w[0])].concat([].concat(w[3] || []).map(key))) });
      else {
        let cur = null;
        for (const t of j) { const r = `${book} ${ch}:${/:(\w+)!/.exec(t.ref)[1]}`; if (!cur || cur.ref !== r) list.push(cur = { ref: r, ch, words: [] }); cur.words.push([key(t.text), key(t.lemma)]); }
      }
    }
    const o = { list, at: new Map(list.map((x) => [x.ref, x])) };
    texts.set(id, o); return o;
  }

  const same = (f, w) => f.some((x) => x && w.includes(x));
  const cover = (F, words) => F.length ? F.filter((f) => words.some((w) => same(f, w))).length / F.length : 0;
  /* 2つの節の近さ：語順を保った一致（最長共通部分列）が、長い方の節に占める割合 */
  function near(A, B) {
    let prev = new Uint16Array(B.length + 1);
    for (let i = A.length - 1; i >= 0; i--) { const cur = new Uint16Array(B.length + 1); for (let j = B.length - 1; j >= 0; j--) cur[j] = same(A[i], B[j]) ? prev[j + 1] + 1 : Math.max(prev[j], cur[j + 1]); prev = cur; }
    return prev[0] / Math.max(A.length, B.length, 1);
  }

  /* 1節の対応：当たりの番号（ラルフス系の版）→ Swete の節 */
  const vmemo = new Map();
  function toSwete(ref) {
    if (vmemo.has(ref)) return vmemo.get(ref);
    const [, book, c, mark, v] = /^(\w+) (\d+)([a-z]?):(.+)$/.exec(ref);
    /* 箴言の 30b・31b 章は、後ろに置かれた 30:15 以下・31:10 以下の印。節番号は変わらない */
    const R = text('rahlfs', book).at.get(mark ? `${book} ${c}:${v}` : ref), T = text('swete', book);
    const own = T.at.get(ref);
    let out;
    if (!R) out = { how: 'notext', at: null, n: own ? 0 : null };
    else {
      const n0 = own ? near(R.words, own.words) : 0;
      if (n0 >= SAME_MIN) out = { how: 'same', at: ref, n: n0 };
      else {
        let best = null;
        for (const v of T.list) {
          if (Math.abs(v.ch - +c) > (WIDE.has(book) ? 99 : 1)) continue;
          const n = near(R.words, v.words);
          if (!best || n > best.n) best = { ref: v.ref, n };
        }
        if (best && best.n >= MOVE_MIN && best.n > n0 + 0.1) out = { how: best.ref === ref ? 'same' : 'moved', at: best.ref, n: best.n };
        else if (merged.has(ref)) out = { how: 'merged', at: ref, n: n0 };
        else out = { how: 'unsure', at: null, n: n0, best: best && best.ref, bn: best && best.n };
      }
    }
    vmemo.set(ref, out); return out;
  }

  /* 電子化に番号の印が無い節（merged）の文は、前の節に入っている */
  function before(S, ref) { const [p, v] = ref.split(':'); for (let n = parseInt(v) - 1; n > 0; n--) if (S.has(p + ':' + n)) return p + ':' + n; return null; }
  const sorted = (refs) => refs.slice().sort(byRef);

  /*
   * 当たり1件 → 口語訳の節。
   * 入力の番号は書や章によって版が違うので、読み方の候補を3つに限り、当たりの語（抜粋の中の一致範囲）が実際に在る節を選ぶ。
   *   swete：番号が Swete と同じ  ／  rahlfs：ラルフス系の番号。bible_data/lxx の節全体を橋渡しにして Swete の節へ
   *   ja：番号が口語訳（ヘブライ語系）と同じ（箴言の 30b・31b 章など）
   * 当たりの語だけで書全体を探すことはしない（決まり文句が別の箇所に当たるため）。
   */
  function resolve(hit, x) {
    const code = BOOKS[hit.bible_book]; if (!code) throw new Error('未知の書名 ' + hit.bible_book);
    const F = [];
    for (let i = hit.match_rel_start; i < hit.match_rel_end_exclusive; i++) F.push([key(x.forms[i]), key(x.lemmas_display[i])]);
    const src = sorted(hit.bible_secs.map((s) => { let [c, v] = s.includes('.') ? s.split('.') : ['1', s], b = code; if (b === 'EZR') [b, c] = outBook('EZR', c); return `${b} ${c}:${v}`; }));
    const done = (how, at, ja, cov, extra) => { const u = [...new Set(ja)]; return { src, how, at, ja: u.filter(jaHas), lost: u.filter((v) => !jaHas(v)), cov, words: F.map((f) => f[0]).join(' '), ...extra }; };
    const key1 = src.join(',');
    const h = (hand.hits || {})[key1]; if (h) return done('hand', [], h.ja, null);
    if (hit.bible_kind === 'NT') return done('nt', src, src.map((r) => NT_FIX[r] || r), null);

    const S = text('swete', src[0].slice(0, 3)).at;
    const plain = (r) => r.replace(/(\d)[a-z]:/, '$1:');
    const cands = [
      ['swete', src.map((r) => [r])],
      ['rahlfs', src.map((r) => { const t = toSwete(r); return t.at ? [t.at] : []; })],
      ['ja', src.map((r) => fwd.get(plain(r)) || [])],
    ].map(([how, at], i) => {
      const refs = [...new Set(at.flat())].filter((r) => S.has(r) || merged.has(r));
      const words = refs.flatMap((r) => (S.get(r) || S.get(before(S, r)) || { words: [] }).words);
      return { how, i, refs, cov: cover(F, words) };
    });
    const top = Math.max(...cands.map((c) => c.cov));
    const win = cands.filter((c) => c.cov === top);
    /* 同点のときは Swete と同じ番号。ただし、節全体の照合で全部の節が別の番号へ動くと分かっていれば、そちら */
    const allMoved = src.every((r) => toSwete(r).how === 'moved');
    const pick = (allMoved && win.find((c) => c.how === 'rahlfs')) || win[0];
    const rival = win.find((c) => c.refs.join() !== pick.refs.join()); // 同点で行き先が違う候補（報告用）
    if (top < HIT_MIN) {
      /* 当たりの語が Swete に無い（異読）が、節どうしは同じと確かめられるもの */
      const v = src.map(toSwete);
      if (v.every((t) => t.how === 'same')) return done('verse', v.map((t) => t.at), v.flatMap((t) => back.get(t.at) || []), top);
      if (src.every((r) => /[a-zα-ω]$/.test(r))) return done('addition', [], [], top); // 七十人訳だけの付加（番号に字が付く節）
      return done('none', [], [], top, { tried: cands.map((c) => `${c.how}:${c.refs.join('/')}=${c.cov.toFixed(2)}`).join(' ') });
    }
    return done(pick.how, pick.refs, pick.refs.flatMap((r) => back.get(r) || []), top, { rival: rival && rival.how + ':' + rival.refs.join() });
  }
  return { resolve, sortRefs: sorted };
}
module.exports = { makeResolver, BOOKS, ORDER };
