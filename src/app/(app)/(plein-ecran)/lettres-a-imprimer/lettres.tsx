"use client";

import { Check, FileText, Printer } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { BarreActions } from "@/kit/barre-actions";
import { Bouton, BoutonLien, boutonClass } from "@/kit/bouton";
import { boutonsListeVide } from "@/lettres/retour";
import { Carte } from "@/kit/carte";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { EtatVide } from "@/kit/etat-vide";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { markLettersPosted, removeFromMail } from "@/app/(app)/(coque)/projets/[id]/contact/actions";
import { deuxiemeLettrePostee, noterPosteeLettre } from "@/app/(app)/_lettres/actions";
import { introPostees, messagePostees } from "@/lettres/deuxieme-lettre";
import { ChoixRelance } from "../chantiers/[id]/lettre/[companyId]/panneaux-lettre";
import { retirerLettreDuCourrier } from "@/app/(app)/(coque)/tri/courrier-lettres";

export type LettreAImprimer = {
  id: string;
  /**
   * commune : un message commun à plusieurs entreprises ; lettre : la lettre d'une entreprise ; relance : une deuxième lettre
   * par la poste (relances_postales).
   */
  sorte: "commune" | "lettre" | "relance";
  /** « Deuxième lettre » pour une relance ; absent pour une première lettre. */
  etiquette?: string;
  destinataire: string;
  chantier: string;
  entreprise: string | null;
  href: string;
  /** Pourquoi elle ne s'imprime pas (incomplète, enquête close…) ; null si elle part avec les autres. */
  refus: string | null;
  /** Fin de l'enquête (AAAA-MM-JJ), pour dire la relance « avant la fin de l'enquête ». */
  finEnquete: string | null;
};

