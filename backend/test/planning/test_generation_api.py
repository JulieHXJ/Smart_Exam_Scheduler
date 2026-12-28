"""Generated proposals use the same PostgreSQL revision/confirmation transaction."""
from copy import deepcopy

import pytest
from sqlalchemy.orm import Session

from app.planning.schemas import GenerateRequest
from app.planning.service import PlanningService
from app.scheduling.generator.models import GenerationLimit
from test_concurrency import race

ROOT = '/api/planning'
URL = ROOT + '/cycles/ws-2026/proposals/generate'
GUARDS = dict(expectedCycleRevision=0, expectedReferenceRevision=1)


def boot(client, data):
    assert client.put(ROOT+'/reference',json=data['reference']).status_code == 200
    assert client.post(ROOT+'/cycles',json=data['cycle']).status_code == 201


def generate(client, **extra):
    response = client.post(URL,json={**GUARDS,**extra})
    assert response.status_code == 201, response.text
    return response.json()


def confirm(client, proposal):
    return client.post(ROOT+'/proposals/'+proposal['id']+'/confirm',json={
        **GUARDS, 'expectedEditRevision':proposal['editRevision']})


def test_generate_validate_confirm_persisted_after_new_session(client, data, clean_db):
    boot(client,data)
    generated = generate(client)
    assert generated['readyForConfirmation'] is True
    assert generated['validation']['valid'] and not generated['pending']
    assert generated['snapshot']['events'][0]['students'] == 25
    assert generated['version'] == 1 and generated['status'] == 'draft'
    assert len(generated['changes']) == 1 and generated['changes'][0]['before'] is None
    assert client.post(ROOT+'/proposals/'+generated['id']+'/validate').json()['readyForConfirmation']
    result = confirm(client,generated)
    assert result.status_code == 200,result.text
    assert result.json()['status'] == 'confirmed'
    assert client.post(ROOT+'/proposals/'+generated['id']+'/validate').json()['readyForConfirmation'] is False
    clean_db.dispose()
    with Session(clean_db) as session:
        read = PlanningService(session,'reader@example.org').get_proposal(generated['id'])
    assert read['snapshot'] == result.json()['snapshot']
    assert client.get(ROOT+'/cycles/ws-2026').json()['currentProposalId'] == generated['id']


def test_regenerate_creates_new_version_and_preserves_source(client,data):
    boot(client,data)
    first = generate(client)
    second = generate(client,previousProposalId=first['id'],expectedPreviousEditRevision=0)
    assert second['id'] != first['id'] and second['version'] == 2
    assert second['changes'] == []
    assert second['snapshot']['generation']['sourceProposalId'] == first['id']
    assert client.get(ROOT+'/proposals/'+first['id']).json()['snapshot'] == first['snapshot']


def test_regeneration_can_rebase_old_inputs_and_uses_current_database(client,data):
    boot(client,data)
    first=generate(client)
    revised=deepcopy(data['cycle']['inputs']); revised['registrations']['A']=29
    assert client.put(ROOT+'/cycles/ws-2026',json=dict(expectedRevision=0,inputs=revised)).status_code==200
    stale=client.post(URL,json=GUARDS)
    assert stale.status_code==409 and stale.json()['detail']['code']=='STALE_CYCLE'
    second=generate(client,expectedCycleRevision=1,previousProposalId=first['id'],expectedPreviousEditRevision=0)
    assert second['snapshot']['events'][0]['students']==29
    assert second['revision']==1 and second['version']==2
    assert client.post(ROOT+'/proposals/'+first['id']+'/validate').status_code==409


@pytest.mark.parametrize('extra,code',[(dict(expectedReferenceRevision=0),'STALE_REFERENCE'),
    (dict(expectedCycleRevision=1),'STALE_CYCLE'),(dict(previousProposalId='missing',expectedPreviousEditRevision=0),'PROPOSAL_NOT_FOUND')])
