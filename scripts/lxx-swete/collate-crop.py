#!/usr/bin/env python3
"""collate.cjs が呼ぶ画像の切り出し（キュー #862）。標準入力の JSON：[{src, out, box:[左,上,右,下], scale}]。Pillow が要る。"""
import json
import sys
from PIL import Image

cache = {}
for s in json.load(sys.stdin):
    im = cache.get(s['src'])
    if im is None:
        cache.clear()
        im = cache[s['src']] = Image.open(s['src']).convert('RGB')
    x0, y0, x1, y1 = s['box']
    c = im.crop((max(0, x0), max(0, y0), min(im.width, x1), min(im.height, y1)))
    k = s.get('scale', 1)
    if k != 1:
        c = c.resize((round(c.width * k), round(c.height * k)), Image.LANCZOS)
    c.save(s['out'])
