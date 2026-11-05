"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth";
import { AFFICHAGES, COOKIE_AFFICHAGE, COOKIE_SOLEIL, type Affichage } from "./affichage";

// Réglage de cet appareil : 400 jours (plafond des navigateurs), jamais lu par le script de la page.
const OPTIONS = {
  path: "/",
  maxAge: 34_560_000,
  sameSite: "lax",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
} as const;

/**
 * Thème de la coque sur cet appareil ; « Comme l'appareil » efface le cookie. refresh() rend la mise en page avec le cookie
 * (et la couleur de la barre d'état) : aucun chemin à revalider, rien n'a changé en base.
 */
export async function choisirAffichage(valeur: Affichage): Promise<{ error?: string }> {
  await requireUser();
  if (!(AFFICHAGES as readonly unknown[]).includes(valeur)) return { error: "Réglage inconnu." };
  const jar = await cookies();
  if (valeur === "appareil") jar.delete(COOKIE_AFFICHAGE);
  else jar.set(COOKIE_AFFICHAGE, valeur, OPTIONS);
  refresh();
  return {};
}

/** Soleil sur cet appareil ; l'éteindre efface le cookie. */
export async function choisirSoleil(allume: boolean): Promise<{ error?: string }> {
  await requireUser();
  if (typeof allume !== "boolean") return { error: "Réglage inconnu." };
  const jar = await cookies();
  if (allume) jar.set(COOKIE_SOLEIL, "1", OPTIONS);
  else jar.delete(COOKIE_SOLEIL);
  refresh();
  return {};
}
