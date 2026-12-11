"""Parse THA study-plan PDF tables from their structure.

Nothing here depends on fixed column positions or on section names. The parser
reads the header row to find the columns, treats a row whose only text is in its
first cell as a section band, and maps exam numbers to SPOs through the
exam-number line above the table.
"""

import re
from collections import Counter
from dataclasses import asdict, dataclass, replace
from pathlib import Path

import pdfplumber
from pdfminer.pdfdocument import PDFPasswordIncorrect
from pdfminer.pdfparser import PDFSyntaxError
from pdfplumber.utils.exceptions import PdfminerException


COLUMNS = {
    "title": {"fach", "title", "modul", "module"},
    "exam_number": {"prüfungsnummer", "examnumber", "examinationnumber"},
    "first_examiner": {"erstprüfer", "firstexaminer"},
    "second_examiner": {"zweitprüfer", "secondexaminer"},
    "description": {"art", "prüfungsart", "typeofexamination"},
    "grading": {"benotung", "grading"},
    "note": {"anmerkung", "note", "notes"},
}
# Longer names first, so "Technische Informatik" is found before "Informatik".
PROGRAMS = (
    ("IIS", "International Information Systems", "bachelor"),
    ("KIR", "Künstliche Intelligenz und Robotik", "bachelor"),
    ("ITPM", "IT-Projekt- und Prozessmanagement", "master"),
    ("BIS", "Business Information Systems", "master"),
    ("WI", "Wirtschaftsinformatik", "bachelor"),
    ("TI", "Technische Informatik", "bachelor"),
    ("SE", "Systems Engineering", "bachelor"),
    ("MIN", "Informatik", "master"),
    ("IN", "Informatik", "bachelor"),
)
PROGRAM_NAMES = {
    code: name + (" (Master)" if code == "MIN" else "") for code, name, _ in PROGRAMS
}
TERM = re.compile(
    r"(?:Examinations(?: and study plan)? in|Prüfungen(?: und Studienplan)? im|Prüfungen und Leistungsnachweise im|Wahlpflichtprüfungen im) "
    r"((?:winter|summer) semester \d{4}(?:/\d{4})?|(?:Winter|Sommer)semester \d{4}(?:/\d{4})?)",
    re.I,
)
TITLE_SPO = re.compile(r"\bSPO\s*([0-9]{4,5})\b")
LEGEND_ENTRY = re.compile(r"(?:\b([A-Z]{2,4})\s+)?\bSPO\s*([0-9]{4})\b(?:\s+(?:mit|with)\s+([0-9]+)[xX]+)?")
SEMESTER = re.compile(r"([1-9][0-9]*)(?:(?:st|nd|rd|th) semester|\. Semester)", re.I)
SCOPE_BAND = re.compile(r"SPO\s*([0-9]{4})", re.I)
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
CONJUNCTIONS = {"und", "oder", "bzw.", "sowie", "and", "or"}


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
    spo_scope: str | None = None


@dataclass(frozen=True)
class Plan:
    """One programme and SPO that a PDF holds exam numbers for."""
    program: str
    spo: str
    prefix: str | None = None
    # A listed SPO used to find candidate rows when this SPO has no confirmed
    # exam numbers of its own.
    shares: str | None = None

    @property
    def column(self) -> str:
        return self.shares or self.spo


def normalized(text: str) -> str:
    return " ".join(text.split())


def join_lines(text: str) -> str:
    """Join a wrapped cell, undoing line-break hyphenation.

    "Ingenieursmathema-\\ntik" becomes "Ingenieursmathematik",
    "Schönrich-\\nSedlmeir" keeps its hyphen, and "Grundlagen-\\nund" keeps
    the space of a German suspended compound.
    """
    joined = ""
    for line in filter(None, (line.strip() for line in text.splitlines())):
        word = line.split()[0]
        if re.search(r"\w-$", joined) and word[0].isalpha() and word.casefold() not in CONJUNCTIONS:
            joined = joined[:-1] + line if word[0].islower() else joined + line
        else:
            joined = f"{joined} {line}" if joined else line
    # Some PDF fonts encode ß as "SS": "GroSSmann", "gemäSS".
    return normalized(re.sub(r"(?<=[a-zäöü])SS(?![A-ZÄÖÜ])", "ß", joined))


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


def overlap(cell: dict, column: tuple) -> float:
    return min(cell["x1"], column[1]) - max(cell["x0"], column[0])


