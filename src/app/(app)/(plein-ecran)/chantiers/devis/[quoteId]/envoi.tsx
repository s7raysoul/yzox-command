"use client";

import { CircleAlert, Copy, Eye, FileDown, PenLine, MessageCircle, Printer, Repeat, Send, Share2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import { remettreLeDevisEnCours, abandonnerLEnvoi, abandonnerUnDevisEnvoye, redonnerLeLien, confirmerLaReponse, renvoyerLaReponse, abandonnerLaReponse, lireLAdresseDeLaReponse, marquerQuestionTraitee, rouvrirLaQuestion, preparerLaReponse, repondreAuClient, annulerLAbandonDuDevis, confirmerLEnvoi, donnerLePrix, faireUneOption, renvoyerLeDevis, retirerLePoste } from "@/app/(app)/_devis/actions";
import { markQuoteSentAction, sendQuoteAction, shareQuoteAction } from "@/app/(app)/_devis/devis-actions";
import { confirmFollowUpAction, ignoreFollowUp, markFollowUpSent, resendFollowUpAction, saveFollowUp, sendFollowUpAction } from "@/app/(app)/_lettres/relance-actions";
import { PAS_DE_RELANCE } from "@/followups/pas-de-relance";
import { noterOuverture, oublierOuverture } from "./relance-retour";
import { phraseRelanceRetiree } from "./relance-vue";
import { suiteDuRefus } from "@/followups/apres-coup";
import { BoutonsDeLaCorrection, cleDeLaRelance, RELANCE_CHANGEE, refusDuDestinataire, relanceChangee, titreDeLaRelance, valeursDuServeur, VueRelance, type EtapeRelance, type ValeursRelance } from "./relance-vue";
import { longDate, longDateTime } from "@/lib/format";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { Champ, ZoneTexte } from "@/kit/champ";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { lu, quantiteEnClair, type Poste } from "./postes";
import type { Executer } from "./pour-ce-devis";
import { ApercuReponse, avisAdresse, emailTelQuIlPartira, etatDesReponses, VueQuestion, type EtatDesReponses } from "./reponse-vue";
import { ChoixDeLaManiere, DateDuDepart, FormulaireEmail, PiedEmail, VueEnSuspens } from "./envoi-vues";
import { texteDuLien } from "@/quotes/etat-devis";
import { refusDesCrochets } from "@/offers/crochets";
import type { DevisServeur, EnvoiServeur } from "./types";
import { auReseau, SANS_RESEAU_ENVOI } from "@/lib/au-reseau";

// L'envoi d'un devis et ce qui suit (lot 5, maquette écrans 17 à 30), branchés sur les actions d'aujourd'hui et celles du
// développeur (devis-suretes) : jamais un envoi sans le geste du patron, un seul e-mail, « Est-il parti ? » en cas de doute.

type Resultat = { error?: string; message?: string };


/** Le prix manque : trois sorties, poste par poste (le premier qui manque d'abord). */
export function PanneauPrixManquant({
  ouvert,
  onFermer,
  quoteId,
  poste,
  version,
  executer,
  apres,
}: {
  ouvert: boolean;
  onFermer: () => void;
  quoteId: string;
  poste: { rang: number; p: Poste } | null;
  version: () => number;
  /** Lance l'action ; un devis chez le client demande d'abord (« Corriger, puis le renvoyer »), puis la relance confirmée. */
  executer: Executer;
  apres: (message: string) => void;
}) {
  const [prix, setPrix] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  if (!poste) return null;
  const unite = poste.p.unite.replace(/^m2$/i, "m²");
  function faire(action: (confirme: boolean) => Promise<Resultat>) {
    setErreur(null);
    demarrer(async () => {
      const e = await executer(action, (r) => {
        setPrix("");
        apres(r.message ?? "C'est fait.");
      });
      if (e) setErreur(e);
    });
  }
  const designation = poste.p.designation.trim();
  const donner = () => faire((c) => donnerLePrix(quoteId, { version: version(), poste: poste.rang - 1, prix, confirmeCorrection: c }));
  return (
    <Panneau
      ouvert={ouvert}
      onFermer={onFermer}
      verrouille={enCours}
      titre={`Il manque le prix du poste ${poste.rang}`}
      intro="Le client ne peut pas signer un total incomplet. Que fait-on de ce poste ?"
    >
      <div className="flex flex-col gap-3">
        <p className="rounded-tuile bg-carte-2 px-4 py-3 text-second">
          <span className="line-clamp-3">{designation}</span>
          <b className="mt-0.5 block">{quantiteEnClair(poste.p)}</b>
        </p>
        <Champ label={`Prix CHF${unite ? ` le ${unite}` : ""}`} inputMode="decimal" value={prix} onChange={(e) => setPrix(e.target.value)} placeholder="Prix"
          data-autofocus
          erreur={erreur}
          // « OK » du clavier : donner le prix, sans aller toucher le bouton.
          enterKeyHint="done"
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (prix.trim() && !enCours) donner();
          }}
        />
        <Bouton large enCours={enCours} disabled={!prix.trim()} onClick={donner}>
          Donner le prix
        </Bouton>
        <div className="grid grid-cols-2 gap-2">
          <Bouton variante="secondaire" taille="compacte" disabled={enCours} onClick={() => faire((c) => retirerLePoste(quoteId, { version: version(), poste: poste.rang - 1, confirmeCorrection: c }))}>
            Retirer le poste
          </Bouton>
          <Bouton variante="secondaire" taille="compacte" disabled={enCours || !prix.trim()} onClick={() => faire((c) => faireUneOption(quoteId, { version: version(), poste: poste.rang - 1, prix, confirmeCorrection: c }))}>
            En faire une option
          </Bouton>
        </div>
        <p className="text-second text-encre-2">Une option a toujours un prix : donnez-le, elle sort du total et le client la coche s&apos;il la veut.</p>
      </div>
    </Panneau>
  );
}

