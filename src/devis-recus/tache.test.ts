import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { MOTS_COURANTS } from "./personnes";
import { coutAuPire, coutAuPireDUneLecture, effacerLesTachesDuDevis, interrompreLesLecturesBloquees, runDevisRecu, type DependancesDevisRecu } from "./tache";

// La tâche de fond d'un devis à comparer, avec une fausse base et une fausse IA : aucun appel réel, rien de payé.

const C = "11111111-1111-4111-8111-111111111111";
const AUTEUR = "33333333-3333-4333-8333-333333333333";
const FICHIER = new TextEncoder().encode("%PDF-1.4 un devis inventé");
const MD5 = createHash("md5").update(FICHIER).digest("hex");
const PERMISES = ["entreprise", "localite", "numero", "date", "nature", "commune", "monnaie", "total_lignes", "rabais_pct", "rabais_montant", "arrondi", "total_ht", "escompte_pct", "tva_pct", "tva_montant", "total_ttc", "somme_lignes", "somme_brute", "lignes_ttc", "facteur_net", "verdict", "controles", "informations", "notes", "empreinte_fichier", "chemin_fichier", "modele", "cout_usd", "project_id"];

const ligne = (d: string, q: string, p: string, m: string) => ({ numero: "", designation: d, complement: "", cotes: "", quantite: q, unite: "m2", prix_unitaire: p, montant: m, sorte: "poste", hors_total: false });
const lecture = (chapitres: unknown[], doc: Record<string, unknown> = {}) => ({
  document: {
    type_document: "devis", raison_autre: "aucune", entreprise: "Concurrent Essai SA", localite: "", numero: "D100", date: "2026-03-02", nature: ["peinture intérieure"], commune: "",
    monnaie: "CHF", total_lignes: "", rabais: [], arrondi: "", total_ht: "3'000.00", escompte_pct: "", tva_pct: "", tva_montant: "", total_ttc: "", ...doc,
  },
  chapitres,
  informations: [],
  lignes_illisibles: [],
});
const BRUT = lecture([{ numero: "", titre: "", montant: "", pour_information: false, travaux: [], lignes: [ligne("Peinture murs", "100", "20.00", "2'000.00"), ligne("Peinture plafonds", "50", "20.00", "1'000.00")] }]);

type Appel = { nom: string; args: Record<string, unknown> };

/** Une fausse base : les tables et les fonctions dont la tâche se sert, et le journal de ses appels. */
function fausseBase({ accorde = true }: { accorde?: boolean } = {}) {
  const rpc: Appel[] = [];
  const requetes: { table: string; ops: [string, unknown[]][] }[] = [];
  const ecrits: Record<string, unknown> = {};
  const enregistre: { doc?: Record<string, unknown>; chapitres?: Record<string, unknown>[]; lignes?: Record<string, unknown>[] } = {};
  const resoudre = (table: string, ops: [string, unknown[]][]): { data: unknown; error: null; count?: number } => {
    const op = (n: string) => ops.find((o) => o[0] === n);
    if (op("update")) {
      ecrits[table] = op("update")![1][0];
      return { data: null, error: null };
    }
    switch (table) {
      case "devis_recus":
        if (op("select")?.[1][0] === "id") return { data: null, error: null };
        return { data: { ...(enregistre.doc as object), date_devis: enregistre.doc?.date, verdict_totaux: enregistre.doc?.verdict, project_id: null }, error: null };
      case "devis_recus_rapprochements":
        return { data: null, error: null, count: 0 };
      case "devis_recus_comparaisons":
        return { data: { id: "comp1", devis_id: "devis1", company_id: C, cible: "prix_poses", quote_id: null }, error: null };
      case "devis_recus_chapitres":
        return { data: enregistre.chapitres ?? [], error: null };
      case "devis_recus_lignes":
        return {
          data: (enregistre.lignes ?? []).map((l) => ({ ...l, chapitre_rang: l.chapitre, largeur_mm: null, hauteur_mm: null, surface_m2: null })),
          error: null,
        };
      case "price_items":
        return { data: [{ id: "a1", cfc: null, designation: "Peinture murale", unit: "m2", unit_price: 22 }, { id: "a2", cfc: null, designation: "Peinture plafonds", unit: "m2", unit_price: 21 }], error: null };
      default:
        return { data: [], error: null };
    }
  };
  const chaine = (table: string) => {
    const ops: [string, unknown[]][] = [];
    requetes.push({ table, ops });
    const c: Record<string, unknown> = {};
    for (const n of ["select", "eq", "neq", "in", "order", "limit", "range", "update", "insert", "delete", "gte", "lt", "or", "maybeSingle", "single"]) {
      c[n] = (...a: unknown[]) => {
        ops.push([n, a]);
        return c;
      };
    }
    c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resoudre(table, ops)).then(ok, ko);
    return c;
  };
  const admin = {
    from: chaine,
    storage: { from: () => ({ download: async () => ({ data: new Blob([FICHIER]), error: null }), remove: async (p: string[]) => ({ data: p.map((name) => ({ name })), error: null }) }) },
    rpc: async (nom: string, args: Record<string, unknown>) => {
      rpc.push({ nom, args });
      switch (nom) {
        case "devis_recus_reserver":
          return { data: accorde ? { accorde: true, depense_id: `d${rpc.length}` } : { accorde: false, message: "Le plafond du mois ne couvre pas cet appel." }, error: null };
        case "devis_recu_enregistrer":
          enregistre.doc = args.p_document as Record<string, unknown>;
          enregistre.chapitres = args.p_chapitres as Record<string, unknown>[];
          enregistre.lignes = args.p_lignes as Record<string, unknown>[];
          return { data: { id: "devis1", action: "cree" }, error: null };
        case "devis_recu_comparaison":
          return { data: { id: "comp1", action: "cree" }, error: null };
        default:
          return { data: null, error: null };
      }
    },
  };
  return { admin: admin as never, rpc, ecrits, enregistre, requetes };
}

