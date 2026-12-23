---
name: bulk-os
description: A dark-first Android training log in the Tally identity, built for one-handed glances between sets.
colors:
  tally-lime: "#C8F25A"
  lime-ink: "#0C0F18"
  iron: "#121316"
  surface: "#181B26"
  surface-raised: "#222632"
  surface-high: "#272B36"
  line: "#3D414D"
  line-soft: "#2C303B"
  text: "#F2F3F5"
  muted: "#9EA1AA"
  faint: "#6F737E"
  set-done: "#3FC6A0"
  warn: "#E59B37"
  danger: "#FE8477"
  scrim: "#000000A6"
typography:
  display:
    fontFamily: "Archivo Display, Archivo, sans-serif"
    fontSize: "40px"
    fontWeight: 800
    lineHeight: "44px"
    letterSpacing: "-0.4px"
    fontVariation: "'wght' 800, 'wdth' 72"
    fontFeature: "'tnum'"
  headline:
    fontFamily: "Archivo Display, Archivo, sans-serif"
    fontSize: "28px"
    fontWeight: 800
    lineHeight: "32px"
    letterSpacing: "-0.3px"
    fontVariation: "'wght' 800, 'wdth' 72"
    fontFeature: "'tnum'"
  title:
    fontFamily: "Archivo Display, Archivo, sans-serif"
    fontSize: "20px"
    fontWeight: 800
    lineHeight: "24px"
    letterSpacing: "-0.1px"
    fontVariation: "'wght' 800, 'wdth' 72"
    fontFeature: "'tnum'"
  number-input:
    fontFamily: "Archivo Display, Archivo, sans-serif"
    fontSize: "30px"
    fontWeight: 800
    fontVariation: "'wght' 800, 'wdth' 72"
    fontFeature: "'tnum'"
  button:
    fontFamily: "Archivo Display, Archivo, sans-serif"
    fontSize: "17px"
    fontWeight: 800
    letterSpacing: "0.2px"
    fontVariation: "'wght' 800, 'wdth' 72"
  button-lg:
    fontFamily: "Archivo Display, Archivo, sans-serif"
    fontSize: "20px"
    fontWeight: 800
    letterSpacing: "0.2px"
    fontVariation: "'wght' 800, 'wdth' 72"
  body:
    fontFamily: "Archivo, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: "21px"
    fontFeature: "'tnum'"
  body-strong:
    fontFamily: "Archivo, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: "21px"
    fontFeature: "'tnum'"
  label:
    fontFamily: "Archivo, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: "17px"
    fontFeature: "'tnum'"
  caption:
    fontFamily: "Archivo, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: "16px"
    fontFeature: "'tnum'"
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  sheet: "24px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  xxl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.tally-lime}"
    textColor: "{colors.lime-ink}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "52px"
  button-primary-lg:
    backgroundColor: "{colors.tally-lime}"
    textColor: "{colors.lime-ink}"
    typography: "{typography.button-lg}"
    rounded: "{rounded.lg}"
    padding: "0 16px"
    height: "64px"
  button-primary-destructive:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.lime-ink}"
    typography: "{typography.button-lg}"
    rounded: "{rounded.lg}"
    height: "64px"
  button-tonal:
    backgroundColor: "{colors.surface-high}"
    textColor: "{colors.text}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "52px"
  button-outline:
    textColor: "{colors.text}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0 16px"
    height: "52px"
  chip:
    textColor: "{colors.text}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "48px"
  chip-selected:
    backgroundColor: "{colors.text}"
    textColor: "{colors.lime-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0 12px"
    height: "48px"
  stepper:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.text}"
    typography: "{typography.number-input}"
    rounded: "{rounded.md}"
    height: "72px"
  rir-segment:
    backgroundColor: "{colors.surface-raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    height: "52px"
  rir-segment-selected:
    backgroundColor: "{colors.text}"
    textColor: "{colors.lime-ink}"
    height: "52px"
  unit-switch-selected:
    backgroundColor: "{colors.text}"
    textColor: "{colors.lime-ink}"
    typography: "{typography.body-strong}"
    width: "52px"
    height: "48px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "16px"
  card-quiet:
    rounded: "{rounded.lg}"
    padding: "16px"
  active-exercise-card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "0 16px 16px"
  active-exercise-rail:
    backgroundColor: "{colors.tally-lime}"
    height: "4px"
  progress-track:
    backgroundColor: "{colors.surface-high}"
    rounded: "3px"
    height: "6px"
  progress-fill:
    backgroundColor: "{colors.tally-lime}"
    rounded: "3px"
    height: "6px"
  bottom-sheet:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.sheet}"
    padding: "12px 24px 48px"
  sheet-handle:
    backgroundColor: "{colors.line}"
    rounded: "2px"
    width: "36px"
    height: "4px"
  nav-bar:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
  nav-indicator-active:
    backgroundColor: "{colors.surface-high}"
    textColor: "{colors.text}"
    rounded: "16px"
    width: "64px"
    height: "32px"
