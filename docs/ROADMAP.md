# Roadmap

Each phase is a GitHub milestone. Every phase ends with something usable on the phone or the server.

## Phase 0: Foundations
- Monorepo scaffold (pnpm, TypeScript, lint, CI)
- Postgres schema `bulk_os` + migrations
- API skeleton (Hono) with health check, auth and a Docker image
- Portainer stack + Tailscale access
- Importers: Liftoff export → workouts/sets; Zepp CSV → body_weight

## Phase 1: Weight and targets
- openScale sync webhook → `/weights`
- Weight trend (EMA) + adaptive TDEE in `packages/shared`
- Daily targets endpoint (kcal, protein, fat, carbs)
- Mobile v0: Today screen (targets + weight trend), manual weight entry

## Phase 2: Food logging
- Label scan: photo → product per 100 g → `product` table
- ICBF Colombian food table extracted to `food_reference` (+ USDA fallback)
- Meal photo pipeline (items + grams → nutrients computed in code)
- Review/correct UI, meal templates, remaining-macros view
- Recipes stored in Tandoor (API proxy, never opened directly): servings recipes and weighed batches, ingredient labels write Tandoor nutrition
- "Next meal" suggestion (protein per meal, timing around training)

## Phase 3: Training engine
- Exercise library + muscle map, block/session/slot model
- Workout logging with RIR (per decision 0002)
- Progression: load suggestions, adding sets, early deload triggers
- Progress views: sets per muscle per week, e1RM trends

## Phase 4: Phone integration
- Health Connect: steps, sleep, heart rate
- Notifications: meal timing, session reminders, missed weigh-in
- Home-screen widget (today's targets / remaining protein)

## Phase 5: Coach
- Weekly review job (Claude, batch): training + nutrition summary and next-week changes
- Metabase dashboards on the bulk_os schema
