/* Christmas Party — configuration du monde.
 *
 * Tout ce qui dépend du décor (où est le spawn, où sont les portails, où
 * arrive-t-on dans chaque mini-jeu) vit ici, en un seul endroit. Les
 * coordonnées ci-dessous sont des PLACEHOLDERS : elles sont cohérentes entre
 * elles (les tests les utilisent), mais elles ne correspondent à aucun décor
 * réel. À régler dans l'éditeur Bloxd une fois le spawn construit, sans
 * toucher au reste du code.
 *
 * Rappel des règles Bloxd (vérifiées dans la doc officielle) :
 *   - un nom de variation fait 1 à 32 caractères, [A-Za-z0-9_-] ;
 *   - "default" est la variation sans nom : c'est le spawn ;
 *   - `api.getVariation()` renvoie le nom de la variation courante ;
 *   - `api.matchmakeToVariation(playerId, varname)` envoie un joueur dans
 *     une autre variation (déconnexion/reconnexion, `onPlayerJoin` refire).
 */

export const SPAWN_VARIATION = "default";

/* Spawn : point d'arrivée dans la variation "default". */
export const SPAWN = {
  variation: SPAWN_VARIATION,
  title: "Spawn",
  /* TODO décor : position d'arrivée au spawn. */
  spawn: [0.5, 20, 0.5],
};

/* Les mini-jeux. `id` sert aux commandes (`/cp golf`) et à l'API publique ;
 * `variation` est le nom de la variation Bloxd du mini-jeu ; `spawn` est le
 * point d'arrivée dans cette variation ; `portal` est la plaque (boîte
 * englobante, bornes incluses) placée DANS LE SPAWN qui envoie vers ce
 * mini-jeu ; `returnPortal` est la plaque placée DANS LA VARIATION DU
 * MINI-JEU qui renvoie au spawn (null = pas de plaque de retour, la commande
 * `/cp spawn` reste disponible).
 *
 * Les trois mini-jeux ci-dessous sont des exemples branchés sur les jeux
 * existants du propriétaire (Golf Rush, Dungeon Break, Block Pirate) :
 * renommer `id`/`variation` ici suffit pour brancher d'autres mini-jeux.
 */
export const MINIGAMES = [
  {
    id: "golf",
    variation: "golf",
    title: "Golf",
    /* TODO décor : arrivée dans la variation "golf". */
    spawn: [0.5, 20, 0.5],
    /* TODO décor : plaque du portail dans le spawn. */
    portal: { min: [-8, 19, -2], max: [-6, 21, 2] },
    /* TODO décor : plaque de retour dans la variation "golf". */
    returnPortal: { min: [6, 19, -2], max: [8, 21, 2] },
  },
  {
    id: "dungeon",
    variation: "dungeon",
    title: "Dungeon",
    /* TODO décor : arrivée dans la variation "dungeon". */
    spawn: [0.5, 20, 0.5],
    /* TODO décor : plaque du portail dans le spawn. */
    portal: { min: [-2, 19, -2], max: [0, 21, 2] },
    /* TODO décor : plaque de retour dans la variation "dungeon". */
    returnPortal: { min: [6, 19, -2], max: [8, 21, 2] },
  },
  {
    id: "pirate",
    variation: "pirate",
    title: "Pirate",
    /* TODO décor : arrivée dans la variation "pirate". */
    spawn: [0.5, 20, 0.5],
    /* TODO décor : plaque du portail dans le spawn. */
    portal: { min: [4, 19, -2], max: [6, 21, 2] },
    /* TODO décor : plaque de retour dans la variation "pirate". */
    returnPortal: { min: [6, 19, -2], max: [8, 21, 2] },
  },
];

/* Délai anti-rebond entre deux envois d'un même joueur vers une variation :
 * `matchmakeToVariation` déconnecte/reconnecte le joueur, et une plaque
 * piétinée en boucle ne doit pas empiler les demandes. */
export const PORTAL_COOLDOWN_MS = 2000;

/* ------------------------------------------------------------------ *
 * Stockage (clés de base de données)
 *
 * Base du JOUEUR (`api.getPlayerDbValue` / `setPlayerDbValue`) : elle suit
 * le joueur d'une variation à l'autre et d'un lobby à l'autre. Deux clés :
 *   - "cp.score" : le score personnel du joueur (nombre). C'est la seule
 *     valeur personnelle du jeu ;
 *   - "cp.top"   : le top 20 que le joueur transporte avec lui (chaîne
 *     JSON packée, voir `src/core/leaderboard.js`). C'est le « virus » :
 *     il voyage avec le joueur et contamine chaque lobby visité.
 *
 * Base du LOBBY (`api.getLobbyDbValue` / `setLobbyDbValue`) : elle est propre
 * à chaque lobby (donc à chaque variation) et persiste entre sessions :
 *   - "cp.top20" : le top 20 de CE lobby (même format packé).
 * ------------------------------------------------------------------ */

export const PLAYER_SCORE_KEY = "cp.score";
export const PLAYER_TOP_KEY = "cp.top";
export const LOBBY_TOP_KEY = "cp.top20";
