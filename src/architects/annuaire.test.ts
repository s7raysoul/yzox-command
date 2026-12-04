import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PHRASES_PAS_DE_RECHERCHE,
  adresseApresAjout,
  ajouterDepuisLeRegistre,
  HOMONYME_EXPLICATION,
  INCERTAIN,
  raisonDuRegistre,
  rapprocherTout,
  MOTS_DE_BUREAU_POUR_ESSAI,
  complementDepuisLeRegistre,
  estIndividuelle,
  filtreDuCarnet,
  natureDuNom,
  rapprochement,
  lancerApresAjout,
  lireRaison,
  raisonDuPlafond,
  raisonSurLaFiche,
} from "./annuaire";
import { coutAuPire } from "./coordonnees";
import { readFileSync } from "node:fs";
import { enqueteEnCours, jourAZurich, phraseSansEnqueteEnCours } from "./fiche";
import { PLAFOND_ATTEINT, PLAFOND_A_ZERO, type Budget } from "./plafond";
import type { EntrepriseRegistre } from "./registre";

// Une fiche née du registre du commerce, et la règle du plafond juste après un ajout, sans base ni appel réel : la table est
// en mémoire (avec la clé unique du nom normalisé et celle du numéro IDE), la tâche de recherche est une doublure. Noms
// manifestement inventés, numéros IDE fictifs.

type Ligne = Record<string, unknown>;

const entreprise = (o: Partial<EntrepriseRegistre> = {}): EntrepriseRegistre => ({
  uid: "CHE100000001",
  iri: "https://register.ld.admin.ch/zefix/company/1",
  nom: "Atelier Essai Zorglub Sàrl",
  forme: "Société à responsabilité limitée",
  rue: "Rue de l'Essai 1",
  codePostal: "1700",
  localite: "Fribourg",
  canton: "FR",
  enLiquidation: false,
  succursale: false,
  architecture: true,
  ...o,
});

/** Lit le filtre « or » que filtreDuCarnet écrit (et seulement lui). */
function correspond(filtre: string, l: Ligne) {
  const cles = filtre.match(/name_key\.in\.\(([^)]*)\)/)?.[1].split(",").map((k) => k.replace(/^"|"$/g, "")) ?? [];
  const uids = filtre.match(/source_id\.in\.\(([^)]*)\)/)?.[1].split(",") ?? [];
  return cles.includes(String(l.name_key)) || (l.source_nom === "zefix" && uids.includes(String(l.source_id)));
}

/** Une table `architects` en mémoire : select/or/limit, insert (clés uniques), update/eq/is/select. */
function fausseBase(lignes: Ligne[]) {
  const ecritures: { op: string; valeurs: Ligne; filtres?: Record<string, unknown> }[] = [];
  const client = {
    from: (table: string) => {
      assert.equal(table, "architects");
      return {
        select: () => {
          let filtre = "";
          const b = {
            or: (f: string) => ((filtre = f), b),
            eq: (k: string, v: unknown) => ((filtre = `__eq:${k}:${String(v)}`), b),
            limit: async () => ({ data: lignes.filter((l) => correspond(filtre, l)), error: null }),
            maybeSingle: async () => {
              const [, k, v] = filtre.split(":");
              return { data: lignes.find((l) => String(l[k]) === v) ?? null, error: null };
            },
          };
          return b;
        },
        insert: (v: Ligne) => ({
          select: () => ({
            maybeSingle: async () => {
              ecritures.push({ op: "insert", valeurs: v });
              if (lignes.some((l) => l.name_key === v.name_key || (v.source_id && l.source_nom === v.source_nom && l.source_id === v.source_id))) {
                return { data: null, error: { code: "23505", message: "doublon" } };
              }
              // La base pose la nature par nature_de_nom (même règle que natureDuNom).
              const l = { id: `n${lignes.length + 1}`, address: null, canton: null, source_nom: null, source_id: null, nature: natureDuNom(String(v.name)), ...v };
              lignes.push(l);
              return { data: { id: l.id, nature: l.nature }, error: null };
            },
          }),
        }),
        update: (v: Ligne) => {
          const filtres: Record<string, unknown> = {};
          const appliquer = () => {
            ecritures.push({ op: "update", valeurs: v, filtres });
            const cibles = lignes.filter((l) => l.id === filtres.id && Object.entries(filtres).every(([k, x]) => !k.endsWith(" is") || l[k.slice(0, -3)] === x));
            for (const l of cibles) Object.assign(l, v);
            return cibles;
          };
          const b = {
            eq: (k: string, x: unknown) => ((filtres[k] = x), b),
            is: (k: string, x: unknown) => ((filtres[`${k} is`] = x), b),
            then: (ok: (r: unknown) => void) => ok({ data: null, error: (appliquer(), null) }),
            select: async () => ({ data: appliquer().map((l) => ({ id: l.id })), error: null }),
          };
          return b;
        },
      };
    },
  };
  return { client: client as never, lignes, ecritures };
}

