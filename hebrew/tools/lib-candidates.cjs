'use strict';
// 赤版・旧約39書：未決定の用例に置く候補（キュー #979）。build-assignments.cjs が使う。決めるのではなく、ありうる語義を挙げるだけ
//
// 理由ごとの作り方（基準は、読んだ判定と突き合わせる前に決めた。assignments/REPORT-979.md）
//   X・S  合った条件の指す語義と、その条件を分けなくしている「挙げた箇所」の語義（印 c）
//   D     見出しの全語義（印 a）
//   N     同じ見出しの決定済みの用例と手がかりを比べて絞る（印 e）。絞れなければ見出しの全語義（印 a）
//   語義が一つだけの見出しは、候補も一つ（印 1）。決定ではない
//
// N の絞り方
//   1. 手がかりの値ごとに、同じ値を持つ決定済みの用例の語義の割合を出す。用例の少ない値は、見出し全体の割合に寄せる（2件分）
//   2. 割合を、見出し全体の割合からの離れ方（KL 情報量）で重みを付けて平均する
//   3. 割合の大きい語義から順に、合計が95%に届くまで採る。少なくとも二つ、多くて四つ
//   4. 四つ採っても85%に届かないとき、3件以上の用例を持つ手がかりが一つも無いときは、絞れないとする
//   5. 決定済みの用例が一つも無い語義は、割合が出せず、外す根拠も無いので、必ず候補に加える（上限の四つに数える）
//   並びは語義の番号順。割合の順ではない（順位は決め手にならないので、データにも画面にも出さない）
const MIN = 2, MAX = 4, STOP = 0.95, LOW = 0.85, EVIDENCE = 3, PULL = 2, FLOOR = 0.05;
const KEYS = ['英語グロス', 'グロスの中の語', 'TAHOT の意味タグ', 'かかる動詞とその語幹', '前置詞句の中心の名詞とその種類', '前置詞句がかかる名詞とその種類', '後ろからかかる名詞・接尾辞の指す相手とその種類', '主語・目的語とその種類、目的語の有無', '前後の語', '節の中の役割', '名詞・形容詞の性・数・状態', '動詞の無い節か、節にじかに付くか、後ろが節か'];
const SMALL = new Set('the a an of to and in on at for with by be is was are were he she it they them his her their will shall not i you your my me him who that from'.split(' '));

// 名詞の種類（signals/kinds.txt）
function loadKinds(text, nfc) {
  const m = new Map();
  for (const l of text.split('\n')) { if (!l.trim() || l.startsWith('//')) continue; const [k, v] = l.split('\t'); for (const x of v.trim().split(/\s+/)) m.set(nfc(x), k); }
  return m;
}
// 用例の手がかり。SYN・near は build-assignments.cjs の構文の部品
function features({ SYN, near, nfc, kinds }) {
  const kind = (ws) => {
    for (const w of [...ws].reverse()) {
      if (!w) continue;
      const k = kinds.get(nfc(w.lemma)); if (k) return k;
      if (w.morph === 'Np') return '人名ほか';
      if (/^[SP]p[12]/.test(w.morph)) return '話し手・聞き手';
      if (/^V.[rs]/.test(w.morph)) return '分詞';
      if (/^Ac/.test(w.morph)) return '数';
    }
    return '';
  };
  const lem = (w) => (w ? nfc(w.lemma) : ''), end = (a) => a[a.length - 1];
  return (w) => {
    const f = [], put = (k, v) => { if (v) f.push(`${k}=${v}`); };
    put('g', w.en || '∅');
    for (const t of new Set((w.en || '').split(/[_ ~]+/))) if (t && !SMALL.has(t)) put('gw', t);
    put('tg', w.tag);
    const v = SYN.v(w)[0], of = SYN.of(w), s = SYN.s(w), o = SYN.o(w);
    put('v', lem(v)); put('vs', v && v.stem);
    put('h', lem(SYN.h(w)[0])); put('hk', kind(SYN.hr(w)));
    put('ho', lem(SYN.host(w)[0])); put('hok', kind(SYN.host(w)));
    put('of', lem(end(of))); put('ofk', kind(of));
    put('s', lem(end(s))); put('sk', kind(s)); put('o', lem(end(o))); put('ok', kind(o));
    if (/^V/.test(w.morph)) put('o0', o.length ? 'n' : 'y');
    put('nx', lem(near(w, 1)[0])); put('pv', lem(near(w, -1)[0]));
    put('r', w.cr); if (/^[NA]/.test(w.morph)) put('mo', w.morph.slice(2));
    if (w.dir) put('dir', 1); if (w.nv) put('nv', 1); if (w.hc) put('hc', 1);
    return f;
  };
}
// 決定済みの用例 [{ j, f }] から、手がかりの値ごとの語義の件数を作り、未決定の用例の候補を返す関数にする。絞れなければ null
function narrower(known, K) {
  const tot = new Array(K).fill(0), count = new Map(), N = known.length;
  for (const { j, f } of known) { tot[j]++; for (const x of f) { let a = count.get(x); if (!a) count.set(x, a = new Array(K).fill(0)); a[j]++; } }
  const base = tot.map((x) => (x + 0.5) / (N + 0.5 * K));
  return (f) => {
    if (!N || K <= MIN) return null;
    const acc = base.map((p) => FLOOR * p); let W = FLOOR, seen = 0;
    for (const x of f) {
      const a = count.get(x); if (!a) continue;
      const n = a.reduce((s, y) => s + y, 0), q = a.map((y, j) => (y + PULL * base[j]) / (n + PULL));
      if (n >= EVIDENCE) seen++;
      const kl = q.reduce((s, y, j) => s + y * Math.log(y / base[j]), 0);
      W += kl; q.forEach((y, j) => { acc[j] += kl * y; });
    }
    if (!seen) return null;
    const p = acc.map((x) => Math.round(x / W * 1e9) / 1e9), rank = p.map((_, j) => j).sort((a, b) => p[b] - p[a] || a - b);
    const bare = tot.flatMap((x, j) => (x ? [] : [j]));
    let n = 0, s = 0;
    while (n < K && n < MAX - bare.length && (n < MIN || s < STOP)) s += p[rank[n++]];
    const js = [...new Set([...rank.slice(0, n), ...bare])];
    return s < LOW || js.length === K ? null : js.sort((a, b) => a - b);
  };
}
const BY = {
  c: '合った条件の指す語義', e: '決定済みの用例と手がかりを比べて絞ったもの', a: '見出しの全語義（絞れていない）', 1: '見出しの語義が一つだけ（候補も一つ。決定ではない）',
};
module.exports = { MIN, MAX, STOP, LOW, EVIDENCE, KEYS, BY, loadKinds, features, narrower };
