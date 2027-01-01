import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ListeCommune } from "./commune";

// La liste d'une commune de plus d'avis qu'une page n'en lit : « Voir les suivants » reprend la même commune après la clé de
// suite (jamais les listes par étape, où la commune n'est plus filtrée). Limite abaissée à 2 (le maximum local est 355).

const E1 = "00000000-0000-4000-8000-0000000000e1";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function chiffres(nouveau: number, ecarte = 0, clos = 0) {
  return {
    offres_a_rendre: 0, offres_a_decider: 0, a_trier: nouveau, a_relire: 0, questions_a_envoyer: 0,
    en_attente_infos: 0, devis_a_envoyer: 0, devis_a_completer: 0, relances: 0, offres_gardees_a_rendre: 0,
    messages_clients: 0, en_bloc: 0, groupes_detail: [],
    etapes: { nouveau, garde: 0, contacte: 0, devis: 0, signe: 0 },
    hors_rail: { perdu: 0, delai_passe: 0, mis_de_cote: 0, ecarte, plus_tard: 0, en_bloc: 0, hors_metier: 0, clos, reserve: 0 },
  };
}

function ligne(n: number) {
  return {
    cle: `p:${id(n)}`,
    project_id: id(n),
    quote_id: null,
    etape: "nouveau",
    hors_rail: null,
    rang: 1,
    sous_etat: null,
    blocage: null,
    company_ids: [E1],
    sorte: "enquete",
    canton: "GE",
    commune: "Genève",
    titre: `[Essai] Chantier ${n}`,
    architecte: null,
    client: null,
    echeance_type: null,
    echeance_on: null,
    echeance_at: null,
    inquiry_end: null,
    offer_deadline: null,
    questions_on: null,
    relance_on: null,
    sent_via: null,
    entre_le: "2026-11-01T09:00:00+00:00",
    trous: 0,
    prix_manquants: 0,
    liasse_regle: null,
    tri: null,
    a_rendre: false,
    a_relire: false,
    questions_a_envoyer: false,
    en_attente_infos: false,
    devis_a_envoyer: false,
    devis_a_completer: false,
    relance_a_faire: false,
    listes: ["nouveau"],
  };
}

function session(reponse: unknown) {
  const appels: Record<string, unknown>[] = [];
  const supabase = {
    rpc(_fn: string, args: Record<string, unknown>) {
      appels.push(args);
      return Promise.resolve({ data: reponse, error: null });
    },
  };
  return { supabase: supabase as unknown as Parameters<typeof ListeCommune>[0]["supabase"], appels };
}

const ACTIVES = [{ id: E1, name: "MS Charpente et Couverture", short_name: null }];

test("au-delà d'une page, « Voir les suivants » reprend la même commune après la clé de suite", async () => {
  const { supabase, appels } = session({
    jour: "2026-11-17",
    total: 3,
    chiffres: chiffres(3),
    suite: true,
    suite_cle: "CLESUITE-123",
    lignes: [ligne(1), ligne(2)],
    commune: { commune: "Genève", canton: "GE", chantiers: 3, termines: 0 },
  });
  const html = renderToStaticMarkup(await ListeCommune({ supabase, commune: "Genève", canton: "GE", idChoisi: null, actives: ACTIVES, lien: null, limite: 2 }));
  assert.equal(appels[0].p_limite, 2);
  assert.equal(appels[0].p_chiffres, true);
  assert.equal(appels[0].p_apres_cle, undefined);
  assert.match(html, /Avis 1 à 2 sur 3/);
  assert.match(html, /2 sur 3<\/span>/);
  assert.doesNotMatch(html, /Revenir au début/);
  assert.match(html, /Voir les suivants/);
  assert.match(html, /href="\/chantiers\?commune=Gen%C3%A8ve&amp;canton=GE&amp;apres=CLESUITE-123&amp;p=2"/);
  assert.doesNotMatch(html, /listes par étape/);
});

test("la page suivante lit après la clé, dit « Avis 3 à 3 sur 3 » et ramène au début ; sans suite, plus de lien", async () => {
  const { supabase, appels } = session({
    jour: "2026-11-17",
    total: 3,
    chiffres: chiffres(3),
    suite: false,
    suite_cle: null,
    lignes: [ligne(3)],
    commune: { commune: "Genève", canton: "GE", chantiers: 3, termines: 0 },
  });
  const html = renderToStaticMarkup(
    await ListeCommune({ supabase, commune: "Genève", canton: "GE", idChoisi: null, actives: ACTIVES, lien: null, limite: 2, apresCle: "CLESUITE-123", position: 2 }),
  );
  assert.equal(appels[0].p_apres_cle, "CLESUITE-123");
  assert.equal(appels[0].p_apres, 0);
  assert.match(html, /Avis 3 à 3 sur 3/);
  assert.match(html, /1 sur 3<\/span>/);
  assert.match(html, /Revenir au début/);
  assert.doesNotMatch(html, /Voir les suivants/);
});