/** « Comment <client> reçoit le devis ? » : par e-mail, par un lien, remis en main propre. */
export function PanneauEnvoi({
  ouvert,
  onFermer,
  devis,
  envoi,
  client,
  total,
  version,
  apres,
  vueInitiale = "maniere",
  corrige: corrigeALOuverture = false,
  email,
  avisEmail = null,
  onSaisie,
}: {
  ouvert: boolean;
  onFermer: () => void;
  /**
   * L'e-mail du moment, refait par la page à chaque ouverture (destinataire, objet, message avec le montant d'aujourd'hui) :
   * le panneau est remonté à chaque ouverture (clé) et part de lui, jamais de la page telle qu'elle était au chargement.
   */
  email: { a: string; objet: string; message: string };
  /** « Le montant a changé : le message proposé a été refait. » quand un message retouché a dû être refait. */
  avisEmail?: string | null;
  /** Ce que le patron tape, rendu à la page (gardé d'une ouverture à l'autre si rien n'a changé). */
  onSaisie: (saisi: { a: string; objet: string; message: string }) => void;
  /** La vue à l'ouverture (« maniere » par défaut) ; les tests de rendu ouvrent directement le formulaire de l'e-mail. */
  vueInitiale?: "maniere" | "email" | "lien" | "main_propre";
  /** Le renvoi d'un devis corrigé, lu par le serveur à l'ouverture de l'envoi (proposerLEnvoi : proposition.corrige). */
  corrige?: boolean;
  devis: DevisServeur;
  envoi: EnvoiServeur;
  client: { nom: string; email: string };
  total: number;
  version: () => number;
  apres: (message: string) => void;
}) {
  const [vue, setVue] = useState<"maniere" | "email" | "lien" | "main_propre">(vueInitiale);
  const [a, setA] = useState(email.a);
  const [objet, setObjet] = useState(email.objet);
  const [message, setMessage] = useState(email.message);
  const [avance, setAvance] = useState(Boolean(envoi.signatureAvance));
  const [lien, setLien] = useState<string | null>(null);
  // « Devis corrigé » ou non, figé à la création du lien (le texte à partager ne change plus ensuite).
  const [lienCorrige, setLienCorrige] = useState<boolean | null>(null);
  const [remplacer, setRemplacer] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const qui = client.nom.trim() || "votre client";
  const aujourdhui = longDate(new Date().toISOString());
  const fermer = () => {
    setVue("maniere");
    setErreur(null);
    setLien(null);
    setLienCorrige(null);
    setRemplacer(false);
    onFermer();
  };
  function gerer(r: Resultat & { postesSansPrix?: unknown[] }, ok: () => void) {
    if (r.error) return setErreur(r.error);
    ok();
  }

  const date = <DateDuDepart jour={aujourdhui} />;

  if (vue === "email") {
    const valeurs = { a, objet, message, avance };
    return (
      <Panneau
        ouvert={ouvert}
        onFermer={fermer}
        verrouille={enCours}
        titre="Le devis par e-mail"
        intro={`Part de ${envoi.expediteur}, avec le PDF et un lien pour lire et signer.`}
        pied={
          <PiedEmail
            valeurs={valeurs}
            erreur={erreur}
            enCours={enCours}
            onEnvoyer={() =>
              demarrer(async () => {
                setErreur(null);
                const r = await auReseau(() => sendQuoteAction(devis.id, { to: a.trim(), subject: objet, body: message, version: version(), presign: avance }), SANS_RESEAU_ENVOI);
                gerer(r, () => {
                  fermer();
                  apres(r.message ?? `Le devis est parti chez ${qui}.`);
                });
              })
            }
          />
        }
      >
        <FormulaireEmail
          valeurs={valeurs}
          onChanger={(patch) => {
            if (patch.a !== undefined) setA(patch.a);
            if (patch.objet !== undefined) setObjet(patch.objet);
            if (patch.message !== undefined) setMessage(patch.message);
            if (patch.avance !== undefined) setAvance(patch.avance);
            onSaisie({ a: patch.a ?? a, objet: patch.objet ?? objet, message: patch.message ?? message });
          }}
          avis={avisEmail}
          // Toujours un chemin vers le choix, que l'e-mail soit proposé d'office ou choisi (vu au navigateur : choisi, on ne
          // pouvait plus revenir qu'en refermant le panneau).
          onAutreManiere={() => setVue("maniere")}
          signatureAvance={envoi.signatureAvance}
          jour={aujourdhui}
        />
      </Panneau>
    );
  }

  if (vue === "lien") {
    // Renvoi d'un devis corrigé (décision du patron) : « voici notre devis corrigé », comme l'e-mail proposé par le serveur.
    // Une seule règle, celle du serveur : le contenu comparé au dernier envoi, lu à l'ouverture de l'envoi
    // (proposition.corrige). Figé au moment de créer le lien (vu au navigateur) : une fois le lien créé, la page relue dit
    // « envoyé » cette version, et le texte à partager perdait « corrigé » juste quand il sert.
    const corrige = () => corrigeALOuverture;
    const texte = texteDuLien(devis.numero, total, lien ?? "", { corrige: lienCorrige ?? corrige() });
    return (
      <Panneau ouvert={ouvert} onFermer={fermer} verrouille={enCours} titre={lien ? "Le lien est prêt" : "Par un lien à partager"} intro={lien ? `Envoyez-le à ${qui} comme vous voulez. Il y lira le devis, pourra poser une question et le signer au doigt.` : undefined}>
        {lien ? (
          <div className="flex flex-col gap-2.5">
            <PartagerLeLien lien={lien} texte={texte} />
            <p className="text-second text-encre-2">Le devis est noté « Envoyé » aujourd&apos;hui.</p>
            {/* Le devis est déjà noté « Envoyé » : le bouton ferme, il ne fait rien d'autre. */}
            <Bouton large onClick={fermer}>
              Fermer
            </Bouton>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {remplacer ? (
              <p className="rounded-tuile bg-presse-fond px-4 py-3 text-second text-presse">
                Un lien déjà donné au client vaut encore. Un nouveau lien le remplace : l&apos;ancien ne permettra plus de signer.
              </p>
            ) : (
              <p className="text-courant text-encre-2">Vous l&apos;envoyez vous-même (WhatsApp, SMS…). Le devis est noté « Envoyé » dès que le lien est créé.</p>
            )}
            <AutreManiere avant={vueInitiale === "lien" ? "Comme la dernière fois : par un lien." : null} onClick={() => setVue("maniere")} />
            {date}
            {erreur && <p role="alert" className="text-second font-semibold text-erreur">{erreur}</p>}
            <Bouton
              large
              icone={Share2}
              enCours={enCours}
              onClick={() =>
                demarrer(async () => {
                  setErreur(null);
                  const etaitCorrige = corrige();
                  const r = await auReseau(() => shareQuoteAction(devis.id, { version: version(), presign: avance, replace: remplacer }), SANS_RESEAU_ENVOI);
                  if (r.linkExists) return setRemplacer(true);
                  gerer(r, () => {
                    setLienCorrige(etaitCorrige);
                    setLien(r.url ?? null);
                  });
                })
              }
            >
              {remplacer ? "Remplacer le lien" : "Créer le lien"}
            </Bouton>
          </div>
        )}
      </Panneau>
    );
  }

  if (vue === "main_propre") {
    return (
      <Panneau ouvert={ouvert} onFermer={fermer} verrouille={enCours} titre="Remis en main propre">
        <div className="flex flex-col gap-3">
          <AutreManiere avant={vueInitiale === "main_propre" ? "Comme la dernière fois : en main propre." : null} onClick={() => setVue("maniere")} />
          <p className="text-courant">
            <b>1.</b> Imprimez le devis : il est daté d&apos;aujourd&apos;hui, {aujourdhui}.
          </p>
          <BoutonLien href={`/api/devis/${devis.id}/pdf`} target="_blank" variante="secondaire" icone={Printer} large>
            Imprimer le PDF
          </BoutonLien>
          <p className="text-courant">
            <b>2.</b> Remettez-le, puis touchez « Je l&apos;ai remis » : l&apos;application vous rappellera de le relancer.
          </p>
          {erreur && <p role="alert" className="text-second font-semibold text-erreur">{erreur}</p>}
          <Bouton
            large
            enCours={enCours}
            onClick={() =>
              demarrer(async () => {
                setErreur(null);
                const r = await auReseau(() => markQuoteSentAction(devis.id, version()), SANS_RESEAU_ENVOI);
                gerer(r, () => {
                  fermer();
                  apres(r.message ?? "Noté : remis en main propre.");
                });
              })
            }
          >
            Je l&apos;ai remis
          </Bouton>
        </div>
      </Panneau>
    );
  }

  return (
    <Panneau ouvert={ouvert} onFermer={fermer} titre={`Comment ${qui} reçoit le devis ?`}>
      <ChoixDeLaManiere
        expediteur={envoi.expediteur}
        emailClient={client.email}
        entreprise={devis.entreprise}
        companyId={devis.companyId}
        quoteId={devis.id}
        jour={aujourdhui}
        onChoisir={setVue}
      />
    </Panneau>
  );
}

