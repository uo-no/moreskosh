#!/usr/bin/env python3
"""PasteL 抜粋翻訳の機械検査。

入力バッチ（input/<項目>/batch-NN.jsonl）と出力バッチ
（output/<項目>/batch-NN.jsonl）、著者ごとの用語集（glossary/*.tsv）を
照合し、結果をJSONで書き出す。エラーが1件でもあれば終了コード1。

検査:
- IDの欠落・重複・余分・順序（バッチ単位）
- ja の空欄、status / model / date / glossary_version の欠落
- 訳文中のギリシャ文字の残り
- 長さ異常（訳文字数/トークン数が著者中央値の0.4倍未満または2.5倍超）
- 同じ著者・見出し語・意味での訳語の割れ（terms申告と用語集の照合）
- 用語集の禁止訳語の訳文への混入（人名表記の揺れを含む）
"""
import argparse
import collections
import glob
import json
import os
import re
import statistics
import sys

GREEK = re.compile(r"[Ͱ-Ͽἀ-῿]")


def load_jsonl(path):
    rows = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def load_glossary(glossary_dir):
    """author_ja -> {(lemma, sense): row} と禁止訳語リストを返す。"""
    by_author = {}
    forbidden = collections.defaultdict(list)  # author_ja -> [(lemma, word)]
    for path in sorted(glob.glob(os.path.join(glossary_dir, "*.tsv"))):
        with open(path, encoding="utf-8") as f:
            lines = [ln.rstrip("\n") for ln in f if not ln.startswith("#")]
        if not lines:
            continue
        header = lines[0].split("\t")
        for ln in lines[1:]:
            if not ln.strip():
                continue
            cells = ln.split("\t")
            row = dict(zip(header, cells + [""] * (len(header) - len(cells))))
            author = row.get("author_ja", "")
            key = (row.get("lemma", ""), row.get("sense", ""))
            by_author.setdefault(author, {})[key] = row
            for word in re.split(r"[、,]", row.get("forbidden", "")):
                word = word.strip()
                if word:
                    forbidden[author].append((row.get("lemma", ""), word))
    return by_author, forbidden


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True, help="input/<項目> ディレクトリ")
    ap.add_argument("--output", required=True, help="output/<項目> ディレクトリ")
    ap.add_argument("--glossary", required=True, help="glossary ディレクトリ")
    ap.add_argument("--report", required=True, help="結果JSONの出力先")
    args = ap.parse_args()

    errors = []
    warnings = []
    glossary, forbidden = load_glossary(args.glossary)

    input_files = sorted(glob.glob(os.path.join(args.input, "batch-*.jsonl")))
    if not input_files:
        errors.append({"type": "no_input", "detail": args.input})

    # 訳語使用の集計: (author, lemma, sense) -> {ja: [ids]}
    term_use = collections.defaultdict(lambda: collections.defaultdict(list))
    # 長さ比: author -> [(id, ratio)]
    ratios = collections.defaultdict(list)
    checked = 0

    for in_path in input_files:
        name = os.path.basename(in_path)
        out_path = os.path.join(args.output, name)
        inputs = load_jsonl(in_path)
        if not os.path.exists(out_path):
            warnings.append({"type": "batch_not_done", "batch": name,
                             "excerpts": len(inputs)})
            continue
        outputs = load_jsonl(out_path)
        in_ids = [r["id"] for r in inputs]
        out_ids = [r.get("id", "") for r in outputs]
        if len(out_ids) != len(set(out_ids)):
            dup = [i for i, c in collections.Counter(out_ids).items() if c > 1]
            errors.append({"type": "duplicate_id", "batch": name, "ids": dup})
        for missing in [i for i in in_ids if i not in out_ids]:
            errors.append({"type": "missing_id", "batch": name, "id": missing})
        for extra in [i for i in out_ids if i not in in_ids]:
            errors.append({"type": "extra_id", "batch": name, "id": extra})
        if [i for i in out_ids if i in in_ids] != [i for i in in_ids if i in out_ids]:
            warnings.append({"type": "order_differs", "batch": name})

        in_by_id = {r["id"]: r for r in inputs}
        for out in outputs:
            oid = out.get("id", "")
            src = in_by_id.get(oid)
            if src is None:
                continue
            checked += 1
            author = src.get("author_ja", "")
            ja = (out.get("ja") or "").strip()
            if not ja:
                errors.append({"type": "empty_ja", "id": oid})
                continue
            for field in ("status", "model", "date", "glossary_version"):
                if out.get(field) in (None, ""):
                    errors.append({"type": "missing_field", "id": oid,
                                   "field": field})
            if out.get("status") not in (None, "", "draft_unconfirmed"):
                warnings.append({"type": "unexpected_status", "id": oid,
                                 "status": out.get("status")})
            greek_left = GREEK.findall(ja)
            if greek_left:
                errors.append({"type": "greek_remaining", "id": oid,
                               "chars": "".join(greek_left[:20])})
            tokens = src.get("token_count") or len(src.get("lemmas", [])) or 1
            ratios[author].append((oid, len(ja) / tokens))
            for lemma, word in forbidden.get(author, []):
                if word in ja:
                    errors.append({"type": "forbidden_word", "id": oid,
                                   "lemma": lemma, "word": word})
            declared = set()
            for term in out.get("terms", []) + out.get("new_terms", []):
                lemma = term.get("lemma", "")
                sense = term.get("sense", "")
                tja = (term.get("ja") or "").strip()
                declared.add(lemma)
                if lemma and tja:
                    term_use[(author, lemma, sense)][tja].append(oid)
            # 用語集にある語が抜粋に含まれるのに申告が無いもの
            gloss = glossary.get(author, {})
            src_lemmas = set(src.get("lemmas", []))
            undeclared = sorted({lemma for (lemma, _sense) in gloss
                                 if lemma in src_lemmas and lemma not in declared})
            if undeclared:
                warnings.append({"type": "terms_undeclared", "id": oid,
                                 "lemmas": undeclared[:20],
                                 "count": len(undeclared)})

    # 訳語の割れ
    for (author, lemma, sense), uses in sorted(term_use.items()):
        gloss_row = glossary.get(author, {}).get((lemma, sense))
        allowed = set()
        if gloss_row:
            allowed.add((gloss_row.get("ja") or "").strip())
            for word in re.split(r"[、,]", gloss_row.get("allowed", "")):
                if word.strip():
                    allowed.add(word.strip())
        for tja, ids in uses.items():
            if allowed and tja not in allowed:
                warnings.append({
                    "type": "term_split", "author": author, "lemma": lemma,
                    "sense": sense, "used": tja,
                    "glossary_ja": gloss_row.get("ja") if gloss_row else None,
                    "allowed": sorted(allowed), "ids": ids[:10],
                    "count": len(ids)})
        if len(uses) > 1 and not allowed:
            warnings.append({
                "type": "term_split_no_glossary", "author": author,
                "lemma": lemma, "sense": sense,
                "variants": {k: len(v) for k, v in uses.items()}})

    # 長さ異常
    for author, items in ratios.items():
        if len(items) < 5:
            continue
        median = statistics.median(r for _i, r in items)
        for oid, ratio in items:
            if ratio < median * 0.4 or ratio > median * 2.5:
                warnings.append({"type": "length_outlier", "id": oid,
                                 "author": author,
                                 "ratio": round(ratio, 2),
                                 "author_median": round(median, 2)})

    report = {
        "checked_excerpts": checked,
        "error_count": len(errors),
        "warning_count": len(warnings),
        "errors": errors,
        "warnings": warnings,
    }
    os.makedirs(os.path.dirname(os.path.abspath(args.report)), exist_ok=True)
    with open(args.report, "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    print(f"checked={checked} errors={len(errors)} warnings={len(warnings)}")
    for e in errors[:20]:
        print("ERROR", json.dumps(e, ensure_ascii=False))
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
