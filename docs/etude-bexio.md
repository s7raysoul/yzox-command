# Étude : relier Erigo à bexio

Étude écrite le 25.11.2026, sans code ni migration, sans aucun appel à l'API de bexio (pas de jeton) et sans compte créé. Elle répond à la demande du patron du 25.11.2026 et à ses trois décisions : le document bexio part chez le client ; Erigo écrit dans bexio seulement quand il le décide ; une seule entreprise pour commencer, **MS Charpente et Couverture**.

## Résumé pour le patron

- **C'est faisable.** bexio donne tout ce qu'il faut pour que vous restiez dans Erigo : créer le client et le devis avec ses postes, le mettre au propre (« émettre »), récupérer son PDF officiel, le noter « envoyé », « accepté » ou « refusé », puis en faire la facture et lire les paiements.
- **La liaison n'expirera pas tous les 60 jours.** Le jeton de 60 jours de bexio sert seulement pour des essais personnels. Pour l'usage courant, on passe par la connexion « Se connecter avec bexio » : vous le faites une fois par entreprise, puis Erigo renouvelle la liaison tout seul. Elle tombe seulement si vous la retirez, si votre mot de passe ou vos droits changent, ou si Erigo reste plus d'un an sans s'en servir.
- **Ce qui change pour vos clients.** Le PDF joint à l'e-mail et sur la page du devis sera celui de bexio, avec la mise en page de bexio et son numéro (par exemple « AN-00012 » au lieu de « 2026-012 »). La page pour signer en ligne reste, avec le numéro bexio. Avant de le faire, je vous montrerai un vrai PDF bexio à côté de celui d'Erigo.
- **Le point à surveiller : les centimes.** Erigo et bexio n'arrondissent pas forcément de la même façon (TVA, arrondi aux 5 centimes). Erigo comparera toujours son total à celui de bexio, et **refusera d'envoyer** s'ils ne sont pas égaux au centime près. Le premier essai mesurera cet écart.
- **Facture d'acompte : bexio n'a rien de prévu dans son API.** On peut facturer une partie des postes du devis, ou faire une facture séparée « Acompte ». La bonne façon de le faire est à voir avec votre fiduciaire.
- **Ce que vous aurez à faire vous-même** (jamais nous à votre place) : avoir le compte bexio de MS Charpente, créer « l'application » Erigo sur le site des développeurs de bexio, saisir vous-même ses deux codes sur Netlify, puis cliquer « Relier à bexio » dans Erigo et accepter.
- **Premier lot** : relier MS Charpente et seulement **lire** ses unités, ses taxes et ses comptes. Rien n'est écrit dans votre comptabilité.

## Comment lire cette étude

- **[Doc]** : lu dans la documentation de bexio, avec l'adresse de la section. Source : la page https://docs.bexio.com/, lue le 25.11.2026 (dernière entrée de son historique des changements : 2026-06-19). La page contient une description OpenAPI 3.0.2 complète (391 chemins). Je l'ai extraite de la page et lue champ par champ. Les adresses de type `https://docs.bexio.com/#operation/v2CreateQuote` mènent à chaque opération. Remarque : la FAQ de cette même page dit « No, we currently do not provide an OpenAPI definition » ; la description est pourtant intégrée à la page.
- **[À vérifier]** : la documentation ne le dit pas, ou se contredit. Il faut l'essayer sur un vrai compte bexio. La section 7 dit comment.
- **[Erigo]** : lu dans le code d'Erigo (branche `main`, commit `1daed16d`).
- Aucune donnée de client n'est recopiée ici. Pour MS Charpente, je n'ai lu que des comptes et des formes (unités, nombre de postes), en lecture seule sur la production, le 25.11.2026.

---

## 1. L'API de bexio, pour de vrai

### 1.1 Règles générales

