/** Runs against a real FastAPI/PostgreSQL test server, never a production URL. */
import assert from 'node:assert/strict';
import { createServer } from 'vite';
const base=process.env.PLANNING_TEST_URL;
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(base || ''),'A local disposable test server is required');
const originalFetch=globalThis.fetch;
globalThis.fetch=(path,init)=>originalFetch(typeof path==='string' && path.startsWith('/api') ? base+path : path,init);
const server=await createServer({server:{middlewareMode:true,ws:false},appType:'custom'});
try {
 const {createWorkspace}=await server.ssrLoadModule('/src/features/workspace/store.ts');
 const {planningApi}=await server.ssrLoadModule('/src/features/workspace/api.ts');
 const constraints={periods:[{start:'2027-01-21',end:'2027-01-22'}],weekdays:[4,5],slots:[{id:'first',start:'09:00',end:'10:00'},{id:'second',start:'10:15',end:'11:15'}],blocks:[]};
 const store=createWorkspace();await store.getState().load();assert.equal(store.getState().cycles.length,0);
 await store.getState().importData({kind:'exams',rows:[{code:'A',title:'Database',program:'IIS',spo:'2024',semester:'3',requirement:'Elective',format:'written',duration:60,examiner:'Dr Test',estimate:20}]},'exam.csv');
 await store.getState().importData({kind:'rooms',rows:[{code:'M1.01',name:'M1.01',capacity:40,digital:false,equipment:''}]},'rooms.csv');
 assert.equal(store.getState().referenceRevision,2);
 const id=await store.getState().createCycle('WS',2026,constraints);
 let cycle=store.getState().cycles[0];assert.equal(id,cycle.id);
 const generated=await store.getState().generate(cycle);const proposal=generated.proposal;
 assert.equal(proposal.events[0].students,20);assert.equal(store.getState().checks[proposal.id].readyForConfirmation,true);
 const form=structuredClone(proposal);form.events[0].students=35;form.events[0].countSource='Manual';
 form.events[0].sittingRules={'1':{time:{kind:'date',date:'2027-01-22'}}};
 const preview=await store.getState().preview(cycle,form);assert.equal(preview.valid,false);assert(preview.issues.some(issue=>issue.code==='FIXED_DATE'));
 const suggestions=await store.getState().suggestions(cycle,form,'A',1);assert.equal(suggestions[0].date,'2027-01-22');
 form.sittings=suggestions.slice(0,1);const saved=await store.getState().saveProposal(id,form);assert.equal(saved.editRevision,1);assert.equal(store.getState().checks[saved.id].readyForConfirmation,true);
 cycle=store.getState().cycles[0];const confirmed=await store.getState().confirm(cycle,saved);assert.equal(confirmed.status,'confirmed');assert(confirmed.confirmedAt);
 const other=createWorkspace();await other.getState().load();assert.equal(other.getState().cycles[0].currentProposalId,confirmed.id);assert.equal(other.getState().cycles[0].proposals[0].events[0].students,35);
 await store.getState().updateConstraints(store.getState().cycles[0],{...constraints,dailyProgrammeTarget:1});
 cycle=store.getState().cycles[0];const next=(await store.getState().generate(cycle,confirmed)).proposal;assert.equal(next.baselineId,confirmed.id);assert.equal(next.version,2);
 // Another administrator changes Reference Data outside this cache.
 const reference=await planningApi.reference();await planningApi.saveReference({expectedRevision:reference.revision,reference:reference.reference,imports:reference.imports});
 await assert.rejects(store.getState().confirm(store.getState().cycles[0],next),error=>error.code==='STALE_REFERENCE');
 assert.equal(store.getState().cycles[0].proposals[1].confirmedAt,undefined);assert.equal(store.getState().needsReload,true);
 await store.getState().load();assert.equal(store.getState().referenceRevision,3);
 await store.getState().archiveCycle(id,store.getState().cycles[0].revision);assert.equal(store.getState().cycles[0].archived,true);
 assert(store.getState().cycles[0].proposals.some(p=>p.id===confirmed.id&&p.confirmedAt));
 await store.getState().importData({kind:'history',rows:[{code:'A',term:'WS2025',date:'2026-01-21',start:'09:00',room:'M1.01',title:'Database'}]},'history.csv');
 const undone=await store.getState().undoLatestImport('history');assert.equal(undone.restored,1);assert.equal(store.getState().reference.history.length,0);
 console.log('REAL_CLIENT_WORKFLOW_OK');
} finally {globalThis.fetch=originalFetch;await server.close();}
