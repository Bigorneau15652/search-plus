# Audit de performance et de sécurité de Search Plus (version 0.2.0)

Cet audit porte sur la version 0.1.3 du plugin, issue de l'allègement du code de « Needle in a haystack » 0.14.0. Les corrections décrites ci-dessous sont incluses dans la version 0.2.0. L'audit précédent, réalisé sur Needle jusqu'à la version 0.14.0, reste dans le dépôt de ce dernier. Ce document reprend de cet audit ce qui est resté exact et le complète par les contrôles propres à Search Plus.

## Méthode et limites

Le contrôle a combiné la relecture du code ajouté ou modifié depuis Needle (reprise des réglages, assistants de construction de l'interface, factorisations des étapes 1 à 3), une recherche systématique des appels risqués dans les sources, l'analyse des dépendances, la recherche de données personnelles et de secrets dans les fichiers suivis et dans tout l'historique, la relecture des procédures de vérification et de publication automatiques, des essais sur des fichiers piégés et des réglages falsifiés. Une comparaison chiffrée avec Needle sur un même jeu de données a complété l'ensemble.

Trois limites sont à connaître. Les mesures ont été faites dans Node, sans Obsidian, sur un coffre fictif et sur un conteneur partagé, donc probablement plus lent qu'un ordinateur de bureau : seules les comparaisons entre les deux versions mesurées ensemble sont fiables, les valeurs absolues sont des ordres de grandeur. L'extraction du texte des PDF dépend du lecteur intégré à Obsidian et n'a pas pu être mesurée hors d'Obsidian. Enfin, je n'ai pas pu exécuter le plugin dans Obsidian même : son comportement dans l'application repose sur les essais du propriétaire du dépôt, qui a installé et essayé les versions 0.1.0 à 0.1.3 sur son coffre réel et n'a relevé aucune différence avec Needle.

## Sécurité : résultats

Le plugin n'effectue aucun accès réseau. Aucun appel de type `fetch`, `XMLHttpRequest`, `WebSocket`, `requestUrl` ou `sendBeacon` n'existe dans les sources. Il n'exécute aucun code construit dynamiquement : ni `eval`, ni `new Function`, ni `importScripts`. Il n'insère aucun HTML (`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`). Les sources ne contiennent ni `any` explicite, ni suppression de contrôle de type. Tous les textes affichés (titres, extraits, valeurs de propriétés, noms de tags) sont posés comme du texte brut, ce qui neutralise tout contenu malveillant placé dans une note.

L'assistant de construction d'éléments de l'interface, réécrit pendant l'allègement, a été relu en détail. Les noms d'attributs sont fixés dans le code. Les valeurs issues des fichiers (valeurs de propriétés proposées dans les listes, noms de dossiers) ne sont écrites que comme texte ou comme valeur d'attribut inoffensif, jamais dans `href`, `src` ou un attribut d'événement.

Les dépendances livrées sont au nombre de deux : MiniSearch 7.2.0 et fflate 0.8.4. L'outil d'audit de npm ne signale aucune vulnérabilité pour elles. Il en signale quatre, de sévérité modérée, dans l'outil d'analyse du code utilisé pour le catalogue officiel (une dépendance appelée `minimatch`, exposée à un déni de service sur des motifs de fichiers). Elles ne concernent que l'environnement de développement, exécuté sur le code du dépôt. Elles n'entrent pas dans les fichiers livrés. La seule correction proposée par npm est un changement majeur de l'outil, qui n'est pas justifié pour un risque limité au poste de développement.

Les fichiers Word, Excel et PowerPoint sont des archives compressées. Une entrée qui annonce honnêtement plus de 40 mégaoctets décompressés, ou 120 mégaoctets au total, est ignorée. Pour une archive qui annonce une taille falsifiée, la bibliothèque s'arrête à la taille annoncée : une archive contenant réellement 20 mégaoctets mais annonçant 1 000 octets a restitué exactement 1 000 octets. Le texte indexé d'un document est limité à 400 000 caractères. Un fichier plus gros que la taille maximale réglée dans le plugin (50 mégaoctets par défaut) n'est jamais lu en entier. Ces trois protections étaient jusqu'ici vérifiées à la main. Elles font désormais l'objet de tests automatiques, dont l'efficacité a été contrôlée en supprimant volontairement la limite de 400 000 caractères : le test échoue alors comme prévu.

Au premier démarrage, le plugin lit une seule fois le fichier de réglages de Needle s'il existe dans le coffre et si Search Plus n'a encore aucun réglage propre. Le chemin est construit à partir du dossier de configuration d'Obsidian, la lecture est en lecture seule, toute erreur est absorbée. Seules les clés de la liste fixée dans le code sont reprises, ce qui exclut tout autre contenu du fichier. La base de texte mémorisé porte un nom distinct de celle de Needle (`search-plus:` suivi du nom du coffre), si bien que les deux plugins peuvent coexister sans se gêner. Le texte extrait est mémorisé dans la base IndexedDB d'Obsidian, sans chiffrement, comme le coffre lui-même. Un bouton des réglages permet de vider cette base.

À la désactivation du plugin, le processus de recherche est arrêté, la base mémorisée est fermée, les minuteries sont annulées et les boutons ajoutés aux onglets vides sont retirés. À la fermeture d'une fenêtre de recherche, ses abonnements, ses minuteries et ses fenêtres déroulantes sont libérés, ce qui supprime l'écouteur placé sur le document entier pour détecter les clics extérieurs.

La procédure de publication ne recopie plus le numéro de version dans une commande : il est transmis par une variable d'environnement. Elle seule dispose du droit d'écriture sur le dépôt. Les actions officielles utilisées par les procédures automatiques sont désignées par leur numéro de version majeure et non par l'empreinte exacte de leur code. Ce choix est courant pour les actions publiées par GitHub lui-même. Épingler l'empreinte supprimerait ce risque résiduel, au prix d'une mise à jour manuelle à chaque évolution.

Aucun fichier personnel, aucun jeton, aucune clé privée ni aucun chemin local n'apparaît dans les fichiers suivis ni dans l'historique du dépôt. Les tests utilisent exclusivement des fichiers fictifs.

## Défauts trouvés et corrigés dans la version 0.2.0

Le premier défaut, hérité de Needle, concerne les réglages. Seuls quelques réglages étaient vérifiés au chargement. Si le fichier de réglages contenait une valeur de mauvais type, par exemple du texte à la place de la taille maximale des fichiers, le calcul de cette limite donnait un résultat impossible à comparer. Aucun fichier n'était plus jugé trop gros : la protection contre la lecture de très gros fichiers disparaissait. Une liste de dossiers exclus qui n'était pas une liste faisait échouer le test d'exclusion pour chaque fichier. Le défaut supposait un accès en écriture au fichier de réglages du plugin, donc sa gravité est faible, mais il touchait une protection. Tous les réglages sont désormais vérifiés : les nombres sont ramenés dans leur intervalle ou remplacés par la valeur par défaut, la liste des dossiers exclus est nettoyée, les choix (combinaison, langue, mode d'ouverture) et les cases à cocher sont contrôlés. Un fichier de réglages contenant une clé `__proto__` ne modifie aucun objet. Huit tests automatiques couvrent ces cas.

