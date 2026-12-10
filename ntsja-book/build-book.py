import json, glob, os, re, sys, unicodedata, html
ED = os.path.expanduser('~/workspace/bible-app/2026-11-24-ngsd-dictionary/fulldict-edition')
BASE = os.path.expanduser('~/workspace/bible-app/ntsdb')
MINCHO = '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif CJK JP", "Noto Serif", serif'
GOTHIC = '"Hiragino Sans", "Noto Sans JP", "Noto Sans CJK JP", sans-serif'

def extract_body(path):
    t = open(path).read()
    return t[t.find('<body>') + 6:t.rfind('</body>')]

CSS = f'''<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><style>
@page {{ size: A4; margin: 22mm; @bottom-center {{ content: counter(page); font-size: 9pt; color: #666; font-family: {GOTHIC}; }} }}
@page :first {{ @bottom-center {{ content: none; }} }}
body {{ font-family: {MINCHO}; font-size: 10.5pt; line-height: 1.7; margin: 0; color: #111; }}
.title {{ text-align: center; margin: 58mm 0 0 0; page-break-after: always; }}
.title h1 {{ font-size: 15pt; font-weight: 600; letter-spacing: 0.35em; margin: 0 0 14mm 0; }}
.title .sub {{ font-size: 26pt; font-weight: bold; margin: 0 0 4mm 0; }}
.title .subtitle {{ font-size: 11.5pt; color: #555; margin: 0 0 16mm 0; }}
.title .ed {{ font-size: 12.5pt; margin: 0; }}
.fm h2 {{ font-family: {GOTHIC}; font-size: 20pt; margin: 0 0 5mm 0; }}
.fm h3 {{ font-family: {GOTHIC}; font-size: 13.5pt; margin: 7mm 0 2mm 0; }}
.fm p {{ margin: 0 0 2.6mm 0; }}
.fm .src p {{ margin: 0 0 1.4mm 0; }}
.stats {{ display: flex; gap: 12mm; margin: 5mm 0 6mm 0; }}
.stat .num {{ font-size: 23pt; font-weight: bold; line-height: 1.2; }}
.stat .lab {{ font-size: 9.5pt; color: #555; }}
.newpage {{ page-break-before: always; }}
.tocrow {{ display: flex; align-items: flex-end; margin: 0 0 1.6mm 0; }}
.tocrow .dots {{ flex: 1; border-bottom: 1px dotted #999; margin: 0 2mm 1.4mm 2mm; }}
.tocrow .pg {{ min-width: 10mm; text-align: right; }}
table.letters {{ border-collapse: collapse; width: calc(100% - 8mm); margin: 2mm 0 0 8mm; }}
.toc {{ line-height: 2.1; }}
.toc .tocrow {{ margin-bottom: 2.4mm; }}
.toc table.letters td {{ padding: 1.2mm 0; }}
table.letters td {{ padding: 0.5mm 0; width: 12%; }}
table.letters td.pg {{ text-align: right; padding-right: 6mm; width: 13%; }}
.cols {{ column-count: 2; column-gap: 9mm; }}
.lettergroup {{ break-before: page; }}
.letterhead {{ display: flex; align-items: baseline; gap: 6mm; border-bottom: 0.6mm solid #111; padding-bottom: 2.5mm; margin-bottom: 5mm; }}
.letterhead .cap {{ font-size: 34pt; font-weight: bold; line-height: 1; }}
.letterhead .lname {{ font-size: 12pt; color: #555; }}
.entry {{ break-inside: avoid; margin-bottom: 3.6mm; }}
.entry h2 {{ font-size: 13pt; margin: 0 0 1mm 0; }}
.entry h2 .strong {{ font-size: 9pt; color: #555; font-weight: normal; }}
.sense {{ margin: 0 0 1.4mm 0; }}
.sense .marker {{ font-size: 8pt; color: #777; }}
.sense .label {{ font-weight: bold; }}
.refs {{ font-size: 9pt; color: #333; line-height: 1.55; }}
.ident {{ font-size: 10pt; }}
.forms {{ font-size: 9.5pt; color: #333; margin: 0 0 1.4mm 0; }}
.ety {{ font-size: 9.5pt; color: #333; margin: 0 0 1.4mm 0; }}
.ety .k {{ font-size: 8pt; color: #777; }}
.divided {{ font-size: 9.5pt; color: #333; }}
.sense .cnt {{ font-size: 8pt; color: #555; }}
.idioms {{ margin: 0 0 1.4mm 0; }}
.idioms .k {{ font-size: 8pt; color: #777; }}
.sense .ex {{ display: block; margin: 0.4mm 0 0.4mm 0; font-size: 9pt; line-height: 1.5; }}
.sense .ex .k {{ font-size: 8pt; color: #777; }}
.sense .ex .exref {{ font-size: 8pt; color: #555; }}
.sense .ex .exja {{ display: block; }}
.indexwrap {{ column-count: 3; column-gap: 6mm; font-size: 8.5pt; line-height: 1.5; }}
.indexwrap h1 {{ font-family: {GOTHIC}; font-size: 14pt; column-span: all; margin: 0 0 4mm 0; }}
.indexwrap h2 {{ font-family: {GOTHIC}; font-size: 10.5pt; margin: 2.5mm 0 1mm 0; break-after: avoid; }}
.idx {{ break-inside: avoid; margin: 0 0 0.8mm 0; }}
.idx b {{ font-weight: bold; }}
.rd {{ color: #555; font-size: 7.5pt; }}
.tg {{ color: #333; }}
.pg2 {{ color: #777; }}
</style></head><body>'''

