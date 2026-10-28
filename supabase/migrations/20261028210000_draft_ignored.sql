-- Un brouillon peut être écarté depuis « À valider » sans être envoyé.
alter table public.offer_drafts drop constraint offer_drafts_status_check;
alter table public.offer_drafts
  add constraint offer_drafts_status_check check (status in ('brouillon','pret','envoye','ignore'));