export function LettresAImprimer({ lettres, pour, retour }: { lettres: LettreAImprimer[]; pour: string | null; retour: { href: string; label: string } }) {
  const router = useRouter();
  const montrer = useMessage();
  const [imprime, setImprime] = useState(false);
  const [confirmer, setConfirmer] = useState(false);
  const [retirees, setRetirees] = useState<Set<string>>(new Set());
  const [pending, startTransition] = useTransition();
  const visibles = lettres.filter((l) => !retirees.has(l.id));
  const pretes = visibles.filter((l) => !l.refus);
  const communes = pretes.filter((l) => l.sorte === "commune").map((l) => l.id);
  const parEntreprise = pretes.filter((l) => l.sorte === "lettre").map((l) => l.id);
  const relances = pretes.filter((l) => l.sorte === "relance").map((l) => l.id);
  const n = pretes.length;
  const pdf = `/api/courrier?ids=${communes.join(",")}${parEntreprise.length > 0 ? `&lettres=${parEntreprise.join(",")}` : ""}${relances.length > 0 ? `&relances=${relances.join(",")}` : ""}`;
  const compte = { premieres: communes.length + parEntreprise.length, deuxiemes: relances.length };

  function retirer(l: LettreAImprimer) {
    startTransition(async () => {
      let r;
      try {
        r = l.sorte === "lettre" ? await retirerLettreDuCourrier(l.id) : await removeFromMail(l.id);
      } catch {
        r = { error: "Pas de réseau : la lettre est restée. Réessayez." };
      }
      if (r?.error) {
        montrer(r.error, { duree: 8000 });
        return;
      }
      setRetirees((s) => new Set(s).add(l.id));
      montrer("Retirée : elle attend sur son chantier.");
      router.refresh();
    });
  }

  // Une seule lettre d'une entreprise : sa date de relance se montre et se change (relanceProposeePour) ; plusieurs : chacune
  // prend la sienne (la veille de la fin de son enquête quand elle tombe avant), dite dans le panneau.
  const [relance, setRelance] = useState<string | null>(null);
  const seule = parEntreprise.length === 1 && communes.length === 0 && relances.length === 0 ? parEntreprise[0] : null;

  function noterPostees() {
    startTransition(async () => {
      const erreurs: string[] = [];
      try {
        // Les lettres d'une entreprise : « Oui, postée » avec la relance (choisie pour une seule, proposée pour chacune sinon).
        for (const id of parEntreprise) {
          const r = await noterPosteeLettre(id, id === seule ? relance : null);
          if (r.error) erreurs.push(r.error);
        }
        // Les deuxièmes lettres : « Oui, postée » avec la relance proposée par la base (deuxiemeLettrePostee).
        for (const id of relances) {
          const r = await deuxiemeLettrePostee(id, null);
          if ("error" in r) erreurs.push(r.error);
        }
        // Les anciens messages communs : le chemin existant.
        if (communes.length > 0) {
          const r = await markLettersPosted(communes, []);
          if (r?.error) erreurs.push(r.error);
        }
      } catch {
        erreurs.push("Pas de réseau : une partie n'a peut-être pas été notée. Rechargez la page pour voir ce qui reste.");
      }
      setConfirmer(false);
      if (erreurs.length > 0) montrer(erreurs[0], { duree: 8000 });
      else montrer(messagePostees(compte));
      setImprime(false);
      router.refresh();
    });
  }

  return (
    <>
      <EnTeteSousPage retour={retour} titre="Lettres à imprimer" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">{n > 0 ? `${n} lettre${n > 1 ? "s" : ""} à poster` : "Lettres à imprimer"}</h1>
        <p className="mt-1.5 text-[18px] leading-[1.4] font-medium text-pretty">
          {n === 0
            ? "Rien à imprimer pour l'instant."
            : imprime
              ? "Imprimées ? Une fois à la poste, dites-le ici."
              : n > 1
                ? `Un seul PDF pour les ${n}, à glisser dans des enveloppes à fenêtre à droite.`
                : "Le PDF de la lettre, à glisser dans une enveloppe à fenêtre à droite."}
        </p>
        <p className="mt-1.5 text-second text-encre-2">{pour ? `Pour ${pour}` : "Pour toutes vos entreprises"}</p>
      </div>
      <div className="px-3 pt-4">
        {visibles.length === 0 ? (
          <Carte>
            <EtatVide
              icone={Printer}
              titre={pour ? `Aucune lettre à poster pour ${pour}` : "Aucune lettre à poster"}
              action={
                // Après « Oui, postée », la suite (étape 14) : revenir au chantier, à la lettre, ou à l'accueil.
                <div className="mx-auto flex max-w-sm flex-col gap-2">
                  {boutonsListeVide(retour).map((b) => (
                    <BoutonLien key={b.href} href={b.href} large variante={b.principal ? "principal" : "secondaire"}>
                      {b.texte}
                    </BoutonLien>
                  ))}
                </div>
              }
            >
              Une lettre par la poste arrive ici quand vous touchez « Mettre à la poste » sur son écran.
            </EtatVide>
          </Carte>
        ) : (
          <Carte className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
            {visibles.map((l) => (
              <div key={l.id} data-ligne className="flex items-start gap-3.5 px-[18px] py-3">
                <FileText aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
                <div className="min-w-0 flex-1 text-courant">
                  <Link href={l.href} className="font-semibold [overflow-wrap:anywhere] hover:underline">
                    {l.destinataire}
                  </Link>
                  <p className="text-second text-encre-2 [overflow-wrap:anywhere]">{[l.etiquette, l.chantier, l.entreprise].filter(Boolean).join(" · ")}</p>
                  {l.refus && <p className="text-second font-semibold text-erreur">{`Pas imprimée : ${l.refus}`}</p>}
                </div>
                {/* Une deuxième lettre ne se met pas de côté : elle s'ouvre, et s'annule sur son écran. */}
                {l.sorte === "relance" ? (
                  <Link href={l.href} className="inline-flex min-h-12 shrink-0 items-center px-1 text-[15px] font-bold text-action-texte hover:underline">
                    Ouvrir
                  </Link>
                ) : (
                  <button type="button" disabled={pending} onClick={() => retirer(l)} className="inline-flex min-h-12 shrink-0 items-center px-1 text-[15px] font-bold text-action-texte hover:underline disabled:opacity-45">
                    Pas celle-ci
                  </button>
                )}
              </div>
            ))}
          </Carte>
        )}
      </div>

      {n > 0 && (
        <BarreActions
          className="min-[760px]:right-[calc(50%-380px)] min-[760px]:left-[calc(50%-380px)] lg:right-[calc((100%-var(--menu-largeur)-760px)/2)] lg:left-[calc(var(--menu-largeur)+(100%-var(--menu-largeur)-760px)/2)]"
          principal={
            // « C'est posté » toujours là (G8) : après un rechargement, ou des lettres imprimées ailleurs, il reste à portée ;
            // « Imprimer » (ou « Réimprimer ») à côté.
            imprime ? (
              <div className="flex flex-col gap-1">
                <Bouton large icone={Check} onClick={() => setConfirmer(true)} enCours={pending}>
                  C&apos;est posté
                </Bouton>
                <a href={pdf} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 text-[15px] font-bold text-action-texte hover:underline">
                  <Printer aria-hidden className="size-[18px]" />
                  Réimprimer le PDF
                </a>
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                <a href={pdf} target="_blank" rel="noreferrer" onClick={() => setImprime(true)} className={boutonClass({ large: true })}>
                  <Printer aria-hidden />
                  {n > 1 ? `Imprimer les ${n} (un seul PDF)` : "Imprimer la lettre (PDF)"}
                </a>
                <button type="button" onClick={() => setConfirmer(true)} disabled={pending} className="inline-flex min-h-12 items-center justify-center gap-2 text-[15px] font-bold text-action-texte hover:underline disabled:opacity-45">
                  <Check aria-hidden className="size-[18px]" />
                  {n > 1 ? "Déjà imprimées : c'est posté" : "Déjà imprimée : c'est posté"}
                </button>
              </div>
            )
          }
        />
      )}

      <Panneau ouvert={confirmer} onFermer={() => setConfirmer(false)} verrouille={pending} titre={n > 1 ? `Les ${n} lettres sont postées ?` : "La lettre est postée ?"} intro={introPostees(compte)}>
        <div className="flex flex-col gap-2">
          {confirmer && seule && <ChoixRelance draftId={seule} finEnquete={pretes.find((l) => l.id === seule)?.finEnquete ?? null} onChoix={setRelance} />}
          {confirmer && !seule && n > 1 && (
            <p className="rounded-tuile bg-action-douce px-4 py-3 text-courant text-action-texte">Chacune sera relancée 13 jours après, ou la veille de la fin de son enquête si elle tombe avant.</p>
          )}
          <Bouton large icone={Check} onClick={noterPostees} enCours={pending}>
            {n > 1 ? "Oui, postées" : "Oui, postée"}
          </Bouton>
          <Bouton large variante="secondaire" disabled={pending} onClick={() => setConfirmer(false)}>
            Pas encore
          </Bouton>
        </div>
      </Panneau>
    </>
  );
}
