"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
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
      <div className="space-y-4">
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
        <Link href="/login" className="block text-center text-sm font-medium text-accent hover:underline">
          Aller à la connexion
        </Link>
      </div>
    );
  }
  return <p className="text-center text-sm text-muted">Connexion en cours…</p>;
}
