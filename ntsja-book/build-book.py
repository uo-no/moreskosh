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
<p>この辞書は、NTSDB（New Testament Sense Database）2026年版（データ v0.4.0、日本語版 v1.0.1）から作られています。NTSDB は新約聖書の言葉の語義を全用例に割り当てたデータベースで、本書（NTSJA）はそれを日本語の辞書にまとめたものです。新約の全用例は約13万8千件。そのうち 97,165 件が、語義割り当ての対象です。固有名詞には語義ではなく同定を、代名詞と冠詞には文法の形と出現数を示しています。ウェブサイトのデータはその後も更新されるため、この辞書の内容が最新の状態と異なる場合があります。</p>
<p>割り当てはこのデータベースの判断であり、読み手の判断を置き換えるものではありません。その代わり、判断が分かれる箇所では競合する候補と理由を示します。語の読みが分かれる箇所では競合する候補を示します。指示対象などが開かれている箇所は、定義の中でその旨を示します。</p>
<p>語義の確定は Abbott-Smith と用例分析を基礎とし、判断の分かれる箇所では BDAG を参照して照合しました。語義ラベルと定義はすべて本プロジェクトの独自記述で、BDAG の本文は含みません。</p>
<h3>出典</h3>
<div class="src">
<p>ギリシャ語本文：SBL Greek New Testament（SBLGNT、Society of Biblical Literature／Logos Bible Software）</p>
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
<p>既存の辞書（Abbott-Smith）の語義区分を仮説として新約の全用例に当てはめ、合わない所は組み替えた上で、最後は人が確認して確定したデータベースです。</p>
<h3>01　出発点</h3>
<p>よく出る語（新約で26回以上現れる482語）については、既存の辞書 Abbott-Smith の語義区分を、最初の候補として置きます。結論ではなく、検証のための仮説です。出番の少ない語（25回以下）については、Abbott-Smith の区分はそのまま使わず、新約の中だけでは判断の材料が足りないため、新約・七十人訳・使徒教父の用例を集めた照合から語義を立てます。なお、アプリの中で Abbott-Smith の辞書本文そのものを表示する機能がありますが、それはこのデータベースとは別のものです。</p>
<h3>02　プログラムによる仕分け</h3>
<p>新約聖書に出てくる言葉の全用例（約13万8千件）を集め、その語の使われ方から作った基準に従って、意味ごとに仕分けします。仕分けの基準は語ごとに異なります。たとえば「誰がしているか」（πειρασμός は、試すのが神か人や悪魔かで「試練」と「誘惑」に分かれます）、「何に対してか」、「文法の形」（前置詞 ἐπί は、後ろに続く語の形によって意味が変わるため、区分を分けました）、「その場面の読み方」などです。その語がどこに何回出るかの集計と、七十人訳・使徒教父での使われ方や既存の辞書との突き合わせも、プログラムが行います。</p>
<h3>03　AI による下書き</h3>
<p>語義の分け方のたたき台、説明文の下書き、他の言語への下訳には、AI を使います。仕分けや集計を行うプログラムのコードを書くことにも、AI を使います。ただし、AI の出力は下書きであり、そのまま採用することはありません。他の言語への下訳については、各言語のネイティブによる確認を順次進めています。日本語は、著者自身が全語義を確認しています。版数は言語ごとに管理し、日本語は v1.0.1、ネイティブの確認前の言語は v0.x として出します。</p>
<h3>04　人による確定</h3>
<p>未決定として残された用例と下書きは、1件ずつ確認して確定させます。判断の根拠は、その箇所の前後の文脈、語の文法的な形、同じ語の他の用例との比較、既存の辞書・翻訳との突き合わせです。判断の分かれる箇所では、専門の辞書 BDAG も参照します。既存の辞書と違う判断をした箇所は、その理由を記録しています。辞書に載るのは、この確認を通ったものだけです。語義のラベルと定義は、既存の辞書の文章ではなく、すべて自前の言葉で書きます。確認は言語ごとに行い、それぞれの言語について、誰が確定させたかを表示します。</p>
<h3>補足：決めきれない用例の扱いと、区分の組み替え</h3>
<p>基準で決まる用例だけを割り当て、決めきれない用例（文脈の手がかりが複数の語義に沿う用例や、いずれの語義区分にも沿わない用例）は無理に振り分けず、「未決定」として一覧に残します。「割り当てた数＋未決定の数＝その語の出現総数」が合っているかをプログラムで確認するので、決まらなかった用例が黙って消えることはありません。また、出発点に置いた Abbott-Smith の区分も、この当てはめの中で検証されます。当てはまらない用例があれば区分の方が間違いだと考え、区分を分けたり、統合したり、取りやめたりします。</p>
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
