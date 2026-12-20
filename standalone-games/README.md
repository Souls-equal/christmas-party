# Jeux autonomes — chantier non terminé

Ce dossier prépare la séparation des huit jeux : Snowball Fight, Christmas
Parkour, Ice Floor, Gift Rain, Gift Factory, Hide & Seek, Snow Race et Present
Panic. Les deux versions existantes de Christmas Party ne sont pas modifiées.

**État : infrastructure préparatoire uniquement. Aucun World Code autonome
jouable n'est livré pour l'instant.** Les fichiers de `core/` et `runtime/` ne
sont pas des scripts complets : ils ne sont raccordés ni aux jeux ni à la base
de données. La persistance, l'adaptation des huit jeux et les tests de bout en
bout restent à réaliser. La rotation ne doit pas activer une map tant que son
adaptateur spécifique n'a pas validé toute sa configuration.

## Décisions de fonctionnement

- Un monde autonome par jeu, sans téléportation vers les variations des autres
  mini-jeux ; un seul jeu et son spawn par World Code.
- Participation automatique par défaut. Depuis le spawn, le joueur doit
  pouvoir choisir de rester au spawn ou de spectater la manche, puis de se
  réinscrire pour la suivante. Une arrivée pendant la manche attend la suivante.
- Rotation ordonnée parmi les maps effectivement configurées ; un départ
  échoué ne doit pas faire avancer la rotation.
- Points des manches et victoires conservés séparément par jeu ; classement et
  podium triés par points. Une première place partagée ne compte pas comme
  victoire. Aucun partage implicite avec l'ancien score global `cp.score`.

## Coordonnées et éléments à fournir, pour chaque jeu

- Le point d'arrivée au spawn et les emplacements du classement et des trois
  places du podium (ainsi que leur orientation).
- Les positions et l'orientation des trois PNJ permettant de choisir participer,
  rester au spawn ou spectater.
- Pour chaque map : nom, point(s) de départ, point de spectateur sûr, limites,
  terrain et tous les éléments propres au jeu (voir les constantes et la section
  correspondante du README principal). Les zones modifiées automatiquement
  doivent être libres ou explicitement autorisées à être écrasées.
- Les paramètres de chaque map qui diffèrent des règles existantes ; les maps
  manquantes doivent rester désactivées, pas recevoir des coordonnées inventées.

La rotation, les préférences de participation, le calcul et la conservation des
scores, le classement et les podiums doivent être testés avec les vrais World
Codes avant de considérer cette séparation comme livrée. Le chargement des
chunks, les téléportations, les interactions et le rendu doivent être vérifiés
sur Bloxd ; les tests locaux ne simulent pas le moteur.
