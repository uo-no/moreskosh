/*
 * ot-bridge.js — BibleRed（/biblered）と BibleGreen の旧約（七十人訳）を渡すときの、章・節の番号の読み替え（キュー #995）。window.OtBridge
 *
 * 番号は2通り：日本語訳の番号（BibleRed、BibleGreen の日本語訳の表示）と、七十人訳の番号（BibleGreen の原語から組む表示）。
 * 詩篇やエレミヤ書などは章の番号がずれるので（日本語訳の詩篇23篇＝七十人訳の22篇）、対応表 versemap.json で同じ箇所へ渡す。
 * 節の表記は compare-lxx.js と同じ（'3:1-30' は範囲、両側が一緒に進む）。
 */
(function () {
  'use strict';
  const URL_MAP = '/assets/data/lxx-swete/versemap.json';
  let raw = null;

  function expand(s) {
    const m = /^([^:]+):(\d+)(?:-(\d+))?([a-z]?)$/.exec(s);
    if (!m) return [s];
    const out = [];
    for (let i = Number(m[2]); i <= Number(m[3] || m[2]); i++) out.push(`${m[1]}:${i}${m[4]}`);
    return out;
  }
  const split = (k) => { const i = k.indexOf(':'); return { ch: k.slice(0, i), v: parseInt(k.slice(i + 1), 10) }; };

  function load() {
    if (!raw) {
      raw = fetch(URL_MAP).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); });
      raw.catch(() => { raw = null; });   /* 失敗は覚えない */
    }
    return raw;
  }

  /* [移る前の節, 移った先の節] の並び。toLxx＝日本語訳→七十人訳、逆は七十人訳→日本語訳 */
  function pairsOf(data, book, toLxx) {
    const out = [];
    for (const [a, z] of data.lxx[book] || []) {
      const x = expand(a), y = expand(z);
      x.forEach((k, i) => out.push(toLxx ? [split(k), split(y[i])] : [split(y[i]), split(k)]));
    }
    return out;
  }
  const first = (list) => list.reduce((m, p) => (!m || p[0].v < m[0].v ? p : m), null);

  /* 戻り値 { ch, verse }（verse＝0 は章の頭）。対応が無ければ null。
     節を指定していないときも、移った先の章が別の章の内容から始まるなら節まで返す（日本語訳の詩篇10篇＝七十人訳の9篇22節から） */
  function convert(data, book, ch, verse, toLxx) {
    const pairs = pairsOf(data, book, toLxx);
    const here = pairs.filter((p) => p[0].ch === String(ch));
    const exact = verse ? here.find((p) => p[0].v === Number(verse)) : null;
    const hit = exact || first(here);
    if (!hit) return null;
    const to = hit[1];
    const head = first(pairs.filter((p) => p[1].ch === to.ch).map((p) => [p[1], p[0]]));
    const midway = head && head[1].ch !== String(ch);
    return { ch: Number(to.ch), verse: exact || midway ? to.v : 0 };
  }

  window.OtBridge = {
    toLxx: (book, ch, verse) => load().then((d) => convert(d, book, ch, verse, true)),
    toJa: (book, ch, verse) => load().then((d) => convert(d, book, ch, verse, false)),
  };
})();
