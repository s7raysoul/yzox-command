"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { requireUser } from "@/lib/auth";
import { refusHorsEquipe } from "@/lib/equipe";
import { createAdminClient } from "@/lib/supabase/admin";
import { pushConfigured, sendPush } from "@/push/send";
import { NOM_APPLICATION } from "@/brand/nom";

type ActionState = { error?: string; message?: string };
type Subscription = { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };

const NOT_CONFIGURED = "Les alertes ne sont pas configurées sur ce site.";
// Le serveur envoie à l'adresse donnée par le navigateur : seulement celles des services d'envoi connus.
const PUSH_HOSTS = ["fcm.googleapis.com", "android.googleapis.com", "push.services.mozilla.com", "push.apple.com", "notify.windows.com"];
const KEY_RE = /^[A-Za-z0-9_-]+={0,2}$/;

function checkEndpoint(value: unknown) {
  if (typeof value !== "string" || value.length > 2000) return null;
  try {
    const url = new URL(value);
    const known = PUSH_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`));
    return url.protocol === "https:" && known ? value : null;
  } catch {
    return null;
  }
}

/** Abonnement de cet appareil : remplace celui que le navigateur avait peut-être déjà (même adresse, autre compte). */
export async function savePushSubscription(subscription: Subscription): Promise<ActionState> {
  const { supabase, user } = await requireUser();
  if (!pushConfigured()) return { error: NOT_CONFIGURED };

  const endpoint = checkEndpoint(subscription?.endpoint);
  const { p256dh, auth } = subscription?.keys ?? {};
  if (
    !endpoint ||
    typeof p256dh !== "string" ||
    typeof auth !== "string" ||
    !KEY_RE.test(p256dh) ||
    !KEY_RE.test(auth) ||
    p256dh.length > 200 ||
    auth.length > 100
  ) {
    return { error: "Ce navigateur a renvoyé un abonnement inutilisable. Réessayez." };
  }

  // L'adresse identifie le navigateur : un abonnement laissé par un autre compte sur le même appareil (invisible
  // pour vous) est retiré avec la clé de service, puis le vôtre est enregistré avec vos droits. Un compte hors de l'équipe
  // ne retire rien (son enregistrement serait de toute façon refusé par la base).
  const refus = await refusHorsEquipe(supabase, user.id);
  if (refus) return { error: refus };
  const { error: cleanupError } = await createAdminClient().from("push_subscriptions").delete().eq("endpoint", endpoint);
  if (cleanupError) return { error: "Enregistrement impossible. Réessayez." };
  const userAgent = (await headers()).get("user-agent")?.slice(0, 500) ?? null;
  const { error } = await supabase.from("push_subscriptions").insert({ user_id: user.id, endpoint, p256dh, auth, user_agent: userAgent });
  if (error) return { error: "Enregistrement impossible. Réessayez." };

  revalidatePath("/parametres");
  return { message: "Alertes activées sur cet appareil." };
}

export async function deletePushSubscription(endpoint: string): Promise<ActionState> {
  const { supabase } = await requireUser();
  if (typeof endpoint !== "string" || endpoint.length > 2000) return { error: "Abonnement introuvable." };

  // Règles de la table : seuls vos propres abonnements sont supprimés.
  const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  if (error) return { error: "Désactivation impossible. Réessayez." };

  revalidatePath("/parametres");
  return { message: "Alertes désactivées sur cet appareil." };
}

/** Alerte de test vers cet appareil seulement (abonnement lu avec vos droits, donc forcément le vôtre). */
export async function sendTestAlert(endpoint: string): Promise<ActionState> {
  const { supabase } = await requireUser();
  if (!pushConfigured()) return { error: NOT_CONFIGURED };
  if (typeof endpoint !== "string" || endpoint.length > 2000) return { error: "Abonnement introuvable." };

  const { data: target } = await supabase.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("endpoint", endpoint).maybeSingle();
  if (!target) return { error: "Cet appareil n'est plus abonné : activez de nouveau les alertes." };

  const result = await sendPush(
    createAdminClient(),
    [target],
    { title: NOM_APPLICATION, body: "Alerte de test : les alertes arrivent bien sur cet appareil.", url: "/parametres", tag: "test" },
    { ttl: 600 },
  );
  if (result.removed > 0) {
    revalidatePath("/parametres");
    return { error: "Cet abonnement a expiré : activez de nouveau les alertes." };
  }
  if (result.sent === 0) return { error: "Envoi impossible. Réessayez dans un instant." };
  return { message: "Alerte de test envoyée : elle arrive dans quelques secondes." };
}