def test_rejected_generate_does_not_allocate_version(client,data,extra,code):
    boot(client,data)
    response=client.post(URL,json={**GUARDS,**extra})
    assert response.status_code in (404,409) and response.json()['detail']['code']==code
    assert client.get(ROOT+'/cycles/ws-2026').json()['nextProposalVersion']==1


def test_source_edit_revision_and_cycle_are_guarded(client,data):
    boot(client,data)
    first=generate(client)
    stale=client.post(URL,json={**GUARDS,'previousProposalId':first['id'],'expectedPreviousEditRevision':1})
    assert stale.status_code==409 and stale.json()['detail']['code']=='STALE_PROPOSAL'
    assert client.post(ROOT+'/cycles',json={**data['cycle'],'year':2025}).status_code==201
    response=client.post(ROOT+'/cycles/ws-2025/proposals/generate',json={**GUARDS,
        'previousProposalId':first['id'],'expectedPreviousEditRevision':0})
    assert response.status_code==409 and response.json()['detail']['code']=='SOURCE_CYCLE_MISMATCH'


def test_pending_proposal_saves_for_review_but_cannot_confirm(client,data):
    data['reference']['reference']['exams'][0]['duration']=120
    boot(client,data)
    draft=generate(client)
    assert not draft['readyForConfirmation']
    assert draft['pending'][0]['reason']=='NO_FITTING_SLOT'
    assert confirm(client,draft).status_code==409
    assert client.get(ROOT+'/proposals/'+draft['id']).json()['status']=='draft'


def test_unmatched_registration_blocker_survives_manual_edit(client,data):
    data['cycle']['inputs']['registrations']['UNKNOWN']=10
    boot(client,data)
    draft=generate(client)
    assert draft['validation']['valid'] and not draft['readyForConfirmation']
    assert draft['notices'][0]['code']=='UNMATCHED_REGISTRATION'
    update=client.put(ROOT+'/proposals/'+draft['id'],json={**GUARDS,'expectedEditRevision':0,
        'draft':{k:draft['snapshot'][k] for k in ('events','sittings')}})
    assert update.status_code==200,update.text
    result=confirm(client,update.json())
    assert result.status_code==409 and result.json()['detail']['code']=='GENERATION_INPUT_REVIEW_REQUIRED'
    assert client.post(ROOT+'/proposals/'+draft['id']+'/validate').json()['readyForConfirmation'] is False


def test_missing_number_warns_without_fabrication_and_other_formats_excluded(client,data):
    template=data['reference']['reference']['exams'][0]
    data['reference']['reference']['exams'] += [{**template,'code':'','title':'Elective'}, {**template,'code':'ORAL','format':'other'}]
    boot(client,data)
    draft=generate(client)
    assert [e['code'] for e in draft['snapshot']['events']]==['A']
    assert draft['notices'][0]['code']=='MISSING_EXAM_NUMBER'
    assert draft['readyForConfirmation']


def test_generation_limit_rolls_back_without_allocating_version(client,data,monkeypatch):
    boot(client,data)
    def exhausted(*args,**kwargs):
        raise GenerationLimit()
    monkeypatch.setattr('app.planning.service.generate_proposal',exhausted)
    response=client.post(URL,json=GUARDS)
    assert response.status_code==409 and response.json()['detail']['code']=='GENERATION_LIMIT_EXCEEDED'
    assert client.get(ROOT+'/cycles/ws-2026').json()['proposals']==[]
    assert client.get(ROOT+'/cycles/ws-2026').json()['nextProposalVersion']==1