Le second point est la procédure de vérification automatique, qui ne déclarait aucune limite de droits. Elle ne peut désormais que lire le dépôt.

Deux tests de l'audit précédent étaient trop faibles pour détecter un défaut. Celui qui devait vérifier la limite de texte portait sur un texte qui atteignait exactement la limite annoncée, tandis que celui sur les tailles falsifiées examinait le texte final d'un document Word, qui serait resté vide même si l'archive avait été entièrement décompressée. Ils ont été remplacés par des tests qui portent sur la valeur réellement protégée.

## Performance : comparaison avec Needle

Les deux versions ont été mesurées sur le même jeu de données fabriqué, sans aucun fichier réel : 2 000 documents, dont 286 de 200 000 caractères et 1 714 de 8 000 caractères, soit 70,9 millions de caractères, avec un vocabulaire de 30 000 mots dont la fréquence suit une loi proche de celle d'un texte français. Le mot le plus fréquent figure dans tous les documents, ce qui représente le cas le plus défavorable pour le tri des résultats. Chaque version a été mesurée deux fois, en alternant l'ordre pour que le bruit de la machine ne favorise aucune des deux. Les valeurs ci-dessous sont les moyennes des deux séries, en millisecondes. Chaque durée individuelle est la médiane de sept exécutions.

