"use client";

import { Calculator, Library } from "lucide-react";
import Link from "next/link";
import { SANS_LISTE_DE_PRIX } from "@/estimates/reservation";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, fileClass, selectClass } from "@/components/ui/field";
import { storageName } from "@/lib/storage-name";
import { createClient } from "@/lib/supabase/client";
import { startEstimate } from "@/app/(app)/(coque)/jobs-actions";
import { useJob } from "@/app/(app)/(coque)/use-job";

const MAX_BYTES = 20 * 1024 * 1024;
const TYPES: Record<string, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xlsm: "application/vnd.ms-excel.sheet.macroEnabled.12",
  csv: "text/csv",
};

type Company = { id: string; name: string; priceCount: number };

/**
 * Choix de l'entreprise et dépôt de la série de prix : le fichier va directement dans le stockage,
 * puis une tâche de fond le lit et rapproche les postes de la bibliothèque de prix.
 */
export function EstimateUpload({ projectId, companies, selectedId }: { projectId: string; companies: Company[]; selectedId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const { run, running, message, error } = useJob(() => {
    setFile(null);
    if (input.current) input.current.value = "";
  });
  const company = companies.find((c) => c.id === selectedId) ?? companies[0];
  const busy = uploading || running;

  function choose(next: File | null) {
    setUploadError(null);
    if (!next) return setFile(null);
    const extension = next.name.split(".").pop()?.toLowerCase() ?? "";
    if (!TYPES[extension]) {
      setFile(null);
      return setUploadError(
        extension === "xls" ? "Ancien format Excel (.xls) : enregistrez le fichier au format .xlsx." : "Format non accepté : Excel (.xlsx, .xlsm) ou CSV.",
      );
    }
    if (next.size > MAX_BYTES) {
      setFile(null);
      return setUploadError("Le fichier dépasse 20 Mo.");
    }
    setFile(next);
  }

  async function submit() {
    if (!file || !company) return;
    setUploading(true);
    setUploadError(null);
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    const path = `${projectId}/chiffrage/${crypto.randomUUID()}/${storageName(file.name)}`;
    const { error: uploadErr } = await createClient()
      .storage.from("dossiers")
      .upload(path, file, { contentType: file.type || TYPES[extension] });
    setUploading(false);
    if (uploadErr) return setUploadError(`Envoi du fichier impossible : ${uploadErr.message}`);
    run(() => startEstimate(projectId, company.id, path));
  }

  if (!company) return <p className="text-muted">Aucune entreprise active.</p>;

  return (
    <div className="space-y-4">
      <div className={companies.length > 1 ? "grid gap-4 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] sm:items-end" : "grid gap-4"}>
        {/* Une seule entreprise (l'écran de son offre) : pas de menu « Entreprise » (étape 4, D6). */}
        {companies.length > 1 && (
          <Field label="Entreprise">
          <select
            value={company.id}
            disabled={busy}
            onChange={(e) => {
              // Garde l'origine de la fiche (depuis, liste) : le retour et l'onglet d'origine ne changent pas.
              const query = new URLSearchParams(searchParams);
              query.set("chiffrage", e.target.value);
              router.replace(`${pathname}?${query}`, { scroll: false });
            }}
            className={selectClass}
          >
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.priceCount === 0 ? " (aucun prix)" : ""}
              </option>
            ))}
          </select>
          </Field>
        )}
        {/* Sans liste de prix aussi (étape 14) : la série se lit sans aucun appel à l'IA, tous les postes sans prix, à taper. */}
        {(
          <Field label="Série de prix de l'appel d'offres">
            <input
              ref={input}
              type="file"
              accept=".xlsx,.xlsm,.csv"
              disabled={busy}
              onChange={(e) => choose(e.target.files?.[0] ?? null)}
              className={fileClass}
            />
          </Field>
        )}
      </div>

      {company.priceCount === 0 && (
        <div className="flex flex-col gap-3 rounded-row bg-surface-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-2.5 text-fg-2">
            <Library className="mt-0.5 text-muted" aria-hidden />
            <span>{SANS_LISTE_DE_PRIX}</span>
          </p>
          <Link
            href={`/entreprises/${company.id}/prix`}
            className="inline-flex h-10 shrink-0 items-center text-small font-medium text-accent hover:underline pointer-fine:lg:h-8"
          >
            Ajouter les prix de l&apos;entreprise
          </Link>
        </div>
      )}
      {(
        <>
          {/* Le détail des fichiers acceptés, sous un lien (contrôle d'ensemble, G8) : la carte reste courte au téléphone. */}
          <details className="text-small text-muted">
            <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-accent underline underline-offset-4">Quels fichiers ?</summary>
            <p>
              Excel (.xlsx, .xlsm) ou CSV, 20 Mo au maximum, avec les colonnes « Désignation » et « Quantité » (et si possible le numéro du poste et l&apos;unité).
              Fichiers CAN/SIA 451 (.01S…) non pris en charge : exportez en Excel. Le fichier est supprimé dès qu&apos;il a été lu.
            </p>
          </details>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <Button variant="primary" icon={<Calculator aria-hidden />} loading={busy} disabled={!file} onClick={submit}>
              {uploading ? "Envoi du fichier…" : company.priceCount === 0 ? (running ? "Lecture de la série…" : "Lire la série de prix") : running ? "Rapprochement par l'IA…" : "Chiffrer avec la bibliothèque"}
            </Button>
            {running && <span className="text-small text-muted">En arrière-plan : de quelques secondes à quelques minutes.</span>}
            {message && !running && (
              <span role="status" className="text-small text-success">
                {message}
              </span>
            )}
          </div>
        </>
      )}

      {(uploadError || error) && <FormMessage>{uploadError ?? error}</FormMessage>}
    </div>
  );
}
