/* Shared festive palette and Bloxd CustomTextStyling builders.
 * Only documented CSS colors, StyledText and built-in icons are used. */
export const C = {
  gold: "#FFD76A",
  ice: "#A4EBFF",
  mint: "#A9F3C7",
  snow: "#F4FAFF",
  muted: "#C6DFE9",
  coral: "#FF8B91",
  silver: "#DDE8F2",
  bronze: "#FFC493",
  seeker: "red",
  hider: "lightblue",
};
export function text(str, color = C.snow, bold = false) {
  return { str: String(str), style: bold ? { color, fontWeight: "bold" } : { color } };
}
export function icon(name, color = C.gold) { return { icon: name, style: { color } }; }
export function title(name, symbol) {
  return [icon(symbol), text("  " + name + "\n", C.gold, true), text("────────────\n", C.ice)];
}
export function notice(symbol, label, message, color = C.ice) {
  return [icon(symbol, color), text("  " + label + "  ", color, true), text(message, C.snow)];
}
