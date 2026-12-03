// « next/… » n'est chargé qu'au moment de s'en servir, jamais en tête de fichier : ce module est aussi chargé par les tâches de
// fond de Netlify (netlify/functions, hors de Next), qui ne démarrent pas si un module de Next est importé au chargement
// (panne du 19.11.2026 ; src/jobs/fonctions-sans-next.test.ts le vérifie).
import { espaceDesEntetes, type EspaceDeLHote } from "@/lib/hotes";
import { siteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { adresseDesLiens, adresseDesLiensSansDomaineDe, nettoyerDomaine } from "./domaine";
import { pourLeJournal } from "@/lib/journal";

// Adresse des devis d'une entreprise, côté serveur : début des liens envoyés au client, et contrôle de l'hôte sur la page du
// client et ses fichiers. Tient si la migration manque encore (colonnes quote_domain et quote_domain_verified_at, table
// company_quote_domains_anciens) : les liens partent alors avec l'adresse de l'application, et sur un hôte client la page
// du devis reste la page neutre, sans erreur. Sans APP_URL, aucun lien ne part avec le domaine d'une entreprise.

/** Adresse de l'application : APP_URL en production, l'adresse de la requête en local (à défaut http://localhost:3000). */
export async function adresseDeLApplication() {
  return (await siteUrl()) || "http://localhost:3000";
}

/**
 * Adresse des liens quand l'entreprise n'a pas de domaine vérifié (src/quotes/domaine.ts, adresseDesLiensSansDomaineDe) :
 * LIENS_CLIENTS_URL si elle est retenue, sinon l'adresse du site chez l'hébergeur si elle est connue, sinon l'adresse de
 * l'application. Une valeur réglée mais refusée se dit au journal. Sert aux liens du client, et au lien pour l'équipe d'un
 * e-mail dont la réponse part chez le client (src/quotes/client-messages.ts).
 */
export async function adresseDesLiensSansDomaine() {
  const { adresse, refusee } = adresseDesLiensSansDomaineDe(process.env.LIENS_CLIENTS_URL, await adresseDeLApplication());
  if (refusee) console.error(`LIENS_CLIENTS_URL n'est pas retenue (il faut une adresse de l'application, en https, sans son nom) : les liens des clients partent avec ${adresse}`);
  return adresse;
}

/**
 * Début des liens d'un devis de cette entreprise pour le client : https://<son domaine> s'il est vérifié, sinon l'adresse
 * des liens sans domaine (LIENS_CLIENTS_URL, à défaut l'adresse du site chez l'hébergeur, à défaut l'adresse de
 * l'application). Les liens pour l'équipe (e-mails internes, alertes, résumé) restent sur l'adresse de l'application.
 */
export async function debutDesLiensClient(companyId: string) {
  const repli = await adresseDesLiensSansDomaine();
  try {
    const { data, error } = await createAdminClient().from("companies").select("quote_domain, quote_domain_verified_at").eq("id", companyId).maybeSingle();
    if (error) {
      console.error(`Entreprise ${companyId} : adresse des devis non lue, lien sur l'adresse des liens sans domaine`, error.message);
      return repli;
    }
    return adresseDesLiens(data, repli);
  } catch (e) {
    console.error(`Entreprise ${companyId} : adresse des devis non lue, lien sur l'adresse des liens sans domaine`, pourLeJournal(e));
    return repli;
  }
}

/** Espace de la requête en cours (hôte de l'application ou hôte client), lu dans ses en-têtes comme le proxy le lit. */
export async function espaceDeLaRequete(): Promise<EspaceDeLHote> {
  const { headers } = await import("next/headers");
  return espaceDesEntetes(await headers());
}

/** Entreprise dont cet hôte est l'adresse des devis vérifiée ; null sinon (colonnes absentes ou lecture en échec comprises). */
export async function entrepriseDuDomaine(hote: string): Promise<string | null> {
  const propre = nettoyerDomaine(hote);
  if (!("domaine" in propre) || propre.domaine !== hote) return null;
  try {
    const { data, error } = await createAdminClient()
      .from("companies")
      .select("id")
      .eq("quote_domain", hote)
      .not("quote_domain_verified_at", "is", null)
      .maybeSingle();
    if (error) {
      console.error(`Hôte ${hote} : entreprise non lue, page neutre`, error.message);
      return null;
    }
    return data?.id ?? null;
  } catch (e) {
    console.error(`Hôte ${hote} : entreprise non lue, page neutre`, pourLeJournal(e));
    return null;
  }
}

/**
 * Entreprise dont cet hôte a été une adresse des devis vérifiée (table company_quote_domains_anciens, écrite par la base
 * quand un domaine vérifié est changé ou retiré, lue par le serveur seulement) ; null sinon, table absente comprise.
 */
export async function entrepriseDUnAncienDomaine(hote: string): Promise<string | null> {
  try {
    const { data, error } = await createAdminClient().from("company_quote_domains_anciens").select("company_id").eq("domaine", hote).maybeSingle();
    if (error) {
      console.error(`Hôte ${hote} : anciens domaines non lus`, error.message);
      return null;
    }
    return data?.company_id ?? null;
  } catch (e) {
    console.error(`Hôte ${hote} : anciens domaines non lus`, pourLeJournal(e));
    return null;
  }
}

/**
 * Un devis de cette entreprise peut-il être montré, ou servir, sur l'hôte de la requête ? Sur un hôte de l'application :
 * toujours. Sur un hôte client : si c'est l'adresse des devis vérifiée de cette entreprise, ou un de ses anciens domaines
 * vérifiés (les liens déjà envoyés avec un domaine changé ou retiré continuent de marcher, tant que le domaine mène encore
 * au site). `espace` : celui de la requête en cours, s'il n'est pas donné.
 */
export async function devisPermisIci(companyId: string, espace?: EspaceDeLHote): Promise<boolean> {
  const ici = espace ?? (await espaceDeLaRequete());
  if (ici.type === "application") return true;
  if (ici.hote === null) return false;
  if ((await entrepriseDuDomaine(ici.hote)) === companyId) return true;
  return (await entrepriseDUnAncienDomaine(ici.hote)) === companyId;
}

/**
 * Devis encore ouverts de l'entreprise partis depuis `depuis` (date de vérification du domaine actuel) : envoyés par
 * e-mail ou par un lien, ni signés, ni perdus, encore valables. Approximation : le domaine du lien n'est pas gardé sur le
 * devis ; tout lien parti après la vérification est parti avec ce domaine. 0 si la lecture échoue.
 */
export async function devisOuvertsDepuis(companyId: string, depuis: string, aujourdhui: string): Promise<number> {
  const { count, error } = await createAdminClient()
    .from("quotes")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .eq("status", "done")
    .in("sent_channel", ["email", "lien"])
    .gte("sent_at", depuis)
    .is("accepted_at", null)
    .or("outcome.is.null,outcome.neq.perdu")
    .gte("accept_until", aujourdhui);
  if (error) console.error(`Entreprise ${companyId} : devis ouverts non comptés`, error.message);
  return count ?? 0;
}
