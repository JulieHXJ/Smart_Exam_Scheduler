from .helpers import codes, result


def test_fixed_and_manual_locks_from_json_keys(snapshot):
    snapshot["events"][0]["sittingRules"] = {"1": {
        "time": {"kind": "slot", "date": "2027-01-22", "slotId": "third", "start": "13:00", "end": "14:00"},
        "room": "M1.02", "manual": True, "manualSlot": {"start": "13:00", "end": "14:00"},
    }}
    assert {"FIXED_DATE", "FIXED_SLOT", "FIXED_ROOM", "MANUAL_SLOT"} <= codes(snapshot)
    snapshot["events"][0]["sittingRules"]["1"] = {"time": {"kind": "date", "date": "2027-01-21"}}
    assert result(snapshot).valid
