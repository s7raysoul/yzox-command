import type { SupabaseClient } from "@supabase/supabase-js";
import { USER_AGENT } from "@/collectors/http";
import { SITN_WFS_URL, parseFeatures } from "@/collectors/ne-sitn";
import { PRICE_BUCKET } from "@/estimates/library";
import type { Database, Json } from "@/lib/database.types";
import { MAX_PLAN_BYTES, SITN_PLAN_NAME } from "./limits";

// Plan publié librement par le SITN (Neuchâtel, lien « doctype=plan » du WFS) : récupéré par le serveur pour un devis.
// Fair use du SITN : une requête WFS et un téléchargement par devis, sans nouvelle tentative. Le dossier SATAC (CAPTCHA)
// n'est jamais touché.

// Seul hôte accepté, pour le lien du plan comme pour une éventuelle redirection : celui du collecteur.
const SITN_ORIGIN = "https://sitn.ne.ch";
// Délais courts : la récupération se fait pendant la requête de création du devis.
const WFS_TIMEOUT_MS = 10_000;
const PLAN_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 2;

export const SITN_PLAN_UNAVAILABLE = "Le plan publié n'est plus disponible : déposez les plans vous-même.";
const SITN_DOWN = "Le SITN ne répond pas : déposez les plans vous-même, ou cochez à nouveau « Joindre le plan publié » plus tard.";
const SITN_TOO_BIG = "Le plan publié dépasse 50 Mo : déposez les plans vous-même.";

class PlanError extends Error {}

// Jour civil en Suisse (AAAA-MM-JJ), comparé à la fin de l'enquête.
const zurichDay = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Zurich" });

function isSitnUrl(url: URL) {
  return url.origin === SITN_ORIGIN && !url.username && !url.password;
}

/** Lien du plan contenu dans l'ancre HTML du WFS (lien_plan), seulement s'il pointe vers un plan sur l'hôte officiel. */
function planLink(anchor: unknown): URL | null {
  if (typeof anchor !== "string") return null;
  const href = anchor.match(/href="([^"]+)"/)?.[1]?.replace(/&amp;/g, "&");
  if (!href) return null;
  try {
    const url = new URL(href);
    return isSitnUrl(url) && url.pathname === "/satac_document" && url.searchParams.get("doctype") === "plan" ? url : null;
  } catch {
    return null;
  }
}

/**
 * Le plan publié du projet peut-il encore être récupéré ? Le lien enregistré à la collecte a expiré depuis : il ne sert qu'à
 * savoir qu'il y en avait un. Le WFS ne garde que les enquêtes en cours : une enquête close n'a plus de plan.
 */
export function hasPublishedPlan(project: { source: string; raw: Json | null; inquiry_end: string | null }) {
  const raw = project.raw as Record<string, unknown> | null;
  const open = !project.inquiry_end || project.inquiry_end >= zurichDay.format(new Date());
  return project.source === "ne_sitn" && open && planLink(raw?.lien_plan) !== null;
}

/** Lien du jour : les identifiants des liens du SITN changent chaque jour, on relit l'enquête dans le WFS. */
async function todayLink(instanceId: string) {
  const filter =
    '<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0"><fes:PropertyIsEqualTo>' +
    `<fes:ValueReference>instance_id</fes:ValueReference><fes:Literal>${instanceId}</fes:Literal>` +
    "</fes:PropertyIsEqualTo></fes:Filter>";
  const res = await fetch(`${SITN_WFS_URL}&FILTER=${encodeURIComponent(filter)}`, {
    headers: { "User-Agent": USER_AGENT },
    signal: AbortSignal.timeout(WFS_TIMEOUT_MS),
    cache: "no-store",
    redirect: "error",
  });
  if (!res.ok) throw new PlanError(res.status >= 500 || res.status === 429 ? SITN_DOWN : SITN_PLAN_UNAVAILABLE);
  // Recherche par identifiant même si le filtre était ignoré : l'enquête close ou sans plan n'y figure plus.
  const feature = parseFeatures(await res.text()).find((f) => String(f.instance_id) === instanceId);
  const link = planLink(feature?.lien_plan);
  if (!link) throw new PlanError(SITN_PLAN_UNAVAILABLE);
  return link;
}

/** Télécharge le plan : redirections suivies seulement sur l'hôte officiel, taille plafonnée pendant la lecture, signature PDF. */
async function download(link: URL) {
  const signal = AbortSignal.timeout(PLAN_TIMEOUT_MS);
  let current = link;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetch(current, { headers: { "User-Agent": USER_AGENT }, signal, cache: "no-store", redirect: "manual" });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel().catch(() => {});
      current = new URL(location, current);
      if (!isSitnUrl(current)) throw new PlanError(SITN_PLAN_UNAVAILABLE);
      continue;
    }
    if (!res.ok || !res.body) throw new PlanError(res.status >= 500 || res.status === 429 ? SITN_DOWN : SITN_PLAN_UNAVAILABLE);
    if (Number(res.headers.get("content-length")) > MAX_PLAN_BYTES) {
      await res.body.cancel().catch(() => {});
      throw new PlanError(SITN_TOO_BIG);
    }
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_PLAN_BYTES) {
        await reader.cancel().catch(() => {});
        throw new PlanError(SITN_TOO_BIG);
      }
      chunks.push(value);
    }
    const data = new Uint8Array(Buffer.concat(chunks));
    if (Buffer.from(data.subarray(0, 5)).toString("latin1") !== "%PDF-") throw new PlanError(SITN_PLAN_UNAVAILABLE);
    return data;
  }
  throw new PlanError(SITN_PLAN_UNAVAILABLE);
}

/**
 * Récupère le plan publié de l'enquête instanceId (source_ref du projet) et le dépose dans le dossier des plans du devis,
 * comme un plan déposé par l'utilisateur. Le dossier a déjà été vérifié par l'appelant. unavailable : le plan n'a pas pu
 * être obtenu du SITN (le formulaire décoche alors « Joindre le plan publié »).
 */
export async function storePublishedPlan(
  admin: SupabaseClient<Database>,
  folder: string,
  instanceId: string,
): Promise<{ error?: string; unavailable?: boolean }> {
  if (!/^\d{1,12}$/.test(instanceId)) return { error: SITN_PLAN_UNAVAILABLE, unavailable: true };
  let data: Uint8Array;
  try {
    data = await download(await todayLink(instanceId));
  } catch (e) {
    // Délai dépassé, réseau ou réponse illisible : le SITN est considéré comme injoignable.
    return { error: e instanceof PlanError ? e.message : SITN_DOWN, unavailable: true };
  }
  const { error } = await admin.storage
    .from(PRICE_BUCKET)
    .upload(`${folder}/${SITN_PLAN_NAME}`, data, { contentType: "application/pdf", upsert: true });
  return error ? { error: "Enregistrement du plan publié impossible : réessayez." } : {};
}
