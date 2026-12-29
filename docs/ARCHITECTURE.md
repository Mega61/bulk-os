# Architecture

bulk-os is a small multi-user system: each person (Juan, his girlfriend) has their own token, goal (gain / lose / maintain), targets, training program and history. Recipes and ingredients in Tandoor are shared. It covers three jobs:

1. **Training brain.** It plans mesocycles: weekly volume per muscle, RIR targets, progression and deloads. It works from logged sets, not from guesses.
2. **Nutrition brain.** It sets calorie and protein targets from the real weight trend (adaptive TDEE) and logs food from photos.
3. **An Android app** on the phone (Galaxy S26 Ultra) that ties both together.

The research behind these choices is summarized in [decisions/](decisions/).

## System overview

```
┌──────────────────────── Phone (Android) ────────────────────────┐
│  apps/mobile  (Expo + React Native)                             │
│   • Today: targets, next meal, today's session                  │
│   • Food: snap meal / snap label → review → save                │
│   • Train: session view, set logging with RIR                   │
│   • Progress: weight trend, volume per muscle, e1RM             │
│   • Health Connect reader (steps, sleep, heart rate, weight)    │
│   • Offline queue (SQLite) → syncs when the server is reachable │
│                                                                 │
│  openScale ──(openScale sync webhook)──┐                         │
└───────────────────────────────────────┼─────────────────────────┘
                                        │  Tailscale (private network,
                                        │  nothing exposed to the internet)
┌───────────────────── Home server (Docker/Portainer) ────────────┐
│  apps/api  (Hono, TypeScript)                                   │
│   • REST API + bearer token auth                                │
│   • Food pipeline: photo → Claude vision → items + grams        │
│                    → nutrient lookup in code → meal log         │
│   • Label pipeline: label photo → Claude → product per 100 g    │
│   • Engines (from packages/shared): training, nutrition         │
│   • Jobs: nightly trend update, weekly review (Claude, batch)   │
│                                                                 │
│  Postgres (existing instance, own schema `bulk_os`)             │
│  Photo storage (volume, later MinIO)                            │
│  Metabase (existing): extra dashboards on the same tables       │
└─────────────────────────────────────────────────────────────────┘
```

## People

- `person` table: goal, kcal, protein g/kg, fat g, weekly rate band, steps target, openScale name match, plus the `program` (JSON block the phone runs) and `last` (older apps' "last time" per exercise).
- Auth: `API_TOKENS=id:token,...`; every synced row carries `person`, and every query is scoped to the token's person.
- One scale for the household: openScale readings go to whoever's `openscale_match` is in the username.
- `GET /v1/me` sets the phone up; `PUT /v1/me/program`, `PUT /v1/me/last` and `PATCH /v1/me` change it without an app rebuild.

## Repo layout (monorepo, pnpm workspaces)

| Path | What lives there |
|---|---|
| `apps/mobile` | Expo app (Expo Router, TypeScript) |
| `apps/api` | Hono API + jobs; Drizzle ORM migrations |
| `packages/shared` | Zod schemas, domain types, **training engine**, **nutrition engine**. These are pure functions, unit-tested and usable from both apps. |
| `scripts/` | One-off importers (Liftoff export, Zepp CSV) |
| `infra/` | `docker-compose.yml` / Portainer stack for the api |
| `docs/` | Architecture, roadmap, design, decision records |

## Core domain model (first cut)

- **Food side:**
  - `product`: packaged foods from label scans, with nutrients per 100 g and an optional barcode.
  - Foods without a label ship inside the app (`domain/food.ts` and the generated `domain/foodTable.ts`), so search works offline in English and Spanish. Values come from USDA SR Legacy; Colombian dishes USDA doesn't have are typical values entered by hand. Add foods in `apps/mobile/scripts/foods.txt` and run `build-foods.py`.
  - `usual`: meals eaten often, with their grams, added in one tap. Each person sees the others' too; saving one keeps your own portions.
  - `meal_share`: "they ate this too". It waits on the other phone and becomes a meal only when they confirm it.
  - `meal` → `meal_item`: grams, a product or reference id, the computed nutrients, and how confident the estimate is. The photo is attached to the meal.
- **Weight:** `body_weight`: one row per reading, with its source (openScale, Zepp import or manual) and a flag for excluded readings.
- **Training:**
  - `exercise`, plus a map of which muscles each exercise works (1.0 when trained directly, 0.5 when trained indirectly).
  - Program structure: `block` (a mesocycle) → `session_template` → `slot`. Each slot has sets, a rep range and the target RIR for each week.
  - Logged workouts: `workout` → `workout_set` (load, reps, RIR, set type).
- **Daily signals:** `daily_signal`: steps, sleep and resting heart rate from Health Connect.
- **Is it working?** `GET /v1/progress` (`apps/api/src/progress.ts`): a verdict against the goal, at most three things to do, and the numbers behind them. Fixed rules. It says "probably" when the scale is too noisy, never changes calories when the food log can't be true, and leaves out lifts whose weight jumped.
- **Cardio** is stored in km and km/h; each phone chooses km or miles for typing and showing.
- **Targets and reviews:** `target`: the calorie and macro targets for each date range. `review`: the weekly coach output.

## Engines (packages/shared)

These are deterministic rules. Claude **explains** the decisions in the weekly review; it doesn't make them.

- **Nutrition:** an exponential moving average (EMA) of weight; expenditure = intake − change in stored energy (with smoothing); calorie changes capped at ±150 kcal/week; the protein floor; and the gain-rate band.
- **Training:**
  - Fractional sets per muscle per week.
  - The RIR schedule for each week of the block.
  - Double progression on load.
  - A matrix for adding sets: soreness × performance.
  - Triggers for an early deload.
  - e1RM via Epley, using reps ≤ 12.

## Sync

The phone is the source of truth and works offline; the server mirrors it (`apps/mobile/src/store/sync.ts`).

- Parts (workouts, food, weight, photos) sync separately. Each remembers when it last worked and its last error; Progress shows both.
- The server saves each workout, meal and food in its own savepoint and returns `failed[]`, so one bad row never blocks the rest.
- The server knows rows by client id (`<local id>:<created_at>`), so sending again never duplicates.
- Deletions are queued in `meta` until the server confirms them.
- The first sync after an install pulls everything back: workouts, cardio, meals, foods and machine photos.
- Photos, loads and history belong to an exercise *and* one of its machines (`''` = the usual one).

Tests: `npm test` in `apps/api` and `apps/mobile`. With `TEST_DATABASE_URL` set to an empty Postgres they also run the phone's store against the real server. No emulator needed.

## Food logging pipeline

1. A photo, plus an optional total weight or a note ("frito").
2. Claude vision returns JSON: the items, grams, cooking method, likely hidden fats and a confidence. Structured outputs keep the JSON valid.
3. If confidence is low, the app asks **one** clarifying question.
4. Nutrients are computed **in code** from `product` / `food_reference`. The LLM never makes up calories.
5. The user corrects the result with sliders, and the correction is saved. Repeated meals become templates.

## Security and privacy

- No personal data in the repo. Exports, photos and `.env` files are gitignored.
- The API is reachable only over Tailscale, with a bearer token on top.
- The Claude API key stays on the server and is never put in the app.

## Open decisions

- [ ] Workout logging: build an in-app logger, or log in Hevy and pull through its API. → [decisions/0002](decisions/0002-workout-logging.md)
- [ ] Is the scale model supported by openScale? If not, fall back to manual daily entry.
