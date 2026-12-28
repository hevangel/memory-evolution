import {
  MODES, burst, BANKS, ROWS, rowPattern, rowAccess,
  HIT_NS, MISS_PENALTY_NS, cachePattern, makeCache, cacheAccess
} from "./sim.js";

const $ = id => document.getElementById(id);

function el(tag, text, attrs = {}) {
  const node = document.createElement(tag);
  if (text !== null && text !== undefined) node.textContent = text;
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

// ---- theme ------------------------------------------------------------------
function setTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  $("theme").textContent = theme === "dark" ? "Light theme" : "Dark theme";
  try { localStorage.setItem("me-theme", theme); } catch { /* storage may be blocked */ }
}
let saved = null;
try { saved = localStorage.getItem("me-theme"); } catch { /* storage may be blocked */ }
setTheme(saved || (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));
$("theme").addEventListener("click", () => {
  setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
});

// ---- timeline ---------------------------------------------------------------
async function timeline() {
  const list = $("eras");
  try {
    const response = await fetch("data/timeline.json");
    if (!response.ok) throw new Error("HTTP " + response.status);
    const { eras } = await response.json();
    list.textContent = "";
    for (const era of eras) {
      const item = el("li", null, { class: "era", id: "era-" + era.id });
      item.append(el("span", era.years, { class: "years" }), el("h3", era.title));
      const dl = el("dl");
      for (const [label, key] of [["What broke", "broke"], ["What replaced it", "replaced"], ["What it cost", "cost"]]) {
        const group = el("div");
        group.append(el("dt", label), el("dd", era[key]));
        dl.append(group);
      }
      const sources = el("p", "Sources: ", { class: "sources" });
      era.sources.forEach((s, i) => {
        if (i) sources.append(", ");
        sources.append(el("a", s.label, { href: s.url }));
      });
      item.append(dl, sources);
      list.append(item);
    }
  } catch (error) {
    list.textContent = "";
    list.append(el("li", "The timeline data did not load (" + error.message + "). Serve this folder over HTTP."));
  }
}

// ---- waveform ---------------------------------------------------------------
const NS = "http://www.w3.org/2000/svg";
function svg(tag, attrs, text) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

function drawWave(mode) {
  const { arrivals, total, pattern } = burst(mode);
  const left = 70, unit = 34, clocks = 21, width = left + clocks * unit + 10;
  const root = svg("svg", { viewBox: `0 0 ${width} 210`, role: "img", "aria-label": `${mode.name}: four words arrive at clocks ${arrivals.join(", ")}` });
  const x = t => left + t * unit;
  for (let t = 0; t <= clocks; t++) {
    root.append(svg("line", { class: "grid", x1: x(t), y1: 8, x2: x(t), y2: 185 }));
    if (t % 5 === 0) root.append(svg("text", { x: x(t), y: 202, "text-anchor": "middle" }, String(t)));
  }
  // Clock
  let clk = `M ${x(0)} 35`;
  for (let t = 0; t < clocks; t++) clk += ` V 15 H ${x(t + 0.5)} V 35 H ${x(t + 1)}`;
  root.append(svg("text", { x: 4, y: 30 }, "Clock"), svg("path", { class: "sig", d: clk }));

  // Row and column strobes are active low: a dip means "address taken".
  const dips = (y, label, pulses) => {
    let d = `M ${x(0)} ${y}`;
    for (const [from, to] of pulses) d += ` H ${x(from)} V ${y + 20} H ${x(to)} V ${y}`;
    d += ` H ${x(clocks)}`;
    root.append(svg("text", { x: 4, y: y + 15 }, label), svg("path", { class: "sig", d }));
  };
  const width1 = Math.max(mode.gap, 0.5);
  const clocked = mode.id === "sdram" || mode.id === "ddr";
  dips(55, "Row", mode.rowEvery
    ? arrivals.map((a, i) => [i * 5 + 0.5, a - 0.3])
    : clocked ? [[0.5, 1]] : [[0.5, total]]);
  dips(95, "Column", clocked
    ? [[2.5, 3]]
    : arrivals.map(a => [a - Math.min(2, width1) + 0.1, a - 0.1]));

  root.append(svg("text", { x: 4, y: 155 }, "Data"));
  arrivals.forEach((a, i) => {
    const w = (mode.rowEvery ? 1 : width1) * unit;
    root.append(svg("rect", { class: "data", x: x(a), y: 140, width: w - 2, height: 24 }));
    root.append(svg("text", { x: x(a) + (w - 2) / 2, y: 157, "text-anchor": "middle" }, "D" + i));
  });
  $("wave").replaceChildren(root);
  $("wave-readout").textContent = `${mode.name}: ${pattern}. Fourth word starts after ${total} clocks; the first still takes ${mode.first}.`;
}

