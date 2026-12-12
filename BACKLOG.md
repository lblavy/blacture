# Backlog de Blacture

## Vue d’ensemble

Mettre la vue d’ensemble à jour en même temps que la fiche lors d’un ajout ou d’un changement de statut, de priorité ou d’estimation. Chaque ticket figure une seule fois. À sa clôture, déplacer sa ligne dans la seconde table. Le tiret indique une estimation non renseignée.

### Tickets ouverts

Afficher dans l’ordre les tickets **En validation**, **En cours**, **À faire**, puis **Bloqué** le cas échéant. À statut égal, suivre les priorités indiquées dans le backlog.

| Item | Sujet | Statut | Effort | Complexité | Risque | Repère |
|---|---|---|---|---|---|---|
| B22 | Choix du thème | À faire | M | Moyenne | Moyen | Non planifié, périmètre à arbitrer |
| B35 | Copie d’un passage avec son contexte | À faire | XS à S | — | — | Candidat, préparation locale avant partage explicite |
| B44 | Historique de navigation dans un ouvrage | À faire | — | — | — | Retour rapide entre passages liés à cadrer |
| B36 | Recherche textuelle dans la bibliothèque | À faire | — | — | — | Différé, besoin transversal récurrent à confirmer |
| B37 | Recherche sémantique locale | À faire | — | — | — | Différé, limites de la recherche textuelle à démontrer |
| B38 | Comparaison entre ouvrages | À faire | — | — | — | Différé, fréquence et intérêt des comparaisons à confirmer |
| B39 | Rapprochements sémantiques entre ouvrages | À faire | — | — | — | Différé, pertinence et fréquence à démontrer |
| B40 | Explication assistée d’un passage | À faire | — | — | — | Différé, besoin résiduel après B35 à confirmer |
| B41 | Accès à Blacture via MCP | À faire | — | — | — | Différé, accès à un corpus évolutif à justifier |
| B42 | Ergonomie de la prise de notes sur mobile | À faire | — | — | — | Différé, besoin restant à observer après B25 |

### Tickets clos

| Item | Sujet | Statut | Effort | Complexité | Risque | Repère |
|---|---|---|---|---|---|---|
| B34 | Repères de passages à traiter | Fusionné | — | — | — | Périmètre repris dans B25 |
| B24 | Affiner le suivi de la rubrique active | Rejeté | — | — | — | Suivi actuel satisfaisant |
| B26 | Téléchargement sélectif par partie | Rejeté | — | — | — | Téléchargement complet satisfaisant sur le gros ouvrage du corpus |
| B28 | Résolution manuelle des passages ambigus | Rejeté | — | — | — | Migration automatique des correspondances fiables |
| B18 | Import EPUB | Terminé | M | Moyenne | Moyen | EPUB 2 et 3 à texte adaptable, 0.8.0 validée à l’usage |
| B47 | Import MOBI | Terminé | M | Moyenne | Moyen | MOBI classique, 0.8.0 validée à l’usage |
| B19 | Import PDF | Terminé | L | Élevée | Élevé | PDF texte illustré, 0.8.0 validée à l’usage, OCR différé |
| B43 | Classement des ouvrages en dossiers et sous-dossiers | Terminé | L | Élevée | Élevé | Usage validé en 0.7.16, cas limites corrigés en 0.7.17 |
| B46 | Alerte npm sur minimatch | Terminé | XS | Faible | Faible | Dépendance de développement corrigée, audit à zéro |
| B25 | Signets enrichis, surlignages et passages à traiter | Terminé | L | Élevée | Moyen | 0.7.15 validée à l’usage |
| B45 | Import Markdown avec une image intégrée volumineuse | Terminé | XS | Faible | Faible | Régression et rendu hors ligne vérifiés sur le ZIP 0.7.14 |
| B33 | Onglets de lecture entre ouvrages | Terminé | L | Élevée | Moyen | 0.7.8 déployée et alignement validé sur Windows |
| B32 | Estimation du temps de lecture | Terminé | S | Faible | Faible | Vitesse recalibrée en 0.7.5, validée à l’usage |
| B31 | Hiérarchie des titres dans le lecteur | Terminé | XS | Faible | Faible | Titres agrandis, validés à l’usage |
| B30 | Accélérer la synchronisation de la progression | Terminé | M à L | Élevée | Élevé | Échanges allégés en simulation et usage validé par le propriétaire |
| B29 | Ranger les fichiers Blacture dans Google Drive | Terminé | M à L | Moyenne | Élevé | Rangement Drive et affichage conditionnel de la commande validés |
| B17 | Feuilleter en conservant sa progression | Terminé | M | Moyenne | Moyen | Mode Feuilleter validé à l’usage |
| B23 | Confort de lecture | Terminé | M | Moyenne | Moyen | 0.6.7 validée par le propriétaire |
| B20 | Recherche dans le texte de l’ouvrage | Terminé | M à L | Élevée | Élevé | Recherche validée, clôture approuvée après l’ajustement 0.6.5 |
| B21 | Filtrage du sommaire | Terminé | S à M | Moyenne | Moyen | Filtre validé sur Windows et Android en 0.6.3 |
| B10 | Bibliothèque commune aux appareils | Terminé | L | — | Élevé | Bibliothèque partagée et synchronisation manuelle validées sur Android |
| B15 | Progression du contenu parcouru | Terminé | M | Élevée | Moyen | Lecture et affichage `< 1 %` validés sur la 0.6.2 |
| B16 | Simplification des corrections de progression | Terminé | M | Élevée | Moyen | Remise à zéro Android → Windows validée, convergence vérifiée en simulation |
| B09 | Reprise et signets dans le lecteur | Terminé | S pour la reprise, M à L pour les signets | — | — | Signets et échange Drive confirmés |
| B11 | Import unifié des ouvrages et sauvegardes | Terminé | L | — | Élevé | Restauration réelle, remplacement et fusion vérifiés |
| B13 | Défilement continu entre les rubriques | Terminé | M | Moyenne | Moyen | Lecteur et défilement validés au checkpoint |
| B12 | Messages d’import utiles à la lecture | Terminé | S | Faible | Moyen | Scénario Chrome d’import réussi |
| B14 | Verrouillage Windows pendant les tests Chrome | Terminé | M | Moyenne | Élevé | Options confirmées, aucun échec ni verrouillage constaté pendant l’essai |
| B00 | Faisabilité et choix techniques | Terminé | — | — | — | Choix intégrés aux documents de référence |
| B01 | Fondations techniques et assurance qualité | Terminé | M | Moyenne | Élevé | Socle PWA validé |
| B01a | Preuve de faisabilité Google Drive | Terminé | M | Élevée | Élevé | Preuve validée par le propriétaire |
| B02 | Importateur et modèle interne | Terminé | L | Élevée | Élevé | Import validé sur Windows et Android |
| B03 | Bibliothèque et lecteur local | Terminé | M | Moyenne | Moyen | Contrôles de lecture validés |
| B04 | Progression automatique et manuelle | Terminé | L | Élevée | Élevé | Seuils encore expérimentaux |
| B05 | Applications installables et hors ligne | Terminé | M | Moyenne | Moyen | Périmètre fonctionnel validé |
| B06 | Synchronisation Google Drive | Terminé | L | Élevée | Élevé | Échange entre Windows et Android validé |
| B07 | Éditions, récupération et stabilisation | Terminé | L | Élevée | Élevé | Checkpoint Windows et Android validé |
| B08 | Interface et expérience de lecture | Terminé | L | Moyenne | Moyen | Clôturé sur décision du propriétaire |

Le Tech Lead conserve les statuts (`À faire`, `En cours`, `En validation`, `Bloqué`, `Terminé`) et ajoute pour les items actifs les décisions, preuves et blocages utiles. Un item ne devient pas Terminé sur la seule base d'une intention ou d'un build. Voir `QUALITY.md`. Les étapes sont des résultats fonctionnels vérifiables, pas des micro-tâches imposant une approbation à chaque changement.

Consigner un correctif dans le ticket qui couvre son comportement, avec sa vérification. Créer une fiche dédiée lorsque le changement a des critères d’acceptation ou une validation propres.

Évaluer l'effort relatif, la complexité technique et l'incertitude/risque des tâches significatives. L'effort suit l'échelle XS (trivial et localisé), S (simple, solution connue), M (plusieurs composants ou tests significatifs), L (intégrations ou investigations importantes), XL (à décomposer). Utiliser faible, moyen ou élevé pour les deux autres dimensions. Affiner les estimations à mesure que les preuves arrivent. Consigner les durées réellement mesurées lorsqu'elles éclairent une décision.

## B15 — Progression du contenu parcouru (F06–F09)

**Statut** Terminé. Effort M, complexité élevée pour identifier le contenu parcouru dans un lecteur qui charge des passages à la demande, risque moyen pour la reprise et la compatibilité des progressions existantes.

**Décision validée** Le pourcentage représente le contenu parcouru à un rythme normal. Le changement de rubrique, les ronds du sommaire et les deux façons de reprendre restent utilisables. Le critère principal du checkpoint devient le parcours habituel, sans pause imposée à titre de test.

**Acceptation** Parcourir un tableau éditorial, une rubrique illustrée et du texte jusqu’à la rubrique suivante et voir leurs pourcentages monter. Le suivi couvre l’ensemble du contenu éditorial et inclut une image seule. Suivre un renvoi ou sauter via le sommaire et retrouver le passage intermédiaire avec **Continuer ma lecture**. Vérifier qu’une relecture, une correction manuelle, un changement de taille du texte ou une reprise sur l’autre appareil préservent les portions acquises. Vérifier aussi un bloc haut, une rubrique volumineuse et la convergence des observations hors ligne sur deux appareils.

**Mise en œuvre** Le suivi utilise les mêmes unités éditoriales et les mêmes lots de progression que B04–B11. Le parcours séquentiel acquiert les portions visibles d’un bloc par bandes, et le sommaire progresse à partir de la première portion positive. Le seuil historique de complétion s’applique aux unités intégralement acquises. Le défilement natif et la dernière consultation restent indépendants de l’écriture de ces portions. Les écritures régulières sont groupées avec au plus deux enregistrements par seconde, et un nouvel essai peut reprendre les mêmes portions après une erreur de stockage.

**Affichage des faibles progressions** Le sommaire et la bibliothèque affichent **< 1 %** dès qu’une lecture est détectée et que la part acquise reste inférieure à 1 %. L’ouverture d’un ouvrage recalcule son pourcentage de bibliothèque à partir des observations conservées.

**Vérification de l’affichage** Après l’ajustement, TypeScript, ESLint, Prettier et 620 tests Vitest réussissent. Les tests couvrent 0 %, une part positive inférieure à 1 %, le passage à 1 %, l’affichage en bibliothèque et le recalcul d’un ancien pourcentage arrondi. Le ZIP du checkpoint a été reconstruit avec 13 fichiers vérifiés, bundle `app-DLw7Wahs.js`.

**Preuves** Le cas du tableau à 0 % a été reproduit dans l’ancien build. Le parcours Chrome sur le nouveau build valide un tableau entier, une rubrique composée d’une image intégrée et l’avancement du texte, puis un saut par le sommaire et la reprise au premier passage omis. Une sonde Chrome à 390 × 844 avec gestes tactiles simulés a également réussi. Le test d’intégration de fusion Windows–Android vérifie que des observations complémentaires du même bloc convergent et que la reprise garde le passage sauté. La revue indépendante confirme le traitement de la molette lorsque Chrome a déjà déplacé le contenu, et la réémission après un échec IndexedDB. Le préfiltre réduit les mesures géométriques de 80 % dans une simulation JSDOM de cinq fragments de 1 000 blocs, mesure distincte de la fluidité sur téléphone.

**Contrôles du 1er décembre 2026** Build Vite, typage, ESLint, Prettier, 619 tests Vitest sur 47 suites, 43 scénarios Chrome séquentiels en 79,1 s et Gitleaks réussis. Couverture de 95,80 % des lignes et 88,41 % des branches. `jscpd` Node.js 4.3.0 mesure 0 % de duplication sur TypeScript, CSS et HTML au seuil du dépôt. Le candidat `work/b15-checkpoint/blacture-b13-b15-progression.zip` réunit B13, B15 et la correction du bandeau déjà intégrée au candidat précédent. Ses 13 fichiers ont été vérifiés par empreinte. Essais de fluidité, de tactile et de reprise sur téléphone réel au checkpoint groupé.

**Suivi du checkpoint** Examiner séparément le cas « Sources et auteurs » si son pourcentage reste absent avec le suivi automatique actif. La simplification des corrections de progression est suivie en B16.

**Retour après remise à zéro sur Android.** Sous Windows, le chapitre et les rubriques parentes du passage courant montrent un rond à moitié plein avec **0 %**. Cet état se reproduit quand une observation de visibilité est enregistrée avant d’atteindre le seuil de crédit du bloc. Le sommaire et la bibliothèque affichent désormais **< 1 %** pour toute lecture commencée sous 1 %, y compris dans cet état. Une rubrique non commencée reste sans pourcentage. Le calcul du contenu parcouru, la reprise et la fusion Drive conservent leurs règles. Les régressions du sommaire et de la bibliothèque échouent avant la correction et passent après.

**Candidat 0.6.2.** Typage, ESLint, Prettier et 677 tests Vitest réussis. Couverture de 96,06 % des lignes et 89,05 % des branches. Le ZIP `work/release-0.6.2/blacture-0.6.2.zip` contient 13 fichiers vérifiés par empreinte. Gitleaks réussit sur le build.

**Clôture du 2 décembre 2026.** Le propriétaire confirme que les effets de la lecture se propagent. Sur la 0.6.2 publiée, le sommaire affiche **< 1 %** pour le passage courant et ses rubriques parentes. Le propriétaire valide la clôture. Les tests Chrome synthétiques documentés couvrent le parcours du texte, d’une image et d’un tableau, ainsi que la reprise après un saut.

## B16 — Simplification des corrections de progression (F09, F12)

**Statut** Terminé. Effort M, complexité élevée et risque moyen pour la compatibilité des progressions existantes et la synchronisation d’une remise à zéro.

**Besoin** Décocher le rond d’une rubrique terminée masque aujourd’hui les pourcentages sous cette rubrique tant que le mode manuel non lu est actif. Le propriétaire souhaite une progression unique qui recommence à avancer aussitôt lors d’une nouvelle lecture.

**Règles retenues** Sur une rubrique sans sous-rubrique, cocher marque comme lu et décocher remet la progression à zéro immédiatement. Pour une branche, le même rond déclenche une confirmation avant la remise à zéro. La confirmation nomme la branche et indique le nombre de sous-rubriques concernées. La règle s’applique dès la première sous-rubrique. Le suivi automatique reprend après la remise à zéro et la dernière consultation et les signets sont conservés.

