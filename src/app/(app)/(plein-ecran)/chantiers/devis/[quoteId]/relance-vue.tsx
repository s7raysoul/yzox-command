import { Check, Copy, Mail, PenLine, Send, X } from "lucide-react";
import Link from "next/link";
import { Bouton, boutonClass } from "@/kit/bouton";
import { Champ, lignesPourLire, ZoneTexte } from "@/kit/champ";
import { ACCEPT_LINK_MARKER } from "@/quotes/email";
import { isEmail } from "@/lib/validation";
import { sansRechargez } from "@/followups/apres-coup";
import { QUESTION_AU_RETOUR } from "./relance-retour";
import type { EnvoiServeur } from "./types";

// La relance d'un devis sur sa page (ménage : « À valider » n'est plus nécessaire pour elle) : la lire avec la signature qui
// s'ajoute, corriger l'objet, le texte et le destinataire (saveFollowUp), l'envoyer sur confirmation (envoi réglé) ou par la
// messagerie puis « Oui, elle est partie », ne pas relancer ; en doute, « Est-elle partie ? » et « Renvoyer » confirmé. Le
// même comportement que la relance proposée d'une lettre (chantiers/[id]/relance-proposee.tsx), avec les actions des
// relances de devis. Vue sans action du serveur, rendue aussi sans navigateur (tests) ; rien ne part sans un geste confirmé.

export type RelanceDuDevis = NonNullable<EnvoiServeur["relance"]>;

/** Où en est le panneau : lire, corriger, ou une confirmation (envoyer, écarter, « partie ? », renvoyer). */
export type EtapeRelance = "lire" | "corriger" | "confirmer_envoi" | "partie" | "ecarter" | "confirmer_renvoi";

/** Le geste fort de la relance : sans destinataire, l'ajouter ; un crochet resté, le dire ; sinon l'envoi d'ici ou la messagerie. */
export type GesteRelanceDuDevis = "destinataire" | "crochets" | "envoyer" | "messagerie" | "aucun";

export function gesteDeLaRelanceDuDevis(r: Pick<RelanceDuDevis, "destinataire" | "crochets" | "direct" | "messagerie">): GesteRelanceDuDevis {
  if (!r.destinataire?.trim()) return "destinataire";
  if (r.crochets) return "crochets";
  if (r.direct) return "envoyer";
  if (r.messagerie) return "messagerie";
  return "aucun";
}

export type ValeursRelance = { destinataire: string; objet: string; texte: string };

/** Ce qui identifie le contenu d'une relance (pour voir qu'elle a changé sur le serveur pendant une correction). */
export const cleDeLaRelance = (v: ValeursRelance) => [v.destinataire.trim(), v.objet.trim(), v.texte.trim()].join("\u0000");

/** Les valeurs d'une relance du serveur. */
export const valeursDuServeur = (r: Pick<RelanceDuDevis, "destinataire" | "objet" | "message">): ValeursRelance => ({ destinataire: r.destinataire ?? "", objet: r.objet, texte: r.message });

/**
 * La relance a changé sur le serveur depuis le début de la correction (reproposée le matin, corrigée dans un autre onglet) :
 * on ne l'écrase pas sans le dire. `base` : la relance lue au début de la correction ; null : pas de correction en cours.
 */
export function relanceChangee(base: string | null, actuelle: ValeursRelance): boolean {
  return base !== null && base !== cleDeLaRelance(actuelle);
}

export const RELANCE_CHANGEE =
  "La relance a changé entre-temps (reproposée, ou corrigée ailleurs) : votre saisie est gardée ci-dessous. Relisez-la, puis enregistrez de nouveau pour garder la vôtre.";

/** Le titre du panneau pour chaque étape. */
export function titreDeLaRelance(etape: EtapeRelance, enSuspens: boolean): string {
  if (enSuspens) return etape === "confirmer_renvoi" ? "Renvoyer la relance ?" : "La relance est-elle partie ?";
  switch (etape) {
    case "corriger":
      return "Corriger la relance";
    case "confirmer_envoi":
      return "Envoyer la relance ?";
    case "partie":
      return "La relance est partie ?";
    case "ecarter":
      return "Ne pas relancer ?";
    default:
      return "Relancer le client";
  }
}

