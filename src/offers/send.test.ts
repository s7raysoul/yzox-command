import assert from "node:assert/strict";
import { test } from "node:test";
import { contenuEnvoi } from "@/mail/send";
import { outgoingEmail } from "./emails";
import { addDays } from "@/documents/status";
import { FOLLOWUP_DAYS } from "@/followups/config";
import { confirmerEnvoi, ENVOI_EN_COURS, LETTRE_CHANGEE, sendSavedDraft, type Transport } from "./send";

// sendSavedDraft avec un faux client (base en mémoire) et un faux transport : aucun e-mail ne part jamais d'un test. Le brouillon
// est réservé (« envoyé », daté) avant l'e-mail ; l'e-mail ne part que si la réservation a pris ; un échec la relâche.

type Ligne = Record<string, unknown>;

/**
 * Faux client : offer_drafts en mémoire (filtres eq, in, is ; modification qui rend les lignes touchées) ; project_contacts
 * toujours vide (aucun message commun). refuserModif : une modification que la base refuse (erreur), pour simuler une panne.
 */
function fauxClient(brouillons: Ligne[], refuserModif?: (valeurs: Ligne) => boolean, avantPremiereModif?: () => void) {
  let modifFaite = false;
  const client = {
    rpc() {
      // draft_readiness : le brouillon peut partir.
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
        then(resoudre: (r: { data: Ligne[] | null; error: { code: string } | null }) => unknown) {
          if (valeurs && !modifFaite) {
            modifFaite = true;
            avantPremiereModif?.();
          }
          if (valeurs && refuserModif?.(valeurs)) return Promise.resolve({ data: null, error: { code: "XX000" } }).then(resoudre);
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

/** Joue un changement fait ailleurs (autre appareil, autre onglet) entre la lecture du brouillon et sa réservation. */
function avantLaReservation(client: never, changement: () => void) {
  const c = client as { rpc: () => Promise<unknown> };
  const original = c.rpc;
  c.rpc = () => {
    changement();
    return original();
  };
  return client;
}

const PROJET = { id: "p1", kind: "enquete", title: "(Essai) Villa", description: null };
// Une carte complète (l'en-tête et la signature viennent d'elle) : sinon la lettre ne part pas (S3).
const ENTREPRISE = { id: "c1", name: "(Essai) Entreprise", signature: null, signatory_name: "(Essai) Jean", address: "(Essai) Rue de l'Essai 1\n1700 Fribourg", phone: "026 000 00 00", email: "essai@example.invalid", signatory_role: "Directeur (Essai)" };

function brouillon(): Ligne {
  return {
    id: "d1",
    kind: "prise_de_contact",
    status: "pret",
    sent_at: null,
    content: { email_subject: "(Essai) Objet", email_body: "(Essai) Texte" },
    recipient_email: "essai@example.invalid",
    project_id: "p1",
    company_id: "c1",
    outcome: null,
    next_action_on: null,
    projects: PROJET,
    companies: ENTREPRISE,
  };
}

/** Faux transport : enregistre ce qui « partirait », et joue un scénario pendant l'envoi. */
function transport(pendant?: () => void, echec?: string): { envoyer: Transport; envois: string[]; contenus: { companyId: string; to: string; subject: string; text: string }[] } {
  const envois: string[] = [];
  const contenus: { companyId: string; to: string; subject: string; text: string }[] = [];
  return {
    envois,
    contenus,
    envoyer: async (companyId, email) => {
      pendant?.();
      if (echec) throw new Error(echec);
      envois.push(email.to);
      contenus.push({ companyId, ...email });
    },
  };
}

test("envoi d'une offre : réservée avant l'e-mail, puis notée partie", async () => {
  const lignes = [brouillon()];
  const vu: unknown[][] = [];
  const t = transport(() => vu.push([lignes[0].status, lignes[0].send_error]));
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer });
  assert.deepEqual(r, { message: "Envoyé à essai@example.invalid." });
  assert.deepEqual(vu, [["envoye", ENVOI_EN_COURS]], "pendant l'envoi, le brouillon est déjà réservé et marqué « Envoi en cours »");
  assert.deepEqual(t.envois, ["essai@example.invalid"]);
  assert.deepEqual([lignes[0].outcome, lignes[0].send_error], ["en_attente", null], "envoi noté : la marque est effacée");
});

test("envoi d'une offre : retirée avant la réservation (remise à trier ailleurs), rien ne part", async () => {
  const lignes = [brouillon()];
  const t = transport();
  // La lecture a eu lieu ; la ligne disparaît juste avant la réservation.
  const client = avantLaReservation(fauxClient(lignes), () => lignes.splice(0, 1));
  const r = await sendSavedDraft(client, "d1", { envoyer: t.envoyer });
  assert.deepEqual(r, { error: "Cette lettre a été retirée entre-temps : rien n'est parti." });
  assert.deepEqual(t.envois, [], "aucun e-mail");
});

test("envoi d'une offre : une remise à trier pendant l'envoi ne la supprime pas (réservée, datée)", async () => {
  const lignes = [brouillon()];
  // Pendant l'envoi : « Remettre à trier » ne supprime que les brouillons non datés et dans un statut supprimable.
  const t = transport(() => {
    const i = lignes.findIndex((l) => l.sent_at === null && ["brouillon", "pret", "ignore"].includes(String(l.status)));
    if (i >= 0) lignes.splice(i, 1);
  });
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer });
  assert.deepEqual(r, { message: "Envoyé à essai@example.invalid." });
  assert.equal(lignes.length, 1, "l'offre est toujours là, notée partie");
  assert.equal(lignes[0].status, "envoye");
});

