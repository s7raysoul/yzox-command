"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bande } from "@/components/ui/bande";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { formatCount } from "@/estimates/numbers";
import { texteLiasse } from "@/triage/liasses";
import { retirerDecision, undoLiasse } from "@/app/(app)/_decisions/gestes-actions";
import { echeanceTexte, type ProjectRowItem } from "./project-rows";

// Visas du jour du registre (onglets « Écartés » et « Plus tard ») : un panneau par visa, en tête de liste, avec ses
// chantiers de la liste courante et « Annuler la liasse ». Le message d'une annulation reste en tête de liste après la
// mise à jour de l'écran (revalidatePath de l'action, pas de router.refresh()) : ce composant reste monté.

export type VisaDuJour = {
  liasse: string;
  regle: "autre_metier" | "sans_contact";
  /** Chantiers visés par le geste. */
  n: number;
  /** Chantiers encore sous ce visa (ni retriés, ni annulés un par un). */
  restants: number;
  /** Ceux d'entre eux qui concernent l'entreprise montrée (project_overview, visas_du_jour[].concernes) ; null : toutes. */
  concernes: number | null;
  /** « 7 h 42 ». */
  heure: string;
  /** Nom de qui a visé ; null : inconnu. */
  par: string | null;
  /** Ses chantiers dans la liste courante ; avec une entreprise, seulement ceux à score de 2 ou plus (ceux de concernes). */
  lignes: ProjectRowItem[];
  /**
   * Mise de côté en bloc de la v4.0 (entreprise par entreprise) : elle ne se défait qu'en entier, « Annuler la liasse » ; pas
   * d'« Annuler pour ce chantier ».
   */
  enBloc?: boolean;
};

type Retour = { text: string; error: boolean } | null;

/**
 * Portée d'un visa dans une liste filtrée : le visa vaut pour toutes les entreprises, son annulation aussi ; la phrase dit
 * combien de ses chantiers sont ceux de l'entreprise montrée (nom court).
 */
function porteeVisa(visa: VisaDuJour, entreprise: string) {
  const concernes = visa.concernes ?? 0;
  const part =
    visa.restants === 1
      ? `son seul chantier concerne ${entreprise}`
      : `${formatCount(concernes)} de ses ${formatCount(visa.restants)} chantiers ${concernes > 1 ? "concernent" : "concerne"} ${entreprise}`;
  return `Visa pour toutes les entreprises\u00a0: ${part}. « Annuler la liasse » ${visa.restants === 1 ? "le remet" : "les remet tous"} dans Nouveau.`;
}

