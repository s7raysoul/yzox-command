-- Devis sur plans ouvert depuis la fiche d'un projet trouvé : le devis garde le projet d'origine, affiché des deux côtés.
-- Écrit seulement à la création du devis (et repris par la duplication) : l'équipe ne le modifie pas (droits de mise à jour
-- inchangés). Un projet supprimé laisse ses devis, simplement détachés.
alter table public.quotes add column project_id uuid references public.projects (id) on delete set null;

-- Index partiel : la plupart des devis sont créés sans projet ; sert la liste des devis de la fiche projet et la clé étrangère.
create index quotes_project_id_idx on public.quotes (project_id) where project_id is not null;
