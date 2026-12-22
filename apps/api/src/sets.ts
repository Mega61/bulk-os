/**
 * set_index is unique per exercise slot. Phones used to number a new set by counting the ones left, so
 * deleting an earlier set and logging another repeated a number and the whole sync was rejected.
 * Renumber in order here so any app version syncs.
 */
export function renumber<T extends { slot_index: number; set_index: number; created_at: string }>(sets: T[]): T[] {
  const next = new Map<number, number>();
  return [...sets]
    .sort((a, b) => a.slot_index - b.slot_index || a.set_index - b.set_index || a.created_at.localeCompare(b.created_at))
    .map((s) => {
      const n = next.get(s.slot_index) ?? 0;
      next.set(s.slot_index, n + 1);
      return { ...s, set_index: n };
    });
}
