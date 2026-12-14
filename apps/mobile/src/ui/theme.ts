// bulk-os brand: Tally (see docs/brand). Dark-first; values from kit/A/tokens dark mode.
export const F = {
  display: 'Archivo-Display', // Archivo wght 800 · wdth 72: titles, numbers, buttons
  regular: 'Archivo-Regular',
  semibold: 'Archivo-SemiBold',
  bold: 'Archivo-Bold',
};

export const C = {
  bg: '#121316', // Iron
  surface: '#181B26',
  surface2: '#222632',
  surface3: '#272B36',
  line: '#3D414D',
  lineSoft: '#2C303B',
  text: '#F2F3F5',
  muted: '#9EA1AA',
  faint: '#6F737E',
  accent: '#C8F25A', // Tally Lime: the bar, primary actions, the current set
  accentInk: '#0C0F18',
  accentSoft: '#C8F25A1F',
  warn: '#E59B37',
  danger: '#FE8477',
  done: '#3FC6A0', // Set Done
};

export const R = { sm: 8, md: 12, lg: 16, pill: 999 };
export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

// Material-style roles, Archivo throughout. Numbers always tabular.
const tnum = { fontVariant: ['tabular-nums' as const] };
export const T = {
  display: { fontSize: 40, lineHeight: 44, fontFamily: F.display, color: C.text, letterSpacing: -0.4, ...tnum },
  headline: { fontSize: 28, lineHeight: 32, fontFamily: F.display, color: C.text, letterSpacing: -0.3, ...tnum },
  title: { fontSize: 20, lineHeight: 24, fontFamily: F.display, color: C.text, letterSpacing: -0.1, ...tnum },
  body: { fontSize: 15, lineHeight: 21, fontFamily: F.regular, color: C.text, ...tnum },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontFamily: F.semibold, color: C.text, ...tnum },
  label: { fontSize: 13, lineHeight: 17, fontFamily: F.semibold, color: C.muted, ...tnum },
  caption: { fontSize: 12, lineHeight: 16, fontFamily: F.regular, color: C.muted, ...tnum },
  num: { fontSize: 22, fontFamily: F.display, color: C.text, ...tnum },
};
