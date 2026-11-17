"use client";

import { CalendarClock, Mail, MapPin, Phone } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { addDays } from "@/documents/status";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { Panneau } from "@/kit/panneau";
import type { ResultatAppel } from "@/offers/appel";
import { jourOuvrable, LIBELLES_APPEL_ECRAN as LIBELLES_RESULTAT } from "@/lettres/appel-ecran";
import { corrigerDestinataireLettre, noterAppelDeRelanceLettre, noterAppelLettre, relanceProposeePour } from "@/app/(app)/_lettres/actions";
import { updateOutcome } from "@/app/(app)/_lettres/suivi-actions";

// Les panneaux de l'écran « La lettre » branchés à l'étape 2 du lot 4 : la date de relance proposée et modifiable (avant
// « Oui, elle est partie », l'envoi direct, « C'est posté »), « Modifier » le destinataire et la façon de partir, « Comment
// s'est passé l'appel ? ». Chacun appelle une action du développeur (src/app/(app)/_lettres/actions.ts), sans la changer.

/** « vendredi 20 novembre » pour un jour AAAA-MM-JJ. */
export function jourLong(jour: string) {
  return new Intl.DateTimeFormat("fr-CH", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${jour}T00:00:00Z`)).replace(/ 1 /, " 1er ");
}


/** « jeu. 19 nov. ». */
function jourCourt(jour: string) {
  return new Intl.DateTimeFormat("fr-CH", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${jour}T00:00:00Z`));
}

/** « Relance prévue le vendredi 20 novembre, avant la fin de l'enquête (lundi 23 novembre). » (le mois toujours dit, étape 14) */
export function texteRelance(date: string, finEnquete: string | null) {
  return `Relance prévue le ${jourLong(date)}${finEnquete && date < finEnquete ? `, avant la fin de l'enquête (${jourLong(finEnquete)})` : ""}.`;
}

/**
 * La date de relance proposée pour cette lettre (relanceProposeePour), dite en clair, et « Changer » : un choix de date dans
 * les bornes rendues (de demain à six mois). onChoix reçoit la date retenue (null tant qu'elle n'est pas lue : l'action prend
 * alors la date proposée).
 */
