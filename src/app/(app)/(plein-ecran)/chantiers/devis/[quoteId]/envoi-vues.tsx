"use client";

import { CalendarDays, CircleAlert, Eye, Mail, MailQuestion, Printer, Send, Share2 } from "lucide-react";
import type { GesteEnSuspens } from "@/quotes/envoi-reserve";
import { texteRenvoi } from "@/offers/texte-envoi";
import { Bouton } from "@/kit/bouton";
import { Champ, ZoneTexte } from "@/kit/champ";
import { Option, OptionLien } from "@/kit/panneau";

// Les vues de l'envoi d'un devis (lot 5), sans action du serveur : le choix de la manière et le formulaire de l'e-mail. Le
// panneau d'envoi (envoi.tsx) les pose et fait le geste ; elles se rendent aussi sans navigateur (tests de rendu).

export const ESTCOURRIEL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** « Le devis sera daté du jour où il part » : la règle de la date, dite avant de partir. */
export function DateDuDepart({ jour }: { jour: string | null }) {
  return (
    <p className="flex items-start gap-2 rounded-tuile bg-info-fond px-4 py-3 text-second text-info-encre">
      <CalendarDays aria-hidden className="mt-0.5 size-4 shrink-0 stroke-2" />
      <span>
        Le devis sera daté du jour où il part : <b>{jour}</b>.
      </span>
    </p>
  );
}

/** « Comment … reçoit le devis ? » : par e-mail (s'il est réglé, sinon où le régler), par un lien, remis en main propre. */
export function ChoixDeLaManiere({
  expediteur,
  emailClient,
  entreprise,
  companyId,
  quoteId,
  jour,
  onChoisir,
}: {
  expediteur: string | null;
  emailClient: string;
  entreprise: string;
  companyId: string;
  quoteId: string;
  jour: string | null;
  onChoisir: (vue: "email" | "lien" | "main_propre") => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      {expediteur ? (
        <Option icone={Mail} titre="Par e-mail, avec un lien pour signer" detail={emailClient ? `À ${emailClient} · un seul e-mail part` : "Vous tapez son e-mail à l'étape suivante"} onClick={() => onChoisir("email")} />
      ) : (
        <OptionLien icone={Mail} titre="Par e-mail : pas encore réglé" detail={`L'envoi par e-mail n'est pas réglé pour ${entreprise} : à faire une fois, dans sa fiche`} href={`/entreprises/${companyId}#envoi`} />
      )}
      <Option icone={Share2} titre="Par un lien à partager" detail="WhatsApp, SMS… vous l'envoyez vous-même" onClick={() => onChoisir("lien")} />
      <Option icone={Printer} titre="Remis en main propre" detail="Vous imprimez le PDF ; il signe sur le papier" onClick={() => onChoisir("main_propre")} />
      <div className="mt-2">
        <DateDuDepart jour={jour} />
      </div>
      <OptionLien icone={Eye} titre="Voir comme le client" detail="Rien n'est envoyé, et votre visite ne compte pas comme une ouverture." href={`/apercu/devis/${quoteId}`} />
    </div>
  );
}

export type ChampsDeLEmail = { a: string; objet: string; message: string; avance: boolean };

/** Le formulaire de l'e-mail : à qui, l'objet, le message (le repère du lien compris), la signature d'avance, la date. */
export function FormulaireEmail({
  valeurs,
  onChanger,
  signatureAvance,
  jour,
  avis = null,
  onAutreManiere,
}: {
  valeurs: ChampsDeLEmail;
  onChanger: (patch: Partial<ChampsDeLEmail>) => void;
  signatureAvance: string | null;
  jour: string | null;
  /** Dit en tête quand le message proposé a dû être refait (montant changé). */
  avis?: string | null;
  /** Ouvert droit sur l'e-mail : revenir au choix de la manière (lien à partager, main propre, voir comme le client). */
  onAutreManiere?: () => void;
}) {
  const valable = ESTCOURRIEL.test(valeurs.a.trim());
  return (
    <div className="flex flex-col gap-3.5">
      {avis && <p className="rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">{avis}</p>}
      {onAutreManiere && (
        <button type="button" onClick={onAutreManiere} className="-my-1 inline-flex min-h-11 items-center self-start text-second font-bold text-action-texte underline">
          Autre manière : un lien, en main propre
        </button>
      )}
      <Champ label="À" type="email" inputMode="email" value={valeurs.a} onChange={(e) => onChanger({ a: e.target.value })} placeholder="L'e-mail du client" erreur={valeurs.a.trim() && !valable ? "Cet e-mail n'est pas valable." : null} />
      <Champ label="Objet" value={valeurs.objet} maxLength={200} onChange={(e) => onChanger({ objet: e.target.value })} />
      <ZoneTexte label="Message" value={valeurs.message} onChange={(e) => onChanger({ message: e.target.value })} aide="Laissez « [lien d'acceptation] » : il sera remplacé par le lien du client." className="[&_textarea]:min-h-56" />
      {signatureAvance && (
        <label className="flex min-h-14 items-center gap-3 text-courant">
          <input type="checkbox" checked={valeurs.avance} onChange={(e) => onChanger({ avance: e.target.checked })} className="size-6 accent-(--action)" />
          Signer d&apos;avance au nom de {signatureAvance}
        </label>
      )}
      <DateDuDepart jour={jour} />
    </div>
  );
}

