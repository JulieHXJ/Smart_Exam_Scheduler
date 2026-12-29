import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { configure, fireEvent, getByRole, getByLabelText, queryByRole, waitFor } from '@testing-library/dom';
import { createServer } from 'vite';
configure({asyncUtilTimeout:4000});
const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost/planning/ws-2026',pretendToBeVisual:true});
const descriptors=new Map();
for(const key of ['window','document','navigator','HTMLElement','Element','Node','DocumentFragment','MutationObserver','CustomEvent','Event','MouseEvent','NodeFilter','HTMLInputElement','HTMLButtonElement','HTMLSelectElement','HTMLTextAreaElement','KeyboardEvent','FocusEvent','getComputedStyle']) {
 descriptors.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,value:key==='getComputedStyle'?dom.window.getComputedStyle.bind(dom.window):dom.window[key]});
}
window.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
globalThis.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}};
HTMLElement.prototype.scrollIntoView=function(){};
const originalFetch=globalThis.fetch;
const React=await import('react');
const {createRoot}=await import('react-dom/client');
const {flushSync}=await import('react-dom');
const {createMemoryRouter,RouterProvider}=await import('react-router-dom');
const server=await createServer({server:{middlewareMode:true,ws:false},appType:'custom'});
const load=path=>server.ssrLoadModule(path);
const {AppLayout}=await load('/src/layouts/AppLayout.tsx');
const {PlanningPage}=await load('/src/pages/PlanningPage.tsx');
const {SchedulePage}=await load('/src/pages/SchedulePage.tsx');
const {ReferenceDataPage}=await load('/src/pages/ReferenceDataPage.tsx');
const {useWorkspace}=await load('/src/features/workspace/store.ts');
const {useAuth}=await load('/src/features/auth/store.ts');
const base=JSON.parse(readFileSync(new URL('../../backend/test/fixtures/generator-parity.json',import.meta.url))).baseline;
let root,router;
afterEach(async()=>{root?.unmount();root=undefined;router?.dispose();useWorkspace.getState().clear();await new Promise(resolve=>setTimeout(resolve,10));document.body.innerHTML='<div id="root"></div>';window.localStorage.clear();globalThis.fetch=originalFetch;});
after(async()=>{await server.close();await new Promise(resolve=>setTimeout(resolve,50));dom.window.close();for(const [key,value] of descriptors){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}delete globalThis.ResizeObserver;});
async function app({role='admin',unavailable=false,saveError=false,confirmError=false,legacy}={}) {
 const calls=[];
 const reference={revision:1,reference:structuredClone(base.reference),imports:[]};
 let proposal={id:'p1',version:1,editRevision:0,revision:0,referenceRevision:1,baselineId:null,status:'draft',createdAt:'2026-12-28T00:00:00Z',confirmedAt:null,snapshot:{constraints:structuredClone(base.inputs.constraints),rooms:structuredClone(base.reference.rooms),events:[{code:'A',title:'Database',programs:['IN'],examiner:'Dr Test',duration:60,students:20,countSource:'Registered',digital:false,sittings:1,excluded:false}],sittings:[{code:'A',number:1,date:'2027-01-21',slotId:'first',room:'M1.01'}]}};
 const cycle={id:'ws-2026',term:'WS',year:2026,revision:0,nextProposalVersion:2,currentProposalId:null,archived:false,inputs:structuredClone(base.inputs),proposals:[proposal]};
 const flags={unavailable,saveError,confirmError};
 if(legacy)window.localStorage.setItem('smart-exam-local-workspace-v1',legacy);
 const check=p=>{const bad=p.snapshot.events[0].students>40;return {valid:!bad,issues:bad?[{code:'CAPACITY',reason:'sitting',severity:'error',sittingKeys:['A:1'],params:{required:99,available:40}}]:[],pending:[],notices:[],readyForConfirmation:!bad,editRevision:p.editRevision};};
 globalThis.fetch=async(path,init={})=>{
  const url=String(path).replace(/^\/api/,''),body=init.body?JSON.parse(init.body):undefined;calls.push({url,method:init.method??'GET',body});
  let response={},status=200;
  if(flags.unavailable){status=503;response={detail:{code:'DATABASE_UNAVAILABLE'}};}
  else if(url==='/planning/reference')response=reference;
  else if(url==='/scheduling/resolve-shared-exams')response={canonicalCodes:{A:'A'}};
  else if(url==='/planning/cycles')response=[{...cycle,proposals:undefined}];
  else if(url==='/planning/cycles/ws-2026')response=cycle;
  else if(url.endsWith('/validate'))response=check(proposal);
  else if(url.endsWith('/preview'))response={validation:check({...proposal,snapshot:{...proposal.snapshot,...body.draft}}),pending:[],notices:[],readyForConfirmation:true};
  else if(init.method==='PUT'&&url.includes('/proposals/')){
   if(flags.saveError){status=409;response={detail:{code:'STALE_PROPOSAL'}};}else{proposal.snapshot={...proposal.snapshot,...body.draft};proposal.editRevision++;response=proposal;}
  } else if(url.endsWith('/generate')){
   proposal=structuredClone(proposal);proposal.id='p2';proposal.version=2;proposal.editRevision=0;proposal.snapshot.events[0].students=20;cycle.proposals.push(proposal);
   response={...proposal,validation:check(proposal),pending:[],notices:[],readyForConfirmation:true,changes:[]};status=201;
  } else if(url.endsWith('/confirm')){
   if(flags.confirmError){status=409;response={detail:{code:'BASELINE_CHANGED'}};}else{proposal.confirmedAt='2027-01-21T00:00:00Z';proposal.status='confirmed';proposal.editRevision++;cycle.currentProposalId=proposal.id;response=proposal;}
  }else if(url==='/auth/me')response={email:'ui@example.org',role};
  else{status=404;response={detail:{code:'UNEXPECTED_TEST_ROUTE'}};}
  return new Response(JSON.stringify(response),{status,headers:{'Content-Type':'application/json'}});
 };
 useAuth.setState({user:{email:'ui@example.org',role},status:'authenticated'});
 router=createMemoryRouter([{element:React.createElement(AppLayout),children:[{path:'/planning/:cycleId',element:React.createElement(PlanningPage)},{path:'/reference-data',element:React.createElement(ReferenceDataPage)},{path:'/schedule/:cycleId/:proposalId',element:React.createElement(SchedulePage)}]}],{initialEntries:['/planning/ws-2026']});root=createRoot(document.getElementById('root'));root.render(React.createElement(RouterProvider,{router}));
 return {calls,flags,cycle,get proposal(){return proposal;}};
}
const button=name=>getByRole(document.body,'button',{name,exact:true});
async function loaded(){await waitFor(()=>assert.equal(button('Confirm schedule').disabled,false));}
async function openExam(){fireEvent.click(getByRole(getByRole(document.body,'region',{name:'Proposal calendar'}),'button',{name:/Database/}));await waitFor(()=>assert(button('Save exam changes')));}
test('loads server validation, disables confirm after an invalid edit, then generates and confirms',async()=>{
 const context=await app();await loaded();assert.equal(window.localStorage.getItem('smart-exam-local-workspace-v1'),null);
 await openExam();flushSync(()=>fireEvent.change(getByLabelText(document.body,'Students · Registered'),{target:{value:'99'}}));flushSync(()=>fireEvent.submit(button('Save exam changes').closest('form')));
 await waitFor(()=>assert(!queryByRole(document.body,'dialog',{name:'Database'})));assert.equal(button('Confirm schedule').disabled,true);assert.match(document.body.textContent,/Conflicts and warnings/);
 fireEvent.click(button('Generate schedule'));await loaded();assert.equal(context.calls.find(call=>call.url.endsWith('/generate')).body.expectedPreviousEditRevision,1);
 fireEvent.click(button('Confirm schedule'));await waitFor(()=>assert.equal(router.state.location.pathname,'/schedule/ws-2026/p2'));
 assert(!queryByRole(document.body,'button',{name:'Delete confirmed schedule'}));assert.equal(context.proposal.status,'confirmed');
});
test('failed save preserves unsaved fields and does not fabricate a saved edit',async()=>{
 const context=await app({saveError:true});await loaded();await openExam();flushSync(()=>fireEvent.change(getByLabelText(document.body,'Examiner'),{target:{value:'Unsaved examiner'}}));flushSync(()=>fireEvent.submit(button('Save exam changes').closest('form')));
 await waitFor(()=>assert.match(document.body.textContent,/edited elsewhere/));assert.equal(getByLabelText(document.body,'Examiner').value,'Unsaved examiner');assert.equal(context.proposal.editRevision,0);assert.equal(useWorkspace.getState().needsReload,true);
});
test('failed confirm stays in Planning and keeps the proposal a draft',async()=>{
 const context=await app({confirmError:true});await loaded();fireEvent.click(button('Confirm schedule'));await waitFor(()=>assert.match(document.body.textContent,/Another schedule was confirmed/));assert.equal(router.state.location.pathname,'/planning/ws-2026');assert.equal(context.proposal.confirmedAt,null);
});
test('tester cannot create, generate, confirm or import',async()=>{
 await app({role:'tester'});await waitFor(()=>assert(button('Generate schedule')));assert.equal(button('Generate schedule').disabled,true);assert.equal(button('New planning cycle').disabled,true);assert.equal(button('Confirm schedule').disabled,true);
 void router.navigate('/reference-data');await waitFor(()=>assert(button('Import data')));assert.equal(button('Import data').disabled,true);assert(!queryByRole(document.body,'button',{name:'Add exam'}));
});
test('503 shows a failed workspace, disables creation and supports explicit retry',async()=>{
 const context=await app({unavailable:true});await waitFor(()=>assert.match(document.body.textContent,/database is temporarily unavailable/));assert.equal(button('New planning cycle').disabled,true);assert(!queryByRole(document.body,'button',{name:'Confirm schedule'}));
 context.flags.unavailable=false;fireEvent.click(button('Reload workspace'));await loaded();
});
test('old browser data is retained and never uploaded automatically',async()=>{
 const raw=JSON.stringify({state:{reference:base.reference,imports:[],cycles:[]}});const context=await app({legacy:raw});await loaded();assert(button('Download browser backup'));assert(button('Copy browser workspace to server'));assert.equal(window.localStorage.getItem('smart-exam-local-workspace-v1'),raw);assert.equal(context.calls.some(call=>call.url==='/planning/import-browser-workspace'),false);
});
test('Add Exam lives in Reference Data with programme and SPO fields',async()=>{
 await app();await loaded();assert(!queryByRole(document.body,'button',{name:'Add exam'}));void router.navigate('/reference-data');await waitFor(()=>assert(button('Add exam')));fireEvent.click(button('Add exam'));await waitFor(()=>assert.match(document.body.textContent,/Add an exam to Reference Data/));assert(getByLabelText(document.body,'Programme'));assert(getByLabelText(document.body,'SPO'));
});
