import { Building2, Mail, Phone } from "lucide-react";
import { sousTitreBureau, type Bureau } from "@/architects/carnet";
import { Ligne } from "@/kit/ligne";

/**
 * Un bureau dans le carnet : son canton dans la pastille (l'icône du bureau quand on ne le sait pas), son nom, sa localité et
 * ses chantiers pour vous (« pour vous en 3 mois » : le nombre dit ce qu'il compte), et à droite, d'un coup d'œil, un rond
 * pour l'e-mail et un pour le téléphone quand on les connaît. Sert à la page et à « Voir la suite » (navigateur).
 */
export function LigneBureau({ bureau: b }: { bureau: Bureau }) {
  const contacts = [b.email && "e-mail connu", b.phone && "téléphone connu"].filter(Boolean).join(", ");
  return (
    <Ligne
      href={`/architectes/${b.id}`}
      pastille={b.canton ?? <Building2 />}
      titre={b.name}
      titreSurDeuxLignes
      sousTitre={
        <>
          {/* Le canton se lit aussi en mots (la pastille n'est pas lue). */}
          <span className="sr-only">{b.canton ? `Canton ${b.canton}. ` : "Sans canton. "}</span>
          {sousTitreBureau(b) ?? (b.canton ? null : "Adresse pas connue")}
          {contacts && <span className="sr-only">. {contacts[0].toUpperCase() + contacts.slice(1)}.</span>}
        </>
      }
      sousTitreLong
      etat={
        b.email || b.phone ? (
          <span aria-hidden className="flex gap-1.5">
            {b.email && <Rond icone={Mail} />}
            {b.phone && <Rond icone={Phone} />}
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