/**
 * Le destinataire saisi dans la correction : vide ou mal écrit, refusé à l'écran avant d'enregistrer ou de confirmer (sinon
 * l'adresse serait effacée en silence, ou la confirmation annoncerait l'ancienne). null : l'adresse est bonne.
 */
export function refusDuDestinataire(destinataire: string): string | null {
  const a = destinataire.trim();
  if (!a) return "Indiquez l'adresse e-mail du client : sans elle, la relance ne peut pas partir.";
  if (!isEmail(a)) return "Cette adresse e-mail n'est pas valable : vérifiez-la.";
  return null;
}

/** « Envoyer la relance ? » : à qui, de quelle adresse ; elle part tout de suite. */
export function phraseDeLEnvoi(destinataire: string, de: string | null): string {
  return `À ${destinataire}${de ? `, de ${de}` : ""}. Elle partira tout de suite.`;
}

export const REPERE_DU_LIEN = `« ${ACCEPT_LINK_MARKER} » est remplacé à l'envoi par le lien du devis en ligne, s'il permet encore de l'accepter ; sinon la ligne est retirée.`;
/** Le repère du lien effacé dans la correction : le client ne recevrait plus le lien de son devis. */
export const LIEN_RETIRE = "Le lien du devis ne sera plus dans la relance.";

/** Ce que dit la correction du repère du lien : présent, la phrase sur le repère ; retiré alors qu'il y était, la mise en garde. */
export function avisDuLien(texte: string, avaitLeLien: boolean): "repere" | "retire" | null {
  if (texte.includes(ACCEPT_LINK_MARKER)) return "repere";
  return avaitLeLien ? "retire" : null;
}

/** « Remettre le lien » : le repère revient à la fin du texte, sur sa propre ligne. */
export const remettreLeLien = (texte: string) => `${texte.replace(/\s+$/, "")}\n\n${ACCEPT_LINK_MARKER}`;

/**
 * Pourquoi une relance n'a plus lieu d'être, d'après l'état du devis relu : signé, ou classé perdu. null : l'état ne
 * l'explique pas (elle a été envoyée ou écartée ailleurs).
 */
export function raisonRelanceRetiree(etat: string): string | null {
  if (etat === "signe") return "Le client a signé ce devis : la relance n'a plus lieu d'être.";
  if (etat === "perdu") return "Ce devis est classé perdu : la relance n'a plus lieu d'être.";
  return null;
}

/**
 * La relance retirée (un refus après coup du serveur, relancePlusAValider) : la raison d'après le devis relu s'il est signé ou
 * perdu ; sinon la phrase précise du serveur, sans son « rechargez la page » (la page se relit d'elle-même) ; sans phrase, ce
 * que l'on sait.
 */
export function phraseRelanceRetiree(etat: string, refus?: string | null): string {
  return raisonRelanceRetiree(etat) ?? (refus ? sansRechargez(refus) : "Cette relance n'est plus à valider : elle a été envoyée ou écartée ailleurs.");
}

export const RENVOI_DOUBLE = "Elle repartira tout de suite. Si elle est déjà dans « Envoyés », elle arriverait deux fois.";
export const ECARTER_RIEN_NE_PART = "La relance proposée est écartée : rien ne part. Vous pourrez toujours écrire vous-même.";

function Signature({ signature }: { signature: string }) {
  return (
    <div className="mt-2 border-t border-filet pt-2 text-second">
      <p className="font-semibold text-encre-2">Signature ajoutée à l&apos;envoi</p>
      <p className="mt-0.5 whitespace-pre-line text-encre-2 [overflow-wrap:anywhere]">{signature || "Aucune signature : complétez la fiche de l'entreprise."}</p>
    </div>
  );
}

