import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fauxClient } from "@/test/faux-client-architectes";
import { CeQuOnSait } from "@/app/(app)/(plein-ecran)/architectes/[id]/ce-qu-on-sait";
import { EchecPaye, RechercheEchouee, coutAuPire, type Consommation } from "./coordonnees";
import {
  CONSIGNE_COMPLETE,
  EXTRAIT_VAUDOIS_PAS_OUVERT,
  NON_TROUVE_MAX,
  lignesNonTrouve,
  phrasePlafondComplet,
  reserveAffichee,
  PORTEE_COMPLETE,
  chercherToutSurLeBureau,
  coutAuPireComplet,
  dossierLu,
  dossierVide,
  nomSansLieux,
  validerDossier,
  type DependancesCompletes,
  type Dossier,
} from "./dossier";
import { texteFoscSansPrive, type LectureFosc } from "./fosc";
import { SITES_INTERDITS } from "./sites-interdits";
import { phraseRechercheUneFiche } from "./phrases";

// La recherche complète d'un bureau (« Tout chercher sur ce bureau », v4.13), sans aucun appel réel : le service, les pages et
// le registre sont remplacés ; la base est en mémoire. Noms, adresses et numéros inventés.

type Ligne = Record<string, unknown>;
const fiche = (plus: Ligne = {}): Ligne => ({
  id: "a1",
  name: "Zorglub Architectes Sàrl",
  nature: "bureau",
  bureau_id: null,
  address: "Rue de l'Essai 1, 1700 Fribourg",
  canton: "FR",
  email: null,
  phone: null,
  website: null,
  website_provenance: null,
  email_checked_at: null,
  ne_plus_contacter: false,
  ...plus,
});
const SITE = "https://www.zorglub-architectes.ch";
const PAGE = `<html><body><h1>Zorglub Architectes Sàrl</h1><p>Rue de l'Essai 1, 1700 Fribourg</p><p><a href="mailto:info@zorglub-architectes.ch">info@zorglub-architectes.ch</a></p><p>Tél. 026 000 12 34</p></body></html>`;

const rapport = (plus: Record<string, unknown> = {}) => ({
  coordonnees: {
    email: "info@zorglub-architectes.ch",
    email_source_url: `${SITE}/contact`,
    email_source_type: "site_du_bureau",
    email_confidence: "haute",
    telephone: "026 000 12 34",
    telephone_source_url: `${SITE}/contact`,
    telephone_source_type: "site_du_bureau",
    telephone_confidence: "haute",
    website: SITE,
    coordonnees_privees: false,
  },
  registre: {
    forme: "Sàrl",
    capital: "CHF 20'000",
    date_inscription: "12.03.2015",
    siege: "Fribourg",
    source_url: "https://www.zefix.ch/fr/search/entity/list/firm/1",
    personnes: [
      { nom: "Zorglub, Pierre, de Bulle, à Fribourg", fonction: "associé gérant", parts: "10 parts de CHF 1'000", signature: "signature individuelle", source_url: "https://www.zefix.ch/fr/search/entity/list/firm/1" },
      { nom: "Essai Anne", fonction: "associée, domiciliée à Marly", parts: null, signature: null, source_url: "https://www.zefix.ch/fr/search/entity/list/firm/1" },
      { nom: "Autre Nom", fonction: "gérant", parts: null, signature: null, source_url: "https://prestations.vd.ch/x" },
    ],
  },
  bureau: {
    taille: "8 collaborateurs",
    specialites: ["logement", "rénovation"],
    source_url: `${SITE}/bureau`,
    realisations: [
      { titre: "Immeuble de logements", lieu: "Fribourg", annee: "2025", source_url: `${SITE}/projets` },
      { titre: "Villa vue sur local.ch", lieu: null, annee: null, source_url: "https://www.local.ch/fr/x" },
      { titre: "Lien piégé", lieu: null, annee: null, source_url: "javascript:alert(1)" },
    ],
  },
  non_trouve: ["le nombre exact de collaborateurs"],
  note: "Site du bureau et registre du commerce.",
  ...plus,
});

const consomme = (plus: Partial<Consommation> = {}): Consommation => ({ entree: 60_000, cacheEcrit: 0, cacheLu: 0, sortie: 3000, recherchesWeb: 3, pagesLues: 4, modele: "claude-sonnet-5-5", ...plus });

function deps(r: unknown, c = consomme()): DependancesCompletes & { appels: () => number } {
  let n = 0;
  const d: DependancesCompletes & { appels: () => number } = {
    attendre: async () => undefined,
    localites: new Set(["fribourg"]),
    lirePage: async (url) => (url.startsWith(`${SITE}/`) ? PAGE : Promise.reject(new Error("introuvable"))),
    lirePageAvecAdresse: async () => Promise.reject(new Error("aucun site deviné")),
    registre: async () => ({ ide: "CHE-123.456.789", raison: "Zorglub Architectes Sàrl", forme: "Société à responsabilité limitée", adresse: "Rue de l'Essai 1, 1700 Fribourg", but: "Bureau d'architecture.", source: "https://register.ld.admin.ch/zefix/company/1" }),
    demanderComplet: async () => {
      n++;
      return { rapport: r, consomme: c };
    },
    appels: () => n,
  };
  return d;
}

test("coût : la recherche complète (effort medium) réserve 2,48 $ au pire, relecture du premier appel comprise ; 2 au pire avec un plafond de 5 $", () => {
  assert.deepEqual([PORTEE_COMPLETE.tours, PORTEE_COMPLETE.recherches, PORTEE_COMPLETE.pages, PORTEE_COMPLETE.contenuPage, PORTEE_COMPLETE.sortie], [3, 4, 4, 6_000, 16_000]);
  assert.equal(PORTEE_COMPLETE.effort, "medium");
  // Premier appel : 9 étapes, contextes 16k, 31k, 46k, 61k, 76k, 82k, 88k, 94k, 100k (594 000) + la sortie relue (64 000).
  assert.equal(PORTEE_COMPLETE.entreePremier, 658_000);
  assert.equal(PORTEE_COMPLETE.entree, 162_000);
  assert.equal(Math.round(coutAuPireComplet("claude-sonnet-5-5") * 1e6) / 1e6, 2.484);
  assert.equal(Math.floor(5 / coutAuPireComplet("claude-sonnet-5-5")), 2);
  // Le reste de l'essai payant (2,89 $) couvre une recherche complète entière.
  assert.ok(coutAuPireComplet("claude-sonnet-5-5") <= 2.89);
  assert.ok(coutAuPireComplet() > coutAuPire(), "plus chère que la légère");
});

