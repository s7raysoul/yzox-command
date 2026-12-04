"use server";

import { revalidatePath } from "next/cache";
import { lireFormulaireAjout, lireReponseAjout, validerAjout, type ErreursAjout, type FicheExistante } from "@/architects/ajout";
import { estUnCanton, nomDuCanton } from "@/architects/cantons";
import { adresseDuCarnet, argumentsDeRecherche, ficheDepuisLaListe, lieuDeLaFiche, lireFiltres, lireReponseChercher, type Fiche, type Filtres } from "@/architects/carnet";
import { searchKey } from "@/architects/normalize";
import { enregistrerPropositions, localitesSuisses } from "@/architects/coordonnees";
import { REPONSE_MAX, propositionsDuTexte, texteColle } from "@/architects/reponse-assistant";
import { REPORT_RATE, phraseCorriges, reporterLEmail } from "@/architects/recipients";
import { isSafePublicUrl } from "@/architects/safe-url";
import { adresseApresAjout, ajouterDepuisLeRegistre, cleDuRegistre, lancerApresAjout, raisonDuRegistre, type Lancement, type RaisonPasDeRecherche } from "@/architects/annuaire";
import { PLAFOND_ATTEINT, lireBudget } from "@/architects/plafond";
import { chercherAuRegistre, entrepriseParUid, nomSansMention } from "@/architects/registre";
import { requireUser } from "@/lib/auth";
import { refusHorsEquipe } from "@/lib/equipe";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE, isEmail } from "@/lib/validation";
import { startArchitectSearch } from "../jobs-actions";

type FormState = { error?: string; message?: string } | null;

/**
 * Corrige à la main l'e-mail, le site, le téléphone et l'adresse d'une fiche, puis complète ses brouillons sans destinataire
 * (jamais pour une fiche « ne plus contacter »). Un e-mail ou un téléphone saisi à la main remplace la source trouvée par la
 * recherche (confiance « manuel », plus de page source).
 */
export async function updateArchitect(architectId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(architectId)) return { error: "Architecte introuvable." };

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (email && !isEmail(email)) return { error: "L'adresse e-mail n'est pas valide." };
  const rawWebsite = String(formData.get("website") ?? "").trim();
  // « www.bureau.ch » est accepté : on ajoute https://.
  const website = rawWebsite && !/^https?:\/\//i.test(rawWebsite) ? `https://${rawWebsite}` : rawWebsite;
  if (website && !isSafePublicUrl(website)) return { error: "Le site web doit être une adresse internet valide (https://…)." };
  const phone = String(formData.get("phone") ?? "").trim();
  if (phone.length > 40) return { error: "Le numéro de téléphone est trop long (40 caractères au maximum)." };
  // L'adresse n'est écrite que si le formulaire l'envoie (le canton déduit la suit, sauf un canton choisi à la main).
  const avecAdresse = formData.has("address");
  const address = String(formData.get("address") ?? "").replace(/\s+/g, " ").trim();
  if (address.length > 300) return { error: "L'adresse est trop longue (300 caractères au maximum)." };

  const { data: current } = await supabase.from("architects").select("email, phone, ne_plus_contacter").eq("id", architectId).maybeSingle();
  if (!current) return { error: "Architecte introuvable." };

  const { error } = await supabase
    .from("architects")
    .update({
      email: email || null,
      website: website || null,
      phone: phone || null,
      ...(avecAdresse ? { address: address || null } : {}),
      // Un e-mail saisi à la main remplace la source trouvée par la recherche.
      ...(email !== (current.email ?? "") ? { email_source_url: null, email_confidence: email ? "manuel" : null } : {}),
      ...(phone !== (current.phone ?? "") ? { phone_source_url: null, phone_confidence: phone ? "manuel" : null } : {}),
    })
    .eq("id", architectId);
  if (error) return { error: "Enregistrement impossible." };

  // L'e-mail est enregistré : un report raté dans les lettres ne fait pas planter la page, il est dit (refait au matin).
  const { filled, corriges, rate } = email && !current.ne_plus_contacter ? await reporterLEmail(supabase, architectId) : { filled: 0, corriges: 0, rate: false };
  revalidatePath(`/architectes/${architectId}`);
  revalidatePath("/architectes");
  // Les lettres complétées : « Vos lettres et offres » et le compte de l'accueil.
  if (filled > 0) for (const path of ["/lettres-et-offres", "/"]) revalidatePath(path);
  if (rate) return { message: REPORT_RATE };
  const completes = filled > 0 ? `${filled} lettre${filled > 1 ? "s" : ""} complétée${filled > 1 ? "s" : ""}.` : null;
  // Les lettres dont le patron avait corrigé le destinataire à la main : jamais changées, et c'est dit.
  const corrigees = phraseCorriges(corriges);
  if (corrigees) return { message: ["E-mail enregistré.", completes, corrigees].filter(Boolean).join(" ") };
  return { message: completes ? `Enregistré. ${completes}` : "Enregistré." };
}

