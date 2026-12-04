import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fauxClient } from "@/test/faux-client-architectes";
import type { Rapport } from "./coordonnees";
import { appliquerRapportSession, cibleAcceptee, fichesDejaTraitees, lireLigne, proposerDepuisLeRapport, validerRapport, type LigneSession } from "./session";

// Les rapports rendus par la session de travail : validés strictement, puis les MÊMES vérifications que la recherche payante,
// à 0 $, hors plafond. Aucun appel réel : la base est en mémoire (src/test/faux-client-architectes.ts), les pages sont
// remplacées. Fiches, adresses et numéros inventés (adresses en .invalid, pages atelier-essai.ch, numéros d'essai).

type Ligne = Record<string, unknown>;

const ID = "00000000-0000-4000-8000-000000000001";
const fiche = (plus: Ligne = {}): Ligne => ({
  id: ID,
  name: "Atelier Essai SA",
  nature: "bureau",
  bureau_id: null,
  address: "Rue de l'Essai 1, 1700 Fribourg",
  canton: "FR",
  email: null,
  phone: null,
  website: null,
  website_provenance: null,
  email_checked_at: null,
  email_search_failed_at: null,
  ne_plus_contacter: false,
  ...plus,
});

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
  note: "Lu sur la page Contact du bureau.",
  ...plus,
});
const ligneDe = (r: Rapport, plus: Partial<LigneSession> = {}): LigneSession => ({ ficheId: ID, rapport: r, recherchesWeb: 2, pagesOuvertes: 3, ...plus });

const PAGE = `<html><body><h1>Atelier Essai SA</h1><p>Rue de l'Essai 1, 1700 Fribourg</p><p>Contact : <a href="mailto:info@essai.invalid">info@essai.invalid</a></p>
<p>Tél. <a href="tel:+41260001234">026 000 12 34</a></p></body></html>`;
const LOCALITES: ReadonlySet<string> = new Set(["fribourg", "lausanne", "bulle"]);

function pages() {
  const lues: string[] = [];
  return {
    lues,
    deps: {
      attendre: async () => undefined,
      localites: LOCALITES,
      lirePage: async (url: string) => {
        lues.push(url);
        if (url.startsWith(`${SITE}/`)) return PAGE;
        throw new Error("page introuvable");
      },
    },
  };
}

// ——— La validation stricte ———

test("rapport : exactement les onze champs, avec leurs types et valeurs permises ; sinon refusé sans recopier la valeur", () => {
  assert.ok("rapport" in validerRapport(rapport()));
  const { note: _note, ...sansNote } = rapport();
  void _note;
  assert.match((validerRapport(sansNote) as { erreur: string }).erreur, /champs manquants : note/);
  assert.match((validerRapport({ ...rapport(), autre: 1 }) as { erreur: string }).erreur, /champs inconnus : autre/);
  assert.match((validerRapport({ ...rapport(), email: 12 }) as { erreur: string }).erreur, /email : une chaîne ou null/);
  assert.match((validerRapport({ ...rapport(), email_confidence: "certaine" }) as { erreur: string }).erreur, /email_confidence/);
  assert.match((validerRapport({ ...rapport(), email_confidence: null }) as { erreur: string }).erreur, /email_confidence/);
  assert.match((validerRapport({ ...rapport(), telephone_source_type: "blog" }) as { erreur: string }).erreur, /telephone_source_type/);
  assert.match((validerRapport({ ...rapport(), coordonnees_privees: "non" }) as { erreur: string }).erreur, /coordonnees_privees/);
  assert.match((validerRapport({ ...rapport(), telephone: "0".repeat(41) }) as { erreur: string }).erreur, /40 caractères/);
  assert.match((validerRapport({ ...rapport(), website: `${SITE}/${"a".repeat(300)}` }) as { erreur: string }).erreur, /300 caractères/);
  assert.match((validerRapport({ ...rapport(), email_source_url: `${SITE}/\u0000` }) as { erreur: string }).erreur, /contrôle/);
  assert.match((validerRapport({ ...rapport(), note: "x".repeat(2001) }) as { erreur: string }).erreur, /2000/);
  assert.ok("rapport" in validerRapport({ ...rapport(), note: "deux lignes\nde note" }), "la note garde ses retours à la ligne");
  assert.ok("erreur" in validerRapport(null));
  assert.ok("erreur" in validerRapport([rapport()]));
  // Le défaut ne recopie jamais la valeur reçue.
  assert.doesNotMatch((validerRapport({ ...rapport(), email: 42, note: "secret@essai.invalid" }) as { erreur: string }).erreur, /secret/);
});

