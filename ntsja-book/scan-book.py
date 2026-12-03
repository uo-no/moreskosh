import subprocess, re, json, glob, unicodedata, os, sys
ED = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.expanduser('~/workspace/bible-app/ntsdb')
pdf = sys.argv[1] if len(sys.argv) > 1 else f'{ED}/book-pass1.pdf'
out = subprocess.run(['pdftotext', pdf, '-'], capture_output=True, text=True).stdout
pages = out.split('\f')
nums = {}
for i, pg in enumerate(pages, 1):
    if 'この辞書について' in pg and 'about' not in nums: nums['about'] = i
    if '作り方' in pg and 'method' not in nums: nums['method'] = i
nums['sources'] = nums.get('about')
spi = {}
pat = re.compile(r'〔\s*(G[0-9a-z+]+)\s*-\s*([0-9]+)\s*〕')
for i, pg in enumerate(pages, 1):
    for m in pat.finditer(pg):
        spi[f'{m.group(1)}:{m.group(2)}'] = i
lemmas = []
for f in glob.glob(f'{BASE}/core/lemmas/*.json') + glob.glob(f'{BASE}/extended/lemmas/*.json'):
    lemmas.append(json.load(open(f)))
ident_raw = json.load(open(f'{BASE}/proper-nouns/identifications.json'))['entries']
strongs = {d['strong'] for d in lemmas}
for e in ident_raw.values():
    if [it for it in e.get('identifications', []) if it.get('label_ja')] and e['strong'] not in strongs:
        lemmas.append({'lemma': e['lemma'], 'strong': e['strong'], 'senses': []})
def sortkey(lemma):
    s = unicodedata.normalize('NFD', lemma)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return s.replace('ς', 'σ').lower()
lemmas.sort(key=lambda d: sortkey(d['lemma']))
first_of_letter = {}
for d in lemmas:
    L = sortkey(d['lemma'])[:1]
    if L not in first_of_letter: first_of_letter[L] = d
for L, d in first_of_letter.items():
    senses = d.get('senses') or []
    nums['L:' + L] = spi.get(f"{d['strong']}:{min(s['id'] for s in senses)}") if senses else None
def strip(s):
    s = unicodedata.normalize('NFD', s)
    return ''.join(c for c in s if not unicodedata.combining(c)).replace('ς', 'σ')
for L, d in first_of_letter.items():
    if nums['L:' + L] is None:
        t = strip(d['lemma'])
        for i, pg in enumerate(pages, 1):
            if i >= 5 and t in strip(pg):
                nums['L:' + L] = i
                break
nums['body'] = nums.get('L:α')
for i, pg in enumerate(pages, 1):
    if nums.get('L:ω') and i > nums['L:ω'] and '日本語索引' in pg:
        nums['index'] = i
        break
json.dump(nums, open(f'{ED}/toc-numbers.json', 'w'), ensure_ascii=False, indent=1)
json.dump(spi, open(f'{ED}/sense-page-index.json', 'w'), ensure_ascii=False)
print(f'scan: senses {len(spi)} | body p.{nums.get("body")} | index p.{nums.get("index")} | letters ok: {all(nums.get("L:" + k) for k in "αβγδεζηθικλμνξοπρστυφχψω")}')
