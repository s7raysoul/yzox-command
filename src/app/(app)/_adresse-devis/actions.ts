"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";
import { adresseDeLApplication } from "@/quotes/adresse-des-devis";
import { adresseDesLiens, domaineBranche, etatDeLAdresse, nettoyerDomaine, type ColonnesDomaine, type EtatAdresse } from "@/quotes/domaine";
import { messageDEchec, verifierDomaine } from "@/quotes/verification-domaine";

// Adresse des devis d'une entreprise (carte de l'entreprise) : lire l'état, enregistrer le domaine, le vérifier. Réservé aux
// membres de l'équipe connectés, comme les autres actions de la carte ; le domaine s'écrit avec la session (règles d'accès de
// companies), la date de vérification avec la clé de service seulement, après une vérification réussie.

/** État de l'adresse des devis, prêt à afficher. */
export type AdresseDesDevis = {
  /** « sans-domaine » : aucun domaine ; « en-attente » : domaine saisi, pas (encore) vérifié ; « branche » : vérifié. */
  etat: EtatAdresse;
  /** Domaine saisi (« devis.mon-entreprise.ch »), même non vérifié ; null sans domaine. */
  domaine: string | null;
  /** Phrase à afficher, en mots simples (« Branché : vos liens partent avec devis.mon-entreprise.ch. »). */
  phrase: string;
  /** Début des liens que le client reçoit aujourd'hui : « https://devis.mon-entreprise.ch », ou l'adresse de l'application. */
  adresseDesLiens: string;
  /** Date de la vérification réussie (ISO), pour un domaine branché ; null sinon. */
  verifieeLe: string | null;
};

/** Résultat de chaque action : `adresse` dès qu'elle est lisible, `error` ou `message` à montrer tel quel. */
export type ResultatAdresse = { adresse?: AdresseDesDevis; error?: string; message?: string };

const COLONNES = "quote_domain, quote_domain_verified_at";
const INTROUVABLE = "Entreprise introuvable.";
const ILLISIBLE = "L'adresse des devis n'a pas pu être lue. Réessayez.";

async function decrire(ligne: ColonnesDomaine): Promise<AdresseDesDevis> {
  return {
    ...etatDeLAdresse(ligne),
    adresseDesLiens: adresseDesLiens(ligne, await adresseDeLApplication()),
    verifieeLe: domaineBranche(ligne) ? ligne.quote_domain_verified_at : null,
  };
}

function revalider(companyId: string) {
  revalidatePath(`/carte-entreprise/${companyId}`);
  revalidatePath(`/entreprises/${companyId}`);
}

/** Adresse des devis de l'entreprise lue avec la session du membre ; une erreur en clair sinon. */
async function lire(companyId: string): Promise<{ ligne: ColonnesDomaine } | { error: string }> {
  if (!UUID_RE.test(String(companyId))) return { error: INTROUVABLE };
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("companies").select(COLONNES).eq("id", companyId).maybeSingle();
  if (error) return { error: ILLISIBLE };
  return data ? { ligne: data } : { error: INTROUVABLE };
}

/** État de l'adresse des devis de l'entreprise : pas de domaine, en attente, ou branché, avec la phrase à afficher. */
export async function lireAdresseDesDevis(companyId: string): Promise<ResultatAdresse> {
  const lu = await lire(companyId);
  if ("error" in lu) return { error: lu.error };
  return { adresse: await decrire(lu.ligne) };
}

/**
 * Enregistre le domaine saisi (nettoyé : minuscules, sans « https:// » ni chemin). Vide : retire l'adresse. Refusé en clair :
 * un format faux, l'adresse de l'application, un domaine déjà pris par une autre entreprise. Un nouveau domaine n'est pas
 * vérifié : les liens partent avec l'adresse de l'application jusqu'à « Vérifier ».
 */
