/*
 * biblue-road.js — BiBlue（/biblue、キュー #865・#866）の道：大区分と土地の並び、ステップの箇所と証人、現在地の動き。window.BiblueRoad を公開する。DOM・通信・保存は持たない。
 * 地図の上の位置と色は biblue-map.js。
 *
 * 大区分（REGIONS）：本人の区分のうち中間時代を除く6つ。side＝本道の脇に分ける区分（諸書）。
 * 土地（lands）：name 小区分名／range 範囲／scene その土地の景色。景色は口語訳のその範囲に出てくる名詞だけで、説明や解釈は書かない（検査：tests/verify-biblue-road.cjs）。
 *   on＝範囲 [書, 章から, 章まで]（検査用）。steps＝ステップ。無い土地は、まだ中身が無い。
 * ステップ：id／book・ch・from・to 箇所（口語訳の番号）／lead 主役の証人の抜粋／line その一行／back 背景のヨセフスの抜粋と backLine。
 *   抜粋は PasteL の索引（assets/data/pastel/）の ID。一行は、その訳文の中の1文をそのまま写したもの（作らない・直さない）。訳文が変わったら検査で分かる。
 *   抜粋は機械の点だけで選ばず、訳文を読んで決めた。点の高い当たりにも、寸法の数字が同じだけのものが混ざるため（創世記6:15 と、ヨセフスの塔の記事 PL-J-0169）。
 */
