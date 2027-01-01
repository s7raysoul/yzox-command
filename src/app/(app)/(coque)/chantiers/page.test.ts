import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { lireLigne, type LigneBrute } from "@/chantiers/rail";

const E1 = "00000000-0000-4000-8000-0000000000e1";
const E2 = "00000000-0000-4000-8000-0000000000e2";
const actives = [
  { id: E1, name: "[Essai] Bois", material: "bois", short_name: null },
  { id: E2, name: "[Essai] Chauffage", material: "conduite", short_name: null },
];

// Le vrai rendu de la page, blocs compris. On ne remplace que les lectures et le routeur pendant ce test.
test("Chantiers choisit ses lectures avant de rendre les étapes, les gestes et les liens", async (t) => {
  const charger = createRequire(import.meta.url);
  function remplacer(chemin: string, fonctions: Record<string, unknown>) {
    const initial = charger(chemin);
    const entree = charger.cache[charger.resolve(chemin)]!;
    entree.exports = { ...initial, ...fonctions };
    t.after(() => { entree.exports = initial; });
  }

  const appels: [string, unknown?][] = [];
  const etapes = { nouveau: 0, garde: 0, contacte: 0, devis: 0, signe: 0 };
  const chiffres = {
    etapes, horsRail: { ecarte: 0, mis_de_cote: 0, plus_tard: 0 }, finProche: 0, nouveauxDuMatin: 0,
    nouveauParNote: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  };
  const page = { jour: "2026-11-17", apres: 0, total: 0, suite: false, lignes: [], chiffres };
  const avis = lireLigne({
    cle: "p:essai", project_id: "essai", company_ids: [E1], etape: "nouveau", hors_rail: null, sous_etat: null,
    blocage: null, sorte: "appel_offres", titre: "[Essai] Offre publique", commune: "Genève", echeance_type: null,
    liasse_regle: null, tri: "un_par_un", listes: ["nouveau"], note_tri: 4, entreprises_chantier: [{ id: E1, active: true, cochee: true, objet: false }],
  } as LigneBrute);
  const offre = {
    ...avis, etape: "devis", sousEtat: "offre_deposee", listes: ["devis"],
    quoteId: "ancien", devis: { numero: "ancien", statut: "perdu", ht: 100, ttc: null, prixManquants: 0 },
  };
  let nbDeposees = 1;
  let nbDevis = 1;
  let devisSignale = false;
  let depotsSurLaListe = 301;
  let params = new URLSearchParams();
  let sousLaNote = false;
  remplacer("next/navigation", {
    useRouter: () => ({}), useSearchParams: () => params, usePathname: () => "/chantiers",
    redirect: (destination: string) => { throw Object.assign(new Error("Redirection"), { destination }); },
  });
  remplacer("@/lib/auth", { requireUser: async () => ({ supabase: {}, user: { id: E1 } }), getProfile: async () => ({}) });
  remplacer("@/companies/choix-serveur", { getChoix: async () => null, getLectureEntreprises: async () => ({ lu: true, actives }) });
  let erreur: Error | null = null;
  remplacer("@/chantiers/lecture", {
    lirePage: async (_: unknown, options: { liste: string; limite: number; apresCle: string | null; entreprises: string[] | null }) => {
      appels.push(["liste", options]);
      if (erreur) throw erreur;
      if (options.liste === "devis" || options.liste === "suivis_devis") {
        return { ...page, liste: options.liste, lignes: [offre], total: 301, offresDeposees: depotsSurLaListe };
      }
      if (options.liste === "fin_proche") {
        const debut = options.apresCle ? 500 : 0;
        const total = 501;
        const lignes = Array.from({ length: Math.min(options.limite, total - debut) }, (_, i) => ({
          ...avis, cle: `p:garde-${debut + i}`, projectId: `garde-${debut + i}`, etape: "garde", listes: ["garde", "fin_proche"],
        }));
        if (!options.entreprises && debut === 0) lignes[1] = { ...avis, cle: "p:nouveau", projectId: "nouveau", etape: "nouveau", listes: ["nouveau", "fin_proche"] };
        return { ...page, chiffres: { ...chiffres, finProche: total }, lignes, total, suite: debut + lignes.length < total, suiteCle: "apres-500" };
      }
      return page;
    },
    nombresParEntrepriseGardes: (options: unknown) => { appels.push(["cache", options]); return null; },
  });
  remplacer("@/chantiers/lecture-ecran", {
    lancerEcranChantiers: (_: unknown, options: { limite: number; type: string | null; apresCle: string | null; devisParEtat?: boolean }) => {
      appels.push(["écran", options]);
      const avecOffres = options.type !== "enquete";
      etapes.devis = etapes.nouveau = chiffres.nouveauParNote[4] = Number(avecOffres);
      const nbSuivis = nbDeposees + Number(devisSignale);
      if (options.devisParEtat) etapes.devis = nbDevis + nbSuivis;
      const deposees = Array.from({ length: Math.min(nbDeposees, 300) }, (_, i) => ({
        ...offre, cle: `p:depot-${i}`, projectId: `depot-${i}`,
      }));
      const suivis = devisSignale
        ? [...deposees, { ...offre, cle: "p:suivi", projectId: "suivi", sorte: "enquete", sousEtat: "devis_note" }].slice(0, 300)
        : deposees;
      const nouveau = { ...page, lignes: options.limite && avecOffres && !options.apresCle ? [avis] : [], total: etapes.nouveau };
      return {
        nouveau: Promise.resolve(nouveau),
        page: Promise.resolve(options.devisParEtat ? {
          ...page, lignes: suivis, totalSuivisDevis: nbSuivis, offresDeposees: nbDeposees, suite: nbSuivis > 300,
          suitesEtapes: nbSuivis > 300 ? { devis: "cle-offres" } : {},
        } : { ...page, lignes: avecOffres ? [...nouveau.lignes, offre] : [] }),
        sansFiltre: Promise.resolve(sousLaNote ? { ...chiffres, etapes: { ...etapes, nouveau: 2 }, nouveauxDuMatin: 2 } : null),
      };
    },
    nouveauParEntrepriseDeLEcran: async (_: unknown, ids: string[], options: { type: string | null }) => {
      appels.push(["entreprises", options.type]);
      return ids.map((id) => ({ id, total: etapes.nouveau, quatre: etapes.nouveau, cinq: 0, sousTrois: 0 }));
    },
  });
  remplacer("@/chantiers/lecture-recherche", {
    lireCommune: async (_: unknown, options: unknown) => { appels.push(["commune", options]); throw erreur; },
  });
  remplacer("@/quotes/par-etat", { lireLesDevisParEtat: async () => {
    appels.push(["devis"]);
    const devis = Array.from({ length: nbDevis }, (_, i) => ({
      id: `d-${i}`, companyId: E1, number: String(i), titre: "[Essai] Plans", etat: "a_finir", aFinir: "pret", montantTTC: null,
    }));
    return {
      erreur: null, listes: { a_finir: devis, a_relancer: [], envoye: [], signe: [], perdu: [] },
      nombres: { a_finir: nbDevis, a_relancer: 0, envoye: 0, signe: 0, perdu: 0 },
    };
  } });
  remplacer("@/triage/sous-note", { lireEcartsEnBloc: async () => { appels.push(["écarts"]); return []; } });
  const { MessagesProvider } = charger("@/kit/message");
  const { EntrepriseProvider } = charger("../../shell/entreprise-choix");
  const chantiers: typeof import("./page").default = charger("./page").default;
  async function rendu(recherche: Record<string, string>) {
    appels.length = 0;
    params = new URLSearchParams(recherche);
    const element = await chantiers({ searchParams: Promise.resolve(recherche) });
    const flux = await renderToReadableStream(createElement(MessagesProvider, null, createElement(EntrepriseProvider, { entreprises: actives, choix: null, perime: false }, element)));
    await flux.allReady;
    const html = (await new Response(flux).text()).replaceAll("&amp;", "&");
    return { html, cle: element.key, lectures: appels.map(([nom]) => nom) };
  }

  const toutes = await rendu({ etape: "devis", entreprise: E1 });
  assert.deepEqual(toutes.lectures, ["devis", "écran"]);
  assert.equal((appels[1][1] as { devisParEtat: boolean }).devisParEtat, true);
  assert.match(toutes.html, /Vos devis, rangés par état/);
  assert.match(toutes.html, /Offre déposée, en attente de la décision/);
  assert.ok(toutes.html.includes(`href="/chantiers/depot-0?depuis=chantiers:devis&entreprise=${E1}"`));
  assert.doesNotMatch(toutes.html, /chantiers\/devis\/ancien/);
  nbDevis = 301;
  nbDeposees = 0;
  const seulementDevis = await rendu({ etape: "devis", entreprise: E1 });
  assert.equal(seulementDevis.html.match(/href="\/chantiers\/devis\/d-\d+"/g)?.length, 602, "301 devis, une fois dans chaque présentation");
  assert.doesNotMatch(seulementDevis.html, /Voir la suite|Offres déposées/);
  nbDevis = 1;
  nbDeposees = 301;
  const nombreuxDepots = await rendu({ etape: "devis", entreprise: E1, note: "4" });
  assert.match(nombreuxDepots.html, /Offres déposées<\/span>.*?301<\/span>/);
  assert.ok(nombreuxDepots.html.includes(`href="/chantiers?etape=devis&note=4&entreprise=${E1}&apres=cle-offres&p=301&suivis=1"`));
  const derniereOffre = await rendu({ etape: "devis", entreprise: E1, note: "4", apres: "cle-offres", p: "302", suivis: "1" });
  assert.deepEqual(appels, [["liste", { entreprises: [E1], liste: "suivis_devis", type: null, limite: 300, apres: 0, apresCle: "cle-offres" }]]);
  assert.match(derniereOffre.html, /Avis 301 sur 301/, "la liste a rétréci depuis la clé");
  assert.doesNotMatch(derniereOffre.html, /Vos devis, rangés par état|chantiers\/devis\/|Voir la suite|Avis 302/);
  nbDeposees = 1;
  // Un devis signalé depuis une lettre ne figure pas dans le tableau des devis de l’application.
  devisSignale = true;
  nbDeposees = 0;
  for (nbDevis of [0, 1]) {
    const suivi = await rendu({ etape: "devis", entreprise: E1, note: "3" });
    assert.equal(suivi.html.match(/Devis signalé comme envoyé</g)?.length, 2, "visible dans les deux présentations");
    assert.ok(suivi.html.includes(`href="/chantiers/suivi?depuis=chantiers:devis&note=3&entreprise=${E1}"`));
    assert.doesNotMatch(suivi.html, /chantiers\/devis\/ancien|Offre déposée, en attente/);
  }
  nbDeposees = 300;
  const suivisMixtes = await rendu({ etape: "devis", entreprise: E1 });
  assert.match(suivisMixtes.html, /Devis et offres déposées<\/span>.*?301<\/span>/);
  assert.match(suivisMixtes.html, /Voir la suite des devis et offres déposées/);
  devisSignale = false;

  const devis = await rendu({ etape: "devis", type: "appel_offres", note: "4", entreprise: E1 });
  assert.deepEqual(devis.lectures, ["écran"]);
  assert.deepEqual(appels[0][1], { entreprises: [E1], limite: 0, type: "appel_offres", apres: 0, apresCle: null, departNote: null, noteMin: null, parEntreprise: false });
  assert.match(devis.html, /Offres déposées/);
  assert.equal(devis.html.match(/Offre déposée, en attente de la décision/g)?.length, 2, "la liste et les colonnes");
  assert.doesNotMatch(devis.html, /\/chantiers\/devis\/|Vos devis, rangés par état|>Perdu</);
  assert.ok(devis.html.indexOf("Type de chantier") < devis.html.indexOf("Étapes des chantiers"));
  assert.ok(devis.html.includes(`href="/chantiers?etape=devis&type=enquete&note=4&entreprise=${E1}"`));
  assert.ok(devis.html.includes(`href="/chantiers?etape=nouveau&type=appel_offres&note=4&entreprise=${E1}"`));
  assert.ok(devis.html.includes(`href="/chantiers?liste=ecarte&type=appel_offres&note=4&entreprise=${E1}"`));
  assert.ok(devis.html.includes(`href="/chantiers/essai?depuis=chantiers:devis&type=appel_offres&note=4&entreprise=${E1}"`));
  const suiteDevis = await rendu({ etape: "devis", type: "appel_offres", note: "4", entreprise: E1, apres: "cle-suite", p: "301" });
  assert.deepEqual(appels, [["liste", { entreprises: [E1], liste: "devis", type: "appel_offres", limite: 300, apres: 0, apresCle: "cle-suite" }]]);
  assert.match(suiteDevis.html, /Avis 301 sur 301/);
  assert.match(suiteDevis.html, /Offres déposées/);
  assert.doesNotMatch(suiteDevis.html, /Devis en cours/);
  assert.match(suiteDevis.html, /Revenir au début/);
  assert.ok(suiteDevis.html.includes(`href="/chantiers?etape=devis&type=appel_offres&note=4&entreprise=${E1}"`));

  depotsSurLaListe = 1;
  const dernierDepot = await rendu({ etape: "devis", type: "appel_offres", entreprise: E1, apres: "cle-suite", p: "301" });
  assert.match(dernierDepot.html, /Devis et offres déposées<\/span>.*?301<\/span>/, "le titre décrit toute la liste malgré un seul dépôt en dernière page");

  const tri = await rendu({ type: "appel_offres", note: "4", dn: "4" });
  assert.deepEqual(tri.lectures, ["cache", "écran", "entreprises"]);
  assert.deepEqual(appels[0][1], { type: "appel_offres" });
  assert.equal(appels[2][1], "appel_offres");
  assert.deepEqual(appels[1][1], { entreprises: null, limite: 50, type: "appel_offres", apres: 0, apresCle: null, departNote: 4, noteMin: 4, parEntreprise: true });
  assert.match(tri.html, /aria-label="Garder Genève/);
  assert.match(tri.html, /href="\/chantiers\/essai\?depuis=chantiers:nouveau&type=appel_offres&note=4"/);
  assert.match(tri.html, /aria-label="Écarter Genève/);
  assert.doesNotMatch(tri.html, /Écarter les avis notés/);
  assert.ok(tri.html.includes(`href="/chantiers?etape=nouveau&type=appel_offres&note=4&entreprise=${E2}"`));
  const fin = await rendu({ type: "appel_offres", note: "4", n: "100", apres: "cle-suite", p: "501", pour: "toutes~4~appel_offres" });
  assert.match(fin.html, /Il ne reste plus d’avis après cette position/);
  assert.match(fin.html, /Revenir au début/);
  assert.doesNotMatch(fin.html, /Tout est trié/);
  const bascule = fin.html.match(/<nav aria-label="Type de chantier"[\s\S]*?<\/nav>/)?.[0] ?? "";
  assert.deepEqual(Array.from(bascule.matchAll(/href="([^"]+)"/g), (m) => m[1]), [
    "/chantiers?etape=nouveau&note=4",
    "/chantiers?etape=nouveau&type=appel_offres&note=4",
    "/chantiers?etape=nouveau&type=enquete&note=4",
  ]);
  const vide = await rendu({ type: "enquete", note: "4" });
  assert.notEqual(tri.cle, vide.cle, "un autre type remet les décisions à zéro");
  assert.doesNotMatch(vide.html, /Tout est trié/);
  assert.match(vide.html, /Aucune mise à l’enquête/);
  assert.doesNotMatch(vide.html, /Voir toutes les notes|Essayez avec toutes les notes/);
  assert.match(vide.html, /href="\/chantiers\?etape=nouveau&note=4"[^>]*>Revenir à Tout/);
  sousLaNote = true;
  const notes = await rendu({ type: "enquete", note: "4" });
  assert.match(notes.html, /Voir toutes les notes/);
  assert.match(notes.html, /liste=nouveaux_du_matin&type=enquete&note=4/);
  sousLaNote = false;
  assert.match((await rendu({})).html, /Écarter les avis notés/);

  const ecartes = await rendu({ liste: "ecarte", type: "enquete", note: "4", n: "2500", entreprise: E1 });
  assert.deepEqual(appels, [["liste", { entreprises: [E1], liste: "ecarte", type: "enquete", limite: 500, apres: 0, apresCle: null }]]);
  assert.ok(ecartes.html.includes(`href="/chantiers?liste=ecarte&type=appel_offres&note=4&entreprise=${E1}"`));
  assert.match(ecartes.html, /Pour les annuler, choisissez « Tout »/);
  assert.deepEqual((await rendu({ liste: "ecarte" })).lectures, ["liste", "écarts"]);

  // Une seule suite pour cette liste, même quand les offres des 500 premières places sont toutes gardées.
  const proches = { liste: "fin_proche", type: "appel_offres", note: "4", entreprise: E1 };
  const pour = `${E1}~fin_proche~appel_offres`;
  for (const n of [50, 100, 500]) {
    const { html, lectures } = await rendu({ ...proches, n: String(n), pour });
    assert.deepEqual(lectures, ["liste"]);
    assert.equal(html.match(/href="\/chantiers\/garde-\d+\?depuis=chantiers:fin_proche&type=appel_offres&note=4&entreprise=/g)?.length, n);
    assert.doesNotMatch(html, /<button[^>]*>Voir la suite/);
    if (n === 500) assert.match(html, /apres=apres-500&p=501.*?#autre-plage"[^>]*>Voir le dernier/);
  }
  const derniere = await rendu({ ...proches, apres: "apres-500", p: "501", pour });
  assert.match(derniere.html, /Avis 501 sur 501/);
  assert.match(derniere.html, /href="\/chantiers\/garde-500\?/);
  assert.doesNotMatch(derniere.html, /Voir la suite|Voir le dernier/);
  const mixte = await rendu({ liste: "fin_proche", type: "appel_offres", entreprise: "toutes" });
  const ids = Array.from(mixte.html.matchAll(/href="\/chantiers\/([\w-]+)\?depuis=chantiers:fin_proche/g), (m) => m[1]);
  assert.deepEqual(ids, Array.from({ length: 50 }, (_, i) => i === 1 ? "nouveau" : `garde-${i}`), "ordre de la lecture jusque dans les avis à décider");
  assert.equal(mixte.html.match(/aria-label="Garder Genève/g)?.length, 1, "seule la ligne Nouveau est à décider");

  // Une clé empruntée à un autre filtre s'arrête avant la lecture. Une clé refusée par le serveur ramène au même début.
  const apres = { liste: "ecarte", type: "enquete", note: "3", entreprise: E1, apres: "cle-suite", p: "501" };
  const debut = { destination: `/chantiers?liste=ecarte&type=enquete&note=3&entreprise=${E1}` };
  await assert.rejects(rendu({ ...apres, pour: `${E1}~ecarte~appel_offres` }), debut);
  assert.deepEqual(appels, []);
  const journal = t.mock.method(console, "error", () => undefined);
  erreur = Object.assign(new Error("Clé refusée"), { cleRefusee: true });
  const reprise = { ...apres, pour: `${E1}~ecarte~enquete` };
  await assert.rejects(rendu(reprise), debut);
  assert.deepEqual(appels, [["liste", { entreprises: [E1], liste: "ecarte", type: "enquete", limite: 50, apres: 0, apresCle: "cle-suite" }]]);
  const commune = { commune: "Genève", canton: "GE", type: "enquete", note: "3", entreprise: E1, apres: "cle-suite", p: "501" };
  await assert.rejects(rendu(commune), { destination: `/chantiers?commune=Gen%C3%A8ve&canton=GE&type=enquete&note=3&entreprise=${E1}` });
  assert.deepEqual(appels, [["commune", { entreprises: [E1], commune: "Genève", canton: "GE", type: "enquete", limite: 500, apresCle: "cle-suite", chiffres: true }]]);
  erreur = new Error("Lecture interrompue");
  assert.match((await rendu(reprise)).html, /Les chantiers n&#x27;ont pas pu être lus/);
  assert.match((await rendu(commune)).html, /Cette commune n&#x27;a pas pu être lue/);
  journal.mock.restore();
});
