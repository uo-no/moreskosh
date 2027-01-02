/*
 * /prep の Service Worker（キュー #552）。scope は /prep/ に限る。登録するのは作業台 prep-workbench.html（箇所URL /prep/{書名コード}/{章}/{範囲}、#643・#952）だけ。
 * ホーム（/prep/home）・入口ページ（/prep）のナビゲーションには介入しない（ネットからそのまま）。
 * リーダー・検索・語ページ・/pdf はこの SW の制御外（scope の外のページは制御しない）。
 *
 * キャッシュは2層（名前は「面-役割-版」。後からルートの共通 SW（#553）の役割別バケツへ寄せられる形）：
 *   1. シェル prep-shell-v{SHELL_VERSION}：画面の HTML・JS・CSS・専用アイコン・小さな全体データ。install で先読みする。
 *      取得はネット優先（オンラインなら常に最新を返してキャッシュを更新し、つながらないときだけキャッシュを返す）。
 *      シェルの JS はリーダーと共有の部品（core/・app/）が多く、版の上げ忘れで古い部品が残る事故を避けるため。
 *   2. データ prep-data-v{DATA_VERSION}：/bible_data/・/translations/・/assets/data/・/assets/fonts/ の実行時キャッシュ。
 *      キャッシュ優先（cache-first）。開いた章・レーンの分だけが残る。全データの先読みはしない。
 *      ＝配信データ（版で固定）。利用者の蓄積（「自分の訳文」等の localStorage）はここに入れない・触らない。
 *
 * 版上げの手順は docs/development/comparison-view-phase-a.md「オフライン化（#552）」を正本とする。要点：
 *   - SHELL_VERSION：SHELL の一覧（読み込むファイル）を変えたとき、またはシェルを強制的に入れ替えたいときに上げる。
 *     activate で旧い prep-shell-* だけを消す（prep-data-* と他のキャッシュには触らない）。
 *   - DATA_VERSION：ふだんは上げない。データの更新で、古いキャッシュと新しい画面の組み合わせが不整合になるときにだけ上げる
 *     （上げると activate で旧い prep-data-* を消す）。
 *   - この sw.js 自体は _headers で Cache-Control: no-cache（毎回再検証）にしてあり、上げた版はすぐ届く。
 */
'use strict';

