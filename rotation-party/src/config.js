/* Christmas Party — configuration du monde.
 *
 * Tout ce qui dépend du décor (où est le spawn, où sont les portails, où
 * arrive-t-on dans chaque mini-jeu) vit ici, en un seul endroit. Les
 * variations non encore implémentées gardent un point d'arrivée null.
 *
 * Rappel des règles Bloxd (vérifiées dans la doc officielle) :
 *   - un nom de variation fait 1 à 32 caractères, [A-Za-z0-9_-] ;
 *   - "default" est la variation sans nom : c'est le spawn ;
 *   - `api.getVariation()` renvoie le nom de la variation courante ;
 *   - `api.matchmakeToVariation(playerId, varname)` envoie un joueur dans
 *     une autre variation (déconnexion/reconnexion, `onPlayerJoin` refire).
 */

export const SPAWN_VARIATION = "default";
// Active play is capped below two minutes; preparation and lobby are separate.
export const ROTATION_ROUND_MS = 110_000;

/* Spawn : point d'arrivée dans la variation "default". */
export const SPAWN = {
  variation: SPAWN_VARIATION,
  title: "Spawn",
  spawn: [56.5, 140, 82.5],
};

/* Les positions sont celles des NPC dans default, dans l'ordre donné.
 * Les autres points d'arrivée et les plaques de retour restent à définir :
 * null laisse le moteur gérer l'arrivée et désactive la plaque de retour. */
export const MINIGAMES = [
  { id: "snowball_fight", variation: "snowball_fight", title: "Snowball Fight", npc: [67.5, 140, 83.5], spawn: [340, 27, 98], returnPortal: null },
  { id: "christmas_parkour", variation: "christmas_parkour", title: "Christmas Parkour", npc: [69.5, 140, 79.5], spawn: [-972, 1010, 1042], returnPortal: null },
  { id: "ice_floor", variation: "ice_floor", title: "Ice Floor", npc: [70.5, 140, 75.5], spawn: [192, 67, 72], returnPortal: null },
  { id: "gift_rain", variation: "gift_rain", title: "Gift Rain", npc: [71.5, 140, 71.5], spawn: [544, 2, 36], returnPortal: null },
  { id: "gift_factory", variation: "gift_factory", title: "Gift Factory", npc: [70.5, 140, 67.5], spawn: null, returnPortal: null },
  { id: "hide_seek", variation: "hide_seek", title: "Hide & Seek", npc: [65.5, 140, 65.5], spawn: [1122.5, 1003, 1120.5], returnPortal: null },
  { id: "snow_race", variation: "snow_race", title: "Snow Race", npc: [60.5, 140, 65.5], spawn: [-769.5, 1059, -916.5], returnPortal: null },
  { id: "present_panic", variation: "present_panic", title: "Present Panic", npc: [56.5, 140, 65.5], spawn: [474.5, 1, 21.5], returnPortal: null },
];

/* Délai anti-rebond entre deux envois d'un même joueur vers une variation :
 * `matchmakeToVariation` déconnecte/reconnecte le joueur, et une plaque
 * piétinée en boucle ne doit pas empiler les demandes. */
export const PORTAL_COOLDOWN_MS = 2000;

/* ------------------------------------------------------------------ *
 * Stockage (clés de base de données)
 *
 * Base du JOUEUR (`api.getPlayerDbValue` / `setPlayerDbValue`) : elle suit
 * le joueur d'une variation à l'autre et d'un lobby à l'autre. Clés principales :
 *   - "cp.score" : le score personnel du joueur (nombre) ;
 *   - "cp.top"   : le top 20 que le joueur transporte avec lui (chaîne
 *     JSON packée, voir `src/core/leaderboard.js`). C'est le « virus » :
 *     il voyage avec le joueur et contamine chaque lobby visité ;
 *   - "cp.achievements" : victoires par jeu et meilleur score personnel.
 *
 * Base du LOBBY (`api.getLobbyDbValue` / `setLobbyDbValue`) : elle est propre
 * à chaque lobby (donc à chaque variation) et persiste entre sessions :
 *   - "cp.top20" : le top 20 de CE lobby (même format packé) ;
 *   - "cp.pendingWins" : victoires à enregistrer en cas de panne ou départ.
 * ------------------------------------------------------------------ */

export const PLAYER_SCORE_KEY = "cp.score";
export const PLAYER_TOP_KEY = "cp.top";
export const LOBBY_TOP_KEY = "cp.top20";