/** Partager un lien de devis : le lien, WhatsApp, SMS, copier, et le partage du téléphone quand il existe. */
function PartagerLeLien({ lien, texte }: { lien: string; texte: string }) {
  const montrer = useMessage();
  return (
    <>
      <p className="overflow-hidden rounded-tuile bg-carte-2 px-4 py-3 text-second text-ellipsis whitespace-nowrap text-encre-2">{lien}</p>
      <div className="grid grid-cols-2 gap-2">
        <BoutonLien href={`https://wa.me/?text=${encodeURIComponent(texte)}`} target="_blank" rel="noreferrer" icone={MessageCircle} taille="compacte">
          WhatsApp
        </BoutonLien>
        <BoutonLien href={`sms:?&body=${encodeURIComponent(texte)}`} icone={MessageCircle} taille="compacte">
          SMS
        </BoutonLien>
      </div>
      <Bouton
        large
        variante="secondaire"
        icone={Copy}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(lien);
            montrer("Lien copié.");
          } catch {
            montrer("Copie impossible : touchez le lien et copiez-le à la main.");
          }
        }}
      >
        Copier le lien
      </Bouton>
      {typeof navigator !== "undefined" && "share" in navigator && (
        <Bouton large variante="discret" icone={Share2} onClick={() => navigator.share({ text: texte }).catch(() => undefined)}>
          Partager autrement
        </Bouton>
      )}
    </>
  );
}

/**
 * « Redonner le lien au client » : le même lien que celui qu'il a déjà reçu (redonnerLeLien, jamais un nouveau : il couperait
 * le premier). Demandé à l'ouverture ; un refus (pas parti, remis en main propre, corrigé, perdu, délai passé) se dit en clair.
 */
