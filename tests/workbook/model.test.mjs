import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const code=readFileSync(new URL('../../assets/workbook-model.js',import.meta.url),'utf8');
const browser={sessionStorage:{getItem(){return null;},setItem(){},removeItem(){}},location:{reload(){}}};
vm.runInNewContext(code,{window:browser},{timeout:500});
const model=browser.ScenarioWorkbookModel;

function tabs(){
  const domainIds=['access','tools','partners','flows','resilience'];
  const categories=['Decision practice','Emerging signal','Structural driver'];
  const dimensions=['Social','Technological','Economic','Environmental','Political'];
  const rows={
    Project:[{'Project title':'Imaginary Community Workshop','Focal question':'How might imaginary resource tokens circulate?','Reference date':'2026-01-01','Distribution status':'synthetic','Evidence note':'Fictional example',__row:2}],
    Domains:domainIds.map((id,i)=>({'Domain ID':id,'Name':id,'Angle':-90+i*72,'Lead':'An entirely fictional domain','Subtitle':'Fictional','Paragraphs':'Hypothetical narrative','Risk':'Imaginary risk','Response':'Imaginary action','Question':'What if?',__row:i+2})),
    Signals:Array.from({length:12},(_,i)=>({'Signal ID':'sig-'+(i+1),'Name':'Imaginary signal '+(i+1),'Primary domain ID':domainIds[i%5],'STEEP':dimensions[i%5],'Time window ID':['near','mid','far'][i%3],'Classification':categories[i%3],'Description':'Fictional example',__row:i+2})),
    Links:[...Array.from({length:6},(_,i)=>({'Link ID':'lk-'+(i+1),'From ID':'sig-'+(i+1),'To ID':domainIds[(i+1)%5],'Relation type':'signal-domain',__row:i+2})),
      ...Array.from({length:5},(_,i)=>({'Link ID':'lk-domain-'+(i+1),'From ID':domainIds[i],'To ID':domainIds[(i+1)%5],'Relation type':'domain-domain',__row:i+8}))],
    Scenarios:['steady','pooled','fragmented'].map((id,i)=>({'Scenario ID':id,'Name':'Fictional '+id,'Kind':'plausible','Subtitle':'Conditional future','Lead':'A fictional future','Narrative':'No observation claimed','Risk':'Invented risk','Response':'Invented response','Watch':'Possible signals','Focus domain IDs':i===0?'access,tools':i===1?'partners,flows':'resilience,access',__row:i+2})),
    Checkpoints:['near','mid','far'].map((id,i)=>({'Window ID':id,'Label':['2026-2028','2029-2032','2033-2038'][i],'Order':i+1,__row:i+2}))
  };
  return rows;
}
const copy=()=>JSON.parse(JSON.stringify(tabs()));
const errors=t=>model.normalizeRows(t).errors;
const requires=(t,part)=>assert.ok(errors(t).some(e=>e.column===part),part+': '+JSON.stringify(errors(t)));

