"use client";

import { ArrowRight, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useRef } from "react";
import { cantonsPourChoisir } from "@/architects/cantons";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { Champ, ZoneTexte } from "@/kit/champ";
import { useMessage } from "@/kit/message";
import { Avis } from "@/app/(app)/_outils/avis";
import { Choix } from "@/app/(app)/_outils/champs";
import { ajouterArchitecte, type EtatAjout } from "@/app/(app)/(coque)/architectes/actions";

const CANTONS = cantonsPourChoisir();

/**
 * Le formulaire d'ajout : le nom (obligatoire), le canton, puis comment le joindre, puis une note. Une erreur se dit sous son
 * champ, et le focus va sur le premier champ à corriger. Le bureau existe déjà : rien n'est écrit, un lien mène à sa fiche.
 * Ajouté : le message le dit et sa fiche s'ouvre.
 */
export function FormulaireAjout({ nom, canton }: { nom: string; canton: string }) {
  const router = useRouter();
  const montrer = useMessage();
  const formulaire = useRef<HTMLFormElement>(null);
  const [etat, envoyer, enCours] = useActionState<EtatAjout, FormData>(async (prev, formData) => {
    const rendu = await ajouterArchitecte(prev, formData);
    if (rendu?.cree) {
      montrer(rendu.cree.message);
      router.push(`/architectes/${rendu.cree.id}`);
    }
    return rendu;
  }, null);
  const e = etat?.erreurs ?? {};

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
      <Champ
        label="Nom du bureau ou de la personne"
        name="nom"
        required
        maxLength={200}
        autoComplete="off"
        autoCapitalize="words"
        defaultValue={nom}
        placeholder="Atelier Dupont Architectes"
        erreur={e.nom}
      />
      <Choix label="Canton" name="canton" defaultValue={canton} aide="Celui où se trouve le bureau. Sans canton choisi, il se déduit de l'adresse.">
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
      <Champ label="Adresse" name="adresse" maxLength={300} autoComplete="off" placeholder="Rue du Lac 3, 1003 Lausanne" erreur={e.adresse} />
      <Champ label="E-mail" name="email" type="email" inputMode="email" autoComplete="off" autoCapitalize="none" placeholder="info@bureau.ch" erreur={e.email} />
      <Champ label="Téléphone" name="telephone" type="tel" inputMode="tel" maxLength={40} autoComplete="off" placeholder="021 312 45 67" erreur={e.telephone} />
      <Champ label="Site web" name="site" inputMode="url" autoComplete="off" autoCapitalize="none" placeholder="www.bureau.ch" erreur={e.site} />
      <ZoneTexte label="Note" name="note" rows={3} maxLength={5000} placeholder="Un ami, rencontré sur le chantier de…" aide="Toute l'équipe la lit." erreur={e.note} />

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
