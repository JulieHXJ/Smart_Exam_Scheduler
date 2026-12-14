import { format, isValid, parseISO } from "date-fns";
import { parseTags, type ImportBatch, type ImportKind } from "./model";

export const IMPORT_LABELS: Record<ImportKind, string> = {
  exams: "Study Plans",
  mappings: "Exam Mappings",
  rooms: "Rooms",
  history: "Historical Schedules",
  registrations: "Exam Registrations",
};

export const IMPORT_COLUMNS: Record<ImportKind, string> = {
  exams: "code,title,program,spo,semester,requirement,format,duration,examiner,estimate,tags",
  mappings: "code,shared_code",
  rooms: "code,name,capacity,equipment,digital",
  history: "term,code,date,start,room",
  registrations: "code,students",
};

const ALIASES: Record<string, string[]> = {
  code: ["module_code", "exam_code", "pruefungsnummer", "prüfungsnummer", "modulnummer", "raumnummer", "raum_nr", "raum_code"],
  title: ["module_name", "exam_name", "modulname", "bezeichnung"],
  program: ["studiengang"],
  tags: ["labels", "label", "major", "majors", "studiengang_name"],
  examiner: ["prüfer", "pruefer", "dozent"],
  duration: ["dauer", "duration_minutes", "dauer_minuten"],
  format: ["exam_type", "prüfungsart", "pruefungsart"],
  requirement: ["pflicht_wahl", "mandatory_elective"],
  capacity: ["kapazität", "kapazitaet", "plätze", "plaetze", "sitzplätze", "sitzplaetze", "anzahl_plätze", "anzahl_plätze_prüfung", "prüfungskapazität"],
  name: ["raumname", "raumbezeichnung"],
  shared_code: ["shared_exam_code", "gemeinsame_prüfungsnummer", "gemeinsame_pruefungsnummer"],
  term: ["prüfungssemester", "pruefungssemester", "academic_term"],
  date: ["datum", "prüfungsdatum", "pruefungsdatum"],
  start: ["beginn", "uhrzeit", "startzeit"],
  room: ["raum", "prüfungsraum", "pruefungsraum"],
  equipment: ["ausstattung"],
  students: ["registrations", "count", "anmeldungen", "anzahl"],
};

function asText(value: string | number | boolean | Date | null) {
  return value instanceof Date ? format(value, "yyyy-MM-dd") : String(value ?? "").trim();
}

function normalizeHeading(value: string) {
  const name = value.toLowerCase().replace(/[\s-]+/g, "_");
  return Object.keys(ALIASES).find((key) => ALIASES[key].includes(name)) ?? name;
}

function parseNumber(value: string, name: string, minimum: number, maximum = 100000) {
  const count = Number(value);
  if (!value || !Number.isInteger(count) || count < minimum || count > maximum) {
    throw new Error(`Enter a valid whole number for ${name}.`);
  }
  return count;
}

export const REQUIRED_COLUMNS: Record<ImportKind, string[]> = {
  exams: ["code", "title", "program", "format"],
  mappings: ["code", "shared_code"],
  rooms: ["code", "capacity"],
  history: ["term", "code", "date", "start", "room"],
  registrations: ["code", "students"],
};

export type ImportSheet = { name: string; rows: string[][] };
export type ColumnMapping = Partial<Record<string, number>>;

export async function readImportFile(file: File): Promise<ImportSheet[]> {
  if (file.size > 5 * 1024 * 1024) throw new Error("Choose a file under 5 MB.");
  if (/\.csv$/i.test(file.name)) {
    const { default: Papa } = await import("papaparse");
    const result = Papa.parse<string[]>(await file.text(), { skipEmptyLines: "greedy" });
    const problem = result.errors.find((error) => error.code !== "UndetectableDelimiter");
    if (problem) throw new Error(problem.message);
    return [{ name: file.name, rows: result.data.map((row) => row.map(asText)) }];
  }
  if (/\.xls[xm]$/i.test(file.name)) {
    const { default: readWorkbook } = await import("read-excel-file/browser");
    const workbook = await readWorkbook(file);
    if (!workbook.length) throw new Error("The workbook has no worksheets.");
    return workbook.map(({ sheet, data }) => ({ name: sheet, rows: data.map((row) => row.map(asText)) }));
  }
  throw new Error("Choose a CSV, XLSX or XLSM spreadsheet.");
}

export function suggestColumns(head: string[], kind: ImportKind): ColumnMapping {
  const normalized = head.map(normalizeHeading);
  const accepted = IMPORT_COLUMNS[kind].split(",");
  return Object.fromEntries(accepted.flatMap((field) => {
    const names = field === "code" && kind === "rooms" ? ["code", "room"] : [field];
    const index = normalized.findIndex((heading) => names.includes(heading));
    return index >= 0 && normalized.indexOf(normalized[index]) === normalized.lastIndexOf(normalized[index])
      ? [[field, index]] : [];
  }));
}

