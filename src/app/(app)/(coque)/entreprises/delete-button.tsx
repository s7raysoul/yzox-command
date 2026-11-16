"use client";

import { Trash2 } from "lucide-react";
import { useActionState, useState } from "react";
import { Bouton } from "@/kit/bouton";
import { Panneau } from "@/kit/panneau";
import { Avis } from "@/app/(app)/_outils/avis";

type Rendu = { error?: string } | null;

/**
 * Suppression d'une entreprise (deleteCompany, réservée aux administrateurs côté serveur), après confirmation dans un panneau.
 * Supprimée, l'action ramène à la liste ; refusée, le panneau dit pourquoi.
 */
export function DeleteCompanyButton({ action, name }: { action: () => Promise<{ error?: string }>; name: string }) {
  const [open, setOpen] = useState(false);
  const [rendu, formAction, pending] = useActionState<Rendu, FormData>(async () => action(), null);

  return (
    <>
      <Bouton variante="secondaire" taille="compacte" icone={Trash2} onClick={() => setOpen(true)}>
        Supprimer l&apos;entreprise
      </Bouton>
      <Panneau
        ouvert={open}
        onFermer={() => setOpen(false)}
        verrouille={pending}
        titre={`Supprimer « ${name} » ?`}
        intro="Ses lettres et offres, ses documents, ses prix, ses chiffrages, ses devis et son logo sont aussi effacés. C'est définitif."
      >
        <form action={formAction} className="flex flex-col gap-2.5">
          {rendu?.error && !pending && <Avis ton="erreur">{rendu.error}</Avis>}
          <Bouton type="submit" variante="encre" large icone={Trash2} enCours={pending}>
            {pending ? "Suppression…" : "Supprimer définitivement"}
          </Bouton>
          <Bouton variante="secondaire" large disabled={pending} onClick={() => setOpen(false)}>
            Garder l&apos;entreprise
          </Bouton>
        </form>
      </Panneau>
    </>
  );
}
