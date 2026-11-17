import assert from "node:assert/strict";
import { test } from "node:test";
import { ENVOI_EN_COURS } from "@/offers/texte-envoi";
import { PARTIE_NON_ENREGISTREE, RELANCE_INCERTAINE, confirmFollowUpSent, sendFollowUp } from "./send";

// Relances : réservées avant l'e-mail (lot 4), comme les lettres. Faux client et faux transport : aucun e-mail réel.

type Ligne = Record<string, unknown>;
const ENTREPRISE = { id: "c1", name: "(Essai) Entreprise", legal_name: null, signature: null, signatory_name: null, signatory_role: null, phone: null, website: null };

function fauxClient(
  lignes: Ligne[],
  {
    echecEnregistrement = false,
    lettres = [{ id: "d1", outcome: "en_attente", next_action_on: null }] as Ligne[],
    ecarte = false,
    refusBase = null as null | ((valeurs: Ligne) => { code: string; message: string } | null),
  } = {},
) {
  return {
    // La décision du Tri pour l'entreprise (tri_decision_de) : « ecarter » si demandé.
    rpc: async (nom: string) => (assert.equal(nom, "tri_decision_de"), { data: ecarte ? [{ decision: "ecarter" }] : [], error: null }),
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const vises = () => (table === "follow_ups" ? lignes : table === "offer_drafts" ? lettres : []).filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        update: (v: Ligne) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        // « outcome.is.null,outcome.not.in.(gagne,perdu) » : pas encore de résultat clos.
        or: (expr: string) => (filtres.push((l) => (expr === "outcome.is.null,outcome.not.in.(gagne,perdu)" ? l.outcome == null || !["gagne", "perdu"].includes(String(l.outcome)) : true)), b),
        maybeSingle: async () => ({ data: vises()[0] ? { ...vises()[0] } : null, error: null }),
        then: (r: (x: unknown) => unknown) => {
          // L'enregistrement après l'e-mail (send_error effacé) : en panne si demandé.
          if (echecEnregistrement && valeurs && valeurs.send_error === null && valeurs.status === "envoye") return Promise.resolve({ data: null, error: { message: "panne" } }).then(r);
          // Le refus de la base (follow_ups_suivi_termine, 55000) sur une écriture de relance.
          const refus = table === "follow_ups" && valeurs ? refusBase?.(valeurs) : null;
          if (refus) return Promise.resolve({ data: null, error: refus }).then(r);
          const v = vises();
          if (valeurs) for (const l of v) Object.assign(l, valeurs);
          return Promise.resolve({ data: v.map((l) => ({ id: l.id })), error: null }).then(r);
        },
      };
      return b;
    },
  } as never;
}

const relance = (plus: Ligne = {}): Ligne => ({
  id: "f1",
  status: "a_valider",
  sent_at: null,
  send_error: null,
  subject: "Relance (Essai)",
  body: "Madame, Monsieur,\n\nNous revenons vers vous.",
  recipient_email: "bureau@example.invalid",
  draft_id: "d1",
  quote_id: null,
  offer_drafts: { status: "envoye", channel: "email", sent_via: "app", companies: ENTREPRISE },
  quotes: null,
  ...plus,
});

test("relance réservée avant l'e-mail : deux appuis en même temps, un seul e-mail ; la date d'envoi est celle de la réservation", async () => {
  const lignes = [relance()];
  let envois = 0;
  const transport = (async () => {
    envois++;
    // Pendant l'envoi, un second appui : la relance n'est plus à valider, rien ne repart.
    if (envois === 1) assert.deepEqual(await sendFollowUp(fauxClient(lignes), "f1", { envoyer: transport }), { error: "Un envoi de cette relance est déjà en cours : rien n'est reparti." });
    return "id";
  }) as never;
  assert.deepEqual(await sendFollowUp(fauxClient(lignes), "f1", { envoyer: transport }), { message: "Relance envoyée à bureau@example.invalid." });
  assert.equal(envois, 1);
  assert.deepEqual([lignes[0].status, lignes[0].send_error, typeof lignes[0].sent_at], ["envoye", null, "string"]);
});

