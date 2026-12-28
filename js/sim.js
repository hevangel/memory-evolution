// Pure simulation logic, shared by the page and tools/check.js. All models are simplified.

// Clocks until each of the four words arrives: first access, then the gap between words.
export const MODES = [
  { id: "conventional", name: "Conventional", first: 5, gap: 5, rowEvery: true },
  { id: "fpm", name: "Fast page mode", first: 5, gap: 3 },
  { id: "edo", name: "EDO", first: 5, gap: 2 },
  { id: "sdram", name: "SDRAM burst", first: 5, gap: 1 },
  { id: "ddr", name: "DDR burst", first: 5, gap: 0.5 }
];

export function burst(mode) {
  const arrivals = [0, 1, 2, 3].map(i => mode.first + i * mode.gap);
  return { arrivals, total: arrivals[3], pattern: [mode.first, mode.gap, mode.gap, mode.gap].join("-") };
}

export const BANKS = 4;
export const ROWS = 8;
export const T_NS = 15;

export function rowPattern(name) {
  const list = [];
  let seed = 7;
  for (let i = 0; i < 32; i++) {
    if (name === "sequential") list.push({ bank: Math.floor(i / 8) % BANKS, row: 0 });
    else if (name === "pingpong") list.push({ bank: 0, row: 1 + (i % 2) });
    else if (name === "twobanks") list.push({ bank: i % 2, row: 1 + (i % 2) });
    else {
      seed = (seed * 75 + 74) % 65537;
      list.push({ bank: seed % BANKS, row: Math.floor(seed / BANKS) % ROWS });
    }
  }
  return list;
}

// open: array of the open row per bank (null when closed). It is updated in place.
export function rowAccess(open, access, policy) {
  const current = open[access.bank];
  let kind = "empty";
  if (current === access.row) kind = "hit";
  else if (current !== null) kind = "conflict";
  const ns = T_NS * (kind === "hit" ? 1 : kind === "empty" ? 2 : 3);
  open[access.bank] = policy === "closed" ? null : access.row;
  return { kind, ns };
}

export const CACHE_BYTES = 256;
export const HIT_NS = 1;
export const MISS_PENALTY_NS = 50;

export function cachePattern(name) {
  const list = [];
  if (name === "sequential") for (let i = 0; i < 64; i++) list.push(i * 4);
  else if (name === "conflict") for (let i = 0; i < 32; i++) list.push(i * 4, CACHE_BYTES + i * 4);
  else for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
    list.push(name === "rows" ? (i * 16 + j) * 4 : (j * 16 + i) * 4);
  }
  return list;
}

// ways = 0 means fully associative.
export function makeCache(lineBytes, ways) {
  const lines = CACHE_BYTES / lineBytes;
  const w = ways === 0 ? lines : Math.min(ways, lines);
  return { lineBytes, ways: w, sets: Array.from({ length: lines / w }, () => Array(w).fill(null)), clock: 0 };
}

export function cacheAccess(cache, address) {
  const line = Math.floor(address / cache.lineBytes);
  const set = line % cache.sets.length;
  const ways = cache.sets[set];
  cache.clock += 1;
  let way = ways.findIndex(e => e !== null && e.line === line);
  const hit = way >= 0;
  if (!hit) {
    way = ways.indexOf(null);
    if (way < 0) way = ways.reduce((best, e, i) => (e.used < ways[best].used ? i : best), 0);
  }
  ways[way] = { line, used: cache.clock };
  return { hit, set, way };
}
