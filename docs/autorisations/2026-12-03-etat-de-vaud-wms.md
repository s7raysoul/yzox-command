# État de Vaud : utilisation du WMS pendant la panne du serveur (3.12.2026)

**Ce que c'est** : la réponse de l'État de Vaud au message du patron du 3.12.2026 (envoyé à `info.diffusion@vd.ch`, copie `info.camac@vd.ch`), qui demandait pourquoi l'adresse REST de la couche « demandes de permis de construire » ne répondait plus depuis le 1.12.2026 et quel accès utiliser.

**Texte collé par le patron dans la conversation, le 3.12.2026 au soir** (salutation sans le nom ; l'expéditeur et son service ne sont pas dans le texte collé) :

> Bonjour Monsieur […],
>
> nous avons des probleme avec le serveur et pouvez donc utiliser sans autres le wms .
>
> Meilleures salutations

**Ce que nous en retenons** :
- la coupure de l'accès REST (`https://www.ogc.vd.ch/public/rest/services/OGC/wmsVD/MapServer/537`) est une panne du serveur, pas une fermeture voulue ;
- l'État autorise la lecture par son WMS (`https://www.ogc.vd.ch/public/services/OGC/wmsVD/MapServer/WMSServer`, couche `vd.demande_permis_construire`) ;
- les conditions générales des géodonnées vaudoises restent valables : mention « Source : Géodonnées Etat de Vaud », usage pour nos propres besoins, pas de rediffusion à des tiers.

**Ce qui manque** : l'e-mail d'origine (expéditeur, service, date et heure) est dans la boîte du patron ; l'orchestrateur ne l'a pas vu. À garder par le patron.
