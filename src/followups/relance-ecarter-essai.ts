import { APRES_COUP } from "./apres-coup";

// Pour les tests seulement (jamais importé par l'application) : relance_ecarter (20261117550000) imité sur les tables d'un faux
// client, avec ses refus. Ses phrases sont celles d'APRES_COUP, qu'apres-coup.test.ts compare à la migration elle-même.

type Ligne = Record<string, unknown>;

export function imiterRelanceEcarter(tables: Record<string, Ligne[]>, autre?: (nom: string, args: Ligne) => { data: unknown; error: unknown }) {
  return (nom: string, a: Ligne): { data: unknown; error: unknown } => {
    if (nom !== "relance_ecarter") return autre ? autre(nom, a) : { data: null, error: null };
    const refus = (code: string, message: string) => ({ data: null, error: { code, message } });
    const f = (tables.follow_ups ?? []).find((x) => x.id === a.p_relance);
    if (!f) return refus("P0002", APRES_COUP.introuvable);
    const lettre = f.draft_id ? (tables.offer_drafts ?? []).find((d) => d.id === f.draft_id) : undefined;
    const devis = f.quote_id ? (tables.quotes ?? []).find((q) => q.id === f.quote_id) : undefined;
    if ((lettre ?? devis)?.company_id !== a.p_entreprise) return refus("P0002", APRES_COUP.introuvable);
    if (f.status === "envoye") return refus("55000", APRES_COUP.ecarterDejaParti);
    if (f.status === "ignore") return refus("55000", APRES_COUP.ecartee);
    if (f.status !== "a_valider") return refus("55000", APRES_COUP.changee);
    Object.assign(f, { status: "ignore", ecartee_par: "patron", ecartee_le: "2026-11-18T10:00:00Z" });
    const suivi = lettre ?? devis!;
    const signe = devis && (devis.signed_on_paper_on || (devis.accepted_at && devis.accepted_version === devis.sent_version));
    const garde = !["gagne", "perdu"].includes(String(suivi.outcome)) && !signe;
    const date = suivi.next_action_on ?? null;
    if (garde && date) suivi.next_action_on = null;
    return { data: { relance: f.id, ecartee_le: f.ecartee_le, date_effacee: garde ? date : null }, error: null };
  };
}
