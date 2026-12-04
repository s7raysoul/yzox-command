"use client";

import { FolderOpen, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bouton } from "@/kit/bouton";
import { useMessage } from "@/kit/message";
import { Avis } from "@/app/(app)/_outils/avis";
import { ajouterDuRegistre } from "./actions";

/**
 * Le bouton d'une entreprise du registre du commerce : « Ajouter et chercher ses coordonnées » (la fiche est créée, la
 * recherche de l'e-mail et du téléphone part sous le plafond, puis la fiche s'ouvre) ; « Ajouter à mon carnet » pour une
 * raison individuelle ou une entreprise en liquidation (la recherche ne part pas toute seule) ; ou « Ouvrir et compléter sa fiche »
 * quand elle est déjà au carnet sans adresse ni source (complétée là où elle est vide, sans recherche payante). Un appui à la
 * fois ; une erreur se dit sous le bouton.
 */
export function AjouterDuRegistre({ uid, nom, completer = false, chercher = true }: { uid: string; nom: string; completer?: boolean; chercher?: boolean }) {
  const router = useRouter();
  const montrer = useMessage();
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const agir = () =>
    demarrer(async () => {
      setErreur(null);
      const r = await ajouterDuRegistre(uid).catch(() => ({ error: "L'ajout n'a pas pu se faire. Vérifiez la connexion et réessayez." }));
      if ("error" in r) return setErreur(r.error);
      montrer(r.message, { suivre: true });
      router.push(r.adresse);
    });
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5">
      <Bouton
        variante="secondaire"
        taille="compacte"
        icone={completer ? FolderOpen : UserPlus}
        enCours={enCours}
        onClick={agir}
        aria-label={completer ? `Ouvrir et compléter la fiche de ${nom}` : chercher ? `Ajouter ${nom} et chercher ses coordonnées` : `Ajouter ${nom} à mon carnet`}
        className="max-sm:w-full"
      >
        {enCours ? (completer ? "Ouverture…" : "Ajout…") : completer ? "Ouvrir et compléter sa fiche" : chercher ? "Ajouter et chercher ses coordonnées" : "Ajouter à mon carnet"}
      </Bouton>
      {erreur && !enCours && <Avis ton="erreur">{erreur}</Avis>}
    </div>
  );
}