test("envoi d'une offre : un échec relâche la réservation, l'erreur reste sur le brouillon", async () => {
  const lignes = [brouillon()];
  const t = transport(undefined, "serveur d'envoi injoignable");
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer });
  assert.deepEqual(r, { error: "Envoi impossible : serveur d'envoi injoignable" });
  assert.deepEqual([lignes[0].status, lignes[0].sent_at, lignes[0].send_error], ["pret", null, "serveur d'envoi injoignable"]);
});

test("envoi d'une offre : si l'envoi ne peut pas être noté après l'e-mail, l'écran le dit", async () => {
  const lignes = [brouillon()];
  // Pendant l'envoi, la ligne disparaît malgré la réservation (cas extrême : suppression hors de l'application).
  const t = transport(() => lignes.splice(0, 1));
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer });
  assert.match(r.error ?? "", /^L'e-mail est parti à essai@example\.invalid, mais l'envoi n'a pas pu être noté/);
});

test("envoi d'une offre : déjà réservée ailleurs (deux appareils), le second n'envoie rien", async () => {
  const lignes = [brouillon()];
  const client = avantLaReservation(fauxClient(lignes), () => Object.assign(lignes[0], { status: "envoye", sent_at: "2026-11-15T09:00:00.000Z" }));
  const t = transport();
  assert.deepEqual(await sendSavedDraft(client, "d1", { envoyer: t.envoyer }), { error: "Cette lettre est déjà partie." });
  assert.deepEqual(t.envois, []);
});

// A4 : chacun des deux filtres de la réservation (statut, date d'envoi lue au départ) protège seul. Retirer l'un des deux
// fait échouer l'un des deux tests suivants.

test("réservation : seul le statut protège (écartée ailleurs, sans date), rien ne part", async () => {
  const lignes = [brouillon()];
  const t = transport();
  const client = avantLaReservation(fauxClient(lignes), () => (lignes[0].status = "ignore"));
  const r = await sendSavedDraft(client, "d1", { envoyer: t.envoyer });
  assert.deepEqual(r, { error: LETTRE_CHANGEE });
  assert.deepEqual(t.envois, []);
  assert.deepEqual([lignes[0].status, lignes[0].sent_at, lignes[0].send_error ?? null], ["ignore", null, null], "la ligne n'est pas touchée");
});

test("réservation : seule la date protège (datée ailleurs, statut resté « prêt »), rien ne part", async () => {
  const lignes = [brouillon()];
  const t = transport();
  const client = avantLaReservation(fauxClient(lignes), () => (lignes[0].sent_at = "2026-11-15T09:00:00.000Z"));
  const r = await sendSavedDraft(client, "d1", { envoyer: t.envoyer });
  assert.deepEqual(r, { error: LETTRE_CHANGEE });
  assert.deepEqual(t.envois, []);
  assert.deepEqual([lignes[0].status, lignes[0].sent_at], ["pret", "2026-11-15T09:00:00.000Z"]);
});

test("réservation : une offre remise en « Prêt » qui garde sa date d'envoi peut repartir ; un échec lui rend sa date (A2)", async () => {
  const DATE = "2026-11-02T10:00:00.000Z";
  const lignes: Ligne[] = [{ ...brouillon(), sent_at: DATE }];
  const echec = transport(undefined, "boîte pleine");
  assert.deepEqual(await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: echec.envoyer }), { error: "Envoi impossible : boîte pleine" });
  assert.deepEqual([lignes[0].status, lignes[0].sent_at, lignes[0].send_error], ["pret", DATE, "boîte pleine"], "remise exactement comme lue");
  const t = transport();
  assert.deepEqual(await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer }), { message: "Envoyé à essai@example.invalid." });
  assert.deepEqual(t.envois, ["essai@example.invalid"]);
  assert.equal(lignes[0].status, "envoye");
  assert.notEqual(lignes[0].sent_at, DATE, "la nouvelle date d'envoi est notée");
});

test("relâche : seulement notre réservation (filtre par date) ; sinon l'écran dit que l'offre n'a pas pu être remise", async () => {
  const lignes = [brouillon()];
  // Pendant notre envoi, un autre appareil note l'offre partie (autre date) ; notre e-mail échoue ensuite.
  const AUTRE = "2026-11-15T09:59:00.000Z";
  const t = transport(() => Object.assign(lignes[0], { sent_at: AUTRE, send_error: null }), "délai dépassé");
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer });
  assert.match(r.error ?? "", /^Envoi impossible : délai dépassé\. L'offre n'a pas pu être remise en l'état/);
  assert.deepEqual([lignes[0].status, lignes[0].sent_at, lignes[0].send_error], ["envoye", AUTRE, null], "l'envoi de l'autre appareil n'est pas défait");
});

