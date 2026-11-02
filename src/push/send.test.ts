import assert from "node:assert/strict";
import { test } from "node:test";
import {
  brouillonsGeste,
  clientGeste,
  devisPretGeste,
  miseEnRouteGeste,
  relancesGeste,
  signeGeste,
  triGeste,
  triProgress,
  type GestureRow,
  type PlanCompany,
  type PlanQuote,
} from "@/today/rules";
import { DAY_COUNT_KEYS, type DayCounts, type Geste } from "@/today/types";
import { planAlert } from "./send";

// Dimanche 1er novembre 2026, comme les données locales.
const TODAY = "2026-11-01";
const MS = "c51ac66c-0f8a-44ec-8bf7-7813f5e5d631";

function counts(gestures: number): DayCounts {
  const zero = Object.fromEntries(DAY_COUNT_KEYS.map((key) => [key, 0])) as Record<(typeof DAY_COUNT_KEYS)[number], number>;
  return { ...zero, toTriage: 0, toValidate: 0, gestures };
}

const company = (id: string, name: string, complete = true): PlanCompany => ({
  id,
  name,
  cfc_codes: [],
  is_active: true,
  signatory_name: complete ? "Marc Sousa" : null,
  phone: complete ? "021 000 00 00" : null,
  email: complete ? "info@exemple.local" : null,
});

const companies = [
  company(MS, "MS Charpente et Couverture"),
  ...[1, 2, 3, 4, 5].map((n) => company(`00000000-0000-0000-0000-00000000000${n}`, `Entreprise ${n}`, false)),
];
const ctx = { today: TODAY, companies: new Map(companies.map((c) => [c.id, c])) };

const row = (kind: string, id: string, amount: number, eventAt: string): GestureRow => ({
  kind,
  ref: "devis",
  id,
  company_id: MS,
  project_id: null,
  amount_ht: amount,
  amount_ttc: null,
  due_on: null,
  event_at: eventAt,
});

const quote = (id: string, number: string, client: string | null): PlanQuote => ({
  id,
  number,
  client_name: client,
  client_email: null,
  sent_to: null,
  client_phone: null,
  company_id: MS,
  accepted_at: null,
  view_count: 0,
});

const tri = triGeste(triProgress({ decided: 0, due: 20, segments: [], closingSoon: 0, missed: 0, reserve: 0, today: TODAY }))!;
// Base locale : 4 brouillons peuvent partir (draft_readiness).
const brouillons = brouillonsGeste(4)!;
const relances = relancesGeste(3)!;

const alert = (gestures: Geste[], total = gestures.length) => planAlert({ gestures, counts: counts(total) });

test("alerte du matin : rien à faire, pas d'alerte", () => {
  assert.equal(alert([]), null);
});

test("alerte du matin : une seule chose à faire, son détail en phrase, ouverte sur l'accueil", () => {
  assert.deepEqual(alert([brouillons]), {
    title: "Relisez 4 brouillons prêts à partir",
    body: "Destinataire connu : un geste chacun.",
    url: "/",
    tag: "plan",
    badge: 1,
  });
});

test("alerte du matin : deux et trois choses à faire, puis jamais plus de deux après le titre", () => {
  assert.equal(alert([tri, brouillons])?.title, "Triez les 20 chantiers du jour");
  assert.equal(alert([tri, brouillons])?.body, "Puis : 4 brouillons à relire.");
  assert.equal(alert([tri, brouillons, relances])?.body, "Puis : 4 brouillons à relire et 3 relances à valider.");
  assert.equal(alert([tri, brouillons, relances, miseEnRouteGeste(companies, ctx)!])?.body, "Puis : 4 brouillons à relire et 3 relances à valider.");
});

test("alerte du matin : comme la base locale, les deux devis signés n'en font qu'un ; pastille = choses à faire", () => {
  const question = clientGeste(
    row("client", "q-1", 18980.25, "2026-11-01T09:00:00Z"),
    quote("q-1", "MS 2026-002", null),
    [{ quote_id: "q-1", kind: "question", body: "Les options sont-elles comprises ?", phone: null, created_at: "2026-11-01T09:00:00Z" }],
    ctx,
  );
  const signeA = signeGeste(row("signe", "q-2", 210232.98, "2026-10-30T10:00:00Z"), { quote: quote("q-2", "MS 2026-001", "Client Exemple") }, ctx);
  const signeB = signeGeste(row("signe", "q-3", 15960, "2026-10-29T10:00:00Z"), { quote: quote("q-3", "MS 2026-003", null) }, ctx);
  const devisPret = devisPretGeste(row("devis_pret", "q-5", 136.8, "2026-10-31T22:57:15Z"), quote("q-5", "APS 2026-001", "Jean-Pierre Kuntzer -"), ctx);
  const message = alert([question, signeA, signeB, miseEnRouteGeste(companies, ctx)!, tri, brouillons, devisPret], 9);
  assert.deepEqual(message, {
    title: "Répondez à votre client",
    body: "Puis : 2 devis signés à planifier et 5 fiches d'entreprise à compléter.",
    url: "/",
    tag: "plan",
    badge: 9,
  });
  // Un devis prêt seul après le titre : son libellé court.
  assert.equal(alert([tri, devisPret])?.body, "Puis : un devis prêt à envoyer.");
});

test("alerte du matin : titre coupé à 60 caractères avec « … »", () => {
  const long = signeGeste(
    row("signe", "q-4", 5000, "2026-10-31T10:00:00Z"),
    { quote: quote("q-4", "MS 2026-004", "Société coopérative d'habitation des Hauts de Lavaux") },
    ctx,
  );
  const title = alert([long])!.title;
  assert.equal(title, "Fixez le début des travaux avec Société coopérative d'habit…");
  assert.equal(title.length, 60);
  // Un titre court reste entier.
  assert.equal(alert([relances])!.title, "Validez 3 relances");
});
