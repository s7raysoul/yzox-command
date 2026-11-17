"use client";

import { Check, FileText } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { Pastille } from "@/kit/pastille";
import { storageName } from "@/lib/storage-name";
import { createClient } from "@/lib/supabase/client";
import { deleteCompanyDocument, saveCompanyDocument } from "@/app/(app)/(coque)/entreprises/document-actions";
import { corrigerValidite } from "./actions";

// Les attestations d'une entreprise (lot 4, capture 27), sur l'écran de l'offre et sur la carte de l'entreprise : une ligne par
// sorte (attestations_de : les quatre demandées dans chaque offre, puis les autres déposées), avec son état à la date de remise
// (prête, à renouveler, manque). « Déposer » et « Remplacer » passent par le dépôt existant des documents d'une entreprise
// (espace privé « documents », saveCompanyDocument) ; la date de validité se saisit au dépôt, ou se corrige ensuite.

export type AttestationVue = {
  sorte: string;
  libelle: string;
  /** a_verifier : déposée sans date de validité (« prete_sans_date », migration 20261116150000) : prête, date à vérifier. */
  etat: "prete" | "a_renouveler" | "manque" | "a_verifier";
  documentId: string | null;
  fichier: string | null;
  valableJusquau: string | null;
};

// Les mêmes formats et la même taille que le dépôt des documents de l'entreprise (entreprises/[id]/document-upload.tsx) : PDF
// et photos courantes, 10 Mo ; le type d'une photo HEIC, souvent absent, se déduit de l'extension.
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif";
const MAX_OCTETS = 10 * 1024 * 1024;
const TYPES_PAR_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
};
const TYPES_ACCEPTES = new Set(Object.values(TYPES_PAR_EXTENSION));

/** « 30 novembre 2026 ». */
function dateLongue(jour: string) {
  return new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${jour}T00:00:00Z`)).replace(/^1 /, "1er ");
}

function detail(a: AttestationVue, quand: string) {
  if (a.etat === "manque") return "Pas encore ajoutée";
  if (a.etat === "a_verifier") return "Sans date de validité sur le document";
  if (!a.valableJusquau) return "Sans date de validité sur le document";
  if (a.etat === "a_renouveler") return `Expire le ${dateLongue(a.valableJusquau)}, ${quand}`;
  return `Valable jusqu'au ${dateLongue(a.valableJusquau)}`;
}