test('model drives 5 radial domains, 12 stable signals, 11 links, 3 futures and 3 windows',()=>{
  const result=model.normalizeRows(tabs());
  assert.equal(result.errors.length,0,JSON.stringify(result.errors));
  const p=result.packet,source=model.toSource(p);
  assert.equal(source.themes.length,5);assert.equal(source.signals.length,12);
  assert.equal(source.scenarios.length,3);assert.equal(source.checkpoints.length,3);
  assert.equal(p.links.length,11);assert.equal(source.links.length,5);
  assert.equal(source.signals[0].id,'sig-1');
  assert.equal(source.signals[0].related.length,1);
  assert.equal(source.signals[0].horizon,'2026-2028');
});
test('imported scenario names and domain focus feed actual four-future engine',()=>{
  const p=model.normalizeRows(tabs()).packet;
  const fallback=['baseline','normal','collapse','ideal'].map((id,i)=>({id,image:'illustrative'+i,imageCredit:'Portfolio author',imagePage:'https://example.test'}));
  model.active=true;
  const scenarios=model.resolveScenarios(model.toSource(p).scenarios,fallback);
  assert.equal(scenarios.length,3);assert.equal(scenarios[1].name,'Fictional pooled');
  assert.equal(scenarios[1].focus[0],'partners');
  model.active=false;
  assert.equal(model.resolveScenarios([],fallback),fallback);
});
test('missing domain reports exact Signals column and worksheet row',()=>{
  const t=copy();t.Signals[0]['Primary domain ID']='unknown';
  assert.ok(errors(t).some(e=>e.sheet==='Signals'&&e.row===2&&e.column==='Primary domain ID'));
});
test('unknown time window rejected',()=>{const t=copy();t.Signals[0]['Time window ID']='ghost';requires(t,'Time window ID');});
test('duplicate ID rejected',()=>{const t=copy();t.Signals[1]['Signal ID']='sig-1';assert.ok(errors(t).some(e=>e.message.includes('Duplicate ID')));});
test('restricted rights rejected',()=>{const t=copy();t.Project[0]['Distribution status']='private';requires(t,'Distribution status');});
test('unsupported STEEP/type rejected',()=>{const t=copy();t.Signals[0].STEEP='Unknown';t.Signals[0].Classification='Certain';requires(t,'STEEP');requires(t,'Classification');});
test('malicious HTML rejected before network rendering',()=>{const t=copy();t.Signals[0].Description='<script>alert(1)</script>';assert.ok(errors(t).some(e=>e.message.includes('Unsafe')));});
test('unknown scenario focus and link target rejected',()=>{const t=copy();t.Scenarios[0]['Focus domain IDs']='missing';t.Links[0]['To ID']='missing';requires(t,'Focus domain IDs');requires(t,'To ID');});
test('non-fixed scenario/checkpoint counts remain valid',()=>{
  const t=copy();t.Scenarios=t.Scenarios.slice(0,1);
  t.Checkpoints=t.Checkpoints.slice(0,1);
  t.Signals.forEach(s=>{s['Time window ID']='near';});
  assert.equal(errors(t).length,0,JSON.stringify(errors(t)));
});
test('Excel date serial in Reference date is read as the calendar date',()=>{
  const t=copy();t.Project[0]['Reference date']='46023';
  const r=model.normalizeRows(t);assert.equal(r.errors.length,0,JSON.stringify(r.errors));
  assert.equal(r.packet.project.referenceDate,'2026-01-01');
});
test('hand-edited JSON with wrong field types gets diagnostics instead of crashing',()=>{
  const good=model.normalizeRows(tabs()).packet;
  const mutate=f=>{const p=JSON.parse(JSON.stringify(good));f(p);return model.validatePacket(p);};
  for(const f of [p=>delete p.scenarios[0].focus,p=>p.domains[0].paragraphs='text',p=>p.signals[0].name=42,
    p=>p.domains.push(null),p=>p.project.title={},p=>p.checkpoints[0].label=2026,p=>p.links='none']){
    let issues;assert.doesNotThrow(()=>{issues=mutate(f);});
    assert.ok(issues.length>0,f.toString());
  }
});
test('overlong names are rejected so labels stay inside the network',()=>{
  const t=copy();t.Signals[0].Name='x'.repeat(61);
  assert.ok(errors(t).some(e=>e.sheet==='Signals'&&e.column==='Name'));
});
test('JSON import enforces the workbook rules: synthetic only, ISO date, text limits',()=>{
  const good=model.normalizeRows(tabs()).packet;
  const mutate=f=>{const p=JSON.parse(JSON.stringify(good));f(p);return model.validatePacket(p);};
  assert.ok(mutate(p=>p.project.distribution='confidential').some(e=>e.column==='Distribution status'));
  assert.ok(mutate(p=>p.project.referenceDate='soon').some(e=>e.column==='Reference date'));
  assert.ok(mutate(p=>p.project.title='x'.repeat(4001)).some(e=>e.message.includes('oversized')));
  assert.equal(mutate(()=>{}).length,0);
});

test('optional foresight columns: sources, ratings, directions and milestones', () => {
  const t = copy();
  Object.assign(t.Signals[0], {Source: 'https://example.org/a; INT-07 (interview)', Impact: '5', Uncertainty: '4.0'});
  Object.assign(t.Signals[1], {Impact: '', Uncertainty: ''});
  Object.assign(t.Scenarios[0], {'Signal directions': 'sig-1 grows; sig-2: down, sig-3 flips',
    Milestones: '2027: Pilot [sig-1, sig-2]; Common rules'});
  const result = model.normalizeRows(t);
  assert.equal(result.errors.length, 0, JSON.stringify(result.errors));
  const p = result.packet, source = model.toSource(p);
  assert.equal(source.signals[0].impact, 5);
  assert.equal(source.signals[0].uncertainty, 4);
  assert.equal(source.signals[1].impact, null);
  assert.match(source.signals[0].source, /INT-07/);
  assert.deepEqual({...p.scenarios[0].directions}, {'sig-1': 'grows', 'sig-2': 'fades', 'sig-3': 'flips'});
  assert.deepEqual(JSON.parse(JSON.stringify(p.scenarios[0].milestones)), [{when: '2027', text: 'Pilot', signals: ['sig-1', 'sig-2']}, {when: '', text: 'Common rules', signals: []}]);
  assert.equal(model.validatePacket(JSON.parse(JSON.stringify(p))).length, 0);
});

test('optional foresight columns are checked when filled', () => {
  const t = copy();
  t.Signals[0].Impact = '7';
  t.Signals[1].Uncertainty = 'high';
  t.Scenarios[0]['Signal directions'] = 'sig-1 maybe; sig-99 grows';
  t.Scenarios[1].Milestones = 'Soon: Pilot [sig-99]';
  const cols = errors(t).map(e => e.column + ':' + e.message);
  assert.ok(cols.some(c => c.startsWith('Impact:')), cols.join('|'));
  assert.ok(cols.some(c => c.startsWith('Uncertainty:')));
  assert.ok(cols.some(c => c.startsWith('Signal directions:') && /maybe/.test(c)));
  assert.ok(cols.some(c => c.startsWith('Signal directions:') && /sig-99/.test(c)));
  assert.ok(cols.some(c => c.startsWith('Milestones:') && /sig-99/.test(c)));
});

test('hand-edited JSON with bad foresight fields is rejected', () => {
  const p = model.normalizeRows(copy()).packet;
  const bad = JSON.parse(JSON.stringify(p));
  bad.signals[0].impact = 9;
  bad.scenarios[0].directions = {'sig-1': 'sideways'};
  const issues = model.validatePacket(bad);
  assert.ok(issues.some(e => e.column === 'impact'));
  assert.ok(issues.some(e => e.column === 'directions'));
});