ABOUT = '''<div class="fm">
<h2>この辞書について</h2>
<div class="stats">
<div class="stat"><div class="num">5,349</div><div class="lab">見出し語</div></div>
<div class="stat"><div class="num">7,062</div><div class="lab">語義</div></div>
<div class="stat"><div class="num">97,165</div><div class="lab">語義を割り当てた用例</div></div>
</div>
<p>この辞書は、NTSDB（New Testament Sense Database）2026年版（データ v0.5.1、日本語版 v1.0.1）から作られています。NTSDB は新約聖書の言葉の語義を全用例に割り当てたデータベースで、本書（NTSJA）はそれを日本語の辞書にまとめたものです。新約の全用例は約13万8千件。そのうち 97,165 件が、語義割り当ての対象です。固有名詞には語義ではなく同定を、代名詞と冠詞には文法の形と出現数を示しています。ウェブサイトのデータはその後も更新されるため、この辞書の内容が最新の状態と異なる場合があります。</p>
<p>割り当てはこのデータベースの判断であり、読み手の判断を置き換えるものではありません。その代わり、判断が分かれる箇所では競合する候補と理由を示します。語の読みが分かれる箇所では競合する候補を示します。指示対象などが開かれている箇所は、定義の中でその旨を示します。</p>
<p>語義の確定は Abbott-Smith と用例分析を基礎とし、判断の分かれる箇所では BDAG を参照して照合しました。語義ラベルと定義はすべて本プロジェクトの独自記述で、BDAG の本文は含みません。</p>
<h3>出典</h3>
<div class="src">
<p>ギリシャ語本文：SBL Greek New Testament（SBLGNT、Society of Biblical Literature／Logos Bible Software）</p>
<p>解析データ（Louw-Nida の番号、英語 gloss、文の中での役割など）：MACULA Greek Linguistic Datasets（Biblica、CC BY 4.0）</p>
<p>語義区分の出発点：G. Abbott-Smith『A Manual Greek Lexicon of the New Testament』（パブリックドメイン）</p>
<p>語源注記は Abbott-Smith による。</p>
<p>七十人訳・使徒教父の用例の対応付け：GLAUx（CC BY-SA 4.0）</p>
<p>判断の分かれる箇所で参照：BDAG『A Greek-English Lexicon of the New Testament and Other Early Christian Literature』（参照のみで、データの転用はしていません）</p>
</div>
<h3>生成と利用について</h3>
<div class="src">
<p>本書の生成スクリプト（Python）と仕様書は公開しています。https://github.com/uo-no/moreskosh/tree/main/ntsja-book<br>データ（NTSDB）の利用は、NTSDB のライセンスに従います。</p>
</div>
</div>'''

