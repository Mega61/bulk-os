---
version: 1
slug: "src-app"
primary_target: "src/app"
related_targets: ["src/app/session"]
---

# Surface: training flow (Today · Train preview · Session · Summary) + tab shell

Mode: Operate. Single user logging at the gym between sets, one-handed, glances of seconds. English UI.

## Direction contract
THESIS: The session is one vertical stack where only the current exercise is open. Done exercises fold to a single tally line, and upcoming ones are quiet rows with today's load. It refuses the category default of a page of identical, fully expanded cards and a modal logger.

OWN-WORLD: Iron #121316 ground and #181B26 surfaces, and Tally Lime only on the current exercise's rail, the log button and the progress fill. Archivo Display (800/72) for every number and title, Archivo text for labels. Plates-on-a-bar tally marks show done sets (one filled stroke per set). No icons-in-tiles, no gradients.

STORY: Glance → know the exercise, the set, the target load and the rest → one tap to log → the stack advances itself. Before training, the preview shows the whole plan with loads, photos, duration and volume, and lets you swap or reorder. After, the summary shows what got done against plan.

FIRST VIEWPORT: Session: a sticky header with session name and week, a lime progress bar of sets done/total, and the rest countdown. Below, the collapsed done rows, then the open active card at full width: name, set n/N, a photo strip, last vs today, logged sets, then 64 dp steppers for kg and reps, RIR segments and a full-width lime log button in thumb reach. Upcoming rows follow.

FORM: Stacked cards (refined), position 7 of 7 on my ordered list; seed key 6b40222d.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
