"use client";

import { Building2, CalendarDays, ChevronRight, FileUp, LocateFixed, Mail, Route } from "lucide-react";
import { useRouter } from "next/navigation";
import { effacerWorksStart, remettreWorksStart, setWorksStart } from "@/today/actions";
import { useRef, useState, useTransition } from "react";
import { noterLeSuivi, noterSigneSurPapier, retirerLesPlansRates } from "@/app/(app)/_devis/actions";
import { joindreDesPlans } from "@/app/(app)/(coque)/jobs-actions";
import { locateQuoteSite, setShowSite } from "@/app/(app)/(coque)/entreprises/[id]/devis/actions";
import { SiteThumb } from "@/components/ui/site-thumb";
import { formatAmount } from "@/estimates/numbers";
import { auReseau } from "@/lib/au-reseau";
import { createClient } from "@/lib/supabase/client";
import { longDate, todayZurich } from "@/lib/format";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { Champ, ZoneTexte } from "@/kit/champ";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { Repli } from "@/kit/repli";
import { MAX_PLANS } from "@/quotes/limits";
import { ajouterDesPlans, cheminDuPlan, dossierDuDepot, estRefusDesTravaux, refusDuDepot, typeDuPlan } from "../nouveau/plans";
import { AnnonceDuDepot, DepotDesPlans, SansPrix } from "../nouveau/plans-vue";
import { lienDuDevis } from "@/quotes/lien-du-devis";
import { origineDuMontant } from "./cle";
import type { Executer } from "./pour-ce-devis";
import type { DevisServeur } from "./types";

// Ce qui revient de l'ancienne page d'un devis (lot 5, relecture : fonctions perdues) : signé sur le papier, la note interne
// et le montant final, le lieu des travaux (vue aérienne du client), les devis des autres entreprises, joindre des plans.

/** « Il l'a déjà signé sur le papier » : le jour (pas dans le futur), le montant final HT s'il diffère ; il passe en « Signés ». */
export function PanneauSignePapier({ ouvert, onFermer, devis, totalHT, apres }: { ouvert: boolean; onFermer: () => void; devis: DevisServeur; totalHT: number; apres: (message: string) => void }) {
  const aujourdhui = todayZurich();
  const [date, setDate] = useState(aujourdhui);
  const [montant, setMontant] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  return (
    <Panneau
      ouvert={ouvert}
      onFermer={onFermer}
      verrouille={enCours}
      titre="Il l'a déjà signé sur le papier"
      intro="Le devis passe en « Signés » et ne se modifie plus. Rien n'est envoyé au client."
      pied={
        <div className="flex flex-col gap-2">
          {erreur && (
            <p role="alert" className="text-second font-semibold text-erreur">
              {erreur}
            </p>
          )}
          <Bouton
            large
            enCours={enCours}
            onClick={() =>
              demarrer(async () => {
                setErreur(null);
                const r = await auReseau(() => noterSigneSurPapier(devis.id, { date, montant: montant.trim() || null }));
                if (r.error) return setErreur(r.error);
                onFermer();
                apres(r.message ?? "Noté : le devis est signé sur papier.");
              })
            }
          >
            C&apos;est signé
          </Bouton>
        </div>
      }
    >
      <div className="flex flex-col gap-3.5">
        <Champ label="Signé le" type="date" value={date} min={devis.creeLe} max={aujourdhui} onChange={(e) => setDate(e.target.value)} aide="Pas dans le futur, ni avant la création du devis." />
        <Champ
          label="Montant final hors TVA (s'il a changé)"
          inputMode="decimal"
          value={montant}
          onChange={(e) => setMontant(e.target.value)}
          placeholder={`CHF ${formatAmount(totalHT)}`}
          aide="Vide : le total du devis, hors TVA."
        />
      </div>
    </Panneau>
  );
}

