"use client";

import { Check, ClipboardCopy, MessageSquareText } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useState } from "react";
import { Bouton, boutonClass } from "@/kit/bouton";
import { ZoneTexte } from "@/kit/champ";
import { useMessage } from "@/kit/message";
import { Avis } from "@/app/(app)/_outils/avis";
import { collerReponseAssistant } from "@/app/(app)/(coque)/architectes/actions";

type Etat = { error?: string; message?: string } | null;

/**
 * « Demander à ChatGPT » / « Demander à Claude » (v4.13) : la question, préparée par l'application à partir des seuls champs
 * de la fiche, s'ouvre dans l'assistant du patron (son abonnement, son navigateur ; l'application n'envoie rien à ces
 * services). « Copier la question » en secours (le préremplissage n'est pas garanti). Puis « Coller la réponse » : gardée sur
 * la fiche, ses coordonnées proposées « à vérifier ».
 */
export function DemanderAssistant({ architectId, question, lienChatGPT, lienClaude }: { architectId: string; question: string; lienChatGPT: string; lienClaude: string }) {
  const router = useRouter();
  const montrer = useMessage();
  const [copiee, setCopiee] = useState(false);
  const [cle, setCle] = useState(0);
  const [state, formAction, pending] = useActionState<Etat, FormData>(async (prev, formData) => {
    const rendu = await collerReponseAssistant(architectId, prev, formData);
    if (!rendu?.error) {
      if (rendu?.message) montrer(rendu.message);
      setCle((k) => k + 1);
      router.refresh();
    }
    return rendu;
  }, null);

  const copier = async () => {
    try {
      await navigator.clipboard.writeText(question);
      setCopiee(true);
      montrer("Question copiée : collez-la dans votre assistant.");
      setTimeout(() => setCopiee(false), 2500);
    } catch {
      montrer("La copie n'a pas marché : sélectionnez la question à la main.");
    }
  };

  const lien = boutonClass({ variante: "secondaire", taille: "compacte" });
  return (
    <div className="space-y-3 border-t border-filet px-[18px] pt-3 pb-3">
      <p className="text-second text-encre-2">
        Demander à votre assistant : la question s&apos;ouvre déjà écrite (nom, adresse, canton, n° IDE, site). Rien n&apos;est envoyé par l&apos;application.
      </p>
      <div className="flex flex-wrap gap-2">
        <a href={lienChatGPT} target="_blank" rel="noopener noreferrer" className={lien}>
          <MessageSquareText aria-hidden />
          Demander à ChatGPT
        </a>
        <a href={lienClaude} target="_blank" rel="noopener noreferrer" className={lien}>
          <MessageSquareText aria-hidden />
          Demander à Claude
        </a>
        <Bouton variante="secondaire" taille="compacte" icone={copiee ? Check : ClipboardCopy} onClick={copier}>
          Copier la question
        </Bouton>
      </div>
      <form
        key={cle}
        action={formAction}
        onSubmit={(e) => {
          e.preventDefault();
          const formData = new FormData(e.currentTarget);
          startTransition(() => formAction(formData));
        }}
        className="space-y-2.5"
      >
        <ZoneTexte
          label="Coller la réponse"
          name="reponse"
          rows={3}
          maxLength={20000}
          placeholder="Collez ici ce que votre assistant a répondu"
          aide="Gardée sur la fiche pour l'équipe ; ses e-mails, téléphones et sites sont proposés « à vérifier », jamais écrits seuls."
        />
        {state?.error && !pending && <Avis ton="erreur">{state.error}</Avis>}
        <Bouton type="submit" variante="secondaire" taille="compacte" enCours={pending}>
          {pending ? "Enregistrement…" : "Enregistrer la réponse"}
        </Bouton>
      </form>
    </div>
  );
}
