import type { SQLiteDatabase } from 'expo-sqlite';

import type { CardioPlan, CardioWhen } from '@/domain/cardio';

import { getMeta, setMeta } from './meta';

const key = (session: string, when: CardioWhen) => `cardio:plan:${session}:${when}`;

/**
 * What to do before/after this session: the program's block, with the machine you switched to last
 * time (treadmill instead of stairs, its speed/incline/level). Minutes always come from the program.
 */
export async function plannedCardio(db: SQLiteDatabase, session: string, when: CardioWhen, plan: CardioPlan | undefined) {
  if (!plan) return undefined;
  const raw = await getMeta(db, key(session, when));
  if (!raw) return plan;
  const last = JSON.parse(raw) as CardioPlan;
  return { ...last, minutes: plan.minutes, note: plan.note };
}

export async function rememberCardio(db: SQLiteDatabase, session: string, when: CardioWhen, p: CardioPlan) {
  await setMeta(db, key(session, when), JSON.stringify(p));
}
