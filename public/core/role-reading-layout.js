/* role-reading-layout.js
 * 「語の役割で読む」レイアウト・エンジン。
 * 作業スペースの Lowfat 文構造エディタ（rk-diagram-m3.html）の配置コア
 * （put/place/clause/stack/phrase/mods/resolve、Phase 1〜6 の SP 折り返しと
 * 実効 spWrapW を含む）を、DOM ではなくシム木（role-reading-adapter が生成）
 * の上で動作するよう移植したもの。配置ロジックはエディタと同一。
 *
 * シム木ノード: { tag:'sentence'|'wg'|'w', attrs:{...}, children:[], parent, text, id }
 * 座標の正は作業スペース側であり、本モジュールはその再現のみを行う。
 *
 * 下線回避（_avoidUnderlineRuns）は role-reading-layout-l3s.js（StudyPanel の局所図、
 * 2026-11-05 承認）と同じ処理を写したもの（#669）。#669 で語の role を写すようになり、
 * 述語→目的語・補語の線が折り返しをまたいで長く迂回する文が増えた。迂回の横移動が
 * 同じ行の他の語の下線に重なる件数が増えたため、L3S と同じく、端点を動かさずに空いた
 * レーンへ移す。2 つのファイルで同じ処理を持つので、変えるときは両方を揃える。
 */
