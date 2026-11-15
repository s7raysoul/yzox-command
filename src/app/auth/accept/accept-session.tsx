"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BoutonLien } from "@/kit/bouton";
import { createClient } from "@/lib/supabase/client";
import { MessageConnexion } from "../../message-connexion";

const EXPIRED = "Ce lien n'est plus valable (déjà utilisé ou expiré). Demandez une nouvelle invitation à un administrateur.";

/**
 * Ouvre la session reçue dans le fragment (#access_token=…&refresh_token=…), puis envoie choisir le mot de passe.
 * Le fragment est retiré AVANT de créer le client Supabase : réglé en PKCE, il le lirait lui-même et le rejetterait.
 */
export function AcceptSession() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  // Une seule lecture du fragment, même quand React rejoue l'effet (mode strict en développement).
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    async function accept() {
      const params = new URLSearchParams(window.location.hash.slice(1));
      window.history.replaceState(window.history.state, "", window.location.pathname);
      const accessToken = params.get("access_token");
      const refreshToken = params.get("refresh_token");
      if (params.has("error") || params.has("error_description") || !accessToken || !refreshToken) {
        setError(EXPIRED);
        return;
      }
      const { error: sessionError } = await createClient().auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
      if (sessionError) setError(EXPIRED);
      else router.replace("/mot-de-passe");
    }
    void accept();
  }, [router]);

  if (error) {
    return (
      <div className="space-y-5">
        <MessageConnexion>{error}</MessageConnexion>
        <BoutonLien href="/login" large>
          Aller à la connexion
        </BoutonLien>
      </div>
    );
  }
  return (
    <p role="status" className="flex items-center gap-2 text-courant text-encre-2">
      <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden />
      Connexion en cours…
    </p>
  );
}