export function PanneauRedonnerLien({ ouvert, onFermer, devis, total }: { ouvert: boolean; onFermer: () => void; devis: DevisServeur; total: number }) {
  const [lu, setLu] = useState<{ url?: string; error?: string; message?: string } | null>(null);
  // Le lien est relu à chaque ouverture, après le rendu (une action du serveur lancée pendant le rendu dérange le routeur).
  useEffect(() => {
    if (!ouvert) return;
    let vivant = true;
    redonnerLeLien(devis.id)
      .then((r) => vivant && setLu(r))
      .catch(() => vivant && setLu({ error: "Pas de réseau : réessayez dans un instant." }));
    return () => {
      vivant = false;
    };
  }, [ouvert, devis.id]);
  const fermer = () => {
    setLu(null);
    onFermer();
  };
  return (
    <Panneau ouvert={ouvert} onFermer={fermer} titre="Redonner le lien au client" intro={lu?.url ? lu.message : undefined}>
      <div className="flex flex-col gap-2.5">
        {!lu && <p className="text-courant text-encre-2">Un instant : le lien est relu…</p>}
        {lu?.error && (
          <p role="alert" className="flex items-start gap-1.5 text-courant font-semibold text-erreur">
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 stroke-2" />
            {lu.error}
          </p>
        )}
        {/* Le lien redonné redit « corrigé » si le dernier envoi était celui d'une version corrigée (dernierEnvoiCorrige). */}
        {lu?.url && <PartagerLeLien lien={lu.url} texte={texteDuLien(devis.numero, total, lu.url, { corrige: devis.dernierEnvoiCorrige })} />}
      </div>
    </Panneau>
  );
}

/** « Est-il parti ? » : un e-mail réservé dont la messagerie n'a pas confirmé l'envoi (actions du développeur). */
export function BandeauEnSuspens({ quoteId, enSuspens, apres }: { quoteId: string; enSuspens: NonNullable<EnvoiServeur["enSuspens"]>; apres: (message: string) => void }) {
  const [erreur, setErreur] = useState<string | null>(null);
  const [renvoi, setRenvoi] = useState(false);
  const [enCours, demarrer] = useTransition();
  function faire(action: (id: string) => Promise<Resultat>) {
    setErreur(null);
    demarrer(async () => {
      const r = await auReseau(() => action(quoteId));
      if (r.error) return setErreur(r.error);
      apres(r.message ?? "C'est noté.");
    });
  }
  const ACTIONS = { confirmer: confirmerLEnvoi, renvoyer: renvoyerLeDevis, abandonner: abandonnerLEnvoi } as const;
  return <VueEnSuspens enSuspens={enSuspens} enCours={enCours} erreur={erreur} renvoi={renvoi} onRenvoi={setRenvoi} onGeste={(g) => faire(ACTIONS[g])} />;
}

const CANAUX: Record<string, string> = { email: "par e-mail", lien: "par un lien", main_propre: "en main propre" };

/**
 * Une question du client (décision du patron du 17.11.2026). Envoi allumé (interrupteur, boîte de l'entreprise, e-mail du
 * client) : « Répondre » ouvre la réponse, montre l'e-mail tel qu'il partira, puis « Envoyer la réponse » demande une
 * confirmation ; un seul e-mail part. Éteint : « Répondre par ma messagerie », « L'appeler », « Question traitée », et pourquoi.
 */
