-- Les motifs d'une recherche et la provenance du site d'une fiche (20261211100000). Quatrième relecture, après l'essai payant
-- du 4.12.2026 (28 fiches, 2,08 $).
--
-- 1. Pourquoi une recherche n'a rien donné : architectes_recherches.motifs, un tableau de codes courts écrits par le code
--    (« modele_rien_rendu », « page_illisible », « nom_absent_de_la_page », « site_interdit », « confiance_faible »,
--    « coordonnee_privee »…). La liste n'est PAS figée ici (le code l'écrit et la fait évoluer) ; la base borne seulement :
--    20 codes au plus, 1 à 60 caractères chacun, jamais quelque chose qui ressemble à une coordonnée (ni « @ », ni sept
--    chiffres de suite une fois retirés espaces, points, tirets, barres, parenthèses et « + »), ni caractère de contrôle
--    (public.motifs_valides, contrôle architectes_recherches_motifs). Posés par coordonnees_solder, nouveau paramètre
--    facultatif en fin de liste p_motifs (l'ancienne version est retirée dans la même transaction ; un appel par noms qui
--    marchait marche toujours). Lus par l'équipe comme le reste du registre. Les lignes existantes restent sans motifs.
-- 2. D'où vient le site d'une fiche : architects.website_provenance, « manuel » (saisi ou changé par un membre),
--    « verifie » (vérifié par la recherche, posé par la clé de service seulement), ou null (on ne sait pas). Le déclencheur
--    architects_site_provenance :
--      - site effacé : provenance vide ;
--      - un membre (rôle authenticated) qui saisit ou change le site : « manuel », quoi qu'il envoie ; un membre ne change
--        jamais la provenance seule ;
--      - la clé de service ou un script : la provenance qu'il donne (« verifie » s'il l'a vérifié) ; un site changé sans
--        provenance donnée devient vide (on ne sait pas).
--    architecte_ajouter pose « manuel » pour un site donné. architectes_chercher rend website_provenance pour chaque fiche.
--    L'existant reste vide, SAUF les sites écrits par la recherche, prouvés par le registre : la fiche a un site, une ligne
--    du registre pour elle dit site_trouve (le code ne le dit que d'un site vérifié puis écrit, jamais par-dessus un site),
--    et la fiche n'a pas été modifiée depuis le solde de cette ligne (updated_at <= solde_le). 8 fiches dans la base locale
--    le 4.12.2026 ; updated_at n'avance pas.
--
-- Le développeur : coordonnees_solder(…, p_motifs => [...]) ; l'écriture du site vérifié par la recherche passe
-- website_provenance: 'verifie' avec le site (src/architects/coordonnees.ts) ; le code peut alors croire un site
-- « manuel » ou « verifie ».
-- Compatible : le code en ligne n'écrit ni motifs ni provenance ; ce qu'il écrit (site saisi par un membre) reçoit
-- « manuel ». Aucune fonction de note touchée. Essais : supabase/tests/motifs_et_provenance.sql.
-- Défaire : docs/defaire/20261211100000_motifs_et_provenance.sql (le premier de la série).

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- =====================================================================================================================
-- 1. Les motifs.

create function public.motifs_valides(p_motifs text[])
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select p_motifs is null
    or (cardinality(p_motifs) <= 20
        and not exists (
          select 1 from unnest(p_motifs) m
          where m is null or char_length(m) not between 1 and 60 or m ~ '[[:cntrl:]]' or position('@' in m) > 0
             or regexp_replace(m, '[[:space:].()/+-]', '', 'g') ~ '[0-9]{7}'));
$$;

comment on function public.motifs_valides(text[]) is
  'Les motifs d''une recherche sont acceptables : 20 au plus, 1 à 60 caractères, sans « @ » ni sept chiffres de suite (jamais une coordonnée), sans caractère de contrôle (20261211100000).';

revoke all on function public.motifs_valides(text[]) from public, anon, authenticated, service_role;
grant execute on function public.motifs_valides(text[]) to authenticated, service_role;

alter table public.architectes_recherches
  add column motifs text[] constraint architectes_recherches_motifs check (public.motifs_valides(motifs));

comment on column public.architectes_recherches.motifs is
  'Pourquoi rien n''a été retenu : codes courts écrits par le code (liste non figée), posés par coordonnees_solder (20261211100000).';

drop function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean);

