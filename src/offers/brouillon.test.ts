import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmerNonConfirmee, ecarterBrouillon, enregistrerBrouillon, renvoyerNonConfirmee } from "./brouillon";
import type { Transport } from "./send";
import { suivreEtatLu, type EtatLu } from "./etat-lu";
import { ENVOI_EN_COURS } from "./texte-envoi";
import { empreinteLettre } from "./empreinte";

// L'éditeur d'une offre et les gestes du bandeau, avec un faux client (base en mémoire) et un faux transport : aucun e-mail
// ne part jamais d'un test. Une offre marquée « Envoi en cours » ne s'écrit ni ne part par l'éditeur (relecture 6, A1).

type Ligne = Record<string, unknown>;
const ID = "00000000-0000-4000-8000-0000000000d1";

let tic = 0;
/** Une date de modification toujours plus récente (comme now() à chaque écriture). */
const horodatage = () => new Date(Date.parse("2026-11-15T10:00:00.000Z") + ++tic * 1000).toISOString();

/** Réponse de draft_readiness : prête, ou un « [à compléter] » qui reste (l'envoi est refusé avant toute réservation). */
let pretPourEnvoi = true;

function fauxClient(brouillons: Ligne[], avantPremiereModif?: () => void) {
  let modifFaite = false;
  const client = {
    rpc() {
      return Promise.resolve({
        data: [pretPourEnvoi ? { sendable: true, holes: 0 } : { sendable: false, holes: 1, kind: "prise_de_contact", placeholders: 1, empty_text: false, missing_recipient: false, window_closed_on: null, common_message: false }],
        error: null,
      });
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
        // « col.is.null,col.neq."valeur" » : l'un ou l'autre (seule forme utilisée par brouillon.ts).
        or: (expr: string) => {
          const conditions = expr.split(",").map((morceau) => {
            const [c, op, ...reste] = morceau.split(".");
            const v = reste.join(".").replace(/^"|"$/g, "");
            return (l: Ligne) => (op === "is" ? (l[c] ?? null) === null : op === "neq" ? (l[c] ?? null) !== null && l[c] !== v : l[c] === v);
          });
          filtres.push((l) => conditions.some((f) => f(l)));
          return b;
        },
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

const PROJET = { id: "p1", kind: "appel_offres", title: "(Essai) Salle", description: null };
// Une carte complète (l'en-tête et la signature viennent d'elle) : sinon la lettre ne part pas (S3).
const ENTREPRISE = { id: "c1", name: "(Essai) Entreprise", signature: null, signatory_name: "(Essai) Jean", address: "(Essai) Rue de l'Essai 1\n1700 Fribourg", phone: "026 000 00 00", email: "essai@example.invalid", signatory_role: "Directeur (Essai)" };
const RESERVEE = "2026-11-01T09:00:00.000Z";

function offre(extra: Ligne = {}): Ligne {
  return {
    id: ID,
    kind: "prise_de_contact",
    status: "pret",
    sent_at: null,
    send_error: null,
    content: { email_subject: "(Essai) Objet", email_body: "(Essai) Texte", questions: [] },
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

/** Le formulaire tel que l'éditeur l'envoie : avec le statut et la date d'envoi lus à l'ouverture. */
function ouvert(l: Ligne, champs: Record<string, string>) {
  return formulaire({ statut_lu: String(l.status), envoye_le: (l.sent_at as string | null) ?? "", contenu_lu: empreinteDe(l), ...champs });
}

/** L'empreinte que la page donne à l'éditeur (texte, destinataire, façon de partir lus). */
function empreinteDe(l: Ligne) {
  return empreinteLettre({ content: l.content, recipient_email: (l.recipient_email as string | null) ?? null, channel: (l.channel as string | null) ?? null });
}

function transport(): { envoyer: Transport; envois: string[] } {
  const envois: string[] = [];
  return { envois, envoyer: async (_c, email) => void envois.push(email.to) };
}

test("éditeur pendant un envoi en cours : « Prêt » puis « Renvoyer » refusé, rien d'écrit, aucun second e-mail (A1 a)", async () => {
  const lignes = [enCours()];
  const avant = { ...lignes[0] };
  const t = transport();
  const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, ouvert(lignes[0], { intent: "resend", status: "pret", email_body: "(Essai) Changé" }), { envoyer: t.envoyer });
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
  assert.equal(resultat?.error, "Cette offre vient de partir : rechargez la page.");
  assert.deepEqual(t.envois, []);
  assert.equal(lignes[0].status, "envoye");
  // Un formulaire sans l'état d'ouverture (page d'avant la mise à jour) est refusé de même.
  const sans = await enregistrerBrouillon(fauxClient([offre()]), ID, formulaire({ intent: "save", status: "pret" }));
  assert.equal(sans.resultat?.error, "Cette offre a changé depuis l'ouverture de cette page : rechargez.");
});

test("offre retouchée ailleurs entre la lecture et l'écriture : rien n'est écrasé (lot 4, point 11) ; offre supprimée : on dit qu'elle n'existe plus", async () => {
  const lignes = [offre()];
  const form = ouvert(lignes[0], { intent: "save", status: "pret", email_subject: "(Essai) Ici" });
  const retouche = fauxClient(lignes, () => Object.assign(lignes[0], { updated_at: "2026-11-15T09:30:00.000Z", content: { email_subject: "(Essai) Ailleurs", email_body: "(Essai) Ailleurs", questions: [] } }));
  assert.match((await enregistrerBrouillon(retouche, ID, form)).resultat?.error ?? "", /rechargez/);
  assert.equal((lignes[0].content as { email_subject: string }).email_subject, "(Essai) Ailleurs", "la retouche d'ailleurs reste");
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

// Tour 9 : la garde compare ce qui dit qu'une offre est partie (statut, date d'envoi ; la marque est refusée à part), figé à
// l'ouverture et renouvelé par les écritures de l'onglet ; plus la date de modification.

/** Le formulaire tel que l'éditeur l'envoie avec l'état qu'il tient (figé, ou renouvelé par sa dernière écriture). */
const avecEtat = (lu: EtatLu, champs: Record<string, string>) => formulaire({ statut_lu: lu.statut, envoye_le: lu.envoyeLe ?? "", contenu_lu: lu.empreinte ?? "", ...champs });
const etatDe = (l: Ligne): EtatLu => ({ statut: String(l.status), envoyeLe: (l.sent_at as string | null) ?? null, empreinte: empreinteDe(l) });
/** « Responsable » changé dans la colonne de droite : la ligne est modifiée (le déclencheur renouvelle sa date). */
const responsable = (l: Ligne) => Object.assign(l, { assigned_to: "u-essai", updated_at: "2026-11-15T09:45:00.000Z" });
const A = { recipient_email: "essai@example.invalid" };

test("« Responsable » changé, puis « Enregistrer » : passe (A)", async () => {
  const lignes = [offre()];
  let lu = etatDe(lignes[0]);
  responsable(lignes[0]);
  lu = suivreEtatLu(lu, { message: "Attribué." });
  assert.equal((await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "save", status: "pret", ...A }))).resultat?.message, "Enregistré.");
});

test("envoi parti ailleurs, puis « Responsable », puis « Enregistrer » : refusé, « Cette offre vient de partir » (A)", async () => {
  const lignes = [offre()];
  let lu = etatDe(lignes[0]);
  Object.assign(lignes[0], { status: "envoye", sent_at: "2026-11-15T09:00:00.000Z" });
  responsable(lignes[0]);
  lu = suivreEtatLu(lu, { message: "Attribué." });
  const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "save", status: "pret", ...A }));
  assert.equal(resultat?.error, "Cette offre vient de partir : rechargez la page.");
  assert.equal(lignes[0].status, "envoye", "jamais remise « Prêt »");
  lu = suivreEtatLu(lu, resultat);
  assert.equal((await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "send", status: "pret", ...A }))).resultat?.error, "Cette offre vient de partir : rechargez la page.", "un second clic aussi");
});

