import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { ouvrirBaseSimulee, URL_SIMULEE, type BaseSimulee } from "@/test/base-simulee";
import { espaceDeLHote } from "@/lib/hotes";
import { acceptView, hashAcceptToken } from "./accept";

// L'ancien lien d'un devis corrigé puis renvoyé (« Une nouvelle version vous a été envoyée ») passe par le même contrôle de
// l'hôte que la page du devis : sur l'adresse d'une autre entreprise, la page neutre, sans nom. Base simulée en mémoire.

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const ANCIEN = "A".repeat(43);
const NOUVEAU = "C".repeat(43);
const MEME = "D".repeat(43);
const env = { APP_URL: "https://app.exemple.ch" };

const entreprise = (nom: string) => ({
  name: nom, legal_name: null, logo_path: null, cfc_codes: [], phone: null, email: null, website: null, address: null, signatory_name: null,
  signatory_role: null, contact_name: null, presentation: null, reference_projects: null, certifications: null, insurance_rc: null,
  founded_year: null, employees_count: null, uid_number: null, quote_payment_terms: null, signature: null, mark_letters: null, brand_color: null,
});

let base: BaseSimulee;
beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = URL_SIMULEE;
  process.env.SUPABASE_SECRET_KEY = "cle-simulee";
  process.env.APP_URL = env.APP_URL;
  delete process.env.APP_HOSTS;
  base = ouvrirBaseSimulee({
    // Devis de A, corrigé (version 2) puis renvoyé par e-mail : le jeton en vigueur est le nouveau.
    quotes: [
      {
        id: "qa", company_id: A, status: "done", number: "2026-001", title: "Balcons (Essai)", version: 2, sent_at: "2026-11-17T08:00:00Z", sent_version: 2,
        sent_channel: "email", positions: [], total: 0, outcome: "devis", outcome_amount: null, replied_at: null, quoted_at: null, accept_until: "2099-12-31",
        accepted_at: null, accepted_name: null, accepted_version: null, accepted_title: null, accepted_net: null, accepted_gross: null, client_name: null,
        client_address: null, sent_to: null, project_id: null, site_lat: null, site_lon: null, site_label: null, show_site: false, projects: null,
        discount_kind: null, discount_value: null, cash_discount_percent: null, cash_discount_days: null, intro_text: null, terms_text: null, validity_days: null,
        accept_token_hash: hashAcceptToken(NOUVEAU), companies: entreprise("Entreprise A (Essai)"),
      },
    ],
    quote_sent_tokens: [
      { accept_token_hash: hashAcceptToken(ANCIEN), quote_id: "qa" },
      { accept_token_hash: hashAcceptToken(NOUVEAU), quote_id: "qa" },
      { accept_token_hash: hashAcceptToken(MEME), quote_id: "qa" },
    ],
    // Journal des envois : l'ancien lien portait la version 1, un autre lien la même version 2 (renvoyé à une autre adresse).
    quote_envois: [
      { quote_id: "qa", version: 1, accept_token_hash: hashAcceptToken(ANCIEN) },
      { quote_id: "qa", version: 2, accept_token_hash: hashAcceptToken(MEME) },
      { quote_id: "qa", version: 2, accept_token_hash: hashAcceptToken(NOUVEAU) },
    ],
    companies: [
      { id: A, quote_domain: "devis.entreprise-a.ch", quote_domain_verified_at: "2026-11-16T10:00:00Z" },
      { id: B, quote_domain: "devis.entreprise-b.ch", quote_domain_verified_at: "2026-11-16T10:00:00Z" },
    ],
  });
});
afterEach(() => base.fermer());

test("ancien lien d'un devis renvoyé : « nouvelle version » sur l'adresse de l'application et sur celle de son entreprise", async () => {
  for (const hote of ["app.exemple.ch", "devis.entreprise-a.ch"]) {
    const vue = await acceptView(ANCIEN, espaceDeLHote(hote, env));
    assert.equal(vue.state, "invalid", hote);
    assert.equal(vue.state === "invalid" && vue.nouvelleVersion, true, hote);
    assert.equal(vue.company?.name, "Entreprise A (Essai)", hote);
  }
});

test("ancien lien d'un devis renvoyé, sur l'adresse d'une autre entreprise : la page neutre, sans nom ni « nouvelle version »", async () => {
  const vue = await acceptView(ANCIEN, espaceDeLHote("devis.entreprise-b.ch", env));
  assert.deepEqual(vue, { state: "invalid", company: null, number: null });
});

test("ancien lien : « corrigé » seulement s'il portait une version plus ancienne ; la même version renvoyée, « un nouveau lien »", async () => {
  const corrige = await acceptView(ANCIEN, espaceDeLHote("app.exemple.ch", env));
  assert.equal(corrige.state === "invalid" && corrige.corrige, true);
  const renvoye = await acceptView(MEME, espaceDeLHote("app.exemple.ch", env));
  assert.equal(renvoye.state === "invalid" && renvoye.nouvelleVersion, true);
  assert.equal(renvoye.state === "invalid" && renvoye.corrige, false);
});
