# Christmas Party

Un spawn, des NPC, des mini-jeux — et un classement qui voyage tout seul
d'un lobby à l'autre, porté par les joueurs eux-mêmes.

Ce dépôt contient le **backend** du jeu pour Bloxd.io (World Code) : le
système de sélection par NPC et variations, le leaderboard « virus-like »
et les mini-jeux Hide & Seek et Snowball Fight.

## Reformulation du concept

Voici le concept, reformulé pour vérifier qu'on est d'accord :

1. **Un spawn, des NPC.** Tous les joueurs arrivent dans `default` en
   `[56.5, 140, 82.5]`. Un clic sur un NPC envoie vers la variation du
   mini-jeu choisi. Hide & Seek et Snowball Fight sont implémentés.

2. **Un seul score par joueur.** Chaque joueur n'a qu'une valeur personnelle
   sauvegardée : son score (`playerDbValue`, clé `cp.score`).

3. **Le classement voyage avec les joueurs (le « virus »).** Il n'y a pas de
   serveur central de classement. À la place :
   - chaque joueur transporte le top 20 qu'il connaît dans sa base
     (`playerDbValue`, clé `cp.top`) ;
   - chaque lobby garde son propre top 20 (`lobbyDbValue`, clé `cp.top20`) ;
   - à chaque arrivée dans un lobby, le joueur fusionne le top du lobby, le
     top qu'il transporte et son propre score, puis réécrit le résultat aux
     deux endroits. Le lobby est « contaminé », et le joueur repart avec la
     version la plus fraîche ;
   - avant de rejoindre un mini-jeu, le joueur resynchronise une dernière fois :
     il apporte le top du spawn dans le lobby du mini-jeu.

   Résultat : les champions d'un lobby se répandent dans tous les lobbies
   visités par les joueurs, sans qu'aucune donnée centrale ne soit nécessaire.
   C'est indispensable parce que la base du lobby est propre à chaque lobby
   (chaque variation a la sienne), alors que la base du joueur est partagée
   entre toutes les variations du jeu : le joueur est le seul pont.

4. **À l'arrivée, on voit le top 20.** Quand un joueur entre dans un lobby
   (spawn ou mini-jeu), le top 20 fusionné lui est affiché.

## Architecture

```
src/
  config.js               Tout ce qui dépend du décor : spawn, mini-jeux,
                          positions des NPC et clés de base.
  core/
    leaderboard.js        Fonctions pures du top 20 (fusion, tri, pack/unpack).
    portals.js            Fonctions pures : quelle plaque, quel mini-jeu,
                          quel point d'arrivée.
  game/
    virus.js              La synchronisation virus-like (parle à `api`).
    npcs.js               Création et interaction des six NPC.
    hideSeek.js           Manches, rôles, objets et révélations.
    snowballFight.js      Manches, vies et spectateurs de Snowball Fight.
    portals.js            Les envois vers les variations (parle à `api`).
    commands.js           Les commandes de test `/cp ...`.
  worldCode.js            Point d'entrée : les callbacks du moteur.
tools/build-world-code.mjs  Assemble `src/` en `world-code/worldCode.js`.
world-code/worldCode.js     Le fichier à coller dans Bloxd (F8). Généré, ne
                          jamais l'éditer à la main.
tests/                    Tests unitaires + bout en bout du bundle (vm).
```

## API publique (Code Blocks et futurs mini-jeux)

```js
ChristmasParty.enter(playerId, "snowball_fight")   // envoie dans un mini-jeu
ChristmasParty.enterSpawn(playerId)      // retour au spawn
ChristmasParty.addScore(playerId, 10)    // ajoute des points (+ resync virus)
ChristmasParty.setScore(playerId, 120)   // définit le score (+ resync virus)
ChristmasParty.getScore(playerId)        // score personnel
ChristmasParty.sync(playerId)            // resynchronise, renvoie le top 20
ChristmasParty.top(playerId)             // resynchronise et affiche le top 20
ChristmasParty.currentVariation()        // "default", "snowball_fight", ...
```

## Commandes de test

```
/cp spawn       retour au spawn
/cp <mini-jeu>  envoi dans un mini-jeu (ex. /cp snowball_fight)
/cp top         resynchronise et affiche le top 20
/cp score       affiche son score et sa place
```

## Mettre en jeu

Les NPC sont créés dans `default` aux coordonnées fournies. Leur nom et leur
variation sont configurés dans `src/config.js` :

| Mini-jeu | ID / variation |
| --- | --- |
| Snowball Fight | `snowball_fight` |
| Christmas Parkour | `christmas_parkour` |
| Ice Floor | `ice_floor` |
| Gift Rain | `gift_rain` |
| Gift Factory | `gift_factory` |
| Hide & Seek | `hide_seek` |

