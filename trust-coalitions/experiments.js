// Runs the sweeps behind the tables in README.md, spread over all CPU cores.
//   node experiments.js            12 seeds, 400 rounds each, about a minute on 4 cores
//   node experiments.js 5 200      fewer seeds and rounds, for a quick look
"use strict";
const os = require("os");
const { Worker, isMainThread, parentPort } = require("worker_threads");
const { Sim, measure } = require("./sim.js");

const TAIL = 100; // rounds at the end over which activity is averaged

// Every sweep but the last two uses depth 1, as in the paper.
const BASE = { depth: 1 };
const CAPS = { "depth 1": { depth: 1 }, "depth 2": { depth: 2 }, "depth 3": { depth: 3 },
  "infinite, echo limit 0.5": { echoLimit: 0.5 }, "infinite, echo limit 0.9 (default)": {},
  "infinite, echo limit 0.99": { echoLimit: 0.99 }, "infinite, plain inverse": { echoLimit: Infinity } };

// Each row is [label, options, options to switch to after camps had time to form].
const SWEEPS = {
  "How fast feelings fade": [0.02, 0.05, 0.08, 0.1, 0.12, 0.2].map((forgetting) => [String(forgetting), { forgetting }]),
  "Same, but raised only after 200 rounds at the default": [0.1, 0.12, 0.2, 0.4].map((forgetting) => [String(forgetting), {}, { forgetting }]),
  "Judging others by what they do to third parties": [0, 0.1, 0.25, 0.5, 1].map((solidarity) => [String(solidarity), { solidarity }]),
  "Least a player can care about themselves": [0, 0.1, 0.2, 0.4, 0.6].map((selfFloor) => [String(selfFloor), { selfFloor }]),
  "Taking a mechanism away": [
    ["nothing removed", {}],
    ["no random gifts", { explore: 0 }],
    ["no joining fights", { joining: false }],
    ["no joining, no third-party judging", { joining: false, solidarity: 0 }],
    ["no joining fights, learning doubled", { joining: false, learning: 0.1 }],
    ["no third-party judging, learning doubled", { solidarity: 0, learning: 0.1 }],
    ["neither, learning doubled", { joining: false, solidarity: 0, learning: 0.1 }],
    ["neither, learning ten times higher", { joining: false, solidarity: 0, learning: 0.5 }],
    ["coefficients never change", { learning: 0 }],
  ],
  "Number of players": [8, 16, 24, 40].map((n) => [String(n), { n }]),
  "Depth of caring": Object.entries(CAPS).map(([label, o]) => [label, { depth: Infinity, ...o }]),
  "How fast feelings fade, at infinite depth": [0.02, 0.05, 0.08, 0.1, 0.12].map((forgetting) => [String(forgetting), { depth: Infinity, forgetting }]),
};

function trial({ options, then, seed, rounds }) {
  const sim = new Sim({ ...BASE, ...options, seed });
  if (then) { sim.run(200); Object.assign(sim.p, then); }
  sim.run(rounds - TAIL);
  let gifts = 0, raids = 0, wealth = 0, wellbeing = 0;
  for (let t = 0; t < TAIL; t++) {
    for (const e of sim.step()) if (e.type === "raid") raids++; else gifts++;
    const m = measure(sim);
    wealth += m.wealth / TAIL;
    wellbeing += m.wellbeing / TAIL;
  }
  const m = measure(sim), turns = TAIL * sim.p.n;
  return { camps: m.largest + m.second > 0.9 && m.second >= 0.25 && m.balance > 0.5 ? 1 : 0, self: m.self, friends: m.friends,
    enemies: m.enemies, balance: m.balance, wealth, gifts: gifts / turns, raids: raids / turns };
}

if (!isMainThread) {
  parentPort.on("message", (job) => parentPort.postMessage({ id: job.id, result: trial(job) }));
} else {
  const seeds = Number(process.argv[2] || 12), rounds = Number(process.argv[3] || 400);
  const jobs = [], results = [];
  for (const rows of Object.values(SWEEPS)) {
    for (const [, options, then] of rows) {
      for (let seed = 1; seed <= seeds; seed++) jobs.push({ id: jobs.length, options, then, seed, rounds });
    }
  }
  let next = 0, done = 0;
  const report = () => {
    let id = 0;
    for (const [title, rows] of Object.entries(SWEEPS)) {
      console.log(`\n### ${title}\n`);
      console.log("| Setting | Runs ending in two camps | Self-care | Friends | Enemies | Balance | Resources | Turns spent giving | Turns spent raiding |");
      console.log("|---|---|---|---|---|---|---|---|---|");
      for (const [label] of rows) {
        const batch = results.slice(id, (id += seeds));
        const mean = (k) => batch.reduce((s, r) => s + r[k], 0) / seeds;
        const pct = (k) => `${Math.round(100 * mean(k))}%`;
        console.log(`| ${label} | ${batch.reduce((s, r) => s + r.camps, 0)}/${seeds} | ${mean("self").toFixed(2)} | ${mean("friends").toFixed(1)} | ${mean("enemies").toFixed(1)} | ${mean("balance").toFixed(2)} | ${mean("wealth").toFixed(1)} | ${pct("gifts")} | ${pct("raids")} |`);
      }
    }
  };
  for (let w = 0; w < Math.max(1, os.availableParallelism()); w++) {
    const worker = new Worker(__filename);
    const feed = () => { if (next < jobs.length) worker.postMessage(jobs[next++]); else worker.terminate(); };
    worker.on("message", ({ id, result }) => {
      results[id] = result;
      if (++done === jobs.length) report();
      feed();
    });
    worker.on("error", (e) => { throw e; });
    feed();
  }
}
