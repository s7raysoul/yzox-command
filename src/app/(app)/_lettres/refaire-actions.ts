"use server";

import { requireUser } from "@/lib/auth";
import { refusHorsEquipe } from "@/lib/equipe";
import { UUID_RE } from "@/lib/validation";
import { startJob } from "@/jobs/run";
import { refaireSur } from "@/offers/refaire-serveur";
import { IA_PAS_BRANCHEE } from "@/lib/ia";

// « Refaire avec l'IA » (lot 8, point 4), depuis le menu ⋯ de la lettre ou de l'offre : la même rédaction que « Préparer avec
// l'IA » (tâche « draft »), marquée « refaire » pour que la tâche ne remplace jamais une lettre partie ni une offre déposée. Refusée
// avant de lancer quoi que ce soit (refusDeRefaire) ; jamais deux fois d'affilée. Le destinataire corrigé à la main est gardé par
// la rédaction elle-même (createDraft, destinataire_corrige_le).

export async function refaireAvecLIA(projectId: string, companyId: string): Promise<{ jobId?: string; error?: string }> {
  if (typeof projectId !== "string" || typeof companyId !== "string" || !UUID_RE.test(projectId) || !UUID_RE.test(companyId)) return { error: "Lettre introuvable." };
  const { supabase, user } = await requireUser();
  const refus = await refusHorsEquipe(supabase, user.id);
  if (refus) return { error: refus };
  if (!process.env.ANTHROPIC_API_KEY) return { error: IA_PAS_BRANCHEE };
  return refaireSur(supabase, { projectId, companyId, lancer: (p) => startJob("draft", p, user.id) });
}