---

# Design System: bulk-os

## Overview

**Creative North Star: "The Loaded Bar"**

bulk-os is the Tally brand in use at the gym: an Iron ground carries quiet slate surfaces, and the one lime bar shows what is loaded right now. The system is built for a sweaty, one-handed, few-second glance between sets. Every screen answers "what do I do now" in condensed heavy numerals, and everything else steps back into muted Archivo text or the overflow sheet.

The density is deliberately low where the thumb works and calm everywhere else. Controls are big (52 to 72 dp tall). Surfaces are flat and separated by one-step tonal shifts and hairline borders, never by shadows. Selection is neutral: a near-white fill with Iron-ink text. Lime is kept for the active exercise, the act of logging and progress, so it always reads as "go".

Platform is Android, dark-first, with Material conventions such as ripples, the navigation-bar indicator pill and bottom sheets. The brand's typeface and colour replace Material's defaults. One measurement note: React Native dp are written as px in the tokens (1px = 1dp).

**Key Characteristics:**
- Iron (#121316) ground, flat slate surfaces, hairline borders and no shadows.
- Tally Lime appears in exactly three places: the active exercise's top rail, primary/log buttons and progress fills.
- Archivo Display (wght 800, wdth 72) for every title, number and button label. Archivo text for everything else. Tabular figures throughout.
- Slide-up bottom sheets with a handle replace every system dialog.
- 48 dp minimum touch targets. Primary actions are 64 dp tall and full width, within thumb reach.
- Secondary actions per exercise (unit, machine photo, swap) live behind a ⋯ that opens the exercise sheet.

## Colors

The palette is near-black and cool slate with one electric lime and three small status hues. All of it is tuned for a dark gym and a bright screen.

### Primary
- **Tally Lime** (tally-lime): the brand's loaded bar. It is used only as a fill, on the active exercise's 4 dp top rail, filled (primary) buttons including "Log … × …", "Preview & start", "Start Push" and sheet confirms, and the progress-bar fill. Its text partner is **Lime Ink** (lime-ink), a blue-black used for any label set on a lime or near-white fill.

### Neutral
- **Iron** (iron): the app ground, headers, status bar and the fixed bottom dock of the preview.
- **Slate Surface** (surface): cards, list rows, the navigation bar and bottom sheets.
- **Raised Slate** (surface-raised): input wells such as the stepper, RIR segments, the unit-switch track and the summary banner.
- **High Slate** (surface-high): tonal buttons, the progress track, the active tab's indicator pill, the rest-timer pill and the unit toggle behind "kg ⇄".
- **Line** (line): outline buttons, chips, the active exercise card's border, unfilled tally strokes and the sheet handle.
- **Soft Line** (line-soft): quiet card borders, row dividers, header bottom rules and ripples.
- **Bone Text** (text): primary text and the **selected-state fill**.
- **Muted** (muted): secondary text, labels, inactive tabs and icons.
- **Faint** (faint): placeholders and the most recessive chevrons.
- **Scrim** (scrim): 65% black behind every bottom sheet.

### Status
- **Set Done** (set-done): the check on logged-set chips, the "done this week" day mark and positive e1RM deltas or "stronger" banners.
- **Warn** (warn): "take it to failure" prompts and negative e1RM deltas.
- **Danger** (danger): the fill of the destructive confirm button in a sheet.

### Named Rules
**The Three Lime Places Rule.** Tally Lime fills only the active exercise's top rail, primary/log buttons and progress fills. It never marks a selection, a border, a side stripe, an icon or a text run inside the app.

**The Neutral Selection Rule.** Every selected state (RIR segment, kg/lb switch, chips, the current training week, the nav tab) uses a Bone Text fill with Lime Ink text, or for tabs a High Slate pill. Selection says "this one". Lime says "go", and the two never swap.

**The Ink Rule.** Lime is never used as text, and no text sits on lime except Lime Ink. Lime on a light ground is 1.3:1 and is banned by the brand.

## Typography

**Display Font:** Archivo Display (Archivo variable cut at wght 800, wdth 72, embedded as `Archivo-Display`)
**Body Font:** Archivo (Regular 400, SemiBold 600, Bold 700 at normal width)

**Character:** Condensed, heavy numerals hit like a plate number on a bar, and plain-width Archivo stays quiet for the words around them. It is one family, two voices.

### Hierarchy
- **Display** (800 condensed, 40/44, -0.4): the one big fact on a screen, such as today's session name ("Push"), "Session done" or the trend bodyweight.
- **Headline** (800 condensed, 28/32, -0.3): screen openers (the date on Today, the block name, "16 sets · ~50 min") and the active exercise's name.
- **Title** (800 condensed, 20/24, -0.1): section headers, card titles and sheet titles. Navigation headers use the same face at 20 to 22.
- **Number input** (800 condensed, 30): the stepper's value. Inline loads in rows use the display face at 18, and the rest countdown uses it at 20.
- **Button** (800 condensed, 17; 20 for lg): every button label.
- **Body / Body Strong** (400 / 600, 15/21): exercise names in rows, explanations and sheet rows.
- **Label** (600, 13/17, muted by default): metadata lines, set counters and section-adjacent hints. Use sentence case, never uppercase.
- **Caption** (400, 12/16, muted): sub-lines under rows ("3×8–10 · last 32×6"), unit captions and footnotes.

### Named Rules
**The Tabular Rule.** Every text role sets tabular figures, so loads, reps and timers do not jitter as they change.

**The Condensed-for-Numbers Rule.** Any number the lifter acts on (load, reps, RIR, set count, countdown, kcal) is set in Archivo Display. Words that explain numbers stay in Archivo text.

## Layout

The app is a single column on a phone with a 16 dp page gutter (spacing lg) and 8 dp gaps (spacing sm) between stacked rows and cards. Sections open with a Title header 24 dp (xl) above. Spacing follows a 4-based scale: 4, 8, 12, 16, 24 and 32.

Primary actions are full width and sit at the bottom of their card, sheet or a fixed Iron dock with a Soft Line top border. This keeps them in thumb reach. Pages pad 32 dp at the bottom, or 120 dp when a dock is present.

The session screen is one vertical stack where only the current exercise is open. A sticky header holds the "n / N sets" count, the rest pill and the progress bar. Below it, completed exercises fold to 52 dp rows with a tally, upcoming exercises are 60 dp outlined rows showing today's load, and the active card carries the whole logging flow. Finishing is an outline button that turns into a filled lime button only when every set is done.

### Named Rules
**The 48 Rule.** Anything tappable is at least 48 dp in its smaller dimension: chips 48, buttons 52, large buttons 64, steppers 72, RIR segments 52 and icon buttons 48×48.

**The Overflow Rule.** The logging surface shows only what the next set needs. Per-exercise secondaries (kg/lb, machine photo, swap) go in the ⋯ exercise sheet, not on the card.

## Elevation & Depth

The system is flat. No element casts a shadow, and navigation headers set `headerShadowVisible: false`. Depth comes from tonal steps on Iron: Iron, then Slate Surface (cards, sheets), then Raised Slate (input wells), then High Slate (tonal controls). Hairline borders in Soft Line or Line add separation. The only layering effect is the 65% black scrim behind bottom sheets.

### Named Rules
**The Flat Iron Rule.** Never add a shadow or a gradient. If something needs to come forward, raise it one tonal step or give it a Line border.

## Shapes

Corners are firm but soft. Chips, thumbnails and the unit switch use 8 dp; buttons, rows, steppers and RIR end caps use 12 dp; cards and large buttons use 16 dp; sheet tops use 24 dp. Pills (999) are only for the rest timer. Bars are thin rounded strokes: a 6 dp progress bar at 3 dp radius, a 4×36 dp sheet handle, and tally strokes of 4 to 5 × 14 to 20 dp at 2 dp radius. The tally strokes are the brand's plates. RIR segments join into one bar with 2 dp gaps, rounded only at the outer ends. Borders are always 1 dp, except unfilled tally strokes at 1.5 dp.

## Components

### Sheets
One sheet is one Android window. A sheet opened from inside another covers it in the same window (`Sheet` does this by itself; pass `modal` only when it sits inside a ScrollView). Anything with a list to pick from and more than one step, such as adding food, is a screen.

### Buttons
Big, condensed and committed.
- **Shape:** 12 dp radius at 52 dp tall (md). Large buttons are 16 dp radius at 64 dp tall. Icon then label with an 8 dp gap; icons are 20 dp (24 dp on large).
- **Primary (filled):** Tally Lime fill with Lime Ink label. Used for the one action that moves training forward: log the set, start, save, confirm or finish when complete.
- **Tonal:** High Slate fill with Bone Text label, for secondary in-page actions such as "Add cardio", "Log cardio", "Sync now" and "Retake".
- **Outline:** a 1 dp Line border with Bone Text label, for cancel, "Done" in sheets, "Finish session" before all sets are done, and settings actions.
- **Destructive:** the primary shape with a Danger fill, only inside the confirm sheet.
- **States:** an Android ripple (10% black on lime, Soft Line elsewhere). Pressed state is 85% opacity and disabled is 40% opacity.

### Chips
- **Style:** 48 dp tall, 8 dp radius, a 1 dp Line border, a transparent fill and a Label-weight Bone Text label. An optional 16 dp muted icon sits before the label.
- **Selected:** a Bone Text fill and border with Lime Ink label and icon. They are used for the cardio kind, the preview's Reorder/Done toggle and swap alternatives.

### Cards / Containers
- **Corner Style:** 16 dp.
- **Background:** Slate Surface with a 1 dp Soft Line border. The quiet variant is transparent with the same border.
- **Active variant:** the border turns Bone Text, for example the "in progress" session card on Today.
- **Shadow Strategy:** none (see Elevation & Depth).
- **Internal Padding:** 16 dp, or 12 dp for dense list cards.

### Inputs / Fields
- **Stepper:** a 72 dp Raised Slate well with 12 dp radius. It has 56 dp −/+ hit zones with 26 dp icons and a centred 30 dp Display number with a caption unit below it. On weight, the unit caption is a small High Slate toggle ("kg ⇄") that flips that exercise's unit.
- **RIR picker:** six joined 52 dp Raised Slate segments (0 to 5+) in 18 dp Display. The selected segment fills Bone Text with Lime Ink, and tapping it again clears it.
- **Unit switch:** kg | lb segments of at least 52×48 dp on a Raised Slate track. Selected uses Bone Text with Lime Ink. Units are stored per exercise.

### Navigation
- **Stack header:** Iron, no shadow, a Display title at 20 and a Bone Text tint.
- **Bottom tab bar:** Slate Surface with a Soft Line top border, 24 dp icons and SemiBold 12 labels. The active tab is a 64×32 High Slate indicator pill with Bone Text icon and label. Inactive tabs are Muted.

### Bottom Sheet (signature)
Every confirmation and secondary flow (delete set, finish early, the exercise sheet, log cardio) is a sheet that slides up over a 65% black scrim. It has a Slate Surface panel with 24 dp top corners, a centred 36×4 Line handle, 24 dp side padding and 48 dp bottom padding. Its title is in Title. Actions stack as full-width 64 dp buttons with the primary first and an Outline cancel or "Done" below. Tapping the scrim or pressing back dismisses it.

### Active Exercise Card (signature)
The one open card in the session stack. It has a Slate Surface fill, 16 dp radius and a 1 dp Line border, and a full-bleed 4 dp Tally Lime rail across its top edge (clipped by the radius). Inside, from top to bottom: a Headline name with a 48 dp ⋯ button, the line "Set n of N · reps · RIR" with the current set number in Bone Text, logged-set chips (Raised Slate, 8 dp radius, a Set Done check, long-press to delete), then kg and reps steppers side by side, the compact RIR picker and the full-width 64 dp lime "Log w unit × r" button.

### Tally
The brand mark as a data component. Each set is one vertical stroke. Done strokes are solid Bone Text, and remaining strokes are 1.5 dp Line outlines. It shows on folded done rows and summary cards.

### Rest Pill
A 48 dp High Slate pill in the session header with a timer icon, a 20 dp Display countdown and a muted "skip". At zero it flips to a Bone Text fill reading "Go" in Lime Ink, with a success haptic.

## Do's and Don'ts

### Do:
- **Do** keep Tally Lime to the active exercise's top rail, primary/log buttons and progress fills, with Lime Ink on top.
- **Do** mark selection with a Bone Text fill and Lime Ink label, or the High Slate pill for tabs.
- **Do** set every title, number and button label in Archivo Display (wght 800, wdth 72), set words in Archivo, and keep tabular figures on.
- **Do** use a bottom sheet with a handle for every confirm, picker or secondary flow.
- **Do** make every tappable target at least 48 dp, and give the step's main action a full-width 64 dp button within thumb reach.
- **Do** move per-exercise secondaries (kg/lb, photo, swap) into the ⋯ exercise sheet.
- **Do** separate layers with one tonal step and 1 dp borders.

### Don't:
- **Don't** use lime for selected states, borders, icons or text.
- **Don't** add coloured accent stripes (side bars or left borders) to cards or rows. The full-bleed top rail of the active exercise card is the one lime bar.
- **Don't** open system Alert dialogs. Android's light dialog breaks the dark world.
- **Don't** add shadows or gradients.
- **Don't** put icons in decorative tinted tiles on cards or rows. The navigation-bar indicator pill is the only icon container.
- **Don't** use uppercase eyebrow or kicker labels above titles. Labels are sentence-case muted text beside or below what they describe.
- **Don't** set display text in a system bold face. Display and numbers are always Archivo Display.
