import { headers } from "next/headers";
import { espaceDeLHote, hoteDeLaRequete, type EspaceDeLHote } from "@/lib/hotes";
import { siteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { adresseDesLiens, nettoyerDomaine } from "./domaine";

// Adresse des devis d'une entreprise, côté serveur : début des liens envoyés au client, et contrôle de l'hôte sur la page du
// client et ses fichiers. Tient si les colonnes quote_domain et quote_domain_verified_at manquent encore à la base : les liens
// partent alors avec l'adresse de l'application et un hôte client ne montre que la page neutre, jamais une page cassée.

/** Adresse de l'application : APP_URL en production, l'adresse de la requête en local (à défaut http://localhost:3000). */
export async function adresseDeLApplication() {
  return (await siteUrl()) || "http://localhost:3000";
}

/**
 * Début des liens d'un devis de cette entreprise pour le client : https://<son domaine> s'il est vérifié, sinon l'adresse de
 * l'application. Les liens pour l'équipe (e-mails internes, alertes, résumé) restent sur l'adresse de l'application.
 */
export async function debutDesLiensClient(companyId: string) {
  const repli = await adresseDeLApplication();
  try {
    const { data, error } = await createAdminClient().from("companies").select("quote_domain, quote_domain_verified_at").eq("id", companyId).maybeSingle();
    if (error) {
      console.error(`Entreprise ${companyId} : adresse des devis non lue, lien sur l'adresse de l'application`, error.message);
      return repli;
    }
    return adresseDesLiens(data, repli);
  } catch (e) {
    console.error(`Entreprise ${companyId} : adresse des devis non lue, lien sur l'adresse de l'application`, e);
    return repli;
  }
}

/** Espace de la requête en cours (hôte de l'application ou hôte client), lu dans ses en-têtes comme le proxy le lit. */
export async function espaceDeLaRequete(): Promise<EspaceDeLHote> {
  return espaceDeLHote(hoteDeLaRequete(await headers()));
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
    console.error(`Hôte ${hote} : entreprise non lue, page neutre`, e);
    return null;
  }
}

/**
 * Un devis de cette entreprise peut-il être montré, ou servir, sur l'hôte de la requête ? Sur un hôte de l'application :
 * toujours (les liens déjà envoyés continuent de marcher). Sur un hôte client : seulement si c'est l'adresse des devis
 * vérifiée de cette entreprise. `espace` : celui de la requête en cours, s'il n'est pas donné.
 */
export async function devisPermisIci(companyId: string, espace?: EspaceDeLHote): Promise<boolean> {
  const ici = espace ?? (await espaceDeLaRequete());
  if (ici.type === "application") return true;
  return (await entrepriseDuDomaine(ici.hote)) === companyId;
}
