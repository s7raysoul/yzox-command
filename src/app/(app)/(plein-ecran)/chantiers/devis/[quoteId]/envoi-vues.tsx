"use client";

import { CalendarDays, CircleAlert, Eye, Mail, Printer, Send, Share2 } from "lucide-react";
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
      <OptionLien icone={Eye} titre="Voir comme le client" detail="Rien n'est compté ni envoyé" href={`/apercu/devis/${quoteId}`} />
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
}: {
  valeurs: ChampsDeLEmail;
  onChanger: (patch: Partial<ChampsDeLEmail>) => void;
  signatureAvance: string | null;
  jour: string | null;
  /** Dit en tête quand le message proposé a dû être refait (montant changé). */
  avis?: string | null;
}) {
  const valable = ESTCOURRIEL.test(valeurs.a.trim());
  return (
    <div className="flex flex-col gap-3.5">
      {avis && <p className="rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">{avis}</p>}
      <Champ label="À" type="email" inputMode="email" value={valeurs.a} onChange={(e) => onChanger({ a: e.target.value })} placeholder="L'e-mail du client" erreur={valeurs.a.trim() && !valable ? "Cet e-mail n'est pas valable." : null} />
      <Champ label="Objet" value={valeurs.objet} maxLength={200} onChange={(e) => onChanger({ objet: e.target.value })} />
      <ZoneTexte label="Message" value={valeurs.message} onChange={(e) => onChanger({ message: e.target.value })} aide="« [lien d'acceptation] » devient le lien personnel du client au moment de l'envoi." className="[&_textarea]:min-h-56" />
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
