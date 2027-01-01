import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { estBaseOccupee } from "@/lib/supabase/base-occupee";
import { lancerChantiers, nombresParEntrepriseGardes, viderCacheParEntreprise } from "./lecture";
import { ecranAbsent, ecranDeLaReponse, lancerEcranChantiers, nouveauParEntrepriseDeLEcran } from "./lecture-ecran";

// L'écran Chantiers en une lecture : les mêmes listes et les mêmes nombres qu'avec les lectures d'avant ; le repli si la base
// ne connaît pas la fonction ; les nombres par entreprise gardés une minute sans lecture de plus.

const E1 = "00000000-0000-4000-8000-0000000000e1";
const E2 = "00000000-0000-4000-8000-0000000000e2";

const CHIFFRES = {
  offres_a_rendre: 0,
  offres_a_decider: 0,
  a_trier: 1245,
  a_relire: 0,
  questions_a_envoyer: 0,
  questions_prochain_delai: null,
  en_attente_infos: 0,
  devis_a_envoyer: 0,
  devis_a_completer: 0,
  relances: 0,
  offres_gardees_a_rendre: 0,
  messages_clients: 0,
  messages_clients_depuis: null,
  en_bloc: 0,
  groupes: 0,
  groupes_detail: [],
  nouveau_par_note: { "0": 1, "1": 2, "2": 3, "3": 40, "4": 300, "5": 7, sans: 0 },
  etapes: { nouveau: 1247, garde: 1, contacte: 0, devis: 1, signe: 0 },
  hors_rail: { perdu: 0, delai_passe: 0, mis_de_cote: 0, ecarte: 0, plus_tard: 0, en_bloc: 0, hors_metier: 0, clos: 0, reserve: 0 },
};
/** Les nombres sans filtre de note (un peu plus d'avis dans Nouveau). */
const SANS_FILTRE = { ...CHIFFRES, etapes: { ...CHIFFRES.etapes, nouveau: 1300 } };

const ligne = (cle: string, liste: string, etape: string) => ({
  cle,
  project_id: null,
  quote_id: cle.slice(2),
  etape,
  hors_rail: null,
  rang: 1,
  sous_etat: null,
  blocage: null,
  company_ids: [],
  sorte: "appel_offres",
  canton: "VD",
  commune: "Borex",
  titre: "Chantier",
  architecte: null,
  client: null,
  echeance_type: null,
  echeance_on: null,
  echeance_at: null,
  inquiry_end: null,
  offer_deadline: null,
  questions_on: null,
  relance_on: null,
  sent_via: null,
  entre_le: "2026-11-18T09:00:00+00:00",
  trous: 0,
  prix_manquants: 0,
  liasse_regle: null,
  tri: null,
  a_rendre: false,
  a_relire: false,
  questions_a_envoyer: false,
  en_attente_infos: false,
  devis_a_envoyer: false,
  devis_a_completer: false,
  relance_a_faire: false,
  listes: [liste],
});

const CLES: Record<string, string> = {
  nouveau: "q:00000000-0000-4000-8000-0000000000a1",
  garde: "q:00000000-0000-4000-8000-0000000000b1",
  devis: "q:00000000-0000-4000-8000-0000000000d1",
};

/** Lignes de Nouveau dans la liste (une page en lit 50). */
const TOTAL_NOUVEAU = 120;

/** Une réponse de chantiers_page, telle que la base la rend : Nouveau compte 120 lignes, Gardé et Devis une chacune. */
const page = (liste: string, avecNombres: boolean, limite = 50, apres = 0) => {
  const total = liste === "nouveau" ? TOTAL_NOUVEAU : 1;
  const n = Math.max(0, Math.min(limite, total - apres));
  const lignes = Array.from({ length: n }, (_, i) => ligne(liste === "nouveau" ? `q:00000000-0000-4000-8000-${String(apres + i + 1).padStart(12, "0")}` : CLES[liste], liste, liste));
  return { jour: "2026-11-22", ...(avecNombres ? { chiffres: CHIFFRES } : {}), liste, total, apres, suite: total > apres + limite, lignes, ...(liste === "nouveau" ? { suite_cle: "k1" } : {}) };
};
const PAR_ENTREPRISE = { [E1]: CHIFFRES, [E2]: { ...CHIFFRES, nouveau_par_note: { ...CHIFFRES.nouveau_par_note, "5": 1 } } };

