"use client";

import { Check, Clock, ExternalLink, Pen, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Bouton, BoutonRond, RondLien } from "@/kit/bouton";
import { BarreActions } from "@/kit/barre-actions";
import { BarreTour } from "@/kit/barre-tour";
import { Carte } from "@/kit/carte";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { ProgressionChantier } from "@/kit/etapes";
import { Ligne } from "@/kit/ligne";
import { useMessage } from "@/kit/message";
import { PanneauQuestion } from "@/kit/panneau-question";
import { PastilleEntreprise } from "@/kit/pastille";
import { MotACompleter, TexteLettre } from "@/kit/trou";

const RETOUR = { href: "/kit", label: "Pièces v4" };

export function DemoPleinEcran({ vue, arrivee = false }: { vue: "chantier" | "lettre" | "tour"; arrivee?: boolean }) {
  const montrer = useMessage();
  // Message montré à l'arrivée sur la page (comme « Lettre envoyée » après une redirection) : il doit rester affiché.
  useEffect(() => {
    if (arrivee) montrer("Message montré à l'arrivée sur la page");
  }, [arrivee, montrer]);
  const [reponse, setReponse] = useState("");
  const [question, setQuestion] = useState(1);

  if (vue === "lettre") {
    return (
      <>
        <EnTeteSousPage retour={RETOUR} titre="Lettre" action={<BoutonRond icone={Pen} label="Modifier le texte" variante="flottant" />} />
        <div className="px-4 pt-4 pb-6">
          <TexteLettre destinataire="Destinataire, adresse">
            <p>Madame, Monsieur,</p>
            <p>
              Un paragraphe avec <MotACompleter etat={question === 1 ? "courant" : "rempli"}>{question === 1 ? "premier mot" : reponse || "rempli"}</MotACompleter>{" "}
              et <MotACompleter etat={question === 2 ? "courant" : question > 2 ? "rempli" : "vide"}>second mot</MotACompleter> à compléter.
            </p>
            <p>Un autre paragraphe, sans rien à compléter, pour voir le texte défiler sous le panneau.</p>
          </TexteLettre>
        </div>
        <PanneauQuestion
          etiquette={`Question ${Math.min(question, 2)} sur 2`}
          aDroite={
            <button type="button" className="min-h-12 px-2 font-bold text-action-texte" onClick={() => setQuestion((q) => q + 1)}>
              Passer
            </button>
          }
          question="Une question posée en une phrase ?"
          label="Réponse"
          placeholder="Votre réponse"
          valeur={reponse}
          onChange={setReponse}
          onValider={() => {
            setQuestion((q) => q + 1);
            montrer("Réponse gardée");
          }}
        />
      </>
    );
  }

  if (vue === "tour") {
    return (
      <>
        <BarreTour position={4} total={12} quitter={{ href: "/kit" }} />
        <Carte className="mx-4 mt-5 px-5 py-5">
          <p className="text-[15px] font-semibold text-encre-2">Petite ligne de contexte</p>
          <h1 className="mt-2.5 text-titre">Titre de la décision</h1>
          <p className="mt-2 text-[17px]">Une phrase qui décrit ce qu&apos;il y a à décider.</p>
          <div className="flex flex-wrap gap-2 pt-3.5">
            <PastilleEntreprise nom="Entreprise" enAvant />
          </div>
        </Carte>
        <p className="px-5 pt-6 text-phrase font-bold">Une question pour décider ?</p>
        <div className="mt-auto flex flex-col gap-2.5 px-4 pt-4 pb-[calc(16px+var(--zone-bas))]">
          <Bouton large icone={Check} onClick={() => montrer("Gardé", { annuler: () => {} })}>
            Garder
          </Bouton>
          <div className="flex gap-2.5">
            <Bouton large variante="secondaire" icone={Clock} className="flex-1">
              Plus tard
            </Bouton>
            <Bouton large variante="secondaire" icone={X} className="flex-1">
              Écarter
            </Bouton>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <EnTeteSousPage retour={RETOUR} titre="Petit titre gris" action={<RondLien href="/kit" icone={ExternalLink} label="Ouvrir la source" variante="flottant" />} />
      <h1 className="px-5 pt-2.5 text-titre">Titre de la sous-page</h1>
      <p className="px-5 pt-1 text-courant text-encre-2">Une ligne grise qui précise.</p>
      <ProgressionChantier etape={1} />
      <div className="flex flex-col gap-3.5 px-3 pt-5">
        <Carte titre="Une carte">
          <Ligne pastille="AB" titre="Une ligne" sousTitre="Ligne grise" />
          <Ligne pastille="CD" titre="Une autre ligne" sousTitre="Sur deux lignes quand le texte est assez long pour passer à la ligne" sousTitreLong />
        </Carte>
        <Carte titre="Une deuxième carte">
          <p className="px-[18px] pb-3 text-courant text-encre-2">Du texte, pour faire défiler la page sous la barre d&apos;actions fixée en bas.</p>
          <p className="px-[18px] pb-3 text-courant text-encre-2">Le message de retour se pose au-dessus de la barre, jamais dessus.</p>
        </Carte>
      </div>
      <BarreActions
        secondaires={[
          { icone: Clock, label: "Plus tard", onClick: () => montrer("Remis à plus tard", { annuler: () => {} }) },
          { icone: X, label: "Écarter", onClick: () => montrer("Écarté", { annuler: () => {} }) },
        ]}
        principal={
          <Bouton large onClick={() => montrer("Geste principal fait", { annuler: () => ({ error: "exemple d'échec d'annulation" }) })}>
            Bouton principal
          </Bouton>
        }
      />
    </>
  );
}
