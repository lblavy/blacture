# Les livres de la démo

Dix-huit chapitres de Jules Verne et six illustrations d'époque. Les textes français et les gravures proviennent d’éditions du domaine public disponibles sur [Project Gutenberg](https://www.gutenberg.org/policy/permission.html).

| Texte adapté en Markdown | Chapitres retenus | Édition numérique |
|---|---|---|
| [Vingt mille lieues sous les mers](mer.md) | Première partie, I, VI, VII, X à XII. Deuxième partie, I et II. | [54873](https://www.gutenberg.org/ebooks/54873) |
| [L’Île mystérieuse](ile.md) | Première partie, I et II. Deuxième partie, I. Troisième partie, XV à XVII. | [14287](https://www.gutenberg.org/ebooks/14287) |
| [Le Tour du monde en quatre-vingts jours](tour.md) | I à IV | [46541](https://www.gutenberg.org/ebooks/46541) |

Illustrations de *Vingt mille lieues sous les mers* par Alphonse de Neuville et Édouard Riou ([im003](images/im003.jpg), [im014](images/im014.jpg), [im021](images/im021.jpg), [im023](images/im023.jpg)). Illustrations du *Tour du monde* par Alphonse de Neuville et Léon Benett ([im-001](images/im-001.jpg), [im-009](images/im-009.jpg)).

Le découpage, les titres et les espaces typographiques ont été adaptés à la lecture sur écran. Les illustrations sélectionnées sont placées près des passages concernés. La pagination, les renvois éditoriaux et les pages liminaires ont été retirés. Les notes de lecture et les pourcentages initiaux sont des exemples créés pour Blacture.

Seul `npm run build:demo` incorpore ces ouvrages et leurs images à la distribution. Les captures des deux README proviennent de cette version dans Chrome, avec une fenêtre étroite pour la vue mobile. Les tests automatisés de l’import utilisent leurs propres documents synthétiques.
