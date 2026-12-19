from copy import deepcopy

import pytest
from pydantic import ValidationError

from app.planning.schemas import CycleCreate, DraftCreate, ReferenceWrite


def test_missing_exam_numbers_are_not_fabricated(data):
    body = deepcopy(data["reference"])
    body["reference"]["exams"][0]["code"] = ""
    body["reference"]["exams"].append(dict(body["reference"]["exams"][0], title="Different elective"))
    result = ReferenceWrite.model_validate(body)
    assert [exam.code for exam in result.reference.exams] == ["", ""]


def test_reference_duplicate_room_is_rejected(data):
    body = deepcopy(data["reference"])
    body["reference"]["rooms"].append(body["reference"]["rooms"][0])
    with pytest.raises(ValidationError):
        ReferenceWrite.model_validate(body)


def test_cycle_server_fields_cannot_hide_in_inputs(data):
    body = deepcopy(data["cycle"])
    body["inputs"]["proposals"] = []
    with pytest.raises(ValidationError):
        CycleCreate.model_validate(body)


def test_client_cannot_replace_server_room_snapshot(data):
    body = deepcopy(data["proposal"])
    body["draft"]["rooms"] = []
    with pytest.raises(ValidationError):
        DraftCreate.model_validate(body)
