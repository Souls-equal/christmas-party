/* Christmas Party — cœur du leaderboard (fonctions pures, aucun appel à `api`).
 *
 * Une entrée du top 20 est un objet { id, name, score } :
 *   - `id`    : l'identifiant permanent du joueur (`api.getPlayerDbId`), qui
 *               ne change pas quand il quitte/revient. C'est la clé de
 *               déduplication : un même joueur ne peut pas apparaître deux
 *               fois dans le top, même s'il a changé de pseudo entre-temps ;
 *   - `name`  : le pseudo au moment de la dernière synchronisation ;
 *   - `score` : le score personnel du joueur (entier strictement positif).
 *
 * Le top est stocké en base sous forme d'une chaîne JSON compacte :
 *   [["db-abc","Alice",120],["db-def","Bob",45]]
 * (tableaux [id, name, score], triés par score décroissant, 20 maximum).
 * Le JSON évite tout problème de séparateur dans les pseudos, et c'est le
 * même choix que Golf Rush pour ses bases.
 *
 * Toutes les lectures sont tolérantes : une valeur absente, corrompue ou
 * d'un autre type renvoie une liste vide, jamais une exception — une base
 * illisible ne doit pas empêcher le monde de tourner.
 */

export const TOP_N = 20;

/** Un score valide : entier, fini, positif. Tout le reste vaut 0. */
export function normalizeScore(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.floor(n));
}

/** Un pseudo lisible : chaîne non vide, sans espaces de bord, 32 caractères max. */
export function normalizeName(value) {
  const name = String(value === undefined || value === null ? "" : value).trim();
  return name.slice(0, 32);
}

/** Une entrée valide, ou null si elle est inexploitable. */
export function normalizeEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  const id = String(entry.id === undefined || entry.id === null ? "" : entry.id);
  const name = normalizeName(entry.name);
  if (!id || !name) return null;
  return { id, name, score: normalizeScore(entry.score) };
}

/** Tri : score décroissant, puis pseudo croissant (ordre stable et lisible). */
export function sortTop(entries) {
  return entries.slice().sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.name < b.name) return -1;
    if (a.name > b.name) return 1;
    return 0;
  });
}

/**
 * Fusionne plusieurs tops en un seul : déduplication par `id` (on garde le
 * meilleur score vu pour chaque joueur), tri décroissant, 20 premiers.
 * En cas d'égalité de score pour un même `id`, la dernière liste gagne :
 * l'appelant place donc ses sources les plus fraîches en dernier (le joueur
 * lui-même passe après le lobby et après ce qu'il transporte).
 */
export function mergeTop() {
  const byId = new Map();
  for (let i = 0; i < arguments.length; i++) {
    const list = arguments[i];
    if (!Array.isArray(list)) continue;
    for (let j = 0; j < list.length; j++) {
      const entry = normalizeEntry(list[j]);
      // Zero, negative and invalid scores never occupy the leaderboard.
      if (!entry || entry.score === 0) continue;
      const existing = byId.get(entry.id);
      if (!existing || entry.score >= existing.score) byId.set(entry.id, entry);
    }
  }
  return sortTop(Array.from(byId.values())).slice(0, TOP_N);
}

/** Ajoute (ou met à jour) une entrée dans un top, sans dépasser TOP_N. */
export function upsertTop(top, entry) {
  return mergeTop(Array.isArray(top) ? top : [], entry ? [entry] : []);
}

/** Range d'un joueur dans un top (1 = premier), ou 0 s'il n'y figure pas. */
export function rankOf(top, id) {
  if (!Array.isArray(top)) return 0;
  for (let i = 0; i < top.length; i++) {
    if (top[i] && top[i].id === id) return i + 1;
  }
  return 0;
}

/** Top -> chaîne stockable en base (JSON compact). */
export function packTop(top) {
  const clean = mergeTop(Array.isArray(top) ? top : []);
  return JSON.stringify(clean.map((e) => [e.id, e.name, e.score]));
}

/** Chaîne de base -> top. Toute valeur inexploitable donne []. */
export function unpackTop(raw) {
  if (raw === null || raw === undefined || raw === "") return [];
  let parsed = null;
  try {
    parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch (_) {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const entries = [];
  for (let i = 0; i < parsed.length; i++) {
    const row = parsed[i];
    if (Array.isArray(row)) entries.push(normalizeEntry({ id: row[0], name: row[1], score: row[2] }));
    else entries.push(normalizeEntry(row));
  }
  return mergeTop(entries);
}
