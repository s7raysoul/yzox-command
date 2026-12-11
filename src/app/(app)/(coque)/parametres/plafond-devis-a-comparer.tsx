"use client";

import { useState } from "react";
import { Avis } from "@/app/(app)/_outils/avis";
import { Bouton } from "@/kit/bouton";
import { Champ } from "@/kit/champ";
import { Repli } from "@/kit/repli";
import { reglerLePlafond, type Plafond } from "../../_devis-a-comparer-ecrans/appels";
import { useVerrou } from "@/app/(app)/_devis-a-comparer-ecrans/verrou";

const dollars = (n: number) => `${n.toFixed(2).replace(".", ",")} $`;

/**
 * « Devis à comparer » (Réglages, administrateurs seulement) : le plafond du mois de la lecture des devis reçus et de leur
 * rapprochement (décision du patron du 11.12.2026 : 5 dollars), ce qui a été dépensé, ce qui reste. Même allure que
 * « Coordonnées des architectes ».
 */
export function PlafondDevisAComparer({ depart }: { depart: Plafond | null }) {
  const [plafond, setPlafond] = useState(depart);
  const [texte, setTexte] = useState(depart ? String(depart.budgetUsd).replace(".", ",") : "");
  const { enCours, prendre, rendre } = useVerrou();
  const [retour, setRetour] = useState<{ error?: string; message?: string } | null>(null);
  const apercu = plafond === null ? "—" : plafond.budgetUsd <= 0 ? "Arrêtée" : `${dollars(plafond.resteUsd)} restants`;

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    const v = Number(texte.replace(/\s|'/g, "").replace(",", "."));
    if (!texte.trim() || !Number.isFinite(v)) return setRetour({ error: "Le plafond est un montant en dollars, par exemple 5 ou 12,50." });
    if (!prendre()) return;
    setRetour(null);
    const r = await reglerLePlafond(v).catch(() => ({ error: "Pas de réseau : rien n'est changé, réessayez." }));
    rendre();
    if ("error" in r) return setRetour({ error: r.error });
    setPlafond(r);
    setRetour({ message: "Plafond enregistré." });
  }

  return (
    <Repli id="devis-a-comparer" titre="Devis à comparer" apercu={apercu}>
      <p className="px-[18px] pb-2 text-second text-encre-2">
        Chaque devis déposé est lu par l&apos;IA (environ un centime), puis chaque ligne cherche votre poste (quelques centimes). Au plafond, rien
        ne part et l&apos;écran le dit.
      </p>
      {plafond === null ? (
        <div className="px-[18px] pb-2">
          <Avis ton="erreur">Le plafond n&apos;a pas pu être lu : dans le doute, aucune lecture ne part.</Avis>
        </div>
      ) : (
        <dl className="mx-[18px] mb-2 grid grid-cols-3 gap-2 text-center">
          {[
            ["Plafond du mois", dollars(plafond.budgetUsd)],
            ["Dépensé", dollars(plafond.depenseUsd)],
            ["Reste", dollars(plafond.resteUsd)],
          ].map(([titre, valeur]) => (
            <div key={titre} className="rounded-tuile bg-carte-2 px-2 py-2.5">
              <dt className="text-second text-encre-2">{titre}</dt>
              <dd className="text-courant font-bold text-encre tabular-nums">{valeur}</dd>
            </div>
          ))}
        </dl>
      )}
      {plafond !== null && plafond.appels > 0 && (
        <p className="px-[18px] pb-2 text-second text-encre-2">
          Ce mois, {plafond.appels} appel{plafond.appels > 1 ? "s" : ""} à l&apos;IA{plafond.enCours > 0 ? `, dont ${plafond.enCours} en cours (compté${plafond.enCours > 1 ? "s" : ""} au pire jusqu'à son solde)` : ""}.
        </p>
      )}
      <form onSubmit={(e) => void enregistrer(e)} className="space-y-3 px-[18px] pt-1 pb-3">
        <Champ
          label="Plafond par mois, en dollars"
          inputMode="decimal"
          autoComplete="off"
          value={texte}
          onChange={(e) => setTexte(e.target.value)}
          aide="0 : aucune lecture. Une lecture ne part que si le reste du mois la couvre."
        />
        {!enCours && retour?.error && <Avis ton="erreur">{retour.error}</Avis>}
        {!enCours && retour?.message && <Avis ton="fait">{retour.message}</Avis>}
        <Bouton type="submit" enCours={enCours} large className="sm:w-auto">
          {enCours ? "Enregistrement…" : "Enregistrer"}
        </Bouton>
      </form>
    </Repli>
  );
}