/** Notes internes de l'équipe sur un bureau (contacts, habitudes, chantiers communs). */
export async function saveArchitectNotes(architectId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(architectId)) return { error: "Architecte introuvable." };
  const notes = String(formData.get("notes") ?? "").trim();
  if (notes.length > 5000) return { error: "Les notes sont trop longues (5000 caractères au maximum)." };

  const { data, error } = await supabase
    .from("architects")
    .update({ notes: notes || null })
    .eq("id", architectId)
    .select("id");
  if (error || !data?.length) return { error: "Enregistrement impossible." };
  revalidatePath(`/architectes/${architectId}`);
  return { message: "Notes enregistrées." };
}

/**
 * « Voir la suite » du carnet : la page suivante des bureaux, pour les mêmes filtres (une lecture, architectes_chercher). Les
 * filtres reçus du navigateur sont relus comme ceux de l'adresse : une valeur inconnue est ignorée.
 */
export async function fichesSuivantes(filtres: Filtres, apres: number, limite?: number): Promise<{ fiches: Fiche[]; total: number } | { error: string }> {
  const { supabase } = await requireUser();
  // Relus par l'adresse qu'ils donneraient : une valeur inconnue venue du navigateur est ignorée.
  const f = lireFiltres(Object.fromEntries(new URL(adresseDuCarnet(filtresSurs(filtres)), "http://x").searchParams));
  const { data, error } = await supabase.rpc("architectes_chercher", argumentsDeRecherche(f, Number(apres) || 0, Number(limite) || undefined));
  if (error) return { error: "La suite n'a pas pu se charger. Réessayez." };
  const r = lireReponseChercher(data);
  return { fiches: r.fiches, total: r.total };
}

/** Des filtres reçus du navigateur, ramenés à leur forme (les valeurs sont ensuite relues comme celles de l'adresse). */
function filtresSurs(f: Partial<Filtres> | null | undefined): Filtres {
  const sur = lireFiltres({});
  return {
    canton: typeof f?.canton === "string" ? (f.canton as Filtres["canton"]) : sur.canton,
    q: typeof f?.q === "string" ? f.q : "",
    nature: f?.nature === "bureau" || f?.nature === "personne" || f?.nature === "inconnue" ? f.nature : null,
    aLaMain: f?.aLaMain === true,
    duRegistre: f?.aLaMain !== true && f?.duRegistre === true,
    nePlusContacter: f?.nePlusContacter === true,
    tri: f?.tri === "nom" ? "nom" : "activite",
  };
}

export type BureauTrouve = { id: string; nom: string; lieu: string | null; canton: string | null };

/**
 * « Son bureau » : les bureaux du carnet dont le nom normalisé contient ce qui est tapé (8 au plus, de A à Z), avec leur
 * canton (repris pour une personne qui n'en a pas). Une lecture légère de la table par recherche (pas de fonction de la base :
 * rien ne passe par la file des lectures lourdes), jamais au chargement ; rien sous deux lettres. searchKey ne garde que des
 * lettres, des chiffres et des espaces : aucun caractère spécial ne passe dans le motif.
 */
export async function chercherBureaux(texte: string): Promise<BureauTrouve[] | { error: string }> {
  const cle = searchKey(String(texte ?? "").slice(0, 100));
  if (cle.length < 2) return [];
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("architects")
    .select("id, name, address, canton")
    .eq("nature", "bureau")
    .ilike("name_key", `%${cle}%`)
    .order("name")
    .limit(8);
  if (error) return { error: "La recherche n'a pas pu se faire. Réessayez." };
  return (data ?? []).map((b) => ({ id: b.id, nom: b.name, lieu: lieuDeLaFiche(b), canton: b.canton }));
}

