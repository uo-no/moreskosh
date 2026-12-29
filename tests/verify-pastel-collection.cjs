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
const PI = mod('app/pastel/pastel-index.js'), C = mod('app/pastel/pastel-collection.js'), AU = mod('app/pastel/pastel-authors.js'), CD = mod('app/compare/compare-data.js');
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
  check('索引の教父・文書とヨセフスのすべてに、時代・土地・紹介・出典がある（余分も無い）', eq(names.concat('Josephus').sort(), Object.keys(AU).sort()) && Object.keys(AU).every((n) => ['era', 'land', 'intro'].every((k) => AU[n][k]) && /^https:\/\//.test(AU[n].source.url)) && names.every((n) => n === 'Josephus' || /^https:\/\/en\.wikisource\.org\//.test(AU[n].source.url)));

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

  /* 次の段階が近いか・次の1冊（#852） */
  const nearAt = (total) => Array.from({ length: total }, (_, i) => i + 1).filter((n) => C.near(n, total));
  check('影の境界：残りが区間の最後の1割か3件以内の、大きい方に入ったときだけ（母数1000：1割が効く、母数50：3件が効く）',
    eq([90, 91, 99, 100, 369, 370, 399, 400, 759, 760, 799, 800, 979, 980, 999, 1000].map((n) => C.near(n, 1000)), [false, true, true, false, false, true, true, false, false, true, true, false, false, true, true, false])
    && eq(nearAt(50), [2, 3, 4, 17, 18, 19, 37, 38, 39, 47, 48, 49]) && !C.near(0, 50) && !C.near(0, 1));
  const docsOf = (key) => C.progress(ix, [has(key, byAuthor[key].length - 1)]).get(key);
  check('文書ごとの集計：合計が著者の件数と一致し、次の1冊は残りの一番少ない、まだ満ちていない文書', [...P0.values()].every((a) => [...a.docs.values()].reduce((n, w) => n + w.total, 0) === a.total) && Object.keys(byAuthor).filter((k) => byAuthor[k].length > 1).every((k) => { const a = docsOf(k), w = a.docs.get(C.nextDoc(a)); return w && w.total - w.got === 1; }) && C.nextDoc(C.progress(ix, [has('Origen', 5)]).get('Origen')) === null);

  /* 証人の声（#852） */
  const speak = all.map((x) => ({ x, w: C.witnesses(x.r) }));
  check(`声：表示した引用の著者が1人1件ずつ時代順に並び、先頭が一番古い。ヨセフスは最後（全${all.length}章）`, speak.every(({ x, w }) => {
    const f = w.filter((e) => e.lane === 'fathers'), j = w.filter((e) => e.lane === 'josephus');
    return eq(w, f.concat(j)) && f.every((e, i) => !i || f[i - 1].order <= e.order) && new Set(w.map((e) => e.author_en)).size === w.length && eq(new Set(w.map((e) => e.author_en)).size, new Set(x.r.fathers.concat(x.r.background).map((e) => e.author_en)).size)
      && w.every((e) => { const m = x.r.fathers.concat(x.r.background).filter((y) => y.author_en === e.author_en); return m[0].id === e.id && (e.grade !== 'B' || m.every((y) => y.grade === 'B')); });
  }));
  const pastes = ['', 'はじめにことばがあった。すべてのものは、この方によって造られた。', 'あなたがたの光を人々の前で輝かせなさい。天におられるあなたがたの父をあがめるようになるためです。'];
  check('一行：すべての抜粋で、訳文の部分文字列。60字を超えたら切って「……」、超えなければそのまま', Object.keys(ix.excerpts).every((id) => { const t = jaOf(PI.entry(ix, id).file)[id]; return pastes.every((p) => { const l = C.lineOf(t, p); return l.body.length > 0 && t.includes(l.body) && l.body.length <= 60 && l.text === l.body + (l.cut ? '……' : ''); }); }));
  const s60 = 'い'.repeat(29) + '、' + 'う'.repeat(29) + '。', s61 = 'い'.repeat(29) + '、' + 'う'.repeat(30) + '。';
  check('一行の境界：60字はそのまま、61字は読点で切って「……」。読点が無ければ60字で切る', C.lineOf(s60).text === s60 && C.lineOf(s61).text === 'い'.repeat(29) + '……' && C.lineOf('え'.repeat(80)).text === 'え'.repeat(60) + '……');
  const two = '〔……〕道を。それゆえ、私は彼らに言う。人々の前に、光を輝かせよ、と父は命じた。';
  check('一行：貼った文と重なる文を選ぶ。重ならなければ、切れ端でない最初の文', C.lineOf(two, pastes[2]).text.startsWith('人々の前に') && C.lineOf(two, '').text === 'それゆえ、私は彼らに言う。');
  const old = { ...rows[2], id: 'old', created_at: '2026-12-01T00:00:00Z' }, key0 = made[2].r.fathers[0].author_en, m0 = C.firstMeeting(PI, ix, [...rows, old], key0);
  check('初めての出会い：一番古い行と、そのとき見えていた引用から決める。出会っていなければ null', m0.row.id === 'old' && m0.e.author_en === key0 && old.quotes.some((q) => q.id === m0.e.id) && C.firstMeeting(PI, ix, [], key0) === null);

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
  /* #935：コピーは「この箇所の書き出し」の一覧から */
  const CC = mod('app/compare/compare-copy.js'), lib = { CD: mod('app/compare/compare-data.js'), CL: mod('app/compare/compare-links.js'), CV: mod('app/compare/compare-viewed.js') };
  const its = CC.itemsOf({ lib, ref: { book: rec.book, ch: rec.chapter, from: 1, to: 60 }, records: [rec], viewed: [], senseLabel: () => '', linkLabel: (c) => c });
  const cp = CC.build({ place: { label: 'イザヤ書 53章', url: 'https://example.com/' }, proposition: '', verses: Array.from({ length: 60 }, (_, i) => i + 1), trs: [], items: its });
  check('FishGate のコピー（3つの形）にも、下訳の状態と CC BY-SA の注記つきで入る', [cp.html, cp.text, cp.markdown].every((s) => s.includes('PasteL の引用') && s.includes('【未確認の下訳】') && s.includes('「PasteL の引用」の項目だけ')));
  const isRef = (l) => /^ヨハネの福音書 1章$|^イザヤ書 53:1-12$/.test(l);
  check('#873 表示では末尾の箇所の行・©の行・空行を除く。本文の途中は残し、全部が除かれる時は元のまま',
    C.trimTail('本文一\n\n本文二\nイザヤ書 53:1-12\n聖書 新改訳2017©2017新日本聖書刊行会\n', isRef) === '本文一\n\n本文二' && C.trimTail('ヨハネの福音書 1章\n本文', isRef) === 'ヨハネの福音書 1章\n本文' && C.trimTail('ヨハネの福音書 1章', isRef) === 'ヨハネの福音書 1章');
  console.log(ng ? `\n${ng} 件 FAIL` : '\nすべて PASS');
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
