/* One ticket per voter. Random is one option in the first draw; when it wins,
 * the second draw is uniform among games, independent of the votes. */
export function drawWinner(ids, votes, rng = Math.random) {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length || ids.includes("random")) throw new TypeError("Invalid games");
  const eligible = new Set([...ids, "random"]), tickets = [];
  for (const option of votes.values()) if (eligible.has(option)) tickets.push(option);
  function pick(list) {
    const value = rng();
    if (!Number.isFinite(value) || value < 0 || value >= 1) throw new RangeError("Invalid random sample");
    return list[Math.floor(value * list.length)];
  }
  const drawn = tickets.length ? pick(tickets) : "random";
  return { drawn, winner: drawn === "random" ? pick(ids) : drawn };
}