test("filtreDuCarnet : nom normalisé ou numéro IDE déjà pris ; rien d'autre ne passe dans le filtre", () => {
  assert.equal(
    filtreDuCarnet([entreprise(), entreprise({ nom: "Zorglub & Fils SA", uid: "CHE100000002" })]),
    'name_key.in.("atelier essai zorglub","zorglub et fils"),and(source_nom.eq.zefix,source_id.in.(CHE100000001,CHE100000002))',
  );
  assert.equal(filtreDuCarnet([entreprise({ nom: "SA", uid: "pas un numéro" })]), null);
});

test("rapprochement : même numéro IDE ; même nom et même canton ; fiche sans canton incertaine ; homonyme d'un autre canton ; autre numéro IDE déjà posé", () => {
  const f = (o: Record<string, unknown>) => ({ id: "x", name_key: "atelier essai zorglub", source_nom: null, source_id: null, canton: null, ...o }) as { id: string; name_key: string; source_nom: string | null; source_id: string | null; canton: string | null };
  assert.equal(rapprochement(entreprise(), [f({ id: "b", name_key: "autre nom", source_nom: "zefix", source_id: "CHE100000001" })])?.sorte, "meme");
  assert.equal(rapprochement(entreprise(), [f({ canton: "FR" })])?.sorte, "meme");
  assert.equal(rapprochement(entreprise(), [f({ canton: null })])?.sorte, "incertain");
  assert.equal(rapprochement(entreprise({ canton: "VD" }), [f({ canton: "GE" })])?.sorte, "autre-canton");
  assert.equal(rapprochement(entreprise(), [f({ canton: "FR", source_nom: "zefix", source_id: "CHE100000999" })])?.sorte, "autre-entreprise");
  assert.equal(rapprochement(entreprise({ nom: "Inconnu Essai", uid: "CHE100000009" }), [f({})]), null);
  // « SA » et « Sàrl » donnent la même clé : c'est bien un homonyme, pas la même fiche.
  assert.equal(rapprochement(entreprise({ nom: "Atelier Essai Zorglub SA", canton: "GE" }), [f({ canton: "VD" })])?.sorte, "autre-canton");
  // « en liquidation » ne change pas la clé.
  assert.equal(rapprochement(entreprise({ nom: "Atelier Essai Zorglub Sàrl en liquidation", uid: "CHE100000005" }), [f({ canton: "FR" })])?.sorte, "meme");
});

test("ajout depuis le registre : fiche « annuaire » créée avec sa source, son adresse et son canton", async () => {
  const base = fausseBase([]);
  const r = await ajouterDepuisLeRegistre(base.client, entreprise(), { maintenant: "2026-12-04T10:00:00.000Z" });
  assert.deepEqual(r, { etat: "cree", id: "n1", nature: "bureau" });
  assert.deepEqual(base.ecritures[0].valeurs, {
    name: "Atelier Essai Zorglub Sàrl",
    name_key: "atelier essai zorglub",
    address: "Rue de l'Essai 1, 1700 Fribourg",
    canton: "FR",
    canton_source: "annuaire",
    origine: "annuaire",
    source_nom: "zefix",
    source_id: "CHE100000001",
    source_url: "https://register.ld.admin.ch/zefix/company/1",
    source_lu_le: "2026-12-04T10:00:00.000Z",
  });
  // La nature n'est jamais posée ici : la base la déduit (nature_de_nom), jamais « personne » devinée.
  assert.ok(!("nature" in base.ecritures[0].valeurs));
});

