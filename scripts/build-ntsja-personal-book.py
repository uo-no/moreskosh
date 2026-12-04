#!/usr/bin/env python3
r"""
build-ntsja-personal-book.py — NTSJA Personal Book 試作用 .docx（中核482語）の生成（#516）

目的:
  Logos デスクトップ版の Personal Books 機能で Lexicon 型の辞書として読み込める .docx を、
  IGSD（NTSJA）の正本データから生成する試作。公式掲載の代替ではなく、デモと先行配布のための橋渡し。

入力（読むだけ。書き換えない）:
  public/assets/data/igsd/lemmas/*.json（1 ファイル = 1 見出し語）
  public/books.json（NT の書名。収録順＝トークン ID の書番号 40〜66 の順）

対象（中核482語）:
  lemmas/*.json のうち `collation` キーを持たないもの（本体。低頻度帯は collation: "extended"）。
  docs/samples/ngsd-pdf/README.md の「本体（collation なし）」と同じ区分。
  件数が 482 でなければ推測で進めず停止する。

出力:
  docs/samples/ntsja-personal-book/NTSJA-core482-pb.docx（--out で変更可）

.docx の構造（Logos Personal Books の Lexicon 型の作法）:
  - 見出し行（Heading 1）: [[@Headword +el:<lemma>]] [[@GreekStrongs:<G番号>]]… <lemma>（<代表G番号>）
      代表 G番号はファイルの代表 Strong（`strong`）。複数の Strong 番号を束ねる語は、
      代表番号に続けて `strongs` リストの残りの番号も（リストの順で）すべて
      [[@GreekStrongs:<番号>]] マイルストーンとして並べる（2026-12-03 仕様変更）。
      表示される見出し文字列は <lemma>（<代表G番号>）のまま。
  - 句読点: 生成テキストの全角「、」「。」は半角「,」「.」にする（2026-12-04 #525。docx のみ。置換のみで空白は足さない）。
  - 本文（Normal）: 語義ごとに 1 段落。「<番号>. <label（JA）> <def（JA）>」の後に用例箇所を添える。
      用例箇所は assignments（トークン ID → 語義 ID）から節単位で重複を除き、正典順に並べる。
      11 件以上は先頭 10 件＋「他 ◯件」。リンク化はしない（プレーンテキスト）。
  - 末尾に、最後の項目の境界を確定させる隠し見出し（実在しない見出し語＋短い本文）を 1 つ置く。
  - 見出し語の並びは代表 Strong 番号の昇順。

再現性:
  手編集の成果物は作らない。文書プロパティの日時と zip 内の各エントリの日時を固定し、
  同じ入力からは同じバイト列の .docx が出る。

全量版（#517）:
  --mode all で、build-igsd-index と同じ収録規則（lemmas/ 内でファイル名が
  ^G\d+[a-z]?(\+\d+[a-z]?)*\.json$ に合うもの）の全見出し語を対象にする。件数が 4,800 でなければ停止する。
  出力: docs/samples/ntsja-personal-book/NTSJA-full-pb.docx（--out で変更可）。構造は core と同じ。

使い方:
  python3 scripts/build-ntsja-personal-book.py [--mode core|all] [--out PATH]
  依存: python-docx（pip install python-docx）
"""

import argparse
import datetime
import glob
import io
import json
import os
import re
import sys
import zipfile

try:
    import docx
except ImportError:
    sys.exit('STOP: python-docx が必要です（pip install python-docx）')

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
LEMMA_DIR = os.path.join(ROOT, 'public/assets/data/igsd/lemmas')
BOOKS_JSON = os.path.join(ROOT, 'public/books.json')
DEFAULT_OUT = os.path.join(ROOT, 'docs/samples/ntsja-personal-book/NTSJA-core482-pb.docx')
FULL_OUT = os.path.join(ROOT, 'docs/samples/ntsja-personal-book/NTSJA-full-pb.docx')
FILE_RE = re.compile(r'^G\d+[a-z]?(\+\d+[a-z]?)*\.json$')
EXPECTED_ALL = 4800
# 代表 Strong の識別子: G127 / 同番号の別見出し G127a / 束ね語 G575+782
STRONG_ID_RE = re.compile(r'G\d+[a-z]?(\+\d+[a-z]?)*')

