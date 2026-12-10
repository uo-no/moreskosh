import json, glob, os, re, unicodedata, html, collections
from fractions import Fraction
# NTSDB 0.5.0：lemma ファイルの割り当ては assignments（単一決定 {token: senseId}）と multi_assignments（複数割り振り＝候補の集合
# {token: {senses: [...], by, ...}}）の2つ。両者は重ならない。用例（トークン）の数は両方の合計。
# 語義ごとの件数は按分（複数トークン1件を候補数で割って各語義に配る）。代表例は確定した用例（単一）だけから選び、
# 候補の用例は語義ごとの「候補の箇所」に別に並べる（どれか1つに決めない）。
def all_tokens(d):
    return list(d['assignments']) + list(d.get('multi_assignments') or {})
def multi_of(d):
    return {k: [str(x) for x in m['senses']] for k, m in (d.get('multi_assignments') or {}).items()}
def fmt_cnt(x):
    # 按分で小数になり得る件数の表示：整数はカンマ区切り、小数は2桁まで（末尾の0は落とす）
    return f'{int(x):,}' if x == int(x) else f'{float(x):,.2f}'.rstrip('0').rstrip('.')
base = os.path.expanduser('~/workspace/bible-app/ntsdb')
src = os.path.expanduser('~/workspace/bible-app/ntsdb-src')
out_dir = os.path.expanduser('~/workspace/bible-app/2026-11-24-ngsd-dictionary/fulldict-edition')
BOOKS={40:'マタイ',41:'マルコ',42:'ルカ',43:'ヨハネ',44:'使徒',45:'ローマ',46:'Ⅰコリント',47:'Ⅱコリント',48:'ガラテヤ',49:'エペソ',50:'ピリピ',51:'コロサイ',52:'Ⅰテサロニケ',53:'Ⅱテサロニケ',54:'Ⅰテモテ',55:'Ⅱテモテ',56:'テトス',57:'ピレモン',58:'ヘブル',59:'ヤコブ',60:'Ⅰペテロ',61:'Ⅱペテロ',62:'Ⅰヨハネ',63:'Ⅱヨハネ',64:'Ⅲヨハネ',65:'ユダ',66:'黙示録'}
def ref(k): return f"{BOOKS[int(k[1:3])]} {int(k[3:6])}:{int(k[6:9])}"
def sortkey(lemma):
    s = unicodedata.normalize('NFD', lemma)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return s.replace('ς','σ').lower()
lemmas = []
for f in glob.glob(f'{base}/core/lemmas/*.json') + glob.glob(f'{base}/extended/lemmas/*.json'):
    lemmas.append(json.load(open(f)))
ident_raw = json.load(open(f'{base}/proper-nouns/identifications.json'))['entries']
ident_map = {}
ident_lemma = {}
for e in ident_raw.values():
    items = [(it.get('label_ja',''), it.get('refs',[])) for it in e.get('identifications',[]) if it.get('label_ja')]
    if items:
        ident_map[e['strong']] = items
        ident_lemma[e['strong']] = e['lemma']
BOOKCODE = {'MAT':40,'MRK':41,'LUK':42,'JHN':43,'ACT':44,'ROM':45,'1CO':46,'2CO':47,'GAL':48,'EPH':49,'PHP':50,'COL':51,'1TH':52,'2TH':53,'1TI':54,'2TI':55,'TIT':56,'PHM':57,'HEB':58,'JAS':59,'1PE':60,'2PE':61,'1JN':62,'2JN':63,'3JN':64,'JUD':65,'REV':66}
lemma_strongs = {d['strong'] for d in lemmas}
# #526 語源：Strong 番号キー。text をそのまま転記する（略語も含め書き換えない）。無い見出し語には何も出さない
etymology = json.load(open(f'{src}/public/assets/data/igsd/etymology.json'))
ety_count = 0
for strong, items in ident_map.items():
    if strong not in lemma_strongs:
        lemmas.append({'lemma': ident_lemma[strong], 'strong': strong, 'senses': [], 'assignments': {}})
