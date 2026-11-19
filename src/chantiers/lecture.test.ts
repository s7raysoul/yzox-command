import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { chercher, lancerAujourdhui, lancerChantiers, lignesADecider, lireAujourdhui, lireChantier, lireChiffresDuJour, lireJusqua, lireNouveauParEntreprise, lirePage, nouveauParEntreprise, rechercheValable } from "./lecture";

// Faux client : enregistre l'appel (fonction, arguments) et rend la réponse donnée.
function fauxClient(reponse: { data: unknown; error: { message: string } | null }) {
  const appels: { fn: string; args: Record<string, unknown> }[] = [];
  const client = {
    rpc(fn: string, args: Record<string, unknown>) {
      appels.push({ fn, args });
      return Promise.resolve(reponse);
    },
  };
  return { client: client as unknown as SupabaseClient<Database>, appels };
}

const LIGNE = {
  cle: "q:00000000-0000-4000-8000-0000000000b8",
  project_id: null,
  quote_id: "00000000-0000-4000-8000-0000000000b8",
  etape: "devis",
  hors_rail: null,
  rang: 4,
  sous_etat: "a_completer",
  blocage: "prix_manquant",
  company_ids: ["00000000-0000-4000-8000-0000000000e1"],
  sorte: "devis_plans",
  canton: null,
  commune: null,
  titre: "[Essai] Nouveaux balcons",
  architecte: null,
  client: "[Essai] Client",
  echeance_type: null,
  echeance_on: null,
  echeance_at: null,
  inquiry_end: null,
  offer_deadline: null,
  questions_on: null,
  relance_on: null,
  sent_via: null,
  entre_le: "2026-10-31T09:00:00+00:00",
  trous: 0,
  prix_manquants: 1,
  liasse_regle: null,
  tri: null,
  a_rendre: false,
  a_relire: false,
  questions_a_envoyer: false,
  en_attente_infos: false,
  devis_a_envoyer: false,
  devis_a_completer: true,
  relance_a_faire: false,
  listes: ["devis_a_completer", "devis"],
};

const CHIFFRES = {
  offres_a_rendre: 0,
  offres_a_decider: 0,
  a_trier: 0,
  a_relire: 0,
  questions_a_envoyer: 0,
  questions_prochain_delai: null,
  en_attente_infos: 0,
  devis_a_envoyer: 0,
  devis_a_completer: 1,
  relances: 0,
  offres_gardees_a_rendre: 0,
  messages_clients: 0,
  messages_clients_depuis: null,
  en_bloc: 0,
  groupes: 0,
  groupes_detail: [],
  etapes: { nouveau: 0, garde: 0, contacte: 0, devis: 1, signe: 0 },
  hors_rail: { perdu: 0, delai_passe: 0, mis_de_cote: 0, ecarte: 0, plus_tard: 0, en_bloc: 0, hors_metier: 0, clos: 0, reserve: 0 },
};

test("lirePage : une lecture donne les nombres et les lignes de la liste", async () => {
  const { client, appels } = fauxClient({
    data: { jour: "2026-11-15", chiffres: CHIFFRES, liste: "devis_a_completer", total: 1, apres: 0, suite: false, lignes: [LIGNE] },
    error: null,
  });
  const page = await lirePage(client, { entreprises: ["00000000-0000-4000-8000-0000000000e1"], liste: "devis_a_completer" });
  assert.equal(appels.length, 1, "un seul aller-retour");
  assert.equal(appels[0].fn, "chantiers_page");
  assert.deepEqual(appels[0].args, {
    p_companies: ["00000000-0000-4000-8000-0000000000e1"],
    p_liste: "devis_a_completer",
    p_limite: 300,
    p_apres: 0,
    p_note_min: undefined,
  });
  assert.equal(page.jour, "2026-11-15", "le jour vient de la base");
  assert.equal(page.chiffres.devisACompleter, 1);
  assert.equal(page.lignes[0].client, "[Essai] Client");
  assert.equal(page.lignes[0].devisACompleter, true);
  assert.equal(page.total, 1);
  assert.equal(page.suite, false);
});

