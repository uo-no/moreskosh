/**
 * account-export.js — 書き出しの「読み返せる形」（キュー #592）：箇所ごとに自分のメモと自分の訳文を並べた Markdown
 *
 * 入力は Account.exportData() の結果（JSON の控えと同じもの）。ここでは並べ替えて文字にするだけで、
 * 利用者の書いた本文は一字も変えない（足さない・整えない）。語カード・見たもの・設定・PDF の生成履歴は JSON の控えにだけ入る。
 * 書名は app/state/book-data.js（SB_BOOKS）。無ければ書名コードのまま。DOM には触れない（Node からも呼べる）。
 */
(function (root) {
  'use strict';

  function bookTable() {
    const B = root.SB_BOOKS || (typeof SB_BOOKS !== 'undefined' ? SB_BOOKS : null);  // eslint-disable-line no-undef
    const order = {}; const name = {};
    if (B) [...B.ot, ...B.nt].forEach((b, i) => { order[b.key] = i; name[b.key] = b.name; });
    return { order, name };
  }

  /* 日本時間の「2026-12-09 12:34」 */
  function stamp(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const p = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
    const g = (t) => (p.find((x) => x.type === t) || {}).value || '';
    return `${g('year')}-${g('month')}-${g('day')} ${g('hour')}:${g('minute')}`;
  }

  const KIND_LABEL = { translation: '自分の訳文', memo: '自分のメモ' };

  function toMarkdown(data) {
    const { order, name } = bookTable();
    const items = ((data && data.collected) || []).filter((r) => (r.kind === 'memo' || r.kind === 'translation') && typeof r.body === 'string');
    const placeKey = (r) => `${r.book}|${r.chapter}|${r.verse}|${r.verse_end || ''}`;
    const groups = new Map();
    for (const r of items) {
      const k = placeKey(r);
      if (!groups.has(k)) groups.set(k, { book: r.book, chapter: r.chapter, verse: r.verse, verse_end: r.verse_end || null, rows: [] });
      groups.get(k).rows.push(r);
    }
    const ord = (b) => (b in order ? order[b] : 1e6);
    const places = [...groups.values()].sort((a, b) => ord(a.book) - ord(b.book) || String(a.book).localeCompare(String(b.book)) || a.chapter - b.chapter || a.verse - b.verse || (a.verse_end || a.verse) - (b.verse_end || b.verse));

    const out = [];
    out.push('# moreskosh 書き出し：自分のメモと自分の訳文', '');
    out.push(`書き出した日時：${stamp(data && data.exported_at)}`);
    if (data && data.account && data.account.email) out.push(`アカウント：${data.account.email}`);
    out.push('', '箇所ごとに、自分のメモと自分の訳文を並べたものです。聖書本文は含みません。語カード・見たもの・設定・PDF の生成履歴は、同時に書き出せる JSON（機械用の控え）に入っています。', '');
    if (!places.length) {
      out.push('自分のメモ・自分の訳文は、まだありません。', '');
      return out.join('\n');
    }
    for (const g of places) {
      const ref = `${name[g.book] || g.book} ${g.chapter}:${g.verse}${g.verse_end && g.verse_end !== g.verse ? '–' + g.verse_end : ''}`;
      out.push(`## ${ref}`, '');
      for (const kind of ['translation', 'memo']) {
        const rows = g.rows.filter((r) => r.kind === kind).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
        for (const r of rows) {
          const when = stamp(r.updated_at || r.created_at);
          out.push(`### ${KIND_LABEL[kind]}${when ? `（${when}）` : ''}`, '');
          out.push(r.body.replace(/\r\n?/g, '\n').replace(/\n+$/, ''), '');
        }
      }
    }
    return out.join('\n');
  }

  const api = { toMarkdown };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AccountExport = api;
})(typeof window !== 'undefined' ? window : globalThis);