create function public.coordonnees_solder(
  p_recherche uuid,
  p_resultat text,
  p_cout_usd numeric,
  p_jetons_entree integer default 0,
  p_jetons_sortie integer default 0,
  p_recherches_web integer default 0,
  p_modele text default null,
  p_erreur text default null,
  p_email_trouve boolean default false,
  p_telephone_trouve boolean default false,
  p_site_trouve boolean default false,
  p_motifs text[] default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
-- Solde une réservation : une seule fois, sur cette ligne seulement. Le coût réel remplace le coût au pire (il peut le
-- dépasser : c'est la vérité, le plafond le comptera). p_modele : le modèle réellement servi (null : celui de la
-- réservation). Une erreur est obligatoire pour « echec » et refusée sinon. p_motifs (20261211100000) : les codes courts qui
-- disent pourquoi rien n'a été retenu (« modele_rien_rendu », « page_illisible »…), écrits par le code ; 20 au plus, 60
-- caractères chacun, jamais une coordonnée (ni « @ », ni sept chiffres de suite) ; vides et doublons retirés.
-- Rend { solde, recherche } (la ligne, to_jsonb).
declare
  v_ligne public.architectes_recherches;
  v_motifs text[];
begin
  if (select auth.role()) in ('anon', 'authenticated') then
    raise exception 'Réservé au serveur.' using errcode = '42501';
  end if;
  if p_recherche is null then
    raise exception 'La recherche est obligatoire.' using errcode = '22023';
  end if;
  if p_resultat is null or p_resultat not in ('trouve', 'partiel', 'rien', 'echec') then
    raise exception 'Résultat inconnu (trouve, partiel, rien ou echec).' using errcode = '22023';
  end if;
  if (p_resultat = 'echec') <> (nullif(btrim(p_erreur), '') is not null) then
    raise exception 'Une erreur se donne pour un échec, et seulement pour un échec.' using errcode = '22023';
  end if;
  if p_cout_usd is null or p_cout_usd < 0 or p_cout_usd > 100 then
    raise exception 'Le coût est un montant de 0 à 100 dollars.' using errcode = '22023';
  end if;
  if coalesce(p_jetons_entree, 0) < 0 or coalesce(p_jetons_sortie, 0) < 0 or coalesce(p_recherches_web, 0) not between 0 and 100 then
    raise exception 'Jetons ou recherches web hors limites.' using errcode = '22023';
  end if;
  -- Les motifs : sans espaces autour, sans vides ni doublons (dans l'ordre donné), puis contrôlés.
  select array_agg(m order by o) into v_motifs
  from (select btrim(x) as m, min(o) as o from unnest(p_motifs) with ordinality u(x, o)
        where nullif(btrim(x), '') is not null group by btrim(x)) d;
  if not public.motifs_valides(v_motifs) then
    raise exception 'Motifs refusés : 20 codes au plus, de 60 caractères au plus, sans coordonnée (ni « @ », ni sept chiffres de suite).'
      using errcode = '22023';
  end if;
  select r.* into v_ligne from public.architectes_recherches r where r.id = p_recherche for update;
  if v_ligne.id is null then
    raise exception 'Recherche introuvable.' using errcode = 'P0002';
  end if;
  if v_ligne.etat <> 'en_cours' then
    raise exception 'Cette recherche est déjà soldée.' using errcode = '55000';
  end if;
  update public.architectes_recherches r
  set etat = 'solde', solde_le = now(), resultat = p_resultat, cout_usd = round(p_cout_usd, 6),
      jetons_entree = coalesce(p_jetons_entree, 0), jetons_sortie = coalesce(p_jetons_sortie, 0),
      recherches_web = coalesce(p_recherches_web, 0), modele = coalesce(nullif(btrim(p_modele), ''), r.modele),
      erreur = left(nullif(btrim(p_erreur), ''), 1000),
      email_trouve = coalesce(p_email_trouve, false), telephone_trouve = coalesce(p_telephone_trouve, false),
      site_trouve = coalesce(p_site_trouve, false),
      motifs = v_motifs
  where r.id = p_recherche
  returning r.* into v_ligne;
  return jsonb_build_object('solde', true, 'recherche', to_jsonb(v_ligne));
end;
$$;

comment on function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean, text[]) is
  'Solde une réservation de coordonnees_reserver, une seule fois : coût réel, résultat, jetons, recherches web, modèle servi, erreur, motifs. Clé de service (20261209100000, 20261211100000).';

revoke all on function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean, text[]) from public, anon, authenticated, service_role;
grant execute on function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean, text[]) to service_role;