const SHELL_VERSION = 120;   /* 120：#991（ケティヴ／ケレの表示）で red-reader.js・red-reader.css を対で入れ替えるため。 119：#994（解釈史の箇所を5件追加・箇所と重なる範囲で出す）で compare-witness.js を入れ替えるため。 118：#988（ヘブライ語の語・詳細の CSS を red-reader.css に分けた）で一覧に1つ足し、prep-workbench.html と対で入れ替えるため。 117：#987（迷いやすい3か所の短い説明）で prep-workbench.html・compare-page.js を対で入れ替えるため。 116：#986（解釈史）で prep-workbench.html・compare-page.js・compare-witness.js・account.js を対で入れ替えるため。 115：#982（語義の「照合済み」）で red-reader.js を入れ替えるため。 114：#981（固有名詞・民族名の同定）で red-reader.js を入れ替えるため。 113：#980（赤版を FishGate の利用者全員に）で account.js を入れ替えるため。 112：#979（未決定の候補）で prep-workbench.html・red-reader.js を対で入れ替えるため。 111：#975（赤版の39書と語義の下書き）で prep-workbench.html・compare-page.js・red-reader.js・account.js を対で入れ替えるため。110：#966（PC の本文タブと「翻訳を追加」）で prep-workbench.html・compare-page.js・prep-icons.js を対で入れ替えるため。109：#970（聖書テキストの大きさと余白）で prep-workbench.html・components.css・compare-page.js・compare-lxx.js・red-reader.js を、#969（本文の違いを節の下に常時表示）で prep-workbench.html・compare-page.js を対で入れ替えるため。108：#965（ワークスペースの非表示）で account.js・workspace-store.js・place-sync.js を対で入れ替えるため。107：#962（書き出しをアウトラインの区画に）で prep-workbench.html・compare-copy.js・compare-export.js を対で入れ替えるため。106：#961（使い方ガイド・取り込みの案内・中身だけのページの戻る操作・スマホのタブの順）で prep-workbench.html・compare-page.js・compare-lookup.js を入れ替え、guide-mode.js・compare-guide.js を足すため。105：#954（見た目のそろえ・書き出しの新しいタブ）で prep-workbench.html・compare-page.js・compare-export.js・red-reader.js・prep-icons.js・prep-nav.js・css を入れ替えるため。104：アウトラインの並べ替えを外した（#960 の追加指示）compare-export.js を入れ替えるため。103：#960（アウトラインの欄）で prep-workbench.html・compare-export.js・compare-copy.js・compare-page.js・workspace-store.js・prep-icons.js・account.js を対で入れ替えるため。102：記録の保存の安全網（制約で断られたら範囲なしで送り直す・失敗の理由を分ける）で account.js・compare-page.js を対で入れ替えるため。101：#959（旧約と新約・PC とスマホの表示をそろえる）で prep-workbench.html・compare-page.js・red-reader.js を対で入れ替えるため（100 は #958）。99：#955（列のタブの帯）で prep-workbench.html・compare-page.js・prep-icons.js を対で入れ替えるため（98 は #956、97 は #948）。94：#952（箇所URLを /prep/DEU/2/24-37 の形に）で compare-data.js・compare-page.js・place-sync.js を対で入れ替えるため（93 は #950）。6：#685 で compare-links.js を加えた。7：#686 で compare-copy.js を加えた。8：#692 で app-storage.js・highlight-sync.js を加えた。9：#693 で red-reader.js を加えた。10：#719 で prep-icons.js を加えた。11：#720 で compare-page.js（旧約の記録）を入れ替えるため。12：#723 で prep-workbench.html（下部の丸ボタンの列）と compare-page.js を対で入れ替えるため。13：#725 で prep-workbench.html（3列の箇所シート）・compare-page.js・prep-icons.js を対で入れ替えるため。14：#726 で prep-workbench.html（節の材料の置き場所）と compare-page.js を対で入れ替えるため。15：#727 で prep-workbench.html（箇所チップの列）・compare-page.js・prep-icons.js を対で入れ替えるため。16：#729 で compare-data.js（本文の違いの表示範囲）・compare-page.js・prep-workbench.html・na28-judgments.json（語中空白3件）を対で入れ替えるため。17：#730 で compare-page.js（旧約の材料に口語訳）を入れ替えるため。18：#728 で prep-workbench.html（箇所チップの見出しと現在地チップ）・compare-page.js を対で入れ替えるため。19：#738 で prep-workbench.html（本文／調べる）・compare-page.js・prep-nav.js・prep-nav.css を対で入れ替えるため。20：#739 で lookup-core.js・compare-lookup.js を加えた。21：#740 で place-sync.js を加え、prep-workbench.html・compare-page.js・account.js を対で入れ替えるため。22：#744 で fishgate.css を加え、黄色版の tokens.css・prep-workbench.html・prep-nav.css を対で入れ替えるため。23：#749 で lookup-core.js・compare-lookup.js・prep-workbench.html（検索式の編集）を対で入れ替えるため。24：#750 で lookup-core.js・compare-lookup.js・prep-workbench.html（関係の条件）を対で入れ替えるため。25：#751 で lookup-core.js・compare-lookup.js（節の条件）を対で入れ替えるため。26：#752 で lookup-core.js・compare-lookup.js・compare-page.js・account.js（保存した探し方のアカウント保存・当て直し）を対で入れ替えるため。27：#757 で compare-lxx.js（旧約の材料に七十人訳）を加え、compare-page.js・prep-workbench.html を対で入れ替えるため。28：#758 で compare-lxx.js（七十人訳の語の詳細）・compare-page.js・compare-data.js・morph-decoder.js・prep-workbench.html を対で入れ替えるため。29：#760 で compare-lxx.js・compare-data.js・morph-decoder.js（語カードの表示3点）を対で入れ替えるため。30：#768 で prep-workbench.html・compare-page.js・account.js（訳文の削除の確認・記録の一括削除）を対で入れ替えるため。31：#771 で prep-workbench.html・compare-page.js・compare-lookup.js・lookup-core.js（情報の置き場と見せ方の整理）を対で入れ替え、account-badge.js を外したため。32：#774 で components.css（入力欄・ボタン・カード・メニュー項目の共通部品）・fishgate.css・prep-workbench.html・compare-page.js・compare-lookup.js・compare-lxx.js を対で入れ替えるため。33：#775 で prep-workbench.html（切り替えの帯とパネル）・compare-page.js・prep-nav.js・prep-icons.js を対で入れ替えるため。34：#775 追加で prep-workbench.html（帯の左端の箇所）・compare-page.js を対で入れ替えるため。35：#776 で本文・パネル・記録の受け渡し（prep-workbench.html・compare-page.js・compare-lookup.js）を対で入れ替えるため。 36：#777 で compare-lookup.js・compare-page.js（検索結果のプレビューと戻る）を入れ替えるため。37：#808 で components.css・prep-workbench.html・compare-page.js（章・節の数字の格子）を対で入れ替えるため。38：#839 で shelf-link.js を加えた。39：#827 で nt-corrections.js を加えた。40：#833 で components.css（.app-vh）・prep-workbench.html・compare-page.js を対で入れ替えるため。41：#867 で prep-workbench.html・compare-page.js・compare-copy.js（手元の訳）を対で入れ替えるため。42：#869 で prep-workbench.html・compare-page.js（言語のタブ・戻るの行・メモの置き場所）を対で入れ替えるため。43：#871 で prep-workbench.html・compare-lookup.js（スマホ検索タブの入口を3つに）を対で入れ替えるため。44：#876 で prep-workbench.html・compare-page.js・compare-copy.js（訳文の語・「＋ 記録する」）を対で入れ替えるため。。45：#880 で prep-workbench.html（箇所チップの帯を箇所シートの中へ・「…」⇄戻る・ホーム画面から開いたときの上下の端）と compare-page.js を対で入れ替えるため。46：#883 で record-memo.js・record-sheet.css を加え、compare-page.js・compare-lookup.js・prep-workbench.html と対で入れ替えるため。47：#878 で login-methods.js を加え、compare-page.js・account.js・components.css・prep-workbench.html と対で入れ替えるため。48：#878 追加で login-methods.js（iPhone・iPad も新しい方式）を入れ替えるため。49：#885 で prep-workbench.html（上下の端の帯）と compare-prelude.js を対で入れ替えるため。50：#888 で compare-page.js・compare-links.js・prep-workbench.html（関連タブ）を対で入れ替えるため。51：#889 で prep-workbench.html（本文の違いの印を「*」に）と compare-page.js を対で入れ替えるため。52：#890 で prep-workbench.html・compare-page.js（箇所シートの整理と前後の範囲の移動）を対で入れ替えるため。53：#895 で prep-workbench.html・compare-page.js（並行箇所カードを口語訳だけに）を対で入れ替えるため。54：#896 で prep-workbench.html・compare-page.js（関連箇所の並行箇所／相互参照の切り替え）を対で入れ替えるため。55：#898 で prep-workbench.html・compare-page.js（本文の違いを翻訳の一覧の上へ）を対で入れ替えるため。56：#902 で record-sheet.css・record-memo.js（記録ポップアップをスマホは中央に）を対で入れ替えるため。57：#899 で prep-workbench.html・compare-page.js・compare-data.js（スマホ辞書の語の塊）を対で入れ替えるため。58：#903 で prep-workbench.html・compare-page.js・compare-lookup.js（スマホの検索タブを辞書タブへ統合）を対で入れ替えるため。59：#907 で prep-workbench.html・compare-page.js（語の塊の枠を外して文の流れに）を対で入れ替えるため。60：#901 で PC のワークスペースを3面（備えの状態・本文・詳細）に組み替え、「調べる」を辞書タブに統合したため61：#914 で辞書タブの開いた語の示し方と3段の文字を変えた。62：#918 で prep-workbench.html・compare-page.js・compare-lookup.js（検索の入口を1つに）を対で入れ替えるため。63：#919 で prep-workbench.html・compare-page.js（比較の本文の大きさと手元の訳の案内の置き場所）を対で入れ替えるため。64：#922 で prep-workbench.html・compare-page.js・compare-lookup.js（語の詳細を FishGate の中に。PC は4つ目の面）を対で入れ替えるため（63 は #919）。65：#921 で compare-page.js・compare-lookup.js（用例の記録に語と語義）を対で入れ替えるため（64 は #922）。66：#923 で prep-workbench.html・compare-page.js・compare-data.js・compare-lookup.js（辞書タブの本文の違いと、新しいタブで開く2つの入口）を対で入れ替えるため。67：#924 で prep-workbench.html・compare-page.js・tokens.css（辞書タブの語の並びと、重ねて出す語の情報）を対で入れ替えるため。68：#926 で prep-workbench.html・compare-page.js（割り振りの確認に参考の口語訳）を対で入れ替えるため。69：#925 で prep-workbench.html・compare-page.js（比較する翻訳の並べる順と内蔵の印）を対で入れ替えるため。70：#927 で prep-workbench.html・compare-page.js・compare-lookup.js（新しいタブで開いた先を中身だけのページに）を対で入れ替えるため。71：#928 で prep-workbench.html・compare-page.js・compare-lookup.js（中身だけのページの見せ方）を対で入れ替えるため。72：#929 で同じ3つ（最初の用例を先に・一緒に出る語・強弱）を対で入れ替えるため。73：#930 で prep-workbench.html・compare-page.js・compare-lookup.js・place-sync.js・account.js・prep-icons.js（PC の左の面と開いた箇所の履歴・ピン留め、用例と語の詳細の4つ目の面、辞書の語の流れ）を対で入れ替えるため。74：#933 で record-sheet.css・record-memo.js（記録ポップアップ：盤が出ている間は上に寄せ、保存がアドレス表示に隠れないように）を対で入れ替えるため。75：#936 で prep-workbench.html・compare-page.js・prep-icons.js（比較する翻訳を1つの一覧にし、三本線のドラッグで並び替え）を対で入れ替えるため。。76：#931 で compare-lxx.js（伝道者の書の底本の案内を外した）を入れ替えるため。77：#934 で compare-viewed.js を加え、prep-workbench.html・compare-page.js・account.js（閲覧履歴を全期間の「見たもの」に）を対で入れ替えるため。 78：#939 で prep-workbench.html・compare-page.js・red-reader.js（節番号と最初の語を切り離さない）を対で入れ替えるため。 79：#940 で compare-page.js（関連タブの重なった見出し）を入れ替えるため。 80：#938 で place-sync.js・compare-page.js（履歴の一覧の分け方を共通に）を対で入れ替えるため。 81：#937 で prep-workbench.html・compare-page.js（三本線のドラッグ中のかくかく）を対で入れ替えるため。 82：#935 で compare-export.js を加え、prep-workbench.html・compare-page.js・compare-copy.js・account-export.js・account.js（命題と、この箇所の書き出し一覧）を対で入れ替えるため。 83：#941 で prep-workbench.html・compare-page.js（PC の左の面を全高に、箇所選びをシートに、帯を1行のタブに、設定を左の面の下へ、選択の装飾と区切り線の整理）を対で入れ替えるため。 84：#941 の追加で比較のシートを外押しで閉じ、比較のタブの選択の装飾を中央・辞書にそろえた。 85：箇所名の字の大きさの当て方を prep-workbench.html で直したため。 88：#942 で prep-workbench.html・compare-page.js・compare-export.js（命題を箇所名の横に）を対で入れ替えるため。 89：#945（章全体を外部サイトで読む入口）で入れ替え。 90：#947 で prep-workbench.html・compare-page.js（「＋ 記録する」を外してメモは1ボタンに、スマホのパネルのタブ帯を等分に）を対で入れ替えるため。 92：#951 でアカウントのアバターを PC にも出すため、prep-icons.js・prep-nav.css・dashboard-page.js・compare-page.js・prep-workbench.html を対で入れ替える（91 は #951 の取り込み前の番号）。 93：#950 でホーム（/prep/home）の組み替えを取り込み、place-sync.js の注記を直したため。 95：#944 で prep-workbench.html・compare-page.js・compare-export.js（PC の列ごとに中身を選べるように、ヘッダーと箇所・比較のシートの整理）を対で入れ替えるため。 96：#953 で account.js・compare-data.js・compare-page.js・compare-copy.js・record-memo.js・prep-workbench.html（記録を範囲ごとに分ける）を対で入れ替えるため。 100：#958 で workspace-store.js を加え、prep-workbench.html・compare-page.js・compare-export.js・compare-copy.js・compare-data.js・record-memo.js・place-sync.js・account.js（ワークスペースを説教準備1件に）と対で入れ替えるため。 */
const DATA_VERSION = 2;   /* 2：#931 で伝道者の書とダニエル書12章の七十人訳の本文・節の番号・節対応が変わった。端末に残る古い章と対応表が混ざると、節がずれて出るため */
const SHELL_PREFIX = 'prep-shell-v';
const DATA_PREFIX = 'prep-data-v';
const SHELL_CACHE = SHELL_PREFIX + SHELL_VERSION;
const DATA_CACHE = DATA_PREFIX + DATA_VERSION;

