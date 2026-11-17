import { lienDuDevis } from "./lien-du-devis";
// Limites des devis sur plans, communes au navigateur (contrôle avant l'envoi) et au serveur.

export const MAX_PLANS = 20;
export const MAX_PLAN_BYTES = 50 * 1024 * 1024;
export const MAX_PLANS_BYTES = 100 * 1024 * 1024;
export const PLAN_EXTENSIONS = ["pdf", "jpg", "jpeg", "png", "webp"] as const;
// Plan publié par le SITN (Neuchâtel), récupéré par le serveur : nom fixe, pour citer « © SITN » dans la liste des plans du devis.
export const SITN_PLAN_NAME = "plan-publie-sitn.pdf";
// Devis pour plusieurs entreprises à la fois : chacune reçoit sa copie des plans, copiée pendant la requête.
export const MAX_QUOTE_COMPANIES = 10;

// Logo des devis : PNG ou JPEG (les seuls formats d'image du PDF), 2 Mo au plus (limite du dépôt « logos »).
export const LOGO_BUCKET = "logos";
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;

// Une lecture « en cours » depuis plus longtemps a été interrompue (la tâche de fond s'arrête à 15 minutes).
export const QUOTE_STALE_MS = 20 * 60_000;

/** Dossier des plans d'un devis dans le stockage : plans/<entreprise>/<uuid>. */
export function planFolder(companyId: string, unique: string) {
  return `plans/${companyId}/${unique}`;
}

/** Après « Partir des plans » : la nouvelle page du devis (le premier s'il y en a plusieurs), jamais l'ancien écran. */
export function pageApresCreation(quoteIds: readonly string[]): string {
  return lienDuDevis(quoteIds[0]);
}
