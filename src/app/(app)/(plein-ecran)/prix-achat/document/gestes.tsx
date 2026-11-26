"use client";

import { FileText, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bouton, boutonClass } from "@/kit/bouton";
import { garderLeDocument, retirerLeDocument } from "../../../(coque)/prix-achat/actions";

// Les gestes d'un document déposé : « Voir la facture » (un lien signé de courte durée, ouvert par le serveur ; jamais une
// adresse publique), « Garder quand même » (un total différent, ou rien de lu, dont les prix doivent compter), « Retirer ce
// document » (déposé par erreur : ses lignes et son fichier partent, après confirmation).

export function GestesDuDocument({ id, aGarder, fichier }: { id: string; aGarder: boolean; fichier: boolean }) {
  const router = useRouter();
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
      <div className="flex flex-wrap gap-2">
        {fichier && (
          <a href={`/api/achats/${id}/fichier`} target="_blank" rel="noopener noreferrer" className={boutonClass({ variante: "secondaire", taille: "compacte" })}>
            <FileText aria-hidden />
            Voir la facture
          </a>
        )}
        {aGarder && (
          <Bouton variante="secondaire" taille="compacte" enCours={enCours} onClick={() => agir(() => garderLeDocument(id), () => router.refresh())}>
            Garder quand même
          </Bouton>
        )}
        {!confirmer && (
          <Bouton variante="discret" taille="compacte" icone={Trash2} onClick={() => setConfirmer(true)}>
            Retirer ce document
          </Bouton>
        )}
      </div>
      {confirmer && (
        <div className="space-y-2 rounded-tuile bg-carte-2 p-3">
          <p className="text-second text-encre">Retirer ce document ? Ses prix et son fichier partent ; la facture pourra être déposée à nouveau.</p>
          <div className="flex flex-wrap gap-2">
            <Bouton taille="compacte" enCours={enCours} onClick={() => agir(() => retirerLeDocument(id), () => router.push("/prix-achat"))}>
              Retirer
            </Bouton>
            <Bouton variante="discret" taille="compacte" onClick={() => setConfirmer(false)}>
              Garder le document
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
