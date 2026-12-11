import json
from pathlib import Path
from typing import Literal
from xml.etree.ElementTree import ParseError

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, TypeAdapter
from openpyxl.utils.exceptions import InvalidFileException

from app.auth.core import require_admin
from app.imports.study_plan_pdf import normalized, preview_study_plan, review_component
from app.imports.spreadsheets import preview_workbook, workbook_buffer

router = APIRouter(prefix="/imports", dependencies=[Depends(require_admin)])


class CatalogExam(BaseModel):
    code: str
    program: str
    spo: str
    title: str


mapping_catalog = TypeAdapter(list[CatalogExam])


@router.post("/{kind}/preview")
def preview(
    kind: Literal["exams", "rooms", "mappings", "registrations", "history"],
    file: UploadFile = File(...),
    cycle_term: str = Form(""),
    allow_historical: bool = Form(False),
    aliases: str = Form("{}"),
    catalog: str = Form("[]"),
):
    filename = file.filename or ""
    extension = Path(filename).suffix.lower()
    if (kind != "exams" or extension != ".pdf") and extension not in {".xlsx", ".xlsm"}:
        raise HTTPException(422, "Choose an Excel workbook (.xlsx or .xlsm).")
    try:
        if kind == "exams":
            if extension != ".pdf":
                raise ValueError("Choose a Study Plan PDF.")
            documents = preview_study_plan(workbook_buffer(file.file), filename)
            rows, notes, review, review_rows = [], [], [], []
            audit = {"ready": [], "review": review, "excluded": [], "prerequisites": []}
            for document in documents:
                program, spo = document["program_code"], document["spo_version"]
                prefix = f"{program} SPO {spo}"
                tags = [document["program_name"]]
                counts = (
                    len(document["exams"]), len(document["review"]),
                    len(document["excluded"]), len(document["prerequisite_rows"]),
                )
                notes.append(
                    f"{prefix}: {document['source_row_count']} source rows · {counts[0]} ready · "
                    f"{counts[1]} review · {counts[2]} excluded · {counts[3]} BZV rows."
                )
                notes.extend(warning for warning in document["warnings"] if warning not in notes)
                for status, items in (("ready", document["exams"]), ("review", document["review"]),
                                      ("excluded", document["excluded"]), ("prerequisites", document["prerequisite_rows"])):
                    for item in items:
                        code = item.get("exam_number") or item.get("source_numbers") or "no exam number"
                        detail = item.get("reason") or f"{item['duration_minutes']} min, {item['exam_type']}"
                        description = " ".join(item.get("description", "").split())
                        audit[status].append(
                            f"{prefix}, p. {item['page']} · {code} · {' '.join(item['title'].split())} · "
                            f"{detail}" + (f" · {description}" if description else "")
                        )
                if document["requires_spo_confirmation"]:
                    continue
                for item in document["review"]:
                    code = item["exam_number"]
                    suggested_format, suggested_duration = review_component(item["description"])
                    if item["reason"].startswith("BZV") or "prerequisite" in item["reason"] or "BZV" in item["reason"]:
                        continue
                    if not (code.isascii() and code.isdecimal()) and suggested_format is None:
                        continue
                    review_rows.append({
                        "id": f"review-{len(review_rows) + 1}",
                        "code": code if code.isascii() and code.isdecimal() else "",
                        "sourceCode": code or item.get("source_numbers", ""),
                        "title": normalized(item["title"]), "program": program, "spo": spo, "tags": tags,
                        "semester": str(item["semester"] or ""),
                        "requirement": "Mandatory" if document["is_mandatory"] else "Elective",
                        "examiner": normalized(item["first_examiner"]),
                        "secondExaminer": normalized(item["second_examiner"]),
                        "page": item["page"], "reason": item["reason"], "description": item["description"],
                        "note": item["note"], "suggestedFormat": suggested_format, "suggestedDuration": suggested_duration,
                    })
                for exam in document["exams"]:
                    rows.append({
                        "code": exam["exam_number"], "title": exam["title"], "program": program, "spo": spo, "tags": tags,
                        "semester": str(exam["recommended_semester"] or ""),
                        "requirement": "Mandatory" if exam["is_mandatory"] else "Elective",
                        "format": exam["exam_type"], "duration": exam["duration_minutes"],
                        "examiner": exam["first_examiner"], "secondExaminer": exam["second_examiner"], "page": exam["page"],
                    })
            return {"kind": "exams", "rows": rows, "reviewRows": review_rows, "notes": notes, "review": review, "audit": audit}
        mappings = json.loads(aliases)
        if not isinstance(mappings, dict) or any(not isinstance(value, str) for value in mappings.values()):
            raise ValueError("Invalid exam mappings.")
        exams = mapping_catalog.validate_json(catalog) if kind == "mappings" else ()
        return preview_workbook(
            kind, workbook_buffer(file.file), filename, cycle_term, mappings, exams,
            allow_historical=allow_historical,
        )
    except (ValueError, IndexError, ParseError, InvalidFileException) as error:
        raise HTTPException(422, str(error) or "The workbook could not be read.") from error
