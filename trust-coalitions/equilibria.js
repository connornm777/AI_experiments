// Checks the equilibrium claims in paper/equilibria.tex against the simulation.
//   node equilibria.js            all checks, spread over all CPU cores
//   node equilibria.js 4          fewer seeds, for a quick look
"use strict";
const os = require("os");
const { Worker, isMainThread, parentPort } = require("worker_threads");
const { Sim, measure } = require("./sim.js");

// Start from a planted pattern: camps of the given sizes, all other pairs hostile.
function plant(sim, sizes) {
  const camp = sizes.flatMap((size, k) => Array(size).fill(k)), b = 1 / Math.sqrt(camp.length);
  sim.c = camp.map((x) => Float64Array.from(camp, (y) => (x === y ? b : -b)));
  sim.W = null;
  return camp;
}

function trial({ options, sizes, rounds, seed, then }) {
  const sim = new Sim({ depth: 1, ...options, seed }) /* the paper's main setting */;
  if (sizes) plant(sim, sizes);
  if (then) { sim.run(200); Object.assign(sim.p, then); }
  const half = Math.floor(rounds / 2);
  sim.run(rounds - half);
  const before = sim.c.map((row) => row.map(Math.sign));
  let raids = 0, inside = 0, effect = 0, joined = 0;
  const raidEffect = sim.raidEffect;
  const act = sim.act.bind(sim);
  sim.act = (i) => { // read each raid's effect from the state just before it
    const r = Float64Array.from(sim.r), c = sim.c.map((row) => Float64Array.from(row)), k = sim.events.length;
    act(i);
    const e = sim.events[k];
    if (!e || e.type !== "raid") return;
    const now = sim.r; sim.r = r;
    const x = raidEffect.call(sim, e.from, e.to);
    sim.r = now;
    raids++;
    joined += (e.attack.length + e.defend.length) / sim.p.n;
    effect += x[e.from] - x[e.to]; // g + l
    if (c[e.from][e.to] > 0) inside++;
  };
  sim.run(half);
  const m = measure(sim), n = sim.p.n;
  let flips = 0;
  sim.c.forEach((row, i) => row.forEach((x, j) => { if (Math.sign(x) !== before[i][j]) flips++; }));
  let positive = 0;
  sim.c.forEach((row, i) => row.forEach((x, j) => { if (i !== j && x > 0) positive++; }));
  return { two: m.largest + m.second > 0.9 && m.balance > 0.5 && m.second > 0 ? 1 : 0, one: m.largest === 1 ? 1 : 0,
    egoist: m.self > 0.9 ? 1 : 0, largest: m.largest * n, second: m.second * n, self: m.self, balance: m.balance,
    raids: raids / half, gl: raids ? effect / raids : 0, joined: raids ? joined / raids : 0,
    predicted: raids && sim.p.solidarity ? -Math.log(1 - sim.p.forgetting) / (sim.p.learning * sim.p.solidarity * (effect / raids)) : 0,
    inside: raids ? inside / raids : 0, flips: flips / (n * (n - 1)), positive };
}

const range = (xs, f) => xs.map(f);
const CHECKS = {
  "Planted patterns at the default settings": [[24], [23, 1], [22, 2], [18, 6], [12, 12], [8, 8, 8], [6, 6, 6, 6], [12, 6, 6]]
    .map((sizes) => [sizes.join("+"), { options: {}, sizes, rounds: 400 }]),
  "Planted patterns, fast forgetting (0.12)": [[24], [22, 2], [18, 6], [12, 12], [8, 8, 8]]
    .map((sizes) => [sizes.join("+"), { options: { forgetting: 0.12 }, sizes, rounds: 400 }]),
  "Everyone friends at the start, slow forgetting": range([0, 0.002, 0.005, 0.01, 0.02], (forgetting) => [String(forgetting), { options: { forgetting }, sizes: [24], rounds: 1000 }]),
  "Raids needed to hold camps together": [
    ...range([0.01, 0.02, 0.05, 0.08, 0.12, 0.2, 0.3], (forgetting) => ({ forgetting })),
    ...range([0.1, 0.25, 1], (solidarity) => ({ solidarity })), ...range([0.025, 0.1, 0.2], (learning) => ({ learning })),
    ...range([8, 16, 32, 40], (n) => ({ n }))].map((then) => [JSON.stringify(then), then.n
    ? { options: then, rounds: 400, sizes: [then.n / 2, then.n / 2] } : { options: {}, then, rounds: 400, sizes: [12, 12] }]),
  "When do camps dissolve?": range([0.36, 0.4, 0.42, 0.44, 0.46, 0.5, 0.6, 0.8], (forgetting) => [String(forgetting), { options: { forgetting }, sizes: [12, 12], rounds: 400 }]),
  "Neither joining nor solidarity, no random gifts": range([0.05, 0.5], (learning) => [`learning ${learning}`,
    { options: { learning, joining: false, solidarity: 0, explore: 0 }, rounds: 400 }]),
  "Leaving egoism with joining off": [0.05, 0.1, 0.2].flatMap((learning) => [0.25, 0.5, 0.75, 1, 1.5, 2, 3].map((q) =>
    [`learning ${learning}, forgetting ${(q * learning).toFixed(4)}`, { options: { learning, forgetting: q * learning, joining: false }, rounds: 800 }])),
  "Leaving egoism with joining on": [0.05, 0.1, 0.2].flatMap((learning) => [1, 1.5, 2, 2.5, 3].map((q) =>
    [`learning ${learning}, forgetting ${(q * learning).toFixed(4)}`, { options: { learning, forgetting: q * learning }, rounds: 800 }])),
};

if (!isMainThread) {
  parentPort.on("message", (job) => parentPort.postMessage({ id: job.id, result: trial(job) }));
} else {
  const seeds = Number(process.argv[2] || 8), jobs = [], results = [];
  for (const rows of Object.values(CHECKS)) for (const [, job] of rows) for (let seed = 1; seed <= seeds; seed++) jobs.push({ ...job, seed, id: jobs.length });
  let next = 0, done = 0;
  const report = () => {
    let id = 0;
    for (const [title, rows] of Object.entries(CHECKS)) {
      console.log(`\n### ${title}\n\n| Setting | Two camps | One camp | Egoists | Largest | Second | Self | Balance | Raids/round | Predicted | g+l | Taking part | In-camp raids | Signs changed in second half | Positive ties |\n|${"---|".repeat(15)}`);
      for (const [label] of rows) {
        const b = results.slice(id, (id += seeds)), s = (k) => b.reduce((t, r) => t + r[k], 0), a = (k, d = 2) => (s(k) / seeds).toFixed(d);
        console.log(`| ${label} | ${s("two")}/${seeds} | ${s("one")}/${seeds} | ${s("egoist")}/${seeds} | ${a("largest", 1)} | ${a("second", 1)} | ${a("self")} | ${a("balance")} | ${a("raids")} | ${a("predicted")} | ${a("gl", 3)} | ${a("joined")} | ${a("inside", 3)} | ${a("flips", 3)} | ${s("positive")} |`);
      }
    }
  };
  for (let w = 0; w < os.availableParallelism(); w++) {
    const worker = new Worker(__filename);
    const feed = () => { if (next < jobs.length) worker.postMessage(jobs[next++]); else worker.terminate(); };
    worker.on("message", ({ id, result }) => { results[id] = result; if (++done === jobs.length) report(); feed(); });
    worker.on("error", (e) => { throw e; });
    feed();
  }
}
