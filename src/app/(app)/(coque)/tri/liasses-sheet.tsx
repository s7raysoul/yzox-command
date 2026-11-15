"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import type { Material } from "@/brand/material";
import { Badge } from "@/components/ui/badge";
import { BarrePouce, BarrePouceMessage, barrePouceClass } from "@/components/ui/barre-pouce";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Deadline } from "@/components/ui/deadline";
import { Sheet } from "@/components/ui/dialog";
import { Sceau } from "@/components/ui/sceau";
import { Tag } from "@/components/ui/tag";
import { formatCount } from "@/estimates/numbers";
import { MONTHS } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { aViser, ligneLiasses, phraseVisaPartage, sceauxLigne, texteLiasse, type Liasse, type LiasseLigne, type LiasseRegle } from "@/triage/liasses";
import { decideLiasse } from "./actions";

// Ligne des liasses du Tri, feuille des liasses et liasse ouverte. Ouvrir n'est pas décider : seul le bouton de la liasse
// ouverte vise (decideLiasse). « Retirer » sort un chantier du visa ; après le visa, /tri?carte= met les retirés en tête de
// la pile, avec ceux d'un geste précédent. L'écran se met à jour par le revalidatePath de l'action : pas de router.refresh().

/** Sceau d'une entreprise concernée par une ligne de liasse (lettres et matière, comme la pile). */
export type LiasseSceau = { id: string; short: string; letters: string; material: Material };

export type LiassesEntreeProps = {
  /** grouperLiasses(TriageData.liasses, cartes de ?carte=). */
  liasses: Liasse[];
  today: string;
  /** triage_due. */
  due: number;
  /** triage_due - triage_en_liasse (installateurs compris). */
  pile: number;
  /** triageAViser(counts). */
  aViser: { liasses: number; cartes: number; total: number };
  /** Le Tri l'affiche dans sa barre, avec « Annuler » (undoLiasse) si liasse. */
  onResultat: (r: { message: string; liasse: string | null }) => void;
  /** Facultatif : sceaux des entreprises, pour les lignes d'une liasse ouverte (sans eux, les lignes n'en montrent pas). */
  sceaux?: LiasseSceau[];
  /**
   * Facultatif : entreprise choisie (Tri filtré). Les liasses ne portent alors que ses chantiers ; dans la liasse ouverte, son
   * sceau passe en tête de chaque ligne, et le visa dit qu'il vaut pour toutes leurs entreprises.
   */
  entreprise?: { id: string } | null;
};

const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
// ?carte= lit 20 identifiants au plus (§ 2.8).
const MAX_CARTES = 20;
const SHOWN_SCEAUX = 3;