export type EtatAjout = {
  /** Ce qui ne va pas, champ par champ (près de chaque champ). */
  erreurs?: ErreursAjout;
  /** Une erreur qui ne vise aucun champ. */
  error?: string;
  /** Le bureau existe déjà : rien n'est écrit, l'écran mène à sa fiche. */
  existe?: { id: string; message: string; existante: FicheExistante; conseil: string | null };
  /** Le bureau est ajouté : l'écran ouvre sa fiche (`adresse` : avec la raison quand la recherche des coordonnées n'est pas partie). */
  cree?: { id: string; message: string; adresse: string };
} | null;

/** Après un ajout : la recherche de l'e-mail et du téléphone part toute seule, sous le plafond (src/architects/annuaire.ts). */
async function lancerLaRecherche(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], id: string, raisonAvant: RaisonPasDeRecherche | null = null): Promise<Lancement> {
  return lancerApresAjout(supabase, id, {
    raisonAvant,
    iaBranchee: Boolean(process.env.ANTHROPIC_API_KEY),
    lireLeBudget: () => lireBudget(supabase),
    lancer: (fiche) => startArchitectSearch(fiche),
  });
}

const MESSAGE_RECHERCHE = " La recherche de son e-mail et de son téléphone a commencé.";

/** Ce que le message dit de la recherche après un ajout : partie, ou le plafond épuisé (la fiche, elle, ne lit que « à 0 »). */
function suiteDuMessage(l: Lancement): string {
  // L'étape sans IA part toujours ; l'IA seulement si le plafond le permet (v4.13).
  if (l.lancee) return l.sansIA ? " La lecture de son site a commencé, sans IA (sans coût) : le plafond ne couvre pas l'IA." : MESSAGE_RECHERCHE;
  return l.raison === "plafond-atteint" ? ` ${PLAFOND_ATTEINT}` : "";
}

/** « Ajouter un architecte » : vérifie le formulaire, puis architecte_ajouter (un bureau ajouté, ou celui qui existe déjà). */
export async function ajouterArchitecte(_prev: EtatAjout, formData: FormData): Promise<EtatAjout> {
  const { supabase } = await requireUser();
  const verifie = validerAjout(lireFormulaireAjout(formData));
  if (!verifie.ok) return { erreurs: verifie.erreurs };
  const { data, error } = await supabase.rpc("architecte_ajouter", verifie.args);
  const r = lireReponseAjout(data, error);
  if (r.etat === "refus") return r.champ ? { erreurs: { [r.champ]: r.message } } : { error: r.message };
  if (r.etat === "echec") return { error: r.message };
  if (r.etat === "existe") return { existe: { id: r.id, message: r.message, existante: r.existante, conseil: r.conseil } };
  // Le téléphone donné ici est noté « manuel » par architecte_ajouter elle-même (20261209100000).
  revalidatePath("/architectes");
  // Comme pour une fiche prise au registre : la recherche des coordonnées part toute seule, sous le plafond.
  const lancement = await lancerLaRecherche(supabase, r.id);
  return { cree: { id: r.id, message: r.message + suiteDuMessage(lancement), adresse: adresseApresAjout(r.id, lancement) } };
}

export type EtatRegistre = { error: string } | { id: string; adresse: string; message: string } | { incertain: string; fiche: string };

/**
 * « Ajouter et chercher ses coordonnées » (une entreprise du registre du commerce) : l'entreprise est relue au registre par
 * son numéro IDE (rien de ce que le navigateur envoie d'autre n'est écrit), la fiche est créée par la clé de service après
 * la vérification de la session (origine « annuaire », avec sa source), puis la recherche de l'e-mail et du téléphone part
 * toute seule, sous le plafond. Déjà au carnet (même nom normalisé ou même numéro) : aucune seconde fiche, celle-là est
 * complétée là où elle est vide et s'ouvre, sans recherche payante.
 */
