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
# ページ以降だけを探す（以前は見出し語の綴りを全ページから探しており、前付けや他項目の同じ綴りに
# 先に当たって Ρ・Τ が誤ったページになっていた）。
# pdftotext は語頭の気息記号付き大文字を別フラグメントとして落とすことがある
# （例：Ῥαάβ が「αάβ G4460」と抽出される）。このため、アクセント・気息記号を除いた小文字形で、
# 語頭1文字を除いた綴り＋Strong番号の並びを照合する（Strong番号が手がかり）。
def fold(s):
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return re.sub(r'\s+', ' ', s.replace('ς', 'σ').lower())
fold_pages = [fold(pg) for pg in pages]
prev = 5
for L in sorted(first_of_letter, key=lambda c: ('αβγδεζηθικλμνξοπρστυφχψω'.find(c) % 99, c)):
    d = first_of_letter[L]
    if nums['L:' + L] is None:
        st = re.escape(d['strong'].lower())
        # 1) 綴り（語頭1文字を除く）＋Strong番号。2) 見つからなければ Strong 番号だけ
        # （Ἰάϊρος G2383 は「ά ρος G2383」と崩れ、綴りでは一致しない）。語義マーカー〔G…-n〕内の番号は除く。
        pats = [re.compile(re.escape(fold(d['lemma'])[1:] + ' ') + st + r'(?![0-9a-z+])'),
                re.compile(r'(?<![0-9a-z+〔\-])(?<!〔 )' + st + r'(?![0-9a-z+\-])')]
        for pat_h in pats:
            for i in range(prev, len(fold_pages) + 1):
                if pat_h.search(fold_pages[i - 1]):
                    nums['L:' + L] = i
                    break
            if nums['L:' + L] is not None: break
    if nums['L:' + L] is not None: prev = nums['L:' + L]
nums['body'] = nums.get('L:α')
for i, pg in enumerate(pages, 1):
    if nums.get('L:ω') and i > nums['L:ω'] and '日本語索引' in pg:
        nums['index'] = i
        break
json.dump(nums, open(f'{ED}/toc-numbers.json', 'w'), ensure_ascii=False, indent=1)
json.dump(spi, open(f'{ED}/sense-page-index.json', 'w'), ensure_ascii=False)
print(f'scan: senses {len(spi)} | body p.{nums.get("body")} | index p.{nums.get("index")} | letters ok: {all(nums.get("L:" + k) for k in "αβγδεζηθικλμνξοπρστυφχψω")}')
