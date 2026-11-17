import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { quoteAmounts } from "./amounts";
import { nomDuClient, titreDuDevis } from "./ecriture";
import { etatReservation } from "./envoi-reserve";
import { lectureDuDevis } from "./lecture-plans";
import { QUOTE_STALE_MS } from "./limits";
import { postesSansPrix } from "./garde-envoi";

// Les devis rangés par état (décision du patron du 17.11.2026 : « les devis vivent dans Chantiers, étape Devis ») : une seule
// lecture qui rend les listes et leurs nombres, pour l'entreprise choisie ou pour toutes. Un seul mot par état, partout :
// À finir, À relancer, Envoyés, Signés, Perdus. Les règles sont celles du rail des chantiers (chantiers_rail_partiel, devis :
// signé, perdu, relance due), plus « corrigé depuis l'envoi » et « envoi en suspens », rangés À finir (formes-base.md, f et g).

export const ETATS_DES_DEVIS = ["a_finir", "a_relancer", "envoye", "signe", "perdu"] as const;
export type EtatDuDevis = (typeof ETATS_DES_DEVIS)[number];

/** Le mot de chaque état, le même partout (listes, carte « Vos devis » de l'accueil, étape Devis). */
export const MOTS_DES_ETATS: Record<EtatDuDevis, string> = {
  a_finir: "À finir",
  a_relancer: "À relancer",
  envoye: "Envoyés",
  signe: "Signés",
  perdu: "Perdus",
};

type Lu = {
  status: string;
  created_at: string;
  updated_at?: string;
  version: number;
  sent_at: string | null;
  sent_version: number | null;
  outcome: string | null;
  accepted_at: string | null;
  accepted_version: number | null;
  next_action_on: string | null;
};

/**
 * L'état d'un devis. `reserve` : un e-mail du devis est en route ou attend sa confirmation ; `relanceAValider` : une relance
 * préparée attend dans À valider ; `questionEnAttente` : le client a posé une question qui attend sa réponse — on ne relance
 * pas un client qui vient d'écrire : le devis reste « Envoyé » (la question se dit à part : questionLe). Miroir du rail :
 * signé = « gagné » ou signé en ligne dans la version envoyée.
 */
export function etatDuDevis(q: Lu, jour: string, { reserve = false, relanceAValider = false, questionEnAttente = false } = {}): EtatDuDevis {
  if (q.outcome === "gagne" || (q.accepted_at !== null && q.accepted_version === q.sent_version)) return "signe";
  if (q.outcome === "perdu") return "perdu";
  const parti = q.status === "done" && q.sent_at !== null && q.sent_version === q.version && !reserve;
  if (!parti) return "a_finir";
  if (questionEnAttente) return "envoye";
  return (q.next_action_on !== null && q.next_action_on <= jour) || relanceAValider ? "a_relancer" : "envoye";
}

const plat = (t: string | null | undefined) => (t ?? "").normalize("NFD").replace(/\p{M}/gu, "").replace(/[\s\-–—,.]+/g, " ").trim().toLowerCase();

/**
 * Le chantier d'un devis, pour la colonne « Chantier » des listes et la fiche du client : le chantier tapé (« Villa Dupont,
 * Pully »), sauf s'il ne redit que le nom du client (devis vide créé avec le client seul) ; à défaut, la commune du chantier
 * de l'application, puis la ville du client.
 */
export function chantierDuDevis(titre: string | null, client: string | null, lieu: string | null): string | null {
  const t = (titre ?? "").trim();
  if (t && (!client || plat(t) !== plat(client))) return t;
  return lieu;
}

/** Une ligne des listes : de quoi l'afficher et l'ouvrir (le devis lui-même). */
export type LigneDevis = {
  id: string;
  companyId: string;
  number: string;
  titre: string;
  client: string | null;
  lieu: string | null;
  /** Le chantier tapé (« Villa Dupont, Pully »), sinon `lieu` : la colonne « Chantier » des listes (chantierDuDevis). */
  chantier: string | null;
  /** Le jour de la plus ancienne question du client qui attend sa réponse (quote_messages « question » non traitée), ou null. */
  questionLe: string | null;
  /** Le total TVA comprise, celui que le client lit (montants signés pour une version signée). */
  montantTTC: number | null;
  etat: EtatDuDevis;
  /** Ce qui retient un devis À finir, le premier qui s'applique ; null ailleurs. */
  aFinir: "lecture" | "echec_lecture" | "envoi_en_cours" | "envoi_non_confirme" | "a_renvoyer" | "prix_manquant" | "pret" | null;
  /**
   * La lecture des plans d'un devis « lecture » ou « echec_lecture » (lectureDuDevis, la même règle que la page) : se
   * prépare-t-il (aucune lecture lancée, ou sa préparation a échoué), et le titre à dire ; absente ailleurs.
   */
  lecture?: { preparation: boolean; titre: string | null };
  prixManquants: number;
  /** La voie d'un envoi en cours ou à confirmer (« envoi_en_cours », « envoi_non_confirme ») ; null ailleurs. */
  envoiPar: "email" | "lien" | "main_propre" | null;
  creeLe: string;
  envoyeLe: string | null;
  canal: string | null;
  consulte: boolean;
  questions: number;
  relanceLe: string | null;
  signeLe: string | null;
  signePar: string | null;
  perduLe: string | null;
  /** Raison de l'abandon (quotes.lost_reason, interne, jamais chez le client) ; nulle ailleurs ou sans raison. */
  raisonPerte: string | null;
};