test("déjà dans le carnet (fiche des avis sans canton, même nom) : incertain ; sur confirmation, adresse, canton et source complétés seulement s'ils manquent", async () => {
  const base = fausseBase([{ id: "a1", name_key: "atelier essai zorglub", origine: "avis", nature: "bureau", address: null, canton: null, source_nom: null, source_id: null }]);
  // Fiche sans canton : incertain ; rien n'est écrit sans « C'est la même entreprise ».
  assert.deepEqual(await ajouterDepuisLeRegistre(base.client, entreprise(), { maintenant: "2026-12-04T10:00:00.000Z" }), { etat: "incertain", id: "a1", message: INCERTAIN });
  assert.equal(base.ecritures.length, 0);
  const r = await ajouterDepuisLeRegistre(base.client, entreprise(), { maintenant: "2026-12-04T10:00:00.000Z", confirme: true });
  assert.deepEqual(r, { etat: "existe", id: "a1", complete: true, pasComplete: null });
  assert.equal(base.ecritures.filter((e) => e.op === "insert").length, 0);
  const maj = base.ecritures.find((e) => e.op === "update")!;
  assert.deepEqual(maj.valeurs, {
    address: "Rue de l'Essai 1, 1700 Fribourg",
    canton: "FR",
    canton_source: "annuaire",
    source_nom: "zefix",
    source_id: "CHE100000001",
    source_url: "https://register.ld.admin.ch/zefix/company/1",
    source_lu_le: "2026-12-04T10:00:00.000Z",
  });
  // Chaque champ seulement s'il est encore vide au moment d'écrire.
  assert.deepEqual(maj.filtres, { id: "a1", "address is": null, "canton is": null, "source_nom is": null });
});

test("déjà dans le carnet, adresse saisie à la main : rien n'est écrasé", async () => {
  const base = fausseBase([{ id: "m1", name_key: "atelier essai zorglub", origine: "main", nature: "bureau", address: "Adresse saisie à la main", canton: "FR", source_nom: null, source_id: null }]);
  const r = await ajouterDepuisLeRegistre(base.client, entreprise(), { maintenant: "2026-12-04T10:00:00.000Z", compterHomonymes: async () => 1 });
  assert.equal(r.etat, "existe");
  const maj = base.ecritures.find((e) => e.op === "update")!;
  assert.ok(!("address" in maj.valeurs) && !("canton" in maj.valeurs));
  assert.equal(base.lignes[0].address, "Adresse saisie à la main");
  assert.equal(base.lignes[0].canton, "FR");
});

test("déjà prise au registre (même numéro IDE) et complète : ouverte telle quelle, aucune écriture", async () => {
  const base = fausseBase([{ id: "z1", name_key: "ancien nom", origine: "annuaire", address: "Rue 1, 1700 Fribourg", canton: "FR", source_nom: "zefix", source_id: "CHE100000001" }]);
  assert.deepEqual(await ajouterDepuisLeRegistre(base.client, entreprise()), { etat: "existe", id: "z1", complete: false, pasComplete: null });
  assert.equal(base.ecritures.length, 0);
});

test("complementDepuisLeRegistre : rien quand tout est rempli", () => {
  assert.deepEqual(complementDepuisLeRegistre({ address: "x", canton: "FR", source_nom: "zefix", nature: "bureau" }, entreprise(), "t"), {});
  // Autre canton : jamais rien.
  assert.deepEqual(complementDepuisLeRegistre({ address: null, canton: "GE", source_nom: null, nature: "bureau" }, entreprise(), "t"), {});
});

