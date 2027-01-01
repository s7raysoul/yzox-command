-- Essais de la migration 20261115100000 (« Rail des chantiers », v4.0 lot 1b) sur la base locale, sans rien y laisser : tout
-- tourne dans une transaction annulée. Les cas factices (libellés « [Essai] », identifiants fixes) sont portés par trois
-- entreprises factices, E et F (actives) et G (inactive), au métier CFC 9941 qu'aucune vraie entreprise ni aucun vrai projet
-- n'a : les vraies lignes ne changent pas d'étape. Sur la base réelle, on compare deux lectures entre elles (un nombre et sa
-- liste), jamais à une valeur fixe.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/rail_des_chantiers.sql
--
-- now() est figé pour toute la transaction : les fenêtres de 48 heures ne bougent pas pendant les essais.

\set ON_ERROR_STOP on
-- Une seule photo de la base pour tout le fichier : une écriture d'une autre session (l'application ouverte) pendant les
-- essais ne peut pas faire différer deux lectures d'un même nombre.
begin isolation level repeatable read;
set local client_min_messages = warning;

-- 20261117560000 (ménage élargi) : la vue triage_classee est retirée. Cet essai pose des états de l'ancien Tri comme
-- decide_liasse les écrivait : sa file classée, recopiée ici telle qu'elle était (définition de 20261115150000), le temps
-- de la transaction.
create temp view triage_classee as
 SELECT c.project_id,
    c.kind,
    c.source,
    c.canton,
    c.commune,
    c.published_on,
    c.created_at,
    c.inquiry_end,
    c.offer_deadline,
    c.window_end,
    c.best_score,
    c.company_ids,
    c.companies_count,
    c.size,
    c.work_type,
    c.has_email,
    c.has_phone,
    c.has_architect_address,
    c.has_architect_name,
    c.has_applicant_address,
    c.architect_relevant_90d,
    c.architect_replies,
    c.architect_last_sent_at,
    c.decision,
    c.snooze_until,
    c.snooze_until_permit,
    c.due_today,
    p.architect,
    p.lots_cfc,
        CASE
            WHEN NOT COALESCE(c.due_today, false) OR c.decision IS NOT NULL THEN NULL::text
            WHEN (EXISTS ( SELECT 1
               FROM public.offer_drafts od
              WHERE od.project_id = c.project_id AND (od.status = ANY (ARRAY['brouillon'::text, 'pret'::text])))) THEN NULL::text
            WHEN c.kind = 'appel_offres'::text AND cardinality(p.lots_cfc) > 0 AND NOT (EXISTS ( SELECT 1
               FROM unnest(p.lots_cfc) l(code)
              WHERE "left"(l.code, 1) <> '2'::text)) AND NOT (EXISTS ( SELECT 1
               FROM unnest(p.lots_cfc) lot(code)
                 CROSS JOIN unnest(c.company_ids) cid(id)
                 JOIN public.companies co ON co.id = cid.id
                 CROSS JOIN LATERAL unnest(co.cfc_codes) metier(code)
                 CROSS JOIN LATERAL ( SELECT replace(lot.code, '.'::text, ''::text) AS l,
                        regexp_replace(metier.code, '\D'::text, ''::text, 'g'::text) AS m) d
              WHERE length(d.m) >= 2 AND (d.l ~~ (d.m || '%'::text) OR d.m ~~ (d.l || '%'::text)))) THEN 'autre_metier'::text
            WHEN p.architect ~* '(clima|chauffage|sanitaire|charpente|couverture|ferblant|[eé]nergie|groupe e( |$)|sun energy|construction bois|installat)'::text THEN 'installateur'::text
            WHEN c.kind = 'enquete'::text AND NOT (c.has_email OR c.has_phone OR c.has_architect_address OR c.has_applicant_address OR c.has_architect_name) THEN 'sans_contact'::text
            ELSE NULL::text
        END AS liasse_regle
   FROM public.triage_candidates c
     JOIN public.projects p ON p.id = c.project_id;

create temp table t_ctx on commit drop as
select (now() at time zone 'Europe/Zurich')::date as today;

-- =====================================================================================================================
-- 1. Signatures, droits, colonnes, fonctions simples

do $$
declare
  f text;
