"""Structural rules of the study-plan PDF parser, and an opt-in run over real PDFs.

The real THA PDFs are not committed. To run the regression test, point
STUDY_PLAN_PDF_DIR at a folder holding them under their original file names.
"""

import os
from pathlib import Path

import pytest

from app.imports import study_plan_pdf
from app.imports.study_plan_pdf import (
    Plan, SourceRow, header_fields, infer_prefixes, is_band, join_lines, parse_study_plan, preview_study_plan,
    read_plans, select_rows, title_programs, title_years,
)


def row(number, scope=None):
    return SourceRow(1, None, "Example", number, "", "", "Schriftliche Prüfung, 90 Minuten", "", "", spo_scope=scope)


@pytest.mark.parametrize("values", [
    ["Fach", "Prüfungs- nummer", "Erstprüfer", "Zweitprüfer", "Art", "Benotung", "Anmerkung"],
    ["Title", "Exam. number", "First examiner", "Second examiner", "Type of examination", "Grading", "Note"],
])
def test_header_row_is_found_in_german_and_english(values):
    assert header_fields(values)[:2] == ["title", "exam_number"]


def test_ordinary_row_is_not_a_header():
    assert header_fields(["Informatik 1", "3970010", "Müller", "", "Klausur", "Kommanote", ""]) is None


@pytest.mark.parametrize("text,expected", [
    ("Ingenieursmathema-\ntik 1", "Ingenieursmathematik 1"),
    ("Schönrich-\nSedlmeir", "Schönrich-Sedlmeir"),
    ("Module der Grundlagen-\nund Orientierungsphase", "Module der Grundlagen- und Orientierungsphase"),
    ("Projekt 1.1 -\n1.3", "Projekt 1.1 - 1.3"),
    ("GroSSmann, Pischulti", "Großmann, Pischulti"),
])
def test_wrapped_cells_are_joined(text, expected):
    assert join_lines(text) == expected


@pytest.mark.parametrize("title,codes", [
    ("Technische Informatik SPO 2023", ["TI"]),
    ("Informatik (Bachelor) SPO 2019", ["IN"]),
    ("Informatik (Master) SPO 2025", ["MIN"]),
    ("Wahlpflichtfächer Bachelor Wirtschaftsinformatik", ["WI"]),
    ("Business Information Systems (Master) und Informatik (Master)", ["BIS", "MIN"]),
    ("Required Elective Modules Bachelor International Information Systems", ["IIS"]),
])
def test_programmes_are_read_from_any_title_shape(title, codes):
    assert title_programs(title) == codes


def test_one_stray_digit_in_the_spo_is_tolerated():
    assert title_years("2024") == ["2024"]
    assert title_years("20224") == ["2022", "2024"]


def test_legend_without_programme_code_inherits_the_previous_one():
    _, plans, _ = read_plans(
        "Wahlpflichtfächer Bachelor Informatik",
        "Prüfungsnummern IN SPO 2025 mit 3981xxx, SPO 2019 mit 3970xxx, SPO 2012 mit 2970xxx",
    )
    assert [(plan.program, plan.spo, plan.prefix) for plan in plans] == [
        ("IN", "2025", "3981"), ("IN", "2019", "3970"), ("IN", "2012", "2970"),
    ]


def test_heading_spo_missing_from_the_legend_marks_candidate_source():
    kind, plans, warnings = read_plans(
        "Systems Engineering (Bachelor) SPO20224", "Prüfungsnummern SE SPO2022, SE SPO2021, SE SPO2019",
    )
    assert kind == "compulsory"
    assert [(plan.spo, plan.shares) for plan in plans] == [
        ("2022", None), ("2021", None), ("2019", None), ("2024", "2022"),
    ]
    assert warnings == [(("SE", "2024"),
        "SE SPO 2024 is in the heading but not in the exam-number line; "
        "SPO 2022 is used to find candidate rows. Confirm the exam numbers before importing.")]


def test_elective_pdf_needs_an_exam_number_line():
    with pytest.raises(ValueError, match="exam-number line"):
        read_plans("Wahlpflichtfächer Bachelor Informatik", "Prüfungen im Wintersemester 2026/2027")


