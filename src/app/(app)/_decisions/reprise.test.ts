import assert from "node:assert/strict";
import { test } from "node:test";
import {
  appliquerReprise,
  bilanReprise,
  CHANGE,
  lireAnnonce,
  repriseDe,
  RETRIE,
  signature,
  texteApresReprise,
  texteConfirmation,
  texteEffacements,
  texteSuppression,
  type LignesReprise,
} from "./reprise";
import { tranches } from "./reprise-lecture";

// « Remettre à trier » (nouvelle interface) : ce qu'il supprime, quand il refuse, et le tout ou rien des écritures.

const AFFICHE = "2026-11-15T09:00:00.000Z";
const MODIF = "2026-11-15T08:00:00.000Z";
const base = (extra: Partial<LignesReprise> = {}): LignesReprise => ({
  decision: { decided_at: AFFICHE, decision: "garder" },
  brouillons: [],
  messages: [],
  devis: 0,
  relances: 0,
  redactionChantier: 0,
  redactionDuJour: 0,
  ...extra,
});
const brouillon = (id: string, kind: string, status = "brouillon", sent_at: string | null = null, updated_at = MODIF) => ({ id, kind, status, sent_at, updated_at });
const message = (id: string, status = "pret", sent_at: string | null = null, updated_at = MODIF) => ({ id, status, sent_at, updated_at });

test("bilan : compte ce qui sera supprimé, par sorte, et les lettres mises de côté à part", () => {
  const l = base({
    brouillons: [brouillon("o1", "offre", "pret"), brouillon("l1", "prise_de_contact", "ignore"), brouillon("l2", "prise_de_contact", "ignore"), brouillon("l3", "prise_de_contact", "ignore")],
    messages: [message("m1", "preparation")],
  });
  const b = bilanReprise(l, null);
  assert.ok(b.ok);
  if (!b.ok) return;
  assert.deepEqual([b.lettres, b.lettresDeCote, b.offres, b.offresDeCote], [1, 3, 1, 0]);
  assert.equal(texteSuppression(b), "1 lettre en préparation, 3 lettres mises de côté et 1 offre en préparation seront supprimées");
  assert.equal(texteSuppression({ lettres: 0, lettresDeCote: 1, offres: 0, offresDeCote: 0 }), "1 lettre mise de côté sera supprimée");
  assert.equal(texteSuppression({ lettres: 0, lettresDeCote: 0, offres: 0, offresDeCote: 0 }), null);
  // L'annonce de l'écran : exactement ces lignes-là, dans cet état.
  const r = repriseDe(b);
  assert.deepEqual(r.brouillons, l.brouillons.map(signature));
  assert.ok(bilanReprise(l, r).ok);
});

test("bilan : la décision visée est celle que l'écran montrait ; sinon « retrié entre-temps », rien n'est touché", () => {
  const annonce = { decidedAt: AFFICHE, brouillons: [], messages: [] };
  const b = bilanReprise(base({ decision: { decided_at: "2026-11-15T10:30:00.000Z", decision: "garder" } }), annonce);
  assert.deepEqual(b, { ok: false, raison: "retrie", message: RETRIE });
  assert.ok(bilanReprise(base(), { ...annonce, decidedAt: "2026-11-15T09:00:00+00:00" }).ok, "même instant écrit autrement");
});

test("bilan : ce qui a changé depuis l'affichage arrête tout (offre apparue, lettre retouchée ou disparue)", () => {
  const vide = { decidedAt: AFFICHE, brouillons: [], messages: [] };
  // Un « Plus tard » sans brouillon (geste direct), et la rédaction du jour lui a fait une offre entre-temps.
  assert.deepEqual(bilanReprise(base({ decision: { decided_at: AFFICHE, decision: "plus_tard" }, brouillons: [brouillon("o9", "offre")] }), vide), { ok: false, raison: "change", message: CHANGE });
  // Une lettre modifiée dans un autre onglet (même identifiant, autre date).
  const annonce = { ...vide, brouillons: [signature({ id: "l1", updated_at: MODIF })] };
  assert.equal(bilanReprise(base({ brouillons: [brouillon("l1", "prise_de_contact", "brouillon", null, "2026-11-15T08:30:00.000Z")] }), annonce).ok, false);
  // Une lettre supprimée ailleurs.
  assert.equal(bilanReprise(base(), annonce).ok, false);
  // Le même état : accepté.
  assert.ok(bilanReprise(base({ brouillons: [brouillon("l1", "prise_de_contact")] }), annonce).ok);
});

test("bilan : rien à défaire sans décision du Tri", () => {
  const b = bilanReprise(base({ decision: null, brouillons: [brouillon("l1", "prise_de_contact", "ignore")] }), null);
  assert.equal(!b.ok && b.raison, "rien");
});

