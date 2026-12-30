/**
 * compare-guide.js — FishGate の「使い方」の中身（キュー #961）
 *
 * 出し方は BibleGreen の「使い方」と同じ使い方ガイド（app/ui/guide-mode.js）。この画面のまま、1つずつ短い説明を出す。
 * ここは面 'fishgate' の段の登録だけを持つ。開くのは compare-page.js の openGuide（スマホ＝「…」のメニュー、PC＝左の面の「設定」）。
 * 見た目（.guide-mode）は prep-workbench.html。スマホは下部ナビの上に出し、ナビは動かさない。
 * 書くのは、いまある操作だけ。語の数え方・解釈の説明は置かない。
 */
(function () {
  'use strict';
  if (!window.GuideMode) return;
  /* 作業台の画面の切り替わりと同じ幅（ガイドの出る位置の切り替えは 900px で、別） */
  const sp = () => window.matchMedia('(max-width: 760px)').matches;
  const seen = (sel) => [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length) || null;
  const step = (id, title, pc, mobile, target, more) => Object.assign({
    id, title,
    get text() { return sp() ? mobile : pc; },
    target: () => (target ? seen(target) : null),
  }, more);

  window.GuideMode.register('fishgate', {
    label: '使い方',
    steps: [
      step('place', '箇所を開く',
        '上の箇所の名前を押すと、書・章・節を選んで開けます。',
        '下の箇所の名前を押すと、書・章・節を選んで開けます。',
        '#cmp-bar .cmp-barplace, #cmp-pn .cmp-place-b'),
      step('word', '語と節を見る',
        '本文の語を押すと、この箇所での意味が「辞書」に出ます。節番号を押してから「関連」を開くと、その節の並行箇所が出ます。',
        '本文の語を押すと、この箇所での意味が「辞書」に出ます。節番号を押すと、その節の並行箇所が「関連」に出ます。',
        '.cmp-pane[data-unit="read"] .gk-word'),
      step('prop', '命題とアウトラインを書く',
        '上の「命題を書く」の欄に、中心命題を自分の言葉で書きます。アウトラインは、その欄を押すと下に出ます。',
        '下の「命題を書く」を押すと、中心命題とアウトラインを自分の言葉で書けます。',
        '#cmp-bar .cmp-propf, #cmp-pn .cmp-pn-prop'),
      step('record', '記録する',
        '見た語と節は、自動で残ります。書いておきたいことは、右上の「メモ」に書きます。',
        '見た語と節は、自動で残ります。書いておきたいことは、語か節番号を押すと出る「メモ」に書きます。',
        '#cmp-bar [data-pnrec="memo"], .cmp-memofab'),
      step('export', '書き出す',
        '右上の「書き出す」を押すと、残ったものの一覧が新しいタブに出ます。入れるものを選んで、テキストや Word にします。',
        '下の「書き出す」を押すと、残ったものの一覧が出ます。入れるものを選んで、テキストや Word にします。',
        '#cmp-bar [data-act="export"], #cmp-mnav [data-pnav="export"]'),
      step('import', '手元の訳を取り込む',
        '「比較」の見出しの「⌄」を押し、「手元の訳を持ち込む」から、いつも使う訳を貼り付けます。貼った本文は、この端末の中だけに保存します。',
        '本文の上の「＋」を押し、「手元の訳を持ち込む」から、いつも使う訳を貼り付けます。貼った本文は、この端末の中だけに保存します。',
        '.cmp-itab[data-itab="cmp"], .cmp-mat-plus',
        { actions: [{ label: 'よくある質問', href: '/prep#faq', newTab: true }] }),
    ],
  });
})();
