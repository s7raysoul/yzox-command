"use client";

import { Lock, Send, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { Bouton } from "@/kit/bouton";
import { Champ } from "@/kit/champ";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { NAME_MAX, ROLES } from "@/team/rules";
import { Avis } from "@/app/(app)/_outils/avis";
import { marquer, retourDe, type Marque } from "@/app/(app)/_outils/ouverture";
import { Choix } from "@/app/(app)/_outils/champs";
import { inviteMember, type TeamState } from "./actions";

/**
 * « Inviter une personne » (administrateurs) : un panneau avec l'e-mail, le nom et le rôle (inviteMember, telle quelle). La
 * saisie reste en place si l'envoi échoue (l'action rend les valeurs) ; envoyée, le panneau se ferme et le message le dit.
 */
export function InviteForm() {
  const [ouvert, setOuvert] = useState(false);
  const [cle, setCle] = useState(0);
  const router = useRouter();
  const montrer = useMessage();
  // Le retour est marqué de l'ouverture du panneau (cle) : à la réouverture, ni l'erreur ni la saisie d'avant ne reviennent.
  const [etatMarque, formAction, pending] = useActionState<Marque<NonNullable<TeamState>> | null, FormData>(async (prev, formData) => {
    const rendu = await inviteMember(prev, formData);
    if (!rendu?.error) {
      setOuvert(false);
      if (rendu?.message) montrer(rendu.message);
      router.refresh();
    }
    return marquer(rendu, cle);
  }, null);
  const state = retourDe(etatMarque, cle);

  return (
    <>
      <Bouton
        icone={UserPlus}
        large
        className="sm:w-auto"
        onClick={() => {
          setCle((k) => k + 1);
          setOuvert(true);
        }}
      >
        Inviter une personne
      </Bouton>
      <Panneau ouvert={ouvert} onFermer={() => setOuvert(false)} verrouille={pending} titre="Inviter une personne" intro="Elle reçoit un e-mail avec un lien pour choisir son mot de passe.">
        <form key={cle} action={formAction} className="space-y-4">
          <Champ label="E-mail" name="email" type="email" inputMode="email" required autoComplete="off" defaultValue={state?.error ? state.values?.email : undefined} data-autofocus />
          <Champ label="Nom" name="full_name" required maxLength={NAME_MAX} autoComplete="off" placeholder="Prénom Nom" defaultValue={state?.error ? state.values?.name : undefined} />
          <Choix label="Rôle" name="role" defaultValue={(state?.error && state.values?.role) || "membre"} aide="Membre suffit pour le travail de tous les jours.">
            <option value="membre">{ROLES.membre}</option>
            <option value="admin">{ROLES.admin}</option>
          </Choix>
          {state?.error && !pending && <Avis ton="erreur">{state.error}</Avis>}
          <Bouton type="submit" large icone={Send} enCours={pending}>
            {pending ? "Envoi…" : "Envoyer l'invitation"}
          </Bouton>
          <p className="px-1 text-second text-encre-2">Lien expiré ? Invitez à nouveau la même adresse.</p>
        </form>
      </Panneau>
    </>
  );
}

/** En tête de l'équipe : « Inviter une personne » pour un administrateur, la phrase qui dit pourquoi pour un membre. */
export function InviterOuPhrase({ peutGerer }: { peutGerer: boolean }) {
  if (peutGerer) return <InviteForm />;
  return (
    <p className="flex items-start gap-2 px-1 text-second font-semibold text-encre-2">
      <Lock aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
      Seul un administrateur invite une personne, change un rôle ou retire un compte.
    </p>
  );
}
