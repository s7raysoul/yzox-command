import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import { ACHETEURS_HORS_APPLICATION, acheteursDuGroupe } from "./acheteurs";
import {
  LECTURE_BLOQUEE_MS,
  LECTURE_EN_ATTENTE_MS,
  aRelire,
  chargeLue,
  cheminDuFichier,
  etatDeLaLecture,
  meilleureLecture,
  nomMontre,
  phraseDuResultat,
  refusDeLaBase,
  repartirLesLectures,
  resultatLu,
  type TacheLue,
  LECTURES_PAR_JOUR,
  PLAFOND_DU_JOUR,
  debutDuJourAZurich,
} from "./depot";
import { doublureAchatsDemandee } from "./doublure";
import { aRedessiner, dimensionsReduites, formatDuFichier } from "./fichier-navigateur";
import { fabriquerEntree, lireReponseIA, type LectureIA } from "./lecture-facture";
import type { LectureBrute } from "./lecture-facture-ia";
import { md5 } from "./md5";
import { MODELE_RELECTURE, chaineOuverte, enchainer, reprendreAvantLaCollecte, retenir, retirerLeFichierLaisseTombe, runAchat, sansDonneesPersonnelles } from "./tache";
import { gestesDesLignesPermis } from "./prix-achat";
import { readFileSync } from "node:fs";

// Déposer des factures : la partie pure du dépôt, et la tâche de lecture avec une fausse IA et une fausse base (aucun appel
// réel : l'essai payant est clos).

test("md5 du navigateur : identique à celui de node, pour toutes les longueurs (bords des blocs de 64 octets)", () => {
  for (const n of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 1000, 100_003]) {
    const octets = new Uint8Array(randomBytes(n));
    assert.equal(md5(octets), createHash("md5").update(octets).digest("hex"), `${n} octets`);
  }
  assert.equal(md5(new TextEncoder().encode("abc")), "900150983cd24fb0d6963f7d28e17f72");
});

test("charge d'une lecture : empreinte md5 et extension comprises, nom sans chemin ; sinon rien", () => {
  assert.deepEqual(chargeLue({ md5: "A".repeat(32), ext: "pdf", nom: "C:\\Chantier X\\Facture.pdf" }), { md5: "a".repeat(32), ext: "pdf", nom: "Facture.pdf" });
  assert.equal(chargeLue({ md5: "a".repeat(31), ext: "pdf" }), null);
  assert.equal(chargeLue({ md5: "a".repeat(32), ext: "heic" }), null);
  assert.equal(chargeLue(null), null);
  assert.equal(cheminDuFichier({ md5: "b".repeat(32), ext: "jpg" }), `${"b".repeat(32)}.jpg`);
  assert.equal(nomMontre(""), "Fichier sans nom");
});

test("fichiers du navigateur : format, HEIC à convertir, photo réduite au plus long côté de 2576 px", () => {
  assert.equal(formatDuFichier("application/pdf", "x"), "pdf");
  assert.equal(formatDuFichier("", "Facture.PDF"), "pdf");
  assert.equal(formatDuFichier("image/heic", "IMG_1.HEIC"), "heic");
  assert.equal(formatDuFichier("", "IMG_1.heif"), "heic");
  assert.equal(formatDuFichier("image/jpeg", "a.jpg"), "jpg");
  assert.equal(formatDuFichier("application/zip", "a.zip"), null);
  assert.deepEqual(dimensionsReduites(4032, 3024), { largeur: 2576, hauteur: 1932 });
  assert.deepEqual(dimensionsReduites(1200, 1600), { largeur: 1200, hauteur: 1600 });
  assert.equal(aRedessiner("heic", 1000, 100, 100), true);
  assert.equal(aRedessiner("jpg", 6 * 1024 * 1024, 2000, 1500), true);
  assert.equal(aRedessiner("jpg", 2 * 1024 * 1024, 4032, 3024), true);
  assert.equal(aRedessiner("png", 1024 * 1024, 1500, 2000), false);
});

