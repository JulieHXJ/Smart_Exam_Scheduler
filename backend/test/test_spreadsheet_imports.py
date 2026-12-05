from io import BytesIO

from fastapi.testclient import TestClient
from openpyxl import Workbook

from app.auth.core import require_admin
from app.imports import study_plan_pdf
from app.main import app


def workbook_file(*sheets):
    workbook = Workbook()
    workbook.remove(workbook.active)
    for name, rows in sheets:
        sheet = workbook.create_sheet(name)
        for row in rows:
            sheet.append(row)
    stream = BytesIO()
    workbook.save(stream)
    return stream.getvalue()


def preview(client, kind, workbook, name="example.xlsx", **fields):
    return client.post(f"/api/imports/{kind}/preview", files={"file": (name, workbook)}, data=fields)


def test_mapping_preview_reads_spo_and_deduplicates_workbook_sheets():
    header = ["Neue SPO 2025", "Sem neu", "PrfNr neu", "Kann in alter SPO 2014 mitschreiben bei", "Sem alt", "PrfNr alt"]
    pair = ["New exam", 3, 3977300, "Old exam", 3, 3975460]
    workbook = workbook_file(
        ("Overview", [["Studiengang WI"], header, pair, ["Unnumbered", 3, None, "Other", 3, None]]),
        ("Repeat", [header, pair]),
    )

    with TestClient(app) as client:
        assert preview(client, "mappings", workbook).status_code == 401
        app.dependency_overrides[require_admin] = lambda: {"role": "admin"}
        try:
            response = preview(client, "mappings", workbook)
        finally:
            app.dependency_overrides.pop(require_admin)
    assert response.status_code == 200
    result = response.json()
    assert result["rows"] == [{
        "code": "3975460", "sharedCode": "3977300",
        "sourceProgram": "WI", "sourceSpo": "2014", "sourceTitle": "Old exam",
        "targetProgram": "WI", "targetSpo": "2025", "targetTitle": "New exam",
    }]
    assert "WI SPO 2014 → WI SPO 2025" in result["notes"][0]
    assert "1 pairs to review" in result["notes"][1]
    assert "1 repeated pairs" in result["notes"][1]
    assert len(result["audit"]["ready"]) == 1


def test_registration_preview_counts_unique_students_and_checks_term():
    header = ["psem", "Matrikelnummer", "pnr", "nachname"]
    workbook = workbook_file(
        ("Anmeldungen 1_ANONYM", [header, ["20252", "A1", 3975460, "Example"],
                                ["20252", "A1", 3977300, "Example"], ["20252", "A2", 3977300, "Other"],
                                ["20252", "A2", 4000000, "Other"]]),
        ("Duplicate export", [header, ["20252", "A2", 3977300, "Other"]]),
    )
    app.dependency_overrides[require_admin] = lambda: {"role": "admin"}
    try:
        with TestClient(app) as client:
            result = preview(client, "registrations", workbook, "Prüfungsanmeldungen WS 2025.xlsx",
                             cycle_term="WS 2025", aliases='{"3975460":"3977300"}')
            wrong_term = preview(client, "registrations", workbook, "Prüfungsanmeldungen WS 2025.xlsx",
                                 cycle_term="WS 2026")
    finally:
        app.dependency_overrides.pop(require_admin)
    assert result.status_code == 200
    assert result.json()["rows"] == [{"code": "3977300", "students": 2}, {"code": "4000000", "students": 1}]
    assert result.json()["conflictPairs"] == [["3975460", "3977300"], ["3977300", "4000000"]]
    assert all(value not in result.text for value in ("A1", "A2", "Example", "Other"))
    assert wrong_term.status_code == 422
    assert "WS 2025" in wrong_term.json()["detail"]