/** Le bas du formulaire : l'erreur à côté, « Envoyer l'e-mail » (un seul e-mail part). */
export function PiedEmail({ valeurs, erreur, enCours, onEnvoyer }: { valeurs: ChampsDeLEmail; erreur: string | null; enCours: boolean; onEnvoyer: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      {erreur && (
        <p role="alert" className="flex items-start gap-1.5 text-second font-semibold text-erreur">
          <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
          {erreur}
        </p>
      )}
      <Bouton large icone={Send} enCours={enCours} disabled={!ESTCOURRIEL.test(valeurs.a.trim()) || !valeurs.objet.trim() || !valeurs.message.trim()} onClick={onEnvoyer}>
        Envoyer l&apos;e-mail
      </Bouton>
      <p className="text-center text-second text-encre-2">Un seul e-mail part, même si vous touchez deux fois.</p>
    </div>
  );
}

/**
 * « Envoi à confirmer » sur la page du devis : la phrase du serveur (texteEnvoiEnSuspens, selon la voie : e-mail, lien à
 * partager, remise en main propre) et seulement les réponses qu'il permet. Un lien ou une remise interrompus n'ont ni adresse
 * ni « Renvoyer » ; un e-mail lu incomplet non plus. En route : aucune réponse, on attend.
 */
export function VueEnSuspens({
  enSuspens,
  enCours,
  erreur,
  renvoi,
  onGeste,
  onRenvoi,
}: {
  enSuspens: { etat: "en_cours" | "non_confirme"; destinataire: string | null; phrase: string; gestes: GesteEnSuspens[] };
  enCours: boolean;
  erreur: string | null;
  /** « Renvoyer » touché : on demande d'abord (il pourrait le recevoir deux fois). */
  renvoi: boolean;
  onGeste: (geste: GesteEnSuspens) => void;
  onRenvoi: (oui: boolean) => void;
}) {
  if (enSuspens.etat === "en_cours" || enSuspens.gestes.length === 0) {
    return (
      <p className="flex items-start gap-3 rounded-carte bg-info-fond px-4 py-3.5 text-courant text-info-encre">
        <MailQuestion aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
        <span className="[overflow-wrap:anywhere]">{enSuspens.phrase}</span>
      </p>
    );
  }
  const peut = (g: GesteEnSuspens) => enSuspens.gestes.includes(g);
  return (
    <div className="rounded-carte bg-presse-fond px-4 py-3.5 text-courant text-presse">
      <p className="[overflow-wrap:anywhere]">
        {peut("confirmer") && <b>Est-il parti ? </b>}
        {enSuspens.phrase}
      </p>
      {renvoi && peut("renvoyer") ? (
        <div className="mt-2.5 flex flex-col gap-2">
          <p className="text-second">Renvoyer ? {texteRenvoi(enSuspens.destinataire)}</p>
          <div className="grid grid-cols-2 gap-2">
            <Bouton taille="compacte" enCours={enCours} onClick={() => onGeste("renvoyer")}>
              Oui, renvoyer
            </Bouton>
            <Bouton taille="compacte" variante="secondaire" onClick={() => onRenvoi(false)}>
              Non
            </Bouton>
          </div>
        </div>
      ) : (
        <div className="mt-2.5 flex flex-col gap-2">
          {peut("confirmer") && (
            <Bouton taille="compacte" enCours={enCours} onClick={() => onGeste("confirmer")}>
              Oui, il est parti
            </Bouton>
          )}
          <div className={peut("renvoyer") ? "grid grid-cols-2 gap-2" : "flex flex-col"}>
            {peut("renvoyer") && (
              <Bouton taille="compacte" variante="secondaire" disabled={enCours} onClick={() => onRenvoi(true)}>
                Renvoyer
              </Bouton>
            )}
            {peut("abandonner") && (
              <Bouton taille="compacte" variante={peut("confirmer") ? "secondaire" : "principal"} enCours={enCours && !peut("confirmer")} disabled={enCours} onClick={() => onGeste("abandonner")}>
                Non, il n&apos;est pas parti
              </Bouton>
            )}
          </div>
        </div>
      )}
      {erreur && (
        <p role="alert" className="mt-2 text-second font-semibold text-erreur">
          {erreur}
        </p>
      )}
    </div>
  );
}
