import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmerNonConfirmee, ecarterBrouillon, enregistrerBrouillon, renvoyerNonConfirmee } from "./brouillon";
import type { Transport } from "./send";
import { ENVOI_EN_COURS } from "./texte-envoi";

// L'éditeur d'une offre et les gestes du bandeau, avec un faux client (base en mémoire) et un faux transport : aucun e-mail
// ne part jamais d'un test. Une offre marquée « Envoi en cours » ne s'écrit ni ne part par l'éditeur (relecture 6, A1).

type Ligne = Record<string, unknown>;
const ID = "00000000-0000-4000-8000-0000000000d1";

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
          if (valeurs) for (const l of vises) Object.assign(l, valeurs);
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

function transport(): { envoyer: Transport; envois: string[] } {
  const envois: string[] = [];
  return { envois, envoyer: async (_c, email) => void envois.push(email.to) };
}

test("éditeur pendant un envoi en cours : « Prêt » puis « Renvoyer » refusé, rien d'écrit, aucun second e-mail (A1 a)", async () => {
  const lignes = [enCours()];
  const avant = { ...lignes[0] };
  const t = transport();
  const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, formulaire({ intent: "resend", status: "pret", email_body: "[Essai] Changé" }), { envoyer: t.envoyer });
  assert.equal(resultat?.error, "Un envoi de cette offre est en cours : attendez qu'il se termine, rien n'est modifié.");
  assert.deepEqual(t.envois, []);
  assert.deepEqual(lignes[0], avant, "ni statut ni texte écrits");
});

test("éditeur sur une offre non confirmée : « Brouillon » puis « Enregistrer » refusé, la marque reste visible (A1 b)", async () => {
  const lignes = [nonConfirmee()];
  const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, formulaire({ intent: "save", status: "brouillon" }));
  assert.match(resultat?.error ?? "", /^Envoi non confirmé : .*« Oui, il est parti » ou « Renvoyer »/);
  assert.deepEqual([lignes[0].status, lignes[0].send_error], ["envoye", ENVOI_EN_COURS]);
});

test("éditeur sur une offre non confirmée : son « Renvoyer » (sans « le recevra deux fois ») est refusé (A1 c)", async () => {
  const lignes = [nonConfirmee()];
  const t = transport();
  const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, formulaire({ intent: "resend", status: "envoye" }), { envoyer: t.envoyer });
  assert.match(resultat?.error ?? "", /^Envoi non confirmé/);
  assert.deepEqual(t.envois, []);
});

test("éditeur : une marque posée entre la lecture et l'écriture (envoi parti d'ailleurs) fait refuser l'enregistrement", async () => {
  const lignes = [offre()];
  const client = fauxClient(lignes, () => Object.assign(lignes[0], { status: "envoye", sent_at: new Date().toISOString(), send_error: ENVOI_EN_COURS }));
  const { resultat } = await enregistrerBrouillon(client, ID, formulaire({ intent: "save", status: "brouillon" }));
  assert.match(resultat?.error ?? "", /vient de partir d'un autre écran/);
  assert.equal(lignes[0].status, "envoye", "la réservation n'est pas défaite");
});

test("éditeur sur une offre ordinaire : enregistrer et envoyer marchent toujours (un seul e-mail)", async () => {
  const lignes = [offre()];
  const t = transport();
  assert.deepEqual((await enregistrerBrouillon(fauxClient(lignes), ID, formulaire({ intent: "save", status: "pret", recipient_email: "essai@example.invalid" }))).resultat, { message: "Enregistré." });
  const { resultat } = await enregistrerBrouillon(fauxClient(lignes), ID, formulaire({ intent: "send", status: "pret", recipient_email: "essai@example.invalid" }), { envoyer: t.envoyer });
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
    fauxClient(course, () => Object.assign(course[0], { status: "envoye", send_error: ENVOI_EN_COURS })),
    ID,
  );
  assert.match(r?.error ?? "", /vient de partir/);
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
