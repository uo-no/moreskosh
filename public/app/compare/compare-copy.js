/**
 * compare-copy.js — FishGate の記録を原稿へ渡すコピー（キュー #686・Phase A A5 出力先ごとの整形・最小形）
 *
 * 記録タブで開いている箇所の記録（自分の訳文・自分のメモ・語カード・記録した箇所）を、箇所ごとに1まとまりの文にする。
 * 形は2つだけ：
 *   ・書式つき（Word・Pages・Google ドキュメント向け）：html（最小限の要素だけ。色・フォントの指定なし）＋ text（プレーンで読める形）
 *   ・Markdown（Notion・Obsidian 向け）：markdown（text/plain として入れる）
 * 並び（両形共通。無い項目は節ごと出さない）：箇所名（FishGate のその箇所へのリンク）→ 自分の訳文 → 自分のメモ → 語カード → 記録した節（#692：ハイライトから記録したもの）→ 記録した相互参照 → 記録した並行箇所 → PasteL の引用（#831）。
 * 記録に昇格していないハイライトは出さない（コピーは原稿へ渡すために選んだものの出口。#692）。
 * 記録した箇所は出典ごとの節に分け、並行箇所の節だけに CC BY-SA 4.0 の注記を付ける（注記の文は書き出し＝account-export.js の LINK_SECTIONS をそのまま使う）。
 *
 * ここでは並べて文字にするだけ。利用者の書いた本文は一字も変えない（改行の統一と前後の空行を落とすだけ）。語義の名前は呼び出し側が今の辞書から引いて渡す。
 * 語義を1つに決めない（候補の集合は候補のまま全部並べる）。用例は含めない。
 * 出典のページ番号は、記録の行に入っている場合だけ付ける（いまは辞書 PDF のページ番号のデータが無く、語カードの citation は null。推測で埋めない）。
 * リンクは既存の URL（箇所＝/prep/…、語ページ＝/ja/word/<Strong>/）だけ。語義ごとのアンカーは語ページに無いので付けない。
 * DOM にもネットワークにも触れない（Node からも呼べる）。クリップボードへの書き込みは compare-page.js が行う。
 *
 * #689：本文の面の「自分の訳文」レーン（この端末だけに保存）のうち、本人が「自分の訳としてコピーに入れる」に印を付けた訳名の分を、
 * input.mine で受け取り、「自分の訳文」の節の、アカウントにある訳文の後ろに並べる。印の無い訳名はここへ渡されない（判別は本人の印だけ。推し量らない）。
 * 訳名が既定の「自分の訳文」以外なら、節範囲の後に訳名を括弧で添える（例「1–2節（私訳）」）。本文は1節＝1行で「節番号 本文」（合節は「2–3 本文」）。
 */
