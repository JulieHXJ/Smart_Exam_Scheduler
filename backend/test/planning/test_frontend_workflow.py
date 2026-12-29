"""Server adapters needed by the API-only editor and opt-in browser migration."""
from copy import deepcopy

import pytest

ROOT = '/api/planning'
GUARDS = dict(expectedCycleRevision=0,expectedReferenceRevision=1,expectedEditRevision=0)


def preview_body(seeded):
    return {**GUARDS,'draft':{key:deepcopy(seeded['snapshot'][key]) for key in ('events','sittings')}}


def test_preview_checks_unsaved_changes_without_mutating_proposal(client,seeded):
    before=client.get(ROOT+'/proposals/'+seeded['id']).json()
    body=preview_body(seeded);body['draft']['sittings'][0]['room']='missing'
    response=client.post(ROOT+'/proposals/'+seeded['id']+'/preview',json=body)
    assert response.status_code==200,response.text
    assert not response.json()['validation']['valid']
    assert 'UNKNOWN_REFERENCE' in [i['code'] for i in response.json()['validation']['issues']]
    assert client.get(ROOT+'/proposals/'+seeded['id']).json()==before


def test_preview_reloads_registration_counts_and_rejects_stale_editor(client,seeded):
    body=preview_body(seeded);body['draft']['events'][0]['students']=999
    response=client.post(ROOT+'/proposals/'+seeded['id']+'/preview',json=body)
    assert response.json()['validation']['valid']
    stale=client.post(ROOT+'/proposals/'+seeded['id']+'/preview',json={**body,'expectedEditRevision':1})
    assert stale.status_code==409 and stale.json()['detail']['code']=='STALE_PROPOSAL'


def test_suggestions_accept_unsaved_room_and_time_locks_without_saving(client,seeded):
    body=preview_body(seeded)
    body['draft']['events'][0]['sittingRules']={'1':{'time':{'kind':'date','date':'2027-01-22'}}}
    response=client.post(ROOT+'/proposals/'+seeded['id']+'/suggestions',json={**body,'code':'A','number':1})
    assert response.status_code==200,response.text
    assert [s['date'] for s in response.json()['suggestions']]==['2027-01-22']
    assert client.get(ROOT+'/proposals/'+seeded['id']).json()['editRevision']==0


def test_batch_suggestions_release_manual_only_in_preview_and_keep_locks(client,seeded):
    body=preview_body(seeded)
    event=body['draft']['events'][0]
    event.update(students=55,countSource='Manual',sittings=2,roomBatching=True,
        sittingRules={'1':{'manual':True,'room':'M1.01','time':{'kind':'date','date':'2027-01-21'}}})
    # There is only one start per day in this cycle: no full two-sitting sequence.
    response=client.post(ROOT+'/proposals/'+seeded['id']+'/batch-suggestions',json={**body,'code':'A','releaseManual':True})
    assert response.status_code==200 and response.json()['suggestions']==[]
    assert client.get(ROOT+'/proposals/'+seeded['id']).json()['snapshot']==seeded['snapshot']


def browser_body(data):
    return {'expectedReferenceRevision':0,'reference':deepcopy(data['reference']['reference']),
            'imports':deepcopy(data['reference']['imports']),
            'cycles':[{**deepcopy(data['cycle']),'drafts':[deepcopy(data['proposal']['draft'])]}]}


def test_browser_import_is_atomic_preserves_metadata_and_downgrades_to_drafts(client,data):
    body=browser_body(data)
    response=client.post(ROOT+'/import-browser-workspace',json=body)
    assert response.status_code==201,response.text
    assert response.json()=={'importedCycles':1,'importedDrafts':1}
    cycle=client.get(ROOT+'/cycles/ws-2026').json()
    proposal=cycle['proposals'][0]
    assert proposal['status']=='draft' and proposal['confirmedAt'] is None
    assert proposal['snapshot']['generation']['origin']=='browser-import'
    assert proposal['snapshot']['events'][0]['students']==25
    assert proposal['snapshot']['events'][0]['tags']==['persist me']
    assert cycle['currentProposalId'] is None
    assert client.get(ROOT+'/reference').json()['imports']==body['imports']


def test_browser_import_cannot_merge_or_overwrite_existing_store(client,data,seeded):
    before=client.get(ROOT+'/reference').json()
    response=client.post(ROOT+'/import-browser-workspace',json={**browser_body(data),'expectedReferenceRevision':1})
    assert response.status_code==409 and response.json()['detail']['code']=='BROWSER_IMPORT_REQUIRES_EMPTY_STORE'
    assert client.get(ROOT+'/reference').json()==before
    assert client.get(ROOT+'/proposals/'+seeded['id']).status_code==200


def test_browser_import_rolls_back_reference_and_all_cycles_on_bad_draft(client,data):
    body=browser_body(data)
    body['reference']['mappings']=[{'code':'A','sharedCode':'B'}]
    response=client.post(ROOT+'/import-browser-workspace',json=body)
    assert response.status_code==409 and response.json()['detail']['code']=='NON_CANONICAL_EVENT'
    assert client.get(ROOT+'/reference').json()['revision']==0
    assert client.get(ROOT+'/reference').json()['reference']['exams']==[]
    assert client.get(ROOT+'/cycles').json()==[]


def test_browser_import_unmatched_registration_cannot_be_confirmed(client,data):
    body=browser_body(data);body['cycles'][0]['inputs']['registrations']['UNKNOWN']=10
    assert client.post(ROOT+'/import-browser-workspace',json=body).status_code==201
    proposal=client.get(ROOT+'/cycles/ws-2026').json()['proposals'][0]
    response=client.post(ROOT+'/proposals/'+proposal['id']+'/confirm',json=GUARDS)
    assert response.status_code==409 and response.json()['detail']['code']=='GENERATION_INPUT_REVIEW_REQUIRED'


@pytest.mark.parametrize('field,value',[('status','confirmed'),('confirmedAt','2027-01-21T00:00:00Z'),('version',999)])
def test_browser_import_rejects_browser_owned_confirmation_metadata(client,data,field,value):
    body=browser_body(data);body['cycles'][0]['drafts'][0][field]=value
    assert client.post(ROOT+'/import-browser-workspace',json=body).status_code==422


def test_browser_import_rejects_stale_revision_and_duplicate_cycles(client,data):
    body=browser_body(data)
    response=client.post(ROOT+'/import-browser-workspace',json={**body,'expectedReferenceRevision':1})
    assert response.status_code==409
    body['cycles'].append(deepcopy(body['cycles'][0]))
    assert client.post(ROOT+'/import-browser-workspace',json=body).status_code==422
    assert client.get(ROOT+'/reference').json()['revision']==0


@pytest.mark.parametrize('suffix',['preview','batch-suggestions'])
def test_tester_can_preview_but_cannot_migrate_and_confirmed_is_immutable(client,data,seeded,identity,suffix):
    identity['role']='tester'
    body=preview_body(seeded)
    if suffix=='batch-suggestions':body.update(code='A')
    assert client.post(ROOT+'/proposals/'+seeded['id']+'/'+suffix,json=body).status_code==200
    assert client.post(ROOT+'/import-browser-workspace',json=browser_body(data)).status_code==403
    identity['role']='admin'
    assert client.post(ROOT+'/proposals/'+seeded['id']+'/confirm',json=GUARDS).status_code==200
    assert client.post(ROOT+'/proposals/'+seeded['id']+'/'+suffix,json=body).status_code==409