const CONTEXTE = { groupe: ["Groupe Essai SA"], personnes: ["Paul Testeur"], localites: new Set<string>(), motsCourants: new Set(MOTS_COURANTS) };
const fausseIA = (reponses: { brut: unknown; stop?: string }[]) => {
  const appels: Record<string, unknown>[] = [];
  const lire = (async (args: Record<string, unknown>) => {
    appels.push(args);
    const r = reponses[Math.min(appels.length - 1, reponses.length - 1)];
    return { brut: r.brut, model: "claude-haiku-5-5", stopReason: r.stop ?? "end_turn", usage: { input: 2000, output: 1000, cacheEcrit: 0, cacheLu: 0 }, dureeMs: 1 };
  }) as unknown as DependancesDevisRecu["lire"];
  return { lire, appels };
};
const rapprocherIA = (async (positions: { row: number }[]) => ({
  positions: positions.map((p) => ({ ...p, matched_item_id: "a1", confidence: "haute", note: null })),
  usage: { input: 5000, output: 300 },
  model: "claude-haiku-5-5",
})) as unknown as DependancesDevisRecu["rapprocherIA"];
const payload = { sorte: "lire", md5: MD5, ext: "pdf", nom: "Dossier client/devis.pdf", companyId: C, cible: "prix_poses" };