(function (root) {
  'use strict';

  /* 辞書の版（ntsja-book・/pdf 冊子と同じ表記） */
  const NTSJA_EDITION = '2026年版';

  function linkSections() {
    const AE = root.AccountExport;   /* 書き出しの部品（/prep では compare-copy.js より先に読み込む） */
    return (AE && AE.LINK_SECTIONS) || [];
  }

  const htmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  /* Markdown のリンクの表示文字で崩れる記号だけを逃がす（利用者の本文には使わない） */
  const mdLinkText = (s) => String(s).replace(/([\\[\]])/g, '\\$1');
  const verseText = (x) => {
    const a = Number(x.verse), b = Number(x.verse_end || x.verse);
    return (b > a ? `${a}–${b}節` : `${a}節`) + (x.mineLabel ? `（${x.mineLabel}）` : '');
  };
  /* #689：レーンの既定の訳名（compare-page.js の MINE_DEFAULT_LABEL・MINE_NEW_LABEL と同じ）。この訳名には括弧の訳名を添えない */
  const MINE_DEFAULT_LABELS = ['自分の訳文', '手元の訳'];   /* #867：新しい初期値の「手元の訳」も添えない */
  /* #689：印のある訳名1つ → 「自分の訳文」の節の1行（記録の行と同じ形 { verse, verse_end, body }）。範囲の節が1つも無ければ null */
  function mineRow(m) {
    const lines = (m && Array.isArray(m.verses) ? m.verses : [])
      .filter((x) => x && Number.isInteger(Number(x.v)) && typeof x.text === 'string' && x.text.trim() !== '');
    if (!lines.length) return null;
    const first = Number(lines[0].v);
    const last = Math.max(...lines.map((x) => Number(x.end || x.v)));
    const label = typeof m.label === 'string' ? m.label : '';
    return {
      kind: 'translation',
      verse: first,
      verse_end: last,
      mineLabel: label && !MINE_DEFAULT_LABELS.includes(label) ? label : '',
      body: lines.map((x) => `${x.v}${Number(x.end) > Number(x.v) ? `–${x.end}` : ''} ${x.text}`).join('\n'),
    };
  }
  const bodyLines = (s) => String(s).replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '').split('\n');

  /* 出典の表記：「NTSJA（2026年版）」、記録の行にページ番号があれば「NTSJA（2026年版）p.12」 */
  function sourceText(citation) {
    const m = /p\.\s*(\d+)/.exec(String(citation || ''));
    return `NTSJA（${NTSJA_EDITION}）${m ? `p.${m[1]}` : ''}`;
  }

  /*
   * 組み立て。input：
   *   place：{ label: 「ルカの福音書 1:1–2」, url: 箇所の絶対 URL }
   *   items：記録の行（CompareData.collectedForRange の結果）
   *   origin：語ページの URL に付けるオリジン（例 https://moreskosh.com）
   *   senseLabel(strong, id)：語義の名前（今の辞書から。無ければ ''）
   *   linkLabel(citation)：記録した箇所の表示名（「マルコの福音書 15:47」）
   *   mine（#689・省略可）：印のある訳名の分 [{ label: 訳名, verses: [{ v: 節, end: 合節の終わり（無ければ省略）, text: 本文 }] }]（範囲の節だけ・節の順）
   * 戻り値：{ label, html, text, markdown }。コピーできる中身が無ければ null（空のコピーを成功にしない）。
   */
  function build(input) {
    const items = (input && input.items) || [];
    const place = (input && input.place) || {};
    const origin = String((input && input.origin) || '');
    const senseLabel = (input && input.senseLabel) || (() => '');
    const linkLabel = (input && input.linkLabel) || ((c) => String(c));
    const hasBody = (x) => typeof x.body === 'string' && x.body.trim() !== '';
    const mine = ((input && Array.isArray(input.mine)) ? input.mine : []).map(mineRow).filter(Boolean);
    const notes = [['translation', '手元の訳'], ['memo', '自分のメモ']]
      .map(([kind, title]) => ({ title, rows: items.filter((x) => x.kind === kind && hasBody(x)).concat(kind === 'translation' ? mine : []) }))
      .filter((g) => g.rows.length);
    const cards = items.filter((x) => x.kind === 'word_card' && x.lemma);
    /* #692：ハイライトから記録した節（箇所だけ。本文は持たない） */
    const passages = items.filter((x) => x.kind === 'passage');
    const links = linkSections()
      .map((sec) => ({ title: sec.title, notice: sec.notice, rows: items.filter((x) => x.kind === sec.kind && typeof x.citation === 'string' && x.citation) }))
      .filter((sec) => sec.rows.length);
    /* #831：PasteL の引用。本文は翻訳状態・出典つきのまま。訳文が CC BY-SA なので注記つきの別の節にする */
    const quotes = items.filter((x) => x.kind === 'pastel' && hasBody(x));
    const quoteNotice = (root.AccountExport && root.AccountExport.PASTEL_NOTICE) || '';
    if (!notes.length && !cards.length && !passages.length && !links.length && !quotes.length) return null;

    /* 語カード1件 → { head（見出し語・Strong・語義）, source, url } */
    const cardParts = (x) => {
      const ids = x.sense_no == null || x.sense_no === '' ? [] : String(x.sense_no).split('|');
      const cand = ids.length > 1;
      const senses = ids.map((id) => { const l = senseLabel(x.strong, id); return `語義 ${id}${cand ? '（候補）' : ''}${l ? `「${l}」` : ''}`; });
      return {
        verse: verseText(x),
        lemma: x.lemma,
        strong: x.strong || '',
        senses: senses.join('／'),
        source: ids.length ? sourceText(x.citation) : '',
        memo: hasBody(x) ? bodyLines(x.body) : [],   /* #876：語に付けたメモ（語カードの下に出す） */
        url: x.strong ? `${origin}/ja/word/${encodeURIComponent(x.strong)}/` : '',
      };
    };

    /* #921：「調べる」の用例の記録には条件と語を添え、それに付けたメモには、どの用例のメモかを添える */
    const AE = root.AccountExport;
    const linkNote = (x) => (AE ? AE.lookupNote(x) : '');
    const noteHead = (x) => { const u = AE && AE.lookupOfMemo(items, x); return `${verseText(x)}${u ? `（用例 ${linkLabel(u.citation)}）` : ''}`; };

    /* ── HTML（見出し・段落・箇条書き・リンク・強調だけ） ── */
    const H = [];
    H.push(`<h2>${place.url ? `<a href="${htmlEsc(place.url)}">${htmlEsc(place.label)}</a>` : htmlEsc(place.label)}</h2>`);
    for (const g of notes) {
      H.push(`<h3>${htmlEsc(g.title)}</h3>`);
      for (const x of g.rows) H.push(`<p><strong>${htmlEsc(noteHead(x))}</strong></p>`, `<p>${bodyLines(x.body).map(htmlEsc).join('<br>')}</p>`);
    }
    if (cards.length) {
      H.push('<h3>語カード</h3>', '<ul>');
      for (const x of cards) {
        const c = cardParts(x);
        const src = c.source ? `出典：${c.url ? `<a href="${htmlEsc(c.url)}">${htmlEsc(c.source)}</a>` : htmlEsc(c.source)}` : (c.url ? `<a href="${htmlEsc(c.url)}">語ページ</a>` : '');
        H.push(`<li>${htmlEsc(c.verse)} <strong>${htmlEsc(c.lemma)}</strong>${c.strong ? `（${htmlEsc(c.strong)}）` : ''}${c.senses ? ` ${htmlEsc(c.senses)}` : ''}${src ? ` — ${src}` : ''}${c.memo.length ? `<br>メモ：${c.memo.map(htmlEsc).join('<br>')}` : ''}</li>`);
      }
      H.push('</ul>');
    }
    if (passages.length) {
      H.push('<h3>記録した節</h3>', '<ul>');
      for (const x of passages) H.push(`<li>${htmlEsc(verseText(x))}</li>`);
      H.push('</ul>');
    }
    for (const sec of links) {
      H.push(`<h3>${htmlEsc(sec.title)}</h3>`, ...sec.notice.map((n) => `<p>${htmlEsc(n)}</p>`), '<ul>');
      for (const x of sec.rows) H.push(`<li>${htmlEsc(verseText(x))} → ${htmlEsc(linkLabel(x.citation) + linkNote(x))}</li>`);
      H.push('</ul>');
    }
    if (quotes.length) {
      H.push('<h3>PasteL の引用</h3>', `<p>${htmlEsc(quoteNotice)}</p>`);
      for (const x of quotes) H.push(`<p><strong>${htmlEsc(verseText(x))}</strong></p>`, `<p>${bodyLines(x.body).map(htmlEsc).join('<br>')}</p>`);
    }

    /* ── プレーン（書式を受け取れない貼り先用） ── */
    const T = [place.label];
    if (place.url) T.push(place.url);
    for (const g of notes) {
      T.push('', `【${g.title}】`);
      for (const x of g.rows) T.push(`${noteHead(x)}：`, ...bodyLines(x.body));
    }
    if (cards.length) {
      T.push('', '【語カード】');
      for (const x of cards) {
        const c = cardParts(x);
        T.push(`・${c.verse} ${c.lemma}${c.strong ? `（${c.strong}）` : ''}${c.senses ? ` ${c.senses}` : ''}${c.source ? ` — 出典：${c.source}` : ''}${c.url ? ` ${c.url}` : ''}`, ...c.memo.map((l, i) => `　${i ? '　　　' : 'メモ：'}${l}`));
      }
    }
    if (passages.length) {
      T.push('', '【記録した節】');
      for (const x of passages) T.push(`・${verseText(x)}`);
    }
    for (const sec of links) {
      T.push('', `【${sec.title}】`, ...sec.notice);
      for (const x of sec.rows) T.push(`・${verseText(x)} → ${linkLabel(x.citation)}${linkNote(x)}`);
    }
    if (quotes.length) {
      T.push('', '【PasteL の引用】', quoteNotice);
      for (const x of quotes) T.push(`${verseText(x)}：`, ...bodyLines(x.body));
    }

    /* ── Markdown ── */
    const M = [place.url ? `## [${mdLinkText(place.label)}](${place.url})` : `## ${place.label}`];
    for (const g of notes) {
      M.push('', `### ${g.title}`);
      for (const x of g.rows) M.push('', `**${noteHead(x)}**`, '', ...bodyLines(x.body));
    }
    if (cards.length) {
      M.push('', '### 語カード', '');
      for (const x of cards) {
        const c = cardParts(x);
        const src = c.source ? `出典：${c.url ? `[${mdLinkText(c.source)}](${c.url})` : c.source}` : (c.url ? `[語ページ](${c.url})` : '');
        M.push(`- ${c.verse} **${c.lemma}**${c.strong ? `（${c.strong}）` : ''}${c.senses ? ` ${c.senses}` : ''}${src ? ` — ${src}` : ''}`, ...c.memo.map((l, i) => (i ? (l ? `    ${l}` : '') : `  - メモ：${l}`)));
      }
    }
    if (passages.length) {
      M.push('', '### 記録した節', '');
      for (const x of passages) M.push(`- ${verseText(x)}`);
    }
    for (const sec of links) {
      M.push('', `### ${sec.title}`, '');
      for (const n of sec.notice) M.push(n, '');
      for (const x of sec.rows) M.push(`- ${verseText(x)} → ${linkLabel(x.citation)}${linkNote(x)}`);
    }
    if (quotes.length) {
      M.push('', '### PasteL の引用', '', quoteNotice);
      for (const x of quotes) M.push('', `**${verseText(x)}**`, '', ...bodyLines(x.body));
    }

    return { label: place.label, html: H.join(''), text: T.join('\n') + '\n', markdown: M.join('\n') + '\n' };
  }

  const api = { build, sourceText, NTSJA_EDITION };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CompareCopy = api;
})(typeof window !== 'undefined' ? window : globalThis);
