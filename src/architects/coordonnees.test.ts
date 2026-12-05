import assert from "node:assert/strict";
import { test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { fauxClient } from "@/test/faux-client-architectes";
import { MODELE_LE_PLUS_CHER, RECHERCHE_WEB_USD, coutBorne, coutEstime } from "@/lib/tarifs-ia";
import {
  CONSIGNE_SYSTEME,
  ENTREE_AU_PIRE_PAR_TOUR,
  EchecPaye,
  RECHERCHES_WEB_MAX,
  RechercheEchouee,
  SORTIE_MAX_PAR_TOUR,
  SearchUnavailableError,
  SoldeError,
  TOURS_MAX,
  PAGES_LUES_MAX,
  CONTENU_PAGE_MAX,
  chercherCoordonnees,
  consignePour,
  coutAuPire,
  coutDe,
  coutTourAuPire,
  demanderAuService,
  demanderAvecPortee,
  nomDeCollectivite,
  sourceInterdite,
  type Appeler,
  type Consommation,
  type Dependances,
  type Rapport,
} from "./coordonnees";
import { confianceSurLaPage, coordonneeVerifiee, estLeSiteDuBureau, motsSignificatifs, positionsDeLEmail, positionsDuTelephone, texteDeLaPage } from "./page";
import { estUnMobile, telephoneEnregistre, telephoneSuisse } from "./telephone";
import { SITES_INTERDITS } from "./sites-interdits";
import { PORTEE_COMPLETE } from "./dossier";

// La recherche des coordonnées, sans aucun appel réel : le service d'IA (demander, ou l'appel au service) et les pages
// (lirePage) sont remplacés ; la base est en mémoire, avec les règles de coordonnees_reserver et coordonnees_solder.
// Fiches, adresses et numéros inventés (adresses e-mail en .invalid, pages en example.com ou atelier-essai.ch, numéros d'essai).

type Ligne = Record<string, unknown>;

const fiche = (plus: Ligne = {}): Ligne => ({
  id: "a1",
  name: "Atelier Essai SA",
  nature: "bureau",
  bureau_id: null,
  address: "Rue de l'Essai 1, 1700 Fribourg",
  canton: "FR",
  email: null,
  email_confidence: null,
  phone: null,
  phone_confidence: null,
  website: null,
  email_checked_at: null,
  email_search_failed_at: null,
  ne_plus_contacter: false,
  ...plus,
});

const consomme = (plus: Partial<Consommation> = {}): Consommation => ({ entree: 20_000, cacheEcrit: 0, cacheLu: 0, sortie: 800, recherchesWeb: 2, modele: "claude-sonnet-5-5", ...plus });

const SITE = "https://www.atelier-essai.ch";
const rapport = (plus: Partial<Rapport> = {}): Rapport => ({
  email: "info@essai.invalid",
  email_source_url: `${SITE}/contact`,
  email_source_type: "site_du_bureau",
  email_confidence: "haute",
  telephone: "+41 26 000 12 34",
  telephone_source_url: `${SITE}/contact`,
  telephone_source_type: "site_du_bureau",
  telephone_confidence: "haute",
  website: SITE,
  coordonnees_privees: false,
  note: "Trouvé sur la page Contact du bureau.",
  ...plus,
});

const PAGE = `<html><body><h1>Atelier Essai SA</h1><p>Rue de l'Essai 1, 1700 Fribourg</p><p>Contact : <a href="mailto:info@essai.invalid">info@essai.invalid</a></p>
<p>Tél. <a href="tel:+41260001234">026 000 12 34</a></p></body></html>`;

/** Un service remplacé : rend ce rapport, compte ses appels. */
function service(r: Rapport | (() => Rapport | Promise<never>), c = consomme(), pages: Record<string, string> = {}) {
  let appels = 0;
  let consigneVue = "";
  const deps: Dependances = {
    attendre: async () => undefined,
    localites: LOCALITES,
    demander: async (consigne) => {
      appels++;
      consigneVue = consigne;
      const v = typeof r === "function" ? await r() : r;
      return { rapport: v, consomme: c };
    },
    lirePage: async (url) => {
      if (url in pages) return pages[url];
      if (url.startsWith(`${SITE}/`)) return PAGE;
      throw new Error("page introuvable");
    },
    // L'étape sans IA (adresse évidente du site) ne trouve rien dans ces essais : ils portent sur la recherche payante. Elle a
    // ses propres essais (adresse-evidente.test.ts, et plus bas « sans IA »).
    lirePageAvecAdresse: async () => {
      throw new Error("aucun site deviné dans cet essai");
    },
  };
  return { deps, appels: () => appels, consigne: () => consigneVue };
}

const ligne = (b: ReturnType<typeof fauxClient>, i = 0) => b.tables.architectes_recherches[i];

/** Quelques localités (formes à plat), comme les rend la table npa_localites. */
const LOCALITES: ReadonlySet<string> = new Set(["montreux", "nyon", "lausanne", "fribourg", "bulle", "chauxdefonds", "chaux", "fonds", "marly"]);
const bureau = { bureau: true, localites: LOCALITES };
const personne = { bureau: false, localites: LOCALITES };

// ——— Les bornes et le coût au pire ———

test("le coût au pire : trois appels pleins (marge de 200 000 jetons d'entrée, 4 000 de sortie) et trois recherches web ; quatre pages", () => {
  assert.equal(TOURS_MAX, 3);
  assert.equal(RECHERCHES_WEB_MAX, 3);
  assert.equal(SORTIE_MAX_PAR_TOUR, 4000);
  assert.equal(ENTREE_AU_PIRE_PAR_TOUR, 200_000);
  assert.equal(PAGES_LUES_MAX, 4);
  assert.equal(CONTENU_PAGE_MAX, 10_000);
  // Sonnet 5.5 : un appel 200 000 × 2 $ + 4 000 × 10 $ = 0,44 $ ; trois appels 1,32 $ ; trois recherches web 0,03 $ ; la
  // lecture de page ne coûte que ses jetons (dans la marge).
  assert.equal(Math.round(coutTourAuPire("claude-sonnet-5-5") * 1e6) / 1e6, 0.44);
  assert.equal(Math.round(coutAuPire("claude-sonnet-5-5") * 1e6) / 1e6, 1.35);
  assert.equal(RECHERCHES_WEB_MAX * RECHERCHE_WEB_USD, 0.03);
});

test("tarifs : un modèle inconnu est compté au tarif le plus cher de la table, jamais l'infini ; le cache au tarif du modèle", () => {
  assert.equal(MODELE_LE_PLUS_CHER, "claude-fable-5-1");
  const inconnu = coutBorne("claude-nouveau-9", { entree: 1_000_000, sortie: 0 });
  assert.deepEqual(inconnu, { usd: 10, inconnu: true });
  assert.ok(Number.isFinite(coutAuPire("claude-nouveau-9")));
  assert.equal(coutEstime("claude-sonnet-5-5", { entree: 0, cacheLu: 1_000_000, sortie: 0 }), 0.1);
  assert.equal(coutEstime("claude-sonnet-5-5", { entree: 0, cacheEcrit: 1_000_000, sortie: 0 }), 2.5);
  assert.equal(coutEstime("claude-sonnet-5", { entree: 1_000_000, sortie: 0 }), 2, "« claude-sonnet-5 » n'est pas pris pour « claude-sonnet-5-5 »");
  // Un appel parti sans consommation connue : un appel au pire de plus.
  assert.equal(coutDe({ ...consomme({ entree: 0, sortie: 0, recherchesWeb: 0 }), appelsSansUsage: 1 }), 0.44);
  const avant = console.warn;
  console.warn = () => undefined;
  try {
    assert.equal(coutDe(consomme({ modele: "claude-nouveau-9" })), 0.26, "20 000 × 10 $ + 800 × 50 $ + 0,02 $");
  } finally {
    console.warn = avant;
  }
});

// ——— Le téléphone, l'e-mail, la page ———

test("téléphone : les écritures d'un même numéro suisse se valent ; la forme enregistrée est unique et lisible", () => {
  for (const t of ["026 000 12 34", "0260001234", "026.000.12.34", "026/000 12 34", "+41 26 000 12 34", "+41 (0)26 000 12 34", "0041 26 000 12 34", "+41260001234", "41 26 000 12 34"]) {
    assert.equal(telephoneSuisse(t), "0260001234", t);
    assert.equal(telephoneEnregistre(t), "026 000 12 34", t);
  }
  for (const t of ["12 34", "+33 1 23 45 67 89", "0026 000 12 34", "026 000 12 3", "", null]) assert.equal(telephoneSuisse(t), null, String(t));
  assert.equal(estUnMobile("079 000 12 34"), true);
  assert.equal(estUnMobile("026 000 12 34"), false);
});

test("page : le numéro sous une autre écriture (insécables, lien tel:, +41 (0), balises, deux numéros collés), jamais un autre", () => {
  const vu = (html: string) => positionsDuTelephone(texteDeLaPage(html), "026 000 12 34").length > 0;
  assert.equal(vu("<p>Tél.&nbsp;026&nbsp;000&nbsp;12&nbsp;34</p>"), true);
  assert.equal(vu('<a href="tel:+41260001234">Appeler</a>'), true);
  assert.equal(vu("<p>+41 (0)26 000 12 34</p>"), true);
  assert.equal(vu("<span>026</span> <span>000 12 34</span>"), true);
  assert.equal(vu("<p>021 312 45 67 / 026 000 12 34</p>"), true);
  assert.equal(vu("<p>026 000 12 35</p>"), false);
});

test("page : l'e-mail avec ses limites, et ses écritures protégées", () => {
  const vu = (html: string) => positionsDeLEmail(texteDeLaPage(html), "info@abc.ch").length > 0;
  assert.equal(vu("<p>info@abc.ch</p>"), true);
  assert.equal(vu("<p>Écrire à INFO@ABC.CH.</p>"), true, "un point final n'est pas un domaine prolongé");
  assert.equal(vu("<p>info [at] abc (point) ch</p>"), true);
  assert.equal(vu("<p>info&#64;abc.ch</p>"), true);
  assert.equal(vu("<p>xinfo@abc.ch.exemple</p>"), false);
  assert.equal(vu("<p>xinfo@abc.ch</p>"), false);
  assert.equal(vu("<p>info@abc.ch.exemple</p>"), false);
  assert.equal(vu("<p>info@abc.chx</p>"), false);
});

test("site du bureau : un vrai site de bureau (morceau entier distinctif, noms collés, site connu) est reconnu", () => {
  assert.deepEqual(motsSignificatifs("Atelier d'Architecture Dupont & Fils SA"), ["dupont", "fils"]);
  assert.equal(estLeSiteDuBureau("https://www.atelier-dupont.ch/contact", "Atelier Dupont SA", null, bureau), true);
  assert.equal(estLeSiteDuBureau("https://dupont.ch/", "Dupont Architectes Sàrl", null, bureau), true);
  assert.equal(estLeSiteDuBureau("https://www.dupontarchitectes.ch/", "Dupont Architectes Sàrl", null, bureau), true, "noms voisins collés");
  assert.equal(estLeSiteDuBureau("https://ad-archi.ch/", "Atelier Dupont SA", "https://www.ad-archi.ch", bureau), true, "le site connu de la fiche");
  assert.equal(estLeSiteDuBureau("https://jeanne-essai.ch/", "Jeanne Essai", "https://jeanne-essai.ch", personne), true, "une personne : son site connu");
});

test("site du bureau : les faux positifs de la relecture sont refusés", () => {
  const non: [string, string, typeof bureau][] = [
    ["https://www.swiss-architects.com/fr/dupont", "Dupont Architects SA", bureau],
    ["https://www.montreux.ch/urbanisme", "Atelier Montreux SA", bureau],
    ["https://www.nyon.ch/", "Nyon Architectes SA", bureau],
    ["https://www.lausanne.ch/enquetes", "Bureau Lausanne Architecture Sàrl", bureau],
    ["https://pierres-naturelles.ch/", "Pierre Naturel", personne],
    ["https://rochat-bois.ch/", "Jean Rochat", personne],
    ["https://rochat-bois.ch/", "Jean Rochat", { bureau: false, localites: LOCALITES }],
    ["https://www.designboom.com/x", "Boom Design SA", bureau],
    ["https://www.homegate.ch/x", "Atelier Dupont SA", bureau],
    ["https://www.immobilier.ch/x", "Immobilier Dupont SA", bureau],
    ["https://www.swissinfo.ch/x", "Swiss Dupont SA", bureau],
    ["https://www.fr.ch/territoire", "Atelier Dupont SA", bureau],
    ["https://geoportail.vd.ch/", "Atelier Dupont SA", bureau],
    ["https://www.ville-de-bulle.ch/", "Bulle Concept SA", bureau],
    ["https://annuaire.example.com/dupont", "Atelier Dupont SA", bureau],
    ["https://www.sia.ch/fr/membres/dupont", "Atelier Dupont SA", bureau],
    ["https://atelier.ch/", "Atelier SA", bureau],
    ["https://www.jean.ch/", "Jean Architectes SA", bureau],
    ["https://www.dupontimmo.ch/", "Dupont SA", bureau],
    ["https://lechauxdefonds.example.ch/", "Atelier Chaux SA", bureau],
  ];
  for (const [url, nom, o] of non) assert.equal(estLeSiteDuBureau(url, nom, null, o), false, `${url} pour « ${nom} »`);
  // La localité de la fiche compte aussi, même absente de la table.
  assert.equal(estLeSiteDuBureau("https://www.ependes.ch/", "Ependes Architecture SA", null, { bureau: true, localiteDeLaFiche: "Ependes" }), false);
});

test("page : une coordonnée prise à un voisin d'annuaire est refusée ; à côté du nom, elle passe ; le nom doit être sur la page", () => {
  const annuaire = `<ul>
    <li><b>Atelier Essai SA</b>, Rue de l'Essai 1, 1700 Fribourg, tél. 026 000 12 34, info@essai.invalid</li>
    ${Array.from({ length: 20 }, (_, i) => `<li><b>Bureau Voisin ${i} Sàrl</b>, Route du Voisin ${i}, 1700 Fribourg, tél. 026 111 22 ${String(i).padStart(2, "0")}, voisin${i}@voisin.invalid. Spécialités : villas, transformations, rénovations, expertises, concours, direction des travaux.</li>`).join("\n")}
  </ul>`;
  const ok = (valeur: string, sorte: "email" | "telephone") => coordonneeVerifiee({ html: annuaire, nom: "Atelier Essai SA", sorte, valeur, siteDuBureau: false });
  assert.equal(ok("026 000 12 34", "telephone"), true);
  assert.equal(ok("info@essai.invalid", "email"), true);
  assert.equal(ok("026 111 22 15", "telephone"), false, "le numéro d'un voisin loin du nom");
  assert.equal(ok("voisin15@voisin.invalid", "email"), false);
  // Le nom absent de la page : rien, même sur le site du bureau.
  assert.equal(coordonneeVerifiee({ html: "<p>Contact : 026 000 12 34</p>", nom: "Atelier Essai SA", sorte: "telephone", valeur: "026 000 12 34", siteDuBureau: true }), false);
  // Sur le site du bureau, la coordonnée peut être loin du nom.
  const site = `<h1>Atelier Essai</h1><p>1700 Fribourg</p>${"<p>Texte de présentation.</p>".repeat(40)}<footer>026 000 12 34</footer>`;
  assert.equal(coordonneeVerifiee({ html: site, nom: "Atelier Essai SA", sorte: "telephone", valeur: "026 000 12 34", siteDuBureau: true, adresse: "Rue 1, 1700 Fribourg" }), true);
});

test("proximité : dans une liste compacte, les coordonnées d'Alpha ne passent pas pour Beta, ni celles de Beta pour Alpha ; un nom qui suit la coordonnée ne compte pas", () => {
  const liste = `<p>Bureau Alpha SA, Rue A 1, 1000 Lausanne, Tél. 021 111 11 11, alpha@alpha.invalid
    Bureau Beta SA, Rue B 2, 1000 Lausanne, Tél. 021 222 22 22, beta@beta.invalid</p>`;
  const v = (nom: string, sorte: "email" | "telephone", valeur: string) => coordonneeVerifiee({ html: liste, nom, sorte, valeur, siteDuBureau: false });
  assert.equal(v("Bureau Beta SA", "telephone", "021 222 22 22"), true);
  assert.equal(v("Bureau Beta SA", "email", "beta@beta.invalid"), true);
  assert.equal(v("Bureau Beta SA", "telephone", "021 111 11 11"), false, "le voisin d'avant");
  assert.equal(v("Bureau Beta SA", "email", "alpha@alpha.invalid"), false);
  assert.equal(v("Bureau Alpha SA", "telephone", "021 111 11 11"), true);
  assert.equal(v("Bureau Alpha SA", "telephone", "021 222 22 22"), false, "le voisin d'après : un autre numéro et un autre nom entre les deux");
  assert.equal(v("Bureau Alpha SA", "email", "beta@beta.invalid"), false);
  // Une liste où le nom suit la coordonnée : refusé (dans le doute, rien).
  const apres = `<p>021 333 33 33 — Bureau Gamma SA ; 021 444 44 44 — Bureau Delta SA</p>`;
  assert.equal(coordonneeVerifiee({ html: apres, nom: "Bureau Delta SA", sorte: "telephone", valeur: "021 444 44 44", siteDuBureau: false }), false);
  assert.equal(coordonneeVerifiee({ html: apres, nom: "Bureau Gamma SA", sorte: "telephone", valeur: "021 444 44 44", siteDuBureau: false }), false);
  // Trop loin après le nom (plus de 200 caractères) : refusé.
  const loin = `<p>Bureau Alpha SA. ${"Texte sans coordonnée. ".repeat(12)} 021 111 11 11</p>`;
  assert.equal(coordonneeVerifiee({ html: loin, nom: "Bureau Alpha SA", sorte: "telephone", valeur: "021 111 11 11", siteDuBureau: false }), false);
});

test("sites interdits (correction de la v4.11) : le site lui-même, ses sous-domaines, ses relais ; jamais le site d'un bureau dont le nom contient le mot", () => {
  for (const u of [
    "https://architectes.ch/",
    "https://www.architectes.ch/fr/annuaire",
    "https://fr.local.ch/x",
    "https://WWW.LOCAL.CH/fr",
    "https://tel.search.ch/fribourg/x",
    "https://www-architectes-ch.translate.goog/fr/x?_x_tr_sl=fr&_x_tr_tl=de",
    "https://tel-search-ch.translate.goog/x",
    "https://webcache.googleusercontent.com/search?q=cache:www.local.ch/fr/d/x",
    "https://relais.example.com/https://www.architectes.ch/fr/x",
    "https://relais.example.com/?url=https%253A%252F%252Fsearch.ch%252Fx",
    "https://relais.example.com/x#https://fr.local.ch/y",
    "http://[::1",
  ]) assert.equal(sourceInterdite(u), true, u);
  for (const u of [
    "https://pero-architectes.ch/",
    "https://www.atelier-architectes.ch/contact",
    "https://architectes-associes.ch/",
    "https://monsearch.ch/",
    "https://glocal.ch/x",
    "https://local.chocolat.ch/",
    "https://www.architectes.chalet-essai.ch/",
    "https://essai-architectes.ch/equipe?ref=architectes-associes.ch",
    "https://www.bureau-local-essai.ch/",
    "https://architectes.example.com/",
    // Les paramètres de suivi sur le propre site d'un bureau (relecture) : pas un relais.
    "https://pero-architectes.ch/contact?utm_source=local.ch&utm_medium=annuaire",
    "https://www.essai-bureau.ch/?ref=search.ch",
    "https://www.essai-bureau.ch/?utm_campaign=architectes.ch&lang=fr",
  ]) assert.equal(sourceInterdite(u), false, u);
  // Un vrai relais reste refusé, même dans un paramètre de suivi s'il porte une adresse complète.
  for (const u of [
    "https://relais.example.com/?url=https://www.local.ch/fr/x",
    "https://relais.example.com/?ref=https%3A%2F%2Fwww.local.ch%2Ffr",
    "https://relais.example.com/?utm_source=x&page=search.ch/tel",
    "https://relais.example.com/www.architectes.ch/fr",
  ]) assert.equal(sourceInterdite(u), true, u);
});

test("sites interdits, leurs sous-domaines et leurs relais (traducteur, adresse en paramètre) ; collectivités : la liste courte", () => {
  for (const u of [
    "https://www.local.ch/fr/d/x",
    "https://local.ch/x",
    "https://tel.search.ch/x",
    "https://search.ch",
    "https://www.architectes.ch/fr/x",
    "https://www-local-ch.translate.goog/fr/d/x?_x_tr_sl=fr",
    "https://local-ch.translate.goog/x",
    "https://relais.example.com/?u=https%3A%2F%2Fwww.local.ch%2Ffr",
    "pas une adresse",
  ]) assert.equal(sourceInterdite(u), true, u);
  for (const u of ["https://essai.example.com", "https://notlocal.ch/x", "https://www.sia.ch/x", "https://researcher.ch/x", null]) assert.equal(sourceInterdite(u), false, String(u));
  for (const n of ["Commune de Gibloux", "Ville de Fribourg", "État de Neuchâtel", "Etat de Vaud", "Canton de Fribourg", "commune d'Avenches", "VILLE DE NEUCHÂTEL"]) assert.equal(nomDeCollectivite(n), true, n);
  for (const n of ["La Ville Nouvelle", "Atelier de la Commune SA", "Jean Communier", "Service des bâtiments"]) assert.equal(nomDeCollectivite(n), false, n);
  assert.match(CONSIGNE_SYSTEME, /N'utilise jamais local\.ch, search\.ch ni architectes\.ch/);
});

// ——— Réserver → appeler → solder ———

test("trouvé : e-mail et téléphone vérifiés sur le site du bureau ; réservé au pire, puis soldé au coût réel", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const s = service(rapport());
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: s.deps });
  assert.equal(r.found, true);
  assert.equal(r.foundPhone, true);
  assert.equal(r.resultat, "trouve");
  const a = b.tables.architects[0];
  assert.equal(a.email, "info@essai.invalid");
  assert.equal(a.email_confidence, "haute");
  assert.equal(a.phone, "026 000 12 34");
  assert.equal(a.phone_source_url, `${SITE}/contact`);
  assert.equal(a.phone_confidence, "haute");
  assert.equal(a.website, `${SITE}/`, "le site vérifié (sa page d'accueil)");
  assert.equal(b.tables.architectes_recherches.length, 1);
  const l = ligne(b);
  assert.equal(l.etat, "solde");
  assert.equal(l.cout_reserve_usd, 1.35);
  assert.deepEqual(l.demande, ["email", "telephone", "site"]);
  assert.equal(l.declenchee_par, "matin");
  assert.equal(l.resultat, "trouve");
  assert.equal(l.email_trouve, true);
  assert.equal(l.telephone_trouve, true);
  assert.equal(l.site_trouve, true);
  // 20 000 × 2 $ + 800 × 10 $ = 0,048 $ ; deux recherches web 0,02 $.
  assert.equal(l.cout_usd, 0.068);
  assert.equal(r.coutUsd, 0.068);
});