def test_prefixes_are_learned_from_the_table_and_matched_out_of_order():
    plans = [Plan("SE", "2022"), Plan("SE", "2021"), Plan("SE", "2019"), Plan("SE", "2024", shares="2022")]
    rows = [row(f"16011{i}0,\n15011{i}0,\n14011{i}0") for i in range(5)] + [row("1406900,\n1506900,\n1606900")]
    plans = infer_prefixes(rows, plans)
    assert [plan.prefix for plan in plans] == ["16", "15", "14", "16"]
    assert select_rows(rows, plans, plans[0], strict=False)[-1].exam_number == "1606900"
    fallback = select_rows(rows, plans, plans[3], strict=False)[-1]
    assert fallback.exam_number == ""
    assert "1606900" in fallback.source_numbers


def test_inferred_prefixes_keep_programmes_with_the_same_spo_separate():
    plans = [Plan("BIS", "2025"), Plan("MIN", "2025")]
    rows = [row("8105290, 3975290"), row("8105390, 3975390")]
    plans = infer_prefixes(rows, plans)
    assert [plan.prefix for plan in plans] == ["8", "3"]
    assert [item.exam_number for item in select_rows(rows, plans, plans[0], strict=False)] == ["8105290", "8105390"]
    assert [item.exam_number for item in select_rows(rows, plans, plans[1], strict=False)] == ["3975290", "3975390"]


def test_spo_bands_limit_rows_to_their_spo():
    plans = [Plan("SE", "2022", "16"), Plan("SE", "2021", "15"), Plan("SE", "2019", "14"), Plan("SE", "2024", "16", "2022")]
    rows = [row("1607100, -, -", scope="2022"), row("-, 1507100, 1407100", scope="2021")]
    assert [item.exam_number for item in select_rows(rows, plans, plans[0], strict=False)] == ["1607100"]
    assert [item.exam_number for item in select_rows(rows, plans, plans[1], strict=False)] == ["1507100"]
    fallback_rows = select_rows(rows, plans, plans[3], strict=False)
    assert [item.source_numbers for item in fallback_rows] == ["1607100, -, -"]
    assert fallback_rows[0].exam_number == ""


def test_cli_parser_rejects_an_unconfirmed_spo(monkeypatch):
    plans = [Plan("SE", "2022", "16"), Plan("SE", "2024", "16", shares="2022")]
    metadata = {"kind": "compulsory", "plans": plans,
                "source_file": "plan.pdf", "source_term": "Wintersemester 2026/2027"}
    monkeypatch.setattr(study_plan_pdf, "_read_pdf", lambda *_: (metadata, [row("1607100", scope="2022")]))

    with pytest.raises(ValueError, match="SE SPO 2024: confirm the exam numbers"):
        parse_study_plan(Path("plan.pdf"), "2024", "SE")

    confirmed = parse_study_plan(Path("plan.pdf"), "2022", "SE")
    assert [exam["exam_number"] for exam in confirmed["exams"]] == ["1607100"]


@pytest.mark.parametrize("cell", ["- -", "-, -", "——-", "???", "9871XXX", "..."])
def test_placeholders_give_no_number(cell):
    plans = [Plan("IN", "2025", "3981"), Plan("IN", "2019", "3970")]
    assert select_rows([row(cell)], plans, plans[0], strict=False)[0].exam_number == ""


CRIMSON, GREY = (1.0, 0.01, 0.31), (0.8, 0.8, 0.8)


@pytest.mark.parametrize("colour,values,expected", [
    (CRIMSON, ["3. Semester", "", ""], True),
    (GREY, ["Masterarbeit", "", ""], False),
    (None, ["Wahlpflichtfächer", "", ""], True),
    (CRIMSON, ["Informatik 1", "3970010", ""], False),
])
def test_bands_need_text_only_in_the_first_cell_and_a_coloured_fill(colour, values, expected):
    assert is_band([{"non_stroking_color": colour}], values) is expected


def test_single_spo_plan_keeps_placeholder_rows_for_review_in_strict_mode(monkeypatch):
    rows = [row("9871XXX"), SourceRow(1, 1, "Programmieren 1", "9870010", "", "",
                                      "Schriftliche Prüfung, 90 Minuten", "", "")]
    metadata = {"kind": "compulsory", "plans": [Plan("IIS", "2024")], "warnings": [],
                "source_file": "plan.pdf", "source_term": "Wintersemester 2026/2027"}
    monkeypatch.setattr(study_plan_pdf, "_read_pdf", lambda *_: (metadata, rows))
    payload = parse_study_plan(Path("plan.pdf"), "2024")
    assert [exam["exam_number"] for exam in payload["exams"]] == ["9870010"]
    assert payload["review"][0]["source_numbers"] == "9871XXX"


