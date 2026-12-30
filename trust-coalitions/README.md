# Trust and coalitions

A simulation of players who care about each other, positively or negatively, and whose caring changes with what others do. Everyone starts out purely self-interested. Sides are never programmed in.

Open `index.html` in a browser to watch it and change the rules. There is nothing to install or build. `sim.js` is the whole model and is shared by the page, the tests and the experiments.

```
node --test            # tests
node experiments.js    # the tables below, a few minutes on 4 cores
node equilibria.js     # the checks behind the paper, a few minutes on 4 cores
```

[paper/equilibria.pdf](paper/equilibria.pdf) ([source](paper/equilibria.tex)) works out which patterns are equilibria, and separates what is proved from what is only simulated.

## The model

**Resources and wellbeing.** Player *i* holds resources *r_i*, worth *v_i = log(1 + r_i)*. A unit matters more to someone poor, which is what makes helping a friend in need worthwhile. Each round everyone uses up 10% of what they have, and each player has a 25% chance of a random find.

**Caring.** *c_ij* is how much *i* cares about *j*: positive for a friend, negative for an enemy. Utility is

    U_i = c_ii v_i + sum over j of c_ij U_j,    with the squares of row i summing to 1

Everyone starts with *c_ii* = 1 and zeros elsewhere.

**Depth of caring.** Utilities depend on each other, so they are solved for together at every step. With *D* the self-coefficients and *O* the coefficients on others,

    U = (I - g O)^-1 D v

Unit rows do not keep this well behaved. With two camps of 24 players in all, passing care on once multiplies it by up to 4.8 (the spectral radius of *O*), so the sum over ever deeper caring diverges. The matrix can still be inverted, but the answer has the wrong sign: helping a friend *lowers* your utility. So:

- **Default** (`depth: Infinity, echoLimit: 0.9`): *g* = 1, the exact solution, while the radius is below 0.9. Above that, *g* shrinks to hold *g* times the radius at 0.9.
- **Plain inverse** (`echoLimit: Infinity`): always *g* = 1.
- **Finite depth** (`depth: 1`, `2`, ...): stop after that many levels. Depth 1 replaces *U_j* with *v_j*, so players care about others' wellbeing only.

**Actions.** In random order, each player does whichever of these has the highest expected utility:

- *Give* 10%, 25% or 50% of their resources to someone.
- *Raid* someone for 40% of their resources, a quarter of which is wasted. Bystanders join either side if the outcome matters more to them than the resources they would burn by fighting. With *a* attackers and *d* defenders the raid succeeds with probability *a² / (a² + d²)*. Everyone who fights burns 8% of their resources.
- *Rest*.

There is also a 3% chance of an unprompted gift to a random player.

**How coefficients update.** There is one rule: after an action, each player *k* works out how much it would change *U_k*, and adds `learning` times that to their coefficient for each person behind it. The row is then scaled back to unit length.

- In a raid, people are judged by the side they took, whoever won. Defenders are credited with the opposite of what the raid would do.
- `solidarity` scales the part of the judgement that comes through other people. At 0, I only judge you by what you do to me. Above 0, hurting my friend makes me dislike you and hurting my enemy makes me like you.
- Every round, feelings for others shrink by `forgetting`, so an unused relationship drifts back towards self-interest.

## What happens at infinite depth

- **Default: two camps, permanently at war.** Camps still form in all 12 runs, but 95% of turns go to raiding and resources collapse. The same happens from depth 2 on. Every chain of caring ends in somebody's self-care, so a player's own wellbeing always keeps a solid weight, much like setting a minimum self-care at depth 1.
- **Plain inverse: friendship means the opposite.** Stable camps never form. Over rounds 200 to 300 of 6 runs, 92% of raids hit someone the raider had a *positive* coefficient on, and almost all gifts went to people with a negative one. Camps undo themselves as soon as they get strong.
- **The echo limit matters.** At 0.5, no camps form at the default learning rate. At 0.99 there is somewhat more sharing.

## What happens at depth 1

These findings, their tables and the paper's main analysis use `depth: 1`.

Averages over 12 seeds, each run for 400 rounds with 24 players unless stated. Activity and resources are averaged over the last 100 rounds. "Two camps" means that two groups hold over 90% of players, the smaller has at least a quarter, and balance is above 0.5. Balance is +1 when every trio is consistent (a friend of a friend is a friend, an enemy of an enemy is a friend). Friends and enemies are mutual ones per player.

