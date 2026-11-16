"use client";

import { CalendarDays, CircleAlert, Copy, Eye, Mail, MailQuestion, MessageCircle, Phone, Printer, Repeat, Send, Share2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { abandonnerLEnvoi, abandonnerUnDevisEnvoye, redonnerLeLien, confirmerLaReponse, marquerQuestionTraitee, preparerLaReponse, repondreAuClient, annulerLAbandonDuDevis, confirmerLEnvoi, donnerLePrix, faireUneOption, renvoyerLeDevis, retirerLePoste } from "@/app/(app)/_devis/actions";
import { markQuoteSentAction, sendQuoteAction, shareQuoteAction } from "@/app/(app)/(coque)/entreprises/[id]/devis/actions";
import { confirmFollowUpAction, ignoreFollowUp, resendFollowUpAction, sendFollowUpAction } from "@/app/(app)/(coque)/a-valider/followup-actions";
import { updateQuoteOutcome } from "@/app/(app)/(coque)/suivi/actions";
import { longDate, longDateTime } from "@/lib/format";
import { texteRenvoi } from "@/offers/texte-envoi";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { Champ, ZoneTexte } from "@/kit/champ";
import { useMessage } from "@/kit/message";
import { Option, OptionLien, Panneau } from "@/kit/panneau";
import { lu, quantiteEnClair, type Poste } from "./postes";
import type { Executer } from "./pour-ce-devis";
import { texteDuLien } from "@/quotes/etat-devis";
import type { DevisServeur, EnvoiServeur } from "./types";

// L'envoi d'un devis et ce qui suit (lot 5, maquette écrans 17 à 30), branchés sur les actions d'aujourd'hui et celles du
// développeur (devis-suretes) : jamais un envoi sans le geste du patron, un seul e-mail, « Est-il parti ? » en cas de doute.

type Resultat = { error?: string; message?: string };

const ESTCOURRIEL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
        <Champ label={`Prix CHF${unite ? ` le ${unite}` : ""}`} inputMode="decimal" value={prix} onChange={(e) => setPrix(e.target.value)} placeholder="Prix" data-autofocus erreur={erreur} />
        <Bouton large enCours={enCours} disabled={!prix.trim()} onClick={() => faire((c) => donnerLePrix(quoteId, { version: version(), poste: poste.rang - 1, prix, confirmeCorrection: c }))}>
          Donner le prix
        </Bouton>
        <div className="grid grid-cols-2 gap-2">
          <Bouton variante="secondaire" taille="compacte" icone={Trash2} disabled={enCours} onClick={() => faire((c) => retirerLePoste(quoteId, { version: version(), poste: poste.rang - 1, confirmeCorrection: c }))}>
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
}: {
  ouvert: boolean;
  onFermer: () => void;
  devis: DevisServeur;
  envoi: EnvoiServeur;
  client: { nom: string; email: string };
  total: number;
  version: () => number;
  apres: (message: string) => void;
}) {
  const [vue, setVue] = useState<"maniere" | "email" | "lien" | "main_propre">("maniere");
  const [a, setA] = useState(client.email);
  const [objet, setObjet] = useState(envoi.propose.objet);
  const [message, setMessage] = useState(envoi.propose.message);
  const [avance, setAvance] = useState(Boolean(envoi.signatureAvance));
  const [lien, setLien] = useState<string | null>(null);
  const [remplacer, setRemplacer] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const qui = client.nom.trim() || "votre client";
  const aujourdhui = longDate(new Date().toISOString());
  const fermer = () => {
    setVue("maniere");
    setErreur(null);
    setLien(null);
    setRemplacer(false);
    onFermer();
  };
  function gerer(r: Resultat & { postesSansPrix?: unknown[] }, ok: () => void) {
    if (r.error) return setErreur(r.error);
    ok();
  }

  const date = (
    <p className="flex items-start gap-2 rounded-tuile bg-info-fond px-4 py-3 text-second text-info-encre">
      <CalendarDays aria-hidden className="mt-0.5 size-4 shrink-0 stroke-2" />
      <span>
        Le devis sera daté du jour où il part : <b>{aujourdhui}</b>.
      </span>
    </p>
  );

  if (vue === "email") {
    const valable = ESTCOURRIEL.test(a.trim());
    return (
      <Panneau
        ouvert={ouvert}
        onFermer={fermer}
        verrouille={enCours}
        titre="Le devis par e-mail"
        intro={`Part de ${envoi.expediteur}, avec le PDF et un lien pour lire et signer.`}
        pied={
          <div className="flex flex-col gap-2">
            {erreur && (
              <p role="alert" className="flex items-start gap-1.5 text-second font-semibold text-erreur">
                <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
                {erreur}
              </p>
            )}
            <Bouton
              large
              icone={Send}
              enCours={enCours}
              disabled={!valable || !objet.trim() || !message.trim()}
              onClick={() =>
                demarrer(async () => {
                  setErreur(null);
                  const r = await sendQuoteAction(devis.id, { to: a.trim(), subject: objet, body: message, version: version(), presign: avance });
                  gerer(r, () => {
                    fermer();
                    apres(r.message ?? `Le devis est parti chez ${qui}.`);
                  });
                })
              }
            >
              Envoyer l&apos;e-mail
            </Bouton>
            <p className="text-center text-second text-encre-2">Un seul e-mail part, même si vous touchez deux fois.</p>
          </div>
        }
      >
        <div className="flex flex-col gap-3.5">
          <Champ label="À" type="email" inputMode="email" value={a} onChange={(e) => setA(e.target.value)} placeholder="L'e-mail du client" erreur={a.trim() && !valable ? "Cet e-mail n'est pas valable." : null} />
          <Champ label="Objet" value={objet} maxLength={200} onChange={(e) => setObjet(e.target.value)} />
          <ZoneTexte label="Message" value={message} onChange={(e) => setMessage(e.target.value)} aide="« [lien d'acceptation] » devient le lien personnel du client au moment de l'envoi." className="[&_textarea]:min-h-56" />
          {envoi.signatureAvance && (
            <label className="flex min-h-14 items-center gap-3 text-courant">
              <input type="checkbox" checked={avance} onChange={(e) => setAvance(e.target.checked)} className="size-6 accent-(--action)" />
              Signer d&apos;avance au nom de {envoi.signatureAvance}
            </label>
          )}
          {date}
        </div>
      </Panneau>
    );
  }

  if (vue === "lien") {
    const texte = texteDuLien(devis.numero, total, lien ?? "");
    return (
      <Panneau ouvert={ouvert} onFermer={fermer} verrouille={enCours} titre={lien ? "Le lien est prêt" : "Par un lien à partager"} intro={lien ? `Envoyez-le à ${qui} comme vous voulez. Il y lira le devis, pourra poser une question et le signer au doigt.` : undefined}>
        {lien ? (
          <div className="flex flex-col gap-2.5">
            <PartagerLeLien lien={lien} texte={texte} />
            <p className="text-second text-encre-2">Le devis est noté « Envoyé » aujourd&apos;hui.</p>
            <Bouton large onClick={fermer}>
              C&apos;est envoyé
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
            {date}
            {erreur && <p role="alert" className="text-second font-semibold text-erreur">{erreur}</p>}
            <Bouton
              large
              icone={Share2}
              enCours={enCours}
              onClick={() =>
                demarrer(async () => {
                  setErreur(null);
                  const r = await shareQuoteAction(devis.id, { version: version(), presign: avance, replace: remplacer });
                  if (r.linkExists) return setRemplacer(true);
                  gerer(r, () => setLien(r.url ?? null));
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
          <p className="text-courant">
            <b>1.</b> Imprimez le devis : il est daté d&apos;aujourd&apos;hui, {aujourdhui}.
          </p>
          <BoutonLien href={`/api/devis/${devis.id}/pdf`} target="_blank" variante="secondaire" icone={Printer} large>
            Imprimer le PDF
          </BoutonLien>
          <p className="text-courant">
            <b>2.</b> Remettez-le, puis dites-le ici : la relance se prévoit de la même façon.
          </p>
          {erreur && <p role="alert" className="text-second font-semibold text-erreur">{erreur}</p>}
          <Bouton
            large
            enCours={enCours}
            onClick={() =>
              demarrer(async () => {
                setErreur(null);
                const r = await markQuoteSentAction(devis.id, version());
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
      <div className="flex flex-col gap-1">
        {envoi.expediteur ? (
          <Option icone={Mail} titre="Par e-mail, avec un lien pour signer" detail={client.email ? `À ${client.email} · un seul e-mail part` : "Vous tapez son e-mail à l'étape suivante"} onClick={() => setVue("email")} />
        ) : (
          <OptionLien icone={Mail} titre="Par e-mail : pas encore réglé" detail={`L'envoi par e-mail n'est pas réglé pour ${devis.entreprise} : à faire une fois, dans sa fiche`} href={`/entreprises/${devis.companyId}`} />
        )}
        <Option icone={Share2} titre="Par un lien à partager" detail="WhatsApp, SMS… vous l'envoyez vous-même" onClick={() => setVue("lien")} />
        <Option icone={Printer} titre="Remis en main propre" detail="Vous imprimez le PDF ; il signe sur le papier" onClick={() => setVue("main_propre")} />
        <div className="mt-2">{date}</div>
        <OptionLien icone={Eye} titre="Voir comme le client" detail="Rien n'est compté ni envoyé" href={`/apercu/devis/${devis.id}`} />
      </div>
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
  const [demande, setDemande] = useState(false);
  if (ouvert && !demande) {
    setDemande(true);
    void redonnerLeLien(devis.id)
      .then(setLu)
      .catch(() => setLu({ error: "Pas de réseau : réessayez dans un instant." }));
  }
  const fermer = () => {
    setDemande(false);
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
        {lu?.url && <PartagerLeLien lien={lu.url} texte={texteDuLien(devis.numero, total, lu.url)} />}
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
      const r = await action(quoteId);
      if (r.error) return setErreur(r.error);
      apres(r.message ?? "C'est noté.");
    });
  }
  if (enSuspens.etat === "en_cours") {
    return (
      <p className="flex items-start gap-3 rounded-carte bg-info-fond px-4 py-3.5 text-courant text-info-encre">
        <MailQuestion aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
        Envoi en cours à {enSuspens.destinataire}… Rechargez la page dans un instant.
      </p>
    );
  }
  return (
    <div className="rounded-carte bg-presse-fond px-4 py-3.5 text-courant text-presse">
      <p>
        <b>Est-il parti ?</b> La messagerie n&apos;a pas confirmé l&apos;e-mail à <span className="break-all">{enSuspens.destinataire}</span>. Regardez dans les messages
        envoyés de l&apos;entreprise : y est-il ?
      </p>
      {renvoi ? (
        <div className="mt-2.5 flex flex-col gap-2">
          <p className="text-second">Renvoyer ? {texteRenvoi(enSuspens.destinataire)}</p>
          <div className="grid grid-cols-2 gap-2">
            <Bouton taille="compacte" enCours={enCours} onClick={() => faire(renvoyerLeDevis)}>
              Oui, renvoyer
            </Bouton>
            <Bouton taille="compacte" variante="secondaire" onClick={() => setRenvoi(false)}>
              Non
            </Bouton>
          </div>
        </div>
      ) : (
        <div className="mt-2.5 flex flex-col gap-2">
          <Bouton taille="compacte" enCours={enCours} onClick={() => faire(confirmerLEnvoi)}>
            Oui, il est parti
          </Bouton>
          <div className="grid grid-cols-2 gap-2">
            <Bouton taille="compacte" variante="secondaire" disabled={enCours} onClick={() => setRenvoi(true)}>
              Renvoyer
            </Bouton>
            <Bouton taille="compacte" variante="secondaire" disabled={enCours} onClick={() => faire(abandonnerLEnvoi)}>
              Non, pas parti
            </Bouton>
          </div>
        </div>
      )}
      {erreur && <p role="alert" className="mt-2 text-second font-semibold text-erreur">{erreur}</p>}
    </div>
  );
}

const CANAUX: Record<string, string> = { email: "par e-mail", lien: "par un lien", main_propre: "en main propre" };

/** « Chez le client » : parti, ouvert, ses questions, la relance. */
/**
 * Une question du client (lot 5, troisième vague) : son texte, et ce qu'on en fait : « Répondre » (la réponse est gardée ; elle
 * part par e-mail seulement quand le patron a ouvert cet envoi), « Question traitée » (répondue autrement), ou appeler.
 */
function Question({ m, email, telephone, ouvertes }: { m: EnvoiServeur["messages"][number]; email: string; telephone: string; ouvertes: boolean }) {
  const router = useRouter();
  const montrer = useMessage();
  const [ouvert, setOuvert] = useState(false);
  const [texte, setTexte] = useState(m.reponse?.texte ?? "");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const tel = (m.telephone || telephone).replace(/[^\d+]/g, "");
  const fini = (message: string) => {
    setOuvert(false);
    montrer(message);
    router.refresh();
  };
  function garder(envoyer: boolean) {
    setErreur(null);
    demarrer(async () => {
      const r = await preparerLaReponse(m.id, texte);
      if (r.error || !r.replyId) return setErreur(r.error ?? "Enregistrement impossible. Réessayez.");
      if (!envoyer) return fini(r.message ?? "Réponse gardée.");
      const e = await repondreAuClient(r.replyId);
      if (e.error) return setErreur(e.error);
      fini(e.message ?? "Réponse envoyée.");
    });
  }
  function traitee() {
    demarrer(async () => {
      const r = await marquerQuestionTraitee(m.id);
      if (r.error) return montrer(r.error);
      fini(r.message ?? "Question notée comme traitée.");
    });
  }
  function confirmer() {
    if (!m.reponse) return;
    const id = m.reponse.id;
    demarrer(async () => {
      const r = await confirmerLaReponse(id);
      if (r.error) return montrer(r.error);
      fini(r.message ?? "C'est noté.");
    });
  }
  return (
    <div className="mt-2 rounded-tuile bg-carte-2 px-3.5 py-2.5 text-courant">
      <p className="text-second text-encre-2">
        {m.sorte === "nouvelle_version" ? "Demande une nouvelle version" : "Question"}, le {longDateTime(m.le)}
        {m.traitee ? " · traitée" : ""}
      </p>
      <p className="mt-0.5 [overflow-wrap:anywhere] whitespace-pre-line">« {m.texte} »</p>
      {m.reponse && (
        <p className="mt-1.5 text-second text-encre-2">
          {m.reponse.partie ? "Votre réponse est partie" : m.reponse.enSuspens ? "Votre réponse : envoi pas confirmé" : "Votre réponse est gardée"} : « {m.reponse.texte.slice(0, 120)}
          {m.reponse.texte.length > 120 ? "…" : ""} »
        </p>
      )}
      {!m.traitee && (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {m.sorte === "question" && !m.reponse?.partie && !m.reponse?.enSuspens && (
            <Bouton taille="compacte" icone={MessageCircle} onClick={() => setOuvert(true)}>
              Répondre
            </Bouton>
          )}
          {m.reponse?.enSuspens && (
            <Bouton taille="compacte" enCours={enCours} onClick={confirmer}>
              Oui, elle est partie
            </Bouton>
          )}
          {tel && (
            <BoutonLien href={`tel:${tel}`} icone={Phone} variante="secondaire" taille="compacte">
              Appeler
            </BoutonLien>
          )}
          <Bouton taille="compacte" variante="discret" enCours={enCours} onClick={traitee}>
            Question traitée
          </Bouton>
        </div>
      )}
      <Panneau
        ouvert={ouvert}
        onFermer={() => setOuvert(false)}
        verrouille={enCours}
        titre="Répondre au client"
        intro={ouvertes ? (email ? `Part par e-mail à ${email}, après votre appui.` : "Le client n'a pas d'e-mail connu : appelez-le.") : "L'envoi par e-mail des réponses attend votre accord : votre réponse est gardée ici. Pour l'instant, appelez le client ou répondez depuis votre messagerie."}
      >
        <div className="flex flex-col gap-3">
          <p className="rounded-tuile bg-carte-2 px-4 py-3 text-second">« {m.texte} »</p>
          <ZoneTexte label="Votre réponse" value={texte} maxLength={5000} onChange={(e) => setTexte(e.target.value)} data-autofocus />
          {erreur && <p role="alert" className="text-second font-semibold text-erreur">{erreur}</p>}
          {ouvertes && email ? (
            <>
              <Bouton large icone={Send} enCours={enCours} disabled={!texte.trim()} onClick={() => garder(true)}>
                Envoyer la réponse
              </Bouton>
              <Bouton large variante="secondaire" disabled={enCours || !texte.trim()} onClick={() => garder(false)}>
                La garder pour plus tard
              </Bouton>
            </>
          ) : (
            <>
              <Bouton large enCours={enCours} disabled={!texte.trim()} onClick={() => garder(false)}>
                Garder la réponse
              </Bouton>
              {email && (
                <BoutonLien
                  href={`mailto:${email}?subject=${encodeURIComponent("Votre question sur le devis")}&body=${encodeURIComponent(texte)}`}
                  variante="secondaire"
                  icone={Mail}
                  large
                >
                  L&apos;écrire dans ma messagerie
                </BoutonLien>
              )}
            </>
          )}
        </div>
      </Panneau>
    </div>
  );
}

export function CarteChezLeClient({
  devis,
  envoi,
  email,
  telephone,
  onRedonnerLien,
}: {
  devis: DevisServeur;
  envoi: EnvoiServeur;
  email: string;
  telephone: string;
  /** « Redonner le lien au client » (devis parti par e-mail ou par un lien). */
  onRedonnerLien: () => void;
}) {
  if (!devis.sentAt) return null;
  const questions = envoi.messages;
  return (
    <Carte titre="Chez le client">
      <ol className="flex flex-col gap-2.5 px-[18px] pb-3 text-courant">
        <li className="flex items-start gap-3">
          <Send aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-action-texte" />
          <span>
            Parti {CANAUX[devis.sentChannel ?? ""] ?? ""} le {longDateTime(devis.sentAt)}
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
        {devis.nextActionOn && !devis.acceptedAt && devis.outcome !== "perdu" && (
          <li className="flex items-start gap-3">
            <Repeat aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
            <span>Relance prévue le {longDate(devis.nextActionOn)}{envoi.relance ? " : elle est prête à relire" : ""}</span>
          </li>
        )}
      </ol>
      {(devis.sentChannel === "email" || devis.sentChannel === "lien") && devis.outcome !== "perdu" && (
        <div className="px-[18px] pb-3">
          <Bouton variante="secondaire" taille="compacte" icone={Share2} onClick={onRedonnerLien}>
            Redonner le lien au client
          </Bouton>
        </div>
      )}
      {questions.length > 0 && (
        <div className="border-t border-filet px-[18px] pt-3 pb-3">
          <p className="text-courant font-bold">{questions.length === 1 ? "Sa question" : `Ses ${questions.length} messages`}</p>
          {questions.slice(0, 3).map((m) => (
            <Question key={m.id} m={m} email={email} telephone={telephone} ouvertes={envoi.reponsesOuvertes} />
          ))}
        </div>
      )}
    </Carte>
  );
}

/** La relance préparée le matin : la relire, l'envoyer (un seul e-mail), ou l'écarter ; en doute, « Est-elle partie ? ». */
export function PanneauRelance({ ouvert, onFermer, relance, apres }: { ouvert: boolean; onFermer: () => void; relance: NonNullable<EnvoiServeur["relance"]>; apres: (message: string) => void }) {
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  function faire(action: (id: string) => Promise<Resultat | null>) {
    setErreur(null);
    demarrer(async () => {
      const r = await action(relance.id);
      if (r?.error) return setErreur(r.error);
      onFermer();
      apres(r?.message ?? "C'est fait.");
    });
  }
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} verrouille={enCours} titre={relance.enSuspens ? "La relance est-elle partie ?" : "Relancer le client"} intro={relance.destinataire ? `À ${relance.destinataire}` : undefined}>
      <div className="flex flex-col gap-3">
        <div className="rounded-tuile bg-carte-2 px-4 py-3 text-courant">
          <p className="font-bold">{relance.objet}</p>
          <p className="mt-1.5 whitespace-pre-line text-encre-2">{relance.message}</p>
        </div>
        {erreur && <p role="alert" className="text-second font-semibold text-erreur">{erreur}</p>}
        {relance.enSuspens ? (
          <>
            <Bouton large enCours={enCours} onClick={() => faire(confirmFollowUpAction)}>
              Oui, elle est partie
            </Bouton>
            <Bouton large variante="secondaire" disabled={enCours} onClick={() => faire(resendFollowUpAction)}>
              La renvoyer
            </Bouton>
          </>
        ) : (
          <>
            <Bouton large icone={Send} enCours={enCours} onClick={() => faire(sendFollowUpAction)}>
              Envoyer la relance
            </Bouton>
            <Bouton large variante="secondaire" disabled={enCours} onClick={() => faire(ignoreFollowUp)}>
              Ne pas relancer
            </Bouton>
            <p className="text-second text-encre-2">Pour changer son texte : « À valider », comme aujourd&apos;hui.</p>
          </>
        )}
      </div>
    </Panneau>
  );
}

/** Raisons proposées d'un appui (facultatives, internes : elles servent aux statistiques, le client ne les voit jamais). */
export const RAISONS_ABANDON = ["Trop cher", "Pas de réponse", "Une autre entreprise", "Projet arrêté"] as const;

/**
 * « Abandonner ce devis (il sera classé perdu) », avec sa raison et « Annuler » (abandonnerUnDevisEnvoye, annulerLAbandonDuDevis :
 * le devis reprend exactement son état d'avant) ; et « Le remettre en cours » pour un devis perdu et envoyé.
 */
export function useAbandon(devis: DevisServeur) {
  const router = useRouter();
  const montrer = useMessage();
  const [enCours, demarrer] = useTransition();
  function abandonner(raison: string | null, fini: () => void) {
    demarrer(async () => {
      const r = await abandonnerUnDevisEnvoye(devis.id, raison);
      if (r.error || !r.avant) return montrer(r.error ?? "Abandon impossible. Réessayez.");
      const avant = r.avant;
      fini();
      router.refresh();
      montrer(r.message ?? "Devis abandonné : classé perdu.", {
        annuler: async () => {
          const u = await annulerLAbandonDuDevis(devis.id, avant);
          router.refresh();
          return u;
        },
      });
    });
  }
  function remettre() {
    demarrer(async () => {
      const fd = new FormData();
      fd.set("outcome", "devis");
      fd.set("outcome_amount", devis.outcomeAmount != null ? String(devis.outcomeAmount) : "");
      fd.set("outcome_note", devis.outcomeNote ?? "");
      fd.set("next_action_on", "");
      const r = await updateQuoteOutcome(devis.id, null, fd);
      if (r?.error) return montrer(r.error);
      router.refresh();
      montrer("Le devis est de nouveau en cours.");
    });
  }
  return { abandonner, remettre, enCours };
}

/** Le premier poste sans prix (hors options), avec son rang : le blocage de l'envoi. */
export function premierSansPrix(postes: Poste[]) {
  const i = postes.findIndex((p) => !p.option && lu(p).prix === null);
  return i < 0 ? null : { rang: i + 1, p: postes[i] };
}