(function (root) {
  'use strict';
  const G = (id, ch, from, to, lead, line, back, backLine) => ({ id, book: 'GEN', ch, from, to, lead, line, back: back || null, backLine: backLine || '' });
  const WORLD = [
    G('gen-1-1', 1, 1, 5, 'PL-T1-0024', 'それゆえ、モーセを通して前もって明らかにされた、もとにあるものから、神の言葉によって全世界が成ったことを、プラトンも、同じことを言う者たちも、私たちも学んだのであり、あなたがたも確信することができる。'),
    G('gen-1-24', 1, 24, 31, 'PL-T0-0016', 'これらすべてに加えて、知性において最も卓越し、この上なく偉大なもの、人間を、自らの像の刻印として、聖く汚れのない手で形づくった。'),
    G('gen-2-1', 2, 1, 7, 'PL-T0-0044', '子たちよ、「六日のうちに終えた」とは何を言うのか、〔心を留めよ。〕', 'PL-J-0002', 'しかし、第七の〔日〕に、休み、また、業から手を止めた。'),
    G('gen-3-8', 3, 8, 15, 'PL-T1-0115', 'しかし神は、起こることが良いと知ったとおりに、天使たちをも人々をも、正しい行いのために、自由な意志を持つ者として造り、彼らが自由な意志を持つことが良いと知った時まで、時を定めた。'),
    G('gen-4-3', 4, 3, 10, 'PL-T0-0004', '」見よ、兄弟たちよ、ねたみとそねみとが兄弟殺しを引き起こしたのである。'),
    G('gen-6-13', 6, 13, 22, 'PL-T2-0025', 'しかし、これらのすべての、三十の組と名づけられる一つにされることは、ノアの箱の、三十ペーキュスの高さを通して、また、', 'PL-J-0003', 'また、このように、すべての者は姿を消し、しかし、ノアだけが救われる。'),
    G('gen-11-1', 11, 1, 9, 'PL-T3b-0163', 'また、主は、彼らを、そこから、すべての地の顔の上に、散らした。'),
  ];
  const b = (id, name, range, scene, on, steps) => ({ id, name, range, scene, on, steps: steps || [] });
  const REGIONS = [
    { id: 'history', part: '旧約', name: '神とイスラエルの歴史', lands: [
      b('world', '全世界的取り扱い', '創世記 1–11章', ['光', '園', '箱舟', '塔'], [['GEN', 1, 11]], WORLD),
      b('fathers', '族長時代', '創世記 12–50章', ['天幕', '星', '井戸'], [['GEN', 12, 50]]),
      b('exodus', '出エジプトと荒野', '出エジプト記–申命記', ['海', '山', '雲', '荒野'], [['EXO'], ['LEV'], ['NUM'], ['DEU']]),
      b('judges', '征服と士師', 'ヨシュア記–ルツ記', ['川', 'ラッパ', '落ち穂'], [['JOS'], ['JDG'], ['RUT']]),
      b('united', '統一王国', 'サムエル記上–列王紀上 11章', ['油', '琴', '神殿'], [['1SA'], ['2SA'], ['1KI', 1, 11]]),
      b('divided', '分裂王国', '列王紀上 12章–列王紀下 16章', ['祭壇', 'からす', '戦車'], [['1KI', 12, 22], ['2KI', 1, 16]]),
      b('north', '北王国の滅亡と南王国', '列王紀下 17–23章', ['日時計', '律法の書'], [['2KI', 17, 23]]),
      b('captive', 'バビロン捕囚', '列王紀下 24–25章', ['宝物', '火'], [['2KI', 24, 25]]),
      b('return', '帰還と再建', 'エズラ記–エステル記', ['城壁', '門', '冠'], [['EZR'], ['NEH'], ['EST']]),
    ] },
    { id: 'prophets', part: '旧約', name: '預言者によるイスラエルへの責め', lands: [
      b('isaiah', 'イザヤ', 'イザヤ書', ['炭火', 'ぶどう畑', '切り株'], [['ISA']]),
      b('jeremiah', 'エレミヤ・エゼキエル', 'エレミヤ書–エゼキエル書', ['陶器師', '川', '骨'], [['JER'], ['LAM'], ['EZK']]),
      b('daniel', 'ダニエル', 'ダニエル書', ['像', '炉', 'しし'], [['DAN']]),
      b('twelve', '十二預言者', 'ホセア書–マラキ書', ['いなご', '魚', '燭台'], [['HOS'], ['JOL'], ['AMO'], ['OBA'], ['JON'], ['MIC'], ['NAH'], ['HAB'], ['ZEP'], ['HAG'], ['ZEC'], ['MAL']]),
    ] },
    { id: 'writings', part: '旧約', name: '諸書', side: true, lands: [
      b('job', 'ヨブ', 'ヨブ記', ['灰', '星', 'つむじ風'], [['JOB']]),
      b('psalms', '詩篇', '詩篇', ['牧場', '岩', '琴'], [['PSA']]),
      b('proverbs', '箴言', '箴言', ['ちまた', '門', 'あり'], [['PRO']]),
      b('songs', '伝道・雅歌', '伝道の書・雅歌', ['日', '風', 'ゆりの花'], [['ECC'], ['SNG']]),
    ] },
    { id: 'gospel', part: '新約', name: '福音書・使徒の働き方面', lands: [
      b('jesus', 'イエスの道', 'マタイ–ヨハネ', ['飼葉おけ', '舟', '十字架', '墓'], [['MAT'], ['MRK'], ['LUK'], ['JHN']]),
      b('acts', '使徒の働き', '使徒の働き', ['炎', '獄', '舟'], [['ACT']]),
    ] },
    { id: 'letters', part: '新約', name: '書簡方面', lands: [
      b('paul', 'パウロの手紙', 'ローマ–ピレモン', ['土の器', '武具', '鎖'], [['ROM'], ['1CO'], ['2CO'], ['GAL'], ['EPH'], ['PHP'], ['COL'], ['1TH'], ['2TH'], ['1TI'], ['2TI'], ['TIT'], ['PHM']]),
      b('general', '一般書簡', 'ヘブル–ユダ', ['幕屋', '石', 'ともしび'], [['HEB'], ['JAS'], ['1PE'], ['2PE'], ['1JN'], ['2JN'], ['3JN'], ['JUD']]),
    ] },
    { id: 'revelation', part: '新約', name: '黙示録方面', lands: [
      b('revelation', '黙示録', 'ヨハネの黙示録', ['燭台', '御座', '小羊', '都'], [['REV']]),
    ] },
  ];
  const LANDS = REGIONS.flatMap((r) => r.lands);
  const land = (id) => LANDS.find((x) => x.id === id) || null;
  const stepOf = (bk, id) => (bk && bk.steps.find((x) => x.id === id)) || null;
  const nextStep = (bk, id) => bk.steps[bk.steps.findIndex((x) => x.id === id) + 1] || null;
  /* 通った土地＝ステップが全部終わった土地。中身の無い土地は終わらない */
  const landDone = (state, bk) => bk.steps.length > 0 && bk.steps.every((s) => state.done.includes(s.id));

  /* 現在地を置く。stepId が無ければ、その土地の最初のステップ。前の土地・ステップは終えたことにしない。at.book は土地の id（保存の形は #865 から変えていない） */
  const start = (state, id, stepId) => { const bk = land(id), s = bk && (stepOf(bk, stepId) || bk.steps[0]); return { ...state, started: true, at: bk ? { book: id, step: s ? s.id : null } : null }; };

  /* ステップを終える。authors＝このステップで出会った証人の author_en。
     現在地は次のステップへ。最後なら次の土地へ。同じ土地で先へ進んだ後に、飛ばしたステップや前のステップを読んでも、現在地は戻さない */
  function finish(state, landId, stepId, authors) {
    const bk = land(landId), i = bk.steps.findIndex((x) => x.id === stepId), again = state.done.includes(stepId);
    const met = { ...state.met };
    for (const a of authors) if (!Object.hasOwn(met, a)) met[a] = stepId;
    const next = { ...state, started: true, done: again ? state.done : state.done.concat(stepId), met };
    const at = state.at, here = at && at.book === landId ? bk.steps.findIndex((x) => x.id === at.step) : -1;
    const ahead = here > i || bk.steps.some((x, j) => j > i && state.done.includes(x.id));   /* もう先へ進んでいる */
    if (!again && !ahead) {
      const s = nextStep(bk, stepId), after = LANDS[LANDS.indexOf(bk) + 1];
      next.at = s ? { book: landId, step: s.id } : after ? { book: after.id, step: after.steps.length ? after.steps[0].id : null } : at;
    }
    return { state: next, completed: !again && landDone(next, bk) };
  }
  /* その証人と初めて出会うステップか（終えた後に開き直しても同じ形で見せる） */
  const firstMeeting = (state, stepId, author) => !Object.hasOwn(state.met, author) || state.met[author] === stepId;

  const api = { REGIONS, LANDS, land, stepOf, nextStep, landDone, start, finish, firstMeeting };
  root.BiblueRoad = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