test("validation : jamais le domicile ni l'origine ; jamais un site interdit (local.ch, prestations.vd.ch) ni un lien qui n'est pas http(s)", () => {
  const v = validerDossier(rapport(), { bureau: true });
  assert.ok(!("erreur" in v));
  if ("erreur" in v) return;
  assert.deepEqual(
    v.dossier.registre.personnes.map((p) => [p.nom, p.fonction]),
    [
      ["Zorglub, Pierre", "associé gérant"],
      ["Essai Anne", "associée"],
    ],
    "la forme du registre (« , de X, à Y », « , domiciliée à … ») coupée ; une source interdite : la personne écartée",
  );
  assert.deepEqual(v.dossier.bureau.realisations.map((r) => r.titre), ["Immeuble de logements"]);
  assert.equal(v.dossier.registre.capital, "CHF 20'000");
  assert.equal(nomSansLieux("Essai, Anne, von Bern, in Zürich"), "Essai, Anne");
  assert.equal(nomSansLieux("Essai Anne"), "Essai Anne");
  assert.equal(nomSansLieux("Pierre de Meuron"), "Pierre de Meuron", "une particule sans virgule fait partie du nom");
  assert.equal(nomSansLieux("Anna von Arx"), "Anna von Arx");
});

test("validation : une fiche qui n'est pas un bureau n'a aucune personne du registre ; un rapport mal formé est refusé ; tout est borné", () => {
  const v = validerDossier(rapport(), { bureau: false });
  assert.ok(!("erreur" in v) && v.dossier.registre.personnes.length === 0);
  assert.ok("erreur" in validerDossier("texte", { bureau: true }));
  assert.ok("erreur" in validerDossier(null, { bureau: true }));
  const long = validerDossier(
    rapport({ non_trouve: Array.from({ length: 50 }, (_, i) => `x${i}`), bureau: { taille: "x".repeat(5000), specialites: Array.from({ length: 30 }, () => "s"), source_url: `${SITE}/b`, realisations: [] } }),
    { bureau: true },
  );
  assert.ok(!("erreur" in long));
  if ("erreur" in long) return;
  assert.equal(long.dossier.nonTrouve.length, 10);
  assert.equal(long.dossier.bureau.specialites.length, 8);
  assert.ok((long.dossier.bureau.taille ?? "").length <= 80);
  // Une information du registre sans page sûre n'est pas gardée.
  const sansSource = validerDossier(rapport({ registre: { ...rapport().registre, source_url: "https://www.local.ch/x" } }), { bureau: true });
  assert.ok(!("erreur" in sansSource) && sansSource.dossier.registre.capital === null);
});

test("tout chercher : registre lu par le code, recherche « complete » réservée au pire puis soldée au coût réel ; coordonnées vérifiées écrites ; dossier gardé", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 5 });
  const d = deps(rapport());
  const r = await chercherToutSurLeBureau(b.client, "a1", d);
  assert.equal(d.appels(), 1);
  const l = b.tables.architectes_recherches[0];
  assert.equal(l.declenchee_par, "complete");
  assert.equal(l.cout_reserve_usd, Math.round(coutAuPireComplet() * 1e6) / 1e6);
  assert.equal(l.etat, "solde");
  assert.equal(l.cout_usd, r.coutUsd);
  assert.ok(r.coutUsd < coutAuPireComplet());
  const f = b.tables.architects[0];
  assert.equal(f.email, "info@zorglub-architectes.ch");
  assert.equal(f.phone, "026 000 12 34");
  const dossier = b.tables.architectes_dossiers?.[0];
  assert.ok(dossier, "dossier gardé");
  const lu = dossierLu(dossier.rapport);
  assert.equal(lu?.registre.officiel?.ide, "CHE-123.456.789");
  assert.equal(lu?.registre.personnes.length, 2);
  assert.ok((dossier.sources as string[]).every((s) => /^https:\/\//.test(s) && !/local\.ch|prestations\.vd\.ch/.test(s)));
  assert.match(phraseRechercheUneFiche(r), /^Recherche complète faite/);
});

test("tout chercher : l'e-mail et le téléphone déjà connus n'empêchent pas la recherche complète (le registre et le bureau)", async () => {
  const b = fauxClient({ architects: [fiche({ email: "deja@zorglub-architectes.ch", phone: "026 000 99 99", website: SITE, website_provenance: "manuel" })] }, { budgetUsd: 5 });
  const d = deps(rapport());
  await chercherToutSurLeBureau(b.client, "a1", d);
  assert.equal(d.appels(), 1);
  assert.equal(b.tables.architects[0].email, "deja@zorglub-architectes.ch", "jamais par-dessus une coordonnée connue");
  assert.equal(b.tables.architectes_dossiers?.length, 1);
});

test("tout chercher, plafond insuffisant : l'IA ne part pas, l'étape gratuite se fait, la raison dit le coût de la recherche complète", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 1 });
  const d = deps(rapport());
  const r = await chercherToutSurLeBureau(b.client, "a1", d);
  assert.equal(d.appels(), 0);
  assert.equal(r.refus, "plafond_atteint");
  assert.match(r.iaPasPartie ?? "", /2,49 \$/);
  // Le dossier gratuit est gardé (registre lu par le code, lecture du site), sans rien de l'IA ; l'essai sans IA est noté.
  const gratuit = dossierLu(b.tables.architectes_dossiers?.[0]?.rapport);
  assert.equal(gratuit?.complet, false);
  assert.equal(gratuit?.registre.officiel?.ide, "CHE-123.456.789");
  assert.ok(gratuit?.lectureGratuite);
  assert.equal(b.tables.architectes_recherches[0].declenchee_par, "sans_ia");
  assert.equal(b.tables.architects[0].email_checked_at, null);
});

test("tout chercher : un rapport mal formé est un échec payé (soldé au coût réel), sans rien de l'IA (le dossier gratuit seul)", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 5 });
  await assert.rejects(chercherToutSurLeBureau(b.client, "a1", deps("pas un objet")), EchecPaye);
  const l = b.tables.architectes_recherches[0];
  assert.equal(l.resultat, "echec");
  assert.ok(Number(l.cout_usd) > 0 && Number(l.cout_usd) < coutAuPireComplet());
  // Seulement le dossier gratuit (le registre lu par le code n'est pas jeté), rien de l'IA.
  const garde = (b.tables.architectes_dossiers ?? []).map((x) => dossierLu(x.rapport));
  assert.equal(garde.length, 1);
  assert.equal(garde[0]?.complet, false);
  assert.equal(garde[0]?.registre.capital, null);
  const e = fauxClient({ architects: [fiche()] }, { budgetUsd: 5 });
  const dep = deps(rapport());
  dep.demanderComplet = async () => Promise.reject(new RechercheEchouee("coupée", consomme()));
  await assert.rejects(chercherToutSurLeBureau(e.client, "a1", dep), EchecPaye);
});