export function Registre({
  visas,
  today,
  entreprise = null,
  entrepriseId = null,
}: {
  visas: VisaDuJour[];
  today: string;
  /** Nom court de l'entreprise montrée (null : toutes) ; entrepriseId, son identifiant : « Annuler pour ce chantier » vaut pour elle. */
  entreprise?: string | null;
  entrepriseId?: string | null;
}) {
  const router = useRouter();
  const [retour, setRetour] = useState<Retour>(null);
  const [pending, startTransition] = useTransition();
  const [enCours, setEnCours] = useState<string | null>(null);

  function lancer(cle: string, action: () => Promise<{ error?: string; message?: string }>) {
    if (pending) return;
    setEnCours(cle);
    startTransition(async () => {
      let result: { error?: string; message?: string };
      try {
        result = await action();
      } catch {
        // Réponse perdue : l'annulation a pu être écrite avant la coupure (undo_liasse est atomique). Rien n'est affirmé, la
        // liste est relue (le revalidatePath de l'action ne nous est pas parvenu).
        setRetour({ text: "Réseau coupé\u00a0: l'annulation est peut-être enregistrée. La liste se recharge.", error: true });
        setEnCours(null);
        router.refresh();
        return;
      }
      setRetour(result.error ? { text: result.error, error: true } : { text: result.message ?? "Décision annulée.", error: false });
      setEnCours(null);
    });
  }

  if (visas.length === 0 && !retour) return null;
  return (
    <div>
      {/* Zone lue présente avant le message : l'annulation est annoncée. */}
      <div aria-live="polite">{retour && <Notice tone={retour.error ? "danger" : "neutral"} className="mb-3">{retour.text}</Notice>}</div>
      <div className="space-y-3">
        {visas.map((visa) => {
          const titre = texteLiasse(visa.regle, visa.n).titre;
          const titreId = `visa-${visa.liasse}`;
          return (
            // Cadre fort : le panneau porte une décision (le visa) et son annulation.
            <section key={visa.liasse} aria-labelledby={titreId} className="overflow-hidden rounded-panel border border-line-strong bg-surface">
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-4 pb-3 lg:px-6">
                <div className="min-w-0 space-y-0.5">
                  <h2 id={titreId} className="text-body font-medium text-fg">
                    {formatCount(visa.n)} chantier{visa.n > 1 ? "s" : ""}, {titre.charAt(0).toLowerCase() + titre.slice(1)}
                    {visa.restants < visa.n && (
                      <span className="font-normal text-fg-2">, dont {visa.restants > 0 ? formatCount(visa.restants) : "aucun"} encore sous ce visa</span>
                    )}
                  </h2>
                  {entreprise && visa.concernes != null && <p className="text-small text-fg-2">{porteeVisa(visa, entreprise)}</p>}
                  <p className="text-small text-muted">
                    Visé par {visa.par ?? "un membre de l'équipe"} à&nbsp;{visa.heure}
                  </p>
                </div>
                <Button
                  loading={pending && enCours === visa.liasse}
                  disabled={pending}
                  onClick={() => lancer(visa.liasse, () => undoLiasse(visa.liasse))}
                  className="max-sm:w-full"
                >
                  {/* Le nombre annoncé est celui que « Annuler la liasse » défait (tri_visas_du_jour.restants). */}
                  {`Annuler la liasse (${formatCount(visa.restants)} chantier${visa.restants > 1 ? "s" : ""})`}
                </Button>
              </div>
              {visa.lignes.length > 0 && (
                <ul className="divide-y divide-line border-t border-line">
                  {visa.lignes.map((p) => {
                    const echeance = echeanceTexte(p, today);
                    return (
                      // Toute la ligne ouvre la fiche (lien du titre étendu, cible au doigt) ; « Annuler pour ce chantier » passe au-dessus.
                      <li
                        key={p.id}
                        id={`projet-${p.rank}`}
                        className="relative flex scroll-mt-24 flex-wrap items-center gap-x-3 gap-y-0.5 py-2 pr-3 pl-5 transition-colors hover:bg-surface-2 lg:pl-6"
                      >
                        <Bande ton={visa.regle === "autre_metier" ? "sorti" : "aucune"} />
                        <div className="min-w-0 flex-[1_1_14rem] py-1">
                          <Link href={p.href} className="line-clamp-1 font-medium text-fg after:absolute after:inset-0 hover:text-accent">
                            {p.heading}
                          </Link>
                          <p className="truncate text-small text-muted">
                            {p.place}
                            {echeance && <span className="tabular-nums">, {echeance.charAt(0).toLowerCase() + echeance.slice(1)}</span>}
                          </p>
                        </div>
                        {/* Ce chantier seul sort du visa (tri_retirer_decision), pour l'entreprise montrée ou pour tout le groupe ; le
                            visa garde les autres, et son nombre baisse d'un. */}
                        <Button
                          variant="ghost"
                          loading={pending && enCours === p.id}
                          disabled={pending}
                          onClick={() => lancer(p.id, () => retirerDecision(p.id, entrepriseId))}
                          className="relative z-10 shrink-0 max-sm:-ml-4"
                        >
                          {`Annuler pour ce chantier, ${entreprise ? `pour ${entreprise}` : "pour tout le groupe"}`}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {/* Liste d'une entreprise : le panneau ne prend que ses chantiers du visa (concernes), les seuls qui peuvent manquer ici. */}
              {visa.lignes.length > 0 && (visa.concernes ?? visa.restants) > visa.lignes.length && (
                <p className="border-t border-line px-5 py-3 text-small text-muted lg:px-6">Les autres chantiers de ce visa sont plus bas dans la liste.</p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
