import assert from "node:assert/strict";
import { test } from "node:test";
import { ENVOI_EN_COURS } from "@/offers/texte-envoi";
import { lireEnvoisEnSuspens } from "./envois-suspens";

type Ligne = Record<string, unknown>;
const MAINTENANT = Date.parse("2026-11-15T10:00:00.000Z");

/** Faux client : offer_drafts en mémoire ; compte les lectures et la taille de chaque liste d'identifiants. */
function fauxClient(lignes: Ligne[], erreur = false) {
  const lectures: number[] = [];
  const client = {
    from() {
      const filtres: ((l: Ligne) => boolean)[] = [];
      const b = {
        select: () => b,
        in: (c: string, v: unknown[]) => (lectures.push(v.length), filtres.push((l) => v.includes(l[c])), b),
        eq: (c: string, v: unknown) => (filtres.push((l) => l[c] === v), b),
        then(resoudre: (r: unknown) => unknown) {
          if (erreur) return Promise.resolve({ data: null, error: { code: "XX000", message: "panne" } }).then(resoudre);
          return Promise.resolve({ data: lignes.filter((l) => filtres.every((f) => f(l))), error: null }).then(resoudre);
        },
      };
      return b;
    },
  };
  return { client: client as never, lectures };
}

const offre = (project_id: string, company_id: string, sent_at: string): Ligne => ({ project_id, company_id, status: "envoye", send_error: ENVOI_EN_COURS, sent_at });

test("envois en suspens : l'entreprise montrée seulement, en cours puis non confirmé, par tranches de 100 (B10)", async () => {
  const ids = Array.from({ length: 250 }, (_, i) => `p${i}`);
  const lignes = [offre("p1", "c1", "2026-11-15T09:59:00.000Z"), offre("p2", "c2", "2026-11-15T09:00:00.000Z"), offre("p249", "c1", "2026-11-15T09:00:00.000Z")];
  const toutes = fauxClient(lignes);
  assert.deepEqual((await lireEnvoisEnSuspens(toutes.client, ids, null, MAINTENANT)).parChantier, { p1: "en_cours", p2: "non_confirme", p249: "non_confirme" });
  assert.deepEqual(toutes.lectures, [100, 100, 50], "jamais plus de 100 identifiants dans une adresse");
  const c1 = fauxClient(lignes);
  const lu = await lireEnvoisEnSuspens(c1.client, ids, "c1", MAINTENANT);
  assert.deepEqual(lu.parChantier, { p1: "en_cours", p249: "non_confirme" }, "dans Contacté, l'offre d'une autre entreprise ne s'affiche pas");
  assert.deepEqual(lu.parEntreprise, { "p1:c1": "en_cours", "p2:c2": "non_confirme", "p249:c1": "non_confirme" }, "« Changer » les connaît toutes");
});

test("envois en suspens : une erreur de lecture est journalisée, la liste se montre sans avertissement", async () => {
  const erreurs: unknown[] = [];
  const original = console.error;
  console.error = (...a: unknown[]) => void erreurs.push(a);
  try {
    assert.deepEqual(await lireEnvoisEnSuspens(fauxClient([], true).client, ["p1"], null, MAINTENANT), { parChantier: {}, parEntreprise: {} });
  } finally {
    console.error = original;
  }
  assert.equal(erreurs.length, 1);
});
