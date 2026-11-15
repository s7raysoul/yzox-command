import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmerNonConfirmee, ecarterBrouillon, enregistrerBrouillon, renvoyerNonConfirmee } from "./brouillon";
import type { Transport } from "./send";
import { suivreEtatLu, type EtatLu } from "./etat-lu";
import { ENVOI_EN_COURS } from "./texte-envoi";

// L'éditeur d'une offre et les gestes du bandeau, avec un faux client (base en mémoire) et un faux transport : aucun e-mail
// ne part jamais d'un test. Une offre marquée « Envoi en cours » ne s'écrit ni ne part par l'éditeur (relecture 6, A1).

type Ligne = Record<string, unknown>;
const ID = "00000000-0000-4000-8000-0000000000d1";

let tic = 0;
/** Une date de modification toujours plus récente (comme now() à chaque écriture). */
const horodatage = () => new Date(Date.parse("2026-11-15T10:00:00.000Z") + ++tic * 1000).toISOString();

function fauxClient(brouillons: Ligne[], avantPremiereModif?: () => void) {
  let modifFaite = false;
  const client = {
    rpc() {
      return Promise.resolve({ data: [{ sendable: true, holes: 0 }], error: null });
    },
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const lignes = () => (table === "offer_drafts" ? brouillons : []);
      const b = {
        select: () => b,
        contains: () => b,
        limit: () => b,
        eq: (c: string, v: unknown) => (filtres.push((l) => l[c] === v), b),
        in: (c: string, v: unknown[]) => (filtres.push((l) => v.includes(l[c])), b),
        is: (c: string, v: unknown) => (filtres.push((l) => (l[c] ?? null) === v), b),
        update: (v: Ligne) => ((valeurs = v), b),
        maybeSingle: () => {
          const l = lignes().find((x) => filtres.every((f) => f(x)));
          return Promise.resolve({ data: l ? { ...l } : null, error: null });
        },
        then(resoudre: (r: { data: Ligne[]; error: null }) => unknown) {
          if (valeurs && !modifFaite) {
            modifFaite = true;
            avantPremiereModif?.();
          }
          const vises = lignes().filter((l) => filtres.every((f) => f(l)));
          // Comme le déclencheur de la base : chaque modification renouvelle updated_at.
          if (valeurs) for (const l of vises) Object.assign(l, { updated_at: horodatage() }, valeurs);
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  };
  return client as never;
}

const PROJET = { id: "p1", kind: "appel_offres", title: "[Essai] Salle", description: null };
const ENTREPRISE = { id: "c1", name: "[Essai] Entreprise", signature: null, signatory_name: null };
const RESERVEE = "2026-11-01T09:00:00.000Z";

function offre(extra: Ligne = {}): Ligne {
  return {
    id: ID,
    kind: "prise_de_contact",
    status: "pret",
    sent_at: null,
    send_error: null,
    content: { email_subject: "[Essai] Objet", email_body: "[Essai] Texte", questions: [] },
    recipient_email: "essai@example.invalid",
    project_id: "p1",
    company_id: "c1",
    outcome: null,
    next_action_on: null,
    updated_at: "2026-11-15T08:00:00.000Z",
    projects: PROJET,
    companies: ENTREPRISE,
    ...extra,
  };
}
const enCours = () => offre({ status: "envoye", sent_at: new Date().toISOString(), send_error: ENVOI_EN_COURS });
const nonConfirmee = () => offre({ status: "envoye", sent_at: RESERVEE, send_error: ENVOI_EN_COURS });

function formulaire(champs: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(champs)) f.set(k, v);
  return f;
}

/** Le formulaire tel que l'éditeur l'envoie : avec le statut et la date de modification lus à l'ouverture. */
function ouvert(l: Ligne, champs: Record<string, string>) {
  return formulaire({ statut_lu: String(l.status), modifie_le: String(l.updated_at), ...champs });
}

function transport(): { envoyer: Transport; envois: string[] } {
  const envois: string[] = [];
  return { envois, envoyer: async (_c, email) => void envois.push(email.to) };
}

test("éditeur pendant un envoi en cours : « Prêt » puis « Renvoyer » refusé, rien d'écrit, aucun second e-mail (A1 a)", async () => {
  const lignes = [enCours()];
  const avant = { ...lignes[0] };
  const t = transport();
  const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, ouvert(lignes[0], { intent: "resend", status: "pret", email_body: "[Essai] Changé" }), { envoyer: t.envoyer });
  assert.equal(resultat?.error, "Un envoi de cette offre est en cours : attendez qu'il se termine, rien n'est modifié.");
  assert.deepEqual(t.envois, []);
  assert.deepEqual(lignes[0], avant, "ni statut ni texte écrits");
});