test("ligne : fiche_id, rapport, recherches_web, pages_ouvertes, ni plus ni moins ; illisible : dit", () => {
  const bonne = JSON.stringify({ fiche_id: ID.toUpperCase(), rapport: rapport(), recherches_web: 2, pages_ouvertes: 3 });
  const l = lireLigne(bonne);
  assert.ok("ligne" in l && l.ligne.ficheId === ID && l.ligne.recherchesWeb === 2);
  assert.match((lireLigne("{pas du json") as { erreur: string }).erreur, /illisible/);
  assert.match((lireLigne("[1]") as { erreur: string }).erreur, /pas un objet/);
  assert.match((lireLigne(JSON.stringify({ fiche_id: "abc", rapport: rapport(), recherches_web: 0, pages_ouvertes: 0 })) as { erreur: string }).erreur, /uuid/);
  const sansRecherches = lireLigne(JSON.stringify({ fiche_id: ID, rapport: rapport(), recherches_web: -1, pages_ouvertes: 0 }));
  assert.ok("erreur" in sansRecherches && sansRecherches.ficheId === ID, "l'identifiant est rendu pour le tableau");
  assert.ok("erreur" in lireLigne(JSON.stringify({ fiche_id: ID, rapport: rapport(), recherches_web: 1.5, pages_ouvertes: 0 })));
  assert.match((lireLigne(JSON.stringify({ fiche_id: ID, rapport: rapport(), recherches_web: 0, pages_ouvertes: 0, cout: 1 })) as { erreur: string }).erreur, /inconnus/);
  // Le fichier rassemblé (TOUT.jsonl) : sans recherches_web ni pages_ouvertes, accepté avec 0 ; sans rapport, refusé.
  const rassemblee = lireLigne(JSON.stringify({ fiche_id: ID, rapport: rapport() }));
  assert.ok("ligne" in rassemblee && rassemblee.ligne.recherchesWeb === 0 && rassemblee.ligne.pagesOuvertes === 0);
  assert.match((lireLigne(JSON.stringify({ fiche_id: ID })) as { erreur: string }).erreur, /rapport manquant/);
  assert.match((lireLigne(JSON.stringify({ fiche_id: ID, rapport: { ...rapport(), email: [] }, recherches_web: 0, pages_ouvertes: 0 })) as { erreur: string }).erreur, /^rapport : email/);
});

// ——— Les mêmes vérifications, à 0 $ ———

test("trouvé : écrit comme une recherche payante (date, page source, confiance, site vérifié) ; registre « session » à 0 $, hors plafond", async () => {
  // Plafond à 0 : une recherche payante ne partirait pas ; la session, si.
  const b = fauxClient({ architects: [fiche()] }, { budgetUsd: 0 });
  const p = pages();
  const r = await appliquerRapportSession(b.client, ligneDe(rapport()), { deps: p.deps });
  assert.equal(r.resultat, "trouve");
  assert.deepEqual(r.ecrit, { site: true, email: true, telephone: true });
  assert.equal(r.email?.etat, "gardee");
  assert.equal(r.site, "verifie");
  const a = b.tables.architects[0];
  assert.equal(a.email, "info@essai.invalid");
  assert.equal(a.email_confidence, "haute");
  assert.equal(a.email_source_url, `${SITE}/contact`);
  assert.equal(a.phone, "026 000 12 34");
  assert.equal(a.website, `${SITE}/`);
  assert.equal(a.website_provenance, "verifie");
  assert.ok(a.email_checked_at, "la fiche est marquée cherchée : le matin ne la refait pas avant 90 jours");
  const l = b.tables.architectes_recherches[0];
  assert.equal(l.declenchee_par, "session");
  assert.equal(l.etat, "solde");
  assert.equal(l.cout_usd, 0);
  assert.equal(l.jetons_entree, 0);
  assert.equal(l.recherches_web, 2);
  assert.equal(l.modele, "session de travail");
  assert.equal(l.resultat, "trouve");
  assert.deepEqual(l.demande, ["email", "telephone", "site"]);
});

