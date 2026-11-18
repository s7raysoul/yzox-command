import assert from "node:assert/strict";
import { test } from "node:test";
import { avecLaCivilite } from "@/contacts/mise-en-page";
import {
  aLaCommune,
  dateEnLettres,
  deuxiemeLettre,
  POLITESSE_D_USAGE,
  prochaineRelanceProposee,
  SANS_NOUVELLES,
  texteAImprimer,
  TROU_COMMUNE,
  TROU_DATE,
} from "./relance-postale";
import {
  BASE_PAS_A_JOUR,
  DEJA_EN_PREPARATION,
  lireRelancePostale,
  modifierRelancePostale,
  PAS_PARTIE_PAR_LA_POSTE,
  preparerDeuxiemeLettre,
  relancePostee,
  relancesDuPdf,
  retirerRelancePostale,
  DEJA_POSTEE,
  POSTEE_NE_CHANGE_PLUS,
  POSTEE_NE_SE_RETIRE_PLUS,
  traduire,
} from "./relance-postale-serveur";

// La deuxième lettre par la poste (décision du patron, 17.11.2026) : le modèle mot pour mot, et ses gestes avec un faux client.
// Noms et adresses inventés, marqués « (Essai) » ; aucune base, aucun envoi, aucune IA.

const PREMIERE = [
  "Objet : Transformation d'une villa, chemin de l'Essai 7805 à Cully",
  "",
  "Madame, Monsieur,",
  "",
  "Nous avons pris connaissance de la mise à l'enquête de votre projet. (Essai)",
  "",
  "Dans l'attente de votre retour, nous vous prions d'agréer, Madame, Monsieur, nos salutations distinguées.",
].join("\n");
const LE_17 = new Date("2026-11-17T10:00:00Z");

test("deuxième lettre : le modèle, mot pour mot (la phrase choisie par le patron)", () => {
  assert.equal(SANS_NOUVELLES, "Sans nouvelles de votre part, nous nous permettons de revenir vers vous : nous restons à votre disposition pour une visite, un devis ou un conseil.");
  const r = deuxiemeLettre({ texte: PREMIERE, partieLe: "2026-11-05T09:00:00Z" }, "Cully", LE_17);
  assert.equal(r.objet, "Transformation d'une villa, chemin de l'Essai 7805 à Cully");
  assert.equal(
    r.texte,
    "Madame, Monsieur,\n\n" +
      "Nous vous avons écrit le 5 novembre au sujet de votre projet à Cully. Sans nouvelles de votre part, nous nous permettons de revenir vers vous : nous restons à votre disposition pour une visite, un devis ou un conseil.\n\n" +
      "Dans l'attente de votre retour, nous vous prions d'agréer, Madame, Monsieur, nos salutations distinguées.",
  );
  // Imprimée pour Madame Dupont : la formule et la politesse suivent la civilité (la règle de la lettre).
  assert.equal(
    texteAImprimer({ objet: r.objet, texte: avecLaCivilite(r.texte, "Claire Dupont", "madame", ["Cully"]) }),
    "Objet : Transformation d'une villa, chemin de l'Essai 7805 à Cully\n\n" +
      "Madame Dupont,\n\n" +
      "Nous vous avons écrit le 5 novembre au sujet de votre projet à Cully. Sans nouvelles de votre part, nous nous permettons de revenir vers vous : nous restons à votre disposition pour une visite, un devis ou un conseil.\n\n" +
      "Dans l'attente de votre retour, nous vous prions d'agréer, Madame, nos salutations distinguées.",
  );
});

