"use client";

import { Camera, Check, FileText, FileUp, Landmark, Layers2, Scale, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatDuFichier, preparerFichier, REFUS_PDF_LOURD, type FichierPrepare } from "@/achats/fichier-navigateur";
import { md5 } from "@/achats/md5";
import { PHOTOS_MAX } from "@/devis-recus/pdf-de-photos";
import { photoRedessinee, photosEnPdf } from "@/devis-recus/photos-navigateur";
import { BarreActions } from "@/kit/barre-actions";
import { Bouton, BoutonLien, BoutonRond } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { Ligne } from "@/kit/ligne";
import { createClient } from "@/lib/supabase/client";
import { useVerrou } from "@/app/(app)/_devis-a-comparer-ecrans/verrou";
import { lancerLaLecture, preparerLeDepot, SEAU } from "../../../_devis-a-comparer-ecrans/appels";
import { adresseDuDevis, LISTE } from "../../../_devis-a-comparer-ecrans/ecran";
import { LecturesEnCours, suivreLesLectures, useLecturesSuivies } from "../../../_devis-a-comparer-ecrans/lectures-en-cours";

// Le dépôt d'un devis à comparer (maquette validée dans son principe le 11.12.2026) : deux gros boutons, « Prendre en photo »
// et « Choisir un fichier » ; l'entreprise à laquelle comparer, déjà choisie (celle des pastilles, sinon la première) ; le
// chantier relié quand on vient de sa fiche ; puis « Lire et comparer ». Le fichier est préparé ici (format, photo réduite,
// empreinte md5), puis envoyé par le navigateur lui-même au seau privé « devis-recus » sous « <md5>.<extension> » : jamais par
// le serveur, jamais sous son nom. Un devis déjà déposé (même empreinte) n'est ni renvoyé ni relu, ni payé : on va à sa
// comparaison. Ensuite, la carte « Devis en lecture » suit la lecture ; on peut quitter la page.
//
// Un devis papier de plusieurs pages : une photo par page (« Une page de plus », chaque page se retire), 10 au plus. À
// « Lire et comparer », les photos sont réduites et assemblées ici en un seul PDF (photosEnPdf : une page par photo, dans
// l'ordre), qui suit le même chemin. Une seule photo part telle quelle.

type Entreprise = { id: string; nom: string };

const REFUS_LOURD = "PDF trop lourd (plus de 20 Mo) : exportez-le à nouveau, ou déposez seulement les pages du devis.";
const PAS_DE_RESEAU = "Pas de réseau : rien n'est envoyé, réessayez.";

