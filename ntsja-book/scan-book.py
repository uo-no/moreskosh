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
def nfc(s): return unicodedata.normalize('NFC', s)
# 語義を持たない見出し語（固有名詞のみ）で始まる文字は、語義マーカーで位置を測れない。
# 見出し「見出し語 Strong番号」（本文の h2）をページ内で探す。さらに文字の順に、直前の文字の
# ページ以降だけを探す（以前は見出し語の綴り（アクセント除去）を全ページの語句から探しており、
# 前付けや他項目に現れる同じ綴りに先に当たって、Ρ・Τ が誤ったページになっていた）。
norm_pages = [re.sub(r'\s+', ' ', nfc(pg)) for pg in pages]
prev = 5
for L in sorted(first_of_letter, key=lambda c: ('αβγδεζηθικλμνξοπρστυφχψω'.find(c) % 99, c)):
    d = first_of_letter[L]
    if nums['L:' + L] is None:
        head = nfc(f"{d['lemma']} {d['strong']}")
        for i in range(prev, len(norm_pages) + 1):
            if head in norm_pages[i - 1]:
                nums['L:' + L] = i
                break
    if nums['L:' + L] is not None: prev = nums['L:' + L]
nums['body'] = nums.get('L:α')
for i, pg in enumerate(pages, 1):
    if nums.get('L:ω') and i > nums['L:ω'] and '日本語索引' in pg:
        nums['index'] = i
        break
json.dump(nums, open(f'{ED}/toc-numbers.json', 'w'), ensure_ascii=False, indent=1)
json.dump(spi, open(f'{ED}/sense-page-index.json', 'w'), ensure_ascii=False)
print(f'scan: senses {len(spi)} | body p.{nums.get("body")} | index p.{nums.get("index")} | letters ok: {all(nums.get("L:" + k) for k in "αβγδεζηθικλμνξοπρστυφχψω")}')
