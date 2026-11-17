"use client";

import { Check, LoaderCircle, RotateCw, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Bouton } from "@/kit/bouton";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { DELAI_CONFIRMATION_MS, TEXTE_EN_COURS, TEXTE_NON_CONFIRME, texteRenvoi } from "@/offers/texte-envoi";
import { confirmerOffreEnvoyee, renvoyerOffreNonConfirmee } from "@/app/(app)/_lettres/lettre-actions";

// Une offre réservée pour l'envoi dont l'e-mail n'est pas confirmé. Les cinq premières minutes : « Envoi en cours… », sans
// geste (un envoi se déroule peut-être sur un autre écran). Ensuite (fonction coupée pendant l'échange avec le serveur
// d'envoi) : on le dit, et on propose les deux gestes qui tranchent ; « Renvoyer » demande une confirmation qui dit le risque.
// Le serveur refuse lui aussi ces gestes avant cinq minutes. Vu sur la page du chantier et sur l'écran de l'offre.
export function EnvoiNonConfirme({
  draftId,
  nom,
  etat,
  destinataire,
  reserveLe,
}: {
  draftId: string;
  nom: string;
  etat: "en_cours" | "non_confirme";
  destinataire: string | null;
  /** Date de la réservation : la page se relit d'elle-même à la fin des cinq minutes (« Envoi en cours… » ne reste pas figé). */
  reserveLe: string | null;
}) {
  const router = useRouter();
  useEffect(() => {
    if (etat !== "en_cours" || !reserveLe) return;
    const reste = Math.max(0, DELAI_CONFIRMATION_MS - (Date.now() - Date.parse(reserveLe)));
    const minuteur = setTimeout(() => router.refresh(), reste + 2_000);
    return () => clearTimeout(minuteur);
  }, [etat, reserveLe, router]);
  const montrer = useMessage();
  const [enCours, setEnCours] = useState<"renvoyer" | "confirmer" | null>(null);
  const [confirmerRenvoi, setConfirmerRenvoi] = useState(false);
  async function faire(geste: "renvoyer" | "confirmer") {
    setEnCours(geste);
    const r: { error?: string; message?: string } | null = await (geste === "renvoyer" ? renvoyerOffreNonConfirmee(draftId) : confirmerOffreEnvoyee(draftId)).catch(() => ({
      error: "La réponse n'est pas arrivée : rechargez la page avant de réessayer.",
    }));
    setEnCours(null);
    setConfirmerRenvoi(false);
    montrer(r?.error ? `${nom} : ${r.error}` : `${nom} : ${r?.message ?? "c'est noté"}`);
    router.refresh();
  }
  if (etat === "en_cours") {
    return (
      <p className="flex items-start gap-2 rounded-tuile bg-carte-2 px-3 py-3 text-second font-bold text-encre-2">
        <LoaderCircle aria-hidden className="mt-0.5 size-4 shrink-0 stroke-2" />
        <span>
          {TEXTE_EN_COURS}
          <span className="block font-semibold">Si rien ne change, rechargez la page dans quelques minutes.</span>
        </span>
      </p>
    );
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
        <Bouton variante="discret" taille="compacte" icone={RotateCw} disabled={enCours !== null} onClick={() => setConfirmerRenvoi(true)}>
          Renvoyer
        </Bouton>
      </div>
      <Panneau ouvert={confirmerRenvoi} onFermer={() => setConfirmerRenvoi(false)} verrouille={enCours === "renvoyer"} titre="Renvoyer l'offre ?" intro={texteRenvoi(destinataire)}>
        <Bouton large variante="secondaire" icone={RotateCw} enCours={enCours === "renvoyer"} onClick={() => void faire("renvoyer")}>
          Renvoyer quand même
        </Bouton>
        <Bouton large variante="discret" className="mt-2" disabled={enCours === "renvoyer"} onClick={() => setConfirmerRenvoi(false)}>
          Non, vérifier d&apos;abord ma boîte
        </Bouton>
      </Panneau>
    </div>
  );
}
