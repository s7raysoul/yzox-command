"use client";

import { Percent, Plus, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useState } from "react";
import { Bouton } from "@/kit/bouton";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { Avis } from "@/app/(app)/_outils/avis";
import { marquer, retourDe, type Marque } from "@/app/(app)/_outils/ouverture";
import { addPriceItem } from "./actions";
import { ImportForm } from "./import-form";
import { IndexForm } from "./index-form";
import { ChampsPrix } from "./liste-prix";

type Retour = { error?: string; message?: string } | null;
type Outil = "ajouter" | "importer" | "varier" | null;

/**
 * Les gestes sur toute la liste de prix (lot 7b) : ajouter un prix, importer une liste, augmenter ou baisser tous les prix.
 * Chacun s'ouvre dans un panneau ; les actions sont celles d'avant (addPriceItem, importPriceItems, indexPriceItems), avec
 * leurs confirmations.
 */
export function OutilsPrix({ companyId, count, first }: { companyId: string; count: number; first: { designation: string; unit_price: number } | null }) {
  const [outil, setOutil] = useState<Outil>(null);
  const [cle, setCle] = useState(0);
  const router = useRouter();
  const montrer = useMessage();
  // Le retour est marqué de l'ouverture du panneau (cle) : une erreur d'avant ne revient pas à la réouverture.
  const [etatMarque, formAction, enCours] = useActionState<Marque<NonNullable<Retour>> | null, FormData>(async (prev, formData) => {
    const rendu = await addPriceItem(companyId, prev, formData);
    if (!rendu?.error) {
      setOutil(null);
      montrer(rendu?.message ?? "Prix ajouté.");
      router.refresh();
    }
    return marquer(rendu, cle);
  }, null);
  const etat = retourDe(etatMarque, cle);
  const ouvrir = (o: Outil) => {
    setCle((k) => k + 1);
    setOutil(o);
  };

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Bouton variante="secondaire" taille="compacte" icone={Plus} onClick={() => ouvrir("ajouter")}>
          Ajouter un prix
        </Bouton>
        <Bouton variante="secondaire" taille="compacte" icone={Upload} onClick={() => ouvrir("importer")}>
          {/* « Importer » seul : « Ajouter un prix » et lui tiennent sur une ligne au téléphone ; le panneau dit le reste. */}
          Importer
        </Bouton>
        {count > 0 && (
          <Bouton variante="secondaire" taille="compacte" icone={Percent} onClick={() => ouvrir("varier")}>
            Changer tous les prix
          </Bouton>
        )}
      </div>

      <Panneau ouvert={outil === "ajouter"} onFermer={() => setOutil(null)} verrouille={enCours} titre="Ajouter un prix">
        <form
          key={cle}
          action={formAction}
          // Soumission manuelle : React ne vide pas les champs quand l'ajout échoue.
          onSubmit={(e) => {
            e.preventDefault();
            const formData = new FormData(e.currentTarget);
            startTransition(() => formAction(formData));
          }}
          className="space-y-4"
        >
          <ChampsPrix />
          {etat?.error && !enCours && <Avis ton="erreur">{etat.error}</Avis>}
          <Bouton type="submit" large icone={Plus} enCours={enCours}>
            {enCours ? "Enregistrement…" : "Ajouter"}
          </Bouton>
        </form>
      </Panneau>

      <Panneau
        ouvert={outil === "importer"}
        onFermer={() => setOutil(null)}
        titre="Importer une liste de prix"
        intro="Un fichier Excel (.xlsx) ou CSV avec les colonnes « CFC », « Désignation », « Unité » et « Prix unitaire », et « Notes » si vous voulez. Une ligne de titre peut précéder l'en-tête. 5 Mo au plus."
      >
        <ImportForm key={cle} companyId={companyId} />
      </Panneau>

      <Panneau
        ouvert={outil === "varier"}
        onFermer={() => setOutil(null)}
        titre="Changer tous les prix"
        intro="Une hausse ou une baisse en pour cent sur toute la liste, par exemple une fois par an. Les devis déjà faits gardent leurs prix."
      >
        <IndexForm key={cle} companyId={companyId} count={count} first={first} />
      </Panneau>
    </>
  );
}
