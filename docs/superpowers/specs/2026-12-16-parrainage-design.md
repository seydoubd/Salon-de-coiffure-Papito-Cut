# Parrainage — design

Date : 2026-12-16. Construit sur la carte de fidélité à tampons (`2026-12-16-carte-fidelite-design.md`, PR #13). Branche `parrainage`, partie de `fidelite-tampons`.

## But

Un client fait venir un ami : quand l'ami (le filleul) paie sa première visite, le parrain gagne 1 tampon et le filleul gagne 1 tampon en plus de son tampon normal.

## 1. Règles

- **Parrain** : tout client du salon (non supprimé) ayant une carte de fidélité, c'est-à-dire tout client avec une fiche.
- **Filleul** : seulement un nouveau client. Par le lien, seul un numéro inconnu du salon est créé et rattaché ; un numéro connu reçoit la réponse habituelle « demande au comptoir » et n'est pas rattaché. On ne peut pas se parrainer soi-même ni créer de boucle (le parrain ne peut pas avoir le filleul quelque part dans sa propre chaîne de parrains).
- **Déclencheur** : la première vente du filleul qui lui donne actuellement son tampon (vente payée, non annulée, à crédit soldée, avec une prestation « Donne un tampon » ; une visite payée uniquement par la coupe offerte ne compte pas, puisqu'elle ne donne pas de tampon). On la nomme la *vente qualifiante*.
- **Récompense** : 1 tampon au parrain, 1 tampon au filleul, une seule fois par filleul, rattachés à la vente qualifiante.
- **Annulation et remboursement** : si la vente qualifiante perd son tampon (annulation, remboursement total des lignes à tampon, changement de client), les deux tampons de parrainage sont retirés, puis le parrainage se reporte sur la plus ancienne autre vente du filleul qui donne encore son tampon, s'il y en a une ; sinon il attendra la prochaine.
- **Pas de limite** au nombre de filleuls par parrain.
- **Pas de rattrapage** : une visite faite avant la mise en route du parrainage (activation du programme, ou remise en route après désactivation) ne déclenche jamais de tampon de parrainage ; seule une visite payée postérieure le fait. Un parrainage déjà donné, lui, n'est pas retiré.
- **« Déjà venu »** : le client est considéré comme déjà venu dès qu'il a une vente payée non annulée (quelle qu'en soit la date ou le contenu, même sans tampon) ; changer son parrain demande alors le propriétaire ou le gérant et un motif.
- **Programme désactivé ou parrainage désactivé** : aucun nouveau tampon de parrainage ; ceux déjà donnés restent (même règle que les tampons : un tampon déjà donné peut suivre une correction, jamais être créé).
- **« Parrainé par » au comptoir** :
  - Se choisit sur la fiche client ou à la caisse, par toute personne ayant `customers.manage`, tant que le client n'est pas déjà venu (aucune vente payée non annulée).
  - Ensuite, seul le propriétaire ou le gérant (`loyalty.adjust`) peut le changer ou le retirer, avec un motif obligatoire, écrit dans le journal d'audit. Les tampons de parrainage suivent alors : retirés à l'ancien parrain, donnés au nouveau.
- **Garde-fous** : parrain et filleul dans le même salon ; parrain non supprimé ; pas de boucle ; un code parrain inconnu ou d'un client supprimé n'empêche pas l'inscription, il ne rattache simplement à personne. Les limites anti-abus de l'inscription publique (5 par appareil en 10 min, 30 par salon par heure, verrous) restent inchangées.

## 2. Écrans

- **Carte en ligne du client** (`/fidelite/[token]`) :
  - Bouton « Parraine un ami » : ouvre WhatsApp (`https://wa.me/?text=...`) avec le message « Viens te faire couper chez <salon> avec mon lien : tu gagnes un tampon fidélité en plus à ta première coupe, et moi aussi. <lien> ».
  - Ligne « Tes parrainages : N amis venus » (nombre de filleuls dont le parrainage est actuellement donné). Jamais de nom ni de numéro de filleul.
  - Bouton et ligne absents si le programme ou le parrainage est désactivé.
- **Page d'inscription** (`/fidelite/rejoindre/[salonId]?parrain=<code>`) : même page que le QR du comptoir, avec la mention « Invité par <prénom du parrain> » quand le code est valide. Le prénom seulement.
- **Fiche client, bloc Carte fidélité** :
  - « Parrainé par : <Prénom N.> », avec un bouton pour choisir ou changer selon les règles (recherche parmi les clients du salon ; motif demandé quand le changement est réservé au propriétaire ou au gérant).
  - Liste des filleuls : prénom, nom, et « pas encore de visite comptée » ou « venu le <date> ».
  - Le lien de parrainage, avec envoi WhatsApp au client et régénération du code (`loyalty.adjust`).
- **Caisse** :
  - Pour un client sans parrain et jamais venu (aucune vente payée non annulée) : lien « Parrainé par ? » qui ouvre la recherche de client et enregistre le parrain immédiatement (action en ligne ; masqué hors ligne).
  - Pour un filleul dont le parrainage n'est pas encore donné : le badge fidélité affiche « 1re visite : +1 tampon parrainage ».
- **Historique du carnet** : lignes « Parrainage de <prénom du filleul> » chez le parrain, « Bienvenue, parrainé par <prénom du parrain> » chez le filleul, et leurs annulations.
- **Reçu** : le nombre de tampons inclut ceux du parrainage ; pas de ligne dédiée.
- **Paramètres > Fidélité** : interrupteur « Parrainage activé », allumé par défaut (actif seulement si le programme l'est).
- **Coût de la fidélité** : inchangé ; il se mesure au moment des coupes offertes, que les tampons viennent de visites ou de parrainages.

## 3. Technique

- **Base de données** (migration additive `0015_parrainage`) :
  - `customers.referred_by_id` : uuid, nullable, référence `customers.id`, `on delete set null`.
  - `customers.referral_code` : texte non nul, défaut aléatoire de 10 caractères hexadécimaux (`substr(replace(gen_random_uuid()::text,'-',''),1,10)`), unique par salon (`unique (salon_id, referral_code)`).
  - Index sur `customers (salon_id, referred_by_id)`.
  - `loyalty_entries.kind` accepte `REFERRAL` (delta > 0) et `REFERRAL_REVERSAL` (delta < 0) ; `sale_id` obligatoire pour ces deux types. Les CHECK existants sont remplacés par leur version étendue (drop + add de la contrainte, dans la même migration). Une colonne `referral_customer_id` (uuid nullable, référence `customers.id`, `on delete set null`) indique, sur chaque ligne de parrainage, l'autre personne du parrainage (le filleul chez le parrain, le parrain chez le filleul) pour les libellés.
  - Réglages : `settings.loyalty.referralEnabled` (booléen, défaut `true`), lu par `loyaltyConfig`.
- **Calcul** : `syncReferral(ctx, filleulId)`, idempotent, appelé :
  - à la fin de `syncSaleStamp`, pour le client actuel de la vente et pour tout client qui détenait un tampon de cette vente (ancien client d'une correction) ;
  - après chaque changement de « Parrainé par ».
  Il calcule l'état voulu : vente qualifiante = plus ancienne vente du filleul où son tampon net (EARN − EARN_REVERSAL) est positif ; si le filleul a un parrain valide et une vente qualifiante, il faut +1 au parrain et +1 au filleul sur cette vente. Il compare à l'état actuel (somme nette REFERRAL − REFERRAL_REVERSAL par client et par vente, pour les lignes liées à ce filleul) et écrit les reversals et les nouvelles lignes nécessaires. Création de nouvelles lignes seulement si le programme et le parrainage sont activés, ou si le parrainage était déjà donné (déplacement). Verrou `pg_advisory_xact_lock` sur le filleul pour les appels simultanés.
- **Inscription publique** : `joinLoyalty` reçoit `referralCode` optionnel ; si le code correspond à un client non supprimé du même salon, le nouveau client est créé avec `referred_by_id`.
- **Code de parrainage** : `regenerateReferralCode` (`loyalty.adjust`), même principe que `regenerateLoyaltyToken`.
- **Actions** : `setReferrerAction(customerId, referrerId | null, note?)` (contrôle des permissions selon que le client est déjà venu), `regenerateReferralCodeAction`.
- **Lecture** : carte publique (compteur de filleuls, code, prénom du salon), fiche client (parrain, filleuls avec statut, lien), caisse (`/api/customers/[id]/loyalty` ajoute `referralPending: boolean` et `canSetReferrer: boolean`).
- **Tests** :
  - Unitaires : détection de boucle, libellés du carnet, message WhatsApp.
  - Intégration : 1re visite payée donne +1/+1 ; annulation retire puis report sur la vente suivante ; crédit soldé ; visite par coupe offerte seule ne compte pas ; changement de parrain déplace le tampon ; changement de client d'une vente ; numéro connu non rattaché ; code inconnu ignoré ; boucle et auto-parrainage refusés ; permissions (`customers.manage` avant, `loyalty.adjust` + motif après) ; parrainage désactivé.
  - e2e : inscription par le lien, coupe payée à la caisse, +1 chez chacun, compteur « 1 ami venu » sur la carte du parrain.

## Précisions de la revue finale

- Un ami qui s'inscrit par le lien alors que le parrainage est désactivé est tout de même rattaché à son parrain (la relation est enregistrée) ; les tampons ne sont donnés que pour les visites payées après l'activation du parrainage.
- Pour un salon dont la fidélité a été lancée avant l'existence de `referralEnabledAt`, la date de départ du parrainage retombe sur la date de lancement de la fidélité.
- Un parrain supprimé ne reçoit pas de nouveau tampon ; un parrainage déjà donné suit ses règles habituelles.
- Choisir ou changer un parrain est refusé (« Le parrainage n'est pas activé. ») quand le programme ou le parrainage est désactivé.
