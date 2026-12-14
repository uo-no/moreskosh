#!/usr/bin/env node
/**
 * check-role-diagram.cjs — 「文の中での関係」図（語の役割で読む）の計測
 *
 * #669（変換側の機能情報復元）と #670（見せ方）の前後比較に使う。読み取り専用で、
 * 何も書き換えない（--out を指定したときだけ結果 JSON をそのパスへ書く）。
 *
 *   1. 到達率：SR の function.canonical（wg と語の両方）のうち、アダプタが
 *      シム木に role 属性として写したものの割合。UNRESOLVED は role ではなく
 *      role-status="unresolved" の印が残っていれば「印あり」として別に数える。
 *      あわせて class が空の語（形態クラスの写像漏れ）を接頭辞ごとに数える。
 *   2. 幾何チェック（Chromium 上で実レイアウト）：NT 全体の各文を
 *      - StudyPanel の局所図（role-reading-layout-l3s.js、折り返しなし）
 *      - 読書モード／FishGate（role-reading-layout.js、折り返し幅 700＝PC の代表値、342＝スマホ。
 *        2026-12 時点で rk-availability は全章 sp=false のため、342 は画面には出ていない）
 *      で配置し、線（edgePath）の線分が語の字形ボックスを横切る件数（線×語の組、
 *      その線の端の語を含む）と、水平な線分が語の下線に重なる件数を数える。
 *   3. 比較（--baseline <dir>）：別のアダプタ・レイアウト一式（例：変更前の
 *      public/core を書き出したディレクトリ）でも同じ計測をし、配置が変わった
 *      文の件数（語の座標または線の経路が1つでも違う文）を出す。
 *
 * 表示テキストは bible_data の japanese（日本語 UI と同じ。無い語は原文）。
 * 語幅は Chromium の canvas で実測するため、環境のフォントにより絶対値は
 * 変わりうる。前後比較は同じ環境で回すこと。
 *
 * 実行:
 *   node scripts/check-role-diagram.cjs                       # 現行 public/core のみ
 *   node scripts/check-role-diagram.cjs --baseline /path/old  # 変更前と比較
 *   node scripts/check-role-diagram.cjs --book JHN --chapter 1
 *   オプション: --skip <ref,ref>（幾何チェックから外す文。既定 LUK 3:23）、--core <dir>（既定 public/core）、--out <file.json>、--no-geometry、--progress（章ごとの所要時間）
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const SR_DIR = path.join(ROOT, 'public', 'assets', 'data', 'sr');
const BD_DIR = path.join(ROOT, 'public', 'bible_data', 'nt');

function arg(name, def) {
    const i = process.argv.indexOf(name);
    return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const hasFlag = (n) => process.argv.includes(n);
const CORE = path.resolve(arg('--core', path.join(ROOT, 'public', 'core')));
const BASE = arg('--baseline', null) ? path.resolve(arg('--baseline')) : null;
const ONLY_BOOK = arg('--book', null);
const ONLY_CH = arg('--chapter', null);
const OUT = arg('--out', null);
const GEOMETRY = !hasFlag('--no-geometry');
const PROGRESS = hasFlag('--progress');
/* 配置エンジンが終わらない文（変更前から。#669 で確認：LUK 3:23 の系図は 3 つの設定すべてで
   応答が返らない）。幾何チェックからだけ外し、結果に除外した文として出す。到達率には含める。 */
const SKIP_GEOMETRY = new Set((arg('--skip', 'LUK 3:23')).split(',').map((x) => x.trim()).filter(Boolean));

/* ── データ ─────────────────────────────────────────────── */
function listChapters() {
    const out = [];
    for (const b of fs.readdirSync(SR_DIR).sort()) {
        if (ONLY_BOOK && b !== ONLY_BOOK) continue;
        for (const f of fs.readdirSync(path.join(SR_DIR, b))) {
            const ch = f.replace(/\.json$/, '');
            if (ONLY_CH && ch !== String(ONLY_CH)) continue;
            out.push({ book: b, ch: ch });
        }
    }
    out.sort((a, b) => a.book < b.book ? -1 : a.book > b.book ? 1 : Number(a.ch) - Number(b.ch));
    return out;
}
function loadSr(c) { return JSON.parse(fs.readFileSync(path.join(SR_DIR, c.book, c.ch + '.json'), 'utf8')); }
function loadJa(c) {
    const p = path.join(BD_DIR, c.book, c.ch + '.json');
    const m = {};
    if (!fs.existsSync(p)) return m;
    const bd = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (Array.isArray(bd)) for (const t of bd) if (t && t.ref && t.japanese) m[t.ref] = t.japanese;
    return m;
}

