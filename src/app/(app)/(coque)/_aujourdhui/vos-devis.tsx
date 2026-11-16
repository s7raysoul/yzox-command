import { FileText, Layers2, MessageCircleQuestion, Repeat } from "lucide-react";
import { lignesDevis, nomDevis } from "@/chantiers/chantiers";
import { majuscule, nomClient, prixACompleter } from "@/chantiers/aujourdhui";
import { appartient, type LigneChantier } from "@/chantiers/rail";
import { Carte } from "@/kit/carte";
import { Ligne } from "@/kit/ligne";
import { adresseDuDevis, MOTS_ETAT } from "@/quotes/etat-devis";

// « Vos devis » d'Aujourd'hui (lot 5, maquette écran 1) : seulement ce qui attend un geste, une ligne par sujet avec son nombre
// (à finir, à relancer, une question du client), puis « Tous vos devis » vers Chantiers › Devis. Tout vient de la même lecture
// du rail que la phrase du matin et l'étape Devis : jamais deux nombres pour les mêmes devis. Rien à faire : une phrase courte.

const LISTE = "/chantiers?etape=devis";

/** Un seul devis : son adresse ; plusieurs : la liste des devis. */
function lien(lignes: readonly LigneChantier[], devisId?: (l: LigneChantier) => string | null) {
  if (lignes.length !== 1) return LISTE;
  const id = devisId ? devisId(lignes[0]) : lignes[0].quoteId;
  return id ? adresseDuDevis(id) : lignes[0].projectId ? `/chantiers/${lignes[0].projectId}?depuis=accueil` : LISTE;
}

/** Le devis en une ligne grise : « Corcelles-Cormondrèche, devis n° 2026-001, Jean-Pierre Kuntzer » ; plusieurs : leurs lieux. */
function detail(lignes: readonly LigneChantier[], noms: (ids: string[]) => string) {
  if (lignes.length === 1) {
    const l = lignes[0];
    return [nomDevis(l).lieu, ...lignesDevis(l), noms(l.entreprises)].filter(Boolean).join(" · ");
  }
  const lieux = [...new Set(lignes.map((l) => nomDevis(l).lieu))];
  return `${lieux.slice(0, 3).join(", ")}${lieux.length > 3 ? "…" : ""}`;
}

export function CarteVosDevis({
  aFinir,
  aRelancer,
  questions,
  enCours,
  noms,
}: {
  /** Devis prêts à envoyer ou qui attendent un prix (devis_a_envoyer, devis_a_completer). */
  aFinir: LigneChantier[];
  /** Devis envoyés dont la relance est due (liste relances, lignes d'un devis). */
  aRelancer: LigneChantier[];
  /** Clients qui ont posé une question depuis la page de leur devis (messages_clients). */
  questions: LigneChantier[];
  /** Nombre de l'étape Devis du rail (tous les devis en cours). */
  enCours: number;
  noms: (ids: string[]) => string;
}) {
  const total = aFinir.length + aRelancer.length + questions.length;
  if (total === 0 && enCours === 0) {
    return (
      <p className="flex items-start gap-3 px-2 text-courant text-encre-2">
        <FileText aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
        Aucun devis en cours : le « + » en haut en commence un, avec ou sans plans.
      </p>
    );
  }
  const prix = aFinir.reduce((n, l) => n + (appartient(l, "devis_a_completer") ? Math.max(1, l.devis?.prixManquants ?? l.prixManquants) : 0), 0);
  const unSeul = (l: LigneChantier) => nomClient(l.client) ?? nomDevis(l).lieu;
  return (
    <Carte titre="Vos devis" compteur={total || undefined} className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
      {aFinir.length > 0 && (
        <Ligne
          pastille={<FileText />}
          tonPastille="document"
          titre={aFinir.length === 1 ? `${MOTS_ETAT.a_finir.un} : ${unSeul(aFinir[0])}` : `${aFinir.length} devis ${MOTS_ETAT.a_finir.un.toLowerCase()}`}
          titreSurDeuxLignes
          sousTitre={
            <>
              {prix > 0 && <span className="font-bold text-presse">{majuscule(prixACompleter(prix))}</span>}
              {prix > 0 && " · "}
              {detail(aFinir, noms)}
            </>
          }
          sousTitreEntier
          chiffre={aFinir.length}
          href={lien(aFinir)}
          fleche
        />
      )}
      {aRelancer.length > 0 && (
        <Ligne
          pastille={<Repeat />}
          titre={aRelancer.length === 1 ? `${MOTS_ETAT.a_relancer.un} : ${unSeul(aRelancer[0])}` : `${aRelancer.length} devis ${MOTS_ETAT.a_relancer.un.toLowerCase()}`}
          titreSurDeuxLignes
          sousTitre={detail(aRelancer, noms)}
          sousTitreEntier
          chiffre={aRelancer.length}
          href={lien(aRelancer)}
          fleche
        />
      )}
      {questions.length > 0 && (
        <Ligne
          pastille={<MessageCircleQuestion />}
          titre={questions.length === 1 ? `Une question de ${unSeul(questions[0])}` : `${questions.length} clients attendent une réponse`}
          titreSurDeuxLignes
          sousTitre={detail(questions, noms)}
          sousTitreEntier
          chiffre={questions.length}
          href={lien(questions, (l) => l.messageClient?.devisId ?? l.quoteId)}
          fleche
        />
      )}
      <Ligne pastille={<Layers2 />} titre="Tous vos devis" sousTitre={enCours > 0 ? `${enCours} en cours · signés, perdus` : "Signés, perdus"} chiffre={enCours > 0 ? enCours : undefined} href={LISTE} fleche />
    </Carte>
  );
}
