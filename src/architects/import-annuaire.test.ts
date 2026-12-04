import assert from "node:assert/strict";
import { test } from "node:test";
import {
  IMPORT_LIMITE,
  PAQUET,
  adresseCompatible,
  lignesParLangue,
  succursalesCreees,
  bilanDuPlan,
  defaireImport,
  executerPlan,
  ligneACreer,
  lireCantonAuRegistre,
  lireJournal,
  planDImport,
  requeteImport,
  type BaseDefaire,
  type BaseImport,
  type Complement,
  type Decision,
  type EtatFiche,
  type FicheImport,
  type LigneJournal,
} from "./import-annuaire";
import type { SigleCanton } from "./cantons";
import type { EntrepriseRegistre } from "./registre";

// L'import d'un coup des entreprises « archit… » du registre, sans réseau ni base : le registre est une doublure de fetch, la
// table une liste en mémoire (avec le nom normalisé et le n° IDE uniques). Noms manifestement inventés, numéros IDE fictifs.

const MAINTENANT = "2026-12-04T10:00:00.000Z";
let n = 0;
const entreprise = (o: Partial<EntrepriseRegistre> = {}): EntrepriseRegistre => {
  n++;
  return {
    uid: `CHE${String(100000000 + n)}`,
    iri: `https://register.ld.admin.ch/zefix/company/${n}`,
    nom: `Atelier Zorglub ${n} Architectes Sàrl`,
    forme: "Société à responsabilité limitée Sàrl/GmbH",
    rue: "Rue de l'Essai 1",
    codePostal: "1700",
    localite: "Fribourg",
    canton: "FR",
    enLiquidation: false,
    succursale: false,
    architecture: true,
    ...o,
  };
};
const fiche = (o: Partial<FicheImport> = {}): FicheImport => ({
  id: crypto.randomUUID(),
  name_key: "zorglub essai",
  nature: "bureau",
  source_nom: null,
  source_id: null,
  address: null,
  canton: null,
  ne_plus_contacter: false,
  ...o,
});
const plan = (es: EntrepriseRegistre[], fs: FicheImport[], tous = true) => planDImport(es, fs, { maintenant: MAINTENANT, tousLesCantons: tous });
const sorts = (p: Decision[]) => p.map((d) => (d.sort === "a-voir" ? `a-voir:${d.raison}` : d.sort));

test("la requête : un canton de l'application seulement, le nom filtré par « archit » sans la casse, bornée", () => {
  const q = requeteImport("VD");
  assert.match(q, /VALUES \?canton \{ "VD" \}/);
  assert.match(q, /REGEX\(\?nom, "archit", "i"\)/);
  assert.match(q, new RegExp(`LIMIT ${IMPORT_LIMITE}$`));
  assert.throws(() => requeteImport("BE" as SigleCanton));
  assert.throws(() => requeteImport('VD" } ?x ?y ?z . { "' as SigleCanton));
});

const ligne = (o: { uid: string; nom: string; canton?: string; forme?: string; id?: number; langue?: string }) => ({
  ...(o.langue !== undefined ? { langue: { value: o.langue } } : {}),
  e: { value: `https://register.ld.admin.ch/zefix/company/${o.id ?? 1}` },
  nom: { value: o.nom },
  canton: { value: o.canton ?? "NE" },
  localite: { value: "Essai-Ville" },
  cp: { value: "2000" },
  rue: { value: "Chemin Fictif 3" },
  uid: { value: o.uid },
  ...(o.forme ? { forme: { value: o.forme } } : {}),
});
const reponse = (lignes: unknown[]) => (async () => new Response(JSON.stringify({ results: { bindings: lignes } }), { status: 200 })) as unknown as typeof fetch;