test("tout chercher, une personne : aucun dossier (la recherche légère seulement)", async () => {
  const b = fauxClient({ architects: [fiche({ nature: "personne", name: "Zorglub Pierre" })] }, { budgetUsd: 5 });
  const d = deps(rapport());
  d.demander = async () => ({ rapport: { ...rapport().coordonnees, note: "" } as never, consomme: consomme() });
  await chercherToutSurLeBureau(b.client, "a1", d);
  assert.equal((b.tables.architectes_dossiers ?? []).length, 0);
});

test("la carte : avec un dossier (texte échappé, liens sûrs) ; un dossier hostile relu de la base est nettoyé ; vide : rien à montrer", () => {
  const v = validerDossier(rapport({ bureau: { taille: "<script>alert(1)</script>", specialites: [], source_url: `${SITE}/b`, realisations: [] } }), { bureau: true });
  assert.ok(!("erreur" in v));
  if ("erreur" in v) return;
  const dossier: Dossier = { ...v.dossier, registre: { ...v.dossier.registre, officiel: null } };
  const html = renderToStaticMarkup(createElement(CeQuOnSait, { complet: { dossier, le: "2026-12-04T10:00:00Z", coutUsd: 0.42 }, gratuit: null }));
  assert.ok(html.includes("&lt;script&gt;") && !html.includes("<script>"), "échappé");
  assert.ok(html.includes("Zorglub, Pierre") && html.includes("CHF 20&#x27;000"));
  assert.ok(/rel="noopener noreferrer"/.test(html));
  assert.ok(!html.includes("javascript:"));
  const hostile = dossierLu({ version: 1, registre: { personnes: [{ nom: "X", fonction: "Y", source: "javascript:alert(1)" }] }, bureau: { realisations: [{ titre: "T", source: "https://www.local.ch/x" }] } });
  assert.ok(hostile && hostile.registre.personnes.length === 0 && hostile.bureau.realisations.length === 0 && dossierVide(hostile));
  assert.equal(dossierLu({ version: 2 }), null);
  // Une fiche « ne plus contacter » : les personnes du registre ne s'affichent pas.
  const masque = renderToStaticMarkup(createElement(CeQuOnSait, { complet: { dossier, le: "2026-12-04T10:00:00Z", coutUsd: 0.42 }, gratuit: null, masquerPersonnes: true }));
  assert.ok(!masque.includes("Zorglub, Pierre"));
});

test("la carte après la seule lecture gratuite (plafond à 0) : le registre lu par l'application, « Site lu sans IA le … », et pourquoi la recherche complète n'est pas faite", async () => {
  const { dossierSansIA } = await import("./dossier");
  const officiel = { ide: "CHE-123.456.789", raison: "Zorglub Architectes Sàrl", forme: "Société à responsabilité limitée", adresse: "Rue de l'Essai 1, 1700 Fribourg", but: "Bureau d'architecture.", source: "https://register.ld.admin.ch/zefix/company/1" };
  const gratuit = dossierLu(dossierSansIA(officiel, "Adresses du site essayées : zorglub.ch (elle ne porte pas le nom et la localité). Rien de vérifié sur le site."))!;
  const html = renderToStaticMarkup(createElement(CeQuOnSait, { complet: null, gratuit: { dossier: gratuit, le: "2026-12-04T10:00:00Z", coutUsd: 0 }, complementManquant: "plafond à 0,00 $" }));
  assert.ok(html.includes("Registre du commerce") && html.includes("CHE-123.456.789") && html.includes("But"));
  assert.ok(html.includes("Site lu sans IA le"));
  assert.ok(html.includes("Recherche complète pas encore faite : plafond à 0,00 $"));
  assert.ok(!html.includes("Le bureau"));
});

test("texte privé : naissance, adresse, numéro postal et localité, téléphone, e-mail, domicile, origine — coupé à la forme du registre, sinon écarté", async () => {
  const { textePrive, personneSure, sourceSure } = await import("./dossier");
  const src = "https://www.zefix.ch/fr/x";
  const p = (q: Record<string, unknown>) => personneSure({ source_url: src, ...q }, sourceSure, "source_url");
  assert.deepEqual(p({ nom: "Zorglub, Pierre", fonction: "associé gérant, de Bulle, à Pully", parts: null, signature: null }), { nom: "Zorglub, Pierre", fonction: "associé gérant", parts: null, signature: null, source: src });
  // Les morceaux en trop sont retirés (troisième relecture) : il ne reste que le nom, la fonction, les parts, la signature.
  assert.deepEqual(p({ nom: "Paul Y, né le 1.1.1960, Chemin des Roses 3, 1009 Pully, 079 000 12 34", fonction: "gérant", parts: null, signature: null })?.nom, "Paul Y");
  assert.equal(p({ nom: "Paul Y", fonction: "gérant", parts: null, signature: "écrire à paul@exemple.invalid" })?.signature, null);
  assert.equal(p({ nom: "Paul Y", fonction: "gérant ressortissant suisse", parts: null, signature: null }), null);
  assert.deepEqual(p({ nom: "Pierre de Meuron", fonction: "associé", parts: "10 parts de CHF 1000 chacune", signature: "signature collective à deux" })?.nom, "Pierre de Meuron");
  for (const t of ["née en 1970", "geboren 1960", "1009 Pully", "Chemin des Roses 3", "Rosenweg 3", "+41 79 000 12 34", "originaire de Bulle", "domicilié à Pully"]) assert.ok(textePrive(t), t);
  for (const t of ["CHF 20'000", "associé gérant", "10 parts de CHF 1000 chacune", "logement", "signature individuelle"]) assert.ok(!textePrive(t), t);
  // Les textes libres : la ligne fautive écartée.
  const v = validerDossier(
    rapport({
      bureau: { taille: "8 collaborateurs", specialites: ["logement", "contact : 079 000 12 34"], source_url: `${SITE}/b`, realisations: [{ titre: "Villa privée, Chemin des Roses 3", lieu: null, annee: null, source_url: `${SITE}/p` }] },
      non_trouve: ["le capital", "le domicile de l'associé, à Pully"],
      note: "Écrire à info@exemple.invalid",
    }),
    { bureau: true },
  );
  assert.ok(!("erreur" in v));
  if ("erreur" in v) return;
  assert.deepEqual(v.dossier.bureau.specialites, ["logement"]);
  assert.deepEqual(v.dossier.bureau.realisations, []);
  assert.deepEqual(v.dossier.nonTrouve, ["le capital"]);
  assert.equal(v.dossier.note, null);
});

