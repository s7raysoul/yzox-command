"use client";

import { ArrowRight, Building2, UserPlus, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { cantonsPourChoisir } from "@/architects/cantons";
import type { Nature } from "@/architects/carnet";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { Champ, ZoneTexte } from "@/kit/champ";
import { cn } from "@/kit/cn";
import { useMessage } from "@/kit/message";
import { Avis } from "@/app/(app)/_outils/avis";
import { Choix } from "@/app/(app)/_outils/champs";
import { ajouterArchitecte, type BureauTrouve, type EtatAjout } from "@/app/(app)/(coque)/architectes/actions";
import { ChoixDuBureau } from "../choix-du-bureau";

const CANTONS = cantonsPourChoisir();

// Les mots du formulaire suivent le choix du haut. Les exemples grisés ne peuvent pas passer pour une vraie fiche : une
// indication de forme, jamais un faux nom ni un faux numéro qui pourrait exister.
const MOTS: Record<Nature | "?", { nom: string; exempleNom: string; adresse: string }> = {
  bureau: { nom: "Nom du bureau", exempleNom: "Nom complet, avec Sàrl ou SA s'il y a lieu", adresse: "Adresse du bureau" },
  personne: { nom: "Prénom et nom", exempleNom: "Prénom Nom", adresse: "Adresse" },
  "?": { nom: "Nom du bureau ou de la personne", exempleNom: "Nom complet", adresse: "Adresse" },
};

/**
 * Le formulaire d'ajout : d'abord « Un bureau » ou « Une personne » (les mots qui suivent changent avec), le nom (obligatoire),
 * pour une personne son bureau (cherché dans le carnet quand on tape), le canton, puis comment le joindre, puis une note. Une
 * erreur se dit sous son champ, et le focus va sur le premier champ à corriger. Déjà dans le carnet : rien n'est écrit, un
 * lien mène à sa fiche. Ajouté : le message le dit et sa fiche s'ouvre.
 */
export function FormulaireAjout({ nom, canton, nature: natureDonnee, bureau }: { nom: string; canton: string; nature: Nature | null; bureau: BureauTrouve | null }) {
  const router = useRouter();
  const montrer = useMessage();
  const formulaire = useRef<HTMLFormElement>(null);
  const [nature, setNature] = useState<Nature | null>(natureDonnee);
  const [etat, envoyer, enCours] = useActionState<EtatAjout, FormData>(async (prev, formData) => {
    const rendu = await ajouterArchitecte(prev, formData);
    if (rendu?.cree) {
      montrer(rendu.cree.message);
      router.push(`/architectes/${rendu.cree.id}`);
    }
    return rendu;
  }, null);
  const e = etat?.erreurs ?? {};
  const mots = MOTS[nature ?? "?"];

  // Le premier champ à corriger prend le focus (le lecteur d'écran lit son message, lié au champ).
  useEffect(() => {
    if (!etat?.erreurs) return;
    formulaire.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [etat]);

  return (
    <form
      ref={formulaire}
      action={envoyer}
      noValidate
      // Envoi à la main : React ne vide pas les champs quand l'ajout est refusé.
      onSubmit={(ev) => {
        ev.preventDefault();
        const formData = new FormData(ev.currentTarget);
        startTransition(() => envoyer(formData));
      }}
      className="flex flex-col gap-4 px-5 pt-5 pb-6"
    >
      <fieldset>
        <legend className="mx-1 mb-1.5 text-second font-semibold text-encre-2">Vous ajoutez</legend>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { v: "bureau", texte: "Un bureau", icone: Building2 },
              { v: "personne", texte: "Une personne", icone: UserRound },
            ] as const
          ).map((c) => (
            <label
              key={c.v}
              className={cn(
                "flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-champ border-2 px-3 text-[17px] font-semibold transition-colors motion-reduce:transition-none",
                "has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus",
                nature === c.v ? "border-encre bg-encre text-fond" : "border-filet-fort bg-carte text-encre hover:bg-carte-2",
              )}
            >
              <input type="radio" name="nature" value={c.v} checked={nature === c.v} onChange={() => setNature(c.v)} className="sr-only" />
              <c.icone aria-hidden className="size-5 stroke-2" />
              {c.texte}
            </label>
          ))}
        </div>
        {e.nature && <Avis ton="erreur" className="mt-2">{e.nature}</Avis>}
      </fieldset>

      <Champ
        label={mots.nom}
        name="nom"
        required
        maxLength={200}
        autoComplete="off"
        autoCapitalize="words"
        defaultValue={nom}
        placeholder={mots.exempleNom}
        erreur={e.nom}
      />
      {nature === "personne" && (
        <ChoixDuBureau
          name="bureau"
          label="Son bureau (facultatif)"
          initial={bureau}
          aide="Seulement un bureau déjà dans le carnet."
          erreur={e.bureau}
          desactive={enCours}
        />
      )}
      <Choix label="Canton" name="canton" defaultValue={canton} aide={`Celui où ${nature === "personne" ? "elle travaille" : "se trouve le bureau"}. Sans canton choisi, il se déduit de l'adresse.`}>
        <option value="">Je ne sais pas</option>
        <optgroup label="Cantons de l'application">
          {CANTONS.filter((c) => c.application).map((c) => (
            <option key={c.sigle} value={c.sigle}>
              {c.nom}
            </option>
          ))}
        </optgroup>
        <optgroup label="Autres cantons">
          {CANTONS.filter((c) => !c.application).map((c) => (
            <option key={c.sigle} value={c.sigle}>
              {c.nom}
            </option>
          ))}
        </optgroup>
      </Choix>
      {e.canton && <Avis ton="erreur">{e.canton}</Avis>}
      <Champ label={mots.adresse} name="adresse" maxLength={300} autoComplete="off" placeholder="Rue et numéro, NPA et localité" erreur={e.adresse} />
      <Champ label="E-mail" name="email" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" placeholder="nom@exemple.ch" erreur={e.email} />
      <Champ label="Téléphone" name="telephone" type="tel" inputMode="tel" maxLength={40} autoComplete="off" placeholder="000 000 00 00" erreur={e.telephone} />
      <Champ label="Site web" name="site" inputMode="url" autoComplete="off" autoCapitalize="none" placeholder="www.exemple.ch" erreur={e.site} />
      <ZoneTexte label="Note" name="note" rows={3} maxLength={5000} placeholder="Comment vous le connaissez, ce qu'il faut savoir" aide="Toute l'équipe la lit." erreur={e.note} />

      {etat?.existe && !enCours && (
        <div className="flex flex-col gap-2.5 rounded-champ bg-presse-fond px-4 py-3" role="alert">
          <p className="text-courant font-semibold text-presse">{etat.existe.message} Rien n&apos;a été ajouté.</p>
          <BoutonLien href={`/architectes/${etat.existe.id}`} variante="secondaire" taille="compacte" icone={ArrowRight} className="self-start">
            Ouvrir sa fiche
          </BoutonLien>
        </div>
      )}
      {etat?.error && !enCours && <Avis ton="erreur">{etat.error}</Avis>}

      <Bouton type="submit" large icone={UserPlus} enCours={enCours || Boolean(etat?.cree)}>
        {enCours || etat?.cree ? "Ajout…" : "Ajouter au carnet"}
      </Bouton>
    </form>
  );
}
