import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'vite';
const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' });
after(() => server.close());
const { createWorkspace } = await server.ssrLoadModule('/src/features/workspace/store.ts');
const { ApiError, api } = await server.ssrLoadModule('/src/lib/api.ts');
const { fromCycle, fromProposal, cycleInputs } = await server.ssrLoadModule('/src/features/workspace/api.ts');
const { browserBackup, legacyKey } = await server.ssrLoadModule('/src/features/workspace/browser-migration.ts');
const { issueText } = await server.ssrLoadModule('/src/features/workspace/feedback.ts');
const { translate } = await server.ssrLoadModule('/src/features/language/language.ts');
const fixtures = JSON.parse(readFileSync(new URL('../../backend/test/fixtures/generator-parity.json',import.meta.url)));
const base=fixtures.baseline;
const clone=structuredClone;
const envelope=() => ({ id:'p1',cycleId:'ws-2026',status:'draft',version:1,editRevision:0,revision:0,referenceRevision:1,baselineId:null,createdAt:'2026-12-28T00:00:00Z',confirmedAt:null,
  snapshot:{constraints:clone(base.inputs.constraints),rooms:clone(base.reference.rooms),events:[{code:'A',title:'A',duration:60,examiner:'',students:20,countSource:'Registered',digital:false,sittings:1,excluded:false}],sittings:[{code:'A',number:1,date:'2027-01-21',slotId:'first',room:'M1.01'}]} });
const valid=() => ({valid:true,issues:[],pending:[],notices:[],readyForConfirmation:true,editRevision:0});
function setup(overrides={}) {
  const calls=[];
  const reference={revision:1,reference:clone(base.reference),imports:[]};
  const cycle={id:'ws-2026',term:'WS',year:2026,revision:0,nextProposalVersion:2,currentProposalId:null,archived:false,inputs:clone(base.inputs),proposals:[envelope()]};
  const client={
    reference:async()=>clone(reference),cycles:async()=>[{id:cycle.id}],cycle:async()=>clone(cycle),resolve:async()=>({canonicalCodes:{A:'A'}}),
    saveReference:async body=>{calls.push(['reference',clone(body)]);return {revision:2,reference:body.reference,imports:body.imports};},
    saveCycle:async(id,body)=>{calls.push(['cycle',id,clone(body)]);return {...clone(cycle),revision:body.expectedRevision+1,inputs:clone(body.inputs)};},
    createCycle:async body=>({...clone(cycle),id:'ss-2027',...body,inputs:body.inputs,proposals:[]}),
    generate:async(id,body)=>{calls.push(['generate',id,clone(body)]);return {...envelope(),id:'p2',version:2,validation:{valid:true,issues:[]},pending:[],notices:[],readyForConfirmation:true,changes:[]};},
    saveProposal:async(id,body)=>{calls.push(['save',id,clone(body)]);return {...envelope(),editRevision:1,snapshot:{...envelope().snapshot,...body.draft}};},
    validate:async()=>({...valid(),editRevision:1}),confirm:async(id,body)=>{calls.push(['confirm',id,clone(body)]);return {...envelope(),status:'confirmed',editRevision:1,confirmedAt:'2027-01-21T00:00:00Z'};},
    suggestions:async(id,body)=>{calls.push(['suggestions',id,clone(body)]);return {suggestions:envelope().snapshot.sittings};},
    batches:async()=>({suggestions:envelope().snapshot.sittings}),preview:async()=>({validation:{valid:true,issues:[]},pending:[],notices:[],readyForConfirmation:true}),archive:async()=>({...clone(cycle),archived:true,revision:1}),importLegacy:async()=>({importedCycles:1,importedDrafts:1}),...overrides,
  };
  return {store:createWorkspace(client),calls,client,reference,cycle};
}
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}