test("deuxième lettre : rien d'inventé — un morceau qui manque devient « [à compléter : …] » ; la politesse d'usage sans politesse reconnue", () => {
  // La politesse de repli, gardée telle que le patron l'a vue (17.11.2026), mot pour mot.
  assert.equal(POLITESSE_D_USAGE, "Nous vous prions d'agréer, Madame, Monsieur, nos salutations distinguées.");
  const sans = deuxiemeLettre({ texte: "Madame, Monsieur,\n\n(Essai) Une lettre sans politesse.", partieLe: null }, "  ", LE_17);
  assert.equal(sans.objet, null);
  assert.equal(sans.texte, `Madame, Monsieur,\n\nNous vous avons écrit le ${TROU_DATE} au sujet de votre projet à ${TROU_COMMUNE}. ${SANS_NOUVELLES}\n\n${POLITESSE_D_USAGE}`);
  assert.equal(texteAImprimer(sans), sans.texte, "sans objet : pas de ligne « Objet : »");
  // Une lettre écrite d'un seul tenant (sans retour) : son objet et sa politesse se retrouvent quand même.
  const seul = deuxiemeLettre({ texte: PREMIERE.replace(/\n+/g, " "), partieLe: "2026-11-05T09:00:00Z" }, "Cully", LE_17);
  assert.equal(seul.objet, "Transformation d'une villa, chemin de l'Essai 7805 à Cully");
  assert.ok(seul.texte.endsWith("Dans l'attente de votre retour, nous vous prions d'agréer, Madame, Monsieur, nos salutations distinguées."));
  // La date : « 1er », l'année seulement si ce n'est pas celle d'aujourd'hui, le jour de Zurich.
  assert.equal(dateEnLettres("2026-11-01T09:00:00Z", LE_17), "1er novembre");
  assert.equal(dateEnLettres("2025-12-20T09:00:00Z", LE_17), "20 décembre 2025");
  assert.equal(dateEnLettres("2026-11-04T23:30:00Z", LE_17), "5 novembre");
  assert.equal(dateEnLettres("pas une date", LE_17), null);
  assert.deepEqual(["Cully", "Le Mont-sur-Lausanne", "Les Bioux", "La Tour-de-Peilz"].map(aLaCommune), ["à Cully", "au Mont-sur-Lausanne", "aux Bioux", "à La Tour-de-Peilz"]);
  // « Oui, postée » sans date : 10 jours, un samedi ou un dimanche avancé au lundi (la règle de la base).
  assert.equal(prochaineRelanceProposee("2026-11-17"), "2026-11-27");
  assert.equal(prochaineRelanceProposee("2026-11-18"), "2026-11-30", "samedi 28 → lundi 30");
  assert.equal(prochaineRelanceProposee("2026-11-19"), "2026-11-30", "dimanche 29 → lundi 30");
});

type Ligne = Record<string, unknown>;
function fauxClient(o: { lettre?: Ligne | null; relances?: Ligne[]; rpc?: (nom: string, a: Ligne) => { data: unknown; error: unknown } }) {
  const appels: { nom: string; args: Ligne }[] = [];
  const client = {
    appels,
    // tri_decision_de (le chantier écarté ?) : jamais noté dans les appels ; « ecarter » si la lettre d'essai le demande.
    rpc: async (nom: string, args: Ligne) =>
      nom === "tri_decision_de"
        ? { data: o.lettre?.ecarte ? [{ decision: "ecarter" }] : [], error: null }
        : (appels.push({ nom, args }), o.rpc ? o.rpc(nom, args) : { data: null, error: null }),
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let tri: { c: string; asc: boolean } | null = null;
      const lignes = () => {
        const l = (table === "offer_drafts" ? (o.lettre ? [o.lettre] : []) : (o.relances ?? [])).filter((x) => filtres.every((f) => f(x)));
        return tri ? [...l].sort((a, z) => (Number(a[tri!.c]) - Number(z[tri!.c])) * (tri!.asc ? 1 : -1)) : l;
      };
      const b = {
        select: () => b,
        eq: (c: string, v: unknown) => (filtres.push((l) => l[c] === v), b),
        in: (c: string, v: unknown[]) => (filtres.push((l) => v.includes(l[c])), b),
        limit: () => b,
        order: (c: string, o: { ascending: boolean }) => (tri = { c, asc: o.ascending }, b),
        maybeSingle: async () => ({ data: lignes()[0] ?? null, error: null }),
        then: (r: (x: unknown) => unknown) => Promise.resolve({ data: lignes(), error: null }).then(r),
      };
      return b;
    },
  };
  return client;
}

