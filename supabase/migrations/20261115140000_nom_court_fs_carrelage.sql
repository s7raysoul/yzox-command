-- Nom court de FS Carrelage (décision du patron du 15.11.2026 : « APS Concept Carrelage » s'appelle désormais
-- « FS Carrelage »). La migration 20261115100000 pose le nom court « Carrelage » par le nom exact « APS Concept Carrelage » :
-- si la fiche est renommée en ligne avant la mise en ligne, elle ne la trouve plus. Celle-ci pose aussi « Carrelage » pour
-- une fiche nommée « FS Carrelage » dont le nom court est vide ; sans fiche de ce nom, ou avec un nom court déjà posé, elle
-- ne change rien et ne lève pas d'erreur. La date de modification de la fiche ne bouge pas (déclencheur suspendu le temps
-- de l'écriture, comme dans 20261115100000).

alter table public.companies disable trigger companies_updated_at;
update public.companies
set short_name = 'Carrelage'
where name = 'FS Carrelage'
  and short_name is null;
alter table public.companies enable trigger companies_updated_at;
