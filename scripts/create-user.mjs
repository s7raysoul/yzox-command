// Crée un compte utilisateur (les inscriptions publiques sont fermées).
// Usage : pnpm user:create <email> <mot-de-passe>
// Sans argument, crée le compte de test défini dans .env.local.
import { createClient } from "@supabase/supabase-js";

const email = process.argv[2] ?? process.env.DEV_USER_EMAIL;
const password = process.argv[3] ?? process.env.DEV_USER_PASSWORD;

if (!email || !password) {
  console.error("Usage : pnpm user:create <email> <mot-de-passe>");
  process.exit(1);
}

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
  { auth: { persistSession: false } },
);

const { error } = await supabase.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
});

if (error) {
  console.error(`Échec : ${error.message}`);
  process.exit(1);
}
console.log(`Compte créé : ${email}`);
