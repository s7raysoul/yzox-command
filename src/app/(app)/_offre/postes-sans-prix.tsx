"use client";

import { RotateCw } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { AideMateriel } from "@/app/(app)/_poste-materiel/aide";
import { formatQuantity } from "@/estimates/numbers";
import { BarreActions } from "@/kit/barre-actions";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import type { PosteVu } from "@/offres/bordereau";
import { PRIX_CHANGES_APRES_OUI, texteAEnregistrer, texteDuPrix } from "@/offres/bordereau-ecran";
import { formatChf } from "@/offers/outcomes";
import { usePrixGardes } from "./prix-gardes";

// Les postes sans prix, chiffrés sur place (lot 4) : chaque prix se garde en quittant sa case, sans « Enregistrer »
// (usePrixGardes : enregistrerPrix du développeur, un prix à la fois). Sous chaque case, son état (« Enregistré », « Pas
// enregistré. … ») ; la barre du bas ne reste que pour ce qui a échoué. Après un oui sur une feuille du bordereau : le compte
// rendu est à relire.

export function PostesSansPrix({
  estimateId,
  lu,
  postes,
  compteRenduHref,
  companyId = null,
}: {
  /** L'entreprise de l'offre : sa bibliothèque sert à « Proposer un prix » ; sans elle, l'aide ne se montre pas. */
  companyId?: string | null;
  estimateId: string;
  /** La version du chiffrage affiché (sa date d'enregistrement) : la première repassée à enregistrerPrix. */
  lu: string;
  postes: PosteVu[];
  /** « Voici où iront vos prix » : le compte rendu à relire après un oui. */
  compteRenduHref: string;
}) {
  // La liste de l'arrivée, figée : un poste chiffré ici reste à l'écran avec « Enregistré » (la page relue ne le compte plus).
  const [liste] = useState(postes);
  const g = usePrixGardes({ estimateId, lu, initiaux: liste.map((p) => ({ cle: p.cle, prix: p.unitPrice })) });
  const { total, apresUnOui, echecs } = g;
  const cases = useRef<Record<string, HTMLInputElement | null>>({});

  if (liste.length === 0) return null;
  return (
    <div>
      {apresUnOui && (
        <p role="status" className="mb-3 rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">
          {PRIX_CHANGES_APRES_OUI}{" "}
          <Link href={compteRenduHref} className="underline underline-offset-4">
            Le relire
          </Link>
        </p>
      )}
      <ul className="rounded-carte bg-carte shadow-carte">
        {liste.map((p) => {
          const etat = g.etat(p.cle);
          return (
            <li key={p.cle} className="border-b border-filet px-[18px] py-2.5 last:border-b-0">
              <p className="text-courant font-semibold">{[p.position, p.designation].filter(Boolean).join(" · ")}</p>
              <div className="mt-1 flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <span className="block text-second text-encre-2">{`${formatQuantity(p.quantity)} ${p.unit ?? ""}`.trim()}</span>
                  {/* L'aide devant un poste sans prix (lot « poste-materiel »), en une ligne sous la quantité : elle ouvre le
                      panneau du poste ; jamais dans la case. « Prendre » y met le prix comme une frappe, puis le garde. */}
                  {companyId && (
                    <AideMateriel
                      compact
                      companyId={companyId}
                      designation={p.designation}
                      unite={p.unit ?? ""}
                      prix={g.valeur(p.cle)}
                      titre={p.position ? `Poste ${p.position}` : `Ligne ${p.row}`}
                      onPrendre={(prix) => {
                        g.changer(p.cle, prix);
                        g.quitter(p.cle);
                      }}
                      onTaperPrix={() => setTimeout(() => cases.current[p.cle]?.focus(), 30)}
                    />
                  )}
                </div>
                <label className="flex shrink-0 items-center gap-2">
                  <span className="sr-only">{`Prix unitaire de ${p.position ?? `la ligne ${p.row}`}`}</span>
                  <input
                    ref={(el) => {
                      cases.current[p.cle] = el;
                    }}
                    inputMode="decimal"
                    placeholder="Prix CHF"
                    value={g.valeur(p.cle)}
                    onChange={(e) => g.changer(p.cle, e.target.value)}
                    onBlur={() => g.quitter(p.cle)}
                    // Entrée garde le prix (et ferme le clavier du téléphone).
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        e.currentTarget.blur();
                      }
                    }}
                    enterKeyHint="done"
                    aria-invalid={etat?.sorte === "echec" || undefined}
                    className={cn(
                      "min-h-12 w-32 rounded-[12px] border-[1.5px] bg-carte px-3 text-right text-[16px] text-encre",
                      etat?.sorte === "echec" ? "border-erreur" : etat?.sorte === "garde" ? "border-filet-fort" : "border-presse-point",
                    )}
                  />
                </label>
              </div>
              {etat && (
                <p
                  role={etat.sorte === "echec" ? "alert" : undefined}
                  className={cn("mt-0.5 text-right text-second font-semibold", etat.sorte === "echec" ? "text-erreur" : etat.sorte === "garde" ? "text-action-texte" : "text-encre-2")}
                >
                  {texteDuPrix(etat)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {total !== null && (
        <p className="mt-2 flex items-baseline justify-between gap-3 px-[18px] text-courant">
          <span className="font-semibold">Total des postes chiffrés</span>
          <b className="text-[19px] whitespace-nowrap">{formatChf(total)}</b>
        </p>
      )}
      {/* La barre ne reste que pour ce qui a échoué : un appui renvoie ces prix-là. */}
      {echecs.length > 0 && (
        <BarreActions
          principal={
            <Bouton large icone={RotateCw} onClick={g.renvoyer}>
              {texteAEnregistrer(echecs.length)}
            </Bouton>
          }
        />
      )}
    </div>
  );
}
