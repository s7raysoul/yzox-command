import assert from "node:assert/strict";
import { test } from "node:test";
import type { Material } from "@/brand/material";
import { buildWall, companyLine, gapSentence, isWallGap, rowSentence, type WallGap, type WallRow, type WallWin } from "./wall";

const MS = "ms-charpente";
const materials = new Map<string, Material>([[MS, "bois"]]);

// Gains de la base locale au 1er novembre 2026 (won_wall(2026), vérifié) : octobre, MS 2026-001 (noté) et 2026-003 (signé) ;
// novembre, MS 2026-002 (signé).
const WINS: WallWin[] = [
  { month: 11, kind: "devis", id: "q-002", companyId: MS, amount: 18980.25, signed: true, wonAt: "2026-11-01T00:15:01Z", title: "Réfection de la couverture" },
  { month: 10, kind: "devis", id: "q-003", companyId: MS, amount: 15910.84, signed: true, wonAt: "2026-10-30T09:00:00Z", title: "Toiture de la grange" },
  { month: 10, kind: "devis", id: "q-001", companyId: MS, amount: 210232.98, signed: false, wonAt: "2026-10-28T14:00:00Z", title: "Surélévation" },
];

test("mur du 1er novembre 2026 : novembre, octobre, puis un bloc vide « janv. à sept. »", () => {
  const wall = buildWall(WINS, { currentMonth: 11, materials });
  assert.equal(wall.length, 3);
  const [november, october, gap] = wall as [WallRow, WallRow, WallGap];
  assert.equal(november.label, "nov.");
  assert.equal(october.label, "oct.");
  assert.ok(isWallGap(gap));
  assert.deepEqual(gap.months, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(gap.label, "janv. à sept.");
  assert.equal(gapSentence(gap), "De janvier à septembre : aucun chantier gagné.");

  assert.equal(october.ratio, 1);
  assert.ok(Math.abs(november.ratio - 0.0839) < 0.0001, String(november.ratio));
  assert.ok(Math.abs(october.total - 226143.82) < 1e-6);
  assert.equal(rowSentence(october), "Octobre : 2 chantiers, CHF 226'144 HT.");
  assert.equal(rowSentence(november), "Novembre : 1 chantier, CHF 18'980 HT.");
});

test("pierres dans l'ordre du gain, signées ou notées, matière de l'entreprise, largeur rapportée au mois le plus lourd", () => {
  const [, october] = buildWall(WINS, { currentMonth: 11, materials }) as WallRow[];
  assert.deepEqual(
    october.stones.map((stone) => [stone.key, stone.signed, stone.material]),
    [
      ["devis:q-001", false, "bois"],
      ["devis:q-003", true, "bois"],
    ],
  );
  const sum = october.stones.reduce((total, stone) => total + stone.ratio, 0);
  assert.ok(Math.abs(sum - october.ratio) < 1e-9);
  // Entreprise sans matière connue : générique.
  const [row] = buildWall([{ ...WINS[0], companyId: "inconnue" }], { currentMonth: 11, materials }) as WallRow[];
  assert.equal(row.stones[0].material, "generique");
});

test("un mois vide entre deux mois pleins : un bloc d'un mois", () => {
  const wins: WallWin[] = [
    { month: 7, kind: "envoi", id: "e-1", companyId: MS, amount: 5000, signed: false, wonAt: "2026-07-03T08:00:00Z", title: "Juillet" },
    { month: 5, kind: "devis", id: "q-1", companyId: MS, amount: 2000, signed: true, wonAt: "2026-05-10T08:00:00Z", title: "Mai" },
  ];
  const wall = buildWall(wins, { currentMonth: 7, materials });
  assert.deepEqual(
    wall.map((item) => (isWallGap(item) ? `vide ${item.label}` : item.label)),
    ["juil.", "vide juin", "mai", "vide janv. à avr."],
  );
  const june = wall[1] as WallGap;
  assert.deepEqual(june.months, [6]);
  assert.equal(gapSentence(june), "Juin : aucun chantier gagné.");
  assert.equal(gapSentence(wall[3] as WallGap), "De janvier à avril : aucun chantier gagné.");
  assert.equal(gapSentence({ months: [8, 9], label: "août à sept." }), "D'août à septembre : aucun chantier gagné.");
});

test("mois en cours sans gain, janvier, gains hors période ignorés", () => {
  const wall = buildWall(WINS, { currentMonth: 12, materials });
  assert.ok(isWallGap(wall[0]));
  assert.equal((wall[0] as WallGap).label, "déc.");
  assert.deepEqual(buildWall([], { currentMonth: 1, materials }), [{ months: [1], label: "janv." }]);
  // Un gain d'un mois futur ne compte pas.
  assert.deepEqual(
    buildWall(WINS, { currentMonth: 10, materials }).map((item) => (isWallGap(item) ? item.label : item.total)),
    [226143.82, "janv. à sept."],
  );
});

test("ligne d'une entreprise", () => {
  assert.equal(companyLine(2, 226143.82), "2 chantiers, CHF 226'144 HT");
  assert.equal(companyLine(1, 18980.25), "1 chantier, CHF 18'980 HT");
  assert.equal(companyLine(0, 0), "Rien encore cette année");
});