/* ── 1. 到達率（Node 上でアダプタだけを動かす） ───────────── */
function loadAdapter(coreDir) {
    const sandbox = { window: {}, Map: Map, Set: Set };
    vm.runInNewContext(fs.readFileSync(path.join(coreDir, 'role-reading-adapter.js'), 'utf8'), sandbox);
    return sandbox.window.RoleReadingAdapter;
}

function reach(coreDir, chapters) {
    const A = loadAdapter(coreDir);
    const r = {
        total: 0, reached: 0, unresolved: 0, unresolvedMarked: 0,
        byFunction: {}, byKind: { wg: { total: 0, reached: 0 }, token: { total: 0, reached: 0 } },
        unresolvedRefs: [], emptyClass: {}, emptyClassTotal: 0, tokens: 0,
        constructionTotal: 0, constructionReached: 0, flagsTotal: 0, flagsReached: 0
    };
    for (const c of chapters) {
        const sr = loadSr(c);
        for (const s of sr.sentences || []) {
            /* SR 木とシム木は同じ順で子を持つ（アダプタは null を返さない）ので並行して歩く */
            const tm = new Map();
            const chap = A.buildChapter({ sentences: [s] }, null, new Map());
            const shimRoot = chap.sentences[0] ? chap.sentences[0].root.children[0] : null;
            (function walk(n, sh) {
                if (!n || !sh) return;
                const kind = n.type === 'token' ? 'token' : 'wg';
                if (kind === 'token') {
                    r.tokens++;
                    if (!sh.attrs['class']) {
                        const p = String((n.evidence || {}).morph_raw || '').split('-')[0] || '(none)';
                        r.emptyClass[p] = (r.emptyClass[p] || 0) + 1; r.emptyClassTotal++;
                    }
                }
                const fn = n.function && n.function.canonical;
                if (fn) {
                    r.total++;
                    const bf = r.byFunction[fn] || (r.byFunction[fn] = { total: 0, reached: 0 });
                    bf.total++; r.byKind[kind].total++;
                    if (fn === 'UNRESOLVED') {
                        r.unresolved++;
                        if (sh.attrs['role-status'] === 'unresolved') r.unresolvedMarked++;
                        r.unresolvedRefs.push(s.ref);
                    } else if (sh.attrs['role']) { r.reached++; bf.reached++; r.byKind[kind].reached++; }
                }
                if (n.construction && n.construction.canonical) { r.constructionTotal++; if (sh.attrs['construction']) r.constructionReached++; }
                if (n.flags && n.flags.length) { r.flagsTotal++; if (sh.attrs['flags']) r.flagsReached++; }
                const ks = n.children || [];
                for (let i = 0; i < ks.length; i++) walk(ks[i], sh.children[i]);
            })(s.root, shimRoot);
            void tm;
        }
    }
    r.rate = r.total ? r.reached / r.total : 0;
    r.rateExUnresolved = (r.total - r.unresolved) ? r.reached / (r.total - r.unresolved) : 0;
    return r;
}

