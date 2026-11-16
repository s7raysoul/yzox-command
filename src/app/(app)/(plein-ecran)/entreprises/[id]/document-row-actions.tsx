"use client";

import { Download, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { Bouton } from "@/kit/bouton";
import { deleteCompanyDocument, getDocumentUrl } from "@/app/(app)/(coque)/entreprises/document-actions";

/** Télécharger (lien signé de 60 secondes créé au clic) et supprimer un document. */
export function DocumentRowActions({ documentId, name }: { documentId: string; name: string }) {
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<"download" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);

  function download() {
    setError(null);
    setBusy("download");
    startTransition(async () => {
      const result = await getDocumentUrl(documentId);
      setBusy(null);
      if (result.url) window.location.assign(result.url);
      else setError(result.error ?? "Téléchargement impossible.");
    });
  }

  function remove() {
    if (!confirm(`Supprimer « ${name} » ? Le fichier sera effacé définitivement.`)) return;
    setError(null);
    setBusy("delete");
    startTransition(async () => {
      const result = await deleteCompanyDocument(documentId);
      setBusy(null);
      if (result.error) setError(result.error);
    });
  }

  return (
    <div className="flex flex-col gap-1.5 pl-[58px]">
      <div className="flex flex-wrap items-center gap-2">
        <Bouton variante="secondaire" taille="compacte" icone={Download} onClick={download} disabled={pending && busy !== "download"} enCours={busy === "download"} aria-label={`Télécharger « ${name} »`}>
          {busy === "download" ? "Ouverture…" : "Télécharger"}
        </Bouton>
        <Bouton variante="discret" taille="compacte" icone={Trash2} onClick={remove} disabled={pending && busy !== "delete"} enCours={busy === "delete"} aria-label={`Supprimer « ${name} »`}>
          {busy === "delete" ? "Suppression…" : "Supprimer"}
        </Bouton>
      </div>
      {error && (
        <p role="alert" className="text-second font-semibold text-erreur">
          {error}
        </p>
      )}
    </div>
  );
}