1. **Two camps form in all 12 runs.** Self-interest first means everyone raids everyone. Small alliances appear, and then the whole population tips into two sides.
2. **It is a tipping point.** Camps form when feelings fade by 8% a round and in no run at 12%. But once formed, they survive even 40%. Trust is much harder to start than to keep.
3. **Camps come from taking sides.** They need either joining fights or judging people by how they treat others. With both removed no camps form, even with learning ten times higher. Random gifts are not needed at all.
4. **Solidarity brings some peace.** Without it the two camps still form but fight constantly and stay poor.
5. **Keeping some self-interest makes things worse.** With no minimum, self-care falls almost to zero inside a camp, and players mostly share. If everyone must keep a self-coefficient of at least 0.1, the camps raid each other most of the time and resources collapse.

The fifth result depends on a quirk worth knowing about: players judge everyone except themselves, so nothing pushes self-care back up apart from forgetting. Set `selfFloor` if that seems unrealistic.

The model also has no geography: everyone can see, help and raid everyone. That may be why it settles on two camps and not more.

### How fast feelings fade

| Setting | Runs ending in two camps | Self-care | Friends | Enemies | Balance | Resources | Turns spent giving | Turns spent raiding |
|---|---|---|---|---|---|---|---|---|
| 0.02 | 12/12 | 0.01 | 11.1 | 11.9 | 1.00 | 14.5 | 96% | 4% |
| 0.05 | 12/12 | 0.02 | 11.1 | 11.9 | 1.00 | 9.0 | 92% | 8% |
| 0.08 | 12/12 | 0.02 | 11.0 | 12.0 | 1.00 | 7.3 | 88% | 12% |
| 0.1 | 3/12 | 0.74 | 2.8 | 4.5 | -0.12 | 5.5 | 17% | 83% |
| 0.12 | 0/12 | 0.99 | 0.0 | 1.3 | -0.73 | 5.4 | 3% | 97% |
| 0.2 | 0/12 | 1.00 | 0.0 | 0.4 | -0.77 | 5.4 | 3% | 97% |

### Same, but raised only after 200 rounds at the default

| Setting | Runs ending in two camps | Self-care | Friends | Enemies | Balance | Resources | Turns spent giving | Turns spent raiding |
|---|---|---|---|---|---|---|---|---|
| 0.1 | 12/12 | 0.01 | 11.1 | 11.9 | 1.00 | 6.9 | 84% | 16% |
| 0.12 | 12/12 | 0.02 | 11.1 | 11.9 | 1.00 | 6.7 | 82% | 18% |
| 0.2 | 12/12 | 0.02 | 11.1 | 11.9 | 1.00 | 3.6 | 68% | 32% |
| 0.4 | 12/12 | 0.18 | 11.1 | 11.9 | 1.00 | 0.5 | 16% | 84% |

### Judging others by what they do to third parties

| Setting | Runs ending in two camps | Self-care | Friends | Enemies | Balance | Resources | Turns spent giving | Turns spent raiding |
|---|---|---|---|---|---|---|---|---|
| 0 | 12/12 | 0.25 | 11.0 | 11.8 | 0.91 | 0.5 | 13% | 87% |
| 0.1 | 12/12 | 0.02 | 11.0 | 12.0 | 1.00 | 3.4 | 66% | 34% |
| 0.25 | 12/12 | 0.02 | 11.0 | 12.0 | 1.00 | 8.5 | 85% | 15% |
| 0.5 | 12/12 | 0.02 | 11.1 | 11.9 | 1.00 | 9.0 | 92% | 8% |
| 1 | 12/12 | 0.01 | 11.1 | 11.9 | 1.00 | 13.4 | 96% | 4% |

### Least a player can care about themselves

| Setting | Runs ending in two camps | Self-care | Friends | Enemies | Balance | Resources | Turns spent giving | Turns spent raiding |
|---|---|---|---|---|---|---|---|---|
| 0 | 12/12 | 0.02 | 11.1 | 11.9 | 1.00 | 9.0 | 92% | 8% |
| 0.1 | 12/12 | 0.10 | 11.1 | 11.9 | 1.00 | 0.7 | 28% | 72% |
| 0.2 | 12/12 | 0.20 | 11.1 | 11.9 | 1.00 | 0.5 | 16% | 84% |
| 0.4 | 12/12 | 0.40 | 11.1 | 11.9 | 1.00 | 0.4 | 7% | 93% |
| 0.6 | 12/12 | 0.60 | 11.1 | 11.9 | 1.00 | 0.4 | 5% | 95% |