| Recherche | Résultats | Needle 0.14.0 | Search Plus 0.1.3 |
|---|---|---|---|
| Mot très fréquent | 2000 | 156 | 163 |
| Mot rare | 343 | 93 | 93 |
| Début de mot | 901 | 142 | 125 |
| Deux mots | 1571 | 156 | 155 |
| Faute de frappe | 1215 | 93 | 94 |
| Expression entre guillemets | 349 | 81 | 90 |
| Niveau « est » | 937 | 115 | 113 |
| Niveau « est = » | 937 | 92 | 94 |
| Filtre seul (tag) | 100 | 25 | 22 |
| Filtre seul (tag et propriété) | 733 | 5 | 6 |
| Texte et filtre de dossier | 50 | 15 | 15 |

Les deux versions renvoient exactement le même nombre de résultats pour les onze recherches, ce qui constitue en soi un contrôle de non-régression sur un corpus de 71 millions de caractères. Les écarts de durée restent dans la variation d'une exécution à l'autre, qui atteint jusqu'à 30 millisecondes pour une même version. L'indexation en mémoire prend 11,3 secondes pour Needle et 11,0 secondes pour Search Plus. Le plus long blocage provoqué par un seul document est de 56 millisecondes pour Needle et de 46 millisecondes pour Search Plus. La mémoire occupée par l'index et le texte est identique : 132 mégaoctets.

Ces valeurs ne sont pas comparables à celles de l'audit précédent (indexation de 20 à 26 secondes, recherches de 30 à 70 millisecondes), qui reposaient sur un autre jeu de données et sur une autre machine. Elles montrent seulement que l'allègement du code n'a ni ralenti ni alourdi le moteur. Avec le processus de recherche séparé, activé par défaut sur ordinateur, ces durées ne figent pas l'interface : l'index et chaque recherche s'exécutent hors du fil principal d'Obsidian. La mesure de ce gain, réalisée sur Needle 0.8.0 (aucun gel de plus de 50 millisecondes contre 85 avec le moteur sur le fil principal), n'a pas été refaite sur Search Plus : le code du processus séparé n'a changé que par la simplification de deux méthodes. Ses tests automatiques passent.

## Mesures en conditions réelles

Ces mesures proviennent d'un coffre réel de 746 fichiers sur un Mac équipé d'une puce M2 : 555 notes, 28 PDF pour 63,7 Mo, 5 documents Word pour 14,9 Mo, 5 fichiers Sketchnote, 6 canevas et 1 classeur Excel. Elles ont été faites avec Needle 0.10.0. Search Plus reprend le même code d'extraction.

Avec le cache de texte rempli, l'index est prêt en 0,4 seconde au démarrage. Avec le cache vidé, la reconstruction complète lit et extrait 600 fichiers en 2,9 secondes, dont 7,7 secondes cumulées pour l'ensemble des PDF, répartis sur plusieurs fichiers lus en parallèle. Le PDF le plus lent (8,5 Mo) demande 2,3 secondes. Aucun fichier ne pose de problème de durée.