/** La note interne et le montant final : jamais chez le client ; enregistrés en quittant le champ (comme le reste de la page). */
export function RepliSuivi({ devis }: { devis: DevisServeur }) {
  const router = useRouter();
  const [note, setNote] = useState(devis.outcomeNote ?? "");
  const [montant, setMontant] = useState(devis.outcomeAmount != null ? formatAmount(devis.outcomeAmount) : "");
  const vu = useRef({ note: devis.outcomeNote ?? "", montant: devis.outcomeAmount != null ? formatAmount(devis.outcomeAmount) : "" });
  const [etat, setEtat] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const enregistrer = (patch: { note?: string; montantFinal?: string }) =>
    demarrer(async () => {
      const r = await auReseau(() => noterLeSuivi(devis.id, patch));
      if (r.error) return setEtat(r.error);
      if (patch.note !== undefined) vu.current.note = patch.note;
      if (patch.montantFinal !== undefined) vu.current.montant = patch.montantFinal;
      setEtat("Enregistré");
      router.refresh();
    });
  return (
    <Repli
      titre="Notes internes"
      // Refermé, il dit seulement s'il y a une note : le montant final est déjà en tête du devis signé.
      apercu={devis.outcomeNote ? "1 note" : undefined}
    >
      <div className="flex flex-col gap-3 px-[18px] pb-3">
        <p className="text-second text-encre-2">Pour vous seulement : le client ne les voit jamais.</p>
        <ZoneTexte label="Note" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} onBlur={() => note.trim() !== vu.current.note.trim() && enregistrer({ note })} />
        <Champ
          label="Montant final hors TVA"
          inputMode="decimal"
          value={montant}
          onChange={(e) => setMontant(e.target.value)}
          onBlur={() => montant.trim() !== vu.current.montant.trim() && enregistrer({ montantFinal: montant })}
          aide={[origineDuMontant(devis.origineMontant, devis.montantSaisiLe), "Ce qui a vraiment été facturé, pour les statistiques. Vide : le total du devis."].filter(Boolean).join(" ")}
        />
        {(enCours || etat) && (
          <p role="status" className={etat && etat !== "Enregistré" ? "text-second font-semibold text-erreur" : "text-second text-encre-2"}>
            {enCours ? "Enregistrement…" : etat}
          </p>
        )}
      </div>
    </Repli>
  );
}

/** L'itinéraire jusqu'au point du lieu des travaux (Google Maps), le même lien que l'ancienne page « Chantier signé ». */
export function itineraire(lat: number, lon: number) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lon.toFixed(6)}`;
}

/** Le lieu des travaux : la vue aérienne que verra le client ; l'adresse du client à localiser, montrée ou non. */
export function LieuDesTravaux({ devis, verrouille }: { devis: DevisServeur; verrouille: boolean }) {
  const router = useRouter();
  const montrer = useMessage();
  const [enCours, demarrer] = useTransition();
  const lieu = devis.lieu;
  const geste = (action: () => Promise<{ error?: string; message?: string }>) =>
    demarrer(async () => {
      const r = await auReseau(action);
      if (r.error) return montrer(r.error);
      if (r.message) montrer(r.message);
      router.refresh();
    });
  if (lieu.sorte === "aucun" && !lieu.adresse) return null;
  return (
    <div className="flex flex-col gap-2 border-t border-filet px-[18px] py-3">
      <p className="text-courant font-semibold">Lieu des travaux</p>
      {lieu.sorte !== "aucun" && <SiteThumb lat={lieu.lat} lon={lieu.lon} label={lieu.texte} className="h-32 w-full rounded-tuile" />}
      <p className="text-second text-encre-2">
        {lieu.sorte === "projet"
          ? `D'après le projet : ${lieu.texte}. Le client voit cette vue aérienne.`
          : lieu.sorte === "adresse"
            ? `D'après l'adresse du client : ${lieu.texte}.`
            : "L'adresse du client n'est pas encore localisée."}
      </p>
      {/* Le lieu connu : l'itinéraire jusqu'au point (Google Maps, comme l'ancienne page « Chantier signé »). */}
      {lieu.sorte !== "aucun" && (
        <BoutonLien href={itineraire(lieu.lat, lieu.lon)} target="_blank" rel="noopener" taille="compacte" variante="secondaire" icone={Route} className="self-start">
          Itinéraire
        </BoutonLien>
      )}
      {lieu.sorte === "aucun" && !verrouille && (
        <Bouton variante="secondaire" taille="compacte" icone={LocateFixed} enCours={enCours} onClick={() => geste(() => locateQuoteSite(devis.id))}>
          Localiser l&apos;adresse
        </Bouton>
      )}
      {lieu.sorte === "adresse" && (
        <label className="flex min-h-11 items-center gap-3 text-courant">
          <input type="checkbox" checked={lieu.montre} disabled={enCours} onChange={(e) => geste(() => setShowSite(devis.id, e.target.checked))} className="size-6 accent-(--action)" />
          Montrer la vue aérienne au client
        </label>
      )}
    </div>
  );
}

