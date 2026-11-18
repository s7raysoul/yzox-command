import assert from "node:assert/strict";
import { test } from "node:test";
import { refusCrochetsDeRelance } from "@/followups/send";
import { APRES_COUP } from "@/followups/apres-coup";
import { ecarterLaRelance } from "@/followups/ecarter";
import { PAS_DE_RELANCE } from "@/followups/pas-de-relance";
import { imiterRelanceEcarter } from "@/followups/relance-ecarter-essai";
import { PAS_EN_COURS_D_ENVOI, RELANCE_EN_COURS_D_ENVOI, preparerRelance, texteDeRelance } from "./relance";

// Relance à la demande : préparée, jamais envoyée (aucun transport ici) ; fausse base en mémoire.

const Q = "44444444-4444-4444-8444-444444444444";
type Ligne = Record<string, unknown>;
type Refus = { code: string; message: string };
function fausseBase(
  tables: Record<string, Ligne[]>,
  {
    avantEcriture,
    garde,
    rpc,
  }: {
    avantEcriture?: () => void;
    /** Les déclencheurs de la base sur une ligne réécrite (avant, valeurs) : un refus, ou rien. */
    garde?: (avant: Ligne, valeurs: Ligne) => Refus | null;
    rpc?: (nom: string, args: Ligne) => { data: unknown; error: unknown };
  } = {},
) {
  return {
    rpc: async (nom: string, args: Ligne) => (rpc ? rpc(nom, args) : { data: null, error: null }),
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      let insere: Ligne | null = null;
      const vises = () => (tables[table] ?? []).filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        neq: (k: string, v: unknown) => (filtres.push((l) => l[k] !== v), b),
        // « send_error.is.null,send_error.neq."Envoi en cours" » (PAS_EN_COURS_D_ENVOI) : pas en train de partir ; les autres
        // filtres (la tâche du matin) ne sont pas rejoués.
        or: (expr: string) => (expr === 'send_error.is.null,send_error.neq."Envoi en cours"' && filtres.push((l) => l.send_error !== "Envoi en cours"), b),
        // Un geste qui arrive juste avant l'écriture (après la lecture) : une seule fois.
        update: (v: Ligne) => ((valeurs = v), avantEcriture?.(), (avantEcriture = undefined), b),
        insert: (v: Ligne) => ((insere = { id: "nouvelle", ...v }), (tables[table] ??= []).push(insere), b),
        maybeSingle: async () => ({ data: vises()[0] ? { ...vises()[0] } : null, error: null }),
        single: async () => ({ data: insere, error: null }),
        then: (r: (x: unknown) => unknown) => {
          const v = vises();
          const refus = valeurs && garde ? v.map((l) => garde(l, valeurs!)).find(Boolean) : null;
          if (refus) return Promise.resolve({ data: null, error: refus }).then(r);
          if (valeurs) for (const l of v) Object.assign(l, valeurs);
          return Promise.resolve({ data: v.map((l) => ({ ...l })), error: null }).then(r);
        },
      };
      return b;
    },
  } as never;
}

const devis = (plus: Ligne = {}): Ligne => ({
  id: Q, company_id: "c1", number: "2026-001", title: "Balcons (Essai).", status: "done", version: 2, sent_at: "2026-11-02T10:00:00Z", sent_version: 2,
  sent_channel: "email", sent_subject: "Devis n° 2026-001 – Balcons (Essai)", sent_to: "client@example.invalid", client_email: null, client_phone: null, outcome: "devis", replied_at: null, accepted_at: null, ...plus,
});

test("relance à la demande : le texte proposé, mot pour mot ; la ligne du lien devient le lien à l'envoi ; aucun crochet refusé", () => {
  const t = texteDeRelance({ number: "2026-001", title: "Balcons (Essai).", sent_at: "2026-11-02T10:00:00Z", sent_channel: "email", sent_subject: null });
  assert.equal(t.subject, "Relance — devis n° 2026-001 – Balcons (Essai)");
  assert.equal(
    t.body,
    "Bonjour,\n\nNous revenons vers vous au sujet de notre devis n° 2026-001 pour Balcons (Essai), envoyé le 2 novembre 2026.\n\n" +
      "Avez-vous pu en prendre connaissance ? Nous restons volontiers à votre disposition pour répondre à vos questions ou pour l'adapter.\n\n" +
      "Pour consulter et accepter le devis en ligne : [lien d'acceptation]\n\nMeilleures salutations",
  );
  assert.equal(refusCrochetsDeRelance({ ...t, quote_id: Q }, null), null);
});