/* 画面の入口：作業台の HTML を返す代表の URL（#643）。箇所URL（/prep/LUK/1/1-2 等）のナビゲーションは、
   箇所の違いを無視してすべて同じ HTML なので、キャッシュはこのキー1つで持つ。 */
const ENTRY = '/prep/ROM/1';
/* 箇所URLの形（/prep/LUK/1・/prep/LUK/1/1-2 と、旧形式 /prep/luk/1-1-2。末尾の / は許す）。中身の妥当性は画面側（compare-data.js の parsePlacePath）が見る */
const PLACE_PATH = /^\/prep\/[1-3]?[A-Za-z]{2,3}\/(?:[0-9]+(?:-[0-9]+){0,3}|[0-9]+\/[0-9]+(?:-[0-9]+){0,2})\/?$/;

/* シェル：prep-workbench.html が読み込むファイルと同じ並び（tests/browser/verify-compare-page.cjs が一致を検査する）＋専用アイコン＋小さな全体データ */
const SHELL = [
  ENTRY,
  '/icons/build-icon.svg',
  '/icons/build-apple-touch-icon.png',
  '/assets/fonts/fonts.css',
  '/css/tokens.css',
  '/css/layout.css',
  '/css/components.css',
  '/css/prep-nav.css',
  '/css/fishgate.css',
  '/css/record-sheet.css',
  '/css/red-reader.css',
  '/assets/js/shared-ui.js',
  '/app/compare/compare-prelude.js',
  '/assets/js/i18n.js',
  '/assets/js/translit.js',
  '/assets/js/morph-decoder.js',
  '/core/syntax-analyzer.js',
  '/core/reading-context.js',
  '/core/phrase-analyzer.js',
  '/core/clause-analyzer.js',
  '/core/reading-projection.js',
  '/assets/data/reading-lexicon-data.js',
  '/assets/data/reading-semantic-data.js',
  '/assets/data/reading-ln-final-data.js',
  '/core/reading-lexicon.js',
  '/core/reading-engine.js',
  '/core/phrase-renderer.js',
  '/core/presentation-policy.js',
  '/core/flow-tree-adapter.js',
  '/core/rk-reading-adapter.js',
  '/core/role-reading-layout.js',
  '/core/role-reading-layout-l3s.js',
  '/core/role-reading-adapter.js',
  '/core/discourse-reading-renderer.js',
  '/app/state/book-data.js',
  '/app/state/nt-corrections.js',
  '/app/state/app-state.js',
  '/app/loaders/data-loaders.js',
  '/app/loaders/chapter-loaders.js',
  '/app/renderers/phrase-renderers.js',
  '/app/renderers/word-renderers.js',
  '/app/renderers/role-renderers.js',
  '/app/renderers/column-renderers.js',
  '/app/ui/word-detail.js',
  '/app/ui/app-shell.js',
  '/app/ui/reading-support.js',
  '/assets/vendor/supabase/supabase.js',
  '/assets/js/account.js',
  '/assets/js/login-methods.js',
  '/assets/js/app-storage.js',
  '/assets/js/highlight-sync.js',
  '/app/account/account-export.js',
  '/app/prep/place-sync.js',
  '/app/prep/workspace-store.js',
  '/app/prep/shelf-link.js',
  '/app/prep/chapter-link.js',
  '/app/compare/compare-data.js',
  '/app/compare/compare-links.js',
  '/app/pastel/pastel-index.js',
  '/app/pastel/pastel-collection.js',
  '/app/compare/compare-witness.js',
  '/app/compare/compare-viewed.js',
  '/app/compare/compare-copy.js',
  '/app/compare/compare-export.js',
  '/app/compare/record-memo.js',
  '/app/prep/prep-icons.js',
  '/app/prep/prep-nav.js',
  '/app/red/red-reader.js',
  '/app/compare/lookup-core.js',
  '/app/compare/compare-lookup.js',
  '/app/compare/compare-lxx.js',
  '/app/ui/guide-mode.js',
  '/app/compare/compare-guide.js',
  '/app/compare/compare-page.js',
  '/app/compare/compare-offline.js',
  '/assets/data/rk-availability.json',
  '/assets/data/na28-judgments.json',
];
const SHELL_SET = new Set(SHELL);