const LETTRE = { id: "d1", kind: "prise_de_contact", status: "envoye", channel: "courrier", sent_via: "courrier", sent_at: "2026-11-05T09:00:00Z", content: { cover_letter: PREMIERE }, projects: { commune: "Cully" } };

test("préparer : seulement pour une lettre partie par la poste ; le texte du modèle va à la base, qui copie le destinataire", async () => {
  const c = fauxClient({ lettre: LETTRE, rpc: () => ({ data: { id: "r1", draft: "d1", rang: 1, statut: "preparation" }, error: null }) });
  assert.deepEqual(await preparerDeuxiemeLettre(c as never, "d1", LE_17), { id: "r1", rang: 1, libelle: "Deuxième lettre" });
  const attendu = deuxiemeLettre({ texte: PREMIERE, partieLe: LETTRE.sent_at }, "Cully", LE_17);
  assert.deepEqual(c.appels, [{ nom: "relance_postale_preparer", args: { p_draft: "d1", p_texte: attendu.texte, p_objet: attendu.objet } }]);
  for (const autre of [{ status: "pret" }, { sent_via: "email" }, { kind: "offre" }]) {
    const x = fauxClient({ lettre: { ...LETTRE, ...autre } });
    assert.deepEqual(await preparerDeuxiemeLettre(x as never, "d1", LE_17), { error: PAS_PARTIE_PAR_LA_POSTE });
    assert.equal(x.appels.length, 0, "rien n'est demandé à la base");
  }
  const deja = fauxClient({ lettre: LETTRE, rpc: () => ({ data: null, error: { code: "55000", message: DEJA_EN_PREPARATION } }) });
  assert.deepEqual(await preparerDeuxiemeLettre(deja as never, "d1", LE_17), { error: DEJA_EN_PREPARATION });
  // La base pas encore à jour (fonction absente) : dit en clair.
  assert.equal(traduire({ code: "PGRST202", message: "Could not find the function" }), BASE_PAS_A_JOUR);
  assert.equal(traduire({ code: "55000", message: "unexpected\nstack" }), "Enregistrement impossible : réessayez.", "jamais un message brut");
});

const RELANCE = {
  id: "r1",
  draft_id: "d1",
  rang: 1,
  statut: "preparation",
  objet: "Transformation d'une villa, chemin de l'Essai 7805 à Cully",
  texte: deuxiemeLettre({ texte: PREMIERE, partieLe: LETTRE.sent_at }, "Cully", LE_17).texte,
  recipient_civilite: "madame",
  recipient_name: "Claire Dupont",
  recipient_address: "(Essai) Chemin 1\n1096 Cully",
  date_lettre: null,
  imprimee_le: null,
  postee_le: null,
  prochaine_relance_le: null,
  prepare_le: "2026-11-17T09:00:00Z",
  updated_at: "2026-11-17T09:00:00Z",
  offer_drafts: { project_id: "p1", projects: { commune: "Cully" }, companies: { name: "(Essai) Peinture SA", legal_name: null, address: "(Essai) Rue 1\n1630 Bulle", phone: null, email: null, base_locality: null, signatory_name: "(Essai) Jean", signatory_role: "Directeur", logo_path: null } },
};

