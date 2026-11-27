-- Le matériel d'un poste de la bibliothèque (20261129100000) : le lien, confirmé une fois par le patron, « ce poste de mes
-- prix posés utilise cet article des prix d'achat », avec une quantité de matériel par unité du poste (1 par défaut ; 2
-- plaques par m² pour une cloison à une plaque par face). Il sert à « Proposer un prix » devant un poste de devis sans prix :
-- prix posé du poste voisin − le matériel de ce voisin + le nouveau matériel (src/achats/poste-sans-prix.ts). Deviner
-- l'article d'un poste se trompe trop souvent (étude sur les vraies données, 26.11.2026) : le patron le dit une fois, la base
-- le garde à part. La bibliothèque de prix n'est touchée en rien : ni structure, ni lignes, ni déclencheur, ni contrainte, ni
-- index, ni droit sur price_items ; aucune clé étrangère vers elle (une clé étrangère poserait ses déclencheurs sur
-- price_items, et bibliotheque_remplacer les déclencherait à chaque remplacement).
--
-- 1. public.poste_materiel_liens : un lien par poste.
--    - Le poste est désigné par une clé stable : l'entreprise, la désignation et l'unité normalisées (public.cle_texte :
--      sans accents, sans majuscules, espaces unifiés ; la même règle que la recherche et que les prix d'achat). C'est elle
--      qui fait le lien, pas l'identifiant : price_items.id change quand une bibliothèque est remplacée (v4.2,
--      bibliotheque_remplacer supprime puis réinsère toute la liste de l'entreprise). L'identifiant du poste au moment de la
--      confirmation est gardé en confort (poste_id, sans clé étrangère) : il sert à reconnaître un poste modifié.
--      Ce que devient un lien, lu à chaque lecture (public.poste_materiel_rattachement), jamais en silence :
--        « lie »         : un poste de l'entreprise a la même clé. C'est le cas après un remplacement de la bibliothèque
--                          qui garde le poste (même désignation, même unité, aux accents, majuscules et espaces près), et
--                          après une modification qui ne change pas la clé (prix, CFC, notes, majuscules, accents).
--        « a_confirmer » : plus aucun poste n'a la clé, mais le poste d'origine (poste_id) existe toujours, avec une autre
--                          désignation ou une autre unité. Le lien ne vaut plus d'office (12,5 mm devenu 15 mm n'est plus
--                          le même matériel ; une unité changée change la quantité par unité) : l'écran demande « Garder ce
--                          matériel ? » ; poste_materiel_lier le reprend sur la nouvelle désignation.
--        « absent »      : ni la clé ni le poste d'origine : le poste a été supprimé, ou la bibliothèque remplacée sans lui.
--                          Le lien reste, se voit sur la fiche de l'article (« ce poste n'est plus dans vos prix posés ») et
--                          se retire d'un appui ; il revient tout seul si un poste de même clé revient (réimport).
--      Deux postes de la même entreprise à la même clé (rien ne l'interdit dans price_items, aucun cas dans les vraies
--      données) partagent le lien : ils sont le même ouvrage écrit deux fois.
--    - L'article est désigné exactement comme prix_achat_articles le regroupe (20261128100000) : cle_fournisseur
--      (prix_achat_documents.cle_fournisseur), cle_article (prix_achat_lignes.cle_article : « n:<numéro> » ou
--      « d:<désignation normalisée> »), cle_unite (lower(coalesce(btrim(unite), ''))) et monnaie. Sans clé étrangère :
--      un article n'est pas une ligne, c'est un regroupement. Un article dont plus aucun document ne compte (document retiré,
--      ou à regarder) garde son lien ; les lectures le disent (article_etat « sans_prix »). Ce qu'on en a vu à la
--      confirmation (fournisseur, numéro, désignation, complément, unité) est gardé, pour le nommer même sans prix.
--    - quantite_par_unite : matériel (dans l'unité de l'article) par unité du poste, de plus de 0 à 1000, 6 décimales au plus,
--      1 par défaut. confirme_par, confirme_le : qui a confirmé, quand.
--    - Au plus un article par poste (index unique sur l'entreprise et la clé du poste) : un seul matériel principal. Pour en
--      permettre plusieurs plus tard : remplacer cet index unique par un index unique sur (entreprise, clé du poste, clé de
--      l'article), ajouter une colonne qui dit le rôle (principal, second matériel), et donner à poste_materiel_lier le choix
--      « ajouter » ou « remplacer ». Les lectures rendent déjà des lignes (une par lien) et délier vise un lien par son
--      identifiant : leur contrat ne change pas.
--    Lu par l'équipe (règle is_team_member(), comme price_items et les prix d'achat) et par le serveur ; aucune écriture
--    directe pour personne.
-- 2. public.poste_materiel_lier(p_poste, p_cle_fournisseur, p_cle_article, p_cle_unite, p_monnaie, p_quantite_par_unite) :
--    crée ou remplace le lien du poste. Rend { action : cree | remplace | inchange, lien, avant }.
--    public.poste_materiel_delier(p_lien) : retire un lien. Rend { action : delie | absent, lien, refaire }.
-- 3. Les lectures, security invoker (les règles des tables s'appliquent), légères, hors de public.file_commune() :
--    public.poste_materiel_rattachement(p_company) : l'état de chaque lien d'une entreprise (le cœur commun des lectures) ;
--    public.poste_materiel_de_entreprise(p_company, p_poste) : les postes d'une entreprise (ou un seul) avec leur lien et
--      l'article lié, plus les liens « absent » quand toute l'entreprise est demandée ;
--    public.poste_materiel_de_article(p_cle_fournisseur, p_cle_article, p_cle_unite, p_monnaie) : les postes qui utilisent
--      un article ;
--    public.poste_materiel_prix_payes(p_articles) : pour le calcul, les lignes payées des articles demandés (factures des
--      documents qui comptent), avec rabais, majoration et prix net par unité, et les chiffres de l'article.
--
-- Les droits : écritures par fonctions seulement (security definer, et c'est la raison : l'équipe n'a aucun droit
-- d'écriture sur la table, sinon le navigateur pourrait écrire un lien vers un poste ou un article inexistant sans passer
-- par les contrôles). Elles vérifient l'appelant (is_team_member() ou auth.role() = service_role), search_path vide, noms
-- qualifiés. Lectures security invoker. Rien pour anon. Écritures en file : verrou consultatif de la transaction (7324, 1) ;
-- la file commune tient 7320, la bibliothèque 7321, le tri 7322, les prix d'achat 7323.
--
-- Compatible avec le code déjà en ligne : il ne connaît ni cette table ni ces fonctions. Aucune donnée écrite, aucune
-- fonction de note touchée : pas de recalcul. price_items et les prix d'achat ne changent pas.
-- Essais : supabase/tests/poste_materiel.sql. Défaire : docs/defaire/20261129100000_poste_materiel.sql.

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- =====================================================================================================================
-- 1. Les liens.

create table public.poste_materiel_liens (
  id uuid primary key default gen_random_uuid(),
  -- Le poste : l'entreprise, la désignation et l'unité telles que confirmées, leur clé normalisée, l'identifiant d'alors.
  company_id uuid not null references public.companies (id) on delete cascade,
  poste_designation text not null
    constraint poste_materiel_liens_poste_designation check (char_length(poste_designation) <= 500),
  poste_unite text not null
    constraint poste_materiel_liens_poste_unite check (char_length(poste_unite) <= 20),
  poste_cle_designation text generated always as (coalesce(public.cle_texte(poste_designation), '')) stored,
  poste_cle_unite text generated always as (coalesce(public.cle_texte(poste_unite), '')) stored,
  -- Dernier identifiant connu du poste dans price_items (sans clé étrangère : voir l'en-tête).
  poste_id uuid,
  -- L'article : la clé de prix_achat_articles, telle quelle.
  cle_fournisseur text not null
    constraint poste_materiel_liens_cle_fournisseur check (cle_fournisseur <> '' and char_length(cle_fournisseur) <= 200),
  cle_article text not null
    constraint poste_materiel_liens_cle_article check (cle_article ~ '^[nd]:' and char_length(cle_article) <= 600),
  cle_unite text not null
    constraint poste_materiel_liens_cle_unite check (cle_unite <> '' and char_length(cle_unite) <= 20),
  monnaie text not null
    constraint poste_materiel_liens_monnaie check (monnaie ~ '^[A-Z]{3}$'),
  -- Ce qu'on a vu de l'article à la confirmation (sa ligne la plus récente) : pour le nommer même quand plus rien ne compte.
  article_fournisseur text not null constraint poste_materiel_liens_article_fournisseur check (char_length(article_fournisseur) <= 200),
  article_numero text constraint poste_materiel_liens_article_numero check (char_length(article_numero) <= 60),
  article_designation text constraint poste_materiel_liens_article_designation check (char_length(article_designation) <= 500),
  article_complement text constraint poste_materiel_liens_article_complement check (char_length(article_complement) <= 2000),
  article_unite text constraint poste_materiel_liens_article_unite check (char_length(article_unite) <= 20),
  -- Matériel (dans l'unité de l'article) par unité du poste.
  quantite_par_unite numeric(10, 6) not null default 1
    constraint poste_materiel_liens_quantite check (quantite_par_unite > 0 and quantite_par_unite <= 1000),
  confirme_par uuid references auth.users (id) on delete set null,
  confirme_le timestamptz not null default now(),
  -- Une désignation et une unité dont on peut dire quelque chose.
  constraint poste_materiel_liens_poste_cle check (poste_cle_designation <> '' and poste_cle_unite <> '')
);

-- Au plus un article par poste ; sert aussi la lecture d'une entreprise.
create unique index poste_materiel_liens_poste_unique
  on public.poste_materiel_liens (company_id, poste_cle_designation, poste_cle_unite);
-- Les postes qui utilisent un article (la fiche d'un article des prix d'achat).
create index poste_materiel_liens_article_idx
  on public.poste_materiel_liens (cle_article, cle_fournisseur, cle_unite, monnaie);
-- Le poste d'origine d'un lien (poste modifié depuis le lien ; un poste relié de nouveau).
create index poste_materiel_liens_poste_id_idx on public.poste_materiel_liens (poste_id) where poste_id is not null;
create index poste_materiel_liens_confirme_par_idx on public.poste_materiel_liens (confirme_par) where confirme_par is not null;

alter table public.poste_materiel_liens enable row level security;
revoke all on public.poste_materiel_liens from public, anon, authenticated, service_role;
grant select on public.poste_materiel_liens to authenticated, service_role;
create policy "Équipe : lecture du matériel des postes" on public.poste_materiel_liens
  for select to authenticated using ((select public.is_team_member()));

comment on table public.poste_materiel_liens is
  'Le matériel d''un poste de la bibliothèque : « ce poste utilise cet article des prix d''achat », confirmé une fois, avec la quantité par unité du poste. Gardé à part de price_items (aucun lien de structure vers elle). Écrit par poste_materiel_lier et poste_materiel_delier seulement, lu par l''équipe (20261129100000).';
comment on column public.poste_materiel_liens.poste_cle_designation is
  'La désignation du poste normalisée (public.cle_texte) : avec l''entreprise et l''unité, c''est elle qui désigne le poste, et survit au remplacement de la bibliothèque.';
comment on column public.poste_materiel_liens.poste_id is
  'L''identifiant du poste (price_items.id) à la dernière confirmation, sans clé étrangère : reconnaît un poste modifié (état « a_confirmer »).';
comment on column public.poste_materiel_liens.cle_article is
  'L''article, comme prix_achat_articles le regroupe : cle_fournisseur, cle_article, cle_unite, monnaie.';
comment on column public.poste_materiel_liens.quantite_par_unite is
  'Matériel, dans l''unité de l''article, par unité du poste (de plus de 0 à 1000 ; 1 par défaut).';

-- =====================================================================================================================
-- 3a. L'état de chaque lien d'une entreprise (avant les écritures, qui s'en servent).

create function public.poste_materiel_rattachement(p_company uuid)
returns table (lien_id uuid, poste_id uuid, etat text)
language sql
stable
security invoker
set search_path = ''
as $$
  -- Une ligne par lien « lie » et par poste de même clé (deux postes à la même clé : deux lignes), une par lien
  -- « a_confirmer » (son poste d'origine, qui n'a pas d'autre lien « lie » ; le plus récemment confirmé s'il y en a
  -- plusieurs), une par lien « absent » (poste_id nul).
  with p as (
    select pi.id, coalesce(public.cle_texte(pi.designation), '') as kd, coalesce(public.cle_texte(pi.unit), '') as ku
    from public.price_items pi
    where pi.company_id = p_company
  ), l as (
    select x.id, x.poste_id, x.poste_cle_designation as kd, x.poste_cle_unite as ku, x.confirme_le
    from public.poste_materiel_liens x
    where x.company_id = p_company
  ), lie as (
    select l.id as lien_id, p.id as poste_id from l join p on p.kd = l.kd and p.ku = l.ku
  ), orphelins as (
    select l.* from l where not exists (select 1 from lie where lie.lien_id = l.id)
  ), a_confirmer as (
    select distinct on (o.poste_id) o.id as lien_id, o.poste_id
    from orphelins o
    join p on p.id = o.poste_id
    where not exists (select 1 from lie where lie.poste_id = o.poste_id)
    order by o.poste_id, o.confirme_le desc, o.id desc
  )
  select lie.lien_id, lie.poste_id, 'lie' from lie
  union all
  select c.lien_id, c.poste_id, 'a_confirmer' from a_confirmer c
  union all
  select o.id, null::uuid, 'absent' from orphelins o where not exists (select 1 from a_confirmer c where c.lien_id = o.id);
$$;

revoke all on function public.poste_materiel_rattachement(uuid) from public, anon, authenticated, service_role;
grant execute on function public.poste_materiel_rattachement(uuid) to authenticated, service_role;

comment on function public.poste_materiel_rattachement(uuid) is
  'Le matériel des postes : l''état de chaque lien d''une entreprise, rattaché à la lecture. « lie » : un poste a la même clé (entreprise, désignation et unité normalisées) ; « a_confirmer » : plus de poste à cette clé, mais le poste d''origine existe, modifié ; « absent » : ni l''un ni l''autre. Lecture (security invoker), hors de la file commune (20261129100000).';

-- =====================================================================================================================
-- 2. Les écritures.

create function public.poste_materiel_lier(
  p_poste uuid,
  p_cle_fournisseur text,
  p_cle_article text,
  p_cle_unite text,
  p_monnaie text,
  p_quantite_par_unite numeric default 1
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
-- Crée ou remplace le lien du poste p_poste (price_items.id) vers l'article (sa clé de prix_achat_articles).
-- Vérifie : l'appelant (équipe ou serveur) ; le poste existe, a une désignation lisible et une unité ; l'article existe
-- parmi les prix qui comptent (au moins une ligne d'article, de quantité et de prix positifs, sur une facture hors variante
-- ou une offre / confirmation, d'un document qui compte : ce que prix_achat_articles liste dans l'une de ses deux sortes) et
-- a une unité ; la quantité par unité est un nombre de plus de 0 à 1000, 6 décimales au plus.
-- Laisse au code : si l'unité de l'article se convertit en celle du poste (la quantité confirmée par le patron porte la
-- conversion : 2 m² de plaque par m² de cloison, 0,02 m³ de bois par mètre de poutre), et la régie.
-- Rend { action, lien, avant } :
--   action « cree » (pas de lien à la clé du poste), « remplace » (un autre article ou une autre quantité), « inchange » ;
--   lien : la ligne de poste_materiel_liens écrite (to_jsonb) ;
--   avant : la ligne remplacée (action « remplace »), ou le lien d'avant une modification du poste repris sur la nouvelle
--     désignation (« a_confirmer », retiré ici), avec son état (clé « etat ») ; null sinon. « Annuler » : poste_materiel_delier
--     du nouveau lien, puis, si avant.etat = « lie », poste_materiel_lier avec les valeurs d'avant.
declare
  v_poste record;
  v_kd text;
  v_ku text;
  v_ligne record;
  v_avant public.poste_materiel_liens;
  v_ancien public.poste_materiel_liens;
  v_lien public.poste_materiel_liens;
  v_action text;
  v_avant_json jsonb;
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  if p_poste is null then
    raise exception 'Le poste est obligatoire.' using errcode = '22023';
  end if;
  if p_cle_fournisseur is null or p_cle_article is null or p_cle_unite is null or p_monnaie is null then
    raise exception 'L''article est obligatoire (fournisseur, article, unité, monnaie).' using errcode = '22023';
  end if;
  if p_monnaie !~ '^[A-Z]{3}$' or p_cle_article !~ '^[nd]:' or char_length(p_cle_article) > 600
     or char_length(p_cle_fournisseur) > 200 or char_length(p_cle_unite) > 20 then
    raise exception 'Article illisible.' using errcode = '22023';
  end if;
  if p_cle_unite = '' then
    raise exception 'L''article n''a pas d''unité sur ses factures : la quantité par unité du poste ne veut rien dire.' using errcode = '22023';
  end if;
  if p_quantite_par_unite is null or not (p_quantite_par_unite > 0 and p_quantite_par_unite <= 1000)
     or scale(p_quantite_par_unite) > 6 then
    raise exception 'Quantité par unité % : un nombre de plus de 0 à 1000, 6 décimales au plus.', coalesce(p_quantite_par_unite::text, 'vide')
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(7324, 1);

  select pi.id, pi.company_id, pi.designation, pi.unit into v_poste from public.price_items pi where pi.id = p_poste;
  if not found then
    raise exception 'Poste introuvable dans les prix posés (supprimé, ou la liste a été remplacée ?).' using errcode = '22023';
  end if;
  v_kd := coalesce(public.cle_texte(v_poste.designation), '');
  v_ku := coalesce(public.cle_texte(v_poste.unit), '');
  if v_kd = '' then
    raise exception 'La désignation du poste est illisible.' using errcode = '22023';
  end if;
  if v_ku = '' then
    raise exception 'Le poste n''a pas d''unité : la quantité de matériel par unité ne veut rien dire. Donner une unité au poste d''abord.'
      using errcode = '22023';
  end if;
  if char_length(v_poste.designation) > 500 or char_length(v_poste.unit) > 20 then
    raise exception 'La désignation ou l''unité du poste est trop longue.' using errcode = '22023';
  end if;

  -- L'article, parmi les prix qui comptent : sa ligne la plus récente (même ordre que prix_achat_articles).
  select d.fournisseur, li.article, li.designation, li.complement, li.unite into v_ligne
  from public.prix_achat_lignes li
  join public.prix_achat_documents d on d.id = li.document_id
  where li.cle_article = p_cle_article and d.cle_fournisseur = p_cle_fournisseur and d.monnaie = p_monnaie
    and lower(coalesce(btrim(li.unite), '')) = p_cle_unite
    and d.compte and li.nature = 'article' and li.quantite > 0 and li.prix_net_unitaire > 0
    and ((d.type_document = 'facture' and not li.hors_total) or d.type_document in ('offre', 'confirmation de commande'))
  order by d.date_document desc nulls last, d.depose_le desc, d.numero_document desc nulls last, d.version desc nulls last,
           d.id desc, li.rang desc
  limit 1;
  if not found then
    raise exception 'Article introuvable dans les prix d''achat qui comptent.' using errcode = '22023';
  end if;

  select * into v_avant from public.poste_materiel_liens x
  where x.company_id = v_poste.company_id and x.poste_cle_designation = v_kd and x.poste_cle_unite = v_ku;

  if v_avant.id is null then
    v_action := 'cree';
    insert into public.poste_materiel_liens (company_id, poste_designation, poste_unite, poste_id, cle_fournisseur, cle_article,
      cle_unite, monnaie, article_fournisseur, article_numero, article_designation, article_complement, article_unite,
      quantite_par_unite, confirme_par)
    values (v_poste.company_id, v_poste.designation, v_poste.unit, v_poste.id, p_cle_fournisseur, p_cle_article, p_cle_unite,
      p_monnaie, v_ligne.fournisseur, v_ligne.article, v_ligne.designation, v_ligne.complement, v_ligne.unite,
      p_quantite_par_unite, (select auth.uid()))
    returning * into v_lien;
  elsif (v_avant.cle_fournisseur, v_avant.cle_article, v_avant.cle_unite, v_avant.monnaie, v_avant.quantite_par_unite)
        = (p_cle_fournisseur, p_cle_article, p_cle_unite, p_monnaie, p_quantite_par_unite) then
    -- Le même lien : rien ne change de ce qui a été confirmé ; le poste d'origine et ce qu'on voit de l'article sont remis à
    -- jour (après un remplacement de la bibliothèque, l'identifiant du poste a changé).
    v_action := 'inchange';
    update public.poste_materiel_liens x set
      poste_designation = v_poste.designation, poste_unite = v_poste.unit, poste_id = v_poste.id,
      article_fournisseur = v_ligne.fournisseur, article_numero = v_ligne.article, article_designation = v_ligne.designation,
      article_complement = v_ligne.complement, article_unite = v_ligne.unite
    where x.id = v_avant.id
    returning * into v_lien;
  else
    v_action := 'remplace';
    update public.poste_materiel_liens x set
      poste_designation = v_poste.designation, poste_unite = v_poste.unit, poste_id = v_poste.id,
      cle_fournisseur = p_cle_fournisseur, cle_article = p_cle_article, cle_unite = p_cle_unite, monnaie = p_monnaie,
      article_fournisseur = v_ligne.fournisseur, article_numero = v_ligne.article, article_designation = v_ligne.designation,
      article_complement = v_ligne.complement, article_unite = v_ligne.unite,
      quantite_par_unite = p_quantite_par_unite, confirme_par = (select auth.uid()), confirme_le = now()
    where x.id = v_avant.id
    returning * into v_lien;
    v_avant_json := to_jsonb(v_avant) || jsonb_build_object('etat', 'lie');
  end if;

  -- Le lien d'avant une modification de ce poste (« a_confirmer » : sa clé n'est plus celle d'aucun poste, son poste
  -- d'origine est celui-ci) : le patron vient de dire le matériel du poste tel qu'il est, l'ancien lien est retiré.
  for v_ancien in
    select x.* from public.poste_materiel_liens x
    where x.company_id = v_poste.company_id and x.poste_id = v_poste.id and x.id <> v_lien.id
      and not exists (select 1 from public.price_items pi
                      where pi.company_id = x.company_id
                        and coalesce(public.cle_texte(pi.designation), '') = x.poste_cle_designation
                        and coalesce(public.cle_texte(pi.unit), '') = x.poste_cle_unite)
    order by x.confirme_le desc, x.id desc
  loop
    delete from public.poste_materiel_liens x where x.id = v_ancien.id;
    v_avant_json := coalesce(v_avant_json, to_jsonb(v_ancien) || jsonb_build_object('etat', 'a_confirmer'));
  end loop;

  return jsonb_build_object('action', v_action, 'lien', to_jsonb(v_lien), 'avant', v_avant_json);
end;
$$;

revoke all on function public.poste_materiel_lier(uuid, text, text, text, text, numeric) from public, anon, authenticated, service_role;
grant execute on function public.poste_materiel_lier(uuid, text, text, text, text, numeric) to authenticated, service_role;

comment on function public.poste_materiel_lier(uuid, text, text, text, text, numeric) is
  'Le matériel des postes : « ce poste utilise cet article ». Crée ou remplace le lien du poste (price_items.id) vers l''article (clé de prix_achat_articles), avec la quantité par unité du poste (de plus de 0 à 1000, 1 par défaut). Refuse un poste ou un article inexistant (parmi les prix qui comptent), une unité vide, une quantité hors bornes. Rend { action : cree | remplace | inchange, lien, avant }. L''équipe ou le serveur (20261129100000).';

create function public.poste_materiel_delier(p_lien uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '5s'
as $$
-- Retire un lien (son identifiant : les lectures le rendent). Rend { action, lien, refaire } :
--   action « delie », ou « absent » (déjà retiré : sans effet, lien et refaire nuls) ;
--   lien : la ligne retirée (to_jsonb) ;
--   refaire : les paramètres de poste_materiel_lier qui refont ce lien à l'identique (« Annuler »), { p_poste,
--     p_cle_fournisseur, p_cle_article, p_cle_unite, p_monnaie, p_quantite_par_unite } ; null si le lien n'était pas « lie »
--     (son poste n'est plus dans les prix posés, ou a changé : il ne se refait pas tel quel).
declare
  v_lien public.poste_materiel_liens;
  v_poste uuid;
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  if p_lien is null then
    raise exception 'Le lien est obligatoire.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(7324, 1);
  select * into v_lien from public.poste_materiel_liens x where x.id = p_lien;
  if not found then
    return jsonb_build_object('action', 'absent', 'lien', null, 'refaire', null);
  end if;
  -- Le poste qui le refait : celui d'origine s'il porte toujours la clé, sinon un poste de même clé.
  select r.poste_id into v_poste
  from public.poste_materiel_rattachement(v_lien.company_id) r
  where r.lien_id = v_lien.id and r.etat = 'lie'
  order by r.poste_id = v_lien.poste_id desc, r.poste_id
  limit 1;
  delete from public.poste_materiel_liens x where x.id = v_lien.id;
  return jsonb_build_object('action', 'delie', 'lien', to_jsonb(v_lien), 'refaire',
    case when v_poste is not null then jsonb_build_object('p_poste', v_poste, 'p_cle_fournisseur', v_lien.cle_fournisseur,
      'p_cle_article', v_lien.cle_article, 'p_cle_unite', v_lien.cle_unite, 'p_monnaie', v_lien.monnaie,
      'p_quantite_par_unite', v_lien.quantite_par_unite) end);
end;
$$;

revoke all on function public.poste_materiel_delier(uuid) from public, anon, authenticated, service_role;
grant execute on function public.poste_materiel_delier(uuid) to authenticated, service_role;

comment on function public.poste_materiel_delier(uuid) is
  'Le matériel des postes : retire un lien. Rend { action : delie | absent, lien (la ligne retirée), refaire (les paramètres de poste_materiel_lier pour « Annuler », null si le poste n''est plus là tel quel) }. Aucun prix ne change. L''équipe ou le serveur (20261129100000).';

-- =====================================================================================================================
-- 3b. Les lectures.

create function public.poste_materiel_de_entreprise(p_company uuid, p_poste uuid default null)
returns table (
  poste_id uuid,
  poste_designation text,
  poste_unite text,
  poste_cfc text,
  poste_prix numeric,
  etat text,
  lien_id uuid,
  lien_designation text,
  lien_unite text,
  quantite_par_unite numeric,
  confirme_par uuid,
  confirme_le timestamptz,
  cle_fournisseur text,
  cle_article text,
  cle_unite text,
  monnaie text,
  article_fournisseur text,
  article_numero text,
  article_designation text,
  article_complement text,
  article_unite text,
  article_etat text,
  dernier_prix_paye numeric,
  dernier_paye_le date
)
language sql
stable
security invoker
set search_path = ''
as $$
  -- p_poste nul : tous les postes de l'entreprise (une ligne chacun, etat « sans_lien » quand il n'en a pas), par
  -- désignation, puis les liens « absent » (poste_id nul ; poste_designation et poste_unite : celles de la confirmation).
  -- p_poste donné : ce poste seul (aucune ligne s'il n'est pas de cette entreprise).
  -- article_etat : « paye » (au moins un prix payé qui compte : facture), « propose » (seulement des offres ou
  -- confirmations qui comptent), « sans_prix » (plus aucun document qui compte) ; null sans lien.
  -- dernier_prix_paye, dernier_paye_le : le dernier prix net par unité payé (comme prix_achat_articles, sorte « factures »).
  with r as (
    select * from public.poste_materiel_rattachement(p_company)
  ), postes as (
    select pi.id as poste_id, pi.designation, pi.unit, pi.cfc, pi.unit_price, coalesce(r.etat, 'sans_lien') as etat, r.lien_id,
      0 as ordre, coalesce(public.cle_texte(pi.designation), '') as tri
    from public.price_items pi
    left join r on r.poste_id = pi.id
    where pi.company_id = p_company and (p_poste is null or pi.id = p_poste)
    union all
    select null, l.poste_designation, l.poste_unite, null, null, 'absent', l.id, 1, l.poste_cle_designation
    from r join public.poste_materiel_liens l on l.id = r.lien_id
    where r.etat = 'absent' and p_poste is null
  )
  select p.poste_id, p.designation, p.unit, p.cfc, p.unit_price, p.etat, l.id, l.poste_designation, l.poste_unite,
    l.quantite_par_unite, l.confirme_par, l.confirme_le, l.cle_fournisseur, l.cle_article, l.cle_unite, l.monnaie,
    l.article_fournisseur, l.article_numero, l.article_designation, l.article_complement, l.article_unite,
    case when l.id is null then null when a.paye then 'paye' when a.propose then 'propose' else 'sans_prix' end,
    a.dernier_prix, a.dernier_le
  from postes p
  left join public.poste_materiel_liens l on l.id = p.lien_id
  left join lateral (
    select bool_or(d.type_document = 'facture' and not li.hors_total) as paye,
      bool_or(d.type_document in ('offre', 'confirmation de commande')) as propose,
      (array_agg(li.prix_net_unitaire order by d.date_document desc nulls last, d.depose_le desc, d.numero_document desc nulls last,
                 d.version desc nulls last, d.id desc, li.rang desc)
         filter (where d.type_document = 'facture' and not li.hors_total))[1] as dernier_prix,
      (array_agg(d.date_document order by d.date_document desc nulls last, d.depose_le desc, d.numero_document desc nulls last,
                 d.version desc nulls last, d.id desc, li.rang desc)
         filter (where d.type_document = 'facture' and not li.hors_total))[1] as dernier_le
    from public.prix_achat_lignes li
    join public.prix_achat_documents d on d.id = li.document_id
    where l.id is not null
      and li.cle_article = l.cle_article and d.cle_fournisseur = l.cle_fournisseur and d.monnaie = l.monnaie
      and lower(coalesce(btrim(li.unite), '')) = l.cle_unite
      and d.compte and li.nature = 'article' and li.quantite > 0 and li.prix_net_unitaire > 0
      and ((d.type_document = 'facture' and not li.hors_total) or d.type_document in ('offre', 'confirmation de commande'))
  ) a on true
  order by p.ordre, p.tri, p.poste_id, l.id;
$$;

revoke all on function public.poste_materiel_de_entreprise(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.poste_materiel_de_entreprise(uuid, uuid) to authenticated, service_role;

comment on function public.poste_materiel_de_entreprise(uuid, uuid) is
  'Le matériel des postes : les postes d''une entreprise (ou un seul, p_poste) avec leur lien (etat : sans_lien, lie, a_confirmer) et l''article lié (article_etat : paye, propose, sans_prix ; dernier prix payé), puis les liens « absent » quand toute l''entreprise est demandée. Lecture légère (security invoker), hors de la file commune (20261129100000).';

create function public.poste_materiel_de_article(p_cle_fournisseur text, p_cle_article text, p_cle_unite text, p_monnaie text)
returns table (
  lien_id uuid,
  company_id uuid,
  entreprise text,
  etat text,
  poste_id uuid,
  poste_designation text,
  poste_unite text,
  poste_prix numeric,
  lien_designation text,
  lien_unite text,
  quantite_par_unite numeric,
  confirme_par uuid,
  confirme_le timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  -- Les liens vers cet article (sa clé de prix_achat_articles), un par poste : « lie » (poste_id, désignation, unité et
  -- prix posé actuels ; deux postes à la même clé : deux lignes), « a_confirmer » (le poste d'origine, modifié),
  -- « absent » (poste_id nul ; désignation et unité de la confirmation). entreprise : son nom court, à défaut son nom.
  -- Par entreprise, puis désignation.
  with l as (
    select x.* from public.poste_materiel_liens x
    where x.cle_article = p_cle_article and x.cle_fournisseur = p_cle_fournisseur and x.cle_unite = p_cle_unite
      and x.monnaie = p_monnaie
  ), r as (
    select rr.* from (select distinct l.company_id from l) c
    cross join lateral public.poste_materiel_rattachement(c.company_id) rr
  )
  select l.id, l.company_id, coalesce(nullif(btrim(c.short_name), ''), c.name), r.etat, r.poste_id,
    coalesce(pi.designation, l.poste_designation), case when pi.id is not null then pi.unit else l.poste_unite end, pi.unit_price,
    l.poste_designation, l.poste_unite, l.quantite_par_unite, l.confirme_par, l.confirme_le
  from l
  join r on r.lien_id = l.id
  join public.companies c on c.id = l.company_id
  left join public.price_items pi on pi.id = r.poste_id
  order by coalesce(nullif(btrim(c.short_name), ''), c.name), l.company_id, coalesce(public.cle_texte(pi.designation), l.poste_cle_designation),
    r.poste_id, l.id;
$$;

revoke all on function public.poste_materiel_de_article(text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.poste_materiel_de_article(text, text, text, text) to authenticated, service_role;

comment on function public.poste_materiel_de_article(text, text, text, text) is
  'Le matériel des postes : les postes qui utilisent un article des prix d''achat (clé de prix_achat_articles), avec leur état (lie, a_confirmer, absent), leur entreprise et la quantité par unité. Lecture légère (security invoker), hors de la file commune (20261129100000).';

create function public.poste_materiel_prix_payes(p_articles jsonb)
returns table (
  cle_fournisseur text,
  cle_article text,
  cle_unite text,
  monnaie text,
  recent integer,
  ligne_id uuid,
  document_id uuid,
  numero_document text,
  date_document date,
  depose_le timestamptz,
  fournisseur text,
  article text,
  designation text,
  complement text,
  unite text,
  quantite numeric,
  prix_brut numeric,
  rabais_pct numeric,
  majoration_pct numeric,
  prix_net numeric,
  prix_pour numeric,
  prix_net_unitaire numeric,
  montant numeric,
  controle text,
  prix_min numeric,
  prix_max numeric,
  achats integer,
  lignes integer
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
-- p_articles : un tableau de 1 à 20 clés d'article { cle_fournisseur, cle_article, cle_unite, monnaie } (ces clés seulement).
-- Rend, pour chaque article, ses lignes payées : celles que prix_achat_articles compte dans la sorte « factures » (document
-- qui compte, facture, nature « article », hors variante, quantité et prix positifs), de la plus récente (recent = 1, le
-- « dernier prix » de prix_achat_articles) à la plus ancienne ; avec, répétés sur chaque ligne, les chiffres de l'article
-- (prix_min, prix_max, achats : documents, lignes). Un article sans prix payé ne rend aucune ligne. Rabais toujours négatif
-- (-25 : 25 % de moins), majoration positive, comme sur les lignes.
declare
  v_cle text;
  e jsonb;
  v_rang bigint;
begin
  if p_articles is null or jsonb_typeof(p_articles) <> 'array' or jsonb_array_length(p_articles) = 0 then
    raise exception 'poste_materiel_prix_payes : un tableau d''articles est attendu.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_articles) > 20 then
    raise exception 'poste_materiel_prix_payes : 20 articles au plus.' using errcode = '22023';
  end if;
  for e, v_rang in select t.e, t.o from jsonb_array_elements(p_articles) with ordinality t(e, o) loop
    if jsonb_typeof(e) <> 'object' then
      raise exception 'poste_materiel_prix_payes : article % illisible.', v_rang using errcode = '22023';
    end if;
    select k into v_cle from jsonb_object_keys(e) k where k not in ('cle_fournisseur', 'cle_article', 'cle_unite', 'monnaie') limit 1;
    if v_cle is not null then
      raise exception 'poste_materiel_prix_payes : article % : clé inconnue « % ».', v_rang, v_cle using errcode = '22023';
    end if;
    if coalesce(jsonb_typeof(e -> 'cle_fournisseur'), '') <> 'string' or coalesce(jsonb_typeof(e -> 'cle_article'), '') <> 'string'
       or coalesce(jsonb_typeof(e -> 'cle_unite'), '') <> 'string' or coalesce(jsonb_typeof(e -> 'monnaie'), '') <> 'string' then
      raise exception 'poste_materiel_prix_payes : article % : les quatre clés sont des textes.', v_rang using errcode = '22023';
    end if;
  end loop;

  return query
  with a as (
    select distinct t.e ->> 'cle_fournisseur' as kf, t.e ->> 'cle_article' as ka, t.e ->> 'cle_unite' as ku, t.e ->> 'monnaie' as km
    from jsonb_array_elements(p_articles) t(e)
  ), l as (
    select a.kf, a.ka, a.ku, a.km, li.id as ligne, d.id as doc, d.numero_document, d.date_document, d.depose_le, d.fournisseur,
      li.article, li.designation, li.complement, li.unite, li.quantite, li.prix_brut, li.rabais_pct, li.majoration_pct,
      li.prix_net, li.prix_pour, li.prix_net_unitaire, li.montant, li.controle,
      row_number() over (partition by a.kf, a.ka, a.ku, a.km
                         order by d.date_document desc nulls last, d.depose_le desc, d.numero_document desc nulls last,
                                  d.version desc nulls last, d.id desc, li.rang desc) as r
    from a
    join public.prix_achat_lignes li on li.cle_article = a.ka
    join public.prix_achat_documents d on d.id = li.document_id
    where d.cle_fournisseur = a.kf and d.monnaie = a.km and lower(coalesce(btrim(li.unite), '')) = a.ku
      and d.compte and d.type_document = 'facture' and li.nature = 'article' and not li.hors_total
      and li.quantite > 0 and li.prix_net_unitaire > 0
  ), g as (
    select l.kf, l.ka, l.ku, l.km, min(l.prix_net_unitaire) as pmin, max(l.prix_net_unitaire) as pmax,
      count(distinct l.doc)::integer as achats, count(*)::integer as lignes
    from l group by l.kf, l.ka, l.ku, l.km
  )
  select l.kf, l.ka, l.ku, l.km, l.r::integer, l.ligne, l.doc, l.numero_document, l.date_document, l.depose_le, l.fournisseur,
    l.article, l.designation, l.complement, l.unite, l.quantite, l.prix_brut, l.rabais_pct, l.majoration_pct, l.prix_net,
    l.prix_pour, l.prix_net_unitaire, l.montant, l.controle, g.pmin, g.pmax, g.achats, g.lignes
  from l
  join g on (g.kf, g.ka, g.ku, g.km) = (l.kf, l.ka, l.ku, l.km)
  order by l.kf, l.ka, l.ku, l.km, l.r;
end;
$$;

revoke all on function public.poste_materiel_prix_payes(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.poste_materiel_prix_payes(jsonb) to authenticated, service_role;

comment on function public.poste_materiel_prix_payes(jsonb) is
  'Le matériel des postes, pour « Proposer un prix » : les lignes payées (factures des documents qui comptent, comme prix_achat_articles sorte « factures ») de 1 à 20 articles, de la plus récente à la plus ancienne, avec prix brut, rabais, majoration, prix net par unité, et les chiffres de l''article (plus bas, plus haut, achats, lignes). Lecture légère (security invoker), hors de la file commune (20261129100000).';

notify pgrst, 'reload schema';
