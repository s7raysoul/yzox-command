"use client";

import { ChevronRight, IdCard, MapPin } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { Bouton } from "@/kit/bouton";
import { Champ, ZoneTexte } from "@/kit/champ";
import { Repli } from "@/kit/repli";
import type { Tables } from "@/lib/database.types";
import { AIDE_FAUX_PLAFONDS, autresMetiers, avertissementFauxPlafonds } from "@/companies/metiers";
import { CANTONS, CFC_GROUPS, PROJECT_SIZES } from "@/lib/referentiels";
import { Avis } from "@/app/(app)/_outils/avis";
import { CaseLigne, CasePastille, Legende } from "@/app/(app)/_outils/champs";
import { PetitRepli } from "@/app/(app)/_outils/petit-repli";
import type { CompanyFormState } from "./actions";
import { LOCALITE_A_L_OUVERTURE } from "./fiche-formulaire";
import { useReserveBarre } from "@/app/(app)/_outils/reserve-barre";

type Company = Tables<"companies">;

/**
 * Fiche d'une entreprise (lot 7b), création et modification : un seul formulaire (une seule action, updateCompany ou
 * createCompany, telles quelles), rangé en blocs repliés dans l'ordre de ce qui sert le plus : métiers, zone, chantiers visés,
 * présentation, lettres, renseignements administratifs, réglages des devis. « Enregistrer » reste collé en bas de l'écran.
 * Les ancres (#metiers, #zone, #administratif…) ouvrent leur bloc (OuvrirAncre, posé par la page).
 */
type CompanyFormProps = {
  company?: Company;
  action: (state: CompanyFormState, formData: FormData) => Promise<CompanyFormState>;
  submitLabel: string;
  /** La carte de l'entreprise (fiche existante) : ses coordonnées se changent là, un lien y mène. */
  carteHref?: string;
  /** Ce qui manque à la carte, en mots (« l'adresse et le téléphone »), ou null quand elle est complète. */
  carteManque?: string | null;
  /** Création : « Annuler » quitte vers cette adresse (rien n'est encore enregistré). */
  annulerHref?: string;
};

export function CompanyForm(props: CompanyFormProps) {
  // « Annuler les changements » : le formulaire repart de zéro (nouvelle clé) avec ce qui est enregistré, cases, compteur des
  // métiers, blocs repliés et message d'erreur compris. Rien n'est envoyé.
  const [cle, setCle] = useState(0);
  return <FormulaireFiche key={cle} {...props} annule={cle > 0} onAnnuler={() => setCle((k) => k + 1)} />;
}

