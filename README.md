# memory-evolution
How computer memory evoluted

An interactive static tutorial: core memory, caches, DRAM, FPM and EDO, SDRAM, the memory wall, DDR and HBM. Each entry says what broke, what replaced it and what it cost. It covers the memory devices; the wire protocols are in [Bus Evolution](https://hevangel.github.io/bus-evolution/).

## Interactive labs

- DRAM timing waveform for conventional, fast page mode, EDO, SDRAM and DDR reads
- Row buffer simulator with open and closed page policies
- Cache simulator with line size and associativity controls

All three are simplified models and say so on the page.

## Running locally

No build step. The timeline is loaded with `fetch`, so serve the folder:

```bash
python -m http.server 8000
```

## Checking

```bash
node tools/check.js
```

Facts live in `data/timeline.json` with their sources.
