import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/lib/database.types";

// Client navigateur : utilisé seulement pour déposer les fichiers dans le stockage, avec la session de l'utilisateur.
export function createClient() {
  return createBrowserClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
}