test("nom trop court pour une fiche : refus, rien d'écrit", async () => {
  const base = fausseBase([]);
  assert.equal((await ajouterDepuisLeRegistre(base.client, entreprise({ nom: "SA" }))).etat, "refus");
  assert.equal(base.ecritures.length, 0);
});

const budget = (b: Partial<Budget>): Budget => ({ budget_usd: 5, depense_usd: 0, reste_usd: 5, recherches: 0, recherches_session: 0, recherches_sans_ia: 0, en_cours: 0, en_cours_usd: 0, ...b });

test("raisonDuPlafond : à 0, épuisé (moins qu'une recherche au pire), illisible ; sinon ça part", () => {
  const pire = coutAuPire();
  assert.equal(raisonDuPlafond(budget({ budget_usd: 0, reste_usd: 0 })), "plafond-zero");
  assert.equal(raisonDuPlafond(budget({ reste_usd: pire - 0.01 })), "plafond-atteint");
  assert.equal(raisonDuPlafond(null), "plafond-illisible");
  assert.equal(raisonDuPlafond(budget({ reste_usd: pire })), null);
  assert.equal(PHRASES_PAS_DE_RECHERCHE["plafond-zero"].phrase, PLAFOND_A_ZERO);
  assert.equal(PHRASES_PAS_DE_RECHERCHE["plafond-atteint"].phrase, PLAFOND_ATTEINT);
  assert.ok(PHRASES_PAS_DE_RECHERCHE["plafond-zero"].reglages && PHRASES_PAS_DE_RECHERCHE["plafond-atteint"].reglages);
});

test("raisonSurLaFiche : « ne plus contacter », collectivité, déjà connues, IA pas branchée", () => {
  const f = { name: "Atelier Essai Zorglub", email: null, phone: null, ne_plus_contacter: false, nature: "bureau" };
  assert.equal(raisonSurLaFiche({ ...f, ne_plus_contacter: true }, true), "ne-plus-contacter");
  assert.equal(raisonSurLaFiche({ ...f, name: "Commune de Zorglub" }, true), "collectivite");
  assert.equal(raisonSurLaFiche({ ...f, email: "a@b.ch", phone: "000" }, true), "deja-connues");
  assert.equal(raisonSurLaFiche(f, false), "ia");
  assert.equal(raisonSurLaFiche({ ...f, email: "a@b.ch" }, true), null);
  // Choix du 4.12.2026 : seulement un bureau, jamais une entreprise en liquidation.
  assert.equal(raisonSurLaFiche({ ...f, nature: "personne" }, true), "pas-un-bureau");
  assert.equal(raisonSurLaFiche({ ...f, nature: null }, true), "pas-un-bureau");
  assert.equal(raisonSurLaFiche(f, true, { raisonAvant: "liquidation" }), "liquidation");
});

test("lancerApresAjout : plafond à 0 ou IA pas branchée → la tâche part quand même pour l'étape sans IA (gratuite), et le dit", async () => {
  const base = fausseBase([{ id: "n1", name: "Atelier Essai Zorglub", email: null, phone: null, ne_plus_contacter: false, nature: "bureau" }]);
  let taches = 0;
  const l = await lancerApresAjout(base.client, "n1", {
    iaBranchee: true,
    lireLeBudget: async () => budget({ budget_usd: 0, reste_usd: 0 }),
    lancer: async () => (taches++, { jobId: "j1" }),
  });
  assert.deepEqual(l, { lancee: true, jobId: "j1", sansIA: "plafond-zero" });
  assert.equal(taches, 1);
  assert.equal(adresseApresAjout("n1", l), "/architectes/n1");
  const sansCle = await lancerApresAjout(base.client, "n1", { iaBranchee: false, lireLeBudget: async () => budget({}), lancer: async () => ({ jobId: "j2" }) });
  assert.deepEqual(sansCle, { lancee: true, jobId: "j2", sansIA: "ia" });
});

