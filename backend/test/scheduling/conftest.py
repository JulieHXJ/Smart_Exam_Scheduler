import pytest


@pytest.fixture
def snapshot():
    """Independent exams/rooms by default: each test introduces one rule trigger."""
    return {
        "id": "proposal-1", "version": 1, "createdAt": "2026-12-18T12:00:00Z",
        "revision": 0, "referenceRevision": 0,
        "constraints": {
            "periods": [{"start": "2027-01-18", "end": "2027-01-29"}],
            "weekdays": [1, 2, 3, 4, 5],
            "slots": [
                {"id": "first", "start": "09:00", "end": "10:00"},
                {"id": "second", "start": "10:30", "end": "11:30"},
                {"id": "third", "start": "13:00", "end": "14:00"},
            ],
            "blocks": [],
        },
        "rooms": [
            {"code": "M1.01", "name": "M1.01", "capacity": 30, "digital": False},
            {"code": "M1.02", "name": "M1.02", "capacity": 30, "digital": False},
            {"code": "M2.03", "name": "M2.03", "capacity": 30, "digital": False},
            {"code": "LAB", "name": "LAB", "capacity": 20, "digital": True},
        ],
        "events": [
            {"code": "A", "title": "A", "programs": ["IN"], "cohorts": [],
             "examiner": "Dr A", "duration": 60, "students": 25,
             "digital": False, "sittings": 1, "excluded": False},
            {"code": "B", "title": "B", "programs": ["IIS"], "cohorts": [],
             "examiner": "Dr B", "duration": 60, "students": 25,
             "digital": False, "sittings": 1, "excluded": False},
        ],
        "sittings": [
            {"code": "A", "number": 1, "date": "2027-01-21", "slotId": "first", "room": "M1.01"},
            {"code": "B", "number": 1, "date": "2027-01-21", "slotId": "first", "room": "M1.02"},
        ],
    }