begin
  -- Lot 13 (20261115190000) : la page prend aussi p_note_min et p_cle, les nombres p_note_min.
  foreach f in array array['public.chantiers_rail(uuid[])', 'public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)',
    'public.chantiers_chiffres(uuid[], integer, timestamptz)', 'public.recherche_generale(text, integer, uuid[])', 'public.cle_texte(text)',
    'public.jour_ou_nul(text)', 'public.rail_jours_delai_passe()', 'public.rail_fin_suivie(text, timestamptz, date, date, timestamptz)',
    'public.localite_adresse(text)'] loop
    assert to_regprocedure(f) is not null, format('%s existe', f);
    assert not has_function_privilege('anon', f, 'execute'), format('anon ne doit pas exécuter %s', f);
    assert has_function_privilege('authenticated', f, 'execute'), format('authenticated exécute %s', f);
    assert has_function_privilege('service_role', f, 'execute'), format('service_role exécute %s', f);
    -- Une fonction security definer lirait les tables malgré les règles d'accès de l'appelant.
    assert (select not p.prosecdef and l.lanname in ('sql', 'plpgsql') and p.proconfig @> array['search_path=""']
            from pg_proc p join pg_language l on l.oid = p.prolang where p.oid = to_regprocedure(f)),
      format('%s : security invoker, search_path vide', f);
  end loop;
  assert (select bool_and(provolatile = 'i') from pg_proc where oid in ('public.cle_texte(text)'::regprocedure,
    'public.rail_jours_delai_passe()'::regprocedure, 'public.rail_fin_suivie(text, timestamptz, date, date, timestamptz)'::regprocedure,
    'public.localite_adresse(text)'::regprocedure)), 'fonctions simples immuables';
  -- jour_ou_nul suit l'année en cours : stable.
  assert (select provolatile = 's' from pg_proc where oid = 'public.jour_ou_nul(text)'::regprocedure), 'jour_ou_nul stable';
  -- Aucune fonction ne prend plus de jour : la base lit le sien.
  assert to_regprocedure('public.chantiers_rail(date, uuid[])') is null and to_regprocedure('public.chantiers_page(date, uuid[], text, integer, integer)') is null
    and to_regprocedure('public.chantiers_chiffres(date, uuid[])') is null, 'plus de paramètre de jour';
  assert (select bool_and(provolatile = 's') from pg_proc where oid in ('public.chantiers_rail(uuid[])'::regprocedure,
    'public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)'::regprocedure, 'public.chantiers_chiffres(uuid[], integer, timestamptz)'::regprocedure,
    'public.recherche_generale(text, integer, uuid[])'::regprocedure)), 'lectures stables';
  -- Une seule signature par nom (appel nommé de PostgREST sans ambiguïté).
  assert (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
          and proname in ('chantiers_rail', 'chantiers_page', 'chantiers_chiffres', 'recherche_generale', 'cle_texte', 'jour_ou_nul',
            'rail_jours_delai_passe', 'rail_fin_suivie', 'localite_adresse')) = 9, 'une signature par fonction';
  assert pg_get_function_arguments('public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)'::regprocedure)
    = 'p_companies uuid[] DEFAULT NULL::uuid[], p_liste text DEFAULT NULL::text, p_limite integer DEFAULT 300, p_apres integer DEFAULT 0, p_note_min integer DEFAULT NULL::integer, p_cle text DEFAULT NULL::text, p_chiffres boolean DEFAULT true, p_depuis timestamp with time zone DEFAULT NULL::timestamp with time zone, p_apres_cle text DEFAULT NULL::text, p_cles text[] DEFAULT NULL::text[], p_commune text DEFAULT NULL::text, p_canton text DEFAULT NULL::text, p_sorte text DEFAULT NULL::text',
    'chantiers_page : arguments (p_apres_cle depuis 20261115270000 ; p_cles, p_commune, p_canton depuis 20261117300000 ; p_sorte depuis 20270101100000)';
  assert pg_get_function_arguments('public.recherche_generale(text, integer, uuid[])'::regprocedure)
    = 'p_q text, p_limite integer DEFAULT 5, p_companies uuid[] DEFAULT NULL::uuid[]', 'recherche_generale : arguments (p_companies depuis 20261117300000)';

  assert (select is_nullable = 'YES' and data_type = 'text' from information_schema.columns
          where table_schema = 'public' and table_name = 'companies' and column_name = 'short_name'), 'companies.short_name';
  assert (select is_nullable = 'YES' from information_schema.columns
          where table_schema = 'public' and table_name = 'offer_drafts' and column_name = 'sent_via'), 'offer_drafts.sent_via';
  assert (select is_generated = 'ALWAYS' from information_schema.columns
          where table_schema = 'public' and table_name = 'projects' and column_name = 'cle_recherche'), 'projects.cle_recherche calculée';
  assert (select is_generated = 'ALWAYS' from information_schema.columns
          where table_schema = 'public' and table_name = 'project_analyses' and column_name = 'cle_resume'), 'project_analyses.cle_resume calculée';

  -- Les autres fiches par leur nom ; celles du chauffage et du carrelage, renommées le 15.11.2026, quel que soit leur nom.
  assert not exists (
    select 1 from public.companies c
    join (values ('FS Plâtrerie et Peinture', 'Plâtrerie'), ('MS Charpente et Couverture', 'Charpente'), ('Uniform', 'Menuiserie')) v(nom, court)
      on v.nom = c.name
    where c.short_name is distinct from v.court
  ), 'noms courts posés';
  -- La fiche du chauffage, quel que soit son nom (« FS Sanitaire et Chauffage » en local, « FS Chauffage et Sanitaire » en
  -- ligne tant qu'elle n'est pas renommée) : toute fiche dont le nom dit « chauffage ».
  assert not exists (
    select 1 from public.companies c
    where c.name ~* 'chauffage' and c.name not like '[Essai]%' and c.short_name is distinct from 'Chauffage'
  ), 'nom court du chauffage posé, quel que soit le nom de la fiche';
  -- Celle du carrelage (« FS Carrelage » en local, « APS Concept Carrelage » en ligne tant qu'elle n'est pas renommée).
  assert not exists (
    select 1 from public.companies c
    where c.name ~* 'carrelage' and c.name not like '[Essai]%' and c.short_name is distinct from 'Carrelage'
  ), 'nom court du carrelage posé, quel que soit le nom de la fiche';

  assert public.cle_texte('  Corcelles - CORMONDRÈCHE ') = 'corcelles cormondreche', 'cle_texte : accents, casse, tirets';
  assert public.cle_texte('Œuvre d’Étoy') = 'oeuvre d etoy', 'cle_texte : œ et apostrophe';
  assert public.cle_texte('2026-001') = '2026 001', 'cle_texte : numéro de devis';
  assert public.cle_texte('') is null and public.cle_texte(null) is null, 'cle_texte : vide';

  assert public.rail_jours_delai_passe() = 7, 'réglage : 7 jours';

  -- Une date impossible, mal écrite ou d'une année absurde rend nul, jamais une erreur. Les dates sont tirées de l'année en
  -- cours à l'heure de Zurich (bornes : de l'année passée à dans trois ans) : l'essai passe n'importe quel jour.
  declare
    y constant int := extract(year from now() at time zone 'Europe/Zurich')::int;
    -- Une année bissextile et une qui ne l'est pas, toujours présentes parmi les cinq années acceptées.
    bis constant int := (select min(a) from generate_series(y - 1, y + 3) a where (a % 4 = 0 and a % 100 <> 0) or a % 400 = 0);
    commune constant int := (select min(a) from generate_series(y - 1, y + 3) a where not ((a % 4 = 0 and a % 100 <> 0) or a % 400 = 0));
  begin
    assert public.jour_ou_nul(y || '-11-17') = make_date(y, 11, 17), 'jour_ou_nul : jour';
    assert public.jour_ou_nul(y || '-11-17T10:00:00+01:00') = make_date(y, 11, 17), 'jour_ou_nul : instant';
    assert public.jour_ou_nul(bis || '-02-29') = make_date(bis, 2, 29), 'jour_ou_nul : 29 février d''une année bissextile';
    assert public.jour_ou_nul(commune || '-02-29') is null and public.jour_ou_nul(y || '-02-30') is null
      and public.jour_ou_nul(y || '-04-31') is null, 'jour_ou_nul : jour qui n''existe pas';
    assert public.jour_ou_nul((y - 1) || '-01-01') is not null and public.jour_ou_nul((y + 3) || '-12-31') is not null,
      'jour_ou_nul : années bornes';
    assert public.jour_ou_nul('1000-01-01') is null and public.jour_ou_nul('9999-12-31') is null
      and public.jour_ou_nul((y - 2) || '-12-31') is null and public.jour_ou_nul((y + 4) || '-01-01') is null, 'jour_ou_nul : années absurdes';
    assert public.jour_ou_nul(y || '-13-01') is null and public.jour_ou_nul('0000-01-01') is null and public.jour_ou_nul('fin novembre') is null
      and public.jour_ou_nul('') is null and public.jour_ou_nul(null) is null, 'jour_ou_nul : texte libre';
  end;

  -- Fin suivie : une seule expression (heure limite d'offre ; fin d'enquête ; sinon publication + 45 ; sinon arrivée + 45).
  assert public.rail_fin_suivie('appel_offres', timestamptz '2030-03-01 23:30:00+00', null, null, now()) = date '2030-03-02',
    'fin suivie : jour de Zurich de l''heure limite';
  assert public.rail_fin_suivie('enquete', null, date '2030-03-01', date '2030-01-01', now()) = date '2030-03-01', 'fin suivie : fin d''enquête';
  assert public.rail_fin_suivie('enquete', null, null, date '2030-01-01', now()) = date '2030-02-15', 'fin suivie : publication + 45';
  assert public.rail_fin_suivie('enquete', null, null, null, timestamptz '2030-01-01 12:00:00+00') = date '2030-02-15',
    'fin suivie : arrivée + 45';

  -- Localité seule, jamais la rue (quelle que soit l'écriture de l'adresse).
  assert public.localite_adresse('1950 Sion Rue du Rhône 5') = 'Sion', 'localité : NPA, localité, rue';
  assert public.localite_adresse('Rue du Rhône 5, 1950 Sion') = 'Sion', 'localité : rue, NPA, localité';
  assert public.localite_adresse(E'Ch. des Pins 4\n1009 Pully') = 'Pully', 'localité : sur deux lignes';
  assert public.localite_adresse('Jean, 2525 Le Landeron') = 'Le Landeron', 'localité : en deux mots';
  assert public.localite_adresse('2000 Neuchâtel 2') = 'Neuchâtel', 'localité : sans le numéro de case';
  assert public.localite_adresse('1950 Rue du Rhône 5') is null and public.localite_adresse('Rue du Rhône 5') is null
    and public.localite_adresse(null) is null, 'localité : rien de sûr, rien';
end;
$$;

-- Le jour : celui de Zurich, lu par la base et renvoyé dans la page. Une liste inconnue ou une page trop longue sont refusées.
do $$
declare
  t date := (select today from t_ctx);
begin
  assert (public.chantiers_page(null, null, 0) ->> 'jour')::date = t, 'la page renvoie le jour de Zurich';
  begin
    perform public.chantiers_page(null, 'liste_inconnue');
    assert false, 'liste inconnue refusée';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.chantiers_page(null, null, 501);
    assert false, 'plus de 500 lignes refusé';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

-- =====================================================================================================================
-- 2. Cohérence : chaque nombre est le nombre de lignes de sa liste, et chaque liste suit sa règle

create or replace function pg_temp.verifier_coherence(p_sel uuid[])
returns void
language plpgsql
as $$
declare
  p_today date := (now() at time zone 'Europe/Zurich')::date;
  page jsonb := public.chantiers_page(p_sel);
  c jsonb := page -> 'chiffres';
  k text;
  n integer;