export function ChoixRelance({ draftId, finEnquete, onChoix }: { draftId: string; finEnquete: string | null; onChoix: (date: string | null) => void }) {
  const [lue, setLue] = useState<{ date: string; min: string; max: string } | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [changer, setChanger] = useState(false);
  useEffect(() => {
    let vivant = true;
    void relanceProposeePour(draftId)
      .then((r) => {
        if (!vivant || "error" in r) return;
        setLue(r);
        setDate(r.date);
        onChoix(r.date);
      })
      .catch(() => undefined);
    return () => {
      vivant = false;
    };
    // onChoix est une fonction du parent : seule la lettre décide de relire.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftId]);
  if (!lue || !date) return null;
  const choix = [lue.date, addDays(lue.min, 1), addDays(lue.min, 6), addDays(lue.min, 13)].filter((j, i, t) => j >= lue.min && j <= lue.max && t.indexOf(j) === i).sort();
  return (
    <div className="rounded-tuile bg-action-douce px-4 py-3 text-courant text-action-texte">
      <p className="flex items-start gap-2">
        <CalendarClock aria-hidden className="mt-0.5 size-5 shrink-0" />
        <span>
          {texteRelance(date, finEnquete)}{" "}
          {!changer && (
            <button type="button" onClick={() => setChanger(true)} className="inline-flex min-h-12 items-center font-bold underline underline-offset-4 md:min-h-0">
              Changer
            </button>
          )}
        </span>
      </p>
      {changer && (
        <div className="mt-2 flex flex-wrap gap-2">
          {choix.map((j) => (
            <button
              key={j}
              type="button"
              aria-pressed={date === j}
              onClick={() => {
                setDate(j);
                onChoix(j);
              }}
              className={cn("min-h-12 rounded-full px-4 text-[16px] font-semibold", date === j ? "bg-encre text-fond" : "bg-carte text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)]")}
            >
              {jourCourt(j)}
            </button>
          ))}
          <label className="flex min-h-12 items-center gap-2 rounded-full bg-carte px-4 text-[16px] font-semibold text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)]">
            <span>Autre date</span>
            <input
              type="date"
              min={lue.min}
              max={lue.max}
              value={choix.includes(date) ? "" : date}
              onChange={(e) => {
                if (!e.target.value) return;
                setDate(e.target.value);
                onChoix(e.target.value);
              }}
              aria-label="Autre date de relance"
              className="bg-transparent text-[16px]"
            />
          </label>
        </div>
      )}
    </div>
  );
}

type Canal = "email" | "courrier" | "telephone";

const CHAMP = "min-h-13 w-full rounded-[14px] border-[1.5px] border-filet-fort bg-carte px-3.5 text-[17px] text-encre placeholder:text-encre-3 focus:border-action focus:outline-none";

/**
 * « Modifier » le destinataire et la façon de partir (corrigerDestinataireLettre) : seuls les champs changés partent ; le
 * message vient de l'action, qui ne répète jamais une valeur saisie. Une lettre partie ne se corrige pas (le bouton n'est pas
 * montré).
 */
export function PanneauDestinataire({
  ouvert,
  draftId,
  canal,
  canalPropose = null,
  brut,
  onFermer,
  onFait,
}: {
  ouvert: boolean;
  draftId: string;
  canal: Canal | null;
  /** La façon de partir choisie d'office à l'ouverture (« Par la poste » après une adresse refusée). */
  canalPropose?: Canal | null;
  brut: { nom: string; adresse: string; telephone: string; email: string; civilite: string };
  onFermer: () => void;
  /** Le message, et la façon de partir enregistrée (pour ouvrir la carte quand la poste demande ce qui lui manque). */
  onFait: (message: string, canal: Canal | null) => void;
}) {
  const [v, setV] = useState(brut);
  const [c, setC] = useState<Canal | null>(canal);
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [ouvertVu, setOuvertVu] = useState(false);
  // À chaque ouverture : les valeurs de la lettre (jamais un reste d'une saisie abandonnée).
  if (ouvert !== ouvertVu) {
    setOuvertVu(ouvert);
    if (ouvert) {
      setV(brut);
      setC(canalPropose ?? canal);
      setErreur(null);
    }
  }

  function enregistrer() {
    const saisie: Record<string, string> = {};
    if (v.nom !== brut.nom) saisie.nom = v.nom;
    if (v.adresse !== brut.adresse) saisie.adresse = v.adresse;
    if (v.telephone !== brut.telephone) saisie.telephone = v.telephone;
    if (v.email !== brut.email) saisie.email = v.email;
    // La civilité (étape 9, N10) : « monsieur », « madame », ou vide (on ne sait pas), pour la poste comme pour l'e-mail (les
    // deux commencent par « Madame Dupont, »). Vu au navigateur (étape 14) : un nom corrigé sans civilité l'effaçait (règle du
    // serveur) ; elle est donc renvoyée avec le nom, telle qu'elle est affichée.
    const avecCivilite = c === "courrier" || c === "email";
    if (avecCivilite && (v.civilite !== brut.civilite || saisie.nom !== undefined)) saisie.civilite = v.civilite;
    if (c && c !== canal) saisie.canal = c;
    if (Object.keys(saisie).length === 0) {
      onFermer();
      return;
    }
    startTransition(async () => {
      let r;
      try {
        r = await corrigerDestinataireLettre(draftId, saisie);
      } catch {
        r = { error: "Pas de réseau : rien n'a changé. Réessayez." };
      }
      if (r.error) {
        setErreur(r.error);
        return;
      }
      // La formule d'appel que la lettre imprimée aura : « La lettre commencera par : Monsieur Dupont, ».
      // Une civilité choisie, mais un nom dont on ne sait pas lequel est le nom de famille : la formule reste « Madame,
      // Monsieur, » ; on dit comment l'écrire pour l'avoir.
      const generique = r.formule && /^Madame, Monsieur,?$/.test(r.formule.trim());
      const mots = v.nom.trim().split(/\s+/).filter(Boolean);
      const famille = mots.length >= 2 ? mots[mots.length - 1].toLocaleUpperCase("fr-CH") : null;
      const conseil =
        generique && avecCivilite && v.civilite && famille
          ? `Pour « ${v.civilite === "madame" ? "Madame" : "Monsieur"} ${famille}, », écrivez le nom de famille en majuscules : « ${[...mots.slice(0, -1), famille].join(" ")} ».`
          : null;
      onFait([r.message ?? "Destinataire corrigé.", r.formule ? `La lettre commencera par : ${r.formule}` : null, conseil].filter(Boolean).join(" "), c);
    });
  }

  const segment = (cle: Canal, Icone: typeof Mail, texte: string) => (
    <button
      type="button"
      aria-pressed={c === cle}
      onClick={() => setC(cle)}
      className={cn(
        "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-tuile text-[15px] font-semibold",
        c === cle ? "bg-encre text-fond" : "text-encre-2 shadow-[inset_0_0_0_1.5px_var(--filet)]",
      )}
    >
      <Icone aria-hidden className="size-5" />
      {texte}
    </button>
  );

  return (
    <Panneau
      ouvert={ouvert}
      onFermer={onFermer}
      verrouille={pending}
      titre="À qui, et comment"
      intro="Corrigez le destinataire de cette lettre. Rien ne part sans votre geste."
      pied={
        <div className="flex flex-col gap-1.5">
          {erreur && (
            <p role="alert" className="text-second font-semibold text-erreur">
              {erreur}
            </p>
          )}
          <Bouton large onClick={enregistrer} enCours={pending}>
            Enregistrer
          </Bouton>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <fieldset>
          <legend className="px-1 pb-1.5 text-second font-semibold text-encre-2">Comment elle part</legend>
          <div className="grid grid-cols-3 gap-2">
            {segment("email", Mail, "E-mail")}
            {segment("courrier", MapPin, "Poste")}
            {segment("telephone", Phone, "Téléphone")}
          </div>
        </fieldset>
        <Champ id="dest-nom" label="Nom" valeur={v.nom} onChange={(x) => setV({ ...v, nom: x })} exemple="Bureau d'architectes, ou Prénom Nom" auto="name" />
        {(c === "email" || c === null) && <Champ id="dest-email" label="E-mail" type="email" valeur={v.email} onChange={(x) => setV({ ...v, email: x })} exemple="bureau@…" auto="email" />}
        {c === "telephone" && <Champ id="dest-tel" label="Téléphone" type="tel" valeur={v.telephone} onChange={(x) => setV({ ...v, telephone: x })} exemple="032 000 00 00" auto="tel" />}
        {(c === "courrier" || c === "email") && (
          <fieldset>
            <legend className="px-1 pb-1.5 text-second font-semibold text-encre-2">Civilité, pour « Madame » ou « Monsieur » en tête de lettre</legend>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ["madame", "Madame"],
                  ["monsieur", "Monsieur"],
                  ["", "Je ne sais pas"],
                ] as const
              ).map(([valeur, mot]) => (
                <button
                  key={mot}
                  type="button"
                  aria-pressed={v.civilite === valeur}
                  onClick={() => setV({ ...v, civilite: valeur })}
                  className={cn("min-h-12 rounded-tuile px-2 text-[15px] font-semibold", v.civilite === valeur ? "bg-encre text-fond" : "text-encre-2 shadow-[inset_0_0_0_1.5px_var(--filet)]")}
                >
                  {mot}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {c === "courrier" && (
          <div className="flex flex-col gap-1">
            <label htmlFor="dest-adresse" className="px-1 text-second font-semibold text-encre-2">
              Adresse
            </label>
            <textarea
              id="dest-adresse"
              rows={3}
              value={v.adresse}
              onChange={(e) => setV({ ...v, adresse: e.target.value })}
              placeholder={"Rue et numéro\nNuméro postal et localité"}
              autoComplete="street-address"
              className="w-full rounded-[14px] border-[1.5px] border-filet-fort bg-carte px-3.5 py-3 text-[17px] text-encre placeholder:text-encre-3 focus:border-action focus:outline-none"
            />
            <p className="px-1 text-second text-encre-2">La dernière ligne : le numéro postal et la localité.</p>
          </div>
        )}
      </div>
    </Panneau>
  );
}

function Champ({ id, label, valeur, onChange, exemple, type = "text", auto }: { id: string; label: string; valeur: string; onChange: (v: string) => void; exemple: string; type?: string; auto?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="px-1 text-second font-semibold text-encre-2">
        {label}
      </label>
      <input id={id} type={type} value={valeur} placeholder={exemple} autoComplete={auto ?? "off"} onChange={(e) => onChange(e.target.value)} className={CHAMP} />
    </div>
  );
}

/**
 * « Comment s'est passé l'appel ? » (G6) : d'abord ce qu'il a répondu (une visite, une demande de devis, pas intéressé, « il a
 * répondu, à suivre »), puis s'il n'a pas été joint (messagerie, personne n'a répondu, rappeler le …). Une visite et une demande
 * de devis s'écrivent en deux temps enchaînés : l'appel noté (noterAppelLettre, « il a répondu »), puis la réponse dans le suivi
 * (updateOutcome, comme « Sa réponse » de la page du chantier). Si la seconde écriture échoue, le message le dit.
 */
type ChoixAppel = { cle: string; titre: string; detail: string; resultat: ResultatAppel; suite?: "visite" | "devis" };

const REPONDU: readonly ChoixAppel[] = [
  { cle: "visite", titre: "Une visite", detail: "Choisissez le jour : il se note dans le suivi", resultat: "repondu", suite: "visite" },
  { cle: "devis", titre: "Demande de devis", detail: "Le devis sur plans se fait ensuite depuis « Nouveau devis »", resultat: "repondu", suite: "devis" },
  { cle: "pas_interesse", titre: LIBELLES_RESULTAT.pas_interesse, detail: "Le chantier se ferme pour cette entreprise", resultat: "pas_interesse" },
  { cle: "repondu", titre: "Il a répondu, à suivre", detail: "Le suivi continue : nouvelle étape dans 3 jours", resultat: "repondu" },
];

const PAS_JOINT: readonly ChoixAppel[] = [
  { cle: "messagerie", titre: LIBELLES_RESULTAT.messagerie, detail: "Vous avez laissé un message : à rappeler le …", resultat: "messagerie" },
  { cle: "pas_joint", titre: LIBELLES_RESULTAT.pas_joint, detail: "Personne n'a décroché : à rappeler le …", resultat: "pas_joint" },
  { cle: "rappeler", titre: LIBELLES_RESULTAT.rappeler, detail: "À la date que vous choisissez", resultat: "rappeler" },
];

/** Les résultats proposés couvrent bien ceux de l'action (test) : aucun n'est oublié. */
export const RESULTATS_PROPOSES: readonly ResultatAppel[] = [...new Set([...REPONDU, ...PAS_JOINT].map((c) => c.resultat))];

export function PanneauAppel({
  ouvert,
  draftId,
  qui,
  jour,
  onFermer,
  onFait,
  relance = false,
}: {
  ouvert: boolean;
  draftId: string;
  qui: string;
  jour: string;
  onFermer: () => void;
  onFait: (message: string) => void;
  /** L'appel de relance d'une lettre déjà partie (étape 14) : noté par noterAppelDeRelanceLettre, la lettre ne change pas. */
  relance?: boolean;
}) {
  const [choix, setChoix] = useState<ChoixAppel | null>(null);
  const [date, setDate] = useState(addDays(jour, 2));
  const [visite, setVisite] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const jours = [1, 2, 3, 7].map((n) => addDays(jour, n));

  function noter() {
    if (!choix) return;
    const c = choix;
    startTransition(async () => {
      let r;
      try {
        r = await (relance ? noterAppelDeRelanceLettre : noterAppelLettre)(draftId, c.resultat, c.resultat === "rappeler" ? date : null);
      } catch {
        r = { error: "Pas de réseau : rien n'a été noté. Réessayez." };
      }
      if (r.error) {
        setErreur(r.error);
        return;
      }
      if (!c.suite) {
        onFait(r.message ?? "Appel noté.");
        return;
      }
      // La réponse dans le suivi, juste après l'appel noté.
      const form = new FormData();
      form.set("outcome", c.suite === "visite" ? "visite" : "reponse");
      form.set("next_action_on", c.suite === "visite" ? visite : "");
      form.set("outcome_note", c.suite === "devis" ? "Demande de devis" : "");
      form.set("outcome_amount", "");
      let r2;
      try {
        r2 = await updateOutcome(draftId, null, form);
      } catch {
        r2 = { error: "pas de réseau" };
      }
      if (r2?.error) {
        onFait(`Appel noté (il a répondu), mais ${c.suite === "visite" ? "la visite" : "la demande de devis"} n'a pas pu s'écrire : sur la page du chantier, touchez « Changer » sous l'appel.`);
        return;
      }
      onFait(
        c.suite === "visite"
          ? visite
            ? `Appel noté : visite ${jourLong(visite)}.`
            : "Appel noté : une visite, date à fixer."
          : "Appel noté : demande de devis. Le devis sur plans se fait depuis « Nouveau devis ».",
      );
    });
  }

  // La date du rappel, en clair (N7) : celle que le serveur posera (deux jours, jamais un week-end).
  const rappelPropose = jourLong(jourOuvrable(addDays(jour, 2)));
  const detailDe = (c: ChoixAppel) => c.detail.replace("à rappeler le …", `à rappeler le ${rappelPropose}`);
  const option = (c: ChoixAppel) => (
    <button
      key={c.cle}
      type="button"
      aria-pressed={choix?.cle === c.cle}
      onClick={() => {
        setChoix(c);
        setErreur(null);
      }}
      className={cn(
        "flex min-h-14 flex-col items-start justify-center rounded-tuile px-4 py-2 text-left text-[17px] font-semibold",
        choix?.cle === c.cle ? "bg-encre text-fond" : "text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)]",
      )}
    >
      {c.titre}
      <span className={cn("text-second font-medium", choix?.cle === c.cle ? "text-fond" : "text-encre-2")}>{detailDe(c)}</span>
    </button>
  );

  const pastille = (actif: boolean, texte: string, onClick: () => void) => (
    <button key={texte} type="button" aria-pressed={actif} onClick={onClick} className={cn("min-h-12 rounded-full px-4 text-[16px] font-semibold", actif ? "bg-encre text-fond" : "shadow-[inset_0_0_0_1.5px_var(--filet-fort)]")}>
      {texte}
    </button>
  );

  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} verrouille={pending} titre="Comment s'est passé l'appel ?" intro={`Avec ${qui}.`}>
      <div className="flex flex-col gap-2">
        <p className="px-1 text-second font-bold text-encre-2">Il a répondu</p>
        {REPONDU.map(option)}
        {choix?.suite === "visite" && (
          <div className="flex flex-wrap gap-2 pt-1">
            {pastille(visite === "", "Pas encore de date", () => setVisite(""))}
            {jours.map((j) => pastille(visite === j, jourCourt(j), () => setVisite(j)))}
          </div>
        )}
        <p className="mt-2 px-1 text-second font-bold text-encre-2">Pas joint</p>
        {PAS_JOINT.map(option)}
        {choix?.resultat === "rappeler" && <div className="flex flex-wrap gap-2 pt-1">{jours.map((j) => pastille(date === j, jourCourt(j), () => setDate(j)))}</div>}
        {erreur && (
          <p role="alert" className="text-second font-semibold text-erreur">
            {erreur}
          </p>
        )}
        <Bouton large onClick={noter} enCours={pending} disabled={!choix} className="mt-1">
          Noter l&apos;appel
        </Bouton>
      </div>
    </Panneau>
  );
}
