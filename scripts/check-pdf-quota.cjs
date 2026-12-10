#!/usr/bin/env node
/**
 * check-pdf-quota.cjs — /pdf の 1日3ページの判断（public/app/pdf/pdf-quota.js）の単体検査（キュー #466）
 *
 * ブラウザなし。decide の境界（枠なし・一括・続き・指紋の不一致・ページをまたぐ塊）と、保存（日付が変われば枠が戻る・続きの上限）を確かめる。
 * ブラウザでの実測（印刷ページ数との一致・分割の合計）は tests/browser/verify-pdf-quota.cjs。
 */
'use strict';
const path = require('path');
require(path.join(__dirname, '..', 'public', 'app', 'pdf', 'pdf-quota.js')); // package.json が type: module なので ESM として読まれ、globalThis に載る
const Q = globalThis.PdfQuota;
let fail = 0;
const ok = (c, l, e) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${e ? '  ' + e : ''}`); if (!c) fail++; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* 塊が1ページに n 個ずつ並ぶ冊子（clean）：leaves[i] = { f, l }。ページ数 N = 塊のページ + 出典欄 0 */
const flat = (pages, per, sig) => ({ pages, sig: sig || 's', leaves: Array.from({ length: pages * per }, (_, i) => ({ f: Math.floor(i / per) + 1, l: Math.floor(i / per) + 1 })) });

ok(Q.DAILY_PAGES === 3, '1日3ページ');
ok(Q.TEXT_CUT_A === '今日の分（3ページ）はここまでです。残りは明日、続きから印刷できます。' && Q.TEXT_CUT_B === '今日の印刷分（3ページ）は終わりました。この冊子の印刷は明日できます。' && Q.TEXT_DONE === '今日の印刷分は終わりました' && Q.textLeft(2) === '今日の印刷分 あと2ページ' && Q.TEXT_NOTE === '必要な分だけを取り出して使う形にしています。印刷は1日3ページまでです。', '凍結文案どおり');

/* 枠なし */
ok(Q.decide(flat(5, 4), null, 3, 3).kind === 'limit', '使い切った日は limit');
ok(Q.decide(flat(5, 4), null, 4, 3).kind === 'limit', '使用量が枠を超えていても limit');

/* 3ページ以内：一括生成そのもの */
let d = Q.decide(flat(3, 4), null, 0, 3);
ok(d.kind === 'chunk' && d.whole && d.final && d.pages === 3 && d.i0 === 0, '3ページ以内は一括（何も削らない）');
d = Q.decide(flat(2, 4), null, 1, 3);
ok(d.whole && d.pages === 2, '2ページを残り2ページで（1ページ使用済み）一括');
d = Q.decide(flat(3, 4), null, 1, 3);
ok(!d.whole && !d.final && d.from === 1 && d.to === 2 && d.pages === 2 && d.next.page === 3, '3ページを残り2ページで：2ページまで・続きは3ページ目の先頭の塊から');

/* 3ページを超える：切れ目は一括生成のページの切れ目 */
const b = flat(10, 4);
d = Q.decide(b, null, 0, 3);
ok(d.kind === 'chunk' && d.i0 === 0 && d.i1 === 12 && d.from === 1 && d.to === 3 && d.pages === 3 && d.clean && !d.final && d.next.leaf === 12 && d.next.page === 4, '10ページ：最初は1〜3ページ、続きは12番目の塊（4ページ目）から');
d = Q.decide(b, { leaf: 12, sig: 's' }, 0, 3);
ok(d.resumed && d.i0 === 12 && d.from === 4 && d.to === 6 && d.pages === 3, '続き：4〜6ページ');
d = Q.decide(b, { leaf: 36, sig: 's' }, 0, 3);
ok(d.final && d.i0 === 36 && d.from === 10 && d.to === 10 && d.pages === 1 && !d.whole, '最後：10ページ（出典欄つき・一括ではない）');
let sum = 0, prog = null, steps = 0, covered = [];
for (;;) {
  const x = Q.decide(b, prog, 0, 3); steps++;
  sum += x.pages; covered.push([x.i0, x.i1]);
  if (x.final) break;
  prog = { leaf: x.next.leaf, sig: 's' };
}
ok(steps === 4 && sum === 10, '全部作ると4回・ページ数の合計は一括と同じ', `${steps}回・${sum}`);
ok(covered.every((c, i) => i === 0 ? c[0] === 0 : c[0] === covered[i - 1][1]) && covered[covered.length - 1][1] === b.leaves.length, '塊の範囲が欠けも重なりもなくつながる');

/* 指紋が違う続きは使わない */
d = Q.decide(b, { leaf: 12, sig: 'other' }, 0, 3);
ok(!d.resumed && d.i0 === 0, '指紋が違えば最初から');
d = Q.decide(b, { leaf: 999, sig: 's' }, 0, 3);
ok(!d.resumed && d.i0 === 0, '位置が範囲外なら最初から');

/* 枠の最後のページをまたぐ塊：手前の切れ目を探す（合計を保つ）。なければまたぐ塊を次回へ回す */
const straddle = { pages: 6, sig: 'x', leaves: [{ f: 1, l: 1 }, { f: 2, l: 2 }, { f: 3, l: 4 }, { f: 4, l: 4 }, { f: 5, l: 5 }, { f: 6, l: 6 }] };
d = Q.decide(straddle, null, 0, 3);
ok(d.clean && d.to === 2 && d.i1 === 2 && d.next.leaf === 2 && d.next.page === 3, '3ページの切れ目が塊をまたぐ→2ページの切れ目（きれい）まで戻る');
const noClean = { pages: 6, sig: 'y', leaves: [{ f: 1, l: 2 }, { f: 2, l: 3 }, { f: 3, l: 4 }, { f: 4, l: 5 }, { f: 5, l: 6 }, { f: 6, l: 6 }] };
d = Q.decide(noClean, null, 0, 3);
ok(!d.clean && !d.final && d.i1 >= 1 && d.pages <= 3, 'きれいな切れ目がなければ、枠に収まる塊までで止める', JSON.stringify(d));
const huge = { pages: 6, sig: 'z', leaves: [{ f: 1, l: 5 }, { f: 5, l: 6 }] };
d = Q.decide(huge, null, 0, 3);
ok(d.kind === 'chunk' && d.i1 >= 1, '1つの塊が枠より長くても止まらない（最低1塊は進む）');
const footerPage = { pages: 4, sig: 'f', leaves: [{ f: 1, l: 1 }, { f: 2, l: 2 }, { f: 3, l: 3 }] }; // 塊は3ページで尽き、出典欄が4ページ目
d = Q.decide(footerPage, null, 0, 3);
ok(d.final && d.to === 4 && d.overrun === true, '塊が尽き出典欄だけが次のページに回るときは、出典欄までを今回に含める（最大1ページはみ出す）');
ok(Q.decide({ pages: 1, sig: 'e', leaves: [] }, null, 0, 3).whole, '塊がない冊子は一括');

/* 保存 */
const mem = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; };
const st = mem();
ok(Q.usedToday(st, '2026-12-01') === 0, '初期は0ページ');
Q.addUsed(st, '2026-12-01', 2); Q.addUsed(st, '2026-12-01', 1);
ok(Q.usedToday(st, '2026-12-01') === 3, '同じ日は加算される');
ok(Q.usedToday(st, '2026-12-02') === 0, '日付が変われば枠が戻る');
Q.addUsed(st, '2026-12-02', 1);
ok(Q.usedToday(st, '2026-12-02') === 1 && Q.usedToday(st, '2026-12-01') === 0, '日付をまたぐと前日の分は引き継がない');
Q.setProgress(st, 'k1', { leaf: 5, page: 2, sig: 'a' });
ok(Q.progressOf(st, 'k1').leaf === 5 && Q.progressOf(st, 'nope') === null, '続きの保存と取得');
Q.setProgress(st, 'k1', null);
ok(Q.progressOf(st, 'k1') === null, '続きを消せる');
for (let i = 0; i < 30; i++) Q.setProgress(st, 'p' + i, { leaf: i, sig: 'a' });
ok(Object.keys(JSON.parse(st.getItem(Q.PROGRESS_KEY))).length === 20, '続きは直近20件まで');
const broken = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } };
ok(Q.usedToday(broken, '2026-12-01') === 0 && (Q.addUsed(broken, 'd', 1), true) && Q.progressOf(broken, 'k') === null, '保存が使えなくても例外にならない');
ok(Q.today(new Date(2026, 11, 1)) === '2026-12-01', '日付は端末のローカル日付');
ok(Q.keyOf('t', { headwords: 3, tokens: 9 }) === 't|3|9', '続きのキー');

/* 試用モード（#480） */
ok(Q.TRIAL_KEY === 'pdf_trial_v1' && Q.TRIAL_TOKEN === 'family2026' && Q.TEXT_TRIAL === '試用中（上限なし）', '試用：キー・トークン・ラベルが凍結どおり');
{
  const mk = () => { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; }, m }; };
  let s1 = mk();
  ok(Q.isTrial(s1, '') === false && Q.isTrial(s1, '?trial=nope') === false && Q.isTrial(s1, '?trial=') === false && !('pdf_trial_v1' in s1.m), '試用：トークンなし・値が違うときは何も起きない（保存もしない）');
  ok(Q.isTrial(s1, '?x=1&trial=family2026') === true && s1.m.pdf_trial_v1 === '"1"', '試用：トークンで有効化し保存、以後パラメータなしでも試用');
  ok(Q.isTrial(s1, '') === true && Q.isTrial(s1, '?trial=nope') === true, '試用：保存後は値が違っても解除されない（解除UIなし）');
  ok(Q.isTrial(broken, '?trial=family2026') === true && Q.isTrial(broken, '') === false, '試用：保存が使えなくても例外にならず、そのページ読み込みでは有効');
  ok(Object.keys(s1.m).every((k) => k === 'pdf_trial_v1'), '試用：判定は pdf_quota_v1・pdf_progress_v1 に触れない');
}

/* 有料分（#634）：無料枠が先・1回10ページ分まで・残高不足は作れる分まで（続き方式）・使い放題は引かない */
{
  ok(Q.MAX_PAID_PER_GEN === 10 && Q.PRICE_PER_PAGE === 40, '有料：1回10ページ分まで・¥40/ページ');
  const B30 = flat(30, 2), B8 = flat(8, 2), B2 = flat(2, 2);
  const same = (a, b) => eq(a.dec, b) && a.paid === 0;
  ok(same(Q.planPaid(B8, null, 0, 3, null), Q.decide(B8, null, 0, 3)), '有料：残高なし（未ログイン）は decide と同じ・引かない');
  ok(same(Q.planPaid(B8, null, 0, 3, { balance: 0, unlimited: false }), Q.decide(B8, null, 0, 3)), '有料：残高0は decide と同じ');
  ok(same(Q.planPaid(B2, null, 0, 3, { balance: 50 }), Q.decide(B2, null, 0, 3)), '有料：無料枠で最後まで収まるなら引かない');
  let p = Q.planPaid(B8, null, 0, 3, { balance: 50 });
  ok(p.dec.whole && p.dec.final && p.dec.pages === 8 && p.free === 3 && p.paid === 5, '有料：8ページ＝無料3＋有料5、全体を印刷', JSON.stringify({ free: p.free, paid: p.paid }));
  p = Q.planPaid(B8, null, 3, 3, { balance: 50 });
  ok(p.dec.whole && p.free === 0 && p.paid === 8, '有料：無料枠を使い切った日は全部有料（8）');
  p = Q.planPaid(B30, null, 0, 3, { balance: 50 });
  ok(p.dec.whole && p.dec.pages === 30 && p.free === 3 && p.paid === 10 && p.need === 27, '有料：残り27ページでも引くのは10ページ分まで、最後まで印刷（料金の上限）');
  p = Q.planPaid(B30, null, 0, 3, { balance: 4 });
  ok(p.dec.kind === 'chunk' && !p.dec.final && p.dec.pages === 7 && p.free === 3 && p.paid === 4 && p.dec.next.page === 8, '有料：残高4なら無料3＋有料4の7ページまで、続きは8ページ目から', JSON.stringify({ pages: p.dec.pages, paid: p.paid }));
  p = Q.planPaid(B30, null, 0, 3, { balance: 9 });
  ok(!p.dec.final && p.dec.pages === 12 && p.paid === 9, '有料：上限10に1足りない残高9は 3＋9＝12ページまで');
  p = Q.planPaid(B30, null, 0, 3, { balance: 10 });
  ok(p.dec.final && p.dec.pages === 30 && p.paid === 10, '有料：残高がちょうど10なら最後まで');
  const prog = { leaf: 2 * 12, page: 13, sig: 's' };
  p = Q.planPaid(B30, prog, 0, 3, { balance: 50 });
  ok(p.dec.resumed && p.dec.from === 13 && p.dec.final && p.dec.pages === 18 && p.paid === 10, '有料：続きの位置から最後まで（18ページ、引くのは10）');
  p = Q.planPaid(B8, null, 1, 3, { balance: 0, unlimited: true });
  ok(p.unlimited && p.dec.whole && p.free === 2 && p.paid === 0, '有料：使い放題は無料枠を先に使い、引かずに最後まで');
  p = Q.planPaid(B8, null, 0, 3, { balance: 2.9 });
  ok(p.paid === 2 && p.dec.pages === 5 && !p.dec.final, '有料：残高は整数で扱う');
}

console.log(fail ? `\ncheck-pdf-quota: FAIL (${fail})` : '\ncheck-pdf-quota: PASS');
process.exit(fail ? 1 : 0);
