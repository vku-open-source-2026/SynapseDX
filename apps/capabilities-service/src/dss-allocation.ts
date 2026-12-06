// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC

/** Seeded GRASP with capacity-preserving moves. Each restart constructs a
 * feasible assignment from a restricted candidate list, then improves it
 * with relocations. The best candidate is retained for repeatable review. */
export function graspAssignment(
  priorities: number[], capacity: number[], eligible: number[][], cost: number[][], seed: number,
): number[] {
  let rng = seed >>> 0;
  const random = () => {
    rng = (Math.imul(1664525, rng) + 1013904223) >>> 0;
    return rng / 4294967296;
  };
  const indexes = priorities.map((_, index) => index);
  const iterations = 24;
  let best: number[] = [];
  let bestCount = -1;
  let bestPriority = -1;
  let bestCost = Infinity;
  let bestLoad = Infinity;
  for (let attempt = 0; attempt < iterations; attempt++) {
    const jitter = indexes.map(() => attempt === 0 ? 0 : random());
    const order = indexes.slice().sort((a, b) =>
      (eligible[a].length - eligible[b].length) + (jitter[a] - jitter[b]) * 2 ||
      priorities[b] - priorities[a] || a - b);
    const assigned = indexes.map(() => -1);
    const used = capacity.map(() => 0);
    const compare = (demand: number, a: number, b: number) =>
      cost[demand][a] - cost[demand][b] || used[a] - used[b] || a - b;
    for (const demand of order) {
      const candidates = eligible[demand].filter(resource => used[resource] < capacity[resource])
        .sort((a, b) => compare(demand, a, b));
      if (!candidates.length) continue;
      const candidate = candidates[attempt === 0 ? 0 : Math.floor(random() * Math.min(candidates.length, 3))];
      assigned[demand] = candidate;
      used[candidate]++;
    }
    const occupants = capacity.map(() => new Set<number>());
    for (const demand of indexes) {
      if (assigned[demand] !== -1) occupants[assigned[demand]].add(demand);
    }
    const relocate = (demand: number, next: number) => {
      const prior = assigned[demand];
      if (prior !== -1) {
        used[prior]--;
        occupants[prior].delete(demand);
      }
      assigned[demand] = next;
      if (next !== -1) {
        used[next]++;
        occupants[next].add(demand);
      }
    };
    const bestSpare = (demand: number, except: number) => {
      let best = -1;
      for (const resource of eligible[demand]) {
        if (resource === except || used[resource] >= capacity[resource]) continue;
        if (best < 0 || compare(demand, resource, best) < 0) best = resource;
      }
      return best;
    };

    for (const demand of order) {
      if (assigned[demand] !== -1) continue;
      const spare = bestSpare(demand, -1);
      if (spare !== -1) {
        relocate(demand, spare);
        continue;
      }
      if (!used.some((count, resource) => count < capacity[resource])) break;
      const moves = indexes.map(other => assigned[other] === -1 ? -1 : bestSpare(other, assigned[other]));
      for (const target of eligible[demand]) {
        const incumbent = [...occupants[target]].find(other => moves[other] !== -1);
        if (incumbent === undefined) continue;
        relocate(incumbent, moves[incumbent]);
        relocate(demand, target);
        break;
      }
    }
    for (const demand of order) {
      const current = assigned[demand];
      if (current !== -1) {
        const spare = bestSpare(demand, current);
        if (spare !== -1 && (cost[demand][spare] < cost[demand][current] ||
            (cost[demand][spare] === cost[demand][current] && used[current] > used[spare] + 1))) {
          relocate(demand, spare);
        }
        continue;
      }
      const incumbent = order.find(other => assigned[other] !== -1 && priorities[other] < priorities[demand] &&
        cost[demand][assigned[other]] >= 0);
      if (incumbent === undefined) continue;
      const target = assigned[incumbent];
      relocate(incumbent, -1);
      relocate(demand, target);
    }
    let count = 0;
    let priority = 0;
    let total = 0;
    for (const demand of indexes) {
      if (assigned[demand] === -1) continue;
      count++;
      priority += priorities[demand];
      total += cost[demand][assigned[demand]];
    }
    const load = used.reduce((sum, value) => sum + value * value, 0);
    if (count > bestCount || (count === bestCount && (priority > bestPriority ||
        (priority === bestPriority && (total < bestCost || (total === bestCost && load < bestLoad)))))) {
      best = assigned;
      bestCount = count;
      bestPriority = priority;
      bestCost = total;
      bestLoad = load;
    }
  }
  return best;
}