export async function ajouterDuRegistre(uid: string, { confirme = false, liste = "" }: { confirme?: boolean; liste?: string } = {}): Promise<EtatRegistre> {
  const { supabase, user } = await requireUser();
  const refus = await refusHorsEquipe(supabase, user.id);
  if (refus) return { error: refus };
  const numero = String(uid ?? "");
  if (!/^CHE\d{9}$/.test(numero)) return { error: "Entreprise introuvable au registre." };
  const e = await entrepriseParUid(numero);
  if (e === "muet") return { error: "Le registre du commerce ne répond pas pour l'instant : rien n'est ajouté. Réessayez dans un moment." };
  if (!e) return { error: "Cette entreprise n'est plus au registre du commerce : rien n'est ajouté." };
  const r = await ajouterDepuisLeRegistre(createAdminClient(), e, {
    confirme: confirme === true,
    // Rapprochement par le nom seulement : combien d'entreprises du registre portent ce nom dans ce canton (une requête de plus,
    // seulement dans ce cas) ; registre muet ou sans canton : on ne sait pas, donc rien sans confirmation.
    compterHomonymes: async () => {
      if (!e.canton) return null;
      const cle = cleDuRegistre(e);
      const lu = await chercherAuRegistre(nomSansMention(e.nom), { canton: e.canton });
      if (lu.etat !== "ok" || lu.plus) return null;
      return lu.entreprises.filter((x) => cleDuRegistre(x) === cle).length;
    },
  });
  if (r.etat === "refus") return { error: r.message };
  // Incertain : rien n'est écrit ; l'adresse de la fiche est rendue pour que l'écran propose « Ouvrir la fiche » et la confirmation.
  if (r.etat === "incertain") return { incertain: r.message, fiche: ficheDepuisLaListe(r.id, liste) };
  // Le nom est au carnet pour une autre entreprise : rien n'est écrit, l'écran le dit (sans ouvrir la fiche de l'autre).
  if (r.etat === "homonyme") return { error: r.message };
  revalidatePath("/architectes");
  revalidatePath(`/architectes/${r.id}`);
  if (r.etat === "existe") {
    const message = r.complete ? "Déjà dans votre carnet : fiche complétée avec le registre." : r.pasComplete ? `Déjà dans votre carnet. ${r.pasComplete}` : "Déjà dans votre carnet.";
    return { id: r.id, adresse: ficheDepuisLaListe(r.id, liste), message };
  }
  // LA règle du départ automatique (la même que le libellé du bouton : raisonDuRegistre, annuaire.ts).
  const lancement = await lancerLaRecherche(supabase, r.id, raisonDuRegistre(e));
  return { id: r.id, adresse: ficheDepuisLaListe(r.id, liste, adresseApresAjout(r.id, lancement)), message: `Fiche ajoutée depuis le registre du commerce.${suiteDuMessage(lancement)}` };
}

/**
 * Le canton d'un bureau, choisi à la main (il ne bouge plus quand l'adresse change), ou effacé (« vide ») : l'adresse reprend
 * la main (déclencheur architects_canton).
 */
export async function changerCanton(architectId: string, canton: string): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(architectId)) return { error: "Architecte introuvable." };
  const sigle = canton.trim().toUpperCase();
  if (sigle && !estUnCanton(sigle)) return { error: "Choisissez un canton dans la liste." };
  const { data, error } = await supabase.from("architects").update({ canton: sigle || null }).eq("id", architectId).select("canton").maybeSingle();
  if (error || !data) return { error: "Enregistrement impossible. Réessayez." };
  revalidatePath(`/architectes/${architectId}`);
  revalidatePath("/architectes");
  if (sigle) return { message: `Canton enregistré : ${nomDuCanton(sigle)}.` };
  return { message: data.canton ? `Le canton suit l'adresse : ${nomDuCanton(data.canton)}.` : "Canton retiré." };
}

/** La nature d'une fiche : « bureau », « personne », ou vide (pas encore classée). Un bureau qui a des personnes reste bureau. */
export async function changerNature(architectId: string, nature: string): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(architectId)) return { error: "Fiche introuvable." };
  const n = nature === "bureau" || nature === "personne" ? nature : null;
  if (nature && !n) return { error: "Choisissez « bureau » ou « personne »." };
  // Une fiche qui n'est plus une personne quitte son bureau (seule une personne s'y rattache).
  const { data, error } = await supabase
    .from("architects")
    .update({ nature: n, ...(n === "personne" ? {} : { bureau_id: null }) })
    .eq("id", architectId)
    .select("id")
    .maybeSingle();
  if (error) return { error: error.code === "22023" ? error.message : "Enregistrement impossible. Réessayez." };
  if (!data) return { error: "Fiche introuvable." };
  revalidatePath(`/architectes/${architectId}`);
  revalidatePath("/architectes");
  return { message: n === "bureau" ? "C'est noté : un bureau." : n === "personne" ? "C'est noté : une personne." : "Fiche remise à classer." };
}

