import { PenLine } from "lucide-react";
import { longDate, longDateTime } from "@/lib/format";
import { Carte } from "@/kit/carte";
import type { DevisServeur } from "./types";

// « La signature » sur la page d'un devis signé (reprise de l'ancienne page « Chantier signé ») : la seule preuve visible
// d'une signature en ligne. La signature du client, celle du patron signée d'avance (seulement si elle est figée avec l'envoi
// que le client a signé), le jour et l'heure, les options choisies par leur nom ; signé sur papier, on le dit à la place.
// Vue sans action du serveur, rendue aussi sans navigateur (tests).

function Signature({ titre, image, legende }: { titre: string; image: string | null; legende: string }) {
  return (
    <figure className="min-w-0">
      <p className="text-second font-semibold text-encre-2">{titre}</p>
      {image ? (
        // Plaque blanche dans les deux thèmes : l'encre de la signature est sombre sur fond transparent.
        <div className="mt-1.5 rounded-tuile bg-white p-2 shadow-[inset_0_0_0_1.5px_var(--filet)]">
          {/* eslint-disable-next-line @next/next/no-img-element -- image en data URL, sans optimisation possible */}
          <img src={image} alt={`Signature : ${legende}`} className="mx-auto h-24 w-full object-contain" />
        </div>
      ) : (
        <p className="mt-1.5 flex h-28 items-center justify-center rounded-tuile px-3 text-center text-second text-encre-2 shadow-[inset_0_0_0_1.5px_var(--filet-fort)]">
          Signature non conservée
        </p>
      )}
      <figcaption className="mt-1.5 text-courant font-semibold [overflow-wrap:anywhere]">{legende}</figcaption>
    </figure>
  );
}

export function CarteSignature({ signature, entreprise }: { signature: DevisServeur["signature"]; entreprise: string }) {
  if (!signature) return null;
  if (signature.sorte === "papier") {
    return (
      <Carte titre="La signature">
        <p className="flex items-start gap-3 px-[18px] pb-3 text-courant">
          <PenLine aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
          <span>
            Signé sur papier le <b>{longDate(signature.le)}</b>. Aucune signature en ligne : l&apos;original est le papier signé.
          </span>
        </p>
      </Carte>
    );
  }
  return (
    <Carte titre="La signature">
      <div className="flex flex-col gap-4 px-[18px] pb-3">
        <p className="text-courant">
          Signé en ligne le <b>{longDateTime(signature.le)}</b>.
        </p>
        <div className={signature.patron ? "grid gap-4 sm:grid-cols-2" : "max-w-sm"}>
          {signature.patron && <Signature titre={`Pour ${entreprise}`} image={signature.patron.image} legende={signature.patron.legende} />}
          <Signature titre="Bon pour accord" image={signature.client.image} legende={`${signature.client.nom}, le ${longDateTime(signature.le)}`} />
        </div>
        {signature.options.length > 0 && (
          <div>
            <p className="text-second font-semibold text-encre-2">{signature.options.length === 1 ? "L'option choisie par le client" : `Les ${signature.options.length} options choisies par le client`}</p>
            <ul className="mt-1 list-disc pl-5 text-courant">
              {signature.options.map((o, i) => (
                <li key={`${i}-${o}`} className="[overflow-wrap:anywhere]">
                  {o}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Carte>
  );
}
