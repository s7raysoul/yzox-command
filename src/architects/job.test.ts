import assert from "node:assert/strict";
import { test } from "node:test";
import { fauxClient } from "@/test/faux-client-architectes";
import { DUREE_MAX_RECHERCHE_MS, RechercheEchouee, coutAuPire, type Consommation, type Dependances, type Rapport } from "./coordonnees";
import { COUPURE_MS, DERNIER_DEPART_MS, MARGE_MS, cherchableLeMatin, runArchitectsJob, sansCollectivites, sansImporteesSansChantier } from "./job";
import { PLAFOND_ATTEINT, PLAFOND_A_ZERO } from "./plafond";
import { phrasePassageArchitectes, phraseRechercheUneFiche } from "./phrases";

// La tâche des architectes et le plafond tenu par la base, sans aucun appel réel : le service d'IA et les pages sont
// remplacés, la base est en mémoire (avec les règles de coordonnees_reserver et coordonnees_solder). Fiches inventées.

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

/** Un service remplacé qui coûte `coutUsd` dollars par recherche (en jetons d'entrée de Sonnet 5.5), après un court délai. */
function service(coutUsd: number, { echoue = false } = {}) {
  let appels = 0;
  let enMemeTemps = 0;
  let auPlus = 0;
  const consomme = (): Consommation => ({ entree: Math.round((coutUsd / 2) * 1_000_000), cacheEcrit: 0, cacheLu: 0, sortie: 0, recherchesWeb: 0, modele: "claude-sonnet-5-5" });
  const deps: Dependances = {
    attendre: async () => undefined,
    localites: new Set(),
    demander: async () => {
      appels++;
      enMemeTemps++;
      auPlus = Math.max(auPlus, enMemeTemps);
      await new Promise((r) => setTimeout(r, 5));
      enMemeTemps--;
      if (echoue) throw new RechercheEchouee("Réponse coupée : recherche trop longue.", consomme());
      return { rapport: RIEN, consomme: consomme() };
    },
    lirePage: async () => "",
  };
  return { deps, appels: () => appels, auPlus: () => auPlus };
}

const depense = (t: Record<string, Ligne[]>) => t.architectes_recherches.reduce((s, r) => s + Number(r.cout_usd), 0);
const toutesSoldees = (t: Record<string, Ligne[]>) => t.architectes_recherches.every((r) => r.etat === "solde");

test("les bornes de temps : la dernière recherche part assez tôt pour être soldée avant la coupure de l'hébergeur", () => {
  assert.equal(COUPURE_MS, 15 * 60_000);
  assert.equal(DUREE_MAX_RECHERCHE_MS, 7 * 60_000);
  assert.equal(DERNIER_DEPART_MS, 7 * 60_000);
  assert.ok(DERNIER_DEPART_MS + DUREE_MAX_RECHERCHE_MS + MARGE_MS <= COUPURE_MS);
});

