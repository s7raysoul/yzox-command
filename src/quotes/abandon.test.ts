import assert from "node:assert/strict";
import { test } from "node:test";
import { abandonnerDevis, annulerAbandon } from "./abandon";
import { DEVIS_SIGNE } from "./garde-envoi";

const Q = "44444444-4444-4444-8444-444444444444";
type Ligne = Record<string, unknown>;
function fausseBase(devis: Ligne) {
  return {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const vises = () => (table === "quotes" ? [devis] : []).filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        is: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        update: (v: Ligne) => ((valeurs = v), b),
        maybeSingle: async () => ({ data: vises()[0] ? { ...vises()[0] } : null, error: null }),
        then: (r: (x: unknown) => unknown) => {
          const v = vises();
          if (valeurs) for (const l of v) Object.assign(l, valeurs);
          return Promise.resolve({ data: v.map((l) => ({ ...l })), error: null }).then(r);
        },
      };
      return b;
    },
  } as never;
}

const envoye = (): Ligne => ({
  id: Q, company_id: "c1", status: "done", outcome: "devis", outcome_updated_at: "2026-11-10T10:00:00Z", outcome_note: "Note interne (Essai)", outcome_amount: 2098.35,
  lost_reason: null, next_action_on: "2026-11-20", accepted_at: null,
});

test("abandonner un devis envoyé : perdu, raison gardée, plus de relance ; la note et le montant du suivi ne bougent pas ; « Annuler » remet tout", async () => {
  const d = envoye();
  const r = await abandonnerDevis(fausseBase(d), Q, "  Le client a choisi un autre carreleur (Essai)  ");
  assert.ok("avant" in r);
  assert.deepEqual([d.outcome, d.lost_reason, d.next_action_on, d.outcome_note, d.outcome_amount], ["perdu", "Le client a choisi un autre carreleur (Essai)", null, "Note interne (Essai)", 2098.35]);
  assert.deepEqual(await annulerAbandon(fausseBase(d), Q, r.avant), { companyId: "c1" });
  assert.deepEqual([d.outcome, d.outcome_updated_at, d.lost_reason, d.next_action_on], ["devis", "2026-11-10T10:00:00Z", null, "2026-11-20"]);
});

test("abandonner : refusé pour un devis signé ou déjà perdu ; annulation refusée si le devis a changé", async () => {
  assert.deepEqual(await abandonnerDevis(fausseBase({ ...envoye(), accepted_at: "2026-11-12T10:00:00Z", outcome: "gagne" }), Q), { error: DEVIS_SIGNE });
  assert.deepEqual(await abandonnerDevis(fausseBase({ ...envoye(), outcome: "perdu" }), Q), { error: "Ce devis est déjà classé perdu." });
  const avant = { outcome: "devis", date: null, raison: null, prochaine: null };
  assert.deepEqual(await annulerAbandon(fausseBase(envoye()), Q, avant), { error: "Ce devis a changé entre-temps : rien n'a été annulé." });
  assert.deepEqual(await annulerAbandon(fausseBase(envoye()), Q, { ...avant, outcome: "gagne" }), { error: "Annulation impossible." });
});

test("abandonner un devis pas encore envoyé, puis « Le remettre en cours » : il revient À finir ; un devis parti revient Envoyé", async () => {
  const { remettreDevisEnCours } = await import("./abandon");
  const pasEnvoye: Ligne = { ...envoye(), outcome: null, sent_at: null, next_action_on: null };
  const r = await abandonnerDevis(fausseBase(pasEnvoye), Q, "Le client a renoncé (Essai)");
  assert.ok("avant" in r);
  assert.equal(pasEnvoye.outcome, "perdu");
  assert.deepEqual(await remettreDevisEnCours(fausseBase(pasEnvoye), Q), { companyId: "c1", envoye: false });
  assert.deepEqual([pasEnvoye.outcome, pasEnvoye.lost_reason], [null, null]);

  // Déjà parti par un lien valable jusqu'au 17 décembre : la relance est reprévue comme à l'envoi (deux jours avant).
  const parti: Ligne = { ...envoye(), outcome: "perdu", lost_reason: "Trop cher (Essai)", sent_at: "2026-11-10T10:00:00Z", sent_channel: "lien", accept_until: "2026-12-17", next_action_on: null };
  assert.deepEqual(await remettreDevisEnCours(fausseBase(parti), Q, "2026-11-17"), { companyId: "c1", envoye: true });
  assert.deepEqual([parti.outcome, parti.lost_reason, parti.next_action_on], ["devis", null, "2026-12-15"]);

  assert.deepEqual(await remettreDevisEnCours(fausseBase({ ...envoye(), outcome: "devis" }), Q), { error: "Ce devis n'est pas classé perdu." });
  assert.deepEqual(await remettreDevisEnCours(fausseBase({ ...envoye(), outcome: "perdu", accepted_at: "2026-11-12T10:00:00Z" }), Q), { error: DEVIS_SIGNE });
});

test("remis en cours, la relance d'un devis parti suit la règle de l'envoi : fin de validité du lien, sinon cinq jours", async () => {
  const { remettreDevisEnCours } = await import("./abandon");
  const { prochaineRelanceDuDevis, quoteNextAction } = await import("./prochaine-relance");
  const mainPropre: Ligne = { ...envoye(), outcome: "perdu", sent_at: "2026-11-10T10:00:00Z", sent_channel: "main_propre", accept_until: "2026-12-17", next_action_on: null };
  await remettreDevisEnCours(fausseBase(mainPropre), Q, "2026-11-17");
  assert.equal(mainPropre.next_action_on, "2026-11-22");
  // Validité passée : demain, jamais avant.
  assert.equal(prochaineRelanceDuDevis("2026-11-17", { sent_at: "x", sent_channel: "email", accept_until: "2026-11-10" }), "2026-11-18");
  assert.equal(quoteNextAction("2026-11-17", null), "2026-11-22");
  // L'envoi prend la même règle (une seule fonction).
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const send = readFileSync(join(process.cwd(), "src/quotes/send.ts"), "utf8");
  assert.match(send, /import \{ quoteNextAction \} from "\.\/prochaine-relance";/);
  assert.doesNotMatch(send, /function quoteNextAction\(/);
});
