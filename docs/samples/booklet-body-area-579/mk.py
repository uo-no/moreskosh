# #579 第1段サンプル（B の形：文ごとの箱・交互配置）。入力 col1-base.html は
# node scripts/build-booklet.cjs --range "COL 1" --out <dir>/col1-base --date 2026-12-08 --print-view で作る。
import re
h=open('col1-base.html').read()
CSS='''
/* ── #579 第1段サンプル（B）：文ごとの本文エリア。本番の生成には未反映 ── */
.ba-h { display: flex; align-items: center; gap: 2.4mm; margin: 0 0 2mm; break-after: avoid; page-break-after: avoid; }
.ba-h::before { content: ""; width: 1.6mm; height: 5.2mm; background: var(--ink); border-radius: 0.3mm; flex: none; }
.ba-h h2 { margin: 0; font-size: 10.5pt; font-weight: 700; letter-spacing: 0.08em; font-family: "Noto Serif CJK JP", serif; }
.ba-h::after { content: ""; flex: 1; border-top: 0.6pt solid var(--ink); }
section.tx.ba-box { background: #f1f6ee; border-radius: 2.4mm; border-top: 0; padding: 3mm 3.6mm 1.6mm; margin: 0 0 3mm; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.ents + .tx.ba-box { margin-top: 1.6mm; }
'''
first=[True]
def wrap(m):
    s='<section class="tx ba-box">'
    if first[0]:
        first[0]=False
        s='<div class="ba-h"><h2>聖書本文</h2></div>\n'+s
    return s
h=re.sub(r'<section class="tx">',wrap,h)
open('col1-sample.html','w').write(h.replace('</style>',CSS+'</style>',1))
