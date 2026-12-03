import assert from "node:assert/strict";
import { test } from "node:test";
import { fauxClient } from "@/test/faux-client-architectes";
import { RECHERCHE_WEB_USD, coutEstime } from "@/lib/tarifs-ia";
import {
  CONSIGNE_SYSTEME,
  RECHERCHES_WEB_MAX,
  RegistreError,
  chercherCoordonnees,
  consignePour,
  coutAuPire,
  nomDeCollectivite,
  sourceInterdite,
  type Consommation,
  type Dependances,
  type Rapport,
  type Reservation,
} from "./coordonnees";
import { estUnMobile, pageMontreLeTelephone, telephoneEnregistre, telephoneSuisse } from "./telephone";

// La recherche des coordonnées, sans aucun appel réel : le service d'IA (demander) et les pages (lirePage) sont remplacés.
// Fiches, adresses et numéros inventés (adresses e-mail en .invalid, pages en example.com, numéros d'essai).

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

const rapport = (plus: Partial<Rapport> = {}): Rapport => ({
  email: "info@atelier-essai.invalid",
  email_source_url: "https://atelier-essai.example.com/contact",
  email_source_type: "site_du_bureau",
  email_confidence: "haute",
  telephone: "+41 26 000 12 34",
  telephone_source_url: "https://atelier-essai.example.com/contact",
  telephone_source_type: "site_du_bureau",
  telephone_confidence: "haute",
  website: "https://atelier-essai.example.com",
  coordonnees_privees: false,
  note: "Trouvé sur la page Contact du bureau.",
  ...plus,
});

const PAGE = `<html><body><p>Contact : <a href="mailto:info@atelier-essai.invalid">info@atelier-essai.invalid</a></p>
<p>Tél. <a href="tel:+41260001234">026 000 12 34</a></p></body></html>`;

/** Un service remplacé : rend ce rapport, compte ses appels. */
function service(r: Rapport | (() => Rapport | Promise<never>), c = consomme()) {
  let appels = 0;
  let consigneVue = "";
  const deps: Dependances = {
    demander: async (consigne) => {
      appels++;
      consigneVue = consigne;
      const v = typeof r === "function" ? await r() : r;
      return { rapport: v, consomme: c };
    },
    lirePage: async (url) => {
      if (url.startsWith("https://atelier-essai.example.com/")) return PAGE;
      throw new Error("page introuvable");
    },
  };
  return { deps, appels: () => appels, consigne: () => consigneVue };
}

/** Une réservation toujours accordée (le plafond a ses propres essais) ; compte les libérations. */
function toujours() {
  let liberees = 0;
  return { reserver: async (): Promise<Reservation> => ({ liberer: () => void liberees++ }), liberees: () => liberees };
}

test("téléphone : les écritures d'un même numéro suisse se valent ; la forme enregistrée est unique et lisible", () => {
  for (const t of ["026 000 12 34", "0260001234", "026.000.12.34", "026/000 12 34", "+41 26 000 12 34", "+41 (0)26 000 12 34", "0041 26 000 12 34", "+41260001234", "41 26 000 12 34"]) {
    assert.equal(telephoneSuisse(t), "0260001234", t);
    assert.equal(telephoneEnregistre(t), "026 000 12 34", t);
  }
  for (const t of ["12 34", "+33 1 23 45 67 89", "0026 000 12 34", "026 000 12 3", "", null]) assert.equal(telephoneSuisse(t), null, String(t));
  assert.equal(estUnMobile("079 000 12 34"), true);
  assert.equal(estUnMobile("026 000 12 34"), false);
});

test("téléphone : lu sur la page sous une autre écriture (espaces insécables, lien tel:, +41 (0)), jamais un autre numéro", () => {
  assert.equal(pageMontreLeTelephone("<p>Tél.&nbsp;026&nbsp;000&nbsp;12&nbsp;34</p>", "026 000 12 34"), true);
  assert.equal(pageMontreLeTelephone('<a href="tel:+41260001234">Appeler</a>', "026 000 12 34"), true);
  assert.equal(pageMontreLeTelephone("<p>+41 (0)26 000 12 34</p>", "026 000 12 34"), true);
  assert.equal(pageMontreLeTelephone("<span>026</span> <span>000 12 34</span>", "026 000 12 34"), true);
  assert.equal(pageMontreLeTelephone("<p>021 312 45 67 / 026 000 12 34</p>", "026 000 12 34"), true, "deux numéros collés");
  assert.equal(pageMontreLeTelephone("<p>026 000 12 35</p>", "026 000 12 34"), false);
  assert.equal(pageMontreLeTelephone("<p>Aucun numéro ici.</p>", "026 000 12 34"), false);
});

