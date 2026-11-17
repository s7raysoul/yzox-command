"use client";

import { CalendarDays, Mail } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { effacerWorksStart, remettreWorksStart, setWorksStart } from "@/today/actions";
import { auReseau } from "@/lib/au-reseau";
import { longDate, todayZurich } from "@/lib/format";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { Champ } from "@/kit/champ";
import { useMessage } from "@/kit/message";

// Le début des travaux d'une affaire gagnée, une seule pièce pour les trois cas : un devis signé (sa page), une lettre signée
// (« Sa réponse ») et une offre gagnée (« Le résultat »). Une date, que les Délais affichent (agenda/events.ts) : trois lundis
// proposés d'un appui (startChoices) ou une date libre, « Changer », « Effacer » avec « Annuler » (setWorksStart,
// effacerWorksStart, remettreWorksStart : les actions de toujours, qui prennent la sorte d'affaire), et « Prévenir le client »
// (un lien mailto: : la messagerie du patron ; l'application n'envoie rien), nommé d'après celui qu'on prévient.

/** La sorte d'affaire, comme les actions : « devis » (quotes), « envoi » (offer_drafts : lettre ou offre gagnée). */
export type SorteDAffaire = "devis" | "envoi";

/**
 * Celui qu'on prévient, que l'appelant passe à la carte : le client d'un devis, l'architecte (ou son bureau) ou un autre
 * destinataire d'une lettre, l'adjudicateur d'une offre. Le bouton et la phrase le nomment ; le texte du message ne change pas.
 */
export type Prevenu = "client" | "architecte" | "destinataire" | "adjudicateur";

const NOM_DU_PREVENU: Record<Prevenu, string> = { client: "le client", architecte: "l'architecte", destinataire: "le destinataire", adjudicateur: "l'adjudicateur" };

/** « Prévenir le client », « Prévenir l'architecte », « Prévenir le destinataire », « Prévenir l'adjudicateur ». */
export const boutonPrevenir = (qui: Prevenu = "client") => `Prévenir ${NOM_DU_PREVENU[qui]}`;

/**
 * Ce que la carte montre : la date posée, le lien « Prévenir … » (null sans date), les trois lundis proposés, et celui qu'on
 * prévient (le client si rien n'est dit).
 */
export type DebutVu = { debut: string | null; prevenir: string | null; choix: { date: string; label: string }[]; qui?: Prevenu };