def is_band(cells: list[dict], values: list[str]) -> bool:
    """A section band has text only in its first cell and a coloured fill.

    Module rows are filled grey, so a grey row with only a title stays a
    module row. Rows without fill information fall back to the text rule.
    """
    if not values[0] or any(values[1:]):
        return False
    colour = cells[0].get("non_stroking_color")
    if not isinstance(colour, (tuple, list)) or len(colour) != 3:
        return colour is None
    return max(colour) - min(colour) >= 0.2


def header_fields(values) -> list[str | None] | None:
    """Return the field of each cell when the row is a table header."""
    keys = [re.sub(r"[\s.\-]", "", value).casefold() for value in values]
    fields = [next((field for field, names in COLUMNS.items() if key in names), None) for key in keys]
    return fields if len(set(filter(None, fields))) >= 5 and "title" in fields else None


def title_years(token: str) -> list[str]:
    """Read the SPO year of a title, tolerating one stray digit ("SPO20224")."""
    if len(token) == 4:
        return [token]
    readings = {token[:index] + token[index + 1:] for index in range(len(token))}
    return sorted(year for year in readings if re.fullmatch(r"(?:19|20)[0-9]{2}", year))


def title_programs(title: str) -> list[str]:
    """Find every programme named in a title, longest names first."""
    found = []
    degree = "master" if re.search(r"\bMaster\b", title, re.I) else "bachelor"
    for code, name, program_degree in PROGRAMS:
        pattern = re.compile(rf"(?<![\w-]){re.escape(name)}(?![\w-])(?:\s*\((Bachelor|Master)\))?", re.I)
        for match in pattern.finditer(title):
            named = (match[1] or "").casefold() or degree
            if named != program_degree and any(n == name and d == named for _, n, d in PROGRAMS):
                continue
            found.append((match.start(), code))
            title = title[:match.start()] + " " * len(match[0]) + title[match.end():]
    return [code for _, code in sorted(found)]


# A warning names the (programme, SPO) it concerns, or None when it concerns the whole file.
Warning = tuple[tuple[str, str] | None, str]


def read_plans(title: str, intro: str) -> tuple[str, list[Plan], list[Warning]]:
    """Work out which programme/SPO pairs the PDF holds numbers for."""
    programs = title_programs(title)
    if not programs:
        raise ValueError(f"unsupported PDF heading {title!r}: no known programme name. Use a THA study-plan PDF.")
    spo = TITLE_SPO.search(title)
    years = title_years(spo[1]) if spo else []
    if spo and not years:
        raise ValueError(f"cannot read the SPO version in the heading {title!r}")
    codes = {code for code, _, _ in PROGRAMS}
    plans, warnings, current = [], [], programs[0]
    for code, year, prefix in LEGEND_ENTRY.findall(intro):
        if code and code not in codes:
            raise ValueError(f"exam-number line names an unknown programme {code!r}")
        current = code or current
        if all((plan.program, plan.spo) != (current, year) for plan in plans):
            plans.append(Plan(current, year, prefix or None))
    if not plans and not years:
        raise ValueError("elective PDF: missing the exam-number line that maps exam numbers to SPOs")
    if len(programs) > 1 and not plans:
        raise ValueError("the heading names several programmes but the PDF has no exam-number line")
    for year in years:
        if any(plan.spo == year and plan.program == programs[0] for plan in plans):
            continue
        listed = [plan for plan in plans if plan.program == programs[0]]
        if listed:
            newest = max(listed, key=lambda plan: plan.spo)
            plans.append(Plan(programs[0], year, newest.prefix, newest.spo))
            warnings.append(((programs[0], year),
                f"{programs[0]} SPO {year} is in the heading but not in the exam-number line; "
                f"SPO {newest.spo} is used to find candidate rows. "
                "Confirm the exam numbers before importing."))
        else:
            plans.append(Plan(programs[0], year))
    return ("compulsory" if years else "elective"), plans, warnings


def cell_tokens(cell: str) -> tuple[list[str], list[str]]:
    """Split an exam-number cell into numbers and anything that is not a dash placeholder."""
    tokens = [token for token in re.split(r"[\s,;/]+", cell) if token]
    numbers = [token for token in tokens if token.isdecimal()]
    other = [token for token in tokens if not token.isdecimal() and not re.fullmatch(r"[-–—.]+", token)]
    return numbers, other


