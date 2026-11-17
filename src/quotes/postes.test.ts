import assert from "node:assert/strict";
import { test } from "node:test";
import { avecPrix, corrigerLesPostes, DEVIS_CHANGE, ENVOI_A_CONFIRMER, enOption, sansLePoste } from "./postes";
import { DEVIS_SIGNE } from "./garde-envoi";
import type { QuotePosition } from "./positions";

const poste = (designation: string, unit_price: number | null, quantity = 2): QuotePosition => ({
  cfc: null, designation, quantity, unit: "m2", matched_item_id: null, item_label: null, unit_price, total: unit_price === null ? null : quantity * unit_price, confidence: "haute", source: null, note: null,
});

test("donner le prix : prix et total de la ligne, poste marqué corrigé ; prix illisible refusé", () => {
  const r = avecPrix([poste("A", 10), poste("B", null, 20)], 1, "45,50");
  assert.ok("positions" in r);
  assert.deepEqual([r.positions[1].unit_price, r.positions[1].total, r.positions[1].edited], [45.5, 910, true]);
  assert.equal(r.positions[0].edited, undefined);
  assert.deepEqual(avecPrix([poste("B", null)], 0, "beaucoup"), { error: "Prix invalide : indiquez un montant en CHF, par exemple 45.50." });
  assert.deepEqual(avecPrix([poste("B", null)], 0, ""), { error: "Indiquez le prix en CHF, par exemple 45.50." });
  assert.deepEqual(avecPrix([poste("B", null)], 3, "1"), { error: "Poste introuvable : rechargez la page." });
});

test("retirer le poste ; en faire une option, toujours chiffrée", () => {
  const r = sansLePoste([poste("A", 10), poste("B", null)], 1);
  assert.ok("positions" in r);
  assert.deepEqual(r.positions.map((p) => p.designation), ["A"]);
  assert.deepEqual(enOption([poste("B", null)], 0), { error: "Une option proposée au client est toujours chiffrée : indiquez son prix." });
  const o = enOption([poste("B", null, 3)], 0, "12");
  assert.ok("positions" in o);
  assert.deepEqual([o.positions[0].option, o.positions[0].unit_price, o.positions[0].total], [true, 12, 36]);
});

type Ligne = Record<string, unknown>;
/** Faux client : lit et écrit le devis et la réservation en mémoire, comme le ferait la session de l'équipe. */
function fauxClient(devis: Ligne, reservation: Ligne | null = null) {
  return {
    from(table: string) {
      const filtres: [string, unknown][] = [];
      let valeurs: Ligne | null = null;
      const ligne = () => (table === "quotes" ? devis : reservation);
      const vise = () => {
        const l = ligne();
        return l && filtres.every(([k, v]) => l[k] === v) ? l : null;
      };
      const b = {
        select: () => b,
        update: (v: Ligne) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push([k, v]), b),
        maybeSingle: async () => ({ data: vise() ? { ...vise() } : null, error: null }),
        then: (r: (x: unknown) => unknown) => {
          const l = vise();
          if (l && valeurs) Object.assign(l, valeurs);
          return Promise.resolve({ data: l ? [{ ...l, id: "q1" }] : [], error: null }).then(r);
        },
      };
      return b;
    },
  } as never;
}

const devis = (plus: Ligne = {}): Ligne => ({ id: "q1", quote_id: "q1", company_id: "c1", status: "done", version: 3, accepted_at: null, positions: [poste("A", 10), poste("B", null)], total: 20, ...plus });

