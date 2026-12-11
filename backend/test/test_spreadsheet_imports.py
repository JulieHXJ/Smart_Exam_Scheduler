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
    header = ["psem", "Matrikelnummer", "pnr", "nachname", "pltxt1", "stg"]
    workbook = workbook_file(
        ("Anmeldungen 1_ANONYM", [header, ["20252", "A1", 3975460, "Example", "Customizing", "WI "],
                                ["20252", "A1", 3977300, "Example", "Business Systems", "WI"],
                                ["20252", "A2", 3977300, "Other", "Business Systems", "BI"],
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
    assert result.json()["rows"] == [
        {"code": "3977300", "students": 2, "details": {
            "titles": ["Business Systems", "Customizing"], "programmes": ["BI", "WI"],
        }},
        {"code": "4000000", "students": 1},
    ]
    assert result.json()["conflictPairs"] == [["3975460", "3977300"], ["3977300", "4000000"]]
    assert all(value not in result.text for value in ("A1", "A2", "Example", "Other"))
    assert wrong_term.status_code == 422
    assert "WS 2025" in wrong_term.json()["detail"]


def test_single_historical_term_can_be_explicitly_used_for_a_different_cycle():
    header = ["psem", "Matrikelnummer", "pnr"]
    workbook = workbook_file(("Registrations", [header, [20251, "test-100", 1001], [20251, "test-100", 1002]]))
    mixed = workbook_file(("Registrations", [header, [20251, "test-100", 1001], [20252, "test-100", 1002]]))
    app.dependency_overrides[require_admin] = lambda: {"role": "admin"}
    try:
        with TestClient(app) as client:
            strict = preview(client, "registrations", workbook, "export.xlsx", cycle_term="WS 2026")
            test_run = preview(client, "registrations", workbook, "export.xlsx", cycle_term="WS 2026",
                               allow_historical="true")
            mixed_run = preview(client, "registrations", mixed, "export.xlsx", cycle_term="WS 2026",
                                allow_historical="true")
    finally:
        app.dependency_overrides.pop(require_admin)
    assert strict.status_code == 422
    assert "SS 2025" in strict.json()["detail"]
    assert test_run.status_code == 200
    assert test_run.json()["sourceTerm"] == "SS 2025"
    assert test_run.json()["rows"] == [{"code": "1001", "students": 1}, {"code": "1002", "students": 1}]
    assert test_run.json()["conflictPairs"] == [["1001", "1002"]]
    assert "test-100" not in test_run.text
    assert mixed_run.status_code == 422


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


def test_mapping_preview_preserves_known_number_and_ambiguous_scoped_candidates():
    from types import SimpleNamespace

    from app.imports.spreadsheets import preview_workbook

    workbook = workbook_file(("Tabelle1", [
        ["Studiengang KIR SPO2026 / TI SPO 2023"],
        ["KIR SPO2026", "Semester", None, "TI SPO 2023", None, None, "Prüfer"],
        ["Grundlagen der Programmierung", 1, None, "Programmieren 1", 1, 4900110, "Example"],
        ["Computernetzwerke", 2, 4901010, "Datenkommunikation", 2, None, "Example"],
        [None, 2, None, None, 2],
    ]))
    catalog = [
        SimpleNamespace(program=program, spo=spo, title=title, code=code)
        for program, spo, title, code in [
            ("KIR", "2026", "Grundlagen der Programmierung", "4901001"),
            ("KIR", "2026", "Grundlagen der Programmierung", "4901002"),
            ("TI", "2023", "Grundlagen der Programmierung", "4901003"),
            ("TI", "2023", "Datenkommunikati- on", "4900130"),
        ]
    ]
    result = preview_workbook("mappings", BytesIO(workbook), "mapping.xlsx", "", {}, catalog)
    assert "2 pairs detected · 1 resolved · 1 pairs to review · 0 rows without a counterpart" in result["notes"][1]
    assert result["rows"][0]["code"] == "4900130"
    assert result["rows"][0]["sharedCode"] == "4901010"
    row, = result["reviewRows"]
    assert row["id"] == "Tabelle1, row 3"
    assert row["source"]["code"] == "4900110"
    assert row["target"]["code"] == ""
    assert row["target"]["candidates"] == ["4901001", "4901002"]


def test_study_plan_preview_links_named_practice_described_as_coursework(monkeypatch):
    metadata = {
        "program_code": "IN", "plans": [study_plan_pdf.Plan("IN", "2019")], "kind": "compulsory",
        "source_file": "study-plan.pdf", "source_term": "WS 2026/27",
    }
    courses = [
        study_plan_pdf.SourceRow(
            1, 1, "Software-\nEngineering 1", "3970030", "Example", "",
            "Schriftliche Prüfung, 60 Minuten", "",
            "Zulassungsvoraussetzung: Praktikum Software-Engineering 1, vgl. SPO",
        ),
        study_plan_pdf.SourceRow(
            1, 1, "Praktikum\nSoftware- Engineering 1", "3970031", "", "", "Studienarbeit", "", "",
        ),
    ]
    monkeypatch.setattr(study_plan_pdf, "_read_pdf", lambda *_: (metadata, courses))
    document, = study_plan_pdf.preview_study_plan(BytesIO(), metadata["source_file"])
    assert [exam["exam_number"] for exam in document["exams"]] == ["3970030"]
    assert [item["prerequisite_number"] for item in document["prerequisites"]] == ["3970031"]
    assert not document["review"]


def test_study_plan_preview_returns_manual_review_metadata(monkeypatch):
    def pdf_rows(path, filename):
        return {
            "program_code": "BIS", "plans": [study_plan_pdf.Plan("BIS", "2025")], "kind": "compulsory",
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



def test_study_plan_preview_keeps_unconfirmed_spo_out_of_import_actions(monkeypatch):
    def pdf_rows(path, filename):
        _, plans, warnings = study_plan_pdf.read_plans(
            "Systems Engineering (Bachelor) SPO20224", "Prüfungsnummern SE SPO2022 mit 16xxxxx",
        )
        return {
            "plans": plans, "warnings": warnings, "kind": "compulsory",
            "source_file": filename, "source_term": "Wintersemester 2026/2027",
        }, [
            study_plan_pdf.SourceRow(
                1, 1, "Fixed exam", "1607100", "", "",
                "Schriftliche Prüfung, 60 Minuten", "", "", spo_scope="2022",
            ),
            study_plan_pdf.SourceRow(
                1, 1, "Portfolio exam", "1607200", "", "",
                "Portfolioprüfung: Schriftliche Prüfung, 60 Minuten", "", "", spo_scope="2022",
            ),
        ]

    monkeypatch.setattr(study_plan_pdf, "_read_pdf", pdf_rows)
    app.dependency_overrides[require_admin] = lambda: {"role": "admin"}
    try:
        with TestClient(app) as client:
            response = preview(client, "exams", b"fixture", "SE.pdf")
    finally:
        app.dependency_overrides.pop(require_admin)

    assert response.status_code == 200
    result = response.json()
    assert [(row["spo"], row["code"]) for row in result["rows"]] == [("2022", "1607100")]
    assert [(row["spo"], row["code"]) for row in result["reviewRows"]] == [("2022", "1607200")]
    assert any("SE SPO 2024" in note and "0 ready" in note for note in result["notes"])
    assert any("Confirm the exam numbers before importing" in note for note in result["notes"])
    candidates = [row for row in result["audit"]["review"] if row.startswith("SE SPO 2024")]
    assert len(candidates) == 2
    assert any("1607100" in row and "unconfirmed" in row for row in candidates)
