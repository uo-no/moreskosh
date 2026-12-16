const { chromium } = require('playwright');
const OUT=require('path').join(__dirname,'screenshots');
const TXT='語をタップすると、原語と語義が見られます';
const res=[];
function ok(name, pass, ev){ res.push([pass?'PASS':'FAIL',name,JSON.stringify(ev)]); }
(async () => {
  const b = await chromium.launch();
  async function open(opts, url, lang, ss){
    const ctx = await b.newContext({ viewport:opts.vp, isMobile:!!opts.mobile, hasTouch:!!opts.mobile, deviceScaleFactor:2, locale:'ja-JP' });
    await ctx.addInitScript((l) => { try { localStorage.setItem('fg_guide_seen','1'); localStorage.setItem('fg_guide_ext_seen','1'); if(l) localStorage.setItem('app_lang', l);} catch(_){} }, lang);
    const p = await ctx.newPage(); await p.goto('http://localhost:8765'+url,{waitUntil:'networkidle'}); await p.waitForTimeout(3000);
    
    return {ctx,p};
  }
  const st = p => p.evaluate(() => { const n=[...document.querySelectorAll('.first10s-tap-note')]; const v=n.filter(e=>getComputedStyle(e).display!=='none'); const e=v[0];
     const he=document.querySelector('.app-header'); const hdr=he?he.getBoundingClientRect():{height:-1}; const fv=document.querySelector('#bible-text-area .verse-block');
     return { count:n.length, visible:v.length, text:e&&e.textContent, top:e&&Math.round(e.getBoundingClientRect().top), bottom:e&&Math.round(e.getBoundingClientRect().bottom), headerH:Math.round(hdr.height), lang:document.documentElement.lang, firstVerseTop: fv&&Math.round(fv.getBoundingClientRect().top), inLanding: e? e.parentElement===document.querySelector('#bible-text-area .chapter-block'):null }; });
  // 1 mobile JA
  let {ctx,p} = await open({vp:{width:390,height:844},mobile:true}, '/', null);
  let s = await st(p); ok('mobile JA: 1つ・見える・最初の1画面', s.visible===1 && s.text===TXT && s.bottom<844 && s.top>=s.headerH, s);
  ok('mobile JA: ヘッダー高さ不変(51)', s.headerH===51, s.headerH);
  await p.screenshot({path:OUT+'/impl-mobile-ja.png'});
  // header ops
  await p.click('#mobile-location-btn'); await p.waitForTimeout(800);
  const picker = await p.evaluate(()=>{ const c=[...document.querySelectorAll('*')].filter(e=>/book-picker|bookpicker|mobile-book/i.test(e.id+' '+e.className) && e.getBoundingClientRect().height>100); return c.length; });
  ok('mobile JA: 書名・章ボタンが開く', picker>0, picker);
  await p.screenshot({path:OUT+'/impl-mobile-ja-picker.png'});
  await ctx.close();
  // tap a word still opens peek ; scroll away
  ({ctx,p} = await open({vp:{width:390,height:844},mobile:true}, '/', null));
  await (await p.$('#bible-text-area .verse-block .ja-seg')).tap(); await p.waitForTimeout(1200);
  ok('mobile JA: 語タップでピークが開く', await p.evaluate(()=>!!document.getElementById('word-peek')), '');
  await p.evaluate(()=>{ const c=document.getElementById('word-peek'); if(c) c.remove(); document.getElementById('main-reading-area').scrollTop=400; }); await p.waitForTimeout(600);
  s = await st(p); ok('mobile JA: スクロールで流れる', s.bottom<s.headerH, s);
  // continue scrolling to next chapter: count stays 1
  for (let i=0;i<30;i++){ await p.evaluate(()=>{document.getElementById('main-reading-area').scrollTop+=1500}); await p.waitForTimeout(250); }
  await p.waitForTimeout(1500);
  const chs = await p.evaluate(()=>({blocks:document.querySelectorAll('.chapter-block').length, notes:document.querySelectorAll('.first10s-tap-note').length}));
  ok('mobile JA: 続きの章には付かない', chs.blocks>=2 && chs.notes===1, chs);
  await ctx.close();
  // shared verse link
  ({ctx,p} = await open({vp:{width:390,height:844},mobile:true}, '/?book=JHN&ch=3&verse=16', null));
  s = await st(p); ok('mobile JA 節リンク着地: 要素あり（章先頭）', s.count===1, s);
  await p.screenshot({path:OUT+'/impl-mobile-ja-verselink.png'}); await ctx.close();
  // narrow 360 / 320
  for (const w of [360,320]) { ({ctx,p} = await open({vp:{width:w,height:740},mobile:true}, '/', null)); s=await st(p);
    ok('mobile JA '+w+'px: 見える', s.visible===1 && s.bottom<740, s); await p.screenshot({path:OUT+'/impl-mobile-ja-'+w+'.png'}); await ctx.close(); }
  // other langs mobile
  for (const l of ['en','es','sv']) { ({ctx,p} = await open({vp:{width:390,height:844},mobile:true}, '/', l)); s=await st(p);
    ok('mobile '+l+': 出ない', s.visible===0 && s.lang===l, s); if(l==='en') await p.screenshot({path:OUT+'/impl-mobile-en.png'}); await ctx.close(); }
  // desktop JA: note hidden, pill note still visible
  ({ctx,p} = await open({vp:{width:1280,height:800}}, '/', null)); s=await st(p);
  const pill = await p.evaluate(()=>{const e=document.querySelector('.guide-entry-note'); return e && getComputedStyle(e).display!=='none' && e.getBoundingClientRect().width>0;});
  ok('desktop JA: 本文の一文は出ない・ピル脇の一文は従来どおり', s.visible===0 && pill, {s,pill});
  await p.screenshot({path:OUT+'/impl-desktop-ja.png'}); await ctx.close();
  ({ctx,p} = await open({vp:{width:901,height:800}}, '/', null)); s=await st(p); ok('desktop 901px JA: 出ない', s.visible===0, s); await ctx.close();
  ({ctx,p} = await open({vp:{width:900,height:800}}, '/', null)); s=await st(p); ok('900px JA: 出る', s.visible===1, s); await ctx.close();
  await b.close();
  for (const r of res) console.log(r.join('  '));
})();