test("le modèle dit « site du bureau » pour un annuaire : la confiance n'est que « moyenne », et la coordonnée doit être à côté du nom", async () => {
  const url = "https://annuaire.example.org/fribourg";
  const page = `<p>Atelier Essai SA, 1700 Fribourg — 026 000 12 34</p>`;
  const b = fauxClient({ architects: [fiche()] });
  const s = service(rapport({ email: null, email_source_url: null, email_source_type: null, telephone_source_url: url }), consomme(), { [url]: page });
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: s.deps });
  assert.equal(r.foundPhone, true);
  assert.equal(b.tables.architects[0].phone_confidence, "moyenne");
  assert.equal(r.sources?.telephone?.type, "autre", "ni le site du bureau, ni un annuaire selon le modèle : « autre »");
});

test("rien n'est deviné : absente de la page, source « autre » ou « faible » : rien ; soldé « rien »", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: service(rapport({ telephone: "026 000 99 99", email: "autre@essai.invalid" })).deps });
  assert.equal(r.resultat, "rien");
  assert.equal(b.tables.architects[0].phone, null);
  assert.equal(ligne(b).resultat, "rien");
  const b2 = fauxClient({ architects: [fiche()] });
  const r2 = await chercherCoordonnees(b2.client, "a1", {
    declencheePar: "matin",
    deps: service(rapport({ email_source_type: "autre", email_confidence: "moyenne", telephone_confidence: "faible" })).deps,
  });
  assert.equal(r2.found || r2.foundPhone, false);
});