test("lirePage : sans liste, le rail ; choix vide ou nul : toutes les entreprises ; limite plafonnée", async () => {
  const { client, appels } = fauxClient({ data: { jour: "2026-11-15", chiffres: CHIFFRES, total: 0, apres: 0, suite: false, lignes: [] }, error: null });
  await lirePage(client, { entreprises: [], limite: 10_000 });
  await lirePage(client, { entreprises: null });
  assert.equal(appels[0].args.p_companies, undefined);
  assert.equal(appels[0].args.p_liste, undefined);
  assert.equal(appels[0].args.p_limite, 500);
  assert.equal(appels[1].args.p_companies, undefined);
});

test("lirePage : une réponse coupée lève une erreur claire", async () => {
  // La page annonce 3 lignes à partir de la 1re, mais n'en contient qu'une.
  const coupee = fauxClient({ data: { jour: "2026-11-15", chiffres: CHIFFRES, total: 3, apres: 0, suite: false, lignes: [LIGNE] }, error: null });
  await assert.rejects(lirePage(coupee.client, { limite: 300 }), /coupée : 1 lignes reçues sur 3 annoncées/);
  // « suite » contredit le total.
  const fausseSuite = fauxClient({ data: { jour: "2026-11-15", chiffres: CHIFFRES, total: 1, apres: 0, suite: true, lignes: [LIGNE] }, error: null });
  await assert.rejects(lirePage(fausseSuite.client, {}), /coupée/);
  // Réponse sans total ni lignes, ou sans jour.
  const sansJour = fauxClient({ data: { chiffres: CHIFFRES, total: 0, apres: 0, suite: false, lignes: [] }, error: null });
  await assert.rejects(lirePage(sansJour.client), /réponse incomplète/);
  const vide = fauxClient({ data: { jour: "2026-11-15", chiffres: CHIFFRES }, error: null });
  await assert.rejects(lirePage(vide.client, {}), /réponse incomplète/);
});

test("lirePage : deuxième page", async () => {
  const { client, appels } = fauxClient({
    data: { jour: "2026-11-15", chiffres: CHIFFRES, total: 3, apres: 2, suite: false, lignes: [LIGNE] },
    error: null,
  });
  const page = await lirePage(client, { liste: "devis", limite: 2, apres: 2 });
  assert.deepEqual([appels[0].args.p_limite, appels[0].args.p_apres], [2, 2]);
  assert.equal(page.lignes.length, 1);
  assert.equal(page.apres, 2);
});

test("lirePage et lireChiffresDuJour : une erreur de la base se dit", async () => {
  const { client } = fauxClient({ data: null, error: { message: "permission denied" } });
  await assert.rejects(lirePage(client), /Lecture des chantiers impossible : permission denied/);
  await assert.rejects(lireChiffresDuJour(client), /Lecture des nombres du jour impossible/);
});

test("lireChiffresDuJour : la réponse est vérifiée", async () => {
  const { client, appels } = fauxClient({ data: { a_trier: 1 }, error: null });
  await assert.rejects(lireChiffresDuJour(client, {}), /manquant/);
  assert.equal(appels[0].fn, "chantiers_chiffres");
});

test("chercher : rangé par famille, texte trop court sans aller-retour, plafonné à 100 caractères", async () => {
  const { client, appels } = fauxClient({
    data: [
      { famille: "client", id: "a", project_id: null, titre: "[Essai] Client", detail: "[Essai]ville · 1 devis", sorte: null, canton: null, quand: "2026-10-31", company_ids: ["x"] },
      { famille: "devis", id: "b", project_id: "p", titre: "[Essai] Nouveaux balcons", detail: "2026-001", sorte: "done", canton: null, quand: "2026-10-31", company_ids: ["x"] },
      { famille: "inconnue", id: "c", project_id: null, titre: "?", detail: null, sorte: null, canton: null, quand: null, company_ids: null },
    ],
    error: null,
  });
  const r = await chercher(client, "essai client", 3);
  assert.deepEqual(Object.keys(r), ["chantier", "architecte", "client", "lettre", "devis"]);
  assert.equal(r.client[0].titre, "[Essai] Client");
  assert.equal(r.devis[0].projectId, "p");
  assert.deepEqual(appels[0].args, { p_q: "essai client", p_limite: 3 });

  await chercher(client, "a".repeat(250));
  assert.equal((appels[1].args.p_q as string).length, 100);

  const vide = await chercher(client, " k ");
  assert.equal(appels.length, 2, "pas d'aller-retour pour un caractère");
  assert.ok(Object.values(vide).every((l) => l.length === 0));
});

