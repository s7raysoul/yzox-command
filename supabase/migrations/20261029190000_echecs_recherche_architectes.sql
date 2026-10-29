-- Recherche d'e-mail d'architecte en échec (refus, réponse coupée, erreur du service) : notée pour que le passage du matin
-- ne la relance pas chaque jour à ses frais. Elle est retentée après un délai plus court que les 90 jours d'une recherche aboutie.
alter table public.architects
  add column email_search_failed_at timestamptz;
