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
  const annonce = { decidedAt: AFFICHE, decisions: [], pour: null, brouillons: [], messages: [] };
  const b = bilanReprise(base({ decision: { decided_at: "2026-11-15T10:30:00.000Z", decision: "garder" } }), annonce);
  assert.deepEqual(b, { ok: false, raison: "retrie", message: RETRIE });
  assert.ok(bilanReprise(base(), { ...annonce, decidedAt: "2026-11-15T09:00:00+00:00" }).ok, "même instant écrit autrement");
});

test("bilan : ce qui a changé depuis l'affichage arrête tout (offre apparue, lettre retouchée ou disparue)", () => {
  const vide = { decidedAt: AFFICHE, decisions: [], pour: null, brouillons: [], messages: [] };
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
  assert.deepEqual(lireAnnonce({ decidedAt: AFFICHE, brouillons: ["a|b"], messages: [] }), { decidedAt: AFFICHE, decisions: [], pour: null, brouillons: ["a|b"], messages: [] });
  const A = "00000000-0000-4000-8000-0000000000A0";
  assert.deepEqual(lireAnnonce({ decidedAt: AFFICHE, decisions: ["x|g|t"], pour: A, brouillons: [], messages: [] }), {
    decidedAt: AFFICHE,
    decisions: ["x|g|t"],
    pour: A.toLowerCase(),
    brouillons: [],
    messages: [],
  });
  assert.equal(lireAnnonce({ decidedAt: AFFICHE, pour: "toutes", brouillons: [], messages: [] }), null, "une portée qui n'est pas une entreprise");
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
  assert.equal(texteApresReprise("Bex", { liste: "reserve", relu: true }), "Bex : de nouveau à trier, dans Nouveau");
  assert.match(texteApresReprise("Bex", { liste: null, relu: true }), /plus sur aucune liste/);
  assert.match(texteApresReprise("Bex", { liste: null, relu: false }), /la page se relit/);
});

test("tranches de 100 : une liste de 300 chantiers se lit en trois fois", () => {
  const ids = Array.from({ length: 301 }, (_, i) => `p${i}`);
  assert.deepEqual(tranches(ids).map((t) => t.length), [100, 100, 100, 1]);
  assert.deepEqual(tranches([]), []);
});

/** Écritures enregistrées, avec les échecs et les comptes voulus. */
function ecritures(
  o: { n?: number; retrie?: boolean; echec?: "decision" | "messages" | "brouillons"; compteMessages?: number; compteBrouillons?: number; remiseRate?: boolean } = {},
) {
  const fait: string[] = [];
  return {
    fait,
    e: {
      defaireDecision: async () => (fait.push("decision"), { n: o.n ?? 1, erreur: o.echec === "decision", retrie: o.retrie }),
      supprimerMessages: async () => (fait.push("messages"), { n: o.compteMessages ?? 1, erreur: o.echec === "messages" }),
      supprimerBrouillons: async () => (fait.push("brouillons"), { n: o.compteBrouillons ?? 2, erreur: o.echec === "brouillons" }),
      remettre: async (q: { messages: boolean; brouillons: boolean }) => (fait.push(`remettre:${q.messages ? "m" : ""}${q.brouillons ? "b" : ""}`), { erreur: Boolean(o.remiseRate) }),
    },
  };
}
const ATTENDUS = { messages: 1, brouillons: 2 };

test("écritures : les brouillons, puis les messages, puis la décision en dernier ; tout ce qu'on a tenté de supprimer est remis", async () => {
  const ok = ecritures();
  assert.deepEqual(await appliquerReprise(ok.e, ATTENDUS), { ok: true });
  assert.deepEqual(ok.fait, ["brouillons", "messages", "decision"]);

  // Quelqu'un a retrié entre-temps (la base n'a plus rien à défaire) : les lettres reviennent.
  const retrie = ecritures({ n: 0, retrie: true });
  assert.deepEqual(await appliquerReprise(retrie.e, ATTENDUS), { ok: false, message: RETRIE, etape: "decision" });
  assert.deepEqual(retrie.fait, ["brouillons", "messages", "decision", "remettre:mb"]);

  // La base refuse le premier geste : rien n'est défait, les lettres sont remises.
  const decision = ecritures({ echec: "decision", n: 0 });
  assert.deepEqual(await appliquerReprise(decision.e, ATTENDUS), { ok: false, message: "Rien n'a changé : réessayez.", etape: "decision" });
  assert.deepEqual(decision.fait, ["brouillons", "messages", "decision", "remettre:mb"]);

  // Un premier geste défait, le second refusé : « à moitié », il faut vérifier ce chantier.
  const moitieDecision = ecritures({ echec: "decision", n: 1 });
  const md = await appliquerReprise(moitieDecision.e, ATTENDUS);
  assert.equal(!md.ok && md.moitie, true);

  // La réponse de la suppression des brouillons s'est perdue : les brouillons sont remis (messages et décision pas touchés).
  const brouillons = ecritures({ echec: "brouillons" });
  assert.deepEqual(await appliquerReprise(brouillons.e, ATTENDUS), { ok: false, message: "Rien n'a changé : réessayez.", etape: "brouillons" });
  assert.deepEqual(brouillons.fait, ["brouillons", "remettre:b"]);

  // La réponse de la suppression des messages s'est perdue : tout est remis, la décision n'est pas touchée.
  const messages = ecritures({ echec: "messages" });
  await appliquerReprise(messages.e, ATTENDUS);
  assert.deepEqual(messages.fait, ["brouillons", "messages", "remettre:mb"]);
});