test("page source interdite (local.ch, son traducteur) : refusée, même si le numéro y figure", async () => {
  for (const url of ["https://www.local.ch/fr/d/fribourg/atelier", "https://www-local-ch.translate.goog/fr/d/x"]) {
    const b = fauxClient({ architects: [fiche()] });
    const s = service(rapport({ email: null, email_source_url: null, email_source_type: null, telephone_source_url: url, telephone_source_type: "annuaire_professionnel", telephone_confidence: "moyenne" }), consomme(), { [url]: PAGE });
    assert.equal((await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: s.deps })).foundPhone, false, url);
  }
});

test("seulement ce qui manque, en une recherche : un e-mail saisi à la main n'est jamais remplacé ; rien ne manque, rien ne part", async () => {
  const b = fauxClient({ architects: [fiche({ email: "patron@saisi.invalid", email_confidence: "manuel" })] });
  const s = service(rapport());
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "bouton", force: true, deps: s.deps });
  assert.equal(b.tables.architects[0].email, "patron@saisi.invalid");
  assert.equal(b.tables.architects[0].phone, "026 000 12 34");
  assert.equal(r.found, false);
  assert.equal(r.foundPhone, true);
  assert.deepEqual(ligne(b).demande, ["telephone", "site"]);
  assert.match(s.consigne(), /^Trouvez le numéro de téléphone professionnel/m);

  const complet = fauxClient({ architects: [fiche({ email: "patron@saisi.invalid", phone: "026 111 22 33", phone_confidence: "manuel" })] });
  const s2 = service(rapport());
  const r2 = await chercherCoordonnees(complet.client, "a1", { declencheePar: "bouton", force: true, deps: s2.deps });
  assert.match(r2.skipped ?? "", /déjà connus/);
  assert.equal(s2.appels(), 0);
  assert.equal(complet.tables.architectes_recherches.length, 0);
});

