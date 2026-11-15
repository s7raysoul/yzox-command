"use client";

import { Check, RotateCw, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bouton } from "@/kit/bouton";
import { useMessage } from "@/kit/message";
import { TEXTE_NON_CONFIRME } from "@/offers/texte-envoi";
import { confirmerOffreEnvoyee, renvoyerOffreNonConfirmee } from "./actions";

// Une offre réservée pour l'envoi dont l'e-mail n'a jamais été confirmé (fonction coupée pendant l'échange avec le serveur
// d'envoi) : on le dit, et on propose les deux gestes qui tranchent. Vu sur la page du chantier et sur l'écran de l'offre.
export function EnvoiNonConfirme({ draftId, nom }: { draftId: string; nom: string }) {
  const router = useRouter();
  const montrer = useMessage();
  const [enCours, setEnCours] = useState<"renvoyer" | "confirmer" | null>(null);
  async function faire(geste: "renvoyer" | "confirmer") {
    setEnCours(geste);
    const r: { error?: string; message?: string } | null = await (geste === "renvoyer" ? renvoyerOffreNonConfirmee(draftId) : confirmerOffreEnvoyee(draftId)).catch(() => ({
      error: "La réponse n'est pas arrivée : rechargez la page avant de réessayer.",
    }));
    setEnCours(null);
    montrer(r?.error ? `${nom} : ${r.error}` : `${nom} : ${r?.message ?? "c'est noté"}`);
    router.refresh();
  }
  return (
    <div className="flex flex-col gap-2 rounded-tuile bg-presse-fond px-3 py-3">
      <p className="flex items-start gap-2 text-second font-bold text-presse">
        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 stroke-2" />
        {TEXTE_NON_CONFIRME}
      </p>
      <div className="flex flex-wrap gap-2">
        <Bouton variante="secondaire" taille="compacte" icone={Check} enCours={enCours === "confirmer"} disabled={enCours !== null} onClick={() => void faire("confirmer")}>
          Oui, il est parti
        </Bouton>
        <Bouton variante="discret" taille="compacte" icone={RotateCw} enCours={enCours === "renvoyer"} disabled={enCours !== null} onClick={() => void faire("renvoyer")}>
          Renvoyer
        </Bouton>
      </div>
    </div>
  );
}
