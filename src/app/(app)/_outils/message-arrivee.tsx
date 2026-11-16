"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useMessage } from "@/kit/message";

/**
 * Message de retour montré à l'arrivée sur une page, après une redirection qui le porte dans l'adresse (« /entreprises?reprises=3 »
 * après l'enregistrement d'une fiche) : il s'affiche une fois en bas de l'écran, puis l'adresse perd ses paramètres (un
 * rechargement ne le remontre pas). texte : la phrase déjà écrite par le serveur ; null, rien.
 */
export function MessageArrivee({ texte, duree }: { texte: string | null; duree?: number }) {
  const montrer = useMessage();
  const router = useRouter();
  const chemin = usePathname();
  const montre = useRef(false);
  useEffect(() => {
    if (!texte || montre.current) return;
    montre.current = true;
    montrer(texte, duree ? { duree } : undefined);
    router.replace(chemin, { scroll: false });
  }, [texte, duree, montrer, router, chemin]);
  return null;
}
