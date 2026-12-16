const fs=require('fs');
const path=require('path');
const { chromium }=require('playwright');
// Milestone 2 stability run: pixel parity, keyboard-only use, mobile layouts, Excel/JSON fixtures,
// unusual dataset sizes, reset/restore and recovery. Needs Playwright + Chromium (not part of npm test).
// Serve the repo on :4174 and the untouched reference commit f1b3a99 on :4175, then:
//   node tests/browser/stability.cjs [outDir]
// Fixtures: tests/browser/make-fixtures.py builds the openpyxl workbooks. The others were made by hand:
// libreoffice-resaved.xlsx (the fictional example re-saved by LibreOffice Calc), uppercase-extension.XLSX
// (a copy of the fictional example), json-*.json (the exported JSON with one field broken), and
// empty/random/plain/csv-renamed/bad/null/array files.
const OUT=(process.argv[2]||'browser-evidence/stability')+'/';fs.mkdirSync(OUT,{recursive:true});
const BASE='http://localhost:4174/explorer.html',REF='http://localhost:4175/explorer.html';
const FX=path.join(__dirname,'fixtures');
const WB=path.join(__dirname,'../../examples/scenario_explorer_fictional_workbook.xlsx');
const results=[];
const check=(name,ok,detail='')=>{results.push({name,ok:!!ok,detail});console.log((ok?'PASS ':'FAIL ')+name+(detail?' | '+detail:''));};
const settle=p=>p.waitForTimeout(1300);
const diagnostics=p=>p.waitForFunction(()=>!/^Reading/.test(document.getElementById('workbook-diagnostics').textContent),null,{timeout:20000});

async function openImport(p,file){
  if(await p.$eval('#refine-dropdown',e=>e.hidden))await p.click('#refine-toggle');await p.click('#import-excel');
  await p.setInputFiles('#scenario-file',file);await diagnostics(p);
}
async function apply(p){await Promise.all([p.waitForNavigation(),p.click('text=Apply to radial explorer')]);await settle(p);}
async function restore(p){
  if(await p.$eval('#import-excel-panel',e=>e.hidden)){
    if(await p.$eval('#refine-dropdown',e=>e.hidden))await p.click('#refine-toggle');
    await p.click('#import-excel');
  }
  await Promise.all([p.waitForNavigation(),p.click('text=Restore portfolio')]);await settle(p);
}
// Pixel count of differences between two PNG buffers, decoded in the page.
async function pixelDiff(page,a,b){
  if(a.equals(b))return 0;
  return page.evaluate(async([x,y])=>{
    const load=async s=>{const i=new Image();i.src='data:image/png;base64,'+s;await i.decode();return i;};
    const [A,B]=await Promise.all([load(x),load(y)]);
    if(A.width!==B.width||A.height!==B.height)return -1;
    const read=i=>{const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const g=c.getContext('2d');g.drawImage(i,0,0);return g.getImageData(0,0,i.width,i.height).data;};
    const da=read(A),db=read(B);let n=0;for(let k=0;k<da.length;k+=4)if(da[k]!==db[k]||da[k+1]!==db[k+1]||da[k+2]!==db[k+2])n++;return n;
  },[a.toString('base64'),b.toString('base64')]);
}

async function parity(browser){
  for(const [label,opts] of [['desktop 1440x900',{viewport:{width:1440,height:900}}],['laptop 1024x768',{viewport:{width:1024,height:768}}],
    ['phone 390x844',{viewport:{width:390,height:844},isMobile:true,hasTouch:true}]]){
    const ctx=await browser.newContext({...opts,deviceScaleFactor:1});
    const ref=await ctx.newPage(),cur=await ctx.newPage();
    await ref.goto(REF);await cur.goto(BASE);await settle(ref);await settle(cur);
    // V73 changes link colours (primary-domain rule) and adds a linked-signal list to the domain panel on purpose.
    // Parity therefore paints every link in the same neutral style and hides that list in both pages: everything else must still match pixel for pixel.
    const mask='.network-edge{stroke:#a9b2ba!important;stroke-width:.9px!important;stroke-opacity:.4!important;transition:none!important}.linked-signals,.backcast{display:none!important}';
    // The centre photo occasionally rasterizes a few pixels differently between page loads (seen on unchanged main too),
    // so a failing pair is re-shot after a reload, up to 3 times, before the difference counts.
    const shot=async p=>{await p.addStyleTag({content:mask});return p.screenshot();};
    const same=async(redo)=>{let n=-1;for(let i=0;i<3&&n!==0;i++){if(i)await redo();r=await shot(ref);c=await shot(cur);n=await pixelDiff(cur,r,c);}return n===0;};
    const reload=async(after=async()=>{})=>{for(const p of [ref,cur]){await p.goto(p===ref?REF:BASE);await settle(p);await after(p);}};
    const tag=label.split(' ')[0];
    let r,c;const ok=await same(()=>reload());fs.writeFileSync(OUT+`parity-${tag}-default.png`,c);
    check(`pixel parity (links masked), default view, ${label}`,ok);
    if(tag!=='phone'){
      // A mouse click on a domain keeps focus on the redrawn node now; it must not draw a focus ring.
      for(const p of [ref,cur]){await p.click('[data-node-id="trust"] .node-circle');await p.mouse.move(2,2);await settle(p);}
      check(`pixel parity (links masked), after mouse click on a domain, ${label}`,await same(()=>reload(async p=>{await p.click('[data-node-id="trust"] .node-circle');await p.mouse.move(2,2);await settle(p);})));
    }
    for(const p of [ref,cur]){await p.goto(p===ref?REF:BASE);await settle(p);}
    for(const p of [ref,cur]){await p.click('#scenario-options button >> nth=3');await p.mouse.move(2,2);await settle(p);}
    check(`pixel parity (links masked), Ideal future selected, ${label}`,await same(()=>reload(async p=>{await p.click('#scenario-options button >> nth=3');await p.mouse.move(2,2);await settle(p);})));
    for(const p of [ref,cur]){await p.goto(p===ref?REF:BASE);await settle(p);}
    await openImport(cur,WB);await apply(cur);await restore(cur);
    const restored=await same(async()=>{await reload();});fs.writeFileSync(OUT+`parity-${tag}-restored.png`,c);
    check(`pixel parity (links masked), after import then Restore portfolio, ${label}`,restored);
    await ctx.close();
  }
}