test("champs cachés absents ou faux sur une offre partie : refusé (A)", async () => {
  const partie = () => [offre({ status: "envoye", sent_at: "2026-11-15T09:00:00.000Z" })];
  const l1 = partie();
  assert.equal((await enregistrerBrouillon(fauxClient(l1), ID, formulaire({ intent: "save", status: "pret", ...A }))).resultat?.error, "Cette offre a changé depuis l'ouverture de cette page : rechargez.");
  const l2 = partie();
  assert.equal((await enregistrerBrouillon(fauxClient(l2), ID, formulaire({ statut_lu: "pret", envoye_le: "", intent: "save", status: "pret", ...A }))).resultat?.error, "Cette offre vient de partir : rechargez la page.");
  const l3 = partie();
  assert.equal((await enregistrerBrouillon(fauxClient(l3), ID, formulaire({ statut_lu: "envoye", envoye_le: "2026-11-01T00:00:00.000Z", intent: "save", status: "pret", ...A }))).resultat?.error, "Cette offre vient de partir : rechargez la page.");
  for (const l of [l1, l2, l3]) assert.equal(l[0].status, "envoye");
});

test("deux enregistrements de suite : passent ; l'état figé suit le statut écrit par l'onglet (Brouillon ↔ Prêt) (A)", async () => {
  const lignes = [offre({ status: "brouillon" })];
  let lu = etatDe(lignes[0]);
  const premier = await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "save", status: "pret", ...A }));
  assert.deepEqual(premier.resultat?.lu, { statut: "pret", envoyeLe: null, empreinte: empreinteDe(lignes[0]) }, "l'empreinte rendue est celle de la lettre écrite");
  lu = suivreEtatLu(lu, premier.resultat);
  const second = await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "save", status: "brouillon", ...A }));
  assert.equal(second.resultat?.message, "Enregistré.");
  assert.equal(lignes[0].status, "brouillon");
});