(function (global) {
  'use strict';

  var ctx = null;
  function measure(t) {
    if (!ctx) {
      ctx = document.createElement('canvas').getContext('2d');
      ctx.font = '22px "GFS Didot","Palatino Linotype",Georgia,serif';
    }
    return ctx.measureText(t).width;
  }

  var SLOT = { s: 1, v: 2, vc: 2, o: 3, o2: 3, p: 4 };
  var NONHEAD = new Set(['det', 'prep', 'conj']);
  var ROW = 38, IND = 30, GAPV = 8, GAPH = 60, PADX = 3, SP_MIN_WE = 150;
  var GEN_TH = 1000;

  /* ---- 実行時状態（layoutChapter ごとに初期化） ---- */
  var words, edges, EW, HM, GM, b2Pairs;
  var spWrapW = null;    // SP自動折り返し幅（null=折り返しなし=PC）
  var spWrapEff = null;  // 実効折り返し幅
  var detInline = true;
  var b2UL = false;

  function A(n, a) { var v = n.attrs ? n.attrs[a] : undefined; return v === undefined ? null : v; }
  function kids(n) { return n.children || []; }

  /* ── RK の見せ方（#670）────────────────────────────────────────
   * 1. 語は2行：グロス（22）の下に原語を小さく（GK_S）常時併記する。幅は2行の広い方。
   *    縦の余白は配置後に rkGeom（このファイルの末尾。L3S の結果にも使う）が語の帯を伸ばして作るので、
   *    配置・経路の計算は従来の座標（字形 y-19..y+3、下線 y+4）のまま行う。
   * 2. 冠詞は独立ノードにしない：名詞（頭）の下に短い斜め線で小さく淡く付ける
   *    （art 語。行の配置・重なり解消・経路の障害物には入れない）。頭の下線は冠詞の
   *    下まで伸ばし（ew）、頭からの修飾の線は冠詞の右から出す（sxOf）。
   * 3. 前置詞は独立ノードにしない：小さく（PREP_S）書き、下線の代わりに目的語の線へ
   *    下りる斜め線の上に置く。入ってくる線は斜め線の上端（tyOf）に着く。
   * 4. 線の形：修飾は頭の直下で短く斜めに出て縦に落ち、入口で短く斜めに入る。
   *    補語の区切りは「＼」（主語｜述語＼補語）。 */
  var GK_S = 12.5 / 22, PREP_S = 15 / 22, PREP_GK_S = 11 / 22, ART_S = 11 / 22;
  var PS = 7, ART_X = 9;
  var pendingArt = null;
  function gkOf(el) { var g = A(el, 'gk'); return g == null ? '' : String(g); }
  function sxOf(a) { return a.x + (a.artEnd ? Math.min(a.artEnd + 4, a.w + (a.ew || 0)) : Math.min(14, a.w)); }
  function tyOf(b) { return b.y + 4 - (b.slant ? PS : 0); }
  function _tickSeg(kind, px, by) {
    /* 補語の「＼」：足を px に置き、左上へ傾ける（足が接続先の語の字形に入らない） */
    if (kind === 'vp') return [px - 10, by - 24, px, by];
    return [px, by - 24, px, kind === 'sv' ? by + 10 : by];
  }
  function _tickD(kind, px, by) { var s = _tickSeg(kind, px, by); return 'M' + s[0] + ',' + s[1] + 'L' + s[2] + ',' + s[3]; }
  function _flagged(k, f) { var v = k && A(k, 'flags'); return !!v && (' ' + v + ' ').indexOf(' ' + f + ' ') >= 0; }
  /* 冠詞（det の語）を頭 host の下に付ける。返り値は頭の下に必要な幅（冠詞の右端）。 */
  function attachArt(host, dets) {
    var off = 0;
    for (var i = 0; i < dets.length; i++) {
      var d = dets[i];
      if (EW.has(d)) continue;
      var t = gkOf(d) || A(d, 'unicode') || d.text || '';
      var aw = measure(t) * ART_S;
      var w = { el: d, id: A(d, 'xml:id') || d.id || ('w' + words.length), text: t, gk: '', vn: A(d, 'vn'), w: aw,
        x: host.x + ART_X + off, y: host.y, ay: host.y, ax: host.x + ART_X + off, art: true, host: host, adx: ART_X + off, ew: 0 };
      if (w.vn) w.w += measure(w.vn + ' ') * ART_S;
      words.push(w); EW.set(d, w);
      off += w.w + 4;
    }
    if (off > 0) {
      host.artEnd = ART_X + off - 4;
      host.ew = Math.max(host.ew || 0, host.artEnd + 4 - host.w);
    }
    return host.artEnd || 0;
  }
  function _flushArt(dets, head) {
    var left = dets.filter(function (d) { return !EW.has(d); });
    if (!left.length) return;
    if (pendingArt) pendingArt = pendingArt.filter(function (d) { return left.indexOf(d) < 0; });
    if (head) attachArt(head, left);
  }

  /* 頭・つなぎの判定では、機能（role 属性）を形態クラスからの推測より優先する（#669）。
     role を持つ子（adv/io/aux 等。SLOT の role を持つ子がいれば clause 側で扱われる）は
     その句の修飾要素であって頭ではないので、role の無い子から頭を選ぶ。
     role の無い候補が無いときだけ従来の形態クラスによる選び方に戻る。 */
  function pickHead(ks) {
    var free = function (k) { return !A(k, 'role'); };
    var hi = ks.findIndex(function (k) { return free(k) && k.tag === 'w' && !NONHEAD.has(A(k, 'class')); });
    if (hi < 0) hi = ks.findIndex(function (k) { return free(k) && k.tag === 'wg'; });
    if (hi < 0) hi = ks.findIndex(function (k) { return k.tag === 'w' && !NONHEAD.has(A(k, 'class')); });
    if (hi < 0) hi = ks.findIndex(function (k) { return k.tag === 'wg'; });
    if (hi < 0) hi = 0;
    if (ks[hi] && ks[hi].tag === 'w' && A(ks[hi], 'class') === 'adj') {
      var headFree = free(ks[hi]);
      var ni = ks.findIndex(function (k) { return k.tag === 'w' && A(k, 'class') === 'noun' && (!headFree || free(k)); });
      if (ni >= 0) hi = ni;
    }
    return hi;
  }
  /* 文・節を縦に積む（stack）かの判定。語は接続詞（role の無いもの）だけをつなぎとみなす。 */
  function isClauseLike(k) {
    return k.tag === 'w' ? (A(k, 'class') === 'conj' && !A(k, 'role')) : (A(k, 'class') === 'cl' || A(k, 'type') === 'group' || /Conj/.test(A(k, 'rule') || ''));
  }

  function put(el, x, y, opt) {
    var t = A(el, 'unicode') || el.text || '';
    var cls = A(el, 'class');
    var gk = gkOf(el), vn = A(el, 'vn');
    var fw = opt && opt.prep ? 'prep' : null;
    var gS = fw ? PREP_S : 1, kS = fw ? PREP_GK_S : GK_S;
    var gkLine = (gk && gk !== String(t).replace(/[,.;·:\u0387\u037E]+/g, '').trim() ? gk : '') + '';
    var kw = measure((vn ? vn + ' ' : '') + gkLine) * kS;
    var w = { el: el, id: A(el, 'xml:id') || el.id || ('w' + words.length), text: t, gk: gkLine, vn: vn, fw: fw, w: Math.max(measure(t) * gS, kw), x: x, y: y, ay: y, ax: x };
    if (A(el, 'ptc') && (A(el, 'role') === 'v' || A(el, 'role') === 'vc')) w.ptc = true;
    var rx = A(el, 'rk-x'), ry = A(el, 'rk-y');
    if (rx !== null && ry !== null) { w.x = +rx; w.y = +ry; w.manual = true; }
    var rw = A(el, 'rk-w'); w.ew = rw !== null && isFinite(+rw) ? +rw : 0;
    words.push(w); EW.set(el, w);
    var ext = w.w;
    if (pendingArt && pendingArt.length && !fw && cls !== 'prep' && cls !== 'conj' && cls !== 'det') {
      var dets = pendingArt; pendingArt = null;
      ext = Math.max(ext, attachArt(w, dets));
    }
    return { head: w, tail: w, lead: w, w: ext + 10, h: ROW };
  }

  function place(n, x, y, pre) {
    var _we0 = spWrapEff;
    if (spWrapW !== null) { var _r = spWrapW - x; spWrapEff = _r > SP_MIN_WE ? _r : SP_MIN_WE; }
    var _pr;
    if (n.tag === 'w') _pr = put(n, x, y);
    else {
      var ks = kids(n);
      if (!ks.length) _pr = { head: null, w: 0, h: 0 };
      else if (ks.some(function (k) { return SLOT[A(k, 'role')]; })) _pr = clause(ks, x, y);
      else {
        var isCl = isClauseLike;
        if (n.tag === 'sentence' || (ks.some(function (k) { return k.tag === 'wg'; }) && ks.every(isCl))) _pr = stack(ks, x, y);
        else _pr = phrase(ks, x, y, pre);
      }
    }
    spWrapEff = _we0; return _pr;
  }

  function dyOf(k) { if (!k || k.tag !== 'wg') return 0; var v = parseFloat(A(k, 'rk-dy')); return isFinite(v) ? v : 0; }
  function dxOf(k) { if (!k || k.tag !== 'wg') return 0; var v = parseFloat(A(k, 'rk-dx')); return isFinite(v) ? v : 0; }

  function stack(ks, x, y) {
    var myWE = spWrapEff; var cy = y, nom = y, W = 0, first = null, fl = null, tail = null, conj = null;
    for (var i = 0; i < ks.length; i++) {
      var k = ks[i];
      if (k.tag === 'w') { var nx = ks.slice(i + 1).find(function (c) { return c.tag === 'wg'; }); conj = put(k, x, Math.max(nom + dyOf(nx), cy)); continue; }
      var py = Math.max(nom + dyOf(k), cy), cx = (conj ? x + conj.w + 40 : x) + dxOf(k), n0 = words.length, r = place(k, cx, py);
      if (!r.head) continue;
      var spW = false;
      if (myWE !== null && x >= 0 && conj && cx > x && cx - x + r.w > myWE) {
        var dy = ROW + 34, dx = x - cx;
        words.slice(n0).forEach(function (w) { w.x += dx; w.y += dy; w.ay += dy; if (!w.manual) w.ax += dx; });
        spW = true;
      }
      if (!first) {
        first = r.head; fl = conj ? conj.head : (r.lead || r.head);
        var row = words.slice(n0).filter(function (w) { return w.ay === py && !w.art; }); if (conj) row.push(conj.head);
        tail = row.length ? row.reduce(function (m, w) { return w.x + w.w > m.x + m.w ? w : m; }, row[0]) : (r.tail || r.head);
      }
      GM.set(k, { nom: nom, py: py, floor: cy, conj: conj ? conj.head : null });
      if (conj) { edges.push({ a: conj.head, b: r.head, kind: 'dash', grp: k }); conj = null; }
      if (spW) { W = Math.max(W, r.w); var hh1 = Math.max(r.h, ROW) + 34; cy = py + (ROW + 34) + hh1; nom += hh1; }
      else { W = Math.max(W, cx - x + r.w); var hh2 = Math.max(r.h, ROW) + 34; cy = py + hh2; nom += hh2; }
    }
    return { head: first, tail: tail || first, lead: fl || first, w: W, h: Math.max(cy - y - 34, ROW) };
  }

  /* mods の第3引数 x は「アンカー」＝見出し語そのものの x。呼び出し側は
     句やスロットの起点ではなく head.x を渡す。修飾グループを句の起点から
     ぶら下げると、見出し語が句の右寄りにある場合にグループ全体が見出し語
     より左へ流れ、線が重なる。見出し語からぶら下げれば、連なる語は
     1段ごとに右へ流れ、線は \ 方向にそろう。 */
  /* 修飾として入る冠詞1語（冠詞＋句・冠詞＋分詞節など、頭の語の直前に並ばない冠詞）も独立の語にせず、頭の語の下の小さな印にする（#670） */
  function _isLoneDet(k) { return k && k.tag === 'w' && A(k, 'class') === 'det'; }
  function mods(head, list, x, y0) {
    if (head && !head.art) {
      var dets = list.filter(_isLoneDet);
      if (dets.length) { attachArt(head, dets); list = list.filter(function (k) { return !_isLoneDet(k); }); }
    }
    var myWE = spWrapEff; var cy = y0, nom = y0, W = 0;
    for (var ki = 0; ki < list.length; ki++) {
      var k = list[ki];
      var py = Math.max(nom + dyOf(k), cy); var px = x + IND + dxOf(k);
      if (head && head.artEnd) px = Math.max(px, sxOf(head) + 16 + dxOf(k));
      var n0 = words.length; var r = place(k, px, py);
      if (!r.head) continue;
      var noInd = false;
      if (myWE !== null && x >= 0 && px - x + r.w > myWE) { var dx = x - px; words.slice(n0).forEach(function (w) { w.x += dx; if (!w.manual) w.ax += dx; }); noInd = true; }
      edges.push({ a: head, b: r.lead || r.head, kind: 'mod', grp: k.tag === 'wg' ? k : null, appos: _flagged(k, 'apposition') });
      /* 修飾として入る前置詞句だけ、前置詞を斜め線の上に置く（文の基線に乗る前置詞句は平らなまま） */
      if ((r.lead || r.head) && (r.lead || r.head).fw === 'prep') (r.lead || r.head).slant = true;
      if (k.tag === 'wg') GM.set(k, { nom: nom, py: py, floor: cy, conj: null });
      W = Math.max(W, noInd ? r.w : (px - x) + r.w); var hh = Math.max(r.h, ROW) + GAPV; cy = py + hh; nom += hh;
    }
    return { w: W, h: cy - y0 };
  }

  function clause(ks, x, y) {
    var myWE = spWrapEff;
    var slots = ks.filter(function (k) { return SLOT[A(k, 'role')]; }).sort(function (a, b) { return SLOT[A(a, 'role')] - SLOT[A(b, 'role')]; });
    var extra = ks.filter(function (k) { return slots.indexOf(k) === -1; });
    var cx = x, H = ROW, prev = null, pt = null, first = null, fl = null, last = null, vseen = false, vTail = null;
    var rowH = ROW, rowY = 0, maxW = 0;
    for (var si = 0; si < slots.length; si++) {
      var k = slots[si]; var role = A(k, 'role');
      var n0 = words.length;
      var r = place(k, cx, y + rowY); if (!r.head) continue;
      var curX = cx, curRY = rowY;
      if (spWrapW !== null && x >= 0 && cx > x && cx + r.w > spWrapW) {
        var dy = rowH + 34, dx = x - cx;
        words.slice(n0).forEach(function (w) { w.x += dx; w.y += dy; w.ay += dy; if (!w.manual) w.ax += dx; });
        curX = x; curRY = rowY + dy; rowY += dy; rowH = r.h;
      } else { rowH = Math.max(rowH, r.h); }
      if (!first) { first = r.head; fl = r.lead || r.head; }
      if (prev) { var bN = r.lead || r.head; var src = (vTail && SLOT[role] !== 2 && Math.abs((bN.y || 0) - (pt.y || 0)) > 200) ? vTail : pt; edges.push({ a: src, b: bN, kind: role === 'p' ? 'vp' : SLOT[role] === 2 ? 'sv' : 'vo' }); }
      if (SLOT[role] === 2 && extra.length && !vseen) {
        vseen = true;
        if (myWE !== null) { var _r2 = spWrapW - r.head.x; spWrapEff = _r2 > SP_MIN_WE ? _r2 : SP_MIN_WE; }
        var m = mods(r.head, extra, r.head.x, y + curRY + r.h); spWrapEff = myWE; r.w = Math.max(r.w, (r.head.x - curX) + m.w); r.h += m.h; rowH = Math.max(rowH, r.h);
      }
      cx = curX + r.w + GAPH; maxW = Math.max(maxW, curX - x + r.w);
      last = { r: r, x: curX, ry: curRY }; prev = r.head; pt = r.tail || r.head; if (SLOT[role] === 2) vTail = pt; H = Math.max(H, curRY + r.h);
    }
    if (extra.length && !vseen && last) {
      if (myWE !== null) { var _r3 = spWrapW - prev.x; spWrapEff = _r3 > SP_MIN_WE ? _r3 : SP_MIN_WE; }
      var m2 = mods(prev, extra, prev.x, y + last.ry + last.r.h); spWrapEff = myWE;
      if (spWrapW === null) cx = last.x + Math.max(last.r.w, (prev.x - last.x) + m2.w) + GAPH; else maxW = Math.max(maxW, last.x - x + Math.max(last.r.w, (prev.x - last.x) + m2.w));
      H = Math.max(H, last.ry + last.r.h + m2.h);
    }
    return { head: first, tail: pt, lead: fl || first, w: spWrapW !== null ? maxW : Math.max(cx - x - GAPH, 0), h: H };
  }

  function hgt(n) { if (HM.has(n)) return HM.get(n); var v = hgt_(n); HM.set(n, v); return v; }
  function hMods(list) { var cy = 0; for (var i = 0; i < list.length; i++) { if (_isLoneDet(list[i])) continue; var h = hgt(list[i]); if (!h) continue; cy += Math.max(h, ROW) + GAPV; } return cy; }
  function hgt_(n) {
    if (n.tag === 'w') return ROW;
    var ks = kids(n); if (!ks.length) return 0;
    if (ks.some(function (k) { return SLOT[A(k, 'role')]; })) {
      var slots = ks.filter(function (k) { return SLOT[A(k, 'role')]; }).sort(function (a, b) { return SLOT[A(a, 'role')] - SLOT[A(b, 'role')]; });
      var extra = ks.filter(function (k) { return slots.indexOf(k) === -1; });
      var H = ROW, vseen = false, lastH = null;
      for (var i = 0; i < slots.length; i++) { var h = hgt(slots[i]); if (!h) continue; if (SLOT[A(slots[i], 'role')] === 2 && extra.length && !vseen) { vseen = true; h += hMods(extra); } lastH = h; H = Math.max(H, h); }
      if (extra.length && !vseen && lastH !== null) H = Math.max(H, lastH + hMods(extra));
      return H;
    }
    var isCl = isClauseLike;
    if (n.tag === 'sentence' || (ks.some(function (k) { return k.tag === 'wg'; }) && ks.every(isCl))) {
      var cy = 0; for (var j = 0; j < ks.length; j++) { if (ks[j].tag === 'w') continue; var h2 = hgt(ks[j]); if (!h2) continue; cy += Math.max(h2, ROW) + 34; }
      return Math.max(cy - 34, ROW);
    }
    return hPhrase(ks);
  }
  function hPhrase(ks) {
    var pi = ks.findIndex(function (k) { return k.tag === 'w' && A(k, 'class') === 'prep'; });
    if (pi >= 0 && ks.length > 1) return Math.max(hPhrase(ks.filter(function (_, i) { return i !== pi; })), ROW);
    var hi = pickHead(ks);
    if (ks.length >= 2 && ks[0].parent && A(ks[0].parent, 'rule') === 'ofNPNP') hi = ks.length - 1;
    if (detInline && ks[hi] && ks[hi].tag === 'wg' && A(ks[hi], 'rule') === 'NPofNP') {
      var rest_ = ks.filter(function (_, i) { return i !== hi; });
      if (rest_.length > 0 && rest_.every(function (k) { return k.tag === 'w' && A(k, 'class') === 'det'; })) {
        var fk = kids(ks[hi])[0];
        if (fk && fk.tag === 'w' && !NONHEAD.has(A(fk, 'class'))) return hgt(ks[hi]);
      }
    }
    if (detInline && ks[hi] && ks[hi].tag === 'wg' && A(ks[hi], 'rule') === 'NPDetAdj') {
      var rest2 = ks.filter(function (_, i) { return i !== hi; });
      if (rest2.length > 0 && rest2.every(function (k) { return k.tag === 'w' && A(k, 'class') === 'det'; })) {
        var fk2 = kids(ks[hi])[0];
        var ih = fk2 && fk2.tag === 'wg' && A(fk2, 'rule') === 'NPofNP' ? kids(fk2)[0] : null;
        if ((fk2 && fk2.tag === 'w' && !NONHEAD.has(A(fk2, 'class'))) || (ih && ih.tag === 'w' && !NONHEAD.has(A(ih, 'class')))) return hgt(ks[hi]);
      }
    }
    if (detInline && ks[hi] && ks[hi].tag === 'wg' && A(ks[hi], 'class') === 'cl') {
      var rest3 = ks.filter(function (_, i) { return i !== hi; });
      if (rest3.length > 0 && rest3.every(function (k) { return k.tag === 'w' && A(k, 'class') === 'det'; })) return hgt(ks[hi]);
    }
    return hgt(ks[hi]) + hMods(ks.filter(function (_, i) { return i !== hi; }));
  }

  function phrase(ks, x, y, pre) {
    pre = pre || []; var myWE = spWrapEff;
    var pi = ks.findIndex(function (k) { return k.tag === 'w' && A(k, 'class') === 'prep'; });
    if (pi >= 0 && ks.length > 1) {
      var n0 = words.length; var p = put(ks[pi], x, y, { prep: true }); var nxX = x + p.w + 14;
      if (myWE !== null) { var _r = spWrapW - nxX; spWrapEff = _r > SP_MIN_WE ? _r : SP_MIN_WE; }
      var r = phrase(ks.filter(function (_, i) { return i !== pi; }), nxX, y); spWrapEff = myWE;
      if (spWrapW !== null && x >= 0 && nxX + r.w > spWrapW) {
        var dy = ROW + 34, dx = x - nxX;
        words.slice(n0 + 1).forEach(function (w) { w.x += dx; w.y += dy; w.ay += dy; if (!w.manual) w.ax += dx; });
        if (r.head) edges.push({ a: p.head, b: r.lead || r.head, kind: 'cont' });
        return { head: p.head, lead: p.head, tail: r.tail || r.head || p.head, w: p.w + 14 + r.w, h: dy + r.h };
      }
      if (r.head) edges.push({ a: p.head, b: r.lead || r.head, kind: 'cont' });
      return { head: p.head, lead: p.head, tail: r.tail || r.head || p.head, w: p.w + 14 + r.w, h: Math.max(r.h, ROW) };
    }
    var hi = pickHead(ks);
    if (ks.length >= 2 && ks[0].parent && A(ks[0].parent, 'rule') === 'ofNPNP') hi = ks.length - 1;
    var rest = ks.filter(function (_, i) { return i !== hi; });
    var short = rest.filter(function (k) { return k.tag === 'w'; });
    var long = rest.filter(function (k) { return k.tag === 'wg'; });
    var isWg = ks[hi].tag === 'wg';
    var hoist = isWg && short.length > 0 && ks[0].parent && A(ks[0].parent, 'rule') === 'NPofNP' && A(ks[hi], 'rule') === 'Np-Appos' && hgt(ks[hi]) >= GEN_TH;
    if (!hoist && pre.length === 0) {
      if (detInline && ks[hi].tag === 'w' && rest.length > 0 && rest.every(function (k) { return k.tag === 'w' && A(k, 'class') === 'det'; })) {
        var cx1 = x, firstDr1 = null;
        pendingArt = (pendingArt || []).concat(rest);
        var hr1 = place(ks[hi], cx1, y); _flushArt(rest, hr1.head);
        if (b2UL && firstDr1) b2Pairs.push({ det: firstDr1.head, noun: hr1.head, el: null });
        return { head: hr1.head, lead: hr1.lead || hr1.head, tail: hr1.tail || hr1.head, w: cx1 - x + hr1.w, h: hr1.h, usedPre: true };
      }
      if (detInline && ks[hi].tag === 'wg' && A(ks[hi], 'rule') === 'AdjpNp' && rest.length > 0 && rest.every(function (k) { return k.tag === 'w' && A(k, 'class') === 'det'; }) && kids(ks[hi]).every(function (c) { return c.tag === 'w'; })) {
        var cx2 = x, firstDr2 = null;
        pendingArt = (pendingArt || []).concat(rest);
        var hr2 = place(ks[hi], cx2, y); _flushArt(rest, hr2.head);
        if (b2UL && firstDr2) b2Pairs.push({ det: firstDr2.head, noun: hr2.head, el: null });
        return { head: hr2.head, lead: hr2.lead || hr2.head, tail: hr2.tail || hr2.head, w: cx2 - x + hr2.w, h: hr2.h, usedPre: true };
      }
      if (detInline && ks[hi].tag === 'wg' && A(ks[hi], 'rule') === 'NPofNP' && rest.length > 0 && rest.every(function (k) { return k.tag === 'w' && A(k, 'class') === 'det'; })) {
        var npKids = kids(ks[hi]); var npHead = npKids[0];
        if (npHead && npHead.tag === 'w' && !NONHEAD.has(A(npHead, 'class'))) {
          var cx3 = x, firstDr3 = null;
          pendingArt = (pendingArt || []).concat(rest);
          var hr3 = place(ks[hi], cx3, y); _flushArt(rest, hr3.head);
          if (b2UL && firstDr3) b2Pairs.push({ det: firstDr3.head, noun: hr3.head, el: null });
          return { head: hr3.head, lead: hr3.lead || hr3.head, tail: hr3.tail || hr3.head, w: cx3 - x + hr3.w, h: hr3.h, usedPre: true };
        }
      }
      if (detInline && ks[hi].tag === 'wg' && A(ks[hi], 'rule') === 'NPDetAdj' && rest.length > 0 && rest.every(function (k) { return k.tag === 'w' && A(k, 'class') === 'det'; })) {
        var npKids2 = kids(ks[hi]); var npHead2 = npKids2[0];
        var npInner = npHead2 && npHead2.tag === 'wg' && A(npHead2, 'rule') === 'NPofNP' ? kids(npHead2)[0] : null;
        if ((npHead2 && npHead2.tag === 'w' && !NONHEAD.has(A(npHead2, 'class'))) || (npInner && npInner.tag === 'w' && !NONHEAD.has(A(npInner, 'class')))) {
          var cx4 = x, firstDr4 = null;
          pendingArt = (pendingArt || []).concat(rest);
          var hr4 = place(ks[hi], cx4, y); _flushArt(rest, hr4.head);
          if (b2UL && firstDr4) b2Pairs.push({ det: firstDr4.head, noun: hr4.head, el: null });
          return { head: hr4.head, lead: hr4.lead || hr4.head, tail: hr4.tail || hr4.head, w: cx4 - x + hr4.w, h: hr4.h, usedPre: true };
        }
      }
      if (detInline && ks[hi].tag === 'wg' && A(ks[hi], 'class') === 'cl' && rest.length > 0 && rest.every(function (k) { return k.tag === 'w' && A(k, 'class') === 'det'; })) {
        var cx5 = x, firstDr5 = null;
        pendingArt = (pendingArt || []).concat(rest);
        var hr5 = place(ks[hi], cx5, y); _flushArt(rest, hr5.head);
        if (b2UL && firstDr5) b2Pairs.push({ det: firstDr5.head, noun: hr5.head, el: null });
        return { head: hr5.head, lead: hr5.lead || hr5.head, tail: hr5.tail || hr5.head, w: cx5 - x + hr5.w, h: hr5.h, usedPre: true };
      }
      /* 冠詞＋句（頭が語群）：頭の語を置く前に冠詞を予約し、頭の語の下に付けてから修飾を並べる（#670）。
         前置詞句（冠詞＋前置詞句）は前置詞の下に付ける（mods の中で） */
      var lone0 = ks[hi].tag === 'wg' && A(ks[hi], 'class') !== 'pp' ? rest.filter(_isLoneDet) : [];
      if (lone0.length) pendingArt = (pendingArt || []).concat(lone0);
      var hr = place(ks[hi], x, y); if (lone0.length) _flushArt(lone0, hr.head);
      var m = mods(hr.head, rest, hr.head.x, y + hr.h);
      return { head: hr.head, lead: hr.lead || hr.head, tail: hr.tail || hr.head, w: Math.max(hr.w, (hr.head.x - x) + m.w), h: hr.h + m.h, usedPre: true };
    }
    var hr6, m6;
    if (isWg) {
      var lone6 = A(ks[hi], 'class') !== 'pp' ? (hoist ? long : rest).filter(_isLoneDet) : [];
      if (lone6.length) pendingArt = (pendingArt || []).concat(lone6);
      hr6 = place(ks[hi], x, y, pre.concat(hoist ? short : []));
      if (lone6.length) _flushArt(lone6, hr6.head);
      if (hr6.usedPre) { m6 = mods(hr6.head, hoist ? long : rest, hr6.head.x, y + hr6.h); }
      else { m6 = mods(hr6.head, pre.concat(hoist ? short.concat(long) : rest), hr6.head.x, y + hr6.h); }
    } else {
      hr6 = place(ks[hi], x, y); m6 = mods(hr6.head, pre.concat(rest), hr6.head.x, y + hr6.h);
    }
    return { head: hr6.head, lead: hr6.lead || hr6.head, tail: hr6.tail || hr6.head, w: Math.max(hr6.w, (hr6.head.x - x) + m6.w), h: hr6.h + m6.h, usedPre: true };
  }

  function resolve() {
    var R = function (w) { return { l: w.x - 6, r: w.x + w.w + 6, t: w.y - 26, b: w.y + 10 }; };
    var au = words.filter(function (w) { return !w.manual && !w.art; }).sort(function (a, b) { return a.y - b.y || a.x - b.x; });
    var idx = new Map(au.map(function (w, i) { return [w, i]; }));
    for (var pass = 0; pass < 8; pass++) {
      var ch = false;
      for (var ai = 0; ai < au.length; ai++) {
        var a = au[ai];
        for (var oi = 0; oi < words.length; oi++) {
          var o = words[oi];
          if (o === a || o.art || (!o.manual && idx.get(o) > idx.get(a))) continue;
          var p = R(a), q = R(o);
          if (p.l < q.r && q.l < p.r && p.t < q.b && q.t < p.b) { a.x = o.x + o.w + 14; ch = true; }
        }
      }
      if (!ch) break;
    }
    words.forEach(function (w) { if (w.art) { w.x = w.host.x + w.adx; w.ax = w.x; w.y = w.host.y; w.ay = w.host.y; } });
  }

  /* ── 複数行エッジの迂回ルーティング ─────────────────────────────
   * 複数行にまたがる mod / dash を直線で結ぶと、途中の行の語の字形を
   * 横切ってしまう（日本語ラベルは幅が広く、列間隔 IND=30 に対して
   * 字形がはみ出すため、素直な縦チャネルも空いていないことがある）。
   * そこで文の全語の字形ボックスを避ける縦チャネルを実測で探し、
   * 「横移動（アンダーライン高さ）→ 縦に降りる → 最後に斜め/横に入る」
   * 経路を e.d として事前計算する。直線より交差が減らない場合は直線のまま。 */
  function _inkBox(w) { return { l: w.x - 1, r: w.x + w.w + 1, t: w.y - 19, b: w.y + 3 }; }
  /* 冠詞の印（名詞の下線の直下。斜めの短線＋小さな文字）の箱。配置の座標では下線の高さ y+4 の直下の薄い帯（#670）。
     下線そのもの（y+4 の水平線）は当たりにしない */
  function _artBox(w) { return { l: w.x - 8, r: w.x + w.w, t: w.y + 4.3, b: w.y + 6 }; }
  function _obsBoxes(sent, onlyText) { return (onlyText ? sent.words.filter(function (w) { return w.text; }) : sent.words).map(_inkBox).concat((sent.arts || []).map(_artBox)); }
  function _segHits(x1, y1, x2, y2, r) {
    var inX = function (x) { return x >= r.l && x <= r.r; }, inY = function (y) { return y >= r.t && y <= r.b; };
    if (inX(x1) && inY(y1) || inX(x2) && inY(y2)) return true;
    if (x1 === x2) return inX(x1) && Math.max(Math.min(y1, y2), r.t) <= Math.min(Math.max(y1, y2), r.b) && !(Math.max(y1, y2) < r.t || Math.min(y1, y2) > r.b);
    if (y1 === y2) return inY(y1) && !(Math.max(x1, x2) < r.l || Math.min(x1, x2) > r.r);
    var dx = x2 - x1, dy = y2 - y1, t0 = 0, t1 = 1, p, q, u;
    var clip = function (pp, qq) { if (pp === 0) return qq >= 0; u = qq / pp; if (pp < 0) { if (u > t1) return false; if (u > t0) t0 = u; } else { if (u < t0) return false; if (u < t1) t1 = u; } return true; };
    return clip(-dx, x1 - r.l) && clip(dx, r.r - x1) && clip(-dy, y1 - r.t) && clip(dy, r.b - y1) && t0 <= t1;
  }
  function _countHits(segs, boxes) {
    var n = 0;
    for (var i = 0; i < boxes.length; i++) for (var j = 0; j < segs.length; j++) if (_segHits(segs[j][0], segs[j][1], segs[j][2], segs[j][3], boxes[i])) { n++; break; }
    return n;
  }
  function _parsePath(d) {
    var toks = d.match(/[MLVH]|-?\d+(?:\.\d+)?/g), segs = [], i = 0, cx = 0, cy = 0, cmd = null;
    while (i < toks.length) {
      if (/^[MLVH]$/.test(toks[i])) { cmd = toks[i++]; continue; }
      var v = parseFloat(toks[i++]);
      if (cmd === 'M') { cx = v; cy = parseFloat(toks[i++]); cmd = 'L'; }
      else if (cmd === 'L') { segs.push([cx, cy, v, parseFloat(toks[i])]); cx = v; cy = parseFloat(toks[i++]); }
      else if (cmd === 'V') { segs.push([cx, cy, cx, v]); cy = v; }
      else if (cmd === 'H') { segs.push([cx, cy, v, cy]); cx = v; }
    }
    return segs;
  }
  /* e.d 未設定時に edgePath が返す既定経路のセグメント（比較の基準）。 */
  function _defaultSegs(e) { return _parsePath(edgePath({ kind: e.kind, a: e.a, b: e.b })); }
  /* 語ブロック（字形＋下線プラットフォーム、左右3のマージン）。
     線がプラットフォームを斜め・縦に切り抜けるのも「被り」として扱う。 */
  function _blockBox(w) { return { l: w.x - 3, r: w.x + w.w + 3, t: w.y - 19, b: w.y + 4 }; }
  function _segHitsB(x1, y1, x2, y2, r) {
    /* ベースライン（下線の高さ）上の水平移動は共有インフラとして除外。
       一点接触（区間の長さゼロ）もヒットにしない。 */
    if (y1 === y2 && y1 === r.b) return false;
    var dx = x2 - x1, dy = y2 - y1, t0 = 0, t1 = 1, u;
    var clip = function (p, q) { if (p === 0) return q >= 0; u = q / p; if (p < 0) { if (u > t1) return false; if (u > t0) t0 = u; } else { if (u < t0) return false; if (u < t1) t1 = u; } return true; };
    if (!(clip(-dx, x1 - r.l) && clip(dx, r.r - x1) && clip(-dy, y1 - r.t) && clip(dy, r.b - y1))) return false;
    return t1 - t0 > 1e-9;
  }
  /* [字形ヒット数, ブロックヒット数] を返す。辞書順で比較する
     （字形ヒットを増やしてブロックヒットを減らす交換はしない）。 */
  function _count2(segs, ink, blk) {
    var ni = 0, nb = 0;
    for (var i = 0; i < ink.length; i++) {
      for (var j = 0; j < segs.length; j++) if (_segHits(segs[j][0], segs[j][1], segs[j][2], segs[j][3], ink[i])) { ni++; break; }
      for (var k = 0; k < segs.length; k++) if (_segHitsB(segs[k][0], segs[k][1], segs[k][2], segs[k][3], blk[i])) { nb++; break; }
    }
    return [ni, nb];
  }
  function _better2(c, best) { return c[0] < best[0] || (c[0] === best[0] && c[1] < best[1]); }

  function _routeLongEdges(sent) {
    var sRegV = [], sRegTopH = []; /* 反転S経路同士のレーン登録（文単位） */
    var sRegRetH = []; /* 反転Sの帰還横線レーン */
    var sTrunks = new Map(); /* 見出し語 -> 採用済みSの幹 [{XR, topY, reg}] */
    var boxes = _obsBoxes(sent);
    var blocks = sent.words.map(_blockBox).concat((sent.arts || []).map(_artBox));   /* 冠詞の印は字形・ブロック同じ箱（#670） */
    for (var ei = 0; ei < sent.edges.length; ei++) {
      var e = sent.edges[ei];
      var a = e.a, b = e.b, ay = a.y + 4, by = b.y + 4;
      var dy = Math.abs(by - ay);
      /* 並列の語（同じ行の左右）を結ぶ破線（#680）：下線の下から出て上から入る形（既定）は、
         横に並んだ2語のつながりが読み取りにくい。間に他の語が無ければ、下線の高さを横に結ぶ。
         間に語があるときは従来の経路選びへ進む。 */
      if (e.kind === 'dash' && dy <= 8 && b.x >= a.x + a.w + 8) {
        var hzL = a.x + a.w + 4, hzR = b.x - 4, hzClear = true;
        for (var hw = 0; hw < sent.words.length; hw++) {
          var ow = sent.words[hw];
          if (ow === a || ow === b || !ow.text) continue;
          if (Math.abs(ow.y + 4 - ay) <= 8 && ow.x - 3 < hzR && ow.x + ow.w + 3 > hzL) { hzClear = false; break; }
        }
        /* 他の線がこの区間の下線の高さを横切るなら、線どうしの交差を増やさないため従来の経路に任せる */
        for (var ho = 0; hzClear && ho < sent.edges.length; ho++) {
          var oe = sent.edges[ho];
          if (oe === e || oe.a === a || oe.a === b || oe.b === a || oe.b === b) continue;
          var oseg = _parsePath(oe.d || edgePath(oe));
          for (var hs = 0; hs < oseg.length; hs++) {
            var sg = oseg[hs];
            if (sg[1] === sg[3] || !((sg[1] < ay && sg[3] > ay) || (sg[1] > ay && sg[3] < ay))) continue;
            var hx = sg[0] + (sg[2] - sg[0]) * (ay - sg[1]) / (sg[3] - sg[1]);
            if (hx > hzL - 1 && hx < hzR + 1) { hzClear = false; break; }
          }
        }
        if (hzClear) { e.d = 'M' + hzL + ',' + ay + 'H' + hzR; continue; }
      }
      /* 端点の語も障害物に含めて既定経路を数える。到達の斜め線が
         自分自身の接続先の字形の角を切るケースをここで拾う。 */
      var defC = _count2(_defaultSegs(e), boxes, blocks);
      if (defC[0] === 0 && defC[1] === 0) continue;
      /* 近接エントリー（mod のみ）: 既定の斜め線が接続先自身の字形の角を
         切るだけの近距離辺では、チャネル迂回にすると「後ろに続く語の前を
         通って四角く戻る」小さなフックになる。代わりに、接続先の字形の
         左上へ斜めに届いてから、その左縁を短く降りてベースラインへ入る
         経路が交差ゼロで引ける場合はそちらを優先する（斜め+短い縦）。 */
      if (e.kind === 'mod' && dy >= 30) {
        var sxN = sxOf(a);
        var exN = b.x - PADX - 2, eyN = by > ay ? by - 24 : by + 22;
        /* 横に長い浅い斜めにならないよう、エントリー点が始点から
           140 以内のときだけ使う（折り返し幅ではチャネル迂回に任せる）。
           また、エントリーの斜めが / 方向（右上から左下へ入る形）になる
           場合は使わない。連なる語への線は \ 方向（左上から右下）で
           入るのが原則で、/ で入ると同列の線と重なって見えるため、
           その場合は左側チャネル＋ \ 帰還（チャネル探索）に任せる。 */
        if (Math.abs(exN - sxN) > 140 || exN < sxN - 6 || b.slant) exN = null;
        if (exN !== null) {
          var segsN = [[sxN, ay, exN, eyN], [exN, eyN, exN, by]];
          var cN = _count2(segsN, boxes, blocks);
          if (cN[0] === 0 && cN[1] === 0) { e.d = 'M' + sxN + ',' + ay + 'L' + exN + ',' + eyN + 'V' + by; continue; }
        }
      }
      if (e.kind === 'sv' || e.kind === 'vo' || e.kind === 'vp' || e.kind === 'cont') {
        var ar = a.x + a.w + 4, bl = b.x - 4;
        var bestC = defC, bestDD = null, winX = null;
        var candS = [ar, bl];
        for (var cs = 0; cs < boxes.length; cs++) { candS.push(boxes[cs].l - 3); candS.push(boxes[cs].r + 3); }
        /* 候補は始点に近い順に試す（文の語順のままだと文頭の語の左端など
           遠いチャネルが先に当たり、大きく前へ迂回する経路が選ばれる）。 */
        candS.sort(function (p, q) { return Math.abs(p - ar) - Math.abs(q - ar); });
        var seenS = {};
        for (var ks = 0; ks < candS.length; ks++) {
          var X = Math.round(candS[ks]);
          if (seenS[X]) continue; seenS[X] = 1;
          var px = (X + bl) / 2;
          var segs = [];
          if (X !== ar) segs.push([ar, ay, X, ay]);
          segs.push([X, ay, X, by]);
          if (X !== bl) segs.push([X, by, bl, by]);
          if (e.kind !== 'cont') segs.push(_tickSeg(e.kind, px, by));
          var cc = _count2(segs, boxes, blocks);
          if (_better2(cc, bestC)) { bestC = cc; winX = X; bestDD = 'M' + ar + ',' + ay + (X !== ar ? 'H' + X : '') + 'V' + by + (X !== bl ? 'H' + bl : '') + (e.kind !== 'cont' ? _tickD(e.kind, px, by) : ''); if (cc[0] === 0 && cc[1] === 0) break; }
        }
        /* 反転S（sv/vo/vp/cont）: 左チャネルが始点より左へ逆行する場合、
           mod と同条件で「右へ出て右側を降り、接続先の少し上で左へ寄せ、
           最後に右へ入る」形を優先する。目盛りは帰還の横線の中央に吊るす。 */
        var sAdopted = false;
        if (by > ay + 120 && ((winX !== null && winX < ar - 4 && bestC[0] === 0 && bestC[1] === 0) || bestC[0] > 0 || bestC[1] > 0)) {
          var XL7 = bl - 10, yS7 = by - 26;
          var xrSet7 = {}, xrList7 = [];
          for (var xi7 = 0; xi7 < boxes.length; xi7++) { var xv7 = Math.round(boxes[xi7].r + 18); if (xv7 >= ar + 40 && !xrSet7[xv7]) { xrSet7[xv7] = 1; xrList7.push(xv7); } }
          xrList7.sort(function (p, q) { return p - q; });
          for (var xr7 = 0; xr7 < xrList7.length && !sAdopted; xr7++) {
            for (var sh7 = 0; sh7 < 3 && !sAdopted; sh7++) {
              var XR7 = xrList7[xr7] + sh7 * 12;
              if (XR7 <= XL7 + 30) continue;
              var vConf7 = false;
              for (var rv7 = 0; rv7 < sRegV.length; rv7++) { var u7 = sRegV[rv7]; if (Math.abs(XR7 - u7.x) < 12 && Math.min(yS7, u7.y2) - Math.max(ay, u7.y1) >= 40) { vConf7 = true; break; } }
              if (vConf7) continue;
              var hConf7 = false;
              for (var rh7 = 0; rh7 < sRegTopH.length; rh7++) { var uh7 = sRegTopH[rh7]; if (Math.abs(ay - uh7.y) < 12 && Math.min(XR7, uh7.x2) - Math.max(ar, uh7.x1) >= 40) { hConf7 = true; break; } }
              if (hConf7) continue;
              var px7 = Math.round((XR7 + XL7) / 2);
              var segs7 = [[ar, ay, XR7, ay], [XR7, ay, XR7, yS7], [XR7, yS7, XL7, yS7], [XL7, yS7, XL7, by], [XL7, by, bl, by]];
              if (e.kind !== 'cont') segs7.push(_tickSeg(e.kind, px7, by));
              var cS7 = _count2(segs7, boxes, blocks);
              if (cS7[0] === 0 && cS7[1] === 0) {
                e.d = 'M' + ar + ',' + ay + 'H' + XR7 + 'V' + yS7 + 'H' + XL7 + 'V' + by + 'H' + bl + (e.kind !== 'cont' ? _tickD(e.kind, px7, by) : '');
                sRegV.push({ x: XR7, y1: ay, y2: yS7 });
                sRegTopH.push({ y: ay, x1: ar, x2: XR7 });
                sAdopted = true;
              }
            }
          }
        }
        if (!sAdopted && bestDD) e.d = bestDD;
        continue;
      }
      if (e.kind !== 'mod' && e.kind !== 'dash') continue;
      var preC = defC, preD = null;
      if (e.kind === 'dash' && dy <= 46) {
        /* 近距離の dash: 既定の斜め線は両端の語の角を切りやすい。
           下線より下を水平に進んで接続先の脇で立ち上がる直交経路と、
           上を迂回する帽子型を候補に、最も交差の少ないものを選ぶ。 */
        var sxD = a.x + a.w / 2, txD = b.x + b.w / 2, syD = ay + 6, tyD = by - 24;
        var vxSet = [b.x - 6, b.x + b.w + 6, a.x + a.w + 6, a.x - 6];
        for (var vd = 0; vd < boxes.length; vd++) { vxSet.push(boxes[vd].l - 3); vxSet.push(boxes[vd].r + 3); }
        vxSet.sort(function (p, q) { return Math.abs(p - sxD) - Math.abs(q - sxD); });
        var seenD = {};
        for (var kd = 0; kd < vxSet.length; kd++) {
          var vx = Math.round(vxSet[kd]);
          if (seenD[vx]) continue; seenD[vx] = 1;
          var segsD = [[sxD, syD, vx, syD], [vx, syD, vx, tyD], [vx, tyD, txD, tyD]];
          var cD = _count2(segsD, boxes, blocks);
          if (_better2(cD, preC)) { preC = cD; preD = 'M' + sxD + ',' + syD + 'H' + vx + 'V' + tyD + 'H' + txD; if (cD[0] === 0 && cD[1] === 0) break; }
        }
        if (preC[0] > 0 || preC[1] > 0) {
          var hatSegs = [[sxD, syD, sxD, by - 30], [sxD, by - 30, txD, by - 30], [txD, by - 30, txD, tyD]];
          var cHat = _count2(hatSegs, boxes, blocks);
          if (_better2(cHat, preC)) { preC = cHat; preD = 'M' + sxD + ',' + syD + 'V' + (by - 30) + 'H' + txD + 'V' + tyD; }
        }
        if (preC[0] === 0 && preC[1] === 0) { e.d = preD; continue; }
        if (dy <= 8) { if (preD) e.d = preD; continue; }
        /* 直交で解消しきれなければ、その結果を持ってチャネル経路へ進む */
      }
      var isMod = e.kind === 'mod';
      var sx = isMod ? sxOf(a) : a.x + a.w / 2;
      var sy = isMod ? ay : ay + 6;
      var tx = isMod ? b.x - PADX : b.x + b.w / 2;
      var ty = isMod ? tyOf(b) : by - 24;
      var others = boxes, othersB = blocks;
      var bestC2 = preC, bestD = preD;
      var yMid = isMod ? (by > ay ? by - 30 : by + 30) : ty;
      var cand = [sx, tx, a.x + 4, b.x - PADX - 6, tx - 14, tx - 24];
      for (var ci = 0; ci < others.length; ci++) { cand.push(others[ci].l - 3); cand.push(others[ci].r + 3); }
      /* 候補は始点に近い順に試す（同上：遠い前側チャネルへの迂回を避ける）。 */
      cand.sort(function (p, q) { return Math.abs(p - sx) - Math.abs(q - sx); });
      var lo = Math.min(a.x, b.x) - 260, hi = Math.max(a.x + a.w, b.x + b.w) + 80;
      var bestX = null;
      var seen = {};
      for (var k = 0; k < cand.length; k++) {
        var X = Math.round(cand[k]);
        if (X < lo || X > hi || seen[X]) continue; seen[X] = 1;
        var segs = [];
        if (X !== sx) segs.push([sx, sy, X, sy]);
        segs.push([X, sy, X, yMid]);
        segs.push([X, yMid, tx, ty]);
        var c2 = _count2(segs, others, othersB);
        var dStr2 = 'M' + sx + ',' + sy + (X !== sx ? 'H' + X : '') + 'V' + yMid + 'L' + tx + ',' + ty;
        /* mod の帰還の形の選び方:
           - 急な \ 帰還（チャネルが接続先の左 60 以内で、左上から右下へ
             入る斜め）は、連なる語の流れ（右寄りに下りる）に沿うため、
             交差が悪化しない限りそのまま使う。
           - それ以外（浅い斜めは「もう1本の横線」に見える）では、
             チャネルを接続先のベースラインまで降ろして下線の高さで
             横に入るエルボー形を、交差が悪化しない場合に優先する。 */
        if (isMod && X <= tx) {
          var steepBs = X < tx && (tx - X) <= 60;
          var segsE = [];
          if (X !== sx) segsE.push([sx, sy, X, sy]);
          segsE.push([X, sy, X, ty]);
          if (X !== tx) segsE.push([X, ty, tx, ty]);
          var cE = _count2(segsE, others, othersB);
          if (steepBs ? _better2(cE, c2) : !_better2(c2, cE)) { c2 = cE; dStr2 = 'M' + sx + ',' + sy + (X !== sx ? 'H' + X : '') + 'V' + ty + (X !== tx ? 'H' + tx : ''); }
        }
        if (_better2(c2, bestC2)) { bestC2 = c2; bestD = dStr2; bestX = X; if (c2[0] === 0 && c2[1] === 0) break; }
      }
      /* 反転S経路（実験）: 左チャネルが始点より左へ逆行する場合に限り、
         「右へ出て、右側を降り、接続先の少し上で左へ寄せ、最後に右へ入る」
         S字の反転形を、語に触れずに引ける場合に優先する。
         兄弟同士で右チャネルと天井の横線が重ならないよう、採用済みの
         S経路のレーンを文単位で登録し、衝突する候補は避ける。 */
      if ((isMod || e.kind === 'dash') && by > ay + 120 && ((bestX !== null && bestX < sx - 4 && bestC2[0] === 0 && bestC2[1] === 0) || bestC2[0] > 0 || bestC2[1] > 0)) {
        var XL = tx - 14, yS = isMod ? by - 26 : ty;
        /* 幹の共有（mod のみ）: 同じ見出し語に採用済みのSがあれば、その
           右側の縦線（幹）を共有し、自分の帰還高さで枝分かれする経路を
           先に試す。天井レーンの取り合いで兄弟が次々に落ちるのを防ぐ。
           帰還横線が他のSの帰還と重なる場合は高さを 6/12 上げて試す。 */
        var branchDone = false;
        if (isMod && sTrunks.has(a)) {
          var trunks = sTrunks.get(a);
          for (var ti = 0; ti < trunks.length && !branchDone; ti++) {
            var T = trunks[ti];
            for (var ysh = 0; ysh < 3 && !branchDone; ysh++) {
              var ySb = yS - ysh * 6;
              var retConfB = false;
              for (var rr = 0; rr < sRegRetH.length; rr++) { var ur = sRegRetH[rr]; if (Math.abs(ySb - ur.y) < 12 && Math.min(T.XR, ur.x2) - Math.max(XL, ur.x1) >= 40) { retConfB = true; break; } }
              if (retConfB) continue;
              var segsB = [];
              if (T.topY > sy) segsB.push([sx, sy, sx, T.topY]);
              segsB.push([sx, T.topY, T.XR, T.topY]);
              segsB.push([T.XR, T.topY, T.XR, ySb]);
              segsB.push([T.XR, ySb, XL, ySb]);
              segsB.push([XL, ySb, XL, ty]);
              segsB.push([XL, ty, tx, ty]);
              var cB = _count2(segsB, others, othersB);
              if (cB[0] === 0 && cB[1] === 0) {
                bestD = 'M' + sx + ',' + sy + (T.topY > sy ? 'V' + T.topY : '') + 'H' + T.XR + 'V' + ySb + 'H' + XL + 'V' + ty + 'H' + tx;
                bestC2 = cB; bestX = T.XR;
                if (ySb > T.reg.y2) T.reg.y2 = ySb;
                sRegRetH.push({ y: ySb, x1: XL, x2: T.XR });
                branchDone = true;
              }
            }
          }
        }
        if (!branchDone) {
        var xrSet = {}, xrList = [];
        for (var xi = 0; xi < others.length; xi++) { var xv2 = Math.round(others[xi].r + 18); if (xv2 >= sx + 40 && !xrSet[xv2]) { xrSet[xv2] = 1; xrList.push(xv2); } }
        xrList.sort(function (p, q) { return p - q; });
        var adoptedS = false;
        for (var xri = 0; xri < xrList.length && !adoptedS; xri++) {
          for (var sh = 0; sh < 3 && !adoptedS; sh++) {
            var XR = xrList[xri] + sh * 12;
            if (XR <= XL + 30) continue;
            var vConf = false;
            for (var rv = 0; rv < sRegV.length; rv++) { var u = sRegV[rv]; if (Math.abs(XR - u.x) < 12 && Math.min(yS, u.y2) - Math.max(sy, u.y1) >= 40) { vConf = true; break; } }
            if (vConf) continue;
            for (var of = 0; of < 3 && !adoptedS; of++) {
              var off = of * 12, topY = sy + off;
              var hConf = false;
              for (var rh = 0; rh < sRegTopH.length; rh++) { var uh = sRegTopH[rh]; if (Math.abs(topY - uh.y) < 12 && Math.min(XR, uh.x2) - Math.max(sx, uh.x1) >= 40) { hConf = true; break; } }
              if (hConf) continue;
              var segsS = [];
              if (off > 0) segsS.push([sx, sy, sx, topY]);
              segsS.push([sx, topY, XR, topY]);
              segsS.push([XR, topY, XR, yS]);
              if (isMod) { segsS.push([XR, yS, XL, yS]); segsS.push([XL, yS, XL, ty]); segsS.push([XL, ty, tx, ty]); }
              else segsS.push([XR, yS, tx, ty]);
              var retConfS = false;
              if (isMod) { for (var rs = 0; rs < sRegRetH.length; rs++) { var us = sRegRetH[rs]; if (Math.abs(yS - us.y) < 12 && Math.min(XR, us.x2) - Math.max(XL, us.x1) >= 40) { retConfS = true; break; } } }
              var cS = retConfS ? [9, 9] : _count2(segsS, others, othersB);
              if (cS[0] === 0 && cS[1] === 0 && (isMod || XR > tx + 10)) {
                bestD = isMod
                  ? 'M' + sx + ',' + sy + (off > 0 ? 'V' + topY : '') + 'H' + XR + 'V' + yS + 'H' + XL + 'V' + ty + 'H' + tx
                  : 'M' + sx + ',' + sy + (off > 0 ? 'V' + topY : '') + 'H' + XR + 'V' + ty + 'H' + tx;
                bestC2 = cS; bestX = XR;
                var regObj = { x: XR, y1: topY, y2: yS };
                sRegV.push(regObj);
                sRegTopH.push({ y: topY, x1: sx, x2: XR });
                if (isMod) {
                  sRegRetH.push({ y: yS, x1: XL, x2: XR });
                  if (!sTrunks.has(a)) sTrunks.set(a, []);
                  sTrunks.get(a).push({ XR: XR, topY: topY, reg: regObj });
                }
                adoptedS = true;
              }
            }
          }
        }
        }
      }
      if (bestD) e.d = bestD;
      /* 単一チャネルで解消できない mod は、行間の水平回廊でチャネルを
         乗り換える2チャネル経路を試す（V→回廊H→V→斜め）。 */
      if (isMod && (bestC2[0] > 0 || bestC2[1] > 0)) {
        var yTop = Math.min(sy, ty), yBot = Math.max(sy, ty);
        var bases = [];
        for (var bi = 0; bi < others.length; bi++) { var bb = Math.round(others[bi].t + 19); if (bases.indexOf(bb) < 0) bases.push(bb); }
        bases.sort(function (p, q) { return p - q; });
        var corridors = [];
        for (var ci2 = 0; ci2 + 1 < bases.length; ci2++) {
          if (bases[ci2 + 1] - bases[ci2] >= 24) {
            var yc = Math.floor((bases[ci2] + 3 + bases[ci2 + 1] - 19) / 2) + 4;
            if (yc > yTop + 20 && yc < yBot - 20) corridors.push(yc);
          }
        }
        var cand2 = [sx, tx];
        for (var cj = 0; cj < others.length; cj++) { cand2.push(others[cj].l - 3); cand2.push(others[cj].r + 3); }
        var seen2 = {}, Xs = [];
        for (var kk = 0; kk < cand2.length; kk++) { var Xv = Math.round(cand2[kk]); if (Xv < lo || Xv > hi || seen2[Xv]) continue; seen2[Xv] = 1; Xs.push(Xv); }
        var budget = 260000, found2 = null;
        outer:
        for (var co = 0; co < corridors.length; co++) {
          var yC = corridors[co];
          for (var x1i = 0; x1i < Xs.length; x1i++) {
            var X1 = Xs[x1i];
            var segA = []; if (X1 !== sx) segA.push([sx, sy, X1, sy]); segA.push([X1, sy, X1, yC]);
            budget -= segA.length * others.length * 2; if (budget < 0) break outer;
            var cA = _count2(segA, others, othersB);
            if (cA[0] > 0 || cA[1] > 0) continue;
            for (var x2i = 0; x2i < Xs.length; x2i++) {
              var X2 = Xs[x2i];
              var segB = []; if (X2 !== X1) segB.push([X1, yC, X2, yC]); segB.push([X2, yC, X2, yMid]); segB.push([X2, yMid, tx, ty]);
              budget -= segB.length * others.length * 2; if (budget < 0) break outer;
              var cB = _count2(segB, others, othersB);
              if (cB[0] === 0 && cB[1] === 0) {
                found2 = 'M' + sx + ',' + sy + (X1 !== sx ? 'H' + X1 : '') + 'V' + yC + (X2 !== X1 ? 'H' + X2 : '') + 'V' + yMid + 'L' + tx + ',' + ty;
                break outer;
              }
            }
          }
        }
        if (found2) e.d = found2;
        else {
          /* 最終手段: バンド（行）ごとに空きチャネルを動的計画法でつなぐ。
             系図のような超長距離でも、行間の回廊でチャネルを乗り換えながら降りる。
             バンドの遮断区間は語ブロック（プラットフォーム込み）で取る。 */
          var allB = [];
          for (var bq = 0; bq < sent.words.length; bq++) { var yq = sent.words[bq].y; if (allB.indexOf(yq) < 0) allB.push(yq); }
          var loB = Math.min(a.y, b.y), hiB = Math.max(a.y, b.y);
          var bandY = allB.filter(function (Y) { return Y > loB && Y < hiB; });
          bandY.sort(function (p, q) { return by > ay ? p - q : q - p; });
          /* 近すぎる行は1バンドにまとめる（インク帯が重なるため回廊が作れない） */
          var bands = [];
          for (var bg = 0; bg < bandY.length; bg++) {
            if (bands.length && Math.abs(bandY[bg] - bands[bands.length - 1][bands[bands.length - 1].length - 1]) < 24) bands[bands.length - 1].push(bandY[bg]);
            else bands.push([bandY[bg]]);
          }
          if (bands.length > 0 && bands.length <= 220) {
            var blocked = bands.map(function (grp) {
              return othersB.filter(function (bx) { return grp.indexOf(Math.round(bx.t + 19)) >= 0; }).map(function (bx) { return [bx.l, bx.r]; });
            });
            var corY = bands.map(function (grp, gi) {
              var prevY = gi === 0 ? a.y : bands[gi - 1][bands[gi - 1].length - 1];
              return by > ay
                ? Math.floor((prevY + 3 + grp[0] - 19) / 2) + 4
                : Math.floor((prevY - 19 + grp[grp.length - 1] + 3) / 2) + 4;
            });
            var candX = function (gi) {
              var set = [sx, tx], iv = blocked[gi];
              for (var iv2 = 0; iv2 < iv.length; iv2++) { set.push(iv[iv2][0] - 1); set.push(iv[iv2][1] + 1); }
              var out = [], seen3 = {};
              for (var s3 = 0; s3 < set.length; s3++) { var xv = Math.round(set[s3]); if (xv < lo - 40 || xv > hi + 40 || seen3[xv]) continue; seen3[xv] = 1; out.push(xv); }
              return out;
            };
            var hitAt = function (gi, X) { var iv = blocked[gi]; for (var q2 = 0; q2 < iv.length; q2++) if (X > iv[q2][0] && X < iv[q2][1]) return 1; return 0; };
            var INF = 1e9;
            var dpPrev = new Map(), par = [];
            var xs0 = candX(0);
            for (var x0 = 0; x0 < xs0.length; x0++) dpPrev.set(xs0[x0], hitAt(0, xs0[x0]) * 10000 + (xs0[x0] !== sx ? 1 : 0));
            par.push(new Map());
            for (var gi2 = 1; gi2 < bands.length; gi2++) {
              var xs = candX(gi2), dpCur = new Map(), parCur = new Map();
              dpPrev.forEach(function (cost, Xp) {
                for (var xc = 0; xc < xs.length; xc++) {
                  var Xn = xs[xc], add = hitAt(gi2, Xn) * 10000;
                  if (Xn !== Xp) {
                    add += 1;
                    /* 回廊での横移動が字形・ブロックに触れないこと */
                    var hseg = [[Math.min(Xp, Xn), corY[gi2], Math.max(Xp, Xn), corY[gi2]]];
                    var cH = _count2(hseg, others, othersB);
                    if (cH[0] > 0 || cH[1] > 0) return;
                  }
                  var nc = cost + add;
                  if (!dpCur.has(Xn) || nc < dpCur.get(Xn)) { dpCur.set(Xn, nc); parCur.set(Xn, Xp); }
                }
              });
              par.push(parCur); dpPrev = dpCur;
            }
            var bestX = null, bestC = INF;
            dpPrev.forEach(function (cost, Xl) {
              var cF = _count2([[Xl, yMid, tx, ty]], others, othersB);
              var c2v = cost + cF[0] * 10000 + cF[1];
              if (c2v < bestC) { bestC = c2v; bestX = Xl; }
            });
            if (bestX !== null && bestC < bestC2[0] * 10000 + bestC2[1]) {
              var chain = [bestX];
              for (var gb = bands.length - 1; gb >= 1; gb--) { chain.unshift(par[gb].get(chain[0])); }
              var dStr = 'M' + sx + ',' + sy, curX = sx;
              for (var gc = 0; gc < chain.length; gc++) {
                var target = chain[gc], yTo = gc === 0 ? corY[0] : corY[gc];
                if (gc === 0) { if (target !== curX) { dStr += 'H' + target; curX = target; } dStr += 'V' + yTo; }
                else { dStr += 'V' + corY[gc]; if (target !== curX) { dStr += 'H' + target; curX = target; } }
              }
              dStr += 'V' + yMid + 'L' + tx + ',' + ty;
              e.d = dStr;
            }
          }
        }
      }
    }
    _separateCoincident(sent);
  }

  /* ── 線同士の分離（レーンずらし） ─────────────────────────────
   * _routeLongEdges は各辺を「語との交差」だけで独立に評価するため、
   * 同じ親を持つ mod 辺どうしが同じ始点・同じチャネル X を選び、
   * 長い水平/垂直区間が完全に重なって1本に見えることがある
   * （例: コロサイ1:14-16、贖い・像・すべての から出る辺）。
   * 文の全辺の確定経路を見比べ、単一チャネル形の mod 辺に限り、
   * (a) 始点直後の小さな段差（ジョグ）で水平レーンを下へずらす、
   * (b) チャネル X をずらす、の組合せで重なりを解消する。
   * 変換は語との交差 [字形,ブロック] が元の経路より悪化しない
   * （辞書順で同等以下）場合だけ採用する。語の配置は変えない。 */
  function _parseSingleChannel(segs) {
    if (segs.length < 2 || segs.length > 3) return null;
    var sx = segs[0][0], sy = segs[0][1], X, hasH = false, vi;
    if (segs[0][1] === segs[0][3] && segs[0][0] !== segs[0][2]) { hasH = true; X = segs[0][2]; vi = 1; }
    else if (segs[0][0] === segs[0][2] && segs[0][1] !== segs[0][3]) { X = sx; vi = 0; }
    else return null;
    var v = segs[vi];
    if (!v || v[0] !== X || v[2] !== X || v[1] !== sy) return null;
    var yEnd = v[3];
    var last = segs[vi + 1];
    if (!last) return { sx: sx, sy: sy, X: X, hasH: hasH, elbow: true, tx: X, ty: yEnd, yMid: yEnd };
    if (last[0] !== X || last[1] !== yEnd) return null;
    if (last[1] === last[3] && last[0] !== last[2]) return { sx: sx, sy: sy, X: X, hasH: hasH, elbow: true, tx: last[2], ty: last[3], yMid: yEnd };
    if (last[0] !== last[2] && last[1] !== last[3]) return { sx: sx, sy: sy, X: X, hasH: hasH, elbow: false, tx: last[2], ty: last[3], yMid: yEnd };
    return null;
  }
  function _buildSingleChannel(p, off, dx) {
    var Xn = p.X + dx, segs = [], d = 'M' + p.sx + ',' + p.sy, startY = p.sy;
    if (off > 0) { segs.push([p.sx, p.sy, p.sx, p.sy + off]); d += 'V' + (p.sy + off); startY = p.sy + off; }
    if (Xn !== p.sx) { segs.push([p.sx, startY, Xn, startY]); d += 'H' + Xn; }
    var yEnd = p.elbow ? p.ty : p.yMid;
    segs.push([Xn, startY, Xn, yEnd]); d += 'V' + yEnd;
    if (p.elbow) { if (Xn !== p.tx) { segs.push([Xn, p.ty, p.tx, p.ty]); d += 'H' + p.tx; } }
    else { segs.push([Xn, yEnd, p.tx, p.ty]); d += 'L' + p.tx + ',' + p.ty; }
    return { segs: segs, d: d };
  }
  function _separateCoincident(sent) {
    var boxes = _obsBoxes(sent);
    var blocks = sent.words.map(_blockBox).concat((sent.arts || []).map(_artBox));   /* 冠詞の印は字形・ブロック同じ箱（#670） */
    /* 全辺の確定経路を先に登録する（処理順に依存せず、後続の辺のレーンへ
       割り込む変換を防ぐ）。登録には辺の番号を持たせ、自己との重なりは除く。 */
    var regH = [], regV = [];
    function longH(segs, ei) { var out = []; for (var i = 0; i < segs.length; i++) { var s = segs[i]; if (s[1] === s[3] && Math.abs(s[2] - s[0]) >= 60) out.push({ y: s[1], x1: Math.min(s[0], s[2]), x2: Math.max(s[0], s[2]), ei: ei }); } return out; }
    function longV(segs, ei) { var out = []; for (var i = 0; i < segs.length; i++) { var s = segs[i]; if (s[0] === s[2] && Math.abs(s[3] - s[1]) >= 60) out.push({ x: s[0], y1: Math.min(s[1], s[3]), y2: Math.max(s[1], s[3]), ei: ei }); } return out; }
    /* 並走ペナルティ: 別の辺の長い区間と MINSEP 未満の距離で 40 以上並走すると
       「束」に見える。完全に重なる場合だけでなく、5〜7 単位ずれた並走も対象にする
       （ずらし量が小さいと目には1本の太い線に読めるため）。 */
    var MINSEP = 12;
    function penalty(segs, selfEi) {
      var pen = 0;
      longH(segs, -1).forEach(function (h) { regH.forEach(function (r) { if (r.ei !== selfEi) { var d = Math.abs(h.y - r.y); if (d < MINSEP) { var ov = Math.min(h.x2, r.x2) - Math.max(h.x1, r.x1); if (ov >= 40) pen += ov * (MINSEP - d); } } }); });
      longV(segs, -1).forEach(function (v) { regV.forEach(function (r) { if (r.ei !== selfEi) { var d = Math.abs(v.x - r.x); if (d < MINSEP) { var ov = Math.min(v.y2, r.y2) - Math.max(v.y1, r.y1); if (ov >= 40) pen += ov * (MINSEP - d); } } }); });
      return pen;
    }
    function register(segs, ei) { longH(segs, ei).forEach(function (h) { regH.push(h); }); longV(segs, ei).forEach(function (v) { regV.push(v); }); }
    function unregister(ei) { regH = regH.filter(function (r) { return r.ei !== ei; }); regV = regV.filter(function (r) { return r.ei !== ei; }); }
    sent.edges.forEach(function (e, ei) { register(_parsePath(edgePath(e)), ei); });
    /* ずらし候補: 最小でも MINSEP を確保できる量から試す（6 単位刻みは
       「重なりは消えるが束が残る」ため使わない）。 */
    var steps = [12, 18, 24, 30], cands = [];
    steps.forEach(function (o) { cands.push([o, 0]); });
    steps.forEach(function (o) { cands.push([0, o]); cands.push([0, -o]); });
    steps.forEach(function (o) { steps.forEach(function (dx) { cands.push([o, dx]); cands.push([o, -dx]); }); });
    cands.sort(function (p, q) { var mp = Math.max(Math.abs(p[0]), Math.abs(p[1])), mq = Math.max(Math.abs(q[0]), Math.abs(q[1])); if (mp !== mq) return mp - mq; return (Math.abs(p[0]) + Math.abs(p[1])) - (Math.abs(q[0]) + Math.abs(q[1])); });
    for (var sweep = 0; sweep < 2; sweep++) {
      var changed = false;
      for (var ei = 0; ei < sent.edges.length; ei++) {
        var e = sent.edges[ei];
        if (e.kind !== 'mod' || !e.d) continue;
        var segs = _parsePath(e.d);
        var pen0 = penalty(segs, ei);
        if (!pen0) continue;
        var parsed = _parseSingleChannel(segs);
        if (!parsed) continue;
        var origC = _count2(segs, boxes, blocks);
        var bestD = null, bestPen = pen0;
        for (var ci = 0; ci < cands.length; ci++) {
          var built = _buildSingleChannel(parsed, cands[ci][0], cands[ci][1]);
          var nc = _count2(built.segs, boxes, blocks);
          if (_better2(origC, nc)) continue; /* 交差が悪化する変換は採用しない */
          var pn = penalty(built.segs, ei);
          if (pn === 0) { bestD = built; bestPen = 0; break; }
          if (pn < bestPen) { bestPen = pn; bestD = built; }
        }
        if (bestD) { e.d = bestD.d; unregister(ei); register(bestD.segs, ei); changed = true; }
      }
      if (!changed) break;
    }
  }

  /* エディタの draw() の pd() を移植（線の経路生成）。 */
  function edgePath(e) {
    if (e.d) return e.d;
    var a = e.a, b = e.b, ay = a.y + 4, by = b.y + 4;
    if (e.kind === 'mod') {
      var sx = sxOf(a), tx = b.x - PADX, ty = tyOf(b);
      /* 頭の直下で短く斜めに出て（5×7）、縦に落ち、入口で短く斜めに入る（#670）。 */
      var T = sx + 5;
      if (ty - ay >= 24 && tx - T >= 4 && tx - T <= 44) return 'M' + sx + ',' + ay + 'L' + T + ',' + (ay + 7) + 'V' + (ty - 12) + 'L' + tx + ',' + ty;
      if (Math.abs(tx - sx) > 150 && Math.abs(ty - ay) > 40) return 'M' + sx + ',' + ay + 'V' + ty + 'H' + tx;
      return 'M' + sx + ',' + ay + 'L' + tx + ',' + ty;
    }
    if (e.kind === 'dash') {
      var sx2 = a.x + a.w / 2, tx2 = b.x + b.w / 2;
      if (Math.abs(tx2 - sx2) > 150 && Math.abs(by - ay) > 40) return 'M' + sx2 + ',' + (ay + 6) + 'V' + (by - 24) + 'H' + tx2;
      return 'M' + sx2 + ',' + (ay + 6) + 'L' + tx2 + ',' + (by - 24);
    }
    var ar = a.x + a.w + 4, bl = b.x - 4, d = 'M' + ar + ',' + ay + 'L' + bl + ',' + by;
    if (e.kind === 'cont') return d;
    var px = (ar + bl) / 2, py = (ay + by) / 2;
    if (e.kind === 'sv') return d + 'M' + px + ',' + (py - 24) + 'L' + px + ',' + (py + 10);
    if (e.kind === 'vo') return d + 'M' + px + ',' + (py - 24) + 'L' + px + ',' + py;
    return d + _tickD('vp', px, py);
  }

  /* ── 下線回避（案2） ─────────────────────────────────────────
   * 水平な線分が「当事者でない語の下線と同一高さで重なる」または
   * 「下線の直下（8以内）を並走する」場合に、空いている高さへ
   * 迂回させる。同じ始点の語から同じ高さで出る区間は「共有の幹」
   * として1本のレーンにまとめて移す。迂回先は字形ボックス・他の
   * 下線・既配置の水平線と衝突しない候補から選び、文の表示範囲
   * （語の上下20以内）に収まるものだけを使う。置けない場合は
   * 元のまま残す。端点は動かさない。 */
  function _avParse(d) {
    var toks = d.match(/[MLVH]|-?\d+(?:\.\d+)?/g) || [];
    var subs = [], cur = null, cmd = null, x = 0, y = 0, i = 0;
    while (i < toks.length) {
      var t = toks[i];
      if (/^[MLVH]$/.test(t)) { cmd = t; i++; continue; }
      var v = parseFloat(t);
      if (cmd === 'M') { cur = [[v, parseFloat(toks[i + 1])]]; subs.push(cur); x = v; y = parseFloat(toks[i + 1]); i += 2; cmd = 'L'; }
      else if (cmd === 'L') { cur.push([v, parseFloat(toks[i + 1])]); x = v; y = parseFloat(toks[i + 1]); i += 2; }
      else if (cmd === 'H') { cur.push([v, y]); x = v; i++; }
      else if (cmd === 'V') { cur.push([x, v]); y = v; i++; }
      else i++;
    }
    return subs;
  }
  function _avPath(subs) {
    return subs.map(function (pts) {
      return pts.map(function (p, j) { return (j === 0 ? 'M' : 'L') + p[0] + ',' + p[1]; }).join('');
    }).join('');
  }
  function _avUlSpan(w) { return [w.x - 3, w.x + w.w + 3 + (w.ew || 0)]; }
  function _avOverlap(a1, a2, b1, b2) { return Math.min(a2, b2) - Math.max(a1, b1); }
  function _avFlagOf(e, words, y1, xa, xb) {
    var victim = null, kind = null;
    for (var wi = 0; wi < words.length; wi++) {
      var w = words[wi];
      if (w === e.a || w === e.b) continue;
      var us = _avUlSpan(w);
      var ov = _avOverlap(xa, xb, us[0], us[1]);
      if (ov <= 0) continue;
      var dy = y1 - (w.y + 4);
      if (Math.abs(dy) < 0.6 && ov > 10) return { victim: w, kind: 'coincident' };
      if (dy > 0.6 && dy <= 8 && ov > 30 && !victim) { victim = w; kind = 'parallel'; }
    }
    return victim ? { victim: victim, kind: kind } : null;
  }
  function _avChannelOK(ny, spans, e, words, placedH) {
    for (var si = 0; si < spans.length; si++) {
      var sp = spans[si];
      for (var wi = 0; wi < words.length; wi++) {
        var w = words[wi];
        var us = _avUlSpan(w);
        var ov = _avOverlap(sp.xa, sp.xb, us[0], us[1]);
        var uly = w.y + 4;
        if (ov > 0) {
          if (Math.abs(ny - uly) < 0.6) return false;
          var dy = ny - uly;
          if (dy > 0.6 && dy <= 8 && ov > 30) return false;
        }
        if (ny > w.y - 17 && ny < w.y - 0.5 && _avOverlap(sp.xa, sp.xb, w.x - 1, w.x + w.w + 1) > 0) return false;
      }
      var jxs = [sp.x1, sp.x2];
      for (var ji = 0; ji < jxs.length; ji++) {
        var jx = jxs[ji];
        var ylo = Math.min(sp.oy, ny), yhi = Math.max(sp.oy, ny);
        for (var wj = 0; wj < words.length; wj++) {
          var w2 = words[wj];
          if (w2 === e.a || w2 === e.b) continue;
          if (jx > w2.x - 1 && jx < w2.x + w2.w + 1 && yhi > w2.y - 17 && ylo < w2.y + 4) return false;
        }
      }
    }
    for (var pi = 0; pi < placedH.length; pi++) {
      var p = placedH[pi];
      for (var sj = 0; sj < spans.length; sj++) {
        var sp2 = spans[sj];
        var ov2 = _avOverlap(sp2.xa, sp2.xb, p.x1, p.x2);
        if (ov2 <= 0) continue;
        if (Math.abs(ny - p.y) < 0.6) return false;
        if (Math.abs(ny - p.y) <= 3 && ov2 > 30) return false;
      }
    }
    return true;
  }
  function _avApplyMove(sub, j, ny) {
    var p = sub[j], q = sub[j + 1];
    var oy = p[1], x1 = p[0], x2 = q[0];
    var verticalApproach = j > 0 && sub[j - 1][0] === x1;
    var nextPt = j + 2 < sub.length ? sub[j + 2] : null;
    var verticalDepart = nextPt && nextPt[0] === x2;
    var out = [];
    for (var k = 0; k < j; k++) out.push(sub[k]);
    if (verticalApproach) out.push([x1, ny]);
    else { out.push([x1, oy]); out.push([x1, ny]); }
    out.push([x2, ny]);
    if (nextPt) {
      if (!verticalDepart) out.push([x2, oy]);
      for (var k2 = j + 2; k2 < sub.length; k2++) out.push(sub[k2]);
    } else {
      out.push([x2, oy]);
    }
    sub.length = 0;
    for (var m = 0; m < out.length; m++) sub.push(out[m]);
  }
  function _avRegisterMove(placedH, f, ny) {
    for (var k = placedH.length - 1; k >= 0; k--) {
      var p = placedH[k];
      if (p.own === f.ei && Math.abs(p.y - f.y1) < 0.01 && p.x1 === f.xa && p.x2 === f.xb) placedH.splice(k, 1);
    }
    placedH.push({ y: ny, x1: f.xa, x2: f.xb, own: f.ei });
  }
  function _avoidUnderlineRuns(sent) {
    var words = sent.words;
    if (!words.length) return;
    var minWY = Infinity, maxWY = -Infinity;
    words.forEach(function (w) { if (w.y < minWY) minWY = w.y; if (w.y > maxWY) maxWY = w.y; });
    var work = sent.edges.map(function (e, ei) { return { e: e, ei: ei, subs: _avParse(e.d || edgePath(e)), changed: false }; });
    var placedH = [];
    work.forEach(function (w) {
      for (var si = 0; si < w.subs.length; si++) {
        var sub = w.subs[si];
        for (var j = 0; j + 1 < sub.length; j++) {
          if (sub[j][1] === sub[j + 1][1] && sub[j][0] !== sub[j + 1][0]) {
            placedH.push({ y: sub[j][1], x1: Math.min(sub[j][0], sub[j + 1][0]), x2: Math.max(sub[j][0], sub[j + 1][0]), own: w.ei });
          }
        }
      }
    });
    var flagged = [];
    work.forEach(function (w) {
      w.subs.forEach(function (sub, si) {
        for (var j = 0; j + 1 < sub.length; j++) {
          var x1 = sub[j][0], y1 = sub[j][1], x2 = sub[j + 1][0], y2 = sub[j + 1][1];
          if (y1 !== y2 || x1 === x2) continue;
          var xa = Math.min(x1, x2), xb = Math.max(x1, x2);
          var f = _avFlagOf(w.e, words, y1, xa, xb);
          if (f) flagged.push({ ei: w.ei, si: si, j: j, y1: y1, xa: xa, xb: xb, x1: x1, x2: x2, kind: f.kind, aId: w.e.a.id, sub: sub });
        }
      });
    });
    var groups = new Map();
    flagged.forEach(function (f) {
      var key = f.aId + '@' + f.y1;
      if (!groups.has(key)) groups.set(key, { key: key, items: [], kind: f.kind, y1: f.y1 });
      groups.get(key).items.push(f);
    });
    function laneFor(items, kind, y1) {
      var cands = kind === 'coincident' ? [12, 18, -24, 24, -30, 30, -36, 36] : [10, 16, -30, 22, -36, 28];
      for (var ci = 0; ci < cands.length; ci++) {
        var ny = y1 + cands[ci];
        if (ny < minWY - 20 || ny > maxWY + 20) continue;
        var spans = items.map(function (f) { return { xa: f.xa, xb: f.xb, x1: f.x1, x2: f.x2, oy: f.y1 }; });
        var ok = true;
        for (var fi = 0; fi < items.length; fi++) {
          if (!_avChannelOK(ny, spans, work[items[fi].ei].e, words, placedH)) { ok = false; break; }
        }
        if (ok) return ny;
      }
      return null;
    }
    groups.forEach(function (g) {
      var ny = laneFor(g.items, g.kind, g.y1);
      if (ny === null) {
        g.items.forEach(function (f) {
          var single = laneFor([f], f.kind, f.y1);
          if (single === null) return;
          _avApplyMove(f.sub, f.j, single);
          work[f.ei].changed = true;
          _avRegisterMove(placedH, f, single);
        });
        return;
      }
      var sorted = g.items.slice().sort(function (a, b) { return (a.ei - b.ei) || (a.si - b.si) || (b.j - a.j); });
      var lastSub = null;
      sorted.forEach(function (f) {
        var jj = f.j;
        if (lastSub === f.sub) {
          jj = -1;
          for (var k = 0; k + 1 < f.sub.length; k++) {
            if (f.sub[k][1] === f.sub[k + 1][1] && f.sub[k][1] === f.y1 &&
                Math.min(f.sub[k][0], f.sub[k + 1][0]) === f.xa && Math.max(f.sub[k][0], f.sub[k + 1][0]) === f.xb) { jj = k; break; }
          }
          if (jj < 0) return;
        }
        _avApplyMove(f.sub, jj, ny);
        work[f.ei].changed = true;
        _avRegisterMove(placedH, f, ny);
        lastSub = f.sub;
      });
    });
    /* 読書モード側のガード（#669）：この迂回は下向きの経路を前提に作られており、
       上の行へ戻る線（主語の末尾→上の行の補語など）では経路が崩れて語を横切ることがある。
       回避後に字形との交差が増える線は、元の経路のまま残す。 */
    var avBoxes = _obsBoxes(sent, true);
    work.forEach(function (w) {
      if (!w.changed) return;
      var nd = _avPath(w.subs);
      if (_countHits(_parsePath(nd), avBoxes) <= _countHits(_parsePath(edgePath(w.e)), avBoxes)) w.e.d = nd;
    });
  }

  /* 章単位レイアウト: 文シム木の配列 → 文ごとの {words, edges, w, h, y0} */
  function layoutChapter(sentenceRoots, opts) {
    words = []; edges = []; EW = new Map(); HM = new Map(); GM = new Map(); b2Pairs = []; pendingArt = null;
    spWrapW = opts && opts.spWrapW != null ? opts.spWrapW : null;
    spWrapEff = null;
    var out = [];
    var cy = 24;
    for (var i = 0; i < sentenceRoots.length; i++) {
      var w0 = words.length, e0 = edges.length;
      var r = place(sentenceRoots[i], 0, cy);
      out.push({ words: words.slice(w0), edges: edges.slice(e0), w: r ? r.w : 0, h: r ? r.h : 0, y0: cy });
      cy += (r ? r.h : 0) + 70;
    }
    resolve();
    /* 冠詞（art 語）は経路計算の語に入れず、文ごとに arts として別に持つ（#670） */
    for (var si = 0; si < out.length; si++) { out[si].arts = out[si].words.filter(function (w) { return w.art; }); out[si].words = out[si].words.filter(function (w) { return !w.art; }); }
    for (var oi = 0; oi < out.length; oi++) { _routeLongEdges(out[oi]); _avoidUnderlineRuns(out[oi]); }
    return { sentences: out, height: cy };
  }

  /* ── rkGeom（#670）：配置後の縦の伸ばしと描画用の座標 ───────────────────
   * 配置・経路は従来の座標（語の字形 y-19..y+3、下線 y+4）で計算済み。ここでは
   * 各行の帯 [Y-19, Y+4] を DG だけ縦に伸ばして原語の行を入れ、冠詞のある行は
   * 下線の下の帯 [Y+4, Y+10] を DA だけ伸ばして冠詞を入れる。写像 fy は単調な
   * 区分線形なので、線と語の上下・交差の関係は配置時のまま保たれる（伸ばしで
   * 新しい交差は生まれない）。線分は帯の境目で折って写す（縦線は縦のまま）。
   * StudyPanel の局所図（L3S）の結果にも同じ関数を使う（エンジンに依らない）。 */
  var DG = 15, DA = 10;
  function rkGeom(laid) {
    var rows = {}, arts = laid.arts || [];
    laid.words.forEach(function (w) { if (!rows[w.y]) rows[w.y] = { y: w.y, art: false }; });
    arts.forEach(function (a) { if (!rows[a.y]) rows[a.y] = { y: a.y, art: false }; rows[a.y].art = true; });
    var iv = [];
    Object.keys(rows).forEach(function (k) {
      var r = rows[k];
      iv.push({ s: r.y - 19, e: r.y + 4, add: DG });
      iv.push({ s: r.y + 4, e: r.y + 10, add: r.art ? DA : 0 });
    });
    iv.sort(function (p, q) { return p.s - q.s || p.e - q.e; });
    var mg = [];
    iv.forEach(function (it) {
      var last = mg[mg.length - 1];
      if (last && it.s < last.e) { last.e = Math.max(last.e, it.e); last.add += it.add; }
      else mg.push({ s: it.s, e: it.e, add: it.add });
    });
    mg = mg.filter(function (it) { return it.add > 0; });
    function fy(y) {
      var off = 0;
      for (var i = 0; i < mg.length; i++) {
        var it = mg[i];
        if (y <= it.s) break;
        if (y >= it.e) { off += it.add; continue; }
        off += (y - it.s) * it.add / (it.e - it.s);
        break;
      }
      return y + off;
    }
    var knots = [];
    mg.forEach(function (it) { knots.push(it.s); knots.push(it.e); });
    var bx = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    function grow(x, y) { if (x < bx.minX) bx.minX = x; if (x > bx.maxX) bx.maxX = x; if (y < bx.minY) bx.minY = y; if (y > bx.maxY) bx.maxY = y; }
    function fmt(v) { return Math.round(v * 10) / 10; }
    function path(d) {
      var toks = String(d || '').match(/[MLVH]|-?\d+(?:\.\d+)?/g) || [];
      var out = '', cmd = null, x = 0, y = 0, i = 0;
      var to = function (nx, ny) {
        var y0 = y, x0 = x;
        if (ny !== y0) {
          var lo = Math.min(y0, ny), hi = Math.max(y0, ny);
          var ks = knots.filter(function (k) { return k > lo && k < hi; });
          if (ny < y0) ks.reverse();
          ks.forEach(function (k) {
            var t = (k - y0) / (ny - y0), kx = x0 + (nx - x0) * t;
            if (nx !== x0) { out += 'L' + fmt(kx) + ',' + fmt(fy(k)); grow(kx, fy(k)); }
          });
        }
        out += 'L' + fmt(nx) + ',' + fmt(fy(ny)); grow(nx, fy(ny));
        x = nx; y = ny;
      };
      while (i < toks.length) {
        var t = toks[i];
        if (/^[MLVH]$/.test(t)) { cmd = t; i++; continue; }
        var v = parseFloat(t);
        if (cmd === 'M') { x = v; y = parseFloat(toks[i + 1]); i += 2; out += 'M' + fmt(x) + ',' + fmt(fy(y)); grow(x, fy(y)); cmd = 'L'; }
        else if (cmd === 'L') { to(v, parseFloat(toks[i + 1])); i += 2; }
        else if (cmd === 'H') { to(v, y); i++; }
        else if (cmd === 'V') { to(x, v); i++; }
        else i++;
      }
      return out;
    }
    var W = laid.words.map(function (w) {
      var ul = fy(w.y + 4), top = fy(w.y - 19);
      var o = { w: w, ul: ul, top: top, x1: w.x - PADX, x2: w.x + w.w + PADX + (w.ew || 0) };
      if (w.fw === 'prep' && w.slant) {
        /* 前置詞：下線の代わりに、入ってくる線の着く点（tyOf）から目的語の線へ下りる斜め線 */
        var sy = fy(w.y + 4 - PS);
        o.slant = [w.x - PADX, sy, w.x + w.w + PADX, ul];
        o.gkY = sy - 3; o.glossY = o.gkY - 11;
      } else {
        o.gkY = ul - 4; o.glossY = w.fw === 'prep' ? o.gkY - 11 : ul - 19;
      }
      grow(o.x1, top); grow(o.x2, ul + (w.ptc ? 7 : 0));
      return o;
    });
    var Ar = arts.map(function (a) {
      var ul = fy(a.y + 4);
      var o = { w: a, x: a.x, y: ul + 11, slant: [a.x - 7, ul, a.x - 2, ul + 9] };
      grow(a.x - 7, ul); grow(a.x + a.w, ul + 14);
      return o;
    });
    return { fy: fy, path: path, words: W, arts: Ar, bbox: bx };
  }

  global.RoleReadingLayout = {
    layoutChapter: layoutChapter,
    edgePath: edgePath,
    rkGeom: rkGeom,
    GK_S: GK_S, PREP_S: PREP_S, PREP_GK_S: PREP_GK_S, ART_S: ART_S,
    PADX: PADX,
    ROW: ROW
  };
})(window);
