# Search Plus

Moteur de recherche avancé pour Obsidian. Il cherche par nom, contenu, tag, dossier, propriété, signet, date de création et de modification, type de fichier et liens. Il lit aussi le contenu des PDF, des documents Word, Excel et PowerPoint, des dessins Excalidraw et des fichiers Sketchnote.

Advanced search engine for Obsidian: search by name, content, tag, folder, property, bookmark, dates, file type and links, including the text inside PDF, Word, Excel and PowerPoint files, Excalidraw drawings and Sketchnote files.

<p align="center"><img src="assets/logo.svg" alt="Logo Search Plus" width="96"></p>

Search Plus est la version allégée de « Needle in a haystack », destinée à la diffusion communautaire. Si « Needle in a haystack » est installé dans le même coffre, Search Plus reprend ses réglages et son dossier de favoris au premier démarrage (lecture unique, sans rien modifier chez Needle). Les deux plugins peuvent rester installés en même temps.

Licence MIT. Statut : version 0.4.3 (bêta), interface complète disponible. L'audit de performance et de sécurité est dans docs/AUDIT.md.

## Installation avec BRAT (français)

BRAT est un plugin qui installe et met à jour les plugins depuis GitHub.

1. Dans Obsidian, installez et activez le plugin « Obsidian42 - BRAT » (Paramètres, Modules communautaires, Parcourir).
2. Dans les réglages de BRAT, cliquez sur « Add beta plugin » et saisissez `Bigorneau15652/search-plus`, puis validez.
3. Activez « Search Plus » dans Paramètres, Modules communautaires.
4. Pour les mises à jour suivantes, utilisez la commande « BRAT : Check for updates to all beta plugins ».

## Utilisation

La recherche s'ouvre avec l'icône de loupe à chapeau de la barre latérale gauche ou avec la commande « Ouvrir la recherche ». La barre de saisie interroge le titre, le contenu et les propriétés de tous les fichiers. Le sélecteur à sa droite règle le niveau de comparaison du texte : « contient » (par défaut), « est » (mot entier, casse et accents ignorés, plusieurs mots formant une expression) et « est = » (mot entier avec la même casse et les mêmes accents).

Sous la barre, la ligne de critères démarre vide. Le bouton « + Nouveau » propose les types de critères (Titre, Tag, Signet, Dossier, Type de fichier, Créée, Modifiée, Propriété, Liens). Un choix ouvre la liste de ses valeurs. Chaque valeur choisie devient une pastille. Un clic sur la pastille la désactive ou la réactive pour comparer les résultats, un clic sur sa couleur passe de ET à OU puis à NON, la croix la supprime. Le bouton à trois points d'une pastille ouvre la fenêtre « Modifier le critère » : combinaison (ET, OU, NON), comparaison (« est = », « est », « contient », « commence par », dates « avant », « après », « entre », nombres), valeur et boutons pour avancer ou reculer la pastille. Une pastille se déplace aussi à la souris par glisser-déposer. L'ordre compte : des pastilles OU voisines forment un groupe entre parenthèses, que les ET relient entre eux. Les pastilles NON s'appliquent à l'ensemble et se placent à la fin. Une phrase de lecture sous la ligne résume la règle, avec les boutons « Effacer les filtres » et « Exporter en fichier .base » (pour le plugin Bases). Le bouton « Trier » propose Pertinence, Titre, Date de modification, Date de création, Taille et Type de fichier, en ordre croissant ou décroissant.

Le triangle à droite de la barre de saisie liste les favoris puis les dix dernières recherches, avec leurs critères. L'étoile enregistre la recherche en favori sous un nom. Les favoris sont rangés dans un seul fichier, `Recherches.md`, dans le dossier choisi dans les réglages du plugin (« Search Plus » par défaut). Le texte que vous ajoutez à la main dans ce fichier est conservé.

Le volet de droite propose deux onglets : « Informations » (dates, propriétés, liens, extrait) et « Aperçu » (note rendue en mode lecture, PDF, image). Pour les autres types de fichiers, un message du type « Aperçu de fichier Excel indisponible » s'affiche.

