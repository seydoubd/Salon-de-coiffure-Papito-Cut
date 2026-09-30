# Impression des tickets

Chaque vente a un ticket à l'adresse `/recu/<id>`, accessible depuis l'écran de fin de paiement et depuis la fiche de la vente. La largeur du papier (58 mm ou 80 mm) se règle dans **Paramètres → Ticket** ; le texte de pied de ticket aussi.

## Solution recommandée : imprimante thermique Wi-Fi/Ethernet 80 mm

Une imprimante thermique ESC/POS 80 mm en réseau (Epson TM-m30, Star mC-Print3, ou modèles génériques Xprinter/Munbyn compatibles AirPrint ou installés comme imprimante système).

- Elle fonctionne depuis **tous** les appareils : iPad/iPhone (AirPrint), Android (service d'impression du fabricant ou Mopria), Windows, macOS.
- Le bouton **Imprimer** ouvre la boîte d'impression du navigateur avec un format de page ajusté à la hauteur réelle du ticket : pas de page blanche ni de coupure.
- Dans la boîte d'impression, choisir l'imprimante, marges « Aucune », échelle 100 %.

## Imprimante USB

Branchée sur un ordinateur de caisse, installée comme imprimante système : même fonctionnement que ci-dessus.

## Imprimante Bluetooth (option)

Le bouton **Bluetooth** envoie le ticket directement en commandes ESC/POS, sans boîte d'impression.

- Fonctionne dans **Chrome ou Edge sur Android, Windows, macOS et ChromeOS** (Web Bluetooth). **Ne fonctionne pas sur iPhone/iPad** ni dans Safari/Firefox : sur iOS, utiliser une imprimante Wi-Fi.
- L'imprimante doit être en **Bluetooth Low Energy (BLE)**. Les petites imprimantes portables 58 mm vendues comme « BLE » ou « Bluetooth 4.0 » conviennent en général ; les modèles Bluetooth « classique » uniquement (SPP) ne sont pas accessibles depuis un navigateur.
- Première utilisation : cliquer sur **Bluetooth**, choisir l'imprimante dans la liste. Le navigateur la retient ; le bouton « Changer » permet d'en choisir une autre.
- Accents : le ticket est encodé en page de code PC850, prise en charge par la grande majorité des imprimantes ESC/POS.

## En résumé

| Appareil de caisse            | Solution                                       |
| ----------------------------- | ---------------------------------------------- |
| iPad / iPhone                 | Wi-Fi 80 mm (AirPrint)                         |
| Tablette ou téléphone Android | Wi-Fi 80 mm, ou Bluetooth BLE 58 mm via Chrome |
| Ordinateur                    | Wi-Fi ou USB 80 mm                             |
