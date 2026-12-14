// bulk-os brand: Tally (see docs/brand). Dark-first; values from kit/A/tokens dark mode.
export const F = {
  display: 'Archivo-Display', // Archivo wght 800 · wdth 72: headings, numbers, buttons
  regular: 'Archivo-Regular',
  semibold: 'Archivo-SemiBold',
  bold: 'Archivo-Bold',
};

export const C = {
  bg: '#121316', // Iron
  surface: '#181B26',
  surface2: '#272B36',
  line: '#3D414D',
  text: '#F2F3F5',
  muted: '#9EA1AA',
  faint: '#6F737E',
  accent: '#C8F25A', // Tally Lime: the bar, primary actions, the current set
  accentInk: '#0C0F18',
  warn: '#E59B37',
  danger: '#FE8477',
  done: '#3FC6A0', // Set Done
};

export const R = { sm: 8, md: 12, lg: 16 };
export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const T = {
  h1: { fontSize: 34, fontFamily: F.display, color: C.text, letterSpacing: -0.3 },
  h2: { fontSize: 22, fontFamily: F.display, color: C.text, letterSpacing: -0.2 },
  body: { fontSize: 15, fontFamily: F.regular, color: C.text },
  small: { fontSize: 13, fontFamily: F.regular, color: C.muted },
  num: { fontSize: 22, fontFamily: F.display, color: C.text, fontVariant: ['tabular-nums' as const] },
};