/** Les devis faits des mêmes plans pour les autres entreprises du groupe. */
export function AutresEntreprises({ devis }: { devis: DevisServeur }) {
  if (devis.autresEntreprises.length === 0) return null;
  return (
    <div className="border-t border-filet pt-1">
      <p className="px-[18px] pt-2 text-second font-semibold text-encre-2">Des mêmes plans, pour</p>
      {devis.autresEntreprises.map((a) => (
        <a key={a.id} href={lienDuDevis(a.id)} className="flex min-h-14 items-center gap-3.5 px-[18px] py-2 hover:bg-carte-2/60">
          <Building2 aria-hidden className="size-[22px] shrink-0 stroke-2 text-encre-2" />
          <span className="min-w-0 flex-1">
            <span className="block text-courant font-semibold">{a.entreprise}</span>
            <span className="block text-second text-encre-2">
              Devis {a.numero}
              {a.pret ? "" : " · l'IA lit encore les plans"}
            </span>
          </span>
          <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
        </a>
      ))}
    </div>
  );
}


/**
 * Joindre des plans à ce devis : déposés dans le dossier de l'entreprise, puis lus par l'IA ; les postes déjà là restent, ceux
 * des nouveaux plans s'ajoutent. Tout est enregistré avant (la version envoyée est la dernière écrite).
 */
export function PanneauJoindrePlans({
  ouvert,
  onFermer,
  devis,
  version,
  executer,
  apres,
}: {
  ouvert: boolean;
  onFermer: () => void;
  devis: DevisServeur;
  version: () => number;
  executer: Executer;
  apres: (message: string) => void;
}) {
  const [fichiers, setFichiers] = useState<File[]>([]);
  const [description, setDescription] = useState("");
  // Un refus du dépôt (refusDuDepot, ajouterDesPlans : les mêmes règles que « Partir des plans ») ou de l'envoi.
  const [refus, setRefus] = useState<string | null>(null);
  const [etape, setEtape] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  // Sans aucun prix, la lecture ne chiffrerait rien : la même mise en garde que « Partir des plans », avant de lancer.
  const bloque = devis.sansPrix;

  /** retirerLesPlansRates : le dossier de cet envoi seulement ; un échec du nettoyage ne cache pas l'erreur de l'envoi. */
  const nettoyer = async (dossier: string) => {
    await auReseau(() => retirerLesPlansRates(devis.companyId, dossier));
  };

  function joindre() {
    if (bloque) return;
    const r = refusDuDepot({ fichiers, fournis: { nombre: 0, octets: 0 }, description });
    setRefus(r);
    if (r) return;
    demarrer(async () => {
      const dossier = dossierDuDepot(devis.companyId, crypto.randomUUID());
      const stockage = createClient().storage.from("dossiers");
      for (const [i, f] of fichiers.entries()) {
        setEtape(`Envoi du plan ${i + 1} sur ${fichiers.length}…`);
        const r = await stockage.upload(cheminDuPlan(dossier, i, f.name), f, { contentType: typeDuPlan(f) }).catch(() => ({ error: { message: "pas de réseau" } }));
        if (r.error) {
          // Les plans déjà déposés de cet envoi raté ne restent pas dans le stockage (rien ne les lirait).
          setEtape("Envoi interrompu : nettoyage…");
          await nettoyer(dossier);
          setEtape(null);
          return setRefus(`Envoi de « ${f.name} » impossible : ${r.error.message}. Rien n'a changé dans le devis.`);
        }
      }
      setEtape("Lancement de la lecture…");
      const e = await executer(
        (confirme) => auReseau(() => joindreDesPlans(devis.id, { version: version(), folder: dossier, description: description.trim(), confirmeCorrection: confirme })),
        (r) => {
          onFermer();
          apres(r.message ?? "Plans joints : leur lecture a commencé.");
        },
      );
      // Lecture refusée (devis changé, signé…) : les plans déposés pour elle s'en vont aussi.
      if (e) await nettoyer(dossier);
      setEtape(null);
      if (e) setRefus(e);
    });
  }

  return (
    <Panneau
      ouvert={ouvert}
      onFermer={onFermer}
      verrouille={enCours}
      titre="Joindre des plans"
      intro="L'IA les lit : les postes déjà là restent, ceux des nouveaux plans s'ajoutent. Pendant la lecture, le devis ne se modifie pas."
      pied={
        <div className="flex flex-col gap-2">
          {bloque && <SansPrix entreprises={[{ id: devis.companyId, court: devis.entreprise }]} />}
          <Bouton large icone={FileUp} enCours={enCours} disabled={bloque || etape !== null} onClick={joindre}>
            {etape ?? (fichiers.length > 1 ? `Joindre ces ${fichiers.length} plans et lancer la lecture` : "Joindre et lancer la lecture")}
          </Bouton>
          <AnnonceDuDepot etape={etape} />
        </div>
      }
    >
      {/* La même pièce de dépôt que « Partir des plans » (glisser-déposer, mots, limites, refus sous leur champ). */}
      <DepotDesPlans
        fichiers={fichiers}
        onAjouter={(liste) => {
          const r = ajouterDesPlans(fichiers, liste, MAX_PLANS);
          setFichiers(r.fichiers);
          setRefus(r.refus);
        }}
        onRetirer={(rang) => {
          setFichiers((l) => l.filter((_, j) => j !== rang));
          setRefus(null);
        }}
        description={description}
        onDescription={(t) => {
          setDescription(t);
          setRefus(null);
        }}
        publie={null}
        onPublie={() => {}}
        dossier={[]}
        onDossier={() => {}}
        refus={refus && !estRefusDesTravaux(refus) ? refus : null}
        refusTravaux={refus && estRefusDesTravaux(refus) ? refus : null}
        desactive={etape !== null || bloque}
      />
    </Panneau>
  );
}

