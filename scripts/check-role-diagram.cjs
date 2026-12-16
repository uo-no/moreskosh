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
 *      #670 から：線どうしの交差・重なり（端の語を共有しない2本の線の線分が内側で交わるか、
 *      同じ直線上で 2px を超えて重なる組の数）、長い斜め線（水平でも垂直でもない 40px 超の線分の数）、
 *      冠詞の印（laid.arts。名詞の下線の直下の薄い帯を箱とし、その名詞自身の線は数えない）も数える。
 *      座標は配置エンジンの座標（原語の行・冠詞の帯を足す描画時の縦の伸ばし rkGeom の前）。
 *      伸ばしは単調なので、交差の有無は描画後と同じ。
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
 *   オプション: --skip <ref,ref>（幾何チェックから外す文。既定なし）、--core <dir>（既定 public/core）、--out <file.json>、--no-geometry、--progress（章ごとの所要時間）
 *
 * 章の SR はページへ JSON の文字列で渡し、ページ内で JSON.parse する（#710）。
 * page.evaluate にオブジェクトのまま渡すと、Playwright の引数の受け渡しが入れ子の深い値で
 * 返らなくなる（実測：{children:[…]} の入れ子 58 段で 5ms、59 段で 15 秒待っても返らない）。
 * LUK 3:23（系図）の SR 木は深さ 156（NT で次に深い文は 33）で、#669 で「配置が終わらない」と
 * 記録したのはこの受け渡しだった。配置エンジン自体は同じ文を数十ミリ秒で配置する。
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
/* 幾何チェックから外す文（指定したときだけ。結果に除外した文として出す。到達率には含める）。
   #669 では LUK 3:23 を既定で外していたが、原因は配置エンジンではなく SR の受け渡しだった（#710。冒頭の注記）。 */
