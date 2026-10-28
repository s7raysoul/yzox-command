"use server";

import { revalidatePath } from "next/cache";
import { analyzePending } from "@/analysis/analyze";
import { ACTIVE_SOURCES } from "@/collectors";
import { runCollectors } from "@/collectors/run";
import { requireUser } from "@/lib/auth";

export type CollectState = { message?: string; error?: boolean } | null;

// Plafond par clic pour garder la durée et le coût d'un passage raisonnables ; le reste suit au clic suivant.
const ANALYSIS_LIMIT = 100;

export async function collectNow(): Promise<CollectState> {
  await requireUser();
  const summaries = await runCollectors(ACTIVE_SOURCES);

  const created = summaries.reduce((sum, s) => sum + s.created, 0);
  const failed = summaries.filter((s) => s.status === "error");
  const parts = [created > 0 ? `${created} nouveaux projets.` : "Aucun nouveau projet."];

  if (process.env.ANTHROPIC_API_KEY) {
    const analysis = await analyzePending({ limit: ANALYSIS_LIMIT });
    if (analysis.analyzed > 0) parts.push(`${analysis.analyzed} analysés par l'IA.`);
    if (analysis.failed > 0) parts.push(`${analysis.failed} analyses en échec.`);
  } else {
    parts.push("Analyse IA inactive (clé API manquante).");
  }
  if (failed.length > 0) parts.push(`Échec de collecte : ${failed.map((s) => s.source).join(", ")}.`);

  revalidatePath("/", "layout");
  return { message: parts.join(" "), error: failed.length > 0 };
}
