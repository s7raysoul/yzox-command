"use client";

import { CalendarClock, CircleCheck, CircleX, Clock, BellOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { annulerLeLaisserDuDevis, laisserLeDevisRappele, poserLaRelanceDuDevisRappele } from "@/app/(app)/_devis/actions";
import { auReseau } from "@/lib/au-reseau";
import { longDate, todayZurich } from "@/lib/format";
import { bornesRelance } from "@/offers/relance";
import { datesProposees, LAISSE, plusRappele } from "@/quotes/rappel-mots";
import { Bouton } from "@/kit/bouton";
import { Champ } from "@/kit/champ";
import { useMessage } from "@/kit/message";
import { Option, Panneau } from "@/kit/panneau";
import type { DevisServeur } from "./types";

/** Le bouton « gagné » du rappel ouvre « Il l'a déjà signé sur le papier » : il le dit (dernier passage, 18.11.2026). */
export const GAGNE_SIGNE = "Il a signé";

// Le rappel d'un devis, un mois après « Ne pas relancer » (20261117550000, décision du patron du 18.11.2026), sur la page du
// devis, sous « Chez le client » : la question et ses quatre issues, chacune par son chemin. Gagné et perdu : les panneaux
// existants du devis (« Il l'a déjà signé sur le papier », « Abandonner ce devis »). Poser une date : le devis redevient daté.
// Le laisser : plus de rappel, avec « Annuler ». Un refus qui dit « rechargez la page » : la page se relit d'elle-même.

export function RappelDuDevis({ devis, onGagne, onPerdu }: { devis: DevisServeur; onGagne: () => void; onPerdu: () => void }) {
  const router = useRouter();
  const montrer = useMessage();
  const [enCours, demarrer] = useTransition();
  const [dateOuverte, setDateOuverte] = useState(false);
  const [autre, setAutre] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  if (!devis.rappel && !devis.laisse) return null;

  const refus = (r: { error?: string; relire?: boolean }) => {
    montrer(r.error ?? "Enregistrement impossible : réessayez.", { duree: 8000 });
    if (r.relire) router.refresh();
  };

  const laisser = () =>
    demarrer(async () => {
      const r = await auReseau(() => laisserLeDevisRappele(devis.id, devis.companyId));
      if (r.error || !r.laisseLe) return refus(r);
      const laisseLe = r.laisseLe;
      router.refresh();
      montrer(plusRappele(devis.rappel?.client ?? "votre client"), {
        annuler: async () => {
          const u = await auReseau(() => annulerLeLaisserDuDevis(devis.id, devis.companyId, laisseLe));
          router.refresh();
          return u.error ? { error: u.error } : undefined;
        },
      });
    });

  const poser = (jour: string) =>
    demarrer(async () => {
      setErreur(null);
      const r = await auReseau(() => poserLaRelanceDuDevisRappele(devis.id, jour));
      if (r.error) {
        if (r.relire) return refus(r);
        return setErreur(r.error);
      }
      setDateOuverte(false);
      router.refresh();
      montrer(r.message ?? "Relance prévue.");
    });

  const aujourdhui = todayZurich();
  const bornes = bornesRelance(aujourdhui);

  // Une partie à elle, sous un filet (comme « Sa question ») : ses quatre réponses ne se mêlent pas aux autres gestes de la carte.
  return (
    <div data-rappel className="border-t border-filet px-[18px] py-3">
      {devis.rappel ? (
        <>
          <p className="flex items-start gap-3 text-courant font-semibold text-encre">
            <Clock aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
            <span>{devis.rappel.question}</span>
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {/* « Gagné » se dit par ce qu'il ouvre : « Il l'a déjà signé sur le papier » (la question garde « gagné »). */}
            <Bouton variante="secondaire" taille="compacte" icone={CircleCheck} disabled={enCours} onClick={onGagne}>
              {GAGNE_SIGNE}
            </Bouton>
            <Bouton variante="secondaire" taille="compacte" icone={CircleX} disabled={enCours} onClick={onPerdu}>
              Perdu
            </Bouton>
            <Bouton variante="secondaire" taille="compacte" icone={CalendarClock} disabled={enCours} onClick={() => setDateOuverte(true)}>
              Poser une date
            </Bouton>
            <Bouton variante="secondaire" taille="compacte" icone={BellOff} enCours={enCours} onClick={laisser}>
              Le laisser
            </Bouton>
          </div>
        </>
      ) : (
        <>
          <p className="flex items-start gap-3 text-courant text-encre-2">
            <BellOff aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
            <span>{LAISSE}</span>
          </p>
          <Bouton variante="secondaire" taille="compacte" icone={CalendarClock} className="mt-2.5" disabled={enCours} onClick={() => setDateOuverte(true)}>
            Poser une date
          </Bouton>
        </>
      )}
      <Panneau ouvert={dateOuverte} onFermer={() => setDateOuverte(false)} verrouille={enCours} titre="Relancer le client quand ?" intro="Ce jour-là, une relance vous sera proposée : rien ne part sans vous.">
        <div className="flex flex-col gap-2">
          {datesProposees(aujourdhui).map((d) => (
            <Option key={d.jour} icone={CalendarClock} titre={d.titre} detail={longDate(d.jour) ?? undefined} disabled={enCours} onClick={() => poser(d.jour)} />
          ))}
          <Champ label="Une autre date" type="date" value={autre} min={bornes.min} max={bornes.max} onChange={(e) => setAutre(e.target.value)} erreur={erreur ?? undefined} />
          <Bouton large enCours={enCours} disabled={!autre} onClick={() => poser(autre)}>
            Poser cette date
          </Bouton>
        </div>
      </Panneau>
    </div>
  );
}