Sous ce volet, la barre « Graphique des liens » reste toujours visible. Le graphique est replié à chaque nouvelle ouverture de la recherche, puis il reste déplié tant que vous ne le refermez pas. Il montre les fichiers liés (niveau 1, 2 ou 3), même s'ils ne contiennent pas le mot recherché, sous forme de petits points colorés selon le type de fichier : note, PDF, Word, Excel, image, canevas, Sketchnote. Ctrl + molette, les boutons ou le curseur de zoom agrandissent la vue, un glisser la déplace, comme dans le graphique d'Obsidian. Un clic sur un nom de la légende n'affiche que ce type de fichier, Ctrl + clic en ajoute ou en retire un. Un clic sur un point le sélectionne et recentre le graphique sans modifier la liste ni la recherche, un double-clic ouvre le fichier, tandis que les flèches arrière et avant reviennent sur les fichiers visités. Le graphique peut s'ouvrir dans un onglet ou dans une fenêtre flottante que vous pouvez déplacer sur un autre écran. Le bouton d'icône en haut à droite détache la recherche dans une fenêtre indépendante, que vous pouvez déplacer sur un autre écran.

Dans les réglages du plugin, la ligne « Ouvrir la recherche dans » propose trois modes : « Fenêtre flottante au centre d'Obsidian », « Fenêtre séparée » (déplaçable sur un autre écran, mode par défaut sur ordinateur) et « Onglet Obsidian » (panneau principal). En mode onglet, la recherche se comporte comme une note : vous pouvez la déplacer où vous voulez, elle est rouverte automatiquement avec Obsidian si vous l'avez laissée ouverte. L'icône ou la commande ramène sur l'onglet existant plutôt que d'en créer un second. Un fichier ouvert depuis la recherche s'ouvre dans un autre onglet et ne remplace jamais l'onglet de recherche. La case « Ouvrir la recherche au démarrage d'Obsidian » l'ouvre à chaque lancement, même si vous l'aviez fermée. Un curseur « Taille des points du graphique » (de 30 à 200 %, 100 % par défaut) règle la taille des points du graphique des liens.

Un bouton « Rechercher avec Search Plus » est aussi ajouté sur l'écran d'un nouvel onglet vide, sous « Nouvelle note » et « Aller au fichier ». Obsidian ne prévoit pas cette fonction : le bouton est créé en copiant un bouton existant. Si l'affichage ne convient pas à votre thème, désactivez « Bouton de recherche sur les nouveaux onglets » dans les réglages du plugin.

Le panneau compact remplace la recherche de base : lancez la commande « Ouvrir le panneau compact » (ou le bouton dans les réglages du plugin) et, si vous le souhaitez, désactivez le plugin de base « Recherche » dans Paramètres, Plugins de base.

Chaque résultat porte une case à cocher à gauche et un bouton à trois points à droite. Le menu des trois points agit sur ce seul document : renommer (touche F2, le titre devient un champ et l'extension reste verrouillée), déplacer, modifier les tags, modifier les propriétés, ouvrir dans un nouvel onglet, copier le lien interne, supprimer. Dès qu'un document est coché, une barre apparaît au-dessus de la liste avec le nombre de documents sélectionnés et les actions en masse. Un clic sur une case en maintenant Maj coche une plage. « Tout sélectionner » coche tous les résultats affichés.

Le renommage en masse peut remplacer tout le nom par un nouveau nom suivi d'un numéro (par exemple « Saint-Charles 01.jpg » en saisissant « Saint-Charles » suivi d'un espace, aucun séparateur n'étant ajouté par défaut). Il combine aussi un chercher-remplacer, un préfixe, un suffixe, un numéro différenciant (valeur de départ, nombre de chiffres, avant ou après le nom) et une date (création, modification ou jour de l'opération, quatre formats, avant ou après le nom). L'aperçu « avant / après » se met à jour à chaque réglage et signale les noms refusés (déjà pris, vides, caractères interdits). La numérotation suit l'ordre de la liste. Le déplacement propose l'arborescence du coffre avec une recherche, la création de dossier, ainsi que le renommage et la suppression d'un dossier (confirmation qui indique le nombre de fichiers concernés). Les tags et les propriétés se modifient dans le bloc de propriétés des notes Markdown, par ajout, remplacement ou suppression. Seule la propriété `tags` du bloc de propriétés est modifiée, les tags écrits dans le texte d'une note ne sont pas touchés. La mise à la corbeille demande une confirmation et indique le nombre de liens internes qui seront rompus.

Les renommages et les déplacements passent par les fonctions d'Obsidian : les liens internes sont mis à jour selon le réglage « Mettre à jour automatiquement les liens internes » d'Obsidian. Un message affiche le résultat avec un bouton « Annuler » qui rétablit la dernière opération (renommage, déplacement, tags ou propriétés) tant qu'Obsidian reste ouvert. La commande « Annuler la dernière modification en masse » fait de même. La suppression ne s'annule pas depuis le plugin. Elle suit le réglage « Fichiers supprimés » d'Obsidian : avec la corbeille, les fichiers se récupèrent ; avec la suppression définitive, ils sont perdus. Une seule modification en masse s'exécute à la fois, avec sa progression affichée. Les signets ne sont pas modifiables en masse, car Obsidian ne propose pas d'interface publique pour cela. Le plugin demande Obsidian 1.7.2 ou plus.

