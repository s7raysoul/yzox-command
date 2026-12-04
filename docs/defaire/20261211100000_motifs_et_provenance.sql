-- Défaire la migration 20261211100000_motifs_et_provenance, en une seule transaction. À passer EN PREMIER (avant celui de
-- 20261210100000).
--   1. coordonnees_solder reprend sa version de 20261209100000 (sans p_motifs ; corps recopié tel quel) : remettre d'abord
--      le code qui n'envoie pas p_motifs.
--   2. architecte_ajouter (version de 20261209100000) et architectes_chercher (version de 20261207100000) reprennent leur
--      corps d'avant.
--   3. Le déclencheur architects_site_provenance et sa fonction sont retirés ; la colonne architects.website_provenance
--      est retirée (PERDU : quel site a été saisi à la main ou vérifié ; les sites eux-mêmes restent).
--   4. La colonne architectes_recherches.motifs est retirée (PERDU : les motifs ; les lignes du registre restent, avec leur
--      coût) ; puis motifs_valides.
--   5. La migration quitte supabase_migrations.schema_migrations.
-- Rien d'autre : les lignes du registre, les fiches et leurs coordonnées restent.
--
--   en ligne : SQL Editor de Supabase, le fichier entier, tel quel, en une seule exécution ; ou
--              psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261211100000_motifs_et_provenance.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261211100000_motifs_et_provenance.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il ne change rien.

begin;

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- 1.
drop function if exists public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean, text[]);
drop function if exists public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean);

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
  p_site_trouve boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
-- Solde une réservation : une seule fois, sur cette ligne seulement. Le coût réel remplace le coût au pire (il peut le
-- dépasser : c'est la vérité, le plafond le comptera). p_modele : le modèle réellement servi (null : celui de la
-- réservation). Une erreur est obligatoire pour « echec » et refusée sinon. Rend { solde, recherche } (la ligne, to_jsonb).
declare
  v_ligne public.architectes_recherches;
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
      site_trouve = coalesce(p_site_trouve, false)
  where r.id = p_recherche
  returning r.* into v_ligne;
  return jsonb_build_object('solde', true, 'recherche', to_jsonb(v_ligne));
end;
$$;

comment on function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean) is
  'Solde une réservation de coordonnees_reserver, une seule fois : coût réel, résultat, jetons, recherches web, modèle servi, erreur. Clé de service (20261209100000).';

revoke all on function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean) from public, anon, authenticated, service_role;
grant execute on function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean) to service_role;

-- 3. (avant 2 : architecte_ajouter d'avant n'écrit plus la colonne)
drop trigger if exists architects_site_provenance on public.architects;
drop function if exists public.architects_site_provenance();
alter table public.architects
  drop constraint if exists architects_website_provenance_site,
  drop column if exists website_provenance;

-- 2.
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
-- sans page source (20261209100000).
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
                                      email_confidence, phone_confidence, phone_source_url, nature, bureau_id)
  values (v_nom, v_cle, v_canton, v_adresse, v_email, v_tel, v_site, v_notes, 'main', (select auth.uid()), now(),
          case when v_email is not null then 'manuel' end, case when v_tel is not null then 'manuel' end, null, v_nature, p_bureau_id)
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
--   rattachées ; null sinon), ne_plus_contacter, ne_plus_contacter_le, ne_plus_contacter_raison, source_nom.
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
        'ne_plus_contacter_raison', g.ne_plus_contacter_raison, 'source_nom', g.source_nom)
        order by g.o)
      from page g
      where g.o > v_apres and g.o <= v_apres + v_limite), '[]'::jsonb))
  into v_resultat;

  return v_resultat;
end;
$$;

-- 4.
alter table public.architectes_recherches drop column if exists motifs;
drop function if exists public.motifs_valides(text[]);

-- 5.
delete from supabase_migrations.schema_migrations where version = '20261211100000';

notify pgrst, 'reload schema';

commit;