EXPECTED_CORE = 482
REF_LIMIT = 10
FIXED_DT = datetime.datetime(2026, 1, 1, 0, 0, 0)
FIXED_ZIP_DT = (2026, 1, 1, 0, 0, 0)

# 末尾の隠し見出し（実在しない見出し語）
END_LEMMA = 'ωωω'
END_HEADING = f'[[@Headword +el:{END_LEMMA}]] （終端）'
END_BODY = 'この項目は、直前の見出し語の範囲を確定させるための終端です。'

TOKEN_RE = re.compile(r'^n(\d{2})(\d{3})(\d{3})(\d{3})$')


def halfwidth_punct(text):
    """生成テキストの全角の読点・句点を半角にする（2026-12-04 #525。Logos 実機で全角の「、」「。」だけが
    浮いて見えたため、docx のみ）。文字の置換のみで、空白の加減はしない。"""
    return text.replace('、', ',').replace('。', '.')


def stop(msg):
    sys.exit('STOP: ' + msg)


def load_books():
    nt = json.load(open(BOOKS_JSON, encoding='utf-8'))['NT']
    if len(nt) != 27:
        stop(f'books.json の NT が 27 書でない（{len(nt)}）')
    # トークン ID の書番号は 40（MAT）〜66（REV）
    return {40 + i: b['name'] for i, b in enumerate(nt)}


def load_core(mode='core'):
    core = []
    for f in sorted(glob.glob(os.path.join(LEMMA_DIR, '*.json'))):
        if mode == 'all':
            if not FILE_RE.match(os.path.basename(f)):
                continue
            core.append(json.load(open(f, encoding='utf-8')))
            continue
        d = json.load(open(f, encoding='utf-8'))
        if 'collation' not in d:
            core.append(d)
    expected = EXPECTED_ALL if mode == 'all' else EXPECTED_CORE
    if len(core) != expected:
        stop(f'{"全量" if mode == "all" else "中核（collation なし）"}の件数が {expected} でない（{len(core)}）')
    for d in core:
        if not STRONG_ID_RE.fullmatch(d.get('strong', '')):
            stop(f'代表 Strong が想定外: {d.get("strong")}')
        for g in d.get('strongs', []):
            if not re.fullmatch(r'G\d+', g):
                stop(f'{d["strong"]}: strongs の番号が想定外: {g}')
    # 代表番号の昇順（数値部分→ファイル上の識別子の順。G127 → G127a、G575+782 は 575）
    core.sort(key=lambda d: (int(re.match(r'G(\d+)', d['strong']).group(1)), d['strong']))
    return core


def sense_refs(lemma, book_names):
    """語義 ID → 正典順・節単位で重複を除いた箇所文字列のリスト"""
    sense_ids = {s['id'] for s in lemma['senses']}
    by_sense = {sid: [] for sid in sense_ids}
    for tok, sid in sorted(lemma.get('assignments', {}).items()):
        m = TOKEN_RE.match(tok)
        if not m:
            stop(f'{lemma["strong"]}: トークン ID が想定外: {tok}')
        if sid not in sense_ids:
            stop(f'{lemma["strong"]}: 未定義の語義 {sid}（{tok}）')
        b, c, v = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if b not in book_names:
            stop(f'{lemma["strong"]}: 書番号が想定外: {tok}')
        key = (b, c, v)
        lst = by_sense[sid]
        if not lst or lst[-1] != key:  # トークン ID 順なので同一節は隣り合う
            lst.append(key)
    return {sid: [f'{book_names[b]} {c}:{v}' for (b, c, v) in keys] for sid, keys in by_sense.items()}


def refs_text(refs):
    if not refs:
        return ''
    if len(refs) <= REF_LIMIT:
        return '、'.join(refs)
    return '、'.join(refs[:REF_LIMIT]) + f'、他 {len(refs) - REF_LIMIT}件'


