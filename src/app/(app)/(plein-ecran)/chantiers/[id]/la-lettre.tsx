import { Check, Mail, MapPin, Phone, Printer } from "lucide-react";
import Link from "next/link";
import { jourLong, jourMois, manquesEnClair } from "@/chantiers/aujourdhui";
import { todayZurich } from "@/lib/format";
import type { LigneChantier } from "@/chantiers/rail";
import { longDate } from "@/lib/format";
import { canalDeLaLettre, departDeLaLettre } from "@/offers/canal";
import { envoiEnSuspens } from "@/offers/texte-envoi";
import { Carte } from "@/kit/carte";
import { deNom } from "@/lettres/mots";
import { avecRetour } from "@/lettres/retour";
import type { Fiche } from "./lectures";
import { SaReponse } from "./sa-reponse";
import type { DebutVu } from "@/app/(app)/_outils/debut-travaux";
import { lienDuDevisVivant } from "./devis-vivant";
import { ecarteParLeTri } from "@/lettres/relance-ecartee";
import { ReecriteUneFois, ReecritureEnCours } from "./reecriture";

// « La lettre » sur la page d'un chantier gardé ou contacté (lot 4, captures 03, 04, 08, 09) : pour chaque entreprise, sa lettre
// qui s'écrit (elle apparaît d'elle-même : la barre du bas relit la page pendant la rédaction), puis sa lettre prête (à qui,
// comment elle part, « Lire la lettre »), puis, une fois partie, quand et à qui, la relance et sa date, et « Sa réponse ? » en
// deux appuis (le suivi existant : updateOutcome). Une offre d'appel d'offres a sa propre page (« L'offre » : dépôt, résultat
// gagnée ou perdue, relances) ; ici, seules les lettres de prise de contact.

type Brouillon = Fiche["brouillons"][number];

const ICONE_CANAL = { email: Mail, courrier: MapPin, telephone: Phone } as const;

export function LaLettre({
  ligne,
  fiche,
  noms,
  redigees,
  lienLettre,
  jour,
  reecritures = new Set(),
  reecrites = new Map(),
  debuts = new Map(),
}: {
  /** Les lettres signées : leur début des travaux (lireDebutDeLEnvoi), par id de lettre. */
  debuts?: ReadonlyMap<string, DebutVu>;
  ligne: LigneChantier;
  fiche: Fiche;
  noms: Map<string, string>;
  redigees: ReadonlySet<string>;
  lienLettre: (companyId: string) => string;
  jour: string;
  /** Les entreprises dont la lettre se réécrit au « Garder » (tâche en cours). */
  reecritures?: ReadonlySet<string>;
  /** Les lettres réécrites (id → moment, et le texte du développeur). */
  reecrites?: ReadonlyMap<string, { le: string; texte: string }>;
}) {
  const brouillon = new Map(fiche.brouillons.filter((d) => d.kind === "prise_de_contact" && d.status !== "ignore" && !d.group_member).map((d) => [d.company_id, d]));
  // Les entreprises gardées d'abord (ordre de la ligne), puis celles qui ont une lettre sans être sur la ligne.
  const ids = [...new Set([...ligne.entreprises, ...brouillon.keys()])].filter((c) => brouillon.has(c) || redigees.has(c));
  if (ids.length === 0) return null;
  return (
    <>
      {ids.map((cid) => (
        <UneLettre
          key={cid}
          nom={noms.get(cid) ?? "l'entreprise"}
          d={brouillon.get(cid) ?? null}
          redigee={redigees.has(cid)}
          reecriture={reecritures.has(cid)}
          reecrite={brouillon.get(cid) ? (reecrites.get(brouillon.get(cid)!.id) ?? null) : null}
          href={lienLettre(cid)}
          ligne={ligne}
          jour={jour}
          // Lot 8 : l'entreprise a un devis encore vivant sur ce chantier : le gain se note sur ce devis, pas sur la lettre (un
          // devis perdu ou abandonné ne compte pas : « C'est signé » se propose).
          devisHref={lienDuDevisVivant(fiche.devis, cid)}
          // Écarté pour l'entreprise (la même règle que la base) : plus de date de relance à prévoir.
          ecarte={ecarteParLeTri(
            ligne.decisions.map((x) => ({ project_id: ligne.projectId ?? "", company_id: x.entreprise, decision: x.decision, cochees: x.cochees })),
            cid,
          )}
          debut={brouillon.get(cid) ? (debuts.get(brouillon.get(cid)!.id) ?? null) : null}
        />
      ))}
    </>
  );
}

