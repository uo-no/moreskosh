'use strict';
// 固有名詞・民族名の同定（#981）の検査。リポジトリの中だけで動く（外部の素材は要らない）。build-names.cjs --lint から呼ぶ
//   1. 欠け・重複：hebrew/data/ の Np・Ng の全用例に、決定・候補・未決定のどれか1つだけが付いている
//   2. 番号：目録にある。使われない同定が無い。用例数・見出し語が実際の割り当てと一致する
//   3. 名の形：口語訳・文語訳の、その同定・見出し語の用例の節に実際に出る
//   4. 文：空でない、英字（素材の英文）・用例の全体で使わない記号を含まない、長さ、下書きの印
//   5. 候補は2つ以上で重複なし、理由の記号は決めたものだけ
//   6. 残渣：使わない素材の欄（TBESH の Meaning、TIPNR の説明・要約・時代、MACULA の意味領域）の名が生成物に無い
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const TR = { 2: ['JA1955', '口語訳'], 3: ['BUN', '文語訳'] };
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

module.exports = function lint({ OUT, REASON, KINDS, BOOKS }) {
  const bad = [], err = (s) => { bad.push(s); };
  const cat = json(path.join(OUT, 'identities.json')), ids = new Map(cat.entries.map((e) => [e.no, e]));
  if (ids.size !== cat.entries.length || new Set(cat.entries.map((e) => e.key)).size !== cat.entries.length) err('同定の番号か鍵が重複');
  if (cat.status !== 'draft') err('目録に下書きの印が無い');
  const uses = new Map(), cand = new Map(), maybe = new Map(), tokens = new Map();
  const n = { d: 0, c: 0, u: 0 };
  for (const b of BOOKS) {
    const dir = path.join(ROOT, 'data', b), want = new Map();
    for (const f of fs.readdirSync(dir).filter((x) => /^\d+\.json$/.test(x))) {
      for (const t of json(path.join(dir, f))) if (t.morph === 'Np' || t.morph.startsWith('Ng')) want.set(t.tokenId, t);
    }
    const seen = new Set(), data = json(path.join(OUT, 'data', `${b}.json`));
    for (const [v, rows] of Object.entries(data.verses)) {
      for (const r of rows) {
        const t = want.get(r[0]);
        if (!t) { err(`${b} ${v} 固有名詞・民族名でない用例: ${r[0]}`); continue; }
        if (seen.has(r[0])) err(`${b} ${v} 二重の同定: ${r[0]}`);
        seen.add(r[0]);
        if (`${t.chapter}:${t.verse}` !== v) err(`${b} ${v} 節が合わない: ${r[0]}`);
        if (!(r[1] in n)) { err(`${b} ${v} 状態が不明: ${r[0]}`); continue; }
        n[r[1]]++;
        if (r[1] === 'd') {
          if (!ids.has(r[2])) { err(`${b} ${v} 目録に無い番号: ${r[2]}`); continue; }
          const k = `${r[2]}\t${t.lemma}`;
          if (!uses.has(k)) uses.set(k, []);
          uses.get(k).push([b, Number(t.chapterJa), Number(t.verseJa)]);
        } else if (r[1] === 'c') {
          if (r[2].length < 2 || new Set(r[2]).size !== r[2].length) err(`${b} ${v} 候補が2つ未満か重複: ${r[0]}`);
          for (const no of r[2]) { if (!ids.has(no)) err(`${b} ${v} 目録に無い候補: ${no}`); cand.set(no, (cand.get(no) || 0) + 1); const k = `${no}\t${t.lemma}`; if (!maybe.has(k)) maybe.set(k, []); maybe.get(k).push([b, Number(t.chapterJa), Number(t.verseJa)]); }
          if (!(r[3] in REASON)) err(`${b} ${v} 理由が不明: ${r[0]}`);
        } else if (!(r[2] in REASON)) err(`${b} ${v} 理由が不明: ${r[0]}`);
      }
    }
    for (const id of want.keys()) { tokens.set(id, 1); if (!seen.has(id)) err(`${b} 同定の欠け: ${id}`); }
  }
  const chapters = new Map();
  const verse = (tr, [b, c, v]) => {
    const k = `${tr}/${b}/${c}`;
    if (!chapters.has(k)) chapters.set(k, json(path.join(ROOT, '..', 'public', 'translations', tr, b, `${c}.json`)).verses);
    return chapters.get(k)[String(Math.max(1, v))] || '';
  };
  let forms = 0;
  for (const e of cat.entries) {
    if (!KINDS.includes(e.kind)) err(`${e.key} 種類が不明: ${e.kind}`);
    if (!e.text || e.text.length > 110) err(`${e.key} 文が空か長すぎる（${(e.text || '').length}字）`);
    if (/[A-Za-z<>@#|«»{}=_*]|undefined|null/.test(e.text)) err(`${e.key} 文に英字・記号: ${e.text}`);
    if (!['hand', 'facts'].includes(e.by)) err(`${e.key} 作り方が不明`);
    const mine = e.names.reduce((s, x) => s + (uses.get(`${e.no}\t${x[0]}`) || []).length, 0);
    if (mine !== e.count) err(`${e.key} 用例数が違う: ${e.count} と ${mine}`);
    if ((cand.get(e.no) || 0) !== e.candidate) err(`${e.key} 候補の数が違う`);
    if (!e.count && !e.candidate) err(`${e.key} 使われない同定`);
    for (const x of e.names) {
      const k = `${e.no}\t${x[0]}`, at = [...uses.get(k) || [], ...maybe.get(k) || []];   // 見出し語ごとの数には、候補に挙がった用例も入る
      if (at.length !== x[1]) err(`${e.key} ${x[0]} 用例数が違う`);
      for (const i of [2, 3]) for (const f of x[i]) { forms++; if (!(e.key === 'LORD@Gen.1.1' && f === '主（ヤハウェ）') && !at.some((r) => verse(TR[i][0], r).includes(f)))   // 本人の指示による表示形（2027-01-01） err(`${e.key} ${x[0]} 「${f}」が${TR[i][1]}のどの用例の節にも無い`); }
    }
  }
  for (const k of [...uses.keys(), ...maybe.keys()]) { const [no, l] = k.split('\t'); if (!ids.get(Number(no)).names.some((x) => x[0] === l)) err(`目録に見出し語が無い: ${k}`); }
  for (const f of ['identities.json', ...BOOKS.map((b) => `data/${b}.json`)]) {
    const m = /"(meaning|gloss|english|description|briefest|short|article|sdbh|lexdomain|coredomain|contextualdomain|era|summary)"|Man living|Woman living|at the time of/i.exec(fs.readFileSync(path.join(OUT, f), 'utf8'));
    if (m) err(`${f} 使わない素材の残り: ${m[0]}`);
  }
  const st = json(path.join(OUT, 'stats.json'));
  if (st.tokens !== tokens.size || st.state.decided !== n.d || st.state.candidates !== n.c || st.state.undecided !== n.u || n.d + n.c + n.u !== tokens.size) err('stats.json の数が合わない');
  for (const s of bad.slice(0, 40)) console.log('NG    ' + s);
  console.log(`${bad.length ? 'FAIL  ' + bad.length + ' 件' : 'PASS'}  用例 ${tokens.size}（決定 ${n.d}・候補 ${n.c}・未決定 ${n.u}）、同定 ${ids.size}、名の形 ${forms}`);
  return bad.length;
};
