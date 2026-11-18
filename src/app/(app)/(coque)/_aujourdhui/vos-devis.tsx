import { FileText, Layers2, MailQuestion, MessageCircleQuestion, Repeat } from "lucide-react";
import { Carte } from "@/kit/carte";
import { Ligne } from "@/kit/ligne";
import { etatLigneDevis, lignesDeVosDevis, MOTS_ETAT } from "@/quotes/etat-devis";
import { lienDuDevis } from "@/quotes/lien-du-devis";
import type { DevisParEtat, LigneDevis } from "@/quotes/par-etat";

// « Vos devis » d'Aujourd'hui (lot 5, maquette écran 1) : seulement ce qui attend un geste, une ligne par sujet avec son nombre
// (à finir, est-il parti ?, à relancer, une question du client), puis « Tous vos devis » vers Chantiers › Devis. Tout vient de
// la même lecture que l'étape Devis (lireLesDevisParEtat : listes et nombres ensemble) : jamais deux nombres pour les mêmes
// devis. Rien à faire : une phrase courte. Lecture manquée : on le dit.

const LISTE = "/chantiers?etape=devis";

/** Un seul devis : son adresse ; plusieurs : la liste des devis. */
function lien(lignes: readonly LigneDevis[]) {
  return lignes.length === 1 ? lienDuDevis(lignes[0].id) : LISTE;
}

/** Qui : le client, sinon le lieu, sinon le chantier. */
function qui(l: LigneDevis) {
  return l.client ?? l.chantier ?? l.titre;
}

/**
 * Sous le titre : pour un seul devis, d'où il est puis ce qui le retient, dans l'ordre des lignes de Chantiers › Devis (lieu,
 * entreprise, état ; maquette écran 1) ; pour plusieurs, leurs clients.
 */
function detail(lignes: readonly LigneDevis[], jour: string, noms: (ids: string[]) => string) {
  if (lignes.length === 1) {
    const l = lignes[0];
    return [l.chantier && l.client ? l.chantier : null, noms([l.companyId]), etatLigneDevis(l, jour).texte].filter(Boolean).join(" · ");
  }
  const qui_ = [...new Set(lignes.map(qui))];
  return `${qui_.slice(0, 3).join(", ")}${qui_.length > 3 ? "…" : ""}`;
}

export function CarteVosDevis({ devis, jour, noms }: { devis: DevisParEtat | null; jour: string; noms: (ids: string[]) => string }) {
  // Une lecture qui a manqué se dit : jamais « aucun devis en cours » quand on ne sait pas.
  if (devis === null || (devis.erreur && devis.listes.a_finir.length + devis.listes.a_relancer.length + devis.listes.envoye.length === 0)) {
    return (
      <Carte titre="Vos devis">
        <p className="flex items-start gap-3 px-[18px] pb-3 text-courant text-encre-2">
          <FileText aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
          Vos devis n&apos;ont pas pu être lus. Rechargez la page dans un instant.
        </p>
      </Carte>
    );
  }
  const { nombres } = devis;
  // Une seule règle pour cette carte et la phrase du matin (lignesDeVosDevis) : un devis à question n'est que dans « Une
  // question de… », sauf « Est-il parti ? », qui presse et se dit toujours.
  const { enCours, questions, parti, aFinir, aRelancer, total } = lignesDeVosDevis(devis);
  if (enCours.length === 0) {
    return (
      <p className="flex items-start gap-3 px-2 text-courant text-encre-2">
        <FileText aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
        Aucun devis en cours : le « + » en haut en commence un, avec ou sans plans.
      </p>
    );
  }
  const ligne = (cle: string, Icone: typeof FileText, lignes: LigneDevis[], un: (l: LigneDevis) => string, plusieurs: string, document = false) =>
    lignes.length > 0 && (
      <Ligne
        key={cle}
        pastille={<Icone />}
        tonPastille={document ? "document" : "neutre"}
        titre={lignes.length === 1 ? un(lignes[0]) : plusieurs}
        titreSurDeuxLignes
        sousTitre={detail(lignes, jour, noms)}
        sousTitreEntier
        // Pas de nombre à droite (contrôle d'ensemble, D1) : seul, « 1 » ne dit rien ; à plusieurs, le titre le dit déjà
        // (« 3 devis à finir »).
        href={lien(lignes)}
        fleche
      />
    );
  return (
    <Carte titre="Vos devis" compteur={total || undefined} className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
      {devis.erreur && <p className="px-[18px] pb-2 text-second font-semibold text-presse">{devis.erreur}</p>}
      {ligne("a_finir", FileText, aFinir, (l) => `${MOTS_ETAT.a_finir.un} : ${qui(l)}`, `${aFinir.length} devis à finir`, true)}
      {ligne("parti", MailQuestion, parti, (l) => `Est-il parti ? ${qui(l)}`, `${parti.length} envois à confirmer`)}
      {ligne("a_relancer", Repeat, aRelancer, (l) => `${MOTS_ETAT.a_relancer.un} : ${qui(l)}`, `${aRelancer.length} devis à relancer`)}
      {ligne("questions", MessageCircleQuestion, questions, (l) => `Une question de ${qui(l)}`, `${questions.length} clients attendent une réponse`)}
      <Ligne
        pastille={<Layers2 />}
        titre="Tous vos devis"
        // Les nombres qui comptent seulement : « 1 en cours » plutôt que « 1 en cours · 0 signé · 0 perdu ».
        sousTitre={[
          `${enCours.length} en cours`,
          nombres.signe > 0 ? `${nombres.signe} ${nombres.signe > 1 ? "signés" : "signé"}` : null,
          nombres.perdu > 0 ? `${nombres.perdu} ${nombres.perdu > 1 ? "perdus" : "perdu"}` : null,
        ]
          .filter(Boolean)
          .join(", ")}
        href={LISTE}
        fleche
      />
    </Carte>
  );
}
