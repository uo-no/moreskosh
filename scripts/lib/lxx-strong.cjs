/**
 * lxx-strong.cjs — 新約の原文から「見出し語・語形 → Strong 番号」を引く（#819・#832）
 * fill-lxx-strong.cjs（書き込み）と audit-lxx-strong.cjs（実測）が同じ規則を使うための共通部品。
 */
'use strict';
const nfc = (s) => String(s || '').normalize('NFC');
const num = (s) => String(s || '').replace(/^G/, '');
const inc = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
const sub = (m, k) => { if (!m.has(k)) m.set(k, new Map()); return m.get(k); };
/* 語形の鍵：アクセントだけを外す（気息・ι下書き・分音記号は残す。ἦς と ᾖς を混ぜない） */
const form = (s) => String(s || '').normalize('NFD').replace(/[\u0300\u0301\u0342]/g, '').normalize('NFC').replace(/[^\p{L}\p{M}]/gu, '').toLowerCase().replace(/ς/g, 'σ');

/* 対応表。同じ見出し語が文字コード違い（U+1F7D と U+03CE など）で2つあるときは、七十人訳が使う NFC の鍵を採る */
function loadDict(raw) {
  const e = Object.entries(raw);
  return new Map([...e.filter(([k]) => k !== nfc(k)), ...e.filter(([k]) => k === nfc(k))].map(([k, v]) => [nfc(k), v]));
}

/* tokens：新約の語（lemma・text・strong）。返り値の numberFor が番号を引く */
function ntNumbers(tokens) {
  const ntNum = new Map(), ntForm = new Map();   /* 見出し語 → 番号 → 語数、見出し語 → 語形 → 番号 → 語数 */
  for (const t of tokens) { const l = nfc(t.lemma), s = num(t.strong); inc(sub(ntNum, l), s); inc(sub(sub(ntForm, l), form(t.text)), s); }
  /* 見出し語（新約）と語形から番号を引く。1つに決まらなければ null */
  function numberFor(l, text) {
    const m = ntNum.get(l); if (!m) return null;
    if (m.size === 1) return { s: [...m.keys()][0], how: '1語1番号' };
    const f = ntForm.get(l).get(form(text)); if (!f) return null;
    const [[s, n]] = [...f].sort((a, b) => b[1] - a[1]); const all = [...f.values()].reduce((a, b) => a + b, 0);
    /* 新約で番号が1つだけの語形。例外が5%以下（8語以上）の語形は「ほぼ」として別に数える */
    return f.size === 1 ? { s, how: '語形' } : n / all >= 0.95 && all >= 8 ? { s, how: 'ほぼ' } : null;
  }
  return { ntNum, ntForm, numberFor };
}
module.exports = { nfc, num, inc, sub, form, loadDict, ntNumbers };