test("pendant la recherche : un téléphone ou un site saisi reste, une fiche marquée ne reçoit rien", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const s = service(() => {
    Object.assign(b.tables.architects[0], { phone: "026 111 22 33", phone_confidence: "manuel", website: "https://saisi.example.com" });
    return rapport();
  });
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: s.deps });
  assert.equal(b.tables.architects[0].phone, "026 111 22 33");
  assert.equal(b.tables.architects[0].website, "https://saisi.example.com");
  assert.equal(r.foundPhone, false);

  const m = fauxClient({ architects: [fiche()] });
  const sm = service(() => {
    m.tables.architects[0].ne_plus_contacter = true;
    return rapport();
  });
  const rm = await chercherCoordonnees(m.client, "a1", { declencheePar: "matin", deps: sm.deps });
  assert.equal(m.tables.architects[0].email, null);
  assert.equal(m.tables.architects[0].phone, null);
  assert.equal(rm.found || rm.foundPhone, false);
  assert.equal(ligne(m).etat, "solde");
});

test("fiche marquée ou collectivité : jamais cherchée (bouton compris), rien réservé", async () => {
  for (const f of [fiche({ ne_plus_contacter: true }), fiche({ name: "Commune de Gibloux", nature: null })]) {
    const b = fauxClient({ architects: [f] });
    const s = service(rapport());
    const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "bouton", force: true, deps: s.deps });
    assert.ok(r.skipped);
    assert.equal(s.appels(), 0);
    assert.equal(b.tables.architectes_recherches.length, 0);
  }
});

test("la base refuse la réservation (plafond à 0, atteint) : l'IA n'est pas appelée, la raison est dite ; l'essai sans IA est noté à 0 $ sans marquer la fiche", async () => {
  const zero = fauxClient({ architects: [fiche()] }, { budgetUsd: 0 });
  const s = service(rapport());
  const r = await chercherCoordonnees(zero.client, "a1", { declencheePar: "matin", deps: s.deps });
  assert.equal(r.refus, "plafond_a_zero");
  assert.match(r.iaPasPartie ?? "", /0 \$/);
  const court = fauxClient({ architects: [fiche()] }, { budgetUsd: 0.5 });
  assert.equal((await chercherCoordonnees(court.client, "a1", { declencheePar: "matin", deps: s.deps })).refus, "plafond_atteint");
  assert.equal(s.appels(), 0);
  for (const b of [zero, court]) {
    assert.deepEqual(b.tables.architectes_recherches.map((l) => [l.declenchee_par, l.cout_usd, l.resultat]), [["sans_ia", 0, "rien"]]);
    assert.equal(b.tables.architects[0].email_checked_at, null, "la fiche reste à chercher par l'IA");
  }
});

test("double appui sur le bouton : la seconde recherche est refusée par la base (« déjà en cours »), une seule part", async () => {
  const b = fauxClient({ architects: [fiche()] });
  let liberer: () => void = () => undefined;
  const s = service(() => new Promise<never>((_, ko) => (liberer = () => ko(new RechercheEchouee("coupée", consomme())))));
  const premiere = chercherCoordonnees(b.client, "a1", { declencheePar: "bouton", force: true, deps: s.deps }).catch((e) => e);
  await new Promise((r) => setTimeout(r, 5));
  const seconde = await chercherCoordonnees(b.client, "a1", { declencheePar: "bouton", force: true, deps: s.deps });
  assert.equal(seconde.refus, "deja_en_cours");
  assert.equal(seconde.skipped, "Une recherche est déjà en cours pour cette fiche.");
  liberer();
  assert.ok((await premiere) instanceof EchecPaye);
  assert.equal(s.appels(), 1);
  // Une seule recherche payante ; après son échec, l'essai sans IA est noté à 0 $.
  assert.deepEqual(b.tables.architectes_recherches.map((l) => l.declenchee_par), ["bouton", "sans_ia"]);
  assert.equal(b.tables.architectes_recherches[1].cout_usd, 0);
});

test("échec avec consommation connue : soldé « echec » au coût réel ; la date d'échec est posée ; EchecPaye porte le coût", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const deps: Dependances = {
    demander: async () => {
      throw new RechercheEchouee("Réponse coupée : recherche trop longue.", consomme({ entree: 50_000, sortie: 4000, recherchesWeb: 3 }));
    },
  };
  const e = await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps }).catch((x) => x);
  assert.ok(e instanceof EchecPaye);
  // 50 000 × 2 $ + 4 000 × 10 $ = 0,14 $ ; trois recherches web 0,03 $.
  assert.equal(e.coutUsd, 0.17);
  const l = ligne(b);
  assert.equal(l.etat, "solde");
  assert.equal(l.resultat, "echec");
  assert.equal(l.erreur, "Réponse coupée : recherche trop longue.");
  assert.equal(l.cout_usd, 0.17);
  assert.ok(b.tables.architects[0].email_search_failed_at);
});

test("exception sans consommation connue (réseau coupé après l'envoi) : soldé « echec » au coût au pire d'un appel, pas à 0", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const deps: Dependances = {
    demander: async () => {
      throw new Error("socket hang up");
    },
  };
  await assert.rejects(chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps }), EchecPaye);
  assert.equal(ligne(b).resultat, "echec");
  assert.equal(ligne(b).cout_usd, 0.44);
});

test("une exception APRÈS la réponse (écriture de la fiche impossible) : soldée au coût réel de la réponse", async () => {
  const b = fauxClient({ architects: [fiche()] });
  b.refuser = (table) => (table === "architects" ? { code: "57014", message: "délai" } : null);
  await assert.rejects(chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: service(rapport()).deps }), EchecPaye);
  assert.equal(ligne(b).resultat, "echec");
  assert.equal(ligne(b).cout_usd, 0.068);
});

test("recherche web pas activée : soldée « echec » à 0 $ (une requête refusée n'est pas facturée), l'erreur remonte telle quelle", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const deps: Dependances = {
    demander: async () => {
      throw new SearchUnavailableError("La recherche sur le web n'est pas activée.");
    },
  };
  await assert.rejects(chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps }), SearchUnavailableError);
  assert.equal(ligne(b).cout_usd, 0);
  assert.equal(b.tables.architects[0].email_search_failed_at, null);
});

test("le solde : un échec passager est réessayé ; « déjà soldée » (55000) est un succès", async () => {
  const b = fauxClient({ architects: [fiche()] });
  let essais = 0;
  b.refuserRpc = (nom) => (nom === "coordonnees_solder" && ++essais <= 2 ? { code: "57014", message: "délai" } : null);
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: service(rapport()).deps });
  assert.equal(r.resultat, "trouve");
  assert.equal(essais, 3);
  assert.equal(ligne(b).etat, "solde");
  const d = fauxClient({ architects: [fiche()] });
  d.refuserRpc = (nom) => (nom === "coordonnees_solder" ? { code: "55000", message: "Cette recherche est déjà soldée." } : null);
  const avant = console.warn;
  console.warn = () => undefined;
  try {
    assert.equal((await chercherCoordonnees(d.client, "a1", { declencheePar: "matin", deps: service(rapport()).deps })).resultat, "trouve");
  } finally {
    console.warn = avant;
  }
});

test("une exception APRÈS l'écriture de l'e-mail : le solde dit ce qui a vraiment été écrit", async () => {
  const b = fauxClient({ architects: [fiche()] });
  b.refuser = (table, valeurs) => {
    if (table === "architects" && "phone" in valeurs) throw new Error("réseau coupé");
    return null;
  };
  await assert.rejects(chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: service(rapport()).deps }), EchecPaye);
  assert.equal(b.tables.architects[0].email, "info@essai.invalid");
  assert.equal(ligne(b).resultat, "echec");
  assert.equal(ligne(b).email_trouve, true);
  assert.equal(ligne(b).telephone_trouve, false);
  assert.equal(ligne(b).site_trouve, true);
});

test("une personne rattachée : l'adresse générale de son bureau n'est jamais gardée comme la sienne", async () => {
  const b = fauxClient({ architects: [fiche({ id: "b1", email: "info@essai.invalid" }), fiche({ id: "p1", name: "Jeanne Essai", nature: "personne", bureau_id: "b1" })] });
  const s = service(rapport({ email: "INFO@essai.invalid", telephone: null, telephone_source_url: null, telephone_source_type: null, website: null }));
  const r = await chercherCoordonnees(b.client, "p1", { declencheePar: "matin", deps: s.deps });
  assert.equal(r.found, false);
  assert.equal(b.tables.architects[1].email, null);
  assert.match(s.consigne(), /jamais l'adresse générale de son bureau/);
});

test("le solde échoue trois fois : SoldeError, journalisée ; la ligne reste « en cours », comptée au pire", async () => {
  const b = fauxClient({ architects: [fiche()] });
  let essais = 0;
  b.refuserRpc = (nom) => (nom === "coordonnees_solder" ? (essais++, { code: "57014", message: "délai" }) : null);
  const avant = console.error;
  const journal: unknown[] = [];
  console.error = (...a: unknown[]) => void journal.push(a);
  try {
    await assert.rejects(chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: service(rapport()).deps }), SoldeError);
  } finally {
    console.error = avant;
  }
  assert.equal(ligne(b).etat, "en_cours");
  assert.equal(ligne(b).cout_usd, 1.35);
  assert.equal(essais, 3, "trois essais");
  assert.equal(journal.length, 1);
});