### Taking a mechanism away

| Setting | Runs ending in two camps | Self-care | Friends | Enemies | Balance | Resources | Turns spent giving | Turns spent raiding |
|---|---|---|---|---|---|---|---|---|
| nothing removed | 12/12 | 0.02 | 11.1 | 11.9 | 1.00 | 9.0 | 92% | 8% |
| no random gifts | 12/12 | 0.01 | 11.0 | 12.0 | 1.00 | 9.5 | 92% | 8% |
| no joining fights | 0/12 | 0.69 | 0.1 | 1.3 | 0.86 | 6.2 | 3% | 97% |
| no joining, no third-party judging | 0/12 | 0.94 | 0.0 | 3.3 | -0.99 | 5.5 | 3% | 97% |
| no joining fights, learning doubled | 12/12 | 0.00 | 7.3 | 5.2 | 1.00 | 10.1 | 36% | 64% |
| no third-party judging, learning doubled | 12/12 | 0.14 | 11.0 | 11.8 | 0.93 | 0.6 | 23% | 77% |
| neither, learning doubled | 0/12 | 0.60 | 0.0 | 1.3 | -0.93 | 6.4 | 3% | 97% |
| neither, learning ten times higher | 0/12 | 0.14 | 0.0 | 1.0 | -0.76 | 7.3 | 3% | 97% |
| coefficients never change | 0/12 | 1.00 | 0.0 | 0.0 | 0.00 | 5.3 | 3% | 97% |

### Number of players

| Setting | Runs ending in two camps | Self-care | Friends | Enemies | Balance | Resources | Turns spent giving | Turns spent raiding |
|---|---|---|---|---|---|---|---|---|
| 8 | 12/12 | 0.06 | 3.0 | 4.0 | 1.00 | 7.5 | 71% | 29% |
| 16 | 12/12 | 0.02 | 7.1 | 7.9 | 1.00 | 8.6 | 87% | 13% |
| 24 | 12/12 | 0.02 | 11.1 | 11.9 | 1.00 | 9.0 | 92% | 8% |
| 40 | 12/12 | 0.00 | 19.1 | 19.9 | 1.00 | 5.2 | 55% | 45% |

### Depth of caring

| Setting | Runs ending in two camps | Self-care | Friends | Enemies | Balance | Resources | Turns spent giving | Turns spent raiding |
|---|---|---|---|---|---|---|---|---|
| depth 1 | 12/12 | 0.02 | 11.1 | 11.9 | 1.00 | 9.0 | 92% | 8% |
| depth 2 | 12/12 | 0.00 | 11.1 | 11.9 | 1.00 | 0.5 | 15% | 85% |
| depth 3 | 12/12 | 0.00 | 11.1 | 11.9 | 1.00 | 0.5 | 16% | 84% |
| infinite, echo limit 0.5 | 0/12 | 0.89 | 0.2 | 5.0 | 0.69 | 5.1 | 3% | 97% |
| infinite, echo limit 0.9 (default) | 12/12 | 0.04 | 11.1 | 11.9 | 1.00 | 0.4 | 5% | 95% |
| infinite, echo limit 0.99 | 12/12 | 0.00 | 11.4 | 11.6 | 1.00 | 0.5 | 15% | 85% |
| infinite, plain inverse | 0/12 | 0.46 | 5.4 | 6.1 | 0.49 | 5.8 | 85% | 15% |

### How fast feelings fade, at infinite depth

| Setting | Runs ending in two camps | Self-care | Friends | Enemies | Balance | Resources | Turns spent giving | Turns spent raiding |
|---|---|---|---|---|---|---|---|---|
| 0.02 | 12/12 | 0.02 | 11.0 | 12.0 | 1.00 | 0.4 | 5% | 95% |
| 0.05 | 12/12 | 0.04 | 11.1 | 11.9 | 1.00 | 0.4 | 5% | 95% |
| 0.08 | 12/12 | 0.07 | 11.0 | 12.0 | 1.00 | 0.4 | 5% | 95% |
| 0.1 | 10/12 | 0.24 | 9.2 | 10.3 | 0.76 | 1.3 | 5% | 95% |
| 0.12 | 2/12 | 0.84 | 1.8 | 3.2 | -0.37 | 4.5 | 3% | 96% |
