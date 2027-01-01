import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { lireLigne, type LigneBrute } from "@/chantiers/rail";

const id = "00000000-0000-4000-8000-000000000001";
const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const actives = [A, B].map((id, i) => ({ id, name: `[Essai] ${i ? "Bois" : "Chauffage"}`, is_active: true, material: "bois", cfc_codes: [] }));
const jour = "2026-11-17";
const projet = { id, title: "[Essai] Rénovation", commune: "Genève", canton: "GE" };
const message = { id: "lettre", status: "pret", company_ids: [B], lead_company_id: B, sent_at: null };
const perdu = { id: "q1", company_id: A, number: "2026-001", status: "done", outcome: "perdu" as string | null, created_at: jour, sent_at: null, accepted_at: null };

// Les pages et leurs liens réels, avec des lectures en mémoire. L'appareil a choisi B, le lien montre A.
test("la fiche et la lettre commune gardent les choix de la liste et distinguent le chantier de ses devis", async (t) => {
  const charger = createRequire(import.meta.url);
  function remplacer(chemin: string, fonctions: Record<string, unknown>) {
    const initial = charger(chemin);
    const entree = charger.cache[charger.resolve(chemin)]!;
    entree.exports = { ...initial, ...fonctions };
    t.after(() => { entree.exports = initial; });
  }
  const tables: Record<string, unknown> = { jobs: [], projects: projet, offer_drafts: null, project_contacts: message, project_matches: [], companies: [actives[1]] };
  const supabase = {
    from(table: string) {
      assert.ok(Object.hasOwn(tables, table), table);
      return {
        data: tables[table],
        select() { return this; }, eq() { return this; }, in() { return this; }, order() { return this; },
        limit() { return this; }, maybeSingle() { return this; },
      };
    },
  };
  const ligne = lireLigne({
    cle: `p:${id}`, project_id: id, company_ids: [A], titre: projet.title, commune: projet.commune,
    etape: "garde", sorte: "enquete", sous_etat: "pret", lettre_id: message.id, lettre_sorte: "message_commun",
    hors_rail: null, blocage: null, echeance_type: null, liasse_regle: null, tri: "un_par_un", listes: ["garde"],
  } as LigneBrute);
  const fiche = {
    jour, entreprises: actives, matches: [], brouillons: [] as Record<string, unknown>[], notes: [], lieu: {}, projet: { ...projet, kind: "enquete" },
    message: message as typeof message | null, devis: [] as (typeof perdu)[],
  };
  let url = new URL("https://erigo.test");
  remplacer("next/navigation", {
    useRouter: () => ({}), usePathname: () => url.pathname, useSearchParams: () => url.searchParams, useParams: () => ({ id }),
  });
  remplacer("@/lib/auth", { requireUser: async () => ({ supabase, user: { id: A } }), getProfile: async () => ({}) });
  remplacer("@/companies/choix-serveur", { getChoix: async () => actives[1], getLectureEntreprises: async () => ({ actives }), getEntreprisesActives: async () => actives });
  remplacer("@/chantiers/lecture", { lireChantier: async () => ({ ligne, jour }) });
  remplacer("./lectures", { lireFiche: async () => fiche });
  remplacer("@/mail/send", { companiesWithMail: async () => new Set() });
  const { MessagesProvider } = charger("@/kit/message");
  const { EntrepriseProvider } = charger("@/app/(app)/shell/entreprise-choix");
  const chantier: typeof import("./page").default = charger("./page").default;
  const contact: typeof import("@/app/(app)/(coque)/projets/[id]/contact/page").default = charger("@/app/(app)/(coque)/projets/[id]/contact/page").default;
  async function rendre(href: string) {
    url = new URL(href, "https://erigo.test");
    const page = url.pathname.endsWith("/contact") ? contact : chantier;
    const element = await page({ params: Promise.resolve({ id }), searchParams: Promise.resolve(Object.fromEntries(url.searchParams)) });
    return renderToStaticMarkup(createElement(MessagesProvider, null, createElement(EntrepriseProvider, { entreprises: actives, choix: B, perime: false }, element))).replaceAll("&amp;", "&");
  }

  await t.test("les deux accès à la lettre commune et les deux flèches retrouvent Gardé, enquêtes, note 4 et A même si B signe", async () => {
    const filtres = `type=enquete&note=4&entreprise=${A}`;
    const suite = `depuis=chantiers%3Agarde&${filtres}`;
    const chantier = `/chantiers/${id}?${suite}`;
    const lettre = `/projets/${id}/contact?retour=chantier&${suite}`;
    const page = await rendre(chantier);
    assert.equal(page.split(`href="${lettre}"`).length - 1, 2);
    assert.ok((await rendre(lettre)).includes(`href="${chantier}"`));
    assert.ok(page.includes(`href="/chantiers?etape=garde&${filtres}"`));
    tables.project_contacts = { ...message, status: "envoye", sent_at: "2026-11-16T11:00:00Z" };
    assert.ok((await rendre(lettre)).includes(`href="/chantiers?etape=contacte&${filtres}"`), "Voir le suivi conserve les filtres");
    assert.ok((await rendre(`/projets/${id}/contact?${filtres}`)).includes('href="/chantiers?etape=contacte"'), "accès direct sans filtres de fiche");
    // Si la lettre disparaît, la flèche et « Ouvrir le chantier » retrouvent toutes les deux la fiche filtrée.
    tables.project_contacts = null;
    assert.equal((await rendre(lettre)).split(`href="${chantier}"`).length - 1, 2);
  });

  fiche.message = null;
  fiche.devis = [perdu, { ...perdu, id: "q2", number: "2026-002", outcome: null }];
  ligne.etape = "devis";
  ligne.listes = ["devis"];
  ligne.lettre = null;
  ligne.quoteId = perdu.id;
  ligne.devis = { numero: perdu.number, statut: "perdu", prixManquants: 0, ht: 125, ttc: null };
  for (const sousEtat of ["offre_deposee", "devis_note"]) {
    await t.test(`le devis numéroté reste perdu quand le chantier est en attente (${sousEtat})`, async () => {
      ligne.sousEtat = sousEtat;
      ligne.sorte = fiche.projet.kind = sousEtat === "offre_deposee" ? "appel_offres" : "enquete";
      const page = (await rendre(`/chantiers/${id}`)).replaceAll("\u2060", "").replaceAll("\u00a0", " ");
      const [entete, offres] = page.split('id="offres"');
      assert.doesNotMatch(entete, /2026-001|CHF 125|[Pp]erdu/);
      assert.doesNotMatch(page, /Ouvrir le devis/, "le devis perdu ne fournit pas le bouton principal");
      if (sousEtat === "offre_deposee") assert.match(entete, /Offre déposée, en attente de la décision/);
      assert.ok(offres.includes("Devis n° 2026-001 : perdu"));
      assert.ok(offres.includes("Devis n° 2026-002 : à finir"));
    });
  }

  await t.test("en Toutes, le dépôt perdu de A ne masque ni la date ni le lien du dépôt en attente de B", async () => {
    ligne.sousEtat = "offre_deposee";
    ligne.sorte = fiche.projet.kind = "appel_offres";
    ligne.entreprises = [B];
    const depot = { kind: "offre", status: "brouillon", created_at: jour, updated_at: jour, sent_at: null, depose_par: "simap", outcome_amount: null, send_error: null };
    fiche.brouillons = [
      { ...depot, id: "a", company_id: A, depose_le: "2026-11-12T10:00:00Z", outcome: "perdu" },
      { ...depot, id: "b", company_id: B, depose_le: "2026-11-14T10:00:00Z", outcome: null },
    ];
    const page = (await rendre(`/chantiers/${id}?depuis=chantiers%3Adevis&type=appel_offres&note=4&entreprise=toutes`)).replaceAll("\u2060", "").replaceAll("\u00a0", " ");
    assert.match(page.split('id="offres"')[0], /Offre déposée le 14 novembre/);
    assert.match(page.slice(page.lastIndexOf("<a ")), new RegExp(`href="/chantiers/${id}/offre/${B}\\?depuis=chantiers%3Adevis&type=appel_offres&note=4&entreprise=toutes"`));
    ligne.entreprises = [A];
    fiche.brouillons = [];
  });

  await t.test("les prix manquants restent visibles sur le seul devis qui donne son état au chantier", async () => {
    ligne.quoteId = "q2";
    ligne.sousEtat = "a_completer";
    ligne.devis = { numero: "2026-002", statut: "a_completer", prixManquants: 2, ht: null, ttc: null };
    const page = await rendre(`/chantiers/${id}`);
    assert.ok(page.includes("Devis n° 2026-001 : perdu"));
    assert.ok(page.includes("Devis n° 2026-002 : il manque 2 prix"));
  });
});