# ── #532 代名詞と冠詞の同定型項目（語義を作らない。固有名詞の同定と同じ層） ──
# 対象：本文の class が pron／det のトークンのうち、その strong に辞典の見出し語（語義データ・固有名詞の同定）が無いもの。
# まとめる単位：本文の lemma（NFC）。見出しの Strong 番号は代表の番号（下の表）。表に無いレンマが出たら停止する（推測しない）。
# 本文：実在する形ごとに、格・数・性（本文データの値）と出現数（トークン単位）。形の大文字・小文字は「形」の行と同じく1つにまとめる。
PRON_STRONG = {'ὁ': 'G3588', 'ἐγώ': 'G1473', 'σύ': 'G4771', 'αὐτός': 'G846', 'οὗτος': 'G3778', 'ἐκεῖνος': 'G1565', 'ὅς': 'G3739', 'ὅστις': 'G3748', 'ὅσος': 'G3745', 'τίς': 'G5101', 'τις': 'G5100', 'ἑαυτοῦ': 'G1438', 'ἀλλήλων': 'G240', 'τοιοῦτος': 'G5108', 'κἀγώ': 'G2504'}
covered_strongs = lemma_strongs | set(ident_map)
pron_toks = collections.defaultdict(list)
for bf in sorted(glob.glob(f'{src}/public/bible_data/nt/*/*.json')):
    bd = json.load(open(bf))
    for t in (bd if isinstance(bd, list) else []):
        if isinstance(t, dict) and t.get('class') in ('pron', 'det') and t.get('strong') and t['strong'] not in covered_strongs:
            pron_toks[unicodedata.normalize('NFC', t['lemma'])].append(t)
for lm, toks in pron_toks.items():
    if lm not in PRON_STRONG: raise SystemExit(f'STOP: 代表の Strong 番号が決まっていない代名詞・限定詞のレンマ：{lm}（{len(toks)}件）')
    if PRON_STRONG[lm] in covered_strongs: raise SystemExit(f'STOP: 代表の Strong 番号が既存の見出し語と重なる：{lm} {PRON_STRONG[lm]}')
    lemmas.append({'lemma': lm, 'strong': PRON_STRONG[lm], 'senses': [], 'assignments': {}, 'pron_toks': toks})
lemmas.sort(key=lambda d: sortkey(d['lemma']))
lemma_of = {d['strong']: d['lemma'] for d in lemmas}
label_of = {}
for d in lemmas:
    for s in d['senses']:
        label_of[(d['strong'], str(s['id']))] = s['label']
# divided notes (frozen divided.json)
divided = json.load(open(f'{base}/divided/divided.json'))
div_by_sense = {}
for e in divided['entries']:
    toks = sorted(e.get('tokens', []), key=lambda k: (int(k[1:3]), int(k[3:6]), int(k[6:9])))
    refs_here = '、'.join(ref(k) for k in toks)
    if e['kind'] == 'reading':
        cands = '／'.join(r['ja'] for r in e['readings'])
        note = f"読みが分かれる：{cands}（{refs_here}）。理由：{e['reason']['ja']}"
    else:
        rival = e.get('rivalSense')
        rlabel = label_of.get((e['strong'], str(rival)), '')
        note = f"{refs_here} は語義{rival}「{rlabel}」とも読める。理由：{e['reason']['ja']}"
    div_by_sense[(e['strong'], str(e['sense']))] = note
# attested forms from CURRENT bible_data (extracted main)
forms_by_strong = collections.defaultdict(collections.Counter)
tok_by_key = {}  # #517：割り当てのキー（n+書2桁+章3桁+節3桁+語順3桁）→ トークン
for bf in glob.glob(f'{src}/public/bible_data/nt/*/*.json'):
    bd = json.load(open(bf))
    for t in (bd if isinstance(bd, list) else []):
        if isinstance(t, dict) and t.get('verseId') and t.get('tokenIndex'):
            tok_by_key[f"{t['verseId'][:-3]}{int(t['tokenIndex']):03d}"] = t
    def walk(o):
        if isinstance(o, dict):
            if o.get('text') and o.get('strong'):
                forms_by_strong[o['strong']][o['text']] += 1
            for v in o.values(): walk(v)
        elif isinstance(o, list):
            for v in o: walk(v)
    walk(bd)
