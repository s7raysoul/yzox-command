"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMessage } from "@/kit/message";
import type { CarteLue } from "@/app/(app)/_carte/lecture";
import { PanneauCarte } from "@/app/(app)/_carte/panneau-carte";
import { texteCarteEnregistree } from "@/app/(app)/_carte/textes";
import { phraseAttenteDeLaCarte } from "@/lettres/textes-attente";
import { texteManquesCarte } from "@/companies/carte";
import { deNom } from "@/lettres/mots";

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
        poste
        intro="Les coordonnées qui signent les lettres et les offres. Ceux qui les reçoivent ne voient jamais le nom de l'application."
        onFermer={() => setOuvert(false)}
        onEnregistree={(r) => {
          setOuvert(false);
          // Les lettres plus anciennes que la carte ne touche pas (étape 10, N1), en une phrase.
          const attente = phraseAttenteDeLaCarte(carte.enAttente);
          montrer([texteCarteEnregistree(deNom(carte.court), texteManquesCarte(r.manquesRestants), r.valeurs, carte.signature), attente].filter(Boolean).join(" "), attente ? { duree: 8000 } : undefined);
          router.refresh();
        }}
      />
    </>
  );
}