test("hors d'un bureau (personne, à classer) : le bouton fait la recherche LÉGÈRE (ligne « bouton », réserve légère), jamais la complète ; le message dit pourquoi", async () => {
  for (const nature of ["personne", null]) {
    const b = fauxClient({ architects: [fiche({ nature, name: "Zorglub Pierre" })] }, { budgetUsd: 5 });
    const d = deps(rapport());
    let legere = 0;
    d.demander = async () => {
      legere++;
      return { rapport: { ...rapport().coordonnees, note: "" } as never, consomme: consomme() };
    };
    let registreLu = 0;
    d.registre = async () => {
      registreLu++;
      return null;
    };
    const r = await chercherToutSurLeBureau(b.client, "a1", d);
    assert.equal(d.appels(), 0, "jamais la recherche complète");
    assert.equal(legere, 1, "la légère");
    assert.equal(registreLu, 0, "pas de registre par le nom");
    assert.equal(b.tables.architectes_recherches[0].declenchee_par, "bouton");
    assert.equal(b.tables.architectes_recherches[0].cout_reserve_usd, Math.round(coutAuPire() * 1e6) / 1e6);
    assert.equal((b.tables.architectes_dossiers ?? []).length, 0);
    assert.match(phraseRechercheUneFiche(r), /^Ce n'est pas un bureau : seules ses coordonnées professionnelles/);
  }
});

test("registre par le nom : un bureau seulement, et seulement si la localité du registre est celle de la fiche", async () => {
  const { registreParLeCode } = await import("./dossier");
  const reponse = (localite: string) => ({
    results: { bindings: [{ e: { value: "https://register.ld.admin.ch/zefix/company/1" }, nom: { value: "Zorglub Architectes Sàrl" }, canton: { value: "FR" }, localite: { value: localite }, cp: { value: "1700" }, rue: { value: "Rue de l'Essai 1" }, uid: { value: "CHE123456789" }, forme: { value: "Société à responsabilité limitée" } }] },
  });
  const fausseLecture = (localite: string) => (async () => new Response(JSON.stringify(reponse(localite)), { status: 200, headers: { "content-type": "application/sparql-results+json" } })) as unknown as typeof fetch;
  const ok = await registreParLeCode({ name: "Zorglub Architectes Sàrl", canton: "FR", address: "Rue de l'Essai 1, 1700 Fribourg" }, { fetch: fausseLecture("Fribourg") });
  assert.equal(ok?.ide, "CHE-123.456.789");
  const ailleurs = await registreParLeCode({ name: "Zorglub Architectes Sàrl", canton: "FR", address: "Rue de l'Essai 1, 1630 Bulle" }, { fetch: fausseLecture("Fribourg") });
  assert.equal(ailleurs, null, "une autre localité : pas par le nom");
});

test("le matin ne lance jamais la recherche complète (ni la tâche « Chercher les coordonnées maintenant »)", async () => {
  const { runArchitectsJob } = await import("./job");
  const b = fauxClient({ architects: [fiche(), fiche({ id: "a2", name: "Autre Essai Sàrl" })] }, { budgetUsd: 5 });
  const d = deps(rapport());
  d.demander = async () => ({ rapport: { ...rapport().coordonnees, note: "" } as never, consomme: consomme() });
  await runArchitectsJob(b.client, {}, { deps: d, pause: 0 });
  assert.equal(d.appels(), 0, "la recherche complète n'est jamais appelée");
  assert.ok(b.tables.architectes_recherches.every((l) => l.declenchee_par !== "complete"));
  assert.equal((b.tables.architectes_dossiers ?? []).length, 0);
});

test("deux recherches complètes en même temps sur la même fiche : la seconde est refusée (« déjà en cours »), une seule part", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 5 });
  let liberer: () => void = () => undefined;
  const d = deps(rapport());
  let n = 0;
  d.demanderComplet = () =>
    new Promise((ok) => {
      n++;
      liberer = () => ok({ rapport: rapport(), consomme: consomme() });
    });
  const premiere = chercherToutSurLeBureau(b.client, "a1", d);
  await new Promise((r) => setTimeout(r, 5));
  const seconde = await chercherToutSurLeBureau(b.client, "a1", d);
  assert.equal(seconde.refus, "deja_en_cours");
  liberer();
  await premiere;
  assert.equal(n, 1);
  assert.equal(b.tables.architectes_recherches.filter((l) => l.declenchee_par === "complete").length, 1);
});

// Essai payant du 4.12.2026 : le service refuse (400) un outil strict qui a plus de 16 champs « ou null » ; le rapport de la
// recherche complète en avait 18. On compte donc les unions du schéma envoyé, pour ne plus le découvrir en production.
test("le rapport strict de la recherche complète reste sous la limite des champs « ou null » du service (16)", async () => {
  const { OUTIL_DOSSIER } = await import("./dossier");
  const unions = (n: unknown): number => {
    if (Array.isArray(n)) return n.reduce((s: number, x) => s + unions(x), 0);
    if (!n || typeof n !== "object") return 0;
    const o = n as Record<string, unknown>;
    const ici = Array.isArray(o.anyOf) || Array.isArray(o.type) ? 1 : 0;
    return ici + Object.entries(o).reduce((s, [k, v]) => s + (k === "anyOf" ? 0 : unions(v)), 0);
  };
  const n = unions(OUTIL_DOSSIER.input_schema);
  assert.ok(n <= 16, `${n} champs « ou null » dans le rapport : le service en accepte 16 au plus`);
});

test("un texte vide du rapport (parts, signature, taille, lieu, année) vaut « inconnu », comme null", () => {
  const brut = {
    coordonnees: { email: null, email_source_url: null, email_source_type: null, email_confidence: "faible", telephone: null, telephone_source_url: null, telephone_source_type: null, telephone_confidence: "faible", website: null, coordonnees_privees: false },
    registre: { forme: "Sàrl", capital: null, date_inscription: null, siege: "Bulle", source_url: "https://www.exemple-registre.ch/fiche", personnes: [{ nom: "Camille Essai", fonction: "associée gérante", parts: "", signature: "", source_url: "https://www.exemple-registre.ch/fiche" }] },
    bureau: { taille: "", specialites: [], source_url: "https://www.exemple-bureau.ch/", realisations: [{ titre: "Halle d'essai", lieu: "", annee: "", source_url: "https://www.exemple-bureau.ch/projets" }] },
    non_trouve: [],
    note: "Essai.",
  };
  const v = validerDossier(brut, { bureau: true });
  assert.ok("dossier" in v);
  if (!("dossier" in v)) return;
  assert.equal(v.dossier.bureau.taille, null);
  const p = v.dossier.registre.personnes[0];
  assert.ok(p);
  assert.equal(p?.parts ?? null, null);
  assert.equal(p?.signature ?? null, null);
  const r = v.dossier.bureau.realisations[0];
  assert.ok(r);
  assert.equal(r?.lieu ?? null, null);
  assert.equal(r?.annee ?? null, null);
});