test("vie privée : une fiche de nature vide est traitée comme une personne (mobile privé : rien) ; une personne rattachée se cherche avec son bureau", async () => {
  const mobile = `<p>Jeanne Essai, architecte, 079 000 12 34, jeanne@essai.invalid</p>`;
  const url = "https://annuaire.example.org/jeanne";
  // Nature vide, le modèle signale une coordonnée privée : rien n'est gardé.
  const vide = fauxClient({ architects: [fiche({ name: "Jeanne Essai", nature: null })] });
  const s1 = service(rapport({ coordonnees_privees: true, email: "jeanne@essai.invalid", telephone: "079 000 12 34", email_source_url: url, telephone_source_url: url }), consomme(), { [url]: mobile });
  const r1 = await chercherCoordonnees(vide.client, "a1", { declencheePar: "matin", deps: s1.deps });
  assert.equal(r1.found || r1.foundPhone, false);
  // Nature vide, un mobile trouvé dans un annuaire (pas marqué privé) : pas gardé non plus.
  const vide2 = fauxClient({ architects: [fiche({ name: "Jeanne Essai", nature: null })] });
  const s2 = service(rapport({ email: null, email_source_url: null, email_source_type: null, telephone: "079 000 12 34", telephone_source_url: url, telephone_source_type: "annuaire_professionnel", telephone_confidence: "moyenne" }), consomme(), { [url]: mobile });
  assert.equal((await chercherCoordonnees(vide2.client, "a1", { declencheePar: "matin", deps: s2.deps })).foundPhone, false);
  // Un bureau : le même mobile, dans un annuaire, à côté de son nom : gardé.
  const bureau = fauxClient({ architects: [fiche({ name: "Jeanne Essai Architecture Sàrl", nature: "bureau" })] });
  const s3 = service(rapport({ email: null, email_source_url: null, email_source_type: null, telephone: "079 000 12 34", telephone_source_url: url, telephone_source_type: "annuaire_professionnel", telephone_confidence: "moyenne" }), consomme(), { [url]: `<p>Jeanne Essai Architecture Sàrl, 079 000 12 34</p>` });
  assert.equal((await chercherCoordonnees(bureau.client, "a1", { declencheePar: "matin", deps: s3.deps })).foundPhone, true);

  const rattachee = fauxClient({ architects: [fiche({ id: "b1" }), fiche({ id: "p1", name: "Jeanne Essai", nature: "personne", bureau_id: "b1", address: "1700 Fribourg" })] });
  const s4 = service(rapport({ coordonnees_privees: true }));
  await chercherCoordonnees(rattachee.client, "p1", { declencheePar: "matin", deps: s4.deps });
  assert.match(s4.consigne(), /^Personne \(architecte\) : Jeanne Essai$/m);
  assert.match(s4.consigne(), /^Travaille au bureau : Atelier Essai SA$/m);
  assert.match(s4.consigne(), /coordonnées professionnelles seulement/);
});

