/**
 * search-extract.js — 検索画面（search-tool.html）のヒット集合を、/pdf が読むための取り出し口（キュー #438）
 *
 * /pdf は検索 URL を同じオリジンの隠し iframe で検索画面そのものに開かせ、検索が確定した後にこのスクリプトを
 * iframe の文書へ <script src> で差し込む。検索画面のトップレベルの let/const（_allMergedResults など）は window の
 * プロパティにならないので、同じ文書の古典スクリプトとして読み込んで参照する（CSP で eval は使えない）。
 * 検索の実装は写し直さない：scripts/search-hits-harness.cjs（#418／#419）と同じ内部状態を同じ手順で読む。
 *
 * 公開する関数：window.__pdfSearchExtract() → { ready:false } または { ready:true, … }
 *   通常の検索（形態／関係タブ）：_allMergedResults（globalIdx → {tok, hitTypes}）
 *   逆引きタブ：_revCands（[{strong, sense}]）
 *   統語の構文タイプ（?syntax_id=）：_synFiltered（現行パネルの既定フィルタ＝確信度 30% 以上・全書物）
 *   活用形の候補が複数（選択画面）：formChoices と候補の見出し語
 *   ?lemma_tab=（結果を1つの lemma に絞る表示タブ）：その lemma のヒットだけにする（#419 の付随パラメータの決定）
 * ヒットは NT と LXX の両方を含むので、corpusId で分けて返す（冊子は新約のみ）。
 */
/* global _synFiltered, _synAllHits, _synConfMin, _synIncludeStub, isSearching, _lastQuery, _genreTab, _formResolveCur,
   _revCands, _morphSel, _morphNeg, _coocExcl, _allMergedResults, resolveIndices, ALL_TOKENS, currentDist,
   _lemmaTab, _lemmaTabsVisible, _resolveFormToLemma, MORPH_POS, MORPH_CASE, MORPH_NUM, MORPH_GEN, MORPH_TENSE, MORPH_VOICE, MORPH_MOOD */
(function () {
  'use strict';
  window.__pdfSearchExtract = function () {
    var isSyn = /[?&]syntax_id=/.test(location.search);
    var ready = false;
    try {
      if (isSyn) {
        var lab = document.getElementById('syn-label');
        ready = Array.isArray(_synFiltered) && _synAllHits !== undefined && !!lab && !/読み込み中/.test(lab.textContent);
      } else {
        ready = !isSearching && typeof _lastQuery === 'string' && _lastQuery.length > 0;
      }
    } catch (_) { ready = false; }
    if (!ready) return { ready: false };

    var out = { ready: true, finalUrl: location.pathname + location.search, query: typeof _lastQuery === 'string' ? _lastQuery : null };
    if (isSyn) {
      out.kind = 'syntax';
      out.syn = { all: _synAllHits.length, filtered: _synFiltered.length, confMin: _synConfMin, includeStub: _synIncludeStub, label: (document.getElementById('syn-label') || {}).textContent || '' };
      out.nt = _synFiltered.map(function (h) { return { gi: Number(h.globalIdx), lemma: h.lemma, text: h.word }; });
      out.lxxCount = 0;
      return out;
    }
    out.kind = 'search';
    out.genreTab = _genreTab;
    out.formResolve = _formResolveCur ? { form: _formResolveCur.form, lemma: _formResolveCur.lemma, n: _formResolveCur.n } : null;
    out.formChoices = !!document.getElementById('form-resolve-choices');
    if (out.formChoices) {
      try {
        var fr = _resolveFormToLemma(_lastQuery);
        out.formCands = fr && fr.cands ? fr.cands.map(function (c) { return { lemma: c.lemma, n: c.n }; }) : [];
      } catch (_) { out.formCands = []; }
    }
    out.rev = _revCands ? _revCands.map(function (c) { return { strong: c.strong, sense: String(c.sense) }; }) : null;
    /* 形態の絞り込み：軸ごとの値（コード）と表示名、否定 */
    var DEFS = { pos: MORPH_POS, case: MORPH_CASE, num: MORPH_NUM, gen: MORPH_GEN, tense: MORPH_TENSE, voice: MORPH_VOICE, mood: MORPH_MOOD };
    out.morph = [];
    Object.keys(_morphSel).forEach(function (k) {
      var vals = Array.from(_morphSel[k]);
      if (!vals.length) return;
      var def = DEFS[k] || [];
      out.morph.push({ axis: k, neg: !!_morphNeg[k], values: vals.map(function (c) { var d = def.find(function (x) { return x.code === c; }); return { code: c, jp: d ? d.jp : c }; }) });
    });
    out.excl = _coocExcl.map(function (e) { return { lemma: e.lemma, word: e.word }; });
    var lemmaTab = null;
    try { lemmaTab = _lemmaTab && _lemmaTabsVisible() ? _lemmaTab : null; } catch (_) { lemmaTab = null; }
    out.lemmaTab = lemmaTab;
    out.nt = []; out.lxxCount = 0;
    (_allMergedResults || new Map()).forEach(function (e, gi) {
      var t = e.tok;
      if (!t) return;
      if (lemmaTab && (t.lemma || t.text || '?') !== lemmaTab) return;
      if (t.corpusId === 'LXX') { out.lxxCount++; return; }
      out.nt.push({ gi: Number(gi), text: t.text, lemma: t.lemma, strong: t.strong, hitTypes: Array.from(e.hitTypes) });
    });
    out.nt.sort(function (a, b) { return a.gi - b.gi; });
    /* 関係タブ（近接）：語1 のヒット（prox）の窓（前後 currentDist 語）の中にある語2 のトークン（#419） */
    var words = String(out.query || '').trim().split(/\s+/).filter(Boolean);
    var prox = [];
    (_allMergedResults || new Map()).forEach(function (e, gi) { if (e.hitTypes.has('prox') && e.proxHit) prox.push([gi, e]); });
    if (words.length >= 2 && prox.length) {
      var w2Set = resolveIndices(ALL_TOKENS, words[1]);
      var w2 = new Set();
      prox.forEach(function (p) {
        for (var j = p[1].proxHit.start; j <= p[1].proxHit.end; j++) if (j !== Number(p[0]) && w2Set.has(j) && ALL_TOKENS[j] && ALL_TOKENS[j].corpusId !== 'LXX') w2.add(j);
      });
      out.rel = { dist: currentDist, word1: words[0], word2: words[1], w2Gis: Array.from(w2).sort(function (a, b) { return a - b; }) };
    }
    return out;
  };
})();
