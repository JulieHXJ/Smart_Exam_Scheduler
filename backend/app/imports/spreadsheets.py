"""Read the supported institutional mapping and registration workbooks."""

import re
from collections import defaultdict
from datetime import datetime, date, time
from io import BytesIO
from itertools import combinations
from unicodedata import normalize
from zipfile import BadZipFile, ZipFile

from openpyxl import load_workbook

MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_EXPANDED_BYTES = 64 * 1024 * 1024
HEADER_SCAN_ROWS = 30
EXAM_CODE = re.compile(r"[0-9]+")


def _cell(value):
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


def _heading(value):
    return " ".join(_cell(value).casefold().split())


def _matching_sheets(workbook, find_header):
    for sheet in workbook:
        rows = sheet.values
        for number, row in enumerate(rows, start=1):
            header = find_header(row)
            if header is not None:
                yield sheet.title, header, enumerate(rows, start=number + 1)
                break
            if number == HEADER_SCAN_ROWS:
                break


def _mapping_header(row):
    names = [_heading(cell) for cell in row]
    old_numbers = [index for index, name in enumerate(names) if re.fullmatch(r"prf\s*nr\.?\s+alt", name)]
    new_numbers = [index for index, name in enumerate(names) if re.fullmatch(r"prf\s*nr\.?\s+neu", name)]
    old_years = [match[1] for name in names if (match := re.search(r"\balte(?:r|n)? spo (\d{4})\b", name))]
    new_years = [match[1] for name in names if (match := re.search(r"\bneue(?:r|n)? spo (\d{4})\b", name))]
    if all(len(values) == 1 for values in (old_numbers, new_numbers, old_years, new_years)):
        return old_numbers[0], new_numbers[0], int(old_years[0]), int(new_years[0]), "-", "-"

    # IN and TI/KIR use paired title/semester/number blocks without number labels.
    if len(names) < 7 or names[1] != "semester" or names[2] or names[5] or names[6] != "prüfer":
        return None
    newer, older = (re.fullmatch(r"(?:(\w+)\s+)?spo\s*(\d{4})", names[index]) for index in (0, 3))
    if newer and older:
        return 5, 2, int(older[2]), int(newer[2]), older[1] or "-", newer[1] or "-"


def _title_key(title):
    title = normalize("NFC", title).casefold()
    return " ".join(re.sub(r"[-‐‑–]", " ", title).split())