test("éditeur sur une offre non confirmée : « Brouillon » puis « Enregistrer » refusé, la marque reste visible (A1 b)", async () => {
  const lignes = [nonConfirmee()];
  const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, ouvert(lignes[0], { intent: "save", status: "brouillon" }));
  assert.match(resultat?.error ?? "", /^Envoi non confirmé : .*« Oui, il est parti » ou « Renvoyer »/);
  assert.deepEqual([lignes[0].status, lignes[0].send_error], ["envoye", ENVOI_EN_COURS]);
});

test("éditeur sur une offre non confirmée : son « Renvoyer » (sans « le recevra deux fois ») est refusé (A1 c)", async () => {
  const lignes = [nonConfirmee()];
  const t = transport();
  const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, ouvert(lignes[0], { intent: "resend", status: "envoye" }), { envoyer: t.envoyer });
  assert.match(resultat?.error ?? "", /^Envoi non confirmé/);
  assert.deepEqual(t.envois, []);
});

test("éditeur : une marque posée entre la lecture et l'écriture (envoi parti d'ailleurs) fait refuser l'enregistrement", async () => {
  const lignes = [offre()];
  const client = fauxClient(lignes, () => Object.assign(lignes[0], { status: "envoye", sent_at: new Date().toISOString(), send_error: ENVOI_EN_COURS }));
  const { resultat } = await enregistrerBrouillon(client, ID, ouvert(lignes[0], { intent: "save", status: "brouillon" }));
  assert.equal(resultat?.error, "Cette offre a changé depuis l'ouverture de cette page : rechargez.");
  assert.equal(lignes[0].status, "envoye", "la réservation n'est pas défaite");
});

test("éditeur sur une offre ordinaire : enregistrer et envoyer marchent toujours (un seul e-mail)", async () => {
  const lignes = [offre()];
  const t = transport();
  assert.equal((await enregistrerBrouillon(fauxClient(lignes), ID, ouvert(lignes[0], { intent: "save", status: "pret", recipient_email: "essai@example.invalid" }))).resultat?.message, "Enregistré.");
  const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, ouvert(lignes[0], { intent: "send", status: "pret", recipient_email: "essai@example.invalid" }), { envoyer: t.envoyer });
  assert.deepEqual(resultat, { message: "Envoyé à essai@example.invalid." });
  assert.deepEqual(t.envois, ["essai@example.invalid"]);
});

test("écarter un brouillon : jamais une offre marquée ; une marque posée entre-temps fait refuser (A1, ignoreDraft)", async () => {
  for (const lignes of [[enCours()], [nonConfirmee()]]) {
    const r = await ecarterBrouillon(fauxClient(lignes), ID);
    assert.ok(r?.error);
    assert.equal(lignes[0].status, "envoye");
  }
  const course = [offre()];
  const r = await ecarterBrouillon(
    fauxClient(course, () => Object.assign(course[0], { status: "envoye", sent_at: new Date().toISOString(), send_error: ENVOI_EN_COURS })),
    ID,
  );
  assert.equal(r?.error, "Un envoi de cette offre est en cours : attendez qu'il se termine, rien n'est modifié.");
  const simple = [offre()];
  assert.deepEqual(await ecarterBrouillon(fauxClient(simple), ID), { message: "Écarté." });
  assert.equal(simple[0].status, "ignore");
});

