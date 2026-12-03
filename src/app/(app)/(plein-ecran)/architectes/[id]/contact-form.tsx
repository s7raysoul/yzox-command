"use client";

import { Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useState } from "react";
import { Bouton } from "@/kit/bouton";
import { Champ } from "@/kit/champ";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { Avis } from "@/app/(app)/_outils/avis";
import { updateArchitect } from "@/app/(app)/(coque)/architectes/actions";

type Etat = { error?: string; message?: string } | null;

/**
 * « Modifier » les coordonnées d'un bureau : un panneau avec l'e-mail, le site, le téléphone et l'adresse (updateArchitect, telle quelle :
 * un e-mail saisi complète aussi les lettres sans destinataire). Enregistré : le panneau se ferme et le message le dit.
 */
export function ContactForm({
  architectId,
  nom,
  email,
  website,
  phone,
  address,
}: {
  architectId: string;
  nom: string;
  email: string | null;
  website: string | null;
  phone: string | null;
  address: string | null;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [cle, setCle] = useState(0);
  const router = useRouter();
  const montrer = useMessage();
  const [state, formAction, pending] = useActionState<Etat, FormData>(async (prev, formData) => {
    const rendu = await updateArchitect(architectId, prev, formData);
    // Enregistré : le panneau se ferme, le message le dit en bas de l'écran.
    if (!rendu?.error) {
      setOuvert(false);
      if (rendu?.message) montrer(rendu.message);
      router.refresh();
    }
    return rendu;
  }, null);

  // Rien de connu : le bouton dit qu'on ajoute, pas qu'on corrige.
  const connu = Boolean(email || website || phone);
  return (
    <>
      <Bouton
        variante="secondaire"
        taille="compacte"
        icone={connu ? Pencil : Plus}
        onClick={() => {
          setCle((k) => k + 1);
          setOuvert(true);
        }}
      >
        {connu ? "Modifier" : "Ajouter un contact"}
      </Bouton>
      <Panneau ouvert={ouvert} onFermer={() => setOuvert(false)} verrouille={pending} titre={`Joindre ${nom}`} intro="Ce que vous savez mieux que la recherche sur le web.">
        <form
          key={cle}
          action={formAction}
          // Soumission manuelle : React ne vide pas les champs quand l'enregistrement échoue.
          onSubmit={(e) => {
            e.preventDefault();
            const formData = new FormData(e.currentTarget);
            startTransition(() => formAction(formData));
          }}
          className="space-y-4"
        >
          <Champ label="E-mail" name="email" type="email" inputMode="email" autoComplete="off" defaultValue={email ?? ""} placeholder="info@bureau.ch" data-autofocus />
          <Champ label="Site web" name="website" inputMode="url" autoComplete="off" defaultValue={website ?? ""} placeholder="www.bureau.ch" />
          <Champ label="Téléphone" name="phone" type="tel" maxLength={40} autoComplete="off" defaultValue={phone ?? ""} />
          <Champ
            label="Adresse"
            name="address"
            maxLength={300}
            autoComplete="off"
            defaultValue={address ?? ""}
            placeholder="Rue du Lac 3, 1003 Lausanne"
            aide="Le canton se déduit de l'adresse, sauf si vous l'avez choisi."
          />
          {state?.error && !pending && <Avis ton="erreur">{state.error}</Avis>}
          <Bouton type="submit" large enCours={pending}>
            {pending ? "Enregistrement…" : "Enregistrer"}
          </Bouton>
        </form>
      </Panneau>
    </>
  );
}