test("la consigne : un bureau sans site demande aussi le site", () => {
  const c = consignePour({ name: "Atelier Essai SA", nature: "bureau", address: null, canton: "VD", website: null }, ["email"]);
  assert.match(c, /^Bureau : Atelier Essai SA$/m);
  assert.match(c, /Trouvez l'adresse e-mail professionnelle, et le site web officiel de ce bureau\./);
});

// ——— La boucle des appels au service (l'appel lui-même remplacé) ———

type Bloc = Anthropic.ContentBlock;
const message = (contenu: Bloc[], plus: { stop?: string; entree?: number; sortie?: number; recherches?: number; modele?: string } = {}) =>
  ({
    id: "m",
    type: "message",
    role: "assistant",
    model: plus.modele ?? "claude-sonnet-5-5",
    stop_reason: plus.stop ?? "tool_use",
    stop_sequence: null,
    content: contenu,
    usage: { input_tokens: plus.entree ?? 10_000, output_tokens: plus.sortie ?? 500, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, server_tool_use: { web_search_requests: plus.recherches ?? 1 } },
  }) as unknown as Anthropic.Message;
const rapportBloc = { type: "tool_use", id: "t", name: "report_contact", input: rapport() } as unknown as Bloc;
const texte = { type: "text", text: "Je cherche." } as unknown as Bloc;

function appelsSuccessifs(reponses: (Anthropic.Message | Error)[]) {
  const vus: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const appeler: Appeler = async (params) => {
    vus.push(structuredClone(params));
    const r = reponses.shift();
    if (!r) throw new Error("plus de réponse prévue");
    if (r instanceof Error) throw r;
    return r;
  };
  return { appeler, vus };
}

test("boucle : le coût est lu dans chaque réponse ; max_uses = ce qui reste ; pas de paramètre de repli", async () => {
  const { appeler, vus } = appelsSuccessifs([message([texte], { stop: "pause_turn", recherches: 2, entree: 30_000, sortie: 700 }), message([rapportBloc], { recherches: 1, entree: 40_000, sortie: 900 })]);
  const r = await demanderAuService("consigne", "système", undefined, appeler);
  assert.deepEqual(r.consomme, { entree: 70_000, cacheEcrit: 0, cacheLu: 0, sortie: 1600, recherchesWeb: 3, pagesLues: 0, modele: "claude-sonnet-5-5" });
  const outils = (p: Anthropic.MessageCreateParamsNonStreaming) => p.tools as unknown as { name: string; max_uses?: number; blocked_domains?: string[] }[];
  assert.equal(outils(vus[0])[0].max_uses, 3);
  assert.equal(outils(vus[1])[0].max_uses, 1);
  assert.deepEqual(outils(vus[0])[0].blocked_domains, [...SITES_INTERDITS]);
  assert.equal(vus[0].max_tokens, SORTIE_MAX_PAR_TOUR);
  assert.ok(!("fallbacks" in vus[0]) && !("betas" in vus[0]), "aucun repli demandé");
});

test("effort : la recherche légère reste à « low » ; la recherche complète demande « medium » avec une sortie de 16 000 jetons", async () => {
  const legere = appelsSuccessifs([message([rapportBloc])]);
  await demanderAuService("consigne", "système", undefined, legere.appeler);
  assert.deepEqual(legere.vus[0].output_config, { effort: "low" });
  const complete = appelsSuccessifs([message([{ type: "tool_use", id: "t", name: "report_bureau", input: {} } as unknown as Bloc])]);
  await demanderAvecPortee("consigne", "système", PORTEE_COMPLETE, undefined, complete.appeler);
  assert.deepEqual(complete.vus[0].output_config, { effort: "medium" });
  assert.equal(complete.vus[0].max_tokens, 16_000);
  assert.ok(!("thinking" in complete.vus[0]), "la réflexion reste celle du modèle (adaptative par défaut)");
});

test("boucle : trois recherches faites sans résultat, pas d'appel de plus ; coût trop proche du pire, arrêt entre deux appels", async () => {
  const a = appelsSuccessifs([message([texte], { stop: "pause_turn", recherches: 3 })]);
  const e1 = await demanderAuService("c", "s", undefined, a.appeler).catch((x) => x);
  assert.ok(e1 instanceof RechercheEchouee);
  assert.match(e1.message, /3 recherches web/);
  assert.equal(a.vus.length, 1);
  assert.equal(e1.consomme.recherchesWeb, 3);

  // Un premier appel énorme (400 000 jetons) : le suivant ne tiendrait plus dans le coût au pire réservé, on s'arrête.
  const b = appelsSuccessifs([message([texte], { stop: "pause_turn", recherches: 1, entree: 400_000 })]);
  const e2 = await demanderAuService("c", "s", undefined, b.appeler).catch((x) => x);
  assert.match(e2.message, /tenir le plafond/);
  assert.equal(b.vus.length, 1);
});

test("boucle : un autre modèle servi est compté à son tarif et noté ; un appel parti sans réponse compte au pire ; un refus est un échec", async () => {
  const avant = console.warn;
  console.warn = () => undefined;
  try {
    const a = appelsSuccessifs([message([rapportBloc], { modele: "claude-opus-5-5" })]);
    const r = await demanderAuService("c", "s", undefined, a.appeler);
    assert.equal(r.consomme.modele, "claude-opus-5-5");
    assert.equal(r.consomme.autreModele, true);
  } finally {
    console.warn = avant;
  }
  const b = appelsSuccessifs([new Anthropic.APIConnectionError({ message: "réseau coupé" })]);
  const e = await demanderAuService("c", "s", undefined, b.appeler).catch((x) => x);
  assert.ok(e instanceof RechercheEchouee);
  assert.equal(e.consomme.appelsSansUsage, 2, "l'appel et sa reprise possible par le SDK");
  const c = appelsSuccessifs([message([texte], { stop: "refusal" })]);
  assert.match((await demanderAuService("c", "s", undefined, c.appeler).catch((x) => x)).message, /refusée/);
});

// ——— Troisième relecture : la coupure par la structure, le site du bureau, la confiance « haute » ———

const v = (html: string, valeur: string, sorte: "email" | "telephone" = "telephone", nom = "Atelier Essai SA") =>
  coordonneeVerifiee({ html, nom, sorte, valeur, siteDuBureau: false });

test("coupure : les quatre cas du relecteur sont refusés", () => {
  // Une liste <li><h3> dont les noms n'ont pas de forme juridique.
  assert.equal(v(`<ul><li><h3>Atelier Essai</h3><p>Rue A 1</p></li><li><h3>Bureau Voisin</h3><p>Tél. 021 111 11 11</p></li></ul>`, "021 111 11 11"), false);
  // « SA » suivi d'une balise, sans ponctuation.
  assert.equal(v(`<ul><li><b>Atelier Essai SA</b></li><li><b>Voisin SA</b> 021 111 11 11</li></ul>`, "021 111 11 11"), false);
  // Un tableau : l'e-mail de la ligne suivante.
  assert.equal(v(`<table><tr><td>Atelier Essai SA</td><td>026 000 12 34</td><td></td></tr><tr><td>Voisin SA</td><td>021 111 11 11</td><td>voisin@voisin.invalid</td></tr></table>`, "voisin@voisin.invalid", "email"), false);
  // Le pied de page de l'association après la dernière fiche.
  const pied = `<ul><li><h3>Atelier Essai SA</h3><p>Rue A 1, 1700 Fribourg</p></li></ul><footer>Association Essai, tél. 021 999 99 99, info@asso.invalid</footer>`;
  assert.equal(v(pied, "021 999 99 99"), false);
  assert.equal(v(pied, "info@asso.invalid", "email"), false);
});

test("coupure : les formes légitimes courantes passent", () => {
  // Une entrée de liste avec son titre, puis ses coordonnées (dans un bloc de contact).
  assert.equal(v(`<ul><li><h3>Atelier Essai SA</h3><div class="contact">Tél. 026 000 12 34<br>info@essai.invalid</div></li><li><h3>Voisin SA</h3></li></ul>`, "026 000 12 34"), true);
  assert.equal(v(`<ul><li><h3>Atelier Essai SA</h3><p>Rue A 1</p><p>Tél. 026 000 12 34</p></li></ul>`, "026 000 12 34"), true);
  // Une ligne de tableau : nom, téléphone, e-mail.
  const ligneTableau = `<table><tr><td>Atelier Essai SA</td><td>026 000 12 34</td><td>info@essai.invalid</td></tr><tr><td>Voisin SA</td><td>021 111 11 11</td><td>voisin@voisin.invalid</td></tr></table>`;
  assert.equal(v(ligneTableau, "026 000 12 34"), true);
  assert.equal(v(ligneTableau, "info@essai.invalid", "email"), true);
  // La fiche d'un seul bureau sur une page d'annuaire.
  const seul = `<header>Annuaire</header><main><h1>Atelier Essai SA</h1><p>Rue A 1, 1700 Fribourg</p><p>Tél. 026 000 12 34</p><p>info@essai.invalid</p></main>`;
  assert.equal(v(seul, "026 000 12 34"), true);
  assert.equal(v(seul, "info@essai.invalid", "email"), true);
});

test("site du bureau : les faux positifs de la troisième relecture sont refusés", () => {
  const non: [string, string, string | null][] = [
    ["https://www.residence-horizon.ch/", "Atelier Horizon SA", null],
    ["https://horizon-promotion.ch/", "Atelier Horizon SA", null],
    ["https://esquisse-immobilier.ch/", "Esquisse Architectes SA", null],
    ["https://www.dupont-fils-menuiserie.ch/", "Dupont Architectes SA", null],
    ["https://dupont-immobilier.ch/", "Dupont Architectes SA", null],
    ["https://www.dupont-architectes.fr/", "Dupont Architectes SA", "Rue A 1, 1700 Fribourg"],
    ["https://dupont.be/", "Dupont Architectes SA", null],
    ["https://dupont.archilovers.com/", "Dupont Architectes SA", null],
    ["https://dupont.wixsite.com/archi", "Dupont Architectes SA", null],
    ["https://dupont.blogspot.com/", "Dupont Architectes SA", null],
    ["https://dupont.essai.example.com/", "Dupont Architectes SA", null],
  ];
  for (const [url, nom, adresse] of non) assert.equal(estLeSiteDuBureau(url, nom, null, { bureau: true, localites: LOCALITES, adresse }), false, `${url} pour « ${nom} »`);
});

test("site du bureau : le bon site reste reconnu, tréma et sigle compris ; un domaine étranger pour un bureau à l'étranger", () => {
  assert.equal(estLeSiteDuBureau("https://www.atelier-horizon.ch/", "Atelier Horizon SA", null, bureau), true);
  assert.equal(estLeSiteDuBureau("https://brauenwaelchli.ch/", "Brauen Wälchli Architectes SA", null, bureau), true, "tréma à l'allemande");
  assert.equal(estLeSiteDuBureau("https://www.lrs.ch/", "LRS Architectes SA", null, bureau), true, "sigle du nom");
  assert.equal(estLeSiteDuBureau("https://www.amr.ch/", "Atelier Martin Rochat", null, bureau), true, "initiales du nom");
  assert.equal(estLeSiteDuBureau("https://www.dupont-architectes.fr/", "Dupont Architectes SA", null, { ...bureau, adresse: "12 rue de la Paix, 75002 Paris, France" }), true);
  assert.equal(estLeSiteDuBureau("https://horizon-promotion.ch/", "Horizon Promotion Architecture SA", null, bureau), true, "le mot du métier fait partie du nom");
});

test("confiance « haute » : site du bureau ET localité de la fiche sur la page ; plusieurs numéros : seul celui du pied de page ou proche du nom", () => {
  const adresse = "Rue A 1, 1700 Fribourg";
  const c = (html: string, valeur: string, sorte: "email" | "telephone" = "telephone") => confianceSurLaPage({ html, nom: "Atelier Essai SA", sorte, valeur, siteDuBureau: true, adresse });
  // Sans la localité : pas « haute » ; la proximité joue (le numéro suit le nom : « moyenne »).
  assert.equal(c(`<h1>Atelier Essai SA</h1><p>Tél. 026 000 12 34</p>`, "026 000 12 34"), "moyenne");
  assert.equal(c(`<h1>Atelier Essai SA</h1><p>1700 Fribourg</p><p>Tél. 026 000 12 34</p>`, "026 000 12 34"), "haute");
  // Une page qui cite d'autres entreprises : leur numéro ne passe pas ; celui du pied de page, oui.
  const projet = `<h1>Atelier Essai SA</h1><p>1700 Fribourg</p>${"<p>Présentation du projet.</p>".repeat(15)}<p>Promoteur : Horizon Promotion SA, tél. 021 555 55 55</p><footer>Atelier Essai SA — 026 000 12 34</footer>`;
  assert.equal(c(projet, "021 555 55 55"), null);
  assert.equal(c(projet, "026 000 12 34"), "haute");
});

test("le site n'est jamais cru d'office : celui de la fiche est revérifié, celui du modèle n'est écrit que vérifié", async () => {
  // Le site déjà sur la fiche est une promotion qui cite l'architecte : pas le site du bureau, rien en « haute ».
  const promo = "https://www.residence-horizon.ch";
  const pagePromo = `<h1>Résidence Horizon</h1><p>Architecte : Atelier Horizon SA</p><p>Ventes : 021 555 55 55</p><p>1700 Fribourg</p>`;
  const b = fauxClient({ architects: [fiche({ name: "Atelier Horizon SA", website: promo })] });
  const s = service(rapport({ email: null, email_source_url: null, email_source_type: null, telephone: "021 555 55 55", telephone_source_url: `${promo}/`, website: null }), consomme(), { [`${promo}/`]: pagePromo });
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: s.deps });
  assert.equal(r.foundPhone, false, "le numéro du promoteur n'est pas gardé");
  // Le site rendu par le modèle ne passe pas la règle : il n'est pas écrit.
  const b2 = fauxClient({ architects: [fiche()] });
  const s2 = service(rapport({ website: "https://annuaire.example.org/essai" }));
  await chercherCoordonnees(b2.client, "a1", { declencheePar: "matin", deps: s2.deps });
  assert.equal(b2.tables.architects[0].website, null);
  // Une personne : jamais de site écrit d'après le nom de domaine.
  const b3 = fauxClient({ architects: [fiche({ name: "Jeanne Essai", nature: "personne" })] });
  await chercherCoordonnees(b3.client, "a1", { declencheePar: "matin", deps: service(rapport({ website: "https://www.jeanne-essai.ch" })).deps });
  assert.equal(b3.tables.architects[0].website, null);
});

