#!/usr/bin/env node
// Checks the data, the page wiring, JavaScript syntax and the simulation models.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { MODES, burst, rowPattern, rowAccess, BANKS, cachePattern, makeCache, cacheAccess } from "../js/sim.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = p => readFileSync(join(root, p), "utf8");
const errors = [];
const check = (ok, message) => { if (!ok) errors.push(message); };

const { eras } = JSON.parse(read("data/timeline.json"));
check(Array.isArray(eras) && eras.length >= 8, "timeline needs at least 8 eras");
for (const era of eras) {
  for (const key of ["id", "years", "title", "broke", "replaced", "cost"]) {
    check(typeof era[key] === "string" && era[key].trim(), `${era.id}: ${key} is missing`);
  }
  check(era.sources?.length && era.sources.every(s => s.label && s.url.startsWith("https://")), `${era.id}: needs https sources`);
}

const html = read("index.html");
const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));
const main = read("js/main.js");
for (const m of main.matchAll(/\$\("([\w-]+)"\)/g)) check(ids.has(m[1]), `js/main.js uses missing id ${m[1]}`);
for (const m of html.matchAll(/(?:src|href)="(?!https:|#)([^"]+)"/g)) check(existsSync(join(root, m[1])), `missing file ${m[1]}`);
check(!/<script[^>]+src="https?:/.test(html), "external scripts are not allowed");

for (const file of readdirSync(join(root, "js"))) {
  const r = spawnSync(process.execPath, ["--input-type=module", "--check"], { input: read("js/" + file), encoding: "utf8" });
  check(r.status === 0, `js/${file}: ${r.stderr}`);
}

check(MODES.map(m => burst(m).total).join() === "20,14,11,8,6.5", "burst totals changed: " + MODES.map(m => burst(m).total).join());

const rowHits = (name, policy) => {
  const open = Array(BANKS).fill(null);
  return rowPattern(name).filter(a => rowAccess(open, a, policy).kind === "hit").length;
};
check(rowHits("sequential", "open") === 28, "sequential should have 28 row hits");
check(rowHits("pingpong", "open") === 0, "same bank ping pong should never hit");
check(rowHits("twobanks", "open") === 30, "two banks should have 30 row hits");
check(rowHits("sequential", "closed") === 0, "closed page never hits");

const misses = (name, line, ways) => {
  const cache = makeCache(line, ways);
  return cachePattern(name).filter(a => !cacheAccess(cache, a).hit).length;
};
check(misses("sequential", 16, 1) === 16, "sequential misses");
check(misses("conflict", 16, 1) === 64, "direct mapped conflict should always miss");
check(misses("conflict", 16, 2) === 16, "2 way should remove the conflict");
check(misses("rows", 16, 1) === 64, "row walk misses");
check(misses("columns", 16, 1) === 256, "column walk should thrash");

if (errors.length) { console.error(errors.join("\n")); process.exit(1); }
console.log(`OK: ${eras.length} eras, page ids, syntax and simulation models checked.`);