def strong_numbers(lemma):
    """代表番号を先頭に、strongs リストの残りをリストの順で（重複なし）"""
    strongs = lemma.get('strongs', [])
    if '+' in lemma['strong']:
        # 束ね語の識別子（G575+782）は Strong 番号ではない。strongs の全番号をマイルストーンにする
        nums = []
    else:
        # 同番号の別見出し（G127a）のマイルストーンは実在の Strong 番号 G127 にする
        nums = [re.sub(r'[a-z]$', '', lemma['strong'])]
    for g in strongs:
        if g not in nums:
            nums.append(g)
    return nums


def heading_text(lemma):
    lem, g = lemma['lemma'], lemma['strong']
    milestones = ' '.join(f'[[@GreekStrongs:{n}]]' for n in strong_numbers(lemma))
    return f'[[@Headword +el:{lem}]] {milestones} {lem}（{g}）'


def sense_text(n, sense, refs):
    label = sense['label'].strip()
    definition = sense['def'].strip()
    text = f'{n}. {label} {definition}'
    rt = refs_text(refs)
    if rt:
        text += f'　［{rt}］'
    return text


def build(core, book_names, title='NTSJA 中核482語（Personal Book 試作）'):
    doc = docx.Document()
    cp = doc.core_properties
    cp.title = title
    cp.author = 'moreskosh'
    cp.last_modified_by = 'moreskosh'
    cp.created = FIXED_DT
    cp.modified = FIXED_DT
    cp.revision = 1

    stats = {'lemmas': 0, 'senses': 0, 'headings': 0, 'strong_milestones': 0, 'multi_strong': 0}
    for lemma in core:
        doc.add_paragraph(halfwidth_punct(heading_text(lemma)), style='Heading 1')
        stats['headings'] += 1
        n_strong = len(strong_numbers(lemma))
        stats['strong_milestones'] += n_strong
        stats['multi_strong'] += n_strong > 1
        stats['lemmas'] += 1
        refs = sense_refs(lemma, book_names)
        for n, sense in enumerate(lemma['senses'], 1):
            doc.add_paragraph(halfwidth_punct(sense_text(n, sense, refs[sense['id']])), style='Normal')
            stats['senses'] += 1

    doc.add_paragraph(halfwidth_punct(END_HEADING), style='Heading 1')
    doc.add_paragraph(halfwidth_punct(END_BODY), style='Normal')
    return doc, stats


def save_deterministic(doc, out):
    buf = io.BytesIO()
    doc.save(buf)
    buf.seek(0)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with zipfile.ZipFile(buf) as src, zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as dst:
        for info in sorted(src.infolist(), key=lambda i: (i.filename != '[Content_Types].xml', i.filename)):
            zi = zipfile.ZipInfo(info.filename, date_time=FIXED_ZIP_DT)
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            dst.writestr(zi, src.read(info.filename))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--mode', choices=['core', 'all'], default='core')
    ap.add_argument('--out', default=None)
    args = ap.parse_args()

    book_names = load_books()
    core = load_core(args.mode)
    out = args.out or (FULL_OUT if args.mode == 'all' else DEFAULT_OUT)
    title = 'NTSJA 全見出し語（Personal Book）' if args.mode == 'all' else 'NTSJA 中核482語（Personal Book 試作）'
    doc, stats = build(core, book_names, title)
    if stats['headings'] != stats['lemmas']:
        stop(f'見出し行数 {stats["headings"]} がレンマ数 {stats["lemmas"]} と一致しない')
    save_deterministic(doc, out)
    print(f'レンマ数: {stats["lemmas"]}')
    print(f'総語義数: {stats["senses"]}')
    print(f'見出し行数（終端の隠し見出しを除く）: {stats["headings"]}')
    print(f'GreekStrongs マイルストーン総数: {stats["strong_milestones"]}（複数番号を束ねる語: {stats["multi_strong"]}）')
    print(f'出力: {os.path.relpath(out, ROOT)}')


if __name__ == '__main__':
    main()