test("la lecture d'un canton : la liquidation reconnue, le canton et « archit » revérifiés, une réponse tronquée refusée", async () => {
  const r = await lireCantonAuRegistre("NE", {
    fetch: reponse([
      ligne({ uid: "CHE100000101", nom: "Zorglub Architektur AG", id: 1 }),
      ligne({ uid: "CHE100000101", nom: "Zorglub Architektur AG", id: 1 }),
      ligne({ uid: "CHE100000102", nom: "Bidule ARCHITETTO Sagl en liquidation", id: 2 }),
      ligne({ uid: "CHE100000103", nom: "Autre Zorglub architecte", canton: "VD", id: 3 }),
      ligne({ uid: "CHE100000104", nom: "Sans le mot Sàrl", id: 4 }),
    ]),
  });
  assert.ok(r.ok);
  assert.deepEqual(
    r.entreprises.map((e) => [e.uid, e.enLiquidation]),
    [
      ["CHE100000101", false],
      ["CHE100000102", true],
    ],
  );
  const trop = await lireCantonAuRegistre("NE", { fetch: reponse(Array.from({ length: IMPORT_LIMITE }, (_, i) => ligne({ uid: `CHE${200000000 + i}`, nom: "X architecte", id: i }))) });
  assert.deepEqual(trop, { ok: false, raison: "tronquee" });
  const muet = await lireCantonAuRegistre("NE", { fetch: (async () => new Response("non", { status: 503 })) as unknown as typeof fetch });
  assert.deepEqual(muet, { ok: false, raison: "reponse" });
});

test("noms traduits : la raison sociale est choisie par langue (français, sans langue, allemand, italien, anglais)", async () => {
  const r = await lireCantonAuRegistre("FR", {
    fetch: reponse([
      ligne({ uid: "CHE100000201", nom: "Zorglub Architektur AG", canton: "FR", langue: "de", id: 1 }),
      ligne({ uid: "CHE100000201", nom: "Zorglub Architecture Ltd", canton: "FR", langue: "en", id: 1 }),
      ligne({ uid: "CHE100000201", nom: "Zorglub Architecture SA", canton: "FR", langue: "fr", id: 1 }),
      ligne({ uid: "CHE100000202", nom: "Bidule Architetto SA", canton: "FR", langue: "it", id: 2 }),
      ligne({ uid: "CHE100000202", nom: "Bidule Architekt AG", canton: "FR", langue: "de", id: 2 }),
      ligne({ uid: "CHE100000203", nom: "Truc Architects Ltd", canton: "FR", langue: "en", id: 3 }),
      ligne({ uid: "CHE100000203", nom: "Truc architectes", canton: "FR", langue: "", id: 3 }),
    ]),
  });
  assert.ok(r.ok);
  assert.deepEqual(
    r.entreprises.map((e) => e.nom),
    ["Zorglub Architecture SA", "Truc architectes", "Bidule Architekt AG"],
  );
  assert.deepEqual(lignesParLangue([{ langue: { value: "xx" } }, { langue: { value: "it" } }]), [{ langue: { value: "it" } }, { langue: { value: "xx" } }]);
});

test("le plan : créer, liquidation, déjà là par le n° IDE, compléter sans écraser", () => {
  const nouvelle = entreprise();
  const liq = entreprise({ enLiquidation: true });
  const connue = entreprise({ nom: "Bureau Zorglub Connu SA" });
  const aCompleter = entreprise({ nom: "Zorglub Essai SA", canton: "FR" });
  const fs = [
    fiche({ name_key: "bureau zorglub connu", source_nom: "zefix", source_id: connue.uid, canton: "FR", address: "Rue X 1, 1700 Fribourg" }),
    fiche({ name_key: "zorglub essai", canton: "FR", address: "Adresse saisie 9, 1700 Fribourg" }),
  ];
  const p = plan([nouvelle, liq, connue, aCompleter], fs);
  assert.deepEqual(sorts(p), ["creer", "liquidation", "deja-la", "completer"]);
  const c = p[3] as Extract<Decision, { sort: "completer" }>;
  // L'adresse saisie n'est pas écrasée ; le canton est déjà là ; seule la source est posée.
  assert.deepEqual(Object.keys(c.complement).sort(), ["source_id", "source_lu_le", "source_nom", "source_url"]);
  assert.equal(c.complement.source_id, aCompleter.uid);
});

