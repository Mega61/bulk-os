// Baseline tokens for the gym logger. The full design pass is #11.
// Dark by default: used in gyms and at night, big targets, one accent.
export const C = {
  bg: '#0E0F12',
  surface: '#17191E',
  surface2: '#20232A',
  line: '#2B2F38',
  text: '#F2F3F5',
  muted: '#9AA0AB',
  faint: '#6B717C',
  accent: '#C8F25A', // lime: progress, primary actions
  accentInk: '#0E0F12',
  warn: '#FFB547',
  danger: '#FF6B6B',
  done: '#3FCF8E',
};

export const R = { sm: 8, md: 12, lg: 16 };
export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const T = {
  h1: { fontSize: 28, fontWeight: '800' as const, color: C.text },
  h2: { fontSize: 20, fontWeight: '700' as const, color: C.text },
  body: { fontSize: 15, color: C.text },
  small: { fontSize: 13, color: C.muted },
  num: { fontSize: 20, fontWeight: '700' as const, color: C.text, fontVariant: ['tabular-nums' as const] },
};