function initWave() {
  const box = $("wave-modes");
  const buttons = MODES.map((mode, i) => {
    const button = el("button", mode.name, { type: "button", "aria-pressed": String(i === 0) });
    button.addEventListener("click", () => {
      buttons.forEach(b => b.setAttribute("aria-pressed", String(b === button)));
      drawWave(mode);
    });
    box.append(button);
    return button;
  });
  drawWave(MODES[0]);
}

// ---- row buffer -------------------------------------------------------------
function initRows() {
  let list, open, next, hits, totalNs, last;
  function draw() {
    const banks = $("banks");
    banks.replaceChildren();
    for (let b = 0; b < BANKS; b++) {
      const bank = el("div", "Bank " + b, { class: "bank" + (last && last.bank === b ? " active" : "") });
      for (let r = 0; r < ROWS; r++) {
        bank.append(el("div", "row " + r + (open[b] === r ? " (open)" : ""), open[b] === r ? { class: "open" } : {}));
      }
      banks.append(bank);
    }
    $("row-readout").textContent = next === 0
      ? `Ready: ${list.length} accesses. Press Step or Run all.`
      : `Access ${next} of ${list.length}: bank ${last.bank}, row ${last.row}, ${last.kind}, ${last.ns} ns. Row hits ${hits}/${next}. Average ${(totalNs / next).toFixed(1)} ns.`;
  }
  function reset() {
    list = rowPattern($("row-pattern").value);
    open = Array(BANKS).fill(null);
    next = 0; hits = 0; totalNs = 0; last = null;
    draw();
  }
  function advance() {
    if (next >= list.length) return;
    const access = list[next++];
    const result = rowAccess(open, access, $("row-policy").value);
    if (result.kind === "hit") hits++;
    totalNs += result.ns;
    last = { ...access, ...result };
  }
  $("row-step").addEventListener("click", () => { advance(); draw(); });
  $("row-all").addEventListener("click", () => { while (next < list.length) advance(); draw(); });
  $("row-reset").addEventListener("click", reset);
  $("row-pattern").addEventListener("change", reset);
  $("row-policy").addEventListener("change", reset);
  reset();
}

// ---- cache ------------------------------------------------------------------
function initCache() {
  let list, cache, next, hits, last;
  function draw() {
    const table = $("c-table");
    table.replaceChildren();
    const head = el("tr");
    head.append(el("th", "Set"));
    for (let w = 0; w < cache.ways; w++) head.append(el("th", "Way " + w));
    table.append(head);
    cache.sets.forEach((ways, s) => {
      const row = el("tr");
      row.append(el("th", String(s)));
      ways.forEach((entry, w) => {
        const active = last && last.set === s && last.way === w;
        const text = entry === null ? "empty" : `bytes ${entry.line * cache.lineBytes} to ${(entry.line + 1) * cache.lineBytes - 1}`;
        row.append(el("td", active ? (last.hit ? "HIT: " : "MISS: ") + text : text, active ? { class: last.hit ? "hit" : "miss" } : {}));
      });
      table.append(row);
    });
    const misses = next - hits;
    $("c-readout").textContent = next === 0
      ? `Ready: ${list.length} loads of 4 bytes. Press Step or Run all.`
      : `Load ${next} of ${list.length} (address ${last.address}): ${last.hit ? "hit" : "miss"}. Hits ${hits}, misses ${misses}. Average access time ${(HIT_NS + (misses / next) * MISS_PENALTY_NS).toFixed(1)} ns.`;
  }
  function reset() {
    list = cachePattern($("c-pattern").value);
    cache = makeCache(Number($("c-line").value), Number($("c-ways").value));
    next = 0; hits = 0; last = null;
    draw();
  }
  function advance() {
    if (next >= list.length) return;
    const address = list[next++];
    last = { address, ...cacheAccess(cache, address) };
    if (last.hit) hits++;
  }
  $("c-step").addEventListener("click", () => { advance(); draw(); });
  $("c-all").addEventListener("click", () => { while (next < list.length) advance(); draw(); });
  $("c-reset").addEventListener("click", reset);
  for (const id of ["c-pattern", "c-line", "c-ways"]) $(id).addEventListener("change", reset);
  reset();
}

initWave();
initRows();
initCache();
timeline();
