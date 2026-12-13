# Développement et contrôles locaux

Depuis la racine, installer les dépendances verrouillées avec `npm ci`. Utiliser Node 24.12+, npm 11.6.2+ et le Chrome déjà installé. `npm run dev` démarre le serveur local. `npm run build` produit le dossier `dist/`. `npm run preview` sert ce build pour vérifier le Service Worker et l’import.

| Commande | Contrôle |
|---|---|
| `npm run quality` | Typage, lint, complexités, formatage, couverture et duplication TypeScript/HTML/CSS. |
| `npm test` | Tests Vitest sans seuil de couverture. |
| `npm run test:e2e` | Build puis parcours Playwright Chrome pour l’import, le lecteur et la réouverture hors ligne, sur des origines loopback isolées. Sous Windows, inclut l’installation et la relance en mode autonome dans un profil temporaire. |
| `npm run quality:audit` | Audit des dépendances npm. |
| `pwsh -NoProfile -File scripts/scan-secrets.ps1` | Gitleaks sur l’historique accessible, l’index, le diff suivi et les fichiers non suivis non ignorés. |

Les seuils et les preuves système figurent dans [QUALITY.md](../QUALITY.md). Lancer une seule couverture à la fois dans le même dossier de rapports. Réserver les parcours Android du sélecteur et de son annulation au téléphone réel. Les mesures de l’émulateur sont consignées à part.

### Lancement des tests Chrome sous Windows

