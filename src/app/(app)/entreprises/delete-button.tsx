"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

/** Suppression d'une entreprise, après confirmation dans une fenêtre. */
export function DeleteCompanyButton({ action, name }: { action: () => Promise<void>; name: string }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant="danger" icon={<Trash2 aria-hidden />} onClick={() => setOpen(true)}>
        Supprimer l&apos;entreprise
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Supprimer « ${name} » ?`}
        description="Ses offres, ses documents, ses prix, ses chiffrages, ses devis et son logo sont aussi effacés. Cette action est définitive."
      >
        <form action={action} className="flex flex-col-reverse gap-2 p-5 sm:flex-row sm:justify-end">
          <Button onClick={() => setOpen(false)}>Annuler</Button>
          <ConfirmButton />
        </form>
      </Dialog>
    </>
  );
}

function ConfirmButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="danger" loading={pending}>
      {pending ? "Suppression…" : "Supprimer définitivement"}
    </Button>
  );
}
