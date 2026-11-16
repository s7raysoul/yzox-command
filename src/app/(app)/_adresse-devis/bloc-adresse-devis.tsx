"use client";

import { ChevronDown, Globe, Lock, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bouton } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { Champ } from "@/kit/champ";
import { Pastille, type TonPastille } from "@/kit/pastille";
import type { AdresseDesDevis, OptionsEnregistrement, ResultatAdresse } from "@/quotes/adresse-actions";
import { Avis } from "@/app/(app)/_outils/avis";
import { enregistrerAdresseDesDevis, verifierAdresseDesDevis } from "./actions";

// « Adresse des devis » (lot 10, étape 5), un bloc de la carte de l'entreprise : l'adresse avec laquelle les liens de devis
// partent chez le client (devis.son-entreprise.ch), sinon l'adresse de l'application. Toutes les phrases (état, erreurs,
// messages, avertissements, droits) viennent des actions (src/quotes/adresse-actions.ts) et s'affichent telles quelles.
// Un membre lit l'état et pourquoi il ne peut pas le changer, sans champ ni bouton.

const ETATS: Record<AdresseDesDevis["etat"], { mot: string; ton: TonPastille }> = {
  "sans-domaine": { mot: "Pas de domaine", ton: "neutre" },
  "en-attente": { mot: "En attente", ton: "presse" },
  branche: { mot: "Branché", ton: "action" },
};

/** Ce que le bloc garde du dernier geste : la question posée (avertissement, reprise) et ce qu'il faut rappeler pour la confirmer. */
type Question = { domaine: string; options: OptionsEnregistrement; avertissement?: ResultatAdresse["avertissement"]; reprise?: ResultatAdresse["reprise"] };

export function BlocAdresseDevis({
  companyId,
  adresse: lue,
  erreurDeLecture = null,
  exemple,
  cibleNetlify,
}: {
  companyId: string;
  adresse: AdresseDesDevis | null;
  /** La lecture a échoué : la phrase de l'action, et rien d'autre. */
  erreurDeLecture?: string | null;
  /** « devis.mon-entreprise.ch » (EXEMPLE_DOMAINE). */
  exemple: string;
  /** L'adresse Netlify du site, vers laquelle pointe l'enregistrement « devis » (« mon-site.netlify.app ») ; null si inconnue. */
  cibleNetlify: string | null;
}) {
  const router = useRouter();
  const [adresse, setAdresse] = useState(lue);
  const [saisie, setSaisie] = useState(lue?.domaine ?? "");
  const [retour, setRetour] = useState<{ error?: string; message?: string } | null>(erreurDeLecture ? { error: erreurDeLecture } : null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [enCours, demarrer] = useTransition();

  function apres(rendu: ResultatAdresse, domaine: string, options: OptionsEnregistrement) {
    if (rendu.adresse) setAdresse(rendu.adresse);
    setRetour(rendu.error || rendu.message ? { error: rendu.error, message: rendu.message } : null);
    // Une question à poser : rien n'a été écrit ; « Confirmer » ou « Reprendre » rappelle l'action avec la même saisie.
    setQuestion(rendu.avertissement || rendu.reprise ? { domaine, options, avertissement: rendu.avertissement, reprise: rendu.reprise } : null);
    if (rendu.message && !rendu.error) router.refresh();
  }

  function enregistrer(domaine: string, options: OptionsEnregistrement = {}) {
    setRetour(null);
    demarrer(async () => {
      const rendu = await enregistrerAdresseDesDevis(companyId, domaine, options).catch(() => ({ error: "Pas de réponse du serveur. Réessayez." }) as ResultatAdresse);
      apres(rendu, domaine, options);
    });
  }

  function verifier() {
    setRetour(null);
    setQuestion(null);
    demarrer(async () => {
      const rendu = await verifierAdresseDesDevis(companyId).catch(() => ({ error: "Pas de réponse du serveur. Réessayez." }) as ResultatAdresse);
      apres(rendu, saisie, {});
    });
  }

  const etat = adresse ? ETATS[adresse.etat] : null;

  return (
    <Carte id="adresse-des-devis" titre="Adresse des devis" className="scroll-mt-6">
      <div className="space-y-3 px-[18px] pb-3" data-adresse-devis>
        {adresse && etat && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Pastille ton={etat.ton} icone={adresse.etat === "branche" ? ShieldCheck : Globe}>
                {etat.mot}
              </Pastille>
            </div>
            <p className="text-courant [overflow-wrap:anywhere]">{adresse.phrase}</p>
            <p className="text-second text-encre-2 [overflow-wrap:anywhere]">
              Les liens que vos clients reçoivent commencent par <span className="font-semibold text-encre">{adresse.adresseDesLiens}</span>.
            </p>
          </>
        )}

        {adresse && !adresse.peutModifier && adresse.phraseDroits && (
          <p className="flex items-start gap-2 text-second font-semibold text-encre-2">
            <Lock aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
            {adresse.phraseDroits}
          </p>
        )}

        {adresse?.peutModifier && (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                enregistrer(saisie);
              }}
              className="space-y-3"
            >
              <Champ
                label="Adresse des liens de devis"
                name="quote_domain"
                value={saisie}
                onChange={(e) => setSaisie(e.target.value)}
                placeholder={exemple}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                inputMode="url"
                disabled={enCours}
                aide={`Le nom seul, par exemple ${exemple} : sans « https:// » ni « / ». Vide : les liens partent avec l'adresse de l'application.`}
              />
              <div className="flex flex-wrap gap-2">
                <Bouton type="submit" taille="compacte" enCours={enCours && !question}>
                  Enregistrer
                </Bouton>
                {adresse.domaine && (
                  <Bouton variante="secondaire" taille="compacte" icone={ShieldCheck} disabled={enCours} onClick={verifier}>
                    Vérifier
                  </Bouton>
                )}
                {adresse.domaine && (
                  <Bouton variante="discret" taille="compacte" disabled={enCours} onClick={() => enregistrer("")}>
                    Retirer l&apos;adresse
                  </Bouton>
                )}
              </div>
            </form>

            {question?.avertissement && (
              <AvertissementAdresse
                avertissement={question.avertissement}
                enCours={enCours}
                onConfirmer={() => enregistrer(question.domaine, { ...question.options, confirme: true })}
                onAnnuler={() => setQuestion(null)}
              />
            )}
            {question?.reprise && !question.avertissement && (
              <RepriseAdresse entreprise={question.reprise.entreprise} enCours={enCours} onReprendre={() => enregistrer(question.domaine, { ...question.options, reprendre: true })} />
            )}
          </>
        )}

        {retour?.error && !enCours && <Avis ton="erreur">{retour.error}</Avis>}
        {retour?.message && !retour.error && !enCours && <Avis ton="fait">{retour.message}</Avis>}

        {adresse?.peutModifier && <ModeDEmploi exemple={exemple} cibleNetlify={cibleNetlify} />}
      </div>
    </Carte>
  );
}