test("à blanc : les pages sont lues, le même verdict, mais rien n'est réservé ni écrit", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const p = pages();
  const r = await appliquerRapportSession(b.client, ligneDe(rapport()), { aBlanc: true, deps: p.deps });
  assert.equal(r.resultat, "trouve");
  assert.equal(r.email?.etat, "gardee");
  assert.equal(r.telephone?.etat, "gardee");
  assert.ok(p.lues.length > 0, "les pages sont lues");
  assert.deepEqual(r.ecrit, { site: false, email: false, telephone: false });
  assert.equal(b.tables.architects[0].email, null);
  assert.equal(b.tables.architects[0].email_checked_at, null);
  assert.equal(b.tables.architectes_recherches.length, 0);
});

test("rien du rapport n'est cru : absente de la page, source interdite, « faible », « autre », privée hors bureau : refusées avec leur motif", async () => {
  const cas: [Partial<Rapport>, Ligne, string, string][] = [
    [{ email: "autre@essai.invalid" }, {}, "email", "absente"],
    [{ telephone_source_url: "https://www.local.ch/fr/d/fribourg/x" }, {}, "telephone", "site_interdit"],
    [{ email_confidence: "faible" }, {}, "email", "confiance_faible"],
    [{ telephone_source_type: "autre" }, {}, "telephone", "type_autre"],
    [{ coordonnees_privees: true }, { nature: "personne", name: "Prénom Essai" }, "email", "privee"],
    [{ email: null }, {}, "email", "modele_rien_rendu"],
    [{ telephone: "12" }, {}, "telephone", "invalide"],
  ];
  for (const [plus, f, sorte, motif] of cas) {
    const b = fauxClient({ architects: [fiche(f)] });
    const r = await appliquerRapportSession(b.client, ligneDe(rapport(plus)), { deps: pages().deps });
    const v = sorte === "email" ? r.email : r.telephone;
    assert.equal(v?.etat, "refusee", `${motif} : refusée`);
    assert.equal(v && "motif" in v ? v.motif : null, motif);
    assert.ok((b.tables.architectes_recherches[0].motifs as string[]).includes(`${sorte}:${motif}`), `${motif} : au registre`);
    assert.equal(b.tables.architects[0][sorte === "email" ? "email" : "phone"], null);
  }
});

test("seulement ce qui manque ; refus gardés : « ne plus contacter », déjà en cours, recherche récente (sauf force)", async () => {
  const connue = fauxClient({ architects: [fiche({ email: "patron@saisi.invalid" })] });
  const r = await appliquerRapportSession(connue.client, ligneDe(rapport()), { deps: pages().deps });
  assert.equal(r.email?.etat, "deja_connue");
  assert.equal(connue.tables.architects[0].email, "patron@saisi.invalid");
  assert.deepEqual(connue.tables.architectes_recherches[0].demande, ["telephone", "site"]);

  const marquee = fauxClient({ architects: [fiche({ ne_plus_contacter: true })] });
  assert.match((await appliquerRapportSession(marquee.client, ligneDe(rapport()), { deps: pages().deps })).skipped ?? "", /ne plus contacter/i);
  assert.equal(marquee.tables.architectes_recherches.length, 0);

  const enCours = fauxClient({ architects: [fiche()] });
  enCours.tables.architectes_recherches.push({ id: "x", architect_id: ID, declenchee_par: "matin", etat: "en_cours", cout_usd: 0.75 });
  const rc = await appliquerRapportSession(enCours.client, ligneDe(rapport()), { deps: pages().deps });
  assert.equal(rc.refus, "deja_en_cours");
  assert.equal(enCours.tables.architects[0].email, null);

  const recente = fauxClient({ architects: [fiche({ email_checked_at: new Date().toISOString() })] });
  assert.match((await appliquerRapportSession(recente.client, ligneDe(rapport()), { deps: pages().deps })).skipped ?? "", /moins de 90 jours/);
  assert.equal((await appliquerRapportSession(recente.client, ligneDe(rapport()), { force: true, deps: pages().deps })).resultat, "trouve");
});