test("sites interdits (local.ch, search.ch, architectes.ch) et collectivités : la liste courte", () => {
  for (const u of ["https://www.local.ch/fr/d/x", "https://local.ch/x", "https://tel.search.ch/x", "https://search.ch", "https://www.architectes.ch/fr/x", "pas une adresse"]) assert.equal(sourceInterdite(u), true, u);
  for (const u of ["https://atelier-essai.example.com", "https://notlocal.ch/x", "https://www.sia.ch/x", null]) assert.equal(sourceInterdite(u), false, String(u));
  for (const n of ["Commune de Gibloux", "Ville de Fribourg", "État de Neuchâtel", "Etat de Vaud", "Canton de Fribourg", "commune d'Avenches", "VILLE DE NEUCHÂTEL"]) assert.equal(nomDeCollectivite(n), true, n);
  for (const n of ["La Ville Nouvelle", "Atelier de la Commune SA", "Jean Communier", "Service des bâtiments"]) assert.equal(nomDeCollectivite(n), false, n);
  assert.match(CONSIGNE_SYSTEME, /N'utilise jamais local\.ch, search\.ch ni architectes\.ch/);
});

test("le coût au pire d'une recherche : trois tours pleins et trois recherches web, au tarif du modèle", () => {
  const pire = coutAuPire("claude-sonnet-5-5");
  // 3 × (60 000 × 2 $ + 4 000 × 10 $) / 1 000 000 + 3 × 0,01 $ = 0,51 $.
  assert.equal(Math.round(pire * 1e6) / 1e6, 0.51);
  assert.equal(RECHERCHES_WEB_MAX * RECHERCHE_WEB_USD, 0.03);
  assert.equal(coutAuPire("modele-inconnu"), Number.POSITIVE_INFINITY);
  // Le cache lu : 0,05 × l'entrée pour Sonnet 5.5 ; écrit : 1,25 ×.
  assert.equal(coutEstime("claude-sonnet-5-5", { entree: 0, cacheLu: 1_000_000, sortie: 0 }), 0.1);
  assert.equal(coutEstime("claude-sonnet-5-5", { entree: 0, cacheEcrit: 1_000_000, sortie: 0 }), 2.5);
});

test("trouvé : e-mail et téléphone lus sur la page du bureau, enregistrés avec la page et la confiance ; une ligne au registre avec le coût", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const s = service(rapport());
  const t = toujours();
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", reserver: t.reserver, deps: s.deps });
  assert.equal(r.found, true);
  assert.equal(r.foundPhone, true);
  assert.equal(r.resultat, "trouve");
  const a = b.tables.architects[0];
  assert.equal(a.email, "info@atelier-essai.invalid");
  assert.equal(a.email_confidence, "haute");
  assert.equal(a.phone, "026 000 12 34");
  assert.equal(a.phone_source_url, "https://atelier-essai.example.com/contact");
  assert.equal(a.phone_confidence, "haute");
  assert.equal(a.website, "https://atelier-essai.example.com");
  assert.ok(a.email_checked_at);
  const [ligne] = b.tables.architectes_recherches;
  assert.equal(b.tables.architectes_recherches.length, 1);
  assert.deepEqual(ligne.demande, ["email", "telephone", "site"]);
  assert.equal(ligne.declenchee_par, "matin");
  assert.equal(ligne.resultat, "trouve");
  assert.equal(ligne.email_trouve, true);
  assert.equal(ligne.telephone_trouve, true);
  assert.equal(ligne.recherches_web, 2);
  // 20 000 × 2 $ + 800 × 10 $ = 0,048 $ ; deux recherches web 0,02 $.
  assert.equal(ligne.cout_usd, 0.068);
  assert.equal(r.coutUsd, 0.068);
  assert.equal(t.liberees(), 1, "la réservation est rendue après l'écriture du registre");
  assert.match(s.consigne(), /l'adresse e-mail professionnelle et le numéro de téléphone professionnel/);
});

test("rien n'est deviné : un téléphone (ou un e-mail) absent de la page n'est pas gardé ; une source « autre » ou « faible » non plus", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const r = await chercherCoordonnees(b.client, "a1", {
    declencheePar: "matin",
    reserver: toujours().reserver,
    deps: service(rapport({ telephone: "026 000 99 99", email: "autre@atelier-essai.invalid" })).deps,
  });
  assert.equal(r.found, false);
  assert.equal(r.foundPhone, false);
  assert.equal(r.resultat, "rien");
  assert.equal(b.tables.architects[0].phone, null);
  assert.equal(b.tables.architects[0].email, null);
  assert.equal(b.tables.architectes_recherches[0].resultat, "rien");

  const b2 = fauxClient({ architects: [fiche()] });
  const r2 = await chercherCoordonnees(b2.client, "a1", {
    declencheePar: "matin",
    reserver: toujours().reserver,
    deps: service(rapport({ email_source_type: "autre", email_confidence: "moyenne", telephone_confidence: "faible" })).deps,
  });
  assert.equal(r2.found, false);
  assert.equal(r2.foundPhone, false);
});