/* ── 2. 幾何チェック（Chromium 上でレイアウト） ─────────────── */
/* ページ内で実行する計測関数。引数: SR 章, ラベル, 設定。 */
function pageMeasure(arg) {
    const { sr, ja, configs } = arg;
    const jaMap = new Map(Object.entries(ja));
    const chap = window.RoleReadingAdapter.buildChapter(sr, null, jaMap);
    function parse(d) {
        const toks = d.match(/[MLVH]|-?\d+(?:\.\d+)?/g) || [];
        const segs = []; let cmd = null, x = 0, y = 0, i = 0;
        while (i < toks.length) {
            const t = toks[i];
            if (/^[MLVH]$/.test(t)) { cmd = t; i++; continue; }
            const v = parseFloat(t);
            if (cmd === 'M') { x = v; y = parseFloat(toks[i + 1]); i += 2; cmd = 'L'; continue; }
            if (cmd === 'L') { const nx = v, ny = parseFloat(toks[i + 1]); segs.push([x, y, nx, ny]); x = nx; y = ny; i += 2; continue; }
            if (cmd === 'H') { segs.push([x, y, v, y]); x = v; i++; continue; }
            if (cmd === 'V') { segs.push([x, y, x, v]); y = v; i++; continue; }
            i++;
        }
        return segs;
    }
    /* 線分と矩形の交差（Liang–Barsky） */
    function hits(s, r) {
        let [x1, y1, x2, y2] = s; const dx = x2 - x1, dy = y2 - y1;
        let t0 = 0, t1 = 1;
        const p = [-dx, dx, -dy, dy], q = [x1 - r.l, r.r - x1, y1 - r.t, r.b - y1];
        for (let k = 0; k < 4; k++) {
            if (p[k] === 0) { if (q[k] < 0) return false; }
            else { const t = q[k] / p[k]; if (p[k] < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; } }
        }
        return true;
    }
    const out = {};
    for (const cfg of configs) {
        const L = window[cfg.engine];
        const res = L.layoutChapter(chap.sentences.map((s) => s.root), { spWrapW: cfg.wrap });
        const PADX = L.PADX;
        const per = [];
        res.sentences.forEach((laid, si) => {
            const ws = laid.words.filter((w) => w.text);
            let cross = 0, crossOwn = 0, ul = 0;
            for (const e of laid.edges) {
                const segs = parse(e.d || L.edgePath(e));
                for (const w of ws) {
                    const box = { l: w.x - 1, r: w.x + w.w + 1, t: w.y - 19, b: w.y + 3 };
                    if (segs.some((s) => hits(s, box))) { cross++; if (w === e.a || w === e.b) crossOwn++; }
                    const uy = w.y + 4, ul0 = w.x - PADX, ul1 = w.x + w.w + PADX + (w.ew || 0);
                    if (w !== e.a && w !== e.b && segs.some((s) => s[1] === s[3] && Math.abs(s[1] - uy) <= 1 && Math.min(Math.max(s[0], s[2]), ul1) - Math.max(Math.min(s[0], s[2]), ul0) > 2)) ul++;
                }
            }
            const sig = laid.words.map((w) => w.id + '@' + Math.round(w.x) + ',' + Math.round(w.y - laid.y0)).join(';') + '|' +
                laid.edges.map((e) => e.kind + ':' + (e.a && e.a.id) + '>' + (e.b && e.b.id)).join(';');
            per.push({ ref: chap.sentences[si].ref, cross, crossOwn, ul, sig, kinds: laid.edges.map((e) => e.kind) });
        });
        out[cfg.name] = per;
    }
    return out;
}

const CONFIGS = [
    { name: 'panel(L3S)', engine: 'RoleReadingLayoutL3S', wrap: null },
    { name: 'reader-pc(700)', engine: 'RoleReadingLayout', wrap: 700 },
    { name: 'reader-sp(342)', engine: 'RoleReadingLayout', wrap: 342 }
];

async function geometry(coreDir, chapters, browser) {
    const page = await browser.newPage();
    await page.setContent('<!DOCTYPE html><html><body></body></html>');
    for (const f of ['role-reading-adapter.js', 'role-reading-layout.js', 'role-reading-layout-l3s.js']) {
        await page.addScriptTag({ content: fs.readFileSync(path.join(coreDir, f), 'utf8') });
    }
    const all = {}; const skipped = [];
    for (const cfg of CONFIGS) all[cfg.name] = [];
    for (const c of chapters) {
        const t0 = Date.now();
        const sr = loadSr(c);
        const keep = (sr.sentences || []).filter((x) => !SKIP_GEOMETRY.has(x.ref));
        if (keep.length !== (sr.sentences || []).length) skipped.push(...sr.sentences.filter((x) => SKIP_GEOMETRY.has(x.ref)).map((x) => x.ref));
        const r = await page.evaluate(pageMeasure, { sr: Object.assign({}, sr, { sentences: keep }), ja: loadJa(c), configs: CONFIGS });
        if (PROGRESS) process.stderr.write(`${c.book} ${c.ch} ${Date.now() - t0}ms\n`);
        for (const k of Object.keys(r)) all[k].push(...r[k]);
    }
    await page.close();
    all.skipped = skipped;
    return all;
}

function summarize(per) {
    const s = { sentences: per.length, cross: 0, crossOwn: 0, ul: 0, sentencesWithCross: 0, kinds: {} };
    for (const p of per) {
        s.cross += p.cross; s.crossOwn += p.crossOwn; s.ul += p.ul; if (p.cross) s.sentencesWithCross++;
        for (const k of p.kinds) s.kinds[k] = (s.kinds[k] || 0) + 1;
    }
    return s;
}

