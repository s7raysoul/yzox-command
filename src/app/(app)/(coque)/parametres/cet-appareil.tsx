"use client";

import { Building2, Check, Monitor, Moon, Sun, SunMedium, type LucideIcon } from "lucide-react";
import { useId } from "react";
import { nomCourt } from "@/companies/nom-court";
import { iconeDuMetier } from "@/kit/icone-entreprise";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { Avis } from "@/app/(app)/_outils/avis";
import { CaseLigne } from "@/app/(app)/_outils/champs";
import type { Affichage } from "@/app/(app)/shell/affichage";
import { useAffichage } from "@/app/(app)/shell/coque";
import { useEntreprise } from "@/app/(app)/shell/entreprise-choix";

// Réglages, « Cet appareil » (lot 7b) : l'allure (clair, sombre, comme l'appareil, et Soleil) et l'entreprise pour laquelle on
// travaille. Ce sont des cookies de cet appareil, jamais la base : les mêmes réglages que les anciens panneaux (AffichageChoix et
// EntrepriseChoixListe du dossier shell, gardés pour la feuille « Plus »), par les mêmes fonctions (useAffichage, useEntreprise).

const AFFICHAGES: { valeur: Affichage; label: string; icone: LucideIcon }[] = [
  { valeur: "appareil", label: "Comme l'appareil", icone: Monitor },
  { valeur: "clair", label: "Clair", icone: Sun },
  { valeur: "sombre", label: "Sombre", icone: Moon },
];

/** Un choix d'une liste à un seul choix (vrai bouton radio caché) : rond gris à icône, vert coché quand il est pris. */
function ChoixRadio({ nom, coche, onChoisir, icone: Icone, label, detail }: { nom: string; coche: boolean; onChoisir: () => void; icone: LucideIcon; label: string; detail?: string }) {
  return (
    <label className="flex min-h-15 cursor-pointer items-center gap-3.5 rounded-champ px-[18px] py-2 hover:bg-carte-2/60 has-focus-visible:outline-3 has-focus-visible:-outline-offset-3 has-focus-visible:outline-focus">
      <input type="radio" name={nom} checked={coche} onChange={onChoisir} className="peer sr-only" />
      <span aria-hidden className={cn("grid size-10 shrink-0 place-items-center rounded-full transition-colors motion-reduce:transition-none", coche ? "bg-action text-sur-action" : "bg-carte-2 text-encre")}>
        {coche ? <Check className="size-5 stroke-[2.6]" /> : <Icone className="size-5 stroke-2" />}
      </span>
      <span className="min-w-0 text-courant font-semibold text-encre">
        {label}
        {detail && <span className="mt-0.5 block text-second font-medium text-encre-2">{detail}</span>}
      </span>
    </label>
  );
}

export function CetAppareil() {
  const { affichage, soleil, choisir, basculerSoleil, erreur } = useAffichage();
  const entreprise = useEntreprise();
  const id = useId();
  return (
    <Carte titre="Cet appareil" compteur="seulement ici">
      <p className="px-[18px] pb-1 text-second text-encre-2">Ces réglages ne changent rien sur les autres téléphones et ordinateurs de l&apos;équipe.</p>

      {/* Marge et non retrait : la légende d'un <fieldset> se pose au-dessus de son retrait. */}
      <fieldset className="mt-3">
        <legend className="px-[18px] pb-1 text-second font-bold text-encre-2">Couleurs de l&apos;écran</legend>
        {/* Ordinateur : deux colonnes, comme « Je travaille pour » plus bas. */}
        <div className="lg:grid lg:grid-cols-2">
          {AFFICHAGES.map((a) => (
            <ChoixRadio key={a.valeur} nom={`${id}-affichage`} coche={affichage === a.valeur} onChoisir={() => choisir(a.valeur)} icone={a.icone} label={a.label} />
          ))}
        </div>
      </fieldset>
      <div className="px-[18px] pt-1">
        <CaseLigne
          label="Soleil"
          aide={
            <>
              <SunMedium aria-hidden className="mr-1 inline size-4 stroke-2 align-[-3px]" />
              Pour lire dehors : plus de contraste<span className="pointer-fine:hidden">, des boutons plus grands</span>.
            </>
          }
          checked={soleil}
          onChange={basculerSoleil}
        />
        {erreur && <Avis ton="erreur" className="mt-2 mb-2">{erreur}</Avis>}
      </div>

      {entreprise.entreprises.length >= 2 && (
        // Le filet sur une boîte à part : posé sur le <fieldset>, le navigateur couperait le filet par la légende.
        <div className="mt-2 border-t border-filet pt-3">
          <fieldset>
            <legend className="px-[18px] pb-1 text-second font-bold text-encre-2">Je travaille pour</legend>
            {/* Ordinateur : deux colonnes, la carte ne tire pas la colonne de gauche vers le bas. */}
            <div className="lg:grid lg:grid-cols-2">
              <ChoixRadio nom={`${id}-entreprise`} coche={!entreprise.choix} onChoisir={() => entreprise.choisir(null)} icone={Building2} label="Toutes les entreprises" />
              {entreprise.entreprises.map((e) => (
                <ChoixRadio key={e.id} nom={`${id}-entreprise`} coche={entreprise.choix?.id === e.id} onChoisir={() => entreprise.choisir(e.id)} icone={iconeDuMetier(e.material)} label={nomCourt(e)} detail={nomCourt(e) !== e.name ? e.name : undefined} />
              ))}
            </div>
          </fieldset>
          <p className="px-[18px] pt-1 pb-2 text-second text-encre-2">
            Le même choix que les pastilles en haut de l&apos;écran. L&apos;icône de l&apos;application et l&apos;alerte du matin comptent toujours toutes les entreprises.
          </p>
          {entreprise.erreur && <Avis ton="erreur" className="mx-[18px] mb-2">{entreprise.erreur}</Avis>}
        </div>
      )}
    </Carte>
  );
}