test("page source interdite (local.ch, search.ch) : refusée, même si le numéro y figure", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const s = service(rapport({ email: null, email_source_url: null, email_source_type: null, telephone_source_url: "https://www.local.ch/fr/d/fribourg/atelier", telephone_source_type: "annuaire_professionnel", telephone_confidence: "moyenne" }));
  s.deps.lirePage = async () => PAGE;
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", reserver: toujours().reserver, deps: s.deps });
  assert.equal(r.foundPhone, false);
  assert.equal(b.tables.architects[0].phone, null);
  const b2 = fauxClient({ architects: [fiche()] });
  const s2 = service(rapport({ email_source_url: "https://tel.search.ch/fribourg/atelier", email_source_type: "annuaire_professionnel" }));
  s2.deps.lirePage = async () => PAGE;
  assert.equal((await chercherCoordonnees(b2.client, "a1", { declencheePar: "matin", reserver: toujours().reserver, deps: s2.deps })).found, false);
});

test("seulement ce qui manque, en une recherche : un e-mail saisi à la main n'est jamais remplacé ; rien ne manque, rien ne part", async () => {
  const b = fauxClient({ architects: [fiche({ email: "patron@saisi.invalid", email_confidence: "manuel" })] });
  const s = service(rapport());
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "bouton", force: true, reserver: toujours().reserver, deps: s.deps });
  assert.equal(b.tables.architects[0].email, "patron@saisi.invalid");
  assert.equal(b.tables.architects[0].email_confidence, "manuel");
  assert.equal(b.tables.architects[0].phone, "026 000 12 34");
  assert.equal(r.found, false);
  assert.equal(r.foundPhone, true);
  assert.deepEqual(b.tables.architectes_recherches[0].demande, ["telephone", "site"]);
  assert.match(s.consigne(), /^Trouvez le numéro de téléphone professionnel/m);

  const complet = fauxClient({ architects: [fiche({ email: "patron@saisi.invalid", phone: "026 111 22 33", phone_confidence: "manuel" })] });
  const s2 = service(rapport());
  const r2 = await chercherCoordonnees(complet.client, "a1", { declencheePar: "bouton", force: true, reserver: toujours().reserver, deps: s2.deps });
  assert.match(r2.skipped ?? "", /déjà connus/);
  assert.equal(s2.appels(), 0);
  assert.equal(complet.tables.architectes_recherches.length, 0);
  assert.equal(complet.tables.architects[0].phone, "026 111 22 33");
});

test("un téléphone saisi à la main PENDANT la recherche reste : l'écriture ne se fait que si la fiche n'en a toujours pas", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const s = service(() => {
    b.tables.architects[0].phone = "026 111 22 33";
    b.tables.architects[0].phone_confidence = "manuel";
    return rapport();
  });
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", reserver: toujours().reserver, deps: s.deps });
  assert.equal(b.tables.architects[0].phone, "026 111 22 33");
  assert.equal(b.tables.architects[0].phone_confidence, "manuel");
  assert.equal(r.foundPhone, false);
});

test("fiche marquée « ne plus contacter » ou collectivité : jamais cherchée (bouton compris), rien au registre", async () => {
  for (const f of [fiche({ ne_plus_contacter: true }), fiche({ name: "Commune de Gibloux", nature: null })]) {
    const b = fauxClient({ architects: [f] });
    const s = service(rapport());
    const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "bouton", force: true, reserver: toujours().reserver, deps: s.deps });
    assert.ok(r.skipped);
    assert.equal(s.appels(), 0);
    assert.equal(b.tables.architectes_recherches.length, 0);
  }
});

test("plafond refusé : rien ne part, rien au registre, la raison est rendue", async () => {
  const b = fauxClient({ architects: [fiche()] });
  const s = service(rapport());
  const r = await chercherCoordonnees(b.client, "a1", { declencheePar: "matin", reserver: async () => ({ refus: "Plafond à 0." }), deps: s.deps });
  assert.equal(r.plafond, true);
  assert.equal(r.skipped, "Plafond à 0.");
  assert.equal(s.appels(), 0);
  assert.equal(b.tables.architectes_recherches.length, 0);
});

