# Journal d'allègement du code

Search Plus est issu de « Needle in a haystack » 0.14.0. L'objectif demandé est de réduire d'environ 40 % le code, sans retirer de fonction. Une analyse préalable (outils de détection de code inutilisé et de doublons, lecture des fichiers les plus lourds) conclut qu'un gain réaliste se situe entre 8 et 14 % tant qu'aucune fonction n'est retirée. Le résultat de chaque étape est mesuré et consigné ici.

## Méthode de mesure

La commande `npm run mesure` (script `scripts/mesure.py`) compte les caractères des fichiers de `src`, sans les tests ni les dictionnaires anglais. Elle distingue le total et le code hors commentaires et lignes vides. Elle donne aussi la taille de `styles.css` et celle de `main.js` (fichier minifié livré, après `npm run build`).

## Mesures

Point de départ, Needle in a haystack 0.14.0 : 250 020 caractères de code, dont 228 067 hors commentaires ; `styles.css` 36 312 ; `main.js` 194 700 octets. Cible de 40 % : environ 150 000 caractères.

Étape 0, Search Plus 0.1.0 (import et nouvelle identité) : 249 956 caractères de code, dont 227 768 hors commentaires ; `styles.css` 34 419 ; `main.js` 194 038 octets. Le remplacement du préfixe `needle-` par `sp-` retire environ 1 100 caractères du code et 1 900 des styles. Cet écart est presque entièrement compensé dans le code par la reprise des réglages de Needle, ajoutée à cette étape (environ 1 000 caractères).

Étape 1, Search Plus 0.1.1 (code, textes et styles inutilisés) : 248 361 caractères de code (226 262 hors commentaires), soit 1 595 de moins qu'à l'étape 0 ; `styles.css` 31 900, soit 2 519 de moins ; `main.js` 192 334 octets, soit 1 704 de moins. Cumulé depuis Needle 0.14.0, le code perd 1 659 caractères (0,7 %), les styles 4 412 (12,1 %) et le fichier livré 2 366 octets (1,2 %). L'étape retire 21 textes de l'interface (en français et en anglais) qui ne servaient plus, trois éléments de code jamais appelés (la fonction `hasWholeWord`, la fonction `emptyState` de `host.ts` et la constante `LOGO_SVG`), 21 mots-clés `export` inutiles, 25 règles de style devenues orphelines et un sélecteur orphelin dans une règle partagée. Le gain est inférieur à l'estimation de l'analyse préalable (environ 3 000 caractères), car le code mort était moins abondant que prévu.

Vérification de non-régression : six états de l'interface (liste, sélection, aperçu, graphique, menu « Nouveau », étoile) ont été capturés dans un navigateur avant et après l'étape. Les captures sont identiques au pixel près.

Étape 2, Search Plus 0.1.2 (consolidation du cœur) : 247 263 caractères de code (224 939 hors commentaires), soit 1 098 de moins qu'à l'étape 1 ; `styles.css` inchangé à 31 900 ; `main.js` 191 226 octets, soit 1 108 de moins. Cumulé depuis Needle 0.14.0, le code perd 2 757 caractères (1,1 %), les styles 4 412 (12,1 %) et le fichier livré 3 474 octets (1,8 %). L'étape fusionne des doublons sans retirer de fonction : la validation d'une recherche mémorisée, écrite deux fois dans `favorites.ts`, devient une seule fonction ; l'extraction des expressions entre guillemets, écrite deux fois dans `engine.ts`, est partagée par l'analyse de la requête et par la recherche exacte ; les comparaisons de dates et de propriétés de `query.ts` calculent une seule fois la date de référence et le texte normalisé ; le formatage des décimales de `report.ts` et le test de nombre de `base.ts` ne sont plus répétés ; les méthodes du moteur local de `backend.ts` deviennent de simples fonctions asynchrones. Le gain est inférieur à l'estimation de l'analyse préalable (3 000 à 5 000 caractères) : le cœur était déjà compact et la plupart des fonctions y servent une seule fois.

Vérification de non-régression : les 111 tests automatiques et le test de performance passent. Les six mêmes états de l'interface ont été comparés avant et après l'étape. Le contenu affiché (liste, titres, extraits, nombres de résultats, menus) est strictement identique. La comparaison au pixel près relève 62 pixels qui diffèrent d'au plus 2 niveaux sur 255, uniquement sur les coins arrondis de quelques cadres ; deux exécutions du même code sont identiques entre elles. L'origine exacte de cet écart n'est pas établie : aucune règle de style ni aucun code d'interface n'a été modifié à cette étape, et l'écart est invisible à l'œil.

Étape 3, Search Plus 0.1.3 (factorisation de l'interface) : 241 539 caractères de code (218 690 hors commentaires), soit 5 724 de moins qu'à l'étape 2 ; `styles.css` inchangé à 31 900 ; `main.js` 186 037 octets, soit 5 189 de moins. Cumulé depuis Needle 0.14.0, le code perd 8 481 caractères (3,4 %), les styles 4 412 (12,1 %) et le fichier livré 8 663 octets (4,4 %). Cinq regroupements expliquent l'essentiel du gain. Les attributs devenus inutiles sont retirés (environ 1 800 caractères) : la fonction `h` ignorait déjà l'attribut `aria-label` quand une infobulle existait, ce qui rendait ces lignes sans effet. Elle pose maintenant elle-même le type des boutons. Deux raccourcis, `div` et `span`, remplacent 131 constructions d'éléments avec classe et texte (environ 2 000 caractères). Deux raccourcis, `btn` et `ibtn`, remplacent 16 boutons suivis directement de leur écouteur de clic. Plusieurs blocs répétés sont fusionnés : l'en-tête du volet d'information (avec ou sans document indexé), les deux boucles du menu de tri, la comparaison d'une valeur de critère écrite deux fois dans `menus.ts`, la pose d'un critère suivie de la fermeture du menu et la pastille du type de fichier. La fonction `clear` s'appuie sur `replaceChildren`.

Le gain est inférieur à l'objectif. Le code de l'interface est très plat : l'outil de détection ne trouve que 6 blocs strictement identiques (42 lignes) dans l'interface et le code de liaison, et aucune fonction ne dépasse 4 300 caractères. Ce qui reste est la verbosité de la construction d'éléments un à un, qui ne se réduit pas sans changer la façon d'écrire l'interface.

Vérification de non-régression : les 111 tests automatiques et le test de performance passent. Vingt-trois états de l'interface ont été comparés avant et après l'étape, dans un navigateur : liste, sélection, aperçu, graphique, menu « Nouveau » avec ses sous-menus, éditeur de critère, changement de combinaison, désactivation, tri, étoile, favoris, historique, panneau compact, graphique flottant et légende. La structure de la page (éléments, attributs, textes) est strictement identique dans les 23 états, sans erreur dans la console. La comparaison au pixel près sur les six premiers états est elle aussi identique, y compris les coins arrondis qui différaient légèrement à l'étape 2.

## Plan

1. Étape 1 : retirer les textes, styles et exports inutilisés.
2. Étape 2 : consolider le cœur (moteur, requêtes, favoris, export Bases).
3. Étape 3 : factoriser l'interface.
4. Étape 4 : alléger le code de liaison avec Obsidian et les styles.
5. Étape 5 : refaire l'audit de performance et de sécurité, puis mettre à jour la documentation.
