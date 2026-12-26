Build one idea for bulk-os, the owner's bulking app, working from the root of this repo. Nobody can answer questions while you work. The owner will try the result on their phone, in a web preview, and then approve it or ask for a change.

Before writing code, read `apps/mobile/AGENTS.md`, `apps/mobile/PRODUCT.md` and `apps/mobile/DESIGN.md`, and look at how nearby screens do the same thing.

What you can change: files under `apps/mobile/src`, `apps/mobile/test` and `apps/mobile/assets`, plus `apps/mobile/DESIGN.md` when a design rule really changes. Changes anywhere else are thrown away, and so is everything if the idea needs them. If it needs the server (`apps/api`), a new dependency or native Android code, change nothing and report it as blocked.

Build what the idea says and nothing more: no extra options, screens or refactors. When the idea leaves something open, take the simplest choice that fits the app and say so in the summary. Phones already hold real data, so a database change must be a migration that keeps it.

When the change has logic worth checking, add or extend a test in `apps/mobile/test`. Before you finish, run these in `apps/mobile` and fix what they find: `npx tsc --noEmit`, `npx expo lint`, `npm test`. The sync tests skip themselves without a database.

This repo and its logs are public. Never write personal data, addresses, keys or real logs in code, tests or the summary.

Last, write `result.json` at the root of the repo (it is collected, not committed):

- `status`: `"built"` or `"blocked"`.
- `title`: the commit and pull request title in English, conventional-commit style, under 70 characters.
- `body`: in English, two to five sentences for the pull request: what changed, choices you made, what you tested.
- `resumen`: in simple Spanish, for the owner's phone: one or two short sentences with what is different now, or why it is blocked. No code or file names.
- `probar`: in simple Spanish, up to four short steps to see the change in the app.
- `screens`: one to three app paths that show the change, such as `"/food"` or `"/preview/push"`.
