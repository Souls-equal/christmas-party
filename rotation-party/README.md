# Christmas Party — rotation automatique

Version distincte, fondée sur les coordonnées de la **nouvelle map** (`src-v2/`).
Les versions existantes et leurs World Codes ne sont pas remplacés.

## Installation

1. Faire une sauvegarde du monde et vérifier que le spawn et **toutes les
   arènes de la nouvelle map** existent aux coordonnées indiquées dans le
   README principal. Cette version utilise une seule variation physique
   (`default`) : il faut donc que tous les décors nécessaires soient présents
   dans cette même map, pas seulement dans d'anciennes variations.
2. Coller `rotation-party/worldCode.js` dans le World Code du monde concerné.
   C'est un bundle autonome compressé ; ne pas le fusionner manuellement avec
   un autre World Code. Les données d'un monde Bloxd séparé ne sont pas
   automatiquement transférées depuis un autre monde.
3. Vérifier en jeu les huit jeux, leurs zones et les permissions d'écriture
   avant d'ouvrir au public. Ice Floor reconstruit ses quatre disques et Snow
   Race génère sa piste : ces opérations modifient les blocs des arènes.

Les PNJ de sélection ne sont pas recréés. Les anciens PNJ de sélection trouvés
avec leur nom et aux coordonnées prévues du spawn sont supprimés ; les autres
PNJ ne sont pas visés. Le podium et le classement existants restent au spawn.

## Déroulement et votes

- Au moins deux joueurs sont nécessaires. Tous les joueurs présents prennent
  automatiquement part au prochain jeu. Une arrivée pendant une partie est
  spectatrice et participe automatiquement à la suivante.
- À la fin d'une partie, tout le monde retourne au spawn et une intermission
  de 30 secondes commence. Si moins de deux joueurs restent, elle attend et
  redémarre lorsqu'un deuxième joueur arrive.
- Dans la catégorie **Vote for the next game** du shop, chaque joueur a un
  vote gratuit qu'il peut modifier. Le vote ferme **4 secondes avant la fin**
  de l'intermission pour afficher la roulette et son résultat. Ces quatre
  secondes sont incluses dans les 30 secondes. Un départ avant la fermeture
  retire son vote.
- Chaque vote constitue un ticket : la probabilité d'une option est son
  nombre de votes divisé par le total. Si `Random` est tiré, la roulette
  s'arrête dessus puis un deuxième tirage choisit uniformément l'un des huit
  jeux. Sans vote, le choix est directement uniforme entre les huit jeux.
- Les jeux sont préparés après la roulette et peuvent prendre plus de temps à
  commencer si les chunks, le circuit, le terrain ou les joueurs ne sont pas
  prêts. Le World Code n'utilise pas le matchmaking entre variations.
- Quick Play conserve la règle existante : limite souple 18 et maximale 20 à
  l'attente ; pendant une manche, la limite souple suit le nombre de joueurs
  présents. Les arrivées directes ou par ami restent possibles jusqu'à 20.
  Bloxd peut appliquer les limites avec délai.

Les couleurs de la roulette correspondent aux intitulés du shop. Les options
et l'animation sont des réglages client à vérifier dans Bloxd. Les règles et
scores des mini-jeux viennent de `src-v2/` : dans un même monde, les clés
`cp.score`, `cp.top` et `cp.achievements` restent celles de Christmas Party.
`/cp top` et `/cp score` restent disponibles. `/cp spawn` et l'élément de
retour au spawn ne téléportent pas les participants hors d'une partie active ;
les commandes de sélection directe de jeu sont retirées.

## Sources et vérification

- `src/` : copie indépendante des sources de la nouvelle map, avec orchestration
  dans `src/game/rotation.js` et callbacks dans `src/worldCode.js`.
- `src/core/vote.js` : tirage pondéré et tirage uniforme de `Random`.
- `worldCode.js` : bundle généré, à ne pas éditer à la main.
- `tests/` : tests du tirage, de l'interface, des transitions et du lancement
  et de la relance de chaque jeu avec une API simulée.

```sh
npm ci
node rotation-party/build.mjs
node rotation-party/build.mjs --check
npm run build
npm run check
npm test
```

Le test du bundle de rotation fait partie de `npm test` et échoue si son code
est périmé ou dépasse 512 000 caractères. Les tests simulés ne vérifient pas
le rendu du shop, les achats gratuits, les éléments saisonniers, les modes de
jeu, la physique, les chunks et leur chargement à distance, les pistes ou les
animations dans le vrai moteur Bloxd. Certains chunks peuvent rester
indisponibles malgré une lecture `getBlock` ; dans ce cas un jeu qui exige leur
chargement peut rester en préparation plutôt que démarrer sur un terrain
incomplet. Les nettoyages sont tentés en arrière-plan ; une fermeture brutale
du lobby peut laisser du terrain ou des objets à vérifier.
