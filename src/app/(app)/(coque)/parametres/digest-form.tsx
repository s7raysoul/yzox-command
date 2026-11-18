"use client";

import { Lock } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState } from "react";
import { Bouton } from "@/kit/bouton";
import { ZoneTexte } from "@/kit/champ";
import { RetourAction } from "@/app/(app)/_outils/avis";
import { CaseLigne, Choix } from "@/app/(app)/_outils/champs";
import { saveDigestSettings } from "./actions";

/**
 * Réglages du récapitulatif du matin (lot 7b, allure v4) : la case qui l'envoie, les destinataires, la boîte d'envoi. Mêmes
 * champs et même action qu'avant (saveDigestSettings, réservée aux administrateurs côté serveur). readOnly : un membre voit les
 * réglages sans pouvoir les changer, et une phrase le dit.
 */
export function DigestForm({
  enabled,
  recipients,
  senderId,
  senders,
  readOnly,
}: {
  enabled: boolean;
  recipients: string[];
  senderId: string | null;
  senders: { id: string; name: string }[];
  readOnly: boolean;
}) {
  const [state, formAction, pending] = useActionState(saveDigestSettings, null);

  return (
    <form
      action={formAction}
      // Soumission manuelle : évite que React vide le formulaire quand la validation échoue.
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="space-y-4 px-[18px] pt-1 pb-3"
    >
      <fieldset disabled={readOnly} className="min-w-0 space-y-4">
        <legend className="sr-only">Réglages du récapitulatif</legend>
        <CaseLigne
          name="digest_enabled"
          defaultChecked={enabled}
          label="Envoyer le récapitulatif chaque matin"
          aide="Décochée, l'envoi s'arrête ; les destinataires et la boîte d'envoi restent enregistrés."
        />
        <ZoneTexte
          label="Destinataires"
          name="digest_recipients"
          rows={4}
          defaultValue={recipients.join("\n")}
          placeholder={"prenom.nom@entreprise.ch\ndirection@entreprise.ch"}
          aide="Une adresse par ligne, 20 au plus. Seulement des adresses de l'équipe : chacun voit les adresses des autres."
        />
        <Choix
          label="Boîte d'envoi"
          name="digest_sender_company_id"
          defaultValue={senderId ?? ""}
          aide={
            senders.length === 0 ? (
              <>
                Aucune entreprise n&apos;envoie encore d&apos;e-mails :{" "}
                {/* Une zone de 44 px de haut au moins (contrôle d'ensemble, D16), sans écarter les lignes du texte. */}
                <Link href="/entreprises" className="py-[14px] font-bold text-action-texte underline">
                  réglez l&apos;envoi dans la page d&apos;une entreprise
                </Link>
                .
              </>
            ) : (
              "L'e-mail part de cette boîte, qui en garde une copie. Seules les entreprises dont l'envoi est réglé sont proposées."
            )
          }
        >
          <option value="">Choisir une entreprise</option>
          {senders.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Choix>
      </fieldset>

      {readOnly ? (
        <p className="flex items-start gap-2 px-1 text-second font-semibold text-encre-2">
          <Lock aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
          Seul un administrateur peut changer ces réglages.
        </p>
      ) : (
        <>
          <RetourAction etat={state} enCours={pending} />
          <Bouton type="submit" enCours={pending} large className="sm:w-auto">
            {pending ? "Enregistrement…" : "Enregistrer"}
          </Bouton>
        </>
      )}
    </form>
  );
}
