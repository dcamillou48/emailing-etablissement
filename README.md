# E-mailing établissement

Logiciel de bureau Windows pour envoyer des e-mails d'information aux élèves inscrits d'un établissement scolaire, **par Outlook, avec la messagerie Microsoft 365 de l'établissement**, sans abonnement, sans serveur et sans réglage chez Microsoft.

> **Prototype (version 0.2).** Il sert à valider le chemin complet : import Excel, entité expéditrice, campagne, envoi par Outlook, désinscriptions et rebonds. Il n'est pas encore prêt pour un usage quotidien.

## Ce que fait le prototype

| Fonction | Détail |
| --- | --- |
| Envoi par Outlook | Le logiciel pilote Outlook classique installé sur le poste, qui envoie avec le compte déjà configuré. Aucune inscription d'application, aucun identifiant ni mot de passe stocké. Le nouvel Outlook n'est pas pris en charge. |
| Entités expéditrices | Votre adresse ou une boîte partagée déjà utilisée dans Outlook, par entité (vie scolaire, CDI…), nom d'expéditeur et pied de page personnalisés. Vérification SPF, DKIM et DMARC du domaine. |
| Contacts | Import Excel (.xlsx) ou CSV, colonnes devinées automatiquement, doublons fusionnés, adresses invalides ignorées. Les colonnes sensibles (santé, notes, situation familiale…) sont refusées. Effacement définitif d'un contact. |
| Campagnes | Texte simple ou HTML, champs personnalisés (`{{prenom}}`, `{{nom}}`, `{{classe}}`), aperçu, version texte, envoi de test, ciblage par classe, envoi « essentiel » ou « information ». |
| Envoi | Un e-mail par destinataire, 25 par minute, plafond de 9 000 sur 24 h par adresse, attente si la boîte d'envoi d'Outlook se remplit. Pause et reprise. Reprise automatique après coupure, sans doublon. |
| Désinscription | Lien « Se désinscrire » (e-mail pré-rempli avec un code unique) dans les envois d'information ; essai de l'en-tête `List-Unsubscribe`. |
| Rebonds | Relève des boîtes par Outlook toutes les 5 minutes : adresses inexistantes bloquées, désinscriptions appliquées, réponses humaines laissées dans la boîte. |
| Tableau de bord | Contacts, envois, rebonds, désinscriptions, volumes par adresse, campagnes en cours. |
| RGPD | Base chiffrée (AES-256) sur le poste, clé protégée par Windows, clé de secours, journal infalsifiable, aucun suivi d'ouverture ni de clic. |

Pas encore dans le prototype : éditeur glisser-déposer, sauvegardes automatiques, purge automatique, verrouillage après inactivité, envois programmés, mises à jour automatiques.

## Documentation

- [Guide d'installation et de test](docs/GUIDE-INSTALLATION.md) : pour l'utilisateur du logiciel.
- [Note pour le service informatique](docs/SERVICE-INFORMATIQUE.md) : rien d'obligatoire ; droits sur les boîtes partagées et délivrabilité du domaine.

## Pour les développeurs

Electron + TypeScript, React + Mantine, automatisation COM d'Outlook classique via un PowerShell caché (`src/main/outlook-bridge.ps1`), SQLite chiffrée (better-sqlite3-multiple-ciphers / SQLCipher), ExcelJS.

```bash
npm install          # installe et recompile le module SQLite pour Electron
npm run dev          # lance le logiciel en mode développement
npm run typecheck    # vérifie les types
npm test             # tests automatiques (après : npm rebuild better-sqlite3-multiple-ciphers)
npm run dist:win     # fabrique l'installateur Windows dans dist/
```

Organisation du code :

- `src/main/` : le moteur (base, pont Outlook, envoi, relève des boîtes, import). Seul à toucher la base et Internet.
- `src/preload/` : le pont sécurisé entre moteur et interface.
- `src/renderer/` : l'interface (React).
- `src/shared/` : types et liste des actions communes.
- `tests/` : tests automatiques (Vitest).

**Ce dépôt est public : n'y mettez jamais de données réelles** (fichiers d'élèves, adresses de l'établissement).

Licence MIT.