test("corriger les postes : nouvelle version et total HT recalculé ; version périmée, devis signé, envoi en suspens refusés", async () => {
  const d = devis();
  const r = await corrigerLesPostes(fauxClient(d), "q1", 3, (p) => avecPrix(p, 1, "5"));
  assert.deepEqual(r, { message: "Prix enregistré.", companyId: "c1", version: 4 });
  assert.deepEqual([d.version, d.total], [4, 30]);

  assert.deepEqual(await corrigerLesPostes(fauxClient(devis()), "q1", 2, (p) => sansLePoste(p, 1)), { error: DEVIS_CHANGE });
  const signe = devis({ accepted_at: "2026-11-10T10:00:00Z" });
  assert.deepEqual(await corrigerLesPostes(fauxClient(signe), "q1", 3, (p) => sansLePoste(p, 1)), { error: DEVIS_SIGNE });
  assert.equal(signe.version, 3);
  assert.deepEqual(await corrigerLesPostes(fauxClient(devis(), { quote_id: "q1" }), "q1", 3, (p) => sansLePoste(p, 1)), { error: ENVOI_A_CONFIRMER });
});

test("pour ce devis : rabais écrit, total HT recalculé avec lui, nouvelle version ; devis signé refusé", async () => {
  const { reglerLeDevis } = await import("./postes");
  const d = devis({ positions: [poste("A", 100), poste("B", 50)] });
  assert.deepEqual(await reglerLeDevis(fauxClient(d), "q1", 3, { rabais: { sorte: "pourcent", valeur: 10 }, introduction: "Bonjour (Essai)" }), { message: "Devis mis à jour.", companyId: "c1", version: 4 });
  assert.deepEqual([d.discount_kind, d.discount_value, d.intro_text, d.total, d.version], ["pourcent", 10, "Bonjour (Essai)", 270, 4]);
  assert.deepEqual(await reglerLeDevis(fauxClient(devis()), "q1", 3, { rabais: { sorte: "pourcent", valeur: 500 } }), { error: "Un rabais ne dépasse pas 100 %." });
  assert.deepEqual(await reglerLeDevis(fauxClient(devis({ accepted_at: "2026-11-10T10:00:00Z" })), "q1", 3, { introduction: "x" }), { error: DEVIS_SIGNE });
});

test("corriger un devis chez le client : refusé sans la confirmation (avertissement rendu), écrit avec elle", async () => {
  const chez = () => devis({ sent_at: "2026-11-16T10:00:00Z", sent_version: 3, sent_channel: "email" });
  const d1 = chez();
  const r = await corrigerLesPostes(fauxClient(d1), "q1", 3, (p) => avecPrix(p, 1, "5"));
  assert.equal(r.aConfirmer, true);
  assert.match(r.error ?? "", /^Ce devis est chez le client/);
  assert.equal(d1.version, 3);
  const d2 = chez();
  assert.deepEqual(await corrigerLesPostes(fauxClient(d2), "q1", 3, (p) => avecPrix(p, 1, "5"), { confirme: true }), { message: "Prix enregistré.", companyId: "c1", version: 4 });
  // Même devis, même numéro ; nouvelle version, que l'envoi suivant datera du jour où il part.
  assert.equal(d2.version, 4);
});

test("écriture des postes invisible pour le client : la version change, sauf celle qui est chez le client ; une question ignorée aussi", async () => {
  const { ecarterQuestion, versionApresEcriturePostes } = await import("./postes");
  assert.equal(versionApresEcriturePostes({ version: 3, sent_version: null, sent_at: null }), 4);
  assert.equal(versionApresEcriturePostes({ version: 3, sent_version: 2, sent_at: "2026-11-10T10:00:00Z" }), 4);
  assert.equal(versionApresEcriturePostes({ version: 3, sent_version: 3, sent_at: "2026-11-10T10:00:00Z" }), 3);
  const d = devis({ sent_at: null, sent_version: null, positions: [{ ...poste("A", 10), question: { texte: "Q ?", choix: [{ libelle: "a", quantite: 1 }, { libelle: "b", quantite: 2 }] } }] });
  const { empreinteDesPostes } = await import("./empreinte");
  const ecarte = await ecarterQuestion(fauxClient(d), "q1", 3, 0);
  // La version et l'empreinte des postes écrits reviennent, pour le prochain enregistrement de l'écran.
  assert.deepEqual(ecarte, { message: "Question ignorée.", companyId: "c1", version: 4, empreinte: empreinteDesPostes(d.positions), poste: 0 });
  assert.equal(d.version, 4);
});