test("relâche : si la base la refuse, l'offre reste marquée « Envoi en cours » et l'écran le dit", async () => {
  const lignes = [brouillon()];
  const t = transport(undefined, "serveur injoignable");
  // La base refuse la relâche (la modification qui porte l'erreur d'envoi) ; la réservation, elle, est passée.
  const client = fauxClient(lignes, (v) => v.send_error === "serveur injoignable");
  const r = await sendSavedDraft(client, "d1", { envoyer: t.envoyer });
  assert.match(r.error ?? "", /n'a pas pu être remise en l'état : elle peut s'afficher « Envoi non confirmé »/);
  assert.deepEqual([lignes[0].status, lignes[0].send_error], ["envoye", ENVOI_EN_COURS]);
});

test("renvoi d'une offre déjà partie : elle reste envoyée, marquée pendant l'envoi ; un échec garde sa date et dit l'erreur", async () => {
  const DATE = "2026-11-10T08:00:00.000Z";
  const partie = (): Ligne[] => [{ ...brouillon(), status: "envoye", sent_at: DATE, send_error: null, outcome: "en_attente" }];
  const lignes = partie();
  const vu: unknown[] = [];
  const t = transport(() => vu.push(lignes[0].send_error));
  assert.deepEqual(await sendSavedDraft(fauxClient(lignes), "d1", { resend: true, envoyer: t.envoyer }), { message: "Envoyé à essai@example.invalid." });
  assert.deepEqual(vu, [ENVOI_EN_COURS]);
  assert.deepEqual([lignes[0].status, lignes[0].send_error], ["envoye", null]);
  const autres = partie();
  const echec = transport(undefined, "refusé");
  assert.deepEqual(await sendSavedDraft(fauxClient(autres), "d1", { resend: true, envoyer: echec.envoyer }), { error: "Envoi impossible : refusé" });
  assert.deepEqual([autres[0].status, autres[0].sent_at, autres[0].send_error], ["envoye", DATE, "refusé"]);
});

test("envoi déjà en cours ailleurs (marque posée) : un second envoi est refusé, rien ne repart", async () => {
  const lignes = [brouillon()];
  const client = avantLaReservation(fauxClient(lignes), () => Object.assign(lignes[0], { status: "envoye", sent_at: "2026-11-15T09:00:00.000Z", send_error: ENVOI_EN_COURS }));
  const t = transport();
  assert.deepEqual(await sendSavedDraft(client, "d1", { envoyer: t.envoyer }), { error: "Un envoi de cette offre est déjà en cours : rien n'est reparti." });
  assert.deepEqual(t.envois, []);
});

test("« Oui, il est parti » : note l'envoi d'une offre marquée, une seule fois ; une offre non marquée est refusée", async () => {
  const lignes: Ligne[] = [{ ...brouillon(), status: "envoye", sent_at: "2026-11-15T09:00:00.000Z", send_error: ENVOI_EN_COURS }];
  assert.deepEqual(await confirmerEnvoi(fauxClient(lignes), "d1"), { message: "Envoi noté." });
  assert.deepEqual([lignes[0].status, lignes[0].send_error, lignes[0].outcome], ["envoye", null, "en_attente"]);
  assert.equal(lignes[0].sent_at, "2026-11-15T09:00:00.000Z", "la date d'envoi reste celle de la réservation");
  assert.deepEqual(await confirmerEnvoi(fauxClient(lignes), "d1"), { error: "Cette offre n'attend plus de confirmation : rechargez la page." });
});

test("ce qui part est inchangé : objet, texte et destinataire tels que rédigés ; expéditeur et copie cachée de l'entreprise", async () => {
  const lignes = [brouillon()];
  const t = transport();
  await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer });
  const attendu = outgoingEmail("prise_de_contact", brouillon().content as never, PROJET as never, ENTREPRISE as never)!;
  assert.deepEqual(t.contenus, [{ companyId: "c1", to: "essai@example.invalid", subject: attendu.subject, text: attendu.text }]);
  assert.equal(attendu.subject, "(Essai) Objet");
  assert.match(attendu.text, /^\(Essai\) Texte\n\n/);
  // L'enveloppe : l'adresse de l'entreprise en expéditeur et en copie cachée, le reste tel quel.
  const reglages = { smtp_user: "boite@example.invalid", from_name: '(Essai) "Entreprise"' };
  assert.deepEqual(contenuEnvoi(reglages, { to: "essai@example.invalid", subject: attendu.subject, text: attendu.text }), {
    from: '"(Essai) Entreprise" <boite@example.invalid>',
    to: "essai@example.invalid",
    bcc: "boite@example.invalid",
    subject: "(Essai) Objet",
    text: attendu.text,
  });
  // Adressé à la boîte elle-même : pas de copie cachée (sinon en double) ; sans nom, l'adresse seule.
  assert.deepEqual(contenuEnvoi({ smtp_user: "boite@example.invalid", from_name: null }, { to: " Boite@example.invalid", subject: "s", text: "t" }), {
    from: "boite@example.invalid",
    to: " Boite@example.invalid",
    subject: "s",
    text: "t",
  });
});

