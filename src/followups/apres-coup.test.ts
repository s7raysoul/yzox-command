import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { clientLot } from "@/offers/client-lot-essai";
import { APRES_COUP, relancePlusAValider } from "./apres-coup";
import { ecarterUneRelance } from "./ecarter";
import { corrigerUneRelance, refusApresCoup } from "./send";

// Une seule règle, côté serveur et côté écran : les refus « après coup » (la relance n'est plus à valider au moment d'écrire)
// sortent de APRES_COUP, et relancePlusAValider les reconnaît. Faux client, aucune base.

const correction = { subject: "Votre devis", body: "Bonjour", recipient_email: "client@exemple.ch" };

test("le serveur rend les refus après coup de APRES_COUP, et l'écran les reconnaît tous", async () => {
  const cas: [string, Record<string, unknown>[], string][] = [
    ["corriger une relance disparue", [], APRES_COUP.introuvable],
    ["corriger une relance écartée", [{ id: "f1", status: "ignore" }], APRES_COUP.ecartee],
    ["corriger une relance partie", [{ id: "f1", status: "envoye" }], APRES_COUP.texteDejaParti],
    ["corriger une relance dans un autre état", [{ id: "f1", status: "autre" }], APRES_COUP.changee],
  ];
  for (const [nom, follow_ups, attendu] of cas) {
    const r = await corrigerUneRelance(clientLot({ follow_ups }) as never, "f1", correction);
    assert.deepEqual(r, { error: attendu }, nom);
    assert.equal(relancePlusAValider("error" in r ? r.error : null), true, nom);
  }
  const ecartee = await ecarterUneRelance(clientLot({ follow_ups: [{ id: "f1", draft_id: null, status: "envoye" }] }) as never, "f1", "2026-11-17");
  assert.deepEqual(ecartee, { error: APRES_COUP.ecarterDejaParti });
  assert.equal(relancePlusAValider(ecartee.error), true);
  assert.equal(await refusApresCoup(clientLot({ follow_ups: [{ id: "f1", status: "envoye" }] }) as never, "f1", APRES_COUP.dejaNoteePartie), APRES_COUP.dejaNoteePartie);
});

test("aucune de ces phrases n'est recopiée ailleurs : le serveur et l'écran lisent la même source", () => {
  const lire = (chemin: string) => readFileSync(fileURLToPath(new URL(chemin, import.meta.url)), "utf8");
  const fichiers = [
    "./send.ts",
    "./ecarter.ts",
    "../offers/relancer.ts",
    "../app/(app)/_lettres/relance-actions.ts",
    "../app/(app)/_lettres/actions.ts",
    "../app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/envoi.tsx",
    "../app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/relance-vue.tsx",
    "../app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/ecran-devis.tsx",
    "../app/(app)/(plein-ecran)/chantiers/[id]/relance-proposee.tsx",
    "../app/(app)/(plein-ecran)/chantiers/[id]/relance-gestes.ts",
  ];
  for (const f of fichiers) {
    const texte = lire(f);
    for (const phrase of Object.values(APRES_COUP)) assert.ok(!texte.includes(JSON.stringify(phrase)), `${f} recopie « ${phrase} »`);
  }
  // Le serveur s'en sert, l'écran aussi.
  assert.match(lire("./send.ts"), /import \{ APRES_COUP \} from "\.\/apres-coup";/);
  assert.match(lire("./ecarter.ts"), /APRES_COUP\.ecarterDejaParti/);
  assert.match(lire("../app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/envoi.tsx"), /import \{ suiteDuRefus \} from "@\/followups\/apres-coup";/);
  // La relance d'une lettre ou d'une offre aussi.
  assert.match(lire("../app/(app)/(plein-ecran)/chantiers/[id]/relance-gestes.ts"), /import \{ relancePlusAValider, sansRechargez \} from "@\/followups\/apres-coup";/);
  // Un module pur : rien du serveur (un écran client l'importe).
  assert.doesNotMatch(lire("./apres-coup.ts"), /^import /m);
});

test("la réservation refusée dite à l'écran : une phrase qui ne se contredit pas ; celle du serveur ne change pas", async () => {
  const { RESERVATION_REFUSEE_A_L_ECRAN, sansRechargez } = await import("./apres-coup");
  assert.equal(sansRechargez(APRES_COUP.reservationRefusee), RESERVATION_REFUSEE_A_L_ECRAN);
  assert.doesNotMatch(RESERVATION_REFUSEE_A_L_ECRAN, /peut-être parti/);
  assert.doesNotMatch(RESERVATION_REFUSEE_A_L_ECRAN, /rechargez/i);
  assert.equal(APRES_COUP.reservationRefusee, "La relance a changé entre-temps (un envoi est peut-être parti) : rechargez la page. Rien n'est parti.");
  // Les autres phrases : seulement sans « rechargez la page ».
  assert.equal(sansRechargez(APRES_COUP.ecartee), "Cette relance a été écartée.");
  assert.equal(sansRechargez(APRES_COUP.texteDejaParti), APRES_COUP.texteDejaParti);
  // La relance d'une lettre ou d'une offre dit la même phrase (messageApres passe par sansRechargez).
  const { messageApres } = await import("../app/(app)/(plein-ecran)/chantiers/[id]/relance-gestes");
  assert.deepEqual(messageApres({ error: APRES_COUP.reservationRefusee }, "x"), { texte: RESERVATION_REFUSEE_A_L_ECRAN, erreur: true });
});
