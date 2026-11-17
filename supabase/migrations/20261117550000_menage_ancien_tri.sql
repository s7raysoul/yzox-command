-- Ménage de la base, la dernière de la v4 (18.11.2026) : ce que seule l'ancienne interface du Tri (les liasses, les visas, la
-- mise de côté en bloc) appelait. Elle part APRÈS le code de la v4, en dernier, seulement avec le « mets en ligne » du patron :
-- juste avant, la recherche de sa note de déploiement doit prouver que le code en ligne n'appelle plus rien de ce qu'elle retire.
--
-- Retiré (plus rien ne les appelle : ni le code de refonte-v4 6d5bcce0, ni celui de matin-a-relancer d6441c3b, ni une fonction,
-- une vue, un déclencheur, une politique, une valeur par défaut de la base) :
--   - decide_liasse(text, uuid[], date) : viser une liasse de l'ancien Tri ;
--   - undo_liasse(uuid) : annuler ce visa ;
--   - tri_visas_du_jour(date, uuid) : les visas du jour (l'ancien compteur) ;
--   - tri_mettre_de_cote(text, uuid[], uuid[]) : mettre de côté un groupe en bloc ;
--   - la vue tri_par_entreprise : la file que seule tri_mettre_de_cote lisait.
-- Fermé : les écritures directes dans project_triage (le résumé d'un chantier) et dans triage_visas (les visas d'avant) ; leurs
-- lignes restent, la lecture aussi (l'équipe et la clé de service : accueil, agenda, lettres, day_counts, project_overview…).
-- Les fonctions de la base qui les tiennent (tri_resumer, appelée par tri_decider, tri_annuler_geste, offre_deposer…, et
-- tri_annuler_geste pour les visas) les écrivent avec les droits de leur propriétaire : rien ne change pour elles.
--
-- Aucune ligne ni aucune colonne supprimée. Défaire : docs/defaire/20261117550000_menage_ancien_tri.sql.

-- Refus lisible si quelque chose dans la base appelle encore ce qui part (une fonction ou une vue ajoutée entre-temps).
do $$
declare
  v_appelants text;
begin
  select string_agg(distinct x.nom, ', ' order by x.nom) into v_appelants
  from (
    select p.oid::regprocedure::text as nom, p.prosrc as corps
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname not in ('decide_liasse', 'undo_liasse', 'tri_visas_du_jour', 'tri_mettre_de_cote')
    union all
    select c.oid::regclass::text, pg_get_viewdef(c.oid)
    from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm') and c.relname <> 'tri_par_entreprise'
  ) x
  where x.corps ~ '(^|[^A-Za-z0-9_])(decide_liasse|undo_liasse|tri_visas_du_jour|tri_mettre_de_cote|tri_par_entreprise)([^A-Za-z0-9_]|$)';
  if v_appelants is not null then
    raise exception 'Ménage de l''ancien Tri impossible : % appelle encore un objet qui part (decide_liasse, undo_liasse, '
      'tri_visas_du_jour, tri_mettre_de_cote, tri_par_entreprise). Rien n''a changé.', v_appelants;
  end if;
end;
$$;

drop function public.decide_liasse(text, uuid[], date);
drop function public.undo_liasse(uuid);
drop function public.tri_visas_du_jour(date, uuid);
drop function public.tri_mettre_de_cote(text, uuid[], uuid[]);
-- Sans cascade : si une vue ou une règle s'appuie encore sur elle, la migration s'arrête ici, rien n'a changé.
drop view public.tri_par_entreprise;

-- project_triage : plus d'écriture directe (ni l'équipe, ni anon, ni la clé de service) ; la lecture de l'équipe reste
-- (« Équipe : lecture des décisions de tri »), et celle de la clé de service.
drop policy "Équipe : création des décisions de tri" on public.project_triage;
drop policy "Équipe : modification des décisions de tri" on public.project_triage;
drop policy "Équipe : suppression des décisions de tri" on public.project_triage;
revoke all on public.project_triage from anon;
revoke insert, update, delete, truncate on public.project_triage from authenticated, service_role;

-- triage_visas : de même ; la lecture de l'équipe (« Équipe : lecture des visas du tri », project_overview) reste.
drop policy "Équipe : création des visas du tri" on public.triage_visas;
drop policy "Équipe : modification des visas du tri" on public.triage_visas;
revoke all on public.triage_visas from anon;
revoke insert, update, delete, truncate on public.triage_visas from authenticated, service_role;