### Snowball Fight

Spawn `[-878, 1052, 1057]`, mode `survivaladventure`. Chaque combattant
reçoit un Snowball Launcher (tirs illimités) et les dégâts des boules sont
triplés. Dès deux joueurs, la manche démarre après 30 secondes. Chaque mort
par boule coûte une vie sur trois ; les autres morts ne retirent pas de vie.
Après la troisième, le joueur devient spectateur ; le dernier joueur encore
en lice gagne. Les arrivées tardives attendent la prochaine manche en
spectateur. Les joueurs réapparaissent automatiquement au spawn ; les vies et
l'équipement sont réinitialisés au début de la manche suivante. Une sidebar
minimale montre les vies ou le statut spectateur. Le classement n'est pas
modifié tant qu'aucun barème n'est défini.

Le lanceur et l'identification exacte de ses projectiles dans les callbacks,
le respawn automatique et la caméra spectateur restent à vérifier en jeu.

### Hide & Seek

Arrivée en `[1130, 1028, 1097]`. Dès deux joueurs : 30 secondes d'attente,
puis tous sont téléportés au canapé et voient leur rôle pendant 4 secondes :
Seeker en rouge, Hider en bleu clair. Le Seeker est immobilisé et aveuglé
pendant 10 secondes ; aucune capture n'est possible pendant ce délai pour
laisser les Hiders se cacher. La manche dure 8 minutes maximum. Tous les
Hiders à 5 blocs ou moins d'un Seeker sont automatiquement convertis et
renvoyés au canapé ; le clic proche et le contact restent possibles. Les
arrivées en cours sont Seekers ; tous les Hiders trouvés ou la fin du temps
terminent la manche. Les Seekers ont un nametag rouge ; ceux des Hiders et
des joueurs en attente sont masqués. La sidebar indique le camp. Les Hiders
voient en permanence un marqueur pour chaque Seeker. Toutes les minutes, les
Seekers voient les Hiders pendant 4 secondes, sans distance ; chaque Hider
est averti. Les objets arrivent selon les intervalles de chaque rôle. Une
nouvelle manche suit l'attente.

Dans Hide & Seek et les autres variations hors Snowball Fight, les joueurs sont
en `peacefuladventure`. L'inventaire complet est fermé partout (la barre
d'objets reste utilisable). Les autres mini-jeux n'ont pas
encore de point d'arrivée ni de règles. `/cp spawn` permet le retour. Aucun
point n'est attribué tant que le barème n'a pas été défini. L'inventaire est
vidé à chaque arrivée dans un lobby, notamment après un changement de
variation ; il n'est pas vidé à la fin d'une manche.

Lancer `npm run build`, puis coller `world-code/worldCode.js` dans le World Code
(F8). La création, le ciblage et le maintien des NPC doivent être vérifiés en jeu.

## Développement

```sh
npm install
npm run build   # régénère world-code/worldCode.js
npm run check   # vérifie que le bundle est à jour + syntaxe de src/
npm test        # tests unitaires et bout en bout
```

## API Bloxd utilisées (vérifiées dans la doc officielle)

| Appel | Rôle |
|---|---|
| `api.getVariation()` | variation courante (`"default"` = spawn) |
| `api.matchmakeToVariation(playerId, varname)` | envoi vers une variation |
| `api.getPlayerDbValue` / `setPlayerDbValue` | score + top transporté |
| `api.getLobbyDbValue` / `setLobbyDbValue` | top 20 du lobby |
| `api.getPlayerDbId(playerId)` | identifiant permanent (clé du top) |
| `api.getEntityName(playerId)` | pseudo affiché dans le top |
| `api.setPosition` | point d'arrivée dans la variation |
| `api.setClientOption(playerId, "customVariationTitle", …)` | titre de la variation |
| `api.sendMessage` | affichage du top en texte brut |

Callbacks : `tick`, `onPlayerJoin`, `onPlayerLeave`, `onBlockStandStart`,
`onPlayerClick`, `onEntityCollision`, `onPlayerDamagingMob`, `playerCommand`.

NPC : `api.attemptSpawnMob`, `api.getMobIds`, `api.getEntityType`,
`api.getEntityName`, `api.getPosition`, `api.setMobAiState`.

Snowball Fight : `api.setPlayerGamemode`, `api.giveItem`, `api.isAlive`,
`api.setHealth`, `api.setClientOption` et `api.setTargetedPlayerSettingForEveryone`.

Hide & Seek : `api.setPlayerGamemode`, `api.giveItem`, `api.getPosition`,
`api.setDirectionArrow`, `api.clearDirectionArrow`, `api.applyEffect`,
`api.removeEffect`, les client options `speedMultiplier`, `jumpAmount`,
`middleTextUpper` et `RightInfoText`.