test("lancerApresAjout : plafond suffisant → la tâche de la fiche part (une seule)", async () => {
  const base = fausseBase([{ id: "n1", name: "Atelier Essai Zorglub", email: null, phone: null, ne_plus_contacter: false, nature: "bureau" }]);
  const lancees: string[] = [];
  const l = await lancerApresAjout(base.client, "n1", { iaBranchee: true, lireLeBudget: async () => budget({}), lancer: async (id) => (lancees.push(id), { jobId: "j1" }) });
  assert.deepEqual(l, { lancee: true, jobId: "j1" });
  assert.deepEqual(lancees, ["n1"]);
  assert.equal(adresseApresAjout("n1", l), "/architectes/n1");
});

test("lancerApresAjout : « ne plus contacter » ou rien à chercher → le plafond n'est même pas lu", async () => {
  let lectures = 0;
  const lire = async () => (lectures++, budget({}));
  const marquee = fausseBase([{ id: "n1", name: "Atelier Essai Zorglub", email: null, phone: null, ne_plus_contacter: true, nature: "bureau" }]);
  assert.deepEqual(await lancerApresAjout(marquee.client, "n1", { iaBranchee: true, lireLeBudget: lire, lancer: async () => ({ jobId: "x" }) }), { lancee: false, raison: "ne-plus-contacter" });
  const complete = fausseBase([{ id: "n1", name: "Atelier Essai Zorglub", email: "a@b.ch", phone: "000", ne_plus_contacter: false, nature: "bureau" }]);
  const l = await lancerApresAjout(complete.client, "n1", { iaBranchee: true, lireLeBudget: lire, lancer: async () => ({ jobId: "x" }) });
  assert.deepEqual(l, { lancee: false, raison: "deja-connues" });
  assert.equal(adresseApresAjout("n1", l), "/architectes/n1");
  assert.equal(lectures, 0);
});

test("lancerApresAjout : la tâche refuse de partir → « echec », sans exception", async () => {
  const base = fausseBase([{ id: "n1", name: "Atelier Essai Zorglub", email: null, phone: null, ne_plus_contacter: false, nature: "bureau" }]);
  assert.deepEqual(await lancerApresAjout(base.client, "n1", { iaBranchee: true, lireLeBudget: async () => budget({}), lancer: async () => ({ error: "non" }) }), { lancee: false, raison: "echec" });
  assert.deepEqual(
    await lancerApresAjout(base.client, "n1", { iaBranchee: true, lireLeBudget: async () => budget({}), lancer: () => Promise.reject(new Error("réseau")) }),
    { lancee: false, raison: "echec" },
  );
});

test("lireRaison : seulement un code connu (rien de l'adresse ne s'affiche tel quel)", () => {
  assert.equal(lireRaison("plafond-zero"), "plafond-zero");
  assert.equal(lireRaison("<script>"), null);
  assert.equal(lireRaison("toString"), null);
  assert.equal(lireRaison(undefined), null);
});

test("enqueteEnCours : fin d'enquête aujourd'hui ou plus tard ; sans elle, le délai de l'offre ; sans date, pas en cours", () => {
  assert.equal(enqueteEnCours({ inquiry_end: "2026-12-04" }, "2026-12-04"), true);
  assert.equal(enqueteEnCours({ inquiry_end: "2026-12-03" }, "2026-12-04"), false);
  assert.equal(enqueteEnCours({ inquiry_end: null, offer_deadline: "2026-12-20T12:00:00+01:00" }, "2026-12-04"), true);
  assert.equal(enqueteEnCours({ inquiry_end: null, offer_deadline: null }, "2026-12-04"), false);
  assert.match(phraseSansEnqueteEnCours(true), /Vaud et de Genève/);
});

