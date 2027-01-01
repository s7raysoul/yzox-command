import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ListeCommune } from "./commune";

// La liste d'une commune de plus d'avis qu'une page n'en lit : « Voir les suivants » reprend la même commune après la clé de
// suite (jamais les listes par étape, où la commune n'est plus filtrée). Limite abaissée à 2 (le maximum local est 355).

const E1 = "00000000-0000-4000-8000-0000000000e1";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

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
    suite: true,
    suite_cle: "CLESUITE-123",
    lignes: [ligne(1), ligne(2)],
    commune: { commune: "Genève", canton: "GE", chantiers: 3, termines: 0 },
  });
  const html = renderToStaticMarkup(await ListeCommune({ supabase, commune: "Genève", canton: "GE", idChoisi: null, actives: ACTIVES, lien: null, limite: 2 }));
  assert.equal(appels[0].p_limite, 2);
  assert.equal(appels[0].p_apres_cle, undefined);
  assert.match(html, /Voir les suivants/);
  assert.match(html, /href="\/chantiers\?commune=Gen%C3%A8ve&amp;canton=GE&amp;apres=CLESUITE-123&amp;p=2"/);
  assert.doesNotMatch(html, /listes par étape/);
});

test("la page suivante lit après la clé, dit « Avis 3 à 3 sur 3 » et ramène au début ; sans suite, plus de lien", async () => {
  const { supabase, appels } = session({
    jour: "2026-11-17",
    total: 3,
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
  assert.match(html, /Revenir au début/);
  assert.doesNotMatch(html, /Voir les suivants/);
});

test("la commune conserve les filtres jusqu'à la suite ; changer de type enlève la clé et la position", async () => {
  const { supabase, appels } = session({
    jour: "2026-11-17", total: 5, suite: true, suite_cle: "CLESUITE-456", lignes: [ligne(3), ligne(4)],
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

test("une commune vide sous filtre ne dit pas qu'aucun chantier n'y est publié", async () => {
  const { supabase } = session({
    jour: "2026-11-17", total: 0, suite: false, lignes: [],
    commune: { commune: "Genève", canton: "GE", chantiers: 0, termines: 0 },
  });
  const html = renderToStaticMarkup(await ListeCommune({ supabase, commune: "Genève", canton: "GE", type: "appel_offres", note: 3, idChoisi: null, actives: ACTIVES, lien: "toutes" }));
  assert.match(html, /Aucun appel d’offres à Genève/);
  assert.doesNotMatch(html, /Aucun chantier publié/);
  assert.match(html, /href="\/chantiers\?commune=Gen%C3%A8ve&amp;canton=GE&amp;note=3&amp;entreprise=toutes"[^>]*>Revenir à Tout/);
});