test("une erreur pendant l'écriture : soldée « echec » à 0 $ ; une ligne « session » ne peut pas recevoir de coût", async () => {
  const b = fauxClient({ architects: [fiche()] });
  b.refuser = (table, v) => (table === "architects" && "email_checked_at" in v ? { code: "XX000", message: "base occupée" } : null);
  const r = await appliquerRapportSession(b.client, ligneDe(rapport()), { deps: pages().deps });
  assert.equal(r.resultat, "echec");
  const l = b.tables.architectes_recherches[0];
  assert.equal(l.etat, "solde");
  assert.equal(l.resultat, "echec");
  assert.equal(l.cout_usd, 0);
  assert.ok((l.motifs as string[]).includes("service:echec"));
  // Le faux client tient la règle de la base : un coût sur une ligne « session » est refusé.
  b.tables.architectes_recherches.push({ id: "s2", architect_id: ID, declenchee_par: "session", etat: "en_cours", cout_usd: 0 });
  const { error } = await (b.client as unknown as { rpc: (n: string, a: Record<string, unknown>) => Promise<{ error: { code: string } | null }> }).rpc("coordonnees_solder", {
    p_recherche: "s2",
    p_resultat: "rien",
    p_cout_usd: 0.1,
  });
  assert.equal(error?.code, "22023");
});

test("la reprise : déjà faite = une ligne « session » soldée qui n'est pas un échec ; en cours, soldée d'office ou en échec : reprise", async () => {
  const b = fauxClient({ architects: [fiche()] });
  b.tables.architectes_recherches.push(
    { id: "s1", architect_id: ID, declenchee_par: "session", etat: "solde", resultat: "rien" },
    { id: "m1", architect_id: "matin", declenchee_par: "matin", etat: "solde", resultat: "trouve" },
    { id: "s2", architect_id: "en-cours", declenchee_par: "session", etat: "en_cours", resultat: null },
    { id: "s3", architect_id: "echec", declenchee_par: "session", etat: "solde", resultat: "echec" },
    { id: "s4", architect_id: "partiel", declenchee_par: "session", etat: "solde", resultat: "partiel" },
  );
  assert.deepEqual([...(await fichesDejaTraitees(b.client, [ID, "matin", "en-cours", "echec", "partiel"]))].sort(), [ID, "partiel"].sort());
});

// ——— Le chemin « session » reste à part ———

function fichiers(dossier: string): string[] {
  return readdirSync(dossier).flatMap((n) => {
    const p = join(dossier, n);
    return statSync(p).isDirectory() ? fichiers(p) : /\.(ts|tsx|mts)$/.test(n) ? [p] : [];
  });
}