// ——— Les étapes obligatoires, la Feuille officielle, Vaud (lot « recherche qui trouve », après l'essai payant) ———

/** Le service remplacé, qui garde la consigne et le système reçus. */
function depsQuiNote(r: unknown, plus: Partial<DependancesCompletes> = {}) {
  const recu: { consigne: string; systeme: string }[] = [];
  const d: DependancesCompletes = {
    ...deps(r),
    demanderComplet: async (consigne, systeme) => {
      recu.push({ consigne, systeme });
      return { rapport: r, consomme: consomme() };
    },
    ...plus,
  };
  return { d, recu };
}

const U_INSCR = "https://amtsblattportal.ch/api/v1/publications/22222222-2222-4222-8222-222222222222/xml";
const FOSC_ESSAI: LectureFosc = {
  etat: "lue",
  capital: { valeur: "CHF 20 000", date: "2024-05-02", url: "https://amtsblattportal.ch/api/v1/publications/11111111-1111-4111-8111-111111111111/xml" },
  inscription: { date: "2019-03-08", journal: "2019-03-05", url: U_INSCR },
  radiation: null,
  faillite: null,
  publications: [
    { date: "2024-05-02", genre: "modification", texte: "Essai Anne, associée-gérante, avec signature individuelle.", url: "https://amtsblattportal.ch/api/v1/publications/11111111-1111-4111-8111-111111111111/xml" },
  ],
};

test("étapes obligatoires : registre et bureau demandés même quand les coordonnées sont déjà connues ; les bornes sont dites", async () => {
  const b = fauxClient({ architects: [fiche({ email: "info@zorglub-architectes.ch", phone: "026 000 12 34", website: SITE })] }, { budgetUsd: 5 });
  const { d, recu } = depsQuiNote(rapport());
  await chercherToutSurLeBureau(b.client, "a1", d);
  assert.equal(recu.length, 1);
  const { consigne, systeme } = recu[0];
  assert.equal(systeme, CONSIGNE_COMPLETE);
  assert.match(systeme, /Étapes OBLIGATOIRES/);
  assert.match(systeme, /2\. Registre du commerce, TOUJOURS/);
  assert.match(systeme, /3\. Le bureau, TOUJOURS/);
  assert.match(systeme, /4 recherches web \(web_search\) et 4 pages ouvertes \(web_fetch\) au plus\. Utilise-les/);
  assert.match(systeme, /Ne rends jamais le rapport sans avoir fait les étapes 2 et 3/);
  assert.match(consigne, /Les coordonnées sont déjà connues : saute l'étape 1/);
  assert.match(consigne, /Les étapes 2 \(registre\) et 3 \(le bureau\) restent obligatoires/);
  assert.match(consigne, /fais les étapes 1 à 4/);
  // Les annuaires dont les conditions l'interdisent ne sont pas proposés comme source.
  assert.doesNotMatch(systeme, /Lis-le sur une page publique \(Zefix, Feuille officielle suisse du commerce, moneyhouse/);
  for (const s of ["moneyhouse.ch", "help.ch", "northdata.com", "easymonitoring.ch", "business-monitor.ch", "prestations.vd.ch"]) assert.ok((SITES_INTERDITS as readonly string[]).includes(s), s);
});

test("Feuille officielle : lue par le code par le n° IDE, transmise à l'IA ; capital et inscription gardés avec la publication", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 5 });
  const lues: string[] = [];
  const { d, recu } = depsQuiNote(rapport({ registre: { ...rapport().registre, capital: null, date_inscription: null } }), {
    feuilleOfficielle: async (ide) => {
      lues.push(ide);
      return FOSC_ESSAI;
    },
  });
  await chercherToutSurLeBureau(b.client, "a1", d);
  assert.deepEqual(lues, ["CHE-123.456.789"]);
  const { consigne } = recu[0];
  assert.match(consigne, /Feuille officielle suisse du commerce \(lue par l'application ; origine, domicile et adresses retirés\)/);
  assert.match(consigne, /Capital : CHF 20 000 \(publication du 2024-05-02\)/);
  assert.match(consigne, /Inscription au registre : 2019-03-05/);
  assert.match(consigne, /source https:\/\/amtsblattportal\.ch\/api\/v1\/publications\/1111.*Essai Anne, associée-gérante, avec signature individuelle/);
  const lu = dossierLu(b.tables.architectes_dossiers?.[0]?.rapport);
  assert.deepEqual(lu?.registre.officiel?.feuille?.capital, FOSC_ESSAI.capital);
  assert.deepEqual(lu?.registre.officiel?.feuille?.inscription, FOSC_ESSAI.inscription);
  assert.deepEqual(lu?.essaye, { registre: "lu", feuille: "lue", publications: 1 });
  const sources = b.tables.architectes_dossiers?.[0]?.sources as string[];
  assert.ok(sources.includes(FOSC_ESSAI.capital!.url) && sources.includes(U_INSCR));
  // La carte le montre, chaque information avec le lien de SA publication, et ce qui a été essayé.
  const html = renderToStaticMarkup(createElement(CeQuOnSait, { complet: { dossier: lu!, le: "2026-12-04T10:00:00Z", coutUsd: 0.4 }, gratuit: null }));
  assert.match(html, /Capital : <\/span><span>CHF 20 000<\/span><p[^>]*><a href="https:\/\/amtsblattportal\.ch\/api\/v1\/publications\/1111[^"]*"[^>]*>publication du 2 mai 2024<\/a>/);
  assert.match(html, /Inscription : <\/span><span>5 mars 2019<\/span><p[^>]*><a href="https:\/\/amtsblattportal\.ch\/api\/v1\/publications\/2222[^"]*"[^>]*>publication du 8 mars 2019/);
  assert.match(html, /Registre du commerce : lu\./);
  assert.match(html, /Feuille officielle : 1 publication lue\./);
});

test("Feuille officielle : rien de publié depuis 2018 : la consigne le dit, l'étape 2 reste à faire par l'IA", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 5 });
  const { d, recu } = depsQuiNote(rapport(), { feuilleOfficielle: async () => ({ ...FOSC_ESSAI, etat: "aucune", capital: null, inscription: null, publications: [] }) });
  await chercherToutSurLeBureau(b.client, "a1", d);
  assert.match(recu[0].consigne, /aucune publication pour l'IDE CHE-123\.456\.789 depuis septembre 2018/);
  assert.equal(dossierLu(b.tables.architectes_dossiers?.[0]?.rapport)?.essaye?.feuille, "aucune");
  assert.match(recu[0].systeme, /Sinon, cherche la publication sur la Feuille officielle suisse du commerce/);
});