test("relance à la demande : préparée « à valider », rien n'est envoyé ; celle qui attend déjà est rendue ; celle déjà partie est réutilisée", async () => {
  const tables: Record<string, Ligne[]> = { quotes: [devis()], follow_ups: [] };
  const r = await preparerRelance(fausseBase(tables), Q);
  assert.deepEqual(r, { followUpId: "nouvelle", companyId: "c1" });
  assert.deepEqual([tables.follow_ups[0].status, tables.follow_ups[0].reason, tables.follow_ups[0].recipient_email, tables.follow_ups[0].sent_at], ["a_valider", "a_la_demande", "client@example.invalid", undefined]);
  assert.deepEqual(await preparerRelance(fausseBase(tables), Q), { followUpId: "nouvelle", companyId: "c1" });
  assert.equal(tables.follow_ups.length, 1);
  tables.follow_ups[0].status = "envoye";
  tables.follow_ups[0].sent_at = "2026-11-10T10:00:00Z";
  assert.deepEqual(await preparerRelance(fausseBase(tables), Q), { followUpId: "nouvelle", companyId: "c1" });
  assert.deepEqual([tables.follow_ups.length, tables.follow_ups[0].status, tables.follow_ups[0].sent_at], [1, "a_valider", null]);
});

test("relance à la demande : refus en clair (pas parti, corrigé depuis, perdu, sans e-mail)", async () => {
  const refus = async (plus: Ligne) => {
    const r = await preparerRelance(fausseBase({ quotes: [devis(plus)], follow_ups: [] }), Q);
    return "error" in r ? r.error : "";
  };
  assert.match(await refus({ sent_at: null, sent_version: null }), /n'est pas encore parti/);
  assert.match(await refus({ version: 3 }), /corrigé depuis l'envoi/);
  assert.match(await refus({ outcome: "perdu" }), /classé perdu/);
  assert.match(await refus({ sent_to: null, sent_channel: "lien" }), /par téléphone/);
});

test("relance sans e-mail connu : le refus rend le téléphone du client quand il existe (« L'appeler »)", async () => {
  const sansEmail = { sent_to: null, sent_channel: "lien" };
  assert.deepEqual(await preparerRelance(fausseBase({ quotes: [devis({ ...sansEmail, client_phone: " 079  555 22 33 " })], follow_ups: [] }), Q), {
    error: "Aucune adresse e-mail pour ce client : relancez-le par téléphone.",
    telephone: "079 555 22 33",
  });
  assert.deepEqual(await preparerRelance(fausseBase({ quotes: [devis(sansEmail)], follow_ups: [] }), Q), {
    error: "Aucune adresse e-mail pour ce client : relancez-le par téléphone.",
  });
});

test("N3 : un devis signé sur papier (même remis à « Devis envoyé ») ne se relance pas, ni à la demande ni le matin", async () => {
  const { DEVIS_SIGNE } = await import("./garde-envoi");
  const papier = devis({ signed_on_paper_on: "2026-11-15", outcome: "devis" });
  assert.deepEqual(await preparerRelance(fausseBase({ quotes: [papier], follow_ups: [] }), Q), { error: DEVIS_SIGNE });
  // La tâche du matin : le devis signé sur papier n'est pas candidat, l'autre l'est.
  const { quoteCandidates } = await import("@/followups/run");
  const vieux = { sent_at: "2026-10-01T10:00:00Z", last_viewed_at: null, replied_at: null };
  const tables = {
    quotes: [
      { ...devis(vieux), id: "q-papier", signed_on_paper_on: "2026-11-15" },
      { ...devis(vieux), id: "q-ligne", accepted_at: "2026-11-10T10:00:00Z", accepted_version: 2 },
      { ...devis(vieux), id: "q-ouvert", signed_on_paper_on: null },
    ],
    follow_ups: [],
  };
  const base = fausseBase(tables) as unknown as { from: (t: string) => Record<string, unknown> };
  const admin = {
    from(t: string) {
      const b = base.from(t) as Record<string, (...a: unknown[]) => unknown>;
      for (const k of ["lt", "lte", "limit", "is", "not", "order", "or", "in"]) b[k] ??= () => b;
      b.range ??= () => b;
      return b;
    },
  } as never;
  assert.deepEqual(await quoteCandidates(admin), [{ reason: "sans_reponse", quoteId: "q-ouvert" }]);
});

test("signé entre-temps : les deux refus de la base autour des relances arrivent en clair, mot pour mot", async () => {
  const { PLUS_DE_RELANCE, RELANCE_CADUQUE, refusDeRelance } = await import("./garde-envoi");
  assert.equal(refusDeRelance({ code: "YZ010", message: "Le client a signé ce devis : relance caduque." }, "autre"), RELANCE_CADUQUE);
  assert.equal(refusDeRelance({ code: "YZ010", message: "Ce devis est signé : il n'y a plus de relance à prévoir." }, "autre"), PLUS_DE_RELANCE);
  assert.equal(refusDeRelance({ code: "YZ010", message: "Ce devis est signé : il ne peut plus être modifié." }, "autre"), "autre");
  assert.equal(refusDeRelance({ code: "23505", message: "relance caduque" }, "autre"), "autre");
  // « Relancer » : la base refuse la relance d'un devis signé entre la lecture et l'écriture.
  const base = fausseBase({ quotes: [devis()], follow_ups: [] }) as unknown as { from: (t: string) => Record<string, (...a: unknown[]) => unknown> };
  const refusant = {
    from(t: string) {
      const b = base.from(t);
      if (t === "follow_ups") b.single = async () => ({ data: null, error: { code: "YZ010", message: "Le client a signé ce devis : relance caduque." } });
      return b;
    },
  } as never;
  assert.deepEqual(await preparerRelance(refusant, Q), { error: RELANCE_CADUQUE });
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const run = readFileSync(join(process.cwd(), "src/followups/run.ts"), "utf8");
  assert.match(run, /if \(insertError\?\.code === "YZ010"\) continue;/);
});

test("signé en v1 puis renvoyé en v2 (avant le lot 5) : la v2 attend sa signature et se relance, comme la base le permet", async () => {
  const { signePourLaRelance } = await import("./garde-envoi");
  const v2 = devis({ accepted_at: "2026-10-20T10:00:00Z", accepted_version: 1, version: 2, sent_version: 2, outcome: "devis" });
  assert.equal(signePourLaRelance(v2 as never), false);
  const r = await preparerRelance(fausseBase({ quotes: [v2], follow_ups: [] }), Q);
  assert.ok("followUpId" in r, JSON.stringify(r));
  // Signé dans la version envoyée, ou sur papier : jamais de relance.
  assert.equal(signePourLaRelance({ accepted_at: "2026-11-10T10:00:00Z", accepted_version: 2, sent_version: 2, signed_on_paper_on: null }), true);
  assert.equal(signePourLaRelance({ accepted_at: null, accepted_version: null, sent_version: 2, signed_on_paper_on: "2026-11-15" }), true);
  // La tâche du matin la propose aussi.
  const { quoteCandidates } = await import("@/followups/run");
  const vieux = { sent_at: "2026-10-01T10:00:00Z", last_viewed_at: null, replied_at: null };
  const base = fausseBase({ quotes: [{ ...v2, ...vieux, id: "q-v2" }], follow_ups: [] }) as unknown as { from: (t: string) => Record<string, unknown> };
  const admin = {
    from(t: string) {
      const b = base.from(t) as Record<string, (...a: unknown[]) => unknown>;
      for (const k of ["lt", "lte", "limit", "is", "not", "order", "or", "in"]) b[k] ??= () => b;
      b.range ??= () => b;
      return b;
    },
  } as never;
  assert.deepEqual(await quoteCandidates(admin), [{ reason: "sans_reponse", quoteId: "q-v2" }]);
  // Les verrous ne changent pas : la v2 reste verrouillée par estSigne (la base aussi).
  const { estSigne } = await import("./garde-envoi");
  assert.equal(estSigne({ accepted_at: "2026-10-20T10:00:00Z", signed_on_paper_on: null }), true);
});

test("relance à la demande : une relance qui part pendant qu'on la reprend n'est pas réécrite, et le refus le dit", async () => {
  const partie = { id: "f1", quote_id: Q, reason: "a_la_demande", status: "envoye", sent_at: "2026-11-10T10:00:00Z", send_error: null, subject: "Relance (Essai)", body: "Texte parti (Essai)." };
  const tables: Record<string, Ligne[]> = { quotes: [devis()], follow_ups: [{ ...partie }] };
  // Entre la lecture et l'écriture, « Valider et envoyer » ailleurs : la relance est réservée (marque, nouvelle date).
  const reserve = () => void Object.assign(tables.follow_ups[0], { status: "envoye", sent_at: "2026-11-17T10:00:00Z", send_error: "Envoi en cours" });
  assert.deepEqual(await preparerRelance(fausseBase(tables, { avantEcriture: reserve }), Q), { error: RELANCE_EN_COURS_D_ENVOI });
  assert.deepEqual(
    [tables.follow_ups[0].status, tables.follow_ups[0].sent_at, tables.follow_ups[0].send_error, tables.follow_ups[0].subject, tables.follow_ups[0].body],
    ["envoye", "2026-11-17T10:00:00Z", "Envoi en cours", "Relance (Essai)", "Texte parti (Essai)."],
    "ni son texte, ni sa date, ni sa marque ne bougent",
  );
  // Remise à valider par un autre geste entre-temps : elle est rendue telle quelle, pas réécrite.
  const t2: Record<string, Ligne[]> = { quotes: [devis()], follow_ups: [{ ...partie }] };
  const remise = () => void Object.assign(t2.follow_ups[0], { status: "a_valider", body: "Texte relu (Essai)." });
  assert.deepEqual(await preparerRelance(fausseBase(t2, { avantEcriture: remise }), Q), { followUpId: "f1", companyId: "c1" });
  assert.equal(t2.follow_ups[0].body, "Texte relu (Essai).");
  // Sans rien entre-temps : reprise, de nouveau à valider avec le nouveau texte.
  const t3: Record<string, Ligne[]> = { quotes: [devis()], follow_ups: [{ ...partie }] };
  assert.deepEqual(await preparerRelance(fausseBase(t3), Q), { followUpId: "f1", companyId: "c1" });
  assert.deepEqual([t3.follow_ups[0].status, t3.follow_ups[0].sent_at, t3.follow_ups[0].send_error], ["a_valider", null, null]);
  assert.equal(PAS_EN_COURS_D_ENVOI, 'send_error.is.null,send_error.neq."Envoi en cours"');
});

// follow_ups_reprise_garde (20261117550000, corrigée par la base) imitée : une relance écartée par le patron ne revient d'office
// (la clé de service : la tâche du matin) que si son devis porte une date ; la demande du patron (sa session) passe toujours.
// follow_ups_trace_ecart : une relance qui n'est plus écartée perd sa marque d'écart.
const gardeDeLaBase =
  (tables: Record<string, Ligne[]>, cle: "session" | "service") =>
  (avant: Ligne, valeurs: Ligne): Refus | null => {
    if (avant.status === "ignore" && valeurs.status !== undefined && valeurs.status !== "ignore") {
      const devisDeLaRelance = (tables.quotes ?? []).find((q) => q.id === avant.quote_id);
      if (avant.ecartee_par === "patron" && cle === "service" && !devisDeLaRelance?.next_action_on) return { code: "55000", message: APRES_COUP.ecartee };
      Object.assign(avant, { ecartee_le: null, ecartee_par: null });
    }
    return null;
  };

test("Relancer → Ne pas relancer → Relancer : une seule ligne, de nouveau à valider, avec la session de l'utilisateur, sans refus", async () => {
  const tables: Record<string, Ligne[]> = { quotes: [devis({ next_action_on: "2026-11-12" })], follow_ups: [] };
  const base = () => fausseBase(tables, { garde: gardeDeLaBase(tables, "session"), rpc: imiterRelanceEcarter(tables) });
  // 1. Relancer : la relance à la demande, à valider.
  assert.deepEqual(await preparerRelance(base(), Q), { followUpId: "nouvelle", companyId: "c1" });
  // 2. Ne pas relancer : écartée par le patron, la date du devis effacée.
  assert.deepEqual(await ecarterLaRelance(base(), "nouvelle"), { message: PAS_DE_RELANCE });
  assert.deepEqual([tables.follow_ups[0].status, tables.follow_ups[0].ecartee_par, tables.quotes[0].next_action_on], ["ignore", "patron", null]);
  // 3. Relancer : la même ligne reprise, à valider, sans marque d'écart ; aucune autre ligne.
  assert.deepEqual(await preparerRelance(base(), Q), { followUpId: "nouvelle", companyId: "c1" });
  assert.equal(tables.follow_ups.length, 1);
  assert.deepEqual([tables.follow_ups[0].status, tables.follow_ups[0].reason, tables.follow_ups[0].ecartee_par], ["a_valider", "a_la_demande", null]);
});

test("Relancer après « Ne pas relancer », la base refuse quand même (une course) : sa phrase, et l'écran se relit", async () => {
  const tables: Record<string, Ligne[]> = {
    quotes: [devis()],
    follow_ups: [{ id: "f1", quote_id: Q, reason: "a_la_demande", status: "ignore", ecartee_par: "patron", send_error: null }],
  };
  const r = await preparerRelance(fausseBase(tables, { garde: gardeDeLaBase(tables, "service") }), Q);
  assert.deepEqual(r, { error: APRES_COUP.ecartee, relire: true });
  assert.equal(tables.follow_ups[0].status, "ignore");
});

test("« Relancer » écrit avec la session de l'utilisateur : l'action du devis passe la session à preparerRelance, jamais la clé de service", async () => {
  const { readFile } = await import("node:fs/promises");
  const actions = await readFile(new URL("../app/(app)/_devis/actions.ts", import.meta.url), "utf8");
  const corps = actions.slice(actions.indexOf("export async function preparerLaRelance"));
  const fin = corps.indexOf("\n}\n");
  const fonction = corps.slice(0, fin);
  assert.match(fonction, /const \{ supabase \} = await requireUser\(\);/);
  assert.match(fonction, /preparerRelance\(supabase, /);
  assert.doesNotMatch(fonction, /createAdmin|admin|service/i);
  const relance = await readFile(new URL("./relance.ts", import.meta.url), "utf8");
  assert.doesNotMatch(relance, /createAdmin|SERVICE_ROLE|supabase\/admin/);
});
