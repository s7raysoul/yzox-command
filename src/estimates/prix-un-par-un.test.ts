import assert from "node:assert/strict";
import { test } from "node:test";
import { jetonLu } from "./bordereau-serveur";
import { clientEssai } from "./client-essai";
import { PRIX_APRES_LE_OUI } from "./apercu";
import { CHIFFRAGE_REFAIT } from "./saisie";
import { OFFRE_DEPOSEE_CHIFFRAGE } from "./run";
import { enregistrerUnPrix, PRIX_CHANGE_AILLEURS, PRIX_GARDE } from "./prix-un-par-un";

// Un prix gardé en quittant sa case (tour 14, point 4) : faux client, prix inventés ; aucune base.

type Ligne = Record<string, unknown>;
const ID = "e1";
const poste = (row: number, unit_price: number | null, plus: Ligne = {}) => ({ row, feuille_rang: 1, feuille: "CFC 281", position: `281.${row}`, description: "[Essai] Poste", unit: "m2", quantity: 10, unit_price, total: unit_price === null ? null : unit_price * 10, ...plus });

function monde(plus: { confirmation?: unknown; depose?: boolean; status?: string } = {}) {
  const estimate: Ligne = {
    id: ID,
    project_id: "p1",
    company_id: "c1",
    status: plus.status ?? "done",
    positions: [poste(2, 10), poste(3, null, { prix_repris: true, quantite_avant: 8 })],
    total: 100,
    updated_at: "v0",
    confirmation: plus.confirmation ?? null,
  };
  const tables: Record<string, Ligne[]> = {
    estimates: [estimate],
    offer_drafts: [{ project_id: "p1", company_id: "c1", kind: "offre", depose_le: plus.depose ? "2026-11-16T12:00:00.000Z" : null }],
  };
  return { client: clientEssai(tables) as never, estimate };
}

test("tour 14, point 4 : un prix gardé en quittant sa case — la ligne et le total recalculés, une nouvelle version pour le prix suivant", async () => {
  const { client, estimate } = monde();
  const r = await enregistrerUnPrix(client, { estimateId: ID, cle: "1-3", valeur: "12.50", avant: null, version: "v0" });
  assert.ok(!("error" in r), JSON.stringify(r));
  assert.deepEqual([r.prix, r.totalLigne, r.total, r.apresUnOui, r.message], [12.5, 125, 225, false, PRIX_GARDE]);
  assert.notEqual(r.version, "v0");
  assert.equal(r.version, estimate.updated_at);
  const p3 = (estimate.positions as Ligne[])[1];
  // Le même calcul que le formulaire entier : saisi à la main, plus « repris ».
  assert.deepEqual([p3.unit_price, p3.total, p3.edited, "prix_repris" in p3, "quantite_avant" in p3], [12.5, 125, true, false, false]);
  // Le prix suivant avec la nouvelle version ; un prix inchangé n'écrit rien et garde la version.
  const r2 = await enregistrerUnPrix(client, { estimateId: ID, cle: "1-2", valeur: "", avant: 10, version: r.version });
  assert.ok(!("error" in r2));
  assert.deepEqual([r2.prix, r2.totalLigne, r2.total], [null, null, 125]);
  const meme = await enregistrerUnPrix(client, { estimateId: ID, cle: "1-3", valeur: "12,50", avant: 12.5, version: r2.version });
  assert.ok(!("error" in meme));
  assert.equal(meme.version, r2.version);
  // Les refus de lecture : les mêmes que le formulaire.
  assert.match(((await enregistrerUnPrix(client, { estimateId: ID, cle: "1-3", valeur: "-3", avant: 12.5, version: r2.version })) as { error: string }).error, /Prix invalide pour la position 281\.3/);
  assert.match(((await enregistrerUnPrix(client, { estimateId: ID, cle: "1-3", valeur: "1.00001", avant: 12.5, version: r2.version })) as { error: string }).error, /4 décimales au plus/);
  assert.deepEqual(await enregistrerUnPrix(client, { estimateId: ID, cle: "9-9", valeur: "1", avant: null, version: r2.version }), { error: CHIFFRAGE_REFAIT });
});

test("tour 14, point 4 : une autre version — écrit si CE poste n'a pas bougé, refusé sinon ; un chiffrage en cours ou une offre déposée refusent", async () => {
  const { client, estimate } = monde();
  // Deux prix tapés vite : le second part avec l'ancienne version, mais sur un autre poste : il est gardé.
  const a = await enregistrerUnPrix(client, { estimateId: ID, cle: "1-2", valeur: "11", avant: 10, version: "v0" });
  const b = await enregistrerUnPrix(client, { estimateId: ID, cle: "1-3", valeur: "7", avant: null, version: "v0" });
  assert.ok(!("error" in a) && !("error" in b));
  assert.deepEqual((estimate.positions as Ligne[]).map((p) => p.unit_price), [11, 7]);
  assert.equal(estimate.total, 180);
  // Le même poste changé ailleurs entre-temps : rien n'est écrit, c'est dit.
  assert.deepEqual(await enregistrerUnPrix(client, { estimateId: ID, cle: "1-2", valeur: "99", avant: 10, version: "v0" }), { error: PRIX_CHANGE_AILLEURS });
  assert.equal((estimate.positions as Ligne[])[0].unit_price, 11);
  assert.deepEqual(await enregistrerUnPrix(monde({ status: "processing" }).client, { estimateId: ID, cle: "1-2", valeur: "1", avant: 10, version: "v0" }), { error: CHIFFRAGE_REFAIT });
  assert.deepEqual(await enregistrerUnPrix(monde({ depose: true }).client, { estimateId: ID, cle: "1-2", valeur: "1", avant: 10, version: "v0" }), { error: OFFRE_DEPOSEE_CHIFFRAGE });
});

test("tour 14, point 4 : après un oui, les oui restent (les prix n'en font pas partie) ; c'est dit, et le compte rendu est à relire (son jeton change)", async () => {
  const confirmation = { version: 1, empreinte: "a".repeat(64), lecture_lue_le: null, feuilles: [{ rang: 1, nom: "CFC 281", reponse: "oui", par: "u1", le: "2026-11-16T10:00:00.000000+00:00" }] };
  const { client, estimate } = monde({ confirmation });
  const avant = jetonLu(estimate as never);
  const r = await enregistrerUnPrix(client, { estimateId: ID, cle: "1-2", valeur: "15", avant: 10, version: "v0" });
  assert.ok(!("error" in r));
  assert.deepEqual([r.apresUnOui, r.message], [true, `${PRIX_GARDE} ${PRIX_APRES_LE_OUI}`]);
  assert.deepEqual(estimate.confirmation, confirmation, "le oui de la feuille reste");
  assert.notEqual(jetonLu(estimate as never), avant, "le compte rendu lu avant ne vaut plus : la route le refuse (PRIX_CHANGES)");
});
