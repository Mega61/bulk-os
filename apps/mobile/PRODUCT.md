# Product

<!-- impeccable:product-schema 1 -->

## Platform

android

## Users
One user, Juan: 25, intermediate lifter (3+ years), on a lean bulk. He trains 5 days a week (Mon–Wed Push/Pull/Legs, Fri–Sat Upper/Lower) in a machine-heavy gym with his girlfriend, on a Samsung Galaxy S26 Ultra, often one-handed between sets. He's a developer and a Jeff Nippard fan, and he likes science-based lifting.

## Product Purpose
To replace Liftoff with a training app that knows the plan: mesocycles, RIR targets, deloads, planned loads from his history, and later food logging and adaptive calorie targets. Success means he actually opens it every session and logs every set with RIR, without friction.

## Positioning
Its own periodization brain (block → week → RIR → planned set) built from his real history (Liftoff export, scale data), rather than a generic logger with streaks and ranks.

## Operating Context
- Used at the gym between sets: sweaty hands, glances of a few seconds, the phone often locked. Lock-screen notification, rest buzz and home-screen widget are part of the flow.
- At home: checking today's targets and progress.
- Self-hosted API over Tailscale: data syncs and the app works offline.

## Capabilities and Constraints
- Expo SDK 58 / React Native 0.88 / expo-router. Local SQLite on the phone; the server syncs it (`/v1/sync/workouts`, targets, weights from openScale).
- Program block 1 is hardcoded in `src/domain/program.ts`; planned sets come from `src/domain/plan.ts`.
- Existing behaviour must be kept: deep links `bulkos://session/<key>`, the `logPlanned` notification action, widget refresh, reminders, rest alerts, exercise swaps, machine photos, JSON export.
- Food logging and Progress don't exist yet (planned: label scan, meal photos, weight trend, e1RM charts).
- UI language: **English**.

## Brand Commitments
The "Tally" identity in `../../docs/brand` (logo, Archivo, Iron + Tally Lime, dark-first) is binding.

## Evidence on Hand
Real history: about 360 Liftoff sessions (last-time data in `src/private/last.json`, gitignored) and the Zepp/openScale weight series on the server. No food data yet; nothing should be fabricated in its place.

## Product Principles
1. Logging at the gym wins: zero friction between sets beats every other feature.
2. Show the plan, not the paperwork: the next set, the target and the rest; everything else on demand.
3. Numbers you can trust: real history or clearly labelled estimates, never fake data.
4. Works offline, syncs later.
