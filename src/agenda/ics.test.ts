import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgendaEvent } from "./events";
import { buildIcs, foldLine } from "./ics";

const NOW = new Date("2026-11-06T20:00:00Z");
const APP = "https://command.example";

const EVENT: AgendaEvent = {
  uid: "offre-1@yzox-command",
  type: "delai_offre",
  date: "2026-11-20",
  start: "2026-11-20T10:00:00.000Z",
  title: "Délai d'offre — Collège de la Planta",
  mandatory: false,
  projectId: "1",
  href: "/projets/1",
  companyIds: ["ms"],
};

/** Lignes du flux, pliages défaits (RFC 5545 : une ligne de suite commence par une espace). */
function unfolded(ics: string) {
  return ics.replace(/\r\n /g, "").split("\r\n");
}

test("ics : sans nom, le calendrier de toutes les entreprises garde le nom de v3.4", () => {
  const ics = buildIcs([EVENT], { now: NOW, appUrl: APP });
  assert.ok(unfolded(ics).includes("X-WR-CALNAME:Yzox Command"));
});

test("ics : le lien d'une entreprise ajoute son nom court, la virgule échappée", () => {
  const ics = buildIcs([EVENT], { now: NOW, appUrl: APP, nom: "MS Charpente" });
  const lines = unfolded(ics);
  assert.ok(lines.includes("X-WR-CALNAME:Yzox Command\\, MS Charpente"));
  assert.equal(lines.filter((l) => l.startsWith("X-WR-CALNAME:")).length, 1, "un seul nom de calendrier");
  // Le reste du flux ne change pas : mêmes événements, même UID.
  assert.deepEqual(
    lines.filter((l) => !l.startsWith("X-WR-CALNAME:")),
    unfolded(buildIcs([EVENT], { now: NOW, appUrl: APP })).filter((l) => !l.startsWith("X-WR-CALNAME:")),
  );
});

test("ics : un nom de plus de 75 octets est plié sans couper un caractère", () => {
  const nom = "APS Concept Carrelage, Faïences et Mosaïques de la Côte et du Gros-de-Vaud";
  const ics = buildIcs([], { now: NOW, appUrl: APP, nom });
  const expected = `X-WR-CALNAME:Yzox Command\\, ${nom.replace(/,/g, "\\,")}`;
  assert.ok(Buffer.byteLength(expected, "utf8") > 75);
  // La ligne écrite est celle de foldLine : chaque morceau tient en 75 octets, suite comprise.
  assert.ok(ics.includes(foldLine(expected)));
  for (const part of foldLine(expected).split("\r\n")) assert.ok(Buffer.byteLength(part, "utf8") <= 75);
  assert.ok(unfolded(ics).includes(expected));
});
