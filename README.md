# E-mailing établissement

Logiciel de bureau Windows pour envoyer des e-mails d'information aux élèves inscrits d'un établissement scolaire, **depuis la messagerie Microsoft 365 de l'établissement**, sans abonnement ni serveur.

> **Prototype (version 0.1).** Il sert à valider le chemin complet : import Excel, entité expéditrice, campagne, envoi par Microsoft 365, désinscriptions et rebonds. Il n'est pas encore prêt pour un usage quotidien.

## Ce que fait le prototype

| Fonction | Détail |
| --- | --- |
| Connexion Microsoft 365 | Compte de l'établissement, double authentification Microsoft. Aucun mot de passe ni secret stocké par le logiciel. |
| Entités expéditrices | Une boîte partagée Microsoft 365 par entité (vie scolaire, CDI…), nom d'expéditeur et pied de page personnalisés. Vérification SPF, DKIM et DMARC du domaine. |
| Contacts | Import Excel (.xlsx) ou CSV, colonnes devinées automatiquement, doublons fusionnés, adresses invalides ignorées. Les colonnes sensibles (santé, notes, situation familiale…) sont refusées. Effacement définitif d'un contact. |
| Campagnes | Texte simple ou HTML, champs personnalisés (`{{prenom}}`, `{{nom}}`, `{{classe}}`), aperçu, version texte, envoi de test, ciblage par classe, envoi « essentiel » ou « information ». |
| Envoi | Un e-mail par destinataire, 25 par minute, plafond de 9 000 sur 24 h par boîte. Pause et reprise. Reprise automatique après coupure, sans doublon. |
| Désinscription | Lien « Se désinscrire » (e-mail pré-rempli avec un code unique) dans les envois d'information ; essai de l'en-tête `List-Unsubscribe`. |
| Rebonds | Relève des boîtes toutes les 5 minutes : adresses inexistantes bloquées, désinscriptions appliquées, réponses humaines laissées dans la boîte. |
| Tableau de bord | Contacts, envois, rebonds, désinscriptions, quotas Microsoft, campagnes en cours. |
| RGPD | Base chiffrée (AES-256) sur le poste, clé protégée par Windows, clé de secours, journal infalsifiable, aucun suivi d'ouverture ni de clic. |

Pas encore dans le prototype : éditeur glisser-déposer, sauvegardes automatiques, purge automatique, verrouillage après inactivité, envois programmés, mises à jour automatiques.

## Documentation

- [Guide d'installation et de test](docs/GUIDE-INSTALLATION.md) : pour l'utilisateur du logiciel.
- [Réglages Microsoft 365](docs/SERVICE-INFORMATIQUE.md) : à transmettre au service informatique.

## Pour les développeurs

Electron + TypeScript, React + Mantine, MSAL Node (client public, mode délégué), Microsoft Graph, SQLite chiffrée (better-sqlite3-multiple-ciphers / SQLCipher), ExcelJS.

```bash
npm install          # installe et recompile le module SQLite pour Electron
npm run dev          # lance le logiciel en mode développement
npm run typecheck    # vérifie les types
npm test             # tests automatiques (après : npm rebuild better-sqlite3-multiple-ciphers)
npm run dist:win     # fabrique l'installateur Windows dans dist/
```

Organisation du code :

- `src/main/` : le moteur (base, connexion, envoi, relève des boîtes, import). Seul à toucher la base et Internet.
- `src/preload/` : le pont sécurisé entre moteur et interface.
- `src/renderer/` : l'interface (React).
- `src/shared/` : types et liste des actions communes.
- `tests/` : tests automatiques (Vitest).

**Ce dépôt est public : n'y mettez jamais de données réelles** (fichiers d'élèves, adresses, identifiants de l'établissement). Les identifiants Microsoft 365 se saisissent au premier lancement et restent sur le poste.

Licence MIT.