export async function enregistrerAdresseDesDevis(companyId: string, domaine: string): Promise<ResultatAdresse> {
  const lu = await lire(companyId);
  if ("error" in lu) return { error: lu.error };
  const saisie = String(domaine ?? "").trim();
  let nouveau: string | null = null;
  if (saisie) {
    const propre = nettoyerDomaine(saisie);
    if ("error" in propre) return { error: propre.error, adresse: await decrire(lu.ligne) };
    nouveau = propre.domaine;
  }
  if (lu.ligne.quote_domain === nouveau) return { adresse: await decrire(lu.ligne), message: "Rien n'a changé." };

  const pris = `${nouveau} est déjà l'adresse des devis d'une autre entreprise : choisissez-en une autre.`;
  const admin = createAdminClient();
  if (nouveau) {
    // Lu avec la clé de service : les règles d'accès peuvent cacher l'autre entreprise ; seul un oui ou un non en sort.
    const { data: autre } = await admin.from("companies").select("id").eq("quote_domain", nouveau).neq("id", companyId).limit(1);
    if (autre?.length) return { error: pris, adresse: await decrire(lu.ligne) };
  }

  const { supabase } = await requireUser();
  const { data: enregistre, error } = await supabase.from("companies").update({ quote_domain: nouveau }).eq("id", companyId).select(COLONNES);
  if (error?.code === "23505") return { error: pris, adresse: await decrire(lu.ligne) };
  if (error) return { error: "Enregistrement impossible. Réessayez.", adresse: await decrire(lu.ligne) };
  if (!enregistre?.length) return { error: INTROUVABLE };
  let ligne = enregistre[0];
  // La base remet la date de vérification à nul quand le domaine change ; si elle ne l'a pas fait, le serveur s'en charge :
  // un nouveau domaine n'est jamais « branché » sans vérification.
  if (ligne.quote_domain_verified_at) {
    const { data: remis } = await admin.from("companies").update({ quote_domain_verified_at: null }).eq("id", companyId).eq("quote_domain", nouveau ?? "").select(COLONNES);
    ligne = remis?.[0] ?? { quote_domain: nouveau, quote_domain_verified_at: null };
  }

  revalider(companyId);
  return {
    adresse: await decrire(ligne),
    message: nouveau
      ? `Adresse enregistrée. Quand ${nouveau} pointe vers le site et que le cadenas apparaît, cliquez sur « Vérifier ».`
      : "Adresse retirée : vos liens partent avec l'adresse de l'application.",
  };
}

/**
 * Vérifie que le domaine enregistré mène bien à ce site (appel signé, src/quotes/verification-domaine.ts) ; seule une
 * réponse juste pose la date de vérification, et les liens partent alors avec ce domaine. Un échec ne change rien.
 */
export async function verifierAdresseDesDevis(companyId: string): Promise<ResultatAdresse> {
  const lu = await lire(companyId);
  if ("error" in lu) return { error: lu.error };
  const domaine = lu.ligne.quote_domain;
  if (!domaine) return { error: "Indiquez d'abord l'adresse des devis, puis vérifiez-la.", adresse: await decrire(lu.ligne) };
  const propre = nettoyerDomaine(domaine);
  if ("error" in propre || propre.domaine !== domaine) return { error: "error" in propre ? propre.error : ILLISIBLE, adresse: await decrire(lu.ligne) };

  const resultat = await verifierDomaine(domaine);
  if (!resultat.ok) return { error: messageDEchec(domaine, resultat.raison), adresse: await decrire(lu.ligne) };

  // Seulement si le domaine n'a pas changé pendant la vérification.
  const { data: pose, error } = await createAdminClient()
    .from("companies")
    .update({ quote_domain_verified_at: new Date().toISOString() })
    .eq("id", companyId)
    .eq("quote_domain", domaine)
    .select(COLONNES);
  if (error || !pose?.length) return { error: "La vérification a réussi, mais n'a pas pu être enregistrée : réessayez.", adresse: await decrire(lu.ligne) };

  revalider(companyId);
  return { adresse: await decrire(pose[0]), message: `Branché : vos liens partent avec ${domaine}.` };
}