function UneLettre({
  nom,
  d,
  redigee,
  reecriture,
  reecrite,
  href,
  ligne,
  jour,
  devisHref,
  ecarte,
  debut,
}: {
  devisHref: string | null;
  debut: DebutVu | null;
  ecarte: boolean;
  nom: string;
  d: Brouillon | null;
  redigee: boolean;
  reecriture: boolean;
  reecrite: { le: string; texte: string } | null;
  href: string;
  ligne: LigneChantier;
  jour: string;
}) {
  // La lettre s'écrit : trois points, et la promesse qu'elle viendra d'elle-même.
  if (!d || d.status === "preparation") {
    if (!redigee && !d) return null;
    return (
      <Carte titre={`La lettre ${deNom(nom)}`} id="la-lettre" className="scroll-mt-20">
        <div className="px-[18px] pb-3.5">
          <p className="flex items-center gap-2 text-courant font-semibold" aria-live="polite">
            <span aria-hidden className="flex gap-1">
              {[0, 1, 2].map((i) => (
                <span key={i} className="size-2 animate-pulse rounded-full bg-action motion-reduce:animate-none" style={{ animationDelay: `${i * 200}ms` }} />
              ))}
            </span>
            {/* Le même mot que l'en-tête et le bouton du bas (« La lettre se rédige… »). */}
            Elle se rédige…
          </p>
          <p className="mt-1.5 text-second text-encre-2">Elle apparaîtra ici d&apos;elle-même. Vous pouvez quitter la page : elle vous attendra.</p>
        </div>
      </Carte>
    );
  }
  const canal = canalDeLaLettre(d);
  const Icone = canal ? ICONE_CANAL[canal] : Mail;
  const depart = departDeLaLettre(d);
  const partie = (d.status === "envoye" || d.sent_at !== null) && !envoiEnSuspens(d);
  if (partie) {
    const poste = d.sent_via === "courrier" || canal === "courrier";
    const quand = d.sent_at ? longDate(d.sent_at) : null;
    // Un appel n'est pas une lettre (G6) : « L'appel du 16 novembre : il a répondu », « Rappeler le … », sans « Voir la lettre
    // envoyée » (rien n'a été envoyé).
    if (d.sent_via === "telephone") {
      const jourAppel = quand?.replace(/ \d{4}$/, "") ?? null;
      const attente = !d.outcome || d.outcome === "en_attente";
      return (
        <Carte titre={`L'appel pour ${nom}`} id="la-lettre" className="scroll-mt-20">
          {attente && (
            <div className="flex items-start gap-3.5 px-[18px] pb-2.5">
              <Phone aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
              <div className="min-w-0 text-courant [overflow-wrap:anywhere]">
                <p className="font-semibold">{`L'appel${jourAppel ? ` du ${jourAppel}` : ""} : pas encore de réponse`}</p>
                {depart && <p className="text-second text-encre-2">{depart.replace(/^Par téléphone : /, "Au ")}</p>}
              </div>
            </div>
          )}
          <SaReponse draftId={d.id} nom={nom} jour={jour} relance={d.next_action_on} outcome={d.outcome} note={d.outcome_note} montant={d.outcome_amount} appel={jourAppel} devisHref={devisHref} ecarte={ecarte} debut={debut} />
        </Carte>
      );
    }
    return (
      <Carte titre={`La lettre ${deNom(nom)}`} id="la-lettre" className="scroll-mt-20">
        <div className="flex items-start gap-3.5 px-[18px] pb-2.5">
          <Check aria-hidden className="mt-0.5 size-5 shrink-0 stroke-[2.6] text-action-texte" />
          <div className="min-w-0 text-courant [overflow-wrap:anywhere]">
            <p className="font-semibold">{`${poste ? "Postée" : "Envoyée"}${quand ? ` le ${quand}` : ""}`}</p>
            {depart && <p className="text-second text-encre-2">{depart.replace(/^Par /, "par ")}</p>}
          </div>
        </div>
        <SaReponse
          draftId={d.id}
          nom={nom}
          jour={jour}
          relance={d.next_action_on}
          outcome={d.outcome}
          note={d.outcome_note}
          montant={d.outcome_amount}
          devisHref={devisHref}
          ecarte={ecarte}
          debut={debut}
        />
        <Link href={href} className="flex min-h-12 items-center px-[18px] text-courant font-bold text-action-texte hover:underline">
          {poste ? "Voir la lettre postée" : "Voir la lettre envoyée"}
        </Link>
      </Carte>
    );
  }
  // Prête à relire, ou au courrier ; un appel (étape 9, N3) : « Appel à préparer », ou l'appel manqué et la date du rappel.
  const auCourrier = canal === "courrier" && d.status === "pret";
  const appel = canal === "telephone";
  const pasJoint = appel && d.outcome === "pas_joint";
  // Pendant la réécriture au « Garder » (N4), ce qui manque à l'ancienne lettre ne se dit pas : elle va être remplacée.
  const manque = !reecriture && !appel && ligne.lettre?.id === d.id ? manquesEnClair(ligne.lettre.manques) : null;
  const etatAppel = pasJoint
    ? [`Appel${d.outcome_updated_at ? ` du ${jourMois(todayZurich(new Date(d.outcome_updated_at)))}` : ""} : pas joint.`, d.next_action_on ? `À rappeler le ${jourLong(d.next_action_on)}.` : "À rappeler."].join(" ")
    : "Appel à préparer";
  return (
    <Carte titre={appel ? `L'appel pour ${nom}` : `La lettre ${deNom(nom)}`} id="la-lettre" className="scroll-mt-20">
      {/* Réécrite au « Garder » avec la nouvelle mise en forme : pendant, puis une fois après (décision du 16.11.2026). */}
      {reecriture && <ReecritureEnCours className="px-[18px] pb-1 text-second font-semibold text-encre-2" />}
      {!reecriture && reecrite && <ReecriteUneFois draftId={d.id} le={reecrite.le} texte={reecrite.texte} className="px-[18px] pb-1 text-second text-encre-2" />}
      <div className="flex items-start gap-3.5 px-[18px] py-2">
        <Icone aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
        <div className="min-w-0 text-courant [overflow-wrap:anywhere]">
          <p className="font-semibold">{depart ?? "Destinataire à trouver"}</p>
          <p className={manque || pasJoint ? "text-second font-semibold text-presse" : "text-second text-encre-2"}>
            {appel ? etatAppel : auCourrier ? "Dans les lettres à imprimer" : reecriture ? "Se réécrit : à relire ensuite" : manque ? `${manque}.` : "Prête à relire"}
          </p>
        </div>
      </div>
      {auCourrier ? (
        <Link href={ligne.projectId ? avecRetour("/lettres-a-imprimer", `/chantiers/${ligne.projectId}`) : "/lettres-a-imprimer"} className="flex min-h-12 items-center gap-2 px-[18px] text-courant font-bold text-action-texte hover:underline">
          <Printer aria-hidden className="size-5" />
          Voir les lettres à imprimer
        </Link>
      ) : (
        <Link href={href} className="flex min-h-12 items-center px-[18px] text-courant font-bold text-action-texte hover:underline">
          {appel ? (pasJoint ? "Préparer le rappel" : "Préparer l'appel") : "Lire la lettre"}
        </Link>
      )}
    </Carte>
  );
}
