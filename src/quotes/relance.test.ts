import assert from "node:assert/strict";
import { test } from "node:test";
import { refusCrochetsDeRelance } from "@/followups/send";
import { preparerRelance, texteDeRelance } from "./relance";

// Relance à la demande : préparée, jamais envoyée (aucun transport ici) ; fausse base en mémoire.

const Q = "44444444-4444-4444-8444-444444444444";
type Ligne = Record<string, unknown>;
function fausseBase(tables: Record<string, Ligne[]>) {
  return {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      let insere: Ligne | null = null;
      const vises = () => (tables[table] ?? []).filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        neq: (k: string, v: unknown) => (filtres.push((l) => l[k] !== v), b),
        update: (v: Ligne) => ((valeurs = v), b),
        insert: (v: Ligne) => ((insere = { id: "nouvelle", ...v }), (tables[table] ??= []).push(insere), b),
        maybeSingle: async () => ({ data: vises()[0] ? { ...vises()[0] } : null, error: null }),
        single: async () => ({ data: insere, error: null }),
        then: (r: (x: unknown) => unknown) => {
          const v = vises();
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