// V73 quick wins: hover link preview, linked signals in the domain panel, visible filter count, primary-domain link accents.
async function quickWins(browser){
  const ctx=await browser.newContext({viewport:{width:1440,height:900}});const p=await ctx.newPage();
  await p.goto(BASE);await settle(p);
  const sig=await p.evaluate(()=>window.__scenarioExplorer.getState().signalIds[3]);
  await p.hover(`[data-node-id="${sig}"] .node-circle`);
  const hover=await p.evaluate(id=>{const n=document.querySelectorAll('.network-edge.is-preview').length;
    const t=document.getElementById('node-tooltip').getBoundingClientRect(),c=document.querySelector(`[data-node-id="${id}"] .node-circle`).getBoundingClientRect();
    return {n,expected:document.querySelectorAll(`.network-edge[data-edge^="${id}/"]`).length,dist:Math.hypot((t.left+t.right)/2-(c.left+c.right)/2,(t.top+t.bottom)/2-(c.top+c.bottom)/2)};},sig);
  check('hover previews every link of a signal',hover.n>0&&hover.n===hover.expected,JSON.stringify(hover));
  check('hover card sits beside the hovered node',hover.dist<200,`${Math.round(hover.dist)}px`);
  await p.mouse.move(2,2);
  check('moving away clears the preview',await p.$$eval('.network-edge.is-preview',e=>e.length)===0);
  await p.click('[data-node-id="trust"] .node-circle');await settle(p);
  const accents=await p.evaluate(()=>[...document.querySelectorAll('.network-edge.is-highlight:not(.theme-link)')].map(e=>e.getAttribute('data-edge')));
  const primaries=await p.evaluate(()=>window.SCENARIO_EXPLORER_DATA.signals.map((a,i)=>a[1]==='trust'?'s'+String(i+1).padStart(2,'0')+'/trust':null).filter(Boolean));
  check('domain view: blue links are exactly the signals whose main domain it is',accents.length===primaries.length&&primaries.every(id=>accents.includes(id)),`${accents.length} blue, ${primaries.length} primary`);
  const list=await p.$$eval('.linked-signal-list button',b=>b.map(x=>x.dataset.signal));
  const linked=await p.evaluate(()=>window.SCENARIO_EXPLORER_DATA.signals.filter(a=>a[1]==='trust'||a[2].includes('trust')).length);
  check('domain panel lists every linked signal',list.length===linked,`${list.length} of ${linked}`);
  await p.click('.linked-signal-list button >> nth=0');await settle(p);
  check('a linked signal in the panel opens its network',(await p.evaluate(()=>window.__scenarioExplorer.getState().topicRoot))===list[0]);
  await p.goto(BASE);await settle(p);
  check('no signal count is shown without filters',!(await p.$eval('#filter-count',e=>e.classList.contains('filter-count-visible'))));
  await p.click('#steep-toggle');await p.click('#steep-filters input >> nth=0');await settle(p);
  const count=await p.$eval('#filter-count',e=>e.textContent);
  check('a visible signal count appears once a filter hides signals',await p.$eval('#filter-count',e=>e.classList.contains('filter-count-visible')&&!e.classList.contains('sr-only'))&&/of 40 signals/.test(count),count);
  await p.click('#refine-toggle');await p.click('#reset-filters');await settle(p);
  check('Reset filters hides the count again',!(await p.$eval('#filter-count',e=>e.classList.contains('filter-count-visible'))));
  await ctx.close();
}

