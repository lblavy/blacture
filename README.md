# Blacture

Lecteur personnel d'ouvrages structurés, local-first, pour Windows et Android. Le dépôt est public. Les ouvrages de validation restent dans le dossier local ignoré par Git.

## Objectif

Lire confortablement des ouvrages personnels sur plusieurs appareils, y compris hors connexion, sans perdre la progression lors de consultations non linéaires. L'application distingue le dernier emplacement consulté du premier passage restant à lire. Elle suit les passages parcourus et agrège leur état dans un sommaire hiérarchique et dans la bibliothèque.

## Périmètre initial

- Un bouton pour importer un Markdown enrichi autonome ou restaurer une sauvegarde `.blacture`.
- Bibliothèque locale, lecture HTML responsive, navigation hiérarchique de profondeur variable, recherche de confort typographique.
- Progression automatique, corrections manuelles et reprise à la dernière consultation ou au premier passage non lu. Les signets personnels peuvent conserver un passage surligné, un repère à traiter et une note.
- PWA installable sur Windows et Android, fonctionnement hors ligne et synchronisation facultative via le Google Drive personnel de l'utilisateur.
- Modèle de lecture commun. L’EPUB, le MOBI et le PDF texte illustré sont prévus après le socle Markdown, en conservant Google Drive comme seul stockage distant facultatif.

Les trois ouvrages du Dao De Jing sont un corpus de validation, pas un modèle imposé au lecteur. Le plus gros Markdown fait environ 80 Mo, avec images incorporées ; son PDF de référence fait 251 Mo pour 7 864 pages. Les sources éditoriales ne doivent jamais être modifiées par le lecteur. La chaîne de publication PDF reste indépendante.

## Documentation de référence

| Fichier | Rôle |
|---|---|
| [AGENTS.md](AGENTS.md) | Consignes de travail et orchestration de Codex |
| [SPECIFICATIONS.md](SPECIFICATIONS.md) | Comportements attendus, décisions et questions ouvertes |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Contraintes, pistes techniques et arbitrages |
| [QUALITY.md](QUALITY.md) | TDD, seuils, stratégie de test et Definition of Done |
| [SECURITY.md](SECURITY.md) | Sécurité, confidentialité et limites d'utilisation |
| [BACKLOG.md](BACKLOG.md) | Étapes, critères d'acceptation et suivi |
| [samples/README.md](samples/README.md) | Corpus de test local et confidentialité |
| [scripts/README.md](scripts/README.md) | Prérequis et commandes de validation locale |

## Démarrage

La stack validée utilise TypeScript strict, HTML/CSS et Vite. La PWA est prévue sur [blacture.blavy.eu](https://blacture.blavy.eu/), avec Cloudflare Pages et un Service Worker. B01/B01a ont validé le socle avec un prototype synthétique. L’importeur applicatif est réalisé en B02. Les [commandes locales](scripts/README.md) et le [backlog](BACKLOG.md) décrivent les preuves et travaux en cours.

La connexion à Drive est facultative. Elle partage la bibliothèque, le dernier ouvrage consulté, la progression et les signets entre les appareils associés au même compte Google. Les ouvrages stockés sur l’appareil restent lisibles hors ligne. La publication publique de l'application, y compris sur Google Play, reste hors périmètre.
