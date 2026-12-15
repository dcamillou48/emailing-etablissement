# Note pour le service informatique

Ce document peut être transmis tel quel à l'administrateur Microsoft 365 de l'établissement.

## En résumé : rien n'est obligatoire

Depuis la version 0.2, le logiciel **n'utilise plus l'API Microsoft Graph** et ne demande **aucune inscription d'application dans Microsoft Entra ID**, aucun consentement administrateur et aucun identifiant.

Il pilote **Outlook classique (Microsoft 365 Apps) installé sur le poste** par automatisation COM, via un processus PowerShell caché lancé par l'utilisateur. Chaque e-mail est créé et envoyé par Outlook, avec le profil et le compte déjà configurés, exactement comme un envoi manuel. Les e-mails passent par la boîte d'envoi d'Outlook et sont enregistrés dans les éléments envoyés. Le logiciel ne détient aucun mot de passe ni jeton.

En V1, un seul utilisateur : **David Arnal**, sur son propre PC Windows.

## Ce dont le poste a besoin

- **Outlook classique** pour Windows (le nouvel Outlook et Outlook sur le web n'exposent pas d'interface COM). Les licences limitées aux applications web (ex. Office 365 A1) ne suffisent pas.
- **Windows PowerShell 5.1** (présent par défaut sur Windows 10 et 11), utilisable en mode de langage complet (*FullLanguage*). Si AppLocker ou WDAC imposent le mode restreint (*ConstrainedLanguage*), l'automatisation COM d'Outlook sera bloquée.
- **Accès programmatique d'Outlook** : avec un antivirus actif et à jour (Microsoft Defender suffit), Outlook n'affiche pas l'avertissement « Un programme tente d'envoyer un e-mail ». Si l'antivirus n'est pas reconnu, l'avertissement apparaît à chaque envoi. Le réglage se trouve dans *Fichier* > *Options* > *Centre de gestion de la confidentialité* > *Accès programmatique* (ou par stratégie de groupe).

## Facultatif : envoyer depuis une boîte partagée

Pour qu'une entité expéditrice envoie depuis une boîte partagée (ex. `vie-scolaire@…`) plutôt que depuis l'adresse personnelle de l'utilisateur, il faut, comme pour un envoi manuel dans Outlook :

- dans le **Centre d'administration Exchange** > *Destinataires* > *Boîtes aux lettres* > la boîte partagée > *Délégation* : **Accès total** (*Read and manage*) et **Envoyer en tant que** (*Send as*) pour David Arnal.

Avec l'accès total, la boîte apparaît automatiquement dans Outlook (automapping). Le logiciel y relève alors les désinscriptions et les rebonds.

## Facultatif mais recommandé : délivrabilité du domaine

- **SPF** : l'enregistrement TXT du domaine contient `include:spf.protection.outlook.com`.
- **DKIM** : activé pour le domaine dans le portail Microsoft Defender (*Stratégies de messagerie et de collaboration* > *Paramètres d'authentification des e-mails* > *DKIM*), avec les 2 enregistrements CNAME publiés chez l'hébergeur du domaine.
- **DMARC** : un enregistrement `_dmarc` en `p=none` avec une adresse de rapports, à durcir ensuite (`p=quarantine`).

Le logiciel affiche un voyant vert ou rouge pour chacun de ces trois points (*Entités expéditrices* > *Vérifier la délivrabilité du domaine*).

## Limites d'envoi respectées par le logiciel

Exchange Online autorise 30 messages par minute et 10 000 destinataires par jour pour chaque boîte. Le logiciel confie au plus 25 e-mails par minute à Outlook, un destinataire par e-mail, s'arrête à 9 000 destinataires sur 24 heures glissantes, et attend si la boîte d'envoi d'Outlook dépasse 30 messages en attente.
