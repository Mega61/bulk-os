# 0001: Stack

Status: accepted (2026-12-14)

## Context
- One user, one Android phone (Galaxy S26 Ultra).
- An existing home server runs Docker/Portainer, Postgres and Metabase.
- The developer is comfortable with TypeScript and Python.
- The app needs Health Connect, the camera, offline logging and LLM vision.

## Decision
- **Mobile: Expo (React Native) + Expo Router.**
  - Fastest path to a real Android app with Health Connect (`react-native-health-connect`) and the camera.
  - Builds locally with `eas build --local`, then the APK is sideloaded.
  - A PWA was ruled out because it can't use Health Connect.
  - Flutter was the runner-up, but it would mean learning Dart.
- **API: Hono (TypeScript) + Drizzle ORM on the existing Postgres,** in its own schema. One language across the app, the API and the shared engines.
- **LLM: Claude API,** with structured outputs, for food photos, label scanning and the weekly review. Food photos use a small model; weekly reviews go through the Batch API.
- **Network: Tailscale.** Nothing is exposed to the internet.

## Consequences
- The training and nutrition engines live in `packages/shared` and are unit-tested in isolation.
- PocketBase and self-hosted Supabase were ruled out as more than one user needs.
- PowerSync is the upgrade path if offline sync ever needs more than a simple queue.