test("homonyme d'un autre canton : rien n'est écrit, et le message dit comment ajouter le second", async () => {
  const base = fausseBase([{ id: "g1", name_key: "atelier essai zorglub", origine: "avis", nature: "bureau", address: "Rue 1, 1200 Genève", canton: "GE", source_nom: null, source_id: null }]);
  const r = await ajouterDepuisLeRegistre(base.client, entreprise({ nom: "Atelier Essai Zorglub SA", canton: "VD" }));
  assert.equal(r.etat, "homonyme");
  assert.ok(r.etat === "homonyme" && r.message.includes("autre canton") && r.message.includes(HOMONYME_EXPLICATION));
  assert.equal(base.ecritures.length, 0);
  assert.equal(base.lignes[0].address, "Rue 1, 1200 Genève");
});

test("même nom, autre numéro IDE déjà posé : rien n'est écrit, même dans le même canton", async () => {
  const base = fausseBase([{ id: "z1", name_key: "atelier essai zorglub", origine: "annuaire", nature: "bureau", address: "Rue 1, 1700 Fribourg", canton: "FR", source_nom: "zefix", source_id: "CHE100000999" }]);
  const r = await ajouterDepuisLeRegistre(base.client, entreprise());
  assert.equal(r.etat, "homonyme");
  assert.equal(base.ecritures.length, 0);
  assert.equal(base.lignes[0].source_id, "CHE100000999");
});

test("complément refusé par la base (numéro déjà sur une autre fiche) : la raison est dite", async () => {
  const base = fausseBase([{ id: "a1", name_key: "atelier essai zorglub", origine: "avis", nature: "bureau", address: null, canton: "FR", source_nom: null, source_id: null }]);
  const client = base.client as unknown as { from: (t: string) => Record<string, unknown> };
  const from = client.from;
  client.from = (t: string) => {
    const q = from(t) as { update: (v: unknown) => unknown };
    return { ...q, update: () => ({ eq: function () { return this; }, is: function () { return this; }, select: async () => ({ data: null, error: { code: "23505", message: "doublon" } }) }) };
  };
  const r = await ajouterDepuisLeRegistre(base.client, entreprise(), { compterHomonymes: async () => 1 });
  assert.deepEqual(r, { etat: "existe", id: "a1", complete: false, pasComplete: "Sa fiche n'a pas été complétée : ce numéro IDE est déjà sur une autre fiche du carnet." });
});

test("raison individuelle : la fiche ne garde que le code postal et la localité (ni rue, ni « c/o »)", async () => {
  const base = fausseBase([]);
  const e = entreprise({ nom: "Zorglub Essai", forme: "Entreprise individuelle", rue: "c/o Essai, Chemin de l'Essai 2", uid: "CHE100000007" });
  assert.equal(estIndividuelle(e), true);
  const r = await ajouterDepuisLeRegistre(base.client, e);
  assert.equal(r.etat, "cree");
  assert.equal(base.lignes[0].address, "1700 Fribourg");
  assert.equal(base.lignes[0].nature, null);
  // Une personne qui porte « Architectes » dans sa raison individuelle : prudence, la rue n'est pas gardée non plus.
  assert.equal(estIndividuelle(entreprise({ nom: "Zorglub Essai Architectes", forme: "Entreprise individuelle" })), true);
  assert.equal(estIndividuelle(entreprise()), false);
});

test("complément d'une fiche qui n'est pas un bureau : seulement le code postal et la localité", () => {
  const c = complementDepuisLeRegistre({ address: null, canton: null, source_nom: null, nature: "personne" }, entreprise(), "t");
  assert.equal(c.address, "1700 Fribourg");
});

test("natureDuNom suit les mots de public.nature_de_nom (texte de la migration)", () => {
  const sql = readFileSync("supabase/migrations/20261207100000_architectes_personnes.sql", "utf8");
  const mots = sql.match(/~ ' \(([^)]*)\) '/)?.[1].split("|");
  assert.deepEqual(mots, MOTS_DE_BUREAU_POUR_ESSAI);
  assert.equal(natureDuNom("Atelier Essai Zorglub Sàrl"), "bureau");
  assert.equal(natureDuNom("Zorglub & Cie"), "bureau");
  assert.equal(natureDuNom("Zorglub Essai"), null);
});

