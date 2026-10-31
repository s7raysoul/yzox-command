-- Devis sur plans pour plusieurs entreprises à la fois : une seule saisie (chantier, client, travaux, plans) crée un devis
-- par entreprise choisie. Les devis créés ensemble partagent ce groupe, qui les relie sur la page de chacun.
-- Écrit seulement à la création du devis : l'équipe ne le modifie pas (droits de mise à jour inchangés).
alter table public.quotes add column group_id uuid;

-- Index partiel : la plupart des devis sont établis pour une seule entreprise et n'ont pas de groupe.
create index quotes_group_id_idx on public.quotes (group_id) where group_id is not null;
