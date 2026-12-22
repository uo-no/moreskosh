#!/usr/bin/env node
'use strict';
/* 七十人訳の並べ方（public/app/compare/compare-lxx.js、キュー #757）を、39書・全章の実データで検査する。
   見るもの：黙ってずれる所・落ちる所・二重に出る所が無いこと、対応なしの件数と空欄の件数が同じこと。
   node scripts/lxx-swete/verify-display.cjs [--list]（--list：空欄の節の一覧も出す） */
const fs = require('fs');
const path = require('path');
require('../../public/app/compare/compare-lxx.js');   /* ブラウザ用の部品。globalThis に付く */
const LX = globalThis.CompareLxx;
const PUB = path.join(__dirname, '../../public');
const J = (u) => { try { return JSON.parse(fs.readFileSync(path.join(PUB, u), 'utf8')); } catch (_) { return null; } };
const getJson = async (u) => J(u);
const vm = J('/assets/data/lxx-swete/versemap.json');
const errs = []; const ok = (c, m) => { if (!c) errs.push(m); };

(async () => {
  const books = J('/assets/data/lxx-swete/meta.json').books;
  const sum = { chapters: 0, ja: 0, none: 0, ref: 0, text: 0, renumbered: 0, title: 0, head: 0, only: 0, supplied: 0, files: 0 };
  const per = []; const list = [];
  let expectNone = 0;
  for (const b of books) {
    const code = b.code;
    const ruler = J(`/assets/data/compare-ruler/JA1955/${code}.json`).chapters;
    /* 期待値は、画面の部品を通さずに対応表から直に数える */
    const mapped = new Set(); const targets = new Map();
    for (const [a, z] of vm.lxx[code]) { const x = LX.expand(a), y = LX.expand(z); x.forEach((k, i) => { mapped.add(k); if (!targets.has(y[i])) targets.set(y[i], []); targets.get(y[i]).push(k); }); }
    const print = []; for (const c of b.chapters) for (const v of J(`/assets/data/lxx-swete/${code}/${c}.json`).verses) print.push(`${c}:${v.v}`);
    const seen = new Map(); const see = (id, where) => { if (!seen.has(id)) seen.set(id, []); seen.get(id).push(where); };
    let bookNone = 0, bookOnly = 0;
    for (const ch of Object.keys(ruler)) {
      const verses = Object.keys(ruler[ch]).map(Number).filter((n) => n > 0).sort((x, y) => x - y);
      expectNone += verses.filter((v) => !mapped.has(`${ch}:${v}`)).length;
      const L = await LX.load(getJson, code, Number(ch), verses);
      ok(L.ok, `読めない ${code} ${ch}`); if (!L.ok) continue;
      sum.chapters++; sum.ja += verses.length;
      for (const r of LX.rowsFor(L, verses)) {
        const here = `${ch}:${r.v}`;
        const html = LX.mainHtml(L, r) + LX.extraHtml(L, r.before, r.v) + LX.extraHtml(L, r.after, r.v);
        ok(!/undefined|null/.test(html), `表示の欠け ${code} ${here}`);
        for (const m of r.main) {
          sum[m.state]++;
          if (m.state === 'none') { bookNone++; list.push(`${code} ${here}`); ok(!mapped.has(here), `対応があるのに空欄 ${code} ${here}`); ok(html.includes(LX.TEXT.none), `空欄の文が無い ${code} ${here}`); continue; }
          ok((targets.get(m.id) || []).includes(here), `対応表に無い組 ${code} ${here} ← ${m.id}`);
          if (m.state === 'ref') { ok((targets.get(m.id) || []).includes(`${ch}:${m.at}`), `指す行が違う ${code} ${here}`); continue; }
          see(m.id, here);
          if (m.verse.base === 'glaux') { sum.supplied++; ok(html.includes('cmp-lxx-sup'), `補完の印が無い ${code} ${here}`); }
          if (m.id !== here) { sum.renumbered++; ok(html.includes(`［七十人訳 ${m.id}］`), `番号の違いが見えない ${code} ${here} ← ${m.id}`); }
        }
        for (const [list2, side] of [[r.before, 'before'], [r.after, 'after']]) for (const x of list2) {
          sum[x.kind]++; bookOnly++; see(x.id, here + side);
          ok(!targets.has(x.id), `対応があるのに七十人訳だけの行 ${code} ${x.id}`);
          /* 印刷順で直前（題字などは直後）の対応節が、この行の節であること */
          if (/^prologue|^151:/.test(x.id)) continue;
          const i = print.indexOf(x.id); let j = i; const step = side === 'after' ? -1 : 1;
          while (print[j] && !targets.has(print[j])) j += step;
          ok((targets.get(print[j]) || []).includes(here), `置き場所が違う ${code} ${x.id} → ${here}（${side}）`);
        }
      }
    }
    /* すべての節が出る。二度出るのは、章をまたいで1つの節に入っている所だけ */
    for (const id of print) {
      const n = (seen.get(id) || []).length; const chs = new Set((targets.get(id) || []).map((k) => k.split(':')[0])).size;
      ok(n === Math.max(1, chs), `出る回数が違う ${code} ${id}：${n}`);
    }
    per.push([code, bookNone, bookOnly]);
  }
  ok(sum.none === expectNone, `空欄 ${sum.none} と対応なし ${expectNone} が違う`);
  /* 1章を開くときに取得するファイル数（対応表を除く） */
  let max = 0, total = 0, n = 0;
  for (const b of books) { const ix = LX.indexBook(vm.lxx[b.code]); for (const ch of Object.keys(J(`/assets/data/compare-ruler/JA1955/${b.code}.json`).chapters)) { const k = LX.filesFor(ix, b.code, ch).length; max = Math.max(max, k); total += k; n++; } }
  if (process.argv.includes('--list')) { console.log(list.join('\n')); console.log(per.map((x) => x.join('\t')).join('\n')); }
  if (errs.length) { console.error(errs.slice(0, 40).join('\n') + `\nNG ${errs.length}件`); process.exit(1); }
  console.log(`OK：${sum.chapters}章・口語訳${sum.ja}節。本文${sum.text}（番号が違う${sum.renumbered}・補完${sum.supplied}）、前の行を指す${sum.ref}、空欄${sum.none}＝対応なし${expectNone}、題字${sum.title}・冒頭の文${sum.head}・七十人訳だけ${sum.only}。1章の取得は平均${(total / n).toFixed(2)}・最大${max}ファイル`);
})();
