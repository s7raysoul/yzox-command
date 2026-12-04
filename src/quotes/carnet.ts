import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { isEmail, UUID_RE } from "@/lib/validation";
import { phraseDuRefus } from "./refus-de-la-base";

// Carnet de clients (deuxième vague du lot 5, formes-base.md section e) : un carnet pour toute l'équipe, chaque devis gardant
// sa seule entreprise. Rien n'est rapproché d'office : un devis existant dont le client n'est qu'un texte reste tel quel,
// jusqu'à ce que le patron le rattache. Aucune donnée inventée : une fiche ne naît que de ce que le patron tape ou d'un
// architecte déjà connu.

type Client = SupabaseClient<Database>;

export const SORTES_DE_CLIENT = ["particulier", "regie", "architecte", "entreprise", "autre"] as const;
export type SorteDeClient = (typeof SORTES_DE_CLIENT)[number];

export type FicheDuCarnet = { id: string; name: string; email: string | null; phone: string | null; address: string | null; kind: string | null };
export type ArchitecteConnu = { id: string; name: string; email: string | null; phone: string | null; address: string | null };

export type ClientSaisi = { name?: string; email?: string; phone?: string; address?: string; kind?: string; notes?: string };

const PAGE = 1000;
const MAX = 10_000;

function plat(texte: string | null | undefined) {
  return (texte ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr-CH").replace(/\s+/g, " ").trim();
}

function chiffres(texte: string | null | undefined) {
  return (texte ?? "").replace(/\D/g, "");
}

/**
 * Les fiches qui répondent au texte tapé (au moins 2 caractères) : chaque mot dans le nom, l'e-mail ou l'adresse, sans
 * accents ni majuscules ; ou les chiffres d'un téléphone. Les noms qui commencent par le texte d'abord. Module pur.
 */
export function meilleursClients<T extends { name: string; email: string | null; phone: string | null; address: string | null }>(items: T[], texte: string, limite = 8): T[] {
  const cherche = plat(texte);
  if (cherche.length < 2) return [];
  const mots = cherche.split(" ");
  const tel = chiffres(texte);
  const n = Math.min(Math.max(Math.trunc(limite) || 8, 1), 20);
  return items
    .map((item) => ({ item, nom: plat(item.name), tout: `${plat(item.name)} ${plat(item.email)} ${plat(item.address)}` }))
    .filter(({ item, tout }) => mots.every((m) => tout.includes(m)) || (tel.length >= 4 && chiffres(item.phone).includes(tel)))
    .sort((a, b) => Number(b.nom.startsWith(cherche)) - Number(a.nom.startsWith(cherche)) || a.nom.localeCompare(b.nom, "fr-CH"))
    .slice(0, n)
    .map(({ item }) => item);
}

/** Contrôle d'une fiche tapée ; `partiel` : une modification, où une clé absente ne change rien. */
export type FicheSaisie = { name?: string; email?: string | null; phone?: string | null; address?: string | null; notes?: string | null; kind?: string | null };

export function lireClientSaisi(input: ClientSaisi, partiel = false): { error: string } | { fiche: FicheSaisie } {
  const t = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : undefined);
  const name = t(input?.name)?.replace(/\s+/g, " ");
  const email = t(input?.email);
  const phone = t(input?.phone)?.replace(/\s+/g, " ");
  const address = t(input?.address);
  const notes = t(input?.notes);
  const kind = t(input?.kind);
  if (!partiel || name !== undefined) {
    if (!name) return { error: "Indiquez le nom du client." };
    if (name.length > 200) return { error: "Le nom est trop long (200 caractères au maximum)." };
  }
  if (email && (email.length > 320 || !isEmail(email))) return { error: "L'e-mail n'est pas valide." };
  if (phone && (phone.length < 3 || phone.length > 40 || !/\d/.test(phone))) return { error: "Numéro de téléphone non valable." };
  if (address && address.length > 500) return { error: "L'adresse est trop longue (500 caractères au maximum)." };
  if (notes && notes.length > 2000) return { error: "Les notes sont trop longues (2000 caractères au maximum)." };
  if (kind && !(SORTES_DE_CLIENT as readonly string[]).includes(kind)) return { error: "Sorte de client inconnue." };
  const champ = (v: string | undefined) => (v === undefined ? undefined : v || null);
  const fiche: FicheSaisie = {};
  if (name !== undefined) fiche.name = name;
  for (const [cle, valeur] of [["email", email], ["phone", phone], ["address", address], ["notes", notes], ["kind", kind]] as const) {
    if (valeur !== undefined) fiche[cle] = champ(valeur);
  }
  return { fiche };
}