test("un bureau vaudois : l'extrait cantonal n'est jamais ouvert ; « Pas trouvé » le dit ; prestations.vd.ch bloqué pour l'IA", async () => {
  const b = fauxClient({ architects: [fiche({ canton: "VD", address: "Chemin de l'Essai 2, 1000 Lausanne" })] }, { budgetUsd: 5 });
  const { d, recu } = depsQuiNote(rapport(), { localites: new Set(["lausanne"]), feuilleOfficielle: async () => FOSC_ESSAI });
  await chercherToutSurLeBureau(b.client, "a1", d);
  assert.match(recu[0].consigne, /Bureau vaudois : l'extrait cantonal du registre \(prestations\.vd\.ch\) n'est jamais ouvert/);
  assert.ok(!/prestations\.vd\.ch\/pub/.test(recu[0].consigne), "aucune adresse d'extrait vaudois");
  const lu = dossierLu(b.tables.architectes_dossiers?.[0]?.rapport);
  assert.equal(lu?.nonTrouve[0], EXTRAIT_VAUDOIS_PAS_OUVERT);
  // Un bureau fribourgeois n'a pas cette ligne.
  const b2 = fauxClient({ architects: [fiche()] }, { budgetUsd: 5 });
  await chercherToutSurLeBureau(b2.client, "a1", depsQuiNote(rapport()).d);
  assert.ok(!dossierLu(b2.tables.architectes_dossiers?.[0]?.rapport)?.nonTrouve.includes(EXTRAIT_VAUDOIS_PAS_OUVERT));
});

test("Feuille officielle : les données privées d'une publication ne vont ni à l'IA ni dans la base", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 5 });
  const brut = "Associés-gérants: Zorglub Pierre, de Bulle, à Marly, né le 01.02.1980, pour 100 parts de CHF 100, avec signature individuelle.";
  const { d, recu } = depsQuiNote(rapport(), {
    feuilleOfficielle: async () => ({ ...FOSC_ESSAI, publications: [{ ...FOSC_ESSAI.publications[0], texte: texteFoscSansPrive(brut) }] }),
  });
  await chercherToutSurLeBureau(b.client, "a1", d);
  for (const prive of ["Bulle", "Marly", "1980", "né le"]) assert.ok(!recu[0].consigne.includes(prive), prive);
  assert.match(recu[0].consigne, /Zorglub Pierre, pour 100 parts de CHF 100, avec signature individuelle/);
  const json = JSON.stringify(b.tables.architectes_dossiers?.[0]?.rapport);
  for (const prive of ["Bulle", "Marly", "1980"]) assert.ok(!json.includes(prive), prive);
});

test("Feuille officielle : un essai (registre remplacé) ne la lit jamais pour de vrai", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 5 });
  const vraiFetch = globalThis.fetch;
  let appels = 0;
  globalThis.fetch = (async () => {
    appels++;
    return new Response("", { status: 500 });
  }) as typeof fetch;
  try {
    await chercherToutSurLeBureau(b.client, "a1", deps(rapport()));
  } finally {
    globalThis.fetch = vraiFetch;
  }
  assert.equal(appels, 0);
});

// ——— Troisième relecture : « Pas trouvé » en lignes courtes, le plafond du mois, le chemin gratuit, le site déjà connu ———

test("« Pas trouvé » : une ligne par sujet, « Sujet : phrase », 140 caractères au plus ; la consigne le demande", () => {
  const long = `Réalisations : ${"pas de page projets sur le site du bureau, ".repeat(6)}`;
  const l = lignesNonTrouve(["réalisations: la page projets est vide", long, "Téléphone : pas publié sur le site du bureau", "Une phrase sans sujet", "  ", 42, "Taille : né le 01.02.1980"]);
  assert.deepEqual(l.slice(0, 3), ["Réalisations : la page projets est vide", "Téléphone : pas publié sur le site du bureau", "Une phrase sans sujet"]);
  assert.equal(l.length, 3, "un sujet en double, un texte privé, un vide et un nombre sont écartés");
  const coupe = lignesNonTrouve([`Site : ${"mot ".repeat(60)}`])[0];
  assert.ok(coupe.length <= NON_TROUVE_MAX && coupe.endsWith("…"));
  assert.match(CONSIGNE_COMPLETE, /une ligne courte par sujet, au format « Sujet : phrase », le sujet parmi E-mail, Téléphone, Site, Registre du commerce, Associés et parts, Taille, Spécialités, Réalisations/);
  assert.match(CONSIGNE_COMPLETE, /140 caractères au plus/);
  // Relu de la base : la même validation.
  assert.deepEqual(dossierLu({ version: 1, registre: {}, bureau: {}, nonTrouve: [long] })?.nonTrouve.map((x) => x.length <= NON_TROUVE_MAX), [true]);
  const html = renderToStaticMarkup(
    createElement(CeQuOnSait, { complet: { dossier: dossierLu({ version: 1, registre: {}, bureau: {}, nonTrouve: ["Taille : pas publiée sur le site du bureau"] })!, le: "2026-12-04T10:00:00Z", coutUsd: 0.3 }, gratuit: null }),
  );
  assert.match(html, /<span class="font-semibold">Taille : <\/span>pas publiée sur le site du bureau/);
});

test("consigne : la Feuille officielle seule comme source officielle du registre ; plus de règle orpheline", () => {
  assert.doesNotMatch(CONSIGNE_COMPLETE, /ou une page publique officielle du registre/);
  assert.match(CONSIGNE_COMPLETE, /n'ouvre aucune autre page du registre \(les extraits cantonaux et Zefix sont des pages vides pour toi\)/);
  assert.doesNotMatch(CONSIGNE_COMPLETE, /^- Ensuite seulement/m);
  assert.match(CONSIGNE_COMPLETE, /Pour les coordonnées, après le site du bureau seulement : les annuaires professionnels/);
});

test("plafond : la phrase dit ce qui reste ce mois, pas le plafond réglé ; à 0, elle ne parle pas de « votre plafond »", () => {
  assert.equal(phrasePlafondComplet({ resteUsd: 1.2, plafondUsd: 5, reserveUsd: 2.484 }), "il reste 1,20 $ ce mois sur un plafond de 5,00 $ : la recherche complète demande jusqu'à 2,49 $.");
  assert.equal(phrasePlafondComplet({ resteUsd: 0, plafondUsd: 0, reserveUsd: 2.484 }), "le plafond du mois est à 0 $ : la recherche complète par l'IA ne part pas tant qu'il n'est pas réglé.");
});

test("plafond réglé mais reste du mois insuffisant : le message dit le reste et le plafond", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 3 });
  b.tables.architectes_recherches = [{ id: "r0", architect_id: "a9", declenchee_par: "bouton", etat: "solde", cout_usd: 1.5, cherche_le: new Date().toISOString() }];
  const r = await chercherToutSurLeBureau(b.client, "a1", deps(rapport()));
  assert.equal(r.refus, "plafond_atteint");
  assert.match(r.iaPasPartie ?? "", /il reste 1,50 \$ ce mois sur un plafond de 3,00 \$ : la recherche complète demande jusqu'à 2,49 \$/);
});