def infer_prefixes(rows: list[SourceRow], plans: list[Plan]) -> list[Plan]:
    """Give each listed SPO the number prefix that its column uses in the table.

    Needed when the exam-number line lists the SPOs without "mit 3970xxx".
    Cells are read in legend order only to learn the prefixes; numbers are then
    matched by prefix, because a few cells list them in another order.
    """
    listed = [plan for plan in plans if not plan.shares]
    if len(listed) < 2 or all(plan.prefix for plan in listed):
        return plans
    columns = [[] for _ in listed]
    for row in rows:
        numbers, other = cell_tokens(row.exam_number)
        if len(numbers) == len(listed) and not other:
            for column, number in zip(columns, numbers):
                column.append(number)
    # The shortest prefix that most numbers of each column share and that tells
    # the columns apart: "16", "15", "14" rather than "16011".
    for length in range(1, 7):
        found = []
        for plan, numbers in zip(listed, columns):
            common = Counter(number[:length] for number in numbers).most_common(1)
            found.append(plan.prefix or (common[0][0] if common and common[0][1] >= 0.8 * len(numbers) else None))
        if None not in found and not any(a != b and b.startswith(a) for a in found for b in found) and len(set(found)) == len(found):
            prefixes = {(plan.program, plan.spo): prefix for plan, prefix in zip(listed, found)}
            return [replace(plan, prefix=prefixes[(plan.program, plan.column)]) for plan in plans]
    raise ValueError("cannot tell which exam number belongs to which SPO from the exam-number line and the table")


def _read_pdf(path, filename: str) -> tuple[dict, list[SourceRow]]:
    rows = []
    semester = scope = columns = None
    with pdfplumber.open(path) as pdf:
        if not pdf.pages:
            raise ValueError("PDF has no pages")
        first = pdf.pages[0]
        if not first.rects:
            raise ValueError("page 1: missing study-plan table")
        intro_text = first.crop((0, 0, first.width, min(rect["top"] for rect in first.rects))).extract_text(x_tolerance=1) or ""
        intro = [normalized(line) for line in intro_text.splitlines() if line.strip()]
        term = next(filter(None, map(TERM.fullmatch, intro)), None)
        if not intro or not term:
            raise ValueError("unsupported PDF heading or semester. Use the THA Prüfungen und Studienplan PDF.")
        kind, plans, warnings = read_plans(intro[0], " ".join(intro[1:]))
        for page in pdf.pages:
            if not page.rects:
                # Free text after the table, such as internship or thesis details.
                if rows and (page.extract_text() or "").strip():
                    warnings.append((None, f"Page {page.page_number} has no table; its text was not imported."))
                continue
            for cells in table_rows(page.rects):
                values = [
                    page.crop((cell["x0"], cell["top"], cell["x1"], cell["bottom"])).extract_text(x_tolerance=1).strip()
                    for cell in cells
                ]
                if fields := header_fields(values):
                    columns = [(cell["x0"], cell["x1"], field) for cell, field in zip(cells, fields)]
                    continue
                if not any(values):
                    continue
                if is_band(cells, values):
                    band = normalized(values[0])
                    if heading := SEMESTER.fullmatch(band):
                        semester, scope = int(heading[1]), None
                    else:
                        scoped = SCOPE_BAND.fullmatch(band)
                        scope = scoped[1] if scoped else None
                    continue
                if columns is None:
                    raise ValueError(f"page {page.page_number}: table rows before the column headers")
                record = dict.fromkeys(COLUMNS, "")
                for cell, value in zip(cells, values):
                    field = max(columns, key=lambda column: overlap(cell, column))[2]
                    if field and value:
                        record[field] = f"{record[field]}\n{value}".strip()
                if not record["title"]:
                    if not rows or rows[-1].page != page.page_number - 1:
                        raise ValueError(f"page {page.page_number}: table row without a module title")
                    # The row continues across a page break.
                    previous = rows.pop()
                    rows.append(replace(previous, **{
                        field: f"{getattr(previous, field)}\n{value}".strip() for field, value in record.items() if value
                    }))
                    continue
                rows.append(SourceRow(
                    page.page_number, semester, join_lines(record["title"]), record["exam_number"],
                    join_lines(record["first_examiner"]), join_lines(record["second_examiner"]),
                    record["description"], record["grading"], record["note"], spo_scope=scope,
                ))
    if not rows:
        raise ValueError("no study-plan module rows found")
    plans = infer_prefixes(rows, plans)
    unlisted = Counter(row.spo_scope for row in rows if row.spo_scope and all(plan.column != row.spo_scope for plan in plans))
    warnings.extend(
        (None, f"{count} rows under the SPO {spo} heading were not imported: SPO {spo} is not in the exam-number line.")
        for spo, count in sorted(unlisted.items())
    )
    metadata = {
        "source_file": filename, "source_term": term[1], "kind": kind,
        "program_code": plans[0].program, "plans": plans, "warnings": warnings,
    }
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


