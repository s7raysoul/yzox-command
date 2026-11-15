import assert from "node:assert/strict";
import { test } from "node:test";
import { appliquerReprise, bilanReprise, RETRIE, texteApresReprise, texteSuppression, type LignesReprise } from "./reprise";

// « Remettre à trier » (nouvelle interface) : ce qu'il supprime, quand il refuse, et le tout ou rien des écritures.

const AFFICHE = "2026-11-15T09:00:00.000Z";
const base = (extra: Partial<LignesReprise> = {}): LignesReprise => ({
  decision: { decided_at: AFFICHE, decision: "garder" },
  brouillons: [],
  messages: [],
  devis: 0,
  relances: 0,
  redactions: 0,
  ...extra,
});
const brouillon = (id: string, kind: string, status = "brouillon", sent_at: string | null = null) => ({ id, kind, status, sent_at });
const message = (id: string, status = "pret", sent_at: string | null = null) => ({ id, status, sent_at });

test("bilan : compte les lettres et les offres jamais envoyées qui seront supprimées", () => {
  const b = bilanReprise(base({ brouillons: [brouillon("o1", "offre", "pret"), brouillon("l1", "prise_de_contact", "ignore")], messages: [message("m1", "preparation")] }), AFFICHE);
  assert.ok(b.ok);
  if (!b.ok) return;
  assert.deepEqual([b.lettres, b.offres], [2, 1]);
  assert.deepEqual(b.brouillons, ["o1", "l1"]);
  assert.deepEqual(b.messages, ["m1"]);
  assert.equal(texteSuppression(b), "2 lettres en préparation et 1 offre en préparation seront supprimées");
  assert.equal(texteSuppression({ lettres: 1, offres: 0 }), "1 lettre en préparation sera supprimée");
  assert.equal(texteSuppression({ lettres: 0, offres: 0 }), null);
});

test("bilan : la décision visée est celle que l'écran montrait (B2) ; sinon « retrié entre-temps », rien n'est touché", () => {
  const b = bilanReprise(base({ decision: { decided_at: "2026-11-15T10:30:00.000Z", decision: "garder" } }), AFFICHE);
  assert.deepEqual(b, { ok: false, raison: "retrie", message: RETRIE });
  // Même instant écrit autrement : c'est la même décision.
  assert.ok(bilanReprise(base(), "2026-11-15T09:00:00+00:00").ok);
});

test("bilan : rien à défaire sans décision du Tri (un chantier écarté par sa seule lettre mise de côté)", () => {
  const b = bilanReprise(base({ decision: null, brouillons: [brouillon("l1", "prise_de_contact", "ignore")] }), null);
  assert.equal(b.ok, false);
  assert.equal(!b.ok && b.raison, "rien");
});

test("bilan : refusé dès que quelque chose est parti ou engagé", () => {
  const refus = (l: Partial<LignesReprise>) => {
    const b = bilanReprise(base(l), AFFICHE);
    return b.ok ? null : b.raison;
  };
  assert.equal(refus({ brouillons: [brouillon("l1", "prise_de_contact", "envoye", AFFICHE)] }), "refus");
  assert.equal(refus({ brouillons: [brouillon("l1", "prise_de_contact", "brouillon", AFFICHE)] }), "refus", "une date d'envoi suffit");
  assert.equal(refus({ messages: [message("m1", "envoye", AFFICHE)] }), "refus");
  assert.equal(refus({ messages: [message("m1", "a_imprimer")] }), "refus", "une lettre imprimée pour la poste");
  assert.equal(refus({ devis: 1 }), "refus");
  assert.equal(refus({ relances: 1 }), "refus");
  assert.equal(refus({ redactions: 1 }), "refus");
  assert.equal(refus({}), null);
});

test("après la remise : l'écran dit la liste relue, jamais « Nouveau » d'office", () => {
  assert.equal(texteApresReprise("Bex", { liste: "nouveau", relu: true }), "Bex : de nouveau à trier, dans Nouveau");
  assert.match(texteApresReprise("Bex", { liste: "clos", relu: true }), /^Délai passé : Bex est rangé dans Chantiers › Fermés sans décision/);
  assert.match(texteApresReprise("Bex", { liste: "reserve", relu: true }), /Délai encore loin/);
  assert.match(texteApresReprise("Bex", { liste: null, relu: true }), /plus sur aucune liste/);
  assert.match(texteApresReprise("Bex", { liste: null, relu: false }), /la page se relit/);
  assert.match(texteApresReprise("Bex", { liste: "garde", relu: true }), /Chantiers › Gardé/);
});

/** Écritures enregistrées, avec les échecs voulus. */
function ecritures(o: { n?: number; echec?: "decision" | "messages" | "brouillons"; remiseRate?: boolean } = {}) {
  const fait: string[] = [];
  return {
    fait,
    e: {
      supprimerDecision: async () => (fait.push("decision"), { n: o.n ?? 1, erreur: o.echec === "decision" }),
      supprimerMessages: async () => (fait.push("messages"), { erreur: o.echec === "messages" }),
      supprimerBrouillons: async () => (fait.push("brouillons"), { erreur: o.echec === "brouillons" }),
      remettre: async (q: { decision: boolean; messages: boolean }) => (fait.push(`remettre:${q.decision ? "d" : ""}${q.messages ? "m" : ""}`), { erreur: Boolean(o.remiseRate) }),
    },
  };
}

test("écritures : tout ou rien", async () => {
  const ok = ecritures();
  assert.deepEqual(await appliquerReprise(ok.e), { ok: true });
  assert.deepEqual(ok.fait, ["decision", "messages", "brouillons"]);

  // Retrié entre-temps (la décision visée n'existe plus) : rien d'autre n'est touché.
  const retrie = ecritures({ n: 0 });
  assert.deepEqual(await appliquerReprise(retrie.e), { ok: false, message: RETRIE });
  assert.deepEqual(retrie.fait, ["decision"]);

  // Les brouillons ne s'effacent pas : décision et messages sont remis tels quels.
  const brouillons = ecritures({ echec: "brouillons" });
  assert.deepEqual(await appliquerReprise(brouillons.e), { ok: false, message: "Rien n'a changé : réessayez." });
  assert.deepEqual(brouillons.fait, ["decision", "messages", "brouillons", "remettre:dm"]);

  const messages = ecritures({ echec: "messages" });
  await appliquerReprise(messages.e);
  assert.deepEqual(messages.fait, ["decision", "messages", "remettre:d"]);

  // La remise elle-même échoue : on le dit, sans prétendre que rien n'a changé.
  const moitie = ecritures({ echec: "brouillons", remiseRate: true });
  const r = await appliquerReprise(moitie.e);
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.moitie, true);
});