def _mapping_preview(workbook, catalog):
    versions = set()
    mappings = {}
    review, ready, excluded = [], [], []
    duplicates = identical = located = without_pair = 0
    lookup = defaultdict(set)
    for exam in catalog:
        if EXAM_CODE.fullmatch(exam.code):
            lookup[(exam.program.strip().upper(), exam.spo.strip(), _title_key(exam.title))].add(exam.code)

    for sheet, header, rows in _matching_sheets(workbook, _mapping_header):
        old_column, new_column, old_year, new_year, old_program, new_program = header
        if old_year >= new_year:
            raise ValueError(f"{sheet}: the old SPO must precede the new SPO.")
        if "-" in (old_program, new_program):
            heading = next(workbook[sheet].values, ())
            program = next((m[1] for value in heading if (m := re.match(r"^Studiengang\s*:?\s+(\w+)\b", _cell(value), re.I))), "")
            old_program = program if old_program == "-" else old_program
            new_program = program if new_program == "-" else new_program
        old_program, new_program = old_program.upper(), new_program.upper()
        versions.add((old_year, new_year, old_program, new_program))
        for number, row in rows:
            old_code, new_code = (_cell(row[index]) for index in (old_column, new_column))
            if not any(_cell(value) for value in row):
                continue
            old_title, new_title = _cell(row[3]), _cell(row[0])
            position = f"{sheet}, row {number}"
            pair_label = f"{old_title or '—'} → {new_title or '—'}"
            used_catalog = False
            if (old_program and new_program and old_title not in {"", "-", "—"}
                    and new_title not in {"", "-", "—"}):
                if not old_code:
                    candidates = lookup[old_program, str(old_year), _title_key(old_title)]
                    if len(candidates) == 1:
                        old_code = next(iter(candidates))
                        used_catalog = True
                if not new_code:
                    candidates = lookup[new_program, str(new_year), _title_key(new_title)]
                    if len(candidates) == 1:
                        new_code = next(iter(candidates))
                        used_catalog = True
            if not EXAM_CODE.fullmatch(old_code) or not EXAM_CODE.fullmatch(new_code):
                if old_title not in {"", "-", "—"} and new_title not in {"", "-", "—"}:
                    missing = " / ".join(
                        f"{program + ' ' if program else ''}SPO {year}: {title}"
                        for code, program, year, title in (
                            (old_code, old_program, old_year, old_title), (new_code, new_program, new_year, new_title)
                        )
                        if not EXAM_CODE.fullmatch(code)
                    )
                    review.append(f"{position}: no unique exam number for {missing}.")
                else:
                    without_pair += 1
                    excluded.append(f"{position} · {pair_label} · no counterpart or section heading")
                continue
            if old_code == new_code:
                identical += 1
                excluded.append(f"{position} · {pair_label} · already uses {old_code}")
                continue
            if old_code in mappings:
                if mappings[old_code]["sharedCode"] != new_code:
                    raise ValueError(f"{sheet}, row {number}: exam {old_code} has conflicting new exam numbers.")
                duplicates += 1
                excluded.append(f"{position} · {pair_label} · duplicate of {old_code} → {new_code}")
                continue
            mapping = {"code": old_code, "sharedCode": new_code,
                       "sourceSpo": str(old_year), "targetSpo": str(new_year)}
            if old_program:
                mapping["sourceProgram"] = old_program
            if new_program:
                mapping["targetProgram"] = new_program
            if old_title not in {"", "-", "—"}:
                mapping["sourceTitle"] = old_title
            if new_title not in {"", "-", "—"}:
                mapping["targetTitle"] = new_title
            if used_catalog:
                mapping["source"] = "Exam List"
                located += 1
            mappings[old_code] = mapping
            ready.append(f"{position} · {old_code} → {new_code} · {pair_label}"
                         + (" · numbers from Exam List" if used_catalog else " · numbers from workbook"))
    if not versions:
        raise ValueError("No school mapping table found. Expected paired SPO columns and an exam-number layout.")
    years = {(old, new) for old, new, _, _ in versions}
    old_programs = {old for _, _, old, _ in versions if old}
    new_programs = {new for _, _, _, new in versions if new}
    if len(years) != 1 or len(old_programs) > 1 or len(new_programs) > 1:
        raise ValueError("The workbook contains several different SPO pairs. Use the file for one SPO pair.")
    old_year, new_year = years.pop()
    old_program, new_program = next(iter(old_programs), ""), next(iter(new_programs), "")
    for mapping in mappings.values():
        if old_program:
            mapping.setdefault("sourceProgram", old_program)
        if new_program:
            mapping.setdefault("targetProgram", new_program)
    old_label = f"{old_program} SPO {old_year}".strip()
    new_label = f"{new_program} SPO {new_year}".strip()
    notes = [
        f"{old_label} → {new_label}. The {new_year} exam number will be used.",
        f"{len(mappings)} resolved · {len(review)} pairs to review · {without_pair} rows without a counterpart · "
        f"{duplicates} repeated pairs · {identical} already use the same code.",
    ]
    if located:
        notes.append(f"{located} pairs use exact programme, SPO and title matches from Exam List. Check these before applying.")
    return {"kind": "mappings", "rows": list(mappings.values()), "notes": notes, "review": review,
            "audit": {"ready": ready, "review": review, "excluded": excluded}}


def _registration_header(row):
    names = [_heading(cell) for cell in row]
    if "pnr" not in names or not {"matrikelnummer", "mtknr"}.intersection(names):
        return None
    student = next(index for index, name in enumerate(names) if name in {"matrikelnummer", "mtknr"})
    return names.index("pnr"), student, names.index("psem") if "psem" in names else None


def _term_label(text):
    match = re.search(r"\b(ws|ss|wintersemester|sommersemester)[\s_-]*(20\d{2})\b", text, re.I)
    if match:
        term = "WS" if match[1].casefold() in {"ws", "wintersemester"} else "SS"
        return f"{term} {match[2]}"