test("relance : une erreur « avant » la remet à valider avec l'erreur ; « incertaine » garde la marque, puis « Oui, elle est partie » ou « Renvoyer »", async () => {
  const avant = [relance()];
  const refuse = (async () => {
    throw Object.assign(new Error("Invalid login"), { code: "EAUTH", moment: "avant" });
  }) as never;
  assert.deepEqual(await sendFollowUp(fauxClient(avant), "f1", { envoyer: refuse }), { error: "Envoi impossible : Invalid login" });
  assert.deepEqual([avant[0].status, avant[0].sent_at, avant[0].send_error], ["a_valider", null, "Invalid login"]);

  const incertaine = [relance()];
  const coupe = (async () => {
    throw Object.assign(new Error("Connection closed"), { code: "ECONNECTION", moment: "incertain" });
  }) as never;
  // Le texte de l'erreur est gardé dans la réponse (adresses masquées).
  assert.deepEqual(await sendFollowUp(fauxClient(incertaine), "f1", { envoyer: coupe }), { error: `${RELANCE_INCERTAINE} Réponse du serveur : Connection closed` });
  assert.deepEqual([incertaine[0].status, incertaine[0].send_error], ["envoye", ENVOI_EN_COURS]);
  // Moins de cinq minutes : ni confirmation, ni renvoi, ni nouvel envoi.
  assert.match((await confirmFollowUpSent(fauxClient(incertaine), "f1")).error ?? "", /encore en cours/);
  assert.match((await sendFollowUp(fauxClient(incertaine), "f1", { envoyer: coupe })).error ?? "", /déjà en cours/);
  // Plus vieille : « Renvoyer » part une fois ; « Oui, elle est partie » note l'envoi à la date de la réservation.
  incertaine[0].sent_at = new Date(Date.now() - 3600_000).toISOString();
  let envois = 0;
  assert.deepEqual(await sendFollowUp(fauxClient(incertaine), "f1", { renvoi: true, envoyer: (async () => void envois++) as never }), { message: "Relance envoyée à bureau@example.invalid." });
  assert.equal(envois, 1);
  assert.equal(incertaine[0].send_error, null);
  const autre = [relance({ status: "envoye", send_error: ENVOI_EN_COURS, sent_at: "2026-11-01T09:00:00.000Z" })];
  assert.deepEqual(await confirmFollowUpSent(fauxClient(autre), "f1"), { message: "Envoi noté." });
  assert.deepEqual([autre[0].send_error, autre[0].sent_at], [null, "2026-11-01T09:00:00.000Z"]);
});

test("relance : adresse refusée par le serveur, la phrase de la relance (pas celle de la lettre)", async () => {
  const { ADRESSE_REFUSEE } = await import("@/mail/send");
  const lignes = [relance()];
  const refuse = (async () => {
    throw Object.assign(new Error(ADRESSE_REFUSEE), { code: "EENVELOPE", moment: "avant", adresseRefusee: true });
  }) as never;
  assert.deepEqual(await sendFollowUp(fauxClient(lignes), "f1", { envoyer: refuse }), { error: `${ADRESSE_REFUSEE} Corrigez l'adresse du destinataire.` });
  assert.equal(lignes[0].status, "a_valider");
});

test("R2 : partie, mais l'enregistrement échoue → le patron le lit, la marque reste (« Oui, elle est partie »)", async () => {
  const lignes = [relance()];
  let envois = 0;
  assert.deepEqual(await sendFollowUp(fauxClient(lignes, { echecEnregistrement: true }), "f1", { envoyer: (async () => void envois++) as never }), { error: PARTIE_NON_ENREGISTREE });
  assert.equal(envois, 1);
  assert.deepEqual([lignes[0].status, lignes[0].send_error], ["envoye", ENVOI_EN_COURS]);
  assert.equal(PARTIE_NON_ENREGISTREE, "Partie, mais l'enregistrement a échoué : répondez « Oui, elle est partie ».");
});

