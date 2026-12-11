/**
 * place-url.cjs — 作業台の箇所URL（キュー #643）を検証で作る。
 * 'ROM.1.1-7' → '/prep/rom/1-1-7'、'LUK.2.3' → '/prep/luk/2-3'、'ROM.1' → '/prep/rom/1'（旧 /prep/compare?ref= の書き方から）。
 */
'use strict';
function placeUrl(ref) {
  const m = /^([1-3]?[A-Z]{2,3})\.(\d+)(?:\.(\d+)(?:-(\d+))?)?$/.exec(String(ref));
  if (!m) throw new Error('placeUrl: 読めない箇所 ' + ref);
  const [, b, c, f, t] = m;
  const base = `/prep/${b.toLowerCase()}/${c}`;
  if (f == null) return base;
  if (t == null || t === f) return `${base}-${f}`;
  return `${base}-${f}-${t}`;
}
module.exports = { placeUrl };
