from app.scheduling.models import ProposalSnapshot
from app.scheduling.validator import validate_snapshot

def result(payload):
    return validate_snapshot(ProposalSnapshot.model_validate(payload))


def codes(payload):
    return {i.code for i in result(payload).issues}


def cohort(program="IN", semester="1", compulsory=True, repeater=False):
    return dict(program=program, semester=semester, compulsory=compulsory, repeater=repeater)
