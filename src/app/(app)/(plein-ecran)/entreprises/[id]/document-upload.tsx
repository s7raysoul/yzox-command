"use client";

import { Plus, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Bouton } from "@/kit/bouton";
import { Champ, ZoneTexte } from "@/kit/champ";
import { Avis } from "@/app/(app)/_outils/avis";
import { Choix } from "@/app/(app)/_outils/champs";
import { DOC_TYPES } from "@/documents/types";
import { storageName } from "@/lib/storage-name";
import { createClient } from "@/lib/supabase/client";
import { saveCompanyDocument } from "@/app/(app)/(coque)/entreprises/document-actions";

const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif";
const MAX_BYTES = 10 * 1024 * 1024;
// Les photos HEIC arrivent souvent sans type : on le déduit de l'extension.
const TYPES_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
};
const ALLOWED_TYPES = new Set(Object.values(TYPES_BY_EXTENSION));

/** Ajout d'une attestation : le fichier va directement dans le stockage, puis sa fiche est enregistrée. */
export function DocumentUpload({ companyId }: { companyId: string }) {
  const form = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const file = data.get("file");
    setError(null);
    setMessage(null);

    if (!(file instanceof File) || file.size === 0) return setError("Choisissez le fichier de l'attestation.");
    if (file.size > MAX_BYTES) return setError("Le fichier dépasse 10 Mo.");
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    const contentType = file.type || TYPES_BY_EXTENSION[extension] || "";
    if (!ALLOWED_TYPES.has(contentType)) return setError("Format non accepté : PDF, JPG, PNG, WebP ou HEIC.");
    const issuedOn = String(data.get("issued_on") ?? "");
    const expiresOn = String(data.get("expires_on") ?? "");
    if (issuedOn && expiresOn && expiresOn < issuedOn) return setError("L'échéance ne peut pas précéder la date de délivrance.");

    setBusy(true);
    const path = `${companyId}/${crypto.randomUUID()}/${storageName(file.name)}`;
    const { error: uploadError } = await createClient().storage.from("documents").upload(path, file, { contentType });
    if (uploadError) {
      setBusy(false);
      return setError(`Envoi du fichier impossible : ${uploadError.message}`);
    }
    const result = await saveCompanyDocument(companyId, {
      storage_path: path,
      file_name: file.name,
      doc_type: String(data.get("doc_type") ?? ""),
      label: String(data.get("label") ?? ""),
      issued_on: issuedOn,
      expires_on: expiresOn,
      notes: String(data.get("notes") ?? ""),
    });
    setBusy(false);
    if (result.error) return setError(result.error);
    form.current?.reset();
    setMessage(result.message ?? "Document ajouté.");
  }

  if (!open) {
    return (
      <div className="space-y-2">
        <Bouton variante="secondaire" taille="compacte" icone={Plus} onClick={() => setOpen(true)}>
          Ajouter un document
        </Bouton>
        {message && <Avis ton="fait">{message}</Avis>}
      </div>
    );
  }

  return (
    <form ref={form} onSubmit={submit} className="space-y-4 rounded-tuile bg-carte-2 p-4">
      <div>
        <h3 className="text-courant font-bold">Nouveau document</h3>
        <p className="mt-0.5 text-second text-encre-2">
          Seulement les attestations de l&apos;entreprise (ni fiche de salaire, ni donnée personnelle). PDF ou photo, 10 Mo au plus.
        </p>
      </div>
      <div>
        <label htmlFor="document-fichier" className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
          Fichier
        </label>
        <input
          id="document-fichier"
          name="file"
          type="file"
          required
          accept={ACCEPT}
          className="block w-full min-w-0 text-courant text-encre file:mr-3 file:min-h-12 file:cursor-pointer file:rounded-full file:border-0 file:bg-carte file:px-[18px] file:text-courant file:font-bold file:text-encre"
        />
      </div>
      <Choix label="Sorte de document" name="doc_type" required defaultValue="">
        <option value="" disabled>
          Choisir
        </option>
        {DOC_TYPES.map((t) => (
          <option key={t.code} value={t.code}>
            {t.label}
          </option>
        ))}
      </Choix>
      <Champ label="Nom (facultatif)" name="label" maxLength={200} placeholder="Attestation AVS 2026" />
      <div className="grid grid-cols-2 gap-3">
        <Champ label="Délivré le" name="issued_on" type="date" />
        <Champ label="Valable jusqu'au" name="expires_on" type="date" />
      </div>
      <p className="-mt-2 px-1 text-second text-encre-2">« Valable jusqu&apos;au » vide : l&apos;attestation n&apos;a pas d&apos;échéance.</p>
      <ZoneTexte label="Notes (facultatif)" name="notes" rows={2} maxLength={2000} className="[&_textarea]:min-h-20" />
      {error && <Avis ton="erreur">{error}</Avis>}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Bouton type="submit" taille="compacte" enCours={busy} icone={Upload}>
          {busy ? "Envoi…" : "Enregistrer le document"}
        </Bouton>
        <Bouton
          variante="discret"
          taille="compacte"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
        >
          Fermer
        </Bouton>
      </div>
      {message && !busy && <Avis ton="fait">{message}</Avis>}
    </form>
  );
}