test("provenance du site : un site « manuel » ou « verifie » est cru (personne comprise) ; un site écrit par la recherche est « verifie »", async () => {
  // Une personne dont le site a été saisi à la main : sa page, avec sa localité, donne la confiance « haute ».
  const site = "https://www.jeanne-essai.ch";
  const page = `<h1>Jeanne Essai</h1><p>Rue de l'Essai 1, 1700 Fribourg</p><p>Tél. 026 000 12 34</p>`;
  const b = fauxClient({ architects: [fiche({ name: "Jeanne Essai", nature: "personne", website: site, website_provenance: "manuel" })] });
  const s = service(rapport({ email: null, email_source_url: null, email_source_type: null, telephone_source_url: `${site}/`, website: null }), consomme(), { [`${site}/`]: page });
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: s.deps });
  assert.equal(r.foundPhone, true);
  assert.equal(b.tables.architects[0].phone_confidence, "haute");
  // Sans provenance, le même site n'est pas cru pour une personne : la confiance reste « moyenne ».
  const b2 = fauxClient({ architects: [fiche({ name: "Jeanne Essai", nature: "personne", website: site, website_provenance: null })] });
  await chercherCoordonnees(b2.client, "a1", { declencheePar: "matin", deps: s.deps });
  assert.equal(b2.tables.architects[0].phone_confidence, "moyenne");
  // Un site trouvé et vérifié est écrit « verifie ».
  const b3 = fauxClient({ architects: [fiche()] });
  await chercherCoordonnees(b3.client, "a1", { declencheePar: "matin", deps: service(rapport()).deps });
  assert.equal(b3.tables.architects[0].website_provenance, "verifie");
});

test("les motifs : chaque refus est écrit au registre, pour l'e-mail et le téléphone séparément", async () => {
  const b = fauxClient({ architects: [fiche()] });
  await chercherCoordonnees(b.client, "a1", {
    declencheePar: "matin",
    deps: service(rapport({ email: null, email_source_url: null, email_source_type: null, telephone: "026 000 99 99", website: "https://annuaire.example.org/essai" })).deps,
  });
  // L'étape sans IA a essayé l'adresse évidente du site, sans succès (évident_rien), avant l'IA.
  assert.deepEqual(ligne(b).motifs, ["site:evident_rien", "site:non_verifie", "email:modele_rien_rendu", "telephone:absente"]);
  const c = fauxClient({ architects: [fiche()] });
  await chercherCoordonnees(c.client, "a1", { declencheePar: "matin", deps: service(rapport({ email_source_url: "https://www.local.ch/x", telephone_confidence: "faible" })).deps });
  assert.deepEqual(ligne(c).motifs, ["site:evident_rien", "email:site_interdit", "telephone:confiance_faible"]);
  // Un échec : le motif du service.
  const d = fauxClient({ architects: [fiche()] });
  await chercherCoordonnees(d.client, "a1", { declencheePar: "matin", deps: { demander: async () => Promise.reject(new RechercheEchouee("coupée", consomme())) } }).catch(() => undefined);
  assert.deepEqual(ligne(d).motifs, ["site:evident_rien", "service:echec"]);
});

// ——— v4.13 : l'étape sans IA, puis l'IA ; les propositions ———

/** Le service, avec l'étape sans IA qui trouve le site deviné « atelier-essai.ch » et y lit ces pages. */
function avecSiteDevine(r: Rapport, pagesDuSite: Record<string, string>, c = consomme()) {
  const s = service(r, c);
  s.deps.lirePageAvecAdresse = async (url) => {
    if (url in pagesDuSite) return { html: pagesDuSite[url], url };
    throw new Error("introuvable");
  };
  return s;
}
const ACCUEIL_ESSAI = `<html><body><h1>Atelier Essai SA</h1><p>Rue de l'Essai 1, 1700 Fribourg</p><a href="/contact">Contact</a></body></html>`;
const CONTACT_ESSAI = `<html><body><h1>Atelier Essai SA</h1><address>Rue de l'Essai 1, 1700 Fribourg<br>Tél. 026 000 12 34<br><a href="mailto:info@atelier-essai.ch">info@atelier-essai.ch</a></address></body></html>`;

test("sans IA : le site deviné donne l'e-mail et le téléphone ; AUCUN appel payant, recherche « sans_ia » à 0 $, site écrit", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 0 });
  const s = avecSiteDevine(rapport(), { "https://www.atelier-essai.ch/": ACCUEIL_ESSAI, "https://www.atelier-essai.ch/contact": CONTACT_ESSAI });
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "bouton", force: true, deps: s.deps });
  assert.equal(s.appels(), 0, "aucun appel au service");
  assert.equal(r.sansIA, true);
  assert.equal(r.coutUsd, 0);
  const l = ligne(b);
  assert.equal(l.declenchee_par, "sans_ia");
  assert.equal(l.cout_usd, 0);
  assert.equal(l.resultat, "trouve");
  assert.ok((l.motifs as string[]).includes("site:evident_verifie"));
  const f = b.tables.architects[0];
  assert.equal(f.email, "info@atelier-essai.ch");
  assert.equal(f.phone, "026 000 12 34");
  assert.equal(f.website, "https://www.atelier-essai.ch/");
  assert.equal(f.website_provenance, "verifie");
  assert.equal(f.email_source_url, "https://www.atelier-essai.ch/contact");
});

test("sans IA puis IA : le téléphone lu sur le site ; l'IA ne cherche que l'e-mail, avec le site et les pages déjà lues dans sa consigne", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const contactSansEmail = CONTACT_ESSAI.replace(/<a href="mailto:[^<]+<\/a>/, "");
  const s = avecSiteDevine(rapport({ telephone: null, telephone_source_url: null, telephone_source_type: null }), { "https://www.atelier-essai.ch/": ACCUEIL_ESSAI, "https://www.atelier-essai.ch/contact": contactSansEmail });
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "bouton", force: true, deps: s.deps });
  assert.equal(s.appels(), 1);
  assert.match(s.consigne(), /Site trouvé par l'application \(page d'accueil vérifiée : nom et localité\) : https:\/\/www\.atelier-essai\.ch\//);
  assert.match(s.consigne(), /Pages déjà lues par l'application/);
  assert.match(s.consigne(), /Trouvez l'adresse e-mail professionnelle de ce bureau\./);
  assert.ok(!/numéro de téléphone/.test(s.consigne()), "le téléphone n'est plus demandé");
  const l = ligne(b);
  assert.equal(l.declenchee_par, "bouton");
  assert.deepEqual(l.demande, ["email"]);
  assert.equal(b.tables.architects[0].phone, "026 000 12 34");
  assert.equal(b.tables.architects[0].email, "info@essai.invalid");
  assert.equal(r.found && r.foundPhone, true);
  assert.deepEqual(r.essais?.ia, { recherches: 2, pages: 0 });
});

test("propositions : une coordonnée refusée pour un doute est gardée (page, raison, recherche), jamais écrite sur la fiche ; une page interdite jamais", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const page = `<html><body><h1>Un autre nom</h1><p>Écrire à info@essai.invalid</p><p>026 000 12 34</p></body></html>`;
  const s = service(rapport({ email_source_url: "https://annuaire.example.org/x", email_source_type: "annuaire_professionnel", email_confidence: "moyenne", telephone_source_url: "https://www.local.ch/x" }), consomme(), { "https://annuaire.example.org/x": page });
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: s.deps });
  assert.equal(b.tables.architects[0].email, null);
  const p = b.tables.architectes_propositions ?? [];
  assert.equal(p.length, 1);
  assert.equal(p[0].sorte, "email");
  assert.equal(p[0].valeur, "info@essai.invalid");
  assert.equal(p[0].source_url, "https://annuaire.example.org/x");
  assert.equal(p[0].raison, "nom_absent");
  assert.equal(p[0].recherche_id, ligne(b).id);
  assert.equal(r.propositions, 1);
  // Repassé : rien de plus (une même coordonnée ne revient jamais).
  b.tables.architectes_recherches.length = 0;
  await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", force: true, deps: s.deps });
  assert.equal((b.tables.architectes_propositions ?? []).length, 1);
});

test("propositions : « la recherche doutait » n'est proposé que si la coordonnée est bien écrite sur la page", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const s = service(rapport({ email_confidence: "faible", telephone: "026 000 99 99", telephone_confidence: "faible" }));
  await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: s.deps });
  const p = b.tables.architectes_propositions ?? [];
  // L'e-mail est sur la page (PAGE) : proposé ; le numéro n'y est pas : rien.
  assert.deepEqual(
    p.map((x) => [x.sorte, x.raison]),
    [["email", "confiance_faible"]],
  );
});

