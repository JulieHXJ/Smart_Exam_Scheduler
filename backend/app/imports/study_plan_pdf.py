"""Parse the supported THA study-plan PDF tables."""

import re
from collections import Counter
from dataclasses import asdict, dataclass, replace
from pathlib import Path

import pdfplumber
from pdfminer.pdfdocument import PDFPasswordIncorrect
from pdfminer.pdfparser import PDFSyntaxError
from pdfplumber.utils.exceptions import PdfminerException


HEADERS = (
    ("Title", "Exam. number", "First examiner", "Second examiner",
     "Type of examination", "Grading", "Note"),
    ("Fach", "Prüfungs- nummer", "Erstprüfer", "Zweitprüfer",
     "Art", "Benotung", "Anmerkung"),
)
PROGRAMS = {
    ("international information systems", "bachelor"): "IIS",
    ("informatik", "bachelor"): "IN",
    ("wirtschaftsinformatik", "bachelor"): "WI",
    ("technische informatik", "bachelor"): "TI",
    ("künstliche intelligenz und robotik", "bachelor"): "KIR",
    ("systems engineering", "bachelor"): "SE",
    ("it-projekt- und prozessmanagement", "master"): "ITPM",
    ("informatik", "master"): "MIN",
    ("business information systems", "master"): "BIS",
}
PLAN_TITLE = re.compile(r"(.+?) \((Bachelor|Master)\) SPO ([0-9]{4})", re.I)
ELECTIVE_TITLE = re.compile(
    r"(?:Required Elective Modules|Wahlpflichtfächer) (Bachelor|Master) (.+)", re.I,
)
TERM = re.compile(
    r"(?:Examinations(?: and study plan)? in|Prüfungen(?: und Studienplan)? im|Prüfungen und Leistungsnachweise im|Wahlpflichtprüfungen im) "
    r"((?:winter|summer) semester \d{4}(?:/\d{4})?|(?:Winter|Sommer)semester \d{4}(?:/\d{4})?)",
    re.I,
)
PREFIX = re.compile(r"(?:(IIS|IN|WI|TI|KIR|SE|ITPM|BIS|MIN) )?SPO (\d{4}) (?:with|mit) ([0-9]+)[xX]+")
MASTER_TITLE = "Business Information Systems (Master) und Informatik (Master)"
SEMESTER = re.compile(r"([1-9][0-9]*)(?:(?:st|nd|rd|th) semester|\. Semester)", re.I)
FIXED_EXAM = re.compile(
    r"^(written examination|schriftliche prüfung|elektronische prüfung|klausur)"
    r"(?: \((?:written examination|klausur)\))?[, ]+([1-9][0-9]*) (?:minutes?|minuten)\b",
    re.I,
)
WRITTEN_COMPONENT = re.compile(
    r"(?<![\w-])(schriftliche prüfung|written examination|elektronische prüfung|electronic examination|digital examination|klausur)"
    r"(?:\s*\((?:written examination|klausur)\))?[,\s]+([1-9][0-9]*)\s*(?:minutes?|minuten|min\.?)\b",
    re.I,
)


def review_component(description: str) -> tuple[str | None, int | None]:
    description = normalized(description)
    components = {
        ("digital" if match[1].casefold() in {"elektronische prüfung", "electronic examination", "digital examination"}
         or re.match(r"[^•]*?(?:durchgeführt als elektronische prüfung|carried out as electronic examination)",
                     description[match.end():], re.I) else "written", int(match[2]))
        for match in WRITTEN_COMPONENT.finditer(description)
        if int(match[2]) <= 1440
    }
    return components.pop() if len(components) == 1 else (None, None)


OUT_OF_SCOPE = {
    "internship": "internship report",
    "praktische tätigkeit": "internship report",
    "bachelor thesis": "thesis submission",
    "bachelorarbeit": "thesis submission",
    "compulsory elective subjects": "reference to elective catalogue",
    "general science elective subjects": "reference to elective catalogue",
    "fachbezogene wahlpflichtmodule": "reference to elective catalogue",
}


@dataclass(frozen=True)
class SourceRow:
    page: int
    semester: int | None
    title: str
    exam_number: str
    first_examiner: str
    second_examiner: str
    description: str
    grading: str
    note: str
    source_numbers: str = ""


