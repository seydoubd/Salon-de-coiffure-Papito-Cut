# Relances des clients absents — design

Date : 2026-12-16. Branche `relances`, partie de `parrainage` (qui contient la carte de fidélité).

## But

Voir en un coup d'œil les clients qui ne sont pas revenus et leur envoyer un message WhatsApp personnalisé en un toucher. L'envoi automatique (WhatsApp Business) est hors périmètre.

## 1. Qui apparaît dans la liste

Un client apparaît si toutes ces conditions sont vraies :

- fiche non supprimée, avec un numéro de téléphone ;
- au moins une visite (`lastVisitAt` renseigné) ;
- dernière visite il y a au moins N jours, comptés en jours calendaires dans le fuseau du salon (N = 28 par défaut, réglable de 7 à 365) ;
- aucun rendez-vous à venir (statut prévu ou confirmé, à partir du début de la journée) ;
- pas déjà relancé aujourd'hui.

L'accord pour recevoir des messages ne filtre pas la liste : les clients sans accord portent la mention « n'a pas accepté » (choix du propriétaire).

Ordre : les jamais relancés d'abord (et ceux dont la dernière relance date d'avant la dernière visite), puis les autres ; dans chaque groupe, les absences les plus récentes d'abord. La liste affiche au plus 200 clients, avec le total.

Un client qui revient sort de la liste tout seul, puisque sa dernière visite est récente. Une relance antérieure à la dernière visite n'est plus affichée.

## 2. Écrans

- **Page « À relancer »** (`/relances`, dans le menu), permission `customers.manage` (propriétaire, gérant, caissier) :
  - par client : prénom et nom (lien vers la fiche), dernière visite, jours d'absence, tampons « 7/10 » ou « coupe offerte » (si la fidélité est activée), « relancé le <date> », « n'a pas accepté » ;
  - bouton **WhatsApp** : ouvre `wa.me` avec le message rempli et enregistre la relance ; le client disparaît de la liste jusqu'au lendemain.
- **Paramètres > Relances** (`settings.salon`, propriétaire seul) :
  - nombre de jours avant d'apparaître ;
  - trois messages modifiables (500 caractères maximum chacun) :
    1. avec la carte de fidélité ;
    2. quand la coupe offerte est disponible ;
    3. quand la fidélité est désactivée.

## 3. Messages

Variables : `{prénom}`, `{salon}`, `{tampons}` (« 7/10 »), `{reste}` (tampons manquants), `{lien}` (carte en ligne). Une variable inconnue reste telle quelle.

Messages par défaut :

1. « Salut {prénom}, ça fait un moment ! Ta coupe commence à repousser. Tu es à {tampons} sur ta carte fidélité, plus que {reste} avant ta coupe offerte. On t'attend chez {salon} : {lien} »
2. « Salut {prénom}, ça fait un moment ! Ta coupe offerte t'attend chez {salon}. Ta carte : {lien} »
3. « Salut {prénom}, ça fait un moment ! Ta coupe commence à repousser. On t'attend chez {salon}. »

Le message est choisi ainsi : fidélité désactivée → 3 ; coupe offerte disponible → 2 ; sinon → 1.

## 4. Technique

- Migration additive `0016_relances` : `customers.last_reminded_at` (timestamptz, nullable).
- Réglages : `settings.reminders` = `{ delayDays, messageCard, messageReward, messagePlain }`, fusionnés sans toucher aux autres réglages ; valeur absente ou invalide → valeur par défaut.
- `src/lib/domain/reminders.ts` (pur) : réglages, choix du message, remplacement des variables, jours d'absence.
- Lecture des clients à relancer filtrée par salon ; action `markRemindedAction(customerId)` (`customers.manage`, client du même salon).
- Tests : unitaires (messages, variables, réglages), intégration (chaque condition de la liste, ordre, rôles, autre salon), e2e (un client absent est relancé puis disparaît de la liste).
