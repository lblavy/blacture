# Blacture

**Une liseuse hors ligne pour Windows et Android.** Je peux comparer deux passages, prendre des notes et reprendre ma lecture sur l’autre appareil.

[Essayer la démo](https://demo.blacture.blavy.eu/) · [Ouvrir Blacture](https://blacture.blavy.eu/) · [English](README.md) · [Version 1.0](CHANGELOG.md)

Je lisais une anthologie du *Dao De Jing*. Je passais mon temps à naviguer entre les traductions et les commentaires. Si je vais voir ce qui se dit au chapitre 42, j’ai quand même envie de reprendre ma lecture au chapitre 3. Blacture garde donc deux repères, le dernier passage consulté et le premier qu’il me reste à lire.

> **Projet personnel · V1 en ligne**
>
> **Mon rôle** — Conception, priorisation, pilotage du développement avec Codex et validation sur Windows et Android.
>
> **Technos** — TypeScript, HTML, CSS, Vite, IndexedDB, Google Drive, Cloudflare Pages.

[![La bibliothèque du Nautilus sur ordinateur et le même chapitre en mode nuit sur téléphone](docs/images/blacture.jpg)](https://demo.blacture.blavy.eu/)

## 1. Aperçu de l’application

**Pour essayer en une minute**, ouvrez *Vingt mille lieues sous les mers* dans la [démo](https://demo.blacture.blavy.eu/). Touchez la phrase surlignée dans la bibliothèque du Nautilus. Revenez dans la bibliothèque de Blacture et cherchez `le capitaine Nemo` pour le retrouver dans un deuxième roman. Aucun compte à créer.

| [Bibliothèque](docs/images/library.png) | [Comparaison](docs/images/compare.png) |
|:---:|:---:|
| ![Trois romans de Jules Verne](docs/images/library.png) | ![Le capitaine Nemo dans deux romans](docs/images/compare.png) |
| Chaque ouvrage affiche la progression et le temps de lecture restant. | On peut faire défiler chaque passage indépendamment. |
| **[Recherche](docs/images/search.png)** | **[Prise de notes](docs/images/note.png)** |
| ![Résultats avec extraits et chapitres](docs/images/search.png) | ![Note sous le passage sélectionné](docs/images/note.png) |
| Un résultat ouvre le livre au bon endroit. La liste reste dans son onglet. | La note reste attachée au texte sélectionné. On la retrouve dans les signets. |

Blacture importe du Markdown, de l’EPUB, du MOBI classique et du PDF texte illustré. La mise en page des PDF peut changer. Pour un document scanné, il faut d’abord passer par un outil de reconnaissance de caractères.

## 2. Conception et pilotage du projet

J’ai commencé par les deux questions qui pouvaient remettre en cause le projet. Est-ce que le livre se rouvre sans réseau après un redémarrage du téléphone ? Est-ce que je retrouve sur le PC le passage lu sur Android ? J’ai testé le stockage avec 150 Mo de données fictives et la synchronisation avec un simple compteur partagé.

Au début, je testais chaque évolution sur les deux appareils. J’y passais trop de temps. J’ai regroupé les validations par parcours, par exemple importer un livre sur le PC, le lire hors ligne sur le téléphone, puis retrouver sa progression sur le PC. Entre deux validations, les tests automatisés couvraient les régressions.

**Une fonctionnalité que j’ai écartée.** J’avais prévu de télécharger les gros ouvrages par partie. J’ai récupéré sans difficulté un ouvrage d’environ 8 000 pages sur mon matériel. J’ai donc gardé le téléchargement du livre entier. La décision et les autres arbitrages sont dans le [backlog](BACKLOG.md#b26--téléchargement-sélectif-par-partie-f10).

## 3. Architecture

Une seule application web installable pour les deux plateformes. Cloudflare Pages distribue les fichiers statiques. Le navigateur conserve l’application hors ligne grâce à un service worker. Il n’y a pas de serveur applicatif à exploiter.

<picture>
  <source media="(max-width: 700px)" srcset="docs/images/architecture-fr-mobile.svg">
  <img src="docs/images/architecture-fr.svg" alt="L’import, le stockage et la recherche se font sur l’appareil. Google Drive assure la synchronisation facultative. Cloudflare Pages distribue l’application.">
</picture>

- **Import.** Un Web Worker convertit les quatre formats vers un modèle commun. Les signets, la progression et la recherche fonctionnent ensuite de la même façon.
- **Recherche.** La recherche sémantique combine les mots et le sens des passages. Au premier usage, l’appareil télécharge un modèle multilingue et calcule les vecteurs localement. Les recherches suivantes réutilisent l’index.
- **Synchronisation.** Le navigateur échange directement avec le Drive de l’utilisateur. Sans compte, on peut aussi exporter toute sa bibliothèque dans un fichier `.blacture` et le restaurer via **Importer**.

## 4. Quelques problèmes rencontrés et solutions retenues

**Un chapitre lu sur Android mettait parfois plusieurs minutes à apparaître sur le PC.** J’ai fait reproduire le problème avec un Drive simulé contenant 2 000 ressources et 210 lots de suivi. À chaque relance, Blacture téléchargeait à nouveau les 210 lots. L’application mémorise désormais les lots vérifiés et ne liste les images que si elle en a besoin. [Sur le même test](BACKLOG.md#b30--accélérer-la-synchronisation-de-la-progression-f11-f12), on est passé de **210 à 0 téléchargements de lots déjà connus**.

**Une rubrique décochée restait à 0 % quand je la relisais.** L’état manuel « non lu » masquait la nouvelle progression. Décocher remet maintenant le suivi à zéro et la lecture le fait repartir. S’il y a des sous-rubriques, Blacture indique combien seront touchées et demande confirmation.

**Sur Android, il ne restait que quelques lignes à lire une fois le clavier ouvert.** J’avais essayé de partager l’écran entre la liseuse et une appli de notes. J’ai intégré la note sous le passage, avec une séparation réglable. Le texte reste visible et on peut continuer à le faire défiler.

## 5. Développement assisté par IA

Je mène Blacture seul. En tant que Product Owner, je fixe les priorités et les critères d’acceptation. Dans Codex, l’agent principal joue le rôle de Tech Lead. Il fait appel à cinq spécialistes selon le sujet.

| Agent Codex | Son rôle en pratique |
|---|---|
| [**Tech Lead**](AGENTS.md) | Me propose des options techniques, répartit le travail et vérifie le résultat avant de me le soumettre. |
| [**Reviewer**](.codex/agents/reviewer.toml) | Relit le code sans le modifier. Il a repéré qu’un deuxième onglet pouvait bloquer la réinitialisation de la démo. |
| [**Developer**](.codex/agents/developer.toml) | Reproduit le blocage dans un test, puis corrige le code pour que la réinitialisation reprenne dès que l’autre onglet se ferme. |
| [**QA Engineer**](.codex/agents/qa_engineer.toml) | Teste le parcours de façon indépendante. Après une réinitialisation hors ligne de la démo, le livre témoin doit rester dans la bibliothèque personnelle. |
| [**Security Engineer**](.codex/agents/security_engineer.toml) | Contrôle les accès. La démo peut-elle lancer une connexion Google ou ouvrir ma bibliothèque personnelle ? |
| [**Performance Engineer**](.codex/agents/performance_engineer.toml) | Mesure l’effet des corrections. Sur un Drive simulé, les téléchargements inutiles au démarrage sont passés de 210 à zéro. |

J’ai gardé les arbitrages, les essais sur appareils réels, la gestion des comptes et les mises en production. Un test à 360 px vérifie qu’un bouton reste accessible. Pour savoir si je pouvais lire et écrire confortablement avec le clavier ouvert, il m’a fallu essayer sur mon téléphone.

## 6. Qualité et sécurité

| Contrôle de la V1 | Résultat |
|---|---|
| Tests unitaires et d’intégration | 1 096 réussis. Couverture de 92,99 % des lignes et 85,30 % des branches. |
| Parcours Chrome | 114 sur 115 lors du dernier passage complet. Le test de restauration hors ligne ouvrait le sommaire trop tôt. Il attend désormais l’affichage du texte et passe à 360 et 1 120 px. |
| Dépendances et secrets | Aucune alerte lors de l’audit npm et du contrôle Gitleaks de la V1. |

La démo a son propre domaine et ses propres bases. Elle fonctionne sans import personnel ni connexion Google. Un [test d’isolation](tests/e2e/demo.spec.ts) ouvre les deux sites dans le même profil, réinitialise la démo hors ligne et vérifie que le livre témoin est toujours présent dans la bibliothèque personnelle.

Pour la synchronisation, Blacture demande l’autorisation Google `drive.file`. Les recherches et leur index restent sur l’appareil. Blacture n’ajoute pas de chiffrement aux livres et aux notes. [Contrôles qualité](QUALITY.md) · [Sécurité, confidentialité et limites](SECURITY.md)

## 7. Installation et développement

Pour lire, ouvrez [Blacture](https://blacture.blavy.eu/) dans Chrome, puis choisissez **Importer**. L’installation depuis le menu du navigateur est facultative. Avant de passer hors ligne, laissez l’application terminer sa préparation.

Pour développer, utilisez Node 24 à partir de 24.12 et npm 11 à partir de 11.6.2. Le premier lancement télécharge une [version fixe du modèle](src/reader/semantic-model-manifest.ts) et vérifie ses empreintes.

```sh
npm ci
npm run dev
```

| Besoin | Commandes |
|---|---|
| Lecteur local sans Drive | `npm run build` puis `npm run preview` |
| Démo Jules Verne | `npm run build:demo` puis `npm run preview:demo` |
| Typage, lint, formatage, couverture et duplication | `npm run quality` |
| Parcours Chrome avec profils isolés et Drive simulé | `npm run test:e2e` |

## 8. Documentation et licence

[Spécifications](SPECIFICATIONS.md) · [Architecture](ARCHITECTURE.md) · [Backlog](BACKLOG.md) · [Guide de développement](scripts/README.md) · [Données de test](samples/README.md) · [Notes de version](CHANGELOG.md)

Code sous [GPLv3](LICENSE). Les [textes et illustrations de la démo](demo/README.md) et le [modèle de recherche](https://huggingface.co/univo-models/static-similarity-mrl-multilingual-int8-128) ont leurs propres crédits et conditions.