test("« Valider et envoyer » refusé pour un « [à compléter] », correction, nouvel envoi : passe, un seul e-mail (A)", async () => {
  const lignes = [offre({ status: "brouillon" })];
  let lu = etatDe(lignes[0]);
  const t = transport();
  pretPourEnvoi = false;
  try {
    const refuse = await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "send", status: "pret", email_body: "[à compléter]", ...A }), { envoyer: t.envoyer });
    assert.match(refuse.resultat?.error ?? "", /^Cette lettre ne peut plus partir/);
    assert.deepEqual(refuse.resultat?.lu, { statut: "pret", envoyeLe: null, empreinte: empreinteDe(lignes[0]) }, "le texte enregistré (statut « Prêt ») est l'état que l'onglet renverra");
    lu = suivreEtatLu(lu, refuse.resultat);
  } finally {
    pretPourEnvoi = true;
  }
  const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "send", status: "pret", email_body: "(Essai) Corrigé", ...A }), { envoyer: t.envoyer });
  assert.deepEqual(resultat, { message: "Envoyé à essai@example.invalid." });
  assert.deepEqual(t.envois, ["essai@example.invalid"]);
});

test("panne du serveur d'envoi (réservation relâchée), puis nouvel essai : passe (A)", async () => {
  const lignes = [offre()];
  let lu = etatDe(lignes[0]);
  const panne: Transport = async () => {
    throw new Error("serveur injoignable");
  };
  const rate = await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "send", status: "pret", ...A }), { envoyer: panne });
  assert.equal(rate.resultat?.error, "Envoi impossible : serveur injoignable");
  assert.deepEqual(rate.resultat?.lu, { statut: "pret", envoyeLe: null, empreinte: empreinteDe(lignes[0]) });
  lu = suivreEtatLu(lu, rate.resultat);
  const t = transport();
  assert.deepEqual((await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "send", status: "pret", ...A }), { envoyer: t.envoyer })).resultat, { message: "Envoyé à essai@example.invalid." });
});