test("rechercheValable : deux caractères au moins, hors espaces", () => {
  assert.equal(rechercheValable("ab"), true);
  assert.equal(rechercheValable(" a "), false);
  assert.equal(rechercheValable(""), false);
});

// Faux client à réponses successives (pages), et chantiers_rail filtré sur un projet (.eq().limit()).
function clientPages(pages: unknown[], rail: unknown[] = []) {
  const appels: { fn: string; args: Record<string, unknown>; filtre?: unknown }[] = [];
  let i = 0;
  const client = {
    rpc(fn: string, args: Record<string, unknown>) {
      const appel: (typeof appels)[number] = { fn, args };
      appels.push(appel);
      if (fn === "chantiers_rail") {
        const suite = {
          eq: (_c: string, v: unknown) => ((appel.filtre = v), suite),
          limit: () => Promise.resolve({ data: rail.filter((r) => (r as { project_id: string }).project_id === appel.filtre), error: null }),
        };
        return suite;
      }
      return Promise.resolve({ data: pages[Math.min(i++, pages.length - 1)], error: null });
    },
  };
  return { client: client as unknown as SupabaseClient<Database>, appels };
}

const ligneCle = (n: number) => ({ ...LIGNE, cle: `q:${n}`, quote_id: `${n}` });

test("lireJusqua : au-delà de 500, les pages suivantes complètent les lignes, dédoublonnées par clé", async () => {
  const p1 = { jour: "2026-11-15", chiffres: CHIFFRES, total: 503, apres: 0, suite: true, lignes: Array.from({ length: 500 }, (_, k) => ligneCle(k)) };
  // La 2e page reprend une ligne déjà vue (elle a bougé) : elle n'est pas montrée deux fois.
  const p2 = { jour: "2026-11-15", chiffres: CHIFFRES, total: 503, apres: 500, suite: false, lignes: [ligneCle(499), ligneCle(500), ligneCle(501)] };
  const { client, appels } = clientPages([p1, p2]);
  const page = await lireJusqua(client, { liste: "reserve", nombre: 600 });
  assert.equal(appels.length, 2);
  assert.deepEqual([appels[1].args.p_apres, appels[1].args.p_limite], [500, 100]);
  assert.equal(page.lignes.length, 502);
  assert.equal(new Set(page.lignes.map((l) => l.cle)).size, 502);
  assert.equal(page.total, 503, "le nombre reste celui de la première lecture");
  assert.equal(page.suite, false);
});

test("lireJusqua : 50 lignes demandées, une seule lecture qui dit s'il en reste", async () => {
  const p1 = { jour: "2026-11-15", chiffres: CHIFFRES, total: 51, apres: 0, suite: true, lignes: Array.from({ length: 50 }, (_, k) => ligneCle(k)) };
  const { client, appels } = clientPages([p1]);
  const page = await lireJusqua(client, { liste: "clos", nombre: 50 });
  assert.equal(appels.length, 1);
  assert.equal(appels[0].args.p_limite, 50);
  assert.equal(page.suite, true);
});

