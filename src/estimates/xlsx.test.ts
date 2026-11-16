import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import type { EstimatePosition } from "./positions";
import { buildEstimateXlsx } from "./xlsx";

// L'« Aide au chiffrage » (document interne) reste exactement la même au caractère près, avec ou sans les renseignements de
// lecture ajoutés aux postes pour remplir le bordereau (feuille, case du prix…). Postes inventés, marqués « [Essai] ».

const poste = (i: number, prix: number | null, extra: Partial<EstimatePosition> = {}): EstimatePosition => ({
  row: 10 + i,
  position: `281.${i}00`,
  designation: `[Essai] Poste ${i}`,
  context: "281 [Essai] Carrelage",
  quantity: 12 + i,
  unit: "m2",
  matched_item_id: prix === null ? null : `p${i}`,
  item_label: prix === null ? null : `[Essai] Article ${i}`,
  unit_price: prix,
  total: prix === null ? null : Math.round((12 + i) * prix * 100) / 100,
  confidence: prix === null ? null : i % 2 ? "haute" : "moyenne",
  note: prix === null ? "[Essai] Rien dans la bibliothèque" : null,
  ...extra,
});
const POSTES = [poste(1, 38.5), poste(2, null), poste(3, 92, { edited: true })];

/** Les parties du classeur sans les dates d'écriture (docProps : créé et modifié maintenant). */
async function parties(positions: EstimatePosition[]) {
  const buf = await buildEstimateXlsx({ projectTitle: "[Essai] Salle", companyName: "[Essai] Entreprise", fileName: "serie.xlsx", date: "2026-11-16T09:00:00.000Z", positions });
  const p = unzipSync(new Uint8Array(buf as unknown as ArrayBuffer));
  return Object.keys(p)
    .filter((n) => !n.startsWith("docProps/") && !n.endsWith("/"))
    .sort()
    .map((n) => `${n}\n${strFromU8(p[n])}`)
    .join("\n\n");
}

test("Aide au chiffrage : identique au caractère près, avec ou sans les renseignements de lecture des postes", async () => {
  const sans = await parties(POSTES);
  const avec = await parties(POSTES.map((p) => ({ ...p, feuille: "CFC 281", feuille_rang: 2, case_prix: `E${p.row}`, case_total: `F${p.row}`, etat_case_prix: "vide" as const, case_verrouillee: false })));
  assert.equal(avec, sans);
  assert.equal(createHash("sha256").update(sans).digest("hex"), EMPREINTE);
});

// Empreinte de l'Aide au chiffrage telle qu'elle sortait avant la lecture fidèle des bordereaux (src/estimates/xlsx.ts inchangé).
const EMPREINTE = "37be6ca4295202f55c555eeb9b1f4d55c796afd1404e0d7924ca0a952d94d0be";