test("après un envoi réussi depuis cet onglet : « Enregistrer » ou « Renvoyer » refusé, « Cette offre vient de partir » (A)", async () => {
  const lignes = [offre()];
  let lu = etatDe(lignes[0]);
  const t = transport();
  const parti = await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "send", status: "pret", ...A }), { envoyer: t.envoyer });
  assert.deepEqual(parti.resultat, { message: "Envoyé à essai@example.invalid." }, "pas d'état renvoyé : l'offre est partie");
  lu = suivreEtatLu(lu, parti.resultat);
  for (const intent of ["save", "resend"]) {
    assert.equal((await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent, status: "envoye", ...A }), { envoyer: t.envoyer })).resultat?.error, "Cette offre vient de partir : rechargez la page.");
  }
  assert.deepEqual(t.envois, ["essai@example.invalid"], "un seul e-mail");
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

test("offre écartée ailleurs depuis l'ouverture (seul le statut change) : « Enregistrer » refusé, elle reste écartée (A, filtre de statut)", async () => {
  const lignes = [offre()];
  const lu = etatDe(lignes[0]);
  lignes[0].status = "ignore";
  assert.equal((await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "save", status: "pret", ...A }))).resultat?.error, "Cette offre a changé depuis l'ouverture de cette page : rechargez.");
  assert.equal(lignes[0].status, "ignore");
});

test("marque posée entre la lecture et l'écriture, statut et date intacts : rien n'est écrit (A, condition « non marquée »)", async () => {
  const lignes = [offre()];
  const client = fauxClient(lignes, () => (lignes[0].send_error = ENVOI_EN_COURS));
  const { resultat } = await enregistrerBrouillon(client, ID, ouvert(lignes[0], { intent: "save", status: "brouillon", email_subject: "(Essai) Changé", ...A }));
  assert.ok(resultat?.error);
  assert.deepEqual([lignes[0].status, (lignes[0].content as { email_subject: string }).email_subject], ["pret", "(Essai) Objet"], "ni statut ni texte écrits");
});

// ——— Lettres par la poste (accord du 16.11.2026) : jamais d'e-mail, jamais « Prête » par l'éditeur ———

const parCourrier = (extra: Ligne = {}) =>
  offre({
    status: "brouillon",
    channel: "courrier",
    recipient_email: null,
    recipient_name: "(Essai) Requérant",
    recipient_address: "(Essai) Route 1\n1700 Fribourg",
    content: { email_subject: "(Essai) Objet", email_body: "(Essai) Texte", cover_letter: "(Essai) Lettre", questions: [] },
    ...extra,
  });

test("lettre par courrier : « Valider et envoyer » refusé côté serveur, rien d'écrit, aucun e-mail (point 5)", async () => {
  const { sendSavedDraft } = await import("./send");
  const { PAS_PAR_EMAIL } = await import("./canal");
  for (const channel of ["courrier", "telephone"]) {
    const lignes = [parCourrier({ channel, status: "pret" })];
    const avant = { ...lignes[0] };
    const t = transport();
    const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, ouvert(lignes[0], { intent: "send", status: "pret", recipient_email: "essai@example.invalid" }), { envoyer: t.envoyer });
    assert.equal(resultat?.error, PAS_PAR_EMAIL);
    assert.deepEqual(lignes[0], avant, "rien n'est écrit");
    // L'envoi depuis À valider (sendDraftFromList → sendSavedDraft) : la garde en tête refuse aussi.
    assert.deepEqual(await sendSavedDraft(fauxClient(lignes), ID, { envoyer: t.envoyer }), { error: PAS_PAR_EMAIL });
    assert.deepEqual(t.envois, [], "aucun e-mail");
  }
  // Une lettre par e-mail (ou d'avant, sans canal) n'est pas touchée par la garde : elle part comme avant.
  const parEmail = [offre({ channel: "email" })];
  const t = transport();
  assert.ok(!(await sendSavedDraft(fauxClient(parEmail), ID, { envoyer: t.envoyer })).error);
  assert.deepEqual(t.envois, ["essai@example.invalid"]);
});

