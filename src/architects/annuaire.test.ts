import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PHRASES_PAS_DE_RECHERCHE,
  adresseApresAjout,
  ajouterDepuisLeRegistre,
  complementDepuisLeRegistre,
  ficheCorrespondante,
  filtreDuCarnet,
  lancerApresAjout,
  lireRaison,
  raisonDuPlafond,
  raisonSurLaFiche,
} from "./annuaire";
import { coutAuPire } from "./coordonnees";
import { enqueteEnCours, phraseSansEnqueteEnCours } from "./fiche";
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
              const l = { id: `n${lignes.length + 1}`, address: null, canton: null, source_nom: null, source_id: null, ...v };
              lignes.push(l);
              return { data: { id: l.id }, error: null };
            },
          }),
        }),
        update: (v: Ligne) => {
          const filtres: Record<string, unknown> = {};
          const b = {
            eq: (k: string, x: unknown) => ((filtres[k] = x), b),
            is: (k: string, x: unknown) => ((filtres[`${k} is`] = x), b),
            select: async () => {
              ecritures.push({ op: "update", valeurs: v, filtres });
              const cibles = lignes.filter((l) => l.id === filtres.id && Object.entries(filtres).every(([k, x]) => !k.endsWith(" is") || l[k.slice(0, -3)] === x));
              for (const l of cibles) Object.assign(l, v);
              return { data: cibles.map((l) => ({ id: l.id })), error: null };
            },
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

test("ficheCorrespondante : le numéro IDE d'abord, puis le nom normalisé", () => {
  const fiches = [
    { id: "a", name_key: "atelier essai zorglub", source_nom: null, source_id: null },
    { id: "b", name_key: "autre nom", source_nom: "zefix", source_id: "CHE100000001" },
  ];
  assert.equal(ficheCorrespondante(entreprise(), fiches)?.id, "b");
  assert.equal(ficheCorrespondante(entreprise({ uid: "CHE100000009" }), fiches)?.id, "a");
  assert.equal(ficheCorrespondante(entreprise({ nom: "Inconnu Essai", uid: "CHE100000009" }), fiches), null);
});

test("ajout depuis le registre : fiche « annuaire » créée avec sa source, son adresse et son canton", async () => {
  const base = fausseBase([]);
  const r = await ajouterDepuisLeRegistre(base.client, entreprise(), "2026-12-04T10:00:00.000Z");
  assert.deepEqual(r, { etat: "cree", id: "n1", complete: false });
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

test("déjà dans le carnet (fiche des avis, même nom) : aucune seconde fiche ; adresse, canton et source complétés seulement s'ils manquent", async () => {
  const base = fausseBase([{ id: "a1", name_key: "atelier essai zorglub", origine: "avis", address: null, canton: null, source_nom: null, source_id: null }]);
  const r = await ajouterDepuisLeRegistre(base.client, entreprise(), "2026-12-04T10:00:00.000Z");
  assert.deepEqual(r, { etat: "existe", id: "a1", complete: true });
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
  const base = fausseBase([{ id: "m1", name_key: "atelier essai zorglub", origine: "main", address: "Adresse saisie à la main", canton: "VD", source_nom: null, source_id: null }]);
  const r = await ajouterDepuisLeRegistre(base.client, entreprise(), "2026-12-04T10:00:00.000Z");
  assert.equal(r.etat, "existe");
  const maj = base.ecritures.find((e) => e.op === "update")!;
  assert.ok(!("address" in maj.valeurs) && !("canton" in maj.valeurs));
  assert.equal(base.lignes[0].address, "Adresse saisie à la main");
  assert.equal(base.lignes[0].canton, "VD");
});

test("déjà prise au registre (même numéro IDE) et complète : ouverte telle quelle, aucune écriture", async () => {
  const base = fausseBase([{ id: "z1", name_key: "ancien nom", origine: "annuaire", address: "Rue 1, 1700 Fribourg", canton: "FR", source_nom: "zefix", source_id: "CHE100000001" }]);
  assert.deepEqual(await ajouterDepuisLeRegistre(base.client, entreprise()), { etat: "existe", id: "z1", complete: false });
  assert.equal(base.ecritures.length, 0);
});

test("complementDepuisLeRegistre : rien quand tout est rempli", () => {
  assert.deepEqual(complementDepuisLeRegistre({ address: "x", canton: "FR", source_nom: "zefix" }, entreprise(), "t"), {});
});

test("nom trop court pour une fiche : refus, rien d'écrit", async () => {
  const base = fausseBase([]);
  assert.equal((await ajouterDepuisLeRegistre(base.client, entreprise({ nom: "SA" }))).etat, "refus");
  assert.equal(base.ecritures.length, 0);
});

const budget = (b: Partial<Budget>): Budget => ({ budget_usd: 5, depense_usd: 0, reste_usd: 5, recherches: 0, en_cours: 0, en_cours_usd: 0, ...b });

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
  const f = { name: "Atelier Essai Zorglub", email: null, phone: null, ne_plus_contacter: false };
  assert.equal(raisonSurLaFiche({ ...f, ne_plus_contacter: true }, true), "ne-plus-contacter");
  assert.equal(raisonSurLaFiche({ ...f, name: "Commune de Zorglub" }, true), "collectivite");
  assert.equal(raisonSurLaFiche({ ...f, email: "a@b.ch", phone: "000" }, true), "deja-connues");
  assert.equal(raisonSurLaFiche(f, false), "ia");
  assert.equal(raisonSurLaFiche({ ...f, email: "a@b.ch" }, true), null);
});

test("lancerApresAjout : plafond à 0 → la fiche reste créée, aucune tâche, la raison va dans l'adresse", async () => {
  const base = fausseBase([{ id: "n1", name: "Atelier Essai Zorglub", email: null, phone: null, ne_plus_contacter: false }]);
  let taches = 0;
  const l = await lancerApresAjout(base.client, "n1", {
    iaBranchee: true,
    lireLeBudget: async () => budget({ budget_usd: 0, reste_usd: 0 }),
    lancer: async () => (taches++, { jobId: "j1" }),
  });
  assert.deepEqual(l, { lancee: false, raison: "plafond-zero" });
  assert.equal(taches, 0);
  assert.equal(adresseApresAjout("n1", l), "/architectes/n1?recherche=plafond-zero");
});

test("lancerApresAjout : plafond suffisant → la tâche de la fiche part (une seule)", async () => {
  const base = fausseBase([{ id: "n1", name: "Atelier Essai Zorglub", email: null, phone: null, ne_plus_contacter: false }]);
  const lancees: string[] = [];
  const l = await lancerApresAjout(base.client, "n1", { iaBranchee: true, lireLeBudget: async () => budget({}), lancer: async (id) => (lancees.push(id), { jobId: "j1" }) });
  assert.deepEqual(l, { lancee: true, jobId: "j1" });
  assert.deepEqual(lancees, ["n1"]);
  assert.equal(adresseApresAjout("n1", l), "/architectes/n1");
});

test("lancerApresAjout : « ne plus contacter » ou rien à chercher → le plafond n'est même pas lu", async () => {
  let lectures = 0;
  const lire = async () => (lectures++, budget({}));
  const marquee = fausseBase([{ id: "n1", name: "Atelier Essai Zorglub", email: null, phone: null, ne_plus_contacter: true }]);
  assert.deepEqual(await lancerApresAjout(marquee.client, "n1", { iaBranchee: true, lireLeBudget: lire, lancer: async () => ({ jobId: "x" }) }), { lancee: false, raison: "ne-plus-contacter" });
  const complete = fausseBase([{ id: "n1", name: "Atelier Essai Zorglub", email: "a@b.ch", phone: "000", ne_plus_contacter: false }]);
  const l = await lancerApresAjout(complete.client, "n1", { iaBranchee: true, lireLeBudget: lire, lancer: async () => ({ jobId: "x" }) });
  assert.deepEqual(l, { lancee: false, raison: "deja-connues" });
  assert.equal(adresseApresAjout("n1", l), "/architectes/n1");
  assert.equal(lectures, 0);
});

test("lancerApresAjout : la tâche refuse de partir → « echec », sans exception", async () => {
  const base = fausseBase([{ id: "n1", name: "Atelier Essai Zorglub", email: null, phone: null, ne_plus_contacter: false }]);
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
