import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { ouvrirBaseSimulee, URL_SIMULEE, type BaseSimulee } from "@/test/base-simulee";
import { espaceDeLHote, type EspaceDeLHote } from "@/lib/hotes";
import { ACCEPT_LINK_INVALID, acceptQuote, acceptView, adresseDuDevis, hashAcceptToken, sentPdf } from "./accept";
import { adresseDeLApplication, adresseDesLiensSansDomaine, debutDesLiensClient, devisPermisIci, entrepriseDuDomaine } from "./adresse-des-devis";

// Page du client et liens du devis selon l'hôte, avec une base simulée en mémoire (src/test/base-simulee.ts) : rien ne sort
// de la machine, rien n'est écrit nulle part.

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const JETON_A = "A".repeat(43);
const JETON_B = "B".repeat(43);
const APP = "https://app.exemple.ch";
const env = { APP_URL: APP };
const application = espaceDeLHote("app.exemple.ch", env);
const hoteA = espaceDeLHote("devis.entreprise-a.ch", env);
const hoteB = espaceDeLHote("devis.entreprise-b.ch", env);
const inconnu = espaceDeLHote("devis.autre.ch", env);

function entreprise(nom: string) {
  return {
    name: nom, legal_name: null, logo_path: null, cfc_codes: [], phone: null, email: null, website: null, address: null, signatory_name: null,
    signatory_role: null, contact_name: null, presentation: null, reference_projects: null, certifications: null, insurance_rc: null,
    founded_year: null, employees_count: null, uid_number: null, quote_payment_terms: null, signature: null, mark_letters: null, brand_color: null,
  };
}

function devis(id: string, companyId: string, jeton: string, nom: string) {
  return {
    id, company_id: companyId, status: "done", number: `N-${id}`, title: "Travaux", version: 1, sent_at: "2026-11-01T08:00:00Z", sent_version: 1,
    sent_channel: "lien", positions: [], total: 0, outcome: null, outcome_amount: null, replied_at: null, quoted_at: null, accept_until: "2099-12-31",
    accepted_at: null, accepted_name: null, accepted_version: null, accepted_title: null, accepted_net: null, accepted_gross: null, client_name: null,
    client_address: null, sent_to: null, project_id: null, site_lat: null, site_lon: null, site_label: null, show_site: false, projects: null,
    accept_token_hash: hashAcceptToken(jeton), companies: entreprise(nom),
  };
}

let base: BaseSimulee;
let ecritures: string[];

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = URL_SIMULEE;
  process.env.SUPABASE_SECRET_KEY = "cle-simulee";
  process.env.APP_URL = APP;
  delete process.env.APP_HOSTS;
  delete process.env.LIENS_CLIENTS_URL;
  delete process.env.SITE_NAME;
  base = ouvrirBaseSimulee({
    quotes: [devis("qa", A, JETON_A, "Entreprise A"), devis("qb", B, JETON_B, "Entreprise B")],
    companies: [
      { id: A, quote_domain: "devis.entreprise-a.ch", quote_domain_verified_at: "2026-11-16T10:00:00Z" },
      { id: B, quote_domain: "devis.entreprise-b.ch", quote_domain_verified_at: null },
    ],
  });
  ecritures = base.ecritures;
});

afterEach(() => base.fermer());

test("page du client : sur l'adresse de l'application, tout jeton s'ouvre (les liens déjà envoyés marchent)", async () => {
  for (const [jeton, nom] of [[JETON_A, "Entreprise A"], [JETON_B, "Entreprise B"]]) {
    const vue = await acceptView(jeton, application);
    assert.equal(vue.state, "open");
    assert.equal(vue.company?.name, nom);
  }
});

test("page du client : sur l'adresse vérifiée d'une entreprise, seuls ses devis s'ouvrent ; sinon la page neutre sans entreprise", async () => {
  const sienne = await acceptView(JETON_A, hoteA);
  assert.equal(sienne.state, "open");
  assert.equal(sienne.company?.name, "Entreprise A");
  assert.deepEqual(await acceptView(JETON_B, hoteA), { state: "invalid", company: null, number: null });
  // Domaine saisi mais pas vérifié (entreprise B) : rien ne s'y ouvre, pas même ses propres devis.
  assert.deepEqual(await acceptView(JETON_B, hoteB), { state: "invalid", company: null, number: null });
  // Hôte inconnu qui pointerait sur le site : aucun devis.
  for (const jeton of [JETON_A, JETON_B]) assert.deepEqual(await acceptView(jeton, inconnu), { state: "invalid", company: null, number: null });
});