test("lettre par courrier : l'éditeur l'enregistre en brouillon ; au courrier à poster, il ne la corrige plus ; son e-mail ne change pas (point 1)", async () => {
  const { AU_COURRIER_CORRIGER } = await import("./brouillon");
  // Au courrier à poster (prête, peut-être imprimée) : refusé, rien n'est écrit (la règle de « Corriger le texte »).
  const lignes = [parCourrier({ status: "pret" })];
  const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, ouvert(lignes[0], { intent: "save", status: "pret", cover_letter: "(Essai) Retouchée" }));
  assert.deepEqual(resultat, { error: AU_COURRIER_CORRIGER });
  assert.equal(AU_COURRIER_CORRIGER, "Cette lettre est au courrier à poster : retirez-la du courrier pour la corriger.");
  assert.deepEqual([lignes[0].status, (lignes[0].content as Ligne).cover_letter], ["pret", parCourrier().content ? (parCourrier().content as Ligne).cover_letter : undefined]);
  // En brouillon : l'éditeur l'enregistre, en brouillon, sans toucher l'e-mail.
  const brouillon = [parCourrier({ status: "brouillon" })];
  await enregistrerBrouillon(fauxClient(brouillon), ID, ouvert(brouillon[0], { intent: "save", status: "pret", cover_letter: "(Essai) Retouchée" }));
  assert.deepEqual([brouillon[0].status, (brouillon[0].content as Ligne).cover_letter, brouillon[0].recipient_email], ["brouillon", "(Essai) Retouchée", null]);
  // « Envoyé » demandé à la main : jamais pour une lettre par la poste (elle se note postée dans Courrier à poster).
  const autre = [parCourrier()];
  await enregistrerBrouillon(fauxClient(autre), ID, ouvert(autre[0], { intent: "save", status: "envoye" }));
  assert.deepEqual([autre[0].status, autre[0].sent_at], ["brouillon", null]);
});

test("lettre par la poste déjà postée : enregistrer ne change ni son statut ni son texte (point 1)", async () => {
  const { POSTEE } = await import("./brouillon");
  const lignes = [parCourrier({ status: "envoye", sent_at: "2026-11-12T08:00:00.000Z", sent_via: "courrier", next_action_on: "2026-11-22" })];
  const avant = structuredClone(lignes[0]);
  const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, ouvert(lignes[0], { intent: "save", status: "brouillon", cover_letter: "(Essai) Retouchée" }));
  assert.equal(resultat?.error, POSTEE);
  assert.deepEqual(lignes[0], avant, "ni statut, ni texte, ni suivi");
});

test("« Envoyé » marqué à la main : la même règle de relance que tout envoi (la veille de la fin de l'enquête) ; une date déjà prévue reste", async () => {
  const { addDays } = await import("@/documents/status");
  const { todayZurich } = await import("@/lib/format");
  const auj = todayZurich();
  const projet = { ...PROJET, kind: "enquete", inquiry_end: addDays(auj, 4), offer_deadline: null };
  const lignes = [offre({ projects: projet })];
  const r = await enregistrerBrouillon(fauxClient(lignes), ID, ouvert(lignes[0], { status: "envoye" }));
  assert.equal(r.resultat?.error, undefined);
  const { relanceProposee } = await import("./relance");
  assert.deepEqual([lignes[0].status, lignes[0].next_action_on], ["envoye", relanceProposee("messagerie", projet, auj)], "la règle de toutes les relances");
  assert.ok((lignes[0].next_action_on as string) < addDays(auj, 4), "avant la fin de l'enquête, pas dix jours");
  const prevue = [offre({ projects: projet, next_action_on: addDays(auj, 20) })];
  await enregistrerBrouillon(fauxClient(prevue), ID, ouvert(prevue[0], { status: "envoye" }));
  assert.equal(prevue[0].next_action_on, addDays(auj, 20));
});