test('loads server data without reading or persisting a browser workspace',async()=>{
 const {store}=setup(); assert.equal(store.getState().status,'idle');await store.getState().load();
 assert.equal(store.getState().referenceRevision,1);assert.equal(store.getState().cycles[0].proposals[0].id,'p1');
 assert(!('persist' in store));assert(!('inputs' in store.getState().cycles[0]));
});
test('failed load does not present an empty ready workspace or partial reference',async()=>{
 const {store}=setup({cycles:async()=>{throw new Error('offline');}});
 await assert.rejects(store.getState().load());assert.equal(store.getState().status,'error');assert.equal(store.getState().referenceRevision,0);
 await assert.rejects(store.getState().createCycle('WS',2027,base.inputs.constraints));
});
test('ignores late responses after sign out',async()=>{
 const pending=deferred();const {store}=setup({reference:()=>pending.promise});const load=store.getState().load();store.getState().clear();
 pending.resolve({revision:99,reference:clone(base.reference),imports:[]});await load;
 assert.equal(store.getState().status,'idle');assert.deepEqual(store.getState().cycles,[]);
});
test('does not optimistically change reference data before server acknowledgement',async()=>{
 const pending=deferred();const {store}=setup({saveReference:()=>pending.promise});await store.getState().load();
 const before=clone(store.getState().reference);const operation=store.getState().importData({kind:'rooms',rows:[{code:'NEW',name:'NEW',capacity:40,digital:false,equipment:''}]},'rooms.csv');
 assert.deepEqual(store.getState().reference,before);assert.equal(store.getState().busy,true);
 pending.reject(new Error('network failed'));await assert.rejects(operation);assert.deepEqual(store.getState().reference,before);assert.equal(store.getState().needsReload,true);
});
test('409 preserves the cache and requires explicit reload with no automatic retry',async()=>{
 let attempts=0;const {store}=setup({saveReference:async()=>{attempts++;throw new ApiError(409,'stale',{code:'STALE_REFERENCE'});}});await store.getState().load();
 const before=clone(store.getState().reference);await assert.rejects(store.getState().importData({kind:'rooms',rows:[]},'x'));
 assert.equal(attempts,1);assert.deepEqual(store.getState().reference,before);assert.equal(store.getState().needsReload,true);
 await assert.rejects(store.getState().importData({kind:'rooms',rows:[]},'x'));assert.equal(attempts,1);
 await store.getState().load();assert.equal(store.getState().needsReload,false);
});
test('serializes writes and prevents duplicate submissions',async()=>{
 const pending=deferred();const {store}=setup({generate:()=>pending.promise});await store.getState().load();const cycle=store.getState().cycles[0];
 const first=store.getState().generate(cycle);await assert.rejects(store.getState().generate(cycle),error=>error.code==='BUSY');
 pending.resolve({...envelope(),id:'p2',validation:{valid:true,issues:[]},pending:[],notices:[],readyForConfirmation:true,changes:[]});await first;
 assert.deepEqual(store.getState().cycles[0].proposals.map(p=>p.id),['p1','p2']);
});
test('generation sends revisions and source guards, never browser snapshots',async()=>{
 const {store,calls}=setup();await store.getState().load();const cycle=store.getState().cycles[0];
 await store.getState().generate(cycle,cycle.proposals[0]);
 assert.deepEqual(calls[0],['generate','ws-2026',{expectedCycleRevision:0,expectedReferenceRevision:1,previousProposalId:'p1',expectedPreviousEditRevision:0}]);
 assert.equal(store.getState().checks.p2.readyForConfirmation,true);
});
test('constraint edits retain the editor revision and invalidate cached validation',async()=>{
 const {store,calls}=setup();await store.getState().load();const old=store.getState().cycles[0];store.setState({cycles:[{...old,revision:8}],checks:{p1:valid()}});
 await store.getState().updateConstraints(old,base.inputs.constraints);
 assert.equal(calls[0][2].expectedRevision,0);assert(!('proposals' in calls[0][2].inputs));assert.deepEqual(store.getState().checks,{});
});
test('save uses edit revision then refreshes validation from backend',async()=>{
 const {store,calls}=setup();await store.getState().load();const cycle=store.getState().cycles[0],proposal=clone(cycle.proposals[0]);proposal.events[0].students=35;proposal.events[0].countSource='Manual';
 const saved=await store.getState().saveProposal(cycle.id,proposal);
 assert.equal(calls[0][2].expectedEditRevision,0);assert.equal(saved.editRevision,1);assert.equal(store.getState().checks.p1.editRevision,1);
});
test('successful save with failed revalidation remains saved but cannot claim readiness',async()=>{
 const {store}=setup({validate:async()=>{throw new Error('offline');}});await store.getState().load();const cycle=store.getState().cycles[0];
 await store.getState().saveProposal(cycle.id,cycle.proposals[0]);assert.equal(store.getState().cycles[0].proposals[0].editRevision,1);
 assert.equal(store.getState().checks.p1,undefined);assert.equal(store.getState().needsReload,true);
});
test('failed confirm does not fabricate a timestamp or change current baseline',async()=>{
 const {store}=setup({confirm:async()=>{throw new ApiError(409,'invalid',{code:'VALIDATION_FAILED'});}});await store.getState().load();const cycle=store.getState().cycles[0];
 await assert.rejects(store.getState().confirm(cycle,cycle.proposals[0]));assert.equal(store.getState().cycles[0].currentProposalId,null);assert.equal(store.getState().cycles[0].proposals[0].confirmedAt,undefined);
});
test('confirmed status and timestamp come from the server response',async()=>{
 const {store,calls}=setup();await store.getState().load();const cycle=store.getState().cycles[0];const saved=await store.getState().confirm(cycle,cycle.proposals[0]);
 assert.equal(saved.confirmedAt,'2027-01-21T00:00:00Z');assert.equal(store.getState().cycles[0].currentProposalId,'p1');
 assert.equal(calls[0][2].expectedEditRevision,0);assert.deepEqual(store.getState().checks,{});
});
test('suggestions contain unsaved form edits but do not modify or persist the proposal',async()=>{
 const {store,calls}=setup();await store.getState().load();const cycle=store.getState().cycles[0],before=clone(cycle.proposals[0]);const edited=clone(before);edited.events[0].examiner='Edited';
 await store.getState().suggestions(cycle,edited,'A',1);
 assert.equal(calls[0][2].draft.events[0].examiner,'Edited');assert.deepEqual(store.getState().cycles[0].proposals[0],before);
});
test('late mutation response cannot repopulate another session',async()=>{
 const pending=deferred();const {store}=setup({generate:()=>pending.promise});await store.getState().load();const cycle=store.getState().cycles[0];const operation=store.getState().generate(cycle);store.getState().clear();
 pending.resolve({...envelope(),validation:{valid:true,issues:[]},pending:[],notices:[],readyForConfirmation:true,changes:[]});await assert.rejects(operation);
 assert.deepEqual(store.getState().cycles,[]);assert.equal(store.getState().status,'idle');
});
test('registration imports and undo persist the previous metadata with cycle revision guards',async()=>{
 const {store,calls}=setup();await store.getState().load();await store.getState().importData({kind:'registrations',rows:[{code:'A',students:25}],historical:true,sourceTerm:'WS2025'},'registration.xlsx','ws-2026');
 const changed=store.getState().cycles[0];assert.equal(calls[0][2].expectedRevision,0);assert.equal(changed.registrations.A,25);assert.equal(changed.registrationSource.historical,true);
 await store.getState().undoRegistrationImport(changed);assert.equal(calls[1][2].expectedRevision,1);assert.equal(store.getState().cycles[0].registrations.A,20);
});
test('imports reject an obsolete preview rather than applying it to fresh server data',async()=>{
 const {store,calls}=setup();await store.getState().load();await assert.rejects(store.getState().importData({kind:'rooms',rows:[]},'x',undefined,undefined,0),error=>error.code==='STALE_REFERENCE');assert.equal(calls.length,0);
});
test('browser backup extraction never imports confirmation flags, IDs or revisions',()=>{
 const cycle=fromCycle(setup().cycle);cycle.proposals[0].confirmedAt='2027-01-21T00:00:00Z';
 const raw=JSON.stringify({state:{reference:base.reference,imports:[],cycles:[cycle]}});const backup=browserBackup({getItem:key=>key===legacyKey?raw:null});
 assert.equal(backup.raw,raw);assert.deepEqual(Object.keys(backup.content.cycles[0]).sort(),['drafts','inputs','term','year']);
 assert.deepEqual(Object.keys(backup.content.cycles[0].drafts[0]).sort(),['events','sittings']);assert.equal(backup.content.cycles[0].inputs.registrations.A,20);
});
test('empty store migration requires a reload before further writes',async()=>{
 const {store}=setup();await store.getState().load();await store.getState().importLegacy({reference:base.reference,imports:[],cycles:[]});assert.equal(store.getState().needsReload,true);
});
test('reference undo is persisted with the audit record and revision',async()=>{
 const {store,calls}=setup();await store.getState().load();await store.getState().importData({kind:'rooms',rows:[{code:'NEW',name:'NEW',capacity:30,digital:false,equipment:''}]},'new.csv');
 const result=await store.getState().undoLatestImport('rooms');assert.equal(result.restored,1);assert(!store.getState().reference.rooms.some(r=>r.code==='NEW'));
 assert.equal(calls[1][1].expectedRevision,2);assert.equal(calls[1][1].imports[0].undone,true);
});
test('DTO adapter preserves pending attendance null and strips cycle envelopes',()=>{
 const row=envelope();row.snapshot.events[0].students=null;assert.equal(fromProposal(row).events[0].students,null);
 const cycle=fromCycle(setup().cycle);const inputs=cycleInputs(cycle);assert(!('inputs' in inputs));assert(!('currentProposalId' in inputs));assert(!('id' in inputs));
});
test('read-only demo never calls the production API or allows mutations',async()=>{
 let calls=0;const client=new Proxy({}, {get:()=>()=>{calls++;throw Error('must not fetch');}});const store=createWorkspace(client,{demo:true});await store.getState().load();assert.equal(calls,0);assert(store.getState().reference.exams.length);
 await assert.rejects(store.getState().createCycle('WS',2027,base.inputs.constraints),error=>error.status===403);assert.equal(calls,0);
});
test('structured errors survive transport and cookies are sent',async()=>{
 const previous=globalThis.fetch;let init;
 try { globalThis.fetch=async(_path,options)=>{init=options;return {ok:false,status:409,statusText:'Conflict',json:async()=>({detail:{code:'STALE_PROPOSAL',actual:2}})};};
 await assert.rejects(api('/planning/cycles'),error=>error.code==='STALE_PROPOSAL'&&error.detail.actual===2);assert.equal(init.credentials,'include');
 } finally {globalThis.fetch=previous;}
});
test('structured rule wording is localized without changing parameters',()=>{
 const text=issueText({code:'H03',severity:'error',reason:'examiner_overlap',sittingKeys:['A:1'],params:{examiners:['Dr Test']}},message=>translate('de',message));
 assert.match(text,/Prüfende/);assert.match(text,/Dr Test/);assert.match(text,/H03/);
});

