# Guide d'installation et de test du prototype

## Comment le logiciel envoie

Le logiciel **n'envoie pas lui-même** : il prépare chaque e-mail personnalisé (un par élève), puis le confie à **Outlook installé sur votre ordinateur**, qui l'envoie avec votre compte de l'établissement, comme si vous cliquiez vous-même sur « Envoyer ».

Il n'y a donc **rien à régler chez Microsoft** : pas d'inscription d'application, pas d'identifiants à demander au service informatique, pas de mot de passe enregistré dans le logiciel.

## Avant de commencer : vérifier Outlook

Il faut **Outlook « classique »**, celui qui fait partie de la suite Office (Word, Excel, Outlook) installée sur le PC.

> **Attention : le « nouvel Outlook » ne fonctionne pas avec le logiciel**, ni Outlook sur le web (outlook.office.com). Microsoft ne les laisse pas piloter par un autre programme.

Pour savoir lequel vous utilisez :

1. Ouvrez Outlook.
2. Regardez en haut à droite de la fenêtre :
   - un interrupteur **« Nouvel Outlook » en position désactivée**, ou pas d'interrupteur du tout, avec un menu **Fichier** en haut à gauche : c'est **Outlook classique**, tout va bien ;
   - un interrupteur **« Nouvel Outlook » activé** : cliquez dessus pour le **désactiver**. Outlook redémarre en version classique.
3. Si vous ne trouvez pas Outlook classique dans le menu Démarrer (cherchez « Outlook (classic) » ou « Outlook (classique) »), la licence de l'établissement ne comprend peut-être que la version web. Dans ce cas, demandez au service informatique s'il est possible d'installer la suite Office sur votre poste.

Microsoft a annoncé qu'Outlook classique reste disponible et pris en charge jusqu'en 2029 au moins.

Vérifiez aussi que vous êtes **connecté dans Outlook** avec votre compte de l'établissement et que vous pouvez envoyer un e-mail à la main.

## 1. Installer

1. Ouvrez la page **Releases** du dépôt GitHub et téléchargez le fichier `E-mailing-etablissement-…-installation.exe`.
2. Double-cliquez dessus. Windows affiche « Windows a protégé votre ordinateur » : c'est normal, le logiciel n'est pas signé (la signature est payante). Cliquez sur **Informations complémentaires**, puis **Exécuter quand même**.
3. Suivez l'installation. Elle ne demande pas de droits d'administrateur.

## 2. Premier lancement

1. **Clé de secours** : elle s'affiche une seule fois. Recopiez-la sur papier (ou imprimez avec Ctrl + P) et rangez-la hors de l'ordinateur. Elle seule permet de récupérer les données sur un autre ordinateur.
2. **Envoi par Outlook** : lisez le rappel, puis cliquez sur **Commencer**.
3. En haut à droite, le logiciel affiche **« Envoi par Outlook : votre nom (votre adresse) »** quand Outlook répond. Sinon, cliquez sur **Vérifier Outlook** : le message affiché explique ce qui manque.

### La fenêtre « Un programme tente d'envoyer un e-mail »

La première fois, Outlook peut afficher un avertissement de sécurité. Cliquez sur **Autoriser**. Il n'apparaît normalement pas quand l'antivirus de Windows (Microsoft Defender) est actif et à jour. S'il revient à chaque e-mail, signalez-le : un envoi de 1 000 e-mails demanderait 1 000 clics. Le service informatique peut alors vérifier l'antivirus du poste.

## 3. Choisir l'adresse d'envoi (entités expéditrices)

Chaque entité (vie scolaire, CDI, association sportive…) envoie depuis une adresse :

- **votre propre adresse** : rien à faire, cela marche tout de suite ;
- **une boîte partagée** (ex. `vie-scolaire@…`) : cela marche **si vous savez déjà envoyer depuis cette adresse dans Outlook**, c'est-à-dire si elle apparaît dans la liste des dossiers à gauche d'Outlook et que vous pouvez choisir « De : vie-scolaire@… » dans un nouvel e-mail. Sinon, il faut que l'administrateur vous donne ces droits sur la boîte : c'est le seul cas où le service informatique intervient (voir [SERVICE-INFORMATIQUE.md](SERVICE-INFORMATIQUE.md)).

## 4. Pendant un envoi

- **Laissez Outlook ouvert** et l'ordinateur allumé. Si Outlook est fermé, le logiciel l'ouvre seul.
- Le logiciel confie **25 e-mails par minute** à Outlook (Microsoft 365 en accepte 30). Pour 1 000 élèves, comptez **40 minutes environ**.
- Les e-mails passent par la **Boîte d'envoi** d'Outlook puis arrivent dans les **Éléments envoyés**. Si plus de 30 e-mails attendent dans la boîte d'envoi (Outlook hors connexion, réseau coupé), le logiciel attend qu'ils partent avant de continuer.
- Vous pouvez continuer à utiliser Outlook normalement pendant l'envoi.