test("lireChantier : une lecture directe par sa clé (p_cle, sans nombres) ; hors du choix, relue pour toutes", async () => {
  const brute = { ...LIGNE, cle: "p:p1", project_id: "p1", quote_id: null, etape: "garde", rang: 2, listes: ["garde"], sorte: "enquete", titre_court: "[Essai] Villa" };
  const appels: { fn: string; args: Record<string, unknown> }[] = [];
  let tour = 0;
  const client = {
    rpc(fn: string, args: Record<string, unknown>) {
      appels.push({ fn, args });
      // Rien pour l'entreprise choisie au premier tour, puis trouvé pour toutes.
      const lignes = args.p_companies && tour++ === 0 ? [] : [brute];
      return Promise.resolve({ data: { jour: "2026-11-15", chiffres: null, lignes }, error: null });
    },
  } as unknown as SupabaseClient<Database>;
  const lu = await lireChantier(client, "p1", null);
  assert.equal(lu?.liste, "garde");
  assert.equal(lu?.ligne.titreCourt, "[Essai] Villa");
  assert.equal(lu?.horsChoix, false);
  assert.deepEqual(appels[0], { fn: "chantiers_page", args: { p_companies: undefined, p_cle: "p:p1", p_chiffres: false } });
  appels.length = 0;
  const hors = await lireChantier(client, "p1", ["00000000-0000-4000-8000-0000000000e1"]);
  assert.equal(hors?.horsChoix, true);
  assert.deepEqual(
    appels.map((a) => (a.args.p_companies ? "choix" : "toutes")),
    ["choix", "toutes"],
  );
  const vide = { rpc: () => Promise.resolve({ data: { jour: "2026-11-15", chiffres: null, lignes: [] }, error: null }) } as unknown as SupabaseClient<Database>;
  assert.equal(await lireChantier(vide, "p1", null), null);
});

test("Nouveau lu sans aucune ligne (étapes Gardé à Signé) : les mêmes nombres, aucune ligne demandée ni attendue", async () => {
  const { client, appels } = fauxClient({ data: { jour: "2026-11-18", chiffres: CHIFFRES, liste: "nouveau", total: 1249, apres: 0, suite: true, lignes: [] }, error: null });
  const page = await lirePage(client, { entreprises: null, liste: "nouveau", limite: 0 });
  assert.equal(appels[0].args.p_limite, 0);
  assert.equal(appels[0].args.p_chiffres, undefined, "les nombres du jour sont lus comme avant");
  assert.deepEqual(page.lignes, []);
  // Les nombres lus sont ceux que rend la base, comme ceux de chantiers_chiffres (même empreinte vérifiée sur la base locale).
  assert.deepEqual(page.chiffres, await lireChiffresDuJour(fauxClient({ data: CHIFFRES, error: null }).client));
});

// 18.11.2026 (base de production trop petite pour des lectures lourdes en double) : Aujourd'hui ne relit pas les nombres, et
// ne lit pas une liste que les nombres disent vide.
function clientDAujourdhui(chiffres: typeof CHIFFRES & { offres_a_decider: number }) {
  const appels: Record<string, unknown>[] = [];
  const client = {
    rpc(fn: string, args: Record<string, unknown>) {
      appels.push({ fn, ...args });
      const avecNombres = args.p_chiffres !== false;
      const ligne = { ...LIGNE, cle: `q:${args.p_liste}`, listes: [args.p_liste] };
      const lignes = args.p_liste === "a_trier" ? [] : [ligne];
      return Promise.resolve({
        data: { jour: "2026-11-18", ...(avecNombres ? { chiffres } : {}), liste: args.p_liste, total: lignes.length, apres: 0, suite: false, lignes },
        error: null,
      });
    },
  } as unknown as SupabaseClient<Database>;
  return { client, appels };
}

