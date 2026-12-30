"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { Sim, DEFAULTS, radius, factions, gini, measure } = require("./sim.js");

const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) < tolerance, `${a} is not close to ${b}`);
const total = (r) => r.reduce((a, b) => a + b, 0);

// A small world with chosen coefficients (each row is scaled to unit length) and resources.
function world(rows, resources, options = {}) {
  const sim = new Sim({ n: rows.length, explore: 0, depth: 1, ...options });
  rows.forEach((row, i) => { const s = Math.hypot(...row); sim.c[i] = Float64Array.from(row, (x) => x / s); });
  sim.r = Float64Array.from(resources);
  return sim;
}

test("everyone starts out caring only for themselves", () => {
  const { c } = new Sim({ n: 4 });
  c.forEach((row, i) => row.forEach((x, j) => assert.equal(x, i === j ? 1 : 0)));
});

test("squares of each player's coefficients always sum to 1", () => {
  for (const selfFloor of [0, 0.4]) {
    const sim = new Sim({ selfFloor });
    for (let t = 0; t < 150; t++) {
      sim.step();
      sim.c.forEach((row, i) => {
        near(row.reduce((s, x) => s + x * x, 0), 1);
        assert.ok(row[i] >= selfFloor - 1e-9);
      });
      sim.r.forEach((x) => assert.ok(Number.isFinite(x) && x >= 0));
    }
  }
});

test("the same seed gives the same history, another seed does not", () => {
  const run = (seed) => Array.from(new Sim({ seed }).run(50).r);
  assert.deepEqual(run(3), run(3));
  assert.notDeepEqual(run(3), run(4));
});

test("a player gives to a needy friend, and not to a needy stranger", () => {
  const friend = world([[1, 1], [0, 1]], [50, 1]);
  assert.equal(friend.choose(0, friend.c).type, "give");
  const stranger = world([[1, 0], [0, 1]], [50, 1]);
  assert.notEqual(stranger.choose(0, stranger.c).type, "give");
});

test("a gift moves resources without creating any, and warms the receiver to the giver", () => {
  const sim = world([[1, 1], [0, 1]], [50, 1]);
  sim.act(0);
  assert.equal(sim.events[0].type, "give");
  near(total(sim.r), 51);
  assert.ok(sim.c[1][0] > 0);
});

test("a raid turns the target against the raider", () => {
  const sim = world([[1, 0], [0, 1]], [1, 50]);
  sim.act(0);
  assert.equal(sim.events[0].type, "raid");
  assert.ok(sim.c[1][0] < 0);
  assert.ok(total(sim.r) < 51); // fighting destroys resources
});

test("bystanders join the side they care about", () => {
  // 0 raids 1. Player 2 is a friend of 1, player 3 an enemy of 1, player 4 indifferent.
  const sim = world([[1, 0, 0, 0, 0], [0, 1, 0, 0, 0], [1, 5, 1, 0, 0], [0, -5, 0, 1, 0], [0, 0, 0, 0, 1]],
    [1, 50, 5, 5, 5]);
  const { attack, defend } = sim.muster(0, 1, sim.raidEffect(0, 1), sim.c);
  assert.deepEqual(attack, [0, 3]);
  assert.deepEqual(defend, [1, 2]);
  sim.p.joining = false;
  assert.equal(sim.muster(0, 1, sim.raidEffect(0, 1), sim.c).attack.length, 1);
});

test("solidarity spreads opinions to third parties", () => {
  // 0 raids 1. Player 2 likes 1, player 3 dislikes 1; neither knows 0.
  const rows = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0.1, 1, 0], [0, -0.1, 0, 1]];
  const judged = world(rows, [1, 50, 5, 5], { solidarity: 1, joining: false });
  judged.act(0);
  assert.ok(judged.c[2][0] < 0, "the friend of my enemy's target dislikes the raider");
  assert.ok(judged.c[3][0] > 0, "the enemy of my enemy is my friend");
  const ignored = world(rows, [1, 50, 5, 5], { solidarity: 0, joining: false });
  ignored.act(0);
  assert.equal(ignored.c[2][0], 0);
  assert.equal(ignored.c[3][0], 0);
});

test("deeper caring follows U_i = c_ii v_i + sum_j c_ij U_j, cut off at the given depth", () => {
  const rows = [[2, 1, -1], [1, 3, 1], [-1, 2, 2]];
  const sim = world(rows, [1, 2, 3]);
  const c = sim.c, n = 3;
  let expected = c.map((row) => Array.from(row));
  for (const depth of [2, 3, 4]) {
    expected = c.map((row, i) => Array.from({ length: n }, (_, k) =>
      (k === i ? row[i] : 0) + row.reduce((s, x, j) => s + (j === i ? 0 : x * expected[j][k]), 0)));
    sim.p.depth = depth;
    sim.weights().forEach((row, i) => row.forEach((x, k) => near(x, expected[i][k])));
  }
});

test("without learning nobody ever makes a friend or an enemy", () => {
  const m = measure(new Sim({ learning: 0 }).run(100));
  near(m.self, 1);
  assert.equal(m.friends + m.enemies, 0);
});

test("faction finder recovers two planted camps and leaves loners alone", () => {
  const camp = [0, 1, 0, 1, 1, 0];
  const c = camp.map((a, i) => camp.map((b, j) => (i === j ? 0.5 : a === b ? 0.3 : -0.3)));
  assert.deepEqual(factions(c).map((g) => g.sort()).sort(), [[0, 2, 5], [1, 3, 4]]);
  assert.equal(factions([[1, 0], [0, 1]]).length, 2);
});