export type DevisParEtat = {
  /**
   * La lecture a manqué (base injoignable, droit refusé) : les listes sont incomplètes ou vides ; l'écran le dit au lieu
   * de montrer « aucun devis ». null : tout a été lu.
   */
  erreur: string | null;
  listes: Record<EtatDuDevis, LigneDevis[]>;
  /**
   * Des devis, jamais des chantiers. Un nombre par état (chaque devis dans un seul état : on peut les additionner). Pour la
   * carte « Vos devis », un seul nombre : `aTraiter`, les devis qui demandent un geste (À finir, À relancer, et les envoyés
   * qui ont une question), chacun compté une fois. `questions` et `envoisAConfirmer` sont des détails déjà comptés dans
   * leur état et dans `aTraiter` : ne pas les ajouter à un autre nombre.
   */
  nombres: Record<EtatDuDevis, number> & { aTraiter: number; questions: number; envoisAConfirmer: number };
};

const COLONNES =
  "id, company_id, number, title, client_name, client_address, status, error, description, created_at, updated_at, version, positions, total, sent_at, sent_version, sent_channel, outcome, outcome_updated_at, outcome_amount, accepted_at, accepted_version, accepted_name, accepted_net, accepted_gross, next_action_on, first_viewed_at, lost_reason, discount_kind, discount_value, cash_discount_percent, cash_discount_days, projects(commune)" as const;

// Localité d'une adresse « Chemin des Vignes 4, 2022 Bevaix » (comme la page du client).
const LOCALITE = /(?:^|[\s,])(?:CH-)?[1-9]\d{3}\s+([^,\n]+)$/;

function trier(listes: Record<EtatDuDevis, LigneDevis[]>) {
  const date = (v: string | null) => v ?? "";
  listes.a_finir.sort((a, b) => date(b.creeLe).localeCompare(date(a.creeLe)));
  listes.a_relancer.sort((a, b) => date(a.relanceLe).localeCompare(date(b.relanceLe)) || date(a.envoyeLe).localeCompare(date(b.envoyeLe)));
  listes.envoye.sort((a, b) => date(b.envoyeLe).localeCompare(date(a.envoyeLe)));
  listes.signe.sort((a, b) => date(b.signeLe).localeCompare(date(a.signeLe)));
  listes.perdu.sort((a, b) => date(b.perduLe).localeCompare(date(a.perduLe)));
}

/**
 * Tous les devis, rangés par état, de l'entreprise choisie (`companyId`) ou de toutes (null), lus avec la session de
 * l'équipe : listes et nombres d'une seule lecture. `maintenant` : pour les tests.
 */