def normalized(text: str) -> str:
    return " ".join(text.split())


def base_title(text: str) -> str:
    """Ignore bilingual translations when matching a BZV against its note."""
    text = re.sub(r"\([^)]*\)", "", normalized(text))
    return re.sub(r"(?<=\w)-\s*(?=\w)", "", normalized(text)).casefold()


def table_rows(rectangles):
    """Group cells with sub-point PDF rounding differences into the same row."""
    cells = []
    for rect in sorted(rectangles, key=lambda item: (item["top"], item["x0"])):
        if cells and (
            abs(rect["top"] - cells[0]["top"]) > 0.05
            or abs(rect["bottom"] - cells[0]["bottom"]) > 0.05
        ):
            yield sorted(cells, key=lambda item: item["x0"])
            cells = []
        cells.append(rect)
    if cells:
        yield sorted(cells, key=lambda item: item["x0"])


def _read_pdf(path, filename: str) -> tuple[dict, list[SourceRow]]:
    rows = []
    semester = None
    columns = None
    with pdfplumber.open(path) as pdf:
        if not pdf.pages:
            raise ValueError("PDF has no pages")
        lines = [normalized(line) for line in (pdf.pages[0].extract_text(x_tolerance=1) or "").splitlines()]
        plan = next((heading for line in lines if (heading := PLAN_TITLE.fullmatch(line))
                     and (heading[1].casefold(), heading[2].casefold()) in PROGRAMS), None)
        elective = next((heading for line in lines if (heading := ELECTIVE_TITLE.fullmatch(line))
                         and (heading[2].casefold(), heading[1].casefold()) in PROGRAMS), None)
        program = PROGRAMS[plan[1].casefold(), plan[2].casefold()] if plan else (
            PROGRAMS[elective[2].casefold(), elective[1].casefold()] if elective else None
        )
        master = MASTER_TITLE in lines or (not plan and any(
            line.casefold() in {"informatik (master)", "business information systems (master)"} for line in lines
        ) and any(line.casefold().startswith("wahlpflichtprüfungen im ") for line in lines))
        term = next(filter(None, map(TERM.fullmatch, lines)), None)
        if (not plan and not elective and not master) or not term:
            raise ValueError("unsupported PDF heading or semester. Use the THA Prüfungen und Studienplan PDF with a recognised programme title and a SPO version.")
        prefixes = {(code or program, year): prefix for code, year, prefix in PREFIX.findall(" ".join(lines))}
        if (elective or master) and not prefixes:
            raise ValueError("elective PDF: missing SPO-to-exam-number legend")
        metadata = {
            "source_file": filename, "source_term": term[1], "program_code": program,
            "kind": "elective" if elective or master else "compulsory",
            "spo_version": plan[3] if plan else None, "prefixes": prefixes,
        }
        for page in pdf.pages:
            text = page.extract_text(x_tolerance=1) or ""
            if not page.rects and text.startswith(("Details of the practical semester", "Details zum Praxissemester")):
                continue
            if not page.rects:
                raise ValueError(f"page {page.page_number}: missing study-plan table")
            for cells in table_rows(page.rects):
                if len(cells) != 7:
                    raise ValueError(f"page {page.page_number}: expected seven cells per table row")
                values = tuple(
                    page.crop((cell["x0"], cell["top"], cell["x1"], cell["bottom"]))
                    .extract_text(x_tolerance=1).strip()
                    for cell in cells
                )
                positions = tuple((round(cell["x0"], 1), round(cell["x1"], 1)) for cell in cells)
                if tuple(normalized(value) for value in values) in HEADERS:
                    columns = positions
                elif (heading := SEMESTER.fullmatch(values[0])) and not any(values[1:]):
                    semester = int(heading[1])
                elif not any(values[1:]) and (
                    normalized(values[0]) in {
                        "Wahlpflichtmodule", "Wahlpflichtfächer", "Wissenschaftliche Grundlagen",
                        "Systemarchitekturen", "Vertiefung",
                    } or re.match(r"^Kompetenzfeld\s+[A-Z](?:\s*[:–-]\s*|\s+)", normalized(values[0]), re.I)
                ):
                    continue
                elif columns == positions and values[0] and values[4] and (elective or master or semester or (plan and plan[2].casefold() == "master")):
                    rows.append(SourceRow(page.page_number, semester, *values))
                else:
                    raise ValueError(f"page {page.page_number}: unexpected table row near {values[0]!r}")
    if not rows:
        raise ValueError("no study-plan module rows found")
    return metadata, rows