test("plafond à 0 (le réglage par défaut) : aucune recherche payante ; le matin lit quand même les fiches sans IA (0 $), sans les marquer ; le bouton aussi", async () => {
  const b = fauxClient({ architects: fiches(5) }, { budgetUsd: 0 });
  const s = service(0.1);
  const r = (await runArchitectsJob(b.client, {}, { deps: s.deps, pause: 0 })) as unknown as Record<string, unknown>;
  assert.equal(s.appels(), 0);
  assert.deepEqual([...new Set(b.tables.architectes_recherches.map((l) => `${l.declenchee_par}:${l.cout_usd}`))], ["sans_ia:0"]);
  assert.equal(b.tables.architectes_recherches.length, 5);
  assert.ok(b.tables.architects.every((a) => a.email_checked_at == null), "aucune fiche marquée « cherchée »");
  assert.equal(r.searched, 5);
  assert.equal(r.sansIA, 5);
  assert.equal(r.spentUsd, 0);
  assert.equal(r.remaining, 5);
  assert.ok(String(r.arret).startsWith(PLAFOND_A_ZERO) && /lues sans IA/.test(String(r.arret)));
  assert.match(phrasePassageArchitectes(r as never), /^5 fiches cherchées \(5 sans IA, sans coût ; 0 par l'IA\)/);
  const un = await runArchitectsJob(b.client, { architectId: "a1" }, { deps: s.deps });
  assert.match(phraseRechercheUneFiche(un as never), /0 \$/);
  assert.equal(s.appels(), 0);
  // Le matin suivant (plafond toujours à 0) : les fiches lues sans IA il y a peu ne sont pas relues.
  const avant = b.tables.architectes_recherches.length;
  await runArchitectsJob(b.client, {}, { deps: s.deps, pause: 0 });
  assert.equal(b.tables.architectes_recherches.length, avant);
});

test("plafond 5 $, coût réel simulé : la tâche s'arrête sans dépasser ; chaque recherche est soldée", async () => {
  const b = fauxClient({ architects: fiches(30) }, { budgetUsd: 5 });
  const s = service(0.4);
  const r = (await runArchitectsJob(b.client, {}, { deps: s.deps, pause: 0 })) as unknown as Record<string, number | string>;
  assert.ok(depense(b.tables) <= 5, `dépensé ${depense(b.tables)}`);
  assert.ok(toutesSoldees(b.tables));
  const payantes = b.tables.architectes_recherches.filter((l) => l.declenchee_par === "matin");
  assert.equal(payantes.length, s.appels(), "une ligne par recherche payante");
  // Après le refus du plafond, la suite de la file est lue sans IA (0 $), la fiche refusée comprise.
  assert.equal(b.tables.architectes_recherches.length - payantes.length, 30 - s.appels());
  assert.equal(r.searched, 30);
  assert.equal(r.sansIA, 30 - s.appels());
  // Une recherche ne part que si le reste couvre son coût au pire (1,05 $) : au moins 10 recherches à 0,40 $ (4 $), au plus 12.
  assert.ok(s.appels() >= 10 && s.appels() <= 12, `${s.appels()} recherches`);
  assert.ok(String(r.arret).startsWith(PLAFOND_ATTEINT));
  assert.equal(r.remaining, 30 - s.appels());
  assert.match(phrasePassageArchitectes(r as never), /fiches cherchées \(\d+ sans IA, sans coût ; \d+ par l'IA\).*Dépensé : \d,\d0 \$ ; reste du plafond : \d,\d0 \$\. Le plafond du mois est atteint/);
});

test("trois recherches à la fois au coût au pire : jamais de dépassement, même quand le reste ne couvre plus qu'une recherche", async () => {
  const pire = coutAuPire();
  for (const budget of [1, 1.2, 2.2, 3.15, 5]) {
    const b = fauxClient({ architects: fiches(30) }, { budgetUsd: budget });
    const s = service(pire);
    await runArchitectsJob(b.client, {}, { deps: s.deps, pause: 0 });
    assert.ok(depense(b.tables) <= budget + 1e-9, `plafond ${budget} : dépensé ${depense(b.tables)}`);
    assert.equal(s.appels(), Math.floor(budget / pire + 1e-9), `plafond ${budget}`);
    assert.ok(s.auPlus() <= 3);
  }
  const large = fauxClient({ architects: fiches(9) }, { budgetUsd: 100 });
  const s = service(0.05);
  await runArchitectsJob(large.client, {}, { deps: s.deps, pause: 0 });
  assert.equal(s.appels(), 9);
  assert.equal(s.auPlus(), 3);
});

test("les échecs comptent dans le bilan : leur coût est dépensé", async () => {
  const b = fauxClient({ architects: fiches(3) }, { budgetUsd: 5 });
  const s = service(0.2, { echoue: true });
  const r = (await runArchitectsJob(b.client, {}, { deps: s.deps, pause: 0 })) as unknown as Record<string, number>;
  assert.equal(r.failed, 3);
  assert.equal(r.searched, 3);
  assert.equal(Math.round(r.spentUsd * 100) / 100, 0.6);
  assert.ok(toutesSoldees(b.tables));
  const payantes = b.tables.architectes_recherches.filter((l) => l.declenchee_par === "matin");
  assert.equal(payantes.length, 3);
  assert.equal(payantes.every((l) => l.resultat === "echec"), true);
  // Après chaque échec, l'essai sans IA est noté à 0 $ (la fiche n'est pas marquée « cherchée »).
  assert.equal(b.tables.architectes_recherches.filter((l) => l.declenchee_par === "sans_ia" && l.cout_usd === 0).length, 3);
});

test("un solde impossible arrête le passage ; la ligne reste comptée au pire", async () => {
  const b = fauxClient({ architects: fiches(6) }, { budgetUsd: 100 });
  b.refuserRpc = (nom) => (nom === "coordonnees_solder" ? { code: "57014", message: "délai" } : null);
  const s = service(0.05);
  const avant = console.error;
  console.error = () => undefined;
  try {
    const r = (await runArchitectsJob(b.client, {}, { deps: s.deps, pause: 0 })) as unknown as Record<string, unknown>;
    assert.match(String(r.arret), /n'a pas pu être enregistré/);
  } finally {
    console.error = avant;
  }
  assert.ok(s.appels() <= 3, "au plus les recherches déjà parties");
  assert.ok(b.tables.architectes_recherches.every((l) => l.etat === "en_cours" && l.cout_usd === coutAuPire()));
});

test("plus le temps : aucune recherche ne part après le dernier départ", async () => {
  const b = fauxClient({ architects: fiches(3) }, { budgetUsd: 5 });
  const s = service(0.05);
  const r = (await runArchitectsJob(b.client, {}, { deps: s.deps, pause: 0, maintenant: () => Date.now() - DERNIER_DEPART_MS - 1 })) as unknown as Record<string, unknown>;
  assert.equal(s.appels(), 0);
  assert.match(String(r.arret), /temps du passage/);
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

test("les fiches importées du registre sans chantier ne sont pas cherchées le matin ; avec un chantier, elles le sont", async () => {
  assert.equal(cherchableLeMatin({ origine: "annuaire", chantiers: 0 }), false);
  assert.equal(cherchableLeMatin({ origine: "annuaire", chantiers: 1 }), true);
  assert.equal(cherchableLeMatin({ origine: "avis", chantiers: 0 }), true);
  assert.equal(cherchableLeMatin({ origine: "main" }), true);
  assert.equal(sansImporteesSansChantier([{ origine: "annuaire", chantiers: 0 }, { origine: "main", chantiers: 0 }] as never).horsMatin, 1);
  // a1, a2 : importées sans chantier ; a3 : importée avec un chantier ; a4 : citée par un avis.
  const liste = fiches(4, (i) => (i < 3 ? { origine: "annuaire" } : { origine: "avis" }));
  const b = fauxClient({ architects: liste, projects: [{ id: "p1", architect_id: "a3" }] }, { budgetUsd: 5 });
  const s = service(0.01);
  const r = (await runArchitectsJob(b.client, {}, { deps: s.deps, pause: 0 })) as unknown as Record<string, number>;
  assert.equal(s.appels(), 2);
  assert.deepEqual(b.tables.architectes_recherches.map((l) => l.architect_id).sort(), ["a3", "a4"]);
  assert.equal(r.horsMatin, 2);
  // Les deux importées sans chantier ne comptent pas comme « en attente ».
  assert.equal(r.remaining, 0);
});

test("le bouton d'une fiche : « bouton » au registre ; un échec est dit simplement ; la phrase dit ce qui a été trouvé", async () => {
  const b = fauxClient({ architects: fiches(1) }, { budgetUsd: 5 });
  const s = service(0.02);
  const r = await runArchitectsJob(b.client, { architectId: "a1" }, { deps: s.deps });
  assert.equal(s.appels(), 1);
  assert.equal(b.tables.architectes_recherches[0].declenchee_par, "bouton");
  assert.match(phraseRechercheUneFiche(r as never), /^Aucune coordonnée vérifiée\./);
  const e = fauxClient({ architects: fiches(1) }, { budgetUsd: 5 });
  const echec = await runArchitectsJob(e.client, { architectId: "a1" }, { deps: service(0.02, { echoue: true }).deps });
  assert.equal(phraseRechercheUneFiche(echec as never), "La recherche a échoué : Réponse coupée : recherche trop longue.");
  assert.equal(phraseRechercheUneFiche({ found: true, email: "info@atelier.invalid", foundPhone: true, phone: "026 000 12 34", filled: 2 }), "Trouvé : e-mail info@atelier.invalid, téléphone 026 000 12 34. 2 lettres complétées.");
});

test("les phrases s'accordent au singulier", () => {
  assert.equal(phrasePassageArchitectes({ searched: 0, linked: 1 }), "1 projet relié à son architecte ; aucune coordonnée à chercher.");
  assert.equal(phrasePassageArchitectes({ searched: 0, linked: 3 }), "3 projets reliés à leur architecte ; aucune coordonnée à chercher.");
  assert.match(phrasePassageArchitectes({ searched: 1, found: 1, foundPhone: 1, nothing: 0, failed: 1, filled: 1, remaining: 1, spentUsd: 0.1 }), /^1 fiche cherchée : 1 e-mail trouvé, 1 téléphone trouvé, 0 sans rien, 1 échec\. 1 lettre complétée\..*1 fiche encore en attente\.$/);
});

test("le plafond dans la pratique : le cas de l'essai (4 $, 0,074 $ par fiche) va au bout ; sous trois fois le coût au pire, une recherche à la fois", async () => {
  // L'essai du 4.12.2026 s'était arrêté avec 1,92 $ de reste : trois réservations refusées ensemble.
  const b = fauxClient({ architects: fiches(30) }, { budgetUsd: 4 });
  const s = service(0.074);
  const r = (await runArchitectsJob(b.client, {}, { deps: s.deps, pause: 0 })) as unknown as Record<string, unknown>;
  assert.equal(s.appels(), 30);
  assert.equal(r.arret, undefined);
  // Un plafond court : le passage finit une par une et ne s'arrête que sur un refus seul ; jamais au-delà du plafond.
  const c = fauxClient({ architects: fiches(30) }, { budgetUsd: 3 });
  const sc = service(0.5);
  const rc = (await runArchitectsJob(c.client, {}, { deps: sc.deps, pause: 0 })) as unknown as Record<string, unknown>;
  assert.ok(depense(c.tables) <= 3 + 1e-9);
  // 3 $ : une recherche part tant qu'il reste 1,35 $ (le coût au pire depuis la v4.13) ; à 0,50 $ chacune, 4 recherches (2 $),
  // puis 1 $ de reste : refus seul.
  assert.equal(sc.appels(), 4);
  assert.ok(String(rc.arret).startsWith(PLAFOND_ATTEINT));
  assert.ok(sc.auPlus() <= 3);
});

test("plafond sous le coût au pire : aucune recherche, et le passage s'arrête (pas d'attente sans fin pendant l'étape sans IA)", async () => {
  const b = fauxClient({ architects: fiches(6) }, { budgetUsd: 1.0 });
  const c = b.client as unknown as { rpc: (nom: string, args?: Record<string, unknown>) => Promise<unknown> };
  const rpc = c.rpc.bind(c);
  let reservations = 0;
  c.rpc = async (nom, args) => {
    if (nom === "coordonnees_reserver") reservations++;
    return rpc(nom, args);
  };
  const s = service(0.5);
  // L'étape sans IA prend un peu de temps (pages essayées) avant chaque réservation.
  const deps: Dependances = { ...s.deps, lirePageAvecAdresse: () => new Promise((_, ko) => setTimeout(() => ko(new Error("introuvable")), 2)) };
  const r = (await runArchitectsJob(b.client, {}, { deps, pause: 0 })) as unknown as Record<string, unknown>;
  assert.equal(s.appels(), 0);
  assert.ok(String(r.arret).startsWith(PLAFOND_ATTEINT));
  assert.ok(reservations <= 6, `${reservations} réservations`);
});

test("deux réservations refusées ne se relancent pas l'une l'autre pendant qu'une recherche tourne (cinquième relecture)", async () => {
  // Reste pour une seule recherche à la fois, trois recherches parallèles, une recherche lente, des réservations aux délais
  // inégaux : sans la garde, les deux refusées se réveillaient en boucle (une centaine de réservations pour trois recherches).
  const b = fauxClient({ architects: fiches(6) }, { budgetUsd: 1.6 });
  const c = b.client as unknown as { rpc: (nom: string, args?: Record<string, unknown>) => Promise<unknown> };
  const rpc = c.rpc.bind(c);
  let reservations = 0;
  let k = 0;
  c.rpc = async (nom, args) => {
    if (nom === "coordonnees_reserver") {
      reservations++;
      await new Promise((r) => setTimeout(r, 10 + (k++ % 3) * 7));
    }
    return rpc(nom, args);
  };
  let appels = 0;
  const deps: Dependances = {
    attendre: async () => undefined,
    localites: new Set(),
    lirePage: async () => "",
    demander: async () => {
      appels++;
      await new Promise((r) => setTimeout(r, 400));
      return { rapport: RIEN, consomme: { entree: 50_000, cacheEcrit: 0, cacheLu: 0, sortie: 0, recherchesWeb: 0, modele: "claude-sonnet-5-5" } };
    },
  };
  await runArchitectsJob(b.client, {}, { deps, pause: 0 });
  assert.ok(appels >= 1);
  assert.ok(reservations <= appels * 3 + 6, `${reservations} réservations pour ${appels} recherches`);
  assert.ok(toutesSoldees(b.tables));
});

test("les phrases d'une fiche (v4.13) : ce qui a été essayé, les propositions, « Voir sur Google »", () => {
  assert.equal(
    phraseRechercheUneFiche({ found: false, essais: { sitesEssayes: ["zorglub.ch", "zorglub-sa.ch"], site: null, pagesLues: 0, ia: { recherches: 2, pages: 1 } }, propositions: 2 }),
    "Aucune coordonnée vérifiée. Adresses du site essayées : zorglub.ch, zorglub-sa.ch (aucune ne porte le nom et la localité). L'IA a cherché : 2 recherches web, 1 page ouverte. 2 coordonnées trouvées, à vérifier sur la fiche. Vous pouvez aussi la chercher vous-même : « Voir sur Google » sur la fiche.",
  );
  assert.equal(
    phraseRechercheUneFiche({ found: true, email: "info@zorglub.invalid", foundPhone: true, phone: "026 000 12 34", sansIA: true }),
    "Trouvé : e-mail info@zorglub.invalid, téléphone 026 000 12 34. Lu sur le site du bureau, sans IA ni coût.",
  );
  assert.equal(
    phraseRechercheUneFiche({ found: false, skipped: "Le plafond est à 0 $ : rien ne part.", essais: { sitesEssayes: ["zorglub.ch"], site: null, pagesLues: 0 } }),
    "Le plafond est à 0 $ : rien ne part. Adresse du site essayée : zorglub.ch (elle ne porte pas le nom et la localité). Vous pouvez aussi la chercher vous-même : « Voir sur Google » sur la fiche.",
  );
  assert.equal(phraseRechercheUneFiche({ found: false, skipped: "Recherche déjà faite il y a moins de 90 jours." }), "Recherche déjà faite il y a moins de 90 jours.");
});

test("bilan du matin : une fiche refusée une fois par le plafond (pendant qu'une autre tourne), puis cherchée par l'IA, compte une seule fois", async () => {
  // Reste pour une seule recherche à la fois : la seconde fiche est d'abord refusée (son étape sans IA notée), puis reprise.
  const b = fauxClient({ architects: fiches(2) }, { budgetUsd: 2 });
  const s = service(0.3);
  const r = (await runArchitectsJob(b.client, {}, { deps: s.deps, pause: 0 })) as unknown as Record<string, number>;
  assert.equal(r.searched, 2, "deux fiches, comptées une fois chacune");
  assert.equal(r.searched, s.appels() + r.sansIA);
});