def forms_line(strong):
    c = forms_by_strong.get(strong)
    if not c: return None
    merged = collections.Counter()
    display = {}
    for form, n in c.items():
        key = form[0].lower() + form[1:] if form and form[0].isupper() else form
        merged[key] += n
        if key not in display or n > c.get(display[key], 0): display[key] = form
    items = sorted(merged.items(), key=lambda kv: -kv[1])
    return '、'.join(f"{display[k]}({n})" for k, n in items)
# #532 同定型項目の本文（変化形の一覧）。並び：格（主格・属格・与格・対格・呼格）→数（単数・複数）→性（男性・女性・中性）、
# 同じ解釈の中では出現数の多い順。値の無い文法項目（人称代名詞の性など）は書かない。
CASE_JA = {'nominative': '主格', 'genitive': '属格', 'dative': '与格', 'accusative': '対格', 'vocative': '呼格'}
NUM_JA = {'singular': '単数', 'plural': '複数'}
GEN_JA = {'masculine': '男性', 'feminine': '女性', 'neuter': '中性'}
def pron_forms_html(toks):
    c = collections.Counter(); disp = collections.defaultdict(collections.Counter)
    for t in toks:
        g = (t.get('case') or '', t.get('number') or '', t.get('gender') or '')
        for v, tbl, what in zip(g, (CASE_JA, NUM_JA, GEN_JA), ('格', '数', '性')):
            if v and v not in tbl: raise SystemExit(f'STOP: 未知の{what}の値：{v}（{t.get("ref")}）')
        form = unicodedata.normalize('NFC', t['text'])
        key = form[0].lower() + form[1:] if form and form[0].isupper() else form
        c[(g, key)] += 1; disp[key][form] += 1
    def order(x, tbl): return list(tbl).index(x) if x in tbl else len(tbl)
    items = sorted(c.items(), key=lambda kv: (order(kv[0][0][0], CASE_JA), order(kv[0][0][1], NUM_JA), order(kv[0][0][2], GEN_JA), -kv[1], kv[0][1]))
    rows = []
    for (g, key), n in items:
        form = sorted(disp[key], key=lambda f: (-disp[key][f], f))[0]
        gram = '・'.join(tbl[v] for v, tbl in zip(g, (CASE_JA, NUM_JA, GEN_JA)) if v)
        rows.append(f'<span lang="grc">{html.escape(form)}</span>（{gram}）{n:,}回')
    return '<p class="forms">' + '、'.join(rows) + '</p>'
def pron_pos(toks):
    c = collections.Counter(); first = {}
    for t in sorted(toks, key=lambda t: int(t['globalIdx'])):
        c[t['class']] += 1; first.setdefault(t['class'], len(first))
    return POS[sorted(c, key=lambda x: (-c[x], first[x]))[0]]
pron_stats = {'entries': 0, 'tokens': 0}
# ── #517 品詞・件数・フレーズ ──
POS = {'noun': '名詞', 'adj': '形容詞', 'verb': '動詞', 'prep': '前置詞', 'conj': '接続詞', 'det': '限定詞', 'pron': '代名詞', 'adv': '副詞', 'ptcl': '添語', 'num': '数詞', 'intj': '間投詞'}  # 冊子（booklet-builder.js）の POS と同じ
def tokkey(k): return (int(k[1:3]), int(k[3:6]), int(k[6:9]), int(k[9:12]))
def pos_of(d):
    # 品詞：その見出し語に割り当てられた用例のトークンの class の最頻値（同数なら新約で先に出る class）。割り当てが無ければ出さない
    c = collections.Counter(); first = {}
    for k in sorted(all_tokens(d), key=tokkey):
        t = tok_by_key.get(k)
        if t is None: raise SystemExit(f'STOP: 割り当ての用例が本文に無い：{d["strong"]} {k}')
        cl = t.get('class') or ''
        c[cl] += 1; first.setdefault(cl, len(first))
    if not c: return ''
    cl = sorted(c, key=lambda x: (-c[x], first[x]))[0]
    return POS.get(cl, cl)