/** Les bornes que le serveur accepte pour le début des travaux (setWorksStart) : du mois dernier à dans deux ans. */
export function bornesDuDebut(aujourdhui: string): { min: string; max: string } {
  const jour = (n: number) => {
    const d = new Date(`${aujourdhui}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  return { min: jour(-30), max: jour(730) };
}

export const DEBUT_EFFACE = "Début des travaux effacé : il ne figure plus dans les Délais.";

/**
 * « Annuler » après « Effacer » : la date effacée revient telle qu'elle était, même vieille de plus d'un mois, par le jeton que
 * rend effacerWorksStart (remettreWorksStart) ; un refus du serveur est rendu au message (« Annulation impossible : … »).
 */
export async function remettreLeDebut(kind: SorteDAffaire, id: string, annulation: string, apres: () => void): Promise<{ error?: string }> {
  const r = await auReseau(() => remettreWorksStart(kind, id, annulation));
  if (r.error) return { error: r.error };
  apres();
  return {};
}

/** Le lien « Prévenir le client » part sans adresse quand celle du client n'est pas une adresse simple (adresseDuLien). */
export const lienSansAdresse = (lien: string) => lien.startsWith("mailto:?");
export const SANS_ADRESSE_SURE = "Pas d'adresse e-mail sûre pour ce client : vous la choisirez dans votre messagerie.";

/** La même phrase pour celui qu'on prévient : « … pour ce client » (devis, inchangé), « … pour l'architecte », etc. */
export const sansAdresseSure = (qui: Prevenu = "client") =>
  qui === "client" ? SANS_ADRESSE_SURE : `Pas d'adresse e-mail sûre pour ${NOM_DU_PREVENU[qui]} : vous la choisirez dans votre messagerie.`;

/** « Prévenir le client » : c'est le patron qui envoie, depuis sa propre messagerie ; l'application n'envoie rien. */
export const PREVENIR_LE_CLIENT = "Votre messagerie s'ouvre avec le message prêt : vous l'envoyez vous-même.";

/** La carte « Début des travaux » (page d'un devis signé). */
export function CarteDebutDesTravaux({ kind, id, vu }: { kind: SorteDAffaire; id: string; vu: DebutVu }) {
  return (
    <Carte titre="Début des travaux">
      <DebutDesTravauxBloc kind={kind} id={id} vu={vu} />
    </Carte>
  );
}

/**
 * Le contenu de la carte, à poser aussi dans une carte qui existe déjà (« Sa réponse » d'une lettre signée, « Le résultat »
 * d'une offre gagnée) : avec titre, son intitulé « Début des travaux » au-dessus, sous un filet.
 */
export function DebutDesTravauxBloc({
  kind,
  id,
  vu,
  titre = false,
  ancre,
}: {
  kind: SorteDAffaire;
  id: string;
  vu: DebutVu;
  titre?: boolean;
  /** Un ancrage (id de la partie) quand la page n'en a qu'une : « #debut-des-travaux » y mène, sous l'en-tête. */
  ancre?: string;
}) {
  const router = useRouter();
  const montrer = useMessage();
  const aujourdhui = todayZurich();
  const bornes = bornesDuDebut(aujourdhui);
  const [ouvert, setOuvert] = useState(false);
  const [jour, setJour] = useState(vu.debut ?? aujourdhui);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const fixer = (date: string) =>
    demarrer(async () => {
      setErreur(null);
      const r = await auReseau(() => setWorksStart(kind, id, date));
      if (r.error) return setErreur(r.error);
      setOuvert(false);
      montrer(r.message ?? "Début des travaux enregistré : il figure dans les Délais.");
      router.refresh();
    });
  // « Effacer » part d'un appui : le message propose « Annuler », qui remet la date effacée (le jeton du serveur).
  const effacer = () =>
    demarrer(async () => {
      setErreur(null);
      const r = await auReseau(() => effacerWorksStart(kind, id));
      if (r.error) return setErreur(r.error);
      setOuvert(false);
      const annulation = r.annulation;
      montrer(DEBUT_EFFACE, { annuler: annulation ? () => remettreLeDebut(kind, id, annulation, () => router.refresh()) : undefined });
      router.refresh();
    });
  return (
    <div id={ancre} className={titre ? "flex scroll-mt-20 flex-col gap-2.5 border-t border-filet px-[18px] pt-3 pb-3" : "flex scroll-mt-20 flex-col gap-2.5 px-[18px] pb-3"} data-debut-travaux={kind}>
      {titre && <p className="text-second font-bold text-encre-2">Début des travaux</p>}
      {!ouvert ? (
        <>
          <div className="flex min-h-12 items-center gap-3">
            <CalendarDays aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
            <p className="min-w-0 flex-1 text-courant">
              {vu.debut ? (
                <>
                  <b>{longDate(vu.debut)}</b>
                  <span className="block text-second text-encre-2">Il figure dans les Délais.</span>
                </>
              ) : (
                <span className="text-encre-2">Pas encore fixé : il ira dans les Délais.</span>
              )}
            </p>
            <Bouton taille="compacte" variante="secondaire" onClick={() => setOuvert(true)}>
              {vu.debut ? "Changer" : "Le fixer"}
            </Bouton>
          </div>
          {vu.debut && (
            <div className="flex flex-wrap items-center gap-2">
              {vu.prevenir && (
                <BoutonLien href={vu.prevenir} taille="compacte" icone={Mail}>
                  {boutonPrevenir(vu.qui)}
                </BoutonLien>
              )}
              <Bouton taille="compacte" variante="discret" enCours={enCours} onClick={effacer}>
                Effacer
              </Bouton>
            </div>
          )}
          {vu.debut && vu.prevenir && (
            <p className="text-second text-encre-2">
              {PREVENIR_LE_CLIENT}
              {lienSansAdresse(vu.prevenir) && <> {sansAdresseSure(vu.qui)}</>}
            </p>
          )}
          {erreur && (
            <p role="alert" className="text-second font-semibold text-erreur">
              {erreur}
            </p>
          )}
        </>
      ) : (
        <>
          {/* Trois lundis d'un appui (comme l'ancienne page « Chantier signé ») ; la date libre reste dessous. */}
          <div className="flex flex-col gap-2">
            {vu.choix.map((c) => (
              <Bouton key={c.date} taille="compacte" variante="secondaire" className="justify-start" enCours={enCours && jour === c.date} disabled={enCours} onClick={() => {
                setJour(c.date);
                fixer(c.date);
              }}>
                {/* Vu au navigateur : un libellé qui passe à la ligne au téléphone (« Dans deux semaines (lundi 30 novembre) »)
                    restait centré sous les deux autres, alignés à gauche. */}
                <span className="text-left">{c.label}</span>
              </Bouton>
            ))}
          </div>
          <Champ label="Une autre date" type="date" value={jour} min={bornes.min} max={bornes.max} onChange={(e) => setJour(e.target.value)} erreur={erreur} />
          <div className="flex gap-2">
            <Bouton taille="compacte" enCours={enCours} disabled={!jour} onClick={() => fixer(jour)}>
              Enregistrer
            </Bouton>
            <Bouton
              taille="compacte"
              variante="secondaire"
              disabled={enCours}
              onClick={() => {
                setOuvert(false);
                setErreur(null);
                setJour(vu.debut ?? aujourdhui);
              }}
            >
              Annuler
            </Bouton>
          </div>
        </>
      )}
    </div>
  );
}
