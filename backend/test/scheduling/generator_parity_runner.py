"""JSON bridge for the real TypeScript/Python generator parity tests."""
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from app.planning.schemas import CycleInputs, ReferenceData, StoredSnapshot
from app.scheduling.generator.proposal import generate_proposal


def run(case):
    previous = StoredSnapshot.model_validate(case['previous']) if 'previous' in case else None
    generated = generate_proposal(CycleInputs.model_validate(case['inputs']), ReferenceData.model_validate(case['reference']),
                                  case['referenceRevision'], previous, case.get('previous', {}).get('referenceRevision'))
    return generated.snapshot.model_dump(mode='json', by_alias=True, exclude_none=True)


def load_cases():
    from copy import deepcopy
    fixtures = json.loads((Path(__file__).parents[1] / 'fixtures/generator-parity.json').read_text())
    result = []
    for case in fixtures['cases']:
        expanded = deepcopy(fixtures['baseline'])
        for path, value in case['set'].items():
            keys = path.split('.')
            target = expanded
            for key in keys[:-1]:
                target = target[key]
            target[keys[-1]] = deepcopy(value)
        result.append(dict(id=case['id'], **expanded))
    return result


if __name__ == '__main__':
    print(json.dumps({case['id']: run(case) for case in load_cases()}))
