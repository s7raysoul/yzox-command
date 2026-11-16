"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMessage } from "@/kit/message";
import type { CarteLue } from "@/app/(app)/_carte/lecture";
import { PanneauCarte } from "@/app/(app)/_carte/panneau-carte";

/** « Modifier » les coordonnées de la carte : le même panneau qu'au premier « Garder » (enregistrerCarteEntreprise). */
export function ModifierCarte({ carte }: { carte: CarteLue }) {
  const router = useRouter();
  const montrer = useMessage();
  const [ouvert, setOuvert] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOuvert(true)} className="flex min-h-12 items-center px-[18px] text-courant font-bold text-action-texte hover:underline">
        Modifier
      </button>
      <PanneauCarte
        carte={ouvert ? carte : null}
        intro="Les coordonnées qui signent les lettres et les offres. Ceux qui les reçoivent ne voient jamais le nom de l'application."
        onFermer={() => setOuvert(false)}
        onEnregistree={(r) => {
          setOuvert(false);
          montrer(r.message ?? "Carte enregistrée.");
          router.refresh();
        }}
      />
    </>
  );
}
