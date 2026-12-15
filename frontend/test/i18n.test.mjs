import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const server = await createServer({ server: { middlewareMode: true, ws: false }, appType: "custom" });
after(() => server.close());
const { translate } = await server.ssrLoadModule("/src/features/language/language.ts");
const de = (message) => translate("de", message);

test("server import notes with file data are translated", () => {
  assert.equal(de("Source: Gesamt · WS 2026/27 · Draft (vorläufig)."), "Quelle: Gesamt · WS 2026/27 · Entwurf (vorläufig).");
  assert.equal(de("Source: Gesamt · SS 2026."), "Quelle: Gesamt · SS 2026.");
  assert.equal(de("IN SPO 2019 → IN SPO 2025. The 2025 exam number will be used."),
    "IN SPO 2019 → IN SPO 2025. Die Prüfungsnummer der SPO 2025 wird verwendet.");
  assert.equal(de("SE SPO 2024 is in the heading but not in the exam-number line; it uses the SPO 2022 exam numbers."),
    "SE SPO 2024 steht in der Überschrift, aber nicht in der Zeile mit den Prüfungsnummern. Es werden die Prüfungsnummern der SPO 2022 verwendet.");
});

test("nested parser messages are translated", () => {
  assert.equal(de("Exams, row 4: Missing value for code."), "Exams, Zeile 4: Wert für code fehlt.");
  assert.equal(de("Gesamt, row 12: Konstruktion"), "Gesamt, Zeile 12: Konstruktion");
});

test("every message stays English in English", () => {
  assert.equal(translate("en", "Source: Gesamt · SS 2026."), "Source: Gesamt · SS 2026.");
});

test("fixed server messages have a German entry", () => {
  for (const message of [
    "official exam number missing or placeholder", "portfolio or alternative assessment needs scope confirmation",
    "This source has exam titles but no official exam numbers. Room/format is shown as written. These rows are for reference and are not matched automatically to the scheduler.",
    "Invalid or expired code", "repeated pair", "internship report",
  ]) assert.notEqual(de(message), message, message);
});
