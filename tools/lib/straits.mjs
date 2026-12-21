// Marks land links across a narrow strait as great rivers (data/map/strait-crossings.json):
// armies may cross, slowly, and attacks across them are hard. Returns how many links it marked.
export function applyStraits(world, crossings) {
  const byId = new Map(world.provinces.map((p) => [p.id, p]));
  let marked = 0;
  const mark = (a, b) => {
    const p = byId.get(a);
    if (!p) throw new Error(`Strait crossing names province ${a}, which is not on the map`);
    if (!p.neighbours.includes(b)) throw new Error(`Strait crossing ${a}-${b}: the two provinces do not touch`);
    const at = p.rivers.find(([other]) => other === b);
    if (at) { if (at[1] === 2) return; at[1] = 2; } else p.rivers.push([b, 2]);
    p.rivers.sort((x, y) => x[0] - y[0]);
    marked++;
  };
  for (const c of crossings) for (const [a, b] of c.pairs) { mark(a, b); mark(b, a); }
  return marked;
}
