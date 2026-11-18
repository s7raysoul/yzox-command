import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { annulerLeLaisser, laisserLeDevis, lireLeRappel, poserLaRelanceDuDevis, refusDuRappel } from "./rappel";
import { depuisLEcart, LAISSE, plusRappele, questionDuRappel } from "./rappel-mots";

// Le rappel unique d'un devis, un mois après « Ne pas relancer » (20261117550000) : ses mots, ses issues, ses refus. Faux client,
// fausses fonctions de la base (leurs refus mot pour mot) ; aucune base, horloge fixée.

const Q = "d1d2d3d4-0000-4000-8000-0000000000d1";
const C = "c1c1c1c1-0000-4000-8000-0000000000c1";
const AUJ = "2026-12-18";

test("les mots : « Le devis de M. Rochat attend depuis un mois : gagné, perdu, ou le laisser ? », puis 2 mois, 3 mois", () => {
  const ecart = "2026-11-18T10:00:00Z";
  assert.equal(questionDuRappel("M. Rochat", ecart, AUJ), "Le devis de M. Rochat attend depuis un mois : gagné, perdu, ou le laisser ?");
  assert.equal(depuisLEcart(ecart, "2027-01-16"), "un mois", "59 jours");
  assert.equal(depuisLEcart(ecart, "2027-01-17"), "2 mois", "60 jours");
  assert.equal(depuisLEcart(ecart, "2027-02-16"), "3 mois");
  assert.equal(depuisLEcart(null, AUJ), "un mois");
  assert.equal(plusRappele("M. Rochat"), "Le devis de M. Rochat ne vous sera plus rappelé.");
  assert.equal(LAISSE, "Vous avez choisi de ne plus être rappelé pour ce devis.");
});

/** Les fonctions de la base, imitées : leurs refus mot pour mot (public.refuser, 404 et 409). */
function base(devis: Record<string, unknown>) {
  const refus = (code: string, message: string) => ({ data: null, error: { code, message } });
  return clientLot(
    { quotes: [devis] },
    {
      rpc: (nom, a) => {
        const d = devis;
        if (nom === "devis_laisser") {
          if (a.p_devis !== d.id || a.p_entreprise !== d.company_id) return refus("P0002", "Devis introuvable.");
          if (!d.sent_at) return refus("55000", "Ce devis n'est pas encore parti : il n'y a rien à laisser.");
          if (d.outcome === "gagne" || d.signed_on_paper_on) return refus("55000", "Ce devis est signé : il ne réclame déjà plus rien.");
          if (d.outcome === "perdu") return refus("55000", "Ce devis est perdu : il ne réclame déjà plus rien.");
          if (d.laisse_le) return refus("55000", "Ce devis est déjà laissé : rechargez la page.");
          d.laisse_le = "2026-12-18T09:00:00.123456+00:00";
          return { data: { devis: d.id, laisse_le: d.laisse_le }, error: null };
        }
        if (nom === "devis_annuler_laisser") {
          if (!d.laisse_le) return refus("55000", "Ce devis n'est pas laissé : rechargez la page.");
          if (a.p_laisse_le !== d.laisse_le) return refus("55000", "Ce devis a changé depuis : rechargez la page.");
          d.laisse_le = null;
          return { data: { devis: d.id }, error: null };
        }
        if (nom === "day_gestures") {
          // La règle de la base, en raccourci : envoyé, ni signé ni perdu, sans date, pas laissé, écarté par le patron.
          const du = d.sent_at && !d.next_action_on && !d.laisse_le && d.outcome === "devis";
          return { data: du ? [{ kind: "rappel_devis", ref: "devis", id: d.id, company_id: d.company_id, project_id: null, amount_ht: 1000, amount_ttc: null, due_on: null, event_at: "2026-11-18T10:00:00Z" }] : [], error: null };
        }
        return { data: null, error: null };
      },
    },
  );
}
const devis = (plus: Record<string, unknown> = {}) => ({
  id: Q, company_id: C, sent_at: "2026-11-01T09:00:00Z", outcome: "devis", next_action_on: null, laisse_le: null,
  accepted_at: null, accepted_version: null, sent_version: 1, signed_on_paper_on: null, ...plus,
});

test("« Le laisser », puis « Annuler » : le rappel s'en va, puis revient (la même règle que la base)", async () => {
  const c = base(devis());
  assert.deepEqual(await lireLeRappel(c as never, { id: Q, company_id: C }, AUJ), { du: true, ecarteLe: "2026-11-18T10:00:00Z", laisse: false });
  const r = await laisserLeDevis(c as never, Q, C);
  assert.ok("laisseLe" in r);
  assert.deepEqual(await lireLeRappel(c as never, { id: Q, company_id: C }, AUJ), { du: false, ecarteLe: null, laisse: true }, "laissé : plus de rappel");
  // « Annuler » avec le laisseLe rendu : la ligne revient.
  assert.deepEqual(await annulerLeLaisser(c as never, Q, C, r.laisseLe), { ok: true });
  assert.deepEqual(await lireLeRappel(c as never, { id: Q, company_id: C }, AUJ), { du: true, ecarteLe: "2026-11-18T10:00:00Z", laisse: false });
  assert.deepEqual(c.rpcs.map((x) => x.nom).filter((n) => n.startsWith("devis_")), ["devis_laisser", "devis_annuler_laisser"]);
});

