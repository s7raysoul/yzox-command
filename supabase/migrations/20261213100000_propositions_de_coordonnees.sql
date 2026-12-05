-- La recherche qui trouve (20261213100000). Demande du patron (4.12.2026) : « ça ne trouve pas de numéros, alors que sur une
-- recherche Google je le trouve tout de suite » ; et sa règle de toujours : « ne filtre pas à ma place ; montre tout, avec une
-- note, et je décide ».
--
-- 1. architectes_recherches.declenchee_par accepte « sans_ia » : une recherche faite par l'application seule, sans aucun
--    appel au service d'IA (l'adresse évidente du site du bureau, sa page d'accueil et ses pages « contact », lues par le
--    code, src/architects/adresse-evidente.ts). Comme « session », elle ne coûte RIEN, jamais : le contrôle
--    architectes_recherches_session_gratuite (même nom) couvre désormais « session » ET « sans_ia ».
-- 2. public.coordonnees_reserver_sans_ia(p_fiche, p_demande) : une fonction sœur de coordonnees_reserver_session, à coût 0,
--    hors plafond (l'étape gratuite marche même plafond à 0), qui garde tous les autres refus : réservé au serveur, fiche
--    « ne plus contacter », recherche déjà en cours (même verrou, réservations périmées soldées d'office avant de juger).
--    Elle n'a ni coût, ni modèle, ni déclencheur en paramètre : elle n'inscrit qu'une ligne « sans_ia » à 0 $.
--    coordonnees_reserver ne change pas (elle refuse « sans_ia » et un coût de 0) : une recherche payante ne peut pas se
--    faire passer pour une recherche sans IA.
-- 3. coordonnees_solder (même signature) : une ligne « sans_ia » se solde à 0 $ sans jeton, comme une ligne « session ».
-- 4. coordonnees_budget() : « recherches » et « en_cours* » ne comptent toujours que les recherches payantes ; nouvelle clé
--    « recherches_sans_ia ». Le dépensé ne change pas (une ligne « sans_ia » vaut 0 $).
-- 5. architectes_propositions : les coordonnées (e-mail, téléphone, site) TROUVÉES par une recherche mais REFUSÉES par la
--    vérification de l'application ne sont plus jetées : elles sont gardées comme propositions de la fiche, avec la page où
--    elles ont été vues et la raison du doute (un code court, dit en mots simples par src/architects/motifs.ts). Elles ne
--    sont JAMAIS écrites toutes seules sur la fiche, ni utilisées pour un envoi : seul « Garder » (un membre) les y écrit.
--      - lecture par l'équipe ; écriture par le serveur seulement (clé de service) ; rien pour anon ;
--      - une coordonnée par fiche et par sorte ne revient jamais deux fois (valeur_cle, forme comparable, unique) : une
--        proposition écartée ne revient plus, et repasser les mêmes rapports ne crée rien de plus ;
--      - jamais pour une fiche « ne plus contacter » (l'insertion est ignorée), jamais une page d'un site interdit
--        (local.ch, search.ch, architectes.ch et leurs sous-domaines ; les relais sont refusés par le code) ;
--      - une proposition « à vérifier » disparaît quand la fiche reçoit cette sorte de coordonnée (saisie à la main, trouvée
--        par une recherche) ou la marque « ne plus contacter » : il n'y a plus de trou à combler.
-- 6. public.architectes_proposition_garder(p_proposition) et public.architectes_proposition_ecarter(p_proposition) : les deux
--    gestes d'un membre de l'équipe (vérifié par la fonction). « Garder » écrit la coordonnée sur la fiche (e-mail ou
--    téléphone avec la page source et la confiance « gardee », site avec la provenance « manuel ») seulement si la fiche n'en
--    a pas déjà une et n'est pas « ne plus contacter » ; la proposition garde qui l'a gardée et quand. « Écarter » la marque
--    écartée : elle ne revient plus.
--    architects.phone_confidence accepte « gardee » (une coordonnée trouvée, gardée par un membre).
-- 7. La recherche complète d'un bureau : declenchee_par accepte « complete » ; coordonnees_reserver (même signature) aussi ;
--    table architectes_dossiers (le dossier du bureau, par fiche : registre, bureau, réalisations, sources, coût).
--
-- Compatible avec le code déjà en ligne : il ne lit ni n'écrit « sans_ia » ni la nouvelle table ; ses appels de
-- coordonnees_reserver, coordonnees_reserver_session, coordonnees_solder et coordonnees_budget se comportent comme avant
-- (une clé de plus dans le plafond) ; ses écritures sur architects passent (un déclencheur léger de plus, qui ne touche que
-- la nouvelle table). Aucune donnée écrite. Aucune fonction de note touchée : pas de recalcul.
-- Essais : supabase/tests/propositions_de_coordonnees.sql. Défaire : docs/defaire/20261213100000_propositions_de_coordonnees.sql.

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- =====================================================================================================================
-- 1. Le registre.

alter table public.architectes_recherches
  drop constraint architectes_recherches_declenchee,
  add constraint architectes_recherches_declenchee check (declenchee_par in ('matin', 'bouton', 'essai', 'session', 'sans_ia')),
  drop constraint architectes_recherches_session_gratuite,
  add constraint architectes_recherches_session_gratuite check (
    declenchee_par not in ('session', 'sans_ia')
    or (cout_usd = 0 and coalesce(cout_reserve_usd, 0) = 0 and jetons_entree = 0 and jetons_sortie = 0));

comment on column public.architectes_recherches.declenchee_par is
  'Qui a lancé la recherche : « matin » (tâche du matin), « bouton » (bouton d''une fiche), « essai » (essai payant), « session » (rapport rendu par la session de travail, vérifié par l''application, sans coût : 20261212100000), « sans_ia » (adresse évidente du site lue par l''application, sans IA ni coût : 20261213100000).';

-- =====================================================================================================================
-- 2. La réservation « sans IA ».

create function public.coordonnees_reserver_sans_ia(
  p_fiche uuid,
  p_demande text[] default array['email', 'telephone']
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
-- Réserve une recherche « sans_ia » (l'application seule, sans service d'IA) : coût 0, hors plafond. Rend { accorde, raison,
-- message, recherche_id } ; raison (refus) : « ne_plus_contacter », « deja_en_cours ». Les paramètres faux sont refusés par
-- une erreur 22023. Voir l'en-tête de 20261213100000.
declare
  v_fiche public.architects;
  v_id uuid;
  v_refus text;
begin
  if (select auth.role()) in ('anon', 'authenticated') then
    raise exception 'Réservé au serveur.' using errcode = '42501';
  end if;
  if p_fiche is null then
    raise exception 'La fiche est obligatoire.' using errcode = '22023';
  end if;
  if p_demande is null or cardinality(p_demande) not between 1 and 3 or not (p_demande <@ array['email', 'telephone', 'site']) then
    raise exception 'La demande est une liste parmi email, telephone, site.' using errcode = '22023';
  end if;
  select a.* into v_fiche from public.architects a where a.id = p_fiche;
  if v_fiche.id is null then
    raise exception 'Fiche introuvable.' using errcode = 'P0002';
  end if;

  -- Le même verrou que coordonnees_reserver et coordonnees_reserver_session : une réservation à la fois, tous processus
  -- confondus.
  perform 1 from public.app_settings s where s.id for update;
  perform public.coordonnees_solder_perimees();

  v_refus := case
    when v_fiche.ne_plus_contacter then 'ne_plus_contacter'
    when exists (select 1 from public.architectes_recherches r where r.architect_id = p_fiche and public.recherche_en_cours(r.etat, r.cherche_le)) then 'deja_en_cours'
  end;
  if v_refus is not null then
    return jsonb_build_object('accorde', false, 'raison', v_refus,
      'message', case v_refus
        when 'ne_plus_contacter' then 'Cette fiche est marquée « ne plus contacter » : ses coordonnées ne sont pas cherchées.'
        else 'Une recherche est déjà en cours pour cette fiche.' end,
      'recherche_id', null);
  end if;

  insert into public.architectes_recherches (architect_id, declenchee_par, demande, etat, resultat, cout_usd, cout_reserve_usd, modele)
  values (p_fiche, 'sans_ia', p_demande, 'en_cours', null, 0, 0, 'adresse du site (sans IA)')
  returning id into v_id;

  return jsonb_build_object('accorde', true, 'raison', null, 'message', 'Recherche réservée (sans IA, sans coût).', 'recherche_id', v_id);
end;
$$;

comment on function public.coordonnees_reserver_sans_ia(uuid, text[]) is
  'Réserve une recherche de coordonnées « sans_ia » (adresse évidente du site lue par l''application) : coût 0, hors plafond ; refuse une fiche « ne plus contacter » et une recherche déjà en cours. Clé de service (20261213100000).';

revoke all on function public.coordonnees_reserver_sans_ia(uuid, text[]) from public, anon, authenticated, service_role;
grant execute on function public.coordonnees_reserver_sans_ia(uuid, text[]) to service_role;

-- =====================================================================================================================
-- 3. Le solde : une ligne « sans_ia » ne coûte rien.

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
-- Une ligne « session » (20261212100000) ou « sans_ia » (20261213100000) : coût 0 et aucun jeton, sinon refus (22023).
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
  if v_ligne.declenchee_par in ('session', 'sans_ia') and (p_cout_usd <> 0 or coalesce(p_jetons_entree, 0) <> 0 or coalesce(p_jetons_sortie, 0) <> 0) then
    raise exception 'Une recherche depuis la session de travail ou sans IA ne coûte rien : coût 0, aucun jeton.' using errcode = '22023';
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

-- create or replace garde les droits et le commentaire ; ils sont redits pour être sûrs.
comment on function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean, text[]) is
  'Solde une réservation de coordonnees_reserver (ou coordonnees_reserver_session, coordonnees_reserver_sans_ia : coût 0), une seule fois : coût réel, résultat, jetons, recherches web, modèle servi, erreur, motifs. Clé de service (20261209100000, 20261211100000, 20261212100000, 20261213100000).';
revoke all on function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean, text[]) from public, anon, authenticated, service_role;
grant execute on function public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean, text[]) to service_role;


-- =====================================================================================================================
-- 4. Le plafond du mois : les recherches sans IA à part.

create or replace function public.coordonnees_budget()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
-- Le plafond du mois en cours (mois civil, heure de Zurich) : { budget_usd, periode_debut, periode_fin, depense_usd,
-- reste_usd, recherches, recherches_session, recherches_sans_ia, en_cours, en_cours_usd, en_cours_depuis, change_le, change_par }. Dépensé : la
-- somme des coûts du registre depuis le début du mois, réservations en cours comprises à leur coût au pire (montrées à
-- part : en_cours, en_cours_usd, en_cours_depuis = la plus ancienne). Une réservation périmée (plus de 20 minutes sans solde)
-- n'est plus « en cours » : elle compte à son coût réservé, comme une ligne soldée d'office (20261210100000).
-- 20261212100000 : recherches et en_cours* ne comptent que les recherches payantes ; recherches_session : celles de la
-- session de travail (0 $). 20261213100000 : recherches_sans_ia, celles faites sans IA par l'adresse du site (0 $), hors
-- des recherches payantes. Security definer : app_settings est fermée à l'équipe.
declare
  v_debut timestamptz := date_trunc('month', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich';
  v_fin timestamptz := (date_trunc('month', now() at time zone 'Europe/Zurich') + interval '1 month') at time zone 'Europe/Zurich';
  v_budget numeric;
  v_le timestamptz;
  v_par uuid;
  v_depense numeric;
  v_n integer;
  v_n_session integer;
  v_n_sans_ia integer;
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
  select coalesce(sum(r.cout_usd), 0),
         count(*) filter (where r.declenchee_par not in ('session', 'sans_ia'))::integer,
         count(*) filter (where r.declenchee_par = 'session')::integer,
         count(*) filter (where r.declenchee_par = 'sans_ia')::integer,
         count(*) filter (where r.declenchee_par not in ('session', 'sans_ia') and public.recherche_en_cours(r.etat, r.cherche_le))::integer,
         coalesce(sum(r.cout_usd) filter (where r.declenchee_par not in ('session', 'sans_ia') and public.recherche_en_cours(r.etat, r.cherche_le)), 0),
         min(r.cherche_le) filter (where r.declenchee_par not in ('session', 'sans_ia') and public.recherche_en_cours(r.etat, r.cherche_le))
  into v_depense, v_n, v_n_session, v_n_sans_ia, v_en_cours, v_en_cours_usd, v_depuis
  from public.architectes_recherches r where r.cherche_le >= v_debut and r.cherche_le < v_fin;
  v_budget := coalesce(v_budget, 0);
  return jsonb_build_object(
    'budget_usd', v_budget, 'periode_debut', v_debut, 'periode_fin', v_fin,
    'depense_usd', round(v_depense, 4), 'reste_usd', round(greatest(v_budget - v_depense, 0), 4), 'recherches', v_n,
    'recherches_session', v_n_session, 'recherches_sans_ia', v_n_sans_ia,
    'en_cours', v_en_cours, 'en_cours_usd', round(v_en_cours_usd, 4), 'en_cours_depuis', v_depuis,
    'change_le', v_le, 'change_par', v_par);
end;
$$;

-- =====================================================================================================================
-- 5. Les propositions.

alter table public.architects
  drop constraint architects_phone_confidence,
  add constraint architects_phone_confidence check (phone_confidence in ('haute', 'moyenne', 'faible', 'manuel', 'gardee'));

create table public.architectes_propositions (
  id uuid primary key default gen_random_uuid(),
  architect_id uuid not null references public.architects (id) on delete cascade,
  recherche_id uuid references public.architectes_recherches (id) on delete set null,
  sorte text not null,
  valeur text not null,
  -- La forme comparable : l'e-mail en minuscules, le numéro en dix chiffres nationaux, le site par son hôte sans « www. ».
  valeur_cle text generated always as (
    case sorte
      when 'email' then lower(btrim(valeur))
      when 'telephone' then regexp_replace(regexp_replace(regexp_replace(valeur, '\(\s*0\s*\)', '', 'g'), '\D', '', 'g'), '^(00)?41', '0')
      else lower(regexp_replace(regexp_replace(btrim(valeur), '^https?://(www\.)?', '', 'i'), '[/?#:].*$', ''))
    end) stored,
  source_url text not null,
  raison text not null,
  etat text not null default 'a_verifier',
  cree_le timestamptz not null default now(),
  decide_le timestamptz,
  decide_par uuid references auth.users (id) on delete set null,
  constraint architectes_propositions_sorte check (sorte in ('email', 'telephone', 'site')),
  constraint architectes_propositions_valeur check (
    case sorte
      when 'email' then char_length(valeur) <= 254 and valeur ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
      when 'telephone' then char_length(valeur) <= 40 and valeur ~ '^0[1-9][0-9 ]{8,12}$'
      else char_length(valeur) <= 300 and valeur ~* '^https?://[^\s/]+\.[^\s/]+'
    end),
  constraint architectes_propositions_source check (
    char_length(source_url) <= 500 and source_url ~* '^https?://[^\s/]+\.[^\s/]+'
    and source_url !~* '^https?://([^/?#]*\.)?(local|search|architectes)\.ch\.?([:/?#]|$)'),
  constraint architectes_propositions_site_interdit check (
    sorte <> 'site' or valeur !~* '^https?://([^/?#]*\.)?(local|search|architectes)\.ch\.?([:/?#]|$)'),
  constraint architectes_propositions_raison check (raison ~ '^[a-z_]{1,60}$'),
  constraint architectes_propositions_etat check (etat in ('a_verifier', 'gardee', 'ecartee')),
  constraint architectes_propositions_decision check ((etat = 'a_verifier') = (decide_le is null)),
  constraint architectes_propositions_une_fois unique (architect_id, sorte, valeur_cle)
);

comment on table public.architectes_propositions is
  'Les coordonnées trouvées par une recherche mais refusées par la vérification : proposées à l''équipe (« Trouvé, à vérifier »), jamais écrites seules sur la fiche ni utilisées pour un envoi. Écriture par le serveur ; « Garder » et « Écarter » par les fonctions architectes_proposition_garder / _ecarter (20261213100000).';
comment on column public.architectes_propositions.raison is
  'Le code du doute (src/architects/motifs.ts : « nom_absent », « trop_loin », « confiance_faible », « non_verifie »…), dit en mots simples par l''écran.';

create index architectes_propositions_a_verifier_idx on public.architectes_propositions (architect_id) where etat = 'a_verifier';
create index architectes_propositions_recherche_idx on public.architectes_propositions (recherche_id) where recherche_id is not null;
create index architectes_propositions_decide_par_idx on public.architectes_propositions (decide_par) where decide_par is not null;

alter table public.architectes_propositions enable row level security;

create policy "Équipe : lecture des propositions de coordonnées" on public.architectes_propositions
  for select to authenticated using ((select public.is_team_member()));

revoke all on table public.architectes_propositions from public, anon, authenticated;
grant select on table public.architectes_propositions to authenticated;
grant select, insert, update, delete on table public.architectes_propositions to service_role;

-- Jamais pour une fiche « ne plus contacter », ni pour une sorte que la fiche a déjà : l'insertion est ignorée (le serveur
-- insère par paquets « on conflict do nothing » ; une erreur ferait tout perdre). Une proposition se crée « à vérifier ».
create function public.architectes_propositions_avant()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_fiche public.architects;
begin
  if tg_op = 'INSERT' then
    select a.* into v_fiche from public.architects a where a.id = new.architect_id;
    if v_fiche.ne_plus_contacter
       or (new.sorte = 'email' and v_fiche.email is not null)
       or (new.sorte = 'telephone' and v_fiche.phone is not null)
       or (new.sorte = 'site' and v_fiche.website is not null) then
      return null;
    end if;
    new.etat := 'a_verifier';
    new.decide_le := null;
    new.decide_par := null;
  end if;
  return new;
end;
$$;

create trigger architectes_propositions_avant before insert on public.architectes_propositions
  for each row execute function public.architectes_propositions_avant();

-- Une fiche qui reçoit une coordonnée, ou la marque « ne plus contacter » : ses propositions « à vérifier » de cette sorte
-- (ou toutes) disparaissent. Les gardées et les écartées restent (la trace des décisions ; une écartée ne revient pas).
create function public.architects_propositions_apres()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.ne_plus_contacter then
    delete from public.architectes_propositions p where p.architect_id = new.id and p.etat = 'a_verifier';
    return null;
  end if;
  delete from public.architectes_propositions p
  where p.architect_id = new.id and p.etat = 'a_verifier'
    and ((p.sorte = 'email' and new.email is not null)
      or (p.sorte = 'telephone' and new.phone is not null)
      or (p.sorte = 'site' and new.website is not null));
  return null;
end;
$$;

revoke all on function public.architects_propositions_apres() from public, anon, authenticated;
revoke all on function public.architectes_propositions_avant() from public, anon, authenticated;

create trigger architects_propositions_apres
  after update of email, phone, website, ne_plus_contacter on public.architects
  for each row
  when (new.ne_plus_contacter
        or (new.email is not null and old.email is null)
        or (new.phone is not null and old.phone is null)
        or (new.website is not null and old.website is null))
  execute function public.architects_propositions_apres();

-- =====================================================================================================================
-- 6. Les gestes d'un membre.

create function public.architectes_proposition_garder(p_proposition uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
-- « Garder » : la proposition devient la coordonnée de la fiche (e-mail ou téléphone avec sa page source et la confiance
-- « gardee » ; site avec la provenance « manuel », posée par le déclencheur du site), seulement si la fiche n'en a pas déjà
-- une de cette sorte et n'est pas « ne plus contacter ». La proposition garde qui et quand. Rend { garde, sorte, fiche }.
-- Refus : 42501 (hors équipe), P0002 (introuvable), 55000 (déjà décidée), 22023 (fiche marquée, ou coordonnée déjà là).
declare
  v_p public.architectes_propositions;
  v_fiche public.architects;
  v_fiche_id uuid;
  v_uid uuid := (select auth.uid());
begin
  if not (select public.is_team_member()) or v_uid is null then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  -- Les verrous dans le même ordre que le déclencheur des fiches (la fiche, puis ses propositions) : jamais d'interblocage
  -- avec une écriture de la fiche qui retire ses propositions au même moment.
  select p.architect_id into v_fiche_id from public.architectes_propositions p where p.id = p_proposition;
  if v_fiche_id is null then
    raise exception 'Proposition introuvable.' using errcode = 'P0002';
  end if;
  select a.* into v_fiche from public.architects a where a.id = v_fiche_id for update;
  select p.* into v_p from public.architectes_propositions p where p.id = p_proposition for update;
  if v_p.id is null or v_p.architect_id is distinct from v_fiche.id then
    raise exception 'Proposition introuvable.' using errcode = 'P0002';
  end if;
  if v_p.etat <> 'a_verifier' then
    raise exception 'Cette proposition a déjà été décidée.' using errcode = '55000';
  end if;
  if v_fiche.ne_plus_contacter then
    raise exception 'Cette fiche est marquée « ne plus contacter » : rien n''est écrit.' using errcode = '22023';
  end if;
  if (v_p.sorte = 'email' and v_fiche.email is not null)
     or (v_p.sorte = 'telephone' and v_fiche.phone is not null)
     or (v_p.sorte = 'site' and v_fiche.website is not null) then
    raise exception 'La fiche a déjà cette coordonnée : changez-la à la main si besoin.' using errcode = '22023';
  end if;

  update public.architectes_propositions p
  set etat = 'gardee', decide_le = now(), decide_par = v_uid
  where p.id = v_p.id;

  if v_p.sorte = 'email' then
    update public.architects a set email = v_p.valeur, email_source_url = v_p.source_url, email_confidence = 'gardee' where a.id = v_fiche.id;
  elsif v_p.sorte = 'telephone' then
    update public.architects a set phone = v_p.valeur, phone_source_url = v_p.source_url, phone_confidence = 'gardee' where a.id = v_fiche.id;
  else
    update public.architects a set website = v_p.valeur, website_provenance = 'manuel' where a.id = v_fiche.id;
  end if;

  return jsonb_build_object('garde', true, 'sorte', v_p.sorte, 'fiche', v_fiche.id);
end;
$$;

comment on function public.architectes_proposition_garder(uuid) is
  '« Garder » une coordonnée proposée : écrite sur la fiche (si elle n''en a pas et n''est pas « ne plus contacter »), avec qui et quand sur la proposition. Membres de l''équipe (20261213100000).';

create function public.architectes_proposition_ecarter(p_proposition uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
-- « Écarter » : la proposition est marquée écartée (qui, quand) et ne revient plus. Rend { ecarte, fiche }.
-- Refus : 42501 (hors équipe), P0002 (introuvable), 55000 (déjà décidée).
declare
  v_p public.architectes_propositions;
  v_uid uuid := (select auth.uid());
begin
  if not (select public.is_team_member()) or v_uid is null then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  select p.* into v_p from public.architectes_propositions p where p.id = p_proposition for update;
  if v_p.id is null then
    raise exception 'Proposition introuvable.' using errcode = 'P0002';
  end if;
  if v_p.etat <> 'a_verifier' then
    raise exception 'Cette proposition a déjà été décidée.' using errcode = '55000';
  end if;
  update public.architectes_propositions p
  set etat = 'ecartee', decide_le = now(), decide_par = v_uid
  where p.id = v_p.id;
  return jsonb_build_object('ecarte', true, 'fiche', v_p.architect_id);
end;
$$;

comment on function public.architectes_proposition_ecarter(uuid) is
  '« Écarter » une coordonnée proposée : elle ne revient plus. Membres de l''équipe (20261213100000).';

revoke all on function public.architectes_proposition_garder(uuid) from public, anon, authenticated, service_role;
revoke all on function public.architectes_proposition_ecarter(uuid) from public, anon, authenticated, service_role;
grant execute on function public.architectes_proposition_garder(uuid) to authenticated;
grant execute on function public.architectes_proposition_ecarter(uuid) to authenticated;

-- =====================================================================================================================
-- 8. La recherche complète d'un bureau (« Tout chercher sur ce bureau », v4.13) : une ligne distincte au registre
--    (« complete »), réservée sur le plafond comme les autres recherches payantes ; son dossier (registre du commerce, bureau,
--    réalisations, sources) est gardé par fiche. Lecture par l'équipe, écriture par le serveur, rien pour anon.

alter table public.architectes_recherches
  drop constraint architectes_recherches_declenchee,
  add constraint architectes_recherches_declenchee check (declenchee_par in ('matin', 'bouton', 'essai', 'session', 'sans_ia', 'complete'));

create or replace function public.coordonnees_reserver(p_fiche uuid, p_cout_au_pire numeric, p_declenchee_par text, p_modele text, p_demande text[] DEFAULT ARRAY['email'::text, 'telephone'::text])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
-- 20261213100000 : accepte aussi « complete » (la recherche complète d'un bureau, au bouton « Tout chercher »).
-- Rend { accorde, raison, message, recherche_id, budget_usd, depense_usd, en_cours_usd, reste_usd } ; raison (refus) :
-- « plafond_a_zero », « plafond_atteint », « deja_en_cours », « ne_plus_contacter ». reste_usd : avant la réservation
-- (refus) ou après (accord). Les paramètres faux sont refusés par une erreur 22023.
declare
  v_debut timestamptz := date_trunc('month', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich';
  v_budget numeric;
  v_depense numeric;
  v_en_cours numeric;
  v_reste numeric;
  v_fiche public.architects;
  v_id uuid;
  v_refus text;
begin
  if (select auth.role()) in ('anon', 'authenticated') then
    raise exception 'Réservé au serveur.' using errcode = '42501';
  end if;
  if p_fiche is null then
    raise exception 'La fiche est obligatoire.' using errcode = '22023';
  end if;
  if p_cout_au_pire is null or p_cout_au_pire <= 0 or p_cout_au_pire > 100 then
    raise exception 'Le coût au pire est un montant de plus de 0 à 100 dollars.' using errcode = '22023';
  end if;
  if p_declenchee_par is null or p_declenchee_par not in ('matin', 'bouton', 'essai', 'complete') then
    raise exception 'Déclencheur inconnu (matin, bouton, essai ou complete).' using errcode = '22023';
  end if;
  if nullif(btrim(p_modele), '') is null or char_length(p_modele) > 100 then
    raise exception 'Le modèle est obligatoire (100 caractères au plus).' using errcode = '22023';
  end if;
  if p_demande is null or cardinality(p_demande) not between 1 and 3 or not (p_demande <@ array['email', 'telephone', 'site']) then
    raise exception 'La demande est une liste parmi email, telephone, site.' using errcode = '22023';
  end if;
  select a.* into v_fiche from public.architects a where a.id = p_fiche;
  if v_fiche.id is null then
    raise exception 'Fiche introuvable.' using errcode = 'P0002';
  end if;

  -- Le verrou : une réservation à la fois, tous processus confondus, jusqu'à la fin de la transaction.
  select s.coordonnees_budget_usd into v_budget from public.app_settings s where s.id for update;
  -- Avant de juger : les réservations périmées (plus de 20 minutes sans solde), de toutes les fiches, sont soldées d'office
  -- en échec, à leur coût réservé (20261210100000).
  perform public.coordonnees_solder_perimees();
  v_budget := coalesce(v_budget, 0);
  select coalesce(sum(r.cout_usd), 0), coalesce(sum(r.cout_usd) filter (where public.recherche_en_cours(r.etat, r.cherche_le)), 0)
  into v_depense, v_en_cours
  from public.architectes_recherches r where r.cherche_le >= v_debut;
  v_reste := greatest(v_budget - v_depense, 0);

  v_refus := case
    when v_fiche.ne_plus_contacter then 'ne_plus_contacter'
    when exists (select 1 from public.architectes_recherches r where r.architect_id = p_fiche and public.recherche_en_cours(r.etat, r.cherche_le)) then 'deja_en_cours'
    when v_budget <= 0 then 'plafond_a_zero'
    when v_reste < p_cout_au_pire then 'plafond_atteint'
  end;
  if v_refus is not null then
    return jsonb_build_object('accorde', false, 'raison', v_refus,
      'message', case v_refus
        when 'ne_plus_contacter' then 'Cette fiche est marquée « ne plus contacter » : ses coordonnées ne sont pas cherchées.'
        when 'deja_en_cours' then 'Une recherche est déjà en cours pour cette fiche.'
        when 'plafond_a_zero' then 'Le plafond de la recherche des coordonnées est à 0 $ : rien ne part.'
        else 'Le plafond du mois ne couvre pas une recherche de plus.' end,
      'recherche_id', null, 'budget_usd', v_budget, 'depense_usd', round(v_depense, 6), 'en_cours_usd', round(v_en_cours, 6),
      'reste_usd', round(v_reste, 6));
  end if;

  insert into public.architectes_recherches (architect_id, declenchee_par, demande, etat, resultat, cout_usd, cout_reserve_usd, modele)
  values (p_fiche, p_declenchee_par, p_demande, 'en_cours', null, p_cout_au_pire, p_cout_au_pire, btrim(p_modele))
  returning id into v_id;

  return jsonb_build_object('accorde', true, 'raison', null, 'message', 'Recherche réservée.', 'recherche_id', v_id,
    'budget_usd', v_budget, 'depense_usd', round(v_depense + p_cout_au_pire, 6), 'en_cours_usd', round(v_en_cours + p_cout_au_pire, 6),
    'reste_usd', round(v_reste - p_cout_au_pire, 6));
end;
$function$;

revoke all on function public.coordonnees_reserver(uuid, numeric, text, text, text[]) from public, anon, authenticated, service_role;
grant execute on function public.coordonnees_reserver(uuid, numeric, text, text, text[]) to service_role;

create table public.architectes_dossiers (
  id uuid primary key default gen_random_uuid(),
  architect_id uuid not null references public.architects (id) on delete cascade,
  recherche_id uuid references public.architectes_recherches (id) on delete set null,
  cherche_le timestamptz not null default now(),
  cout_usd numeric(10, 6) not null default 0,
  -- Le dossier validé par le code (src/architects/dossier.ts) : registre du commerce, bureau, réalisations, non trouvé ; chaque
  -- information avec sa page source. Jamais le domicile ni la commune d'origine d'une personne.
  rapport jsonb not null,
  sources text[] not null default '{}',
  constraint architectes_dossiers_cout check (cout_usd >= 0 and cout_usd <= 100),
  constraint architectes_dossiers_rapport check (jsonb_typeof(rapport) = 'object' and pg_column_size(rapport) <= 65536),
  constraint architectes_dossiers_sources check (cardinality(sources) <= 80)
);

comment on table public.architectes_dossiers is
  'Le dossier d''un bureau rendu par la recherche complète (« Tout chercher sur ce bureau ») : registre du commerce, bureau, réalisations, sources, coût. Écriture par le serveur (20261213100000).';

create index architectes_dossiers_fiche_idx on public.architectes_dossiers (architect_id, cherche_le desc);
create index architectes_dossiers_recherche_idx on public.architectes_dossiers (recherche_id) where recherche_id is not null;

alter table public.architectes_dossiers enable row level security;

create policy "Équipe : lecture des dossiers des bureaux" on public.architectes_dossiers
  for select to authenticated using ((select public.is_team_member()));

revoke all on table public.architectes_dossiers from public, anon, authenticated;
grant select on table public.architectes_dossiers to authenticated;
grant select, insert, delete on table public.architectes_dossiers to service_role;

notify pgrst, 'reload schema';
