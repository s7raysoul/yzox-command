import assert from "node:assert/strict";
import { test } from "node:test";
import { crochetRestant } from "./crochets";
import { PAS_PAR_EMAIL_RELANCE, envoyerRelanceDeLaLettre, relanceDeLaLettre } from "./relancer";

// Relancer depuis l'écran de la lettre (lot 4), avec un faux client : aucun envoi (seuls des refus vont jusqu'à sendFollowUp).

type Ligne = Record<string, unknown>;
const ENTREPRISE = { id: "c1", name: "(Essai) Entreprise", legal_name: null, signature: null, signatory_name: null, signatory_role: null, phone: null, website: null };

function fauxClient(tables: Record<string, Ligne[]>) {
  return {
    // La décision du Tri (tri_decision_de) : le chantier n'est pas écarté.
    rpc: async () => ({ data: [], error: null }),
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      const lignes = () => (tables[table] ?? []).filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        order: () => b,
        limit: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        maybeSingle: async () => ({ data: lignes()[0] ?? null, error: null }),
      };
      return b;
    },
  } as never;
}

const lettre = (plus: Ligne = {}) => ({ id: "d1", status: "envoye", channel: "email", sent_via: "app", next_action_on: "2026-11-26", company_id: "c1", companies: ENTREPRISE, ...plus });
const relance = (plus: Ligne = {}) => ({
  id: "f1",
  draft_id: "d1",
  status: "a_valider",
  subject: "Relance : (Essai) Villa",
  body: "Madame, Monsieur,\n\nNous revenons vers vous.",
  recipient_email: "bureau@example.invalid",
  reason: "sans_reponse",
  created_at: "2026-11-26T05:00:00Z",
  ...plus,
});

test("la relance proposée : son texte, sa date ; par e-mail seulement pour une lettre partie par e-mail ; le lien quand l'envoi n'est pas réglé", async () => {
  const r = await relanceDeLaLettre(fauxClient({ offer_drafts: [lettre()], follow_ups: [relance()] }), "d1", () => true);
  assert.ok(!("error" in r));
  assert.deepEqual([r.relance?.id, r.relance?.objet, r.relanceLe, r.parEmail, r.raison, r.lienMessagerie], ["f1", "Relance : (Essai) Villa", "2026-11-26", true, null, null]);
  const sansEnvoi = await relanceDeLaLettre(fauxClient({ offer_drafts: [lettre()], follow_ups: [relance()] }), "d1", () => false);
  assert.ok(!("error" in sansEnvoi) && sansEnvoi.lienMessagerie?.href.startsWith("mailto:bureau@example.invalid?subject="));
  const poste = await relanceDeLaLettre(fauxClient({ offer_drafts: [lettre({ channel: "courrier", sent_via: "courrier" })], follow_ups: [relance()] }), "d1", () => false);
  assert.ok(!("error" in poste));
  assert.deepEqual([poste.parEmail, poste.raison, poste.lienMessagerie], [false, PAS_PAR_EMAIL_RELANCE, null]);
  const aucune = await relanceDeLaLettre(fauxClient({ offer_drafts: [lettre()], follow_ups: [] }), "d1", () => true);
  assert.ok(!("error" in aucune) && aucune.relance === null);
  assert.deepEqual(await relanceDeLaLettre(fauxClient({ offer_drafts: [lettre({ status: "pret" })], follow_ups: [] }), "d1", () => true), { error: "Cette lettre n'est pas encore partie : rien à relancer." });
});

test("envoyer la relance : seulement celle de cette lettre, sans crochet ; une lettre par la poste est refusée par le chemin existant", async () => {
  assert.deepEqual(await envoyerRelanceDeLaLettre(fauxClient({ follow_ups: [relance({ draft_id: "autre" })] }), "d1", "f1"), { error: "Relance introuvable." });
  // Le refus des crochets est fait par sendFollowUp, sur le texte qu'il lit (avec la lettre partie par e-mail).
  const parEmail = { offer_drafts: { status: "envoye", channel: "email", sent_via: "app", companies: ENTREPRISE }, quotes: null, quote_id: null };
  assert.deepEqual(await envoyerRelanceDeLaLettre(fauxClient({ follow_ups: [relance({ ...parEmail, body: "Texte [Téléphone]" })] }), "d1", "f1"), { error: crochetRestant("[Téléphone]") });
  // C1 : dans une relance de lettre, « [lien d'acceptation] » partirait tel quel : refusé.
  assert.deepEqual(
    await envoyerRelanceDeLaLettre(fauxClient({ follow_ups: [relance({ ...parEmail, body: "Voici le lien : [lien d'acceptation]" })] }), "d1", "f1"),
    { error: crochetRestant("[lien d'acceptation]") },
  );
  // sendFollowUp lit la relance avec sa lettre : partie par la poste, il refuse (aucun e-mail).
  const tables = { follow_ups: [relance({ offer_drafts: { status: "envoye", channel: "courrier", sent_via: "courrier", companies: ENTREPRISE }, quotes: null, quote_id: null })] };
  assert.deepEqual(await envoyerRelanceDeLaLettre(fauxClient(tables), "d1", "f1"), { error: "Cette lettre est partie par la poste : relancez par courrier ou par téléphone, pas par e-mail." });
});
