# bulk-os

Personal training and nutrition system:
- a periodization engine that sets weekly sets, RIR targets and deloads from logged data
- adaptive calorie targets that follow the weight trend
- food photo and label logging
- an Android app

- [Architecture](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Decisions](docs/decisions/)

Structure: `apps/mobile` (Expo), `apps/api` (Hono), `packages/shared` (engines and schemas).
Personal data (exports, photos, logs) never lives in this repo.