## 5. Plan de test du prototype

Faites ces essais avec **une dizaine d'adresses de test** (les vôtres, celles de collègues volontaires, une adresse Gmail personnelle), pas avec le vrai fichier des élèves.

| # | Essai | Résultat attendu |
| --- | --- | --- |
| 1 | En haut à droite : *Vérifier Outlook* | « Envoi par Outlook : » suivi de votre nom et de votre adresse. |
| 2 | *Entités expéditrices* > *Nouvelle entité* avec **votre adresse** | L'entité apparaît. |
| 3 | *Vérifier la délivrabilité du domaine* | Trois voyants SPF, DKIM, DMARC. Signalez les rouges au service informatique. |
| 4 | *Contacts* > *Importer un fichier Excel* avec un petit fichier de test (colonnes Nom, Prénom, Classe, E-mail) | Les colonnes sont reconnues, les contacts apparaissent. Ajoutez une colonne « Santé » : elle doit être écartée. |
| 5 | *Campagnes* > *Nouvelle campagne*, type « Information », texte avec `{{prenom}}` | L'aperçu montre le prénom et le lien « Se désinscrire ». |
| 6 | *Envoyer le test* à votre adresse | L'e-mail arrive, avec l'objet précédé de [TEST]. Il apparaît aussi dans les « Éléments envoyés » d'Outlook. |
| 7 | Dans Gmail, ouvrir l'e-mail de test | Si un lien « Se désabonner » apparaît à côté de l'expéditeur, l'en-tête automatique fonctionne. Sinon, notez-le : le lien du pied de page reste la voie de désinscription. |
| 8 | *Lancer l'envoi* vers les adresses de test | La progression avance (environ 2,5 secondes par e-mail). Chaque destinataire reçoit son propre e-mail, sans voir les autres adresses. |
| 9 | Fermer le logiciel au milieu d'un envoi, puis le rouvrir | L'envoi reprend seul ; personne ne reçoit deux fois l'e-mail. |
| 10 | Depuis une adresse de test, cliquer sur « Se désinscrire » et envoyer l'e-mail pré-rempli | Après *Relever les boîtes maintenant* (tableau de bord), le contact apparaît « désinscrit » de l'entité. L'e-mail de désinscription est rangé dans le dossier « Traité par le logiciel » de votre boîte de réception. |
| 11 | Ajouter un contact avec une adresse inexistante (ex. `adresse-qui-n-existe-pas-123@gmail.com`) et envoyer | Après quelques minutes et une relève, l'adresse est bloquée (« Adresse bloquée »). |
| 12 | Si vous utilisez une boîte partagée : refaire les essais 2, 6 et 8 avec son adresse | Les e-mails partent au nom de la boîte partagée. |
| 13 | *Journal* > *Vérifier l'intégrité* | « Journal intact ». |

Notez ce qui ne fonctionne pas ou n'est pas clair : ces retours serviront à construire la version complète.

## En cas de problème

| Message | Que faire |
| --- | --- |
| « Outlook classique n'est pas installé sur cet ordinateur » | Vous utilisez le nouvel Outlook ou Outlook sur le web : voir « Avant de commencer ». |
| « Outlook est ouvert en tant qu'administrateur » | Fermez Outlook, rouvrez-le normalement (clic simple, pas « Exécuter en tant qu'administrateur »). |
| « Outlook ne répond pas » | Une fenêtre d'Outlook attend une réponse (avertissement de sécurité, mot de passe, choix du profil) : regardez dans la barre des tâches, répondez, puis cliquez sur *Reprendre* dans la campagne. |
| « Outlook n'a pas accès à la boîte … » ou « pas le droit d'envoyer depuis cette boîte partagée » | Utilisez votre propre adresse, ou demandez les droits sur la boîte partagée (voir [SERVICE-INFORMATIQUE.md](SERVICE-INFORMATIQUE.md)). |
| « PowerShell est introuvable ou bloqué » | Le poste est très verrouillé par le service informatique : transmettez-lui le message. |

## Où sont les données ?

Dans le dossier `%APPDATA%\E-mailing établissement` de votre session Windows : la base chiffrée (`emailing.db`) et sa clé protégée par Windows. Désinstaller le logiciel ne supprime pas ce dossier. Les e-mails envoyés, eux, restent dans Outlook (« Éléments envoyés »).
