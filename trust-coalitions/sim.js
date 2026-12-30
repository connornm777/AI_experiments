// Trust and coalition simulation: one engine, used by the browser page, the
// experiments and the tests. No dependencies. See README.md for the rules.
(function (root) {
  "use strict";

  const DEFAULTS = {
    n: 24, // number of players
    seed: 1,

    // World
    windfallChance: 0.25, // chance per round that a player finds resources
    windfallMean: 10, // average size of a find (exponentially distributed)
    upkeep: 0.1, // share of everyone's resources used up each round

    // Fights
    stake: 0.4, // share of the target's resources that is at stake
    waste: 0.25, // share of the loot destroyed when a raid succeeds
    joining: true, // whether bystanders may join a fight
    fightCost: 0.08, // share of own resources each fighter burns

    // Caring
    learning: 0.05, // how strongly a coefficient moves after an action
    forgetting: 0.05, // how fast feelings for others fade each round
    solidarity: 0.5, // 0: judge others only by what they do to me.
    //                  1: also judge them, fully, by what they do to those I care about
    depth: Infinity, // 1: care about others' wellbeing. 2+: about their utility, that many levels deep
    echoLimit: 0.9, // infinite depth only: how strongly care may echo between players (below 1)
    selfFloor: 0, // least a player can care about themselves (0 to 1)
    explore: 0.03, // chance of an unprompted gift to a random player
  };

  const GIFTS = [0.1, 0.25, 0.5]; // share of own resources a player may give

  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Wellbeing from raw resources. Concave, so a unit matters more to the poor.
  const wellbeing = (r) => Math.log(1 + r);

  function normalise(row) {
    let s = 0;
    for (const x of row) s += x * x;
    s = Math.sqrt(s);
    for (let j = 0; j < row.length; j++) row[j] /= s;
  }

  // Scale a row to unit length. If self-care would fall below the floor, hold it
  // there and shrink the feelings for others to fit.
  function settle(row, i, floor) {
    normalise(row);
    if (row[i] >= floor) return;
    const scale = Math.sqrt((1 - floor * floor) / (1 - row[i] * row[i]));
    for (let j = 0; j < row.length; j++) row[j] *= scale;
    row[i] = floor;
  }

  // (I - g O)^-1 D for O and D the off-diagonal and diagonal parts of c, by Gauss-Jordan.
  function solve(c, g) {
    const n = c.length;
    const a = c.map((row, i) => {
      const x = new Float64Array(2 * n);
      for (let j = 0; j < n; j++) x[j] = i === j ? 1 : -g * row[j];
      x[n + i] = row[i];
      return x;
    });
    for (let k = 0; k < n; k++) {
      let best = k;
      for (let i = k + 1; i < n; i++) if (Math.abs(a[i][k]) > Math.abs(a[best][k])) best = i;
      [a[k], a[best]] = [a[best], a[k]];
      const pivot = a[k][k] || 1e-12; // exactly singular: practically never happens
      for (let j = k; j < 2 * n; j++) a[k][j] /= pivot;
      for (let i = 0; i < n; i++) {
        const f = a[i][k];
        if (i !== k && f) for (let j = k; j < 2 * n; j++) a[i][j] -= f * a[k][j];
      }
    }
    return a.map((x) => x.slice(n));
  }

  // Upper bound on the spectral radius of the off-diagonal part of c, within a few
  // percent: the norm of its 64th power, to the power 1/64. Stops early once below `enough`.
  function radius(c, enough = 0) {
    const n = c.length;
    let a = c.map((row, i) => row.map((x, j) => (i === j ? 0 : x))), log = 0;
    for (let power = 1; ; power *= 2) {
      let norm = 0;
      for (const row of a) for (const x of row) norm += x * x;
      norm = Math.sqrt(norm);
      if (!norm) return 0;
      log += Math.log(norm) / power;
      if (power === 64 || Math.exp(log) <= enough) return Math.exp(log);
      const unit = a.map((row) => row.map((x) => x / norm));
      a = unit.map((row) => {
        const next = new Float64Array(n);
        for (let k = 0; k < n; k++) if (row[k]) for (let j = 0; j < n; j++) next[j] += row[k] * unit[k][j];
        return next;
      });
    }
  }

  class Sim {
    constructor(options = {}) {
      this.p = { ...DEFAULTS, ...options };
      const n = this.p.n;
      this.random = rng(this.p.seed);
      this.round = 0;
      this.r = Float64Array.from({ length: n }, () => this.find());
      // c[i][j]: how much i cares about j. Everyone starts caring only for themselves.
      this.c = Array.from({ length: n }, (_, i) => {
        const row = new Float64Array(n);
        row[i] = 1;
        return row;
      });
      this.events = []; // what happened in the latest round
    }

    find() { return -Math.log(1 - this.random()) * this.p.windfallMean; }

    // Weights each player i puts on everyone's wellbeing: U_i = sum_j w[i][j] * wellbeing_j.
    // depth 1: just the coefficients.
    // depth 2, 3, ...: "j's wellbeing" is replaced by "j's utility" that many levels deep.
    // depth Infinity: utilities are solved for exactly. With D the self-coefficients and
    //   O the coefficients on others, U = D v + g O U, so the weights are (I - g O)^-1 D.
    weights() {
      const { n, depth } = this.p, c = this.c;
      if (depth === Infinity) return solve(c, this.echo());
      let w = c;
      for (let d = 1; d < depth; d++) {
        w = c.map((row, i) => {
          const next = new Float64Array(n);
          next[i] = row[i];
          for (let j = 0; j < n; j++) if (j !== i) for (let k = 0; k < n; k++) next[k] += row[j] * w[j][k];
          return next;
        });
      }
      return w;
    }

    // The factor g above. It is 1 as long as care that is passed on dies out. Once it
    // would be amplified instead (spectral radius of O above echoLimit), g shrinks to
    // hold the radius at echoLimit. echoLimit Infinity always uses the plain inverse.
    echo() {
      const { echoLimit } = this.p;
      return echoLimit === Infinity ? 1 : Math.min(1, echoLimit / radius(this.c, echoLimit));
    }

    utility(i) {
      const w = (this.W ||= this.weights())[i];
      let u = 0;
      for (let j = 0; j < w.length; j++) u += w[j] * wellbeing(this.r[j]);
      return u;
    }

    // Change in wellbeing for giver and receiver if i gives a share of its resources to j.
    giftEffect(i, j, share) {
      const x = share * this.r[i];
      return { x, [i]: wellbeing(this.r[i] - x) - wellbeing(this.r[i]),
        [j]: wellbeing(this.r[j] + x) - wellbeing(this.r[j]) };
    }

    // Change in wellbeing for raider and target if i's raid on j succeeds.
    raidEffect(i, j) {
      const x = this.p.stake * this.r[j], loot = x * (1 - this.p.waste);
      return { x, loot, [i]: wellbeing(this.r[i] + loot) - wellbeing(this.r[i]),
        [j]: wellbeing(this.r[j] - x) - wellbeing(this.r[j]) };
    }

    burn(i) { return wellbeing(this.r[i] * (1 - this.p.fightCost)) - wellbeing(this.r[i]); }

    // Who would fight on each side if i raids j. Bystanders join a side when the
    // outcome matters more to them than the resources they burn by fighting.
    muster(i, j, effect, W) {
      const attack = [i], defend = [j];
      for (let k = 0; this.p.joining && k < this.p.n; k++) {
        if (k === i || k === j) continue;
        const gain = W[k][i] * effect[i] + W[k][j] * effect[j];
        const cost = -W[k][k] * this.burn(k);
        if (0.5 * gain > cost) attack.push(k);
        else if (-0.5 * gain > cost) defend.push(k);
      }
      const a = attack.length ** 2, d = defend.length ** 2;
      return { attack, defend, odds: a / (a + d) };
    }

    // The action with the highest expected utility for i (doing nothing scores 0).
    choose(i, W) {
      const n = this.p.n, w = W[i];
      let best = { type: "rest", score: 1e-9 };
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        if (w[j] > 0) {
          for (const share of GIFTS) {
            const e = this.giftEffect(i, j, share);
            const score = w[i] * e[i] + w[j] * e[j];
            if (score > best.score) best = { type: "give", to: j, share, score };
          }
        }
        const e = this.raidEffect(i, j);
        const prize = w[i] * e[i] + w[j] * e[j];
        const fixed = w[i] * this.burn(i) + w[j] * this.burn(j);
        if (prize + fixed <= best.score) continue; // even certain victory is not worth it
        const m = this.muster(i, j, e, W);
        const score = m.odds * prize + fixed;
        if (score > best.score) best = { type: "raid", to: j, score, effect: e, ...m };
      }
      return best;
    }

    // The single learning rule. Everyone k judges each actor by how much the
    // action would change k's own utility, and moves its coefficient by that much.
    // solidarity scales the part of the judgement that comes through other people.
    judge(actors, effect, sign, W, delta) {
      const { n, learning, solidarity } = this.p;
      const touched = Object.keys(effect).filter((m) => m !== "x" && m !== "loot").map(Number);
      for (let k = 0; k < n; k++) {
        let du = 0;
        for (const m of touched) du += (m === k ? 1 : solidarity) * W[k][m] * effect[m];
        if (du === 0) continue;
        for (const a of actors) if (a !== k) delta[k][a] += learning * sign * du;
      }
    }

    act(i) {
      const { n, explore, learning } = this.p;
      // Cached until a coefficient changes.
      const W = (this.W ||= this.weights());
      let action = this.choose(i, W);
      if (this.random() < explore) {
        const j = (i + 1 + Math.floor(this.random() * (n - 1))) % n;
        action = { type: "give", to: j, share: 0.25, impulse: true };
      }
      if (action.type === "rest") return;

      const j = action.to, r = this.r;
      const delta = this.c.map(() => new Float64Array(n));
      if (action.type === "give") {
        const e = this.giftEffect(i, j, action.share);
        this.judge([i], e, 1, W, delta);
        r[i] -= e.x;
        r[j] += e.x;
        this.events.push({ type: "give", from: i, to: j, amount: e.x, impulse: !!action.impulse });
      } else {
        const { attack, defend, odds, effect } = action;
        // People are judged by the side they took, not by who happened to win.
        this.judge(attack, effect, 1, W, delta);
        this.judge(defend, effect, -1, W, delta);
        const won = this.random() < odds;
        if (won) {
          r[j] -= effect.x;
          r[i] += effect.loot;
        }
        for (const k of attack) r[k] *= 1 - this.p.fightCost;
        for (const k of defend) r[k] *= 1 - this.p.fightCost;
        this.events.push({ type: "raid", from: i, to: j, attack, defend, won,
          amount: won ? effect.loot : 0 });
      }
      if (learning > 0) {
        for (let k = 0; k < n; k++) {
          for (let m = 0; m < n; m++) this.c[k][m] += delta[k][m];
          settle(this.c[k], k, this.p.selfFloor);
        }
        this.W = null;
      }
    }

    step() {
      const { n, windfallChance, upkeep, forgetting } = this.p;
      this.events = [];
      for (let i = 0; i < n; i++) {
        this.r[i] *= 1 - upkeep;
        if (this.random() < windfallChance) this.r[i] += this.find();
        for (let j = 0; j < n; j++) if (j !== i) this.c[i][j] *= 1 - forgetting;
        settle(this.c[i], i, this.p.selfFloor);
      }
      this.W = null;
      const order = Array.from({ length: n }, (_, i) => i);
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      for (const i of order) this.act(i);
      this.round++;
      return this.events;
    }

    run(rounds) { while (rounds-- > 0) this.step(); return this; }
  }

  // ---- Measurements --------------------------------------------------------

  // Average of the two directions of a relationship.
  function ties(c) {
    return c.map((row, i) => Float64Array.from(row, (x, j) => (i === j ? 0 : (x + c[j][i]) / 2)));
  }

  // Groups people so that friends are together and enemies apart: keep merging the
  // two groups with the warmest total tie until no merge would be warm.
  function factions(c, minimum = 0.02) {
    const s = ties(c).map((row) => Array.from(row));
    let groups = c.map((_, i) => [i]);
    for (;;) {
      let best = minimum, a = -1, b = -1;
      for (let i = 0; i < groups.length; i++) {
        for (let j = i + 1; j < groups.length; j++) if (s[i][j] > best) { best = s[i][j]; a = i; b = j; }
      }
      if (a < 0) break;
      groups[a] = groups[a].concat(groups[b]);
      for (let k = 0; k < groups.length; k++) { s[a][k] += s[b][k]; s[k][a] = s[a][k]; }
      groups.splice(b, 1);
      s.splice(b, 1);
      for (const row of s) row.splice(b, 1);
    }
    return groups.sort((x, y) => y.length - x.length);
  }

  function gini(r) {
    const x = Array.from(r).sort((a, b) => a - b), n = x.length;
    const total = x.reduce((a, b) => a + b, 0);
    return total ? x.reduce((s, v, i) => s + (2 * i - n + 1) * v, 0) / (n * total) : 0;
  }

  function measure(sim) {
    const { c, r } = sim, n = r.length, s = ties(c), f = factions(c);
    const group = new Int32Array(n);
    f.forEach((g, k) => g.forEach((i) => { group[i] = k; }));
    let friends = 0, enemies = 0, inside = 0, insideN = 0, across = 0, acrossN = 0, self = 0;
    let tri = 0, triAbs = 0;
    for (let i = 0; i < n; i++) {
      self += c[i][i] / n;
      for (let j = i + 1; j < n; j++) {
        if (c[i][j] > 0.05 && c[j][i] > 0.05) friends++;
        if (c[i][j] < -0.05 && c[j][i] < -0.05) enemies++;
        if (group[i] === group[j]) { inside += s[i][j]; insideN++; } else { across += s[i][j]; acrossN++; }
        for (let k = j + 1; k < n; k++) {
          const t = s[i][j] * s[j][k] * s[i][k];
          tri += t; triAbs += Math.abs(t);
        }
      }
    }
    return {
      self, // average self-coefficient: 1 is pure egoism
      friends: (2 * friends) / n, // mutual friends per player
      enemies: (2 * enemies) / n, // mutual enemies per player
      // +1: every trio is consistent (friend of friend is friend, enemy of enemy is friend)
      balance: triAbs ? tri / triAbs : 0,
      factions: f.filter((g) => g.length > 1).length,
      largest: f[0].length / n, second: f[1] ? f[1].length / n : 0,
      inside: insideN ? inside / insideN : 0,
      across: acrossN ? across / acrossN : 0,
      wealth: r.reduce((a, b) => a + b, 0) / n,
      wellbeing: r.reduce((a, b) => a + wellbeing(b), 0) / n,
      gini: gini(r),
    };
  }

  const api = { Sim, solve, radius, DEFAULTS, wellbeing, factions, measure, ties, gini };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Trust = api;
})(typeof self !== "undefined" ? self : this);