test("lancerApresAjout : une personne ou une fiche à classer → la recherche ne part pas toute seule (le plafond n'est pas lu)", async () => {
  let lectures = 0;
  const base = fausseBase([{ id: "n1", name: "Zorglub Essai", email: null, phone: null, ne_plus_contacter: false, nature: null }]);
  const l = await lancerApresAjout(base.client, "n1", { iaBranchee: true, lireLeBudget: async () => (lectures++, budget({})), lancer: async () => ({ jobId: "x" }) });
  assert.deepEqual(l, { lancee: false, raison: "pas-un-bureau" });
  assert.equal(adresseApresAjout("n1", l), "/architectes/n1?recherche=pas-un-bureau");
  assert.equal(lectures, 0);
});

test("lancerApresAjout : une entreprise en liquidation → la recherche ne part pas toute seule", async () => {
  const base = fausseBase([{ id: "n1", name: "Atelier Essai Zorglub SA en liquidation", email: null, phone: null, ne_plus_contacter: false, nature: "bureau" }]);
  const l = await lancerApresAjout(base.client, "n1", { iaBranchee: true, raisonAvant: "liquidation", lireLeBudget: async () => budget({}), lancer: async () => ({ jobId: "x" }) });
  assert.deepEqual(l, { lancee: false, raison: "liquidation" });
});

test("jourAZurich : un délai entre minuit et 2 h à Zurich compte pour le bon jour (pas celui de Greenwich)", () => {
  // 4.12 à 23 h 30 à Greenwich = 5.12 à 0 h 30 à Zurich.
  assert.equal(jourAZurich("2026-12-04T23:30:00+00:00"), "2026-12-05");
  assert.equal(jourAZurich("2026-12-04"), "2026-12-04");
  // Délai le 5.12 à 1 h 30 (heure de Zurich), lu le 5.12 : encore en cours ; le 6.12 : passé.
  assert.equal(enqueteEnCours({ inquiry_end: null, offer_deadline: "2026-12-05T00:30:00Z" }, "2026-12-05"), true);
  assert.equal(enqueteEnCours({ inquiry_end: null, offer_deadline: "2026-12-05T00:30:00Z" }, "2026-12-06"), false);
});

test("rapprochement : une fiche SANS canton au même nom est incertaine (rien n'est écrit sans confirmation)", () => {
  const f = { id: "s1", name_key: "atelier essai zorglub", source_nom: null, source_id: null, canton: null };
  assert.equal(rapprochement(entreprise(), [f])?.sorte, "incertain");
});

test("rapprocherTout : deux entreprises du même canton au même nom mènent à la même fiche → toutes deux incertaines", () => {
  const fiche = { id: "c1", name_key: "atelier essai zorglub", source_nom: null, source_id: null, canton: "FR" };
  const liens = rapprocherTout([entreprise({ uid: "CHE100000001" }), entreprise({ nom: "Atelier Essai Zorglub SA", uid: "CHE100000002" })], [fiche]);
  assert.deepEqual([...liens.values()].map((l) => l?.sorte), ["incertain", "incertain"]);
  // Une seule entreprise à ce nom : sûre.
  assert.equal(rapprocherTout([entreprise()], [fiche]).get("CHE100000001")?.sorte, "meme");
});

test("rapprocherTout : fiche sans canton face à deux homonymes → toutes deux incertaines", () => {
  const fiche = { id: "c1", name_key: "atelier essai zorglub", source_nom: null, source_id: null, canton: null };
  const liens = rapprocherTout([entreprise({ uid: "CHE100000001", canton: "FR" }), entreprise({ nom: "Atelier Essai Zorglub SA", uid: "CHE100000002", canton: "VD" })], [fiche]);
  assert.deepEqual([...liens.values()].map((l) => l?.sorte), ["incertain", "incertain"]);
});