test("le plan : homonyme d'un autre canton, autre n° IDE, nom trop court → à voir, rien n'est écrit", () => {
  const p = plan(
    [entreprise({ nom: "Zorglub Essai SA", canton: "VD" }), entreprise({ nom: "Bureau Zorglub Deux Sàrl", canton: "GE" }), entreprise({ nom: "AB SA" })],
    [fiche({ name_key: "zorglub essai", canton: "FR" }), fiche({ name_key: "bureau zorglub deux", source_nom: "zefix", source_id: "CHE999999999", canton: "GE" })],
  );
  // Dans l'ordre fixe du plan : Vaud, Fribourg, Genève.
  assert.deepEqual(sorts(p), ["a-voir:homonyme-autre-canton", "a-voir:nom-trop-court", "a-voir:autre-numero-ide"]);
});

test("le plan : deux homonymes nouveaux, le premier (Vaud avant Genève) est créé, le second va dans « à voir »", () => {
  const ge = entreprise({ nom: "Zorglub Nouveau SA", canton: "GE" });
  const vd = entreprise({ nom: "Zorglub Nouveau Sàrl", canton: "VD" });
  const p = plan([ge, vd], []);
  assert.deepEqual(
    p.map((d) => [d.e.canton, d.sort === "a-voir" ? d.raison : d.sort]),
    [
      ["VD", "creer"],
      ["GE", "homonyme-nouveau"],
    ],
  );
});

test("le plan : le siège est créé avant sa succursale, même si la succursale est vaudoise", () => {
  const succ = entreprise({ nom: "Zorglub Siège SA, succursale de Lausanne", canton: "VD", succursale: true });
  const siege = entreprise({ nom: "Zorglub Siège SA", canton: "GE" });
  assert.deepEqual(
    plan([succ, siege], []).map((d) => [d.e.canton, d.sort === "a-voir" ? d.raison : d.sort]),
    [
      ["GE", "creer"],
      ["VD", "succursale"],
    ],
  );
  // Une succursale dont le siège n'est pas lu : créée à part, et comptée pour le bilan.
  const seule = entreprise({ nom: "Zorglub Ailleurs AG, Zweigniederlassung Genf", canton: "GE", succursale: true });
  const p = plan([seule], []);
  assert.deepEqual(sorts(p), ["creer"]);
  assert.deepEqual(succursalesCreees(p), { GE: 1, total: 1 });
  // Reconnue aussi par sa forme juridique, sans mention dans le nom.
  const parForme = entreprise({ nom: "Zorglub Siège SA", canton: "VD", forme: "Succursale suisse inscrite au registre du commerce" });
  assert.deepEqual(sorts(plan([parForme, siege], [])), ["creer", "a-voir:succursale"]);
});

test("le plan : fiche sans canton complétée s'il n'y a qu'un candidat dans les quatre cantons ; sinon à voir", () => {
  const seule = entreprise({ nom: "Zorglub Essai SA", canton: "NE" });
  const fs = [fiche({ name_key: "zorglub essai", canton: null })];
  const p1 = plan([seule], fs);
  assert.deepEqual(sorts(p1), ["completer"]);
  assert.equal((p1[0] as Extract<Decision, { sort: "completer" }>).complement.canton, "NE");
  // Une adresse étrangère (un bureau français qui dépose à Genève) : à voir, rien n'est écrit.
  const etrangere = [fiche({ name_key: "zorglub essai", canton: null, address: "12 rue Fictive, 74100 Annemasse, France" })];
  assert.deepEqual(sorts(plan([seule], etrangere)), ["a-voir:fiche-sans-canton-ailleurs"]);
  // La même adresse que le registre (code postal 1700 de l'entreprise d'essai) : complétée.
  assert.deepEqual(sorts(plan([entreprise({ nom: "Zorglub Essai SA", canton: "FR" })], [fiche({ name_key: "zorglub essai", canton: null, address: "Rue Fictive 2, 1700 Fribourg" })])), ["completer"]);
  assert.equal(adresseCompatible(null, "1700"), true);
  assert.equal(adresseCompatible("17000 Ville", "1700"), false);
  assert.equal(adresseCompatible("Rue X 1, 1700 Fribourg", null), false);
  // Un seul canton lu : on ne peut pas compter les homonymes.
  assert.deepEqual(sorts(plan([seule], fs, false)), ["a-voir:fiche-sans-canton"]);
  // Deux candidats (l'un en liquidation compte aussi) : à voir, les deux.
  const autre = entreprise({ nom: "Zorglub Essai Sàrl en liquidation", canton: "VD", enLiquidation: true });
  assert.deepEqual(sorts(plan([seule, autre], fs)), ["liquidation", "a-voir:plusieurs-candidats"]);
});

