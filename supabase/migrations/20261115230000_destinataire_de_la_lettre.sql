-- Le destinataire de chaque lettre (accord du patron du 16.11.2026 : « oui pour les lettres par la poste »). Depuis « une
-- lettre par entreprise », plus aucun message commun n'est créé ; c'est lui (project_contacts) qui portait le canal et le
-- destinataire trouvés par resolveRecipient (src/contacts/resolve.ts). La lettre (offer_drafts) les porte maintenant
-- elle-même, avec les mêmes noms, types et valeurs permises que project_contacts, pour que le code les traite pareil :
--
--   - channel : comment elle part, 'email', 'telephone' ou 'courrier' ;
--   - recipient_kind : à qui, 'architecte', 'requerant' ou 'proprietaire' ;
--   - recipient_name : son nom ;
--   - recipient_address : son adresse postale (lignes séparées par un retour à la ligne, comme project_contacts) ;
--   - recipient_phone : son téléphone (canal téléphone) ;
--   - recipient_email existe déjà sur offer_drafts (inchangé).
--
-- Toutes facultatives, sans valeur par défaut : nulles pour les lettres existantes et pour les offres ; aucune donnée
-- n'est réécrite. Mêmes règles d'accès que le reste de offer_drafts (l'équipe connectée, par ses règles ; ce sont des
-- données personnelles de tiers) ; aucune vue ne lit offer_drafts en entier (les colonnes d'une vue sont fixées à sa
-- création), et la table n'est pas diffusée en temps réel : rien de plus n'est ouvert.
--
-- Défaire : docs/defaire/20261115230000_destinataire_de_la_lettre.sql (avant 20261115220000).

alter table public.offer_drafts
  add column channel text constraint offer_drafts_channel_check check (channel in ('email', 'courrier', 'telephone')),
  add column recipient_kind text constraint offer_drafts_recipient_kind_check check (recipient_kind in ('architecte', 'requerant', 'proprietaire')),
  add column recipient_name text,
  add column recipient_address text,
  add column recipient_phone text;

comment on column public.offer_drafts.channel is
  'Comment la lettre part : email, telephone ou courrier (comme project_contacts.channel) ; nul : pas encore choisi, ou une offre.';
comment on column public.offer_drafts.recipient_kind is
  'À qui elle s''adresse : architecte, requerant ou proprietaire (comme project_contacts.recipient_kind).';
comment on column public.offer_drafts.recipient_name is 'Nom du destinataire (donnée personnelle d''un tiers).';
comment on column public.offer_drafts.recipient_address is
  'Adresse postale du destinataire, une ligne par retour à la ligne (donnée personnelle d''un tiers).';
comment on column public.offer_drafts.recipient_phone is 'Téléphone du destinataire, pour le canal téléphone (donnée personnelle d''un tiers).';