test("lireAujourdhui : les nombres une seule fois ; une liste que les nombres disent vide n'est pas lue", async () => {
  // Chez le patron le 18.11.2026 : 1 chantier gardé, rien de contacté, aucun devis, rien de signé, aucun appel d'offres à décider.
  const duPatron = { ...CHIFFRES, offres_a_decider: 0, etapes: { nouveau: 1247, garde: 1, contacte: 0, devis: 0, signe: 0 } };
  const { client, appels } = clientDAujourdhui(duPatron);
  const lu = await lireAujourdhui(client, ["00000000-0000-4000-8000-0000000000e1"]);
  assert.deepEqual(appels.map((a) => [a.fn, a.p_liste, a.p_chiffres]), [
    ["chantiers_page", "a_trier", undefined],
    ["chantiers_page", "garde", false],
  ]);
  assert.deepEqual(lu.lignes.map((l) => l.cle), ["q:garde"]);
  // Les nombres bruts de la lecture « À trier » : ceux que chantiers_chiffres rendrait pour la même entreprise.
  assert.equal(lu.chiffresBruts, duPatron);
  assert.deepEqual(lu.chiffres, await lireChiffresDuJour(fauxClient({ data: duPatron, error: null }).client));
  // L'écran lit ses nombres du matin dans cette lecture : plus aucun chantiers_chiffres pour eux.
  const accueil = readFileSync("src/app/(app)/(coque)/page.tsx", "utf8");
  assert.match(accueil, /nombresDesChiffres\(trier\.chiffresBruts\)/);
  assert.doesNotMatch(accueil, /getNombresDuMatin|lireNombresDuMatin/);
});

test("lireAujourdhui : toutes les listes qui comptent des chantiers sont lues, dans l'ordre, et rangées comme avant", async () => {
  const pleines = { ...CHIFFRES, offres_a_decider: 12, etapes: { nouveau: 1247, garde: 3, contacte: 2, devis: 1, signe: 4 } };
  const { client, appels } = clientDAujourdhui(pleines);
  const lu = await lireAujourdhui(client, null);
  assert.deepEqual(appels.map((a) => [a.p_liste, a.p_limite, a.p_chiffres]), [
    ["a_trier", 8, undefined],
    ["offres_a_decider", 500, false],
    ["garde", 500, false],
    ["contacte", 500, false],
    ["devis", 500, false],
    ["signe", 500, false],
  ]);
  assert.deepEqual(lu.lignes.map((l) => l.cle), ["q:offres_a_decider", "q:garde", "q:contacte", "q:devis", "q:signe"]);
  assert.equal(lu.total, 5);
  // Rien du tout : une seule lecture.
  const vides = { ...CHIFFRES, offres_a_decider: 0, etapes: { nouveau: 0, garde: 0, contacte: 0, devis: 0, signe: 0 } };
  const rien = clientDAujourdhui(vides);
  assert.deepEqual((await lireAujourdhui(rien.client, null)).lignes, []);
  assert.equal(rien.appels.length, 1);
});

test("les nombres par entreprise : une seule lecture pour toutes les entreprises, dans l'ordre demandé", async () => {
  const pour = (cinq: number, quatre: number, total: number) => ({ ...CHIFFRES, etapes: { ...CHIFFRES.etapes, nouveau: total }, nouveau_par_note: { "0": 1, "1": 2, "2": 3, "3": 0, "4": quatre, "5": cinq } });
  const { client, appels } = fauxClient({ data: { b: pour(8, 291, 600), a: pour(0, 0, 12), illisible: null }, error: null });
  assert.deepEqual(await lireNouveauParEntreprise(client, ["a", "b", "absente", "illisible"]), [
    { id: "a", cinq: 0, quatre: 0, total: 12, sousTrois: 6 },
    { id: "b", cinq: 8, quatre: 291, total: 600, sousTrois: 6 },
  ]);
  assert.deepEqual(appels.map((x) => x.fn), ["chantiers_chiffres_par_entreprise"]);
  // Les mêmes nombres tirés de la réponse de l'accueil (par_entreprise) ; rien de rendu (une entreprise choisie) : aucune ligne.
  assert.equal(nouveauParEntreprise({ a: pour(1, 2, 3) }, ["a"])[0].total, 3);
  assert.deepEqual(nouveauParEntreprise(null, ["a"]), []);
});

