"use client";

import { FolderOpen, MapPinPlus, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bouton } from "@/kit/bouton";
import { useMessage } from "@/kit/message";
import { Avis } from "@/app/(app)/_outils/avis";
import { ajouterDuRegistre } from "./actions";

/** Ce que fait le bouton (les libellés sont décidés par l'écran avec la même règle que l'action : raisonDuRegistre). */
export type ModeAjout = "chercher" | "carnet" | "completer" | "confirmer";

const LIBELLES: Record<ModeAjout, { texte: string; lu: (nom: string) => string; enCours: string }> = {
  chercher: { texte: "Ajouter et chercher", lu: (nom) => `Ajouter ${nom} et chercher son e-mail et son téléphone`, enCours: "Ajout…" },
  carnet: { texte: "Ajouter au carnet", lu: (nom) => `Ajouter ${nom} au carnet`, enCours: "Ajout…" },
  completer: { texte: "Ouvrir et ajouter l'adresse du registre", lu: (nom) => `Ouvrir la fiche de ${nom} et y ajouter l'adresse du registre`, enCours: "Ouverture…" },
  confirmer: { texte: "C'est la même entreprise : ajouter son adresse", lu: (nom) => `C'est la même entreprise que ${nom} : ajouter son adresse à la fiche`, enCours: "Enregistrement…" },
};

/**
 * Le bouton d'une entreprise du registre du commerce. « Ajouter et chercher » : la fiche est créée, la recherche de l'e-mail et
 * du téléphone part (dans la limite du plafond), puis la fiche s'ouvre. « Ajouter au carnet » : la fiche est créée, sans
 * recherche (raison individuelle, liquidation, autre activité). « Ouvrir et ajouter l'adresse du registre » : la même
 * entreprise, déjà au carnet, complétée là où elle est vide. « C'est la même entreprise » : le patron confirme un
 * rapprochement incertain. Un appui à la fois ; une erreur se dit sous le bouton. `liste` : la recherche d'où l'on vient.
 */
export function AjouterDuRegistre({ uid, nom, mode: modeDeLEcran, liste }: { uid: string; nom: string; mode: ModeAjout; liste: string }) {
  const router = useRouter();
  const montrer = useMessage();
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  // Le serveur recompte au registre et peut juger « incertain » un rapprochement que l'écran croyait sûr (registre muet, nom
  // très courant) : le bouton devient alors la confirmation, avec le lien vers la fiche, pour ne pas laisser dans une impasse.
  const [incertaine, setIncertaine] = useState<string | null>(null);
  const mode: ModeAjout = incertaine ? "confirmer" : modeDeLEcran;
  const l = LIBELLES[mode];
  const agir = () =>
    demarrer(async () => {
      setErreur(null);
      const r = await ajouterDuRegistre(uid, { confirme: mode === "confirmer", liste }).catch(() => ({ error: "L'ajout n'a pas pu se faire. Vérifiez la connexion et réessayez." }));
      if ("error" in r) return setErreur(r.error);
      if ("incertain" in r) {
        setIncertaine(r.fiche);
        return setErreur(r.incertain);
      }
      montrer(r.message, { suivre: true });
      router.push(r.adresse);
    });
  const Icone = mode === "completer" ? FolderOpen : mode === "confirmer" ? MapPinPlus : UserPlus;
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5">
      {incertaine && (
        <Bouton variante="secondaire" taille="compacte" icone={FolderOpen} onClick={() => router.push(incertaine)} aria-label={`Ouvrir la fiche de ${nom} sans rien y changer`} className="max-sm:w-full">
          Ouvrir la fiche
        </Bouton>
      )}
      <Bouton variante="secondaire" taille="compacte" icone={Icone} enCours={enCours} onClick={agir} aria-label={l.lu(nom)} className="max-sm:w-full">
        {enCours ? l.enCours : l.texte}
      </Bouton>
      {erreur && !enCours && <Avis ton={incertaine ? "attention" : "erreur"}>{erreur}</Avis>}
    </div>
  );
}
