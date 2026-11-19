"use client";

import { RotateCw, TriangleAlert } from "lucide-react";
import { useEffect } from "react";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { digestBaseOccupee, TEXTE_BASE_OCCUPEE } from "@/lib/supabase/base-occupee";

/**
 * Écran plein écran (tour guidé, lettre) qui n'a pas pu s'afficher : en français, dans le style v4. « Réessayer » relit la
 * page ; « Revenir à Aujourd'hui » sort du plein écran. Rien de ce qui a été décidé avant n'est perdu (règle des messages :
 * chaque décision est déjà écrite en base).
 */
export default function PleinEcranErreur({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  // Erreur du serveur : seule sa référence arrive ici (le message reste dans les journaux du serveur).
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;
  // Une lecture refusée par la file commune de la base (référence « YZ503-… ») : la base est occupée, pas la connexion.
  const occupee = digestBaseOccupee(digest);

  return (
    <div className="flex flex-1 flex-col justify-center px-4 py-10">
      <Carte as="div" className="px-6 pt-7 pb-6 text-center">
        <span aria-hidden className="mx-auto mb-3 grid size-15 place-items-center rounded-full bg-carte-2 text-encre-2">
          <TriangleAlert className="size-[26px] stroke-2" />
        </span>
        <h1 className="text-titre-panneau font-bold">Cet écran n&apos;a pas pu s&apos;afficher</h1>
        <p className="mx-auto mt-2 max-w-[34ch] text-courant text-encre-2">
          {occupee ? TEXTE_BASE_OCCUPEE : "Vérifiez votre connexion, puis réessayez."} Ce que vous avez déjà décidé est enregistré.
        </p>
        {digest && <p className="mt-2 text-second text-encre-2">Référence : {digest}</p>}
        <div className="mx-auto mt-5 flex max-w-[360px] flex-col gap-2.5">
          <Bouton large icone={RotateCw} onClick={() => retry()}>
            Réessayer
          </Bouton>
          <BoutonLien href="/" large variante="secondaire">
            Revenir à Aujourd&apos;hui
          </BoutonLien>
        </div>
      </Carte>
    </div>
  );
}
