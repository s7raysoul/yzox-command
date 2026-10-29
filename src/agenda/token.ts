import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Jeton secret du lien d'abonnement (.ics) : table app_settings, lue et écrite seulement avec le client admin.

type Admin = SupabaseClient<Database>;

function newToken() {
  return randomBytes(32).toString("base64url");
}

/** Jeton actuel, ou null s'il n'a jamais été créé (le flux .ics ne le crée pas). */
export async function readCalendarToken(admin: Admin) {
  const { data, error } = await admin.from("app_settings").select("calendar_token").eq("id", true).maybeSingle();
  if (error) throw new Error(`Lecture des réglages impossible : ${error.message}`);
  return data?.calendar_token ?? null;
}

/** Jeton actuel, créé à la première demande (page Agenda). */
export async function getCalendarToken(admin: Admin) {
  const current = await readCalendarToken(admin);
  if (current) return current;
  // La ligne unique existe déjà (migration) ; on la recrée seulement si elle a été supprimée.
  const { error } = await admin.from("app_settings").upsert({ id: true }, { onConflict: "id", ignoreDuplicates: true });
  if (error) throw new Error(`Création des réglages impossible : ${error.message}`);
  // « is null » : si deux pages s'ouvrent en même temps, le premier jeton écrit est gardé.
  await admin.from("app_settings").update({ calendar_token: newToken() }).eq("id", true).is("calendar_token", null);
  const token = await readCalendarToken(admin);
  if (!token) throw new Error("Création du lien d'abonnement impossible.");
  return token;
}

/** Nouveau jeton : l'ancien lien cesse aussitôt de fonctionner. */
export async function regenerateCalendarToken(admin: Admin) {
  const token = newToken();
  const { error } = await admin.from("app_settings").upsert({ id: true, calendar_token: token }, { onConflict: "id" });
  if (error) throw new Error(`Enregistrement du lien impossible : ${error.message}`);
  return token;
}

/** Comparaison en temps constant (empreintes SHA-256 de même longueur) ; faux si l'un des deux est vide. */
export function tokenMatches(given: string | null | undefined, stored: string | null | undefined) {
  if (!given || !stored) return false;
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(stored).digest();
  return timingSafeEqual(a, b);
}