# 件数：ntsdb の index（語義の count・見出し語の total）。index は割り当てから作られる値なので、割り当ての集計と食い違えば停止する
index_path = f'{base}/index.json'
index_by_strong = {e['strong']: e for e in json.load(open(index_path))} if os.path.exists(index_path) else None
def counts_of(d):
    cnt = collections.Counter({k: Fraction(v) for k, v in collections.Counter(d['assignments'].values()).items()})
    for sids in multi_of(d).values():
        for x in sids: cnt[x] += Fraction(1, len(sids))
    total = len(all_tokens(d))
    if sum(cnt.values()) != total: raise SystemExit(f'STOP: 語義の按分件数の合計が用例数と一致しない：{d["strong"]}')
    if index_by_strong is not None and d['senses']:
        e = index_by_strong.get(d['strong'])
        if e is None: raise SystemExit(f'STOP: index に見出し語が無い：{d["strong"]}')
        ic = {str(s['id']): s['count'] for s in e['senses']}
        if e['total'] != total or any(abs(ic.get(str(s['id']), -1) - cnt.get(s['id'], 0)) > Fraction(1, 10000) for s in d['senses']):
            raise SystemExit(f'STOP: index の件数が割り当てと食い違う：{d["strong"]}')
        return ic, e['total']
    return {str(s['id']): cnt.get(s['id'], 0) for s in d['senses']}, total
def ref_ja(r):
    b, rest = r.split(' ', 1)
    return f"{BOOKS[BOOKCODE[b]]} {rest}"
def idiom_text(i):
    # フレーズの意味：gloss（{form, gloss, refs} の形）。旧い形（meaning／def）の項目はその文字列
    return i.get('gloss') or i.get('meaning') or i.get('def') or ''
# ── #518 代表例（冊子 public/app/pdf/booklet-builder.js の pickExamples・exampleHtml と同じ規則） ──
# 候補：その語義に割り当てた新約の用例の節。選び方：節本文の字数が最も短い節。同じ字数なら新約の書・章・節の順で最初の節。
# 節本文：その節のトークンを本文の順に「NFC の語形＋after（句読点）」とし、半角空白1つで連結した文字列。字数はコードポイント数。
# 表示：ギリシャ語本文の全文（その語義を割り当てた語をすべて太字）＋口語訳1955（アラインメントの区間を順に連結。太字の語を含む区間を太字）。
# アラインメントが読めない節は口語訳を付けない。割り当ての無い語義は何も出さない（静寂）。
def tok_text(t): return unicodedata.normalize('NFC', t['text']) + (t.get('after') or '')
verse_toks = collections.defaultdict(list)  # (書番号, 章, 節) → トークン（本文の順）
for t in tok_by_key.values():
    verse_toks[(int(t['verseId'][1:3]), int(t['chapter']), int(t['verse']))].append(t)
for v in verse_toks.values(): v.sort(key=lambda t: int(t['globalIdx']))
verse_len = {vk: len(' '.join(tok_text(t) for t in v)) for vk, v in verse_toks.items()}
CODE_OF = {n: c for c, n in BOOKCODE.items()}
_align_cache = {}
def align_segs(b, ch, v):
    if (b, ch) not in _align_cache:
        f = f'{src}/public/assets/data/alignment/JA1955/{CODE_OF[b]}/{ch}.json'
        al = json.load(open(f)) if os.path.exists(f) else None
        ok = al and al.get('translation') == 'JA1955' and al.get('book') == CODE_OF[b] and int(al.get('chapter', 0)) == ch and al.get('verses')
        _align_cache[(b, ch)] = al['verses'] if ok else {}
    x = _align_cache[(b, ch)].get(str(v))
    return x['segments'] if x and isinstance(x.get('segments'), list) else None
