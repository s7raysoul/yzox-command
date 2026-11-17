"use client";

import { CalendarClock, CalendarDays, FileText, Handshake, MessageCircle, Phone, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { adresseNouveauDevis } from "@/quotes/etat-devis";
import { useState, useTransition } from "react";
import { addDays } from "@/documents/status";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { updateOutcome } from "@/app/(app)/_lettres/suivi-actions";
import { deNom } from "@/lettres/mots";
import { Champ } from "@/kit/champ";
import { formatAmount } from "@/estimates/numbers";
import { phraseSigne } from "@/offers/signe";
import { DebutDesTravauxBloc, type DebutVu } from "@/app/(app)/_outils/debut-travaux";
import { annulerSigne, noterSigne } from "@/app/(app)/_lettres/signe-actions";
import { messageSigne, PLUS_DE_RELANCE_ECARTE } from "./signe-message";

// « Sa réponse ? » et la relance d'une lettre partie (lot 4, captures 08, 09, 09b) : la réponse se note en deux appuis (le
// choix, puis « Noter »), avec le suivi existant (updateOutcome : résultat, note, prochaine action) ; la date de relance se
// change d'un appui. Rien ne part chez un tiers : c'est le suivi de l'équipe.
// Étape 4 : une visite notée se dit « Visite mercredi 18 novembre » (G5) ; un appel se dit comme un appel (« L'appel du
// 16 novembre : il a répondu », « Rappeler le jeudi 19 novembre » : G6), jamais comme une lettre envoyée.

type Choix = { code: "reponse" | "visite" | "perdu"; titre: string; icone: typeof MessageCircle; note?: string; devis?: boolean };

const CHOIX: readonly Choix[] = [
  { code: "reponse", titre: "Il a répondu", icone: MessageCircle },
  { code: "visite", titre: "Une visite", icone: CalendarDays },
  { code: "reponse", titre: "Demande de devis", icone: FileText, note: "Demande de devis", devis: true },
  { code: "perdu", titre: "Pas intéressé", icone: X },
];

/** Sans date de relance, mais une relance proposée juste en dessous : jamais « Pas de relance prévue » au-dessus d'elle. */
export const RELANCE_PRETE = "Une relance est prête, juste en dessous";
/** La relance est partie mais son envoi n'est pas confirmé (« Envoi en cours… », « est-elle partie ? ») : elle n'est plus « prête ». */
export const RELANCE_EN_ROUTE = "Une relance est en route, juste en dessous";

const LIBELLES: Record<string, string> = { reponse: "Il a répondu", visite: "Une visite", devis: "Devis envoyé", gagne: "Gagné", perdu: "Pas intéressé", pas_joint: "Personne n'a répondu" };

/** « jeu. 19 nov. » pour un jour AAAA-MM-JJ. */
function jourCourt(jour: string) {
  return new Intl.DateTimeFormat("fr-CH", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${jour}T00:00:00Z`));
}

/** « vendredi 20 novembre ». */
function jourLong(jour: string) {
  return new Intl.DateTimeFormat("fr-CH", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${jour}T00:00:00Z`)).replace(/ 1 /, " 1er ");
}