/* データ（実行時キャッシュ）の対象 */
const DATA_DIRS = ['/bible_data/', '/translations/', '/assets/data/', '/assets/fonts/'];
const isData = (p) => DATA_DIRS.some((d) => p.startsWith(d));

/* つながらず、キャッシュにも無いときの応答。画面側（compare-page.js）はこの印で「接続が必要」の表示に切り替える */
const OFFLINE_HEADER = 'X-Prep-Offline';
const offlineResponse = () => new Response('', { status: 503, statusText: 'Offline', headers: { [OFFLINE_HEADER]: '1' } });
const cacheable = (res) => res && res.ok && res.type === 'basic';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((k) => {
        /* 消すのは自分の旧い版だけ。他の面・将来の共通 SW のキャッシュには触らない */
        if (k.startsWith(SHELL_PREFIX) && k !== SHELL_CACHE) return caches.delete(k);
        if (k.startsWith(DATA_PREFIX) && k !== DATA_CACHE) return caches.delete(k);
        return null;
      })))
      .then(() => self.clients.claim())
  );
});

/* シェル：ネット優先（成功したらキャッシュを更新）、つながらなければキャッシュ */
async function shellFirstNetwork(request, key) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await fetch(request);
    if (cacheable(res)) await cache.put(key, res.clone());
    return res;
  } catch (_) {
    const hit = await cache.match(key);
    return hit || offlineResponse();
  }
}

