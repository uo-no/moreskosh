#!/usr/bin/env node
/**
 * verify-pastel-collection.cjs — PasteL の保存・集まったもの・書き出しの組み立て（キュー #831）。通信も DOM も使わない。
 * 実行：node tests/verify-pastel-collection.cjs（npm run test:pastel に含む）
 */
'use strict';
const fs = require('fs'), path = require('path');
const PUB = path.join(__dirname, '..', 'public');
/* public/ の .js は type: module のため require できないので、読み込んで評価する */
const mod = (f, pre) => { const m = { exports: {} }; new Function('module', (pre || '') + fs.readFileSync(path.join(PUB, f), 'utf8'))(m); return m.exports; };
const PI = mod('app/pastel/pastel-index.js'), C = mod('app/pastel/pastel-collection.js'), AU = mod('app/pastel/pastel-authors.js'), FG = mod('app/pastel/pastel-figure.js'), CD = mod('app/compare/compare-data.js');
const books = fs.readFileSync(path.join(PUB, 'app/state/book-data.js'), 'utf8');
const AE = mod('app/account/account-export.js', books + ';\n');
const json = (f) => JSON.parse(fs.readFileSync(path.join(PUB, 'assets/data/pastel', f + '.json'), 'utf8'));
const ix = json('index');
const jaOf = ((m) => (f) => (m[f] = m[f] || json(f).ja))({});
let ng = 0;
const check = (n, ok, d) => { if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && d ? '  — ' + d : ''}`); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  const names = [...new Set(Object.values(ix.docs).filter((d) => d.tier !== 'J').map((d) => d.author_en))];
  check('索引の教父・文書のすべてに、時代・土地・紹介・出典がある（余分も無い）', eq(names.slice().sort(), Object.keys(AU).sort()) && names.every((n) => ['era', 'land', 'intro'].every((k) => AU[n][k]) && /^https:\/\/en\.wikisource\.org\//.test(AU[n].source.url)));

  const places = [{ book: 'LUK', ch: 2, from: 1, to: 7 }, { book: 'LUK', ch: 2, from: 3, to: 3 }, { book: 'ISA', ch: 53, from: 1, to: Infinity }];
  check('箇所は行にして戻しても同じ', places.every((p) => { const q = C.toPlace(C.toRow(p)); return q.book === p.book && q.ch === p.ch && q.from === p.from && q.to === p.to; }));
  const row = (p, id, at) => { const r = PI.select(ix, p.book, p.ch, p.to === Infinity ? null : p.from, p.to === Infinity ? null : p.to); return { r, row: { id, ...C.toRow(p), body: '貼った文' + id, head: '貼った文' + id, created_at: at, quotes: C.quoteRefs(r) } }; };
  const made = places.map((p, i) => row(p, 'r' + i, `2026-12-2${i}T01:00:00Z`));
  const all = Object.keys(ix.verses).flatMap((b) => Object.keys(ix.verses[b]).map((c) => row({ book: b, ch: +c, from: 1, to: Infinity }, 'x')));
  const same = (x) => { const back = C.restore(PI, ix, x.row); return eq(back.fathers.map((e) => [e.id, e.grade]), x.r.fathers.map((e) => [e.id, e.grade])) && eq(back.background.map((e) => e.id), x.r.background.map((e) => e.id)); };
  check(`保存した引用は、そのとき見えていた並びと区分に戻る（引用のある全${all.length}章）`, made.every(same) && all.every(same));
  check('引用は1回20件まで（DB の上限）', all.every((x) => x.row.quotes.length <= 20));

  const BOOKS = [{ key: 'ISA', name: 'イザヤ書', chapters: 66 }, { key: 'LUK', name: 'ルカ', chapters: 24 }];
  const rows = made.map((x) => x.row);
  const h = C.heat(rows, BOOKS);
  check('ヒートマップ：貼った章だけに濃淡がつく', h[1].levels[1] === 2 && h[0].levels[52] === 1 && h.flatMap((b) => b.levels).filter(Boolean).length === 2);
  check('濃淡は4段（1回・2回・3–4回・5回以上）', eq([0, 1, 2, 3, 4, 5, 9].map(C.level), [0, 1, 2, 3, 3, 4, 4]));

  const sh = C.shelves(PI, ix, rows, 'fathers');
  const ids = new Set(rows.flatMap((r) => r.quotes.map((q) => q.id)).filter((i) => !i.startsWith('PL-J')));
  check('文書の棚：出会った教父の引用がすべて、重ならずに、その人の文書へ入る', eq(sh.flatMap((a) => a.works.flatMap((w) => w.quotes.map((q) => q.id))).sort(), [...ids].sort())
    && sh.every((a) => a.works.every((w) => w.quotes.every((q) => q.author_en === a.key && q.doc === w.doc && q.rows.length))));
  check('棚は時代順で、ヨセフスは混ざらない', sh.length === names.length && sh.every((a, i) => !i || sh[i - 1].order <= a.order) && C.shelves(PI, ix, rows, 'josephus').every((a) => a.key === 'Josephus'));

  /* 段階（#851） */
  check('段階：0件・1件・各境目の直前と直後・全部（母数407と、割り切れる母数10・100）', eq([0, 1, 40, 41, 162, 163, 325, 326, 406, 407].map((n) => C.stageOf(n, 407)), [0, 1, 1, 2, 2, 3, 3, 4, 4, 5])
    && eq([0, 1, 3, 4, 7, 8, 9, 10].map((n) => C.stageOf(n, 10)), [0, 2, 2, 3, 3, 4, 4, 5]) && eq([9, 10, 39, 40, 79, 80, 99, 100].map((n) => C.stageOf(n, 100)), [1, 2, 2, 3, 3, 4, 4, 5]));
  check('段階：母数が小さいと重なる（3件なら 1・2・3件で 10%・40%・全部。1件なら1件で全部）', eq([1, 2, 3].map((n) => C.stageOf(n, 3)), [2, 3, 5]) && C.stageOf(1, 1) === 5 && C.stageOf(0, 0) === 0);
  const byAuthor = {};
  for (const [id, x] of Object.entries(ix.excerpts)) (byAuthor[ix.docs[x[0]].author_en] = byAuthor[ix.docs[x[0]].author_en] || []).push(id);
  const has = (key, n, extra) => ({ id: key + n, quotes: byAuthor[key].slice(0, n).concat(extra || []).map((id) => ({ id })) });
  const P0 = C.progress(ix, []);
  check('段階：母数は索引の抜粋の総数（著者ごとの合計が全抜粋と一致）。何も無ければ全員0', [...P0.values()].every((a) => a.total === byAuthor[a.key].length && a.stage === 0 && a.got === 0) && [...P0.values()].reduce((n, a) => n + a.total, 0) === Object.keys(ix.excerpts).length);
  const nO = byAuthor.Origen.length, tenO = Math.ceil(nO / 10), pO = (rs) => C.progress(ix, rs).get('Origen');
  check('段階：同じ抜粋に何度出会っても1件、索引に無い ID は数えない', pO([has('Origen', tenO - 1), has('Origen', tenO - 1), has('Origen', 1, ['PL-T3b-9999', 'constructor', undefined])]).got === tenO - 1
    && pO([has('Origen', tenO - 1), has('Origen', 1, ['PL-T3b-9999'])]).stage === 1 && pO([has('Origen', tenO)]).stage === 2 && pO([has('Origen', nO)]).stage === 5 && pO([{ id: 'x' }]).stage === 0);
  check('段階：ヨセフスも同じ数え方', C.progress(ix, [has('Josephus', Math.ceil(byAuthor.Josephus.length * 0.4))]).get('Josephus').stage === 3);
  const o9 = has('Origen', tenO - 1), o10 = has('Origen', tenO);
  check('知らせ：段階が上がった著者だけ。初めての出会いと、上がらないときは出さない', C.grown(ix, [o9], [o9, o10]).key === 'Origen' && !C.grown(ix, [o9], [o9, o9]) && !C.grown(ix, [], [o10]) && !C.grown(ix, [o10], [o10, has('Polycarp of Smyrna', 4)]));
  check('知らせ：同時に上がったら、最も進んだ1人', C.grown(ix, [o9, has('Polycarp of Smyrna', 1)], [o10, has('Polycarp of Smyrna', 4)]).key === 'Polycarp of Smyrna');
  const hits = (id, g) => Object.values(ix.verses).flatMap((c) => Object.values(c)).flatMap((v) => Object.values(v)).flat().filter((x) => x[0] === id && x[1] === g).length;
  check('代表の引用：直接引用の当たりの節が最も多いもの、同点は ID 順。直接引用が無い著者は言及から', Object.keys(byAuthor).every((k) => {
    const r = C.representative(PI, ix, k), g = byAuthor[k].some((id) => hits(id, 'A')) ? 'A' : 'B';
    const best = byAuthor[k].map((id) => [id, hits(id, g)]).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0][0];
    return r.id === best && r.grade === g && jaOf(r.file)[r.id];
  }) && C.representative(PI, ix, 'Martyrdom of Polycarp (anonymous)').grade === 'B');
  const fills = (svg) => [...svg.matchAll(/data-fill x="[\d.]+" y="\d+" width="([\d.]+)"/g)].reduce((s, m) => s + +m[1], 0);
  check('棚の埋まり具合は、割合に比例する', [0, 1 / 407, 0.1, 0.4, 0.8, 1].every((r) => Math.abs(fills(FG.shelf(r, 1)) - r * 24 * 8) < 0.01));
  const pics = names.map((k) => [1, 2, 3, 4, 5].map((s) => FG.figure(k, AU[k].land, s)));
  check('姿：5段階がすべて違う形で、文字・数字の表示が無い', pics.every((l) => new Set(l).size === 5 && l.every((s) => !/<text|<title/.test(s))));
  check('姿：書いた人の分からない文書は人の形にしない。不明・説だけの土地は背景に描かない', names.filter(FG.isDocument).length === 5 && pics.every((l, i) => /<circle/.test(l[4]) !== FG.isDocument(names[i])) && names.every((k) => !!FG.scene(AU[k].land) === !/不明|説/.test(AU[k].land)));

  const e = made[2].r.fathers[0], ja = json(e.file).ja[e.id], text = C.copyText(e, ja);
  const rec = CD.pastelRow({ book: 'ISA', ch: 53 }, Math.min(...e.main), e.id, text);
  check('FishGate の記録：種類・抜粋ID・下訳の状態と出典つきの訳文', rec.kind === 'pastel' && rec.citation === e.id && rec.body.startsWith('【未確認の下訳】') && rec.body.includes(ja) && rec.body.includes('CC BY-SA 4.0') && CD.samePastel(rec, { ...rec }) && !CD.samePastel(rec, { ...rec, verse: rec.verse + 1 }));
  check('形の合わない記録は作らない', !CD.pastelRow({ book: 'ISA', ch: 53 }, 0, e.id, text) && !CD.pastelRow({ book: 'ISA', ch: 53 }, 1, 'MRK 1:1', text) && !CD.pastelRow({ book: 'ISA', ch: 53 }, 1, e.id, ' '));
  const longest = Math.max(...Object.keys(ix.excerpts).map((id) => { const x = PI.entry(ix, id); return C.copyText({ ...x, grade: 'B', gradeLabel: '言及' }, jaOf(x.file)[id]).length; }));
  check(`いちばん長い訳文でも、記録の上限（20,000字）に収まる（${longest}字）`, longest < CD.COLLECT_BODY_MAX);

  const full = await C.expand(PI, rows, async (f) => json(f));
  check('書き出し：引用に著者・文書・節・状態・訳文が付き、貼った文・箇所・日時はそのまま', full.every((r, i) => r.body === rows[i].body && r.created_at === rows[i].created_at && r.quotes.length === rows[i].quotes.length && r.quotes.every((q) => q.author && q.work && q.ja && q.status_label === '未確認の下訳')));
  const data = { exported_at: '2026-12-24T00:00:00Z', collected: [{ ...rec, created_at: '2026-12-24T00:00:00Z' }], pastel: full };
  const t = AE.toText(data);
  check('テキスト：貼った文・箇所・日時・引用・翻訳状態がすべて入る', rows.every((r) => t.includes(r.body)) && t.includes('ルカの福音書 2:1–7（2026-12-20 10:00）') && t.includes('イザヤ書 53章') && [...ids].every((i) => t.includes(`${i}・未確認の下訳`)) && t.includes(ja.split('\n')[0]));
  const sec = AE._buildDoc(data).links;
  check('訳文は CC BY-SA の注記つきの別の節にあり、貼った文の節には混ざらない', sec[0].title === 'PasteL で貼った文' && !sec[0].notice.length && !sec[0].lines.includes(ja.split('\n')[0]) && sec.slice(1).length === 2 && sec.slice(1).every((s) => s.notice.join().includes('この節だけ')));
  const off = await C.expand(PI, rows, async () => { throw new Error('x'); });
  const t2 = AE.toText({ ...data, pastel: off });
  check('訳文が読めないときも、貼った文と、引用の番号・状態は落とさない', rows.every((r) => t2.includes(r.body)) && [...ids].every((i) => t2.includes(`${i}・draft_unconfirmed`)));
  check('PasteL を使っていない人の書き出しは変わらない', !AE.toText({ collected: [], exported_at: data.exported_at }).includes('PasteL'));
  globalThis.AccountExport = AE;
  const cp = mod('app/compare/compare-copy.js').build({ place: { label: 'イザヤ書 53章', url: 'https://example.com/' }, items: [rec] });
  check('FishGate のコピー（3つの形）にも、下訳の状態と CC BY-SA の注記つきで入る', [cp.html, cp.text, cp.markdown].every((s) => s.includes('PasteL の引用') && s.includes('【未確認の下訳】') && s.includes('この節だけ')));
  console.log(ng ? `\n${ng} 件 FAIL` : '\nすべて PASS');
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