test("« Je ne sais pas » sur un devis déjà envoyé : sans avertissement, la version reste, la réponse dit quoi retirer ; un second appui répond pareil", async () => {
  const { ecarterQuestion } = await import("./postes");
  const { empreinteDesPostes } = await import("./empreinte");
  const question = { texte: "Q ?", choix: [{ libelle: "a", quantite: 1 }, { libelle: "b", quantite: 2 }] };
  const d = devis({ sent_at: "2026-11-10T10:00:00Z", sent_version: 3, sent_channel: "email", positions: [poste("A", 10), { ...poste("B", 20), question }] });
  const premier = await ecarterQuestion(fauxClient(d), "q1", 3, 1);
  assert.deepEqual(premier, { message: "Question ignorée.", companyId: "c1", version: 3, empreinte: empreinteDesPostes(d.positions), poste: 1 });
  assert.equal("aConfirmer" in premier, false);
  assert.equal((d.positions as { question?: unknown }[])[1].question, undefined);
  // Second appui, l'écran pas encore relu : la même réponse, rien d'écrit en plus.
  const second = await ecarterQuestion(fauxClient(d), "q1", 3, 1);
  assert.deepEqual(second, premier);
  assert.equal(d.version, 3);
});

test("prix d'un poste : la même limite par unité que la bibliothèque et l'offre (10 000 000 CHF), à la saisie comme à l'enregistrement", async () => {
  const { lirePrix } = await import("./postes");
  const { lirePostesSaisis } = await import("./enregistrer");
  const { PRIX_UNITAIRE_MAX } = await import("@/estimates/numbers");
  assert.deepEqual(lirePrix(PRIX_UNITAIRE_MAX), { prix: PRIX_UNITAIRE_MAX });
  assert.deepEqual(lirePrix(PRIX_UNITAIRE_MAX + 1), { error: "Prix trop élevé : 10 000 000 CHF au plus par unité. Vérifiez le montant." });
  const ligne = (prix: number) => [{ origin: null, designation: "Forfait (Essai)", quantity: "1", unit: "forfait", unit_price: String(prix) }];
  assert.ok("positions" in lirePostesSaisis(ligne(PRIX_UNITAIRE_MAX), []));
  assert.deepEqual(lirePostesSaisis(ligne(PRIX_UNITAIRE_MAX + 1), []), { error: "Prix trop élevé pour « Forfait (Essai) » : 10 000 000 CHF au plus par unité. Vérifiez le montant." });
});

