"use client";

import { Sparkles } from "lucide-react";
import { useState } from "react";
import { Bouton } from "@/kit/bouton";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { ceQuiSeraPerdu } from "@/offers/refaire";
import { refaireAvecLIA } from "@/app/(app)/_lettres/refaire-actions";
import { useJob } from "@/app/(app)/(coque)/use-job";

// « Refaire avec l'IA » (lot 8, point 4), ouvert depuis le menu ⋯ de la lettre ou de l'offre : une confirmation qui dit ce qui sera
// perdu (les corrections faites à la main ; un destinataire corrigé à la main est gardé), puis la rédaction en arrière-plan. Le
// bouton reste verrouillé pendant la rédaction : jamais deux fois d'affilée (le serveur le refuse aussi). Rien ne part.

export function PanneauRefaire({
  ouvert,
  onFermer,
  projectId,
  companyId,
  kind,
}: {
  ouvert: boolean;
  onFermer: () => void;
  projectId: string;
  companyId: string;
  /** « offre » ou « prise_de_contact » : le mot juste dans la confirmation. */
  kind: string;
}) {
  const montrer = useMessage();
  const quoi = kind === "offre" ? "l'offre" : "la lettre";
  const [lancee, setLancee] = useState(false);
  const { run, running, error } = useJob(() => {
    setLancee(false);
    montrer(kind === "offre" ? "Nouvelle version de l'offre prête : relisez-la." : "Nouvelle version de la lettre prête : relisez-la.", { duree: 8000 });
  });
  const occupe = running || lancee;
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} verrouille={false} titre={`Refaire ${quoi} avec l'IA ?`} intro={ceQuiSeraPerdu(kind)}>
      <div className="flex flex-col gap-2" data-refaire>
        {occupe && (
          <p role="status" className="rounded-tuile bg-carte-2 px-4 py-3 text-courant font-semibold">
            La nouvelle version s&apos;écrit : environ une minute. Vous pouvez quitter cet écran.
          </p>
        )}
        {error && !running && (
          <p role="alert" className="rounded-tuile bg-erreur-douce px-4 py-3 text-courant font-semibold text-erreur">
            {error}
          </p>
        )}
        <Bouton
          large
          icone={Sparkles}
          enCours={occupe}
          onClick={() => {
            if (occupe) return;
            setLancee(true);
            void run(() => refaireAvecLIA(projectId, companyId)).finally(() => setLancee(false));
          }}
        >
          {occupe ? "Rédaction par l'IA…" : "Refaire avec l'IA"}
        </Bouton>
        <Bouton large variante="secondaire" onClick={onFermer}>
          {occupe ? "Fermer" : `Garder ${quoi}`}
        </Bouton>
      </div>
    </Panneau>
  );
}
