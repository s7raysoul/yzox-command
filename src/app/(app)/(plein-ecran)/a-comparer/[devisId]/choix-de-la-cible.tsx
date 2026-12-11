"use client";

import { Check, FileText, Library, Scale } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Bouton } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { changerDeCible, vosDevisPour, type DevisDuPatron } from "../../../_devis-a-comparer-ecrans/appels";
import { adresseDuDevis, chf, type CibleEcran } from "../../../_devis-a-comparer-ecrans/ecran";
import { useVerrou } from "@/app/(app)/_devis-a-comparer-ecrans/verrou";

// À quels prix comparer ce devis reçu : une entreprise, puis ses prix posés ou un de ses devis (ceux du chantier d'abord).
// La comparaison qui n'existe pas encore est créée et ses lignes cherchent leur poste en tâche de fond (un appel payant de
// quelques centimes, sur le plafond du mois) : seulement sur l'appui « Comparer », jamais au chargement.

type Entreprise = { id: string; nom: string };

/** Une pastille à choisir (une seule prise dans sa rangée). */
export function Choix({ pris, onClick, children }: { pris: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={pris}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-12 items-center gap-1.5 rounded-full px-4 text-[15px] font-semibold",
        "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
        pris ? "bg-encre text-fond" : "text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2",
      )}
    >
      {pris && <Check aria-hidden className="size-4 stroke-[2.6]" />}
      {children}
    </button>
  );
}

/** Le formulaire (dans une carte ou dans le panneau « Changer ») ; `depart` : la comparaison ouverte, s'il y en a une. */
export function FormulaireCible({
  devisId,
  entreprises,
  projectId,
  depart,
}: {
  devisId: string;
  entreprises: Entreprise[];
  projectId: string | null;
  depart?: { companyId: string; cible: CibleEcran; quoteId: string | null };
}) {
  const router = useRouter();
  const [entreprise, setEntreprise] = useState(depart?.companyId ?? entreprises[0]?.id ?? null);
  const [cible, setCible] = useState<CibleEcran>(depart?.cible ?? "prix_poses");
  const [devis, setDevis] = useState<string | null>(depart?.quoteId ?? null);
  const [sesDevis, setSesDevis] = useState<{ pour: string; liste: DevisDuPatron[] } | { pour: string; erreur: string } | null>(null);
  const { enCours, prendre, rendre } = useVerrou();
  const [erreur, setErreur] = useState<string | null>(null);

  // Ses devis ne se lisent que s'il choisit « Un de vos devis » (une lecture de table, à la demande).
  useEffect(() => {
    if (cible !== "devis" || !entreprise || sesDevis?.pour === entreprise) return;
    let arrete = false;
    void vosDevisPour(entreprise, projectId)
      .catch(() => ({ error: "Pas de réseau : réessayez." }))
      .then((r) => {
        if (!arrete) setSesDevis("error" in r ? { pour: entreprise, erreur: r.error } : { pour: entreprise, liste: r });
      });
    return () => {
      arrete = true;
    };
  }, [cible, entreprise, projectId, sesDevis?.pour]);

  const pareil = depart && depart.companyId === entreprise && depart.cible === cible && (cible === "prix_poses" || depart.quoteId === devis);

  async function comparer() {
    if (!entreprise || enCours) return;
    if (cible === "devis" && !devis) return setErreur("Choisissez un de vos devis.");
    setErreur(null);
    if (!prendre()) return;
    const r = await changerDeCible({ devisId, companyId: entreprise, cible, quoteId: cible === "devis" ? devis : null }).catch(() => ({ error: "Pas de réseau : réessayez." }));
    rendre();
    if ("error" in r) return setErreur(r.error);
    router.push(adresseDuDevis(devisId, { c: r.comparaisonId }));
  }

  const liste = sesDevis && sesDevis.pour === entreprise ? sesDevis : null;
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="mx-1 mb-2 text-second font-semibold text-encre-2">Entreprise</legend>
        <div role="radiogroup" aria-label="Entreprise" className="flex flex-wrap gap-2">
          {entreprises.map((e) => (
            <Choix
              key={e.id}
              pris={entreprise === e.id}
              onClick={() => {
                setEntreprise(e.id);
                setDevis(null);
              }}
            >
              {e.nom}
            </Choix>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mx-1 mb-2 text-second font-semibold text-encre-2">Comparer à</legend>
        <div role="radiogroup" aria-label="Comparer à" className="flex flex-wrap gap-2">
          <Choix pris={cible === "prix_poses"} onClick={() => setCible("prix_poses")}>
            <Library aria-hidden className="size-4 stroke-2" />
            Ses prix posés
          </Choix>
          <Choix pris={cible === "devis"} onClick={() => setCible("devis")}>
            <FileText aria-hidden className="size-4 stroke-2" />
            Un de ses devis
          </Choix>
        </div>
      </fieldset>
      {cible === "devis" && (
        <div role="radiogroup" aria-label="Votre devis" className="space-y-1.5">
          {!liste ? (
            <p className="px-1 text-second text-encre-2">Vos devis se lisent…</p>
          ) : "erreur" in liste ? (
            <p role="alert" className="px-1 text-second font-semibold text-erreur">
              {liste.erreur}
            </p>
          ) : liste.liste.length === 0 ? (
            <p className="px-1 text-second text-encre-2">Aucun devis de cette entreprise pour l&apos;instant : comparez à ses prix posés, ou faites d&apos;abord son devis.</p>
          ) : (
            liste.liste.map((d) => (
              <button
                key={d.id}
                type="button"
                role="radio"
                aria-checked={devis === d.id}
                onClick={() => setDevis(d.id)}
                className={cn(
                  "flex min-h-14 w-full items-center gap-3 rounded-champ border px-4 py-2 text-left text-courant font-semibold",
                  devis === d.id ? "border-encre bg-carte-2" : "border-filet bg-carte hover:bg-carte-2",
                )}
              >
                <span className="min-w-0 flex-1">
                  {d.titre}
                  <span className="block text-second font-medium text-encre-2">
                    {d.chantier ? "Ce chantier" : "Autre chantier"}
                    {d.total !== null ? ` · CHF ${chf(d.total)}` : ""}
                  </span>
                </span>
                {devis === d.id && <Check aria-hidden className="size-5 shrink-0 stroke-[2.6]" />}
              </button>
            ))
          )}
        </div>
      )}
      <p className="px-1 text-second text-encre-2">Une nouvelle comparaison cherche votre poste pour chaque ligne : quelques centimes, sur le plafond du mois.</p>
      {erreur && (
        <p role="alert" className="px-1 text-second font-semibold text-erreur">
          {erreur}
        </p>
      )}
      <Bouton icone={Scale} large enCours={enCours} aria-disabled={pareil || undefined} onClick={() => (pareil ? undefined : void comparer())}>
        {pareil ? "C'est la comparaison ouverte" : "Comparer"}
      </Bouton>
    </div>
  );
}

/** Un devis reçu encore jamais comparé : la carte qui demande à quels prix le comparer. */
export function ChoixDeLaCible({ devisId, libelle, entreprises, projectId }: { devisId: string; libelle: string; entreprises: Entreprise[]; projectId: string | null }) {
  return (
    <>
      <div className="px-5 pt-2.5">
        <p className="text-second font-semibold text-encre-2">{libelle}</p>
        <h1 className="mt-1 text-titre">À quels prix le comparer ?</h1>
      </div>
      <Carte className="mx-3 mt-4 px-[18px] py-4">
        <FormulaireCible devisId={devisId} entreprises={entreprises} projectId={projectId} />
      </Carte>
    </>
  );
}
