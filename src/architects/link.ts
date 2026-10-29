import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { architectNameKey, splitArchitect } from "./normalize";

type Admin = SupabaseClient<Database>;

const PAGE = 500;
const CHUNK = 200;

/**
 * Relie les projets à leur fiche architecte (créée au besoin), à partir du champ `architect` des avis.
 * Clé de service obligatoire : les utilisateurs ne peuvent pas écrire dans `projects`.
 * Sans danger en parallèle (plusieurs collectes) : création sans doublon et mises à jour idempotentes.
 */
export async function linkProjectArchitects(admin: Admin) {
  let linked = 0;
  let created = 0;
  let lastId: string | null = null;

  for (;;) {
    // Parcours par identifiant croissant : les projets reliés sortent du filtre sans décaler les pages suivantes.
    let query = admin
      .from("projects")
      .select("id, architect, architect_contact")
      .is("architect_id", null)
      .not("architect", "is", null)
      .neq("architect", "")
      .order("id")
      .limit(PAGE);
    if (lastId) query = query.gt("id", lastId);
    const { data: rows, error } = await query;
    if (error) throw new Error(error.message);
    if (!rows || rows.length === 0) break;
    lastId = rows[rows.length - 1].id;

    const byKey = new Map<string, { name: string; address: string | null; projectIds: string[] }>();
    for (const row of rows) {
      const split = splitArchitect(row.architect, row.architect_contact);
      const key = split ? architectNameKey(split.name) : null;
      if (!split || !key) continue;
      const entry = byKey.get(key) ?? { name: split.name, address: split.address, projectIds: [] };
      entry.projectIds.push(row.id);
      byKey.set(key, entry);
    }

    const keys = [...byKey.keys()];
    const ids = await architectIds(admin, keys);
    const missing = keys.filter((k) => !ids.has(k));
    if (missing.length > 0) {
      // L'adresse n'est reprise qu'à la création : une fiche corrigée à la main n'est pas écrasée.
      const { data: inserted, error: insertError } = await admin
        .from("architects")
        .upsert(
          missing.map((k) => ({ name_key: k, name: byKey.get(k)!.name, address: byKey.get(k)!.address })),
          { onConflict: "name_key", ignoreDuplicates: true },
        )
        .select("id, name_key");
      if (insertError) throw new Error(insertError.message);
      created += inserted?.length ?? 0;
      // Fiches créées entre-temps par une autre collecte.
      for (const [key, id] of await architectIds(admin, missing)) ids.set(key, id);
    }

    for (const [key, entry] of byKey) {
      const architectId = ids.get(key);
      if (!architectId) continue;
      for (let i = 0; i < entry.projectIds.length; i += CHUNK) {
        const { data, error: updateError } = await admin
          .from("projects")
          .update({ architect_id: architectId })
          .in("id", entry.projectIds.slice(i, i + CHUNK))
          .is("architect_id", null)
          .select("id");
        if (updateError) throw new Error(updateError.message);
        linked += data?.length ?? 0;
      }
    }
    if (rows.length < PAGE) break;
  }
  return { linked, created };
}

async function architectIds(admin: Admin, keys: string[]) {
  const ids = new Map<string, string>();
  for (let i = 0; i < keys.length; i += CHUNK) {
    const { data, error } = await admin.from("architects").select("id, name_key").in("name_key", keys.slice(i, i + CHUNK));
    if (error) throw new Error(error.message);
    for (const a of data ?? []) ids.set(a.name_key, a.id);
  }
  return ids;
}
