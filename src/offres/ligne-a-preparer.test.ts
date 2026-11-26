import assert from "node:assert/strict";
import { test } from "node:test";
import { ligneAPreparerPossible, MARGE_HORLOGE_MS } from "./ligne-a-preparer";

// Mercredi 25 novembre 2026, 10 h à Zurich (9 h UTC).
const MAINTENANT = new Date("2026-11-25T09:00:00.000Z");
const offre = (o: Partial<{ kind: string; status: string; depose_le: string | null }> = {}) => ({ kind: "offre", status: "brouillon", depose_le: null, ...o });
const DANS_DIX_JOURS = "2026-12-05T11:00:00.000Z";

test("offre ouverte, délai à venir : on lit (brouillon, prête, questions parties)", () => {
  assert.equal(ligneAPreparerPossible(offre(), DANS_DIX_JOURS, true, MAINTENANT), true);
  assert.equal(ligneAPreparerPossible(offre({ status: "pret" }), DANS_DIX_JOURS, true, MAINTENANT), true);
  // « envoye » : les questions sont parties, l'offre n'est pas remise ; la base garde la ligne (status <> 'ignore').
  assert.equal(ligneAPreparerPossible(offre({ status: "envoye" }), DANS_DIX_JOURS, true, MAINTENANT), true);
});

test("offre déposée : pas de lecture, quel que soit le délai ou le résultat", () => {
  assert.equal(ligneAPreparerPossible(offre({ depose_le: "2026-11-20T08:00:00.000Z" }), DANS_DIX_JOURS, true, MAINTENANT), false);
  assert.equal(ligneAPreparerPossible(offre({ status: "envoye", depose_le: "2026-11-20T08:00:00.000Z" }), DANS_DIX_JOURS, true, MAINTENANT), false);
});

test("offre écartée (« ignore ») : pas de lecture", () => {
  assert.equal(ligneAPreparerPossible(offre({ status: "ignore" }), DANS_DIX_JOURS, true, MAINTENANT), false);
});

test("délai passé ou inconnu : pas de lecture ; illisible : on lit", () => {
  assert.equal(ligneAPreparerPossible(offre(), "2026-11-24T11:00:00.000Z", true, MAINTENANT), false);
  assert.equal(ligneAPreparerPossible(offre(), null, true, MAINTENANT), false);
  assert.equal(ligneAPreparerPossible(offre(), "pas une date", true, MAINTENANT), true);
});

test("délai aujourd'hui : un instant, pas un jour de Zurich", () => {
  // Remise aujourd'hui à 12 h (Zurich) : il est 10 h, la ligne existe encore.
  assert.equal(ligneAPreparerPossible(offre(), "2026-11-25T11:00:00.000Z", true, MAINTENANT), true);
  // Remise aujourd'hui à 8 h (Zurich) : passée de deux heures, plus de ligne, même si c'est le même jour.
  assert.equal(ligneAPreparerPossible(offre(), "2026-11-25T07:00:00.000Z", true, MAINTENANT), false);
  // Remise aujourd'hui à minuit (début du jour, à Zurich) : passée.
  assert.equal(ligneAPreparerPossible(offre(), "2026-11-24T23:00:00.000Z", true, MAINTENANT), false);
});

test("à la limite : l'horloge de la base peut retarder, on lit dans la marge", () => {
  const juste = new Date(MAINTENANT.getTime() - MARGE_HORLOGE_MS + 1000).toISOString();
  const au_dela = new Date(MAINTENANT.getTime() - MARGE_HORLOGE_MS - 1000).toISOString();
  assert.equal(ligneAPreparerPossible(offre(), juste, true, MAINTENANT), true);
  assert.equal(ligneAPreparerPossible(offre(), MAINTENANT.toISOString(), true, MAINTENANT), true);
  assert.equal(ligneAPreparerPossible(offre(), au_dela, true, MAINTENANT), false);
});

test("pas d'offre, une lettre de prise de contact, une entreprise désactivée : pas de lecture", () => {
  assert.equal(ligneAPreparerPossible(null, DANS_DIX_JOURS, true, MAINTENANT), false);
  assert.equal(ligneAPreparerPossible(offre({ kind: "prise_de_contact" }), DANS_DIX_JOURS, true, MAINTENANT), false);
  assert.equal(ligneAPreparerPossible(offre(), DANS_DIX_JOURS, false, MAINTENANT), false);
});

// La règle d'ici recopie une condition de la base. Ce test lit la dernière migration qui définit lettres_et_offres : si la
// condition de la famille « offres à préparer » change un jour, il échoue et oblige à revoir ligneAPreparerPossible (sinon
// l'écran de l'offre cesserait de lire une ligne que la base rend, sans que rien le signale).
test("la condition de la base est toujours celle que la règle recopie", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const dossier = "supabase/migrations";
  const definitions = readdirSync(dossier)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => ({ f, sql: readFileSync(`${dossier}/${f}`, "utf8") }))
    .filter(({ sql }) => /create (or replace )?function public\.lettres_et_offres\(/i.test(sql));
  const derniere = definitions.at(-1);
  assert.ok(derniere, "aucune migration ne définit lettres_et_offres");
  const debut = derniere.sql.search(/create (or replace )?function public\.lettres_et_offres\(/i);
  const corps = derniere.sql.slice(debut, derniere.sql.indexOf("$function$;", debut));
  const famille = corps.indexOf("select 'offres_a_preparer'");
  assert.ok(famille >= 0, `${derniere.f} : famille offres_a_preparer absente`);
  const condition = corps.slice(famille, corps.indexOf("union all", famille)).replace(/\s+/g, " ");
  assert.ok(
    condition.includes("from d where d.kind = 'offre' and d.status <> 'ignore' and d.depose_le is null and d.offer_deadline > now() and d.garde "),
    `${derniere.f} : la condition des offres à préparer a changé — revoir ligneAPreparerPossible. Lu : ${condition}`,
  );
  // d.offer_deadline est le délai du chantier (projects), et seules les entreprises actives entrent.
  assert.ok(/select o\.\*,[^;]*?p\.offer_deadline,/.test(corps), `${derniere.f} : d.offer_deadline ne vient plus de projects`);
  assert.ok(corps.includes("where c.is_active and"), `${derniere.f} : la condition « entreprise active » a changé`);
});