def _registration_preview(workbook, filename, cycle_term, mappings):
    counts = defaultdict(set)
    exams_by_student = defaultdict(set)
    terms = set()
    sheets = 0
    skipped = duplicates = 0
    for _, (exam_column, student_column, term_column), rows in _matching_sheets(workbook, _registration_header):
        sheets += 1
        for _, row in rows:
            code, student = (_cell(row[index]) for index in (exam_column, student_column))
            if not any(_cell(value) for value in row):
                continue
            if not EXAM_CODE.fullmatch(code) or not student or student in {"-", "—"}:
                skipped += 1
                continue
            if term_column is not None and (term := _cell(row[term_column])):
                terms.add(term)
            exams_by_student[student].add(code)
            target = mappings.get(code, code)
            if student in counts[target]:
                duplicates += 1
            counts[target].add(student)
    if not sheets:
        raise ValueError("No school registration table found. Expected the pnr and Matrikelnummer headers.")
    if len(terms) > 1:
        raise ValueError("The workbook contains several examination semesters. Export one semester at a time.")
    if not counts:
        raise ValueError("No rows contain both an exam number and a student identifier.")
    detected_term = _term_label(next(iter(terms), "")) or _term_label(filename)
    if detected_term and cycle_term and detected_term != cycle_term:
        raise ValueError(f"The file is for {detected_term}, but this planning cycle is {cycle_term}. Open the matching cycle first.")
    conflict_pairs = set()
    for exam_codes in exams_by_student.values():
        for pair in combinations(sorted(exam_codes), 2):
            conflict_pairs.add(pair)
            if len(conflict_pairs) > 100_000:
                raise ValueError("Too many overlapping registration pairs. Check whether the export uses a unique identifier for each student.")
    return {
        "kind": "registrations",
        "conflictPairs": sorted(conflict_pairs),
        "rows": [{"code": code, "students": len(students)} for code, students in sorted(counts.items())],
        "notes": [
            f"{duplicates} duplicate registrations removed; {skipped} incomplete rows skipped.",
            f"Source semester: {detected_term}." if detected_term else "No readable semester label found. Verify that this file belongs to the selected cycle.",
            "Counts and conflict pairs include all valid rows supplied. Use active registrations and consistent student identifiers.",
        ],
    }


def _room_header(row):
    names = [_heading(value) for value in row]
    fields = ("raum", "prüfungsplätze", "raumtyp")
    if all(field in names for field in fields):
        return tuple(names.index(field) for field in fields)


def _rooms_preview(workbook):
    rooms = {}
    skipped = []
    for sheet, (code_column, capacity_column, type_column), rows in _matching_sheets(workbook, _room_header):
        for number, row in rows:
            name, capacity, room_type = (_cell(row[index]) for index in (code_column, capacity_column, type_column))
            if not any((name, capacity, room_type)):
                continue
            if not name or not capacity.isdecimal() or int(capacity) <= 0 or "klassifizieren" in room_type.casefold():
                skipped.append(f"{sheet} row {number}: {name or 'unnamed room'}")
                continue
            code = name.upper()
            room = {"code": code, "name": name, "capacity": int(capacity),
                    "equipment": room_type, "digital": "labor" in room_type.casefold()}
            if code in rooms and rooms[code] != room:
                raise ValueError(f"{sheet} row {number}: conflicting entries for room {code}.")
            rooms[code] = room
    if not rooms:
        raise ValueError("No schedulable rooms found. Expected Raum, Prüfungsplätze and Raumtyp.")
    notes = [f"Needs review before scheduling: {', '.join(skipped)}."] if skipped else []
    if "Raumsperren_extern" in workbook.sheetnames:
        rows = iter(workbook["Raumsperren_extern"].values)
        header = next(rows, ())
        if [_heading(value) for value in header[:5]] == ["raum", "datum", "von", "bis", "art"]:
            closures = [f"{_cell(room)} · {_cell(date)} · {_cell(start)}–{_cell(end)}"
                        for room, date, start, end, *_ in rows if all((room, date, start, end))]
            if closures:
                notes.append("Dated closures for Planning: " + "; ".join(closures)
                             + ". The room import saves the room directory only.")
    return {"kind": "rooms", "rows": list(rooms.values()), "notes": notes}