export function DepotDuDevis({
  entreprises,
  entrepriseDepart,
  chantier: chantierDepart,
  architecte: architecteDepart = null,
  resteUsd,
}: {
  entreprises: Entreprise[];
  entrepriseDepart: string | null;
  chantier: { id: string; titre: string } | null;
  /** Venu de la fiche d'un architecte : le devis lu lui sera relié (« Remis par »), sauf s'il le retire. */
  architecte?: { id: string; nom: string } | null;
  /** Le reste du plafond du mois, en dollars ; null s'il n'a pas pu être lu. */
  resteUsd: number | null;
}) {
  const [fichier, setFichier] = useState<FichierPrepare | null>(null);
  // Les pages d'un devis papier, dans l'ordre (une photo par page) ; vide quand un PDF est choisi.
  const [photos, setPhotos] = useState<{ cle: string; fichier: File; apercu: string }[]>([]);
  // Le PDF assemblé à partir des photos (dit à l'écran : nombre de pages et poids).
  const [assemble, setAssemble] = useState<{ pages: number; octets: number } | null>(null);
  const [prepare, setPrepare] = useState(false);
  const [entreprise, setEntreprise] = useState(entrepriseDepart);
  const [chantier, setChantier] = useState(chantierDepart);
  const [architecte, setArchitecte] = useState(architecteDepart);
  const [envoi, setEnvoi] = useState(false);
  // Un seul envoi à la fois, même sur deux appuis rapides (la référence, pas l'état : voir verrou.ts).
  const verrou = useVerrou();
  const [erreur, setErreur] = useState<string | null>(null);
  const [deja, setDeja] = useState<string | null>(null);
  const [lance, setLance] = useState(false);
  const suivies = useLecturesSuivies();
  const plafondAtteint = resteUsd !== null && resteUsd <= 0;

  // Les aperçus des pages se libèrent quand on quitte l'écran (une page retirée libère le sien tout de suite).
  const apercus = useRef<string[]>([]);
  useEffect(() => {
    apercus.current = photos.map((p) => p.apercu);
  }, [photos]);
  useEffect(() => () => apercus.current.forEach((a) => URL.revokeObjectURL(a)), []);

  async function choisir(liste: FileList | null) {
    const tous = Array.from(liste ?? []);
    if (tous.length === 0) return;
    setErreur(null);
    setDeja(null);
    setAssemble(null);
    const pdf = tous.find((f) => formatDuFichier(f.type, f.name) === "pdf");
    if (pdf) {
      // Un PDF : il est le devis entier ; les photos d'avant s'en vont.
      setPhotos([]);
      setPrepare(true);
      const p = await preparerFichier(pdf).catch(() => null);
      setPrepare(false);
      if (!p) return setErreur("Ce fichier n'a pas pu être préparé : déposez-le à nouveau.");
      if (!p.ok) return setErreur(p.raison === REFUS_PDF_LOURD ? REFUS_LOURD : p.raison);
      return setFichier(p);
    }
    const images = tous.filter((f) => formatDuFichier(f.type, f.name) !== null);
    if (images.length === 0) return setErreur("Format non lu : déposez un PDF ou des photos (JPEG, PNG, WebP).");
    setFichier(null);
    const place = PHOTOS_MAX - photos.length;
    if (images.length > place) setErreur(`${PHOTOS_MAX} pages au plus par devis : déposez-le en PDF, ou en deux fois.`);
    const ajout = images.slice(0, Math.max(0, place)).map((f, i) => ({ cle: `${Date.now()}-${i}`, fichier: f, apercu: URL.createObjectURL(f) }));
    setPhotos((avant) => [...avant, ...ajout]);
  }

  function retirerPage(cle: string) {
    setAssemble(null);
    setPhotos((avant) => {
      const p = avant.find((x) => x.cle === cle);
      if (p) URL.revokeObjectURL(p.apercu);
      return avant.filter((x) => x.cle !== cle);
    });
  }

  /** Le fichier à envoyer : le PDF choisi, la photo seule, ou les photos assemblées en un PDF (ici, dans le navigateur). */
  async function leFichier(): Promise<FichierPrepare | { erreur: string }> {
    if (fichier) return fichier;
    if (photos.length === 1) {
      // Une photo seule est TOUJOURS redessinée (jamais envoyée telle quelle) : ses données de lieu et d'appareil ne partent pas.
      const jpeg = await photoRedessinee(photos[0].fichier).catch(() => null);
      if (!jpeg) return { erreur: "Cette photo n'a pas pu être préparée : reprenez-la." };
      const octets = new Uint8Array(jpeg);
      return { ok: true, nom: "Devis en photo.jpg", blob: new Blob([octets], { type: "image/jpeg" }), type: "image/jpeg", ext: "jpg", md5: md5(octets), reduite: true };
    }
    const r = await photosEnPdf(photos.map((p) => p.fichier)).catch(() => ({ refus: "Les photos n'ont pas pu être assemblées : réessayez." }));
    if ("refus" in r) return { erreur: r.refus };
    setAssemble({ pages: r.pages, octets: r.pdf.length });
    const octets = new Uint8Array(r.pdf);
    return { ok: true, nom: `Devis en photos, ${r.pages} pages.pdf`, blob: new Blob([octets], { type: "application/pdf" }), type: "application/pdf", ext: "pdf", md5: md5(octets), reduite: true };
  }

  async function lire() {
    if (envoi || plafondAtteint) return;
    if (!fichier && photos.length === 0) return setErreur("Prenez d'abord le devis en photo, ou choisissez son fichier.");
    if (!entreprise) return setErreur("Choisissez l'entreprise dont les prix servent à comparer.");
    if (!verrou.prendre()) return;
    setErreur(null);
    setEnvoi(true);
    try {
      const pret = await leFichier();
      if ("erreur" in pret) return setErreur(pret.erreur);
      const avant = await preparerLeDepot({ md5: pret.md5 }).catch(() => ({ error: PAS_DE_RESEAU }));
      if ("error" in avant) return setErreur(avant.error);
      if (avant.etat === "deja") return setDeja(avant.devisId);
      if (avant.etat === "en_lecture") return setErreur("Ce devis se lit déjà : attendez la fin de sa lecture, elle se voit dans Devis à comparer.");
      const r = await createClient()
        .storage.from(SEAU)
        .upload(`${pret.md5}.${pret.ext}`, pret.blob, { contentType: pret.type, upsert: false })
        .catch(() => ({ error: { message: "pas de réseau" } }));
      // Déjà dans le seau (un envoi interrompu avant sa lecture) : c'est le même fichier, il sert tel quel.
      if (r.error && !/exist|duplicate/i.test(r.error.message)) return setErreur("Envoi impossible (connexion coupée ?) : réessayez.");
      const l = await lancerLaLecture({ md5: pret.md5, ext: pret.ext, nom: pret.nom, companyId: entreprise, cible: "prix_poses", projectId: chantier?.id ?? null, architecteId: architecte?.id ?? null }).catch(() => ({
        error: "Pas de réseau : le fichier est envoyé, appuyez à nouveau pour le lire.",
      }));
      if ("error" in l) return setErreur(l.error);
      suivreLesLectures([l.jobId, ...suivies]);
      setLance(true);
    } finally {
      setEnvoi(false);
      verrou.rendre();
    }
  }

  if (lance) {
    return (
      <div className="flex flex-col gap-3 px-3 pt-4">
        <Carte>
          <Ligne pastille={<Check />} tonPastille="document" titre="Devis reçu" sousTitre="La lecture a commencé : chaque ligne sera posée face à vos prix." sousTitreEntier />
        </Carte>
        <LecturesEnCours />
        <BoutonLien href={LISTE} variante="secondaire" large>
          Revenir à la liste
        </BoutonLien>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 px-3 pt-4 lg:gap-4">
      {/* Les deux gestes : la photo (l'appareil photo s'ouvre au téléphone), le fichier (PDF ou photo déjà prise). */}
      <div className="grid grid-cols-2 gap-3">
        <TuileFichier icone={Camera} texte="Prendre en photo" accept="image/*" capture onFichiers={choisir} />
        <TuileFichier icone={FileUp} texte="Choisir un fichier" multiple accept="application/pdf,.pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" onFichiers={choisir} />
      </div>
      <p className="px-2 text-second text-encre-2">Un devis à la fois : son PDF, ou une photo par page. À plat, à la lumière, la page entière.</p>

      {photos.length > 0 && (
        <Carte titre={photos.length === 1 ? "1 photo" : `${photos.length} photos, les pages d'un même devis`}>
          <ol>
            {photos.map((p, i) => (
              <li key={p.cle} className="flex items-center gap-3 px-[18px] py-2">
                {/* L'aperçu de la page : une image locale du navigateur, jamais envoyée telle quelle. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.apercu} alt="" className="size-12 shrink-0 rounded-[10px] bg-carte-2 object-cover" />
                <span className="min-w-0 flex-1 text-courant font-semibold">Page {i + 1}</span>
                <BoutonRond icone={X} variante="doux" label={`Retirer la page ${i + 1}`} onClick={() => retirerPage(p.cle)} />
              </li>
            ))}
          </ol>
          {photos.length < PHOTOS_MAX && (
            <label className="mx-[18px] mt-1 mb-2 flex min-h-12 cursor-pointer items-center gap-2 rounded-full px-1 text-courant font-bold text-action-texte focus-within:outline-3 focus-within:outline-focus hover:underline">
              <Camera aria-hidden className="size-5 stroke-2" />
              Une page de plus
              <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { void choisir(e.target.files); e.target.value = ""; }} />
            </label>
          )}
          {assemble && (
            <p role="status" className="px-[18px] pb-2 text-second font-semibold text-action-texte">
              Un PDF de {assemble.pages} pages est prêt ({(assemble.octets / 1024 / 1024).toFixed(1).replace(".", ",")} Mo).
            </p>
          )}
        </Carte>
      )}

      {(fichier || prepare) && (
        <Carte>
          <Ligne
            pastille={<FileText />}
            tonPastille="document"
            titre={prepare ? "Se prépare…" : fichier!.nom}
            titreSurDeuxLignes
            sousTitre={fichier ? (fichier.type === "application/pdf" ? "PDF" : fichier.reduite ? "Photo, réduite pour l'envoi" : "Photo") : undefined}
            actionRonde={fichier ? { icone: X, label: "Retirer ce fichier", onClick: () => setFichier(null) } : undefined}
          />
        </Carte>
      )}

      <Carte titre="Comparer à vos prix de" niveauTitre={2}>
        {entreprises.length === 0 ? (
          <p className="px-[18px] pb-2 text-courant text-encre-2">Aucune entreprise active : ajoutez-en une dans Entreprises et prix.</p>
        ) : (
          <div role="radiogroup" aria-label="Entreprise" className="flex flex-wrap gap-2 px-[18px] pt-1 pb-2">
            {entreprises.map((e) => (
              <button
                key={e.id}
                type="button"
                role="radio"
                aria-checked={entreprise === e.id}
                onClick={() => setEntreprise(e.id)}
                className={cn(
                  "inline-flex min-h-12 items-center gap-1.5 rounded-full px-4 text-[15px] font-semibold",
                  "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
                  entreprise === e.id ? "bg-encre text-fond" : "text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2",
                )}
              >
                {entreprise === e.id && <Check aria-hidden className="size-4 stroke-[2.6]" />}
                {e.nom}
              </button>
            ))}
          </div>
        )}
        <p className="px-[18px] pb-2 text-second text-encre-2">Ses prix posés d&apos;abord. Une fois lu, vous pourrez aussi le comparer à un de vos devis.</p>
      </Carte>

      {chantier && (
        <Carte titre="Relié au chantier">
          <Ligne
            pastille={<Layers2 />}
            titre={chantier.titre}
            titreSurDeuxLignes
            sousTitre="Vous venez de sa fiche"
            sousTitreEntier
            actionRonde={{ icone: X, label: "Ne pas relier à ce chantier", onClick: () => setChantier(null) }}
          />
        </Carte>
      )}

      {architecte && (
        <Carte titre="Remis par">
          <Ligne
            pastille={<Landmark />}
            titre={architecte.nom}
            titreSurDeuxLignes
            sousTitre="Vous venez de sa fiche : le devis s'y rangera"
            sousTitreEntier
            actionRonde={{ icone: X, label: "Ne pas relier à cet architecte", onClick: () => setArchitecte(null) }}
          />
        </Carte>
      )}

      {erreur && (
        <p role="alert" className="rounded-champ bg-erreur-douce px-4 py-3 text-second font-semibold text-erreur">
          {erreur}
        </p>
      )}
      {deja && (
        <Carte>
          <Ligne pastille={<Scale />} tonPastille="document" titre="Ce devis est déjà là" sousTitre="Il a déjà été lu : rien n'est relu ni payé." sousTitreEntier href={adresseDuDevis(deja)} fleche />
        </Carte>
      )}

      <p className="px-2 pb-2 text-second text-encre-2">
        {plafondAtteint
          ? "Le plafond du mois est atteint : rien n'est lu ni payé. Il se règle dans les Réglages."
          : `La lecture coûte environ un centime${resteUsd !== null ? ` (plafond du mois : ${resteUsd.toFixed(2).replace(".", ",")} $ restants)` : ""}. Ce devis reste aux administrateurs : aucun client ne le voit.`}
      </p>

      <BarreActions
        principal={
          <Bouton icone={Scale} large enCours={envoi} aria-disabled={plafondAtteint || undefined} onClick={() => void lire()}>
            {envoi ? "Envoi…" : "Lire et comparer"}
          </Bouton>
        }
      />
    </div>
  );
}

/** Une grande tuile qui ouvre le choix d'un fichier (ou l'appareil photo, `capture`). */
function TuileFichier({ icone: Icone, texte, accept, capture = false, multiple = false, onFichiers }: { icone: typeof Camera; texte: string; accept: string; capture?: boolean; multiple?: boolean; onFichiers: (f: FileList | null) => void }) {
  return (
    <label className="flex min-h-[112px] cursor-pointer flex-col items-center justify-center gap-2 rounded-tuile bg-carte px-3 py-4 text-center text-courant font-bold text-encre shadow-carte focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-focus hover:bg-carte-2">
      <Icone aria-hidden className="size-7 stroke-2 text-action-texte" />
      {texte}
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        {...(capture ? { capture: "environment" as const } : {})}
        className="sr-only"
        onChange={(e) => {
          onFichiers(e.target.files);
          e.target.value = "";
        }}
      />
    </label>
  );
}