test("R3 / C1 : le refus des crochets se fait dans sendFollowUp, sur le texte lu ; « [lien d'acceptation] » n'est permis que pour un devis", async () => {
  let envois = 0;
  const envoyer = (async () => void envois++) as never;
  const lettre = [relance({ body: "Bonjour,\n\nVoici le lien : [lien d'acceptation]" })];
  assert.match((await sendFollowUp(fauxClient(lettre), "f1", { envoyer })).error ?? "", /^Il reste « \[lien d'acceptation\] » dans le texte/);
  const signature = [relance({ offer_drafts: { status: "envoye", channel: "email", sent_via: "app", companies: { ...ENTREPRISE, signature: "[Fonction]" } } })];
  assert.match((await sendFollowUp(fauxClient(signature), "f1", { envoyer })).error ?? "", /dans la signature de l'entreprise/);
  assert.equal(envois, 0, "rien n'est parti");
  assert.deepEqual([lettre[0].status, lettre[0].sent_at], ["a_valider", null], "rien n'est réservé");
});

test("relance d'un devis corrigé depuis l'envoi (« corriger puis renvoyer ») : refusée, rien ne part", async () => {
  const lignes = [
    relance({
      draft_id: null,
      quote_id: "q1",
      offer_drafts: null,
      quotes: { sent_at: "2026-11-02T10:00:00Z", outcome: "devis", replied_at: null, version: 4, sent_version: 3, companies: ENTREPRISE },
    }),
  ];
  let envois = 0;
  const transport = (async () => (envois++, "id")) as never;
  assert.deepEqual(await sendFollowUp(fauxClient(lignes), "f1", { envoyer: transport }), {
    error: "Le devis a été corrigé depuis l'envoi : renvoyez-le au client avant de le relancer.",
  });
  assert.equal(envois, 0);
  assert.equal(lignes[0].status, "a_valider");
});

test("relecture, bloquant 1 : une relance proposée ne part plus après « C'est signé », « Gagnée » ou « Perdue », par aucun chemin", async () => {
  const { RELANCE_SIGNEE, RELANCE_PERDUE, recordFollowUpSent } = await import("./send");
  // Les phrases de la base, mot pour mot (follow_ups_suivi_termine, 20261117460000), pour une lettre comme pour une offre.
  for (const [kind, outcome, phrase] of [
    ["prise_de_contact", "gagne", RELANCE_SIGNEE],
    ["prise_de_contact", "perdu", RELANCE_PERDUE],
    ["offre", "gagne", RELANCE_SIGNEE],
    ["offre", "perdu", RELANCE_PERDUE],
  ] as const) {
    const lignes = [relance({ offer_drafts: { kind, status: "envoye", channel: "email", sent_via: "app", outcome, companies: ENTREPRISE } })];
    let envois = 0;
    const transport = (async () => void envois++) as never;
    // Envoyer (À valider, la lettre, l'offre : tous passent par sendFollowUp).
    assert.deepEqual(await sendFollowUp(fauxClient(lignes), "f1", { envoyer: transport }), { error: phrase }, `${kind} ${outcome}`);
    // « Oui, il est parti » depuis la messagerie.
    assert.deepEqual(await recordFollowUpSent(fauxClient(lignes), "f1"), { error: phrase });
    assert.equal(envois, 0);
    assert.equal(lignes[0].status, "a_valider", "rien n'est écrit");
  }
  // Renvoyer une relance réservée jamais confirmée, après la signature : refusé aussi.
  const reservee = [relance({ status: "envoye", send_error: ENVOI_EN_COURS, sent_at: "2026-11-01T09:00:00.000Z", offer_drafts: { kind: "prise_de_contact", status: "envoye", channel: "email", sent_via: "app", outcome: "gagne", companies: ENTREPRISE } })];
  assert.deepEqual(await sendFollowUp(fauxClient(reservee), "f1", { renvoi: true, envoyer: (async () => assert.fail("rien ne part")) as never }), { error: RELANCE_SIGNEE });
});

test("relecture, bloquant 1 : « Oui, elle est partie » sur une lettre signée depuis — notée partie, sans nouvelle date de relance", async () => {
  const reservee = [relance({ status: "envoye", send_error: ENVOI_EN_COURS, sent_at: "2026-11-01T09:00:00.000Z" })];
  const lettres = [{ id: "d1", outcome: "gagne", next_action_on: null }];
  assert.deepEqual(await confirmFollowUpSent(fauxClient(reservee, { lettres }), "f1"), { message: "Envoi noté." });
  assert.deepEqual([reservee[0].status, reservee[0].send_error], ["envoye", null]);
  assert.equal(lettres[0].next_action_on, null, "noterSigne l'avait effacée : elle ne revient pas");
  // Sans résultat noté : la prochaine action est posée, comme avant.
  const autre = [relance({ status: "envoye", send_error: ENVOI_EN_COURS, sent_at: "2026-11-01T09:00:00.000Z" })];
  const enAttente = [{ id: "d1", outcome: "en_attente", next_action_on: null }];
  await confirmFollowUpSent(fauxClient(autre, { lettres: enAttente }), "f1");
  assert.match(String(enAttente[0].next_action_on), /^\d{4}-\d{2}-\d{2}$/);
});

test("460000 : chantier écarté pour l'entreprise — le geste est arrêté avant la base, avec la phrase de la base ; un refus 55000 de la base remonte tel quel", async () => {
  const { RELANCE_ECARTEE, recordFollowUpSent } = await import("./send");
  const { readFileSync } = await import("node:fs");
  const migration = readFileSync("supabase/migrations/20261117460000_resultat_et_relances.sql", "utf8");
  for (const p of ["Ce chantier est signé : il n''y a plus de relance à prévoir.", "Ce chantier est perdu : il n''y a plus de relance à prévoir.", "Ce chantier est écarté : il n''y a plus de relance à prévoir."]) assert.ok(migration.includes(p), p);
  assert.equal(RELANCE_ECARTEE, "Ce chantier est écarté : il n'y a plus de relance à prévoir.");
  // Écarté : envoyer et « Oui, il est parti » arrêtés avant toute écriture.
  const lignes = [relance()];
  assert.deepEqual(await sendFollowUp(fauxClient(lignes, { ecarte: true }), "f1", { envoyer: (async () => assert.fail("rien ne part")) as never }), { error: RELANCE_ECARTEE });
  assert.deepEqual(await recordFollowUpSent(fauxClient(lignes, { ecarte: true }), "f1"), { error: RELANCE_ECARTEE });
  assert.equal(lignes[0].status, "a_valider");
  // Écarté entre la lecture et la réservation : la base refuse (55000), sa phrase remonte, rien ne part.
  const refusBase = (v: Ligne) => (v.status === "envoye" ? { code: "55000", message: RELANCE_ECARTEE } : null);
  const course = [relance()];
  let envois = 0;
  assert.deepEqual(await sendFollowUp(fauxClient(course, { refusBase }), "f1", { envoyer: (async () => void envois++) as never }), { error: RELANCE_ECARTEE });
  assert.equal(envois, 0);
  // « Oui, il est parti » refusé par la base : sa phrase, jamais « Enregistrement impossible ».
  assert.deepEqual(await recordFollowUpSent(fauxClient([relance()], { refusBase }), "f1"), { error: RELANCE_ECARTEE });
  // Un autre refus que 55000 : la phrase d'avant.
  const panne = (v: Ligne) => (v.status === "envoye" ? { code: "XX000", message: "panne" } : null);
  assert.deepEqual(await sendFollowUp(fauxClient([relance()], { refusBase: panne }), "f1", { envoyer: (async () => undefined) as never }), { error: "Enregistrement impossible : réessayez. Rien n'est parti." });
});
