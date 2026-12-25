/* role-reading-adapter.js
 * 「語の役割で読む」アダプタ: SR JSON（構文木）を、role-reading-layout が
 * 消費するシム木へ変換する。写像は作業スペースのエディタが Lowfat XML から
 * 読む属性（class/role/rule/type、rk-* 手動オフセット）と等価になるよう作る。
 *
 * - type: clause→wg[class=cl], phrase.np→wg[class=np], phrase.pp→pp,
 *   phrase.adjp→adjp, phrase.vp→vp, group→wg[type=group], token→w
 * - construction.sourceRule → wg の rule 属性
 * - function.canonical → role 属性。wg と token（語）の両方に写す（#669。
 *   Lowfat では w にも role があり、エディタはそれを読む。以前は wg だけを
 *   写していたため、語に付いた述語・主語・目的語などが図に届いていなかった）。
 *   写像は SR の build（scripts/build-sr.cjs の ROLE_FN）の逆で、Lowfat の
 *   生の role 値に戻す：SUBJECT=s, PREDICATE=v, COPULA=vc, OBJECT=o,
 *   OBJECT2=o2, INDIRECT_OBJECT=io, COMPLEMENT=p, ADVERBIAL=adv, AUX=aux。
 *   配置側の SLOT は s/v/vc/o/o2/p だけなので、adv/io/aux は従来どおり
 *   修飾として扱われる（エディタと同じ）。
 *   UNRESOLVED（SR の R-4：Lowfat の role が既知の値でないもの）は role を
 *   付けず、role-status="unresolved" の印だけを残す（未判定を埋めない）。
 * - construction.canonical → construction 属性（APPOSITION, NOMINALIZED_CLAUSE,
 *   GENITIVE_MOD 等。配置側が同格・名詞化節などの形を描き分けるための情報）。
 * - flags → flags 属性（空白区切り）：APPOSITION(junction)=apposition,
 *   NOMINALIZED(clauseType)=nominalized, PREDICATION=verbless=verbless,
 *   PREDICATION=elided=elided。
 * - token の class は morph_raw の接頭辞から（N=noun, V=verb, A=adj, T=det,
 *   PREP=prep, CONJ=conj, ADV=adv, P/D/R=pron。#669 で写像漏れを埋めた：
 *   PRT=adv, COND=conj, X/I/F/C/K/Q=pron, S=adj, HEB=ptcl, INJ=ptcl,
 *   ARAM=noun。いずれも Lowfat の w@class で同じ接頭辞の語に最も多い値）
 * - rk-* オフセット（rk-offsets/{BOOK}.json）: 語は xml:id、wg は配下
 *   トークンの範囲キー「先頭ID…末尾ID」で引く。
 */
