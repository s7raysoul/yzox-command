import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Clé secrète : contourne la RLS. Réservé aux collecteurs, jamais côté navigateur.
export function createAdminClient() {
  return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false },
  });
}