def select_rows(rows: list[SourceRow], plans: list[Plan], plan: Plan, *, strict: bool) -> list[SourceRow]:
    """Keep the rows that apply to one plan, with that plan's exam number."""
    prefixes = {other.prefix for other in plans if other.prefix}
    selected = []
    for row in rows:
        if row.spo_scope and row.spo_scope != plan.column:
            continue
        if plan.shares:
            selected.append(replace(row, exam_number="", source_numbers=row.exam_number))
            continue
        numbers, other = cell_tokens(row.exam_number)
        if plan.prefix is None:
            matching, unknown = numbers, []
        else:
            matching = [number for number in numbers if number.startswith(plan.prefix)]
            unknown = [number for number in numbers if not any(number.startswith(prefix) for prefix in prefixes)]
        # A single-SPO plan keeps placeholder rows for review, as before shared cells existed.
        if strict and len(plans) > 1 and (other or unknown):
            raise ValueError(f"page {row.page}, {row.title!r}: unrecognised exam-number cell {row.exam_number!r}")
        if strict and len(plans) > 1 and len(matching) > 1:
            raise ValueError(f"page {row.page}: multiple exam numbers for SPO {plan.spo}: {matching}")
        number = matching[0] if len(matching) == 1 and not unknown and not other else ""
        selected.append(replace(row, exam_number=number, source_numbers=row.exam_number))
    return selected


def choose_plan(plans: list[Plan], spo_version: str | None, program: str | None) -> Plan:
    candidates = [
        plan for plan in plans
        if (spo_version is None or plan.spo == spo_version) and (program is None or plan.program == program)
    ]
    if len(candidates) != 1:
        listed = ", ".join(f"{plan.program} SPO {plan.spo}" for plan in plans)
        raise ValueError(f"select one programme and SPO; this PDF holds {listed}")
    return candidates[0]


def parse_study_plan(path: Path, spo_version: str | None = None, program: str | None = None) -> dict:
    """Parse one programme and SPO of a PDF for the database importer."""
    try:
        metadata, rows = _read_pdf(path, path.name)
    except (PDFPasswordIncorrect, PDFSyntaxError, PdfminerException) as exc:
        raise ValueError(f"cannot read PDF: {exc}") from exc
    plans = metadata["plans"]
    plan = choose_plan(plans, spo_version, program)
    if plan.shares:
        raise ValueError(f"{plan.program} SPO {plan.spo}: confirm the exam numbers before importing")
    mandatory = metadata["kind"] == "compulsory"
    return _parse_rows(metadata, select_rows(rows, plans, plan, strict=True), plan, mandatory, strict=True)


def preview_study_plan(path, filename: str) -> list[dict]:
    """Build upload previews and audits for each programme and SPO in a PDF."""
    try:
        metadata, rows = _read_pdf(path, filename)
    except (PDFPasswordIncorrect, PDFSyntaxError, PdfminerException) as exc:
        raise ValueError(f"cannot read PDF: {exc}") from exc
    plans = metadata["plans"]
    mandatory = metadata["kind"] == "compulsory"
    return [
        _parse_rows(metadata, select_rows(rows, plans, plan, strict=False), plan, mandatory, strict=False)
        for plan in plans
    ]


PREREQUISITE_NOTE = re.compile(
    r"(?:Requirements for participation:|Zulassungsvoraussetzung:)\s*"
    r"((?:Practical work|Praktikum) .+?),\s*(?:cf\.|vgl\.)\s*SPO"
)


def _parse_rows(metadata, rows, plan: Plan, mandatory, *, strict):
    program, source_spo = plan.program, plan.spo
    shared_numbers = len(metadata["plans"]) > 1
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
        if plan.shares and status == "review":
            reason = f"exam numbers for SPO {source_spo} are unconfirmed; see the SPO {plan.shares} source rows"
        elif shared_numbers and row.source_numbers and not row.exam_number and status == "review":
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
        payload["program_name"] = PROGRAM_NAMES[program]
        payload["requires_spo_confirmation"] = plan.shares is not None
        payload["warnings"] = [
            text for target, text in metadata.get("warnings", []) if target in (None, (program, source_spo))
        ]
        payload["source_row_count"] = len(rows)
        payload["is_mandatory"] = mandatory
        payload["prerequisite_rows"] = [
            {**asdict(row), "reason": "BZV linked as a prerequisite"}
            for row in practice_rows if row in used_practices
        ]
    return payload