function Question({ m, etat, email, telephone }: { m: EnvoiServeur["messages"][number]; etat: EtatDesReponses; email: string; telephone: string }) {
  const router = useRouter();
  const montrer = useMessage();
  const [ouvert, setOuvert] = useState(false);
  const [texte, setTexte] = useState(m.reponse?.texte ?? "");
  const [confirmation, setConfirmation] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const fini = (message: string) => {
    setOuvert(false);
    setConfirmation(false);
    montrer(message);
    router.refresh();
  };
  function garder(envoyer: boolean) {
    setErreur(null);
    demarrer(async () => {
      const r = await auReseau(() => preparerLaReponse(m.id, texte));
      if (r.error || !r.replyId) return setErreur(r.error ?? "Enregistrement impossible. Réessayez.");
      if (!envoyer) return fini(r.message ?? "Réponse gardée.");
      const id = r.replyId;
      // La confirmation de l'écran (« Oui, envoyer la réponse ») est exigée par le serveur.
      const e = await auReseau(() => repondreAuClient(id, { confirme: true }), SANS_RESEAU_ENVOI);
      if (e.error) {
        setConfirmation(false);
        return setErreur(e.error);
      }
      fini(e.message ?? "Réponse envoyée.");
    });
  }
  function traitee() {
    demarrer(async () => {
      const r = await auReseau(() => marquerQuestionTraitee(m.id));
      if (r.error) return montrer(r.error);
      // « Annuler » : la question redevient en attente (rouvrirLaQuestion) ; refusé si une réponse est partie ou part, et ce
      // refus s'affiche tel quel (le message le dit à la place). « Répondre » reste visible entre-temps (reponse-vue.tsx).
      setOuvert(false);
      router.refresh();
      montrer(r.message ?? "Question notée comme traitée.", {
        annuler: async () => {
          const u = await auReseau(() => rouvrirLaQuestion(m.id));
          router.refresh();
          return u;
        },
      });
    });
  }
  // « Est-elle partie ? » : oui (confirmerLaReponse), renvoyer une fois après l'avertissement (renvoyerLaReponse confirmé),
  // non (abandonnerLaReponse : elle redevient à envoyer). Les refus du serveur s'affichent tels quels.
  const [renvoi, setRenvoi] = useState(false);
  const [erreurDoute, setErreurDoute] = useState<string | null>(null);
  function doute(action: (id: string) => Promise<{ error?: string; message?: string }>, parDefaut: string, envoi = false) {
    if (!m.reponse) return;
    const id = m.reponse.id;
    setErreurDoute(null);
    demarrer(async () => {
      const r = await auReseau(() => action(id), envoi ? SANS_RESEAU_ENVOI : undefined);
      if (r.error) {
        setRenvoi(false);
        return setErreurDoute(r.error);
      }
      fini(r.message ?? parDefaut);
    });
  }
  const confirmer = () => doute(confirmerLaReponse, "C'est noté : la réponse est partie.");
  const renvoyer = () => doute((id) => renvoyerLaReponse(id, { confirme: true }), "La réponse est repartie.", true);
  const abandonnerDoute = () => doute(abandonnerLaReponse, "C'est noté : la réponse n'est pas partie. Elle est gardée, à renvoyer.");
  // L'adresse relue sur le devis à l'ouverture de la réponse (une réponse déjà préparée) : celle à laquelle elle partira.
  const [adresseLue, setAdresseLue] = useState<{ destinataire: string | null; changee: boolean } | null>(null);
  const ouvrir = () => {
    setOuvert(true);
    if (!m.reponse || m.reponse.partie) return;
    const id = m.reponse.id;
    // Une lecture qui échoue (réseau, réponse introuvable) n'empêche rien : le serveur relit l'adresse au moment d'envoyer.
    lireLAdresseDeLaReponse(id)
      .then((r) => {
        if ("destinataire" in r) setAdresseLue({ destinataire: r.destinataire, changee: r.changee });
      })
      .catch(() => {});
  };
  // Un passage à compléter « […] » resté dans la réponse : dit sous le champ avant la confirmation, la même règle que le
  // serveur (qui refuse de toute façon) ; la réponse peut encore être gardée pour plus tard.
  const refusDuTexte = refusDesCrochets([texte]);
  // Le champ de la réponse : le bouton grisé par un « […] » renvoie à la phrase qui dit quoi corriger (ZoneTexte : <id>-erreur).
  const idReponse = useId();
  const apercu =
    etat.sorte === "allume" && m.apercu
      ? { de: etat.de, a: adresseLue?.changee && adresseLue.destinataire ? adresseLue.destinataire : etat.a, avis: avisAdresse(adresseLue), ...emailTelQuIlPartira(m.apercu, texte) }
      : null;
  return (
    <>
      <VueQuestion
        m={m}
        etat={etat}
        email={email}
        telephone={m.telephone || telephone}
        enCours={enCours}
        erreur={erreurDoute}
        renvoi={renvoi}
        onRepondre={ouvrir}
        onTraitee={traitee}
        onConfirmer={confirmer}
        onRenvoi={setRenvoi}
        onRenvoyer={renvoyer}
        onAbandonner={abandonnerDoute}
        ancre={`question-${m.id}`}
      />
      {apercu && (
        <Panneau
          ouvert={ouvert}
          onFermer={() => {
            setOuvert(false);
            setConfirmation(false);
          }}
          verrouille={enCours}
          titre="Répondre au client"
          intro={`Part de ${apercu.de} à ${apercu.a}, seulement après votre confirmation.`}
          pied={
            <div className="flex flex-col gap-2">
              {erreur && (
                <p role="alert" className="text-second font-semibold text-erreur">
                  {erreur}
                </p>
              )}
              {confirmation ? (
                <>
                  <p className="text-courant font-semibold [overflow-wrap:anywhere]">Envoyer cette réponse à {apercu.a}&nbsp;?</p>
                  <Bouton large icone={Send} enCours={enCours} onClick={() => garder(true)}>
                    Oui, envoyer la réponse
                  </Bouton>
                  <Bouton large variante="secondaire" disabled={enCours} onClick={() => setConfirmation(false)}>
                    Pas encore
                  </Bouton>
                </>
              ) : (
                <>
                  <Bouton
                    large
                    icone={Send}
                    disabled={!texte.trim() || enCours || Boolean(refusDuTexte)}
                    aria-describedby={refusDuTexte ? `${idReponse}-erreur` : undefined}
                    onClick={() => setConfirmation(true)}
                  >
                    Envoyer la réponse
                  </Bouton>
                  <Bouton large variante="secondaire" disabled={enCours || !texte.trim()} onClick={() => garder(false)}>
                    La garder pour plus tard
                  </Bouton>
                </>
              )}
              <p className="text-center text-second text-encre-2">Un seul e-mail part, même si vous touchez deux fois.</p>
            </div>
          }
        >
          <div className="flex flex-col gap-3">
            <ZoneTexte
              id={idReponse}
              label="Votre réponse"
              value={texte}
              maxLength={5000}
              readOnly={confirmation}
              onChange={(e) => setTexte(e.target.value)}
              data-autofocus
              erreur={refusDuTexte}
            />
            <ApercuReponse {...apercu} />
          </div>
        </Panneau>
      )}
    </>
  );
}