/** Les bornes que le serveur accepte pour le début des travaux (setWorksStart) : du mois dernier à dans deux ans. */
export function bornesDuDebut(aujourdhui: string): { min: string; max: string } {
  const jour = (n: number) => {
    const d = new Date(`${aujourdhui}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  return { min: jour(-30), max: jour(730) };
}

export const DEBUT_EFFACE = "Début des travaux effacé : il ne figure plus dans les Délais.";

/**
 * « Annuler » après « Effacer » : la date effacée revient telle qu'elle était, même vieille de plus d'un mois, par le jeton que
 * rend effacerWorksStart (remettreWorksStart) ; un refus du serveur est rendu au message (« Annulation impossible : … »).
 */
export async function remettreLeDebut(id: string, annulation: string, apres: () => void): Promise<{ error?: string }> {
  const r = await auReseau(() => remettreWorksStart("devis", id, annulation));
  if (r.error) return { error: r.error };
  apres();
  return {};
}

/** Le lien « Prévenir le client » part sans adresse quand celle du client n'est pas une adresse simple (adresseDuLien). */
export const lienSansAdresse = (lien: string) => lien.startsWith("mailto:?");
export const SANS_ADRESSE_SURE = "Pas d'adresse e-mail sûre pour ce client : vous la choisirez dans votre messagerie.";

/** « Prévenir le client » : c'est le patron qui envoie, depuis sa propre messagerie ; l'application n'envoie rien. */
export const PREVENIR_LE_CLIENT = "Votre messagerie s'ouvre avec le message prêt : vous l'envoyez vous-même.";

/**
 * Le début des travaux d'un devis signé : une date, que les Délais affichent (agenda/events.ts). Trois lundis proposés d'un
 * appui (startChoices) ou une date libre, « Changer », « Effacer » (setWorksStart, effacerWorksStart : les actions de
 * toujours, importées de today/actions), et « Prévenir le client » (un lien mailto: : la messagerie du patron).
 */
export function DebutDesTravaux({ devis }: { devis: DevisServeur }) {
  const router = useRouter();
  const montrer = useMessage();
  const aujourdhui = todayZurich();
  const bornes = bornesDuDebut(aujourdhui);
  const [ouvert, setOuvert] = useState(false);
  const [jour, setJour] = useState(devis.debutTravaux ?? aujourdhui);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const fixer = (date: string) =>
    demarrer(async () => {
      setErreur(null);
      const r = await auReseau(() => setWorksStart("devis", devis.id, date));
      if (r.error) return setErreur(r.error);
      setOuvert(false);
      montrer(r.message ?? "Début des travaux enregistré : il figure dans les Délais.");
      router.refresh();
    });
  // « Effacer » part d'un appui : le message propose « Annuler », qui remet la date effacée (le jeton du serveur).
  const effacer = () =>
    demarrer(async () => {
      setErreur(null);
      const r = await auReseau(() => effacerWorksStart("devis", devis.id));
      if (r.error) return setErreur(r.error);
      setOuvert(false);
      const annulation = r.annulation;
      montrer(DEBUT_EFFACE, { annuler: annulation ? () => remettreLeDebut(devis.id, annulation, () => router.refresh()) : undefined });
      router.refresh();
    });
  return (
    <Carte titre="Début des travaux">
      <div className="flex flex-col gap-2.5 px-[18px] pb-3">
        {!ouvert ? (
          <>
            <div className="flex min-h-12 items-center gap-3">
              <CalendarDays aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
              <p className="min-w-0 flex-1 text-courant">
                {devis.debutTravaux ? (
                  <>
                    <b>{longDate(devis.debutTravaux)}</b>
                    <span className="block text-second text-encre-2">Il figure dans les Délais.</span>
                  </>
                ) : (
                  <span className="text-encre-2">Pas encore fixé : il ira dans les Délais.</span>
                )}
              </p>
              <Bouton taille="compacte" variante="secondaire" onClick={() => setOuvert(true)}>
                {devis.debutTravaux ? "Changer" : "Le fixer"}
              </Bouton>
            </div>
            {devis.debutTravaux && (
              <div className="flex flex-wrap items-center gap-2">
                {devis.prevenirLeClient && (
                  <BoutonLien href={devis.prevenirLeClient} taille="compacte" icone={Mail}>
                    Prévenir le client
                  </BoutonLien>
                )}
                <Bouton taille="compacte" variante="discret" enCours={enCours} onClick={effacer}>
                  Effacer
                </Bouton>
              </div>
            )}
            {devis.debutTravaux && devis.prevenirLeClient && (
              <p className="text-second text-encre-2">
                {PREVENIR_LE_CLIENT}
                {lienSansAdresse(devis.prevenirLeClient) && <> {SANS_ADRESSE_SURE}</>}
              </p>
            )}
            {erreur && (
              <p role="alert" className="text-second font-semibold text-erreur">
                {erreur}
              </p>
            )}
          </>
        ) : (
          <>
            {/* Trois lundis d'un appui (comme l'ancienne page « Chantier signé ») ; la date libre reste dessous. */}
            <div className="flex flex-col gap-2">
              {devis.choixDuDebut.map((c) => (
                <Bouton key={c.date} taille="compacte" variante="secondaire" className="justify-start" enCours={enCours && jour === c.date} disabled={enCours} onClick={() => {
                  setJour(c.date);
                  fixer(c.date);
                }}>
                  {c.label}
                </Bouton>
              ))}
            </div>
            <Champ label="Une autre date" type="date" value={jour} min={bornes.min} max={bornes.max} onChange={(e) => setJour(e.target.value)} erreur={erreur} />
            <div className="flex gap-2">
              <Bouton taille="compacte" enCours={enCours} disabled={!jour} onClick={() => fixer(jour)}>
                Enregistrer
              </Bouton>
              <Bouton
                taille="compacte"
                variante="secondaire"
                disabled={enCours}
                onClick={() => {
                  setOuvert(false);
                  setErreur(null);
                  setJour(devis.debutTravaux ?? aujourdhui);
                }}
              >
                Annuler
              </Bouton>
            </div>
          </>
        )}
      </div>
    </Carte>
  );
}
