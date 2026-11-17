import { Mail, MessageCircle, Phone } from "lucide-react";
import { longDateTime } from "@/lib/format";
import { Bouton, BoutonLien } from "@/kit/bouton";

// Répondre à la question d'un client (décision du patron du 17.11.2026 : « Oui, allume-le », interrupteur éteint par défaut).
// Vues sans action du serveur, rendues aussi sans navigateur (tests) : l'e-mail tel qu'il partira, et la question avec ce
// qu'on peut en faire selon que l'envoi est allumé ou non.

/** Repère posé par la page serveur à la place de la réponse dans le modèle (emailDeReponse) ; l'écran y met ce qui est tapé. */
export const ICI_LA_REPONSE = "⁣réponse⁣";

export type EtatDesReponses = { sorte: "allume"; de: string; a: string } | { sorte: "eteint"; pourquoi: string };

/** Allumé seulement quand tout y est : l'interrupteur, la boîte d'envoi de l'entreprise, un e-mail du client. Sinon, pourquoi. */
export function etatDesReponses(o: { ouvertes: boolean; expediteur: string | null; entreprise: string; email: string }): EtatDesReponses {
  if (!o.ouvertes) return { sorte: "eteint", pourquoi: "La réponse par e-mail depuis l'application n'est pas allumée : répondez depuis votre messagerie, ou appelez le client." };
  if (!o.expediteur) return { sorte: "eteint", pourquoi: `L'envoi par e-mail n'est pas réglé pour ${o.entreprise} : répondez depuis votre messagerie, ou appelez le client.` };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.email.trim())) return { sorte: "eteint", pourquoi: "Le client n'a pas d'e-mail connu : appelez-le." };
  return { sorte: "allume", de: o.expediteur, a: o.email.trim() };
}

/** L'e-mail tel qu'il partira : l'objet et le modèle du serveur (emailDeReponse), la réponse tapée à sa place. */
export function emailTelQuIlPartira(apercu: { objet: string; modele: string }, reponse: string) {
  return { objet: apercu.objet, corps: apercu.modele.replace(ICI_LA_REPONSE, reponse.trim() || "…") };
}

/** La réponse part de la boîte d'envoi de l'entreprise, avec une copie cachée à cette boîte, sans lien du devis. */
export const COPIE_CACHEE = "Une copie arrive dans la boîte de l'entreprise. Aucun lien du devis n'est joint.";

/**
 * L'adresse relue sur le devis au moment d'envoyer (lireLAdresseDeLaReponse) : si elle a changé depuis la préparation de la
 * réponse, on le dit, avec celle à laquelle elle partira ; sinon null.
 */
export function avisAdresse(lue: { destinataire: string | null; changee: boolean } | null): string | null {
  if (!lue?.changee) return null;
  return lue.destinataire
    ? `L'adresse du client a changé depuis que vous avez préparé cette réponse : elle partira à ${lue.destinataire}.`
    : "L'adresse du client a été retirée depuis que vous avez préparé cette réponse : ajoutez son e-mail, ou appelez-le.";
}

/** De quelle adresse, à qui, l'objet, et le texte entier : rien d'autre ne part. */
export function ApercuReponse({ de, a, objet, corps, avis = null }: { de: string; a: string; objet: string; corps: string; avis?: string | null }) {
  return (
    <div className="rounded-tuile bg-carte-2 px-4 py-3 text-second">
      {avis && <p className="mb-2 rounded-tuile bg-presse-fond px-3 py-2 font-semibold text-presse">{avis}</p>}
      <p className="font-bold text-encre-2">L&apos;e-mail tel qu&apos;il partira</p>
      <dl className="mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
        <dt className="text-encre-2">De</dt>
        <dd className="[overflow-wrap:anywhere]">{de}</dd>
        <dt className="text-encre-2">À</dt>
        <dd className="[overflow-wrap:anywhere]">{a}</dd>
        <dt className="text-encre-2">Objet</dt>
        <dd className="font-semibold [overflow-wrap:anywhere]">{objet}</dd>
      </dl>
      <p className="mt-2 border-t border-filet pt-2 text-courant whitespace-pre-line [overflow-wrap:anywhere]">{corps}</p>
      <p className="mt-2 border-t border-filet pt-2 text-encre-2">{COPIE_CACHEE}</p>
    </div>
  );
}

export type QuestionAffichee = {
  sorte: string;
  texte: string;
  le: string;
  traitee: boolean;
  reponse: { texte: string; partie: boolean; enSuspens: boolean; avertissementRenvoi?: string } | null;
  /** Objet et modèle de l'e-mail de réponse (serveur) ; null pour une demande qui ne se répond pas ici. */
  apercu: { objet: string; modele: string } | null;
};