test("ancien éditeur : la lettre complétée par la carte ou dont le destinataire a été corrigé depuis l'ouverture n'est pas remise à l'ancien texte (point 11)", async () => {
  const { LETTRE_CHANGEE_EDITEUR } = await import("./brouillon");
  const lignes = [offre({ status: "brouillon", content: { email_subject: "(Essai) Objet", email_body: "Nous sommes [à compléter : raison sociale].", questions: [] } })];
  const lu = etatDe(lignes[0]);
  // Le report de la carte écrit la lettre après l'ouverture de l'onglet.
  Object.assign(lignes[0], { content: { email_subject: "(Essai) Objet", email_body: "Nous sommes (Essai) Lettres SA.", questions: [] }, updated_at: "2026-11-16T09:00:00.000Z" });
  const r = await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "save", status: "brouillon", email_body: "Nous sommes [à compléter : raison sociale].", ...A }));
  assert.deepEqual(r.resultat, { error: LETTRE_CHANGEE_EDITEUR });
  assert.equal((lignes[0].content as { email_body: string }).email_body, "Nous sommes (Essai) Lettres SA.");
  // Le destinataire corrigé ailleurs : refusé de même.
  const autres = [offre({ status: "brouillon" })];
  const lu2 = etatDe(autres[0]);
  Object.assign(autres[0], { recipient_email: "corrige@example.invalid" });
  assert.deepEqual((await enregistrerBrouillon(fauxClient(autres), ID, avecEtat(lu2, { intent: "save", status: "brouillon", ...A }))).resultat, { error: LETTRE_CHANGEE_EDITEUR });
  assert.equal(autres[0].recipient_email, "corrige@example.invalid");
  // Formulaire sans empreinte (onglet d'avant cette version) : refusé, rien d'écrit.
  const sans = formulaire({ statut_lu: "brouillon", envoye_le: "", intent: "save", status: "brouillon" });
  assert.deepEqual((await enregistrerBrouillon(fauxClient(autres), ID, sans)).resultat, { error: LETTRE_CHANGEE_EDITEUR });
});

test("ancien éditeur : « Responsable », une relance posée ailleurs ne bloquent pas l'enregistrement (l'empreinte ne suit que le texte, le destinataire, le canal)", async () => {
  const lignes = [offre()];
  const lu = etatDe(lignes[0]);
  Object.assign(lignes[0], { assigned_to: "u-essai", next_action_on: "2026-12-01", updated_at: "2026-11-16T10:00:00.000Z" });
  assert.equal((await enregistrerBrouillon(fauxClient(lignes), ID, avecEtat(lu, { intent: "save", status: "pret", ...A }))).resultat?.message, "Enregistré.");
});

test("écarter une offre déposée : refusé, « retirez d'abord le dépôt » ; déposée entre la lecture et l'écriture : rien n'est écrit", async () => {
  const { OFFRE_DEPOSEE_ECARTER } = await import("./brouillon");
  const deposee = [offre({ kind: "offre", status: "pret", depose_le: "2026-11-15T10:00:00.000Z", depose_par: "simap" })];
  assert.deepEqual(await ecarterBrouillon(fauxClient(deposee), ID), { error: OFFRE_DEPOSEE_ECARTER });
  assert.equal(deposee[0].status, "pret");
  const pendant = [offre({ kind: "offre", status: "pret", depose_le: null })];
  const client = fauxClient(pendant, () => Object.assign(pendant[0], { depose_le: "2026-11-16T10:00:00.000Z" }));
  assert.deepEqual(await ecarterBrouillon(client, ID), { error: OFFRE_DEPOSEE_ECARTER });
  assert.equal(pendant[0].status, "pret");
});