test("lire, enregistrer, « Oui, postée » : l'aperçu avec la civilité, prête ou non, les champs reconnus seulement", async () => {
  const c = fauxClient({ relances: [RELANCE], rpc: (nom) => (nom === "relance_postale_trous" ? { data: [], error: null } : { data: null, error: null }) });
  const lu = await lireRelancePostale(c as never, "r1", LE_17);
  assert.ok(!("error" in lu));
  assert.equal(lu.pret, true);
  assert.equal(lu.prochaineProposee, "2026-11-27");
  assert.ok(lu.apercu.startsWith("Objet : Transformation d'une villa, chemin de l'Essai 7805 à Cully\n\nMadame Dupont,\n\n"));
  assert.equal("offer_drafts" in lu.relance, false);
  // Un passage à compléter (la base) : pas prête.
  const trou = fauxClient({ relances: [{ ...RELANCE, texte: `Madame, Monsieur,\n\nNous vous avons écrit le ${TROU_DATE}.` }], rpc: (nom) => (nom === "relance_postale_trous" ? { data: [{ champ: "cover_letter", jeton: TROU_DATE }], error: null } : { data: null, error: null }) });
  const pasPrete = await lireRelancePostale(trou as never, "r1", LE_17);
  assert.ok(!("error" in pasPrete) && pasPrete.pret === false);
  // Enregistrer : les champs connus vont tels quels à la base ; un champ inconnu, ou un texte vide, sont refusés ici.
  const m = fauxClient({ rpc: () => ({ data: { id: "r1", statut: "preparation", imprimee_le: null }, error: null }) });
  assert.deepEqual(await modifierRelancePostale(m as never, "r1", { texte: "Madame, Monsieur,\n\n(Essai) retouchée." }), { imprimeeLe: null });
  assert.deepEqual(m.appels, [{ nom: "relance_postale_modifier", args: { p_relance: "r1", p_modifs: { texte: "Madame, Monsieur,\n\n(Essai) retouchée." } } }]);
  assert.deepEqual(await modifierRelancePostale(m as never, "r1", { statut: "postee" } as never), { error: "Champ inconnu : rechargez la page." });
  assert.deepEqual(await modifierRelancePostale(m as never, "r1", { texte: "  " }), { error: "Le texte de la lettre ne peut pas être vide." });
  const p = fauxClient({ rpc: () => ({ data: { id: "r1", postee_le: "2026-11-17T15:00:00Z", date_lettre: "2026-11-17", prochaine_relance_le: "2026-11-27" }, error: null }) });
  assert.deepEqual(await relancePostee(p as never, "r1", null), { posteeLe: "2026-11-17T15:00:00Z", prochaineRelanceLe: "2026-11-27" });
  assert.deepEqual(p.appels[0], { nom: "relance_postale_postee", args: { p_relance: "r1", p_prochaine: undefined } });
  assert.deepEqual(await relancePostee(p as never, "r1", "27.11.2026"), { error: "Date de relance invalide." });
});

test("le PDF : rien n'est noté en le lisant ; datée du jour (en préparation) ou du départ (postée) ; un crochet, un passage ou un destinataire incomplet la mettent de côté", async () => {
  const trous = (a: Ligne) => ({ data: a.p_relance === "r4" ? [{ jeton: "[à compléter : nom]" }] : [], error: null });
  const c = fauxClient({
    relances: [
      { ...RELANCE, id: "r1", statut: "postee", date_lettre: "2026-11-05" },
      { ...RELANCE, id: "r2", texte: `Madame, Monsieur,\n\nNous vous avons écrit le ${TROU_DATE}.` },
      { ...RELANCE, id: "r4" },
      { ...RELANCE, id: "r5", recipient_address: "(Essai) sans NPA" },
      { ...RELANCE, id: "r6" },
    ],
    rpc: (nom, a) => (nom === "relance_postale_trous" ? trous(a) : { data: null, error: null }),
  });
  const r = await relancesDuPdf(c as never, ["r1", "r2", "r3", "r4", "r5", "r6"], LE_17);
  assert.deepEqual(r.lettres.map((l) => [l.relanceId, l.date.toISOString(), l.aNoter]), [
    ["r1", "2026-11-05T12:00:00.000Z", false],
    ["r6", "2026-11-17T12:00:00.000Z", true],
  ]);
  assert.equal(r.lettres[0].texte, texteAImprimer(RELANCE));
  assert.deepEqual([r.lettres[1].civilite, r.lettres[1].partie, r.lettres[1].communes], ["madame", false, ["Cully"]]);
  assert.deepEqual(r.refusees.map((x) => x.id), ["r2", "r3", "r4", "r5"]);
  assert.match(r.refusees[0].raison, /à compléter/);
  assert.match(r.refusees[2].raison, /Il reste 1 passage à compléter/);
  assert.match(r.refusees[3].raison, /destinataire est incomplet/);
  // Lire pour le PDF n'écrit rien : aucune note « imprimée ».
  assert.equal(c.appels.filter((x) => x.nom === "relance_postale_imprimee").length, 0);
});

