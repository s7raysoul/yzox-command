import assert from "node:assert/strict";
import { test } from "node:test";
import { fauxClient } from "@/test/faux-client-architectes";
import { coutAuPire, type Consommation, type Dependances, type Rapport } from "./coordonnees";
import { runArchitectsJob, sansCollectivites } from "./job";
import { PLAFOND_ATTEINT, PLAFOND_A_ZERO, Plafond } from "./plafond";
import { phrasePassageArchitectes, phraseRechercheUneFiche } from "./phrases";

// La tâche des architectes et le plafond, sans aucun appel réel : le service d'IA et les pages sont remplacés, la base est en
// mémoire. Fiches inventées.

type Ligne = Record<string, unknown>;

const fiches = (n: number, plus: (i: number) => Ligne = () => ({})): Ligne[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `a${i + 1}`,
    name: `Atelier Essai ${i + 1} SA`,
    nature: "bureau",
    bureau_id: null,
    address: "1700 Fribourg",
    canton: "FR",
    email: null,
    phone: null,
    website: null,
    email_checked_at: null,
    ne_plus_contacter: false,
    ...plus(i),
  }));

const RIEN: Rapport = {
  email: null,
  email_source_url: null,
  email_source_type: null,
  email_confidence: "faible",
  telephone: null,
  telephone_source_url: null,
  telephone_source_type: null,
  telephone_confidence: "faible",
  website: null,
  coordonnees_privees: false,
  note: "Rien trouvé.",
};

/** Un service remplacé qui coûte `cout` dollars par recherche (en jetons d'entrée de Sonnet 5.5), après un court délai. */
function service(coutUsd: number) {
  let appels = 0;
  let enMemeTemps = 0;
  let auPlus = 0;
  const consomme: Consommation = { entree: Math.round((coutUsd / 2) * 1_000_000), cacheEcrit: 0, cacheLu: 0, sortie: 0, recherchesWeb: 0, modele: "claude-sonnet-5-5" };
  const deps: Dependances = {
    demander: async () => {
      appels++;
      enMemeTemps++;
      auPlus = Math.max(auPlus, enMemeTemps);
      await new Promise((r) => setTimeout(r, 5));
      enMemeTemps--;
      return { rapport: RIEN, consomme };
    },
    lirePage: async () => "",
  };
  return { deps, appels: () => appels, auPlus: () => auPlus };
}

const depense = (t: Record<string, Ligne[]>) => t.architectes_recherches.reduce((s, r) => s + Number(r.cout_usd), 0);

test("plafond à 0 (le réglage par défaut) : aucune recherche ne part, le résultat le dit", async () => {
  const b = fauxClient({ architects: fiches(5) }, { budgetUsd: 0 });
  const s = service(0.1);
  const r = await runArchitectsJob(b.client, {}, { deps: s.deps, pause: 0 });
  assert.equal(s.appels(), 0);
  assert.equal(b.tables.architectes_recherches.length, 0);
  assert.equal((r as { searched: number }).searched, 0);
  assert.equal((r as { arret?: string }).arret, PLAFOND_A_ZERO);
  assert.equal(phrasePassageArchitectes(r as never), PLAFOND_A_ZERO);
  // Le bouton d'une fiche aussi.
  const un = await runArchitectsJob(b.client, { architectId: "a1" }, { deps: s.deps });
  assert.equal((un as { skipped?: string }).skipped, PLAFOND_A_ZERO);
  assert.equal(s.appels(), 0);
});

test("plafond 5 $, coût réel simulé : la tâche s'arrête sans dépasser ; une ligne au registre par recherche", async () => {
  const b = fauxClient({ architects: fiches(30) }, { budgetUsd: 5 });
  const s = service(0.4);
  const r = (await runArchitectsJob(b.client, {}, { deps: s.deps, pause: 0 })) as unknown as Record<string, number | string>;
  assert.ok(depense(b.tables) <= 5, `dépensé ${depense(b.tables)}`);
  assert.equal(b.tables.architectes_recherches.length, s.appels(), "une ligne par recherche");
  assert.equal(r.searched, s.appels());
  // 5 $ / 0,40 $ = 12 recherches ; la dernière n'est lancée que si le reste couvre encore son coût au pire (0,51 $).
  assert.ok(s.appels() >= 11 && s.appels() <= 12, `${s.appels()} recherches`);
  assert.equal(r.arret, PLAFOND_ATTEINT);
  assert.equal(r.remaining, 30 - s.appels());
  assert.match(phrasePassageArchitectes(r as never), /fiches cherchées.*Dépensé : 4,[48]0 \$ ; reste du plafond : 0,[26]0 \$\. Le plafond du mois est atteint/);
});

