import { cookies } from "next/headers";
import { cache } from "react";
import { companyMarksFrom, type CompanyMark } from "@/brand/company-marks-from";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { COOKIE_ENTREPRISE, lireEntreprise } from "./choix";

// Choix d'entreprise de cet appareil, côté serveur : le seul endroit où le cookie se lit (l'action ne fait que le poser ou
// l'effacer). Tout est mis en cache pour la requête : la mise en page, la page et les décomptes partagent une seule lecture.

/** Entreprise du choix : son sceau (lettres avec voisines, matière), son nom court (celui de la fiche, lu par nomCourt) et ses codes CFC. */
export type EntrepriseChoix = CompanyMark & { cfcCodes: string[]; short_name: string | null };

/** Entreprises lues et réussite de la lecture : un échec ne doit pas passer pour « aucune entreprise active » (cookie gardé). */
/** Toutes les entreprises lues, inactives comprises (une page qui nomme une entreprise désactivée), sans relire la base. */
export type EntrepriseLue = { id: string; name: string; short_name: string | null; is_active: boolean };

const lireEntreprises = cache(async (): Promise<{ actives: EntrepriseChoix[]; toutes: EntrepriseLue[]; lu: boolean }> => {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("companies").select("id, name, short_name, mark_letters, cfc_codes, is_active").order("name");
  if (error || !data) {
    console.error("Choix d'entreprise : lecture des entreprises impossible", error?.message);
    return { actives: [], toutes: [], lu: false };
  }
  // Les inactives comptent comme voisines pour les lettres du sceau (« FSC », « FSP »), comme partout ailleurs.
  const marks = companyMarksFrom(data);
  const actives = data.filter((c) => c.is_active).map((c) => ({ ...marks.get(c.id)!, cfcCodes: c.cfc_codes, short_name: c.short_name }));
  return { actives, toutes: data.map((c) => ({ id: c.id, name: c.name, short_name: c.short_name, is_active: c.is_active })), lu: true };
});

/**
 * Entreprises actives et réussite de la lecture (même lecture que getEntreprisesActives) : un écran qui doit distinguer « aucune
 * entreprise » d'une lecture manquée (Aujourd'hui) lit ceci.
 */
export const getLectureEntreprises: () => Promise<{ actives: EntrepriseChoix[]; toutes: EntrepriseLue[]; lu: boolean }> = cache(async () => lireEntreprises());

/** Entreprises actives, par nom, avec leur sceau (voisines comprises les inactives, comme partout) ; une lecture par requête. */
export const getEntreprisesActives: () => Promise<EntrepriseChoix[]> = cache(async () => (await lireEntreprises()).actives);

/** Identifiant brut du cookie (UUID_RE seulement, en minuscules), sans lecture de la base ; null sinon. Pour lancer
 *  day_counts sans attendre la lecture des entreprises. */
export const getEntrepriseAppareil: () => Promise<string | null> = cache(async () => {
  const value = (await cookies()).get(COOKIE_ENTREPRISE)?.value;
  return value && UUID_RE.test(value) ? value.toLowerCase() : null;
});

/** Choix de l'appareil, validé : l'entreprise active du cookie, sinon null (« Toutes les entreprises ») ; null aussi quand
 *  moins de 2 entreprises sont actives (rien à choisir, aucun sélecteur pour en sortir). */
export const getChoix: () => Promise<EntrepriseChoix | null> = cache(async () => {
  const [actives, brut] = await Promise.all([getEntreprisesActives(), getEntrepriseAppareil()]);
  if (actives.length < 2) return null;
  const id = lireEntreprise(brut ?? undefined, actives);
  return actives.find((c) => c.id.toLowerCase() === id) ?? null;
});

/** Cookie présent, au format UUID, mais qui ne désigne pas une entreprise active (périmé) : le fournisseur l'efface une fois. */
export const getCookiePerime: () => Promise<boolean> = cache(async () => {
  const [{ actives, lu }, brut] = await Promise.all([lireEntreprises(), getEntrepriseAppareil()]);
  // Lecture manquée : on n'efface pas un choix qui est peut-être encore juste.
  if (!brut || !lu) return false;
  return lireEntreprise(brut, actives) === null;
});