test("serveur : même nom, même canton, mais plusieurs entreprises du registre à ce nom (ou registre muet) → rien d'écrit sans confirmation", async () => {
  const fiche = () => [{ id: "c1", name_key: "atelier essai zorglub", origine: "avis", nature: "bureau", address: null, canton: "FR", source_nom: null, source_id: null }];
  const deux = fausseBase(fiche());
  assert.equal((await ajouterDepuisLeRegistre(deux.client, entreprise(), { compterHomonymes: async () => 2 })).etat, "incertain");
  const muet = fausseBase(fiche());
  assert.equal((await ajouterDepuisLeRegistre(muet.client, entreprise(), { compterHomonymes: async () => null })).etat, "incertain");
  assert.equal(deux.ecritures.length + muet.ecritures.length, 0);
  const confirme = fausseBase(fiche());
  const r = await ajouterDepuisLeRegistre(confirme.client, entreprise(), { compterHomonymes: async () => 2, confirme: true });
  assert.deepEqual(r, { etat: "existe", id: "c1", complete: true, pasComplete: null });
  // Même numéro IDE : sûr, sans rien demander au registre.
  let demande = 0;
  const parUid = fausseBase([{ ...fiche()[0], source_nom: "zefix", source_id: "CHE100000001", address: null }]);
  assert.equal((await ajouterDepuisLeRegistre(parUid.client, entreprise(), { compterHomonymes: async () => (demande++, 2) })).etat, "existe");
  assert.equal(demande, 0);
});

test("LA règle : le libellé du bouton (raisonDuRegistre) et le départ réel de la recherche disent toujours la même chose", async () => {
  const cas: { titre: string; e: EntrepriseRegistre }[] = [
    { titre: "bureau d'architecture", e: entreprise() },
    { titre: "raison individuelle avec « atelier »", e: entreprise({ nom: "Atelier Zorglub Essai", forme: "Entreprise individuelle", uid: "CHE100000011" }) },
    { titre: "raison individuelle avec « architecture »", e: entreprise({ nom: "Zorglub Essai Architecture", forme: "Entreprise individuelle", uid: "CHE100000012" }) },
    { titre: "succursale dont seule la mention dit SA", e: entreprise({ nom: "Zorglub Essai, succursale de Zorglub Holding SA", forme: "Succursale", uid: "CHE100000013" }) },
    { titre: "en liquidation", e: entreprise({ nom: "Atelier Essai Zorglub SA en liquidation", enLiquidation: true, uid: "CHE100000014" }) },
    { titre: "autre activité", e: entreprise({ nom: "Garage Zorglub Essai SA", architecture: false, uid: "CHE100000015" }) },
    { titre: "nom sans forme ni mot de bureau", e: entreprise({ nom: "Zorglub Essai", forme: "Société anonyme", uid: "CHE100000016" }) },
  ];
  for (const { titre, e } of cas) {
    const base = fausseBase([]);
    const cree = await ajouterDepuisLeRegistre(base.client, e);
    assert.equal(cree.etat, "cree", titre);
    const id = (cree as { id: string }).id;
    // La fiche telle que la base l'a écrite (nature par nature_de_nom).
    const ligne = base.lignes.find((l) => l.id === id)!;
    const lecture = fausseBase([{ id, name: ligne.name, email: null, phone: null, ne_plus_contacter: false, nature: ligne.nature }]);
    let parti = false;
    await lancerApresAjout(lecture.client, id, { iaBranchee: true, raisonAvant: raisonDuRegistre(e), lireLeBudget: async () => budget({}), lancer: async () => ((parti = true), { jobId: "j" }) });
    const libelleChercher = raisonDuRegistre(e) === null;
    assert.equal(parti, libelleChercher, `${titre} : bouton « ${libelleChercher ? "Ajouter et chercher" : "Ajouter au carnet"} », départ ${parti}`);
  }
});

test("jourAZurich en heure d'été : 23 h 30 à Greenwich le 14.7 = 1 h 30 le 15.7 à Zurich", () => {
  assert.equal(jourAZurich("2026-07-14T23:30:00Z"), "2026-07-15");
  assert.equal(jourAZurich("2026-07-14T21:30:00Z"), "2026-07-14");
});