test("trois recherches à la fois au coût au pire : jamais de dépassement, même quand le reste ne couvre plus qu'une recherche", async () => {
  const pire = coutAuPire();
  for (const budget of [1, 1.2, 1.53, 2, 5]) {
    const b = fauxClient({ architects: fiches(30) }, { budgetUsd: budget });
    const s = service(pire);
    await runArchitectsJob(b.client, {}, { deps: s.deps, pause: 0 });
    assert.ok(depense(b.tables) <= budget + 1e-9, `plafond ${budget} : dépensé ${depense(b.tables)}`);
    assert.equal(s.appels(), Math.floor(budget / pire + 1e-9), `plafond ${budget}`);
    assert.ok(s.auPlus() <= 3);
  }
  // Un plafond large : trois à la fois.
  const large = fauxClient({ architects: fiches(9) }, { budgetUsd: 100 });
  const s = service(0.05);
  await runArchitectsJob(large.client, {}, { deps: s.deps, pause: 0 });
  assert.equal(s.appels(), 9);
  assert.equal(s.auPlus(), 3);
});

test("le plafond réserve : deux réservations quand le reste n'en couvre qu'une, la seconde attend la première", async () => {
  let reste = 1;
  const p = new Plafond(0.51, async () => ({ budget_usd: 5, depense_usd: 5 - reste, reste_usd: reste, recherches: 0 }));
  const r1 = await p.reserver();
  const r2 = await p.reserver();
  assert.ok("liberer" in r1);
  assert.deepEqual(r2, { refus: PLAFOND_ATTEINT });
  const attente = p.quandLibre();
  reste = 0.8;
  (r1 as { liberer: () => void }).liberer();
  await attente;
  assert.ok("liberer" in (await p.reserver()));
  // Plafond illisible : rien ne part.
  const illisible = new Plafond(0.51, async () => null);
  assert.ok("refus" in (await illisible.reserver()));
});

test("les collectivités (« Commune de … ») sont écartées de la file et comptées ; elles ne sont jamais cherchées", async () => {
  const liste = fiches(4, (i) => (i < 2 ? { name: ["Commune de Gibloux", "Ville de Fribourg"][i], nature: null } : {}));
  assert.equal(sansCollectivites(liste.map((f) => ({ ...f, manque: [], rang: "activite", lettres_en_attente: 0 })) as never).ecartees, 2);
  const b = fauxClient({ architects: liste }, { budgetUsd: 5 });
  const s = service(0.01);
  const r = (await runArchitectsJob(b.client, {}, { deps: s.deps, pause: 0 })) as unknown as Record<string, number>;
  assert.equal(s.appels(), 2);
  assert.equal(r.ecartees, 2);
  assert.equal(r.remaining, 0);
  assert.deepEqual(b.tables.architectes_recherches.map((l) => l.architect_id).sort(), ["a3", "a4"]);
});

test("le bouton d'une fiche : une recherche réservée sur le plafond, « bouton » au registre ; la phrase dit ce qui a été trouvé", async () => {
  const b = fauxClient({ architects: fiches(1) }, { budgetUsd: 5 });
  const s = service(0.02);
  const r = await runArchitectsJob(b.client, { architectId: "a1" }, { deps: s.deps });
  assert.equal(s.appels(), 1);
  assert.equal(b.tables.architectes_recherches[0].declenchee_par, "bouton");
  assert.match(phraseRechercheUneFiche(r as never), /^Aucune coordonnée officielle trouvée\./);
  assert.equal(phraseRechercheUneFiche({ found: true, email: "info@atelier.invalid", foundPhone: true, phone: "026 000 12 34", filled: 2 }), "Trouvé : e-mail info@atelier.invalid, téléphone 026 000 12 34. 2 lettres complétées.");
});