ex_stats = {'with': 0, 'none': 0, 'no_ja': 0}
def example_html(toks, cand=False):
    # #637：cand=True は候補（複数割り振り）の用例。確定した用例が無い語義にだけ使い、見出しを「候補として現れる箇所」にする
    if not toks:
        ex_stats['none'] += 1
        return ''
    by_verse = collections.defaultdict(set)
    for k in toks: by_verse[tokkey(k)[:3]].add(int(k[9:12]))
    vk = min(by_verse, key=lambda x: (verse_len[x], x))
    bold = by_verse[vk]
    vt = verse_toks[vk]
    if len([t for t in vt if int(t['tokenIndex']) in bold]) != len(bold): raise SystemExit(f'STOP: 代表例の該当語が節に無い：{vk}')
    gk = ' '.join(f'<b>{html.escape(tok_text(t))}</b>' if int(t['tokenIndex']) in bold else html.escape(tok_text(t)) for t in vt)
    segs = align_segs(*vk)
    ja = ''
    if segs:
        ja = '<span class="exja">' + ''.join(f'<b>{html.escape(sg["t"])}</b>' if any(k in bold for k in (sg.get('tokens') or [])) else html.escape(sg['t']) for sg in segs) + '</span>'
    else:
        ex_stats['no_ja'] += 1
    ex_stats['with'] += 1
    return f'<span class="ex"><span class="k">{"候補として現れる箇所" if cand else "代表例"}</span> <span class="exref">{BOOKS[vk[0]]} {vk[1]}:{vk[2]}</span> <span class="gk" lang="grc">{gk}</span>{ja}</span>'
def grouped_refs(toks):
    by_book = collections.OrderedDict()
    for k in toks:
        by_book.setdefault(int(k[1:3]), []).append(f"{int(k[3:6])}:{int(k[6:9])}")
    return '；'.join(f"{BOOKS[b]} {', '.join(vs)}" for b, vs in by_book.items())
