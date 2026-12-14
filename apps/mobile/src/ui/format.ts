// One date voice across the app: "4 Sep", "Mon 14 Dec"; year only when it isn't this year.
const year = () => new Date().getFullYear();

function parse(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function fmtDay(iso: string) {
  const d = parse(iso);
  const s = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return d.getFullYear() === year() ? s : `${s} ${d.getFullYear()}`;
}

export function fmtDayLong(iso: string) {
  const d = parse(iso);
  const s = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return d.getFullYear() === year() ? s : `${s} ${d.getFullYear()}`;
}
