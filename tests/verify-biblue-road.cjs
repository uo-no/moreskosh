#!/usr/bin/env node
/**
 * verify-biblue-road.cjs — BiBlue（/biblue、キュー #865・#866）の道の中身と地図の形、現在地・完了・保存の動き
 *   node tests/verify-biblue-road.cjs
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const PUB = path.join(__dirname, '..', 'public'), read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8'), json = (f) => JSON.parse(read(f));
const mod = (f) => { const m = { exports: {} }; new Function('module', read(f))(m); return m.exports; };
let ng = 0;
const check = (n, ok, d) => { if (!ok) ng++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${!ok && d ? '  — ' + d : ''}`); };

const R = mod('app/biblue/biblue-road.js'), M = mod('app/biblue/biblue-map.js'), I = mod('app/pastel/pastel-index.js'), C = mod('app/pastel/pastel-collection.js');
const index = json('assets/data/pastel/index.json'), bible = json('assets/data/pastel-text/ja1955.json');
const jaOf = (id) => json(`assets/data/pastel/${index.excerpts[id][3]}.json`).ja[id];

/* 土地 */
check('大区分は6つ（中間時代は無い）。脇の区分は諸書だけ', R.REGIONS.length === 6 && !JSON.stringify(R.REGIONS).includes('中間') && R.REGIONS.filter((s) => s.side).map((s) => s.name).join() === '諸書');
check('土地は22（9・4・4・2・2・1）。id は重ならない', R.REGIONS.map((s) => s.lands.length).join() === '9,4,4,2,2,1' && new Set(R.LANDS.map((b) => b.id)).size === 22);
const lost = R.LANDS.flatMap((b) => { const t = b.on.flatMap(([k, a, z]) => bible[k].slice((a || 1) - 1, z).flat()).join('\n'); return b.scene.filter((w) => !t.includes(w)).map((w) => `${b.name}：${w}`); });
check('土地の景色の語は、すべて口語訳のその範囲に出てくる', !lost.length, lost.join(' / '));

/* ユニット1 */
const steps = R.LANDS[0].steps;
check('ステップはユニット1の7つだけ。ほかの土地は中身なし', steps.length === 7 && R.LANDS.slice(1).every((b) => !b.steps.length));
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