test("écritures : un compte faux (une lettre partie ou imprimée entre-temps) arrête tout et remet en état", async () => {
  const brouillon = ecritures({ compteBrouillons: 1 });
  const r = await appliquerReprise(brouillon.e, ATTENDUS);
  assert.match(!r.ok ? r.message : "", /a changé pendant l'opération/);
  // Arrêt avant les messages : leur lien avec les brouillons restés en place n'est jamais coupé.
  assert.deepEqual(brouillon.fait, ["brouillons", "remettre:b"]);

  const parti = ecritures({ compteMessages: 0 });
  await appliquerReprise(parti.e, ATTENDUS);
  assert.deepEqual(parti.fait, ["brouillons", "messages", "remettre:mb"]);

  // Sans message annoncé, la suppression des messages n'est même pas tentée.
  const sans = ecritures();
  await appliquerReprise(sans.e, { messages: 0, brouillons: 2 });
  assert.deepEqual(sans.fait, ["brouillons", "decision"]);

  const moitie = ecritures({ echec: "brouillons", remiseRate: true });
  const m = await appliquerReprise(moitie.e, ATTENDUS);
  assert.equal(!m.ok && m.moitie, true);
});

test("bilan : la portée et les décisions par entreprise que l'écran montrait ; une décision qui vaut pour d'autres est refusée", () => {
  const l = base({ decisions: ["a|g1|2026-11-15T09:00:00.000Z"], pour: "a" });
  const b = bilanReprise(l, null);
  assert.ok(b.ok);
  if (!b.ok) return;
  const r = repriseDe(b);
  assert.deepEqual([r.decisions, r.pour], [["a|g1|2026-11-15T09:00:00.000Z"], "a"]);
  assert.ok(bilanReprise(l, r).ok);
  // Une autre décision prise entre-temps pour cette entreprise (autre geste) : retrié.
  assert.deepEqual(bilanReprise(base({ decisions: ["a|g2|2026-11-15T09:00:00.000Z"], pour: "a" }), r), { ok: false, raison: "retrie", message: RETRIE });
  // Une autre portée que celle montrée : retrié (jamais défaire pour tout le groupe ce qui était annoncé pour une seule).
  assert.equal(bilanReprise(base({ decisions: r.decisions, pour: null }), r).ok, false);
  // Ce qui empêche la portée est dit tel quel.
  const refus = bilanReprise(base({ refusPortee: "Choisissez « Toutes »." }), null);
  assert.deepEqual(refus, { ok: false, raison: "refus", message: "Choisissez « Toutes »." });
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

test("une lettre par la poste dans « Courrier à poster » : même refus qu'un message commun à imprimer (point 3)", async () => {
  const { A_IMPRIMER } = await import("./reprise");
  const auCourrier = { ...brouillon("l1", "prise_de_contact", "pret"), channel: "courrier" };
  assert.deepEqual(bilanReprise(base({ brouillons: [auCourrier] }), null), { ok: false, raison: "refus", message: A_IMPRIMER });
  assert.deepEqual(bilanReprise(base({ messages: [message("m1", "a_imprimer")] }), null), { ok: false, raison: "refus", message: A_IMPRIMER });
  // Une lettre par la poste encore en brouillon, ou une lettre par e-mail prête : pas ce refus.
  assert.ok(bilanReprise(base({ brouillons: [{ ...brouillon("l2", "prise_de_contact", "brouillon"), channel: "courrier" }] }), null).ok);
  assert.ok(bilanReprise(base({ brouillons: [{ ...brouillon("l3", "prise_de_contact", "pret"), channel: "email" }] }), null).ok);
});

test("un refus 55000 de la base pendant « Remettre à trier » : sa phrase claire, pas « Rien n'a changé » (point 11)", async () => {
  const fait: string[] = [];
  const r = await appliquerReprise(
    {
      defaireDecision: async () => (fait.push("decision"), { n: 0, erreur: true, message: "Une lettre est déjà partie (ou en cours d'envoi), ou un message commun ou un devis existe : la décision reste." }),
      supprimerMessages: async () => ({ n: 0, erreur: false }),
      supprimerBrouillons: async () => (fait.push("brouillons"), { n: 1, erreur: false }),
      remettre: async () => (fait.push("remettre"), { erreur: false }),
    },
    { messages: 0, brouillons: 1 },
  );
  assert.deepEqual(r, { ok: false, message: "Une lettre est déjà partie (ou en cours d'envoi), ou un message commun ou un devis existe : la décision reste.", etape: "decision" });
  assert.deepEqual(fait, ["brouillons", "decision", "remettre"], "les lettres supprimées sont remises");
});

test("« Annuler la décision » (fiche) : ce qui sera supprimé, entreprise par entreprise", async () => {
  const { suppressionsParEntreprise, texteSuppressionsParEntreprise } = await import("./reprise");
  const s = (id: string) => signature({ id, updated_at: MODIF });
  const liste = suppressionsParEntreprise({ brouillons: [s("l1"), s("o1"), s("l2")], messages: [s("m1")] }, [
    { id: "l1", company_id: "cA", kind: "prise_de_contact", status: "brouillon" },
    { id: "o1", company_id: "cB", kind: "offre", status: "pret" },
    { id: "l2", company_id: "cB", kind: "prise_de_contact", status: "ignore" },
    { id: "autre", company_id: "cC", kind: "prise_de_contact", status: "brouillon" },
  ]);
  const noms: Record<string, string> = { cA: "FS Plâtrerie", cB: "FS Carrelage" };
  assert.equal(
    texteSuppressionsParEntreprise(liste, (id) => noms[id]),
    "Seront supprimés : la lettre en préparation de FS Plâtrerie ; l'offre en préparation et 1 lettre mise de côté de FS Carrelage ; le message commun.",
  );
  assert.equal(texteSuppressionsParEntreprise([], () => "x"), null);
});

test("« Remettre à trier » refusé quand une offre de la portée est déposée : rien n'est supprimé, rien n'est défait", async () => {
  const { OFFRE_DEPOSEE } = await import("./reprise");
  const deposee = { ...brouillon("o1", "offre", "pret"), depose_le: "2026-11-16T08:00:00.000Z" };
  assert.deepEqual(bilanReprise(base({ brouillons: [deposee, brouillon("l1", "prise_de_contact")] }), null), { ok: false, raison: "refus", message: OFFRE_DEPOSEE });
  assert.equal(OFFRE_DEPOSEE, "l'offre de cette entreprise est déposée : retirez d'abord le dépôt.");
  // Sans dépôt, la même offre prête se supprime comme avant.
  assert.equal(bilanReprise(base({ brouillons: [brouillon("o1", "offre", "pret")] }), null).ok, true);
});

test("« Remettre à trier » pour tout le chantier : le refus nomme l'entreprise dont l'offre est déposée", async () => {
  const { offreDeposeeDe, OFFRE_DEPOSEE } = await import("./reprise");
  const deposee = { ...brouillon("o2", "offre", "pret"), depose_le: "2026-11-16T08:00:00.000Z", entreprise: "MS Charpente" };
  const r = bilanReprise(base({ brouillons: [brouillon("o1", "offre", "pret"), deposee] }), null);
  assert.deepEqual(r, { ok: false, raison: "refus", message: "l'offre de MS Charpente est déposée : retirez d'abord le dépôt." });
  assert.equal(offreDeposeeDe(null), OFFRE_DEPOSEE);
});

test("offre déposée au résultat noté : la phrase dit d'effacer d'abord le résultat, puis de retirer le dépôt", async () => {
  const { offreDeposeeDe, OFFRE_DEPOSEE } = await import("./reprise");
  assert.equal(offreDeposeeDe("MS Charpente", true), "l'offre de MS Charpente est déposée et son résultat est noté : effacez d'abord le résultat, puis retirez le dépôt.");
  assert.equal(offreDeposeeDe(null, true), "l'offre de cette entreprise est déposée et son résultat est noté : effacez d'abord le résultat, puis retirez le dépôt.");
  // Sans résultat : la phrase d'avant ; le lien de la page du chantier vers l'offre se pose sur les deux (« retirez le dépôt »).
  assert.equal(offreDeposeeDe("MS Charpente"), "l'offre de MS Charpente est déposée : retirez d'abord le dépôt.");
  assert.equal(offreDeposeeDe(null, false), OFFRE_DEPOSEE);
  assert.match(offreDeposeeDe("MS Charpente", true), /retirez (d'abord )?le dépôt/);
});

test("« Remettre à trier » d'une offre déposée : la phrase suit son résultat (noté : effacer d'abord ; en attente ou aucun : retirer le dépôt)", () => {
  const deposee = (outcome: string | null) => ({ ...brouillon("o1", "offre", "envoye"), depose_le: "2026-11-16T08:00:00.000Z", entreprise: "MS Charpente", outcome });
  const avecResultat = "l'offre de MS Charpente est déposée et son résultat est noté : effacez d'abord le résultat, puis retirez le dépôt.";
  const sansResultat = "l'offre de MS Charpente est déposée : retirez d'abord le dépôt.";
  for (const outcome of ["gagne", "perdu", "reponse"]) {
    assert.deepEqual(bilanReprise(base({ brouillons: [deposee(outcome)] }), null), { ok: false, raison: "refus", message: avecResultat }, outcome);
  }
  for (const outcome of [null, "en_attente"]) {
    assert.deepEqual(bilanReprise(base({ brouillons: [deposee(outcome)] }), null), { ok: false, raison: "refus", message: sansResultat }, String(outcome));
  }
  // Une lettre gagnée à côté (pas déposée) ne change pas la phrase de l'offre déposée en attente.
  const lettreGagnee = { ...brouillon("l1", "prise_de_contact", "envoye"), outcome: "gagne" };
  assert.equal((bilanReprise(base({ brouillons: [lettreGagnee, deposee(null)] }), null) as { message: string }).message, sansResultat);
});

test("le « Voir » vers l'offre déposée reste avec les deux phrases du refus (refusDuDepot, accueil, liste, barre du chantier)", async () => {
  const { refusDuDepot } = await import("./decisions");
  const { offreDeposeeDe, OFFRE_DEPOSEE } = await import("./reprise");
  assert.equal(refusDuDepot(offreDeposeeDe("MS Charpente")), true);
  assert.equal(refusDuDepot(offreDeposeeDe("MS Charpente", true)), true);
  assert.equal(refusDuDepot(offreDeposeeDe(null, true)), true);
  assert.equal(refusDuDepot(OFFRE_DEPOSEE), true);
  // Un autre refus n'a pas ce lien.
  assert.equal(refusDuDepot("Une lettre est imprimée pour la poste : marquez-la postée ou retirez-la du courrier avant de remettre ce chantier à trier."), false);
  assert.equal(refusDuDepot(null), false);
});

test("« Remettre à trier » refusé pour une offre déposée : la phrase se lit derrière son préfixe (« … n'a pas été remis à trier : l'offre de … »)", async () => {
  const { offreDeposeeDe } = await import("./reprise");
  for (const phrase of [offreDeposeeDe("MS Charpente"), offreDeposeeDe(null), offreDeposeeDe("MS Charpente", true), offreDeposeeDe(null, true)]) {
    assert.match(phrase, /^l'offre de /, phrase);
    assert.ok(!`Le chantier n'a pas été remis à trier : ${phrase}`.includes(": L'"));
  }
});

test("relecture : la phrase de refus montrée seule (l'ancienne fiche) reprend sa majuscule ; derrière un préfixe, elle reste en minuscule", async () => {
  const { enPhrase, offreDeposeeDe } = await import("./reprise");
  assert.equal(enPhrase(offreDeposeeDe("MS Charpente")), "L'offre de MS Charpente est déposée : retirez d'abord le dépôt.");
  assert.equal(enPhrase(offreDeposeeDe(null, true)), "L'offre de cette entreprise est déposée et son résultat est noté : effacez d'abord le résultat, puis retirez le dépôt.");
  assert.equal(enPhrase("Une lettre est déjà partie."), "Une lettre est déjà partie.");
  assert.equal(enPhrase(""), "");
  // L'ancienne fiche (projets/[id]/triage-decision.tsx) passe chaque refus montré seul par enPhrase.
  const { readFileSync } = await import("node:fs");
  const fiche = readFileSync("src/app/(app)/(coque)/projets/[id]/triage-decision.tsx", "utf8");
  assert.ok(fiche.includes("refus ? enPhrase(refus)"));
  assert.ok(fiche.includes("{ error: enPhrase(apres.error) }"));
  assert.ok(fiche.includes("{enPhrase(refus)}</p>"));
});
