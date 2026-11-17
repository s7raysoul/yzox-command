"use client";

import { MapPin } from "lucide-react";
import { Fragment, useState } from "react";
import { adresseCommune, aLaCommune } from "@/chantiers/commune";
import { Carte, LienCarte } from "@/kit/carte";
import { LieuEtCanton, Ligne } from "@/kit/ligne";
import type { AreaMark } from "@/map/territory";
import { MapLoader } from "./map-loader";
import { nomCommune } from "./phrases";
import type { MapBase, MapData, MapFocus } from "./types";

/**
 * La carte et, à côté (ordinateur) ou dessous (téléphone), les communes qui ont le plus de chantiers. Toucher une commune
 * amène la carte sur elle, au zoom de ses chantiers : les nombres de la liste sont ceux des points de la carte (la même
 * lecture), jamais ceux d'une autre liste.
 */
export function CarteEtCommunes({
  data,
  base,
  focus,
  today,
  days,
  communes,
  entreprise = null,
  toutes = false,
}: {
  data: MapData;
  base: MapBase | null;
  focus: MapFocus | null;
  today: string;
  days: number;
  communes: AreaMark[];
  /** L'entreprise du lien de la carte (?entreprise=), gardée dans la liste d'une commune. */
  entreprise?: string | null;
  /** « Toutes » est choisi (aucune entreprise montrée) : la légende le dit. */
  toutes?: boolean;
}) {
  const [vers, setVers] = useState<{ lat: number; lon: number; cle: number } | null>(null);
  // La commune touchée : la carte s'y rend, et sa liste complète (tous ses chantiers, Chantiers) se propose dessous.
  const [choisie, setChoisie] = useState<AreaMark | null>(null);
  const lienListe = choisie && (
    <LienCarte href={adresseCommune(nomCommune(choisie.label), choisie.key.split(":")[0], entreprise)}>
      {`Tous les chantiers ${aLaCommune(nomCommune(choisie.label))} (${choisie.key.split(":")[0]}), en liste`}
    </LienCarte>
  );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-5">
      <div className="flex min-w-0 flex-col gap-3.5">
        <MapLoader data={data} base={base} focus={focus} today={today} days={days} vers={vers} toutes={toutes} />
        {/* La commune touchée, au téléphone : sa liste se propose juste sous la carte, là où l'écran vient de remonter (au bas
            de la liste des communes, elle restait hors de vue). */}
        {lienListe && <Carte className="lg:hidden">{lienListe}</Carte>}
      </div>
      {communes.length > 0 && (
        <Carte titre="Où il y en a le plus" className="lg:sticky lg:top-6">
          <p className="px-[18px] pb-1 text-second text-encre-2">Touchez une commune pour y aller sur la carte.</p>
          {communes.map((c) => {
            const canton = c.key.split(":")[0];
            return (
              <Fragment key={c.key}>
                <Ligne
                  pastille={<MapPin />}
                  tonPastille={c.closingToday ? "presse" : "neutre"}
                  // « Carouge (GE) » s'écrit « Carouge, GE » : le canton n'est pas dit deux fois.
                  titre={<LieuEtCanton lieu={nomCommune(c.label)} canton={canton} />}
                  titreSurDeuxLignes
                  sousTitre={c.closingToday ? "Au moins un ferme aujourd'hui" : c.closingSoon ? "Au moins un ferme d'ici 7 jours" : undefined}
                  sousTitreLong
                  chiffre={c.relevant}
                  sousChiffre={c.relevant > 1 ? "chantiers" : "chantier"}
                  onClick={() => {
                    setVers((v) => ({ lat: c.lat, lon: c.lon, cle: (v?.cle ?? 0) + 1 }));
                    setChoisie(c);
                  }}
                />
                {/* À l'ordinateur, juste sous la commune touchée : sa liste reste à côté de la carte, sans défiler. */}
                {lienListe && choisie?.key === c.key && <div className="max-lg:hidden">{lienListe}</div>}
              </Fragment>
            );
          })}
        </Carte>
      )}
    </div>
  );
}