function FormulaireFiche({
  company,
  action,
  submitLabel,
  carteHref,
  carteManque,
  annulerHref = "/entreprises",
  annule,
  onAnnuler,
}: CompanyFormProps & { annule: boolean; onAnnuler: () => void }) {
  const [state, formAction, pending] = useActionState(action, {});
  // Quelque chose a changé depuis l'ouverture (ou la dernière annulation) : « Annuler les changements » devient possible.
  const [modifie, setModifie] = useState(false);
  // La barre réserve sa hauteur : « Fiche enregistrée » et les autres messages se posent au-dessus d'elle, jamais dessus.
  const barre = useReserveBarre<HTMLDivElement>();
  const creation = !company;
  const cantons = company?.cantons ?? CANTONS.map((c) => c.code);
  const sizes = company?.project_sizes ?? PROJECT_SIZES.map((s) => s.code);
  // Métiers cochés, suivis pour le nombre du bloc et l'avertissement des faux-plafonds (les cases restent non contrôlées).
  const [metiers, setMetiers] = useState<string[]>(company?.cfc_codes ?? []);
  const avertissement = avertissementFauxPlafonds(metiers);
  const autres = autresMetiers(company?.cfc_codes);
  const basculerMetier = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { checked, value } = e.currentTarget;
    setMetiers((prev) => (checked ? [...prev, value] : prev.filter((c) => c !== value)));
  };

  return (
    <form
      action={formAction}
      // Soumission manuelle : évite que React vide le formulaire quand la validation échoue.
      onSubmit={(e) => {
        e.preventDefault();
        // Un enregistrement déjà en cours (environ 1,2 s quand les métiers changent : la base recalcule les notes) : un second
        // envoi (Entrée dans un champ) est ignoré, jamais deux recalculs à la suite.
        if (pending) return;
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      onChange={() => setModifie(true)}
      className="flex min-w-0 flex-col gap-3"
    >
      {/* Les coordonnées (raison sociale, adresse, téléphone, e-mail, qui signe) sont sur la carte de l'entreprise : la fiche ne
          les envoie pas, et son enregistrement ne les écrit jamais (ficheSansLaCarte). À la création, il n'y a pas encore de carte :
          elles sont dans le bloc « Coordonnées pour les lettres ». */}
      {creation && (
        <Repli id="identite" titre="Nom et activité" ouvert>
          <div className="space-y-4 px-[18px] pb-2">
            <Champ label="Nom de l'entreprise" name="name" required autoComplete="off" />
            <ZoneTexte label="Ce qu'elle fait" name="activity_description" rows={3} aide="L'IA s'en sert pour juger si un chantier la concerne." />
          </div>
        </Repli>
      )}

      <Repli id="metiers" titre="Métiers" apercu={metiers.length ? `${metiers.length} coché${metiers.length > 1 ? "s" : ""}` : "aucun"} ouvert={creation}>
        <div className="space-y-5 px-[18px] pb-2">
          <p className="text-second text-encre-2">Cochez les travaux que l&apos;entreprise fait : les chantiers sont triés d&apos;après eux.</p>
          {CFC_GROUPS.map((group) => (
            <fieldset key={group.label} className="min-w-0">
              <Legende>{group.label}</Legende>
              <div className="flex flex-wrap gap-2">
                {group.codes.map((cfc) => (
                  <CasePastille
                    key={cfc.code}
                    name="cfc_codes"
                    value={cfc.code}
                    defaultChecked={company?.cfc_codes.includes(cfc.code)}
                    onChange={basculerMetier}
                    label={cfc.label}
                    detail={cfc.code}
                  />
                ))}
              </div>
              {group.codes.some((c) => c.code === "283") && (
                <div className="mt-2.5 space-y-2">
                  <p className="px-1 text-second text-encre-2">{AIDE_FAUX_PLAFONDS}</p>
                  {avertissement && <Avis ton="attention">{avertissement}</Avis>}
                </div>
              )}
            </fieldset>
          ))}
          {autres.length > 0 && (
            <fieldset className="min-w-0">
              <Legende>Autres métiers de la fiche</Legende>
              <div className="flex flex-wrap gap-2">
                {autres.map((code) => (
                  <CasePastille key={code} name="cfc_codes" value={code} defaultChecked onChange={basculerMetier} label="Autre métier" detail={code} />
                ))}
              </div>
            </fieldset>
          )}
        </div>
      </Repli>

      <Repli id="zone" titre="Où elle travaille" apercu={cantons.length === CANTONS.length ? "4 cantons" : cantons.join(", ")} ouvert={creation}>
        <div className="space-y-4 px-[18px] pb-2">
          <fieldset className="min-w-0">
            <Legende>Cantons (au moins un)</Legende>
            <div className="flex flex-wrap gap-2">
              {CANTONS.map((c) => (
                <CasePastille key={c.code} name="cantons" value={c.code} defaultChecked={cantons.includes(c.code)} label={c.label} />
              ))}
            </div>
          </fieldset>
          {/* Repère, pas une valeur à écrire : la localité à l'ouverture. L'enregistrement ne l'écrit que si elle a changé ici
              (une localité remplie entre-temps par la carte n'est jamais remise à vide). */}
          {company && <input type="hidden" name={LOCALITE_A_L_OUVERTURE} value={company.base_locality ?? ""} />}
          <Champ label="Localité de base" name="base_locality" defaultValue={company?.base_locality ?? ""} autoComplete="off" aide="Commune ou numéro postal («&#160;Bulle&#160;» ou «&#160;1630&#160;») : le rayon part d'ici." />
          <Champ
            label="Rayon autour de la localité (km)"
            name="radius_km"
            type="number"
            min={1}
            inputMode="numeric"
            defaultValue={company?.radius_km ?? ""}
            aide="À vol d'oiseau. Vide : tout le canton."
          />
          <BasePosition company={company} />
          <ZoneTexte
            label="Communes à mettre en tête"
            name="communes"
            rows={2}
            defaultValue={company?.communes.join(", ") ?? ""}
            aide="Séparées par des virgules. Leurs chantiers passent en premier."
            className="[&_textarea]:min-h-20"
          />
          <PetitRepli titre="Comment la zone trie les chantiers">
            <p className="mt-1 max-w-[68ch] px-1 text-second text-encre-2">
              Un chantier au-delà du rayon n&apos;est pas proposé à l&apos;entreprise : ni dans les chantiers à trier, ni sur la carte, ni dans le
              récapitulatif, ni dans les lettres préparées d&apos;avance. Un appel d&apos;offres sans position reste proposé. Les communes en tête
              passent en premier dans les chantiers et les lettres.
            </p>
          </PetitRepli>
        </div>
      </Repli>

      <Repli id="chantiers" titre="Chantiers qui l'intéressent">
        <div className="space-y-3 px-[18px] pb-2">
          <fieldset className="min-w-0">
            <Legende>Taille des chantiers</Legende>
            <div className="flex flex-wrap gap-2">
              {PROJECT_SIZES.map((s) => (
                <CasePastille key={s.code} name="project_sizes" value={s.code} defaultChecked={sizes.includes(s.code)} label={s.label} />
              ))}
            </div>
          </fieldset>
          <CaseLigne name="wants_public_tenders" defaultChecked={company?.wants_public_tenders ?? true} label="Marchés publics" aide="Les appels d'offres publiés sur simap.ch." />
        </div>
      </Repli>

      {!creation && (
        <Repli id="identite" titre="Nom et activité">
          <div className="space-y-4 px-[18px] pb-2">
            <Champ label="Nom de l'entreprise" name="name" required defaultValue={company.name} autoComplete="off" />
            <ZoneTexte label="Ce qu'elle fait" name="activity_description" rows={3} defaultValue={company.activity_description ?? ""} aide="L'IA s'en sert pour juger si un chantier la concerne." />
            <CaseLigne name="is_active" defaultChecked={company.is_active} label="Entreprise active" aide="Décochée, elle ne reçoit plus de chantiers." />
          </div>
        </Repli>
      )}
      {creation && <input type="hidden" name="is_active" value="on" />}

      {creation && (
        <Repli id="coordonnees" titre="Coordonnées pour les lettres">
          <div className="space-y-4 px-[18px] pb-2">
            <p className="text-second text-encre-2">Elles signent les lettres et les offres. Vous pourrez les compléter plus tard sur la carte de l&apos;entreprise.</p>
            <Champ label="Raison sociale" name="legal_name" autoComplete="off" aide="Par exemple « MS Charpente et Couverture Sàrl »." />
            <ZoneTexte label="Adresse" name="address" rows={2} autoComplete="off" aide="La rue, puis le numéro postal et la localité." className="[&_textarea]:min-h-20" />
            <Champ label="Téléphone" name="phone" type="tel" autoComplete="off" />
            <Champ label="E-mail" name="email" type="email" inputMode="email" autoComplete="off" />
            <Champ label="Qui signe" name="signatory_name" autoComplete="off" />
            <Champ label="Sa fonction" name="signatory_role" autoComplete="off" />
          </div>
        </Repli>
      )}

      <Repli id="lettres" titre="Ce que reprennent les lettres">
        <div className="space-y-4 px-[18px] pb-2">
          <ZoneTexte label="Présentation" name="presentation" rows={3} defaultValue={company?.presentation ?? ""} aide="Quelques phrases que l'IA reprend dans les lettres." />
          <ZoneTexte label="Chantiers à citer" name="reference_projects" rows={3} defaultValue={company?.reference_projects ?? ""} aide="Des chantiers faits, cités dans les offres." />
          <ZoneTexte label="Modèle de lettre" name="letter_template" rows={6} defaultValue={company?.letter_template ?? ""} aide="La base que l'IA adapte à chaque chantier." />
          <ZoneTexte label="Signature écrite" name="signature" rows={3} defaultValue={company?.signature ?? ""} aide="Vide : la signature est faite du signataire de la carte, de sa fonction, de la raison sociale, du téléphone et du site." />
        </div>
      </Repli>

      <Repli id="administratif" titre="Renseignements administratifs">
        <div className="space-y-4 px-[18px] pb-2">
          {/* Les liens « compléter la fiche » des autres écrans (#administratif) visent aussi ce que porte la carte : elle vient en
              premier, avec ce qui y manque, pour qu'on la trouve tout de suite. */}
          {carteHref && (
            <Link
              href={carteHref}
              data-vers-carte
              className="-mx-1 flex min-h-14 items-center gap-3 rounded-champ bg-carte-2 px-3.5 py-2.5 text-courant hover:bg-filet"
            >
              <IdCard aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
              <span className="min-w-0 flex-1">
                <span className="block font-bold">Carte de l&apos;entreprise</span>
                <span className="block text-second text-encre-2">
                  {carteManque ? `Il manque ${carteManque}.` : "La raison sociale, l'adresse, le téléphone, l'e-mail et qui signe."}
                </span>
              </span>
              <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
            </Link>
          )}
          <p className="text-second text-encre-2">
            {carteHref
              ? "La raison sociale, l'adresse, le téléphone, l'e-mail et qui signe se changent sur la carte. Le reste, ici : repris dans les offres, les devis et les dossiers d'appel d'offres."
              : "Repris dans les offres, les devis et les dossiers d'appel d'offres."}
          </p>
          <Champ label="Numéro IDE" name="uid_number" defaultValue={company?.uid_number ?? ""} autoComplete="off" aide="Comme CHE-123.456.789." />
          <Champ label="Site web" name="website" defaultValue={company?.website ?? ""} inputMode="url" autoComplete="off" />
          <Champ label="Interlocuteur pour les offres" name="contact_name" defaultValue={company?.contact_name ?? ""} autoComplete="off" />
          <Champ label="Assurance responsabilité civile" name="insurance_rc" defaultValue={company?.insurance_rc ?? ""} autoComplete="off" aide="L'assureur et le montant couvert." />
          <div className="grid grid-cols-2 gap-3">
            <Champ label="Personnes employées" name="employees_count" type="number" min={0} inputMode="numeric" defaultValue={company?.employees_count ?? ""} />
            <Champ label="Fondée en" name="founded_year" type="number" min={1800} max={2100} inputMode="numeric" defaultValue={company?.founded_year ?? ""} />
          </div>
          <ZoneTexte label="Certifications, labels, conventions, associations" name="certifications" rows={2} defaultValue={company?.certifications ?? ""} className="[&_textarea]:min-h-20" />
        </div>
      </Repli>

      {/* Réglages des devis : gardés tels quels (même champs, même sens), le temps de l'état des lieux des devis. */}
      <Repli id="reglages-devis" titre="Réglages des devis">
        <div className="space-y-4 px-[18px] pb-2">
          <Champ
            label="Validité des devis (jours)"
            name="quote_validity_days"
            type="number"
            min={1}
            max={365}
            inputMode="numeric"
            defaultValue={company?.quote_validity_days ?? 30}
            aide="La date limite imprimée sur chaque devis, comptée depuis sa date."
          />
          <Champ
            label="Conditions de paiement"
            name="quote_payment_terms"
            maxLength={500}
            defaultValue={company ? (company.quote_payment_terms ?? "") : "Payable à 30 jours net."}
            aide="Imprimées sous les totaux. Vide : aucune."
          />
        </div>
      </Repli>

      {/* Collée en bas de l'écran tant que la fiche défile : on enregistre d'où l'on est. */}
      <div ref={barre} data-barre-fiche className="sticky bottom-0 z-10 -mx-3 mt-1 border-t border-filet bg-fond/95 px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-sm">
        {state.error && !pending && <Avis ton="erreur" className="mb-3">{state.error}</Avis>}
        {/* Dit dans la barre elle-même (jamais caché par un message en bas de l'écran), jusqu'au prochain changement. */}
        {annule && !modifie && (
          <Avis ton="neutre" className="mb-3">
            Changements annulés : la fiche est revenue à ce qui est enregistré.
          </Avis>
        )}
        <div className="flex items-center gap-2.5">
          {creation ? (
            <Link href={annulerHref} className="flex min-h-12 shrink-0 items-center rounded-full px-4 text-courant font-bold text-action-texte hover:bg-carte-2">
              Annuler
            </Link>
          ) : (
            // Fiche existante : on reste sur la page, la fiche revient à ce qui est enregistré (jamais un lien vers la page déjà ouverte,
            // qui garderait la saisie).
            <button
              type="button"
              data-annuler-fiche
              disabled={!modifie || pending}
              onClick={onAnnuler}
              className="flex min-h-12 shrink-0 items-center rounded-full px-4 text-left text-courant leading-tight font-bold text-action-texte hover:bg-carte-2 disabled:cursor-not-allowed disabled:text-encre-3 disabled:hover:bg-transparent"
            >
              Annuler les changements
            </button>
          )}
          <Bouton type="submit" enCours={pending} className="flex-1 sm:flex-none">
            {pending ? "Enregistrement…" : submitLabel}
          </Bouton>
        </div>
      </div>
    </form>
  );
}

/** Position trouvée pour la localité de base (enregistrée), ou ce qui empêche le rayon de s'appliquer. */
function BasePosition({ company }: { company?: Company }) {
  if (!company?.base_locality) {
    return company?.radius_km ? <Avis ton="attention">Indiquez une localité de base : sans elle, le rayon ne s&apos;applique pas.</Avis> : null;
  }
  if (company.base_east == null) {
    return <Avis ton="attention">Localité introuvable : le rayon ne s&apos;applique pas. Vérifiez l&apos;orthographe ou indiquez le numéro postal.</Avis>;
  }
  return (
    <p className="flex items-start gap-2 px-1 text-second text-encre-2">
      <MapPin aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
      <span>
        Position trouvée : <span className="font-semibold text-encre">{company.base_label ?? company.base_locality}</span> (swisstopo)
      </span>
    </p>
  );
}
