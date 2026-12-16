const fs=require('fs');
const { chromium } = require('playwright');
// Browser acceptance run for Refine > Import Excel. Needs Playwright + Chromium (not part of npm test).
// Serve the repo on :4174 and a pre-import reference copy (commit f1b3a99) on :4175, then:
//   node tests/browser/import-acceptance.cjs [outDir]
const path=require('path');
const OUT=(process.argv[2]||'browser-evidence')+'/';fs.mkdirSync(OUT,{recursive:true});
const WB=path.join(__dirname,'../../examples/scenario_explorer_fictional_workbook.xlsx');
(async()=>{
  const b=await chromium.launch();
  const log=[];const errs=[];
  const ctx=await b.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1,acceptDownloads:true});
  const p=await ctx.newPage();
  p.on('console',m=>{if(m.type()==='error'||m.type()==='warning')errs.push(m.type()+': '+m.text())});
  p.on('pageerror',e=>errs.push('pageerror: '+e.message));
  const st=()=>p.evaluate(()=>window.__scenarioExplorer.getState());
  const settle=()=>p.waitForTimeout(1200);
  // original reference
  const r=await ctx.newPage();
  await r.goto('http://localhost:4175/explorer.html');await r.waitForLoadState('networkidle');await r.waitForTimeout(1200);
  await r.screenshot({path:OUT+'01-reference-original.png'});
  log.push(['reference state',await r.evaluate(()=>window.__scenarioExplorer.getState())]);
  await p.goto('http://localhost:4174/explorer.html');await p.waitForLoadState('networkidle');await settle();
  await p.screenshot({path:OUT+'02-pr3-default.png'});
  log.push(['pr3 default',await st()]);
  // import
  await p.click('#refine-toggle');await p.waitForTimeout(300);
  await p.screenshot({path:OUT+'03-refine-open.png'});
  await p.click('#import-excel');
  await p.setInputFiles('#scenario-file',WB);
  await p.waitForFunction(()=>document.getElementById('workbook-diagnostics').textContent!=='Reading file locally...');
  log.push(['diagnostics',await p.textContent('#workbook-diagnostics')]);
  log.push(['preview',await p.evaluate(()=>document.querySelector('#import-excel-panel p:last-of-type').textContent)]);
  await p.screenshot({path:OUT+'04-import-preview.png'});
  await Promise.all([p.waitForNavigation(),p.click('text=Apply to radial explorer')]);
  await p.waitForLoadState('networkidle');await settle();
  await p.screenshot({path:OUT+'05-imported-overview.png'});
  const s=await st();log.push(['imported state',s]);
  log.push(['horizon options',await p.$$eval('#horizon-select option',o=>o.map(x=>x.textContent))]);
  log.push(['class options',await p.$$eval('#classification-select option',o=>o.map(x=>x.textContent))]);
  log.push(['steep',await p.$$eval('#steep-filters input',o=>o.map(x=>x.dataset.steep))]);
  log.push(['scenario buttons',await p.$$eval('#scenario-options button',o=>o.map(x=>x.textContent.trim()))]);
  log.push(['svg text labels',await p.$$eval('#radial-network text',o=>o.map(x=>x.textContent))]);
  // explore: select domain
  await p.evaluate(id=>window.__scenarioExplorer.selectTheme(id),s.domainIds[0]);await settle();
  await p.screenshot({path:OUT+'06-imported-domain-selected.png'});
  log.push(['domain selected',await st(),await p.textContent('#panel-title')]);
  // click a domain node via real mouse too
  // switch futures via buttons
  const btns=await p.$$('#scenario-options button');
  for(let i=0;i<btns.length;i++){await (await p.$$('#scenario-options button'))[i].click();await settle();
    await p.screenshot({path:OUT+`07-imported-future-${i+1}.png`});
    log.push(['future '+(i+1),(await st()).scenario,await p.textContent('#panel-title'),await p.textContent('#panel-eyebrow')]);}
  // signal topic
  await p.evaluate(id=>window.__scenarioExplorer.selectSignal(id),s.signalIds[0]);await settle();
  await p.screenshot({path:OUT+'08-imported-signal.png'});
  log.push(['signal',await st(),await p.textContent('#panel-title')]);
  // horizon filter
  await p.evaluate(()=>window.__scenarioExplorer.back&&window.__scenarioExplorer.back());
  const h=await p.$$eval('#horizon-select option',o=>o.map(x=>x.value));
  await p.click('#refine-toggle');await p.selectOption('#horizon-select',h[1]);await settle();
  log.push(['horizon filter '+h[1],(await st()).count,'of',(await st()).total]);
  await p.screenshot({path:OUT+'09-imported-horizon-filter.png'});
  await p.selectOption('#horizon-select','all');
  // export JSON
  await p.click('#import-excel');
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('text=Export JSON')]);
  const jp=OUT+dl.suggestedFilename();await dl.saveAs(jp);
  log.push(['exported',dl.suggestedFilename(),fs.statSync(jp).size]);
  // restore
  await Promise.all([p.waitForNavigation(),p.click('text=Restore portfolio')]);
  await p.waitForLoadState('networkidle');await settle();
  await p.screenshot({path:OUT+'10-restored-portfolio.png'});
  log.push(['restored',await st()]);
  // reimport JSON
  await p.click('#refine-toggle');await p.click('#import-excel');
  await p.setInputFiles('#scenario-file',jp);
  await p.waitForFunction(()=>document.getElementById('workbook-diagnostics').textContent!=='Reading file locally...');
  log.push(['json diag',await p.textContent('#workbook-diagnostics')]);
  await Promise.all([p.waitForNavigation(),p.click('text=Apply to radial explorer')]);await settle();
  log.push(['json reimported',await st()]);
  await p.screenshot({path:OUT+'11-json-reimported.png'});
  // blank template should error
  await p.click('#refine-toggle');await p.click('#import-excel');
  await p.setInputFiles('#scenario-file',path.join(__dirname,'../../examples/scenario_explorer_blank_template.xlsx'));
  await p.waitForFunction(()=>document.getElementById('workbook-diagnostics').textContent!=='Reading file locally...');
  log.push(['blank diag',(await p.textContent('#workbook-diagnostics')).slice(0,600)]);
  await p.screenshot({path:OUT+'12-blank-template-errors.png'});
  await Promise.all([p.waitForNavigation(),p.click('text=Restore portfolio')]);await settle();
  log.push(['final',await st()]);
  log.push(['console errors',errs]);
  fs.writeFileSync(OUT+'log.json',JSON.stringify(log,null,1));
  await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