export function CarteChezLeClient({
  devis,
  envoi,
  email,
  telephone,
  onRedonnerLien,
  onSignePapier,
  rappel,
}: {
  devis: DevisServeur;
  envoi: EnvoiServeur;
  email: string;
  telephone: string;
  /** Le rappel d'un mois après « Ne pas relancer », ou « laissé » (rappel-devis.tsx) : une partie à lui, sous les gestes de la carte. */
  rappel?: React.ReactNode;
  /** « Redonner le lien au client » (devis parti par e-mail ou par un lien). */
  onRedonnerLien: () => void;
  /** « Il l'a déjà signé sur le papier » (remis en main propre, pas encore signé). */
  onSignePapier: () => void;
}) {
  if (!devis.sentAt) return null;
  const questions = envoi.messages;
  return (
    <Carte titre="Chez le client">
      <ol className="flex flex-col gap-2.5 px-[18px] pb-3 text-courant">
        <li className="flex items-start gap-3">
          <Send aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-action-texte" />
          <span>
            {/* Un devis remis ne « part » pas : il est remis en main propre, comme le dit le bouton qui l'a noté. */}
            {devis.sentChannel === "main_propre" ? "Remis en main propre" : `Parti ${CANAUX[devis.sentChannel ?? ""] ?? ""}`} le {longDateTime(devis.sentAt)}
            {devis.sentTo && devis.sentChannel === "email" && <span className="block text-second text-encre-2 break-all">À {devis.sentTo}</span>}
          </span>
        </li>
        {devis.sentChannel !== "main_propre" && (
          <li className="flex items-start gap-3">
            <Eye aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
            <span>
              {devis.viewCount > 0 ? `Ouvert ${devis.viewCount === 1 ? "une fois" : `${devis.viewCount} fois`}` : "Pas encore ouvert"}
              {devis.lastViewedAt && <span className="block text-second text-encre-2">Dernière fois le {longDateTime(devis.lastViewedAt)}</span>}
            </span>
          </li>
        )}
        {devis.sentChannel !== "main_propre" && (
          <li className="flex items-start gap-3">
            <FileDown aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
            <span>{devis.pdfTelecharge > 0 ? `PDF téléchargé ${devis.pdfTelecharge === 1 ? "une fois" : `${devis.pdfTelecharge} fois`}` : "PDF pas encore téléchargé"}</span>
          </li>
        )}
        {/* Signé (en ligne, sur papier ou noté gagné) : plus rien à relancer, la date restée dans la base ne se montre pas. */}
        {devis.nextActionOn && !devis.acceptedAt && devis.outcome !== "perdu" && devis.etat !== "signe" && (
          <li className="flex items-start gap-3">
            <Repeat aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
            <span>
              Relance prévue le {longDate(devis.nextActionOn)}
              {envoi.relance ? " : elle est prête à relire" : ""}
              {/* Pourquoi la date a bougé : en gris dessous, comme « Dernière fois le … » (la phrase tenait sur trois lignes). */}
              {devis.relanceAvancee && <span className="block text-second text-encre-2">Avancée parce que le client l&apos;a ouvert</span>}
            </span>
          </li>
        )}
      </ol>
      {/* Le rappel dû porte déjà « Il a signé » (le même panneau) : pas deux boutons pour le même geste dans la carte. */}
      {devis.sentChannel === "main_propre" && !devis.acceptedAt && devis.outcome !== "perdu" && devis.outcome !== "gagne" && !envoi.enSuspens && !devis.rappel && (
        <div className="px-[18px] pb-3">
          <Bouton variante="secondaire" taille="compacte" icone={PenLine} onClick={onSignePapier}>
            Il l&apos;a déjà signé sur le papier
          </Bouton>
        </div>
      )}
      {/* Corrigé depuis l'envoi : l'ancien lien ne vaut plus, le geste est « Renvoyer au client » (barre du bas). */}
      {(devis.sentChannel === "email" || devis.sentChannel === "lien") && devis.outcome !== "perdu" && !devis.modifie && (
        <div className="px-[18px] pb-3">
          <Bouton variante="secondaire" taille="compacte" icone={Share2} onClick={onRedonnerLien}>
            Redonner le lien au client
          </Bouton>
        </div>
      )}
      {rappel}
      {questions.length > 0 && (
        <div className="border-t border-filet px-[18px] pt-3 pb-3">
          <p className="text-courant font-bold">{questions.length === 1 ? "Sa question" : `Ses ${questions.length} messages`}</p>
          {questions.slice(0, 3).map((m) => (
            <Question key={m.id} m={m} email={email} telephone={telephone} etat={etatDesReponses({ ouvertes: envoi.reponsesOuvertes, expediteur: envoi.expediteur, entreprise: devis.entreprise, email })} />
          ))}
        </div>
      )}
    </Carte>
  );
}

/**
 * La relance préparée le matin, sur la page du devis (plus besoin d'« À valider ») : la relire, la corriger (objet, texte,
 * destinataire : saveFollowUp, gardée si elle est reproposée), l'envoyer d'ici sur confirmation (envoi réglé : la relance est
 * réservée avant l'e-mail, jamais deux fois) ou par la messagerie puis « Oui, elle est partie », ne pas relancer ; en doute,
 * « Est-elle partie ? » et « Renvoyer » confirmé. Les refus du serveur (devis signé ou perdu, relance plus à valider) se
 * disent tels quels.
 */