export async function lireLesDevisParEtat(
  supabase: SupabaseClient<Database>,
  { companyId = null, maintenant = new Date() }: { companyId?: string | null; maintenant?: Date } = {},
): Promise<DevisParEtat> {
  const jour = todayZurich(maintenant);
  const page = (de: number) => {
    const q = supabase.from("quotes").select(COLONNES).order("created_at", { ascending: false }).order("id").range(de, de + 999);
    return companyId && UUID_RE.test(companyId) ? q.eq("company_id", companyId) : q;
  };
  const lus: NonNullable<Awaited<ReturnType<typeof page>>["data"]> = [];
  let manque = false;
  for (let de = 0; de < 20_000; de += 1000) {
    const { data, error } = await page(de);
    if (error || !data) {
      manque = true;
      break;
    }
    lus.push(...data);
    if (data.length < 1000) break;
  }
  const ids = lus.map((q) => q.id);
  const reserves = new Map<string, string>();
  const voies = new Map<string, "email" | "lien" | "main_propre">();
  const relances = new Set<string>();
  const questions = new Map<string, number>();
  const questionsLe = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const lot = ids.slice(i, i + 200);
    const [r, f, m] = await Promise.all([
      supabase.from("quote_send_reservations").select("quote_id, reserved_at, channel").in("quote_id", lot),
      supabase.from("follow_ups").select("quote_id").eq("status", "a_valider").in("quote_id", lot),
      supabase.from("quote_messages").select("quote_id, kind, created_at").is("handled_at", null).in("quote_id", lot),
    ]);
    if (r.error || f.error || m.error) manque = true;
    for (const x of r.data ?? []) {
      reserves.set(x.quote_id, x.reserved_at);
      voies.set(x.quote_id, x.channel === "lien" || x.channel === "main_propre" ? x.channel : "email");
    }
    for (const x of f.data ?? []) if (x.quote_id) relances.add(x.quote_id);
    for (const x of m.data ?? []) {
      questions.set(x.quote_id, (questions.get(x.quote_id) ?? 0) + 1);
      const avant = questionsLe.get(x.quote_id);
      if (x.kind === "question" && x.created_at && (!avant || x.created_at < avant)) questionsLe.set(x.quote_id, x.created_at);
    }
  }

  const listes: Record<EtatDuDevis, LigneDevis[]> = { a_finir: [], a_relancer: [], envoye: [], signe: [], perdu: [] };
  for (const q of lus) {
    const reserveLe = reserves.get(q.id) ?? null;
    const etat = etatDuDevis(q, jour, { reserve: reserveLe !== null, relanceAValider: relances.has(q.id), questionEnAttente: questionsLe.has(q.id) });
    const manquants = q.status === "done" ? postesSansPrix(q.positions).length : 0;
    const echoue = q.status === "error" || (q.status === "processing" && maintenant.getTime() - Date.parse(q.updated_at ?? q.created_at) > QUOTE_STALE_MS);
    const suspens = reserveLe ? etatReservation({ reservedAt: reserveLe }, maintenant.getTime()) : null;
    const aFinir: LigneDevis["aFinir"] =
      etat !== "a_finir"
        ? null
        : echoue
          ? "echec_lecture"
          : q.status === "processing"
            ? "lecture"
            : suspens === "en_cours"
              ? "envoi_en_cours"
              : suspens === "non_confirme"
                ? "envoi_non_confirme"
                : q.sent_at && q.sent_version !== q.version
                  ? "a_renvoyer"
                  : manquants > 0
                    ? "prix_manquant"
                    : "pret";
    const adresse = (q.client_address ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const lieu = q.projects?.commune?.trim() || adresse.map((l) => LOCALITE.exec(l)?.[1].trim()).findLast(Boolean) || null;
    const titre = titreDuDevis(q.title);
    const client = nomDuClient(q.client_name) || null;
    listes[etat].push({
      id: q.id,
      companyId: q.company_id,
      number: q.number,
      titre,
      client,
      lieu,
      chantier: chantierDuDevis(titre, client, lieu),
      questionLe: questionsLe.get(q.id) ?? null,
      montantTTC: q.status === "done" ? quoteAmounts(q).gross : null,
      etat,
      aFinir,
      ...(aFinir === "lecture" || aFinir === "echec_lecture"
        ? { lecture: lectureDuDevis({ status: q.status, updated_at: q.updated_at ?? q.created_at, error: q.error, description: q.description }, maintenant.getTime()) }
        : {}),
      prixManquants: manquants,
      envoiPar: aFinir === "envoi_en_cours" || aFinir === "envoi_non_confirme" ? (voies.get(q.id) ?? "email") : null,
      creeLe: q.created_at,
      envoyeLe: q.sent_at,
      canal: q.sent_channel,
      consulte: q.first_viewed_at !== null,
      questions: questions.get(q.id) ?? 0,
      relanceLe: etat === "a_relancer" || etat === "envoye" ? q.next_action_on : null,
      signeLe: etat === "signe" ? (q.accepted_at ?? q.outcome_updated_at) : null,
      signePar: etat === "signe" ? q.accepted_name : null,
      perduLe: etat === "perdu" ? q.outcome_updated_at : null,
      raisonPerte: etat === "perdu" ? q.lost_reason?.trim() || null : null,
    });
  }
  trier(listes);
  const enCours = [...listes.a_finir, ...listes.a_relancer, ...listes.envoye];
  return {
    erreur: manque ? "Les devis n'ont pas pu être lus en entier : rechargez la page." : null,
    listes,
    nombres: {
      a_finir: listes.a_finir.length,
      a_relancer: listes.a_relancer.length,
      envoye: listes.envoye.length,
      signe: listes.signe.length,
      perdu: listes.perdu.length,
      aTraiter: listes.a_finir.length + listes.a_relancer.length + listes.envoye.filter((l) => l.questions > 0).length,
      questions: enCours.filter((l) => l.questions > 0).length,
      envoisAConfirmer: listes.a_finir.filter((l) => l.aFinir === "envoi_non_confirme").length,
    },
  };
}
