const { chromium } = require('playwright');
const TXT = '語をタップすると、原語と語義が見られます';
const NOTE_CSS = 'font-size:var(--text-caption);color:var(--text-sub);line-height:1.4;';
const variants = {
  'd-current': null,
  'a-header-strip': (TXT, NOTE_CSS) => {
    const h = document.querySelector('.app-header');
    const d = document.createElement('div'); d.textContent = TXT;
    d.setAttribute('style', NOTE_CSS + 'text-align:center;padding:0 12px 6px;white-space:nowrap;');
    h.appendChild(d);
    const ml = document.querySelector('.main-layout') || document.getElementById('main-reading-area');
    return { headerH: h.getBoundingClientRect().height };
  },
  'b-body-top': (TXT, NOTE_CSS) => {
    const cb = document.querySelector('#bible-text-area .chapter-block');
    const d = document.createElement('div'); d.textContent = TXT;
    d.setAttribute('style', NOTE_CSS + 'padding:10px 20px 0 20px;');
    cb.insertBefore(d, cb.firstChild);
    return {};
  },
  'c-more-entry': (TXT, NOTE_CSS) => {
    const more = document.getElementById('mobile-more-btn');
    const d = document.createElement('span'); d.textContent = TXT;
    d.setAttribute('style', NOTE_CSS + 'font-size:11px;position:absolute;right:48px;top:8px;width:96px;text-align:right;line-height:1.25;');
    more.parentElement.style.position = 'relative';
    more.parentElement.appendChild(d);
    const r = d.getBoundingClientRect(), l = document.getElementById('mobile-location-btn').getBoundingClientRect();
    return { noteLeft: r.left, noteH: r.height, locRight: l.right, overlap: r.left < l.right };
  },
};
(async () => {
  const b = await chromium.launch();
  for (const [name, fn] of Object.entries(variants)) {
    const ctx = await b.newContext({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true, deviceScaleFactor:2, locale:'ja-JP' });
    await ctx.addInitScript(() => { try { localStorage.setItem('fg_guide_seen','1'); } catch(_){} });
    const p = await ctx.newPage();
    await p.goto('http://localhost:8765/', { waitUntil:'networkidle' });
    await p.waitForTimeout(3000);
    let r = {};
    if (fn) r = await p.evaluate(`(${fn.toString()})(${JSON.stringify(TXT)}, ${JSON.stringify(NOTE_CSS)})`);
    await p.waitForTimeout(400);
    const m = await p.evaluate(() => {
      const vs=[...document.querySelectorAll('#bible-text-area .verse-block')];
      return { firstVerseTop: Math.round(vs[0].getBoundingClientRect().top), fullyVisibleVerses: vs.filter(v=>v.getBoundingClientRect().bottom<=844).length,
        mraTop: Math.round(document.getElementById('main-reading-area').getBoundingClientRect().top) };
    });
    console.log(name, JSON.stringify({...r, ...m}));
    await p.screenshot({ path:`shots/${name}.png` });
    if (name === 'b-body-top') { await p.evaluate(()=>{document.getElementById('main-reading-area').scrollTop=300;}); await p.waitForTimeout(500); await p.screenshot({ path:`shots/${name}-scrolled.png` }); }
    await ctx.close();
  }
  await b.close();
})();
