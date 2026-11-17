import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ceQuiSeraPerdu, refusDeRefaire } from "./refaire";
import { ENVOI_EN_COURS } from "./texte-envoi";

// « Refaire avec l'IA » (lot 8, point 4) : jamais sur une lettre partie, une offre déposée, un envoi en cours ; jamais deux fois.

const ouverte = { kind: "prise_de_contact", status: "brouillon", sent_at: null, send_error: null, depose_le: null };

test("refaire avec l'IA : une lettre ou une offre ouverte se refait ; partie, déposée, en cours d'envoi ou déjà en rédaction, non", () => {
  assert.equal(refusDeRefaire(ouverte, false), null);
  assert.equal(refusDeRefaire({ ...ouverte, kind: "offre", status: "pret" }, false), null);
  assert.match(refusDeRefaire({ ...ouverte, status: "envoye", sent_at: "2026-11-17T08:00:00Z" }, false) ?? "", /partie/);
  assert.match(refusDeRefaire({ ...ouverte, sent_at: "2026-11-17T08:00:00Z" }, false) ?? "", /partie/);
  assert.match(refusDeRefaire({ ...ouverte, kind: "offre", depose_le: "2026-11-17T08:00:00Z" }, false) ?? "", /déposée/);
  assert.match(refusDeRefaire({ ...ouverte, send_error: ENVOI_EN_COURS }, false) ?? "", /envoi/);
  assert.match(refusDeRefaire({ ...ouverte, status: "ignore" }, false) ?? "", /mise de côté/);
  assert.match(refusDeRefaire(ouverte, true) ?? "", /déjà en cours/);
  assert.match(refusDeRefaire(null, false) ?? "", /pas encore préparée/);
});

test("refaire avec l'IA : la confirmation dit ce qui sera perdu et ce qui est gardé", () => {
  assert.match(ceQuiSeraPerdu("prise_de_contact"), /corrections faites à la main seront perdues/);
  assert.match(ceQuiSeraPerdu("prise_de_contact"), /Un destinataire corrigé à la main est gardé\./);
  assert.match(ceQuiSeraPerdu("offre"), /L'adresse de l'adjudicateur corrigée à la main est gardée\./);
  // « Personne n'a répondu » et sa date de rappel ne sont plus effacés par « Refaire » : la confirmation ne dit pas le contraire.
  for (const k of ["prise_de_contact", "offre"]) assert.doesNotMatch(ceQuiSeraPerdu(k), /rappel|répondu|relance/i);
});

test("refaire avec l'IA : l'action passe par refaireSur (son comportement : refaire-serveur.test.ts) ; la tâche passe « refaire » à createDraft", () => {
  const action = readFileSync("src/app/(app)/_lettres/refaire-actions.ts", "utf8");
  assert.match(action, /refaireSur\(supabase, \{ projectId, companyId, lancer: \(p\) => startJob\("draft", p, user\.id\) \}\)/);
  const run = readFileSync("src/jobs/run.ts", "utf8");
  assert.match(run, /payload\.refaire \? \{ refaire: true \} : \{ replaceSent: true \}/);
  assert.match(run, /payload\.refaire && \(await uneAutreRedaction\(/);
});

test("le menu ⋯ de la lettre et de l'offre propose « Refaire avec l'IA » ; celui de la lettre, « Ne pas l'envoyer »", () => {
  const lettre = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/lettre/[companyId]/ecran-lettre.tsx", "utf8");
  const offre = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/offre/[companyId]/ecran-offre.tsx", "utf8");
  assert.ok(lettre.includes('titre="Refaire avec l\'IA"'));
  assert.ok(lettre.includes('titre="Ne pas l\'envoyer"'));
  assert.match(lettre, /annuler: async \(\) => \{\s*const repris = await reprendreLettre\(d\.draftId, avant\)/);
  assert.ok(offre.includes('titre="Refaire avec l\'IA"'));
  assert.match(offre, /d\.draftId && !d\.depot && \(d\.statut === "brouillon" \|\| d\.statut === "pret"\)/);
});
