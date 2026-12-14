# 0002: Workout logging

Status: open

## Context
- The training engine needs every set with its load, reps and **RIR**.
- Liftoff can't record RIR, and it has no official export. Its history was pulled once with an unofficial tool.

## Options
1. **In-app logger** (built in bulk-os).
   - Pros: the RIR targets and load suggestions show up while logging; one app; no subscription.
   - Cons: the most work to build; it has to be fast and work offline at the gym.
2. **Hevy + API** ($23.99/year).
   - Pros: a polished logger that records RPE on every set; the official API can also push the planned sessions in.
   - Cons: depends on a third party; RPE has to be converted to RIR; two apps to use.

## Leaning
Start Phase 3 with Hevy if the in-app logger would hold up the training engine. Move to the in-app logger later once the engine has proven itself.