METHOD = '''<div class="fm newpage">
<h2>作り方</h2>
<p>この辞書の語義と割り当ては、既存の辞書 Abbott-Smith の語義区分を出発点に、新約の全用例を材料にして作りました。どの区分の意味でもうまく説明できない用例があれば、用例の方を無理に当てはめるのではなく、区分の方を見直します。違う意味が混ざっている区分は分け、重なっている区分は1つにまとめ、Abbott-Smith にはあっても新約聖書ではその意味で使われていない区分は、語義として載せません。</p>
<p>割り当ての対象は97,165件です（固有名詞・冠詞・代名詞は含みません。これらは意味ではなく何を指すかを示す識別項目として、別に扱います）。</p>
<p>頻度51回以上の274語（71,155件）は、著者自身が判定しました。判定の単位は主に Louw-Nida の番号ごとのグループです。同じ定型の用例は同じ語義に揃え、並行箇所と扱いを揃えます。文脈によるニュアンスの違いだけでは語義を分けず、定義の注に記します。</p>
<p>頻度50回以下の語の用例26,010件は、基準を示せる規則で割り当てました。材料は、各用例に付いた Louw-Nida の番号と、MACULA（新約本文の解析データ）が付けた英語 gloss（訳語）と文の中での役割などで、日本語の訳語は判定の材料に使いません。決め方は、直接的な根拠から間接的な根拠へ順番に当て、最初に当てはまったもので決めます。どの決め方で決まったかは、1件ごとに記録が残ります。</p>
<p>決め切れない用例は、無理に1つに決めず、複数の候補として示します。単一の語義に確定したものは20,668件、複数の候補を出したものは5,342件、未割り当ては0件です。語義ごとの件数を出すときは、候補の数で割って数えます（候補が2つなら、0.5件ずつとして数えます）。候補として示した用例も含めて、「割り当てた数＋候補の数＝その語の出現総数」が合っていることをプログラムで確認するので、決まらなかった用例が黙って消えることはありません。</p>
<p>判断が分かれる箇所については、競合する候補と、その理由を記した一覧（63項目・91件）を別に示します。語の読みが分かれる箇所では競合する候補を示します。指示対象などが開かれている箇所は、定義の中でその旨を示します。</p>
<p>代名詞と冠詞（限定詞）は語義を分けず、見出しと文法の形と出現数だけを示します。</p>
<p>各語義には、その語義で使われた箇所から一つを代表例として、ギリシャ語本文と口語訳を併記しています。代表例は本文の短い節から選んでいます。太字は、その見出し語とそれに対応する日本語の部分です。代表例の下の「出現箇所」には、その語義の箇所をすべて挙げています。同じ節に2回現れる場合は、箇所も2回並びます。</p>
</div>'''

def toc_html(nums):
    def n(k):
        v = nums.get(k)
        return '―' if v is None else str(v)
    letters = [('α','Α'),('β','Β'),('γ','Γ'),('δ','Δ'),('ε','Ε'),('ζ','Ζ'),('η','Η'),('θ','Θ'),('ι','Ι'),('κ','Κ'),('λ','Λ'),('μ','Μ'),('ν','Ν'),('ξ','Ξ'),('ο','Ο'),('π','Π'),('ρ','Ρ'),('σ','Σ'),('τ','Τ'),('υ','Υ'),('φ','Φ'),('χ','Χ'),('ψ','Ψ'),('ω','Ω')]
    rows = ''
    for i in range(12):
        (k1, c1), (k2, c2) = letters[i], letters[i + 12]
        rows += f'<tr><td>{c1}</td><td class="pg">{n("L:" + k1)}</td><td>{c2}</td><td class="pg">{n("L:" + k2)}</td></tr>'
    def row(label, key):
        return f'<div class="tocrow"><span>{label}</span><span class="dots"></span><span class="pg">{n(key)}</span></div>'
    return ('<div class="fm newpage toc"><h2>目次</h2>'
            + row('この辞書について', 'about') + row('出典', 'sources') + row('作り方', 'method')
            + row('本文', 'body') + f'<table class="letters">{rows}</table>'
            + row('日本語索引', 'index') + '</div>')