(function (global) {
  'use strict';

  var ROLE_MAP = {
    SUBJECT: 's', PREDICATE: 'v', COPULA: 'vc',
    OBJECT: 'o', OBJECT2: 'o2', INDIRECT_OBJECT: 'io', COMPLEMENT: 'p',
    ADVERBIAL: 'adv', AUX: 'aux'
  };
  var FLAG_MAP = {
    'APPOSITION(junction)': 'apposition',
    'NOMINALIZED(clauseType)': 'nominalized',
    'PREDICATION=verbless': 'verbless',
    'PREDICATION=elided': 'elided'
  };
  var MORPH_CLASS = {
    N: 'noun', V: 'verb', A: 'adj', T: 'det', PREP: 'prep',
    CONJ: 'conj', ADV: 'adv', P: 'pron', D: 'pron', R: 'pron',
    PRT: 'adv', COND: 'conj',
    X: 'pron', I: 'pron', F: 'pron', C: 'pron', K: 'pron', Q: 'pron',
    S: 'adj', HEB: 'ptcl', INJ: 'ptcl', ARAM: 'noun'
  };

  function morphClass(morphRaw) {
    if (!morphRaw) return '';
    var prefix = String(morphRaw).split('-')[0];
    return MORPH_CLASS[prefix] || '';
  }

  /* 機能・構文種別・フラグを属性に写す（wg・語の共通）。 */
  function applyStructure(shim, node) {
    var fn = node.function && node.function.canonical;
    if (fn && ROLE_MAP[fn]) shim.attrs['role'] = ROLE_MAP[fn];
    else if (fn === 'UNRESOLVED') shim.attrs['role-status'] = 'unresolved';
    var cons = node.construction && node.construction.canonical;
    if (cons) shim.attrs['construction'] = cons;
    var flags = node.flags;
    if (flags && flags.length) {
      var out = [];
      for (var i = 0; i < flags.length; i++) {
        var f = FLAG_MAP[flags[i]] || String(flags[i]).toLowerCase().replace(/[^a-z0-9]+/g, '-');
        if (f && out.indexOf(f) === -1) out.push(f);
      }
      if (out.length) shim.attrs['flags'] = out.join(' ');
    }
  }

  /* SR ノード → シム木。parent を設定し、トークンメタを tokenMeta に集める。 */
  function buildShim(node, parent, tokenMeta, jaByRef) {
    if (!node || typeof node !== 'object') return null;
    if (node.type === 'token') {
      var ev = node.evidence || {};
      var id = ev.nodeId || '';
      /* 表示テキスト: bible_data の japanese（語順で読む／文の構造で読むと同じ語義）を
         優先し、無い語だけ原文を表示する。tokenMeta.text は原文のまま（パネル見出し用）。 */
      /* ラベルマップにエントリがあるのに '' の場合は「意図的な非表示」
         (サイドカーのセグメント継続トークン)。無い語だけ原文に落とす。 */
      var hasLabel = !!(jaByRef && ev.ref && jaByRef.has(ev.ref));
      var ja = hasLabel ? jaByRef.get(ev.ref) : null;
      var shimW = {
        tag: 'w', attrs: {}, children: [], parent: parent,
        text: hasLabel ? (ja || '') : (node.text || ''), id: id
      };
      if (id) shimW.attrs['xml:id'] = id;
      /* #670：原語をグロスの下に小さく常時併記する（句読点は図では外す）。
         節の最初の語には節番号（vn）、分詞（形態の法が P）には ptc の印を付ける。 */
      var gk = String(node.text || '').replace(/[,.;·:\u0387\u037E⸀-⸏]+/g, '').trim();
      if (gk) shimW.attrs['gk'] = gk;
      var rm = /:(\d+)!(\d+)$/.exec(ev.ref || '');
      if (rm && rm[2] === '1') shimW.attrs['vn'] = rm[1];
      var rawMorph = global.NtCorrections ? global.NtCorrections.morph(id, ev.morph_raw) : ev.morph_raw;   /* #827 */
      if (/^V-[^-]*P(-|$)/.test(rawMorph || '')) shimW.attrs['ptc'] = '1';
      var mc = morphClass(rawMorph);
      if (mc) shimW.attrs['class'] = mc;
      applyStructure(shimW, node);
      tokenMeta.set(id, {
        id: id, text: node.text || '', ref: ev.ref || '',
        rawMorph: rawMorph || ''
      });
      return shimW;
    }
    var shim = { tag: 'wg', attrs: {}, children: [], parent: parent, text: '', id: '' };
    if (node.type === 'clause') shim.attrs['class'] = 'cl';
    else if (node.type === 'group') shim.attrs['type'] = 'group';
    else if (typeof node.type === 'string' && node.type.indexOf('phrase.') === 0) {
      shim.attrs['class'] = node.type.slice('phrase.'.length);
    }
    var rule = node.construction && node.construction.sourceRule;
    if (rule) shim.attrs['rule'] = rule;
    applyStructure(shim, node);
    var children = node.children || [];
    for (var i = 0; i < children.length; i++) {
      var c = buildShim(children[i], shim, tokenMeta, jaByRef);
      if (c) shim.children.push(c);
    }
    return shim;
  }

  /* wg の配下トークン範囲キー（先頭ID…末尾ID） */
  function tokenRangeKey(shim) {
    var first = null, last = null;
    (function walk(n) {
      if (n.tag === 'w' && n.id) { if (!first) first = n.id; last = n.id; }
      for (var i = 0; i < (n.children || []).length; i++) walk(n.children[i]);
    })(shim);
    return first ? (first + '…' + last) : null;
  }

  /* オフセット JSON を シム木へ適用する（語: rk-x/rk-y、wg: rk-dx/rk-dy） */
  function applyOffsets(shim, offsets) {
    if (!offsets) return;
    (function walk(n) {
      if (n.tag === 'w') {
        var o = offsets.words && offsets.words[n.id];
        if (o) {
          if (o.x != null && o.y != null) { n.attrs['rk-x'] = String(o.x); n.attrs['rk-y'] = String(o.y); }
          if (o.w != null) n.attrs['rk-w'] = String(o.w);
        }
      } else {
        var key = tokenRangeKey(n);
        var g = key && offsets.groups && offsets.groups[key];
        if (g) {
          if (g.dx != null) n.attrs['rk-dx'] = String(g.dx);
          if (g.dy != null) n.attrs['rk-dy'] = String(g.dy);
        }
      }
      for (var i = 0; i < (n.children || []).length; i++) walk(n.children[i]);
    })(shim);
  }

  /* SR 章データ → { sentences: [{ref, root, tokenMeta}] } */
  function buildChapter(srData, offsets, jaByRef) {
    var out = [];
    var sentences = (srData && srData.sentences) || [];
    for (var i = 0; i < sentences.length; i++) {
      var tokenMeta = new Map();
      var rootShim = buildShim(sentences[i].root, null, tokenMeta, jaByRef);
      if (!rootShim) continue;
      var sentenceShim = { tag: 'sentence', attrs: {}, children: [rootShim], parent: null, text: '', id: '' };
      rootShim.parent = sentenceShim;
      applyOffsets(sentenceShim, offsets);
      out.push({ ref: sentences[i].ref || '', root: sentenceShim, tokenMeta: tokenMeta });
    }
    return { sentences: out };
  }

  global.RoleReadingAdapter = { buildChapter: buildChapter, ROLE_MAP: ROLE_MAP, MORPH_CLASS: MORPH_CLASS };
})(window);
