import type { SQLiteDatabase } from 'expo-sqlite';

import { blockWeek, plannedSet, sessionForToday, targetFor, weekRule, type Planned } from '@/domain/plan';
import { SESSIONS, type SessionKey } from '@/domain/program';
import { getMeta } from '@/store/api';
import { showKg, type Unit } from '@/domain/units';
import type { SetRow, WorkoutRow } from '@/store/db';
import { lastPerformance } from '@/store/history';

export type NextSet = {
  workoutId: string;
  sessionKey: SessionKey;
  slotIndex: number;
  exercise: string;
  setNumber: number; // 1-based
  setsTarget: number;
  planned: Planned;
  totalDone: number;
  totalTarget: number;
  unit: Unit;
};

/** The open (unfinished) workout, if any. */
export async function activeWorkout(db: SQLiteDatabase) {
  return db.getFirstAsync<WorkoutRow>('SELECT * FROM workout WHERE finished_at IS NULL ORDER BY started_at DESC');
}

/** Next set to do in the active workout, or null when every slot hit its target. */
export async function nextSet(db: SQLiteDatabase, w: WorkoutRow): Promise<NextSet | null> {
  const key = w.session_key as SessionKey;
  const session = SESSIONS[key];
  const week = w.block_week;
  const rows = await db.getAllAsync<SetRow>('SELECT * FROM workout_set WHERE workout_id = ? ORDER BY slot_index, set_index', w.id);
  const totalTarget = session.slots.reduce((n, s) => n + targetFor(s, week).sets, 0);
  for (let i = 0; i < session.slots.length; i++) {
    const slot = session.slots[i];
    const logged = rows.filter((r) => r.slot_index === i);
    const t = targetFor(slot, week);
    if (logged.length >= t.sets) continue;
    const exercise = logged[0]?.exercise ?? (await getMeta(db, `swap:${w.id}:${i}`)) ?? slot.exercise;
    const last = await lastPerformance(db, exercise, w.id);
    return {
      workoutId: w.id,
      sessionKey: key,
      slotIndex: i,
      exercise,
      setNumber: logged.length + 1,
      setsTarget: t.sets,
      planned: plannedSet(slot, week, logged, last?.sets),
      totalDone: rows.length,
      totalTarget,
      unit: ((await getMeta(db, `unit:${exercise}`)) as Unit) ?? 'kg',
    };
  }
  return null;
}

export type Snapshot = { title: string; line1: string; line2: string; url: string; active: boolean };

export function plannedLabel(p: Planned, unit: Unit = 'kg') {
  return `${p.weight !== null ? `${showKg(p.weight, unit)} ${unit} × ` : ''}${p.reps} · RIR ${p.rir}`;
}

/** What the widget and the workout notification should show right now. */
export async function snapshot(db: SQLiteDatabase, now = new Date()): Promise<Snapshot> {
  const w = await activeWorkout(db);
  if (w) {
    const n = await nextSet(db, w);
    const name = SESSIONS[w.session_key as SessionKey].name;
    if (!n) return { title: `${name}: all sets done`, line1: 'Tap to finish the session', line2: '', url: `bulkos://session/${w.session_key}`, active: true };
    const restUntil = Number((await getMeta(db, 'rest_until')) ?? 0);
    const restLeft = Math.ceil((restUntil - now.getTime()) / 1000);
    return {
      title: `${name} · ${n.totalDone}/${n.totalTarget} sets`,
      line1: `${n.exercise} · set ${n.setNumber}/${n.setsTarget}`,
      line2: `${plannedLabel(n.planned, n.unit)}${restLeft > 0 ? ` · rest until ${new Date(restUntil).toTimeString().slice(0, 5)}` : ''}`,
      url: `bulkos://session/${w.session_key}`,
      active: true,
    };
  }
  const key = sessionForToday(now);
  const week = blockWeek(now);
  const rule = weekRule(week);
  const targets = await getMeta(db, 'targets');
  const t = targets ? (JSON.parse(targets) as { protein_g: number; trend_weight_kg: number | null }) : null;
  const food = t ? `Protein ${t.protein_g} g${t.trend_weight_kg ? ` · ${t.trend_weight_kg} kg` : ''}` : '';
  if (!key) return { title: 'Rest day', line1: `Week ${week} · ${rule.label}`, line2: food, url: 'bulkos://', active: false };
  return {
    title: `${SESSIONS[key].name} today`,
    line1: `Week ${week} · ${rule.label} · RIR ${rule.compoundRir}`,
    line2: food || 'Tap to preview',
    url: `bulkos://preview/${key}`,
    active: false,
  };
}
