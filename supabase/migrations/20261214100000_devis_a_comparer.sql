-- Devis à comparer (20261214100000) : le devis d'une autre entreprise, déposé par le patron, lu une fois, puis comparé à ses
-- prix (la bibliothèque d'une de ses entreprises, ou un de ses devis). Cahier des charges : docs/devis-recus.md (§ 3), code pur
-- dans src/devis-recus/. Décisions du patron du 11.12.2026.
--
-- 1. Les tables, lues par les ADMINISTRATEURS SEULEMENT (public.is_admin(), la règle du réglage du plafond des coordonnées,
--    20261208100000) :
--      - public.devis_recus : la lecture d'un fichier (une par empreinte md5) : l'entreprise émettrice (raison sociale et
--        localité), numéro (jeton strict), date, nature des travaux (liste fermée), commune, monnaie, totaux, facteur,
--        contrôles, informations, notes, modèle, coût, qui l'a déposé, le chantier s'il est relié. Ni objet en texte libre,
--        ni destinataire, ni contact, ni nom d'origine du fichier (il ne vit que dans la tâche ; le ménage du matin l'efface).
--      - public.devis_recus_chapitres et public.devis_recus_lignes : ce qui a été lu, élément par élément (cascade).
--      - public.devis_recus_comparaisons : une par entreprise du patron et par cible (« prix_poses », ou « devis » + quote_id).
--      - public.devis_recus_rapprochements : ce que le rapprochement a trouvé, par élément et par comparaison.
--      - public.devis_recus_gestes : les gestes du patron sur une comparaison (une saisie par élément, et à part la
--        confirmation « c'est bien le même travail »).
--      - public.devis_recus_depenses : le registre des appels payants (lecture, relecture, rapprochement, rangement des
--        chapitres), pour le plafond du mois. Une ligne n'est jamais effacée avec le devis (devis_id mis à null) : l'argent
--        dépensé reste compté.
--    AUCUNE clé étrangère vers price_items (elle y poserait ses déclencheurs, et price_items.id change quand une bibliothèque
--    est remplacée, v4.2 ; même choix que poste_materiel_liens, 20261129100000) : article_id et price_item_id sont des
--    références simples, relues par jointure (left join) ; un article disparu ne se montre plus, rien ne casse.
-- 2. Les écritures passent par des fonctions security definer qui refont les contrôles, search_path vide, verrou consultatif
--    de la transaction (7325, 1) (7320 : la file commune ; 7321 : la bibliothèque ; 7322 : le tri ; 7323 : les prix d'achat ;
--    7324 : le matériel des postes ; le document § 3.1 proposait 7324, déjà pris). Aucune écriture directe sur les tables,
--    pour personne. Qui appelle :
--      - un administrateur connecté (is_admin()) ; ou la clé de service au nom d'un administrateur nommé (p_auteur, vérifié
--        dans profiles) ; tout autre appel : 42501 ;
--      - devis_recu_enregistrer, devis_recus_reserver, devis_recus_solder, devis_recus_depenses_relier,
--        devis_recus_fichiers_orphelins : la clé de service seulement (la tâche de fond, le ménage).
--    Les aides (texte sûr, auteur, contrôle d'un poste, composition, nombre de mots) sont security invoker et fermées à tous :
--    elles ne tournent que dans les fonctions ci-dessus.
--    Un poste d'un de ses devis (« devis:<id>:<place> ») n'a pas d'identifiant stable : la base garde sa désignation et son
--    prix au moment du geste ou du rapprochement (poste_designation, poste_prix), et refuse ceux que l'écran envoie s'ils ne
--    sont plus ceux du devis (« votre devis a changé »).
--    Son devis cible effacé : la comparaison reste (devis_efface_le, quote_id à null), en lecture seule, avec ses gestes.
-- 3. Le seau privé « devis-recus » (PDF, JPEG, PNG, WebP ; 20 Mo ; chemin « <md5>.<extension> », sans nom) : dépôt, lecture
--    et suppression par exactement la même règle is_admin() ; jamais de remplacement ; rien de public, rien pour anon.
-- 4. La tâche de fond « devis_recu » entre dans jobs_type_check ; un même fichier, une tâche en file ou en cours à la fois
--    (index unique partiel sur payload ->> 'md5', comme « achats »). Une règle restrictive réserve la lecture de ces tâches
--    aux administrateurs (nom d'origine du fichier, nom de l'autre entreprise, devis lu).
-- 5. Le plafond : app_settings.devis_recus_budget_usd (5 dollars par mois au départ, décision du patron du 11.12.2026),
--    réglé par un administrateur (devis_recus_regler_budget) ; chaque appel payant réserve son coût au pire
--    (devis_recus_reserver), puis le remplace par son coût réel (devis_recus_solder). Mois civil, heure de Zurich.
-- 6. Les lectures : les tables se lisent directement (lectures simples, règle d'administrateur) ; une seule lecture lourde,
--    devis_recus_prix_par_travail (« les prix des autres », sur son propre écran), qui prend elle-même la place de la file
--    commune (verrou 7320, 1, comme public.file_commune()) : public.file_commune() et le crochet pgrst.db_pre_request ne
--    changent pas.
--
-- price_items n'est touchée en rien (ni ligne, ni colonne, ni déclencheur, ni droit) : un prix tapé par le patron n'entre
-- dans ses prix posés que par son geste dans l'application (addPriceItem) ; ici, seul son identifiant est noté.
-- Aucune fonction de note touchée : pas de recalcul. Aucune donnée écrite.
-- Compatible avec le code déjà en ligne : il ne connaît ni ces tables, ni ces fonctions, ni ce seau, ni le type « devis_recu »
-- (la contrainte des tâches ne fait qu'accepter un type de plus ; app_settings reçoit trois colonnes avec valeur par défaut).
-- Essais : supabase/tests/devis_a_comparer.sql. Défaire : docs/defaire/20261214100000_devis_a_comparer.sql.

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- =====================================================================================================================
-- 0. Les aides (privées : appelées par les fonctions ci-dessous seulement).

-- Les natures de travaux reconnues : la liste fermée de src/devis-recus/personnes.ts (NATURES_TRAVAUX).
create function public.devis_recus_natures()
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  select array[
    'travaux préparatoires', 'démolition', 'échafaudage', 'terrassement', 'maçonnerie', 'béton armé', 'charpente',
    'ossature bois', 'dalle bois', 'couverture', 'ferblanterie', 'étanchéité', 'façade', 'isolation', 'fenêtres',
    'fenêtres de toit', 'portes extérieures', 'portes intérieures', 'stores', 'volets', 'pergola', 'véranda', 'vitrerie',
    'électricité', 'chauffage', 'ventilation', 'sanitaire', 'cuisine', 'ascenseur', 'plâtrerie', 'cloisons', 'plafonds',
    'serrurerie', 'menuiserie', 'escaliers', 'chapes', 'revêtements de sol', 'parquet', 'carrelage', 'pierre naturelle',
    'peinture intérieure', 'peinture extérieure', 'nettoyage', 'aménagements extérieurs', 'autre']::text[];
$$;
revoke all on function public.devis_recus_natures() from public, anon, authenticated, service_role;
comment on function public.devis_recus_natures() is
  'Devis à comparer : la liste fermée des natures de travaux (NATURES_TRAVAUX de src/devis-recus/personnes.ts) (20261214100000).';

-- Un texte gardé : sans adresse e-mail (« nom@domaine.ch », « nom (at) domaine.ch ») ni adresse de site (le filet du code,
-- sansPersonne, est passé avant ; ceci n'en est que le dernier rempart grossier : un « @ » seul, « 2 @ 450.- », passe), sans
-- caractère de contrôle, de la longueur permise. null passe.
create function public.devis_recus_texte_sur(p_texte text, p_max integer)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select p_texte is null or (
    char_length(p_texte) <= p_max
    and p_texte !~* '[[:alnum:]._%+-]+[[:space:]]*(@|\(at\)|\[at\])[[:space:]]*[[:alnum:]-]+(\.[[:alnum:]-]+)*\.[a-z]{2,}'
    and p_texte !~* 'https?://|www\.'
    and p_texte !~ '[\x01-\x08\x0b\x0c\x0e-\x1f]');
$$;
revoke all on function public.devis_recus_texte_sur(text, integer) from public, anon, authenticated, service_role;
comment on function public.devis_recus_texte_sur(text, integer) is
  'Devis à comparer : un texte gardé est court, sans adresse e-mail, adresse de site ni caractère de contrôle (20261214100000).';

-- L'auteur d'une écriture : un administrateur connecté (lui-même ; p_auteur doit être vide ou lui), ou la clé de service au
-- nom d'un administrateur nommé (p_auteur obligatoire, vérifié). Sinon 42501.
create function public.devis_recus_auteur(p_auteur uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_moi uuid := (select auth.uid());
begin
  if (select auth.role()) = 'service_role' then
    if p_auteur is null then
      raise exception 'L''administrateur au nom duquel le serveur agit est obligatoire.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.profiles p where p.id = p_auteur and p.role = 'admin') then
      raise exception 'Réservé aux administrateurs.' using errcode = '42501';
    end if;
    return p_auteur;
  end if;
  if v_moi is null or not coalesce((select public.is_admin()), false) then
    raise exception 'Réservé aux administrateurs.' using errcode = '42501';
  end if;
  if p_auteur is not null and p_auteur <> v_moi then
    raise exception 'Un administrateur n''agit qu''en son nom.' using errcode = '42501';
  end if;
  return v_moi;
end;
$$;
revoke all on function public.devis_recus_auteur(uuid) from public, anon, authenticated, service_role;
comment on function public.devis_recus_auteur(uuid) is
  'Devis à comparer : l''auteur d''une écriture (administrateur connecté, ou clé de service au nom d''un administrateur nommé), sinon 42501 (20261214100000).';

-- La forme du résumé d'une comparaison (ce que la liste montre, rien d'autre) : exactement les clés
--   net (booléen), sens (meme_niveau, plus_cher, beaucoup_plus_cher, moins_cher, beaucoup_moins_cher ; null sans verdict net),
--   prudence (booléen), pct (entier, l'écart en pour cent ; null sans verdict net), ecart (montant en francs ; null sans verdict
--   net), part (la part comparée, de 0 à 1), sans_prix_lignes (entier), sans_prix_montant (montant), en_alerte_lignes (entier).
-- Aucun texte : ni la phrase du verdict (le code la compose), ni un mot de l'autre entreprise, ni un prix d'achat.
create function public.devis_recus_resume_valide(p_resume jsonb)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select p_resume is null or (
    jsonb_typeof(p_resume) = 'object'
    and (select array_agg(k order by k) from jsonb_object_keys(p_resume) k)
        = array['ecart', 'en_alerte_lignes', 'net', 'part', 'pct', 'prudence', 'sans_prix_lignes', 'sans_prix_montant', 'sens']
    and jsonb_typeof(p_resume -> 'net') = 'boolean'
    and jsonb_typeof(p_resume -> 'prudence') = 'boolean'
    and jsonb_typeof(p_resume -> 'part') = 'number' and (p_resume ->> 'part')::numeric between 0 and 1
    and jsonb_typeof(p_resume -> 'sans_prix_lignes') = 'number' and (p_resume ->> 'sans_prix_lignes')::numeric between 0 and 1500
      and (p_resume ->> 'sans_prix_lignes')::numeric = trunc((p_resume ->> 'sans_prix_lignes')::numeric)
    and jsonb_typeof(p_resume -> 'sans_prix_montant') = 'number' and abs((p_resume ->> 'sans_prix_montant')::numeric) <= 1000000000
    and jsonb_typeof(p_resume -> 'en_alerte_lignes') = 'number' and (p_resume ->> 'en_alerte_lignes')::numeric between 0 and 1500
      and (p_resume ->> 'en_alerte_lignes')::numeric = trunc((p_resume ->> 'en_alerte_lignes')::numeric)
    and case when (p_resume ->> 'net')::boolean then
          (p_resume ->> 'sens') = any (array['meme_niveau', 'plus_cher', 'beaucoup_plus_cher', 'moins_cher', 'beaucoup_moins_cher'])
          and jsonb_typeof(p_resume -> 'pct') = 'number' and (p_resume ->> 'pct')::numeric = trunc((p_resume ->> 'pct')::numeric)
            and abs((p_resume ->> 'pct')::numeric) <= 100000
          and jsonb_typeof(p_resume -> 'ecart') = 'number' and abs((p_resume ->> 'ecart')::numeric) <= 1000000000
        else jsonb_typeof(p_resume -> 'sens') = 'null' and jsonb_typeof(p_resume -> 'pct') = 'null'
          and jsonb_typeof(p_resume -> 'ecart') = 'null' end);
$$;
revoke all on function public.devis_recus_resume_valide(jsonb) from public, anon, authenticated, service_role;
comment on function public.devis_recus_resume_valide(jsonb) is
  'Devis à comparer : la forme permise du résumé d''une comparaison (mot du verdict, écart, part comparée, lignes sans prix et leur montant, lignes en alerte ; aucun texte) (20261214100000).';

-- L'unité ramenée à sa forme commune, avec les règles de normalizeUnit (src/estimates/numbers.ts, UNIT_ALIASES) : minuscules,
-- points retirés, espaces réduits, « (s) » final retiré ; puis m2, m3, m, pce, h, fft, kg, t, l, j. Une unité inconnue rend
-- son texte ainsi nettoyé (normalizeUnit rend null : le code ne compare pas ; ici, on regroupe au moins les mêmes écritures) ;
-- une unité vide rend null. Pure : permise à l'équipe connectée et au serveur, jamais à anon.
create function public.devis_recus_unite_commune(p_unite text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when t = '' then null
    when t ~ '^(m2|m²|qm|mq|m carre)$' then 'm2'
    when t ~ '^(m3|m³|cbm|mc|m cube)$' then 'm3'
    when t ~ '^(m|ml|m1|m''|m’|lm|lfm|m lin|metre|metres|mètre|mètres)$' then 'm'
    when t ~ '^(p|pc|pce|pces|pièce|pièces|piece|pieces|st|stk|stück|u|un|unite|unité|nb|nbre)$' then 'pce'
    when t ~ '^(h|hr|heure|heures|std)$' then 'h'
    when t ~ '^(fft|ft|forfait|gl|global|ens|ensemble|pauschal|psch)$' then 'fft'
    when t ~ '^(kg|kilo|kilos)$' then 'kg'
    when t ~ '^(t|to|tonne|tonnes)$' then 't'
    when t ~ '^(l|lt|litre|litres)$' then 'l'
    when t ~ '^(j|jour|jours|jr)$' then 'j'
    else t end
  from (select regexp_replace(btrim(regexp_replace(replace(lower(coalesce(p_unite, '')), '.', ''), '\s+', ' ', 'g')), '\s*\(s\)$', '') as t) x;
$$;
revoke all on function public.devis_recus_unite_commune(text) from public, anon, authenticated, service_role;
grant execute on function public.devis_recus_unite_commune(text) to authenticated, service_role;
comment on function public.devis_recus_unite_commune(text) is
  'Devis à comparer : l''unité ramenée à sa forme commune (règles de normalizeUnit, src/estimates/numbers.ts) ; une unité inconnue rend son texte nettoyé, une unité vide null (20261214100000).';

-- Réservé à la clé de service (ou à postgres, pour un ménage à la main).
create function public.devis_recus_serveur_seulement()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if (select auth.role()) in ('anon', 'authenticated') or current_user in ('anon', 'authenticated') then
    raise exception 'Réservé au serveur.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.devis_recus_serveur_seulement() from public, anon, authenticated, service_role;
comment on function public.devis_recus_serveur_seulement() is
  'Devis à comparer : refuse (42501) un appel de anon ou d''un utilisateur connecté (20261214100000).';

-- =====================================================================================================================
-- 1. Les tables.

create table public.devis_recus (
  id uuid primary key default gen_random_uuid(),
  empreinte_fichier text not null
    constraint devis_recus_empreinte check (empreinte_fichier ~ '^[0-9a-f]{32}$'),
  chemin_fichier text not null
    constraint devis_recus_chemin check (chemin_fichier ~ '^[0-9a-f]{32}\.(pdf|jpg|jpeg|png|webp)$'
                                         and left(chemin_fichier, 32) = empreinte_fichier),
  entreprise text not null
    constraint devis_recus_entreprise check (btrim(entreprise) <> '' and public.devis_recus_texte_sur(entreprise, 200)),
  localite text constraint devis_recus_localite check (public.devis_recus_texte_sur(localite, 100)),
  numero text constraint devis_recus_numero check (numero ~ '^[[:alnum:]./-]{1,30}$'),
  date_devis date,
  nature text[] not null default '{}'
    constraint devis_recus_nature check (cardinality(nature) <= 6 and nature <@ public.devis_recus_natures()),
  commune text constraint devis_recus_commune check (public.devis_recus_texte_sur(commune, 100)),
  monnaie text not null default 'CHF' constraint devis_recus_monnaie check (monnaie ~ '^[A-Z]{3}$'),
  total_lignes numeric,
  rabais_pct numeric constraint devis_recus_rabais_pct check (rabais_pct between 0 and 100),
  rabais_montant numeric,
  arrondi numeric,
  total_ht numeric,
  escompte_pct numeric constraint devis_recus_escompte_pct check (escompte_pct between 0 and 100),
  tva_pct numeric constraint devis_recus_tva_pct check (tva_pct between 0 and 100),
  tva_montant numeric,
  total_ttc numeric,
  somme_lignes numeric not null,
  somme_brute numeric not null,
  lignes_ttc boolean not null default false,
  facteur_net numeric constraint devis_recus_facteur check (facteur_net > 0 and facteur_net <= 2),
  verdict_totaux text not null constraint devis_recus_verdict check (verdict_totaux in ('juste', 'écart', 'non lu')),
  controles jsonb not null default '[]' constraint devis_recus_controles check (jsonb_typeof(controles) = 'array'),
  informations jsonb not null default '[]' constraint devis_recus_informations check (jsonb_typeof(informations) = 'array'),
  notes jsonb not null default '[]' constraint devis_recus_notes check (jsonb_typeof(notes) = 'array'),
  nombre_elements integer not null constraint devis_recus_nombre check (nombre_elements between 0 and 1500),
  modele text constraint devis_recus_modele check (char_length(modele) <= 100),
  cout_usd numeric(12, 6) constraint devis_recus_cout check (cout_usd between 0 and 100),
  project_id uuid references public.projects (id) on delete set null,
  depose_par uuid references auth.users (id) on delete set null,
  depose_le timestamptz not null default now(),
  -- L'architecte qui a remis le devis, s'il le relie (devis_recu_relier).
  architect_id uuid references public.architects (id) on delete set null,
  -- Un facteur connu seulement quand les totaux ne sont pas en écart.
  constraint devis_recus_facteur_ecart check (verdict_totaux <> 'écart' or facteur_net is null)
);

create unique index devis_recus_empreinte_unique on public.devis_recus (empreinte_fichier);
create index devis_recus_depose_le_idx on public.devis_recus (depose_le desc);
create index devis_recus_project_idx on public.devis_recus (project_id) where project_id is not null;
-- La fiche d'un architecte retrouve ses devis remis sans lecture lourde.
create index devis_recus_architect_idx on public.devis_recus (architect_id, depose_le desc) where architect_id is not null;
create index devis_recus_depose_par_idx on public.devis_recus (depose_par) where depose_par is not null;

comment on table public.devis_recus is
  'Devis à comparer : la lecture d''un devis d''une autre entreprise, une par fichier (empreinte md5). Aucun objet en texte libre, aucune donnée de personne, jamais le nom d''origine du fichier. Lu par les administrateurs ; écrit par devis_recu_enregistrer seulement (20261214100000).';
comment on column public.devis_recus.facteur_net is
  'Total hors TVA ÷ somme brute des lignes (rabais, arrondi, TVA de lignes TTC) ; null : inconnu (un contrôle des totaux en écart, leurs prix comparés tels qu''imprimés).';
comment on column public.devis_recus.chemin_fichier is
  'Le fichier dans le seau privé « devis-recus » : « <md5>.<extension> », sans nom.';

create table public.devis_recus_chapitres (
  devis_id uuid not null references public.devis_recus (id) on delete cascade,
  rang integer not null constraint devis_recus_chapitres_rang check (rang between 0 and 1499),
  numero text constraint devis_recus_chapitres_numero check (public.devis_recus_texte_sur(numero, 30)),
  titre text constraint devis_recus_chapitres_titre check (public.devis_recus_texte_sur(titre, 150)),
  montant numeric,
  hors_total boolean not null default false,
  forfait boolean not null default false,
  controle text constraint devis_recus_chapitres_controle check (controle in ('juste', 'écart', 'absent')),
  primary key (devis_id, rang)
);
comment on table public.devis_recus_chapitres is
  'Devis à comparer : les chapitres lus d''un devis reçu (ChapitreRecu). Écrits avec la lecture, effacés avec elle (20261214100000).';

create table public.devis_recus_lignes (
  devis_id uuid not null references public.devis_recus (id) on delete cascade,
  rang integer not null constraint devis_recus_lignes_rang check (rang between 0 and 1499),
  niveau text not null constraint devis_recus_lignes_niveau check (niveau in ('chapitre', 'ligne')),
  chapitre_rang integer,
  numero text constraint devis_recus_lignes_numero check (public.devis_recus_texte_sur(numero, 30)),
  designation text not null constraint devis_recus_lignes_designation check (public.devis_recus_texte_sur(designation, 500)),
  complement text constraint devis_recus_lignes_complement check (public.devis_recus_texte_sur(complement, 1000)),
  travaux text[] not null default '{}' constraint devis_recus_lignes_travaux check (cardinality(travaux) <= 200),
  largeur_mm numeric constraint devis_recus_lignes_largeur check (largeur_mm > 0 and largeur_mm <= 100000),
  hauteur_mm numeric constraint devis_recus_lignes_hauteur check (hauteur_mm > 0 and hauteur_mm <= 100000),
  surface_m2 numeric constraint devis_recus_lignes_surface check (surface_m2 >= 0 and surface_m2 <= 10000),
  quantite numeric,
  unite text constraint devis_recus_lignes_unite check (public.devis_recus_texte_sur(unite, 20)),
  prix_unitaire numeric,
  montant numeric,
  sorte text not null
    constraint devis_recus_lignes_sorte check (sorte in ('poste', 'forfait', 'option', 'variante', 'deduction', 'prix_unitaire')),
  hors_total boolean not null default false,
  controle text not null
    constraint devis_recus_lignes_controle check (controle in ('juste', 'déduit', 'calculé', 'écart', 'sans prix', 'illisible')),
  explication text constraint devis_recus_lignes_explication check (public.devis_recus_texte_sur(explication, 500)),
  primary key (devis_id, rang),
  foreign key (devis_id, chapitre_rang) references public.devis_recus_chapitres (devis_id, rang) on delete cascade,
  constraint devis_recus_lignes_cotes check ((largeur_mm is null) = (hauteur_mm is null) and (largeur_mm is null) = (surface_m2 is null))
);
create index devis_recus_lignes_chapitre_idx on public.devis_recus_lignes (devis_id, chapitre_rang) where chapitre_rang is not null;
comment on table public.devis_recus_lignes is
  'Devis à comparer : les éléments lus d''un devis reçu (LigneRecue : une ligne chiffrée, ou un chapitre sans lignes). Le rang est la clé de l''élément partout ensuite (20261214100000).';

create table public.devis_recus_comparaisons (
  id uuid primary key default gen_random_uuid(),
  devis_id uuid not null references public.devis_recus (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  cible text not null constraint devis_recus_comparaisons_cible check (cible in ('prix_poses', 'devis')),
  -- Son devis effacé : quote_id passe à null, devis_efface_le est posé (déclencheur ci-dessous) ; la comparaison reste, en
  -- lecture seule, avec ses gestes (ses prix saisis restent lisibles), jusqu'à ce qu'il l'efface lui-même.
  quote_id uuid references public.quotes (id) on delete set null,
  devis_efface_le timestamptz,
  cree_par uuid references auth.users (id) on delete set null,
  cree_le timestamptz not null default now(),
  -- L'ordre de création, sûr (deux comparaisons de la même transaction ont le même cree_le) : « la dernière » est la plus grande.
  ordre bigint generated always as identity,
  -- Le résumé calculé par le code (comparer), pour la liste : posé par devis_recu_resume_poser ; null : à calculer.
  resume jsonb constraint devis_recus_comparaisons_resume check (public.devis_recus_resume_valide(resume)),
  resume_le timestamptz,
  constraint devis_recus_comparaisons_resume_le check ((resume is null) = (resume_le is null)),
  constraint devis_recus_comparaisons_quote check (case cible
    when 'devis' then (quote_id is not null) <> (devis_efface_le is not null)
    else quote_id is null and devis_efface_le is null end)
);
-- Une comparaison vivante par entreprise et par cible ; celles dont le devis est effacé n'y comptent plus (quote_id à null :
-- elles ne se confondent ni entre elles ni avec la comparaison aux prix posés).
create unique index devis_recus_comparaisons_unique
  on public.devis_recus_comparaisons (devis_id, company_id, cible, quote_id) nulls not distinct where devis_efface_le is null;
create unique index devis_recus_comparaisons_ordre_unique on public.devis_recus_comparaisons (ordre);
create index devis_recus_comparaisons_devis_company_idx on public.devis_recus_comparaisons (devis_id, company_id, ordre desc);
create index devis_recus_comparaisons_company_idx on public.devis_recus_comparaisons (company_id);
create index devis_recus_comparaisons_quote_idx on public.devis_recus_comparaisons (quote_id) where quote_id is not null;
create index devis_recus_comparaisons_cree_par_idx on public.devis_recus_comparaisons (cree_par) where cree_par is not null;
comment on table public.devis_recus_comparaisons is
  'Devis à comparer : une comparaison d''un devis reçu, par entreprise du patron et par cible (« prix_poses » : sa bibliothèque ; « devis » : un de ses devis). Le résultat se recalcule en code (comparer). Son devis effacé : devis_efface_le posé, quote_id à null, lecture seule (20261214100000).';
comment on column public.devis_recus_comparaisons.devis_efface_le is
  'Le devis cible a été effacé à cette date : « votre devis a été effacé ». Plus de geste ni de rapprochement ; ses prix saisis restent lisibles ; il peut effacer la comparaison.';
comment on column public.devis_recus_comparaisons.ordre is
  'L''ordre de création (identité) : la dernière comparaison est celle au plus grand ordre.';
comment on column public.devis_recus_comparaisons.resume is
  'Le résumé de la comparaison pour la liste (devis_recus_resume_valide : mot du verdict, écart, part comparée, lignes sans prix et leur montant, lignes en alerte ; aucun texte). Calculé par le code, posé par devis_recu_resume_poser après chaque geste, rapprochement et ouverture ; null : à calculer.';

-- Le devis cible effacé (on delete set null) : la comparaison est marquée, au lieu de disparaître avec ses gestes.
create function public.devis_recus_comparaison_devis_efface()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.quote_id is not null and new.quote_id is null and new.cible = 'devis' then
    new.devis_efface_le := coalesce(new.devis_efface_le, now());
  end if;
  return new;
end;
$$;
revoke all on function public.devis_recus_comparaison_devis_efface() from public, anon, authenticated, service_role;
create trigger devis_recus_comparaison_devis_efface
  before update of quote_id on public.devis_recus_comparaisons
  for each row execute function public.devis_recus_comparaison_devis_efface();

create table public.devis_recus_rapprochements (
  comparaison_id uuid not null references public.devis_recus_comparaisons (id) on delete cascade,
  rang integer not null constraint devis_recus_rapprochements_rang check (rang between 0 and 1499),
  origine text not null constraint devis_recus_rapprochements_origine check (origine in ('bibliotheque', 'devis')),
  confiance text not null
    constraint devis_recus_rapprochements_confiance check (confiance in ('identique', 'haute', 'moyenne', 'faible')),
  poste_id text constraint devis_recus_rapprochements_poste check (char_length(poste_id) between 1 and 100),
  -- L'article de la bibliothèque derrière le poste (price_items.id), sans clé étrangère : une référence, jamais une écriture.
  article_id uuid,
  -- Un poste d'un de ses devis (« devis:<id>:<place> », sans identifiant stable) : sa désignation et son prix au moment du
  -- rapprochement, pour voir plus tard si son devis a changé. Null pour un article de la bibliothèque.
  poste_designation text constraint devis_recus_rapprochements_poste_designation check (char_length(poste_designation) <= 2000),
  poste_prix numeric constraint devis_recus_rapprochements_poste_prix check (poste_prix between -10000000 and 10000000),
  postes jsonb constraint devis_recus_rapprochements_postes check (jsonb_typeof(postes) = 'array'),
  note text constraint devis_recus_rapprochements_note check (public.devis_recus_texte_sur(note, 300)),
  cree_le timestamptz not null default now(),
  primary key (comparaison_id, rang),
  constraint devis_recus_rapprochements_un_seul check ((poste_id is null) <> (postes is null)),
  constraint devis_recus_rapprochements_instantane check ((poste_designation is null and poste_prix is null)
    or (poste_id like 'devis:%' and poste_designation is not null and poste_prix is not null))
);
create index devis_recus_rapprochements_article_idx on public.devis_recus_rapprochements (article_id) where article_id is not null;
comment on table public.devis_recus_rapprochements is
  'Devis à comparer : ce que le rapprochement a trouvé pour un élément (un poste, ou une composition : identifiants, quantités, et pour un poste d''un de ses devis sa désignation et son prix au moment du rapprochement) (20261214100000).';
comment on column public.devis_recus_rapprochements.article_id is
  'price_items.id de l''article derrière le poste, sans clé étrangère (aucun déclencheur sur price_items) ; relu par jointure.';

create table public.devis_recus_gestes (
  id uuid primary key default gen_random_uuid(),
  comparaison_id uuid not null references public.devis_recus_comparaisons (id) on delete cascade,
  rang integer not null constraint devis_recus_gestes_rang check (rang between 0 and 1499),
  sorte text not null constraint devis_recus_gestes_sorte check (sorte in ('prix', 'poste', 'postes', 'aucun', 'confirme')),
  prix numeric constraint devis_recus_gestes_prix check (prix between 0 and 10000000),
  -- Ses mots pour ce travail (jusqu'à quatre mots, ils peuvent être les leurs : « Échafaudage »).
  designation text constraint devis_recus_gestes_designation check (public.devis_recus_texte_sur(designation, 500)),
  -- L'unité qu'il a choisie pour son prix, quand le devis reçu n'en imprime pas (jamais une unité supposée par le code).
  unite text constraint devis_recus_gestes_unite check (btrim(unite) <> '' and public.devis_recus_texte_sur(unite, 20)),
  poste_id text constraint devis_recus_gestes_poste check (char_length(poste_id) between 1 and 100),
  article_id uuid,
  -- Un poste d'un de ses devis : sa désignation et son prix au moment du geste (voir devis_recus_rapprochements).
  poste_designation text constraint devis_recus_gestes_poste_designation check (char_length(poste_designation) <= 2000),
  poste_prix numeric constraint devis_recus_gestes_poste_prix check (poste_prix between -10000000 and 10000000),
  postes jsonb constraint devis_recus_gestes_postes check (jsonb_typeof(postes) = 'array'),
  prix_poses boolean not null default false,
  -- Le prix posé créé par SON geste (addPriceItem), s'il y en a un : une référence, sans clé étrangère.
  price_item_id uuid,
  saisi_par uuid references auth.users (id) on delete set null,
  saisi_le timestamptz not null default now(),
  constraint devis_recus_gestes_forme check (case sorte
    when 'prix' then prix is not null and designation is not null and poste_id is null and postes is null
    when 'poste' then poste_id is not null and prix is null and designation is null and unite is null and postes is null and not prix_poses
    when 'postes' then postes is not null and prix is null and designation is null and unite is null and poste_id is null and not prix_poses
    else prix is null and designation is null and unite is null and poste_id is null and postes is null and not prix_poses end),
  constraint devis_recus_gestes_instantane check ((poste_designation is null and poste_prix is null)
    or (sorte = 'poste' and poste_id like 'devis:%' and poste_designation is not null and poste_prix is not null)),
  constraint devis_recus_gestes_prix_pose check (price_item_id is null or (sorte = 'prix' and prix_poses))
);
-- Une saisie (prix, poste, postes, aucun) par élément, et à part une confirmation « c'est bien le même travail ».
create unique index devis_recus_gestes_saisie_unique on public.devis_recus_gestes (comparaison_id, rang) where sorte <> 'confirme';
create unique index devis_recus_gestes_confirme_unique on public.devis_recus_gestes (comparaison_id, rang) where sorte = 'confirme';
create index devis_recus_gestes_article_idx on public.devis_recus_gestes (article_id) where article_id is not null;
create index devis_recus_gestes_saisi_par_idx on public.devis_recus_gestes (saisi_par) where saisi_par is not null;
comment on table public.devis_recus_gestes is
  'Devis à comparer : les gestes du patron sur une comparaison (Saisie de src/devis-recus/comparaison.ts, et « confirme ») ; ils priment sur le rapprochement. Écrits par devis_recu_geste seulement (20261214100000).';

create table public.devis_recus_depenses (
  id uuid primary key default gen_random_uuid(),
  sorte text not null constraint devis_recus_depenses_sorte check (sorte in ('lecture', 'relecture', 'rapprochement', 'chapitres')),
  etat text not null default 'en_cours' constraint devis_recus_depenses_etat check (etat in ('en_cours', 'solde')),
  resultat text constraint devis_recus_depenses_resultat check (resultat in ('fait', 'echec', 'perime')),
  cout_reserve_usd numeric(12, 6) not null constraint devis_recus_depenses_reserve check (cout_reserve_usd > 0 and cout_reserve_usd <= 100),
  cout_usd numeric(12, 6) not null constraint devis_recus_depenses_cout check (cout_usd between 0 and 100),
  modele text not null constraint devis_recus_depenses_modele check (btrim(modele) <> '' and char_length(modele) <= 100),
  jetons_entree integer not null default 0 constraint devis_recus_depenses_entree check (jetons_entree >= 0),
  jetons_sortie integer not null default 0 constraint devis_recus_depenses_sortie check (jetons_sortie >= 0),
  devis_id uuid references public.devis_recus (id) on delete set null,
  reserve_le timestamptz not null default now(),
  solde_le timestamptz,
  constraint devis_recus_depenses_solde check ((etat = 'solde') = (solde_le is not null and resultat is not null))
);
create index devis_recus_depenses_date_idx on public.devis_recus_depenses (reserve_le);
create index devis_recus_depenses_devis_idx on public.devis_recus_depenses (devis_id) where devis_id is not null;
comment on table public.devis_recus_depenses is
  'Devis à comparer : le registre des appels payants (lecture, relecture, rapprochement, chapitres) pour le plafond du mois. Gardé quand le devis est effacé (devis_id à null). Écrit par devis_recus_reserver et devis_recus_solder (20261214100000).';

-- Les droits : lecture par les administrateurs (et le serveur) ; aucune écriture directe ; rien pour anon.
do $$
declare
  t text;
begin
  foreach t in array array['devis_recus', 'devis_recus_chapitres', 'devis_recus_lignes', 'devis_recus_comparaisons',
                           'devis_recus_rapprochements', 'devis_recus_gestes', 'devis_recus_depenses'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on public.%I to authenticated, service_role', t);
    execute format('create policy "Administrateurs : lecture" on public.%I for select to authenticated using ((select public.is_admin()))', t);
  end loop;
end;
$$;

-- =====================================================================================================================
-- 2. Les écritures.

-- 2a. Enregistrer une lecture : la tâche de fond (clé de service), au nom de l'administrateur qui a déposé le fichier.
create function public.devis_recu_enregistrer(p_document jsonb, p_chapitres jsonb, p_lignes jsonb, p_auteur uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
-- p_document : DevisLu sans chapitres ni lignes (entreprise, localite, numero, date, nature, commune, monnaie, total_lignes,
--   rabais_pct, rabais_montant, arrondi, total_ht, escompte_pct, tva_pct, tva_montant, total_ttc, somme_lignes, somme_brute,
--   lignes_ttc, facteur_net, verdict, controles, informations, notes), plus empreinte_fichier, chemin_fichier, modele,
--   cout_usd, project_id. Toute autre clé est refusée (« nom_fichier » compris : le nom d'origine ne se garde pas ici).
-- p_chapitres : ChapitreRecu[] (rang 0..n-1 dans l'ordre) ; p_lignes : LigneRecue[] (rang 0..n-1 dans l'ordre).
-- Même empreinte déjà lue : « double », rien d'écrit (une nouvelle lecture se fait après l'effacement de l'ancienne : les
-- comparaisons et les gestes tiennent aux rangs de la lecture).
-- Rend { id, action (cree, double), elements, chapitres }.
declare
  v_auteur uuid;
  v_permises text[] := array['entreprise', 'localite', 'numero', 'date', 'nature', 'commune', 'monnaie', 'total_lignes',
    'rabais_pct', 'rabais_montant', 'arrondi', 'total_ht', 'escompte_pct', 'tva_pct', 'tva_montant', 'total_ttc',
    'somme_lignes', 'somme_brute', 'lignes_ttc', 'facteur_net', 'verdict', 'controles', 'informations', 'notes',
    'empreinte_fichier', 'chemin_fichier', 'modele', 'cout_usd', 'project_id'];
  v_cle text;
  v_id uuid;
  v_existant uuid;
  v_nature text[];
  v_project uuid;
  v_n_chap integer;
  v_n_lig integer;
  e jsonb;
  v_o bigint;
  t text;
begin
  perform public.devis_recus_serveur_seulement();
  v_auteur := public.devis_recus_auteur(p_auteur);

  if p_document is null or jsonb_typeof(p_document) <> 'object' then
    raise exception 'Document illisible.' using errcode = '22023';
  end if;
  if p_chapitres is null or jsonb_typeof(p_chapitres) <> 'array' or p_lignes is null or jsonb_typeof(p_lignes) <> 'array' then
    raise exception 'Chapitres et lignes : deux tableaux.' using errcode = '22023';
  end if;
  for v_cle in select jsonb_object_keys(p_document) loop
    if not (v_cle = any (v_permises)) then
      raise exception 'Clé « % » refusée dans le document.', left(v_cle, 40) using errcode = '22023';
    end if;
  end loop;
  v_n_chap := jsonb_array_length(p_chapitres);
  v_n_lig := jsonb_array_length(p_lignes);
  if v_n_lig > 1500 or v_n_chap > 1500 then
    raise exception 'Trop d''éléments : 1500 au plus par devis.' using errcode = '22023';
  end if;
  -- Les rangs : 0, 1, 2… dans l'ordre donné, pour les chapitres comme pour les éléments.
  if exists (select 1 from jsonb_array_elements(p_chapitres) with ordinality x(e, o)
             where jsonb_typeof(x.e) <> 'object' or (x.e ->> 'rang') is distinct from (x.o - 1)::text)
     or exists (select 1 from jsonb_array_elements(p_lignes) with ordinality x(e, o)
                where jsonb_typeof(x.e) <> 'object' or (x.e ->> 'rang') is distinct from (x.o - 1)::text) then
    raise exception 'Les rangs se suivent depuis 0, dans l''ordre.' using errcode = '22023';
  end if;
  -- La nature : seulement des valeurs de la liste, sans doublon.
  if jsonb_typeof(coalesce(p_document -> 'nature', '[]')) <> 'array' then
    raise exception 'Nature des travaux : un tableau.' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct x), '{}') into v_nature from jsonb_array_elements_text(coalesce(p_document -> 'nature', '[]')) x;
  if cardinality(v_nature) <> jsonb_array_length(coalesce(p_document -> 'nature', '[]')) then
    raise exception 'Nature des travaux : une valeur en double.' using errcode = '22023';
  end if;
  -- Les tableaux de textes du document : des phrases du code, ou des informations courtes, sans personne.
  for t in select x from jsonb_array_elements_text(coalesce(p_document -> 'notes', '[]')) x loop
    if not public.devis_recus_texte_sur(t, 500) then
      raise exception 'Une note est refusée (trop longue, ou une coordonnée).' using errcode = '22023';
    end if;
  end loop;
  for e in select x from jsonb_array_elements(coalesce(p_document -> 'informations', '[]')) x loop
    if jsonb_typeof(e) <> 'object' or not public.devis_recus_texte_sur(e ->> 'texte', 200)
       or not public.devis_recus_texte_sur(e ->> 'unite', 20) then
      raise exception 'Une information est refusée (trop longue, ou une coordonnée).' using errcode = '22023';
    end if;
  end loop;
  for e in select x from jsonb_array_elements(coalesce(p_document -> 'controles', '[]')) x loop
    if jsonb_typeof(e) <> 'object' or (e ->> 'nom') is null or not ((e ->> 'nom') = any (array['lignes', 'chapitre', 'ajustements', 'tva', 'ttc']))
       or not ((e ->> 'etat') = any (array['juste', 'écart', 'absent'])) or not public.devis_recus_texte_sur(e ->> 'detail', 300) then
      raise exception 'Un contrôle des totaux est illisible.' using errcode = '22023';
    end if;
  end loop;
  -- Les textes des éléments.
  for e, v_o in select x.e, x.o from jsonb_array_elements(p_lignes) with ordinality x(e, o) loop
    if jsonb_typeof(coalesce(e -> 'travaux', '[]')) <> 'array'
       or exists (select 1 from jsonb_array_elements_text(coalesce(e -> 'travaux', '[]')) w where not public.devis_recus_texte_sur(w, 500)) then
      raise exception 'Élément % : travaux refusés (trop longs, ou une coordonnée).', v_o - 1 using errcode = '22023';
    end if;
    if e -> 'cotes' is not null and jsonb_typeof(e -> 'cotes') not in ('object', 'null') then
      raise exception 'Élément % : cotes illisibles.', v_o - 1 using errcode = '22023';
    end if;
  end loop;
  v_project := nullif(p_document ->> 'project_id', '')::uuid;
  if v_project is not null and not exists (select 1 from public.projects p where p.id = v_project) then
    raise exception 'Chantier introuvable.' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(7325, 1);

  select d.id into v_existant from public.devis_recus d where d.empreinte_fichier = p_document ->> 'empreinte_fichier';
  if v_existant is not null then
    return jsonb_build_object('id', v_existant, 'action', 'double',
      'elements', (select count(*) from public.devis_recus_lignes l where l.devis_id = v_existant),
      'chapitres', (select count(*) from public.devis_recus_chapitres c where c.devis_id = v_existant));
  end if;

  -- Les contraintes des tables refont les autres contrôles (formes, listes fermées, bornes) ; une erreur annule tout.
  insert into public.devis_recus (empreinte_fichier, chemin_fichier, entreprise, localite, numero, date_devis, nature, commune,
    monnaie, total_lignes, rabais_pct, rabais_montant, arrondi, total_ht, escompte_pct, tva_pct, tva_montant, total_ttc,
    somme_lignes, somme_brute, lignes_ttc, facteur_net, verdict_totaux, controles, informations, notes, nombre_elements,
    modele, cout_usd, project_id, depose_par)
  values (p_document ->> 'empreinte_fichier', p_document ->> 'chemin_fichier', btrim(p_document ->> 'entreprise'),
    nullif(btrim(p_document ->> 'localite'), ''), nullif(btrim(p_document ->> 'numero'), ''),
    nullif(p_document ->> 'date', '')::date, v_nature, nullif(btrim(p_document ->> 'commune'), ''),
    coalesce(p_document ->> 'monnaie', 'CHF'),
    (p_document ->> 'total_lignes')::numeric, (p_document ->> 'rabais_pct')::numeric, (p_document ->> 'rabais_montant')::numeric,
    (p_document ->> 'arrondi')::numeric, (p_document ->> 'total_ht')::numeric, (p_document ->> 'escompte_pct')::numeric,
    (p_document ->> 'tva_pct')::numeric, (p_document ->> 'tva_montant')::numeric, (p_document ->> 'total_ttc')::numeric,
    (p_document ->> 'somme_lignes')::numeric, (p_document ->> 'somme_brute')::numeric,
    coalesce((p_document ->> 'lignes_ttc')::boolean, false), (p_document ->> 'facteur_net')::numeric,
    p_document ->> 'verdict', coalesce(p_document -> 'controles', '[]'), coalesce(p_document -> 'informations', '[]'),
    coalesce(p_document -> 'notes', '[]'), v_n_lig, nullif(btrim(p_document ->> 'modele'), ''),
    (p_document ->> 'cout_usd')::numeric, v_project, v_auteur)
  returning id into v_id;

  insert into public.devis_recus_chapitres (devis_id, rang, numero, titre, montant, hors_total, forfait, controle)
  select v_id, (c ->> 'rang')::integer, nullif(btrim(c ->> 'numero'), ''), nullif(btrim(c ->> 'titre'), ''),
    (c ->> 'montant')::numeric, coalesce((c ->> 'hors_total')::boolean, false), coalesce((c ->> 'forfait')::boolean, false),
    c ->> 'controle'
  from jsonb_array_elements(p_chapitres) c;

  insert into public.devis_recus_lignes (devis_id, rang, niveau, chapitre_rang, numero, designation, complement, travaux,
    largeur_mm, hauteur_mm, surface_m2, quantite, unite, prix_unitaire, montant, sorte, hors_total, controle, explication)
  select v_id, (l ->> 'rang')::integer, l ->> 'niveau', (l ->> 'chapitre')::integer, nullif(btrim(l ->> 'numero'), ''),
    btrim(l ->> 'designation'), nullif(btrim(l ->> 'complement'), ''),
    coalesce((select array_agg(w order by o) from jsonb_array_elements_text(coalesce(l -> 'travaux', '[]')) with ordinality t(w, o)), '{}'),
    (l -> 'cotes' ->> 'largeur_mm')::numeric, (l -> 'cotes' ->> 'hauteur_mm')::numeric, (l -> 'cotes' ->> 'surface_m2')::numeric,
    (l ->> 'quantite')::numeric, nullif(btrim(l ->> 'unite'), ''), (l ->> 'prix_unitaire')::numeric, (l ->> 'montant')::numeric,
    l ->> 'sorte', coalesce((l ->> 'hors_total')::boolean, false), l ->> 'controle', nullif(btrim(l ->> 'explication'), '')
  from jsonb_array_elements(p_lignes) l;

  -- Les sommes refaites par la base : nette (déductions comprises) et brute (sans les déductions), des éléments qui entrent
  -- dans le total et ont un montant, au centime (comme lecture-devis.ts).
  if (select round(coalesce(sum(l.montant), 0), 2) from public.devis_recus_lignes l
      where l.devis_id = v_id and not l.hors_total and l.montant is not null)
       <> (select round(d.somme_lignes, 2) from public.devis_recus d where d.id = v_id)
     or (select round(coalesce(sum(l.montant), 0), 2) from public.devis_recus_lignes l
         where l.devis_id = v_id and not l.hors_total and l.montant is not null and l.sorte <> 'deduction')
       <> (select round(d.somme_brute, 2) from public.devis_recus d where d.id = v_id) then
    raise exception 'La somme des lignes ne correspond pas aux lignes envoyées.' using errcode = '22023';
  end if;
  -- Un élément de niveau « chapitre » est un chapitre sans lignes, et il le nomme.
  if exists (select 1 from public.devis_recus_lignes l
             left join public.devis_recus_chapitres c on c.devis_id = l.devis_id and c.rang = l.chapitre_rang
             where l.devis_id = v_id and l.niveau = 'chapitre' and not coalesce(c.forfait, false)) then
    raise exception 'Un élément « chapitre » doit nommer un chapitre sans lignes.' using errcode = '22023';
  end if;

  return jsonb_build_object('id', v_id, 'action', 'cree', 'elements', v_n_lig, 'chapitres', v_n_chap);
end;
$$;

revoke all on function public.devis_recu_enregistrer(jsonb, jsonb, jsonb, uuid) from public, anon, authenticated, service_role;
grant execute on function public.devis_recu_enregistrer(jsonb, jsonb, jsonb, uuid) to service_role;
comment on function public.devis_recu_enregistrer(jsonb, jsonb, jsonb, uuid) is
  'Devis à comparer : écrit la lecture d''un fichier (document, chapitres, éléments) en une transaction, après les contrôles (clés permises, rangs, listes fermées, bornes, textes sans coordonnée). Même empreinte : « double », rien d''écrit. Clé de service au nom d''un administrateur (20261214100000).';

-- 2b. Ouvrir une comparaison (ou retrouver celle qui existe).
create function public.devis_recu_comparaison(p_devis uuid, p_company uuid, p_cible text, p_quote uuid default null, p_auteur uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
-- Rend { id, action (cree, existe) }. Une comparaison dont le devis cible a été effacé ne compte plus : elle n'est jamais
-- rendue ici.
declare
  v_auteur uuid;
  v_id uuid;
begin
  v_auteur := public.devis_recus_auteur(p_auteur);
  if p_devis is null or p_company is null then
    raise exception 'Le devis reçu et l''entreprise sont obligatoires.' using errcode = '22023';
  end if;
  if p_cible is null or p_cible not in ('prix_poses', 'devis') then
    raise exception 'Cible inconnue (prix_poses ou devis).' using errcode = '22023';
  end if;
  if (p_cible = 'devis') <> (p_quote is not null) then
    raise exception 'Un devis se nomme pour la cible « devis », et seulement pour elle.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.devis_recus d where d.id = p_devis) then
    raise exception 'Devis reçu introuvable.' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.companies c where c.id = p_company) then
    raise exception 'Entreprise introuvable.' using errcode = 'P0002';
  end if;
  if p_quote is not null and not exists (select 1 from public.quotes q where q.id = p_quote and q.company_id = p_company) then
    raise exception 'Ce devis n''est pas un devis de cette entreprise.' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(7325, 1);
  select c.id into v_id from public.devis_recus_comparaisons c
  where c.devis_id = p_devis and c.company_id = p_company and c.cible = p_cible and c.quote_id is not distinct from p_quote
    and c.devis_efface_le is null;
  if v_id is not null then
    return jsonb_build_object('id', v_id, 'action', 'existe');
  end if;
  insert into public.devis_recus_comparaisons (devis_id, company_id, cible, quote_id, cree_par)
  values (p_devis, p_company, p_cible, p_quote, v_auteur)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'action', 'cree');
end;
$$;

revoke all on function public.devis_recu_comparaison(uuid, uuid, text, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.devis_recu_comparaison(uuid, uuid, text, uuid, uuid) to authenticated, service_role;
comment on function public.devis_recu_comparaison(uuid, uuid, text, uuid, uuid) is
  'Devis à comparer : ouvre la comparaison d''un devis reçu pour une entreprise et une cible (prix_poses, ou devis + un devis de cette entreprise), ou rend celle qui existe (jamais une comparaison dont le devis a été effacé). Un administrateur, ou la clé de service en son nom (20261214100000).';

-- Contrôle d'un poste nommé par une comparaison : un article de la bibliothèque de l'entreprise (uuid), ou un poste d'un de
-- ses devis (« devis:<id>:<place> » : la position à cette place, chiffrée, comme postesDuDevis). Lecture seule de price_items
-- et de quotes. Rend { refus } ou { designation, prix } : pour un poste de devis, sa désignation et son prix d'aujourd'hui
-- (l'instantané à garder) ; si l'écran a envoyé ceux qu'il a vus (p_designation, p_prix) et qu'ils ne sont plus les mêmes,
-- refus « votre devis a changé ». Pour un article : { designation: null, prix: null }.
create function public.devis_recus_poste_controle(p_company uuid, p_poste text, p_article uuid, p_designation text, p_prix numeric)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_m text[];
  v_pos jsonb;
  v_designation text;
  v_prix numeric;
begin
  if p_poste is null or char_length(p_poste) not between 1 and 100 then
    return jsonb_build_object('refus', 'poste illisible');
  end if;
  if p_article is not null and not exists (select 1 from public.price_items pi where pi.id = p_article and pi.company_id = p_company) then
    return jsonb_build_object('refus', 'article absent des prix de cette entreprise');
  end if;
  if p_poste ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if not exists (select 1 from public.price_items pi where pi.id = p_poste::uuid and pi.company_id = p_company) then
      return jsonb_build_object('refus', 'poste absent des prix de cette entreprise');
    end if;
    if p_designation is not null or p_prix is not null then
      return jsonb_build_object('refus', 'désignation et prix se gardent pour un poste de devis seulement');
    end if;
    return jsonb_build_object('designation', null, 'prix', null);
  end if;
  v_m := regexp_match(p_poste, '^devis:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([0-9]{1,4})$');
  if v_m is null then
    return jsonb_build_object('refus', 'poste illisible');
  end if;
  select q.positions -> (v_m[2]::integer) into v_pos
  from public.quotes q where q.id = v_m[1]::uuid and q.company_id = p_company;
  if not found then
    return jsonb_build_object('refus', 'devis absent de cette entreprise');
  end if;
  if v_pos is null or jsonb_typeof(v_pos) <> 'object' or jsonb_typeof(v_pos -> 'unit_price') <> 'number' then
    return jsonb_build_object('refus', 'ce poste n''est plus dans votre devis : choisissez-le à nouveau');
  end if;
  v_designation := coalesce(v_pos ->> 'designation', '');
  v_prix := (v_pos ->> 'unit_price')::numeric;
  if (p_designation is not null and p_designation is distinct from v_designation)
     or (p_prix is not null and p_prix is distinct from v_prix) then
    return jsonb_build_object('refus', 'votre devis a changé depuis : choisissez ce poste à nouveau');
  end if;
  return jsonb_build_object('designation', left(v_designation, 2000), 'prix', v_prix);
end;
$$;
revoke all on function public.devis_recus_poste_controle(uuid, text, uuid, text, numeric) from public, anon, authenticated, service_role;
comment on function public.devis_recus_poste_controle(uuid, text, uuid, text, numeric) is
  'Devis à comparer : un poste nommé est-il à cette entreprise (article de sa bibliothèque, ou « devis:<id>:<place> » d''un de ses devis, chiffré) ? Rend { refus } ou l''instantané { designation, prix } d''un poste de devis (refus si l''écran en a vu d''autres). Lecture seule (20261214100000).';

-- Le choix porté par une saisie ou un rapprochement, réduit à ce qui fait le prix comparé (sorte, prix, unité, poste et son
-- instantané, article, composition) : deux choix égaux par cette clé sont le même choix. Les mots du patron et la case
-- « aussi dans mes prix posés » n'en font pas partie (ils ne changent pas le prix comparé). null : aucun choix.
create function public.devis_recus_choix(p_sorte text, p_prix numeric, p_unite text, p_poste text, p_article uuid,
  p_poste_designation text, p_poste_prix numeric, p_postes jsonb)
returns jsonb
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case when p_sorte is null then null else jsonb_build_object('sorte', p_sorte, 'prix', p_prix, 'unite', p_unite,
    'poste', p_poste, 'article', p_article, 'poste_designation', p_poste_designation, 'poste_prix', p_poste_prix,
    'postes', p_postes) end;
$$;
revoke all on function public.devis_recus_choix(text, numeric, text, text, uuid, text, numeric, jsonb) from public, anon, authenticated, service_role;
comment on function public.devis_recus_choix(text, numeric, text, text, uuid, text, numeric, jsonb) is
  'Devis à comparer : le choix d''une saisie ou d''un rapprochement, réduit à ce qui fait le prix comparé ; sert à retirer une confirmation quand le choix change (20261214100000).';

-- Le nombre de mots d'un texte, compté comme gestes.ts (motsDuPatron) : les espaces réduits, puis les morceaux non vides.
create function public.devis_recus_nombre_de_mots(p_texte text)
returns integer
language sql
immutable
parallel safe
set search_path = ''
as $$
  select coalesce(cardinality(array_remove(regexp_split_to_array(btrim(regexp_replace(coalesce(p_texte, ''), '\s+', ' ', 'g')), ' '), '')), 0);
$$;
revoke all on function public.devis_recus_nombre_de_mots(text) from public, anon, authenticated, service_role;
comment on function public.devis_recus_nombre_de_mots(text) is
  'Devis à comparer : le nombre de mots d''un texte, compté comme motsDuPatron (src/devis-recus/gestes.ts) (20261214100000).';

-- Une composition : [{ poste_id, quantite, article_id?, poste_designation?, poste_prix? }], 1 à 200 postes, quantités de plus
-- de 0 à 1 000 000. Rend la composition propre (ces clés seulement ; l'instantané d'un poste de devis rempli par la base), ou
-- lève 22023.
create function public.devis_recus_composition(p_company uuid, p_postes jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  e jsonb;
  v_q numeric;
  v_c jsonb;
  v_out jsonb := '[]';
begin
  if p_postes is null or jsonb_typeof(p_postes) <> 'array' or jsonb_array_length(p_postes) not between 1 and 200 then
    raise exception 'Composition illisible : de 1 à 200 postes.' using errcode = '22023';
  end if;
  for e in select x from jsonb_array_elements(p_postes) x loop
    if jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'quantite') <> 'number' then
      raise exception 'Composition illisible.' using errcode = '22023';
    end if;
    if (e -> 'poste_prix') is not null and jsonb_typeof(e -> 'poste_prix') not in ('number', 'null') then
      raise exception 'Composition illisible : prix du poste.' using errcode = '22023';
    end if;
    v_q := (e ->> 'quantite')::numeric;
    if v_q <= 0 or v_q > 1000000 then
      raise exception 'Quantité hors bornes dans la composition.' using errcode = '22023';
    end if;
    v_c := public.devis_recus_poste_controle(p_company, e ->> 'poste_id', nullif(e ->> 'article_id', '')::uuid,
      e ->> 'poste_designation', (e ->> 'poste_prix')::numeric);
    if v_c ? 'refus' then
      raise exception 'Composition refusée : %.', v_c ->> 'refus' using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('poste_id', e ->> 'poste_id', 'quantite', v_q,
      'article_id', nullif(e ->> 'article_id', ''), 'poste_designation', v_c -> 'designation', 'poste_prix', v_c -> 'prix')));
  end loop;
  return v_out;
end;
$$;
revoke all on function public.devis_recus_composition(uuid, jsonb) from public, anon, authenticated, service_role;
comment on function public.devis_recus_composition(uuid, jsonb) is
  'Devis à comparer : contrôle une composition (postes de l''entreprise, quantités) et la rend propre, avec l''instantané de chaque poste de devis (20261214100000).';

-- 2c. Le rapprochement d'une comparaison : remplace tous ses rapprochements.
create function public.devis_recu_rapprocher(p_comparaison uuid, p_lignes jsonb, p_auteur uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
-- p_lignes : [{ rang, origine (bibliotheque, devis), confiance (identique, haute, moyenne, faible), poste_id, article_id,
--   poste_designation?, poste_prix?, postes ([{ poste_id, quantite, article_id?, poste_designation?, poste_prix? }]), note }],
--   un par élément au plus ; poste_id ou postes, pas les deux. Pour un poste d'un de ses devis, la base garde sa désignation
--   et son prix d'aujourd'hui ; ceux envoyés, s'ils diffèrent, refusent le tout (« votre devis a changé »).
-- Comparaison dont le devis a été effacé : refus 55000. Un élément sans saisie du patron dont le rapprochement change (ou
-- disparaît) perd sa confirmation « c'est bien le même travail » ; renvoyé à l'identique, il la garde.
-- Rend { comparaison, rapprochements, confirmations_retirees }.
declare
  v_comp public.devis_recus_comparaisons;
  e jsonb;
  v_c jsonb;
  v_postes jsonb;
  v_n integer := 0;
  v_avant jsonb;
  v_retirees integer;
begin
  perform public.devis_recus_auteur(p_auteur);
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' or jsonb_array_length(p_lignes) > 1500 then
    raise exception 'Rapprochements : un tableau de 1500 éléments au plus.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(7325, 1);
  select c.* into v_comp from public.devis_recus_comparaisons c where c.id = p_comparaison;
  if v_comp.id is null then
    raise exception 'Comparaison introuvable.' using errcode = 'P0002';
  end if;
  if v_comp.devis_efface_le is not null then
    raise exception 'Votre devis a été effacé : cette comparaison se lit seulement.' using errcode = '55000';
  end if;
  -- Les choix d'avant, par élément, pour retirer ensuite les confirmations dont le choix a changé.
  select coalesce(jsonb_object_agg(r.rang::text, public.devis_recus_choix('rapprochement', null, null, r.poste_id, r.article_id,
           r.poste_designation, r.poste_prix, r.postes)), '{}')
  into v_avant
  from public.devis_recus_rapprochements r where r.comparaison_id = v_comp.id;
  delete from public.devis_recus_rapprochements r where r.comparaison_id = v_comp.id;
  for e in select x from jsonb_array_elements(p_lignes) x loop
    if jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'rang') <> 'number' then
      raise exception 'Rapprochement illisible.' using errcode = '22023';
    end if;
    if (e -> 'poste_prix') is not null and jsonb_typeof(e -> 'poste_prix') not in ('number', 'null') then
      raise exception 'Rapprochement illisible : prix du poste.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.devis_recus_lignes l where l.devis_id = v_comp.devis_id and l.rang = (e ->> 'rang')::integer) then
      raise exception 'Élément % absent du devis reçu.', e ->> 'rang' using errcode = '22023';
    end if;
    v_postes := null;
    v_c := jsonb_build_object('designation', null, 'prix', null);
    if e -> 'postes' is not null and jsonb_typeof(e -> 'postes') <> 'null' then
      v_postes := public.devis_recus_composition(v_comp.company_id, e -> 'postes');
    end if;
    if nullif(e ->> 'poste_id', '') is not null then
      v_c := public.devis_recus_poste_controle(v_comp.company_id, e ->> 'poste_id', nullif(e ->> 'article_id', '')::uuid,
        e ->> 'poste_designation', (e ->> 'poste_prix')::numeric);
      if v_c ? 'refus' then
        raise exception 'Élément % : %.', e ->> 'rang', v_c ->> 'refus' using errcode = '22023';
      end if;
    end if;
    insert into public.devis_recus_rapprochements (comparaison_id, rang, origine, confiance, poste_id, article_id,
      poste_designation, poste_prix, postes, note)
    values (v_comp.id, (e ->> 'rang')::integer, e ->> 'origine', e ->> 'confiance', nullif(e ->> 'poste_id', ''),
      case when nullif(e ->> 'poste_id', '') is not null then nullif(e ->> 'article_id', '')::uuid end,
      v_c ->> 'designation', (v_c ->> 'prix')::numeric, v_postes, nullif(btrim(e ->> 'note'), ''));
    v_n := v_n + 1;
  end loop;
  -- Une confirmation ne vaut que pour le choix en place quand elle a été donnée : là où le patron n'a pas de saisie (sa
  -- saisie, elle, ne change pas ici), un rapprochement nouveau, changé ou retiré retire sa confirmation. Un rapprochement
  -- renvoyé à l'identique la garde.
  delete from public.devis_recus_gestes g
  where g.comparaison_id = v_comp.id and g.sorte = 'confirme'
    and not exists (select 1 from public.devis_recus_gestes s where s.comparaison_id = v_comp.id and s.rang = g.rang and s.sorte <> 'confirme')
    and (v_avant -> g.rang::text) is distinct from (
      select public.devis_recus_choix('rapprochement', null, null, r.poste_id, r.article_id, r.poste_designation, r.poste_prix, r.postes)
      from public.devis_recus_rapprochements r where r.comparaison_id = v_comp.id and r.rang = g.rang);
  get diagnostics v_retirees = row_count;
  return jsonb_build_object('comparaison', v_comp.id, 'rapprochements', v_n, 'confirmations_retirees', v_retirees);
end;
$$;

revoke all on function public.devis_recu_rapprocher(uuid, jsonb, uuid) from public, anon, authenticated, service_role;
grant execute on function public.devis_recu_rapprocher(uuid, jsonb, uuid) to authenticated, service_role;
comment on function public.devis_recu_rapprocher(uuid, jsonb, uuid) is
  'Devis à comparer : remplace les rapprochements d''une comparaison (un par élément ; un poste ou une composition de postes de l''entreprise, relus en lecture seule, avec l''instantané d''un poste de devis). Refus 55000 si son devis a été effacé. Un administrateur, ou la clé de service en son nom (20261214100000).';

-- 2d. Un geste du patron.
create function public.devis_recu_geste(p_comparaison uuid, p_rang integer, p_geste jsonb, p_auteur uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
-- p_geste (relu avant par le serveur, relireSaisie) :
--   { sorte: "prix", prix, designation (ses mots), unite (celle qu'il a choisie, si le devis reçu n'en imprime pas),
--     prix_poses (booléen), price_item_id (le prix posé créé par son geste) }
--   { sorte: "poste", poste_id, article_id, poste_designation, poste_prix } (les deux derniers : ce qu'il a vu d'un poste de
--     devis ; la base garde ceux d'aujourd'hui, et refuse s'ils diffèrent)
--   { sorte: "postes", postes: [{ poste_id, quantite, article_id?, poste_designation?, poste_prix? }] }
--   { sorte: "aucun" } : il retire le rapprochement ;
--   { sorte: "confirme" } : « c'est bien le même travail » (à part : une saisie et une confirmation peuvent coexister) ;
--   { sorte: "effacer" } : sa saisie est retirée (la ligne revient au rapprochement) ;
--   { sorte: "deconfirmer" } : sa confirmation est retirée.
-- Une saisie remplace la saisie précédente du même élément. La confirmation ne vaut que pour le choix en place quand elle
-- a été donnée : toute saisie qui change le choix (prix, unité, poste, composition, « aucun ») et « effacer » (qui rend la
-- ligne au rapprochement) la retirent ; le même choix renvoyé à l'identique la garde ; « deconfirmer » ne change rien
-- d'autre. Comparaison dont le devis a été effacé : refus 55000 (lecture seule).
-- Rend { geste (la ligne, ou null), action, confirmation_retiree }.
declare
  v_auteur uuid;
  v_comp public.devis_recus_comparaisons;
  v_ligne public.devis_recus_lignes;
  v_sorte text;
  v_cles text[];
  v_cle text;
  v_prix numeric;
  v_mots text;
  v_unite text;
  v_c jsonb := jsonb_build_object('designation', null, 'prix', null);
  v_article uuid;
  v_item uuid;
  v_postes jsonb;
  v_row public.devis_recus_gestes;
  v_avant jsonb;
  v_apres jsonb;
  v_retiree boolean := false;
begin
  v_auteur := public.devis_recus_auteur(p_auteur);
  if p_geste is null or jsonb_typeof(p_geste) <> 'object' then
    raise exception 'Geste illisible.' using errcode = '22023';
  end if;
  v_sorte := p_geste ->> 'sorte';
  v_cles := case v_sorte
    when 'prix' then array['sorte', 'prix', 'designation', 'unite', 'prix_poses', 'price_item_id']
    when 'poste' then array['sorte', 'poste_id', 'article_id', 'poste_designation', 'poste_prix']
    when 'postes' then array['sorte', 'postes']
    when 'aucun' then array['sorte']
    when 'confirme' then array['sorte']
    when 'effacer' then array['sorte']
    when 'deconfirmer' then array['sorte'] end;
  if v_cles is null then
    raise exception 'Geste inconnu.' using errcode = '22023';
  end if;
  for v_cle in select jsonb_object_keys(p_geste) loop
    if not (v_cle = any (v_cles)) then
      raise exception 'Clé « % » refusée pour un geste « % ».', left(v_cle, 40), v_sorte using errcode = '22023';
    end if;
  end loop;

  perform pg_advisory_xact_lock(7325, 1);
  select c.* into v_comp from public.devis_recus_comparaisons c where c.id = p_comparaison;
  if v_comp.id is null then
    raise exception 'Comparaison introuvable.' using errcode = 'P0002';
  end if;
  if v_comp.devis_efface_le is not null then
    raise exception 'Votre devis a été effacé : cette comparaison se lit seulement.' using errcode = '55000';
  end if;
  select l.* into v_ligne from public.devis_recus_lignes l where l.devis_id = v_comp.devis_id and l.rang = p_rang;
  if v_ligne.rang is null then
    raise exception 'Élément absent du devis reçu.' using errcode = '22023';
  end if;

  if v_sorte = 'effacer' then
    delete from public.devis_recus_gestes g where g.comparaison_id = v_comp.id and g.rang = p_rang and g.sorte <> 'confirme';
    -- Sa saisie retirée, la ligne revient au rapprochement : un autre choix, la confirmation part avec elle. Sans saisie,
    -- rien ne change et la confirmation reste.
    if found then
      delete from public.devis_recus_gestes g where g.comparaison_id = v_comp.id and g.rang = p_rang and g.sorte = 'confirme';
      v_retiree := found;
    end if;
    return jsonb_build_object('geste', null, 'action', 'efface', 'confirmation_retiree', v_retiree);
  elsif v_sorte = 'deconfirmer' then
    delete from public.devis_recus_gestes g where g.comparaison_id = v_comp.id and g.rang = p_rang and g.sorte = 'confirme';
    return jsonb_build_object('geste', null, 'action', 'efface');
  elsif v_sorte = 'confirme' then
    insert into public.devis_recus_gestes (comparaison_id, rang, sorte, saisi_par)
    values (v_comp.id, p_rang, 'confirme', v_auteur)
    on conflict (comparaison_id, rang) where sorte = 'confirme' do update set saisi_par = excluded.saisi_par, saisi_le = now()
    returning * into v_row;
    return jsonb_build_object('geste', to_jsonb(v_row), 'action', 'enregistre', 'confirmation_retiree', false);
  end if;

  if v_sorte = 'prix' then
    if jsonb_typeof(p_geste -> 'prix') <> 'number' then
      raise exception 'Prix invalide : un montant en CHF.' using errcode = '22023';
    end if;
    v_prix := (p_geste ->> 'prix')::numeric;
    if v_prix < 0 or v_prix > 10000000 then
      raise exception 'Prix invalide : un montant en CHF, 10 000 000 au plus.' using errcode = '22023';
    end if;
    v_mots := btrim(regexp_replace(coalesce(p_geste ->> 'designation', ''), '\s+', ' ', 'g'));
    if v_mots = '' or not public.devis_recus_texte_sur(v_mots, 500) then
      raise exception 'Vos mots pour ce travail : non vides, 500 caractères au plus, sans coordonnée.' using errcode = '22023';
    end if;
    -- Le dernier rempart de motsDuPatron : jusqu'à quatre mots, leur désignation est permise (« Échafaudage ») ; au-delà,
    -- jamais leur désignation telle quelle.
    if public.devis_recus_nombre_de_mots(v_mots) > 4 and public.cle_texte(v_mots) = public.cle_texte(v_ligne.designation) then
      raise exception 'Ces mots sont ceux de l''autre entreprise : écrivez les vôtres.' using errcode = '22023';
    end if;
    if (p_geste -> 'unite') is not null and jsonb_typeof(p_geste -> 'unite') not in ('string', 'null') then
      raise exception 'Unité illisible.' using errcode = '22023';
    end if;
    v_unite := nullif(btrim(p_geste ->> 'unite'), '');
    if not public.devis_recus_texte_sur(v_unite, 20) then
      raise exception 'Unité : 20 caractères au plus.' using errcode = '22023';
    end if;
    if p_geste -> 'prix_poses' is not null and jsonb_typeof(p_geste -> 'prix_poses') <> 'boolean' then
      raise exception '« Aussi dans mes prix posés » : oui ou non.' using errcode = '22023';
    end if;
    v_item := nullif(p_geste ->> 'price_item_id', '')::uuid;
    if v_item is not null and not exists (select 1 from public.price_items pi where pi.id = v_item and pi.company_id = v_comp.company_id) then
      raise exception 'Ce prix posé n''est pas dans les prix de cette entreprise.' using errcode = '22023';
    end if;
  elsif v_sorte = 'poste' then
    if (p_geste -> 'poste_prix') is not null and jsonb_typeof(p_geste -> 'poste_prix') not in ('number', 'null') then
      raise exception 'Prix du poste illisible.' using errcode = '22023';
    end if;
    v_article := nullif(p_geste ->> 'article_id', '')::uuid;
    v_c := public.devis_recus_poste_controle(v_comp.company_id, p_geste ->> 'poste_id', v_article,
      p_geste ->> 'poste_designation', (p_geste ->> 'poste_prix')::numeric);
    if v_c ? 'refus' then
      raise exception 'Geste refusé : %.', v_c ->> 'refus' using errcode = '22023';
    end if;
  elsif v_sorte = 'postes' then
    v_postes := public.devis_recus_composition(v_comp.company_id, p_geste -> 'postes');
  end if;

  -- Le choix en place avant ce geste : sa saisie, sinon le rapprochement.
  select coalesce(
    (select public.devis_recus_choix(g.sorte, g.prix, g.unite, g.poste_id, g.article_id, g.poste_designation, g.poste_prix, g.postes)
     from public.devis_recus_gestes g where g.comparaison_id = v_comp.id and g.rang = p_rang and g.sorte <> 'confirme'),
    (select public.devis_recus_choix('rapprochement', null, null, r.poste_id, r.article_id, r.poste_designation, r.poste_prix, r.postes)
     from public.devis_recus_rapprochements r where r.comparaison_id = v_comp.id and r.rang = p_rang))
  into v_avant;
  delete from public.devis_recus_gestes g where g.comparaison_id = v_comp.id and g.rang = p_rang and g.sorte <> 'confirme';
  insert into public.devis_recus_gestes (comparaison_id, rang, sorte, prix, designation, unite, poste_id, article_id,
    poste_designation, poste_prix, postes, prix_poses, price_item_id, saisi_par)
  values (v_comp.id, p_rang, v_sorte, v_prix, case when v_sorte = 'prix' then v_mots end, v_unite,
    case when v_sorte = 'poste' then p_geste ->> 'poste_id' end, v_article,
    v_c ->> 'designation', (v_c ->> 'prix')::numeric, v_postes,
    v_sorte = 'prix' and coalesce((p_geste ->> 'prix_poses')::boolean, true), v_item, v_auteur)
  returning * into v_row;
  -- Une confirmation ne vaut que pour le choix en place quand elle a été donnée : un choix changé la retire ; le même
  -- choix renvoyé à l'identique (même prix et unité, même poste et instantané, même composition) la garde.
  v_apres := public.devis_recus_choix(v_row.sorte, v_row.prix, v_row.unite, v_row.poste_id, v_row.article_id,
    v_row.poste_designation, v_row.poste_prix, v_row.postes);
  if v_apres is distinct from v_avant then
    delete from public.devis_recus_gestes g where g.comparaison_id = v_comp.id and g.rang = p_rang and g.sorte = 'confirme';
    v_retiree := found;
  end if;
  return jsonb_build_object('geste', to_jsonb(v_row), 'action', 'enregistre', 'confirmation_retiree', v_retiree);
end;
$$;

revoke all on function public.devis_recu_geste(uuid, integer, jsonb, uuid) from public, anon, authenticated, service_role;
grant execute on function public.devis_recu_geste(uuid, integer, jsonb, uuid) to authenticated, service_role;
comment on function public.devis_recu_geste(uuid, integer, jsonb, uuid) is
  'Devis à comparer : enregistre un geste du patron sur un élément d''une comparaison (prix, ses mots et son unité ; poste ; postes ; aucun ; confirme ; effacer ; deconfirmer), après les contrôles (postes de l''entreprise relus en lecture seule, instantané d''un poste de devis, prix borné, mots non vides, leur désignation permise jusqu''à quatre mots). Refus 55000 si son devis a été effacé. N''écrit jamais dans price_items. Un administrateur, ou la clé de service en son nom (20261214100000).';

-- 2e. Relier un devis reçu à un chantier ou à l'architecte qui l'a remis (ou le délier : null).
create function public.devis_recu_relier(p_devis uuid, p_project uuid default null, p_auteur uuid default null,
  p_architecte uuid default null, p_lien text default 'chantier')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
-- p_lien : « chantier » (p_project ; p_architecte doit être vide) ou « architecte » (p_architecte ; p_project doit être vide).
-- Le lien nommé est posé, ou retiré si sa valeur est null ; l'autre ne change pas. Rend { id, project_id, architect_id }.
declare
  v_d public.devis_recus;
begin
  perform public.devis_recus_auteur(p_auteur);
  if p_lien is null or p_lien not in ('chantier', 'architecte') then
    raise exception 'Lien inconnu (chantier ou architecte).' using errcode = '22023';
  end if;
  if (p_lien = 'chantier' and p_architecte is not null) or (p_lien = 'architecte' and p_project is not null) then
    raise exception 'Un lien à la fois : le chantier, ou l''architecte.' using errcode = '22023';
  end if;
  if p_project is not null and not exists (select 1 from public.projects p where p.id = p_project) then
    raise exception 'Chantier introuvable.' using errcode = 'P0002';
  end if;
  if p_architecte is not null and not exists (select 1 from public.architects a where a.id = p_architecte) then
    raise exception 'Architecte introuvable.' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(7325, 1);
  if p_lien = 'chantier' then
    update public.devis_recus d set project_id = p_project where d.id = p_devis returning d.* into v_d;
  else
    update public.devis_recus d set architect_id = p_architecte where d.id = p_devis returning d.* into v_d;
  end if;
  if v_d.id is null then
    raise exception 'Devis reçu introuvable.' using errcode = 'P0002';
  end if;
  return jsonb_build_object('id', v_d.id, 'project_id', v_d.project_id, 'architect_id', v_d.architect_id);
end;
$$;
revoke all on function public.devis_recu_relier(uuid, uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.devis_recu_relier(uuid, uuid, uuid, uuid, text) to authenticated, service_role;
comment on function public.devis_recu_relier(uuid, uuid, uuid, uuid, text) is
  'Devis à comparer : relie un devis reçu à un chantier (p_lien « chantier », p_project) ou à l''architecte qui l''a remis (p_lien « architecte », p_architecte), ou le délie (null). Un administrateur, ou la clé de service en son nom (20261214100000).';

-- 2e bis. Poser le résumé d'une comparaison (calculé par le code), pour la liste.
create function public.devis_recu_resume_poser(p_comparaison uuid, p_resume jsonb, p_auteur uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
-- p_resume : la forme de devis_recus_resume_valide, ou null (à recalculer). Permis aussi sur une comparaison dont le devis
-- a été effacé (ce n'est pas un geste). Rend { id, resume_le }.
declare
  v_le timestamptz;
begin
  perform public.devis_recus_auteur(p_auteur);
  if not public.devis_recus_resume_valide(p_resume) then
    raise exception 'Résumé illisible : mot du verdict, écart, part comparée, lignes sans prix et leur montant, lignes en alerte, rien d''autre.'
      using errcode = '22023';
  end if;
  update public.devis_recus_comparaisons c
  set resume = p_resume, resume_le = case when p_resume is null then null else clock_timestamp() end
  where c.id = p_comparaison
  returning c.resume_le into v_le;
  if not found then
    raise exception 'Comparaison introuvable.' using errcode = 'P0002';
  end if;
  return jsonb_build_object('id', p_comparaison, 'resume_le', v_le);
end;
$$;
revoke all on function public.devis_recu_resume_poser(uuid, jsonb, uuid) from public, anon, authenticated, service_role;
grant execute on function public.devis_recu_resume_poser(uuid, jsonb, uuid) to authenticated, service_role;
comment on function public.devis_recu_resume_poser(uuid, jsonb, uuid) is
  'Devis à comparer : pose (ou efface : null) le résumé d''une comparaison calculé par le code, après le contrôle de sa forme. Un administrateur, ou la clé de service en son nom (20261214100000).';

-- 2f. Retirer une comparaison (ses rapprochements et ses gestes partent avec elle).
create function public.devis_recu_comparaison_retirer(p_comparaison uuid, p_auteur uuid default null)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
begin
  perform public.devis_recus_auteur(p_auteur);
  perform pg_advisory_xact_lock(7325, 1);
  delete from public.devis_recus_comparaisons c where c.id = p_comparaison;
  return found;
end;
$$;
revoke all on function public.devis_recu_comparaison_retirer(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.devis_recu_comparaison_retirer(uuid, uuid) to authenticated, service_role;
comment on function public.devis_recu_comparaison_retirer(uuid, uuid) is
  'Devis à comparer : retire une comparaison, ses rapprochements et ses gestes ; rend vrai si elle existait. Les prix posés créés par ses gestes restent. Un administrateur, ou la clé de service en son nom (20261214100000).';

-- 2g. Effacer un devis reçu : gestes, rapprochements, comparaisons, lignes, chapitres et lecture, en une transaction.
create function public.devis_recu_retirer(p_devis uuid, p_auteur uuid default null)
returns text
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
-- Rend le chemin du fichier dans le seau « devis-recus », à supprimer ensuite par l'API du stockage ; null si le devis
-- n'existait pas (déjà effacé). Si la suppression du fichier échoue, devis_recus_fichiers_orphelins le retrouve.
declare
  v_chemin text;
begin
  perform public.devis_recus_auteur(p_auteur);
  if p_devis is null then
    raise exception 'Devis reçu obligatoire.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(7325, 1);
  delete from public.devis_recus d where d.id = p_devis returning d.chemin_fichier into v_chemin;
  return v_chemin;
end;
$$;
revoke all on function public.devis_recu_retirer(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.devis_recu_retirer(uuid, uuid) to authenticated, service_role;
comment on function public.devis_recu_retirer(uuid, uuid) is
  'Devis à comparer : efface un devis reçu et tout ce qui en dépend (cascade) ; rend le chemin du fichier à retirer du seau, null s''il n''existait pas. Les prix posés créés par ses gestes et les dépenses du registre restent. Un administrateur, ou la clé de service en son nom (20261214100000).';

-- 2h. Le ménage : les fichiers du seau qu'aucune lecture ne cite.
create function public.devis_recus_fichiers_orphelins(p_age interval default interval '1 day')
returns setof text
language plpgsql
stable
security definer
set search_path = ''
as $$
-- Les fichiers du seau « devis-recus » déposés depuis plus de p_age (un jour par défaut : un fichier tout juste déposé attend
-- sa lecture), qu'aucune ligne de devis_recus ne cite, et qu'aucune tâche « devis_recu » en file ou en cours ne lit. À retirer
-- par l'API du stockage.
begin
  perform public.devis_recus_serveur_seulement();
  if p_age is null or p_age < interval '0' then
    raise exception 'Âge invalide.' using errcode = '22023';
  end if;
  return query
  select o.name from storage.objects o
  where o.bucket_id = 'devis-recus' and o.created_at <= now() - p_age
    and not exists (select 1 from public.devis_recus d where d.chemin_fichier = o.name)
    and not exists (select 1 from public.jobs j where j.type = 'devis_recu' and j.status in ('queued', 'running')
                    and j.payload ->> 'md5' = left(o.name, 32))
  order by o.name;
end;
$$;
revoke all on function public.devis_recus_fichiers_orphelins(interval) from public, anon, authenticated, service_role;
grant execute on function public.devis_recus_fichiers_orphelins(interval) to service_role;
comment on function public.devis_recus_fichiers_orphelins(interval) is
  'Devis à comparer : les fichiers du seau « devis-recus » sans lecture (et sans tâche en cours), plus vieux que p_age (un jour). Pour le ménage du matin ; clé de service (20261214100000).';

-- =====================================================================================================================
-- 3. Le plafond du mois.

alter table public.app_settings
  add column devis_recus_budget_usd numeric(10, 2) not null default 5
    constraint app_settings_devis_recus_budget check (devis_recus_budget_usd between 0 and 10000),
  add column devis_recus_budget_change_le timestamptz,
  add column devis_recus_budget_change_par uuid references auth.users (id) on delete set null;
comment on column public.app_settings.devis_recus_budget_usd is
  'Plafond de dépense des devis à comparer (lecture, relecture, rapprochement, chapitres), en dollars par mois civil (heure de Zurich). 5 au départ (décision du patron du 11.12.2026). Réglé par devis_recus_regler_budget (20261214100000).';

create function public.devis_recus_budget()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
-- { budget_usd, periode_debut, periode_fin, depense_usd, reste_usd, appels, en_cours, en_cours_usd, change_le, change_par }.
-- Dépensé : la somme des coûts du registre du mois, réservations en cours comprises à leur coût au pire. Security definer :
-- app_settings est fermée à l'équipe.
declare
  v_debut timestamptz := date_trunc('month', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich';
  v_fin timestamptz := (date_trunc('month', now() at time zone 'Europe/Zurich') + interval '1 month') at time zone 'Europe/Zurich';
  v_budget numeric;
  v_le timestamptz;
  v_par uuid;
  v_depense numeric;
  v_n integer;
  v_en_cours integer;
  v_en_cours_usd numeric;
begin
  if not (coalesce((select public.is_admin()), false) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé aux administrateurs.' using errcode = '42501';
  end if;
  select s.devis_recus_budget_usd, s.devis_recus_budget_change_le, s.devis_recus_budget_change_par
  into v_budget, v_le, v_par
  from public.app_settings s where s.id;
  select coalesce(sum(r.cout_usd), 0), count(*)::integer, count(*) filter (where r.etat = 'en_cours')::integer,
         coalesce(sum(r.cout_usd) filter (where r.etat = 'en_cours'), 0)
  into v_depense, v_n, v_en_cours, v_en_cours_usd
  from public.devis_recus_depenses r where r.reserve_le >= v_debut and r.reserve_le < v_fin;
  v_budget := coalesce(v_budget, 5);
  return jsonb_build_object('budget_usd', v_budget, 'periode_debut', v_debut, 'periode_fin', v_fin,
    'depense_usd', round(v_depense, 4), 'reste_usd', round(greatest(v_budget - v_depense, 0), 4), 'appels', v_n,
    'en_cours', v_en_cours, 'en_cours_usd', round(v_en_cours_usd, 4), 'change_le', v_le, 'change_par', v_par);
end;
$$;
revoke all on function public.devis_recus_budget() from public, anon, authenticated, service_role;
grant execute on function public.devis_recus_budget() to authenticated, service_role;
comment on function public.devis_recus_budget() is
  'Devis à comparer : le plafond du mois civil en cours (budget, dépensé, reste, appels, réservations en cours). Un administrateur ou la clé de service (20261214100000).';

create function public.devis_recus_regler_budget(p_budget_usd numeric, p_auteur uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_auteur uuid;
begin
  v_auteur := public.devis_recus_auteur(p_auteur);
  if p_budget_usd is null or p_budget_usd < 0 or p_budget_usd > 10000 or p_budget_usd <> round(p_budget_usd, 2) then
    raise exception 'Le plafond est un montant en dollars de 0 à 10 000, au centime.' using errcode = '22023';
  end if;
  update public.app_settings s
  set devis_recus_budget_usd = p_budget_usd, devis_recus_budget_change_le = now(), devis_recus_budget_change_par = v_auteur
  where s.id;
  if not found then
    insert into public.app_settings (id, devis_recus_budget_usd, devis_recus_budget_change_le, devis_recus_budget_change_par)
    values (true, p_budget_usd, now(), v_auteur)
    on conflict (id) do update set devis_recus_budget_usd = excluded.devis_recus_budget_usd,
      devis_recus_budget_change_le = excluded.devis_recus_budget_change_le,
      devis_recus_budget_change_par = excluded.devis_recus_budget_change_par;
  end if;
  return public.devis_recus_budget();
end;
$$;
revoke all on function public.devis_recus_regler_budget(numeric, uuid) from public, anon, authenticated, service_role;
grant execute on function public.devis_recus_regler_budget(numeric, uuid) to authenticated, service_role;
comment on function public.devis_recus_regler_budget(numeric, uuid) is
  'Devis à comparer : fixe le plafond mensuel (0 à 10 000 dollars, au centime). Un administrateur, ou la clé de service en son nom (20261214100000).';

create function public.devis_recus_reserver(p_sorte text, p_cout_au_pire numeric, p_modele text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
-- Avant un appel payant. Rend { accorde, raison (plafond_a_zero, plafond_atteint ; null si accordé), message, depense_id,
-- budget_usd, depense_usd, reste_usd } ; reste_usd : avant la réservation (refus) ou après (accord). Les réservations de plus
-- de 20 minutes sans solde sont d'abord soldées d'office (« perime », au coût réservé).
declare
  v_debut timestamptz := date_trunc('month', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich';
  v_budget numeric;
  v_depense numeric;
  v_reste numeric;
  v_refus text;
  v_id uuid;
begin
  perform public.devis_recus_serveur_seulement();
  if p_sorte is null or p_sorte not in ('lecture', 'relecture', 'rapprochement', 'chapitres') then
    raise exception 'Sorte inconnue (lecture, relecture, rapprochement, chapitres).' using errcode = '22023';
  end if;
  if p_cout_au_pire is null or p_cout_au_pire <= 0 or p_cout_au_pire > 100 then
    raise exception 'Le coût au pire est un montant de plus de 0 à 100 dollars.' using errcode = '22023';
  end if;
  if nullif(btrim(p_modele), '') is null or char_length(p_modele) > 100 then
    raise exception 'Le modèle est obligatoire (100 caractères au plus).' using errcode = '22023';
  end if;
  -- Une réservation à la fois, tous processus confondus, jusqu'à la fin de la transaction.
  perform pg_advisory_xact_lock(7325, 2);
  update public.devis_recus_depenses r set etat = 'solde', resultat = 'perime', solde_le = now()
  where r.etat = 'en_cours' and r.reserve_le < now() - interval '20 minutes';
  select coalesce(s.devis_recus_budget_usd, 5) into v_budget from public.app_settings s where s.id;
  v_budget := coalesce(v_budget, 5);
  select coalesce(sum(r.cout_usd), 0) into v_depense from public.devis_recus_depenses r where r.reserve_le >= v_debut;
  v_reste := greatest(v_budget - v_depense, 0);
  v_refus := case when v_budget <= 0 then 'plafond_a_zero' when v_reste < p_cout_au_pire then 'plafond_atteint' end;
  if v_refus is not null then
    return jsonb_build_object('accorde', false, 'raison', v_refus,
      'message', case v_refus when 'plafond_a_zero' then 'Le plafond des devis à comparer est à 0 $ : rien ne part.'
                 else 'Le plafond du mois ne couvre pas cet appel.' end,
      'depense_id', null, 'budget_usd', v_budget, 'depense_usd', round(v_depense, 6), 'reste_usd', round(v_reste, 6));
  end if;
  insert into public.devis_recus_depenses (sorte, cout_reserve_usd, cout_usd, modele)
  values (p_sorte, p_cout_au_pire, p_cout_au_pire, btrim(p_modele))
  returning id into v_id;
  return jsonb_build_object('accorde', true, 'raison', null, 'message', 'Appel réservé.', 'depense_id', v_id,
    'budget_usd', v_budget, 'depense_usd', round(v_depense + p_cout_au_pire, 6), 'reste_usd', round(v_reste - p_cout_au_pire, 6));
end;
$$;
revoke all on function public.devis_recus_reserver(text, numeric, text) from public, anon, authenticated, service_role;
grant execute on function public.devis_recus_reserver(text, numeric, text) to service_role;
comment on function public.devis_recus_reserver(text, numeric, text) is
  'Devis à comparer : réserve le coût au pire d''un appel payant sous le plafond du mois, ou refuse (plafond_a_zero, plafond_atteint). Clé de service (20261214100000).';

create function public.devis_recus_solder(p_depense uuid, p_resultat text, p_cout_usd numeric,
  p_jetons_entree integer default 0, p_jetons_sortie integer default 0, p_modele text default null, p_devis uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
-- Une seule fois : le coût réel remplace le coût au pire (il peut le dépasser : c'est la vérité, le plafond le comptera).
declare
  v_ligne public.devis_recus_depenses;
begin
  perform public.devis_recus_serveur_seulement();
  if p_resultat is null or p_resultat not in ('fait', 'echec') then
    raise exception 'Résultat inconnu (fait ou echec).' using errcode = '22023';
  end if;
  if p_cout_usd is null or p_cout_usd < 0 or p_cout_usd > 100 then
    raise exception 'Le coût est un montant de 0 à 100 dollars.' using errcode = '22023';
  end if;
  if coalesce(p_jetons_entree, 0) < 0 or coalesce(p_jetons_sortie, 0) < 0 then
    raise exception 'Jetons négatifs.' using errcode = '22023';
  end if;
  if p_modele is not null and (btrim(p_modele) = '' or char_length(p_modele) > 100) then
    raise exception 'Modèle illisible.' using errcode = '22023';
  end if;
  if p_devis is not null and not exists (select 1 from public.devis_recus d where d.id = p_devis) then
    raise exception 'Devis reçu introuvable.' using errcode = 'P0002';
  end if;
  select r.* into v_ligne from public.devis_recus_depenses r where r.id = p_depense for update;
  if v_ligne.id is null then
    raise exception 'Réservation introuvable.' using errcode = 'P0002';
  end if;
  if v_ligne.etat <> 'en_cours' then
    raise exception 'Cette réservation est déjà soldée.' using errcode = '55000';
  end if;
  update public.devis_recus_depenses r
  set etat = 'solde', resultat = p_resultat, solde_le = now(), cout_usd = round(p_cout_usd, 6),
      jetons_entree = coalesce(p_jetons_entree, 0), jetons_sortie = coalesce(p_jetons_sortie, 0),
      modele = coalesce(btrim(p_modele), r.modele), devis_id = coalesce(p_devis, r.devis_id)
  where r.id = p_depense
  returning r.* into v_ligne;
  return jsonb_build_object('solde', true, 'depense', to_jsonb(v_ligne));
end;
$$;
revoke all on function public.devis_recus_solder(uuid, text, numeric, integer, integer, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.devis_recus_solder(uuid, text, numeric, integer, integer, text, uuid) to service_role;
comment on function public.devis_recus_solder(uuid, text, numeric, integer, integer, text, uuid) is
  'Devis à comparer : solde une réservation de devis_recus_reserver, une seule fois (coût réel, résultat, jetons, modèle, devis lu). Clé de service (20261214100000).';

-- Après l'enregistrement : relier au devis lu les dépenses soldées avant lui (la lecture, une relecture, des tranches).
create function public.devis_recus_depenses_relier(p_depenses uuid[], p_devis uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
-- Rend le nombre de dépenses reliées. Une dépense déjà reliée à un autre devis : refus (22023). Déjà reliée à ce devis : sans
-- effet. Une dépense inconnue : refus (P0002).
declare
  v_n integer;
begin
  perform public.devis_recus_serveur_seulement();
  if p_devis is null or p_depenses is null or cardinality(p_depenses) not between 1 and 50 then
    raise exception 'Un devis et de 1 à 50 dépenses.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.devis_recus d where d.id = p_devis) then
    raise exception 'Devis reçu introuvable.' using errcode = 'P0002';
  end if;
  if (select count(*) from public.devis_recus_depenses r where r.id = any (p_depenses))
     <> (select count(distinct x) from unnest(p_depenses) x) then
    raise exception 'Dépense introuvable.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.devis_recus_depenses r where r.id = any (p_depenses) and r.devis_id is not null and r.devis_id <> p_devis) then
    raise exception 'Une de ces dépenses est déjà reliée à un autre devis.' using errcode = '22023';
  end if;
  update public.devis_recus_depenses r set devis_id = p_devis where r.id = any (p_depenses) and r.devis_id is null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.devis_recus_depenses_relier(uuid[], uuid) from public, anon, authenticated, service_role;
grant execute on function public.devis_recus_depenses_relier(uuid[], uuid) to service_role;
comment on function public.devis_recus_depenses_relier(uuid[], uuid) is
  'Devis à comparer : relie au devis lu les dépenses soldées avant son enregistrement (jamais une dépense d''un autre devis). Clé de service (20261214100000).';

-- =====================================================================================================================
-- 4. La lecture lourde : « les prix des autres », par travail, pour une entreprise du patron.

create function public.devis_recus_prix_par_travail(
  p_company uuid,
  p_recherche text default null,
  p_limite integer default 200,
  p_decalage integer default 0
)
returns table (
  article_id uuid,
  designation text,
  unite text,
  monnaie text,
  devis integer,
  lignes integer,
  prix_min numeric,
  prix_median numeric,
  prix_max numeric,
  facteur_inconnu integer,
  premier_le date,
  dernier_le date,
  total integer
)
language plpgsql
stable
security invoker
set search_path = ''
set lock_timeout = '7s'
as $$
#variable_conflict use_column
-- Les lignes chiffrées des devis reçus COMPARÉS À CETTE ENTREPRISE (une comparaison vivante ; prix unitaire > 0, ni déduction,
-- ni forfait), leur prix net (× le facteur
-- propre de leur chapitre s'il en a un, × facteur_net ; tel qu'imprimé si le facteur est inconnu, compté dans
-- facteur_inconnu). Regroupées par l'article de SA bibliothèque (p_company) que lui a donné la dernière comparaison de cette
-- entreprise qui dit quelque chose de la ligne (ordre de création ; son geste d'abord, puis le rapprochement ; un geste
-- « prix », « postes » ou « aucun » retire l'article), sinon par désignation simplifiée et unité commune
-- (devis_recus_unite_commune : « Pce(s) », « pce », « pièce » font un seul groupe, rendu « pce »). La désignation
-- rendue est la sienne pour un article, la leur sinon (écran d'administrateur, jamais montré à un client).
-- Lecture lourde : elle prend la place de la file commune (7320, 1), comme les lectures de public.file_commune().
declare
  v_motifs text[];
  v_debut timestamptz;
begin
  if not (coalesce((select public.is_admin()), false) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé aux administrateurs.' using errcode = '42501';
  end if;
  if p_company is null then
    raise exception 'L''entreprise est obligatoire.' using errcode = '22023';
  end if;
  if p_limite is null or p_limite < 1 or p_limite > 1000 then
    raise exception 'De 1 à 1000 lignes par page.' using errcode = '22023';
  end if;
  if p_decalage is null or p_decalage < 0 then
    raise exception 'Décalage négatif.' using errcode = '22023';
  end if;

  v_debut := clock_timestamp();
  begin
    perform pg_advisory_xact_lock(7320, 1);
  exception when lock_not_available then
    raise sqlstate 'PGRST' using
      message = json_build_object('code', 'YZ503',
        'message', 'Base occupee : la lecture n''a pas pu passer dans la file commune.',
        'details', format('devis_recus_prix_par_travail attendait depuis %s ms.', round(extract(epoch from clock_timestamp() - v_debut) * 1000)),
        'hint', 'Reessayer dans un instant.')::text,
      detail = json_build_object('status', 503, 'headers', json_build_object())::text;
  end;

  select array_agg('%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%')
  into v_motifs
  from (select w from regexp_split_to_table(coalesce(public.cle_texte(left(p_recherche, 100)), ''), ' ') with ordinality s(w, o)
        where w <> '' order by o limit 10) m;

  return query
  with fc as (
    -- Le facteur propre d'un chapitre (facteursDesChapitres, src/devis-recus/totaux.ts) : sous-total juste, dans le total,
    -- au moins une déduction parmi ses lignes ; son sous-total ÷ ses lignes brutes, à 6 décimales, entre 0 et 1. Seulement
    -- quand le facteur du devis est connu (sinon leurs prix sont pris tels qu'imprimés).
    select c.devis_id, c.rang, round(c.montant / sum(li.montant) filter (where li.sorte <> 'deduction'), 6) as f
    from public.devis_recus_chapitres c
    join public.devis_recus d on d.id = c.devis_id and d.facteur_net is not null
    join public.devis_recus_lignes li on li.devis_id = c.devis_id and li.chapitre_rang = c.rang
      and li.montant is not null and not li.hors_total
    where c.controle = 'juste' and c.montant is not null and not c.hors_total
    group by c.devis_id, c.rang, c.montant
    having bool_or(li.sorte = 'deduction') and coalesce(sum(li.montant) filter (where li.sorte <> 'deduction'), 0) <> 0
  ), l as (
    select li.devis_id, li.designation as leur, li.unite as unite_lue, d.monnaie as km,
      li.prix_unitaire * coalesce(fc.f, 1) * coalesce(d.facteur_net, 1) as pnet, d.facteur_net is null as inconnu,
      coalesce(d.date_devis, (d.depose_le at time zone 'Europe/Zurich')::date) as le,
      a.art
    from public.devis_recus_lignes li
    join public.devis_recus d on d.id = li.devis_id
      -- Seulement les devis comparés à cette entreprise (une comparaison vivante).
      and exists (select 1 from public.devis_recus_comparaisons cv
                  where cv.devis_id = d.id and cv.company_id = p_company and cv.devis_efface_le is null)
    left join fc on fc.devis_id = li.devis_id and fc.rang = li.chapitre_rang and fc.f > 0 and fc.f <= 1
    -- L'article : la dernière comparaison de cette entreprise (ordre de création) qui dit quelque chose de cette ligne ; son
    -- geste d'abord (« poste » : son article ; « prix », « postes », « aucun » : pas d'article), sinon son rapprochement.
    left join lateral (
      select case when g.sorte = 'poste' then g.article_id when g.sorte is not null then null else r.article_id end as art
      from public.devis_recus_comparaisons c
      left join public.devis_recus_gestes g on g.comparaison_id = c.id and g.rang = li.rang and g.sorte <> 'confirme'
      left join public.devis_recus_rapprochements r on r.comparaison_id = c.id and r.rang = li.rang
      where c.devis_id = li.devis_id and c.company_id = p_company and (g.id is not null or r.rang is not null)
      order by c.ordre desc
      limit 1
    ) a on true
    where li.niveau = 'ligne' and li.sorte not in ('deduction', 'forfait') and li.prix_unitaire > 0
  ), k as (
    select l.*, pi.designation as la_sienne, pi.unit as son_unite,
      case when pi.id is not null then 'a:' || pi.id::text
           else 't:' || coalesce(public.cle_texte(l.leur), '') || '|' || coalesce(public.devis_recus_unite_commune(l.unite_lue), '') end as cle
    from l
    left join public.price_items pi on pi.id = l.art and pi.company_id = p_company
  ), g as (
    select k.cle, k.km,
      (array_agg(k.art order by k.le desc) filter (where k.cle like 'a:%'))[1] as article_id,
      coalesce(max(k.la_sienne), (array_agg(k.leur order by k.le desc, k.leur))[1]) as designation,
      coalesce(max(k.son_unite), max(public.devis_recus_unite_commune(k.unite_lue))) as unite,
      count(distinct k.devis_id)::integer as devis, count(*)::integer as lignes,
      round(min(k.pnet), 2) as prix_min,
      round((percentile_cont(0.5) within group (order by k.pnet))::numeric, 2) as prix_median,
      round(max(k.pnet), 2) as prix_max,
      (count(*) filter (where k.inconnu))::integer as facteur_inconnu,
      min(k.le) as premier_le, max(k.le) as dernier_le,
      bool_or(v_motifs is null or (coalesce(public.cle_texte(k.leur), '') || ' ' || coalesce(public.cle_texte(k.la_sienne), '')) like all (v_motifs)) as trouve
    from k
    group by k.cle, k.km
  )
  select g.article_id, g.designation, g.unite, g.km, g.devis, g.lignes, g.prix_min, g.prix_median, g.prix_max,
    g.facteur_inconnu, g.premier_le, g.dernier_le, (count(*) over ())::integer
  from g
  where g.trouve
  order by g.devis desc, coalesce(public.cle_texte(g.designation), ''), g.unite nulls last, g.km, g.cle
  limit p_limite offset p_decalage;
end;
$$;

revoke all on function public.devis_recus_prix_par_travail(uuid, text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.devis_recus_prix_par_travail(uuid, text, integer, integer) to authenticated, service_role;
comment on function public.devis_recus_prix_par_travail(uuid, text, integer, integer) is
  'Devis à comparer, « les prix des autres », pour les devis comparés à cette entreprise : par article de sa bibliothèque rapproché (sinon par désignation simplifiée et unité commune), le nombre de devis, le prix net le plus bas, médian et le plus haut, et les dates. Lecture lourde, par la file commune (verrou 7320, 1). Lit price_items, n''y écrit jamais. Administrateurs (20261214100000).';

-- Les entreprises du patron qui ont au moins une comparaison vivante : pour que l'écran « les prix des autres » choisisse la
-- bonne d'office (celle qui a le plus de devis comparés, puis la plus récente). Légère : un regroupement des comparaisons.
create function public.devis_recus_entreprises_comparees()
returns table (company_id uuid, devis integer, comparaisons integer, derniere timestamptz)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (coalesce((select public.is_admin()), false) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé aux administrateurs.' using errcode = '42501';
  end if;
  return query
  select c.company_id, count(distinct c.devis_id)::integer, count(*)::integer, max(c.cree_le)
  from public.devis_recus_comparaisons c
  where c.devis_efface_le is null
  group by c.company_id
  order by count(distinct c.devis_id) desc, max(c.cree_le) desc, c.company_id;
end;
$$;
revoke all on function public.devis_recus_entreprises_comparees() from public, anon, authenticated, service_role;
grant execute on function public.devis_recus_entreprises_comparees() to authenticated, service_role;
comment on function public.devis_recus_entreprises_comparees() is
  'Devis à comparer : les entreprises qui ont au moins une comparaison vivante (devis comparés, comparaisons, la plus récente), la première étant celle à choisir d''office. Légère, hors de la file commune. Administrateurs (20261214100000).';

-- =====================================================================================================================
-- 5. Le seau des fichiers déposés : privé, réservé aux administrateurs.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('devis-recus', 'devis-recus', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Limitées au seau « devis-recus ». Pas de règle « update » : un fichier déposé n'est jamais remplacé.
create policy "Administrateurs : dépôt des devis reçus" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'devis-recus' and (select public.is_admin())
    and name ~ '^[0-9a-f]{32}\.(pdf|jpg|jpeg|png|webp)$');
create policy "Administrateurs : lecture des devis reçus" on storage.objects
  for select to authenticated using (bucket_id = 'devis-recus' and (select public.is_admin()));
create policy "Administrateurs : suppression des devis reçus" on storage.objects
  for delete to authenticated using (bucket_id = 'devis-recus' and (select public.is_admin()));

-- =====================================================================================================================
-- 6. Le type de tâche « devis_recu » : la lecture d'un devis déposé (une tâche par fichier). Les autres types, inchangés.
-- En dernier, pour tenir le verrou sur jobs le moins longtemps.

alter table public.jobs drop constraint jobs_type_check;
alter table public.jobs
  add constraint jobs_type_check check (type in ('collect','dossier','draft','drafts','daily','followups','architects','digest','estimate','quote','contact','achats','devis_recu'));

create unique index jobs_devis_recu_un_fichier_unique on public.jobs ((payload ->> 'md5'))
  where type = 'devis_recu' and status in ('queued', 'running');
-- Les tâches « devis_recu » portent le nom d'origine du fichier, le nom de l'autre entreprise et, pendant la lecture, le devis
-- lu : réservées aux administrateurs. La règle « Équipe : lecture des tâches » (20261028190000, is_team_member()) reste ; cette
-- règle RESTRICTIVE s'y ajoute (les deux doivent laisser passer) : les autres types gardent exactement leur comportement. Aucune
-- règle d'insertion, de modification ni de suppression n'existe sur jobs : l'équipe et anon n'y écrivent rien ; seule la clé
-- de service (qui passe outre les règles) crée, relance et finit une tâche. Ni vue, ni publication temps réel sur jobs.
create policy "Administrateurs : tâches des devis à comparer" on public.jobs
  as restrictive for select to anon, authenticated
  using (type <> 'devis_recu' or (select public.is_admin()));

comment on index public.jobs_devis_recu_un_fichier_unique is
  'Une seule tâche « devis_recu » en file ou en cours par fichier (empreinte md5) : un second dépôt simultané reçoit 23505 (20261214100000).';

notify pgrst, 'reload schema';
