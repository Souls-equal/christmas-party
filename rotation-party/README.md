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
- Dans la catégorie **Vote** du shop, chaque joueur a un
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
- Chaque mini-jeu dure au maximum **110 secondes de jeu actif** (moins de
  deux minutes), sans compter l'intermission ni la préparation. Les critères
  de classement lorsque le temps expire sont précisés ci-dessous. En Snow Race,
  la période de grâce après le premier finisseur ne dépasse pas cette limite.
- Pendant une manche, un participant qui ne se déplace pas d'au moins 0,1 bloc
  pendant 60 secondes est expulsé après un avertissement à 50 secondes. Les
  spectateurs, la préparation et le gel initial du seeker ne sont pas comptés ;
  en Snow Race, la position du kart est prise en compte. Une lecture de position
  indisponible remet le chronomètre à zéro pour éviter une fausse détection.
- La détection AFK **annule la manche uniquement si elle laisserait moins de
  deux participants actifs**, sans points, bonus ni victoire ; les spectateurs
  et les joueurs déjà éliminés ne sont pas comptés. Sinon, les joueurs AFK
  sont retirés et la manche continue ; ils ne reçoivent pas les points ou bonus
  de cette manche. Les récompenses des autres joueurs restent en attente
  jusqu'à la fin normale : elles sont perdues si le lobby ferme brutalement.
  Un échec d'expulsion est retenté et le joueur est isolé en spectateur ; aucune
  nouvelle manche ne commence avant son départ. Bloxd interdit d'expulser le
  propriétaire et les copropriétaires de leur lobby : s'ils sont détectés AFK,
  ils doivent quitter eux-mêmes pour permettre la prochaine partie.
- Quick Play conserve la règle existante : limite souple 18 et maximale 20 à
  l'attente ; pendant une manche, la limite souple suit le nombre de joueurs
  présents. Les arrivées directes ou par ami restent possibles jusqu'à 20.
  Bloxd peut appliquer les limites avec délai.

Dans Gift Rain, les cadeaux apparaissent 30 blocs au-dessus du sol. Une
nouvelle vague commence dès que tous les cadeaux présents et prévus sont
récupérés ; sinon, les vagues continuent aussi à leur rythme habituel de
12 secondes. Le bonus de score global est `Math.floor(pointsCadeaux / 3)`,
calculé après les éventuelles pénalités, en plus des points de classement.
Les points de cadeaux affichés pendant le jeu et servant au classement ne sont
pas divisés.

Dans Snow Race, un joueur sorti de son kart est replacé dedans automatiquement.
En cas de chute, le joueur et son kart reviennent sur la dernière surface sûre
confirmée ; si le chunk est indisponible, le retour attend son chargement. Un
kart détruit est recréé lorsque possible. Ces mécanismes doivent être vérifiés
avec la physique et les callbacks du moteur Bloxd.

Les couleurs de la roulette correspondent aux intitulés du shop. Les options
et l'animation sont des réglages client à vérifier dans Bloxd. Les règles et
scores des mini-jeux viennent de `src-v2/` : dans un même monde, les clés
`cp.score`, `cp.top` et `cp.achievements` restent celles de Christmas Party.
`/cp top` et `/cp score` restent disponibles. `/cp spawn` et l'élément de
retour au spawn ne téléportent pas les participants hors d'une partie active ;
les commandes de sélection directe de jeu sont retirées.

## Classement des manches

Les joueurs éliminés restent classés derrière les survivants. Lorsque la
manche atteint la limite de temps, les survivants sont départagés ainsi :

- **Ice Floor** : hauteur au moment du classement ; idem pour les dernières
  chutes simultanées. Plus haut est mieux classé.
- **Snowball Fight** : nombre de vies, puis points de vie restants.
- **Hide & Seek** : distance tridimensionnelle au seeker le plus proche ; le
  cacheur le plus éloigné est premier. Seuls les seekers reçoivent Updraft et
  Snowdash : un cacheur capturé peut en recevoir après être devenu seeker.
- **Christmas Parkour** : plateforme la plus avancée effectivement visitée,
  puis nombre de plateformes visitées.
- **Gift Rain / Gift Factory** : score du mini-jeu, puis nombre de cadeaux
  récupérés / commandes remplies en cas d'égalité.
- **Snow Race** : finisseurs par ordre d'arrivée, puis non-finisseurs à
  égalité. La distance parcourue ne mesure pas la progression sur le circuit
  (on peut rouler en rond) ; elle ne sert donc pas au départage. Sans finisseur,
  les points de place sont partagés, sans victoire de course.
- **Present Panic** : les survivants sans le cadeau explosif sont devant son
  porteur à la fin du temps imparti.

Les égalités réelles restent partagées : une victoire d'achievement exige une
première place non partagée, ainsi qu'un tour complet en Snow Race. Si une
position nécessaire au départage ne peut pas être lue, les joueurs concernés
restent à égalité plutôt que d'inventer un classement. Si des PV sont
indisponibles en Snowball Fight, le classement utilise uniquement les vies.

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