export function suggestSource(sheets: ImportSheet[], kind: ImportKind) {
  for (let sheetIndex = 0; sheetIndex < sheets.length; sheetIndex++) {
    const topRows = sheets[sheetIndex].rows.slice(0, 25);
    const headerIndex = topRows.findIndex((row) => {
      const suggested = suggestColumns(row, kind);
      return REQUIRED_COLUMNS[kind].every((column) => suggested[column] !== undefined);
    });
    if (headerIndex >= 0) return { sheetIndex, headerIndex };
  }
  return { sheetIndex: 0, headerIndex: 0 };
}

export function parseImport(sheet: ImportSheet, kind: ImportKind, headerIndex: number, columns: ColumnMapping): ImportBatch {
  const body = sheet.rows.slice(headerIndex + 1);
  if (!sheet.rows[headerIndex] || !body.some((row) => row.some(Boolean))) {
    throw new Error("Choose a header row with data below it.");
  }
  const missing = REQUIRED_COLUMNS[kind].filter((column) => columns[column] === undefined);
  if (missing.length) throw new Error(`Match these required fields to spreadsheet columns: ${missing.join(", ")}.`);
  const selected = Object.values(columns).filter((column) => column !== undefined);
  if (new Set(selected).size !== selected.length) throw new Error("Assign each spreadsheet column to only one field.");

  const seen = new Set<string>();
  function readRows<T>(read: (cell: (name: string) => string) => T, key: (row: T) => string) {
    return body.flatMap((row, index) => {
      if (!row.some(Boolean)) return [];
      const cell = (name: string) => {
        const column = columns[name];
        return column === undefined ? "" : row[column] ?? "";
      };
      try {
        for (const name of REQUIRED_COLUMNS[kind]) {
          if (!cell(name)) throw new Error(`Missing value for ${name}.`);
        }
        const item = read(cell);
        const identity = key(item);
        if (seen.has(identity)) throw new Error("Another row has the same record key.");
        seen.add(identity);
        return [item];
      } catch (error) {
        throw new Error(`${sheet.name}, row ${headerIndex + index + 2}: ${error instanceof Error ? error.message : "Invalid entry."}`, { cause: error });
      }
    });
  }

  if (kind === "exams") {
    return { kind, rows: readRows((cell) => {
      const formatName = cell("format").toLowerCase();
      const examFormat = /digital|online|computer/.test(formatName) ? "digital" :
        /written|schriftlich|klausur/.test(formatName) ? "written" : "other";
      return {
        code: cell("code").toUpperCase(),
        title: cell("title"), program: cell("program"), spo: cell("spo"), semester: cell("semester"),
        requirement: cell("requirement"), format: examFormat,
        duration: cell("duration") ? parseNumber(cell("duration"), "duration", 1, 1440) : 0,
        examiner: cell("examiner"),
        estimate: cell("estimate") ? parseNumber(cell("estimate"), "estimate", 0) : undefined,
        tags: cell("tags") ? parseTags(cell("tags")) : undefined,
      } as const;
    }, (exam) => JSON.stringify([exam.code, exam.program, exam.spo])) };
  }
  if (kind === "mappings") return { kind, rows: readRows((cell) => ({
    code: cell("code").toUpperCase(), sharedCode: cell("shared_code").toUpperCase(),
  }), (mapping) => mapping.code) };
  if (kind === "rooms") return { kind, rows: readRows((cell) => ({
    code: cell("code").toUpperCase(), name: cell("name") || cell("code"), capacity: parseNumber(cell("capacity"), "capacity", 1),
    equipment: cell("equipment"), digital: /^(true|1|yes|ja|lab)$/i.test(cell("digital")),
  }), (room) => room.code) };
  if (kind === "history") return { kind, rows: readRows((cell) => {
    const sourceDate = cell("date");
    const germanDate = /^(\d{1,2})[.]([0-9]{1,2})[.]([0-9]{4})$/.exec(sourceDate);
    const date = germanDate ? `${germanDate[3]}-${germanDate[2].padStart(2, "0")}-${germanDate[1].padStart(2, "0")}` : sourceDate;
    let time = cell("start");
    if (time && Number(time) >= 0 && Number(time) < 1) {
      const minutes = Math.round(Number(time) * 1440);
      time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isValid(parseISO(date)) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      throw new Error("Use YYYY-MM-DD dates and HH:mm times.");
    }
    return { term: cell("term"), code: cell("code").toUpperCase(), date, start: time, room: cell("room").toUpperCase() };
  }, (entry) => JSON.stringify(Object.values(entry))) };
  return { kind, rows: readRows((cell) => ({
    code: cell("code").toUpperCase(), students: parseNumber(cell("students"), "students", 0),
  }), (registration) => registration.code) };
}
