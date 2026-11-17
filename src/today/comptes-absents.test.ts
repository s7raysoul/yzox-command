import assert from "node:assert/strict";
import { test } from "node:test";
import { computeDayCounts, nombreOuAbsent } from "./plan";
import { pastilleDuJour } from "./nombres-du-matin";

// day_counts rend « lettres_a_relancer »: null quand la lecture de la liste a manqué (c1f3109) : un nombre absent, jamais un zéro.
// Faux client (deux lectures), aucune base.

function base(comptes: Record<string, unknown>) {
  return {
    rpc: async (nom: string) => {
      if (nom === "day_counts") return { data: comptes, error: null };
      if (nom === "tri_gestes_du_jour") return { data: [], error: null, count: 0 };
      throw new Error(`lecture inattendue : ${nom}`);
    },
  } as never;
}

test("lettres_a_relancer : null, absente ou illisible reste null (nombre absent) ; un vrai zéro reste zéro", () => {
  assert.equal(nombreOuAbsent(null), null);
  assert.equal(nombreOuAbsent(undefined), null);
  assert.equal(nombreOuAbsent("3"), null);
  assert.equal(nombreOuAbsent(-1), null);
  assert.equal(nombreOuAbsent(0), 0);
  assert.equal(nombreOuAbsent(4), 4);
});

test("les comptes du jour avec « lettres_a_relancer »: null, dans la portée et dans « toutes » : rien ne plante, les autres nombres et la pastille continuent", async () => {
  const portee = { drafts_letters_ready: 2, g_signe: 1, followups_to_validate: 3, lettres_a_relancer: null };
  const c = await computeDayCounts(base({ ...portee, toutes: { ...portee, drafts_letters_ready: 5 } }), new Date("2026-11-17T08:00:00Z"), "c1c1c1c1-0000-4000-8000-000000000001");
  assert.equal(c.lettres_a_relancer, null, "pas de zéro inventé");
  assert.equal(c.toutes?.lettres_a_relancer, null);
  assert.equal(c.drafts_letters_ready, 2);
  assert.equal(c.toutes?.drafts_letters_ready, 5);
  // Choses à faire (icône) : un signé, les lettres prêtes ; rien pour le sujet absent.
  assert.equal(c.gestures, 2);
  assert.equal(c.toValidate, 5, "« À valider » garde ses relances préparées (autre sujet)");
  assert.ok(Number.isFinite(pastilleDuJour(c, { nouveauxForts: 0, finProcheForts: 0, finProcheFortsDuJour: 0 })));
  // Lu : compté une fois dans les choses à faire.
  const lu = await computeDayCounts(base({ ...portee, lettres_a_relancer: 4 }), new Date("2026-11-17T08:00:00Z"));
  assert.equal(lu.lettres_a_relancer, 4);
  assert.equal(lu.gestures, 3);
  assert.equal(lu.toutes, null);
});
