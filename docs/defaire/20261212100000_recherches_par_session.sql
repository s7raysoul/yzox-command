-- Défaire la migration 20261212100000_recherches_par_session, en une seule transaction. À passer EN PREMIER (avant celui de
-- 20261211100000).
--   0. Remettre d'abord le code qui ne connaît pas « session » (et ne plus lancer pnpm coordonnees:session).
--   1. coordonnees_reserver_session est retirée.
--   2. coordonnees_solder et coordonnees_budget reprennent leur corps d'avant (20261211100000 et 20261210100000, recopiés
--      tels quels ; mêmes signatures).
--   3. Les lignes « session » du registre sont EFFACÉES (PERDU : la trace des recherches faites depuis la session de travail,
--      qui valaient 0 $ ; les coordonnées écrites sur les fiches restent, avec leur page source). Le nombre effacé est dit.
--   4. Les contrôles de declenchee_par reprennent leur forme d'avant (matin, bouton, essai) ; le contrôle « session
--      gratuite » est retiré.
--   5. La migration quitte supabase_migrations.schema_migrations.
--
--   en ligne : SQL Editor de Supabase, le fichier entier, tel quel, en une seule exécution ; ou
--              psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261212100000_recherches_par_session.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261212100000_recherches_par_session.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il ne change rien.

begin;

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- 1.
drop function if exists public.coordonnees_reserver_session(uuid, text[]);

-- 2.
create or replace function public.coordonnees_solder(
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

create or replace function public.coordonnees_budget()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
-- Le plafond du mois en cours (mois civil, heure de Zurich) : { budget_usd, periode_debut, periode_fin, depense_usd,
-- reste_usd, recherches, en_cours, en_cours_usd, en_cours_depuis, change_le, change_par }. Dépensé : la somme des coûts du
-- registre depuis le début du mois, réservations en cours comprises à leur coût au pire (montrées à part : en_cours,
-- en_cours_usd, en_cours_depuis = la plus ancienne). Une réservation périmée (plus de 20 minutes sans solde) n'est plus
-- « en cours » : elle compte à son coût réservé, comme une ligne soldée d'office (20261210100000). Security definer :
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
  v_depuis timestamptz;
begin
  if not ((select public.is_team_member()) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  select s.coordonnees_budget_usd, s.coordonnees_budget_change_le, s.coordonnees_budget_change_par
  into v_budget, v_le, v_par
  from public.app_settings s where s.id;
  select coalesce(sum(r.cout_usd), 0), count(*)::integer,
         count(*) filter (where public.recherche_en_cours(r.etat, r.cherche_le))::integer, coalesce(sum(r.cout_usd) filter (where public.recherche_en_cours(r.etat, r.cherche_le)), 0),
         min(r.cherche_le) filter (where public.recherche_en_cours(r.etat, r.cherche_le))
  into v_depense, v_n, v_en_cours, v_en_cours_usd, v_depuis
  from public.architectes_recherches r where r.cherche_le >= v_debut and r.cherche_le < v_fin;
  v_budget := coalesce(v_budget, 0);
  return jsonb_build_object(
    'budget_usd', v_budget, 'periode_debut', v_debut, 'periode_fin', v_fin,
    'depense_usd', round(v_depense, 4), 'reste_usd', round(greatest(v_budget - v_depense, 0), 4), 'recherches', v_n,
    'en_cours', v_en_cours, 'en_cours_usd', round(v_en_cours_usd, 4), 'en_cours_depuis', v_depuis,
    'change_le', v_le, 'change_par', v_par);
end;
$$;

-- 3.
do $$
declare
  v_n integer;
begin
  delete from public.architectes_recherches r where r.declenchee_par = 'session';
  get diagnostics v_n = row_count;
  raise notice 'Lignes « session » effacées du registre : %', v_n;
end;
$$;

-- 4.
alter table public.architectes_recherches drop constraint if exists architectes_recherches_session_gratuite;
alter table public.architectes_recherches drop constraint if exists architectes_recherches_declenchee;
alter table public.architectes_recherches
  add constraint architectes_recherches_declenchee check (declenchee_par in ('matin', 'bouton', 'essai'));
comment on column public.architectes_recherches.declenchee_par is null;

-- 5.
delete from supabase_migrations.schema_migrations where version = '20261212100000';

notify pgrst, 'reload schema';

commit;
