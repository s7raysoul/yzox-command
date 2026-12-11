import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { test } from "node:test";
import { creerFile, enDernier, estUnAppelDeFonction, fetchParLaFile, fileDuServeur, FONCTIONS_QUI_LISENT, LECTURES_LOURDES_A_LA_FOIS, nomDeLaFonction, RANG, rangDeLAppel } from "./file-lectures";

// La file des lectures lourdes : une à la fois, dans l'ordre, et jamais bloquée.

/** Une tâche qu'on termine à la main : sa promesse, et de quoi la réussir ou la faire échouer. */
function tacheTenue<T = string>() {
  let reussir!: (v: T) => void;
  let echouer!: (e: unknown) => void;
  const promesse = new Promise<T>((res, rej) => {
    reussir = res;
    echouer = rej;
  });
  return { promesse, reussir, echouer };
}

/** Laisse passer les suites de promesses en attente. */
const souffler = () => new Promise<void>((r) => setImmediate(r));

test("une seule lecture lourde à la fois, par défaut", () => {
  assert.equal(LECTURES_LOURDES_A_LA_FOIS, 1);
});

test("les tâches partent une par une, dans l'ordre des demandes", async () => {
  const file = creerFile();
  const parties: string[] = [];
  let enMemeTemps = 0;
  let maximum = 0;
  const tenues = ["a", "b", "c", "d"].map((nom) => ({ nom, ...tacheTenue() }));
  const rendus = tenues.map((t) =>
    file.passer(async () => {
      parties.push(t.nom);
      enMemeTemps += 1;
      maximum = Math.max(maximum, enMemeTemps);
      try {
        return await t.promesse;
      } finally {
        enMemeTemps -= 1;
      }
    }),
  );
  await souffler();
  // Seule la première est partie ; les trois autres attendent.
  assert.deepEqual(parties, ["a"]);
  assert.deepEqual(file.etat(), { enCours: 1, enAttente: 3 });
  // On les termine dans le désordre : l'ordre de départ reste celui des demandes.
  tenues[2].reussir("C");
  tenues[3].reussir("D");
  await souffler();
  assert.deepEqual(parties, ["a"]);
  tenues[0].reussir("A");
  await souffler();
  assert.deepEqual(parties, ["a", "b"]);
  tenues[1].reussir("B");
  assert.deepEqual(await Promise.all(rendus), ["A", "B", "C", "D"]);
  assert.deepEqual(parties, ["a", "b", "c", "d"]);
  assert.equal(maximum, 1);
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("une tâche qui échoue rend sa place, et son erreur arrive à celui qui l'a demandée", async () => {
  const file = creerFile();
  const premiere = tacheTenue();
  const a = file.passer(() => premiere.promesse);
  const b = file.passer(async () => "suivante");
  premiere.echouer(new Error("coupée par la base"));
  await assert.rejects(a, /coupée par la base/);
  assert.equal(await b, "suivante");
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("une tâche qui lève tout de suite (sans promesse) rend aussi sa place", async () => {
  const file = creerFile();
  const a = file.passer(() => {
    throw new Error("adresse illisible");
  });
  await assert.rejects(a, /adresse illisible/);
  assert.equal(await file.passer(async () => "suivante"), "suivante");
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("une demande annulée pendant l'attente quitte la file sans jamais partir", async () => {
  const file = creerFile();
  const premiere = tacheTenue();
  const a = file.passer(() => premiere.promesse);
  const annulation = new AbortController();
  let partie = false;
  const b = file.passer(async () => {
    partie = true;
    return "b";
  }, annulation.signal);
  const c = file.passer(async () => "c");
  assert.deepEqual(file.etat(), { enCours: 1, enAttente: 2 });
  annulation.abort(new Error("page quittée"));
  await assert.rejects(b, /page quittée/);
  assert.deepEqual(file.etat(), { enCours: 1, enAttente: 1 });
  premiere.reussir("a");
  assert.equal(await a, "a");
  assert.equal(await c, "c");
  assert.equal(partie, false);
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("une demande déjà annulée ne prend pas de place", async () => {
  const file = creerFile();
  let partie = false;
  await assert.rejects(
    file.passer(async () => {
      partie = true;
    }, AbortSignal.abort(new Error("déjà annulée"))),
    /déjà annulée/,
  );
  assert.equal(partie, false);
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("une tâche annulée pendant son appel rend sa place quand l'appel lève", async () => {
  const file = creerFile();
  const annulation = new AbortController();
  const a = file.passer(
    () => new Promise<string>((_, rej) => annulation.signal.addEventListener("abort", () => rej(annulation.signal.reason))),
    annulation.signal,
  );
  const b = file.passer(async () => "b");
  annulation.abort(new Error("annulée en route"));
  await assert.rejects(a, /annulée en route/);
  assert.equal(await b, "b");
});

test("une réponse qui ne vient jamais ne bloque pas la file : la place est rendue d'office", async () => {
  const file = creerFile({ placeMaxMs: 20 });
  const jamais = tacheTenue();
  const a = file.passer(() => jamais.promesse);
  const debut = Date.now();
  assert.equal(await file.passer(async () => "suivante"), "suivante");
  assert.ok(Date.now() - debut >= 15, "la suivante attend la fin du délai de la place");
  // La tâche en retard finit quand même, sans rendre une place qu'elle n'a plus.
  jamais.reussir("en retard");
  assert.equal(await a, "en retard");
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("avec deux places, deux tâches au plus en même temps", async () => {
  const file = creerFile({ aLaFois: 2 });
  let enMemeTemps = 0;
  let maximum = 0;
  await Promise.all(
    Array.from({ length: 7 }, () =>
      file.passer(async () => {
        enMemeTemps += 1;
        maximum = Math.max(maximum, enMemeTemps);
        await souffler();
        enMemeTemps -= 1;
      }),
    ),
  );
  assert.equal(maximum, 2);
});

test("seuls les appels de fonctions de la base passent par la file", () => {
  assert.equal(estUnAppelDeFonction("https://x.supabase.co/rest/v1/rpc/chantiers_page"), true);
  assert.equal(estUnAppelDeFonction(new URL("http://127.0.0.1:54321/rest/v1/rpc/day_counts?select=*")), true);
  assert.equal(estUnAppelDeFonction(new Request("https://x.supabase.co/rest/v1/rpc/tour_du_jour", { method: "POST" })), true);
  assert.equal(estUnAppelDeFonction("https://x.supabase.co/rest/v1/companies?select=id"), false);
  assert.equal(estUnAppelDeFonction("https://x.supabase.co/auth/v1/user"), false);
  assert.equal(estUnAppelDeFonction("https://x.supabase.co/storage/v1/object/plans/a.pdf"), false);
});

test("le fetch enveloppé : les fonctions une par une, les tables sans attendre, les mêmes arguments", async () => {
  const appels: { adresse: string; init?: RequestInit }[] = [];
  const tenues = new Map<string, ReturnType<typeof tacheTenue<Response>>>();
  const base: typeof fetch = (input, init) => {
    const adresse = String(input);
    appels.push({ adresse, init });
    const t = tacheTenue<Response>();
    tenues.set(adresse, t);
    return t.promesse;
  };
  const f = fetchParLaFile(creerFile(), base);
  const init = { method: "POST", body: "{}" };
  const chiffres = f("https://x/rest/v1/rpc/chantiers_chiffres", init);
  const page = f("https://x/rest/v1/rpc/chantiers_page", init);
  const table = f("https://x/rest/v1/companies?select=id");
  await souffler();
  // La seconde fonction attend la première ; la table est partie sans attendre.
  assert.deepEqual(appels.map((a) => a.adresse), ["https://x/rest/v1/rpc/chantiers_chiffres", "https://x/rest/v1/companies?select=id"]);
  assert.equal(appels[0].init, init);
  tenues.get("https://x/rest/v1/companies?select=id")!.reussir(new Response("[]"));
  assert.equal(await (await table).text(), "[]");
  // Une réponse d'erreur de la base (500, délai dépassé) rend la place comme une autre.
  tenues.get("https://x/rest/v1/rpc/chantiers_chiffres")!.reussir(new Response('{"code":"57014"}', { status: 500 }));
  assert.equal((await chiffres).status, 500);
  await souffler();
  assert.equal(appels.length, 3);
  tenues.get("https://x/rest/v1/rpc/chantiers_page")!.reussir(new Response("{}"));
  assert.equal((await page).status, 200);
});

test("le fetch enveloppé : un appel de fonction annulé pendant l'attente ne part pas", async () => {
  const parties: string[] = [];
  const premier = tacheTenue<Response>();
  const base: typeof fetch = (input) => {
    parties.push(String(input));
    return parties.length === 1 ? premier.promesse : Promise.resolve(new Response("{}"));
  };
  const f = fetchParLaFile(creerFile(), base);
  const a = f("https://x/rest/v1/rpc/a");
  const annulation = new AbortController();
  const b = f("https://x/rest/v1/rpc/b", { signal: annulation.signal });
  annulation.abort(new Error("annulé"));
  await assert.rejects(b, /annulé/);
  premier.reussir(new Response("{}"));
  await a;
  assert.deepEqual(parties, ["https://x/rest/v1/rpc/a"]);
});

test("la file du serveur est la même partout dans un processus", () => {
  assert.equal(fileDuServeur(), fileDuServeur());
});

// ——— Les lectures « en dernier » (la pastille de l'icône, « Aussi à faire ») ———

test("les lectures « en dernier » passent après toutes celles de l'écran, sans couper celle qui est partie", async () => {
  const file = creerFile();
  const parties: string[] = [];
  const premiere = tacheTenue();
  const tache = (nom: string) => async () => {
    parties.push(nom);
    return nom;
  };
  const enCours = file.passer(async () => {
    parties.push("à trier");
    return premiere.promesse;
  });
  const rendus = [
    file.passer(tache("pastille"), null, RANG.enDernier),
    file.passer(tache("lettres")),
    file.passer(tache("aussi à faire"), null, RANG.enDernier),
    file.passer(tache("gardés"), null, RANG.lecture),
  ];
  await souffler();
  assert.deepEqual(parties, ["à trier"]);
  assert.deepEqual(file.etat(), { enCours: 1, enAttente: 4 });
  premiere.reussir("fin");
  await Promise.all([enCours, ...rendus]);
  assert.deepEqual(parties, ["à trier", "lettres", "gardés", "pastille", "aussi à faire"]);
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("une lecture « en dernier » arrivée la première laisse un court instant à celles de l'écran pour passer devant", async () => {
  const file = creerFile({ attenteEnDernierMs: 30 });
  const parties: string[] = [];
  const debut = Date.now();
  // La pastille (mise en page) arrive avant la première lecture de la page : elle ne part pas tout de suite.
  const pastille = file.passer(async () => {
    parties.push("pastille");
  }, null, RANG.enDernier);
  await souffler();
  assert.equal(parties.length, 0);
  const page = file.passer(async () => {
    parties.push("à trier");
  });
  await Promise.all([pastille, page]);
  assert.deepEqual(parties, ["à trier", "pastille"]);
  // Seule, elle part après l'instant d'attente : jamais bloquée.
  const seule = file.passer(async () => "seule", null, RANG.enDernier);
  assert.equal(await seule, "seule");
  assert.ok(Date.now() - debut >= 25);
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("une lecture « en dernier » annulée pendant l'attente quitte son rang", async () => {
  const file = creerFile();
  const premiere = tacheTenue();
  const a = file.passer(() => premiere.promesse);
  const annulation = new AbortController();
  const b = file.passer(async () => "b", annulation.signal, RANG.enDernier);
  annulation.abort(new Error("quittée"));
  await assert.rejects(b, /quittée/);
  assert.deepEqual(file.etat(), { enCours: 1, enAttente: 0 });
  premiere.reussir("a");
  await a;
});

test("le fetch enveloppé : ce qui est lancé dans enDernier (même après une attente) part après les lectures de l'écran", async () => {
  const parties: string[] = [];
  const premier = tacheTenue<Response>();
  const base: typeof fetch = (input) => {
    parties.push(String(input).split("/rpc/")[1]);
    return parties.length === 1 ? premier.promesse : Promise.resolve(new Response("{}"));
  };
  const f = fetchParLaFile(creerFile(), base);
  const u = (nom: string) => `https://x/rest/v1/rpc/${nom}`;
  const appels = [
    f(u("chantiers_page")),
    enDernier(async () => {
      await souffler();
      return f(u("day_counts"));
    }),
    enDernier(() => f(u("attestations_a_renouveler"))),
    f(u("lettres_et_offres")),
    f(u("tour_du_jour")),
  ];
  await souffler();
  await souffler();
  assert.deepEqual(parties, ["chantiers_page"]);
  premier.reussir(new Response("{}"));
  await Promise.all(appels);
  assert.deepEqual(parties, ["chantiers_page", "lettres_et_offres", "tour_du_jour", "attestations_a_renouveler", "day_counts"]);
});

test("la place se libère avec seulement des lectures « en dernier » en attente : la suite de l'écran, demandée un instant après, passe devant", async () => {
  const file = creerFile({ attenteEnDernierMs: 30 });
  const parties: string[] = [];
  const nouveau = tacheTenue();
  const tache = (nom: string) => async () => {
    parties.push(nom);
  };
  // Chantiers : Nouveau part ; la pastille attend ; les étapes ne sont demandées qu'une fois les nombres de Nouveau reçus.
  const premiere = file.passer(async () => {
    parties.push("nouveau");
    return nouveau.promesse;
  });
  const pastille = file.passer(tache("pastille"), null, RANG.enDernier);
  const decomptes = file.passer(tache("décomptes"), null, RANG.enDernier);
  nouveau.reussir("nombres");
  await premiere;
  await souffler();
  assert.deepEqual(parties, ["nouveau"], "la pastille ne part pas à la seconde où la place se libère");
  const gardes = file.passer(tache("gardés"));
  await Promise.all([gardes, pastille, decomptes]);
  // Les « en dernier » s'enchaînent ensuite sans nouvelle attente.
  assert.deepEqual(parties, ["nouveau", "gardés", "pastille", "décomptes"]);
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("d'un chargement à l'autre : après des lectures « en dernier », la suivante attend de nouveau que l'écran passe devant", async () => {
  const file = creerFile({ attenteEnDernierMs: 30 });
  const parties: string[] = [];
  const tache = (nom: string) => async () => {
    parties.push(nom);
  };
  // Premier chargement : il finit par ses lectures « en dernier ».
  await Promise.all([file.passer(tache("à trier 1")), file.passer(tache("pastille 1"), null, RANG.enDernier), file.passer(tache("aussi à faire 1"), null, RANG.enDernier)]);
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
  // Second chargement : « Aussi à faire » est demandé un instant avant « À trier », qui passe pourtant devant.
  const aussi = file.passer(tache("aussi à faire 2"), null, RANG.enDernier);
  await souffler();
  const trier = file.passer(tache("à trier 2"));
  await Promise.all([aussi, trier]);
  assert.deepEqual(parties, ["à trier 1", "pastille 1", "aussi à faire 1", "à trier 2", "aussi à faire 2"]);
});

// ——— Les gestes passent devant les lectures ———

test("un geste passe devant les lectures qui attendent (celles de l'écran comme « Aussi à faire » et la pastille), sans couper celle qui est partie", async () => {
  const file = creerFile({ attenteEnDernierMs: 20 });
  const parties: string[] = [];
  const premiere = tacheTenue();
  const tache = (nom: string) => async () => {
    parties.push(nom);
    return nom;
  };
  const enCours = file.passer(async () => {
    parties.push("lecture en cours");
    return premiere.promesse;
  });
  const rendus = [
    file.passer(tache("pastille"), null, RANG.enDernier),
    file.passer(tache("lettres")),
    file.passer(tache("aussi à faire"), null, RANG.enDernier),
    file.passer(tache("gardés"), null, RANG.lecture),
    file.passer(tache("garder ce chantier"), null, RANG.geste),
    file.passer(tache("écarter ce chantier"), null, RANG.geste),
  ];
  await souffler();
  assert.deepEqual(parties, ["lecture en cours"], "la lecture partie n'est pas coupée");
  premiere.reussir("fin");
  await Promise.all([enCours, ...rendus]);
  // Les gestes d'abord (dans leur ordre), puis les lectures de l'écran, puis celles demandées « en dernier ».
  assert.deepEqual(parties, ["lecture en cours", "garder ce chantier", "écarter ce chantier", "lettres", "gardés", "pastille", "aussi à faire"]);
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("un geste n'attend jamais derrière les lectures « en dernier » : ni celles qui attendent, ni leur instant d'attente", async () => {
  const file = creerFile({ attenteEnDernierMs: 40 });
  const parties: string[] = [];
  const tache = (nom: string) => async () => {
    parties.push(nom);
  };
  // Seules des lectures « en dernier » attendent (la place est libre, elles laissent passer un instant) : le geste part tout de suite.
  const dernieres = [file.passer(tache("aussi à faire"), null, RANG.enDernier), file.passer(tache("pastille"), null, RANG.enDernier)];
  const debut = Date.now();
  await file.passer(tache("garder ce chantier"), null, RANG.geste);
  assert.ok(Date.now() - debut < 30, "le geste n'attend pas l'instant des lectures en dernier");
  assert.deepEqual(parties, ["garder ce chantier"]);
  await Promise.all(dernieres);
  assert.deepEqual(parties, ["garder ce chantier", "aussi à faire", "pastille"]);
});

test("le rang d'un appel : une fonction qui lit attend son tour, toute autre est un geste ; enDernier ne retarde jamais un geste", async () => {
  assert.equal(nomDeLaFonction("https://x.supabase.co/rest/v1/rpc/chantiers_page"), "chantiers_page");
  assert.equal(nomDeLaFonction(new URL("http://127.0.0.1:54321/rest/v1/rpc/tri_decider?select=*")), "tri_decider");
  assert.equal(nomDeLaFonction("https://x.supabase.co/rest/v1/companies"), null);
  for (const lecture of ["chantiers_page", "chantiers_chiffres", "tour_du_jour", "lettres_et_offres", "day_counts", "day_gestures", "attestations_a_renouveler"]) {
    assert.equal(rangDeLAppel(lecture), RANG.lecture, lecture);
  }
  // Les gestes de l'utilisateur, et toute fonction inconnue (une fonction nouvelle est un geste tant qu'elle n'est pas dite lecture).
  for (const geste of ["tri_decider", "tri_annuler_geste", "tri_ecarter_mal_notes", "offre_deposer", "reserver_envoi_devis", "relance_ecarter", "fonction_nouvelle"]) {
    assert.equal(rangDeLAppel(geste), RANG.geste, geste);
    assert.equal(FONCTIONS_QUI_LISENT.has(geste), false);
  }
  // Demandé « en dernier » : seulement pour les lectures, et pour tout ce que le code appelé lance, même après une attente.
  const rangs = await enDernier(async () => {
    const avant = rangDeLAppel("chantiers_chiffres");
    await souffler();
    return [avant, rangDeLAppel("chantiers_chiffres"), rangDeLAppel("tri_decider")];
  });
  assert.deepEqual(rangs, [RANG.enDernier, RANG.enDernier, RANG.geste]);
  assert.equal(rangDeLAppel("chantiers_chiffres"), RANG.lecture, "hors de enDernier : à son tour");
});

test("le fetch enveloppé : une écriture demandée après des lectures part avant elles, même avant « Aussi à faire » et la pastille", async () => {
  const parties: string[] = [];
  const premier = tacheTenue<Response>();
  const base: typeof fetch = (input) => {
    parties.push(String(input).split("/rpc/")[1]);
    return parties.length === 1 ? premier.promesse : Promise.resolve(new Response("{}"));
  };
  const f = fetchParLaFile(creerFile({ attenteEnDernierMs: 20 }), base);
  const u = (nom: string) => `https://x/rest/v1/rpc/${nom}`;
  const appels = [
    f(u("chantiers_page")),
    enDernier(() => f(u("attestations_a_renouveler"))),
    enDernier(() => f(u("chantiers_chiffres"))),
    f(u("lettres_et_offres")),
    f(u("tri_decider")),
  ];
  await souffler();
  assert.deepEqual(parties, ["chantiers_page"]);
  premier.reussir(new Response("{}"));
  await Promise.all(appels);
  assert.deepEqual(parties, ["chantiers_page", "tri_decider", "lettres_et_offres", "attestations_a_renouveler", "chantiers_chiffres"]);
});

test("toute fonction appelée par l'application est classée : celles qui lisent sont dans la liste, les autres sont des gestes connus", async () => {
  // Les fonctions appelées dans le code (hors tests) : une nouvelle doit être rangée ici, lecture ou geste, en connaissance de cause.
  const { readdirSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const fichiers = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? fichiers(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !e.name.includes(".test.") ? [join(dir, e.name)] : []));
  const appelees = new Set<string>();
  for (const f of fichiers("src")) for (const m of readFileSync(f, "utf8").matchAll(/\.rpc\(\s*"([a-z_0-9]+)"/g)) appelees.add(m[1]);
  const GESTES = [
    "accept_quote_signed", "analyse_rendre", "architecte_ajouter", "analyse_reserver", "bibliotheque_remplacer", "bordereau_confirmer", "bordereau_telecharge", "chiffrage_reserver", "coordonnees_reserver", "coordonnees_reserver_session", "coordonnees_reserver_sans_ia", "architectes_proposition_garder", "architectes_proposition_ecarter", "coordonnees_solder", "devis_annuler_laisser", "devis_laisser", "index_price_items",
    // Devis à comparer (20261214100000) : les écritures (VOLATILE).
    "devis_recu_comparaison", "devis_recu_comparaison_retirer", "devis_recu_enregistrer", "devis_recu_geste", "devis_recu_rapprocher", "devis_recu_relier", "devis_recu_resume_poser",
    "devis_recu_retirer", "devis_recus_depenses_relier", "devis_recus_regler_budget", "devis_recus_reserver", "devis_recus_solder",
    "lettre_exportee", "lettre_exportee_remettre", "lettre_imprimee", "lettre_ouverte_messagerie", "notes_verifier", "notes_verifier_tranche", "offre_deposer", "offre_retirer_depot",
    "poste_materiel_delier", "poste_materiel_lier",
    "prix_achat_enregistrer", "prix_achat_garder", "prix_achat_ligne_de_cote", "prix_achat_retirer",
    "record_quote_signal", "regler_budget_coordonnees", "regler_collecte_du_matin", "relance_ecarter", "relance_postale_imprimee", "relance_postale_modifier", "relance_postale_postee",
    "relance_postale_preparer", "relance_postale_retirer", "reserver_envoi_devis", "rouvrir_question", "serie_choisir", "tri_annuler_geste", "tri_annuler_gestes",
    "tri_decider", "tri_ecarter_mal_notes", "tri_ecarter_sous_note", "tri_retirer_decision",
  ];
  const nonClassees = [...appelees].filter((nom) => !FONCTIONS_QUI_LISENT.has(nom) && !GESTES.includes(nom)).sort();
  assert.deepEqual(nonClassees, []);
  assert.deepEqual(GESTES.filter((g) => FONCTIONS_QUI_LISENT.has(g)), [], "un geste n'est jamais dans la liste des lectures");
});

// ——— Une lecture « en dernier » ne peut pas attendre sans fin ———

test("famine : sous un flot continu de lectures de l'écran, une lecture « en dernier » passe après son attente maximale", async () => {
  // Une lecture de l'écran arrive toutes les quelques millisecondes : sans limite, l'instant d'attente repart à chaque fois.
  const file = creerFile({ attenteEnDernierMs: 50, attenteEnDernierMaxMs: 60 });
  const parties: string[] = [];
  const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const pastille = file.passer(async () => {
    parties.push("pastille");
  }, null, RANG.enDernier);
  let flot = true;
  const lectures: Promise<void>[] = [];
  const debut = Date.now();
  while (flot && Date.now() - debut < 600) {
    lectures.push(file.passer(async () => {
      parties.push("lecture");
      await pause(8);
    }));
    await pause(10);
    if (parties.includes("pastille")) flot = false;
  }
  await Promise.all([...lectures, pastille]);
  const rang = parties.indexOf("pastille");
  assert.ok(rang > 0, "elle a laissé passer des lectures de l'écran");
  assert.ok(Date.now() - debut < 400, "servie peu après son attente maximale, pas à la fin du flot");
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("famine : même en retard, une lecture « en dernier » passe après un geste, et devant les lectures qui attendent", async () => {
  const file = creerFile({ attenteEnDernierMs: 5, attenteEnDernierMaxMs: 20 });
  const parties: string[] = [];
  const premiere = tacheTenue();
  const tache = (nom: string) => async () => {
    parties.push(nom);
  };
  const enCours = file.passer(() => premiere.promesse);
  const rendus = [file.passer(tache("pastille"), null, RANG.enDernier), file.passer(tache("lettres")), file.passer(tache("garder"), null, RANG.geste)];
  // La lecture en cours dure plus que l'attente maximale.
  await new Promise((r) => setTimeout(r, 30));
  premiere.reussir("fin");
  await Promise.all([enCours, ...rendus]);
  assert.deepEqual(parties, ["garder", "pastille", "lettres"]);
});

test("dans un processus qui n'a rien d'autre à faire (une tâche de fond de Netlify), une lecture « en dernier » se fait quand même", () => {
  // La file fait attendre une lecture « en dernier » derrière un minuteur. Détaché du processus (`unref`), ce minuteur laissait
  // Node conclure que tout était fini : le processus sortait, code 0, la lecture jamais faite. Dans le serveur de Next le port
  // d'écoute le cachait ; dans une tâche de fond rien ne retient le processus (relecture du 19.11.2026 : l'alerte du matin et
  // le contrôle des notes ne seraient pas partis). L'essai lance donc un vrai processus à part, sans rien d'autre en cours.
  const fichier = pathToFileURL(join(process.cwd(), "src", "lib", "supabase", "file-lectures.ts")).href;
  const code = `
    const { creerFile, enDernier, fetchParLaFile } = await import(${JSON.stringify(fichier)});
    const lire = fetchParLaFile(creerFile(), async () => new Response("{}"));
    enDernier(() => lire("http://base.invalid/rest/v1/rpc/day_counts", { method: "POST" })).then(() => console.log("lecture faite"));
  `;
  const r = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { cwd: process.cwd(), encoding: "utf8", timeout: 20_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "lecture faite", "le processus est sorti avant la lecture");
});
