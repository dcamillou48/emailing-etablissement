# Guide d'installation et de test du prototype

## Avant de commencer

Le service informatique doit avoir fait les réglages décrits dans [SERVICE-INFORMATIQUE.md](SERVICE-INFORMATIQUE.md) et vous avoir transmis deux identifiants (locataire et application). Sans eux, vous pouvez quand même installer le logiciel, importer des contacts et préparer des campagnes ; seul l'envoi sera impossible.

## 1. Installer

1. Ouvrez la page **Releases** du dépôt GitHub et téléchargez le fichier `E-mailing-etablissement-…-installation.exe`.
2. Double-cliquez dessus. Windows affiche « Windows a protégé votre ordinateur » : c'est normal, le logiciel n'est pas signé (la signature est payante). Cliquez sur **Informations complémentaires**, puis **Exécuter quand même**.
3. Suivez l'installation. Elle ne demande pas de droits d'administrateur.

## 2. Premier lancement

1. **Clé de secours** : elle s'affiche une seule fois. Recopiez-la sur papier (ou imprimez avec Ctrl + P) et rangez-la hors de l'ordinateur. Elle seule permet de récupérer les données sur un autre ordinateur.
2. **Identifiants Microsoft 365** : saisissez les deux identifiants du service informatique, ou cliquez sur « Je les saisirai plus tard ».
3. Cliquez en haut à droite sur **Se connecter à Microsoft 365** : la page de connexion Microsoft s'ouvre dans votre navigateur. Connectez-vous avec votre compte de l'établissement, puis revenez au logiciel.

## 3. Plan de test du prototype

Faites ces essais avec **une dizaine d'adresses de test** (les vôtres, celles de collègues volontaires, une adresse Gmail personnelle), pas avec le vrai fichier des élèves.

| # | Essai | Résultat attendu |
| --- | --- | --- |
| 1 | *Entités expéditrices* > *Nouvelle entité* avec l'adresse de la boîte partagée | L'entité apparaît. |
| 2 | *Vérifier la délivrabilité du domaine* | Trois voyants SPF, DKIM, DMARC. Signalez les rouges au service informatique. |
| 3 | *Contacts* > *Importer un fichier Excel* avec un petit fichier de test (colonnes Nom, Prénom, Classe, E-mail) | Les colonnes sont reconnues, les contacts apparaissent. Ajoutez une colonne « Santé » : elle doit être écartée. |
| 4 | *Campagnes* > *Nouvelle campagne*, type « Information », texte avec `{{prenom}}` | L'aperçu montre le prénom et le lien « Se désinscrire ». |
| 5 | *Envoyer le test* à votre adresse | L'e-mail arrive, avec l'objet précédé de [TEST], depuis la boîte partagée. |
| 6 | Dans Gmail, ouvrir l'e-mail de test | Si un lien « Se désabonner » apparaît à côté de l'expéditeur, l'en-tête automatique fonctionne. Sinon, notez-le : le lien du pied de page reste la voie de désinscription. |
| 7 | *Lancer l'envoi* vers les adresses de test | La progression avance (environ 2,5 secondes par e-mail). Les e-mails apparaissent dans « Éléments envoyés » de la boîte partagée. |
| 8 | Fermer le logiciel au milieu d'un envoi, puis le rouvrir | L'envoi reprend seul ; personne ne reçoit deux fois l'e-mail. |
| 9 | Depuis une adresse de test, cliquer sur « Se désinscrire » et envoyer l'e-mail pré-rempli | Après *Relever les boîtes maintenant* (tableau de bord), le contact apparaît « désinscrit » de l'entité. |
| 10 | Ajouter un contact avec une adresse inexistante (ex. `adresse-qui-n-existe-pas-123@gmail.com`) et envoyer | Après quelques minutes et une relève, l'adresse est bloquée (« Adresse bloquée »). |
| 11 | *Journal* > *Vérifier l'intégrité* | « Journal intact ». |

Notez ce qui ne fonctionne pas ou n'est pas clair : ces retours serviront à construire la version complète.

## Où sont les données ?

Dans le dossier `%APPDATA%\E-mailing établissement` de votre session Windows : la base chiffrée (`emailing.db`), sa clé protégée par Windows, et les jetons de connexion Microsoft chiffrés. Désinstaller le logiciel ne supprime pas ce dossier.