async function main() {
    const chapters = listChapters();
    const result = { core: path.relative(ROOT, CORE) || CORE, chapters: chapters.length };
    result.reach = reach(CORE, chapters);
    if (BASE) result.baselineReach = reach(BASE, chapters);

    const pr = (label, r) => {
        console.log(`[${label}] 機能情報 ${r.total} 件（wg ${r.byKind.wg.total}・語 ${r.byKind.token.total}）`);
        console.log(`  role に届いた: ${r.reached} 件 = ${(r.rate * 100).toFixed(1)}%（UNRESOLVED ${r.unresolved} 件を除くと ${(r.rateExUnresolved * 100).toFixed(1)}%）`);
        console.log(`  内訳: wg ${r.byKind.wg.reached}/${r.byKind.wg.total}・語 ${r.byKind.token.reached}/${r.byKind.token.total}`);
        for (const [k, v] of Object.entries(r.byFunction).sort()) console.log(`    ${k}: ${v.reached}/${v.total}`);
        console.log(`  UNRESOLVED: ${r.unresolved} 件（印あり ${r.unresolvedMarked}）: ${r.unresolvedRefs.join(', ')}`);
        console.log(`  construction 属性: ${r.constructionReached}/${r.constructionTotal}・flags 属性: ${r.flagsReached}/${r.flagsTotal}`);
        console.log(`  class が空の語: ${r.emptyClassTotal}/${r.tokens} ${JSON.stringify(r.emptyClass)}`);
    };
    if (BASE) pr('baseline', result.baselineReach);
    pr('current', result.reach);

    if (GEOMETRY) {
        const { chromium } = require('playwright');
        const browser = await chromium.launch();
        try {
            const cur = await geometry(CORE, chapters, browser);
            const base = BASE ? await geometry(BASE, chapters, browser) : null;
            result.geometry = { skipped: cur.skipped };
            if (cur.skipped.length) console.log(`[幾何] 除外した文（配置が終わらない）: ${cur.skipped.join(', ')}`);
            for (const cfg of CONFIGS) {
                const g = { current: summarize(cur[cfg.name]) };
                if (base) {
                    g.baseline = summarize(base[cfg.name]);
                    const changed = [];
                    cur[cfg.name].forEach((p, i) => { const b = base[cfg.name][i]; if (!b || b.sig !== p.sig) changed.push(p.ref); });
                    g.changedSentences = changed.length;
                    g.changedSample = changed.slice(0, 20);
                    let up = 0, down = 0; const crossUp = [], ulUp = [];
                    cur[cfg.name].forEach((p, i) => {
                        const b = base[cfg.name][i]; if (!b) return;
                        if (p.cross > b.cross) { up++; crossUp.push(`${p.ref}(${b.cross}→${p.cross})`); } else if (p.cross < b.cross) down++;
                        if (p.ul > b.ul) ulUp.push(`${p.ref}(${b.ul}→${p.ul})`);
                    });
                    g.sentencesCrossUp = up; g.sentencesCrossDown = down; g.crossUpRefs = crossUp; g.ulUpRefs = ulUp;
                }
                result.geometry[cfg.name] = g;
                console.log(`[幾何 ${cfg.name}] 文 ${g.current.sentences}`);
                const line = (lbl, s) => console.log(`  ${lbl}: 線×語の交差 ${s.cross}（うち自分の端の語 ${s.crossOwn}）・交差のある文 ${s.sentencesWithCross}・下線への重なり ${s.ul}・線の種類 ${JSON.stringify(s.kinds)}`);
                if (g.baseline) line('baseline', g.baseline);
                line('current ', g.current);
                if (base) {
                    console.log(`  配置が変わった文: ${g.changedSentences}（交差が増えた文 ${g.sentencesCrossUp}・減った文 ${g.sentencesCrossDown}）`);
                    if (g.crossUpRefs.length) console.log(`  交差が増えた文: ${g.crossUpRefs.slice(0, 30).join(' ')}${g.crossUpRefs.length > 30 ? ' …' : ''}`);
                    if (g.ulUpRefs.length) console.log(`  下線への重なりが増えた文（${g.ulUpRefs.length}）: ${g.ulUpRefs.slice(0, 30).join(' ')}${g.ulUpRefs.length > 30 ? ' …' : ''}`);
                }
            }
        } finally { await browser.close(); }
    }
    if (OUT) fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
}

main().catch((e) => { console.error(e); process.exit(1); });