export function PanneauRelance({
  ouvert,
  onFermer,
  relance,
  apres,
  retour = false,
  onRetourVu = () => {},
  etatDevis = "",
  onRetiree = () => {},
  onReussi = () => {},
}: {
  ouvert: boolean;
  onFermer: () => void;
  relance: NonNullable<EnvoiServeur["relance"]>;
  apres: (message: string) => void;
  /** La messagerie avait été ouverte pour cette relance (relance-retour.ts) : « est-elle partie ? » d'abord. */
  retour?: boolean;
  /** La question du retour a eu sa réponse (ou on est passé à autre chose) : elle n'est plus reposée d'office. */
  onRetourVu?: () => void;
  /** L'état du devis relu (signé, perdu…) : pour dire pourquoi une relance n'est plus à valider. */
  etatDevis?: string;
  /** Un refus après coup (la phrase du serveur) : la page le garde pour le dire si la relance disparaît de la page relue. */
  onRetiree?: (refus: string) => void;
  /** Un geste a réussi : un refus gardé pour la relecture (relance-retrait.ts) ne vaut plus rien. */
  onReussi?: () => void;
}) {
  const router = useRouter();
  const montrer = useMessage();
  const depart = valeursDuServeur(relance);
  const cleServeur = cleDeLaRelance(depart);
  const [etapeLue, setEtapeBrute] = useState<EtapeRelance>("lire");
  // Au retour de la messagerie, la question passe d'abord ; elle seule, jusqu'à sa réponse.
  const etape: EtapeRelance = retour && etapeLue === "lire" && !relance.enSuspens ? "partie" : etapeLue;
  // « Envoyer » confirmé depuis la correction : la version corrigée s'enregistre puis part (saveFollowUp, intent=send).
  const [depuisCorrection, setDepuisCorrection] = useState(false);
  const [valeurs, setValeurs] = useState<ValeursRelance>(depart);
  // La correction enregistrée, lue en attendant la page relue : tant que la relance du serveur est celle d'avant
  // l'enregistrement (avant) ; dès que la page relue apporte la nouvelle, c'est elle qui se lit.
  const [enregistre, setEnregistre] = useState<{ valeurs: ValeursRelance; avant: string } | null>(null);
  const enAttente = enregistre !== null && enregistre.avant === cleServeur;
  const lues = enAttente ? enregistre.valeurs : depart;
  // La relance lue au début de la correction : si le serveur en apporte une autre pendant la saisie, on le dit avant d'écrire.
  const [base, setBase] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  // La relance retirée par un refus après coup (la phrase du serveur) : remise à zéro à chaque nouveau geste.
  const [retiree, setRetiree] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  // La vue montre la correction (pas une relance en doute) : ses boutons vont au pied du panneau.
  const corrigeAuPied = etape === "corriger" && !relance.enSuspens;

  function setEtape(e: EtapeRelance) {
    setErreur(null);
    setRetiree(null);
    if (retour) onRetourVu();
    if (e === "confirmer_envoi") {
      // Depuis la correction, la confirmation n'existe qu'avec une adresse bonne (celle qui est affichée).
      if (etape === "corriger" && refusDuDestinataire(valeurs.destinataire)) return setErreur(refusDuDestinataire(valeurs.destinataire));
      setDepuisCorrection(etape === "corriger");
    }
    // « Pas maintenant » après « Enregistrer et envoyer » : retour à la correction, rien de perdu.
    if (e === "lire" && etape === "confirmer_envoi" && depuisCorrection) return setEtapeBrute("corriger");
    if (e === "corriger") {
      setValeurs(lues);
      setBase(cleServeur);
    }
    if (e === "lire" && etape === "corriger") setBase(null);
    setEtapeBrute(e);
  }

  // Un refus, quel que soit le geste (enregistrer, écarter, envoyer, « Oui, elle est partie », renvoyer), selon ce qu'il dit
  // de la relance (suiteDuRefus) :
  //   - retirée (écartée, partie, introuvable) : la page se relit et dit pourquoi (d'après le devis relu, sinon la phrase du
  //     serveur sans « rechargez la page ») ; le refus est gardé pour l'écran que la relecture remonte (onRetiree) ;
  //   - elle peut rester (changée entre-temps, réservation refusée, plus en doute) : la page se relit et la phrase se dit
  //     comme un refus ordinaire, jamais tenue pour un retrait ni gardée ; une saisie en cours reste à l'écran ;
  //   - un autre refus : tel quel.
  function refuser(message: string) {
    const suite = suiteDuRefus(message);
    if (suite === "dire") return setErreur(message);
    if (suite === "relire") {
      setRetiree(null);
      setErreur(phraseRelanceRetiree(etatDevis, message));
      // Un second « Enregistrer » garde la saisie (la phrase l'a dit) : pas de seconde mise en garde « a changé entre-temps ».
      setBase(null);
      router.refresh();
      return;
    }
    setRetiree(message);
    setErreur(null);
    onRetiree(message);
    router.refresh();
  }

  function fin(r: Resultat | null, reussite: string) {
    if (r?.error) return refuser(r.error);
    // Réussi : aucun refus gardé ne doit plus rouvrir « La relance n'a plus lieu d'être » après la relecture.
    setRetiree(null);
    onReussi();
    // Partie, écartée ou envoyée d'ici : plus de question à reposer au retour.
    oublierOuverture();
    if (retour) onRetourVu();
    onFermer();
    apres(r?.message || reussite);
  }

  function enregistrer(envoyer: boolean) {
    // Jamais une adresse vide ou mal écrite enregistrée (l'écran grise déjà les boutons ; revérifié ici).
    const refus = refusDuDestinataire(valeurs.destinataire);
    if (refus) {
      setEtapeBrute("corriger");
      return setErreur(refus);
    }
    // Changée sur le serveur pendant la saisie : rien n'est écrasé sans le dire ; la saisie reste, un second appui la garde.
    if (relanceChangee(base, depart)) {
      setBase(cleServeur);
      setEtapeBrute("corriger");
      return setErreur(RELANCE_CHANGEE);
    }
    const form = new FormData();
    form.set("recipient_email", valeurs.destinataire.trim());
    form.set("subject", valeurs.objet);
    form.set("body", valeurs.texte);
    if (envoyer) form.set("intent", "send");
    setErreur(null);
    setRetiree(null);
    demarrer(async () => {
      const r = await auReseau(() => saveFollowUp(relance.id, null, form), envoyer ? SANS_RESEAU_ENVOI : "Pas de réseau : rien n'a été enregistré. Réessayez.");
      if (envoyer) return fin(r, "La relance est partie.");
      if (r?.error) return refuser(r.error);
      const gardees = { ...valeurs, destinataire: valeurs.destinataire.trim() };
      // Rien de changé : la page relue ne changera rien non plus (pas d'attente).
      setEnregistre(cleDeLaRelance(gardees) === cleServeur ? null : { valeurs: gardees, avant: cleServeur });
      setBase(null);
      setEtapeBrute("lire");
      onReussi();
      montrer("Relance corrigée : elle est gardée telle quelle.");
      router.refresh();
    });
  }

  const geste = (action: () => Promise<Resultat | null>, reussite: string, coupure?: string) => {
    setErreur(null);
    setRetiree(null);
    demarrer(async () => fin(await auReseau(action, coupure), reussite));
  };

  return (
    <Panneau
      ouvert={ouvert}
      onFermer={onFermer}
      verrouille={enCours}
      titre={titreDeLaRelance(etape, relance.enSuspens)}
      intro={lues.destinataire ? `À ${lues.destinataire}` : undefined}
      // « Corriger » : le texte devenu haut défile, les boutons restent au pied du panneau (vus sans défiler, 1280 × 800).
      pied={corrigeAuPied ? <BoutonsDeLaCorrection relance={relance} valeurs={valeurs} enCours={enCours} onEtape={setEtape} onEnregistrer={enregistrer} /> : undefined}
    >
      <VueRelance
        relance={enAttente ? { ...relance, destinataire: lues.destinataire || null } : relance}
        etape={etape}
        boutonsAuPied={corrigeAuPied}
        valeurs={etape === "corriger" || (etape === "confirmer_envoi" && depuisCorrection) ? valeurs : lues}
        erreur={retiree ? phraseRelanceRetiree(etatDevis, retiree) : erreur}
        enCours={enCours}
        enAttente={enAttente}
        onValeurs={setValeurs}
        onEtape={setEtape}
        onEnregistrer={enregistrer}
        onEnvoyer={() => (depuisCorrection ? enregistrer(true) : geste(() => sendFollowUpAction(relance.id), "La relance est partie.", SANS_RESEAU_ENVOI))}
        retour={retour && etape === "partie"}
        onMessagerie={() => {
          // Gardé sur l'appareil : au retour (même après un rechargement), « est-elle partie ? » est reposée.
          noterOuverture(relance.id);
          if (relance.messagerie?.copyText) void navigator.clipboard?.writeText(relance.messagerie.copyText).catch(() => undefined);
          window.setTimeout(() => setEtapeBrute("partie"), 1500);
        }}
        onCopier={() => {
          const texte = relance.messagerie?.copyText;
          if (!texte) return;
          void (navigator.clipboard?.writeText(texte) ?? Promise.reject(new Error("presse-papiers")))
            .then(() => montrer("Texte copié : collez-le dans le message."))
            .catch(() => setErreur("Copie impossible : sélectionnez le texte de la relance pour le copier."));
        }}
        onPartie={() => geste(() => markFollowUpSent(relance.id), "Relance notée partie.")}
        onEcarter={() => geste(() => ignoreFollowUp(relance.id), PAS_DE_RELANCE, "Pas de réseau : rien n'a changé. Réessayez.")}
        onConfirmerPartie={() => geste(() => confirmFollowUpAction(relance.id), "Relance notée partie.")}
        onRenvoyer={() => geste(() => resendFollowUpAction(relance.id), "Relance renvoyée.", SANS_RESEAU_ENVOI)}
      />
    </Panneau>
  );
}

