-- Nom court de FS Sanitaire et Chauffage (décision du patron du 15.11.2026 : « FS Chauffage et Sanitaire » s'appelle
-- « FS Sanitaire et Chauffage »). La migration 20261115100000 pose le nom court « Chauffage » par le nom exact « FS Chauffage
-- et Sanitaire » : si la fiche est renommée en ligne avant la mise en ligne, elle ne la trouve plus, et la déduction du nom
-- (src/companies/nom-court.ts) donnerait « Sanitaire ». Celle-ci pose aussi « Chauffage » pour une fiche nommée « FS
-- Sanitaire et Chauffage » dont le nom court est vide ; sans fiche de ce nom, ou avec un nom court déjà posé, elle ne change
-- rien et ne lève pas d'erreur. La date de modification de la fiche ne bouge pas (déclencheur suspendu le temps de
-- l'écriture, comme dans 20261115100000 et 20261115140000).

alter table public.companies disable trigger companies_updated_at;
update public.companies
set short_name = 'Chauffage'
where name = 'FS Sanitaire et Chauffage'
  and short_name is null;
alter table public.companies enable trigger companies_updated_at;
