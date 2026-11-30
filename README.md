# Christmas Party

Un spawn, des portails, des mini-jeux — et un classement qui voyage tout seul
d'un lobby à l'autre, porté par les joueurs eux-mêmes.

Ce dépôt contient le **backend** du jeu pour Bloxd.io (World Code) : le
système de portails par variations et le leaderboard « virus-like ». Pas de
mini-jeux, pas de panneau de classement stylé pour l'instant : que du concret
et testé.

## Reformulation du concept

Voici le concept, reformulé pour vérifier qu'on est d'accord :

1. **Un spawn, des portails.** Tous les joueurs arrivent dans le spawn
   (variation `default`). Des plaques au sol — les portails — envoient chacun
   vers un mini-jeu. Chaque mini-jeu est sa propre variation Bloxd : les
   joueurs qui veulent jouer au même mini-jeu s'y retrouvent, sans voir les
   autres.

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
   - avant de prendre un portail, le joueur resynchronise une dernière fois :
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
                          plaques de portails, clés de base. Les coordonnées
                          des portails et mini-jeux restent à régler.
  core/
    leaderboard.js        Fonctions pures du top 20 (fusion, tri, pack/unpack).
    portals.js            Fonctions pures : quelle plaque, quel mini-jeu,
                          quel point d'arrivée.
  game/
    virus.js              La synchronisation virus-like (parle à `api`).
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
ChristmasParty.enter(playerId, "golf")   // envoie dans un mini-jeu
ChristmasParty.enterSpawn(playerId)      // retour au spawn
ChristmasParty.addScore(playerId, 10)    // ajoute des points (+ resync virus)
ChristmasParty.setScore(playerId, 120)   // définit le score (+ resync virus)
ChristmasParty.getScore(playerId)        // score personnel
ChristmasParty.sync(playerId)            // resynchronise, renvoie le top 20
ChristmasParty.top(playerId)             // resynchronise et affiche le top 20
ChristmasParty.currentVariation()        // "default", "golf", ...
```

## Commandes de test

```
/cp spawn       retour au spawn
/cp <mini-jeu>  envoi dans un mini-jeu (ex. /cp golf)
/cp top         resynchronise et affiche le top 20
/cp score       affiche son score et sa place
```

## Mettre en jeu

1. Construire le décor : un spawn, une plaque par portail dans le spawn, une
   plaque de retour par mini-jeu, et activer les **variations** du monde
   (une par mini-jeu, avec les noms déclarés dans `src/config.js`).
2. Régler les coordonnées provisoires dans `src/config.js` (plaques et
   arrivées des mini-jeux). L'arrivée au spawn est `[56.5, 140, 82.5]`.
3. `npm run build`, puis coller `world-code/worldCode.js` dans le World Code
   (F8) du monde.

Le spawn est la variation `default` : c'est celle que les joueurs rejoignent
directement à la connexion, sans aucun envoi. Les portails ne servent qu'à
aller de `default` vers un mini-jeu, et à revenir.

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
`playerCommand`.