test("renvoi : la relâche ne touche que notre marque ; un « Oui, il est parti » noté pendant ce temps reste", async () => {
  const lignes: Ligne[] = [{ ...brouillon(), status: "envoye", sent_at: "2026-11-10T08:00:00.000Z", send_error: null, outcome: "en_attente" }];
  // Pendant notre renvoi, l'autre appareil confirme l'envoi (la marque s'efface) ; notre e-mail échoue ensuite.
  const t = transport(() => (lignes[0].send_error = null), "refusé");
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { resend: true, envoyer: t.envoyer });
  assert.match(r.error ?? "", /n'a pas pu être remise en l'état/);
  assert.equal(lignes[0].send_error, null, "la confirmation de l'autre appareil n'est pas recouverte par notre erreur");
});

// Tour 5 : renvoi d'une offre jamais confirmée, envoi en cours, « Oui, il est parti » à la date de la réservation.

const RESERVEE = "2026-11-01T09:00:00.000Z";
/** Une offre réservée il y a longtemps, jamais confirmée (« Envoi non confirmé »). */
const nonConfirmee = (): Ligne[] => [{ ...brouillon(), status: "envoye", sent_at: RESERVEE, send_error: ENVOI_EN_COURS }];
/** Une offre réservée à l'instant (un envoi normal en cours ailleurs). */
const enCours = (): Ligne[] => [{ ...brouillon(), status: "envoye", sent_at: new Date().toISOString(), send_error: ENVOI_EN_COURS }];

test("renvoi qui échoue d'une offre non confirmée : la marque reste, sa date aussi ; l'écran le dit (A2)", async () => {
  const lignes = nonConfirmee();
  const t = transport(undefined, "refusé par le serveur");
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { resend: true, envoyer: t.envoyer });
  assert.equal(r.error, "Envoi impossible : refusé par le serveur. L'offre reste « Envoi non confirmé » : vérifiez la copie dans votre boîte avant de réessayer.");
  assert.deepEqual([lignes[0].status, lignes[0].sent_at, lignes[0].send_error], ["envoye", RESERVEE, ENVOI_EN_COURS], "toujours non confirmée, jamais « contactée »");
});

test("renvoi réussi d'une offre non confirmée : un seul e-mail, l'envoi est noté", async () => {
  const lignes = nonConfirmee();
  const t = transport();
  assert.deepEqual(await sendSavedDraft(fauxClient(lignes), "d1", { resend: true, envoyer: t.envoyer }), { message: "Envoyé à essai@example.invalid." });
  assert.deepEqual(t.envois, ["essai@example.invalid"]);
  assert.equal(lignes[0].send_error, null);
  assert.notEqual(lignes[0].sent_at, RESERVEE);
});

test("deux renvois lancés ensemble : le verrou du renvoi (nouvelle date de réservation) n'en laisse partir qu'un (A3)", async () => {
  const lignes = nonConfirmee();
  // B a lu l'offre (non confirmée) ; juste avant sa réservation, A réserve son renvoi (nouvelle date, marque).
  const a = new Date().toISOString();
  const tB = transport();
  const client = fauxClient(lignes, undefined, () => Object.assign(lignes[0], { sent_at: a, send_error: ENVOI_EN_COURS }));
  assert.deepEqual(await sendSavedDraft(client, "d1", { resend: true, envoyer: tB.envoyer }), { error: "Un envoi de cette offre est déjà en cours : rien n'est reparti." });
  assert.deepEqual(tB.envois, [], "B n'envoie rien");
  assert.equal(lignes[0].sent_at, a, "la réservation de A est intacte");
});

test("renvoi pendant un envoi en cours (moins de cinq minutes) : refusé par le serveur, rien ne part (A3)", async () => {
  const lignes = enCours();
  const avant = { ...lignes[0] };
  const t = transport();
  assert.deepEqual(await sendSavedDraft(fauxClient(lignes), "d1", { resend: true, envoyer: t.envoyer }), {
    error: "Un envoi de cette offre est en cours : attendez quelques minutes avant de renvoyer. Rien n'est reparti.",
  });
  assert.deepEqual(t.envois, []);
  assert.deepEqual(lignes[0], avant, "rien n'est écrit");
});