/* 地図の形 */
const L = M.layout(R), inside = (s) => { const l = L.lands.find((x) => x.id === s.land); return s.x > l.x0 && s.x < l.x1 && s.y > l.y0 + 30 && s.y < l.y1 - 30; };
check('土地は22、丸は28（7ステップと、中身の無い21の土地に1つずつ）。どの丸にも道が1本着く', L.lands.length === 22 && L.stops.length === 28 && L.roads.length === 28 && L.stops.filter((s) => s.step).map((s) => s.step).join() === steps.map((s) => s.id).join());
check('丸は自分の土地の中にあり、上から道の順に並んで、重ならない', L.stops.every(inside) && L.stops.every((s, i) => !i || s.y - L.stops[i - 1].y >= 80));
check('道は、着く丸の位置で終わる', L.roads.every((r, i) => r.d.endsWith(`${L.stops[i].x} ${L.stops[i].y}`) || r.d.endsWith(`V${L.stops[i].y}`)));
check('島は大区分ごとに1つで、海で離れている。脇の島は諸書だけ', L.islands.length === 6 && L.islands.every((s, i) => !i || s.y0 - L.islands[i - 1].y1 >= 40) && L.islands.filter((s) => s.side).map((s) => s.id).join() === 'writings');
const tokens = read('css/tokens.css');
check('土地の色は tokens.css にあり、隣どうしは違う色', R.LANDS.every((b, i) => tokens.includes(`--pastel-fig-accent-${M.LOOK[b.id][0]}:`) && (!i || M.LOOK[b.id][0] !== M.LOOK[R.LANDS[i - 1].id][0])));
check('中身の無い土地には、景色の絵が1つずつある', R.LANDS.slice(1).every((b) => M.ART[M.LOOK[b.id][1]]) && Object.values(M.SIGHT).every((a) => M.ART[a]));
const draw = (done) => M.svg(L, { passed: (s) => done.includes(s.step), done: (k) => R.landDone({ done }, R.land(k)), here: L.stops[0], fresh: null }), n1 = (s, re) => (s.match(re) || []).length;
check('通った道と土地にだけ色が付く（飛ばした所は薄いまま）', !/bb-road-walked|bb-bloom|is-done/.test(draw([])) && n1(draw(['gen-2-1']), /bb-road-walked/g) === 1 && n1(draw(['gen-2-1']), /class="bb-bloom/g) === 1 && !/bb-soil is-done/.test(draw(['gen-2-1'])) && n1(draw(steps.map((s) => s.id)), /bb-soil is-done/g) === 1);

/* 現在地と完了 */
const zero = { started: false, at: null, done: [], met: {} }, id = (i) => steps[i].id;
const fin = (st, i, who = ['x']) => R.finish(st, 'world', id(i), who);
let st = R.start(zero, 'isaiah');
check('途中の土地から始めると、現在地はそこに。前の土地は通ったことにしない', st.at.book === 'isaiah' && !st.done.length && R.LANDS.every((b) => !R.landDone(st, b)));
st = R.start(zero, 'world');
check('創世記から始めると、現在地は最初のステップ', st.at.step === id(0));
check('同じ土地の途中のステップからも始められる。知らないステップなら最初から', R.start(zero, 'world', id(5)).at.step === id(5) && !R.start(zero, 'world', id(5)).done.length && R.start(zero, 'world', 'x').at.step === id(0));
st = fin(st, 0).state;
check('終えると色が付き、現在地は次へ', st.done.join() === id(0) && st.at.step === id(1));
st = fin(st, 3).state;
check('飛ばすと、現在地は飛ばした先の次へ。飛ばした所は未完了', st.at.step === id(4) && st.done.length === 2);
const back1 = fin(st, 1).state;
check('飛ばしたステップを後から終えても、現在地は戻らない', back1.at.step === id(4) && back1.done.includes(id(1)));
const twice = fin(st, 0, ['y']);
check('2回目に読んでも、完了も現在地も変わらない', twice.state.done.join() === st.done.join() && twice.state.at.step === id(4) && !twice.completed);
let all = st, ends = [];
for (const i of [4, 5, 6, 1, 2]) { const r = fin(all, i); all = r.state; ends.push(r.completed); }
check('最後まで行くと、現在地は次の土地へ。残りを後で終えても動かない', all.at.book === 'fathers');
check('土地を通り終えた知らせは、全部そろった1回だけ', ends.join() === 'false,false,false,false,true' && R.landDone(all, R.LANDS[0]));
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

/* ファビコン（#875）：/biblue だけがロバ顔。静的ファイルは donkeyFace() を tokens.css の色で書き出したもの */
const F = mod('app/pastel/pastel-figure.js');
const tone = (k) => read('css/tokens.css').match(new RegExp(`--pastel-fig-${k}:\\s*(#[0-9A-Fa-f]+)`))[1];
const faceBody = (svg) => svg.trim().replace(/^<svg[^>]*>|<\/svg>$/g, '');
check('ファビコンのファイルが今のロバの顔・色と一致する', faceBody(read('icons/biblue-icon.svg')) === faceBody(F.donkeyFace()).replace(/ data-part="[^"]*"/g, '').replace(/var\(--pastel-fig-([\w-]+)\)/g, (m, k) => tone(k)));
const icons = fs.readdirSync(PUB).filter((f) => f.endsWith('.html') && read(f).includes('biblue-icon'));
check('ロバのファビコンを指定するのは BiBlue のページだけ', same(icons, ['biblue-page.html']) && read('biblue-page.html').includes('<link rel="icon" type="image/svg+xml" href="/icons/biblue-icon.svg">'), icons.join(' '));

console.log(ng ? `\n${ng} 件 FAIL` : '\nすべて PASS');
process.exit(ng ? 1 : 0);