**Acceptation** Annuler la confirmation conserve la progression de toute la branche. Confirmer remet uniquement la branche concernée à zéro et la lecture suivante fait de nouveau avancer son pourcentage. Les anciennes observations reçues d’un appareil resté hors ligne ne doivent pas restaurer la progression remise à zéro. Préserver les observations déjà masquées par le mode non lu lors de la mise à jour. Utiliser `tests/fixtures/b02/editorial.md` pour les essais manuels qui modifient une progression. [Aide Kobo](https://help.kobo.com/hc/en-us/articles/360018102733-Manage-books-in-your-Kobo-account) · [Aide Readwise Reader](https://docs.readwise.io/reader/docs/faqs#how-do-i-return-to-my-previous-location-after-skimming-ahead-or-backward)

**Mise en œuvre** La remise à zéro s’applique aussi à l’ouvrage entier depuis son menu, avec confirmation. Les commandes historiques de retour au suivi automatique apparaissent pour les anciennes corrections forcées. Deux appareils simulés convergent même lorsqu’une ancienne observation arrive avec une horloge supérieure à la remise à zéro. Une sauvegarde fusionnée conserve ses lectures encore effectives et respecte les remises à zéro locales. L’adoption d’une révision conserve les remises à zéro connues des rubriques intactes et de l’ouvrage entier. Les rubriques remaniées et les remises à zéro de l’ancienne édition découvertes après adoption restent soumises aux limites décrites dans `ARCHITECTURE.md`.

**Mesures synthétiques** Sur Windows i7-1365U, Node 24 et IndexedDB simulée, la médiane de la transaction « marquer comme lu » est de 7,6 ms pour 3 000 blocs et 50,1 ms pour 20 000 blocs. La transaction de remise à zéro prend respectivement 3,2 ms et 23,0 ms et ajoute un seul événement. Une coche de 20 000 blocs transfère 1,78 Mo ou 2,82 Mo après remise à zéro, et huit cycles synthétiques atteignent 20,48 Mio de journal. Le moteur actuel relit les lots de progression lors des échanges. Affiner la mesure sur les appareils réels si l’usage de la coche globale sur de gros ouvrages le justifie.

**Contrôles du 1er décembre 2026** Build Vite, TypeScript, ESLint, Prettier, 655 tests Vitest sur 47 suites et 44 scénarios Chrome séquentiels en 97,5 s réussis. Couverture de 95,81 % des lignes et 88,59 % des branches. `jscpd` Node.js 4.3.0 mesure 0 % sur TypeScript, CSS et HTML au seuil du dépôt. Gitleaks réussit sur les changements de source et les fichiers de publication. Les revues indépendantes, les tests de sécurité et la QA ont vérifié le parcours, notamment l’observation en attente lors d’une remise à zéro, la fusion des sauvegardes et l’adoption d’une révision. Le candidat `work/b16-checkpoint/blacture-b13-b16.zip` contient 13 fichiers vérifiés par empreinte, bundle `app-Def_qa0c.js`. Publication et essai Google Drive réel en attente du checkpoint propriétaire.

**Checkpoint groupé B13–B16** Mettre à jour Windows et Android avant une première remise à zéro synchronisée. Dans l’ouvrage synthétique, vérifier le geste direct sur une feuille, l’annulation puis la confirmation sur une branche, le retour de la progression à la relecture et la conservation du signet et de la dernière consultation. Garder l’autre appareil hors ligne au moment de la remise à zéro, puis vérifier que la reconnexion conserve la remise à zéro et partage la nouvelle lecture. Vérifier également le défilement tactile et le pourcentage du contenu parcouru dans les scénarios B13 et B15.

**Clôture du 2 décembre 2026.** Le propriétaire a décoché un chapitre sur Android et a constaté l’état mis à jour sous Windows après synchronisation. Il valide la clôture. L’annulation, la reprise de la progression à la relecture et le rejet d’anciennes observations hors ligne sont couverts par les tests automatisés.

**Contrôles communs de clôture B15 et B16.** Le candidat destiné à `main` passe le build Vite, TypeScript, ESLint, Prettier et 657 tests Vitest sur 47 suites. V8 mesure 95,83 % de couverture des lignes et 88,67 % des branches. `jscpd` détecte 0 % de duplication. La première suite Chrome passe 43 scénarios sur 44. Le scénario de remise à zéro supposait que la branche était repliée. Après adaptation du test pour respecter l’état initial du sommaire, les 10 scénarios Chrome de progression et de Drive simulé passent. La contre-revue vérifie les anciens formats de lots et l’isolation des retouches de B10.

## B17 — Feuilleter en conservant sa progression (F06, F07)

**Statut** Terminé le 6 décembre 2026. Le propriétaire valide le comportement et l’icône du bouton **Feuilleter** et lance B17 le 3 décembre 2026, après l’envoi de B23. Effort M, complexité et risque moyens pour la cohabitation avec la recherche et la reprise de lecture.

**Comportement validé** Le mode est désactivé à l’ouverture. Une fois activé, le bouton montre clairement son état et le suivi automatique est en pause, comme pendant l’ouverture de la recherche. Le défilement, le sommaire et les renvois restent utilisables. À la désactivation, le lecteur reste au passage affiché et reprend le suivi normal à partir de là. Les passages traversés pendant la pause ne sont pas crédités rétroactivement. Fermer la recherche ne réactive pas le suivi si le mode Feuilleter est actif. Si l’ouvrage est fermé en mode Feuilleter, il se rouvre à la dernière consultation mémorisée avant l’activation.

**Icône validée** Un livre ouvert avec une page qui se tourne, à côté de la loupe. En vue large, le libellé **Feuilleter** accompagne l’icône. En vue compacte, le bouton garde l’icône et son libellé accessible. Un fond accentué et un repère pause distinguent l’état actif. Le bouton expose son état enfoncé aux aides techniques.

**Acceptation** Vérifier qu’en feuilletant, la progression et le point de reprise mémorisés restent identiques après un défilement, un saut et une fermeture, hors ligne compris. Vérifier la réactivation depuis le passage visible et l’indépendance des deux pauses lorsque la recherche est ouverte. Vérifier le bouton en vue compacte et au clavier.

**Réalisation** Le feuilletage utilise une entrée temporaire dans l’historique pour préserver le passage de départ. Le rechargement retrouve la dernière consultation stockée. Le retour par le navigateur peut quitter le feuilletage, et le retour d’un renvoi reste disponible dans le lecteur. Le bandeau compact se replie sur deux lignes si nécessaire, avec des cibles tactiles conservées.

**Contrôles 0.6.8** Les nouveaux scénarios échouent avant l’ajout de Feuilleter. Les régressions couvrent la reprise après interruption d’une mise à jour et l’entrée d’origine dans l’historique. La QA vérifie l’activation au clavier, la pause pendant la recherche, la réouverture et le rechargement hors ligne, puis la reprise sur place. La contre-revue vérifie les corrections après revue. Typage, ESLint, Prettier et 707 tests Vitest sur 49 suites réussis. Couverture de 95,85 % des lignes et 88,66 % des branches. Zéro clone avec le repli jscpd 4.3.0. Sur le ZIP, 49 scénarios Chrome sur 50 passent au premier essai. L’ancien test refusait deux lignes dans le bandeau à 320 px lors d’un renvoi. Après adaptation, les trois scénarios de défilement et de renvoi repassent sur le même build. Le contrôle exige toujours une ligne à 390 px, deux au maximum à 320 px et des cibles d’au moins 44 px.

**Retouche 0.6.9** Au repos, Feuilleter reprend la couleur et les marges des commandes voisines du bandeau. En mode actif, un grand symbole pause remplace l’icône du livre sur le fond accentué. Les deux écarts sont reproduits par le test Chrome sur la 0.6.8. Les 11 scénarios Chrome de progression et de défilement passent sur la 0.6.9, ainsi que le typage, ESLint et Prettier ciblés. Le contrôle vérifie notamment le style en vue large et la taille de l’icône pause en vue compacte.

**Clôture du 6 décembre 2026** Le propriétaire confirme que l’usage est satisfaisant au checkpoint groupé. Les contrôles automatisés couvrent la reprise après feuilletage et l’indépendance de la pause de recherche. Le ZIP `work/release-0.6.9/blacture-0.6.9.zip` contient 13 fichiers vérifiés par empreinte et passe Gitleaks.

## B18 — Import EPUB (F02)

**Statut** Terminé en 0.8.0. Effort M, complexité moyenne et risque moyen.

**Périmètre réalisé** EPUB 2 et 3 à texte adaptable, sans DRM. Lire les chapitres dans l’ordre du livre, intégrer le sommaire et récupérer les liens internes et les images dans le modèle commun. Les limites de taille sont vérifiées avant analyse du contenu, y compris si plusieurs entrées du livre réutilisent le même chapitre. Les fichiers à mise en page fixe reçoivent un message dédié.

**Acceptation** Comparer le sommaire, l’ordre des chapitres, des passages mis en forme et des images avec l’EPUB local des *Sept Maîtres taoïstes*. Tester les cas de succès et d’échec avec des fichiers synthétiques versionnés. Vérifier le lecteur en vue étroite et regrouper les essais sur téléphone des nouveaux formats.

**Contrôles** L’exemple réel a donné 36 rubriques et 31 images sans erreur éditoriale. Les régressions synthétiques vérifient notamment qu’un paragraphe reste une unité de lecture indépendante et que les ancres de chapitre restent accessibles après suppression des enveloppes de présentation.

## B47 — Import MOBI (F02)

**Statut** Terminé en 0.8.0. Effort M, complexité moyenne et risque moyen.

**Périmètre réalisé** MOBI classique sans DRM, UTF-8 ou Windows-1252, compression PalmDOC ou absence de compression. Le convertisseur réutilise le parcours d’import et le lecteur de B18. Les variantes KF8 seules et la compression HUFF/CDIC donnent un message explicite. Évaluer un support supplémentaire si ces fichiers se présentent dans les ouvrages utilisés.

**Acceptation** Sommaire, texte, mise en forme et images vérifiés sur l’exemple réel. Sur des données synthétiques, couvrir un import lisible, une erreur explicite pour un fichier invalide et l’absence d’ouvrage résiduel après l’échec.

**Contrôles** L’exemple réel a donné 35 rubriques, 30 images et 36 renvois résolus. Le nettoyage commun a simplifié des attributs de présentation et signalé un autre lien non géré.

## B19 — Import PDF (F02)

**Statut** Terminé en 0.8.0. Effort L, complexité élevée et risque élevé pour la restitution de la structure.

**Décision validée** Convertir les PDF contenant du texte et des images en ouvrages adaptables dans le lecteur commun. Préserver la hiérarchie, l’ordre de lecture, la mise en forme utile et les illustrations. Les dimensions et les coupures de page du document source peuvent changer. Reporter l’OCR. Viser une qualité adaptée aux ouvrages du propriétaire sur Windows et Android.

**Acceptation** Comparer avec le PDF local des *Sept Maîtres taoïstes* sur plusieurs chapitres et passages illustrés. Vérifier le sommaire, les titres et la place des illustrations, puis la fluidité de lecture, les réglages de texte et la reprise sur téléphone. Sur fichiers synthétiques, couvrir la conversion d’un PDF texte avec image, et un message exploitable en cas de fichier illisible, protégé ou sans texte exploitable. Un échec bloquant laisse la bibliothèque intacte. Limiter le premier lot aux structures nécessaires à ces usages.

**Contrôles et limites** L’exemple réel de 226 pages a donné 36 rubriques et 31 images. Les régressions vérifient la reprise de l’ordre du texte, les renvois vers une page blanche, le refus d’un fichier sans texte et le plafond de traitement des illustrations. Les tableaux complexes et les dessins vectoriels restent à examiner si un ouvrage les rend nécessaires.

**Contrôles communs de la 0.8.0** `npm run quality` réussit avec 892 tests Vitest, 93,13 % des lignes et 85,61 % des branches couvertes, sans duplication détectée. Les 75 parcours et sous-tests Chrome réussissent en deux passages sur le build avec Drive configuré, dont les tests de persistance rejoués après avoir isolé les notifications de stockage dans leurs assertions. Les revues indépendantes ont vérifié le bornage mémoire, la granularité des blocs EPUB, l’ordre du texte PDF et les renvois. L’audit npm renvoie zéro vulnérabilité connue et Gitleaks ne signale aucun secret. Le ZIP local contient 18 fichiers vérifiés par empreinte.

**Checkpoint groupé B18/B47/B19** Les trois fichiers réels ont été importés puis rouverts hors ligne dans Chrome à 360 px sur PC, sur le build de production. Les temps d’import ponctuels étaient d’environ 0,25 s pour EPUB, 0,31 s pour MOBI et 2,5 s pour PDF.

**Clôture du 12 décembre 2026** Le propriétaire confirme que l’import fonctionne à l’usage sur la 0.8.0. Le retour ne détaille pas les appareils ni les parcours effectués.

## B13 — Défilement continu entre les rubriques (F04, F05)

**Statut** Terminé. Effort M, complexité et risque moyens pour la fluidité et la stabilité de la position de lecture.

**Objectif** Lire dans l’ordre du Markdown à la molette ou au doigt. Le texte enchaîne les rubriques de tous niveaux et le sommaire conserve sa hiérarchie.

**Acceptation**

- Depuis une rubrique courte qui tient à l’écran, charger assez de contenu voisin pour que la molette ou le geste tactile puisse poursuivre vers la prochaine rubrique. Couvrir le cas d’une rubrique de regroupement qui contient seulement une notice avant la première traduction.
- Charger les passages à la demande dans les deux sens avant d’atteindre le bord de la zone chargée. En ajoutant du texte au-dessus, maintenir le passage déjà visible à sa place. Limiter le nombre de passages chargés simultanément pour les ouvrages volumineux.
- Faire suivre le repère du sommaire à la rubrique parcourue. Vérifier la navigation en avant et en arrière, les rubriques courtes successives et la reprise avec un ouvrage déjà importé.

**Mise en œuvre et preuves** Le lecteur précharge les rubriques voisines dans les deux sens, conserve au plus cinq passages montés et stabilise le passage visible lors d’un ajout au-dessus. Après défilement, le sommaire, la reprise et la cible du signet se repèrent au centre de la zone de lecture. Un signet posé juste après un saut cible le passage ouvert. Les tests de régression et la revue indépendante couvrent les rubriques courtes, les changements de direction, le redimensionnement et les sauts depuis le sommaire. Les scénarios Chrome de défilement dans les deux sens, reprise et restauration de l’édition précédente ont réussi.

**Retour du propriétaire** Le sommaire suit le défilement et certaines rubriques affichent un rond à demi rempli avec 0 %. Selon la règle B04, une première observation indique une lecture en cours. Un bloc entre dans le pourcentage après 8 s cumulées de visibilité admissible et, pour les blocs longs, la couverture des quatre bandes. Le poids reconnu est arrondi à l’entier inférieur. Les 34 tests ciblés de progression et de sommaire et les 3 scénarios Chrome synthétiques de lecture et de défilement passent. Vérifier au checkpoint la variation du pourcentage dans une sous-section courte après une pause de lecture, puis lors d’une lecture habituelle.

**Révision validée en B15** Le propriétaire a parcouru une table d’auteurs jusqu’à la rubrique suivante et a constaté que le pourcentage restait à 0 %. La révision F07–F08 s’appuie sur les repères de position de Kindle et KOReader, et sur la distinction entre position et avancement de Readwise Reader. [Kindle](https://d1ergij2b6wmg5.cloudfront.net/kug/kindle_paperwhite_11th/v1/en-US/html/kug.html) · [KOReader](https://koreader.rocks/user_guide/) · [Readwise Reader](https://docs.readwise.io/reader/docs/faqs#what-do-the-colors-on-the-progress-bar-mean)

**Clôture du 2 décembre 2026.** Le propriétaire trouve le lecteur et le défilement satisfaisants sur la version publiée. Les scénarios Chrome vérifient l’enchaînement dans les deux sens et les tests automatisés couvrent le geste tactile. Le checkpoint consacré au calcul et aux corrections de progression est consigné dans B15 et B16.

**Contrôles communs de clôture B09, B11 et B13.** L’instantané préparé pour `main` passe le build Vite, TypeScript, ESLint, Prettier et 605 tests Vitest sur 47 suites. V8 mesure 95,78 % de couverture des lignes et 88,59 % des branches. Les 42 scénarios Chrome séquentiels passent en 83,8 s. `jscpd` détecte 0 % de duplication sur TypeScript, CSS et HTML. La contre-revue vérifie les dépendances entre signets, import et défilement. La version 0.6.1 déjà publiée contient aussi les changements des tickets encore en validation.

## B12 — Messages d’import utiles à la lecture (F02, Q01)

**Statut** Terminé. Effort S, complexité faible, risque moyen pour la visibilité des vrais problèmes de lecture.

**Objectif** Confirmer simplement l’import lorsqu’un ouvrage est lisible. Signaler clairement les problèmes qui empêchent ou dégradent la lecture.

**Acceptation**

- Passer en revue les diagnostics actuellement affichés après un import. Les simplifications purement visuelles, comme le retrait d’un fond blanc ou d’une largeur CSS décorative sur une image, restent disponibles pour le diagnostic technique. Après un import qui ne présente que ces écarts, l’interface affiche **Import terminé**.
- Si l’ouvrage est importé avec un problème qui gêne la lecture, afficher un message concret, par exemple **Une image manque** ou **Un renvoi ne fonctionne pas**. Indiquer le passage concerné et une action possible lorsque Blacture dispose de cette information.
- Lorsqu’une erreur empêche l’import, expliquer le problème et garder l’échec visible. Tester les trois cas sur des fichiers synthétiques.

**Mise en œuvre et preuves** L’interface confirme les imports réussis, signale les pertes de contenu ou de navigation, indique la première ligne source connue et propose une correction. Les cas bloquants gardent un message dédié. Les tests synthétiques, le scénario Chrome et la revue indépendante couvrent les trois résultats. La même source produit un paquet d’édition identique à B11 sur les fixtures comparés. Les nouveaux repères et pertes sont calculés pour l’interface à l’import.

**Contrôles communs B12–B14** Le 1er décembre 2026, `npm run build`, TypeScript, ESLint, Prettier, 603 tests Vitest sur 47 suites, `git diff --check` et le scan Gitleaks du diff et des nouveaux fichiers ont réussi. V8 mesure 95,76 % de lignes et 88,50 % de branches. La dernière exécution séquentielle de Chrome passe 42 scénarios sur 42 en 74,1 s. Un scénario de reprise a expiré lors de l’exécution parallèle avec Vitest et a réussi en isolation, puis dans la série complète. Windows bloque le lancement de `jscpd.exe` 5.4.3. La mesure complémentaire avec le moteur Node.js officiel de jscpd 4.3.0 et le seuil du dépôt donne 0 % sur TypeScript, CSS et HTML. Elle rejette un témoin volontairement dupliqué à 46,88 %. L’archive locale de checkpoint B12–B13 a été construite sur B11 avec les seules modifications applicatives de ces deux tickets, et ses 13 fichiers ont été vérifiés. [jscpd v4](https://github.com/kucherenko/jscpd/blob/master/README-v4.md)

## B45 — Import Markdown avec une image intégrée volumineuse (F02, Q01)

**Statut** Terminé le 9 décembre 2026. Effort XS, complexité faible et risque faible.

**Incident et correction.** Sur la 0.7.13, un Markdown UTF-8 contenant un JPEG intégré d’environ 5,44 Mo déclenche l’erreur générique d’analyse. V8 dépasse sa limite de pile lors du repérage de la charge base64. Le motif conserve le seuil de 2 048 caractères et sépare ce minimum de la répétition qui lit le reste. La régression synthétique échoue avant correction et vérifie ensuite l’image à l’octet près, sa référence et le texte suivant.

**Contrôles.** Le fichier d’origine est traité en lecture seule par l’importeur, avec 170 sections, un JPEG préservé à l’octet près et aucun diagnostic. Sur Chrome Windows, la QA reproduit l’erreur sur le ZIP 0.7.13 puis confirme sur le ZIP 0.7.14 la publication du Markdown synthétique de 7,25 Mo en 2,05 s, la lecture et le décodage de l’image après relance hors ligne. Les 12 scénarios de la suite Chrome d’import passent. La revue indépendante ne relève aucun défaut bloquant. La PWA installée et Android réel restent à contrôler au prochain checkpoint si nécessaire.

**Vérification locale.** Typage, ESLint, Prettier, build Vite et 805 tests Vitest réussis. Couverture de 95,02 % des lignes et de 86,67 % des branches sur l’arbre de travail. Le binaire Windows jscpd ne démarre pas. Le repli jscpd 4.3.0 mesure zéro clone aux seuils du dépôt. Le candidat reprend le checkpoint 0.7.13 avec ce correctif. Les 13 fichiers du ZIP local `work/release-0.7.14/blacture-0.7.14.zip` sont vérifiés par empreinte et passent Gitleaks.

## B46 — Corriger l’alerte npm sur minimatch (Q01)

**Statut** Terminé le 9 décembre 2026. Effort XS, complexité et risque faibles.

**Impact** `minimatch` 11.0.9 est une dépendance transitive d’ESLint, de SonarJS et de TypeScript ESLint. CVE-2026-141514 peut fausser les correspondances ultérieures de motifs de fichiers dans le même processus si des options non fiables atteignent son cache. L’audit limité aux dépendances de production indique zéro vulnérabilité avant correction. [Avis de sécurité](https://github.com/advisories/GHSA-3924-r96c-gp9w)

**Correctif et contrôles** Le verrou npm passe de 11.0.9 à 11.0.12 pour ce seul paquet, avec une version corrigée à partir de 11.0.10. La version installée est confirmée. L’audit npm complet indique zéro vulnérabilité, et le lint, le formatage, le typage et le build réussissent. Les 11 fichiers du build local ont les mêmes empreintes avant et après correction.

## B14 — Prévenir le verrouillage du compte Windows pendant les tests Chrome

**Statut** Terminé. Effort M, complexité moyenne, risque élevé lié au verrouillage du compte.

**Incident constaté** Pendant les tests automatisés de Blacture, Chrome `158.0.8127.88` a généré des échecs répétés d’authentification Windows attribués à `chrome.exe` (événement `4625`, sous-état `0xC000006A`), suivis de deux verrouillages du compte (événement `4740`). Le comportement correspond à la régression Chromium référencée. [Ticket Chromium 541310282](https://issues.chromium.org/issues/541310282)

**Acceptation**

- Recenser tous les mécanismes de lancement de Chrome utilisés par les agents et les tests automatisés de Blacture. Identifier les points où l’option peut être centralisée et consigner les exceptions.
- Appliquer aux instances concernées le contournement temporaire `--disable-features=AutofillAiWalletPrivatePasses,AutofillAmbientAutofill`. Fusionner ces deux valeurs avec les éventuelles valeurs `--disable-features` existantes et vérifier les arguments effectifs au lancement.
- Sur une fenêtre de test contrôlée sous Windows, relever les événements de sécurité avant et après l’essai. Vérifier l’absence de nouveaux échecs `4625` attribuables aux processus `chrome.exe` testés et de nouveaux verrouillages `4740` sur le compte concerné. Consigner le résultat sans publier d’identifiant de compte ni d’extrait de journal brut.
- Documenter le périmètre et le caractère temporaire du contournement, sa référence Chromium et la condition de retrait après validation d’une version corrigée.

**Contrainte** Garder les paramètres de sécurité Windows en place, notamment Smart App Control, Windows Hello, le TPM et la stratégie de verrouillage des comptes.

**Mise en œuvre** Les huit suites à profil temporaire et la suite avec relance de profil persistant utilisent `tests/e2e/chrome-launch.ts`. Le lanceur fusionne les commutateurs Playwright et ceux du scénario, puis contrôle la commande effective par CDP. La configuration Windows et le navigateur ouvert par le propriétaire sont indépendants du lanceur. Les anciennes sondes non versionnées sous `work/` demandent une vérification avant réutilisation.

**Validation Windows du 1er décembre 2026** Trois tests sans navigateur valident la fusion, les modes Windows et non-Windows, le rejet d’une fin prématurée des commutateurs et le commutateur nécessaire à CDP. Le script de relevé a produit les totaux attendus sur quatre événements synthétiques et sur une fenêtre vide. La première ouverture isolée de Chrome 158.0.8127.88 s’est terminée au contrôle CDP, car Playwright n’ajoute plus `--enable-automation`. Après correction, Chrome confirme la présence des protections avant la navigation. Les 42 scénarios séquentiels passent, dont la relance de la PWA installée avec un profil isolé. Le relevé final du propriétaire, du lancement contrôlé à la fin des E2E, montre 0 échec Chrome 4625, 0 mauvais mot de passe Chrome et 0 verrouillage 4740. Les protections Windows restent actives. Le contournement reste en place jusqu’à validation d’une version corrigée de Chrome.

## B00 — Faisabilité et choix techniques
**Statut : Terminé.** Le propriétaire a validé les choix, intégrés dans les documents de référence.

- Examiner en lecture seule les vrais Markdown des trois ouvrages, inventaire structures, HTML, ancres, notes, images, tailles, conventions et cas limites. Ne pas inventer de détails non observés.
- Comparer Tauri Windows/Android et Tauri Windows + Capacitor Android, stockage local, accès fichiers, rendu, OAuth Google Drive et testabilité native. Vérifier compatibilité des outils réellement disponibles, coûts/efforts, SDK et émulateur. Vérifier les autorisations OAuth et la synchronisation entre clients, sans créer de compte/projet ni demander de secrets.
- Proposer le modèle interne, la stratégie de découpage et les premières règles d'identifiants. Identifier les risques de perte éditoriale, volumétrie, synchronisation et sécurité.
- Proposer les contrôles locaux de qualité, la chaîne TDD et E2E ; identifier ceux potentiellement coûteux et alternatives. Ne pas installer d'outils lourds, ne pas créer l'application.

**Acceptation :** rapport de faisabilité concis avec faits vérifiés, limites, recommandation argumentée, décisions à prendre et plan de validation. Mettre à jour `ARCHITECTURE.md` en distinguant propositions et décisions ; si les sources ne sont pas fournies, marquer l'analyse corpus en attente. Accord du propriétaire sur la stack avant B01.

### Bilan du 24/11/2026

- L'inventaire avec `node -` a lu les trois Markdown de `samples/private/` sans écriture. Les tailles sont 5 731 385, 32 941 480 et 83 159 585 octets. `git check-ignore` confirme que les trois Markdown et les trois PDF du dossier sont ignorés. Les PDF ont été recensés par leurs métadonnées de fichier. L'inventaire agrégé des titres, ancres, notes, tableaux et images est dans [ARCHITECTURE.md](ARCHITECTURE.md).
- Les sondages `Get-Command` et `Test-Path`, puis les commandes de version (`node --version`, `npm.cmd --version`, `javac -version`, `adb version`) ont repéré Node 24.12.0, npm 11.6.2, WebView2, JDK 21.0.9, ADB 37.0.0, émulateur 36.4.10 et quatre configurations AVD. `emulator -accel-check` a retourné 6. Inventaire historique, avant la validation de la PWA.
- À la clôture de B00, Tauri 2 sur Windows et Android, TypeScript/HTML/CSS/Vite, contenus sur disque et SQLite avaient été validés. B01 a remplacé les choix natifs par la PWA. Capacitor Android reste le repli en cas de blocage propre à Tauri. OAuth External Testing puis Production a été retenu. Le scope `drive.file`, la découverte croisée et le renouvellement restent à vérifier en B01a. [Architecture](ARCHITECTURE.md) et [contrôles locaux](QUALITY.md).
- **Revues** : avis documentaires indépendants QA (E2E et gates) et sécurité (Drive et OAuth). **Pas exécuté** : builds et E2E natifs (réservés à B01 et jalons suivants), test Google réel (pas de projet autorisé), mesures d'import, de mémoire ou de rendu (pas de prototype). TDD non applicable à cette étude documentaire.

## B01 — Fondations techniques et assurance qualité
**Statut : Terminé.** Le propriétaire valide la PWA Windows et Android le 26/11/2026. Les prototypes Tauri et MAUI sont conservés. Capacitor reste un repli seulement si une limitation importante propre à Android est démontrée.

- Initialiser le projet minimal, dépendances verrouillées, scripts locaux et outils de contrôle applicables ; documenter prérequis.
- Vérifier le fonctionnement des profils Codex et le workflow TDD/revue/QA sur une modification simple.
- Établir un contrôle rapide unique qui échoue si une gate échoue. Vérifier le test en échec, les fichiers jamais couverts, les seuils et les violations de règles. Retirer les sondes temporaires après vérification. Vérifier les exclusions Git et l'historique accessible. Ajouter Gitleaks aux commandes locales.
- Prouver le build PWA, le lancement, le fonctionnement hors ligne et la persistance après relance sur Windows et Android. Utiliser Playwright sur Windows et compléter sur téléphone réel.

**Acceptation :** instructions reproductibles, commande qualité réellement fonctionnelle, preuves de build et de smoke tests distinctes par plateforme, limites/alternatives Android documentées. Aucune infrastructure lourde.

### Bilan du 24/11/2026

- Fondations Tauri 2, Vite et TypeScript strict. Le témoin d'interface conserve un compteur dans le stockage local de la WebView. Les deux fichiers de verrouillage et le projet Android sont versionnables. Developer, QA, Reviewer et Security Engineer sont intervenus dans leurs périmètres.
- Le cycle TDD a produit cinq échecs d'assertion attendus, puis cinq tests réussis. La dernière exécution de `npm run quality` est passée en 52,85 s avec 96,77 % de lignes (30/31), 92,85 % de branches (13/14) et 0 % de duplication TypeScript, CSS, HTML et Rust. La QA a vérifié en copie isolée le rejet d'un test en échec, du mauvais format, des dépassements de complexité et de duplication, d'un fichier non importé et des seuils de couverture. `npm run build` a construit les ressources Vite. Deux exécutions Vitest simultanées ont partagé leur répertoire de couverture et l'une a échoué. Les exécutions parallèles demandent des répertoires distincts.
- L'audit Git a couvert les deux commits accessibles et leurs 18 blobs. Aucune donnée privée suivie n'a été repérée. Les cas synthétiques de `.gitignore` donnent 12 exclusions attendues et 0 faux positif sur 4 chemins devant rester visibles. Gitleaks 8.30.1 a accepté le dépôt et a retourné 2 pour les trois sondes synthétiques séparées (fichier non suivi, index, historique). L'audit npm a relevé deux avis modérés de développement autour de `minimatch`. RustSec a signalé trois avertissements sur le verrou complet (`chrono`, `proc-macro-error`, `glib`). Ces paquets n'apparaissent pas dans les graphes Cargo testés sous Windows x64 et Android x86_64. Les deux commandes d'audit ont retourné 0.
- Android natif **bloqué**. WHPX est utilisable hors sandbox et l'AVD API 36 est arrivé à `sys.boot_completed=1`. Le SDK de compilation 37.0 et le NDK r30 sont installés. `npm run tauri -- android build --debug --apk --target x86_64` a échoué avec le code 1 après 65,29 s.
- Windows natif **bloqué**. L'installation de Visual Studio Build Tools 17.14 et du SDK Windows 10.0.26100 a retourné 0. `vswhere` confirme les outils C++. `npm run tauri -- build --no-bundle --ci` a échoué avec le code 1 après 30,63 s, puis de nouveau après 15,90 s une fois l'installation terminée. Pour les deux plateformes, Smart App Control a bloqué des exécutables intermédiaires Cargo avec l'erreur 4551 (événements Code Integrity 3077). `npm run quality:native` a franchi le formatage Rust, puis Clippy a été bloqué. Les tests Cargo restent à exécuter. Les scripts E2E se sont arrêtés avec un diagnostic d'artefact absent. Les interactions natives et la persistance après relance restent à vérifier.
- Le propriétaire a reproduit le refus en lançant directement le binaire intermédiaire de `thiserror` dans Windows PowerShell 5.1. Le témoin Rust indépendant `bonjour.exe` a démarré dans la même session.
- Recommandation pour lever le blocage : utiliser un environnement Windows de développement dédié et autorisé (effort M, complexité moyenne, risque moyen selon l'accès à un appareil pour le test Android). Modifier Smart App Control sur le poste courant relève d'une décision du propriétaire (effort S, complexité faible, risque élevé par la portée système). [Documentation Microsoft](https://support.microsoft.com/en-gb/windows/security/threat-malware-protection/smart-app-control-frequently-asked-questions).

### Expérimentation locale .NET MAUI HybridWebView

Le propriétaire a suspendu les investigations Tauri sur ce poste et autorisé un essai MAUI avec Smart App Control actif. Effort M, complexité moyenne, incertitude élevée sur la chaîne d'exécution native. Le prototype isolé dans `work/maui-b01/` conserve l'interface HTML/TypeScript et ajoute un pont C# avec persistance SQLite. L'installation du SDK .NET 10 portable et des workloads Windows/Android a été autorisée.

Le résultat attendu couvre P01 à P08 (builds locaux, démarrage Windows et Android, rendu, échange bidirectionnel, persistance après arrêt et fonctionnement hors ligne). Le choix de stack et la réouverture des jalons fonctionnels attendent le bilan de l'essai et l'accord du propriétaire.

- Installé localement avec accord : SDK .NET 10.0.404, runtime 10.0.15, workloads MAUI Windows/Android (manifeste 10.0.110, paquets d'application 10.0.130 et SDK Android .NET 36.1.118). Le JDK 21.0.9, le SDK Android et l'AVD API 36 étaient déjà disponibles. Smart App Control a été relevé actif avant et pendant les essais.
- Windows P01 réussi. La publication non empaquetée a pris 244,10 s, avec un EXE de 289 792 octets et un dossier de 275,6 Mio. P02 échoue au lancement direct, y compris hors du bac à sable. Code Integrity confirme le refus de `MauiProbe.exe` par Smart App Control (événement 3077, enregistrement 2286). P05 à P08 restent bloqués sur Windows.
- Android P03 réussi. La compilation locale de l'APK x86_64 Debug avec `dotnet build -f net10.0-android -c Debug -p:RuntimeIdentifier=android-x64` a pris 226,25 s, sans avertissement ni erreur. L'APK signé de débogage pèse 45,3 Mio. Ses ressources web et sa bibliothèque SQLite x86_64 sont incluses dans le paquet.
- Android P04 et P05 réussis sur l'AVD API 36. L'application a démarré et affiché l'interface HybridWebView avec le compteur à zéro. P06 est partiel : l'échange initial TypeScript/C# et la lecture SQLite à zéro sont observés. Un ANR système de l'AVD API 36 a empêché l'interaction. Le repli API 34 a installé l'APK, puis expiré au démarrage avec un ANR de System UI. L'incrément, P07 et P08 restent non vérifiés.
- Le contrôle web et sa vérification indépendante passent (5 tests, 96 % de couverture des lignes, 90,90 % des branches, 0 % de duplication sur les formats mesurés). Les projets C# compilent. Les trois tests xUnit finaux échouent au chargement de `CounterStorage.dll` (0x800711C7) avant les assertions. Le formatage C# en mode dossier a passé. L'audit NuGet final de la bibliothèque et des tests ne signale aucun paquet vulnérable.
- Recommandation : conserver le travail Tauri et le prototype isolé, sans adopter MAUI sous les contraintes actuelles. Résoudre le mode de lancement sur Windows avec Smart App Control actif avant de retenir une autre stack. En cas de nouvel essai C#, évaluer Roslyn et `dotnet format`, xUnit et Coverlet, CA1502 pour la complexité cyclomatique, SonarAnalyzer.CSharp pour la complexité cognitive et jscpd pour la duplication. Les seuils de `QUALITY.md` restent applicables.

<details>
<summary>Commandes locales du prototype MAUI</summary>

Depuis la racine, avec le SDK portable préparé dans `work/maui-toolchain/` :

```powershell
. ./work/maui-b01-env.ps1
dotnet workload list
npm.cmd ci --prefix work/maui-b01/web
npm.cmd run build --prefix work/maui-b01/web
$project = 'work/maui-b01/MauiProbe/MauiProbe.csproj'
dotnet publish $project -f net10.0-windows10.0.19041.0 -c Release --self-contained true `
    -p:RuntimeIdentifierOverride=win-x64 -p:WindowsPackageType=None -p:WindowsAppSDKSelfContained=true `
    -p:RestoreSources=https://api.nuget.org/v3/index.json -o work/maui-b01/artifacts/windows
dotnet build $project -f net10.0-android -c Debug -p:RuntimeIdentifier=android-x64 `
    "-p:AndroidSdkDirectory=$env:ANDROID_HOME" "-p:JavaSdkDirectory=$env:JAVA_HOME" `
    -p:RestoreSources=https://api.nuget.org/v3/index.json
```

Le test Windows lance directement `work/maui-b01/artifacts/windows/MauiProbe.exe` depuis son dossier de publication. Sur l'émulateur, installer l'APK signé Debug avec `adb -s <série> install <apk-signé>`, puis lancer `adb -s <série> shell am start -n fr.blacture.mauiprobe/.MainActivity`. Le lancement de l'APK se fait avec les ressources embarquées. Le script local `work/maui-b01/qa/verify-android.ps1` prend en paramètres `-Apk`, `-Serial` et `-CheckOffline`.

</details>

### Investigation A — .NET classique et Smart App Control

**Clôturée par le propriétaire le 25/11/2026.** Smart App Control reste actif. Les preuves sont conservées et le projet écarte les certificats payants, la VM, les builds distants systématiques et les modes de distribution contraignants.

Le 24/11/2026, trois prototypes isolés (`work/dotnet-classic-b01/`) ont compilé sous .NET SDK 10.0.404. Les trois modes standard ont été exécutés hors bac à sable Codex sous Windows 11 25H2, avec Smart App Control actif (`VerifiedAndReputablePolicyState=1`). Debug est dépendant du runtime installé. L’EXE et la DLL propres à chaque prototype sont `NotSigned` selon Authenticode. `dotnet.exe` est signé par Microsoft. Après changement d’un libellé, les trois DLL ont changé d’empreinte SHA-256 et les trois apphosts sont restés identiques.

| Configuration | Compilation | Exécution | Code Integrity 3077, v1 puis v2 | Résultat après recompilation |
|---|---|---|---|---|
| Console Debug, EXE / `dotnet run --no-build` / `dotnet <DLL>` | 0 erreur, 0 avertissement | Les trois affichent la valeur attendue et quittent avec 0 | Aucun blocage lié | Trois succès avec le nouveau libellé |
| WinForms Debug, mêmes trois modes | 0 erreur, 0 avertissement | Les trois échouent au chargement de `ClassicForms.dll`, `0x800711C7` (Win32 4551) | 2316–2341 puis 2356–2381, six événements v1 et six v2 | Même refus sur la DLL modifiée |
| WPF Debug, EXE direct | 0 erreur, 0 avertissement | Refus de `ClassicWpf.exe`, 4551 | 2346 puis 2386 | Même refus |
| WPF Debug, `dotnet run --no-build` | Même build | Le lanceur essaie de démarrer le même apphost et retourne 1 | 2351 puis 2391 | Même refus |
| WPF Debug, `dotnet <DLL>` | Même build | Fenêtre ouverte et compteur 0 → 1 par Windows UI Automation | Aucun blocage lié | Nouveau titre, compteur 0 → 1 |
| WPF Release dépendant du runtime, EXE / `dotnet <DLL>` | Publication réussie | EXE refusé, 4551. Via DLL, fenêtre et compteur 0 → 1 observés après augmentation du délai de test | 2396 et 2406 pour l’EXE | Publication ciblée de v2 |
| WPF Release autonome, EXE | Publication réussie, audit NuGet indisponible (NU1900) | Même apphost et même refus, 4551 | 2401 et 2411 | Publication ciblée de v2 |

Les événements associés attribuent les refus à `VerifiedAndReputableDesktop`. Les événements de signature 3089 corrélés indiquent zéro signature sur les fichiers contrôlés. Le journal est circulaire. Le plus ancien 3077 encore lisible lors de l’export date du 17/06/2026 à 22:06:06 (enregistrement 1147, `lib-ffmpeg-support.dll` d’Audacity, même politique). `CiTool -lp -json` a retourné Accès refusé dans la session. Les événements de chargement 3099 permettent d’observer `VerifiedAndReputableDesktop` et son supplément de mise à jour, ainsi que les politiques Microsoft pilotes, VBS, Endpoint et certificats croisés. Ils documentent leur chargement, sans fournir un inventaire exhaustif de l’état courant. [Corrélation Code Integrity](https://learn.microsoft.com/en-us/windows/security/application-security/application-control/app-control-for-business/operations/appcontrol-debugging-and-troubleshooting).

Ces refus s’ajoutent à ceux de Cargo (`build_script_build.exe`, 2256), MAUI (`MauiProbe.exe`, 2286) et du test SQLite (`CounterStorage.Tests.dll`, 2291, puis `CounterStorage.dll`, 2311). Le petit `bonjour.exe` Rust non signé et la console .NET ont fonctionné. L’échantillon montre des refus au lancement et au chargement de DLL sur ce poste. Les raisons de confiance des fichiers acceptés, le comportement de l’ancienne installation et l’effet d’une mise à jour particulière restent inconnus.

Reproduction et preuves dans le dossier ignoré `work/dotnet-classic-b01/`. Builds `dotnet build -c Debug` puis, après modification, `dotnet build -c Debug --no-restore`. Publications WPF `dotnet publish -c Release -r win-x64 --self-contained false` et `true`. `Test-Launch.ps1 -Version v1` / `v2` (ou `-Version v2 -Published`) et `Read-CodeIntegrity.ps1` produisent les JSON dans `results/`. Les observations se limitent à .NET 10 sur ce poste. Effort S, complexité faible. Résultat utilisé pour l’arbitrage de B01.

### Investigation B — PWA Windows et Android

**Résultat intermédiaire pour l’arbitrage.** Prototype isolé dans `work/pwa-b01/` avec deux livres fictifs, une illustration, une interface responsive, un compteur et une préférence de taille en IndexedDB, un manifest autonome et un Service Worker versionné. Conserver les prototypes Tauri et MAUI. La proposition PWA attend les validations restantes.

| Critère | Windows, Chrome 157 | Android, véritable Chrome 133 sur AVD API 36 |
|---|---|---|
| W01/W02 — installation système | Chrome affiche « Installer Blacture », manifest valide. Dialogue et raccourci système non confirmés dans le profil dédié. | Dialogue « Install app » et icône Blacture vus. Après confirmation, aucun WebAPK ni raccourci confirmé sur l’AVD. Installation HTTPS sur téléphone à tester. |
| W03 — expérience de lecture | Lecture, image, retour, défilement à 375 px et préférence à 24 px vérifiés en onglet. | Lecture avec image et retour vérifiés sur 412 × 786 CSS px, sans débordement horizontal. Fenêtre autonome et bouton Retour système restent à vérifier. |
| W04/W05 — hors ligne et persistance | Serveur réellement arrêté et navigateur relancé. Lecture directe sur l’ancre, écriture du compteur, préférence et OPFS retrouvés. | Chrome forcé à l’arrêt puis relancé, serveur arrêté. Lecture et image servies hors ligne, compteur 1 et taille 24 retrouvés après rétablissement de la seule liaison DevTools. |
| W06 — volumétrie | 150 Mo dans chacun des moteurs, plus 85 Mo contigus en OPFS. Relire les deux moteurs après relance hors ligne et mise à jour a réussi. Quota forcé distinct, `QuotaExceededError` observé. | Même volumétrie écrite et relue au premier passage, puis retrouvée après relance avec serveur arrêté. Saturation et récupération non testées. |
| W07 — mise à jour | Passage V1 → V2 avec clic, livre ouvert, compteur, préférence, fichiers OPFS et fragments IndexedDB conservés. | Même mise à jour appliquée dans Chrome. Image, compteur, taille et fichiers des deux moteurs conservés. |
| W08/W09 — Drive et OAuth | Bloqués par l’autorisation de l’origine HTTPS et du projet Google Cloud. Ensemble des scénarios documenté. | Même prérequis. |
| W10 — qualité | `npm.cmd run quality` reproduit par QA en 49 s, 16 tests, 98,60 % lignes, 93,87 % branches, 0 clone TS/CSS/HTML. Audit au seuil élevé vert, deux alertes modérées côté développement (SonarJS/minimatch). | Suite TypeScript commune et vérifications Chrome Android séparées. |

**Mesures.** Fichiers synthétiques de 5/35/85/25 Mo, fragments de 250 ko. Pour 85 Mo fragmentés, au premier passage, écriture/lecture complète 4,99/2,36 s en OPFS et 0,82/0,79 s en IndexedDB sur PC, 3,74/1,82 s et 2,02/2,72 s sur AVD. Lecture de quatre octets dans un fichier OPFS de 85 Mo contigu en 5 ms sur PC et 6 ms sur AVD. Lors de la relance AVD, la lecture complète des 85 Mo fragmentés a varié jusqu’à 45,21 s en OPFS et 5,05 s en IndexedDB. Quota estimé en fin d’essai 11,12 Go sur PC et 3,74 Go sur AVD, environ 386 Mo utilisés sur chaque origine. `persist()` et `persisted()` à `false` dans les deux profils en onglet. Le banc utilise une transaction IndexedDB par ouvrage et une fermeture de flux OPFS par fragment. Ces temps ne départagent pas les formats et doivent être complétés par une mesure de lecture et de mémoire sur téléphone. Le relevé ponctuel de tas JS n’est pas un pic mémoire. Aucun redémarrage système ni test d’éviction réelle. [Persistance et éviction Chromium](https://web.dev/articles/persistent-storage).

**Qualité et preuves.** TDD pour les modules de stockage et de cache, et régression RED → GREEN sur l’URL de livre hors ligne avec `#verger`. Revue indépendante des builds sous `/blacture/` et des limites du banc. Playwright Core a piloté Chrome déjà installé, sans téléchargement de navigateur. `npm.cmd run build` et `npm.cmd run preview -- --outDir dist-fix` dans le prototype. `ESSAIS-LOCAUX.md` contient les actions manuelles. Les journaux `qa/browser-run-K55HcN/proof.log`, `device/windows-e2e.log`, `device/android-e2e-final.log`, `device/android-resume.log` et le protocole `oauth/README.md` restent dans `work/pwa-b01/`. Le banc JavaScript synthétique est mesuré séparément des règles TypeScript du lecteur.

**Drive.** Le modèle de jeton Google Identity Services permet le client Web External avec `drive.file`, sans secret frontend, serveur applicatif ou refresh token. Synchro automatique envisageable tant que la PWA est active et le jeton en mémoire valide. Après expiration ou fermeture complète, un geste est nécessaire pour obtenir un autre jeton. Une session Google active peut simplifier le parcours. Le nombre de clics, le popup, la reconnexion, les échanges entre appareils et la possibilité d’enchaîner des opérations dans la période valide doivent être mesurés. Prévoir l’enregistrement local des modifications en attente. Définir une origine HTTPS dédiée pour isoler le stockage et la conserver dans l’usage durable. GitHub Pages est une piste pour le prototype. Vérifier l’origine, le sous-chemin et les en-têtes requis pour le popup GIS avant adoption. [GIS](https://developers.google.com/identity/oauth2/web/guides/use-token-model) et [configuration des en-têtes](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid#content_security_policy_and_coop).

| Option | Effort relatif | État et compromis |
|---|---|---|
| PWA sur Windows et Android | M | Un seul build statique, mises à jour navigateur et preuve locale de capacité. Parcours installé, durabilité et friction Drive à valider. Hébergement de fichiers seul, HTTPS et éventuel domaine à prévoir. |
| PWA Windows et Capacitor Android | L | Évolution Android si une limite concrète se confirme. Intégration native Google Play services et distribution APK à ajouter. Le flux web Windows conserve les contraintes GIS. Nouveau coût de maintenance mobile et stockage à revalider avant décision. |
| Tauri Windows et Android | L | Stockage natif et flux OAuth natif possibles en principe. Builds locaux bloqués par un processus intermédiaire Cargo et distribution Windows à résoudre dans la configuration actuelle. |
| MAUI Windows et Android | L | Builds natifs produits, prototype SQLite/HybridWebView. Exécutable Windows refusé, preuves Android incomplètes et pont C# à maintenir. Même question de distribution et intégration OAuth Windows à vérifier. |

**Recommandation proposée.** Prioriser un essai PWA sur une seule origine statique HTTPS, sur ce PC et un téléphone. Garder IndexedDB pour les petits états. Choisir le format et le moteur des contenus d’après la reprise après arrêt, la simplicité et des mesures comparables, en gardant OPFS comme candidat. Vérifier le lancement depuis les icônes, hors ligne après redémarrage, puis W08/W09 avec un compte de test. Capacitor reste conditionné à une limite Android observée. L’adoption de la stack dépend des résultats et de l’accord du propriétaire. B01 demeure en validation.

### Finalisation B01 — installation HTTPS et appareils réels

Le propriétaire autorise un hébergement statique gratuit du prototype synthétique et la préparation d’un projet Google Cloud de test. Cible `https://blacture.blavy.eu/`, origine des données locales, du Service Worker et des autorisations OAuth. Le 25/11/2026, le DNS public indique des serveurs Infomaniak pour `blavy.eu`, un MX existant et `NXDOMAIN` pour le sous-domaine proposé. L’opération doit porter sur le seul sous-domaine neuf.

| Hébergement | Si retenu | Mise à jour et coût marginal |
|---|---|---|
| Infomaniak Starter existant | Capture du titulaire le 25/11/2026 : Starter, 1/1 site utilisé. L’offre ne permet pas le deuxième site sur `blacture.blavy.eu`. Un dossier sur le site actuel partagerait l’origine avec Mediblation. Écarté pour une solution durable à origine dédiée. | 10 Mo dans l’offre, Web FTP pour les fichiers existants. Le DNS du futur sous-domaine peut rester chez Infomaniak. [Starter](https://www.infomaniak.com/fr/support/faq/2111/modifier-une-offre-starter-page-web-basique-existante) · [Sous-domaines](https://www.infomaniak.com/fr/support/faq/admin2/hebergement-web?page=8) |
| Cloudflare Pages Free | Publication synthétique effectuée par le propriétaire sur `https://blacture.pages.dev/`. Le CNAME `blacture.blavy.eu` → `blacture.pages.dev` est confirmé par le DNS public. Cloudflare affiche `Active` et `SSL enabled`. L’origine canonique `https://blacture.blavy.eu/` répond en HTTPS. | Direct Upload des fichiers de build. En-têtes configurés avec `_headers`, dont le COOP recommandé par Google. [Publication](https://developers.cloudflare.com/pages/get-started/direct-upload/) · [Domaine](https://developers.cloudflare.com/pages/configuration/custom-domains/) · [En-têtes](https://developers.cloudflare.com/pages/configuration/headers/) |
| GitHub Pages | Solution de repli avec compte existant, branche de publication du build synthétique, CNAME sur le sous-domaine et HTTPS. | Gratuit sur dépôt public. Chaque version est publiée par push du résultat compilé localement. Pas d’équivalent documenté à `_headers`. Tester le popup Google en mode installé avant de valider. [Publication](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [HTTPS](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https) |

Les tests finaux couvrent l’installation et le lancement depuis le système, la fenêtre autonome, la navigation et le confort, la relance hors ligne après fermeture et redémarrage, V1 → V2 avec conservation des données, et `persist()`/`persisted()` depuis l’app installée sans option navigateur spéciale. Le banc compare ouverture du catalogue, lecture d’un fragment et balayage complet sous volume. Résultats téléphone et émulateur distincts. Effort M. Le ZIP synthétique préparé dans `work/pwa-b01/deploy/` contient 11 fichiers, 40 530 octets décompressés et 24 624 octets compressés. Les données volumineuses sont créées par le navigateur. `verify-https.ps1 -Origin https://blacture.blavy.eu/ -RequirePopupHeaders` confirme HTTP 200, manifest `standalone`, icônes, service worker JavaScript avec `no-cache`, route du banc, COOP `same-origin-allow-popups` et CSP, comme sur `blacture.pages.dev`. Les essais système doivent utiliser l’origine canonique `https://blacture.blavy.eu/`.

**Installation Windows.** La capture du propriétaire confirme la fenêtre autonome de Blacture `b01-static-v1`, avec icône et bibliothèque, sans barre d’adresse. En mode avion, le propriétaire a relancé Blacture et retrouvé le compteur à 1 et la taille Grande, alors que les onglets Chrome ne chargeaient plus le réseau. Le voyant restait « En ligne ». Cet essai confirme la lecture locale et la conservation des données après fermeture de l’application.

**Correctif du voyant réseau.** Régression reproduite avec `navigator.onLine=true` et l’origine inaccessible. `b01-static-v2` interroge le manifeste de son origine par HEAD hors cache au démarrage, à la reprise du focus et lors des événements réseau, sans bloquer la lecture. Le voyant distingue l’absence de réponse d’une réponse HTTP d’erreur. Le HEAD public répond 200 sur l’origine canonique. `npm.cmd run quality` passe avec 43 tests, 97,79 % des lignes, 89,02 % des branches et zéro clone. La QA indépendante sur Chrome 158 prouve la mise à jour V1 → V2, la relance à froid avec données et image, le voyant « Hors ligne » malgré `navigator.onLine=true`, puis « En ligne » au rétablissement de l’origine (4,96 s, `work/pwa-b01/qa/browser-run-ptKx3t/proof.log`). Le ZIP synthétique `work/pwa-b01/deploy/blacture-b01-static-v2.zip` est prêt.
**Mise à jour Windows V2.** Le propriétaire a publié le ZIP sur le même projet Pages. Les empreintes SHA-256 du document HTML, du service worker et du bundle servis sur `https://blacture.blavy.eu/` correspondent au build V2. Le propriétaire confirme `b01-static-v2` dans l’application installée, avec compteur à 1 et taille Grande conservés. Il confirme aussi la relance de V2 depuis Démarrer en mode avion, le voyant « Hors ligne » et l’ouverture du texte et de l’image du livre. Sa capture du banc montre `standalone=true`, `persisted()` à `false` avant la demande, `persist()` à `true` et `persisted()` à `true` après la demande. Chrome estime le quota à 10 737 509 735 octets, avec 91 495 octets utilisés avant le banc de volumétrie.

**Redémarrage complet de Windows.** Le 26/11/2026, le propriétaire confirme la réussite de l’essai demandé sur l’application installée : ouverture depuis Démarrer en mode avion après redémarrage du PC, conservation du compteur local et de la taille Grande, ouverture du livre avec son image.

**Nouvelles mesures locales sur Chrome Windows, en onglet.** Avec environ 386 Mo stockés, le catalogue synthétique de quatre entrées prend 12 à 13 ms après préparation et 125 ms après fermeture complète, serveur arrêté. L’ouverture d’un fragment texte OPFS de 250 ko (lecture et décodage, puis aperçu) prend 16 à 18 ms sur quatre ouvertures. Confirmation visuelle après deux cycles de rendu en 42 à 46 ms pour le fragment. La lecture de quatre octets dans le fichier contigu de 85 Mo prend 4 ms. `persist()` et `persisted()` restent `false` en onglet. Le journal `work/pwa-b01/device/final-volume-windows.log` conserve les mesures brutes. Le catalogue fictif mesure le temps d’accès sous charge de stockage, avec seulement quatre notices.

**Volumétrie Windows en mode installé.** Rapport du propriétaire sur `https://blacture.blavy.eu/`, V2 installée : 150 Mo écrits puis relus dans chacun des moteurs, avec 385 849 979 octets utilisés au total et `persisted=true`. Pour le jeu de 85 Mo fragmentés, écriture/lecture complète 1 154/456 ms en OPFS et 173/212 ms en IndexedDB. Pour le fichier contigu OPFS de 85 Mo, écriture 422 ms, accès au marqueur de quatre octets 1,7 ms. Les deux méthodes d’écriture restent différentes. Dans cette même installation, catalogue synthétique de quatre titres à 15,3 ms côté données et 37,1 ms après le rendu. Fragment OPFS de 250 ko lu et décodé en 4,7 ms, aperçu rendu en 28,7 ms. Une mesure par action après préparation du banc. Ce relevé concerne l’ouverture à la demande et reste distinct du balayage complet des 85 Mo.

**Installation sur téléphone Android.** Le propriétaire confirme l’installation depuis Chrome et l’ouverture depuis le raccourci sur son téléphone. Il confirme la relance depuis l’icône après fermeture dans les applications récentes et coupure réseau en mode avion : fenêtre sans barre d’adresse, voyant « Hors ligne », compteur à 1, taille Grande et image du livre. Le rapport du banc indique `standalone=true`, `persisted()` à `false` avant la demande, `persist()` à `true` et `persisted()` à `true` après la demande. Quota estimé à 10 737 509 540 octets, avec 91 300 octets utilisés avant le banc de volumétrie. Après le redémarrage demandé, le propriétaire a retrouvé le fragment OPFS en mode avion. Le compte rendu ne précise pas le compteur et la taille du texte après redémarrage.

**Volumétrie sur téléphone Android en mode installé.** Rapport du propriétaire sur `https://blacture.blavy.eu/` : 150 Mo écrits et relus par moteur, 385 849 379 octets utilisés au total et `persisted=true`. Pour les 85 Mo fragmentés, écriture/lecture complète 2 935/1 222 ms en OPFS et 211/617 ms en IndexedDB. Fichier OPFS contigu de 85 Mo écrit en 863 ms et marqueur de quatre octets lu en 3,6 ms. Une exécution sur le téléphone du propriétaire, avec des méthodes d’écriture différentes par moteur. Le fragment de 250 ko a été lu et décodé en 14,6 ms, avec son aperçu après 32,5 ms. Le catalogue synthétique de quatre titres a été chargé en 21,8 ms côté données et affiché après 41,1 ms. Après le redémarrage demandé, le fragment OPFS de 250 ko a de nouveau été lu (27,5 ms) et son aperçu affiché (50,7 ms).

**Relecture après mise à jour Android vers `b01-drive-v4a`.** Le propriétaire a relu les 150 Mo de chaque moteur sur le téléphone, depuis l’origine canonique et sans réécriture des jeux de données (`writeMs: null`). Le navigateur rapporte environ 386 Mo utilisés au total et `persisted=true` dès l’ouverture du banc. La lecture complète des 85 Mo fragmentés a pris 1 695 ms en OPFS et 806 ms en IndexedDB. La lecture du marqueur de quatre octets dans le fichier OPFS contigu de 85 Mo a pris 7,1 ms. La lecture du fragment de 250 ko avec aperçu est mesurée séparément ci-dessus.

**Bilan validé le 26/11/2026.** Retenir une PWA Windows et Android à l’origine `https://blacture.blavy.eu/`, hébergée sur Cloudflare Pages avec DNS chez Infomaniak. Les appareils installés ont ouvert le catalogue et un fragment de 250 ko en moins de 51 ms lors des relevés après rendu, avec un banc totalisant environ 386 Mo et quatre titres. Prévoir IndexedDB pour le catalogue et les petits états durables, et mesurer le stockage des fragments lors de B02 avec le format issu de l’import. Les essais confirment l’accès à la demande sur les deux cibles, la persistance après mise à jour et la relance hors ligne après redémarrage. L’éviction sous pression disque reste hors des essais.

## B01a — Preuve de faisabilité Google Drive
**Statut : Terminé. Preuve technique et bilan validés par le propriétaire le 26/11/2026.** Le propriétaire a créé le projet Google Cloud `Blacture`, confirmé l’activation de Google Drive API (`drive.googleapis.com`, statut `Enabled`), initialisé Google Auth Platform, ajouté son compte comme testeur External / Testing et déclaré le seul scope `drive.file`, visible dans les scopes non sensibles. Il a transmis l’identifiant public du client OAuth Web. Le ZIP `work/pwa-b01/deploy/blacture-b01-drive-v3.zip` a été construit et vérifié localement (11 fichiers, 51 935 octets décompressés, 28 822 octets compressés). Il contient cet identifiant et les en-têtes Cloudflare. Le propriétaire a déployé V3. Les empreintes SHA-256 de l’index, du service worker et du bundle correspondent au build sur `https://blacture.blavy.eu/` et les en-têtes COOP et CSP sont présents. Le jeton est gardé en mémoire et les modifications en attente sont stockées dans IndexedDB.

- Utiliser un projet External/Testing commun et des comptes de test sur Windows et Android. Vérifier le consentement, la persistance et le renouvellement des autorisations.
- Le propriétaire confirme V3 dans l’installation Windows, avec la section « Essai Google Drive » visible et le compteur local conservé à 1. Il confirme la mise à jour de l’application Android installée vers `b01-drive-v4a`, avec la section Drive visible, le compteur local conservé à 1 et la relecture des données volumineuses confirmée dans le bilan B01.
- Premier consentement réel dans Blacture installée sous Windows : avertissement Google lié à l’audience de test, puis écran de consentement avec `drive.file` et une action « Continuer » sur chacun. Au retour dans l’application, « Témoin synchronisé », compteur Drive 0, aucune modification locale en attente et heure d’expiration du jeton affichée. Les captures n’établissent pas de choix de compte, saisie d’identifiants ou second facteur. Cette étape établit la lecture de l’état Drive avec un jeton réel. La création du fichier sera vérifiée après le premier incrément. Les preuves restent dans la conversation, sans reprendre le compte affiché dans les fichiers du projet.
- Après le consentement Windows V3, le propriétaire rapporte deux clics sur « Ajouter une modification locale » sans changement. La capture montre compteur Drive 0, aucune modification en attente et « Témoin synchronisé ». Une synchronisation au retour du focus a reproduit un clic ignoré avec Chrome réel et transport simulé (`qa/drive-run-wh3gbF/proof.log`). Ce mécanisme est une cause plausible sur le poste du propriétaire. La version finale `b01-drive-v4a` conserve l’ajout pendant une requête en cours et affiche l’état en attente dès le commit local. Une seconde régression vérifie que la file reste intacte si une panne arrive pendant la relecture locale. La QA a confirmé l’ajout pendant une requête suspendue, la reprise automatique sans deuxième clic et le rattrapage après capture d’un état plus ancien (`qa/drive-run-cLucz7/proof.log`). La suite Drive simulée reste verte (`qa/drive-run-oyZEGF/proof.log`). Revue indépendante sans défaut bloquant. `npm.cmd run quality` passe avec 48 tests, 97,70 % des lignes, 89,37 % des branches et zéro clone. Le ZIP validé `work/pwa-b01/deploy/blacture-b01-drive-v4a.zip` conserve le client public et l’origine. Le propriétaire a publié V4a. Le contrôle HTTPS sur l’origine canonique confirme les en-têtes et les empreintes SHA-256 du document, du service worker et du bundle.
- La capture du propriétaire confirme la mise à jour Windows vers `b01-drive-v4a` et un premier incrément local à 1, avant réautorisation Google. Le panneau affiche « Modifications locales en attente de synchronisation ». Après clic sur « Reprendre avec Google Drive », une fenêtre Google avec sélection du compte, sans nouvel écran de consentement. Le propriétaire confirme au retour « Témoin synchronisé », compteur Drive 1 et aucune modification locale en attente. Sur Android installé, le clic sur « Autoriser Google Drive » a retrouvé la valeur 1 avec « Témoin synchronisé », sans incrément sur ce téléphone. Le propriétaire n’a vu aucune fenêtre, sélection de compte, demande de connexion ou de consentement lors de cet essai. Trajet Windows → Android vérifié.
- Le propriétaire a incrémenté le compteur Drive à 2 sur Android. En reprenant le focus, la fenêtre Windows a affiché brièvement des commandes grisées, puis compteur Drive 2 et commandes disponibles, sans clic ni fenêtre Google. Trajet Android → Windows vérifié avec le jeton Windows encore valide et synchronisation automatique au focus.
- Sur Android en mode avion, le propriétaire confirme un nouvel incrément à 3, puis la conservation de la valeur et de la modification en attente après fermeture depuis les applications récentes et relance depuis l’icône, toujours hors ligne. Après rétablissement du réseau, un clic sur « Reprendre avec Google Drive » a été nécessaire et le propriétaire confirme la réussite de la reprise. Le parcours éventuel dans la fenêtre Google n’est pas renseigné pour cet essai. La capture Windows confirme la réception de la valeur 3, « Témoin synchronisé » et aucune modification locale en attente. Le jeton Windows indique une échéance à 22:43:11, heure locale du 25/11/2026, pour l’essai d’expiration réelle.
- Annulation réelle sur Android installée : le propriétaire confirme le résultat attendu après fermeture de la fenêtre de choix de compte. Il précise avoir d’abord sélectionné à nouveau son compte lors d’une première tentative, ce qui porte le compteur de référence à 5. Il confirme ensuite la reprise et la réception de 5 sur Windows.
- Expiration réelle avec modification en attente sur Windows, nuit du 25 au 26 novembre. Le réseau de la fenêtre Blacture était coupé avec Chrome DevTools. Le propriétaire a ajouté une modification avant l’échéance affichée, portant le compteur local à 6, et a laissé la fenêtre ouverte sur un livre. La capture du soir montre le texte et l’image en mode hors ligne. Le matin, il confirme le retour en ligne avec la modification encore en attente, puis la reprise. La capture finale montre le compteur Drive à 6, « Témoin synchronisé », aucune modification en attente et une nouvelle échéance de jeton à 10:59:51. Le détail des écrans Google après l’expiration sur Windows n’est pas consigné. Sur Android, le propriétaire confirme la reprise avec un clic sur « Reprendre avec Google Drive », sans sélection de compte, et la réception de 6 avec « Témoin synchronisé ».
- Le protocole reproductible reste dans `work/pwa-b01/oauth/README.md`. La preuve sur appareils couvre un compte Google et un témoin synthétique unique. Le premier accès d’un second utilisateur avec un compte distinct reste à éprouver avant une diffusion.

**Bilan validé le 26/11/2026.** Conserver le client Web Google Identity Services, le scope `drive.file` et la file locale dans IndexedDB. La lecture et les écritures locales peuvent continuer quand le jeton expire. La synchronisation reprend après un geste lorsque le jeton en mémoire a expiré ou a été perdu à la fermeture. Les écrans supplémentaires dépendent de la session Google. L’essai valide ce fonctionnement sans backend. La fusion des modifications concurrentes et le transfert de vrais ouvrages relèvent de B06. [Modèle de jeton GIS](https://developers.google.com/identity/oauth2/web/guides/use-token-model) · [Scopes Drive](https://developers.google.com/workspace/drive/api/guides/api-specific-auth)

**Diffusion future.** En mode External / Testing, le propriétaire ajoute les comptes autorisés et Google indique une expiration de leur autorisation sept jours après le consentement. Pour une diffusion à d’autres utilisateurs sans ajout manuel, préparer le passage en Production External, l’accueil sur le domaine vérifié, la politique de confidentialité et le branding OAuth. `drive.file` est non sensible et relève de la vérification de base. Un utilisateur du service hébergé autorise son propre compte depuis Blacture. La configuration Google Cloud incombe au propriétaire de l’application. [Audience et publication](https://support.google.com/cloud/answer/15549945) · [Exigences de vérification](https://support.google.com/cloud/answer/13464321)

**Résultats locaux.** Avant la correction V4a, `npm.cmd run quality` passait avec 41 tests, 97,98 % de couverture des lignes, 89,36 % des branches et zéro clone TS/CSS/HTML. Le banc de volumétrie est un script de mesure avec contrôle de syntaxe et parcours Chrome distincts. La QA indépendante sur Chrome 158 a validé le parcours V1/V2 en onglet (`qa/browser-run-FTcKA4/proof.log`), puis le flux Drive simulé (`qa/drive-run-cvAFta/proof.log`, 4,27 s). Ce dernier vérifie notamment 503, hors ligne et reconnexion, 401 et expiration accélérée, annulation, changement de compte, conservation de la file et relance froide avec geste. La revue sécurité a contre-vérifié la reprise après perte de réponse et le verrou Web Locks sur deux onglets. La revue indépendante a fait corriger la relance du chargement de GIS après une erreur temporaire, avec régression RED puis GREEN.

**Acceptation** — Prouver les opérations dans les deux sens avec le seul scope `drive.file`, ou consigner le blocage et soumettre un arbitrage. Le prototype utilise un fichier synthétique. Le transfert d'ouvrages, la fusion et la résolution de conflits relèvent de B06.

## B02 — Importateur et modèle interne (F01–F03, Q01/Q11/Q12)
**Statut : Terminé et validé par le propriétaire.** Importeur, contrôles locaux et parcours Playwright Windows vérifiés. Le sélecteur, l’annulation et les imports synthétique et réel de 5,73 Mo sont confirmés sur téléphone Android réel. Le gros import est mesuré sous Windows. Le propriétaire accepte de reporter l’essai de 83,16 Mo sur téléphone au checkpoint B07. Effort L, complexité et risque élevés.

- Valider dialecte pris en charge, schémas, identités et règles de normalisation ; implémenter l'import et la persistance atomique avec tests de référence.
- Produire fragments HTML sûrs, ressources extraites, liens et manifeste hiérarchique. Tester sections sans titres, parents avec contenu propre, titres en double et structures différentes du DDJ.
- Comparer un extrait réel au Markdown et au rendu attendu, mesurer l’import des trois ouvrages locaux dont celui de 83,16 Mo, documenter pertes, temps, pic mémoire, volume stocké, déduplication, accès au catalogue/fragments et réactivité. Décider sur mesures si IndexedDB suffit ou si OPFS apporte un gain nécessaire. Préparer les ancres et métadonnées nécessaires aux migrations ultérieures, sans développer un moteur de versionnement disproportionné.
- Vérifier la lecture d'une fixture locale choisie par le vrai sélecteur Android, y compris l'annulation.

**Acceptation :** importer un ouvrage synthétique et un extrait DDJ sans perte de contenu non expliquée ; import interrompu récupérable ; manifeste utilisable, sécurité de base vérifiée ; benchmark du gros ouvrage ou blocage explicite.

**Première mesure de bout en bout, Chrome 158 sur Windows.** Trois imports locaux via l’interface sur un profil de test. Chaque ligne provient d’une exécution avec la chaîne remark/rehype, une compaction réversible des images incorporées, un Web Worker et la publication IndexedDB. Les pics sont les maxima observés de mémoire résidente des processus Chrome isolés. Les journaux agrégés restent dans `work/b02-bench/`.

| Source | Clic → publication | Analyse et transfert du résultat | Transaction | Pic mémoire Chrome | Catalogue à froid | Premier fragment |
|---:|---:|---:|---:|---:|---:|---:|
| 5,73 Mo | 2,58 s | 2,46 s | 72 ms | 768 Mio | 3,2 ms | 14,3 ms |
| 32,94 Mo | 16,51 s | 15,92 s | 527 ms | 1 692 Mio | 4,9 ms | 14,9 ms |
| 83,16 Mo | 71,07 s | 69,95 s | 1,06 s | 3 465 Mio | 2,5 ms | 14,1 ms |

Le plus gros ouvrage a produit 10 905 fragments et 134 842 destinations lors de cette mesure. Les images passent de 2 380 occurrences à 1 992 binaires uniques (gain de 5 843 400 octets). Chrome estime la croissance de l’origine à 80,65 Mo. La lecture directe d’un fragment représentatif et de ses deux ressources prend 0,7 ms. Pendant l’import, deux tâches longues ont été observées, jusqu’à 344 ms, et le plus grand intervalle de rendu mesuré est de 333 ms. Les avertissements de fidélité concernaient 46 simplifications de présentation. Les contenus n’ont déclenché aucune requête externe pendant le banc.

**Relecture sur la version candidate après contre-revue.** Les sources de 5,73 et 32,94 Mo sont importées en 3,62 et 16,69 s sur le build précédant le correctif final d’identité. Sur le build empaqueté, les 83,16 Mo ont été importés en 58,07 s, dont 55,52 s d’analyse/transfert et 2,12 s de transaction. Pic agrégé Chrome de 3,07 Gio de mémoire résidente, maximum de 234 relevés, sur une machine i7-1365U avec environ 32 Gio de RAM. Conservation des 10 905 fragments, 134 842 destinations et 1 992 ressources uniques. Taille nette estimée de 82,77 Mo. Catalogue chargé en 4,7 ms et premier fragment inséré en 20,1 ms. Un fragment de 3,21 ko et ses deux images totalisant 19,47 ko ont été relus en 1,1 ms. Deux tâches longues, dont une de 568 ms. Aucun échec, aucune requête externe, mêmes 46 avertissements de présentation. Preuve agrégée dans `work/b02-validation/browser-release-3.log`.

**Fidélité sur extraits privés, lecture seule.** Le contrôle entre le Markdown et les fragments a confirmé l’ordre du texte chinois, les titres, les ancres, une image embarquée et les destinations de douze appels de notes avec retours entre fragments. Un autre extrait confirme les détails dépliables et le tableau GFM. Le contrôle structurel des images de la version candidate accepte les 4 018 occurrences des trois sources. Le décodage est vérifié dans les parcours navigateur synthétiques et les échecs de rendu sont signalés. Les scènes de référence versionnées sont synthétiques. Aucun extrait privé n’est inclus dans les traces.

**Stockage.** Mesure complémentaire à chaud sur un fragment réel de 47 812 octets et deux images totalisant 234 790 octets, 30 lectures alternées et intégrité binaire contrôlée. IndexedDB médiane 2,15 ms, p95 2,9 ms. OPFS médiane 3,80 ms, p95 5,3 ms. IndexedDB est retenu pour l’implémentation B02 et la publication atomique. Le pic mémoire sur Windows laisse une incertitude pour l’import de 83,16 Mo sur Android. Le checkpoint de volumétrie B07 couvre cet essai. En cas de mémoire insuffisante, comparer l’optimisation de l’analyse à l’import sur Windows suivi d’un transfert Drive.

**Qualité de la version candidate.** `npm.cmd run quality` passe avec 94 tests, 98,65 % de couverture des lignes, 93,94 % des branches et zéro clone. Audit npm sans vulnérabilité signalée. Le contrôle Gitleaks de B02 a parcouru l’historique accessible, l’index, les modifications suivies et les candidats non suivis, sans signalement. La revue ciblée et sa contre-revue ont vérifié la hiérarchie dans les conteneurs HTML, les attributs échappés, le rejet des conteneurs d’image tronqués et la stabilité des blocs porteurs d’ancres. QA indépendante, 7 parcours Playwright sur Chrome Windows 158, réussis sur le worker `import-worker-Cf3FXCDy.js`, dont import dans un nouvel onglet hors ligne, annulation, rollback IndexedDB, refus HTML et blocage des ressources distantes. Preuve dans `work/b02-qa-proof/playwright-frozen.tap`.

**Essai Android sur téléphone réel.** Aucun téléphone n’était connecté au contrôle ADB. Le propriétaire a publié `work/b02-validation/deploy/blacture-b02-android-v1.zip` (130 578 octets, fichiers applicatifs et exemple synthétique) et choisi de garder B02 sur `https://blacture.blavy.eu/` pour les essais. Le contrôle public a retrouvé le bundle B02 et confirmé que le fichier téléchargeable `exemple-b02.md` a la même empreinte SHA-256 que la fixture. Le propriétaire confirme que le sélecteur système s’ouvre et que le bouton Retour ramène à l’écran d’import sans ajouter d’ouvrage. Après sélection de `exemple-b02.md` dans Téléchargements, il confirme l’importation, l’ajout au catalogue et l’ouverture de l’aperçu de la préface. Il confirme ensuite l’import hors ligne de l’ouvrage réel de 5,73 Mo en quelques secondes et l’ouverture de son aperçu. Ce relevé est une estimation du propriétaire, sans chronométrage ni mesure mémoire. Le plus gros ouvrage reste à tester sur ce téléphone.

## B03 — Bibliothèque et lecteur local (F01/F04/F05/F10, Q01/Q06/Q07)
**Statut : Terminé et validé par le propriétaire.** Contrôles Windows et viewport tactile automatisés. Le propriétaire reporte la vérification du confort sur téléphone Android réel au prochain checkpoint groupé. Effort M, complexité moyenne, risque moyen.

- Bibliothèque, choix d'ouvrage, sommaire dynamique, affichage HTML responsive par fragment, notes et renvois, retour navigation, taille du texte.
- Persistance locale et lecture sans compte/réseau ; gérer documents absents et états d'erreur. Tester confort sur Windows et Android avec un vrai ouvrage et une structure différente.

**Acceptation :** importer, ouvrir, naviguer, consulter notes/images/tableaux et relancer sans réseau ; rendu et fluidité mesurés. Pas de dépendance cloud.

**Mesures sur corpus privé en lecture seule.** Chrome 158 sous Windows, sur profil isolé. Avec l’ouvrage de 83,16 Mo déjà importé, la bibliothèque est visible après 78 ms dans un nouvel onglet hors ligne. Le premier fragment est inséré en 198 ms après le clic, avec rendu estimé à 245 ms et une tâche longue de 158 ms. Le sommaire de 10 903 sections monte quatre entrées racines avant dépliage. Un accès à six niveaux de profondeur prend 64 ms jusqu’au rendu estimé. Un fragment comportant du chinois, un tableau et deux images est rendu en 96 ms, après une lecture de fragment et deux lectures de ressources. Sur viewport Chrome de 390 px, le défilement donne un intervalle de rendu p95 de 17 ms, sans débordement horizontal de la page. Ces mesures restent propres au PC. Journaux agrégés dans `work/b03-bench/`.

**Compatibilité B02.** La QA a servi le build B02 et le build B03 à la même origine loopback dans Chrome. Après import d’un ouvrage synthétique sous B02 et activation de la mise à jour Service Worker, le catalogue et les fragments sont accessibles sous B03 et la base passe de v1 à v2. Le fragment s’ouvre de nouveau depuis un onglet hors ligne. Le même passage de schéma est couvert par un test automatisé versionné.

**Vérifications navigateur.** `npm.cmd run test:e2e` passe avec 11 scénarios sur Chrome Windows 158. Les nouveaux couvrent le sommaire hiérarchique, les deux sens de navigation, le retour exact à l’appel d’une note, la lecture des seules ressources du fragment, la taille du texte conservée, la réouverture hors ligne à 390 px et la récupération après fragment absent. Les contre-tests vérifient le dépilage du retour éditorial et la visibilité du titre lorsque la barre d’outils est fixe. Sur un ouvrage réel de 5,73 Mo, dix allers-retours de notes retrouvent exactement la cible et l’appel. Les journaux synthétiques de la version finale sont dans `work/b03-qa-proof/`.

**Qualité et contre-revue.** `npm.cmd run quality` passe avec 108 tests, 97,65 % des lignes, 89,63 % des branches et zéro clone. Audit npm et scan Gitleaks sans signalement. La contre-revue indépendante confirme le retour éditorial exact, le maintien du retour sur renvoi indisponible et le titre focalisé visible sous la barre d’outils dans Chrome de 320 à 1 280 px. Les mesures de confort et de rendu sur le téléphone réel sont à grouper au prochain checkpoint manuel.

## B04 — Progression automatique et manuelle (F06–F09, Q02–Q07)
**Statut : Terminé et validé par le propriétaire.** Les seuils restent expérimentaux et les essais sur téléphone sont réservés au prochain checkpoint groupé. Effort L, complexité et risque élevés.

- Arbitrer granularité, visibilité, seuils (8 s et 95 % expérimentaux), contenu pertinent, agrégation et propagation manuelle. Prototyper avant de figer. Écrire tests déterministes et cas limites.
- Implémenter suivi partiel, états, pourcentages, corrections manuelles persistantes et retour au mode auto ; deux actions de reprise séparées.
- Vérifier indépendance de la résolution, changements typographiques, consultation non linéaire, réouverture après interruption et comportement en arrière-plan.

**Acceptation :** scénario 7/30 reproduit en E2E ; lecture partielle et états parents exacts selon règles convenues ; une dévalidation ne se recochera pas immédiatement ; couverture critique conforme. Mutation/property testing ciblés si validés.

**Règles expérimentales soumises au checkpoint.** La dernière consultation mémorise le fragment et, lorsqu’il est disponible, le bloc visible ou l’ancre. La reprise de progression vise le premier bloc non lu dans l’ordre de l’ouvrage. L’observateur examine un seul bloc par seconde, choisi près du centre de la zone utile. Il demande au moins la moitié de la zone pertinente visible, cumule 8 s stables et demande la couverture de quatre bandes pour un bloc plus haut que l’écran. Le défilement, la perte de focus, le masquage, la veille et le repli d’un détail interrompent l’observation. Un bloc contenant du texte pertinent replié attend son ouverture. Les notes déjà écartées de l’index n’empêchent pas le suivi du texte visible.

Le poids dépend de la quantité de texte utile et une image seule reçoit un poids fixe. L’index écarte les titres, les sommaires identifiables (`nav`, `data-toc`, rôles éditoriaux admis) et les notes explicitement balisées. Les marqueurs conservés servent pour les anciennes éditions. Un rôle supprimé par l’ancien importateur ne peut pas être reconstitué depuis le fragment. Le seuil de 95 % s’applique au contenu propre d’une section. Une section parente ou l’ouvrage se termine quand son contenu propre et tous ses descendants pertinents sont terminés.

**Corrections manuelles.** Le mode Automatique, Lu ou Non lu s’applique au sous-arbre lors d’un changement de mode. Une correction d’enfant effectuée ensuite constitue une exception. Les corrections conservent les observations automatiques et le retour à Automatique les réutilise. Un sélecteur affichant déjà le mode voulu n’émet pas de nouvelle commande. Une exception peut être corrigée directement sur la section concernée.

**Mesures Windows.** Chrome 158 en boucle locale hors ligne, relevés ponctuels sur corpus réel en lecture seule avant les derniers correctifs de revue. L’index se prépare derrière la lecture au premier accès puis reste en cache par édition. Le rendu estimé du premier fragment et la disponibilité du suivi sont à 80 ms et 536 ms pour 5,73 Mo, puis le suivi est prêt à 67 ms avec cache. Pour 83,16 Mo, ils sont à 394 ms et 6,09 s, puis le suivi est prêt à 421 ms avec cache. Le premier balayage de ce grand ouvrage prend 5,57 s. La plus longue interruption de rendu mesurée à l’ouverture est d’environ 296 ms. Les corrections manuelles observées sur le grand volume s’enregistrent en 4,7 à 21,5 ms. Le premier accès au grand ouvrage et le confort de progression sur téléphone restent à mesurer au checkpoint. Preuves agrégées dans `work/b04-bench/`.

**Contrôles navigateur.** Sur Chrome Windows, `npm.cmd run test:e2e` passe 14 scénarios, dont 3 B04. Ils vérifient les reprises aux chapitres 7 et 30 avec une reprise à l’intérieur du chapitre 30, le cumul au premier plan, l’interruption en arrière-plan, la couverture des blocs longs, les corrections par branche, le retour en automatique, la taille du texte et la relance hors ligne. La mise à jour locale réelle B03 → B04 conserve un livre importé, le fragment courant et la taille du texte. Elle migre IndexedDB de v2 à v3 et conserve ensuite une correction enregistrée après réouverture hors ligne. Les preuves sont dans `work/b04-qa-proof/`.

**Qualité et contre-revue.** `npm.cmd run quality` passe avec 143 tests, 96,45 % des lignes, 88,09 % des branches et zéro clone. Le domaine de progression atteint 100 % des lignes. Gitleaks ne signale aucun secret. La contre-revue a confirmé l’exclusion des sommaires et notes identifiables, la correction du crédit des détails repliés et l’annulation d’une reprise devenue obsolète. Le contrôle Android réel reste regroupé au prochain checkpoint.

## B05 — Applications installables et hors ligne (F10, Q07/Q10/Q14)
**Statut : Terminé pour le périmètre fonctionnel.** Le build a été publié et vérifié sur l’origine canonique. La reprise hors ligne est vérifiée sur le téléphone Android et sur une installation Chrome isolée sous Windows. Le contrôle depuis l’icône Windows du profil courant est reporté au prochain checkpoint groupé.

- Finaliser le build et le mode installé de la PWA, le stockage durable, le cycle de vie et la restauration de l’état.
- Vérifier l’installation via Chrome, les changements de version et la continuité des données locales sur l’origine canonique.
- Éprouver le parcours de lecture Playwright et sur la PWA installée sous Windows et sur téléphone Android réel. Documenter l’installation et les limites.

**Acceptation :** la PWA s’installe sur les deux cibles, lit un ouvrage local et conserve la progression après redémarrage. Les tests système pertinents sont exécutés ou font l’objet d’une dérogation explicite. Les fonctions nécessitant un téléchargement distant seront validées en B06.

**Candidat Windows.** Le test Chrome 158 dans un profil isolé installe la PWA, vérifie le mode autonome, ferme complètement Chrome, arrête le serveur local puis lance l’application depuis un nouveau processus. L’ouvrage, la dernière consultation, la correction manuelle et la taille du texte sont conservés hors ligne. Sur ce profil, la demande de persistance a fait passer `persisted()` de `false` à `true`. Les critères d’attribution restent propres au navigateur. Une mise à jour locale B04 → B05 sur l’application installée conserve les données. Une nouvelle révision synthétique du Service Worker B05 conserve aussi le bloc exact et lui redonne le focus. Preuves dans `work/b05-installed-qa/`.

Le contrôle Q07 supplémentaire arrête brutalement le seul processus Chrome isolé après confirmation des écritures. La PWA redémarre hors ligne depuis ce profil et retrouve les mêmes données. La preuve couvre un arrêt du processus navigateur.

**Qualité du candidat.** `npm.cmd run quality` passe avec 177 tests, 97,25 % des lignes, 88,73 % des branches et zéro clone. La suite Playwright compte 15 scénarios verts sur Chrome Windows. La contre-revue a vérifié la préservation de la position et la reprise après échec de préparation. Le correctif de concurrence entre fenêtres a un test de régression. L’audit npm et Gitleaks sont sans signalement. Le ZIP `work/b05-release/blacture-b05.zip` contient neuf ressources statiques avec les octets du build contrôlés après compression, soit 450 517 octets bruts et 141 618 octets compressés.

**Publication du 27/11/2026.** Le propriétaire a publié le candidat sur Cloudflare Pages. Les huit ressources publiques de `https://blacture.blavy.eu/` ont les mêmes empreintes SHA-256 que le build local. HTTPS, types MIME, en-têtes de sécurité et `Cache-Control: no-cache` pour le Service Worker ont été vérifiés. Un profil Chrome 158 isolé a importé un Markdown fictif localement et retrouvé le dernier passage et la taille du texte après réouverture hors ligne.

**Checkpoint groupé.** Le navigateur indique un stockage persistant activé sur les deux appareils. Sous Windows, la bibliothèque est initialement vide. L’import d’un ouvrage, la taille du texte et le marquage manuel d’une section comme lue fonctionnent. Le résultat de la relance hors ligne depuis l’icône Windows reste à documenter. Sous Android, les deux ouvrages déjà importés sont présents, la navigation et les changements de taille et d’état fonctionnent, et la lecture reprend hors ligne. Les catalogues de chaque appareil dépendent de leur stockage local. Leur rapprochement relève de B06.

**Fidélité de l’import.** L’essai Windows a révélé un conteneur Markdown délimité affiché en texte, dans un premier fragment sans contenu à lire. Reproduit par import local du fichier exact de l’essai, 16 073 350 octets, distinct des copies de `samples/private/`. Les 5 simplifications de présentation signalent des arrière-plans CSS écartés. Les 92 attributs écartés appartiennent à la famille `data-*`. Ces avertissements sont indépendants du rendu des délimiteurs.

**Correctif local après checkpoint.** L’import sur ce même fichier ouvre le contenu réel dès le premier fragment. Comparé au build publié, le correctif préserve l’ordre du texte hors délimiteurs et espaces, la hiérarchie des titres, les liens, les 15 948 destinations et les 697 ressources. Le plus gros fragment garde la même taille. La vérification locale ponctuelle mesure 6,4 s puis 7,7 s pour le moteur sous Node Windows. Ce relevé ne mesure pas le téléphone. Le filtre agrégé relève 24 occurrences résiduelles de délimiteurs, dont des marqueurs en contexte ambigu ou intégrés à des listes et citations. Deux marqueurs sans paire détectés sont signalés explicitement. Chrome a vérifié sur données synthétiques l’ouverture, le code littéral et un aller-retour de note avec restitution du focus.

Les variantes d’attributs mêlant emphase ou autres nœuds Markdown à une ligne de délimitation restent hors du sous-ensemble. Dans une imbrication, elles peuvent influer sur le rattachement du style. Les 7 régressions dédiées et les 15 parcours Chrome passent. `npm.cmd run quality` confirme 97,40 % des lignes, 89,22 % des branches et zéro clone.

## B06 — Synchronisation Google Drive (F11/F12, Q08–Q10/Q12/Q13)
**Statut : Terminé pour le périmètre validé.** Le propriétaire a confirmé l’échange réel dans les deux sens entre Windows et Android avec un ouvrage fictif et un même compte Drive. Il a décidé de reporter le test sur un second compte et de poursuivre avec B07.

- Confirmer la structure des fichiers Drive. Vérifier le renouvellement des autorisations, tester un second compte et préparer OAuth Production. Les opérations de compte sont effectuées par le propriétaire. Valider la fusion et les conflits (position, correction, suppression, version), en particulier entre appareils hors ligne.
- Synchroniser ouvrages et ressources séparément des données de lecture ; télécharger ouvrages, gérer files d’attente, reconnexion, intégrité et changement de compte. Afficher clairement l’enregistrement local et l’état effectivement synchronisé. Tester d'abord avec transport simulé, puis réel.
- Revue sécurité ciblée, tests de convergence, de rejouabilité et d'interruption, test avec deux appareils/profils isolés et Drive réel.

**Acceptation :** importer une fois puis récupérer sur second appareil, lire 30 et 35 hors ligne, retrouver les deux états après sync, préserver corrections et positions selon règles ; aucun retransfert complet lors d'une simple progression. OAuth vérifié sur les deux plateformes et données locales disponibles même sans Drive.

**Premier lot, transport simulé.** Deux répliques qui lisent séparément les chapitres 30 et 35 convergent malgré des lots réordonnés ou rejoués. La fusion utilise les règles de progression B04 et conserve la distinction entre dernière consultation et premier passage non lu. La proposition d’ordre logique départage les événements simultanés par identifiant d’appareil. Deux charges utiles divergentes portant la même identité sont signalées. Un lot JSON tronqué, trop volumineux ou associé à une autre édition ou à un autre index de lecture est rejeté avant projection.

**Contrôles du lot.** 33 tests ciblés, dont quatre scénarios d’intégration indépendants sur lots JSON. `npm.cmd run quality` passe avec 217 tests, 97,54 % des lignes, 89,74 % des branches et zéro clone. Le moteur de fusion et le décodeur couvrent 100 % des lignes. La contre-revue confirme le rejet d’un index différent à clé d’édition identique.

**Candidat raccordé.** IndexedDB v4 enregistre l’état de lecture et le journal dans la même transaction, y compris l’initialisation depuis B04. Le candidat sépare paquets d’édition, images et lots de progression dans Drive. Il vérifie les paquets, les images, l’identité du compte et les confirmations de transfert avant application. Le choix d’un ouvrage autorise son envoi et le suivi de ses modifications de lecture. Télécharger récupère contenu et progression. Une différence de rendu pour une même édition et une horloge distante aberrante laissent l’état local intact. Les fichiers confirmés puis supprimés de Drive demandent une décision de récupération. Le candidat conserve les copies locales.

**Vérifications.** `npm.cmd run quality` passe avec 305 tests, 92,41 % des lignes, 86,35 % des branches et zéro clone. Les 16 scénarios Chrome passent. Le scénario B06 traverse l’interface, IndexedDB, le worker de validation et un Drive simulé dans deux profils. Il transfère l’ouvrage, reprend un lot après réautorisation et retrouve les corrections sur les deux profils. La QA indépendante a aussi vérifié la reprise après perte d’un accusé, l’image corrompue et le refus d’un compte obsolète dans un autre onglet. La revue sécurité et sa contre-revue ont vérifié l’opt-in, les bornes de transfert, l’horloge et le traitement des fichiers absents.

**Corpus local.** Les trois Markdown privés de 5,73, 32,94 et 83,16 Mo ont été traités en lecture seule. Les paquets reconstitués se réencodent à l’identique. Pour le plus gros ouvrage, le paquet JSON occupe 63,70 Mo et les 1 992 images 38,64 Mo. La validation locale du paquet et de ses images a pris environ 16 s sous Node Windows avec d’autres contrôles en cours. Le transfert de ce volume et les temps sur téléphone restent à mesurer. Les nombreuses ressources distinctes peuvent allonger le premier envoi réel.

**Essai réel confirmé par le propriétaire.** Après publication du ZIP `work/b06-release/blacture-b06-drive.zip` (11 fichiers statiques et 299 070 octets), le propriétaire a connecté le client Web existant en Testing à l’origine canonique. Depuis Windows, il a importé `belvederes.md`, marqué une section comme lue et synchronisé l’ouvrage. Sur Android, le même compte a récupéré l’ouvrage et l’état de cette section. Une seconde section marquée comme lue hors ligne sur Android a été synchronisée à la reconnexion. Après synchronisation sous Windows, le propriétaire a retrouvé les deux sections lues.

**Contrôles reportés.** L’essai réel d’un second compte se fera dans un profil distinct quand le propriétaire disposera d’un compte de test. Le contrôle automatisé de refus d’un compte obsolète a réussi. Le passage d’OAuth en Production constitue une décision distincte de diffusion. La récupération après suppression distante et la migration des éditions relèvent de B07. Le renouvellement du jeton a été testé sur Drive réel pour le témoin B01a et sur le Drive simulé de B06. Les mesures de transfert des gros ouvrages et la relance de Blacture hors ligne depuis l’icône Windows du profil courant restent à couvrir. Le projet utilise le [niveau Standard de l’API Drive](https://developers.google.com/workspace/drive/api/guides/quotas). Seul le propriétaire réalise les opérations sur ses comptes et appareils.

## B07 — Éditions, récupération et stabilisation (F03/F14, Q11/Q13)
**Statut : Terminé après le checkpoint Windows et Android.** L’export, la restauration, le remplacement, le retrait local et la synchronisation des révisions ont été vérifiés. L’essai du second compte reste reporté.

- Valider la politique de nouvelle version, suppression, export/restauration et récupération après éviction, corruption ou désinstallation. Implémenter le minimum utile, avec confirmation et absence de perte silencieuse. Tester deux versions et reprise après panne.
- Couvrir la reconstruction du rendu quand l’importeur corrige un défaut sur une source identique. Aujourd’hui, l’empreinte du Markdown déduplique la réimportation et garde l’édition déjà stockée. Préserver les corrections et les positions migrables avant de permettre un remplacement.
- Tester les trois ouvrages DDJ complets et un ouvrage non DDJ, profils Windows/Android ; comparer les budgets de performance et corriger les régressions. Exécuter suite de validation et contrôles ciblés renforcés.
- Regrouper les essais manuels de volumétrie. Inclure l’import direct de 83,16 Mo sur téléphone Android, reporté avec l’accord du propriétaire à la clôture de B02, et relever la durée, la mémoire observable et la réactivité.
- Mettre à jour guide d'utilisation et de développement ; inventorier limites restantes.

**Acceptation :** lecteur utilisable quotidiennement, conservation des données vérifiée, résultats de qualité et performance consignés, installation documentée. Aucune promesse de publication.

**Premier lot de récupération.** Depuis la bibliothèque, exporter une sauvegarde locale `.blacture` pour l’ouvrage choisi. L’archive conserve son contenu, ses images, sa progression et les événements locaux et reçus. La vérification contrôle les empreintes, les longueurs et le contenu éditorial depuis le fichier seul. La bibliothèque et les données Google Drive restent en dehors de cette opération. Le scénario Chrome indépendant vérifie le téléchargement hors ligne, l’inspection depuis un profil vide, le refus des octets altérés et la reprise des lectures dans le profil d’origine.

**Contrôles.** `npm.cmd run quality` passe avec 393 tests, 93,33 % des lignes, 87,33 % des branches et zéro clone. Les 18 scénarios E2E Chrome passent. La revue et la QA indépendantes ont contrôlé le traitement des archives, la restauration hors ligne, le refus des références Drive incohérentes et l’adoption d’une révision dans deux profils Chrome. Le format d’édition partagé refuse certaines ancres dépassant 2 048 caractères.

**Source identique, rendu différent.** Comparaison locale en lecture seule du même Markdown avant et après le correctif des conteneurs. L’empreinte de la source est identique. Les deux rendus partagent 2 880 sections, 2 880 fragments, 15 948 ancres et 25 718 des 28 711 identifiants de blocs d’origine. La migration s’appuie sur les correspondances fiables. Ces nombres décrivent le contenu, indépendamment des lectures du propriétaire.

**Décision validée.** Remplacer l’édition dans la bibliothèque après confirmation de l’ouvrage ciblé. Migrer automatiquement le suivi dès que la correspondance est fiable. Donner un bilan global du suivi récupéré et conserver l’ancienne édition et son suivi dans une sauvegarde. La résolution des ambiguïtés passage par passage reste une option pour plus tard.

**Restauration et remplacement.** La restauration vérifie le contenu et la progression et refuse d’écraser un ouvrage présent. Le retrait local confirmé permet ensuite de restaurer l’édition précédente depuis son fichier de sauvegarde. Le remplacement conserve le suivi fiable et laisse dans la sauvegarde les passages ambigus et les consultations sans position fiable. La sauvegarde locale précédente peut être exportée avant de la renouveler.

**Google Drive.** Le transport simulé couvre le retrait suivi d’un nouveau téléchargement sur le même profil, la réémission d’une lecture restaurée, deux remplacements indépendants et l’adoption d’un successeur direct après confirmation. Les observations anciennes reprennent la durée maximale et réunissent la couverture. Les lectures nouvelles cumulent leurs événements distincts. Les fichiers Drive de l’édition précédente restent disponibles. Chaque appareil doit charger le candidat B07 avant de télécharger une révision.

**Mesures Windows sur corpus privé en lecture seule.** Chrome 158 sur deux profils isolés, un passage par taille. Les trois dernières opérations sont hors ligne. Les journaux agrégés de `work/b07-volume/` ne contiennent aucun contenu d’ouvrage. Zéro requête externe interceptée.

| Source | Import froid | Archive | Export | Vérification | Restauration |
|---|---:|---:|---:|---:|---:|
| 5,73 Mo | 2,94 s | 6,74 Mo | 0,41 s | 0,79 s | 1,21 s |
| 32,94 Mo | 14,21 s | 40,27 Mo | 1,15 s | 4,47 s | 4,81 s |
| 83,16 Mo | 66,33 s | 102,35 Mo | 1,89 s | 5,21 s | 12,39 s |

Le pic de mémoire résidente agrégée des processus Chrome atteint 3 813 Mio pendant la restauration du grand ouvrage, avec le profil d’origine encore ouvert. Un remplacement hors ligne B07 vers B07 du Markdown de 32,94 Mo a pris 33,40 s, dont 6,02 s de préparation et d’écriture. Le catalogue a conservé une seule entrée. L’ancienne édition a été exportée en 1,56 s et restaurée dans un profil vierge en 3,89 s. Aucun accès non local intercepté et aucun suivi préalable dans cette mesure ponctuelle. La reprise avec progression et images est couverte par les scénarios Chrome synthétiques. Les mesures sur téléphone restent à effectuer.

**Checkpoint groupé à effectuer par le propriétaire.** Le ZIP local `work/b07-checkpoint/blacture-b07.zip` contient 13 fichiers statiques (308 082 octets), avec le client Web public activé. Le propriétaire a publié le candidat. Le contrôle HTTPS public a retrouvé le bundle attendu `app-DSaKWbQa.js` sur l’origine habituelle. Restent la mise à jour des applications installées et le test du remplacement avec progression entre Windows et Android sur le jeu fictif préparé. Regrouper le test du grand Markdown sur Android et le contrôle hors ligne. L’essai du second compte reste reporté.

**Checkpoint Windows, étape initiale.** Après connexion à Drive, le propriétaire confirme l’import de l’ouvrage fictif, le marquage du Pommier comme lu et la synchronisation de cette première édition. La réception sur Android et le remplacement restent à vérifier.

**Checkpoint Android, première réception.** Le propriétaire confirme la récupération du Pommier lu depuis Windows et le marquage local de la Clairière. Cette lecture servira à vérifier la migration du suivi local lors de l’adoption de la révision.

**Checkpoint Windows, remplacement.** Le propriétaire confirme le remplacement par le Markdown révisé, une seule entrée au catalogue, le Pommier toujours lu, la présence de la Mare et la synchronisation de la révision vers Drive.

**Checkpoint Android et retour Windows.** Le propriétaire confirme l’adoption de la révision sur Android, les lectures du Pommier et de la Clairière et leur synchronisation. La Clairière est terminée à son retour sur Windows. Deux publications de la même source séparées par un remplacement intermédiaire ont ensuite fait apparaître deux libellés « édition mise à jour » dans la liste Drive.

**Correction de la liste Drive.** Proposer l’édition à jour ou la prochaine édition à adopter pour la copie locale. Grouper les révisions issues du même Markdown pour un même ouvrage, y compris quand un intermédiaire n’a pas été synchronisé. Les ouvrages homonymes et les révisions concurrentes de sources distinctes restent identifiables. Le catalogue utilise les métadonnées de filiation ou leur lecture bornée dans les anciens paquets. Les fichiers historiques restent conservés. Réimporter une source et un rendu identiques ne crée plus de révision.

**Candidat corrigé.** `work/b07-checkpoint/blacture-b07-correctif.zip` contient le build statique vérifié (13 entrées, 309 251 octets, bundle `app-C3gvNLLS.js`). Les 411 tests, les 18 scénarios Chrome et le scan Gitleaks passent. La couverture est de 93,44 % des lignes et 87,48 % des branches, avec zéro clone. Le contrôle HTTPS public a retrouvé le bundle corrigé. Le propriétaire confirme une seule entrée pour la révision dans la liste Drive existante sous Windows. Les anciens gros paquets dont le préfixe est indisponible restent affichés.

**Clôture du 27 novembre 2026.** Le propriétaire a importé le Markdown de 83,16 Mo sur son téléphone Android lors du checkpoint hors ligne. Il relève un peu plus d’une minute d’analyse, quelques secondes d’enregistrement et 46 avertissements de mise en forme simplifiée, comme sur Windows. L’ouverture et la navigation sont rapides selon son retour. Pas de chronométrage instrumenté ni de mesure mémoire sur le téléphone. Le découpage visible en fragments nuit au confort de lecture et relève de B08. Les parcours Windows de sauvegarde et de restauration, le test Drive sur les deux appareils et la suite Chrome couvrent les autres critères de récupération.

## B08 — Interface et expérience de lecture sur Windows et Android

**Statut : Terminé sur décision du propriétaire.** Le propriétaire a validé le thème « Papier et encre », le défilement par chapitre et l’adaptation à la largeur. Les contrôles automatisés du candidat publié passent. Le propriétaire autorise le commit et le push de B08 et regroupe la validation Windows et Android au checkpoint de B09.

- Reprendre la bibliothèque, l’import et les diagnostics, le lecteur, le sommaire, les renvois, les deux reprises de lecture et les réglages. Donner la priorité au texte et aux actions fréquentes sur petit écran.
- Afficher une barre de progression pendant l’import ou le remplacement d’un Markdown, avec l’étape en cours, l’annulation disponible et un état de fin ou d’erreur. Afficher un pourcentage lorsque l’avancement est mesurable et un indicateur indéterminé pendant les phases sans mesure fiable.
- Donner des repères de lecture par chapitre. Un titre isolé reste avec le texte qu’il introduit. Conserver les ancres, les renvois, les deux reprises et le chargement à la demande. Évaluer l’effort d’un éventuel mode paginé et d’une commande d’avance par écran.
- Replier le sommaire sur petit écran, avec un accès visible à la demande et fermeture à la sélection. Donner la priorité à la surface de lecture. Afficher le sommaire en colonne quand la fenêtre permet aussi une largeur de lecture confortable. Le comportement dépend de l’espace disponible, sur Windows comme sur Android.
- En vue étroite, le propriétaire préfère une barre fine sur une seule rangée. Garder des pictogrammes pour la bibliothèque, le sommaire et la taille du texte, avec des noms accessibles et des cibles tactiles d’au moins 44 px. Garder le retour à l’appel visible après un renvoi. Corriger la progression des sections dans le sommaire et celle des ouvrages depuis leurs menus en bibliothèque.
- Rendre explicites dans l’interface les états de disponibilité, d’enregistrement local, de synchronisation et de récupération. Concevoir ensemble les états vides, en cours et en erreur.
- Vérifier la lisibilité du français et des caractères chinois, la hiérarchie visuelle, le contraste, la navigation clavier et le focus sous Windows, ainsi que les cibles tactiles et le défilement sur Android.

**Acceptation.** Le propriétaire valide la direction visuelle. Un checkpoint groupé sur Windows et Android vérifie qu’on peut importer un ouvrage, retrouver un passage et une note, reprendre la lecture hors ligne et comprendre les états de stockage et de synchronisation. Les régressions fonctionnelles restent couvertes par les tests existants.

**Premier lot.** La barre d’import affiche les octets lus en pourcentage et l’étape pendant l’analyse, l’extraction et l’enregistrement. Elle disparaît au résultat ou à l’annulation. La revue et la QA indépendantes couvrent le worker, l’annulation et l’import hors ligne d’un Markdown synthétique de 1,52 Mo sous Chrome en vue bureau et tactile. `npm.cmd run quality` passe avec 416 tests, 93,51 % des lignes, 87,50 % des branches et zéro clone. Les 18 scénarios E2E Chrome passent. Le téléphone réel reste pour le checkpoint groupé de B08.

**Maquette du lecteur.** Le défilement par chapitre et les pages calculées pour l’écran montrent le même texte fictif, avec un sommaire, un réglage de taille et un titre accompagné de texte. Le défilement par chapitre est retenu. Effort estimé L pour B08.

**Étude des liseuses.** Comparer l’aspect de l’écran pendant la lecture, les commandes qui restent accessibles, l’ouverture du sommaire et des réglages et les repères de reprise. Revue des aides et illustrations des éditeurs au 27 novembre 2026.

| Liseuse | Lecture, réglages et navigation |
|---|---|
| Kindle | Le texte occupe l’écran. Un appui fait apparaître les commandes, dont `Aa` pour l’apparence. Le guide Kindle montre un sommaire et un aperçu des pages permettant d’explorer l’ouvrage et de revenir à sa lecture. L’app Android propose le défilement dans les réglages de mise en page. [Aide Kindle](https://digprjsurvey.amazon.com/csad/help/node/TABlJ4ot69emTO8jJG) · [Guide Kindle](https://d1ergij2b6wmg5.cloudfront.net/kug/kindle_2026/v1/en-US/html/kug.html) |
| Kobo | Le menu de lecture apparaît au toucher. Sommaire et réglages de texte ont des accès distincts. La navigation distingue le changement de page et le saut de chapitre. [Sommaire Kobo](https://help.kobo.com/hc/en-us/articles/360017865033-Use-the-table-of-contents-on-your-Kobo-Books-app-iOS-Android) · [Navigation Kobo](https://help.kobo.com/hc/en-us/articles/360017708194-Turn-pages-and-skip-chapters-in-your-book-on-the-Kobo-Books-app-iOS-Android) |
| Apple Books | Le menu de lecture donne accès au sommaire et aux thèmes. Les réglages regroupent taille, interligne et mode de défilement ou de changement de page. [Guide Apple Books](https://support.apple.com/en-my/guide/iphone/iphc1af7c57/27/ios/27) |
| Google Play Livres | Les options d’affichage regroupent texte et éclairage. La disposition peut s’adapter à l’orientation et à la taille de l’écran. Un appui affiche les repères de lecture et la navigation rapide. [Aide Play Livres](https://support.google.com/googleplay/answer/9755756?co=GENIE.Platform%3DAndroid) |

**Application à Blacture.** Garder le texte au premier plan, avec deux commandes explicites d’accès au sommaire et aux réglages. Le sommaire doit donner les titres et l’état de lecture. Les notes éditoriales ramènent au point d’appel. Sur écran large, limiter la largeur de la colonne de lecture. Sur écran étroit, la navigation se replie et le texte utilise toute la largeur utile. Les captures et la revue de référence guident la conception de Blacture.

**Coût des modes de lecture.** Sonde Chrome 158 Windows sur deux tailles de fenêtre et du texte fictif. Avancer d’une hauteur utile avec un léger chevauchement dans le flux est estimé S. Une maquette paginée est estimée M. Un mode paginé fiable pour le Markdown enrichi est estimé L en plus du flux. Les colonnes du navigateur divisent le texte et peuvent garder le titre avec son paragraphe. Elles coupent le tableau et l’image quand ceux-ci dépassent la hauteur de la zone. En vue étroite, agrandir la police de 18 à 26 px déplace le même passage de la page 3 à la page 5. Les modes pourront partager le contenu chargé et les ancres de reprise. Le développement d’un mode paginé reste à arbitrer après le lecteur continu.

**Lecteur continu.** Le sommaire est replié par défaut sous 52 rem et se ferme à la sélection. La barre de lecture laisse accessibles la bibliothèque, le sommaire et les réglages. Au-delà du seuil, le sommaire s’affiche dans une colonne et le texte conserve une largeur de lecture limitée. Le lecteur regroupe les titres successifs avec le texte qui suit et charge les passages voisins à la demande. La fenêtre garde au plus cinq passages en mémoire. Si cinq passages très courts tiennent sur un même écran, la commande « Passage suivant » permet de poursuivre. La contre-revue Chrome a vérifié le retour à l’appel d’une note, le maintien du passage visible à l’agrandissement de la police et l’enchaînement de chapitres courts.

**Mesure indépendante.** Sur Chrome 158 sous Windows en 1 280 × 900 hors ligne, un ouvrage fictif de 2,72 Mo et 480 chapitres s’ouvre en 31 ms après import. Trois réouvertures dans le même onglet donnent une médiane de 46 ms. Les 11 avances par défilement prennent 59 à 67 ms du geste au montage puis à l’image suivante. Au plus cinq passages sont montés, avec un accès ciblé par passage ajouté. La mesure porte sur le lecteur et des données synthétiques. Le téléphone réel reste au checkpoint groupé.

**Candidat du 27 novembre 2026.** La bibliothèque distingue le catalogue, l’import et les panneaux de stockage, sauvegarde et synchronisation. Les contrôles tactiles des panneaux atteignent 44 px sur Chrome en vue étroite. `npm.cmd run quality` passe avec 435 tests, 93,60 % de couverture des lignes, 87,00 % des branches et zéro clone. Les 21 scénarios de `npm.cmd run test:e2e` passent, dont le lecteur tactile simulé hors ligne et la fenêtre installée Chrome sous Windows. Audit npm et scan Gitleaks sans signalement. Le ZIP `work/b08-checkpoint/blacture-b08.zip` contient 13 fichiers statiques vérifiés par empreinte après compression, 312 546 octets, avec le client Web Drive de production et le bundle `app-iKUyx3OF.js`. Le propriétaire réalise le déploiement et l’essai groupé sur Windows et Android avant le commit de clôture.

**Déploiement du candidat.** Le propriétaire a publié le ZIP initial. Le contrôle anonyme HTTPS de `blacture.blavy.eu` renvoie 200 et le bundle `app-iKUyx3OF.js`. L’essai des parcours sur les appareils peut se faire sur cette version. La retouche de la barre étroite fait l’objet d’un contrôle visuel supplémentaire.

**Barre compacte.** Sur le build final en Chrome tactile simulé, la barre mesure 45 px à 320 px de large. Les cibles d’au moins 44 × 44 px gardent leurs noms accessibles, avec un retour de note contextuel. Les réglages incluent la progression en vue étroite et défilent en hauteur. Le panneau de progression retrouve sa place en vue large. La contre-revue à 320 × 360 px a vérifié l’accès tactile aux commandes, le focus et l’affichage de l’erreur si le mode hors ligne échoue. Le titre et le message de chargement sont stabilisés avant le déplacement du focus. `npm.cmd run quality` passe avec 436 tests, 93,60 % des lignes, 87,05 % des branches et zéro clone. Les 21 scénarios Chrome passent. Le ZIP statique local `work/b08-checkpoint/blacture-b08-barre-compacte.zip` contient 13 fichiers vérifiés, 312 954 octets, bundle `app-DeoBTJn3.js`. La version publique initiale reste disponible pour l’essai des parcours. La barre affinée reste à regarder sur le téléphone lors de sa mise en ligne.

### Étude de la bibliothèque et des actions sur les ouvrages

| Référence | Fonctionnement documenté | Application à Blacture |
|---|---|---|
| Kindle | La bibliothèque contient les ouvrages. Les commandes de tri et de filtre restent secondaires, avec un accès aux ouvrages récents. Sur mobile, `Aa` ouvre l’apparence pendant la lecture. | Faire de l’ouvrage l’entrée principale. Réserver les commandes de lecture au lecteur et la gestion globale aux paramètres. [Bibliothèque](https://digprjsurvey.amazon.com/csad/help/node/TsdpGRrbNmNohmj2Q9) · [Réglages de lecture](https://digprjsurvey.amazon.com/csad/help/node/TABlJ4ot69emTO8jJG) |
| Kobo | La bibliothèque regroupe les livres et collections. Les actions sur l’élément sont contextualisées. Le curseur de taille et le retour au texte par appui sur la page sont documentés pour la liseuse. | Afficher titre et progression, mettre le remplacement dans le menu de l’ouvrage. Régler la taille à la lecture et replier le panneau en touchant le texte. [Bibliothèque Android](https://help.kobo.com/hc/en-us/articles/360017707814-Organize-your-eBooks-and-audiobooks-on-your-Kobo-Books-app-for-Android) · [Commandes de la liseuse](https://help.kobo.com/hc/en-us/articles/360017640153-Kobo-eReader-basics-Reading-eBooks) |
| Apple Books | L’accueil met en avant les livres entamés. La bibliothèque propose grille ou liste et commandes de tri. Le menu associé à un titre donne accès aux actions sur ce titre. | Garder une liste lisible avec les titres disponibles et leurs deux reprises. Proposer une reprise mise en avant, selon l’usage réel du catalogue. [Lecture et accueil](https://support.apple.com/en-my/guide/iphone/iphc1af7c57/27/ios/27) · [Bibliothèque et organisation](https://support.apple.com/en-mk/guide/iphone/iphab219b91/ios) |
| Google Play Livres | Sur ordinateur, l’action d’import ouvre le sélecteur puis la sélection suffit. Sur Android, le guide prévoit l’ouverture du fichier depuis le gestionnaire, avec un réglage préalable propre aux PDF. | Faire de l’import local une action dédiée depuis la bibliothèque. Déclencher le travail dès la sélection du Markdown. [Import sur ordinateur](https://support.google.com/googleplay/answer/11012086?hl=en-SG) · [Import Android](https://support.google.com/googleplay/answer/11012086?co=GENIE.Platform%3DAndroid) |

**Revue de tous les parcours.** Le propriétaire valide l’implémentation de cette direction à la suite de la présentation.

| Parcours | Direction validée |
|---|---|
| Bibliothèque et reprises | Mettre en avant la dernière consultation de l’appareil, puis présenter la liste « Mes ouvrages » avec les états et les deux reprises. |
| Import et édition | Confirmé, « Importer » ouvre le sélecteur et le fichier choisi lance l’import. Le remplacement se choisit sur l’ouvrage et conserve la confirmation d’écrasement. Afficher l’avancement, l’annulation et les diagnostics seulement lorsqu’ils s’appliquent. |
| Lecture et notes | Confirmé, conserver la barre fine, passer à un curseur allant sous l’ancien minimum, rester au passage lors du changement de taille et fermer les panneaux au toucher sur la page. Le sommaire et le retour de note gardent des accès directs. |
| Progression | Conserver les deux reprises et la correction manuelle. Présenter la taille du texte puis la progression et les corrections dans le même panneau Réglages. |
| Paramètres, synchronisation et hors ligne | Regrouper Drive, stockage et sauvegardes derrière l’icône Paramètres. Afficher l’action utile selon l’état, notamment reprendre la connexion, récupérer un ouvrage ou demander la persistance. Garder les erreurs et mises à jour utiles visibles pendant un parcours. |
| Sauvegarde et restauration | Distinguer la gestion de la copie locale et la restauration dans les paramètres. Conserver l’inspection, la confirmation et le retour à l’édition précédente. |
| Installation et mise à jour | Garder un bouton quand une action est possible. Vérifier que la mise à jour préserve le passage et que la disponibilité hors ligne se lit dans les messages et paramètres. |

**Direction « Papier et encre » validée.** Fond papier ivoire, titres à empattements, commandes sobres et accent rouge terre cuite sur l’import, le passage actif et les repères. La maquette a servi à valider la bibliothèque, la lecture et les paramètres, sur écran étroit ou large.

**Intégration après retour Android.** Le lecteur utilise un curseur de 14 à 30 px par pas de 2, avec rendu immédiat et enregistrement en fin de geste. Les anciennes tailles sont relues à 16, 20 et 24 px. Un toucher dans le texte replie les menus de lecture et laisse fonctionner les liens. La bibliothèque présente un bouton d’import direct et une icône Paramètres. Le remplacement se déclenche depuis le menu d’un titre, avec confirmation après le choix du fichier. La modale Paramètres regroupe les commandes existantes de stockage, de sauvegarde et de Drive. La contre-revue a vérifié à 320 px le sélecteur et le retour du focus au clavier, l’ouverture exclusive des menus, la fermeture de la modale et la protection du remplacement.

**Contrôles avant intégration du thème.** Sur `app-D_B26fVA.js`, `npm.cmd run quality` passe avec 449 tests, 93,78 % des lignes, 87,19 % des branches et zéro clone. Les 22 scénarios de `npm.cmd run test:e2e` passent, dont l’import direct hors ligne, le refus du remplacement, la reprise avec le texte à 14 px, la PWA Windows installée et la synchronisation Drive simulée. L’aperçu « Papier et encre » a été vérifié dans Chrome à 320 et 1 024 px.

**Candidat « Papier et encre ».** Le thème s’applique à la bibliothèque, aux réglages du lecteur, aux états d’import et aux paramètres. La reprise en tête utilise l’ordre des consultations de l’appareil. Une ancienne bibliothèque avec une seule reprise peut l’afficher immédiatement. Avec plusieurs reprises anciennes sans ordre connu, l’ouverture d’un ouvrage fixe la carte. Le remplacement conserve la priorité lorsque la position migre. Le panneau **Aa** donne accès à la taille et à la progression aux deux largeurs. Dans Paramètres, la sauvegarde d’un ouvrage local et la restauration d’un fichier sont deux groupes distincts.

**Vérification du candidat.** `npm.cmd run quality` passe avec 457 tests, 93,93 % des lignes, 87,39 % des branches et zéro clone. `npm.cmd run test:e2e` passe ses 23 scénarios Chrome sur `app-CAIRn-Z0.js`. La QA indépendante a vérifié la séquence A → B → A, le remplacement et la reprise hors ligne. La contre-revue a reproduit puis vérifié la correction du retour clavier lorsqu’un import finit pendant la lecture. Les vues à 320, 390 et 1 100 px tiennent dans la fenêtre. Les contrastes mesurés sont 12,77:1 pour le texte courant et 6,81:1 pour le bouton Importer. Audit npm et Gitleaks sans signalement. Le ZIP `work/b08-checkpoint/blacture-b08-papier-et-encre.zip` contient 13 fichiers vérifiés par empreinte, 314 785 octets, bundle `app-PuIiBTWu.js` avec le client Drive de production. L’essai sur Android réel et la validation de la mise à jour installée restent au checkpoint. Le second compte Drive reste reporté comme convenu.

### Retour du 28 novembre 2026

Le propriétaire a publié le candidat et a dû reprendre la connexion Google Drive. Le contrôle public HTTPS confirme le bundle `app-PuIiBTWu.js`. Le propriétaire remplace le choix de transfert par ouvrage par une autorisation pour la bibliothèque. Une fois la connexion établie, l’envoi, la récupération sur les autres appareils et la progression doivent se faire automatiquement. Les états et actions exceptionnels doivent rester accessibles, dont la reprise de connexion demandée par Google et une décision nécessaire pour préserver une sauvegarde. Le compte associé, le scope `drive.file`, le caractère local-first et les protections de remplacement continuent de s’appliquer.

Le sommaire montre le statut à gauche du titre par un rond vide, grisé ou plein et un pourcentage en suffixe seulement pendant la lecture. La description du statut reste accessible. **Aa** et **Progression** sont deux commandes visibles aux deux largeurs. Les panneaux s’ouvrent indépendamment et se replient au toucher sur le texte ou avec Échap.

La comparaison en lecture seule du Markdown utilisé confirme une ancienne édition de 2 881 fragments dont l’introduction affichait le délimiteur Pandoc isolé. L’importeur actuel produit 2 880 fragments et interprète ce conteneur. Le lecteur détecte au chargement une paire d’anciens délimiteurs aux deux premiers fragments, la masque et enchaîne sur le texte. Les identifiants et le contenu enregistré restent disponibles. Ces éditions se corrigent à l’affichage dès la mise à jour de Blacture, sans réimport. La compatibilité vise la paire structurale prouvée et conserve les marqueurs ambigus, les citations et le code littéral.

**Vérifications du correctif.** La QA a vérifié le sommaire et les commandes à 320 et 1 100 px, ainsi que l’ouverture hors ligne d’une ancienne édition synthétique. Deux profils Chrome ont échangé l’ouvrage et sa progression avec un Drive simulé, dont une lecture hors ligne, une réponse 401 suivie de la reprise et l’adoption automatique d’une révision. La revue de sécurité a vérifié l’activation volontaire du partage global, la déconnexion pendant une autorisation dans un autre onglet, l’absence de republication après suppression distante et la préservation des branches concurrentes. Les confirmations exceptionnelles sont attachées à l’empreinte de la révision.

**Candidat pour le checkpoint groupé.** `npm.cmd run quality` passe avec 470 tests, 94,64 % des lignes, 86,94 % des branches et zéro clone. Les 24 scénarios de `npm.cmd run test:e2e` passent. Audit npm et Gitleaks sans signalement. Le ZIP `work/b08-checkpoint/blacture-b08-drive-et-lecture.zip` contient 13 fichiers statiques vérifiés par empreinte, 317 048 octets, bundle `app-DrZayz6T.js`. Le propriétaire publie ce ZIP puis vérifie la synchronisation avec Google Drive sur Windows et Android réel, ainsi que l’ancienne introduction à l’affichage, avant la clôture de B08. Aucun test de ce correctif n’a utilisé le compte Drive du propriétaire.

**Retour du propriétaire.** Un profil historiquement lié à Drive doit voir l’activation de la synchronisation globale dans un indicateur dépliable du bandeau. Le même panneau présente les autres alertes actives et leur action éventuelle. Le sommaire révèle la section courante à l’ouverture et utilise des lignes plus serrées. Le rond demi-plein distingue la lecture partielle. Les ronds corrigent la progression via l’écriture locale existante et son journal, avec un bouton de titre séparé pour naviguer. Estimation M, risque moyen lié à la progression et à l’autorisation Drive.

**Contre-vérifications.** La QA indépendante a contrôlé à 1 100 px et 320 px le défilement du sommaire sans déplacement de la page, le demi-rond, les corrections par toucher et clavier, ainsi qu’une alerte d’import UTF-8 et l’activation Drive d’un profil simulé. Les cases font 32 px à la souris et 44 px en tactile simulé. La revue a conduit à suspendre le comptage de lecture lorsque le panneau de notifications ou la modale Paramètres couvre le texte, à rendre visibles les erreurs de préférence et de popup, et à empêcher une autorisation lancée pendant le gel de mise à jour. L’E2E a confirmé le repli après une action et la persistance d’une correction hors ligne.

**Candidat notifications et sommaire.** Les 478 tests de `npm.cmd run quality` et les 25 scénarios Chrome de `npm.cmd run test:e2e` passent. Couverture de 94,72 % des lignes et 86,87 % des branches, zéro clone et Gitleaks sans signalement. Le ZIP `work/b08-checkpoint/blacture-b08-notifications-sommaire.zip` contient 13 fichiers statiques vérifiés par empreinte, 319 227 octets, bundle `app-Bc7doW3C.js`. La publication et l’essai groupé sur les appareils du propriétaire restent à confirmer.

**Reprise de la progression Drive depuis le bandeau.** Le journal et le dernier acquittement Drive déterminent la présence d’écritures locales en attente sur le profil associé. Le rappel reste disponible à la réouverture et indique que la progression est conservée sur l’appareil. Lorsque Google demande une autorisation et que le réseau est disponible, un bouton direct lance l’autorisation puis l’envoi. L’alerte reste visible après annulation et subsiste jusqu’à l’acquittement ou à la déconnexion volontaire. La synchronisation continue automatiquement tant que l’autorisation est valide. L’affichage utilise le bandeau existant, avec sa hauteur mesurée quand les commandes passent sur deux lignes. Effort S, risque faible sur l’interface et moyen sur l’interprétation de l’acquittement.

**Candidat reprise Drive.** Les 482 tests de `npm.cmd run quality` et les 25 scénarios Chrome de `npm.cmd run test:e2e` passent. Couverture de 95,65 % des lignes et 88,36 % des branches, zéro clone et Gitleaks sans signalement. La QA indépendante a confirmé à 320 px l’absence d’appel OAuth avant le clic suite au rechargement, la conservation de l’attente après annulation et le retrait du rappel après envoi. Le second profil affiche la progression reçue avec Drive simulé. Le ZIP `work/b08-checkpoint/blacture-b08-reprise-drive.zip` contient 13 fichiers statiques vérifiés par empreinte, 320 145 octets, bundle `app-CtMZ1KOG.js`. La relance dans la PWA installée et la validation de Google Drive réel restent au checkpoint du propriétaire.

**Sommaire en pleine hauteur.** Le panneau défile jusqu’au bas de la fenêtre sous la barre du lecteur, avec une largeur réglable et mémorisée sur l’appareil en vue large. Le chevron intégré remplace la ligne séparée des sous-sections. La QA indépendante a mesuré des lignes simples de 24,7 px à 1 100 × 680 px et des cibles de 44 × 44 px à 320 × 560 px en tactile simulé. Le panneau reste à un pixel du bas avant, pendant et après défilement. Le repli au passage du focus vers le texte protège les commandes au clavier sur écran étroit. Les renvois et le changement de taille du texte conservent le passage visé et le chargement à la demande. Effort S, risque moyen sur la disposition et la reprise.

**Candidat sommaire redimensionnable.** Les 492 tests de `npm.cmd run quality` et les 26 scénarios Chrome de `npm.cmd run test:e2e` passent. Couverture de 95,75 % des lignes et 88,34 % des branches, zéro clone et Gitleaks sans signalement. Le ZIP `work/b08-checkpoint/blacture-b08-sommaire-redimensionnable.zip` contient 13 fichiers statiques vérifiés par empreinte, 321 470 octets, bundle `app-EWsWmoch.js`. La publication et le checkpoint sur appareils réels restent au propriétaire.

**Marges, catalogue et menu d’édition.** Les vues utilisent davantage la largeur de la fenêtre et gardent une colonne de lecture bornée. À partir de 48 rem, le titre et son état, les deux reprises et le menu occupent la même rangée du catalogue. En vue étroite, les deux reprises se placent sous le titre et se replient selon l’espace disponible. La limite de largeur des contrôles ordinaires ne se reporte plus sur le menu d’édition. L’E2E indépendant reproduit les défauts sur le build précédent puis vérifie le menu à 1 024 et 320 px et le remplacement depuis le sélecteur à 320 px avec un ouvrage fictif. Effort S, risque faible.

**Candidat bibliothèque compacte.** Les 492 tests de `npm.cmd run quality` et les 27 scénarios Chrome de `npm.cmd run test:e2e` passent. Couverture de 95,75 % des lignes et 88,34 % des branches, zéro clone et Gitleaks sans signalement. Le ZIP `work/b08-checkpoint/blacture-b08-bibliotheque-compacte.zip` contient 13 fichiers statiques vérifiés par empreinte, 321 552 octets, bundle `app-CUJcdico.js`. La publication et le checkpoint sur appareils réels restent au propriétaire.

**Menu contextuel des ouvrages.** Le panneau flottant sombre et l’état ouvert du bouton distinguent les commandes du menu des reprises de lecture. Le menu agit sur l’ouvrage choisi pour remplacer, exporter sa sauvegarde, exporter celle de l’édition précédente quand elle existe, ou retirer sa copie locale après confirmation. La vérification et la restauration d’un fichier restent dans Paramètres. La QA indépendante a vérifié l’export du bon ouvrage hors ligne parmi deux, l’annulation du retrait, la restauration de la progression et l’accès à l’export de l’ancienne édition après adoption via Drive simulé. Effort S, risque moyen sur le ciblage et le retrait local.

**Vérification du menu contextuel.** Les 493 tests de `npm.cmd run quality` et les 27 scénarios Chrome de `npm.cmd run test:e2e` passent. Couverture de 95,67 % des lignes et 88,23 % des branches, zéro clone et Gitleaks sans signalement. Le ZIP local `work/b08-checkpoint/blacture-b08-menu-ouvrage.zip` contient 13 fichiers vérifiés par empreinte, 321 661 octets, bundle `app-Cp40CzDM.js`. La demande automatique de stockage persistant a été ajoutée au périmètre du checkpoint avant publication.

**Stockage persistant automatique.** La demande part en arrière-plan lorsqu’un premier ouvrage est disponible ou lorsque le catalogue d’un profil existant est chargé. Un marqueur transactionnel dans les préférences IndexedDB limite la demande à une tentative automatique par profil, y compris entre onglets. Les paramètres affichent l’état confirmé par le navigateur. En cas de refus ou d’erreur, le bandeau propose **Réessayer**. Un onglet contrôle à nouveau l’accord lorsqu’il reprend le focus. Si une notification réduit la hauteur de lecture, les réglages et la progression bornent leur panneau par l’espace restant. La QA indépendante a observé `persisted()` passer de `false` à `true` après import dans la PWA Chrome installée sous Windows, puis vérifié la reprise hors ligne dans un nouveau processus. Effort S, risque moyen sur le déclenchement et les parcours étroits.

**Candidat cumulatif B08.** `npm.cmd run quality` passe avec 496 tests, 95,67 % de couverture des lignes, 88,04 % des branches et zéro clone. Les 32 scénarios de `npm.cmd run test:e2e` passent. Gitleaks ne signale aucun secret. Le ZIP `work/b08-checkpoint/blacture-b08-stockage-persistant.zip` contient 13 fichiers vérifiés par empreinte, 321 979 octets, avec le bundle `app-DIb1XExg.js`. Le propriétaire réalise le déploiement et la validation groupée, dont l’essai sur téléphone Android réel, avant la clôture de B08.

**Paramètres simplifiés.** L’état de la persistance tient sur une ligne au bas des paramètres. Chrome ferme la fenêtre au clic ou à l’appui tactile sur l’arrière-plan. Les essais couvrent aussi le bouton Fermer, Échap et le retour du focus. La version intermédiaire a passé les 496 tests de qualité et les 32 scénarios Chrome.

**Bibliothèque et progression.** Le dernier ouvrage consulté apparaît une seule fois, dans la carte du haut. Son titre ouvre le premier passage. La carte garde les deux reprises et le même menu que les ouvrages de la liste. Le menu permet de corriger la progression de l’ouvrage, y compris hors ligne. Le marquage conserve la dernière consultation et les observations. La barre du lecteur retire l’ancien panneau. Le sommaire garde ses ronds et propose, pour une section corrigée manuellement, le retour au suivi automatique de sa branche. Une actualisation du catalogue conserve le menu ouvert et le focus par clé. Effort S, risque moyen pour les transactions de progression et le focus.

**Candidat pour le checkpoint groupé.** `npm.cmd run quality` passe avec 501 tests, 95,71 % de couverture des lignes, 88,10 % des branches et zéro clone. La QA indépendante valide les scénarios Chrome, dont les deux profils Drive simulés et la PWA Windows installée. La dernière exécution séquentielle (`node --test --test-concurrency=1 tests/e2e/*.spec.ts`) passe les 33 scénarios en 44,7 s après stabilisation des attentes de navigation et de chargement du suivi. Gitleaks ne signale aucun secret. Le ZIP `work/b08-checkpoint/blacture-b08-bibliotheque.zip` contient 13 fichiers vérifiés par empreinte, 322 117 octets, bundle `app-B8CWAZ_s.js`. Le menu a été vérifié à 320 et 1 100 px sur ce build. Le propriétaire publie le candidat et réalise le checkpoint Windows et Android réel avant clôture et commit de B08.

**Publication vérifiée le 29 novembre 2026.** Le contrôle HTTPS anonyme de `blacture.blavy.eu` renvoie 200 et le bundle attendu `app-B8CWAZ_s.js`. Le checkpoint sur les applications installées reste à confirmer.

**Clôture du 29 novembre 2026.** Le propriétaire reporte l’essai groupé sur appareils réels après B09 et demande de pousser B08 sur `main` dès maintenant. Les résultats automatisés ci-dessus sont les preuves de clôture de B08. La lecture, la reprise hors ligne et Drive réel restent au checkpoint groupé de B09.

## B09 — Reprise et signets dans le lecteur (F06, F13, F14)

**Statut : Terminé.** Parcours validé par le propriétaire le 29 novembre 2026. B08 est sur `main` au commit `fa9c811`. Effort S pour déplacer les commandes de reprise, M à L pour les signets personnels avec Drive, sauvegarde et changement d’édition.

- La bibliothèque ouvre l’ouvrage en cliquant sur son titre, à la dernière consultation ou au début lors du premier accès. Le menu de l’ouvrage reste accessible dans la liste et sur la carte du haut.
- L’icône **Signets** de la barre du lecteur donne accès à **Continuer ma lecture**, calculé à partir du premier passage non lu dans l’ordre du livre. Le panneau indique **Ouvrage terminé** quand le parcours est complet.
- Créer un signet au passage visible avec la commande sous la liste. Le signet courant est mis en surbrillance et la commande d’ajout se masque à cet emplacement. La liste suit l’ordre du livre, présente le titre de section et un court extrait, et chaque ligne a sa croix de suppression.
- Les signets personnels fonctionnent hors ligne, sont inclus dans les sauvegardes et suivent l’ouvrage quand Drive est activé. Lors d’un remplacement d’édition, retrouver le passage quand son ancre peut être reportée de façon fiable. Une entrée dont l’emplacement est introuvable reste identifiable et supprimable.

**Acceptation.** Après relecture d’un chapitre antérieur, le titre ouvre la dernière consultation et le signet automatique ouvre le premier passage non lu. Créer, retrouver, ouvrir et supprimer un signet hors ligne sur Windows et Android, vérifier sa conservation après relance et sauvegarde, et vérifier que la suppression se propage après reconnexion entre deux appareils. Un changement d’édition préserve les repères dont l’ancre reste identifiable et signale les autres.

**Vérifications.** `npm.cmd run quality` passe avec 520 tests, 95,48 % de couverture des lignes, 87,67 % des branches et zéro clone. La QA indépendante passe les 34 scénarios Chrome, dont le choix distinct des deux reprises, les signets hors ligne, la restauration, le remplacement d’édition et Drive simulé dans les deux sens. Un essai complémentaire retrouve le signet dans la PWA Windows après relance dans un nouveau processus Chrome avec le serveur arrêté. La revue du stockage et du transport a conduit à isoler strictement la portée des signets et à borner l’union des instantanés avant mise en cache. La revue du lecteur a amélioré la description accessible des commandes. Gitleaks ne signale aucun secret.

**Candidat et suite.** Le ZIP `work/b09-checkpoint/blacture-b09-signets.zip` contient 13 fichiers statiques vérifiés par empreinte, 326 598 octets, bundle `app-B5I-5BH7.js`. Le panneau Signets a été contrôlé à 320 et 1 100 px. Après publication par le propriétaire, réaliser le checkpoint commun Windows et Android avec un ouvrage déjà présent. Vérifier la lecture et les renvois, puis la reprise et une création suivie d’une suppression de signet hors ligne et synchronisée. Android physique et Drive réel attendent ce checkpoint.

**Retouches du checkpoint.** L’état de lecture s’aligne à droite du titre sur la carte et dans la liste lorsque la largeur le permet. L’extrait du passage visé est intégré au bouton d’ajout ou de retrait du signet. `npm.cmd run quality` passe avec 520 tests. Les 34 scénarios Chrome passent en séquentiel, dont les deux régressions reproduites avant correction. Le ZIP cumulatif `work/b09-checkpoint/blacture-b09-interface.zip` contient 13 fichiers vérifiés, 326 672 octets, bundle `app-D7W_2eYT.js`. Le panneau a été revérifié à 320 et 1 100 px sur ce build.

**Reconnexion Drive au choix de l’utilisateur.** La case **Tenter automatiquement la reconnexion à l’ouverture** est décochée par défaut et mémorisée sur cet appareil. Le texte explique le choix, le geste prévu par Google et le recours au bouton manuel en cas de refus du navigateur. La tentative utilise `prompt: "none"` une fois par chargement et vérifie le compte déjà associé et le maintien du choix avant de reprendre la synchronisation. La QA simule succès, popup bloquée, geste exigé, décochage et déconnexion. La revue OAuth couvre aussi le mauvais compte, le callback tardif et la révocation en cours. Dans un Chrome isolé avec le bloqueur actif, la sonde locale constate un refus à l’ouverture automatique et un succès au clic. Le comportement de Google réel reste au checkpoint. Effort S, risque moyen sur l’autorisation.

**Bandeau commun du lecteur.** La marque et les commandes partagent une rangée en vue large. La barre à icônes garde ses commandes à 320 px. Le sommaire se cale au bas de l’en-tête mesuré, y compris après redimensionnement. Le libellé de succès du cache hors ligne disparaît. La préparation, les erreurs et les mises à jour restent visibles. Sur le build de publication, la hauteur à 1 315 px passe de 110 à 53 px. La QA et la contre-revue couvrent le focus, le repli des panneaux, les alertes et le sommaire jusqu’au bas de la fenêtre. Effort S.

**Candidat cumulatif.** `npm.cmd run quality` passe avec 526 tests, 95,54 % de couverture des lignes, 87,84 % des branches et zéro clone. Les 36 scénarios Chrome de la QA indépendante passent en séquentiel, dont Drive simulé et la relance hors ligne de la PWA Windows. Gitleaks ne signale aucun secret. Le ZIP `work/b09-checkpoint/blacture-b09-bandeau-drive.zip` contient 13 fichiers vérifiés, 327 603 octets, bundle `app-CNQwLkMZ.js`. La publication et le checkpoint groupé Windows et Android avec Drive réel restent à faire.

**Correction du 1er décembre 2026.** Après une reconnexion réussie, l’alerte Drive disparaît du bandeau et l’envoi continue en arrière-plan. Les paramètres affichent l’état de l’échange. Les erreurs actives et les interruptions qui nécessitent une nouvelle autorisation restent signalées. Deux régressions ont échoué avant correction puis réussi, dont une reconnexion automatique après un échec de préparation. TypeScript, ESLint, Prettier et les 599 tests de `npm.cmd run quality` passent, avec 95,75 % de couverture des lignes et 88,49 % des branches. Le lancement de `jscpd.exe` reste bloqué. Gitleaks ne signale aucun secret dans le diff suivi. `npm.cmd run build` passe et l’archive cumulative `work/b12-b13-checkpoint/blacture-b12-b13-alerte-drive.zip` contient 13 fichiers vérifiés par empreinte, 333 916 octets, bundle `app-CQA5513o.js`. Le scénario Chrome complété attend le contrôle B14. Le résultat sous Android avec Drive réel reste à vérifier après publication par le propriétaire.

**Archive cumulative du 1er décembre 2026.** Le ZIP `work/b12-b13-checkpoint/blacture-b12-b13-cumulatif-drive.zip` réunit le dernier candidat B12–B13 et la correction du bandeau Drive. Seul `src/sync/drive-panel.ts` a été remplacé dans la copie des sources du candidat. TypeScript, le build Vite et 48 tests Vitest ciblés passent sur cette copie. L’archive compte 13 fichiers vérifiés par SHA-256, 334 021 octets, bundle `app-C75FExbe.js`. Le lanceur B14 est validé séparément dans le dépôt. Chrome et Android n’ont pas été réexécutés pour cette archive.

**Clôture du 2 décembre 2026.** Le propriétaire confirme le fonctionnement du panneau et la synchronisation des signets entre les deux appareils. Les scénarios Chrome vérifient les deux reprises, la suppression hors ligne et la relance. Le signet courant est mis en surbrillance, l’ajout est placé sous la liste et la croix supprime le signet.


## B10 — Bibliothèque commune aux appareils (F01, F11, F12)

**Statut** Terminé.

**Validé par le propriétaire le 30 novembre 2026.** Remplacer le retrait par appareil par une suppression confirmée sur tous les appareils. Partager l’ouvrage mis en avant dans **Dernière consultation**. Effort L, risque élevé sur les suppressions hors ligne, l’échange d’états et la reprise avec des appareils décalés. Réalisation sur le candidat B09 et checkpoint commun sur appareils réels.

**Acceptation.** Après ouverture d’un ouvrage sur un appareil, les profils synchronisés mettent en tête le même ouvrage, y compris si l’ouverture reprend exactement le même passage. Après annulation de la confirmation, l’ouvrage reste disponible. Après confirmation hors ligne, il disparaît localement et les autres appareils le retirent à leur prochaine synchronisation. Une édition, des lectures ou des signets provenant d’un appareil en retard ne recréent pas l’ouvrage. Un profil neuf converge vers la même bibliothèque. Les ouvrages voisins et les sauvegardes exportées restent disponibles. Un import ou une restauration volontaire peut recréer une entrée indépendante.

**Statut et preuves.** Implémenté, candidat du checkpoint groupé. Les régressions ont d’abord reproduit le classement local et la réapparition d’un ouvrage par un ancien onglet. `npm.cmd run quality` passe avec 556 tests, 95,65 % des lignes, 88,08 % des branches et zéro clone. `npm.cmd run build` passe. La suite séquentielle `node --test --test-concurrency=1 tests/e2e/*.spec.ts` passe ses 37 scénarios Chrome en 101,8 s. Le scénario Drive simulé vérifie la suppression hors ligne, la fermeture du lecteur dans une autre fenêtre, la convergence entre profils, les relances et le profil vierge. Les revues indépendantes de code et de sécurité confirment les corrections. Gitleaks ne signale aucun secret dans l’historique, le diff ou les nouveaux fichiers candidats.

**Limites du candidat.** L’échange requiert B10 sur chaque appareil et un lien Drive pour la propagation. Les lots de suppression écartent les objets historiques de la bibliothèque, tandis que leurs fichiers techniques restent dans Drive. Un profil neuf doit retrouver les marqueurs sur Drive. Un import ou une restauration volontaire sur un appareil ayant déjà reçu la suppression utilise une nouvelle identité. Le cache persistant évite de relire les lots connus après redémarrage. Le premier échange d’un profil neuf relit les lots historiques. Mesurer ce coût avant de décider s’il faut les regrouper.

**Build de publication.** Le ZIP cumulatif B09/B10 `work/b10-checkpoint/blacture-b10-bibliotheque-commune.zip` contient 13 fichiers statiques vérifiés par empreinte, 329 804 octets, bundle `app-jpI_CkgN.js`. Le propriétaire réalise la publication et le checkpoint groupé Windows et Android avec un ouvrage synthétique et Google Drive réel.

**Retour du 2 décembre 2026.** Sur le candidat publié, « Sources » arrive tardivement sur Android. Le propriétaire constate ensuite qu’« editorial », importé sous Windows et jamais supprimé par lui, n’apparaît sur aucun des deux appareils. La notification concerne un conflit de rendu distinct de la connexion. Les essais simulés reproduisent l’import Windows pendant les connexions successives dans un ordre différent et confirment la convergence. L’absence d’un ouvrage du listing Drive conserve sa copie locale. Une suppression partagée de même identité reproduit une disparition en laboratoire, sans preuve qu’une telle suppression existe sur le compte du propriétaire. La cause réelle reste ouverte. Une régression indépendante est corrigée. L’échec de téléchargement d’un ouvrage identifié ne bloque plus une révision d’un autre ouvrage. L’alerte de rendu indique désormais le titre de l’ouvrage concerné.

**Candidat de contrôle.** Le ZIP `work/b16-correctifs/blacture-b16-correctifs.zip` réunit B13–B16 et ces retouches de B09/B10. Il contient 13 fichiers vérifiés par empreinte et affiche la version `46529610374a` dans les paramètres. Build Vite, typage, ESLint, Prettier, 659 tests Vitest, 44 scénarios Chrome séquentiels (89,5 s), Gitleaks et mesure de duplication réussis. Couverture de 95,85 % des lignes et 88,78 % des branches. La revue indépendante confirme l’isolation des révisions identifiées et le maintien du garde-fou pour un paquet inconnu. Après publication, vérifier d’abord que les deux appareils affichent le même identifiant, puis qu’un nouvel ouvrage fictif importé sous Windows y reste et arrive sur Android. L’essai réel avec la nouvelle version reste à faire.

**Retour sur le candidat de contrôle.** Le nouvel ouvrage fictif et les signets se sont synchronisés selon le propriétaire. Une alerte de conflit de rendu du même ouvrage persiste sur les deux appareils. Les tests reproduisent l’alerte pour des paquets qui diffèrent seulement par le titre ou les avertissements d’import. Un rapprochement compare désormais le rendu après validation des empreintes, de l’identité et de la filiation. Il préserve les paquets existants et l’échange de progression lorsqu’ils sont équivalents. Le conflit reste signalé si le rendu diffère. L’activation d’une révision reste bloquée lorsqu’elle partirait d’un rendu différent de la copie locale. L’origine exacte de l’alerte du compte réel reste à vérifier avec la version 0.5.

**Version 0.5.** Les paramètres affichent désormais un numéro de version lisible. L’empreinte du cache reste interne. Le ZIP `work/release-0.5/blacture-0.5.zip` contient 13 fichiers vérifiés par empreinte. Build, TypeScript, ESLint, Prettier, 668 tests Vitest sur 47 suites, Gitleaks et mesure de duplication réussis. Couverture de 95,89 % des lignes et 88,89 % des branches. Les 44 scénarios Chrome passent, puis les 3 scénarios Drive réussissent à nouveau après la dernière protection de filiation. La contre-revue vérifie qu’un paquet invalide bloque seulement l’adoption de sa lignée et laisse les autres ouvrages se synchroniser. Après publication, contrôler la version affichée et l’alerte de l’ouvrage déjà présent, sur les deux appareils.

**Diagnostic après publication.** Les deux appareils affichent la version 0.5. La validation et la comparaison locales en lecture seule des deux sauvegardes confirment une source et une identité d’édition communes. Une copie contient des délimiteurs Pandoc anciens enregistrés comme texte. L’autre contient le rendu qui les interprète. La comparaison retrouve le même texte éditorial après retrait analytique des délimiteurs. Une simulation avec le moteur de migration conserve la position et la progression sur le texte. Seule l’observation portant sur un délimiteur est écartée. La réparation de l’édition partagée reste à valider séparément. La présence et le contenu des variantes dans Drive restent à confirmer.

**Réparation ponctuelle retenue.** Le propriétaire accepte de repartir sans progression sur cet ouvrage. Le parcours de suppression partagée puis de restauration du bon rendu depuis la sauvegarde Windows a été exécuté intégralement avec les deux archives en mémoire, deux IndexedDB isolées et un Drive simulé. Le conflit initial est reproduit sur les deux profils. Après propagation de la suppression, la restauration via **Importer** crée une identité indépendante. Les deux profils convergent ensuite vers une seule entrée au rendu corrigé, avec une progression initiale vide et aucun conflit. Les anciens objets Drive simulés sont conservés. Le propriétaire fait les deux opérations sur son compte réel, avec contrôle de la disparition sur Android avant la restauration.

**Essai réel.** La suppression lancée sur Windows s’est propagée à Android après un délai perceptible. Après restauration de la sauvegarde Windows, l’ouvrage est réapparu sur Android au bout d’environ deux à trois minutes selon le propriétaire, même après retour au premier plan et relance. Le propriétaire a confirmé la disparition de l’alerte. La réparation ponctuelle de l’ouvrage est validée.

**Décision validée.** Indiquer dans le bandeau quand l’échange Drive est actif et quand un ouvrage est en cours de récupération. Ajouter **Synchroniser maintenant** dans **Paramètres → Google Drive**. Le bouton lance le cycle existant avec le compte connecté et se désactive pendant un échange. Afficher chaque ouvrage dès son enregistrement local complet. Effort S à M, complexité moyenne et risque moyen sur l’ordonnancement entre onglets et le rafraîchissement du lecteur. Les deux à trois minutes rapportées concernent le cycle complet et ne permettent pas de mesurer chaque étape.

**Version 0.6 en validation.** Le ZIP `work/release-0.6/blacture-0.6.zip` contient 13 fichiers vérifiés par empreinte. Build, TypeScript, ESLint, Prettier, 677 tests Vitest sur 47 suites, 45 scénarios Chrome séquentiels (88,4 s), Gitleaks et mesure de duplication réussis. Couverture de 96,05 % des lignes et 89,09 % des branches. Le scénario Chrome à 320 px suspend les images du second ouvrage pour vérifier que le premier est déjà visible, que le bandeau signale la récupération et que le bouton désactivé conserve le focus. Les contrôles indépendants couvrent aussi le paquet de texte ralenti, le verrou entre fenêtres, l’expiration de l’autorisation et l’abandon hors ligne. Après publication, contrôler le bouton et le bandeau en un échange sur Android avec Drive réel.

**Retouche 0.6.1.** Google Drive est déplié à la première ouverture des paramètres. Le repli volontaire est conservé pendant la session. Le scénario Chrome confirme l’ouverture initiale, le repli conservé et le chargement de la connexion Google à l’ouverture pour un profil neuf. Les quatre scénarios Chrome Drive, le typage, ESLint et Prettier ciblés passent. Le ZIP `work/release-0.6.1/blacture-0.6.1.zip` contient 13 fichiers vérifiés par empreinte et passe Gitleaks.

**Checkpoint du 2 décembre 2026.** Le propriétaire confirme la propagation de la suppression puis la restauration d’un ouvrage entre Windows et Android. Sur la version 0.6.1 publiée, il confirme l’ouverture initiale du panneau Google Drive. Le bouton **Synchroniser maintenant** et l’indication d’activité restent à vérifier ensemble sur Android avec Drive réel.

**Clôture du 2 décembre 2026.** Le propriétaire confirme le contrôle de synchronisation sur Android avec Drive réel après publication de la 0.6.2. Le scénario de récupération progressive, les cas d’expiration d’autorisation et les conflits de rendu sont en complément vérifiés avec Drive simulé.

**Contrôles de clôture B10.** Build Vite, typage, ESLint, Prettier et 677 tests Vitest réussis sur le contenu destiné à `main`. Couverture de 96,06 % des lignes et 89,05 % des branches. Zéro clone détecté par `jscpd`. Les 16 scénarios Chrome Drive simulé et bibliothèque passent en 34,8 s.

## B11 — Import unifié des ouvrages et sauvegardes (F01, F02, F03, F14)

**Statut** Terminé.

**Validé par le propriétaire le 30 novembre 2026.** La bibliothèque ouvre le même sélecteur pour le Markdown et les sauvegardes `.blacture`. Retirer la commande de remplacement du menu des ouvrages et la restauration des paramètres. Effort L, risque élevé sur la reprise des journaux, les conflits et le remplacement atomique.

**Acceptation.** Importer directement un ouvrage inédit. Retrouver un Markdown déjà importé à partir de son identité. Proposer le remplacement des ouvrages reconnus, la création d’une copie indépendante ou l’annulation pour les éditions candidates. Préserver la sauvegarde de l’édition sortante, signaler une perte de suivi et demander confirmation si la sauvegarde précédente doit être renouvelée. Vérifier l’intégrité des archives avant toute écriture. Une sauvegarde de la même édition ajoute le suivi et les signets récupérables en conservant la position courante et les corrections en conflit. Le réimport de la même sauvegarde reste idempotent. Les commandes d’export et de suppression restent accessibles dans le menu des ouvrages.

**Checkpoint.** Regrouper les essais réels de B09 à B11 après publication du build cumulatif par le propriétaire. La demande explicite de commit et de push intervient à la fin de B11.

**Retouche du sommaire.** Le propriétaire demande avant le commit un triangle de dépliage dans la première colonne, suivi du rond de progression et du titre. Les lignes sans enfant réservent la même largeur. Déplier une rubrique ne modifie ni la lecture ni la position. Effort S.

**Décision validée le 2 décembre 2026.** Retirer la commande dédiée **Choisir un ouvrage à remplacer**. **Importer** propose toujours le remplacement ou la copie pour les ouvrages reconnus, y compris si un correctif de l’importeur modifie le rendu de la même source. Une édition qui change de titre et de contenu sans correspondance reconnue est importée séparément.

**Preuves.** `npm.cmd run quality` passe avec 576 tests, 95,72 % des lignes, 88,31 % des branches et zéro clone. `npm.cmd run build` passe. `node --test --test-concurrency=1 tests/e2e/*.spec.ts` passe les 40 scénarios Chrome sur le build final en 102,6 s. La QA vérifie l’import unifié hors ligne, l’annulation, la copie et le remplacement, la fusion réitérée d’une même édition avec position et signets, ainsi que l’alignement du sommaire et l’action de dépliage. Les contre-revues vérifient les limites du journal, les signets remappés ou issus d’un autre ouvrage et la récupération d’un suivi ancien sans journal.

**Build de publication.** Le ZIP cumulatif B09–B11 `work/b11-checkpoint/blacture-b11-import-et-sommaire.zip` contient 13 fichiers vérifiés par empreinte, 332 269 octets, bundle `app-Dh9OwCPu.js`. La publication et un checkpoint groupé Windows et Android avec Drive réel restent au propriétaire. Les essais automatisés ont utilisé des données synthétiques et un Drive simulé.

**Clôture du 2 décembre 2026.** Le propriétaire a restauré une sauvegarde via **Importer** sur Windows et retrouvé l’ouvrage sur Android. Les scénarios automatisés couvrent le Markdown, le remplacement ou la copie et le réimport idempotent.


## B20 — Recherche dans le texte de l’ouvrage

**Statut** Terminé. Effort M à L, complexité élevée, risque élevé sur la fluidité des gros ouvrages.

**Acceptation** La loupe du bandeau ouvre un panneau compact avec un champ, le rang sur le total, deux flèches et la fermeture. La recherche fonctionne hors ligne dans tout le texte de l’ouvrage ouvert, y compris les chapitres hors écran et les notes éditoriales. Chaque navigation sélectionne le bon passage et surligne l’occurrence exacte. Vérifier les accents, les majuscules, le chinois, les résultats répartis sur plusieurs fragments, le clavier et la vue compacte. Signaler l’absence de résultat et l’échec éventuel. Une nouvelle saisie, une fermeture ou un changement d’ouvrage annule le balayage en cours. La fermeture conserve la requête et le rang tant que l’ouvrage reste ouvert.

**Choix d’implémentation** Balayer le texte HTML stocké dans IndexedDB en petits lots. Conserver un cumul par fragment ayant des résultats, puis localiser l’occurrence lorsque son passage est ouvert. Ce choix évite une migration ou une reconstruction d’index à l’import. Mesurer la latence et la réactivité sur un ouvrage synthétique volumineux avant d’envisager un index persistant.

**Mesure Windows** Dans une page de banc Chrome en vue tactile simulée de 390 × 844, 2 880 fragments synthétiques totalisant 53,47 Mo de HTML sont stockés dans IndexedDB. Le balayage prend 2,30 s pour six occurrences, 2,21 s pour 9 403 212 occurrences de `e` et 2,05 s pour un terme absent. L’écart maximal relevé entre les ticks de la sonde de 16 ms est de 30 ms pendant ces balayages. Une exécution par requête, hors import, sans extrapolation au téléphone. Le budget de travail est contrôlé entre les fragments. Un fragment isolé très volumineux peut prendre plus de temps à analyser.

**Retouche B21** L’entonnoir du sommaire affiche le champ de filtre. Recliquer le masque et efface le filtre pour retrouver l’arborescence.

**Contrôles** Build Vite, typage, ESLint, Prettier et 694 tests Vitest sur 49 suites réussis. Couverture de 95,88 % des lignes et 88,59 % des branches. Zéro clone détecté par `jscpd`. Les régressions ont d’abord mis en évidence le masquage des anciens délimiteurs Pandoc et la perte de focus lors de navigations concurrentes, puis sont passées après correction et contre-revue. Sur le ZIP final, 47 des 48 scénarios Chrome sont passés au premier essai. Après stabilisation du test d’ouverture du sommaire pendant le chargement, les 14 scénarios Chrome du lecteur rejoués passent. Le parcours B20 couvre hors ligne à 320 px la navigation vers un chapitre non affiché, le compteur, les flèches, les notes et la surbrillance exacte.

**Candidat 0.6.4** `work/release-0.6.4/blacture-0.6.4.zip` contient 13 fichiers vérifiés par empreinte et passe Gitleaks. Après publication, essayer sur Android la loupe dans un gros ouvrage, passer au résultat suivant et vérifier que l’entonnoir affiche puis masque le filtre. La latence et le confort avec le clavier sur téléphone réel restent à confirmer.

**Retour et ajustement 0.6.5** Le propriétaire confirme le fonctionnement de la recherche et demande de retrouver la requête à la réouverture. Le lecteur garde le champ et le rang sélectionné en mémoire tant que l’ouvrage reste ouvert. Si le résultat actif est toujours dans le passage courant, il le surligne à nouveau. Fermer le panneau annule les traitements en cours et reprend le suivi de lecture. Les régressions vérifient la reprise sans nouveau balayage, la fermeture avec Échap, une recherche interrompue et la remise à zéro au changement d’ouvrage. Le scénario Chrome confirme que douze secondes simulées sur une occurrence de recherche gardent la rubrique non commencée tant que le panneau reste ouvert.

**Contrôles 0.6.5** Typage, ESLint, formatage ciblé, 77 tests Vitest et les 8 scénarios Chrome recherche et progression passent. Le ZIP `work/release-0.6.5-ready/blacture-0.6.5.zip` contient 13 fichiers vérifiés par empreinte et passe Gitleaks.

**Clôture du 2 décembre 2026.** Le propriétaire confirme le fonctionnement de la recherche et autorise la clôture après l’ajustement de reprise en 0.6.5. Le détail de la latence et du confort avec le clavier sur téléphone réel n’a pas été mesuré dans les contrôles ci-dessus.

## B21 — Filtrage du sommaire

**Statut** Terminé. Le propriétaire priorise B21 après B10 le 2 décembre 2026. Effort S à M, complexité moyenne, risque moyen pour les arborescences profondes et le clavier.

**Acceptation** Filtrer les titres de tout le sommaire au fil de la saisie, indépendamment de la casse et des accents. Conserver l’ordre et les parents utiles pour situer chaque résultat. La sélection d’un titre ouvre la rubrique correspondante. La saisie seule conserve le passage courant et sa progression. Effacer le filtre restaure l’arborescence et ses dépliages. Vérifier les titres imbriqués ou répétés, les titres en chinois, l’absence de résultat, le clavier et la vue étroite tactile. Utiliser les titres déjà chargés par le lecteur afin de permettre le filtrage hors ligne.

**Mise en œuvre** Le filtre reste visible au-dessus de la liste qui défile. Les résultats conservent les indicateurs et les commandes de progression. Le champ accepte la composition de caractères et Échap efface la saisie. Si l’utilisateur a navigué pendant le filtrage, l’effacement révèle la rubrique courante et conserve les autres dépliages.

**Sonde sur gros sommaire** Avec 4 200 titres synthétiques répartis sous 42 rubriques, Chrome sur Windows en vue tactile simulée de 390 × 844 affiche la recherche `etape 42` en 23 ms après deux images. La requête `e`, qui affiche les 4 242 entrées, prend 166 ms dans le gestionnaire de saisie et 188 ms jusqu’à la seconde image. Mesures exploratoires d’un seul passage, avant l’ajustement des marges du panneau.

**Contrôles du 2 décembre 2026.** Build Vite, typage, ESLint, Prettier, 681 tests Vitest sur 47 suites et zéro clone détecté par `jscpd`. V8 mesure 96,10 % des lignes et 89,03 % des branches. Les trois premiers tests unitaires B21 ont échoué avant implémentation. La revue indépendante et les tests Chrome ont relevé un écart de hauteur en vue étroite qui a été corrigé et revérifié. Les 47 scénarios Chrome passent en 116,9 s sur le candidat final. Ils couvrent le clavier, les titres répétés, l’effacement et la navigation hors ligne en mode tactile simulé à 320 px. L’archive `work/release-0.6.3-final/blacture-0.6.3.zip` contient 13 fichiers vérifiés par empreinte et passe Gitleaks.

**Clôture du 2 décembre 2026.** Le propriétaire confirme que le filtre fonctionne sur Windows et Android avec le candidat 0.6.3. Les scénarios automatisés couvrent aussi les titres répétés, le clavier, l’effacement et la navigation hors ligne.

## B22 — Choix du thème (F04)

**Statut** À faire, non planifié. Périmètre à arbitrer et estimations provisoires.

Évaluer les variantes de **Papier et encre**, notamment un thème sombre et le suivi du thème du système. Arbitrer si le choix s’applique au lecteur ou à toute l’application. Vérifier la lisibilité du texte, des liens, des indicateurs et du focus sur les deux plateformes. Le changement garde la position de lecture et le choix reste disponible hors ligne. Effort M, complexité et risque moyens.

## B23 — Confort de lecture (F04)

**Statut** Terminé. Le propriétaire valide le regroupement de B23 et B27 et demande le 3 décembre 2026 la réalisation de la police, de la largeur et de l’interligne dans le même lot. Effort M, complexité et risque moyens. L’effort dépend surtout de la conservation du passage à l’écran et du contrôle des polices sur les deux plateformes.

**Repères** Le menu Aa de Kindle sépare police et taille des marges et de l’interligne. Kobo Books sur Android propose ces quatre réglages dans le menu de lecture. Kobo Web Reader propose trois choix de marges et place l’interligne dans les réglages avancés. Apple Books place la taille au premier niveau, puis la police et les espacements dans la personnalisation. Ces sources décrivent les réglages disponibles. [Kindle](https://digprjsurvey.amazon.com/csad/help/node/T5Y94BzSCGwm0vd75W) · [Kobo Android](https://help.kobo.com/hc/en-us/articles/360017865293-Adjust-page-margins-line-spacing-and-more-on-the-Kobo-Books-app-iOS-Android) · [Kobo Web](https://help.kobo.com/hc/en-us/articles/35996239522967-Kobo-Web-Reader-Navigation-Reading-Features) · [Apple Books](https://support.apple.com/en-bw/guide/iphone/iphc1af7c57/27/ios/27)

**Périmètre validé**

- Utiliser la popup **Aa** existante, avec les commandes empilées et appliquées immédiatement. Garder le curseur **Taille du texte** en tête, puis **Police**, **Largeur du texte** quand la zone de lecture est assez large, et **Interligne**.
- Proposer deux choix de police, **Avec empattements** (le rendu actuel par défaut) et **Sans empattements**. Commencer par les polices système et vérifier les substitutions pour les caractères chinois hors ligne sur Windows et Android.
- Proposer **Étroite**, **Standard** (largeur actuelle par défaut) et **Large**. Régler la largeur maximale de la colonne centrée, indépendamment de la taille et de la famille de police. En vue étroite, garder les marges réduites et masquer la commande si les choix ne produisent plus de différence. Fonder ce comportement sur la place réellement disponible après ouverture du sommaire.
- Proposer **Resserré**, **Standard** (valeur par défaut) et **Aéré** pour l’**Interligne**. Le propriétaire confirme que les réglages de la 0.6.6 lui conviennent et demande l’ajout de l’option Resserré.

**Acceptation** Un changement de présentation conserve le passage visible et n’ajoute pas de progression du seul fait du changement de mise en page. Les préférences s’appliquent aux ouvrages de l’appareil et restent disponibles après relance hors ligne. Vérifier la lisibilité du latin et du chinois, des notes et des tableaux, et la disposition des images sur fenêtre large et étroite, sommaire ouvert et fermé. Retrouver la largeur choisie quand la zone de lecture s’élargit de nouveau.

**Réalisation** La colonne est limitée à 34, 43 ou 55 rem. Le choix reste enregistré quand le sommaire ou la fenêtre réduit la place. L’interligne vaut 1,45 en mode Resserré, 1,68 en Standard et 1,95 en Aéré. Les trois préférences restent locales dans IndexedDB et la taille déjà enregistrée est conservée. L’ancre tient compte de la partie visible d’un paragraphe sous le bandeau. Le suivi de lecture repart d’un nouvel échantillon après le changement.

**Contrôles 0.6.6** Les scénarios du contrôleur et du stockage ont échoué avant implémentation. La QA a reproduit l’absence des réglages dans Chrome en 0.6.5 puis validé le parcours sur le candidat. La revue indépendante a relevé un défaut d’ancrage pour un paragraphe déjà partiellement masqué. Le correctif et sa régression passent en contre-revue. Typage, ESLint, Prettier et 702 tests Vitest sur 49 suites réussis. Couverture de 95,86 % des lignes et 88,58 % des branches. Zéro clone en TypeScript, CSS et HTML avec le repli jscpd 4.3.0, l’exécutable de la version 5.4.3 n’ayant pas démarré sous Windows. Les 49 scénarios Chrome passent en 108,8 s sur le build de production, notamment le changement sur un même passage, la disparition puis le retour du choix de largeur et la relance hors ligne.

**Checkpoint groupé 0.6.6** Le ZIP local `work/release-0.6.6/blacture-0.6.6.zip` contient 13 fichiers vérifiés par empreinte. Gitleaks ne signale rien sur le build. Après publication, essayer les trois réglages dans un même ouvrage sous Windows, ouvrir le sommaire puis rétrécir et élargir la fenêtre. Sur Android réel, changer la police et l’interligne, rouvrir le lecteur hors ligne et juger le confort. La vérification visuelle des polices sur téléphone réel reste au checkpoint.

**Retouche 0.6.7** Le scénario Chrome échoue sur la 0.6.6 lorsque le choix Resserré manque et passe sur la 0.6.7. Il vérifie la réduction de l’interligne, le maintien du passage et le réglage restauré après relance hors ligne. Typage, ESLint et Prettier ciblés ainsi que 65 tests Vitest réussis. Le ZIP local `work/release-0.6.7/blacture-0.6.7.zip` contient 13 fichiers vérifiés par empreinte. Gitleaks ne signale rien sur le build.

**Clôture du 3 décembre 2026.** Le propriétaire valide B23 après l’ajout de l’interligne resserré.

## B24 — Affiner le suivi de la rubrique active (F04, F05)

**Statut** Rejeté le 3 décembre 2026. Le propriétaire juge satisfaisant le suivi actuel de la rubrique active en lecture.

**Périmètre étudié** Ajuster le seuil de bascule quand deux rubriques partagent la zone de lecture.

## B25 — Signets enrichis, surlignages et passages à traiter (F13)

**Statut** Terminé le 9 décembre 2026. Effort L, complexité élevée et risque moyen pour l’ancrage des sélections et la compatibilité des données synchronisées. Le propriétaire a validé le périmètre et la fusion de B34.

**Décisions validées** Un signet pointe vers une position et peut aussi contenir une sélection exacte, un surlignage, un état **À traiter** et un pense-bête. Deux actions contextuelles permettent de surligner ou de mettre la sélection à traiter, sans ouvrir de clavier. Les deux propriétés sont indépendantes et peuvent coexister sur la même entrée. L’action **Marquer comme traité** retire l’état À traiter. La note se saisit sur demande.

**Panneau** Les filtres **Tous**, **Signets**, **Surlignés** et **À traiter** précèdent le signet épinglé **Continuer ma lecture**. Les autres entrées suivent l’ordre du livre dans une liste défilante. À l’ouverture, centrer l’entrée du passage exact si elle existe, ou placer **Ajouter un signet ici** à la bonne position sous Tous et Signets. Le rafraîchissement préserve le défilement dans le panneau ouvert. Les réglages de texte restent accessibles via **Aa**.

**Acceptation** Créer des signets ordinaires et enrichis sur Windows et Android, retrouver la sélection exacte, combiner les états sans doublon et effacer le repère à traiter sans enlever le surlignage ni la note. Tester la lecture, les filtres, l’édition de note et la suppression hors ligne, l’échange Drive, la sauvegarde et le changement d’édition. Conserver les anciens signets et vérifier la sélection native et l’accès tactile sur Android réel lors du checkpoint.

**Mise en œuvre** Les deux commandes s’affichent près du texte sélectionné, sans déplacer la lecture. Les propriétés indépendantes fusionnent entre appareils et une suppression l’emporte sur les éditions concurrentes du même signet. Un nouvel ajout volontaire repart d’un signet neuf. Le stockage borne une citation à 2 000 caractères et cinq fragments, et le pense-bête à 500 caractères. Après un remplacement, l’ancrage se rétablit pour une sélection dans un bloc stable vérifié. Les autres sélections restent consultables dans la liste avec leur citation et leur note.

**Checkpoint 0.7.9** Le lot Chrome comprend 64 tests et sous-tests. Quatre parcours ciblés du ZIP valident aussi le saut à la phrase exacte, son état courant dans le panneau, l’édition de note et la reprise hors ligne, en vue bureau et en tactile à 320 px. La revue indépendante confirme les corrections de concurrence, de tri dans les blocs éditoriaux et de navigation dans les passages repliés. Le ZIP `work/release-0.7.9-verified/blacture-0.7.9.zip` contient 13 fichiers vérifiés par empreinte. Les tests Drive utilisent un service simulé. Le geste de sélection natif sur Android et l’échange réel Android ↔ Windows restent à valider au checkpoint groupé.

**Contrôles du 9 décembre 2026** Build Vite, typage, ESLint, Prettier et 790 tests Vitest réussis. Couverture globale de 95,02 % des lignes et de 86,90 % des branches. Le registre de signets atteint 96,42 % des lignes. Gitleaks réussit sur les changements et le ZIP. Le binaire natif jscpd ne démarre pas sur ce poste. Le repli Node.js 4.3.0 mesure zéro clone sur l’ensemble TypeScript, CSS et HTML au seuil du dépôt.

**Retour sur la 0.7.9** Le propriétaire indique que les signets semblent fonctionner sur Windows et Android. Les ajustements demandés rapprochent les actions de la sélection, enregistrent le pense-bête automatiquement, donnent une apparence distincte aux passages à traiter et signalent les signets ponctuels dans la marge. Un clic sur chacun de ces repères ouvre son entrée dans le panneau. Les commandes de ligne raccourcies doivent tenir sur une ligne à 320 px.

**Candidat 0.7.10** Les commandes de sélection suivent le texte visible et disparaissent quand il sort de l’écran. Les actions **Modifier**, **Traité** et **Désurligner** tiennent sur une ligne en vue tactile à 320 px. Une note s’enregistre après 450 ms de pause ou à la sortie du champ. En cas d’échec, le brouillon reste propre à l’ouvrage et au signet et bloque le rechargement tant que le signet existe. La vérification finale vise le placement à côté du menu natif de sélection sur Android. Le ZIP `work/release-0.7.10-verified/blacture-0.7.10.zip` contient 13 fichiers vérifiés par empreinte et passe Gitleaks.

**Contrôles 0.7.10** Typage, lint, formatage, build et 804 tests Vitest réussis. Couverture de 95,00 % des lignes et de 86,65 % des branches. Zéro clone avec le repli jscpd 4.3.0. Les 68 tests et sous-tests du lot Chrome réussissent, ainsi que les huit parcours de signets rejoués sur le ZIP. Les scénarios réels Windows et Android signalés comme satisfaisants concernent la 0.7.9. Le placement avec le menu natif Android reste à observer sur la 0.7.10.

**Dernier ajustement 0.7.11** Le propriétaire indique que les parcours de la 0.7.10 lui paraissent satisfaisants et demande plus de place dans le panneau Signets sous Windows. En fenêtre large, il atteint 36 rem et sa liste utilise la hauteur disponible sous le bandeau, avec les filtres et la reprise épinglés. En fenêtre étroite, le panneau reste compact. La régression échoue sur la 0.7.10 avec une largeur de 384 px, puis passe sur le ZIP 0.7.11 à 1 280 × 800, après réduction à 1 000 × 480 et en vue tactile à 320 px. Le ZIP `work/release-0.7.11/blacture-0.7.11.zip` contient 13 fichiers vérifiés par empreinte et passe Gitleaks.

**Disposition 0.7.12** Après validation de la maquette Notes visibles, chaque entrée regroupe le passage, la note sur fond clair et les actions. Les textes partagent le même retrait à gauche, un espace sépare la note des boutons à contour fin et la corbeille rejoint la ligne d’actions. Les vérifications de disposition échouent sur la 0.7.11 et passent sur la 0.7.12. Les neuf parcours Chrome ciblés passent sur le ZIP en vue bureau et en tactile à 320 px, ainsi que 25 tests Vitest ciblés. Le ZIP `work/release-0.7.12/blacture-0.7.12.zip` contient 13 fichiers vérifiés par empreinte et passe Gitleaks.

**Séparateur 0.7.13** Le propriétaire demande une limite visuelle entre les entrées. Un filet de 1 px, aligné sur le texte, se place dans l’espace entre les signets. Le scénario Chrome de la liste longue reproduit son absence sur la 0.7.12 et vérifie huit filets pour neuf signets sur la 0.7.13. Le ZIP `work/release-0.7.13/blacture-0.7.13.zip` contient 13 fichiers vérifiés par empreinte et passe Gitleaks.

**Titre de reprise 0.7.15** Sur la capture Android, un titre long dépasse du bouton **Continuer ma lecture** et recouvre le premier signet. Le bouton conserve désormais la hauteur du texte replié et la liste défile dans l’espace restant. Le test Chrome à 320 px reproduit un débordement de 69 px sur la 0.7.14, puis vérifie que le titre tient dans le bouton et que la liste défile sur la 0.7.15. Les neuf parcours Chrome ciblés passent. Le ZIP `work/release-0.7.15/blacture-0.7.15.zip` contient 13 fichiers vérifiés par empreinte, passe Gitleaks et embarque le même worker d’import que la 0.7.14 (B45).

**Clôture du 9 décembre 2026** Le propriétaire confirme que le dernier ajustement de la 0.7.15 lui convient et demande la clôture de B25. Build, typage, ESLint, Prettier et 805 tests Vitest réussis avant le commit. Couverture de 95,01 % des lignes et de 86,65 % des branches. Zéro clone avec le repli jscpd 4.3.0. La vérification Drive automatisée utilise le service simulé.

**Sujets associés** B42 reste ouvert pour les difficultés de rédaction mobile qui subsisteraient à l’usage. B35 reste une piste distincte pour copier localement un passage avec son contexte.

## B26 — Téléchargement sélectif par partie (F10)

**Statut** Rejeté le 3 décembre 2026. Le propriétaire a téléchargé l’ouvrage complet du corpus, d’environ 8 000 pages, sans rencontrer de problème. La bibliothèque conserve le téléchargement par ouvrage complet.

## B28 — Résolution manuelle des passages ambigus (F03)

**Statut** Rejeté le 3 décembre 2026. Après remplacement d’édition, la migration automatique applique les correspondances fiables et l’ancien suivi reste dans la sauvegarde. La résolution manuelle des correspondances ambiguës est écartée.

## B29 — Ranger les fichiers Blacture dans Google Drive (F11)

**Statut** Terminé le 6 décembre 2026. Le propriétaire constate le 4 décembre 2026 que les fichiers Blacture encombrent la racine de Mon Drive et lance le rangement avec B30. Effort M à L, complexité moyenne et risque élevé lié au déplacement des fichiers existants.

**Constat** Les créations omettent l’identifiant du dossier parent. Drive place donc ces fichiers à la racine. Blacture recherche ses objets par marqueur et les lit par identifiant, indépendamment du dossier. [Dossiers dans l’API Drive](https://developers.google.com/workspace/drive/api/guides/folder)

**Volume signalé le 4 décembre 2026** Le propriétaire compte environ 2 250 fichiers en cumulant les préfixes `blacture-resource` et `blacture-progress`, dont 210 `blacture-progress` pour toute sa bibliothèque. Ce dernier préfixe couvre la progression, les signets et les changements de catalogue. Le nombre de lots du plus gros ouvrage reste inconnu.

**Acceptation** Créer et réutiliser un dossier **Blacture** par compte et un sous-dossier **Progression** pour les lots de suivi, les signets et les opérations de catalogue. Ranger le contenu et les images dans **Blacture**. L’action confirmée organise les fichiers Blacture existants en conservant leurs identifiants. Vérifier la réutilisation du dossier par deux appareils, la reprise après interruption et l’isolation des autres fichiers avec Drive simulé. Les appareils qui n’ont pas encore été mis à jour continuent de retrouver les objets déplacés. Le propriétaire effectue la validation sur son compte.

**Réalisation** Dans **Paramètres → Google Drive**, **Ranger les fichiers existants** déplace les objets Blacture encore à la racine par groupes de quatre maximum. Le rangement peut être relancé après une interruption. La sélection des dossiers vérifie leurs marqueurs, leur propriétaire et l’absence de partage au début de l’opération. La première création simultanée sur deux appareils peut laisser un dossier en double. Les prochains transferts convergent vers le même dossier quand les deux créations sont visibles sur Drive. Les objets des deux dossiers restent lisibles. Un transfert démarré par une ancienne version peut encore se terminer à la racine.

**Contrôles** Les tests unitaires reproduisent les défauts de placement, de reprise et de confirmation avant implémentation. Dans Chrome avec Drive simulé, annuler laisse les objets à la racine. Confirmer les déplace dans les bons dossiers sans changer leurs identifiants. Le second profil retrouve les ouvrages et réutilise le dossier. Un fichier tiers de préfixe similaire reste à sa place. La revue indépendante vérifie le scope, l’isolation des dossiers et la confirmation. Le contrôle du partage du dossier a lieu au démarrage du rangement.

**Retour du propriétaire le 4 décembre 2026** La racine de son Drive est de nouveau propre. Dans le candidat 0.7.1, le bouton apparaît uniquement quand un fichier Blacture reste à ranger. La vérification se fait à la connexion et à l’ouverture des paramètres, avec un résultat par page et un arrêt au premier fichier trouvé. Le bouton disparaît dès la fin du rangement. Typage, lint et formatage ciblés passent. Les 79 tests Vitest ciblés et les six scénarios Chrome avec Drive simulé passent. La revue indépendante de la retouche ne relève aucun défaut bloquant.

**Clôture du 6 décembre 2026** Le propriétaire confirme la validation au checkpoint groupé après avoir constaté le rangement sur son Drive. La simulation couvre l’affichage conditionnel de la commande et la reprise du rangement.

## B30 — Accélérer la synchronisation de la progression (F11, F12)

**Statut** Terminé le 6 décembre 2026. Le propriétaire lance B30 le 4 décembre 2026 avec B29. Effort M à L, complexité et risque élevés pour la compatibilité des reprises et l’intégrité du suivi.

**Constat** Un chapitre lu sur Android a mis plusieurs minutes à apparaître sous Windows. Le bandeau de synchronisation réapparaît pendant la lecture. Le listing récupère actuellement les métadonnées par pages de 100 au maximum. Une sonde locale avec Drive simulé a observé 21 téléchargements de lots séquentiels après l’arrivée d’un seul nouveau lot sur 20 déjà connus. La même relecture se produit après relance. Aucun paquet d’ouvrage n’a été téléchargé dans cette sonde.

**Acceptation** Pour une édition déjà installée, limiter le listing courant aux fichiers utiles à la synchronisation de lecture et à la découverte d’éditions. Charger les métadonnées d’images quand un transfert de contenu en a besoin. Appliquer et mémoriser les lots vérifiés de manière à ne récupérer que les nouveaux, même après relance. Une lecture existante reste protégée si la fusion échoue, si l’édition change ou si l’appareil revient d’une ancienne version. Mesurer les requêtes sur des données synthétiques proches de 2 000 ressources et 210 fichiers de suivi. Préserver la convergence des corrections et des lectures hors ligne.

**Réalisation** Filtrer les fichiers par type côté Drive pour couvrir aussi les lots créés à la racine par les anciennes versions. L’inventaire d’images est partagé entre les opérations de contenu d’un même cycle. Les empreintes des lots vérifiés sont mémorisées dans le magasin Drive existant avec le compte, l’édition, le journal et l’index. Une progression reçue rafraîchit le lecteur dès sa fusion locale. Le premier échange suivant la mise à jour peut encore lire les lots anciens pour établir ces reçus.

**Contrôles** Drive simulé, 2 000 ressources et 210 lots de lecture d’une édition déjà récupérée. Avant correction, la relance provoque 210 téléchargements de suivi. Après correction, le listing courant renvoie 100, 100 puis 11 entrées sans images et télécharge zéro lot ancien. Un 211ᵉ lot corrompu échoue sans être mémorisé. Le prochain échange le récupère seul et applique sa lecture. Les tests vérifient l’annulation atomique, l’isolation des comptes et la reprise après retrait. Le test Chrome reçoit un nouveau lot laissé à la racine par un client ancien.

**Candidat commun 0.7** Typage, ESLint, Prettier, 718 tests Vitest sur 49 suites et 52 scénarios Chrome réussis. Couverture de 95,78 % des lignes et 88,43 % des branches. Zéro clone avec le repli jscpd 4.3.0. Le ZIP `work/release-0.7.0/blacture-0.7.0.zip` contient 13 fichiers vérifiés par empreinte. Gitleaks ne signale rien sur le build. Le propriétaire a confirmé le rangement.

**Retour sur le bandeau** Le propriétaire voit « Synchronisation en cours » apparaître par intermittence avec les deux lecteurs ouverts et sans défilement. Quand l’application est visible, elle vérifie Drive toutes les minutes et affiche ce bandeau pendant le contrôle, y compris si aucun changement n’est détecté. La cadence et la durée observées sur les appareils réels n’ont pas été mesurées.

**Retouche 0.7.3** Le propriétaire signale que le libellé de synchronisation déplace le texte à chaque vérification, particulièrement sur Android. Une icône occupe désormais le même emplacement dans le bandeau que Drive soit actif ou au repos. La flèche de téléchargement distingue la récupération d’un ouvrage. Le libellé reste visible dans les paramètres et accessible aux lecteurs d’écran. Le test Chrome avec Drive simulé reproduit un déplacement sur la 0.7.2 à 320 et 1 120 px. Il vérifie sur la 0.7.3 que le bandeau, ses commandes et le passage courant gardent leur position avant, pendant et après l’échange.

**Contrôles 0.7.3** Les suites Chrome Drive et lecteur passent avec 21 tests et sous-tests. Le build Vite, le typage, le lint et le formatage ciblés passent. Le contrôle CSS avec le repli jscpd 4.3.0 relève zéro clone. Le ZIP local `work/release-0.7.3/blacture-0.7.3.zip` contient 13 fichiers vérifiés par empreinte. Gitleaks ne signale rien sur le build.

**Vérification avant l’envoi sur `main`** La couverture complète réussit avec 719 tests sur 49 suites, 95,76 % des lignes et 88,34 % des branches. Le double du contrôleur vérifie désormais la demande de détection des fichiers à ranger à l’ouverture des paramètres. Le scénario Chrome de consultation entre deux profils attend la fin de la synchronisation sur le profil émetteur avant de passer au destinataire. Ces ajustements de test laissent le build 0.7.3 identique.

**Clôture du 6 décembre 2026** Le propriétaire confirme que l’application lui donne satisfaction à l’usage et valide le ticket au checkpoint groupé. Les réductions de requêtes sont chiffrées sur Drive simulé. Le retour sur les appareils réels est qualitatif.

## B31 — Hiérarchie des titres dans le lecteur (F04)

**Statut** Terminé le 6 décembre 2026. Le 5 décembre 2026, le propriétaire signale des titres de section trop petits sur Windows et Android. Effort XS, complexité et risque faibles.

**Constat et correctif** Dans Chrome, avec un corps de 20 px, les styles par défaut affichent les titres de niveaux 5 et 6 à 16,6 et 13,4 px. Une échelle commune de 110 à 180 % de la taille du corps rend les six niveaux plus grands que le texte et suit le curseur **Aa**. L’espacement vertical des titres est harmonisé. Le changement s’applique aux ouvrages déjà importés.

**Contrôles du 5 décembre 2026** Les deux régressions Chrome échouent sur la 0.7.1 et passent sur la 0.7.2 en vue large et tactile simulée. Elles vérifient l’ordre des tailles au réglage standard et aux deux extrêmes. Les 23 scénarios Chrome du lecteur, du défilement et du suivi passent, ainsi que le build Vite, le typage, le lint et le formatage ciblés. Aucun clone CSS avec le repli jscpd 4.3.0 et aucun signalement Gitleaks sur le build. Le ZIP local `work/release-0.7.2/blacture-0.7.2.zip` contient 13 fichiers vérifiés par empreinte.

**Clôture du 6 décembre 2026** Le propriétaire valide le rendu des titres dans son retour sur l’application au checkpoint groupé.

## B32 — Estimation du temps de lecture (F05, EV-01)

**Statut** Terminé le 6 décembre 2026. Le propriétaire lance le développement le même jour après validation du cadrage. Effort S, complexité et risque faibles.

**Besoin** Connaître l’ordre de grandeur de la durée d’une rubrique avant de l’ouvrir, pour choisir une lecture adaptée au temps disponible.

**Affichage retenu pour le premier essai** Afficher uniquement le temps restant, directement dans le sommaire sur Windows et Android, sous forme d’un suffixe compact. Le signe `~` suffit à indiquer l’approximation. Exemple pour un chapitre de 10 minutes lu à moitié, `Chapitre 2 (50 % · ~5 min)`. Avant le début de la lecture, le reste correspond au total. Pour une durée strictement comprise entre zéro et une minute, afficher `<1min`. Une rubrique terminée garde son rond plein et une rubrique sans contenu estimable garde sa ligne habituelle. Évaluer à l’usage si une durée totale distincte apporte une information utile.

**Réalisation et calibration** Le calcul s’appuie sur les poids de progression existants et soustrait les acquis avant arrondi. Le contenu propre considéré comme terminé au seuil de progression contribue zéro à la durée restante du parent. L’index compte les caractères normalisés du texte retenu, dont celui des tableaux, avec un poids forfaitaire pour une illustration seule. Il écarte notamment les titres, le sommaire et les notes balisées comme telles. Les détails repliés comptent si leur contenu appartient à l’index. Le candidat 0.7.4 appliquait un repère unique de 1 000 unités par minute. La densité du chinois, les tableaux et la prise de notes peuvent éloigner la durée réelle du repère. Les index existants alimentent le calcul sans nouveau balayage du contenu ni migration des ouvrages.

**Retouche 0.7.5** Après un retour du propriétaire sur une rubrique estimée à `~1 min` et lue en environ deux minutes, le repère passe à 600 unités par minute. Les durées augmentent d’environ deux tiers avant arrondi. Un poids restant auparavant affiché `~1 min` s’affiche maintenant `~2 min`. Le seuil `<1min` reste fondé sur la durée avant arrondi.

**Acceptation** Consulter les durées avant d’ouvrir une rubrique. Vérifier l’agrégation avant arrondi, y compris pour un parent avec du contenu propre, un arbre profond et un sommaire filtré. La durée restante suit les lectures, la correction manuelle et la remise à zéro. Le réglage typographique, le passage hors ligne et la relance préservent l’estimation à progression égale. Vérifier `<1min` pour une durée positive sous la minute, l’absence de durée pour une rubrique terminée, un ouvrage volumineux et une vue étroite. Un index en préparation ou indisponible laisse le livre et le sommaire utilisables. Une vitesse personnalisable et l’adaptation au rythme observé restent à arbitrer selon l’usage.

**Contrôles 0.7.4** Neuf régressions Vitest échouent avant implémentation. Typage, ESLint, Prettier et 726 tests sur 49 suites passent après correction. Couverture de 95,77 % des lignes et 88,39 % des branches. Zéro clone avec le repli jscpd 4.3.0. Les 58 tests et sous-tests Chrome ont chacun réussi sur le candidat, dont quatre après ajustement des assertions qui lisaient le titre avec le nouveau suffixe. La QA indépendante constate l’échec sur 0.7.3 et valide l’estimation, le filtre, la relance hors ligne et la remise à zéro à 320 px en tactile simulé sur 0.7.4. La revue indépendante ne trouve aucun défaut majeur. Sur un index synthétique de 4 242 rubriques et 16 800 blocs, la médiane de 40 synthèses passe de 5,51 à 5,66 ms sur le poste de développement. Cette mesure couvre le calcul en mémoire.

**Contrôles 0.7.5** Sept assertions de calibration échouent avec l’ancien repère. Typage, lint et formatage ciblés passent avec 37 tests Vitest réussis. Les neuf scénarios Chrome de progression et de temps restant passent à la relance après un échec intermittent du contrôle de style de **Feuilleter** au premier passage.

**Vérification de clôture** Typage, lint, formatage et couverture réussis sur la 0.7.5, avec 728 tests Vitest sur 49 suites, 95,77 % des lignes et 88,39 % des branches. Les 82 fichiers d’entrée du build correspondent octet pour octet au candidat testé.

**Clôture du 6 décembre 2026** Le propriétaire valide l’estimation après l’ajustement du rythme de référence en 0.7.5. Les ZIP 0.7.4 et 0.7.5 contiennent chacun 13 fichiers vérifiés par empreinte et passent Gitleaks. Le ZIP validé est `work/release-0.7.5/blacture-0.7.5.zip`.

## B33 — Onglets de lecture entre ouvrages (EV-02)

**Statut** Terminé. Effort L, complexité élevée, risque moyen.

**Besoin principal confirmé** Garder plusieurs ouvrages ouverts et basculer rapidement entre eux. Par exemple, relever un hexagramme cité dans le Dao De Jing, ouvrir le Yi Jing au bon passage, puis faire des allers-retours entre les deux. Chaque ouvrage conserve exactement sa position. Essayer de vrais onglets sur Windows et Android, avec une seule lecture visible à la fois. L’affichage côte à côte est reporté.

**Périmètre initial** Un onglet par ouvrage. B44 étudie séparément les allers-retours entre passages d’un même ouvrage et le besoin éventuel de vues parallèles.

**Parcours retenu** L’onglet **Bibliothèque** reste à gauche, avec une icône en vue étroite. Choisir un ouvrage ouvre son onglet ou réactive celui déjà ouvert à sa position mémorisée. Les onglets de lecture défilent horizontalement. Ils se trouvent au-dessus d’une rangée de commandes contextuelles de même hauteur en lecture et en bibliothèque. Fermer l’onglet actif revient au dernier onglet utilisé ou à la bibliothèque.

**Partage entre appareils retenu** Retrouver les ouvrages ouverts et leurs positions sur les appareils associés au même compte Drive. La session locale reste utilisable hors ligne. Le choix de l’onglet actif est propre à l’appareil. La fermeture distante laisse la page active visible. Une sélection explicite de l’onglet ou un défilement volontaire intervenu après la fermeture annule celle-ci et restaure l’onglet sur les autres appareils. Sans geste ultérieur, la fermeture prend effet à la prochaine bascule. Les appareils comparent l’heure des gestes, indépendamment de l’ordre des échanges. Une position distante ne déplace pas le texte en cours de lecture.

**Choix de réalisation** Au démarrage, la bibliothèque s’ouvre et les onglets d’ouvrages disponibles sont restaurés. Une ancre de contenu retient le décalage vertical et adapte sa proportion si le bloc change de hauteur. L’onglet garde sa recherche, ses retours de renvois et son mode **Feuilleter** pendant la session locale. Une consultation enregistrée suit les règles du lecteur. En cas d’édition remplacée, la reprise habituelle de l’édition courante s’applique. Les ouvertures d’ouvrages différents se fusionnent. Une restauration de position et le retour au premier plan conservent l’heure du dernier geste. La fermeture prime en cas d’égalité.

**Acceptation** Ouvrir deux ouvrages depuis la bibliothèque et retrouver les deux positions après plusieurs bascules. Choisir à nouveau un ouvrage déjà ouvert conserve un seul onglet. Un second appareil retrouve les ouvrages et peut reprendre leurs passages après synchronisation. Après une fermeture distante, faire défiler le texte ou sélectionner son onglet rétablit le partage même si la fermeture arrive plus tard. Une fermeture suivie d’une bascule sans geste de reprise retire l’onglet. Les acquis de lecture, les signets et le sens des deux reprises sont préservés. Les onglets restent utilisables hors ligne avec les ouvrages locaux, en fenêtre large et sur téléphone. Le lecteur charge les passages nécessaires au fur et à mesure.

**Contrôles du 7 décembre 2026** 749 tests unitaires et d’intégration réussis, avec 95,53 % de lignes et 87,82 % de branches couvertes. Les 60 essais Chrome réussissent sur le build du checkpoint, y compris les onglets tactiles, deux profils Drive simulés et les régressions du lecteur. Typage, lint, formatage, duplication et contrôle des secrets réussis. L’audit npm relève un avis faible sur la dépendance de développement `minimatch`. Les revues indépendantes du lecteur et de la synchronisation ont couvert le rechargement, la sauvegarde et le rejet des lots invalides. Le paquet statique compte 13 fichiers vérifiés et pèse 352 817 octets compressé.

**Contrôles 0.7.7 du 8 décembre 2026** 756 tests unitaires et d’intégration réussis, 95,45 % de lignes et 87,62 % de branches couvertes. Les 60 essais Chrome passent sur le même build après reprise ciblée des assertions de position de l’icône Drive et du survol tactile de **Feuilleter**. La reprise après une fermeture tardive a été vérifiée entre deux profils Drive simulés, avec une molette réelle sur le contenu synthétique. Le test tactile à 320 px vérifie la bibliothèque fixe, la reprise des passages et la hauteur du bandeau. Typage, lint, formatage, duplication et contrôle des secrets réussis. Le ZIP local `work/release-0.7.7-checkpoint/blacture-0.7.7.zip` contient 13 fichiers vérifiés et pèse 353 494 octets.

**Checkpoint manuel** Le 8 décembre 2026, le propriétaire confirme sur la 0.7.6 la réception des deux ouvrages et de leurs positions sur Android. Le délai a été perceptible et la fermeture après bascule a paru surprenante. La reprise volontaire après fermeture distante est couverte par le scénario Chrome entre deux profils synchronisés. L’usage prolongé permettra d’observer la croissance des lots d’onglets dans le dossier **Progression**.

**Retour 0.7.7** Le propriétaire relève 16 px au-dessus des onglets en bibliothèque sur Windows et indique que le reste semble correct. La 0.7.8 aligne le haut de la barre d’onglets dans les deux vues.

**Contrôles 0.7.8** La régression Chrome Windows reproduit les positions à 16, 0 puis 16 px sur la 0.7.7. Elle vérifie une position à 0 px dans les trois états après correction. Les huit contrôles Chrome ciblés passent, dont le tactile, la reprise de position et le bandeau pendant une synchronisation simulée. Typage, lint et formatage ciblés passent. Le ZIP local `work/release-0.7.8/blacture-0.7.8.zip` contient 13 fichiers vérifiés et le contrôle Gitleaks réussit.

**Clôture du 8 décembre 2026.** Le propriétaire confirme le déploiement de la 0.7.8 et valide l’alignement du bandeau sur Windows. Il approuve la clôture du ticket.

## Évolutions candidates à cadrer

**Cadrage du 6 décembre 2026.** Les candidats répondent à la lecture approfondie et aux consultations non linéaires. Sur ordinateur, la lecture et la synthèse structurée dans Google Docs satisfont l’usage actuel, avec la traduction et GPT selon le besoin. Sur téléphone, le clavier et l’alternance entre applications peuvent interrompre la lecture ou masquer le texte source. Les cas décrits servent à comparer les possibilités du lecteur générique. Les tailles sont indicatives. Les choix, le périmètre et l’ordre de réalisation restent à valider après cadrage. Les essais sans code peuvent suffire à couvrir un besoin.

### B34 — Repères de passages à traiter (EV-04)

**Statut** Fusionné dans B25 le 9 décembre 2026. L’état À traiter, le pense-bête facultatif et la reprise sur ordinateur relèvent des critères d’acceptation de B25.

### B35 — Copie d’un passage avec son contexte (EV-05)

**Statut** À faire, candidat non planifié. Effort indicatif XS à S.

**Besoin et périmètre envisagé** Réduire les manipulations lorsque le lecteur veut poser une question à GPT ou mettre un passage en perspective. Copier localement la sélection avec le titre de l’ouvrage et le chemin de section, et ajouter l’auteur uniquement s’il est disponible de façon fiable. Le modèle d’import actuel expose un titre et des sections, sans champs structurés d’auteur ni de page. Un court contexte supplémentaire est à évaluer, sur choix explicite. Le lecteur compose sa question et colle lui-même le texte. Les interfaces de partage et l’ouverture de ChatGPT restent des variantes de cadrage.

**À arbitrer** Vérifier que le gain justifie l’ajout. Comparer le geste sur Android au menu natif de sélection. Préciser la fidélité pour les sélections entre blocs, les notes, tableaux et caractères chinois. Prévoir une réponse claire si le presse-papiers est indisponible. Le contenu à copier reste sous le contrôle du lecteur, avec le passage sélectionné comme limite par défaut.

**Acceptation proposée** Copie fidèle du contexte effectivement disponible sur Windows et Android, préparation locale utilisable hors ligne selon les capacités du navigateur, progression et position préservées. Tout partage externe relève d’une action explicite du lecteur. Une API, une clé ou un modèle intégré sont hors du premier périmètre.

### B43 — Classement des ouvrages en dossiers et sous-dossiers (F01)

**Statut** Terminé. Effort L, complexité élevée et risque élevé pour la convergence entre appareils et la récupération des ouvrages.

**Besoin** Organiser les ouvrages de la bibliothèque Blacture dans des dossiers et sous-dossiers pour les retrouver plus facilement à mesure que le catalogue grandit.

**Décisions validées le 9 décembre 2026** La racine accueille les ouvrages par défaut et chaque ouvrage peut être rangé dans un seul dossier. Le classement est commun aux appareils synchronisés. Créer, ouvrir, renommer et déplacer des dossiers, ainsi que déplacer les ouvrages, fonctionne hors ligne. L’import ajoute à la racine et un remplacement conserve le classement. **Dernière consultation** reste accessible à l’accueil.

**Suppression d’un dossier** Proposer **Supprimer le dossier et ses ouvrages** récursivement, **Transférer les ouvrages à la racine** en supprimant l’arborescence, ou **Annuler**. Présenter le nombre d’ouvrages concernés. Entre un déplacement et une suppression concurrents, la dernière action l’emporte, indépendamment de l’ordre de reconnexion. Un déplacement ultérieur conserve le livre à destination avec sa progression et ses signets. Il recrée le dossier de destination et les parents nécessaires s’ils ont été supprimés.

**Acceptation** Tester le conflit entre déplacement et suppression dans les deux ordres de reconnexion, avec conservation du contenu, de la progression et des signets si le déplacement gagne, et disparition si la suppression est plus récente. Vérifier la réapparition des dossiers nécessaires, le transfert récursif vers la racine et la navigation en fenêtre étroite.

**Réalisation** Le fil d’Ariane et les menus de la bibliothèque gèrent le classement hors ligne. Les opérations circulent dans des lots dédiés avec les autres métadonnées Blacture. La suppression récursive retire les ouvrages de la bibliothèque et conserve les données nécessaires pour honorer un déplacement ultérieur enregistré hors ligne.

**Contrôles du 9 décembre 2026** 825 tests Vitest réussis, avec 92,81 % des lignes et 85,42 % des branches couvertes. Six scénarios sur deux bases IndexedDB avec Drive simulé vérifient les deux ordres de reconnexion pour un déplacement plus récent, une suppression plus récente et la restauration d’un dossier de destination. Les vérifications couvrent aussi la progression, les signets, le contenu, la reprise d’envoi et l’isolement d’un lot invalide. Les 71 tests et sous-tests Chrome réussissent, dont les parcours de classement hors ligne à 320 et 1 120 px. Les assertions d’ordre des onglets et de séparateurs de signets ont été stabilisées pour vérifier respectivement le rang réellement obtenu à l’ouverture et le DOM courant. Typage, lint, formatage, duplication et contrôle local des secrets réussis.

**Validation du 12 décembre 2026** Le propriétaire confirme à l’usage le classement du candidat 0.7.16. Le retour ne précise pas les appareils utilisés. La synchronisation du classement dans les deux sens est vérifiée avec Drive simulé.

**Corrections de clôture en 0.7.17** La confirmation de suppression inclut les ouvrages synchronisés dont le contenu reste à télécharger. Un ouvrage supprimé localement revient à la racine lors d’un nouvel import. Le déplacement d’un dossier respecte la profondeur maximale de ses descendants. La taille des opérations et des lots respecte la limite du transport Drive. Les régressions ciblées et la revue indépendante confirment les corrections. Le build de production et les deux parcours Chrome hors ligne, à 320 et 1 120 px, passent sur la révision finale.

### B44 — Historique de navigation dans un ouvrage (F05, EV-02 et EV-03)

**Statut** À faire, non planifié. Périmètre et estimation à préciser lors du cadrage.

**Besoin** Suivre des liens entre chapitres d’un ouvrage de référence puis revenir précisément aux passages visités. Dans le futur Markdown du Yi Jing, les hexagrammes seront des chapitres du sommaire reliés par des liens éditoriaux. Ce parcours doit rester générique.

**Piste à cadrer** Comparer le retour de renvoi actuel à des flèches d’historique qui parcourent les sauts explicites dans les deux sens. Définir les actions qui entrent dans l’historique, la précision du retour et le lien avec **Feuilleter** et les reprises. Évaluer si garder plusieurs vues d’un même ouvrage apporte un gain supplémentaire, et quelle vue pilote alors sa dernière consultation. Ce cadrage peut précéder la disponibilité du Yi Jing avec un ouvrage synthétique.

## Évolutions différées à réévaluer

Les fiches ci-dessous conservent le besoin, le seuil de réévaluation et les questions à instruire. L’effort, la complexité et le risque seront estimés après confirmation de l’usage. Les orientations techniques restent à comparer au cadre local-first existant et aux outils qui satisfont déjà le besoin.

### B36 — Recherche textuelle dans la bibliothèque (EV-06)

**Statut** À faire, différé. Réévaluer si la bibliothèque grandit ou si des recherches entre ouvrages se répètent. Aujourd’hui B20 recherche dans le texte d’un ouvrage et B21 filtre le sommaire ouvert.

**Piste** Requête textuelle sur tout ou partie du catalogue, avec ouvrage, rubrique, extrait, accès direct et retour au passage quitté (B33). Éprouver des requêtes d’usage et la réutilisation du balayage local par lots de B20 sur de gros ouvrages. Privilégier un accès hors ligne. Le besoin d’un index, de filtres, d’un classement avancé ou d’une recherche dans les notes reste à établir.

### B37 — Recherche sémantique locale (EV-07)

**Statut** À faire, différé. Réévaluer si la recherche textuelle présente des limites répétées sur un corpus suffisamment riche.

**Piste** Retrouver des passages sourcés lorsque le lecteur se souvient de l’idée mais pas des mots. Comparer la recherche textuelle de B20/B36, sémantique et éventuellement hybride sur des requêtes concrètes. Évaluer la précision multilingue et spécialisée, la stabilité des références, la latence, le stockage et la maintenance d’un index sur les deux appareils. La récupération de passages peut fonctionner indépendamment d’un modèle génératif. Une base vectorielle distante est hors du cadre actuel.

### B38 — Comparaison entre ouvrages (EV-08)

**Statut** À faire, différé. Réévaluer si la sélection de sources pour des comparaisons fréquentes devient fastidieuse et si la bibliothèque couvre la matière recherchée. Les usages actuels de GPT, des corpus spécialisés et de la recherche externe satisfont les comparaisons occasionnelles.

**Piste** Sélection explicite de passages pour examiner convergences et divergences, avec références vérifiables et ouverture des textes. Distinguer les propos des auteurs, leur interprétation et l’apport des sources externes. Évaluer ce que couvrent déjà B33 et B35, voire B41 si celui-ci répond à un besoin propre. L’accès à des sources externes et le mécanisme de synthèse restent à définir si l’intérêt est établi.

### B39 — Rapprochements sémantiques entre ouvrages (EV-09)

**Statut** À faire, différé. Réévaluer si le corpus s’enrichit et si des rapprochements utiles sont régulièrement difficiles à trouver avec la navigation et la recherche simples.

**Piste** À partir d’un passage, retrouver sur demande des passages apparentés, ouvrir leur source et revenir au point de départ. Montrer clairement la provenance d’un renvoi éditorial ou d’un rapprochement calculé. Mesurer pertinence, bruit, coût et interruption éventuelle de la lecture. B33, B36 et B37 peuvent fournir des éléments après validation de leurs besoins respectifs.

### B40 — Explication assistée d’un passage (EV-10)

**Statut** À faire, différé. Réévaluer si les outils actuels et une éventuelle copie contextualisée (B35) laissent une friction fréquente ou empêchent certains usages.

**Piste** Aide ponctuelle sur un passage difficile, avec distinction du texte, de l’explication et des connaissances extérieures. Évaluer la fidélité au passage, les sources et incertitudes, le contexte minimal, la qualité des options locales et la confidentialité et le coût des options distantes. Une intégration ou un service seraient à instruire selon les mécanismes et droits disponibles à ce moment. La reformulation personnelle reste au lecteur.

### B41 — Accès à Blacture via MCP (EV-11)

**Statut** À faire, différé. Réévaluer si un assistant doit consulter régulièrement un corpus Blacture riche ou évolutif et si la copie contextualisée ou les corpus statiques couvrent mal ce besoin.

**Piste** Étudier, en lecture seule, l’accès autorisé au catalogue, à la recherche et aux extraits et métadonnées. Évaluer séparément l’intérêt de la progression et des signets. IndexedDB est local à l’origine du navigateur et Drive est facultatif. Au cadrage, vérifier la faisabilité et comparer accès local et distant, consentement par opération, isolation, confidentialité, fonctionnement hors ligne et coûts. Aucun point d’accès public ou exposant les jetons ne découle de cette piste. Toute évolution d’architecture requiert un arbitrage préalable.

### B42 — Ergonomie de la prise de notes sur mobile (EV-12)

**Statut** À faire, différé. Réévaluer si une expérience en situation de lecture montre une manière utile de consulter et rédiger sur mobile. La saisie au clavier et la perte de vue du texte constituent les difficultés observées. La dictée ne convient pas aux usages dans les transports ou à l’extérieur.

**Retour sur l’écran partagé** Le propriétaire a essayé Blacture et Google Docs sur son téléphone Android avec le clavier ouvert. La zone visible de Blacture se réduit à quelques lignes et la lecture est inconfortable. B25 permet de repérer les passages sans clavier en vue d’une rédaction différée.

**Choix ouvert** Le propriétaire craint que l’étape de transfert d’une note autonome vers Google Docs réduise son intérêt. Évaluer à l’usage si le signet « À traiter » et son pense-bête (B25) suffisent. Une saisie plus élaborée avec extrait visible reste une piste si le besoin persiste.

## Autres pistes sans périmètre défini

- Import de formats supplémentaires au-delà du Markdown, de l’EPUB, du MOBI et du PDF, uniquement si le besoin est confirmé.
- Distribution Google Play, mises à jour automatiques, CI distante ; hors périmètre actuel.

## Suivi des décisions et des preuves

À la fin de chaque item, ajouter un court bilan sous l'item : date, résultat, critères vérifiés, commandes et résultats chiffrés, revues, contrôles non exécutés et raisons, limites et décision suivante. Ne pas dupliquer les spécifications ni stocker de logs volumineux dans Git.

**Maintenance des dépendances après B21.** `cross-spawn`, dépendance transitive de développement chargée par ESLint, passe de 7.0.6 à 7.1.2 pour corriger CVE-2026-137199. Le verrou npm ne change que pour ce paquet. La version installée a été vérifiée. Le lint passe et l’audit npm complet indique zéro vulnérabilité. [Avis de sécurité](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)