test("seul le script de la session utilise ce chemin : l'application en ligne ne peut pas réserver une recherche « session »", () => {
  const racine = process.cwd();
  const tous = [...fichiers(join(racine, "src")), ...fichiers(join(racine, "netlify")), ...fichiers(join(racine, "scripts"))];
  const utilisateurs = tous
    // Hors essais (ils n'entrent pas dans l'application), types générés et faux client des essais.
    .filter((p) => !p.includes(".test.") && !p.endsWith("database.types.ts") && !p.endsWith("faux-client-architectes.ts"))
    .filter((p) => {
      const t = readFileSync(p, "utf8");
      return /coordonnees_reserver_session|architects\/session["']|\.\/session["']/.test(t) && !p.endsWith(join("architects", "session.ts"));
    })
    .map((p) => p.slice(racine.length + 1));
  assert.deepEqual(utilisateurs, ["scripts/coordonnees-session.ts"]);
  // Le module de la session n'appelle jamais le service d'IA.
  const sansCommentaires = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const session = sansCommentaires(readFileSync(join(racine, "src/architects/session.ts"), "utf8"));
  assert.doesNotMatch(session, /demanderAuService|@anthropic-ai|chercherCoordonnees\(/);
  // La recherche payante ne réserve jamais par la fonction « session ».
  assert.doesNotMatch(readFileSync(join(racine, "src/architects/coordonnees.ts"), "utf8"), /coordonnees_reserver_session/);
});

test("la cible : la base locale sans option ; toute autre seulement si --attendu donne son hôte entier", () => {
  assert.equal(cibleAcceptee("http://127.0.0.1:54321", null), null);
  assert.equal(cibleAcceptee("http://localhost:54321/", null), null);
  assert.match(cibleAcceptee("https://exemple-projet.supabase.co", null) ?? "", /--attendu/);
  assert.equal(cibleAcceptee("https://exemple-projet.supabase.co", "exemple-projet.supabase.co"), null);
  assert.equal(cibleAcceptee("https://exemple-projet.supabase.co", "https://exemple-projet.supabase.co"), null);
  assert.equal(cibleAcceptee("https://exemple-projet.supabase.co/", "HTTPS://Exemple-Projet.supabase.co/"), null);
  // Un début d'adresse ne suffit plus.
  for (const a of ["https://", "https", "https://exemple-projet.", "exemple-projet", "supabase.co", ""])
    assert.notEqual(cibleAcceptee("https://exemple-projet.supabase.co", a), null, `« ${a} » ne suffit pas`);
  assert.notEqual(cibleAcceptee("https://autre-projet.supabase.co", "exemple-projet.supabase.co"), null);
  assert.notEqual(cibleAcceptee("https://exemple-projet.supabase.co.piege.example", "exemple-projet.supabase.co"), null);
  assert.notEqual(cibleAcceptee("http://127.0.0.1:54321", "exemple-projet.supabase.co"), null);
});

// ——— --propositions (v4.13) ———

test("--propositions : rien n'est écrit sur la fiche ni au registre ; repassé, rien de plus ; une personne n'a que des pages de bureau ou d'annuaire", async () => {
  const autre = `<html><body><h1>Un autre nom</h1><p>info@essai.invalid</p><p>026 000 12 34</p></body></html>`;
  const lecteur = { ...pages().deps, lirePage: async (url: string) => (url === "https://annuaire.example.org/x" ? autre : Promise.reject(new Error("introuvable"))) };
  const annuaire = { email_source_url: "https://annuaire.example.org/x", telephone_source_url: "https://annuaire.example.org/x", email_source_type: "annuaire_professionnel" as const, telephone_source_type: "annuaire_professionnel" as const, email_confidence: "moyenne" as const, telephone_confidence: "moyenne" as const, website: null };
  const b = fauxClient({ architects: [fiche()] });
  const r = await proposerDepuisLeRapport(b.client, ligneDe(rapport(annuaire)), { deps: lecteur });
  assert.equal(r.creees, 2);
  assert.equal(b.tables.architects[0].email, null);
  assert.equal(b.tables.architects[0].email_checked_at, null);
  assert.equal(b.tables.architectes_recherches.length, 0);
  assert.equal((await proposerDepuisLeRapport(b.client, ligneDe(rapport(annuaire)), { deps: lecteur })).creees, 0, "repassé : rien de plus");
  // Une personne : une page « autre » ou un doute de la recherche ne se proposent jamais.
  const p = fauxClient({ architects: [fiche({ nature: "personne", name: "Essai Personne" })] });
  const rp = await proposerDepuisLeRapport(p.client, ligneDe(rapport({ ...annuaire, email_source_type: "autre", telephone_confidence: "faible" })), { deps: lecteur });
  assert.deepEqual(rp.propositions, []);
  assert.equal((p.tables.architectes_propositions ?? []).length, 0);
});
