import re
h=open('col1-base.html').read()
m=re.search(r'<main>\n(.*)\n</main>',h,re.S)
main=m.group(1)
secs=re.findall(r'<section class="tx">.*?</section>',main,re.S)
ents=re.findall(r'<div class="ents">.*?\n</div>',main,re.S)
print(len(secs),len(ents))
inner=''.join(re.sub(r'^<section class="tx">\n?|</section>$','',s) for s in secs)
CSS='''
/* ── #579 第1段サンプル：本文エリア（本番の生成には未反映） ── */
.ba { margin: 0 0 4mm; }
.ba-h { display: flex; align-items: center; gap: 2.4mm; margin: 0 0 2.2mm; break-after: avoid; page-break-after: avoid; }
.ba-h::before { content: ""; width: 1.6mm; height: 5.2mm; background: var(--ink); border-radius: 0.3mm; flex: none; }
.ba-h h2 { margin: 0; font-size: 10.5pt; font-weight: 700; letter-spacing: 0.08em; font-family: "Noto Serif CJK JP", serif; }
.ba-h::after { content: ""; flex: 1; border-top: 0.6pt solid var(--ink); }
.ba-box { background: #f1f6ee; border-radius: 2.4mm; padding: 3mm 3.6mm 1.6mm; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.ba-box .tx { border-top: 0; padding-top: 0; margin: 0; }
'''
area='<section class="ba">\n<div class="ba-h"><h2>聖書本文</h2></div>\n<div class="ba-box">\n<section class="tx">\n'+inner+'\n</section>\n</div>\n</section>\n'
new=area+'\n'.join(ents)
open('col1-sample.html','w').write(h.replace(main,new).replace('</style>',CSS+'</style>',1))