// V74: search, Escape, panel arrows label, shareable links, legend, zoom, ring arrow keys, dense labels.
async function v74(browser){
  const ctx=await browser.newContext({viewport:{width:1440,height:900}});const p=await ctx.newPage();
  const st=()=>p.evaluate(()=>__scenarioExplorer.getState());
  await p.goto(BASE);await settle(p);
  check('v74: default view has no URL hash',(await p.evaluate(()=>location.hash))==='');
  await p.click('#refine-toggle');await p.fill('#signal-search','cyber');await settle(p);
  let s=await st();check('v74: search narrows the signals',s.count>=1&&s.count<5,`${s.count} shown`);
  check('v74: search shows in the URL and marks Refine as filtered',(await p.evaluate(()=>location.hash)).includes('q=cyber')&&await p.$eval('#refine-toggle',e=>e.classList.contains('is-filtered')));
  await p.click('#reset-filters');await settle(p);
  s=await st();check('v74: Reset filters clears the search',s.count===40&&(await p.inputValue('#signal-search'))==='');
  // Ring navigation
  await p.focus('[data-node-id="trust"]');
  const ring=[];for(let i=0;i<8;i++){ring.push(await p.evaluate(()=>document.activeElement.getAttribute('data-node-id')));await p.keyboard.press('ArrowRight');}
  check('v74: ArrowRight visits all 8 domains clockwise and wraps',new Set(ring).size===8&&(await p.evaluate(()=>document.activeElement.getAttribute('data-node-id')))==='trust',ring.join(','));
  await p.keyboard.press('ArrowLeft');
  check('v74: ArrowLeft goes anticlockwise',(await p.evaluate(()=>document.activeElement.getAttribute('data-node-id')))===ring[7]);
  await p.focus('.signals-layer .node-click[tabindex="0"]');await p.keyboard.press('End');
  const last=await p.evaluate(()=>document.activeElement.getAttribute('data-node-id'));await p.keyboard.press('Home');
  const first=await p.evaluate(()=>document.activeElement.getAttribute('data-node-id'));
  check('v74: Home/End jump to the ends of the signal ring',first!==last&&/^s\d\d$/.test(first)&&/^s\d\d$/.test(last),`${first}..${last}`);
  check('v74: only one signal is a Tab stop',(await p.$$eval('.signals-layer .node-click[tabindex="0"]',n=>n.length))===1);
  // Escape steps back out of a signal network
  await p.click('[data-node-id="trust"] .node-circle');await settle(p);
  await p.click('[data-node-id="s04"] .node-circle');await settle(p);
  check('v74: panel arrows in a signal network say where they go',(await p.textContent('#panel-view-label'))==='Explore futures');
  const hash=await p.evaluate(()=>location.hash);
  check('v74: a signal network is written to the URL',hash==='#signal=s04',hash);
  await p.keyboard.press('Escape');await settle(p);
  s=await st();check('v74: Escape returns from a signal network to the previous view',!s.topicRoot&&s.mode==='theme'&&s.selected==='trust',JSON.stringify({m:s.mode,sel:s.selected}));
  // Shareable link opens the same view in a fresh page
  await p.click('#steep-toggle');await p.click('#steep-filters input >> nth=1');await p.click('#steep-toggle');await settle(p);
  const link=await p.evaluate(()=>location.href);
  const q=await ctx.newPage();await q.goto(link);await settle(q);
  const s2=await q.evaluate(()=>__scenarioExplorer.getState());
  check('v74: a copied link reopens the same domain and filters',s2.mode==='theme'&&s2.selected==='trust'&&s2.count===(await st()).count,link.split('#')[1]);
  await q.goto(BASE+'#future=ideal');await settle(q);
  check('v74: a link can open a future',(await q.evaluate(()=>__scenarioExplorer.getState().scenario))==='Ideal');
  await q.goto(BASE+'#signal=s09&focus=s01');await settle(q);
  let s3=await q.evaluate(()=>__scenarioExplorer.getState());
  check('v74: a link can open a signal network, and Back leaves it',s3.topicRoot==='s09');
  await q.click('#clear-selection');await settle(q);
  check('v74: Back from a linked signal network returns to the futures view',!(await q.evaluate(()=>__scenarioExplorer.getState().topicRoot)));
  await q.goto(BASE+'#steep=');await settle(q);
  check('v74: a link with every STEEP box unchecked reopens with no signals',(await q.evaluate(()=>__scenarioExplorer.getState().count))===0);
  await q.goto(BASE+'#domain=trust&future=ideal');await settle(q);
  s3=await q.evaluate(()=>__scenarioExplorer.getState());
  check('v74: a domain link keeps the selected future (centre image)',s3.mode==='theme'&&s3.scenario==='Ideal');
  await q.goto(BASE+'#signal=s04&q=zzz');await settle(q);
  check('v74: a signal network link opens even when a filter hides its root',(await q.evaluate(()=>__scenarioExplorer.getState().topicRoot))==='s04');
  await q.goto(BASE+'#signal=nope&domain=<x>&steep=Bogus');await settle(q);
  s3=await q.evaluate(()=>__scenarioExplorer.getState());
  check('v74: unknown ids in a link fall back safely',s3.mode==='scenario'&&s3.count===40,JSON.stringify({m:s3.mode,c:s3.count}));
  await q.close();
  // Legend
  await p.goto(BASE);await settle(p);
  await p.click('#refine-toggle');await p.click('#legend-toggle');
  check('v74: the legend opens and takes focus',await p.isVisible('#legend-panel')&&(await p.evaluate(()=>document.activeElement.className))==='legend-close');
  await p.keyboard.press('Escape');
  check('v74: Escape closes the legend',!(await p.isVisible('#legend-panel')));
  await p.click('#refine-toggle');await p.click('#copy-link');
  await p.waitForFunction(()=>/Link copied|Copy the address bar/.test(document.getElementById('copy-link').textContent),null,{timeout:4000}).catch(()=>{});
  check('v74: Copy link gives feedback',/Link copied|Copy the address bar/.test(await p.textContent('#copy-link')),await p.textContent('#copy-link'));
  // Ctrl + wheel (trackpad pinch) zoom and reset; plain wheel does not zoom
  await p.keyboard.press('Escape');
  const box=await p.$eval('.svg-stage',e=>{const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
  await p.mouse.move(box.x,box.y);await p.mouse.wheel(0,-300);await p.waitForTimeout(200);
  check('v74: plain scrolling does not zoom',(await p.evaluate(()=>__scenarioExplorer.getZoom()))===1);
  await p.keyboard.down('Control');await p.mouse.wheel(0,-25);await p.keyboard.up('Control');await p.waitForTimeout(300);
  const k=await p.evaluate(()=>__scenarioExplorer.getZoom());
  check('v74: Ctrl + scroll zooms in and shows Reset zoom',k>1&&await p.isVisible('#zoom-reset'),`k=${k.toFixed(2)}`);
  await p.click('[data-node-id="trust"] .node-circle');await settle(p);
  check('v74: nodes can still be clicked while zoomed',(await st()).selected==='trust');
  await p.click('#zoom-reset');await p.waitForTimeout(800);
  check('v74: Reset zoom returns to the full view',(await p.evaluate(()=>__scenarioExplorer.getZoom()))===1&&!(await p.isVisible('#zoom-reset'))&&(await p.$eval('#radial-network',e=>e.style.transform))==='');
  await ctx.close();
  // Two-finger pinch on a phone, through raw touch events.
  const m=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const mp=await m.newPage();
  await mp.goto(BASE);await settle(mp);
  const r=await mp.$eval('.svg-stage',e=>{const b=e.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2};});
  const cdp=await m.newCDPSession(mp);
  const touch=(type,pts)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map(([x,y],i)=>({x,y,id:i}))});
  await touch('touchStart',[[r.x-20,r.y],[r.x+20,r.y]]);
  for(let d=20;d<=90;d+=10)await touch('touchMove',[[r.x-d,r.y],[r.x+d,r.y]]);
  await touch('touchEnd',[]);await mp.waitForTimeout(300);
  const mk=await mp.evaluate(()=>__scenarioExplorer.getZoom());
  check('v74: two-finger pinch zooms the network on a phone',mk>1.5,`k=${mk.toFixed(2)}`);
  fs.writeFileSync(OUT+'v74-phone-pinched.png',await mp.screenshot());
  await mp.tap('#zoom-reset');await mp.waitForTimeout(800);
  const before=await mp.evaluate(()=>scrollY);
  await touch('touchStart',[[r.x,r.y+100]]);for(let d=10;d<=200;d+=20)await touch('touchMove',[[r.x,r.y+100-d]]);await touch('touchEnd',[]);await mp.waitForTimeout(500);
  check('v74: one finger on the network still scrolls the page when not zoomed',(await mp.evaluate(()=>scrollY))>before&&(await mp.evaluate(()=>__scenarioExplorer.getZoom()))===1);
  await m.close();
  // Dense labels on the 80-domain / 800-signal fixture
  const d=await browser.newContext({viewport:{width:1440,height:900}});const dp=await d.newPage();
  await dp.goto(BASE);await settle(dp);await openImport(dp,path.join(FX,'max-80-800-30-30.xlsx'));await apply(dp);
  const dense=await dp.evaluate(()=>{const v=[...document.querySelectorAll('.is-signal .outer-label')].filter(t=>getComputedStyle(t).display!=='none').length;return {v,cls:document.getElementById('radial-network').getAttribute('class')};});
  check('v74: 800 signals show only focused names, not all 800',dense.v<=40&&/is-dense-signals/.test(dense.cls),JSON.stringify(dense));
  fs.writeFileSync(OUT+'v74-dense-800.png',await dp.screenshot());
  const id=await dp.$eval('.signals-layer .node-click:not(.is-hidden)',n=>n.getAttribute('data-node-id'));
  await dp.hover(`[data-node-id="${id}"] .node-circle`,{force:true});
  check('v74: hovering a signal in a dense network shows its name',await dp.$eval(`[data-node-id="${id}"] .outer-label`,t=>getComputedStyle(t).display!=='none'));
  await restore(dp);await d.close();
}

