#!/usr/bin/env node
/**
 * verify-biblue-road.cjs — BiBlue（/biblue、キュー #865）の道の中身と、しおり・完了・保存の動き
 *   node tests/verify-biblue-road.cjs
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const PUB = path.join(__dirname, '..', 'public'), read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8'), json = (f) => JSON.parse(read(f));
const mod = (f) => { const m = { exports: {} }; new Function('module', read(f))(m); return m.exports; };
let ng = 0;
const check = (n, ok, d) => { if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && d ? '  — ' + d : ''}`); };

const R = mod('app/biblue/biblue-road.js'), I = mod('app/pastel/pastel-index.js'), C = mod('app/pastel/pastel-collection.js');
const index = json('assets/data/pastel/index.json'), bible = json('assets/data/pastel-text/ja1955.json');
const jaOf = (id) => json(`assets/data/pastel/${index.excerpts[id][3]}.json`).ja[id];

/* 本棚 */
check('棚段は6つ（中間時代は無い）。脇の棚は諸書だけ', R.SHELVES.length === 6 && !JSON.stringify(R.SHELVES).includes('中間') && R.SHELVES.filter((s) => s.side).map((s) => s.name).join() === '諸書');
check('本は22冊（9・4・4・2・2・1）。id は重ならない', R.SHELVES.map((s) => s.books.length).join() === '9,4,4,2,2,1' && new Set(R.BOOKS.map((b) => b.id)).size === 22);
const lost = R.BOOKS.flatMap((b) => { const t = b.on.flatMap(([k, a, z]) => bible[k].slice((a || 1) - 1, z).flat()).join('\n'); return b.scene.filter((w) => !t.includes(w)).map((w) => `${b.name}：${w}`); });
check('表紙の景色の語は、すべて口語訳のその範囲に出てくる', !lost.length, lost.join(' / '));

/* ユニット1 */
const steps = R.BOOKS[0].steps;
check('ステップはユニット1の7つだけ。ほかの本は中身なし', steps.length === 7 && R.BOOKS.slice(1).every((b) => !b.steps.length));
check('箇所は創世記1–11章の順で、1つの章の中の5〜15節', steps.every((s, i) => s.book === 'GEN' && s.ch <= 11 && s.to - s.from >= 4 && s.to - s.from <= 14 && s.to <= bible.GEN[s.ch - 1].length && (!i || s.ch * 100 + s.from > steps[i - 1].ch * 100 + steps[i - 1].to)));
for (const s of steps) {
  const hits = I.find(index, s.book, s.ch, s.from, s.to), lead = hits.find((e) => e.id === s.lead), back = s.back && hits.find((e) => e.id === s.back);
  check(`${s.id}：主役は箇所に当たる教父の抜粋、背景は箇所に当たるヨセフス`, lead && lead.lane === 'fathers' && (!s.back || (back && back.lane === 'josephus')));
  check(`${s.id}：この箇所に教父かヨセフスの直接引用がある`, hits.some((e) => e.grade === 'A'));
  for (const [id, line] of [[s.lead, s.line]].concat(s.back ? [[s.back, s.backLine]] : [])) {
    const ja = jaOf(id), out = C.lineOf(ja, line);
    check(`${s.id}：一行は ${id} の訳文の中の文そのまま`, ja.includes(line) && ja.includes(out.body) && line.includes(out.body), out.text);
  }
}
const n = {}; for (const s of steps) { const a = I.entry(index, s.lead).author_en; n[a] = (n[a] || 0) + 1; }
check('主役は5人以上で、オリゲネスは1回まで', Object.keys(n).length >= 5 && (n.Origen || 0) <= 1, JSON.stringify(n));

/* しおりと完了 */
const zero = { started: false, at: null, done: [], met: {} }, id = (i) => steps[i].id;
const fin = (st, i, who = ['x']) => R.finish(st, 'world', id(i), who);
let st = R.start(zero, 'isaiah');
check('途中の本から始めると、しおりはそこに。前の本は終えたことにしない', st.at.book === 'isaiah' && !st.done.length && R.BOOKS.every((b) => !R.bookDone(st, b)));
st = R.start(zero, 'world');
check('創世記から始めると、最初のステップにしおり', st.at.step === id(0));
st = fin(st, 0).state;
check('終えると色が付き、しおりは次へ', st.done.join() === id(0) && st.at.step === id(1));
st = fin(st, 3).state;
check('飛ばすと、しおりは飛ばした先の次へ。飛ばした所は未完了', st.at.step === id(4) && st.done.length === 2);
const back1 = fin(st, 1).state;
check('飛ばしたステップを後から終えても、しおりは戻らない', back1.at.step === id(4) && back1.done.includes(id(1)));
const twice = fin(st, 0, ['y']);
check('2回目に読んでも、完了もしおりも変わらない', twice.state.done.join() === st.done.join() && twice.state.at.step === id(4) && !twice.completed);
let all = st, ends = [];
for (const i of [4, 5, 6, 1, 2]) { const r = fin(all, i); all = r.state; ends.push(r.completed); }
check('最後まで行くと、しおりは次の本へ。残りを後で終えても動かない', all.at.book === 'fathers');
check('本を終えた知らせは、全部そろった1回だけ', ends.join() === 'false,false,false,false,true' && R.bookDone(all, R.BOOKS[0]));
check('初めて出会ったステップを覚える（2回目に開いても出会いカード、別のステップでは出さない）', st.met.x === id(0) && R.firstMeeting(st, id(0), 'x') && !R.firstMeeting(st, id(1), 'x') && R.firstMeeting(st, id(1), 'z'));

/* 端末の保存（app-storage.js） */
const disk = {}, boot = (deny) => { const w = { }; vm.runInNewContext(read('assets/js/app-storage.js'), { window: w, localStorage: { getItem: (k) => disk[k] || null, setItem(k, v) { if (deny) throw new Error('full'); disk[k] = v; } } }); return w.App.storage; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
check('まだ何も無いときは空の歩み', same(boot().getBiblue(), zero));
disk.app_user_data = JSON.stringify({ version: 1, notes: [{ ref: 'a', content: 'b' }] });
check('保存して開き直すと戻る。ほかの保存は消えない', boot().setBiblue(all) === true && same(boot().getBiblue(), all) && JSON.parse(disk.app_user_data).notes.length === 1);
boot().addRecentVerse({ ref: 'x' });
check('別の画面が保存しても、歩みは残る', same(boot().getBiblue(), all));
check('書けない端末では false を返す', boot(true).setBiblue(zero) === false);
disk.app_user_data = JSON.stringify({ biblue: { at: 3, done: [1, 'ok'], met: { a: 1 }, started: 'yes' } });
check('壊れた保存でも開ける', same(boot().getBiblue(), { started: false, at: null, done: ['ok'], met: {} }));

/* 導線：BiBlue 以外のファイルから /biblue へのリンクが無い */
const walk = (d) => fs.readdirSync(path.join(PUB, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
const files = fs.readdirSync(PUB).filter((f) => /\.(html|js|xml|webmanifest)$/.test(f)).concat(walk('app'), walk('assets/js'), walk('assets/i18n')).filter((f) => !/biblue/.test(f));
const door = files.filter((f) => /["'`(=]\/biblue|biblue-page/.test(read(f).replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '')) && f !== 'app/pastel/pastel-record.js');
check('既存の画面から /biblue への導線が無い', files.length > 100 && !door.length, door.join(' '));

console.log(ng ? `\n${ng} 件 FAIL` : '\nすべて PASS');
process.exit(ng ? 1 : 0);
