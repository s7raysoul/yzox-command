import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { ouvrirBaseSimulee, URL_SIMULEE, type BaseSimulee } from "@/test/base-simulee";
import type { lireLaCoucheVd } from "@/collectors/vd-wms";
import { refreshVaudDecisions } from "./camac";

// Suivi des décisions de permis vaudois quand l'adresse habituelle de la couche est en panne : il passe par le service de
// carte (src/collectors/vd-wms.ts), un objet par n° CAMAC, et les tranches suivantes y vont tout droit. Base simulée en mémoire.

let base: BaseSimulee;
afterEach(() => base?.fermer());

function admin() {
  return createClient<Database>(URL_SIMULEE, "cle-simulee", { auth: { persistSession: false } });
}

test("décisions : adresse habituelle en panne → service de carte, la décision tombée est écrite, la suite va droit au secours", async () => {
  // 150 projets suivis : deux tranches de 100 et 50.
  const projets = Array.from({ length: 150 }, (_, i) => ({ id: `p${i}`, source_ref: String(250000 + i), decision: null, decision_checked_at: null }));
  base = ouvrirBaseSimulee({
    offer_drafts: projets.map((p) => ({ project_id: p.id, status: "envoye", "projects.source": "vd_camac" })),
    project_company_triage: [],
    projects: projets,
  });
  const lectures: { where: string; essayerRest: boolean | undefined; max: number }[] = [];
  const lire = (async (where: string, _champs: readonly string[], options: { max: number; essayerRest?: boolean }) => {
    lectures.push({ where, essayerRest: options.essayerRest, max: options.max });
    const decision = where.includes("250000") ? { DECISION_COMMUNALE: "Accordé", DATE_DECISION: "01.12.2026 18:00:04", ETAT: "Permis délivré" } : { DECISION_COMMUNALE: null, DATE_DECISION: null, ETAT: "Enquête publique en cours" };
    return { features: [{ attributes: { NO_CAMAC: where.includes("250000") ? 250000 : 250100, ...decision } }], chemin: "wms", panne: "HTTP 404 sur www.ogc.vd.ch" };
  }) as unknown as typeof lireLaCoucheVd;

  const resultat = await refreshVaudDecisions(admin(), Date.now() + 60_000, lire);
  assert.equal(resultat.checked, 150);
  assert.equal(resultat.granted, 1);
  assert.equal(resultat.error, undefined);
  assert.match(resultat.secours ?? "", /service de carte/);
  assert.equal(lectures.length, 2);
  assert.deepEqual(lectures.map((l) => l.essayerRest), [true, false], "la 2e tranche ne réessaie pas l'adresse en panne");
  assert.ok(lectures[0].where.startsWith("NO_CAMAC IN (250000,250001,"));
  assert.equal(lectures[0].max, 201);
  const ecrite = base.ecritures.find((e) => e.startsWith("PATCH projects") && e.includes('"decision":"Accordé"'));
  assert.ok(ecrite, base.ecritures.slice(0, 3).join("\n"));
  assert.match(ecrite, /"decision_on":"2026-12-01"/);
});

test("décisions : les deux chemins en panne → l'erreur est gardée, rien ne casse", async () => {
  base = ouvrirBaseSimulee({
    offer_drafts: [{ project_id: "p1", status: "envoye", "projects.source": "vd_camac" }],
    project_company_triage: [],
    projects: [{ id: "p1", source_ref: "250001", decision: null, decision_checked_at: null }],
  });
  const lire = (async () => {
    throw new Error("Adresse habituelle de l'État : HTTP 404 sur www.ogc.vd.ch ; service de carte : HTTP 503 sur www.ogc.vd.ch");
  }) as unknown as typeof lireLaCoucheVd;
  const resultat = await refreshVaudDecisions(admin(), Date.now() + 60_000, lire);
  assert.equal(resultat.checked, 0);
  assert.match(resultat.error ?? "", /^Couche CAMAC : Adresse habituelle de l'État : HTTP 404/);
  assert.equal(base.ecritures.length, 0);
});
