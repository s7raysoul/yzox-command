import { refusNePlusContacter } from "@/architects/ne-plus-contacter";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formuleDAppel } from "@/contacts/mise-en-page";
import { postalLines } from "@/contacts/resolve";
import type { Database, TablesUpdate } from "@/lib/database.types";
import { isEmail } from "@/lib/validation";
import { lettreACompleter } from "./carte-lettres";

// Corriger le destinataire d'une lettre en préparation (lot 4) : nom, adresse postale, téléphone, e-mail, et la façon de partir
// (e-mail, poste, téléphone) quand les coordonnées le permettent, avec les règles de resolveRecipient (une adresse se termine par
// « NPA localité »). Jamais une lettre partie, en cours d'envoi ou postée. Données d'un particulier : aucune valeur saisie dans
// un journal ni dans un message d'erreur.

type Client = SupabaseClient<Database>;

export type CanalLettre = "email" | "courrier" | "telephone";
const CANAUX: readonly CanalLettre[] = ["email", "courrier", "telephone"];

export type SaisieDestinataire = { nom?: unknown; adresse?: unknown; telephone?: unknown; email?: unknown; canal?: unknown; /** « monsieur », « madame », ou vide : on ne sait pas. */ civilite?: unknown };

const CIVILITES = ["monsieur", "madame"] as const;

const MAX = 200;
const TELEPHONE_RE = /^\+?[\d\s./()-]{6,25}$/;

type Actuel = {
  channel: string | null;
  recipient_name: string | null;
  recipient_address: string | null;
  recipient_phone: string | null;
  recipient_email: string | null;
  recipient_civilite?: string | null;
};

/**
 * Valide une correction (module pur) : seuls les champs présents changent ; vide → effacé ; l'adresse doit finir par « NPA
 * localité » ; le canal doit avoir ses coordonnées (e-mail : une adresse e-mail ; poste : un nom et une adresse ; téléphone : un
 * numéro). Rend les colonnes à écrire, ou un message (sans jamais répéter la valeur saisie).
 */
export function validerDestinataire(saisie: SaisieDestinataire, actuel: Actuel): { colonnes: TablesUpdate<"offer_drafts"> } | { error: string } {
  const texte = (v: unknown, quoi: string): string | null | { error: string } | undefined => {
    if (v === undefined) return undefined;
    if (v !== null && typeof v !== "string") return { error: `${quoi} : valeur invalide.` };
    const t = (v ?? "").trim();
    if (t.length > MAX) return { error: `${quoi} : ${MAX} caractères au plus.` };
    return t === "" ? null : t;
  };
  const nom = texte(saisie.nom, "Le nom");
  const adresse = texte(saisie.adresse, "L'adresse");
  const telephone = texte(saisie.telephone, "Le téléphone");
  const email = texte(saisie.email, "L'e-mail");
  for (const v of [nom, adresse, telephone, email]) if (v && typeof v === "object") return v;
  const colonnes: TablesUpdate<"offer_drafts"> = {};
  if (nom !== undefined) colonnes.recipient_name = nom as string | null;
  if (adresse !== undefined) {
    if (adresse === null) colonnes.recipient_address = null;
    else {
      const lignes = postalLines(adresse as string);
      if (!lignes || lignes.length < 1) return { error: "L'adresse doit se terminer par le numéro postal et la localité (ex. « 1700 Fribourg »)." };
      colonnes.recipient_address = lignes.join("\n");
    }
  }
  if (telephone !== undefined) {
    if (telephone !== null && !TELEPHONE_RE.test(telephone as string)) return { error: "Le numéro de téléphone n'est pas valide." };
    colonnes.recipient_phone = telephone as string | null;
  }
  if (email !== undefined) {
    if (email !== null && !isEmail(email as string)) return { error: "L'adresse e-mail du destinataire n'est pas valide." };
    colonnes.recipient_email = email as string | null;
  }
  // La civilité : « monsieur », « madame », ou vide (effacée). Un nom corrigé sans civilité l'efface : elle valait pour l'ancien.
  if (saisie.civilite !== undefined) {
    const c = saisie.civilite === null ? "" : typeof saisie.civilite === "string" ? saisie.civilite.trim().toLowerCase() : null;
    if (c === null || (c !== "" && !(CIVILITES as readonly string[]).includes(c))) return { error: "Civilité : « Monsieur », « Madame », ou rien." };
    colonnes.recipient_civilite = c === "" ? null : c;
  } else if (nom !== undefined && (nom ?? null) !== (actuel.recipient_name ?? null) && actuel.recipient_civilite) {
    colonnes.recipient_civilite = null;
  }
  const canal = saisie.canal === undefined ? (actuel.channel as CanalLettre | null) : saisie.canal;
  if (canal !== null && (typeof canal !== "string" || !CANAUX.includes(canal as CanalLettre))) return { error: "Façon de partir inconnue." };
  if (saisie.canal !== undefined) colonnes.channel = canal as CanalLettre | null;
  // Les coordonnées après correction : celles saisies, sinon celles d'avant.
  const apres = {
    nom: "recipient_name" in colonnes ? colonnes.recipient_name : actuel.recipient_name,
    adresse: "recipient_address" in colonnes ? colonnes.recipient_address : actuel.recipient_address,
    telephone: "recipient_phone" in colonnes ? colonnes.recipient_phone : actuel.recipient_phone,
    email: "recipient_email" in colonnes ? colonnes.recipient_email : actuel.recipient_email,
  };
  if (canal === "email" && !isEmail(apres.email ?? null)) return { error: "Pour partir par e-mail, indiquez l'adresse e-mail du destinataire." };
  if (canal === "courrier" && (!apres.nom?.trim() || !postalLines(apres.adresse ?? null))) {
    return { error: "Pour partir par la poste, indiquez le nom et l'adresse complète du destinataire." };
  }
  if (canal === "telephone" && !apres.telephone?.trim()) return { error: "Pour appeler, indiquez le numéro de téléphone du destinataire." };
  return { colonnes };
}