// V75: sources, impact/uncertainty, directions per future, PNG export, backcasting path, guided tour.
async function v75(browser){
  const ctx=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true});const p=await ctx.newPage();
  const st=()=>p.evaluate(()=>__scenarioExplorer.getState());
  await p.goto(BASE);await settle(p);
  const portfolio=await p.evaluate(()=>({radii:[...new Set([...document.querySelectorAll('.signals-layer .node-circle')].map(c=>c.getAttribute('r')))],
    marks:document.querySelectorAll('.direction-mark').length,impactHidden:document.getElementById('impact-filter').hidden}));
  check('v75: portfolio keeps its original dots, no arrows, no impact filter',portfolio.radii.length===1&&portfolio.radii[0]==='10.8'&&portfolio.marks===0&&portfolio.impactHidden,JSON.stringify(portfolio));
  await p.click('#scenario-options button >> nth=3');await settle(p);
  const milestones=await p.$$eval('.backcast-path li',l=>l.map(x=>x.textContent));
  check('v75: Ideal shows an illustrative path from today with 3 milestones',milestones.length===4&&/2026/.test(milestones[0])&&/Ideal/.test(milestones[3]),milestones.length+' steps');
  await p.click('.backcast-path .linked-signal-list button >> nth=0');await settle(p);
  check('v75: a milestone signal opens its network',(await st()).topicRoot==='s40');
  check('v75: the signal network reads as a futures wheel (direct and knock-on rings)',(await p.$$eval('.wheel-label',l=>l.map(x=>x.textContent).join('|'))).includes('DIRECT EFFECTS'));
  // Guided tour
  await p.goto(BASE);await settle(p);
  await p.click('#refine-toggle');await p.click('#tour-start');await settle(p);
  const steps=[];let guard=0;
  while(guard++<10){steps.push({t:await p.textContent('#tour-title'),m:(await st()).mode});const label=await p.textContent('#tour-card .tour-next');await p.click('#tour-card .tour-next');await settle(p);if(label==='Finish')break;}
  check('v75: the tour walks through overview, domain, signal, futures, preferred future and tools',steps.length===6&&steps[1].m==='theme'&&steps[2].m==='topic'&&steps[4].m==='scenario',steps.map(x=>x.m).join(','));
  check('v75: finishing the tour closes it and returns to the opening view',!(await p.isVisible('#tour-card'))&&(await st()).scenario==='Baseline'&&(await st()).mode==='scenario');
  await p.goto('about:blank');await p.goto(BASE+'#tour');await settle(p);
  check('v75: #tour in the address starts the tour',await p.isVisible('#tour-card'));
  await p.keyboard.press('Escape');await settle(p);
  check('v75: Escape exits the tour',!(await p.isVisible('#tour-card'))&&(await st()).mode==='scenario');
  // Export PNG
  await p.click('#refine-toggle');
  const [dl]=await Promise.all([p.waitForEvent('download',{timeout:15000}),p.click('#export-png')]);
  const file=OUT+'v75-export.png';await dl.saveAs(file);const buf=fs.readFileSync(file);
  const w=buf.readUInt32BE(16),h=buf.readUInt32BE(20);
  check('v75: Save view as image downloads a 2x PNG of the network',buf.slice(1,4).toString()==='PNG'&&w===2000&&h===(800+64+40)*2,`${dl.suggestedFilename()} ${w}x${h}`);
  // Imported foresight fields
  await openImport(p,path.join(FX,'foresight-fields.xlsx'));await apply(p);
  const imp=await p.evaluate(()=>({r0:document.querySelector('[data-node-id="s0"] .node-circle').getAttribute('r'),r1:document.querySelector('[data-node-id="s1"] .node-circle').getAttribute('r'),
    r5:document.querySelector('[data-node-id="s5"] .node-circle').getAttribute('r'),unc:document.querySelector('[data-node-id="s0"]').classList.contains('is-uncertain'),
    marks:[...document.querySelectorAll('.direction-mark')].map(m=>m.textContent).join(''),filter:!document.getElementById('impact-filter').hidden}));
  check('v75: impact sets dot size (5 bigger, 1 smaller, blank unchanged)',Number(imp.r0)>Number(imp.r5)&&Number(imp.r1)<Number(imp.r5)&&imp.r5==='10.8',JSON.stringify(imp));
  check('v75: high uncertainty shows a dashed outline',imp.unc);
  check('v75: directions show as arrows in the first future',imp.marks==='↑↓⇄',imp.marks);
  check('v75: impact filter appears when the workbook has ratings',imp.filter);
  const chips=await p.$$eval('.linked-signals .linked-signal-list button',b=>b.map(x=>x.textContent));
  check('v75: the future panel lists the signals that change there',chips.length===3,chips.join(' / '));
  await p.hover('[data-node-id="s0"] .node-circle');
  check('v75: hover card says how the signal changes in this future',/grows in/.test(await p.textContent('#node-tooltip')));
  await p.mouse.move(2,2);
  await p.click('[data-node-id="s0"] .node-circle');await settle(p);
  const panel=await p.evaluate(()=>({links:[...document.querySelectorAll('.source-list a')].map(a=>a.getAttribute('href')+'|'+a.rel+'|'+a.textContent),
    items:[...document.querySelectorAll('.source-list li')].map(l=>l.textContent),pills:[...document.querySelectorAll('.meta-pill')].map(x=>x.textContent),
    dirs:[...document.querySelectorAll('.signal-direction-list li')].map(l=>l.textContent)}));
  check('v75: sources show web links as links and research IDs as text',panel.links.length===1&&/noopener/.test(panel.links[0])&&/example\.org/.test(panel.links[0])&&panel.items.includes('INT-07 (interview)')&&panel.items.includes('Workshop W2'),JSON.stringify(panel.items));
  check('v75: signal panel shows impact, uncertainty and how it changes across futures',panel.pills.includes('Impact 5 / 5')&&panel.pills.includes('Uncertainty 4 / 5')&&panel.dirs.some(d=>/Grows in/.test(d)),JSON.stringify(panel));
  await p.keyboard.press('Escape');await settle(p);
  await p.click('#refine-toggle');await p.selectOption('#impact-select','4');await settle(p);
  check('v75: impact filter keeps only highly rated signals and goes into the link',(await st()).count===1&&(await p.evaluate(()=>location.hash)).includes('impact=4'));
  await p.click('#reset-filters');await settle(p);
  check('v75: Reset filters clears the impact filter',(await st()).count===12&&(await p.inputValue('#impact-select'))==='0');
  await p.click('#scenario-options button >> nth=2');await settle(p);
  check('v75: imported milestones show as a path in the preferred future',(await p.$$eval('.backcast-path li',l=>l.length))===4);
  const kept=await p.evaluate(()=>{const c=window.ScenarioWorkbookModel.current;return c.signals[0].source.length>0&&c.signals[0].impact===5&&c.scenarios[0].directions.s0==='grows'&&c.scenarios[2].milestones.length===3;});
  check('v75: the saved dataset (and Export JSON) keeps the new fields',kept);
  await restore(p);
  await openImport(p,path.join(FX,'foresight-bad-values.xlsx'));
  const diag=await p.textContent('#workbook-diagnostics');
  check('v75: bad ratings, directions and unknown signal IDs are reported by cell',/Impact/.test(diag)&&/Signal directions/.test(diag)&&/s99/.test(diag),diag.slice(0,200).replace(/\n/g,' / '));
  await ctx.close();
}