export function Attestations({ companyId, lignes, quand }: { companyId: string; lignes: AttestationVue[]; /** « avant la remise de l'offre », « dans moins d'un mois ». */ quand: string }) {
  const router = useRouter();
  const montrer = useMessage();
  const [depot, setDepot] = useState<AttestationVue | null>(null);
  const [correction, setCorrection] = useState<AttestationVue | null>(null);
  const [fichier, setFichier] = useState<File | null>(null);
  const [date, setDate] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function ouvrirDepot(a: AttestationVue) {
    setDepot(a);
    setFichier(null);
    setDate("");
    setErreur(null);
  }

  function deposer() {
    if (!depot) return;
    if (!fichier) return setErreur("Choisissez le fichier de l'attestation (PDF ou photo).");
    if (fichier.size > MAX_OCTETS) return setErreur("Le fichier dépasse 10 Mo.");
    const extension = fichier.name.split(".").pop()?.toLowerCase() ?? "";
    const type = fichier.type || TYPES_PAR_EXTENSION[extension] || "";
    if (!TYPES_ACCEPTES.has(type)) return setErreur("Format non accepté : PDF, JPG, PNG, WebP ou HEIC.");
    const a = depot;
    // « Remplacer » : l'ancien fichier est retiré une fois le nouveau enregistré (l'offre lit l'attestation par sa sorte, jamais
    // par l'ancien document). Une attestation « autre » ne se remplace pas : on en ajoute une.
    const ancien = a.etat !== "manque" && a.sorte !== "autre" ? a.documentId : null;
    startTransition(async () => {
      const chemin = `${companyId}/${crypto.randomUUID()}/${storageName(fichier.name)}`;
      const { error: envoi } = await createClient().storage.from("documents").upload(chemin, fichier, { contentType: type });
      if (envoi) {
        setErreur(`Envoi du fichier impossible : ${envoi.message}`);
        return;
      }
      let r;
      try {
        r = await saveCompanyDocument(companyId, {
          storage_path: chemin,
          file_name: fichier.name,
          doc_type: a.sorte,
          label: a.sorte === "autre" ? a.libelle : "",
          issued_on: "",
          expires_on: date,
          notes: "",
        });
      } catch {
        r = { error: "Pas de réseau : l'attestation n'est pas enregistrée. Réessayez." };
      }
      if (r.error) {
        setErreur(r.error);
        return;
      }
      let remplacee = false;
      if (ancien) {
        const retrait = await deleteCompanyDocument(ancien).catch(() => ({ error: "pas de réseau" }));
        remplacee = !retrait.error;
      }
      setDepot(null);
      montrer(
        ancien && !remplacee
          ? `${a.libelle} ajoutée ; l'ancienne n'a pas pu être retirée : supprimez-la sur la page de l'entreprise.`
          : `${a.libelle} ${ancien ? "remplacée" : "ajoutée"}${date ? `, valable jusqu'au ${dateLongue(date)}` : ""}.`,
      );
      router.refresh();
    });
  }

  function corriger() {
    if (!correction?.documentId) return;
    const a = correction;
    startTransition(async () => {
      let r;
      try {
        r = await corrigerValidite(a.documentId!, date || null);
      } catch {
        r = { error: "Pas de réseau : rien n'a changé. Réessayez." };
      }
      if (r.error) {
        setErreur(r.error);
        return;
      }
      setCorrection(null);
      montrer(r.message ?? "Date corrigée.");
      router.refresh();
    });
  }

  return (
    <>
      <ul>
        {lignes.map((a) => (
          <li key={`${a.sorte}-${a.libelle}`} data-ligne className="border-b border-filet px-[18px] py-2.5 last:border-b-0">
            <div className="flex items-start gap-3.5">
              <FileText aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
              <div className="min-w-0 flex-1 text-courant">
                <p className="font-semibold">{a.libelle}</p>
                <p className={cn("text-second", a.etat === "prete" ? "text-encre-2" : "font-semibold text-presse")}>{detail(a, quand)}</p>
              </div>
              {a.etat === "prete" ? (
                <Pastille ton="action" icone={Check}>
                  Prête
                </Pastille>
              ) : (
                <Pastille ton="presse">{a.etat === "manque" ? "Manque" : a.etat === "a_verifier" ? "Prête, date à vérifier" : "À renouveler"}</Pastille>
              )}
            </div>
            {/* Les gestes sous le texte : le nom de l'attestation garde toute la largeur. */}
            <div className="-ml-1.5 flex flex-wrap pl-[34px]">
              {(a.etat === "manque" || a.sorte !== "autre") && (
                <button type="button" onClick={() => ouvrirDepot(a)} className="inline-flex min-h-12 items-center px-1.5 text-[15px] font-bold text-action-texte hover:underline">
                  {a.etat === "manque" ? "Ajouter" : "Remplacer"}
                </button>
              )}
              {a.documentId && (
                <button
                  type="button"
                  onClick={() => {
                    setCorrection(a);
                    setDate(a.valableJusquau ?? "");
                    setErreur(null);
                  }}
                  className="inline-flex min-h-12 items-center px-1.5 text-[15px] font-bold text-action-texte hover:underline"
                >
                  Corriger la date
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>

      <Panneau
        ouvert={depot !== null}
        onFermer={() => setDepot(null)}
        verrouille={pending}
        titre={depot ? `${depot.etat === "manque" ? "Ajouter" : "Remplacer"} : ${depot.libelle}` : "Ajouter"}
        intro={depot && depot.etat !== "manque" ? "La nouvelle prend la place de l'ancienne, qui est retirée. PDF ou photo, 10 Mo au plus." : "Une seule fois pour l'entreprise : elle sera proposée d'office dans chaque offre. PDF ou photo, 10 Mo au plus."}
      >
        <div className="flex flex-col gap-3">
          <label className="flex min-h-13 cursor-pointer items-center justify-center rounded-[14px] border-[1.5px] border-dashed border-filet-fort px-4 text-courant font-semibold text-encre">
            <input type="file" accept={ACCEPT} className="sr-only" onChange={(e) => setFichier(e.target.files?.[0] ?? null)} />
            {fichier ? fichier.name : "Choisir le fichier"}
          </label>
          <div className="flex flex-col gap-1">
            <label htmlFor="validite-depot" className="px-1 text-second font-semibold text-encre-2">
              Valable jusqu&apos;au (sur le document)
            </label>
            <input id="validite-depot" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="min-h-13 rounded-[14px] border-[1.5px] border-filet-fort bg-carte px-3.5 text-[17px] text-encre" />
            <p className="px-1 text-second text-encre-2">Laissée vide : l&apos;attestation sera « Prête, date à vérifier ».</p>
          </div>
          {erreur && (
            <p role="alert" className="text-second font-semibold text-erreur">
              {erreur}
            </p>
          )}
          <Bouton large onClick={deposer} enCours={pending}>
            Ajouter l&apos;attestation
          </Bouton>
        </div>
      </Panneau>

      <Panneau ouvert={correction !== null} onFermer={() => setCorrection(null)} verrouille={pending} titre={correction ? `Validité : ${correction.libelle}` : "Validité"} intro="La date inscrite sur le document. Laissée vide : « Prête, date à vérifier ».">
        <div className="flex flex-col gap-3">
          <input aria-label="Valable jusqu'au" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="min-h-13 rounded-[14px] border-[1.5px] border-filet-fort bg-carte px-3.5 text-[17px] text-encre" />
          {erreur && (
            <p role="alert" className="text-second font-semibold text-erreur">
              {erreur}
            </p>
          )}
          <Bouton large onClick={corriger} enCours={pending}>
            Enregistrer la date
          </Bouton>
        </div>
      </Panneau>
    </>
  );
}