test("tâche : lit, réserve et solde chaque appel, enregistre sans nom de fichier, ouvre la comparaison et la rapproche", async () => {
  const base = fausseBase();
  const ia = fausseIA([{ brut: BRUT }]);
  const r = await runDevisRecu(base.admin, { jobId: "j1", payload, auteur: AUTEUR }, { lire: ia.lire, compter: async () => 3000, contexte: CONTEXTE, rapprocherIA });
  assert.equal(r.issue, "lu", JSON.stringify(r));
  assert.equal(ia.appels.length, 1, "les totaux tombent juste : pas de seconde lecture");
  assert.equal(ia.appels[0].repli, false);
  assert.deepEqual(base.rpc.map((a) => a.nom), ["devis_recus_reserver", "devis_recus_solder", "devis_recu_enregistrer", "devis_recus_depenses_relier", "devis_recu_comparaison", "devis_recus_reserver", "devis_recus_solder", "devis_recu_rapprocher", "devis_recu_resume_poser"]);
  // Le résumé pour la liste : posé après le rapprochement, au nom de l'auteur, dans la forme exacte de la base (aucun texte).
  const resume = base.rpc.find((a) => a.nom === "devis_recu_resume_poser")!.args;
  assert.equal(resume.p_auteur, AUTEUR);
  assert.equal(resume.p_comparaison, "comp1");
  assert.deepEqual(Object.keys(resume.p_resume as object).sort(), ["ecart", "en_alerte_lignes", "net", "part", "pct", "prudence", "sans_prix_lignes", "sans_prix_montant", "sens"]);
  assert.deepEqual(base.rpc.filter((a) => a.nom === "devis_recus_reserver").map((a) => a.args.p_sorte), ["lecture", "rapprochement"]);
  const doc = base.enregistre.doc!;
  assert.deepEqual(Object.keys(doc).filter((k) => !PERMISES.includes(k)), [], "aucune clé refusée par la base, aucun nom de fichier");
  assert.ok(!JSON.stringify(base.rpc).includes("Dossier client"), "le nom d'origine ne va jamais dans la base");
  assert.equal(base.rpc.find((a) => a.nom === "devis_recu_enregistrer")!.args.p_auteur, AUTEUR);
  assert.deepEqual(base.rpc.find((a) => a.nom === "devis_recus_depenses_relier")!.args, { p_depenses: ["d1"], p_devis: "devis1" }, "la dépense de la lecture reliée au devis lu");
  const rap = base.rpc.find((a) => a.nom === "devis_recu_rapprocher")!.args.p_lignes as unknown[];
  assert.equal(rap.length, 2);
  if (r.issue === "lu") {
    assert.deepEqual(r.rapprochement, { trouves: 2, elements: 2, peuSurs: 0 });
    assert.equal(r.totaux, "juste");
  }
  assert.ok((base.ecrits.jobs as { result?: { lectures?: unknown } }).result?.lectures, "la lecture payée est gardée dans la tâche");
});

test("tâche : plafond atteint, rien n'est lu ni payé", async () => {
  const base = fausseBase({ accorde: false });
  const ia = fausseIA([{ brut: BRUT }]);
  // Un échec relançable (relecture du 11.12.2026), avec ce qu'il faut faire ; plus un « done » sans issue.
  await assert.rejects(runDevisRecu(base.admin, { jobId: "j1", payload, auteur: AUTEUR }, { lire: ia.lire, compter: async () => 3000, contexte: CONTEXTE }), {
    message: "Le plafond du mois est atteint : montez-le dans les Réglages, puis relancez la lecture.",
  });
  assert.equal(ia.appels.length, 0);
});

test("tâche : une relance reprend la lecture déjà payée ; l'IA n'est pas payée deux fois", async () => {
  const base = fausseBase();
  const ia = fausseIA([{ brut: BRUT }]);
  const avant = { lectures: { md5: MD5, premiere: { brut: BRUT, modele: "claude-haiku-5-5", cout_usd: 0.003 } } };
  const r = await runDevisRecu(base.admin, { jobId: "j1", payload, avant, auteur: AUTEUR }, { lire: ia.lire, compter: async () => 3000, contexte: CONTEXTE, rapprocherIA });
  assert.equal(r.issue, "lu");
  assert.equal(ia.appels.length, 0);
});

test("tâche : une réponse coupée n'est jamais une lecture complète ; relue par tranches de pages, recollée, contrôlée", async () => {
  const base = fausseBase();
  const t1 = lecture([{ numero: "1", titre: "Peinture", montant: "", pour_information: false, travaux: [], lignes: [ligne("Peinture murs", "100", "20.00", "2'000.00")] }], { total_ht: "" });
  const t2 = lecture([{ numero: "", titre: "", montant: "", pour_information: false, travaux: [], lignes: [ligne("Peinture plafonds", "50", "20.00", "1'000.00")] }], { entreprise: "", numero: "" });
  const ia = fausseIA([{ brut: null, stop: "max_tokens" }, { brut: t1 }, { brut: t2 }]);
  const pages = Array.from({ length: 6 }, (_, i) => `Page ${i + 1} : ${"texte du devis ".repeat(30)}`);
  const r = await runDevisRecu(base.admin, { jobId: "j1", payload, auteur: AUTEUR }, { lire: ia.lire, compter: async () => 3000, contexte: CONTEXTE, rapprocherIA, textesDesPages: async () => pages });
  assert.equal(r.issue, "lu", JSON.stringify(r));
  if (r.issue === "lu") {
    assert.equal(r.tranches, 2);
    assert.equal(r.elements, 2);
    assert.equal(r.totaux, "juste", "le recollage tombe sur le total hors TVA");
  }
  assert.ok(ia.appels[1].tranche && !ia.appels[1].fichier, "une tranche envoie le texte, pas le fichier");
  // Un scan (pas de texte) : dit, rien d'enregistré.
  const scan = await runDevisRecu(fausseBase().admin, { jobId: "j2", payload, auteur: AUTEUR }, { lire: fausseIA([{ brut: null, stop: "max_tokens" }]).lire, compter: async () => 3000, contexte: CONTEXTE, textesDesPages: async () => ["", ""] });
  assert.equal(scan.issue, "illisible");
});