/** Le bureau d'une personne (une fiche « bureau » du carnet), ou aucun. */
export async function rattacherBureau(personneId: string, bureauId: string | null): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(personneId) || (bureauId !== null && !UUID_RE.test(bureauId))) return { error: "Fiche introuvable." };
  const { data, error } = await supabase.from("architects").update({ bureau_id: bureauId }).eq("id", personneId).select("id").maybeSingle();
  if (error) return { error: error.code === "22023" ? error.message : "Enregistrement impossible. Réessayez." };
  if (!data) return { error: "Fiche introuvable." };
  revalidatePath(`/architectes/${personneId}`);
  if (bureauId) revalidatePath(`/architectes/${bureauId}`);
  revalidatePath("/architectes");
  return { message: bureauId ? "Bureau enregistré." : "Plus de bureau pour cette personne." };
}

/**
 * « Ne plus contacter » (loi sur la protection des données) : la marque, avec une raison courte facultative ; ou son retrait.
 * La date et l'auteur sont posés par la base ; la raison s'efface avec la marque.
 */
/**
 * À l'ouverture du panneau « Ne plus contacter » (une lecture légère, seulement à ce moment) : les autres fiches qui ont la même
 * adresse e-mail (même comparaison que la base : sans majuscules, sans espaces autour). Les marquer bloquerait aussi les
 * lettres vers elles : le panneau le dit avant de confirmer. Rend leurs noms (trois au plus) et leur nombre.
 */
export async function autresFichesMemeAdresse(architectId: string): Promise<{ noms: string[]; total: number }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(architectId)) return { noms: [], total: 0 };
  const { data: fiche } = await supabase.from("architects").select("email").eq("id", architectId).maybeSingle();
  const email = fiche?.email?.trim().toLowerCase();
  if (!email) return { noms: [], total: 0 };
  // ilike sans joker : « _ » et « % » de l'adresse sont échappés ; la comparaison exacte se refait ici.
  const motif = email.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { data } = await supabase.from("architects").select("id, name, email").ilike("email", motif).neq("id", architectId).limit(20);
  const memes = (data ?? []).filter((a) => a.email?.trim().toLowerCase() === email);
  return { noms: memes.slice(0, 3).map((a) => a.name), total: memes.length };
}

export async function marquerNePlusContacter(architectId: string, marquer: boolean, raison: string): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(architectId)) return { error: "Fiche introuvable." };
  const r = String(raison ?? "").replace(/\s+/g, " ").trim();
  if (r.length > 300) return { error: "La raison est trop longue (300 caractères au maximum)." };
  const { data, error } = await supabase
    .from("architects")
    .update(marquer ? { ne_plus_contacter: true, ne_plus_contacter_raison: r || null } : { ne_plus_contacter: false, ne_plus_contacter_raison: null })
    .eq("id", architectId)
    .select("id")
    .maybeSingle();
  if (error) return { error: error.code === "22023" ? error.message : "Enregistrement impossible. Réessayez." };
  if (!data) return { error: "Fiche introuvable." };
  revalidatePath(`/architectes/${architectId}`);
  revalidatePath("/architectes");
  return { message: marquer ? "C'est noté : plus de contact." : "Marque retirée : le contact est de nouveau possible." };
}

/**
 * « Garder » une coordonnée trouvée mais pas vérifiée (« Trouvé, à vérifier », 20261213100000) : la base l'écrit sur la fiche
 * (si elle n'en a pas et n'est pas « ne plus contacter ») et garde qui et quand ; un e-mail gardé complète ensuite les lettres
 * sans destinataire, comme un e-mail saisi à la main.
 */
