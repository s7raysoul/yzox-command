"use client";

import { startTransition, useActionState, useMemo, useState, useSyncExternalStore } from "react";
import type { Material } from "@/brand/material";
import { BarrePouce, BarrePouceMessage, barrePouceClass } from "@/components/ui/barre-pouce";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, checkClass, inputClass } from "@/components/ui/field";
import { Sceau } from "@/components/ui/sceau";
import { ofName } from "@/app/(app)/tri/labels";
import { saveCompanySheet, type SheetState } from "./actions";

/** Une entreprise de la feuille : ses 4 renseignements, et son sceau. */
export type SheetCompany = {
  id: string;
  name: string;
  short: string;
  letters: string;
  material: Material;
  signatory_name: string | null;
  phone: string | null;
  email: string | null;
  base_locality: string | null;
};

type Champ = "signatory_name" | "phone" | "email" | "base_locality";

const CHAMPS: { champ: Champ; label: string; type?: "tel" | "email"; autoComplete: string; hint?: string }[] = [
  { champ: "signatory_name", label: "Signataire", autoComplete: "name" },
  { champ: "phone", label: "Téléphone", type: "tel", autoComplete: "tel" },
  { champ: "email", label: "E-mail", type: "email", autoComplete: "email" },
  {
    champ: "base_locality",
    label: "Localité de base",
    autoComplete: "address-level2",
    hint: "Sert à écrire « basée à … » et à mesurer les distances.",
  },
];

const cle = (champ: Champ, id: string) => `${champ}:${id}`;

/** Retour de l'enregistrement ; session : la session a expiré, la saisie est gardée dans ce navigateur. */
type FeuilleState = (NonNullable<SheetState> & { session?: boolean }) | null;

// Saisie gardée quand la session a expiré à l'enregistrement : la connexion ramène à l'accueil, la feuille la propose au
// retour (même onglet). Tout accès au stockage est protégé : il peut être indisponible (navigation privée).
const BROUILLON = "yzox:feuille-brouillon";
// Au-delà, la saisie est oubliée : les fiches ont pu changer entre-temps.
const BROUILLON_MS = 6 * 3600_000;

type Brouillon = { at: number; values: Record<string, string>; same: boolean };

const ecouteurs = new Set<() => void>();

function abonner(ecouteur: () => void) {
  ecouteurs.add(ecouteur);
  return () => {
    ecouteurs.delete(ecouteur);
  };
}

function lire(brut: string | null): Brouillon | null {
  try {
    const value = JSON.parse(brut ?? "null") as Partial<Brouillon> | null;
    if (!value || typeof value.at !== "number" || !value.values || typeof value.values !== "object") return null;
    const values = Object.fromEntries(Object.entries(value.values).filter((e): e is [string, string] => typeof e[1] === "string"));
    return { at: value.at, values, same: value.same === true };
  } catch {
    return null;
  }
}

/** Texte gardé (instantané de useSyncExternalStore : une chaîne, stable entre deux lectures) ; null s'il est trop vieux. */
function brouillonBrut(): string | null {
  try {
    const brut = sessionStorage.getItem(BROUILLON);
    const brouillon = lire(brut);
    return brouillon && Date.now() - brouillon.at <= BROUILLON_MS ? brut : null;
  } catch {
    return null;
  }
}

function ecrireBrouillon(brouillon: Brouillon | null) {
  try {
    if (brouillon) sessionStorage.setItem(BROUILLON, JSON.stringify(brouillon));
    else sessionStorage.removeItem(BROUILLON);
  } catch {
    // Sans stockage, la saisie reste à l'écran tant que la page est ouverte.
  }
  for (const ecouteur of ecouteurs) ecouteur();
}

/**
 * Enregistrement sans jamais lever : une exception atteindrait la page d'erreur, qui remplacerait le formulaire et sa saisie.
 * Une TypeError : la requête n'est pas partie (hors réseau). Toute autre erreur est une réponse inattendue : en pratique la
 * session expirée, que le proxy renvoie vers /login ; la saisie est alors gardée dans ce navigateur.
 */
