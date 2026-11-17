"use client";

import { Check, PenLine, Trophy, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useState } from "react";
import { Bouton } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { Champ, ZoneTexte } from "@/kit/champ";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { formatAmount } from "@/estimates/numbers";
import { OUTCOMES } from "@/offers/outcomes";
import { deNom } from "@/lettres/mots";
import { marquer, retourDe, type Marque } from "@/app/(app)/_outils/ouverture";
import { phraseResultat, resultatAEffacer, type IssueOffre } from "@/app/(app)/_offre/resultat";
import { noterResultatOffre, type EtatResultat } from "@/app/(app)/_offre/resultat-actions";
import { DebutDesTravauxBloc, type DebutVu } from "@/app/(app)/_outils/debut-travaux";

// « Le résultat » de l'offre (lot 8, point 1) : après « Offre déposée », « Gagnée » (avec le montant) ou « Perdue » (avec la
// raison, facultative), et ensuite « Changer le résultat ». Gagnée : le chantier passe à « Signé » pour l'entreprise (le rail le
// lit dans offer_drafts.outcome) ; perdue : il sort des étapes. Rien n'est envoyé.

export type ResultatVu = { outcome: string | null; montant: number | null; note: string | null };

export function CarteResultat({
  draftId,
  entreprise,
  resultat,
  debut = null,
}: {
  draftId: string;
  entreprise: string;
  resultat: ResultatVu;
  /** Gagnée : le début des travaux de l'offre (lireDebutDeLEnvoi) ; null : pas de carte. */
  debut?: DebutVu | null;
}) {
  const router = useRouter();
  const montrer = useMessage();
  const [issue, setIssue] = useState<IssueOffre | null>(null);
  const [ouverture, setOuverture] = useState(0);
  const phrase = phraseResultat({ outcome: resultat.outcome, outcome_amount: resultat.montant, outcome_note: resultat.note });
  const [etatMarque, formAction, enCours] = useActionState<Marque<NonNullable<EtatResultat>> | null, FormData>(async (prev, formData) => {
    const rendu: EtatResultat = await noterResultatOffre(draftId, prev, formData).catch(() => ({ error: "Pas de réseau : rien n'a été noté. Réessayez." }));
    if (!rendu?.error) {
      setIssue(null);
      // Une correction (même résultat) ne fait pas changer d'étape : le message ne le dit pas.
      const correction = String(formData.get("outcome") ?? "") === resultat.outcome;
      montrer(correction ? (resultat.outcome === "gagne" ? "Montant corrigé." : "Raison enregistrée.") : (rendu?.message ?? "Résultat noté."));
      router.refresh();
    }
    return marquer(rendu, ouverture);
  }, null);
  const erreur = retourDe(etatMarque, ouverture)?.error;
  // Le même résultat rouvert : on corrige le montant ou la raison, l'étape du chantier ne change pas.
  const corrige = issue !== null && issue !== "en_attente" && issue === resultat.outcome;
  const ouvrir = (i: IssueOffre) => {
    setOuverture((n) => n + 1);
    setIssue(i);
  };

  return (
    <Carte titre="Le résultat" id="le-resultat" className="scroll-mt-20" data-resultat-offre>
      {!phrase && resultatAEffacer(resultat.outcome) ? (
        // Un résultat de l'ancien suivi (« Il a répondu », « Visite », « Devis envoyé ») : dit tel quel, il s'efface ici.
        <div className="px-[18px] pb-1" data-resultat-ancien>
          <p className="text-[17px] font-bold">{/* Espaces insécables dans les guillemets : « » ne part jamais seul à la ligne (vu au navigateur à 390). */}
          {`Noté dans l'ancien suivi : « ${OUTCOMES.find((o) => o.code === resultat.outcome)?.label ?? resultat.outcome} »`}</p>
          <p className="mt-0.5 text-second text-encre-2">Notez « Gagnée » ou « Perdue », ou effacez-le pour annuler le dépôt.</p>
        </div>
      ) : phrase ? (
        <div className="px-[18px] pb-1">
          <p className={resultat.outcome === "gagne" ? "flex items-center gap-2 text-[17px] font-bold text-action-texte" : "text-[17px] font-bold"}>
            {resultat.outcome === "gagne" && <Trophy aria-hidden className="size-5 shrink-0" />}
            {phrase}
          </p>
          <p className="mt-0.5 text-second text-encre-2">
            {resultat.outcome === "gagne" ? `Le chantier est à l'étape « Signé » pour ${entreprise}.` : `Le chantier est sorti des étapes pour ${entreprise}.`}
          </p>
        </div>
      ) : (
        <p className="px-[18px] pb-1 text-courant text-encre-2">L&apos;adjudicateur a décidé ? Notez le résultat.</p>
      )}
      <div className="flex flex-wrap gap-2 px-3.5 pt-2 pb-3">
        {resultat.outcome !== "gagne" && (
          <Bouton taille="compacte" icone={Trophy} onClick={() => ouvrir("gagne")}>
            {phrase ? "Finalement gagnée" : "Gagnée"}
          </Bouton>
        )}
        {resultat.outcome === "gagne" && (
          <Bouton taille="compacte" variante="secondaire" icone={PenLine} onClick={() => ouvrir("gagne")}>
            Corriger le montant
          </Bouton>
        )}
        {/* Perdue : la raison se corrige comme le montant d'une offre gagnée (vu au navigateur, lot 8). */}
        {resultat.outcome === "perdu" && (
          <Bouton taille="compacte" variante="secondaire" icone={PenLine} onClick={() => ouvrir("perdu")}>
            {resultat.note ? "Corriger la raison" : "Ajouter la raison"}
          </Bouton>
        )}
        {resultat.outcome !== "perdu" && (
          <Bouton taille="compacte" variante="secondaire" icone={X} onClick={() => ouvrir("perdu")}>
            {phrase ? "Finalement perdue" : "Perdue"}
          </Bouton>
        )}
        {resultatAEffacer(resultat.outcome) && (
          <Bouton taille="compacte" variante="discret" onClick={() => ouvrir("en_attente")}>
            Effacer le résultat
          </Bouton>
        )}
      </div>
      {/* Gagnée : le début des travaux se pose ici (l'ancienne page « Affaire gagnée » le faisait seule). */}
      {resultat.outcome === "gagne" && debut && <DebutDesTravauxBloc kind="envoi" id={draftId} vu={debut} titre ancre="debut-des-travaux" />}

      <Panneau
        ouvert={issue !== null}
        onFermer={() => setIssue(null)}
        verrouille={enCours}
        titre={
          corrige
            ? issue === "gagne"
              ? "Corriger le montant"
              : "La raison"
            : issue === "gagne"
              ? "Offre gagnée"
              : issue === "perdu"
                ? "Offre perdue"
                : issue === "en_attente"
                  ? "Effacer le résultat ?"
                  : "Le résultat"
        }
        intro={
          corrige
            ? `L'offre reste ${issue === "gagne" ? "gagnée" : "perdue"} : le chantier ne change pas d'étape.`
            : issue === "gagne"
            ? `Le chantier passera à « Signé » pour ${entreprise}.`
            : issue === "perdu"
              ? `Le chantier sortira des étapes pour ${entreprise}.`
              : issue === "en_attente"
                ? `L'offre ${deNom(entreprise)} attendra de nouveau la décision, et le chantier revient en « Devis ».`
                : undefined
        }
      >
        {issue && (
          <form
            key={ouverture}
            action={formAction}
            // Soumission manuelle : React ne vide pas les champs quand l'enregistrement échoue.
            onSubmit={(e) => {
              e.preventDefault();
              const formData = new FormData(e.currentTarget);
              startTransition(() => formAction(formData));
            }}
            className="flex flex-col gap-4"
          >
            <input type="hidden" name="outcome" value={issue} />
            {issue === "gagne" && (
              <Champ
                label="Montant de l'offre gagnée (CHF, hors taxes)"
                name="outcome_amount"
                inputMode="decimal"
                autoComplete="off"
                placeholder="85'000"
                defaultValue={resultat.montant != null ? formatAmount(Number(resultat.montant)).replace(/\.00$/, "") : ""}
                aide="Il compte dans les statistiques. Vous pourrez le corriger."
                data-autofocus
              />
            )}
            {issue === "perdu" && (
              <ZoneTexte
                label="Pourquoi (facultatif)"
                name="outcome_note"
                rows={3}
                maxLength={2000}
                defaultValue={resultat.outcome === "perdu" ? (resultat.note ?? "") : ""}
                placeholder="Prix trop haut, autre entreprise retenue…"
                data-autofocus
              />
            )}
            {erreur && !enCours && (
              <p role="alert" className="text-second font-semibold text-erreur">
                {erreur}
              </p>
            )}
            <Bouton type="submit" large icone={Check} enCours={enCours}>
              {corrige ? "Enregistrer" : issue === "gagne" ? "Noter gagnée" : issue === "perdu" ? "Noter perdue" : "Effacer le résultat"}
            </Bouton>
            <Bouton large variante="secondaire" disabled={enCours} onClick={() => setIssue(null)}>
              Ne rien changer
            </Bouton>
          </form>
        )}
      </Panneau>
    </Carte>
  );
}
