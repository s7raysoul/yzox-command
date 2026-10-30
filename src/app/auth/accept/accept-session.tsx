"use client";

import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ButtonLink } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { createClient } from "@/lib/supabase/client";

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
        <FormMessage>{error}</FormMessage>
        <ButtonLink href="/login" variant="primary" className="w-full">
          Aller à la connexion
        </ButtonLink>
      </div>
    );
  }
  return (
    <p role="status" className="flex items-center gap-2 text-body text-muted">
      <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden />
      Connexion en cours…
    </p>
  );
}