def index_html(spi):
    rev = json.load(open(f'{BASE}/reverse/reverse-ja.json'))['headwords']
    readings = json.load(open(f'{ED}/index-readings-edition.json'))['readings']
    lemma_of = {}
    for f in glob.glob(f'{BASE}/core/lemmas/*.json') + glob.glob(f'{BASE}/extended/lemmas/*.json'):
        d = json.load(open(f))
        lemma_of[d['strong']] = d['lemma']
    def basekana(s):
        s = unicodedata.normalize('NFD', s)
        return ''.join(c for c in s if not unicodedata.combining(c))
    def sortkey(k):
        r = readings.get(k, k)
        return (basekana(r), r, k)
    ROWS = [('あ','あいうえお'),('か','かきくけこ'),('さ','さしすせそこ'),('た','たちつてと'),('な','なにぬねの'),('は','はひふへほ'),('ま','まみむめも'),('や','やゆよ'),('ら','らりるれろ'),('わ','わをん')]
    def row_of(reading):
        c = basekana(reading)[:1]
        for name, chars in ROWS:
            if c in chars: return name
        return '他'
    keys = sorted(rev.keys(), key=sortkey)
    keys = [k for k in keys if row_of(readings.get(k, '')) != '他'] + [k for k in keys if row_of(readings.get(k, '')) == '他']
    parts = ['<div class="indexwrap newpage"><h1>日本語索引</h1>']
    cur = None
    for k in keys:
        r = readings.get(k, '')
        row = row_of(r)
        if row != cur:
            parts.append(f'<h2>{row}行</h2>')
            cur = row
        tgs = []
        for t in rev[k]:
            lem = lemma_of.get(t['strong'], '')
            pg = spi.get(f"{t['strong']}:{t['sense']}")
            q = f"（{html.escape(t['qualifier'])}）" if t.get('qualifier') else ''
            pgs = f' <span class="pg2">p.{pg}</span>' if pg else ''
            tgs.append(f"{html.escape(lem)} {t['strong']} 語義{t['sense']}{q}{pgs}")
        parts.append(f'<p class="idx"><b>{html.escape(k)}</b> <span class="rd">{html.escape(r)}</span><br><span class="tg">{"；".join(tgs)}</span></p>')
    parts.append('</div>')
    return '\n'.join(parts)


import os as _os
if _os.environ.get('DENSITY') == 'dense':
    CSS = CSS.replace('margin: 22mm', 'margin: 14mm')
    CSS = CSS.replace('font-size: 10.5pt; line-height: 1.7', 'font-size: 9.5pt; line-height: 1.45')
    CSS = CSS.replace('.fm h2 {{ font-family: ' + GOTHIC + '; font-size: 20pt', '.fm h2 {{ font-family: ' + GOTHIC + '; font-size: 16pt')
    CSS = CSS.replace('.stat .num {{ font-size: 23pt', '.stat .num {{ font-size: 19pt')
    CSS = CSS.replace('.fm h3 {{ font-family: ' + GOTHIC + '; font-size: 13.5pt', '.fm h3 {{ font-family: ' + GOTHIC + '; font-size: 12pt')
    CSS = CSS.replace('.entry h2 {{ font-size: 13pt', '.entry h2 {{ font-size: 12pt')
    CSS = CSS.replace('.refs {{ font-size: 9pt; color: #333; line-height: 1.55', '.refs {{ font-size: 8pt; color: #333; line-height: 1.45')
    CSS = CSS.replace('.forms {{ font-size: 9.5pt', '.forms {{ font-size: 8.5pt')
    CSS = CSS.replace('.ety {{ font-size: 9.5pt', '.ety {{ font-size: 8.5pt')
    CSS = CSS.replace('.divided {{ font-size: 9.5pt', '.divided {{ font-size: 8.5pt')
    CSS = CSS.replace('.ident {{ font-size: 10pt', '.ident {{ font-size: 9pt')
    CSS = CSS.replace('.indexwrap {{ column-count: 3; column-gap: 6mm; font-size: 8.5pt; line-height: 1.5', '.indexwrap {{ column-count: 3; column-gap: 6mm; font-size: 8pt; line-height: 1.45')
    CSS = CSS.replace('.letterhead .cap {{ font-size: 34pt', '.letterhead .cap {{ font-size: 28pt')

nums = json.load(open(f'{ED}/toc-numbers.json')) if os.path.exists(f'{ED}/toc-numbers.json') else {}
spi = json.load(open(f'{ED}/sense-page-index.json')) if os.path.exists(f'{ED}/sense-page-index.json') else {}
title = extract_body(f'{ED}/title.html')
entries = extract_body(f'{ED}/fulldict-ja.html')
book = CSS + title + ABOUT + METHOD + toc_html(nums) + entries + index_html(spi) + '</body></html>'
open(f'{ED}/' + ('book-dense.html' if _os.environ.get('DENSITY') == 'dense' else 'book.html'), 'w').write(book)
print('book.html written:', len(book), 'bytes')
