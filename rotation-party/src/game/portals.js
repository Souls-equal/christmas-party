// Logical game context only. No Bloxd variation or matchmaking is used.
let selected = "default";
export function currentVariation() { return selected; }
export function selectGame(id) { selected = id || "default"; }
