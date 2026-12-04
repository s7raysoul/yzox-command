import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fauxClient } from "@/test/faux-client-architectes";
import { CeQuOnSait } from "@/app/(app)/(plein-ecran)/architectes/[id]/ce-qu-on-sait";
import { EchecPaye, RechercheEchouee, coutAuPire, type Consommation } from "./coordonnees";
import { PORTEE_COMPLETE, chercherToutSurLeBureau, coutAuPireComplet, dossierLu, dossierVide, nomSansLieux, validerDossier, type DependancesCompletes, type Dossier } from "./dossier";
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

test("coût : la recherche complète réserve 1,64 $ au pire, relecture du premier appel comprise ; 3 au pire avec un plafond de 5 $", () => {
  assert.deepEqual([PORTEE_COMPLETE.tours, PORTEE_COMPLETE.recherches, PORTEE_COMPLETE.pages, PORTEE_COMPLETE.contenuPage, PORTEE_COMPLETE.sortie], [3, 4, 4, 6_000, 8_000]);
  // Premier appel : 9 étapes, contextes 10k, 20k, 30k, 40k, 50k, 56k, 62k, 68k, 74k (410 000) + la sortie relue (32 000).
  assert.equal(PORTEE_COMPLETE.entreePremier, 442_000);
  assert.equal(PORTEE_COMPLETE.entree, 120_000);
  assert.equal(Math.round(coutAuPireComplet("claude-sonnet-5-5") * 1e6) / 1e6, 1.644);
  assert.equal(Math.floor(5 / coutAuPireComplet("claude-sonnet-5-5")), 3);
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
  assert.match(r.iaPasPartie ?? "", /1,64 \$/);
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
  assert.equal(p({ nom: "Paul Y, né le 1.1.1960, Chemin des Roses 3, 1009 Pully, 079 000 12 34", fonction: "gérant", parts: null, signature: null }), null);
  assert.equal(p({ nom: "Paul Y", fonction: "gérant", parts: null, signature: "écrire à paul@exemple.invalid" }), null);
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
