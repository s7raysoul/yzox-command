import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { espaceDeLHote, type EspaceDeLHote } from "@/lib/hotes";
import { ACCEPT_LINK_INVALID, acceptQuote, acceptView, adresseDuDevis, hashAcceptToken, sentPdf } from "./accept";
import { debutDesLiensClient, devisPermisIci, entrepriseDuDomaine } from "./adresse-des-devis";

// Page du client et liens du devis selon l'hôte, avec une base simulée en mémoire : chaque requête de la clé de service est
// interceptée (globalThis.fetch), rien ne sort de la machine, rien n'est écrit nulle part.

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

type Ligne = Record<string, unknown>;
let tables: Record<string, Ligne[]>;
/** Colonnes inconnues de la base simulée (migration pas encore appliquée) : toute requête qui les nomme échoue. */
let colonnesAbsentes: string[];
let ecritures: string[];
const fetchAvant = globalThis.fetch;

function filtrer(lignes: Ligne[], params: URLSearchParams) {
  return lignes.filter((ligne) =>
    [...params].every(([cle, valeur]) => {
      if (["select", "limit", "order", "or", "offset"].includes(cle)) return true;
      if (valeur.startsWith("eq.")) return String(ligne[cle]) === valeur.slice(3);
      if (valeur.startsWith("neq.")) return String(ligne[cle]) !== valeur.slice(4);
      if (valeur === "is.null") return ligne[cle] == null;
      if (valeur === "not.is.null") return ligne[cle] != null;
      throw new Error(`filtre non simulé : ${cle}=${valeur}`);
    }),
  );
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://base-simulee.invalid";
  process.env.SUPABASE_SECRET_KEY = "cle-simulee";
  process.env.APP_URL = APP;
  delete process.env.APP_HOSTS;
  tables = {
    quotes: [devis("qa", A, JETON_A, "Entreprise A"), devis("qb", B, JETON_B, "Entreprise B")],
    companies: [
      { id: A, quote_domain: "devis.entreprise-a.ch", quote_domain_verified_at: "2026-11-16T10:00:00Z" },
      { id: B, quote_domain: "devis.entreprise-b.ch", quote_domain_verified_at: null },
    ],
  };
  colonnesAbsentes = [];
  ecritures = [];
  globalThis.fetch = (async (entree: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof entree === "string" ? entree : entree instanceof URL ? entree.href : entree.url);
    const methode = (init?.method ?? "GET").toUpperCase();
    if (url.hostname !== "base-simulee.invalid") throw new Error(`appel réel refusé : ${url.href}`);
    if (methode !== "GET" && methode !== "HEAD") {
      ecritures.push(`${methode} ${url.pathname}`);
      return new Response("[]", { status: 201, headers: { "Content-Type": "application/json" } });
    }
    const table = url.pathname.replace("/rest/v1/", "");
    const demande = `${url.searchParams.get("select") ?? ""} ${[...url.searchParams.keys()].join(" ")}`;
    const absente = colonnesAbsentes.find((c) => demande.includes(c));
    if (absente) {
      return new Response(JSON.stringify({ code: "42703", message: `column companies.${absente} does not exist` }), { status: 400, headers: { "Content-Type": "application/json" } });
    }
    const lignes = filtrer(tables[table] ?? [], url.searchParams);
    if (methode === "HEAD") return new Response(null, { status: 200, headers: { "Content-Range": `*/${lignes.length}` } });
    return new Response(JSON.stringify(lignes), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = fetchAvant;
});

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
  tables.quote_sent_tokens = [{ quote_id: "qa", accept_token_hash: hashAcceptToken(ancien) }];
  assert.equal((await acceptView(ancien, application)).company?.name, "Entreprise A");
  assert.equal((await acceptView(ancien, hoteA)).company?.name, "Entreprise A");
  assert.deepEqual(await acceptView(ancien, inconnu), { state: "invalid", company: null, number: null });
});

test("PDF et signature : refusés pour le devis d'une autre entreprise sur un hôte client, rien n'est écrit", async () => {
  tables.quote_sent_pdfs = [{ quote_id: "qb", accept_token_hash: hashAcceptToken(JETON_B), file_name: "devis.pdf", pdf: "\\x25504446" }];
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
  colonnesAbsentes = ["quote_domain"];
  assert.equal(await devisPermisIci(A, hoteA), false);
  // Sur l'adresse de l'application, la page ne lit pas ces colonnes : elle marche avant la migration.
  assert.equal((await acceptView(JETON_A, application)).state, "open");
});

test("adresse du lien : domaine vérifié, sinon l'adresse de l'application (domaine en attente, aucun, colonnes absentes)", async () => {
  assert.equal(await adresseDuDevis(A, JETON_A), `https://devis.entreprise-a.ch/devis/accepter/${JETON_A}`);
  assert.equal(await adresseDuDevis(B, JETON_B), `${APP}/devis/accepter/${JETON_B}`);
  tables.companies.push({ id: "c", quote_domain: null, quote_domain_verified_at: null });
  assert.equal(await debutDesLiensClient("c"), APP);
  assert.equal(await debutDesLiensClient("inconnue"), APP);
  colonnesAbsentes = ["quote_domain"];
  assert.equal(await adresseDuDevis(A, JETON_A), `${APP}/devis/accepter/${JETON_A}`);
});

test("sans APP_URL : tout hôte est l'application, comme avant", () => {
  const espace: EspaceDeLHote = espaceDeLHote("devis.entreprise-a.ch", {});
  assert.deepEqual(espace, { type: "application" });
});