test("relecture finale, point 5 : la route ne note imprimées que les relances du PDF fabriqué, après lui ; une note refusée reste « à imprimer »", async () => {
  const { noterRelancesImprimees } = await import("./relance-postale-serveur");
  const c = fauxClient({ rpc: (_n, a) => (a.p_relance === "r2" ? { data: null, error: { code: "55000", message: "Il reste un passage." } } : { data: { id: a.p_relance }, error: null }) });
  const origine = console.error;
  const journal: unknown[] = [];
  console.error = (...x: unknown[]) => void journal.push(x);
  try {
    assert.deepEqual(await noterRelancesImprimees(c as never, [{ id: "r1" }, { id: "r2" }]), ["r1"]);
  } finally {
    console.error = origine;
  }
  assert.deepEqual(journal, [["Relance non notée imprimée", { code: "55000" }]]);
  // La route : la note vient après buildLettersPdf (un PDF qui lève n'en note aucune).
  const { readFileSync } = await import("node:fs");
  const route = readFileSync("src/app/api/courrier/route.ts", "utf8");
  const fabrique = route.indexOf("await buildLettersPdf(");
  const note = route.indexOf("await noterRelancesImprimees(");
  assert.ok(fabrique > 0 && note > fabrique, "noter après avoir fabriqué le PDF");
  const serveur = readFileSync("src/offers/relance-postale-serveur.ts", "utf8");
  assert.ok(serveur.indexOf('rpc("relance_postale_imprimee"') > serveur.indexOf("export async function noterRelancesImprimees"), "seulement dans noterRelancesImprimees");
});

test("un refus arrivé sans code (la passerelle locale : « Something went wrong ») : la raison est relue dans l'état, jamais devinée", async () => {
  const brouille = { data: null, error: { message: "Something went wrong" } };
  const rpcPostee = (nom: string) => (nom === "relance_postale_trous" ? { data: [], error: null } : brouille);
  const postee = fauxClient({ relances: [{ ...RELANCE, statut: "postee" }], rpc: rpcPostee });
  assert.deepEqual(await modifierRelancePostale(postee as never, "r1", { texte: "autre" }), { error: POSTEE_NE_CHANGE_PLUS });
  assert.deepEqual(await relancePostee(postee as never, "r1", null), { error: DEJA_POSTEE });
  assert.deepEqual(await retirerRelancePostale(postee as never, "r1"), { error: POSTEE_NE_SE_RETIRE_PLUS });
  // En préparation avec un passage : la règle de la base, relue.
  const trou = fauxClient({ relances: [RELANCE], rpc: (nom) => (nom === "relance_postale_trous" ? { data: [{ jeton: TROU_DATE }], error: null } : brouille) });
  assert.deepEqual(await relancePostee(trou as never, "r1", null), { error: "Il reste 1 passage à compléter : la relance ne s'imprime pas encore." });
  // Préparer une deuxième fois : la relance déjà en préparation, relue.
  const deja = fauxClient({ lettre: LETTRE, relances: [{ ...RELANCE, draft_id: "d1" }], rpc: () => brouille });
  assert.deepEqual(await preparerDeuxiemeLettre(deja as never, "d1", LE_17), { error: DEJA_EN_PREPARATION });
  // Rien de connu : la phrase générique, jamais le message brut.
  const rien = fauxClient({ lettre: LETTRE, relances: [], rpc: () => brouille });
  assert.deepEqual(await preparerDeuxiemeLettre(rien as never, "d1", LE_17), { error: "Enregistrement impossible : réessayez." });
});