test("gestes du bandeau (actions serveur) : refusés avant cinq minutes, acceptés ensuite (A2)", async () => {
  const recente = [enCours()];
  const t = transport();
  assert.deepEqual(await renvoyerNonConfirmee(fauxClient(recente), ID, { envoyer: t.envoyer }), {
    resultat: { error: "L'envoi est encore en cours : attendez quelques minutes, rien n'est reparti." },
    projectId: null,
  });
  assert.deepEqual((await confirmerNonConfirmee(fauxClient(recente), ID)).resultat, { error: "L'envoi est encore en cours : attendez quelques minutes, rien n'est reparti." });
  assert.deepEqual(t.envois, []);
  assert.equal(recente[0].send_error, ENVOI_EN_COURS);

  const renvoi = [nonConfirmee()];
  assert.deepEqual(await renvoyerNonConfirmee(fauxClient(renvoi), ID, { envoyer: t.envoyer }), { resultat: { message: "Envoyé à essai@example.invalid." }, projectId: "p1" });
  assert.deepEqual(t.envois, ["essai@example.invalid"]);

  const oui = [nonConfirmee()];
  assert.deepEqual(await confirmerNonConfirmee(fauxClient(oui), ID), { resultat: { message: "Envoi noté." }, projectId: "p1" });
  assert.deepEqual([oui[0].sent_at, oui[0].send_error], [RESERVEE, null]);
  assert.deepEqual((await confirmerNonConfirmee(fauxClient(oui), ID)).resultat, { error: "Cette offre n'attend plus de confirmation : rechargez la page." });
});

// Tour 7.

test("ancien onglet : l'offre est partie depuis l'ouverture, « Prêt » puis « Valider et envoyer » est refusé, rien ne repart (A2)", async () => {
  const lignes = [offre()];
  const formulaireDOuverture = ouvert(lignes[0], { intent: "send", status: "pret", recipient_email: "essai@example.invalid" });
  // Entre-temps, l'offre est partie d'un autre écran (envoi noté).
  Object.assign(lignes[0], { status: "envoye", sent_at: "2026-11-15T09:00:00.000Z", updated_at: "2026-11-15T09:00:01.000Z" });
  const t = transport();
  const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, formulaireDOuverture, { envoyer: t.envoyer });
  assert.equal(resultat?.error, "Cette offre a changé depuis l'ouverture de cette page : rechargez.");
  assert.deepEqual(t.envois, []);
  assert.equal(lignes[0].status, "envoye");
  // Un formulaire sans l'état d'ouverture (page d'avant la mise à jour) est refusé de même.
  const sans = await enregistrerBrouillon(fauxClient([offre()]), ID, formulaire({ intent: "save", status: "pret" }));
  assert.equal(sans.resultat?.error, "Cette offre a changé depuis l'ouverture de cette page : rechargez.");
});