test("« Oui, il est parti » pendant un envoi en cours : refusé ; plus tard, noté à la date de la réservation, relance comptée depuis elle (A3)", async () => {
  const recente = enCours();
  assert.deepEqual(await confirmerEnvoi(fauxClient(recente), "d1"), { error: "L'envoi est encore en cours : attendez quelques minutes avant de confirmer." });
  assert.equal(recente[0].send_error, ENVOI_EN_COURS);
  const lignes = nonConfirmee();
  assert.deepEqual(await confirmerEnvoi(fauxClient(lignes), "d1"), { message: "Envoi noté." });
  // Relance comptée depuis la réservation (dix jours), jamais avant demain (lot 4 : nextActionAfterSend pour toutes les lettres).
  const { todayZurich } = await import("@/lib/format");
  const { relanceProposee } = await import("./relance");
  const attendue = relanceProposee("app", PROJET as never, todayZurich(), "2026-11-01");
  assert.ok(attendue >= addDays(todayZurich(), 1) && (addDays("2026-11-01", FOLLOWUP_DAYS) < addDays(todayZurich(), 1) || attendue >= addDays("2026-11-01", FOLLOWUP_DAYS)));
  assert.deepEqual([lignes[0].sent_at, lignes[0].send_error, lignes[0].next_action_on], [RESERVEE, null, attendue]);
  // Une confirmation venue d'un autre écran entre-temps : la seconde est refusée.
  assert.deepEqual(await confirmerEnvoi(fauxClient(lignes), "d1"), { error: "Cette offre n'attend plus de confirmation : rechargez la page." });
});

test("« Oui, il est parti » : la marque ou la date a changé entre la lecture et l'écriture, rien n'est noté", async () => {
  const lignes = nonConfirmee();
  // Un renvoi vient de réserver (nouvelle date) entre la lecture et l'écriture de la confirmation.
  const client = fauxClient(lignes, undefined, () => (lignes[0].sent_at = new Date().toISOString()));
  assert.deepEqual(await confirmerEnvoi(client, "d1"), { error: "Cette offre n'attend plus de confirmation : rechargez la page." });
  assert.equal(lignes[0].send_error, ENVOI_EN_COURS);
});

// Tour 6.

test("renvoi : « Oui, il est parti » noté (même date) entre la lecture et la réservation, rien ne repart (verrou sur la marque, A2)", async () => {
  const lignes = nonConfirmee();
  const t = transport();
  // Un autre écran confirme l'envoi : la marque s'efface, la date de réservation reste la même.
  const client = fauxClient(lignes, undefined, () => Object.assign(lignes[0], { send_error: null, outcome: "en_attente" }));
  assert.deepEqual(await sendSavedDraft(client, "d1", { resend: true, envoyer: t.envoyer }), { error: LETTRE_CHANGEE });
  assert.deepEqual(t.envois, [], "l'e-mail ne repart pas");
  assert.deepEqual([lignes[0].sent_at, lignes[0].send_error], [RESERVEE, null]);
});

test("premier envoi d'une offre marquée remise en « Prêt » (éditeur) : refusé, en cours comme non confirmée (A1)", async () => {
  for (const [lignes, attendu] of [
    [enCours(), "Un envoi de cette offre est déjà en cours : rien n'est reparti."],
    [nonConfirmee(), "Envoi non confirmé : vérifiez la copie dans votre boîte, puis répondez « Oui, il est parti » ou « Renvoyer ». Rien n'est reparti."],
  ] as const) {
    lignes[0].status = "pret";
    const t = transport();
    assert.deepEqual(await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer }), { error: attendu });
    assert.deepEqual(t.envois, []);
    assert.equal(lignes[0].send_error, ENVOI_EN_COURS, "la marque reste");
  }
});

test("premier envoi : une marque posée entre la lecture et la réservation fait refuser (A1)", async () => {
  const lignes = [brouillon()];
  lignes[0].send_error = null;
  const t = transport();
  // Seule la marque change (statut et date intacts) : seul le filtre sur la marque peut refuser.
  const client = fauxClient(lignes, undefined, () => (lignes[0].send_error = ENVOI_EN_COURS));
  const r = await sendSavedDraft(client, "d1", { envoyer: t.envoyer });
  assert.ok(r.error);
  assert.deepEqual(t.envois, []);
});

// Tour 7.

test("après l'e-mail, l'envoi n'est noté que sur notre réservation : un texte régénéré entre-temps n'est jamais dit « envoyé » (A1)", async () => {
  const lignes = [brouillon()];
  lignes[0].send_error = null;
  // Pendant l'envoi, une régénération remplace la ligne par un nouveau brouillon (sans date, sans marque).
  const t = transport(() => Object.assign(lignes[0], { status: "brouillon", sent_at: null, send_error: null, content: { email_subject: "(Essai) Nouveau", email_body: "(Essai) Nouveau" } }));
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer });
  assert.match(r.error ?? "", /^L'e-mail est parti à essai@example\.invalid, mais l'envoi n'a pas pu être noté/);
  assert.deepEqual([lignes[0].status, lignes[0].sent_at, lignes[0].outcome], ["brouillon", null, null], "le nouveau texte n'est pas noté parti");
});

// Tour 8 : chaque filtre de l'enregistrement après l'e-mail (date de notre réservation, marque) protège seul.