/** Une question du client et ce qu'on en fait. Une réponse partie se lit telle quelle et ne se modifie plus. */
export function VueQuestion({
  m,
  etat,
  email,
  telephone,
  enCours,
  erreur = null,
  renvoi = false,
  onRepondre,
  onTraitee,
  onConfirmer,
  onRenvoi = () => {},
  onRenvoyer = () => {},
  onAbandonner = () => {},
  ancre,
}: {
  m: QuestionAffichee;
  etat: EtatDesReponses;
  email: string;
  telephone: string;
  enCours: boolean;
  /** Le refus du serveur pour « Est-elle partie ? », dit tel quel. */
  erreur?: string | null;
  /** « Renvoyer » touché : l'avertissement d'abord (il pourrait la recevoir deux fois). */
  renvoi?: boolean;
  onRepondre: () => void;
  onTraitee: () => void;
  /** « Oui, elle est partie » (confirmerLaReponse). */
  onConfirmer: () => void;
  onRenvoi?: (oui: boolean) => void;
  /** « Oui, renvoyer » (renvoyerLaReponse, confirmé, une seule fois). */
  onRenvoyer?: () => void;
  /** « Non, elle n'est pas partie » (abandonnerLaReponse) : la réponse redevient à envoyer. */
  onAbandonner?: () => void;
  /** L'ancre du bloc (« question-<id> ») : « Répondre » de la barre du devis y mène. */
  ancre?: string;
}) {
  const tel = telephone.replace(/[^\d+]/g, "");
  const question = m.sorte === "question";
  const repondable = question && !m.reponse?.partie && !m.reponse?.enSuspens;
  const objet = m.apercu?.objet ?? "Votre question sur le devis";
  return (
    <div id={ancre} className="mt-2 scroll-mt-20 rounded-tuile bg-carte-2 px-3.5 py-2.5 text-courant">
      <p className="text-second text-encre-2">
        {m.sorte === "nouvelle_version" ? "Demande une nouvelle version" : "Question"}, le {longDateTime(m.le)}
        {m.traitee ? " · traitée" : ""}
      </p>
      <p className="mt-0.5 [overflow-wrap:anywhere] whitespace-pre-line">« {m.texte} »</p>
      {m.reponse?.partie && (
        <div className="mt-2 rounded-tuile bg-carte px-3 py-2">
          <p className="text-second font-bold text-action-texte">Votre réponse est partie</p>
          <p className="mt-0.5 whitespace-pre-line [overflow-wrap:anywhere]">{m.reponse.texte}</p>
        </div>
      )}
      {m.reponse?.enSuspens && (
        <div className="mt-2 rounded-tuile bg-presse-fond px-3 py-2 text-presse">
          <p className="font-bold">Est-elle partie ?</p>
          <p className="text-second">L&apos;envoi de votre réponse n&apos;a pas été confirmé : regardez dans les messages envoyés de l&apos;entreprise.</p>
          {renvoi ? (
            <div className="mt-2 flex flex-col gap-2">
              <p className="text-second">Renvoyer ? {m.reponse.avertissementRenvoi}</p>
              <div className="grid grid-cols-2 gap-2">
                <Bouton taille="compacte" enCours={enCours} onClick={onRenvoyer}>
                  Oui, renvoyer
                </Bouton>
                <Bouton taille="compacte" variante="secondaire" disabled={enCours} onClick={() => onRenvoi(false)}>
                  Non
                </Bouton>
              </div>
            </div>
          ) : (
            <div className="mt-2 flex flex-col gap-2">
              <Bouton taille="compacte" enCours={enCours} onClick={onConfirmer}>
                Oui, elle est partie
              </Bouton>
              <div className="grid grid-cols-2 gap-2">
                <Bouton taille="compacte" variante="secondaire" disabled={enCours} onClick={() => onRenvoi(true)}>
                  Renvoyer
                </Bouton>
                <Bouton taille="compacte" variante="secondaire" disabled={enCours} onClick={onAbandonner}>
                  Non, elle n&apos;est pas partie
                </Bouton>
              </div>
            </div>
          )}
          {erreur && (
            <p role="alert" className="mt-2 text-second font-semibold text-erreur">
              {erreur}
            </p>
          )}
        </div>
      )}
      {m.reponse && !m.reponse.partie && !m.reponse.enSuspens && (
        <p className="mt-1.5 text-second text-encre-2">
          Votre réponse est gardée : « {m.reponse.texte.slice(0, 120)}
          {m.reponse.texte.length > 120 ? "…" : ""} »
        </p>
      )}
      {/* « Question traitée » ne se défait pas (aucune action inverse côté serveur) : « Répondre » reste là tant que la
          réponse n'est pas partie, la question traitée ou non ; seul « Question traitée » disparaît une fois touché. */}
      {(!m.traitee || repondable) && (
        <>
          {etat.sorte === "eteint" && repondable && <p className="mt-2 text-second text-encre-2">{etat.pourquoi}</p>}
          <div className="mt-2.5 flex flex-wrap gap-2">
            {repondable && etat.sorte === "allume" && (
              <Bouton taille="compacte" icone={MessageCircle} onClick={onRepondre} data-repondre>
                Répondre
              </Bouton>
            )}
            {repondable && etat.sorte === "eteint" && email.trim() && (
              <BoutonLien
                href={`mailto:${email.trim()}?subject=${encodeURIComponent(objet)}&body=${encodeURIComponent(m.reponse?.texte ?? "")}`}
                icone={Mail}
                variante="secondaire"
                taille="compacte"
              >
                Répondre par ma messagerie
              </BoutonLien>
            )}
            {tel && (
              <BoutonLien href={`tel:${tel}`} icone={Phone} variante="secondaire" taille="compacte">
                L&apos;appeler
              </BoutonLien>
            )}
            {!m.traitee && (
              <Bouton taille="compacte" variante="discret" enCours={enCours} onClick={onTraitee}>
                Question traitée
              </Bouton>
            )}
          </div>
        </>
      )}
    </div>
  );
}