async function keyboard(browser){
  const ctx=await browser.newContext({viewport:{width:1440,height:900}});const p=await ctx.newPage();
  await p.goto(BASE);await settle(p);
  const focused=()=>p.evaluate(()=>{const a=document.activeElement;if(!a||a===document.body)return null;
    const r=a.getBoundingClientRect();return {id:a.id||a.getAttribute('data-node-id')||a.textContent.trim().slice(0,30),visible:r.width>0&&r.height>0};});
  const seen=[];let hidden=[];
  for(let i=0;i<70;i++){await p.keyboard.press('Tab');const f=await focused();if(!f)break;seen.push(f.id);if(!f.visible)hidden.push(f.id);}
  // V74: each ring is one Tab stop (roving tabindex); arrow keys move around it (checked in v74()).
  const nodeStops=seen.filter(id=>/^s\d\d$/.test(id)||['trust','technical','supplier','workflow','risk','ai','procurement','service'].includes(id));
  check('keyboard: Tab reaches toolbar, one stop per ring and the panel, with nothing invisible focused',nodeStops.length===2&&seen.includes('panel-body')&&!hidden.length,`${seen.length} stops (${nodeStops.join(',')}), invisible: ${hidden.join(',')||'none'}`);
  await p.focus('[data-node-id="trust"]');await p.keyboard.press('Enter');await settle(p);
  let f=await focused();check('keyboard: Enter on a domain keeps focus on that domain',f&&f.id==='trust',JSON.stringify(f));
  await p.focus('[data-node-id="s01"]');await p.keyboard.press('Enter');await settle(p);
  f=await focused();check('keyboard: Enter on a signal opens its topic and moves focus to Back',f&&f.id==='clear-selection',JSON.stringify(f));
  await p.keyboard.press('Enter');await settle(p);
  check('keyboard: Back returns to the previous view',(await p.evaluate(()=>__scenarioExplorer.getState().mode))==='theme');
  // Import without a mouse. The OS file dialog cannot be driven, so the file is set on the focused input.
  await p.focus('#refine-toggle');await p.keyboard.press('Enter');
  await p.focus('#import-excel');await p.keyboard.press('Enter');
  f=await focused();check('keyboard: opening Import moves focus to the file chooser',f&&f.id==='scenario-file');
  await p.keyboard.press('Escape');await p.waitForTimeout(50);
  f=await focused();check('keyboard: Escape closes Import and focus lands on a visible control',f&&f.visible,JSON.stringify(f));
  await p.focus('#refine-toggle');await p.keyboard.press('Enter');await p.focus('#import-excel');await p.keyboard.press('Enter');
  await p.setInputFiles('#scenario-file',WB);await diagnostics(p);
  await p.keyboard.press('Tab');f=await focused();
  check('keyboard: Tab from the file chooser reaches Apply',f&&f.id==='Apply to radial explorer',JSON.stringify(f));
  await Promise.all([p.waitForNavigation(),p.keyboard.press('Enter')]);await settle(p);
  check('keyboard: Enter on Apply loads the imported dataset',(await p.evaluate(()=>__scenarioExplorer.getState().themeCount))===5);
  await p.focus('#refine-toggle');await p.keyboard.press('Enter');await p.focus('#import-excel');await p.keyboard.press('Enter');
  await p.focus('text=Close');await p.keyboard.press('Enter');await p.waitForTimeout(50);
  f=await focused();check('keyboard: Close returns focus to a visible control',f&&f.visible,JSON.stringify(f));
  await restore(p);await ctx.close();
}

