/*
 * pastel-authors.js — PasteL の文書の棚に出す教父・文書の紹介（キュー #831）。window.PastelAuthors を公開する。
 *
 * 鍵は索引（index.json）の author_en。era＝時代、land＝土地、intro＝短い紹介。
 * 書いてあることは source の事典の記事にあることだけ。記事が「分からない」「説が分かれる」とするものは、そのまま書く。
 * 匿名の文書には人物の紹介を作らず、文書の紹介だけを書く。肖像・台詞は置かない。
 * 出典はすべて Catholic Encyclopedia（1913年、パブリックドメイン）。文は訳でなく、記事の事実を短く書き直したもの。
 * ヨセフスだけは背景の証人（索引の lane が josephus）。生没年と生地は同じ事典の記事（掲載先が違う）、書名は索引にある文書から。
 */
(function (root) {
  'use strict';
  const ce = (t) => ({ title: `Catholic Encyclopedia (1913), “${t}”`, url: 'https://en.wikisource.org/wiki/' + encodeURI(`Catholic Encyclopedia (1913)/${t}`.replace(/ /g, '_')) });
  const api = {
    'Clement of Rome': { era: '1世紀末ごろ', land: 'ローマ', intro: 'ローマの司教。コリントの教会へ宛てた手紙が残る。「使徒教父」の最初の一人。', source: ce('Pope St. Clement I') },
    'Barnabas (attributed)': { era: '2世紀前半とする説', land: 'アレクサンドリアとする説', intro: '書いた人は分かっていない。旧約を比喩として読み解く手紙で、シナイ写本では新約の後に置かれている。', source: ce('Epistle of Barnabas') },
    'Ignatius of Antioch': { era: '50年ごろ〜98–117年の間', land: 'シリアのアンティオキア', intro: 'アンティオキアの司教。ローマで殉教した。スミルナなどから書いた7通の手紙が残る。', source: ce('St. Ignatius of Antioch') },
    'Didache (anonymous)': { era: '1世紀末ごろまでとする説', land: '不明', intro: '「十二使徒の教え」と題された短い書。二つの道、洗礼・断食・聖餐、教会の務めを扱う。1883年に再発見された。', source: ce('Didache') },
    'Diognetus (anonymous)': { era: '不明（使徒の時代〜4世紀初めの間）', land: '不明', intro: '求道心のある異教徒ディオグネトスに、キリスト者の信仰を説く手紙。書いた人は分かっていない。ただ一つの写本は1870年に失われた。', source: ce('Epistle to Diognetus') },
    '2 Clement (anonymous)': { era: '不明', land: '不明（コリントとする説がある）', intro: '「クレメンスの第二の手紙」と呼ばれてきたが、手紙ではなく、作者の分からない古い説教。', source: ce('Pope St. Clement I') },
    'Polycarp of Smyrna': { era: '69–155年', land: '小アジアのスミルナ', intro: 'スミルナの司教。イグナティオスから手紙を受け取り、ピリピの教会へ手紙を書いた。殉教した。', source: ce('St. Polycarp') },
    'Martyrdom of Polycarp (anonymous)': { era: '155年の殉教の後', land: '小アジアのスミルナ', intro: 'ポリュカルポスの殉教を伝える、スミルナの教会の手紙。', source: ce('St. Polycarp') },
    'Hermas': { era: '1世紀または2世紀', land: 'ローマ', intro: '「牧者」の著者。幻・戒め・たとえからなるこの書は、古代の教会で広く読まれた。', source: ce('Hermas') },
    'Justin Martyr': { era: '100年ごろ〜165年ごろ', land: 'パレスチナのフラウィア・ネアポリス、ローマ', intro: '哲学を学んだ後にキリスト者となり、小アジアとローマで教えた。ローマで殉教した。', source: ce('St. Justin Martyr') },
    'Irenaeus of Lyons': { era: '2世紀前半〜2世紀末ごろ', land: 'ガリアのリヨン', intro: 'リヨンの司教。若いころスミルナでポリュカルポスの話を聞いた。著作の多くはグノーシス主義への反論。', source: ce('St. Irenaeus') },
    'Clement of Alexandria': { era: '生年不明〜215年ごろ', land: 'エジプトのアレクサンドリア', intro: '各地の師を訪ね歩き、アレクサンドリアでパンタイノスに出会った。同地の教理学校の長となった神学者。', source: ce('Clement of Alexandria') },
    'Origen': { era: '185年〜253/254年', land: 'アレクサンドリア、パレスチナのカイサリア', intro: '殉教者レオニデスの子。アレクサンドリアで教え、のちにカイサリアで新しい学校を開いた。', source: ce('Origen and Origenism') },
    'Josephus': { era: '37年〜101年ごろ', land: 'エルサレム', intro: 'ユダヤの歴史家。『ユダヤ戦記』『ユダヤ古代誌』などが残る。教父ではなく、背景を知るための証人。', source: { title: 'Catholic Encyclopedia, “Flavius Josephus”', url: 'https://www.catholic.com/encyclopedia/flavius-josephus' } },
  };
  root.PastelAuthors = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