# Exams ready to import and source rows per programme and SPO, from the
# winter semester 2026/2027 PDFs.
EXPECTED = {
    "Studienplan_Pflichtmodule_BIS_SPO2019.pdf": {"BIS 2019": (5, 11)},
    "Studienplan_Pflichtmodule_BIS_SPO2025.pdf": {"BIS 2025": (4, 11)},
    "Studienplan_Pflichtmodule_IIS_ENG_SPO2024.pdf": {"IIS 2024": (17, 36)},
    "Studienplan_Pflichtmodule_IIS_SPO2021.pdf": {"IIS 2021": (17, 34)},
    "Studienplan_Pflichtmodule_IN_SPO2012.pdf": {"IN 2012": (20, 42)},
    "Studienplan_Pflichtmodule_IN_SPO2019.pdf": {"IN 2019": (18, 38)},
    "Studienplan_Pflichtmodule_IN_SPO2025.pdf": {"IN 2025": (13, 29)},
    "Studienplan_Pflichtmodule_KIR_SPO2026.pdf": {"KIR 2026": (18, 34)},
    "Studienplan_Pflichtmodule_MIN_SPO2017.pdf": {"MIN 2017": (3, 9)},
    "Studienplan_Pflichtmodule_MIN_SPO2025.pdf": {"MIN 2025": (3, 9)},
    "Studienplan_Pflichtmodule_SE.pdf": {"SE 2022": (10, 48), "SE 2021": (10, 48), "SE 2019": (10, 47), "SE 2024": (0, 48)},
    "Studienplan_Pflichtmodule_TI_SPO2016.pdf": {"TI 2016": (20, 41)},
    "Studienplan_Pflichtmodule_TI_SPO2023.pdf": {"TI 2023": (12, 32)},
    "Studienplan_Pflichtmodule_WI_SPO2014.pdf": {"WI 2014": (20, 38)},
    "Studienplan_Pflichtmodule_WI_SPO2025.pdf": {"WI 2025": (10, 30)},
    "Studienplan_Wahlpflichtmodule_BIS.pdf": {"BIS 2025": (2, 53), "BIS 2019": (2, 53), "MIN 2025": (2, 53), "MIN 2017": (2, 53)},
    "Studienplan_Wahlpflichtmodule_IIS-ENG.pdf": {"IIS 2024": (18, 65), "IIS 2021": (21, 65)},
    "Studienplan_Wahlpflichtmodule_IIS.pdf": {"IIS 2024": (18, 65), "IIS 2021": (21, 65)},
    "Studienplan_Wahlpflichtmodule_IN.pdf": {"IN 2025": (3, 66), "IN 2019": (19, 66), "IN 2012": (14, 66)},
    "Studienplan_Wahlpflichtmodule_MIN.pdf": {"BIS 2025": (2, 54), "BIS 2019": (2, 54), "MIN 2025": (2, 54), "MIN 2017": (2, 54)},
    "Studienplan_Wahlpflichtmodule_Master.pdf": {"BIS 2025": (2, 50), "BIS 2019": (2, 50), "MIN 2025": (2, 50), "MIN 2017": (2, 50)},
    "Studienplan_Wahlpflichtmodule_TI.pdf": {"TI 2023": (21, 74), "TI 2016": (23, 74)},
    "Studienplan_Wahlpflichtmodule_WI.pdf": {"WI 2025": (1, 66), "WI 2014": (21, 66)},
}
PDF_DIR = os.environ.get("STUDY_PLAN_PDF_DIR")


@pytest.mark.skipif(not PDF_DIR, reason="set STUDY_PLAN_PDF_DIR to a folder of real study-plan PDFs")
@pytest.mark.parametrize("name", sorted(EXPECTED))
def test_real_study_plan(name):
    paths = sorted(Path(PDF_DIR).glob(f"*{name}"))
    if not paths:
        pytest.skip(f"{name} is not in STUDY_PLAN_PDF_DIR")
    documents = preview_study_plan(paths[0], name)
    found = {
        f"{document['program_code']} {document['spo_version']}": (len(document["exams"]), document["source_row_count"])
        for document in documents
    }
    assert found == EXPECTED[name]
