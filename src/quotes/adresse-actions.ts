import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";
import { adresseDeLApplication, devisOuvertsDepuis } from "./adresse-des-devis";
import { adresseDesLiens, domaineBranche, etatDeLAdresse, nettoyerDomaine, type ColonnesDomaine, type EtatAdresse } from "./domaine";
import { appelHttps, messageDEchec, verifierDomaine, type Appeleur } from "./verification-domaine";

// Adresse des devis d'une entreprise (carte de l'entreprise) : lire l'état, enregistrer le domaine, le vérifier. Logique des
// actions de src/app/(app)/_adresse-devis/actions.ts, qui fournissent la session et le rôle ; testée avec une base simulée.
// Tout membre lit l'état ; seuls les administrateurs enregistrent, retirent et vérifient (c'est l'adresse que voient les
// clients, comme les autres réglages de la vitrine). Le domaine s'écrit avec la session (règles d'accès de companies), la
// date de vérification avec la clé de service seulement, après une vérification réussie.

/** Ce que l'action sait de celui qui la lance. */
export type Contexte = { supabase: SupabaseClient<Database>; estAdmin: boolean };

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
  /** L'utilisateur peut-il enregistrer, retirer et vérifier ? (administrateur) */
  peutModifier: boolean;
  /** Pourquoi il ne peut pas (à afficher près du champ) ; null pour un administrateur. */
  phraseDroits: string | null;
};

/**
 * Résultat de chaque action : `adresse` dès qu'elle est lisible ; `error` ou `message` à montrer tels quels.
 * `avertissement` : rien n'a été enregistré ; montrer la phrase et proposer de confirmer (rappeler l'action avec
 * `{ confirme: true }`).
 */
export type ResultatAdresse = {
  adresse?: AdresseDesDevis;
  error?: string;
  message?: string;
  avertissement?: { phrase: string; devisOuverts: number };
};

/** Options d'enregistrement. */
export type OptionsEnregistrement = { confirme?: boolean };

export const ADMIN_SEULEMENT = "Seul un administrateur peut changer l'adresse des devis : c'est l'adresse que voient vos clients.";
const COLONNES = "quote_domain, quote_domain_verified_at";
const INTROUVABLE = "Entreprise introuvable.";
const ILLISIBLE = "L'adresse des devis n'a pas pu être lue. Réessayez.";

async function decrire(ctx: Contexte, ligne: ColonnesDomaine): Promise<AdresseDesDevis> {
  return {
    ...etatDeLAdresse(ligne),
    adresseDesLiens: adresseDesLiens(ligne, await adresseDeLApplication()),
    verifieeLe: domaineBranche(ligne) ? ligne.quote_domain_verified_at : null,
    peutModifier: ctx.estAdmin,
    phraseDroits: ctx.estAdmin ? null : ADMIN_SEULEMENT,
  };
}

/** Adresse des devis de l'entreprise lue avec la session ; une erreur en clair sinon. */
async function lireLigne(ctx: Contexte, companyId: string): Promise<{ ligne: ColonnesDomaine } | { error: string }> {
  if (!UUID_RE.test(String(companyId))) return { error: INTROUVABLE };
  const { data, error } = await ctx.supabase.from("companies").select(COLONNES).eq("id", companyId).maybeSingle();
  if (error) return { error: ILLISIBLE };
  return data ? { ligne: data } : { error: INTROUVABLE };
}

/** État de l'adresse des devis : pas de domaine, en attente, ou branché, avec la phrase à afficher et les droits. */
export async function lire(ctx: Contexte, companyId: string): Promise<ResultatAdresse> {
  const lu = await lireLigne(ctx, companyId);
  if ("error" in lu) return { error: lu.error };
  return { adresse: await decrire(ctx, lu.ligne) };
}

/**
 * Enregistre le domaine saisi (nettoyé : minuscules, sans « https:// » ni chemin). Vide : retire l'adresse. Refusé en clair :
 * un format faux, l'adresse de l'application, un domaine déjà pris par une autre entreprise. Si des devis encore ouverts
 * sont partis avec le domaine actuel, rend d'abord un avertissement qui les compte, sans rien écrire. Un nouveau domaine
 * n'est pas vérifié : les liens partent avec l'adresse de l'application jusqu'à « Vérifier ». `modifie` : la base a changé.
 */