test('reference undo survives DTO null defaults and JSONB key reordering',async()=>{
 let saved;
 const {store}=setup({saveReference:async body=>{
  saved=body;
  const reference=structuredClone(body.reference);
  reference.exams=reference.exams.map(exam=>Object.fromEntries(Object.entries({secondExaminer:null,tags:null,...exam}).reverse()));
  return {revision:2,reference,imports:body.imports};
 }});
 await store.getState().load();await store.getState().importData({kind:'exams',rows:[{...base.reference.exams[0],code:'B'}]},'new.csv');
 const result=await store.getState().undoLatestImport('exams');assert.equal(result.restored,1);assert.equal(result.kept,0);assert(!saved.reference.exams.some(e=>e.code==='B'));
});
test('blank exam numbers get internal identities without merging electives or fabricating numbers',async()=>{
 const {store}=setup();await store.getState().load();const row={...base.reference.exams[0],code:'',title:'Elective'};
 await store.getState().importData({kind:'exams',rows:[row,{...row,title:'Other elective'}]},'electives.csv');
 const electives=store.getState().reference.exams.filter(e=>!e.code);assert.equal(electives.length,2);assert(electives.every(e=>e.internalId));assert.notEqual(electives[0].internalId,electives[1].internalId);
});
test('production components do not import the retired scheduling engine or local store',()=>{
 function walk(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(new URL(entry.name+'/',dir)):[new URL(entry.name,dir)]);}
 for(const path of walk(new URL('../src/',import.meta.url))) {
  if(!/\.(ts|tsx)$/.test(path.pathname)||/\/(legacy-store|scheduling)\.ts$/.test(path.pathname))continue;
  const source=readFileSync(path,'utf8');assert(!/(?:from\s*|import\s*\()['"][^'"]*\/(?:scheduling|legacy-store)(?:\.ts)?['"]/.test(source),path.pathname);
 }
});
