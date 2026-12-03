# build-gift.py — アンケートお礼版（頻度100回以上の語）の生成
# build-edition.py の派生。対象レンマ（GIFT 集合）は ntsdb v0.4.0 の割り当て件数で実測した153語（553語義・62,474件）。
# 使い方: python3 build-gift.py で gift-title.html / gift-entries.html を出し、Chromium で印刷して pdfunite で合わせる（NTSJA-2026-freq100.pdf、103ページ）。
import json, glob, os, re, unicodedata, html, collections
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
for strong, items in ident_map.items():
    if strong not in lemma_strongs:
        lemmas.append({'lemma': ident_lemma[strong], 'strong': strong, 'senses': [], 'assignments': {}})
lemmas.sort(key=lambda d: sortkey(d['lemma']))
GIFT = {'G1093', 'G2222', 'G40', 'G2147', 'G1161', 'G2250', 'G3754', 'G906', 'G1063', 'G1097', 'G1410', 'G2596', 'G3686', 'G2443', 'G1135', 'G3326', 'G1325', 'G2316', 'G3303', 'G2983', 'G2919', 'G1520', 'G3756', 'G2192', 'G4983', 'G1125', 'G3870', 'G5456', 'G611', 'G243', 'G1577', 'G3101', 'G3598', 'G1417', 'G3761', 'G4172', 'G5207', 'G1487', 'G3752', 'G2531', 'G863', 'G3753', 'G1437', 'G1411', 'G5119', 'G649', 'G4561', 'G165', 'G25', 'G4314', 'G5495', 'G1537', 'G4160', 'G2889', 'G4413', 'G2064', 'G4396', 'G3793', 'G1492', 'G5228', 'G2532', 'G142', 'G3361', 'G225', 'G3551', 'G3762', 'G3568', 'G3650', 'G2564', 'G435', 'G3708', 'G2193', 'G2228', 'G191', 'G1525', 'G3498', 'G4102', 'G2992', 'G5610', 'G3441', 'G5037', 'G2288', 'G599', 'G3004', 'G444', 'G1909', 'G80', 'G4459', 'G3956', 'G1484', 'G5590', 'G2309', 'G5315', 'G2398', 'G575', 'G1391', 'G4183', 'G935', 'G3844', 'G3779', 'G4198', 'G1453', 'G2570', 'G1519', 'G2400', 'G5087', 'G1401', 'G3962', 'G235', 'G5259', 'G302', 'G565', 'G3767', 'G1831', 'G4012', 'G1849', 'G2588', 'G5485', 'G3056', 'G1223', 'G32', 'G991', 'G2198', 'G3306', 'G450', 'G18', 'G2041', 'G4982', 'G4862', 'G1096', 'G749', 'G26', 'G2476', 'G281', 'G2453', 'G932', 'G3788', 'G1163', 'G4151', 'G1722', 'G2962', 'G3860', 'G5613', 'G2980', 'G3195', 'G2212', 'G266', 'G4100', 'G2258', 'G3173', 'G3772', 'G3624', 'G3825'}
lemmas = [d for d in lemmas if d['strong'] in GIFT]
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
for bf in glob.glob(f'{src}/public/bible_data/nt/*/*.json'):
    bd = json.load(open(bf))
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
def grouped_refs(toks):
    by_book = collections.OrderedDict()
    for k in toks:
        by_book.setdefault(int(k[1:3]), []).append(f"{int(k[3:6])}:{int(k[6:9])}")
    return '；'.join(f"{BOOKS[b]} {', '.join(vs)}" for b, vs in by_book.items())
total_senses = sum(len(d['senses']) for d in lemmas)
total_assign = sum(len(d['assignments']) for d in lemmas)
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
.divided { font-size: 8.5pt; color: #333; }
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
</style></head><body>''' + f'''<div class="title"><h1>NTSJA</h1><p class="sub">新約聖書ギリシア語辞典</p><p class="subtitle">全用例に語義を割り当てた日本語辞書</p><p class="ed">2026年版</p><p class="src">100回以上登場する語、全部<br>153語・553語義（2026年版からの抜粋）</p></div></body></html>'''
open(f'{out_dir}/gift-title.html', 'w').write(title_html)
sense_count = 0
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
    parts.append(f'<div class="entry"><h2>{html.escape(d["lemma"])} <span class="strong">{strong}</span></h2>')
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
    for s in d['senses']:
        sense_count += 1
        toks = sorted(by_sense.get(s['id'], []), key=lambda k: (int(k[1:3]), int(k[3:6]), int(k[6:9])))
        refs = grouped_refs(toks)
        p = f'<p class="sense"><span class="marker">〔{strong}-{s["id"]}〕</span> <span class="label">{s["id"]}. {html.escape(s["label"])}</span> {html.escape(s["def"])}<br><span class="refs">{refs}</span>'
        note = div_by_sense.get((strong, str(s['id'])))
        if note:
            p += f'<br><span class="divided">{html.escape(note)}</span>'
        p += '</p>'
        parts.append(p)
    parts.append('</div>')
if cur_letter is not None: parts.append('</div></section>')
parts.append('</body></html>')
open(f'{out_dir}/gift-entries.html', 'w').write('\n'.join(parts))
print('entries:', len(lemmas), '| senses:', sense_count, '| assignments:', total_assign, '| divided notes:', len(div_by_sense))
