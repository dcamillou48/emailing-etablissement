# Réglages Microsoft 365 à faire par le service informatique

Ce document peut être transmis tel quel à l'administrateur Microsoft 365 de l'établissement. Les réglages se font une seule fois, prennent environ une heure et ne coûtent rien.

## Pourquoi

Le logiciel envoie les e-mails d'information aux élèves **par la messagerie Microsoft 365 de l'établissement**, via l'API Microsoft Graph, au nom de l'utilisateur connecté (mode « délégué »). Il ne détient aucun mot de passe ni secret d'application, et ne peut envoyer que depuis les boîtes partagées sur lesquelles l'utilisateur a des droits. Il n'utilise pas SMTP.

En V1, un seul utilisateur : **David Arnal**, sur son propre PC Windows.

## 1. Créer la ou les boîtes partagées

Dans le **Centre d'administration Exchange** (admin.exchange.microsoft.com) > *Destinataires* > *Boîtes aux lettres* > *Ajouter une boîte aux lettres partagée* :

- une boîte par entité expéditrice, par exemple `vie-scolaire@…` ; une boîte partagée ne consomme pas de licence ;
- dans *Délégation* de chaque boîte, donner à David Arnal **Accès total** (*Read and manage*) et **Envoyer en tant que** (*Send as*).

## 2. Inscrire le logiciel dans Microsoft Entra ID

Dans le **Centre d'administration Microsoft Entra** (entra.microsoft.com) > *Applications* > *Inscriptions d'applications* > *Nouvelle inscription* :

| Champ | Valeur |
| --- | --- |
| Nom | E-mailing établissement |
| Types de comptes pris en charge | Comptes dans cet annuaire d'organisation uniquement (un seul locataire) |
| URI de redirection | Plateforme **Client public/natif (mobile et bureau)**, valeur `http://localhost` |

Puis, dans l'application créée :

1. *Autorisations de l'API* > *Ajouter une autorisation* > *Microsoft Graph* > **Autorisations déléguées** : `User.Read`, `Mail.Send.Shared`, `Mail.ReadWrite.Shared`, `offline_access`.
2. Cliquer sur **Accorder un consentement d'administrateur pour [établissement]**.
3. Ne créer **aucun secret ni certificat** : le logiciel est un client public.

## 3. Réserver l'accès à David Arnal

*Applications d'entreprise* > *E-mailing établissement* :

1. *Propriétés* > **Affectation requise ?** : *Oui*.
2. *Utilisateurs et groupes* > *Ajouter un utilisateur* : David Arnal uniquement.

## 4. Vérifier la délivrabilité du domaine

- **SPF** : l'enregistrement TXT du domaine contient `include:spf.protection.outlook.com`.
- **DKIM** : activé pour le domaine dans le portail Microsoft Defender (*Stratégies de messagerie et de collaboration* > *Paramètres d'authentification des e-mails* > *DKIM*), avec les 2 enregistrements CNAME publiés chez l'hébergeur du domaine.
- **DMARC** : un enregistrement `_dmarc` en `p=none` avec une adresse de rapports, à durcir ensuite (`p=quarantine`).

Le logiciel affiche un voyant vert ou rouge pour chacun de ces trois points (*Entités expéditrices* > *Vérifier la délivrabilité du domaine*).

## 5. Transmettre deux identifiants à David Arnal

Sur la page *Vue d'ensemble* de l'application :

- **ID de l'annuaire (locataire)** (Directory / Tenant ID) ;
- **ID d'application (client)** (Application / Client ID).

Ces identifiants ne sont pas secrets ; ils sont saisis au premier lancement et ne figurent pas dans le code source.

## Limites d'envoi respectées par le logiciel

Exchange Online autorise 30 messages par minute et 10 000 destinataires par jour pour chaque boîte. Le logiciel envoie 25 e-mails par minute au maximum, un destinataire par e-mail, et s'arrête à 9 000 destinataires sur 24 heures glissantes.
