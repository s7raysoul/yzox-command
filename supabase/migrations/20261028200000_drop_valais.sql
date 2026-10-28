-- Le Valais n'est plus suivi (décision de l'utilisateur, 28.10.2026) : ses projets, son journal
-- et le canton dans les zones des entreprises sont retirés. Les brouillons, analyses et dossiers liés
-- aux projets supprimés partent en cascade.
delete from public.projects where source = 'vs_amtsblatt' or canton = 'VS';
delete from public.collector_runs where source = 'vs_amtsblatt';
update public.companies set cantons = array_remove(cantons, 'VS') where 'VS' = any (cantons);
alter table public.companies alter column cantons set default '{VD,FR,GE,NE}';