test("relecture finale, point 9 : la commune qui manque — le passage ne remplace que le nom, « à » reste ; « au », « aux » une fois complétée", async () => {
  const { contracterLaCommune } = await import("./relance-postale");
  const sans = deuxiemeLettre({ texte: PREMIERE, partieLe: "2026-11-05T09:00:00Z" }, null, LE_17);
  assert.ok(sans.texte.includes(`au sujet de votre projet à ${TROU_COMMUNE}. `));
  const complete = (nom: string) => contracterLaCommune(sans.texte.replace(TROU_COMMUNE, nom));
  assert.ok(complete("Cully").includes("votre projet à Cully."));
  assert.ok(complete("Le Mont-sur-Lausanne").includes("votre projet au Mont-sur-Lausanne."));
  assert.ok(complete("Les Bioux").includes("votre projet aux Bioux."));
  assert.ok(complete("La Tour-de-Peilz").includes("votre projet à La Tour-de-Peilz."));
  // Enregistrée telle que le patron l'a complétée : la contraction faite avant d'aller à la base.
  const m = fauxClient({ rpc: () => ({ data: { id: "r1", imprimee_le: null }, error: null }) });
  await modifierRelancePostale(m as never, "r1", { texte: sans.texte.replace(TROU_COMMUNE, "Le Mont-sur-Lausanne") });
  assert.ok(String((m.appels[0].args.p_modifs as { texte: string }).texte).includes("votre projet au Mont-sur-Lausanne."));
});

test("relecture finale, points 1 et 4 : la deuxième lettre garde ses formules à l'impression, se réimprime postée avec elles, et dit la date que portait la première", async () => {
  const { noterRelancesImprimees } = await import("./relance-postale-serveur");
  // Imprimée : les formules du PDF vont à relance_postale_imprimee (p_appel, p_politesse).
  const enPrep = fauxClient({ relances: [RELANCE], rpc: (nom) => (nom === "relance_postale_trous" ? { data: [], error: null } : { data: null, error: null }) });
  const pdf = await relancesDuPdf(enPrep as never, ["r1"], LE_17);
  assert.deepEqual(pdf.lettres[0].formulesAGarder, { appel: "Madame Dupont,", politesse: "Dans l'attente de votre retour, nous vous prions d'agréer, Madame, nos salutations distinguées." });
  const n = fauxClient({ rpc: () => ({ data: { id: "r1" }, error: null }) });
  await noterRelancesImprimees(n as never, [{ id: "r1", ...pdf.lettres[0].formulesAGarder! }]);
  assert.deepEqual(n.appels[0].args, { p_relance: "r1", p_appel: "Madame Dupont,", p_politesse: pdf.lettres[0].formulesAGarder!.politesse });
  // Le tableau de la relance porte les formules gardées : un postée se réimprime avec elles (ci-dessous).
  // Postée : la formule gardée vaut (partie, formule), même si la civilité de la relance a changé depuis.
  const postee = fauxClient({ relances: [{ ...RELANCE, statut: "postee", date_lettre: "2026-11-20", recipient_civilite: "monsieur", formule_appel: "Madame Dupont,", formule_politesse: "x" }] });
  const re = await relancesDuPdf(postee as never, ["r1"], LE_17);
  assert.deepEqual([re.lettres[0].partie, re.lettres[0].formule, re.lettres[0].aNoter, re.lettres[0].date.toISOString()], [true, "Madame Dupont,", false, "2026-11-20T12:00:00.000Z"]);
  // « Nous vous avons écrit le … » : la date que porte la première lettre (depart_date_lettre : imprimée le 3, postée le 5).
  const imprimeeLe3 = fauxClient({ lettre: { ...LETTRE, depart_date_lettre: "2026-11-03" }, rpc: () => ({ data: { id: "r9" }, error: null }) });
  await preparerDeuxiemeLettre(imprimeeLe3 as never, "d1", LE_17);
  assert.match(String(imprimeeLe3.appels[0].args.p_texte), /Nous vous avons écrit le 3 novembre au sujet/);
  // Partie avant ce code (rien de gardé) : le jour de son départ.
  const avant = fauxClient({ lettre: LETTRE, rpc: () => ({ data: { id: "r9" }, error: null }) });
  await preparerDeuxiemeLettre(avant as never, "d1", LE_17);
  assert.match(String(avant.appels[0].args.p_texte), /Nous vous avons écrit le 5 novembre au sujet/);
});