def is_practice(row: SourceRow) -> bool:
    description = normalized(row.description).casefold()
    return description in {"practical work", "praktikum"}


def classify(
    row: SourceRow, spo_version: str, duplicated: bool, mandatory: bool = True, program: str = "IIS",
) -> tuple[str, str, dict | None]:
    title = normalized(row.title)
    description = normalized(row.description).casefold()
    if is_practice(row):
        return "prerequisite", "BZV requirement linked using the final exam note", None
    if reason := OUT_OF_SCOPE.get(base_title(title)):
        return "excluded", reason, None
    if not re.fullmatch(r"[0-9]+", row.exam_number):
        return "review", "official exam number missing or placeholder", None
    if duplicated:
        return "review", "exam number appears more than once in the selected SPO", None
    exam = FIXED_EXAM.match(description)
    database_final = (
        mandatory and program == "IIS" and (spo_version, row.exam_number) in {("2024", "9872030"), ("2021", "9770050")}
        and "database systems" in title.casefold() and exam is not None and int(exam[2]) == 90
    )
    if any(word in description for word in ("portfolio", "alternativ")) and not database_final:
        return "review", "portfolio or alternative assessment needs scope confirmation", None
    if exam is None:
        return "review", "no supported final written exam with a fixed duration", None
    digital = any(phrase in description for phrase in (
        "elektronische prüfung", "carried out as electronic examination",
    ))
    return "exam", "confirmed final only" if database_final else "final written exam", {
        "exam_number": row.exam_number, "title": title, "duration_minutes": int(exam[2]),
        "exam_type": "digital" if digital else "written",
        "recommended_semester": row.semester, "is_mandatory": mandatory,
        "page": row.page, "description": row.description, "note": row.note,
    }


def read_pdf(path: Path) -> tuple[dict, list[SourceRow]]:
    metadata, rows = _read_pdf(path, path.name)
    program = metadata["program_code"]
    if program != "IIS":
        raise ValueError("unsupported PDF heading; expected an IIS study plan")
    metadata["prefixes"] = {year: prefix for (_, year), prefix in metadata["prefixes"].items()}
    return metadata, rows


def _select_numbers(rows, prefixes, key, spo_version, *, strict):
    if key not in prefixes:
        raise ValueError(f"SPO {spo_version} is not in the elective PDF legend")
    selected = []
    for row in rows:
        numbers = re.findall(r"\b[0-9]{7}\b", row.exam_number)
        residue = re.sub(r"\b[0-9]{7}\b|[\s,;–—-]", "", row.exam_number)
        matching = [number for number in numbers if number.startswith(prefixes[key])]
        unknown = any(not any(number.startswith(prefix) for prefix in prefixes.values()) for number in numbers)
        if strict and (residue or unknown):
            raise ValueError(f"page {row.page}, {row.title!r}: unrecognised exam-number cell {row.exam_number!r}")
        if strict and len(matching) > 1:
            raise ValueError(f"page {row.page}: multiple exam numbers for SPO {spo_version}: {matching}")
        number = matching[0] if len(matching) == 1 and not unknown and not re.sub(r"[?xX]", "", residue) else ""
        selected.append(replace(row, exam_number=number, source_numbers=row.exam_number))
    return selected


def select_elective_rows(rows: list[SourceRow], metadata: dict, spo_version: str) -> list[SourceRow]:
    return _select_numbers(rows, metadata["prefixes"], spo_version, spo_version, strict=True)


def parse_study_plan(path: Path, spo_version: str | None = None) -> dict:
    """Parse a single IIS plan for the database importer."""
    try:
        metadata, rows = read_pdf(path)
    except (PDFPasswordIncorrect, PDFSyntaxError, PdfminerException) as exc:
        raise ValueError(f"cannot read PDF: {exc}") from exc
    mandatory = metadata.get("kind", "compulsory") == "compulsory"
    if mandatory:
        source_spo = metadata["spo_version"]
    else:
        if spo_version is None:
            raise ValueError("select a SPO version when parsing an elective PDF")
        source_spo = spo_version
        rows = select_elective_rows(rows, metadata, source_spo)
    return _parse_rows(metadata, rows, "IIS", source_spo, mandatory, strict=True)