/** Ouvert d'office sur la manière du dernier envoi : revenir au choix (e-mail, lien, main propre). */
function AutreManiere({ avant, onClick }: { avant: string | null; onClick: () => void }) {
  // Seul « Autre manière » est le lien ; la phrase d'avant (« Comme la dernière fois : … ») est du texte.
  return (
    <p className="-my-1 flex flex-wrap items-center gap-x-1.5 text-second text-encre-2">
      {avant && <span>{avant}</span>}
      <button type="button" onClick={onClick} className="inline-flex min-h-11 items-center font-bold text-action-texte underline">
        Autre manière
      </button>
    </p>
  );
}

/** Raisons proposées d'un appui (facultatives, internes : elles servent aux statistiques, le client ne les voit jamais). */
export const RAISONS_ABANDON = ["Trop cher", "Pas de réponse", "Une autre entreprise", "Projet arrêté"] as const;

/**
 * « Abandonner ce devis (il sera classé perdu) », avec sa raison et « Annuler » (abandonnerUnDevisEnvoye, annulerLAbandonDuDevis :
 * le devis reprend exactement son état d'avant) ; et « Le remettre en cours » pour tout devis perdu non signé.
 */
export function useAbandon(devis: DevisServeur) {
  const router = useRouter();
  const montrer = useMessage();
  const [enCours, demarrer] = useTransition();
  function abandonner(raison: string | null, fini: () => void) {
    demarrer(async () => {
      const r = await auReseau(() => abandonnerUnDevisEnvoye(devis.id, raison));
      if (r.error || !r.avant) return montrer(r.error ?? "Abandon impossible. Réessayez.");
      const avant = r.avant;
      fini();
      router.refresh();
      // Celui-ci reste 20 s pleines, le temps de lire la page qui a changé (un appui ailleurs ne le fait pas partir : exception
      // voulue à la règle 5 du kit) ; « Le remettre en cours » rattrape ensuite.
      montrer(r.message ?? "Devis abandonné : classé perdu.", {
        duree: 20000,
        partAuToucher: false,
        annuler: async () => {
          const u = await auReseau(() => annulerLAbandonDuDevis(devis.id, avant));
          router.refresh();
          return u;
        },
      });
    });
  }
  function remettre() {
    demarrer(async () => {
      // Tout devis perdu non signé, envoyé ou pas : envoyé, il revient « Envoyé » ; jamais parti, il revient « À finir ».
      const r = await auReseau(() => remettreLeDevisEnCours(devis.id));
      if (r.error) return montrer(r.error);
      router.refresh();
      montrer(r.message ?? "Le devis est de nouveau en cours.");
    });
  }
  return { abandonner, remettre, enCours };
}

/** Le premier poste sans prix (hors options), avec son rang : le blocage de l'envoi. */
export function premierSansPrix(postes: Poste[]) {
  const i = postes.findIndex((p) => !p.option && lu(p).prix === null);
  return i < 0 ? null : { rang: i + 1, p: postes[i] };
}