test("le plan : fiche du même canton, deux homonymes dans ce canton → à voir ; un homonyme ailleurs n'empêche pas", () => {
  const fs = [fiche({ name_key: "zorglub essai", canton: "FR" })];
  const a = entreprise({ nom: "Zorglub Essai SA", canton: "FR" });
  const b = entreprise({ nom: "Zorglub Essai Sàrl", canton: "FR" });
  assert.deepEqual(sorts(plan([a, b], fs)), ["a-voir:plusieurs-candidats", "a-voir:plusieurs-candidats"]);
  const ailleurs = entreprise({ nom: "Zorglub Essai Sàrl", canton: "GE" });
  assert.deepEqual(sorts(plan([a, ailleurs], fs)), ["completer", "a-voir:homonyme-autre-canton"]);
});

test("le plan : une fiche « ne plus contacter » n'est jamais touchée", () => {
  const e = entreprise({ nom: "Zorglub Essai SA", canton: "FR" });
  const p = plan([e], [fiche({ name_key: "zorglub essai", canton: "FR", ne_plus_contacter: true })]);
  assert.equal(p[0].sort, "deja-la");
  assert.equal((p[0] as Extract<Decision, { sort: "deja-la" }>).neplusContacter, true);
});

test("la fiche à créer : origine « annuaire », source, canton ; une raison individuelle sans la rue", () => {
  const bureau = entreprise({ nom: "Zorglub Architectes SA", canton: "VD", codePostal: "1000", localite: "Lausanne" });
  const l = ligneACreer(bureau, "zorglub architectes", MAINTENANT);
  assert.equal(l.origine, "annuaire");
  assert.equal(l.source_nom, "zefix");
  assert.equal(l.source_id, bureau.uid);
  assert.equal(l.canton_source, "annuaire");
  assert.equal(l.address, "Rue de l'Essai 1, 1000 Lausanne");
  const perso = entreprise({ nom: "Zorglub Fictif, architecte", forme: "Entreprise individuelle", codePostal: "1000", localite: "Lausanne" });
  assert.equal(ligneACreer(perso, "zorglub fictif architecte", MAINTENANT).address, "1000 Lausanne");
});

test("le bilan : par canton et par sort", () => {
  const b = bilanDuPlan([
    { sort: "creer", e: entreprise({ canton: "VD" }) },
    { sort: "creer", e: entreprise({ canton: "VD" }) },
    { sort: "liquidation", e: entreprise({ canton: "GE" }) },
  ]);
  assert.equal(b.VD.creer, 2);
  assert.equal(b.GE.liquidation, 1);
  assert.equal(b.total.creer, 2);
  assert.equal(b.total["a-voir"], 0);
});

// ---------------------------------------------------------------------------------------------------------------------
// L'exécution et la défaite sur une table en mémoire.

type Ligne = FicheImport & Record<string, unknown>;

