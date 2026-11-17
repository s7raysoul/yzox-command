import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { UUID_RE } from "@/lib/validation";
import type { OfferContent } from "./draft";
import { CHAMP_LABELS, passagesACompleter, remplirTrou, type TrouChamp } from "./holes";

// Remplir un trou d'un brouillon, sans Next (l'action fillHole l'appelle, puis revalide) ; les tests l'appellent avec un faux
// client.

type Client = SupabaseClient<Database>;
export type ResultatTrou = { error?: string; message?: string; restants?: number; ecrit?: { projectId: string; companyId: string } };

// Un libellé de trou va jusqu'à 435 caractères dans la base : le jeton et la réponse sont bornés bien au-delà.
const MAX_TEXTE = 2000;
/** Le texte est un seul passage à compléter, tout entier. */
const jetonSeul = (t: string) => {
  const p = passagesACompleter(t);
  return p.length === 1 && p[0].at === 0 && p[0].jeton === t;
};

/**
 * « Trou par trou » : remplit un passage à compléter d'un brouillon ouvert (tout crochet que la base rend : « [à compléter :
 * …] », « [Nom du signataire] », « [Téléphone] » ; même règle, passagesACompleter) avec la réponse, ou retire un trou de signature
 * (retirer : l'e-mail et la lettre ajoutent déjà la signature de la fiche). Le trou est désigné comme dans draft_holes
 * (champ, indice, rang, jeton) ; le contenu n'est écrit que s'il n'a pas changé depuis sa lecture (updated_at).
 * restants : trous du brouillon après l'écriture, relus dans draft_holes.
 */
export async function remplirUnTrou(
  supabase: Client,
  draftId: string,
  trou: { champ: string; indice: number | null; rang: number; jeton: string },
  valeur: string,
  retirer?: boolean,
): Promise<ResultatTrou> {
  if (!UUID_RE.test(draftId)) return { error: "Lettre introuvable : rechargez la page." };
  if (!trou || typeof trou !== "object") return { error: "Passage introuvable : rechargez la page." };
  const champ = trou.champ as TrouChamp;
  const indice = trou.indice ?? null;
  if (
    typeof champ !== "string" ||
    !Object.hasOwn(CHAMP_LABELS, champ) ||
    (indice !== null && !(Number.isInteger(indice) && indice >= 0)) ||
    !(Number.isInteger(trou.rang) && trou.rang >= 1) ||
    typeof trou.jeton !== "string" ||
    trou.jeton.length > MAX_TEXTE ||
    !trou.jeton.startsWith("[") ||
    !jetonSeul(trou.jeton)
  ) {
    return { error: "Passage introuvable : rechargez la page." };
  }
  if (typeof valeur !== "string") return { error: "Écrivez la réponse." };
  const reponse = valeur.trim();
  if (!retirer) {
    if (!reponse) return { error: "Écrivez la réponse." };
    if (reponse.length > MAX_TEXTE) return { error: "La réponse est trop longue (2'000 caractères au plus)." };
  }
  if (passagesACompleter(reponse).length > 0) return { error: "Écrivez la réponse, pas un nouveau passage entre crochets." };
  const cible = { champ, indice, rang: trou.rang, jeton: trou.jeton };

  if (retirer) {
    // Seule une formule de signature se retire (draft_holes la reconnaît) : un autre trou demande sa réponse.
    const { data: holes, error } = await supabase.rpc("draft_holes", { p_draft: draftId });
    if (error) return { error: "Vérification du passage impossible : réessayez." };
    const signature = (holes ?? []).some(
      (h) => h.champ === champ && (h.indice ?? null) === indice && h.rang === trou.rang && h.jeton === trou.jeton && h.champ_fiche === "signature",
    );
    if (!signature) return { error: "Ce passage ne se retire pas : écrivez la réponse." };
  }

  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("project_id, company_id, status, content, updated_at")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft) return { error: "Lettre introuvable : rechargez la page." };
  if (draft.status !== "brouillon" && draft.status !== "pret") return { error: "Ce brouillon n'est plus ouvert." };
  const content = remplirTrou(draft.content as unknown as OfferContent, cible, reponse, { retirer: Boolean(retirer) });
  if (!content) return { error: "Ce passage a changé entre-temps : rechargez la page." };

  const { data: written, error } = await supabase
    .from("offer_drafts")
    .update({ content: content as unknown as NonNullable<Json> })
    .eq("id", draftId)
    .eq("updated_at", draft.updated_at)
    .select("id");
  if (error) return { error: "Enregistrement impossible : réessayez." };
  if (!written?.length) return { error: "La lettre a changé entre-temps : rechargez la page." };

  const { data: left } = await supabase.rpc("draft_holes", { p_draft: draftId });
  return {
    message: retirer ? "Passage retiré." : "Passage complété.",
    restants: left?.length ?? undefined,
    ecrit: { projectId: draft.project_id, companyId: draft.company_id },
  };
}