/** La réponse de chantiers_ecran : chaque partie telle que la rend l'appel qu'elle remplace. */
const reponse = ({ noteMin = false, parEntreprise = false, limite = 50, apres = 0 } = {}) => ({
  jour: "2026-11-22",
  nouveau: page("nouveau", true, limite, apres),
  sans_filtre: noteMin ? SANS_FILTRE : null,
  etapes: { garde: page("garde", false), contacte: null, devis: page("devis", false), signe: null },
  par_entreprise: parEntreprise ? PAR_ENTREPRISE : null,
  day_counts: null,
});

type Appel = { fn: string; args: Record<string, unknown> };
type Mode = "repond" | "absente" | "panne" | "occupee" | "cle_refusee";

/** Faux client : chantiers_ecran répond (ou manque, ou tombe en panne) ; les lectures d'avant répondent comme la base. */
function client(mode: Mode) {
  const appels: Appel[] = [];
  const c = {
    async rpc(fn: string, args: Record<string, unknown> = {}) {
      appels.push({ fn, args });
      if (fn === "chantiers_ecran") {
        if (mode === "absente") return { data: null, error: { code: "PGRST202", message: "Could not find the function public.chantiers_ecran in the schema cache" } };
        if (mode === "panne") return { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
        if (mode === "occupee") return { data: null, error: { code: "YZ503", message: "Base occupee : la lecture n'a pas pu passer dans la file commune." } };
        if (mode === "cle_refusee") return { data: null, error: { code: "22023", message: "chantiers_page : clé de suite illisible" } };
        const apres = args.p_depart_note === "4" ? CHIFFRES.nouveau_par_note["5"] : Number(args.p_apres);
        return { data: reponse({ noteMin: args.p_note_min !== undefined, parEntreprise: args.p_par_entreprise === true, limite: Number(args.p_limite), apres }), error: null };
      }
      if (fn === "chantiers_page") return { data: page(String(args.p_liste), args.p_chiffres !== false, Number(args.p_limite), Number(args.p_apres ?? 0)), error: null };
      if (fn === "chantiers_chiffres") return { data: SANS_FILTRE, error: null };
      if (fn === "chantiers_chiffres_par_entreprise") return { data: PAR_ENTREPRISE, error: null };
      return { data: null, error: { code: "X", message: `fonction inattendue : ${fn}` } };
    },
  } as unknown as SupabaseClient<Database>;
  return { client: c, appels };
}

/** Le journal du serveur pendant un essai. */
async function avecJournal<T>(f: () => Promise<T>): Promise<{ rendu: T; journal: string[] }> {
  const journal: string[] = [];
  const erreur = console.error;
  console.error = (...args: unknown[]) => void journal.push(String(args[0]));
  try {
    return { rendu: await f(), journal };
  } finally {
    console.error = erreur;
  }
}

afterEach(() => viderCacheParEntreprise());

test("le type, l'entreprise, la note et la suite sont dans le seul appel de l'écran", async () => {
  const { client: c, appels } = client("repond");
  const lu = lancerEcranChantiers(c, { entreprises: [E1], type: "appel_offres", noteMin: 3, limite: 100, apresCle: "k0" });
  const [nouveau, suite, sansNote] = await Promise.all([lu.nouveau, lu.page, lu.sansFiltre]);
  assert.equal(nouveau.lignes.length, 100);
  assert.equal(suite.lignes.length, 102);
  assert.equal(sansNote?.etapes.nouveau, 1300);
  assert.deepEqual(appels, [{
    fn: "chantiers_ecran",
    args: { p_companies: [E1], p_sorte: "appel_offres", p_note_min: 3, p_limite: 100, p_apres: 0, p_apres_cle: "k0", p_limite_etapes: 300, p_par_entreprise: false, p_decomptes: false },
  }]);
});

test("Tout avec tableau par état pagine les dépôts et les devis signalés, sans modifier le total de l'étape", async () => {
  const base = reponse({ limite: 0 });
  const nouveau = { ...base.nouveau, chiffres: { ...CHIFFRES, etapes: { ...CHIFFRES.etapes, devis: 602 } } };
  const lignes = Array.from({ length: 300 }, (_, i) => ({
    ...ligne(`p:avis-${i}`, "devis", "devis"), project_id: `avis-${i}`, quote_id: null, sous_etat: "offre_deposee",
  }));
  const devis = { ...base.etapes.devis, liste: "suivis_devis", total: 301, offres_deposees: 300, suite: true, suite_cle: "apres-depots", lignes };
  const data = { ...base, nouveau, etapes: { ...base.etapes, devis } };
  const appels: Appel[] = [];
  const c = { rpc: async (fn: string, args: Record<string, unknown>) => {
    appels.push({ fn, args });
    return { data, error: null };
  } } as unknown as SupabaseClient<Database>;
  const options = { limite: 0, devisParEtat: true };
  const lue = await lancerEcranChantiers(c, options).page;
  assert.equal(appels.length, 1);
  assert.equal(appels[0].fn, "chantiers_ecran");
  assert.equal(appels[0].args.p_devis_par_etat, true);
  assert.equal(lue.chiffres.etapes.devis, 602);
  assert.equal(lue.totalSuivisDevis, 301);
  assert.equal(lue.offresDeposees, 300);
  assert.equal(lue.suitesEtapes?.devis, "apres-depots");
  assert.equal(lue.lignes.filter((l) => l.etape === "devis").length, 300);
  assert.throws(() => ecranDeLaReponse(base, options), /suivis de devis incohérents/);
  const suivi = { ...devis, lignes: [{ ...lignes[0], sous_etat: "devis_note" }, ...lignes.slice(1)] };
  const mixte = ecranDeLaReponse({ ...data, etapes: { ...data.etapes, devis: suivi } }, options);
  assert.equal(mixte.page.lignes.find((l) => l.etape === "devis")?.sousEtat, "devis_note");
  const trop = { ...devis, offres_deposees: 302 };
  assert.throws(() => ecranDeLaReponse({ ...data, etapes: { ...data.etapes, devis: trop } }, options), /nombre de dépôts/);
  const aucune = { ...devis, total: 0, offres_deposees: 0, lignes: [], suite: false, suite_cle: null };
  const sansOffre = ecranDeLaReponse({ ...data, etapes: { ...data.etapes, devis: aucune } }, options);
  assert.equal(sansOffre.page.totalSuivisDevis, 0);
  assert.equal(sansOffre.page.suitesEtapes?.devis, undefined);
});

test("le départ par note vient de la page filtrée, sans relire les compteurs", async () => {
  const { client: c, appels } = client("repond");
  const lu = lancerEcranChantiers(c, { type: "appel_offres", departNote: 4, limite: 120 });
  assert.equal((await lu.nouveau).apres, 7);
  assert.equal((await lu.nouveau).lignes.length, 113);
  assert.equal(appels.length, 1);
  assert.equal(appels[0].args.p_depart_note, "4");
  assert.equal(appels[0].args.p_apres, 0);
  assert.throws(() => ecranDeLaReponse({ ...reponse(), nouveau: { ...reponse().nouveau, apres: -1 } }, { departNote: "sans" }), /position/);
});

test("les nombres par entreprise de chaque type et de Tout restent séparés, sans lecture supplémentaire", async () => {
  const { client: c, appels } = client("repond");
  const cas = [[null, 7], ["appel_offres", 2], ["enquete", 5]] as const;
  for (const [type, cinq] of cas) {
    assert.equal(nombresParEntrepriseGardes({ type }), null);
    const valeur = { [E1]: { ...CHIFFRES, nouveau_par_note: { ...CHIFFRES.nouveau_par_note, "5": cinq } } };
    await nouveauParEntrepriseDeLEcran(c, [E1], { type, membre: true, deLEcran: Promise.resolve({ etat: "lu", valeur }), gardes: null });
  }
  for (const [type, cinq] of cas) {
    const gardes = nombresParEntrepriseGardes({ type });
    const options = { type, deLEcran: Promise.resolve({ etat: "a_lire" } as const), gardes };
    assert.equal((await nouveauParEntrepriseDeLEcran(c, [E1], { ...options, membre: true }))[0].cinq, cinq);
    if (type) assert.deepEqual(await nouveauParEntrepriseDeLEcran(c, [E1], { ...options, membre: false }), []);
  }
  assert.equal(appels.length, 0);
});

test("une ancienne base ne doit jamais remplacer une liste filtrée par Tout", async () => {
  for (const options of [{ type: "enquete" }, { type: "appel_offres" }, { departNote: 4 }, { devisParEtat: true }] as const) {
    const { client: c, appels } = client("absente");
    const lu = lancerEcranChantiers(c, { ...options, noteMin: 4, parEntreprise: true });
    await assert.rejects(lu.nouveau, { code: "PGRST202" });
    await assert.rejects(lu.page);
    await assert.rejects(lu.sansFiltre);
    assert.deepEqual(await lu.parEntreprise, { etat: "manque" });
    assert.equal(await lu.repli, false);
    assert.deepEqual(appels.map((appel) => appel.fn), ["chantiers_ecran"]);
  }
});

test("Chantiers en UNE lecture : Nouveau, les nombres, Gardé à Signé et les nombres sans filtre en sont tirés", async () => {
  const { client: c, appels } = client("repond");
  const lu = lancerEcranChantiers(c, { entreprises: [E1], limite: 50, apres: 0, noteMin: 4 });
  const [nouveau, toute, sansFiltre, parEntreprise, repli] = await Promise.all([lu.nouveau, lu.page, lu.sansFiltre, lu.parEntreprise, lu.repli]);
  // Une seule lecture ; ni nombres par entreprise (une entreprise est choisie) ni décomptes de la coque.
  assert.deepEqual(appels, [
    { fn: "chantiers_ecran", args: { p_companies: [E1], p_limite: 50, p_apres: 0, p_note_min: 4, p_limite_etapes: 300, p_par_entreprise: false, p_decomptes: false } },
  ]);
  assert.equal(repli, false);
  assert.equal(nouveau.jour, "2026-11-22");
  assert.equal(nouveau.chiffres.etapes.nouveau, 1247);
  assert.equal(nouveau.suiteCle, "k1");
  assert.equal(nouveau.lignes.length, 50);
  assert.equal(nouveau.suite, true);
  assert.deepEqual(toute.lignes.slice(50).map((l) => l.cle), [CLES.garde, CLES.devis]);
  assert.equal(sansFiltre?.etapes.nouveau, 1300);
  assert.deepEqual(parEntreprise, { etat: "a_lire" });
});

test("la lecture unique rend exactement ce que rendaient les lectures d'avant (mêmes lignes, même ordre, mêmes nombres)", async () => {
  for (const options of [
    { entreprises: null, limite: 50, apres: 0 },
    { entreprises: [E1], limite: 0, apres: 0 },
    { entreprises: [E1], limite: 50, apres: 100 },
  ]) {
    const avant = lancerChantiers(client("repond").client, options);
    const apres = lancerEcranChantiers(client("repond").client, options);
    assert.deepEqual(await apres.nouveau, await avant.nouveau);
    assert.deepEqual(await apres.page, await avant.page);
  }
  assert.deepEqual(ecranDeLaReponse(reponse(), { limite: 50 }).page, await lancerChantiers(client("repond").client, { limite: 50 }).page);
});

test("au-delà de 300 chantiers gardés, la clé de Gardé reste disponible à côté de celle de Nouveau", () => {
  const d = reponse();
  const garde = { ...d.etapes.garde, lignes: Array.from({ length: 300 }, (_, i) => ligne(`p:${i}`, "garde", "garde")), total: 303, suite: true, suite_cle: "cle-garde" };
  const lu = { ...d, nouveau: { ...d.nouveau, chiffres: { ...CHIFFRES, etapes: { ...CHIFFRES.etapes, garde: 303 } } }, etapes: { ...d.etapes, garde } };
  const { page } = ecranDeLaReponse(lu, { type: "appel_offres" });
  assert.deepEqual(page.suitesEtapes, { garde: "cle-garde" });
  assert.equal(page.suiteCle, "k1");
  assert.equal(page.suite, true);
  assert.equal(page.lignes.filter((l) => l.etape === "garde").length, 300);
  assert.throws(() => ecranDeLaReponse({ ...lu, etapes: { ...lu.etapes, garde: { ...garde, suite_cle: null } } }, {}), /suite de l'étape/);
});

test("une clé de suite : passée telle quelle, sans position ; refusée par la base (22023), elle le dit (cleRefusee)", async () => {
  const { client: c, appels } = client("repond");
  await lancerEcranChantiers(c, { limite: 50, apres: 120, apresCle: "k0" }).nouveau;
  assert.equal(appels[0].args.p_apres_cle, "k0");
  assert.equal(appels[0].args.p_apres, 0);
  const refusee = lancerEcranChantiers(client("cle_refusee").client, { limite: 50, apresCle: "k0" });
  await assert.rejects(refusee.nouveau, (e: { cleRefusee?: boolean; code?: string }) => e.cleRefusee === true && e.code === "22023");
  // Sans clé, un 22023 n'est pas une clé refusée (l'écran dit la panne, il ne ramène pas au début).
  await assert.rejects(lancerEcranChantiers(client("cle_refusee").client, { limite: 50 }).nouveau, (e: { cleRefusee?: boolean }) => e.cleRefusee === false);
});

test("la base sans la fonction (PGRST202) : les lectures d'avant, dans leur ordre d'avant, une fois, et le journal le dit", async () => {
  const { client: c, appels } = client("absente");
  const { rendu, journal } = await avecJournal(async () => {
    const lu = lancerEcranChantiers(c, { entreprises: [E1], limite: 50, apres: 0, noteMin: 4 });
    return Promise.all([lu.nouveau, lu.page, lu.sansFiltre, lu.parEntreprise, lu.repli]);
  });
  const [nouveau, toute, sansFiltre, parEntreprise, repli] = rendu;
  assert.deepEqual(
    appels.map((a) => `${a.fn}${a.args.p_liste ? `:${String(a.args.p_liste)}` : ""}`),
    ["chantiers_ecran", "chantiers_page:nouveau", "chantiers_chiffres", "chantiers_page:garde", "chantiers_page:devis"],
    "Nouveau, puis les nombres sans filtre, puis les étapes non vides : comme avant",
  );
  assert.equal(repli, true);
  assert.equal(journal.filter((l) => l.includes("chantiers_ecran")).length, 1);
  assert.deepEqual(await lancerChantiers(client("repond").client, { entreprises: [E1], limite: 50, noteMin: 4 }).page, toute);
  assert.equal(nouveau.chiffres.etapes.nouveau, 1247);
  assert.equal(sansFiltre?.etapes.nouveau, 1300);
  // Les nombres par entreprise se lisent à part, comme avant.
  assert.deepEqual(parEntreprise, { etat: "a_lire" });
});

test("une panne de la lecture : tout lève, rien n'est relu derrière ; la base occupée se reconnaît (YZ503)", async () => {
  const { client: c, appels } = client("panne");
  const lu = lancerEcranChantiers(c, { limite: 50, noteMin: 3, parEntreprise: true });
  await assert.rejects(lu.nouveau, /Lecture des chantiers impossible/);
  await assert.rejects(lu.page);
  await assert.rejects(lu.sansFiltre);
  assert.deepEqual(await lu.parEntreprise, { etat: "manque" });
  assert.equal(await lu.repli, false);
  assert.equal(appels.length, 1);
  const occupee = lancerEcranChantiers(client("occupee").client, { limite: 50 });
  await assert.rejects(occupee.nouveau, (e: unknown) => estBaseOccupee(e));
  assert.equal(ecranAbsent({ code: "PGRST202" }), true);
  // Fonction retirée de la base avant que PostgREST ait relu sa liste : même repli.
  assert.equal(ecranAbsent({ code: "42883" }), true);
  assert.equal(ecranAbsent(null), false);
  assert.equal(ecranAbsent({ code: "57014" }), false);
});

test("une réponse incomplète : Nouveau seul ne lève que pour lui ; une étape annoncée et absente ne fait échouer que les étapes", async () => {
  assert.throws(() => ecranDeLaReponse({ ...reponse(), nouveau: null }, { limite: 50 }), /réponse incomplète/);
  const sansGarde = { ...reponse(), etapes: { ...reponse().etapes, garde: null } };
  assert.throws(() => ecranDeLaReponse(sansGarde, { limite: 50 }), /« garde » compte 1 chantiers et n'est pas rendue/);
  // Avec une note minimale, les nombres sans filtre sont exigés.
  assert.throws(() => ecranDeLaReponse(reponse(), { limite: 50, noteMin: 4 }), /groupes_detail/);
  const c = {
    rpc: async () => ({ data: sansGarde, error: null }),
  } as unknown as SupabaseClient<Database>;
  const lu = lancerEcranChantiers(c, { limite: 50 });
  assert.equal((await lu.nouveau).lignes.length, 50);
  await assert.rejects(lu.page, /« garde »/);
});

test("« Toutes » : les nombres par entreprise viennent avec la lecture, sont gardés une minute pour un membre, puis ne sont plus redemandés", async () => {
  const ids = [E1, E2];
  const { client: c, appels } = client("repond");
  // Rien de gardé : demandés dans la lecture unique.
  assert.equal(nombresParEntrepriseGardes(), null);
  const lu = lancerEcranChantiers(c, { limite: 50, parEntreprise: true });
  const rangee = await nouveauParEntrepriseDeLEcran(c, ids, { membre: true, deLEcran: lu.parEntreprise, gardes: null });
  assert.deepEqual(rangee.map((r) => [r.id, r.cinq]), [[E1, 7], [E2, 1]]);
  assert.equal(appels.length, 1);
  assert.equal(appels[0].args.p_par_entreprise, true);
  // Gardés : la lecture suivante ne les demande pas, et la rangée ne coûte aucune lecture.
  const gardes = nombresParEntrepriseGardes();
  assert.ok(gardes);
  const suivant = client("repond");
  const lu2 = lancerEcranChantiers(suivant.client, { limite: 50, parEntreprise: false });
  const rangee2 = await nouveauParEntrepriseDeLEcran(suivant.client, ids, { membre: true, deLEcran: lu2.parEntreprise, gardes });
  assert.deepEqual(rangee2, rangee);
  assert.deepEqual(suivant.appels.map((a) => [a.fn, a.args.p_par_entreprise]), [["chantiers_ecran", false]]);
});

test("nombres par entreprise : un compte hors de l'équipe ne remplit ni ne lit le cache ; une lecture manquée ne relit rien", async () => {
  const ids = [E1, E2];
  const { client: c, appels } = client("repond");
  const lu = lancerEcranChantiers(c, { limite: 50, parEntreprise: true });
  await nouveauParEntrepriseDeLEcran(c, ids, { membre: false, deLEcran: lu.parEntreprise, gardes: null });
  assert.equal(nombresParEntrepriseGardes(), null, "jamais gardés pour un compte hors de l'équipe");
  // Hors de l'équipe, des nombres gardés ne lui sont pas servis : leur lecture d'avant.
  const hors = await nouveauParEntrepriseDeLEcran(c, ids, { membre: false, deLEcran: Promise.resolve({ etat: "a_lire" }), gardes: Promise.resolve(PAR_ENTREPRISE) });
  assert.equal(hors.length, 2);
  assert.deepEqual(appels.map((a) => a.fn), ["chantiers_ecran", "chantiers_chiffres_par_entreprise"]);
  // La lecture de l'écran a échoué : la rangée manque, sans lecture de plus.
  const panne = client("panne");
  const luPanne = lancerEcranChantiers(panne.client, { limite: 50, parEntreprise: true });
  await luPanne.nouveau.catch(() => undefined);
  assert.deepEqual(await nouveauParEntrepriseDeLEcran(panne.client, ids, { membre: true, deLEcran: luPanne.parEntreprise, gardes: null }), []);
  assert.equal(panne.appels.length, 1);
  // Base sans la fonction : leur lecture d'avant, et gardés.
  const absente = client("absente");
  const luAbsente = lancerEcranChantiers(absente.client, { limite: 50, parEntreprise: true });
  const { rendu } = await avecJournal(() => nouveauParEntrepriseDeLEcran(absente.client, ids, { membre: true, deLEcran: luAbsente.parEntreprise, gardes: null }));
  assert.equal(rendu.length, 2);
  assert.ok(absente.appels.some((a) => a.fn === "chantiers_chiffres_par_entreprise"));
  assert.ok(nombresParEntrepriseGardes());
  await luAbsente.page;
});

test("les nombres par entreprise ne sont demandés que pour toutes les entreprises", async () => {
  const { client: c, appels } = client("repond");
  const lu = lancerEcranChantiers(c, { entreprises: [E1], limite: 50, parEntreprise: true });
  assert.deepEqual(await lu.parEntreprise, { etat: "a_lire" });
  assert.equal(appels[0].args.p_par_entreprise, false);
});