test("plafond à 0 : l'IA ne part pas, mais ce que l'étape sans IA a trouvé est écrit (« sans_ia », 0 $), et le refus est dit", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 0 });
  const contactSansEmail = CONTACT_ESSAI.replace(/<a href="mailto:[^<]+<\/a>/, "");
  const s = avecSiteDevine(rapport(), { "https://www.atelier-essai.ch/": ACCUEIL_ESSAI, "https://www.atelier-essai.ch/contact": contactSansEmail });
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "bouton", force: true, deps: s.deps });
  assert.equal(s.appels(), 0);
  assert.equal(r.refus, "plafond_a_zero");
  assert.equal(r.foundPhone, true);
  assert.equal(ligne(b).declenchee_par, "sans_ia");
  assert.equal(b.tables.architects[0].phone, "026 000 12 34");
});

test("l'outil de lecture de page : web_fetch_20260318, appels directs, sites interdits exclus, pages bornées", async () => {
  const { appeler, vus } = appelsSuccessifs([message([rapportBloc], { recherches: 1, entree: 10_000, sortie: 300 })]);
  await demanderAuService("consigne", "système", undefined, appeler);
  const outils = vus[0].tools as unknown as { type?: string; name: string; max_uses?: number; blocked_domains?: string[]; max_content_tokens?: number; allowed_callers?: string[] }[];
  const lecture = outils.find((o) => o.name === "web_fetch")!;
  assert.equal(lecture.type, "web_fetch_20260318");
  assert.equal(lecture.max_uses, PAGES_LUES_MAX);
  assert.equal(lecture.max_content_tokens, CONTENU_PAGE_MAX);
  assert.deepEqual(lecture.allowed_callers, ["direct"]);
  assert.deepEqual(lecture.blocked_domains, [...SITES_INTERDITS]);
  assert.match(CONSIGNE_SYSTEME, /ouvre au plus quatre pages/);
  assert.match(CONSIGNE_SYSTEME, /N'ouvre jamais une page de résultats d'un moteur de recherche/);
});

// ——— Relecture du lot v4.13 ———

const ACCUEIL_HOMONYME = `<html><body><h1>Atelier Essai</h1><p>Atelier Essai, électricité générale</p><p>Avenue des Fils 9, 1700 Fribourg</p><a href="/contact">Contact</a></body></html>`;
const CONTACT_HOMONYME = `<html><body><h1>Atelier Essai</h1><address>Avenue des Fils 9<br>1700 Fribourg<br>Tél. 026 000 99 99<br><a href="mailto:info@atelier-essai.ch">info@atelier-essai.ch</a></address></body></html>`;

test("relecture 1 : un site deviné sans la rue de la fiche n'écrit rien ; site, e-mail, téléphone proposés ; l'IA part comme si rien n'était trouvé", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const s = avecSiteDevine(rapport({ email: null, email_source_url: null, email_source_type: null, telephone: null, telephone_source_url: null, telephone_source_type: null, website: null }), {
    "https://www.atelier-essai.ch/": ACCUEIL_HOMONYME,
    "https://www.atelier-essai.ch/contact": CONTACT_HOMONYME,
  });
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "bouton", force: true, deps: s.deps });
  assert.equal(s.appels(), 1, "l'IA part");
  assert.ok(!/Site trouvé par l'application/.test(s.consigne()) && !/Pages déjà lues/.test(s.consigne()), "comme si rien n'avait été trouvé");
  assert.match(s.consigne(), /Trouvez l'adresse e-mail professionnelle et le numéro de téléphone professionnel, et le site web officiel/);
  const f = b.tables.architects[0];
  assert.equal(f.email, null);
  assert.equal(f.phone, null);
  assert.equal(f.website, null);
  const p = (b.tables.architectes_propositions ?? []).map((x) => [x.sorte, x.valeur, x.raison]);
  assert.deepEqual(p, [
    ["site", "https://www.atelier-essai.ch/", "devine_a_verifier"],
    ["email", "info@atelier-essai.ch", "devine_a_verifier"],
    ["telephone", "026 000 99 99", "devine_a_verifier"],
  ]);
  assert.equal(r.essais?.siteAVerifier, "https://www.atelier-essai.ch/");
});

test("relecture 2 : trouvaille partielle sans IA, plafond refusé : écrite, sans marquer la fiche « cherchée » ; la suite pour l'IA", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 0.5 });
  const contactSansEmail = CONTACT_ESSAI.replace(/<a href="mailto:[^<]+<\/a>/, "");
  const s = avecSiteDevine(rapport(), { "https://www.atelier-essai.ch/": ACCUEIL_ESSAI, "https://www.atelier-essai.ch/contact": contactSansEmail });
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: s.deps });
  assert.equal(r.refus, "plafond_atteint");
  assert.equal(r.foundPhone, true);
  const f = b.tables.architects[0];
  assert.equal(f.phone, "026 000 12 34");
  assert.equal(f.email_checked_at, null, "la fiche reste à chercher par l'IA pour l'e-mail");
  assert.equal(ligne(b).declenchee_par, "sans_ia");
});

test("relecture 3 : l'étape sans IA plante : l'IA prend le relais, sans erreur pour la fiche", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const s = service(rapport());
  s.deps.lirePageAvecAdresse = async (url) =>
    ({
      url,
      get html(): string {
        throw new Error("page imprévue");
      },
    }) as never;
  const avant = console.warn;
  console.warn = () => undefined;
  try {
    const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "bouton", force: true, deps: s.deps });
    assert.equal(s.appels(), 1);
    assert.equal(r.found, true);
  } finally {
    console.warn = avant;
  }
});

test("relecture 4 : une fiche qui n'est pas un bureau : seulement le site d'un bureau ou un annuaire professionnel ; jamais « autre », jamais « la recherche doutait »", async () => {
  const page = `<html><body><h1>Un autre nom</h1><p>info@essai.invalid</p><p>026 000 12 34</p></body></html>`;
  const essai = async (plus: Partial<Rapport>) => {
    const b = fauxClient({ architects: [fiche({ nature: "personne", name: "Essai Personne" })] });
    const s = service(rapport({ website: null, ...plus }), consomme(), { "https://annuaire.example.org/x": page });
    await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: s.deps });
    return (b.tables.architectes_propositions ?? []).map((x) => [x.sorte, x.raison]);
  };
  const annuaire = { email_source_url: "https://annuaire.example.org/x", telephone_source_url: "https://annuaire.example.org/x", email_source_type: "annuaire_professionnel" as const, telephone_source_type: "annuaire_professionnel" as const, email_confidence: "moyenne" as const, telephone_confidence: "moyenne" as const };
  assert.deepEqual(await essai(annuaire), [["email", "nom_absent"], ["telephone", "nom_absent"]]);
  assert.deepEqual(await essai({ ...annuaire, email_source_type: "autre", telephone_source_type: "autre" }), [], "page « autre » : rien");
  assert.deepEqual(await essai({ ...annuaire, email_confidence: "faible", telephone_confidence: "faible" }), [], "la recherche doutait : rien");
});

test("relecture 5 : l'outil de lecture de page refusé par le compte arrête le passage (SearchUnavailableError)", async () => {
  const refus = Anthropic.APIError.generate(400, { type: "error", error: { type: "invalid_request_error", message: "web_fetch tool is not enabled for this organization" } }, undefined, new Headers());
  await assert.rejects(
    demanderAuService("consigne", "système", undefined, async () => {
      throw refus;
    }),
    (e) => e instanceof SearchUnavailableError && /lire les pages web/.test((e as Error).message),
  );
});

test("relecture I4 : trouvaille partielle sans IA, puis échec de l'IA : écrite avec sa ligne « sans IA », sans marquer la fiche pour 90 jours", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const contactSansEmail = CONTACT_ESSAI.replace(/<a href="mailto:[^<]+<\/a>/, "");
  const s = avecSiteDevine(rapport(), { "https://www.atelier-essai.ch/": ACCUEIL_ESSAI, "https://www.atelier-essai.ch/contact": contactSansEmail });
  s.deps.demander = async () => Promise.reject(new RechercheEchouee("coupée", consomme()));
  await assert.rejects(chercherCoordonnees(b.client, "a1", { declencheePar: "bouton", force: true, deps: s.deps }), EchecPaye);
  const f = b.tables.architects[0];
  assert.equal(f.phone, "026 000 12 34", "écrit malgré l'échec de l'IA");
  assert.equal(f.email_checked_at, null, "pas marquée pour 90 jours");
  assert.ok(f.email_search_failed_at, "reprise après le délai d'un échec");
  assert.deepEqual(b.tables.architectes_recherches.map((l) => [l.declenchee_par, l.resultat]), [["bouton", "echec"], ["sans_ia", "partiel"]]);
});

test("B1 : la note de l'IA n'est plus gardée dans le résultat de la recherche légère (jobs.result)", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", deps: service(rapport({ note: "Exemplo Jean, de Bulle, à Pully, associé." })).deps });
  assert.equal(r.found, true);
  assert.equal(r.note, undefined);
  assert.ok(!JSON.stringify(r).includes("Exemplo"));
});
