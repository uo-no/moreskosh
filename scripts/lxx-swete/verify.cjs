#!/usr/bin/env node
'use strict';
/* 生成物 public/assets/data/lxx-swete/ の検査（入力の取り寄せは要らない。キュー #756）。 node scripts/lxx-swete/verify.cjs */
const fs = require('fs');
const path = require('path');
const { BOOKS } = require('./lib.cjs');
const { ranges } = require('./verses.cjs');
const D = path.join(__dirname, '../../public/assets/data/lxx-swete');
const J = (f) => JSON.parse(fs.readFileSync(path.join(D, f), 'utf8'));
const errs = []; const ok = (c, m) => { if (!c && errs.length < 50) errs.push(m); };

const meta = J('meta.json'); const has = new Set(); let words = 0, nfiles = 0;
ok(meta.books.length === 39 && meta.books.every((b, i) => b.code === BOOKS[i].code), '39書がそろっていない');
for (const b of meta.books) {
  ok(b.base === (b.code === 'ECC' ? 'glaux' : 'swete'), '底本の別 ' + b.code);
  const fsList = fs.readdirSync(path.join(D, b.code)).map((f) => f.replace(/\.json$/, '')).sort();
  ok(JSON.stringify(fsList) === JSON.stringify([...b.chapters].sort()), '章の一覧と実ファイルが違う ' + b.code);
  for (const ch of b.chapters) {
    const c = J(`${b.code}/${ch}.json`); const at = `${b.code} ${ch}`; nfiles++;
    ok(c.book === b.code && c.chapter === ch && c.base === b.base, '見出し ' + at);
    ok(c.license === 'CC BY-SA 4.0' && c.credit.length === 3 && c.credit[1].includes('GLAUx') && c.credit[2].startsWith('Changed by'), 'ライセンス表示 ' + at);
    ok(b.code === 'ECC' ? c.credit[0].includes('CC BY-SA 3.0') : c.credit[0].includes('Swete') && c.credit[0].includes('CC BY-SA 4.0'), '本文のライセンス ' + at);
    ok(c.verses.length, '節が無い ' + at);
    for (const v of c.verses) {
      const k = `${b.code} ${ch}:${v.v}`; ok(!has.has(k), '節の重複 ' + k); has.add(k); ok(/^\d+[a-z]?$/.test(v.v) && v.w.length, '節の形 ' + k);
      for (const w of v.w) {
        words++; const [form, after, st, lemma, tag] = w;
        ok(b.code === 'ECC' || /^[\p{Script=Greek}\p{M}’΄]+$/u.test(form), `語形 ${k} ${form}`);
        ok(form === form.normalize('NFC') && /^[.,·;:!)-]*$/.test(after), `句読点 ${k} ${form}${after}`);
        ok((st === 'G') === (b.code === 'ECC'), '出所 ' + k);
        if (st === 'A' || st === 'G') ok(typeof lemma === 'string' && lemma && /^.{9}$/.test(tag), `解析 ${k} ${form}`);
        else if (st === 'B') ok(Array.isArray(lemma) && lemma.length && !tag, `lemma 候補 ${k} ${form}`);
        else ok((st === 'P' || st === 'N') && !lemma && !tag, `未付与 ${k} ${form}`);
      }
    }
  }
}
const vm = J('versemap.json');
for (const side of ['lxx', 'hebrew']) for (const { code } of BOOKS) {
  ok(vm[side][code] && vm[side][code].length, `節対応が無い ${side} ${code}`);
  for (const [a, z] of vm[side][code]) { const x = ranges.expand(a), y = ranges.expand(z); ok(x.length === y.length, `範囲 ${code} ${a} ${z}`); if (side === 'lxx') y.forEach((v) => ok(has.has(code + ' ' + v), `対応先が無い ${code} ${v}`)); }
}
/* 位置の代表例：名のはっきりした節がずれていないか */
const text = (r) => { const [b, cv] = r.split(' '); const [c, v] = cv.split(':'); return J(`${b}/${c}.json`).verses.find((x) => x.v === v).w.map((w) => w[0]).join(' ').normalize('NFD').replace(/\p{M}/gu, ''); };
const to = (b, v) => vm.lxx[b].flatMap(([a, z]) => { const y = ranges.expand(z); return ranges.expand(a).map((k, i) => [k, y[i]]); }).filter(([k]) => k === v).map((x) => b + ' ' + x[1]);
for (const [b, v, want, re] of [['PSA', '23:1', '22:1', /ποιμαινει/], ['PSA', '51:1', '50:3', /ελεησον/], ['JER', '31:31', '38:31', /διαθηκην/], ['JER', '46:2', '26:2', /Φαραω/], ['1KI', '21:1', '20:1', /Ναβουθαι/], ['PRO', '31:10', '29:28', /γυναικα/],
  ['DAN', '3:28', '3:95', /Ναβουχοδονοσορ/], ['MAL', '4:5', '4:6', /Μνησθητε|νομου/], ['JOL', '2:28', '2:28', /πνευματ/], ['JOB', '40:15', '40:10', /θηρια/], ['JOS', '8:30', '9:3', /θυσιαστηριον/]]) {
  const t = to(b, v); ok(t.length === 1 && t[0] === `${b} ${want}` , `代表例 ${b} ${v} → ${t}（期待 ${want}）`); if (t[0]) ok(new RegExp(re.source, "i").test(text(t[0])) , `代表例の本文 ${b} ${v}：${text(t[0]).slice(0, 60)}`);
}
ok(to('1SA', '17:12').length === 0 && to('ISA', '53:5')[0] === 'ISA 53:5', '代表例（対応なし・同番号）');
if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
console.log(`OK：39書 ${nfiles}章ファイル、${has.size}節、${words}語、節対応`);