test("la commune conserve les filtres jusqu'à la suite ; changer de type enlève la clé et la position", async () => {
  const { supabase, appels } = session({
    jour: "2026-11-17", total: 5, suite: true, suite_cle: "CLESUITE-456", lignes: [ligne(3), ligne(4)],
    chiffres: chiffres(5),
    commune: { commune: "Genève", canton: "GE", chantiers: 5, termines: 0 },
  });
  const html = renderToStaticMarkup(await ListeCommune({
    supabase, commune: "Genève", canton: "GE", type: "enquete", note: 4, idChoisi: E1, actives: ACTIVES, lien: E1, limite: 2, apresCle: "CLESUITE-123", position: 2,
  })).replaceAll("&amp;", "&");
  assert.equal(appels.length, 1);
  assert.equal(appels[0].p_apres_cle, "CLESUITE-123");
  assert.equal(appels[0].p_note_min, undefined);
  const debut = "/chantiers?commune=Gen%C3%A8ve&canton=GE";
  const filtres = `&note=4&entreprise=${E1}`;
  assert.ok(html.includes(`href="${debut}&type=enquete${filtres}"`));
  assert.ok(html.includes(`href="${debut}&type=enquete${filtres}&apres=CLESUITE-456&p=4"`));
  assert.ok(html.includes(`href="/chantiers?type=enquete${filtres}"`), "toutes les communes");
  const choix = html.match(/<nav aria-label="Type de chantier"[\s\S]*?<\/nav>/)?.[0] ?? "";
  assert.equal(choix.match(/<a /g)?.length, 3);
  assert.equal(choix.match(/aria-current="page"/g)?.length, 1);
  assert.match(choix, /<a [^>]*aria-current="page"[^>]*>Mises à l’enquête<\/a>/);
  assert.ok(choix.includes(`href="${debut}${filtres}"`));
  assert.ok(choix.includes(`href="${debut}&type=appel_offres${filtres}"`));
  assert.doesNotMatch(choix, /apres=|[?&]p=|truncate|whitespace-nowrap|overflow-x/);
});

test("une commune reprend au bon rang après le départ d’un avis antérieur à la clé", async () => {
  const { supabase, appels } = session({
    jour: "2026-11-17", total: 5, premier_rang: 2, suite: true, suite_cle: "CLESUITE-456",
    lignes: [ligne(3), ligne(4)], chiffres: chiffres(5),
    commune: { commune: "Genève", canton: "GE", chantiers: 5, termines: 0 },
  });
  const html = renderToStaticMarkup(await ListeCommune({
    supabase, commune: "Genève", canton: "GE", type: "enquete", idChoisi: E1, actives: ACTIVES,
    lien: E1, limite: 2, apresCle: "CLESUITE-123", position: 2,
  }));
  assert.equal(appels.length, 1);
  assert.match(html, /Avis 2 à 3 sur 5/);
  assert.match(html, /apres=CLESUITE-456&amp;p=3"/);
});

test("une commune vide sous filtre ne dit pas qu'aucun chantier n'y est publié", async () => {
  const { supabase } = session({
    jour: "2026-11-17", total: 0, suite: false, lignes: [],
    chiffres: chiffres(0),
    commune: { commune: "Genève", canton: "GE", chantiers: 0, termines: 0 },
  });
  const html = renderToStaticMarkup(await ListeCommune({ supabase, commune: "Genève", canton: "GE", type: "appel_offres", note: 3, idChoisi: null, actives: ACTIVES, lien: "toutes" }));
  assert.match(html, /Aucun appel d’offres à Genève/);
  assert.doesNotMatch(html, /Aucun chantier publié/);
  assert.match(html, /href="\/chantiers\?commune=Gen%C3%A8ve&amp;canton=GE&amp;note=3&amp;entreprise=toutes"[^>]*>Revenir à Tout/);
});

test("les comptes de la commune incluent les fermés récents et les avis des autres pages du même type", async () => {
  const { supabase, appels } = session({
    jour: "2026-11-17", total: 13, suite: true, suite_cle: "suite",
    chiffres: chiffres(2, 4, 3),
    lignes: [
      { ...ligne(3), etape: null, hors_rail: "ecarte", listes: ["ecarte"] },
      { ...ligne(4), etape: null, hors_rail: "clos", listes: ["clos"] },
    ],
    commune: { commune: "Genève", canton: "GE", chantiers: 13, termines: 4 },
  });
  const html = renderToStaticMarkup(await ListeCommune({
    supabase, commune: "Genève", canton: "GE", type: "enquete", idChoisi: E1, actives: ACTIVES, lien: E1,
    limite: 2, apresCle: "cle", position: 2,
  }));
  assert.equal(appels.length, 1);
  assert.equal(appels[0].p_sorte, "enquete");
  assert.equal(appels[0].p_chiffres, true);
  assert.match(html, /13 chantiers, dont 7 terminés sans décision/);
  assert.doesNotMatch(html, />En cours</);
  assert.match(html, /Hors des cinq étapes<\/span><span[^>]*>1 sur 4</);
  assert.match(html, /Terminés, sans décision<\/span><span[^>]*>1 sur 7</);
});
