# Sécurité, confidentialité et limites de Blacture

Document de référence pour la version 1.0. La revue des 19 et 20 décembre 2026 couvrait la version 0.8.22, les correctifs de la 0.8.23 et leur distribution. La démo a fait l’objet d’un contrôle d’isolation distinct. Le projet est un lecteur personnel open source maintenu par [lblavy](https://github.com/lblavy).

## Votre bibliothèque et vos données locales

Blacture fonctionne dans le navigateur ou comme application web installable (PWA). Les ouvrages importés, les images, la progression, les signets, les notes, les dossiers, les onglets, les préférences et les index de recherche sont conservés dans le stockage de votre profil de navigateur. Ils restent disponibles hors ligne tant que le navigateur conserve ces données. La persistance est demandée lorsque le navigateur la propose. Un effacement des données du site, un changement de profil ou une réinstallation peut faire disparaître les copies locales.

Les données sont isolées par origine et profil de navigateur. Utilisez [blacture.blavy.eu](https://blacture.blavy.eu/) comme adresse habituelle. Les autres adresses du projet peuvent avoir leur propre stockage. Blacture ne chiffre pas lui-même les ouvrages, les annotations ni les index. Toute personne ou extension disposant d'un accès au profil ou à l'appareil peut potentiellement accéder à ces informations. Protégez votre session et votre appareil.

## Démonstration

La [démo](https://demo.blacture.blavy.eu/) dispose de son propre site et de ses propres bases locales. Elle charge uniquement les extraits publics fournis. L’import personnel et la synchronisation Google Drive y sont désactivés. Les annotations que vous y ajoutez restent dans ce profil de navigateur. Sur un appareil partagé, utilisez **Paramètres → Réinitialiser la démo** avant de partir. Cette opération rétablit les exemples et efface les notes de démonstration. Elle conserve les préférences d’affichage.

## Google Drive, une synchronisation facultative

Vous pouvez utiliser le lecteur avec une bibliothèque locale, sans connecter de compte. Si vous activez Google Drive, les échanges se font directement entre votre navigateur et Google. L'application utilise l'autorisation `drive.file` pour gérer les fichiers créés ou ouverts avec Blacture. Elle lit l'identifiant de permission du compte pour associer les échanges à la bonne bibliothèque. Elle ne demande pas l'accès à l'ensemble de votre Drive, à vos e-mails ou à vos contacts.

Lors de la première association, vérifiez le compte Google choisi dans le dialogue de consentement. Blacture associe la bibliothèque à l'identifiant du compte qui a été autorisé. Une sélection initiale erronée peut associer la bibliothèque à un autre compte. En cas de doute, vérifiez le compte avant de lancer une synchronisation.

La synchronisation envoie les ouvrages rendus (titres, texte et images), leurs identifiants, les états et positions de lecture, les signets et notes, les dossiers, les onglets, la dernière consultation et les informations techniques nécessaires à la convergence entre appareils, notamment les événements horodatés. Les index et requêtes de recherche, les choix d'apparence et les sauvegardes exportées ne sont pas envoyés par la synchronisation.

Le jeton d'accès Google reste en mémoire pendant la session. Le navigateur peut charger Google Identity Services dès l'ouverture du volet Drive dans les paramètres, même avant le consentement, ou au démarrage si la synchronisation est activée. Le code de Google fait partie des composants tiers auxquels le navigateur doit faire confiance. Les autorisations sont régies par Google et peuvent expirer ou être retirées. Consulter les [autorisations Drive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) et les [règles d'utilisation des données Google](https://developers.google.com/terms/api-services-user-data-policy).

La synchronisation utilise des fichiers dans votre Drive personnel. Ils sont lisibles par Google selon ses conditions de service et par les personnes ayant un accès adéquat aux fichiers ou dossiers. Les données ne bénéficient pas d'un chiffrement supplémentaire par Blacture. Gardez le dossier Blacture privé. L'application vérifie la destination des transferts et suspend les échanges concernés lorsqu'elle détecte un dossier partagé. Une modification des permissions pendant un échange ou un partage effectué ultérieurement reste possible dans Drive. Les quotas Google Drive, la connexion et les limites techniques de l'appareil peuvent retarder ou interrompre les transferts. Gardez une copie locale et des sauvegardes adaptées à la valeur de vos données.

Les données obtenues grâce aux API Google servent à la synchronisation et au fonctionnement de votre bibliothèque. Le code de Blacture ne les transmet pas à un service d'analyse, de publicité, d'entraînement de modèle ou à un serveur applicatif de l'éditeur. La connexion et les traitements de Google restent soumis à ses propres conditions et règles de confidentialité. [Confidentialité Google](https://policies.google.com/privacy).

Dans les paramètres, vous pouvez déconnecter Drive. Cette action arrête la synchronisation sur cet appareil, nettoie les liens locaux de reprise des transferts inachevés et conserve votre bibliothèque locale. Les sessions de transfert ouvertes chez Google peuvent subsister jusqu'à leur expiration. La révocation du consentement se fait depuis les [connexions de votre compte Google](https://myaccount.google.com/permissions). Elle peut affecter les autres appareils utilisant la même autorisation. La reconnexion automatique optionnelle dépend de Google et peut nécessiter un geste manuel si elle échoue. Google recommande un geste utilisateur pour renouveler un jeton expiré. [Modèle de jeton Google](https://developers.google.com/identity/oauth2/web/guides/use-token-model).

## Recherche textuelle et sémantique

Les recherches parcourent les ouvrages locaux. Les rapprochements sémantiques utilisent un modèle multilingue statique d'environ 15 Mo, téléchargé depuis le site Blacture lors du premier usage, puis mis en cache et vérifié par empreinte SHA-256. Le modèle et son tokenizer sont distribués avec leur licence et leur provenance. Les textes, requêtes, extraits et vecteurs sont calculés dans le navigateur. Les index dérivés restent locaux et sont reconstruits au besoin. Ils contiennent des passages de vos ouvrages et sont supprimés lors de l'actualisation du catalogue après suppression ou remplacement de l'édition. Si l'application est interrompue, le nettoyage est repris lors d'une actualisation ultérieure.

L'index ne fait pas partie des sauvegardes et peut être recréé. Les résultats sémantiques sont des rapprochements calculés et peuvent être incomplets ou peu pertinents, notamment pour des nuances de sens ou des négations. Le modèle ne génère pas d'explications. [Modèle utilisé et licence](https://huggingface.co/univo-models/static-similarity-mrl-multilingual-int8-128).

La correction orthographique, la correction automatique et la mémorisation des champs de recherche et de note sont désactivées dans la mesure permise par le navigateur. Un clavier virtuel, une extension, un outil de saisie ou les réglages du système peuvent encore traiter le texte saisi en dehors de Blacture.

## Ouvrages, sauvegardes et suppression

Le lecteur importe les formats Markdown, EPUB, MOBI et PDF texte illustré. Les documents sont analysés localement. Le rendu HTML est filtré et les ressources distantes des documents ne sont pas téléchargées automatiquement. Un lien externe activé volontairement ouvre le site de destination. Les très gros fichiers ou fichiers atypiques peuvent dépasser les ressources disponibles de l'appareil. L'import peut être interrompu.

Vous pouvez exporter une sauvegarde par ouvrage ou de toute la bibliothèque, puis la restaurer avec Importer. Le fichier `.blacture` est lisible sans chiffrement applicatif. Conservez-le dans un emplacement protégé. Les contrôles d'intégrité détectent les altérations de structure et de contenu, mais ne garantissent pas l'identité de son auteur. Importez des documents et sauvegardes provenant de sources auxquelles vous faites confiance.

Supprimer un ouvrage dans la bibliothèque retire le suivi et le contenu local. Si Drive est activé, la suppression logique est propagée aux autres appareils lors des échanges. Des données historiques peuvent subsister dans Drive ou sur un appareil qui n'a pas encore synchronisé. Une sauvegarde exportée reste sous votre contrôle. Pour supprimer toutes les données d'une bibliothèque, faites d'abord une sauvegarde si vous souhaitez la conserver, déconnectez Drive, puis effacez les données du site dans les paramètres de Chrome. Pour effacer les fichiers distants et leurs éventuelles copies, utilisez séparément Google Drive. Ces opérations ne garantissent pas un effacement physique de tous les supports ni des copies effectuées par des tiers.

## Hébergement et sécurité du site

Le site public est hébergé par Cloudflare Pages et distribue les fichiers statiques de l'application via HTTPS. Les visites, mises à jour et téléchargements du modèle peuvent produire des traces techniques ordinaires chez l'hébergeur, par exemple l'adresse IP et les ressources demandées. Leur traitement dépend de l'hébergeur et de la configuration du service. Blacture ne comporte pas de mécanisme applicatif de suivi publicitaire ni de serveur qui recueille les ouvrages. [Confidentialité Cloudflare](https://www.cloudflare.com/privacypolicy/).

Le code utilise des restrictions de contenu (CSP), interdit l'intégration de l'application dans une iframe externe et limite les destinations réseau. La bibliothèque est local-first et l'éditeur n'exploite aucun stockage centralisé des ouvrages. Le navigateur, l'hébergement, le code distribué et Google Identity Services font partie des éléments auxquels l'utilisateur doit faire confiance.

Utiliser Blacture implique de faire confiance au mainteneur et aux futures mises à jour du site. Une compromission d'un compte de publication ou d'un composant de confiance pourrait altérer le code fourni au navigateur et permettre l'accès à la bibliothèque locale ou l'utilisation d'une autorisation Drive active. Les contrôles de publication, l'authentification forte et la limitation des permissions contribuent à réduire ce risque. Gardez Chrome et votre système à jour.

Les versions des dépendances et leurs empreintes sont conservées dans `package-lock.json`. Le projet contrôle séparément les vulnérabilités connues et les secrets potentiellement exposés dans le dépôt. Les identifiants OAuth Web publics sont distincts des secrets d'authentification. Les secrets, jetons et ouvrages privés restent hors du dépôt. Les contrôles sont repris lors des changements significatifs et dans la maintenance courante.

## Revue et signalement

La revue a porté sur le dépôt, la distribution 0.8.23, les imports et restaurations, les recherches, le stockage local et la synchronisation. Les 39 ressources publiques de la distribution ont été comparées au ZIP de référence. Les tests ont utilisé des données synthétiques dans des profils isolés. Les contrôles de séparation des bibliothèques et de révocation ont également été effectués avec deux comptes Google distincts. Il s'agit d'une revue proportionnée au projet, avec les limites décrites dans ce document, sans certification de sécurité.

Pour signaler une vulnérabilité de manière confidentielle, utilisez le [signalement privé GitHub](https://github.com/lblavy/blacture/security/advisories/new) lorsqu'il est disponible. Ne publiez pas de documents personnels, de jetons ni de détails permettant d'accéder à une bibliothèque dans un ticket public. Si le formulaire privé est indisponible, contactez le mainteneur par un canal privé avant de lui transmettre les détails.