test("passage au navigateur, point 2 : la troisième lettre cite la date de la dernière lettre partie (la deuxième), et l'action rend le rang", async () => {
  const { libelleDeLaRelance } = await import("./relance-postale");
  const deuxiemePostee = { ...RELANCE, id: "r1", rang: 1, statut: "postee", date_lettre: "2026-11-17" };
  const c = fauxClient({ lettre: LETTRE, relances: [deuxiemePostee], rpc: () => ({ data: { id: "r2", draft: "d1", rang: 2, statut: "preparation" }, error: null }) });
  assert.deepEqual(await preparerDeuxiemeLettre(c as never, "d1", new Date("2026-11-28T10:00:00Z")), { id: "r2", rang: 2, libelle: "Troisième lettre" });
  const texte = String(c.appels[0].args.p_texte);
  assert.match(texte, /^Madame, Monsieur,\n\nNous vous avons écrit le 17 novembre au sujet de votre projet à Cully\. Sans nouvelles de votre part/);
  // Le reste du modèle ne change pas : même phrase du patron, même politesse, même objet.
  assert.equal(texte, deuxiemeLettre({ texte: PREMIERE, partieLe: "2026-11-17" }, "Cully", new Date("2026-11-28T10:00:00Z")).texte);
  assert.equal(c.appels[0].args.p_objet, "Transformation d'une villa, chemin de l'Essai 7805 à Cully");
  // Plusieurs relances postées : la plus récente compte.
  const deux = fauxClient({ lettre: LETTRE, relances: [deuxiemePostee, { ...deuxiemePostee, id: "r2", rang: 2, date_lettre: "2026-11-28" }], rpc: () => ({ data: { id: "r3", rang: 3 }, error: null }) });
  await preparerDeuxiemeLettre(deux as never, "d1", new Date("2026-12-10T10:00:00Z"));
  assert.match(String(deux.appels[0].args.p_texte), /Nous vous avons écrit le 28 novembre au sujet/);
  assert.deepEqual([1, 2, 3, 9, 10].map(libelleDeLaRelance), ["Deuxième lettre", "Troisième lettre", "Quatrième lettre", "Dixième lettre", "11e lettre"]);
});

test("passage au navigateur, point 5 : la garde d'essai retient « Oui, postée » et l'impression d'une relance dont le destinataire ou l'entreprise porte [Essai]", async () => {
  const { refusEssai } = await import("./relance-postale-serveur");
  const { CROCHET_ESSAI } = await import("./crochets");
  const societe = RELANCE.offer_drafts.companies;
  for (const variante of [
    { recipient_name: "[Essai] Claire Dupont" },
    { recipient_address: "[Essai] Chemin 1\n1096 Cully" },
    { offer_drafts: { ...RELANCE.offer_drafts, companies: { ...societe, name: "[Essai] Peinture du Léman" } } },
    { offer_drafts: { ...RELANCE.offer_drafts, companies: { ...societe, signatory_name: "[Essai] Jean" } } },
  ]) {
    const r = { ...RELANCE, ...variante };
    assert.equal(refusEssai(r as never), CROCHET_ESSAI, JSON.stringify(variante));
    // « Oui, postée » : refusé avant la base (rien ne lui est demandé).
    const c = fauxClient({ relances: [r] });
    assert.deepEqual(await relancePostee(c as never, "r1", null), { error: CROCHET_ESSAI });
    assert.equal(c.appels.filter((x) => x.nom === "relance_postale_postee").length, 0);
    // L'impression aussi.
    const pdf = await relancesDuPdf(fauxClient({ relances: [r], rpc: () => ({ data: [], error: null }) }) as never, ["r1"], LE_17);
    assert.deepEqual(pdf.refusees, [{ id: "r1", raison: CROCHET_ESSAI }]);
  }
  // Sans la marque (« (Essai) » entre parenthèses n'est pas la marque) : rien ne retient.
  assert.equal(refusEssai(RELANCE as never), null);
});