/**
 * Les boutons de « Corriger la relance » : « Enregistrer et envoyer » (envoi réglé), « Enregistrer la relance », « Annuler ».
 * Dans la vue, ou au pied du panneau (PanneauRelance, pied du kit) : le texte devenu haut ne les pousse plus hors de l'écran.
 */
export function BoutonsDeLaCorrection({
  relance: r,
  valeurs,
  enCours,
  onEtape,
  onEnregistrer,
}: {
  relance: Pick<RelanceDuDevis, "direct">;
  valeurs: ValeursRelance;
  enCours: boolean;
  onEtape: (e: EtapeRelance) => void;
  onEnregistrer: (envoyer: boolean) => void;
}) {
  const refusAdresse = refusDuDestinataire(valeurs.destinataire);
  return (
    <div className="flex flex-col gap-2">
      {r.direct && (
        <Bouton large icone={Send} disabled={enCours || refusAdresse !== null} onClick={() => onEtape("confirmer_envoi")}>
          Enregistrer et envoyer
        </Bouton>
      )}
      <Bouton large variante={r.direct ? "secondaire" : "principal"} icone={Check} enCours={enCours} disabled={refusAdresse !== null} onClick={() => onEnregistrer(false)}>
        Enregistrer la relance
      </Bouton>
      <Bouton large variante="discret" disabled={enCours} onClick={() => onEtape("lire")}>
        Annuler
      </Bouton>
    </div>
  );
}

