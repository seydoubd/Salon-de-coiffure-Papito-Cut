# Carte de fidélité

Chaque coupe payée donne **un tampon**. Au bout de **10 tampons**, le client a droit à une **coupe offerte**, plafonnée à **3 000 FCFA** (au-delà, il paie la différence). Ce sont les valeurs par défaut : le nombre de tampons et le plafond se règlent dans **Paramètres → Fidélité** (propriétaire).

## Ce qui donne un tampon

- Une vente avec un client, contenant au moins une prestation cochée « Donne un tampon de fidélité » (écran Prestations), **payée**.
- Un seul tampon par vente.
- Pas de tampon : séance de forfait prépayé, geste offert, vente où la coupe offerte est utilisée, vente antérieure au lancement.
- Rien n'expire.

## En caisse

Le badge « Fidélité 7/10 » apparaît sous le client. Avec 10 tampons : « Coupe offerte disponible » et un bouton **Offrir avec la fidélité** sur chaque coupe. Une seule par vente ; le client peut la garder pour plus tard. Le coiffeur touche sa commission sur le prix normal.

## Corrections

- Annuler une vente retire son tampon, et rend la coupe offerte si elle avait été utilisée.
- Un remboursement retire le tampon seulement si toutes les coupes à tampon de la vente sont entièrement remboursées. Il ne rend jamais la coupe offerte.
- Changer le client d'une vente déplace son tampon (impossible si la vente a utilisé une coupe offerte).
- Le propriétaire et le gérant peuvent **ajuster** les tampons depuis la fiche client, avec un motif (gardé dans l'historique et le journal d'activité).

## Côté client

- Lien personnel `/fidelite/…` : envoyé sur WhatsApp depuis la fiche client, ou via le QR du reçu.
- QR du comptoir (Paramètres → Fidélité → « Afficher et imprimer l'affiche », page `/affiche-fidelite` : nom du salon, grand QR et consignes, sans le reste de l'application) : un nouveau client s'inscrit avec son prénom et son numéro. Un numéro déjà connu ne donne pas accès à la carte : le client la demande au comptoir.
- Un lien qui a circulé peut être remplacé (« Nouveau lien » sur la fiche client).

## Parrainage

Un client fait venir un ami : quand l'ami (le **filleul**) paie sa **première visite**, le parrain gagne **1 tampon** et le filleul gagne **1 tampon en plus** de son tampon normal. Une seule fois par filleul ; pas de limite de filleuls par parrain.

- **Le lien** : sur sa carte en ligne, le client touche « Parraine un ami » (WhatsApp). L'ami arrive sur la page d'inscription avec « Invité par … ». Seul un numéro inconnu du salon est créé et rattaché ; un numéro connu doit demander au comptoir.
- **Au comptoir** : sur la fiche client (bloc Carte fidélité) ou à la caisse (« Parrainé par ? »), on choisit le parrain tant que le client n'a pas payé de première visite. Ensuite, seul le propriétaire ou le gérant peut le changer, avec un motif (journal d'activité) ; les tampons de parrainage suivent.
- **Première visite** = la première vente qui donne son tampon au filleul (payée, à crédit soldée ; une visite réglée uniquement par la coupe offerte ne compte pas). Le badge de la caisse affiche « 1re visite : +1 tampon parrainage » en attendant.
- **Corrections** : si cette vente est annulée, remboursée ou réattribuée, les deux tampons sont retirés, puis reportés sur la plus ancienne autre visite payée du filleul s'il y en a une.
- **Garde-fous** : pas d'auto-parrainage, pas de boucle, parrain du même salon et non supprimé. Un code inconnu n'empêche pas l'inscription.
- **Réglage** : Paramètres → Fidélité → « Parrainage activé » (allumé par défaut). Désactivé : plus aucun nouveau tampon de parrainage ; ceux déjà donnés restent.
- La fiche client montre le parrain, la liste des filleuls (« pas encore de visite comptée » ou « venu le … ») et le lien de parrainage (envoi WhatsApp, « Nouveau code » pour le propriétaire et le gérant). La carte du client affiche seulement le nombre d'amis venus, jamais leurs noms.