async function mobile(browser){
  for(const [label,vp] of [['390x844',{width:390,height:844}],['320x640',{width:320,height:640}],['768x1024',{width:768,height:1024}],['844x390 landscape',{width:844,height:390}]]){
    const ctx=await browser.newContext({viewport:vp,isMobile:true,hasTouch:true,deviceScaleFactor:1});const p=await ctx.newPage();
    const errs=[];p.on('pageerror',e=>errs.push(e.message));
    await p.goto(BASE);await settle(p);
    const overflow=()=>p.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    check(`mobile ${label}: no sideways page scroll before import`,(await overflow())===0);
    await p.tap('#refine-toggle');await p.tap('#import-excel');
    await p.setInputFiles('#scenario-file',WB);await diagnostics(p);
    const fit=await p.evaluate(()=>{const P=document.getElementById('import-excel-panel'),r=P.getBoundingClientRect();
      return r.left>=0&&r.right<=innerWidth&&r.top>=0&&(r.bottom<=innerHeight||P.scrollHeight>P.clientHeight);});
    check(`mobile ${label}: import panel fits on screen (or scrolls)`,fit);
    await p.screenshot({path:OUT+`mobile-${label.split(' ')[0]}-panel.png`});
    await Promise.all([p.waitForNavigation(),p.tap('text=Apply to radial explorer')]);await settle(p);
    check(`mobile ${label}: no sideways page scroll after import`,(await overflow())===0);
    const s=await p.evaluate(()=>__scenarioExplorer.getState());
    await p.tap(`[data-node-id="${s.domainIds[0]}"] .node-circle`);await settle(p);
    check(`mobile ${label}: tapping an imported domain selects it`,(await p.evaluate(()=>__scenarioExplorer.getState().mode))==='theme');
    await p.screenshot({path:OUT+`mobile-${label.split(' ')[0]}-imported.png`,fullPage:true});
    check(`mobile ${label}: no page errors`,!errs.length,errs.join('; '));
    await restore(p);await ctx.close();
  }
}