export function VueRelance({
  relance: r,
  etape,
  valeurs,
  erreur,
  enCours,
  enAttente = false,
  retour = false,
  boutonsAuPied = false,
  onValeurs,
  onEtape,
  onEnregistrer,
  onEnvoyer,
  onMessagerie,
  onCopier = () => {},
  onPartie,
  onEcarter,
  onConfirmerPartie,
  onRenvoyer,
}: {
  relance: RelanceDuDevis;
  etape: EtapeRelance;
  /** Ce qui se lit et se corrige : la relance du serveur, ou la correction enregistrée en attendant la page relue. */
  valeurs: ValeursRelance;
  erreur: string | null;
  enCours: boolean;
  /** Une correction vient d'être enregistrée : la page se relit (le lien de la messagerie se refait avec le nouveau texte). */
  enAttente?: boolean;
  /** La messagerie avait été ouverte pour cette relance (gardé sur l'appareil) : la question est reposée au retour. */
  retour?: boolean;
  /** « Corriger » : les boutons sont au pied du panneau (BoutonsDeLaCorrection), pas sous le texte. */
  boutonsAuPied?: boolean;
  onValeurs: (v: ValeursRelance) => void;
  onEtape: (e: EtapeRelance) => void;
  /** « Enregistrer la relance » (envoyer : « Enregistrer et envoyer », après la confirmation). */
  onEnregistrer: (envoyer: boolean) => void;
  /** « Envoyer » confirmé : la relance telle qu'elle est enregistrée. */
  onEnvoyer: () => void;
  /** La messagerie s'ouvre (le lien) : le texte est copié s'il le faut, puis « La relance est partie ? ». */
  onMessagerie: () => void;
  /** « Copier le texte » : quand le lien de la messagerie ne peut pas porter tout le texte (comme « À valider »). */
  onCopier?: () => void;
  /** « Oui, elle est partie » après la messagerie (markFollowUpSent). */
  onPartie: () => void;
  /** « Ne pas relancer » confirmé (ignoreFollowUp). */
  onEcarter: () => void;
  /** En doute : « Oui, elle est partie » (confirmFollowUpAction). */
  onConfirmerPartie: () => void;
  /** En doute : « Renvoyer » confirmé (resendFollowUpAction). */
  onRenvoyer: () => void;
}) {
  const alerte = erreur && (
    <p role="alert" className="text-second font-semibold text-erreur">
      {erreur}
    </p>
  );
  const lu = (
    <div className="rounded-tuile bg-carte-2 px-4 py-3 text-courant">
      <p className="text-second text-encre-2">
        {"Objet : "}
        <b className="font-semibold text-encre">{valeurs.objet}</b>
      </p>
      <p className="mt-1.5 max-w-[70ch] whitespace-pre-line [overflow-wrap:anywhere]">{valeurs.texte}</p>
      {valeurs.texte.includes(ACCEPT_LINK_MARKER) && <p className="mt-2 text-second text-encre-2">{REPERE_DU_LIEN}</p>}
      <Signature signature={r.signature} />
    </div>
  );

  // La relance réservée dont l'envoi n'est pas confirmé : jamais un second envoi sans le dire.
  if (r.enSuspens) {
    return (
      <div className="flex flex-col gap-3">
        {lu}
        {etape === "confirmer_renvoi" ? (
          <>
            <p className="text-courant">{RENVOI_DOUBLE}</p>
            {alerte}
            <Bouton large icone={Send} enCours={enCours} onClick={onRenvoyer}>
              Renvoyer
            </Bouton>
            <Bouton large variante="secondaire" disabled={enCours} onClick={() => onEtape("lire")}>
              Pas maintenant
            </Bouton>
          </>
        ) : (
          <>
            <p className="text-courant">Son envoi n&apos;a pas été confirmé. Regardez dans « Envoyés » de votre messagerie avant de la renvoyer.</p>
            {alerte}
            <Bouton large icone={Check} enCours={enCours} onClick={onConfirmerPartie}>
              Oui, elle est partie
            </Bouton>
            <Bouton large variante="secondaire" icone={Send} disabled={enCours} onClick={() => onEtape("confirmer_renvoi")}>
              Renvoyer
            </Bouton>
          </>
        )}
      </div>
    );
  }

  if (etape === "corriger") {
    const refusAdresse = refusDuDestinataire(valeurs.destinataire);
    return (
      <div className="flex flex-col gap-3.5">
        <Champ
          label="Destinataire"
          type="email"
          inputMode="email"
          autoComplete="off"
          value={valeurs.destinataire}
          placeholder="adresse@exemple.ch"
          erreur={refusAdresse}
          onChange={(e) => onValeurs({ ...valeurs, destinataire: e.target.value })}
        />
        <Champ label="Objet" maxLength={300} value={valeurs.objet} onChange={(e) => onValeurs({ ...valeurs, objet: e.target.value })} />
        <ZoneTexte
          label="Texte de la relance"
          maxLength={10_000}
          rows={lignesPourLire(valeurs.texte)}
          value={valeurs.texte}
          onChange={(e) => onValeurs({ ...valeurs, texte: e.target.value })}
          aide={avisDuLien(valeurs.texte, r.avecLienDuDevis) === "repere" ? REPERE_DU_LIEN : undefined}
        />
        {/* Le repère effacé : le client ne recevrait plus le lien de son devis ; un appui le remet. */}
        {avisDuLien(valeurs.texte, r.avecLienDuDevis) === "retire" && (
          <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-tuile bg-presse-fond px-4 py-2.5 text-courant text-presse">
            <span className="font-semibold">{LIEN_RETIRE}</span>
            <Bouton taille="compacte" variante="secondaire" disabled={enCours} onClick={() => onValeurs({ ...valeurs, texte: remettreLeLien(valeurs.texte) })}>
              Remettre le lien
            </Bouton>
          </div>
        )}
        <Signature signature={r.signature} />
        {alerte}
        {/* Une adresse vide ou mal écrite : rien ne s'enregistre ni ne se confirme ; la raison est sous le champ, et redite ici. */}
        {refusAdresse && <p className="text-second text-encre-2">Corrigez d&apos;abord l&apos;adresse du destinataire pour enregistrer la relance.</p>}
        {!boutonsAuPied && <BoutonsDeLaCorrection relance={r} valeurs={valeurs} enCours={enCours} onEtape={onEtape} onEnregistrer={onEnregistrer} />}
      </div>
    );
  }

  if (etape === "confirmer_envoi") {
    return (
      <div className="flex flex-col gap-3">
        {/* Toujours l'adresse qui partira : celle saisie (correction) ou celle gardée, jamais une autre. */}
        <p className="text-courant font-semibold">{phraseDeLEnvoi(valeurs.destinataire.trim(), r.direct?.de ?? null)}</p>
        {lu}
        {alerte}
        <Bouton large icone={Send} enCours={enCours} onClick={onEnvoyer}>
          Envoyer
        </Bouton>
        <Bouton large variante="secondaire" disabled={enCours} onClick={() => onEtape("lire")}>
          Pas maintenant
        </Bouton>
      </div>
    );
  }

  if (etape === "partie") {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-courant">{retour ? QUESTION_AU_RETOUR : "Ouverte dans votre messagerie : dites-le une fois envoyée."}</p>
        {alerte}
        <Bouton large icone={Check} enCours={enCours} onClick={onPartie}>
          Oui, elle est partie
        </Bouton>
        <Bouton large variante="secondaire" disabled={enCours} onClick={() => onEtape("lire")}>
          Pas encore
        </Bouton>
      </div>
    );
  }

  if (etape === "ecarter") {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-courant">{ECARTER_RIEN_NE_PART}</p>
        {alerte}
        <Bouton large icone={X} enCours={enCours} onClick={onEcarter}>
          Ne pas relancer
        </Bouton>
        <Bouton large variante="secondaire" disabled={enCours} onClick={() => onEtape("lire")}>
          Garder la relance
        </Bouton>
      </div>
    );
  }

  const geste = gesteDeLaRelanceDuDevis(r);
  return (
    <div className="flex flex-col gap-3">
      {lu}
      {alerte}
      {geste === "destinataire" && (
        <p className="rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">Pas encore d&apos;adresse e-mail pour cette relance : ajoutez-la en corrigeant la relance.</p>
      )}
      {geste === "crochets" && <p className="rounded-tuile bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">{r.crochets}</p>}
      <Bouton large variante={geste === "envoyer" || geste === "messagerie" ? "secondaire" : "principal"} icone={PenLine} disabled={enCours} onClick={() => onEtape("corriger")}>
        {geste === "destinataire" ? "Ajouter l'adresse" : "Corriger le texte"}
      </Bouton>
      {geste === "envoyer" && (
        <Bouton large icone={Send} disabled={enCours} onClick={() => onEtape("confirmer_envoi")}>
          Envoyer la relance
        </Bouton>
      )}
      {geste === "messagerie" && r.messagerie && !enAttente && (
        <>
          <a href={r.messagerie.href} onClick={onMessagerie} className={boutonClass({ large: true })}>
            <Mail aria-hidden />
            Envoyer la relance
          </a>
          <p className="text-center text-second text-encre-2">
            S&apos;ouvre dans votre messagerie : vous l&apos;envoyez de là.
            {r.messagerie.copyText ? " Le texte est trop long pour le lien : il est copié en touchant, collez-le dans le message." : ""}
          </p>
          {r.messagerie.copyText && (
            <Bouton large variante="secondaire" icone={Copy} disabled={enCours} onClick={onCopier}>
              Copier le texte
            </Bouton>
          )}
        </>
      )}
      {/* Sans envoi réglé, comme l'ancien écran : où régler la boîte d'envoi (un administrateur), pour envoyer d'ici la prochaine fois. */}
      {r.reglerLEnvoi && (geste === "messagerie" || geste === "aucun") && (
        <p className="text-center text-second text-encre-2">
          L&apos;envoi par e-mail depuis l&apos;application n&apos;est pas réglé pour cette entreprise.{" "}
          {r.reglerLEnvoi.href ? (
            <Link href={r.reglerLEnvoi.href} className="inline-flex min-h-11 items-center font-bold text-action-texte underline">
              Régler l&apos;envoi
            </Link>
          ) : (
            "Un administrateur le règle dans la fiche de l'entreprise."
          )}
        </p>
      )}
      {geste === "messagerie" && enAttente && (
        <Bouton large enCours>
          Envoyer la relance
        </Bouton>
      )}
      <Bouton large variante="discret" icone={X} disabled={enCours} onClick={() => onEtape("ecarter")}>
        Ne pas relancer
      </Bouton>
    </div>
  );
}