/* データ：キャッシュ優先。無ければ取得して入れる。つながらなければ「接続が必要」の印つき 503 */
async function dataCacheFirst(request) {
  const cache = await caches.open(DATA_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  try {
    const res = await fetch(request);
    if (cacheable(res)) await cache.put(request, res.clone());
    return res;
  } catch (_) {
    return offlineResponse();
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    if (PLACE_PATH.test(url.pathname)) event.respondWith(shellFirstNetwork(req, ENTRY));
    return;
  }
  if (SHELL_SET.has(url.pathname) && !url.search) { event.respondWith(shellFirstNetwork(req, url.pathname)); return; }
  if (isData(url.pathname)) event.respondWith(dataCacheFirst(req));
});

/* SW が画面を制御する前（初回の表示）に取得済みだったデータを、画面から受け取ってデータ層に入れる。
   初回に開いた章も、次からオフラインで開けるようにするため。対象はデータの場所だけ */
self.addEventListener('message', (event) => {
  const d = event.data;
  if (!d || d.type !== 'prep-cache-urls' || !Array.isArray(d.urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(DATA_CACHE);
    for (const u of d.urls) {
      let url;
      try { url = new URL(u, self.location.origin); } catch (_) { continue; }
      if (url.origin !== self.location.origin || !isData(url.pathname) || SHELL_SET.has(url.pathname)) continue;
      if (await cache.match(url.href)) continue;
      try { const res = await fetch(url.href); if (cacheable(res)) await cache.put(url.href, res); } catch (_) { /* 次の機会に */ }
    }
    if (event.source && event.source.postMessage) event.source.postMessage({ type: 'prep-cache-urls-done' });
  })());
});