test("20261117340000 : « postée » sans impression, refus arrivé sans code — relu : « Imprimez-la d'abord… » ; suivi terminé ou annulée, dit aussi", async () => {
  const { IMPRIMEZ_D_ABORD, RELANCE_ANNULEE, SUIVI_TERMINE } = await import("./relance-postale-serveur");
  const brouille = (nom: string) => (nom === "relance_postale_trous" ? { data: [], error: null } : { data: null, error: { message: "Something went wrong" } });
  const jamaisImprimee = fauxClient({ lettre: LETTRE, relances: [{ ...RELANCE, imprimee_le: null }], rpc: brouille });
  assert.deepEqual(await relancePostee(jamaisImprimee as never, "r1", null), { error: IMPRIMEZ_D_ABORD });
  const terminee = fauxClient({ lettre: { ...LETTRE, outcome: "perdu" }, relances: [{ ...RELANCE, imprimee_le: "2026-11-17T09:00:00Z" }], rpc: brouille });
  assert.deepEqual(await relancePostee(terminee as never, "r1", null), { error: SUIVI_TERMINE });
  const annulee = fauxClient({ lettre: LETTRE, relances: [{ ...RELANCE, statut: "annulee", annulee_le: "2026-11-17T10:00:00Z", annulee_raison: "suivi_termine" }], rpc: brouille });
  assert.deepEqual(await relancePostee(annulee as never, "r1", null), { error: RELANCE_ANNULEE });
  // Une relance annulée ne s'imprime pas, et c'est dit.
  const pdf = await relancesDuPdf(annulee as never, ["r1"], LE_17);
  assert.deepEqual(pdf.refusees, [{ id: "r1", raison: RELANCE_ANNULEE }]);
});

test("relance par la poste d'une lettre d'essai : refusée même quand la relance ne porte pas la marque (la lettre la porte)", async () => {
  const { refusEssai } = await import("./relance-postale-serveur");
  const { CROCHET_ESSAI, refusEssaiDeLaLettre } = await import("./crochets");
  const r = { objet: "Relance", texte: "Madame, Monsieur,", recipient_name: "Bureau", recipient_address: "Rue 1\n1700 Fribourg" };
  assert.equal(refusEssai({ ...r, offer_drafts: { content: { cover_letter: "Lettre ordinaire" }, companies: {} } }), null);
  assert.equal(refusEssai({ ...r, offer_drafts: { content: { cover_letter: "[Essai] Lettre" }, companies: {} } }), CROCHET_ESSAI);
  assert.equal(refusEssai({ ...r, offer_drafts: { content: {}, recipient_address: "[Essai] Rue 2", companies: {} } }), CROCHET_ESSAI);
  for (const content of [{ email_subject: "[essai]" }, { email_body: "x [ Essai ] y" }, { questions: ["[Essai] ?"] }]) assert.equal(refusEssaiDeLaLettre({ content }), CROCHET_ESSAI, JSON.stringify(content));
  assert.equal(refusEssaiDeLaLettre({ content: { cover_letter: "Lettre (Essai)" } }), null);
});
