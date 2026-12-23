/*
 * dashboard-picks.js — FishGate のホームの「テーマから開く」カードの中身（キュー #671。#738 で出すのは初めての面だけ）
 *
 * 差し替えはこのファイルの1か所だけで済むようにしてある（DB は作らない）。顔ぶれは本人決定（2026-12-14）で各3枚。
 * カードに書くのは「名前・箇所・何が見えるか（1行）」だけ。説教のアウトラインや意味の結論は書かない（L-0）。
 *   themes：テーマ起点。kind は小さな見出し（季節／シリーズ）。季節のカードは show: ['MM-DD', 'MM-DD'] の期間だけ出る（#768。年をまたぐ指定は不可）。
 *           次の季節は行を足す（ペンテコステ：{ kind: '季節', name: 'ペンテコステ', show: ['05-01', '06-15'], place: { book: 'ACT', ch: 2, from: 1, to: 13 }, line: '…' } が候補）。
 *   words ：語起点（#738 でホームから外した。中身は残してある＝今はどの画面も読まない）。ja（日本語の名前）と grc（ギリシャ語の見出し語）を両方出す。strong は開いた先で選んだ状態にする語
 *           （ワークスペースへ #w=<strong> で渡す。範囲にその語が無ければ箇所を開くだけ）。
 *   place ：{ book: 書のキー, ch: 章, from: 始めの節, to: 終わりの節 }。from から始まる箇所は「から」を添える（from_only: true）。
 */
(function (root) {
  'use strict';
  const picks = {
    themes: [
      { kind: '季節', name: 'イースター', show: ['02-15', '04-30'], place: { book: 'LUK', ch: 24, from: 1, to: 12 }, line: '空の墓の場面を、原文と訳を並べて読む' },
      { kind: 'シリーズ', name: 'ローマ書', place: { book: 'ROM', ch: 1, from: 1, to: 7 }, from_only: true, line: '冒頭のあいさつから、順に読み進める' },
      { kind: 'シリーズ', name: '山上の説教', place: { book: 'MAT', ch: 5, from: 3, to: 12 }, line: '「幸いである」の句を、1節ずつ比べて読む' },
    ],
    words: [
      { ja: '信仰', grc: 'πίστις', strong: 'G4102', place: { book: 'HEB', ch: 11, from: 1, to: 1 }, from_only: true, line: '語義と分布が見える状態で開く' },
      { ja: '愛', grc: 'ἀγάπη', strong: 'G26', place: { book: '1JN', ch: 4, from: 7, to: 12 }, from_only: true, line: '語義と分布が見える状態で開く' },
      { ja: '恵み', grc: 'χάρις', strong: 'G5485', place: { book: 'EPH', ch: 1, from: 3, to: 14 }, from_only: true, line: '語義と分布が見える状態で開く' },
    ],
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = picks;
  else root.PrepPicks = picks;
})(typeof window !== 'undefined' ? window : globalThis);
