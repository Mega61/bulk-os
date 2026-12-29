// What the person wears for a set. Stored on the set as sorted, comma-separated keys ('' = nothing).
export const GEAR = [
  { key: 'belt', label: 'Belt' },
  { key: 'straps', label: 'Straps' },
] as const;

export const gearList = (g: string | undefined) => (g ? g.split(',').filter(Boolean) : []);
export const toggleGear = (g: string, key: string) => {
  const l = gearList(g);
  return (l.includes(key) ? l.filter((x) => x !== key) : [...l, key]).sort().join(',');
};
/** "belt", "belt + straps" */
export const gearName = (g: string | undefined) => gearList(g).map((k) => (GEAR.find((x) => x.key === k)?.label ?? k).toLowerCase()).join(' + ');