/**
 * Corrige le destinataire d'une lettre en préparation. Une lettre au courrier à poster dont le destinataire change en sort (de
 * nouveau « brouillon » : elle se remet au courrier une fois relue), comme toute lettre dont la façon de partir change. Une offre ne change que son adresse e-mail (ses questions
 * partent par e-mail). L'écriture ne prend que si la lettre est encore telle qu'elle a été lue.
 */
export async function corrigerDestinataire(
  supabase: Client,
  draftId: string,
  saisie: SaisieDestinataire,
): Promise<{ error?: string; message?: string; /** La formule d'appel de la lettre imprimée après correction : « Monsieur Dupont, » ou « Madame, Monsieur, ». */ formule?: string }> {
  if (!saisie || typeof saisie !== "object" || Array.isArray(saisie)) return { error: "Rien à corriger." };
  const { data: d, error } = await supabase
    .from("offer_drafts")
    .select("id, kind, status, channel, sent_at, send_error, updated_at, recipient_name, recipient_address, recipient_phone, recipient_email, recipient_civilite, projects(commune)")
    .eq("id", draftId)
    .maybeSingle();
  if (error) return { error: "Lecture de la lettre impossible : réessayez." };
  if (!d) return { error: "Lettre introuvable." };
  const auCourrier = d.kind === "prise_de_contact" && d.channel === "courrier" && d.status === "pret" && !d.sent_at;
  if (!auCourrier && !lettreACompleter(d)) return { error: "Cette lettre est partie : son destinataire ne se change plus." };
  if (d.kind === "offre" && Object.keys(saisie).some((k) => k !== "email")) return { error: "Pour une offre, seule l'adresse e-mail de l'adjudicateur se corrige." };
  const lu = validerDestinataire(saisie, d);
  if ("error" in lu) return { error: lu.error };
  const commune = (d.projects as { commune?: string | null } | null)?.commune;
  const formuleApres = () => {
    const nom = "recipient_name" in lu.colonnes ? lu.colonnes.recipient_name : d.recipient_name;
    const civ = "recipient_civilite" in lu.colonnes ? lu.colonnes.recipient_civilite : d.recipient_civilite;
    return d.kind === "prise_de_contact" ? { formule: formuleDAppel(nom, civ, commune ? [commune] : []) ?? "Madame, Monsieur," } : {};
  };
  if (Object.keys(lu.colonnes).length === 0) return { message: "Rien n'a changé.", ...formuleApres() };
  const sortDuCourrier = auCourrier;
  // Une autre façon de partir : la lettre repasse en brouillon, à relire (jamais au courrier à poster sans « Mettre à la
  // poste », ni « prête » pour un canal qu'on n'a pas relu).
  const changeDeCanal = "channel" in lu.colonnes && lu.colonnes.channel !== d.channel;
  // L'e-mail ouvert dans la messagerie partait à l'ancienne adresse : la marque tombe aussi quand seule l'adresse change.
  const changeDAdresse = "recipient_email" in lu.colonnes && (lu.colonnes.recipient_email ?? null) !== (d.recipient_email ?? null);
  const enBrouillon = sortDuCourrier || changeDeCanal;
  const { data: ecrit, error: ecritError } = await supabase
    .from("offer_drafts")
    // Une autre façon de partir : la marque « ouverte dans la messagerie » tombe dans la même écriture (sinon une lettre
    // passée par la poste n'arriverait jamais aux « Lettres à imprimer »).
    // Le destinataire corrigé à la main (20261116250000) : la marque dans la même écriture, effacement de l'e-mail compris (la
    // base y met son heure ; elle ne se remet jamais à vide) ; le report du matin ne touche plus jamais cette lettre.
    .update({
      ...lu.colonnes,
      ...(enBrouillon ? { status: "brouillon" } : {}),
      ...(changeDeCanal || changeDAdresse ? { ouverte_messagerie_le: null } : {}),
      destinataire_corrige_le: new Date().toISOString(),
    })
    .eq("id", draftId)
    .eq("updated_at", d.updated_at)
    .in("status", ["brouillon", "pret"])
    .is("sent_at", null)
    .select("id");
  // Un destinataire marqué « ne plus contacter » : le message de la base, tel quel (YZ020).
  if (ecritError) return { error: refusNePlusContacter(ecritError) ?? "Enregistrement impossible : réessayez." };
  if (!ecrit?.length) return { error: "La lettre a changé entre-temps : rechargez la page." };
  return {
    ...formuleApres(),
    message: sortDuCourrier
      ? "Destinataire corrigé. La lettre a quitté le courrier à poster : remettez-la au courrier une fois relue."
      : changeDeCanal && d.status === "pret"
        ? "Destinataire corrigé. La façon de partir a changé : la lettre est de nouveau à relire avant de partir."
        : "Destinataire corrigé.",
  };
}