test("bilan : refusé dès que quelque chose est parti ou engagé ; une rédaction du jour se dit comme telle", () => {
  const refus = (l: Partial<LignesReprise>) => {
    const b = bilanReprise(base(l), null);
    return b.ok ? null : b.message;
  };
  assert.match(refus({ brouillons: [brouillon("l1", "prise_de_contact", "envoye", AFFICHE)] }) ?? "", /déjà partie/);
  assert.match(refus({ brouillons: [brouillon("l1", "prise_de_contact", "brouillon", AFFICHE)] }) ?? "", /déjà partie/, "une date d'envoi suffit");
  assert.match(refus({ messages: [message("m1", "envoye", AFFICHE)] }) ?? "", /déjà partie/);
  assert.match(refus({ messages: [message("m1", "a_imprimer")] }) ?? "", /imprimée pour la poste/);
  assert.match(refus({ devis: 1 }) ?? "", /devis/);
  assert.match(refus({ relances: 1 }) ?? "", /relance/);
  assert.match(refus({ redactionChantier: 1 }) ?? "", /pour ce chantier/);
  assert.match(refus({ redactionDuJour: 1 }) ?? "", /^La rédaction du jour est en cours/);
  assert.equal(refus({}), null);
});

test("annonce venue du navigateur : vérifiée (elle ne fait que désigner ; rien n'est jamais écrit à partir d'elle)", () => {
  assert.deepEqual(lireAnnonce({ decidedAt: AFFICHE, brouillons: ["a|b"], messages: [] }), { decidedAt: AFFICHE, brouillons: ["a|b"], messages: [] });
  assert.equal(lireAnnonce({ decidedAt: "hier", brouillons: [], messages: [] }), null);
  assert.equal(lireAnnonce({ decidedAt: AFFICHE, brouillons: "a", messages: [] }), null);
});

test("ce que la décision défaite emporte, dit avant le geste ; sans raison, note ni brouillon, le geste reste direct", () => {
  assert.equal(
    texteEffacements({ decided_at: AFFICHE, decision: "ecarter", reason: "trop_loin", note: "Vu avec l'architecte" }),
    "La raison « Trop loin » et la note seront effacées.",
  );
  assert.equal(texteEffacements({ decided_at: AFFICHE, decision: "plus_tard", snooze_until: "2026-11-22" }), "La date de report (le 22 novembre) sera effacée.");
  assert.equal(texteEffacements({ decided_at: AFFICHE, decision: "plus_tard", snooze_until: "2027-01-14", snooze_until_permit: true, note: "x" }), "La note et le retour prévu au permis délivré seront effacés.");
  assert.equal(texteEffacements({ decided_at: AFFICHE, decision: "garder" }), null);
  // Un écarté : sa raison est toujours dite ; un gardé sans brouillon ni note : direct.
  const ecarte = bilanReprise(base({ decision: { decided_at: AFFICHE, decision: "ecarter", reason: "trop_petit", note: null } }), null);
  assert.ok(ecarte.ok);
  assert.equal(ecarte.ok && texteConfirmation(repriseDe(ecarte)), "La raison « Trop petit » sera effacée. On oublie la décision : le chantier revient à trier, sauf si son délai est passé.");
  const garde = bilanReprise(base(), null);
  assert.equal(garde.ok && texteConfirmation(repriseDe(garde)), null);
  const avecLettre = bilanReprise(base({ brouillons: [brouillon("l1", "prise_de_contact")] }), null);
  assert.match((avecLettre.ok && texteConfirmation(repriseDe(avecLettre))) || "", /^1 lettre en préparation sera supprimée, définitivement\./);
});

test("après la remise : l'écran dit la liste relue, jamais « Nouveau » d'office", () => {
  assert.equal(texteApresReprise("Bex", { liste: "nouveau", relu: true }), "Bex : de nouveau à trier, dans Nouveau");
  assert.match(texteApresReprise("Bex", { liste: "clos", relu: true }), /^Délai passé : Bex est rangé dans Chantiers › Fermés sans décision/);
  assert.match(texteApresReprise("Bex", { liste: "reserve", relu: true }), /Pas encore à trier/);
  assert.match(texteApresReprise("Bex", { liste: null, relu: true }), /plus sur aucune liste/);
  assert.match(texteApresReprise("Bex", { liste: null, relu: false }), /la page se relit/);
});

test("tranches de 100 : une liste de 300 chantiers se lit en trois fois", () => {
  const ids = Array.from({ length: 301 }, (_, i) => `p${i}`);
  assert.deepEqual(tranches(ids).map((t) => t.length), [100, 100, 100, 1]);
  assert.deepEqual(tranches([]), []);
});