test("gini is 0 for equality and high when one player owns everything", () => {
  near(gini([3, 3, 3]), 0);
  near(gini([0, 0, 0, 8]), 0.75);
});

test("the default world splits into two consistent camps", () => {
  const m = measure(new Sim(DEFAULTS).run(200));
  assert.equal(m.factions, 2);
  assert.ok(m.balance > 0.95);
});

// The next three check the propositions proved in paper/equilibria.tex.

test("two camps of any size keep their signs as long as nobody raids inside a camp", () => {
  let checked = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const sim = new Sim({ n: 10, seed, depth: 1, explore: 0, solidarity: (seed % 5) / 4, joining: seed % 2 === 0,
      learning: 0.05 * (1 + (seed % 4)), forgetting: 0.1 * (seed % 3) });
    const x = Array.from({ length: 10 }, (_, i) => (i < 1 + (seed % 9) ? 1 : -1));
    sim.c = x.map((a, i) => {
      const row = Float64Array.from(x, (b, j) => (i === j ? 0.2 : a * b) * (0.2 + sim.random()));
      const s = Math.hypot(...row);
      return row.map((v) => v / s);
    });
    for (let t = 0; t < 60; t++) {
      if (sim.step().some((e) => e.type === "raid" && x[e.from] === x[e.to])) break;
      sim.c.forEach((row, i) => row.forEach((v, j) => assert.ok(i === j || v * x[i] * x[j] > 0)));
      checked++;
    }
  }
  assert.ok(checked > 500, `only ${checked} rounds were covered`);
});

test("friendship never appears without joining, solidarity and random gifts", () => {
  const sim = new Sim({ depth: 1, joining: false, solidarity: 0, explore: 0, learning: 0.5 });
  for (let t = 0; t < 200; t++) {
    sim.step();
    sim.c.forEach((row, i) => row.forEach((v, j) => assert.ok(i === j || v <= 0)));
  }
});

test("the ratio of outward to self-directed care stays under its proven bound", () => {
  const p = { n: 8, depth: 1, learning: 0.005, forgetting: 0.3 };
  const sim = new Sim(p);
  let effect = 0;
  for (const name of ["giftEffect", "raidEffect"]) {
    const f = sim[name].bind(sim);
    sim[name] = (i, j, share) => { const e = f(i, j, share); effect = Math.max(effect, Math.abs(e[i]), Math.abs(e[j])); return e; };
  }
  let worst = 0;
  for (let t = 0; t < 400; t++) {
    sim.step();
    sim.c.forEach((row, i) => row.forEach((v, j) => { if (i !== j) worst = Math.max(worst, Math.abs(v) / row[i]); }));
  }
  const s = sim.p.solidarity, grow = (1 + 2 * p.learning * s * effect) ** p.n;
  assert.ok((1 - p.forgetting) * grow < 1);
  assert.ok(worst > 0 && worst <= (grow - 1) / (2 * s) / (1 - (1 - p.forgetting) * grow));
});

// Equal-strength camps: x[i] is player i's camp, b the strength of every tie.
const camps = (x, b) => x.map((a, i) => Float64Array.from(x, (y, j) => (i === j ? Math.sqrt(1 - (x.length - 1) * b * b) : a * y * b)));

test("infinite depth solves U = D v + g O U", () => {
  for (const echoLimit of [0.9, Infinity]) {
    const sim = new Sim({ echoLimit }).run(80), g = sim.echo();
    const v = Array.from(sim.r, (r) => Math.log(1 + r)), u = v.map((_, i) => sim.utility(i));
    u.forEach((x, i) => near(x, sim.c[i].reduce((s, c, j) => s + (i === j ? c * v[i] : g * c * u[j]), 0), 1e-6));
  }
});

test("infinite depth is the limit of ever deeper caring when care is weak", () => {
  const sim = world([[5, 1, -1], [1, 5, 1], [-1, 2, 5]], [1, 2, 3], { depth: 60 });
  const deep = sim.weights();
  sim.p.depth = Infinity;
  assert.equal(sim.echo(), 1);
  sim.weights().forEach((row, i) => row.forEach((x, j) => near(x, deep[i][j])));
});

test("the echo limit holds the spectral radius below 1 and keeps friends friends", () => {
  const x = [1, 1, 1, -1, -1, -1, -1, 1], sim = new Sim({ n: 8 });
  sim.c = camps(x, 0.35); // true radius 7 * 0.35 = 2.45
  const r = radius(sim.c);
  assert.ok(r >= 2.45 - 1e-9 && r < 2.45 * 1.05, `radius ${r}`);
  sim.weights().forEach((row, i) => row.forEach((w, j) => assert.ok(w * x[i] * x[j] > 0)));
});

test("the plain inverse turns friends into enemies once camps are strong", () => {
  const x = [1, 1, 1, 1, -1, -1, -1, -1], sim = new Sim({ n: 8, echoLimit: Infinity });
  for (const [b, sign] of [[0.1, 1], [0.35, -1]]) { // radius 0.7, then 2.45
    sim.c = camps(x, b);
    sim.weights().forEach((row, i) => row.forEach((w, j) => { if (i !== j) assert.ok(sign * w * x[i] * x[j] > 0); }));
  }
});
