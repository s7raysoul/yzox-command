"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { Bouton } from "@/kit/bouton";
import { Panneau } from "@/kit/panneau";

/** Suppression d'une entreprise (deleteCompany, telle quelle), après confirmation dans un panneau. */
export function DeleteCompanyButton({ action, name }: { action: () => Promise<void>; name: string }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Bouton variante="secondaire" taille="compacte" icone={Trash2} onClick={() => setOpen(true)}>
        Supprimer l&apos;entreprise
      </Bouton>
      <Panneau
        ouvert={open}
        onFermer={() => setOpen(false)}
        titre={`Supprimer « ${name} » ?`}
        intro="Ses lettres et offres, ses documents, ses prix, ses chiffrages, ses devis et son logo sont aussi effacés. C'est définitif."
      >
        <form action={action} className="flex flex-col gap-2.5">
          <ConfirmButton />
          <Bouton variante="secondaire" large onClick={() => setOpen(false)}>
            Garder l&apos;entreprise
          </Bouton>
        </form>
      </Panneau>
    </>
  );
}

function ConfirmButton() {
  const { pending } = useFormStatus();
  return (
    <Bouton type="submit" variante="encre" large icone={Trash2} enCours={pending}>
      {pending ? "Suppression…" : "Supprimer définitivement"}
    </Bouton>
  );
}