test("tâche : pas un devis : rien d'écrit, le fichier quitte le seau", async () => {
  const base = fausseBase();
  const ia = fausseIA([{ brut: lecture([], { type_document: "autre", raison_autre: "facture" }) }]);
  const r = await runDevisRecu(base.admin, { jobId: "j1", payload, auteur: AUTEUR }, { lire: ia.lire, compter: async () => 3000, contexte: CONTEXTE });
  assert.equal(r.issue, "pas_un_devis");
  assert.ok(!base.rpc.some((a) => a.nom === "devis_recu_enregistrer"));
});

test("relecture : le résultat d'une lecture ne porte rien du devis (ni entreprise, ni date, ni nature)", async () => {
  const base = fausseBase();
  const ia = fausseIA([{ brut: BRUT }]);
  const r = await runDevisRecu(base.admin, { jobId: "j1", payload, auteur: AUTEUR }, { lire: ia.lire, compter: async () => 3000, contexte: CONTEXTE, rapprocherIA });
  assert.equal(r.issue, "lu");
  for (const k of ["entreprise", "date", "nature"]) assert.ok(!(k in r), k);
});

test("relecture : une tâche restée en file ou en cours plus de 15 minutes passe en échec, relançable", async () => {
  const base = fausseBase();
  const maintenant = Date.parse("2026-12-11T10:00:00Z");
  await interrompreLesLecturesBloquees(base.admin, maintenant);
  const majs = base.requetes.filter((q) => q.table === "jobs" && q.ops.some((o) => o[0] === "update"));
  const statut = (q: (typeof majs)[number]) => q.ops.find((o) => o[0] === "eq" && o[1][0] === "status")?.[1][1];
  assert.deepEqual(majs.map(statut).sort(), ["queued", "running"]);
  const enFile = majs.find((q) => statut(q) === "queued")!;
  assert.deepEqual(enFile.ops.find((o) => o[0] === "lt")![1], ["created_at", "2026-12-11T09:45:00.000Z"]);
  assert.equal((enFile.ops.find((o) => o[0] === "update")![1][0] as { status: string }).status, "error");
});

test("relecture : effacer un devis efface ses tâches finies (lecture, rapprochements), jamais une tâche en cours", async () => {
  const base = fausseBase();
  const comp = "44444444-4444-4444-8444-444444444444";
  await effacerLesTachesDuDevis(base.admin, { devisId: "55555555-5555-4555-8555-555555555555", md5: MD5, comparaisons: [comp] });
  const q = base.requetes.find((x) => x.table === "jobs" && x.ops.some((o) => o[0] === "delete"))!;
  assert.deepEqual(q.ops.find((o) => o[0] === "in")![1], ["status", ["done", "error"]]);
  assert.equal(q.ops.find((o) => o[0] === "or")![1][0], `payload->>md5.eq.${MD5},result->>devisId.eq.55555555-5555-4555-8555-555555555555,payload->>comparaisonId.in.(${comp})`);
  await assert.rejects(effacerLesTachesDuDevis(base.admin, { devisId: "x", md5: MD5, comparaisons: [] }));
});

test("relecture : la réserve au prix du modèle réellement appelé ; un modèle inconnu ou un repli au prix le plus haut", () => {
  const haiku = coutAuPire("claude-haiku-5-5", 10_000, 1000);
  const sonnet = coutAuPire("claude-sonnet-5-5", 10_000, 1000);
  const opus = coutAuPire("claude-opus-5-5", 10_000, 1000);
  assert.ok(haiku < sonnet && sonnet < opus);
  assert.equal(coutAuPire("modele-inconnu", 10_000, 1000), opus);
  assert.equal(coutAuPire("claude-sonnet-5-5", 10_000, 1000, { repli: true }), opus);
  // Le pire d'une lecture avant le dépôt : de quoi refuser un dépôt que le reste du plafond ne couvre pas.
  assert.ok(coutAuPireDUneLecture() > 0.01 && coutAuPireDUneLecture() < 0.05);
});
