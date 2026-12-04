import { Building2, CircleHelp, Mail, MailX, Phone, UserRound } from "lucide-react";
import { ficheDepuisLaListe, motDeLaNature, sousTitreFiche, type Fiche } from "@/architects/carnet";
import { Ligne } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";

/**
 * Une fiche du carnet. La pastille dit d'un coup d'œil ce que c'est : un immeuble pour un bureau, une silhouette pour une
 * personne, un point d’interrogation pour une fiche pas encore classée. Dessous : le bureau d'une personne, le lieu (« Bulle,
 * FR »), les personnes d'un bureau, ses chantiers pour vous. À droite, un rond vert pour l'e-mail et un pour le téléphone
 * quand on les connaît ; pour une fiche marquée, « Ne plus contacter » à leur place (sobre, en gris). Sert à la page et à
 * « Voir la suite » (navigateur).
 */
export function LigneFiche({ fiche: f, liste = "" }: { fiche: Fiche; liste?: string }) {
  const contacts = [f.email && "e-mail connu", f.phone && "téléphone connu"].filter(Boolean).join(", ");
  const Icone = f.nature === "bureau" ? Building2 : f.nature === "personne" ? UserRound : CircleHelp;
  return (
    <Ligne
      // La liste d'où l'on vient (une recherche, un canton) suit : le rond retour de la fiche y ramène.
      href={ficheDepuisLaListe(f.id, liste)}
      pastille={<Icone />}
      titre={f.name}
      titreSurDeuxLignes
      sousTitre={
        <>
          {/* La nature et le canton se lisent aussi en mots (la pastille n'est pas lue). */}
          <span className="sr-only">{`${motDeLaNature(f.nature)}. ${f.canton ? "" : "Sans canton. "}`}</span>
          {sousTitreFiche(f) ?? "Adresse pas connue"}
          {f.ne_plus_contacter ? (
            <span className="sr-only">. Ne plus contacter.</span>
          ) : (
            contacts && <span className="sr-only">. {contacts[0].toUpperCase() + contacts.slice(1)}.</span>
          )}
        </>
      }
      sousTitreLong
      // Au téléphone, la marque passe sous le texte (la place manque à droite) ; sur un écran plus large, à droite.
      detail={
        f.ne_plus_contacter ? (
          <span aria-hidden className="inline-flex items-center gap-1.5 font-semibold text-encre-2 sm:hidden">
            <MailX className="size-4 stroke-2" />
            Ne plus contacter
          </span>
        ) : undefined
      }
      etat={
        f.ne_plus_contacter ? (
          <span aria-hidden className="max-sm:hidden">
            <Pastille ton="neutre" icone={MailX}>
              Ne plus contacter
            </Pastille>
          </span>
        ) : f.email || f.phone ? (
          <span aria-hidden className="flex gap-1.5">
            {f.email && <Rond icone={Mail} />}
            {f.phone && <Rond icone={Phone} />}
          </span>
        ) : undefined
      }
    />
  );
}

function Rond({ icone: Icone }: { icone: typeof Mail }) {
  return (
    <span className="grid size-8 place-items-center rounded-full bg-action-douce text-action-texte">
      <Icone className="size-4 stroke-[2.2]" />
    </span>
  );
}