def test_faculty_history_preserves_source_semester_and_missing_exam_numbers():
    workbook = workbook_file(
        ("Gesamt", [
            ["Prüfungsplan WS2026/27"],
            ["vorläufiger Plan"],
            ["Datum", "Uhrzeit", "Studiengruppe", "#", "Prüfung", "Prüfer", "Dauer Min.", "Prf.Form / Raum"],
            ["21.01.2027", "8:30", "IN1", 14, "Mathematik", "Example", 90, "M1.01"],
            ["21.01.2030", "9:00", "IN1", 2, "Another exam", "Example", 60, "Nö/MM"],
        ]),
        ("Verteilung", [["Datum", "Uhrzeit", "Studiengruppe", "#", "Prüfung", "Prüfer", "Dauer Min.", "Prf.Form / Raum"]]),
    )
    app.dependency_overrides[require_admin] = lambda: {"role": "admin"}
    try:
        with TestClient(app) as client:
            response = preview(client, "history", workbook, "Prüfungsplan_Vorjahr.xlsm")
    finally:
        app.dependency_overrides.pop(require_admin)

    assert response.status_code == 200
    result = response.json()
    assert result["rows"][0] == {
        "term": "WS 2026/27", "code": "", "title": "Mathematik", "group": "IN1",
        "date": "2027-01-21", "start": "08:30", "room": "M1.01", "sourceStatus": "Draft",
    }
    assert result["rows"][1]["room"] == "Nö/MM"
    assert "2030-01-21 is outside WS 2026/27" in result["review"][0]


def test_in_mapping_uses_catalog_only_with_matching_programme_and_spo():
    workbook = workbook_file(("Tabelle1", [
        ["Studiengang IN"],
        ["SPO 2025", "Semester", None, "SPO2019", None, None, "Prüfer"],
        ["New title", 1, None, "Old title", 1, None, "Example"],
        ["Unmatched", 1, None, "Another title", 1, None, "Example"],
    ]))
    catalog = """[
        {"code":"1001","program":"IN","spo":"2025","title":"New title"},
        {"code":"1002","program":"IN","spo":"2019","title":"Old title"},
        {"code":"9001","program":"WI","spo":"2025","title":"New title"},
        {"code":"9002","program":"IN","spo":"2019","title":"Unmatched"}
    ]"""
    app.dependency_overrides[require_admin] = lambda: {"role": "admin"}
    try:
        with TestClient(app) as client:
            empty = preview(client, "mappings", workbook)
            matched = preview(client, "mappings", workbook, catalog=catalog)
    finally:
        app.dependency_overrides.pop(require_admin)

    assert empty.status_code == matched.status_code == 200
    assert not empty.json()["rows"]
    assert "IN SPO 2019 → IN SPO 2025" in empty.json()["notes"][0]
    assert matched.json()["rows"] == [{
        "code": "1002", "sharedCode": "1001", "sourceProgram": "IN", "sourceSpo": "2019",
        "targetProgram": "IN", "targetSpo": "2025", "source": "Exam List",
        "sourceTitle": "Old title", "targetTitle": "New title",
    }]
    assert "IN SPO 2025: Unmatched" in matched.json()["review"][0]


def test_study_plan_preview_returns_manual_review_metadata(monkeypatch):
    def pdf_rows(path, filename):
        return {
            "program_code": "BIS", "spo_version": "2025", "kind": "compulsory",
            "source_file": filename, "source_term": "WS 2026/27",
        }, [
            study_plan_pdf.SourceRow(
                1, 2, "Digital Business Models", "8102020", "Examiner A", "Examiner B",
                "Portfolioprüfung: • Schriftliche Prüfung, 60 Minuten, 70 % • Mündliche Prüfung, 20 Minuten",
                "", "",
            ),
            study_plan_pdf.SourceRow(
                1, 2, "Business Analysis", "8102010", "", "",
                "Portfolioprüfung: • Studienarbeit • Präsentation, 30 Minuten", "", "",
            ),
            study_plan_pdf.SourceRow(2, 2, "Elective catalogue note", "", "", "", "See the module handbook", "", ""),
        ]
    monkeypatch.setattr(study_plan_pdf, "_read_pdf", pdf_rows)
    app.dependency_overrides[require_admin] = lambda: {"role": "admin"}
    try:
        with TestClient(app) as client:
            response = preview(client, "exams", b"fixture", "BIS.pdf")
    finally:
        app.dependency_overrides.pop(require_admin)
    assert response.status_code == 200
    result = response.json()
    assert result["rows"] == []
    written, other = result["reviewRows"]
    assert written["code"] == "8102020"
    assert (written["program"], written["spo"], written["semester"], written["requirement"]) == ("BIS", "2025", "2", "Mandatory")
    assert (written["examiner"], written["secondExaminer"]) == ("Examiner A", "Examiner B")
    assert (written["suggestedFormat"], written["suggestedDuration"]) == ("written", 60)
    assert other["suggestedFormat"] is None
    assert other["suggestedDuration"] is None
    assert len(result["audit"]["review"]) == 3