test("après l'e-mail : un « Renvoyer » qui a reposé une marque neuve pendant le premier envoi ; le premier ne note rien (filtre de date, point 8)", async () => {
  const lignes = [brouillon()];
  lignes[0].send_error = null;
  const neuve = "2026-11-15T23:59:00.000Z";
  // Pendant notre envoi, une autre réservation (même marque, date neuve) remplace la nôtre.
  const t = transport(() => Object.assign(lignes[0], { sent_at: neuve, send_error: ENVOI_EN_COURS }));
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer });
  assert.match(r.error ?? "", /mais l'envoi n'a pas pu être noté/);
  assert.deepEqual([lignes[0].sent_at, lignes[0].send_error], [neuve, ENVOI_EN_COURS], "la réservation de l'autre envoi reste, jamais effacée par le nôtre");
});

test("après l'e-mail : notre marque remplacée (même date) pendant l'envoi ; rien n'est noté (filtre de marque, point 8)", async () => {
  const lignes = [brouillon()];
  lignes[0].send_error = null;
  // Pendant l'envoi, la marque laisse la place à une erreur posée ailleurs, la date de réservation restant la même.
  const t = transport(() => (lignes[0].send_error = "boîte pleine"));
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer });
  assert.match(r.error ?? "", /mais l'envoi n'a pas pu être noté/);
  assert.equal(lignes[0].send_error, "boîte pleine");
});

// ——— Lot 4 : une erreur du serveur d'envoi après la réception possible de l'e-mail garde la marque ———

test("erreur « incertain » (connexion coupée en route) : la marque reste, aucun second envoi ; « avant » : la réservation est relâchée", async () => {
  const { ENVOI_INCERTAIN } = await import("./send");
  const lignes = [brouillon()];
  const coupe: Transport = async () => {
    throw Object.assign(new Error("Connection closed unexpectedly"), { code: "ECONNECTION", moment: "incertain" });
  };
  assert.deepEqual(await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: coupe }), { error: ENVOI_INCERTAIN });
  assert.equal(lignes[0].status, "envoye");
  assert.equal(lignes[0].send_error, ENVOI_EN_COURS, "« Envoi non confirmé » : « Oui, il est parti » ou « Renvoyer »");
  assert.equal(typeof lignes[0].sent_at, "string");
  // Un second clic ne refait pas partir l'e-mail.
  let envois = 0;
  const compte: Transport = async () => void envois++;
  assert.ok((await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: compte })).error);
  assert.equal(envois, 0);

  const refusee = [brouillon()];
  const avant: Transport = async () => {
    throw Object.assign(new Error("Invalid login"), { code: "EAUTH", moment: "avant" });
  };
  const r = await sendSavedDraft(fauxClient(refusee), "d1", { envoyer: avant });
  assert.equal(r.error, "Envoi impossible : Invalid login");
  assert.deepEqual([refusee[0].status, refusee[0].sent_at, refusee[0].send_error], ["pret", null, "Invalid login"]);
});

test("relance : la date proposée suit la fin de l'enquête ; une date choisie à l'envoi la remplace ; une date hors bornes est refusée", async () => {
  const { relanceProposee } = await import("./relance");
  const { todayZurich } = await import("@/lib/format");
  const auj = todayZurich();
  const fin = addDays(auj, 4);
  const lignes: Ligne[] = [{ ...brouillon(), projects: { ...PROJET, inquiry_end: fin, offer_deadline: null } }];
  const t: Transport = async () => undefined;
  await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t });
  // La règle du jour où le test tourne (relanceProposee) : la veille de la fin, ou le vendredi d'avant quand la veille tombe un
  // week-end (une relance ne tombe jamais un samedi ni un dimanche). Chaque jour de la semaine, à dates fixes : relance.test.ts.
  assert.equal(lignes[0].next_action_on, relanceProposee("app", { kind: "enquete", offer_deadline: null, inquiry_end: fin }, auj));
  assert.ok(String(lignes[0].next_action_on) < fin, "avant la fin de l'enquête");
  assert.ok(![0, 6].includes(new Date(`${lignes[0].next_action_on}T12:00:00Z`).getUTCDay()), "jamais un week-end");
  const choisie = [brouillon()];
  await sendSavedDraft(fauxClient(choisie), "d1", { envoyer: t, relance: addDays(auj, 20) });
  assert.equal(choisie[0].next_action_on, addDays(auj, 20));
  const horsBornes = [brouillon()];
  let envois = 0;
  const compte: Transport = async () => void envois++;
  assert.deepEqual(await sendSavedDraft(fauxClient(horsBornes), "d1", { envoyer: compte, relance: auj }), {
    error: "Choisissez une date de relance entre demain et dans 180 jours.",
  });
  assert.equal(envois, 0, "rien n'est parti");
  assert.equal(horsBornes[0].status, "pret");
});