test("« Corriger le texte » d'un autre écran : seulement le texte et l'état lu ; le statut et le destinataire ne bougent pas", async () => {
  const lignes = [offre({ status: "pret", content: { email_subject: "(Essai) Objet", email_body: "(Essai) Ancien texte", questions: [] } })];
  const lu = etatDe(lignes[0]);
  const f = formulaire({ statut_lu: lu.statut, envoye_le: lu.envoyeLe ?? "", contenu_lu: lu.empreinte ?? "", intent: "save", email_body: "(Essai) Texte corrigé" });
  const r = await enregistrerBrouillon(fauxClient(lignes), ID, f);
  assert.equal(r.resultat?.message, "Enregistré.");
  assert.deepEqual([lignes[0].status, lignes[0].recipient_email, (lignes[0].content as { email_body: string }).email_body], ["pret", "essai@example.invalid", "(Essai) Texte corrigé"]);
  // L'état rendu sert au prochain enregistrement.
  const f2 = formulaire({ statut_lu: r.resultat!.lu!.statut, envoye_le: "", contenu_lu: r.resultat!.lu!.empreinte!, intent: "save", email_body: "(Essai) Encore" });
  assert.equal((await enregistrerBrouillon(fauxClient(lignes), ID, f2)).resultat?.message, "Enregistré.");
});

test("G1 : l'ancien éditeur qui efface ou change l'e-mail d'une prise de contact pose la marque du destinataire corrigé à la main ; sinon, non", async () => {
  // Effacé : la marque est posée dans la même écriture.
  const efface = [offre({ status: "brouillon" })];
  assert.equal((await enregistrerBrouillon(fauxClient(efface), ID, ouvert(efface[0], { intent: "save", status: "brouillon", recipient_email: "" }))).resultat?.message, "Enregistré.");
  assert.equal(efface[0].recipient_email, null);
  assert.equal(typeof efface[0].destinataire_corrige_le, "string");
  // Changé : marquée aussi.
  const change = [offre({ status: "brouillon" })];
  await enregistrerBrouillon(fauxClient(change), ID, ouvert(change[0], { intent: "save", status: "brouillon", recipient_email: "autre@example.invalid" }));
  assert.deepEqual([change[0].recipient_email, typeof change[0].destinataire_corrige_le], ["autre@example.invalid", "string"]);
  // Le même e-mail renvoyé tel quel, ou le champ absent du formulaire : rien n'est marqué.
  const meme = [offre({ status: "brouillon" })];
  await enregistrerBrouillon(fauxClient(meme), ID, ouvert(meme[0], { intent: "save", status: "brouillon", recipient_email: "essai@example.invalid" }));
  const absent = [offre({ status: "brouillon" })];
  await enregistrerBrouillon(fauxClient(absent), ID, ouvert(absent[0], { intent: "save", status: "brouillon" }));
  assert.deepEqual([meme[0].destinataire_corrige_le, absent[0].destinataire_corrige_le], [undefined, undefined]);
  // Point 4 : une offre aussi (même règle partout : le destinataire changé à la main ne bouge plus, « Régénérer » le garde).
  const ao = [offre({ kind: "offre", status: "brouillon" })];
  await enregistrerBrouillon(fauxClient(ao), ID, ouvert(ao[0], { intent: "save", status: "brouillon", recipient_email: "autre-ao@example.invalid" }));
  assert.equal(typeof ao[0].destinataire_corrige_le, "string");
});

test("lot 8 : « Corriger le texte » de l'offre retire une pièce à joindre ; sans le champ, la liste ne change pas", async () => {
  const pieces = [
    { item: "(Essai) Attestation SUVA", status: "dans_le_profil", note: "" },
    { item: "(Essai) Extrait du registre", status: "a_preparer", note: "" },
  ];
  const lignes = [offre({ kind: "offre", status: "brouillon", content: { cover_letter: "(Essai) Lettre", questions: [], documents_checklist: pieces } })];
  const retiree = await enregistrerBrouillon(
    fauxClient(lignes),
    ID,
    ouvert(lignes[0], { intent: "save", documents_checklist: JSON.stringify([pieces[1]]) }),
  );
  assert.equal(retiree.resultat?.message, "Enregistré.");
  assert.deepEqual((lignes[0].content as { documents_checklist: unknown }).documents_checklist, [pieces[1]]);
  // Un autre texte corrigé, sans le champ des pièces : elles restent telles quelles.
  await enregistrerBrouillon(fauxClient(lignes), ID, ouvert(lignes[0], { intent: "save", cover_letter: "(Essai) Lettre corrigée" }));
  assert.deepEqual((lignes[0].content as { documents_checklist: unknown }).documents_checklist, [pieces[1]]);
  // Illisible : refusé, rien n'est écrit.
  const avant = JSON.stringify(lignes[0].content);
  const refus = await enregistrerBrouillon(fauxClient(lignes), ID, ouvert(lignes[0], { intent: "save", documents_checklist: "pas du json" }));
  assert.match(refus.resultat?.error ?? "", /illisible/);
  assert.equal(JSON.stringify(lignes[0].content), avant);
});