Les suites Playwright versionnées passent par `tests/e2e/chrome-launch.ts`. Le lanceur fusionne les commutateurs de Playwright et du scénario avec `AutofillAiWalletPrivatePasses,AutofillAmbientAutofill` dans un seul `--disable-features`. Il demande à Chrome de confirmer la ligne de commande via CDP, qui exige `--enable-automation`. Cette protection couvre également le profil persistant et la relance de la PWA installée. Les réglages Windows et les profils personnels restent sous la responsabilité du propriétaire. [Incident Chromium 541310282](https://issues.chromium.org/issues/541310282) · [Protocole CDP Browser](https://chromedevtools.github.io/devtools-protocol/tot/Browser/#method-getBrowserCommandLine)

Les sondes historiques dans `work/` et les lancements hors Playwright versionné demandent une vérification de leur propre commande avant réutilisation. Retirer le contournement après validation d’une version corrigée sur un essai Windows contrôlé. La version Playwright est verrouillée et son test de lanceur contrôle la lecture de ses commutateurs au changement de version.

Pour un essai contrôlé, exécuter `scripts/check-chrome-auth.ps1` depuis un PowerShell administrateur et conserver uniquement `RecordId`. Lancer le test Chrome gardé dans une session normale. Reprendre ensuite la même commande de lecture avec `-AfterRecordId <nombre>`. Elle affiche seulement les compteurs d’échecs Chrome `4625`, de mauvais mot de passe parmi ceux-ci et de verrouillages `4740` sur la fenêtre. Un refus de lecture invalide la mesure. [Journal Windows Sécurité](https://learn.microsoft.com/windows-server/identity/ad-ds/plan/appendix-l--events-to-monitor)

## Distribution PWA

Le propriétaire publie le contenu de `dist/` dans le projet Cloudflare Pages existant. `index.html`, `manifest.webmanifest`, `service-worker.js` et `_headers` doivent se trouver à la racine du déploiement. Utiliser [blacture.blavy.eu](https://blacture.blavy.eu/) pour l’installation et les mises à jour afin de conserver le stockage associé à cette origine.

Dans Chrome, ouvrir cette adresse, puis cliquer sur **Installer Blacture** si l’application le propose, ou utiliser le menu d’installation du navigateur. Relancer depuis l’icône système une fois la préparation hors ligne terminée. L’état de préparation disparaît quand le cache est prêt. Blacture demande automatiquement le stockage persistant quand un premier ouvrage est disponible. Une ligne au bas des **Paramètres** indique l’état confirmé par le navigateur. En cas de refus ou d’échec, le bouton **Réessayer** est accessible dans les notifications du bandeau. Lorsqu’une version est prête, **Mettre à jour** recharge l’application après les écritures en cours. Vérifier la reprise de lecture après la mise à jour et hors connexion avec un ouvrage déjà importé.

Lors du premier passage depuis une version antérieure à B05, attendre la fin de l’import avant d’appliquer la mise à jour. L’ancienne version reste chargée jusqu’au premier rechargement.

**Icône Android.** Chrome peut conserver l’ancienne icône d’une PWA installée après une mise à jour si la différence visuelle dépasse son seuil. Dans ce cas, ouvrir d’abord l’origine de Blacture dans un onglet Chrome normal et vérifier que la bibliothèque et la progression y sont présentes. Exporter une sauvegarde indépendante des ouvrages à protéger si nécessaire. Retirer ensuite uniquement l’application Blacture depuis les paramètres Android et conserver les données du site si Chrome propose de les effacer. Vérifier la bibliothèque dans le même onglet avant de réinstaller Blacture à la même adresse. Cette procédure a permis d’afficher le sage sur le téléphone lors de la validation de la 0.8.7. [Gestion des changements d’icône dans Chromium](https://chromium.googlesource.com/chromium/src/+/main/chrome/android/java/src/org/chromium/chrome/browser/webapps/WebApkUpdateManager.java#703) · [Données du site lors de la désinstallation](https://chromium.googlesource.com/chromium/src/+/main/components/webapps/docs/android_registration_and_permissions.md#uninstallation-and-data-clearing-details)

### Synchronisation Google Drive

Renseigner `VITE_DRIVE_CLIENT_ID` avec l’identifiant public du client OAuth Web dans `.env.release.local`, ignoré par Git, ou dans l’environnement de compilation. Préparer l’archive destinée à la production avec `npm run build:release`. Cette commande exige le mode production et s’arrête si l’identifiant manque ou est mal formé. `npm run build` permet aussi de produire une version locale sans Drive. Avant publication, vérifier que les deux vues ouvrent le panneau **Google Drive** dans le build à distribuer. Le propriétaire conserve l’origine JavaScript autorisée `https://blacture.blavy.eu`, l’audience External et le seul scope `drive.file`. Le jeton reste en mémoire tant que l’application fonctionne. [Autorisation Google](https://developers.google.com/identity/oauth2/web/guides/use-token-model)

Dans **Paramètres → Google Drive**, **Connecter Google Drive** active la synchronisation de la bibliothèque et de la progression. L’application échange les ouvrages en arrière-plan avec le compte associé. Lorsque Google demande un nouveau jeton, la commande **Reprendre Google Drive** relance l’autorisation. **Déconnecter Google Drive** arrête les échanges et conserve la bibliothèque locale et l’association. Pour utiliser un autre compte, ouvrir Blacture dans un profil de navigateur distinct.

Le checkpoint Drive utilise un ouvrage fictif sur Windows et Android. Après connexion des deux appareils au même compte, importer ou lire sur l’un et vérifier la réception sur l’autre. Fermer l’application et la relancer hors ligne pour vérifier la copie locale et la progression.

Le prototype B01 reste disponible dans `work/pwa-b01/`. Les ouvrages privés sont sélectionnés en lecture seule et leurs données sont traitées dans le navigateur, sans ajout au build.

### Sauvegarde locale et révisions

Dans **Mes ouvrages**, ouvrir le menu **…** du titre voulu et cliquer sur **Exporter la sauvegarde**. Le navigateur télécharge un fichier `.blacture`. Pour contrôler le fichier, ouvrir **Paramètres → Restaurer une sauvegarde** puis choisir **Vérifier la sauvegarde**. **Restaurer l’ouvrage** récupère le contenu et le suivi si l’ouvrage est absent du catalogue local. Ces opérations fonctionnent hors ligne une fois l’application chargée sur l’appareil.

Pour réimporter une version corrigée, ouvrir le menu de l’ouvrage dans la bibliothèque, choisir **Remplacer l’ouvrage**, sélectionner le Markdown et confirmer le remplacement. La bibliothèque tient une seule entrée par ouvrage remplacé. **Exporter l’édition précédente** récupère le contenu et le suivi d’origine. Avant un nouveau remplacement, exporter cette copie si elle doit être conservée.

Pour revenir à l’ancienne édition sur le même appareil, exporter d’abord l’ancienne édition et la version actuelle depuis le menu de l’ouvrage. Dans ce même menu, confirmer **Retirer de cet appareil**, puis restaurer le fichier de l’ancienne édition depuis les paramètres. Le retrait porte sur les données locales de cet ouvrage. Les fichiers Drive restent disponibles.

La base locale utilise le schéma 5 depuis B07. Pour rétablir l’application après son ouverture, utiliser une version compatible avec ce schéma. Mettre à jour les deux appareils avant de travailler avec une révision sur Drive. Blacture adopte automatiquement une révision directe et vérifiée lorsque l’ouvrage est fermé et que la sauvegarde locale peut être préservée. S’il faut renouveler une sauvegarde existante, une confirmation est disponible dans **Paramètres → Google Drive**.

Les preuves historiques Tauri, MAUI et Smart App Control sont dans [BACKLOG.md](../BACKLOG.md). La copie locale ignorée `work/tauri-b01/` conserve le shell Tauri, ses scripts et son verrou d’origine. Le projet Rust et Android historique reste dans `src-tauri/`. Les prototypes MAUI et PWA B01 restent dans `work/`.