test("réservation : la lettre complétée ou corrigée entre la lecture et la réservation (autre date de modification), rien ne part", async () => {
  const lignes: Ligne[] = [{ ...brouillon(), updated_at: "2026-11-16T08:00:00.000Z" }];
  const t = transport();
  // Le report de la carte (ou une correction du destinataire) écrit la lettre pendant la vérification.
  const client = avantLaReservation(fauxClient(lignes), () =>
    Object.assign(lignes[0], { content: { email_subject: "(Essai) Objet", email_body: "(Essai) Texte complété" }, updated_at: "2026-11-16T08:00:01.000Z" }),
  );
  assert.deepEqual(await sendSavedDraft(client, "d1", { envoyer: t.envoyer }), { error: LETTRE_CHANGEE });
  assert.deepEqual(t.envois, []);
  assert.deepEqual([lignes[0].status, lignes[0].sent_at, lignes[0].send_error ?? null], ["pret", null, null], "la lettre reste à envoyer, intacte");
  // Relancé (la page relue) : la date de modification est relue au début de l'envoi, la lettre part, telle qu'elle est.
  assert.equal((await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer })).error, undefined);
  assert.equal(t.envois.length, 1);
  assert.match(t.contenus[0].text, /Texte complété/);
});

test("réservation : la date de modification est lue par l'envoi lui-même, jamais par l'onglet — un onglet ancien n'est pas bloqué par elle", async () => {
  // La lettre a été modifiée bien après l'ouverture de l'onglet (« Responsable », une retouche ailleurs) : l'envoi lit l'état
  // présent et part ; seule une écriture pendant l'envoi le fait refuser.
  const lignes: Ligne[] = [{ ...brouillon(), updated_at: "2026-11-16T10:00:00.000Z" }];
  const t = transport();
  assert.equal((await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer })).error, undefined);
  assert.equal(t.envois.length, 1);
});

test("relance choisie, envoi « incertain » puis « Oui, il est parti » : la date choisie reste", async () => {
  const { ENVOI_INCERTAIN } = await import("./send");
  const { todayZurich } = await import("@/lib/format");
  const choisie = addDays(todayZurich(), 30);
  const lignes = [brouillon()];
  const coupe: Transport = async () => {
    throw Object.assign(new Error("Connection closed unexpectedly"), { code: "ECONNECTION", moment: "incertain" });
  };
  assert.deepEqual(await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: coupe, relance: choisie }), { error: ENVOI_INCERTAIN });
  assert.equal(lignes[0].next_action_on, choisie, "gardée sur la réservation");
  assert.equal(lignes[0].send_error, ENVOI_EN_COURS);
  // Plus de cinq minutes après : « Oui, il est parti ».
  lignes[0].sent_at = new Date(Date.now() - 3600_000).toISOString();
  assert.deepEqual(await confirmerEnvoi(fauxClient(lignes), "d1"), { message: "Envoi noté." });
  assert.deepEqual([lignes[0].status, lignes[0].send_error, lignes[0].next_action_on], ["envoye", null, choisie]);
});

test("relance : une date déjà prévue mais passée ne reste pas à l'envoi, la date proposée la remplace ; une date à venir reste", async () => {
  const { relanceProposee } = await import("./relance");
  const { todayZurich } = await import("@/lib/format");
  const passee: Ligne[] = [{ ...brouillon(), next_action_on: "2026-01-05" }];
  await sendSavedDraft(fauxClient(passee), "d1", { envoyer: async () => undefined });
  assert.equal(passee[0].next_action_on, relanceProposee("app", PROJET as never));
  const avenir = addDays(todayZurich(), 40);
  const prevue: Ligne[] = [{ ...brouillon(), next_action_on: avenir }];
  await sendSavedDraft(fauxClient(prevue), "d1", { envoyer: async () => undefined });
  assert.equal(prevue[0].next_action_on, avenir);
});

test("draftSendBlocker : une offre déposée n'est pas « écartée »", async () => {
  const { draftSendBlocker } = await import("./send");
  const sans = (ligne: Ligne) =>
    ({
      rpc: async () => ({ data: [], error: null }),
      from: () => {
        const b = { select: () => b, eq: () => b, maybeSingle: async () => ({ data: ligne, error: null }) };
        return b;
      },
    }) as never;
  assert.equal(await draftSendBlocker(sans({ status: "pret", depose_le: "2026-11-15T10:00:00.000Z" }), "d1"), "Cette offre est déposée.");
  assert.equal(await draftSendBlocker(sans({ status: "ignore", depose_le: null }), "d1"), "Cette lettre a été mise de côté.");
  assert.equal(await draftSendBlocker(sans({ kind: "offre", status: "ignore", depose_le: null }), "d1"), "Cette offre a été mise de côté.");
  assert.equal(await draftSendBlocker(sans({ status: "envoye", depose_le: null }), "d1"), "Cette lettre est déjà partie.");
  // Point 9 : la carte incomplète selon la base (carte_manques) retient l'envoi, dite dans ses mots.
  const carte = {
    rpc: async () => ({ data: [{ draft_id: "d1", company_id: "c1", project_id: "p1", kind: "prise_de_contact", missing_recipient: false, placeholders: 0, empty_text: false, window_closed_on: null, common_message: false, holes: 0, fiche_manques: 0, questions_ready: false, letter_ready: false, sendable: false, carte_manques: ["la fonction du signataire"] }], error: null }),
  } as never;
  assert.equal(await draftSendBlocker(carte, "d1"), "Cette lettre ne peut plus partir : il manque la fonction du signataire sur la carte de l'entreprise.");
});

