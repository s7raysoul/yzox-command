import assert from "node:assert/strict";
import { test } from "node:test";
import { CHANGE, decisionSignature, RETRIE, signature, type Annonce } from "./reprise";
import { decisionsDeLaPortee, REFUS_MESSAGE_COMMUN, type LigneDecision } from "./reprise-lecture";
import { remettreAvec } from "./reprise-serveur";

// remettreATrier (son cœur, remettreAvec) avec un faux client : une petite base en mémoire qui comprend les filtres utilisés
// (in, eq, is), la suppression qui rend les lignes supprimées (select), l'insertion sans écraser (upsert ignoreDuplicates), la
// clé étrangère des brouillons vers leur message (ON DELETE SET NULL), et un crochet « avant » pour simuler ce qui se passe
// entre la lecture et les suppressions (une lettre qui part, passe « à imprimer », est retouchée, apparaît). tri_retirer_decision
// retire la ligne de l'entreprise (ou, pour tout le chantier, toutes les lignes) ; P0002 s'il n'y a rien à retirer.

type Ligne = Record<string, unknown>;
type Tables = Record<string, Ligne[]>;

function fauxClient(tables: Tables, avant?: (table: string, tables: Tables) => void) {
  const supprimes: Record<string, number> = {};
  const gestes: string[] = [];
  let crochetFait = false;
  const client = {
    rpc(nom: string, args: Record<string, unknown>) {
      // lettre_exportee_remettre (20261116230000, le serveur seulement) : la plus ancienne des deux dates, jamais une date à venir.
      if (nom === "lettre_exportee_remettre") {
        const le = String(args.p_le);
        if (!(Date.parse(le) <= Date.now())) return Promise.resolve({ data: null, error: { code: "22023", message: "date à venir" } });
        const d = (tables.offer_drafts ?? []).find((l) => l.id === args.p_draft);
        if (d) d.exportee_le = d.exportee_le && String(d.exportee_le) < le ? d.exportee_le : le;
        gestes.push(`export:${String(args.p_draft)}:${le}`);
        return Promise.resolve({ data: { draft: args.p_draft }, error: null });
      }
      if (nom === "tri_retirer_decision") {
        const lignes = (tables.project_company_triage ??= []);
        const pour = (args.p_entreprise as string | undefined) ?? null;
        const vises = lignes.filter((l) => l.project_id === args.p_projet && (pour === null || l.company_id === pour || l.company_id === null));
        if (vises.length === 0) return Promise.resolve({ data: null, error: { code: "P0002", message: "rien à retirer : aucune décision sur ce chantier" } });
        gestes.push(`retrait:${pour ?? "chantier"}`);
        tables.project_company_triage = lignes.filter((l) => !vises.includes(l));
        return Promise.resolve({ data: { retirees: vises.map((l) => ({ entreprise: l.company_id })), recopiees: 0, brouillons_rendus: 0 }, error: null });
      }
      // Relecture du chantier (lireChantier) : il n'est sur aucune liste dans cette base en mémoire.
      // Relecture directe du chantier (chantiers_page, p_cle) : il n'est sur aucune liste dans cette base en mémoire.
      return Promise.resolve({ data: { jour: "2026-11-15", chiffres: null, lignes: [] }, error: null });
    },
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let mode: "lire" | "supprimer" | "inserer" | "modifier" = "lire";
      let aInserer: Ligne[] = [];
      let valeurs: Ligne = {};
      let cle = "id";
      let une = false;
      const b = {
        select: () => b,
        maybeSingle: () => ((une = true), b),
        order: () => b,
        limit: () => b,
        in: (col: string, vals: unknown[]) => (filtres.push((l) => vals.includes(l[col])), b),
        eq: (col: string, val: unknown) => (filtres.push((l) => l[col] === val), b),
        is: (col: string, val: unknown) => (filtres.push((l) => (l[col] ?? null) === val), b),
        neq: (col: string, val: unknown) => (filtres.push((l) => l[col] !== val), b),
        delete: () => ((mode = "supprimer"), b),
        update: (v: Ligne) => ((mode = "modifier"), (valeurs = v), b),
        upsert: (lignes: Ligne[] | Ligne, o: { onConflict: string }) => ((mode = "inserer"), (aInserer = Array.isArray(lignes) ? lignes : [lignes]), (cle = o.onConflict), b),
        then(resoudre: (r: { data: Ligne[]; error: null }) => unknown) {
          if (mode === "supprimer" && !crochetFait) {
            crochetFait = true;
            avant?.(table, tables);
          }
          const lignes = (tables[table] ??= []);
          const vises = lignes.filter((l) => filtres.every((f) => f(l)));
          if (mode === "supprimer") {
            tables[table] = lignes.filter((l) => !vises.includes(l));
            supprimes[table] = (supprimes[table] ?? 0) + vises.length;
            // Clé étrangère offer_drafts.contact_id → project_contacts.id, ON DELETE SET NULL.
            if (table === "project_contacts") for (const d of tables.offer_drafts ?? []) if (vises.some((m) => m.id === d.contact_id)) d.contact_id = null;
            // Déclencheur de project_triage : l'effacement (ancien chemin) retire toutes les lignes du chantier.
            if (table === "project_triage")
              tables.project_company_triage = (tables.project_company_triage ?? []).filter((l) => !vises.some((t) => t.project_id === l.project_id));
            return Promise.resolve({ data: vises, error: null }).then(resoudre);
          }
          if (mode === "modifier") {
            for (const l of vises) Object.assign(l, valeurs);
            return Promise.resolve({ data: vises, error: null }).then(resoudre);
          }
          if (mode === "inserer") {
            // Le déclencheur offer_drafts_depot_garde (20261116200000) : une écriture directe du dépôt ou de la date d'export
            // est refusée, et l'instruction entière avec elle (avant même la vérification des doublons).
            if (table === "offer_drafts" && aInserer.some((n) => n.exportee_le || n.depose_le || n.depose_par || n.depose_manques || n.depose_by)) {
              return Promise.resolve({ data: null, error: { code: "42501", message: "L'export d'une lettre ne se note que par « Exporter en Word »." } }).then(resoudre as never);
            }
            const nouvelles = aInserer.filter((n) => !lignes.some((l) => l[cle] === n[cle]));
            lignes.push(...nouvelles.map((n) => ({ ...n })));
            return Promise.resolve({ data: nouvelles, error: null }).then(resoudre);
          }
          if (une) return Promise.resolve({ data: vises[0] ? { ...vises[0] } : null, error: null }).then(resoudre as never);
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  };
  return { client: client as never, supprimes, gestes };
}

const P = "00000000-0000-4000-8000-0000000000a1";
const DECIDE = "2026-11-15T09:00:00.000Z";
const MODIF = "2026-11-15T08:00:00.000Z";

const C1 = "00000000-0000-4000-8000-0000000000c1";
const C2 = "00000000-0000-4000-8000-0000000000c2";
const ligneTri = (company_id: string | null, geste: string, extra: Record<string, unknown> = {}) => ({
  project_id: P,
  company_id,
  decision: "garder",
  cochees: [],
  reason: null,
  note: null,
  snooze_until: null,
  snooze_until_permit: false,
  liasse: null,
  geste,
  origine: "entreprise",
  decided_at: DECIDE,
  ...extra,
});

/** Un chantier gardé pour c1, avec un message commun prêt et deux brouillons qui y renvoient (contact_id). */
function base(): Tables {
  return {
    project_triage: [{ project_id: P, decision: "garder", decided_at: DECIDE, company_ids: [C1] }],
    project_company_triage: [ligneTri(C1, "g1")],
    offer_drafts: [
      { id: "d1", project_id: P, kind: "prise_de_contact", status: "brouillon", sent_at: null, updated_at: MODIF, contact_id: "m1" },
      { id: "d2", project_id: P, kind: "prise_de_contact", status: "pret", sent_at: null, updated_at: MODIF, contact_id: "m1" },
    ],
    project_contacts: [{ id: "m1", project_id: P, status: "pret", sent_at: null, updated_at: MODIF }],
    quotes: [],
    jobs: [],
    follow_ups: [],
  };
}
const ANNONCE: Annonce = {
  decidedAt: DECIDE,
  decisions: [decisionSignature({ company_id: C1, geste: "g1", decided_at: DECIDE })],
  pour: null,
  brouillons: ["d1", "d2"].map((id) => signature({ id, updated_at: MODIF })),
  messages: [signature({ id: "m1", updated_at: MODIF })],
};
const sansRevalider = () => {};

test("remettreATrier : supprime exactement ce qui était annoncé, et rend la liste relue", async () => {
  const tables = base();
  const { client } = fauxClient(tables);
  assert.deepEqual(await remettreAvec(client, P, ANNONCE, null, sansRevalider), { liste: null, relu: true });
  assert.deepEqual([tables.project_company_triage.length, tables.offer_drafts.length, tables.project_contacts.length], [0, 0, 0]);
});

test("remettreATrier : une offre apparue ou une décision prise après l'affichage fait refuser, sans rien toucher", async () => {
  const tables = base();
  tables.offer_drafts.push({ id: "d9", project_id: P, kind: "offre", status: "brouillon", sent_at: null, updated_at: MODIF });
  const { client, supprimes } = fauxClient(tables);
  assert.deepEqual(await remettreAvec(client, P, ANNONCE, null, sansRevalider), { error: CHANGE });
  assert.deepEqual(supprimes, {});
  assert.deepEqual(await remettreAvec(fauxClient(base()).client, P, { ...ANNONCE, decidedAt: "2026-11-15T10:00:00.000Z" }, null, sansRevalider), { error: RETRIE });
});

test("remettreATrier : un message passé « à imprimer » pendant l'opération n'est pas supprimé ; tout est remis, liens compris (S2)", async () => {
  const tables = base();
  // Juste avant la première suppression, le message passe « à imprimer » : il est relu « prêt », donc annoncé, puis protégé.
  const { client } = fauxClient(tables, (_t, t) => {
    t.project_contacts[0].status = "a_imprimer";
  });
  const r = await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.match("error" in r ? r.error : "", /a changé pendant l'opération/);
  assert.equal(tables.project_contacts[0]?.status, "a_imprimer", "la lettre à imprimer est intacte");
  assert.equal(tables.project_company_triage.length, 1, "la décision n'est pas touchée");
  // Les brouillons, supprimés avant les messages, sont remis tels qu'ils étaient : chacun renvoie encore à son message.
  assert.deepEqual(
    tables.offer_drafts.map((d) => [d.id, d.contact_id]).sort(),
    [
      ["d1", "m1"],
      ["d2", "m1"],
    ],
  );
});

test("remettreATrier : un brouillon réservé pour l'envoi pendant l'opération arrête tout avant les messages ; aucun lien coupé (S2, S3)", async () => {
  const tables = base();
  // L'envoi depuis un téléphone réserve d2 (« envoyé », daté) pendant la remise à trier.
  const { client } = fauxClient(tables, (_t, t) => Object.assign(t.offer_drafts[1], { status: "envoye", sent_at: "2026-11-15T09:30:00.000Z" }));
  const r = await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.ok("error" in r);
  assert.equal(tables.project_contacts.length, 1, "le message n'a pas été supprimé");
  const d2 = tables.offer_drafts.find((d) => d.id === "d2")!;
  assert.deepEqual([d2.status, d2.contact_id], ["envoye", "m1"], "le brouillon réservé garde son état et son lien");
  assert.equal(tables.offer_drafts.find((d) => d.id === "d1")?.contact_id, "m1", "d1 est remis avec son lien");
  assert.equal(tables.project_company_triage.length, 1, "la décision n'est pas touchée");
});

test("remettreATrier : une ligne datée d'un envoi n'est jamais supprimée, même dans un statut supprimable (filtre sent_at)", async () => {
  const tables = base();
  // Cas limite : une date d'envoi posée sans changer le statut. Sans le filtre sur sent_at, d1 serait supprimé.
  const { client } = fauxClient(tables, (_t, t) => {
    t.offer_drafts[0].sent_at = "2026-11-15T09:30:00.000Z";
  });
  const r = await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.ok("error" in r);
  assert.equal(tables.offer_drafts.find((d) => d.id === "d1")?.sent_at, "2026-11-15T09:30:00.000Z");
});

test("remettreATrier : une lettre apparue pendant l'opération n'est pas emportée (filtre sur les identifiants)", async () => {
  const tables = base();
  const { client } = fauxClient(tables, (_t, t) => {
    t.offer_drafts.push({ id: "d9", project_id: P, kind: "prise_de_contact", status: "brouillon", sent_at: null, updated_at: MODIF, contact_id: null });
  });
  const r = await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.ok(!("error" in r), "les lignes annoncées sont supprimées");
  assert.deepEqual(
    tables.offer_drafts.map((d) => d.id),
    ["d9"],
    "la lettre apparue reste",
  );
});

test("remettreATrier : une lettre retouchée pendant l'opération n'est pas supprimée, et tout est remis (M1)", async () => {
  const tables = base();
  const { client } = fauxClient(tables, (_t, t) => {
    t.offer_drafts[1].updated_at = "2026-11-15T09:40:00.000Z";
  });
  const r = await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.match("error" in r ? r.error : "", /a changé pendant l'opération/);
  assert.equal(tables.offer_drafts.length, 2, "d1 remis, d2 jamais supprimé");
  assert.equal(tables.offer_drafts.find((d) => d.id === "d2")?.updated_at, "2026-11-15T09:40:00.000Z", "la retouche est gardée");
  assert.equal(tables.project_contacts.length, 1);
  assert.equal(tables.project_company_triage.length, 1, "la décision n'est pas touchée");
});

test("remise en état : un brouillon resté en place qui a perdu son lien vers son message le retrouve", async () => {
  const tables = base();
  // d2 perd son lien (contact_id vidé, ce qui le date à nouveau) pendant l'opération : il n'est pas supprimé, le compte est
  // faux, tout est remis, et d2 retrouve le lien qu'il avait à la lecture.
  const { client } = fauxClient(tables, (_t, t) => Object.assign(t.offer_drafts[1], { contact_id: null, updated_at: "2026-11-15T09:41:00.000Z" }));
  await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.deepEqual(
    tables.offer_drafts.map((d) => [d.id, d.contact_id]).sort(),
    [
      ["d1", "m1"],
      ["d2", "m1"],
    ],
  );
});

test("remettreATrier : un brouillon passé « envoyé » sans date ni retouche n'est pas supprimé (filtre de statut seul)", async () => {
  const tables = base();
  // Cas limite : seul le statut change (ni date d'envoi, ni updated_at). Sans le filtre de statut, d2 serait supprimé.
  const { client } = fauxClient(tables, (_t, t) => {
    t.offer_drafts[1].status = "envoye";
  });
  const r = await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.match("error" in r ? r.error : "", /a changé pendant l'opération/);
  assert.equal(tables.offer_drafts.find((d) => d.id === "d2")?.status, "envoye", "le brouillon envoyé est intact");
  assert.equal(tables.project_contacts.length, 1, "le message n'a pas été supprimé");
  assert.equal(tables.project_company_triage.length, 1, "la décision n'est pas touchée");
});

test("remettreATrier : un brouillon rattaché à un autre chantier n'est pas supprimé (filtre project_id)", async () => {
  const tables = base();
  const AUTRE = "00000000-0000-4000-8000-0000000000b2";
  // Cas limite : d1 change de chantier sans être retouché. Sans le filtre project_id, il serait supprimé avec ce chantier.
  const { client } = fauxClient(tables, (_t, t) => {
    t.offer_drafts[0].project_id = AUTRE;
  });
  const r = await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.match("error" in r ? r.error : "", /a changé pendant l'opération/);
  assert.equal(tables.offer_drafts.find((d) => d.id === "d1")?.project_id, AUTRE, "le brouillon de l'autre chantier est intact");
  assert.equal(tables.project_company_triage.length, 1, "la décision n'est pas touchée");
});

test("remettreATrier pour une entreprise : seule sa décision est retirée, seules ses lettres sont supprimées", async () => {
  const tables = base();
  tables.project_contacts = [];
  tables.project_company_triage.push(ligneTri(C2, "g2"));
  tables.offer_drafts = [
    { id: "d1", project_id: P, company_id: C1, kind: "prise_de_contact", status: "brouillon", sent_at: null, updated_at: MODIF, contact_id: null },
    { id: "d2", project_id: P, company_id: C2, kind: "prise_de_contact", status: "brouillon", sent_at: null, updated_at: MODIF, contact_id: null },
  ];
  const { client, gestes } = fauxClient(tables);
  const annonce: Annonce = {
    decidedAt: DECIDE,
    decisions: [decisionSignature({ company_id: C1, geste: "g1", decided_at: DECIDE })],
    pour: C1,
    brouillons: [signature({ id: "d1", updated_at: MODIF })],
    messages: [],
  };
  assert.deepEqual(await remettreAvec(client, P, annonce, C1, sansRevalider), { liste: null, relu: true });
  assert.deepEqual(gestes, [`retrait:${C1}`]);
  assert.deepEqual(tables.project_company_triage.map((l) => l.company_id), [C2], "la décision de C2 reste");
  assert.deepEqual(tables.offer_drafts.map((d) => d.id), ["d2"], "la lettre de C2 reste");
});

test("remettreATrier pour tout le groupe : toutes les décisions du chantier retirées d'un coup, ancien chemin compris", async () => {
  const tables = base();
  tables.project_contacts = [];
  tables.offer_drafts = [];
  // Ancien Tri : gardé pour tout le chantier (cochée C1) ; puis C2 a écarté seule (v4.0).
  tables.project_company_triage = [ligneTri(null, "ancien", { origine: "ancien_tri", cochees: [C1] }), ligneTri(C2, "g2", { decision: "ecarter", reason: "trop_loin", decided_at: "2026-11-15T09:30:00.000Z" })];
  const { client, gestes } = fauxClient(tables);
  const annonce: Annonce = {
    decidedAt: "2026-11-15T09:30:00.000Z",
    decisions: tables.project_company_triage.map((l) => decisionSignature(l as never)),
    pour: null,
    brouillons: [],
    messages: [],
  };
  assert.deepEqual(await remettreAvec(client, P, annonce, null, sansRevalider), { liste: null, relu: true });
  assert.deepEqual(gestes, ["retrait:chantier"]);
  assert.equal(tables.project_company_triage.length, 0);
});

test("remettreATrier : une décision prise ou défaite après l'affichage fait refuser, sans rien toucher", async () => {
  const tables = base();
  const { client, supprimes } = fauxClient(tables);
  const r = await remettreAvec(client, P, { ...ANNONCE, decisions: [decisionSignature({ company_id: C1, geste: "autre", decided_at: DECIDE })] }, null, sansRevalider);
  assert.deepEqual(r, { error: RETRIE });
  assert.deepEqual(supprimes, {});
});

test("portée d'une remise à trier : la base retire aussi ce qui vaut pour d'autres (geste partagé, tout le chantier, en bloc)", () => {
  const d = (company_id: string | null, geste: string, extra: Partial<LigneDecision> = {}) => ligneTri(company_id, geste, extra) as unknown as LigneDecision;
  assert.deepEqual(decisionsDeLaPortee([d(C1, "g1"), d(C2, "g2")], C1), { vues: [d(C1, "g1")], refus: null });
  // Un geste pris pour deux entreprises ensemble, une mise de côté en bloc : plus de refus (tri_retirer_decision).
  assert.deepEqual(decisionsDeLaPortee([d(C1, "g"), d(C2, "g")], C1).refus, null);
  assert.deepEqual(decisionsDeLaPortee([d(C1, "v", { liasse: "v", decision: "plus_tard" })], C1), { vues: [d(C1, "v", { liasse: "v", decision: "plus_tard" })], refus: null });
  // Une décision pour tout le chantier qui la concerne : c'est celle-là (les autres entreprises en reçoivent une copie).
  assert.deepEqual(decisionsDeLaPortee([d(null, "ancien", { origine: "ancien_tri" })], C1).vues.length, 1);
  // Gardé pour tout le chantier, pour d'autres cochées : rien de décidé pour elle.
  assert.deepEqual(decisionsDeLaPortee([d(null, "ancien", { origine: "ancien_tri", cochees: [C2] })], C1), { vues: [], refus: null });
  assert.equal(REFUS_MESSAGE_COMMUN.includes("« Toutes »"), true);
});

test("defaireDecisions : un 55000 de tri_retirer_decision remonte avec sa phrase claire ; P0002 : retrié", async () => {
  const { defaireDecisions } = await import("./reprise-serveur");
  const sansMessage = () => {
    const b = { select: () => b, eq: () => b, in: () => b, contains: () => b, limit: async () => ({ data: [], error: null }) };
    return b;
  };
  const avec = (error: { code: string; message: string }) => ({ rpc: async () => ({ data: null, error }), from: sansMessage }) as never;
  const erreurs: unknown[] = [];
  const avant = console.error;
  console.error = (...a: unknown[]) => void erreurs.push(a);
  try {
    assert.deepEqual(await defaireDecisions(avec({ code: "55000", message: "Ce chantier a déjà une lettre envoyée, un message commun ou un devis : ses décisions restent." }), "p1", null), {
      n: 0,
      erreur: true,
      message: "Une lettre est déjà partie (ou en cours d'envoi), ou un message commun ou un devis existe : la décision reste.",
    });
    assert.deepEqual(await defaireDecisions(avec({ code: "P0002", message: "rien à retirer" }), "p1", null), { n: 0, erreur: false, retrie: true });
    assert.deepEqual(await defaireDecisions(avec({ code: "40001", message: "x" }), "p1", null), { n: 0, erreur: true });
  } finally {
    console.error = avant;
  }
});

test("« Annuler la décision » de la fiche : le bilan de « Remettre à trier » ; une lettre au courrier à poster le fait refuser", async () => {
  const { bilanDeLAnnulation } = await import("./reprise-serveur");
  const { A_IMPRIMER, texteConfirmation } = await import("./reprise");
  // Lettres du « Garder » (deux brouillons et leur message commun) : annoncées, elles seront supprimées ; le chantier revient à trier.
  const ok = await bilanDeLAnnulation(fauxClient(base()).client, P, true);
  assert.equal(ok.refus, null);
  assert.match(texteConfirmation(ok.reprise!) ?? "", /^3 lettres en préparation seront supprimées/);
  // Une lettre par la poste au courrier : refus dit à l'avance, rien n'est proposé.
  const auCourrier = base();
  auCourrier.offer_drafts[1] = { ...auCourrier.offer_drafts[1], channel: "courrier" };
  assert.deepEqual(await bilanDeLAnnulation(fauxClient(auCourrier).client, P, true), { reprise: null, refus: A_IMPRIMER });
  // Sans décision : rien.
  assert.deepEqual(await bilanDeLAnnulation(fauxClient(base()).client, P, false), { reprise: null, refus: null });
  // Le geste lui-même passe par remettreAvec, qui relit le même bilan et refuse de même.
  const r = await remettreAvec(fauxClient(auCourrier).client, P, ANNONCE, null, sansRevalider);
  assert.deepEqual(r, { error: A_IMPRIMER });
  assert.equal(auCourrier.offer_drafts.length, 2, "rien n'est supprimé");
});

test("S2 / point 7 : une lettre exportée en Word est remise sans sa date d'export, puis sa date d'origine remise par le serveur ; aucune lettre n'est perdue", async () => {
  const tables = base();
  Object.assign(tables.offer_drafts[0], { exportee_le: "2026-11-14T08:00:00.000Z", depose_le: null, depose_par: null, depose_manques: null, depose_by: null });
  const { client, gestes } = fauxClient(tables, (_t, t) => {
    t.offer_drafts[1].updated_at = "2026-11-15T09:40:00.000Z";
  });
  const r = await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.match("error" in r ? r.error : "", /a changé pendant l'opération/);
  assert.deepEqual(tables.offer_drafts.map((d) => d.id).sort(), ["d1", "d2"], "d1 remise malgré son export");
  // La date d'origine du premier export, remise par le serveur (et non la date de la remise).
  assert.equal(tables.offer_drafts.find((d) => d.id === "d1")?.exportee_le, "2026-11-14T08:00:00.000Z", "la date d'origine du premier export");
  assert.ok(gestes.includes("export:d1:2026-11-14T08:00:00.000Z"));
  assert.equal(gestes.some((g) => g.startsWith("export:d2")), false, "d2 n'avait pas été exportée");
});

test("M-4 : la marque d'export qui n'a pas pu être remise : la lettre est nommée au journal par son identifiant (ni nom ni contenu)", async () => {
  const tables = base();
  Object.assign(tables.offer_drafts[0], { exportee_le: "2026-11-14T08:00:00.000Z", depose_le: null, depose_par: null, depose_manques: null, depose_by: null });
  const { client } = fauxClient(tables, (_t, t) => {
    t.offer_drafts[1].updated_at = "2026-11-15T09:40:00.000Z";
  });
  const rpc = (client as unknown as { rpc: (n: string, a: Record<string, unknown>) => Promise<unknown> }).rpc.bind(client);
  Object.assign(client as object, {
    rpc: (nom: string, args: Record<string, unknown>) => (nom === "lettre_exportee_remettre" ? Promise.resolve({ data: null, error: { code: "42501", message: "réservé à l'équipe" } }) : rpc(nom, args)),
  });
  const journal: unknown[][] = [];
  const avant = console.error;
  console.error = (...a: unknown[]) => void journal.push(a);
  try {
    await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  } finally {
    console.error = avant;
  }
  assert.deepEqual(journal.find((l) => l[0] === "Remettre à trier : marque d'export en Word non remise"), ["Remettre à trier : marque d'export en Word non remise", { draftId: "d1", code: "42501" }]);
  assert.ok(!JSON.stringify(journal).includes("[Essai]"), "ni nom ni contenu de lettre au journal");
});

test("point 7 : la date d'origine est remise par le client de service (une session ne le peut pas), jamais par la date de la remise", async () => {
  const tables = base();
  Object.assign(tables.offer_drafts[0], { exportee_le: "2026-11-14T08:00:00.000Z", depose_le: null, depose_par: null, depose_manques: null, depose_by: null });
  const { client: admin, gestes } = fauxClient(tables, (_t, t) => {
    t.offer_drafts[1].updated_at = "2026-11-15T09:40:00.000Z";
  });
  // La session (l'équipe) : la base lui refuse lettre_exportee_remettre (42501).
  const session = new Proxy(admin as object, {
    get: (cible, cle) =>
      cle === "rpc"
        ? (nom: string, args: Record<string, unknown>) =>
            nom === "lettre_exportee_remettre" ? Promise.resolve({ data: null, error: { code: "42501", message: "réservé au serveur" } }) : (cible as { rpc: (n: string, a: unknown) => unknown }).rpc(nom, args)
        : Reflect.get(cible, cle),
  }) as never;
  await remettreAvec(session, P, ANNONCE, null, sansRevalider, admin);
  assert.equal(tables.offer_drafts.find((d) => d.id === "d1")?.exportee_le, "2026-11-14T08:00:00.000Z");
  assert.ok(gestes.includes("export:d1:2026-11-14T08:00:00.000Z"));
});