export async function garderProposition(propositionId: string): Promise<{ error?: string; message?: string }> {
  if (!UUID_RE.test(propositionId)) return { error: "Proposition introuvable." };
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("architectes_proposition_garder", { p_proposition: propositionId });
  if (error) {
    if (error.code === "55000") return { error: "Cette coordonnée a déjà été gardée ou écartée." };
    if (error.code === "22023") return { error: error.message || "Rien n'a été écrit." };
    if (error.code === "42501") return { error: "Réservé à l'équipe." };
    return { error: "Rien n'a été écrit : réessayez." };
  }
  const r = (data ?? {}) as { sorte?: string; fiche?: string };
  const fiche = typeof r.fiche === "string" && UUID_RE.test(r.fiche) ? r.fiche : null;
  let message = r.sorte === "email" ? "E-mail gardé." : r.sorte === "telephone" ? "Téléphone gardé." : "Site gardé.";
  if (fiche && r.sorte === "email") {
    const { filled, corriges, rate } = await reporterLEmail(supabase, fiche);
    if (rate) message = REPORT_RATE;
    else message = [message, filled > 0 ? `${filled} lettre${filled > 1 ? "s" : ""} complétée${filled > 1 ? "s" : ""}.` : null, phraseCorriges(corriges)].filter(Boolean).join(" ");
    if (filled > 0) for (const path of ["/lettres-et-offres", "/"]) revalidatePath(path);
  }
  if (fiche) revalidatePath(`/architectes/${fiche}`);
  revalidatePath("/architectes");
  revalidatePath("/architectes/a-verifier");
  return { message };
}

/** « Écarter » une coordonnée trouvée mais pas vérifiée : elle ne revient plus. */
export async function ecarterProposition(propositionId: string): Promise<{ error?: string; message?: string }> {
  if (!UUID_RE.test(propositionId)) return { error: "Proposition introuvable." };
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("architectes_proposition_ecarter", { p_proposition: propositionId });
  if (error) {
    if (error.code === "55000") return { error: "Cette coordonnée a déjà été gardée ou écartée." };
    if (error.code === "42501") return { error: "Réservé à l'équipe." };
    return { error: "Rien n'a changé : réessayez." };
  }
  const fiche = (data as { fiche?: string } | null)?.fiche;
  if (typeof fiche === "string" && UUID_RE.test(fiche)) revalidatePath(`/architectes/${fiche}`);
  revalidatePath("/architectes");
  revalidatePath("/architectes/a-verifier");
  return { message: "Écartée : elle ne reviendra plus." };
}

/**
 * « Coller la réponse » de l'assistant du patron (ChatGPT, Claude…), v4.13. Sans aucun appel à l'IA : le texte est gardé tel
 * quel sur la fiche (note datée, texte brut, borné), et ses e-mails, numéros suisses et sites deviennent des propositions
 * (« Trouvé, à vérifier », raison « assistant ») ; jamais écrits seuls sur la fiche. Une fiche qui n'est pas un bureau, ou
 * « ne plus contacter » : la note seule.
 */
export async function collerReponseAssistant(architectId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(architectId)) return { error: "Architecte introuvable." };
  const refus = await refusHorsEquipe(supabase, user.id);
  if (refus) return { error: refus };
  const brut = formData.get("reponse");
  if (typeof brut === "string" && brut.length > REPONSE_MAX * 2) return { error: "Le texte est trop long (20 000 caractères au plus)." };
  const texte = texteColle(brut);
  if (!texte) return { error: "Collez d'abord la réponse de votre assistant." };
  if (typeof brut === "string" && brut.trim().length > REPONSE_MAX) return { error: "Le texte est trop long (20 000 caractères au plus)." };
  const admin = createAdminClient();
  // La fiche relue avec les droits de l'utilisateur (un compte hors de l'équipe ne la lit pas).
  const { data: fiche } = await supabase.from("architects").select("id, name, nature, address, ne_plus_contacter").eq("id", architectId).maybeSingle();
  if (!fiche) return { error: "Architecte introuvable." };
  const { error } = await admin.from("architectes_reponses_assistant").insert({ architect_id: fiche.id, texte, colle_par: user.id });
  if (error) return { error: "Enregistrement impossible : réessayez." };
  const refusees = fiche.ne_plus_contacter ? [] : propositionsDuTexte(texte, fiche, { localites: await localitesSuisses(admin) });
  const n = refusees.length ? await enregistrerPropositions(admin, fiche.id, null, refusees) : 0;
  revalidatePath(`/architectes/${fiche.id}`);
  if (n > 0) {
    revalidatePath("/architectes");
    revalidatePath("/architectes/a-verifier");
  }
  return { message: n > 0 ? `Réponse gardée. ${n} coordonnée${n > 1 ? "s" : ""} à vérifier, plus bas.` : "Réponse gardée sur la fiche." };
}