const SKIP_GEOMETRY = new Set((arg('--skip', '')).split(',').map((x) => x.trim()).filter(Boolean));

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
/* ページ内で実行する計測関数。引数: SR 章（JSON 文字列）, 日本語ラベル, 設定。 */
function pageMeasure(arg) {
    const { ja, configs } = arg;
    const sr = JSON.parse(arg.srJson);   /* #710：オブジェクトのまま渡さない（冒頭の注記） */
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
        /* #670：線どうしの交差・重なり。端の語を共有しない2本の線について、線分が内側で交わる（端点の接触は除く）か、
           同じ直線上で 2px を超えて重なる組を1と数える（線の組の数） */
        function segX(a, b) {
            const [x1, y1, x2, y2] = a, [x3, y3, x4, y4] = b;
            const d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
            if (Math.abs(d) < 1e-9) {
                /* 平行：同一直線上なら射影の重なり */
                if (Math.abs((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) > 1e-6 * (Math.abs(x2 - x1) + Math.abs(y2 - y1) + 1)) return false;
                const h = Math.abs(x2 - x1) >= Math.abs(y2 - y1);
                const [p1, p2, p3, p4] = h ? [x1, x2, x3, x4] : [y1, y2, y3, y4];
                return Math.min(Math.max(p1, p2), Math.max(p3, p4)) - Math.max(Math.min(p1, p2), Math.min(p3, p4)) > 2;
            }
            const t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d;
            const u = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / d;
            const E = 0.02;
            return t > E && t < 1 - E && u > E && u < 1 - E;
        }
        res.sentences.forEach((laid, si) => {
            /* #670 以降、冠詞は名詞の下の小さな印（laid.arts）。字形の箱は名詞の下線の帯（y+4〜y+5）に置いて数える（変更前は独立の語として words に入る） */
            const ws = laid.words.filter((w) => w.text).concat((laid.arts || []).map((a) => ({ x: a.x, w: a.w, y: a.y, art: true, text: a.text, host: a.host })));
            let cross = 0, crossOwn = 0, ul = 0, lx = 0, diag = 0, sr = 0, srBad = 0;
            const segsOf = laid.edges.map((e) => parse(e.d || L.edgePath(e)));
            for (let i = 0; i < laid.edges.length; i++) {
                for (const s of segsOf[i]) if (s[0] !== s[2] && s[1] !== s[3] && Math.hypot(s[2] - s[0], s[3] - s[1]) > 40) diag++;
                const ei = laid.edges[i];
                for (let j = i + 1; j < laid.edges.length; j++) {
                    const ej = laid.edges[j];
                    if (ei.a === ej.a || ei.a === ej.b || ei.b === ej.a || ei.b === ej.b) continue;
                    if (segsOf[i].some((a) => segsOf[j].some((b) => segX(a, b)))) lx++;
                }
            }
            /* #680：同じ行（基線の差 8px 以内）に左右に並ぶ2語を結ぶ破線＝節のつながり（sr）のうち、下線より下から出て
               接続先の字の上に入る形（srBad＝並列の語どうしなのに下→上で結ぶ、読み取りにくい形）を数える */
            for (let i = 0; i < laid.edges.length; i++) {
                const e = laid.edges[i];
                if (!e.a || !e.b || e.kind !== 'dash') continue;
                if (Math.abs(e.a.y - e.b.y) > 8 || e.b.x < e.a.x + e.a.w) continue;
                sr++;
                const sg = segsOf[i];
                if (!sg.length) continue;
                const f = sg[0], l = sg[sg.length - 1];
                if (f[1] > e.a.y + 4.5 && l[3] < e.b.y - 8) srBad++;
            }
            for (const e of laid.edges) {
                const segs = parse(e.d || L.edgePath(e));
                for (const w of ws) {
                    const box = w.art ? { l: w.x, r: w.x + w.w, t: w.y + 4.2, b: w.y + 5 } : { l: w.x - 1, r: w.x + w.w + 1, t: w.y - 19, b: w.y + 3 };
                    if (w.art && (w === e.a || w === e.b || (e.a && e.a === w.host) || (e.b && e.b === w.host))) continue;
                    if (segs.some((s) => hits(s, box))) { cross++; if (w === e.a || w === e.b) crossOwn++; }
                    if (w.art) continue;
                    const uy = w.y + 4, ul0 = w.x - PADX, ul1 = w.x + w.w + PADX + (w.ew || 0);
                    if (w !== e.a && w !== e.b && segs.some((s) => s[1] === s[3] && Math.abs(s[1] - uy) <= 1 && Math.min(Math.max(s[0], s[2]), ul1) - Math.max(Math.min(s[0], s[2]), ul0) > 2)) ul++;
                }
            }
            const sig = laid.words.map((w) => w.id + '@' + Math.round(w.x) + ',' + Math.round(w.y - laid.y0)).join(';') + '|' +
                laid.edges.map((e) => e.kind + ':' + (e.a && e.a.id) + '>' + (e.b && e.b.id)).join(';');
            per.push({ ref: chap.sentences[si].ref, cross, crossOwn, ul, lx, diag, sr, srBad, sig, kinds: laid.edges.map((e) => e.kind) });
        });
        out[cfg.name] = per;
    }
    return out;
}

const CONFIGS = [
    { name: 'panel(L3S)', engine: 'RoleReadingLayoutL3S', wrap: null },
    { name: 'reader-nowrap', engine: 'RoleReadingLayout', wrap: null }, /* #681：読書・FishGate の現行（折り返しなし） */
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
        const r = await page.evaluate(pageMeasure, { srJson: JSON.stringify(Object.assign({}, sr, { sentences: keep })), ja: loadJa(c), configs: CONFIGS });
        if (PROGRESS) process.stderr.write(`${c.book} ${c.ch} ${Date.now() - t0}ms\n`);
        for (const k of Object.keys(r)) all[k].push(...r[k]);
    }
    await page.close();
    all.skipped = skipped;
    return all;
}