/** Rien n'a été écrit : la phrase de l'action, le nombre de devis ouverts, « Confirmer » ou « Ne rien changer ». */
export function AvertissementAdresse({
  avertissement,
  enCours,
  onConfirmer,
  onAnnuler,
}: {
  avertissement: NonNullable<ResultatAdresse["avertissement"]>;
  enCours: boolean;
  onConfirmer: () => void;
  onAnnuler: () => void;
}) {
  return (
    <div className="space-y-3 rounded-tuile bg-presse-fond p-3.5" data-avertissement>
      <p className="text-courant font-semibold text-presse [overflow-wrap:anywhere]">{avertissement.phrase}</p>
      {avertissement.devisOuverts > 0 && (
        <p className="text-second font-bold text-presse">{avertissement.devisOuverts === 1 ? "1 devis encore ouvert" : `${avertissement.devisOuverts} devis encore ouverts`}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Bouton taille="compacte" enCours={enCours} onClick={onConfirmer}>
          Confirmer
        </Bouton>
        <Bouton variante="secondaire" taille="compacte" disabled={enCours} onClick={onAnnuler}>
          Ne rien changer
        </Bouton>
      </div>
    </div>
  );
}

/** L'adresse est saisie, sans être vérifiée, sur la carte d'une autre entreprise : la reprendre ici. */
export function RepriseAdresse({ entreprise, enCours, onReprendre }: { entreprise: string; enCours: boolean; onReprendre: () => void }) {
  return (
    <div data-reprise>
      <Bouton variante="secondaire" taille="compacte" enCours={enCours} onClick={onReprendre}>
        {`Reprendre ici l'adresse saisie pour ${entreprise}`}
      </Bouton>
    </div>
  );
}

/** Les quatre gestes pour brancher une adresse, en mots simples, repliés. */
export function ModeDEmploi({ exemple, cibleNetlify }: { exemple: string; cibleNetlify: string | null }) {
  const cible = cibleNetlify ? <span className="font-semibold text-encre [overflow-wrap:anywhere]">{cibleNetlify}</span> : "l'adresse Netlify du site (elle finit par .netlify.app)";
  return (
    <details className="group/emploi">
      <summary className="-mx-1 inline-flex min-h-12 cursor-pointer list-none items-center gap-1.5 rounded-full px-1 text-second font-bold text-action-texte hover:underline [&::-webkit-details-marker]:hidden">
        Comment brancher votre adresse
        <ChevronDown aria-hidden className="size-4 stroke-2 transition-transform group-open/emploi:rotate-180 motion-reduce:transition-none" />
      </summary>
      <ol className="mt-1 list-decimal space-y-2 pl-5 text-second text-encre-2">
        <li>
          Chez l&apos;hébergeur de votre nom de domaine (là où vous l&apos;avez acheté), ajoutez un enregistrement « CNAME » : une ligne qui
          dit « ce nom-là mène à telle adresse ». Nom : <span className="font-semibold text-encre">devis</span>. Valeur : {cible}.
        </li>
        <li>Sur Netlify, dans les domaines du site, ajoutez la même adresse ({exemple}, avec votre nom).</li>
        <li>Attendez que Netlify montre le cadenas à côté de l&apos;adresse : la connexion est alors protégée. Cela peut prendre un moment.</li>
        <li>Revenez ici, enregistrez l&apos;adresse si ce n&apos;est pas fait, puis appuyez sur « Vérifier ».</li>
      </ol>
      <p className="mt-2 flex items-start gap-2 text-second font-semibold text-presse">
        <Lock aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
        Ne retirez jamais un ancien domaine de Netlify : les liens déjà envoyés à vos clients s&apos;en servent.
      </p>
    </details>
  );
}