test("acheteurs du groupe : les entreprises d'Erigo, plus APS Concept Sàrl (hors d'Erigo), sans doublon", () => {
  assert.ok(ACHETEURS_HORS_APPLICATION.includes("APS Concept Sàrl"));
  assert.deepEqual(acheteursDuGroupe(["FS Carrelage", " fs carrelage ", null, "Uniform"]), ["FS Carrelage", "Uniform", "APS Concept Sàrl"]);
});

test("la doublure de l'IA des factures : jamais chez l'hébergeur ni sur une base qui n'est pas locale", () => {
  const local = { ACHATS_IA_DOUBLURE: "/tmp/d.json", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" };
  assert.deepEqual(doublureAchatsDemandee(local), { fichier: "/tmp/d.json" });
  assert.equal(doublureAchatsDemandee({}), null);
  assert.ok("refus" in (doublureAchatsDemandee({ ...local, NODE_ENV: "production" }) ?? {}));
  assert.ok("refus" in (doublureAchatsDemandee({ ...local, NETLIFY: "true" }) ?? {}));
  assert.ok("refus" in (doublureAchatsDemandee({ ...local, NEXT_PUBLIC_SUPABASE_URL: "https://rfpyxplthdvhybsecnfl.supabase.co" }) ?? {}));
});

// ---------------------------------------------------------------------------------------------------------------------------
// Lectures d'essai (inventées pour les tests, jamais écrites nulle part).

const LIGNE = { rubrique: "", commande: "", position: "1", article: "100", designation: "Vis d'essai", complement: "", unite: "PCE", prix_brut: "", rabais: "", majoration: "", prix_pour: "", nature: "article", hors_total: false };

function brut({ fournisseur = "Fournisseur Essai SA", type = "facture", total = "100.00", lignes = [{ quantite: "10", prix_net: "10.00", montant: "100.00" }], illisibles = [] as { texte: string; raison: string }[] } = {}) {
  return {
    document: { fournisseur, type_document: type, pourquoi_autre: type === "autre" ? "bon de livraison sans prix" : "", numero: "1001", version: "", date: "2026-11-02", monnaie: "CHF", total_ht: total },
    lignes: lignes.map((l) => ({ ...LIGNE, ...l })),
    lignes_illisibles: illisibles,
  };
}

const entree = (b: unknown) => {
  const l = lireReponseIA(b);
  assert.ok(!("erreur" in l));
  return fabriquerEntree(l as LectureIA, { empreinte: "c".repeat(32) });
};

test("seconde lecture : seulement quand le document n'est pas rendu juste ; la meilleure des deux est gardée", () => {
  const juste = entree(brut());
  const ecart = entree(brut({ total: "120.00" }));
  const autre = entree(brut({ type: "autre", lignes: [] }));
  const deCote = entree(brut({ illisibles: [{ texte: "2 | Clou ?? | 9.10", raison: "chiffre taché" }] }));
  assert.equal(aRelire(juste), false);
  assert.equal(aRelire(ecart), true);
  assert.equal(aRelire(autre), true);
  assert.equal(aRelire(deCote), true);
  assert.equal(aRelire({ erreur: "rien" }), true);
  const a = { entree: ecart, modele: "haiku" };
  const b = { entree: juste, modele: "sonnet" };
  assert.equal(meilleureLecture(a, b), b);
  assert.equal(meilleureLecture(b, a), b);
  // « Pas un achat » ne l'emporte jamais sur un document lu juste ; un illisible ne l'emporte sur rien.
  assert.equal(meilleureLecture({ entree: autre, modele: "haiku" }, b), b);
  assert.equal(meilleureLecture({ entree: { erreur: "x" }, modele: "haiku" }, { entree: autre, modele: "sonnet" }).modele, "sonnet");
  assert.equal(meilleureLecture({ entree: deCote, modele: "haiku" }, b), b);
  assert.equal(meilleureLecture(a, null), a);
});

test("refus de la base, en mots : numéro d'une autre facture, prix pour 100, rabais, majoration ; jamais un code", () => {
  assert.match(refusDeLaBase({ code: "23505", message: "porte le numéro d'une autre facture" }), /numéro d'une autre facture/);
  assert.match(refusDeLaBase({ code: "22023", message: "Ligne 2 : prix net par unité 0.1 × prix pour 100 = 10 ≠ prix net 11" }), /pour 100/);
  assert.match(refusDeLaBase({ code: "22023", message: "Ligne 1 : rabais 5 : un rabais s'écrit négatif" }), /rabais positif/);
  assert.match(refusDeLaBase({ code: "22023", message: "Ligne 1 : majoration -5" }), /majoration négative/);
  assert.match(refusDeLaBase({ code: "XX000", message: "autre chose" }), /Rien n'est entré/);
});

test("état d'une lecture : en file, se lit, lue, pas lue ; bloquée au-delà de son délai, en attente si elle ne part pas", () => {
  const t0 = Date.parse("2026-11-26T10:00:00Z");
  const iso = (ms: number) => new Date(ms).toISOString();
  assert.equal(etatDeLaLecture({ status: "queued", created_at: iso(t0), started_at: null }, t0 + 1000), "file");
  assert.equal(etatDeLaLecture({ status: "queued", created_at: iso(t0), started_at: null }, t0 + LECTURE_EN_ATTENTE_MS + 1), "attente");
  assert.equal(etatDeLaLecture({ status: "running", created_at: iso(t0), started_at: iso(t0) }, t0 + 60_000), "lit");
  assert.equal(etatDeLaLecture({ status: "running", created_at: iso(t0), started_at: iso(t0) }, t0 + LECTURE_BLOQUEE_MS + 1), "interrompue");
  assert.equal(etatDeLaLecture({ status: "done", created_at: iso(t0), started_at: iso(t0) }, t0), "lue");
  assert.equal(etatDeLaLecture({ status: "error", created_at: iso(t0), started_at: iso(t0) }, t0), "echec");
});

test("les lectures réparties : en lecture tant qu'une se lit, échecs à relancer, le reste sans geste ; phrases de la maquette", () => {
  const t0 = Date.parse("2026-11-26T10:00:00Z");
  const t = (id: string, status: string, issue?: string, il = 0): TacheLue => ({
    id,
    status,
    created_at: new Date(t0 - il).toISOString(),
    started_at: status === "queued" ? null : new Date(t0 - il).toISOString(),
    error: status === "error" ? "Le service d'IA n'a pas répondu : relancez la lecture." : null,
    nom: `${id}.pdf`,
    resultat: issue ? resultatLu({ issue, nom: `${id}.pdf`, documentId: "d", fournisseur: "F", type: "facture", numero: "1", monnaie: "CHF", total: 10, lignes: 3, deposeLe: "2026-11-11T08:00:00Z", pourquoi: "On y lit un bon de livraison, sans prix" }) : null,
  });
  const taches = [t("a", "running"), t("b", "done", "lue", 60_000), t("c", "error"), t("d", "done", "deja", 3600_000), t("e", "done", "ecart"), t("f", "queued")];
  const r = repartirLesLectures(taches, t0);
  assert.deepEqual(r.recentes.map((x) => x.id), ["a", "b", "e", "f"]);
  assert.deepEqual(r.echecs.map((x) => x.id), ["c"]);
  assert.deepEqual(r.reste.map((x) => x.id), ["b", "d"]);
  // Plus rien ne se lit : « Factures en lecture » se ferme.
  assert.deepEqual(repartirLesLectures([t("b", "done", "lue")], t0).recentes, []);
  const court = () => "le 11 nov.";
  assert.deepEqual(phraseDuResultat(taches[1].resultat!, court), { titre: "Lue, total juste", detail: "3 lignes lues, leurs prix sont entrés." });
  assert.deepEqual(phraseDuResultat(taches[3].resultat!, court), { titre: "Déjà connue", detail: "Cette facture est déjà là, déposée le 11 nov. : rien n'est fait." });
  assert.equal(phraseDuResultat(resultatLu({ issue: "pas_facture", nom: "x", pourquoi: "On y lit un bon de livraison, sans prix" })!, court)?.detail, "On y lit un bon de livraison, sans prix. Rien n'est entré.");
  assert.equal(phraseDuResultat(resultatLu({ issue: "illisible", nom: "x", pourquoi: "" })!, court)?.titre, "Illisible");
  assert.equal(phraseDuResultat(taches[4].resultat!, court), null, "un total différent attend un choix : pas dans « Le reste »");
});

// ---------------------------------------------------------------------------------------------------------------------------
// La tâche de lecture, avec une fausse base et une fausse IA.

type Appels = { ia: string[]; rpc: { fn: string; args: Record<string, unknown> }[]; retires: string[]; jobs: unknown[] };

function monde(options: { deja?: boolean; rpc?: { data?: unknown; error?: { code: string; message: string } }; bruts?: unknown[]; panneSeconde?: boolean } = {}) {
  const octets = new TextEncoder().encode("une facture d'essai");
  const empreinte = createHash("md5").update(octets).digest("hex");
  const appels: Appels = { ia: [], rpc: [], retires: [], jobs: [] };
  const bruts = [...(options.bruts ?? [brut()])];
  const resoudre = (table: string, op: string, filtres: Record<string, unknown>, valeurs: unknown) => {
    if (table === "prix_achat_documents") {
      if (filtres.empreinte_fichier) return { data: options.deja ? { id: "doc-deja", depose_le: "2026-11-11T08:00:00Z" } : null, error: null };
      return { data: { depose_le: "2026-11-10T08:00:00Z", chemin_fichier: "autre.pdf" }, error: null };
    }
    if (table === "companies") return { data: [{ name: "FS Carrelage" }, { name: "Uniform" }], error: null };
    if (table === "jobs" && op === "update") {
      appels.jobs.push(valeurs);
      return { data: null, error: null };
    }
    return { data: null, error: null };
  };
  const admin = {
    from(table: string) {
      let op = "select";
      let valeurs: unknown = null;
      const filtres: Record<string, unknown> = {};
      const chaine = {
        select: () => chaine,
        update: (v: unknown) => ((op = "update"), (valeurs = v), chaine),
        eq: (c: string, v: unknown) => ((filtres[c] = v), chaine),
        maybeSingle: async () => resoudre(table, op, filtres, valeurs),
        then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(resoudre(table, op, filtres, valeurs)).then(ok, ko),
      };
      return chaine;
    },
    storage: {
      from: () => ({
        download: async () => ({ data: new Blob([octets]), error: null }),
        remove: async (p: string[]) => (appels.retires.push(...p), { data: p.map((name) => ({ name })), error: null }),
      }),
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      appels.rpc.push({ fn, args });
      return options.rpc ?? { data: { id: "doc-1", action: "cree", verdict: "juste", ecart: 0, somme_des_lignes: 100, nombre_lignes: 1 }, error: null };
    },
  };
  const lire = async ({ modele = "" }: { modele?: string }, o?: { signal?: AbortSignal }): Promise<LectureBrute> => {
    appels.ia.push(modele);
    if (!o?.signal) throw new Error("appel à l'IA sans limite de temps");
    if (options.panneSeconde && appels.ia.length === 2) throw new Error("coupure");
    return { brut: bruts.shift() ?? null, model: modele, stopReason: "end_turn", usage: { input: 10_000, output: 2_000, cacheEcrit: 0, cacheLu: 0 }, dureeMs: 1 };
  };
  const payload = { md5: empreinte, ext: "pdf", nom: "Facture chantier Dupont.pdf" };
  const lancer = (avant?: unknown) =>
    runAchat(admin as unknown as Parameters<typeof runAchat>[0], { jobId: "job-1", payload, avant }, { lire, entreprises: ["FS Carrelage", "Uniform"] });
  return { appels, lancer, chemin: `${empreinte}.pdf` };
}

test("tâche : un fichier déjà connu (même empreinte) répond « Déjà connue » sans lire ni payer, son fichier reste", async () => {
  const m = monde({ deja: true });
  const r = await m.lancer();
  assert.equal(r.issue, "deja");
  assert.deepEqual(m.appels.ia, []);
  assert.deepEqual(m.appels.rpc, []);
  assert.deepEqual(m.appels.retires, []);
});

test("tâche : lue juste par Haiku, une seule lecture, enregistrée par la seule porte ; la lecture payée est gardée dans la tâche", async () => {
  const m = monde();
  const r = await m.lancer();
  assert.equal(r.issue, "lue");
  assert.deepEqual(m.appels.ia, ["claude-haiku-5-5"]);
  assert.equal(m.appels.rpc.length, 1);
  assert.equal(m.appels.rpc[0].fn, "prix_achat_enregistrer");
  const doc = m.appels.rpc[0].args.p_document as Record<string, unknown>;
  assert.deepEqual(doc.lignes_de_cote, []);
  assert.equal(doc.chemin_fichier, m.chemin);
  assert.equal("nom_fichier" in doc, false, "le nom d'origine ne va jamais en base");
  assert.equal(JSON.stringify(m.appels.rpc).includes("Dupont"), false);
  assert.equal(r.nom, "Facture chantier Dupont.pdf");
  assert.ok((r.cout_usd ?? 0) > 0);
  assert.equal(m.appels.jobs.length, 1, "la lecture payée est gardée avant l'écriture");
});

test("tâche : total différent à la première lecture → seconde lecture par Sonnet, la juste est gardée", async () => {
  const m = monde({ bruts: [brut({ total: "120.00" }), brut()] });
  const r = await m.lancer();
  assert.deepEqual(m.appels.ia, ["claude-haiku-5-5", MODELE_RELECTURE]);
  assert.equal(r.issue, "lue");
});

test("tâche : lignes mises de côté envoyées à la base telles qu'imprimées (texte et raison)", async () => {
  const deCote = brut({ total: "109.10", illisibles: [{ texte: "2 | Clou ?? | 9.10", raison: "chiffre taché" }] });
  const m = monde({ bruts: [deCote, deCote], rpc: { data: { id: "doc-2", action: "cree", verdict: "écart", ecart: 9.1, somme_des_lignes: 100 } } });
  const r = await m.lancer();
  assert.equal(r.issue, "de_cote");
  assert.deepEqual((m.appels.rpc[0].args.p_document as Record<string, unknown>).lignes_de_cote, [{ texte: "2 | Clou ?? | 9.10", raison: "chiffre taché" }]);
});

test("tâche : pas un achat, ou une facture de vente du groupe (APS Concept) : rien n'est écrit, le fichier est retiré du seau", async () => {
  const m = monde({ bruts: [brut({ type: "autre", lignes: [] }), brut({ type: "autre", lignes: [] })] });
  const r = await m.lancer();
  assert.equal(r.issue, "pas_facture");
  assert.deepEqual(m.appels.rpc, []);
  assert.deepEqual(m.appels.retires, [m.chemin]);
  const vente = monde({ bruts: [brut({ fournisseur: "APS Concept, Sàrl" }), brut({ fournisseur: "APS Concept Sàrl" })] });
  const rv = await vente.lancer();
  assert.equal(rv.issue, "pas_facture");
  assert.match((rv as { pourquoi: string }).pourquoi, /facture de vente/);
  assert.deepEqual(vente.appels.rpc, []);
});

test("tâche : illisible → rien n'est écrit, le fichier est retiré", async () => {
  const m = monde({ bruts: [null, null] });
  const r = await m.lancer();
  assert.equal(r.issue, "illisible");
  assert.deepEqual(m.appels.rpc, []);
  assert.deepEqual(m.appels.retires, [m.chemin]);
});

test("tâche : « double » (même facture, autre fichier) → « Déjà connue », notre fichier est retiré, l'autre reste", async () => {
  const m = monde({ rpc: { data: { id: "doc-ancien", action: "double", verdict: "juste" } } });
  const r = await m.lancer();
  assert.equal(r.issue, "deja");
  assert.deepEqual(m.appels.retires, [m.chemin]);
});

test("tâche : relancée, elle reprend la lecture déjà payée (aucun appel à l'IA) ; un refus de la base lève une phrase", async () => {
  const m = monde();
  const premiere = monde();
  await premiere.lancer();
  const gardee = (premiere.appels.jobs[0] as { result: { lecture: unknown } }).result.lecture;
  const r = await m.lancer({ nom: "x", lecture: gardee });
  assert.equal(r.issue, "lue");
  assert.deepEqual(m.appels.ia, []);
  const refus = monde({ rpc: { error: { code: "23505", message: "porte le numéro d'une autre facture" } } });
  await assert.rejects(refus.lancer(), /numéro d'une autre facture du même fournisseur/);
  assert.deepEqual(refus.appels.retires, [], "le fichier reste : la lecture se relance");
});

// ---------------------------------------------------------------------------------------------------------------------------
// Corrections après la relecture adverse (26.11.2026).

test("chaîne : prend les lectures une à une ; course perdue → la suivante ; en fin de temps, déclenche une nouvelle fonction", async () => {
  // Quarante factures en file : la chaîne en lit tant que son temps le permet, puis passe la main (jamais « En attente »).
  const file = Array.from({ length: 40 }, (_, i) => `t${i + 1}`);
  const lues: string[] = [];
  const declenchees: string[] = [];
  let horloge = 0;
  const r = await enchainer({
    prochaine: async () => file[0] ?? null,
    executer: async (id) => {
      file.shift();
      // t3 est prise par une autre fonction (course perdue) : rien n'est lu ici, la chaîne passe à la suivante.
      if (id === "t3") return false;
      lues.push(id);
      horloge += 60_000;
      return true;
    },
    declencher: async (id) => declenchees.push(id),
    ouverte: () => chaineOuverte(0, horloge),
  });
  assert.deepEqual(lues, ["t1", "t2", "t4", "t5", "t6", "t7", "t8", "t9"], "huit minutes de lectures");
  assert.equal(r.declenchee, "t10", "la suivante part dans une nouvelle fonction de fond");
  assert.deepEqual(declenchees, ["t10"]);
  // File vide : rien n'est déclenché.
  assert.deepEqual(await enchainer({ prochaine: async () => null, executer: async () => true, declencher: async () => assert.fail(), ouverte: () => true }), { lues: 0, declenchee: null });
  // Des courses perdues de suite : la chaîne laisse la file aux autres fonctions, qui lisent (elle ne tourne pas sans fin).
  let tours = 0;
  const perdue = await enchainer({ prochaine: async () => "x", executer: async () => (tours++, false), declencher: async () => assert.fail(), ouverte: () => true, coursesMax: 3 });
  assert.equal(tours, 3);
  assert.equal(perdue.lues, 0);
});

test("deux lectures en désaccord : l'une y voit une vente, l'autre lit juste → le document entre avec un doute, rien ne compte d'office", async () => {
  const c = { md5: "c".repeat(32), ext: "pdf" as const, nom: "x.pdf" };
  const vente = { ...brut({ type: "autre", lignes: [] }), document: { ...brut().document, type_document: "autre", pourquoi_autre: "facture émise par l'acheteur à son client" } };
  const r = retenir({ md5: c.md5, premiere: { brut: vente, modele: "haiku", cout_usd: 0.002 }, seconde: { brut: brut(), modele: "sonnet", cout_usd: 0.03 } }, c, []);
  assert.equal(r.modele, "sonnet");
  assert.match(r.doute ?? "", /Une des deux lectures y voit autre chose qu'un achat : facture émise par l'acheteur à son client\./);
  assert.equal(r.cout_usd, 0.032);
  assert.equal(retenir({ md5: c.md5, premiere: { brut: brut(), modele: "haiku", cout_usd: 0.002 } }, c, []).doute, null);
  // Dans la tâche : le doute part à la base avec le document.
  const m = monde({ bruts: [vente, brut()], rpc: { data: { id: "doc-3", action: "cree", verdict: "juste", compte: false, ecart: 0, somme_des_lignes: 100 } } });
  const fini = await m.lancer();
  assert.equal(fini.issue, "doute");
  assert.match(String((m.appels.rpc[0].args.p_document as Record<string, unknown>).doute), /autre chose qu'un achat/);
});

test("coût : la lecture de Haiku est gardée avant d'appeler Sonnet ; une seconde lecture en panne laisse la première ; chaque appel a sa limite de temps", async () => {
  const m = monde({ bruts: [brut({ total: "120.00" }), brut()] });
  await m.lancer();
  const gardes = m.appels.jobs as { result: { lecture: { premiere?: unknown; seconde?: unknown } } }[];
  assert.equal(gardes.length, 2);
  assert.ok(gardes[0].result.lecture.premiere && gardes[0].result.lecture.seconde === undefined, "Haiku gardé seul d'abord");
  assert.ok(gardes[1].result.lecture.seconde, "puis Sonnet");
  // Fonction coupée après Haiku : la relance reprend Haiku et ne paie que Sonnet.
  const reprise = monde({ bruts: [brut()] });
  const r = await reprise.lancer({ lecture: gardes[0].result.lecture });
  assert.deepEqual(reprise.appels.ia, [MODELE_RELECTURE]);
  assert.equal(r.issue, "lue");
  const panne = monde({ bruts: [brut({ total: "120.00" })], panneSeconde: true, rpc: { data: { id: "d", action: "cree", verdict: "écart", compte: false, ecart: 20, somme_des_lignes: 100 } } });
  assert.equal((await panne.lancer()).issue, "ecart");
});

test("lignes mises de côté : leur montant imprimé part à la base quand il se lit sans ambiguïté, jamais deviné", async () => {
  const deCote = brut({ total: "52.77", lignes: [{ quantite: "10", prix_net: "10.00", montant: "100.00" }, { quantite: "1", prix_net: "-47.15", montant: "-47.23" }] });
  const m = monde({ bruts: [deCote, deCote], rpc: { data: { id: "doc-4", action: "cree", verdict: "écart", compte: true, ecart: 0, somme_des_lignes: 100 } } });
  const r = await m.lancer();
  assert.equal(r.issue, "de_cote");
  assert.equal((r as { compte: boolean }).compte, true);
  const envoyees = (m.appels.rpc[0].args.p_document as { lignes_de_cote: { montant?: number }[] }).lignes_de_cote;
  assert.equal(envoyees[0].montant, -47.23);
  const illisible = monde({ bruts: [brut({ illisibles: [{ texte: "2 | Clou ?? | 9.10", raison: "taché" }] })], rpc: { data: { id: "d", action: "cree", verdict: "écart", compte: false } } });
  await illisible.lancer();
  assert.equal("montant" in (illisible.appels.rpc[0].args.p_document as { lignes_de_cote: object[] }).lignes_de_cote[0], false, "une ligne illisible n'a pas de montant");
});

test("après un jour : le nom d'origine, la lecture brute de l'IA et la raison sont effacés de la tâche", () => {
  const propre = sansDonneesPersonnelles({ md5: "a", ext: "pdf", nom: "Chantier Dupont.pdf" }, { issue: "pas_facture", nom: "Chantier Dupont.pdf", pourquoi: "facture de M. Dupont", lecture: { premiere: {} } });
  assert.deepEqual(propre.payload, { md5: "a", ext: "pdf" });
  assert.deepEqual(propre.result, { issue: "pas_facture" });
});

test("plafond du jour : minuit à Zurich, en hiver comme en été", () => {
  assert.equal(debutDuJourAZurich(new Date("2026-11-26T10:00:00Z")), "2026-11-25T23:00:00.000Z");
  assert.equal(debutDuJourAZurich(new Date("2026-07-01T10:00:00Z")), "2026-06-30T22:00:00.000Z");
  assert.equal(debutDuJourAZurich(new Date("2026-11-26T23:30:00Z")), "2026-11-26T23:00:00.000Z");
  assert.match(PLAFOND_DU_JOUR, new RegExp(`${LECTURES_PAR_JOUR} factures`));
});

// ---------------------------------------------------------------------------------------------------------------------------
// Seconde relecture (26.11.2026).

test("un document marqué d'un doute : aucun geste sur ses lignes de côté tant que « Garder quand même » ne l'a pas levé", () => {
  assert.equal(gestesDesLignesPermis({ doute: "Une des deux lectures y voit autre chose qu'un achat.", compte: false }), false);
  assert.equal(gestesDesLignesPermis({ doute: "Une des deux lectures y voit autre chose qu'un achat.", compte: true }), true, "gardé : le doute reste comme trace");
  assert.equal(gestesDesLignesPermis({ doute: null, compte: false }), true);
  // La page du document s'en sert pour cacher « Taper le prix » et « Laisser de côté ».
  const page = readFileSync("src/app/(app)/(plein-ecran)/prix-achat/document/page.tsx", "utf8");
  assert.match(page, /gestesDesLignesPermis\(doc\) \? \(\s*<GesteLigneDeCote/);
});

test("lot du matin : le rattrapage des lectures passe avant les collectes, sans jamais les faire tomber ni attendre longtemps", async () => {
  const run = readFileSync("src/jobs/run.ts", "utf8");
  const lot = run.slice(run.indexOf('case "daily"'), run.indexOf('case "followups"'));
  assert.ok(lot.indexOf("reprendreAvantLaCollecte(") >= 0 && lot.indexOf("reprendreAvantLaCollecte(") < lot.indexOf('lancer("collect"'), "avant les collectes");
  assert.doesNotMatch(lot, /reprendreLesLectures\(/, "une seule reprise, en tête");
  const admin = {} as Parameters<typeof reprendreAvantLaCollecte>[0];
  // Une panne : rien ne lève, la collecte part.
  assert.equal(await reprendreAvantLaCollecte(admin, async () => undefined, { reprendre: async () => Promise.reject(new Error("base injoignable")) }), null);
  // Une lenteur : la collecte n'attend pas plus que le délai.
  const debut = Date.now();
  const lent = await reprendreAvantLaCollecte(admin, async () => undefined, { delaiMs: 50, reprendre: () => new Promise((fin) => setTimeout(() => fin({ interrompues: 0, relancees: 0 }), 2_000)) });
  assert.equal(lent, "trop long");
  assert.ok(Date.now() - debut < 1_000);
  assert.deepEqual(await reprendreAvantLaCollecte(admin, async () => undefined, { reprendre: async () => ({ interrompues: 1, relancees: 2 }) }), { interrompues: 1, relancees: 2 });
});

test("« Laisser tomber ce fichier » : le fichier ne quitte le seau que si aucune autre lecture ni aucun document ne s'en sert", async () => {
  const c = { md5: "d".repeat(32), ext: "pdf" as const };
  const fausse = (docs: unknown[], autres: unknown[]) => {
    const retires: string[] = [];
    const filtres: unknown[][] = [];
    const admin = {
      from: (table: string) => {
        const chaine = {
          select: () => chaine,
          eq: (...a: unknown[]) => (filtres.push([table, "eq", ...a]), chaine),
          in: (...a: unknown[]) => (filtres.push([table, "in", ...a]), chaine),
          neq: (...a: unknown[]) => (filtres.push([table, "neq", ...a]), chaine),
          limit: async () => ({ data: table === "jobs" ? autres : docs, error: null }),
        };
        return chaine;
      },
      storage: { from: () => ({ remove: async (p: string[]) => (retires.push(...p), { data: p.map((name) => ({ name })), error: null }) }) },
    } as unknown as Parameters<typeof retirerLeFichierLaisseTombe>[0];
    return { admin, retires, filtres };
  };
  // Le même fichier redéposé : la lecture B est en file → le fichier reste (B le lira).
  const avecB = fausse([], [{ id: "B" }]);
  assert.equal(await retirerLeFichierLaisseTombe(avecB.admin, c, "A"), false);
  assert.deepEqual(avecB.retires, []);
  assert.ok(avecB.filtres.some((f) => f[0] === "jobs" && f[1] === "neq" && f[3] === "A"), "la lecture laissée tombée n'est pas comptée");
  assert.ok(avecB.filtres.some((f) => f[0] === "jobs" && f[1] === "in" && JSON.stringify(f[3]) === JSON.stringify(["queued", "running"])));
  // Un document s'en sert : il reste.
  const avecDoc = fausse([{ id: "doc" }], []);
  assert.equal(await retirerLeFichierLaisseTombe(avecDoc.admin, c, "A"), false);
  assert.deepEqual(avecDoc.retires, []);
  // Plus rien ne s'en sert : il part.
  const seul = fausse([], []);
  assert.equal(await retirerLeFichierLaisseTombe(seul.admin, c, "A"), true);
  assert.deepEqual(seul.retires, [`${"d".repeat(32)}.pdf`]);
});