/** « lundi 2 novembre », « dimanche 1er novembre ». */
function jourLong(day: string) {
  const date = Number(day.slice(8, 10));
  return `${WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()]} ${date === 1 ? "1er" : date} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
}

function plural(n: number, one: string, many: string) {
  return `${formatCount(n)} ${n > 1 ? many : one}`;
}

/**
 * /tri?carte= : ces chantiers en tête, puis ceux que l'adresse y mettait déjà (retirés d'un visa précédent, « Voir »), 20 au
 * plus ; sans eux, un retiré non décidé reviendrait dans sa liasse dès le geste suivant. La réserve (?reserve=1) reste.
 */
function carteHref(tete: readonly string[], params: Pick<URLSearchParams, "get" | "getAll">) {
  const avant = params.getAll("carte").flatMap((v) => v.split(",")).filter((id) => UUID_RE.test(id));
  const ids = [...new Set([...tete, ...avant])].slice(0, MAX_CARTES);
  return `/tri?${params.get("reserve") === "1" ? "reserve=1&" : ""}carte=${ids.join(",")}`;
}

/** Détail d'une ligne : lots CFC officiels d'un appel d'offres, auteur publié d'un chantier d'installateur. */
function detailDe(ligne: LiasseLigne) {
  if (ligne.regle === "autre_metier" && ligne.lotsCfc.length > 0) return `${ligne.lotsCfc.length > 1 ? "lots" : "lot"} ${ligne.lotsCfc.join(", ")}`;
  if (ligne.regle === "installateur") return ligne.architect;
  return null;
}

export function LiassesEntree({ liasses, today, due, pile, aViser: compte, onResultat, sceaux, entreprise = null }: LiassesEntreeProps) {
  const router = useRouter();
  const params = useSearchParams();
  const [feuille, setFeuille] = useState(false);
  const [ouverte, setOuverte] = useState<LiasseRegle | null>(null);
  // Chantiers retirés du visa, par liasse : gardés tant que l'écran vit (fermer puis rouvrir la liasse ne les remet pas).
  const [retires, setRetires] = useState<Partial<Record<LiasseRegle, string[]>>>({});
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const aViserListe = liasses.filter((l) => aViser(l.regle));
  const installateurs = liasses.find((l) => l.regle === "installateur") ?? null;
  const nViser = aViserListe.reduce((sum, l) => sum + l.n, 0);
  // La ligne dit les nombres de la pastille (L + C = data-total) : un retiré mis en tête par ?carte= compte encore dans sa
  // liasse, même quand il la vide à l'écran. Les liasses affichées l'emportent si les décomptes sont en retard sur la vue.
  const ligne = ligneLiasses(
    { liasses: Math.max(compte.liasses, aViserListe.length), cartes: compte.cartes },
    due - pile,
    nViser,
    installateurs?.n ?? 0,
  );
  if (!ligne) return null;

  // Les chantiers retirés d'un visa (en tête par ?carte=) sont dans la pile : triage_due = en liasse + pile, toujours.
  const pileAffichee = Math.max(pile, due - nViser);
  const liasse = ouverte ? (liasses.find((l) => l.regle === ouverte) ?? null) : null;
  const retiresOuverte = new Set(liasse ? (retires[liasse.regle] ?? []).filter((id) => liasse.lignes.some((l) => l.projectId === id)) : []);
  const gardes = liasse ? liasse.lignes.filter((l) => !retiresOuverte.has(l.projectId)) : [];
  const sceauParId = new Map((sceaux ?? []).map((s) => [s.id, s]));

  function fermer() {
    if (pending) return;
    setOuverte(null);
    setFeuille(false);
    setErreur(null);
  }

  function basculer(regle: LiasseRegle, projectId: string) {
    setErreur(null);
    setRetires((cur) => {
      const ids = cur[regle] ?? [];
      return { ...cur, [regle]: ids.includes(projectId) ? ids.filter((id) => id !== projectId) : [...ids, projectId] };
    });
  }

  function viser(cible: Liasse) {
    const regle = cible.regle;
    if (!aViser(regle) || pending) return;
    const ids = gardes.map((l) => l.projectId);
    const retiresIds = cible.lignes.filter((l) => retiresOuverte.has(l.projectId)).map((l) => l.projectId);
    if (ids.length === 0) return;
    setErreur(null);
    startTransition(async () => {
      let result: Awaited<ReturnType<typeof decideLiasse>>;
      try {
        result = await decideLiasse(regle, ids, "tout_le_groupe");
      } catch {
        // Réponse perdue : decide_liasse est atomique, le visa a pu être écrit avant la coupure. Rien n'est affirmé, le Tri est
        // relu (le revalidatePath de l'action ne nous est pas parvenu) : un visa écrit fait disparaître la liasse, sinon elle
        // reste, prête à être visée (les retirés restent retirés). Le message, d'une ligne, va dans la barre du Tri.
        setOuverte(null);
        setFeuille(false);
        onResultat({ message: "Réseau coupé\u00a0: le visa est peut-être enregistré.", liasse: null });
        router.refresh();
        return;
      }
      if (result.error) {
        setErreur(result.error);
        return;
      }
      setOuverte(null);
      setFeuille(false);
      setRetires((cur) => ({ ...cur, [regle]: [] }));
      onResultat({ message: result.message ?? "", liasse: result.liasse ?? null });
      if (retiresIds.length > 0) router.push(carteHref(retiresIds, params));
    });
  }

  return (
    <>
      <button
        type="button"
        data-total={compte.total}
        aria-haspopup="dialog"
        onClick={() => setFeuille(true)}
        className="flex min-h-11 w-full min-w-0 items-center justify-between gap-3 rounded-row border border-line bg-surface px-4 py-2 text-left text-body transition-colors hover:bg-surface-2 focus-visible:outline-offset-[-2px]"
      >
        {/* Largeur réduite (88 %, comme les titres) : la phrase des liasses tient sur une ligne à 375 px ; celle des
            installateurs passe sur deux plutôt que d'être coupée. */}
        <span className="line-clamp-2 min-w-0 text-fg font-stretch-[88%]" title={ligne}>
          {ligne}
        </span>
        <span className="shrink-0 font-medium text-accent">Voir</span>
      </button>

      <Sheet
        open={feuille}
        onClose={fermer}
        title={`Liasses du ${jourLong(today)}`}
        description={
          aViserListe.length > 0
            ? `${plural(due, "chantier", "chantiers")} du jour\u00a0: ${formatCount(nViser)} en ${plural(aViserListe.length, "liasse", "liasses")} à viser, ${formatCount(pileAffichee)} dans la pile.`
            : // Visas faits (ou aucune liasse à viser) : il ne reste que les installateurs, tous dans la pile.
              `${plural(due, "chantier", "chantiers")} du jour, ${due > 1 ? "tous dans la pile" : "dans la pile"}.`
        }
      >
        <ul className="min-h-0 space-y-2 overflow-y-auto px-5 pt-4 pb-5">
          {liasses.map((l) => {
            const textes = texteLiasse(l.regle, l.n);
            const verifier = !aViser(l.regle);
            return (
              // Le nombre, le titre et « Ouvrir » sur la première rangée ; la règle et la réponse sous le titre, sur toute la largeur.
              <li
                key={l.regle}
                className={cn(
                  "grid min-h-16 grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-row px-4 py-3",
                  // « À vérifier » : cadre tireté héliographique et lavis (utilitaire du kit), avec la pastille et son triangle.
                  verifier ? "a-verifier" : "border border-line bg-surface",
                )}
              >
                <span className="font-cote text-[20px] leading-[26px] text-fg">{formatCount(l.n)}</span>
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium text-fg">{textes.titre}</span>
                  {verifier && <Badge tone="warning">À vérifier</Badge>}
                </span>
                <Button
                  aria-haspopup="dialog"
                  onClick={() => {
                    setErreur(null);
                    setOuverte(l.regle);
                  }}
                >
                  Ouvrir<span className="sr-only"> la liasse « {textes.titre} »</span>
                </Button>
                <span className="col-span-2 col-start-2 text-small text-muted">{textes.regle}</span>
                <span className="col-span-2 col-start-2 text-small text-muted">{textes.reponse}</span>
              </li>
            );
          })}
        </ul>
      </Sheet>

      {liasse && (
        <LiasseOuverte
          liasse={liasse}
          today={today}
          retires={retiresOuverte}
          gardes={gardes.length}
          erreur={erreur}
          pending={pending}
          sceaux={sceauParId}
          entreprise={entreprise?.id ?? null}
          onClose={() => {
            if (pending) return;
            setOuverte(null);
            setErreur(null);
          }}
          onBasculer={(projectId) => basculer(liasse.regle, projectId)}
          onViser={() => viser(liasse)}
          hrefVoir={(projectId) => carteHref([projectId], params)}
          onVoir={() => {
            setOuverte(null);
            setFeuille(false);
          }}
        />
      )}
    </>
  );
}

/** Seconde feuille : une liasse, ligne par ligne ; le visa pour une liasse à viser, « Voir » pour les installateurs. */
function LiasseOuverte({
  liasse,
  today,
  retires,
  gardes,
  erreur,
  pending,
  sceaux,
  entreprise,
  onClose,
  onBasculer,
  onViser,
  hrefVoir,
  onVoir,
}: {
  liasse: Liasse;
  today: string;
  retires: ReadonlySet<string>;
  gardes: number;
  erreur: string | null;
  pending: boolean;
  sceaux: ReadonlyMap<string, LiasseSceau>;
  /** Tri filtré : identifiant de l'entreprise choisie ; le visa ne porte que ses chantiers, mais vaut pour toutes leurs entreprises. */
  entreprise: string | null;
  onClose: () => void;
  onBasculer: (projectId: string) => void;
  onViser: () => void;
  /** Adresse de « Voir » : ce chantier en tête de la pile, avec ceux que ?carte= y mettait déjà. */
  hrefVoir: (projectId: string) => string;
  onVoir: () => void;
}) {
  const textes = texteLiasse(liasse.regle, liasse.n);
  const bouton = texteLiasse(liasse.regle, gardes).bouton;
  const visable = aViser(liasse.regle);

  return (
    <Sheet open onClose={onClose} locked={pending} title={textes.titreFeuille} description={textes.aide}>
      <div className="min-h-0 overflow-y-auto px-5 pt-3">
        {visable && entreprise !== null && <p className="pb-2 text-small text-fg-2">{phraseVisaPartage()}</p>}
        <ul className="divide-y divide-line">
          {liasse.lignes.map((l) => {
            const retire = retires.has(l.projectId);
            const detail = detailDe(l);
            const { montrees, autres } = sceauxLigne(
              l.companyIds.filter((id) => sceaux.has(id)),
              entreprise,
              SHOWN_SCEAUX,
            );
            const marques = montrees.map((id) => sceaux.get(id)!);
            const autresNoms = autres.map((id) => sceaux.get(id)!.short);
            const lieu = [l.commune?.trim(), l.canton].filter(Boolean).join(", ");
            // Nom lu des boutons : le lieu et le détail (« Retirer Marly, FR, lot 23 ») ; deux chantiers d'une commune se distinguent.
            const nom = detail ? `${lieu}, ${detail}` : lieu;
            return (
              <li key={l.projectId} className="flex min-h-16 items-center gap-3 py-2.5">
                <div className={cn("min-w-0 flex-1 space-y-1", retire && "text-muted")}>
                  <p className={cn("truncate font-medium", retire ? "text-muted" : "text-fg")}>{lieu}</p>
                  {retire ? (
                    // Tout retiré, rien n'est visé : rien ne met alors ce chantier en tête de la pile.
                    <p className="text-small text-muted">{gardes > 0 ? "Retiré\u00a0: il ira en tête de la pile." : "Retiré."}</p>
                  ) : (
                    <>
                      {detail && (
                        <p className="truncate text-small text-muted" title={detail}>
                          {detail}
                        </p>
                      )}
                      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-small">
                        {l.kind === "appel_offres" ? (
                          <Deadline date={l.offerDeadline ?? l.windowEnd} label="Délai d'offre" passe="Délai d'offre passé" today={today} />
                        ) : (
                          <Deadline date={l.windowEnd ?? l.inquiryEnd} label="Fin d'enquête" passe="Enquête close" today={today} />
                        )}
                        {marques.length > 0 && (
                          <span className="inline-flex items-center gap-1">
                            {marques.map((m) => (
                              <Sceau key={m.id} letters={m.letters} material={m.material} size={20} label={m.short} />
                            ))}
                            {autresNoms.length > 0 && (
                              <span title={autresNoms.join(", ")}>
                                <Tag>
                                  <span aria-hidden>+{autresNoms.length}</span>
                                  <span className="sr-only">
                                    et {autresNoms.length} autre{autresNoms.length > 1 ? "s" : ""}{"\u00a0"}: {autresNoms.join(", ")}
                                  </span>
                                </Tag>
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>
                {visable ? (
                  // Le libellé change (« Retirer », « Remettre ») : pas d'aria-pressed, qui se lirait à l'envers.
                  <Button variant="ghost" disabled={pending} onClick={() => onBasculer(l.projectId)} className="shrink-0">
                    {retire ? "Remettre" : "Retirer"}
                    <span className="sr-only"> {nom}</span>
                  </Button>
                ) : (
                  <Link
                    href={hrefVoir(l.projectId)}
                    onClick={onVoir}
                    className="inline-flex min-h-11 shrink-0 items-center rounded-control px-3 font-medium text-accent underline underline-offset-3"
                  >
                    Voir<span className="sr-only"> {nom}</span>
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
        <div className="space-y-1 pt-3 pb-4 text-small text-muted">
          {textes.annulable && <p>{textes.annulable}</p>}
          {visable && <p>Un chantier retiré et non décidé revient dans la liasse au prochain chargement du Tri.</p>}
        </div>
        {visable && bouton && (
          <BarrePouce place="feuille" message={erreur && <BarrePouceMessage tone="erreur">{erreur}</BarrePouceMessage>}>
            <Button variant="primary" loading={pending} disabled={gardes === 0} onClick={onViser} className={barrePouceClass("principal")}>
              <span className="truncate">{bouton}</span>
            </Button>
          </BarrePouce>
        )}
      </div>
    </Sheet>
  );
}