test("chemin gratuit (plafond à 0) : la Feuille officielle est lue quand même ; le dossier gratuit dit ce qui a été essayé", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 0 });
  let lues = 0;
  const d = { ...deps(rapport()), feuilleOfficielle: async () => (lues++, FOSC_ESSAI) };
  const r = await chercherToutSurLeBureau(b.client, "a1", d);
  assert.equal(r.refus, "plafond_a_zero");
  assert.match(r.iaPasPartie ?? "", /le plafond du mois est à 0 \$/);
  assert.equal(lues, 1);
  const gratuit = dossierLu(b.tables.architectes_dossiers?.[0]?.rapport);
  assert.equal(gratuit?.complet, false);
  assert.equal(gratuit?.registre.officiel?.feuille?.capital?.valeur, "CHF 20 000");
  assert.deepEqual(gratuit?.essaye, { registre: "lu", feuille: "lue", publications: 1 });
  // Un second appui refusé, rien de nouveau : pas de second dossier gratuit identique.
  await chercherToutSurLeBureau(b.client, "a1", d);
  assert.equal(b.tables.architectes_dossiers?.length, 1);
});

test("registre sans entrée : « pas d'entrée à ce nom », la Feuille n'est pas demandée", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 0 });
  let lues = 0;
  await chercherToutSurLeBureau(b.client, "a1", { ...deps(rapport()), registre: async () => null, feuilleOfficielle: async () => (lues++, FOSC_ESSAI) });
  assert.equal(lues, 0);
  const g = dossierLu(b.tables.architectes_dossiers?.[0]?.rapport);
  assert.deepEqual(g?.essaye, { registre: "absent", feuille: "pas_lue", publications: 0 });
  const html = renderToStaticMarkup(createElement(CeQuOnSait, { complet: null, gratuit: { dossier: g!, le: "2026-12-04T10:00:00Z", coutUsd: 0 } }));
  assert.match(html, /Registre du commerce : pas d&#x27;entrée à ce nom\./);
  assert.doesNotMatch(html, /Feuille officielle :/);
});

test("une société qui a déjà un site : « Site déjà connu : <domaine> » au lieu de « Aucun site essayé »", async () => {
  const b = fauxClient({ architects: [fiche({ website: SITE })] }, { budgetUsd: 0 });
  await chercherToutSurLeBureau(b.client, "a1", { ...deps(rapport()), lirePage: async () => Promise.reject(new Error("hors ligne")) });
  const g = dossierLu(b.tables.architectes_dossiers?.[0]?.rapport);
  assert.equal(g?.lectureGratuite, "Site déjà connu : zorglub-architectes.ch. Rien de vérifié sur le site.");
});

test("I2 registre : un état par cas (lu, pas d'entrée, plusieurs, pas de réponse, pas cherché) ; la carte le dit tel quel", async () => {
  const { lireLeRegistre } = await import("./dossier");
  // Un nom par cas : le registre garde une petite mémoire des recherches par nom.
  const ligne = (localite: string, n = 1, nom = "Quidam Lu Sàrl") => ({ e: { value: `https://register.ld.admin.ch/zefix/company/${n}` }, nom: { value: nom }, canton: { value: "FR" }, localite: { value: localite }, cp: { value: "1700" }, rue: { value: "Rue de l'Essai 1" }, uid: { value: `CHE12345678${n}` }, forme: { value: "Société à responsabilité limitée" } });
  const lecture = (lignes: unknown[]) => (async () => new Response(JSON.stringify({ results: { bindings: lignes } }), { status: 200, headers: { "content-type": "application/sparql-results+json" } })) as unknown as typeof fetch;
  const f = (name: string) => ({ name, canton: "FR", address: "Rue de l'Essai 1, 1700 Fribourg" });
  assert.equal((await lireLeRegistre(f("Quidam Lu Sàrl"), { fetch: lecture([ligne("Fribourg")]) })).etat, "lu");
  assert.equal((await lireLeRegistre(f("Quidam Absent Sàrl"), { fetch: lecture([]) })).etat, "absent");
  assert.equal((await lireLeRegistre(f("Quidam Double Sàrl"), { fetch: lecture([ligne("Fribourg", 1, "Quidam Double Sàrl"), ligne("Fribourg", 2, "Quidam Double Sàrl")]) })).etat, "plusieurs");
  assert.equal((await lireLeRegistre(f("Quidam Panne Sàrl"), { fetch: (async () => new Response("panne", { status: 503 })) as unknown as typeof fetch })).etat, "muet");
  assert.equal((await lireLeRegistre(f("Quidam Reseau Sàrl"), { fetch: (async () => Promise.reject(new Error("réseau"))) as unknown as typeof fetch })).etat, "muet");
  let appels = 0;
  const jamais = (async () => (appels++, new Response("{}"))) as unknown as typeof fetch;
  assert.equal((await lireLeRegistre({ ...f("Quidam Sans Sàrl"), address: null }, { fetch: jamais })).etat, "sans_localite");
  assert.equal((await lireLeRegistre({ ...f("Quidam Sans Sàrl"), canton: null }, { fetch: jamais })).etat, "sans_canton");
  assert.equal(appels, 0, "rien n'est cherché sans localité");
  // Jusqu'au dossier et à la carte.
  const phrases: Record<string, RegExp> = {
    absent: /Registre du commerce : pas d&#x27;entrée à ce nom\./,
    plusieurs: /Registre du commerce : plusieurs entreprises à ce nom, aucune n&#x27;est choisie\./,
    muet: /Registre du commerce : le registre n&#x27;a pas répondu\./,
    sans_localite: /Registre du commerce : pas cherché, la fiche n&#x27;a pas de localité\./,
    sans_canton: /Registre du commerce : pas cherché, la fiche n&#x27;a pas de canton\./,
  };
  for (const [etat, phrase] of Object.entries(phrases)) {
    const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 0 });
    await chercherToutSurLeBureau(b.client, "a1", { ...deps(rapport()), registre: async () => ({ officiel: null, etat: etat as never }) });
    const g = dossierLu(b.tables.architectes_dossiers?.[0]?.rapport);
    assert.equal(g?.essaye?.registre, etat);
    const html = renderToStaticMarkup(createElement(CeQuOnSait, { complet: null, gratuit: { dossier: g!, le: "2026-12-04T10:00:00Z", coutUsd: 0 } }));
    assert.match(html, phrase, etat);
  }
});