export function SaReponse({
  draftId,
  nom,
  jour,
  relance,
  outcome,
  note,
  montant,
  appel,
  devisHref = null,
  ecarte = false,
  debut = null,
  relanceDessous = null,
}: {
  /**
   * Une relance juste en dessous, sur l'écran de la lettre : « prete », proposée et pas encore partie ; « en_route », partie
   * sans envoi confirmé (« Envoi en cours… », « est-elle partie ? »). Sans date, la ligne le dit au lieu de « Pas de relance
   * prévue », et ne propose pas d'en prévoir une autre (petites gênes, 3).
   */
  relanceDessous?: "prete" | "en_route" | null;
  /** Signée : le début des travaux de la lettre (lireDebutDeLEnvoi), posé sous « Signé, CHF … HT » ; null : pas de carte. */
  debut?: DebutVu | null;
  /** Le chantier est écarté pour l'entreprise (ecarteParLeTri) : plus de date de relance à prévoir. */
  ecarte?: boolean;
  /** Un appel (lettre par téléphone) : la date de l'appel en clair (« 16 novembre »), ou null si elle manque. */
  appel?: string | null;
  /** L'entreprise a un devis sur ce chantier (aUnDevisSurCeChantier) : son adresse ; « C'est signé » se note alors sur le devis. */
  devisHref?: string | null;
  draftId: string;
  nom: string;
  jour: string;
  relance: string | null;
  outcome: string | null;
  note: string | null;
  montant: number | null;
}) {
  const router = useRouter();
  const montrer = useMessage();
  // Le chantier de la page (/chantiers/<id>) : le nouveau devis lui sera relié.
  const projetId = useParams<{ id: string }>().id;
  const [choix, setChoix] = useState<Choix | null>(null);
  const [dateRelance, setDateRelance] = useState<string | null>(null);
  const [date, setDate] = useState<string>("");
  const [texte, setTexte] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Lot 8 : « C'est signé » (le montant, facultatif), puis « Corriger le montant ».
  const [signe, setSigne] = useState(false);
  const [montantSaisi, setMontantSaisi] = useState("");
  const signee = outcome === "gagne";
  const repondu = outcome !== null && outcome !== "en_attente";
  const jours = [1, 2, 3, 7].map((n) => addDays(jour, n));
  const parAppel = appel !== undefined;
  const choix_ = parAppel ? CHOIX.map((c) => (c.titre === "Il a répondu" ? { ...c, titre: "Il a répondu, à suivre" } : c)) : CHOIX;
  const libelle = (LIBELLES[outcome ?? ""] ?? outcome ?? "").toLowerCase();
  const visite = outcome === "visite";
  const IconeReponse = signee ? Handshake : visite ? CalendarDays : parAppel ? Phone : MessageCircle;
  const titreReponse = signee
    ? phraseSigne(montant)
    : visite
    ? relance
      ? `Visite ${jourLong(relance)}`
      : "Visite, date à fixer"
    : parAppel
      ? `L'appel${appel ? ` du ${appel}` : ""} : ${libelle}`
      : `Sa réponse : ${libelle}`;

  function enregistrer(champs: { outcome: string; next_action_on: string | null; outcome_note: string | null }, apres: string, voir?: string) {
    const form = new FormData();
    form.set("outcome", champs.outcome);
    form.set("next_action_on", champs.next_action_on ?? "");
    form.set("outcome_note", champs.outcome_note ?? "");
    form.set("outcome_amount", montant !== null ? String(montant) : "");
    setErreur(null);
    startTransition(async () => {
      let r;
      try {
        r = await updateOutcome(draftId, null, form);
      } catch {
        r = { error: "Pas de réseau : rien n'a été noté. Réessayez." };
      }
      if (r?.error) {
        setErreur(r.error);
        return;
      }
      setChoix(null);
      setDateRelance(null);
      montrer(apres, voir ? { voir } : undefined);
      router.refresh();
    });
  }

  function noterChoix() {
    if (!choix) return;
    const n = texte.trim() || choix.note || null;
    if (choix.code === "visite") {
      enregistrer({ outcome: "visite", next_action_on: date || null, outcome_note: n }, date ? `Visite notée pour le ${jourLong(date)}.` : "Visite notée.");
    } else if (choix.devis) {
      enregistrer({ outcome: "reponse", next_action_on: null, outcome_note: n }, "Demande de devis notée : faites le devis depuis « Voir ».", adresseNouveauDevis({ projet: projetId }));
    } else {
      enregistrer({ outcome: choix.code, next_action_on: null, outcome_note: n }, choix.code === "perdu" ? `Noté : pas intéressé. ${parAppel ? "Le rappel est retiré." : "La relance est retirée."}` : `Réponse notée. ${parAppel ? "Le rappel est retiré." : "La relance est retirée."}`);
    }
  }

  function ouvrirSigne() {
    setMontantSaisi(montant != null ? formatAmount(Number(montant)).replace(/\.00$/, "") : "");
    setErreur(null);
    setSigne(true);
  }

  function noterLaSignature() {
    setErreur(null);
    startTransition(async () => {
      let r: Awaited<ReturnType<typeof noterSigne>>;
      try {
        r = await noterSigne(draftId, montantSaisi);
      } catch {
        r = { error: "Pas de réseau : rien n'a été noté. Réessayez." };
      }
      if (r.error) {
        setErreur(r.error);
        return;
      }
      setSigne(false);
      const avant = r.avant;
      montrer(
        // La relance proposée, retirée par la base avec la signature, est dite au moment du geste.
        messageSigne(r.message, avant),
        avant
          ? {
              annuler: async () => {
                const a = await annulerSigne(draftId, avant);
                router.refresh();
                if (a.error) return { error: a.error };
                // La phrase du serveur, telle quelle (par exemple : une deuxième lettre annulée avec la signature ne revient pas).
                if (a.message) montrer(a.message, { duree: 8000 });
                return undefined;
              },
            }
          : undefined,
      );
      router.refresh();
    });
  }

  function ouvrir(c: Choix) {
    setChoix(c);
    setDate("");
    setTexte("");
    setErreur(null);
  }

  return (
    <>
      {repondu ? (
        <>
        <div className="flex items-start gap-3.5 border-t border-filet px-[18px] py-2.5">
          <IconeReponse aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
          <div className="min-w-0 flex-1 text-courant">
            <p className="font-semibold">{titreReponse}</p>
            {note && note.toLowerCase() !== libelle && <p className="text-second text-encre-2">{note}</p>}
            {/* Signée : deux gestes, sous la phrase (vu au navigateur à 390 : à droite, ils écrasaient « Signé, CHF … HT »). */}
            {signee && (
              <div className="-mb-1 flex flex-wrap gap-x-5">
                <button type="button" onClick={ouvrirSigne} className="inline-flex min-h-12 items-center text-[15px] font-bold text-action-texte hover:underline">
                  Corriger le montant
                </button>
                <button type="button" onClick={() => ouvrir(choix_[0])} className="inline-flex min-h-12 items-center text-[15px] font-bold text-action-texte hover:underline">
                  Changer
                </button>
              </div>
            )}
          </div>
          {!signee && (
            <button type="button" onClick={() => ouvrir(choix_[0])} className="inline-flex min-h-12 shrink-0 items-center text-[15px] font-bold text-action-texte hover:underline">
              Changer
            </button>
          )}
        </div>
        {/* Signée sans devis : le début des travaux se pose ici (l'ancienne page « Chantier signé » le faisait seule). */}
        {signee && debut && <DebutDesTravauxBloc kind="envoi" id={draftId} vu={debut} titre />}
        {/* Il a répondu, une visite : les travaux peuvent ensuite lui être confiés, sans devis. */}
        {!signee && outcome !== "perdu" && (
          <div className="px-[18px] pb-3">
            <BoutonSigne onClick={ouvrirSigne} devisHref={devisHref} />
          </div>
        )}
        </>
      ) : (
        <>
          {/* Centré : « Changer » (48 px de haut) sur la ligne de la date, pas en dessous (vu au navigateur, étape 15, à 1440). */}
          {ecarte ? (
            // Écarté pour l'entreprise (finitions du lot 8, vu au navigateur) : la base refuse toute relance ; l'écran ne propose
            // plus d'en prévoir une (une date ici ne ferait jamais paraître la lettre dans « À relancer »).
            <div className="flex items-center gap-3.5 border-t border-filet px-[18px] py-2.5">
              <CalendarClock aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
              <p className="min-w-0 flex-1 text-courant font-semibold">{PLUS_DE_RELANCE_ECARTE}</p>
            </div>
          ) : (
          <div className="flex items-center gap-3.5 border-t border-filet px-[18px] py-2.5">
            <CalendarClock aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
            <div className="min-w-0 flex-1 text-courant">
              {/* Une date passée se dit comme un retard (vu au navigateur, étape 14 : « Relancer le dimanche 15 novembre » le 17). */}
              <p className={cn("font-semibold", relance && relance < jour && "text-presse")}>
                {relance
                  ? relance < jour
                    ? `${parAppel ? "À rappeler" : "À relancer"} depuis le ${jourLong(relance)}`
                    : `${parAppel ? "Rappeler" : "Relancer"} le ${jourLong(relance)}`
                  : relanceDessous
                    ? relanceDessous === "en_route"
                      ? RELANCE_EN_ROUTE
                      : RELANCE_PRETE
                    : parAppel
                      ? "Pas de rappel prévu"
                      : "Pas de relance prévue"}
              </p>
              {/* La trace d'un appel de relance sans réponse (« Pas joignable le 17 nov. »), vu au navigateur : elle était cachée. */}
              {note && <p className="text-second text-encre-2">{note}</p>}
            </div>
            {(relance || !relanceDessous) && (
              <button
                type="button"
                onClick={() => {
                  setDateRelance(relance ?? jours[2]);
                  setErreur(null);
                }}
                className="inline-flex min-h-12 shrink-0 items-center text-[15px] font-bold text-action-texte hover:underline"
              >
                {relance ? "Changer" : "Prévoir"}
              </button>
            )}
          </div>
          )}
          <div id="sa-reponse" className="scroll-mt-20 border-t border-filet px-[18px] pt-2.5 pb-3">
            <p className="text-courant font-bold">Sa réponse ?</p>
            <p className="text-second text-encre-2">Un appui, puis « Noter ».</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {choix_.map((c) => (
                <button
                  key={c.titre}
                  type="button"
                  onClick={() => ouvrir(c)}
                  className="flex min-h-12 items-center justify-center gap-2 rounded-full px-3 py-1.5 text-center text-[15px] leading-tight font-bold text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2"
                >
                  <c.icone aria-hidden className="size-[18px] shrink-0" />
                  {c.titre}
                </button>
              ))}
            </div>
            {/* Lot 8 : les travaux lui sont confiés sans devis dans l'application. */}
            <BoutonSigne onClick={ouvrirSigne} devisHref={devisHref} className="mt-2" />
          </div>
        </>
      )}

      <Panneau ouvert={signe} onFermer={() => setSigne(false)} verrouille={pending} titre={signee ? "Corriger le montant" : "C'est signé ?"} intro={signee ? "La lettre reste signée : seul le montant change." : `Les travaux confiés à ${nom}, sans devis dans l'application. Le chantier passe à « Signé » pour ${nom}.`}>
        {signe && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              noterLaSignature();
            }}
            className="flex flex-col gap-3"
          >
            <Champ
              label="Montant (CHF, hors taxes, facultatif)"
              name="montant"
              inputMode="decimal"
              autoComplete="off"
              placeholder="24'500"
              value={montantSaisi}
              onChange={(e) => setMontantSaisi(e.target.value)}
              aide="Il compte dans les statistiques. Vous pourrez le corriger."
              data-autofocus
            />
            {erreur && (
              <p role="alert" className="text-second font-semibold text-erreur">
                {erreur}
              </p>
            )}
            <Bouton type="submit" large icone={Handshake} enCours={pending}>
              {signee ? "Enregistrer le montant" : "Oui, c'est signé"}
            </Bouton>
            <Bouton large variante="secondaire" disabled={pending} onClick={() => setSigne(false)}>
              {signee ? "Ne rien changer" : "Pas encore"}
            </Bouton>
          </form>
        )}
      </Panneau>

      <Panneau
        ouvert={choix !== null}
        onFermer={() => setChoix(null)}
        verrouille={pending}
        titre={choix?.code === "visite" ? "Une visite : quand ?" : (choix?.titre ?? "Sa réponse")}
        intro={`Pour ${nom}.`}
      >
        {choix && (
          <div className="flex flex-col gap-3">
            {repondu && (
              <div className="grid grid-cols-2 gap-2">
                {choix_.map((c) => (
                  <button
                    key={c.titre}
                    type="button"
                    aria-pressed={c.titre === choix.titre}
                    onClick={() => setChoix(c)}
                    className={cn("min-h-12 rounded-full px-3 text-[15px] font-bold", c.titre === choix.titre ? "bg-encre text-fond" : "shadow-[inset_0_0_0_1.5px_var(--filet-fort)]")}
                  >
                    {c.titre}
                  </button>
                ))}
              </div>
            )}
            {choix.code === "visite" && (
              <div className="flex flex-wrap gap-2">
                <button type="button" aria-pressed={date === ""} onClick={() => setDate("")} className={cn("min-h-12 rounded-full px-4 text-[16px] font-semibold", date === "" ? "bg-encre text-fond" : "shadow-[inset_0_0_0_1.5px_var(--filet-fort)]")}>
                  Pas encore de date
                </button>
                {jours.map((j) => (
                  <button key={j} type="button" aria-pressed={date === j} onClick={() => setDate(j)} className={cn("min-h-12 rounded-full px-4 text-[16px] font-semibold", date === j ? "bg-encre text-fond" : "shadow-[inset_0_0_0_1.5px_var(--filet-fort)]")}>
                    {jourCourt(j)}
                  </button>
                ))}
                <label className="flex min-h-12 items-center gap-2 rounded-full px-4 text-[16px] font-semibold shadow-[inset_0_0_0_1.5px_var(--filet-fort)]">
                  <span>Autre date</span>
                  <input type="date" min={addDays(jour, 0)} value={jours.includes(date) ? "" : date} onChange={(e) => setDate(e.target.value)} className="bg-transparent text-[16px]" aria-label="Autre date de visite" />
                </label>
              </div>
            )}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="note-reponse" className="px-1 text-second font-semibold text-encre-2">
                Ce qu&apos;il a dit (facultatif)
              </label>
              <textarea id="note-reponse" rows={2} value={texte} onChange={(e) => setTexte(e.target.value)} placeholder={choix.note ?? ""} className="rounded-[14px] border-[1.5px] border-filet-fort bg-carte px-3.5 py-2.5 text-[17px] text-encre placeholder:text-encre-3 focus:border-action focus:outline-none" />
            </div>
            {erreur && (
              <p role="alert" className="text-second font-semibold text-erreur">
                {erreur}
              </p>
            )}
            <Bouton large onClick={noterChoix} enCours={pending}>
              {choix.code === "visite" ? "Noter la visite" : "Noter"}
            </Bouton>
          </div>
        )}
      </Panneau>

      <Panneau
        ouvert={dateRelance !== null}
        onFermer={() => setDateRelance(null)}
        verrouille={pending}
        titre={parAppel ? "Rappeler quand ?" : "Relancer quand ?"}
        intro={parAppel ? `L'appel pour ${nom}. Le jour venu, le rappel apparaît dans Aujourd'hui.` : `La lettre ${deNom(nom)}. Le jour venu, la relance apparaît dans Aujourd'hui.`}
      >
        {dateRelance !== null && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              {jours.map((j) => (
                <button key={j} type="button" aria-pressed={dateRelance === j} onClick={() => setDateRelance(j)} className={cn("min-h-12 rounded-full px-4 text-[16px] font-semibold", dateRelance === j ? "bg-encre text-fond" : "shadow-[inset_0_0_0_1.5px_var(--filet-fort)]")}>
                  {jourCourt(j)}
                </button>
              ))}
              <label className="flex min-h-12 items-center gap-2 rounded-full px-4 text-[16px] font-semibold shadow-[inset_0_0_0_1.5px_var(--filet-fort)]">
                <span>Autre date</span>
                <input type="date" min={addDays(jour, 1)} value={jours.includes(dateRelance) ? "" : dateRelance} onChange={(e) => e.target.value && setDateRelance(e.target.value)} className="bg-transparent text-[16px]" aria-label="Autre date de relance" />
              </label>
            </div>
            {erreur && (
              <p role="alert" className="text-second font-semibold text-erreur">
                {erreur}
              </p>
            )}
            <Bouton large onClick={() => enregistrer({ outcome: outcome ?? "en_attente", next_action_on: dateRelance, outcome_note: note }, `${parAppel ? "Rappel prévu" : "Relance prévue"} le ${jourLong(dateRelance)}.`)} enCours={pending}>
              {`${parAppel ? "Rappeler" : "Relancer"} le ${jourCourt(dateRelance)}`}
            </Bouton>
          </div>
        )}
      </Panneau>
    </>
  );
}

/** « C'est signé » : les travaux confiés sans devis dans l'application (lot 8). */
function BoutonSigne({ onClick, devisHref, className }: { onClick: () => void; devisHref: string | null; className?: string }) {
  // Un devis existe pour l'entreprise sur ce chantier : le gain se note sur le devis (compté une fois) ; le serveur le refuse aussi.
  if (devisHref)
    return (
      <p data-signe-sur-le-devis className={cn("text-second text-encre-2", className)}>
        Un devis existe pour ce chantier : c&apos;est sur le devis qu&apos;on note « Signé ».{" "}
        <Link href={devisHref} className="inline-flex min-h-12 items-center font-bold text-action-texte underline underline-offset-4">
          Ouvrir le devis
        </Link>
      </p>
    );
  return (
    <button
      type="button"
      onClick={onClick}
      data-cest-signe
      className={cn("flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-3 py-1.5 text-center text-[15px] leading-tight font-bold text-action-texte shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2", className)}
    >
      <Handshake aria-hidden className="size-[18px] shrink-0" />
      C&apos;est signé
    </button>
  );
}