async function enregistrer(_prev: FeuilleState, formData: FormData): Promise<FeuilleState> {
  try {
    const retour = await saveCompanySheet(null, formData);
    if (retour?.message) ecrireBrouillon(null);
    return retour;
  } catch (e) {
    if (e instanceof TypeError) return { error: "Pas de réseau : rien n'a été enregistré. Réessayez." };
    const values = Object.fromEntries([...formData].filter((e): e is [string, string] => e[0].includes(":") && typeof e[1] === "string"));
    ecrireBrouillon({ at: Date.now(), values, same: formData.has("meme") });
    // Une ligne courte : « Se reconnecter » tient à côté au téléphone ; la saisie reste à l'écran, et la feuille la propose au retour.
    return { error: "Session expirée.", session: true };
  }
}

/**
 * Feuille des entreprises : les 4 renseignements qui remplissent les trous de fiche des lettres, entreprise par entreprise.
 * « Même signataire » recopie le premier dans les suivantes (lecture seule) ; décochée, chaque champ reprend sa valeur.
 * Entrée passe au champ suivant ; au dernier, elle ferme le clavier (qui cache la barre du pouce) sans enregistrer : le seul
 * principal est dans la barre. Session expirée : la saisie reste à l'écran et dans ce navigateur, proposée au retour.
 */