begin
  create temp table if not exists t_rail on commit drop as select * from public.chantiers_rail(p_sel) limit 0;
  truncate t_rail;
  insert into t_rail select * from public.chantiers_rail(p_sel);

  assert c = public.chantiers_chiffres(p_sel), 'chantiers_chiffres = chiffres de chantiers_page';

  -- Une ligne par chantier, une étape ou un état hors du rail, jamais les deux.
  assert (select count(*) = count(distinct cle) from t_rail), 'une ligne par chantier';
  assert not exists (select 1 from t_rail where (etape is null) = (hors_rail is null)), 'étape ou hors du rail, exactement un';
  assert not exists (select 1 from t_rail where (etape is not null) <> (rang between 1 and 5)), 'rang de l''étape';
  -- Les règles de chaque liste, vérifiées sur les colonnes (et non sur listes).
  assert not exists (select 1 from t_rail where (tri is not null) <> (etape = 'nouveau')), 'tri pour un Nouveau seulement';
  assert not exists (select 1 from t_rail where a_rendre and not (sorte = 'appel_offres' and etape in ('nouveau', 'garde'))
    and offer_deadline > now()), 'à rendre : appel d''offres Nouveau ou Gardé, délai à venir';
  assert not exists (select 1 from t_rail where tri = 'offre_urgente' and not a_rendre), 'une offre urgente est à rendre';
  assert not exists (select 1 from t_rail where hors_rail is not null
    and (a_rendre or a_relire or questions_a_envoyer or en_attente_infos)), 'hors du rail : rien à relire ni à rendre';
  assert not exists (select 1 from t_rail where hors_rail = 'en_bloc' and liasse_regle not in ('autre_metier', 'sans_contact')),
    'en bloc : un groupe connu';
  -- En bloc = exactement ce que decide_liasse peut viser : le même groupe dans triage_classee.
  assert not exists (select 1 from t_rail r where r.hors_rail = 'en_bloc'
    and not exists (select 1 from pg_temp.triage_classee c where c.project_id = r.project_id and c.liasse_regle = r.liasse_regle)),
    'en bloc : groupe de decide_liasse';
  -- Un fermé sans décision a toujours sa date.
  assert not exists (select 1 from t_rail where hors_rail = 'clos' and entre_le is null), 'fermé : daté';
  assert not exists (select 1 from t_rail where devis_a_envoyer and devis_a_completer and quote_id is null), 'devis : un devis';
  assert not exists (select 1 from t_rail where etape = 'garde' and offer_deadline <= now()
    and p_today - (offer_deadline at time zone 'Europe/Zurich')::date > public.rail_jours_delai_passe()), 'Gardé expiré : sorti du rail';
  -- Le choix d'entreprises : chaque ligne nomme au moins une entreprise choisie, et aucune autre.
  if p_sel is not null then
    assert not exists (select 1 from t_rail where cardinality(company_ids) = 0 or not company_ids <@ p_sel),
      format('entreprises de la ligne dans le choix %s', p_sel);
  end if;
  -- listes reprend exactement les colonnes.
  assert not exists (select 1 from t_rail where
    ('offres_a_rendre' = any (listes)) <> a_rendre
    or ('offres_a_decider' = any (listes)) <> coalesce(tri = 'offre_urgente', false)
    or ('a_trier' = any (listes)) <> coalesce(tri = 'un_par_un', false)
    or ('a_relire' = any (listes)) <> a_relire
    or ('questions_a_envoyer' = any (listes)) <> questions_a_envoyer
    or ('en_attente_infos' = any (listes)) <> en_attente_infos
    or ('devis_a_envoyer' = any (listes)) <> devis_a_envoyer
    or ('devis_a_completer' = any (listes)) <> devis_a_completer
    or ('relances' = any (listes)) <> relance_a_faire
    or not (coalesce(etape, hors_rail) = any (listes))), 'listes = colonnes';

  -- Chaque nombre = les lignes de sa liste.
  foreach k in array array['offres_a_rendre', 'offres_a_decider', 'a_trier', 'a_relire', 'questions_a_envoyer', 'en_attente_infos',
    'devis_a_envoyer', 'devis_a_completer', 'relances', 'en_bloc'] loop
    assert (c ->> k)::int = (select count(*) from t_rail where k = any (listes)), format('nombre %s', k);
  end loop;
  foreach k in array array['nouveau', 'garde', 'contacte', 'devis', 'signe'] loop
    assert (c -> 'etapes' ->> k)::int = (select count(*) from t_rail where etape = k), format('étape %s', k);
  end loop;
  foreach k in array array['perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve'] loop
    assert (c -> 'hors_rail' ->> k)::int = (select count(*) from t_rail where hors_rail = k), format('hors du rail %s', k);
  end loop;
  assert (select sum(v::int) from jsonb_each_text(c -> 'hors_rail') x(k, v)) = (select count(*) from t_rail where hors_rail is not null),
    'hors du rail : toutes les lignes';
  assert (c ->> 'en_bloc')::int = (c -> 'hors_rail' ->> 'en_bloc')::int, 'en bloc : un seul nombre';
  assert (c ->> 'groupes')::int = (select count(distinct liasse_regle) from t_rail where hors_rail = 'en_bloc'), 'groupes';
  assert (select coalesce(sum((g ->> 'n')::int), 0) from jsonb_array_elements(c -> 'groupes_detail') g) = (c ->> 'en_bloc')::int,
    'groupes : détail';
  assert (c ->> 'questions_prochain_delai')::date is not distinct from (select min(questions_on) from t_rail where questions_a_envoyer),
    'délai de questions le plus proche';
  -- Le Nouveau : offres urgentes + à trier, et rien d'autre.
  assert (c -> 'etapes' ->> 'nouveau')::int = (c ->> 'offres_a_decider')::int + (c ->> 'a_trier')::int, 'Nouveau = offres + à trier';

  -- La page : par défaut le rail, en entier s'il tient ; une liste se pagine sans rien perdre.
  assert (page ->> 'total')::int = (select count(*) from t_rail where etape is not null), 'page : total du rail';
  n := least((page ->> 'total')::int, 300);
  assert jsonb_array_length(page -> 'lignes') = n and (page ->> 'suite')::boolean = ((page ->> 'total')::int > 300), 'page : lignes et suite';
  assert not exists (select 1 from jsonb_array_elements(page -> 'lignes') l where l ->> 'etape' is null), 'page : seulement le rail';
  page := public.chantiers_page(p_sel, 'reserve', 2, 1);
  assert (page ->> 'total')::int = (c -> 'hors_rail' ->> 'reserve')::int, 'page réserve : total';
  assert jsonb_array_length(page -> 'lignes') = greatest(0, least(2, (page ->> 'total')::int - 1)), 'page réserve : 2 lignes après la 1re';
  assert (page ->> 'suite')::boolean = ((page ->> 'total')::int > 3), 'page réserve : suite';
end;
$$;

do $$
declare
  t date := (select today from t_ctx);
  x record;
  sel uuid[];
begin
  perform pg_temp.verifier_coherence(null);
  for x in select id from public.companies where is_active order by name loop
    perform pg_temp.verifier_coherence(array[x.id]);
  end loop;
  select array_agg(id order by name) into sel from (select id, name from public.companies where is_active order by name limit 2) s;
  if sel is not null then
    perform pg_temp.verifier_coherence(sel);
  end if;
  assert public.chantiers_chiffres(p_companies => null) = public.chantiers_chiffres(), 'notation nommée';

  -- Le rail reprend la file sans seuil (lot 13, nouveaux_par_entreprise) : chaque chantier de la file est Nouveau ou plus
  -- avancé ; chaque Nouveau vient d'elle ; plus de réserve, de groupe ni de lot d'une autre entreprise.
  assert not exists (
    select 1 from public.nouveaux_par_entreprise c
    where not exists (select 1 from public.chantiers_rail() r where r.project_id = c.project_id and r.rang >= 1)
  ), 'file dans le rail';
  assert not exists (
    select 1 from public.chantiers_rail() r
    where r.etape = 'nouveau'
      and not exists (select 1 from public.nouveaux_par_entreprise c where c.project_id = r.project_id)
  ), 'Nouveau : seulement la file';
  assert not exists (select 1 from public.chantiers_rail() r where r.hors_rail in ('en_bloc', 'hors_metier', 'reserve')),
    'plus de réserve, de groupe ni de lot d''une autre entreprise';
  assert not exists (select 1 from public.quotes q
    where not exists (select 1 from public.chantiers_rail() r
      where r.cle = case when q.project_id is not null then 'p:' || q.project_id else 'q:' || coalesce(q.group_id, q.id) end)),
    'chaque devis a son chantier';
end;
$$;

-- =====================================================================================================================
-- 3. Cas factices

insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000000e1', '[Essai] Entreprise E', null, '{9941}', '{VD}', true),
  -- F fait aussi le lot officiel 248 (S3 : un appel d'offres au seul lot 248 est de son métier, pas de celui de E).
  ('00000000-0000-4000-8000-0000000000f1', '[Essai] Entreprise F', 'Essai F', '{9941,248}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000000a7', '[Essai] Entreprise G', null, '{9941}', '{VD}', false);

-- 20261116220000 : une lettre ne part qu'avec la carte de l'entreprise complète pour son canal (signataire, fonction,
-- téléphone, e-mail ; adresse pour la poste) : les entreprises d'essai l'ont (champs vides seulement).
update public.companies set signatory_name = coalesce(signatory_name, '[Essai] Signataire'), signatory_role = coalesce(signatory_role, '[Essai] Fonction'),
  phone = coalesce(phone, '000 000 00 00'), email = coalesce(email, 'essai@example.invalid'), address = coalesce(address, '[Essai] Rue 1, 1000 Lausanne')
where created_at = now() and name like '[Essai]%';

-- Projets vaudois, pertinents (CFC 9941, confiance haute) pour E et F. jours : fin d'enquête ou délai d'offre (en jours depuis
-- aujourd'hui) ; age : arrivée (jours) ; qna : jour d'un tour de questions simap ; lots : lots CFC officiels.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end, offer_deadline, created_at, raw)
select x.id::uuid, 'vd_camac', '[Essai] ' || x.ref, x.kind, 'VD', x.commune, '[Essai] ' || x.ref, x.architecte,
  case when x.kind = 'enquete' then (select today from t_ctx) + x.jours end,
  case when x.kind = 'appel_offres' then ((now() at time zone 'Europe/Zurich') + make_interval(days => x.jours)) at time zone 'Europe/Zurich' end,
  ((now() at time zone 'Europe/Zurich') - make_interval(days => x.age)) at time zone 'Europe/Zurich',
  case when x.qna is not null or x.lots is not null then jsonb_build_object('detail', jsonb_strip_nulls(jsonb_build_object(
    'dates', case when x.qna is not null then jsonb_build_object('qnas',
      jsonb_build_array(jsonb_build_object('date', ((select today from t_ctx) + x.qna)::text))) end,
    'procurement', case when x.lots is not null then jsonb_build_object('bkpCodes', jsonb_build_array(jsonb_build_object('code', x.lots))) end))) end
from (values
  ('00000000-0000-4000-8000-000000000001', 'P1 nouveau', 'enquete', 'Cormondrèche', 'Bureau Essai SA', 3, 0, null::int, null::text),
  ('00000000-0000-4000-8000-000000000002', 'P2 offre urgente', 'appel_offres', 'Onex', null, 1, 0, 1, null),
  ('00000000-0000-4000-8000-000000000003', 'P3 gardé', 'enquete', 'Pully', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000004', 'P4 lettre prête', 'enquete', 'Renens', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000005', 'P5 lettre incomplète', 'enquete', 'Renens', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000006', 'P6 contacté relance', 'enquete', 'Morges', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000007', 'P7 message commun et devis', 'enquete', 'Nyon', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000009', 'P9 écarté', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000010', 'P10 plus tard', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000011', 'P11 mis de côté', 'enquete', 'Vevey', null, 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000012', 'P12 perdu', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000013', 'P13 clos', 'enquete', 'Vevey', 'Bureau Essai SA', -3, 20, null, null),
  ('00000000-0000-4000-8000-000000000014', 'P14 délai encore loin', 'enquete', 'Vevey', 'Bureau Essai SA', 20, 10, null, null),
  ('00000000-0000-4000-8000-000000000015', 'P15 en bloc', 'enquete', 'Vevey', null, 3, 0, null, null),
  ('00000000-0000-4000-8000-000000000016', 'P16 gardé, délai passé', 'appel_offres', 'Vevey', null, -2, 30, null, null),
  ('00000000-0000-4000-8000-000000000017', 'P17 relance à valider', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000018', 'P18 message prêt, enquête finie', 'enquete', 'Vevey', 'Bureau Essai SA', -2, 20, null, null),
  ('00000000-0000-4000-8000-000000000019', 'P19 message parti puis perdu', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000020', 'P20 reporté, message écarté', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000021', 'P21 gardé, date de dossier impossible', 'appel_offres', 'Vevey', null, 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000022', 'P22 questions à envoyer', 'appel_offres', 'Vevey', null, 12, 0, 4, null),
  ('00000000-0000-4000-8000-000000000023', 'P23 questions, délai passé', 'appel_offres', 'Vevey', null, 12, 0, -2, null),
  ('00000000-0000-4000-8000-000000000024', 'P24 gardé, délai passé depuis 10 jours', 'appel_offres', 'Vevey', null, -10, 30, null, null),
  ('00000000-0000-4000-8000-000000000025', 'P25 lot d''un autre métier, demain', 'appel_offres', 'Vevey', null, 1, 0, null, '211'),
  ('00000000-0000-4000-8000-000000000026', 'P26 fermé ce matin', 'appel_offres', 'Vevey', null, 0, 20, null, null),
  ('00000000-0000-4000-8000-000000000027', 'P27 deux lettres', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000028', 'P28 entreprise inactive', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000029', 'P29 inactive : message et décision', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000030', 'P30 F seule, puis message commun, tout perdu', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000031', 'P31 signataire seule, puis message commun, tout perdu', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000032', 'P32 gardé sans fin, publié il y a 60 jours', 'enquete', 'Vevey', 'Bureau Essai SA', 0, 60, null, null),
  ('00000000-0000-4000-8000-000000000033', 'P33 gardé sans fin, publié il y a 50 jours', 'enquete', 'Vevey', 'Bureau Essai SA', 0, 50, null, null),
  ('00000000-0000-4000-8000-000000000034', 'P34 sans fin, publié il y a 48 jours', 'enquete', 'Vevey', 'Bureau Essai SA', 0, 48, null, null),
  ('00000000-0000-4000-8000-000000000035', 'P35 lot 248, demain', 'appel_offres', 'Vevey', null, 1, 0, null, '248'),
  ('00000000-0000-4000-8000-000000000036', 'P36 contactée par une inactive et une active', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, null, null),
  ('00000000-0000-4000-8000-000000000037', 'P37 gardé sans fin, lettre ouverte, publié il y a 60 jours', 'enquete', 'Genève', 'Bureau Essai SA', 0, 60, null, null),
  ('00000000-0000-4000-8000-000000000038', 'P38 sans fin ni publication, arrivé il y a 48 jours', 'enquete', 'Vevey', 'Bureau Essai SA', 0, 48, null, null)
) as x(id, ref, kind, commune, architecte, jours, age, qna, lots);

-- P32 à P34 : enquêtes sans fin connue, publiées il y a 60, 50 et 48 jours (fin suivie : publication + 45 jours).
-- Les jours sont comptés à Zurich, à midi : l'essai passe à toute heure (« maintenant moins 48 jours » peut tomber le
-- lendemain à Zurich vers minuit).
update public.projects
set inquiry_end = null,
  published_on = (select today from t_ctx) - case id when '00000000-0000-4000-8000-000000000033' then 50
    when '00000000-0000-4000-8000-000000000034' then 48 else 60 end,
  created_at = ((select today from t_ctx) - case id when '00000000-0000-4000-8000-000000000033' then 50
    when '00000000-0000-4000-8000-000000000034' then 48 else 60 end)::timestamp at time zone 'Europe/Zurich' + interval '12 hours'
where id in ('00000000-0000-4000-8000-000000000032', '00000000-0000-4000-8000-000000000033', '00000000-0000-4000-8000-000000000034',
  '00000000-0000-4000-8000-000000000037');
-- P38 : ni fin d'enquête ni publication (fin suivie : arrivée + 45 jours, il y a 3 jours).
update public.projects set inquiry_end = null, published_on = null,
  created_at = ((select today from t_ctx) - 48)::timestamp at time zone 'Europe/Zurich' + interval '12 hours'
where id = '00000000-0000-4000-8000-000000000038';

-- P26 : délai passé ce matin (entre minuit à Zurich et maintenant).
update public.projects
set offer_deadline = (select today from t_ctx)::timestamp at time zone 'Europe/Zurich'
  + (now() - ((select today from t_ctx)::timestamp at time zone 'Europe/Zurich')) / 2
where id = '00000000-0000-4000-8000-000000000026';

insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai] résumé ' || p.source_ref, 'petit', '[{"cfc": "9941", "confidence": "haute", "reason": "[Essai]"}]'::jsonb, '[Essai]'
from public.projects p where p.source_ref like '[Essai] %' and p.id::text like '00000000-0000-4000-8000-0000000000%';

-- P21 : fiche de dossier écrite par l'IA, une date impossible et une date juste.
insert into public.tender_dossiers (project_id, status, extraction) values
  ('00000000-0000-4000-8000-000000000021', 'done', jsonb_build_object('key_dates', jsonb_build_array(
    jsonb_build_object('label', 'Délai pour les questions', 'date', extract(year from now() at time zone 'Europe/Zurich')::int || '-02-30'),
    jsonb_build_object('label', 'Questions écrites', 'date', ((select today from t_ctx) + 3)::text),
    jsonb_build_object('label', 'Visite', 'date', 'fin novembre'))));

-- Décisions du Tri.
insert into public.project_triage (project_id, decision, company_ids, reason, snooze_until, decided_at) values
  ('00000000-0000-4000-8000-000000000003', 'garder', '{00000000-0000-4000-8000-0000000000e1}', null, null, now()),
  ('00000000-0000-4000-8000-000000000009', 'ecarter', '{}', 'autre', null, now()),
  ('00000000-0000-4000-8000-000000000010', 'plus_tard', '{}', null, (select today from t_ctx) + 5, now()),
  ('00000000-0000-4000-8000-000000000016', 'garder', '{00000000-0000-4000-8000-0000000000f1}', null, null, now()),
  ('00000000-0000-4000-8000-000000000020', 'plus_tard', '{}', null, (select today from t_ctx) + 30, now()),
  ('00000000-0000-4000-8000-000000000021', 'garder', '{00000000-0000-4000-8000-0000000000e1}', null, null, now()),
  ('00000000-0000-4000-8000-000000000024', 'garder', '{00000000-0000-4000-8000-0000000000f1}', null, null, now()),
  ('00000000-0000-4000-8000-000000000029', 'garder', '{00000000-0000-4000-8000-0000000000a7}', null, null, now()),
  ('00000000-0000-4000-8000-000000000032', 'garder', '{00000000-0000-4000-8000-0000000000e1}', null, null, now()),
  ('00000000-0000-4000-8000-000000000033', 'garder', '{00000000-0000-4000-8000-0000000000e1}', null, null, now()),
  ('00000000-0000-4000-8000-000000000037', 'garder', '{00000000-0000-4000-8000-0000000000e1}', null, null, now());
insert into public.triage_visas (id, regle, n) values ('00000000-0000-4000-8000-0000000000a1', 'sans_contact', 1);
insert into public.project_triage (project_id, decision, company_ids, snooze_until, liasse, liasse_regle) values
  ('00000000-0000-4000-8000-000000000011', 'plus_tard', '{}', (select today from t_ctx) + 60, '00000000-0000-4000-8000-0000000000a1', 'sans_contact');

-- Lot 13 : « Gardé » seulement par décision. Les entreprises qui ont une lettre ouverte sur P4, P5, P22, P23 et P27 ont
-- gardé le chantier (leur ligne à elles) ; un brouillon préparé d'office sans décision est essayé dans tout_montrer.sql.
insert into public.project_company_triage (project_id, company_id, decision, geste, origine, decided_by)
select x.p::uuid, x.c::uuid, 'garder', gen_random_uuid(), 'entreprise', null
from (values
  ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-0000000000f1'),
  ('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-0000000000e1'),
  ('00000000-0000-4000-8000-000000000022', '00000000-0000-4000-8000-0000000000e1'),
  ('00000000-0000-4000-8000-000000000023', '00000000-0000-4000-8000-0000000000e1'),
  ('00000000-0000-4000-8000-000000000027', '00000000-0000-4000-8000-0000000000e1'),
  ('00000000-0000-4000-8000-000000000027', '00000000-0000-4000-8000-0000000000f1')
) as x(p, c);

-- Brouillons ouverts.
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, recipient_email, created_at) values
  -- P4 : lettre prête (F).
  ('00000000-0000-4000-8000-0000000000d4', '00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-0000000000f1',
   'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Madame, Monsieur, texte complet."}', 'essai@example.invalid', now()),
  -- P5 : lettre incomplète sans destinataire (E).
  ('00000000-0000-4000-8000-0000000000d5', '00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-0000000000e1',
   'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Joignable au [à compléter : téléphone]."}', null, now()),
  -- P22 et P23 : offres de E dont les questions sont complètes (la lettre ne l'est pas).
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-000000000022', '00000000-0000-4000-8000-0000000000e1',
   'offre', 'brouillon', '{"questions": ["[Essai] Question claire ?"], "cover_letter": "[Essai] Lettre [à compléter]"}', 'essai@example.invalid', now()),
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-000000000023', '00000000-0000-4000-8000-0000000000e1',
   'offre', 'brouillon', '{"questions": ["[Essai] Question claire ?"], "cover_letter": "[Essai] Lettre [à compléter]"}', 'essai@example.invalid', now()),
  -- P27 : E (plus ancienne, un trou, destinataire connu) et F (sans destinataire, trois trous).
  ('00000000-0000-4000-8000-0000000000e7', '00000000-0000-4000-8000-000000000027', '00000000-0000-4000-8000-0000000000e1',
   'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] [à compléter]"}', 'essai@example.invalid', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000000f7', '00000000-0000-4000-8000-000000000027', '00000000-0000-4000-8000-0000000000f1',
   'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] [à compléter]", "email_body": "[Essai] [à compléter] [à compléter]"}', null, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich'),
  -- P37 : lettre de E (un trou) sur une enquête sans vraie fin.
  ('00000000-0000-4000-8000-0000000000e8', '00000000-0000-4000-8000-000000000037', '00000000-0000-4000-8000-0000000000e1',
   'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] [à compléter]"}', 'essai@example.invalid', now()),
  -- P28 : lettre complète de G, entreprise inactive.
  ('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-000000000028', '00000000-0000-4000-8000-0000000000a7',
   'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte complet."}', 'essai@example.invalid', now());

-- Envois : contacté avec relance passée (E), perdu (E), contacté avec relance préparée à valider (E).
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, sent_at, sent_via, outcome, next_action_on) values
  ('00000000-0000-4000-8000-0000000000d6', '00000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-0000000000e1',
   'prise_de_contact', 'envoye', '{}', ((now() at time zone 'Europe/Zurich') - interval '10 days') at time zone 'Europe/Zurich', 'courrier', 'en_attente', (select today from t_ctx) - 1),
  ('00000000-0000-4000-8000-0000000000dc', '00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-0000000000e1',
   'prise_de_contact', 'envoye', '{}', ((now() at time zone 'Europe/Zurich') - interval '20 days') at time zone 'Europe/Zurich', null, 'perdu', null),
  ('00000000-0000-4000-8000-0000000000dd', '00000000-0000-4000-8000-000000000017', '00000000-0000-4000-8000-0000000000e1',
   'prise_de_contact', 'envoye', '{}', ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', 'app', 'en_attente', (select today from t_ctx) + 9);
insert into public.follow_ups (draft_id, reason, status, subject, body) values
  ('00000000-0000-4000-8000-0000000000dd', 'sans_reponse', 'a_valider', '[Essai] Relance', '[Essai] Texte');

-- Messages communs.
insert into public.project_contacts (id, project_id, lead_company_id, company_ids, channel, recipient_name, recipient_email, recipient_phone,
  status, sent_at, sent_via, content) values
  -- P7 : parti (E signe, F membre).
  ('00000000-0000-4000-8000-0000000000c7', '00000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-0000000000e1',
   '{00000000-0000-4000-8000-0000000000e1,00000000-0000-4000-8000-0000000000f1}', 'email', '[Essai] Bureau', 'essai@example.invalid', null,
   'envoye', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich', 'app', '{}'),
  -- P18 : prêt (F), enquête finie : il peut encore partir.
  ('00000000-0000-4000-8000-0000000000c8', '00000000-0000-4000-8000-000000000018', '00000000-0000-4000-8000-0000000000f1',
   '{00000000-0000-4000-8000-0000000000f1}', 'email', '[Essai] Bureau Dix-huit', 'essai18@example.invalid', null,
   'pret', null, null, '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte complet."}'),
  -- P19 : appel noté « pas intéressé » : parti, puis la ligne d'envoi est perdue.
  ('00000000-0000-4000-8000-0000000000c9', '00000000-0000-4000-8000-000000000019', '00000000-0000-4000-8000-0000000000e1',
   '{00000000-0000-4000-8000-0000000000e1}', 'telephone', '[Essai] Bureau', null, '000 000 00 00', 'envoye', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', 'telephone', '{}'),
  -- P29 : message commun prêt et complet de G (inactive), chantier gardé pour G seule.
  ('00000000-0000-4000-8000-0000000000cb', '00000000-0000-4000-8000-000000000029', '00000000-0000-4000-8000-0000000000a7',
   '{00000000-0000-4000-8000-0000000000a7}', 'email', '[Essai] Bureau', 'essai@example.invalid', null, 'pret', null, null,
   '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte complet."}'),
  -- P30 et P31 : messages communs E + F partis (appels).
  ('00000000-0000-4000-8000-0000000000cc', '00000000-0000-4000-8000-000000000030', '00000000-0000-4000-8000-0000000000e1',
   '{00000000-0000-4000-8000-0000000000e1,00000000-0000-4000-8000-0000000000f1}', 'telephone', '[Essai] Bureau', null, '000 000 00 00',
   'envoye', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', 'telephone', '{}'),
  ('00000000-0000-4000-8000-0000000000cd', '00000000-0000-4000-8000-000000000031', '00000000-0000-4000-8000-0000000000e1',
   '{00000000-0000-4000-8000-0000000000e1,00000000-0000-4000-8000-0000000000f1}', 'telephone', '[Essai] Bureau', null, '000 000 00 00',
   'envoye', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', 'telephone', '{}'),
  -- P20 : reporter le chantier a écarté son message.
  ('00000000-0000-4000-8000-0000000000ca', '00000000-0000-4000-8000-000000000020', '00000000-0000-4000-8000-0000000000e1',
   '{00000000-0000-4000-8000-0000000000e1}', 'email', '[Essai] Bureau', 'essai@example.invalid', null, 'ignore', null, null, '{}');
insert into public.offer_drafts (project_id, company_id, kind, status, content, sent_at, outcome, next_action_on, contact_id, group_member) values
  ('00000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-0000000000e1', 'prise_de_contact', 'envoye', '{}',
   ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich', 'en_attente', (select today from t_ctx) + 5, '00000000-0000-4000-8000-0000000000c7', false),
  ('00000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-0000000000f1', 'prise_de_contact', 'envoye', '{}',
   ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich', 'en_attente', null, '00000000-0000-4000-8000-0000000000c7', true),
  ('00000000-0000-4000-8000-000000000019', '00000000-0000-4000-8000-0000000000e1', 'prise_de_contact', 'envoye', '{}',
   ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', 'perdu', null, '00000000-0000-4000-8000-0000000000c9', false),
  -- P30 : F avait contacté seule avant (sa ligne n'est pas rattachée au message, que l'envoi n'écrase pas) ; E, signataire,
  -- a sa ligne du message. Tout est noté perdu.
  ('00000000-0000-4000-8000-000000000030', '00000000-0000-4000-8000-0000000000f1', 'prise_de_contact', 'envoye', '{}',
   ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', 'perdu', null, null, false),
  ('00000000-0000-4000-8000-000000000030', '00000000-0000-4000-8000-0000000000e1', 'prise_de_contact', 'envoye', '{}',
   ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', 'perdu', null, '00000000-0000-4000-8000-0000000000cc', false),
  -- P36 : G (inactive) a envoyé il y a 10 jours, relance passée ; E il y a 2 jours, sans date de relance.
  ('00000000-0000-4000-8000-000000000036', '00000000-0000-4000-8000-0000000000a7', 'prise_de_contact', 'envoye', '{}',
   ((now() at time zone 'Europe/Zurich') - interval '10 days') at time zone 'Europe/Zurich', 'en_attente', (select today from t_ctx) - 1, null, false),
  ('00000000-0000-4000-8000-000000000036', '00000000-0000-4000-8000-0000000000e1', 'prise_de_contact', 'envoye', '{}',
   ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich', 'en_attente', null, null, false),
  -- P31 : la signataire E avait contacté seule avant ; F a sa ligne de membre. Tout est noté perdu.
  ('00000000-0000-4000-8000-000000000031', '00000000-0000-4000-8000-0000000000e1', 'prise_de_contact', 'envoye', '{}',
   ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', 'perdu', null, null, false),
  ('00000000-0000-4000-8000-000000000031', '00000000-0000-4000-8000-0000000000f1', 'prise_de_contact', 'envoye', '{}',
   ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', 'perdu', null, '00000000-0000-4000-8000-0000000000cd', true);

-- Devis.
insert into public.quotes (id, company_id, project_id, group_id, title, client_name, client_email, client_address, description, status, positions,
  sent_at, sent_channel, outcome) values
  -- P7 : F, pas envoyé, un prix manquant (l'option, chiffrée, ne compte pas).
  ('00000000-0000-4000-8000-0000000000b7', '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-000000000007', null,
   '[Essai] Devis P7', '[Essai] Client Sept', null, null, '[Essai]', 'done',
   '[{"designation": "[Essai] a", "quantity": 1, "unit_price": null}, {"designation": "[Essai] b", "quantity": 1, "unit_price": 10}, {"designation": "[Essai] option", "quantity": 1, "unit_price": 5, "option": true}]',
   null, null, null),
  -- Sans projet, signé (E) ; l'adresse du client n'est jamais rendue par la recherche, seulement sa localité.
  ('00000000-0000-4000-8000-0000000000b8', '00000000-0000-4000-8000-0000000000e1', null, null,
   '[Essai] Devis signé', '[Essai] Cliente Huit', null, '[Essai] Chemin Secret 7, 2000 Essaiville', '[Essai]', 'done', '[]',
   ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich', 'main_propre', 'gagne'),
  -- Deux devis sans projet établis ensemble (E et F), même client : un seul chantier, prêts à envoyer.
  ('00000000-0000-4000-8000-0000000000b9', '00000000-0000-4000-8000-0000000000e1', null, '00000000-0000-4000-8000-0000000000a9',
   '[Essai] Devis groupé E', '[Essai] Client Neuf', 'neuf@example.invalid', null, '[Essai]', 'done', '[{"designation": "[Essai]", "quantity": 1, "unit_price": 3}]', null, null, null),
  ('00000000-0000-4000-8000-0000000000ba', '00000000-0000-4000-8000-0000000000f1', null, '00000000-0000-4000-8000-0000000000a9',
   '[Essai] Devis groupé F', '[Essai] Client Neuf', 'neuf@example.invalid', null, '[Essai]', 'done', '[{"designation": "[Essai]", "quantity": 1, "unit_price": 4}]', null, null, null),
  -- Un homonyme (autre e-mail) : un autre client.
  ('00000000-0000-4000-8000-0000000000bb', '00000000-0000-4000-8000-0000000000f1', null, null,
   '[Essai] Devis homonyme', '[Essai] Client Neuf', 'autre@example.invalid', null, '[Essai]', 'done', '[{"designation": "[Essai]", "quantity": 1, "unit_price": 4}]', null, null, null),
  -- Adresse écrite « NPA localité rue numéro », sans virgule : seule la localité sort et se cherche.
  ('00000000-0000-4000-8000-0000000000bd', '00000000-0000-4000-8000-0000000000f1', null, null,
   '[Essai] Devis Dix', '[Essai] Client Dix', null, '1950 Essaibourg Rue Cachée 5', '[Essai]', 'done', '[{"designation": "[Essai]", "quantity": 1, "unit_price": 4}]', null, null, null),
  -- P28 : G (inactive), prêt à envoyer.
  ('00000000-0000-4000-8000-0000000000bc', '00000000-0000-4000-8000-0000000000a7', '00000000-0000-4000-8000-000000000028', null,
   '[Essai] Devis G', '[Essai] Client G', null, null, '[Essai]', 'done', '[{"designation": "[Essai]", "quantity": 1, "unit_price": 4}]', null, null, null);

do $$
declare
  t date := (select today from t_ctx);
  e constant uuid := '00000000-0000-4000-8000-0000000000e1';
  f constant uuid := '00000000-0000-4000-8000-0000000000f1';
  r record;
  c jsonb;
begin
  create temp table t_essai on commit drop as
  -- Les seules lignes de l'essai (identifiants fixes), pas celles que d'autres essais posent au même moment.
  select 'toutes'::text as portee, * from public.chantiers_rail() x where x.cle ~ '^[pq]:00000000-0000-4000-8000-0000000000'
  union all select 'E', * from public.chantiers_rail(array[e]) x where x.cle ~ '^[pq]:00000000-0000-4000-8000-0000000000'
  union all select 'F', * from public.chantiers_rail(array[f]) x where x.cle ~ '^[pq]:00000000-0000-4000-8000-0000000000';

  -- Nouveau : un par un, offre urgente.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P1 nouveau';
  assert r.etape = 'nouveau' and r.tri = 'un_par_un' and r.sous_etat = 'propose' and r.company_ids @> array[e, f]
    and r.echeance_type = 'fin_enquete' and r.echeance_on = t + 3 and r.listes @> array['a_trier', 'nouveau'], format('P1 : %s', row_to_json(r));
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P2 offre urgente';
  assert r.etape = 'nouveau' and r.tri = 'offre_urgente' and r.a_rendre and r.sorte = 'appel_offres'
    and r.questions_on = t + 1 and r.echeance_type = 'questions', format('P2 : %s', row_to_json(r));
  -- Lot 13 : plus de groupe du Tri. Sans personne à joindre : Nouveau ; lot d'un autre métier demain : Nouveau, à rendre.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P15 en bloc';
  assert r.etape = 'nouveau' and r.hors_rail is null and r.liasse_regle is null and r.tri = 'un_par_un', format('P15 : %s', row_to_json(r));
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P25 lot d''un autre métier, demain';
  assert r.etape = 'nouveau' and r.liasse_regle is null and r.tri = 'offre_urgente' and r.a_rendre and r.echeance_type = 'offre'
    and r.echeance_on = t + 1, format('P25 : %s', row_to_json(r));

  -- Gardé sans lettre : pour E seulement (entreprises cochées).
  select * into r from t_essai where portee = 'E' and titre = '[Essai] P3 gardé';
  assert r.etape = 'garde' and r.blocage = 'lettre_a_preparer' and r.company_ids = array[e] and not r.a_relire
    and not r.en_attente_infos, format('P3 : %s', row_to_json(r));
  -- Lot 13 (relecture, point 3) : l'ancien « garder » pour E seule ne cache pas le chantier à F, qui l'a à trier.
  assert (select etape from t_essai where portee = 'F' and titre = '[Essai] P3 gardé') = 'nouveau', 'P3 : à trier pour F';
  -- Gardé, délai passé depuis 2 jours : encore Gardé (« délai passé »), pas à rendre ; depuis 10 jours : hors du rail.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P16 gardé, délai passé';
  assert r.etape = 'garde' and r.blocage = 'delai_passe' and not r.a_rendre, format('P16 : %s', row_to_json(r));
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P24 gardé, délai passé depuis 10 jours';
  assert r.etape is null and r.hors_rail = 'delai_passe' and r.blocage is null and r.listes = array['delai_passe'],
    format('P24 : %s', row_to_json(r));
  -- Date impossible dans la fiche du dossier : ignorée, la date juste donne le délai de questions.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P21 gardé, date de dossier impossible';
  assert r.etape = 'garde' and r.questions_on = t + 3 and r.echeance_type = 'questions', format('P21 : %s', row_to_json(r));

  -- Lettre prête (F) : Gardé et à relire ; pour E, le chantier est encore Nouveau.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P4 lettre prête';
  assert r.etape = 'garde' and r.a_relire and not r.en_attente_infos and r.sous_etat = 'pret' and r.blocage is null
    and r.company_ids = array[f] and not ('a_trier' = any (r.listes)), format('P4 : %s', row_to_json(r));
  select * into r from t_essai where portee = 'E' and titre = '[Essai] P4 lettre prête';
  assert r.etape = 'nouveau' and not r.a_relire, format('P4 pour E : %s', row_to_json(r));
  -- Message commun prêt, enquête finie : Gardé, à relire, sans « délai passé ».
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P18 message prêt, enquête finie';
  assert r.etape = 'garde' and r.a_relire and r.blocage is null and r.sous_etat = 'pret', format('P18 : %s', row_to_json(r));

  -- Lettre incomplète (E) : en attente d'un destinataire, pas prête.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P5 lettre incomplète';
  assert r.etape = 'garde' and r.en_attente_infos and not r.a_relire and r.blocage = 'sans_destinataire' and r.trous = 1,
    format('P5 : %s', row_to_json(r));

  -- Questions complètes, délai de questions à venir : à envoyer, avec la date ; délai passé : non.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P22 questions à envoyer';
  assert r.etape = 'garde' and r.questions_a_envoyer and not r.a_relire and r.questions_on = t + 4
    and r.sous_etat = 'questions_pretes', format('P22 : %s', row_to_json(r));
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P23 questions, délai passé';
  assert r.etape = 'garde' and not r.questions_a_envoyer and r.questions_on is null, format('P23 : %s', row_to_json(r));

  -- Deux lettres (E puis F) : la ligne décrit celle de E (la première), sans additionner les trous de F.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P27 deux lettres';
  assert r.etape = 'garde' and r.trous = 1 and r.blocage = 'infos_manquantes' and r.company_ids @> array[e, f]
    and cardinality(r.company_ids) = 2 and r.en_attente_infos, format('P27 : %s', row_to_json(r));
  select * into r from t_essai where portee = 'F' and titre = '[Essai] P27 deux lettres';
  assert r.trous = 3 and r.blocage = 'sans_destinataire', format('P27 pour F : %s', row_to_json(r));

  -- Contacté, relance passée ; posté (moyen d'envoi lu sur le brouillon).
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P6 contacté relance';
  assert r.etape = 'contacte' and r.relance_a_faire and r.relance_on = t - 1 and r.blocage = 'relance_due'
    and r.sent_via = 'courrier' and r.echeance_type = 'relance', format('P6 : %s', row_to_json(r));
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P17 relance à valider';
  assert r.etape = 'contacte' and r.relance_a_faire and r.relance_on = t + 9, format('P17 : %s', row_to_json(r));

  -- P7 : Contacté pour E (relance du message commun), Devis à compléter pour F et pour toutes (sans la relance de E).
  select * into r from t_essai where portee = 'E' and titre = '[Essai] P7 message commun et devis';
  assert r.etape = 'contacte' and not r.relance_a_faire and r.relance_on = t + 5 and r.sent_via = 'app'
    and not r.devis_a_envoyer and not r.devis_a_completer, format('P7 pour E : %s', row_to_json(r));
  select * into r from t_essai where portee = 'F' and titre = '[Essai] P7 message commun et devis';
  assert r.etape = 'devis' and r.devis_a_completer and not r.devis_a_envoyer and r.prix_manquants = 1 and r.blocage = 'prix_manquant'
    and r.sous_etat = 'a_completer' and r.quote_id = '00000000-0000-4000-8000-0000000000b7' and r.client = '[Essai] Client Sept'
    and r.relance_on is null, format('P7 pour F : %s', row_to_json(r));
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P7 message commun et devis';
  assert r.etape = 'devis' and r.company_ids = array[f] and r.relance_on is null, format('P7 pour toutes : %s', row_to_json(r));

  -- Message commun parti puis perdu (appel « pas intéressé ») : perdu pour E, plus Contacté ; avec toutes, encore Nouveau
  -- (lot 13 : les autres entreprises n'en ont rien décidé).
  select * into r from t_essai where portee = 'E' and titre = '[Essai] P19 message parti puis perdu';
  assert r.etape is null and r.hors_rail = 'perdu', format('P19 : %s', row_to_json(r));
  assert (select etape from t_essai where portee = 'toutes' and titre = '[Essai] P19 message parti puis perdu') = 'nouveau', 'P19 : Nouveau pour les autres';
  -- Reporté avec son message écarté : plus tard, pas écarté.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P20 reporté, message écarté';
  assert r.hors_rail = 'plus_tard', format('P20 : %s', row_to_json(r));
  -- Délai d'offre passé ce matin : fermé sans décision, pas perdu de vue.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P26 fermé ce matin';
  assert r.hors_rail = 'clos', format('P26 : %s', row_to_json(r));

  -- S1 : une entreprise qui avait contacté seule avant le message commun : tout perdu, plus Contacté (ni pour toutes, ni
  -- pour E, ni pour F). Même chose quand c'est la signataire qui avait contacté seule.
  -- Lot 13 : avec toutes les entreprises, le chantier reste Nouveau pour celles qui n'ont rien décidé.
  assert (select count(*) filter (where hors_rail = 'perdu') = 2 and count(*) = 2 from t_essai where portee in ('E', 'F') and titre like '[Essai] P30 %'), 'P30 : perdu pour E et F';
  assert (select count(*) filter (where hors_rail = 'perdu') = 2 and count(*) = 2 from t_essai where portee in ('E', 'F') and titre like '[Essai] P31 %'), 'P31 : perdu pour E et F';
  assert (select bool_and(etape = 'nouveau') from t_essai where portee = 'toutes' and (titre like '[Essai] P30 %' or titre like '[Essai] P31 %')),
    'P30 et P31 : Nouveau pour les autres';
  -- S2 : gardé, enquête sans fin connue publiée il y a 60 jours (fin suivie il y a 15 jours) : hors du rail ; il y a 50
  -- jours (fin suivie il y a 5 jours) : encore Gardé, « délai passé », sans fausse fin d'enquête affichée ; non gardé,
  -- il y a 48 jours (fin suivie il y a 3 jours) : fermé sans décision.
  select * into r from t_essai where portee = 'toutes' and titre like '[Essai] P32 %';
  assert r.hors_rail = 'delai_passe' and r.etape is null, format('P32 : %s', row_to_json(r));
  select * into r from t_essai where portee = 'toutes' and titre like '[Essai] P33 %';
  assert r.etape = 'garde' and r.blocage = 'delai_passe' and r.echeance_type is null and r.inquiry_end is null, format('P33 : %s', row_to_json(r));
  select * into r from t_essai where portee = 'toutes' and titre like '[Essai] P34 %';
  assert r.hors_rail = 'clos', format('P34 : %s', row_to_json(r));
  -- S3 : appel d'offres au seul lot 248, demain : à rendre pour F (son métier) et pour toutes ; pour E, dans son groupe
  -- « lot d'un autre métier », pas à rendre, le délai sur la ligne.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P35 lot 248, demain';
  assert r.etape = 'nouveau' and r.tri = 'offre_urgente' and r.a_rendre and r.company_ids @> array[e, f], format('P35 : %s', row_to_json(r));
  select * into r from t_essai where portee = 'F' and titre = '[Essai] P35 lot 248, demain';
  assert r.a_rendre and r.tri = 'offre_urgente', format('P35 pour F : %s', row_to_json(r));
  -- Pour E (lot 13) : Nouveau aussi, à rendre ; sa note le dit, le patron décide.
  select * into r from t_essai where portee = 'E' and titre = '[Essai] P35 lot 248, demain';
  assert r.etape = 'nouveau' and r.liasse_regle is null and r.a_rendre and r.tri = 'offre_urgente' and r.echeance_type = 'offre'
    and r.echeance_on = t + 1 and r.sous_etat = 'propose', format('P35 pour E : %s', row_to_json(r));
  assert (select count(*) from pg_temp.triage_classee c where c.project_id = '00000000-0000-4000-8000-000000000035' and c.liasse_regle is null) = 1,
    'P35 : pas dans un groupe du Tri';
  -- Point 2 : enquête sans vraie fin, gardée, avec une lettre ouverte : reste Gardé (la lettre peut partir), sans « délai
  -- passé », toujours en attente d'informations.
  select * into r from t_essai where portee = 'toutes' and titre like '[Essai] P37 %';
  assert r.etape = 'garde' and r.blocage = 'infos_manquantes' and r.en_attente_infos, format('P37 : %s', row_to_json(r));
  -- Point 3 : un fermé sans fin connue est daté de sa fin suivie (publication + 45 jours).
  select * into r from t_essai where portee = 'toutes' and titre like '[Essai] P34 %';
  assert r.entre_le = (t - 3)::timestamp at time zone 'Europe/Zurich', format('P34 daté : %s', row_to_json(r));
  -- Point 5 : ni fin ni publication : fermé sur l'arrivée + 45 jours, daté.
  select * into r from t_essai where portee = 'toutes' and titre like '[Essai] P38 %';
  assert r.hors_rail = 'clos' and r.entre_le = (t - 3)::timestamp at time zone 'Europe/Zurich', format('P38 : %s', row_to_json(r));
  -- m3 : questions complètes mais délai de questions passé : « à compléter », pas « questions prêtes ».
  assert (select sous_etat from t_essai where portee = 'toutes' and titre = '[Essai] P23 questions, délai passé') = 'a_completer',
    'P23 : à compléter';

  -- Entreprise inactive : rien à faire (ni lettre à relire, ni devis à envoyer, ni blocage).
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P28 entreprise inactive';
  assert r.etape = 'devis' and not r.a_relire and not r.devis_a_envoyer and not r.devis_a_completer and r.blocage is null,
    format('P28 : %s', row_to_json(r));
  -- Son message commun prêt et sa décision « garder » ne font ni Gardé ni lettre à relire ; lot 13 : le « garder » de G
  -- (inactive) ne vaut pas pour E et F, qui ont le chantier à trier.
  assert (select bool_and(etape = 'nouveau') and count(*) = 3 from t_essai where titre like '[Essai] P29 %'), 'P29 : Nouveau pour E et F seulement';
  -- m2 : G (inactive, envoi plus ancien, relance passée) et E (envoi plus récent, sans date de relance) sont contactées :
  -- la ligne décrit E (blocage « pas de date de relance »), pas G, et la relance de G n'est pas une chose à faire.
  select * into r from t_essai where portee = 'toutes' and titre like '[Essai] P36 %';
  assert r.etape = 'contacte' and r.blocage = 'relance_a_dater' and r.relance_on is null and not r.relance_a_faire,
    format('P36 : %s', row_to_json(r));

  -- Devis sans projet, signé : son propre chantier.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] Devis signé';
  assert r.etape = 'signe' and r.sorte = 'devis_plans' and r.cle = 'q:00000000-0000-4000-8000-0000000000b8'
    and r.project_id is null and not r.devis_a_envoyer, format('devis signé : %s', row_to_json(r));
  -- Deux devis établis ensemble : un seul chantier (le groupe), deux entreprises, prêts à envoyer.
  assert (select count(*) from t_essai where portee = 'toutes' and cle = 'q:00000000-0000-4000-8000-0000000000a9') = 1, 'groupe : une ligne';
  select * into r from t_essai where portee = 'toutes' and cle = 'q:00000000-0000-4000-8000-0000000000a9';
  assert r.etape = 'devis' and r.devis_a_envoyer and not r.devis_a_completer and r.company_ids @> array[e, f]
    and cardinality(r.company_ids) = 2 and r.sous_etat = 'pret' and r.blocage = 'devis_non_envoye', format('groupe : %s', row_to_json(r));

  -- Hors du rail.
  assert (select hors_rail from t_essai where portee = 'toutes' and titre = '[Essai] P9 écarté') = 'ecarte', 'P9 écarté';
  assert (select hors_rail from t_essai where portee = 'toutes' and titre = '[Essai] P10 plus tard') = 'plus_tard', 'P10 plus tard';
  assert (select hors_rail from t_essai where portee = 'toutes' and titre = '[Essai] P11 mis de côté') = 'mis_de_cote', 'P11 mis de côté';
  assert (select hors_rail from t_essai where portee = 'E' and titre = '[Essai] P12 perdu') = 'perdu', 'P12 perdu pour E';
  assert (select etape from t_essai where portee = 'toutes' and titre = '[Essai] P12 perdu') = 'nouveau', 'P12 : Nouveau pour les autres';
  assert (select hors_rail from t_essai where portee = 'toutes' and titre = '[Essai] P13 clos') = 'clos', 'P13 clos';
  assert (select etape from t_essai where portee = 'toutes' and titre = '[Essai] P14 délai encore loin') = 'nouveau', 'P14 : Nouveau (lot 13 : plus de réserve)';
  assert (select company_ids @> array[e, f] from t_essai where portee = 'toutes' and titre = '[Essai] P9 écarté'), 'P9 : entreprises pertinentes';

  -- Le choix de deux entreprises : la réunion des deux, à l'étape la plus avancée.
  assert not exists (
    select x.cle from public.chantiers_rail(array[e]) x union select y.cle from public.chantiers_rail(array[f]) y
    except select z.cle from public.chantiers_rail(array[e, f]) z
  ) and not exists (
    select z.cle from public.chantiers_rail(array[e, f]) z
    except (select x.cle from public.chantiers_rail(array[e]) x union select y.cle from public.chantiers_rail(array[f]) y)
  ), 'E et F : réunion de E et de F';
  assert not exists (
    select 1 from public.chantiers_rail(array[e, f]) z
    left join public.chantiers_rail(array[e]) x on x.cle = z.cle
    left join public.chantiers_rail(array[f]) y on y.cle = z.cle
    where z.rang <> greatest(coalesce(x.rang, 0), coalesce(y.rang, 0))
  ), 'E et F : étape la plus avancée';

  perform pg_temp.verifier_coherence(null);
  perform pg_temp.verifier_coherence(array[e]);
  perform pg_temp.verifier_coherence(array[f]);
  perform pg_temp.verifier_coherence(array[e, f]);

  -- E, compté à la main (lot 13) : Nouveau P1, P2, P4, P14, P15, P25, P28, P35 ; Gardé P3, P5, P21, P22, P23, P27, P33,
  -- P37 ; Contacté P6, P7, P17, P36 ; Devis : le groupe ; Signé : le devis signé. Hors du rail : perdu P12, P19, P30, P31 ;
  -- délai passé P32 ; mis de côté P11 ; écarté P9 ; plus tard P10, P20 ; fermés P13, P26, P34, P38. Plus de groupe, de
  -- lot d'une autre entreprise ni de réserve. Relecture, point 3 : l'ancien « garder » d'une autre entreprise laisse à E
  -- P29 à trier (Nouveau) et P16, fermé avant-hier, clos ; P18, fini avant-hier, où seule F a un message, est clos pour E
  -- (rien ne le décrit pour elle) ; P24 (fermé depuis 10 jours) n'est qu'à F.
  -- Lot 13 : E voit aussi tous les vrais avis ouverts (Nouveau sans seuil) : les nombres sont comptés sur ses lignes
  -- « [Essai] », liste par liste, comme chantiers_chiffres les compte.
  select jsonb_build_object(
      'etapes', (select jsonb_object_agg(k, (select count(*) from t_essai x where x.portee = 'E' and x.etape = k))
                 from unnest(array['nouveau', 'garde', 'contacte', 'devis', 'signe']) k),
      'hors_rail', (select jsonb_object_agg(k, (select count(*) from t_essai x where x.portee = 'E' and x.hors_rail = k))
                    from unnest(array['perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve']) k),
      'groupes', (public.chantiers_chiffres(array[e]) ->> 'groupes')::int,
      'questions_prochain_delai', (select min(x.questions_on) from t_essai x where x.portee = 'E' and x.questions_a_envoyer))
    || (select jsonb_object_agg(k, (select count(*) from t_essai x where x.portee = 'E' and k = any (x.listes)))
        from unnest(array['offres_a_rendre', 'offres_a_decider', 'a_trier', 'a_relire', 'questions_a_envoyer', 'en_attente_infos',
          'devis_a_envoyer', 'devis_a_completer', 'relances', 'en_bloc']) k)
  into c;
  assert (c -> 'etapes') = '{"nouveau": 9, "garde": 8, "contacte": 4, "devis": 1, "signe": 1}'::jsonb, format('étapes de E : %s', c -> 'etapes');
  assert (c -> 'hors_rail') = '{"perdu": 4, "delai_passe": 1, "mis_de_cote": 1, "ecarte": 1, "plus_tard": 2, "en_bloc": 0, "hors_metier": 0, "clos": 6, "reserve": 0}'::jsonb,
    format('hors du rail de E : %s', c -> 'hors_rail');
  assert (c ->> 'offres_a_rendre')::int = 3 and (c ->> 'offres_a_decider')::int = 3 and (c ->> 'a_trier')::int = 6
    and (c ->> 'en_bloc')::int = 0 and (c ->> 'groupes')::int = 0 and (c ->> 'a_relire')::int = 0
    and (c ->> 'questions_a_envoyer')::int = 1 and (c ->> 'questions_prochain_delai')::date = t + 4
    and (c ->> 'en_attente_infos')::int = 5 and (c ->> 'devis_a_envoyer')::int = 1 and (c ->> 'devis_a_completer')::int = 0
    and (c ->> 'relances')::int = 2, format('nombres de E : %s', c);
end;
$$;

-- =====================================================================================================================
-- 4. Recherche

do $$
declare
  n integer;
begin
  assert exists (select 1 from public.recherche_generale('CORMONDRECHE') r where r.famille = 'chantier' and r.titre = '[Essai] P1 nouveau'),
    'chantier par commune sans accent';
  -- Plusieurs mots, dans n'importe quel ordre, chacun présent (commune et titre).
  assert exists (select 1 from public.recherche_generale('message nyon') r where r.famille = 'chantier' and r.titre like '[Essai] P7%'),
    'mots dans le désordre';
  assert not exists (select 1 from public.recherche_generale('message zzzinconnu') r where r.famille = 'chantier'), 'chaque mot doit être présent';
  -- Clients : un même client (même e-mail) regroupe ses devis ; un homonyme reste à part ; la localité seule, jamais la rue.
  assert (select count(*) from public.recherche_generale('client neuf') r where r.famille = 'client') = 2, 'homonymes séparés';
  assert exists (select 1 from public.recherche_generale('client neuf') r where r.famille = 'client' and r.detail like '%2 devis%'),
    'un client, ses devis comptés';
  assert exists (select 1 from public.recherche_generale('cliente huit') r where r.famille = 'client' and r.detail like '%Essaiville%'),
    'client : localité';
  assert not exists (select 1 from public.recherche_generale('cliente huit') r where r.detail ilike '%secret%'), 'client : jamais la rue';
  assert not exists (select 1 from public.recherche_generale('chemin secret') r where r.famille = 'client'), 'client : pas trouvé par sa rue';
  assert exists (select 1 from public.recherche_generale('essaiville huit') r where r.famille = 'client'), 'client : trouvé par sa localité';
  -- Adresse sans virgule : la localité seule sort, la rue ne se cherche pas.
  assert exists (select 1 from public.recherche_generale('client dix') r where r.famille = 'client' and r.detail = 'Essaibourg · 1 devis'),
    'client : localité d''une adresse sans virgule';
  assert not exists (select 1 from public.recherche_generale('rue cachee') r where r.famille = 'client'), 'client : rue sans virgule pas cherchée';
  assert exists (select 1 from public.recherche_generale('devis groupé') r where r.famille = 'devis'), 'devis par titre';
  assert exists (select 1 from public.recherche_generale((select number from public.quotes where id = '00000000-0000-4000-8000-0000000000b8')) r
                 where r.famille = 'devis' and r.id = '00000000-0000-4000-8000-0000000000b8'), 'devis par numéro';
  assert exists (select 1 from public.recherche_generale('[essai] bureau') r where r.famille = 'lettre' and r.sorte = 'message_commun'),
    'lettre : message commun par destinataire';
  assert exists (select 1 from public.recherche_generale('Renens [essai]') r where r.famille = 'lettre' and r.id = '00000000-0000-4000-8000-0000000000d4'),
    'lettre : brouillon par commune';
  assert not exists (select 1 from public.recherche_generale('p7 message') r where r.famille = 'lettre' and r.sorte = 'prise_de_contact'),
    'ligne de message commun absente';
  -- Limite par famille.
  select count(*) into n from public.recherche_generale('essai', 2) r where r.famille = 'chantier';
  assert n = 2, format('limite par famille : %s', n);
  assert (select count(*) from public.recherche_generale('essai', 500) r where r.famille = 'chantier') <= 20, 'limite plafonnée à 20';
  -- Texte plafonné à 100 caractères : la suite est ignorée, sans erreur.
  assert exists (select 1 from public.recherche_generale('nouveau p1' || repeat(' ', 95) || 'zzzinconnu') r where r.titre = '[Essai] P1 nouveau'),
    'au-delà de 100 caractères : ignoré';
  assert not exists (select 1 from public.recherche_generale(repeat('a', 5000))), 'texte très long : rien, sans erreur';
  -- Trop court, vide, jokers saisis.
  assert not exists (select 1 from public.recherche_generale('e')), 'un caractère : rien';
  assert not exists (select 1 from public.recherche_generale('   ')), 'vide : rien';
  assert not exists (select 1 from public.recherche_generale(null)), 'nul : rien';
  assert not exists (select 1 from public.recherche_generale('%%')), '« % » n''est pas un joker';
  assert not exists (select 1 from public.recherche_generale('__')), '« _ » n''est pas un joker';
  if exists (select 1 from public.architects) then
    assert exists (select 1 from public.recherche_generale((select left(public.cle_texte(name), 6) from public.architects order by name limit 1)) r
                   where r.famille = 'architecte'), 'architecte trouvé';
  end if;
end;
$$;

-- =====================================================================================================================
-- 5. Accès : un membre voit ce que voit l'équipe ; un compte sans profil ne voit rien.

do $$
declare
  t date := (select today from t_ctx);
  membre uuid := (select id from public.profiles order by created_at limit 1);
  attendu jsonb := public.chantiers_page();
  vu jsonb;
  n integer;
begin
  if membre is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', membre, 'role', 'authenticated')::text, true);
    set local role authenticated;
    vu := public.chantiers_page();
    reset role;
    assert vu = attendu, 'un membre voit la même page';
  else
    raise notice 'aucun profil local : essai du membre sauté';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.chantiers_rail();
  reset role;
  assert n = 0, format('compte sans profil : %s chantiers vus', n);

  set local role authenticated;
  select count(*) into n from public.recherche_generale('essai');
  reset role;
  assert n = 0, format('compte sans profil : %s résultats de recherche', n);
end;
$$;

rollback;

\echo 'rail_des_chantiers : tous les essais passent'