test("échec de la recherche : une ligne au registre quand même, avec l'erreur et ce qui a été consommé ; la date d'échec est posée", async () => {
  const { RechercheEchouee } = await import("./coordonnees");
  const b = fauxClient({ architects: [fiche()] });
  const t = toujours();
  const deps: Dependances = {
    demander: async () => {
      throw new RechercheEchouee("Réponse coupée : recherche trop longue.", consomme({ entree: 50_000, sortie: 4000, recherchesWeb: 3 }));
    },
  };
  await assert.rejects(chercherCoordonnees(b.client, "a1", { declencheePar: "matin", reserver: t.reserver, deps }), /Réponse coupée/);
  const [ligne] = b.tables.architectes_recherches;
  assert.equal(ligne.resultat, "echec");
  assert.equal(ligne.erreur, "Réponse coupée : recherche trop longue.");
  assert.equal(ligne.recherches_web, 3);
  // 50 000 × 2 $ + 4 000 × 10 $ = 0,14 $ ; trois recherches web 0,03 $.
  assert.equal(ligne.cout_usd, 0.17);
  assert.ok(b.tables.architects[0].email_search_failed_at);
  assert.equal(t.liberees(), 1);
});

test("le registre ne peut pas être écrit : RegistreError, la réservation reste prise (le coût ne serait pas compté)", async () => {
  const b = fauxClient({ architects: [fiche()] });
  b.refuser = (table) => (table === "architectes_recherches" ? { code: "42501", message: "refusé" } : null);
  const t = toujours();
  await assert.rejects(chercherCoordonnees(b.client, "a1", { declencheePar: "matin", reserver: t.reserver, deps: service(rapport()).deps }), RegistreError);
  assert.equal(t.liberees(), 0);
  assert.equal(b.tables.architects[0].email, null, "rien d'écrit sur la fiche");
});

test("une personne rattachée à un bureau : cherchée avec son nom, sa localité et le nom du bureau ; une coordonnée privée n'est pas gardée", async () => {
  const bureau = () => fiche({ id: "b1", name: "Atelier Essai SA" });
  const personne = () => fiche({ id: "p1", name: "Jeanne Essai", nature: "personne", bureau_id: "b1", address: "1700 Fribourg" });
  const b = fauxClient({ architects: [bureau(), personne()] });
  const s = service(rapport({ coordonnees_privees: true }));
  const r = await chercherCoordonnees(b.client, "p1", { declencheePar: "matin", reserver: toujours().reserver, deps: s.deps });
  assert.match(s.consigne(), /^Personne \(architecte\) : Jeanne Essai$/m);
  assert.match(s.consigne(), /^Travaille au bureau : Atelier Essai SA$/m);
  assert.match(s.consigne(), /coordonnées professionnelles seulement/);
  assert.equal(r.found, false);
  assert.equal(r.foundPhone, false);
  assert.equal(b.tables.architects[1].email, null);

  // Un mobile trouvé dans un annuaire pour une personne : pas gardé (il peut être privé) ; sur le site de son bureau : gardé.
  const PAGE_MOBILE = "<p>Jeanne Essai, architecte : 079 000 12 34, jeanne@atelier-essai.invalid</p>";
  const annuaire = fauxClient({ architects: [bureau(), personne()] });
  const s2 = service(rapport({ email: null, email_source_url: null, email_source_type: null, telephone: "079 000 12 34", telephone_source_type: "annuaire_professionnel", telephone_confidence: "moyenne" }));
  s2.deps.lirePage = async () => PAGE_MOBILE;
  assert.equal((await chercherCoordonnees(annuaire.client, "p1", { declencheePar: "matin", reserver: toujours().reserver, deps: s2.deps })).foundPhone, false);
  const site = fauxClient({ architects: [bureau(), personne()] });
  const s3 = service(rapport({ email: "jeanne@atelier-essai.invalid", telephone: "079 000 12 34" }));
  s3.deps.lirePage = async () => PAGE_MOBILE;
  const r3 = await chercherCoordonnees(site.client, "p1", { declencheePar: "matin", reserver: toujours().reserver, deps: s3.deps });
  assert.equal(r3.foundPhone, true);
  assert.equal(r3.found, true);
});

test("la consigne : un bureau sans site demande aussi le site ; jamais de local.ch dans la consigne d'une fiche", () => {
  const c = consignePour({ name: "Atelier Essai SA", nature: "bureau", address: null, canton: "VD", website: null }, ["email"]);
  assert.match(c, /^Bureau : Atelier Essai SA$/m);
  assert.match(c, /^Canton : VD$/m);
  assert.match(c, /Trouvez l'adresse e-mail professionnelle, et le site web officiel de ce bureau\./);
  assert.doesNotMatch(c + CONSIGNE_SYSTEME, /\(SIA, REG, local\.ch/);
});