test("offre retouchée ailleurs entre la lecture et l'écriture : refusé ; offre supprimée (remise à trier) : on dit qu'elle n'existe plus (A2)", async () => {
  const lignes = [offre()];
  const retouche = fauxClient(lignes, () => (lignes[0].updated_at = "2026-11-15T09:30:00.000Z"));
  assert.equal((await enregistrerBrouillon(retouche, ID, ouvert(lignes[0], { intent: "save", status: "pret" }))).resultat?.error, "Cette offre a changé depuis l'ouverture de cette page : rechargez.");
  const disparue = [offre()];
  const client = fauxClient(disparue, () => disparue.splice(0, 1));
  assert.match((await enregistrerBrouillon(client, ID, ouvert(disparue[0], { intent: "save", status: "pret" }))).resultat?.error ?? "", /^Cette offre n'existe plus/);
  const ecartee = [offre()];
  assert.match((await ecarterBrouillon(fauxClient(ecartee, () => ecartee.splice(0, 1)), ID))?.error ?? "", /^Cette offre n'existe plus/);
});

test("écarter : seulement un brouillon ouvert, jamais une offre partie entre la lecture et l'écriture (A2)", async () => {
  const lignes = [offre()];
  // Partie (envoi noté, marque déjà effacée) entre la lecture et l'écriture.
  const r = await ecarterBrouillon(fauxClient(lignes, () => Object.assign(lignes[0], { status: "envoye", sent_at: "2026-11-15T09:00:00.000Z" })), ID);
  assert.ok(r?.error);
  assert.equal(lignes[0].status, "envoye", "jamais « écartée » après son envoi");
});

// Tour 8 : l'état lu par l'éditeur est figé à l'ouverture ; seul un enregistrement réussi de l'onglet le renouvelle.

/** Le formulaire tel que l'éditeur l'envoie avec l'état qu'il tient (figé, ou renouvelé par son dernier enregistrement). */
const avecEtat = (lu: EtatLu, champs: Record<string, string>) => formulaire({ statut_lu: lu.statut, modifie_le: lu.modifieLe, ...champs });

test("ancien onglet rafraîchi par une autre action (« Attribué à ») puis « Enregistrer » : refusé, l'offre partie reste partie (point 1)", async () => {
  const lignes = [offre()];
  let lu: EtatLu = { statut: String(lignes[0].status), modifieLe: String(lignes[0].updated_at) };
  // L'offre part depuis un autre onglet.
  Object.assign(lignes[0], { status: "envoye", sent_at: "2026-11-15T09:00:00.000Z", updated_at: "2026-11-15T09:00:01.000Z" });
  // Dans l'ancien onglet, « Attribué à » rafraîchit la page : son résultat ne porte pas d'état, l'éditeur garde celui de l'ouverture.
  lu = suivreEtatLu(lu, { message: "Attribué." });
  const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "save", status: "pret" }));
  assert.equal(resultat?.error, "Cette offre a changé depuis l'ouverture de cette page : rechargez.");
  assert.equal(lignes[0].status, "envoye", "jamais remise « Prêt »");
  // Un refus ne renouvelle rien non plus : un second clic est refusé de même.
  lu = suivreEtatLu(lu, resultat);
  assert.equal((await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "save", status: "pret" }))).resultat?.error, "Cette offre a changé depuis l'ouverture de cette page : rechargez.");
});

test("deux enregistrements de suite dans le même onglet : le second passe (état renouvelé par le premier) (point 1)", async () => {
  const lignes = [offre()];
  let lu: EtatLu = { statut: String(lignes[0].status), modifieLe: String(lignes[0].updated_at) };
  const premier = await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "save", status: "pret", recipient_email: "essai@example.invalid" }));
  assert.equal(premier.resultat?.message, "Enregistré.");
  assert.deepEqual(premier.resultat?.lu, { statut: "pret", modifieLe: lignes[0].updated_at }, "le résultat porte la nouvelle date de modification");
  lu = suivreEtatLu(lu, premier.resultat);
  const second = await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "save", status: "brouillon", recipient_email: "essai@example.invalid" }));
  assert.equal(second.resultat?.message, "Enregistré.");
  assert.equal(lignes[0].status, "brouillon");
});

test("écarter refusé : dit vrai, « Déjà écartée. » ou « déjà partie », jamais « un envoi vient de partir » quand rien n'est parti (point 3)", async () => {
  assert.deepEqual(await ecarterBrouillon(fauxClient([offre({ status: "ignore" })]), ID), { error: "Déjà écartée." });
  assert.deepEqual(await ecarterBrouillon(fauxClient([offre({ status: "envoye", sent_at: "2026-11-15T09:00:00.000Z" })]), ID), { error: "Cette offre est déjà partie : elle ne s'écarte pas." });
  // Écartée d'un autre écran entre la lecture et l'écriture.
  const course = [offre()];
  assert.deepEqual(await ecarterBrouillon(fauxClient(course, () => (course[0].status = "ignore")), ID), { error: "Déjà écartée." });
  // Partie entre-temps (envoi noté, sans marque).
  const partie = [offre()];
  assert.deepEqual(await ecarterBrouillon(fauxClient(partie, () => Object.assign(partie[0], { status: "envoye", sent_at: "2026-11-15T09:00:00.000Z" })), ID), {
    error: "Cette offre est déjà partie : elle ne s'écarte pas.",
  });
});
