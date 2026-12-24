# Search index prebuild migration

## Goal

Move the expensive work currently performed by `public/search-tool.html` on every page load into a reproducible data-generation step. The static site can continue to serve the result; no search API or server runtime is required.

## Findings from the current implementation

- `_buildFullIndex(['NT'])` fetches each NT chapter, parses JSON, maps every word to a normalized token object, and builds postings in the browser.
- Once NT is ready, LXX is fetched and indexed in the background.
- `_indexChapter` assigns `globalIdx = ALL_TOKENS.length`; phrase, proximity, result rendering, and token lookups depend on contiguous global indices.
- The current order is `books.json` order (NT followed by OT/LXX), chapter ascending, then source token order.
- Japanese substring candidates are built by `_buildL3Background` with `_addJpPartial`. Schema v3 adds per-book `japanesePartial` postings so this work can be performed at build time; the full-corpus CI job measures generated size and verifies query parity.

## Local fixture test

Run the isolated synthetic-data test (it does not require the full Bible corpus):

```sh
node tests/search/build-search-index.test.cjs
```

It checks NT/LXX separation, contiguous `globalIdx`, Greek normalization, Strong/morphology postings, and failure on a missing declared chapter. This fixture test is not a substitute for running the generator on the complete production data or comparing real search results.

## Schema v3 generator

Run:

```sh
node scripts/build-search-index.js
```

The generator reads the existing `books.json` and chapter JSON files without editing them, validates that every declared chapter exists and parses as an array, and writes:

- `public/search-index/nt/<BOOK>.json` (one shard per NT book)
- `public/search-index/lxx/<BOOK>.json` (one shard per LXX book)
- `public/search-index/meta.json` (ordered shard manifest, token ranges, raw/gzip sizes)

Each book shard contains normalized token records and inverted postings for lemma, surface text, Strong number, morphology, the text-to-first-Japanese-gloss lookup, and Japanese partial-match postings (up to eight UTF-16 code units per indexed substring, matching the runtime index behavior). `globalIdx` remains global across the complete NT-then-LXX sequence. The manifest records shard order and global ranges; a content-derived source version lets the client reject stale assets. Sharding avoids a single 39 MiB NT file and a single 127 MiB LXX file, which may exceed per-asset deployment limits.

## 生成物が要るテストの実行手順（#459）

`tests/search/verify-generated-index-parity.cjs` と `tests/search/verify-search-query-parity.cjs` は、上記の生成物（`meta.json` と各書のシャード）を検査する。生成物はコミットしない（下記 Important constraints）ため、clone 直後の作業ツリーには無い。CI（`.github/workflows/search-index-generator-test.yml`）と同じく、先に生成してから `--index-dir` で渡す。作業ツリーを汚さないよう、出力先はリポジトリ外を推奨する（生成は約 25 秒、出力は約 182 MiB）。

```sh
node scripts/build-search-index.js --out-dir /tmp/search-index
node tests/search/verify-generated-index-parity.cjs --index-dir /tmp/search-index
node tests/search/verify-search-query-parity.cjs --index-dir /tmp/search-index
```

`--index-dir` を省くと `public/search-index/` を見る。`verify-search-query-parity.cjs` は生成物が無いとき、手順を表示して終了コード 2 で失敗する（検査を省略して PASS にはしない）。

## Cloudflare Pages build integration

The runtime loader probes `/search-index/meta.json`, fetches the NT book shards concurrently, and merges them in manifest order before enabling search. It then fetches the LXX book shards in the background. Each individual shard stays small enough to assess against static-host asset limits. If generated files are missing or inconsistent, the legacy browser builder remains active.

To produce the assets during a Cloudflare Pages deployment, configure the Pages project build settings as follows (after the generation run and asset-size check pass):

- Build command: `node scripts/build-search-index.js`
- Build output directory: `public`
- Root directory: repository root

This is a dashboard-level setting, not something this repository can apply automatically. As of 2026-12-23, production serves `/search-index/meta.json` with the same `sourceVersion` as a local build of `main`, so the index is being generated at deploy time (the dashboard values themselves have not been read).

## Migration gates

1. Generate the files in the repository's real build environment and record raw/gzipped sizes, token counts, and generation time.
2. The browser loader probes the manifest, loads NT book shards first, then LXX book shards in the background, and hydrates token/posting maps. Missing or inconsistent assets fall back to the legacy browser builder.
3. Run the generator against the complete repository data, record raw/gzipped sizes, and confirm Cloudflare Pages can build and serve the generated assets within its limits.
4. Compare result IDs for representative lemma, surface-form, Strong, morphology, Greek phrase, proximity, and Japanese phrase queries against the legacy builder before enabling generated assets in production.
5. Measure the Japanese partial index independently and verify Japanese substring query IDs against the legacy runtime index before enabling generated assets in production.
6. Confirm the actual Cloudflare Pages build/deploy configuration and verify the deployed `/search-index/meta.json` before claiming the speedup is live.

## Important constraints

- Do not renumber or sort tokens independently of the source sequence; adjacency-based phrase search depends on contiguous `globalIdx`.
- Do not treat `ref` as a runtime identity key; it is display/debug data.
- Do not commit generated data until its size and deployment implications are measured.
- If source data is incomplete, generation must fail rather than silently emit a partial index.