async function toutLire<T>(lire: (de: number, a: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const lignes: T[] = [];
  for (let de = 0; de < MAX; de += PAGE) {
    const { data, error } = await lire(de, de + PAGE - 1);
    if (error || !data) break;
    lignes.push(...data);
    if (data.length < PAGE) break;
  }
  return lignes;
}

/** Recherche pendant la frappe : les fiches du carnet, puis les architectes connus pas encore repris (lecture seule). */
export async function chercherClients(supabase: Client, texte: string, limite = 8): Promise<{ clients: FicheDuCarnet[]; architectes: ArchitecteConnu[] }> {
  if (typeof texte !== "string" || plat(texte).length < 2) return { clients: [], architectes: [] };
  const [clients, architectes] = await Promise.all([
    toutLire<FicheDuCarnet & { architect_id: string | null }>((de, a) =>
      supabase.from("clients").select("id, name, email, phone, address, kind, architect_id").order("id").range(de, a),
    ),
    // « Ne plus contacter » : un architecte marqué n'est plus proposé comme client (décision de l'orchestrateur, 4.12.2026).
    toutLire<ArchitecteConnu>((de, a) => supabase.from("architects").select("id, name, email, phone, address").eq("ne_plus_contacter", false).order("id").range(de, a)),
  ]);
  const repris = new Set(clients.flatMap((c) => (c.architect_id ? [c.architect_id] : [])));
  return {
    clients: meilleursClients(clients, texte.slice(0, 200), limite).map(({ id, name, email, phone, address, kind }) => ({ id, name, email, phone, address, kind })),
    architectes: meilleursClients(architectes.filter((a) => !repris.has(a.id)), texte.slice(0, 200), limite),
  };
}

/** Nouvelle fiche, tapée par le patron (en créant un devis ou depuis le carnet). */
export async function creerClient(supabase: Client, userId: string, input: ClientSaisi): Promise<{ error: string } | { clientId: string }> {
  const lu = lireClientSaisi(input);
  if ("error" in lu) return { error: lu.error };
  const { data, error } = await supabase
    .from("clients")
    .insert({ ...lu.fiche, name: lu.fiche.name!, created_by: userId })
    .select("id")
    .single();
  if (error || !data) return { error: "Enregistrement du client impossible. Réessayez." };
  return { clientId: data.id };
}

/** Modifie une fiche ; les devis déjà faits gardent le client tel qu'il l'a reçu (quotes.client_*). */
export async function modifierClient(supabase: Client, clientId: string, input: ClientSaisi): Promise<{ error?: string }> {
  if (!UUID_RE.test(clientId)) return { error: "Client introuvable." };
  const lu = lireClientSaisi(input, true);
  if ("error" in lu) return { error: lu.error };
  if (Object.keys(lu.fiche).length === 0) return {};
  const { data, error } = await supabase.from("clients").update(lu.fiche).eq("id", clientId).select("id");
  if (error) return { error: "Enregistrement impossible. Réessayez." };
  return data?.length ? {} : { error: "Client introuvable." };
}

/** Reprend un architecte du carnet des architectes comme client (une seule fois : la fiche existante est rendue sinon). */
export async function reprendreArchitecte(supabase: Client, userId: string, architectId: string): Promise<{ error: string } | { clientId: string }> {
  if (!UUID_RE.test(architectId)) return { error: "Architecte introuvable." };
  const { data: deja } = await supabase.from("clients").select("id").eq("architect_id", architectId).maybeSingle();
  if (deja) return { clientId: deja.id };
  const { data: architecte } = await supabase.from("architects").select("id, name, email, phone, address, ne_plus_contacter").eq("id", architectId).maybeSingle();
  if (!architecte) return { error: "Architecte introuvable." };
  if (architecte.ne_plus_contacter) return { error: "Cet architecte a demandé à ne plus être contacté : il n'est pas repris comme client." };
  const { data, error } = await supabase
    .from("clients")
    .insert({
      name: architecte.name.slice(0, 200),
      email: isEmail(architecte.email) ? architecte.email : null,
      phone: architecte.phone && architecte.phone.length >= 3 && architecte.phone.length <= 40 ? architecte.phone : null,
      address: architecte.address?.slice(0, 500) || null,
      kind: "architecte",
      architect_id: architecte.id,
      created_by: userId,
    })
    .select("id")
    .single();
  if (error || !data) return { error: "Enregistrement du client impossible. Réessayez." };
  return { clientId: data.id };
}

/** La fiche d'un client et ses devis (ceux rattachés au carnet), de l'entreprise choisie ou de toutes. */
export async function lireFicheClient(supabase: Client, clientId: string, companyId: string | null = null) {
  if (!UUID_RE.test(clientId) || (companyId !== null && !UUID_RE.test(companyId))) return null;
  const { data: client } = await supabase
    .from("clients")
    .select("id, name, email, phone, address, kind, notes, architect_id, created_at")
    .eq("id", clientId)
    .maybeSingle();
  if (!client) return null;
  let query = supabase
    .from("quotes")
    .select("id, company_id, number, title, status, created_at, sent_at, accepted_at, outcome, total, accepted_net")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (companyId) query = query.eq("company_id", companyId);
  const { data: devis } = await query;
  return { client, devis: devis ?? [] };
}

/**
 * Rattache un devis à une fiche du carnet, sans rien changer à ce que le client a reçu (quotes.client_* restent) : permis
 * aussi pour un devis signé (formes-base.md, e).
 */
export async function rattacherAuCarnet(supabase: Client, quoteId: string, clientId: string): Promise<{ error?: string; companyId?: string }> {
  if (!UUID_RE.test(quoteId) || !UUID_RE.test(clientId)) return { error: "Devis ou client introuvable." };
  const { data: client } = await supabase.from("clients").select("id").eq("id", clientId).maybeSingle();
  if (!client) return { error: "Client introuvable." };
  const { data, error } = await supabase.from("quotes").update({ client_id: clientId }).eq("id", quoteId).is("client_id", null).select("company_id");
  if (error) return { error: phraseDuRefus(error) ?? "Enregistrement impossible. Réessayez." };
  if (!data?.length) return { error: "Ce devis est déjà rattaché à un client, ou introuvable." };
  return { companyId: data[0].company_id };
}

/**
 * Un nom tapé en créant un devis entre au carnet (décision du patron du 17.11.2026 ; case cochée d'avance à l'écran,
 * décochable) : la même règle pour le devis vide et pour « Partir des plans ». `auCarnet` : la case ; sans fiche choisie
 * (`clientId`) ni fiche déjà saisie (`nouveauClient`), le nom tapé (et ses coordonnées) devient la fiche à créer.
 */
export function clientACreer(input: {
  clientId?: string | null;
  nouveauClient?: ClientSaisi | null;
  auCarnet?: boolean;
  clientName?: string;
  clientEmail?: string;
  clientPhone?: string;
  clientAddress?: string;
}): ClientSaisi | null {
  if (input.clientId || input.nouveauClient) return input.nouveauClient ?? null;
  const name = String(input.clientName ?? "").replace(/\s+/g, " ").trim();
  if (input.auCarnet !== true || !name) return null;
  const champ = (v: unknown) => String(v ?? "").trim() || undefined;
  return { name, email: champ(input.clientEmail), phone: champ(input.clientPhone), address: champ(input.clientAddress) };
}

/** Le téléphone réduit à ses chiffres, l'indicatif suisse ramené au 0 (« +41 79 123 45 67 » = « 079 123 45 67 »). */
export function telephoneComparable(texte: string | null | undefined): string {
  const c = chiffres(texte);
  if (c.startsWith("0041")) return `0${c.slice(4)}`;
  if (c.startsWith("41") && c.length === 11) return `0${c.slice(2)}`;
  return c;
}

/**
 * Règle des doublons du carnet (décision du 17.11.2026) : une fiche du même nom (sans tenir compte des majuscules, des
 * accents ni des espaces) est la même personne seulement si l'e-mail concorde (sans les majuscules) ou si le téléphone
 * concorde (mêmes chiffres, +41 = 0) ; un nom seul ne suffit pas (deux « Dupont » peuvent exister) : une nouvelle fiche.
 * Rend la première fiche qui concorde, ou null.
 */
export function ficheQuiConcorde<T extends { id: string; name: string; email: string | null; phone: string | null }>(fiches: T[], saisie: FicheSaisie): T | null {
  const nom = plat(saisie.name);
  if (!nom) return null;
  const email = (saisie.email ?? "").trim().toLowerCase();
  const tel = telephoneComparable(saisie.phone);
  return (
    fiches.find(
      (f) =>
        plat(f.name) === nom &&
        ((email !== "" && (f.email ?? "").trim().toLowerCase() === email) || (tel.length >= 6 && telephoneComparable(f.phone) === tel)),
    ) ?? null
  );
}

/** Le client d'un nouveau devis, préparé sans rien écrire (avant les contrôles) : une fiche choisie, ou une fiche à poser. */
export type ClientPrepare = { clientId: string; fiche: FicheDuDevis } | { aPoser: FicheSaisie };
type FicheDuDevis = { name: string; email: string | null; phone: string | null; address: string | null };

/**
 * Première moitié, sans écriture : la fiche choisie (`clientId`) est lue ; une fiche à créer (`nouveauClient`) est
 * seulement contrôlée. null : aucun client du carnet (le client reste un texte).
 */
export async function preparerClientDuDevis(
  supabase: Client,
  input: { clientId?: string | null; nouveauClient?: ClientSaisi | null },
): Promise<{ error: string } | ClientPrepare | null> {
  if (input.nouveauClient) {
    const lu = lireClientSaisi(input.nouveauClient);
    return "error" in lu ? { error: lu.error } : { aPoser: lu.fiche };
  }
  if (!input.clientId) return null;
  if (!UUID_RE.test(input.clientId)) return { error: "Client introuvable." };
  const { data: fiche } = await supabase.from("clients").select("name, email, phone, address").eq("id", input.clientId).maybeSingle();
  if (!fiche) return { error: "Client introuvable." };
  return { clientId: input.clientId, fiche };
}

/**
 * Seconde moitié, après tous les contrôles, juste avant d'écrire le devis : la fiche à poser réutilise une fiche qui
 * concorde (ficheQuiConcorde) ou est créée. `cree` : créée ici (à retirer si le devis ne s'écrit pas).
 */
export async function poserClientDuDevis(
  supabase: Client,
  userId: string,
  prepare: ClientPrepare,
): Promise<{ error: string } | { clientId: string; fiche: FicheDuDevis; cree: boolean }> {
  if ("clientId" in prepare) return { ...prepare, cree: false };
  const fiches = await toutLire<{ id: string; name: string; email: string | null; phone: string | null; address: string | null }>((de, a) =>
    supabase.from("clients").select("id, name, email, phone, address").order("id").range(de, a),
  );
  const meme = ficheQuiConcorde(fiches, prepare.aPoser);
  if (meme) return { clientId: meme.id, fiche: { name: meme.name, email: meme.email, phone: meme.phone, address: meme.address }, cree: false };
  const cree = await creerClient(supabase, userId, prepare.aPoser as ClientSaisi);
  if ("error" in cree) return cree;
  const f = prepare.aPoser;
  return { clientId: cree.clientId, fiche: { name: f.name!, email: f.email ?? null, phone: f.phone ?? null, address: f.address ?? null }, cree: true };
}

/** Une fiche créée pour un devis qui ne s'est pas écrit : retirée, pour ne jamais laisser une fiche orpheline. */
export async function retirerFicheCreee(supabase: Client, clientId: string) {
  const { error } = await supabase.from("clients").delete().eq("id", clientId);
  if (error) console.error(`Carnet : fiche ${clientId} créée pour un devis qui ne s'est pas écrit, non retirée`, error.message);
}

/**
 * Le client d'un nouveau devis en un geste (préparé puis posé) ; pour les appels qui n'ont pas de contrôles entre les deux.
 */
export async function clientPourLeDevis(
  supabase: Client,
  userId: string,
  input: { clientId?: string | null; nouveauClient?: ClientSaisi | null },
): Promise<{ error: string } | { clientId: string; fiche: FicheDuDevis } | null> {
  const prepare = await preparerClientDuDevis(supabase, input);
  if (!prepare || "error" in prepare) return prepare;
  const pose = await poserClientDuDevis(supabase, userId, prepare);
  if ("error" in pose) return pose;
  return { clientId: pose.clientId, fiche: pose.fiche };
}