test("lien remplacé (renvoi depuis) : l'entreprise n'apparaît sur un hôte client que si c'est le sien", async () => {
  const ancien = "C".repeat(43);
  base.tables.quote_sent_tokens = [{ quote_id: "qa", accept_token_hash: hashAcceptToken(ancien) }];
  assert.equal((await acceptView(ancien, application)).company?.name, "Entreprise A");
  assert.equal((await acceptView(ancien, hoteA)).company?.name, "Entreprise A");
  assert.deepEqual(await acceptView(ancien, inconnu), { state: "invalid", company: null, number: null });
});

test("PDF et signature : refusés pour le devis d'une autre entreprise sur un hôte client, rien n'est écrit", async () => {
  base.tables.quote_sent_pdfs = [{ quote_id: "qb", accept_token_hash: hashAcceptToken(JETON_B), file_name: "devis.pdf", pdf: "\\x25504446" }];
  assert.equal(await sentPdf(JETON_B, hoteA), null);
  assert.equal((await sentPdf(JETON_B, application))?.fileName, "devis.pdf");
  const signe = await acceptQuote(JETON_B, { name: "Client Essai", agreed: true, signature: "", options: "[]", ip: null, userAgent: null }, hoteA);
  assert.deepEqual(signe, { error: ACCEPT_LINK_INVALID });
  assert.deepEqual(ecritures, []);
});

test("contrôle de l'hôte : application toujours, domaine vérifié pour son entreprise seulement, colonnes absentes : page neutre", async () => {
  assert.equal(await devisPermisIci(B, application), true);
  assert.equal(await devisPermisIci(A, hoteA), true);
  assert.equal(await devisPermisIci(B, hoteA), false);
  assert.equal(await entrepriseDuDomaine("devis.entreprise-b.ch"), null);
  // Forme fausse : aucune lecture.
  assert.equal(await entrepriseDuDomaine("DEVIS.entreprise-a.ch"), null);
  base.absentes = ["quote_domain"];
  assert.equal(await devisPermisIci(A, hoteA), false);
  // Sur l'adresse de l'application, la page ne lit pas ces colonnes : elle marche avant la migration.
  assert.equal((await acceptView(JETON_A, application)).state, "open");
});

test("adresse du lien : domaine vérifié, sinon l'adresse de l'application (domaine en attente, aucun, colonnes absentes)", async () => {
  assert.equal(await adresseDuDevis(A, JETON_A), `https://devis.entreprise-a.ch/devis/accepter/${JETON_A}`);
  assert.equal(await adresseDuDevis(B, JETON_B), `${APP}/devis/accepter/${JETON_B}`);
  base.tables.companies.push({ id: "c", quote_domain: null, quote_domain_verified_at: null });
  assert.equal(await debutDesLiensClient("c"), APP);
  assert.equal(await debutDesLiensClient("inconnue"), APP);
  base.absentes = ["quote_domain"];
  assert.equal(await adresseDuDevis(A, JETON_A), `${APP}/devis/accepter/${JETON_A}`);
});

test("LIENS_CLIENTS_URL : les liens d'une entreprise sans domaine partent avec l'adresse neutre, ceux de l'équipe restent sur l'application", async () => {
  const NEUTRE = "https://mon-site.netlify.app";
  process.env.APP_HOSTS = "mon-site.netlify.app";
  process.env.LIENS_CLIENTS_URL = `${NEUTRE}/`;
  // Domaine vérifié : il passe toujours d'abord.
  assert.equal(await adresseDuDevis(A, JETON_A), `https://devis.entreprise-a.ch/devis/accepter/${JETON_A}`);
  // Domaine en attente, aucun domaine, entreprise inconnue, colonnes absentes : l'adresse neutre.
  assert.equal(await adresseDuDevis(B, JETON_B), `${NEUTRE}/devis/accepter/${JETON_B}`);
  assert.equal(await debutDesLiensClient("inconnue"), NEUTRE);
  base.absentes = ["quote_domain"];
  assert.equal(await adresseDuDevis(A, JETON_A), `${NEUTRE}/devis/accepter/${JETON_A}`);
  base.absentes = [];
  // Le lien s'ouvre bien sur cette adresse : c'est une adresse de l'application.
  assert.equal((await acceptView(JETON_B, espaceDeLHote("mon-site.netlify.app", { APP_URL: APP, APP_HOSTS: "mon-site.netlify.app" }))).state, "open");
  // Les liens pour l'équipe ne changent pas.
  assert.equal(await adresseDeLApplication(), APP);
});