test("les nombres par entreprise : la fonction absente de la base (ou une panne) laisse la rangée de côté, et le dit au journal", async () => {
  const journal: unknown[][] = [];
  const erreur = console.error;
  console.error = (...args: unknown[]) => void journal.push(args);
  try {
    const absente = { rpc: async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.chantiers_chiffres_par_entreprise" } }) } as unknown as SupabaseClient<Database>;
    assert.deepEqual(await lireNouveauParEntreprise(absente, ["a"]), []);
    assert.deepEqual(journal[0], ["Nombres par entreprise : lecture impossible", { code: "PGRST202", fonctionAbsente: true }]);
  } finally {
    console.error = erreur;
  }
});

test("lancerChantiers : Nouveau d'abord (la liste n'attend que lui), puis seulement les étapes que ses nombres disent non vides", async () => {
  const appels: Record<string, unknown>[] = [];
  const chiffres = { ...CHIFFRES, etapes: { nouveau: 1247, garde: 1, contacte: 0, devis: 2, signe: 0 } };
  let finNouveau!: () => void;
  const nouveauTenu = new Promise<void>((r) => (finNouveau = r));
  const client = {
    async rpc(fn: string, args: Record<string, unknown>) {
      appels.push({ fn, ...args });
      if (args.p_liste === "nouveau") await nouveauTenu;
      const lignes = args.p_liste === "nouveau" ? [] : [{ ...LIGNE, cle: `q:${args.p_liste}`, etape: args.p_liste, listes: [args.p_liste] }];
      return { data: { jour: "2026-11-18", ...(args.p_chiffres === false ? {} : { chiffres }), liste: args.p_liste, total: lignes.length, apres: 0, suite: false, lignes }, error: null };
    },
  } as unknown as SupabaseClient<Database>;
  const lu = lancerChantiers(client, { entreprises: null, limite: 0, noteMin: 3 });
  await new Promise((r) => setImmediate(r));
  // Tant que Nouveau n'a pas répondu, aucune étape n'est demandée.
  assert.deepEqual(appels.map((a) => [a.p_liste, a.p_limite, a.p_note_min]), [["nouveau", 0, 3]]);
  finNouveau();
  assert.equal((await lu.nouveau).chiffres.etapes.devis, 2);
  const page = await lu.page;
  assert.deepEqual(appels.slice(1).map((a) => [a.p_liste, a.p_limite, a.p_chiffres]), [
    ["garde", 300, false],
    ["devis", 300, false],
  ]);
  assert.deepEqual(page.lignes.map((l) => l.cle), ["q:garde", "q:devis"]);
  assert.equal(page.suite, false);
  assert.equal(page.liste, null);
});

test("lancerAujourdhui : le premier bloc n'attend que « À trier » ; les appels d'offres qui ferment dès leur liste ; un échec ne fait jamais de rejet oublié", async () => {
  const pleines = { ...CHIFFRES, offres_a_decider: 2, etapes: { nouveau: 1247, garde: 1, contacte: 0, devis: 0, signe: 0 } };
  const { client, appels } = clientDAujourdhui(pleines);
  const lu = lancerAujourdhui(client, null);
  const trier = await lu.trier;
  assert.equal(trier.chiffres.offresADecider, 2);
  await lu.listesLancees;
  const decider = await lu.decider;
  assert.deepEqual(lignesADecider(trier, decider)?.map((l) => l.cle), ["q:offres_a_decider"]);
  assert.deepEqual((await lu.tout).lignes.map((l) => l.cle), ["q:offres_a_decider", "q:garde"]);
  assert.deepEqual(appels.map((a) => a.p_liste), ["a_trier", "offres_a_decider", "garde"]);
  // Aucun appel d'offres à décider : rien n'est lu, la carte n'a aucune ligne.
  assert.deepEqual(lignesADecider(trier, null), []);
  // Une liste plus longue que ce qu'une lecture rend : seule toute la lecture peut dire les lignes (null).
  assert.equal(lignesADecider(trier, { ...decider!, total: 600 }), null);
  // La première lecture échoue : chaque promesse lève à qui l'attend, la suite de l'écran peut partir.
  const panne = { rpc: async () => ({ data: null, error: { message: "panne" } }) } as unknown as SupabaseClient<Database>;
  const rate = lancerAujourdhui(panne, null);
  await rate.listesLancees;
  await assert.rejects(rate.trier, /Lecture des chantiers impossible/);
  await assert.rejects(rate.decider, /Lecture des chantiers impossible/);
  await assert.rejects(rate.tout, /Lecture des chantiers impossible/);
});
