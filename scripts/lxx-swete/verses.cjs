'use strict';
/* 節番号の部品：範囲の圧縮と展開、第2エスドラス書の章 → エズラ記・ネヘミヤ記 */
const outBook = (code, ch) => (code === 'EZR' && +ch > 10 ? ['NEH', String(+ch - 10)] : [code, ch]);
const ranges = {
  expand(s) {
    const m = /^(\w+):(\d+)([a-z]?)(?:-(\d+))?$/.exec(s); if (!m) throw new Error('範囲の書き方 ' + s);
    if (!m[4]) return [m[1] + ':' + m[2] + m[3]];
    const o = []; for (let i = +m[2]; i <= +m[4]; i++) o.push(m[1] + ':' + i); return o;
  },
  pack(rows) {
    const out = []; let r = null;
    const P = (x) => { const [c, v] = x.split(':'); return [c, /^\d+$/.test(v) ? +v : NaN, v]; };
    const S = (c, a, z, raw) => c + ':' + (Number.isNaN(a) ? raw : a === z ? a : a + '-' + z);
    const flush = () => { if (r) out.push([S(r.a[0], r.a[1], r.a[1] + r.n, r.a[2]), S(r.b[0], r.b[1], r.b[1] + r.n, r.b[2])]); };
    for (const [x, y] of rows) {
      const a = P(x), b = P(y);
      if (r && a[0] === r.a[0] && b[0] === r.b[0] && a[1] === r.a[1] + r.n + 1 && b[1] === r.b[1] + r.n + 1) { r.n++; continue; }
      flush(); r = { a, b, n: 0 };
    }
    flush(); return out;
  },
};
module.exports = { outBook, ranges };
