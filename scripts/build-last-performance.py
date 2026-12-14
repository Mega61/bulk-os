"""Build apps/mobile/src/private/last.json from a Liftoff export (workouts.csv).

Usage: python3 scripts/build-last-performance.py ~/Documents/personal/fitness/data/liftoff/workouts.csv
Output is personal data and is gitignored.
"""
import csv, json, sys, pathlib
from collections import defaultdict

LB = 2.2046226
src = sys.argv[1]
out = pathlib.Path(__file__).resolve().parent.parent / "apps/mobile/src/private/last.json"

by_ex = defaultdict(lambda: defaultdict(list))  # exercise -> (date, session id) -> sets
for r in csv.DictReader(open(src)):
    if r["set_type"] == "warmup" or r["exercise_types"] not in ("WR", "BR", "AB"):
        continue
    try:
        reps = int(float(r["input_two"]))
    except ValueError:
        continue
    if reps <= 0:
        continue
    w = round(float(r["weight_lb"]) / LB * 4) / 4 if r["weight_lb"] else 0.0
    by_ex[r["exercise_name"]][(r["date"], r["id"])].append({"weight_kg": w, "reps": reps})

last = {}
for ex, sessions in by_ex.items():
    key = max(sessions)  # latest date
    last[ex] = {"date": key[0], "sets": sessions[key]}

out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(last, indent=1))
print(f"wrote {len(last)} exercises to {out}")