total_senses = sum(len(d['senses']) for d in lemmas)
total_assign = sum(len(all_tokens(d)) for d in lemmas)
total_multi = sum(len(d.get('multi_assignments') or {}) for d in lemmas)
parts = ['''<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><style>
@page { size: A4; margin: 14mm; }
body { font-family: "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif CJK JP", serif; font-size: 9.5pt; line-height: 1.45; column-count: 2; column-gap: 8mm; margin: 0; }
.title { text-align: center; margin: 55mm 0 0 0; }
.title h1 { font-size: 15pt; font-weight: 600; letter-spacing: 0.35em; margin: 0 0 14mm 0; }
.title .sub { font-size: 26pt; font-weight: bold; margin: 0 0 4mm 0; }
.title .subtitle { font-size: 11.5pt; color: #555; margin: 0 0 16mm 0; }
.title .ed { font-size: 12.5pt; margin: 0 0 6mm 0; }
.title .src { font-size: 10.5pt; color: #333; line-height: 1.7; }
.entry { break-inside: avoid; margin-bottom: 3.2mm; }
h2 { font-size: 12pt; margin: 0 0 1mm 0; }
h2 .strong { font-size: 8.5pt; color: #555; font-weight: normal; }
.sense { margin: 0 0 1.2mm 0; }
.sense .marker { font-size: 7.5pt; color: #777; }
.sense .label { font-weight: bold; }
.refs { font-size: 8pt; color: #333; }
.ident { font-size: 9pt; }
.forms { font-size: 8.5pt; color: #333; margin: 0 0 1.2mm 0; }
.ety { font-size: 8.5pt; color: #333; margin: 0 0 1.2mm 0; }
.ety .k { font-size: 7.5pt; color: #777; }
.divided { font-size: 8.5pt; color: #333; }
.idioms { margin: 0 0 1.2mm 0; }
.idioms .k { font-size: 7.5pt; color: #777; }
</style></head><body>''']
title_html = '''<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><style>
@page { size: A4; margin: 14mm; }
body { font-family: "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif CJK JP", serif; margin: 0; }
.title { text-align: center; margin: 55mm 0 0 0; }
.title h1 { font-size: 15pt; font-weight: 600; letter-spacing: 0.35em; margin: 0 0 14mm 0; }
.title .sub { font-size: 26pt; font-weight: bold; margin: 0 0 4mm 0; }
.title .subtitle { font-size: 11.5pt; color: #555; margin: 0 0 16mm 0; }
.title .ed { font-size: 12.5pt; margin: 0 0 6mm 0; }
.title .src { font-size: 10.5pt; color: #333; line-height: 1.7; }
</style></head><body>''' + f'''<div class="title"><h1>NTSJA</h1><p class="sub">新約聖書ギリシア語辞典</p><p class="subtitle">全用例に語義を割り当てた日本語辞書</p><p class="ed">2026年版</p></div></body></html>'''
open(f'{out_dir}/title.html', 'w').write(title_html)
sense_count = 0
count_sum = 0
idiom_count = 0
LETTER_NAMES = {'α': ('Α', 'ἄλφα'), 'β': ('Β', 'βῆτα'), 'γ': ('Γ', 'γάμμα'), 'δ': ('Δ', 'δέλτα'), 'ε': ('Ε', 'ἒψιλον'), 'ζ': ('Ζ', 'ζῆτα'), 'η': ('Η', 'ἦτα'), 'θ': ('Θ', 'θῆτα'), 'ι': ('Ι', 'ἰῶτα'), 'κ': ('Κ', 'κάππα'), 'λ': ('Λ', 'λάμβδα'), 'μ': ('Μ', 'μῦ'), 'ν': ('Ν', 'νῦ'), 'ξ': ('Ξ', 'ξῖ'), 'ο': ('Ο', 'οὖ'), 'π': ('Π', 'πεῖ'), 'ρ': ('Ρ', 'ῥῶ'), 'σ': ('Σ', 'σῖγμα'), 'τ': ('Τ', 'ταῦ'), 'υ': ('Υ', 'ὖ'), 'φ': ('Φ', 'φῖ'), 'χ': ('Χ', 'χῖ'), 'ψ': ('Ψ', 'ψῖ'), 'ω': ('Ω', 'ὦ μέγα')}
cur_letter = None
for d in lemmas:
    strong = d['strong']
    L = sortkey(d['lemma'])[:1]
    if L != cur_letter:
        if cur_letter is not None: parts.append('</div></section>')
        cap, lname = LETTER_NAMES.get(L, (L.upper(), ''))
        parts.append(f'<section class="lettergroup"><div class="letterhead"><span class="cap">{cap}</span><span class="lname">{lname}</span></div><div class="cols">')
        cur_letter = L
    if d.get('pron_toks'):
        toks = d['pron_toks']
        pron_stats['entries'] += 1; pron_stats['tokens'] += len(toks)
        parts.append(f'<div class="entry"><h2>{html.escape(d["lemma"])} <span class="strong">{strong}</span> <span class="strong">{pron_pos(toks)}　新約 {len(toks):,}回</span></h2>')
        parts.append(pron_forms_html(toks))
        parts.append('</div>')
        continue
    if d['senses']:
        sense_cnt, total = counts_of(d)
        count_sum += total
        pos = pos_of(d)
        meta = f' <span class="strong">{pos + "　" if pos else ""}新約 {total:,}回</span>'
    else:
        sense_cnt, meta = {}, ''
    parts.append(f'<div class="entry"><h2>{html.escape(d["lemma"])} <span class="strong">{strong}</span>{meta}</h2>')
    ety = etymology.get(strong)
    if ety and ety.get('text'):
        ety_count += 1
        parts.append(f'<p class="ety"><span class="k">語源</span> {html.escape(ety["text"])}</p>')
    fl = forms_line(strong)
    if fl:
        parts.append(f'<p class="forms">形：{html.escape(fl)}</p>')
    idt = ident_map.get(strong)
    if idt:
        for label, refs in idt:
            byb = collections.OrderedDict()
            for r in refs:
                b, rest = r.split(' '); ch, vs = rest.split(':')
                byb.setdefault(BOOKCODE[b], []).append(f"{int(ch)}:{int(vs)}")
            rtxt = '；'.join(f"{BOOKS[b]} {', '.join(vs)}" for b, vs in byb.items())
            parts.append(f'<p class="ident">{html.escape(label)}<br><span class="refs">{rtxt}</span></p>')
    by_sense = {}
    for k, v in d['assignments'].items():
        by_sense.setdefault(v, []).append(k)
    cand_by_sense = {}
    for k, sids in multi_of(d).items():
        for x in sids: cand_by_sense.setdefault(x, []).append(k)
    for s in d['senses']:
        sense_count += 1
        toks = sorted(by_sense.get(s['id'], []), key=lambda k: (int(k[1:3]), int(k[3:6]), int(k[6:9])))
        refs = grouped_refs(toks)
        refs_html = f'<span class="ex"><span class="k">出現箇所</span> <span class="refs">{refs}</span></span>' if refs else '<span class="refs"></span>'
        ctoks = sorted(cand_by_sense.get(s['id'], []), key=lambda k: (int(k[1:3]), int(k[3:6]), int(k[6:9])))
        if ctoks:
            # 複数割り振りの用例：この語義は候補の1つ（確定ではない）。件数は按分で数えている
            refs_html += f'<br><span class="ex"><span class="k">候補の箇所</span> <span class="refs">{grouped_refs(ctoks)}</span></span>'
        p = f'<p class="sense"><span class="marker">〔{strong}-{s["id"]}〕</span> <span class="label">{s["id"]}. {html.escape(s["label"])}</span> <span class="cnt">{fmt_cnt(sense_cnt[str(s["id"])])}回</span> {html.escape(s["def"])}{example_html(toks) or (example_html(ctoks, cand=True) if ctoks else "") or "<br>"}{refs_html}'
        note = div_by_sense.get((strong, str(s['id'])))
        if note:
            p += f'<br><span class="divided">{html.escape(note)}</span>'
        p += '</p>'
        parts.append(p)
    if d.get('idioms'):
        idiom_count += 1
        rows = []
        for i in d['idioms']:
            refs_i = i.get('refs') or []
            rows.append(f'<span lang="grc">{html.escape(unicodedata.normalize("NFC", i["form"]))}</span>　{html.escape(idiom_text(i))}' + (f' <span class="refs">（{"、".join(ref_ja(r) for r in refs_i)}）</span>' if refs_i else ''))
        parts.append(f'<p class="idioms"><span class="k">フレーズ</span> ' + '<br>'.join(rows) + '</p>')
    parts.append('</div>')
