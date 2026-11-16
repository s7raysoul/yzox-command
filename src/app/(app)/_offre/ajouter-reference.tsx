"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bouton } from "@/kit/bouton";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { ajouterReference, type SaisieReference } from "./actions";
import { queNom } from "@/lettres/mots";

// « Ajouter une référence » (étape 4, D9) : sur la carte de l'entreprise et sur l'écran de l'offre, une référence rangée
// (company_references) en un panneau : ce qui a été fait (demandé), pour qui, où, quand, combien.

const CHAMP =
  "min-h-13 w-full rounded-[14px] border-[1.5px] border-filet-fort bg-carte px-3.5 text-[17px] text-encre placeholder:text-encre-3 focus:border-action focus:outline-none";

const VIDE: SaisieReference = { objet: "", maitre_ouvrage: "", lieu: "", annee: "", volume: "" };

export function AjouterReference({ companyId, nom }: { companyId: string; nom: string }) {
  const router = useRouter();
  const montrer = useMessage();
  const [ouvert, setOuvert] = useState(false);
  const [v, setV] = useState<SaisieReference>(VIDE);
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function enregistrer() {
    startTransition(async () => {
      let r;
      try {
        r = await ajouterReference(companyId, v);
      } catch {
        r = { error: "Pas de réseau : la référence n'est pas enregistrée. Réessayez." };
      }
      if (r.error) {
        setErreur(r.error);
        return;
      }
      setOuvert(false);
      setV(VIDE);
      montrer(r.message ?? "Référence ajoutée.");
      router.refresh();
    });
  }

  const champ = (cle: keyof SaisieReference, label: string, exemple: string, extra?: { inputMode?: "numeric"; aide?: string }) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`ref-${cle}`} className="px-1 text-second font-semibold text-encre-2">
        {label}
      </label>
      <input id={`ref-${cle}`} value={v[cle] ?? ""} inputMode={extra?.inputMode} placeholder={exemple} onChange={(e) => setV({ ...v, [cle]: e.target.value })} className={CHAMP} />
      {extra?.aide && <p className="px-1 text-second text-encre-2">{extra.aide}</p>}
    </div>
  );

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOuvert(true);
          setErreur(null);
        }}
        className="flex min-h-12 items-center gap-2 px-[18px] text-courant font-bold text-action-texte hover:underline"
      >
        <Plus aria-hidden className="size-5" />
        Ajouter une référence
      </button>
      <Panneau
        ouvert={ouvert}
        onFermer={() => setOuvert(false)}
        verrouille={pending}
        titre="Ajouter une référence"
        intro={`Un chantier ${queNom(nom)} a fait : il sera proposé dans ses offres.`}
        pied={
          <div className="flex flex-col gap-1.5">
            {erreur && (
              <p role="alert" className="text-second font-semibold text-erreur">
                {erreur}
              </p>
            )}
            <Bouton large onClick={enregistrer} enCours={pending}>
              Ajouter la référence
            </Bouton>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          {champ("objet", "Ce qui a été fait", "Rénovation de 24 salles de bains")}
          {champ("maitre_ouvrage", "Pour qui (facultatif)", "Commune, coopérative, privé…")}
          {champ("lieu", "Où (facultatif)", "Localité")}
          {champ("annee", "Année (facultatif)", "2024", { inputMode: "numeric" })}
          {champ("volume", "Volume (facultatif)", "Carrelage 900 m², ou un montant")}
        </div>
      </Panneau>
    </>
  );
}
