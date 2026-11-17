import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { ouvrirBaseSimulee, URL_SIMULEE, type BaseSimulee } from "@/test/base-simulee";
import { espaceDeLHote } from "@/lib/hotes";
import { ACCEPT_LINK_INVALID, acceptQuote, acceptView, hashAcceptToken, sentPdf } from "./accept";

// Un lien envoyé (e-mail ou lien), puis le devis remis en main propre dans une nouvelle version : la remise garde le jeton
// de l'envoi d'avant. Dès l'ouverture, ce lien ne propose plus de signer : la page sait déjà afficher « Ce lien n'est plus
// valable » (avec l'entreprise et « Demander une nouvelle version »), rien n'est changé dans la page du client. La base
// refuse aussi la signature (20261117260000). Base simulée en mémoire, aucune donnée réelle.

const A = "00000000-0000-4000-8000-00000000000a";
const ANCIEN = "A".repeat(43);
const env = { APP_URL: "https://app.exemple.ch" };

const entreprise = {
  name: "Entreprise A (Essai)", legal_name: null, logo_path: null, cfc_codes: [], phone: null, email: null, website: null, address: null, signatory_name: null,
  signatory_role: null, contact_name: null, presentation: null, reference_projects: null, certifications: null, insurance_rc: null,
  founded_year: null, employees_count: null, uid_number: null, quote_payment_terms: null, signature: null, mark_letters: null, brand_color: null,
};
const devis = (plus: Record<string, unknown> = {}) => ({
  id: "qa", company_id: A, status: "done", number: "2026-001", title: "Balcons (Essai)", version: 2, sent_at: "2026-11-17T08:00:00Z", sent_version: 2,
  sent_channel: "main_propre", signed_on_paper_on: null, positions: [], total: 0, outcome: "devis", outcome_amount: null, replied_at: null, quoted_at: null,
  accept_until: "2099-12-31", accepted_at: null, accepted_name: null, accepted_version: null, accepted_title: null, accepted_net: null, accepted_gross: null,
  client_name: null, client_address: null, sent_to: null, project_id: null, site_lat: null, site_lon: null, site_label: null, show_site: false, projects: null,
  discount_kind: null, discount_value: null, cash_discount_percent: null, cash_discount_days: null, intro_text: null, terms_text: null, validity_days: null,
  // La remise en main propre de la version 2 garde le jeton du lien envoyé en version 1.
  accept_token_hash: hashAcceptToken(ANCIEN), companies: entreprise, ...plus,
});

let base: BaseSimulee;
beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = URL_SIMULEE;
  process.env.SUPABASE_SECRET_KEY = "cle-simulee";
  process.env.APP_URL = env.APP_URL;
  delete process.env.APP_HOSTS;
  base = ouvrirBaseSimulee({
    quotes: [devis()],
    quote_sent_tokens: [{ accept_token_hash: hashAcceptToken(ANCIEN), quote_id: "qa" }],
    quote_sent_pdfs: [{ quote_id: "qa", accept_token_hash: hashAcceptToken(ANCIEN), file_name: "Devis 2026-001 (v1).pdf", pdf: "\\x255044" }],
    companies: [{ id: A, quote_domain: null, quote_domain_verified_at: null }],
  });
});
afterEach(() => base.fermer());

test("lien d'avant une remise en main propre : dès l'ouverture « Ce lien n'est plus valable », avec l'entreprise, sans proposer de signer", async () => {
  const vue = await acceptView(ANCIEN, espaceDeLHote("app.exemple.ch", env));
  assert.equal(vue.state, "invalid");
  assert.equal(vue.company?.name, "Entreprise A (Essai)");
  assert.equal(vue.state === "invalid" && vue.number, "2026-001");
  // Pas « une nouvelle version vous a été envoyée » : rien n'est parti par e-mail ou par lien depuis.
  assert.equal(vue.state === "invalid" && Boolean(vue.nouvelleVersion), false);
  // Ni le PDF d'avant, ni la signature : refusés avant la base, avec la phrase du lien qui ne vaut plus.
  assert.equal(await sentPdf(ANCIEN, espaceDeLHote("app.exemple.ch", env)), null);
  const signe = await acceptQuote(ANCIEN, { name: "Client Essai", agreed: true, signature: "", options: "[]", ip: null, userAgent: null }, espaceDeLHote("app.exemple.ch", env));
  assert.deepEqual(signe, { error: ACCEPT_LINK_INVALID });
  assert.equal(ACCEPT_LINK_INVALID, "Ce lien n'est plus valable : contactez l'entreprise qui vous a envoyé le devis.");
  assert.equal(base.ecritures.length, 0);
});

test("le même lien quand le dernier envoi est un e-mail ou un lien : il s'ouvre pour signer (la règle ne vise que la main propre)", async () => {
  for (const canal of ["email", "lien"]) {
    base.tables.quotes = [devis({ sent_channel: canal })];
    const vue = await acceptView(ANCIEN, espaceDeLHote("app.exemple.ch", env));
    assert.equal(vue.state, "open", canal);
  }
});
