import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { lireTitre } from "./titre";

// Le titre d'une bulle de la carte : par la session, rien pour un chantier invisible, aucune lecture d'un identifiant forgé.

function session(reponse: { data: unknown; error: { message: string } | null }) {
  const lus: string[] = [];
  const chaine = {
    select: () => chaine,
    eq: (_col: string, valeur: string) => {
      lus.push(valeur);
      return chaine;
    },
    maybeSingle: () => Promise.resolve(reponse),
  };
  return { client: { from: () => chaine } as unknown as Pick<SupabaseClient<Database>, "from">, lus };
}

const ID = "00000000-0000-4000-8000-0000000000a1";

test("un identifiant forgé ne fait aucune lecture ; un chantier invisible (règle d'accès) ou une erreur rendent null", async () => {
  const forge = session({ data: { title: "x" }, error: null });
  assert.equal(await lireTitre(forge.client, "1 or 1=1"), null);
  assert.equal(await lireTitre(forge.client, 42), null);
  assert.equal(forge.lus.length, 0);
  // Hors de l'équipe, la base ne rend aucune ligne (is_team_member) : rien.
  assert.equal(await lireTitre(session({ data: null, error: null }).client, ID), null);
  assert.equal(await lireTitre(session({ data: null, error: { message: "refusé" } }).client, ID), null);
  const vu = session({ data: { title: "Deux villas à Bex", description: null, nature: null, commune: "Bex", project_analyses: null }, error: null });
  assert.equal(typeof (await lireTitre(vu.client, ID)), "string");
  assert.deepEqual(vu.lus, [ID]);
});

test("l'action passe par la session, jamais par la clé de service", () => {
  const action = readFileSync(fileURLToPath(new URL("./actions.ts", import.meta.url)), "utf8");
  assert.match(action, /const \{ supabase \} = await requireUser\(\);\s*return lireTitre\(supabase, id\);/);
  assert.doesNotMatch(action + readFileSync(fileURLToPath(new URL("./titre.ts", import.meta.url)), "utf8"), /createAdminClient|service_role|SERVICE_ROLE/);
});