test("lot 8 : les pièces ne s'écrivent que sur une offre, jamais sur une lettre", async () => {
  const lignes = [offre({ status: "brouillon", content: { email_subject: "(Essai) Objet", email_body: "(Essai) Texte", questions: [], documents_checklist: [] } })];
  await enregistrerBrouillon(fauxClient(lignes), ID, ouvert(lignes[0], { intent: "save", documents_checklist: JSON.stringify([{ item: "(Essai) Pièce", status: "a_preparer", note: "" }]) }));
  assert.deepEqual((lignes[0].content as { documents_checklist: unknown }).documents_checklist, []);
});

test("lot 8 : « Ne pas l'envoyer » puis « Annuler » : la lettre retrouve son statut ; jamais une lettre partie", async () => {
  const { reprendreBrouillon } = await import("./brouillon");
  const lignes = [offre({ status: "pret" })];
  assert.deepEqual(await ecarterBrouillon(fauxClient(lignes), ID), { message: "Écarté." });
  assert.equal(lignes[0].status, "ignore");
  assert.deepEqual(await reprendreBrouillon(fauxClient(lignes), ID, "pret"), { message: "Lettre reprise." });
  assert.equal(lignes[0].status, "pret");
  // Plus mise de côté : rien ne change.
  assert.match((await reprendreBrouillon(fauxClient(lignes), ID, "brouillon"))?.error ?? "", /plus mise de côté/);
  // Partie entre-temps : jamais reprise.
  const partie = [offre({ status: "ignore", sent_at: "2026-11-17T08:00:00.000Z" })];
  assert.ok((await reprendreBrouillon(fauxClient(partie), ID, "brouillon"))?.error);
  assert.equal(partie[0].status, "ignore");
});

test("relecture, point 3 : « La reprendre » refusée sur un chantier écarté pour cette entreprise (ou gardé seulement pour d'autres)", async () => {
  const { reprendreBrouillon, CHANTIER_ECARTE } = await import("./brouillon");
  const { clientLot } = await import("./client-lot-essai");
  const lettre = { id: ID, project_id: "p1", company_id: "c1", status: "ignore", sent_at: null };
  for (const [tri, refuse] of [
    [[{ project_id: "p1", company_id: "c1", decision: "ecarter", cochees: [] }], true],
    [[{ project_id: "p1", company_id: null, decision: "ecarter", cochees: [] }], true],
    [[{ project_id: "p1", company_id: null, decision: "garder", cochees: ["c2"] }], true],
    [[{ project_id: "p1", company_id: "c1", decision: "garder", cochees: [] }], false],
    [[], false],
  ] as [Record<string, unknown>[], boolean][]) {
    const c = clientLot({ offer_drafts: [{ ...lettre }], project_company_triage: tri });
    const r = await reprendreBrouillon(c as never, ID, "brouillon");
    if (refuse) {
      assert.deepEqual(r, { error: CHANTIER_ECARTE }, JSON.stringify(tri));
      assert.equal(c.tables.offer_drafts[0].status, "ignore", "elle reste mise de côté");
    } else assert.deepEqual(r, { message: "Lettre reprise." }, JSON.stringify(tri));
  }
  assert.equal(CHANTIER_ECARTE, "Ce chantier est écarté pour cette entreprise : gardez-le d'abord.");
});