const expected={
  'libreoffice-resaved.xlsx':'apply','openpyxl-sharedstrings.xlsx':'apply','excel-date-cell.xlsx':'apply','uppercase-extension.XLSX':'apply',
  'extra-column-reordered.xlsx':'apply','sheet-order-extra-sheet.xlsx':'apply','whitespace-and-float.xlsx':'apply','focus-list-spacing.xlsx':'apply',
  'no-angles.xlsx':'apply','minimal-1-1-1-1.xlsx':'apply','two-domains.xlsx':'apply','medium-12-60-8-6.xlsx':'apply','max-80-800-30-30.xlsx':'apply',
  'over-limit-81-domains.xlsx':'reject','long-names.xlsx':'reject','formula.xlsx':'reject','missing-sheet.xlsx':'reject','missing-column.xlsx':'reject',
  'empty.xlsx':'reject','random.xlsx':'reject','csv-renamed.xlsx':'reject','plain.csv':'reject','empty.json':'reject','bad.json':'reject',
  'null.json':'reject','array.json':'reject','json-missing-focus.json':'reject','json-paragraphs-string.json':'reject','json-name-number.json':'reject',
  'json-missing-domains.json':'reject','json-domain-null.json':'reject','json-proto.json':'reject','json-window-label-number.json':'reject',
  'json-scenario-no-paragraphs.json':'reject','json-not-synthetic.json':'reject','zip-size-lie.xlsx':'reject',
  'reserved-domain-ids.xlsx':'apply'
};
async function fixtures(browser){
  const ctx=await browser.newContext({viewport:{width:1440,height:900}});
  for(const [file,want] of Object.entries(expected)){
    const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
    await p.goto(BASE);await p.waitForTimeout(300);
    await openImport(p,path.join(FX,file));
    const diag=await p.textContent('#workbook-diagnostics');
    const can=!(await p.$eval('text=Apply to radial explorer',e=>e.disabled));
    let detail=diag.split('\n')[0].slice(0,110);
    let ok=(want==='apply')===can&&!/Cannot read|is not a function|undefined/.test(diag);
    if(can&&want==='apply'){
      await apply(p);
      const nav=await p.evaluate(()=>{try{const e=window.__scenarioExplorer,s=e.getState();e.selectTheme(s.domainIds[0]);e.selectSignal(s.signalIds[0]);e.back();e.selectScenario(s.scenarioCount-1);
        const labels=[...document.querySelectorAll('.theme-label')].map(t=>t.textContent).join('|');
        if(/Trust and/.test(labels))return 'FAIL portfolio label shown for an imported domain: '+labels;
        return `${s.themeCount} domains, ${s.total} signals, ${s.scenarioCount} futures`;}catch(x){return 'FAIL '+x.message;}});
      ok=ok&&!nav.startsWith('FAIL');detail=nav;
      await p.screenshot({path:OUT+`fixture-${file}.png`});
      await restore(p);
    }
    check(`fixture ${file}: ${want}`,ok&&!errs.length,detail+(errs.length?' | errors: '+errs.join('; '):''));
    await p.close();
  }
  await ctx.close();
}