Pour que les fichiers `.sketchnote` soient indexés, leur plugin doit être actif. Sinon, activez « Détecter toutes les extensions de fichier » dans Paramètres, Fichiers et liens. À la première ouverture, l'indexation des PDF, Word et Excel peut prendre plusieurs minutes. Les ouvertures suivantes sont beaucoup plus rapides, car le texte extrait est mémorisé localement.

### Sur téléphone et tablette

Sur téléphone, la liste occupe tout l'écran. La barre du haut contient le champ de recherche et un bouton à trois points qui regroupe le niveau de comparaison, le tri, les favoris, les dernières recherches, l'effacement des filtres et l'export. Les critères tiennent sur une ligne que l'on fait défiler du doigt. Toucher un résultat affiche sa fiche en plein écran, avec un bouton retour. Les menus s'ouvrent en bas de l'écran. Pour changer l'ordre des critères, utilisez les trois points d'une pastille.

La tablette garde la présentation de l'ordinateur. Sur les deux, le clavier ne s'ouvre que lorsque vous touchez un champ de texte, ou lorsque vous demandez à saisir un nom (renommer, nouveau dossier).

## Première indexation lente

Lors de la première indexation sur un ordinateur, le plugin lit tous les fichiers de votre coffre. Si le coffre est stocké dans un service qui télécharge les fichiers à la demande (OneDrive, iCloud Drive avec l'option « Optimiser le stockage du Mac », Dropbox), chaque fichier absent du disque est téléchargé au moment de sa lecture, ce qui peut prendre plusieurs minutes. Pour éviter cette attente, demandez au service de conserver le coffre en local (« Toujours conserver sur cet appareil » dans OneDrive, « Télécharger maintenant » dans iCloud Drive) avant d'activer le plugin. Une fois les fichiers présents, l'indexation complète d'un coffre de 750 fichiers dont une trentaine de PDF dure quelques secondes. Les démarrages suivants prennent moins d'une seconde grâce au texte mémorisé. Les réglages du plugin contiennent un rapport d'indexation (durée par type de fichier et fichiers les plus lents) pour comprendre une indexation inhabituelle.

## Installation with BRAT (English)

1. Install and enable the community plugin "Obsidian42 - BRAT".
2. In BRAT settings, click "Add beta plugin" and enter `Bigorneau15652/search-plus`.
3. Enable "Search Plus" in Settings, Community plugins.

Features: criteria chips (turn on or off, AND/OR/EXCLUDE), "+ New" menu, sort, criterion editor (AND/OR/NOT, comparison, value), drag and drop ordering, text comparison levels, latest searches and favorites in one Markdown file, `.base` export, Information and Preview tabs, zoomable link graph (1 to 3 levels, colours by file type, type filter, history arrows, floating window), detachable window and compact sidebar panel. The interface follows the Obsidian language (French or English).

## Installation manuelle

Copiez `main.js`, `manifest.json` et `styles.css` (page « Releases » du dépôt) dans un dossier `search-plus` du dossier des modules de votre coffre, puis activez le plugin.

## Confidentialité et divulgations

Disclosures (English): the plugin works entirely offline. It makes no network request, collects no telemetry, shows no ads, requires no account or payment, and reads no file outside your vault. It runs its search index in a Web Worker created from an inline script, and stores extracted document text in the local IndexedDB of Obsidian (clearable in the plugin settings). Unless you ask for a change, the only files it writes in your vault are the favorites file (`Recherches.md` in the folder set in the settings) and the optional `.base` exports you request. The rename, move, tags, properties and trash actions modify, move or trash your files only after you choose them in the interface, through Obsidian's own file functions, and a confirmation is always shown before anything goes to the trash. The source code is open and published under the MIT license.

Le plugin fonctionne entièrement en local. Il n'effectue aucune connexion réseau et n'envoie aucune donnée. Il ne modifie, ne déplace ni ne supprime un fichier que sur une action explicite de votre part (renommer, déplacer, modifier les tags ou les propriétés, supprimer). Le texte extrait des documents est mémorisé dans la base IndexedDB locale d'Obsidian. Il peut être vidé dans les réglages du plugin.

## Développement

```bash
npm install
npm test
npm run build
```

La construction produit `main.js` à la racine du dépôt.