test("F : « Poste retiré » puis « Annuler » remet le poste tel qu'il était (place, article, marque de l'IA), jamais un poste neuf", async () => {
  process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  const { avecLePosteRemis, lireJetonDuPosteRetire } = await import("./poste-retire");
  const { remettreUnPoste, retirerUnPoste } = await import("./retrait");
  const lu: QuotePosition = { ...poste("Faïence (Essai)", 45), matched_item_id: "a20", item_label: "Faïence murale (Essai)", confidence: "moyenne", source: "Plan A1" };
  const d = devis({ positions: [poste("A", 10), lu, poste("C", 5)] });
  const avant = structuredClone(d.positions);
  // Le vrai chemin : le retrait (retirerLePoste) écrit la version 4 et rend le jeton, qui porte la version écrite.
  const retire = await retirerUnPoste(fauxClient(d), "q1", { version: 3, poste: 1 });
  assert.deepEqual([retire.message, retire.companyId, d.version], ["Poste retiré du devis.", "c1", 4]);
  const jeton = retire.annulation;
  assert.ok(jeton);
  const retrait = lireJetonDuPosteRetire(jeton, "q1");
  assert.deepEqual([retrait?.version, retrait?.rang], [4, 1]);
  // « Annuler » avec ce jeton, tel quel : le même poste, à la même place, avec son article et sa marque ; version 5.
  assert.deepEqual(await remettreUnPoste(fauxClient(d), "q1", { annulation: jeton }), { message: "Poste remis à sa place.", companyId: "c1" });
  assert.deepEqual(d.positions, avant);
  assert.equal(d.version, 5);
  // Une seconde fois avec le même jeton : le devis a changé depuis le retrait, refusé, rien n'est écrit.
  assert.deepEqual(await remettreUnPoste(fauxClient(d), "q1", { annulation: jeton }), { error: "le devis a changé depuis. Ajoutez le poste à nouveau." });
  assert.equal(d.version, 5);
  assert.deepEqual(await remettreUnPoste(fauxClient(d), "q2", { annulation: jeton }), { error: "le poste ne peut plus être remis. Ajoutez-le à nouveau." });
  // Un jeton changé, ou celui d'un autre devis, ne se lit pas.
  assert.equal(lireJetonDuPosteRetire(jeton, "q2"), null);
  assert.equal(lireJetonDuPosteRetire(`${jeton.slice(0, -4)}AAAA`, "q1"), null);
  assert.equal(lireJetonDuPosteRetire("pas un jeton", "q1"), null);
  // Plus court qu'à la retraite : le poste va à la fin, jamais hors de la liste.
  assert.deepEqual(avecLePosteRemis([poste("A", 1)], 5, lu).map((p) => p.designation), ["A", "Faïence (Essai)"]);
  // L'action rend le jeton et ne touche jamais la bibliothèque de prix.
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const actions = readFileSync(join(process.cwd(), "src/app/(app)/_devis/actions.ts"), "utf8");
  const remettre = actions.slice(actions.indexOf("export async function remettreLePoste("), actions.indexOf("export async function remettreLePoste(") + 1500);
  assert.doesNotMatch(remettre, /price_items/);
  // Les actions passent par ce chemin testé ; le jeton n'est plus fabriqué à côté (« input.version + 1 »).
  assert.match(actions, /await retirerUnPoste\(supabase, quoteId, input\)/);
  assert.match(actions, /await remettreUnPoste\(supabase, quoteId, input\)/);
  assert.doesNotMatch(actions, /input\.version \+ 1/);
  assert.doesNotMatch(readFileSync(join(process.cwd(), "src/quotes/retrait.ts"), "utf8"), /price_items/);
});

test("un enregistrement sans changement ne crée pas de version (« Pour ce devis » tel quel, le même prix), même chez le client", async () => {
  const { reglerLeDevis } = await import("./postes");
  // Chez le client : rien ne change, donc ni version ni avertissement « Ce devis est chez le client ».
  const d = devis({ positions: [poste("A", 100)], discount_kind: "pourcent", discount_value: "10", intro_text: "Bonjour (Essai)", sent_at: "2026-11-16T10:00:00Z", sent_version: 3, sent_channel: "email" });
  const r = await reglerLeDevis(fauxClient(d), "q1", 3, { rabais: { sorte: "pourcent", valeur: 10 }, introduction: "Bonjour (Essai)" });
  assert.deepEqual(r, { message: "Devis mis à jour.", companyId: "c1", inchange: true, version: 3 });
  assert.equal(d.version, 3);
  const prix = await corrigerLesPostes(fauxClient(d), "q1", 3, (p) => ({ positions: p, message: "Prix enregistré." }));
  assert.deepEqual([prix.inchange, d.version], [true, 3]);
  // Un vrai changement écrit toujours (et demande d'abord, chez le client).
  assert.equal((await reglerLeDevis(fauxClient(d), "q1", 3, { rabais: { sorte: "pourcent", valeur: 12 }, introduction: "Bonjour (Essai)" })).aConfirmer, true);
});