function summarize(per) {
    const s = { sentences: per.length, cross: 0, crossOwn: 0, ul: 0, lx: 0, diag: 0, sr: 0, srBad: 0, sentencesWithSrBad: 0, sentencesWithCross: 0, sentencesWithLx: 0, kinds: {} };
    for (const p of per) {
        s.lx += p.lx; s.diag += p.diag; s.sr += p.sr; s.srBad += p.srBad; if (p.srBad) s.sentencesWithSrBad++; if (p.lx) s.sentencesWithLx++;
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
            if (cur.skipped.length) console.log(`[幾何] 除外した文（--skip）: ${cur.skipped.join(', ')}`);
            for (const cfg of CONFIGS) {
                const g = { current: summarize(cur[cfg.name]) };
                if (base) {
                    g.baseline = summarize(base[cfg.name]);
                    const changed = [];
                    cur[cfg.name].forEach((p, i) => { const b = base[cfg.name][i]; if (!b || b.sig !== p.sig) changed.push(p.ref); });
                    g.changedSentences = changed.length;
                    g.changedSample = changed.slice(0, 20);
                    let up = 0, down = 0, lxUpN = 0, lxDownN = 0; const crossUp = [], ulUp = [], lxUp = [];
                    cur[cfg.name].forEach((p, i) => {
                        const b = base[cfg.name][i]; if (!b) return;
                        if (p.cross > b.cross) { up++; crossUp.push(`${p.ref}(${b.cross}→${p.cross})`); } else if (p.cross < b.cross) down++;
                        if (p.ul > b.ul) ulUp.push(`${p.ref}(${b.ul}→${p.ul})`);
                        if (p.lx > b.lx) { lxUpN++; lxUp.push(`${p.ref}(${b.lx}→${p.lx})`); } else if (p.lx < b.lx) lxDownN++;
                    });
                    g.sentencesCrossUp = up; g.sentencesCrossDown = down; g.crossUpRefs = crossUp; g.ulUpRefs = ulUp;
                    g.sentencesLxUp = lxUpN; g.sentencesLxDown = lxDownN; g.lxUpRefs = lxUp;
                }
                result.geometry[cfg.name] = g;
                console.log(`[幾何 ${cfg.name}] 文 ${g.current.sentences}`);
                const line = (lbl, s) => console.log(`  ${lbl}: 線×語の交差 ${s.cross}（うち自分の端の語 ${s.crossOwn}）・交差のある文 ${s.sentencesWithCross}・下線への重なり ${s.ul}・線どうしの交差/重なり ${s.lx}（文 ${s.sentencesWithLx}）・長い斜め線（40px 超） ${s.diag}・同じ行に並ぶ2語を結ぶ破線 ${s.sr}（うち下→上で結ぶ形 ${s.srBad}・文 ${s.sentencesWithSrBad}）・線の種類 ${JSON.stringify(s.kinds)}`);
                if (g.baseline) line('baseline', g.baseline);
                line('current ', g.current);
                if (base) {
                    console.log(`  配置が変わった文: ${g.changedSentences}（交差が増えた文 ${g.sentencesCrossUp}・減った文 ${g.sentencesCrossDown}）`);
                    if (g.crossUpRefs.length) console.log(`  交差が増えた文: ${g.crossUpRefs.slice(0, 30).join(' ')}${g.crossUpRefs.length > 30 ? ' …' : ''}`);
                    console.log(`  線どうしの交差/重なりが増えた文 ${g.sentencesLxUp}・減った文 ${g.sentencesLxDown}${g.lxUpRefs.length ? '：' + g.lxUpRefs.slice(0, 20).join(' ') : ''}`);
                    if (g.ulUpRefs.length) console.log(`  下線への重なりが増えた文（${g.ulUpRefs.length}）: ${g.ulUpRefs.slice(0, 30).join(' ')}${g.ulUpRefs.length > 30 ? ' …' : ''}`);
                }
            }
        } finally { await browser.close(); }
    }
    if (OUT) fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
}

main().catch((e) => { console.error(e); process.exit(1); });
