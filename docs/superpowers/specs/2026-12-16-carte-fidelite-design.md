# Carte de fidélité à tampons — design

Date : 16/12/2026 · Statut : validé en séance, à relire

## Objectif

Faire revenir les clients toutes les 3-4 semaines plutôt que dans le premier fauteuil libre : chaque coupe payée donne un tampon, 10 tampons donnent une coupe offerte. Le client suit sa carte sur son téléphone, sans application à installer.

Ce document couvre uniquement la carte à tampons. Le parrainage et les relances automatiques viendront ensuite et s'appuieront sur ce carnet.

## Décisions prises

| Sujet | Décision |
| --- | --- |
| Récompense | Coupe offerte, plafonnée à **3 000 FCFA** (coupe à 5 000 → le client paie 2 000) |
| Seuil | **10 tampons** = 1 coupe offerte |
| Ce qui donne un tampon | Au moins une prestation cochée « Donne un tampon » **payée** dans la vente ; **1 tampon par vente** maximum |
| Séance de forfait prépayé | **Pas de tampon** |
| Geste offert | Pas de tampon |
| Visite où la coupe offerte est utilisée | **Pas de tampon**, même si le client paie un complément |
| Entrée dans le programme | **Automatique** pour tout client avec une fiche ; le QR du comptoir sert à s'inscrire ou à ouvrir sa carte |
| Lancement | **Tout le monde à zéro** ; seules les ventes datées à partir du lancement comptent |
| Expiration | **Rien n'expire** (ni tampons, ni coupe gagnée) |
| Commission sur une coupe offerte | Calculée sur le **prix normal** de la prestation |
| Stockage | **Carnet** (registre de mouvements), solde = somme des lignes |

## 1. Règles et carnet

### Le carnet

Nouvelle table `loyalty_entries` (une ligne par mouvement, jamais modifiée ni supprimée) :