function fausseBase(depart: Ligne[] = []) {
  const lignes: Ligne[] = depart.map((l) => ({ created_at: "t0", updated_at: "t0", ...l }));
  const appels = { inserts: [] as number[], refus: 0 };
  let refuserLeProchainPaquet = false;
  const base: BaseImport & BaseDefaire & { lignes: Ligne[]; appels: typeof appels; refuser(): void } = {
    lignes,
    appels,
    refuser: () => (refuserLeProchainPaquet = true),
    async lireFiches() {
      return lignes.map((l) => ({ ...l }));
    },
    async inserer(nouvelles) {
      appels.inserts.push(nouvelles.length);
      if (refuserLeProchainPaquet && nouvelles.length > 1) {
        refuserLeProchainPaquet = false;
        appels.refus++;
        return { ok: false, code: "23505" };
      }
      for (const x of nouvelles) if (lignes.some((l) => l.name_key === x.name_key || (l.source_nom === x.source_nom && l.source_id === x.source_id))) return { ok: false, code: "23505" };
      const creees = nouvelles.map((x) => ({ ...x, id: crypto.randomUUID(), nature: null, ne_plus_contacter: false, created_at: "t1", updated_at: "t1" }) as unknown as Ligne);
      lignes.push(...creees);
      return { ok: true, creees: creees.map((c) => ({ id: c.id, name_key: c.name_key, source_id: c.source_id })) };
    },
    async completer(id, champs) {
      const l = lignes.find((x) => x.id === id);
      if (!l || l.ne_plus_contacter) return false;
      if (("address" in champs && l.address) || ("canton" in champs && l.canton) || ("source_nom" in champs && l.source_nom)) return false;
      Object.assign(l, champs, { updated_at: "t2" });
      return true;
    },
    async creeesLe(dates) {
      return lignes.filter((l) => l.origine === "annuaire" && dates.includes(String(l.source_lu_le))).map((l) => l.id);
    },
    async etat(ids) {
      return new Map(
        lignes
          .filter((l) => ids.includes(l.id))
          .map((l) => [
            l.id,
            { origine: String(l.origine), source_nom: l.source_nom, source_id: l.source_id, modifiee: l.updated_at !== l.created_at, rattachee: l.rattachee === true, ne_plus_contacter: l.ne_plus_contacter } satisfies EtatFiche,
          ]),
      );
    },
    async supprimer(ids) {
      const avant = lignes.length;
      for (let i = lignes.length - 1; i >= 0; i--) if (ids.includes(lignes[i].id)) lignes.splice(i, 1);
      return avant - lignes.length;
    },
    async valeurs(id, champs) {
      const l = lignes.find((x) => x.id === id);
      return l ? Object.fromEntries(champs.map((c) => [c, l[c] ?? null])) : null;
    },
    async vider(id, champs: Complement) {
      const l = lignes.find((x) => x.id === id);
      if (!l) return false;
      for (const c of Object.keys(champs)) l[c] = null;
      return true;
    },
  };
  return base;
}

const plusieurs = (k: number, canton: SigleCanton = "VD") => Array.from({ length: k }, () => entreprise({ canton }));

test("l'exécution : par paquets de 50, journal au fil de l'eau ; relancée, elle ne crée rien de plus", async () => {
  const base = fausseBase([{ ...fiche({ name_key: "zorglub essai", canton: "FR" }), origine: "avis" }]);
  const es = [...plusieurs(120), entreprise({ nom: "Zorglub Essai SA", canton: "FR" })];
  const journal: LigneJournal[] = [];
  const p = plan(es, await base.lireFiches());
  const r = await executerPlan(base, p, { maintenant: MAINTENANT, journal: (l) => journal.push(l) });
  assert.equal(r.creees, 120);
  assert.equal(r.completees, 1);
  assert.deepEqual(base.appels.inserts, [PAQUET, PAQUET, 20]);
  assert.equal(journal.filter((l) => l.type === "cree").length, 120);
  // Le journal ne garde que ce que la défaite lit : aucun nom.
  assert.deepEqual(Object.keys(journal.find((l) => l.type === "cree")!).sort(), ["id", "type", "uid"]);
  assert.equal(journal.filter((l) => l.type === "complete").length, 1);

  const p2 = plan(es, await base.lireFiches());
  assert.deepEqual(bilanDuPlan(p2).total, { creer: 0, completer: 0, "deja-la": 121, liquidation: 0, "a-voir": 0 });
});

test("l'exécution : un paquet refusé est repris fiche par fiche ; une coupure se reprend sans doublon", async () => {
  const base = fausseBase();
  const es = plusieurs(60);
  base.refuser();
  const r = await executerPlan(base, plan(es, []), { maintenant: MAINTENANT, journal: () => {} });
  assert.equal(r.creees, 60);
  assert.equal(base.appels.refus, 1);
  assert.equal(base.lignes.length, 60);

  // Une coupure : seule une partie a été créée ; la reprise crée le reste, sans doublon.
  const base2 = fausseBase();
  await executerPlan(base2, plan(es.slice(0, 25), []), { maintenant: MAINTENANT, journal: () => {} });
  const reprise = plan(es, await base2.lireFiches());
  assert.equal(bilanDuPlan(reprise).total.creer, 35);
  await executerPlan(base2, reprise, { maintenant: MAINTENANT, journal: () => {} });
  assert.equal(base2.lignes.length, 60);
});

