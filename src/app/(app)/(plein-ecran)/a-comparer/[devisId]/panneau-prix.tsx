"use client";

import { Library } from "lucide-react";
import { useState } from "react";
import { Bouton } from "@/kit/bouton";
import { Champ } from "@/kit/champ";
import { OptionCase, Panneau } from "@/kit/panneau";
import { parUniteEnMots, prixTape, UNITES_A_CHOISIR, uniteADemander, type LigneEcran } from "../../../_devis-a-comparer-ecrans/ecran";
import { Choix } from "./choix-de-la-cible";
import type { Geste } from "./comparaison";
import { useVerrou } from "@/app/(app)/_devis-a-comparer-ecrans/verrou";

// « Donner mon prix » (décisions du patron du 11.12.2026) : son prix, SES mots pour ce travail (jamais pré-remplis, ni avec
// la désignation ni avec le prix de l'autre entreprise : un des vrais devis interdit de reprendre son texte), l'unité quand le
// devis reçu ne l'imprime pas, et « Aussi dans mes prix posés » cochée d'office, qu'il peut décocher. Le serveur refait tout
// (mots trop proches des leurs, personne dans le texte, prix invalide) et sa phrase se lit ici, sous le champ qui la cause.

export function PanneauPrix({ ligne: l, prixDepart, entreprise, geste, fermer }: { ligne: LigneEcran; prixDepart: string; entreprise: string; geste: Geste; fermer: () => void }) {
  const chapitre = l.niveau === "chapitre";
  const demanderUnite = chapitre || uniteADemander(l);
  // Son prix à lui (tapé sur la ligne) peut suivre ; jamais leur prix.
  const [prix, setPrix] = useState(prixDepart);
  const [mots, setMots] = useState("");
  // Un chapitre au forfait : « Le forfait » est choisi à l'écran, sous ses yeux, et se change ; jamais une unité cachée.
  const [unite, setUnite] = useState<string>(chapitre ? "fft" : "");
  const [autreUnite, setAutreUnite] = useState("");
  const [prixPoses, setPrixPoses] = useState(true);
  const { enCours, prendre, rendre } = useVerrou();
  const [erreur, setErreur] = useState<{ champ: "prix" | "mots" | "unite" | null; texte: string } | null>(null);
  const par = chapitre ? null : parUniteEnMots(l.leur.unite);

  async function envoyer() {
    if (enCours) return;
    const p = prixTape(prix);
    if (p === null) return setErreur({ champ: "prix", texte: "Tapez votre prix en CHF, par exemple 2890 ou 12.50." });
    if (!mots.trim()) return setErreur({ champ: "mots", texte: "Écrivez vos mots pour ce travail : ils seront ceux de votre prix posé et de votre devis." });
    const u = unite === "autre" ? autreUnite.trim() : unite;
    if (demanderUnite && prixPoses && !u) return setErreur({ champ: "unite", texte: "Choisissez l'unité de ce prix : elle n'est pas imprimée sur le devis reçu." });
    setErreur(null);
    if (!prendre()) return;
    const e = await geste(l.rang, { sorte: "prix", prix: p, designation: mots, prixPoses, ...(demanderUnite && u ? { unite: u } : {}) }, prixPoses ? "Votre prix est posé sur cette ligne." : "Votre prix est posé sur cette ligne, pour cette comparaison seulement.");
    rendre();
    if (!e) return fermer();
    setErreur({ champ: /mots|Écrivez/i.test(e) ? "mots" : /unité/i.test(e) ? "unite" : /prix/i.test(e) && !/prix posé/i.test(e) ? "prix" : null, texte: e });
  }

  return (
    <Panneau
      ouvert
      onFermer={fermer}
      titre={chapitre ? "Votre prix pour ce chapitre" : "Votre prix pour cette ligne"}
      intro={<span className="line-clamp-2">{l.leur.designation}</span>}
      verrouille={enCours}
      pied={
        <div className="space-y-2">
          {erreur && erreur.champ === null && (
            <p role="alert" className="px-1 text-second font-semibold text-erreur">
              {erreur.texte}
            </p>
          )}
          <Bouton large enCours={enCours} onClick={() => void envoyer()}>
            {enCours ? "Enregistrement…" : "Comparer"}
          </Bouton>
        </div>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void envoyer();
        }}
      >
        <Champ
          label={chapitre ? "Votre total pour ce chapitre, en CHF" : `Votre prix${par ? `, ${par}` : ""}, en CHF`}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={prix}
          onChange={(e) => setPrix(e.target.value)}
          erreur={erreur?.champ === "prix" ? erreur.texte : null}
          aide={chapitre ? "Le prix de tout ce chapitre chez vous, hors TVA." : "Hors TVA, comme vos prix posés."}
        />
        <Champ
          label="Vos mots pour ce travail"
          autoComplete="off"
          value={mots}
          onChange={(e) => setMots(e.target.value)}
          placeholder="Comme dans vos devis"
          erreur={erreur?.champ === "mots" ? erreur.texte : null}
          aide="Écrivez-le comme vous l'écririez dans votre devis. Le texte de l'autre entreprise ne peut pas être repris."
        />
        {demanderUnite && (
          <fieldset>
            <legend className="mx-1 mb-2 text-second font-semibold text-encre-2">{chapitre ? "Unité" : "Unité de votre prix (le devis reçu n'en imprime pas)"}</legend>
            <div role="radiogroup" className="flex flex-wrap gap-2">
              {UNITES_A_CHOISIR.map((x) => (
                <Choix key={x.valeur} pris={unite === x.valeur} onClick={() => setUnite(x.valeur)}>
                  {x.texte}
                </Choix>
              ))}
              <Choix pris={unite === "autre"} onClick={() => setUnite("autre")}>
                Autre
              </Choix>
            </div>
            {unite === "autre" && <Champ className="mt-3" label="Votre unité" maxLength={20} value={autreUnite} onChange={(e) => setAutreUnite(e.target.value)} placeholder="par exemple : jeu" />}
            {erreur?.champ === "unite" && (
              <p role="alert" className="mx-1 mt-1.5 text-second font-semibold text-erreur">
                {erreur.texte}
              </p>
            )}
          </fieldset>
        )}
        <OptionCase
          icone={Library}
          coche={prixPoses}
          onBasculer={() => setPrixPoses((x) => !x)}
          titre={`Aussi dans mes prix posés, ${entreprise}`}
          detail={prixPoses ? "Il servira pour vos prochains devis. Décochez pour le garder à cette comparaison seulement." : "Seulement pour cette comparaison : vos prix posés ne changent pas."}
        />
        <button type="submit" hidden />
      </form>
    </Panneau>
  );
}
