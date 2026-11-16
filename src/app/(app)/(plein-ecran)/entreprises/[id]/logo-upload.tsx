"use client";

import { ImageUp, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { Bouton } from "@/kit/bouton";
import { Avis } from "@/app/(app)/_outils/avis";
import { createClient } from "@/lib/supabase/client";
import { LOGO_BUCKET, MAX_LOGO_BYTES } from "@/quotes/limits";
import { removeLogo, saveLogo } from "@/app/(app)/(coque)/entreprises/logo-actions";

/** Format d'après les premiers octets (un fichier renommé en .png ne trompe pas le PDF) ; null si ni PNG ni JPEG. */
async function logoFormat(file: File) {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return { extension: "png", type: "image/png" };
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { extension: "jpg", type: "image/jpeg" };
  return null;
}

/** Choix du logo : le fichier va directement dans le dépôt « logos », puis son chemin est enregistré sur la fiche. */
export function LogoUpload({
  companyId,
  companyName,
  hasLogo,
  previewUrl,
}: {
  companyId: string;
  companyName: string;
  hasLogo: boolean;
  previewUrl: string | null;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function choose(file: File | undefined) {
    if (!file) return;
    setError(null);
    setMessage(null);
    const format = await logoFormat(file);
    if (!format) return setError("Format non accepté : PNG ou JPEG.");
    if (file.size > MAX_LOGO_BYTES) return setError("Le logo dépasse 2 Mo.");

    setBusy("upload");
    const path = `${companyId}/${crypto.randomUUID()}.${format.extension}`;
    const { error: uploadError } = await createClient().storage.from(LOGO_BUCKET).upload(path, file, { contentType: format.type });
    if (uploadError) {
      setBusy(null);
      return setError(`Envoi du logo impossible : ${uploadError.message}`);
    }
    const result = await saveLogo(companyId, path);
    setBusy(null);
    if (result.error) return setError(result.error);
    setMessage(result.message ?? "Logo enregistré.");
  }

  async function remove() {
    if (!confirm(`Retirer le logo de ${companyName} ? Vos devis n'auront plus de logo.`)) return;
    setError(null);
    setMessage(null);
    setBusy("remove");
    const result = await removeLogo(companyId);
    setBusy(null);
    if (result.error) return setError(result.error);
    setMessage(result.message ?? "Logo retiré.");
  }

  return (
    <div className="space-y-3">
      {hasLogo &&
        (previewUrl ? (
          // Fond blanc dans les deux modes : le logo est vu comme sur le devis imprimé.
          <div className="inline-flex max-w-full rounded-[12px] bg-white p-3 ring-1 ring-filet ring-inset">
            {/* Lien signé temporaire du stockage privé : pas d'optimisation d'image pour lui. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={previewUrl} alt={`Logo de ${companyName}`} className="block h-auto max-h-16 w-auto max-w-full object-contain" />
          </div>
        ) : (
          <p className="text-second text-encre-2">Aperçu indisponible pour le moment.</p>
        ))}

      <div className="flex flex-wrap items-center gap-2">
        <Bouton variante="secondaire" taille="compacte" icone={ImageUp} enCours={busy === "upload"} disabled={busy !== null && busy !== "upload"} onClick={() => input.current?.click()}>
          {busy === "upload" ? "Envoi…" : hasLogo ? "Remplacer le logo" : "Ajouter un logo"}
        </Bouton>
        {hasLogo && (
          <Bouton variante="discret" taille="compacte" icone={Trash2} enCours={busy === "remove"} disabled={busy !== null && busy !== "remove"} onClick={remove}>
            {busy === "remove" ? "Retrait…" : "Retirer"}
          </Bouton>
        )}

        <input
          ref={input}
          type="file"
          accept=".png,.jpg,.jpeg,image/png,image/jpeg"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            // Champ vidé : choisir à nouveau le même fichier déclenche bien le changement.
            e.target.value = "";
            void choose(file);
          }}
        />
      </div>

      {message && !busy && <Avis ton="fait">{message}</Avis>}
      {error && <Avis ton="erreur">{error}</Avis>}
    </div>
  );
}