/** Écritures enregistrées, avec les échecs et les comptes voulus. */
function ecritures(o: { n?: number; echec?: "decision" | "messages" | "brouillons"; compteMessages?: number; compteBrouillons?: number; remiseRate?: boolean } = {}) {
  const fait: string[] = [];
  return {
    fait,
    e: {
      supprimerDecision: async () => (fait.push("decision"), { n: o.n ?? 1, erreur: o.echec === "decision" }),
      supprimerMessages: async () => (fait.push("messages"), { n: o.compteMessages ?? 1, erreur: o.echec === "messages" }),
      supprimerBrouillons: async () => (fait.push("brouillons"), { n: o.compteBrouillons ?? 2, erreur: o.echec === "brouillons" }),
      remettre: async (q: { decision: boolean; messages: boolean; brouillons: boolean }) => (
        fait.push(`remettre:${q.decision ? "d" : ""}${q.messages ? "m" : ""}${q.brouillons ? "b" : ""}`),
        { erreur: Boolean(o.remiseRate) }
      ),
    },
  };
}
const ATTENDUS = { messages: 1, brouillons: 2 };

test("écritures : les brouillons avant les messages ; tout ou rien, et tout ce qu'on a tenté de supprimer est remis", async () => {
  const ok = ecritures();
  assert.deepEqual(await appliquerReprise(ok.e, ATTENDUS), { ok: true });
  assert.deepEqual(ok.fait, ["decision", "brouillons", "messages"]);

  const retrie = ecritures({ n: 0 });
  assert.deepEqual(await appliquerReprise(retrie.e, ATTENDUS), { ok: false, message: RETRIE });
  assert.deepEqual(retrie.fait, ["decision"]);

  // La réponse de la suppression de la décision s'est perdue : elle est remise (sans écraser si elle est encore là).
  const decision = ecritures({ echec: "decision" });
  await appliquerReprise(decision.e, ATTENDUS);
  assert.deepEqual(decision.fait, ["decision", "remettre:d"]);

  // La réponse de la suppression des brouillons s'est perdue : décision ET brouillons sont remis (les messages, pas touchés).
  const brouillons = ecritures({ echec: "brouillons" });
  assert.deepEqual(await appliquerReprise(brouillons.e, ATTENDUS), { ok: false, message: "Rien n'a changé : réessayez.", etape: "brouillons" });
  assert.deepEqual(brouillons.fait, ["decision", "brouillons", "remettre:db"]);

  // La réponse de la suppression des messages s'est perdue : tout est remis.
  const messages = ecritures({ echec: "messages" });
  await appliquerReprise(messages.e, ATTENDUS);
  assert.deepEqual(messages.fait, ["decision", "brouillons", "messages", "remettre:dmb"]);
});

test("écritures : un compte faux (une lettre partie ou imprimée entre-temps) arrête tout et remet en état", async () => {
  const brouillon = ecritures({ compteBrouillons: 1 });
  const r = await appliquerReprise(brouillon.e, ATTENDUS);
  assert.match(!r.ok ? r.message : "", /a changé pendant l'opération/);
  // Arrêt avant les messages : leur lien avec les brouillons restés en place n'est jamais coupé.
  assert.deepEqual(brouillon.fait, ["decision", "brouillons", "remettre:db"]);

  const parti = ecritures({ compteMessages: 0 });
  await appliquerReprise(parti.e, ATTENDUS);
  assert.deepEqual(parti.fait, ["decision", "brouillons", "messages", "remettre:dmb"]);

  // Sans message annoncé, la suppression des messages n'est même pas tentée.
  const sans = ecritures();
  await appliquerReprise(sans.e, { messages: 0, brouillons: 2 });
  assert.deepEqual(sans.fait, ["decision", "brouillons"]);

  const moitie = ecritures({ echec: "brouillons", remiseRate: true });
  const m = await appliquerReprise(moitie.e, ATTENDUS);
  assert.equal(!m.ok && m.moitie, true);
});

test("remise à trier : un envoi seulement réservé n'est pas « déjà parti » ; en cours, puis non confirmé (A4)", async () => {
  const { bilanReprise } = await import("./reprise");
  const { ENVOI_EN_COURS } = await import("@/offers/texte-envoi");
  const lignes = (sent_at: string) => ({
    decision: { decided_at: "2026-11-15T09:00:00.000Z" } as never,
    brouillons: [{ id: "d1", kind: "offre", status: "envoye", sent_at, updated_at: sent_at, send_error: ENVOI_EN_COURS }],
    messages: [],
    devis: 0,
    relances: 0,
    redactionChantier: 0,
    redactionDuJour: 0,
  });
  const recent = bilanReprise(lignes(new Date().toISOString()), null);
  assert.equal(recent.ok ? "" : recent.message, "Un envoi est en cours : ce chantier ne peut pas être remis à trier pour l'instant.");
  const vieux = bilanReprise(lignes("2026-11-01T09:00:00.000Z"), null);
  assert.match(vieux.ok ? "" : vieux.message, /^Envoi non confirmé/);
});