if cur_letter is not None: parts.append('</div></section>')
parts.append('</body></html>')
open(f'{out_dir}/fulldict-ja.html', 'w').write('\n'.join(parts))
print('entries:', len(lemmas), '| senses:', sense_count, '| assignments:', total_assign, f'(single {total_assign - total_multi} + multi {total_multi})', '| divided notes:', len(div_by_sense))
print('examples:', ex_stats['with'], '| senses without example:', ex_stats['none'], '| examples without JA1955:', ex_stats['no_ja'])
print('etymology lines:', ety_count, '| etymology.json entries:', len(etymology))
print('pronoun/article entries (#532):', pron_stats['entries'], '| tokens:', f"{pron_stats['tokens']:,}", '| ' + '、'.join(f"{d['lemma']} {len(d['pron_toks'])}" for d in lemmas if d.get('pron_toks')))
# 分布の合計：全見出し語の語義別件数（按分）の合計 ＝ 用例数の合計（語義を持つ見出し語）。食い違えば停止する
dist_sum = sum(sum(counts_of(d)[0].values()) for d in lemmas if d['senses'] and not d.get('pron_toks'))
if abs(dist_sum - count_sum) > 1e-6: raise SystemExit(f'STOP: 語義別件数の合計 {float(dist_sum)} が用例数の合計 {count_sum} と一致しない')
print('distribution (sum of sense counts):', f'{float(dist_sum):,.4f}', '= counts (sum of totals)' if abs(dist_sum - count_sum) <= 1e-6 else '')
print('counts (sum of totals):', count_sum, '| idioms entries:', idiom_count, '| index:', 'used' if index_by_strong is not None else 'not found (counted from assignments)')