test("crochet resté dans ce qui part (« [Nom du signataire] ») : rien ne part, rien n'est réservé", async () => {
  const { crochetRestant } = await import("./crochets");
  const lignes: Ligne[] = [{ ...brouillon(), content: { email_subject: "Objet", email_body: "Meilleures salutations\n[Nom du signataire], [Fonction]" } }];
  let envois = 0;
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: async () => void envois++ });
  assert.deepEqual(r, { error: crochetRestant("[Nom du signataire]") });
  assert.equal(envois, 0);
  assert.deepEqual([lignes[0].status, lignes[0].sent_at, lignes[0].send_error ?? null], ["pret", null, null]);
});

test("adresse refusée par le serveur : la lettre n'est pas notée partie, l'écran dit la phrase telle quelle", async () => {
  const { ADRESSE_REFUSEE } = await import("@/mail/send");
  const lignes = [brouillon()];
  const refuse: Transport = async () => {
    throw Object.assign(new Error(ADRESSE_REFUSEE), { code: "EENVELOPE", moment: "avant", adresseRefusee: true });
  };
  assert.deepEqual(await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: refuse }), { error: `${ADRESSE_REFUSEE} Corrigez l'adresse ou passez par la poste.` });
  assert.deepEqual([lignes[0].status, lignes[0].sent_at, lignes[0].send_error], ["pret", null, ADRESSE_REFUSEE]);
});

test("crochets : dans la signature de la fiche, le message dit de corriger la carte ; le titre officiel repris dans l'objet des questions ne bloque pas", async () => {
  const { crochetDansLaSignature } = await import("./crochets");
  const signe: Ligne[] = [{ ...brouillon(), companies: { ...ENTREPRISE, signatory_name: "Jean Essai", signature: "[Fonction du signataire]" } }];
  assert.deepEqual(await sendSavedDraft(fauxClient(signe), "d1", { envoyer: async () => undefined }), { error: crochetDansLaSignature("[Fonction du signataire]") });
  // Une offre : l'objet « Questions — <titre simap> » reprend « [Lot 3] » tel quel de l'avis ; seules les questions comptent.
  const envois: string[] = [];
  const offre: Ligne[] = [{ ...brouillon(), kind: "offre", content: { questions: ["Le délai est-il ferme ?"] }, projects: { ...PROJET, title: "École de l'Essai [Lot 3] Carrelage" } }];
  const r = await sendSavedDraft(fauxClient(offre), "d1", { envoyer: async (_c, e) => void envois.push(e.subject) });
  assert.equal(r.error, undefined);
  assert.deepEqual(envois, ["Questions — École de l'Essai [Lot 3] Carrelage"]);
});

test("S3 : une lettre par e-mail dont la carte n'a pas de quoi signer (signataire, fonction, téléphone, e-mail) ne part pas ; rien n'est réservé", async () => {
  const lignes: Ligne[] = [{ ...brouillon(), companies: { ...ENTREPRISE, signatory_name: null, phone: null } }];
  let envois = 0;
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: async () => void envois++ });
  assert.deepEqual(r, { error: "Il manque le signataire et le téléphone de (Essai) Entreprise pour la signature de l'e-mail : remplissez la carte de l'entreprise." });
  assert.equal(envois, 0);
  assert.deepEqual([lignes[0].status, lignes[0].sent_at], ["pret", null]);
});

test("relecture finale, point 1 : l'envoi et « Oui, il est parti » gardent la formule et la politesse de l'e-mail qui part", async () => {
  const { recordDraftSent } = await import("./send");
  const civil = (): Ligne => ({ ...brouillon(), recipient_name: "Claire Dupont", recipient_civilite: "madame", content: { email_subject: "(Essai) Objet", email_body: "Madame, Monsieur,\n\n(Essai) Texte.\n\nVeuillez agréer, Madame, Monsieur, nos salutations." } });
  const lignes = [civil()];
  const t = transport();
  await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer });
  assert.equal(t.envois.length, 1);
  assert.match(t.contenus[0].text, /^Madame Dupont,/);
  assert.deepEqual([lignes[0].status, lignes[0].depart_appel, lignes[0].depart_politesse], ["envoye", "Madame Dupont,", "Veuillez agréer, Madame, nos salutations."]);
  // « Oui, il est parti » (envoyée depuis la messagerie du patron) : pareil, dans la même écriture que le départ.
  const ouvert = [civil()];
  assert.match((await recordDraftSent(fauxClient(ouvert), "d1")).message ?? "", /^Envoi noté\./);
  assert.deepEqual([ouvert[0].status, ouvert[0].depart_appel], ["envoye", "Madame Dupont,"]);
});