export async function enregistrer(
  ctx: Contexte,
  companyId: string,
  domaine: string,
  options: OptionsEnregistrement = {},
): Promise<ResultatAdresse & { modifie?: boolean }> {
  const lu = await lireLigne(ctx, companyId);
  if ("error" in lu) return { error: lu.error };
  const actuelle = lu.ligne;
  const avec = async (r: ResultatAdresse) => ({ ...r, adresse: await decrire(ctx, actuelle) });
  if (!ctx.estAdmin) return avec({ error: ADMIN_SEULEMENT });

  const saisie = String(domaine ?? "").trim();
  let nouveau: string | null = null;
  const avertissements: string[] = [];
  if (saisie) {
    const propre = nettoyerDomaine(saisie);
    if ("error" in propre) return avec({ error: propre.error });
    nouveau = propre.domaine;
    if (propre.converti) {
      avertissements.push(`${propre.converti} s'écrit ${nouveau} sur internet : c'est cette forme qui sera enregistrée, et c'est elle qu'il faut ajouter chez l'hébergeur du domaine et sur Netlify.`);
    }
  }
  if (actuelle.quote_domain === nouveau) return avec({ message: "Rien n'a changé." });

  const pris = `${nouveau} est déjà l'adresse des devis d'une autre entreprise : choisissez-en une autre.`;
  const admin = createAdminClient();
  if (nouveau) {
    // Lu avec la clé de service : les règles d'accès peuvent cacher l'autre entreprise ou les anciens domaines.
    const [{ data: autre }, { data: ancien }] = await Promise.all([
      admin.from("companies").select("id").eq("quote_domain", nouveau).neq("id", companyId).limit(1),
      admin.from("company_quote_domains_anciens").select("company_id").eq("domaine", nouveau).neq("company_id", companyId).limit(1),
    ]);
    if (autre?.length || ancien?.length) return avec({ error: pris });
  }

  // Le domaine actuel est branché : les devis encore ouverts partis avec lui gardent ce lien. Ils continuent de marcher
  // (ancien domaine vérifié) tant que le domaine mène au site : on le dit, et on demande de confirmer.
  const branche = domaineBranche(actuelle);
  if (!options.confirme) {
    const ouverts = branche ? await devisOuvertsDepuis(companyId, actuelle.quote_domain_verified_at!, todayZurich()) : 0;
    if (ouverts > 0) {
      const devis = ouverts === 1 ? "1 devis encore ouvert est parti" : `${ouverts} devis encore ouverts sont partis`;
      avertissements.push(
        `${devis} avec ${branche}. Leurs liens continueront de marcher tant que ${branche} reste branché sur Netlify : ne retirez pas ce domaine de Netlify.`,
      );
    }
    if (avertissements.length > 0) {
      const suite = `Confirmez pour ${nouveau ? `enregistrer ${nouveau}` : "retirer l'adresse"}.`;
      return avec({ avertissement: { devisOuverts: ouverts, phrase: `${avertissements.join(" ")} ${suite}` } });
    }
  }

  const { data: enregistre, error } = await ctx.supabase.from("companies").update({ quote_domain: nouveau }).eq("id", companyId).select(COLONNES);
  if (error?.code === "23505") return avec({ error: pris });
  if (error?.code === "23514") return avec({ error: `La base refuse ${nouveau} : ce n'est pas un nom d'hôte valable, ou il est réservé à l'application.` });
  if (error) return avec({ error: "Enregistrement impossible. Réessayez." });
  if (!enregistre?.length) return { error: INTROUVABLE };
  let ligne = enregistre[0];
  // La base remet la date de vérification à nul quand le domaine change ; si elle ne l'a pas fait, le serveur s'en charge :
  // un nouveau domaine n'est jamais « branché » sans vérification.
  if (ligne.quote_domain_verified_at) {
    const { data: remis } = await admin.from("companies").update({ quote_domain_verified_at: null }).eq("id", companyId).eq("quote_domain", nouveau ?? "").select(COLONNES);
    ligne = remis?.[0] ?? { quote_domain: nouveau, quote_domain_verified_at: null };
  }
  const ancienBranche = branche ? ` Les liens déjà partis avec ${branche} continuent de marcher tant qu'il reste branché sur Netlify.` : "";
  return {
    modifie: true,
    adresse: await decrire(ctx, ligne),
    message:
      (nouveau
        ? `Adresse enregistrée. Quand ${nouveau} pointe vers le site et que le cadenas apparaît, cliquez sur « Vérifier ».`
        : "Adresse retirée : vos nouveaux liens partent avec l'adresse de l'application.") + ancienBranche,
  };
}

/**
 * Vérifie que le domaine enregistré mène bien à ce site (appel signé, src/quotes/verification-domaine.ts) ; seule une
 * réponse juste pose la date de vérification, et les liens partent alors avec ce domaine. Un échec ne change rien.
 */
export async function verifier(ctx: Contexte, companyId: string, appeler: Appeleur = appelHttps): Promise<ResultatAdresse & { modifie?: boolean }> {
  const lu = await lireLigne(ctx, companyId);
  if ("error" in lu) return { error: lu.error };
  const avec = async (r: ResultatAdresse) => ({ ...r, adresse: await decrire(ctx, lu.ligne) });
  if (!ctx.estAdmin) return avec({ error: ADMIN_SEULEMENT });
  const domaine = lu.ligne.quote_domain;
  if (!domaine) return avec({ error: "Indiquez d'abord l'adresse des devis, puis vérifiez-la." });
  const propre = nettoyerDomaine(domaine);
  if ("error" in propre || propre.domaine !== domaine) return avec({ error: "error" in propre ? propre.error : ILLISIBLE });

  const resultat = await verifierDomaine(domaine, appeler);
  if (!resultat.ok) return avec({ error: messageDEchec(domaine, resultat.raison) });

  // Seulement si le domaine n'a pas changé pendant la vérification.
  const { data: pose, error } = await createAdminClient()
    .from("companies")
    .update({ quote_domain_verified_at: new Date().toISOString() })
    .eq("id", companyId)
    .eq("quote_domain", domaine)
    .select(COLONNES);
  if (error || !pose?.length) return avec({ error: "La vérification a réussi, mais n'a pas pu être enregistrée : réessayez." });
  return { modifie: true, adresse: await decrire(ctx, pose[0]), message: `Branché : vos liens partent avec ${domaine}.` };
}
