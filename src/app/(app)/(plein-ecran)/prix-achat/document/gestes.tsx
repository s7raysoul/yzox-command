"use client";

import { FileText, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bouton, boutonClass } from "@/kit/bouton";
import { useMessage } from "@/kit/message";
import { garderLeDocument, retirerLeDocument } from "../../../(coque)/prix-achat/actions";

// Les gestes d'un document déposé : « Voir la facture » (un lien signé de courte durée, ouvert par le serveur ; jamais une
// adresse publique ; un document chargé à la main n'a pas de fichier gardé, la page le dit), « Garder quand même » (un total
// différent, un doute, ou rien de lu, dont les prix doivent compter), « Retirer ce document » (déposé par erreur : ses lignes
// et son fichier partent, après confirmation ; l'allure d'un geste qui détruit).

export function GestesDuDocument({ id, aGarder, fichier }: { id: string; aGarder: boolean; fichier: boolean }) {
  const router = useRouter();
  const montrer = useMessage();
  const [enCours, demarrer] = useTransition();
  const [confirmer, setConfirmer] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const agir = (geste: () => Promise<{ error: string } | { ok: true }>, apres: () => void) =>
    demarrer(async () => {
      setErreur(null);
      const r = await geste().catch(() => ({ error: "Pas de réseau : rien n'a changé, réessayez." }));
      if ("error" in r) setErreur(r.error);
      else apres();
    });
  return (
    <div className="space-y-2.5 border-t border-filet px-[18px] py-3">
      {!fichier && <p className="text-second text-encre-2">La facture d&apos;origine n&apos;est pas gardée ici.</p>}
      <div className="flex flex-wrap gap-2">
        {fichier && (
          <a href={`/api/achats/${id}/fichier`} target="_blank" rel="noopener noreferrer" className={boutonClass({ variante: "secondaire", taille: "compacte" })}>
            <FileText aria-hidden />
            Voir la facture
          </a>
        )}
        {aGarder && (
          <Bouton
            variante="secondaire"
            taille="compacte"
            enCours={enCours}
            onClick={() =>
              agir(
                () => garderLeDocument(id),
                () => {
                  montrer("Facture gardée : ses prix comptent.");
                  router.refresh();
                },
              )
            }
          >
            Garder quand même
          </Bouton>
        )}
        {!confirmer && (
          <Bouton variante="discret" taille="compacte" icone={Trash2} className="text-erreur" onClick={() => setConfirmer(true)}>
            Retirer ce document
          </Bouton>
        )}
      </div>
      {confirmer && (
        <div className="space-y-2 rounded-tuile bg-erreur-douce p-3">
          <p className="text-second text-encre">Retirer ce document ? Ses prix et son fichier partent ; la facture pourra être déposée à nouveau.</p>
          <div className="flex flex-wrap gap-2">
            <Bouton
              taille="compacte"
              icone={Trash2}
              className="bg-erreur text-sur-erreur hover:bg-erreur hover:opacity-90"
              enCours={enCours}
              onClick={() =>
                agir(
                  () => retirerLeDocument(id),
                  () => {
                    montrer("Document retiré.");
                    router.push("/prix-achat/factures");
                  },
                )
              }
            >
              Retirer
            </Bouton>
            <Bouton variante="discret" taille="compacte" onClick={() => setConfirmer(false)}>
              Annuler
            </Bouton>
          </div>
        </div>
      )}
      {erreur && (
        <p role="alert" className="text-second font-semibold text-erreur">
          {erreur}
        </p>
      )}
    </div>
  );
}