test("défaire : supprime les fiches créées et intactes, remet à vide les compléments, garde ce qui a changé", async () => {
  const depart = { ...fiche({ name_key: "zorglub essai", canton: "FR" }), origine: "avis" } as Ligne;
  const touchee = { ...fiche({ name_key: "zorglub touche", canton: null }), origine: "avis" } as Ligne;
  const base = fausseBase([depart, touchee]);
  const avant = JSON.stringify(base.lignes);
  const es = [...plusieurs(5), entreprise({ nom: "Zorglub Essai SA", canton: "FR" }), entreprise({ nom: "Zorglub Touche Sàrl", canton: "GE" })];
  const journal: LigneJournal[] = [{ type: "debut", lu_le: MAINTENANT, hote: "127.0.0.1", cantons: ["VD", "FR", "GE", "NE"] }];
  await executerPlan(base, plan(es, await base.lireFiches()), { maintenant: MAINTENANT, journal: (l) => journal.push(l) });
  assert.equal(base.lignes.length, 7);

  // Après l'import : une fiche créée a reçu un e-mail (modifiée), une autre un chantier ; une complétée a changé de canton.
  const creees = base.lignes.filter((l) => l.origine === "annuaire");
  Object.assign(creees[0], { updated_at: "t9" });
  Object.assign(creees[1], { rattachee: true });
  // Une fiche créée dont la ligne de journal s'est perdue (coupure) : retrouvée par sa date de lecture.
  const perdue = journal.findIndex((l) => l.type === "cree" && l.id === creees[2].id);
  journal.splice(perdue, 1);

  const texte = journal.map((l) => JSON.stringify(l)).join("\n") + "\nligne abîmée\n";
  const relu = lireJournal(texte);
  assert.equal(relu.illisibles, 1);

  const blanc = await defaireImport(base, relu.lignes, { aBlanc: true });
  assert.equal(blanc.supprimees, 3);
  // Le tableau dit combien de fiches portent la date en base (5) et combien le journal en dit (4 : une ligne perdue).
  assert.equal(blanc.enBaseALaDate, 5);
  assert.equal(blanc.dansLeJournal, 4);
  assert.equal(base.lignes.length, 7);

  const r = await defaireImport(base, relu.lignes, { aBlanc: false });
  assert.equal(r.supprimees, 3);
  assert.equal(r.viderees, 2);
  assert.deepEqual(r.gardees.map((g) => g.raison).sort(), ["modifiée depuis l'import", "un chantier, un client, une recherche ou une personne s'y rattache"]);
  // Les fiches d'avant sont revenues à leur état (hors date de modification).
  // (un champ remis à vide vaut un champ absent)
  const propre = (ls: Ligne[]) =>
    JSON.stringify(ls.filter((l) => l.origine !== "annuaire").map(({ updated_at, ...l }) => (void updated_at, Object.fromEntries(Object.entries(l).filter(([, v]) => v !== null && v !== undefined)))));
  assert.equal(propre(base.lignes), propre(JSON.parse(avant)));

  // Relancée, la défaite ne fait plus rien.
  const encore = await defaireImport(base, relu.lignes, { aBlanc: false });
  assert.equal(encore.supprimees + encore.viderees, 0);
});

test("défaire : un complément modifié depuis l'import est gardé", async () => {
  const f = { ...fiche({ name_key: "zorglub essai", canton: null }), origine: "avis" } as Ligne;
  const base = fausseBase([f]);
  const journal: LigneJournal[] = [];
  await executerPlan(base, plan([entreprise({ nom: "Zorglub Essai SA", canton: "VD" })], await base.lireFiches()), { maintenant: MAINTENANT, journal: (l) => journal.push(l) });
  base.lignes[0].address = "Adresse corrigée par un membre";
  const r = await defaireImport(base, journal, { aBlanc: false });
  assert.equal(r.viderees, 0);
  assert.deepEqual(
    r.gardees.map((g) => g.raison),
    ["complétée par l'import puis modifiée depuis"],
  );
});