test("LIENS_CLIENTS_URL refusée (pas une adresse de l'application, pas en https) : les liens partent avec l'adresse de l'application, et le journal le dit", async () => {
  const erreurs: string[] = [];
  const avant = console.error;
  console.error = (...args: unknown[]) => void erreurs.push(args.join(" "));
  try {
    for (const refusee of ["https://mon-site.netlify.app", "http://app.exemple.ch", "devis.entreprise-a.ch"]) {
      process.env.LIENS_CLIENTS_URL = refusee;
      assert.equal(await adresseDesLiensSansDomaine(), APP, refusee);
      assert.equal(await adresseDuDevis(B, JETON_B), `${APP}/devis/accepter/${JETON_B}`, refusee);
    }
  } finally {
    console.error = avant;
  }
  assert.equal(erreurs.length, 6);
  assert.ok(erreurs.every((e) => /LIENS_CLIENTS_URL n'est pas retenue/.test(e) && e.endsWith(APP)));
  // Vide : comme si elle n'était pas réglée, sans rien au journal.
  process.env.LIENS_CLIENTS_URL = "  ";
  assert.equal(await adresseDesLiensSansDomaine(), APP);
});

test("l'équipe ouvre l'application par une adresse à son nom : sans LIENS_CLIENTS_URL, le lien d'un client reste sur le site chez l'hébergeur", async () => {
  process.env.APP_URL = "https://www.erigo.ch";
  process.env.SITE_NAME = "mon-site";
  try {
    // Variable oubliée, puis écrite au nom de l'application : jamais « erigo » dans le lien du client.
    assert.equal(await adresseDuDevis(B, JETON_B), `https://mon-site.netlify.app/devis/accepter/${JETON_B}`);
    const avant = console.error;
    console.error = () => {};
    try {
      process.env.LIENS_CLIENTS_URL = "https://www.erigo.ch";
      assert.equal(await adresseDuDevis(B, JETON_B), `https://mon-site.netlify.app/devis/accepter/${JETON_B}`);
    } finally {
      console.error = avant;
    }
    // Le domaine vérifié d'une entreprise passe toujours d'abord ; les liens de l'équipe sont sur l'application.
    assert.equal(await adresseDuDevis(A, JETON_A), `https://devis.entreprise-a.ch/devis/accepter/${JETON_A}`);
    assert.equal(await adresseDeLApplication(), "https://www.erigo.ch");
  } finally {
    delete process.env.SITE_NAME;
  }
});

test("sans APP_URL : tout hôte est l'application, comme avant", () => {
  const espace: EspaceDeLHote = espaceDeLHote("devis.entreprise-a.ch", {});
  assert.deepEqual(espace, { type: "application" });
});

test("G1 : un ancien domaine vérifié de l'entreprise ouvre encore ses devis ; jamais ceux d'une autre", async () => {
  // A a changé de domaine : devis.ancien-a.ch était vérifié, la base l'a gardé parmi ses anciens domaines.
  base.tables.company_quote_domains_anciens = [{ domaine: "devis.ancien-a.ch", company_id: A, verifie_le: "2026-10-01T10:00:00Z", retire_le: "2026-11-16T09:00:00Z" }];
  const ancien = espaceDeLHote("devis.ancien-a.ch", env);
  assert.equal((await acceptView(JETON_A, ancien)).state, "open");
  assert.deepEqual(await acceptView(JETON_B, ancien), { state: "invalid", company: null, number: null });
  // A a retiré son domaine (plus aucun domaine courant) : l'ancien vaut encore.
  base.tables.companies[0].quote_domain = null;
  base.tables.companies[0].quote_domain_verified_at = null;
  base.tables.company_quote_domains_anciens.push({ domaine: "devis.entreprise-a.ch", company_id: A, verifie_le: "2026-11-16T10:00:00Z", retire_le: "2026-11-16T11:00:00Z" });
  assert.equal((await acceptView(JETON_A, hoteA)).state, "open");
  // Table absente (migration pas encore là) : comme vide, jamais une page cassée.
  base.absentes = ["company_quote_domains_anciens"];
  assert.deepEqual(await acceptView(JETON_A, ancien), { state: "invalid", company: null, number: null });
});
