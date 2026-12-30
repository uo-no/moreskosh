/**
 * account-export.js — 書き出しの「読み返せる形」（キュー #592 → #601）：箇所ごとに自分のメモと自分の訳文を並べたもの
 *
 * 形は2つ（#601。利用者向けの .md は廃止）：
 *   toText(data) → .txt の文字列（記号の書き方を使わない、そのまま読めるプレーンテキスト。改行は CRLF＝Windows のメモ帳でもそのまま）
 *   toDocx(data) → .docx の中身（Uint8Array）。Word でそのまま開け、見出し（表題・箇所・訳文/メモ）が Word の見出しスタイルになる
 * 両方とも同じ組み立て（buildDoc）から作るので、中身（箇所の並び・メモと訳文）は必ず一致する。
 *
 * 入力は Account.exportData() の結果（「全部の控え」＝JSON と同じもの）。ここでは並べ替えて文字にするだけで、
 * 利用者の書いた本文は一字も変えない（足さない・整えない。改行の統一だけ）。語カード・見たもの・設定・PDF の生成履歴・
 * 学生の申告は JSON の控えにだけ入る。書名は app/state/book-data.js（SB_BOOKS）。無ければ書名コードのまま。
 * DOM には触れない（Node からも呼べる）。.docx は外部ライブラリを使わず、無圧縮の ZIP と最小限の WordprocessingML で作る。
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

  const KIND_LABEL = { translation: '手元の訳', memo: '自分のメモ', word_card: '語のメモ' };
  /* #876：語カードは、メモを付けたものだけ（どの語のメモかを添える）。メモの無い語カードは従来どおり「全部の控え」だけ */
  const isNote = (r) => typeof r.body === 'string' && (r.kind === 'memo' || r.kind === 'translation' || (r.kind === 'word_card' && r.body.trim() !== ''));
  const labelOf = (r) => KIND_LABEL[r.kind] + (r.kind === 'word_card' ? `：${r.lemma}${r.strong ? `・${r.strong}` : ''}` : '');

  /* #685：FishGate で記録した箇所（並行箇所・相互参照）。メモ・訳文の後ろに、出典ごとの節に分けて置く。
     並行箇所は UBS Parallel Passage Database（CC BY-SA 4.0）に基づく箇所の組み合わせなので、別の節に分け、その節だけに CC BY-SA の注記を付ける
     （BY-SA が他の部分に及ばないようにする）。どちらも記録が無ければ節ごと出さない（従来の書き出しと同じ中身）。 */
  const LINK_SECTIONS = [
    {
      kind: 'xref',
      title: '記録した相互参照',
      notice: ['出典：OpenBible.info（https://www.openbible.info/labs/cross-references/）、CC BY 4.0（https://creativecommons.org/licenses/by/4.0/）。箇所の組み合わせだけを書き出しています。聖書本文は含みません。'],
    },
    {
      kind: 'parallel',
      title: '記録した並行箇所',
      notice: [
        'この節の箇所の組み合わせは、UBS Parallel Passage Database（© 2023 United Bible Societies）に基づき、CC BY-SA 4.0（https://creativecommons.org/licenses/by-sa/4.0/）で提供されます。出典：https://github.com/ubsicap/ubs-open-license',
        '変更：moreskosh の節番号に合わせ、利用者が記録した組み合わせだけを抜き出しています。CC BY-SA 4.0 が及ぶのはこの節だけです。',
      ],
    },
    /* #695（A3）：Greekn の検索結果と FishGate の「調べる」（#739）から記録した箇所（どちらも kind＝search）。行の形は上の2つと同じ（起点 → 行き先）。検索条件の要約は記録タブにだけ出す */
    {
      kind: 'search',
      title: '記録した検索の箇所',
      notice: ['Greekn（moreskosh の検索）の結果と、FishGate の「調べる」の結果から記録した箇所の組み合わせを書き出しています。「調べる」の分には、調べた条件と語（見出し語・Strong 番号・語義番号）を添えています。聖書本文は含みません。'],
    },
  ];
  /* #831：PasteL の引用の訳文（CC BY-SA 4.0）。ほかの部分に及ばないよう、別の節に分けて注記を付ける。FishGate のコピー（compare-copy.js）も同じ文を使う */
  const PASTEL_SOURCE = 'GLAUx（https://github.com/alekkeersmaekers/glaux）と First1KGreek（https://github.com/OpenGreekAndLatin/First1KGreek）のギリシャ語を抜き出して機械で日本語にした、未確認の下訳です。CC BY-SA 4.0（https://creativecommons.org/licenses/by-sa/4.0/）で提供されます。';
  const PASTEL_NOTICE = `この節の引用の訳文は、${PASTEL_SOURCE}CC BY-SA 4.0 が及ぶのはこの節だけです。`;
  /* #921：FishGate の「調べる」の用例の記録（形は検索の行。要約の書き出しで見分ける。CompareData.isLookupRow と同じ）と、
     それに付けたメモの結び付け（CompareData.memoTag と同じ）。アカウントの画面は CompareData を読まないので、ここに置く */
  const isLookup = (r) => r.kind === 'search' && String(r.body || '').startsWith('調べる「');
  const lookupNote = (r) => (isLookup(r) ? `　${r.body}` : '');
  const lookupOfMemo = (items, m) => (m.kind === 'memo' && m.citation ? (items || []).find((r) => isLookup(r) && r.book === m.book && Number(r.chapter) === Number(m.chapter)
    && Number(r.verse) === Number(m.verse) && m.citation === (r.strong ? `${r.citation} ${r.strong}` : r.citation)) : null) || null;
  const lines = (s) => String(s).replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  /* 貼った文（箇所・日時・出会った引用の名前と状態）→ 出会った引用の訳文（重ねない）→ FishGate に記録した引用 の3節 */
  function pastelSections(data, name, ord) {
    const out = [];
    const rows = ((data && data.pastel) || []).slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    const refOf = (r) => `${name[r.book] || r.book} ${r.verse == null ? r.chapter + '章' : `${r.chapter}:${r.verse}${r.verse_end ? '–' + r.verse_end : ''}`}`;
    const quoteName = (q) => `${q.author ? `${q.author}『${q.work}』${q.section ? ' ' + q.section : ''}` : '引用'}（${q.id}・${q.status_label || q.status}${q.grade === 'B' ? '・言及' : ''}）`;
    if (rows.length) {
      out.push({ title: 'PasteL で貼った文', notice: [], lines: rows.flatMap((r, i) => [...(i ? [''] : []), `■ ${refOf(r)}（${stamp(r.created_at)}）`, ...lines(r.body), '出会った引用：' + ((r.quotes || []).length ? '' : 'なし'), ...(r.quotes || []).map((q) => '・' + quoteName(q))]) });
      const seen = new Map();
      for (const r of rows) for (const q of r.quotes || []) if (!seen.has(q.id)) seen.set(q.id, q);
      if (seen.size) out.push({ title: 'PasteL で出会った引用', notice: [PASTEL_NOTICE], lines: [...seen.values()].flatMap((q, i) => [...(i ? [''] : []), `■ ${quoteName(q)}`, ...(q.ja ? lines(q.ja) : ['（訳文は読み込めませんでした。番号で PasteL の引用と照合できます）'])]) });
    }
    const recs = ((data && data.collected) || []).filter((r) => r.kind === 'pastel' && typeof r.body === 'string')
      .sort((a, b) => ord(a.book) - ord(b.book) || a.chapter - b.chapter || a.verse - b.verse || String(a.created_at).localeCompare(String(b.created_at)));
    if (recs.length) out.push({ title: '記録した PasteL の引用', notice: [PASTEL_NOTICE], lines: recs.flatMap((r, i) => [...(i ? [''] : []), `■ ${name[r.book] || r.book} ${r.chapter}:${r.verse}`, ...lines(r.body)]) });
    return out;
  }
  /* "MRK 15:47" → 「マルコの福音書 15:47」（範囲の「-」は「–」） */
  function linkLabel(citation, name) {
    const m = /^([1-3]?[A-Z]{2,3}) (.+)$/.exec(String(citation || ''));
    return m ? `${name[m[1]] || m[1]} ${m[2].replace(/-/g, '–')}` : String(citation || '');
  }

  /* 共通の組み立て：{ title, meta[], intro, empty, places:[{ ref, entries:[{ label, body(行の配列) }] }] } */
  function buildDoc(data) {
    const { order, name } = bookTable();
    const items = ((data && data.collected) || []).filter(isNote);
    const placeKey = (r) => `${r.book}|${r.chapter}|${r.verse}|${r.verse_end || ''}`;
    const groups = new Map();
    for (const r of items) {
      const k = placeKey(r);
      if (!groups.has(k)) groups.set(k, { book: r.book, chapter: r.chapter, verse: r.verse, verse_end: r.verse_end || null, rows: [] });
      groups.get(k).rows.push(r);
    }
    const ord = (b) => (b in order ? order[b] : 1e6);
    const sorted = [...groups.values()].sort((a, b) => ord(a.book) - ord(b.book) || String(a.book).localeCompare(String(b.book)) || a.chapter - b.chapter || a.verse - b.verse || (a.verse_end || a.verse) - (b.verse_end || b.verse));

    const meta = [`書き出した日時：${stamp(data && data.exported_at)}`];
    if (data && data.account && data.account.email) meta.push(`アカウント：${data.account.email}`);
    const places = sorted.map((g) => {
      const ref = `${name[g.book] || g.book} ${g.chapter}:${g.verse}${g.verse_end && g.verse_end !== g.verse ? '–' + g.verse_end : ''}`;
      const entries = [];
      for (const kind of ['translation', 'memo', 'word_card']) {
        const rows = g.rows.filter((r) => r.kind === kind).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
        for (const r of rows) {
          const when = stamp(r.updated_at || r.created_at), use = lookupOfMemo(data.collected, r);
          entries.push({ label: `${labelOf(r)}${use ? `（用例 ${linkLabel(use.citation, name)}）` : ''}${when ? `（${when}）` : ''}`, body: r.body.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n') });
        }
      }
      return { ref, entries };
    });
    const linkRows = ((data && data.collected) || []).filter((r) => LINK_SECTIONS.some((x) => x.kind === r.kind) && typeof r.citation === 'string');
    const links = LINK_SECTIONS.map((sec) => {
      const rows = linkRows.filter((r) => r.kind === sec.kind)
        .sort((a, b) => ord(a.book) - ord(b.book) || String(a.book).localeCompare(String(b.book)) || a.chapter - b.chapter || a.verse - b.verse || String(a.created_at).localeCompare(String(b.created_at)));
      return { title: sec.title, notice: sec.notice, lines: rows.map((r) => `${name[r.book] || r.book} ${r.chapter}:${r.verse} → ${linkLabel(r.citation, name)}${lookupNote(r)}`) };
    }).filter((sec) => sec.lines.length).concat(pastelSections(data, name, ord));
    const pasted = !!(data && data.pastel && data.pastel.length);
    return {
      title: 'moreskosh 書き出し：自分のメモと手元の訳',
      meta,
      intro: '箇所ごとに、自分のメモと手元の訳を並べたものです。聖書本文は含みません。語カード・節の記録・中心命題・アウトラインと書き出しの選択・ハイライト・見たもの・設定・PDF の生成履歴・学生の申告は、「全部の控え」に入っています。' + (pasted ? 'PasteL で貼った文は、貼ったときのまま入っています。' : ''),
      empty: '自分のメモ・手元の訳は、まだありません。',
      places,
      links,
    };
  }

  /* ───────── .txt ───────── */
  const RULE = '────────────────────';
  function toText(data) {
    const d = buildDoc(data);
    const out = [d.title, '', ...d.meta, '', d.intro, ''];
    if (!d.places.length) out.push(d.empty, '');
    for (const p of d.places) {
      out.push(RULE, p.ref, RULE, '');
      for (const e of p.entries) out.push(`【${e.label}】`, ...e.body, '');
    }
    for (const sec of d.links) out.push(RULE, sec.title, RULE, '', ...sec.notice, '', ...sec.lines, '');
    return out.join('\r\n');
  }

  /* PasteL の「集まったもの」からの書き出し（#873）：貼った文と出会った引用だけ。節の形と注記はアカウントの書き出しと同じ */
  function pastelText(data) {
    const { order, name } = bookTable();
    const out = ['moreskosh 書き出し：PasteL で貼った文', '', `書き出した日時：${stamp(data && data.exported_at)}`, ''];
    for (const sec of pastelSections(data, name, (b) => (b in order ? order[b] : 1e6))) out.push(RULE, sec.title, RULE, '', ...sec.notice, '', ...sec.lines, '');
    return out.join('\r\n');
  }

  /* ───────── .docx（無圧縮 ZIP＋最小限の WordprocessingML） ───────── */
  /* XML 1.0 で使えない制御文字だけは置けない（Word が開けなくなる）。利用者の本文に入ることは通常ない */
  const xmlEsc = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function runs(text) {  // タブは <w:tab/>、空白はそのまま残す
    return String(text).split('\t').map((t, i) => (i ? '<w:r><w:tab/></w:r>' : '') + (t ? `<w:r><w:t xml:space="preserve">${xmlEsc(t)}</w:t></w:r>` : '')).join('');
  }
  const para = (text, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}${runs(text)}</w:p>`;

  function documentXml(d) {
    const ps = [para(d.title, 'Title'), ...d.meta.map((m) => para(m)), para(d.intro)];
    if (!d.places.length) ps.push(para(d.empty));
    for (const p of d.places) {
      ps.push(para(p.ref, 'Heading1'));
      for (const e of p.entries) {
        ps.push(para(e.label, 'Heading2'));
        for (const line of e.body) ps.push(para(line));
      }
    }
    for (const sec of d.links) {
      ps.push(para(sec.title, 'Heading1'));
      for (const n of sec.notice) ps.push(para(n));
      for (const line of sec.lines) ps.push(para(line));
    }
    return wrapDocument(ps);
  }
  function wrapDocument(ps) {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + ps.join('') +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>' +
      '</w:body></w:document>';
  }
  const FONT = '<w:rFonts w:ascii="Yu Gothic" w:hAnsi="Yu Gothic" w:eastAsia="Yu Gothic" w:cs="Times New Roman"/>';
  const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:docDefaults><w:rPrDefault><w:rPr>${FONT}<w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="ja-JP" w:eastAsia="ja-JP"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="60"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>' +
    '</w:styles>';
  const CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '</Types>';
  const ROOT_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';
  const DOC_RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>';

  let CRC_TABLE = null;
  function crc32(bytes) {
    if (!CRC_TABLE) {
      CRC_TABLE = new Uint32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; }
    }
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  /* 無圧縮（stored）の ZIP。files：[{ name, data: Uint8Array }]。日時は固定（1980-01-01）＝同じ中身なら同じバイト列 */
  function zipStore(files) {
    const enc = new TextEncoder();
    const local = []; const central = []; let offset = 0;
    for (const f of files) {
      const nm = enc.encode(f.name); const crc = crc32(f.data); const size = f.data.length;
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, size, true); h.setUint32(22, size, true);
      h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
      local.push(new Uint8Array(h.buffer), nm, f.data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, size, true); c.setUint32(24, size, true);
      c.setUint16(28, nm.length, true); c.setUint16(30, 0, true); c.setUint16(32, 0, true); c.setUint16(34, 0, true); c.setUint16(36, 0, true);
      c.setUint32(38, 0, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), nm);
      offset += 30 + nm.length + size;
    }
    const cdSize = central.reduce((s, a) => s + a.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, offset, true); e.setUint16(20, 0, true);
    const parts = [...local, ...central, new Uint8Array(e.buffer)];
    const out = new Uint8Array(parts.reduce((s, a) => s + a.length, 0));
    let p = 0; for (const a of parts) { out.set(a, p); p += a.length; }
    return out;
  }

  const toDocx = (data) => packDocx(documentXml(buildDoc(data)));
  /* #935：行の並び [[文字, 見出しスタイル（Title・Heading1・Heading2。無ければ本文）]] から Word にする（FishGate の「この箇所の書き出し」） */
  const parasToDocx = (rows) => packDocx(wrapDocument(rows.map(([text, style]) => para(text, style))));
  function packDocx(xml) {
    const enc = new TextEncoder();
    return zipStore([
      { name: '[Content_Types].xml', data: enc.encode(CONTENT_TYPES) },
      { name: '_rels/.rels', data: enc.encode(ROOT_RELS) },
      { name: 'word/document.xml', data: enc.encode(xml) },
      { name: 'word/_rels/document.xml.rels', data: enc.encode(DOC_RELS) },
      { name: 'word/styles.xml', data: enc.encode(STYLES) },
    ]);
  }

  const api = { toText, toDocx, parasToDocx, pastelText, _buildDoc: buildDoc, LINK_SECTIONS, PASTEL_NOTICE, PASTEL_SOURCE, lookupNote, lookupOfMemo };   /* #686・#935：FishGate の「この箇所の書き出し」（compare-copy.js）が同じ注記を使う */
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AccountExport = api;
})(typeof window !== 'undefined' ? window : globalThis);
