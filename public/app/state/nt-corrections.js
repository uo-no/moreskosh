/* 新約原文の語の訂正表（キュー #827。一覧と照合は docs/audits/2026-12-24-nt-word-fields.md §5.3 と #827 の結果欄。本人確認済み）。
   原文データ（bible_data/nt）は出典のまま変えず、章を読み込む所と、生成スクリプトが読む所で、この表を重ねる。
   fix は「欄: [元の値, 正しい値]」。すべての欄が元の値と一致する語にだけ当てるので、原文データが直されれば何もしない（二度当てても同じ）。
   DOM に依存しない（Node では require すると globalThis.NtCorrections に載る）。 */
(function (root) {
  'use strict';
  const TABLE = {
    n40007018007: { ref: 'MAT 7:18!7', fix: { morph: ['V-2AAN', 'V-PAN'] }, basis: 'MorphGNT も同じ解析' },
    n40007018013: { ref: 'MAT 7:18!13', fix: { morph: ['V-2AAN', 'V-PAN'] }, basis: 'MorphGNT も同じ解析' },
    n40011017001: { ref: 'MAT 11:17!1', fix: { morph: ['V-PAP-DPN', 'V-PAI-3P'], case: ['dative', ''], gender: ['neuter', ''] }, basis: 'MorphGNT も同じ解析' },
    n42010019024: { ref: 'LUK 10:19!24', fix: { morph: ['V-FAI-3S', 'V-AAS-3S'] }, basis: 'MorphGNT も同じ解析' },
    n42017033013: { ref: 'LUK 17:33!13', fix: { morph: ['V-FAI-3S', 'V-AAS-3S'] }, basis: 'MorphGNT も同じ解析' },
    n42019048003: { ref: 'LUK 19:48!3', fix: { morph: ['V-PAP-NSN', 'V-IAI-3P'], case: ['nominative', ''], gender: ['neuter', ''] }, basis: 'MorphGNT も同じ解析' },
    n42021036008: { ref: 'LUK 21:36!8', fix: { morph: ['V-PAS-2P', 'V-AAS-2P'] }, basis: 'MorphGNT も同じ解析' },
    n42023045003: { ref: 'LUK 23:45!3', fix: { morph: ['V-PAP-GSM', 'V-2AAP-GSM'] }, basis: 'MorphGNT も同じ解析' },
    n43011045013: { ref: 'JHN 11:45!13', fix: { morph: ['R-ASN', 'R-APN'] }, basis: 'MorphGNT も同じ解析' },
    n43015014007: { ref: 'JHN 15:14!7', fix: { morph: ['R-ASN', 'R-APN'] }, basis: 'MorphGNT も同じ解析' },
    n46005013006: { ref: '1CO 5:13!6', fix: { morph: ['V-FAI-3S', 'V-PAI-3S'] }, basis: 'MorphGNT も同じ解析' },
    n49001017013: { ref: 'EPH 1:17!13', fix: { morph: ['V-2AAO-3S', 'V-2AAS-3S'] }, basis: 'MorphGNT も同じ解析' },
    n55002025007: { ref: '2TI 2:25!7', fix: { morph: ['V-2AAO-3S', 'V-2AAS-3S'] }, basis: 'MorphGNT も同じ解析' },
    n55004013004: { ref: '2TI 4:13!4', fix: { morph: ['V-IAI-1S', 'V-2AAI-1S'] }, basis: 'MorphGNT も同じ解析' },
    n55004020007: { ref: '2TI 4:20!7', fix: { morph: ['V-IAI-1S', 'V-2AAI-1S'] }, basis: 'MorphGNT も同じ解析' },
    n56001005003: { ref: 'TIT 1:5!3', fix: { morph: ['V-IAI-1S', 'V-2AAI-1S'] }, basis: 'MorphGNT も同じ解析' },
    n60003018016: { ref: '1PE 3:18!16', fix: { morph: ['V-RPP-NSM', 'V-APP-NSM'] }, basis: 'MorphGNT も同じ解析' },
    n61002015001: { ref: '2PE 2:15!1', fix: { morph: ['V-PAP-NPM', 'V-2AAP-NPM'] }, basis: 'MorphGNT も同じ解析' },
    n62005020014: { ref: '1JN 5:20!14', fix: { morph: ['V-PAI-1P', 'V-PAS-1P'] }, basis: 'MorphGNT も同じ解析' },
    n41008025011: { ref: 'MRK 8:25!11', fix: { number: ['plural', 'singular'] }, basis: 'MorphGNT も同じ解析' },
    n42010042001: { ref: 'LUK 10:42!1', fix: { number: ['singular', 'plural'] }, basis: 'MorphGNT も同じ解析' },
    n44014015019: { ref: 'ACT 14:15!19', fix: { tense: ['aorist', 'present'] }, basis: 'MorphGNT も同じ解析' },
    n44026020021: { ref: 'ACT 26:20!21', fix: { tense: ['aorist', 'present'] }, basis: 'MorphGNT も同じ解析' },
    n42019048011: { ref: 'LUK 19:48!11', fix: { tense: ['aorist', 'imperfect'] }, basis: '語形と morph が根拠（MorphGNT は元の値と同じ）' },
    n48003013018: { ref: 'GAL 3:13!18', fix: { tense: ['aorist', 'present'] }, basis: '語形と morph が根拠（MorphGNT は元の値と同じ）' },
    n49006022014: { ref: 'EPH 6:22!14', fix: { tense: ['present', 'aorist'] }, basis: '語形と morph が根拠（MorphGNT は元の値と同じ）' },
    n51004008014: { ref: 'COL 4:8!14', fix: { tense: ['present', 'aorist'] }, basis: '語形と morph が根拠（MorphGNT は元の値と同じ）' },
    n57001015011: { ref: 'PHM 1:15!11', fix: { tense: ['aorist', 'present'] }, basis: '語形と morph が根拠（MorphGNT は元の値と同じ）' },
    n61002020020: { ref: '2PE 2:20!20', fix: { tense: ['perfect', 'present'] }, basis: '語形と morph が根拠（MorphGNT は元の値と同じ）' },
    n45008034003: { ref: 'ROM 8:34!3', fix: { tense: ['present', 'future'] }, basis: 'アクセントと morph が根拠（MorphGNT は元の値と同じ）' },
    n46011006015: { ref: '1CO 11:6!15', fix: { tense: ['aorist', 'present'] }, basis: 'アクセントと morph が根拠（MorphGNT は元の値と同じ）' },
    n43008010014: { ref: 'JHN 8:10!14', fix: { text: ['εἰσιν;\u037e', 'εἰσιν'], after: ['', '\u037e'] }, basis: '出典 MACULA の疑問符は1つ。取り込みで2つになった' },
    /* 見出し語の取り違え（#844）。番号（strong・lemmaId）は変えず、説明は dict-other-word.json で語に合わせる */
    n44004028009: { ref: 'ACT 4:28!9', fix: { lemma: ['προοράω', 'προορίζω'] }, basis: '同じ語形 προώρισεν は 1CO 2:7・ROM 8:29・8:30 で προορίζω。Abbott-Smith も使 4:28 を προορίζω に挙げる' },
    n52004006003: { ref: '1TH 4:6!3', fix: { lemma: ['ὑπερβάλλω', 'ὑπερβαίνω'] }, basis: '語形 ὑπερβαίνειν は ὑπερβαίνω の現在不定詞。Abbott-Smith の G5233 も ὑπερβαίνω（テサ一 4:6）' },
  };
  /* 章の語の配列に重ねる。渡された配列をそのまま返す（配列以外・七十人訳は素通し） */
  function apply(tokens) {
    if (!Array.isArray(tokens)) return tokens;
    for (const t of tokens) {
      const c = t && Object.prototype.hasOwnProperty.call(TABLE, t.verseId) ? TABLE[t.verseId] : null;
      if (!c || !Object.entries(c.fix).every(([k, v]) => t[k] === v[0])) continue;
      for (const [k, v] of Object.entries(c.fix)) t[k] = v[1];
    }
    return tokens;
  }
  /* 構造データ（assets/data/sr）が持つ morph の写しにも同じ訂正を当てる */
  function morph(id, raw) {
    const f = Object.prototype.hasOwnProperty.call(TABLE, id) && TABLE[id].fix.morph;
    return f && raw === f[0] ? f[1] : raw;
  }
  root.NtCorrections = { TABLE, apply, morph };
})(globalThis);