Une première indexation sur ce Mac avait pourtant pris plus de 10 minutes. La cause n'était pas l'indexation : le coffre est stocké dans OneDrive avec le mode « fichiers à la demande ». Chaque fichier non encore présent sur le disque devait être téléchargé au moment de sa lecture. Une fois les fichiers rapatriés, la même opération dure quelques secondes. Le rapport d'indexation des réglages du plugin permet de vérifier ce type de situation : un temps élevé sans fichier lent ni volume important évoque une attente sur le stockage plutôt qu'un calcul.

## Modifications de fichiers (version 0.3.0)

La version 0.3.0 ajoute les premières fonctions qui modifient le coffre : renommer, déplacer, créer, renommer ou supprimer un dossier, modifier les tags et les propriétés, mettre à la corbeille. La logique de calcul est isolée dans un fichier sans accès à Obsidian (`src/core/bulk.ts`, 29 tests) et les écritures passent uniquement par les fonctions d'Obsidian : `renameFile` (qui met à jour les liens), `trashFile`, `createFolder` et `processFrontMatter`. Le plugin n'écrit jamais directement dans un fichier.

Les nouveaux noms sont validés avant tout renommage : un nom vide, contenant un caractère interdit (barre oblique, barre oblique inverse, deux-points, astérisque, point d'interrogation, guillemet, chevrons, barre verticale ou caractère de contrôle), commençant ou finissant par un point, ou de plus de 200 caractères est refusé. Les séparateurs de chemin étant interdits, un nom ne peut pas désigner un autre dossier ni remonter dans l'arborescence. Les destinations de déplacement sont choisies dans la liste des dossiers existants du coffre, hors dossiers cachés. Un nom qui existe déjà, sans tenir compte de la casse, n'écrase jamais un fichier : l'élément est signalé et ignoré. Une erreur sur un fichier n'interrompt pas les autres, elle est comptée et écrite dans la console.

Le chercher-remplacer échappe le texte saisi, qui n'est jamais interprété comme une expression régulière. Le texte de remplacement est inséré tel quel. Pour les propriétés, les clés `__proto__`, `constructor` et `prototype` sont refusées. Seule la propriété demandée est modifiée. La mise à la corbeille et la suppression d'un dossier exigent une confirmation, qui indique le nombre de fichiers concernés et de liens internes rompus. Elles utilisent la corbeille choisie dans les réglages d'Obsidian, donc récupérable. Le déplacement et le renommage de dossier ne perdent aucun fichier, mais la suppression d'un dossier met à la corbeille tout son contenu.

Limites connues : l'annulation ne conserve qu'une seule opération et seulement jusqu'à la fermeture d'Obsidian, elle ne couvre pas la corbeille. L'annulation d'un renommage est refusée si le nom d'origine a été repris entre temps. Les signets ne sont pas modifiables, car Obsidian n'a pas d'interface publique pour cela. Ces fonctions n'ont pas été essayées sur mobile.

## Conformité aux règles du catalogue officiel

Le code est relu à chaque vérification automatique avec l'outil d'analyse employé par l'équipe d'Obsidian pour les soumissions au catalogue (`eslint-plugin-obsidianmd`). Il ne signale aucune erreur et un seul avertissement : l'interface de description déclarative des réglages, réservée aux versions les plus récentes d'Obsidian, n'est pas adoptée. Son seul effet est que les réglages du plugin ne figurent pas dans la recherche des réglages d'Obsidian. Le plugin exige Obsidian 1.5.7. Le nom « Search Plus » et l'identifiant `search-plus` ont été vérifiés libres dans le catalogue au moment du choix.

## Ce qui reste à surveiller

La consommation de mémoire reste dominée par l'index et le texte complet des documents : 132 mégaoctets pour 71 millions de caractères dans la mesure ci-dessus, davantage pour un coffre dont le texte extrait dépasserait quelques centaines de millions de caractères. Deux pistes ont été essayées sur Needle puis abandonnées après mesure (compression du texte en mémoire et réduction du cache de texte normalisé). L'enregistrement de l'index sur disque a été écarté.

Le comportement sur mobile n'a jamais été vérifié : le plugin y fonctionne sans processus séparé et sans extraction des PDF par défaut, mais aucun essai n'a été fait sur téléphone ou tablette. Les protections ne couvrent pas un attaquant qui pourrait déjà exécuter du code dans Obsidian, ce qui est le cas de tout plugin installé dans le coffre. L'étape 4 du plan d'allègement (code de liaison avec Obsidian et styles) n'a pas été réalisée, à la demande du propriétaire du dépôt. Elle aurait apporté au plus quelques milliers de caractères.

## Version 0.3.1 : avertissements du répertoire communautaire

Le contrôle automatique du répertoire communautaire d'Obsidian ne signalait aucune erreur sur la version 0.3.0, seulement des avertissements et des recommandations. Cette version en traite trois sans modifier le comportement.

La création des éléments de l'interface passe par les fonctions d'Obsidian (createEl, createDiv, createSpan), qui placent l'élément dans la bonne fenêtre, y compris une fenêtre détachée. Les déclarations de style forcées ont été remplacées par une spécificité renforcée des sélecteurs, ce qui évite que les styles par défaut d'Obsidian ou d'un thème ne réapparaissent au survol ou à la saisie. Les fichiers publiés sont désormais accompagnés d'une attestation de provenance GitHub : elle permet de vérifier, avec la commande gh attestation verify, qu'ils ont été construits par le workflow de publication à partir de ce dépôt.

Un avertissement reste ouvert : les réglages utilisent encore la méthode display, déclarée obsolète depuis Obsidian 1.13 au profit d'une définition déclarative. Cette méthode reste fonctionnelle. Son seul effet est que les réglages du plugin n'apparaissent pas dans la recherche de la fenêtre des réglages d'Obsidian.

## Version 0.4.0 : audit de la version 0.3.1 (sûreté des fichiers)

Deux relectures de la version 0.3.1 ont relevé des défauts, corrigés dans la version 0.4.0. Le fichier des favoris est relu avec des fins de ligne Windows et le texte ajouté à la main y est conservé. « Remplacer » par une valeur vide demande confirmation. Une opération sans rien à annuler ne fait plus perdre l'annulation précédente. Une seule modification en masse s'exécute à la fois, avec sa progression. La mise à jour de l'index ne déplace plus la sélection et n'efface plus un renommage en cours. La confirmation de suppression nomme le réglage d'Obsidian et liste aussi le contenu d'un dossier avec les liens qui seront rompus. Les tags vides sont ignorés, les caractères `# ^ [ ]` ne peuvent plus être ajoutés à un nom et l'extension `.excalidraw.md` est conservée entière. Un fichier illisible, par exemple indisponible sur OneDrive, n'est plus mémorisé comme vide.

Les règles de calcul sont couvertes par les tests. Les comportements de l'interface ont été essayés dans un navigateur avec un coffre fictif et non dans Obsidian.

## Version 0.4.1 : vue téléphone et fin des points de l'audit

Sur téléphone, l'interface a été revue : liste en plein écran, barre réduite au champ de recherche et à un menu, critères sur une ligne, fiche du document en plein écran, menus en bas de l'écran. Sur téléphone et tablette, le clavier ne s'ouvre plus automatiquement.

Les corrections restantes de l'audit de la version 0.3.1 sont incluses. L'annulation d'une modification de propriétés ou de tags ne remplace plus une valeur changée depuis : la note est alors signalée comme non restaurée. Sur mobile, la liste se met à jour après l'indexation. Un fichier supprimé ou renommé pendant sa lecture n'est plus réindexé sous son ancien nom. Les menus s'ouvrent vers le haut quand la place manque. Le graphique se zoome à deux doigts. Du code inutilisé et une dépendance de développement ont été retirés.

Ces comportements ont été essayés dans un navigateur avec un écran tactile simulé et un coffre fictif, non dans Obsidian. La place laissée à la barre d'outils d'Obsidian en bas de l'écran reste à confirmer sur un appareil réel.