test("les refus de la base tels qu'elle les rend ; « rechargez la page » : l'écran se relit", async () => {
  const cas: [Record<string, unknown>, string, boolean][] = [
    [{ sent_at: null }, "Ce devis n'est pas encore parti : il n'y a rien à laisser.", false],
    [{ outcome: "gagne" }, "Ce devis est signé : il ne réclame déjà plus rien.", false],
    [{ outcome: "perdu" }, "Ce devis est perdu : il ne réclame déjà plus rien.", false],
    [{ laisse_le: "2026-12-01T09:00:00Z" }, "Ce devis est déjà laissé : rechargez la page.", true],
    [{ company_id: "e0e0e0e0-0000-4000-8000-0000000000e0" }, "Devis introuvable.", false],
  ];
  for (const [plus, phrase, relire] of cas) assert.deepEqual(await laisserLeDevis(base(devis(plus)) as never, Q, C), { error: phrase, relire }, phrase);
  // L'annulation : pas laissé, ou laissé autrement depuis.
  assert.deepEqual(await annulerLeLaisser(base(devis()) as never, Q, C, "2026-12-18T09:00:00Z"), { error: "Ce devis n'est pas laissé : rechargez la page.", relire: true });
  assert.deepEqual(await annulerLeLaisser(base(devis({ laisse_le: "2026-12-18T10:00:00Z" })) as never, Q, C, "2026-12-18T09:00:00Z"), { error: "Ce devis a changé depuis : rechargez la page.", relire: true });
  assert.deepEqual(await annulerLeLaisser(base(devis()) as never, Q, C, "pas une date"), { error: "Ce devis a changé depuis : rechargez la page.", relire: true });
  // Les autres refus : jamais un message brut.
  assert.deepEqual(refusDuRappel({ code: "42501", message: "permission denied for function devis_laisser" }), { error: "Réservé aux membres de l'équipe.", relire: false });
  assert.deepEqual(refusDuRappel({ code: "PGRST202", message: "Could not find the function" }), { error: "La base n'est pas encore à jour pour ce geste : réessayez plus tard.", relire: false });
  assert.deepEqual(refusDuRappel({ code: "55000", message: "texte technique sans majuscule" }), { error: "Enregistrement impossible : réessayez.", relire: true });
  assert.deepEqual(refusDuRappel({ message: "Something went wrong" }), { error: "Enregistrement impossible : réessayez.", relire: false });
});

test("« Poser une date » : le devis redevient daté (la tâche du matin reprendra ce jour-là) ; bornes et refus", async () => {
  const c = base(devis());
  assert.deepEqual(await poserLaRelanceDuDevis(c as never, Q, "2026-12-28", AUJ), { date: "2026-12-28", companyId: C });
  assert.equal(c.tables.quotes[0].next_action_on, "2026-12-28");
  assert.deepEqual(await lireLeRappel(c as never, { id: Q, company_id: C }, AUJ), { du: false, ecarteLe: null, laisse: false }, "daté : plus de rappel");
  // Après « Le laisser » aussi : une date le refait suivre.
  const laisse = base(devis({ laisse_le: "2026-12-01T09:00:00Z" }));
  assert.ok("date" in (await poserLaRelanceDuDevis(laisse as never, Q, "2027-01-05", AUJ)));
  // Bornes : de demain à six mois.
  for (const jour of [AUJ, "2026-12-01", "2027-07-01", "pas une date", ""]) {
    assert.ok("error" in (await poserLaRelanceDuDevis(base(devis()) as never, Q, jour, AUJ)), jour);
  }
  assert.deepEqual(await poserLaRelanceDuDevis(base(devis({ sent_at: null })) as never, Q, "2026-12-28", AUJ), { error: "Ce devis n'est pas encore parti : il n'y a rien à relancer.", relire: false });
  assert.deepEqual(await poserLaRelanceDuDevis(base(devis({ signed_on_paper_on: "2026-12-01" })) as never, Q, "2026-12-28", AUJ), { error: "Ce devis est signé : il n'y a plus de relance à prévoir.", relire: false });
  assert.deepEqual(await poserLaRelanceDuDevis(base(devis({ outcome: "perdu" })) as never, Q, "2026-12-28", AUJ), { error: "Ce devis est perdu : il n'y a plus de relance à prévoir.", relire: false });
  // Signé en ligne entre la lecture et l'écriture : rien n'est écrit, la page se relit.
  const signe = base(devis());
  const lire = signe.from.bind(signe);
  let n = 0;
  const entreDeux = { ...signe, from: (t: string) => (t === "quotes" && n++ === 1 && Object.assign(signe.tables.quotes[0], { accepted_at: "2026-12-18T08:00:00Z", accepted_version: 1 }), lire(t as never)) };
  assert.deepEqual(await poserLaRelanceDuDevis(entreDeux as never, Q, "2026-12-28", AUJ), { error: "Ce devis a changé depuis : rechargez la page.", relire: true });
  assert.equal(signe.tables.quotes[0].next_action_on, null);
});

test("la lecture du rappel manque (base pas à jour, erreur) : rien n'est dit, la page reste comme avant", async () => {
  const c = clientLot({ quotes: [] }, { rpc: () => ({ data: null, error: { code: "PGRST202", message: "absente" } }) });
  assert.deepEqual(await lireLeRappel(c as never, { id: Q, company_id: C }, AUJ), { du: false, ecarteLe: null, laisse: false });
});