test("I3 carte : la faillite dite telle qu'elle est publiée ; un état inconnu renvoie à la publication", () => {
  const U = "https://amtsblattportal.ch/api/v1/publications/11111111-1111-4111-8111-111111111111/xml";
  const carte = (etat: unknown) => {
    const d = dossierLu({ version: 1, registre: { officiel: { ide: "CHE-123.456.789", raison: "Quidam Bâtisseurs SA", feuille: { faillite: { date: "2026-11-20", url: U, etat } } } }, bureau: {}, complet: false })!;
    return renderToStaticMarkup(createElement(CeQuOnSait, { complet: null, gratuit: { dossier: d, le: "2026-12-04T10:00:00Z", coutUsd: 0 } }));
  };
  assert.match(carte("prononcee"), /En faillite : <\/span><span>depuis le 20 novembre 2026/);
  assert.match(carte("revoquee"), /Faillite révoquée : <\/span><span>le 20 novembre 2026/);
  assert.match(carte("suspendue"), /Faillite : <\/span><span>procédure suspendue faute d&#x27;actif le 20 novembre 2026/);
  assert.match(carte("cloturee"), /Faillite : <\/span><span>procédure clôturée le 20 novembre 2026/);
  // Un ancien dossier sans état : formule prudente, avec le lien.
  const prudent = carte(undefined);
  assert.match(prudent, /Faillite : <\/span><span>une publication du 20 novembre 2026, à lire/);
  assert.doesNotMatch(prudent, /En faillite/);
  assert.ok(prudent.includes(U));
});

test("mineur 2 : bureau vaudois, la ligne de l'extrait vaudois ne fait pas disparaître celle de l'IA sur le registre", async () => {
  const b = fauxClient({ architects: [fiche({ canton: "VD", address: "Chemin de l'Essai 2, 1000 Lausanne" })] }, { budgetUsd: 5 });
  const { d } = depsQuiNote(rapport({ non_trouve: ["Registre du commerce : aucune publication à la Feuille officielle depuis 2018"] }), { localites: new Set(["lausanne"]), feuilleOfficielle: async () => FOSC_ESSAI });
  await chercherToutSurLeBureau(b.client, "a1", d);
  const lu = dossierLu(b.tables.architectes_dossiers?.[0]?.rapport);
  assert.deepEqual(lu?.nonTrouve, [EXTRAIT_VAUDOIS_PAS_OUVERT, "Registre du commerce : aucune publication à la Feuille officielle depuis 2018"]);
});

test("mineur 4 : un dossier gratuit identique n'est pas réécrit, mais sa date suit", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 0 });
  const d = { ...deps(rapport()), feuilleOfficielle: async () => FOSC_ESSAI };
  await chercherToutSurLeBureau(b.client, "a1", d);
  b.tables.architectes_dossiers![0].cherche_le = "2026-11-01T08:00:00.000Z";
  await chercherToutSurLeBureau(b.client, "a1", d);
  assert.equal(b.tables.architectes_dossiers?.length, 1);
  assert.ok(String(b.tables.architectes_dossiers![0].cherche_le) > "2026-12-01", "la date est celle de la relecture");
});

test("mineur 6 : plafond à 0, le message de retour parle du plafond (le bouton montre alors « Régler le plafond »)", async () => {
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 0 });
  const r = await chercherToutSurLeBureau(b.client, "a1", deps(rapport()));
  const phrase = phraseRechercheUneFiche(r);
  assert.match(phrase, /le plafond du mois est à 0 \$ : la recherche complète par l'IA ne part pas tant qu'il n'est pas réglé/);
  assert.doesNotMatch(phrase, /jusqu'à 2,48 \$/);
  assert.match(phrase, /plafond/i, "le lien « Régler le plafond » du bouton s'affiche sur ce mot");
});

test("« Pas trouvé » : le sujet en gras (avant « : », moins de 60 caractères, sans adresse ; « / » et parenthèses permis)", () => {
  const d = dossierLu({
    version: 1,
    registre: {},
    bureau: {},
    nonTrouve: ["Taille du bureau : non publiée.", `${"x".repeat(65)} : trop long pour un sujet`, "https://www.zorglub.ch : rien", "Réalisations/projets (y compris dans le canton de NE) : aucune page"],
  })!;
  const html = renderToStaticMarkup(createElement(CeQuOnSait, { complet: { dossier: d, le: "2026-12-04T10:00:00Z", coutUsd: 0.3 }, gratuit: null }));
  assert.match(html, /<span class="font-semibold">Taille du bureau : <\/span>non publiée\./);
  assert.doesNotMatch(html, /font-semibold">x{65}/);
  assert.doesNotMatch(html, /font-semibold">https/);
  assert.match(html, /<li[^>]*>https:\/\/www\.zorglub\.ch : rien<\/li>/);
  assert.match(html, /<span class="font-semibold">Réalisations\/projets \(y compris dans le canton de NE\) : <\/span>aucune page/);
});

test("B1 point 2 : sans personne validée, « Associés et parts » est la phrase fixe du code, selon la Feuille officielle", async () => {
  const sansPersonnes = rapport({ registre: { ...rapport().registre, personnes: [] }, non_trouve: ["Associés et parts : Exemplo Jean, de Bulle, à Pully, sans parts"] });
  for (const [fosc, phrase] of [
    [FOSC_ESSAI, "Associés et parts : pas trouvés dans les publications lues."],
    [{ ...FOSC_ESSAI, etat: "aucune", capital: null, inscription: null, publications: [] }, "Associés et parts : aucune publication à la Feuille officielle depuis 2018."],
    [{ ...FOSC_ESSAI, etat: "muette", capital: null, inscription: null, publications: [] }, "Associés et parts : la Feuille officielle n'a pas répondu."],
  ] as [LectureFosc, string][]) {
    const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 5 });
    await chercherToutSurLeBureau(b.client, "a1", depsQuiNote(sansPersonnes, { feuilleOfficielle: async () => fosc }).d);
    const lu = dossierLu(b.tables.architectes_dossiers?.[0]?.rapport);
    assert.ok(lu?.nonTrouve.includes(phrase), phrase);
    assert.ok(!JSON.stringify(b.tables.architectes_dossiers?.[0]?.rapport).includes("Exemplo"));
  }
});

test("arrondi : la réserve affichée est arrondie au centime supérieur (2,484 $ → 2,49 $), le reste au centime inférieur", () => {
  assert.equal(reserveAffichee(coutAuPireComplet("claude-sonnet-5-5")), 2.49);
  assert.equal(reserveAffichee(2.48), 2.48);
  assert.equal(phrasePlafondComplet({ resteUsd: 2.481, plafondUsd: 5, reserveUsd: 2.484 }), "il reste 2,48 $ ce mois sur un plafond de 5,00 $ : la recherche complète demande jusqu'à 2,49 $.");
});