| Sujet | Ce que dit la documentation | Marque |
|---|---|---|
| Adresse | `https://api.bexio.com` + chemin relatif (`/2.0/…`, `/3.0/…`, `/4.0/…`) | [Doc] `#section/API-basics/API-routes` |
| En-têtes | `Accept: application/json` et `Authorization: Bearer <jeton>` sur chaque requête ; `Content-Length` si la requête a un corps. `Accept-Language: xx` traduit certains libellés (taxes) | [Doc] `#section/API-basics/HTTP-Headers` |
| Codes de réponse | 200, 201, 304, 400, 401 (jeton invalide), 403 (droits), 404, 411, 415, 422 (enregistrement impossible), 429 (trop de requêtes), 500, 503 (maintenance) | [Doc] même section |
| Forme d'une erreur | `{"error_code": 404, "message": "Page not found"}` | [Doc] `#section/API-basics/Errors` |
| Recherche | `POST …/search` avec une liste `[{field, value, criteria}]` ; critères `=`, `!=`, `>`, `>=`, `<`, `<=`, `like`, `not_like`, `is_null`, `not_null`, `in`, `not_in` (« like » par défaut) | [Doc] `#section/API-basics/Search` |
| Pagination | `limit` (500 par défaut, 2000 au plus) et `offset` ; tri `order_by` avec `_asc` / `_desc` | [Doc] historique 2021-10-18, et paramètres de chaque liste |
| Décimales | Au plus 6 décimales dans un prix ou une quantité | [Doc] `#section/API-basics/FAQ` |
| Limite de débit | Nombre de requêtes **par entreprise et par minute**. Au-delà : 429. En-têtes `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset` (secondes avant la période suivante). **Aucun chiffre n'est donné.** | [Doc] `#section/API-basics/Rate-Limiting` ; chiffre [À vérifier] (lire les en-têtes au premier appel) |
| Webhooks | **Aucun.** Les mots « webhook » et « callback » n'apparaissent nulle part dans la description (le seul « callback » est l'adresse de retour d'un exemple PHP). Il faut relire les statuts nous-mêmes | [Doc], recherche dans toute la description |
| Avoirs (notes de crédit) | « No, currently Credit Notes are not available » | [Doc] `#section/API-basics/FAQ` |
| Changements | « Non-breaking changes may be introduced without changing the API version » : des champs peuvent s'ajouter sans prévenir | [Doc] `#section/Changelog` |
| Conditions | L'usage de l'API est soumis aux conditions de la « marketplace » (PDF lié depuis la page ; la section 4.4 traite de l'usage commercial) | [Doc] `#section/First-steps` ; contenu du PDF **pas lu** (voir 7.3) |

### 1.2 Connexion

| Sujet | Ce que dit la documentation | Marque |
|---|---|---|
| Émetteur OpenID Connect | `https://auth.bexio.com/realms/bexio` ; autorisation `…/protocol/openid-connect/auth` ; jeton `…/protocol/openid-connect/token` ; profil `…/userinfo` ; clés `…/certs` | [Doc] `#section/Authentication/OpenID-Connect` |
| Flux | « Authorization Code Grant » (RFC 6749, 4.1). L'application doit tourner sur un serveur, car elle garde un secret (Client Secret) | [Doc] `#section/Authentication/Authorization-Code-Flow` |
| Rafraîchissement | Portée `offline_access` nécessaire. `POST /token` avec `grant_type=refresh_token`. Les portées ne changent pas au rafraîchissement | [Doc] `#section/Authentication/Refresh-Token-Flow` |
| Durée de la liaison | « The returned refresh token will be valid indefinitely but the associated offline session will be closed if not renewed within 1 year » : il faut rafraîchir au moins une fois par an. Les paramètres de `/token` passent dans le corps, jamais dans l'adresse | [Doc] `#section/Authentication/Migration-from-idp.bexio.com-to-auth.bexio.com` |
| Rotation | La documentation demande de « replace refresh tokens with the new refresh tokens provided during the token refresh » : chaque rafraîchissement peut donner un nouveau jeton de rafraîchissement, qu'il faut garder | [Doc] même section ; comportement exact [À vérifier] |
| Durée d'un jeton d'accès | **Non indiquée** | [À vérifier] (champ `expires_in` de la réponse) |
| Adresses de retour | À déclarer dans le portail des développeurs, jusqu'à 10 par application. Une adresse inconnue est refusée. Conseil de bexio : une application à part pour la production | [Doc] `#section/Authentication/Redirect-URL(s)` |
| Droits | Deux niveaux : les portées accordées à l'application **et** les droits de l'utilisateur bexio qui a relié. Les deux sont nécessaires. L'API agit avec les droits de cet utilisateur | [Doc] `#section/Authentication/Authorization-Code-Flow` (« Scopes and user access rights ») |
| Jeton personnel (PAT) | Créé sur `https://developer.bexio.com/pat`. **Toutes les portées par défaut**, accès complet aux données. **Valable 60 jours.** Révocable en le supprimant (jusqu'à une heure pour que ce soit effectif). « PAT are strictly intended for personal use and should never be shared with anyone else » | [Doc] `#section/Authentication/Personal-Access-Tokens-(PAT)` |
| Premiers pas | Ouvrir un compte bexio (un essai suffit), se connecter à `developer.bexio.com` avec ce compte, accepter les conditions, créer une application avec ses adresses de retour, lire son Client ID et son Client Secret | [Doc] `#section/First-steps` |

**Portées utiles** ([Doc] `#section/Authentication/API-Scopes` et `#section/Authentication/OpenID-Connect-Scopes`). Une portée d'écriture donne aussi la lecture.

| Portée | Pour |
|---|---|
| `openid`, `offline_access`, `company_profile` | Liaison durable ; `company_profile` ajoute `company_id` et `company_name` au jeton d'identité (pour savoir quelle entreprise bexio a été reliée) |
| `contact_edit` | Chercher, créer, modifier un client |
| `kb_offer_edit` | Devis : créer, émettre, accepter, refuser, PDF |
| `kb_invoice_edit` | Factures : créer, émettre, PDF, paiements |
| `bank_account_show` | Lire les comptes bancaires (choix du compte du bulletin QR) |
| `general` | **Exigée par la description** pour les unités, les utilisateurs, les langues, les modes de paiement, les réglages des documents et le profil de l'entreprise, mais **absente du tableau des portées** | [À vérifier] |
| *(aucune)* | Les taxes (`/3.0/taxes`), les comptes (`/2.0/accounts`) et les monnaies n'affichent aucune portée requise | [À vérifier] |

Autre incohérence : les opérations « modifier une position » (`POST …/kb_position_custom/{position_id}`, etc.) affichent des portées de **lecture** (`kb_offer_show`…), alors que celles de création demandent l'écriture. [À vérifier]

### 1.3 Les opérations nécessaires

Tous les chemins ci-dessous sont lus dans la description ([Doc], adresse `https://docs.bexio.com/#operation/<identifiant>`).

**Clients (contacts)**

| Besoin | Méthode et chemin | Identifiant | Corps et champs obligatoires | Ce qui revient |
|---|---|---|---|---|
| Chercher | `POST /2.0/contact/search` | `v2SearchContact` | Liste `{field, value, criteria}`. Champs cherchables : `id`, `name_1`, `name_2`, `nr`, `address`, `mail`, `mail_second`, `postcode`, `city`, `country_id`, `contact_group_ids`, `contact_type_id`, `updated_at`, `user_id`, `phone_fixed`, `phone_mobile`, `fax`. Paramètre `show_archived` | Liste de contacts |
| Lire | `GET /2.0/contact/{contact_id}` | `v2ShowContact` | — | Le contact |
| Créer | `POST /2.0/contact` | `v2CreateContact` | **Obligatoires** : `contact_type_id` (1 entreprise, 2 personne), `name_1` (raison sociale ou nom de famille), `user_id`, `owner_id`. Autres : `name_2` (complément ou prénom), `street_name`, `house_number`, `address_addition`, `postcode`, `city`, `country_id`, `mail`, `phone_fixed`, `phone_mobile`, `remarks`, `language_id`, `nr` (numéro auto si null). Le champ `address` est abandonné en écriture depuis le 09.12.2025 | 201, le contact |
| Modifier | `POST /2.0/contact/{contact_id}` | `v2EditContact` | Mêmes champs, mêmes obligatoires | 200 |
| Supprimer | `DELETE /2.0/contact/{contact_id}` | `v2DeleteContact` | — | Il existe aussi `PATCH /2.0/contact/{id}/restore` (« restaurer un contact archivé ») : la suppression archive peut-être au lieu d'effacer [À vérifier] |

Un contact n'a **pas** de champ `api_reference` [Doc]. La correspondance client d'Erigo ↔ contact bexio doit donc être gardée chez nous.

**Devis (`kb_offer`)**

| Besoin | Méthode et chemin | Identifiant | Remarques |
|---|---|---|---|
| Créer avec ses positions | `POST /2.0/kb_offer` | `v2CreateQuote` | Champs plus bas. Réponse 201 : le devis complet (`QuoteWithDetails`), **avec ses totaux calculés par bexio** et ses positions |
| Lire | `GET /2.0/kb_offer/{quote_id}` | `v2ShowQuote` | Statut, totaux, positions, `network_link`, `viewed_by_client_at` |
| Lister | `GET /2.0/kb_offer` | `v2ListQuotes` | `limit`, `offset`, `order_by` |
| Chercher | `POST /2.0/kb_offer/search` | `v2SearchQuotes` | Champs : `id`, `kb_item_status_id`, `document_nr`, `title`, `contact_id`, `contact_sub_id`, `user_id`, `currency_id`, `total_gross`, `total_net`, `total`, `is_valid_from`, `is_valid_to`, `is_valid_until`, `updated_at`. **Pas `api_reference`** (contrairement aux factures) |
| Modifier l'en-tête | `POST /2.0/kb_offer/{quote_id}` | `v2EditQuote` | Mêmes champs que la création, **sans les positions**. Les positions se changent une par une (plus bas). Modifier un devis émis : [À vérifier] |
| Émettre | `POST /2.0/kb_offer/{quote_id}/issue` | `v2IssueQuote` | « The quote must be in the draft status » |
| Remettre en brouillon | `POST /2.0/kb_offer/{quote_id}/revertIssue` | `v2RevertIssueQuote` | « reverts a quote to the draft status » |
| Réémettre | `POST /2.0/kb_offer/{quote_id}/reissue` | `v2ReissueQuote` | Repasse en « en attente » depuis « accepté » ou « refusé » |
| Marquer envoyé | `POST /2.0/kb_offer/{quote_id}/mark_as_sent` | `v2RMarkAsSentQuote` | Aucun corps. Effet sur le statut [À vérifier] (la liste des statuts n'a pas de valeur « envoyé ») |
| Accepter | `POST /2.0/kb_offer/{quote_id}/accept` | `v2AcceptQuote` | Le devis doit être au statut 2 (« Pending »). Réponse `{"success": true}` |
| Refuser | `POST /2.0/kb_offer/{quote_id}/reject` | `v2DeclineQuote` | Statut 2 exigé |
| PDF | `GET /2.0/kb_offer/{quote_id}/pdf` | `v2ShowQuotePDF` | Réponse JSON `{name, size, mime, content}` avec le PDF **en base64**. Paramètre `logopaper` (avec ou sans papier à en-tête). PDF d'un brouillon : [À vérifier] |
| Envoyer par bexio | `POST /2.0/kb_offer/{quote_id}/send` | `v2SendQuote` | Obligatoires : `recipient_email`, `subject`, `message` (doit contenir « [Network Link] ») ; `attach_pdf`, `mark_as_open`. **Pendant l'essai, le destinataire est limité à l'adresse du compte qui a le jeton.** Nous ne l'utiliserions pas (voir 3.2) |
| Copier | `POST /2.0/kb_offer/{quote_id}/copy` | `v2CopyQuote` | `contact_id` obligatoire |
| Créer la facture | `POST /2.0/kb_offer/{quote_id}/invoice` | `v2CreateInvoiceFromQuote` | Corps facultatif `positions: [{id, type, amount}]`. Sans positions : toutes les positions du devis. **`amount` est déclaré entier** |
| Créer une commande | `POST /2.0/kb_offer/{quote_id}/order` | `v2CreateOrderFromQuote` | Même corps |
| Supprimer | `DELETE /2.0/kb_offer/{quote_id}` | `DeleteQuote` | « permanently deletes … cannot be undone » |

Champs du devis à la création ([Doc] `v2CreateQuote`). La description **ne marque aucun champ obligatoire**, sauf ceci : `document_nr` est **interdit** si la numérotation automatique est activée dans bexio, et **obligatoire** si elle est désactivée. L'exemple de bexio envoie `contact_id`, `user_id`, `logopaper_id`, `language_id`, `bank_account_id`, `currency_id`, `payment_type_id`, `header`, `footer`, `mwst_type`, `mwst_is_net`, `show_position_taxes`, `is_valid_from`, `is_valid_until`, `contact_address_manual`, `delivery_address_type`, `template_slug`. Les champs réellement exigés sont [À vérifier] (réponse 422).

| Champ | Sens |
|---|---|
| `title` | Titre du devis |
| `contact_id`, `contact_sub_id` | Client, et personne de contact |
| `user_id` | Utilisateur bexio responsable |
| `pr_project_id` | Projet bexio (facultatif) |
| `language_id`, `currency_id`, `bank_account_id`, `payment_type_id` | Références des listes de bexio |
| `template_slug` | Modèle de document (remplace `logopaper_id`, abandonné) |
| `header`, `footer` | Texte avant et après les positions |
| `mwst_type` | 0 TVA comprise, 1 hors TVA, 2 exonéré |
| `mwst_is_net` | Avec `mwst_type` 0 : `true` = la TVA s'ajoute au total, `false` = elle est comprise dans les prix |
| `show_position_taxes` | Montrer la TVA par position |
| `is_valid_from`, `is_valid_until` | Date du devis et fin de validité |
| `contact_address_manual` | Adresse écrite à la main (sinon celle du contact) |
| `delivery_address_type`, `delivery_address_manual` | Adresse de livraison : 0 celle de facturation, 1 adresse à la main |
| `kb_terms_of_payment_template_id` | Modèle de conditions de paiement |
| `api_reference` | « can only be read and edited by the api. It can be used to save references to other systems » : notre repère |
| `positions` | Tableau mélangé de positions (ci-dessous). **Recommandation de bexio : 150 positions au plus à la création** ; au-delà, une requête par position |
| Lecture seule | `id`, `document_nr` (si numérotation auto), `total_gross`, `total_net`, `total_taxes`, `total`, `total_rounding_difference`, `taxs` (TVA par taux), `kb_item_status_id` (1 brouillon, 2 en attente, 3 confirmé, 4 refusé), `contact_address`, `network_link`, `updated_at`, `show_total` |

**Positions d'un devis** ([Doc] `v2CreateQuote` et `#tag/Default-positions`, `#tag/Item-positions`, `#tag/Text-positions`, `#tag/Subtotal-positions`, `#tag/Discount-positions`, `#tag/Pagebreak-positions`, `#tag/Sub-positions`)

| Type (`type`) | Champs écrits | Calculé par bexio | À la création du devis ? |
|---|---|---|---|
| `KbPositionCustom` (« position par défaut », ligne libre) | `text`, `amount` (quantité, texte à 6 décimales), `unit_id`, `unit_price` (6 décimales), `tax_id`, `account_id`, `discount_in_percent`, **`is_optional`** (« Only in the case of quotes or Orders »), `parent_id` | `unit_name`, `tax_value`, `position_total`, `pos` | Oui |
| `KbPositionArticle` (article du catalogue bexio) | Les mêmes + `article_id` | idem | Oui |
| `KbPositionText` | `text`, `show_pos_nr`, `parent_id` | — | Oui |
| `KbPositionSubtotal` | `text` | `value` | Oui |
| `KbPositionDiscount` | `text`, `is_percentual`, `value` | `discount_total` | Oui |
| `KbPositionPagebreak` | `pagebreak: true` | — | Oui |
| `KbPositionSubposition` (« container to group other position types ») | `text`, `show_pos_nr` | `total_sum`, `show_pos_prices` | **Non** : absente des types acceptés à la création ; seulement par `POST /2.0/kb_offer/{id}/kb_position_subposition` |

Positions une par une, pour un devis, une commande ou une facture : `GET|POST /2.0/{kb_document_type}/{document_id}/kb_position_<type>` et `GET|POST|DELETE …/kb_position_<type>/{position_id}`, avec `kb_document_type` = `kb_offer`, `kb_order` ou `kb_invoice` [Doc]. Le corps de création d'une position seule **n'a pas** de `parent_id` [Doc]. Comment ranger une position dans une sous-position : [À vérifier].

La règle « seules les taxes de vente actives » vaut pour `tax_id`. Pour les lire : `GET /3.0/taxes?types=sales_tax&scope=active` [Doc, champ `tax_id`].

**Factures (`kb_invoice`)**

| Besoin | Méthode et chemin | Identifiant | Remarques |
|---|---|---|---|
| Créer | `POST /2.0/kb_invoice` | `v2CreateInvoice` | Champs du devis, plus `is_valid_to` (échéance) et `reference`. Positions comme le devis, mais `is_optional` est **en lecture seule** sur une facture |
| Depuis le devis | `POST /2.0/kb_offer/{quote_id}/invoice` | `v2CreateInvoiceFromQuote` | Voir plus haut |
| Lire, lister | `GET /2.0/kb_invoice/{invoice_id}`, `GET /2.0/kb_invoice` | `v2ShowInvoice`, `v2ListInvoices` | `kb_item_status_id` : 7 brouillon, 8 en attente, 9 payée, 16 partielle, 19 annulée, 31 impayée ; `total_received_payments`, `total_remaining_payments`, `total_credit_vouchers`, `qr_invoice_id`, `esr_id` |
| Chercher | `POST /2.0/kb_invoice/search` | `v2SearchInvoices` | Champs : … **`api_reference`** … `updated_at` |
| Modifier | `POST /2.0/kb_invoice/{invoice_id}` | `v2EditInvoice` | Sans les positions |
| Émettre | `POST /2.0/kb_invoice/{invoice_id}/issue` | `v2IssueInvoice` | Depuis le brouillon |
| Remettre en brouillon | `POST /2.0/kb_invoice/{invoice_id}/revert_issue` | `v2RevertIssueInvoice` | |
| Annuler | `POST /2.0/kb_invoice/{invoice_id}/cancel` | `v2CancelInvoice` | Facture déjà émise |
| Marquer envoyée | `POST /2.0/kb_invoice/{invoice_id}/mark_as_sent` | `v2RMarkAsSentInvoice` | |
| Envoyer par bexio | `POST /2.0/kb_invoice/{invoice_id}/send` | `v2SendInvoice` | Même corps que pour le devis |
| PDF | `GET /2.0/kb_invoice/{invoice_id}/pdf` | `v2ShowInvoicePDF` | Même forme base64. **La documentation ne dit pas que le bulletin QR est dans ce PDF** ; elle donne seulement `qr_invoice_id`, et chaque compte bancaire a `qr_invoice_iban` et `invoice_mode` (`none`, `qr_iban`, `iban_with_creditor_reference`, `iban_only`) | [À vérifier] |
| Paiements | `GET /2.0/kb_invoice/{invoice_id}/payment` | `v2ListInvoicePayments` | `{id, date, value, bank_account_id, …}` |
| Rappels | `…/kb_reminder` | `v2ListInvoiceReminders`… | Hors du projet pour l'instant |
| Supprimer | `DELETE /2.0/kb_invoice/{invoice_id}` | `DeleteInvoice` | Définitif |

Il existe aussi des paiements bancaires « 4.0 » (`/4.0/banking/payments`, portée `bank_payment_*`). Ils servent aux paiements de la banque, pas à lire ceux d'une facture [Doc, historique 2025-09-19]. La description contient des formes « facture v3 » (`invoice_v3`, `position_group`), qu'aucun chemin public n'utilise [Doc].

**Listes à lire à la liaison**

| Liste | Chemin | Ce qu'on en garde |
|---|---|---|
| Unités | `GET /2.0/unit` (`POST /2.0/unit` pour en créer une) | `{id, name}` |
| Taxes | `GET /3.0/taxes?types=sales_tax&scope=active` | `id`, `code`, `value` (taux), `display_name`, `is_active`, `account_id`, années de validité |
| Comptes | `GET /2.0/accounts`, `POST /2.0/accounts/search` | `id`, `account_no`, `name`, `account_type` (1 produits…), `tax_id`, `is_active` |
| Utilisateur relié | `GET /3.0/users/me` ; tous : `GET /3.0/users` | `id` (pour `user_id` et `owner_id`) |
| Langues | `GET /2.0/language` | `id`, `iso_639_1` (choisir `fr`) |
| Monnaies | `GET /3.0/currencies` | `id`, `name` (CHF), **`round_factor`** (« In order to round CHF to 5 Rp. the round_factor must be set to 0.05 ») |
| Comptes bancaires | `GET /3.0/banking/accounts` | `id`, IBAN, QR-IBAN, `invoice_mode` |
| Modes de paiement | `GET /2.0/payment_type` | `id`, `name` |
| Modèles de document | `GET /3.0/document_templates` | `template_slug`, `name`, `is_default` |
| Réglages des documents | `GET /2.0/kb_item_setting` | Par type (devis, facture) : `enumeration_format` (ex. « AN-%nummer% »), `use_automatic_enumeration`, `next_nr`, `default_time_period_in_days`, `default_mwst_type`, `default_mwst_is_net`, `default_nb_decimals_amount`, `default_nb_decimals_price`, `default_show_esr_on_same_page`… |
| Profil de l'entreprise | `GET /2.0/company_profile` | « each account currently has only one company profile » : nom, adresse, n° TVA |
| Droits | `GET /3.0/permissions` | Modules actifs et droits de l'utilisateur relié |

### 1.4 Les trois points non confirmés

1. **Une position « en option » : oui pour un devis.** Le champ `is_optional` (booléen) existe sur les positions libres et les positions d'article, « Only in the case of quotes or Orders ». À la création du devis, la forme utilisée s'appelle justement `PositionCustomExtendedOptional`, et `is_optional` y est modifiable. Sur une facture, il est en lecture seule [Doc `v2CreateQuote`, `v2CreateInvoice`]. **Non documenté** : si une option compte dans le total de bexio, comment le PDF la montre, et ce qu'elle devient quand on crée la facture depuis le devis [À vérifier].
2. **Factures d'acompte ou partielles : rien de prévu.** Les mots « deposit », « down payment », « advance », « installment », « Akonto » n'apparaissent nulle part. Il existe seulement : (a) créer une facture depuis le devis en choisissant les positions et leur quantité (`v2CreateInvoiceFromQuote` : `positions: [{id, type, amount}]`, `amount` déclaré **entier**) ; (b) le statut de facture 16 « Partial » (payée en partie) ; (c) le passage par une commande (`kb_offer/{id}/order`, puis `kb_order/{id}/invoice`, même corps). La FAQ dit aussi que tout ce que fait bexio n'existe pas forcément dans l'API (« Why is … not available as an API endpoint? ») [Doc]. Que l'écran de bexio ait une facture d'acompte qu'on ne peut pas faire par l'API : [À vérifier].
3. **Abonnements et compte d'essai.**
   - Documentation de l'API : on commence par un compte d'essai sur bexio.com ; pendant l'essai, l'envoi d'e-mail par bexio ne part que vers l'adresse du compte relié [Doc `#section/First-steps`, `v2SendQuote`]. Elle ne dit **rien** des abonnements qui incluent l'API.
   - Site de bexio (`https://www.bexio.com/fr-CH/packages-et-prix`, lu le 25.11.2026) : quatre packages, Basic, Advanced, Optima et Ultimate (anciens Starter, Pro et Pro+, renommés à la prolongation, selon `https://www.bexio.com/fr-CH/modifications-du-package`). Chaque package donne accès à un nombre d'applications de la « marketplace » (plus de 50 pour Basic, plus de 90 pour Advanced, plus de 100 pour Optima et Ultimate). **Aucune phrase ne dit quel package ouvre l'API.** Essai : 30 jours, sans engagement ni carte de crédit, sur le package Ultimate (sans l'archive des documents ni bexio Pay) ; le compte d'essai est désactivé tout seul au bout de 30 jours.
   - À confirmer auprès de bexio ou sur le compte de MS Charpente : son package permet-il de relier une application privée ? [À vérifier]

---

## 2. Un devis d'Erigo en face de bexio

### 2.1 Le modèle d'Erigo [Erigo]

- `quotes.positions` : tableau de postes `{cfc, designation, quantity, unit, matched_item_id, item_label, unit_price, total, confidence, source, note, edited, option, question}` (`src/quotes/positions.ts`). Au plus 300 postes (`MAX_QUOTE_POSITIONS`) et 30 options (`MAX_QUOTE_OPTIONS`). L'unité est un **texte libre**.
- Calcul (`quoteTotals`) : ligne = `round2(quantité × prix)` ; travaux = somme au centime ; rabais en % arrondi **aux 5 centimes**, ou montant au centime ; HT = travaux − rabais ; **TVA = `round05(HT × 8.1 %)`, calculée une fois sur le total** ; TTC = HT + TVA ; escompte = % du TTC arrondi aux 5 centimes, écrit sous le total sans le changer. Les options n'entrent dans le total que si le client les coche en signant.
- Un seul taux de TVA : `VAT_RATE = 0.081`, en dur.
- Ce que le devis a en propre (`pour-ce-devis.ts`) : rabais, escompte, introduction (2000 caractères), conditions (2000), validité en jours (1 à 365).
- Ce qui vient de la fiche de l'entreprise (`document.ts`) : raison sociale, adresse, IDE, validité par défaut, conditions de paiement, signataire, logo, signature d'avance.
- Le client (`clients`, `carnet.ts`) : un **seul carnet pour toute l'équipe**, champs `name`, `email`, `phone`, `address` (un seul texte), `kind`, `notes`. Le devis garde aussi `client_name`, `client_address`, `client_email`, `client_phone`, et `client_id` s'il est rattaché au carnet.
- Numéro : `AAAA-NNN` par entreprise et par année, donné **dès la création**, brouillons compris (`set_quote_number`, migration `20261031140000`).
- Le PDF (`pdf.tsx`) : une colonne CFC par ligne, le bloc « Options proposées » après les totaux, « Total sans option, TVA comprise », conditions de la fiche puis du devis, signature d'avance. La page du client regroupe les postes par CFC avec un sous-total par groupe (`cfcGroup`, `sections.tsx`).

### 2.2 MS Charpente et Couverture : ce qu'il faudra faire correspondre

Lu le 25.11.2026, en lecture seule (comptes seulement, aucune ligne de client recopiée).

| Élément | Production | Base locale |
|---|---|---|
| Prix de la bibliothèque | 151 | 151 |
| Unités du catalogue | `m2` 97, `h` 22, `m` 18, `pce` 11, `m3` 3 : **5 unités** | les mêmes |
| Codes CFC du catalogue | 9 codes, sous **2 CFC principaux** : 214 (75 prix) et 224 (76 prix) ; fiche : 214 et 224 | fiche : 214, 224, 283.4 |
| Devis | 2, tous deux non envoyés (18 et 19 postes, 2 groupes CFC chacun, unités `m`, `m2`, `pce`, 7 postes sans prix chacun, aucune option, aucun rabais ni escompte, aucune introduction ni condition propre, rattachés au carnet) | aucun |
| Fiche | validité 30 jours, conditions de paiement remplies, **IDE vide** | idem |
| Taux de TVA | un seul dans Erigo (8.1 %) | — |
| Désignation la plus longue | 295 caractères | — |

**Table de correspondance pour MS Charpente : 8 valeurs à choisir une fois**, plus les réglages.

| Sorte | Valeurs d'Erigo | Vers bexio | Nombre |
|---|---|---|---|
| Unités | `m2`, `m`, `pce`, `h`, `m3` (les variantes écrites `m²`, `m 2` ou `pièce` sont ramenées à la même) | `unit_id` (liste `GET /2.0/unit` ; une unité absente se crée par `POST /2.0/unit`, avec l'accord du patron) | 5 |
| TVA | 8.1 % | `tax_id` d'une taxe de vente active à 8.1 % (`GET /3.0/taxes?types=sales_tax&scope=active`) | 1 |
| Compte de produits | « travaux » (un seul compte pour tout, au départ) | `account_id`, de type 1 « earnings ». Lequel : à choisir par le patron ou sa fiduciaire (un compte par CFC 214 / 224 est possible plus tard) | 1 |
| Utilisateur | le compte qui relie | `user_id` (et `owner_id` d'un contact), lu par `/3.0/users/me` | 1 |
| Réglages du document | — | `language_id` (fr), `currency_id` (CHF), `bank_account_id`, `payment_type_id`, `template_slug`, `mwst_type` / `mwst_is_net` | 6 choix |

Les quatre autres entreprises ajoutent une unité, `fft` (forfait), chez FS Chauffage et Sanitaire et chez FS Plâtrerie et Peinture. Chaque entreprise aura son propre compte bexio, donc ses propres numéros (`unit_id`, `tax_id`…) : la table se refait pour chacune, avec le même écran.

### 2.3 Champ par champ

| Erigo | bexio | Comment |
|---|---|---|
| `designation` | `text` d'une `KbPositionCustom` | Tel quel. Longueur maximale chez bexio [À vérifier] (295 caractères chez MS Charpente) |
| `cfc` (colonne du PDF) | aucun champ | Mis au début du texte (« 214.1 · … »), ou porté par le groupe (ligne suivante) |
| Groupes par CFC (page du client) | `KbPositionText` (titre « CFC 214 Charpente ») + positions + `KbPositionSubtotal` ; ou `KbPositionSubposition` | Texte + sous-total : tout passe en une seule requête. Mais le sous-total de bexio est-il celui du groupe ou un cumul depuis le début ? [À vérifier]. La sous-position ne peut pas être créée avec le devis (1.3) |
| `quantity` | `amount` (texte, 6 décimales) | Tel quel |
| `unit` (texte libre) | `unit_id` | **Table** |
| `unit_price` | `unit_price` (texte, 6 décimales) | Tel quel. Un poste sans prix ne part pas (Erigo le refuse déjà à l'envoi) |
| `total` (ligne) | `position_total` (calculé) | Recalculé par bexio, à comparer |
| TVA 8.1 % | `tax_id` sur **chaque** position | **Table** (1 valeur) |
| compte de produits | `account_id` sur chaque position | **Table** (1 valeur) |
| `option` | `is_optional: true` | Existe [Doc] ; effet sur le total et le PDF [À vérifier] |
| Options cochées par le client | rien | Voir 3.4 |
| `matched_item_id` (article de la bibliothèque) | `article_id` (catalogue bexio) | **Pas de correspondance** : on envoie des lignes libres, la bibliothèque de prix n'est pas recopiée dans bexio (et n'est pas touchée) |
| `confidence`, `source`, `note`, `question`, `edited` | rien | Restent dans Erigo (jamais chez le client, déjà le cas) |
| Rabais en % | `KbPositionDiscount` `is_percentual: true` | Erigo l'arrondit aux 5 centimes, bexio calcule `discount_total` lui-même : écart possible [À vérifier]. Rabais en montant : `is_percentual: false` |
| Escompte (% et jours) | rien de dédié | Phrase dans `footer`, ou un modèle de conditions de paiement de bexio (`kb_terms_of_payment_template_id`, contenu non documenté) [À vérifier] |
| `intro_text` | `header` | Tel quel |
| `terms_text` et conditions de paiement de la fiche | `footer` | Assemblés comme sur le PDF d'Erigo |
| `validity_days` | `is_valid_until` | Calculé comme `finDeValidite` (date d'envoi + validité) |
| date du devis (jour de l'envoi) | `is_valid_from` | Tel quel |
| `title` | `title` | Tel quel |
| Chantier, lieu des travaux (`site_label`) | rien ; `delivery_address_manual` avec `delivery_address_type: 1` | L'adresse du chantier comme adresse de livraison, ou une ligne de texte. Effet sur le PDF [À vérifier] |
| Client (`client_id` ou texte) | `contact_id` | **Table** client × entreprise → contact (2.4) |
| `client_address` (un seul texte) | contact : `street_name`, `house_number`, `postcode`, `city`, `country_id` ; devis : `contact_address_manual` | Le contact se crée avec le nom et l'e-mail, et l'adresse se découpe seulement si elle se lit sans ambiguïté (« Rue 12, 1000 Lieu ») ; sinon `contact_address_manual` sur le devis, tel quel |
| `client_email`, `client_phone` | `mail`, `phone_fixed` ou `phone_mobile` | Tel quel |
| Sorte de client (`kind` : particulier, régie…) | `contact_type_id` 1 entreprise / 2 personne | Particulier → 2, sinon 1 ; pour une personne, le nom va dans `name_1` (nom de famille) et `name_2` (prénom) : coupure prénom / nom [À vérifier avec le patron] |
| `number` (2026-012) | `document_nr` | Voir 2.5 |
| Plans joints (`files`) | `POST /3.0/files` (boîte de réception de bexio, portée `file`) | Joindre un fichier à un devis : **pas documenté**. Les plans restent dans Erigo |
| Logo, signataire, signature d'avance | modèle de document bexio (`template_slug`) | Réglés dans bexio. La signature d'avance d'Erigo n'a **pas d'équivalent** dans l'API |
| Arrondi aux 5 centimes | `round_factor` de la monnaie, `total_rounding_difference` (lecture seule) | Voir 2.6 |

### 2.4 Clients : une correspondance par entreprise

Erigo a un carnet commun aux cinq entreprises ; bexio, un compte par entreprise. Une fiche du carnet donnera donc jusqu'à cinq contacts bexio, un par entreprise reliée. Un devis dont le client n'est qu'un texte (`client_id` vide) devra d'abord être rattaché au carnet (le geste existe : `rattacherAuCarnet`). Sinon, impossible de savoir s'il s'agit d'un client déjà connu, et on risque des doublons dans bexio.

### 2.5 Numérotation

| Choix | Effet |
|---|---|
| **A. bexio numérote** (numérotation automatique, réglage par défaut) | bexio donne « AN-00012 » à la création. Erigo le garde et le montre au client à la place de « 2026-012 ». Erigo numérote aussi ses brouillons : les numéros d'Erigo ont des trous, ceux de bexio non (seuls les devis poussés en reçoivent un). bexio donne-t-il le numéro dès le brouillon, et un brouillon supprimé laisse-t-il un trou ? [À vérifier] |
| B. Erigo numérote | La numérotation automatique des devis est coupée dans bexio. Erigo envoie `document_nr` = « 2026-012 », et le numéro reste le même partout. Les numéros dans bexio ont alors les trous d'Erigo |

**Ma recommandation : A.** C'est la raison même de son choix (« fiable et facilement traçable »), et c'est ce qu'il a décidé (« un seul numéro », le numéro bexio). Le numéro d'Erigo reste visible dans l'application, comme repère interne.

### 2.6 Où les totaux peuvent différer d'un centime

| Endroit | Erigo | bexio (ce que dit la doc) | Risque |
|---|---|---|---|
| Ligne | `round2(q × p)` | `position_total` donné à 6 décimales (« 17.800000 ») | Arrondi de la ligne : [À vérifier] |
| TVA | une fois, sur le HT, arrondie aux 5 centimes | par taux (`taxs`), `total_taxes` donné à 4 décimales (« 1.3706 ») | Calcul ligne par ligne ou sur le total, et arrondi : [À vérifier] |
| Total TTC | HT + TVA, donc **un multiple de 5 centimes seulement si le HT en est un** | arrondi par le `round_factor` de la monnaie (0.05 pour arrondir aux 5 centimes), écart dans `total_rounding_difference` (« -0.02 » dans l'exemple) | **Écart probable et fréquent** si le franc de MS Charpente est réglé à 0.05. Exemple Erigo : HT 1'234.57 → TVA 100.00 → TTC 1'334.57 ; arrondi aux 5 centimes, ce TTC deviendrait 1'334.55 |
| Rabais en % | arrondi aux 5 centimes | `discount_total` calculé | [À vérifier] |
| Escompte | calculé par Erigo | pas dans l'API | Écrit en texte : rien à comparer |

**Comment le voir avant d'envoyer.** La création d'un devis rend le devis complet, avec `total_net`, `total_taxes` et `total` [Doc]. Erigo compare, sans requête de plus :

1. `total_net` de bexio et le HT d'Erigo ;
2. `total` de bexio et le TTC d'Erigo (au centime : `|a − b| < 0.005`).

S'ils diffèrent : le devis reste **en brouillon dans bexio**. Erigo n'émet pas, n'envoie pas et ne marque rien. Il dit : « bexio calcule CHF 1'334.55 TTC, Erigo CHF 1'334.57. Rien n'est parti. » Et l'écart est noté. Le premier lot d'écriture (lot 3) mesurera la règle de bexio sur de vrais montants. Ensuite, deux remèdes, qu'il appartient au patron de choisir (section 9) : régler le franc de bexio au centime (`round_factor` 0.01), ou faire calculer Erigo comme bexio pour les entreprises reliées (ce qui change des montants que voit le client).

---

## 3. Ce que la décision n° 1 change dans Erigo

### 3.1 Aujourd'hui [Erigo]

- `send.ts` : Erigo fabrique son PDF (`buildQuotePdf`) à la date de l'envoi, le réserve avec l'e-mail (`envoi-reserve.ts` : un seul e-mail même pour deux appuis, « Envoi à confirmer » si l'issue est incertaine), l'envoie par la boîte de l'entreprise avec un lien d'acceptation propre à cet envoi, puis **garde ce PDF** (`storeSentPdf`). Le client en ligne et la preuve d'acceptation utilisent ce PDF-là.
- `accept.ts` : le client signe sur `/devis/accepter/[token]`, coche des options. La base écrit la preuve (`accept_quote_signed` : signature, empreinte SHA-256 du PDF envoyé, IP et navigateur hachés). Puis vient la confirmation au client avec le PDF accepté en pièce jointe.
- `corriger-envoye.ts` : un devis envoyé et pas signé se corrige puis repart **avec le même numéro**. L'ancien lien dit qu'une nouvelle version a été envoyée.
- `copie.ts` : un devis signé est verrouillé ; pour le changer, on en fait une copie, qui reçoit un nouveau numéro.
- `abandon.ts` : un devis envoyé s'abandonne (classé perdu) ; « Le remettre en cours » le fait revenir.
- `papier.ts` : « signé sur papier » verrouille comme une signature en ligne.
- `relance.ts` : relances préparées, envoyées par Erigo après validation, avec le lien.
- `pdf-signe.ts` : l'équipe relit le PDF signé, jamais refait.

### 3.2 Avec bexio comme document officiel

| Moment | Ce que fait Erigo | Appels bexio |
|---|---|---|
| « Envoyer dans bexio » (brouillon) | Crée ou retrouve le contact, crée le devis en brouillon avec ses positions, compare les totaux, montre le PDF de bexio à l'écran (si bexio le rend pour un brouillon) | 1 à 3 |
| « Envoyer au client » | Émet le devis dans bexio, lit le PDF émis, l'envoie par **la boîte de l'entreprise, comme aujourd'hui**, avec le lien d'acceptation d'Erigo et le PDF bexio joint, garde **ce PDF** (`storeSentPdf`), puis marque le devis « envoyé » dans bexio | 3 |
| Le client ouvre sa page | Numéro bexio en titre, « Télécharger le PDF » donne le PDF bexio gardé | 0 |
| Il signe en ligne | Preuve comme aujourd'hui, mais l'empreinte est celle du PDF bexio ; puis `accept` dans bexio (en tâche de fond, avec une reprise en cas d'échec) | 1 (+ voir 3.4) |
| Signé sur papier | `accept` dans bexio | 1 |
| Abandonné | `reject` dans bexio | 1 |
| Remis en cours | `reissue` dans bexio | 1 |
| Relance | Comme aujourd'hui, avec le numéro bexio dans l'objet et le texte | 0 |

Pourquoi Erigo envoie l'e-mail lui-même plutôt que par `v2SendQuote` : l'e-mail de bexio impose son propre lien (« [Network Link] », son espace client), qui ferait concurrence à la signature en ligne d'Erigo. Il part aussi de bexio, et non de la boîte de l'entreprise. Erigo garde la réservation contre le double envoi et la validation humaine.

### 3.3 Correction d'un devis déjà envoyé

L'API permet de remettre en brouillon (`revertIssue`), de modifier l'en-tête (`v2EditQuote`) et de modifier, supprimer ou ajouter des positions **une par une**. Elle ne permet pas de remplacer toutes les positions d'un coup [Doc].

| Façon | Numéro | Appels | Remarque |
|---|---|---|---|
| **a. Même devis bexio** : `revertIssue`, supprimer les anciennes positions, recréer les nouvelles, `issue` | inchangé (comme la règle d'Erigo, « même numéro ») | 2 + n (anciennes) + n (nouvelles) : environ 40 pour les devis de MS Charpente (18 et 19 postes) | Permis sur un devis déjà « marqué envoyé » ? [À vérifier] ; limite de débit à mesurer |
| b. Nouveau devis bexio, l'ancien refusé ou supprimé | **nouveau numéro** | 3 à 4 | Plus simple, mais contraire à « même numéro » ; un devis émis peut-il être supprimé ? [À vérifier] |

Recommandation : **a**, si l'essai montre que bexio l'accepte ; sinon **b**, présentée au patron, car le client recevrait un autre numéro.

### 3.4 Devis signé, et options choisies

- Un devis signé reste verrouillé dans Erigo ; dans bexio il passe « accepté » (statut 3).
- **Options cochées** : bexio ne sait pas ce que le client a coché. Deux façons, toutes deux [À vérifier] : (1) avant `accept`, remettre en brouillon, passer `is_optional: false` sur les options choisies, réémettre et accepter (le total de bexio devient celui qui a été signé, mais le PDF de bexio n'est plus celui que le client a signé : la preuve garde le PDF envoyé) ; (2) laisser le devis tel quel et, à la facture, passer la liste des positions, options choisies comprises (`v2CreateInvoiceFromQuote`), si bexio accepte une position optionnelle à cet endroit. Recommandation : décider après l'essai ; MS Charpente n'a aucune option aujourd'hui.
- La copie d'un devis signé (`copie.ts`) reste dans Erigo. Elle ne crée rien dans bexio tant qu'on ne l'y envoie pas.

### 3.5 Ce qui changerait aux yeux du client (règle n° 4 : à montrer au patron avant tout)

| # | Ce que voit le client | Aujourd'hui | Avec bexio |
|---|---|---|---|
| 1 | Numéro du devis (e-mail, objet, PDF, page en ligne, relances, confirmation) | « 2026-012 » | « AN-00012 » (format réglé dans bexio), sauf choix B (2.5) |
| 2 | PDF joint à l'e-mail | PDF d'Erigo | PDF de bexio : mise en page, polices, logo et pied de page du modèle bexio |
| 3 | Colonne CFC | une colonne | n'existe pas : code dans le texte de la ligne, ou titres de groupe |
| 4 | Options | bloc « Options proposées » après les totaux, « Total sans option » | forme de bexio pour `is_optional` [À vérifier] |
| 5 | Rabais, escompte | lignes d'Erigo (« Le rabais de 5 % s'applique aussi aux options choisies ») | ligne de rabais de bexio ; escompte en texte de pied |
| 6 | Signature d'avance du signataire | image sur le PDF | absente (sauf si le modèle bexio en a une) |
| 7 | Totaux | règle d'Erigo | règle de bexio : identiques au centime, sinon rien ne part (2.6) |
| 8 | Page en ligne (`.vitrine`) | numéro et PDF d'Erigo | numéro bexio et PDF bexio ; la page elle-même ne change pas |
| 9 | Nom du fichier | « Devis 2026-012 - Entreprise - Chantier.pdf » | le même modèle avec le numéro bexio, ou le nom de bexio (« document-00005.pdf ») |
| 10 | Confirmation après signature | PDF d'Erigo joint | PDF bexio joint |
| 11 | Export Excel du devis | numéro d'Erigo | à décider : le numéro bexio aussi |
| 12 | Facture (nouveau) | rien | PDF de facture bexio, avec le bulletin QR si bexio l'y met |

---

## 4. La liaison et les secrets

### 4.1 OAuth ou jeton personnel

| | Jeton personnel (PAT) | OAuth « Se connecter avec bexio » |
|---|---|---|
| Durée | 60 jours, puis à recréer à la main | Rafraîchi par Erigo ; tombe seulement si personne ne s'en sert pendant un an, ou si la liaison est retirée |
| Droits | tous, sans choix | seulement les portées demandées (1.2) |
| Partage | « strictly intended for personal use and should never be shared with anyone else » | prévu pour une application |
| Usage proposé | aucun dans Erigo. Au plus, le patron peut l'utiliser seul pour regarder son compte | **liaison courante** |

Une liaison qui expire tous les 60 jours n'est pas acceptable pour l'usage courant (comme la clé Anthropic qui a expiré). **Recommandation : OAuth dès le premier lot.** Il faut de toute façon créer l'application ; le jeton personnel n'apporte rien de plus.

### 4.2 Qui fait quoi

| Étape | Qui | Remarque |
|---|---|---|
| Avoir un compte bexio pour MS Charpente, avec un package qui permet l'API | le patron | 1.4, point 3 |
| Créer l'application « Erigo » sur `developer.bexio.com`, avec son propre compte bexio, accepter les conditions, déclarer les adresses de retour (production, et une seconde application pour le local, comme le conseille bexio) | **le patron lui-même** | jamais nous à sa place ; une seule application suffit pour les cinq entreprises |
| Lire le Client ID et le Client Secret, les saisir sur Netlify (`BEXIO_CLIENT_ID`, `BEXIO_CLIENT_SECRET`) et, pour l'application locale, dans `.env.local` | le patron | jamais dans le code, les commits ou les rapports |
| « Relier à bexio » sur la fiche de l'entreprise, se connecter à bexio, choisir MS Charpente si son compte en a plusieurs, accepter | le patron (ou un utilisateur bexio de MS Charpente ayant les droits devis, factures, contacts) | l'API agit ensuite **avec les droits de cet utilisateur** |
| Choisir les correspondances (2.2) | le patron | sur un écran d'Erigo |

Adresse de retour proposée : `https://<adresse de l'application>/entreprises/bexio/retour` (à fixer au lot 1). Variables à documenter dans `.env.example` et `docs/deploiement.md` au lot 1 : `BEXIO_CLIENT_ID`, `BEXIO_CLIENT_SECRET`, et l'adresse de retour si elle n'est pas déduite de l'adresse de l'application. `ENCRYPTION_KEY` existe déjà.

### 4.3 Où vivent les jetons

Erigo chiffre déjà les mots de passe d'envoi des e-mails par entreprise : table `company_mail_settings`, colonne `password_encrypted`, chiffrée en AES-256-GCM par `encryptSecret` / `decryptSecret` (`src/lib/crypto.ts`, clé `ENCRYPTION_KEY`), RLS active **sans aucune politique** (seule la clé de service la lit), jamais renvoyée au navigateur (migration `20261028180000_mail_sending.sql`). La liaison bexio suit exactement ce modèle : une ligne par entreprise, jetons chiffrés, lus seulement par le serveur.

### 4.4 Une liaison par entreprise

La connexion se fait avec l'utilisateur bexio connecté à une entreprise ; `company_profile` rend son `company_id` [Doc]. Erigo garde ce `company_id` et refuse de relier une entreprise d'Erigo à une entreprise bexio déjà reliée à une autre. Cela évite d'écrire les devis de MS Charpente dans la comptabilité d'une autre entreprise du groupe.

### 4.5 Quand la liaison tombe

- Signes : le rafraîchissement est refusé (réponse `invalid_grant` du serveur d'autorisation, [À vérifier]), ou une requête rend 401.
- Erigo note `broken_at` et la raison, n'essaie plus, et dit en clair sur la fiche de l'entreprise et sur le devis : « La liaison avec bexio de MS Charpente est coupée. Reliez-la à nouveau (Entreprises › MS Charpente › bexio). Rien n'a été envoyé. »
- Rien ne se perd : les devis restent dans Erigo ; un « Envoyer dans bexio » en attente repart après la nouvelle liaison.
- Pour que la liaison ne s'endorme pas (un an sans rafraîchissement), la tâche de relecture (5.3) rafraîchit au moins une fois par jour.
- Deux processus ne doivent pas rafraîchir en même temps (le nouveau jeton remplace l'ancien) : un verrou en base (`refreshing_since`, posé et retiré par une écriture conditionnelle).

---

## 5. Le fonctionnement

### 5.1 Le geste « Envoyer dans bexio »

Appels pour un devis de MS Charpente (moins de 150 postes), liaison déjà faite :

| Étape | Appels |
|---|---|
| Rafraîchir le jeton s'il a expiré | 0 ou 1 (serveur d'autorisation) |
| Contact : déjà connu → 0 ; sinon chercher (par e-mail) puis créer | 0, 1 ou 2 |
| Créer le devis avec ses positions (la réponse porte les totaux) | 1 |
| PDF du brouillon pour l'écran | 1 |
| **Total « Envoyer dans bexio »** | **2 à 5** |
| « Envoyer au client » : émettre, PDF émis, marquer envoyé | 3 (+ l'e-mail par la boîte de l'entreprise) |
| Devis de plus de 150 postes (Erigo en permet 300) | + 1 appel par poste au-delà de 150 |

Le temps d'un appel n'est pas documenté. Le lot 1 le mesurera sur les lectures. Une action serveur est coupée vers 26 s, une fonction de fond (`netlify/functions/jobs-background.mts`) à 15 min.

**Recommandation : une tâche de fond** (table `jobs`, nouvelle sorte `bexio`, lancée comme les autres tâches avec `JOB_SECRET`). Elle gère sans risque les 429 (attendre `RateLimit-Reset`), les devis longs et les reprises. L'écran montre « En cours dans bexio… » avec la même façon de suivre une tâche que la lecture des plans. Si les mesures du lot 1 le permettent, « Envoyer au client » (3 appels) peut rester une action directe, car l'e-mail doit partir dans le même geste ; sinon, il passe aussi en tâche de fond, avec « Envoi à confirmer » comme aujourd'hui.

### 5.2 Ne jamais créer deux fois

| Objet | Clé | Reprise après une coupure |
|---|---|---|
| Devis | Avant l'appel, Erigo écrit une ligne `quote_bexio` avec un repère unique (`erigo:<id du devis>:v<version>`) et l'heure de début (réservation, comme `quote_send_reservations`). Il envoie ce repère dans `api_reference` | Si l'issue est inconnue (coupure, délai) : `GET /2.0/kb_offer?order_by=id_desc&limit=50` et recherche du repère dans `api_reference` (1 appel ; la recherche ne sait pas filtrer sur ce champ). Trouvé : on garde son `id`. Absent : on recrée |
| Facture | Même repère dans `api_reference` | `POST /2.0/kb_invoice/search` sur `api_reference` (documenté) |
| Contact | La table client × entreprise → contact, écrite **dès** la réponse | Sans `api_reference`, chercher par `mail` (critère `=`) ; un seul trouvé → on le relie ; plusieurs → on demande au patron de choisir, jamais de création d'office |
| Émettre, accepter, refuser | Statut lu avant (`kb_item_status_id`) | Ces gestes exigent un statut de départ précis : relire le statut, puis rejouer seulement si nécessaire |

Une version d'Erigo ne donne jamais deux devis bexio : l'unicité du repère est garantie par la base (`unique`).

### 5.3 Relire les statuts sans webhook

- **Quand** : une fonction planifiée (limitée à 30 s, comme `daily.mts`) lance une tâche de fond `bexio_statuts`. Fréquence à fixer (par exemple toutes les heures en journée), plus une relecture à la demande sur la page d'un devis (« Relire dans bexio »).
- **Combien d'appels** : par entreprise reliée, `POST /2.0/kb_offer/search` et `POST /2.0/kb_invoice/search` sur `updated_at > dernière relecture`, soit **2 appels par entreprise et par passage** (10 pour cinq entreprises). Les paiements : `total_received_payments` et le statut sont déjà dans la facture, donc 0 appel de plus ; la liste des paiements seulement pour une facture qui a changé. Le rafraîchissement du jeton y passe aussi. Que `updated_at` change aussi quand un paiement arrive : [À vérifier].
- **Ce qui est écrit** : les statuts et montants lus, dans les tables bexio (5.5), par la clé de service, en petites écritures par clé primaire.
- **Charge réelle sur les écrans** : avant le lot, aucune lecture bexio. Après : la page d'un devis lit **une ligne** de `quote_bexio` par sa clé (un `select` simple, **pas un `rpc`**) ; les listes, l'accueil, le Suivi et Chantiers : **0 lecture de plus**, et le nombre de `rpc` par chargement reste le même. Montrer « payé » dans les listes viendrait plus tard. Ce serait un changement des `rpc` de liste, à compter avant et après comme le veut `CLAUDE.md`.
- Ce que la relecture peut changer dans Erigo : un devis accepté ou refusé **dans bexio**, sans passer par Erigo, est seulement **signalé** (« Accepté dans bexio le … : le noter signé ? »). Erigo ne le classe jamais tout seul. C'est le sens unique recommandé (Erigo écrit, bexio est relu pour information).

### 5.4 Les erreurs en français simple

| bexio | Ce qu'Erigo dit |
|---|---|
| 401 | « La liaison avec bexio est coupée : reliez MS Charpente à nouveau. Rien n'a été envoyé. » |
| 403 | « Votre utilisateur bexio n'a pas le droit de créer des devis (réglages des utilisateurs de bexio). Rien n'a été envoyé. » |
| 404 | « Ce devis n'existe plus dans bexio (supprimé là-bas ?). Le renvoyer dans bexio ? » |
| 422 | « bexio refuse le devis : » + le `message` de bexio, traduit si c'est un cas connu (unité, taxe ou compte inconnu → « l'unité « m2 » n'a pas de correspondance dans bexio ») |
| 429 | rien à l'écran : la tâche attend `RateLimit-Reset` et reprend ; au-delà de trois essais, « bexio est très sollicité : réessayez plus tard. » |
| 500, 503 | « bexio ne répond pas (maintenance ?). Rien n'a été envoyé ; réessayez plus tard. » (état sur `https://www.bexio-status.com/`) |
| Totaux différents | 2.6 |

### 5.5 Ce qui est écrit en base (définitions, sans migration)

La migration sera écrite par l'agent `base-de-donnees` au lot qui en a besoin. Toutes ces tables : RLS active ; `company_bexio_links` **sans aucune politique** (comme `company_mail_settings`) ; les autres lisibles par l'équipe pour les entreprises de son groupe, écrites seulement par la clé de service. Des tables à part plutôt que des colonnes de `quotes` : les déclencheurs de `quotes` verrouillent un devis signé (refus YZ010), et la relecture des statuts doit pouvoir écrire sur un devis signé sans y toucher.

```sql
-- Liaison d'une entreprise d'Erigo avec son compte bexio (une par entreprise).
create table public.company_bexio_links (
  company_id uuid primary key references public.companies (id) on delete cascade,
  bexio_company_id text not null unique,          -- claim company_id (portée company_profile)
  bexio_company_name text,
  bexio_user_id integer not null,                 -- /3.0/users/me : user_id et owner_id
  scopes text not null,
  refresh_token_encrypted text not null,          -- encryptSecret (AES-256-GCM, ENCRYPTION_KEY)
  access_token_encrypted text,
  access_expires_at timestamptz,
  refreshing_since timestamptz,                   -- verrou du rafraîchissement
  reglages jsonb not null default '{}'::jsonb,    -- language_id, currency_id, bank_account_id, payment_type_id,
                                                  -- template_slug, mwst_type, mwst_is_net, round_factor lu
  connected_by uuid references auth.users (id) on delete set null,
  connected_at timestamptz not null default now(),
  last_ok_at timestamptz,
  last_polled_at timestamptz,                     -- dernière relecture des statuts
  broken_at timestamptz,
  broken_reason text,
  updated_at timestamptz not null default now()
);

-- Correspondances choisies par le patron : unités, TVA, compte de produits.
create table public.bexio_correspondances (
  company_id uuid not null references public.companies (id) on delete cascade,
  sorte text not null check (sorte in ('unite', 'tva', 'compte')),
  valeur_erigo text not null,                     -- 'm2', '8.1', 'travaux'
  bexio_id integer not null,
  bexio_libelle text,
  updated_at timestamptz not null default now(),
  primary key (company_id, sorte, valeur_erigo)
);

-- Client du carnet ↔ contact bexio, par entreprise.
create table public.bexio_contacts (
  client_id uuid not null references public.clients (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  bexio_contact_id integer not null,
  synced_at timestamptz not null default now(),
  primary key (client_id, company_id),
  unique (company_id, bexio_contact_id)
);

-- Devis d'Erigo ↔ devis bexio.
create table public.quote_bexio (
  quote_id uuid primary key references public.quotes (id) on delete restrict,
  company_id uuid not null references public.companies (id),
  repere text not null unique,                    -- 'erigo:<quote_id>:v<version>', écrit dans api_reference
  version integer not null,                       -- version d'Erigo poussée
  etat text not null check (etat in ('en_cours', 'brouillon', 'emis', 'envoye', 'accepte', 'refuse', 'ecart', 'erreur')),
  bexio_quote_id integer,                         -- null tant que la création n'est pas confirmée
  bexio_number text,                              -- document_nr
  bexio_status_id integer,                        -- kb_item_status_id lu : 1, 2, 3, 4
  net_erigo numeric(12, 2) not null,
  gross_erigo numeric(12, 2) not null,
  net_bexio numeric(12, 2),
  gross_bexio numeric(12, 2),
  pdf_sha256 text,                                -- PDF bexio envoyé au client
  started_at timestamptz,                         -- réservation pendant un appel
  pushed_at timestamptz,
  issued_at timestamptz,
  marked_sent_at timestamptz,
  decided_in_bexio_at timestamptz,                -- accepté ou refusé vu à la relecture
  last_error text,
  updated_at timestamptz not null default now(),
  unique (company_id, bexio_quote_id)
);

-- Factures créées dans bexio depuis un devis (lot des factures).
create table public.invoice_bexio (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes (id) on delete restrict,
  company_id uuid not null references public.companies (id),
  sorte text not null check (sorte in ('acompte', 'partielle', 'finale')),
  repere text not null unique,                    -- api_reference
  bexio_invoice_id integer,
  bexio_number text,
  bexio_status_id integer,                        -- 7, 8, 9, 16, 19, 31
  total numeric(12, 2),
  received numeric(12, 2),                        -- total_received_payments
  remaining numeric(12, 2),                       -- total_remaining_payments
  issued_at timestamptz,
  sent_at timestamptz,
  paid_at timestamptz,
  started_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now(),
  unique (company_id, bexio_invoice_id)
);
```

Aucune de ces tables ne touche `price_items`, les fonctions de note ni `lots_cfc_of` : pas de `notes_recalculer` à prévoir. Le test `supabase/tests/notes_en_table.sql` passera quand même avec la migration, comme pour tout lot qui touche la base.

---

## 6. Les factures

- La facture se crée **dans bexio depuis le devis accepté** : `POST /2.0/kb_offer/{id}/invoice` (sans corps : toutes les positions). Puis on l'émet (`issue`), on lit son PDF, Erigo l'envoie par la boîte de l'entreprise après validation, et on la marque envoyée (`mark_as_sent`). Les paiements se lisent à la relecture (5.3).
- Le geste prévu au plan, « Le client a accepté ce devis », devient le déclencheur : un devis signé (en ligne, sur papier, ou par ce geste) propose « Faire la facture dans bexio ».
- **Facture d'acompte** : rien de prévu dans l'API (1.4). Façons possibles, toutes [À vérifier], dont la bonne est **à faire valider par la fiduciaire** :

| Façon | Comment | Remarque |
|---|---|---|
| a. Facture d'acompte séparée | `POST /2.0/kb_invoice` avec une ligne « Acompte 30 % selon devis AN-00012 », même compte et même TVA | Puis, à la facture finale depuis le devis, une ligne négative « Acompte déjà facturé (RE-…) » : un prix négatif est-il accepté ? |
| b. Rabais à la place de la ligne négative | `KbPositionDiscount` de montant fixe sur la facture finale | Plus simple, mais un acompte n'est pas un rabais : question pour la fiduciaire |
| c. Facture partielle | Depuis le devis, avec une partie des positions et des quantités | Facture du travail fait, pas un acompte en % ; `amount` déclaré entier (gênant pour 12.5 m²) |
| d. Fonction d'acompte de l'écran de bexio | Si elle existe, la faire à la main dans bexio | Hors de l'API |

---

## 7. Risques, et ce qu'on ne sait pas

### 7.1 Vérifications qui ne lisent que

Avec la liaison OAuth de MS Charpente (lot 1), dans cet ordre :

1. Liaison : la réponse du jeton (`expires_in`, présence d'un jeton de rafraîchissement, portées accordées) ; le `company_id` reçu.
2. Rafraîchissement : un nouveau jeton de rafraîchissement est-il donné à chaque fois ?
3. Portées : `general` est-elle nécessaire pour les unités et les utilisateurs ? Les taxes et les comptes se lisent-ils sans portée particulière ?
4. Limite de débit : `RateLimit-Limit` lu sur chaque réponse, temps de chaque appel.
5. Listes : unités, taxes de vente actives (une à 8.1 % ?), comptes de produits, langues, monnaies (**`round_factor` du franc**), comptes bancaires (QR-IBAN ?), modèles, réglages des documents (**numérotation automatique, format, décimales**).
6. Droits de l'utilisateur relié (`/3.0/permissions`).
7. Package : l'API répond-elle avec le package de MS Charpente ?

### 7.2 Vérifications qui écrivent dans bexio (accord du patron pour chacune)

Elles se font sur **un compte d'essai bexio** (30 jours, rien dans la vraie comptabilité) si le patron en ouvre un, **sinon** sur le compte de MS Charpente, avec un contact « [Essai] » clairement marqué, supprimé à la fin (et le devis aussi). Une facture, même en brouillon, entre dans la comptabilité : **seulement sur le compte d'essai**.

| # | Vérification | Écrit | Se défait ? |
|---|---|---|---|
| 1 | Créer le contact « [Essai] » | un contact | `DELETE /2.0/contact/{id}` : effacé ou archivé ? |
| 2 | Créer un devis brouillon de 3 lignes, une option, un rabais en %, un titre de groupe + sous-total ; montants choisis pour piéger les arrondis (HT pas multiple de 5 centimes) | un devis brouillon | `DELETE /2.0/kb_offer/{id}` ; trou dans la numérotation ? |
| 3 | Comparer les totaux rendus à ceux d'Erigo ; voir l'effet d'`is_optional` et du sous-total | — | — |
| 4 | PDF du brouillon ; PDF après `issue` : **le montrer au patron** à côté du PDF d'Erigo | émission | `revertIssue` |
| 5 | `mark_as_sent`, puis `revertIssue` et modification des positions : permis ? | statut | — |
| 6 | `accept`, `reissue`, `reject` | statuts | `reissue` |
| 7 | Champs réellement obligatoires (réponse 422 sans eux) ; longueur maximale du texte d'une ligne ; prix négatif | — | — |
| 8 | **Compte d'essai seulement** : facture depuis le devis, émission, PDF (bulletin QR ?), un paiement saisi à la main dans bexio, relecture (`updated_at` bouge-t-il ?) | facture, paiement | `cancel`, `DELETE` |
| 9 | Tout supprimer, vérifier qu'il ne reste rien | — | — |

### 7.3 Ce que je n'ai pas pu lire

- Le PDF des conditions de la marketplace (`bexio_marketplace_agb_EN.pdf`, section 4.4 sur l'usage commercial) : téléchargé, mais son texte n'a pas pu être extrait (pas d'outil PDF sur la machine). Il faudra le lire avant de créer l'application.
- Le portail `developer.bexio.com` (il faut un compte).
- L'aide de bexio sur les options, les factures d'acompte et la numérotation (`help.bexio.com`) : pas lue.
- Tout ce qui est marqué [À vérifier] plus haut.

### 7.4 Risques

| Risque | Parade |
|---|---|
| Totaux différents d'un centime | Comparaison avant tout envoi, refus net (2.6) |
| Doublon de client ou de devis | Repère, réservation, tables de correspondance (5.2) |
| Écriture dans la mauvaise comptabilité | Une liaison par entreprise, `company_id` de bexio unique (4.4) |
| Liaison coupée en silence | Relecture quotidienne, message clair, rien de perdu (4.5) |
| Changement de l'API sans préavis (champs ajoutés) | Lire les réponses sans exiger leur forme exacte ; abonnement aux nouvelles des développeurs (lien sur la page) |
| PDF bexio différent de ce que le patron attend | Le montrer avant le lot 5 ; c'est la règle n° 4 |
| Devis de plus de 150 postes | Positions ajoutées une par une, en tâche de fond |
| Un geste fait dans bexio (accepter là-bas) | Signalé, jamais appliqué d'office (5.3) |

---

## 8. Découpage en lots

Chaque lot part de `main`, sur sa branche, et passe par le vérificateur et le relecteur.

| Lot | Contenu | Ce qu'il prouve | Ce qu'il demande au patron | Ce que voit le client |
|---|---|---|---|---|
| **0** | Préalables, sans code : compte bexio de MS Charpente et package ; lecture des conditions de la marketplace ; création de l'application sur `developer.bexio.com` ; `BEXIO_CLIENT_ID` / `BEXIO_CLIENT_SECRET` saisis sur Netlify et dans `.env.local` ; décider d'ouvrir ou non un compte d'essai | que l'API est ouverte pour lui | tout ce lot | rien |
| **1** | **Relier MS Charpente** (OAuth, jetons chiffrés, rafraîchissement, verrou, « liaison coupée ») et **lire** ses listes : unités, taxes, comptes, utilisateur, langues, monnaie, comptes bancaires, modèles, réglages des documents. Écran sur la fiche de l'entreprise : « Relié à bexio : MS Charpente » et ce qui a été lu. Mesure des temps et de la limite de débit. Migration : `company_bexio_links` | la liaison durable, les portées, les vérifications 7.1 | le clic « Relier » et l'accord dans bexio | rien |
| **2** | **Correspondances** : écran pour faire correspondre les 5 unités, la TVA 8.1 %, le compte de produits et les réglages (2.2). Migration : `bexio_correspondances` | qu'un devis de MS Charpente peut se traduire entièrement | ses choix, avec sa fiduciaire pour le compte | rien |
| **3** | **Premier essai d'écriture** (7.2, n° 1 à 7, puis 9), sur le compte d'essai ou avec un contact « [Essai] », tout supprimé à la fin. Écrit par un script local lancé sous les yeux du patron, pas par l'application | les totaux, les options, les groupes, la numérotation, le PDF | son accord pour chaque écriture ; il regarde le PDF bexio | rien |
| **4** | **« Envoyer dans bexio »** en brouillon, pour les vrais devis de MS Charpente : contact, devis, comparaison des totaux, PDF à l'écran, reprise après coupure, erreurs en clair. Tâche de fond `bexio`. Migrations : `bexio_contacts`, `quote_bexio` | le geste, sans doublon | son geste, devis par devis | rien (brouillon dans bexio) |
| **5** | **Le PDF bexio part chez le client** (décision n° 1) : « Envoyer au client » émet, lit le PDF, l'envoie par la boîte de l'entreprise avec le lien d'Erigo, garde ce PDF, marque envoyé ; numéro bexio sur la page en ligne, dans l'e-mail et les relances | le document officiel unique | **accord sur les 12 changements de 3.5**, avant / après montrés | **oui** : numéro, PDF, nom du fichier |
| **6** | **Les suites d'un devis** reportées dans bexio : signé en ligne ou sur papier → `accept` ; abandonné → `reject` ; remis en cours → `reissue` ; corrigé après envoi (3.3) ; options choisies (3.4) | que bexio suit Erigo | la façon de corriger (même numéro ou non), le traitement des options | la confirmation avec le PDF bexio |
| **7** | **Relecture des statuts** : tâche planifiée, 2 appels par entreprise, état sur la page du devis, signalement d'un geste fait dans bexio. Compte des lectures avant / après | le sens unique sans webhook | la fréquence | rien |
| **8** | **Factures** depuis le devis signé : créer, émettre, PDF, envoyer après validation, paiements relus. Migration : `invoice_bexio` | facturation et suivi des paiements | accord sur l'e-mail de facture | **oui** : la facture bexio |
| **9** | **Facture d'acompte**, selon la façon validée (section 6) | l'acompte | la façon, avec sa fiduciaire | **oui** |
| **10** | **Les quatre autres entreprises** | — | relier chacune (son compte bexio, son clic) et choisir ses correspondances | comme MS Charpente |

**Pour les quatre autres entreprises (lot 10) : rien à reprogrammer.** Le code est le même, et une seule application bexio sert pour toutes. À refaire pour chacune : son compte bexio (et son package), la liaison (un clic et l'accord d'un utilisateur de cette entreprise), ses correspondances (ses numéros d'unités, de taxe et de compte sont propres à son compte ; `fft` en plus chez FS Chauffage et Sanitaire et FS Plâtrerie et Peinture ; Uniform n'a pas encore de prix), ses réglages de document et un coup d'œil à son PDF bexio. Ses contacts bexio se créent au fil des devis : un client du carnet commun reçoit un contact dans chaque compte où on lui envoie un devis.

---

## 9. Décisions qui restent au patron

| # | Question, en mots simples | Ma recommandation |
|---|---|---|
| 1 | Quel numéro voit le client : celui de bexio (« AN-00012 ») ou celui d'Erigo (« 2026-012 ») recopié dans bexio ? | Celui de bexio |
| 2 | Si bexio et Erigo ne tombent pas sur le même total : régler bexio au centime, ou faire calculer Erigo comme bexio (ce qui change certains montants chez le client) ? | Décider après l'essai du lot 3, chiffres à l'appui |
| 3 | Le PDF bexio remplace celui d'Erigo chez le client : la colonne CFC, le bloc des options et la signature d'avance changent ou disparaissent. D'accord, après avoir vu un vrai PDF bexio ? | Le regarder au lot 3, décider au lot 5 |
| 4 | Qui envoie l'e-mail au client : Erigo (votre boîte, le lien pour signer en ligne) ou bexio (son propre lien) ? | Erigo |
| 5 | Les essais qui écrivent : sur un compte d'essai bexio de 30 jours, ou sur le compte de MS Charpente avec un client « [Essai] » supprimé ensuite ? | Compte d'essai (obligatoire pour la facture d'essai) |
| 6 | Quel compte de produits pour les travaux de MS Charpente ? | À voir avec la fiduciaire ; un seul compte au départ |
| 7 | Corriger un devis déjà envoyé : même numéro bexio (plus d'appels) ou nouveau numéro ? | Même numéro, si bexio le permet |
| 8 | Un devis accepté directement dans bexio : Erigo le signale seulement, ou le note signé tout seul ? | Le signaler seulement |
| 9 | La facture d'acompte : quelle façon (section 6) ? | Demander à la fiduciaire |
| 10 | À quelle fréquence relire les statuts dans bexio ? | Toutes les heures en journée, et « Relire » sur la page du devis |
