import type { EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Liens d'e-mail acceptés : invitation, lien de connexion, réinitialisation, confirmation.
const OTP_TYPES: EmailOtpType[] = ["invite", "magiclink", "recovery", "email", "signup"];

const LINK_ERROR = "/login?erreur=lien";

// Arrivée depuis un lien d'e-mail de Supabase : ouvre la session (cookies) puis envoie choisir le mot de passe.
// Chemin public (proxy) : le jeton du lien fait office d'accès. Pas de paramètre de retour : aucune redirection ouverte.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  const code = params.get("code");

  if (params.has("error") || params.has("error_code")) redirect(LINK_ERROR);

  if (tokenHash && type) {
    if (!OTP_TYPES.includes(type)) redirect(LINK_ERROR);
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type: type as EmailOtpType, token_hash: tokenHash });
    redirect(error ? LINK_ERROR : "/mot-de-passe");
  }

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    redirect(error ? LINK_ERROR : "/mot-de-passe");
  }

  // Lien par défaut de Supabase : la session arrive dans le fragment (#access_token=…), que le serveur ne voit pas.
  // Le navigateur garde le fragment à la redirection, et /auth/accept l'ouvre.
  redirect("/auth/accept");
}