async function resetAndRecovery(browser){
  const ctx=await browser.newContext({viewport:{width:1440,height:900}});const p=await ctx.newPage();
  await p.goto(BASE);await settle(p);await openImport(p,WB);await apply(p);
  await p.reload();await settle(p);
  check('reset: imported dataset survives a reload in the same tab',(await p.evaluate(()=>__scenarioExplorer.getState().themeCount))===5);
  const other=await (await browser.newContext()).newPage();await other.goto(BASE);await settle(other);
  check('reset: a new browser session still opens the portfolio',(await other.evaluate(()=>__scenarioExplorer.getState().themeCount))===8);
  await p.click('#steep-toggle');await p.uncheck('#steep-filters input >> nth=0');await p.click('#refine-toggle');
  const h=await p.$$eval('#horizon-select option',o=>o.map(x=>x.value));await p.selectOption('#horizon-select',h[1]);
  await p.click('#reset-filters');await settle(p);
  const s=await p.evaluate(()=>__scenarioExplorer.getState());
  check('reset: Reset filters shows every imported signal again',s.count===s.total,`${s.count} of ${s.total}`);
  await restore(p);
  check('reset: Restore portfolio returns the 8-domain portfolio and clears the saved import',
    (await p.evaluate(()=>[__scenarioExplorer.getState().themeCount,sessionStorage.getItem('scenarioExplorer.radial.v1')]))+''==='8,');
  // Recovery: a saved import the explorer cannot draw must not strand the user.
  await openImport(p,WB);await apply(p);
  await p.addInitScript(()=>Object.defineProperty(window,'__scenarioExplorer',{configurable:true,get(){return undefined;},set(){}}));
  await p.reload();await p.waitForTimeout(800);
  const panelShown=await p.$eval('#import-excel-panel',e=>!e.hidden);
  check('recovery: if the explorer cannot draw a saved import, the Restore panel opens and the import is cleared',
    panelShown&&(await p.evaluate(()=>sessionStorage.getItem('scenarioExplorer.radial.v1')))===null);
  await ctx.close();
}

(async()=>{
  const browser=await chromium.launch();
  const only=process.env.ONLY;
  for(const section of [parity,quickWins,v74,v75,keyboard,mobile,fixtures,resetAndRecovery].filter(f=>!only||f.name===only)){
    try{await section(browser);}catch(e){check(section.name+' crashed',false,e.message.split('\n')[0]);}
  }
  await browser.close();
  fs.writeFileSync(OUT+'results.json',JSON.stringify(results,null,1));
  const failed=results.filter(r=>!r.ok).length;
  console.log(`\n${results.length-failed} passed, ${failed} failed`);
  process.exit(failed?1:0);
})();
