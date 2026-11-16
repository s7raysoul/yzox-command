"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useState, useTransition } from "react";
import { formatAmount } from "@/estimates/numbers";
import { Bouton } from "@/kit/bouton";
import { Champ } from "@/kit/champ";
import { Ligne } from "@/kit/ligne";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { SousTitreGroupe } from "@/kit/tuile";
import { Avis } from "@/app/(app)/_outils/avis";
import { deletePriceItem, savePriceItem } from "./actions";
import type { GroupePrix, Prix } from "./groupes";

type Retour = { error?: string; message?: string } | null;

/** Champs d'un prix, communs à l'ajout et à la modification (mêmes noms qu'avant : l'action les lit tels quels). */
export function ChampsPrix({ prix }: { prix?: Prix }) {
  return (
    <div className="space-y-4">
      <Champ label="Désignation" name="designation" required maxLength={500} defaultValue={prix?.designation ?? ""} autoComplete="off" data-autofocus />
      <div className="grid grid-cols-2 gap-3">
        <Champ label="Code CFC" name="cfc" maxLength={30} defaultValue={prix?.cfc ?? ""} placeholder="281.1" autoComplete="off" />
        <Champ label="Unité" name="unit" maxLength={20} defaultValue={prix?.unit ?? ""} placeholder="m2" autoComplete="off" />
      </div>
      <Champ label="Prix unitaire (CHF)" name="unit_price" required inputMode="decimal" defaultValue={prix ? String(prix.unit_price) : ""} placeholder="45.50" autoComplete="off" />
      <Champ label="Notes (facultatif)" name="notes" maxLength={1000} defaultValue={prix?.notes ?? ""} autoComplete="off" />
    </div>
  );
}

/** Le prix d'une ligne : « 45.50 » et « CHF le m2 ». */
function sousLePrix(unite: string | null) {
  return unite ? `CHF le ${unite}` : "CHF";
}

/**
 * La liste des prix d'une entreprise (lot 7b), rangée par code CFC : une ligne par prix (désignation, code, prix et unité). Un
 * appui ouvre le prix dans un panneau, pour le modifier ou le supprimer : savePriceItem et deletePriceItem, telles quelles
 * (une confirmation avant de supprimer, comme avant). Un seul panneau pour toute la liste.
 */
export function ListePrix({ groupes }: { groupes: GroupePrix[] }) {
  const [ouvert, setOuvert] = useState<Prix | null>(null);
  const [cle, setCle] = useState(0);
  const [erreurSuppression, setErreurSuppression] = useState<string | null>(null);
  const [suppression, startSuppression] = useTransition();
  const router = useRouter();
  const montrer = useMessage();
  const [etat, formAction, enCours] = useActionState<Retour, FormData>(async (prev, formData) => {
    if (!ouvert) return prev;
    const rendu = await savePriceItem(ouvert.id, prev, formData);
    if (!rendu?.error) {
      setOuvert(null);
      montrer(rendu?.message ?? "Prix enregistré.");
      router.refresh();
    }
    return rendu;
  }, null);

  function supprimer(prix: Prix) {
    if (!confirm(`Supprimer « ${prix.designation.slice(0, 80)} » de vos prix ?`)) return;
    setErreurSuppression(null);
    startSuppression(async () => {
      const rendu = await deletePriceItem(prix.id).catch(() => ({ error: "Suppression impossible. Réessayez.", message: undefined }));
      if (rendu.error) return setErreurSuppression(rendu.error);
      setOuvert(null);
      montrer(rendu.message ?? "Prix supprimé.");
      router.refresh();
    });
  }

  return (
    <>
      {groupes.map((g) => (
        <section key={g.cle} aria-label={g.titre}>
          <SousTitreGroupe className="flex justify-between gap-3 pt-3">
            <span className="min-w-0">{g.titre}</span>
            <span className="shrink-0 font-semibold">{g.prix.length}</span>
          </SousTitreGroupe>
          {g.prix.map((p) => (
            <Ligne
              key={p.id}
              onClick={() => {
                setCle((k) => k + 1);
                setErreurSuppression(null);
                setOuvert(p);
              }}
              titre={p.designation}
              titreSurDeuxLignes
              sousTitre={[p.cfc && `CFC ${p.cfc}`, p.notes].filter(Boolean).join(", ") || undefined}
              chiffre={formatAmount(Number(p.unit_price))}
              sousChiffre={sousLePrix(p.unit)}
            />
          ))}
        </section>
      ))}

      <Panneau ouvert={ouvert !== null} onFermer={() => setOuvert(null)} verrouille={enCours || suppression} titre="Modifier le prix" intro={ouvert ? ouvert.designation : undefined}>
        {ouvert && (
          <form
            key={cle}
            action={formAction}
            // Soumission manuelle : React ne vide pas les champs quand l'enregistrement échoue.
            onSubmit={(e) => {
              e.preventDefault();
              const formData = new FormData(e.currentTarget);
              startTransition(() => formAction(formData));
            }}
            className="space-y-4"
          >
            <ChampsPrix prix={ouvert} />
            {etat?.error && !enCours && <Avis ton="erreur">{etat.error}</Avis>}
            {erreurSuppression && !suppression && <Avis ton="erreur">{erreurSuppression}</Avis>}
            <Bouton type="submit" large icone={Pencil} enCours={enCours} disabled={suppression}>
              {enCours ? "Enregistrement…" : "Enregistrer le prix"}
            </Bouton>
            <Bouton variante="discret" large icone={Trash2} enCours={suppression} disabled={enCours} onClick={() => supprimer(ouvert)}>
              {suppression ? "Suppression…" : "Supprimer ce prix"}
            </Bouton>
          </form>
        )}
      </Panneau>
    </>
  );
}