-- =====================================================================================================================
-- 2. La provenance du site.

alter table public.architects
  add column website_provenance text constraint architects_website_provenance check (website_provenance in ('manuel', 'verifie')),
  add constraint architects_website_provenance_site check (website is not null or website_provenance is null);

comment on column public.architects.website_provenance is
  '« manuel » : site saisi par un membre ; « verifie » : vérifié par la recherche (clé de service) ; null : on ne sait pas (20261211100000).';

create function public.architects_site_provenance()
returns trigger
language plpgsql
set search_path = ''
as $$
-- Avant création, et avant modification du site ou de sa provenance (voir l'en-tête de 20261211100000).
declare
  v_change boolean := tg_op = 'INSERT' or new.website is distinct from old.website;
begin
  if nullif(btrim(new.website), '') is null then
    new.website_provenance := null;
  elsif (select auth.role()) = 'authenticated' then
    new.website_provenance := case when v_change then 'manuel' else old.website_provenance end;
  elsif v_change and tg_op = 'UPDATE' and new.website_provenance is not distinct from old.website_provenance then
    -- Un site changé par le serveur sans dire d'où il vient : on ne sait pas.
    new.website_provenance := null;
  end if;
  return new;
end;
$$;

revoke all on function public.architects_site_provenance() from public, anon, authenticated, service_role;

create trigger architects_site_provenance
  before insert or update of website, website_provenance on public.architects
  for each row execute function public.architects_site_provenance();

-- L'existant : seulement ce que le registre prouve, sans avancer updated_at.
alter table public.architects disable trigger architects_updated_at;
update public.architects a
set website_provenance = 'verifie'
where a.website is not null and a.website_provenance is null
  and exists (select 1 from public.architectes_recherches r
              where r.architect_id = a.id and r.site_trouve and r.etat = 'solde' and a.updated_at <= r.solde_le);
alter table public.architects enable trigger architects_updated_at;

create or replace function public.architecte_ajouter(
  p_nom text,
  p_cle text,
  p_canton text default null,
  p_adresse text default null,
  p_email text default null,
  p_telephone text default null,
  p_site text default null,
  p_notes text default null,
  p_nature text default null,
  p_bureau_id uuid default null
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
-- Ajoute une fiche (origine « main ») : un bureau ou une personne. p_cle : architectNameKey(p_nom) de
-- src/architects/normalize.ts ; la base vérifie seulement sa forme. p_nature : « bureau », « personne », ou vide (alors
-- public.nature_de_nom(p_nom)). p_bureau_id : pour une personne, son bureau (une fiche « bureau ») ; donné sans nature, la
-- fiche est une personne. Un e-mail donné : email_confidence « manuel » ; un téléphone donné : phone_confidence « manuel »,
-- sans page source (20261209100000) ; un site donné : website_provenance « manuel » (20261211100000).
-- Rend { action, message, bureau, existante, conseil } :
--   action « cree » : bureau = la fiche créée ; existante et conseil nuls ;
--   action « existe » (même nom normalisé : rien n'est écrit) : bureau = la fiche existante (comme avant) ; message selon
--   ce qu'EST la fiche existante (« Un bureau porte déjà ce nom. », « Une personne porte déjà ce nom. », « Une fiche porte
--   déjà ce nom. ») ; existante = { id, name, nature, canton, localite } pour « Ouvrir sa fiche » ; conseil = que faire
--   s'il s'agit de quelqu'un d'autre.
declare
  v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g'));
  v_cle text := btrim(coalesce(p_cle, ''));
  v_canton text := nullif(upper(btrim(coalesce(p_canton, ''))), '');
  v_adresse text := nullif(btrim(regexp_replace(coalesce(p_adresse, ''), '\s+', ' ', 'g')), '');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_tel text := nullif(btrim(regexp_replace(coalesce(p_telephone, ''), '\s+', ' ', 'g')), '');
  v_site text := nullif(btrim(coalesce(p_site, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_nature text := nullif(lower(btrim(coalesce(p_nature, ''))), '');
  v_ligne public.architects;
  v_action text := 'cree';
begin
  if not ((select public.is_team_member()) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  if char_length(v_nom) < 2 then
    raise exception 'Le nom est obligatoire.' using errcode = '22023';
  end if;
  if char_length(v_nom) > 200 then
    raise exception 'Le nom est trop long (200 caractères au maximum).' using errcode = '22023';
  end if;
  if v_nom ~ '[[:cntrl:]]' then
    raise exception 'Le nom contient des caractères illisibles.' using errcode = '22023';
  end if;
  if v_cle !~ '^[a-z0-9]+( [a-z0-9]+)*$' or char_length(v_cle) < 3 or char_length(v_cle) > 200 then
    raise exception 'Ce nom ne désigne personne : donnez le nom complet (au moins trois lettres hors forme juridique).'
      using errcode = '22023';
  end if;
  if v_canton is not null and not (v_canton = any (public.cantons_suisses())) then
    raise exception 'Canton inconnu : choisissez un canton suisse (sigle de deux lettres, par exemple VD).' using errcode = '22023';
  end if;
  if char_length(v_adresse) > 300 or v_adresse ~ '[[:cntrl:]]' then
    raise exception 'L''adresse est trop longue (300 caractères au maximum).' using errcode = '22023';
  end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then
    raise exception 'L''adresse e-mail n''est pas valide.' using errcode = '22023';
  end if;
  if char_length(v_tel) > 40 or v_tel ~ '[[:cntrl:]]' then
    raise exception 'Le numéro de téléphone est trop long (40 caractères au maximum).' using errcode = '22023';
  end if;
  if v_site is not null then
    if v_site !~* '^https?://' then
      v_site := 'https://' || v_site;
    end if;
    if char_length(v_site) > 300 or v_site !~* '^https?://[^\s/?#@]+\.[^\s/?#@]+([/?#]\S*)?$' then
      raise exception 'Le site web doit être une adresse internet valide (https://…).' using errcode = '22023';
    end if;
  end if;
  if char_length(v_notes) > 5000 then
    raise exception 'Les notes sont trop longues (5000 caractères au maximum).' using errcode = '22023';
  end if;
  if v_nature is not null and v_nature not in ('bureau', 'personne') then
    raise exception 'Nature inconnue : « bureau » ou « personne ».' using errcode = '22023';
  end if;
  if p_bureau_id is not null then
    if v_nature = 'bureau' then
      raise exception 'Seule une personne se rattache à un bureau.' using errcode = '22023';
    end if;
    v_nature := 'personne';
    if not exists (select 1 from public.architects b where b.id = p_bureau_id and b.nature = 'bureau') then
      raise exception 'Le bureau de rattachement doit être une fiche « bureau ».' using errcode = '22023';
    end if;
  end if;

  insert into public.architects as a (name, name_key, canton, address, email, phone, website, notes, origine, ajoute_par, ajoute_le,
                                      email_confidence, phone_confidence, phone_source_url, nature, bureau_id, website_provenance)
  values (v_nom, v_cle, v_canton, v_adresse, v_email, v_tel, v_site, v_notes, 'main', (select auth.uid()), now(),
          case when v_email is not null then 'manuel' end, case when v_tel is not null then 'manuel' end, null, v_nature, p_bureau_id,
          case when v_site is not null then 'manuel' end)
  on conflict (name_key) do nothing
  returning a.* into v_ligne;

  if v_ligne.id is null then
    v_action := 'existe';
    select a.* into v_ligne from public.architects a where a.name_key = v_cle;
  end if;

  return jsonb_build_object(
    'action', v_action,
    'message', case
                 when v_action = 'cree' and v_ligne.nature = 'personne' then 'Personne ajoutée.'
                 when v_action = 'cree' then 'Bureau ajouté.'
                 when v_ligne.nature = 'bureau' then 'Un bureau porte déjà ce nom.'
                 when v_ligne.nature = 'personne' then 'Une personne porte déjà ce nom.'
                 else 'Une fiche porte déjà ce nom.'
               end,
    'bureau', jsonb_build_object(
      'id', v_ligne.id, 'name', v_ligne.name, 'name_key', v_ligne.name_key, 'canton', v_ligne.canton,
      'canton_source', v_ligne.canton_source, 'origine', v_ligne.origine, 'address', v_ligne.address, 'email', v_ligne.email,
      'phone', v_ligne.phone, 'website', v_ligne.website, 'ajoute_le', v_ligne.ajoute_le, 'nature', v_ligne.nature,
      'bureau_id', v_ligne.bureau_id, 'ne_plus_contacter', v_ligne.ne_plus_contacter),
    'existante', case when v_action = 'existe' then jsonb_build_object(
      'id', v_ligne.id, 'name', v_ligne.name, 'nature', v_ligne.nature, 'canton', v_ligne.canton,
      'localite', public.canton_de_adresse_detail(v_ligne.address) ->> 'localite_lue') end,
    'conseil', case when v_action = 'existe' then
      'S''il s''agit de quelqu''un d''autre, ajoutez une précision au nom (par exemple la localité).' end);
end;
$$;

create or replace function public.architectes_chercher(
  p_canton text default null,
  p_cle text default null,
  p_origine text default null,
  p_tri text default 'activite',
  p_limite integer default 50,
  p_apres integer default 0,
  p_nature text default null,
  p_ne_plus_contacter boolean default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
-- Un plan par appel (20261204100000 : le plan générique coûtait 1,2 s au lieu de 70 ms avec 3400 fiches).
set plan_cache_mode = 'force_custom_plan'
as $$
-- La liste de l'écran Architectes, en une lecture (20261204100000 ; 20261207100000 : personnes, « ne plus contacter »).
--   p_canton : un sigle (« VD »), « inconnu » (sans canton), ou null / '' (tous).
--   p_cle : la recherche par nom, déjà passée par searchKey (src/architects/normalize.ts), comparée à name_key (contient).
--   p_origine : « avis », « main », « annuaire », ou null (toutes).
--   p_tri : « activite » ou « nom ».
--   p_limite (1 à 200), p_apres (0 à 100000) : les pages.
--   p_nature : « bureau », « personne », « inconnue » (nature vide), ou null (toutes).
--   p_ne_plus_contacter : vrai (seulement les fiches marquées), faux (seulement les autres), null (toutes).
-- Rend { total, avec_email, par_canton, bureaux } comme avant ; par_canton tient compte de tous les filtres sauf le canton.
-- Chaque fiche de « bureaux » (le nom est gardé pour les appels d'avant ; bureaux et personnes) : les champs d'avant, plus
--   nature, bureau_id, bureau_nom (le bureau d'une personne), personnes (pour un bureau : le nombre de personnes
--   rattachées ; null sinon), ne_plus_contacter, ne_plus_contacter_le, ne_plus_contacter_raison, source_nom ;
--   website_provenance (20261211100000 : « manuel », « verifie », ou null).
declare
  v_canton text := nullif(btrim(coalesce(p_canton, '')), '');
  v_cle text := nullif(btrim(coalesce(p_cle, '')), '');
  v_motif text;
  v_tri text := coalesce(nullif(btrim(p_tri), ''), 'activite');
  v_limite integer := coalesce(p_limite, 50);
  v_apres integer := coalesce(p_apres, 0);
  v_nature text := nullif(lower(btrim(coalesce(p_nature, ''))), '');
  v_sans_canton boolean := false;
  v_resultat jsonb;
begin
  if v_canton is not null then
    if lower(v_canton) = 'inconnu' then
      v_sans_canton := true;
      v_canton := null;
    else
      v_canton := upper(v_canton);
      if not (v_canton = any (public.cantons_suisses())) then
        raise exception 'Canton inconnu : choisissez un canton suisse (sigle de deux lettres, par exemple VD).' using errcode = '22023';
      end if;
    end if;
  end if;
  if char_length(v_cle) > 100 then
    raise exception 'La recherche est trop longue (100 caractères au maximum).' using errcode = '22023';
  end if;
  if v_cle is not null then
    v_motif := '%' || replace(replace(replace(v_cle, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  if p_origine is not null and p_origine not in ('avis', 'main', 'annuaire') then
    raise exception 'Origine inconnue (avis, main ou annuaire).' using errcode = '22023';
  end if;
  if v_tri not in ('activite', 'nom') then
    raise exception 'Tri inconnu (activite ou nom).' using errcode = '22023';
  end if;
  if v_limite < 1 or v_limite > 200 or v_apres < 0 or v_apres > 100000 then
    raise exception 'Page demandée hors limites.' using errcode = '22023';
  end if;
  if v_nature is not null and v_nature not in ('bureau', 'personne', 'inconnue') then
    raise exception 'Nature inconnue (bureau, personne ou inconnue).' using errcode = '22023';
  end if;

  with base as (
    select a.id, a.canton, a.email
    from public.architects a
    where (v_motif is null or a.name_key like v_motif)
      and (p_origine is null or a.origine = p_origine)
      and (v_nature is null or (v_nature = 'inconnue' and a.nature is null) or a.nature = v_nature)
      and (p_ne_plus_contacter is null or a.ne_plus_contacter = p_ne_plus_contacter)
  ),
  par_canton as (
    select b.canton, count(*)::integer as n
    from base b
    group by b.canton
  ),
  choisis as (
    select b.id, b.email
    from base b
    where (v_canton is null or b.canton = v_canton)
      and (not v_sans_canton or b.canton is null)
  ),
  relevant as (
    select distinct m.project_id
    from public.project_matches m
    where m.score >= 2 and m.published_on >= current_date - 90
  ),
  activite as (
    select p.architect_id,
      count(*)::integer as projects_total,
      count(r.project_id)::integer as relevant_90d,
      max(p.published_on) as last_project_on,
      array_agg(distinct p.canton order by p.canton) as cantons_chantiers
    from public.projects p
    join choisis c on c.id = p.architect_id
    left join relevant r on r.project_id = p.id
    group by p.architect_id
  ),
  page as (
    select a.id, a.name, a.name_key, a.address, a.email, a.phone, a.website, a.canton, a.canton_source, a.origine, a.ajoute_le,
      a.ajoute_par, a.nature, a.bureau_id, a.ne_plus_contacter, a.ne_plus_contacter_le, a.ne_plus_contacter_raison, a.source_nom,
      a.website_provenance,
      coalesce(x.projects_total, 0) as projects_total,
      coalesce(x.relevant_90d, 0) as relevant_90d,
      x.last_project_on,
      coalesce(x.cantons_chantiers, '{}'::text[]) as cantons_chantiers,
      row_number() over (order by
        case when v_tri = 'activite' then coalesce(x.relevant_90d, 0) end desc nulls last,
        case when v_tri = 'activite' then coalesce(x.projects_total, 0) end desc nulls last,
        case when v_tri = 'activite' then a.name end,
        a.name_key, a.id) as o
    from choisis c
    join public.architects a on a.id = c.id
    left join activite x on x.architect_id = a.id
  )
  select jsonb_build_object(
    'total', (select count(*)::integer from choisis),
    'avec_email', (select count(*)::integer from choisis where email is not null),
    'par_canton', coalesce((
      select jsonb_agg(jsonb_build_object('canton', pc.canton, 'n', pc.n)
                       order by array_position(public.cantons_suisses(), pc.canton) nulls last)
      from par_canton pc), '[]'::jsonb),
    'bureaux', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'name', g.name, 'address', g.address, 'email', g.email, 'phone', g.phone, 'website', g.website,
        'canton', g.canton, 'canton_source', g.canton_source, 'origine', g.origine, 'ajoute_le', g.ajoute_le,
        'ajoute_par_nom', (select pr.full_name from public.profiles pr where pr.id = g.ajoute_par),
        'projects_total', g.projects_total, 'relevant_90d', g.relevant_90d,
        'last_project_on', g.last_project_on, 'cantons_chantiers', to_jsonb(g.cantons_chantiers),
        'nature', g.nature, 'bureau_id', g.bureau_id,
        'bureau_nom', (select b.name from public.architects b where b.id = g.bureau_id),
        'personnes', case when g.nature = 'bureau' then (select count(*)::integer from public.architects p where p.bureau_id = g.id) end,
        'ne_plus_contacter', g.ne_plus_contacter, 'ne_plus_contacter_le', g.ne_plus_contacter_le,
        'ne_plus_contacter_raison', g.ne_plus_contacter_raison, 'source_nom', g.source_nom,
        'website_provenance', g.website_provenance)
        order by g.o)
      from page g
      where g.o > v_apres and g.o <= v_apres + v_limite), '[]'::jsonb))
  into v_resultat;

  return v_resultat;
end;
$$;

notify pgrst, 'reload schema';