def test_suggestions_are_guarded_read_only_and_auth_required(client,data):
    boot(client,data)
    draft=generate(client)
    url=ROOT+'/proposals/'+draft['id']+'/suggestions'
    body={**GUARDS,'expectedEditRevision':0,'code':'A','number':1}
    response=client.post(url,json=body)
    assert response.status_code==200,response.text
    assert len(response.json()['suggestions'])==2
    assert client.get(ROOT+'/proposals/'+draft['id']).json()['editRevision']==0
    assert client.post(url,json={**body,'expectedEditRevision':1}).status_code==409
    assert client.post(url,json={**body,'code':'missing'}).status_code==404
    assert confirm(client,draft).status_code==200
    assert client.post(url,json=body).status_code==409


def test_confirm_checks_rules_again_after_manual_edit(client,data):
    boot(client,data)
    draft=generate(client)
    content={k:deepcopy(draft['snapshot'][k]) for k in ('events','sittings')}
    content['sittings'][0]['room']='unknown'
    updated=client.put(ROOT+'/proposals/'+draft['id'],json={**GUARDS,'expectedEditRevision':0,'draft':content})
    assert updated.status_code==200,updated.text
    result=confirm(client,updated.json())
    assert result.status_code==409 and result.json()['detail']['code']=='VALIDATION_FAILED'


def test_confirmed_baseline_change_rejects_old_generated_draft(client,data):
    boot(client,data)
    first,second=generate(client),generate(client)
    assert confirm(client,first).status_code==200
    response=confirm(client,second)
    assert response.status_code==409 and response.json()['detail']['code']=='BASELINE_CHANGED'
    third=generate(client,previousProposalId=first['id'],expectedPreviousEditRevision=1)
    assert third['baselineId']==first['id']


def test_tester_cannot_generate_and_archived_cycle_rejects_generation(client,data,identity):
    boot(client,data)
    identity['role']='tester'
    assert client.post(URL,json=GUARDS).status_code==403
    identity['role']='admin'
    assert client.post(ROOT+'/cycles/ws-2026/archive',json=dict(expectedRevision=0)).status_code==200
    response=client.post(URL,json={**GUARDS,'expectedCycleRevision':1})
    assert response.status_code==409 and response.json()['detail']['code']=='CYCLE_ARCHIVED'


def test_concurrent_generations_allocate_distinct_versions(clean_db,client,data):
    boot(client,data)
    body=GenerateRequest.model_validate(GUARDS)
    assert race(clean_db,lambda service:service.generate_proposal('ws-2026',body))==['ok','ok']
    cycle=client.get(ROOT+'/cycles/ws-2026').json()
    assert [p['version'] for p in cycle['proposals']]==[1,2]
    assert cycle['nextProposalVersion']==3


@pytest.mark.parametrize('extra',[dict(draft={}),dict(previousProposalId='source'),dict(status='confirmed')])
def test_generation_rejects_client_snapshot_and_metadata(client,data,extra):
    boot(client,data)
    assert client.post(URL,json={**GUARDS,**extra}).status_code==422


def test_removed_locked_source_is_rejected_without_losing_manual_assignment(client,data):
    boot(client,data)
    first=generate(client)
    content={k:deepcopy(first['snapshot'][k]) for k in ('events','sittings')}
    content['events'][0]['sittingRules']={'1':{'manual':True}}
    saved=client.put(ROOT+'/proposals/'+first['id'],json={**GUARDS,'expectedEditRevision':0,'draft':content}).json()
    reference=deepcopy(data['reference']);reference['expectedRevision']=1
    reference['reference']['exams']=[]
    assert client.put(ROOT+'/reference',json=reference).status_code==200
    response=client.post(URL,json={**GUARDS,'expectedReferenceRevision':2,
        'previousProposalId':saved['id'],'expectedPreviousEditRevision':1})
    assert response.status_code==409 and response.json()['detail']['code']=='SOURCE_LOCKED_EVENT_MISSING_REFERENCE'
    assert client.get(ROOT+'/proposals/'+saved['id']).json()['snapshot']==saved['snapshot']
    assert client.get(ROOT+'/cycles/ws-2026').json()['nextProposalVersion']==2
