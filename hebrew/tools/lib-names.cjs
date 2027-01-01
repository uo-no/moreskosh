'use strict';
// 赤版・固有名詞と民族名の同定（キュー #981）の部品：STEPBible の TIPNR（人・地の一覧、CC BY 4.0）の読み込みと、TAHOT の個体の印との突き合わせ
//
// TIPNR から読むのは事実の欄だけ：名前の見出し（個体の区別）・両親・配偶者・子・部族や国・種類・参照箇所・番号。
// 次の欄は読まない（変数にも入れない）：「@」で始まる行（説明文。素材の注記で生成AIの文と明記）、「#」で始まる要約の欄、2列目の説明の欄（「時代」を含む。
// 初出の書から機械的に付いた値で、歴代志の人を一律に「分裂王国」とするなど事実として使えない）、訳語の欄。
const fs = require('fs');
const path = require('path');

const toCode = (s) => { const u = s.toUpperCase(); return u === 'NAM' ? 'NAH' : u; };
/* "David@Rut.4.17-Rev=H1732" → "David@Rut.4.17"（初出の箇所までを個体の鍵にする） */
const keyOf = (s) => s.replace(/=.*$/, '').replace(/\{|\}/g, '').replace(/(@[1-3A-Za-z]{3}\.\d+\.\d+[a-z]?)-.*$/, '$1').trim();

function loadTipnr(stepDir) {
  const dir = path.join(stepDir, 'Proper Nouns');
  const file = fs.readdirSync(dir).find((f) => /^TIPNR/.test(f));
  const lines = fs.readFileSync(path.join(dir, file), 'utf8').split(/\r?\n/);
  const recs = new Map(), byNum = new Map();
  let cur = null, section = '';
  const links = (f) => (f || '').split(/[,+]\s*/).map((x) => x.trim()).filter((x) => x.includes('@') && !/\(/.test(x)).map(keyOf);   // (?) 不確か・(a) 祖先・(d) 子孫などの印が付いた関係は使わない
  for (const l of lines.slice(155)) {
    if (l.startsWith('$=')) { section = /PERSON/.test(l) ? 'person' : /PLACE/.test(l) ? 'place' : 'other'; cur = null; continue; }
    if (!section || l.startsWith('@') || !l.trim()) continue;
    const c = l.split('\t');
    if (l.startsWith('–')) {
      if (!cur || /Total/.test(c[0])) continue;
      const num = (/^(H\d+[A-Za-z]?)«/.exec((c[2] || '').trim()) || [])[1];
      if (num) { if (!byNum.has(num)) byNum.set(num, new Set()); byNum.get(num).add(cur.key); }
      for (const m of c.slice(4).join(' ').matchAll(/([1-3A-Z][A-Za-z]{2})\.(\d+)\.(\d+)/g)) cur.refs.add(`${toCode(m[1])} ${+m[2]}:${+m[3]}`);
      continue;
    }
    if (cur) continue;   // 見出しの行は1つの記録に1行だけ
    const key = keyOf(c[0]);
    if (!key) continue;
    cur = { key, section, type: (c[8] || '').trim(), refs: new Set() };
    if (section === 'person') Object.assign(cur, { parents: links(c[2]), spouses: links(c[4]), children: links(c[5]), group: (c[6] || '').trim().replace(/^>$/, '') });
    if (recs.has(key)) throw new Error('TIPNR の見出しが重複: ' + key);
    recs.set(key, cur);
  }
  return { recs, byNum, file };
}

/* TAHOT の拡張タグから、名前の印（番号と個体の名）を取り出す */
function marksOf(full, byNum) {
  const out = [];
  for (const p of full.split(/\/(?=\{?H\d)|\\(?=H9)/)) {
    const m = /^\{?(H\d+[A-Za-z]?)=([^=]*)=(.*?)\}?\+?$/.exec(p);
    if (m && !/^H90/.test(m[1])) out.push({ num: m[1], label: m[3].includes('@') ? keyOf(m[3].split('»').pop().split('\\')[0].split('|').pop()) : '' });
  }
  const named = out.filter((x) => x.label);
  return named.length ? named : out.filter((x) => byNum.has(x.num));
}

/* 1語の個体を決める。返り値 [個体の鍵, 決め方]。ref は日本語訳（＝素材の英語訳に近い側）とヘブライ語の両方の番号 */
function resolve(full, refs, T) {
  const marks = marksOf(full, T.byNum);
  if (!marks.length) return [null, full ? 'no-name' : 'no-align'];
  const { num, label } = marks[0];
  const cand = [...(T.byNum.get(num) || [])];
  const [n, at] = label.split('@');
  const byLabel = T.recs.has(label) ? [label] : [...T.recs.keys()].filter((k) => at && k.endsWith('@' + at));
  const named = byLabel.length > 1 ? byLabel.filter((k) => k[0] === n[0]) : byLabel;
  const hit = (k) => refs.some((r) => T.recs.get(k).refs.has(r));
  if (cand.length === 1) {
    // 番号の側の個体がその箇所を挙げておらず、名の側の個体だけが挙げているときは、名の側をとる（アサフの2人は番号が入れ替わっている）
    if (named.length === 1 && named[0] !== cand[0] && !hit(cand[0]) && hit(named[0])) return [named[0], 'label'];
    return [cand[0], 'number'];
  }
  if (cand.length > 1) {
    const a = cand.filter((k) => named.includes(k)), b = a.length === 1 ? a : cand.filter((k) => k.split('@')[0] === n && hit(k));
    if (b.length === 1) return [b[0], 'number+label'];
    const c = cand.filter(hit);
    if (c.length === 1) return [c[0], 'number+ref'];
  }
  if (named.length === 1) return [named[0], 'label'];
  return [null, 'unresolved'];
}
module.exports = { loadTipnr, resolve, keyOf };