- `salon_id`, `customer_id`
- `delta` (entier : +1, −1, −10, +10, ou valeur d'ajustement)
- `kind` : `EARN` (tampon gagné), `EARN_REVERSAL` (tampon retiré), `REDEEM` (coupe offerte utilisée, −seuil), `REDEEM_REVERSAL` (coupe offerte rendue, +seuil), `ADJUST` (ajustement manuel)
- `sale_id` (nullable), `note` (obligatoire pour `ADJUST`), `created_by_id`, `occurred_at` (date de la vente, ou date de l'ajustement), `created_at`
- Index : `(salon_id, customer_id)`, `(sale_id)`
- Unicité : index uniques partiels sur `sale_id` pour `REDEEM` et pour `REDEEM_REVERSAL` seulement (au plus une coupe offerte utilisée, et rendue, par vente). `EARN` n'est pas unique par vente : changer le client d'une vente écrit une contrepassation puis un nouveau `EARN`. Une vente hors ligne synchronisée deux fois ne donne pas deux tampons grâce à `runOnce` (déduplication par identifiant d'opération) et au verrou de la ligne de vente pendant les annulations, remboursements et corrections.

Solde du client = `sum(delta)`. Coupes offertes disponibles = `floor(solde / seuil)`. Progression affichée = `solde mod seuil`.

### Gagner un tampon (dans `createSale`, même transaction)

Une ligne `EARN` (+1) est écrite si toutes ces conditions sont réunies :

1. le programme est activé et la vente a un `customerId` ;
2. la date effective de la vente est ≥ date de lancement ;
3. au moins une ligne de la vente est une prestation `grantsStamp = true`, **payée** : ni réglée par forfait (`customerCardId` nul), ni offerte (`offeredValue = 0`) ;
4. la vente ne contient pas de coupe offerte fidélité.

### Retirer ou rendre

- **Annulation** (`cancelSale`) : `EARN` présent et non contrepassé → `EARN_REVERSAL` (−1) ; `REDEEM` présent → `REDEEM_REVERSAL` (+seuil).
- **Remboursement** (`refundSale`) : `EARN_REVERSAL` seulement si **toutes** les lignes à tampon payées de la vente sont entièrement remboursées. Un remboursement de produit seul ne touche pas au tampon. Un remboursement ne rend jamais la coupe offerte (le client a bien reçu sa prestation) ; seule l'annulation de la vente la rend.
- **Correction** (`correctSale`) : on recalcule l'éligibilité de la vente corrigée et on écrit la contrepassation ou le nouveau `EARN` nécessaire, pour que l'effet net de la vente soit juste.

Le solde peut devenir négatif dans un seul cas : une vente annulée après utilisation de la coupe offerte qu'elle a permis. Il est affiché tel quel et se recomble avec les visites suivantes ; il ne bloque rien.

### Réglages (`SalonSettings.loyalty`, propriétaire uniquement)

```ts
loyalty?: {
  enabled: boolean;
  stampsForReward: number;   // 10
  rewardCap: number;         // 3000 (FCFA)
  launchedAt: string;        // ISO, fixée à la première activation
}
```

Plus une colonne `services.grants_stamp boolean not null default false`, avec une case « Donne un tampon » dans le formulaire de prestation.

## 2. À la caisse

- Client sélectionné → badge « Fidélité 7/10 » ; si au moins une coupe offerte est disponible → badge mis en avant « Coupe offerte disponible ».
- Sur chaque ligne de prestation à tampon du panier (non réglée par forfait, non offerte) : bouton « Offrir avec la fidélité ». Remise de la ligne = `min(prix de la ligne, plafond)`. **Une seule par vente.** Le client peut ne pas l'utiliser.
- Nouvelle colonne `sale_items.loyalty_discount integer not null default 0`, distincte de `discount_amount` (remises manuelles) et de `offered_value` (gestes offerts). La vente porte une ligne `REDEEM` (−seuil) dans le carnet.
- Le serveur revérifie au moment de l'encaissement qu'au moins une coupe offerte est disponible (sinon refus avec un message clair).
- Chiffre d'affaires = montant réellement payé. **Commission** : `commissionBase` = prix normal de la ligne.
- Rapports : indicateur « Coût de la fidélité » sur la période = somme des `loyalty_discount` + commissions des lignes concernées.
- Reçu : « Fidélité : 8/10 tampons — plus que 2 avant ta coupe offerte ! » + QR vers la carte publique.
- Fiche client : bloc Fidélité (solde, coupes disponibles, historique du carnet avec vente liée) ; bouton « Envoyer sa carte sur WhatsApp » (réutilise le lien `wa.me` existant) ; pour propriétaire/gérant : « Ajuster » (motif obligatoire) et « Générer un nouveau lien ».

## 3. Côté client

### Carte publique `/fidelite/[token]`

- `customers.loyalty_token` : jeton aléatoire long, unique, créé à la demande (première consultation, premier tampon ou envoi). Régénérable ; l'ancien cesse de fonctionner.
- Affiche : nom du salon, prénom, grille de `stampsForReward` cases, message de progression ou « Ta coupe offerte t'attend ! », nombre de coupes disponibles, dates des dernières visites ; aide « Ajouter à l'écran d'accueil ».
- N'affiche jamais montants, téléphone ni nom de famille. `robots: noindex`.

### QR du comptoir `/fidelite/rejoindre/[salonId]`

- QR imprimable depuis Paramètres.
- Formulaire : prénom, téléphone, case **non cochée** « J'accepte de recevoir des messages du salon » (→ `marketingConsent`).
- Téléphone normalisé (format sénégalais : 9 chiffres → `+221…`) avant recherche et enregistrement.
- Numéro inconnu → création de la fiche et redirection vers la carte.
- Numéro déjà connu → **pas d'accès à la carte** ; message « Tu as déjà une carte, demande au comptoir : on te l'envoie sur WhatsApp ».
- Anti-abus : limite d'inscriptions par IP sur une fenêtre courte + champ piège invisible.

### Hors périmètre

Apple / Google Wallet, vérification par SMS, parrainage, relances automatiques.

## 4. Construction et vérifications

- Règles pures dans `src/lib/domain/loyalty.ts` (éligibilité d'une vente, calcul de la remise, progression), sans accès base.
- Écritures du carnet dans `src/server/services/sales.ts` (création, annulation, remboursement, correction), dans la transaction de la vente, plus un service `loyalty.ts` (solde, ajustement, jeton, inscription publique).
- Migration Drizzle additive : table `loyalty_entries`, `services.grants_stamp`, `customers.loyalty_token`, `sale_items.loyalty_discount`. `customers.loyalty_points` reste inutilisé.
- Permissions dans `src/lib/domain/permissions.ts` : voir le solde et utiliser la coupe offerte = caisse ; ajuster / régénérer le lien = propriétaire et gérant ; réglages = propriétaire.
- Journal d'audit : ajustements, régénérations de lien, changements de réglages.
- Tests unitaires (règles) : 1 tampon par vente ; pas de tampon sur forfait, geste offert, visite de récompense, vente sans client, vente avant lancement ; remise plafonnée ; commission sur prix normal.
- Tests du carnet : annulation, remboursement partiel et total, correction, double synchronisation hors ligne, coupe offerte rendue à l'annulation.
- Test de bout en bout (Playwright) : 10 coupes encaissées → « Coupe offerte disponible » → utilisation → reçu et carte publique à jour.
- `npm run check` vert.