export function FeuilleForm({ companies }: { companies: SheetCompany[] }) {
  const [state, formAction, pending] = useActionState(enregistrer, null);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(companies.flatMap((c) => CHAMPS.map(({ champ }) => [cle(champ, c.id), c[champ] ?? ""]))),
  );
  const several = companies.length > 1;
  // Cochée d'office quand toutes les fiches ont déjà le même signataire (aucun compris).
  const [same, setSame] = useState(() => several && new Set(companies.map((c) => (c.signatory_name ?? "").trim())).size === 1);
  const first = companies[0];
  // Saisie gardée à une session expirée, pour les champs de cette feuille (une entreprise ou toutes) : « Reprendre » la remet.
  const brut = useSyncExternalStore(abonner, brouillonBrut, () => null);
  const garde = useMemo(() => lire(brut), [brut]);
  const champsGardes = garde ? Object.entries(garde.values).filter(([key]) => key in values) : [];
  const [repris, setRepris] = useState(false);

  function reprendreSaisie() {
    if (!garde) return;
    setValues((v) => ({ ...v, ...Object.fromEntries(champsGardes) }));
    if (several) setSame(garde.same);
    setRepris(true);
  }

  /** Valeur affichée : avec « Même signataire », celle de la première entreprise. */
  const shown = (champ: Champ, id: string) =>
    champ === "signatory_name" && same && first && id !== first.id ? (values[cle(champ, first.id)] ?? "") : (values[cle(champ, id)] ?? "");

  /** « Reprendre les champs vides de … » : seulement les champs vides de cette entreprise. */
  function reprendre(from: SheetCompany, to: SheetCompany) {
    setValues((v) => {
      const next = { ...v };
      for (const { champ } of CHAMPS) {
        if (!(next[cle(champ, to.id)] ?? "").trim()) next[cle(champ, to.id)] = shown(champ, from.id);
      }
      return next;
    });
  }

  function nextField(event: React.KeyboardEvent<HTMLFormElement>) {
    const target = event.target as HTMLElement;
    if (event.key !== "Enter" || event.nativeEvent.isComposing || !(target instanceof HTMLInputElement) || target.type === "checkbox") return;
    event.preventDefault();
    const fields = [...event.currentTarget.querySelectorAll<HTMLInputElement>("input[data-feuille]:not([readonly])")];
    const next = fields[fields.indexOf(target) + 1];
    // Dernier champ : Entrée ferme le clavier, qui cachait la barre ; l'enregistrement reste le geste « Enregistrer la feuille ».
    if (next) next.focus();
    else target.blur();
  }

  return (
    <form
      noValidate
      action={formAction}
      // Soumission manuelle : React ne vide pas le formulaire après l'enregistrement.
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      onKeyDown={nextField}
      className="space-y-6"
    >
      {several && (
        <label className="flex min-h-11 items-center gap-3 text-fg">
          {/* name : gardé avec la saisie si la session a expiré (l'action ne le lit pas). */}
          <input type="checkbox" name="meme" checked={same} onChange={(e) => setSame(e.target.checked)} className={checkClass} />
          Même signataire pour les {companies.length}
        </label>
      )}

      {companies.map((company, index) => {
        const previous = index > 0 ? companies[index - 1] : null;
        return (
          <fieldset
            key={company.id}
            id={`entreprise-${company.id}`}
            className="min-w-0 scroll-mt-24 rounded-panel border border-line bg-surface p-5 lg:p-6"
          >
            <input type="hidden" name="ids" value={company.id} />
            {/* float : la légende se range comme un titre, dans le cadre et non sur son filet. */}
            <legend className="float-left flex w-full min-w-0 items-center gap-2 font-display text-panel text-fg">
              <Sceau letters={company.letters} material={company.material} size={24} />
              <span className="min-w-0 truncate">{company.name}</span>
            </legend>
            <div className="clear-both pt-2">
              {previous && (
                <Button variant="ghost" size="sm" className="-ml-3 max-w-full" onClick={() => reprendre(previous, company)}>
                  {/* Sur deux lignes plutôt que coupé : le nom dit d'où viennent les valeurs (whitespace-normal l'emporte sur le
                      nowrap du bouton) ; le nom ne se coupe pas. */}
                  <span className="min-w-0 text-left leading-tight whitespace-normal">
                    Reprendre les champs vides <span className="whitespace-nowrap">{ofName(previous.short)}</span>
                  </span>
                </Button>
              )}
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                {CHAMPS.map(({ champ, label, type, autoComplete, hint }) => {
                  const locked = champ === "signatory_name" && same && index > 0;
                  return (
                    <Field key={champ} label={label} hint={locked && first ? `Le même que pour ${first.short}.` : hint}>
                      <input
                        data-feuille
                        name={cle(champ, company.id)}
                        type={type ?? "text"}
                        autoComplete={autoComplete}
                        // Le dernier champ modifiable est toujours la localité de la dernière entreprise (« Même signataire »
                        // ne verrouille que des signataires) : sa touche dit « OK », elle ferme le clavier.
                        enterKeyHint={index === companies.length - 1 && champ === "base_locality" ? "done" : "next"}
                        readOnly={locked}
                        value={shown(champ, company.id)}
                        onChange={(e) => setValues((v) => ({ ...v, [cle(champ, company.id)]: e.target.value }))}
                        className={inputClass}
                      />
                    </Field>
                  );
                })}
              </div>
            </div>
          </fieldset>
        );
      })}

      {/* Le retour tient sur une ligne au-dessus de la barre (texte complet en info-bulle) : la barre fixe ne recouvre pas
          davantage le bas de la feuille. */}
      <BarrePouce
        place="page"
        message={
          !pending && state?.error ? (
            <BarrePouceMessage
              tone="erreur"
              action={
                state.session ? (
                  <ButtonLink href="/login" variant="secondary" size="sm">
                    Se reconnecter
                  </ButtonLink>
                ) : undefined
              }
            >
              {state.error}
            </BarrePouceMessage>
          ) : !pending && state?.message ? (
            <BarrePouceMessage>{state.message}</BarrePouceMessage>
          ) : repris ? (
            <BarrePouceMessage>Saisie reprise : vérifiez-la, puis enregistrez.</BarrePouceMessage>
          ) : champsGardes.length > 0 ? (
            <BarrePouceMessage
              action={
                <Button variant="secondary" size="sm" onClick={reprendreSaisie}>
                  Reprendre
                </Button>
              }
            >
              Saisie non enregistrée gardée.
            </BarrePouceMessage>
          ) : null
        }
      >
        <Button type="submit" variant="primary" loading={pending} className={barrePouceClass("principal")}>
          <span className="truncate">{pending ? "Enregistrement…" : "Enregistrer la feuille"}</span>
        </Button>
      </BarrePouce>
    </form>
  );
}