def preview_study_plan(path, filename: str) -> list[dict]:
    """Build upload previews and audits for each programme and SPO in a PDF."""
    try:
        metadata, rows = _read_pdf(path, filename)
    except (PDFPasswordIncorrect, PDFSyntaxError, PdfminerException) as exc:
        raise ValueError(f"cannot read PDF: {exc}") from exc
    if metadata["kind"] == "compulsory":
        return [_parse_rows(metadata, rows, metadata["program_code"], metadata["spo_version"], True, strict=False)]
    prefixes = metadata["prefixes"]
    return [
        _parse_rows(
            metadata, _select_numbers(rows, prefixes, (program, year), year, strict=False),
            program, year, False, strict=False,
        )
        for program, year in prefixes
    ]

PREREQUISITE_NOTE = re.compile(
    r"(?:Requirements for participation:|Zulassungsvoraussetzung:)\s*"
    r"((?:Practical work|Praktikum) .+?),\s*(?:cf\.|vgl\.)\s*SPO"
)


def _parse_rows(metadata, rows, program, source_spo, mandatory, *, strict):
    counts = Counter(row.exam_number for row in rows)
    payload = {
        "program_code": program, "spo_version": source_spo,
        "source_file": metadata["source_file"], "source_term": metadata["source_term"],
        "exams": [], "prerequisites": [], "review": [], "excluded": [],
    }
    referenced_practices = {
        base_title(reference[1])
        for row in rows if (reference := PREREQUISITE_NOTE.search(normalized(row.note)))
    } if not strict else set()
    practice_rows = [
        row for row in rows if is_practice(row)
        or (base_title(row.title) in referenced_practices and re.match(r"^Praktikum\s+", row.title, re.I)
            and normalized(row.description).casefold() in {"studienarbeit", "übungen"})
    ]
    practice_set = set(practice_rows)
    used_practices = set()
    for row in rows:
        if row in practice_set:
            continue
        status, reason, exam = classify(row, source_spo, counts[row.exam_number] > 1, mandatory, program)
        if not mandatory and row.source_numbers and not row.exam_number:
            reason = (
                "no official exam number for the selected SPO" if strict
                else "no unambiguous exam number matching the source legend and selected SPO"
            )
        if status == "prerequisite":
            continue
        if status != "exam":
            payload[status].append({**asdict(row), "reason": reason})
            continue
        if not strict:
            exam["first_examiner"] = normalized(row.first_examiner)
            exam["second_examiner"] = normalized(row.second_examiner)
        note = normalized(row.note)
        if "Requirements for participation:" in note or "Zulassungsvoraussetzung:" in note:
            reference = PREREQUISITE_NOTE.search(note)
            if reference is None:
                if strict:
                    raise ValueError(f"page {row.page}, exam {row.exam_number}: cannot resolve prerequisite note")
                payload["review"].append({**asdict(row), "reason": "cannot resolve the prerequisite note"})
                continue
            matches = [practice for practice in practice_rows if base_title(practice.title) == base_title(reference[1])]
            if len(matches) != 1 or not re.fullmatch(r"[0-9]+", matches[0].exam_number):
                if strict:
                    raise ValueError(
                        f"page {row.page}, exam {row.exam_number}: expected one numbered BZV "
                        f"matching {reference[1]!r}, found {len(matches)}"
                    )
                payload["review"].append({
                    **asdict(row), "reason": f"no unique numbered BZV matching {reference[1]!r}",
                })
                continue
            practice = matches[0]
            payload["prerequisites"].append({
                "exam_number": row.exam_number, "prerequisite_number": practice.exam_number,
                "title": normalized(practice.title), "page": practice.page,
            })
            used_practices.add(practice)
        payload["exams"].append(exam)
    for row in practice_rows:
        if row not in used_practices:
            payload["review"].append({**asdict(row), "reason": "BZV could not be linked to an importable final exam"})
    if not strict:
        payload["source_row_count"] = len(rows)
        payload["is_mandatory"] = mandatory
        payload["prerequisite_rows"] = [
            {**asdict(row), "reason": "BZV linked as a prerequisite"}
            for row in practice_rows if row in used_practices
        ]
    return payload