def _history_header(row):
    names = [_heading(value) for value in row]
    fields = ("datum", "uhrzeit", "studiengruppe", "prüfung", "prf.form / raum")
    if all(field in names for field in fields):
        return tuple(names.index(field) for field in fields)


def _history_date(value):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        for pattern in ("%d.%m.%Y", "%Y-%m-%d"):
            try:
                return datetime.strptime(value.strip(), pattern).date()
            except ValueError:
                continue
    return None


def _history_time(value):
    if isinstance(value, time):
        return value.strftime("%H:%M")
    if isinstance(value, str) and re.fullmatch(r"(?:[01]?\d|2[0-3]):[0-5]\d", value.strip()):
        return value.strip().zfill(5)
    return ""


def _history_preview(workbook):
    missing_table = "No faculty schedule table found. Expected the Gesamt worksheet with Datum, Uhrzeit and Prüfung."
    if "Gesamt" not in workbook.sheetnames:
        raise ValueError(missing_table)
    sheet = workbook["Gesamt"]
    values = iter(sheet.values)
    term = None
    draft = False
    for header_number, row in enumerate(values, start=1):
        for cell in row:
            value = _cell(cell)
            if (match := re.search(r"\bPrüfungsplan\s+(WS|SS)\s*(20\d{2})(?:/(?:20)?\d{2})?\b", value, re.I)):
                term = (match[1].upper(), int(match[2]))
            if "vorläufig" in value.casefold():
                draft = True
        columns = _history_header(row)
        if columns is not None:
            break
        if header_number == HEADER_SCAN_ROWS:
            raise ValueError(missing_table)
    else:
        raise ValueError(missing_table)
    if term is None:
        raise ValueError("Gesamt has no semester in the Prüfungsplan title.")
    season, year = term
    label = f"WS {year}/{(year + 1) % 100:02d}" if season == "WS" else f"SS {year}"
    date_start = date(year, 10 if season == "WS" else 4, 1)
    date_end = date(year + 1, 4, 1) if season == "WS" else date(year, 10, 1)
    schedule, review = [], []
    for number, row in enumerate(values, start=header_number + 1):
        exam_day, exam_time, group, title, room = (row[index] for index in columns)
        if not _cell(title):
            continue
        day, start = _history_date(exam_day), _history_time(exam_time)
        if not day or not start:
            review.append(f"Gesamt, row {number}: {_cell(title)} · missing a valid date or start time")
            continue
        if not date_start <= day < date_end:
            review.append(f"Gesamt, row {number}: {_cell(title)} · {day.isoformat()} is outside {label}")
        schedule.append({
            "term": label, "code": "", "title": _cell(title), "group": _cell(group),
            "date": day.isoformat(), "start": start, "room": _cell(room),
            "sourceStatus": "Draft" if draft else "",
        })
    if not schedule:
        raise ValueError("No dated exam rows found in Gesamt.")
    return {
        "kind": "history", "rows": schedule, "review": review,
        "notes": [
            f"Source: Gesamt · {label}" + (" · Draft (vorläufig)." if draft else "."),
            "This source has exam titles but no official exam numbers. Room/format is shown as written. "
            "These rows are for reference and are not matched automatically to the scheduler.",
        ],
    }


def preview_workbook(kind, stream, filename, cycle_term, mappings, catalog=()):
    try:
        with ZipFile(stream) as archive:
            if sum(entry.file_size for entry in archive.infolist()) > MAX_EXPANDED_BYTES:
                raise ValueError("This workbook is too large after decompression.")
        stream.seek(0)
        workbook = load_workbook(stream, read_only=True, data_only=True)
    except (BadZipFile, KeyError, OSError) as error:
        raise ValueError("The file could not be read as an Excel workbook.") from error
    try:
        if kind == "mappings":
            return _mapping_preview(workbook, catalog)
        if kind == "rooms":
            return _rooms_preview(workbook)
        if kind == "history":
            return _history_preview(workbook)
        return _registration_preview(workbook, filename, cycle_term, mappings)
    finally:
        workbook.close()


def workbook_buffer(file):
    contents = file.read(MAX_FILE_BYTES + 1)
    if len(contents) > MAX_FILE_BYTES:
        raise ValueError("Choose a file no larger than 5 MB.")
    return BytesIO(contents)
